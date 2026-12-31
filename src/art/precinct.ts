import { neonText } from './lettering';
import type { Kits, P3 } from './meshKit';
import { CHROME, DARK, INK, STEEL, WHITE, mix, pad, pose, screen, within } from './props/core';
import { drawProp } from './props/index';
import { type SetStage, board } from './roomSets';

const NAVY = 0x23415e, BLOCK = 0xe9e6da, BARS = 0x8ea2b0, FRAME = 0x6f8494, GOLD = 0xe3b866, CORK = 0xc4935c, RED = 0xd8433a;
/** Cells along the back of the custody block, west to east. The second has a door that moves. */
const FRONT = -7.4, BACK = -11, HEAD = 2.42, CEILING = 3.2;
const CELLS = [{ x0: 6, x1: 8.5, name: '1', moves: false }, { x0: 8.5, x1: 11, name: '2', moves: true }, { x0: 11, x1: 13.5, name: '3', moves: false }, { x0: 13.5, x1: 18, name: 'HOLDING', moves: false }] as const;

/** Round bars between flat cross-rails, along X. */
function grille(k: Kits, x0: number, x1: number, z: number, y0: number, y1: number): void {
  const s = k.solid, n = Math.max(2, Math.round((x1 - x0) / 0.115)); for (let i = 1; i < n; i++) { const x = x0 + ((x1 - x0) * i) / n; s.rod([x, y0, z], [x, y1, z], 0.0125, BARS, 7); }
  for (const y of [y0, y0 + (y1 - y0) * 0.38, y0 + (y1 - y0) * 0.72, y1 - 0.06]) s.box(x0, y, z - 0.012, x1, y + 0.06, z + 0.012, FRAME);
}

/** A sliding door of bars from `u` to `v`, with its lock box and a hatch for meals. */
export function barredDoor(k: Kits, u: number, v: number, z: number): void {
  const s = k.solid; grille(k, u, v, z, 0.05, HEAD - 0.02); for (const x of [u, v]) s.box(x - 0.028, 0.04, z - 0.022, x + 0.028, HEAD, z + 0.022, FRAME);
  pad(s, u - 0.02, 0.98, z - 0.035, u + 0.2, 1.24, z + 0.05, STEEL, 0.012); k.glass.rod([u + 0.09, 1.12, z + 0.05], [u + 0.09, 1.12, z + 0.062], 0.03, CHROME, 14); s.box(u + 0.084, 1.09, z + 0.062, u + 0.096, 1.13, z + 0.066, INK); s.box(u + 0.32, 0.93, z - 0.02, u + 0.74, 0.97, z + 0.1, FRAME); s.box(u + 0.32, 1.1, z - 0.02, u + 0.74, 1.13, z + 0.02, FRAME);
}

function cell(k: Kits, c: (typeof CELLS)[number]): void {
  const s = k.solid, a = c.x0 + 0.08, b = c.x1 - 0.08, wide = 0.9, d0 = c.x0 + (c.name === 'HOLDING' ? 1.4 : 0.75), d1 = d0 + wide, mid = (d0 + d1) / 2;
  // Fixed bars either side, posts, and the track the door slides in.
  for (const [p, q] of [[a, d0], [d1, b]]) grille(k, p, q, FRONT, 0.03, HEAD); for (const x of [a, d0, d1, b]) s.box(x - 0.035, 0, FRONT - 0.035, x + 0.035, HEAD, FRONT + 0.035, FRAME); s.box(a, 0, FRONT - 0.04, b, 0.035, FRONT + 0.04, FRAME);
  s.box(c.x0, HEAD, FRONT - 0.1, c.x1, CEILING, FRONT + 0.1, BLOCK); pad(s, a, HEAD - 0.02, FRONT + 0.03, b, HEAD + 0.12, FRONT + 0.15, FRAME, 0.012);
  if (!c.moves) barredDoor(k, d0, d1, FRONT + 0.085);
  neonText(s, (p, y, e): P3 => [(c.name === 'HOLDING' ? (c.x0 + c.x1) / 2 : mid) + p, y, FRONT + 0.1 + e], c.name, 0, 2.72, 0.3, 0.012, NAVY);
  // Lamp behind a cage, drain and a camera in the corner.
  const cx = (c.x0 + c.x1) / 2, cz = (FRONT + BACK) / 2; k.glow.box(cx - 0.3, CEILING - 0.07, cz - 0.1, cx + 0.3, CEILING - 0.02, cz + 0.1, 0xf4f8ff); for (let i = 0; i <= 6; i++) s.box(cx - 0.33 + i * 0.11 - 0.006, CEILING - 0.095, cz - 0.13, cx - 0.33 + i * 0.11 + 0.006, CEILING - 0.075, cz + 0.13, STEEL);
  s.round(cx, 0.002, FRONT - 0.9, 0.09, 0.09, 0.006, STEEL, 16); for (let i = -2; i <= 2; i++) s.box(cx - 0.06, 0.008, FRONT - 0.9 + i * 0.026 - 0.005, cx + 0.06, 0.01, FRONT - 0.9 + i * 0.026 + 0.005, INK);
  s.round(c.x1 - 0.22, CEILING - 0.09, BACK + 0.16, 0.05, 0.08, 0.09, WHITE, 14); k.glass.ball(c.x1 - 0.22, CEILING - 0.09, BACK + 0.16, 0.05, 0.05, 0.05, INK, 10);
  // Bars over the high window.
  const w0 = c.name === 'HOLDING' ? 15.1 : c.x0 + 0.75; for (let x = w0 + 0.1; x < w0 + 1; x += 0.115) s.rod([x, 2.35, BACK + 0.06], [x, 2.8, BACK + 0.06], 0.0125, BARS, 7);
}

/** Pinned papers, photographs and red string on cork, facing `yaw`. */
function corkboard(k: Kits, x: number, y: number, z: number, yaw: number, w: number, h: number, strings: boolean): void {
  within(k, pose(x, y, z, yaw), () => {
    const s = k.solid, pins: [number, number][] = []; pad(s, -w / 2 - 0.05, -h / 2 - 0.05, 0, w / 2 + 0.05, h / 2 + 0.05, 0.03, 0x8a6238, 0.01); s.box(-w / 2, -h / 2, 0.03, w / 2, h / 2, 0.036, CORK); const n = Math.round(w / 0.36), m = Math.round(h / 0.38);
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const q = (i * 5 + j * 3) % 7; if (q === 6) continue; const u = -w / 2 + ((i + 0.5) * w) / n + ((q % 3) - 1) * 0.025, v = -h / 2 + ((j + 0.5) * h) / m + ((q % 2) - 0.5) * 0.05, a = 0.09 + (q % 2) * 0.03, b = q % 2 ? 0.09 : 0.13; s.box(u - a, v - b, 0.036, u + a, v + b, 0.041, [0xf7f4ea, 0xfff0a8, 0xdfe8ee, 0xf7f4ea, 0xe8d9c0, 0xf7f4ea][q]);
      if (q % 3 === 2) { s.box(u - a * 0.75, v - b * 0.4, 0.041, u + a * 0.75, v + b * 0.8, 0.043, 0x6f8494); s.box(u - a * 0.4, v - b * 0.4, 0.043, u + a * 0.4, v - b * 0.05, 0.0445, 0x33414d); s.box(u - a * 0.22, v - b * 0.05, 0.043, u + a * 0.22, v + b * 0.5, 0.0445, 0xc98a5e); } else for (let l = 0; l < 4; l++) s.box(u - a * 0.75, v + b * 0.6 - l * b * 0.36, 0.041, u + a * (l === 3 ? 0.1 : 0.7), v + b * 0.7 - l * b * 0.36, 0.0425, 0x7a838b); s.ball(u, v + b * 0.86, 0.045, 0.012, 0.012, 0.012, q % 2 ? RED : 0x2f6fb5, 6); pins.push([u, v + b * 0.86]); }
    if (strings) for (let i = 0; i + 3 < pins.length; i += 2) s.rod([pins[i][0], pins[i][1], 0.05], [pins[i + 3][0], pins[i + 3][1], 0.05], 0.004, RED, 4);
  });
}

/** Map of the coast with its causeways and patrol sectors, facing `yaw`. */
function coastMap(k: Kits, x: number, y: number, z: number, yaw: number, w: number, h: number, lit: boolean): void {
  within(k, pose(x, y, z, yaw), () => {
    const m = lit ? k.glow : k.solid, land = lit ? 0x1f4a5c : 0xf0e6c8, sea = lit ? 0x0a1c2c : 0xa8d4e2, line = lit ? 0x5fd0e8 : 0x8a7f66; pad(k.solid, -w / 2 - 0.05, -h / 2 - 0.05, -0.02, w / 2 + 0.05, h / 2 + 0.05, 0.02, INK, 0.012); const r = (a: number, b: number, c: number, d: number, o: number, q: number) => m.box((a - 0.5) * w, (b - 0.5) * h, 0.02, (c - 0.5) * w, (d - 0.5) * h, 0.02 + o, q);
    r(0, 0, 1, 1, 0.004, sea); r(0, 0, 0.56, 1, 0.007, land); r(0.68, 0.08, 0.78, 0.94, 0.007, land); r(0.86, 0.3, 0.95, 0.56, 0.007, land); for (const v of [0.22, 0.5, 0.78]) r(0.56, v - 0.008, 0.68, v + 0.008, 0.009, line); for (let i = 0; i < 6; i++) { r(0.05 + i * 0.09, 0.02, 0.058 + i * 0.09, 0.98, 0.009, line); r(0.01, 0.09 + i * 0.16, 0.55, 0.1 + i * 0.16, 0.009, line); }
    [[0.18, 0.62], [0.4, 0.34], [0.72, 0.7], [0.31, 0.85], [0.9, 0.42], [0.49, 0.13]].forEach(([u, v], i) => (lit ? k.glow : k.solid).ball((u - 0.5) * w, (v - 0.5) * h, 0.034, 0.03, 0.03, 0.01, [0x4d8bff, 0x4d8bff, RED, 0x54d98c, 0xffc93c, 0x4d8bff][i], 10));
  });
}

/** Room name over a door, facing `yaw`. */
const plate = (k: Kits, x: number, y: number, z: number, yaw: number, text: string, w = 1.05) => board(k, x, y, z, yaw, w, 0.24, text, '', NAVY, WHITE, STEEL, false);

function star(k: Kits, x: number, z: number, r: number, y: number, color: number): void {
  for (let i = 0; i < 5; i++) { const a = i * 1.2566 + Math.PI, p = (t: number, l: number): P3 => [x + Math.sin(t) * l, y, z + Math.cos(t) * l]; k.solid.poly([p(a, r), p(a + 0.6283, r * 0.42), [x, y, z], p(a - 0.6283, r * 0.42)], color); }
}
const ring = (k: Kits, x: number, z: number, r: number, y: number, color: number) => k.solid.poly(Array.from({ length: 40 }, (_, i): P3 => { const a = (i / 40) * Math.PI * 2; return [x + Math.sin(a) * r, y, z + Math.cos(a) * r]; }), color);

/** Everything built into the police station: glazed front desk, one-way mirror, dispatch wall, booking and the cells. */
export const precinct = ({ at, t }: SetStage): void => {
  const k = at(0), s = k.solid;
  // Chairs with somebody in them: the sitter is what you bump into.
  drawProp(k, 'office_chair', -3.9, 0, -11.2, Math.PI, 1, t); drawProp(k, 'office_chair', 3.9, 0, -11.2, Math.PI, 1, t); drawProp(k, 'office_chair', 0.6, 0, -6.32, 0, 1, t); drawProp(k, 'steel_chair', -8.3, 0, 0.95, Math.PI, 1, t);

  // Public lobby: seal in the floor and a desk behind security glass.
  ring(k, 0, 7.1, 1.75, 0.006, GOLD); ring(k, 0, 7.1, 1.66, 0.009, NAVY); ring(k, 0, 7.1, 1.18, 0.012, 0xf2efe4); star(k, 0, 7.1, 1.12, 0.015, GOLD); ring(k, 0, 7.1, 0.34, 0.018, NAVY);
  const z = 4.5, x1 = 2.4; pad(s, -6, 0, z - 0.09, x1, 1.06, z + 0.09, NAVY, 0.012); s.box(-6, 0, z + 0.09, x1, 0.12, z + 0.1, INK); for (let i = 0; i < 6; i++) pad(s, -5.9 + i * 1.38, 0.22, z + 0.085, -4.62 + i * 1.38, 0.96, z + 0.105, mix(NAVY, 0xffffff, 0.12), 0.008);
  pad(s, -6, 1.06, z - 0.3, x1 + 0.09, 1.12, z + 0.32, 0xd9d6cc, 0.015); s.box(-6, 2.42, z - 0.12, x1 + 0.12, 3.8, z + 0.12, NAVY); s.box(-6, 2.42, z + 0.12, x1 + 0.12, 2.48, z + 0.135, GOLD); s.box(-6, 3.7, z + 0.12, x1 + 0.12, 3.76, z + 0.135, GOLD); neonText(s, (u, y, o) => [-1.8 + u, y, z + 0.12 + o], 'SOL COAST POLICE', 0, 2.84, 0.5, 0.03, 0xf4f1e6);
  for (const x of [-6, -3.9, -1.8, 0.3, x1]) s.box(x - 0.035, 1.12, z - 0.045, x + 0.035, 2.42, z + 0.045, STEEL); k.clear.quad([-6, 1.12, z], [x1, 1.12, z], [x1, 2.42, z], [-6, 2.42, z], 0xcfe6e4); for (const x of [-4.95, -0.75]) { k.glass.rod([x, 1.6, z - 0.02], [x, 1.6, z + 0.03], 0.11, STEEL, 22); for (let i = -2; i <= 2; i++) s.box(x - 0.075, 1.595 + i * 0.03, z + 0.03, x + 0.075, 1.605 + i * 0.03, z + 0.034, INK); s.box(x - 0.24, 1.115, z - 0.14, x + 0.24, 1.128, z + 0.2, 0x6d7780); }
  pad(s, x1 - 0.08, 0, 2.02, x1 + 0.08, 1.06, z, NAVY, 0.012); s.box(x1 - 0.1, 2.42, 2.02, x1 + 0.12, 3.8, z, NAVY); k.clear.quad([x1, 1.06, 2], [x1, 1.06, z], [x1, 2.42, z], [x1, 2.42, 2], 0xcfe6e4); plate(k, 4.1, 2.62, 2.09, 0, 'STAFF ONLY', 1.25); board(k, 5.94, 2.3, 4.1, -Math.PI / 2, 1.9, 0.9, 'OPEN 24 HOURS', 'REPORTS   RECORDS   PERMITS', NAVY, 0xf4f1e6, GOLD, false); corkboard(k, -5.96, 1.85, 7.7, Math.PI / 2, 2.2, 1, false);

  // Squad room: case board, map, whiteboard and a glass wall into dispatch.
  corkboard(k, -1.9, 1.75, 1.96, Math.PI, 3, 1.35, true); coastMap(k, 1.75, 1.75, 1.95, Math.PI, 1.9, 1.35, false);
  within(k, pose(-5.95, 1.65, -1.3, Math.PI / 2), () => { pad(s, -1.15, -0.62, 0, 1.15, 0.62, 0.035, STEEL, 0.01); s.box(-1.1, -0.57, 0.035, 1.1, 0.57, 0.04, 0xfbfcfb); s.box(-0.9, -0.66, 0.02, 0.9, -0.62, 0.1, STEEL); const w = (u: number, y: number, o: number): P3 => [u, y, 0.04 + o]; neonText(s, w, 'NIGHT SHIFT', -0.3, 0.32, 0.14, 0.003, 0x2f5fa8); ['UNIT 12  CAUSEWAY', 'UNIT 14  AIRFIELD', 'UNIT 17  PORT SOL', 'UNIT 21  OCEAN DR'].forEach((t, i) => neonText(s, w, t, -0.3, 0.12 - i * 0.17, 0.09, 0.003, i === 2 ? RED : 0x39424b)); for (let i = 0; i < 4; i++) s.box(0.72, 0.12 - i * 0.17, 0.04, 0.82, 0.21 - i * 0.17, 0.044, i === 2 ? RED : 0x54b980); });
  s.box(-4.2, 0, -8.07, 1.4, 1.0, -7.93, BLOCK); s.box(-4.22, 1.0, -8.12, 1.42, 1.06, -7.88, NAVY); for (const x of [-4.17, -2.33, -0.47, 1.37]) s.box(x - 0.03, 1.06, -8.05, x + 0.03, 2.3, -7.95, NAVY); k.clear.quad([-4.2, 1.06, -8], [1.4, 1.06, -8], [1.4, 2.3, -8], [-4.2, 2.3, -8], 0xcfe6e4);
  plate(k, 3.15, 2.62, -7.92, 0, 'DISPATCH'); plate(k, -5.92, 2.62, 0.7, Math.PI / 2, 'INTERVIEW'); plate(k, -5.92, 2.62, -3.8, Math.PI / 2, 'OBSERVATION', 1.3); plate(k, -5.92, 2.62, -7, Math.PI / 2, 'EVIDENCE'); plate(k, 5.92, 2.62, -0.3, -Math.PI / 2, 'CUSTODY');

  // Interview room: padded walls, camera, and glass that is a mirror from inside and clear from next door.
  s.box(-9.6, 0, -2.07, -7, 1.0, -1.93, 0x9fb0bb); s.box(-9.64, 0.98, -2.1, -6.96, 1.04, -1.9, INK); k.glass.quad([-9.6, 1.04, -1.95], [-7, 1.04, -1.95], [-7, 2.1, -1.95], [-9.6, 2.1, -1.95], 0x7c919c, 0x9fb2bb); k.clear.quad([-9.6, 1.04, -2.05], [-7, 1.04, -2.05], [-7, 2.1, -2.05], [-9.6, 2.1, -2.05], 0x9fb8c4);
  for (let i = 0; i < 3; i++) pad(s, -10.47, 0.95, -1.75 + i * 1.2, -10.41, 2.15, -0.65 + i * 1.2, i % 2 ? 0x6d8494 : 0x5f7686, 0.02); for (let i = 0; i < 3; i++) pad(s, -10.2 + i * 1.25, 0.95, 1.92, -9.05 + i * 1.25, 2.15, 1.98, i % 2 ? 0x6d8494 : 0x5f7686, 0.02);
  s.rod([-10.3, 2.95, -1.8], [-10.1, 2.8, -1.6], 0.02, STEEL, 6); within(k, pose(-10.05, 2.78, -1.55, 0.72, 0.3), () => { pad(s, -0.05, -0.045, -0.12, 0.05, 0.045, 0.1, WHITE, 0.012); k.glass.rod([0, 0, 0.1], [0, 0, 0.12], 0.03, INK, 12); k.glow.box(0.028, 0.026, 0.1, 0.038, 0.036, 0.104, 0xff4a3c); });
  within(k, pose(-9.9, 1.75, -4.94, 0), () => screen(k, 0, 0, 0.05, 0.9, 0.55, 0x3f8fe0, 4)); corkboard(k, -8.1, 1.7, -4.96, 0, 1.4, 0.95, false);

  // Dispatch: live map and camera feeds over the desks.
  coastMap(k, 0, 2.1, -13.93, 0, 3.4, 1.7, true); for (const side of [-1, 1]) for (let i = 0; i < 4; i++) within(k, pose(side * (2.75 + (i % 2) * 1.35), 2.55 - Math.floor(i / 2) * 0.86, -13.93), () => screen(k, 0, 0, 0.03, 1.2, 0.7, [0x3f8fe0, 0x2fae7a, 0xe0a13f, 0xc94f4f][(i + (side > 0 ? 2 : 0)) % 4], 5));
  board(k, -5.94, 2.3, -11, Math.PI / 2, 1.7, 0.5, '911 CALLS', '', INK, 0xff6b52, STEEL);

  // Evidence store.
  board(k, -9.3, 2.45, -13.94, 0, 2.6, 0.62, 'EVIDENCE', 'SIGN IN - SIGN OUT', NAVY, 0xf4f1e6, GOLD, false); s.box(-12, 0.004, -6.95, -6.2, 0.008, -6.85, 0xffc93c);

  // Booking: counter wall, height chart and the sally port the patrol cars back up to.
  neonText(s, (u, y, o) => [11.4 - u, y, 2.98 - o], 'BOOKING', 0, 2.3, 0.5, 0.04, NAVY); corkboard(k, 12.4, 1.65, 2.96, Math.PI, 1.3, 0.8, false); within(k, pose(10.9, 1.85, 2.94, Math.PI), () => { for (const [i, u] of [-0.42, 0.42].entries()) { pad(s, u - 0.4, -0.26, 0, u + 0.4, 0.26, 0.04, INK, 0.012); for (let j = 0; j < 4; j++) { const a = u - 0.37 + (j % 2) * 0.375, b = -0.23 + Math.floor(j / 2) * 0.235; k.glow.box(a, b, 0.04, a + 0.365, b + 0.225, 0.044, mix(0x8fb0c0, 0x2c3e4c, ((i + j) % 3) * 0.25)); k.glow.box(a + 0.05, b + 0.03, 0.044, a + 0.2, b + 0.08, 0.047, 0x2b55a3); k.glow.box(a + 0.27, b + 0.05, 0.044, a + 0.32, b + 0.12, 0.047, 0xe9eef0); } } });
  const e = 15.98; s.box(e - 0.01, 0.9, 1.2, e, 2.3, 2.85, 0xf4f2ea); [['5-0', 1.524], ['5-6', 1.676], ['6-0', 1.829], ['6-6', 1.981], ['7-0', 2.134]].forEach(([t, y]) => { s.box(e - 0.014, +y - 0.006, 1.2, e - 0.01, +y + 0.006, 2.85, INK); for (const v of [1.36, 2.69]) neonText(s, (u, q, o) => [e - 0.014 - o, q, v + u], String(t), 0, +y + 0.02, 0.085, 0.003, INK); });
  for (let i = 0; i < 17; i++) pad(s, e - 0.09, 0.02 + i * 0.158, -3.2, e - 0.02, 0.17 + i * 0.158, 0.2, i % 2 ? 0xa9b4bb : 0x9ba7af, 0.012); for (const v of [-3.28, 0.2]) { s.box(e - 0.16, 0, v, e, 2.86, v + 0.09, NAVY); for (let i = 0; i < 6; i++) s.box(e - 0.165, 0.1 + i * 0.22, v - 0.002, e - 0.16, 0.21 + i * 0.22, v + 0.092, 0xffc93c); } s.box(e - 0.24, 2.7, -3.3, e, 2.98, 0.3, NAVY); neonText(s, (u, y, o) => [e - 0.24 - o, y, -1.5 + u], 'SALLY PORT', 0, 2.76, 0.15, 0.008, WHITE); k.glow.ball(e - 0.14, 3.06, -1.5, 0.07, 0.06, 0.07, RED, 12);
  s.box(9.4, 0.004, -0.35, 15.6, 0.008, -0.27, RED); s.box(14.7, 0.004, 1.55, 15.3, 0.008, 1.62, 0xffc93c); s.box(14.7, 0.004, 2.18, 15.3, 0.008, 2.25, 0xffc93c); plate(k, 7.9, 2.62, -3.92, 0, 'CELLS');
  // Wired glass from booking onto the cell corridor.
  s.box(12.9, 0, -4.08, 15.2, 1.0, -3.92, BLOCK); s.box(12.86, 0.98, -4.12, 15.24, 1.04, -3.88, NAVY); k.clear.quad([12.9, 1.04, -4], [15.2, 1.04, -4], [15.2, 2.3, -4], [12.9, 2.3, -4], 0xcfe6e4); for (let x = 13.1; x < 15.2; x += 0.2) s.box(x - 0.003, 1.04, -4.003, x + 0.003, 2.3, -3.997, STEEL); for (let y = 1.2; y < 2.3; y += 0.2) s.box(12.9, y - 0.003, -4.003, 15.2, y + 0.003, -3.997, STEEL);

  // Cell block.
  for (const c of CELLS) cell(k, c); for (const x of [8.5, 11, 13.5]) { s.box(x - 0.08, 0, BACK, x + 0.08, CEILING, FRONT, mix(BLOCK, 0, 0.1)); s.box(x - 0.085, 0, BACK, x + 0.085, 0.1, FRONT, 0x9a9c94);
    // Blocks on both faces.
    for (const e of [-1, 1]) for (let y = 0.1, i = 0; y < CEILING - 0.01; y += 0.2, i++) for (let v = BACK - (i % 2) * 0.2; v < FRONT; v += 0.4) { const a = Math.max(BACK, v + 0.004), b = Math.min(FRONT, v + 0.396), c = y + 0.004, d = Math.min(CEILING, y + 0.196), u = x + e * 0.084, q = mix(0xefece1, 0xffffff, ((i * 5 + Math.round(v * 3)) % 4) * 0.03); if (e > 0) s.quad([u, c, b], [u, c, a], [u, d, a], [u, d, b], q); else s.quad([u, c, a], [u, c, b], [u, d, b], [u, d, a], q); } } pad(s, 16.36, 0, BACK, 16.48, 1.25, -10.05, BLOCK, 0.015);
  s.box(6.2, 0.004, -6.55, 17.8, 0.008, -6.47, 0xffc93c); for (const x of [8, 12, 16]) { s.box(x - 0.62, CEILING - 0.05, -5.86, x + 0.62, CEILING, -5.54, DARK); k.glow.box(x - 0.58, CEILING - 0.062, -5.82, x + 0.58, CEILING - 0.045, -5.58, 0xf4f8ff); } board(k, 17.94, 1.9, -5.7, -Math.PI / 2, 2.4, 0.62, 'NO WEAPONS', 'BEYOND THIS POINT', RED, WHITE, WHITE, false);
};
