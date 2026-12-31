import * as THREE from 'three';
import { PORT_CHASSIS_POOL, PORT_YARD_BLOCK_RECTS } from '../world/cityData';
import type { Cells } from './ground';
import { wireFence } from './fences';
import { neonText } from './lettering';
import { type Kits, seeded } from './meshKit';
import { buildShed } from './outskirts';
import { floodMast } from './outposts';
import { CHROME, DARK, INK, RUBBER, STEEL, WHITE, mix, pose, within } from './props/core';
import { model } from './surfaces';

const PAINT = [0xd8533f, 0x2f7fa8, 0xe5a32d, 0x3f8f6b, 0x8a4a7a, 0xe9e2d2, 0x2f4f6b, 0xc96a2e, 0x5fb0b5];
const LINES = ['SOLMAR', 'CORALINE', 'TIDAL', 'PELAGO', 'ATLAS'];

/** Steel shipping container lying along X. */
export function container(k: Kits, x: number, y: number, z: number, len: number, color: number, name = ''): void {
  const s = k.solid, a = len / 2, b = 1.2, h = 2.55, dark = mix(color, 0x101820, 0.25);
  s.box(x - a + 0.06, y + 0.08, z - b + 0.05, x + a - 0.06, y + h - 0.05, z + b - 0.05, color, mix(color, 0xffffff, 0.12));
  for (const e of [-1, 1]) { for (const v of [0, h - 0.12]) s.box(x - a, y + v, z + e * b - 0.06, x + a, y + v + 0.13, z + e * b + 0.06, dark); for (const u of [-1, 1]) s.box(x + u * (a - 0.07) - 0.08, y, z + e * (b - 0.02) - 0.09, x + u * (a - 0.07) + 0.08, y + h, z + e * (b - 0.02) + 0.09, dark); }
  const n = Math.round(len / 0.4); for (let i = 0; i < n; i++) for (const e of [-1, 1]) s.box(x - a + 0.18 + i * ((len - 0.36) / n), y + 0.14, z + e * (b - 0.02) - 0.03, x - a + 0.18 + (i + 0.5) * ((len - 0.36) / n), y + h - 0.13, z + e * (b - 0.02) + 0.03, mix(color, 0, 0.07));
  for (const u of [-1, 1]) { const q = x + u * a; s.box(Math.min(q, q - u * 0.06), y + 0.13, z - b + 0.1, Math.max(q, q - u * 0.06), y + h - 0.13, z + b - 0.1, mix(color, 0, 0.12)); if (u > 0) for (const o of [-0.75, -0.3, 0.3, 0.75]) s.rod([q + 0.03, y + 0.15, z + o], [q + 0.03, y + h - 0.15, z + o], 0.025, CHROME, 5); }
  if (name) for (const e of [1, -1]) within(k, pose(x, y, z, e > 0 ? 0 : Math.PI), () => neonText(s, (u, v, o) => [u, v, b + 0.02 + o], name, 0, 1.0, 0.8, 0.02, color === 0xe9e2d2 ? 0x2f4f6b : 0xfaf6ec));
}

const wheels = (k: Kits, xs: readonly number[], z: number, y: number, r = 0.48) => { for (const x of xs) for (const e of [-1, 1]) { k.solid.rod([x, y + r, z + e * 0.85], [x, y + r, z + e * 1.2], r, RUBBER, 16); k.solid.rod([x, y + r, z + e * 1.19], [x, y + r, z + e * 1.215], r * 0.5, STEEL, 12); } };

/** Ship-to-shore crane on four legs, its boom reaching over the water. */
function crane(k: Kits, x: number, y: number, z: number, color: number, number: string): void {
  const s = k.solid, g = 0.42; s.size = 3;
  for (const u of [-7.8, 7.8]) { for (const v of [-6, 6]) { s.box(x + u - g, y + 1.2, z + v - g, x + u + g, y + 27, z + v + g, color); s.box(x + u - 0.85, y, z + v - 0.95, x + u + 0.85, y + 1.2, z + v + 0.95, DARK); for (const q of [-0.55, 0.55]) s.rod([x + u - 0.3, y + 0.35, z + v + q], [x + u + 0.3, y + 0.35, z + v + q], 0.35, STEEL, 12); } for (const v of [8, 17, 26]) s.box(x + u - 0.3, y + v, z - 6, x + u + 0.3, y + v + 0.7, z + 6, color); s.rod([x + u, y + 8.4, z - 6], [x + u, y + 17, z + 6], 0.2, color, 7); s.rod([x + u, y + 17.4, z + 6], [x + u, y + 26, z - 6], 0.2, color, 7); }
  for (const v of [-6, 6]) { s.box(x - 7.8, y + 26, z + v - 0.4, x + 7.8, y + 27, z + v + 0.4, color); s.rod([x - 7.8, y + 17, z + v], [x, y + 26, z + v], 0.18, color, 7); s.rod([x + 7.8, y + 17, z + v], [x, y + 26, z + v], 0.18, color, 7); }
  for (const u of [-1.6, 1.6]) { s.box(x + u - 0.28, y + 27, z - 14, x + u + 0.28, y + 28.3, z + 40, color); for (let i = 0; i < 18; i++) s.rod([x + u, y + 28.3, z - 14 + i * 3], [x + u, y + 29.6, z - 12.5 + i * 3], 0.07, WHITE, 5); s.rod([x + u, y + 29.6, z - 14], [x + u, y + 29.6, z + 40], 0.08, WHITE, 5); s.rod([x + u, y + 27, z + 4], [x + u, y + 41, z + 5.5], 0.32, color, 8); s.rod([x + u, y + 27, z - 6], [x + u, y + 41, z + 5.5], 0.24, color, 8); s.rod([x + u, y + 41, z + 5.5], [x + u, y + 28.4, z + 36], 0.09, STEEL, 5); s.rod([x + u, y + 41, z + 5.5], [x + u, y + 28.4, z + 22], 0.09, STEEL, 5); s.rod([x + u, y + 41, z + 5.5], [x + u, y + 28.4, z - 13], 0.09, STEEL, 5); }
  s.box(x - 1.9, y + 40.7, z + 5, x + 1.9, y + 41.4, z + 6, color); s.box(x - 2.6, y + 28.4, z - 13, x + 2.6, y + 31.6, z - 6.5, WHITE); s.box(x - 2.8, y + 31.6, z - 13.2, x + 2.8, y + 31.9, z - 6.3, color); s.size = 0;
  for (const e of [-1, 1]) within(k, pose(x, y + 29.4, z - 9.7, (e * Math.PI) / 2), () => neonText(s, (u, v, o) => [u, v, 2.62 + o], number, 0, 0, 1.4, 0.03, color)); for (let i = 0; i < 13; i++) s.box(x + 7.4, y + 1.2 + i * 2, z + 5.4, x + 8.2, y + 1.3 + i * 2, z + 6.6, 0xe5b32d); s.rod([x, y + 41.4, z + 5.5], [x, y + 43.5, z + 5.5], 0.06, STEEL, 5); k.glow.ball(x, y + 43.6, z + 5.5, 0.22, 0.22, 0.22, 0xff3b3b, 8);
}

export interface Docks { root: THREE.Group; update(elapsed: number, x: number, z: number): void }

export function raiseDocks(cells: Cells): Docks {
  const y = 0.35, r = seeded('port'), at = (x: number, z: number) => cells.at(x, z);
  const stack = (x: number, z: number, len: number, high: number) => { const k = at(x, z); for (let i = 0; i < high; i++) container(k, x + (r() - 0.5) * 0.12, y + i * 2.6, z, len, PAINT[Math.floor(r() * PAINT.length)], r() < 0.45 ? LINES[Math.floor(r() * LINES.length)] : ''); };
  for (const b of PORT_YARD_BLOCK_RECTS) { const n = Math.max(1, Math.round((b.maxX - b.minX) / 12.75)), m = Math.max(1, Math.floor((b.maxZ - b.minZ) / 2.6)), u = (b.maxX - b.minX) / n, v = (b.maxZ - b.minZ) / m; for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) stack(b.minX + (i + 0.5) * u, b.minZ + (j + 0.5) * v, 12.1, 2 + Math.floor(r() * 4.2)); }
  for (const x of [-570, -556, -520]) stack(x, 218.6, 12.1, 2); for (const x of [-565, -485, -405]) stack(x, 270, 12.1, 3);
  buildShed(at(-546, 209), { id: 'dock-west', x: -546.5, z: 209, y, width: 63, depth: 14, height: 9, front: 2, name: 'DOCK' }); buildShed(at(-372, 209), { id: 'dock-east2', x: -372.5, z: 209, y, width: 55, depth: 14, height: 9, front: 2, name: 'DOCK' });
  // Railway along the north side.
  for (let x = -616; x < -344; x += 4) { const s = at(x, 197).solid; for (const e of [-0.72, 0.72]) s.box(x, y + 0.02, 197 + e - 0.05, x + 4, y + 0.14, 197 + e + 0.05, STEEL); for (let i = 0; i < 5; i++) s.box(x + i * 0.8, y, 195.7, x + i * 0.8 + 0.28, y + 0.05, 198.3, 0x6b4c30); }
  [-545, -505, -390].forEach((x, i) => { const k = at(x, 197); k.solid.box(x - 6.7, y + 0.75, 195.7, x + 6.7, y + 0.95, 198.3, 0x4a3a34); wheels(k, [x - 5.4, x - 4.2, x + 4.2, x + 5.4], 197, y + 0.1, 0.4); container(k, x, y + 0.95, 197, 12.1, PAINT[(i * 4 + 1) % PAINT.length], LINES[i]); });
  PORT_CHASSIS_POOL.forEach((p, i) => { const k = at(p.x, p.z); within(k, pose(p.x, y, p.z, Math.PI / 2), () => { k.solid.box(-6.2, 0.95, -0.55, 6.2, 1.2, 0.55, 0x3a4149); wheels(k, [3.6, 5], 0, 0); for (const e of [-0.8, 0.8]) k.solid.rod([-4, 0, e], [-4, 0.95, e], 0.07, STEEL, 6); container(k, 0, 1.2, 0, 12.1, PAINT[(i * 3 + 2) % PAINT.length], LINES[(i + 2) % 5]); }); });
  [[-540, 0xe4672e, '01'], [-470, 0x2f8fa8, '02'], [-400, 0xe0aa2c, '03']].forEach(([x, c, n]) => crane(at(x as number, 282), x as number, y, 282, c as number, n as string));
  for (const z of [276, 288]) for (let x = -612; x < -346; x += 6) at(x, z).solid.box(x, y, z - 0.06, x + 6, y + 0.1, z + 0.06, STEEL);
  { const k = at(-352, 235), s = k.solid; within(k, pose(-352, y, 235), () => { s.box(-1.8, 0, -1.8, 1.8, 1, 1.8, 0xe5702d); k.room.box(-1.7, 1, -1.7, 1.7, 2.7, 1.7, 0xffe9c4); for (const a of [-1.7, 1.7]) for (const b of [-1.7, 1.7]) s.box(a - 0.1, 1, b - 0.1, a + 0.1, 2.7, b + 0.1, WHITE); s.box(-2.2, 2.7, -2.2, 2.2, 3.05, 2.2, WHITE); neonText(k.glow, (u, v, o) => [u, v, 2.22 + o], 'PORT SOL', 0, 2.74, 0.26, 0.01, 0xffb347); }); }
  for (const [x, z] of [[-608, 240], [-352, 240], [-480, 207], [-480, 266]]) floodMast(at(x, z), x, y, z, 17, 0xe5b32d);
  for (const x of [-617, -343]) wireFence(at(x, 241), x, 196, x, 286, () => y, 2.5);
  // Bollards, tyres and paint along the quay.
  for (let x = -610; x < -350; x += 12) { const s = at(x, 291).solid; s.round(x, y, 291.4, 0.32, 0.26, 0.5, INK, 12); s.round(x, y + 0.5, 291.4, 0.4, 0.36, 0.14, INK, 12); s.box(x + 1, y + 0.01, 290.2, x + 11, y + 0.02, 290.5, 0xe5b32d); for (const v of [-0.4]) { s.rod([x + 6, y + v, 293.9], [x + 6, y + v, 294.3], 0.6, RUBBER, 16); } }

  const root = new THREE.Group(), trolleys = [[-540, 2, 0], [-470, 5, 9], [-400, 3, 17]].map(([x, c, phase]) => { const cab = model((k) => { k.solid.box(-1.9, 26.2, -1.4, 1.9, 26.9, 1.4, DARK); k.solid.box(1.9, 23.8, -1.2, 4, 26.6, 1.2, WHITE); k.room.box(1.95, 24.2, 1.18, 3.95, 25.8, 1.25, 0xffe2b0); k.room.box(3.95, 24.2, -1.1, 4.05, 25.8, 1.1, 0xffe2b0); }), hook = model((k) => { k.solid.box(-6, 0, -1.1, 6, 0.35, 1.1, 0xe5b32d); container(k, 0, -2.6, 0, 12.1, PAINT[c], LINES[c % 5]); }), ropes = model((k) => { for (const u of [-1.3, 1.3]) for (const v of [-0.7, 0.7]) k.solid.rod([u, 0, v], [u, 1, v], 0.04, INK, 5); }); for (const g of [cab, hook, ropes]) { g.position.set(x, y, 282); root.add(g); } return { cab, hook, ropes, phase }; });
  root.name = 'docks';
  return {
    root,
    update(elapsed, x, z) {
      root.visible = Math.hypot(x + 470, z - 250) < 420; if (!root.visible) return;
      for (const t of trolleys) { const c = ((elapsed + t.phase) / 34) % 1, ease = (v: number) => v * v * (3 - 2 * v), out = c < 0.35 ? ease(c / 0.35) : c < 0.5 ? 1 : c < 0.85 ? 1 - ease((c - 0.5) / 0.35) : 0, down = c > 0.38 && c < 0.48 ? Math.sin(((c - 0.38) / 0.1) * Math.PI) : c > 0.88 ? Math.sin(((c - 0.88) / 0.12) * Math.PI) : 0, at0 = 278 + out * 38, high = 21 - down * (out > 0.5 ? 8 : 14); t.cab.position.z = at0; t.hook.position.set(t.hook.position.x, y + high, at0); t.ropes.position.set(t.ropes.position.x, y + high + 0.35, at0); t.ropes.scale.y = 26.2 - high - 0.35; }
    },
  };
}
