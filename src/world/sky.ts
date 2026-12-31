import * as THREE from 'three';
import { clock, lightCity } from '../art/surfaces';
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
  /** 0 = day, 1 = night. */
  nightFactor: number;
  timeLabel: string;
}

/** Shared with the sea, which reflects the same sky. */
export const skyUniforms = { uSun: { value: new THREE.Vector3(0, 1, 0) }, uNight: { value: 0 }, uDusk: { value: 0 }, uTime: clock };

export const SKY_COLOR = /* glsl */ `
uniform vec3 uSun; uniform float uNight; uniform float uDusk; uniform float uTime;
float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*n(p);p=p*2.03+7.1;a*=.5;}return s;}
vec3 air(vec3 d){
  float e=max(d.y,0.);
  vec3 day=mix(vec3(.62,.83,.93),vec3(.10,.36,.74),pow(e,.55));
  vec3 dusk=mix(vec3(1.0,.50,.30),vec3(.24,.20,.48),pow(e,.5));
  vec3 night=mix(vec3(.16,.11,.26),vec3(.015,.022,.085),pow(e,.5));
  return mix(mix(day,dusk,uDusk),night,uNight);
}`;

const SKY = /* glsl */ `
varying vec3 vDir;
${SKY_COLOR}
void main(){
  vec3 d=normalize(vDir), c=air(d);
  float s=max(dot(d,uSun),0.);
  c+=vec3(1.,.82,.55)*(pow(s,900.)*6.+pow(s,14.)*.16)*(1.-uNight);
  vec3 g=d*140.; vec3 cell=floor(g); float star=step(.9965,h(cell.xz+cell.y*17.3))*smoothstep(.5,.0,length(fract(g)-.5));
  c+=vec3(.8,.85,1.)*star*uNight*smoothstep(.02,.3,d.y);
  vec2 q=d.xz/(d.y+.16)*1.1+uTime*.0016; float m=fbm(q); float cl=smoothstep(.52,.72,m)*smoothstep(.02,.16,d.y);
  float under=smoothstep(.52,.9,fbm(q+uSun.xz*.14));
  vec3 cc=mix(mix(vec3(1.),vec3(.74,.80,.88),under),mix(vec3(1.,.66,.5),vec3(.45,.30,.45),under),uDusk);
  c=mix(c,mix(cc,vec3(.05,.06,.12),uNight),cl*.9);
  gl_FragColor=vec4(c*.9,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const smooth = (lo: number, hi: number, v: number) => THREE.MathUtils.smoothstep(v, lo, hi);
/** Share of outdoor sky light that reaches a room. */
const INDOOR_SHARE = 0.55;
const BRIGHT = 0.75;

const DAY = { sun: new THREE.Color(0xfff1d8), up: new THREE.Color(0xbfe2ff), down: new THREE.Color(0xe2c9a4), haze: new THREE.Color(0xc4e2ea) };
const DUSK = { sun: new THREE.Color(0xff9a5c), up: new THREE.Color(0xd8a0b8), haze: new THREE.Color(0xf0a98c) };
const NIGHT = { sun: new THREE.Color(0x8fa8e0), up: new THREE.Color(0x5f6cab), down: new THREE.Color(0x453a50), haze: new THREE.Color(0x1a1a34) };
const MOON = new THREE.Vector3(0.4, 0.8, 0.3).normalize();

/** Sky, sun, moon, haze and reflections for any hour of the day. */
export class SkySystem {
  private readonly sun = new THREE.DirectionalLight(0xffffff, 3);
  private readonly fill = new THREE.HemisphereLight(0xffffff, 0xffffff, 1);
  private readonly fog = new THREE.Fog(0xc4e2ea, 140, 700);
  private readonly pmrem: THREE.PMREMGenerator;
  private readonly envScene = new THREE.Scene();
  private environment: THREE.WebGLRenderTarget | null = null;
  private environmentHour = NaN;
  private reflections: ReflectionsQuality = 'full';
  private fogScale = 1;
  private texel = 0.04;
  private indoors = false;
  private readonly lit = new THREE.Vector3();
  private readonly focus = new THREE.Vector3();
  private readonly result: SkyUpdateResult = { sunDirection: skyUniforms.uSun.value, sunColor: this.sun.color, fogColor: this.fog.color, nightFactor: 0, timeLabel: '' };

  constructor(private readonly scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
    // Only the camera's rotation matters: the sky is infinitely far away, whatever the draw distance.
    const material = new THREE.ShaderMaterial({ uniforms: skyUniforms, side: THREE.BackSide, depthWrite: false, depthTest: false, fragmentShader: SKY, vertexShader: 'varying vec3 vDir;void main(){vDir=position;gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);}' });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(200, 32, 20), material);
    dome.renderOrder = -1000;
    dome.frustumCulled = false;
    dome.name = 'sky';
    this.envScene.add(dome.clone());
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.sun.castShadow = true;
    this.sun.shadow.bias = -0.0002;
    this.sun.shadow.normalBias = 0.04;
    Object.assign(this.sun.shadow.camera, { near: 1, far: 360 });
    this.applyGraphicsOptions({ shadows: 'high', reflections: 'full', fogScale: 1 });
    scene.fog = this.fog;
    scene.add(dome, this.sun, this.sun.target, this.fill);
  }

  applyGraphicsOptions(options: { shadows: ShadowQuality; reflections: ReflectionsQuality; fogScale: number }): void {
    this.reflections = options.reflections;
    this.fogScale = options.fogScale;
    this.environmentHour = NaN;
    this.sun.castShadow = options.shadows !== 'off';
    if (!this.sun.castShadow) return;
    const [size, reach] = options.shadows === 'high' ? [4096, 78] : options.shadows === 'medium' ? [2048, 64] : [1024, 46];
    this.texel = (reach * 2) / size;
    Object.assign(this.sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach });
    this.sun.shadow.camera.updateProjectionMatrix();
    if (this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
  }

  /** Indoors the world outside stays lit, but only part of the sky's light gets in. */
  setIndoors(active: boolean): void {
    this.indoors = active;
  }

  update(hours: number, elapsed: number, focus: THREE.Vector3): SkyUpdateResult {
    const hour = ((hours % 24) + 24) % 24, angle = ((hour - 6) / 12) * Math.PI, up = Math.sin(angle);
    const dir = skyUniforms.uSun.value.set(Math.cos(angle), Math.max(up, -0.3), 0.42).normalize();
    const night = smooth(-0.02, 0.16, -up), dusk = (1 - smooth(0.05, 0.42, Math.abs(up))) * (1 - night);
    clock.value = elapsed;
    skyUniforms.uNight.value = night;
    skyUniforms.uDusk.value = dusk;
    lightCity(night, dusk);

    this.lit.copy(dir).lerp(MOON, smooth(0.35, 0.65, night));
    // Light falls more steeply than the visible sun sets, so streets and sand stay bright in the evening.
    if (this.lit.y < 0.44) this.lit.y = 0.44;
    this.lit.normalize();
    // Moving the shadow map in whole texels keeps shadow edges still while walking.
    this.focus.copy(focus).divideScalar(this.texel).round().multiplyScalar(this.texel);
    this.sun.position.copy(this.focus).addScaledVector(this.lit, 170);
    this.sun.target.position.copy(this.focus);
    this.sun.target.updateMatrixWorld();
    this.sun.color.copy(DAY.sun).lerp(DUSK.sun, dusk).lerp(NIGHT.sun, night);
    const plain = this.reflections === 'off';
    this.sun.intensity = lerp(3.6, 1.05, night) * BRIGHT;
    this.fill.color.copy(DAY.up).lerp(DUSK.up, dusk).lerp(NIGHT.up, night);
    this.fill.groundColor.copy(DAY.down).lerp(NIGHT.down, Math.max(night, dusk * 0.5));
    this.fill.intensity = (lerp(0.62, 1.8, night) + dusk * 0.9) * BRIGHT * (plain ? 1.9 : 1) * (this.indoors ? INDOOR_SHARE : 1);
    if (this.indoors && !this.sun.castShadow) this.sun.intensity = 0;

    this.fog.color.copy(DAY.haze).lerp(DUSK.haze, dusk).lerp(NIGHT.haze, night).multiplyScalar(0.9);
    this.fog.near = lerp(170, 120, night) / this.fogScale;
    this.fog.far = lerp(1150, 950, night) / this.fogScale;

    if (plain) this.scene.environment = null;
    else if (!(Math.abs(hour - this.environmentHour) < 0.12)) {
      const next = this.pmrem.fromScene(this.envScene, 0, 1, 400);
      this.environment?.dispose();
      this.environment = next;
      this.environmentHour = hour;
      this.scene.environment = next.texture;
    }
    this.scene.environmentIntensity = lerp(0.75, 0.6, night) * BRIGHT * (this.reflections === 'full' ? 1 : 0.9) * (this.indoors ? INDOOR_SHARE : 1);

    this.result.nightFactor = clamp(night, 0, 1);
    this.result.timeLabel = formatTimeLabel(hour);
    return this.result;
  }
}

export function formatTimeLabel(hours: number): string {
  const hour = ((hours % 24) + 24) % 24, hh = Math.floor(hour), mm = Math.floor((hour - hh) * 60);
  const period = hour >= 5.5 && hour < 8 ? 'DAWN' : hour >= 8 && hour < 16.2 ? 'SUNNY' : hour >= 16.2 && hour < 19.3 ? 'GOLDEN HOUR' : 'CLEAR NIGHT';
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')} ${period}`;
}
