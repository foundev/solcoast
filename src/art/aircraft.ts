import type { Kits, P2, P3 } from './meshKit';
import { neonText } from './lettering';
import { CHROME, DARK, INK, RUBBER, STEEL, WHITE, mix, pad, pose, within } from './props/core';

/** Aircraft face -Z, like cars. */
export interface Livery { body: number; belly: number; tail: number; stripe: number; name: string }
export const LIVERIES = {
  sol: { body: 0xfdfaf3, belly: 0xff7a5c, tail: 0xff5d4a, stripe: 0xffc23d, name: 'SOL AIR' },
  palmetto: { body: 0xf3f8f4, belly: 0x1c9c8e, tail: 0x147a72, stripe: 0xbfe36a, name: 'PALMETTO' },
  coastal: { body: 0x2f63a8, belly: 0xf4efe2, tail: 0xffce3a, stripe: 0xffffff, name: 'COASTAL' },
  jet: { body: 0xfaf7f0, belly: 0x24456b, tail: 0x24456b, stripe: 0xe3b04b, name: '' },
  rose: { body: 0xfaf3ee, belly: 0x9c2f56, tail: 0x9c2f56, stripe: 0xf3b6a4, name: '' },
  mint: { body: 0xe9f5ee, belly: 0x2b8f7a, tail: 0x2b8f7a, stripe: 0xf6a04a, name: '' },
  hopper: { body: 0xffc53d, belly: 0xe2553a, tail: 0xe2553a, stripe: 0xfffaf0, name: '' },
  lagoon: { body: 0x3bb7c4, belly: 0xfaf7f0, tail: 0xf2617a, stripe: 0xfaf7f0, name: '' },
} satisfies Record<string, Livery>;

/** Where along the body (0 nose, 1 tail), how wide and how far raised. */
type Spine = readonly (readonly [number, number, number])[];
const LINER: Spine = [[0, 0.03, -0.32], [0.006, 0.2, -0.29], [0.02, 0.42, -0.22], [0.045, 0.66, -0.13], [0.08, 0.86, -0.05], [0.12, 0.97, -0.01], [0.17, 1, 0], [0.4, 1, 0], [0.64, 1, 0], [0.72, 0.95, 0.04], [0.8, 0.8, 0.15], [0.88, 0.57, 0.3], [0.95, 0.32, 0.45], [1, 0.12, 0.56]];

function hull(k: Kits, spine: Spine, r: number, long: number, cy: number, l: Livery) {
  const at = (t: number, a: number, out = 0): P3 => {
    let i = 0; while (i < spine.length - 2 && spine[i + 1][0] < t) i++;
    const [t0, r0, y0] = spine[i], [t1, r1, y1] = spine[i + 1], u = Math.min(1, Math.max(0, (t - t0) / (t1 - t0))), w = (r0 + (r1 - r0) * u) * r + out;
    return [Math.sin(a) * w, cy + (y0 + (y1 - y0) * u) * r + Math.cos(a) * w, (t - 0.5) * long];
  };
  const ring = (t: number, a0: number, a1: number, n: number) => Array.from({ length: n + 1 }, (_, j) => at(t, a0 + ((a1 - a0) * j) / n));
  const T = spine.map((s) => s[0]), split = 1.92, tail = 0.72;
  k.solid.size = 3;
  k.solid.sheet(T.filter((t) => t <= tail).map((t) => ring(t, -split, split, 16)), l.body);
  k.solid.sheet(T.filter((t) => t >= tail).map((t) => ring(t, -split, split, 16)), l.tail);
  k.solid.sheet(T.map((t) => ring(t, split, Math.PI * 2 - split, 10)), l.belly);
  k.solid.size = 0;
  /** A panel lying on the skin. */
  const patch = (surface: 'solid' | 'glass' | 'room', t0: number, t1: number, a0: number, a1: number, color: number, out = 0.012) => {
    const n = Math.ceil((t1 - t0) / 0.025), m = Math.ceil((a1 - a0) / 0.22), v = (i: number) => t0 + ((t1 - t0) * i) / n, w = (j: number) => a0 + ((a1 - a0) * j) / m;
    k[surface].size = Math.sqrt((t1 - t0) * long * (a1 - a0) * r);
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) for (const s of [-1, 1]) { const p = [at(v(i + 1), w(j + 1), out), at(v(i), w(j + 1), out), at(v(i), w(j), out), at(v(i + 1), w(j), out)].map(([x, y, z]): P3 => [x * s, y, z]); if (s < 0) p.reverse(); k[surface].quad(p[0], p[1], p[2], p[3], color); }
    k[surface].size = 0;
  };
  patch('solid', 0.13, tail, split - 0.07, split + 0.05, l.stripe); return { at, patch, z: (t: number) => (t - 0.5) * long };
}

/** Round pod along Z from a list of (z, radius). */
function pod(k: Kits, x: number, y: number, profile: readonly P2[], color: number, seg = 16): void {
  k.solid.sheet(profile.map(([z, r]) => Array.from({ length: seg + 1 }, (_, j): P3 => { const a = (j / seg) * Math.PI * 2; return [x + Math.sin(a) * r, y + Math.cos(a) * r, z]; })), color);
}

function engine(k: Kits, x: number, y: number, z: number, r: number, long: number, shell: number, lip: number): void {
  k.solid.size = 1.2;
  pod(k, x, y, [[z, r * 0.86], [z + 0.12 * r, r * 0.98], [z + 0.3 * r, r * 1.02]], lip);
  pod(k, x, y, [[z + 0.3 * r, r * 1.02], [z + long * 0.45, r], [z + long * 0.8, r * 0.76], [z + long, r * 0.58]], shell);
  pod(k, x, y, [[z + long * 0.96, r * 0.42], [z + long * 1.16, r * 0.1]], STEEL, 10);
  k.solid.size = 0;
  k.solid.rod([x, y, z + 0.22 * r], [x, y, z + 0.12 * r], r * 0.9, DARK, 20); k.solid.rod([x, y, z + 0.12 * r], [x, y, z - 0.08 * r], r * 0.26, WHITE, 10, 0.02);
  for (let i = 0; i < 14; i++) { const a = (i / 14) * 6.2832, b = a + 0.16, q = (t: number, c: number, o: number): P3 => [x + Math.sin(c) * r * t, y + Math.cos(c) * r * t, z + 0.11 * r - o]; k.solid.quad(q(0.24, b, 0), q(0.24, a, 0), q(0.86, a, 0.02), q(0.86, b, 0.02), STEEL); }
  k.solid.rod([x, y, z + long * 0.99], [x, y, z + long * 0.97], r * 0.57, INK, 16);
}

/** Flat tapering surface from `root` to `tip`; each end gives leading edge x,y,z, chord and thickness. */
function blade(k: Kits, root: readonly [P3, number, number], tip: readonly [P3, number, number], color: number, up = false): void {
  const end = ([[x, y, z], c, t]: readonly [P3, number, number], s: number): P3[] => { const o = (d: number, u: number): P3 => (up ? [x + (u * t) / 2, y, z + d * c] : [x, y + (u * t) / 2, z + d * c]); return [o(1, s * 0.15), o(0.3, s), o(0, s * 0.3)]; };
  for (const s of [-1, 1]) { const a = end(root, s), b = end(tip, s), flip = (tip[0][0] < root[0][0]) !== (s < 0) !== up; for (let i = 0; i < 2; i++) { const q = [a[i], b[i], b[i + 1], a[i + 1]]; if (flip) q.reverse(); k.solid.quad(q[0], q[1], q[2], q[3], color, color, 3); } }
  const a = [end(root, 1), end(root, -1)], b = [end(tip, 1), end(tip, -1)];
  for (const i of [0, 2]) { const q = [a[0][i], a[1][i], b[1][i], b[0][i]]; k.solid.quad(q[0], q[1], q[2], q[3], color, color, 2); q.reverse(); k.solid.quad(q[0], q[1], q[2], q[3], color, color, 2); }
  const c = [b[0][0], b[0][1], b[0][2], b[1][2], b[1][1], b[1][0]]; k.solid.poly(c, color); k.solid.poly([...c].reverse(), color);
}

function gear(k: Kits, x: number, z: number, top: number, r: number, pairs: number): void {
  k.solid.rod([x, r, z], [x, top, z], r * 0.22, CHROME, 8); k.solid.rod([x, r * 1.6, z], [x, top, z + r * 1.6], r * 0.12, STEEL, 6);
  for (let i = 0; i < pairs; i++) { const v = z + (i - (pairs - 1) / 2) * r * 2.3; for (const s of [-1, 1]) { k.solid.rod([x + s * r * 0.3, r, v], [x + s * r * 0.95, r, v], r, RUBBER, 16); k.solid.rod([x + s * r * 0.94, r, v], [x + s * r * 0.98, r, v], r * 0.5, CHROME, 10); } }
  if (pairs > 1) k.solid.box(x - r * 0.12, r * 0.85, z - r * 1.4, x + r * 0.12, r * 1.15, z + r * 1.4, STEEL);
}

/** Passenger jet: 43 m long, or a shorter one standing at the same height. */
export function drawAirliner(k: Kits, l: Livery, small = false): void {
  const long = small ? 32 : 42.6, span = small ? 15.6 : 22.8, r = small ? 2.05 : 2.65, cy = small ? 5.35 : 5.45, h = hull(k, LINER, r, long, cy, l), rows = small ? 34 : 48;
  for (let i = 0; i < rows; i++) { const t = 0.165 + (i / (rows - 1)) * 0.56; if (Math.abs(t - 0.205) < 0.008 || Math.abs(t - 0.44) < 0.012 || Math.abs(t - 0.69) < 0.008) continue; h.patch('room', t, t + 0.0068, 1.2, 1.36, i % 5 ? 0x2b4a5a : 0xdfeef2); }
  for (const t of [0.13, 0.436, 0.735]) { h.patch('solid', t, t + 0.026, 1.12, 1.84, mix(t > 0.7 ? l.tail : l.body, 0, 0.16)); h.patch('solid', t + 0.002, t + 0.024, 1.15, 1.81, t > 0.7 ? l.tail : l.body, 0.02); h.patch('room', t + 0.009, t + 0.017, 1.24, 1.36, 0x2b4a5a, 0.026); }
  for (const t of [0.27, 0.752]) h.patch('solid', t, t + 0.055, 1.98, 2.5, mix(l.belly, 0, 0.18));
  for (const [a, b, t0, t1] of [[0.03, 0.34, 0.042, 0.066], [0.38, 0.7, 0.042, 0.068], [0.74, 1.02, 0.046, 0.075]]) h.patch('glass', t0, t1, a, b, 0x16262f, 0.03);
  if (l.name) for (const s of [-1, 1]) neonText(k.solid, (u, y, o) => { const a = 0.62 + (cy + 1.6 - y) * 0.36, p = h.at(0.31 + (s * -u) / long, a, o); return [p[0] * s, p[1], p[2]]; }, l.name, 0, cy + 0.72, small ? 1.1 : 1.5, small ? 0.12 : 0.15, l.tail === l.body ? l.stripe : l.name === 'COASTAL' ? l.stripe : l.tail);
  const wz = -long * 0.11, y = cy - r * 0.72;
  for (const s of [-1, 1]) {
    const tip: P3 = [s * span, y + 1.5, wz + span * 0.56], bend: P3 = [s * span * 0.36, y + 0.45, wz + span * 0.2];
    blade(k, [[s * r * 0.5, y, wz], long * 0.2, 0.95], [bend, long * 0.118, 0.5], 0xd9dfe1); blade(k, [bend, long * 0.118, 0.5], [tip, long * 0.042, 0.18], 0xd9dfe1);
    blade(k, [tip, long * 0.042, 0.16], [[tip[0] + s * 0.5, tip[1] + (small ? 1.5 : 1.9), tip[2] + 1.4], long * 0.022, 0.1], l.tail);
    const ex = s * span * 0.31; engine(k, ex, y - r * 0.42, wz - r * 0.75, r * 0.56, r * 1.75, l.belly === l.body ? l.tail : l.body === 0x2f63a8 ? l.tail : l.belly, CHROME); k.solid.hexa([[ex - 0.14, y - r * 0.1, wz + r * 0.9], [ex + 0.14, y - r * 0.1, wz + r * 0.9], [ex + 0.14, y - r * 0.1, wz - r * 0.2], [ex - 0.14, y - r * 0.1, wz - r * 0.2]], [[ex - 0.1, y + 0.35, wz + r * 1.7], [ex + 0.1, y + 0.35, wz + r * 1.7], [ex + 0.1, y + 0.35, wz + r * 0.7], [ex - 0.1, y + 0.35, wz + r * 0.7]], 0xd9dfe1);
    blade(k, [[s * r * 0.3, cy + r * 0.26, long * 0.38], long * 0.095, 0.3], [[s * span * 0.38, cy + r * 0.5, long * 0.38 + span * 0.24], long * 0.04, 0.12], l.stripe);
    gear(k, s * r * 0.95, long * 0.05, y, 0.55, small ? 1 : 2);
    k.glow.ball(tip[0], tip[1] + 0.1, tip[2], 0.1, 0.1, 0.1, s < 0 ? 0xff3b3b : 0x3bff6a, 6);
  }
  const f = cy + r * 0.85, fz = long * 0.31; blade(k, [[0, f, fz], long * 0.17, 0.42], [[0, f + (small ? 5.4 : 6.6), fz + long * 0.125], long * 0.062, 0.16], l.tail, true);
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) { const u = 0.3 + i * 0.17, v = u + 0.09, at = (q: number, c: number): P3 => { const chord = long * (0.17 - 0.108 * q); return [s * (0.24 - 0.12 * q), f + q * (small ? 5.4 : 6.6), fz + long * 0.125 * q + chord * c]; }, p = [at(u, 0.94), at(u, 0.16), at(v, 0.2), at(v, 0.94)]; if (s < 0) p.reverse(); k.solid.quad(p[0], p[1], p[2], p[3], i % 2 ? l.body : l.stripe); }
  k.solid.box(-r * 0.62, cy - r * 1.12, wz + 0.4, r * 0.62, cy - r * 0.6, wz + long * 0.21, l.belly);
  gear(k, 0, -long * 0.38, cy - r * 0.7, 0.42, 1);
}

const JET: Spine = [[0, 0.05, -0.3], [0.012, 0.32, -0.27], [0.04, 0.58, -0.2], [0.08, 0.78, -0.12], [0.13, 0.93, -0.03], [0.19, 1, 0], [0.55, 1, 0], [0.7, 0.86, 0.08], [0.85, 0.55, 0.28], [1, 0.14, 0.5]];

/** Business jet with engines on the tail. */
export function drawBizjet(k: Kits, l: Livery): void {
  const long = 17.4, r = 1.02, cy = 1.95, h = hull(k, JET, r, long, cy, l);
  for (let i = 0; i < 6; i++) h.patch('glass', 0.27 + i * 0.047, 0.292 + i * 0.047, 1.02, 1.42, 0x1b2e38, 0.014);
  for (const [a, b, t] of [[0.04, 0.55, 0.085], [0.6, 1.15, 0.095]]) h.patch('glass', t, t + 0.045, a, b, 0x16262f, 0.02);
  h.patch('solid', 0.185, 0.235, 1.05, 1.95, mix(l.body, 0, 0.18), 0.01); h.patch('solid', 0.189, 0.231, 1.09, 1.9, l.body, 0.016);
  for (const s of [-1, 1]) {
    const y = cy - 0.72, tip: P3 = [s * 8.1, y + 0.7, 3]; blade(k, [[s * 0.4, y, -1.2], 3.9, 0.36], [tip, 1.1, 0.1], 0xe3e8e8); blade(k, [tip, 1.1, 0.1], [[s * 8.45, y + 1.65, 3.7], 0.6, 0.05], l.tail);
    engine(k, s * 1.62, cy + 0.42, 3.1, 0.56, 2.5, l.belly, CHROME); k.solid.box(Math.min(s * 0.7, s * 1.2), cy + 0.32, 3.6, Math.max(s * 0.7, s * 1.2), cy + 0.5, 5, l.body);
    blade(k, [[0, cy + 2.95, 7], 1.7, 0.14], [[s * 3.1, cy + 3, 8.1], 0.8, 0.06], l.stripe); gear(k, s * 1.4, 0.9, y, 0.3, 1); k.glow.ball(tip[0], tip[1], tip[2], 0.06, 0.06, 0.06, s < 0 ? 0xff3b3b : 0x3bff6a, 6);
  }
  blade(k, [[0, cy + 0.7, 4.3], 3.5, 0.3], [[0, cy + 3, 6.7], 2.1, 0.14], l.tail, true); gear(k, 0, -6, cy - 0.7, 0.24, 1);
}

const HOP: Spine = [[0, 0.05, -0.2], [0.02, 0.34, -0.18], [0.09, 0.68, -0.12], [0.17, 0.95, -0.03], [0.24, 1, 0], [0.58, 1, 0], [0.78, 0.66, 0.2], [1, 0.12, 0.5]];

/** Twin-propeller island hopper with a high wing. */
export function drawTurboprop(k: Kits, l: Livery): void {
  const long = 13, r = 0.98, cy = 1.75, h = hull(k, HOP, r, long, cy, l);
  for (let i = 0; i < 6; i++) h.patch('glass', 0.28 + i * 0.05, 0.31 + i * 0.05, 1.0, 1.5, 0x1b2e38, 0.014);
  for (const [a, b] of [[0.05, 0.5], [0.56, 1.05]]) h.patch('glass', 0.1, 0.168, a, b, 0x16262f, 0.02);
  h.patch('solid', 0.6, 0.67, 1.1, 1.95, mix(l.body, 0, 0.18), 0.012);
  k.solid.box(-0.75, cy + 0.8, -1.35, 0.75, cy + 1.12, 1.05, l.stripe);
  for (const s of [-1, 1]) {
    const y = cy + 1.05; blade(k, [[0, y, -1.3], 2.1, 0.3], [[s * 7.1, y + 0.28, -0.8], 1.2, 0.12], l.stripe); blade(k, [[s * 6.2, y + 0.26, -0.86], 1.3, 0.2], [[s * 7.12, y + 0.34, -0.8], 1.2, 0.16], l.belly);
    const ex = s * 2.3, ey = y - 0.1; pod(k, ex, ey, [[-3.1, 0.12], [-2.95, 0.3], [-2.4, 0.42], [-1, 0.44], [0.5, 0.24]], l.belly, 12); k.solid.rod([ex, ey, -3], [ex, ey, -3.35], 0.16, CHROME, 10, 0.02);
    for (let i = 0; i < 4; i++) { const a = i * 1.5708 + 0.4, c = Math.cos(a), n = Math.sin(a); k.solid.quad([ex + n * 0.1 - c * 0.09, ey + c * 0.1 + n * 0.09, -3.12], [ex + n * 0.1 + c * 0.09, ey + c * 0.1 - n * 0.09, -3.1], [ex + n * 1.15 + c * 0.06, ey + c * 1.15 - n * 0.06, -3.1], [ex + n * 1.15 - c * 0.06, ey + c * 1.15 + n * 0.06, -3.12], INK); k.solid.quad([ex + n * 1.15 - c * 0.06, ey + c * 1.15 + n * 0.06, -3.12], [ex + n * 1.15 + c * 0.06, ey + c * 1.15 - n * 0.06, -3.1], [ex + n * 0.1 + c * 0.09, ey + c * 0.1 - n * 0.09, -3.1], [ex + n * 0.1 - c * 0.09, ey + c * 0.1 + n * 0.09, -3.12], INK); k.solid.rod([ex + n * 1, ey + c * 1, -3.11], [ex + n * 1.15, ey + c * 1.15, -3.11], 0.07, 0xffd23f, 6); }
    k.solid.rod([s * 0.8, cy - 0.5, 0], [s * 3.4, y + 0.02, -0.4], 0.06, l.body, 6); blade(k, [[0, cy + 0.62, 5.1], 1.3, 0.14], [[s * 2.7, cy + 0.66, 5.4], 0.8, 0.07], l.stripe); gear(k, s * 1.2, 0.3, cy - 0.6, 0.32, 1); k.glow.ball(s * 7.15, y + 0.3, -0.7, 0.06, 0.06, 0.06, s < 0 ? 0xff3b3b : 0x3bff6a, 6);
  }
  blade(k, [[0, cy + 0.5, 4], 2.4, 0.24], [[0, cy + 2.5, 5.4], 1.1, 0.1], l.tail, true); gear(k, 0, -4.9, cy - 0.6, 0.26, 1);
}

const YELLOW = 0xffc42e;
function wheel(k: Kits, x: number, z: number, r: number, w = 0.3): void { k.solid.rod([x - w / 2, r, z], [x + w / 2, r, z], r, RUBBER, 16); for (const s of [-1, 1]) k.solid.rod([x + s * w * 0.48, r, z], [x + s * w * 0.53, r, z], r * 0.52, WHITE, 10); }
const beacon = (k: Kits, x: number, y: number, z: number) => { k.solid.round(x, y, z, 0.09, 0.09, 0.04, INK, 8); k.glow.round(x, y + 0.04, z, 0.075, 0.06, 0.14, 0xffa21f, 8); };

/** Low tractor for pushing planes and pulling baggage; `bar` adds the pushing arm in front. */
export function drawTug(k: Kits, color = YELLOW, bar = true): void {
  const s = k.solid;
  for (const x of [-1, 1]) for (const z of [-1.35, 1.9]) wheel(k, x * 0.98, z, 0.52, 0.46);
  pad(s, -1.18, 0.42, -2.4, 1.18, 1.1, 3.1, color, 0.12); pad(s, -0.72, 0.3, -2.62, 0.72, 0.7, -2.3, DARK, 0.05); pad(s, -1, 1.06, 1.1, 1, 1.42, 3, mix(color, 0xffffff, 0.18), 0.1);
  for (let i = 0; i < 6; i++) { s.box(-1.12 + i * 0.4, 0.5, 3.1, -0.92 + i * 0.4, 0.72, 3.13, i % 2 ? INK : WHITE); s.box(-0.7 + i * 0.25, 1.42, 1.5, -0.62 + i * 0.25, 1.45, 2.7, DARK); }
  pad(s, -0.95, 1.06, -0.9, 0.95, 1.2, 0.9, DARK, 0.04); for (const x of [-0.45, 0.45]) { pad(s, x - 0.28, 1.18, -0.1, x + 0.28, 1.34, 0.45, INK, 0.05); pad(s, x - 0.28, 1.3, 0.38, x + 0.28, 1.72, 0.5, INK, 0.05); }
  for (const x of [-0.98, 0.98]) for (const z of [-0.95, 0.95]) s.rod([x, 1.1, z], [x * 0.94, 2.05, z * 0.9], 0.045, INK, 6); pad(s, -1.05, 2.03, -1, 1.05, 2.12, 1, WHITE, 0.04);
  k.clear.quad([-0.96, 1.1, -0.95], [0.96, 1.1, -0.95], [0.92, 2.03, -0.87], [-0.92, 2.03, -0.87], 0xbfe0e8); s.rod([-0.45, 1.2, -0.55], [-0.45, 1.52, -0.4], 0.02, INK, 5); s.rod([-0.45, 1.5, -0.42], [-0.45, 1.53, -0.4], 0.17, INK, 12);
  for (const x of [-0.8, 0.8]) { k.glow.rod([x, 0.78, -2.39], [x, 0.78, -2.43], 0.11, 0xfff2cf, 10); k.glow.box(x - 0.12, 0.84, 3.1, x + 0.12, 0.94, 3.13, 0xff3b3b); } beacon(k, 0.6, 2.12, 0.6); s.rod([0, 0.42, 3.05], [0, 0.42, 3.35], 0.05, STEEL, 6);
  if (bar) { s.rod([0, 0.5, -2.6], [0, 0.42, -6.2], 0.09, 0xd8432f, 8); for (const x of [-0.35, 0.35]) s.rod([0, 0.42, -5.6], [x, 0.42, -6.75], 0.06, 0xd8432f, 6); for (const x of [-0.24, 0.24]) s.rod([x - 0.05, 0.2, -4.4], [x + 0.05, 0.2, -4.4], 0.2, RUBBER, 12); }
}

/** Covered cart; its tow bar reaches forward to -2.4. */
export function drawBaggageCart(k: Kits): void {
  const s = k.solid; for (const x of [-0.66, 0.66]) for (const z of [-0.95, 1.05]) wheel(k, x, z, 0.21, 0.14);
  pad(s, -0.8, 0.36, -1.45, 0.8, 0.49, 1.62, STEEL, 0.03); s.box(-0.8, 0.38, 1.6, 0.8, 0.47, 1.65, YELLOW); for (const x of [-0.76, 0.76]) for (const z of [-1.4, 0.08, 1.57]) s.box(x - 0.03, 0.49, z - 0.03, x + 0.03, 1.95, z + 0.03, WHITE);
  pad(s, -0.82, 1.94, -1.48, 0.82, 2.02, 1.65, 0x2f8f8c, 0.03); for (let i = 0; i < 6; i++) if (i % 2) s.box(-0.825, 1.8, -1.46 + i * 0.52, 0.825, 1.96, -0.94 + i * 0.52, WHITE); else s.box(-0.825, 1.8, -1.46 + i * 0.52, 0.825, 1.96, -0.94 + i * 0.52, 0x2f8f8c);
  for (const z of [-1.42, 1.59]) for (const y of [0.85, 1.25]) s.rod([-0.76, y, z], [0.76, y, z], 0.018, WHITE, 5); for (const x of [-0.4, 0.4]) s.rod([x, 0.4, -1.4], [0, 0.4, -2.3], 0.035, YELLOW, 6); s.rod([0, 0.36, -2.33], [0, 0.44, -2.33], 0.07, INK, 8);
}

/** Lorry with a sloping conveyor whose high end points at the plane (-Z). */
export function drawBeltLoader(k: Kits): void {
  const s = k.solid, x0 = -0.78, x1 = 0.1; for (const x of [-0.85, 0.85]) for (const z of [-1.7, 1.75]) wheel(k, x, z, 0.38, 0.28);
  pad(s, -1.05, 0.38, -2.5, 1.05, 0.78, 2.75, YELLOW, 0.06); pad(s, 0.24, 0.76, -1.1, 1.08, 1.05, 0.7, WHITE, 0.08); pad(s, 0.4, 1.02, -0.2, 0.95, 1.18, 0.3, INK, 0.05); pad(s, 0.4, 1.15, 0.24, 0.95, 1.6, 0.36, INK, 0.05);
  s.rod([0.68, 1, -0.8], [0.68, 1.36, -0.62], 0.02, INK, 5); s.rod([0.68, 1.35, -0.63], [0.68, 1.38, -0.61], 0.16, INK, 12);
  for (const x of [0.28, 1.04]) for (const z of [-1, 0.6]) s.rod([x, 1.04, z], [x, 2.05, z], 0.03, INK, 6); pad(s, 0.2, 2.04, -1.1, 1.1, 2.1, 0.72, WHITE, 0.025);
  const at = (x: number, z: number, up: number): P3 => [x, 0.74 + ((3.35 - z) / 6.9) * 1.92 + up, z]; s.hexa([at(x0, 3.35, -0.2), at(x1, 3.35, -0.2), at(x1, -3.6, -0.2), at(x0, -3.6, -0.2)], [at(x0, 3.35, 0), at(x1, 3.35, 0), at(x1, -3.6, 0), at(x0, -3.6, 0)], STEEL, INK);
  for (const x of [x0 - 0.05, x1 + 0.05]) s.hexa([at(x - 0.04, 3.35, -0.22), at(x + 0.04, 3.35, -0.22), at(x + 0.04, -3.6, -0.22), at(x - 0.04, -3.6, -0.22)], [at(x - 0.04, 3.35, 0.1), at(x + 0.04, 3.35, 0.1), at(x + 0.04, -3.6, 0.1), at(x - 0.04, -3.6, 0.1)], 0xe2553a);
  for (let i = 0; i < 14; i++) { const z = 3.1 - i * 0.5; s.rod(at(x0 + 0.03, z, 0.012), at(x1 - 0.03, z, 0.012), 0.012, STEEL, 4); }
  for (const z of [-2, 0.4]) for (const x of [x0 + 0.08, x1 - 0.08]) s.rod([x, 0.75, z + 0.8], at(x, z, -0.15), 0.05, CHROME, 6); s.rod(at(x0 + 0.1, -3.62, -0.02), at(x1 - 0.1, -3.62, -0.02), 0.13, RUBBER, 10); beacon(k, 0.65, 2.1, -0.2);
  for (const x of [-0.8, 0.8]) { k.glow.box(x - 0.14, 0.55, -2.53, x + 0.14, 0.68, -2.5, 0xfff2cf); k.glow.box(x - 0.12, 0.55, 2.75, x + 0.12, 0.66, 2.78, 0xff3b3b); }
}

export function drawFuelTruck(k: Kits): void {
  const s = k.solid; for (const x of [-1, 1]) for (const z of [-2.7, 1.7, 2.8]) wheel(k, x * 0.98, z, 0.48, 0.34);
  pad(s, -1.1, 0.5, -3.9, 1.1, 0.82, 3.9, DARK, 0.05); pad(s, -1.2, 0.76, -4.02, 1.2, 2.5, -2.15, 0xe2553a, 0.18); pad(s, -1.08, 1.5, -4.06, 1.08, 2.28, -3.2, 0x1b2e38, 0.12);
  k.solid.size = 2; k.solid.sheet([-1.9, -1.8, 3.6, 3.75].map((z, i) => Array.from({ length: 19 }, (_, j): P3 => { const a = (j / 18) * 6.2832, w = i % 3 ? 1 : 0.86; return [Math.sin(a) * 1.18 * w, 1.85 + Math.cos(a) * 0.98 * w, z]; })), WHITE); for (const [z, d] of [[-1.9, -1], [3.75, 1]]) { const p = Array.from({ length: 18 }, (_, j): P3 => { const a = (j / 18) * 6.2832 * d; return [Math.sin(-a) * 1.01, 1.85 + Math.cos(a) * 0.84, z]; }); k.solid.poly(p, 0xe9e2d2); } k.solid.size = 0;
  for (const s1 of [-1, 1]) { s.box(s1 * 1.17 - 0.03, 1.62, -1.5, s1 * 1.17 + 0.03, 2.02, 3.3, YELLOW); neonText(s, (u, y, o) => [s1 * (1.2 + o), y, 0.9 - s1 * u], 'JET FUEL', 0, 1.68, 0.28, 0.02, INK); pad(s, s1 * 1.12 - 0.1, 0.7, 0, s1 * 1.12 + 0.1, 1.1, 1.1, STEEL, 0.03); }
  s.box(-0.3, 2.8, -1.4, 0.3, 2.86, 3.2, STEEL); for (const z of [-0.6, 1, 2.6]) s.round(0, 2.8, z, 0.24, 0.24, 0.14, DARK, 12); for (const x of [-0.85, 0.85]) { k.glow.rod([x, 1.05, -4.01], [x, 1.05, -4.05], 0.13, 0xfff2cf, 10); k.glow.box(x - 0.15, 0.6, 3.9, x + 0.15, 0.72, 3.93, 0xff3b3b); } beacon(k, 0, 2.5, -2.8);
}

/** Steps on wheels; the platform is at -Z. */
export function drawBoardingStairs(k: Kits, top = 1.35): void {
  const s = k.solid, n = 7; for (const x of [-0.7, 0.7]) for (const z of [-1.7, 1.3]) wheel(k, x, z, 0.2, 0.12);
  s.box(-0.72, 0.24, -2.2, 0.72, 0.34, 2.1, STEEL); pad(s, -0.8, top - 0.1, -2.35, 0.8, top, -1.05, WHITE, 0.02); for (let i = 0; i < n; i++) { const z = -1.05 + (i * 3) / n, y = top - ((i + 1) * top) / (n + 1); s.box(-0.7, y - 0.05, z, 0.7, y, z + 0.46, i % 2 ? 0xe9e2d2 : 0xd3ccbd); s.box(-0.7, y - 0.05, z + 0.42, 0.7, y + 0.006, z + 0.47, YELLOW); }
  for (const x of [-0.78, 0.78]) { s.hexa([[x - 0.03, 0.1, 2.05], [x + 0.03, 0.1, 2.05], [x + 0.03, top - 0.35, -1.05], [x - 0.03, top - 0.35, -1.05]], [[x - 0.03, 0.4, 2.05], [x + 0.03, 0.4, 2.05], [x + 0.03, top + 0.05, -1.05], [x - 0.03, top + 0.05, -1.05]], 0x2f8f8c); s.rod([x, top + 1, -2.3], [x, top + 1, -1.05], 0.03, CHROME, 6); s.rod([x, top + 1, -1.05], [x, 1.2, 2.05], 0.03, CHROME, 6); for (const [z, y] of [[-2.3, top], [-1.05, top], [0.5, top * 0.55], [2.05, 0.2]]) s.rod([x, y, z], [x, z < -1 ? top + 1 : 1.2 + ((2.05 - z) / 3.1) * (top - 0.2), z], 0.025, CHROME, 6); s.rod([x * 0.9, 0.3, 1], [x * 0.9, top - 0.1, -1.6], 0.04, STEEL, 6); }
}

/** Glass boarding bridge reaching from the terminal at x = 0 to the plane at x = -22. */
export function drawJetbridge(k: Kits, gate: string, accent: number): void {
  const s = k.solid, y = 5.3, w = 1.5; s.round(-0.4, 0, 0, 0.7, 0.55, y - 0.3, WHITE, 16); s.round(-0.4, y - 0.3, 0, 2.15, 2.15, 0.3, STEEL, 20); s.round(-0.4, y + 2.9, 0, 2.25, 2.1, 0.35, WHITE, 20);
  for (let i = 0; i < 20; i++) { const a = (i / 20) * 6.2832, b = a + 0.3142, p = (q: number, h: number): P3 => [-0.4 + Math.sin(q) * 2.1, h, Math.cos(q) * 2.1]; if (Math.sin(a + 0.157) > -0.9) k.clear.quad(p(a, y), p(b, y), p(b, y + 2.9), p(a, y + 2.9), 0xa9d8e0); s.rod(p(a, y), p(a, y + 2.9), 0.05, WHITE, 5); }
  for (const [x0, x1, h, d] of [[-11.4, -2.2, 0, 0.12], [-19.6, -10.6, 0.12, 0]] as const) {
    const q = w + d; s.box(x0, y - 0.35 - d, -q, x1, y, q, WHITE, 0x4d6a78); s.box(x0, y + 2.75 + d, -q - 0.1, x1, y + 3.05 + d, q + 0.1, WHITE); s.box(x0, y - 0.36 - d, -q - 0.06, x1, y - 0.1, q + 0.06, accent);
    for (const z of [-q, q]) { k.clear.quad([x0, y, z], [x1, y, z], [x1, y + 2.75, z], [x0, y + 2.75, z], 0xa9d8e0); s.box(x0, y + 0.95, z - 0.03, x1, y + 1.03, z + 0.03, CHROME); for (let x = x0; x <= x1 + 0.01; x += (x1 - x0) / 5) s.box(x - 0.05, y, z - 0.06, x + 0.05, y + 2.75, z + 0.06, WHITE); }
    k.glow.box(x0 + 0.4, y + 2.7 + h * 0.2, -0.12, x1 - 0.4, y + 2.74 + h * 0.2, 0.12, 0xeaf6ff);
  }
  s.box(-14.8, 0.9, -0.9, -14.2, y - 0.4, -0.5, STEEL); s.box(-14.8, 0.9, 0.5, -14.2, y - 0.4, 0.9, STEEL); s.box(-14.9, 0.7, -1.5, -14.1, 1, 1.5, YELLOW); for (const z of [-1.2, 1.2]) { s.rod([-14.5, 0.55, z - 0.2], [-14.5, 0.55, z + 0.2], 0.55, RUBBER, 16); s.rod([-14.5, 0.55, z - 0.22], [-14.5, 0.55, z + 0.22], 0.28, WHITE, 10); }
  pad(s, -22.3, y - 0.45, -1.95, -19.4, y, 1.95, STEEL, 0.05); pad(s, -22.3, y + 2.75, -2, -19.4, y + 3.2, 2, WHITE, 0.08); s.box(-22.3, y, 1.8, -19.4, y + 2.8, 1.95, WHITE); s.box(-20.4, y, -1.95, -19.4, y + 2.8, -1.8, WHITE); k.glass.box(-21.8, y + 1, 1.94, -20, y + 2.3, 1.98, 0x2b5a6e);
  for (let i = 0; i < 4; i++) s.box(-22.4 - i * 0.13, y - 0.35, -1.9, -22.3 - i * 0.13, y + 2.9 - i * 0.04, -1.72, i % 2 ? DARK : INK); for (let i = 0; i < 4; i++) { s.box(-22.4 - i * 0.13, y - 0.35, 1.72, -22.3 - i * 0.13, y + 2.9 - i * 0.04, 1.9, i % 2 ? DARK : INK); s.box(-22.4 - i * 0.13, y + 2.7 - i * 0.04, -1.9, -22.3 - i * 0.13, y + 2.9 - i * 0.04, 1.9, i % 2 ? DARK : INK); }
  within(k, pose(-12, y - 0.4, 1.7), () => { for (let i = 0; i < 12; i++) s.box(-i * 0.42 - 0.4, -i * 0.42 - 0.08, 0, -i * 0.42, -i * 0.42, 1, STEEL); s.rod([0, 0.95, 1], [-5, -4, 1], 0.03, YELLOW, 6); });
  pad(s, -2.7, y + 3.3, -1.7, -2.3, y + 5.1, 1.7, accent, 0.05); neonText(k.glow, (u, v, o) => [-2.7 - o, v, u], gate, 0, y + 3.65, 1.15, 0.05, 0xffffff);
}

/** Orange and white windsock on a mast. */
export function drawWindsock(k: Kits, tall: number): void {
  k.solid.round(0, 0, 0, 0.1, 0.05, tall, WHITE, 8); for (let i = 0; i < 5; i++) k.solid.rod([0.1 + i * 0.5, tall - 0.15 - i * i * 0.035, 0], [0.6 + i * 0.5, tall - 0.15 - (i + 1) * (i + 1) * 0.035, 0], 0.34 - i * 0.045, i % 2 ? WHITE : 0xff6a2b, 12, 0.295 - i * 0.045); k.glow.ball(0, tall + 0.08, 0, 0.09, 0.09, 0.09, 0xff3b3b, 6);
}
