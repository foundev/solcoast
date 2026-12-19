import * as THREE from 'three';
import { clamp, lerp } from '../core/math';
import type { ReflectionsQuality, ShadowQuality } from '../systems/graphicsSettings';
import type { LoadedHdriSet } from './assets';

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

const SKY_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SKY_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uZenithColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uGroundColor;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uNightFactor;
  uniform float uSunsetFactor;
  uniform float uTime;

  varying vec3 vWorldDir;

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float noise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float amp = 0.5;
    for (int i = 0; i < 4; i++) {
      v += amp * noise2(p);
      p = p * 2.03 + vec2(17.1, 31.7);
      amp *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float h = dir.y;
    vec3 sunDir = normalize(uSunDir);

    vec3 col;
    if (h >= 0.0) {
      // Rayleigh-like zenith transition + warm Mie forward horizon scattering
      float t = pow(clamp(h, 0.0, 1.0), 0.48);
      col = mix(uHorizonColor, uZenithColor, t);

      float mieDot = max(dot(dir, sunDir), 0.0);
      float mieGlow = pow(mieDot, 4.0) * (1.0 - smoothstep(0.0, 0.55, h)) * (0.45 + uSunsetFactor * 0.55);
      col += uSunColor * mieGlow * (1.0 - uNightFactor * 0.85);
    } else {
      col = mix(uHorizonColor, uGroundColor, clamp(-h * 4.5, 0.0, 1.0));
    }

    // Crisp sun disc & atmospheric corona
    float sunDot = max(dot(dir, sunDir), 0.0);
    float sunHalo = pow(sunDot, 20.0) * 0.5;
    float sunCore = smoothstep(0.9972, 0.9994, sunDot) * 2.6;
    col += uSunColor * (sunHalo + sunCore) * (1.0 - uNightFactor * 0.9);

    // Layered tropical Miami cumulus & wispy cirrus clouds
    if (h > 0.025) {
      vec2 uv = dir.xz / (h + 0.16) * 0.95;
      vec2 wind = vec2(uTime * 0.0085, uTime * 0.0032);
      float c1 = fbm(uv * 1.15 + wind);
      float c2 = fbm(uv * 2.4 - wind * 0.6 + vec2(4.3, 1.9));
      float cloudDensity = smoothstep(0.47, 0.78, c1 * 0.72 + c2 * 0.38);
      float horizonFade = smoothstep(0.025, 0.22, h) * (1.0 - smoothstep(0.72, 0.98, h) * 0.35);

      // Sunlit silver-gold cloud rims vs cool atmospheric cloud undersides
      vec3 cloudLit = mix(vec3(0.98, 0.99, 1.0), uSunColor * 1.15, 0.45 + uSunsetFactor * 0.5);
      vec3 cloudShadow = mix(uHorizonColor * 0.68, uZenithColor * 0.72, 0.5);
      float lightBias = clamp(c1 * 0.6 + pow(sunDot, 3.0) * 0.55, 0.0, 1.0);
      vec3 cloudCol = mix(cloudShadow, cloudLit, lightBias);
      cloudCol = mix(cloudCol, vec3(0.11, 0.13, 0.24), uNightFactor * 0.86);

      col = mix(col, cloudCol, cloudDensity * horizonFade * 0.78);
    }

    // Crisp twinkling stars at night
    if (uNightFactor > 0.15 && h > 0.08) {
      vec3 grid = floor(dir * 210.0);
      float starVal = hash(grid);
      if (starVal > 0.995) {
        float brightness = smoothstep(0.995, 0.9996, starVal) * uNightFactor * smoothstep(0.08, 0.32, h);
        col += vec3(0.86, 0.93, 1.0) * brightness * 1.3;
      }
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

const DAY_ZENITH = new THREE.Color(0x1f7be0);
const DAY_HORIZON = new THREE.Color(0xaee9ff);
const SUNSET_ZENITH = new THREE.Color(0x2c4b8f);
const SUNSET_HORIZON = new THREE.Color(0xff9c7c);
const NIGHT_ZENITH = new THREE.Color(0x0c142c);
const NIGHT_HORIZON = new THREE.Color(0x212d4e);
const DAY_SUN = new THREE.Color(0xfff8ec);
const SUNSET_SUN = new THREE.Color(0xffaa62);
const MOON_SUN = new THREE.Color(0x9ec0f5);
const NIGHT_GROUND = new THREE.Color(0x141a2b);
const DAY_HEMI_SKY_TINT = new THREE.Color(0xa8d4f8);
const DAY_HEMI_GROUND = new THREE.Color(0x888176);
const NIGHT_HEMI_GROUND = new THREE.Color(0x283042);
const INTERIOR_BG = new THREE.Color(0x090c14);
const SHADOW_TEXEL_SIZE = (78 * 2) / 2048;

export class SkySystem {
  public readonly skyMesh: THREE.Mesh;
  public readonly sunLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly fog: THREE.FogExp2;

  private readonly uniforms: {
    uZenithColor: { value: THREE.Color };
    uHorizonColor: { value: THREE.Color };
    uGroundColor: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uSunColor: { value: THREE.Color };
    uNightFactor: { value: number };
    uSunsetFactor: { value: number };
    uTime: { value: number };
  };

  // Lazy offscreen PMREM environment scene (only constructed if photographic HDRIs fail to load!)
  private readonly renderer: THREE.WebGLRenderer;
  private pmrem: THREE.PMREMGenerator | null = null;
  private envScene: THREE.Scene | null = null;
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;
  private lastEnvHour = -999;
  private hdriSet: Partial<LoadedHdriSet> = {};
  private activeHdriKey: keyof LoadedHdriSet | null = null;
  private reflectionsQuality: ReflectionsQuality = 'full';
  private fogScale = 1.0;
  private shadowTexelSize = SHADOW_TEXEL_SIZE;
  private interiorMode = false;

  private readonly tmpSunDir = new THREE.Vector3();
  private readonly tmpClampedSunDir = new THREE.Vector3();
  private readonly tmpSnappedFocus = new THREE.Vector3();
  private readonly tmpZenith = new THREE.Color();
  private readonly tmpHorizon = new THREE.Color();
  private readonly tmpSunColor = new THREE.Color();
  private readonly tmpGround = new THREE.Color();
  private readonly updateResult: SkyUpdateResult;

  constructor(
    private readonly scene: THREE.Scene,
    renderer: THREE.WebGLRenderer,
  ) {
    this.renderer = renderer;
    this.uniforms = {
      uZenithColor: { value: DAY_ZENITH.clone() },
      uHorizonColor: { value: DAY_HORIZON.clone() },
      uGroundColor: { value: new THREE.Color(0x3a4a5e) },
      uSunDir: { value: new THREE.Vector3(-0.55, 0.78, -0.35).normalize() },
      uSunColor: { value: DAY_SUN.clone() },
      uNightFactor: { value: 0.0 },
      uSunsetFactor: { value: 0.0 },
      uTime: { value: 0 },
    };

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

  private ensureProceduralPmrem(): void {
    if (this.pmrem) return;
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.pmrem.compileEquirectangularShader();
    this.envScene = new THREE.Scene();
    const envSkyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERTEX_SHADER,
      fragmentShader: SKY_FRAGMENT_SHADER,
      uniforms: this.uniforms,
      side: THREE.BackSide,
      depthWrite: false,
    });
    const envDome = new THREE.Mesh(new THREE.SphereGeometry(50, 24, 16), envSkyMat);
    this.envScene.add(envDome);
  }

  public setHdriSet(hdris: Partial<LoadedHdriSet>): void {
    this.hdriSet = hdris;
    this.activeHdriKey = null; // Force immediate refresh on next update
  }

  public applyGraphicsOptions(opts: {
    shadows: ShadowQuality;
    reflections: ReflectionsQuality;
    fogScale: number;
  }): void {
    this.reflectionsQuality = opts.reflections;
    this.fogScale = opts.fogScale;
    this.activeHdriKey = null; // Re-apply environment & background state cleanly on next update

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

  public setInteriorMode(active: boolean): void {
    this.interiorMode = active;
    // Keep sunLight.visible, hemiLight.visible, and scene.fog constant (zero intensity/density indoors)
    // so entering or exiting buildings NEVER triggers a synchronous GLSL shader recompilation!
    if (active) {
      this.skyMesh.visible = false;
      this.sunLight.intensity = 0;
      this.hemiLight.intensity = 0;
      this.fog.density = 0;
      this.scene.background = INTERIOR_BG;
      this.scene.environmentIntensity = this.reflectionsQuality === 'off' ? 0 : 0.42;
    } else {
      this.activeHdriKey = null; // Force immediate HDRI/sky restoration on next update
      this.lastEnvHour = -999;
    }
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

    this.tmpZenith.copy(DAY_ZENITH).lerp(SUNSET_ZENITH, sunsetBand).lerp(NIGHT_ZENITH, nightFactor);
    this.tmpHorizon.copy(DAY_HORIZON).lerp(SUNSET_HORIZON, sunsetBand).lerp(NIGHT_HORIZON, nightFactor);
    this.tmpSunColor.copy(DAY_SUN).lerp(SUNSET_SUN, sunsetBand).lerp(MOON_SUN, nightFactor);
    this.tmpGround.setHex(0x1a2838).lerp(NIGHT_GROUND, nightFactor);

    this.uniforms.uZenithColor.value.copy(this.tmpZenith);
    this.uniforms.uHorizonColor.value.copy(this.tmpHorizon);
    this.uniforms.uGroundColor.value.copy(this.tmpGround);
    this.uniforms.uSunDir.value.copy(this.tmpSunDir);
    this.uniforms.uSunColor.value.copy(this.tmpSunColor);
    this.uniforms.uNightFactor.value = nightFactor;
    this.uniforms.uSunsetFactor.value = sunsetBand;
    this.uniforms.uTime.value = elapsedSec;

    this.skyMesh.position.copy(focusPos);

    if (this.interiorMode) {
      this.skyMesh.visible = false;
      this.sunLight.intensity = 0;
      this.hemiLight.intensity = 0;
      this.fog.density = 0;
      this.scene.background = INTERIOR_BG;
      this.scene.environmentIntensity = this.reflectionsQuality === 'off' ? 0 : 0.42;
      this.updateResult.nightFactor = nightFactor;
      this.updateResult.timeLabel = formatTimeLabel(h);
      return this.updateResult;
    }

    // Use real Poly Haven photographic HDRI sky & reflections when loaded; fall back to procedural PMREM
    const desiredKey: keyof LoadedHdriSet =
      nightFactor > 0.55 ? 'night' : sunsetBand > 0.35 || h < 8.5 || h > 15.8 ? 'sunset' : 'midday';
    const loadedHdri = this.hdriSet[desiredKey] ?? this.hdriSet.sunset ?? this.hdriSet.midday;

    if (loadedHdri) {
      if (this.activeHdriKey !== desiredKey) {
        this.activeHdriKey = desiredKey;
        this.scene.environment = this.reflectionsQuality === 'off' ? null : loadedHdri.env;
        this.scene.background = loadedHdri.bg;
        this.scene.backgroundBlurriness = 0;
        this.skyMesh.visible = false;
      }
      const envScale = this.reflectionsQuality === 'full' ? 1.0 : this.reflectionsQuality === 'standard' ? 0.88 : 0.0;
      this.scene.environmentIntensity = lerp(0.6, 0.36, nightFactor) * envScale;
      this.scene.backgroundIntensity = lerp(1.04, 0.58, nightFactor);
    } else {
      this.skyMesh.visible = !this.interiorMode;
      if (this.reflectionsQuality === 'off') {
        this.scene.environment = null;
      } else {
        const hourDiff = Math.abs(h - this.lastEnvHour);
        if (hourDiff > 2.0 || this.envRenderTarget === null) {
          this.ensureProceduralPmrem();
          this.lastEnvHour = h;
          const nextRT = this.pmrem!.fromScene(this.envScene!, 0.035);
          this.scene.environment = nextRT.texture;
          const envScale = this.reflectionsQuality === 'full' ? 1.0 : 0.88;
          this.scene.environmentIntensity = lerp(0.6, 0.36, nightFactor) * envScale;
          this.envRenderTarget?.dispose();
          this.envRenderTarget = nextRT;
        }
      }
    }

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
    this.sunLight.intensity = (lerp(3.4, 0.62, nightFactor) - sunsetBand * 0.25) * noIblBoost;

    this.hemiLight.color.copy(this.tmpHorizon).lerp(DAY_HEMI_SKY_TINT, 0.45);
    this.hemiLight.groundColor.copy(DAY_HEMI_GROUND).lerp(NIGHT_HEMI_GROUND, nightFactor);
    // Without IBL the hemisphere is the only fill, so it takes over the environment's share.
    this.hemiLight.intensity = lerp(0.45, 0.32, nightFactor) * (this.reflectionsQuality === 'off' ? 1.9 : 1.0);

    this.fog.color.copy(this.tmpHorizon).lerp(this.tmpZenith, 0.25);
    // Humid coastal aerial perspective: ~10% haze at 300 m and ~30% at 600 m, so distant blocks
    // recede (and their lower detail softens) instead of reading as crisp as the foreground.
    this.fog.density = (lerp(0.0011, 0.0012, nightFactor) + sunsetBand * 0.0001) * this.fogScale;

    this.updateResult.nightFactor = nightFactor;
    this.updateResult.timeLabel = formatTimeLabel(h);
    return this.updateResult;
  }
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
