import * as THREE from 'three';
import { type Kits, type P3, seeded } from './meshKit';
import { growOrPlant } from './plants';
import { mix } from './props/core';

const GREEN = [0x4f9450, 0x3f8248, 0x68a955, 0x2f7046];
const BLOOM = [0xff5d8f, 0xff8a4c, 0xffd23f, 0xf7f3ff];

const ball = (detail: number) => { const p = new THREE.IcosahedronGeometry(1, detail).toNonIndexed().getAttribute('position'), out: P3[] = []; for (let i = 0; i < p.count; i++) out.push([p.getX(i), p.getY(i), p.getZ(i)]); return out; };
const FINE = ball(1), COARSE = ball(0);
const shade = (c: number, t: number): number => mix(c, t > 0 ? 0xf3e58a : 0x12302e, Math.abs(t));

/** A lump of leaves: a rough ball whose facets are lighter on top and darker underneath. */
export function clump(k: Kits, rnd: () => number, x: number, y: number, z: number, rx: number, ry: number, rz: number, color: number, rough = 0.2, fine = true): void {
  const a = rnd() * 6.3, b = rnd() * 6.3, c = rnd() * 6.3, faces = fine ? FINE : COARSE, swell = fine ? 1 : 1.12;
  const at = (p: P3): P3 => { const r = swell * (1 + rough * (Math.sin(p[0] * 4.1 + a) * Math.sin(p[2] * 3.7 + b) + 0.6 * Math.sin(p[1] * 6.3 + p[0] * 5.2 + c))); return [x + p[0] * rx * r, y + p[1] * ry * r, z + p[2] * rz * r]; };
  for (let i = 0; i < faces.length; i += 3) {
    const p = faces[i], q = faces[i + 1], o = faces[i + 2], up = (p[1] + q[1] + o[1]) / 3, e = at(o);
    k.solid.quad(at(p), at(q), e, e, shade(color, up * (up > 0 ? 0.24 : 0.42) + (rnd() - 0.5) * 0.16));
  }
}

/** A rounded, flowering shrub. */
export function buildShrub(k: Kits, id: string, x: number, y: number, z: number, r: number): void {
  growOrPlant(k, 'shrub', id, x, y, z, r / 0.5, growShrub);
}

function growShrub(k: Kits, id: string): void {
  const rnd = seeded(id), bloom = BLOOM[Math.floor(rnd() * BLOOM.length)], flowers = rnd() < 0.7, r = 0.5;
  for (let i = 0; i < 3; i++) {
    const a = rnd() * 6.28 + i * 2.1, d = i ? r * 0.5 : 0, s = r * (i ? 0.62 + rnd() * 0.2 : 0.9);
    clump(k, rnd, Math.cos(a) * d, s * 0.62, Math.sin(a) * d, s, s * 0.86, s, GREEN[Math.floor(rnd() * GREEN.length)], 0.16, i === 0);
  }
  if (flowers) for (let f = 0; f < 9; f++) {
    const b = f * 2.4, e = 0.4 + rnd() * 0.9, c = Math.cos(e) * r * 0.95, s = 0.06 + rnd() * 0.03;
    k.solid.add(new THREE.OctahedronGeometry(s, 0), bloom, new THREE.Matrix4().makeTranslation(Math.cos(b) * c, r * 0.63 + Math.sin(e) * r * 0.78, Math.sin(b) * c));
  }
}

/** Pavement table for two under a striped umbrella. */
export function buildCafeTable(k: Kits, x: number, y: number, z: number, a: number, b: number, turn: number): void {
  k.solid.round(x, y, z, 0.24, 0.24, 0.04, 0xe9e4d8, 14); k.solid.round(x, y, z, 0.03, 0.03, 2.5, 0xf5f1e8, 8); k.solid.round(x, y + 0.72, z, 0.42, 0.42, 0.04, 0xfdfbf5, 18);
  for (let i = 0; i < 12; i++) {
    const p = turn + (i / 12) * 6.2832, q = turn + ((i + 1) / 12) * 6.2832, r = 1.25, c = i % 2 ? a : b;
    const e = [x + Math.sin(p) * r, y + 2.12, z + Math.cos(p) * r] as const, f = [x + Math.sin(q) * r, y + 2.12, z + Math.cos(q) * r] as const, t = [x, y + 2.62, z] as const;
    k.leaf.quad(e, f, t, t, c); k.leaf.quad([e[0], e[1] - 0.17, e[2]], [f[0], f[1] - 0.17, f[2]], f, e, c);
  }
  for (const s of [-1, 1]) {
    const cx = x + Math.sin(turn) * 0.72 * s, cz = z + Math.cos(turn) * 0.72 * s, bx = Math.sin(turn) * 0.2 * s, bz = Math.cos(turn) * 0.2 * s;
    k.solid.box(cx - 0.21, y + 0.42, cz - 0.21, cx + 0.21, y + 0.47, cz + 0.21, a);
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) k.solid.box(cx + u * 0.18 - 0.015, y, cz + v * 0.18 - 0.015, cx + u * 0.18 + 0.015, y + 0.42, cz + v * 0.18 + 0.015, 0xf5f1e8);
    k.solid.box(cx + bx - 0.2 * Math.abs(Math.cos(turn)) - 0.02, y + 0.47, cz + bz - 0.2 * Math.abs(Math.sin(turn)) - 0.02, cx + bx + 0.2 * Math.abs(Math.cos(turn)) + 0.02, y + 0.88, cz + bz + 0.2 * Math.abs(Math.sin(turn)) + 0.02, a);
  }
}
