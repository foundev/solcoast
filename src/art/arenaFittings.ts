import { ARENA_SIDE_DOOR, COLUMNS, FLIGHTS, LOCKER_ROWS, LOW_AISLES, PASSAGES, STANDS, TURNSTILES, TURNSTILE_Z, wellAbove, STOREY } from '../world/arenaInside';
import { raiseBowl } from './arenaBowl';
import { neonText } from './lettering';
import { type Kits, type P3, seeded } from './meshKit';
import { INK, STEEL, WHITE, bottle, mix, pad, pose, screen, within } from './props/core';
import { type SetStage, board, hanging } from './roomSets';

const TEAL = 0x1f9fb0, DEEP = 0x17607a, CORAL = 0xff6f5e, SUN = 0xffc145, NIGHT = 0x17323d, CREAM = 0xfff2cf;

/** Straight stairs with solid sides, a rail on each and one down the middle of the wide ones. */
function flight(k: Kits, f: (typeof FLIGHTS)[number]): void {
  const s = k.solid, y0 = f.floor * STOREY, n = 28, run = f.high - f.low, dir = Math.sign(run), rise = STOREY / n, w = f.maxX - f.minX;
  for (let i = 0; i < n; i++) { const a = f.low + (run * i) / n, b = f.low + (run * (i + 1)) / n, y = y0 + (i + 1) * rise; s.box(f.minX, y0 + (i > 6 ? (i - 5) * rise : 0), Math.min(a, b), f.maxX, y, Math.max(a, b), 0xe9e2d2, 0xf3ecdc); s.box(f.minX, y - 0.015, Math.min(a, a + dir * 0.05), f.maxX, y + 0.006, Math.max(a, a + dir * 0.05), SUN); }
  for (const x of w > 5 ? [f.minX - 0.06, (f.minX + f.maxX) / 2, f.maxX + 0.06] : [f.minX - 0.06, f.maxX + 0.06]) {
    const mid = x > f.minX && x < f.maxX;
    if (!mid) s.hexa([[x - 0.06, y0, Math.min(f.low, f.high)], [x - 0.06, y0, Math.max(f.low, f.high)], [x + 0.06, y0, Math.max(f.low, f.high)], [x + 0.06, y0, Math.min(f.low, f.high)]], [[x - 0.06, y0 + (dir < 0 ? STOREY : 0.2), Math.min(f.low, f.high)], [x - 0.06, y0 + (dir < 0 ? 0.2 : STOREY), Math.max(f.low, f.high)], [x + 0.06, y0 + (dir < 0 ? 0.2 : STOREY), Math.max(f.low, f.high)], [x + 0.06, y0 + (dir < 0 ? STOREY : 0.2), Math.min(f.low, f.high)]], TEAL);
    s.rod([x, y0 + 0.95, f.low], [x, y0 + STOREY + 0.95, f.high], 0.035, 0xe9eef0, 8); for (let i = 0; i <= 6; i++) { const t = i / 6, z = f.low + run * t, y = y0 + STOREY * t; s.rod([x, y, z], [x, y + 0.95, z], 0.022, STEEL, 6); }
  }
  // Rails round the hole on the storey above, open where the steps arrive.
  const u = wellAbove(f), top = y0 + STOREY, far = dir > 0 ? u.minZ : u.maxZ, line = (x0: number, z0: number, x1: number, z1: number) => { s.rod([x0, top + 1.05, z0], [x1, top + 1.05, z1], 0.035, 0xe9eef0, 8); const m = Math.max(1, Math.round(Math.hypot(x1 - x0, z1 - z0) / 1.6)); for (let i = 0; i <= m; i++) { const x = x0 + ((x1 - x0) * i) / m, z = z0 + ((z1 - z0) * i) / m; s.rod([x, top, z], [x, top + 1.05, z], 0.024, STEEL, 6); } k.clear.quad([x0, top + 0.1, z0], [x1, top + 0.1, z1], [x1, top + 0.96, z1], [x0, top + 0.96, z0], 0xd8f2f4); };
  line(f.minX - 0.06, u.minZ, f.minX - 0.06, u.maxZ); line(f.maxX + 0.06, u.minZ, f.maxX + 0.06, u.maxZ); line(f.minX, far - dir * 0.06, f.maxX, far - dir * 0.06);
  // Edge of the floor that was cut away.
  s.box(f.minX - 0.1, top - 0.72, u.minZ, f.minX, top, u.maxZ, WHITE); s.box(f.maxX, top - 0.72, u.minZ, f.maxX + 0.1, top, u.maxZ, WHITE); s.box(f.minX, top - 0.72, Math.min(far, far - dir * 0.1), f.maxX, top, Math.max(far, far - dir * 0.1), WHITE);
}

function gates(k: Kits): void {
  const s = k.solid, z = TURNSTILE_Z;
  for (const x of TURNSTILES) { pad(s, x - 0.2, 0, z - 0.68, x + 0.2, 1.0, z + 0.68, 0xd9e1e4, 0.06); s.box(x - 0.16, 1, z - 0.62, x + 0.16, 1.03, z + 0.62, NIGHT); k.glow.box(x - 0.07, 1.03, z + 0.36, x + 0.07, 1.045, z + 0.56, 0x46f7b4); s.box(x - 0.205, 0.3, z - 0.6, x + 0.205, 0.38, z + 0.6, CORAL); }
  for (const x of TURNSTILES.slice(0, -1)) for (const [dx, dy] of [[0.62, 0], [0.42, 0.24], [0.42, -0.24]]) s.rod([x + 0.2, 0.82, z], [x + 0.2 + dx * 0.8, 0.82 + dy, z], 0.022, STEEL, 6);
  for (const [a, b] of [[-28.9, -10], [10, 28.9]]) { s.rod([a, 1.05, z], [b, 1.05, z], 0.035, 0xe9eef0, 8); for (let x = a; x <= b + 0.01; x += (b - a) / 12) s.rod([x, 0, z], [x, 1.05, z], 0.026, STEEL, 6); k.clear.quad([a, 0.1, z], [b, 0.1, z], [b, 0.98, z], [a, 0.98, z], 0xd8f2f4); }
  hanging(k, 0, 4.4, z, 9, 0.95, 'WELCOME TO THE ARENA', 'TICKETS READY   BAGS OPEN', DEEP, CREAM, WHITE);
  hanging(k, 21, 4.4, 57.6, 5.2, 0.85, 'CONCOURSE', 'STANDS 101 TO 114   UPPER DECK', CORAL, WHITE, WHITE); hanging(k, -21, 4.4, 57.6, 5.2, 0.85, 'CONCOURSE', 'STANDS 101 TO 114   UPPER DECK', CORAL, WHITE, WHITE);
  hanging(k, 0, 4.4, 45.6, 6, 0.85, 'BREAKERS SINCE 1974', 'TO THE FLOOR FROM ANY AISLE', TEAL, WHITE, WHITE);
}

function boxOffice(k: Kits): void {
  const s = k.solid, x = -25; pad(s, x - 0.4, 0, 58.3, x + 0.4, 1.02, 63.9, DEEP, 0.04); s.box(x - 0.45, 1.02, 58.3, x + 0.45, 1.1, 63.9, 0xf4ead6); s.box(x - 0.05, 2.55, 58.3, x + 0.3, 3.5, 63.9, DEEP); neonText(k.glow, (u, y, o) => [x + 0.31 + o, y, 61.1 - u], 'BOX OFFICE', 0, 2.78, 0.5, 0.02, SUN);
  for (let i = 0; i <= 4; i++) { const z = 58.35 + i * 1.375; s.box(x - 0.03, 1.1, z - 0.04, x + 0.03, 2.55, z + 0.04, STEEL); if (i < 4) { k.clear.quad([x, 1.35, z + 1.34], [x, 1.35, z + 0.04], [x, 2.55, z + 0.04], [x, 2.55, z + 1.34], 0xd8f2f4); neonText(k.glow, (u, y, o) => [x + 0.31 + o, y, z + 0.69 - u], `${i + 1}`, 0, 2.6, 0.13, 0.01, CREAM); within(k, pose(x - 0.18, 1.32, z + 0.5, -Math.PI / 2), () => screen(k, 0, 0, 0, 0.36, 0.26, TEAL)); } }
  board(k, -28.93, 2.3, 61, Math.PI / 2, 3.6, 1.5, 'TONIGHT', 'DOORS 18:00   SHOW 19:30', NIGHT, SUN, TEAL);
}

function lockers(k: Kits): void {
  for (const r of LOCKER_ROWS) {
    const n = Math.floor((r.maxX - r.minX) / 1.05), wide = (r.maxX - r.minX) / n, s = k.solid, wood = r.home ? 0xb98452 : 0x9b9c98, back = r.z - r.face * 0.4, front = r.z + r.face * 0.4, rnd = seeded(`lockers${r.minX}${r.z}`), zed = (a: number, b: number) => [Math.min(a, b), Math.max(a, b)] as const, names = r.home ? ['CARTER', 'MONROE', 'OKAFOR', 'SILVA', 'REYES', 'BANKS', 'TATE', 'COLE', 'DUNN', 'IVEY', 'ROSS', 'FOX', 'HALE', 'LOPEZ', 'VOSS', 'WEBB', 'YATES'] : [];
    const [b0, b1] = zed(back, back + r.face * 0.03), [z0, z1] = zed(back, front); s.box(r.minX, 0, b0, r.maxX, 2.25, b1, mix(wood, 0, 0.35)); s.box(r.minX, 2.2, z0, r.maxX, 2.3, z1, wood); s.box(r.minX, 0, z0, r.maxX, 0.1, z1, wood);
    for (let i = 0; i <= n; i++) s.box(r.minX + i * wide - 0.025, 0.1, z0, r.minX + i * wide + 0.025, 2.2, z1, wood);
    for (let i = 0; i < n; i++) {
      const x = r.minX + (i + 0.5) * wide; s.box(x - wide / 2, 0.42, z0, x + wide / 2, 0.5, z1, wood); s.box(x - wide / 2, 1.82, z0, x + wide / 2, 1.86, z1, wood); s.rod([x - wide / 2, 1.72, r.z], [x + wide / 2, 1.72, r.z], 0.014, STEEL, 6);
      // A shirt on its hanger, boots, and a towel or a bag.
      if (rnd() < 0.85) { const c = r.home ? TEAL : 0xc23b3b, u = x + (rnd() - 0.5) * 0.2; s.hexa([[u - 0.2, 0.95, r.z - 0.05], [u - 0.2, 0.95, r.z + 0.05], [u + 0.2, 0.95, r.z + 0.05], [u + 0.2, 0.95, r.z - 0.05]], [[u - 0.23, 1.64, r.z - 0.05], [u - 0.23, 1.64, r.z + 0.05], [u + 0.23, 1.64, r.z + 0.05], [u + 0.23, 1.64, r.z - 0.05]], c); neonText(s, (a, y, o) => [u + a * r.face, y, r.z + r.face * (0.055 + o)], `${Math.floor(rnd() * 45) + 1}`, 0, 1.16, 0.26, 0.005, WHITE); }
      for (const e of [-0.1, 0.08]) pad(s, x + e - 0.05, 0.1, r.z - 0.02, x + e + 0.05, 0.2, r.z + 0.26, rnd() < 0.5 ? WHITE : CORAL, 0.03); if (rnd() < 0.6) pad(s, x - 0.3, 0.5, r.z - 0.18, x + 0.24, 0.72, r.z + 0.16, [DEEP, 0x2b3036, SUN, WHITE][Math.floor(rnd() * 4)], 0.07);
      if (r.home) { k.glow.box(x - 0.36, 2.17, Math.min(front, front - r.face * 0.06), x + 0.36, 2.2, Math.max(front, front - r.face * 0.06), 0xffe9b8); const [f0, f1] = zed(front, front + r.face * 0.02); s.box(x - 0.42, 1.9, f0, x + 0.42, 2.12, f1, NIGHT); neonText(s, (a, y, o) => [x + a * r.face, y, front + r.face * (0.024 + o)], names[(i + (r.face > 0 ? 7 : 0)) % names.length], 0, 1.95, 0.12, 0.004, WHITE); }
    }
  }
  // The badge woven into the home carpet, and the words over the door.
  const s = k.solid, y = 0.016; for (const [r, c, z] of [[1.9, WHITE, -53.2], [1.8, TEAL, -53.2], [1.2, WHITE, -53.1], [0.85, CORAL, -52.9]] as const) { const n = 28, h = 0.0015 * (2 - r); for (let i = 0; i < n; i++) { const a = (i / n) * 6.2832, b = ((i + 1) / n) * 6.2832; s.quad([23, y + h, z], [23 + Math.sin(a) * r, y + h, z + Math.cos(a) * r], [23 + Math.sin(b) * r, y + h, z + Math.cos(b) * r], [23, y + h, z], c); } }
  board(k, 17.6, 3, -49.08, Math.PI, 5.6, 0.72, 'EVERY POSSESSION', '', DEEP, CREAM, WHITE); board(k, 31.9, 2.4, -52, -Math.PI / 2, 2.4, 1.3, 'BREAKERS', 'TEAM ONLY', TEAL, WHITE, WHITE); board(k, -17.6, 2.9, -49.08, Math.PI, 4.4, 0.62, 'VISITORS', '', 0x5a5f63, WHITE, STEEL);
}

function showers(k: Kits): void {
  const s = k.solid;
  for (const e of [-1, 1]) {
    for (const z of [-53, -56.8]) { pad(s, e > 0 ? 38 : -44, 0, z - 0.1, e > 0 ? 44 : -38, 2.2, z + 0.1, e > 0 ? 0xbfe3e0 : 0xddd6c6, 0.02); s.box(e > 0 ? 38 : -44, 2.2, z - 0.13, e > 0 ? 44 : -38, 2.26, z + 0.13, WHITE); }
    for (const [z, d] of [[-53.12, -1], [-56.68, 1], [-56.92, -1]]) for (const x of [39, 40.4, 41.8, 43.2]) { s.rod([x * e, 1.1, z], [x * e, 2.12, z], 0.014, STEEL, 6); s.rod([x * e, 2.12, z], [x * e, 2.08, z + d * 0.26], 0.014, STEEL, 6); s.round(x * e, 2.03, z + d * 0.28, 0.07, 0.05, 0.04, STEEL, 10); s.box(x * e - 0.05, 1.08, Math.min(z, z + d * 0.05), x * e + 0.05, 1.18, Math.max(z, z + d * 0.05), STEEL); s.box(x * e - 0.12, 0.004, z + d * 0.5 - 0.05, x * e + 0.12, 0.012, z + d * 0.5 + 0.05, STEEL); }
    for (const z of [-50.2, -51]) s.rod([43.9 * e, 1.75, z], [43.75 * e, 1.75, z], 0.02, STEEL, 6);
  }
  // Ice bath.
  pad(s, 33, 0, -61.4, 35.6, 0.95, -59.4, 0xdfe6e6, 0.12); s.box(33.2, 0.8, -61.2, 35.4, 0.955, -59.6, 0x6fc7dd); const r = seeded('ice'); for (let i = 0; i < 40; i++) { const x = 33.3 + r() * 2, z = -61.1 + r() * 1.4; s.turned(x, 0.93, z, 0.12, 0.07, 0.1, r() * 3, 0xeafaff); } board(k, 34.3, 1.9, -61.9, 0, 2.2, 0.55, 'ICE BATH', 'TEN MINUTES', TEAL, WHITE, WHITE);
}

function stands(k: Kits, floor: number): void {
  const s = k.solid, Y = floor * STOREY;
  STANDS.filter((c) => c.floor === floor).forEach((c, i) => within(k, pose(c.x, Y, c.z, c.face > 0 ? Math.PI / 2 : -Math.PI / 2), () => {
    // Drawn looking along +Z: counter in front, kitchen behind.
    const hue = [CORAL, TEAL, SUN, 0x7a5bd0][(i + floor) % 4], r = seeded(c.name + c.x); pad(s, -3.2, 0, 0.85, 3.2, 1.02, 1.5, hue, 0.05); s.box(-3.25, 1.02, 0.76, 3.25, 1.1, 1.56, 0xf4ead6); for (let u = -3; u < 3; u += 0.5) s.box(u + 0.06, 0.12, 1.5, u + 0.44, 0.9, 1.515, mix(hue, WHITE, 0.25));
    for (const u of [-3.2, 3.05]) s.box(u, 0, -1.5, u + 0.15, 3.1, 1.5, 0xf4ead6); s.box(-3.2, 2.5, 1.2, 3.2, 3.4, 1.55, hue); neonText(k.glow, (u, y, o) => [u, y, 1.56 + o], c.name, 0, 2.82, Math.min(0.42, 5.6 / (c.name.length * 0.8)), 0.02, hue === SUN ? 0x7a2f1f : CREAM); neonText(s, (u, y, o) => [u, y, 1.56 + o], c.small, 0, 2.58, 0.13, 0.01, hue === SUN ? 0x5a2a1a : WHITE);
    k.glow.box(-3, 2.44, 0.4, 3, 2.48, 0.6, 0xfff0cc); s.box(-3.1, 0, -1.55, 3.1, 0.92, -0.95, 0xc3ccd0, 0xdfe6e6); s.box(-3.1, 1.9, -1.55, 3.1, 3.1, -1.4, NIGHT); for (const u of [-2, 0, 2]) { screen(k, u, 2.45, -1.36, 1.7, 0.85, hue, 5); }
    for (const u of [-2.4, -1.5]) { s.box(u - 0.35, 0.92, -1.45, u + 0.35, 1.3, -1.05, STEEL); k.glow.box(u - 0.28, 1, -1.05, u + 0.28, 1.2, -1.04, 0xffa04a); } for (let j = 0; j < 9; j++) bottle(s, 0.2 + j * 0.3, 0.92, -1.2, 0.26, [CORAL, SUN, 0x2f8f6b, TEAL][j % 4]);
    pad(s, 1.9, 1.1, 0.95, 2.4, 1.42, 1.25, INK, 0.03); for (let j = 0; j < 5; j++) s.round(-2.6 + j * 0.2, 1.1, 1.3, 0.045, 0.06, 0.16, j % 2 ? CORAL : WHITE, 10); s.box(-1.2, 1.1, 1, 0.4, 1.45, 1.35, 0xc3ccd0); k.clear.box(-1.2, 1.12, 1.35, 0.4, 1.5, 1.37, 0xd8f2f4); for (let j = 0; j < 7; j++) s.rod([-1.1 + j * 0.22, 1.47, 1.05], [-1.1 + j * 0.22, 1.47, 1.3], 0.035, r() < 0.5 ? 0xc9803c : 0xb5552b, 7);
  }));
}

function dock(k: Kits): void {
  const s = k.solid;
  // Three roll-up doors to the truck yard, and the stage door beside them.
  [-9.6, -4, 1.6].forEach((x, i) => { s.box(x - 2.2, 0, -64, x + 2.2, 3.9, -63.86, 0xd9dcd6); for (let y = 0.15; y < 3.8; y += 0.3) s.box(x - 2.1, y, -63.86, x + 2.1, y + 0.05, -63.83, 0xb3b8b4); for (const e of [-2.35, 2.2]) s.box(x + e, 0, -64, x + e + 0.15, 4.05, -63.8, SUN); s.box(x - 2.35, 3.9, -64, x + 2.35, 4.1, -63.75, INK); board(k, x, 2.6, -63.8, 0, 0.9, 0.8, `${i + 1}`, '', NIGHT, SUN, WHITE); for (const e of [-1.6, 1.6]) pad(s, x + e - 0.15, 0.1, -63.82, x + e + 0.15, 0.7, -63.7, INK, 0.04); });
  { const x = ARENA_SIDE_DOOR.x; s.box(x - 1.2, 0, -64, x + 1.2, 2.7, -63.85, WHITE); for (const e of [-0.55, 0.55]) { pad(s, x + e - 0.5, 0.02, -63.86, x + e + 0.5, 2.5, -63.8, TEAL, 0.02); s.box(x + e - 0.4, 1, -63.8, x + e + 0.4, 1.07, -63.74, STEEL); } k.glow.box(x - 0.6, 2.8, -63.86, x + 0.6, 3.1, -63.8, 0x0c3a2a); neonText(k.glow, (u, y, o) => [x + u, y, -63.79 + o], 'EXIT', 0, 2.86, 0.18, 0.01, 0x46f7b4); board(k, x, 3.55, -63.88, 0, 2.6, 0.6, 'STAGE DOOR', '', NIGHT, CREAM, SUN); }
  for (let x = -13; x < 13; x += 1) s.quad([x, 0.006, -61.6], [x + 0.5, 0.006, -61.6], [x + 0.7, 0.006, -61.9], [x + 0.2, 0.006, -61.9], SUN);
  // Road cases, each with metal edges and its band's name.
  const r = seeded('cases'), box = (x: number, y: number, z: number, w: number, h: number, d: number, name: string) => { const c = [0x20252c, 0x2b3a55, 0x7a2f35, 0x1b4a58][Math.floor(r() * 4)]; pad(s, x - w / 2, y + 0.1, z - d / 2, x + w / 2, y + h, z + d / 2, c, 0.03); for (const e of [-1, 1]) for (const f of [-1, 1]) s.box(x + e * w / 2 - 0.03, y + 0.1, z + f * d / 2 - 0.03, x + e * w / 2 + 0.03, y + h + 0.005, z + f * d / 2 + 0.03, STEEL); for (const e of [-1, 1]) for (const f of [-1, 1]) s.rod([x + e * (w / 2 - 0.12) - 0.02, y + 0.05, z + f * (d / 2 - 0.12)], [x + e * (w / 2 - 0.12) + 0.02, y + 0.05, z + f * (d / 2 - 0.12)], 0.05, INK, 8); neonText(s, (u, v, o) => [x + w / 2 + 0.008 + o, v, z - u], name, 0, y + h * 0.45, 0.16, 0.004, WHITE); };
  box(-12.4, 0, -52.6, 1.8, 0.95, 1, 'THE TIDE'); box(-12.4, 0, -51.4, 1.8, 0.95, 1, 'DRUMS'); box(-12.4, 0.95, -52, 1.6, 0.65, 0.9, 'CABLE'); box(-10.4, 0, -52.6, 1.6, 1.2, 1, 'LIGHTS'); box(-10.4, 0, -50.6, 1.6, 0.9, 1.4, 'GTR'); box(-12.4, 0, -50.4, 1.6, 0.8, 1, 'MERCH'); box(-11.8, 0, -57.3, 2.2, 0.9, 2.3, 'STAGE DECK'); box(-11.8, 0.9, -57.3, 2.1, 0.85, 2.2, 'STAGE DECK');
  s.box(9.6, 0, -54, 13.4, 0.14, -51.4, 0xb98452); for (const [x, z, h] of [[10.4, -53.2, 1.1], [11.6, -53.2, 1.35], [12.7, -53.2, 0.9], [10.5, -52.1, 0.8], [11.8, -52.1, 1.1]]) pad(s, x - 0.5, 0.14, z - 0.5, x + 0.5, h, z + 0.5, mix(0xc9a26b, 0, r() * 0.2), 0.03);
}

function signs(ground: Kits, one: Kits, two: Kits): void {
  const Y = STOREY, Z = STOREY * 2;
  // Over each way into the seats, on the concourse side.
  LOW_AISLES.forEach((g, i) => { const e = g.side[1] === '+' ? 1 : -1, x = g.side[0] === 'x'; board(one, x ? e * 29.1 : g.at, Y + 3.1, x ? g.at : e * 43.1, x ? (e > 0 ? Math.PI / 2 : -Math.PI / 2) : e > 0 ? 0 : Math.PI, 1.9, 0.72, `${101 + i}`, 'LOWER STAND', DEEP, CREAM, WHITE); });
  PASSAGES.forEach((g, i) => { const e = g.side[1] === '+' ? 1 : -1, x = g.side[0] === 'x'; board(two, x ? e * 39.1 : g.at, Z + 3.1, x ? g.at : e * 53.1, x ? (e > 0 ? Math.PI / 2 : -Math.PI / 2) : e > 0 ? 0 : Math.PI, 2.1, 0.72, `${201 + i}`, 'UPPER STAND', CORAL, WHITE, WHITE); });
  hanging(one, 0, Y + 4.1, 50, 7, 0.95, 'MAIN CONCOURSE', 'FOOD LEFT AND RIGHT   FLOOR DOWN THE AISLES', DEEP, CREAM, WHITE);
  for (const e of [-1, 1]) { hanging(one, 38 * e, Y + 4.1, 24.6, 5.4, 0.85, 'UPPER DECK', 'STAIRS HERE   STANDS 201 TO 210', CORAL, WHITE, WHITE); hanging(one, 36 * e, Y + 4.1, -14, 5.4, 0.85, 'FOOD AND DRINK', e > 0 ? 'HOT DOGS  CUBANOS  GRILL' : 'COFFEE  PIZZA  SNOW CONES', TEAL, WHITE, WHITE); }
  board(one, 0, Y + 2.4, -56.88, 0, 6.4, 1.3, 'HALL OF FAME', 'FIFTY YEARS OF BREAKERS BASKETBALL', NIGHT, SUN, TEAL);
  for (const [i, t] of ['STAFF ONLY', 'HOME', 'VISITORS', 'GREEN ROOM', 'REFEREES'].entries()) { const [x, z, yaw] = [[-28.9, 48.8, Math.PI / 2], [19.8, -48.9, 0], [-19.8, -48.9, 0], [36.8, -43.1, Math.PI], [-33.9, -34.6, Math.PI / 2]][i]; board(ground, x, i ? 2.95 : 2.2, z, yaw, i ? 1.9 : 1.6, 0.5, t, '', i ? DEEP : 0xb23a48, WHITE, WHITE); }
  for (const [x, t, sub] of [[0, 'DOCK', 'THE FLOOR STRAIGHT AHEAD'], [10, 'PLAYERS', 'QUIET PLEASE']] as const) hanging(ground, x, 3.8, -46, 3, 0.7, t, sub, NIGHT, SUN, WHITE);
  // Columns with a band in the team's colours, and portraits of old heroes between the ways in.
  for (const [i, c] of COLUMNS.entries()) { const s = one.solid; s.round(c.x, Y, c.z, 0.42, 0.42, 0.16, WHITE, 18); s.round(c.x, Y + 0.16, c.z, 0.32, 0.32, 3.9, 0xf6efdf, 18); s.round(c.x, Y + 1.2, c.z, 0.33, 0.33, 0.7, [TEAL, CORAL, SUN][i % 3], 18); s.round(c.x, Y + 3.8, c.z, 0.33, 0.46, 0.3, WHITE, 18); }
  const heroes = [['32', 'RIVERA'], ['7', 'OKAFOR'], ['11', 'SILVA'], ['44', 'BANKS'], ['3', 'IVEY'], ['23', 'LOPEZ']];
  for (const [k, Y1, xs, zs] of [[one, Y, 29.1, [-33, -18, -6, 6, 18, 33]], [two, Z, 39.1, [-42, -30, -9, 9, 30, 42]]] as const) for (const e of [-1, 1]) zs.forEach((z, i) => { const [no, name] = heroes[(i + (e > 0 ? 0 : 3)) % 6], back = [DEEP, CORAL, 0x7a5bd0][i % 3]; within(k, pose(e * xs, Y1 + 1.75, z, e > 0 ? Math.PI / 2 : -Math.PI / 2), () => { pad(k.solid, -0.95, -1.15, -0.02, 0.95, 1.15, 0.04, WHITE, 0.02); k.solid.box(-0.87, -1.07, 0.03, 0.87, 1.07, 0.05, back); const q = (u: number, y: number, o: number): P3 => [u, y, 0.056 + o]; neonText(k.solid, q, no, 0, -0.1, 0.95, 0.008, WHITE); neonText(k.solid, q, name, 0, -0.55, 0.24, 0.006, SUN); neonText(k.solid, q, 'BREAKERS LEGEND', 0, -0.88, 0.11, 0.004, WHITE); }); });
  // Coloured lines on the floor of the service hall lead the crews about.
  for (const [z, c] of [[-45.7, TEAL], [-45.9, SUN], [-46.1, CORAL]] as const) ground.solid.quad([-45, 0.006, z + 0.05], [45, 0.006, z + 0.05], [45, 0.006, z - 0.05], [-45, 0.006, z - 0.05], c); for (const [x, c] of [[-31.4, TEAL], [-31.6, SUN]] as const) ground.solid.quad([x - 0.05, 0.006, 42.6], [x + 0.05, 0.006, 42.6], [x + 0.05, 0.006, -42.6], [x - 0.05, 0.006, -42.6], c);
}

export const arena = (stage: SetStage): ((elapsed: number) => void) => {
  const a = stage.at(0), b = stage.at(1), c = stage.at(2);
  for (const f of FLIGHTS) flight(f.floor ? b : a, f);
  gates(a); boxOffice(a); lockers(a); showers(a); dock(a); stands(b, 1); stands(c, 2); signs(a, b, c);
  // Pipes along the ceilings behind the scenes.
  const s = a.solid, P = (p: P3, q: P3, r: number, color: number) => s.rod(p, q, r, color, 8); for (const [z, r, c1] of [[-43.5, 0.16, 0xc3ccd0], [-44, 0.09, CORAL], [-48.4, 0.12, TEAL]] as const) P([-45.8, 3.45, z], [45.8, 3.45, z], r, c1); for (const [x, r, c1] of [[-29.4, 0.12, 0xc3ccd0], [-33.6, 0.09, SUN]] as const) P([x, 3.1, -42.8], [x, 3.1, 42.8], r, c1);
  return raiseBowl(stage);
};
