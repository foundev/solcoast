import type { Cells } from './ground';
import { areaAt, groundAt } from './ground';
import { wireFence } from './fences';
import { buildShrub } from './garden';
import type { Kits, P3 } from './meshKit';
import { buildTree } from './neighborhoods';
import { floodMast } from './outposts';
import { DARK, WHITE, mix } from './props/core';
import { drawProp } from './props/index';
import { bleachers } from './squares';

/** Beams over columns with climbing flowers. */
function pergola(k: Kits, x: number, z: number, xs: readonly number[], zs: readonly number[], post: number, bloom: number): void {
  const s = k.solid, y = groundAt(x, z), x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
  for (const a of xs) for (const b of zs) { s.box(a - 0.28, y, b - 0.28, a + 0.28, y + 0.5, b + 0.28, mix(post, 0, 0.12)); s.round(a, y + 0.5, b, 0.17, 0.15, 2.2, post, 14); s.box(a - 0.25, y + 2.7, b - 0.25, a + 0.25, y + 2.85, b + 0.25, post); }
  for (const b of zs) s.box(x0 - 0.6, y + 2.85, b - 0.09, x1 + 0.6, y + 3.08, b + 0.09, 0x9a6b42); for (let a = x0 - 0.4; a < x1 + 0.5; a += 0.55) s.box(a - 0.05, y + 3.08, z0 - 0.6, a + 0.05, y + 3.24, z1 + 0.6, 0xb07a4c);
  for (let i = 0; i < 26; i++) { const u = x0 - 0.4 + (((i * 37) % 100) / 100) * (x1 - x0 + 0.8), v = z0 - 0.4 + (((i * 61) % 100) / 100) * (z1 - z0 + 0.8); buildShrub(k, `perg${x}${i}`, u, y + 3.05, v, 0.3); s.ball(u, y + 3.42, v, 0.1, 0.08, 0.1, bloom, 6); }
}

function court(k: Kits, x: number, z: number, y: number, half: readonly [number, number]): void {
  const s = k.solid, line = (a: number, b: number, c: number, d: number, color = WHITE, up = 0.045) => s.quad([x + a, y + up, z + d], [x + b, y + up, z + d], [x + b, y + up, z + c], [x + a, y + up, z + c], color, color, 9), [w, l] = half;
  line(-w, w, -l, l, 0x2f8f8c, 0.03); line(-w + 0.8, w - 0.8, -l + 0.8, l - 0.8, 0xe8714a, 0.038);
  for (const e of [-1, 1]) { line(e * (w - 0.8) - 0.05, e * (w - 0.8) + 0.05, -l + 0.8, l - 0.8); line(-w + 0.8, w - 0.8, e * (l - 0.8) - 0.05, e * (l - 0.8) + 0.05); line(-2.4, 2.4, Math.min(e * (l - 0.8), e * (l - 6.6)), Math.max(e * (l - 0.8), e * (l - 6.6)), 0xffc93c, 0.041); for (let i = 0; i < 16; i++) { const p = (j: number, r: number): P3 => { const a = (j / 16) * Math.PI; return [x + Math.cos(a) * r, y + 0.046, z + e * (l - 2.2) - e * Math.sin(a) * r]; }, q = [p(i, 5.9), p(i + 1, 5.9), p(i + 1, 5.8), p(i, 5.8)]; if (e < 0) q.reverse(); s.quad(q[0], q[1], q[2], q[3], WHITE, undefined, 2); } }
  line(-w + 0.8, w - 0.8, -0.05, 0.05); for (let i = 0; i < 24; i++) { const p = (j: number, r: number): P3 => { const a = (j / 24) * 6.2832; return [x + Math.sin(a) * r, y + 0.046, z + Math.cos(a) * r]; }; s.quad(p(i, 1.85), p(i + 1, 1.85), p(i + 1, 1.72), p(i, 1.72), WHITE, undefined, 2); }
}

/** What stands in the public gardens and forecourts. */
export function plantParks(cells: Cells): void {
  const at = (x: number, z: number) => cells.at(x, z), y = groundAt, tone = (x: number, z: number) => areaAt(x, z).street;
  // Palm Plaza, downtown: grand fountain, chess tables, pergola.
  drawProp(at(25, 25), 'fountain_plaza_grand', 25, y(25, 25), 25, 0, 1, { ...tone(25, 25), stone: 0xf3ede0, accent: 0x1f8fb5 });
  pergola(at(7.5, 7.5), 7.5, 7.5, [3.4, 11.6], [4.4, 10.6], 0xf3ede0, 0xff5ca8);
  for (const [x, z] of [[5.5, 42.5], [9.5, 42.5]]) { const k = at(x, z), s = k.solid, g = y(x, z); s.round(x, g, z, 0.3, 0.2, 0.7, 0xd7dad8, 14); s.box(x - 0.5, g + 0.7, z - 0.5, x + 0.5, g + 0.77, z + 0.5, 0xe9ecea); for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) if ((i + j) % 2) s.box(x - 0.4 + i * 0.1, g + 0.77, z - 0.4 + j * 0.1, x - 0.3 + i * 0.1, g + 0.775, z - 0.3 + j * 0.1, DARK); for (let i = 0; i < 10; i++) s.round(x - 0.35 + (i % 5) * 0.15, g + 0.775, z + (i < 5 ? -0.32 : 0.25), 0.035, 0.018, 0.1, i < 5 ? DARK : 0xfaf3e4, 8); for (const e of [-0.85, 0.85]) s.round(x, g, z + e, 0.2, 0.22, 0.45, 0xd7dad8, 14); }
  // Coral Park: tiled fountain, painted court, bleachers.
  drawProp(at(-314, 25), 'art_deco_fountain', -314, y(-314, 25), 25, 0, 1.25, { ...tone(-314, 25), stone: 0xefdcbb, accent: 0x2a7f78 });
  { const k = at(-335, 25), g = y(-335, 25); court(k, -335, 25, g, [8, 15.6]); for (const e of [-1, 1]) drawProp(at(-335, 25 + e * 14.4), 'prop_basketball_hoop', -335, g, 25 + e * 14.4, e > 0 ? Math.PI : 0, 1, tone(-335, 25)); for (const z of [8.4, 41.6]) wireFence(at(-335, z), -343.6, z, -326.4, z, y, 3.4, 0x2a7f78); for (const x of [-344.2, -325.8]) for (const z of [9.2, 40.8]) floodMast(at(x, z), x, y(x, z), z, 7.5, 0x2b2623);
    bleachers(at(-347.5, 25), -347.5, 25, y(-347.5, 25), 6); }
  pergola(at(-356, 7), -356, 7, [-359.6, -352.4], [4.4, 9.6], 0xefdcbb, 0xb7472a);
  const grow = (list: readonly (readonly [number, number])[], kinds: readonly ('shade' | 'bloom' | 'royal' | 'cypress')[]) => list.forEach(([x, z], i) => buildTree(at(x, z), kinds[i % kinds.length], `park${x}${z}`, x, y(x, z), z));
  grow([[12, 13], [38, 12], [44, 15], [12, 37], [39, 38], [45, 43], [3, 19], [47, 33]], ['shade', 'bloom', 'royal']);
  grow([[-358, 19], [-358, 34], [-355, 46], [-346, 48], [-322, 47], [-312, 42], [-312, 8], [-324, 3]], ['cypress', 'bloom', 'shade']);
  // The Grove: planted island and the boulders round the koi pond.
  { const x = -515, z = -86, k = at(x, z), g = y(x, z), s = k.solid; s.round(x, g, z, 2.5, 2.4, 0.55, 0xb7ab8d, 28); s.round(x, g + 0.5, z, 2.2, 2.2, 0.08, 0x5b4a3a, 28); drawProp(k, 'potted_plant_1', x, g + 0.4, z, 0, 1.5, tone(x, z)); for (let i = 0; i < 9; i++) { const a = i * 0.7; buildShrub(k, `isle${i}`, x + Math.sin(a) * 1.6, g + 0.5, z + Math.cos(a) * 1.6, 0.42); }
    for (let i = 0; i < 30; i++) { const p = (j: number, r: number): P3 => { const a = (j / 30) * 6.2832; return [-515 + Math.sin(a) * 9.6 * r, y(-515, -65) + 0.06, -65 + Math.cos(a) * 6.2 * r]; }; k.glass.quad([-515, y(-515, -65) + 0.06, -65], p(i, 1), p(i + 1, 1), p(i + 1, 1), 0x2f8a90); }
    for (let i = 0; i < 9; i++) { const a = i * 2.3, px = -515 + Math.sin(a) * (3 + (i % 3) * 2), pz = -65 + Math.cos(a) * (2 + (i % 2) * 2.4); k.solid.ball(px, y(-515, -65) + 0.07, pz, 0.24, 0.02, 0.09, i % 2 ? 0xff7a3c : 0xfaf3e4, 7); k.solid.round(px + 1.1, y(-515, -65) + 0.065, pz + 0.7, 0.3, 0.3, 0.015, 0x5a9444, 9); }
    for (const [bz, e] of [[-72.5, 1], [-57.5, -1]]) for (let i = 0; i < 9; i++) { const bx = -518.4 + i * 0.85, q = at(bx, bz), h = 0.35 + ((i * 7) % 4) * 0.14; q.solid.ball(bx, y(bx, bz) + h * 0.4, bz + e * (((i * 5) % 3) - 1) * 0.4, 0.55 + (i % 3) * 0.15, h, 0.5, i % 2 ? 0x9c9686 : 0x85806f, 7); } for (let i = 0; i < 24; i++) { const a = (i / 24) * 6.283, px = -515 + Math.sin(a) * 9.6, pz = -65 + Math.cos(a) * 6.2, q = at(px, pz); if (Math.abs(pz + 65) > 1.8 && !(Math.abs(px + 515) < 4.2)) { q.solid.ball(px, y(px, pz) + 0.1, pz, 0.6, 0.3, 0.55, i % 2 ? 0xa39c8a : 0x8d8778, 6); buildShrub(q, `koi${i}`, px + Math.sin(a) * 0.9, y(px, pz), pz + Math.cos(a) * 0.9, 0.35); } } }
  drawProp(at(301, -200), 'fountain_modern_zen', 301, y(301, -200), -200, 0, 1.2, { ...tone(301, -200), stone: 0x3d4650, accent: 0xf08a6b });
  drawProp(at(-45, 182), 'fountain_modern_zen', -45, y(-45, 182), 182, 0, 1.2, { ...tone(-45, 182), stone: 0x23527c, accent: 0xffc93c });
  // Club Neon's car park.
  for (const [x, z] of [[47.5, -84], [47.5, -64], [47.5, -39], [22, -78.5]]) floodMast(at(x, z), x, y(x, z), z, 7, 0x3a3350);
  { const k = at(59.8, -50), g = y(59.8, -50), s = k.solid; for (const z of [-56.4, -43.6]) { s.box(59.35, g, z - 0.45, 60.25, g + 5, z + 0.45, 0x2b1b3d); for (let i = 0; i < 4; i++) k.glow.box(59.33, g + 0.6 + i * 1.1, z - 0.47, 60.27, g + 0.68 + i * 1.1, z + 0.47, i % 2 ? 0x20e3ff : 0xff2e93); } s.box(59.4, g + 5, -56.9, 60.2, g + 5.7, -43.1, 0x2b1b3d); for (const e of [59.36, 60.24]) k.glow.box(e - 0.03, g + 5.28, -56.6, e + 0.03, g + 5.42, -43.4, 0xff2e93); }
  // Observatory gardens.
  { const x = -155, z = -695, k = at(x, z), g = y(x, z); drawProp(k, 'prop_lighthouse_pavilion', x, g, z, 0, 1, { ...tone(x, z), stone: 0xf2ece0, accent: 0x6a5a8c }); drawProp(k, 'observatory_telescope', x, g + 0.5, z, 0.7, 1, tone(x, z)); }
}
