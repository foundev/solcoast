import * as THREE from 'three';
import { ARENA_CENTRE, ARENA_FRONT_DOOR, ARENA_GROUND as G, ARENA_HALL, CAR_PARKS, GARAGE, GARAGE_COLUMNS, GARAGE_FOOT_GATE, GARAGE_GATES, GARAGE_MIDDLE_Z, GARAGE_RAMPS, GARAGE_ROOF, GARAGE_STAIR, GATE_BOOTHS, GATE_HALF, LAWN_TREES, LOT_DRIVES, LOT_ISLANDS, PARKING, PLAZA, RAMP_HALF, STAGE_DOOR, STALLS, TRUCK_YARD, YARD_FENCES, YARD_TRUCKS, deckY, type Area } from '../world/arenaSite';
import { type LawnRect, subtractRects } from '../world/landscaping';
import { hedge, wireFence } from './fences';
import { buildShrub } from './garden';
import type { Cells } from './ground';
import { neonText } from './lettering';
import { type Kits, type P3, newKits, seeded } from './meshKit';
import { buildTree } from './neighborhoods';
import { DARK, INK, STEEL, WHITE, mix, pad, pose, within } from './props/core';
import type { RoomLight } from './rooms';
import { meshesOf } from './surfaces';

const CREAM = 0xf7f0e0, SAND = 0xe6d8bd, TAR = 0x565a60, PAINT = 0xf3efe4, CORAL = 0xff6f5e, TEAL = 0x1f9fb0, SUN = 0xffc145, PINK = 0xff5ca8;
/** One colour per garage level, so people find their car again. */
export const LEVEL_COLORS = [0x1f9fb0, 0xffb52e, 0xff6f5e, 0x7a5bd0, 0x3fa65c];

// ─── The hall ───────────────────────────────────────────────────────────────
interface Stop { x: number; z: number; nx: number; nz: number }
/** Points along a rounded rectangle, evenly spaced and starting in the middle of the east side. */
function ring(hx: number, hz: number, r: number, n: number): Stop[] {
  const sx = hx - r, sz = hz - r, arc = (Math.PI / 2) * r, total = 4 * (sx + sz + arc), out: Stop[] = [];
  const c = ARENA_CENTRE, turn = (cx: number, cz: number, from: number, s: number): Stop => { const a = from + s / r; return { x: cx + Math.cos(a) * r, z: cz + Math.sin(a) * r, nx: Math.cos(a), nz: Math.sin(a) }; };
  for (let i = 0; i < n; i++) {
    let s = (i / n) * total;
    const step = (l: number): boolean => { if (s < l) return true; s -= l; return false; };
    let p: Stop;
    if (step(sz)) p = { x: hx, z: s, nx: 1, nz: 0 };
    else if (step(arc)) p = turn(sx, sz, 0, s);
    else if (step(2 * sx)) p = { x: sx - s, z: hz, nx: 0, nz: 1 };
    else if (step(arc)) p = turn(-sx, sz, Math.PI / 2, s);
    else if (step(2 * sz)) p = { x: -hx, z: sz - s, nx: -1, nz: 0 };
    else if (step(arc)) p = turn(-sx, -sz, Math.PI, s);
    else if (step(2 * sx)) p = { x: -sx + s, z: -hz, nx: 0, nz: -1 };
    else if (step(arc)) p = turn(sx, -sz, Math.PI * 1.5, s);
    else p = { x: hx, z: -sz + s, nx: 1, nz: 0 };
    out.push({ x: c.x + p.x, z: c.z + p.z, nx: p.nx, nz: p.nz });
  }
  return out;
}

const SUNSET = [0x17607a, 0x1f9fb0, 0x6fc7bd, 0xf6e3b4, 0xffc27a, 0xff8f6b, 0xf0608a];

/** Sol Coast Arena: a glass concourse under a skin of coloured scales, white ribs and a shallow dome. */
export function buildArenaHall(k: Kits): void {
  const s = k.solid, n = 128, hx = (ARENA_HALL.maxX - ARENA_HALL.minX) / 2, hz = (ARENA_HALL.maxZ - ARENA_HALL.minZ) / 2, c = ARENA_CENTRE, path = ring(hx - 0.6, hz - 0.6, 15, n), rnd = seeded('arena');
  const at = (i: number, out: number, y: number): P3 => { const p = path[((i % n) + n) % n]; return [p.x + p.nx * out, G + y, p.z + p.nz * out]; };
  // Walls run the other way round than the points, seen from outside.
  const wall = (m: Kits['solid'], i: number, o0: number, y0: number, o1: number, y1: number, color: number, top = color) => m.quad(at(i + 1, o0, y0), at(i, o0, y0), at(i, o1, y1), at(i + 1, o1, y1), color, top, 3);
  for (let i = 0; i < n; i++) {
    const p = path[i], q = path[(i + 1) % n], mx = (p.x + q.x) / 2 - c.x, mz = (p.z + q.z) / 2 - c.z, front = mx > hx - 4 && Math.abs(mz) < 24, back = mx < -hx + 4 && Math.abs(mz) < 26;
    // Ground storey: shop glass at the front, plain stone elsewhere.
    if (front) { wall(k.room, i, -0.5, 0, -0.5, 4.9, 0xffe0ac); wall(s, i, 0, 4.9, 0, 5.6, CREAM); }
    else { wall(s, i, 0, 0, 0, 0.9, 0xb9a88c); wall(s, i, -0.12, 0.9, -0.12, 5.6, back ? 0xcfc6b4 : i % 2 ? 0xf1e6cf : 0xeadcc1); }
    s.quad(at(i + 1, 0, 5.6), at(i, 0, 5.6), at(i, -1.4, 5.6), at(i + 1, -1.4, 5.6), CREAM, CREAM, 3);
    // Concourse windows.
    wall(i % 2 ? k.glass : k.room, i, -1.4, 5.6, -1.4, 9.6, i % 2 ? 0x2f5f70 : 0xffdca6);
    s.quad(at(i, -1.5, 9.6), at(i + 1, -1.5, 9.6), at(i + 1, 0.5, 9.6), at(i, 0.5, 9.6), 0xd9cdb6, 0xd9cdb6, 3);
    // Scales, painted like a sunset with waves running round the building.
    for (let j = 0; j < 8; j++) {
      const y0 = 9.6 + j * 2, lean = (y: number) => 0.5 + ((y - 9.6) / 16) * 1.6, wave = Math.sin((i / n) * Math.PI * 2 * 5 + j * 0.35) * 1.1 + Math.sin((i / n) * Math.PI * 2 * 3 + 1.4) * 0.7, tone = Math.max(0, Math.min(6, Math.round(j * 0.82 + wave * 0.8 + (rnd() - 0.5) * 0.9)));
      wall(s, i, lean(y0) - 0.1, y0 + 0.08, lean(y0 + 2) + 0.24, y0 + 2, SUNSET[tone], mix(SUNSET[tone], 0xffffff, 0.16));
      s.quad(at(i, lean(y0 + 2) - 0.1, y0 + 2), at(i + 1, lean(y0 + 2) - 0.1, y0 + 2), at(i + 1, lean(y0 + 2) + 0.24, y0 + 2), at(i, lean(y0 + 2) + 0.24, y0 + 2), 0x4a4038, 0x4a4038, 1.2);
    }
    if (i % 2 === 0) {
      // Ribs from the pavement to the crown.
      const rib = (o: number, y: number, w: number): P3[] => { const a = path[i], tx = -a.nz, tz = a.nx, b = at(i, o, y); return [[b[0] - tx * w, b[1], b[2] - tz * w], [b[0] + tx * w, b[1], b[2] + tz * w]]; };
      s.size = 2.4;
      for (const [o0, y0, o1, y1] of front ? [[0.9, 5.6, 2.9, 26.4]] : [[1.1, 0, 0.5, 5.6], [0.5, 5.6, 2.9, 26.4]]) { const a = rib(o0, y0, 0.2), b = rib(o1, y1, 0.2), d = rib(o0 - 0.9, y0, 0.2), e = rib(o1 - 0.9, y1, 0.2); s.hexa([a[1], a[0], d[0], d[1]], [b[1], b[0], e[0], e[1]], WHITE); }
      s.size = 0;
    }
    // Crown with a line of light.
    wall(s, i, 3.1, 25.6, 3.1, 28.6, 0xfffaf0); s.quad(at(i, 1.6, 25.6), at(i + 1, 1.6, 25.6), at(i + 1, 3.1, 25.6), at(i, 3.1, 25.6), 0xcfc6b4, 0xcfc6b4, 3);
    wall(k.glow, i, 3.16, 26.7, 3.16, 27.1, 0x7fe9ff); s.quad(at(i + 1, 3.1, 28.6), at(i, 3.1, 28.6), at(i, 1.4, 28.6), at(i + 1, 1.4, 28.6), 0xe9e0cd, 0xe9e0cd, 3);
  }
  // Dome.
  const dome = ring(hx - 0.6, hz - 0.6, 15, 64), roof = (i: number, t: number): P3 => { const p = dome[i % 64], x = c.x + (p.x + p.nx * 1.5 - c.x) * t, z = c.z + (p.z + p.nz * 1.5 - c.z) * t; return [x, G + 28.2 + 9.4 * (1 - t * t), z]; };
  for (let i = 0; i < 64; i++) for (let j = 0; j < 6; j++) { const a = 1 - j / 6, b = 1 - (j + 1) / 6, color = j === 1 ? 0xbfe0de : j === 5 ? CORAL : i % 2 ? 0xf3ede0 : 0xe8e0cf; s.quad(roof(i + 1, a), roof(i, a), roof(i, b), roof(i + 1, b), color, color, 4); }
  for (const [u, v] of [[-26, -14], [-26, 14], [26, -14], [26, 14], [0, -24], [0, 24]]) { const y = G + 28.2 + 9.4 * (1 - (Math.max(Math.abs(u) / hx, Math.abs(v) / hz)) ** 2); s.box(c.x + u - 3, y - 1, c.z + v - 2, c.x + u + 3, y + 1.3, c.z + v + 2, 0xc9c4b8, 0xb5b0a4); for (const o of [-1.4, 1.4]) s.round(c.x + u + o, y + 1.3, c.z + v, 1, 1, 0.3, DARK, 14); }

  // Front: a deep canopy on slanted posts, a row of doors and the big screen's frame.
  const X = ARENA_HALL.maxX, Z = c.z, f = (u: number, y: number, o: number): P3 => [X + o, G + y, Z - u];
  s.box(X - 1, G + 5.4, Z - 25, X + 9.5, G + 6.1, Z + 25, 0xfffaf0, 0xe9e0cd); k.glow.box(X + 0.4, G + 5.36, Z - 23.6, X + 9, G + 5.41, Z - 23.3, 0xffe9c0); k.glow.box(X + 0.4, G + 5.36, Z + 23.3, X + 9, G + 5.41, Z + 23.6, 0xffe9c0);
  for (let i = -4; i <= 4; i++) { k.glow.box(X + 1, G + 5.36, Z + i * 5 - 0.1, X + 8.8, G + 5.41, Z + i * 5 + 0.1, 0xffe9c0); if (Math.abs(i) > 1) { s.rod([X + 8.4, G, Z + i * 5.4], [X + 7.2, G + 5.5, Z + i * 5.4 + 1.6], 0.17, WHITE, 12); s.rod([X + 8.4, G, Z + i * 5.4], [X + 7.2, G + 5.5, Z + i * 5.4 - 1.6], 0.17, WHITE, 12); s.round(X + 8.4, G, Z + i * 5.4, 0.4, 0.3, 0.16, TEAL, 14); } }
  k.glow.box(X + 9.5, G + 5.6, Z - 25, X + 9.56, G + 5.9, Z + 25, PINK);
  for (let i = -4; i <= 4; i++) { const z = Z + i * 4.4; for (const o of [-1.55, 0, 1.55]) s.box(X - 0.4, G, z + o - 0.07, X - 0.1, G + 3, z + o + 0.07, 0xd9e1e4); s.box(X - 0.4, G + 2.9, z - 1.62, X - 0.05, G + 3.2, z + 1.62, 0xd9e1e4); for (const o of [-0.2, 0.2]) s.rod([X + 0.02, G + 0.85, z + o], [X + 0.02, G + 1.6, z + o], 0.03, 0xe3b866, 8); neonText(k.glow, f, `${i + 5}`, -(z - Z), 3.45, 0.5, 0, 0xffe2a8); }
  neonText(k.glow, f, 'TICKETS', 21.6, 4.1, 0.55, 0, TEAL); neonText(k.glow, f, 'TICKETS', -21.6, 4.1, 0.55, 0, TEAL);
  s.box(X + 1.3, G + 9.4, Z - 17.6, X + 2.6, G + 19, Z + 17.6, 0x1d2126); for (const z of [-17.9, 17.9]) s.box(X + 1.2, G + 9, Z + z - 0.35, X + 2.8, G + 19.4, Z + z + 0.35, WHITE); for (const y of [9, 19]) s.box(X + 1.2, G + y, Z - 18.2, X + 2.8, G + y + 0.5, Z + 18.2, WHITE);
  // The name along the crown on three sides.
  const name = (place: (u: number, y: number, o: number) => P3) => { neonText(k.glow, place, 'SOL COAST ARENA', 0, 29.6, 4.6, 0.4, PINK); for (let u = -24; u <= 24; u += 6) s.rod(place(u, 28.4, -0.1), place(u, 33.8, -0.1), 0.09, DARK, 6); for (const y of [30.4, 32.8]) s.rod(place(-24, y, -0.15), place(24, y, -0.15), 0.07, DARK, 6); };
  name((u, y, o) => [X + 2.4 + o, G + y, Z - u]); name((u, y, o) => [c.x + u, G + y, ARENA_HALL.maxZ + 2.4 + o]); name((u, y, o) => [c.x - u, G + y, ARENA_HALL.minZ - 2.4 - o]);

  // Back: four truck doors, a drive-in door and the stage door.
  const W = ARENA_HALL.minX, b = (u: number, y: number, o: number): P3 => [W - o, G + y, Z + u];
  for (const [u, w, h, lift] of [[0, 3.4, 4, 1.1], [5, 3.4, 4, 1.1], [10, 3.4, 4, 1.1], [-5.5, 4.6, 4.8, 0]] as const) {
    s.box(W - 0.6, G, Z + u - w / 2 - 0.35, W + 0.2, G + h + (lift ? 0.9 : 0.4), Z + u + w / 2 + 0.35, 0x8d8a82);
    for (let j = 0; j < 9; j++) { const y0 = lift + ((h - lift) * j) / 9, y1 = lift + ((h - lift) * (j + 1)) / 9; s.box(W - 0.66 - (j % 2) * 0.03, G + y0, Z + u - w / 2, W - 0.5, G + y1 - 0.03, Z + u + w / 2, lift ? 0xe9e2d2 : SUN); }
    if (lift) { s.box(W - 0.95, G, Z + u - w / 2, W - 0.6, G + lift, Z + u + w / 2, 0x7a7770); for (const o of [-1, 1]) s.box(W - 1.15, G + 0.55, Z + u + o * (w / 2 - 0.35) - 0.16, W - 0.9, G + 1.05, Z + u + o * (w / 2 - 0.35) + 0.16, INK); }
    k.glow.box(W - 1, G + h + 0.5, Z + u - 0.4, W - 0.62, G + h + 0.66, Z + u + 0.4, 0xfff0cc); neonText(s, b, `${Math.round(u / 5) + 2}`, u, h + 0.95, 0.7, 0.05, INK);
  }
  { const u = STAGE_DOOR.z - Z; s.box(W - 0.5, G, Z + u - 1.3, W + 0.2, G + 3, Z + u + 1.3, WHITE); s.box(W - 0.58, G, Z + u - 0.95, W - 0.4, G + 2.4, Z + u + 0.95, TEAL); s.box(W - 0.6, G + 0.1, Z + u - 0.02, W - 0.56, G + 2.35, Z + u + 0.02, INK); for (const o of [-0.2, 0.2]) s.box(W - 0.68, G + 0.95, Z + u + o - 0.03, W - 0.56, G + 1.25, Z + u + o + 0.03, 0xe3b866); pad(s, W - 2.4, G + 3, Z + u - 1.8, W, G + 3.2, Z + u + 1.8, CORAL, 0.08); neonText(k.glow, b, 'STAGE DOOR', u, 3.45, 0.42, 0.2, SUN); k.glow.ball(W - 0.8, G + 2.85, Z + u, 0.12, 0.12, 0.12, 0xfff0cc, 8); k.pool.halo(W - 2, G + 0.09, Z + u, 4, 0xffc98a); }
}

// ─── Letters on the screens outside ─────────────────────────────────────────
export interface Billing { title: string; small: string; color: number }
/** The big screen over the doors and the sign beside the expressway. Shows what is on tonight. */
export function createMarquee(): { root: THREE.Group; show(b: Billing): void } {
  const root = new THREE.Group();
  let now = '';
  const line = (k: Kits, place: (u: number, y: number, o: number) => P3, text: string, y: number, size: number, wide: number, color: number) => { const fit = Math.min(size, wide / Math.max(1, text.length * 0.8)); neonText(k.glow, place, text, 0, y - fit / 2, fit, 0.05, color); };
  return {
    root,
    show(b) {
      const key = `${b.title}${b.small}`;
      if (key === now) return;
      now = key;
      for (const m of [...root.children] as THREE.Mesh[]) { m.geometry.dispose(); m.removeFromParent(); }
      const k = newKits(), X = ARENA_HALL.maxX + 2.62, Z = ARENA_CENTRE.z, sign = SIGN;
      const board = (place: (u: number, y: number, o: number) => P3, w: number, y0: number, y1: number, big: number) => {
        const dark = mix(b.color, 0x0a0e16, 0.84), deep = mix(b.color, 0x0a0e16, 0.6), rows = 6;
        for (let j = 0; j < rows; j++) { const a = y0 + ((y1 - y0) * j) / rows, d = y0 + ((y1 - y0) * (j + 1)) / rows; k.glow.quad(place(-w, a, 0), place(w, a, 0), place(w, d, 0), place(-w, d, 0), mix(deep, dark, j / rows), mix(deep, dark, (j + 1) / rows)); }
        for (let i = 0; i < 14; i++) { const u = -w + ((i + 0.5) / 14) * 2 * w, h = (y1 - y0) * (0.1 + 0.12 * Math.abs(Math.sin(i * 1.7))); k.glow.quad(place(u - w * 0.045, y0, 0.02), place(u + w * 0.045, y0, 0.02), place(u + w * 0.045, y0 + h, 0.02), place(u - w * 0.045, y0 + h, 0.02), mix(b.color, 0x000000, 0.25), mix(b.color, 0xffffff, 0.2)); }
        line(k, place, b.title, y0 + (y1 - y0) * 0.64, big, w * 1.86, 0xffffff); line(k, place, b.small, y0 + (y1 - y0) * 0.36, big * 0.5, w * 1.8, mix(b.color, 0xffffff, 0.45));
      };
      board((u, y, o) => [X + o, G + y, Z - u], 17.4, 9.5, 18.9, 2.6);
      board((u, y, o) => [sign.x + u, G + y, sign.z + 0.62 + o], 5.6, 9.2, 14.8, 1.5); board((u, y, o) => [sign.x - u, G + y, sign.z - 0.62 - o], 5.6, 9.2, 14.8, 1.5);
      root.add(...meshesOf(k));
    },
  };
}
/** Pylon beside the expressway. */
const SIGN = { x: -229, z: -806 };
function buildPylon(k: Kits): void {
  const { x, z } = SIGN, s = k.solid; for (const o of [-3.4, 3.4]) { s.box(x + o - 0.5, G - 0.3, z - 0.4, x + o + 0.5, G + 9, z + 0.4, WHITE); s.box(x + o - 0.7, G - 0.3, z - 0.6, x + o + 0.7, G + 0.8, z + 0.6, CORAL); }
  s.box(x - 5.9, G + 8.9, z - 0.55, x + 5.9, G + 15.1, z + 0.55, INK); s.box(x - 6.2, G + 15.1, z - 0.7, x + 6.2, G + 15.6, z + 0.7, WHITE); for (const e of [1, -1]) neonText(k.glow, (u, y, o) => [x + u * e, G + y, z + (0.3 + o) * e], 'ARENA', 0, 16, 2.2, 0.1, PINK); s.box(x - 4, G + 15.6, z - 0.12, x + 4, G + 16, z + 0.12, DARK);
}

// ─── The garage ─────────────────────────────────────────────────────────────
const rect = (a: Area): LawnRect => ({ minX: a.minX, maxX: a.maxX, minZ: a.minZ, maxZ: a.maxZ });
const flat = (k: Kits, a: Area, y: number, color: number) => k.solid.quad([a.minX, y, a.maxZ], [a.maxX, y, a.maxZ], [a.maxX, y, a.minZ], [a.minX, y, a.minZ], color, color, 9);

function buildGarage(cells: Cells): void {
  const g = GARAGE, d = PARKING, S = GARAGE_STAIR, T = 0.32, roof = g.decks, holes = GARAGE_RAMPS.map((r) => ({ minX: Math.min(r.foot, r.head), maxX: Math.max(r.foot, r.head), minZ: GARAGE_MIDDLE_Z - RAMP_HALF, maxZ: GARAGE_MIDDLE_Z + RAMP_HALF }));
  const stair = { minX: S.minX, maxX: S.bottom, minZ: S.minZ, maxZ: S.maxZ }, at = (x: number, z: number) => cells.at(x, z);
  const cut = (a: LawnRect, size: number): LawnRect[] => { const out: LawnRect[] = [], nx = Math.max(1, Math.round((a.maxX - a.minX) / size)), nz = Math.max(1, Math.round((a.maxZ - a.minZ) / size)); for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) out.push({ minX: a.minX + ((a.maxX - a.minX) * i) / nx, maxX: a.minX + ((a.maxX - a.minX) * (i + 1)) / nx, minZ: a.minZ + ((a.maxZ - a.minZ) * j) / nz, maxZ: a.minZ + ((a.maxZ - a.minZ) * (j + 1)) / nz }); return out; };
  // Decks, with holes for the ramps and the stairs.
  for (let l = 0; l <= g.decks; l++) for (const r of subtractRects(rect(g), l ? [...holes, stair] : []).flatMap((a) => cut(a, 30))) {
    const y = l ? deckY(l) : G + 0.03, k = at((r.minX + r.maxX) / 2, (r.minZ + r.maxZ) / 2), top = l === roof ? 0xc9c4b7 : (Math.round(r.minX) + Math.round(r.minZ)) % 2 ? 0xb3afa5 : 0xafaba1;
    flat(k, r, y, top); if (l) k.solid.quad([r.minX, y - T, r.minZ], [r.maxX, y - T, r.minZ], [r.maxX, y - T, r.maxZ], [r.minX, y - T, r.maxZ], 0xd8d3c6, 0xd8d3c6, 9);
  }
  // Paint: spaces, arrows, level numbers.
  for (const s of STALLS) if (s.level >= 0) { const k = at(s.x, s.z), y = (s.level ? s.y : G + 0.03) + 0.012, w = d.stallWidth / 2, h = d.stallDepth / 2; for (const u of [-w, w]) flat(k, { minX: s.x + u - 0.05, maxX: s.x + u + 0.05, minZ: s.z - h, maxZ: s.z + h }, y, PAINT); k.solid.box(s.x - 0.85, y, s.z + s.end * (h - 0.55) - 0.09, s.x + 0.85, y + 0.12, s.z + s.end * (h - 0.55) + 0.09, 0xd9d3c4); }
  for (let l = 0; l <= g.decks; l++) for (let b = 0; b < g.bays; b++) {
    const z = g.minZ + d.bay * (b + 0.5), y = (l ? deckY(l) : G + 0.03) + 0.013, hue = LEVEL_COLORS[l], way = b % 2 ? 1 : -1;
    for (let x = g.minX + 18; x < g.maxX - 10; x += 26) { const k = at(x, z), s = k.solid; flat(k, { minX: x - 1.5, maxX: x + 1.5, minZ: z - 0.14, maxZ: z + 0.14 }, y, PAINT); const tip: P3 = [x + 2.6 * way, y, z], a: P3 = [x + 1.4 * way, y, z - 0.6], c: P3 = [x + 1.4 * way, y, z + 0.6]; if (way > 0) s.quad(a, c, tip, tip, PAINT, PAINT, 1.4); else s.quad(c, a, tip, tip, PAINT, PAINT, 1.4); }
    // Strip lights and pipes under the deck above.
    if (l < roof) for (let x = g.minX + 6; x < g.maxX - 4; x += 9) { const k = at(x, z), top = deckY(l + 1) - T; for (const o of [-2.2, 2.2]) { k.solid.box(x - 0.9, top - 0.1, z + o - 0.1, x + 0.9, top, z + o + 0.1, 0xe9e6dc); k.glow.box(x - 0.85, top - 0.13, z + o - 0.07, x + 0.85, top - 0.1, z + o + 0.07, 0xfff4dc); } k.pool.halo(x, y + 0.01, z, 5.4, 0x8f7a58); }
    if (l < roof) for (const o of [-6.4, 6.4]) for (let x = g.minX + 2; x < g.maxX - 2; x += 14.5) at(x, z).solid.rod([x, deckY(l + 1) - T - 0.12, z + o], [Math.min(g.maxX - 1, x + 14.5), deckY(l + 1) - T - 0.12, z + o], 0.06, o < 0 ? 0xd8433a : 0xc9c4b7, 6);
    for (const x of [g.minX + g.endLane + 0.4, g.maxX - g.endLane - 0.4]) { const k = at(x, z); if (l < roof) { k.solid.box(x - 0.04, deckY(l + 1) - T - 0.62, z - 1.5, x + 0.04, deckY(l + 1) - T - 0.12, z + 1.5, hue); for (const e of [1, -1]) neonText(k.glow, (u, v, o) => [x + (0.05 + o) * e, v, z - u * e], `LEVEL ${l + 1}`, 0, deckY(l + 1) - T - 0.52, 0.3, 0, WHITE); } }
  }
  for (const c of GARAGE_COLUMNS) for (let l = 0; l < roof; l++) { const s = at(c.x, c.z).solid, y = l ? deckY(l) : G; s.box(c.x - 0.3, y, c.z - 0.3, c.x + 0.3, deckY(l + 1) - T, c.z + 0.3, 0xe3ded1); s.box(c.x - 0.32, y + 0.9, c.z - 0.32, c.x + 0.32, y + 1.6, c.z + 0.32, LEVEL_COLORS[l]); }
  for (let b = 1; b < g.bays; b++) for (let l = 1; l <= roof; l++) for (let x: number = g.minX; x < g.maxX; x += 30) { if (b === 2) continue; at(x + 15, g.minZ + b * d.bay).solid.box(x, deckY(l) - T - 0.42, g.minZ + b * d.bay - 0.22, x + 30, deckY(l) - T, g.minZ + b * d.bay + 0.22, 0xd3cec0); }

  // Ramps with a kerb wall on both sides.
  for (const r of GARAGE_RAMPS) for (let l = 0; l < roof; l++) {
    const a = l ? deckY(l) : G + 0.03, b = deckY(l + 1), k = at((r.foot + r.head) / 2, GARAGE_MIDDLE_Z), s = k.solid, z0 = GARAGE_MIDDLE_Z - RAMP_HALF, z1 = GARAGE_MIDDLE_Z + RAMP_HALF, east = r.head > r.foot, [x0, x1, y0, y1] = east ? [r.foot, r.head, a, b] : [r.head, r.foot, b, a];
    s.quad([x0, y0, z1], [x1, y1, z1], [x1, y1, z0], [x0, y0, z0], 0xa19d93, 0xa19d93, 9); s.quad([x0, y0 - T, z0], [x1, y1 - T, z0], [x1, y1 - T, z1], [x0, y0 - T, z1], 0xd8d3c6, 0xd8d3c6, 9);
    for (const z of [z0, z1]) { const o = z === z0 ? -0.3 : 0, w = 0.3; s.size = 6; s.hexa([[x0, y0 - T, z + o + w], [x1, y1 - T, z + o + w], [x1, y1 - T, z + o], [x0, y0 - T, z + o]], [[x0, y0 + 1, z + o + w], [x1, y1 + 1, z + o + w], [x1, y1 + 1, z + o], [x0, y0 + 1, z + o]], 0xe3ded1, LEVEL_COLORS[l + 1]); s.size = 0; }
    for (let t = 0.12; t < 0.95; t += 0.15) { const x = r.foot + (r.head - r.foot) * t, y = a + (b - a) * t + 0.014, dx = (r.head - r.foot) * 0.05, e = a + (b - a) * (t + 0.05) + 0.014, p: P3[] = [[x, y, GARAGE_MIDDLE_Z + 0.07], [x + dx, e, GARAGE_MIDDLE_Z + 0.07], [x + dx, e, GARAGE_MIDDLE_Z - 0.07], [x, y, GARAGE_MIDDLE_Z - 0.07]]; if (east) s.quad(p[0], p[1], p[2], p[3], SUN, SUN, 1.4); else s.quad(p[1], p[0], p[3], p[2], SUN, SUN, 1.4); }
  }
  // Rail round the hole in the roof, and a wall under the first ramp.
  for (const r of GARAGE_RAMPS) { const k = at(r.foot, GARAGE_MIDDLE_Z), e = r.head > r.foot ? 1 : -1; k.solid.box(Math.min(r.foot, r.foot + 0.3 * e), GARAGE_ROOF - T, GARAGE_MIDDLE_Z - RAMP_HALF, Math.max(r.foot, r.foot + 0.3 * e), GARAGE_ROOF + 1.05, GARAGE_MIDDLE_Z + RAMP_HALF, 0xe3ded1); at(r.head, GARAGE_MIDDLE_Z).solid.box(Math.min(r.head, r.head - 0.3 * e), G, GARAGE_MIDDLE_Z - RAMP_HALF, Math.max(r.head, r.head - 0.3 * e), deckY(1) - T, GARAGE_MIDDLE_Z + RAMP_HALF, 0xcfc9ba); }

  // Outside: a parapet at every level, coloured fins, and gates on the plaza side.
  const west = (z0: number, z1: number, y0: number, y1: number, color: number, o = 0) => at(g.minX, (z0 + z1) / 2).solid.box(g.minX - o, y0, z0, g.minX + 0.3, y1, z1, color, WHITE);
  for (let l = 0; l <= roof; l++) {
    const y0 = l ? deckY(l) - T - 0.1 : G - 0.2, y1 = deckY(l) + 1.08, tone = l % 2 ? 0xefe7d6 : 0xe4dac4;
    for (let x: number = g.minX; x < g.maxX; x += 30) for (const [z0, z1] of [[g.minZ, g.minZ + 0.3], [g.maxZ - 0.3, g.maxZ]]) at(x + 15, z0).solid.box(x, y0, z0, x + 30, y1, z1, tone, WHITE);
    for (let i = 0; i < 3; i++) { const z = g.minZ + (i * (g.maxZ - g.minZ)) / 3, e = g.minZ + ((i + 1) * (g.maxZ - g.minZ)) / 3; at(g.maxX, (z + e) / 2).solid.box(g.maxX - 0.3, y0, z, g.maxX, y1, e, tone, WHITE); if (l) west(z, e, y0, y1, tone); }
  }
  { let from: number = g.minZ; for (const [a, b] of [...GARAGE_GATES.map((z) => [z - GATE_HALF, z + GATE_HALF]), [GARAGE_FOOT_GATE.minZ, GARAGE_FOOT_GATE.maxZ], [g.maxZ, g.maxZ]]) { west(from, a, G - 0.2, G + 1.08, 0xe4dac4); from = b; } }
  const fin = (i: number, n: number) => { const t = i / n; return t < 0.5 ? mix(TEAL, SUN, t * 2) : mix(SUN, CORAL, t * 2 - 1); };
  for (let i = 0; i <= 46; i++) { const x = g.minX + 1 + (i * (g.maxX - g.minX - 2)) / 46, low = deckY(1) - 0.3, high = GARAGE_ROOF + 1.1 + Math.sin(i * 0.42) * 1.1; for (const z of [g.minZ - 0.62, g.maxZ + 0.06]) at(x, z).solid.box(x - 0.09, low + Math.sin(i * 0.3) * 0.7, z, x + 0.09, high, z + 0.56, fin(i, 46)); }
  for (let i = 0; i <= 28; i++) { const z = g.minZ + 1 + (i * (g.maxZ - g.minZ - 2)) / 28, high = GARAGE_ROOF + 1.1 + Math.sin(i * 0.5) * 1.1; for (const x of [g.minX - 0.62, g.maxX + 0.06]) at(x, z).solid.box(x, deckY(1) + 0.4 + Math.sin(i * 0.35) * 0.6, z - 0.09, x + 0.56, high, z + 0.09, fin(28 - i, 28)); }
  GARAGE_GATES.forEach((z, i) => {
    const k = at(g.minX, z), s = k.solid, X = g.minX; for (const e of [-1, 1]) s.box(X - 0.5, G, z + e * GATE_HALF - 0.25, X + 0.5, deckY(1) + 1.1, z + e * GATE_HALF + 0.25, WHITE); s.box(X - 0.7, deckY(1) - 0.5, z - GATE_HALF - 0.25, X + 0.3, deckY(1) + 1.1, z + GATE_HALF + 0.25, i ? CORAL : TEAL);
    neonText(k.glow, (u, y, o) => [X - 0.72 - o, y, z + u], i ? 'EXIT' : 'ENTRANCE', 0, deckY(1) - 0.05, 0.75, 0.02, WHITE); s.rod([X - 1, G + 2.35, z - 2.6], [X - 1, G + 2.35, z + 2.6], 0.07, SUN, 8); for (const e of [-2, 2]) s.rod([X - 1, G + 2.4, z + e], [X - 0.6, deckY(1) - 0.45, z + e], 0.02, DARK, 4);
    // A barrier arm that stands open.
    s.box(X - 3.2, G, z + GATE_HALF - 0.5, X - 2.7, G + 1.1, z + GATE_HALF, SUN); s.rod([X - 2.95, G + 1, z + GATE_HALF - 0.25], [X - 2.95, G + 4, z + GATE_HALF - 0.6], 0.05, WHITE, 8); s.rod([X - 2.95, G + 2.2, z + GATE_HALF - 0.39], [X - 2.95, G + 2.8, z + GATE_HALF - 0.46], 0.055, 0xd8433a, 8);
  });
  { const X = g.minX - 0.9, k = at(X, GARAGE_MIDDLE_Z), s = k.solid; s.box(X - 0.4, GARAGE_ROOF - 3, GARAGE_MIDDLE_Z - 2.1, X + 0.5, GARAGE_ROOF + 6, GARAGE_MIDDLE_Z + 2.1, 0x2f5fd6); for (const e of [-1, 1]) neonText(k.glow, (u, y, o) => [X + (0.42 + (e > 0 ? 0.1 : 0) + o) * e, y, GARAGE_MIDDLE_Z - u * e], 'P', 0, GARAGE_ROOF - 0.8, 4.6, 0.04, WHITE); neonText(k.glow, (u, y, o) => [g.minX - 0.4 - o, y, GARAGE_MIDDLE_Z + 20 + u], 'ARENA GARAGE', 0, GARAGE_ROOF + 1.7, 1.9, 0.3, SUN); for (let u = 10; u < 31; u += 4) s.rod([g.minX + 0.1, GARAGE_ROOF + 1, GARAGE_MIDDLE_Z + u], [g.minX - 0.1, GARAGE_ROOF + 3.2, GARAGE_MIDDLE_Z + u], 0.05, DARK, 5); }
  for (const b of GATE_BOOTHS) { const k = at(b.x, b.z), s = k.solid; s.box(b.x - 1.7, G, b.z - 1.4, b.x + 1.7, G + 0.18, b.z + 1.4, SAND); pad(s, b.x - 1.3, G + 0.18, b.z - 1, b.x + 1.3, G + 1.1, b.z + 1, WHITE, 0.08); k.glass.box(b.x - 1.2, G + 1.1, b.z - 0.92, b.x + 1.2, G + 2.3, b.z + 0.92, 0x35596a); pad(s, b.x - 1.6, G + 2.3, b.z - 1.3, b.x + 1.6, G + 2.6, b.z + 1.3, CORAL, 0.1); }

  // Stairs.
  { const k = at(S.minX, S.minZ), s = k.solid, n = 10, run = S.bottom - S.top; for (let l = 0; l < roof; l++) { const a = deckY(l), m = a + g.storey / 2; for (let i = 0; i < n; i++) { const x = S.bottom - (run * (i + 1)) / n, w = run / n, rise = g.storey / 2 / n; s.box(x, a + rise * i - 0.12, S.middleZ + 0.08, x + w, a + rise * (i + 1), S.maxZ - 0.3, 0xcfc9ba, 0xb9b3a4); const X = S.top + (run * i) / n; s.box(X, m + rise * i - 0.12, S.minZ + 0.1, X + w, m + rise * (i + 1), S.middleZ - 0.08, 0xcfc9ba, 0xb9b3a4); } s.box(S.minX, m - 0.18, S.minZ, S.top, m, S.maxZ - 0.3, 0xcfc9ba, 0xb9b3a4); s.box(S.top, a, S.middleZ - 0.08, S.bottom, a + g.storey, S.middleZ + 0.08, LEVEL_COLORS[l]); k.glow.box(S.maxX - 1.1, a + g.storey - T - 0.1, S.middleZ - 1, S.maxX - 0.9, a + g.storey - T - 0.02, S.middleZ + 1, 0xfff4dc); k.pool.halo(S.maxX - 1, a + 0.05, S.middleZ, 2.4, 0x8f7a58); k.glow.box(S.minX + 0.1, m + 1.9, S.middleZ - 0.8, S.minX + 0.18, m + 2, S.middleZ + 0.8, 0xfff4dc); k.pool.halo(S.minX + 1, m + 0.02, S.middleZ, 1.6, 0x8f7a58); neonText(k.glow, (u, y, o) => [S.minX + 0.2 + o, y, S.middleZ - u], `${l + 1} - ${l + 2}`, 0, m + 1.1, 0.5, 0, WHITE); }
    s.box(S.minX, G, S.minZ - 0.1, S.bottom, GARAGE_ROOF + 2.6, S.minZ + 0.1, 0xefe7d6); s.box(S.maxX - 0.1, G, S.minZ, S.maxX + 0.1, GARAGE_ROOF + 2.6, S.maxZ, 0xefe7d6); s.box(S.minX - 0.4, GARAGE_ROOF + 2.6, S.minZ - 0.4, S.maxX + 0.4, GARAGE_ROOF + 2.85, S.maxZ + 0.4, TEAL); s.box(S.minX - 0.3, GARAGE_ROOF, S.maxZ - 0.25, S.maxX, GARAGE_ROOF + 2.6, S.maxZ, 0xefe7d6); s.box(S.bottom - 0.2, GARAGE_ROOF, S.middleZ, S.bottom, GARAGE_ROOF + 1.05, S.maxZ, WHITE); k.glow.box(S.top, GARAGE_ROOF + 2.52, S.middleZ - 0.1, S.bottom, GARAGE_ROOF + 2.6, S.middleZ + 0.1, 0xfff4dc); neonText(k.glow, (u, y, o) => [S.bottom + 1 + u, y, S.minZ - 0.1 - o], 'STAIRS', 0, G + 2.4, 0.4, 0.02, WHITE); }
}

/** Real light under the garage decks. `floor` is the level it shines on. */
export const GARAGE_LIGHTS: readonly RoomLight[] = Array.from({ length: GARAGE.decks }, (_, l) => l).flatMap((l) => Array.from({ length: GARAGE.bays }, (_, b) => b).flatMap((b) => [-340, -318, -300, -282, -260].map((x) => ({ floor: l, x, y: deckY(l + 1) - 0.8, z: GARAGE.minZ + PARKING.bay * (b + 0.5), color: 0xfff0d2, power: 26, reach: 20 }))));

// ─── Grounds ────────────────────────────────────────────────────────────────
function truck(k: Kits, x: number, z: number, yaw: number, hue: number): void {
  within(k, pose(x, G, z, -yaw), () => { const s = k.solid; pad(s, -1.28, 1.1, -3.6, 1.28, 4, 8.2, WHITE, 0.06); for (const e of [-1, 1]) { s.box(e * 1.29 - 0.01, 2, -3.2, e * 1.29 + 0.01, 3.1, 7.8, hue); s.box(e * 1.3 - 0.01, 2.3, -1, e * 1.3 + 0.01, 2.8, 5, WHITE); } s.box(-1.1, 0.75, -7.4, 1.1, 1.1, 8, DARK);
    pad(s, -1.22, 0.7, -8, 1.22, 2.1, -4.6, hue, 0.12); s.hexa([[-1.2, 2.1, -4.7], [1.2, 2.1, -4.7], [1.2, 2.1, -6.9], [-1.2, 2.1, -6.9]], [[-1.1, 3.5, -4.7], [1.1, 3.5, -4.7], [1.1, 3.5, -6.3], [-1.1, 3.5, -6.3]], hue); k.glass.quad([1.12, 2.15, -6.92], [-1.12, 2.15, -6.92], [-1.02, 3.3, -6.42], [1.02, 3.3, -6.42], 0x35596a); s.box(-1.1, 0.8, -8.06, 1.1, 1.5, -8, 0xc9d1d4); for (const e of [-0.85, 0.85]) k.glow.box(e - 0.2, 1, -8.1, e + 0.2, 1.2, -8.05, 0xfff4dc);
    for (const v of [-6.6, -3, 5.2, 6.4]) for (const e of [-1, 1]) { s.rod([e * 0.95, 0.52, v], [e * 1.27, 0.52, v], 0.52, INK, 16); s.rod([e * 1.26, 0.52, v], [e * 1.29, 0.52, v], 0.26, STEEL, 10); } });
}
function bus(k: Kits, x: number, z: number, yaw: number, hue: number, name: string): void {
  within(k, pose(x, G, z, -yaw), () => { const s = k.solid; pad(s, -1.28, 0.4, -6.1, 1.28, 3.5, 6.1, hue, 0.22); k.glass.quad([1.1, 1.2, -6.12], [-1.1, 1.2, -6.12], [-1.05, 3, -6.12], [1.05, 3, -6.12], 0x2b4a5a); for (const e of [-1, 1]) { k.glass.box(e * 1.285 - 0.01, 1.75, -5.4, e * 1.285 + 0.01, 2.85, 5.7, 0x2b4a5a); s.box(e * 1.29 - 0.01, 0.7, -5.9, e * 1.29 + 0.01, 0.95, 5.9, WHITE); neonText(s, (u, y, o) => [e * (1.295 + o), y, -u * e], name, 0, 1.12, 0.45, 0.005, WHITE); for (const v of [-3.9, 3.4, 4.5]) { s.rod([e * 0.95, 0.5, v], [e * 1.3, 0.5, v], 0.5, INK, 16); s.rod([e * 1.29, 0.5, v], [e * 1.32, 0.5, v], 0.24, STEEL, 10); } k.glow.box(e * 0.8 - 0.18, 0.75, -6.16, e * 0.8 + 0.18, 0.95, -6.11, 0xfff4dc); } });
}

/** Everything on the site that never moves, apart from the hall itself. */
export function raiseArenaGrounds(ground: Cells, standing: Cells): void {
  const lay = (a: Area, up: number, color: number | ((i: number, j: number) => number), size = 30) => { const nx = Math.max(1, Math.round((a.maxX - a.minX) / size)), nz = Math.max(1, Math.round((a.maxZ - a.minZ) / size)); for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { const r = { minX: a.minX + ((a.maxX - a.minX) * i) / nx, maxX: a.minX + ((a.maxX - a.minX) * (i + 1)) / nx, minZ: a.minZ + ((a.maxZ - a.minZ) * j) / nz, maxZ: a.minZ + ((a.maxZ - a.minZ) * (j + 1)) / nz }; flat(ground.at((r.minX + r.maxX) / 2, (r.minZ + r.maxZ) / 2), r, G + up, typeof color === 'number' ? color : color(i, j)); } };
  const h = ARENA_HALL, green = (i: number, j: number) => ((i + j) % 2 ? 0x74b061 : 0x6ba85a);
  // Lawns either side of the hall, a paved apron round it, and the plaza in waves of coral and cream.
  lay({ minX: -586, maxX: PLAZA.minX, minZ: h.maxZ, maxZ: -757 }, 0.02, green, 9); lay({ minX: -559, maxX: PLAZA.minX, minZ: -908, maxZ: h.minZ }, 0.02, green, 9);
  lay({ minX: h.minX, maxX: PLAZA.minX, minZ: h.maxZ - 6, maxZ: h.maxZ + 5 }, 0.035, (i) => (i % 2 ? 0xe9dcc3 : 0xe0d1b4), 4); lay({ minX: h.minX, maxX: PLAZA.minX, minZ: h.minZ - 5, maxZ: h.minZ + 6 }, 0.035, (i) => (i % 2 ? 0xe9dcc3 : 0xe0d1b4), 4);
  for (const x of [-516, -476, -436]) lay({ minX: x - 1.6, maxX: x + 1.6, minZ: h.maxZ, maxZ: -752 }, 0.04, 0xe9dcc3, 6);
  lay({ minX: -586, maxX: PLAZA.minX, minZ: -757, maxZ: -752 }, 0.04, (i) => (i % 2 ? 0xe9dcc3 : 0xe0d1b4), 5);
  lay(PLAZA, 0.035, 0xf6ecd8, 26);
  for (let z = PLAZA.minZ; z < PLAZA.maxZ; z += 1) for (let i = 0; i < 6; i++) { const mid = (v: number) => PLAZA.minX + 2.2 + i * 4.3 + Math.sin(v * 0.42) * 1.5, k = ground.at(PLAZA.minX + 13, z).solid, a = mid(z), b = mid(z + 1), w = 0.75; k.quad([b - w, G + 0.045, z + 1], [b + w, G + 0.045, z + 1], [a + w, G + 0.045, z], [a - w, G + 0.045, z], i % 2 ? 0x3fa3a8 : 0xf08a78, undefined, 4); }
  for (const [x0, x1] of [[-374, -360], [-240, -221]]) lay({ minX: x0, maxX: x1, minZ: -905, maxZ: x0 === -374 ? -801 : -757 }, 0.03, (i, j) => (x0 === -374 ? ((i + j) % 2 ? 0xe9dcc3 : 0xe0d1b4) : green(i, j)), x0 === -374 ? 3.5 : 9);
  lay({ minX: GARAGE.minX, maxX: GARAGE.maxX, minZ: -908, maxZ: GARAGE.minZ }, 0.02, green, 9); lay({ minX: GARAGE.minX, maxX: GARAGE.maxX, minZ: GARAGE.maxZ, maxZ: -801 }, 0.02, green, 8);
  // Car parks.
  for (const p of CAR_PARKS) {
    lay({ minX: p.minX - 1, maxX: p.maxX + 1, minZ: p.minZ - 1, maxZ: p.maxZ + 1 }, 0.045, TAR, 26);
    const edge = (x0: number, z0: number, x1: number, z1: number) => { const long = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(long / 12)); for (let i = 0; i < n; i++) { const a = x0 + ((x1 - x0) * i) / n, b = z0 + ((z1 - z0) * i) / n, c = x0 + ((x1 - x0) * (i + 1)) / n, d = z0 + ((z1 - z0) * (i + 1)) / n; if (LOT_DRIVES.some((r) => (a + c) / 2 > r.minX - 7 && (a + c) / 2 < r.maxX + 7 && (b + d) / 2 > r.minZ - 6 && (b + d) / 2 < r.maxZ + 6 && x0 === x1)) continue; hedge(standing.at((a + c) / 2, (b + d) / 2).solid, a, b, c, d, G, 0.95, 0.45); } };
    edge(p.minX - 1.8, p.minZ - 1.8, p.maxX + 1.8, p.minZ - 1.8); edge(p.minX - 1.8, p.maxZ + 1.8, p.maxX + 1.8, p.maxZ + 1.8); edge(p.minX - 1.8, p.minZ - 1, p.minX - 1.8, p.maxZ + 1); edge(p.maxX + 1.8, p.minZ - 1, p.maxX + 1.8, p.maxZ + 1);
    for (let b = 0; b < p.bays; b++) { const z = p.minZ + PARKING.bay * (b + 0.5), k = ground.at(p.minX + 4, z); neonText(k.solid, (u, v, o) => [p.minX + p.lanes + 6 + u, G + 0.06 + o, z - v], `${p.id[0].toUpperCase()}${b + 1}`, 0, -0.8, 1.6, 0.004, PAINT); }
  }
  for (const d of LOT_DRIVES) lay(d, 0.055, TAR, 12);
  for (const s of STALLS) if (s.level < 0) { const k = ground.at(s.x, s.z), w = PARKING.stallWidth / 2, half = PARKING.stallDepth / 2; for (const u of [-w, w]) flat(k, { minX: s.x + u - 0.05, maxX: s.x + u + 0.05, minZ: s.z - half, maxZ: s.z + half }, G + 0.056, PAINT); standing.at(s.x, s.z).solid.box(s.x - 0.8, G + 0.04, s.z + s.end * (half - 0.5) - 0.08, s.x + 0.8, G + 0.17, s.z + s.end * (half - 0.5) + 0.08, 0xcdc7b8); }
  LOT_ISLANDS.forEach((t, i) => { const k = standing.at(t.x, t.z); pad(k.solid, t.x - 1.1, G, t.z - 5.2, t.x + 1.1, G + 0.2, t.z + 5.2, 0xd8d0bf, 0.08); k.solid.box(t.x - 0.9, G + 0.2, t.z - 5, t.x + 0.9, G + 0.22, t.z + 5, 0x6fae5c); buildTree(k, i % 3 ? 'shade' : 'bloom', `lot${i}`, t.x, G, t.z); buildShrub(k, `lots${i}`, t.x, G + 0.2, t.z + 3.4, 0.5); });
  LAWN_TREES.forEach((t, i) => buildTree(standing.at(t.x, t.z), (['shade', 'bloom', 'royal'] as const)[i % 3], `arena${i}`, t.x, G, t.z));
  // Crossings from the garage to the doors.
  for (const z of [ARENA_FRONT_DOOR.z, -826, -872]) for (let x = -385; x < -375; x += 1.2) lay({ minX: x, maxX: x + 0.6, minZ: z - 2, maxZ: z + 2 }, 0.115, PAINT, 9);
  // Benches and planters on the plaza.
  for (const z of [-877, -863, -813, -799, -785]) { const k = standing.at(-397, z), s = k.solid; pad(s, -399.4, G, z - 1.3, -394.6, G + 0.5, z + 1.3, i2(z), 0.14); s.box(-399.1, G + 0.5, z - 1, -394.9, G + 0.53, z + 1, 0x5b4432); for (const x of [-398.2, -396.6, -395.2]) buildShrub(k, `pl${z}${x}`, x, G + 0.5, z, 0.55); }

  // Truck yard.
  lay(TRUCK_YARD, 0.05, (i, j) => ((i + j) % 2 ? 0xa9a69c : 0xa4a197), 6); for (const f of YARD_FENCES) wireFence(standing.at((f.minX + f.maxX) / 2, (f.minZ + f.maxZ) / 2), (f.maxX - f.minX > 1 ? f.minX : f.maxX), f.minZ, f.maxX, f.maxX - f.minX > 1 ? f.minZ : f.maxZ, () => G, 2.4);
  for (const z of [-830.5, -835.5, -825.5, -840.5]) lay({ minX: -560, maxX: -542, minZ: z - 0.07, maxZ: z + 0.07 }, 0.062, SUN, 30);
  YARD_TRUCKS.forEach((t, i) => (t.kind === 'truck' ? truck(standing.at(t.x, t.z), t.x, t.z, t.yaw, [CORAL, TEAL, 0x5b4bb0][i % 3]) : bus(standing.at(t.x, t.z), t.x, t.z, t.yaw, i % 2 ? 0x17607a : 0x8f2f4a, i % 2 ? 'SOL COAST' : 'VISITORS')));
  buildPylon(standing.at(SIGN.x, SIGN.z));
  buildGarage(standing);
}
const i2 = (z: number): number => (Math.round(z) % 2 ? 0x2f9d94 : 0xf08a78);
