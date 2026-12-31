import { type At, type Block, type Opening, type Plot, blockOf, face, hipRoof, slab, spread, storey } from './facade';
import { buildCafeTable, buildShrub } from './garden';
import { neonText } from './lettering';
import { type Kits, type P2, type P3, seeded } from './meshKit';

const pickFrom = <T,>(rnd: () => number, a: readonly T[]): T => a[Math.floor(rnd() * a.length)];

/** Coral Heights: cream and ochre houses round arcades, with tiled roofs and a bell tower. */
export function buildSpanish(k: Kits, p: Plot): void {
  const rnd = seeded(p.id), wall = pickFrom(rnd, [0xf5e6c8, 0xf0cf9a, 0xe9b98a, 0xf8efdd, 0xe6a27c]), trim = pickFrom(rnd, [0xfbf4e6, 0xd9b98c]), wood = 0x6b4226;
  const tiles = pickFrom(rnd, [[0xc4623a, 0xb5552f, 0xd2734a, 0xa94c2b], [0xb8693f, 0xa65a34, 0xc97b50], [0xd0704a, 0xc2613c, 0xb4532f]]), dado = pickFrom(rnd, [0x2f6f9f, 0x2f8a78, 0xb5432e]);
  const floors = Math.max(1, Math.min(4, Math.round((p.height - 3) / 3.6))), g = 4.2, fh = 3.5;
  const wing = floors > 1 && p.width > 14 && rnd() < 0.7, low = Math.max(1, floors - 1), split = 0.42 + rnd() * 0.18;
  const whole = blockOf(p, 0), along = p.front % 2 === 0;
  const cut = (a: number, b: number, h: number): Block => (along ? { ...whole, x0: whole.x0 + p.width * a, x1: whole.x0 + p.width * b, y1: p.y + g + (h - 1) * fh } : { ...whole, z0: whole.z0 + p.depth * a, z1: whole.z0 + p.depth * b, y1: p.y + g + (h - 1) * fh });
  const parts = wing ? (rnd() < 0.5 ? [cut(0, split, floors), cut(split, 1, low)] : [cut(0, split, low), cut(split, 1, floors)]) : [cut(0, 1, floors)];
  for (const b of parts) {
    const levels = Math.round((b.y1 - p.y - g) / fh);
    for (let side = 0; side < 4; side++) {
      const { at, width } = face(b, side), front = side === p.front;
      const n = Math.max(1, Math.round(width / (front ? 3.3 : 4.6))), w = width / n, r = front ? Math.min(1.25, w * 0.38) : 0.7;
      storey(k, at, width, p.y, p.y + g, p.y + (front ? 0.12 : 1.1), p.y + 3.35, Array.from({ length: n }, (_, i) => ({ u0: -width / 2 + (i + 0.5) * w - r, u1: -width / 2 + (i + 0.5) * w + r, kind: 'arch' as const })), wall, trim, rnd);
      if (front) for (let i = 0; i <= n; i++) { const u = Math.max(-width / 2 + 0.2, Math.min(width / 2 - 0.2, -width / 2 + i * w)); slab(k.solid, at, u - 0.2, u + 0.2, p.y, p.y + 0.95, 0, 0.09, dado); slab(k.solid, at, u - 0.24, u + 0.24, p.y + 0.95, p.y + 1.05, 0, 0.13, trim); }
      for (let f = 0; f < levels; f++) {
        const y = p.y + g + f * fh, open: Opening[] = spread(width, 1.15, 1.7).map((o) => ({ ...o, kind: f === levels - 1 && front ? 'arch' : 'window' }));
        storey(k, at, width, y, y + fh, y + 0.75, y + 2.6, open, wall, wood, rnd);
        for (const o of open) {
          if (rnd() < 0.6) for (const [a, c] of [[o.u0 - 0.55, o.u0 - 0.03], [o.u1 + 0.03, o.u1 + 0.55]]) slab(k.solid, at, a, c, y + 0.75, y + 2.6, 0, 0.06, dado);
          if (front && rnd() < 0.45) { slab(k.solid, at, o.u0 - 0.35, o.u1 + 0.35, y + 0.35, y + 0.5, 0, 0.8, wood); for (let u = o.u0 - 0.32; u <= o.u1 + 0.33; u += 0.16) slab(k.solid, at, u - 0.015, u + 0.015, y + 0.5, y + 1.25, 0.74, 0.78, 0x2b2623); slab(k.solid, at, o.u0 - 0.35, o.u1 + 0.35, y + 1.22, y + 1.28, 0.72, 0.8, 0x2b2623); }
        }
      }
      slab(k.solid, at, -width / 2, width / 2, b.y1 - 0.35, b.y1 - 0.1, 0, 0.18, trim);
      for (let u = -width / 2 + 0.3; u < width / 2; u += 0.7) slab(k.solid, at, u - 0.07, u + 0.07, b.y1 - 0.12, b.y1 + 0.04, 0, 0.6, wood);
    }
    hipRoof(k.solid, { x0: b.x0 - 0.65, x1: b.x1 + 0.65, z0: b.z0 - 0.65, z1: b.z1 + 0.65, y0: 0, y1: b.y1 }, Math.min(b.x1 - b.x0, b.z1 - b.z0) * 0.2, tiles);
  }
  if (rnd() < 0.55 && floors > 1) {
    const { at, width } = face(whole, p.front), c = at((rnd() < 0.5 ? -1 : 1) * (width / 2 - 2), 0, -2.2), top = p.y + g + floors * fh + 2.6, t: Block = { x0: c[0] - 1.9, x1: c[0] + 1.9, z0: c[2] - 1.9, z1: c[2] + 1.9, y0: p.y, y1: top };
    for (let side = 0; side < 4; side++) { const f = face(t, side); storey(k, f.at, f.width, p.y + 4, top, top - 2.9, top - 0.7, [{ u0: -0.75, u1: 0.75, kind: 'arch' }], wall, trim, rnd); slab(k.solid, f.at, -2.05, 2.05, top - 0.3, top, -0.2, 0.15, trim); }
    hipRoof(k.solid, { x0: t.x0 - 0.4, x1: t.x1 + 0.4, z0: t.z0 - 0.4, z1: t.z1 + 0.4, y0: 0, y1: top }, 1.5, tiles);
  }
  const { at, width } = face(whole, p.front);
  for (let u = -width / 2 + 1; u < width / 2; u += 2.1 + rnd() * 1.6) { const q = at(u, p.y, 1.0 + rnd() * 0.6); k.solid.round(q[0], q[1], q[2], 0.24, 0.36, 0.5, 0xb9603a, 12); buildShrub(k, `${p.id}${u}`, q[0], q[1] + 0.42, q[2], 0.42); }
}

/** Cuts a flat convex shape to the wall rectangle. */
function clip(pts: P2[], w: number, h: number): P2[] {
  const cut = (poly: P2[], inside: (p: P2) => number): P2[] => poly.flatMap((a, i) => { const b = poly[(i + 1) % poly.length], da = inside(a), db = inside(b), t = da / (da - db); return [...(da >= 0 ? [a] : []), ...(da * db < 0 ? [[a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] as P2] : [])]; });
  return cut(cut(cut(cut(pts, (p) => p[0] + w / 2), (p) => w / 2 - p[0]), (p) => p[1]), (p) => h - p[1]);
}

/** A wall-sized painting. Every one gets its own subject, colours and layout. */
function mural(k: Kits, at: At, w: number, y: number, h: number, rnd: () => number): void {
  const colors = pickFrom(rnd, [[0xff5a5f, 0xffc145, 0x2ec4b6, 0x23395b, 0xfff3e0], [0xf72585, 0x7209b7, 0x4cc9f0, 0xfff1d0, 0xffb703], [0x06d6a0, 0xef476f, 0xffd166, 0x118ab2, 0x073b4c], [0xff7b00, 0xffd500, 0x005f73, 0x94d2bd, 0x9b2226]]);
  let layer = 0;
  const paint = (pts: P2[], c: number) => { const q = clip(pts, w, h); layer++; if (q.length > 2) k.solid.poly(q.map(([u, v]) => at(u, y + v, 0.02 + layer * 0.0012)), c); };
  const disc = (u: number, v: number, r: number, c: number) => paint(Array.from({ length: 28 }, (_, i) => [u + r * Math.cos((i / 28) * 6.2832), v + r * Math.sin((i / 28) * 6.2832)] as const), c);
  paint([[-w / 2, 0], [w / 2, 0], [w / 2, h], [-w / 2, h]], colors[3]);
  const kind = Math.floor(rnd() * 5), cu = (rnd() - 0.5) * w * 0.6;
  if (kind === 0) { const n = 22, v = rnd() * h * 0.4; for (let i = 0; i < n; i++) { const a = (i / n) * 6.2832, b = ((i + 1) / n) * 6.2832, R = w + h; paint([[cu, v], [cu + R * Math.cos(a), v + R * Math.sin(a)], [cu + R * Math.cos(b), v + R * Math.sin(b)]], colors[i % 3]); } disc(cu, v, h * 0.3, colors[4]); disc(cu, v, h * 0.2, colors[0]); }
  else if (kind === 1) for (let s = 0; s < 3 + w / 7; s++) { const u = (rnd() - 0.5) * w, v = rnd() * h, r = h * (0.35 + rnd() * 0.4); for (let i = 0; i < 5; i++) disc(u, v, r * (1 - i * 0.19), colors[(i + s) % 5]); }
  else if (kind === 2) for (let s = 0; s < 2 + w / 5; s++) { const u = -w / 2 + rnd() * w, v = h * (0.2 + rnd() * 0.6), r = h * (0.3 + rnd() * 0.22), n = 7 + Math.floor(rnd() * 4), c = colors[s % 3]; for (let i = 0; i < n; i++) { const a = (i / n) * 6.2832, x = Math.cos(a), z = Math.sin(a); paint(Array.from({ length: 12 }, (_, j) => { const b = (j / 12) * 6.2832, l = r * 0.52 * (1 + Math.cos(b)), t = r * 0.21 * Math.sin(b); return [u + x * l - z * t, v + z * l + x * t] as const; }), i % 2 ? c : colors[4]); } disc(u, v, r * 0.2, colors[1]); }
  else if (kind === 3) for (let i = 0; i < 7; i++) { const b0 = h * (1 - i / 7), f = 1.5 + rnd(), ph = rnd() * 6, m = 26; for (let j = 0; j < m; j++) { const u0 = -w / 2 + (j / m) * w, u1 = u0 + w / m, e = (u: number) => b0 + Math.sin((u / w) * 6.28 * f + ph) * h * 0.09; paint([[u0, 0], [u1, 0], [u1, e(u1)], [u0, e(u0)]], colors[i % 5]); } }
  else { const s = h / (2 + Math.floor(rnd() * 2)); for (let u = -w / 2; u < w / 2; u += s) for (let v = 0; v < h; v += s) { const c = pickFrom(rnd, colors), d = pickFrom(rnd, colors); paint([[u, v], [u + s, v], [u + s, v + s]], c); paint([[u, v], [u + s, v + s], [u, v + s]], d); if (rnd() < 0.35) disc(u + s / 2, v + s / 2, s * 0.3, pickFrom(rnd, colors)); } }
}

/** Wynwood: brick and concrete warehouses, sawtooth roofs, roller doors and huge murals. */
export function buildWarehouse(k: Kits, p: Plot): void {
  const rnd = seeded(p.id), wall = pickFrom(rnd, [0x9c4f3a, 0xb0634a, 0xb9b2a4, 0x7c4336, 0xd8d0c0]), steel = 0x2f3439, h = Math.max(5.5, Math.min(15, p.height)), b = blockOf(p, p.y + h), storeys = h > 9 ? 2 : 1;
  for (let side = 0; side < 4; side++) {
    const { at, width } = face(b, side), painted = side !== p.front && rnd() < 0.8, sh = h / storeys;
    if (painted) { k.solid.quad(at(-width / 2, p.y, 0), at(width / 2, p.y, 0), at(width / 2, b.y1, 0), at(-width / 2, b.y1, 0), wall); mural(k, at, width - 0.8, p.y + 0.3, h - 0.9, rnd); }
    else for (let s = 0; s < storeys; s++) {
      const y = p.y + s * sh, n = Math.max(2, Math.round(width / 5)), w = width / n;
      const open: Opening[] = Array.from({ length: n }, (_, i) => ({ u0: -width / 2 + i * w + 0.75, u1: -width / 2 + (i + 1) * w - 0.75, kind: 'shop' as const }));
      storey(k, at, width, y, y + sh, y + (s ? 1 : 0.1), y + sh - 1, open, wall, steel, rnd);
      for (const [i, o] of open.entries()) if (!s && (i + p.front) % 2) { for (let v = 0.1; v < sh - 1.1; v += 0.26) slab(k.solid, at, o.u0, o.u1, y + v, y + v + 0.22, -0.4, -0.22 + 0.03, i % 3 ? 0xc9cdca : 0xe85d3a); } else for (let v = 0.9; v < sh - 1.2; v += 0.75) slab(k.solid, at, o.u0, o.u1, y + v, y + v + 0.05, -0.5, -0.42, steel);
    }
    if (!painted) for (let u = -width / 2; u <= width / 2 + 0.1; u += width / Math.max(2, Math.round(width / 5))) slab(k.solid, at, Math.max(-width / 2, u - 0.3), Math.min(width / 2, u + 0.3), p.y, b.y1, 0, 0.16, wall);
    slab(k.solid, at, -width / 2 - 0.12, width / 2 + 0.12, b.y1 - 0.2, b.y1 + 0.3, -0.3, 0.12, steel);
  }
  k.solid.box(b.x0, b.y1 - 0.2, b.z0, b.x1, b.y1, b.z1, 0x8f8b84);
  if (rnd() < 0.7) { const n = Math.max(2, Math.round((b.z1 - b.z0) / 5)), d = (b.z1 - b.z0 - 1) / n; for (let i = 0; i < n; i++) { const z = b.z0 + 0.5 + i * d, y = b.y1, x0 = b.x0 + 0.6, x1 = b.x1 - 0.6; k.solid.quad([x0, y, z + d], [x1, y, z + d], [x1, y + 2.2, z], [x0, y + 2.2, z], 0xb7bcbc); k.glass.quad([x1, y, z], [x0, y, z], [x0, y + 2.2, z], [x1, y + 2.2, z], 0x7fa3ad); k.solid.poly([[x1, y, z + d], [x1, y, z], [x1, y + 2.2, z]], wall); k.solid.poly([[x0, y, z], [x0, y, z + d], [x0, y + 2.2, z]], wall); } }
  else { const x = p.x + (rnd() - 0.5) * p.width * 0.4, z = p.z + (rnd() - 0.5) * p.depth * 0.4; for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) k.solid.box(x + u - 0.08, b.y1, z + v - 0.08, x + u + 0.08, b.y1 + 2.6, z + v + 0.08, steel); k.solid.round(x, b.y1 + 2.6, z, 1.7, 1.7, 2.6, 0x8a5a3c, 18); k.solid.round(x, b.y1 + 5.2, z, 1.85, 0.1, 1.1, steel, 18); }
}

/** Coconut Grove: timber cottages on stilts with porches, shutters and metal roofs. */
export function buildCottages(k: Kits, p: Plot): void {
  const rnd = seeded(p.id), nx = Math.max(1, Math.round(p.width / 15)), nz = Math.max(1, Math.round(p.depth / 17)), cw = p.width / nx, cd = p.depth / nz;
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const w = Math.min(11, cw - 2) * (0.82 + rnd() * 0.18), d = Math.min(12, cd - 3) * (0.8 + rnd() * 0.2), x = p.x - p.width / 2 + (i + 0.5) * cw, z = p.z - p.depth / 2 + (j + 0.5) * cd;
    const levels = p.height > 9 && rnd() < 0.55 ? 2 : 1, y = p.y + 0.8, fh = 3.1, b: Block = { x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2, y0: y, y1: y + levels * fh };
    const wall = pickFrom(rnd, [0xf4d35e, 0x8ecae6, 0xf7a399, 0xcde7be, 0xfaf3dd, 0xb8b8ff, 0x7fc8a9]), shut = pickFrom(rnd, [0x1d6a72, 0xe4572e, 0x3a5a40, 0x274c77]), roof = pickFrom(rnd, [0xb7c4c2, 0x9c3d2e, 0x5f7f78, 0xd9dcd6]), white = 0xfffdf6;
    k.solid.box(b.x0, p.y - 0.2, b.z0, b.x1, y, b.z1, 0x8b7355);
    for (let side = 0; side < 4; side++) {
      const { at, width } = face(b, side), front = side === p.front;
      for (let f = 0; f < levels; f++) {
        const y0 = y + f * fh, open = spread(width, 1.05, 1.6);
        storey(k, at, width, y0, y0 + fh, y0 + (front && !f ? 0.05 : 0.8), y0 + 2.35, open, wall, white, rnd);
        for (let v = 0.3; v < fh; v += 0.3) { if (v > 0.75 && v < 2.4) continue; slab(k.solid, at, -width / 2, width / 2, y0 + v, y0 + v + 0.03, 0, 0.025, white); }
        for (const o of open) for (const [a, c] of [[o.u0 - 0.42, o.u0 - 0.04], [o.u1 + 0.04, o.u1 + 0.42]]) slab(k.solid, at, a, c, y0 + 0.75, y0 + 2.4, 0, 0.05, shut);
      }
      for (const e of [-1, 1]) slab(k.solid, at, e * width / 2 - 0.09, e * width / 2 + 0.09, y, b.y1, 0, 0.05, white);
      if (!front) continue;
      const deep = 2.3;
      slab(k.solid, at, -width / 2, width / 2, y - 0.2, y, 0, deep, 0xb08a5c);
      for (let s = 0; s < 4; s++) slab(k.solid, at, -0.9, 0.9, p.y - 0.1, p.y + 0.2 * (4 - s) - 0.1, deep, deep + 0.3 * (s + 1), 0xc9a57a);
      for (let q = 0; q <= 4; q++) { const u = -width / 2 + 0.12 + (q / 4) * (width - 0.24); slab(k.solid, at, u - 0.07, u + 0.07, y, y + 2.6, deep - 0.2, deep - 0.06, white); if (q < 4 && q !== 1 && q !== 2) { slab(k.solid, at, u, u + (width - 0.24) / 4, y + 0.85, y + 0.93, deep - 0.18, deep - 0.08, white); for (let r = u + 0.2; r < u + (width - 0.24) / 4; r += 0.22) slab(k.solid, at, r - 0.02, r + 0.02, y, y + 0.85, deep - 0.15, deep - 0.11, white); } }
      k.solid.hexa([at(-width / 2 - 0.3, y + 2.55, deep + 0.35), at(width / 2 + 0.3, y + 2.55, deep + 0.35), at(width / 2 + 0.3, y + 2.95, 0), at(-width / 2 - 0.3, y + 2.95, 0)], [at(-width / 2 - 0.3, y + 2.65, deep + 0.35), at(width / 2 + 0.3, y + 2.65, deep + 0.35), at(width / 2 + 0.3, y + 3.07, 0), at(-width / 2 - 0.3, y + 3.07, 0)], roof);
    }
    const f = face(b, p.front), rise = f.width * 0.36, over = 0.55, L = (p.front % 2 ? w : d) + over * 2, seams = Math.round(L / 0.55);
    for (const e of [-1, 1]) for (let s = 0; s < seams; s++) {
      const o0 = over - (s * L) / seams, o1 = over - ((s + 1) * L) / seams, lo = e * (f.width / 2 + over), drop = b.y1 - rise * (over / (f.width / 2)), c = s % 2 ? roof : roof - 0x080808;
      const q: P3[] = [f.at(lo, drop, o0), f.at(lo, drop, o1), f.at(0, b.y1 + rise, o1), f.at(0, b.y1 + rise, o0)];
      if (e > 0) k.solid.quad(q[0], q[1], q[2], q[3], c); else k.solid.quad(q[1], q[0], q[3], q[2], c);
      if (e > 0) k.solid.quad(q[3], q[2], q[1], q[0], 0xe9e2d0); else k.solid.quad(q[0], q[1], q[2], q[3], 0xe9e2d0);
    }
    for (const g of [f, face(b, (p.front + 2) % 4)]) k.solid.poly([g.at(-g.width / 2, b.y1, 0), g.at(g.width / 2, b.y1, 0), g.at(0, b.y1 + rise, 0)], wall);
    k.solid.poly([f.at(-0.45, b.y1 + rise * 0.3, 0.03), f.at(0.45, b.y1 + rise * 0.3, 0.03), f.at(0.45, b.y1 + rise * 0.55, 0.03), f.at(0, b.y1 + rise * 0.68, 0.03), f.at(-0.45, b.y1 + rise * 0.55, 0.03)], shut);
    for (let s = 0; s < 6; s++) { const e = s % 2 ? 1 : -1, q = f.at(e * (1.6 + rnd() * (f.width / 2 - 1.6)), p.y, 3 + rnd() * 0.9); buildShrub(k, `${p.id}${i}${j}${s}`, q[0], q[1], q[2], 0.5 + rnd() * 0.3); }
  }
}

/** Neon Strip: a low roadside club under a swooping roof with a giant sign. */
export function buildClub(k: Kits, p: Plot): void {
  const rnd = seeded(p.id), h = Math.max(5, Math.min(11, p.height)), b = blockOf(p, p.y + h * 0.72), wall = pickFrom(rnd, [0x2b1b3d, 0x14323f, 0x3d1a2b, 0x202436]), hot = pickFrom(rnd, [0xff2e93, 0x20e3ff, 0xffa51f, 0xb14dff]), cool = pickFrom(rnd, [0x3dffc5, 0xfff04a, 0xff5c5c, 0x4d8bff]), f = face(b, p.front);
  for (let side = 0; side < 4; side++) {
    const { at, width } = face(b, side), front = side === p.front;
    storey(k, at, width, p.y, b.y1, p.y + 0.3, p.y + 3.2, front ? spread(width, 2.6, 0.7) : [], wall, 0xd9d2e0, rnd);
    for (let i = 0; i < 3; i++) slab(k.glow, at, -width / 2, width / 2, b.y1 - 0.5 - i * 0.45, b.y1 - 0.42 - i * 0.45, 0, 0.07, i % 2 ? cool : hot);
    if (front) for (let u = -width / 2 + 0.4; u < width / 2; u += 1.2) slab(k.solid, at, u - 0.05, u + 0.05, p.y, p.y + 0.3, 0, 0.1, cool);
  }
  for (let u = -f.width / 2 + 2; u < f.width / 2; u += 4) { const q = f.at(u, p.y + 0.04, 3); k.pool.halo(q[0], q[1], q[2], 5.5, hot); }
  const W = f.width / 2 + 1, D = (p.front % 2 ? p.width : p.depth), tilt = h * 0.42, flip = rnd() < 0.5 ? 1 : -1, y = (u: number) => b.y1 + 0.1 + tilt * Math.max(0, (u * flip) / W * 0.6 + 0.4);
  k.solid.hexa([f.at(-W, y(-W), 3), f.at(W, y(W), 3), f.at(W, y(W), -D), f.at(-W, y(-W), -D)], [f.at(-W, y(-W) + 0.45, 3), f.at(W, y(W) + 0.45, 3), f.at(W, y(W) + 0.45, -D), f.at(-W, y(-W) + 0.45, -D)], 0xf4efe6, 0xcfc8d6);
  k.glow.quad(f.at(-W, y(-W) + 0.15, 3.02), f.at(W, y(W) + 0.15, 3.02), f.at(W, y(W) + 0.32, 3.02), f.at(-W, y(-W) + 0.32, 3.02), hot);
  for (const s of [0, 2, 1, 3]) { const g = face(b, s); if (s === p.front) k.solid.quad(g.at(-g.width / 2, b.y1, -0.1), g.at(g.width / 2, b.y1, -0.1), g.at(g.width / 2, y(g.width / 2), -0.1), g.at(-g.width / 2, y(-g.width / 2), -0.1), wall); }
  const c = -flip * (f.width / 2 - 2), top = p.y + h * 1.25 + 7, name = p.name, size = Math.min(1.7, (top - p.y - 5) / (name.length * 1.32));
  slab(k.solid, f.at, c - 1.3, c + 1.3, p.y, top, 1.2, 1.9, wall); neonText(k.glow, f.at, name, c, p.y + 4.2, size, 2.05, hot, true);
  for (let v = p.y + 0.6; v < top; v += 0.55) for (const e of [-1.2, 1.2]) slab(k.glow, f.at, c + e - 0.09, c + e + 0.09, v, v + 0.18, 1.9, 2.02, 0xffe9a8);
  for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.2832, r = i % 2 ? 1.1 : 2.1, w = 0.09, u = Math.cos(a), v = Math.sin(a), y0 = top + 1.6; k.glow.quad(f.at(c - v * w, y0 + u * w - 0, 1.6), f.at(c + v * w, y0 - u * w, 1.6), f.at(c + u * r, y0 + v * r, 1.6), f.at(c + u * r, y0 + v * r, 1.6), i % 2 ? cool : 0xfff2c4); k.glow.quad(f.at(c + v * w, y0 - u * w, 1.5), f.at(c - v * w, y0 + u * w, 1.5), f.at(c + u * r, y0 + v * r, 1.5), f.at(c + u * r, y0 + v * r, 1.5), i % 2 ? cool : 0xfff2c4); }
  if (rnd() < 0.5) for (let i = 0; i < 3; i++) { const q = f.at(flip * (2 + i * 2.6), p.y, 4.4); buildCafeTable(k, q[0], q[1], q[2], hot, 0xffffff, 0); }
}
