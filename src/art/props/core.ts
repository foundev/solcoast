import * as THREE from 'three';
import { type Kits, MeshKit } from '../meshKit';

/** The colours a venue furnishes itself in. */
export interface Tone {
  fabric: number;
  /** Cushions and second seat colour. */
  second: number;
  wood: number;
  metal: number;
  stone: number;
  accent: number;
}

export const HOUSE: Tone = { fabric: 0x2f8f8c, second: 0xffb38a, wood: 0xb07a4c, metal: 0xe3b866, stone: 0xf6f1e7, accent: 0xff6f61 };

export type Draw = (k: Kits, t: Tone) => void;

export const INK = 0x22262c, WHITE = 0xfbf8f1, CHROME = 0xd9e1e4, STEEL = 0x8f9aa3, DARK = 0x3a4149, RUBBER = 0x1b1d21, LEAVES = [0x4f9450, 0x3f8248, 0x68a955, 0x2f7046];

/** Box with soft edges. */
export function pad(m: MeshKit, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: number, r = 0.05): void {
  m.bevel(x0, y0, z0, x1, y1, z1, Math.min(r, (x1 - x0) * 0.49, (y1 - y0) * 0.49, (z1 - z0) * 0.49), color);
}

const spin = new THREE.Euler(), turn = new THREE.Quaternion(), where = new THREE.Vector3(), grow = new THREE.Vector3();
export function pose(x: number, y: number, z: number, ry = 0, rx = 0, rz = 0, scale = 1): THREE.Matrix4 {
  return new THREE.Matrix4().compose(where.set(x, y, z), turn.setFromEuler(spin.set(rx, ry, rz, 'YXZ')), grow.setScalar(scale));
}

/** Draws something at another place, turned; can be nested. */
export function within(k: Kits, m: THREE.Matrix4, draw: () => void): void {
  const all = Object.values(k) as MeshKit[], before = all.map((a) => a.place), next = before[0] ? before[0].clone().multiply(m) : m;
  for (const a of all) a.place = next;
  draw();
  all.forEach((a, i) => { a.place = before[i]; });
}

/** Four slim legs under a rectangle, leaning out a little. */
export function legs(m: MeshKit, w: number, d: number, h: number, color: number, r = 0.018, lean = 0.04): void {
  for (const x of [-1, 1]) for (const z of [-1, 1]) m.rod([x * (w / 2 - 0.06), h, z * (d / 2 - 0.06)], [x * (w / 2 - 0.06 + lean), 0, z * (d / 2 - 0.06 + lean)], r * 1.25, color, 8, r * 0.75);
}

export function wheels(m: MeshKit, w: number, d: number, r = 0.05): void {
  for (const x of [-1, 1]) for (const z of [-1, 1]) m.rod([x * w / 2 - 0.014, r, z * d / 2], [x * w / 2 + 0.014, r, z * d / 2], r, RUBBER, 12);
}

/** A lit screen in a dark frame, facing +Z. */
export function screen(k: Kits, x: number, y: number, z: number, w: number, h: number, color: number, rows = 3, frame = INK): void {
  k.solid.box(x - w / 2 - 0.02, y - h / 2 - 0.02, z - 0.03, x + w / 2 + 0.02, y + h / 2 + 0.02, z, frame);
  k.glow.quad([x - w / 2, y - h / 2, z + 0.004], [x + w / 2, y - h / 2, z + 0.004], [x + w / 2, y + h / 2, z + 0.004], [x - w / 2, y + h / 2, z + 0.004], mix(color, 0x05080c, 0.62), mix(color, 0x05080c, 0.42));
  for (let i = 0; i < rows; i++) {
    const v = y + h / 2 - (h * (i + 0.7)) / (rows + 0.4), l = w * (0.35 + ((i * 7) % 5) * 0.11), t = Math.min(0.03, h / rows / 4);
    k.glow.box(x - w * 0.42, v - t, z, x - w * 0.42 + l, v + t, z + 0.007, i ? mix(color, 0xffffff, 0.3) : 0xffffff);
  }
}

export function mix(a: number, b: number, t: number): number {
  const c = (s: number) => Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t);
  return (c(16) << 16) | (c(8) << 8) | c(0);
}

export function bottle(m: MeshKit, x: number, y: number, z: number, h: number, color: number, r = h * 0.14): void {
  m.round(x, y, z, r, r, h * 0.58, color, 8); m.round(x, y + h * 0.58, z, r, r * 0.35, h * 0.14, color, 8); m.round(x, y + h * 0.72, z, r * 0.35, r * 0.35, h * 0.28, color, 6);
}

const SPINES = [0xe4572e, 0x2e86ab, 0xf2c14e, 0x3d405b, 0xf7f3e8, 0x81b29a, 0xb23a48];
/** A run of book spines standing on a shelf along X, facing +Z. */
export function books(m: MeshKit, x0: number, x1: number, y: number, z: number, h: number, seed = 1): void {
  let x = x0, i = seed;
  while (x < x1 - 0.03) { const w = 0.025 + ((i * 13) % 5) * 0.007, t = h * (0.72 + ((i * 7) % 4) * 0.09); m.box(x, y, z - 0.09, x + w, y + t, z + 0.09 - ((i * 3) % 3) * 0.012, SPINES[(i * 5) % SPINES.length]); x += w + 0.003 + (i % 6 === 0 ? 0.05 : 0); i++; }
}

/** Broad leaves arching out of a pot. */
export function fronds(k: Kits, x: number, y: number, z: number, reach: number, high: number, n: number, wide: number, seed = 1): void {
  for (let i = 0; i < n; i++) {
    const a = i * 2.4 + seed, up = high * (0.55 + ((i * 7) % 6) * 0.09), far = reach * (0.7 + ((i * 5) % 4) * 0.1), c = LEAVES[(i + seed) % 4], s = Math.sin(a), q = Math.cos(a), pts: [number, number, number][] = [];
    for (let j = 0; j <= 4; j++) { const t = j / 4; pts.push([x + s * far * t * t * 0.6 + s * far * t * 0.4, y + up * Math.sin(t * 1.9) / Math.sin(1.57), z + q * far * t * t * 0.6 + q * far * t * 0.4]); }
    for (let j = 0; j < 4; j++) {
      const w = (t: number) => wide * Math.sin(Math.min(1, t * 1.15 + 0.06) * Math.PI), w0 = w(j / 4), w1 = w((j + 1) / 4), p = pts[j], o = pts[j + 1];
      for (const e of [-1, 1]) k.leaf.quad([p[0], p[1], p[2]], [p[0] + q * w0 * e, p[1] + w0 * 0.3, p[2] - s * w0 * e], [o[0] + q * w1 * e, o[1] + w1 * 0.3, o[2] - s * w1 * e], [o[0], o[1], o[2]], e > 0 ? c : mix(c, 0xffffff, 0.12));
    }
  }
}

export function pot(m: MeshKit, r: number, h: number, color: number): void {
  m.round(0, 0, 0, r * 0.72, r, h, color, 20); m.round(0, h, 0, r * 1.06, r * 1.06, 0.03, color, 20); m.round(0, h + 0.031, 0, r * 0.94, r * 0.94, 0.004, 0x4a3426, 16);
}
