import * as THREE from 'three';
import { BOWL, type Gap, HIGH_AISLES, HOOP_Z, LOW_AISLES, PASSAGES, RING_BOX, STAGE_BOX, type Side, TUNNELS, arenaStage, floorCrowd, STOREY } from '../world/arenaInside';
import { neonText } from './lettering';
import { type Kits, MeshKit, type P3, newKits, seeded } from './meshKit';
import { INK, STEEL, WHITE, pad, pose, within } from './props/core';
import type { SetStage } from './roomSets';
import { clock, meshesOf, surfaces } from './surfaces';

const TEAL = 0x1f9fb0, CORAL = 0xff6f5e, SUN = 0xffc145, PINK = 0xff5ca8, STEP = 0xb9b5aa, STEP_DARK = 0x8f8c84, NIGHT = 0x17323d;

// ─── The line round the court ───────────────────────────────────────────────
/** A spot on the line; `at(d)` is where it lies d metres outside the barrier, and `out` points away from the court. */
interface Post { at(d: number): readonly [number, number]; out: readonly [number, number] }
type Kind = 'seats' | 'aisle' | 'open';
interface Stretch { kind: Kind; side: Side | 'corner'; key: string; post(t: number): Post; /** Pieces needed to look smooth. */ n: number; length(d: number): number; mid: number }

const SX = BOWL.hx - BOWL.corner, SZ = BOWL.hz - BOWL.corner;
function stretches(cuts: readonly { side: Side; min: number; max: number; kind: Kind }[]): Stretch[] {
  const out: Stretch[] = [];
  const straight = (side: Side) => {
    const s = side[1] === '+' ? 1 : -1, onX = side[0] === 'x', half = onX ? SZ : SX, mine = cuts.filter((c) => c.side === side).sort((a, b) => a.min - b.min);
    const add = (a: number, b: number, kind: Kind) => { if (b - a > 0.05) out.push({ kind, side, key: `${side}${(a + b) / 2 > 0 ? 'b' : 'a'}`, n: 1, mid: (a + b) / 2, length: () => b - a, post: (t) => { const u = a + (b - a) * t; return onX ? { at: (d) => [s * (BOWL.hx + d), u], out: [s, 0] } : { at: (d) => [u, s * (BOWL.hz + d)], out: [0, s] }; } }); };
    let from = -half;
    for (const c of mine) { add(from, c.min, 'seats'); add(c.min, c.max, c.kind); from = c.max; }
    add(from, half, 'seats');
  };
  for (const side of ['x+', 'x-', 'z+', 'z-'] as const) straight(side);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) out.push({ kind: 'seats', side: 'corner', key: `c${sx}${sz}`, n: 9, mid: 0, length: (d) => ((BOWL.corner + d) * Math.PI) / 2, post: (t) => { const a = (t * Math.PI) / 2, c = Math.cos(a) * sx, s = Math.sin(a) * sz; return { at: (d) => [sx * SX + c * (BOWL.corner + d), sz * SZ + s * (BOWL.corner + d)], out: [c, s] }; } });
  return out;
}
const cutsOf = (list: readonly Gap[], half: number, kind: Kind) => list.map((g) => ({ side: g.side, min: g.at - half, max: g.at + half, kind }));
const LOWER = stretches([...cutsOf(LOW_AISLES, BOWL.aisle, 'aisle'), ...TUNNELS.map((t) => ({ side: 'z-' as const, min: t.min, max: t.max, kind: 'open' as const }))]);
const UPPER = stretches([...cutsOf(HIGH_AISLES, BOWL.aisle, 'aisle'), ...cutsOf(PASSAGES, BOWL.passage, 'open')]);
const PORTALS = stretches(cutsOf(LOW_AISLES, 1, 'open'));

/** A four-cornered face turned to look along `want`. */
function look(m: MeshKit, a: P3, b: P3, c: P3, d: P3, want: P3, color: number): void {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const dot = (u[1] * v[2] - u[2] * v[1]) * want[0] + (u[2] * v[0] - u[0] * v[2]) * want[1] + (u[0] * v[1] - u[1] * v[0]) * want[2];
  if (dot >= 0) m.quad(a, b, c, d, color); else m.quad(d, c, b, a, color);
}
type Facing = 'up' | 'down' | 'in' | 'out';
/** Runs a flat strip along a stretch, from height y0 at distance d0 to y1 at d1. */
function strip(m: MeshKit, s: Stretch, d0: number, y0: number, d1: number, y1: number, face: Facing, color: number): void {
  for (let i = 0; i < s.n; i++) {
    const p = s.post(i / s.n), q = s.post((i + 1) / s.n), a = p.at(d0), b = q.at(d0), c = q.at(d1), e = p.at(d1), o = [(p.out[0] + q.out[0]) / 2, (p.out[1] + q.out[1]) / 2];
    look(m, [a[0], y0, a[1]], [b[0], y0, b[1]], [c[0], y1, c[1]], [e[0], y1, e[1]], face === 'up' ? [0, 1, 0] : face === 'down' ? [0, -1, 0] : face === 'in' ? [-o[0], 0, -o[1]] : [o[0], 0, o[1]], color);
  }
}
/** The wall across the end of a stretch, under a line of heights. */
function cheek(m: MeshKit, p: Post, toward: P3, points: readonly (readonly [d: number, y: number])[], base: number, color: number): void {
  for (let i = 0; i + 1 < points.length; i++) { const [d0, y0] = points[i], [d1, y1] = points[i + 1], a = p.at(d0), b = p.at(d1); if (Math.abs(d1 - d0) > 0.001) look(m, [a[0], base, a[1]], [b[0], base, b[1]], [b[0], y1, b[1]], [a[0], y0, a[1]], toward, color); }
}

interface Tier { list: readonly Stretch[]; first: number; rows: number; base: number; rise: number; floor: number }
const LOW: Tier = { list: LOWER, first: 0, rows: BOWL.lowRows, base: 0, rise: BOWL.lowRise, floor: 1 }, HIGH: Tier = { list: UPPER, first: BOWL.highWalk, rows: BOWL.highRows, base: STOREY * 2, rise: BOWL.highRise, floor: 2 };

function raiseTier(k: Kits, t: Tier): void {
  const s = k.solid, D = BOWL.tread, row = (i: number) => t.base + (i + 0.5) * t.rise, top = t.base + t.rows * t.rise;
  for (const p of t.list) {
    if (p.kind === 'open') {
      // The seats on both sides end in a wall with a rail on it.
      const line: [number, number][] = []; for (let i = 0; i < t.rows; i++) line.push([t.first + i * D, row(i) + 0.9], [t.first + (i + 1) * D, row(i) + 0.9]);
      for (const [e, dir] of [[0, 1], [1, -1]] as const) { const q = p.post(e), n = p.post(1 - e), a = q.at(0), b = n.at(0), l = Math.hypot(b[0] - a[0], b[1] - a[1]); void dir; const to: P3 = [(b[0] - a[0]) / l, 0, (b[1] - a[1]) / l]; cheek(s, q, to, line, t.base, 0xe6ddc9); cheek(s, q, [-to[0], 0, -to[2]], line, t.base, 0xd8cfbb); for (let i = 0; i < line.length; i += 2) { const u = q.at(line[i][0]), v = q.at(line[i][0] + D); s.rod([u[0], line[i][1], u[1]], [v[0], line[i][1], v[1]], 0.04, TEAL, 6); } }
      continue;
    }
    if (p.kind === 'aisle') {
      const h = t.rise / 2, w = D / 2;
      for (let i = 0; i < t.rows * 2; i++) { const y = t.base + (i + 0.5) * h, d = t.first + i * w; strip(s, p, d, i ? y - h : t.base, d, y, 'in', STEP_DARK); strip(s, p, d, y, d + w, y, 'up', 0xc9c4b6); strip(s, p, d, y + 0.004, d + 0.06, y + 0.004, 'up', SUN); }
      strip(s, p, t.first + t.rows * D, top - h, t.first + t.rows * D, top, 'in', STEP_DARK);
      continue;
    }
    for (let i = 0; i < t.rows; i++) { const y = row(i), d = t.first + i * D; strip(s, p, d, i ? row(i - 1) : t.base, d, y, 'in', STEP_DARK); strip(s, p, d, y, d + D, y, 'up', STEP); }
    strip(s, p, t.first + t.rows * D, row(t.rows - 1), t.first + t.rows * D, top, 'in', STEP_DARK);
  }
}

function rail(k: Kits, list: readonly Stretch[], d: number, y: number, high: number, skip: readonly Kind[], glass: boolean): void {
  for (const p of list) {
    if (skip.includes(p.kind)) continue;
    const n = Math.max(1, Math.round(p.length(d) / 2.4)), m = p.n > 1 ? Math.max(p.n, n) : n;
    for (let i = 0; i < m; i++) { const a = p.post(i / m).at(d), b = p.post((i + 1) / m).at(d); k.solid.rod([a[0], y + high, a[1]], [b[0], y + high, b[1]], 0.035, 0xe9eef0, 6); k.solid.rod([a[0], y, a[1]], [a[0], y + high, a[1]], 0.026, STEEL, 6); if (glass) k.clear.quad([a[0], y + 0.08, a[1]], [b[0], y + 0.08, b[1]], [b[0], y + high - 0.08, b[1]], [a[0], y + high - 0.08, a[1]], 0xd8f2f4); }
  }
}

function raiseShell(k0: Kits, k1: Kits, k2: Kits): void {
  const low = STOREY, high = STOREY * 2, roof = BOWL.roof, back = high + BOWL.highRows * BOWL.highRise;
  // Barrier round the court, with a lit strip on the inside.
  for (const p of LOWER) if (p.kind === 'seats') { strip(k0.solid, p, 0, 0, 0, 1.1, 'in', WHITE); strip(k0.solid, p, 0.12, 0, 0.12, 1.1, 'out', 0xdfe6e6); strip(k0.solid, p, 0, 1.1, 0.12, 1.1, 'up', TEAL); strip(k0.solid, p, -0.012, 0.08, -0.012, 0.24, 'in', CORAL); strip(k0.glow, p, -0.014, 0.34, -0.014, 0.92, 'in', 0x0f5f74); for (const e of [0, 1]) { const q = p.post(e), a = q.at(0), b = q.at(0.12); k0.solid.box(Math.min(a[0], b[0]) - 0.02, 0, Math.min(a[1], b[1]) - 0.02, Math.max(a[0], b[0]) + 0.02, 1.12, Math.max(a[1], b[1]) + 0.02, WHITE); } }
  const adverts = ['SOL ROAST', 'BREAKERS', 'KEYSTONE BANK', 'HOTEL SOLAIRE', 'PALM AIR', 'CUBANO CORNER'];
  LOWER.filter((p) => p.kind === 'seats' && p.side !== 'corner' && p.length(0) > 7).forEach((p, i) => { const q = p.post(0.5), a = q.at(-0.02), [ox, oz] = q.out; neonText(k0.glow, (u, y, o) => [a[0] - ox * o + oz * u * -1, y, a[1] - oz * o + ox * u], adverts[i % adverts.length], 0, 0.46, 0.36, 0.01, i % 2 ? 0xfff2cf : 0xffd23f); });
  // Walkway behind the lower stand, and the wall with its ways out to the concourse.
  const walk = stretches([]);
  for (const p of walk) { strip(k1.solid, p, BOWL.lowTop, low, BOWL.lowBack, low, 'up', 0xcfc8b8); strip(k1.solid, p, BOWL.lowTop, low - 0.3, BOWL.lowBack, low - 0.3, 'down', 0xbdb6a6); }
  for (const p of PORTALS) {
    if (p.kind === 'seats') { strip(k1.solid, p, BOWL.lowBack, low, BOWL.lowBack, low + 1.1, 'in', TEAL); strip(k1.solid, p, BOWL.lowBack, low + 1.1, BOWL.lowBack, high - 0.4, 'in', 0xf4ead6); }
    else {
      strip(k1.solid, p, BOWL.lowBack, low + 2.5, BOWL.lowBack, high - 0.4, 'in', 0xf4ead6);
      const q = p.post(0.5), a = q.at(BOWL.lowBack), [ox, oz] = q.out, at = (u: number, y: number, o: number): P3 => [a[0] - ox * o - oz * u, y, a[1] - oz * o + ox * u], number = 101 + LOW_AISLES.findIndex((g) => g.side === p.side && Math.abs(g.at - p.mid) < 0.1);
      look(k1.solid, at(-0.9, low + 2.7, 0.03), at(0.9, low + 2.7, 0.03), at(0.9, low + 3.5, 0.03), at(-0.9, low + 3.5, 0.03), [-ox, 0, -oz], NIGHT); neonText(k1.glow, at, `${number}`, 0, low + 2.86, 0.48, 0.05, 0xfff2cf);
    }
  }
  // The corners behind that wall are never seen; the floor there only closes the shell.
  for (const [k, x, z, y] of [[k1, 29, 43, low], [k2, 39, 53, high]] as const) for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.solid.box(sx * x - (sx > 0 ? 3 : 0), y - 0.06, sz * z - (sz > 0 ? 3 : 0), sx * x + (sx > 0 ? 0 : 3), y, sz * z + (sz > 0 ? 0 : 3), 0x6b6a66);
  // Upper deck: front edge, walkway and underside.
  for (const p of walk) {
    strip(k2.solid, p, BOWL.highFront, high, BOWL.highWalk, high, 'up', 0xcfc8b8); strip(k2.solid, p, BOWL.highFront, high - 0.4, BOWL.lowBack, high - 0.4, 'down', 0xe9dfca);
    strip(k2.solid, p, BOWL.highFront, high - 0.95, BOWL.highFront, high + 0.12, 'in', INK); strip(k2.solid, p, BOWL.highFront, high + 0.12, BOWL.highFront + 0.14, high + 0.12, 'up', WHITE); strip(k2.solid, p, BOWL.highFront + 0.14, high - 0.95, BOWL.highFront + 0.14, high - 0.4, 'out', INK);
    // Back wall up to the roof, in three bands.
    strip(k2.solid, p, BOWL.highBack, back, BOWL.highBack, back + 1.1, 'in', CORAL); strip(k2.solid, p, BOWL.highBack, back + 1.1, BOWL.highBack, back + 4.4, 'in', 0x24586a); strip(k2.solid, p, BOWL.highBack, back + 4.4, BOWL.highBack, roof, 'in', NIGHT);
    strip(k2.glow, p, BOWL.highBack - 0.05, back + 4.3, BOWL.highBack - 0.05, back + 4.42, 'in', PINK);
  }
  // Passages: floor, and the wall above the way out.
  for (const p of UPPER) if (p.kind === 'open') { strip(k2.solid, p, BOWL.highWalk, high, BOWL.highBack + 0.1, high, 'up', 0xcfc8b8); strip(k2.solid, p, BOWL.highBack, high + 2.5, BOWL.highBack, back, 'in', 0xf4ead6); const q = p.post(0.5), a = q.at(BOWL.highBack), [ox, oz] = q.out, at = (u: number, y: number, o: number): P3 => [a[0] - ox * o - oz * u, y, a[1] - oz * o + ox * u]; neonText(k2.glow, at, `${201 + PASSAGES.findIndex((g) => g.side === p.side && Math.abs(g.at - p.mid) < 0.1)}`, 0, high + 3, 0.6, 0.05, 0xfff2cf); }
  rail(k1, LOWER, BOWL.lowTop + 0.04, low, 0.95, ['aisle'], false);
  rail(k2, walk, BOWL.highFront + 0.07, high + 0.12, 0.95, [], true);
  // Name on the end walls.
  for (const e of [-1, 1]) neonText(k2.glow, (u, y, o) => [-e * u, y, e * (BOWL.hz + BOWL.highBack - 0.1 - o)], e > 0 ? 'HOME OF THE BREAKERS' : 'SOL COAST ARENA', 0, back + 1.75, 1.9, 0.1, e > 0 ? 0xfff2cf : PINK);

  // Roof: deck, trusses across the short way, catwalks and lamps.
  const s = k2.solid, X = 39, Z = 53; s.quad([-X, roof, -Z], [X, roof, -Z], [X, roof, Z], [-X, roof, Z], 0x1d3b46);
  for (let i = 0; i <= 8; i++) {
    const z = -48 + i * 12, a = roof - 0.5, b = roof - 2.9; for (const [y, r] of [[a, 0.13], [b, 0.15]]) s.rod([-X, y, z], [X, y, z], r, 0xdfe6e6, 6);
    for (let x = -36; x < 36; x += 6) { s.rod([x, a, z], [x + 3, b, z], 0.07, 0xc3ccd0, 5); s.rod([x + 3, b, z], [x + 6, a, z], 0.07, 0xc3ccd0, 5); }
  }
  for (const x of [-24, -12, 12, 24]) { s.box(x - 0.5, roof - 3.2, -46, x + 0.5, roof - 3.1, 46, 0x55636a); for (const e of [-0.5, 0.5]) s.rod([x + e, roof - 2.2, -46], [x + e, roof - 2.2, 46], 0.03, SUN, 5); for (let z = -42; z <= 42; z += 6) { s.box(x - 0.3, roof - 3.55, z - 0.3, x + 0.3, roof - 3.2, z + 0.3, INK); k2.glow.box(x - 0.24, roof - 3.58, z - 0.24, x + 0.24, roof - 3.55, z + 0.24, 0xfff6e0); } }
  // Pennants of better years.
  for (const [i, [a, b]] of [['1987', 'CHAMPIONS'], ['1994', 'FINALS'], ['1995', 'CHAMPIONS'], ['2006', 'DIVISION'], ['2013', 'CHAMPIONS'], ['32', 'RIVERA']].entries()) for (const e of [1, -1]) { const x = -15 + i * 6, z = 34, c = [TEAL, CORAL, 0xf4ead6][i % 3], ink = i % 3 === 2 ? 0x1b4a58 : WHITE; within(k2, pose(x, roof - 7.6, z + e * 0.03, e > 0 ? 0 : Math.PI), () => { k2.solid.quad([-1.5, 0, 0], [1.5, 0, 0], [1.5, 4.4, 0], [-1.5, 4.4, 0], c); k2.solid.poly([[-1.5, 0, 0], [0, -0.8, 0], [1.5, 0, 0]], c); neonText(k2.solid, (u, y, o) => [u, y, 0.01 + o], a, 0, 2.5, 1, 0.01, ink); neonText(k2.solid, (u, y, o) => [u, y, 0.01 + o], b, 0, 1.3, Math.min(0.5, 3.2 / (b.length * 0.8)), 0.01, ink); }); if (e > 0) s.rod([x - 1.55, roof - 3.2, z], [x + 1.55, roof - 3.2, z], 0.04, STEEL, 6); }
}

// ─── Seats and the people in them ───────────────────────────────────────────
/** The same seat for blocks further off: what shows of it from across the hall. */
function farSeat(): THREE.BufferGeometry {
  const m = new MeshKit(), W = 0xffffff, w = 0.215; m.size = 9;
  m.quad([-w, 0.3, 0.14], [-w, 0.84, 0.2], [w, 0.84, 0.2], [w, 0.3, 0.14], W); m.quad([w, 0.3, 0.19], [w, 0.84, 0.25], [-w, 0.84, 0.25], [-w, 0.3, 0.19], 0xc4c4c4); m.quad([-w, 0.84, 0.2], [-w, 0.84, 0.25], [w, 0.84, 0.25], [w, 0.84, 0.2], W);
  m.quad([-w, 0.42, 0.16], [w, 0.42, 0.16], [w, 0.42, -0.22], [-w, 0.42, -0.22], 0xe8e8e8); m.quad([-w, 0.34, -0.2], [-w, 0.42, -0.22], [w, 0.42, -0.22], [w, 0.34, -0.2], 0xc4c4c4);
  return m.build();
}
function seatShape(): THREE.BufferGeometry {
  const m = new MeshKit(), W = 0xffffff, w = 0.215; m.size = 9;
  m.quad([-w, 0.3, 0.14], [-w, 0.84, 0.2], [w, 0.84, 0.2], [w, 0.3, 0.14], W); m.quad([w, 0.3, 0.19], [w, 0.84, 0.25], [-w, 0.84, 0.25], [-w, 0.3, 0.19], 0xc4c4c4); m.quad([-w, 0.84, 0.2], [-w, 0.84, 0.25], [w, 0.84, 0.25], [w, 0.84, 0.2], W);
  m.hexa([[-w, 0.36, -0.2], [-w, 0.36, 0.14], [w, 0.36, 0.14], [w, 0.36, -0.2]], [[-w, 0.42, -0.22], [-w, 0.42, 0.16], [w, 0.42, 0.16], [w, 0.42, -0.22]], 0xe8e8e8); m.box(-0.03, 0, 0.1, 0.03, 0.36, 0.18, 0x6a6a6a);
  return m.build();
}
/**
 * Marks in the crowd's colours, which the shader turns into what each person wears. Sleeves are apart from the
 * shirt because a basketball jersey has none. Caps and long hair shrink to nothing on those who have none, and
 * from across the hall CROWN stands for whichever of cap and hair is on top.
 */
const SHIRT = 0xffffff, SKIN = 0x00ff00, HAIR = 0x0000ff, JEANS = 0x00ffff, SLEEVE = 0xff0000, CAP = 0xffff00, LONG = 0xff00ff, CROWN = 0x000000, SHOE = 0x1b2026;
type Detail = 'far' | 'mid' | 'near';
/**
 * A spectator facing -Z, seated on a chair 0.42 high or standing: rounded at every distance, with more
 * faces the closer it is. Arms lie beyond 0.19 either side, which is how the shader knows them when they go up.
 */
function fanShape(standing: boolean, detail: Detail): THREE.BufferGeometry {
  const m = new MeshKit(), hip = standing ? 0.86 : 0.44, top = hip + 0.54, far = detail === 'far', near = detail === 'near', limb = near ? 9 : 5, head = top + 0.205, hand: [number, number] = standing ? [top - 0.53, -0.03] : [0.585, -0.22]; m.size = 9;
  if (far) m.loft([[hip, 0.15, 0.1, 0], [top - 0.1, 0.186, 0.105, 0], [top + 0.09, 0.05, 0.05, 0]], SHIRT, 6);
  else {
    m.loft([[standing ? hip - 0.09 : hip, 0.165, 0.118, 0], [hip + 0.16, 0.148, 0.105, 0.004], [hip + 0.36, 0.182, 0.115, 0], [top - 0.05, 0.186, 0.098, 0.008], [top - 0.01, 0.16, 0.085, 0.01], [top + 0.025, 0.1, 0.07, 0.01], [top + 0.04, 0.062, 0.058, 0.008]], SHIRT, near ? 14 : 8);
    m.loft([[top + 0.015, 0.05, 0.05, 0.008], [top + 0.11, 0.047, 0.05, 0]], SKIN, near ? 9 : 6);
  }
  // Head: hair covers the crown and the back, the face looks out at the front.
  const hairy = (_x: number, y: number, z: number) => (y > 0.5 ? CROWN : z > 0.15 - y * 0.35 ? HAIR : SKIN);
  if (far) { m.ball(0, head, 0, 0.082, 0.122, 0.098, hairy, 7); m.quad([-0.07, head + 0.05, -0.08], [0.07, head + 0.05, -0.08], [0.06, head + 0.045, -0.17], [-0.06, head + 0.045, -0.17], CAP); }
  else {
    m.ball(0, head, -0.004, 0.078, 0.12, 0.095, SKIN, near ? 14 : 9);
    m.ball(0, head + 0.03, 0.017, 0.086, 0.107, 0.096, HAIR, near ? 14 : 9);
    m.ball(0, head + 0.066, 0.012, 0.094, 0.084, 0.108, CAP, near ? 14 : 8); m.sheet([-0.06, -0.115, -0.165].map((z, i) => [-1, -0.5, 0, 0.5, 1].map((u): P3 => [u * [0.086, 0.08, 0.058][i], head + 0.062 - i * 0.004 - u * u * 0.012, z + u * u * 0.03])), CAP); m.sheet([-0.06, -0.115, -0.165].map((z, i) => [-1, -0.5, 0, 0.5, 1].map((u): P3 => [u * [0.086, 0.08, 0.058][i], head + 0.056 - i * 0.004 - u * u * 0.012, z + u * u * 0.03])), CAP, true);
    m.loft([[top - 0.03, 0.07, 0.03, 0.075], [top + 0.08, 0.085, 0.05, 0.055], [head + 0.03, 0.09, 0.075, 0.04]], LONG, near ? 12 : 7);
    if (near) {
      for (const e of [-1, 1]) { m.ball(e * 0.029, head + 0.004, -0.09, 0.011, 0.008, 0.006, SHOE, 6); m.ball(e * 0.078, head - 0.008, 0.002, 0.012, 0.024, 0.016, SKIN, 6); m.ball(e * 0.029, head + 0.027, -0.089, 0.017, 0.005, 0.008, HAIR, 6); }
      m.ball(0, head - 0.024, -0.1, 0.011, 0.02, 0.015, SKIN, 6); m.ball(0, head - 0.062, -0.083, 0.021, 0.006, 0.008, 0x8a4038, 6);
    }
  }
  if (far) {
    if (standing) m.loft([[0, 0.12, 0.07, 0], [hip, 0.15, 0.1, 0]], JEANS, 5);
    else { m.quad([-0.15, 0.54, 0], [0.15, 0.54, 0], [0.15, 0.54, -0.44], [-0.15, 0.54, -0.44], JEANS); m.quad([-0.14, 0, -0.42], [-0.15, 0.54, -0.44], [0.15, 0.54, -0.44], [0.14, 0, -0.42], JEANS); }
    for (const e of [-1, 1]) { m.rod([e * 0.238, top - 0.29, 0.02], [e * 0.236, top - 0.03, 0], 0.036, SLEEVE, 3, 0.044); m.rod([e * 0.228, ...hand], [e * 0.238, top - 0.29, 0.02], 0.028, SKIN, 3, 0.034); }
    return m.build();
  }
  for (const e of [-1, 1]) {
    if (standing) { m.rod([e * 0.08, 0.06, 0.01], [e * 0.078, hip + 0.04, 0], 0.052, JEANS, limb, 0.082); m.ball(e * 0.08, 0.045, -0.04, 0.048, 0.045, 0.12, SHOE, near ? 8 : 5); }
    else { m.rod([e * 0.085, 0.5, 0], [e * 0.095, 0.49, -0.42], 0.08, JEANS, limb, 0.06); m.ball(e * 0.095, 0.488, -0.42, 0.061, 0.061, 0.061, JEANS, near ? 9 : 5); m.rod([e * 0.095, 0.08, -0.4], [e * 0.095, 0.49, -0.425], 0.043, JEANS, limb, 0.058); m.ball(e * 0.095, 0.045, -0.44, 0.045, 0.045, 0.115, SHOE, near ? 8 : 5); }
    // Hands rest on the thighs when seated and hang when standing.
    const x = e * 0.237, elbow: P3 = [x, top - 0.29, 0.02]; m.ball(x, top - 0.085, 0.005, 0.046, 0.056, 0.05, SLEEVE, near ? 9 : 5); m.rod(elbow, [x, top - 0.085, 0.005], 0.041, SLEEVE, limb, 0.045); m.ball(...elbow, 0.04, 0.04, 0.04, SLEEVE, near ? 8 : 5);
    m.rod([e * 0.228, ...hand], elbow, 0.026, SKIN, limb, 0.034); m.ball(e * 0.23, hand[0] - (standing ? 0.03 : 0), hand[1] - (standing ? 0 : 0.03), 0.03, standing ? 0.046 : 0.026, standing ? 0.034 : 0.05, SKIN, near ? 8 : 5);
  }
  return m.build();
}
const mood = { value: 0 };
const crowdSurface = (() => {
  const m = surfaces.solid.clone();
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = clock; shader.uniforms.uCheer = mood;
    shader.vertexShader = `uniform float uTime, uCheer;\nattribute float shoulder;\nvarying vec4 vWear; varying vec3 vMain, vLocal; float gone = 0.;\nvec3 unpack(float h) { return pow(vec3(floor(h / 65536.), floor(mod(h, 65536.) / 256.), mod(h, 256.)) / 255., vec3(2.2)); }\n${shader.vertexShader}`
      .replace('#include <color_vertex>', `#include <color_vertex>
vec3 seat = instanceMatrix[3].xyz, mark = step(.5, color.rgb); float who = fract(sin(dot(seat.xz, vec2(12.9898, 78.233))) * 43758.5453), id = dot(mark, vec3(1., 2., 4.));
bool marked = all(lessThan(abs(color.rgb - mark), vec3(.01)));
bool woman = fract(who * 71.3) < .44, child = fract(who * 97.1) < .07;
vColor.rgb = color.rgb * color.rgb;
#ifdef USE_INSTANCING_COLOR
float top = instanceColor.r, capHex = instanceColor.g, hair = fract(who * 17.7), style = mod(top, 10.);
vec3 main = unpack(instanceColor.b), hairColor = hair < .62 ? vec3(.022, .013, .009) : hair < .84 ? vec3(.09, .042, .02) : hair < .92 ? vec3(.42, .25, .09) : hair < .96 ? vec3(.3, .29, .28) : vec3(.3, .07, .02);
vec3 skin = mix(vec3(.84, .55, .37), vec3(.13, .06, .035), fract(who * 7.31));
bool capped = capHex >= 0., longHair = woman && fract(who * 29.3) < .75;
if (!woman && !child && fract(who * 83.9) < .11) hairColor = skin;
vWear = vec4(top, 0., shoulder - .23, 0.); vMain = main; vLocal = position;
if (marked) {
  if (id < .5) vColor.rgb = capped ? unpack(capHex) : hairColor;
  else if (id < 1.5) vColor.rgb = style > .5 && style < 3.5 || style > 5.5 && style < 6.5 ? (fract(who * 41.7) < .5 ? skin : fract(who * 41.7) < .8 ? vec3(.8) : vec3(.12)) : main;
  else if (id < 2.5) vColor.rgb = skin;
  else if (id < 3.5) { vColor.rgb = capped ? unpack(capHex) : hairColor; if (!capped) gone = 1.; }
  else if (id < 4.5) vColor.rgb = hairColor;
  else if (id < 5.5) { vColor.rgb = hairColor; if (!longHair) gone = 1.; }
  else if (id < 6.5) { float j = fract(who * 61.9); vColor.rgb = j < .4 ? vec3(.03, .055, .11) : j < .6 ? vec3(.012, .014, .02) : j < .75 ? vec3(.12, .2, .32) : j < .9 ? vec3(.4, .31, .19) : vec3(.1, .11, .12); vWear.y = fract(who * 47.9) < .3 ? 2. : 0.; vMain = skin; vWear.x = shoulder > 1.2 ? .5 : .4; }
  else { vColor.rgb = main; vWear.y = 1.; }
}
#endif
// Builds as they come: in Florida about three adults in ten are obese and another third overweight. A few are children.
float b1 = fract(who * 113.7), heavy = child ? b1 * .5 - .5 : b1 < .14 ? -1. + b1 * 4. : b1 < .38 ? (b1 - .26) * 1.2 : b1 < .7 ? .15 + (b1 - .38) * .9 : b1 < .92 ? .5 + (b1 - .7) * 1.6 : .9 + (b1 - .92) * 5.;
float keen = smoothstep(who * .85, who * .85 + .15, uCheer), arm = step(.19, abs(position.x)), habit = fract(who * 53.1);
// Some people only ever put one arm up.
float lift = keen * (habit < .22 && position.x < 0. ? 0. : habit > .78 && position.x > 0. ? 0. : 1.);
float look = (1. - arm) * step(shoulder + .1, position.y) * sin(uTime * (.25 + who * .3) + who * 40.) * .55;
float lookS = sin(look), lookC = cos(look);`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
if (marked && id > 6.5 && objectNormal.z < 0. && heavy > 0.) objectNormal = normalize(objectNormal + vec3(0., (position.y - shoulder + .3) * 2.2 * heavy, 0.));
objectNormal.yz *= mix(1., -1., arm * step(.5, lift));
objectNormal.xz = vec2(lookC * objectNormal.x + lookS * objectNormal.z, lookC * objectNormal.z - lookS * objectNormal.x);`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
float me = who, beat = uTime * (5. + me * 2.) + me * 6.28;
if (gone > .5) transformed = vec3(0., shoulder + .22, 0.);
float drop = shoulder - position.y, bulk = max(heavy, 0.), slight = max(-heavy, 0.), way = sign(position.x);
if (marked && id > 6.5) {
  // The body: wider all round, and a belly that hangs forward over the lap.
  transformed.x *= (1. + .3 * bulk - .16 * slight) * (woman ? mix(.88, 1.04, smoothstep(0., .5, drop)) : 1.);
  transformed.z *= 1. + .28 * bulk - .16 * slight;
  if (position.z < 0.) transformed.z += position.z * (smoothstep(.08, .34, drop) * 1.55 * bulk + (woman ? .3 * smoothstep(.02, .12, drop) * smoothstep(.27, .17, drop) : 0.));
} else if (arm > .5) {
  transformed.x = way * (.202 + .052 * bulk - .026 * slight - (woman ? .02 : 0.)) + (position.x - way * .237) * (1. + .4 * bulk - .22 * slight);
  transformed.z *= 1. + .25 * bulk - .15 * slight;
} else if (marked && id > 5.5) {
  transformed.x = way * .088 + (position.x - way * .088) * (1. + .3 * bulk - .2 * slight) + way * .016 * bulk;
  if (shoulder > 1.2) transformed.z *= 1. + .32 * bulk - .15 * slight; else if (position.y > .45) transformed.y = .43 + (position.y - .43) * (1. + .32 * bulk - .2 * slight);
} else if (drop < -.03) transformed.x *= 1. + .13 * bulk - .05 * slight;
transformed.xz = vec2(lookC * transformed.x + lookS * transformed.z, lookC * transformed.z - lookS * transformed.x);
// Arms swing right over at the shoulder, so they stay the right way out.
if (arm > .5) { float up = drop;
  transformed.y = mix(position.y, shoulder + up * (.86 + .1 * sin(beat)), lift);
  transformed.z = mix(transformed.z, -transformed.z - up * (.35 + .35 * fract(who * 9.7)), lift);
  transformed.x += lift * sign(position.x) * up * (.12 + .4 * fract(who * 3.3) + .08 * sin(beat * .5)); }
// Heights; those on chairs grow from the seat up, so a child's feet dangle.
float tall = child ? .7 + .12 * fract(who * 19.1) : (woman ? .93 : .99) + .1 * fract(who * 19.1), base = shoulder < 1.2 ? .44 : 0.;
transformed.y = base + (transformed.y - base) * tall; transformed.xz *= child ? tall : 1.;
transformed.y += keen * abs(sin(beat)) * .13; transformed.x += sin(uTime * .8 + me * 40.) * .02 * position.y;`);
    // What is printed on the shirts: team jerseys with a number front and back, team shirts, and the band's.
    shader.fragmentShader = `varying vec4 vWear; varying vec3 vMain, vLocal;
float bar(vec2 p, vec2 c, vec2 h) { vec2 d = abs(p - c) - h; return step(max(d.x, d.y), 0.); }
float digit(vec2 p, float n) {
  float a = 0., t = .014; n = floor(n + .5);
  if (n != 1. && n != 4.) a = max(a, bar(p, vec2(0., .06), vec2(.034, t * .8)));
  if (n != 0. && n != 1. && n != 7.) a = max(a, bar(p, vec2(0.), vec2(.034, t * .8)));
  if (n != 1. && n != 4. && n != 7.) a = max(a, bar(p, vec2(0., -.06), vec2(.034, t * .8)));
  if (n != 1. && n != 2. && n != 3. && n != 7.) a = max(a, bar(p, vec2(-.028, .03), vec2(t * .7, .038)));
  if (n != 5. && n != 6.) a = max(a, bar(p, vec2(n == 1. ? 0. : .028, .03), vec2(t * .7, .038)));
  if (n == 0. || n == 2. || n == 6. || n == 8.) a = max(a, bar(p, vec2(-.028, -.03), vec2(t * .7, .038)));
  if (n != 2.) a = max(a, bar(p, vec2(n == 1. ? 0. : .028, -.03), vec2(t * .7, .038)));
  return a;
}
${shader.fragmentShader}`.replace('#include <color_fragment>', `#include <color_fragment>
if (vWear.y > 1.99) { if (vLocal.y < vWear.x) diffuseColor.rgb = vMain; } // shorts
else if (vWear.y > .99) {
  float style = mod(floor(vWear.x + .5), 10.), number = floor(vWear.x / 10. + .05), side = vLocal.z < 0. ? -1. : 1., wide = abs(vLocal.x), high = vLocal.y - uTorso;
  vec3 cloth = vMain, trim = style < 1.5 ? vec3(.9) : style < 2.5 ? vec3(.02, .38, .5) : style < 3.5 ? vec3(1., .5, .06) : style < 4.5 ? vec3(.9) : style < 5.5 ? vec3(.02, .38, .5) : style < 6.5 ? vec3(.5, .03, .03) : vec3(1., .1, .4);
  bool jersey = style > .5 && style < 3.5 || style > 5.5 && style < 6.5;
  if (jersey) {
    vec2 p = vec2(vLocal.x * side, high + (side > 0. ? .02 : .05)) / (side > 0. ? 1.35 : .85);
    float tens = floor(number / 10.), ink = tens > .5 ? max(digit(p + vec2(.045, 0.), tens), digit(p - vec2(.045, 0.), mod(number, 10.))) : digit(p, number);
    // Side panels, armholes and collar in the second colour.
    ink = max(ink, max(step(.16, wide) * step(abs(vLocal.z), .05), step(.225, high)));
    cloth = mix(cloth, trim, ink);
  } else if (style > .5) {
    vec2 p = vec2(vLocal.x, high - .06);
    float ink = style > 6.5 ? max(bar(p, vec2(0., .03), vec2(.1, .022)), bar(p, vec2(0., -.04), vec2(.07, .008))) : max(step(abs(length(p) - .055), .012), bar(p, vec2(0.), vec2(.1, .012)));
    cloth = mix(cloth, trim, ink * (side < 0. || style > 6.5 ? 1. : 0.));
  }
  diffuseColor.rgb = cloth;
}`.replace('uTorso', '(vWear.z)'));
  };
  m.customProgramCacheKey = () => 'arena-crowd';
  return m;
})();
const tint = new THREE.Color();
const rooted = (hex: number): THREE.Color => { tint.setHex(hex); return tint.setRGB(Math.sqrt(tint.r), Math.sqrt(tint.g), Math.sqrt(tint.b)); };
/**
 * Everyday shirts, the common ones more than once. The mix follows photographs of Miami Heat home games: on an
 * ordinary night most people wear black, white, navy or grey, about three in ten have something of the team's on
 * and fewer than one in ten a cap, while on a playoff night nearly the whole house is in white.
 */
const PLAIN = [0x1b1d22, 0x1b1d22, 0x1b1d22, 0x1b1d22, 0x23272d, 0xe9e6de, 0xe9e6de, 0xe9e6de, 0xe9e6de, 0x24314c, 0x24314c, 0x7d858c, 0x9aa1a6, 0x5f7fa3, 0x9db7d0, 0x4e5a45, 0xa8322d, 0xc9602f, 0x7a2f35, 0xb9a688, 0xc79aa4, 0xc9b25a];
const JACKETS = [0x1b1d22, 0x1b1d22, 0x24314c, 0x3b4046, 0xe9e6de, 0x5f7fa3, 0x7a2f35];
const TEAL_SHIRT = 0x1f9fb0, NAVY = 0x17263d, CREAM = 0xf4efe4;
/** The players whose jerseys sell. */
const NUMBERS = [11, 11, 11, 24, 24, 7, 3];
type Occasion = 'hoops' | 'white' | 'courtside' | 'stage' | 'ring';
/** What somebody wears to it: shirt style with the number in the tens, cap colour or -1, and shirt colour. */
function outfit(occasion: Occasion, visitors: boolean, r: () => number): [number, number, number] {
  const from = <T,>(list: readonly T[]): T => list[Math.floor(r() * list.length)], plain = from(PLAIN), number = 10 * from(NUMBERS), n = r(), cap = r();
  if (occasion === 'stage') return n < 0.13 ? [7, -1, 0x17181c] : [0, cap < 0.07 ? from([0x23272d, NAVY, CREAM]) : -1, plain];
  if (occasion === 'ring') return [0, cap < 0.14 ? from([0x23272d, 0x23272d, NAVY, 0x7a2f35]) : -1, plain];
  if (occasion === 'courtside') return n < 0.12 ? [1 + number, -1, TEAL_SHIRT] : [0, cap < 0.05 ? 0x23272d : -1, from(JACKETS)];
  // The visitors' supporters sit together, with a few more dotted about the house.
  if (visitors ? n < 0.7 : n < 0.015) return n < 0.4 || !visitors ? [6 + number, cap < 0.14 ? 0xa32a2f : -1, CREAM] : [0, cap < 0.14 ? 0xa32a2f : -1, 0xa32a2f];
  const hat = cap < 0.13 ? from([TEAL_SHIRT, TEAL_SHIRT, CREAM, NAVY, NAVY]) : -1;
  if (occasion === 'white' && !visitors) return n < 0.62 ? [n < 0.3 ? 5 : 0, hat, CREAM] : n < 0.78 ? [2 + number, hat, CREAM] : n < 0.84 ? [1 + number, hat, TEAL_SHIRT] : [0, -1, plain];
  if (visitors || n > 0.33) return [0, cap < 0.06 ? from([0x23272d, 0x23272d, NAVY, 0xb9a688]) : -1, plain];
  return n < 0.11 ? [1 + number, hat, TEAL_SHIRT] : n < 0.18 ? [2 + number, hat, CREAM] : n < 0.21 ? [3 + number, hat, NAVY] : n < 0.27 ? [4, hat, TEAL_SHIRT] : [5, hat, CREAM];
}
/** Dresses a block of people for the occasion. */
function dress(crowd: THREE.InstancedMesh, occasion: Occasion): void {
  const places = crowd.userData.places as readonly Place[], r = seeded(`${occasion}${places[0].x.toFixed(1)}${places[0].z.toFixed(1)}`), wear = crowd.instanceColor!;
  places.forEach((p, i) => wear.setXYZ(i, ...outfit(occasion, p.x > 14 && p.z < -22 && p.y < 10, r)));
  wear.needsUpdate = true;
}

interface Place { x: number; y: number; z: number; yaw: number; color: number }
function many(shape: THREE.BufferGeometry, material: THREE.Material, places: readonly Place[]): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(shape, material, places.length), m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), at = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  places.forEach((p, i) => { mesh.setMatrixAt(i, m.compose(at.set(p.x, p.y, p.z), q.setFromAxisAngle(up, p.yaw), one)); mesh.setColorAt(i, rooted(p.color)); });
  mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  return mesh;
}
const shuffled = <T,>(list: readonly T[], name: string): T[] => { const r = seeded(name), a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const withShoulder = (g: THREE.BufferGeometry, y: number): THREE.BufferGeometry => { g.setAttribute('shoulder', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count).fill(y), 1)); return g; };

/** People and chairs that get more detail when the player comes close. */
interface Block { mesh: THREE.InstancedMesh; near: THREE.BufferGeometry; mid: THREE.BufferGeometry; far: THREE.BufferGeometry; minX: number; maxX: number; minZ: number; maxZ: number; floor: number }
const blockOf = (mesh: THREE.InstancedMesh, near: THREE.BufferGeometry, mid: THREE.BufferGeometry, far: THREE.BufferGeometry, list: readonly Place[], floor: number): Block => ({ mesh, near, mid, far, floor, minX: Math.min(...list.map((p) => p.x)), maxX: Math.max(...list.map((p) => p.x)), minZ: Math.min(...list.map((p) => p.z)), maxZ: Math.max(...list.map((p) => p.z)) });
function fillSeats(stage: SetStage, blocksOut: Block[]): THREE.InstancedMesh[] {
  const seat = seatShape(), seatFar = farSeat(), [fanFar, fanMid, fan] = (['far', 'mid', 'near'] as const).map((d) => withShoulder(fanShape(false, d), 0.94)), fans: THREE.InstancedMesh[] = [];
  for (const t of [LOW, HIGH]) {
    const blocks = new Map<string, Place[]>();
    for (const p of t.list) {
      if (p.kind !== 'seats') continue;
      const list = blocks.get(p.key) ?? []; blocks.set(p.key, list);
      for (let i = 0; i < t.rows; i++) {
        const d = t.first + (i + 0.56) * BOWL.tread, n = Math.floor((p.length(d) - 0.16) / 0.52), pattern = t === HIGH ? (i > 8 ? SUN : i > 5 ? CORAL : TEAL) : i > 9 ? CORAL : i === 0 ? 0x1b4a58 : TEAL;
        for (let j = 0; j < n; j++) { const q = p.post((j + 0.5) / n), [x, z] = q.at(d); list.push({ x, y: t.base + (i + 0.5) * t.rise, z, yaw: Math.atan2(q.out[0], q.out[1]), color: pattern }); }
      }
    }
    for (const [key, list] of blocks) {
      const seats = many(seatFar, surfaces.solid, list), crowd = many(fanFar, crowdSurface, shuffled(list, `${key}${t.floor}`));
      crowd.userData.places = shuffled(list, `${key}${t.floor}`); crowd.count = 0; crowd.visible = false; crowd.userData.all = list.length; crowd.userData.low = t === LOW;
      stage.group(t.floor).add(seats, crowd);
      fans.push(crowd);
      blocksOut.push(blockOf(seats, seat, seatFar, seatFar, list, t.floor), blockOf(crowd, fan, fanMid, fanFar, list, t.floor));
    }
  }
  return fans;
}

// ─── What stands on the floor ───────────────────────────────────────────────
function hoops(k: Kits): void {
  const s = k.solid, Y = 0.012, L = 14.35, W = 7.6, wood = [0xd9a566, 0xd39d5d, 0xdfae70], line = (x0: number, z0: number, x1: number, z1: number, c = WHITE) => s.quad([x0, Y + 0.008, z1], [x1, Y + 0.008, z1], [x1, Y + 0.008, z0], [x0, Y + 0.008, z0], c);
  s.size = 9;
  for (let x = -9.5; x < 9.4; x += 0.5) s.quad([x, Y, 17], [x + 0.5, Y, 17], [x + 0.5, Y, -17], [x, Y, -17], wood[Math.abs(Math.round(x * 2)) % 3]);
  // Painted border and lanes.
  for (const e of [-1, 1]) { s.quad([e > 0 ? W : -9.5, Y + 0.004, 17], [e > 0 ? 9.5 : -W, Y + 0.004, 17], [e > 0 ? 9.5 : -W, Y + 0.004, -17], [e > 0 ? W : -9.5, Y + 0.004, -17], TEAL); const a = e * L, b = e * 17; s.quad([-W, Y + 0.004, Math.max(a, b)], [W, Y + 0.004, Math.max(a, b)], [W, Y + 0.004, Math.min(a, b)], [-W, Y + 0.004, Math.min(a, b)], TEAL); const c = e * (L - 5.8); s.quad([-2.44, Y + 0.004, Math.max(a, c)], [2.44, Y + 0.004, Math.max(a, c)], [2.44, Y + 0.004, Math.min(a, c)], [-2.44, Y + 0.004, Math.min(a, c)], CORAL); line(-2.44, c - 0.03, 2.44, c + 0.03); for (const x of [-2.44, 2.44]) line(x - 0.03, Math.min(a, c), x + 0.03, Math.max(a, c)); }
  line(-W, -0.03, W, 0.03); for (const x of [-W, W]) line(x - 0.03, -L, x + 0.03, L); for (const z of [-L, L]) line(-W, z - 0.03, W, z + 0.03);
  const arc = (z: number, r: number, a0: number, a1: number, c = WHITE, w = 0.055) => { const n = Math.max(12, Math.round(Math.abs(a1 - a0) * 12)); for (let i = 0; i < n; i++) { const p = a0 + ((a1 - a0) * i) / n, q = a0 + ((a1 - a0) * (i + 1)) / n, f = (t: number, o: number): P3 => [Math.cos(t) * o, Y + 0.009, z + Math.sin(t) * o]; look(s, f(p, r - w), f(p, r), f(q, r), f(q, r - w), [0, 1, 0], c); } };
  arc(0, 1.83, 0, 6.2832); for (const e of [-1, 1]) { const rim = e * (L - 1.6), t = Math.acos(6.7 / 7.24); arc(rim, 7.24, e > 0 ? -t : t, e > 0 ? t - Math.PI : Math.PI - t); arc(e * (L - 5.8), 1.83, e > 0 ? 0 : Math.PI, e > 0 ? -Math.PI : 0); arc(rim, 1.22, e > 0 ? 0 : Math.PI, e > 0 ? -Math.PI : 0); for (const x of [-6.7, 6.7]) line(x - 0.03, Math.min(e * L, rim - e * 2.75), x + 0.03, Math.max(e * L, rim - e * 2.75)); }
  // A breaking wave in the middle circle, and the name along both baselines.
  { const n = 26, f = (t: number, o: number): P3 => [Math.cos(t) * o, Y + 0.0045, Math.sin(t) * o]; for (let i = 0; i < n; i++) { const a = (i / n) * 6.2832, b = ((i + 1) / n) * 6.2832; look(s, f(a, 0), f(a, 1.76), f(b, 1.76), f(b, 0), [0, 1, 0], TEAL); } for (const [r, dy, c] of [[1.15, 0, WHITE], [0.85, 0.12, TEAL], [0.7, 0.3, CORAL], [0.42, 0.42, TEAL]] as const) for (let i = 0; i < 16; i++) { const a = 0.2 + (i / 16) * 4.2, b = 0.2 + ((i + 1) / 16) * 4.2, g = (t: number, o: number): P3 => [Math.cos(t) * o * 1.05, Y + 0.0055 + 0.0008 * dy * 10, Math.sin(t) * o + dy * 0.6]; look(s, g(a, 0), g(a, r), g(b, r), g(b, 0), [0, 1, 0], c); } }
  for (const e of [-1, 1]) neonText(s, (u, y, o) => [e * u, Y + 0.006 + Math.max(0, o), e * (15.7 - y)], 'BREAKERS', 0, -0.62, 1.25, 0.003, WHITE); for (const e of [-1, 1]) neonText(s, (u, y, o) => [e * (8.55 - y), Y + 0.006 + Math.max(0, o), -e * u], 'SOL COAST ARENA', 0, -0.42, 0.85, 0.003, 0xffe9b8);
  s.size = 0;
  for (const e of [-1, 1]) within(k, pose(0, 0, e * HOOP_Z, e > 0 ? 0 : Math.PI), () => {
    pad(s, -0.62, 0.05, -0.8, 0.62, 0.95, 0.85, TEAL, 0.12); s.box(-0.5, 0.95, 0.1, 0.5, 1.1, 0.7, INK); for (const x of [-0.22, 0.22]) { s.rod([x, 0.9, 0.5], [x, 2.7, -0.9], 0.07, 0xdfe6e6, 8); s.rod([x, 2.7, -0.9], [x, 3.25, -2.35], 0.06, 0xdfe6e6, 8); } s.rod([0, 1, 0.75], [0, 3, -1.5], 0.05, STEEL, 8);
    const zb = -2.45; k.clear.box(-0.91, 2.9, zb - 0.02, 0.91, 3.97, zb + 0.02, 0xe6f6f8); for (const [a, b, c, d] of [[-0.93, 2.88, 0.93, 2.94], [-0.93, 3.93, 0.93, 3.99], [-0.93, 2.88, -0.87, 3.99], [0.87, 2.88, 0.93, 3.99], [-0.3, 3.05, 0.3, 3.08], [-0.3, 3.5, 0.3, 3.53], [-0.3, 3.05, -0.27, 3.53], [0.27, 3.05, 0.3, 3.53]]) s.box(a, b, zb - 0.035, c, d, zb + 0.03, WHITE); pad(s, -0.95, 2.8, zb - 0.06, 0.95, 2.92, zb + 0.06, CORAL, 0.03);
    const n = 14, R = 0.23, zc = zb - 0.38; for (let i = 0; i < n; i++) { const a = (i / n) * 6.2832, b = ((i + 1) / n) * 6.2832; s.rod([Math.sin(a) * R, 3.05, zc + Math.cos(a) * R], [Math.sin(b) * R, 3.05, zc + Math.cos(b) * R], 0.014, 0xff5a1f, 5); s.rod([Math.sin(a) * R, 3.04, zc + Math.cos(a) * R], [Math.sin(b) * 0.14, 2.64, zc + Math.cos(b) * 0.14], 0.006, WHITE, 3); s.rod([Math.sin(b) * R, 3.04, zc + Math.cos(b) * R], [Math.sin(a) * 0.14, 2.64, zc + Math.cos(a) * 0.14], 0.006, WHITE, 3); } s.box(-0.07, 3.0, zb - 0.16, 0.07, 3.06, zb, 0xff5a1f);
    s.box(-0.3, 4.05, zb - 0.1, 0.3, 4.35, zb + 0.1, INK); neonText(k.glow, (u, y, o) => [-u, y, zb - 0.1 - o], '24', 0, 4.1, 0.2, 0.01, 0xff4a3c);
  });
  // Scorers' table and the two benches on the long side.
  pad(s, 10.6, 0, -4, 11.3, 0.8, 4, NIGHT, 0.04); k.glow.box(10.57, 0.12, -3.9, 10.6, 0.68, 3.9, 0x0f6f86); neonText(k.glow, (u, y, o) => [10.56 - o, y, u], 'GO BREAKERS', 0, 0.24, 0.34, 0.01, 0xfff2cf); for (let z = -3.4; z <= 3.5; z += 1.7) { s.box(10.8, 0.8, z - 0.2, 10.84, 1.06, z + 0.2, INK); pad(s, 11.7, 0.42, z - 0.22, 12.14, 0.5, z + 0.22, TEAL, 0.03); s.box(12.1, 0.5, z - 0.22, 12.16, 0.95, z + 0.22, TEAL); s.box(11.88, 0, z - 0.04, 11.96, 0.42, z + 0.04, STEEL); }
  for (const e of [-1, 1]) for (let i = 0; i < 10; i++) { const z = e * (6 + i * 0.75); pad(s, 11, 0.42, z - 0.27, 11.5, 0.52, z + 0.27, e > 0 ? TEAL : CORAL, 0.04); pad(s, 11.44, 0.5, z - 0.27, 11.54, 1, z + 0.27, e > 0 ? TEAL : CORAL, 0.03); for (const dx of [11.05, 11.45]) for (const dz of [-0.22, 0.22]) s.rod([dx, 0, z + dz], [dx, 0.42, z + dz], 0.016, STEEL, 5); }
}

function ringSet(k: Kits): void {
  const s = k.solid, H = RING_BOX.half, T = RING_BOX.top; s.box(-H, 0, -H, H, T - 0.06, H, 0x17323d); s.box(-H - 0.04, T - 0.16, -H - 0.04, H + 0.04, T, H + 0.04, CORAL, 0xe9eef0);
  for (const e of [-1, 1]) { neonText(s, (u, y, o) => [e * u, y, e * (H + 0.02 + o)], 'FIGHT NIGHT', 0, 0.32, 0.62, 0.02, WHITE); neonText(s, (u, y, o) => [e * (H + 0.02 + o), y, -e * u], 'SOL COAST ARENA', 0, 0.34, 0.5, 0.02, SUN); }
  const P = H - 0.55, corners = [[-P, -P, 0xc8302f], [P, -P, WHITE], [P, P, 0x2f63c8], [-P, P, WHITE]] as const;
  corners.forEach(([x, z, c], i) => { s.round(x, T, z, 0.07, 0.07, 1.45, STEEL, 12); pad(s, x - 0.13, T + 0.35, z - 0.13, x + 0.13, T + 1.4, z + 0.13, c, 0.06); const [a, b] = corners[(i + 1) % 4]; [0.42, 0.72, 1.02, 1.32].forEach((h, j) => s.rod([x, T + h, z], [a, T + h, b], 0.022, [0xc8302f, WHITE, 0x2f63c8, WHITE][j], 6)); });
  neonText(s, (u, y, o) => [u, T + 0.008 + Math.max(0, o), -y], 'SOL COAST', 0, -0.5, 1, 0.003, TEAL); for (const [x, z] of [[-H - 0.7, -P], [H + 0.7, P]]) for (let i = 0; i < 3; i++) s.box(x - 0.35, 0, z - 0.4 , x + 0.35 - 0.2 * i * Math.sign(x), T * (i + 1) / 3.4, z + 0.4, STEEL);
  // Lighting rig above the ring.
  for (const z of [-3.4, 3.4]) { s.rod([-4, 7.6, z], [4, 7.6, z], 0.09, 0xdfe6e6, 6); s.rod([z, 7.6, -4], [z, 7.6, 4], 0.09, 0xdfe6e6, 6); for (const x of [-4, 4]) s.rod([x, 7.6, z], [x, 22, z], 0.02, STEEL, 4); for (const x of [-2.4, 0, 2.4]) { s.box(x - 0.24, 7.2, z - 0.24, x + 0.24, 7.55, z + 0.24, INK); k.glow.box(x - 0.2, 7.17, z - 0.2, x + 0.2, 7.2, z + 0.2, 0xfff6e0); } }
}

function stageSet(k: Kits): void {
  const s = k.solid, { minX, maxX, minZ, maxZ, top } = STAGE_BOX; s.box(minX, 0, minZ, maxX, top, maxZ, 0x15181d, 0x2a2f36); s.box(minX, top - 0.12, maxZ, maxX, top + 0.005, maxZ + 0.04, STEEL); for (let x = minX + 0.75; x < maxX; x += 1.5) k.glow.box(x - 0.55, 0.4, maxZ + 0.01, x + 0.55, 0.52, maxZ + 0.03, PINK);
  // Towers, a flown truss and the screen behind the band.
  for (const x of [minX - 1, maxX + 1]) for (const z of [minZ + 0.6, maxZ - 0.6]) { for (const [a, b] of [[-0.25, -0.25], [0.25, -0.25], [0.25, 0.25], [-0.25, 0.25]]) s.rod([x + a, 0, z + b], [x + a, 9.4, z + b], 0.035, 0xc3ccd0, 6); for (let y = 0.3; y < 9; y += 0.7) { s.rod([x - 0.25, y, z - 0.25], [x + 0.25, y + 0.7, z - 0.25], 0.018, 0xc3ccd0, 4); s.rod([x - 0.25, y, z + 0.25], [x + 0.25, y + 0.7, z + 0.25], 0.018, 0xc3ccd0, 4); } }
  for (const z of [minZ + 0.6, maxZ - 0.6]) for (const y of [9, 9.5]) s.rod([minX - 1.3, y, z], [maxX + 1.3, y, z], 0.045, 0xc3ccd0, 6); for (let x = minX - 0.6; x < maxX + 1; x += 1.2) { s.box(x - 0.16, 8.45, maxZ - 0.76, x + 0.16, 8.85, maxZ - 0.44, INK); k.glow.box(x - 0.12, 8.43, maxZ - 0.72, x + 0.12, 8.46, maxZ - 0.48, [PINK, TEAL, SUN][Math.abs(Math.round(x)) % 3]); }
  s.box(minX + 0.6, top + 0.8, minZ + 0.1, maxX - 0.6, 8.2, minZ + 0.4, INK); k.glow.box(minX + 0.8, top + 1, minZ + 0.4, maxX - 0.8, 8, minZ + 0.42, 0x2a1450); neonText(k.glow, (u, y, o) => [u, y, minZ + 0.44 + o], 'THE TIDE', 0, 4.1, 2.1, 0.05, PINK); neonText(k.glow, (u, y, o) => [u, y, minZ + 0.44 + o], 'WITH LUNA VEGA', 0, 2.9, 0.75, 0.04, 0xfff2cf);
  // Speakers hung in curves, monitors, drums and amplifiers.
  for (const x of [minX - 1, maxX + 1]) for (let i = 0; i < 9; i++) pad(s, x - 0.6, 8 - i * 0.46, maxZ - 0.2 - i * i * 0.012, x + 0.6, 8.42 - i * 0.46, maxZ + 0.6 - i * i * 0.012, i % 2 ? 0x15181d : 0x20252c, 0.03);
  for (const x of [-5, -2, 2, 5]) s.hexa([[x - 0.35, top, maxZ - 0.9], [x - 0.35, top, maxZ - 0.35], [x + 0.35, top, maxZ - 0.35], [x + 0.35, top, maxZ - 0.9]], [[x - 0.35, top + 0.12, maxZ - 0.9], [x - 0.35, top + 0.4, maxZ - 0.4], [x + 0.35, top + 0.4, maxZ - 0.4], [x + 0.35, top + 0.12, maxZ - 0.9]], INK);
  s.box(-1.7, top, -26.6, 1.7, top + 0.4, -23.6, 0x3a4149); s.rod([0, top + 0.8, -24.7], [0, top + 0.8, -24.2], 0.36, CORAL, 18); for (const [x, y, z, r] of [[-0.6, 0.85, -24.9, 0.2], [0.55, 0.85, -24.9, 0.22], [-0.95, 0.75, -25.5, 0.24], [0.95, 0.7, -25.4, 0.27]]) s.round(x, top + y, z, r, r, 0.3, WHITE, 14); for (const [x, y] of [[-1.25, 1.5], [1.2, 1.6], [-1.4, 1.25]]) { s.round(x, top + y, -24.9, 0.26, 0.26, 0.015, SUN, 14); s.rod([x, top + 0.4, -24.9], [x, top + y, -24.9], 0.014, STEEL, 5); }
  for (const x of [-5.2, -3.6, 3.6, 5.2]) { pad(s, x - 0.55, top, -27, x + 0.55, top + 1.3, -26.4, 0x20252c, 0.05); s.box(x - 0.45, top + 0.1, -26.4, x + 0.45, top + 1, -26.38, 0x55636a); }
  s.rod([0, top, -17.6], [0, top + 1.5, -17.6], 0.016, STEEL, 6); s.ball(0, top + 1.55, -17.6, 0.04, 0.05, 0.04, INK, 8);
  // Barrier in front of the crowd.
  for (let x = -9; x < 9; x += 1.2) { s.box(x + 0.03, 0.05, -13.24, x + 1.17, 1.2, -13.18, 0xc3ccd0); s.box(x, 1.14, -13.3, x + 1.2, 1.2, -13.1, 0xe9eef0); }
  within(k, pose(0, 0, 26.4), () => { pad(s, -2.4, 0, -1.4, 2.4, 0.3, 1.4, 0x20252c, 0.04); pad(s, -1.8, 0.3, -0.9, 1.8, 1.1, -0.2, 0x3a4149, 0.05); for (let x = -1.6; x < 1.7; x += 0.2) k.glow.box(x, 1.1, -0.8, x + 0.08, 1.115, -0.3, [TEAL, SUN, PINK][Math.round((x + 1.6) * 5) % 3]); });
}

function scoreboard(): { root: THREE.Group; show(a: string, b: string): void } {
  const root = new THREE.Group(), k = newKits(), s = k.solid, B = 12, W = 3.6, H = 3.9;
  s.bevel(-W, B, -W, W, B + H + 0.5, W, 0.35, INK); s.bevel(-W - 0.25, B + H + 0.5, -W - 0.25, W + 0.25, B + H + 1, W + 0.25, 0.2, WHITE); s.bevel(-W + 0.7, B - 0.9, -W + 0.7, W - 0.7, B, W - 0.7, 0.2, NIGHT); s.bevel(-W + 0.4, B + H + 1, -W + 0.4, W - 0.4, B + H + 2, W - 0.4, 0.3, TEAL);
  for (const [x, z] of [[-2, -2], [2, -2], [2, 2], [-2, 2]]) s.rod([x, B + H + 2, z], [x, BOWL.roof - 0.4, z], 0.05, STEEL, 6);
  const faces = [0, 1, 2, 3].map((i) => (i * Math.PI) / 2);
  for (const f of faces) within(k, pose(0, 0, 0, f), () => { k.glow.box(-W + 0.3, B + 0.35, W, W - 0.3, B + H + 0.15, W + 0.02, 0x0c2f42); k.glow.box(-W + 0.75, B - 0.7, W - 0.7, W - 0.75, B - 0.2, W - 0.68, 0x0f6f86); neonText(k.glow, (u, y, o) => [u, y, W - 0.35 + o], 'SOL COAST', 0, B + H + 1.2, 0.6, 0.03, 0xfff2cf); });
  for (const m of meshesOf(k)) root.add(m);
  let shown: THREE.Mesh[] = [], last = '';
  return {
    root,
    show(a, b) {
      if (last === a + b) return;
      last = a + b;
      for (const m of shown) { m.removeFromParent(); m.geometry.dispose(); }
      const n = newKits();
      n.glow.size = 9;
      for (const f of faces) within(n, pose(0, 0, 0, f), () => { const at = (u: number, y: number, o: number): P3 => [u, y, W + 0.04 + o], size = (t: string) => Math.min(1.25, 6 / Math.max(4, t.length * 0.8)); neonText(n.glow, at, a, 0, B + 2.35, size(a), 0.02, 0xfff2cf); neonText(n.glow, at, b, 0, B + 0.85, size(b), 0.02, SUN); });
      shown = meshesOf(n);
      for (const m of shown) root.add(m);
    },
  };
}

/** The strip of lights along the upper deck; its colours run round the hall. */
function ribbon(): THREE.Mesh {
  const g = new THREE.BufferGeometry(), pos: number[] = [], run: number[] = [], y0 = STOREY * 2 - 0.82, y1 = STOREY * 2 - 0.02, d = BOWL.highFront - 0.02;
  for (const p of stretches([])) for (let i = 0; i < p.n; i++) { const a = p.post(i / p.n), b = p.post((i + 1) / p.n), u = a.at(d), v = b.at(d), l = Math.atan2(u[1], u[0]) * 9, m = Math.atan2(v[1], v[0]) * 9, far = Math.abs(l - m) > 28 ? l : m; for (const [q, y, r, h] of [[u, y0, l, 0], [v, y0, far, 0], [v, y1, far, 1], [u, y0, l, 0], [v, y1, far, 1], [u, y1, l, 1]] as const) { pos.push(q[0], y, q[1]); run.push(r, h); } }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(run, 2));
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: { uTime: clock, uCheer: mood },
    vertexShader: 'varying vec2 vRun; void main() { vRun = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: 'uniform float uTime, uCheer; varying vec2 vRun; void main() { float wave = .5 + .5 * sin(vRun.x * .9 + vRun.y * 1.6 - uTime * (1.2 + uCheer * 5.)); vec3 c = mix(vec3(.01, .16, .22), mix(vec3(.02, .55, .66), vec3(1., .16, .38), uCheer), smoothstep(.35, .75, wave)); c = mix(c, vec3(1., .82, .4), smoothstep(.93, .99, wave)); gl_FragColor = vec4(c, 1.); }',
  }));
  m.name = 'ribbon';
  return m;
}

/** Everything inside the great hall of the arena. */
export function raiseBowl(stage: SetStage): (elapsed: number) => void {
  const a = stage.at(0), b = stage.at(1), c = stage.at(2);
  a.solid.quad([-18, 0, 32], [18, 0, 32], [18, 0, -32], [-18, 0, -32], 0x7f8a90); for (const z of [-24, -16, -8, 0, 8, 16, 24]) a.solid.quad([-17, 0.004, z + 0.02], [17, 0.004, z + 0.02], [17, 0.004, z - 0.02], [-17, 0.004, z - 0.02], 0x6a757b); for (const x of [-8.5, 0, 8.5]) a.solid.quad([x - 0.02, 0.004, 31], [x + 0.02, 0.004, 31], [x + 0.02, 0.004, -31], [x - 0.02, 0.004, -31], 0x6a757b);
  // Tunnels: floor, walls and the roof under the walkway.
  for (const [i, t] of TUNNELS.entries()) { const s = a.solid, top = STOREY - 0.32; s.quad([t.min, 0.002, -30.9], [t.max, 0.002, -30.9], [t.max, 0.002, -43], [t.min, 0.002, -43], i ? TEAL : 0x8b8f92); for (const [x, e] of [[t.min, 1], [t.max, -1]] as const) { look(s, [x, 0, -40.8], [x, 0, -43], [x, top, -43], [x, top, -40.8], [e, 0, 0], 0xe6ddc9); look(s, [x + e * 0.01, 1, -31.2], [x + e * 0.01, 1, -43], [x + e * 0.01, 1.2, -43], [x + e * 0.01, 1.2, -31.2], [e, 0, 0], i ? CORAL : SUN); } neonText(b.glow, (u, y, o) => [(t.min + t.max) / 2 + u, y, -41.18 + o], i ? 'PLAYERS' : 'SERVICE', 0, STOREY - 0.26, 0.24, 0.02, 0xfff2cf); }
  raiseTier(b, LOW); raiseTier(c, HIGH); raiseShell(a, b, c);
  // Eight lamps high in the roof serve the whole hall; they belong to a storey of their own.
  for (const x of [-15, 15]) for (const z of [-33, -11, 11, 33]) stage.lights.push({ floor: BOWL_LAMPS, x, y: 17.5, z, color: 0xfff4e2, power: 150, reach: 64 });

  const blocks: Block[] = [], fans = fillSeats(stage, blocks), board = scoreboard(), sets = { hoops: new THREE.Group(), stage: new THREE.Group(), ring: new THREE.Group() }, ground = stage.group(0);
  for (const [name, draw] of [['hoops', hoops], ['stage', stageSet], ['ring', ringSet]] as const) { const k = newKits(); draw(k); for (const m of meshesOf(k)) sets[name].add(m); ground.add(sets[name]); }
  stage.group(2).add(ribbon()); stage.group(1).add(board.root);
  // Guests on the floor itself: standing before a stage, on chairs round a ring.
  const rnd = seeded('floor guests'), looks = (up: boolean, y: number) => (['near', 'mid', 'far'] as const).map((d) => withShoulder(fanShape(up, d), y)), shapes = { stand: looks(true, 1.38), sit: looks(false, 0.94), chair: [seatShape(), farSeat()] }, onFloor: THREE.InstancedMesh[] = [];
  for (const kind of ['hoops', 'stage', 'ring'] as const) {
    const spots: Place[] = [];
    for (const r of floorCrowd(kind)) { const wide = r.maxX - r.minX < r.maxZ - r.minZ || Math.abs(r.minX + r.maxX) > Math.abs(r.minZ + r.maxZ), stepX = kind === 'stage' ? 0.62 : wide ? 0.92 : 0.58, stepZ = kind === 'stage' ? 0.66 : wide ? 0.58 : 0.92; for (let x = r.minX + 0.3; x < r.maxX - 0.2; x += stepX) for (let z = r.minZ + 0.4; z < r.maxZ - 0.2; z += stepZ) { const j = kind === 'stage' ? 0.16 : 0, px = x + (rnd() - 0.5) * j, pz = z + (rnd() - 0.5) * j, cx = (r.minX + r.maxX) / 2, cz = (r.minZ + r.maxZ) / 2; spots.push({ x: px, y: 0, z: pz, yaw: kind === 'stage' ? 0 : wide ? (cx > 0 ? Math.PI / 2 : -Math.PI / 2) : cz > 0 ? 0 : Math.PI, color: 0 }); } }
    // In patches of a few metres, so only those beside the player are drawn in full.
    const patches = new Map<string, Place[]>();
    for (const p of spots) { const key = `${Math.floor(p.x / 7)},${Math.floor(p.z / 7)}`, list = patches.get(key); if (list) list.push(p); else patches.set(key, [p]); }
    for (const [key, list] of patches) {
      const [near, mid, far] = kind === 'stage' ? shapes.stand : shapes.sit, people = many(far, crowdSurface, shuffled(list, kind + key));
      people.userData.places = shuffled(list, kind + key); dress(people, kind === 'hoops' ? 'courtside' : kind); people.userData.all = list.length; people.count = 0; sets[kind].add(people); onFloor.push(people); blocks.push(blockOf(people, near, mid, far, list, 0));
      if (kind !== 'stage') { const chairs = many(shapes.chair[1], surfaces.solid, list.map((p) => ({ ...p, color: kind === 'ring' ? 0x2b3036 : 0x17607a }))); sets[kind].add(chairs); blocks.push(blockOf(chairs, shapes.chair[0], shapes.chair[1], shapes.chair[1], list, 0)); }
    }
  }
  const ballKit = new MeshKit(); ballKit.ball(0, 0, 0, 0.121, 0.121, 0.121, 0xd9692b, 16); const ball = new THREE.Mesh(ballKit.build(), surfaces.solid); ball.castShadow = true; ground.add(ball);
  // Beams over the stage.
  const cone = new THREE.ConeGeometry(1.5, 16, 20, 1, true).translate(0, -8, 0), beams = Array.from({ length: 8 }, (_, i) => { const m = new THREE.Mesh(cone, new THREE.MeshBasicMaterial({ color: [PINK, TEAL, SUN, 0x7a5bd0][i % 4], transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false })); m.position.set(-8.4 + i * 2.4, 8.5, STAGE_BOX.maxZ - 0.6); sets.stage.add(m); return m; });
  let filled = -1, filledLow = -1, worn = '';
  return (elapsed) => {
    const now = arenaStage;
    for (const b of blocks) { const { x, z, floor } = now.eye, away = Math.hypot(Math.max(b.minX - x, x - b.maxX, 0), Math.max(b.minZ - z, z - b.maxZ, 0)), level = Math.abs(b.floor - floor) < 2, g = level && away < (b.floor === 1 && floor === 1 ? 2.5 : 4.5) ? b.near : level && away < 14 ? b.mid : b.far; if (b.mesh.geometry !== g) b.mesh.geometry = g; }
    mood.value += (now.cheer - mood.value) * 0.06;
    const occasion = now.set === 'hoops' && now.whiteOut ? 'white' : now.set;
    if (occasion !== 'bare' && worn !== occasion) { worn = occasion; for (const f of fans) dress(f, occasion); }
    if (filled !== now.fill || filledLow !== now.fillLow) { filled = now.fill; filledLow = now.fillLow; for (const f of fans) { f.count = Math.round(f.userData.all * Math.min(1, f.userData.low ? filledLow : filled)); f.visible = f.count > 0; } for (const f of onFloor) f.count = Math.round(f.userData.all * Math.min(1, filledLow * 1.08)); }
    for (const [name, g] of Object.entries(sets)) g.visible = name === now.set;
    board.show(now.board[0], now.board[1]);
    ball.visible = now.ball !== null;
    if (now.ball) { ball.position.set(now.ball.x, now.ball.y, now.ball.z); ball.rotation.set(elapsed * 6, elapsed * 2, 0); }
    const show = now.set === 'stage' && now.lights < 0.7;
    beams.forEach((m, i) => { m.visible = show; m.rotation.set(-0.75 - 0.35 * Math.sin(elapsed * 0.9 + i), 0, Math.sin(elapsed * 0.7 + i * 0.8) * 0.6); });
  };
}
/** The pretend storey the lamps of the great hall belong to. */
export const BOWL_LAMPS = 90;
