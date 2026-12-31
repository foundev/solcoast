import * as THREE from 'three';
import { type Kits, type P3, seeded } from './meshKit';

const LEAF = [0x4f9a4a, 0x5fae52, 0x438a47, 0x74b957];

/** A leaning coconut palm. */
export function buildPalm(k: Kits, id: string, x: number, y: number, z: number, height: number, straight = false, far = false): void {
  const rnd = seeded(id);
  const lean = rnd() * Math.PI * 2, bend = straight ? 0 : height * (0.08 + rnd() * 0.14), bark = straight ? [0xc9c4b8, 0xbdb7aa] : [0xa58d72, 0x98805f];
  const spine = (t: number) => new THREE.Vector3(x + Math.cos(lean) * bend * t * t, y + height * t, z + Math.sin(lean) * bend * t * t);
  const rings = far ? 3 : 18, seg = far ? 5 : 10;
  const ring = (i: number, wide: number): P3[] => {
    const t = i / rings, c = spine(t), r = (0.21 - 0.09 * t + 0.13 * Math.pow(1 - t, 7)) * wide;
    return Array.from({ length: seg }, (_, j) => { const a = (j / seg) * Math.PI * 2; return [c.x + Math.sin(a) * r, c.y, c.z + Math.cos(a) * r] as const; });
  };
  for (let i = 0; i < rings; i++) {
    const lo = ring(i, 1.0), hi = ring(i + 1, far ? 1 : 1.07);
    for (let j = 0; j < seg; j++) { const n = (j + 1) % seg; k.solid.quad(lo[j], lo[n], hi[n], hi[j], bark[i % 2], bark[(i + 1) % 2]); }
  }
  const top = spine(1), up = new THREE.Vector3(0, 1, 0);
  if (!far) for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2 + rnd(); k.solid.add(new THREE.IcosahedronGeometry(0.17, 0), 0x8f7b3a, new THREE.Matrix4().makeTranslation(top.x + Math.cos(a) * 0.2, top.y - 0.18, top.z + Math.sin(a) * 0.2)); }
  const fronds = far ? 11 : 15 + Math.floor(rnd() * 4);
  for (let f = 0; f < fronds; f++) {
    const tier = f / fronds, a = f * 2.399 + rnd() * 0.3, len = height * 0.13 + 1.75 + rnd() * 0.5;
    const rise = 1.05 - tier * 1.35, dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), across = new THREE.Vector3().crossVectors(up, dir);
    const rib = (t: number) => top.clone().addScaledVector(dir, len * t * (1 - 0.12 * t)).addScaledVector(up, len * (rise * t * 0.62 - 0.72 * t * t));
    const color = LEAF[Math.floor(rnd() * LEAF.length)], n = far ? 4 : 12;
    for (let i = 1; i <= n; i++) {
      const t = i / n, c = rib(t), c2 = rib(Math.min(1, t + 0.9 / n)), fwd = rib(Math.min(1, t + 0.5 / n)).sub(rib(t - 0.5 / n)).normalize();
      const reach = len * 0.31 * Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.86)) + 0.08;
      for (const s of [-1, 1]) {
        const tip = c.clone().addScaledVector(across, s * reach).addScaledVector(fwd, reach * 0.62).addScaledVector(up, -reach * 0.42);
        const mid = c2.clone().addScaledVector(across, s * reach * 0.42).addScaledVector(fwd, reach * 0.3).addScaledVector(up, -reach * 0.08);
        k.leaf.quad([c.x, c.y, c.z], [c2.x, c2.y, c2.z], [mid.x, mid.y, mid.z], [tip.x, tip.y, tip.z], color, LEAF[3]);
      }
    }
  }
}
