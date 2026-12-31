import * as THREE from 'three';
import { type InteriorDef, type InteriorDoorDef, type InteriorRoomDef, type WallSegment, computeRoomWallSegments, getVisualFloorBaseY } from '../world/interiors';
import { subtractRects } from '../world/landscaping';
import { luggageTone } from '../world/luggageVariety';
import { type Kits, type P2, type P3, newKits, seeded } from './meshKit';
import { neonText } from './lettering';
import { type Tone, INK, mix, pad } from './props/core';
import { drawProp } from './props/index';
import { type Finish, VENUE_LOOKS } from './roomLooks';
import { barredDoor } from './precinct';
import { SETS } from './roomSets';
import { meshesOf } from './surfaces';

/** One wall seen from inside the room: `at(u, y, out)` runs left to right, up, and into the room. */
export interface Wall {
  at: (u: number, y: number, out: number) => P3;
  half: number;
  high: number;
  /** What is left of the wall around windows and doors. */
  open: readonly (readonly [u0: number, u1: number, y0: number, y1: number])[];
}

const clip = (poly: readonly P2[], axis: 0 | 1, limit: number, sign: 1 | -1): P2[] => {
  const out: P2[] = [];
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length], a = (p[axis] - limit) * sign, b = (q[axis] - limit) * sign;
    if (a >= 0) out.push(p);
    if (a >= 0 !== b >= 0) { const t = a / (a - b); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
  });
  return out;
};

/** Paints a convex shape on the wall, cut to fit round the openings. Corners run counter-clockwise. */
function paint(k: Kits, w: Wall, poly: readonly P2[], color: number, out = 0): void {
  for (const [u0, u1, y0, y1] of w.open) {
    const p = clip(clip(clip(clip(poly, 0, u0, 1), 0, u1, -1), 1, y0, 1), 1, y1, -1);
    if (p.length > 2) k.solid.poly(p.map(([u, y]) => w.at(u, y, out)), color);
  }
}
const block = (k: Kits, w: Wall, u0: number, u1: number, y0: number, y1: number, color: number, out = 0) => paint(k, w, [[u0, y0], [u1, y0], [u1, y1], [u0, y1]], color, out);

/** A strip standing proud of the wall, cut to fit round the openings. */
function bar(k: Kits, w: Wall, u0: number, u1: number, y0: number, y1: number, o: number, color: number, surface: 'solid' | 'glow' = 'solid'): void {
  for (const [a0, a1, b0, b1] of w.open) {
    const p = Math.max(u0, a0), q = Math.min(u1, a1), r = Math.max(y0, b0), s = Math.min(y1, b1);
    if (q - p < 0.01 || s - r < 0.01) continue;
    // No back: the room next door shares this wall and would see it.
    const m = k[surface], a = w.at(p, r, o), b = w.at(q, r, o), c = w.at(q, s, o), d = w.at(p, s, o), e = w.at(p, r, 0), f = w.at(q, r, 0), g = w.at(q, s, 0), h = w.at(p, s, 0);
    m.quad(a, b, c, d, color);
    // Ends in a corner stay open, or they would show in the room behind it.
    if (q < w.half - 0.001) m.quad(b, f, g, c, color); if (p > 0.001 - w.half) m.quad(e, a, d, h, color); m.quad(d, c, g, h, color); m.quad(e, f, b, a, color);
  }
}

const disc = (u: number, y: number, r: number, n = 24, a0 = 0, a1 = Math.PI * 2): P2[] => Array.from({ length: n }, (_, i) => { const a = a0 + ((a1 - a0) * i) / (a1 - a0 > 6.28 ? n : n - 1); return [u + Math.cos(a) * r, y + Math.sin(a) * r]; });

/** One leaf of a palm or fern as two flat halves. */
function frond(k: Kits, w: Wall, u: number, y: number, a: number, l: number, wide: number, c: number, out: number): void {
  const dx = Math.cos(a), dy = Math.sin(a), nx = -dy * wide, ny = dx * wide, tip: P2 = [u + dx * l, y + dy * l], mid: P2 = [u + dx * l * 0.45, y + dy * l * 0.45];
  paint(k, w, [[u, y], tip, [mid[0] + nx, mid[1] + ny]], c, out); paint(k, w, [[u, y], [mid[0] - nx, mid[1] - ny], tip], mix(c, 0, 0.14), out);
}

function drawWall(k: Kits, w: Wall, [, , , pattern, c, d]: Finish, trim: number, seed: string): void {
  const { half: h, high } = w, rnd = seeded(seed), a = -h, b = h;
  const each = (step: number, f: (u0: number, u1: number, i: number) => void) => { const n = Math.max(1, Math.round((b - a) / step)), s = (b - a) / n; for (let i = 0; i < n; i++) f(a + i * s, a + (i + 1) * s, i); };
  const base = (color: number) => block(k, w, a, b, 0, high, color);
  switch (pattern) {
    case 'plain': { block(k, w, a, b, 1.15, high, c); block(k, w, a, b, 0, 1.15, d); bar(k, w, a, b, 1.12, 1.2, 0.035, trim); break; }
    case 'panels': { base(c); each(2.2, (u, v) => { for (const [y0, y1] of [[0.3, 1.05], [1.3, high - 0.45]]) if (y1 - y0 > 0.4) { block(k, w, u + 0.2, v - 0.2, y0, y1, d, 0.004); const m = mix(c, 0xffffff, 0.3); bar(k, w, u + 0.16, v - 0.16, y0 - 0.04, y0, 0.03, m); bar(k, w, u + 0.16, v - 0.16, y1, y1 + 0.04, 0.03, m); bar(k, w, u + 0.16, u + 0.2, y0, y1, 0.03, m); bar(k, w, v - 0.2, v - 0.16, y0, y1, 0.03, m); } }); break; }
    case 'stripes': each(0.62, (u, v, i) => block(k, w, u, v, 0, high, i % 2 ? c : d)); break;
    case 'scallops': {
      base(c); const r = 0.75; let row = 0;
      for (let y = high; y > -r; y -= r * 0.5, row++) for (let u = a - r + (row % 2) * r; u < b + r; u += r * 2) { const o = 0.004 + row * 0.003; paint(k, w, disc(u, y, r, 13, Math.PI, Math.PI * 2), d, o); paint(k, w, disc(u, y, r * 0.88, 13, Math.PI, Math.PI * 2), c, o + 0.001); paint(k, w, disc(u, y, r * 0.5, 9, Math.PI, Math.PI * 2), mix(d, c, 0.35), o + 0.002); }
      break;
    }
    case 'tiles': { base(mix(d, 0xffffff, 0.35)); const s = 0.42, t = 0.21, top = Math.min(high, 2.6); block(k, w, a, b, top, high, c, 0.012); for (let y = 0, i = 0; y < top; y += t, i++) for (let u = a - (i % 2) * s * 0.5; u < b; u += s) block(k, w, Math.max(a, u + 0.008), Math.min(b, u + s - 0.008), y + 0.008, Math.min(top, y + t - 0.008), rnd() < 0.72 ? c : d, 0.012); bar(k, w, a, b, top - 0.03, top + 0.05, 0.03, d); break; }
    case 'bricks': { base(mix(c, 0xffffff, 0.25)); const s = 0.46, t = 0.155; for (let y = 0, i = 0; y < high; y += t, i++) for (let u = a - (i % 2) * s * 0.5; u < b; u += s) block(k, w, Math.max(a, u + 0.01), Math.min(b, u + s - 0.01), y + 0.01, y + t - 0.01, mix(rnd() < 0.6 ? c : d, rnd() < 0.5 ? 0 : 0xffffff, rnd() * 0.07), 0.01); break; }
    case 'block': { base(mix(c, 0, 0.1)); block(k, w, a, b, 0, 1.2, mix(d, 0, 0.12), 0.004); for (let y = 0, i = 0; y < high - 0.01; y += 0.2, i++) for (let u = a - (i % 2) * 0.2; u < b; u += 0.4) block(k, w, Math.max(a, u + 0.004), Math.min(b, u + 0.396), y + 0.004, Math.min(high, y + 0.196), mix(y < 1.19 ? d : c, 0xffffff, rnd() * 0.035), 0.009); break; }
    case 'boards': each(0.22, (u, v, i) => { block(k, w, u, v, 0, high, i % 3 ? c : d); bar(k, w, v - 0.012, v, 0, high, 0.012, mix(d, 0, 0.12)); }); break;
    case 'slats': { base(c); each(0.2, (u) => bar(k, w, u + 0.05, u + 0.15, 0, high, 0.06, d)); break; }
    case 'waves': {
      base(c); const n = Math.ceil((b - a) / 0.5);
      for (let l = 0; l < 4; l++) { const y = high * (0.62 - l * 0.15), q = (u: number) => y + Math.sin(u * 0.55 + l * 1.9) * 0.34 + Math.sin(u * 0.21 + l) * 0.22, tint = mix(c, d, 0.25 + l * 0.25); for (let i = 0; i < n; i++) { const u = a + ((b - a) * i) / n, v = a + ((b - a) * (i + 1)) / n; paint(k, w, [[u, 0], [v, 0], [v, q(v)], [u, q(u)]], tint, 0.002 + l * 0.002); } }
      break;
    }
    case 'mural': {
      base(c); const sun = (rnd() - 0.5) * h, y = high * 0.45, warm = mix(d, 0xffd257, 0.5);
      for (let i = 3; i > 0; i--) paint(k, w, disc(sun, y + 0.5, 0.75 + i * 0.42, 30), mix(c, i % 2 ? warm : d, 0.62 - i * 0.12), 0.002 * (4 - i)); paint(k, w, disc(sun, y + 0.5, 0.75, 30), warm, 0.009);
      for (let i = 0; i < 5; i++) { const t = y - i * 0.34, n = Math.ceil((b - a) / 0.6); for (let j = 0; j < n; j++) { const u = a + ((b - a) * j) / n, v = a + ((b - a) * (j + 1)) / n, q = (x: number) => t + Math.sin(x * 0.9 + i * 1.7) * 0.1; paint(k, w, [[u, 0], [v, 0], [v, q(v)], [u, q(u)]], mix(d, i % 2 ? c : 0x24456b, 0.16 + i * 0.09), 0.012 + i * 0.002); } }
      for (let u = a + 1.4 + rnd() * 2; u < b - 1; u += 4 + rnd() * 3) { const t = high * (0.55 + rnd() * 0.2), lean = (rnd() - 0.5) * 0.8, ink = mix(d, 0x1c2f52, 0.72); for (let i = 0; i < 6; i++) { const y0 = (t * i) / 6, y1 = (t * (i + 1)) / 6, x = (v: number) => u + lean * (v / t) ** 2; paint(k, w, [[x(y0) - 0.09, y0], [x(y0) + 0.09, y0], [x(y1) + 0.07, y1], [x(y1) - 0.07, y1]], ink, 0.026); } for (let i = 0; i < 9; i++) frond(k, w, u + lean, t, 0.2 + (i / 8) * 2.75 + (rnd() - 0.5) * 0.2, 0.9 + rnd() * 0.3, 0.12, ink, 0.028 + i * 0.0006); }
      break;
    }
    case 'leaves': { base(c); for (let u = a + 0.4; u < b; u += 1.15) for (let y = 0.5 + rnd() * 0.5; y < high; y += 1.25) { const x = u + (rnd() - 0.5) * 0.5, s = 0.5 + rnd() * 0.25, t = rnd() * 6.28, m = mix(c, d, 0.35 + rnd() * 0.6); for (let i = 0; i < 5; i++) frond(k, w, x, y, t + (i - 2) * 0.55, s * (1 - Math.abs(i - 2) * 0.12), 0.11, m, 0.003 + i * 0.0008); } break; }
    case 'foam': { base(c); each(0.62, (u, v, i) => { for (let y = 0.3, j = 0; y < high - 0.4; y += 0.62, j++) { const m = (u + v) / 2, n = y + 0.31, t = (i + j) % 2 ? d : c; if (!w.open.some(([p, q, r, s]) => u >= p - 0.01 && v <= q + 0.01 && y >= r - 0.01 && y + 0.62 <= s + 0.01)) continue; const e = (x: number, z: number, o: number) => w.at(x, z, o), f = [[u + 0.03, y + 0.03], [v - 0.03, y + 0.03], [v - 0.03, y + 0.59], [u + 0.03, y + 0.59]] as const; f.forEach((p, q) => { const g = f[(q + 1) % 4]; k.solid.quad(e(p[0], p[1], 0.01), e(g[0], g[1], 0.01), e(m, n, 0.13), e(m, n, 0.13), mix(t, q % 2 ? 0 : 0xffffff, 0.09)); }); } }); break; }
    case 'cast': { base(mix(c, 0, 0.12)); each(1.9, (u, v, i) => { for (let y = 0.02, j = 0; y < high; y += 1.5, j++) { block(k, w, u + 0.015, v - 0.015, y, Math.min(high, y + 1.47), mix(c, 0xffffff, ((i * 3 + j * 5) % 4) * 0.05), 0.004); for (const p of [u + 0.25, v - 0.25]) for (const q of [y + 0.25, y + 1.2]) paint(k, w, disc(p, q, 0.035, 8), mix(c, 0, 0.3), 0.006); } }); if (d !== c) bar(k, w, a, b, 1.32, 1.52, 0.012, d); break; }
  }
  bar(k, w, a, b, 0, 0.16, 0.035, trim); bar(k, w, a, b, high - 0.16, high, 0.09, trim); bar(k, w, a, b, high - 0.24, high - 0.16, 0.05, mix(trim, 0, 0.08));
}

function drawFloor(k: Kits, r: InteriorRoomDef, y: number, [pattern, a, b]: Finish, seed: string): void {
  const rnd = seeded(seed), { minX: x0, maxX: x1, minZ: z0, maxZ: z1 } = r, W = x1 - x0, D = z1 - z0, big = W * D > 500;
  const tile = (u0: number, u1: number, v0: number, v1: number, c: number, o = 0) => { const p = Math.max(x0, u0), q = Math.min(x1, u1), s = Math.max(z0, v0), t = Math.min(z1, v1); if (q - p > 0.005 && t - s > 0.005) k.solid.quad([p, y + o, t], [q, y + o, t], [q, y + o, s], [p, y + o, s], c); };
  const grid = (s: number, f: (i: number, j: number, u: number, v: number) => void) => { for (let i = 0, u = x0; u < x1 - 0.01; u += s, i++) for (let j = 0, v = z0; v < z1 - 0.01; v += s, j++) f(i, j, u, v); };
  const shape = (p: readonly P2[], c: number, o: number) => { const q = clip(clip(clip(clip(p, 0, x0, 1), 0, x1, -1), 1, z0, 1), 1, z1, -1); if (q.length > 2) k.solid.poly(q.map(([u, v]): P3 => [u, y + o, v]).reverse(), c); };
  switch (pattern) {
    case 'checker': grid(big ? 2 : 1, (i, j, u, v) => tile(u, u + (big ? 2 : 1), v, v + (big ? 2 : 1), (i + j) % 2 ? a : b)); break;
    case 'planks': for (let v = z0, i = 0; v < z1; v += 0.24, i++) for (let u = x0 - rnd() * 2; u < x1; u += 2.4) tile(u + 0.008, u + 2.392, v + 0.005, v + 0.235, mix(rnd() < 0.5 ? a : b, rnd() < 0.5 ? 0 : 0xffffff, rnd() * 0.08)); tile(x0, x1, z0, z1, mix(b, 0, 0.35), -0.004); break;
    case 'herringbone': { tile(x0, x1, z0, z1, mix(b, 0, 0.3), -0.004); const l = 1.2, w = 0.3, s = Math.SQRT1_2; for (let i = -Math.ceil(D / 0.42) - 4; i < W / 0.42 + 4; i++) for (let j = 0; j < D / (l * s) + 4; j++) { const u = x0 + i * w * s * 2, v = z0 + j * l * s * 1 - i * 0 - 1, d = j % 2 ? 1 : -1; shape([[u, v], [u + w * s * 1.96, v], [u + w * s * 1.96 + d * l * s * 0.98, v + l * s * 0.98], [u + d * l * s * 0.98, v + l * s * 0.98]], (i + j) % 3 ? a : b, 0); } break; }
    case 'terrazzo': { const s = big ? 3 : 1.6; tile(x0, x1, z0, z1, mix(a, 0, 0.14), -0.004); grid(s, (i, j, u, v) => { tile(u + 0.01, u + s - 0.01, v + 0.01, v + s - 0.01, (i + j) % 2 ? a : b); for (let n = 0; n < (big ? 3 : 7); n++) { const p = u + 0.1 + rnd() * (s - 0.2), q = v + 0.1 + rnd() * (s - 0.2), e = 0.03 + rnd() * 0.05, t = rnd() * 6; shape([0, 1, 2, 3].map((m): P2 => [p + Math.cos(t + m * 1.57) * e * (m % 2 ? 1 : 1.7), q + Math.sin(t + m * 1.57) * e]), [0xf08a6b, 0x3fa79f, 0xf6c04a, 0x4d6a78, mix(b, 0, 0.25)][Math.floor(rnd() * 5)], 0.003); } }); break; }
    case 'tiles': { const s = big ? 0.9 : 0.5; tile(x0, x1, z0, z1, mix(a, 0xffffff, 0.45), -0.004); grid(s, (_i, _j, u, v) => tile(u + 0.012, u + s - 0.012, v + 0.012, v + s - 0.012, rnd() < 0.6 ? a : b)); break; }
    case 'slabs': { const s = big ? 4 : 2.4; tile(x0, x1, z0, z1, mix(a, 0, 0.2), -0.004); grid(s, (_i, _j, u, v) => tile(u + 0.012, u + s - 0.012, v + 0.012, v + s - 0.012, mix(rnd() < 0.5 ? a : b, 0xffffff, rnd() * 0.05))); break; }
    case 'sunburst': { tile(x0, x1, z0, z1, a, -0.004); const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, far = Math.hypot(W, D), ring = Math.min(W, D) * 0.22; for (let i = 0; i < 24; i += 2) { const p = (i / 24) * 6.2832, q = ((i + 1) / 24) * 6.2832; shape([[cx + Math.cos(p) * ring, cz + Math.sin(p) * ring], [cx + Math.cos(p) * far, cz + Math.sin(p) * far], [cx + Math.cos(q) * far, cz + Math.sin(q) * far], [cx + Math.cos(q) * ring, cz + Math.sin(q) * ring]], mix(a, b, 0.55), 0); } for (const [s, c, o] of [[1, b, 0.002], [0.88, a, 0.004], [0.6, b, 0.006], [0.52, mix(a, b, 0.3), 0.008]] as const) shape(disc(cx, cz, ring * s, 32), c, o); break; }
    case 'carpet': { tile(x0, x1, z0, z1, a); for (const [o, t] of [[0.35, 0.1], [0.6, 0.05]]) for (const [p, q, s, e] of [[x0 + o, x1 - o, z0 + o, z0 + o + t], [x0 + o, x1 - o, z1 - o - t, z1 - o], [x0 + o, x0 + o + t, z0 + o, z1 - o], [x1 - o - t, x1 - o, z0 + o, z1 - o]]) tile(p, q, s, e, b, 0.004); const s = big ? 2.4 : 1.3; for (let u = x0 + 1.2, i = 0; u < x1 - 1; u += s, i++) for (let v = z0 + 1.2 + (i % 2) * s * 0.5; v < z1 - 1; v += s) { const g = s * 0.17; shape([[u - g, v], [u, v - g], [u + g, v], [u, v + g]], mix(a, b, 0.4), 0.004); shape([[u - g * 0.4, v], [u, v - g * 0.4], [u + g * 0.4, v], [u, v + g * 0.4]], b, 0.007); } break; }
    case 'diamonds': { tile(x0, x1, z0, z1, a); const s = 1.2, g = 0.17; grid(s, (_i, _j, u, v) => { tile(u - 0.008, u + 0.008, v, v + s, mix(a, 0, 0.14), 0.002); tile(u, u + s, v - 0.008, v + 0.008, mix(a, 0, 0.14), 0.002); shape([[u - g, v], [u, v - g], [u + g, v], [u, v + g]], b, 0.005); }); break; }
    case 'bands': { tile(x0, x1, z0, z1, a); const step = big ? 6 : 2.5; for (let u = x0 + step / 2; u < x1; u += step) { tile(u - step * 0.12, u + step * 0.12, z0, z1, b, 0.003); tile(u + step * 0.17, u + step * 0.2, z0, z1, mix(a, b, 0.5), 0.003); } break; }
  }
}

function drawCeiling(k: Kits, r: InteriorRoomDef, y: number, color: number, trim: number, t: Tone, light: number): void {
  const { minX: x0, maxX: x1, minZ: z0, maxZ: z1 } = r, top = y + r.height, W = x1 - x0, D = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, s = k.solid, lid = (a: number, b: number, c: number, d: number, h: number, q: number) => s.quad([a, h, c], [b, h, c], [b, h, d], [a, h, d], q);
  const spots = (step: number, f: (x: number, z: number) => void) => { const nx = Math.max(1, Math.round(W / step)), nz = Math.max(1, Math.round(D / step)); for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) f(x0 + ((i + 0.5) * W) / nx, z0 + ((j + 0.5) * D) / nz); };
  const style = r.ceilingStyle === 'skylight' && (r.floor ?? 0) === 0 ? 'skylight' : r.ceilingStyle;
  if (style !== 'skylight') lid(x0, x1, z0, z1, top, color);
  if (style === 'slab') return;
  if (style === 'office') { const line = mix(color, 0, 0.14); for (let x = x0 + 0.6; x < x1; x += 0.6) s.box(x - 0.01, top - 0.012, z0, x + 0.01, top, z1, line); for (let z = z0 + 1.2; z < z1; z += 1.2) s.box(x0, top - 0.012, z - 0.01, x1, top, z + 0.01, line); spots(2.6, (x, z) => { const u = x0 + Math.round((x - x0) / 0.6) * 0.6, v = z0 + Math.round((z - z0) / 1.2) * 1.2; s.box(u - 0.3, top - 0.022, v - 0.6, u + 0.3, top - 0.004, v + 0.6, 0xf3f4f1); for (const d of [-0.14, 0.14]) k.glow.box(u + d - 0.1, top - 0.028, v - 0.56, u + d + 0.1, top - 0.02, v + 0.56, light); }); return; }
  if (style === 'coffered') spots(3.2, (x, z) => { const a = Math.min(1.25, W / 2.4, D / 2.4); for (const [p, q, u, v] of [[x - a, x + a, z - a, z - a + 0.12], [x - a, x + a, z + a - 0.12, z + a], [x - a, x - a + 0.12, z - a, z + a], [x + a - 0.12, x + a, z - a, z + a]]) s.box(p, top - 0.13, u, q, top, v, trim); s.round(x, top - 0.05, z, 0.34, 0.3, 0.05, trim, 18); k.glow.rod([x, top - 0.04, z], [x, top - 0.09, z], 0.26, light, 18); });
  else if (style === 'rafters') { for (let z = z0 + 1.2; z < z1 - 0.4; z += 2.2) { s.box(x0, top - 0.34, z - 0.11, x1, top - 0.02, z + 0.11, t.wood); } s.box(cx - 0.14, top - 0.5, z0, cx + 0.14, top - 0.3, z1, mix(t.wood, 0, 0.12)); spots(4.4, (x, z) => { s.rod([x, top - 0.4, z], [x, top - 1.05, z], 0.012, INK, 4); s.round(x, top - 1.3, z, 0.3, 0.07, 0.26, t.accent, 16); k.glow.ball(x, top - 1.28, z, 0.1, 0.1, 0.1, light, 8); }); }
  else if (style === 'trusses') {
    const steel = trim; for (let z = z0 + 2.2; z < z1 - 1; z += 4.4) { for (const h of [0.12, 0.72]) s.box(x0, top - h - 0.1, z - 0.06, x1, top - h, z + 0.06, steel); const n = Math.round(W / 1.2); for (let i = 0; i < n; i++) { const u = x0 + (W * i) / n, v = x0 + (W * (i + 1)) / n; s.rod([u, top - (i % 2 ? 0.17 : 0.77), z], [v, top - (i % 2 ? 0.77 : 0.17), z], 0.03, steel, 4); } }
    for (const x of [x0 + W * 0.2, x1 - W * 0.2]) s.rod([x, top - 0.35, z0], [x, top - 0.35, z1], 0.16, mix(color, 0xffffff, 0.35), 10); spots(5, (x, z) => { s.box(x - 0.9, top - 0.96, z - 0.1, x + 0.9, top - 0.88, z + 0.1, mix(steel, 0, 0.2)); k.glow.box(x - 0.86, top - 0.99, z - 0.07, x + 0.86, top - 0.95, z + 0.07, light); });
  } else if (style === 'gallery-track') { for (const z of [z0 + D * 0.25, z1 - D * 0.25]) { s.box(x0 + 0.8, top - 0.2, z - 0.03, x1 - 0.8, top - 0.14, z + 0.03, INK); for (let x = x0 + 1.6; x < x1 - 1; x += 1.9) { const d = z < cz ? -1 : 1; s.rod([x, top - 0.2, z], [x, top - 0.34, z + d * 0.1], 0.02, INK, 5); s.rod([x, top - 0.28, z], [x, top - 0.44, z + d * 0.2], 0.075, INK, 10); k.glow.rod([x, top - 0.435, z + d * 0.195], [x, top - 0.45, z + d * 0.21], 0.06, light, 10); } } }
  else if (style === 'neon-cove') { for (const [o, c, h] of [[0.35, t.accent, 0.1], [0.95, t.second, 0.22]] as const) for (const [p, q, u, v] of [[x0 + o, x1 - o, z0 + o, z0 + o + 0.05], [x0 + o, x1 - o, z1 - o - 0.05, z1 - o], [x0 + o, x0 + o + 0.05, z0 + o, z1 - o], [x1 - o - 0.05, x1 - o, z0 + o, z1 - o]]) k.glow.box(p, top - h - 0.05, u, q, top - h, v, c); s.box(x0 + 1.2, top - 0.3, z0 + 1.2, x1 - 1.2, top - 0.001, z1 - 1.2, mix(color, 0xffffff, 0.06)); spots(2.6, (x, z) => { if (x > x0 + 1.4 && x < x1 - 1.4 && z > z0 + 1.4 && z < z1 - 1.4) k.glow.rod([x, top - 0.29, z], [x, top - 0.32, z], 0.09, light, 10); }); }
  else { const nx = Math.max(2, Math.round(W / 2.2)), nz = Math.max(2, Math.round(D / 2.2)), o = 0.7; for (const [a, b, c, d] of [[x0, x1, z0, z0 + o], [x0, x1, z1 - o, z1], [x0, x0 + o, z0 + o, z1 - o], [x1 - o, x1, z0 + o, z1 - o]]) { lid(a, b, c, d, top, color); } k.clear.quad([x0 + o, top + 0.02, z0 + o], [x1 - o, top + 0.02, z0 + o], [x1 - o, top + 0.02, z1 - o], [x0 + o, top + 0.02, z1 - o], 0xbfe6ee); for (let i = 0; i <= nx; i++) { const x = x0 + o + ((W - o * 2) * i) / nx; s.box(x - 0.05, top - 0.2, z0 + o, x + 0.05, top + 0.05, z1 - o, trim); } for (let j = 0; j <= nz; j++) { const z = z0 + o + ((D - o * 2) * j) / nz; s.box(x0 + o, top - 0.14, z - 0.04, x1 - o, top + 0.05, z + 0.04, trim); } }
}

/** A framed picture: suns, sails, leaves or plain shapes in the colours of the place. */
export function picture(k: Kits, w: Wall, u: number, y: number, wide: number, tall: number, seed: string, t: Tone, frame: number): void {
  const rnd = seeded(seed), hues = [t.fabric, t.second, t.accent, t.metal, 0xfff6e6, 0x24456b], pick = () => hues[Math.floor(rnd() * hues.length)], a = u - wide / 2, b = u + wide / 2, c = y - tall / 2, d = y + tall / 2, one: Wall = { ...w, open: [[a, b, c, d]] }, o = 0.045;
  const full: Wall = { ...w, open: [[-1e3, 1e3, -1e3, 1e3]] }, f = 0.06; for (const [p, q, r, s] of [[a - f, b + f, c - f, c], [a - f, b + f, d, d + f], [a - f, a, c, d], [b, b + f, c, d]]) bar(k, full, p, q, r, s, 0.06, frame);
  const ground = pick(); block(k, one, a, b, c, d, ground, o); const kind = Math.floor(rnd() * 5), other = () => { let h = pick(); while (h === ground) h = pick(); return h; };
  if (kind === 0) { paint(k, one, disc(u + (rnd() - 0.5) * wide * 0.4, y + tall * 0.12, tall * 0.26, 24), other(), o + 0.003); for (let i = 0; i < 3; i++) paint(k, one, [[a, c], [b, c], [b, c + tall * (0.42 - i * 0.12) + rnd() * 0.1], [a, c + tall * (0.36 - i * 0.12)]], other(), o + 0.005 + i * 0.002); }
  else if (kind === 1) for (let i = 0; i < 5; i++) { const p = a + rnd() * wide, q = c + rnd() * tall, r = tall * (0.12 + rnd() * 0.25); paint(k, one, i % 2 ? disc(p, q, r, 22) : [[p - r, q - r], [p + r, q - r * 0.6], [p + r * 0.5, q + r], [p - r * 0.8, q + r * 0.7]], other(), o + 0.003 + i * 0.002); }
  else if (kind === 2) for (let i = 0; i < 7; i++) frond(k, one, u, c, 0.35 + (i / 6) * 2.45, tall * (0.7 + rnd() * 0.25), tall * 0.07, i % 2 ? other() : t.fabric, o + 0.003 + i * 0.002);
  else if (kind === 3) { const n = 4 + Math.floor(rnd() * 3); for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) { const p = a + (wide * i) / n, q = c + (tall * j) / 3, e = wide / n, g = tall / 3; paint(k, one, rnd() < 0.5 ? [[p, q], [p + e, q], [p + e, q + g]] : [[p, q], [p + e, q], [p, q + g]], other(), o + 0.003); } }
  else { const m = u + (rnd() - 0.5) * wide * 0.3; paint(k, one, [[a, c], [b, c], [b, c + tall * 0.28], [a, c + tall * 0.28]], other(), o + 0.003); paint(k, one, [[m, c + tall * 0.3], [m + wide * 0.24, c + tall * 0.3], [m, d - tall * 0.12]], other(), o + 0.005); paint(k, one, [[m - wide * 0.16, c + tall * 0.3], [m - 0.02, c + tall * 0.3], [m - 0.02, d - tall * 0.26]], other(), o + 0.005); paint(k, one, [[m - wide * 0.12, c + tall * 0.15], [m + wide * 0.2, c + tall * 0.15], [m + wide * 0.26, c + tall * 0.24], [m - wide * 0.2, c + tall * 0.24]], other(), o + 0.007); }
}

/** Rug with a border and a row of motifs. */
export function rug(k: Kits, x: number, z: number, w: number, d: number, y: number, a: number, b: number): void {
  const q = (x0: number, x1: number, z0: number, z1: number, c: number, o: number) => k.solid.quad([x0, y + o, z1], [x1, y + o, z1], [x1, y + o, z0], [x0, y + o, z0], c), l = x - w / 2, r = x + w / 2, n = z - d / 2, f = z + d / 2;
  k.solid.box(l, y, n, r, y + 0.018, f, b, a); q(l + 0.16, r - 0.16, n + 0.16, f - 0.16, b, 0.02); q(l + 0.24, r - 0.24, n + 0.24, f - 0.24, a, 0.022); q(l + 0.42, r - 0.42, n + 0.42, f - 0.42, mix(a, b, 0.22), 0.024);
  const along = w > d, long = along ? w : d, short = along ? d : w, m = Math.max(1, Math.round(long / 1.2)); for (let i = 0; i < m; i++) { const s = -long / 2 + ((i + 0.5) * long) / m, e = Math.min(0.42, short * 0.2); for (const [g, c, o] of [[1, b, 0.026], [0.62, a, 0.028], [0.3, b, 0.03]] as const) { const [px, pz] = along ? [x + s, z] : [x, z + s]; k.solid.quad([px - e * g, y + o, pz], [px, y + o, pz + e * g], [px + e * g, y + o, pz], [px, y + o, pz - e * g], c); } }
}

export interface RoomLight { floor: number; x: number; y: number; z: number; color: number; power: number; reach: number }
export interface DoorHandle { def: InteriorDoorDef; a: THREE.Group; b: THREE.Group | null; led: THREE.MeshBasicMaterial | null; open: number }
export interface VenueRooms { root: THREE.Group; floors: Map<number, THREE.Group>; lights: RoomLight[]; doors: DoorHandle[]; animate(elapsed: number): void }

function wallOf(s: WallSegment, y: number, windows: NonNullable<InteriorDef['windows']>): Wall {
  const mid = (s.start + s.end) / 2, half = (s.end - s.start) / 2, o = s.outwardSign, along = s.axis === 'x' ? o : -o;
  const at = (u: number, h: number, out: number): P3 => (s.axis === 'x' ? [s.coord - o * out, y + h, mid + along * u] : [mid + along * u, y + h, s.coord - o * out]);
  const holes = windows.filter((w) => w.axis === s.axis && (w.floor ?? 0) === s.floor && Math.abs(w.coord - s.coord) < 0.35 && w.max > s.start + 0.05 && w.min < s.end - 0.05)
    .map((w) => { const a = (Math.max(w.min, s.start) - mid) * along, b = (Math.min(w.max, s.end) - mid) * along; return [Math.min(a, b), Math.max(a, b), w.sillY, Math.min(w.topY, s.height - 0.05)] as const; }).sort((a, b) => a[0] - b[0]);
  const open: [number, number, number, number][] = []; let u = -half;
  for (const [a, b, sill, top] of holes) { if (a > u + 0.01) open.push([u, a, 0, s.height]); if (sill > 0.01) open.push([a, b, 0, sill]); if (top < s.height - 0.01) open.push([a, b, top, s.height]); u = Math.max(u, b); }
  if (u < half - 0.01) open.push([u, half, 0, s.height]);
  return { at, half, high: s.height, open };
}

function drawWindow(k: Kits, w: NonNullable<InteriorDef['windows']>[number], y: number, trim: number, tint: number): void {
  const at = (u: number, h: number, o: number): P3 => (w.axis === 'x' ? [w.coord + o, y + h, u] : [u, y + h, w.coord + o]), box = (a: number, b: number, c: number, d: number, o: number, color: number, kit: 'solid' | 'clear' = 'solid') => { const p = at(a, c, -o), q = at(b, d, o); k[kit].box(Math.min(p[0], q[0]), p[1], Math.min(p[2], q[2]), Math.max(p[0], q[0]), q[1], Math.max(p[2], q[2]), color); };
  const n = Math.max(1, w.cols ?? Math.round((w.max - w.min) / 1.6)), f = 0.07; box(w.min, w.max, w.sillY, w.sillY + f, 0.12, trim); box(w.min, w.max, w.topY - f, w.topY, 0.1, trim); if (w.topY - w.sillY > 2.4) box(w.min, w.max, w.topY - 0.75, w.topY - 0.7, 0.05, trim);
  for (let i = 0; i <= n; i++) { const u = w.min + ((w.max - w.min) * i) / n, e = i === 0 || i === n ? f : f * 0.6; box(Math.max(w.min, u - e / 2), Math.min(w.max, u + e / 2), w.sillY, w.topY, 0.08, trim); } const p = at(w.min, w.sillY, 0), q = at(w.max, w.topY, 0); k.clear.quad(p, [q[0], p[1], q[2]], q, [p[0], q[1], p[2]], tint);
}

/** A cell door, drawn like the fixed ones beside it. */
function barredLeaf(wide: number): THREE.Group { const k = newKits(), g = new THREE.Group(); barredDoor(k, 0, wide, 0.085); g.add(...meshesOf(k)); return g; }

function doorLeaf(axis: 'x' | 'z', wide: number, high: number, dir: 1 | -1, t: Tone): THREE.Group {
  const k = newKits(), c = mix(t.fabric, 0xffffff, 0.12), w = wide - 0.03, box = (u0: number, u1: number, y0: number, y1: number, o: number, color: number, r = 0) => { const a = Math.min(u0 * dir, u1 * dir), b = Math.max(u0 * dir, u1 * dir); if (axis === 'x') { if (r) pad(k.solid, -o, y0, a, o, y1, b, color, r); else k.solid.box(-o, y0, a, o, y1, b, color); } else if (r) pad(k.solid, a, y0, -o, b, y1, o, color, r); else k.solid.box(a, y0, -o, b, y1, o, color); };
  box(0.01, w, 0.02, high - 0.03, 0.04, c, 0.012); for (const [y0, y1] of [[0.32, high * 0.42], [high * 0.48, high - 0.32]]) { box(w * 0.18, w * 0.82, y0, y1, 0.048, mix(c, 0xffffff, 0.22)); box(w * 0.24, w * 0.76, y0 + 0.07, y1 - 0.07, 0.054, c); } box(0.03, w - 0.03, 0.04, 0.22, 0.046, t.metal); box(w - 0.24, w - 0.08, 1.02, 1.06, 0.1, t.metal); box(w - 0.12, w - 0.08, 0.96, 1.12, 0.06, t.metal); const g = new THREE.Group(); g.add(...meshesOf(k)); return g;
}

/** Runs a job that can be done bit by bit straight to its end. */
export function finishNow<T>(job: Generator<void, T>): T {
  for (;;) { const r = job.next(); if (r.done) return r.value; }
}

/** Everything inside one venue, in its own local space: the entrance wall faces +Z. */
export const buildVenueRooms = (def: InteriorDef): VenueRooms => finishNow(raiseVenueRooms(def));

/** The same in small steps, so a venue can be made ready while the player is still walking up to it. */
export function* raiseVenueRooms(def: InteriorDef): Generator<void, VenueRooms> {
  const look = VENUE_LOOKS[def.id], t = look.tone, kits = new Map<number, Kits>(), at = (f: number): Kits => { let k = kits.get(f); if (!k) kits.set(f, (k = newKits())); return k; }, lights: RoomLight[] = [], windows = def.windows ?? [];
  const finish = (id: string): Finish => look.rooms[id] ?? Object.values(look.rooms)[0];
  for (const r of def.rooms) {
    yield;
    if (r.open) continue;
    const f = r.floor ?? 0, y = getVisualFloorBaseY(f), k = at(f), n = finish(r.id), w = r.maxX - r.minX, d = r.maxZ - r.minZ;
    // Stairs leave holes, so the rest is laid piece by piece.
    for (const p of r.floorHoles ? subtractRects(r, r.floorHoles) : [r]) drawFloor(k, { ...r, ...p }, y, n, `${def.id}${r.id}`);
    for (const p of r.ceilingHoles ? subtractRects(r, r.ceilingHoles) : [r]) drawCeiling(k, { ...r, ...p }, y, n[6], look.trim, t, look.light);
    const nx = Math.max(1, Math.round(w / 11)), nz = Math.max(1, Math.round(d / 13));
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) lights.push({ floor: f, x: r.minX + ((i + 0.5) * w) / nx, y: y + r.height * 0.72, z: r.minZ + ((j + 0.5) * d) / nz, color: look.dim ? mix(look.light, (i + j) % 2 ? t.accent : t.second, 0.45) : look.light, power: Math.min(26, 6 + (w * d) / nx / nz / 9) * (look.dim ? 1.25 : 1), reach: Math.max(12, Math.hypot(w / nx, d / nz) * 1.25) });
  }
  const spots = (s: WallSegment, u: number, wide: number): boolean => { const o = s.outwardSign, along = s.axis === 'x' ? o : -o, mid = (s.start + s.end) / 2 + along * u; return !def.props.some((p) => (p.floor ?? 0) === s.floor && Math.abs((s.axis === 'x' ? p.x : p.z) - s.coord) < 1.1 && Math.abs((s.axis === 'x' ? p.z : p.x) - mid) < wide * 0.5 + 0.7) && !def.colliders.some((c) => (c.floor ?? 0) === s.floor && (s.axis === 'x' ? Math.min(Math.abs(c.minX - s.coord), Math.abs(c.maxX - s.coord)) < 0.8 && mid > c.minZ - wide / 2 && mid < c.maxZ + wide / 2 : Math.min(Math.abs(c.minZ - s.coord), Math.abs(c.maxZ - s.coord)) < 0.8 && mid > c.minX - wide / 2 && mid < c.maxX + wide / 2)); };
  for (const [i, s] of computeRoomWallSegments(def.rooms, def.doorways).entries()) {
    if (i % 3 === 0) yield;
    if (s.room.open) continue;
    const k = at(s.floor), w = wallOf(s, getVisualFloorBaseY(s.floor), windows), n = finish(s.room.id), seed = `${def.id}${i}`;
    drawWall(k, w, n, look.trim, seed);
    if (look.bare) continue;
    const calm = n[3] === 'plain' || n[3] === 'panels' || n[3] === 'stripes' || n[3] === 'boards' || n[3] === 'bricks' || n[3] === 'cast', step = 3.6, m = Math.floor((w.half * 2 - 0.8) / step);
    for (let j = 0; j < m; j++) { const u = (j - (m - 1) / 2) * step; if (!w.open.some(([a, b, , top]) => a <= u - 1 && b >= u + 1 && top > 3)) continue; if (calm && j % 2 === 0 && spots(s, u, 1.7)) picture(k, w, u, 2.05, 1.25 + (i % 3) * 0.2, 1.05, `${seed}${j}`, t, i % 2 ? t.wood : look.trim); else if (j % 2 && spots(s, u, 0.6)) { bar(k, w, u - 0.05, u + 0.05, 2, 2.4, 0.07, t.metal); const p = w.at(u, 2.12, 0.14); k.glow.round(p[0], p[1], p[2], 0.06, 0.1, 0.2, look.light, 10); } }
  }
  yield;
  // Doorways: a frame, and the wall above it on both sides.
  for (const o of def.doorways) {
    const f = o.floor ?? 0, y = getVisualFloorBaseY(f), k = at(f), box = (a: number, b: number, c: number, d: number, e: number, color: number) => (o.axis === 'x' ? k.solid.box(o.coord - e, c, a, o.coord + e, d, b, color) : k.solid.box(a, c, o.coord - e, b, d, o.coord + e, color));
    for (const s of [-1, 1] as const) {
      const room = def.rooms.find((r) => (r.floor ?? 0) === f && (o.axis === 'x' ? Math.abs((s > 0 ? r.maxX : r.minX) - o.coord) < 0.08 && r.minZ < (o.min + o.max) / 2 && r.maxZ > (o.min + o.max) / 2 : Math.abs((s > 0 ? r.maxZ : r.minZ) - o.coord) < 0.08 && r.minX < (o.min + o.max) / 2 && r.maxX > (o.min + o.max) / 2));
      if (!room || room.open || room.height <= o.height + 0.05) continue;
      const w = wallOf({ axis: o.axis, coord: o.coord, start: o.min, end: o.max, outwardSign: s, height: room.height, wallColor: 0, room, floor: f, isExterior: false }, y, []);
      drawWall(k, { ...w, open: [[-w.half, w.half, o.height, room.height]] }, finish(room.id), look.trim, `${def.id}${o.coord}${o.min}`);
    }
    box(o.min - 0.14, o.min + 0.02, y, y + o.height + 0.14, 0.1, look.trim); box(o.max - 0.02, o.max + 0.14, y, y + o.height + 0.14, 0.1, look.trim); box(o.min - 0.18, o.max + 0.18, y + o.height, y + o.height + 0.16, 0.12, look.trim); box(o.min, o.max, y + 0.001, y + 0.008, 0.1, t.metal);
  }
  for (const w of windows) drawWindow(at(w.floor ?? 0), w, getVisualFloorBaseY(w.floor ?? 0), look.trim, look.dim ? 0x6f8fc0 : 0xcfeaf0);
  // Glass doors to the street.
  { const k = at(0), z = def.rooms.reduce((m, r) => ((r.floor ?? 0) === 0 && r.minX <= def.exitX && r.maxX >= def.exitX && Math.abs(r.maxZ - def.exitZ) < Math.abs(m - def.exitZ) ? r.maxZ : m), 999), x = def.exitX; for (const u of [-1.6, 0, 1.6]) k.solid.box(x + u - 0.06, 0, z - 0.05, x + u + 0.06, 2.8, z + 0.14, look.trim); k.solid.box(x - 1.66, 2.74, z - 0.06, x + 1.66, 2.9, z + 0.16, look.trim); k.clear.quad([x + 1.6, 0.05, z + 0.05], [x - 1.6, 0.05, z + 0.05], [x - 1.6, 2.74, z + 0.05], [x + 1.6, 2.74, z + 0.05], 0xcfeaf0); for (const u of [-0.16, 0.16]) k.solid.rod([x + u, 0.8, z - 0.1], [x + u, 1.7, z - 0.1], 0.02, t.metal, 6); k.solid.box(x - 0.5, 2.98, z - 0.12, x + 0.5, 3.3, z - 0.02, INK); neonText(k.glow, (u, y, o) => [x - u, y, z - 0.12 - o], 'EXIT', 0, 3.05, 0.18, 0.01, 0x54ffae); }
  for (const [i, p] of def.props.entries()) { if (i % 3 === 0) yield; const f = p.floor ?? 0, bag = p.kind.startsWith('luggage_') || p.kind === 'airport_rolling_suitcase'; drawProp(at(f), p.kind, p.x, getVisualFloorBaseY(f) + (p.y ?? 0), p.z, p.rotY ?? 0, p.scale ?? 1, bag ? luggageTone(Math.abs(Math.round(p.x * 11 + p.z * 17))) : t); }
  // Venues without fixtures of their own get rugs under their seating.
  if (!SETS[def.id]) for (const p of def.props) if (p.kind === 'coffee_table' || p.kind === 'tea_ceremony_table') { const r = def.rooms.find((q) => (q.floor ?? 0) === (p.floor ?? 0) && p.x > q.minX && p.x < q.maxX && p.z > q.minZ && p.z < q.maxZ); if (!r) continue; const w = Math.min(3.8, 2 * Math.min(p.x - r.minX, r.maxX - p.x) - 0.6), d = Math.min(3, 2 * Math.min(p.z - r.minZ, r.maxZ - p.z) - 0.6); if (w > 1.4 && d > 1.4) rug(at(p.floor ?? 0), p.x, p.z, w, d, getVisualFloorBaseY(p.floor ?? 0), Math.round(p.x) % 2 ? t.accent : t.fabric, mix(t.second, 0xffffff, 0.3)); }
  const root = new THREE.Group(), floors = new Map<number, THREE.Group>(), group = (f: number) => { let g = floors.get(f); if (!g) { floors.set(f, (g = new THREE.Group())); root.add(g); } return g; };
  yield;
  const animate = SETS[def.id]?.({ at, group, lights, t, look }) ?? (() => {});
  root.name = `rooms ${def.id}`;
  for (const [f, k] of kits) { yield; for (const m of meshesOf(k)) group(f).add(m); }
  yield;
  const doors = (def.doors ?? []).map((d): DoorHandle => {
    const y = getVisualFloorBaseY(d.floor), span = d.max - d.min, hang = (leaf: THREE.Group, s: number) => { leaf.position.set(d.axis === 'x' ? d.coord : s, y, d.axis === 'x' ? s : d.coord); group(d.floor).add(leaf); return leaf; };
    const a = d.barred ? hang(barredLeaf(span), d.min) : hang(doorLeaf(d.axis, d.doubleDoor ? span / 2 : span, d.height, 1, t), d.min), b = d.doubleDoor ? hang(doorLeaf(d.axis, span / 2, d.height, -1, t), d.max) : null; let led: THREE.MeshBasicMaterial | null = null;
    if (d.readerSide !== undefined) { const k = newKits(), r = new THREE.Group(), s = d.readerSide; pad(k.solid, -0.055, -0.11, -0.025, 0.055, 0.11, 0.025, INK, 0.012); k.solid.box(-0.035, -0.07, 0.024, 0.035, 0, 0.03, t.metal); led = new THREE.MeshBasicMaterial({ color: 0xff3b5c }); const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.026, 0.012), led); lamp.position.set(0, 0.055, 0.028); r.add(...meshesOf(k), lamp); r.position.set(d.axis === 'x' ? d.coord + s * 0.13 : d.max + 0.16, y + 1.24, d.axis === 'x' ? d.max + 0.16 : d.coord + s * 0.13); r.rotation.y = d.axis === 'x' ? (s * Math.PI) / 2 : s > 0 ? 0 : Math.PI; group(d.floor).add(r); }
    return { def: d, a, b, led, open: 0 };
  });
  return { root, floors, lights, doors, animate };
}
