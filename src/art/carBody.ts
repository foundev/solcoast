import { type Kits, type MeshKit, type P2, type P3, newKits } from './meshKit';

/** Everything that makes one car different from another. Distances along the car count forward from the middle. */
export interface CarPlan {
  width: number; front: number; rear: number;
  wheel: number; axleFront: number; axleRear: number; sill: number;
  /** Height of the body's upper edge from nose to tail. */
  belt: readonly P2[];
  /** Where the windscreen starts and ends, then where the rear window starts and ends. */
  screen: P2; back: P2; roof: number; waistWidth: number; roofWidth: number;
  open?: boolean; lamps: 'slim' | 'round' | 'block'; tail: 'bar' | 'round' | 'block'; wing?: 'low' | 'tall';
  rims: 'five' | 'mesh' | 'disc' | 'steel'; grille: 'wide' | 'small' | 'none'; seat: P3; interior: number; rails?: boolean;
  /** How much the bonnet rises between the wings; negative lets the wings stand proud. */
  bonnet: number;
}

export const CAR_PLANS = {
  ferrari: { width: 2.0, front: 2.24, rear: -2.22, wheel: 0.35, axleFront: 1.35, axleRear: -1.3, sill: 0.17, belt: [[2.24, 0.5], [1.85, 0.72], [1.35, 0.85], [0.7, 0.86], [-0.3, 0.88], [-1.3, 1.0], [-2.22, 0.93]], screen: [0.95, 0.02], back: [-0.66, -1.62], roof: 1.17, waistWidth: 1.5, roofWidth: 1.02, lamps: 'slim', tail: 'round', wing: 'low', rims: 'five', grille: 'wide', seat: [-0.34, 0.32, 0.14], interior: 0xb5452f, bonnet: -0.05 },
  spyder: { width: 1.94, front: 2.12, rear: -2.12, wheel: 0.34, axleFront: 1.3, axleRear: -1.24, sill: 0.19, belt: [[2.12, 0.56], [1.75, 0.74], [1.3, 0.86], [0.7, 0.88], [0, 0.86], [-0.9, 0.95], [-1.4, 0.98], [-2.12, 0.86]], screen: [0.72, 0.3], back: [-0.62, -0.9], roof: 1.24, waistWidth: 1.54, roofWidth: 1.24, open: true, lamps: 'round', tail: 'round', rims: 'five', grille: 'small', seat: [-0.35, 0.42, 0.08], interior: 0xc98a55, bonnet: -0.035 },
  gt: { width: 1.98, front: 2.32, rear: -2.26, wheel: 0.36, axleFront: 1.44, axleRear: -1.38, sill: 0.19, belt: [[2.32, 0.6], [1.85, 0.8], [1.4, 0.88], [0.7, 0.92], [0, 0.92], [-1.2, 1.0], [-1.9, 1.0], [-2.26, 0.92]], screen: [0.72, -0.12], back: [-0.72, -1.78], roof: 1.27, waistWidth: 1.54, roofWidth: 1.06, lamps: 'slim', tail: 'bar', rims: 'mesh', grille: 'wide', seat: [-0.35, 0.36, -0.04], interior: 0xe0cfb4, bonnet: -0.03 },
  coupe: { width: 1.9, front: 2.24, rear: -2.2, wheel: 0.345, axleFront: 1.38, axleRear: -1.32, sill: 0.22, belt: [[2.24, 0.68], [1.6, 0.85], [0.95, 0.93], [0, 0.95], [-1.0, 1.0], [-1.7, 1.0], [-2.2, 0.92]], screen: [0.84, 0.1], back: [-0.72, -1.52], roof: 1.34, waistWidth: 1.52, roofWidth: 1.1, lamps: 'round', tail: 'bar', rims: 'five', grille: 'small', seat: [-0.35, 0.4, -0.02], interior: 0x7d3b2d, bonnet: 0.03 },
  jdm: { width: 1.84, front: 2.2, rear: -2.16, wheel: 0.335, axleFront: 1.32, axleRear: -1.27, sill: 0.2, belt: [[2.2, 0.66], [1.6, 0.8], [0.95, 0.9], [0, 0.95], [-1.0, 1.02], [-1.7, 1.02], [-2.16, 0.97]], screen: [0.82, 0.16], back: [-0.66, -1.5], roof: 1.36, waistWidth: 1.5, roofWidth: 1.1, lamps: 'slim', tail: 'round', wing: 'tall', rims: 'mesh', grille: 'wide', seat: [-0.32, 0.41, 0.16], interior: 0x2d3138, bonnet: 0.0 },
  ev: { width: 1.92, front: 2.2, rear: -2.18, wheel: 0.36, axleFront: 1.42, axleRear: -1.4, sill: 0.25, belt: [[2.2, 0.74], [1.7, 0.88], [1.1, 0.98], [0, 1.0], [-1.0, 1.06], [-1.7, 1.08], [-2.18, 1.0]], screen: [1.14, 0.32], back: [-0.78, -1.72], roof: 1.52, waistWidth: 1.56, roofWidth: 1.14, lamps: 'slim', tail: 'bar', rims: 'disc', grille: 'none', seat: [-0.35, 0.54, 0.04], interior: 0xe9e5db, bonnet: 0.045 },
  taxi: { width: 1.9, front: 2.34, rear: -2.34, wheel: 0.345, axleFront: 1.44, axleRear: -1.4, sill: 0.26, belt: [[2.34, 0.76], [1.85, 0.9], [1.05, 0.98], [0, 1.0], [-1.2, 1.03], [-1.8, 1.02], [-2.34, 0.95]], screen: [1.0, 0.34], back: [-0.86, -1.42], roof: 1.53, waistWidth: 1.56, roofWidth: 1.18, lamps: 'block', tail: 'block', rims: 'steel', grille: 'wide', seat: [-0.35, 0.56, 0.02], interior: 0x3c4148, bonnet: 0.04 },
  suv: { width: 2.02, front: 2.32, rear: -2.32, wheel: 0.4, axleFront: 1.44, axleRear: -1.42, sill: 0.34, belt: [[2.32, 0.98], [1.9, 1.08], [1.1, 1.16], [0, 1.18], [-1.2, 1.2], [-2.0, 1.2], [-2.32, 1.16]], screen: [1.08, 0.5], back: [-1.9, -2.2], roof: 1.8, waistWidth: 1.72, roofWidth: 1.36, lamps: 'block', tail: 'block', rims: 'five', grille: 'wide', seat: [-0.37, 0.62, 0.04], interior: 0x4b4640, rails: true, bonnet: 0.05 },
} satisfies Record<string, CarPlan>;

const DARK = 0x1d2125, TYRE = 0x1a1c1f, METAL = 0xcdd2d4;

/** Smooth curve through points listed from high to low position, without overshooting. */
export function curve(points: readonly P2[]): (s: number) => number {
  const p = [...points].sort((a, b) => a[0] - b[0]), slope = p.slice(1).map((q, i) => (q[1] - p[i][1]) / (q[0] - p[i][0]));
  const m = p.map((_, i) => (i === 0 ? slope[0] : i === p.length - 1 ? slope[i - 1] : slope[i - 1] * slope[i] <= 0 ? 0 : (2 * slope[i - 1] * slope[i]) / (slope[i - 1] + slope[i])));
  return (s) => {
    if (s <= p[0][0]) return p[0][1];
    let i = 0;
    while (i < p.length - 2 && s > p[i + 1][0]) i++;
    const h = p[i + 1][0] - p[i][0], t = Math.min(1, (s - p[i][0]) / h), u = 1 - t;
    return p[i][1] * (1 + 2 * t) * u * u + m[i] * h * t * u * u + p[i + 1][1] * t * t * (3 - 2 * t) - m[i + 1] * h * t * t * u;
  };
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const steps = (a: number, b: number, n: number) => Array.from({ length: n + 1 }, (_, i) => lerp(a, b, i / n));
/** Body width from sill to belt. The step at CREASE catches the light as a line along the doors. */
const CREASE = 0.7, LOWER = curve([[0, 0.93], [0.16, 0.985], [0.45, 0.988], [CREASE, 1]]), UPPER = curve([[CREASE, 1], [0.85, 0.965], [1, 0.895]]);
const section = (t: number) => (t < CREASE ? LOWER(t) : UPPER(t));

export interface CarKits {
  /** Body colour, chosen by the game. */
  paint: MeshKit;
  /** Lamps, lit by the game. */
  head: MeshKit; tail: MeshKit;
  /** Tyres, trim, seats and the rest, in fixed colours. */
  trim: Kits;
}

/** Builds a car body facing -Z on y = 0, without wheels. `cabin` adds seats and a dashboard. */
export function buildCarBody(c: CarPlan, cabin: boolean): CarKits {
  const paint = newKits().solid, head = newKits().solid, tail = newKits().solid, trim = newKits();
  const belt = curve(c.belt), arch = c.wheel + 0.045, half = c.width / 2, F = c.front, B = c.rear, WHITE = 0xffffff, lean = c.lamps === 'block' ? 0.03 : 0.1;
  const plan = (s: number) => {
    const e = s > 0 ? s / F : s / B, inset = Math.max(0, (Math.abs(e) - 0.84) / 0.16);
    return 1 - 0.085 * Math.pow(Math.abs(e), 4) - 0.13 * Math.pow(inset, 2.4);
  };
  const low = (s: number) => c.sill + 0.07 * Math.pow(Math.max(0, (Math.abs(s) - Math.abs(s > 0 ? F : B) + 0.45) / 0.45), 2);
  const share = (s: number, y: number) => Math.min(1, Math.max(0, (y - low(s)) / (belt(s) - low(s))));
  const wide = (s: number, y: number) => {
    let w = half * plan(s) * section(share(s, y));
    for (const a of [c.axleFront, c.axleRear]) { const d = Math.hypot(s - a, y - c.wheel) - arch; w += 0.028 * Math.exp(-Math.pow(d / 0.13, 2)) * (Math.abs(s - a) < arch + 0.4 ? 1 : 0); }
    return w;
  };
  /** Bends the nose and tail: bulged in plan, leaning back toward the top. */
  const bend = (s: number, x: number, y: number): P3 => {
    const v = share(s, y), nose = Math.max(0, (s - (F - 0.7)) / 0.7), rump = Math.max(0, (B + 0.7 - s) / 0.7), w = half * plan(s), round = 1 - Math.min(1, (x / w) ** 2);
    const out = nose * nose * (0.09 * round - lean * v * v + 0.05 * Math.sin(Math.PI * Math.min(1, v * 1.5))) - rump * rump * (0.07 * round - 0.05 * v * v + 0.04 * Math.sin(Math.PI * v));
    return [x, y, -(s + out)];
  };

  // Sides, cut around the wheels.
  const marks = new Set<number>([F, B]);
  for (const a of [c.axleFront, c.axleRear]) for (let i = 0; i <= 12; i++) marks.add(a + arch * Math.cos((i / 12) * Math.PI));
  for (const [a, b, n] of [[F, c.axleFront + arch, 7], [c.axleFront - arch, c.axleRear + arch, 9], [c.axleRear - arch, B, 7]] as const) for (const s of steps(a, b, n)) marks.add(s);
  const at = [...marks].sort((a, b) => b - a).filter((s, i, all) => i === 0 || all[i - 1] - s > 1e-4);
  const bottom = (s: number) => {
    for (const a of [c.axleFront, c.axleRear]) { const d = Math.abs(s - a); if (d < arch - 1e-6) return Math.max(low(s), c.wheel + Math.sqrt(arch * arch - d * d)); }
    return low(s);
  };
  for (const side of [-1, 1]) {
    const strip = (from: (s: number) => number, to: (s: number) => number, rows: number) => paint.sheet(at.map((s) => steps(0, 1, rows).map((t) => { const y = lerp(from(s), to(s), t); return bend(s, side * wide(s, y), y); })), WHITE, side > 0);
    const fold = (s: number) => Math.max(bottom(s) + 0.01, lerp(low(s), belt(s), CREASE));
    strip(bottom, fold, 6);
    strip(fold, belt, 4);
    // Dark lining of the wheel arches.
    for (const a of [c.axleFront, c.axleRear]) trim.solid.sheet(steps(0, Math.PI, 12).map((r) => { const s = a + arch * Math.cos(r), y = Math.max(low(s), c.wheel + arch * Math.sin(r)); return [[side * wide(s, y), y, -s], [side * (half - 0.36), y, -s]] as P3[]; }), DARK, side < 0);
    for (const a of [c.axleFront, c.axleRear]) trim.solid.box(Math.min(side * (half - 0.36), side * (half - 0.4)), c.sill, -a - arch, Math.max(side * (half - 0.36), side * (half - 0.4)), Math.min(c.wheel + arch, belt(a) - 0.13), -a + arch, DARK);
    // Door edges and handles, sills.
    const doors = c.roof > 1.45 ? [c.screen[0] - 0.14, (c.screen[0] + c.back[0]) / 2 - 0.02, c.back[0] + 0.1] : [c.screen[0] - 0.1, c.back[0] + 0.2];
    for (const d of doors) trim.solid.sheet([d + 0.006, d - 0.006].map((s) => steps(c.sill + 0.12, belt(s) - 0.02, 5).map((y) => bend(s, side * (wide(s, y) + 0.003), y))), DARK, side > 0);
    for (const d of doors.slice(1)) { const y = belt(d) - 0.17, s0 = d + 0.24, s1 = d + 0.07, x = side * wide(s1, y); trim.solid.box(Math.min(x, x + side * 0.018), y, -s0, Math.max(x, x + side * 0.018), y + 0.028, -s1, METAL); }
    const sx = side * (half * 0.95), a = c.axleFront - arch, b = c.axleRear + arch;
    trim.solid.box(Math.min(sx, sx + side * 0.035), c.sill - 0.035, -a, Math.max(sx, sx + side * 0.035), c.sill + 0.045, -b, DARK);
  }

  // Bonnet, boot and the narrow shoulders beside the windows.
  const [f0, f1] = c.screen, [r0, r1] = c.back, inner = c.waistWidth / 2;
  const deck = (from: number, to: number, n: number, crown: number) => paint.sheet(steps(from, to, n).map((s) => { const y = belt(s), w = wide(s, y); return steps(-1, 1, 12).map((u) => { const p = bend(s, u * w, y), lift = crown * (1 - u * u) + (from > 0 ? 0.018 * Math.exp(-(((Math.abs(u) - 0.52) / 0.12) ** 2)) : 0), fade = Math.min(1, Math.min(Math.abs(s - F), Math.abs(s - B)) / 0.4); return [p[0], p[1] + lift * fade, p[2]] as P3; }); }), WHITE);
  const cowl = c.open ? f0 - 0.06 : f0 - 0.12;
  deck(F, cowl, 10, c.bonnet);
  deck(c.open ? r1 + 0.1 : r1 + 0.06, B, 7, 0.03);
  for (const side of [-1, 1]) paint.sheet(steps(cowl, (c.open ? r1 + 0.1 : r1 + 0.06), 10).map((s) => [side * wide(s, belt(s)), side * inner].map((x) => [x, belt(s), -s] as P3)), WHITE, side > 0);
  // Nose and tail panels.
  const face = (s: number, n: number) => steps(low(s), belt(s), 8).map((y) => { const w = wide(s, y); return steps(-1, 1, n).map((u) => bend(s, u * w, y)); });
  paint.sheet(face(F, 12), WHITE);
  paint.sheet(face(B, 12), WHITE, true);
  trim.solid.box(-half * 0.8, c.sill - 0.02, -F + 0.3, half * 0.8, c.sill + 0.02, -B - 0.3, DARK);
  /** Panel laid on the nose or tail between shares of its width and height, wrapping round the corner. */
  const patch = (kit: MeshKit, end: number, u0: number, u1: number, v0: number, v1: number, color: number, off = 0.012, slant = 0) => { [u0, u1] = [Math.min(u0, u1), Math.max(u0, u1)]; kit.sheet(steps(0, 1, 3).map((j) => steps(u0, u1, 6).map((u) => { const v = lerp(v0, v1, j / 3) + slant * (Math.abs(u) - Math.min(Math.abs(u0), Math.abs(u1))), y = lerp(low(end), belt(end), v), past = Math.max(0, Math.abs(u) - 1), s = end - Math.sign(end) * past * half; const p = bend(s, (past > 0 ? Math.sign(u) * (wide(s, y) + off) : u * wide(end, y)), y); return [p[0], p[1], p[2] - Math.sign(end) * off] as P3; })), color, end < 0); };
  const disc = (kit: MeshKit, end: number, x: number, v: number, r: number, color: number, deep = 0.03) => { const y = lerp(low(end), belt(end), v), p = bend(end, x, y), d = Math.sign(end); kit.rod([p[0], p[1], p[2] + d * 0.05], [p[0], p[1], p[2] - d * deep], r, color, 18); };
  for (const side of [-1, 1]) {
    if (c.lamps === 'slim') { patch(trim.solid, F, side * 0.44, side * 1.34, 0.6, 0.86, DARK, 0.008, 0.12); patch(head, F, side * 0.5, side * 1.28, 0.68, 0.82, WHITE, 0.018, 0.12); }
    if (c.lamps === 'block') { patch(trim.solid, F, side * 0.54, side * 1.14, 0.5, 0.92, DARK, 0.008); patch(head, F, side * 0.58, side * 1.09, 0.56, 0.87, WHITE, 0.018); }
    if (c.lamps === 'round') { disc(trim.solid, F, side * half * 0.64, 0.7, 0.125, DARK, 0.03); disc(head, F, side * half * 0.64, 0.7, 0.1, WHITE, 0.045); }
    if (c.tail === 'round') { for (const x of [0.4, 0.68]) { disc(trim.solid, B, side * half * x, 0.72, 0.092, DARK, 0.03); disc(tail, B, side * half * x, 0.72, 0.072, 0xffffff, 0.045); } }
    if (c.tail === 'block') { patch(trim.solid, B, side * 0.6, side * 1.14, 0.6, 0.92, DARK, 0.008); patch(tail, B, side * 0.63, side * 1.1, 0.64, 0.88, WHITE, 0.018); }
    // Exhaust pipes, not for the electric car.
    if (c.grille !== 'none') { const p = bend(B, side * half * 0.56, c.sill + 0.12); trim.solid.rod([p[0], p[1], p[2] - 0.12], [p[0], p[1], p[2] + 0.05], 0.045, METAL, 12); }
    // Mirrors.
    const my = belt(f0 - 0.2), mx = side * (wide(f0 - 0.2, my) - 0.02);
    paint.ball(mx + side * 0.13, my + 0.1, -(f0 - 0.24), 0.11, 0.065, 0.07, WHITE, 10);
    trim.solid.rod([mx, my, -(f0 - 0.2)], [mx + side * 0.09, my + 0.08, -(f0 - 0.22)], 0.018, DARK, 6);
  }
  if (c.tail === 'bar') { patch(trim.solid, B, -1.12, 1.12, 0.7, 0.86, DARK, 0.008); patch(tail, B, -1.08, 1.08, 0.75, 0.81, WHITE, 0.018); }
  if (c.grille === 'wide') { patch(trim.solid, F, -0.74, 0.74, 0.12, 0.5, DARK, 0.01); for (const v of [0.22, 0.34]) patch(trim.solid, F, -0.7, 0.7, v, v + 0.03, 0x4a5056, 0.016); if (c.lamps === 'block') { patch(trim.solid, F, -0.48, 0.48, 0.54, 0.88, DARK, 0.01); for (const v of [0.6, 0.7, 0.8]) patch(trim.solid, F, -0.45, 0.45, v, v + 0.035, METAL, 0.018); } }
  if (c.grille === 'small') { patch(trim.solid, F, -0.36, 0.36, 0.16, 0.48, DARK, 0.01); for (const side of [-1, 1]) patch(trim.solid, F, side * 0.56, side * 0.86, 0.16, 0.36, DARK, 0.01); }
  if (c.grille === 'none') patch(trim.solid, F, -0.6, 0.6, 0.1, 0.24, DARK, 0.01);
  patch(trim.solid, F, -0.18, 0.18, 0.3, 0.46, 0xf6f1e2, 0.02); patch(trim.solid, F, -0.14, 0.14, 0.35, 0.41, 0x2b6f86, 0.024);
  patch(trim.solid, F, -0.05, 0.05, 0.78, 0.9, METAL, 0.014);
  patch(trim.solid, F, -0.96, 0.96, 0.0, 0.09, DARK, 0.03);
  patch(trim.solid, B, -0.9, 0.9, 0.0, 0.24, DARK, 0.012);
  patch(trim.solid, B, -0.26, 0.26, 0.4, 0.58, 0xf6f1e2, 0.014);
  patch(trim.solid, B, -0.2, 0.2, 0.445, 0.535, 0x2b6f86, 0.018);

  // Cabin: curved glass between painted pillars, under a painted roof.
  const roofAt = (s: number) => { const t = (s - (f1 + r0) / 2) / ((f1 - r0) / 2 || 1); return c.roof - 0.055 * Math.min(1.4, t * t); };
  const wr = c.roofWidth / 2;
  const sideWall = (side: number, u: number, v: number): P3 => { const s = lerp(lerp(f0, f1, v), lerp(r1, r0, v), u), y = lerp(belt(s) - 0.01, roofAt(s) - 0.03, v); return [side * (lerp(inner, wr, v) + 0.035 * Math.sin(Math.PI * v)), y, -s]; };
  const screen = (a: number, b: number, u: number, v: number, dir: number): P3 => { const s = lerp(a, b, v), y = lerp(belt(a) - 0.01, roofAt(b) - 0.03, v), w = lerp(inner, wr, v) + 0.035 * Math.sin(Math.PI * v), n = 1 - u * u; return [u * w, y + 0.035 * n * v, -(s + dir * (0.1 * n * (1 - v * 0.55) + 0.03 * Math.sin(Math.PI * v)))]; };
  const panel = (f: (u: number, v: number) => P3, us: readonly number[], vs: readonly number[], glazed: (i: number, j: number) => boolean, flip: boolean) => {
    for (let i = 0; i + 1 < us.length; i++) for (let j = 0; j + 1 < vs.length; j++) {
      const g = glazed(i, j), grid = steps(vs[j], vs[j + 1], j === 1 || g ? 5 : 1).map((v) => steps(us[i], us[i + 1], us[i + 1] - us[i] > 0.2 ? 6 : 1).map((u) => f(u, v)));
      if (g) trim.glass.sheet(grid, 0x243640, flip); else paint.sheet(grid, WHITE, flip);
    }
  };
  panel((u, v) => screen(f0, f1, u, v, 1), [-1, -0.93, 0.93, 1], [0, 0.03, 0.93, 1], (i, j) => i === 1 && j <= 1, false);
  if (c.open) {
    trim.solid.rod([-wr, roofAt(f1), -f1], [wr, roofAt(f1), -f1], 0.028, DARK, 8);
    for (const side of [-1, 1]) for (const k of [0, 1]) { const x = side * 0.36, z = -(r0 - 0.06 - k * 0.0); if (k) trim.solid.rod([x - 0.17, belt(r0), z], [x - 0.17, belt(r0) + 0.2, z], 0.028, METAL, 8); else { trim.solid.rod([x + 0.17, belt(r0), z], [x + 0.17, belt(r0) + 0.2, z], 0.028, METAL, 8); trim.solid.rod([x - 0.17, belt(r0) + 0.2, z], [x + 0.17, belt(r0) + 0.2, z], 0.028, METAL, 8); } }
    for (const side of [-1, 1]) paint.ball(side * 0.36, belt(-1.3) + 0.03, 1.28, 0.2, 0.1, 0.42, WHITE, 12);
  } else {
    const long = c.roof > 1.45, mid = long ? 0.5 : 0.62, us = [0, 0.045, mid - 0.018, mid + 0.018, long ? 0.93 : 0.9, 1];
    for (const side of [-1, 1]) panel((u, v) => sideWall(side, u, v), us, [0, 0.04, 0.9, 1], (i, j) => j === 1 && (i === 1 || i === 3), side < 0);
    for (const side of [-1, 1]) for (let i = 0; i < 8; i++) { const a = sideWall(side, i / 8, 0.012), b = sideWall(side, (i + 1) / 8, 0.012); trim.solid.rod([a[0] + side * 0.012, a[1], a[2]], [b[0] + side * 0.012, b[1], b[2]], 0.012, DARK, 5); }
    panel((u, v) => screen(r1, r0, u, v, -1), [-1, -0.9, 0.9, 1], [0, 0.06, 0.92, 1], (i, j) => i === 1 && j === 1, true);
    paint.sheet(steps(f1, r0, 8).map((s) => steps(-1, 1, 10).map((u) => { const n = 1 - u * u, t = (s - (f1 + r0) / 2) / ((f1 - r0) / 2), out = 0.045 * n * Math.sign(t) * t * t; return [u * wr, roofAt(s) - 0.03 + 0.035 * n, -(s + out)] as P3; })), WHITE);
    if (c.rails) for (const side of [-1, 1]) { trim.solid.rod([side * wr * 0.92, c.roof + 0.03, -f1 + 0.1], [side * wr * 0.92, c.roof + 0.03, -r0 - 0.1], 0.02, METAL, 8); for (const s of [f1 - 0.15, r0 + 0.15]) trim.solid.rod([side * wr * 0.92, roofAt(s) - 0.03, -s], [side * wr * 0.92, c.roof + 0.03, -s], 0.018, METAL, 6); }
  }
  if (c.wing) {
    const y = belt(B) + (c.wing === 'tall' ? 0.27 : 0.12), z = -B - 0.2, w = half * 0.86;
    paint.hexa([[-w, y, z + 0.14], [w, y, z + 0.14], [w, y - 0.03, z - 0.16], [-w, y - 0.03, z - 0.16]], [[-w, y + 0.035, z + 0.14], [w, y + 0.035, z + 0.14], [w, y - 0.005, z - 0.16], [-w, y - 0.005, z - 0.16]], WHITE);
    for (const side of [-1, 1]) { trim.solid.box(side * half * 0.55 - 0.02, belt(B) - 0.03, z - 0.07, side * half * 0.55 + 0.02, y, z + 0.07, DARK); trim.solid.box(Math.min(side * w, side * (w + 0.02)), y - 0.08, z - 0.17, Math.max(side * w, side * (w + 0.02)), y + 0.08, z + 0.16, DARK); }
  }

  if (cabin) {
    const [sx, sy, sz] = c.seat, tub = trim.solid, back = Math.min(c.open ? -r0 - 0.02 : -r1 - 0.12, -c.axleRear - arch - 0.02), fore = -Math.min(f0 - 0.05, c.axleFront - arch - 0.02);
    tub.box(-inner, c.sill + 0.03, fore, inner, c.sill + 0.05, back, 0x2a2d31);
    if (!c.open) tub.box(-inner, belt(r0) - 0.06, back - 0.02, inner, belt(r0) - 0.03, -r1 - 0.02, 0x2a2d31);
    for (const side of [-1, 1]) tub.box(Math.min(side * inner, side * (inner - 0.02)), c.sill, fore, Math.max(side * inner, side * (inner - 0.02)), belt(0) - 0.005, back, c.interior);
    tub.box(-inner, c.sill, back - 0.02, inner, belt(r0) - 0.005, back, c.interior);
    tub.hexa([[-inner, belt(f0) - 0.3, sz - 0.48], [inner, belt(f0) - 0.3, sz - 0.48], [inner, belt(f0) - 0.3, -f0 - 0.02], [-inner, belt(f0) - 0.3, -f0 - 0.02]], [[-inner, belt(f0) - 0.06, sz - 0.5], [inner, belt(f0) - 0.06, sz - 0.5], [inner, belt(f0) + 0.0, -f0 - 0.02], [-inner, belt(f0) + 0.0, -f0 - 0.02]], 0x2c2f34, 0x3a3e44);
    trim.glow.box(-0.12, belt(f0) - 0.24, sz - 0.475, 0.14, belt(f0) - 0.09, sz - 0.47, 0x4fb7c9);
    const chair = (x: number, z: number) => {
      tub.box(x - 0.23, sy - 0.24, z - 0.36, x + 0.23, sy - 0.1, z + 0.14, c.interior);
      tub.hexa([[x - 0.23, sy - 0.16, z + 0.24], [x + 0.23, sy - 0.16, z + 0.24], [x + 0.23, sy - 0.16, z + 0.12], [x - 0.23, sy - 0.16, z + 0.12]], [[x - 0.2, sy + 0.44, z + 0.4], [x + 0.2, sy + 0.44, z + 0.4], [x + 0.2, sy + 0.44, z + 0.3], [x - 0.2, sy + 0.44, z + 0.3]], c.interior);
      tub.box(x - 0.11, sy + 0.46, z + 0.32, x + 0.11, sy + 0.62, z + 0.41, c.interior);
    };
    chair(sx, sz); chair(-sx, sz);
    if (c.roof > 1.45) { tub.box(-0.62, sy - 0.24, sz + 0.62, 0.62, sy - 0.08, sz + 1.1, c.interior); tub.box(-0.62, sy - 0.1, sz + 1.08, 0.62, sy + 0.42, sz + 1.2, c.interior); }
    tub.box(-0.08, c.sill + 0.05, sz - 0.44, 0.08, sy - 0.02, sz + 0.2, 0x32363b);
  }
  return { paint, head, tail, trim };
}

/** One wheel lying across X with its outer face toward +X. */
export function buildWheel(r: number, wide: number, rims: CarPlan['rims'], brake = 0xc23b2e): Kits {
  const k = newKits(), w = wide / 2, m = k.solid, ring = (x: number, rad: number, n = 28): P3[] => steps(0, Math.PI * 2, n).map((a) => [x, rad * Math.cos(a), rad * Math.sin(a)]);
  m.sheet([ring(w - 0.03, r * 0.7), ring(w, r * 0.8), ring(w - 0.02, r * 0.97), ring(w * 0.6, r), ring(-w * 0.6, r), ring(-w + 0.02, r * 0.97), ring(-w, r * 0.7)], TYRE, true);
  m.sheet([ring(w - 0.03, r * 0.7), ring(w - 0.02, r * 0.66), ring(-w * 0.2, r * 0.6)], METAL, true);
  m.rod([-w * 0.2, 0, 0], [-w * 0.1, 0, 0], r * 0.62, 0x4a4f54, 20);
  m.rod([-w * 0.1, 0, 0], [0.01, 0, 0], r * 0.46, 0x8d9498, 20);
  m.box(-0.01, r * 0.18, r * 0.2, 0.035, r * 0.42, r * 0.46, brake);
  const spoke = (a: number, half0: number, half1: number, color = METAL) => {
    const c = Math.cos(a), s = Math.sin(a), at = (x: number, u: number, v: number): P3 => [x, u * c - v * s, u * s + v * c], r0 = r * 0.1, r1 = r * 0.67;
    m.hexa([at(w - 0.05, r0, half0), at(w - 0.05, r0, -half0), at(w - 0.07, r1, -half1), at(w - 0.07, r1, half1)].reverse(), [at(w - 0.02, r0, half0), at(w - 0.02, r0, -half0), at(w - 0.035, r1, -half1), at(w - 0.035, r1, half1)].reverse(), color);
  };
  if (rims === 'five') for (let i = 0; i < 5; i++) spoke((i / 5) * Math.PI * 2, r * 0.13, r * 0.1);
  if (rims === 'mesh') for (let i = 0; i < 10; i++) spoke((i / 10) * Math.PI * 2, r * 0.05, r * 0.045);
  if (rims === 'disc') { m.rod([w - 0.05, 0, 0], [w - 0.02, 0, 0], r * 0.62, 0xb9c0c3, 24); for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; m.rod([w - 0.021, r * 0.42 * Math.cos(a), r * 0.42 * Math.sin(a)], [w - 0.016, r * 0.42 * Math.cos(a), r * 0.42 * Math.sin(a)], r * 0.09, 0x33383c, 10); } }
  if (rims === 'steel') { m.rod([w - 0.07, 0, 0], [w - 0.04, 0, 0], r * 0.6, 0x7e868a, 22); for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; m.rod([w - 0.041, r * 0.45 * Math.cos(a), r * 0.45 * Math.sin(a)], [w - 0.035, r * 0.45 * Math.cos(a), r * 0.45 * Math.sin(a)], r * 0.06, 0x24282b, 8); } m.rod([w - 0.04, 0, 0], [w - 0.012, 0, 0], r * 0.28, METAL, 16, r * 0.2); }
  m.rod([w - 0.05, 0, 0], [w - 0.008, 0, 0], r * 0.12, 0x6b7277, 12);
  return k;
}
