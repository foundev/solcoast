import type * as THREE from 'three';
import { type Kits, type P3, seeded } from './meshKit';
import { model } from './surfaces';

export type BoatKind = 'speedboat' | 'cruiser' | 'sailboat' | 'motorboat' | 'watertaxi' | 'cruiseship' | 'containership';

interface Hull {
  length: number; width: number;
  /** Deck height at bow and stern above the keel, and where the water reaches. */
  bow: number; stern: number; water: number;
  side: number; stripe: number; under: number; deck: number;
  /** How far the bow leans forward, and how full the hull stays toward the ends. */
  rake: number; full: number; rail?: number;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** A hull floating with its keel at y = 0 and its bow toward -Z. Returns the deck height and half width at any point along it. */
function hull(k: Kits, h: Hull): { deck: (z: number) => number; half: (z: number) => number } {
  const L = h.length, n = 26, at = (i: number) => i / n;
  const half = (t: number) => (h.width / 2) * Math.pow(Math.min(1, Math.sin(Math.min(1, t / 0.5) * Math.PI / 2)), h.full) * (1 - 0.14 * Math.pow(Math.max(0, (t - 0.6) / 0.4), 2));
  const sheer = (t: number) => lerp(h.bow, h.stern, Math.pow(t, 0.75)), z = (t: number, y: number) => -L / 2 + t * L + h.rake * (1 - y / Math.max(0.1, sheer(t))) * Math.max(0, 1 - t * 3);
  const levels = (t: number): [number, number][] => { const s = sheer(t), b = half(t), w = h.water; return [[0, b * 0.06], [w * 0.45, b * 0.62], [w, b * 0.84], [w + 0.001, b * 0.84], [lerp(w, s, 0.2), b * 0.9], [lerp(w, s, 0.2) + 0.001, b * 0.9], [lerp(w, s, 0.6), b * 0.965], [s, b]]; };
  const color = [h.under, h.under, h.stripe, h.stripe, h.side, h.side, h.side];
  for (const side of [-1, 1]) for (let r = 0; r < 7; r++) {
    if (r === 2 || r === 4) continue;
    k.solid.sheet(Array.from({ length: n + 1 }, (_, i) => { const t = at(i), l = levels(t); return [r, r + 1].map((q) => [side * l[q][1], l[q][0], z(t, l[q][0])] as P3); }), color[r], side > 0);
  }
  const end = levels(1);
  for (let r = 0; r < 7; r++) k.solid.quad([-end[r][1], end[r][0], L / 2], [end[r][1], end[r][0], L / 2], [end[r + 1][1], end[r + 1][0], L / 2], [-end[r + 1][1], end[r + 1][0], L / 2], color[r]);
  const rail = h.rail ?? 0;
  k.solid.sheet(Array.from({ length: n + 1 }, (_, i) => { const t = at(i), y = sheer(t) - rail; return [-1, 1].map((s) => [s * half(t) * (rail ? 0.985 : 1), y, z(t, y)] as P3); }), h.deck);
  if (rail) for (const side of [-1, 1]) k.solid.sheet(Array.from({ length: n + 1 }, (_, i) => { const t = at(i), y = sheer(t); return [[side * half(t), y, z(t, y)], [side * half(t) * 0.94, y, z(t, y) + (t < 0.1 ? 0.06 : 0)], [side * half(t) * 0.94, y - rail, z(t, y - rail) + (t < 0.1 ? 0.06 : 0)]] as P3[]; }), 0xf7f3ea, side > 0);
  const T = (zz: number) => Math.min(1, Math.max(0, (zz + L / 2) / L));
  return { deck: (zz) => sheer(T(zz)) - rail, half: (zz) => half(T(zz)) };
}

const WHITE = 0xf8f4ea, TEAK = 0xc08a57, GLASS = 0x22343d, STEEL = 0xcdd2d4, DARK = 0x24282c;

/** Cabin with sloping ends and a band of windows. */
function house(k: Kits, x: number, y0: number, z0: number, z1: number, w: number, h: number, color: number, lean = 0.4, glass: 'glass' | 'room' = 'glass'): void {
  const b: P3[] = [[x - w / 2, y0, z1], [x + w / 2, y0, z1], [x + w / 2, y0, z0], [x - w / 2, y0, z0]], t: P3[] = [[x - w * 0.45, y0 + h, z1 - lean * 0.3], [x + w * 0.45, y0 + h, z1 - lean * 0.3], [x + w * 0.45, y0 + h, z0 + lean], [x - w * 0.45, y0 + h, z0 + lean]];
  k.solid.hexa(b, t, color);
  const mix = (i: number, v: number, u: number): P3 => { const j = (i + 1) % 4, p = [0, 1, 2].map((a) => lerp(lerp(b[i][a], b[j][a], u), lerp(t[i][a], t[j][a], u), v)), o = [[0, 1], [1, 0], [0, -1], [-1, 0]][i]; return [p[0] + o[0] * 0.02, p[1], p[2] + o[1] * 0.02]; };
  for (let i = 0; i < 4; i++) { const n = Math.max(1, Math.round((i % 2 ? Math.abs(z1 - z0) : w) / 1.5)); for (let j = 0; j < n; j++) k[glass].quad(mix(i, 0.36, (j + 0.08) / n), mix(i, 0.36, (j + 0.92) / n), mix(i, 0.84, (j + 0.92) / n), mix(i, 0.84, (j + 0.08) / n), glass === 'glass' ? GLASS : 0x3a4b52); }
}
const rails = (k: Kits, h: ReturnType<typeof hull>, z0: number, z1: number, up = 0.55) => { const n = Math.max(2, Math.round((z1 - z0) / 0.9)); for (const s of [-1, 1]) for (let i = 0; i <= n; i++) { const p = (j: number, y: number): P3 => { const z = lerp(z0, z1, j / n); return [s * h.half(z) * 0.95, h.deck(z) + y, z]; }; k.solid.rod(p(i, 0), p(i, up), 0.016, STEEL, 5); if (i < n) k.solid.rod(p(i, up), p(i + 1, up), 0.02, STEEL, 5); } };
const bench = (k: Kits, x0: number, x1: number, y: number, z: number, d: number, c: number) => { k.solid.box(x0, y, z, x1, y + 0.36, z + d, c); k.solid.box(x0, y + 0.36, z + d - 0.14, x1, y + 0.78, z + d, c); };

const BUILD: Record<BoatKind, (k: Kits) => void> = {
  speedboat: (k) => {
    const h = hull(k, { length: 8.2, width: 2.6, bow: 1.45, stern: 1.2, water: 0.62, side: 0xe64b3c, stripe: WHITE, under: 0x24313d, deck: WHITE, rake: -0.9, full: 0.72 }), y = h.deck(0);
    k.solid.box(-0.95, y - 0.02, -0.4, 0.95, y + 0.02, 3.4, TEAK);
    k.glass.hexa([[-0.95, y, -0.35], [0.95, y, -0.35], [0.95, y, -0.42], [-0.95, y, -0.42]], [[-0.8, y + 0.52, 0.12], [0.8, y + 0.52, 0.12], [0.8, y + 0.52, 0.06], [-0.8, y + 0.52, 0.06]], GLASS);
    bench(k, -0.8, -0.1, y, 0.7, 0.6, 0xf2c14e); bench(k, 0.1, 0.8, y, 0.7, 0.6, 0xf2c14e); bench(k, -0.9, 0.9, y, 2.2, 0.7, 0xf2c14e);
    k.solid.box(-0.5, y - 0.1, 3.6, 0.5, y + 0.35, 4.15, 0x24313d); k.solid.box(-0.28, 0.2, 4.1, 0.28, y + 0.55, 4.55, DARK);
  },
  motorboat: (k) => {
    const h = hull(k, { length: 6.5, width: 2.4, bow: 1.3, stern: 1.05, water: 0.55, side: WHITE, stripe: 0x2fa8a3, under: 0x2c4a63, deck: 0xefe3c8, rake: -0.7, full: 0.62, rail: 0.22 }), y = h.deck(0.4);
    k.solid.box(-0.36, y, -0.35, 0.36, y + 0.95, 0.2, WHITE); k.glass.box(-0.42, y + 0.95, -0.4, 0.42, y + 1.35, -0.34, GLASS);
    for (const s of [-1, 1]) for (const z of [-0.5, 0.9]) k.solid.rod([s * 0.75, y, z], [s * 0.7, y + 1.95, z], 0.028, STEEL, 6);
    k.solid.box(-0.95, y + 1.95, -0.75, 0.95, y + 2.03, 1.15, 0x2fa8a3); bench(k, -0.4, 0.4, y, 0.55, 0.45, 0xf2c14e); bench(k, -0.85, 0.85, y, 1.9, 0.5, 0xf2c14e);
    k.solid.box(-0.24, 0.15, 3.2, 0.24, 1.75, 3.62, DARK);
  },
  cruiser: (k) => {
    const h = hull(k, { length: 12.5, width: 3.8, bow: 2.15, stern: 1.55, water: 0.78, side: WHITE, stripe: 0x2c4a63, under: 0x9b3a30, deck: TEAK, rake: -1.5, full: 0.62, rail: 0.18 });
    house(k, 0, h.deck(0) - 0.05, -2.6, 2.6, 2.7, 1.35, WHITE, 1.3); const y = h.deck(0) + 1.3;
    k.solid.box(-1.35, y, -1.0, 1.35, y + 0.08, 3.4, WHITE); k.glass.hexa([[-1.0, y + 0.08, -0.7], [1.0, y + 0.08, -0.7], [1.0, y + 0.08, -0.78], [-1.0, y + 0.08, -0.78]], [[-0.9, y + 0.6, -0.4], [0.9, y + 0.6, -0.4], [0.9, y + 0.6, -0.46], [-0.9, y + 0.6, -0.46]], GLASS);
    bench(k, -0.9, 0.9, y + 0.08, 1.6, 0.6, 0xf2efe2); for (const s of [-1, 1]) k.solid.rod([s * 1.2, y, 1.4], [s * 0.9, y + 1.25, 1.8], 0.06, WHITE, 8); k.solid.rod([-0.9, y + 1.25, 1.8], [0.9, y + 1.25, 1.8], 0.06, WHITE, 8); k.solid.ball(0, y + 1.42, 1.8, 0.26, 0.16, 0.26, WHITE);
    bench(k, -1.3, 1.3, h.deck(5) , 4.6, 0.7, 0x2c4a63); rails(k, h, -5.7, -1.4); k.solid.box(-1.3, 0.62, 6.2, 1.3, 0.76, 6.95, TEAK);
  },
  watertaxi: (k) => {
    const h = hull(k, { length: 11, width: 3.5, bow: 1.7, stern: 1.45, water: 0.74, side: 0xf5bd2f, stripe: 0x24313d, under: 0x24313d, deck: 0xe7dcc2, rake: -0.8, full: 0.45, rail: 0.25 }), y = h.deck(0);
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) k.solid.rod([s * 1.5, y, -2.6 + i * 1.35], [s * 1.5, y + 2.05, -2.6 + i * 1.35], 0.04, WHITE, 6);
    k.solid.box(-1.72, y + 2.05, -3.1, 1.72, y + 2.2, 4.6, 0xf5bd2f); for (let i = 0; i < 22; i++) if (i % 2) for (const s of [-1, 1]) k.solid.box(s * 1.72 - 0.02, y + 2.06, -3.1 + i * 0.35, s * 1.72 + 0.02, y + 2.19, -2.75 + i * 0.35, DARK);
    for (let i = 0; i < 5; i++) for (const s of [-1, 1]) bench(k, s < 0 ? -1.35 : 0.3, s < 0 ? -0.3 : 1.35, y, -1.6 + i * 1.15, 0.45, 0x2fa8a3);
    house(k, 0, y, -3.6, -2.4, 1.9, 1.95, WHITE, 0.3); k.solid.box(-0.6, y + 2.2, -2.9, 0.6, y + 2.6, -2.75, 0x24313d); k.glow.box(-0.52, y + 2.27, -2.92, 0.52, y + 2.53, -2.9, 0xfff1b8);
  },
  sailboat: (k) => {
    const h = hull(k, { length: 10.5, width: 3.2, bow: 1.6, stern: 1.3, water: 0.76, side: 0x24476a, stripe: WHITE, under: 0x9b3a30, deck: TEAK, rake: -1.2, full: 0.8, rail: 0.08 }), y = h.deck(-1);
    house(k, 0, y, -2.4, 1.2, 1.7, 0.62, WHITE, 0.6); k.solid.box(-0.75, y + 0.02, 1.6, 0.75, y + 0.08, 4.3, 0xefe3c8); bench(k, -1.1, -0.55, y, 1.8, 2.0, WHITE); bench(k, 0.55, 1.1, y, 1.8, 2.0, WHITE);
    k.solid.rod([0, y, -1.4], [0, 16.2, -1.4], 0.085, STEEL, 10, 0.05); k.solid.rod([0, y + 1.5, -1.4], [0, y + 1.45, 3.7], 0.06, STEEL, 8); k.solid.rod([0, 15.9, -1.4], [0, h.deck(-5) + 0.1, -5.2], 0.012, STEEL, 4); k.solid.rod([0, 16, -1.4], [0, h.deck(5), 5.1], 0.012, STEEL, 4);
    // Two bellied sails, seen from both sides.
    const sail = (a: P3, b: P3, c: P3, belly: number, col: number) => { const n = 7, g = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: n + 1 }, (_, j) => { const v = i / n, u = j / n, p = [0, 1, 2].map((q) => lerp(lerp(a[q], b[q], u), c[q], v)) as [number, number, number]; p[0] += belly * Math.sin(Math.PI * u) * (1 - v) * Math.sin(Math.PI * Math.min(1, v + 0.25)); return p as P3; })); k.solid.sheet(g, col); k.solid.sheet(g.map((r) => r.map((p) => [p[0] - 0.02, p[1], p[2]] as P3)), col, true); };
    sail([0, y + 1.6, -1.25], [0, y + 1.55, 3.5], [0, 15.6, -1.25], 0.75, 0xfdf6e6); sail([0, h.deck(-5) + 0.5, -5.0], [0, y + 1.2, -1.7], [0, 14.6, -1.75], 0.6, 0xf2b9a0); rails(k, h, -5.0, 4.9, 0.5);
  },
  cruiseship: (k) => {
    hull(k, { length: 185, width: 21, bow: 14.5, stern: 11, water: 2.2, side: WHITE, stripe: 0x1f6f8b, under: 0x24476a, deck: 0xc99a68, rake: -9, full: 0.36, rail: 1.0 }); const rnd = seeded('ship');
    // Rows of cabins with balconies, one deck above another.
    for (let d = 0; d < 7; d++) {
      const y = 11.5 + d * 2.9, z0 = -66 + d * 3.2, z1 = 80 - d * 2.4, w = 9.9 - d * 0.18;
      k.solid.box(-w, y, z0, w, y + 2.9, z1, d % 2 ? 0xf3eee2 : WHITE); k.solid.box(-w - 0.9, y - 0.12, z0 + 2, w + 0.9, y + 0.1, z1 - 1, 0xffffff);
      for (const s of [-1, 1]) { k.glass.box(s * (w + 0.86) - 0.03, y + 0.1, z0 + 2, s * (w + 0.86) + 0.03, y + 1.0, z1 - 1, 0x6fa8b5); for (let z = z0 + 3; z < z1 - 4; z += 4) { const x = s * (w + 0.03); (rnd() < 0.7 ? k.room : k.glass).quad(...([[x, y + 0.2, s > 0 ? z + 3 : z], [x, y + 0.2, s > 0 ? z : z + 3], [x, y + 2.3, s > 0 ? z : z + 3], [x, y + 2.3, s > 0 ? z + 3 : z]] as [P3, P3, P3, P3]), 0x34505c); k.solid.box(Math.min(s * w, s * (w + 0.9)), y, z + 3.35, Math.max(s * w, s * (w + 0.9)), y + 2.9, z + 3.5, WHITE); } }
      for (let x = -w + 0.8; x < w - 2; x += 2.6) k.room.quad([x + 2, y + 0.9, z0 - 0.03], [x, y + 0.9, z0 - 0.03], [x, y + 2.3, z0 - 0.03], [x + 2, y + 2.3, z0 - 0.03], 0x34505c);
    }
    const top = 31.8; house(k, 0, top, -46, -30, 17, 3.4, WHITE, 3); k.solid.box(-9, top, -28, 9, top + 0.1, 60, 0xc99a68); k.solid.box(-4, top + 0.1, -10, 4, top + 0.25, 12, 0x4fc0cf); k.solid.round(0, top, 28, 3.8, 3, 7, 0x1f6f8b, 20); k.solid.round(0, top + 7, 28, 3.05, 3.05, 1.1, DARK, 20); k.solid.round(-6, top, 44, 0.25, 0.25, 7, STEEL, 8); k.solid.ball(0, top + 5, -36, 1.4, 1.4, 1.4, WHITE);
    for (let i = 0; i < 7; i++) for (const s of [-1, 1]) { k.solid.box(s * 10.6 - 1, 11.2, -40 + i * 15, s * 10.6 + 1, 13, -32 + i * 15, 0xf08a35); k.solid.box(s * 10.6 - 1.05, 11.9, -40 + i * 15, s * 10.6 + 1.05, 12.2, -32 + i * 15, WHITE); }
    for (let i = 0; i < 40; i++) for (const s of [-1, 1]) k.glow.ball(s * 8.9, top + 1.1, -26 + i * 2.1, 0.09, 0.09, 0.09, 0xffe3ae, 5);
  },
  containership: (k) => {
    const h = hull(k, { length: 185, width: 32, bow: 17, stern: 13, water: 5.2, side: 0x1f4e5f, stripe: WHITE, under: 0xa33e2f, deck: 0x7a5a48, rake: -8, full: 0.3, rail: 0.9 }), rnd = seeded('cargo'), C = [0xd9553f, 0x2f7f9b, 0xf0b13a, 0x4f8f5f, 0xe9e2d2, 0x8a4f7d, 0x35506b, 0xe07f3c], y0 = 13.2;
    for (let bay = 0; bay < 10; bay++) { const z = -74 + bay * 12.6 + (bay > 7 ? 24 : 0); for (let c = -5; c <= 5; c++) { const n = 3 + Math.floor(rnd() * 4) - (bay === 0 ? 2 : 0); for (let i = 0; i < n; i++) { const col = C[Math.floor(rnd() * C.length)], x = c * 2.55; k.solid.box(x - 1.2, y0 + i * 2.6, z, x + 1.2, y0 + i * 2.6 + 2.5, z + 12, col); } } k.solid.box(-14.5, y0, z - 0.45, 14.5, y0 + 9, z - 0.15, 0x5e6a70); }
    for (let d = 0; d < 7; d++) { const y = y0 + d * 3.3, w = 13 - d * 0.5; k.solid.box(-w, y, 28, w, y + 3.2, 44, WHITE); k.solid.box(-w - 0.6, y + 3.2, 27.4, w + 0.6, y + 3.35, 44.6, 0xe5e0d2); for (let x = -w + 1; x < w - 1.4; x += 2.4) { (d === 6 ? k.glass : k.room).quad([x + 1.4, y + 1.2, 27.97], [x, y + 1.2, 27.97], [x, y + 2.4, 27.97], [x + 1.4, y + 2.4, 27.97], 0x34505c); k.room.quad([x, y + 1.2, 44.03], [x + 1.4, y + 1.2, 44.03], [x + 1.4, y + 2.4, 44.03], [x, y + 2.4, 44.03], 0x34505c); } }
    k.solid.box(-16.4, y0 + 19.8, 28.5, 16.4, y0 + 20.2, 34, WHITE); k.solid.round(0, y0 + 23, 40, 2.2, 1.9, 6.5, 0xd9553f, 14); k.solid.rod([0, y0 + 23, 31], [0, y0 + 32, 31], 0.25, STEEL, 8); k.solid.rod([0, h.deck(-86), -84], [0, h.deck(-86) + 10, -84], 0.3, STEEL, 8);
  },
};

const made = new Map<BoatKind, THREE.Group>();
export function createBoat(kind: BoatKind): THREE.Group {
  let m = made.get(kind);
  if (!m) { m = model(BUILD[kind]); made.set(kind, m); }
  return m.clone();
}

/** Yachts moored in the marina: a cruiser hull stretched to size with its own trim colour. */
export function buildYacht(k: Kits, length: number, accent: number): void {
  const s = length / 14, h = hull(k, { length, width: length * 0.27, bow: 2.6 * s, stern: 1.9 * s, water: 0.9 * s, side: WHITE, stripe: accent, under: 0x24313d, deck: TEAK, rake: -2 * s, full: 0.66, rail: 0.2 }), y = h.deck(0);
  house(k, 0, y, -length * 0.2, length * 0.24, length * 0.2, 1.5 * s, WHITE, 1.8 * s, 'room'); house(k, 0, y + 1.5 * s, -length * 0.08, length * 0.18, length * 0.15, 1.2 * s, WHITE, 1.2 * s);
  k.solid.box(-length * 0.1, y + 1.48 * s, -length * 0.12, length * 0.1, y + 1.56 * s, length * 0.34, WHITE); bench(k, -length * 0.09, length * 0.09, h.deck(length * 0.4), length * 0.36, 0.8, accent); rails(k, h, -length * 0.46, -length * 0.1);
  k.solid.rod([0, y + 2.7 * s, length * 0.06], [0, y + 4.1 * s, length * 0.08], 0.06, WHITE, 6); k.solid.ball(0, y + 3.0 * s, length * 0.02, 0.32 * s, 0.24 * s, 0.32 * s, WHITE);
}
