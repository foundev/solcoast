import { RESPRAY_DOOR_HEIGHT as DOOR_H, RESPRAY_DOOR_WIDTH as DOOR_W, RESPRAY_GARAGE_DEPTH as D, RESPRAY_GARAGE_WALL_HEIGHT as H, RESPRAY_GARAGE_WALL_THICK as T, RESPRAY_GARAGE_WIDTH as W } from '../world/cityData';
import { neonText } from './lettering';
import { type Kits, type P3, seeded } from './meshKit';
import { CHROME, DARK, INK, STEEL, WHITE, mix, pad, pose, within } from './props/core';
import { drawProp } from './props';

/** Every garage has its own paint: wall, second colour, trim, letters. */
const COATS: readonly (readonly [wall: number, second: number, trim: number, letters: number])[] = [
  [0x3fa7a0, 0xffc83d, 0xfff3dc, 0xfff3dc], [0x36597c, 0xff7a4d, 0xf2efe6, 0xffd23f], [0xf0ede4, 0x2f6fd6, 0x22303c, 0x22303c], [0xff8f7a, 0x35b8b0, 0xfff7e8, 0xfff7e8], [0xf7d36b, 0xe2553a, 0xffffff, 0xb23a2a],
  [0x8a6fc2, 0xffb0c8, 0xfbf5ff, 0xffe36b], [0x2f8f6b, 0xf6e27a, 0xf4f1e2, 0xfdf6cf], [0x6fb7d9, 0xffffff, 0x1f4f6b, 0x1f4f6b], [0xc9583f, 0xe9e2d2, 0x3a3f45, 0xfff0cf],
];
const SPLATS = [0xff4f7a, 0x2fc6d6, 0xffd23f, 0x7ad05a, 0x8a5cf0];
const pale = (hex: number): boolean => (hex >> 16) * 0.3 + ((hex >> 8) & 255) * 0.59 + (hex & 255) * 0.11 > 150;
const coat = (i: number) => COATS[i % COATS.length];

/** A blob of thrown paint on a wall. */
function splat(k: Kits, at: (u: number, v: number, o: number) => P3, u: number, v: number, r: number, color: number, seed: string, layer: number): void {
  const rnd = seeded(seed), n = 22, rim = Array.from({ length: n }, (_, i) => { const a = (i / n) * 6.2832, q = r * (0.62 + rnd() * 0.55 * (i % 2 ? 1 : 0.35)); return [u + Math.cos(a) * q, v + Math.sin(a) * q] as const; }), o = 0.012 + layer * 0.012;
  for (let i = 0; i < n; i++) { const a = rim[i], b = rim[(i + 1) % n]; k.solid.poly([at(u, v, o), at(a[0], a[1], o), at(b[0], b[1], o)], color); }
  for (let i = 0; i < 5; i++) { const a = rnd() * 6.2832, q = r * (1.15 + rnd() * 0.7), s = r * (0.06 + rnd() * 0.1), x = u + Math.cos(a) * q, y = v + Math.sin(a) * q; k.solid.poly(Array.from({ length: 8 }, (_, j) => at(x + Math.cos(j * 0.785) * s, y + Math.sin(j * 0.785) * s, o)), color); }
  for (let i = 0; i < 3; i++) { const x = u + (rnd() - 0.5) * r * 1.1, l = r * (0.5 + rnd() * 0.8), w = r * 0.05; k.solid.poly([at(x - w, v, o), at(x - w * 0.6, v - r * 0.5 - l, o), at(x + w * 0.6, v - r * 0.5 - l, o), at(x + w, v, o)], color); }
}

/** Drive-in paint shop. The way in faces -Z, floor at y = 0. */
export function drawResprayGarage(k: Kits, index: number, name: string): void {
  const s = k.solid, [wall, second, trim, letters] = coat(index), front = -D / 2, back = D / 2, half = W / 2, in0 = mix(wall, 0xffffff, 0.45);
  s.box(-half - 0.4, 0, front - 0.4, half + 0.4, 0.12, back + 0.4, 0xb9bfc0); s.box(-half + 0.6, 0, front - 9, half - 0.6, 0.08, front - 0.4, 0xa9b0b3);
  for (let i = 0; i < 3; i++) for (const e of [-1, 1]) s.box(e * (DOOR_W / 2 - 0.3) - 0.09, 0.08, front - 8.4 + i * 2.8, e * (DOOR_W / 2 - 0.3) + 0.09, 0.086, front - 6.6 + i * 2.8, second);
  // Walls: colour outside, pale inside, with a wide band of the second colour.
  const side = (x0: number, z0: number, x1: number, z1: number) => { s.box(x0, 0, z0, x1, H, z1, wall); };
  side(-half, front, -half + T, back); side(half - T, front, half, back); side(-half, back - T, half, back); const jamb = (W - DOOR_W) / 2;
  side(-half, front - T / 2, -half + jamb, front + T / 2); side(half - jamb, front - T / 2, half, front + T / 2); s.box(-half, DOOR_H + 0.1, front - T / 2, half, H, front + T / 2 + 0.1, wall);
  for (const e of [-1, 1]) { const x = e * (half - T - 0.012); s.box(Math.min(x, x + e * 0.02), 0.12, front + T / 2 + 0.02, Math.max(x, x + e * 0.02), H, back - T, in0); s.box(e * half - 0.02, 0.9, front - 0.02, e * half + 0.02, 1.5, back + 0.02, second); }
  s.box(-half + T, 0.12, back - T - 0.02, half - T, H, back - T + 0.01, in0); s.box(-half - 0.02, 0.9, back - 0.02, half + 0.02, 1.5, back + 0.02, second);
  // Parapet that steps up over the door, like a painted sign wall.
  s.box(-half - 0.3, H, front - 0.5, half + 0.3, H + 0.24, back + 0.3, trim); s.box(-half - 0.1, H + 0.24, front - 0.3, half + 0.1, H + 0.7, front - 0.05, wall); s.box(-4.6, H + 0.24, front - 0.36, 4.6, H + 2.05, front - 0.02, second); s.box(-4.75, H + 2.0, front - 0.4, 4.75, H + 2.18, front + 0.02, trim);
  const face = (u: number, v: number, o: number): P3 => [-u, v, front - 0.37 - o]; SPLATS.slice(0, 4).forEach((_, i) => splat(k, face, [-3.7, 3.75, -2.2, 2.4][i], H + [1.5, 1.35, 0.72, 0.7][i], [0.42, 0.38, 0.24, 0.26][i], SPLATS[(i + index) % 5], `${name}${i}`, i % 2));
  neonText(k.glow, face, 'RESPRAY', 0, H + 0.78, 0.92, 0.06, pale(second) ? 0x3a2430 : 0xfff3cf); neonText(s, (u, v, o) => [-u, v, front - T / 2 - 0.01 - o], name, 0, DOOR_H + 0.32, 0.4, 0.04, letters);
  // Paint thrown at the side walls, tins and rollers on the roof edge.
  for (const e of [-1, 1]) for (let i = 0; i < 3; i++) splat(k, (u, v, o) => [e * (half + 0.02 + o), v, -u * e], -3.4 + i * 3.4, 2.6 + (i % 2) * 0.6, 0.75 + (i % 2) * 0.35, SPLATS[(i * 2 + index + (e > 0 ? 1 : 0)) % 5], `${name}s${e}${i}`, i % 2);
  for (const [x, c, r] of [[-6.1, SPLATS[index % 5], 0.42], [6.1, SPLATS[(index + 2) % 5], 0.42]] as const) { s.round(x, H + 0.24, front + 0.4, r, r, 0.95, CHROME, 20); s.round(x, H + 0.5, front + 0.4, r + 0.012, r + 0.012, 0.5, c, 20); s.round(x, H + 1.19, front + 0.4, r + 0.03, r + 0.03, 0.06, c, 20); s.rod([x - r, H + 1.1, front + 0.4], [x, H + 1.6, front + 0.4], 0.025, STEEL, 6); s.rod([x, H + 1.6, front + 0.4], [x + r, H + 1.1, front + 0.4], 0.025, STEEL, 6); }
  s.box(-half + T, H - 0.03, front + T / 2, half - T, H - 0.01, back - T, mix(in0, 0xffffff, 0.4));
  // Vents, ceiling lights, a wet floor of old overspray.
  for (const x of [-3, 3]) { s.box(x - 0.7, H + 0.24, 1.6, x + 0.7, H + 0.95, 3, STEEL); s.round(x, H + 0.95, 2.3, 0.5, 0.5, 0.1, DARK, 18); }
  for (const z of [-2.6, 2.4]) { s.box(-2.7, H - 0.12, z - 0.22, 2.7, H - 0.02, z + 0.22, STEEL); k.glow.box(-2.6, H - 0.15, z - 0.17, 2.6, H - 0.12, z + 0.17, 0xfff4d8); }
  const rnd = seeded(name); for (let i = 0; i < 26; i++) { const x = (rnd() - 0.5) * 9, z = (rnd() - 0.4) * 8, r = 0.08 + rnd() * 0.3, c = mix(SPLATS[Math.floor(rnd() * 5)], 0xb9bfc0, 0.25); s.poly(Array.from({ length: 9 }, (_, j) => [x + Math.cos(j * 0.698) * r, 0.124 + i * 0.0004, z - Math.sin(j * 0.698) * r] as const), c); }
}

/** The gear inside, only worth drawing up close. */
export function drawResprayGear(k: Kits, index: number): void {
  drawProp(k, 'garage_car_lift', -3.4, 0.12, 1.6, 0, 0.95); drawProp(k, 'garage_toolbox', -6, 0.12, 4.2, Math.PI / 2, 0.95); drawProp(k, 'garage_tire_rack', 5.2, 0.12, 4.8, Math.PI, 0.95);
  for (let r = 0; r < 3; r++) { k.solid.box(6.1, 0.7 + r * 0.62, -2.6, 6.55, 0.74 + r * 0.62, 1.8, STEEL); for (let i = 0; i < 8; i++) { const c = SPLATS[(i * 2 + r + index) % 5]; k.solid.round(6.32, 0.74 + r * 0.62, -2.3 + i * 0.54, 0.16, 0.16, 0.34, i % 3 ? c : WHITE, 14); k.solid.round(6.32, 1.08 + r * 0.62, -2.3 + i * 0.54, 0.17, 0.17, 0.03, CHROME, 14); } } for (const z of [-2.55, 1.75]) k.solid.box(6.12, 0.12, z - 0.03, 6.18, 2.4, z + 0.03, DARK);
}

/** The roll-up door: bottom edge at y = 0, centred on x, seen from -Z. */
export function drawResprayDoor(k: Kits, index: number): void {
  const s = k.solid, [, second, trim] = coat(index), n = 6, h = DOOR_H / n, w = DOOR_W / 2;
  for (let i = 0; i < n; i++) { pad(s, -w, i * h + 0.015, -0.06, w, (i + 1) * h - 0.015, 0.06, i % 2 ? mix(second, 0xffffff, 0.16) : second, 0.02); if (i === 3) for (const x of [-3.3, -1.1, 1.1, 3.3]) for (const e of [-1, 1]) k.glass.box(x - 0.6, i * h + 0.1, e * 0.066 - 0.006, x + 0.6, (i + 1) * h - 0.1, e * 0.066 + 0.006, 0x4a6b7a); }
  s.box(-w, 0, -0.07, w, 0.14, 0.07, INK); s.box(-0.35, 0.55, -0.11, 0.35, 0.62, -0.06, trim);
}

/** A jump: drive towards -Z and take off from the top edge. The slope matches what the wheels feel. */
export function drawRamp(k: Kits, w: number, l: number, h: number): void {
  const s = k.solid, half = w / 2, n = 12, y = (z: number) => 0.08 + ((l / 2 - z) / l) * (h - 0.08);
  for (let i = 0; i < n; i++) {
    const a = l / 2 - (i * l) / n, b = l / 2 - ((i + 1) * l) / n; s.quad([-half, y(a), a], [half, y(a), a], [half, y(b), b], [-half, y(b), b], i % 2 ? 0x3d4a57 : 0x475664);
    for (const e of [-1, 1]) { const x = e * half; s.hexa([[x - 0.09, 0, a], [x + 0.09, 0, a], [x + 0.09, 0, b], [x - 0.09, 0, b]], [[x - 0.09, y(a) + 0.1, a], [x + 0.09, y(a) + 0.1, a], [x + 0.09, y(b) + 0.1, b], [x - 0.09, y(b) + 0.1, b]], i % 2 ? 0xffc93c : 0xf4f1e6); }
  }
  for (let c = 0; c < 4; c++) for (const e of [-1, 1]) { const z = l * 0.3 - c * l * 0.2, o = 0.014, p = (x: number, q: number): P3 => [x, y(q) + o, q], a = p(e * w * 0.3, z), b = p(e * w * 0.3, z - 0.55), m = p(0, z - 1.25), t = p(0, z - 0.7); if (e > 0) k.glow.quad(t, a, b, m, 0xff5fa2); else k.glow.quad(a, t, m, b, 0xff5fa2); }
  s.quad([half, 0, -l / 2], [-half, 0, -l / 2], [-half, h, -l / 2], [half, h, -l / 2], 0x2d3844); for (let i = 0; i < 6; i++) { const x = half - 0.35 - (i * (w - 0.7)) / 6, d = (w - 0.7) / 12; s.quad([x, 0.35, -l / 2 - 0.01], [x - d, 0.35, -l / 2 - 0.01], [x - d * 2, h - 0.25, -l / 2 - 0.01], [x - d, h - 0.25, -l / 2 - 0.01], 0xffc93c); }
}

/** Speed camera on a post, looking along -X. */
export function drawSpeedCamera(k: Kits): void {
  const s = k.solid; s.round(0, 0, 0, 0.3, 0.26, 0.16, 0xc9ced0, 16); s.round(0, 0.16, 0, 0.12, 0.09, 4, 0xf4f1e6, 14); for (let i = 0; i < 3; i++) s.round(0, 0.7 + i * 0.5, 0, 0.122 - i * 0.004, 0.121 - i * 0.004, 0.25, 0xff7a4d, 14);
  pad(s, -0.42, 4.1, -0.32, 0.42, 4.85, 0.32, 0xffc93c, 0.07); s.box(-0.5, 4.85, -0.38, 0.46, 4.92, 0.38, INK); s.rod([-0.42, 4.5, 0.08], [-0.5, 4.5, 0.08], 0.17, INK, 18); k.glass.rod([-0.5, 4.5, 0.08], [-0.51, 4.5, 0.08], 0.13, 0x5fd8f0, 18); k.glow.box(-0.43, 4.32, -0.24, -0.425, 4.68, -0.14, 0x5ff0ff); within(k, pose(0, 3.1, 0, -Math.PI / 2), () => { pad(s, -0.36, -0.24, 0.1, 0.36, 0.24, 0.13, WHITE, 0.02); s.box(-0.33, -0.21, 0.128, 0.33, 0.21, 0.136, 0x2f63a8); neonText(s, (u, v, o) => [u, v, 0.138 + o], 'RADAR', 0, -0.09, 0.18, 0.004, WHITE); });
}
