import * as THREE from 'three';
import { surfaces } from './surfaces';
import { headLamp, tailLamp } from './vehicles';

/** A round soft-edged spot, worked out from a formula. `solidity` 0 fades from the middle, 1 stays full until near the edge. */
export function softDot(solidity: number): THREE.DataTexture {
  const n = 64, data = new Uint8Array(n * n * 4).fill(255);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const d = Math.hypot(x + 0.5 - n / 2, y + 0.5 - n / 2) / (n / 2), t = THREE.MathUtils.clamp((1 - d) / (1 - solidity * 0.7), 0, 1);
    data[(y * n + x) * 4 + 3] = Math.round(255 * (solidity > 0 ? t * t * (3 - 2 * t) : t * t * t));
  }
  const tex = new THREE.DataTexture(data, n, n);
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}
export const puffDot = softDot(0.7), glowDot = softDot(0);

const lit = (m: THREE.MeshStandardMaterial, emissive: number, amount: number) => { m.emissive.setHex(emissive); m.emissiveIntensity = amount; return m; };
const halo = (color: number) => new THREE.SpriteMaterial({ map: glowDot, color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });

/** Lamp materials shared by every road vehicle; a vehicle picks the one that fits its state. */
export const lamps = {
  headOff: lit(headLamp(), 0xfff0cf, 0.05), headOn: headLamp(),
  tailOff: lit(tailLamp(), 0xff1c2c, 0.03), tailOn: tailLamp(), tailBrake: lit(tailLamp(), 0xff2030, 2.2),
  blinker: new THREE.MeshBasicMaterial({ color: 0xffa51f }),
  haloHead: halo(0xfff0d0), haloTail: halo(0xff2a3c), haloBrake: halo(0xff2a3c),
  /** Bodywork after a fire. */
  burnt: new THREE.MeshStandardMaterial({ color: 0x2a2b2d, roughness: 0.95, metalness: 0.1 }),
};
lamps.haloBrake.opacity = 0.4;

/** 0 by day, 1 once it is dark enough that lamps throw visible light. */
export const lampDusk = (night: number): number => THREE.MathUtils.clamp((night - 0.28) / 0.45, 0, 1);

export function lightLamps(night: number): void {
  const d = lampDusk(night);
  lamps.headOn.emissiveIntensity = 0.55 + d * 1.5;
  lamps.tailOn.emissiveIntensity = 0.3 + d * 0.9;
  lamps.haloHead.opacity = d * 0.34;
  lamps.haloTail.opacity = d * 0.2;
}

/** Two overlapping fans of light on the road ahead, fading with distance and toward the edges. */
const beam = (() => {
  const rows = [0.2, 1.5, 3.5, 6, 9, 13, 17, 21], bright = [0.05, 0.28, 0.42, 0.38, 0.26, 0.14, 0.05, 0], cols = 15, at: number[] = [], tint: number[] = [], index: number[] = [];
  rows.forEach((far, r) => { for (let c = 0; c < cols; c++) { const u = (c / (cols - 1)) * 2 - 1, v = Math.sqrt(bright[r] * Math.max(0, 1 - u * u) ** 2); at.push(u * (1.2 + far * 0.24), 0, -far); tint.push(v, v * 0.95, v * 0.82); } });
  for (let r = 0; r + 1 < rows.length; r++) for (let c = 0; c + 1 < cols; c++) { const i = r * cols + c; index.push(i, i + 1, i + cols, i + 1, i + cols + 1, i + cols); }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(at, 3)).setAttribute('color', new THREE.Float32BufferAttribute(tint, 3)).setIndex(index);
})();

/** Soft halos in front of the headlamps and behind the tail lamps, and the light the car throws ahead. */
export function carHalos(width: number, front: number, rear: number, headY: number, tailY: number): { head: THREE.Group; tail: THREE.Group } {
  const pair = (m: THREE.SpriteMaterial, x: number, y: number, z: number, size: number) => {
    const g = new THREE.Group();
    for (const s of [-1, 1]) { const p = new THREE.Sprite(m); p.position.set(s * x, y, z); p.scale.set(size, size * 0.7, 1); g.add(p); }
    return g;
  };
  const head = pair(lamps.haloHead, width * 0.36, headY, -front - 0.08, 0.8), road = new THREE.Mesh(beam, surfaces.pool);
  road.position.set(0, 0.05, -front);
  head.add(road);
  return { head, tail: pair(lamps.haloTail, width * 0.36, tailY, rear + 0.08, 0.6) };
}
