import * as THREE from 'three';
import type { AABB } from '../core/math';
import { buildDecoHotel } from './decoHotel';
import { type At, type Block, type Opening, type Plot, awning, blockOf, face, hipRoof, slab, spread, storey } from './facade';
import { buildCafeTable, buildShrub } from './garden';
import { neonText } from './lettering';
import { type Kits, type P2, type P3, seeded } from './meshKit';

const row = (width: number, n: number, gap: number, kind: Opening['kind'] = 'shop'): Opening[] => Array.from({ length: n }, (_, i) => ({ u0: -width / 2 + (i * width) / n + gap, u1: -width / 2 + ((i + 1) * width) / n - gap, kind }));

interface Theme {
  sign: string;
  signSize?: number;
  signColor: number;
  wall: number;
  trim: number;
  frame: number;
  /** Window style on the walls away from the door. */
  windows?: 'shop' | 'arch' | 'window' | 'none';
  crown?: (k: Kits, p: Plot, at: At, width: number, top: number) => void;
}

/** Double doors, canopy and lamps at the spot where the player walks in. */
function doorway(k: Kits, at: At, y: number, trim: number, light: number): void {
  k.solid.quad(at(-1.5, y, 0.04), at(1.5, y, 0.04), at(1.5, y + 3, 0.04), at(-1.5, y + 3, 0.04), 0x20262b);
  for (const s of [-1, 1]) {
    slab(k.solid, at, s < 0 ? -1.75 : 1.5, s < 0 ? -1.5 : 1.75, y, y + 3.2, 0, 0.3, trim);
    const u0 = s < 0 ? -1.42 : 0.04, u1 = s < 0 ? -0.04 : 1.42;
    k.room.quad(at(u0 + 0.14, y + 0.4, 0.13), at(u1 - 0.14, y + 0.4, 0.13), at(u1 - 0.14, y + 2.7, 0.13), at(u0 + 0.14, y + 2.7, 0.13), 0xffe2b0);
    for (const [a, b, c, d] of [[u0, u0 + 0.14, y, y + 2.9], [u1 - 0.14, u1, y, y + 2.9], [u0, u1, y, y + 0.4], [u0, u1, y + 2.7, y + 2.9]]) slab(k.solid, at, a, b, c, d, 0.05, 0.16, trim);
    slab(k.solid, at, s * 0.2 - 0.03, s * 0.2 + 0.03, y + 0.95, y + 1.65, 0.16, 0.24, 0xe8c56a);
    const lamp = at(s * 2.15, y + 2.1, 0.22); k.glow.round(lamp[0], lamp[1], lamp[2], 0.12, 0.09, 0.42, light, 10);
    const pot = at(s * 3.2, y, 1.6); k.solid.round(pot[0], pot[1], pot[2], 0.24, 0.32, 0.5, trim, 12); buildShrub(k, `pot${pot[0]}${pot[2]}`, pot[0], pot[1] + 0.45, pot[2], 0.36);
  }
  slab(k.solid, at, -1.75, 1.75, y + 3, y + 3.2, 0, 0.3, trim);
  slab(k.solid, at, -2.3, 2.3, y + 3.3, y + 3.5, 0, 1.9, trim);
  slab(k.glow, at, -2.2, 2.2, y + 3.24, y + 3.3, 0.2, 1.8, light);
  slab(k.solid, at, -2, 2, y - 0.02, y + 0.03, 0, 2.2, 0x7a2f36);
  const pool = at(0, y + 0.04, 2.6); k.pool.halo(pool[0], pool[1], pool[2], 4.5, light);
}

/** A venue: walls, windows, the doorway in the middle of the front, the sign, and whatever crowns it. */
function venue(k: Kits, p: Plot, t: Theme): void {
  const rnd = seeded(p.id + t.sign), top = p.y + p.height, b = blockOf(p, top), floors = Math.max(1, Math.round((p.height - 0.8) / 4));
  for (let side = 0; side < 4; side++) {
    const { at, width } = face(b, side), front = side === p.front, fh = p.height / floors, n = Math.max(2, Math.round(width / 3.6));
    for (let l = 0; l < floors; l++) {
      const y = p.y + l * fh, cells = t.windows === 'none' ? [] : row(width, n, 0.5, t.windows ?? 'shop');
      storey(k, at, width, y, y + fh, y + 0.6, y + Math.min(3, fh - 1), front && l === 0 ? cells.filter((o) => o.u1 < -2.5 || o.u0 > 2.5) : cells, t.wall, t.frame, rnd);
    }
    slab(k.solid, at, -width / 2 - 0.3, width / 2 + 0.3, top - 0.3, top + 0.5, -0.3, 0.3, t.trim);
    slab(k.solid, at, -width / 2, width / 2, p.y - 0.4, p.y + 0.45, 0, 0.12, t.frame);
    if (!front) continue;
    doorway(k, at, p.y, t.trim, 0xffe0a8);
    const size = t.signSize ?? Math.min(1.5, (width - 1.5) / (t.sign.length * 0.8)), w = t.sign.length * size * 0.8;
    slab(k.solid, at, -w / 2 - 0.4, w / 2 + 0.4, top - size - 0.75, top - 0.35, 0.02, 0.22, 0x23272e);
    neonText(k.glow, at, t.sign, 0, top - size - 0.52, size, 0.34, t.signColor);
    t.crown?.(k, p, at, width, top);
  }
  k.solid.box(b.x0, top - 0.02, b.z0, b.x1, top + 0.06, b.z1, 0xcfc9bb);
  const e = face(b, (p.front + 1) % 4).at(0, top, -3); k.solid.box(e[0] - 0.8, top, e[2] - 0.8, e[0] + 0.8, top + 1.1, e[2] + 0.8, 0xb7bcbc);
}

/** Half-cylinder of glass on ribs. */
function glassVault(k: Kits, b: Block, along: 'x' | 'z', rib: number): void {
  const n = 10, r = (along === 'z' ? b.x1 - b.x0 : b.z1 - b.z0) / 2, c = along === 'z' ? (b.x0 + b.x1) / 2 : (b.z0 + b.z1) / 2, a0 = along === 'z' ? b.z0 : b.x0, a1 = along === 'z' ? b.z1 : b.x1, rise = b.y1 - b.y0;
  const at = (s: number, i: number): P3 => { const t = (i / n) * Math.PI, o = -Math.cos(t) * r, y = b.y0 + Math.sin(t) * rise; return along === 'z' ? [c + o, y, s] : [s, y, c - o]; };
  const bays = Math.max(2, Math.round((a1 - a0) / 2.6));
  for (let j = 0; j < bays; j++) for (let i = 0; i < n; i++) { const s = a0 + ((a1 - a0) * j) / bays, e = a0 + ((a1 - a0) * (j + 1)) / bays; (j % 3 === 1 ? k.room : k.glass).quad(at(e, i), at(s, i), at(s, i + 1), at(e, i + 1), 0x9ed4c8); }
  for (let j = 0; j <= bays; j++) for (let i = 0; i < n; i++) { const s = a0 + ((a1 - a0) * j) / bays; k.solid.rod(at(s, i), at(s, i + 1), 0.07, rib, 5); }
  for (let i = 1; i < n; i += 2) k.solid.rod(at(a0, i), at(a1, i), 0.05, rib, 5);
  for (const [s, f] of [[a0, 1], [a1, -1]] as const) { const pts = Array.from({ length: n + 1 }, (_, i) => at(s, i)); k.glass.poly((along === 'z') === (f > 0) ? pts : pts.reverse(), 0x9ed4c8); }
}

function flag(k: Kits, x: number, y: number, z: number, h: number, a: number, b: number): void {
  k.solid.round(x, y, z, 0.07, 0.05, h, 0xf3efe4, 8); k.solid.ball(x, y + h, z, 0.12, 0.12, 0.12, 0xe8c56a, 8);
  for (let i = 0; i < 6; i++) { const u = x + 0.05 + i * 0.36, w = (q: number) => Math.sin(q * 1.1) * 0.16; k.leaf.quad([u, y + h - 1.5, z + w(i)], [u + 0.36, y + h - 1.5, z + w(i + 1)], [u + 0.36, y + h - 0.2, z + w(i + 1)], [u, y + h - 0.2, z + w(i)], i % 2 ? a : b); }
}

export function buildLighthouse(k: Kits, x: number, y: number, z: number, h: number, r: number, stripe: number): void {
  const n = 7;
  k.solid.round(x, y - 0.6, z, r * 1.5, r * 1.35, 1.6, 0xd9d2c3, 28);
  for (let i = 0; i < n; i++) k.solid.round(x, y + 1 + ((h - 1) * i) / n, z, r * (1 - i * 0.065), r * (1 - (i + 1) * 0.065), (h - 1) / n, i % 2 ? 0xfaf6ec : stripe, 28);
  const t = y + h, q = r * 0.6;
  k.solid.round(x, t, z, q * 1.5, q * 1.5, 0.25, 0x2e3a40, 28);
  for (let i = 0; i < 14; i++) { const a = (i / 14) * 6.2832, b = ((i + 1) / 14) * 6.2832, e = (g: number, v: number): P3 => [x + Math.sin(g) * q * 1.42, t + v, z + Math.cos(g) * q * 1.42]; k.solid.rod(e(a, 0.2), e(a, 1.1), 0.035, 0x2e3a40, 5); k.solid.rod(e(a, 1.1), e(b, 1.1), 0.035, 0x2e3a40, 5); }
  k.glass.round(x, t + 0.25, z, q * 0.95, q * 0.95, 2.1, 0xbfe3e0, 16); k.glow.round(x, t + 0.6, z, q * 1.0, q * 1.0, 1.3, 0xfff2c0, 16);
  k.solid.round(x, t + 2.35, z, q * 1.2, 0.08, 1.5, stripe, 24); k.solid.ball(x, t + 3.9, z, 0.18, 0.18, 0.18, 0x2e3a40);
}

/** Side rooms and extensions that belong to a venue. */
export function buildAnnex(k: Kits, id: string, box: AABB, y: number, wall: number, trim: number, frame: number): void {
  const top = y + Math.max(3.2, Math.min(box.maxY ?? 5, 16) - 0.4), b: Block = { x0: box.minX, x1: box.maxX, z0: box.minZ, z1: box.maxZ, y0: y, y1: top }, rnd = seeded(id), floors = Math.max(1, Math.round((top - y) / 4));
  for (let side = 0; side < 4; side++) {
    const { at, width } = face(b, side), fh = (top - y) / floors;
    for (let l = 0; l < floors; l++) storey(k, at, width, y + l * fh, y + (l + 1) * fh, y + l * fh + 1, y + l * fh + Math.min(2.8, fh - 0.6), width > 4 ? spread(width, 1.7, 1.6) : [], wall, frame, rnd);
    slab(k.solid, at, -width / 2 - 0.25, width / 2 + 0.25, top - 0.25, top + 0.4, -0.25, 0.25, trim);
  }
  k.solid.box(b.x0, top - 0.02, b.z0, b.x1, top + 0.05, b.z1, 0xcfc9bb);
  for (let i = 0; i < 2; i++) { const x = b.x0 + (b.x1 - b.x0) * (0.25 + rnd() * 0.5), z = b.z0 + (b.z1 - b.z0) * (0.25 + rnd() * 0.5); if (b.x1 - b.x0 > 7) k.solid.box(x - 0.9, top, z - 0.7, x + 0.9, top + 1, z + 0.7, 0xaeb5b5, 0x8f9797); }
}

const VENUES: Record<string, Theme> = {
  'club-neon': { sign: 'NEON', signSize: 2.1, signColor: 0xff2e93, wall: 0x2b1b3d, trim: 0x17e0ff, frame: 0x8f7fb0, windows: 'none', crown: (k, p, at, w, top) => { for (let i = 0; i < 5; i++) slab(k.glow, at, -w / 2, w / 2, p.y + 1 + i * 1.1, p.y + 1.09 + i * 1.1, 0, 0.09, i % 2 ? 0x20e3ff : 0xff2e93); for (let i = 0; i < 24; i++) { const a = (i / 24) * 6.2832, r = i % 2 ? 1.6 : 3; k.glow.poly([at(-0.1, top + 3.4, 0.2), at(0.1, top + 3.4, 0.2), at(Math.cos(a) * r, top + 3.4 + Math.sin(a) * r, 0.2)], i % 2 ? 0xffe04a : 0xff2e93); } } },
  'cafe-habana': { sign: 'HABANA', signColor: 0xffd27a, wall: 0xf2a65a, trim: 0xb7472a, frame: 0x2a7f78, windows: 'arch', crown: (k, p, at, w, top) => { awning(k, at, -w / 2 + 0.6, -2.6, p.y + 3.5, 0xb7472a, 0xfff3d9); awning(k, at, 2.6, w / 2 - 0.6, p.y + 3.5, 0xb7472a, 0xfff3d9); const b = blockOf(p, top + 0.4); hipRoof(k.solid, { ...b, x0: b.x0 - 0.7, x1: b.x1 + 0.7, z0: b.z0 - 0.7, z1: b.z1 + 0.7 }, 2.4, [0xc4603f, 0xb65233, 0xd3734d]); for (const u of [-5.2, 4.8]) { const q = at(u, p.y, 1.8); buildCafeTable(k, q[0], q[1], q[2], 0xb7472a, 0xfff3d9, 0.4); } } },
  'wynwood-gallery': { sign: 'GALLERY', signColor: 0xffffff, wall: 0xf5f3ee, trim: 0x1d2124, frame: 0x1d2124, windows: 'shop', crown: (k, _p, at, w, top) => { const c = [0xff5a4f, 0x2ec4b6, 0xffc145, 0x5b5bd6, 0xff8fb1]; for (let i = 0; i < 9; i++) { const u = -w / 2 + (i + 0.5) * (w / 9), h = 1.4 + ((i * 5) % 4) * 0.8; slab(k.solid, at, u - w / 20, u + w / 20, top + 0.5, top + 0.5 + h, -0.4, 0.1, c[i % 5]); } } },
  'sol-customs': { sign: 'SOL CUSTOMS', signColor: 0xffb02e, wall: 0x2f3b45, trim: 0xf0862e, frame: 0xd9d2c3, windows: 'none', crown: (k, p, at, w) => { for (const s of [-1, 1]) { const u = s * (w / 2 - 2.9); slab(k.solid, at, u - 2.1, u + 2.1, p.y, p.y + 3.4, 0.02, 0.12, 0xf0862e); for (let i = 0; i < 8; i++) slab(k.solid, at, u - 1.95, u + 1.95, p.y + 0.05 + i * 0.41, p.y + 0.42 + i * 0.41, 0.12, 0.2, 0xdfe3e2); } } },
  'biscayne-vault': { sign: 'RESERVE BANK', signColor: 0xf2cf7a, wall: 0xe9e2d2, trim: 0xf7f2e6, frame: 0x5c6b70, windows: 'window', crown: (k, p, at, w, top) => { for (let i = 0; i <= 7; i++) { if (i === 3 || i === 4) continue; const q = at(-w / 2 + 0.7 + (i * (w - 1.4)) / 7, p.y, 1.1); k.solid.round(q[0], q[1], q[2], 0.55, 0.46, p.height - 2.6, 0xf7f2e6, 18); k.solid.round(q[0], q[1] + p.height - 2.7, q[2], 0.5, 0.7, 0.3, 0xf7f2e6, 18); } slab(k.solid, at, -w / 2 - 0.3, w / 2 + 0.3, top - 0.35, top + 0.5, 0, 1.9, 0xf7f2e6); k.solid.poly([at(-w / 2 - 0.3, top + 0.5, 1.7), at(w / 2 + 0.3, top + 0.5, 1.7), at(0, top + 3.6, 1.7)], 0xeee6d4); for (const s of [-1, 1]) k.solid.quad(...(s > 0 ? [at(w / 2 + 0.5, top + 0.45, 1.9), at(w / 2 + 0.5, top + 0.45, -4), at(0, top + 3.75, -4), at(0, top + 3.75, 1.9)] as const : [at(-w / 2 - 0.5, top + 0.45, -4), at(-w / 2 - 0.5, top + 0.45, 1.9), at(0, top + 3.75, 1.9), at(0, top + 3.75, -4)] as const), 0x6f8f86); const c = at(0, top + 1.6, 1.85); k.glow.ball(c[0], c[1], c[2], 0.55, 0.55, 0.55, 0xf2cf7a, 14); } },
  'marina-charter': { sign: 'YACHT CLUB', signColor: 0x9fe8ff, wall: 0xf7fbfb, trim: 0x23527c, frame: 0x23527c, windows: 'window', crown: (k, p, at, w, top) => { for (let y = p.y + 0.5; y < top - 0.4; y += 0.42) slab(k.solid, at, -w / 2, w / 2, y, y + 0.05, 0, 0.05, 0xd6e4e8); const q = at(w / 2 - 1.6, top, -1.5); flag(k, q[0], q[1], q[2], 8, 0xe0453c, 0xffffff); for (const s of [-1, 1]) { const r = at(s * 5.6, top - 2.6, 0.25); for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.2832, b = ((i + 1) / 12) * 6.2832, g = (t: number) => at(s * 5.6 + Math.cos(t) * 0.7, top - 3.4 + Math.sin(t) * 0.7, 0.28); k.solid.rod(g(a), g(b), 0.14, i % 3 ? 0xffffff : 0xe0453c, 6); } void r; } } },
  'neon-arcade': { sign: 'ARCADE', signSize: 1.8, signColor: 0xfff04a, wall: 0x3a2466, trim: 0xff5ca8, frame: 0x20e3ff, windows: 'shop', crown: (k, _p, at, _w, top) => { const art = ['00100000100', '00010001000', '00111111100', '01101110110', '11111111111', '10111111101', '10100000101', '00011011000'], c = 0.55; art.forEach((line, r) => [...line].forEach((v, i) => { if (v === '1') slab(k.glow, at, (i - 5.5) * c, (i - 4.5) * c - 0.05, top + 0.8 + (7 - r) * c, top + 1.3 + (7 - r) * c, -0.1, 0.25, r < 3 ? 0x3dffc5 : 0x20e3ff); })); } },
  'keysol-safehouse': { sign: 'VILLA SOL', signSize: 0.8, signColor: 0xffe2b0, wall: 0xfaf7f0, trim: 0x9a6238, frame: 0x3a3029, windows: 'shop', crown: (k, p, at, w, top) => { slab(k.solid, at, -w / 2 - 1.4, w / 2 + 1.4, top + 0.45, top + 0.8, -p.width - 1, 2.2, 0xffffff); for (let u = -w / 2; u < -2.6; u += 0.35) slab(k.solid, at, u, u + 0.2, p.y + 3.2, top - 1.8, 0, 0.14, 0xb67c4b); } },
  'bayview-penthouse': { sign: 'SKY LOUNGE', signColor: 0xffb3d1, wall: 0x36454f, trim: 0xe8c56a, frame: 0xe8c56a, windows: 'shop', crown: (k, p, at, w, top) => { const b = blockOf(p, top + 4.4); glassVault(k, { ...b, x0: b.x0 + 1.4, x1: b.x1 - 1.4, z0: b.z0 + 2, z1: b.z1 - 2, y0: top + 0.05 }, 'z', 0xe8c56a); for (let u = -w / 2; u <= w / 2; u += 1.4) slab(k.solid, at, u - 0.04, u + 0.04, top + 0.5, top + 1.4, 0.1, 0.2, 0xe8c56a); } },
  'emerald-casino': { sign: 'ROYALE', signSize: 1.7, signColor: 0x58ffb0, wall: 0xfbf3df, trim: 0xe0ad3e, frame: 0x1f7a55, windows: 'arch', crown: (k, p, at, w, top) => { const r = 4; k.solid.round(p.x, top, p.z, r * 1.08, r * 1.08, 1.4, 0xfbf3df, 28); k.solid.add(new THREE.SphereGeometry(r, 28, 12, 0, 6.2832, 0, 1.5708), 0x1f7a55, new THREE.Matrix4().makeTranslation(p.x, top + 1.4, p.z)); k.solid.round(p.x, top + 1.3 + r, p.z, 0.4, 0.03, 2.8, 0xe0ad3e, 12); for (let u = -w / 2 + 0.4; u < w / 2; u += 0.8) slab(k.glow, at, u - 0.1, u + 0.1, top + 0.08, top + 0.28, 0.3, 0.38, 0xffe9a8); for (const s of [-1, 1]) { const q = at(s * (w / 2 - 0.4), p.y, 0.6); k.solid.round(q[0], q[1], q[2], 1.1, 1.1, p.height + 1.8, 0xfbf3df, 18); k.solid.round(q[0], q[1] + p.height + 1.8, q[2], 1.35, 0.05, 2.2, 0x1f7a55, 18); } } },
  'sol-precinct': { sign: 'POLICE', signSize: 1.4, signColor: 0x9fc4ff, wall: 0xb9c2c9, trim: 0x23415e, frame: 0x23415e, windows: 'window', crown: (k, p, at, w, top) => { slab(k.solid, at, -w / 2, w / 2, p.y + 3.7, p.y + 4.1, 0, 0.1, 0x23415e); for (const s of [-1, 1]) { const q = at(s * 2.6, p.y, 2.3); k.solid.round(q[0], q[1], q[2], 0.16, 0.12, 2.5, 0x23415e, 10); k.glow.ball(q[0], q[1] + 2.75, q[2], 0.28, 0.28, 0.28, 0x4d8bff, 12); } const f = at(w / 2 - 1.5, top, -1.5); flag(k, f[0], f[1], f[2], 6, 0x23415e, 0xf2c14e); const a = at(-w / 2 + 2, top, -3); k.solid.round(a[0], a[1], a[2], 0.12, 0.05, 8, 0xc7402f, 6); for (let i = 1; i < 4; i++) k.solid.rod([a[0] - 0.9 / i, a[1] + i * 2, a[2]], [a[0] + 0.9 / i, a[1] + i * 2, a[2]], 0.04, 0xf3efe4, 5); } },
  'biscayne-med': { sign: 'HOSPITAL', signSize: 1.3, signColor: 0xff6b6b, wall: 0xf4f8f7, trim: 0x3fa79f, frame: 0x3fa79f, windows: 'window', crown: (k, _p, at, w, top) => { slab(k.solid, at, -2, 2, top + 0.5, top + 4.5, -0.5, 0, 0xffffff); slab(k.glow, at, -0.45, 0.45, top + 0.9, top + 4.1, 0, 0.12, 0xff3b3b); slab(k.glow, at, -1.6, 1.6, top + 2.05, top + 2.95, 0, 0.12, 0xff3b3b); const q = at(w / 2 - 3, top, -4); k.solid.round(q[0], q[1], q[2], 2.6, 2.6, 0.25, 0x5b6a70, 24); } },
  'ocean-gym': { sign: 'IRON SURF', signColor: 0xff8a4c, wall: 0x2f9c95, trim: 0xfff3d9, frame: 0xfff3d9, windows: 'shop', crown: (k, p, at, w, top) => { [0xff6b4a, 0xffd23f, 0xf7f3ff, 0x3d5a80, 0xff8fb1, 0xfff3d9].forEach((c, i) => { const u = -w / 2 + 1.6 + (i < 3 ? i * 0.95 : w - 5.2 + (i - 3) * 0.95), q = at(u, p.y + 1.7, 0.5); k.solid.add(new THREE.SphereGeometry(1, 14, 12), c, new THREE.Matrix4().makeScale(0.12, 1.55, 0.34).setPosition(q[0], q[1], q[2])); }); const d = at(0, top + 1.6, 0); k.solid.rod(at(-2.8, top + 1.6, 0), at(2.8, top + 1.6, 0), 0.14, 0xe9ecec); for (const s of [-2.6, -2.1, 2.1, 2.6]) { const g = at(s, top + 1.6, 0); k.solid.rod(at(s - 0.18, top + 1.6, 0), at(s + 0.18, top + 1.6, 0), Math.abs(s) > 2.3 ? 0.75 : 1.05, 0x23272e, 20); void g; } void d; } },
  'starlight-studio': { sign: 'STARLIGHT', signSize: 1.35, signColor: 0xffe04a, wall: 0x8c2f39, trim: 0xf7e8c4, frame: 0xf7e8c4, windows: 'none', crown: (k, p, at, _w, top) => { slab(k.solid, at, -4.5, 4.5, p.y + 3.5, p.y + 5.1, 0.2, 2.7, 0xf7e8c4); slab(k.glow, at, -4.2, 4.2, p.y + 3.8, p.y + 4.8, 2.7, 2.76, 0xfff6d8); neonText(k.solid, at, 'NOW PLAYING', 0, p.y + 3.98, 0.62, 2.85, 0x8c2f39); for (let u = -4.4; u < 4.5; u += 0.44) k.glow.box(...cube(at(u, p.y + 5.1, 2.7), 0.07), 0xffd23f); slab(k.solid, at, -0.8, 0.8, top, top + 6.5, -0.7, 0.1, 0x2a7f78); for (let i = 0; i < 10; i++) { const a = (i / 10) * 6.2832 + 0.314, b = a + 0.628, r = (q: number) => (q % 2 ? 0.8 : 2); k.glow.poly([at(0, top + 6.6, 0.25), at(Math.cos(a) * r(i), top + 6.6 + Math.sin(a) * r(i), 0.2), at(Math.cos(b) * r(i + 1), top + 6.6 + Math.sin(b) * r(i + 1), 0.2)], 0xffe04a); } } },
  'port-hangar': { sign: 'JET LOUNGE', signColor: 0xbfe6ff, wall: 0xe8edee, trim: 0x2f5d7c, frame: 0x2f5d7c, windows: 'shop', crown: (k, p, _at, _w, top) => { const b = blockOf(p, top + 3); glassVault(k, { ...b, y0: top + 0.05 }, 'z', 0x2f5d7c); } },
  'port-exchange': { sign: 'EXCHANGE', signColor: 0xffc27a, wall: 0xa0523d, trim: 0xe9dcc2, frame: 0x2e4a44, windows: 'arch', crown: (k, p, at, _w, top) => { const b: Block = { ...at0(at(-6.5, 0, -2.4), 1.6), y0: top, y1: top + 5 }; for (let s = 0; s < 4; s++) { const g = face(b, s); storey(k, g.at, g.width, b.y0, b.y1, b.y0 + 1.4, b.y1 - 0.8, [{ u0: -0.8, u1: 0.8, kind: 'arch' }], 0xa0523d, 0xe9dcc2, seeded(`x${s}`)); } hipRoof(k.solid, { ...b, x0: b.x0 - 0.4, x1: b.x1 + 0.4, z0: b.z0 - 0.4, z1: b.z1 + 0.4 }, 2.4, [0x4f7a6c, 0x5c8a7b]); void p; } },
  'sunset-observatory': { sign: 'OBSERVATORY', signColor: 0xd9c4ff, wall: 0xf2ece0, trim: 0x6a5a8c, frame: 0x6a5a8c, windows: 'arch', crown: (k, p, at, _w, top) => { const c = at(0, top, -p.width / 2), r = 4.6; k.solid.round(c[0], top, c[2], r + 0.2, r + 0.2, 1.8, 0xf2ece0, 32); for (let i = 0; i < 16; i++) { if (i === 0) continue; k.solid.add(new THREE.SphereGeometry(r, 3, 12, (i / 16) * 6.2832, 6.2832 / 16, 0, 1.5708), i % 2 ? 0xc9d3da : 0xb9c5ce, new THREE.Matrix4().makeRotationY(-0.2).setPosition(c[0], top + 1.8, c[2])); } k.glass.ball(c[0], top + 1.8, c[2], r * 0.9, r * 0.9, r * 0.9, 0x1c2436, 18); const d = at(0, 0, 1), e = at(0, 0, 0), ux = d[0] - e[0], uz = d[2] - e[2]; k.solid.rod([c[0], top + 3.4, c[2]], [c[0] + ux * 5.6, top + 7, c[2] + uz * 5.6], 0.62, 0xf2ece0, 16, 0.8); } },
  'grove-conservatory': { sign: 'CONSERVATORY', signColor: 0xb8ff9a, wall: 0xeef3e4, trim: 0x3f7d5a, frame: 0x3f7d5a, windows: 'arch', crown: (k, p, _at, _w, top) => { const b = blockOf(p, top + 5.4); glassVault(k, { ...b, x0: b.x0 + 0.4, x1: b.x1 - 0.4, z0: b.z0 + 0.4, z1: b.z1 - 0.4, y0: top + 0.05 }, 'z', 0xf4faf0); for (let i = 0; i < 7; i++) buildShrub(k, `con${i}`, p.x + (i % 2 ? 2 : -2), top + 0.1, b.z0 + 2.6 + i * 2.4, 1.1); } },
  'highlands-motorsport': { sign: 'MOTORSPORT', signColor: 0xff4a3d, wall: 0x2b2f36, trim: 0xf4f1ea, frame: 0xd8372b, windows: 'shop', crown: (k, _p, at, w, top) => { for (let i = 0; i * 0.6 < w; i++) for (let j = 0; j < 3; j++) slab(k.solid, at, -w / 2 + i * 0.6, -w / 2 + i * 0.6 + 0.6, top + 0.5 + j * 0.6, top + 1.1 + j * 0.6, -0.2, 0.1, (i + j) % 2 ? 0x17191c : 0xf4f1ea); } },
  'pelican-lighthouse': { sign: 'REEF LOUNGE', signColor: 0xfff2c0, wall: 0xfaf6ec, trim: 0xc7402f, frame: 0x2e5a6b, windows: 'window', crown: (k, p, at, w, top) => { const b = blockOf(p, top + 0.45); hipRoof(k.solid, { ...b, x0: b.x0 - 0.6, x1: b.x1 + 0.6, z0: b.z0 - 0.6, z1: b.z1 + 0.6 }, 2.8, [0xc7402f, 0xb8372a]); const q = at(w / 2 - 3.6, p.y, -7.6); buildLighthouse(k, q[0], q[1], q[2], 21, 2.6, 0xc7402f); } },
};
const cube = (q: P3, r: number): [number, number, number, number, number, number] => [q[0] - r, q[1] - r, q[2] - r, q[0] + r, q[1] + r, q[2] + r];
const at0 = (q: P3, r: number) => ({ x0: q[0] - r, x1: q[0] + r, z0: q[2] - r, z1: q[2] + r });

export const venueWalls = (id: string): readonly [number, number, number] => { const t = VENUES[id]; return t ? [t.wall, t.trim, t.frame] : [0xf2e3c9, 0xffffff, 0x4b6a72]; };

/** The building the player can walk into; `venueId` picks its look. */
export function buildVenue(k: Kits, venueId: string, p: Plot): void {
  if (venueId === 'airport-terminal') return buildTerminal(k, p);
  if (venueId === 'hotel-solaire') { buildDecoHotel(k, { ...p, name: 'SOLAIRE' }); doorway(k, face(blockOf(p, 0), p.front).at, p.y, 0xffffff, 0xffd9a0); return; }
  const t = VENUES[venueId];
  if (t) venue(k, p, t);
}

/** Long glass hall under a roof that rises and falls like a wave. */
function buildTerminal(k: Kits, p: Plot): void {
  const b = blockOf(p, p.y + p.height), rnd = seeded('terminal'), f = face(b, p.front), D = p.front % 2 ? p.width : p.depth, white = 0xf7f7f2, blue = 0x2f6f95;
  const lift = (u: number) => p.y + p.height + 1.6 + Math.cos((u / f.width) * Math.PI * 6) * 1.5;
  for (let side = 0; side < 4; side++) {
    const { at, width } = face(b, side), n = Math.round(width / 5), split = p.y + 5.2;
    storey(k, at, width, p.y, split, p.y + 0.3, p.y + 4.4, side === p.front ? row(width, n, 0.25).filter((o) => o.u1 < -2.6 || o.u0 > 2.6) : row(width, n, 0.7), white, blue, rnd);
    storey(k, at, width, split, b.y1, split + 0.3, b.y1 - 0.5, row(width, n, 0.2), white, blue, rnd);
    slab(k.solid, at, -width / 2, width / 2, split - 0.35, split + 0.2, 0, 0.5, blue);
  }
  const m = Math.round(f.width / 2.4);
  for (let i = 0; i < m; i++) { const u = -f.width / 2 - 1 + ((f.width + 2) * i) / m, v = -f.width / 2 - 1 + ((f.width + 2) * (i + 1)) / m; k.solid.hexa([f.at(u, lift(u) - 0.5, 5.5), f.at(v, lift(v) - 0.5, 5.5), f.at(v, lift(v) - 0.5, -D - 1.5), f.at(u, lift(u) - 0.5, -D - 1.5)], [f.at(u, lift(u), 5.5), f.at(v, lift(v), 5.5), f.at(v, lift(v), -D - 1.5), f.at(u, lift(u), -D - 1.5)], 0xeef1f0, i % 4 ? 0xdfe5e5 : 0xaed3dc); }
  for (let u = -f.width / 2 + 5; u < f.width / 2; u += 11.4) for (const s of [-1, 1]) k.solid.rod(f.at(u, p.y, 3.2), f.at(u + s * 2.6, lift(u + s * 2.6) - 0.5, 4.6), 0.2, white, 10);
  slab(k.solid, f.at, -f.width / 2 + 2, f.width / 2 - 2, p.y + 4.3, p.y + 4.6, 0, 5.4, white); slab(k.glow, f.at, -f.width / 2 + 3, f.width / 2 - 3, p.y + 4.22, p.y + 4.3, 1, 1.6, 0xeaf4ff);
  neonText(k.glow, f.at, 'SOL COAST INTERNATIONAL', 0, p.y + 7.4, 2.3, 0.55, 0x6fd6ff);
  doorway(k, f.at, p.y, blue, 0xeaf4ff);
  for (const u of [-40, 40]) { doorway(k, (a, y, o) => f.at(a + u, y, o), p.y, blue, 0xeaf4ff); neonText(k.glow, f.at, u < 0 ? 'DEPARTURES' : 'ARRIVALS', u, p.y + 3.5, 0.6, 5.5, 0xffd23f); }
}

/** Sol Coast Arena: a white bowl wrapped in slanted fins under a ring roof. */
export function buildStadium(k: Kits, p: Plot): void {
  const n = 48, R = p.width / 2, at = (i: number, r: number, y: number): P3 => { const a = (i / n) * 6.2832; return [p.x + Math.sin(a) * r, y, p.z + Math.cos(a) * r]; }, y = p.y, h = p.height, hue = [0xff6b4a, 0x2fa79f, 0xffc145, 0xf08fb0];
  for (let i = 0; i < n; i++) {
    const open = i % 6 === 0;
    if (!open) k.solid.quad(at(i, R - 2, y), at(i + 1, R - 2, y), at(i + 1, R - 2, y + 4.6), at(i, R - 2, y + 4.6), 0xe9e2d2);
    else { k.room.quad(at(i, R - 2.6, y), at(i + 1, R - 2.6, y), at(i + 1, R - 2.6, y + 4), at(i, R - 2.6, y + 4), 0xffd9a0); k.solid.quad(at(i, R - 2, y + 4), at(i + 1, R - 2, y + 4), at(i + 1, R - 2, y + 4.6), at(i, R - 2, y + 4.6), hue[(i / 6) % 4]); }
    k.solid.quad(at(i, R - 2, y + 4.6), at(i + 1, R - 2, y + 4.6), at(i + 1, R, y + 5.2), at(i, R, y + 5.2), 0xd3ccbd);
    (i % 3 ? k.glass : k.room).quad(at(i, R - 1.2, y + 5.2), at(i + 1, R - 1.2, y + 5.2), at(i + 1, R - 1.2, y + h - 3), at(i, R - 1.2, y + h - 3), i % 3 ? 0x2b4a5a : 0xffd9a0);
    const c = at(i, R, y + 5.2), d = at(i + 1.6, R + 0.6, y + h - 1); k.solid.size = 2; k.solid.rod(c, d, 0.32, 0xfaf7f0, 6); k.solid.size = 0;
    for (const v of [9, 13, 17]) k.solid.quad(at(i, R - 0.9, y + v), at(i + 1, R - 0.9, y + v), at(i + 1, R - 0.9, y + v + 0.7), at(i, R - 0.9, y + v + 0.7), hue[(i >> 2) % 4], undefined, 2);
    k.solid.quad(at(i, R + 1.2, y + h - 1.6), at(i + 1, R + 1.2, y + h - 1.6), at(i + 1, R + 1.2, y + h), at(i, R + 1.2, y + h), 0xffffff); k.glow.quad(at(i, R + 1.26, y + h - 1), at(i + 1, R + 1.26, y + h - 1), at(i + 1, R + 1.26, y + h - 0.7), at(i, R + 1.26, y + h - 0.7), 0x6fe8ff);
    k.solid.quad(at(i, R + 1.2, y + h), at(i + 1, R + 1.2, y + h), at(i + 1, R * 0.56, y + h + 1.6), at(i, R * 0.56, y + h + 1.6), i % 2 ? 0xf1ede3 : 0xe3ded1); k.solid.quad(at(i + 1, R + 1.2, y + h - 1.6), at(i, R + 1.2, y + h - 1.6), at(i, R * 0.56, y + h + 1.2), at(i + 1, R * 0.56, y + h + 1.2), 0xcfc9bb); k.solid.quad(at(i + 1, R * 0.56, y + h + 1.2), at(i, R * 0.56, y + h + 1.2), at(i, R * 0.56, y + h + 1.6), at(i + 1, R * 0.56, y + h + 1.6), 0xffffff);
    for (let s = 0; s < 6; s++) { const r0 = R - 2.5 - s * 1.6, r1 = r0 - 1.6, v = y + h - 4 - s * 2.6; k.solid.quad(at(i + 1, r1, v - 2.6), at(i, r1, v - 2.6), at(i, r0, v), at(i + 1, r0, v), hue[(s + (i >> 2)) % 4], undefined, 2); }
  }
  k.solid.round(p.x, y - 0.1, p.z, R * 0.5, R * 0.5, 0.2, 0x5fae52, 40);
  for (let s = 0; s < 4; s++) { const a = face(blockOf(p, 0), s); neonText(k.glow, a.at, 'ARENA', 0, y + h + 0.6, 3.2, 0.9, 0xff5ca8); }
}

/** Airport control tower. */
export function buildControlTower(k: Kits, p: Plot): void {
  const y = p.y, h = p.height, b = blockOf({ ...p, height: 5 }, y + 5), rnd = seeded(p.id);
  for (let s = 0; s < 4; s++) { const { at, width } = face(b, s); storey(k, at, width, y, y + 5, y + 1.2, y + 3.6, spread(width, 2.2, 1.2), 0xf4f1ea, 0x2f6f95, rnd); slab(k.solid, at, -width / 2 - 0.3, width / 2 + 0.3, y + 4.8, y + 5.4, -0.3, 0.3, 0x2f6f95); }
  k.solid.box(b.x0, y + 5, b.z0, b.x1, y + 5.1, b.z1, 0xcfc9bb);
  for (let i = 0; i < 6; i++) k.solid.round(p.x, y + 5 + ((h - 13) * i) / 6, p.z, 3 - i * 0.12, 2.9 - i * 0.12, (h - 13) / 6, i % 2 ? 0xf08a4c : 0xfaf7f0, 24);
  const t = y + h - 8; k.solid.round(p.x, t, p.z, 2.4, 5.4, 2, 0xe9e2d2, 24); k.glass.round(p.x, t + 2, p.z, 5, 6, 3, 0x2b5a6e, 12); k.solid.round(p.x, t + 5, p.z, 6.5, 6.2, 0.6, 0xfaf7f0, 24);
  for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.2832; k.solid.rod([p.x + Math.sin(a) * 5.05, t + 2, p.z + Math.cos(a) * 5.05], [p.x + Math.sin(a) * 6.05, t + 5, p.z + Math.cos(a) * 6.05], 0.1, 0xfaf7f0, 5); }
  k.solid.round(p.x, t + 5.6, p.z, 0.2, 0.06, 6, 0xc7402f, 8); k.solid.ball(p.x + 1.6, t + 7, p.z, 1.1, 1.1, 1.1, 0xf4f1ea, 14); k.glow.ball(p.x, t + 11.7, p.z, 0.25, 0.25, 0.25, 0xff3b3b, 8);
}

export function buildFuelFarm(k: Kits, p: Plot): void {
  const b = blockOf(p, 0); k.solid.box(b.x0, p.y - 0.1, b.z0, b.x1, p.y + 0.5, b.z1, 0xb9b3a6);
  const spots: P2[] = [[-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25]];
  spots.forEach(([u, v], i) => { const x = p.x + u * p.width, z = p.z + v * p.depth; k.solid.round(x, p.y + 0.5, z, 3.3, 3.3, p.height - 1, 0xf7f5ee, 24); k.solid.round(x, p.y + p.height - 0.5, z, 3.3, 0.4, 0.9, 0xe3ded1, 24); k.solid.round(x, p.y + 2.6, z, 3.34, 3.34, 0.7, i % 3 ? 0xe5b32d : 0xd8533f, 24); });
  k.solid.rod([p.x, p.y + 1, b.z0 + 1], [p.x, p.y + 1, b.z1 - 1], 0.16, 0xd8533f); k.solid.rod([b.x0 + 1, p.y + 1, p.z], [b.x1 - 1, p.y + 1, p.z], 0.16, 0xd8533f);
}
