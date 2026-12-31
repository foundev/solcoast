import { SQUARE_THINGS, type SquareThing } from '../world/cityData';
import { container } from './docks';
import { hedge } from './fences';
import { buildCafeTable, buildShrub } from './garden';
import { type Cells, areaAt, fill, groundAt } from './ground';
import { neonText } from './lettering';
import type { Kits, P3 } from './meshKit';
import { buildTree } from './neighborhoods';
import { DARK, STEEL, WHITE } from './props/core';

type Shape = (u: number, v: number) => boolean;
const box = (u: number, v: number, u0: number, u1: number, v0: number, v1: number) => u > u0 && u < u1 && v > v0 && v < v1;
const TAU = Math.PI * 2;

/** One city block's open ground. Distances are measured from its middle, 33 m to each edge. */
class Square {
  constructor(private readonly ground: Cells, private readonly standing: Cells, readonly x: number, readonly z: number) {}

  /** Lays one flat colour wherever `inside` says so. Later layers need a higher `up`. */
  lay(inside: Shape, color: number, up: number, step = 1.5): void {
    fill(this.ground, { x0: this.x - 33, x1: this.x + 33, z0: this.z - 33, z1: this.z + 33 }, step, (x, z) => inside(x - this.x, z - this.z), (x, z) => groundAt(x, z) + up, () => color);
  }

  /** Tiles in a circle, taking the colours in turn. */
  ring(u: number, v: number, r0: number, r1: number, n: number, colors: readonly number[], up: number): void {
    const k = this.ground.at(this.x + u, this.z + v).solid, at = (i: number, r: number): P3 => { const x = this.x + u + Math.sin((i / n) * TAU) * r, z = this.z + v + Math.cos((i / n) * TAU) * r; return [x, groundAt(x, z) + up, z]; };
    for (let i = 0; i < n; i++) { const c = colors[i % colors.length]; k.quad(at(i, r1), at(i + 1, r1), at(i + 1, r0), at(i, r0), c, c, 9); }
  }

  strip(u0: number, u1: number, v0: number, v1: number, color: number, up: number): void {
    const [x0, x1, z0, z1] = [this.x + u0, this.x + u1, this.z + v0, this.z + v1], y = groundAt((x0 + x1) / 2, (z0 + z1) / 2) + up;
    this.ground.at((x0 + x1) / 2, (z0 + z1) / 2).solid.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], color, color, 9);
  }

  /** One flat piece with four corners of its own. */
  paint(corners: readonly P3[], color: number): void {
    this.ground.at(corners[0][0], corners[0][2]).solid.quad(corners[0], corners[1], corners[2], corners[3], color, color, 9);
  }

  shrub(u: number, v: number, size: number): void {
    const x = this.x + u, z = this.z + v;
    buildShrub(this.standing.at(x, z), `sq${x.toFixed(1)},${z.toFixed(1)}`, x, groundAt(x, z), z, size);
  }

  hedge(u0: number, v0: number, u1: number, v1: number, h: number): void {
    const x = this.x + (u0 + u1) / 2, z = this.z + (v0 + v1) / 2;
    hedge(this.standing.at(x, z).solid, this.x + u0, this.z + v0, this.x + u1, this.z + v1, groundAt(x, z), h, 0.28);
  }
}

/** Palm Plaza, downtown: eight lawns round the fountain, with coral rings in the paving. */
function palmPlaza(s: Square, lawn: number): void {
  s.lay((u, v) => Math.abs(u) < 32 && Math.abs(v) < 32, 0xf0e6d6, 0.03, 6);
  for (const [r, c] of [[9, 0xff8f7a], [13.5, 0x5fc4bd], [17.6, 0xff8f7a]]) s.ring(0, 0, r, r + 0.9, 48, [c, c, 0xfaf4e8], 0.045);
  s.lay((u, v) => { const r = Math.hypot(u, v); return Math.abs(u) < 31 && Math.abs(v) < 31 && r > 19.6 && Math.min(Math.abs(u), Math.abs(v)) > 2.3 && Math.abs(Math.abs(u) - Math.abs(v)) > 2.6 && !box(u, v, -23.5, -11.5, -23, -12) && !box(u, v, -22, -13, 14.5, 20.5); }, lawn, 0.06);
  for (let i = 0; i < 8; i++) for (let j = -2; j <= 2; j++) { const a = ((i + 0.5) / 8) * TAU + j * 0.075, r = 20.9; if (Math.abs(Math.sin(a) * r) > 3 && Math.abs(Math.cos(a) * r) > 3) s.shrub(Math.sin(a) * r, Math.cos(a) * r, 0.42); }
}

/** Coral Park: a Spanish garden with a blue-tiled fountain court. */
function coralPark(s: Square, lawn: number): void {
  const paths: Shape = (u, v) => box(u, v, -16.5, 11.6, -20, 20) || Math.abs(v) < 1.6 || Math.abs(u + 2.5) < 1.6 || Math.hypot(u - 21, v) < 8.6 || box(u, v, -26.5, -15.5, -22.5, -13.5);
  s.lay((u, v) => Math.abs(u) < 31 && Math.abs(v) < 31 && !paths(u, v), lawn, 0.035);
  for (const [r, colors] of [[4.2, [0x2f6fa3, 0xfaf4e6]], [5.3, [0xf0b43c, 0x2f6fa3]], [6.4, [0xfaf4e6, 0x2f6fa3]]] as const) s.ring(21, 0, r, r + 1.02, 36, colors, 0.04);
  for (let i = 0; i < 28; i++) { const a = (i / 28) * TAU; if (Math.abs(Math.cos(a)) > 0.22 && Math.abs(Math.sin(a)) > 0.22) s.shrub(21 + Math.sin(a) * 9.4, Math.cos(a) * 9.4, 0.42); }
  for (const e of [-1, 1]) { s.hedge(-15.5, e * 21, -4.6, e * 21, 0.7); s.hedge(-0.4, e * 21, 10.6, e * 21, 0.7); }
}

/** Banyan Grove: shell paths winding through deep green, thick with ferns. */
function banyanGrove(s: Square, lawn: number): void {
  const loop = (u: number, v: number) => Math.abs(Math.hypot(u / 1.12, v) - 16.4) < 1.2, gates: Shape = (u, v) => (Math.abs(v - 4.5) < 1.2 && Math.abs(u) > 17) || (Math.abs(u - 5) < 1.2 && Math.abs(v) > 15.6), bridge: Shape = (u, v) => Math.abs(v) < 1.5 && Math.abs(u) > 8 && Math.abs(u) < 18;
  s.lay((u, v) => Math.abs(u) < 32.5 && Math.abs(v) < 32.5 && !loop(u, v) && !gates(u, v) && !bridge(u, v) && Math.hypot(u, v + 21) > 3.4, lawn, 0.035, 1.3);
  for (let i = 0; i < 90; i++) { const a = i * 2.39996, r = 18.6 + ((i * 7) % 13), u = Math.sin(a) * r * 1.1, v = Math.cos(a) * r; if (Math.abs(u) < 31 && Math.abs(v) < 31 && !gates(u * 0.96, v) && !gates(u, v)) s.shrub(u, v, 0.45 + (i % 4) * 0.14); }
}

/** Biscayne Reserve Plaza: clipped lawns in a chequered court, a palm in each. */
function reservePlaza(s: Square, lawn: number): void {
  for (let i = 0; i < 16; i++) for (let j = 0; j < 16; j++) if ((i + j) % 2) s.strip(-32 + i * 4, -28 + i * 4, -32 + j * 4, -28 + j * 4, 0xd3d8d8, 0.02);
  const beds = [[-28, -28], [-28, -12], [-28, 3], [-14, -28], [-14, -12], [-14, 3], [1, -28], [16, -28]];
  for (const [u, v] of beds) { s.strip(u - 0.5, u + 10.5, v - 0.5, v + 10.5, 0xf6f3ea, 0.04); s.strip(u, u + 10, v, v + 10, lawn, 0.055); s.hedge(u + 0.4, v + 0.5, u + 9.6, v + 0.5, 0.45); s.hedge(u + 0.4, v + 9.5, u + 9.6, v + 9.5, 0.45); }
  s.ring(-16, 0.5, 1.2, 2.2, 24, [0xe0b45a, 0xf6f3ea], 0.045);
}

/** Wynwood Courtyard: a mural painted across the ground, with bars in old containers. */
function muralYard(s: Square, lawn: number): void {
  const yard: Shape = (u, v) => Math.hypot(Math.max(0, Math.abs(u - 17) - 11), Math.max(0, Math.abs(v) - 27)) < 3;
  s.lay(yard, 0x1d4e63, 0.03);
  const waves: readonly (readonly [number, number, number, number, number])[] = [[-21, 4.4, 0.16, 3, 0xff6b6b], [-13, 3, 0.16, 3, 0xffc145], [-6.5, 2.6, 0.2, 4, 0x2ec4b6], [2, 3.4, 0.14, 5, 0xff5ca8], [10, 2.7, 0.14, 5, 0xfaf4e6], [18, 3.6, 0.18, 4, 0x6c5ce7], [25.5, 2.4, 0.18, 4, 0xff9f45]];
  waves.forEach(([at, wide, bend, lift, color], i) => s.lay((u, v) => yard(u, v) && Math.abs(v - at - Math.sin(u * bend + i) * lift) < wide / 2 + Math.sin(u * 0.31 + i * 2) * 0.7, color, 0.036 + i * 0.004, 1.2));
  for (const [u, v, r, c] of [[9, -23, 3, 0xfaf4e6], [25, -8, 3.4, 0xffc145], [11, 23, 2.8, 0x2ec4b6], [26, 14, 2.6, 0xff6b6b]] as const) { s.ring(u, v, 0.01, r, 30, [c], 0.07); s.ring(u, v, 0.01, r * 0.55, 24, [0x1d4e63], 0.075); }
  s.lay((u, v) => box(u, v, -29.5, 0.5, -30.5, -11.5), lawn, 0.035);
  for (let i = 0; i < 12; i++) s.shrub(-28 + i * 2.45, -12.3, 0.4);
}

/** Everglade Stunt Yard: tar, a start line, arrows up the ramp and a target to land on. */
function stuntYard(s: Square): void {
  s.lay((u, v) => Math.abs(u) < 32 && Math.abs(v) < 32, 0x555b63, 0.025, 6);
  for (const e of [-1, 1]) { s.strip(-31.4, 31.4, e * 31 - 0.12, e * 31 + 0.12, WHITE, 0.04); s.strip(e * 31 - 0.12, e * 31 + 0.12, -31, 31, WHITE, 0.04); }
  for (let i = 0; i < 4; i++) for (let j = 0; j < 20; j++) s.strip(18 + i * 0.62, 18.62 + i * 0.62, -6.2 + j * 0.62, -5.58 + j * 0.62, (i + j) % 2 ? DARK : WHITE, 0.045);
  s.ring(0, 0, 17, 17.5, 60, [0xffc93c, 0xffc93c, 0x555b63], 0.04);
  for (let i = 0; i < 4; i++) for (const e of [-1, 1]) { const v = 10 + i * 4.4, x = s.x, z = s.z + v, y = groundAt(x, z) + 0.045, q: P3[] = [[x, y, z + 1.1], [x + e * 2.6, y, z + 3.1], [x + e * 2.6, y, z + 2], [x, y, z]]; if (e < 0) q.reverse(); s.paint(q, i % 2 ? 0xff5ca8 : 0xffc93c); }
  for (const [r, c] of [[4.4, 0xf4f0e6], [3.3, 0xe5533d], [2.2, 0xf4f0e6], [1.1, 0xe5533d]]) s.ring(0, -25, 0.01, r, 32, [c], 0.04 + (4.4 - r) * 0.004);
}

/** Tiered benches along Z, stepping up towards -X. */
export function bleachers(k: Kits, x: number, z: number, y: number, half: number): void {
  for (let i = 0; i < 4; i++) { const a = x + 1.6 - i * 0.7; k.solid.box(a - 0.3, y + 0.3 + i * 0.38, z - half, a + 0.3, y + 0.38 + i * 0.38, z + half, [0xe8714a, 0xffc93c, 0x2a7f78, 0xf2d4a2][i]); for (let v = -half + 0.4; v < half; v += (half * 2 - 0.8) / 3 - 0.001) k.solid.box(a - 0.05, y, z + v - 0.05, a + 0.05, y + 0.3 + i * 0.38, z + v + 0.05, STEEL); }
}

/** The solid things, each on the footprint the game gives it. */
function stand(k: Kits, t: SquareThing, y: number, i: number): void {
  const { cx: x, cz: z } = t, s = k.solid;
  if (t.kind === 'royal' || t.kind === 'bloom') buildTree(k, t.kind, `square${i}`, x, y, z);
  else if (t.kind === 'table') buildCafeTable(k, x, y, z, [0xff6b6b, 0x2ec4b6, 0xffc145][i % 3], 0xfdfbf5, i * 0.6);
  else if (t.kind === 'stand') bleachers(k, x, z, y, t.halfD);
  else if (t.kind === 'statue') {
    // A gilded coin on edge.
    s.box(x - 0.9, y, z - 0.9, x + 0.9, y + 0.35, z + 0.9, 0xe9e4d8); s.box(x - 0.6, y + 0.35, z - 0.6, x + 0.6, y + 1.5, z + 0.6, 0xf6f3ea); s.box(x - 0.72, y + 1.5, z - 0.72, x + 0.72, y + 1.62, z + 0.72, 0xe9e4d8);
    s.rod([x - 0.16, y + 2.95, z], [x + 0.16, y + 2.95, z], 1.35, 0xe0ad3e, 36); s.rod([x - 0.2, y + 2.95, z], [x + 0.2, y + 2.95, z], 1.05, 0xf0c868, 36); s.rod([x - 0.23, y + 2.95, z], [x + 0.23, y + 2.95, z], 0.36, 0xe0ad3e, 5);
  } else if (t.kind === 'totem') {
    s.box(x - 0.8, y, z - 0.8, x + 0.8, y + 1.2, z + 0.8, 0xffc145); s.ball(x, y + 1.95, z, 0.78, 0.78, 0.78, 0xff5ca8, 18); s.turned(x, y + 2.7, z, 1.2, 0.8, 1.2, 0.785, 0x2ec4b6); s.round(x, y + 3.5, z, 0.75, 0.02, 1.4, 0xff6b6b, 20);
  } else if (t.kind === 'bar') {
    const south = z > -245 ? -1 : 1, front = z + south * 1.22; container(k, x, y, z, t.halfW * 2, i % 2 ? 0x2ec4b6 : 0xff6b6b);
    s.box(x - 2.1, y + 0.95, Math.min(front, front + south * 0.45), x + 2.1, y + 1.03, Math.max(front, front + south * 0.45), 0xb07a4c); const q: P3[] = [[x - 2, y + 1.03, front + south * 0.03], [x + 2, y + 1.03, front + south * 0.03], [x + 2, y + 2.2, front + south * 0.03], [x - 2, y + 2.2, front + south * 0.03]]; if (south < 0) q.reverse(); k.room.quad(q[0], q[1], q[2], q[3], 0xffd9a0);
    for (let a = 0; a < 8; a++) { const p: P3[] = [[x - 2.2 + a * 0.55, y + 2.35, front], [x - 1.65 + a * 0.55, y + 2.35, front], [x - 1.65 + a * 0.55, y + 2.05, front + south * 1.2], [x - 2.2 + a * 0.55, y + 2.05, front + south * 1.2]]; k.leaf.quad(p[0], p[1], p[2], p[3], a % 2 ? 0xfaf4e6 : 0xffc145); }
    neonText(k.glow, (u, v, o) => [x + south * u, v, front + south * o], south > 0 ? 'TACOS' : 'JUGO', 0, y + 2.65, 0.75, 0.1, south > 0 ? 0xffc145 : 0xff5ca8);
  } else if (t.kind === 'tyres') {
    const along = t.halfW > t.halfD, long = Math.max(t.halfW, t.halfD), n = Math.round((long * 2) / 0.72);
    for (let a = 0; a < n; a++) for (let h = 0; h < 3; h++) { const d = -long + ((a + 0.5) * long * 2) / n; s.round(x + (along ? d : 0), y + h * 0.25, z + (along ? 0 : d), 0.34, 0.34, 0.23, (a + h) % 4 === 0 ? 0xe5533d : (a + h) % 4 === 2 ? WHITE : 0x2a2d33, 12); }
  } else s.round(x, y, z, 0.11, 0.08, t.kind === 'mast' ? 5 : 6, t.kind === 'mast' ? 0x3a3f48 : 0xe5533d, 10);
}

/** Things that hang between two posts: painted arches, a start banner, strings of lamps. */
function span(k: Kits, a: SquareThing, b: SquareThing, y: number, i: number): void {
  if (a.kind === 'leg') {
    const mx = (a.cx + b.cx) / 2, mz = (a.cz + b.cz) / 2, dx = (b.cx - a.cx) / 2, dz = (b.cz - a.cz) / 2, n = 22, color = [0xff5ca8, 0x6c5ce7][i % 2], at = (j: number): P3 => { const t = (j / n) * Math.PI; return [mx - Math.cos(t) * dx, y + 1.4 + Math.sin(t) * 2.5, mz - Math.cos(t) * dz]; };
    for (const p of [a, b]) k.solid.round(p.cx, y, p.cz, 0.42, 0.42, 1.45, color, 16);
    for (let j = 0; j < n; j++) k.solid.rod(at(j), at(j + 1), 0.42, j % 6 < 3 ? color : 0xfaf4e6, 14);
  } else if (a.kind === 'post') {
    k.solid.box(a.cx - 0.12, y + 4.6, a.cz, a.cx + 0.12, y + 6, b.cz, 0x23272e); neonText(k.glow, (u, v, o) => [a.cx + 0.13 + o, v, (a.cz + b.cz) / 2 - u], 'START', 0, y + 4.85, 0.9, 0.03, 0xffc93c); neonText(k.glow, (u, v, o) => [a.cx - 0.13 - o, v, (a.cz + b.cz) / 2 + u], 'FINISH', 0, y + 4.85, 0.9, 0.03, 0xff5ca8);
  } else {
    const n = 14, at = (j: number): P3 => { const t = j / n; return [a.cx + (b.cx - a.cx) * t, y + 4.9 - Math.sin(t * Math.PI) * 1.1, a.cz + (b.cz - a.cz) * t]; };
    for (let j = 0; j < n; j++) { k.solid.rod(at(j), at(j + 1), 0.012, DARK, 4); if (j) { const p = at(j); k.glow.ball(p[0], p[1] - 0.09, p[2], 0.075, 0.09, 0.075, [0xffe0a0, 0xff8fbf, 0x8fe8df][j % 3], 6); } }
  }
}

/** Paves and plants the six public squares, no two alike. */
export function paveSquares(ground: Cells, standing: Cells): void {
  const lay = (x: number, z: number, draw: (s: Square, lawn: number) => void) => draw(new Square(ground, standing, x, z), areaAt(x, z).lawn);
  lay(25, 25, palmPlaza); lay(-335, 25, coralPark); lay(-515, -65, banyanGrove); lay(-155, -65, reservePlaza); lay(-155, -245, muralYard); lay(-695, -245, stuntYard);
  SQUARE_THINGS.forEach((t, i) => { if (t.kind !== 'leg') stand(standing.at(t.cx, t.cz), t, groundAt(t.cx, t.cz), i); });
  for (const kind of ['leg', 'post'] as const) { const l = SQUARE_THINGS.filter((t) => t.kind === kind); for (let i = 0; i + 1 < l.length; i += 2) span(standing.at(l[i].cx, l[i].cz), l[i], l[i + 1], groundAt(l[i].cx, l[i].cz), i / 2); }
  const masts = SQUARE_THINGS.filter((t) => t.kind === 'mast');
  masts.forEach((a, i) => { for (const b of masts.slice(i + 1)) span(standing.at(a.cx, a.cz), a, b, groundAt(a.cx, a.cz), i); });
}
