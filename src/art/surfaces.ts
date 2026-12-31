import * as THREE from 'three';
import { type Kits, type P2, newKits } from './meshKit';

/** Seconds since start, for swaying leaves and moving water. */
export const clock = { value: 0 };

const flat = (options: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ vertexColors: true, ...options });

/** The handful of materials every model in the game is drawn with. */
export const surfaces = {
  solid: flat({ roughness: 0.82 }),
  paint: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, clearcoat: 0.9, clearcoatRoughness: 0.08 }),
  glass: flat({ roughness: 0.08, metalness: 0.35, envMapIntensity: 1.3 }),
  glow: new THREE.MeshBasicMaterial({ vertexColors: true }),
  room: flat({ roughness: 0.12, emissive: 0xffc98a, emissiveIntensity: 0 }),
  pool: new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
  leaf: flat({ roughness: 0.7, side: THREE.DoubleSide }),
  clear: flat({ roughness: 0.04, metalness: 0.1, transparent: true, opacity: 0.24, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.4 }),
};
// Vertex colours are stored as square roots (see MeshKit), so every material squares them.
const square = (shader: { vertexShader: string }) => { shader.vertexShader = shader.vertexShader.replace('#include <color_vertex>', '#include <color_vertex>\nvColor.rgb *= vColor.rgb;'); };
for (const m of Object.values(surfaces)) m.onBeforeCompile = square;
surfaces.leaf.onBeforeCompile = (shader) => {
  square(shader);
  shader.uniforms.uTime = clock;
  shader.vertexShader = `uniform float uTime;\n${shader.vertexShader}`.replace(
    '#include <begin_vertex>',
    '#include <begin_vertex>\nfloat sway = uTime * 1.4 + position.x * .31 + position.z * .43; transformed += vec3(sin(sway), .35 * sin(sway * 1.7), cos(sway * .8)) * .055;',
  );
};

/** Where the player is as the camera sees them; plants in the way turn see-through. All zero switches this off. */
export const peek = { value: new THREE.Vector3() };
const seeThrough = (base: THREE.MeshStandardMaterial, key: string): THREE.MeshStandardMaterial => {
  const m = base.clone(), inner = base.onBeforeCompile;
  m.onBeforeCompile = (shader, renderer) => {
    inner.call(m, shader, renderer);
    shader.uniforms.uPeek = peek;
    // vViewPosition points from the surface to the eye. A dot pattern thins out what stands in the line of sight.
    shader.fragmentShader = `uniform vec3 uPeek;\n${shader.fragmentShader}`.replace(
      '#include <clipping_planes_fragment>',
      `#include <clipping_planes_fragment>
float sight = dot(uPeek, uPeek);
if (sight > 1.) {
  float along = -dot(vViewPosition, uPeek) / sight, aside = length(vViewPosition + uPeek * clamp(along, 0., 1.));
  float keep = max(smoothstep(.72, .9, along), smoothstep(.45, 1.15, aside));
  if (keep < .995 && keep < fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) + .02) discard;
}`,
    );
  };
  m.customProgramCacheKey = () => key;
  return m;
};
/** What trees and shrubs outdoors are made of. */
export const plantSurfaces = { solid: seeThrough(surfaces.solid, 'plant-solid'), leaf: seeThrough(surfaces.leaf, 'plant-leaf') };

export type Surface = keyof Kits;
const ORDER: readonly Surface[] = ['solid', 'glass', 'glow', 'room', 'leaf', 'pool', 'clear'];

/** Plain materials whose colours are used as they are. */
export const vivid = {
  /** Darkens what is behind it: white leaves it alone, black hides it. */
  shade: new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, premultipliedAlpha: true, blending: THREE.MultiplyBlending, depthWrite: false, fog: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
};

/** One mesh per surface used. `painted` gives solid parts a car-body shine. */
export function meshesOf(k: Kits, painted = false, around?: P2): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  for (const key of ORDER) {
    if (k[key].empty) continue;
    const g = k[key].build(key === 'leaf' ? undefined : around), m = new THREE.Mesh(g, key === 'solid' && painted ? surfaces.paint : surfaces[key]);
    if (g.userData.unit && around) { m.position.set(around[0], 0, around[1]); m.scale.fromArray(g.userData.unit); }
    m.name = key;
    m.castShadow = key === 'solid' || key === 'leaf';
    m.receiveShadow = key !== 'glow' && key !== 'pool' && key !== 'clear';
    out.push(m);
  }
  return out;
}

/** Builds a model with its own meshes and returns it as a group. */
export function model(make: (k: Kits) => void, painted = false): THREE.Group {
  const k = newKits(), g = new THREE.Group();
  make(k);
  for (const m of meshesOf(k, painted)) g.add(m);
  return g;
}

const BRIGHT = 0.75;

/** Sets how strongly signs, windows and lamp light shine. */
export function lightCity(night: number, dusk: number): void {
  const evening = Math.max(night, dusk * 0.7), lamps = Math.max(night, dusk * 0.35);
  surfaces.pool.color.setScalar(lamps * 0.8 * BRIGHT);
  surfaces.pool.visible = lamps > 0.03;
  surfaces.glow.color.setScalar(THREE.MathUtils.lerp(0.85, 2.4, Math.max(night, dusk * 0.6)) * BRIGHT);
  surfaces.room.color.setScalar(THREE.MathUtils.lerp(0.1, 0.5, evening));
  surfaces.room.emissiveIntensity = evening * 0.95 * BRIGHT;
}
