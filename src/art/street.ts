import { type Kits, seeded } from './meshKit';
import type { Neighborhood } from './neighborhoods';

export const KERB = 0.22;
const WHITE = 0xf3efe4, YELLOW = 0xf0b93a;

export interface Rect { x0: number; x1: number; z0: number; z1: number }

/** A raised city block: kerb, coloured paving around the edge and lawn inside. */
export function buildBlock(k: Kits, r: Rect, walk: number, n: Neighborhood, lawns: readonly { minX: number; maxX: number; minZ: number; maxZ: number }[] = []): void {
  const rnd = seeded(`${r.x0},${r.z0}`);
  const kerb = (x0: number, x1: number, z0: number, z1: number) => k.solid.box(x0, -0.4, z0, x1, KERB + 0.004, z1, n.kerb);
  const lay = (x0: number, x1: number, z0: number, z1: number) => k.solid.quad([x0, KERB - 0.06, z1], [x1, KERB - 0.06, z1], [x1, KERB - 0.06, z0], [x0, KERB - 0.06, z0], n.kerb, n.kerb, 9);
  for (let a = 0; a < 0.999; a += 1 / 24) { const u = r.x0 + (r.x1 - r.x0) * a, v = r.z0 + (r.z1 - r.z0) * a, l = (r.x1 - r.x0) / 24, m = (r.z1 - r.z0) / 24; kerb(u, u + l, r.z0, r.z0 + 0.3); kerb(u, u + l, r.z1 - 0.3, r.z1); kerb(r.x0, r.x0 + 0.3, v, v + m); kerb(r.x1 - 0.3, r.x1, v, v + m); lay(u, u + l, r.z0, r.z0 + walk); lay(u, u + l, r.z1 - walk, r.z1); lay(r.x0, r.x0 + walk, v, v + m); lay(r.x1 - walk, r.x1, v, v + m); }
  // Hills need small pieces, or lawns laid over them would dip below the surface. Under a lawn the ground is green too.
  const heights = k.solid.drape ? [0, 0.25, 0.5, 0.75, 1].flatMap((u) => [0, 0.25, 0.5, 0.75, 1].map((v) => k.solid.drape!(r.x0 + (r.x1 - r.x0) * u, r.z0 + (r.z1 - r.z0) * v))) : [0], hilly = Math.max(...heights) - Math.min(...heights) > 0.05;
  const cells = hilly ? 40 : 12, cell = (r.x1 - r.x0 - walk * 2) / cells, deep = (r.z1 - r.z0 - walk * 2) / cells, floor = KERB - (hilly ? 0.06 : 0.03);
  for (let i = 0; i < cells; i++) for (let j = 0; j < cells; j++) { const x = r.x0 + walk + i * cell, z = r.z0 + walk + j * deep, green = hilly && lawns.some((l) => l.minX <= x && l.maxX >= x + cell && l.minZ <= z && l.maxZ >= z + deep), c = green ? n.lawn : n.ground; k.solid.quad([x, floor, z + deep], [x + cell, floor, z + deep], [x + cell, floor, z], [x, floor, z], c, c, 9); }
  const s = n.paving.size, g = 0.02 * s, { colors, pattern } = n.paving;
  let i = 0;
  for (let x = r.x0 + 0.3; x < r.x1 - 0.31; x += s, i++) for (let z = r.z0 + 0.3, j = 0; z < r.z1 - 0.31; z += s, j++) {
    const x1 = Math.min(x + s, r.x1 - 0.3), z1 = Math.min(z + s, r.z1 - 0.3);
    if (x > r.x0 + walk && x1 < r.x1 - walk && z > r.z0 + walk && z1 < r.z1 - walk) continue;
    const c = pattern === 'checker' ? colors[(i + j) % 2] : pattern === 'bands' ? colors[(i + j) % 6 === 0 ? colors.length - 1 : (i * 3 + j) % (colors.length - 1)] : pattern === 'dots' ? colors[rnd() < 0.9 ? 0 : 1 + Math.floor(rnd() * 3)] : colors[Math.floor(rnd() * colors.length)];
    k.solid.quad([x + g, KERB + 0.01, z1 - g], [x1 - g, KERB + 0.01, z1 - g], [x1 - g, KERB + 0.01, z + g], [x + g, KERB + 0.01, z + g], c, c, 0.9);
  }
}

/** Tarmac plus lane paint. `along` is the travel axis; `cuts` are crossing roads the paint stops for. */
export function buildRoad(k: Kits, r: Rect, along: 'x' | 'z', cuts: readonly (readonly [number, number])[], lift: number, tar: number): void {
  const flat = (x0: number, x1: number, z0: number, z1: number, y: number, c: number) => k.solid.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], c);
  const nx = Math.max(1, Math.round((r.x1 - r.x0) / 4)), nz = Math.max(1, Math.round((r.z1 - r.z0) / 4)), px = (r.x1 - r.x0) / nx, pz = (r.z1 - r.z0) / nz;
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) flat(r.x0 + i * px, r.x0 + (i + 1) * px, r.z0 + j * pz, r.z0 + (j + 1) * pz, lift, tar);
  const mid = along === 'z' ? (r.x0 + r.x1) / 2 : (r.z0 + r.z1) / 2, half = (along === 'z' ? r.x1 - r.x0 : r.z1 - r.z0) / 2;
  const a0 = along === 'z' ? r.z0 : r.x0, a1 = along === 'z' ? r.z1 : r.x1, y = lift + 0.012;
  const line = (o: number, w: number, s: number, e: number, c: number) => (along === 'z' ? flat(mid + o - w / 2, mid + o + w / 2, s, e, y, c) : flat(s, e, mid + o - w / 2, mid + o + w / 2, y, c));
  const clear = (s: number, e: number) => cuts.every(([p, q]) => e < p - 5.6 || s > q + 5.6);
  for (let s = a0; s < a1; s += 1) {
    if (!clear(s, s + 1)) continue;
    line(-0.14, 0.11, s, s + 1, YELLOW); line(0.14, 0.11, s, s + 1, YELLOW);
    line(-half + 2.5, 0.1, s, s + 1, WHITE); line(half - 2.5, 0.1, s, s + 1, WHITE);
  }
  for (const [p, q] of cuts) for (const s of [p - 4.2, q + 1.2]) if (s > a0 - 0.1 && s < a1 - 2.9) for (let o = -half + 0.7; o < half - 0.4; o += 1.15) line(o + 0.25, 0.6, s, s + 3, WHITE);
}

export function buildLamp(k: Kits, x: number, y: number, z: number, dx: number, dz: number, { style, color }: Neighborhood['lamp']): void {
  const l = Math.hypot(dx, dz) || 1, ux = dx / l, uz = dz / l, reach = style === 'mast' ? 2 : style === 'globe' ? 0 : 1.4;
  k.pool.halo(x + ux * reach, y + 0.03, z + uz * reach, style === 'mast' ? 13 : style === 'string' ? 7 : 9, style === 'mast' ? 0xffdcb4 : 0xffc27a);
  if (style === 'string') for (const t of [6, 12, 18]) k.pool.halo(x + ux * t, y + 0.03, z + uz * t, 5, 0xffb45e);
  if (style === 'globe') {
    k.solid.round(x, y, z, 0.22, 0.13, 0.45, color, 10); k.solid.round(x, y + 0.45, z, 0.07, 0.055, 2.75, color, 10);
    for (const s of [-1, 0, 1]) { const h = y + (s ? 3.0 : 3.4), gx = x - uz * s * 0.42, gz = z + ux * s * 0.42; k.solid.box(Math.min(x, gx) - 0.025, h - 0.03, Math.min(z, gz) - 0.025, Math.max(x, gx) + 0.025, h + 0.03, Math.max(z, gz) + 0.025, color); k.glow.round(gx, h, gz, 0.1, 0.19, 0.14, 0xfff0cf, 12); k.glow.round(gx, h + 0.14, gz, 0.19, 0.07, 0.17, 0xfff0cf, 12); }
    return;
  }
  if (style === 'mast') {
    k.solid.box(x - 0.11, y, z - 0.11, x + 0.11, y + 8.2, z + 0.11, color);
    k.solid.box(Math.min(x, x + ux * 2.4) - 0.1, y + 8.1, Math.min(z, z + uz * 2.4) - 0.1, Math.max(x, x + ux * 2.4) + 0.1, y + 8.24, Math.max(z, z + uz * 2.4) + 0.1, color);
    k.glow.box(Math.min(x + ux * 1.2, x + ux * 2.3) - 0.08, y + 8.04, Math.min(z + uz * 1.2, z + uz * 2.3) - 0.08, Math.max(x + ux * 1.2, x + ux * 2.3) + 0.08, y + 8.1, Math.max(z + uz * 1.2, z + uz * 2.3) + 0.08, 0xeaf4ff);
    return;
  }
  if (style === 'string') {
    k.solid.round(x, y, z, 0.12, 0.1, 6.6, color, 8);
    const n = 16; for (let i = 0; i <= n; i++) { const t = i / n, px = x + ux * t * 19, pz = z + uz * t * 19, py = y + 6.4 - Math.sin(t * Math.PI) * 1.3; k.solid.box(px - 0.02, py, pz - 0.02, px + 0.02, py + 0.16, pz + 0.02, color); k.glow.round(px, py - 0.12, pz, 0.05, 0.08, 0.14, 0xffdf9a, 8); if (i < n) { const u = (i + 1) / n; k.solid.quad([px, py + 0.13, pz], [x + ux * u * 19, y + 6.53 - Math.sin(u * Math.PI) * 1.3, z + uz * u * 19], [x + ux * u * 19, y + 6.56 - Math.sin(u * Math.PI) * 1.3, z + uz * u * 19], [px, py + 0.16, pz], color); } }
    return;
  }
  k.solid.round(x, y, z, 0.2, 0.15, 0.5, color, 10);
  k.solid.round(x, y + 0.5, z, 0.075, 0.055, 5.2, color, 10);
  for (let i = 0; i < 6; i++) { const t = i / 6, u = (i + 1) / 6, h = (q: number) => y + 5.7 + Math.sin(q * 2.2) * 0.5; k.solid.box(Math.min(x + dx * t, x + dx * u) - 0.04, Math.min(h(t), h(u)) - 0.04, Math.min(z + dz * t, z + dz * u) - 0.04, Math.max(x + dx * t, x + dx * u) + 0.04, Math.max(h(t), h(u)) + 0.04, Math.max(z + dz * t, z + dz * u) + 0.04, color); }
  k.solid.round(x + dx, y + 5.86, z + dz, 0.34, 0.1, 0.26, color, 14);
  k.glow.round(x + dx, y + 5.7, z + dz, 0.17, 0.24, 0.16, 0xffe2ae, 12);
}
