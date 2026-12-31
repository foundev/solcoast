import * as THREE from 'three';
import { ESTATE_FLOOR_Y as F, ESTATE_HOUSES, ESTATE_LOOT, ESTATE_LOTS, ESTATE_STEP_Y, ESTATE_VARIANT_BLOCKS, type EstateBlock, type EstateHouseLayout, type EstateLootKind, type EstateLot, estateMailboxPos } from '../world/cityData';
import { type Block, face, hipRoof, slab } from './facade';
import { hedge } from './fences';
import { buildShrub } from './garden';
import { type Cells, landAt } from './ground';
import { LOOT, homePiece } from './homeFurniture';
import { softDot } from './lamps';
import { type Kits, type P3, seeded } from './meshKit';
import { type Tone, CHROME, DARK, INK, WHITE, mix, pad, pose, within } from './props/core';
import { drawProp } from './props/index';
import { model } from './surfaces';

export type AlarmState = 'armed' | 'disabled' | 'tripped' | 'off';

export interface Estates {
  root: THREE.Group;
  setDoorOpen(id: string, open: boolean): void;
  setLootVisible(id: string, visible: boolean): void;
  setAlarm(lot: number, state: AlarmState): void;
  update(elapsed: number, x: number, z: number): void;
}

interface Style {
  wall: number; base: number; trim: number; frame: number; door: number; shutter: number | null;
  roof: 'hip' | 'gable' | 'flat'; tiles: readonly number[]; rise: number;
  porch: 'arch' | 'columns' | 'slab' | 'posts';
  drive: readonly number[];
  /** Rooms: living side, bedroom wing, floor boards. */
  paint: readonly [number, number]; boards: readonly number[]; tone: Tone;
}
const tone = (fabric: number, second: number, wood: number, metal: number, stone: number, accent: number): Tone => ({ fabric, second, wood, metal, stone, accent });
/** Six architects, so no two neighbours match. */
const STYLES: readonly Style[] = [
  { wall: 0xf6e2bd, base: 0xc98a63, trim: 0xfff6e4, frame: 0x6b3f2a, door: 0x7a3f26, shutter: 0x2a7f78, roof: 'hip', tiles: [0xc4603a, 0xb5522f, 0xd0714a, 0xa94a2c], rise: 2.6, porch: 'arch', drive: [0xc98a63, 0xbd7c56], paint: [0xfbeedb, 0xf4d9c0], boards: [0xa86b46, 0x9c6240, 0xb5784f], tone: tone(0xb7472a, 0xf2d4a2, 0x7d4b2e, 0xd8a94a, 0xefdcbb, 0x2a7f78) },
  { wall: 0xfafaf6, base: 0x3a4149, trim: 0x2e353c, frame: 0x22282e, door: 0xf0a52b, shutter: null, roof: 'flat', tiles: [0xf4f3ee], rise: 0, porch: 'slab', drive: [0xcfd3d2, 0xc3c8c8], paint: [0xffffff, 0xdfe9ea], boards: [0xd9c2a0, 0xcfb692, 0xe2cdae], tone: tone(0x35596a, 0xf0a52b, 0xc49a6c, 0x2e353c, 0xf4f3ee, 0xe4572e) },
  { wall: 0xffffff, base: 0x9f5f4c, trim: 0xffffff, frame: 0xffffff, door: 0xb23a48, shutter: 0x23405c, roof: 'gable', tiles: [0x5b6670, 0x525d67, 0x66717b], rise: 3, porch: 'columns', drive: [0x9f5f4c, 0x8f5342], paint: [0xe6eef2, 0xf3e6da], boards: [0x7a4a30, 0x6e4229, 0x865539], tone: tone(0x23405c, 0xf6efe0, 0x6e4632, 0xd8b45a, 0xfaf6ee, 0xb23a48) },
  { wall: 0xffc7a8, base: 0xffffff, trim: 0xffffff, frame: 0xffffff, door: 0x1fa3a0, shutter: 0xffffff, roof: 'hip', tiles: [0xe9eef0, 0xdbe3e6], rise: 2.2, porch: 'posts', drive: [0xf1e6d2, 0xe5d8c0], paint: [0xfff7ee, 0xc9ece8], boards: [0xe8d4b4, 0xdcc6a3, 0xf0dfc4], tone: tone(0x1fa3a0, 0xffd6c2, 0xe0c79c, 0xf5f1e8, 0xffffff, 0xff6f61) },
  { wall: 0xb9c7a4, base: 0x8a7a5c, trim: 0xf3ecd8, frame: 0xf3ecd8, door: 0xd98a2b, shutter: 0x5c4a34, roof: 'gable', tiles: [0x7a5a44, 0x6f503c, 0x86654d], rise: 1.7, porch: 'posts', drive: [0xd8cdbb, 0xcabda8], paint: [0xf5efdc, 0xe3ead2], boards: [0xb98a5a, 0xad7f50, 0xc59868], tone: tone(0x6b7f4c, 0xf0d9a8, 0x9a6238, 0xc98a3a, 0xf0e6cf, 0xd9672b) },
  { wall: 0xf7b9c6, base: 0xfffaf2, trim: 0xfffaf2, frame: 0x3f6f8a, door: 0x3f6f8a, shutter: null, roof: 'flat', tiles: [0xfffaf2], rise: 0, porch: 'columns', drive: [0xffffff, 0xf7b9c6], paint: [0xfff4f1, 0xd8e6f2], boards: [0x2f3b45, 0xf4f1ea], tone: tone(0xe8839c, 0xfff0f2, 0xf2e8da, 0xe0b04a, 0xfffaf2, 0x3f6f8a) },
];
export const styleOf = (i: number): Style => STYLES[(i + Math.floor(i / 6)) % 6];

const blockOf = (b: EstateBlock, y0 = 0, y1 = b.h): Block => ({ x0: b.x - b.w / 2, x1: b.x + b.w / 2, z0: b.z - b.d / 2, z1: b.z + b.d / 2, y0, y1 });

/** Pitched roof with a ridge along the longer side. */
function gableRoof(k: Kits, b: Block, rise: number, tiles: readonly number[], wall: number, trim: number): void {
  const long = b.x1 - b.x0 >= b.z1 - b.z0, over = 0.7, cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, half = (long ? b.z1 - b.z0 : b.x1 - b.x0) / 2, l0 = (long ? b.x0 : b.z0) - over, l1 = (long ? b.x1 : b.z1) + over, drop = (rise * over) / half;
  const at = (s: number, o: number, y: number): P3 => (long ? [s, y, cz + o] : [cx - o, y, s]), rows = 7, n = Math.round((l1 - l0) / 1.1);
  for (const side of [1, -1]) for (let r = 0; r < rows; r++) {
    const o0 = (half + over) * (1 - r / rows), o1 = (half + over) * (1 - (r + 1) / rows), y0 = b.y1 - drop + ((rise + drop) * r) / rows, y1 = b.y1 - drop + ((rise + drop) * (r + 1)) / rows;
    for (let i = 0; i < n; i++) { const s = l0 + ((l1 - l0) * i) / n, e = l0 + ((l1 - l0) * (i + 1)) / n, c = tiles[(i * 5 + r * 3) % tiles.length], q = [at(s, side * o0, y0 + 0.14), at(e, side * o0, y0 + 0.14), at(e, side * o1, y1 + 0.08), at(s, side * o1, y1 + 0.08)], f = [at(s, side * o0, y0 + 0.08), at(e, side * o0, y0 + 0.08), at(e, side * o0, y0 + 0.14), at(s, side * o0, y0 + 0.14)]; if (side < 0) { q.reverse(); f.reverse(); } k.solid.quad(q[0], q[1], q[2], q[3], c, c, 9); k.solid.quad(f[0], f[1], f[2], f[3], mix(c, 0, 0.3)); }
    const u = [at(l0, side * o0, y0), at(l1, side * o0, y0), at(l1, side * o1, y1), at(l0, side * o1, y1)]; if (side > 0) u.reverse(); k.solid.quad(u[0], u[1], u[2], u[3], trim, trim, 9);
  }
  for (const [s, e] of [[l0 + over, -1], [l1 - over, 1]]) { const t = [at(s, half, b.y1), at(s, -half, b.y1), at(s, 0, b.y1 + rise)]; if (e < 0) t.reverse(); k.solid.size = 9; k.solid.poly(t, wall); k.solid.size = 0; }
}

function roofOn(k: Kits, st: Style, b: EstateBlock, tower: boolean): void {
  const o = blockOf(b), over = 0.75, out: Block = { x0: o.x0 - over, x1: o.x1 + over, z0: o.z0 - over, z1: o.z1 + over, y0: o.y1 - 0.2, y1: o.y1 }, rise = st.rise * Math.min(1, Math.min(b.w, b.d) / 11);
  if (st.roof === 'flat') {
    k.solid.box(out.x0, o.y1 - 0.02, out.z0, out.x1, o.y1 + 0.3, out.z1, st.trim, 0xe4e6e2);
    if (b.w > 14) { k.solid.box(b.x - 3, o.y1 + 0.3, b.z - 2.5, b.x + 1.5, o.y1 + 1.5, b.z + 1.5, st.wall, 0xe4e6e2); for (let i = 0; i < 8; i++) k.glass.hexa([[b.x + 3 + (i % 4) * 1.15, o.y1 + 0.4, b.z + 1.2 - Math.floor(i / 4) * 2], [b.x + 4.05 + (i % 4) * 1.15, o.y1 + 0.4, b.z + 1.2 - Math.floor(i / 4) * 2], [b.x + 4.05 + (i % 4) * 1.15, o.y1 + 1, b.z - 0.4 - Math.floor(i / 4) * 2], [b.x + 3 + (i % 4) * 1.15, o.y1 + 1, b.z - 0.4 - Math.floor(i / 4) * 2]], [[b.x + 3 + (i % 4) * 1.15, o.y1 + 0.46, b.z + 1.2 - Math.floor(i / 4) * 2], [b.x + 4.05 + (i % 4) * 1.15, o.y1 + 0.46, b.z + 1.2 - Math.floor(i / 4) * 2], [b.x + 4.05 + (i % 4) * 1.15, o.y1 + 1.06, b.z - 0.4 - Math.floor(i / 4) * 2], [b.x + 3 + (i % 4) * 1.15, o.y1 + 1.06, b.z - 0.4 - Math.floor(i / 4) * 2]], 0x1f3a5c, 0x2b4f7c); }
    return;
  }
  if (st.roof === 'gable' && !tower) return gableRoof(k, o, rise, st.tiles, st.wall, st.trim);
  k.solid.box(out.x0, out.y0, out.z0, out.x1, out.y1, out.z1, st.trim);
  hipRoof(k.solid, out, tower ? 3 : rise, st.tiles);
}

/** Upstairs window: frame, sill, panes and shutters laid on the wall. */
function sash(k: Kits, at: (u: number, y: number, o: number) => P3, u: number, y: number, w: number, h: number, st: Style, lit: boolean): void {
  slab(k.solid, at, u - w / 2 - 0.09, u + w / 2 + 0.09, y - 0.09, y + h + 0.09, 0.15, 0.2, st.frame);
  (lit ? k.room : k.glass).quad(at(u - w / 2, y, 0.21), at(u + w / 2, y, 0.21), at(u + w / 2, y + h, 0.21), at(u - w / 2, y + h, 0.21), lit ? 0xffd9a0 : 0x35596a);
  slab(k.solid, at, u - 0.03, u + 0.03, y, y + h, 0.2, 0.24, st.frame); slab(k.solid, at, u - w / 2, u + w / 2, y + h * 0.55 - 0.025, y + h * 0.55 + 0.025, 0.2, 0.24, st.frame); slab(k.solid, at, u - w / 2 - 0.15, u + w / 2 + 0.15, y - 0.17, y - 0.08, 0.15, 0.32, st.trim);
  if (st.shutter) for (const s of [-1, 1]) for (let i = 0; i < 7; i++) slab(k.solid, at, u + s * (w / 2 + 0.36) - 0.23, u + s * (w / 2 + 0.36) + 0.23, y + (i * h) / 7 + 0.015, y + ((i + 1) * h) / 7 - 0.015, 0.15, 0.2, st.shutter);
}

function drawHouse(k: Kits, lot: EstateLot, h: EstateHouseLayout, st: Style): void {
  const blocks = ESTATE_VARIANT_BLOCKS[lot.variant], [M, W, G] = blocks, tower = lot.variant === 2, s = k.solid, rnd = seeded(h.address), holds = (b: EstateBlock, x: number, z: number) => Math.abs(x - b.x) < b.w / 2 && Math.abs(z - b.z) < b.d / 2, inside = (x: number, z: number) => blocks.find((b) => holds(b, x, z));
  // Walls: the street sees one colour, each room another.
  for (const b of h.shellBoxes) {
    const along = b.w > b.d, long = along ? b.w : b.d;
    s.box(b.x - b.w / 2, b.y0, b.z - b.d / 2, b.x + b.w / 2, b.y1, b.z + b.d / 2, st.wall);
    for (const e of [-1, 1]) {
      const room = inside(b.x + (along ? 0 : e * 0.5), b.z + (along ? e * 0.5 : 0)), o = 0.15 * e;
      if (!room) { if (b.y0 < 0.1) { const q = 0.21 * e, lo = Math.min(o, q), hi = Math.max(o, q); if (along) s.box(b.x - long / 2, 0, b.z + lo, b.x + long / 2, Math.min(b.y1, 0.55), b.z + hi, st.base); else s.box(b.x + lo, 0, b.z - long / 2, b.x + hi, Math.min(b.y1, 0.55), b.z + long / 2, st.base); } continue; }
      const top = Math.min(b.y1, 3.6), p = 0.165 * e, lo = Math.min(o, p), hi = Math.max(o, p), c = room === G ? 0xe2e4e0 : room === W && !tower ? st.paint[1] : st.paint[0];
      if (b.y0 >= top) continue;
      if (along) s.box(b.x - long / 2, Math.max(F, b.y0), b.z + lo, b.x + long / 2, top, b.z + hi, c); else s.box(b.x + lo, Math.max(F, b.y0), b.z - long / 2, b.x + hi, top, b.z + long / 2, c);
      if (b.y0 < 0.1 && room !== G) { const q = 0.185 * e, l2 = Math.min(p, q), h2 = Math.max(p, q); if (along) s.box(b.x - long / 2, F, b.z + l2, b.x + long / 2, F + 0.14, b.z + h2, st.trim); else s.box(b.x + l2, F, b.z - long / 2, b.x + h2, F + 0.14, b.z + long / 2, st.trim); }
    }
  }
  for (const b of h.partitionBoxes) { s.box(b.x - b.w / 2, b.y0, b.z - b.d / 2, b.x + b.w / 2, b.y1, b.z + b.d / 2, st.paint[0]); s.box(b.x - b.w / 2 - 0.015, b.y0, b.z - b.d / 2 - 0.015, b.x + b.w / 2 + 0.015, b.y0 + 0.14, b.z + b.d / 2 + 0.015, st.trim); }
  // Floors.
  h.floors.forEach((f, i) => {
    const x0 = f.x - f.w / 2, z0 = f.z - f.d / 2; s.box(x0, -0.3, z0, f.x + f.w / 2, F - 0.012, f.z + f.d / 2, i === 2 ? 0xb9b6ad : st.boards[0]);
    s.size = 0.6;
    if (i === 2) { const n = Math.round(f.w / 0.9), m = Math.round(f.d / 0.9); for (let a = 0; a < n; a++) for (let b = 0; b < m; b++) if ((a + b) % 2) s.quad([x0 + (a * f.w) / n, F, z0 + ((b + 1) * f.d) / m], [x0 + ((a + 1) * f.w) / n, F, z0 + ((b + 1) * f.d) / m], [x0 + ((a + 1) * f.w) / n, F, z0 + (b * f.d) / m], [x0 + (a * f.w) / n, F, z0 + (b * f.d) / m], 0x8f8d86); }
    else { const n = Math.round(f.d / 0.24); for (let b = 0; b < n; b++) { let x = x0 - ((b * 0.7) % 2); while (x < f.x + f.w / 2) { const e = Math.min(f.x + f.w / 2, x + 2), a = Math.max(x0, x); s.quad([a + 0.006, F, z0 + ((b + 1) * f.d) / n - 0.006], [e - 0.006, F, z0 + ((b + 1) * f.d) / n - 0.006], [e - 0.006, F, z0 + (b * f.d) / n + 0.006], [a + 0.006, F, z0 + (b * f.d) / n + 0.006], st.boards[Math.floor(rnd() * st.boards.length)]); x += 2; } } }
    s.size = 0;
  });
  for (const c of [...h.ceilings, ...(tower ? [{ x: W.x, z: W.z + 1, w: W.w - 0.3, d: W.d - 1.8, y: 3.54 }] : [])]) s.box(c.x - c.w / 2, c.y, c.z - c.d / 2, c.x + c.w / 2, c.y + 0.12, c.z + c.d / 2, 0xfdfbf6);
  // Ground-floor windows, see-through.
  for (const p of h.glassPanes) {
    const home = blocks.find((b) => (p.axis === 'x' ? Math.abs(Math.abs(p.z - b.z) - b.d / 2) < 0.02 && Math.abs(p.x - b.x) < b.w / 2 : Math.abs(Math.abs(p.x - b.x) - b.w / 2) < 0.02 && Math.abs(p.z - b.z) < b.d / 2)) ?? M, e = p.axis === 'x' ? Math.sign(p.z - home.z) : Math.sign(p.x - home.x), yaw = p.axis === 'x' ? (e > 0 ? 0 : Math.PI) : (e * Math.PI) / 2, w = p.w / 2, t = 0.06;
    within(k, pose(p.x, 0, p.z, yaw), () => {
      k.clear.quad([-w, p.y0, 0.02], [w, p.y0, 0.02], [w, p.y1, 0.02], [-w, p.y1, 0.02], 0xcfeef2);
      for (const [a, b, c, d] of [[-w, w, p.y0, p.y0 + t], [-w, w, p.y1 - t, p.y1], [-w, -w + t, p.y0, p.y1], [w - t, w, p.y0, p.y1], [-0.025, 0.025, p.y0, p.y1], [-w, w, p.y0 + (p.y1 - p.y0) * 0.6, p.y0 + (p.y1 - p.y0) * 0.6 + 0.04]]) s.box(a, c, -0.05, b, d, 0.07, st.frame);
      s.box(-w - 0.14, p.y0 - 0.1, 0.1, w + 0.14, p.y0, 0.28, st.trim);
      if (st.shutter && home !== G) for (const q of [-1, 1]) for (let i = 0; i < 7; i++) { const y = p.y0 + ((p.y1 - p.y0) * i) / 7; s.box(q * (w + 0.3) - 0.22, y + 0.012, 0.15, q * (w + 0.3) + 0.22, y + (p.y1 - p.y0) / 7 - 0.012, 0.2, st.shutter); }
      if (!st.shutter && home !== G) { s.box(-w - 0.1, p.y1, 0.1, w + 0.1, p.y1 + 0.12, 0.6, st.trim); }
      for (const q of [-1, 1]) for (let i = 0; i < 3; i++) s.box(q * (w - 0.06 - i * 0.07) - 0.03, p.y0 - 0.1, -0.24 - (i % 2) * 0.03, q * (w - 0.06 - i * 0.07) + 0.03, p.y1 + 0.1, -0.2, st.tone.second);
    });
  }
  // Upstairs.
  const upper = (b: EstateBlock, side: number, y: number, tall: number, gap = 3.6) => { const { at, width } = face(blockOf(b), side), n = Math.max(1, Math.floor((width - 1.6) / gap)); for (let i = 0; i < n; i++) sash(k, at, (i - (n - 1) / 2) * ((width - 1.6) / n), y, 1.25, tall, st, rnd() < 0.35); };
  if (M.h > 6) for (const side of [0, 2]) upper(M, side, 4.5, 1.55);
  if (W.h > 5 && !tower) for (const side of [0, 2, 3]) upper(W, side, 4.0 - 0.5, 1.2, 4);
  if (tower) for (const side of [0, 1, 2, 3]) for (const y of side === 0 ? [4.6, 7.4] : [7.4]) upper(W, side, y, 1.5, 2.4);
  // String course between the floors and under the eaves.
  for (const b of blocks) for (let side = 0; side < 4; side++) { const { at, width } = face(blockOf(b), side); if (st.roof !== 'flat') slab(s, at, -width / 2 - 0.26, width / 2 + 0.26, b.h - 0.32, b.h - 0.06, 0.14, 0.26, st.trim); if (b.h > 6 && (side % 2 === 0 || b === W)) slab(s, at, -width / 2 - 0.24, width / 2 + 0.24, 3.75, 3.95, 0.14, 0.24, st.trim); }
  blocks.forEach((b, i) => roofOn(k, st, b, tower && i === 1));
  if (st.roof !== 'flat') { const x = M.x + M.w * 0.3, z = M.z - M.d * 0.22, y = M.h + st.rise * 0.4; s.box(x - 0.5, y, z - 0.5, x + 0.5, M.h + st.rise + 0.9, z + 0.5, st.base); s.box(x - 0.62, M.h + st.rise + 0.9, z - 0.62, x + 0.62, M.h + st.rise + 1.05, z + 0.62, st.trim); }

  // Porch and steps.
  const door = h.doors[0], z0 = door.cz + 0.15, z1 = door.cz + 3, back = h.doors[2], cx = door.cx, tiles = 9;
  s.box(cx - 3.4, -0.3, z0, cx + 3.4, F, z1, st.base, st.drive[1]); s.box(cx - 3, -0.3, z1, cx + 3, ESTATE_STEP_Y, z1 + 1.3, st.base, st.drive[0]);
  for (let i = 0; i < tiles; i++) for (let j = 0; j < 4; j++) if ((i + j) % 2) { const a = 6.8 / tiles, b = (z1 - z0) / 4; s.quad([cx - 3.4 + i * a, F + 0.004, z0 + (j + 1) * b], [cx - 3.4 + (i + 1) * a, F + 0.004, z0 + (j + 1) * b], [cx - 3.4 + (i + 1) * a, F + 0.004, z0 + j * b], [cx - 3.4 + i * a, F + 0.004, z0 + j * b], st.drive[0]); }
  s.box(back.cx - 1.7, -0.3, back.cz - 1.3, back.cx + 1.7, ESTATE_STEP_Y, back.cz, st.base);
  const py = 3.35;
  if (st.porch === 'columns') { for (const x of [-3.05, -1.35, 1.35, 3.05]) { s.box(cx + x - 0.3, F, z1 - 0.62, cx + x + 0.3, F + 0.18, z1 - 0.02, st.trim); s.round(cx + x, F + 0.18, z1 - 0.32, 0.22, 0.18, py - F - 0.38, st.trim, 18); s.box(cx + x - 0.28, py - 0.2, z1 - 0.6, cx + x + 0.28, py, z1 - 0.04, st.trim); } s.box(cx - 3.55, py, z0, cx + 3.55, py + 0.4, z1 + 0.05, st.trim); if (st.roof === 'gable') gableRoof(k, { x0: cx - 3.4, x1: cx + 3.4, z0: z0 - 1, z1, y0: py, y1: py + 0.4 }, 1.1, st.tiles, st.trim, st.trim); }
  else if (st.porch === 'arch') { for (const x of [-3.05, 3.05]) { s.box(cx + x - 0.3, F, z1 - 0.6, cx + x + 0.3, py, z1, st.wall); s.box(cx + x - 0.36, F, z1 - 0.66, cx + x + 0.36, F + 0.5, z1 + 0.05, st.base); } for (let i = 0; i < 14; i++) { const p = (j: number) => { const a = (j / 14) * Math.PI; return [cx - Math.cos(a) * 2.75, 1.9 + Math.sin(a) * 1.25] as const; }, [ax, ay] = p(i), [bx, by] = p(i + 1); s.hexa([[ax, ay, z1], [bx, by, z1], [bx, by, z1 - 0.5], [ax, ay, z1 - 0.5]], [[ax, py, z1], [bx, py, z1], [bx, py, z1 - 0.5], [ax, py, z1 - 0.5]], st.wall); } const b: Block = { x0: cx - 3.7, x1: cx + 3.7, z0: z0 - 1, z1: z1 + 0.35, y0: py, y1: py + 0.22 }; s.box(b.x0, py, z0, b.x1, py + 0.22, b.z1, st.trim); hipRoof(s, b, 1.1, st.tiles); }
  else if (st.porch === 'slab') { s.box(cx - 3.9, py, z0, cx + 3.4, py + 0.28, z1 + 0.4, st.trim); s.box(cx - 3.4, F, z0, cx - 3.15, py, z1, st.door); for (let i = 0; i < 6; i++) k.glow.box(cx - 2.6 + i, py - 0.02, z1 - 0.3, cx - 2.4 + i, py, z1 - 0.1, 0xffeccb); }
  else { for (const x of [-3.1, 3.1]) { s.box(cx + x - 0.1, F, z1 - 0.2, cx + x + 0.1, py, z1, st.trim); for (const q of [-1, 1]) s.rod([cx + x, py - 0.6, z1 - 0.1], [cx + x + q * 0.5, py - 0.05, z1 - 0.1], 0.05, st.trim, 6); s.box(cx + x - 0.04, F + 0.75, z0, cx + x + 0.04, F + 0.83, z1, st.trim); for (let i = 1; i < 10; i++) s.box(cx + x - 0.025, F, z0 + (i * (z1 - z0)) / 10 - 0.025, cx + x + 0.025, F + 0.76, z0 + (i * (z1 - z0)) / 10 + 0.025, st.trim); } s.hexa([[cx - 3.6, py - 0.02, z1 + 0.35], [cx + 3.6, py - 0.02, z1 + 0.35], [cx + 3.6, py + 0.6, z0], [cx - 3.6, py + 0.6, z0]], [[cx - 3.6, py + 0.1, z1 + 0.35], [cx + 3.6, py + 0.1, z1 + 0.35], [cx + 3.6, py + 0.75, z0], [cx - 3.6, py + 0.75, z0]], st.trim, st.tiles[0]); }
  for (const q of [-1, 1]) { const x = cx + q * 1.25; k.glow.round(x, 2.05, door.cz + 0.26, 0.09, 0.07, 0.26, 0xffdf9f, 10); s.round(x, 2.31, door.cz + 0.26, 0.11, 0.02, 0.1, DARK, 10); s.round(x, 1.98, door.cz + 0.26, 0.04, 0.09, 0.07, DARK, 10); }
  k.pool.halo(cx, F + 0.03, z1 - 1, 4, 0xffc27a);
  for (const q of [-1, 1]) { s.box(cx + q * 1.02 - 0.08, F, door.cz - 0.16, cx + q * 1.02 + 0.08, 2.75, door.cz + 0.22, st.trim); } s.box(cx - 1.1, 2.68, door.cz - 0.16, cx + 1.1, 2.84, door.cz + 0.22, st.trim);
  s.box(G.x - 4.8, 0, G.z + G.d / 2 + 0.15, G.x - 4.66, 2.86, G.z + G.d / 2 + 0.24, st.trim); s.box(G.x + 4.66, 0, G.z + G.d / 2 + 0.15, G.x + 4.8, 2.86, G.z + G.d / 2 + 0.24, st.trim); s.box(G.x - 4.8, 2.74, G.z + G.d / 2 + 0.15, G.x + 4.8, 2.9, G.z + G.d / 2 + 0.24, st.trim);

  // Furniture.
  for (const f of h.furniture) {
    if (f.kind === 'chandelier') { drawProp(k, 'chandelier', f.x, Math.min(M.h - 0.4, 3.55), f.z, 0, 0.8, st.tone); k.solid.rod([f.x, 3.55, f.z], [f.x, 3.4, f.z], 0.012, st.tone.metal, 5); continue; }
    const bed = f.kind === 'bed', side = f.axis === 'z' && !bed, yaw = bed ? 0 : side ? (f.face * Math.PI) / 2 : f.face > 0 ? 0 : Math.PI, on = f.kind === 'tv' ? F + 0.55 : f.kind === 'wineRack' ? F + 0.95 : F;
    within(k, pose(f.x, on, f.z, yaw), () => homePiece(k, f.kind, side ? f.d : f.w, side ? f.w : f.d, st.tone));
  }
  for (const d of h.wallDecor) within(k, pose(d.x - 0.02, d.y, d.z, d.axis === 'z' ? -Math.PI / 2 : 0), () => { pad(s, -d.w / 2 - 0.05, -d.h / 2 - 0.05, 0, d.w / 2 + 0.05, d.h / 2 + 0.05, 0.04, st.tone.metal, 0.02); k.glass.quad([-d.w / 2, -d.h / 2, 0.045], [d.w / 2, -d.h / 2, 0.045], [d.w / 2, d.h / 2, 0.045], [-d.w / 2, d.h / 2, 0.045], 0xbfd3da); });
  // Alarm keypad and the note with its code.
  pad(s, h.alarmPanel.x - 0.12, F + 1.25, h.alarmPanel.z - 0.05, h.alarmPanel.x + 0.12, F + 1.6, h.alarmPanel.z + 0.02, WHITE, 0.015);
  for (let i = 0; i < 12; i++) s.box(h.alarmPanel.x - 0.07 + (i % 3) * 0.055, F + 1.29 + Math.floor(i / 3) * 0.045, h.alarmPanel.z - 0.058, h.alarmPanel.x - 0.035 + (i % 3) * 0.055, F + 1.32 + Math.floor(i / 3) * 0.045, h.alarmPanel.z - 0.048, 0x8f9aa3);
  const n = h.alarmNote; within(k, pose(n.x, n.y, n.z, 0.3), () => { if (n.kind === 'fridgeDoor') s.box(-0.012, -0.07, -0.06, -0.006, 0.07, 0.06, 0xffe04a); else { s.box(-0.07, 0, -0.07, 0.07, 0.006, 0.07, 0xffe04a); for (let i = 0; i < 3; i++) s.box(-0.045, 0.006, -0.04 + i * 0.03, 0.03, 0.0075, -0.03 + i * 0.03, INK); } });
}

function drawYard(k: Kits, lot: EstateLot, h: EstateHouseLayout, st: Style, i: number): void {
  const [M, , G] = ESTATE_VARIANT_BLOCKS[lot.variant], s = k.solid, street = Math.abs(lot.streetZ - lot.z) - 6, gz = G.z + G.d / 2 + 0.2, d = h.doors[0], pz = d.cz + 4.3;
  const paved = (x0: number, x1: number, z0: number, z1: number, a: number) => { const n = Math.max(1, Math.round((x1 - x0) / a)), m = Math.max(1, Math.round((z1 - z0) / a)), u = (x1 - x0) / n, v = (z1 - z0) / m; for (let p = 0; p < n; p++) for (let q = 0; q < m; q++) s.quad([x0 + p * u, 0.07, z0 + (q + 1) * v], [x0 + (p + 1) * u, 0.07, z0 + (q + 1) * v], [x0 + (p + 1) * u, 0.07, z0 + q * v], [x0 + p * u, 0.07, z0 + q * v], st.drive[(p + q) % 2], undefined, 9); };
  paved(G.x - 4.6, G.x + 4.6, gz, street, 1.15); paved(d.cx - 1.3, d.cx + 1.3, pz, street, 0.65);
  for (const x of [-4.72, 4.72]) s.box(G.x + x - 0.1, 0, gz, G.x + x + 0.1, 0.11, street, st.trim);
  for (const [a, b] of [[-23, M.x - 1.9], [M.x + 1.9, G.x - 4.2 - 0.9], [G.x + 5.1, 23]]) if (b - a > 1) hedge(s, a, 16.5, b, 16.5, 0, 1.05, 0.6);
  for (const x of [-22.5, 22.5]) hedge(s, x, 2 - 15, x, 2 + 15, 0, 1.05, 0.6);
  for (let q = 0; q < 7; q++) { const x = M.x + (q % 2 ? 1 : -1) * (3.9 + Math.floor(q / 2) * 1.2); if (Math.abs(x - G.x) > 5.4 && Math.abs(x) < M.w / 2 - 0.4) buildShrub(k, `yard${i}${q}`, x, 0, M.z + M.d / 2 + 0.8, 0.45); }
  if (lot.hasPool) {
    const x = M.x - 2, z = M.z - M.d / 2 - 5.2, water = [0x3fd0dc, 0x57dbe2, 0x34c3d2];
    s.box(x - 7.6, -0.2, z - 4.6, x + 7.6, 0.1, z + 4.4, mix(st.drive[0], 0xffffff, 0.35)); for (const [a, b, c, e] of [[-6.1, 6.1, -3.3, -2.8], [-6.1, 6.1, 2.8, 3.3], [-6.1, -5.6, -2.8, 2.8], [5.6, 6.1, -2.8, 2.8]]) s.box(x + a, 0, z + c, x + b, 0.32, z + e, 0xfaf7ee);
    for (let p = 0; p < 14; p++) for (let q = 0; q < 7; q++) k.glass.quad([x - 5.6 + p * 0.8, 0.24, z - 2.8 + (q + 1) * 0.8], [x - 4.8 + p * 0.8, 0.24, z - 2.8 + (q + 1) * 0.8], [x - 4.8 + p * 0.8, 0.24, z - 2.8 + q * 0.8], [x - 5.6 + p * 0.8, 0.24, z - 2.8 + q * 0.8], water[(p * 2 + q * 3) % 3]);
    for (const q of [-0.3, 0.3]) { s.rod([x - 5.9, 0.3, z + q], [x - 5.9, 1.05, z + q], 0.025, CHROME); s.rod([x - 5.9, 1.05, z + q], [x - 5.2, 0.95, z + q], 0.025, CHROME); s.rod([x - 5.2, 0.95, z + q], [x - 5.2, 0.1, z + q], 0.025, CHROME); }
  } else { // A shaded patio instead of a pool.
    const x = M.x + 2.5, z = M.z - M.d / 2 - 4; s.box(x - 3, -0.2, z - 2.4, x + 3, 0.1, z + 2.4, st.drive[0]); drawProp(k, 'prop_terrace_patio', x, 0.1, z, 0, 1, st.tone);
  }
  const ac = M.z + (lot.variant === 2 ? 2 : 3.8), ax = -M.w / 2 - 0.35; pad(s, ax - 0.3, 0.05, ac - 0.65, ax + 0.18, 0.95, ac + 0.65, 0xe4e6e2, 0.03); for (let q = 0; q < 7; q++) s.box(ax - 0.31, 0.15 + q * 0.11, ac - 0.55, ax - 0.29, 0.2 + q * 0.11, ac + 0.55, 0x9aa4a8);
}

const LEAF = 0.95, PANEL = 0.69, PANELS = 4;

export function raiseEstates(standing: Cells): Estates {
  const root = new THREE.Group(), lots: { x: number; z: number; group: THREE.Group; loot: THREE.Group }[] = [], doors = new Map<string, { open: number; want: number; move: (t: number) => void }>(), loot = new Map<string, THREE.Object3D>();
  root.name = 'estates';
  const lamp = { armed: new THREE.MeshBasicMaterial({ color: 0xff4338 }), disabled: new THREE.MeshBasicMaterial({ color: 0x35e07a }), tripped: new THREE.MeshBasicMaterial({ color: 0xff2a1f }), off: new THREE.MeshBasicMaterial({ color: 0x3a4149 }) }, flare = new THREE.SpriteMaterial({ map: softDot(0), color: 0xff3a2a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), bead = new THREE.SphereGeometry(0.03, 8, 6), dome = new THREE.SphereGeometry(0.16, 14, 8, 0, 6.2832, 0, 1.5708);
  const alarms: { state: AlarmState; led: THREE.Mesh; strobe: THREE.Mesh; glow: THREE.Sprite }[] = [];
  const pieces = new Map<EstateLootKind, THREE.Group>();
  const y = (lot: EstateLot) => landAt(lot.x, lot.z);

  ESTATE_LOTS.forEach((lot, i) => {
    const k = standing.at(lot.x, lot.z), h = ESTATE_HOUSES[i], st = styleOf(i), yaw = lot.facing > 0 ? 0 : Math.PI, base = y(lot);
    within(k, pose(lot.x, base, lot.z, yaw), () => { drawHouse(k, lot, h, st); drawYard(k, lot, h, st, i); });
    const mail = estateMailboxPos(lot); within(k, pose(mail.x, landAt(mail.x, mail.z), mail.z, yaw), () => { k.solid.box(-0.07, 0, -0.07, 0.07, 1.05, 0.07, st.trim); pad(k.solid, -0.14, 1.05, -0.3, 0.14, 1.32, 0.3, st.door, 0.06); k.solid.box(0.14, 1.2, -0.05, 0.16, 1.45, 0.0, 0xe4572e); k.solid.box(0.14, 1.36, -0.05, 0.16, 1.46, 0.12, 0xe4572e); });

    const group = new THREE.Group(), goods = new THREE.Group(); group.position.set(lot.x, base, lot.z); group.rotation.y = yaw; root.add(group, goods);
    for (const d of h.doors) {
      const color = d.kind === 'back' ? st.frame === 0xffffff ? st.door : st.frame : st.door;
      if (d.kind === 'garage') {
        const parts = Array.from({ length: PANELS }, () => { const g = model((q) => { q.solid.box(-d.w / 2 + 0.03, -PANEL / 2, -0.04, d.w / 2 - 0.03, PANEL / 2 - 0.012, 0.03, mix(st.trim, 0xffffff, st.roof === 'flat' ? 0.05 : 0.4)); for (let j = 0; j < 8; j++) for (const e of [-1, 1]) q.solid.box(-d.w / 2 + 0.2 + j * 1.14, -PANEL / 2 + 0.1, e > 0 ? 0.03 : -0.055, -d.w / 2 + 1.2 + j * 1.14, PANEL / 2 - 0.1, e > 0 ? 0.045 : -0.04, mix(st.trim, 0x8f9aa3, 0.18)); }); group.add(g); return g; });
        const move = (t: number) => parts.forEach((g, j) => { const c = PANEL * (j + 0.5) + t * (PANEL * PANELS), rise = Math.min(c, 2.72), away = Math.max(0, c - 2.72); g.position.set(d.cx, rise, d.cz - 0.05 - away); g.rotation.x = -Math.min(1, Math.max(0, (c - 2.45) / 0.5)) * 1.5708; });
        move(0); doors.set(d.id, { open: 0, want: 0, move });
        continue;
      }
      const wide = d.kind === 'front', sides = wide ? [-1, 1] : [-1], w = wide ? LEAF : d.w;
      const leaves = sides.map((s) => { const g = model((q) => { q.solid.box(0.01, F + 0.01, -0.035, w - 0.01, 2.67, 0.035, color); for (const e of [-1, 1]) { for (const [a, b] of [[0.2, 0.95], [1.1, 2.45]]) { if (!wide && a > 1) q.clear.box(0.18, F + a, -0.01, w - 0.18, b, 0.01, 0xcfeef2); else q.solid.box(0.14, F + a, e * 0.035 - 0.012, w - 0.14, b, e * 0.035 + 0.012, mix(color, 0xffffff, 0.18)); } q.glass.rod([w - 0.11, 1.0, e * 0.05], [w - 0.11, 1.35, e * 0.05], 0.018, 0xe8c56a, 8); } }); g.scale.x = s < 0 ? 1 : -1; const hinge = new THREE.Group(); hinge.position.set(d.cx + (s * d.w) / 2, 0, d.cz); hinge.add(g); group.add(hinge); return { hinge, s }; });
      const swing = d.kind === 'back' ? -1 : 1, move = (t: number) => leaves.forEach(({ hinge, s }) => { hinge.rotation.y = -s * swing * t * 1.75; });
      move(0); doors.set(d.id, { open: 0, want: 0, move });
    }
    const led = new THREE.Mesh(bead, lamp.off); led.position.set(h.alarmPanel.x + 0.07, F + 1.55, h.alarmPanel.z - 0.055);
    const strobe = new THREE.Mesh(dome, lamp.off), G = ESTATE_VARIANT_BLOCKS[lot.variant][2]; strobe.position.set(G.x, 3.1, G.z + G.d / 2 + 0.3); const glow = new THREE.Sprite(flare); glow.scale.setScalar(4); glow.position.copy(strobe.position); glow.visible = false;
    group.add(led, strobe, glow);
    alarms.push({ state: 'off', led, strobe, glow });
    for (const item of ESTATE_LOOT) {
      if (item.lotIndex !== i) continue;
      let g = pieces.get(item.kind); if (!g) pieces.set(item.kind, (g = model(LOOT[item.kind])));
      const m = g.clone(); m.position.set(item.x, base + item.y, item.z); m.rotation.y = yaw + (item.axis === 'z' ? Math.PI / 2 : 0); goods.add(m); loot.set(item.id, m);
    }
    lots.push({ x: lot.x, z: lot.z, group, loot: goods });
  });

  let last = 0;
  return {
    root,
    setDoorOpen(id, open) { const d = doors.get(id); if (d) d.want = open ? 1 : 0; },
    setLootVisible(id, visible) { const m = loot.get(id); if (m) m.visible = visible; },
    setAlarm(lot, state) { const a = alarms[lot]; if (!a) return; a.state = state; a.led.material = lamp[state]; a.strobe.material = state === 'tripped' ? lamp.tripped : lamp.off; },
    update(elapsed, x, z) {
      const dt = Math.min(0.1, Math.max(0, elapsed - last)); last = elapsed;
      for (const l of lots) { const d = Math.hypot(l.x - x, l.z - z); l.group.visible = d < 240; l.loot.visible = d < 55; }
      for (const d of doors.values()) if (d.open !== d.want) { d.open = d.want > d.open ? Math.min(1, d.open + dt * 1.6) : Math.max(0, d.open - dt * 1.6); d.move(d.open * d.open * (3 - 2 * d.open)); }
      const on = Math.sin(elapsed * 11) > 0; for (const a of alarms) { a.glow.visible = a.state === 'tripped' && on; if (a.state === 'tripped') a.led.visible = on; else a.led.visible = true; }
    },
  };
}
