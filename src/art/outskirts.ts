import * as THREE from 'three';
import { type Block, type Opening, type Plot, blockOf, face, hipRoof, slab, spread, storey } from './facade';
import { buildCafeTable, buildShrub } from './garden';
import { neonText } from './lettering';
import { type Kits, type P2, type P3, seeded } from './meshKit';

const from = <T,>(rnd: () => number, a: readonly T[]): T => a[Math.floor(rnd() * a.length)];
const row = (width: number, n: number, gap: number, kind: Opening['kind'] = 'shop'): Opening[] => Array.from({ length: n }, (_, i) => ({ u0: -width / 2 + (i * width) / n + gap, u1: -width / 2 + ((i + 1) * width) / n - gap, kind }));

/** A pool with coping, set into the ground beside a building. */
function pool(k: Kits, x0: number, z0: number, x1: number, z1: number, y: number): void {
  k.solid.box(x0 - 0.5, y - 0.1, z0 - 0.5, x1 + 0.5, y + 0.1, z1 + 0.5, 0xf3ece0);
  k.glass.quad([x0, y + 0.12, z1], [x1, y + 0.12, z1], [x1, y + 0.12, z0], [x0, y + 0.12, z0], 0x4fd0dc);
}

/** Sunset Hills and Key Sol: flat-roofed modernist villas of glass, stone and timber. */
export function buildModern(k: Kits, p: Plot): void {
  const rnd = seeded(p.id), white = from(rnd, [0xf8f5ee, 0xece4d6, 0xfdfcf8]), stone = from(rnd, [0xb79f83, 0x8f8576, 0xc9b597]), timber = from(rnd, [0x9a6238, 0x7a4b2b, 0xb67c4b]), along = p.front % 2 === 0;
  const levels = p.height > 13 ? 3 : 2, y1 = p.y + 3.5, whole = blockOf(p, y1), turn = rnd() < 0.5;
  const piece = (a0: number, a1: number, b0: number, b1: number, lo: number, hi: number): Block => {
    const u0 = turn ? 1 - a1 : a0, u1 = turn ? 1 - a0 : a1;
    return along ? { x0: whole.x0 + p.width * u0, x1: whole.x0 + p.width * u1, z0: p.front === 0 ? whole.z1 - p.depth * b1 : whole.z0 + p.depth * b0, z1: p.front === 0 ? whole.z1 - p.depth * b0 : whole.z0 + p.depth * b1, y0: lo, y1: hi }
      : { z0: whole.z0 + p.depth * u0, z1: whole.z0 + p.depth * u1, x0: p.front === 1 ? whole.x1 - p.width * b1 : whole.x0 + p.width * b0, x1: p.front === 1 ? whole.x1 - p.width * b0 : whole.x0 + p.width * b1, y0: lo, y1: hi };
  };
  const parts = [piece(0, 0.62, 0.3, 1, p.y, y1), piece(0.62, 1, 0.12, 0.85, p.y, y1)];
  for (let i = 1; i < levels; i++) parts.push(piece(0.18 + i * 0.1 * rnd(), 0.9 - i * 0.12, 0.12 + i * 0.05, 0.75, p.y + i * 3.5 + 0.3, p.y + (i + 1) * 3.5 + 0.3));
  parts.forEach((b, i) => {
    for (let side = 0; side < 4; side++) {
      const { at, width } = face(b, side), glassy = side === p.front || (side + 2) % 4 === p.front;
      storey(k, at, width, b.y0, b.y1, b.y0 + (glassy ? 0.12 : 1.7), b.y1 - 0.5, glassy ? row(width, Math.max(1, Math.round(width / 3.6)), 0.12) : row(width, 2, width * 0.17, 'window'), i === 1 ? stone : white, 0x2f3336, rnd);
      if (i === 1) for (let v = b.y0; v < b.y1 - 0.4; v += 0.42) for (let u = -width / 2 + ((v * 7) % 1); u < width / 2 - 0.7; u += 1.1 + rnd() * 0.6) if (!glassy) slab(k.solid, at, u, Math.min(width / 2, u + 0.85), v, v + 0.34, 0, 0.05 + rnd() * 0.05, stone);
    }
    const o = i ? 1.3 : 1.7;
    k.solid.box(b.x0 - o, b.y1, b.z0 - o, b.x1 + o, b.y1 + 0.3, b.z1 + o, white, 0xd9d4c8);
    k.solid.box(b.x0 - o + 0.3, b.y1 - 0.06, b.z0 - o + 0.3, b.x1 + o - 0.3, b.y1, b.z1 + o - 0.3, timber);
  });
  const { at, width } = face(whole, p.front), top = parts[2], f = face(top, p.front);
  for (let u = -f.width / 2; u < f.width * 0.05; u += 0.3) slab(k.solid, f.at, u, u + 0.12, top.y0, top.y1, 0.5, 0.62, timber);
  const e = turn ? 1 : -1, q = at(e * width * 0.24, 0, -p.depth * 0.02), hw = along ? width * 0.2 : p.width * 0.1, hd = along ? p.depth * 0.1 : width * 0.2;
  pool(k, q[0] - hw, q[2] - hd, q[0] + hw, q[2] + hd, p.y);
  for (let i = 0; i < 9; i++) { const s = at((rnd() - 0.5) * width, p.y, 0.6 + rnd() * 1.4); buildShrub(k, `${p.id}${i}`, s[0], s[1], s[2], 0.35 + rnd() * 0.4); }
}

/** Everglade Edge: sun-bleached motels, garages and diners along the expressway. */
export function buildRoadside(k: Kits, p: Plot): void {
  const rnd = seeded(p.id), kind = Math.floor(rnd() * 3), wall = from(rnd, [0xe8c07d, 0x9ec9bd, 0xe59a7a, 0xd8cfb8, 0x8fb0c4]), hot = from(rnd, [0xd8412f, 0x1f7a8c, 0xe08e1b]), rust = 0x8a6a55, b = blockOf(p, p.y + (kind === 0 ? 6.4 : 5)), f = face(b, p.front);
  if (kind === 0) {
    for (let side = 0; side < 4; side++) for (let l = 0; l < 2; l++) {
      const { at, width } = face(b, side), y = p.y + l * 3.2, n = Math.max(2, Math.round(width / 4)), front = side === p.front;
      storey(k, at, width, y, y + 3.2, y + 0.9, y + 2.3, front ? row(width, n, 1.25, 'window').map((o) => ({ ...o, u0: o.u0 + 0.35, u1: o.u1 + 0.75 })) : spread(width, 0.9, 3), wall, 0xf5efe2, rnd);
      if (!front) continue;
      for (let i = 0; i < n; i++) { const u = -width / 2 + (i * width) / n + 0.55; slab(k.solid, at, u, u + 0.95, y + 0.05, y + 2.2, 0, 0.05, from(rnd, [hot, 0xf5efe2, 0x2f6f73])); k.glow.box(...lampAt(at(u + 0.5, y + 2.45, 0.12)), 0xffe2a8); }
      slab(k.solid, at, -width / 2, width / 2, y + 3.05, y + 3.25, 0, 1.9, 0xf5efe2);
      for (let i = 0; i <= n; i++) { const u = Math.min(width / 2 - 0.1, -width / 2 + (i * width) / n + 0.05); slab(k.solid, at, u - 0.06, u + 0.06, y, y + 3.05, 1.72, 1.84, hot); }
      if (l) { slab(k.solid, at, -width / 2, width / 2, y + 0.95, y + 1.02, 1.74, 1.82, hot); for (let u = -width / 2; u < width / 2; u += 0.35) slab(k.solid, at, u, u + 0.04, y + 0.05, y + 0.95, 1.76, 1.8, 0xf5efe2); }
    }
  } else for (let side = 0; side < 4; side++) {
    const { at, width } = face(b, side), front = side === p.front, n = Math.max(1, Math.round(width / (kind === 1 ? 4.6 : 2.6)));
    storey(k, at, width, p.y, b.y1, p.y + (kind === 1 ? 0.05 : 0.9), p.y + 3.5, front ? row(width, n, kind === 1 ? 0.45 : 0.08) : [], kind === 1 ? wall : 0xdfe3e2, 0x3a3f42, rnd);
    if (front && kind === 1) for (const [i, o] of row(width, n, 0.45).entries()) if (i % 2) for (let v = 0.05; v < 3.4; v += 0.3) slab(k.solid, at, o.u0, o.u1, p.y + v, p.y + v + 0.26, -0.45, -0.2, 0xd5d2c8);
    for (let v = 0; v < 3; v++) slab(k.solid, at, -width / 2, width / 2, b.y1 - 0.4 - v * 0.3, b.y1 - 0.25 - v * 0.3, 0, 0.08, v % 2 ? 0xf5efe2 : hot);
    if (kind === 1 && !front) for (let u = -width / 2; u < width / 2; u += 0.5) slab(k.solid, at, u, u + 0.2, p.y, b.y1 - 1.2, 0, 0.06, rnd() < 0.2 ? rust : wall);
  }
  k.solid.box(b.x0 - 0.3, b.y1, b.z0 - 0.3, b.x1 + 0.3, b.y1 + 0.25, b.z1 + 0.3, 0xe9e3d5, 0xbdb6a8);
  const c = (rnd() < 0.5 ? -1 : 1) * (f.width / 2 - 1), word = ['MOTEL', 'TIRES', 'DINER'][kind], top = p.y + 11 + rnd() * 3;
  for (const s of [-0.9, 0.9]) slab(k.solid, f.at, c + s - 0.1, c + s + 0.1, p.y, top, 3.1, 3.3, 0x5a5f62);
  slab(k.solid, f.at, c - 2.5, c + 2.5, top - 3, top - 0.9, 2.95, 3.45, hot); neonText(k.glow, f.at, word, c, top - 2.55, 1.15, 3.56, 0xfff0c8);
  k.solid.hexa([f.at(c - 2.9, top - 0.6, 3.4), f.at(c + 1.6, top - 0.6, 3.4), f.at(c + 1.6, top - 0.6, 3), f.at(c - 2.9, top - 0.6, 3)], [f.at(c - 2.9, top + 0.1, 3.4), f.at(c + 3.4, top + 1.1, 3.4), f.at(c + 3.4, top + 1.1, 3), f.at(c - 2.9, top + 0.1, 3)], 0xf0b429);
  for (let i = 0; i < 6; i++) { const s = f.at((rnd() - 0.5) * f.width, p.y, 3.6 + rnd()); k.solid.round(s[0], s[1], s[2], 0.34, 0.34, 0.2, 0x26282a, 12); }
}
const lampAt = (q: P3): [number, number, number, number, number, number] => [q[0] - 0.09, q[1], q[2] - 0.09, q[0] + 0.09, q[1] + 0.16, q[2] + 0.09];

/** North Bay Highlands: hillside flats that step back floor by floor, dripping with planting. */
export function buildTerraces(k: Kits, p: Plot): void {
  const rnd = seeded(p.id), wall = from(rnd, [0xe7dccb, 0xd9b99b, 0xcfd6cf]), rail = from(rnd, [0x7a5a3f, 0x4f6d64]), n = Math.max(2, Math.min(12, Math.round(p.height / 3.4))), step = Math.min(1.7, (p.front % 2 ? p.width : p.depth) * 0.55 / n);
  for (let l = 0; l < n; l++) {
    const b = blockOf(p, p.y + (l + 1) * 3.4), cut = l * step; b.y0 = p.y + l * 3.4;
    if (p.front === 0) b.z1 -= cut; else if (p.front === 1) b.x1 -= cut; else if (p.front === 2) b.z0 += cut; else b.x0 += cut;
    for (let side = 0; side < 4; side++) {
      const { at, width } = face(b, side), front = side === p.front, c = Math.max(1, Math.round(width / 4.4));
      storey(k, at, width, b.y0, b.y1, b.y0 + (front ? 0.1 : 1), b.y1 - 0.6, front ? row(width, c, 0.35) : spread(width, 1.3, 2.2), wall, 0x40372f, rnd);
      if (!front) continue;
      for (let i = 0; i <= c; i++) slab(k.solid, at, -width / 2 + (i * width) / c - 0.12, -width / 2 + (i * width) / c + 0.12, b.y0, b.y1, 0, 0.9, wall);
      slab(k.solid, at, -width / 2 - 0.2, width / 2 + 0.2, b.y1 - 0.15, b.y1 + 0.12, -step - 0.2, 0.9, 0xf4eee2);
      if (l < n - 1) { slab(k.solid, at, -width / 2, width / 2, b.y1 + 0.12, b.y1 + 0.65, 0.35, 0.85, rail); for (let u = -width / 2 + 0.7; u < width / 2; u += 1.15 + rnd()) { const s = at(u, b.y1 + 0.5, 0.6); buildShrub(k, `${p.id}${l}${u}`, s[0], s[1], s[2], 0.4 + rnd() * 0.2); } }
    }
    k.solid.box(b.x0, b.y1 - 0.02, b.z0, b.x1, b.y1 + 0.05, b.z1, 0xcfc8ba);
  }
}

/** Bayview Heights: narrow gabled townhouses in a painted row. */
export function buildRowhouses(k: Kits, p: Plot): void {
  const rnd = seeded(p.id), f0 = face(blockOf(p, 0), p.front), n = Math.max(1, Math.round(f0.width / 6.4)), w = f0.width / n, along = p.front % 2 === 0, base = blockOf(p, 0), deep = along ? p.depth : p.width;
  let last = -1;
  for (let i = 0; i < n; i++) {
    const s = i * w, levels = Math.max(2, Math.min(5, Math.round(p.height / 3.3) - (rnd() < 0.4 ? 1 : 0))), back = rnd() * 1.1, b: Block = along ? { ...base, x0: base.x0 + s, x1: base.x0 + s + w } : { ...base, z0: base.z0 + s, z1: base.z0 + s + w };
    b.y1 = p.y + levels * 3.2; if (p.front === 0) b.z1 -= back; else if (p.front === 1) b.x1 -= back; else if (p.front === 2) b.z0 += back; else b.x0 += back;
    const hues = [0x3f6c8f, 0xe07a5f, 0xf2cc8f, 0x81b29a, 0x9d5c63, 0xf4f1de, 0x6d597a]; let h = Math.floor(rnd() * hues.length); if (h === last) h = (h + 1) % hues.length; last = h;
    const wall = hues[h], white = 0xfffdf7, f = face(b, p.front), roof = from(rnd, [0x4a4f57, 0x5e4b47, 0x3f5257]);
    for (let side = 0; side < 4; side++) {
      const { at, width } = face(b, side), front = side === p.front;
      for (let l = 0; l < levels; l++) {
        const y = p.y + l * 3.2, bay = width * 0.27;
        storey(k, at, width, y, y + 3.2, y + 0.85, y + 2.5, front ? (l ? [{ u0: width * 0.22, u1: width * 0.22 + 0.95, kind: 'window' }] : [{ u0: width * 0.2, u1: width * 0.2 + 1.1, kind: 'window' }]) : spread(width, 1, 3.2), wall, white, rnd);
        if (!front) continue;
        const c = -width * 0.17, a = [c - bay, c - bay * 0.6, c + bay * 0.6, c + bay], d = [0, 0.85, 0.85, 0];
        for (let q = 0; q < 3; q++) {
          const quad = (lo: number, hi: number, o: number, kit: Kits['solid'], color: number) => kit.quad(at(a[q], y + lo, d[q] + o), at(a[q + 1], y + lo, d[q + 1] + o), at(a[q + 1], y + hi, d[q + 1] + o), at(a[q], y + hi, d[q] + o), color);
          quad(0, 0.75, 0, k.solid, wall); quad(0.75, 2.5, 0, rnd() < 0.35 ? k.room : k.glass, 0x3b5a68); quad(2.5, 3.2, 0, k.solid, white); quad(0.68, 0.78, 0.04, k.solid, white);
        }
        for (const q of [1, 2]) slab(k.solid, at, a[q] - 0.07, a[q] + 0.07, y, y + 3.2, 0.72, 0.9, white);
      }
      if (front) { slab(k.solid, at, width * 0.2, width * 0.2 + 1.1, p.y + 0.1, p.y + 2.5, 0, 0.06, from(rnd, [0xc8553d, 0x2a4d69, 0xe9b44c])); for (let q = 0; q < 4; q++) slab(k.solid, at, width * 0.13, width * 0.27 + 1.1, p.y - 0.1, p.y + 0.62 - q * 0.17, 0, 0.35 * (q + 1), 0xcfc9bd); slab(k.solid, at, width * 0.15, width * 0.25 + 1.1, p.y + 2.75, p.y + 2.92, 0, 1.1, white); }
    }
    const rise = f.width * 0.55, half = f.width / 2, D = deep - back;
    k.solid.poly([f.at(-half, b.y1, 0), f.at(half, b.y1, 0), f.at(0, b.y1 + rise, 0)], wall);
    const g = face(b, (p.front + 2) % 4); k.solid.poly([g.at(-half, b.y1, 0), g.at(half, b.y1, 0), g.at(0, b.y1 + rise, 0)], wall);
    for (const e of [-1, 1]) { const lo = e * (half + 0.12), q: P3[] = [f.at(lo, b.y1 - 0.12, 0.35), f.at(lo, b.y1 - 0.12, -D), f.at(0, b.y1 + rise + 0.05, -D), f.at(0, b.y1 + rise + 0.05, 0.35)]; if (e > 0) k.solid.quad(q[0], q[1], q[2], q[3], roof); else k.solid.quad(q[1], q[0], q[3], q[2], roof); const m = (u: number, v: number, o: number) => f.at(u, v, o); k.solid.quad(...(e > 0 ? [m(half + 0.12, b.y1 - 0.35, 0.36), m(half + 0.12, b.y1 - 0.12, 0.36), m(0, b.y1 + rise + 0.05, 0.36), m(0, b.y1 + rise - 0.25, 0.36)] as const : [m(-half - 0.12, b.y1 - 0.12, 0.36), m(-half - 0.12, b.y1 - 0.35, 0.36), m(0, b.y1 + rise - 0.25, 0.36), m(0, b.y1 + rise + 0.05, 0.36)] as const), white); }
    k.solid.poly([f.at(-0.42, b.y1 + rise * 0.28, 0.03), f.at(0.42, b.y1 + rise * 0.28, 0.03), f.at(0.42, b.y1 + rise * 0.55, 0.03), f.at(-0.42, b.y1 + rise * 0.55, 0.03)], 0x3b5a68);
    const c = f.at(half * 0.55, b.y1 + rise * 0.4, -D * 0.4); k.solid.box(c[0] - 0.4, c[1] - 1, c[2] - 0.4, c[0] + 0.4, c[1] + 2, c[2] + 0.4, 0x9a5a48);
  }
}

/** Starlight Key: round thatched resort huts on timber decks. */
export function buildHuts(k: Kits, p: Plot): void {
  const rnd = seeded(p.id), nx = Math.max(1, Math.round(p.width / 9)), nz = Math.max(1, Math.round(p.depth / 9)), straw = [0xc9a25e, 0xb98f4c, 0xd6b26f];
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const x = p.x - p.width / 2 + ((i + 0.5) * p.width) / nx, z = p.z - p.depth / 2 + ((j + 0.5) * p.depth) / nz, r = Math.min(p.width / nx, p.depth / nz) * 0.34, y = p.y + 0.6, tall = i === 0 && j === 0 && p.height > 12 ? 2 : 1;
    k.solid.round(x, p.y - 0.2, z, r + 1.3, r + 1.3, 0.8, 0xa9804f, 20);
    for (let l = 0; l < tall; l++) for (let s = 0; s < 14; s++) { const a = (s / 14) * 6.2832, b = ((s + 1) / 14) * 6.2832, q = (t: number, v: number): P3 => [x + Math.sin(t) * r, v, z + Math.cos(t) * r], open = s % 3 !== 0, y0 = y + l * 3; k.solid.quad(q(a, y0), q(b, y0), q(b, y0 + 0.8), q(a, y0 + 0.8), 0xf5ead2); (open ? (rnd() < 0.5 ? k.room : k.glass) : k.solid).quad(q(a, y0 + 0.8), q(b, y0 + 0.8), q(b, y0 + 3), q(a, y0 + 3), open ? 0x7fb9b5 : 0xf5ead2); }
    for (let s = 0; s < 8; s++) { const a = (s / 8) * 6.2832; k.solid.round(x + Math.sin(a) * (r + 1), y, z + Math.cos(a) * (r + 1), 0.09, 0.07, 2.6, 0x7b5836, 7); }
    const top = y + tall * 3;
    for (let t = 0; t < 4; t++) for (let s = 0; s < 18; s++) { const a = (s / 18) * 6.2832, b = ((s + 1) / 18) * 6.2832, R = (r + 1.6) * (1 - t * 0.24), R2 = (r + 1.6) * (1 - (t + 1) * 0.24) , h = top - 0.5 + t * r * 0.4, h2 = h + r * 0.44; k.solid.quad([x + Math.sin(a) * R, h, z + Math.cos(a) * R], [x + Math.sin(b) * R, h, z + Math.cos(b) * R], [x + Math.sin(b) * R2, h2, z + Math.cos(b) * R2], [x + Math.sin(a) * R2, h2, z + Math.cos(a) * R2], straw[(s + t) % 3]); }
    for (let s = 0; s < 4; s++) buildShrub(k, `${p.id}${i}${j}${s}`, x + Math.sin(s * 1.6 + 0.5) * (r + 1.9), p.y, z + Math.cos(s * 1.6 + 0.5) * (r + 1.9), 0.5);
  }
}

/** Emerald Cay: a gilded casino with a dome, colonnade and fountain court. */
export function buildCasino(k: Kits, p: Plot): void {
  const rnd = seeded(p.id), h = Math.max(8, p.height * 0.62), b = blockOf(p, p.y + h), gold = 0xe0ad3e, cream = 0xfbf3df, green = 0x1f7a55, f = face(b, p.front), floors = Math.max(1, Math.round((h - 5) / 3.4));
  for (let side = 0; side < 4; side++) {
    const { at, width } = face(b, side), n = Math.max(3, Math.round(width / 3.4)), fh = (h - 5) / floors;
    storey(k, at, width, p.y, p.y + 5, p.y + 0.4, p.y + 4.2, row(width, n, 0.6, 'arch'), cream, green, rnd);
    for (let l = 0; l < floors; l++) storey(k, at, width, p.y + 5 + l * fh, p.y + 5 + (l + 1) * fh, p.y + 5 + l * fh + 0.7, p.y + 5 + (l + 1) * fh - 0.6, row(width, n, 0.85, l === floors - 1 ? 'arch' : 'window'), cream, gold, rnd);
    for (let i = 0; i <= n; i++) slab(k.solid, at, -width / 2 + (i * width) / n - 0.22, -width / 2 + (i * width) / n + 0.22, p.y, b.y1, 0, 0.32, 0xfffaf0);
    for (const y of [p.y + 4.8, b.y1 - 0.2]) { slab(k.solid, at, -width / 2 - 0.75, width / 2 + 0.75, y, y + 0.45, -0.2, 0.75, gold); slab(k.glow, at, -width / 2 - 0.7, width / 2 + 0.7, y - 0.08, y, 0.3, 0.7, 0xffdf9a); }
  }
  k.solid.box(b.x0, b.y1, b.z0, b.x1, b.y1 + 0.1, b.z1, 0xe6dcc4);
  const r = Math.min(p.width, p.depth) * 0.3; k.solid.round(p.x, b.y1, p.z, r * 1.05, r * 1.05, 2.4, cream, 28); k.glow.round(p.x, b.y1 + 2.4, p.z, r * 1.08, r * 1.08, 0.18, 0xffdf9a, 28);
  k.solid.add(new THREE.SphereGeometry(r, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2), green, new THREE.Matrix4().makeTranslation(p.x, b.y1 + 2.5, p.z)); k.solid.round(p.x, b.y1 + 2.4 + r, p.z, 0.8, 0.7, 1.6, gold, 14); k.solid.round(p.x, b.y1 + 4 + r, p.z, 0.4, 0.02, 3.4, gold, 10);
  for (const c of [[b.x0, b.z0], [b.x1, b.z0], [b.x0, b.z1], [b.x1, b.z1]]) { k.solid.round(c[0], p.y, c[1], 1.7, 1.7, h + 2.2, cream, 16); k.solid.round(c[0], p.y + h + 2.2, c[1], 2, 0.05, 3.2, green, 16); }
  neonText(k.glow, f.at, 'EMERALD', 0, b.y1 + 0.8, 1.8, 0.5, 0x58ffb0);
}

/** The old harbour lodge: three floors of painted boards, a long porch, and a lantern room on the roof. */
function buildLodge(k: Kits, p: Plot, rnd: () => number): void {
  const wall = 0xb9cdc8, white = 0xf8f3e6, roof = [0x9c4a3a, 0x8f4234, 0xa8543f], floors = 3, fh = 3.5, b = blockOf(p, p.y + floors * fh), f = face(b, p.front);
  for (let side = 0; side < 4; side++) {
    const { at, width } = face(b, side), front = side === p.front;
    for (let l = 0; l < floors; l++) {
      const y = p.y + l * fh, holes = spread(width, 1.25, 1.7);
      storey(k, at, width, y, y + fh, y + (front && !l ? 0.1 : 0.95), y + 2.65, front && !l ? holes.map((o, i) => (i === holes.length >> 1 ? { ...o, kind: 'door' as const } : o)) : holes, wall, white, rnd);
      for (let v = 0.35; v < fh; v += 0.35) for (const [u0, u1] of [[-width / 2, holes[0].u0 - 0.2], [holes[holes.length - 1].u1 + 0.2, width / 2]]) slab(k.solid, at, u0, u1, y + v - 0.035, y + v, 0, 0.035, 0xa6bdb8);
      for (const o of holes) for (const [u0, u1] of [[o.u0 - 0.5, o.u0 - 0.12], [o.u1 + 0.12, o.u1 + 0.5]]) if (l || !front) slab(k.solid, at, u0, u1, y + 0.9, y + 2.7, 0, 0.07, 0xc7402f);
      slab(k.solid, at, -width / 2 - 0.12, width / 2 + 0.12, y + fh - 0.2, y + fh, 0, 0.12, white);
    }
    for (const s of [-1, 1]) slab(k.solid, at, s * (width / 2 - 0.12) - 0.16, s * (width / 2 - 0.12) + 0.16, p.y, b.y1, 0, 0.1, white);
  }
  // Porch and the balcony on top of it.
  const w = f.width / 2, deck = p.y + 0.16, out = 1.7, posts = Math.max(3, Math.round(f.width / 3.2));
  slab(k.solid, f.at, -w, w, p.y - 0.4, deck, 0, out, 0xa58f70); slab(k.solid, f.at, -w - 0.15, w + 0.15, p.y + fh - 0.22, p.y + fh, 0, out + 0.15, white);
  for (let i = 0; i <= posts; i++) { const u = -w + 0.12 + (i * (f.width - 0.24)) / posts; slab(k.solid, f.at, u - 0.08, u + 0.08, deck, p.y + fh + 1, out - 0.18, out - 0.02, white); }
  for (const v of [0.45, 0.95]) slab(k.solid, f.at, -w, w, p.y + fh + v, p.y + fh + v + 0.07, out - 0.14, out - 0.06, white);
  neonText(k.glow, f.at, 'HARBOR LODGE', 0, p.y + fh + 1.15, 0.85, out - 0.02, 0xffe0a0);
  hipRoof(k.solid, { ...b, x0: b.x0 - 0.8, x1: b.x1 + 0.8, z0: b.z0 - 0.8, z1: b.z1 + 0.8 }, 4.2, roof);
  const t = b.y1 + 3, r = 2.3;
  k.solid.round(p.x, t, p.z, r, r, 1.9, white, 8); k.glass.round(p.x, t + 1.9, p.z, r * 0.92, r * 0.92, 1.9, 0xbfe3e0, 8); k.glow.round(p.x, t + 2.1, p.z, r * 0.5, r * 0.5, 1.4, 0xfff2c0, 12);
  for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.2832; k.solid.round(p.x + Math.sin(a) * r * 0.95, t + 1.9, p.z + Math.cos(a) * r * 0.95, 0.1, 0.1, 1.9, white, 6); }
  k.solid.round(p.x, t + 3.8, p.z, r * 1.3, 0.1, 1.8, roof[0], 8); k.solid.rod([p.x, t + 5.5, p.z], [p.x, t + 7.2, p.z], 0.05, 0x2e3a40, 6); k.solid.box(p.x - 0.7, t + 6.7, p.z - 0.03, p.x + 0.7, t + 6.95, p.z + 0.03, 0x2e3a40);
}

/** Pelican Reef: weathered fishing shacks on piles, and the old harbour lodge. */
export function buildFishing(k: Kits, p: Plot): void {
  const rnd = seeded(p.id);
  if (p.height > 18) { buildLodge(k, p, rnd); return; }
  const n = Math.max(1, Math.round(p.width / 7)), m = Math.max(1, Math.round(p.depth / 8));
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
    const x = p.x - p.width / 2 + ((i + 0.5) * p.width) / n, z = p.z - p.depth / 2 + ((j + 0.5) * p.depth) / m, w = (p.width / n) * 0.36, d = (p.depth / m) * 0.34, y = p.y + 1.5, wall = from(rnd, [0x9fb3ac, 0xb7a58b, 0x7f98a6, 0xc77f5b]);
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) k.solid.round(x + u * w, p.y - 0.5, z + v * d, 0.16, 0.16, 2.1, 0x6b5844, 7);
    k.solid.box(x - w - 0.7, y - 0.15, z - d - 0.7, x + w + 0.7, y, z + d + 0.7, 0xa58f70);
    const b: Block = { x0: x - w, x1: x + w, z0: z - d, z1: z + d, y0: y, y1: y + 2.8 };
    for (let side = 0; side < 4; side++) { const { at, width } = face(b, side); storey(k, at, width, y, b.y1, y + 0.9, y + 2.1, spread(width, 0.9, 1.4), wall, 0xf4eddc, rnd); for (let u = -width / 2; u < width / 2; u += 0.4) slab(k.solid, at, u, u + 0.03, y, b.y1, 0, 0.03, 0x6b6a5e); }
    hipRoof(k.solid, { x0: b.x0 - 0.5, x1: b.x1 + 0.5, z0: b.z0 - 0.5, z1: b.z1 + 0.5, y0: 0, y1: b.y1 }, 1.5, [0x8b9a99, 0x7c8b8a, 0x99624a]);
    for (let s = 0; s < 3; s++) k.solid.round(x + w + 0.35, y, z - d + s * 0.7, 0.22, 0.22, 0.55, from(rnd, [0xe0572f, 0xf0c03e, 0x2f7fa0]), 10);
  }
}

/** Port Sol and the airfield: big metal sheds. The roof is arched, pitched, saw-toothed or flat, and each owner paints their own. */
export function buildShed(k: Kits, p: Plot): void {
  const rnd = seeded(p.id), f = face(blockOf(p, 0), p.front), D = p.front % 2 ? p.width : p.depth, hw = f.width / 2, shape = from(rnd, ['arch', 'gable', 'saw', 'flat'] as const);
  const wall = from(rnd, [0x8aa3ad, 0xb35c3b, 0xc9c5b8, 0x5d7d74, 0x3f6483, 0xd8b26a, 0x9c4a45]), foot = from(rnd, [0x55606a, 0x8b8577, 0x3c4a4f]), trim = from(rnd, [0xf0b429, 0xf2efe6, 0xe0672f, 0x2f8f8a]), leaf = from(rnd, [0xe9e6dc, 0xc9d3d6, 0x44555e, 0xd9553f]);
  const [roof, rib] = from(rnd, [[0xc7cfd0, 0xb8c1c2], [0xa9604a, 0x9c5642], [0x7f979e, 0x748b92], [0xe5dfd0, 0xd8d1c0]] as const), sky = Math.floor(rnd() * 7);
  const h = Math.max(4.5, p.height * (shape === 'flat' ? 0.85 : 0.55)), rise = shape === 'flat' ? 0.5 : Math.min(p.height * 0.45, f.width * (shape === 'saw' ? 0.12 : 0.22)), teeth = Math.max(2, Math.round(f.width / 7));
  const line: P2[] = shape === 'saw' ? Array.from({ length: teeth }, (_, i): P2[] => [[-hw + (i * f.width) / teeth, h], [-hw + ((i + 1) * f.width) / teeth - 0.05, h + rise]]).flat().concat([[hw, h]])
    : Array.from({ length: 17 }, (_, i): P2 => { const t = i / 16; return [-hw + t * f.width, h + rise * (shape === 'arch' ? Math.sin(t * Math.PI) : shape === 'gable' ? 1 - Math.abs(t * 2 - 1) : 1)]; });
  if (shape === 'flat') { line.unshift([-hw, h]); line.push([hw, h]); }
  for (const o of [0, -D]) for (let i = 0; i + 1 < line.length; i++) {
    const [a, b] = [line[i], line[i + 1]];
    if (b[0] - a[0] < 0.01) continue;
    const pts = [f.at(a[0], p.y, o), f.at(b[0], p.y, o), f.at(b[0], p.y + b[1], o), f.at(a[0], p.y + a[1], o)] as const;
    if (o === 0) k.solid.quad(...pts, wall); else k.solid.quad(pts[1], pts[0], pts[3], pts[2], wall);
  }
  const bays = Math.max(2, Math.round(D / 4));
  for (let i = 0; i + 1 < line.length; i++) for (let s = 0; s < bays; s++) {
    const [a, b] = [line[i], line[i + 1]], o0 = 0.5 - (s * (D + 1)) / bays, o1 = 0.5 - ((s + 1) * (D + 1)) / bays, up = shape === 'saw' && b[1] < a[1];
    // The upright faces of a saw-tooth roof are glazed.
    (up ? k.room : k.solid).quad(f.at(a[0], p.y + a[1] + 0.05, o0), f.at(b[0], p.y + b[1] + 0.05, o0), f.at(b[0], p.y + b[1] + 0.05, o1), f.at(a[0], p.y + a[1] + 0.05, o1), up ? 0x6f929c : shape !== 'saw' && (i + s + sky) % 7 === 3 ? 0x9fc3cc : i % 2 ? roof : rib);
  }
  const b = blockOf(p, p.y + h);
  for (let side = 0; side < 4; side++) {
    if (side === p.front) continue;
    const { at, width } = face(b, side), back = (side + 2) % 4 === p.front;
    if (!back) k.solid.quad(at(-width / 2, p.y, 0), at(width / 2, p.y, 0), at(width / 2, b.y1, 0), at(-width / 2, b.y1, 0), wall);
    for (let u = -width / 2; u < width / 2 - 0.2; u += 0.65) slab(k.solid, at, u, u + 0.28, p.y + 1, b.y1, 0, 0.08, wall);
    slab(k.solid, at, -width / 2, width / 2, p.y, p.y + 1, 0, 0.12, foot);
    // A strip of high windows down each long side.
    if (!back) for (const o of row(width, Math.max(2, Math.round(width / 3.2)), 0.7)) slab(k.room, at, o.u0, o.u1, b.y1 - 1.5, b.y1 - 0.7, 0, 0.1, 0x5d7d88);
  }
  const doors = Math.max(1, Math.round(f.width / from(rnd, [7, 9, 12]))), top = Math.min(h - 0.6, from(rnd, [4.2, 5.4, 9])), leaves = from(rnd, [4, 6, 2]);
  row(f.width, doors, 1).forEach((o, d) => {
    slab(k.solid, f.at, o.u0 - 0.2, o.u1 + 0.2, p.y, p.y + top + 0.3, 0, 0.14, trim);
    const open = doors > 1 && d === sky % doors;
    if (open) { slab(k.solid, f.at, o.u0, o.u1, p.y, p.y + top * 0.72, 0.14, 0.16, 0x2b3439); slab(k.solid, f.at, o.u0, o.u1, p.y + top * 0.72, p.y + top, 0.14, 0.22, leaf); }
    else for (let q = 0; q < leaves; q++) slab(k.solid, f.at, o.u0 + ((o.u1 - o.u0) * q) / leaves + 0.04, o.u0 + ((o.u1 - o.u0) * (q + 1)) / leaves - 0.04, p.y, p.y + top, 0.14, 0.2, leaf);
    // A painted plate beside each door.
    slab(k.solid, f.at, o.u0 - 0.8, o.u0 - 0.35, p.y + 2.2, p.y + 2.8, 0, 0.05, trim);
  });
  if (shape === 'flat') for (let i = 0, n = Math.max(1, Math.round(f.width / 10)); i < n; i++) { const c = f.at(-hw + ((i + 0.5) * f.width) / n, p.y + h + rise, -D * (0.3 + rnd() * 0.4)); k.solid.box(c[0] - 1, c[1], c[2] - 0.8, c[0] + 1, c[1] + 1.1, c[2] + 0.8, 0xb9c0bf); k.solid.round(c[0], c[1] + 1.1, c[2], 0.55, 0.55, 0.2, 0x6d777a, 14); }
}

/** Biscayne Civic: pale stone halls behind deep colonnades. */
export function buildCivic(k: Kits, p: Plot): void {
  const rnd = seeded(p.id), h = Math.max(8, p.height), b = blockOf(p, p.y + h), stone = 0xeae4d6, f = face(b, p.front), floors = Math.max(2, Math.round(h / 3.8));
  for (let side = 0; side < 4; side++) { const { at, width } = face(b, side), n = Math.max(3, Math.round(width / 2.6)); for (let l = 0; l < floors; l++) storey(k, at, width, p.y + (l * h) / floors, p.y + ((l + 1) * h) / floors, p.y + (l * h) / floors + 0.5, p.y + ((l + 1) * h) / floors - 0.5, row(width, n, 0.62, 'window'), stone, 0x46606e, rnd); slab(k.solid, at, -width / 2 - 0.8, width / 2 + 0.8, b.y1 - 0.2, b.y1 + 0.9, -0.4, 0.8, 0xf6f1e5); }
  for (let i = 0; i <= 6; i++) { const q = f.at(-f.width / 2 + 0.6 + (i / 6) * (f.width - 1.2), p.y + 0.6, 2.4); k.solid.round(q[0], q[1], q[2], 0.5, 0.42, 6.2, 0xfaf6ec, 16); }
  slab(k.solid, f.at, -f.width / 2, f.width / 2, p.y + 6.8, p.y + 7.8, 0, 3.1, 0xf6f1e5); for (let s = 0; s < 4; s++) slab(k.solid, f.at, -f.width / 2 - 0.3 * s, f.width / 2 + 0.3 * s, p.y - 0.1, p.y + 0.6 - s * 0.15, 0, 3 + s * 0.4, 0xd9d2c3);
  k.solid.poly([f.at(-f.width / 2, p.y + 7.8, 3.1), f.at(f.width / 2, p.y + 7.8, 3.1), f.at(0, p.y + 10.2, 3.1)], stone); buildCafeTable(k, ...f.at(f.width / 2 + 1.5, p.y, 4), 0x46606e, 0xffffff, 0);
}
