import * as THREE from 'three';
import { clamp, lerp } from '../core/math';
import type { ReflectionsQuality, ShadowQuality } from '../systems/graphicsSettings';

export interface TimePreset {
  hour: number;
  label: string;
}

export const TIME_PRESETS: TimePreset[] = [
  { hour: 14.5, label: 'SUNNY AFTERNOON' },
  { hour: 17.6, label: 'GOLDEN HOUR' },
  { hour: 21.5, label: 'CLEAR NIGHT' },
  { hour: 6.8, label: 'MIAMI DAWN' },
];

export interface SkyUpdateResult {
  sunDirection: THREE.Vector3;
  sunColor: THREE.Color;
  fogColor: THREE.Color;
  nightFactor: number; // 0 = day, 1 = night
  timeLabel: string;
}

export type SkyKind = 'midday' | 'sunset' | 'night';
export type SkyPhotoSet = Partial<Record<SkyKind, THREE.Texture>>;

/**
 * Facts about each sky photo, printed by scripts/build-skies.py: the radiance its white stands for
 * and where its sun or moon sits. `haze` is the colour the horizon and distant buildings fade into,
 * `ground` the light the streets bounce back up.
 */
const SKY_PHOTOS: Record<
  SkyKind,
  { white: number; sunAzimuth: number; haze: THREE.Color; ground: THREE.Color }
> = {
  midday: { white: 1.8, sunAzimuth: 0.597, haze: new THREE.Color().setRGB(0.44, 0.67, 0.93), ground: new THREE.Color().setRGB(0.62, 0.55, 0.45) },
  sunset: { white: 1.8, sunAzimuth: 0.607, haze: new THREE.Color().setRGB(0.68, 0.45, 0.38), ground: new THREE.Color().setRGB(0.4, 0.26, 0.18) },
  night: { white: 0.4, sunAzimuth: 0.637, haze: new THREE.Color().setRGB(0.032, 0.043, 0.078), ground: new THREE.Color().setRGB(0.022, 0.022, 0.028) },
};

const SKY_VERTEX_SHADER = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    // Only the camera's rotation matters: the sky is infinitely far away.
    gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  }
`;

const SKY_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uMidday;
  uniform sampler2D uSunset;
  uniform sampler2D uNight;
  uniform vec3 uWeights;   // midday, sunset, night
  uniform vec3 uWhite;
  uniform vec3 uTurn;      // turns each photo so its sun sits where the game's sun is
  uniform vec3 uHaze;
  uniform vec3 uGround;
  uniform float uGroundFill;
  uniform float uTime;
  varying vec3 vDir;

  float starHash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1) * 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  vec2 photoUv(vec3 d, float turn) {
    return vec2((atan(d.z, d.x) + turn) / 6.2831853 + 0.5, asin(clamp(d.y, 0.0, 1.0)) / 1.5707963);
  }

  void main() {
    vec3 d = normalize(vDir);
    vec3 col = vec3(0.0);
    if (uWeights.x > 0.0) col += texture2D(uMidday, photoUv(d, uTurn.x)).rgb * uWhite.x * uWeights.x;
    if (uWeights.y > 0.0) col += texture2D(uSunset, photoUv(d, uTurn.y)).rgb * uWhite.y * uWeights.y;
    if (uWeights.z > 0.0) {
      col += texture2D(uNight, photoUv(d, uTurn.z)).rgb * uWhite.z * uWeights.z;
      vec3 cell = d * 170.0;
      float star = starHash(floor(cell));
      if (star > 0.9965) {
        float dotMask = smoothstep(0.32, 0.05, length(fract(cell) - 0.5));
        float twinkle = 0.75 + 0.25 * sin(uTime * 2.0 + star * 4000.0);
        col += vec3(0.8, 0.88, 1.0) * dotMask * twinkle * (star - 0.9965) * 160.0 * uWeights.z
          * smoothstep(0.06, 0.4, d.y);
      }
    }
    float haze = 1.0 - smoothstep(0.0, 0.2, d.y);
    col = mix(col, uHaze, haze * haze);
    col = mix(col, uGround, uGroundFill * smoothstep(0.0, -0.12, d.y));
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const DAY_HORIZON = new THREE.Color(0xaee9ff);
const SUNSET_HORIZON = new THREE.Color(0xff9c7c);
const NIGHT_HORIZON = new THREE.Color(0x212d4e);
const DAY_SUN = new THREE.Color(0xfff8ec);
const SUNSET_SUN = new THREE.Color(0xffaa62);
const MOON_SUN = new THREE.Color(0x9ec0f5);
const DAY_HEMI_SKY_TINT = new THREE.Color(0xa8d4f8);
const DAY_HEMI_GROUND = new THREE.Color(0x888176);
const NIGHT_HEMI_GROUND = new THREE.Color(0x283042);
/** Share of the sky's ambient light that reaches into a room. */
const INDOOR_SKY_SHARE = 0.38;
const SHADOW_TEXEL_SIZE = (78 * 2) / 2048;

export class SkySystem {
  public readonly skyMesh: THREE.Mesh;
  public readonly sunLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly fog: THREE.FogExp2;

  private readonly uniforms = {
    uMidday: { value: null as THREE.Texture | null },
    uSunset: { value: null as THREE.Texture | null },
    uNight: { value: null as THREE.Texture | null },
    uWeights: { value: new THREE.Vector3(0, 0, 0) },
    uWhite: {
      value: new THREE.Vector3(SKY_PHOTOS.midday.white, SKY_PHOTOS.sunset.white, SKY_PHOTOS.night.white),
    },
    uTurn: { value: new THREE.Vector3() },
    uHaze: { value: SKY_PHOTOS.midday.haze.clone() },
    uGround: { value: new THREE.Color() },
    uGroundFill: { value: 0 },
    uTime: { value: 0 },
  };

  private readonly renderer: THREE.WebGLRenderer;
  /** Reflections and ambient light for each time of day, rendered once from the sky photos. */
  private environments: Partial<Record<SkyKind, THREE.Texture>> = {};
  private activeEnvironment: SkyKind | null = null;
  private reflectionsQuality: ReflectionsQuality = 'full';
  private fogScale = 1.0;
  private shadowTexelSize = SHADOW_TEXEL_SIZE;
  private indoors = false;

  private readonly tmpSunDir = new THREE.Vector3();
  private readonly tmpClampedSunDir = new THREE.Vector3();
  private readonly tmpSnappedFocus = new THREE.Vector3();
  private readonly tmpHorizon = new THREE.Color();
  private readonly tmpSunColor = new THREE.Color();
  private readonly updateResult: SkyUpdateResult;

  constructor(
    private readonly scene: THREE.Scene,
    renderer: THREE.WebGLRenderer,
  ) {
    this.renderer = renderer;
    // Radius 200 with depthTest=false & renderOrder=-1000 draws behind all geometry
    // regardless of camera.far (420..1250), so low/near draw-distance presets never clip the sky!
    const skyGeo = new THREE.SphereGeometry(200, 32, 20);
    const skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERTEX_SHADER,
      fragmentShader: SKY_FRAGMENT_SHADER,
      uniforms: this.uniforms,
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      fog: false,
    });
    this.skyMesh = new THREE.Mesh(skyGeo, skyMat);
    this.skyMesh.renderOrder = -1000;
    this.skyMesh.frustumCulled = false;
    scene.add(this.skyMesh);

    this.sunLight = new THREE.DirectionalLight(0xffe6c4, 3.0);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 420; // covers supertall downtown crowns
    const d = 78;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.00035;
    this.sunLight.shadow.normalBias = 0.022;
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    this.hemiLight = new THREE.HemisphereLight(0xa8d4f8, 0x888176, 0.45);
    scene.add(this.hemiLight);

    this.fog = new THREE.FogExp2(0x9eddf8, 0.0011);
    scene.fog = this.fog;

    this.updateResult = {
      sunDirection: this.tmpSunDir,
      sunColor: this.tmpSunColor,
      fogColor: this.fog.color,
      nightFactor: 0.0,
      timeLabel: '14:30 SUNNY',
    };
  }

  public setSkyPhotos(photos: SkyPhotoSet): void {
    this.uniforms.uMidday.value = photos.midday ?? null;
    this.uniforms.uSunset.value = photos.sunset ?? photos.midday ?? null;
    this.uniforms.uNight.value = photos.night ?? null;

    // Light the city with the same photos: each is rendered into a small environment map, with
    // sunlit ground below the horizon so eaves and awnings pick up warm light bouncing off the street.
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const domeScene = new THREE.Scene();
    domeScene.add(new THREE.Mesh(this.skyMesh.geometry, this.skyMesh.material));
    const { uWeights, uHaze, uGround, uGroundFill, uTurn } = this.uniforms;
    uGroundFill.value = 1;
    uTurn.value.set(0, 0, 0);
    (['midday', 'sunset', 'night'] as const).forEach((kind, i) => {
      if (!photos[kind]) return;
      uWeights.value.set(0, 0, 0).setComponent(i, 1);
      uHaze.value.copy(SKY_PHOTOS[kind].haze);
      uGround.value.copy(SKY_PHOTOS[kind].ground);
      this.environments[kind] = pmrem.fromScene(domeScene, 0, 1, 400).texture;
    });
    uGroundFill.value = 0;
    pmrem.dispose();
    this.activeEnvironment = null;
  }

  public applyGraphicsOptions(opts: {
    shadows: ShadowQuality;
    reflections: ReflectionsQuality;
    fogScale: number;
  }): void {
    this.reflectionsQuality = opts.reflections;
    this.fogScale = opts.fogScale;
    this.activeEnvironment = null; // Re-apply on next update

    const shadowEnabled = opts.shadows !== 'off';
    this.sunLight.castShadow = shadowEnabled;
    if (shadowEnabled) {
      const mapSize = opts.shadows === 'high' ? 2048 : opts.shadows === 'medium' ? 1024 : 768;
      const d = opts.shadows === 'high' ? 78 : opts.shadows === 'medium' ? 66 : 48;
      this.shadowTexelSize = (d * 2) / mapSize;
      const cam = this.sunLight.shadow.camera;
      cam.left = -d;
      cam.right = d;
      cam.top = d;
      cam.bottom = -d;
      cam.updateProjectionMatrix();
      if (this.sunLight.shadow.mapSize.x !== mapSize) {
        this.sunLight.shadow.mapSize.set(mapSize, mapSize);
        if (this.sunLight.shadow.map) {
          this.sunLight.shadow.map.dispose();
          this.sunLight.shadow.map = null;
        }
      }
    }
    if (opts.reflections === 'off') {
      this.scene.environment = null;
    }
  }

  /**
   * Indoors the world outside stays lit and visible through the windows, while roofs shade the rooms
   * from the sun through its shadow map and only part of the sky's ambient light gets in.
   */
  public setIndoors(active: boolean): void {
    this.indoors = active;
  }

  public update(timeOfDayHours: number, elapsedSec: number, focusPos: THREE.Vector3): SkyUpdateResult {
    const h = ((timeOfDayHours % 24) + 24) % 24;
    const dayAngle = ((h - 6) / 12) * Math.PI;
    const sunY = Math.sin(dayAngle);
    const sunHoriz = Math.cos(dayAngle);

    this.tmpSunDir.set(sunHoriz * 0.92, Math.max(sunY, -0.35), -0.38).normalize();
    this.tmpClampedSunDir.copy(this.tmpSunDir);
    if (this.tmpClampedSunDir.y < 0.16) {
      this.tmpClampedSunDir.set(-0.4, 0.55, 0.65).normalize();
    }

    const nightFactor = clamp((0.12 - sunY) / 0.34, 0, 1);
    const sunsetBand = clamp(1 - Math.abs(sunY - 0.14) / 0.32, 0, 1);

    this.tmpHorizon.copy(DAY_HORIZON).lerp(SUNSET_HORIZON, sunsetBand).lerp(NIGHT_HORIZON, nightFactor);
    this.tmpSunColor.copy(DAY_SUN).lerp(SUNSET_SUN, sunsetBand).lerp(MOON_SUN, nightFactor);

    const night = smooth(0.3, 0.8, nightFactor);
    const sunset = smooth(0.25, 0.65, sunsetBand) * (1 - night);
    const u = this.uniforms;
    u.uWeights.value.set(1 - sunset - night, sunset, night);
    const sunAzimuth = Math.atan2(this.tmpSunDir.z, this.tmpSunDir.x);
    u.uTurn.value.set(
      SKY_PHOTOS.midday.sunAzimuth - sunAzimuth,
      SKY_PHOTOS.sunset.sunAzimuth - sunAzimuth,
      SKY_PHOTOS.night.sunAzimuth - Math.atan2(this.tmpClampedSunDir.z, this.tmpClampedSunDir.x),
    );
    u.uHaze.value
      .copy(SKY_PHOTOS.midday.haze)
      .lerp(SKY_PHOTOS.sunset.haze, sunset / Math.max(1e-4, 1 - night))
      .lerp(SKY_PHOTOS.night.haze, night);
    u.uTime.value = elapsedSec;

    const kind: SkyKind = night > 0.5 ? 'night' : sunset > 0.5 ? 'sunset' : 'midday';
    if (this.activeEnvironment !== kind) {
      this.activeEnvironment = kind;
      this.scene.environment = this.reflectionsQuality === 'off' ? null : (this.environments[kind] ?? null);
    }
    this.scene.environmentRotation.y = this.uniforms.uTurn.value.getComponent(kind === 'midday' ? 0 : kind === 'sunset' ? 1 : 2);
    const envScale = this.reflectionsQuality === 'full' ? 1.0 : this.reflectionsQuality === 'standard' ? 0.88 : 0.0;
    this.scene.environmentIntensity = (lerp(0.85, 2.6, night) + sunset * 0.35) * envScale;

    // Texel-snap shadow camera target to prevent sub-texel shadow edge shimmer during movement
    if (this.sunLight.castShadow) {
      const texel = this.shadowTexelSize;
      this.tmpSnappedFocus.set(
        Math.round(focusPos.x / texel) * texel,
        Math.round(focusPos.y / texel) * texel,
        Math.round(focusPos.z / texel) * texel,
      );
      this.sunLight.position.copy(this.tmpSnappedFocus).addScaledVector(this.tmpClampedSunDir, 145);
      this.sunLight.target.position.copy(this.tmpSnappedFocus);
      this.sunLight.target.updateMatrixWorld();
    } else {
      this.sunLight.position.copy(focusPos).addScaledVector(this.tmpClampedSunDir, 145);
      this.sunLight.target.position.copy(focusPos);
      this.sunLight.target.updateMatrixWorld();
    }
    this.sunLight.color.copy(this.tmpSunColor);
    // Strong key light against a much dimmer sky fill gives roughly a 4:1 sun-to-shade ratio, so
    // shadowed walls, awnings and street furniture read darker than sunlit surfaces. (The old
    // 2.75 sun + 0.95 hemi + 0.92 IBL mix filled shadows almost up to sunlit brightness.)
    const noIblBoost = this.reflectionsQuality === 'off' ? 1.1 : 1.0;
    this.sunLight.intensity = (lerp(3.4, 0.8, nightFactor) - sunsetBand * 0.25) * noIblBoost;

    this.hemiLight.color.copy(this.tmpHorizon).lerp(DAY_HEMI_SKY_TINT, 0.45);
    this.hemiLight.groundColor.copy(DAY_HEMI_GROUND).lerp(NIGHT_HEMI_GROUND, nightFactor);
    // Without IBL the hemisphere is the only fill, so it takes over the environment's share.
    this.hemiLight.intensity = lerp(0.45, 0.32, nightFactor) * (this.reflectionsQuality === 'off' ? 1.9 : 1.0);
    if (this.indoors) {
      this.hemiLight.intensity *= INDOOR_SKY_SHARE;
      this.scene.environmentIntensity *= INDOOR_SKY_SHARE;
      if (!this.sunLight.castShadow) this.sunLight.intensity = 0; // nothing else would stop it at the roof
    }

    // Far buildings fade into the same colour as the sky right behind them.
    this.fog.color.copy(this.uniforms.uHaze.value);
    // Humid coastal aerial perspective: ~10% haze at 300 m and ~30% at 600 m, so distant blocks
    // recede (and their lower detail softens) instead of reading as crisp as the foreground.
    this.fog.density = (lerp(0.0011, 0.0012, nightFactor) + sunsetBand * 0.0001) * this.fogScale;

    this.updateResult.nightFactor = nightFactor;
    this.updateResult.timeLabel = formatTimeLabel(h);
    return this.updateResult;
  }
}

function smooth(lo: number, hi: number, v: number): number {
  const t = clamp((v - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
}

export function formatTimeLabel(hours: number): string {
  const hNorm = ((hours % 24) + 24) % 24;
  const hh = Math.floor(hNorm);
  const mm = Math.floor((hNorm - hh) * 60);
  const clock = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  let period = 'SUNNY';
  if (hNorm >= 5.5 && hNorm < 8) period = 'DAWN';
  else if (hNorm >= 8 && hNorm < 16.2) period = 'SUNNY';
  else if (hNorm >= 16.2 && hNorm < 19.3) period = 'GOLDEN HOUR';
  else period = 'CLEAR NIGHT';
  return `${clock} ${period}`;
}
