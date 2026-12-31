import * as THREE from 'three';
import type { InteriorId } from '../world/interiors';
import { REAL_STORY_HEIGHT as STOREY } from '../world/interiors';
import { arena } from './arenaFittings';
import { neonText } from './lettering';
import { type Kits, type P3, newKits, seeded } from './meshKit';
import { precinct } from './precinct';
import { DARK, INK, STEEL, WHITE, bottle, mix, pad, pose, within } from './props/core';
import type { Tone } from './props/core';
import type { VenueLook } from './roomLooks';
import { type RoomLight, type Wall, picture, rug } from './rooms';
import { meshesOf } from './surfaces';

export interface SetStage {
  /** Shared meshes of a floor. */
  at(floor: number): Kits;
  /** Holds things on a floor that move. */
  group(floor: number): THREE.Group;
  /** Lamps of the venue; more can be added. */
  lights: RoomLight[];
  t: Tone;
  look: VenueLook;
}

/** Bar counter along Z with a stone top and a lit front; customers stand on the `side` side. */
function barCounter(k: Kits, x: number, y: number, z: number, w: number, d: number, side: 1 | -1, front: number, t: Tone, glow: number): void {
  const s = k.solid, o = (w / 2) * side; pad(s, x - w / 2, y, z - d / 2, x + w / 2, y + 1.06, z + d / 2, front, 0.04); pad(s, x - w / 2 - 0.1, y + 1.06, z - d / 2 - 0.1, x + w / 2 + 0.1, y + 1.16, z + d / 2 + 0.1, t.stone, 0.03);
  const n = Math.round(d / 0.6); for (let i = 0; i < n; i++) { const c = z - d / 2 + ((i + 0.5) * d) / n; pad(s, x + o - 0.02, y + 0.16, c - 0.2, x + o + 0.03 * side + 0.02, y + 0.96, c + 0.2, mix(front, 0xffffff, 0.12), 0.015); }
  s.rod([x + o + 0.16 * side, y + 0.22, z - d / 2], [x + o + 0.16 * side, y + 0.22, z + d / 2], 0.035, t.metal, 10); k.glow.box(x + o + 0.01 * side - 0.012, y + 1.0, z - d / 2 + 0.05, x + o + 0.01 * side + 0.05 * side + 0.012, y + 1.04, z + d / 2 - 0.05, glow);
}

/** Lit shelves full of bottles, facing +X or -X. */
function backBar(k: Kits, x: number, y: number, z: number, d: number, face: 1 | -1, t: Tone, glow: number): void {
  const s = k.solid, rnd = seeded(`${x}${z}`), hues = [0x2f8f6b, 0xd9a441, 0xc8452f, 0xf4efe2, 0x2b5a8e, 0x8a4a9c]; s.box(Math.min(x, x + 0.06 * face), y + 1, z - d / 2 - 0.1, Math.max(x, x + 0.06 * face), y + 3.3, z + d / 2 + 0.1, t.wood); k.glow.box(Math.min(x + 0.06 * face, x + 0.08 * face), y + 1.15, z - d / 2, Math.max(x + 0.06 * face, x + 0.08 * face), y + 3.1, z + d / 2, mix(glow, 0x201812, 0.45));
  for (const h of [1.3, 1.9, 2.5]) { s.box(Math.min(x, x + 0.36 * face), y + h - 0.05, z - d / 2, Math.max(x, x + 0.36 * face), y + h, z + d / 2, t.metal); for (let v = z - d / 2 + 0.12; v < z + d / 2 - 0.1; v += 0.15 + rnd() * 0.07) if (rnd() < 0.86) bottle(k.solid, x + 0.2 * face, y + h, v, 0.26 + rnd() * 0.12, hues[Math.floor(rnd() * 6)]); }
}

function column(k: Kits, x: number, y: number, z: number, h: number, r: number, shaft: number, cap: number): void {
  const s = k.solid; s.round(x, y, z, r * 1.45, r * 1.35, 0.18, cap, 20); s.round(x, y + 0.18, z, r, r * 0.92, h - 0.5, shaft, 20); for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.2832; s.rod([x + Math.sin(a) * r, y + 0.2, z + Math.cos(a) * r], [x + Math.sin(a) * r * 0.93, y + h - 0.34, z + Math.cos(a) * r * 0.93], 0.022, mix(shaft, 0, 0.1), 4); } s.round(x, y + h - 0.32, z, r * 0.95, r * 1.6, 0.32, cap, 20);
}

/** Board with lettering, facing `yaw` (0 looks towards +Z). */
export function board(k: Kits, x: number, y: number, z: number, yaw: number, w: number, h: number, text: string, small: string, back: number, ink: number, edge: number, lit = true): void {
  within(k, pose(x, y, z, yaw), () => { pad(k.solid, -w / 2 - 0.05, -h / 2 - 0.05, -0.03, w / 2 + 0.05, h / 2 + 0.05, 0.02, edge, 0.015); k.solid.box(-w / 2, -h / 2, 0.018, w / 2, h / 2, 0.03, back); const at = (u: number, v: number, o: number): P3 => [u, v, 0.032 + o], big = Math.min(h * (small ? 0.42 : 0.55), (w * 1.12) / Math.max(4, text.length * 0.8)), low = Math.min(h * 0.17, (w * 1.05) / Math.max(4, small.length * 0.8)); neonText(lit ? k.glow : k.solid, at, text, 0, small ? h * 0.04 : -big / 2, big, 0.012, ink); if (small) neonText(k.solid, at, small, 0, -h * 0.34, low, 0.006, edge); });
}

/** Sign hung from the ceiling on two rods, readable from both sides. */
export function hanging(k: Kits, x: number, top: number, z: number, w: number, h: number, text: string, small: string, back: number, ink: number, edge: number): void {
  const y = top - 1.15; for (const u of [-w * 0.36, w * 0.36]) k.solid.rod([x + u, y + h / 2, z], [x + u, top, z], 0.022, STEEL, 6); board(k, x, y, z + 0.05, 0, w, h, text, small, back, ink, edge); board(k, x, y, z - 0.05, Math.PI, w, h, text, small, back, ink, edge);
}

function shower(k: Kits, x: number, y: number, z: number, w: number, d: number, door: 1 | -1, t: Tone): void {
  const s = k.solid, a = x - w / 2, b = x + w / 2, c = z - d / 2, e = z + d / 2; s.box(a, y, c, b, y + 0.07, e, t.stone); for (let i = 0; i < 5; i++) s.box(a + 0.1, y + 0.07, c + 0.12 + (i * d) / 5, b - 0.1, y + 0.074, c + 0.17 + (i * d) / 5, mix(t.stone, 0, 0.14)); const g = door > 0 ? b : a;
  k.clear.quad([g, y + 0.07, c], [g, y + 0.07, e], [g, y + 2.2, e], [g, y + 2.2, c], 0xc9edf0); k.clear.quad([a, y + 0.07, e], [b, y + 0.07, e], [b, y + 2.2, e], [a, y + 2.2, e], 0xc9edf0); for (const [p, q] of [[a, e], [b, e], [g, c]]) s.box(p - 0.02, y, q - 0.02, p + 0.02, y + 2.24, q + 0.02, t.metal); s.box(a, y + 2.2, e - 0.02, b, y + 2.24, e + 0.02, t.metal);
  s.rod([x, y + 1.1, c + 0.05], [x, y + 2.3, c + 0.05], 0.016, t.metal, 6); s.rod([x, y + 2.3, c + 0.05], [x, y + 2.3, c + 0.45], 0.016, t.metal, 6); s.round(x, y + 2.24, c + 0.45, 0.14, 0.12, 0.04, t.metal, 14); s.rod([x - 0.1, y + 1.1, c + 0.06], [x + 0.1, y + 1.1, c + 0.06], 0.03, t.metal, 8);
}

/** A free wall to hang a picture on, facing `yaw`. */
const panel = (x: number, y: number, z: number, yaw: number): Wall => { const c = Math.cos(yaw), s = Math.sin(yaw); return { at: (u, v, o) => [x + u * c + o * s, y + v, z - u * s + o * c], half: 9, high: 9, open: [] }; };

const hotel = ({ at, t }: SetStage) => {
  const a = at(0), b = at(1), c = at(2), y1 = STOREY, y2 = STOREY * 2, cream = 0xfff3dc, coral = 0xe9705f, teal = 0x2f9d94;
  rug(a, -5.8, 7.5, 5.2, 3.8, 0, teal, cream); rug(a, 5.8, 7.5, 5.2, 3.8, 0, coral, cream); rug(a, 6.4, -0.4, 3.8, 3.8, 0, teal, cream);
  for (let i = 0; i < 9; i++) pad(a.solid, -9 + i * 0.63, 0.16, -3.98, -8.5 + i * 0.63, 4.1 - Math.abs(i - 4) * 0.22, -3.86, i % 2 ? t.wood : mix(t.wood, 0xffffff, 0.14), 0.04); neonText(a.glow, (u, v, o) => [-6.2 + u, v, -3.8 + o], 'SOLAIRE', 0, 2.55, 0.62, 0.02, 0xffd98a);
  board(a, 2.35, 2.05, -3.92, 0, 1.5, 0.8, 'LIFTS', '1 LOBBY  2 SUITES  3 PENTHOUSE', teal, 0xffe6b0, t.metal); for (const [x, z] of [[-9.2, -3.2], [9.2, -3.2], [-9.2, 11.2], [9.2, 11.2]]) column(a, x, 0, z, 4.6, 0.3, 0xffffff, t.metal);
  barCounter(a, 19.8, 0, 2.8, 1.6, 9, -1, t.fabric, t, 0xffc27a); backBar(a, 22.94, 0, 2.8, 8.4, -1, t, 0xffb56b);
  rug(b, 0, 1.5, 22.4, 3.2, y1, coral, cream); rug(b, -18.5, 0.8, 4.8, 4.4, y1, 0xf6b89c, teal); rug(b, 18.5, 0.8, 4.8, 4.4, y1, 0x7fc4a4, cream); board(b, 2.35, y1 + 1.95, -1.92, 0, 1.7, 0.72, 'FLOOR 2', '201 - 206', teal, 0xffe6b0, t.metal);
  board(b, -11.94, y1 + 1.95, 0.15, Math.PI / 2, 0.52, 0.34, '201', '', cream, INK, t.metal, false); board(b, 11.94, y1 + 1.95, 0.15, -Math.PI / 2, 0.52, 0.34, '202', '', cream, INK, t.metal, false);
  for (const [x, n] of [[-8.2, '203'], [-3.2, '204'], [3.2, '205'], [8.2, '206']] as const) { const s = b.solid; s.box(x - 0.62, y1, 4.88, x + 0.62, y1 + 2.4, 5, WHITE); pad(s, x - 0.5, y1 + 0.03, 4.84, x + 0.5, y1 + 2.28, 4.92, t.fabric, 0.02); for (const [p, q] of [[0.3, 1.05], [1.25, 2.05]]) pad(s, x - 0.34, y1 + p, 4.81, x + 0.34, y1 + q, 4.86, mix(t.fabric, 0xffffff, 0.18), 0.015); s.rod([x + 0.4, y1 + 1.05, 4.78], [x + 0.28, y1 + 1.05, 4.78], 0.018, t.metal, 6); board(b, x + 0.95, y1 + 1.75, 4.96, Math.PI, 0.42, 0.28, n, '', cream, INK, t.metal, false); }
  board(b, -9.6, y1 + 2.05, -1.94, 0, 0.9, 0.34, 'ICE', '', 0x2f6f95, 0xbdf2ff, t.metal); shower(b, -16.1, y1, -9.1, 2, 1.6, -1, t); shower(b, 16.1, y1, -9.1, 2, 1.6, 1, t);
  rug(c, 0, -2, 8.2, 6.2, y2, teal, cream); rug(c, -18.2, -1.8, 5.4, 5.2, y2, coral, cream); board(c, -2.35, y2 + 1.95, 9.92, Math.PI, 1.6, 0.72, 'PENTHOUSE', 'PRIVATE', teal, 0xffe6b0, t.metal); barCounter(c, 9.15, y2, -2, 1.4, 6.6, -1, t.wood, t, 0xffc27a); backBar(c, 11.94, y2, -2, 5.8, -1, t, 0xffb56b); shower(c, -15.2, y2, 9, 2, 1.8, -1, t);
};

const club = ({ at, group, t }: SetStage) => {
  const k = at(0), s = k.solid, pink = 0xff4fa3, cyan = 0x35e6ff, violet = 0x9a5cff; rug(k, 0, 14.4, 2.8, 7.8, 0, 0x8c1f5e, pink); rug(k, -15.8, -6.2, 4.4, 3.6, 0, 0x3b2d78, cyan); rug(k, -15.8, 4.6, 4.4, 3.4, 0, 0x7a2a6a, pink); rug(k, -18.5, -15.8, 8.8, 7.4, 0, 0x2f4b8f, cyan);
  for (let i = 0; i < 4; i++) { const z = 11.5 + i * 2, c = i % 2 ? cyan : pink; k.glow.box(-3.9, 3.42, z - 0.05, 3.9, 3.5, z + 0.05, c); for (const x of [-3.92, 3.88]) k.glow.box(x, 0.2, z - 0.05, x + 0.04, 3.45, z + 0.05, c); }
  pad(s, -5.7, 0, -11.4, 5.7, 0.9, -7, 0x3a2c66, 0.05); for (let i = 0; i < 18; i++) k.glow.box(-5.5 + i * 0.62, 0.2, -6.99, -5.1 + i * 0.62, 0.7, -6.97, [pink, cyan, violet][i % 3]); s.box(-5.7, 0.82, -7.04, 5.7, 0.92, -6.94, t.metal);
  for (let i = 0; i < 24; i++) for (let j = 0; j < 8; j++) { const d = Math.hypot(i - 11.5, (j - 3.5) * 1.6); k.glow.box(-5.3 + i * 0.445, 1.4 + j * 0.56, -11.92, -4.92 + i * 0.445, 1.88 + j * 0.56, -11.88, mix(d < 4.5 ? pink : d < 8.5 ? violet : 0x2a4fd0, 0x0c071a, ((i * 7 + j * 3) % 5) * 0.12)); } neonText(k.glow, (u, y, o) => [u, y, -11.84 + o], 'CLUB NEON', 0, 5.95, 0.95, 0.03, cyan);
  barCounter(k, -21.3, 0, -1, 1.6, 10.2, 1, 0x43307f, { ...t, stone: 0x241b42 }, cyan); backBar(k, -24.95, 0, -1, 9.2, 1, t, violet); for (const x of [-11, 11]) for (const z of [-10.5, 8.6]) { s.box(x - 0.5, 0, z - 0.45, x + 0.5, 2.3, z + 0.45, 0x1c1730); for (const y of [0.55, 1.35]) { const d = z > 0 ? -1 : 1; s.rod([x, y, z + d * 0.44], [x, y, z + d * 0.48], 0.33, DARK, 20); s.rod([x, y, z + d * 0.47], [x, y, z + d * 0.5], 0.13, pink, 14); } }
  // The dance floor: four sets of tiles that take turns.
  const hues = [pink, cyan, violet, 0xffd23f, 0x46f7b4], tiles = [0, 1, 2, 3].map(() => { const q = newKits(); return { q, m: new THREE.MeshBasicMaterial() }; }), rnd = seeded('dance');
  s.box(-5.56, 0, -5.16, 5.56, 0.03, 5.96, INK); for (let i = 0; i < 10; i++) for (let j = 0; j < 10; j++) tiles[Math.floor(rnd() * 4)].q.solid.box(-5.47 + i * 1.1, 0.02, -5.07 + j * 1.1, -4.43 + i * 1.1, 0.05, -4.03 + j * 1.1, 0xffffff);
  for (const { q, m } of tiles) { const mesh = meshesOf(q)[0]; mesh.material = m; mesh.castShadow = false; group(0).add(mesh); }
  const beams = [0, 1, 2, 3, 4, 5].map((i) => { const g = new THREE.Group(), cone = new THREE.Mesh(new THREE.ConeGeometry(0.55, 9, 14, 1, true).translate(0, -4.5, 0), new THREE.MeshBasicMaterial({ color: hues[i % 5], transparent: true, opacity: 0.13, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false })); g.position.set(-6 + i * 2.4, 7.1, -5.4); g.add(cone); group(0).add(g); s.round(g.position.x, 6.9, -5.4, 0.16, 0.2, 0.34, INK, 12); return g; });
  const ball = newKits(); for (let j = 0; j < 9; j++) for (let i = 0; i < 18; i++) { const p = (a: number, b: number): P3 => { const v = (a / 9) * Math.PI, w = (b / 18) * 6.2832; return [Math.sin(v) * Math.sin(w) * 0.55, Math.cos(v) * 0.55, Math.sin(v) * Math.cos(w) * 0.55]; }; ball.glass.quad(p(j + 1, i), p(j + 1, i + 1), p(j, i + 1), p(j, i), (i + j) % 3 ? 0xf2f6ff : 0xb9a8ff); } const mirror = new THREE.Group(); mirror.add(...meshesOf(ball)); mirror.position.set(0, 6, 0.4); group(0).add(mirror); s.rod([0, 6.5, 0.4], [0, 7.6, 0.4], 0.02, INK, 5);
  return (e: number) => { const beat = Math.floor(e * 2), fade = 1.05 - ((e * 2) % 1) * 0.5; tiles.forEach(({ m }, i) => m.color.setHex(hues[(beat + i * 2 + ((beat * i) % 3)) % 5]).multiplyScalar(fade * 0.7)); beams.forEach((b, i) => b.rotation.set(Math.cos(e * (1.1 + i * 0.25) + i) * 0.35, 0, Math.sin(e * (1.4 + i * 0.3) + i * 1.2) * 0.55)); mirror.rotation.y = e * 0.6; };
};

const cafe = ({ at, t }: SetStage) => {
  const k = at(0), s = k.solid; pad(s, -6.7, 0, 2.3, -1.5, 1.08, 4.1, 0x2f8f8c, 0.05); for (let i = 0; i < 13; i++) for (let j = 0; j < 2; j++) s.quad([-6.5 + i * 0.38, 0.2 + j * 0.38, 4.112], [-6.15 + i * 0.38, 0.2 + j * 0.38, 4.112], [-6.15 + i * 0.38, 0.55 + j * 0.38, 4.112], [-6.5 + i * 0.38, 0.55 + j * 0.38, 4.112], (i + j) % 2 ? 0xffc84a : 0xfff0d6); pad(s, -6.82, 1.08, 2.18, -1.38, 1.18, 4.22, t.stone, 0.03); s.box(-6.74, 0.96, 4.08, -1.46, 1.02, 4.16, t.metal);
  board(k, -4.1, 2.75, 0.08, 0, 4.4, 1.35, 'CAFE HABANA', 'CAFECITO 8   CORTADITO 9   PASTELITOS 12', 0x5a2f22, 0xffd98a, t.metal); for (const x of [-6.2, -4.1, -2]) { s.rod([x, 4.1, 3.2], [x, 2.7, 3.2], 0.012, INK, 4); s.round(x, 2.42, 3.2, 0.24, 0.06, 0.3, 0xe2553a, 16); k.glow.ball(x, 2.44, 3.2, 0.09, 0.09, 0.09, 0xffe2ae, 8); }
  pad(s, -3.1, 0, -6.1, 1.3, 0.98, -4.5, STEEL, 0.04); pad(s, -3.16, 0.96, -6.16, 1.36, 1.03, -4.44, 0xd9e1e4, 0.02); for (let i = 0; i < 4; i++) { s.round(-2.5 + i * 0.5, 1.03, -5.6, 0.17, 0.17, 0.03, INK, 16); } s.round(-2.3, 1.06, -5.6, 0.15, 0.17, 0.2, 0xe2553a, 16); s.round(-1.4, 1.06, -5.6, 0.13, 0.14, 0.13, 0xffc84a, 16); pad(s, 0, 1.03, -5.5, 0.8, 1.06, -4.9, t.wood, 0.01); for (let i = 0; i < 4; i++) s.ball(0.12 + i * 0.17, 1.1, -5.2, 0.055, 0.05, 0.05, [0xe2553a, 0x6fb35a, 0xffc84a, 0xe2553a][i], 8);
  s.hexa([[-3, 2.7, -4.45], [1.2, 2.7, -4.45], [1.2, 2.7, -6.15], [-3, 2.7, -6.15]], [[-1.5, 3.3, -4.95], [-0.3, 3.3, -4.95], [-0.3, 3.3, -5.65], [-1.5, 3.3, -5.65]], 0xd9e1e4); s.box(-1.5, 3.3, -5.65, -0.3, 3.8, -4.95, STEEL); s.box(-3.02, 2.62, -6.17, 1.22, 2.72, -4.43, t.metal);
  for (let i = 0; i < 3; i++) picture(k, panel(10.8 + i * 4, 0, -1.98, 0), 0, 2.4, 2, 1.4, `habana${i}`, t, t.wood); rug(k, 11.5, 7.2, 3.4, 2.6, 0, 0x2f8f6b, 0xffe2a8);
};

const gallery = ({ at, group, t }: SetStage) => {
  const k = at(0), s = k.solid; pad(s, -2.3, 0, -0.5, 2.3, 1.15, 2.7, WHITE, 0.03); s.box(-2.32, 0.02, -0.52, 2.32, 0.1, 2.72, t.accent);
  [[-6.5, -5.98, 0], [6.5, -5.98, 0], [10.98, -1.5, -Math.PI / 2], [10.98, 3.5, -Math.PI / 2], [-10.98, -4, Math.PI / 2], [-10.98, 6.2, Math.PI / 2]].forEach(([x, z, yaw], i) => { const w = panel(x, 0, z, yaw); picture(k, w, 0, 2.7, 3.2, 2.3, `atrium${i * 5}`, { ...t, fabric: [0x3a4bd8, 0xff4f6d, 0x18a07c][i % 3] }, i % 2 ? INK : t.wood); within(k, pose(x, 1.25, z, yaw), () => s.box(1.7, 0, 0, 2.1, 0.2, 0.02, 0xe6e4df)); });
  rug(k, 6.2, -14.2, 4.8, 4.6, 0, 0xff4f6d, 0xffe2a8); for (let i = 0; i < 3; i++) within(k, pose(-5.8 + i * 4.2, 0.12, -17.45, 0, -0.14), () => picture(k, panel(0, 0, 0, 0), 0, 1.1, 2.6, 1.9, `studio${i}`, t, t.wood));
  const hues = [0xff4fa3, 0x9a5cff, 0xffc84a, 0x46f7b4], posts = [[-14.8, -4.6], [-20.8, -4.4], [-14.8, 4.6], [-20.8, 4.4]].map(([x, z], i) => { const q = newKits(), m = new THREE.MeshBasicMaterial({ color: hues[i] }); for (let j = 0; j < 9; j++) q.solid.turned(0, 0.12 + j * 0.46, 0, 0.42, 0.38, 0.42, j * 0.17, 0xffffff); const mesh = meshesOf(q)[0]; mesh.material = m; mesh.castShadow = false; mesh.position.set(x, 0, z); group(0).add(mesh); s.round(x, 0, z, 0.95, 0.9, 0.08, INK, 24); k.glow.round(x, 0.08, z, 0.7, 0.7, 0.012, hues[i], 24); return { m, mesh }; });
  const c = new THREE.Color(); return (e: number) => posts.forEach(({ m, mesh }, i) => { m.color.copy(c.setHSL((e * 0.08 + i * 0.19) % 1, 0.9, 0.6)).multiplyScalar(0.85 + Math.sin(e * 2.5 + i) * 0.2); mesh.rotation.y = e * 0.3 + i; });
};

const terminal = ({ at, t }: SetStage) => {
  const a = at(0), b = at(1), y = STOREY, blue = 0x24557a, sun = 0xffd23f;
  const sign = (f: 0 | 1, x: number, z: number, w: number, h: number, text: string, small: string, back = blue, ink = 0xffffff) => hanging(f ? b : a, x, f ? y + 6.1 : 4.5, z, w, h, text, small, back, ink, sun);
  sign(0, 0, 9.5, 6.2, 1.05, 'SOL COAST', 'CHECK-IN  LIFTS TO GATES'); sign(0, 0, -3.5, 4.8, 0.9, 'LIFTS', 'LEVEL 2  SECURITY  ALL GATES'); sign(0, 19, -5, 5.2, 0.9, 'BAGGAGE CLAIM', 'CAROUSELS 1 AND 2'); sign(0, -19, -5, 5.4, 0.9, 'CUSTOMS', 'PASSPORT CONTROL'); sign(0, 48, 4, 5.6, 0.95, 'NEWS & TRAVEL', 'BOOKS  SNACKS  GIFTS', 0xd8483b); sign(0, -49, 4, 5.6, 0.95, 'CAFE SOL', 'COFFEE AND PASTRIES', 0x1c7a6e); sign(0, 34, -17, 5.4, 0.95, 'BAGGAGE 1-2', 'LONDON  MADRID  NEW YORK  TOKYO'); sign(0, -26, -17, 5.8, 0.95, 'PASSPORTS', 'ALL VISITORS');
  sign(1, 0, -12, 7.6, 1.2, 'FOOD COURT', 'GATE B1 LEFT   GATES A1 A2 RIGHT'); sign(1, 42, -11.5, 5.4, 1, 'BISCAYNE BURGER', 'BURGERS  FRIES  SHAKES', 0xd8483b); sign(1, 24, -11.5, 5.4, 1, 'SOL ROAST', 'COFFEE AND CROISSANTS', 0x7a4526); sign(1, 0, -25.2, 5.4, 1, 'WOOD FIRE PIZZA', 'SLICES AND PASTA', 0xc95a2b); sign(1, -24, -11.5, 5.4, 1, 'HAVANA EXPRESS', 'BOWLS  EMPANADAS  CAFECITO', 0x1c7a6e); sign(1, -42, -11.5, 5.4, 1, 'PACIFIC SUSHI', 'RAMEN  POKE  SUSHI', 0x7a2f55);
  sign(1, 52, -23, 5.4, 1, 'COAST BOOKS', 'NEWS AND BESTSELLERS', 0xb0562a); sign(1, 26, -25, 5.2, 1, 'DUTY FREE', 'WATCHES  SCENT  SWEETS', 0x5a3a8c, 0xffe8b8); sign(1, -46, -25, 5.2, 1, 'SUNSET BAR', 'COCKTAILS WITH A VIEW', 0xe06a55); sign(1, 48, -40, 5.6, 1.1, 'GATE A1', 'SEE MONITOR FOR FLIGHTS', 0xe0503f); sign(1, 26, -34.5, 4.6, 0.95, 'COFFEE BAR', 'GRAB AND GO', 0x7a4526); sign(1, 6, -40, 5.4, 1.1, 'GATE A2', 'SEE MONITOR FOR FLIGHTS', 0x1c8c80); sign(1, -44, -40, 5.6, 1.1, 'GATE B1', 'SEE MONITOR FOR FLIGHTS', 0x2f63a8); sign(1, -16, -36, 5.8, 1.1, 'SKY CLUB', 'FIRST CLASS LOUNGE', 0x24345c, 0xffe6a8);
  for (const [x, text, c] of [[48, 'A1', 0xff5d4a], [4, 'A2', 0x1c9c8e], [-44, 'B1', 0x2f63a8]] as const) { const s = b.solid; pad(s, x - 1.85, y, -48, x - 1.5, y + 3.05, -47.6, c, 0.05); pad(s, x + 1.5, y, -48, x + 1.85, y + 3.05, -47.6, c, 0.05); pad(s, x - 1.85, y + 2.75, -48, x + 1.85, y + 3.7, -47.55, c, 0.05); neonText(b.glow, (u, v, o) => [x + u, v, -47.53 + o], text, 0, y + 2.92, 0.6, 0.02, 0xffffff); b.clear.quad([x - 1.5, y, -47.9], [x + 1.5, y, -47.9], [x + 1.5, y + 2.75, -47.9], [x - 1.5, y + 2.75, -47.9], 0xbfe6ee); b.glow.box(x - 1.5, y + 2.7, -47.75, x + 1.5, y + 2.74, -47.7, 0xeaf6ff); }
  const flare = (k: Kits, x: number, z: number, y0: number, h: number) => { const s = k.solid; s.round(x, y0, z, 0.34, 0.26, h * 0.62, WHITE, 18); s.round(x, y0, z, 0.38, 0.38, 0.16, t.fabric, 18); for (let i = 0; i < 6; i++) { const q = (i / 6) * 6.2832; s.rod([x, y0 + h * 0.6, z], [x + Math.sin(q) * 1.5, y0 + h - 0.05, z + Math.cos(q) * 1.5], 0.09, i % 2 ? WHITE : t.second, 8, 0.05); } };
  for (const [x, z] of [[-16, 12], [16, 12], [38, 12], [-32, -17], [14, -17]]) flare(a, x, z, 0, 4.5); for (const [x, z] of [[-40, -18], [-14, -18], [14, -18], [40, -18]]) flare(b, x, z, y, 6.1);
};

/** Fixtures that belong to one place. The result moves whatever needs moving. */
export const SETS: Partial<Record<InteriorId, (stage: SetStage) => ((elapsed: number) => void) | void>> = { 'hotel-solaire': hotel, 'club-neon': club, 'cafe-habana': cafe, 'wynwood-gallery': gallery, 'airport-terminal': terminal, 'sol-precinct': precinct, 'sol-arena': arena };
