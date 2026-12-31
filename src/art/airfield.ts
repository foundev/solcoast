import { AIRFIELD_BOUNDS, AIRFIELD_LAYOUT as A } from '../world/cityData';
import { type Livery, LIVERIES, drawBizjet, drawBoardingStairs, drawFuelTruck, drawJetbridge, drawTurboprop, drawWindsock } from './aircraft';
import { wireFence } from './fences';
import type { Cells } from './ground';
import { neonText } from './lettering';
import type { Kits, P3 } from './meshKit';
import { floodMast } from './outposts';
import { DARK, INK, STEEL, WHITE, pad, pose, within } from './props/core';
import { drawProp } from './props/index';

const Y = AIRFIELD_BOUNDS.baseY, TAR = 0x565d66, TAXI = 0x767c82, YELLOW = 0xffc42e, PAINT = 0xf7f5ee, RED = 0xe2483a;
export const GATE_LIVERIES: readonly Livery[] = [LIVERIES.sol, LIVERIES.palmetto, LIVERIES.coastal];
export const GATE_COLORS = [0xff5d4a, 0x1c9c8e, 0x2f63a8];

/** Runway, taxiways and stands with their markings and lights. */
function layMarkings(cells: Cells, standing: Cells): void {
  /** A flat strip cut into short pieces, so each lands in its own square. */
  const strip = (x0: number, x1: number, z0: number, z1: number, up: number, c: number, size = 9) => {
    const nx = Math.ceil((x1 - x0) / 45), nz = Math.ceil((z1 - z0) / 45), px = (x1 - x0) / nx, pz = (z1 - z0) / nz;
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { const x = x0 + i * px, z = z0 + j * pz, y = Y + up; cells.at(x + px / 2, z + pz / 2).solid.quad([x, y, z + pz], [x + px, y, z + pz], [x + px, y, z], [x, y, z], c, c, size); }
  };
  const lamp = (x: number, z: number, c: number) => { const k = standing.at(x, z); k.solid.round(x, Y, z, 0.1, 0.07, 0.22, STEEL, 6); k.glow.round(x, Y + 0.22, z, 0.08, 0.05, 0.12, c, 6); };
  const r = A.runway, half = r.width / 2, t = A.taxiwayAlpha, pad0 = r.blastPadLen;
  strip(r.centerX - half - 3, r.centerX + half + 3, r.startZ - pad0, r.endZ + pad0, 0.015, 0x9b9f9f); strip(r.centerX - half, r.centerX + half, r.startZ, r.endZ, 0.03, TAR); strip(t.centerX - t.width / 2, t.centerX + t.width / 2, t.startZ, t.endZ, 0.025, TAXI);
  for (const z of A.connectorZs) { strip(r.centerX + half, t.centerX - t.width / 2, z - 8, z + 8, 0.028, TAXI); strip(r.centerX + half + 1, A.apron.minX + 4, z - 0.12, z + 0.12, 0.05, YELLOW, 1.2); for (const d of [6, 6.7]) strip(r.centerX + half + d, r.centerX + half + d + 0.35, z - 8, z + 8, 0.05, YELLOW, 1.2); }
  for (let z = r.startZ + 50; z < r.endZ - 50; z += 30) strip(r.centerX - 0.5, r.centerX + 0.5, z, z + 18, 0.045, PAINT, 1.5);
  for (const s of [-1, 1]) strip(r.centerX + s * (half - 1) - 0.4, r.centerX + s * (half - 1) + 0.4, r.startZ, r.endZ, 0.045, PAINT, 1.5);
  const flat = (cx: number, z: number, text: string, size: number, dir: number) => { const k = cells.at(cx, z).solid; k.size = 2; neonText(k, (u, v, o): P3 => [cx + u * dir, Y + 0.05 + Math.max(0, o), z - v * dir], text, 0, 0, size, 0.004, PAINT); k.size = 0; };
  for (const [z, d, text] of [[r.startZ, 1, '18R'], [r.endZ, -1, '36L']] as const) {
    for (let i = 0; i < 12; i++) { const x = r.centerX - half + 3.2 + i * 2.6 + (i > 5 ? 1.4 : 0); strip(x, x + 1.5, Math.min(z + d * 3, z + d * 21), Math.max(z + d * 3, z + d * 21), 0.045, PAINT, 1.5); }
    flat(r.centerX, d > 0 ? z + 26 : z - 26, text, 11, -d);
    for (const s of [-1, 1]) for (const [q, w] of [[66, 2.6], [100, 5]] as const) strip(r.centerX + s * 7.5 - w / 2, r.centerX + s * 7.5 + w / 2, Math.min(z + d * q, z + d * (q + 18)), Math.max(z + d * q, z + d * (q + 18)), 0.045, PAINT, 1.5);
    for (let i = 0; i < 4; i++) { const z0 = z - d * (3 + i * 3.6), k = cells.at(r.centerX, z0).solid; for (const s of [-1, 1]) { const p: P3[] = [[r.centerX, Y + 0.035, z0], [r.centerX, Y + 0.035, z0 + d * 1.6], [r.centerX + s * half, Y + 0.035, z0 - d * 5.4], [r.centerX + s * half, Y + 0.035, z0 - d * 7]]; if (s * d > 0) p.reverse(); k.quad(p[3], p[2], p[1], p[0], YELLOW, YELLOW, 2); } }
    for (let i = 0; i < 9; i++) lamp(r.centerX - half + i * 4.5, z - d * 0.6, 0x3bff6a);
  }
  strip(t.centerX - 0.14, t.centerX + 0.14, t.startZ, t.endZ, 0.045, YELLOW, 1.2);
  for (let z = r.startZ + 15; z < r.endZ; z += 30) for (const s of [-1, 1]) { lamp(r.centerX + s * (half + 1.6), z, 0xfff3d0); lamp(t.centerX + s * (t.width / 2 + 0.8), z, 0x4a8dff); }
  for (const [i, g] of A.commercialGates.entries()) {
    const d = g.halfD + 1.4, x0 = g.airlinerX - 25, x1 = g.airlinerX + 29;
    strip(-957, g.airlinerX + 21, g.airlinerZ - 0.16, g.airlinerZ + 0.16, 0.03, YELLOW, 1.2); strip(g.airlinerX + 14.2, g.airlinerX + 14.8, g.airlinerZ - 3, g.airlinerZ + 3, 0.032, YELLOW, 1.2);
    for (const s of [-1, 1]) strip(x0, x1, g.airlinerZ + s * d - 0.17, g.airlinerZ + s * d + 0.17, 0.03, RED, 1.2); strip(x0, x0 + 0.34, g.airlinerZ - d, g.airlinerZ + d, 0.03, RED, 1.2);
    const k = cells.at(g.airlinerX - 30, g.airlinerZ).solid; k.size = 2; neonText(k, (u, v, o): P3 => [g.airlinerX - 28 - v, Y + 0.036 + Math.max(0, o), g.airlinerZ - 7 - u], g.gateLabel, 0, 0, 4, 0.004, GATE_COLORS[i]); k.size = 0;
  }
  for (const s of [-1, 1]) strip(-858 + s * 3.4 - 0.08, -858 + s * 3.4 + 0.08, -600, -424, 0.03, PAINT, 1.2);
  for (let z = -598; z < -424; z += 7) strip(-858.06, -857.94, z, z + 3.5, 0.03, PAINT, 1.2);
}

/** Lit yellow and black boards beside the taxiways. */
function sign(k: Kits, x: number, z: number, text: string, red: boolean): void {
  const w = text.length * 0.52 + 0.5; pad(k.solid, x - 0.12, Y + 0.3, z - w / 2, x + 0.12, Y + 1.25, z + w / 2, red ? RED : YELLOW, 0.03); for (const v of [-w / 2 + 0.2, w / 2 - 0.2]) k.solid.round(x, Y, z + v, 0.05, 0.05, 0.32, DARK, 6);
  for (const s of [-1, 1]) neonText(red ? k.glow : k.solid, (u, v, o) => [x + s * (0.12 + o), v, z - s * u], text, 0, Y + 0.5, 0.55, 0.02, red ? 0xffffff : INK);
}

/** Baggage hall beside the terminal, open towards the planes. */
function baggageHall(standing: Cells): void {
  const k = standing.at(-836, -516), s = k.solid, wall = 0xf7f7f2, blue = 0x2f6f95;
  for (const z of [-534, -498]) s.box(-842.2, Y, z - 0.19, -830.1, Y + 4.5, z + 0.19, wall); s.box(-842.3, Y + 4.4, -534.4, -830, Y + 4.75, -497.6, blue, 0xdfe5e5); s.box(-842.22, Y, -518.6, -841.78, Y + 4.4, -513.4, wall); s.box(-842.2, Y + 3.4, -534, -841.8, Y + 4.4, -498, wall); s.box(-842.1, Y + 0.02, -534, -830, Y + 0.04, -498, 0xc4c8c8);
  for (const z of [-526, -516, -506]) { k.glow.box(-840, Y + 4.3, z - 0.2, -832, Y + 4.38, z + 0.2, 0xf4f9ff); k.pool.halo(-836, Y + 0.05, z, 6, 0xcfe0ff); }
  for (const [i, z] of [[1, -506.36], [2, -526.36]] as const) {
    pad(s, -837.8, Y, z - 0.69, -830.2, Y + 0.5, z + 0.69, STEEL, 0.04); s.box(-837.7, Y + 0.5, z - 0.6, -830.2, Y + 0.56, z + 0.6, INK); for (const q of [-1, 1]) s.box(-837.8, Y + 0.5, z + q * 0.64 - 0.04, -830.2, Y + 0.7, z + q * 0.64 + 0.04, i > 1 ? 0xffc42e : 0xff7a5c);
    for (const d of [-4.2, 4.2]) { s.round(-842.7, Y, z + d, 0.13, 0.13, 1.1, YELLOW, 10); s.round(-842.7, Y + 0.7, z + d, 0.135, 0.135, 0.2, INK, 10); }
    for (const q of [-1, 1]) s.box(-841.8, Y + 0.04, z + 2.85 + q * 0.95 - 0.06, -834.6, Y + 0.05, z + 2.85 + q * 0.95 + 0.06, YELLOW);
    pad(s, -842.34, Y + 3.55, z - 2.3, -842.2, Y + 4.25, z + 2.3, i > 1 ? 0xffc42e : 0xff7a5c, 0.04); neonText(s, (u, v, o) => [-842.34 - o, v, z + u], `BAGGAGE ${i}`, 0, Y + 3.7, 0.4, 0.02, INK);
  }
  drawProp(k, 'airport_luggage_pile', -832, Y, -515.6, 1.2); drawProp(k, 'airport_luggage_pile', -839.4, Y, -517.6, 0.3);
}

/** The front of the terminal: a paved kerb for dropping off, and the car park across the road. */
function paveForecourt(ground: Cells): void {
  const { terminal: t } = A, z0 = t.minZ - 3, z1 = t.maxZ + 3, size = 2, n = Math.round((z1 - z0) / size), step = (z1 - z0) / n, pale = [0xe4ded0, 0xd9d2c2, 0xece7db], low = 0.05;
  for (let i = 0; i < n; i++) {
    const a = z0 + i * step, b = a + step, s = ground.at(-782, a).solid;
    s.size = 9;
    for (const [j, x] of [-786.1, -784, -782].entries()) { const e = j === 2 ? -781 : x + (j ? 2 : 2.1); s.quad([x, Y + 0.02, b], [e, Y + 0.02, b], [e, Y + 0.02, a], [x, Y + 0.02, a], j === 2 ? 0xe8b93a : pale[(i * 2 + j * 3 + (i >> 2)) % 3]); }
    s.quad([-781, Y + 0.02, b], [-779.4, low, b], [-779.4, low, a], [-781, Y + 0.02, a], i % 2 ? 0xbdb6a7 : 0xb3ac9d);
    s.size = 0;
  }
  const lot = { x0: -764.4, x1: -751, z0: z0 - 4, z1: z1 + 60 }, m = Math.round((lot.z1 - lot.z0) / 20);
  for (let i = 0; i < m; i++) {
    const a = lot.z0 + ((lot.z1 - lot.z0) * i) / m, b = lot.z0 + ((lot.z1 - lot.z0) * (i + 1)) / m, s = ground.at(-757, (a + b) / 2).solid, flat = (x0: number, x1: number, p: number, q: number, y: number, c: number, far = 9) => s.quad([x0, y, q], [x1, y, q], [x1, y, p], [x0, y, p], c, c, far);
    flat(lot.x0, lot.x1, a, b, 0.03, 0x5c6168);
    for (const x of [lot.x0, lot.x1 - 0.3]) s.box(x, 0, a, x + 0.3, 0.16, b, 0xd6cfc0);
    // Bays either side of the row the parked cars stand in.
    for (const x of [-759.2, -755.8]) flat(x - 0.07, x + 0.07, a, b, 0.045, 0xf3efe4, 2);
    for (let z = Math.ceil(a / 6.6) * 6.6; z < b; z += 6.6) flat(-759.2, -755.8, z - 0.07, z + 0.07, 0.045, 0xf3efe4, 2);
  }
}

/** Everything on the airfield that never moves. */
export function raiseAirfield(ground: Cells, standing: Cells): void {
  paveForecourt(ground);
  const put = (x: number, z: number, yaw: number, draw: (k: Kits) => void) => { const k = standing.at(x, z); within(k, pose(x, Y, z, yaw), () => draw(k)); };
  layMarkings(ground, standing);
  A.commercialGates.forEach((g, i) => put(g.jetbridgeX, g.jetbridgeZ, 0, (k) => drawJetbridge(k, g.gateLabel, GATE_COLORS[i])));
  const jets = [LIVERIES.jet, LIVERIES.rose, LIVERIES.mint], hops = [LIVERIES.hopper, LIVERIES.lagoon]; let j = 0, h = 0;
  for (const p of A.parkedAircraft) put(p.x, p.z, p.yaw, (k) => (p.kind === 'aviation_bizjet' ? drawBizjet(k, jets[j++ % 3]) : drawTurboprop(k, hops[h++ % 2])));
  for (const g of A.groundSupport) put(g.x, g.z, g.yaw, (k) => (g.kind === 'aviation_fuel_truck' ? drawFuelTruck(k) : drawBoardingStairs(k)));
  for (const p of A.parkedAircraft) for (const [u, v] of [[-5.6, 0], [1.2, 2], [1.2, -2]]) put(p.x + u, p.z + v, 0, (k) => { k.solid.hexa([[-0.18, 0, 0.32], [0.18, 0, 0.32], [0.18, 0, -0.32], [-0.18, 0, -0.32]], [[-0.04, 0.2, 0.32], [0.04, 0.2, 0.32], [0.04, 0.2, -0.32], [-0.04, 0.2, -0.32]], YELLOW); });
  baggageHall(standing);
  // Helicopter pad.
  const { x, z, radius: r } = A.helipad, k = standing.at(x, z), m = k.solid; m.size = 9; m.round(x, Y - 0.1, z, r, r, 0.14, 0x3f6d86, 40); m.size = 0;
  for (let i = 0; i < 40; i++) { const a = (i / 40) * 6.2832, b = ((i + 1) / 40) * 6.2832, p = (q: number, d: number): P3 => [x + Math.sin(q) * d, Y + 0.05, z + Math.cos(q) * d]; m.quad(p(a, r - 0.5), p(b, r - 0.5), p(b, r - 1), p(a, r - 1), YELLOW, YELLOW, 2); if (i % 5 === 0) k.glow.round(x + Math.sin(a) * (r - 0.2), Y + 0.04, z + Math.cos(a) * (r - 0.2), 0.1, 0.07, 0.08, 0x3bff6a, 6); }
  for (const s of [-1, 1]) m.box(x + s * 2.4 - 0.5, Y + 0.03, z - 3.4, x + s * 2.4 + 0.5, Y + 0.055, z + 3.4, PAINT); m.box(x - 2.4, Y + 0.03, z - 0.5, x + 2.4, Y + 0.055, z + 0.5, PAINT);
  put(A.windsock.x, A.windsock.z, 0.4, (q) => { drawWindsock(q, 6.5); for (let i = 0; i < 10; i++) { const a = (i / 10) * 6.2832; q.solid.box(Math.sin(a) * 6 - 0.5, 0, Math.cos(a) * 6 - 0.5, Math.sin(a) * 6 + 0.5, 0.12, Math.cos(a) * 6 + 0.5, PAINT); } });
  put(x + 11.2, z - 8.5, 0.4, (q) => drawWindsock(q, 5));
  // Fence towards the town, with staffed gates.
  const fx = A.fenceX, level = () => Y;
  for (const [a, b] of [[-636, -569], [-551, -532], [-428, -417], [-399, -391], [-346, -299], [-281, -144]]) for (let s = a; s < b; s += 9) { const e = Math.min(b, s + 9), q = standing.at(fx, s); wireFence(q, fx, s, fx, e, level, 3.1, 0xbfc9cc); for (const o of [-0.12, 0, 0.12]) q.solid.rod([fx + o, Y + 3.25, s], [fx + o, Y + 3.25, e], 0.018, 0x8a9499, 4); }
  for (const gz of A.gateZs) {
    const q = standing.at(fx, gz), g = q.solid, x0 = -786.2, x1 = -782.6, z0 = gz - 12.2, z1 = gz - 9.4;
    pad(g, x0, Y, z0, x1, Y + 1.05, z1, 0x2f6f95, 0.04); for (const [u, v] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) g.box(u - 0.1, Y + 1, v - 0.1, u + 0.1, Y + 2.75, v + 0.1, WHITE); q.glass.box(x0 + 0.05, Y + 1.05, z0 + 0.05, x1 - 0.05, Y + 2.7, z1 - 0.05, 0x3f7386); pad(g, x0 - 0.5, Y + 2.7, z0 - 0.5, x1 + 0.5, Y + 3.05, z1 + 0.5, WHITE, 0.08); q.glow.box(x0 - 0.52, Y + 2.8, z0, x0 - 0.5, Y + 2.92, z1, 0xffc42e); q.glow.box(x1 + 0.5, Y + 2.8, z0, x1 + 0.52, Y + 2.92, z1, 0xffc42e);
    for (const [o, d] of [[-8.6, 1], [8.6, -1]]) { pad(g, fx - 0.25, Y, gz + o - 0.25, fx + 0.25, Y + 1.1, gz + o + 0.25, YELLOW, 0.05); for (let i = 0; i < 7; i++) { const u = (i / 7) * 7.4, w = ((i + 1) / 7) * 7.4, c = Math.cos(1.15), n = Math.sin(1.15); g.rod([fx, Y + 1 + u * n, gz + o + d * u * c], [fx, Y + 1 + w * n, gz + o + d * w * c], 0.06, i % 2 ? RED : PAINT, 6); } }
  }
  for (const [u, v] of [[-848, -604], [-816, -400], [-868, -404], [-816, -290], [-868, -212], [-868, -300]]) floodMast(standing.at(u, v), u, Y, v, 13);
  A.connectorZs.forEach((c, i) => { sign(standing.at(-998, c - 10.5), -998, c - 10.5, i % 2 ? '36L-18R' : '18R-36L', true); sign(standing.at(-957.5, c - 11), -957.5, c - 11, `A${i + 1}`, false); });
  for (const s of [0, 1, 2, 3]) { const u = A.runway.centerX - 26 - s * 2.4, q = standing.at(u, -230); pad(q.solid, u - 0.5, Y + 0.25, -230.35, u + 0.5, Y + 0.7, -229.65, 0xff7a3b, 0.06); q.glow.box(u - 0.36, Y + 0.36, -229.64, u + 0.36, Y + 0.6, -229.6, s < 2 ? 0xffffff : 0xff3b3b); }
  for (const [u, v, a] of [[-783.6, -492, 0.25], [-783.6, -468, -0.2], [-783.6, -508, 0.15]]) drawProp(standing.at(u, v), 'hotel_luggage_cart', u, Y, v, a);
}
