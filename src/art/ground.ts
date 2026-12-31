import { AIRFIELD_LAYOUT, CAUSEWAY, EMERALD_CAUSEWAY, EXPRESSWAY, EXPRESSWAY_MEDIANS, GROVE_BRIDGE, ISLAND_LINK_BRIDGE, MAINLAND_BOUNDS, NORTH_CAUSEWAY, PELICAN_CAUSEWAY, PELICAN_EMERALD_BRIDGE, SEAWALL_HEIGHT, SOUTH_PIER, TOWN, TOWN_TURNAROUNDS, avenueHalfWidth, getBeachHeight, getDistrictAt, getGroundHeight, getShorelineX, getStuntRampLift, getTerrainHeight, isDeepWater, isOnEstateSidewalk } from '../world/cityData';
import { NORTH_DRIVE } from '../world/arenaSite';
import type { CityBlueprint } from '../world/types';
import { type Kits, type P3, newKits, seeded } from './meshKit';
import { neighborhoodOf } from './neighborhoods';
import { type Rect, buildBlock, buildRoad } from './street';

const SAND = 0xf3dfb4, WET = 0xd9c094, STONE = 0xc9bfae, WHITE = 0xf3efe4;

/** Everything fixed in place, sorted into 90 m squares so far-off squares can be drawn simply. */
export class Cells {
  readonly all = new Map<string, { kits: Kits; x: number; z: number }>();

  static centre(x: number, z: number): readonly [number, number] {
    return [Math.floor((x + 740) / 90) * 90 - 695, Math.floor((z + 740) / 90) * 90 - 695];
  }

  at(x: number, z: number): Kits {
    const [cx, cz] = Cells.centre(x, z), key = `${cx},${cz}`;
    let c = this.all.get(key);
    if (!c) this.all.set(key, (c = { kits: newKits(), x: cx, z: cz }));
    return c.kits;
  }
}

/** Ground level without stunt ramps. */
export const groundAt = (x: number, z: number): number => getGroundHeight(x, z) - getStuntRampLift(x, z);
export const landAt = (x: number, z: number): number => (x > -784 && x < 157 && z < 192 ? getTerrainHeight(x, z) : groundAt(x, z));
export const areaAt = (x: number, z: number) => neighborhoodOf(getDistrictAt(x, z).id);

type Inside = (x: number, z: number) => boolean;

/** Fills an area with smooth edges. `skirt` slopes the edge down into the sea. */
export function fill(cells: Cells, r: Rect, step: number, inside: Inside, height: (x: number, z: number) => number, color: (x: number, z: number) => number, skirt?: { out: number; color: number }): void {
  const cross = (a: readonly [number, number], b: readonly [number, number]): readonly [number, number] => {
    let lo = 0, hi = 1;
    for (let i = 0; i < 6; i++) { const m = (lo + hi) / 2; if (inside(a[0] + (b[0] - a[0]) * m, a[1] + (b[1] - a[1]) * m)) lo = m; else hi = m; }
    return [a[0] + (b[0] - a[0]) * lo, a[1] + (b[1] - a[1]) * lo];
  };
  for (let z = r.z0; z < r.z1; z += step) for (let x = r.x0; x < r.x1; x += step) {
    const x1 = Math.min(r.x1, x + step), z1 = Math.min(r.z1, z + step), c = [[x, z1], [x1, z1], [x1, z], [x, z]] as const, on = c.map((p) => inside(p[0], p[1]));
    const count = +on[0] + +on[1] + +on[2] + +on[3];
    if (!count) continue;
    const k = cells.at(x + step / 2, z + step / 2).solid, up = (p: readonly [number, number]): P3 => [p[0], height(p[0], p[1]), p[1]], tone = color((x + x1) / 2, (z + z1) / 2);
    if (count === 4) { k.quad(up(c[0]), up(c[1]), up(c[2]), up(c[3]), tone, tone, 9); continue; }
    const ring: (readonly [number, number])[] = [];
    let leave: readonly [number, number] | null = null, enter: readonly [number, number] | null = null;
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      if (on[i]) ring.push(c[i]);
      if (on[i] && !on[j]) ring.push((leave = cross(c[i], c[j])));
      if (!on[i] && on[j]) ring.push((enter = cross(c[j], c[i])));
    }
    k.size = 9;
    k.poly(ring.map(up), tone);
    if (skirt && leave && enter) {
      const a = up(leave), b = up(enter), dx = b[0] - a[0], dz = b[2] - a[2], l = Math.hypot(dx, dz) || 1, ox = (-dz / l) * skirt.out, oz = (dx / l) * skirt.out;
      // The foot is wider than the top, so neighbouring pieces close up round a bend in the shore.
      const wx = (dx / l) * skirt.out * 0.6, wz = (dz / l) * skirt.out * 0.6;
      k.quad([a[0] + ox - wx, -2.6, a[2] + oz - wz], [b[0] + ox + wx, -2.6, b[2] + oz + wz], b, a, skirt.color);
    }
    k.size = 0;
  }
}

/** Land outside the street grid: islands, airfield, docks, the northern plain and the seafront. */
function layLand(cells: Cells): void {
  const land: Inside = (x, z) => !isDeepWater(x, z);
  const inland = (d: number): Inside => (x, z) => land(x, z) && [[d, 0], [-d, 0], [0, d], [0, -d], [d * 0.7, d * 0.7], [-d * 0.7, d * 0.7], [d * 0.7, -d * 0.7], [-d * 0.7, -d * 0.7]].every(([a, b]) => land(x + a, z + b));
  const lawn = (x: number, z: number) => areaAt(x, z).ground;
  // Islands: a sandy beach all the way round and gardens inside.
  for (const r of [{ x0: 240, x1: 416, z0: -464, z1: -306 }, { x0: 450, x1: 620, z0: -464, z1: -306 }, { x0: 240, x1: 362, z0: -278, z1: -122 }, { x0: 450, x1: 620, z0: -278, z1: -122 }]) {
    const base = groundAt((r.x0 + r.x1) / 2 + 8, (r.z0 + r.z1) / 2 + 12), flat = () => base, dry: Inside = (x, z) => land(x, z) && Math.abs(groundAt(x, z) - base) < 0.02;
    fill(cells, r, 4, dry, flat, () => SAND, { out: 7, color: WET });
    fill(cells, r, 4, (x, z) => dry(x, z) && inland(9)(x, z), () => base + 0.03, lawn);
  }
  // Docks and airfield: concrete to a stone wall.
  fill(cells, { x0: -632, x1: -330, z0: 192, z1: 294 }, 4, land, () => 0.35, (x, z) => (seeded(`${x >> 3},${z >> 3}`)() < 0.5 ? 0x9b9c98 : 0x939490), { out: 0.4, color: 0x8a8780 });
  const a = AIRFIELD_LAYOUT.apron;
  fill(cells, { x0: -1108, x1: -784, z0: -648, z1: -132 }, 6, land, () => 0.25, (x, z) => (x > a.minX && x < a.maxX + 30 && z > a.minZ && z < a.maxZ ? (Math.floor(x / 12) + Math.floor(z / 12)) % 2 ? 0xb4b6b4 : 0xadafad : (Math.floor(x / 12) + Math.floor(z / 24)) % 2 ? 0x86ab5e : 0x7fa458), { out: 3, color: STONE });
  // Verges round the edge of the street grid, then the northern plain.
  const edge = { out: 0.4, color: STONE }, m = MAINLAND_BOUNDS;
  fill(cells, { x0: -790, x1: -748, z0: -748, z1: 192 }, 6, land, landAt, (x) => (x < -757 ? 0x9da96a : 0xb9ad98), edge);
  fill(cells, { x0: -748, x1: 156, z0: 168, z1: 194 }, 4, land, landAt, (x, z) => (z > 189 ? STONE : (Math.floor(x / 4) + Math.floor(z / 4)) % 2 ? 0xe9d9c3 : 0xdccab1), edge);
  fill(cells, { x0: 148, x1: 158, z0: -748, z1: -188 }, 4, land, landAt, (x, z) => (x > 153 ? STONE : (Math.floor(x / 4) + Math.floor(z / 4)) % 2 ? 0xf7f3ea : 0xd8e6e2), edge);
  fill(cells, { x0: 148, x1: 154, z0: -188, z1: 168 }, 4, land, landAt, () => 0xe9d9c3);
  fill(cells, { x0: -790, x1: 158, z0: m.minZ - 2, z1: -748 }, 9, (x, z) => land(x, z) && !(z > TOWN.boulevardZ && Math.abs(x - EXPRESSWAY.centerX) < EXPRESSWAY.halfWidth - 0.1), landAt, (x, z) => (z < TOWN.estatesRect.maxZ + 4 && z > TOWN.estatesRect.minZ ? ((Math.floor(x / 9) + Math.floor(z / 9)) % 2 ? 0x7fae52 : 0x78a74d) : (Math.floor(x / 27) * 7 + Math.floor(z / 27) * 5) % 3 ? 0xb3b46a : 0xa9ab60), edge);
}

/** Beach, boardwalk and sea walls. */
function layShore(cells: Cells): void {
  for (let z = -186; z < 192; z += 3) for (let x = 165.5; x < 226; x += 3) {
    const k = cells.at(x, z).solid, x1 = x + 3, z1 = Math.min(192, z + 3), h = (p: number, q: number): P3 => [p, getBeachHeight(p, q), q], d = getShorelineX(z) - x;
    const r = seeded(`b${x}${z}`)();
    k.quad(h(x, z1), h(x1, z1), h(x1, z), h(x, z), d < 3 ? 0xcfb184 : d < 8 ? 0xe4cc9c : r < 0.33 ? SAND : r < 0.66 ? 0xf1dbaf : 0xf4e1b8, undefined, 9);
  }
  for (let z = -188; z < 188; z += 0.42) {
    const k = cells.at(158, z).solid, r = seeded(`p${z.toFixed(2)}`)();
    k.quad([152, 0.14, z + 0.39], [165.6, 0.14, z + 0.39], [165.6, 0.14, z], [152, 0.14, z], r < 0.3 ? 0xc89c66 : r < 0.6 ? 0xb98c57 : r < 0.85 ? 0xd2a873 : 0xad8250);
  }
  for (let z = -188; z < 188; z += 9) { const k = cells.at(158, z + 4).solid; k.box(152, -0.6, z, 165.5, 0.1, z + 9, 0x6f5637); for (const x of [152.1, 165.4]) k.box(x - 0.09, 0.1, z, x + 0.09, 0.2, z + 9, 0xefe6d2); }
  // Low walls along the harbour, the north bay and round the northern plain.
  const wall = (x0: number, z0: number, x1: number, z1: number) => { const long = Math.max(x1 - x0, z1 - z0), n = Math.ceil(long / 9), sx = x1 - x0 > z1 - z0 ? (x1 - x0) / n : 0, sz = sx ? 0 : (z1 - z0) / n; for (let i = 0; i < n; i++) { const a = x0 + sx * i, b = z0 + sz * i; cells.at(a + sx / 2, b + sz / 2).solid.box(a, -0.4, b, sx ? a + sx - 0.05 : x1, SEAWALL_HEIGHT, sz ? b + sz - 0.05 : z1, i % 2 ? 0xe6ddcb : 0xdcd2be); } };
  for (const [a, b] of [[-788, -621], [-339, -79.5], [-70.5, -19.5], [-10.5, 40.5], [49.5, 156]]) wall(a, 191.6, b, 193);
  wall(154.6, -1420, 156.1, -390); wall(154.6, -370, 156.1, -212);
  wall(-788, -1420.4, 156, -1419);
}

/** Tar for every street, following the hills. */
function layStreets(cells: Cells, map: CityBlueprint): void {
  const half = map.roadWidth / 2, xs = map.avenueXs, zs = map.streetZs, drape = getTerrainHeight;
  const draped = (x: number, z: number, make: (k: Kits) => void) => { const k = cells.at(x, z); k.solid.drape = drape; k.solid.size = 9; make(k); k.solid.drape = null; k.solid.size = 0; };
  xs.forEach((x, i) => {
    for (let j = -1; j < zs.length; j++) {
      const z0 = j < 0 ? zs[0] - half : zs[j] - half, z1 = j < 0 ? zs[0] - half : j + 1 < zs.length ? zs[j + 1] - half : zs[j] + half;
      if (z1 <= z0) continue;
      const wide = x === EXPRESSWAY.centerX && z0 < EXPRESSWAY.startZ - half - 1;
      if (wide) continue;
      const mid = (z0 + z1) / 2, n = areaAt(x + (i ? -12 : 12), mid);
      draped(x, mid, (k) => buildRoad(k, { x0: x - half, x1: x + half, z0, z1 }, 'z', zs.map((s) => [s - half, s + half] as const), 0.02, n.tar));
    }
  });
  for (const z of zs) for (let i = 0; i + 1 < xs.length; i++) {
    const n = areaAt((xs[i] + xs[i + 1]) / 2, z + (z > 100 ? -12 : 12)), [a, b] = [xs[i], xs[i + 1]].map((x) => ({ x, half: avenueHalfWidth(x, z) })), tuck = (s: { half: number }) => (s.half > half ? 0.4 : 0); // under the edge of the higher expressway
    draped((a.x + b.x) / 2, z, (k) => buildRoad(k, { x0: a.x + a.half - tuck(a), x1: b.x - b.half + tuck(b), z0: z - half, z1: z + half }, 'x', [a, b].map((s) => [s.x - s.half, s.x + s.half] as const), 0.02, n.tar));
  }
  for (let i = 0; i + 1 < xs.length; i++) for (let j = 0; j + 1 < zs.length; j++) {
    const z = (zs[j] + zs[j + 1]) / 2, r = { x0: xs[i] + avenueHalfWidth(xs[i], z), x1: xs[i + 1] - avenueHalfWidth(xs[i + 1], z), z0: zs[j] + half, z1: zs[j + 1] - half }, x = (r.x0 + r.x1) / 2;
    draped(x, z, (k) => { k.solid.size = 0; buildBlock(k, r, map.sidewalkWidth, areaAt(x, z), map.landscape.lawns.filter((l) => l.minX < r.x1 && l.maxX > r.x0 && l.minZ < r.z1 && l.maxZ > r.z0)); });
  }
}

const strip = (k: Kits, r: Rect, y: number, c: number) => k.solid.quad([r.x0, y, r.z1], [r.x1, y, r.z1], [r.x1, y, r.z0], [r.x0, y, r.z0], c, c, 9);

/** Roads beyond the grid: islands, docks, airport and the northern plain. */
function layOuterRoads(cells: Cells, map: CityBlueprint): void {
  const outer = map.roads.filter((r) => !r.isBridge && !(Math.min(r.x1, r.x2) >= -740 && Math.max(r.x1, r.x2) <= 140 && Math.min(r.z1, r.z2) >= -740 && Math.max(r.z1, r.z2) <= 160 && r.width === 16));
  outer.forEach((r, i) => {
    const along = r.x1 === r.x2 ? 'z' : 'x', half = r.width / 2, a0 = Math.min(along === 'z' ? r.z1 : r.x1, along === 'z' ? r.z2 : r.x2), a1 = Math.max(along === 'z' ? r.z1 : r.x1, along === 'z' ? r.z2 : r.x2), mid = along === 'z' ? r.x1 : r.z1;
    if (r.width >= EXPRESSWAY.width) return layExpressway(cells, mid, a0, Math.min(a1, EXPRESSWAY.startZ - 7.6), [...map.streetZs, NORTH_DRIVE]);
    // Gravel lies lowest, so the lanes that meet the boulevard or cross the expressway pass under the tar.
    const gravel = r.width === 9 && r.z1 > TOWN.boulevardZ - 1, lift = gravel ? 0.03 + (i % 3) * 0.004 : 0.065 + (i % 9) * 0.004, tar = gravel ? 0xc6b48c : areaAt(r.x1, r.z1).tar;
    const cuts = outer.filter((o) => (o.x1 === o.x2) !== (along === 'z')).map((o) => { const c = along === 'z' ? o.z1 : o.x1, lo = Math.min(along === 'z' ? o.x1 : o.z1, along === 'z' ? o.x2 : o.z2), hi = Math.max(along === 'z' ? o.x1 : o.z1, along === 'z' ? o.x2 : o.z2); return mid > lo - 9 && mid < hi + 9 ? ([c - o.width / 2, c + o.width / 2] as const) : null; }).filter((c) => c !== null);
    for (let s = a0; s < a1; s += 30) {
      const e = Math.min(a1, s + 30), first = s === a0 ? half : 0, last = e === a1 && !r.flush ? half : 0, m = (s + e) / 2, k = cells.at(along === 'z' ? mid : m, along === 'z' ? m : mid), base = landAt(along === 'z' ? mid : m, along === 'z' ? m : mid);
      const rect = along === 'z' ? { x0: mid - half, x1: mid + half, z0: s - first, z1: e + last } : { x0: s - first, x1: e + last, z0: mid - half, z1: mid + half };
      if (gravel || r.width < 12) strip(k, rect, base + lift, tar);
      else { k.solid.drape = () => base; buildRoad(k, rect, along, cuts, lift, tar); k.solid.drape = null; }
    }
  });
  for (const t of TOWN_TURNAROUNDS) cells.at(t.x, t.z).solid.round(t.x, landAt(t.x, t.z) - 0.2, t.z, t.r, t.r, 0.302, areaAt(t.x, t.z).tar, 36);
  const { culDeSac: c } = TOWN, k = cells.at(c.x, c.bulbZ), y = landAt(c.x, c.bulbZ);
  k.solid.round(c.x, y, c.bulbZ, 2.6, 2.6, 0.24, 0xd8cdbb, 24); k.solid.round(c.x, y + 0.1, c.bulbZ, 2.3, 2.3, 0.18, 0x6fa84f, 24);
  // Raised footpaths through the estates.
  const { estatesRect: e } = TOWN;
  for (let x = -541; x < 122; x += 1.2) for (let z = e.minZ - 2; z < -1068; z += 1.2) if (isOnEstateSidewalk(x + 0.6, z + 0.6)) cells.at(x, z).solid.box(x + 0.02, 0.3, z + 0.02, x + 1.18, 0.35 + 0.12, z + 1.18, (Math.floor(x / 1.2) + Math.floor(z / 1.2)) % 2 ? 0xdcd2be : 0xd2c7b1);
}

/** Eight lanes with a planted median and coloured sound walls. */
function layExpressway(cells: Cells, x: number, z0: number, z1: number, streets: readonly number[]): void {
  const h = EXPRESSWAY.halfWidth;
  for (let z = z0; z < z1; z += 10) {
    const e = Math.min(z1, z + 10), k = cells.at(x, z + 5), y = (q: number) => landAt(x, q) + 0.05;
    const flat = (a: number, b: number, s: number, t: number, up: number, c: number) => k.solid.quad([a, y(t) + up, t], [b, y(t) + up, t], [b, y(s) + up, s], [a, y(s) + up, s], c, c, 9);
    flat(x - h, x + h, z, e, 0, 0x3f434a);
    // Paint stops for the city streets and for the boulevard at the far end.
    if (streets.some((s) => Math.abs(z + 5 - s) < 9) || z < TOWN.boulevardZ + 9) continue;
    for (const s of [-1, 1]) {
      flat(x + s * 1.5 - 0.08, x + s * 1.5 + 0.08, z, e, 0.012, 0xf0b93a); flat(x + s * 16 - 0.08, x + s * 16 + 0.08, z, e, 0.012, WHITE);
      for (const l of [5, 8.6, 12.2]) flat(x + s * l - 0.07, x + s * l + 0.07, z + 1, Math.min(e, z + 5), 0.012, WHITE);
    }
  }
  for (const [m0, m1] of EXPRESSWAY_MEDIANS) {
    if (m0 < z0 || m1 > z1) continue;
    const n = Math.ceil((m1 - m0) / 10), step = (m1 - m0) / n;
    for (let i = 0; i < n; i++) {
      const z = m0 + i * step, e = z + step, k = cells.at(x, (z + e) / 2), g = landAt(x, (z + e) / 2) + 0.05;
      k.solid.box(x - 0.9, g - 0.4, z, x + 0.9, g + 0.85, e, 0xd9d3c6, 0x6fa84f);
      if (m0 > -740) for (const s of [-1, 1]) {
        const w = x + s * 19.5;
        k.solid.box(w - 0.25, g - 1.2, z + 0.2, w + 0.25, g + 3.1, e - 0.2, [0xf08a6b, 0x3fa79f, 0xf6c04a, 0xe9e2d2][Math.abs(Math.round(z / 10)) % 4]);
        k.solid.box(w - 0.4, g - 1.2, z - 0.25, w + 0.4, g + 3.4, z + 0.25, 0xf3ede0);
      }
    }
  }
}

/** Arched road bridges, each a run of short deck pieces on piers with a railing. */
function layBridges(cells: Cells): void {
  const spans = [
    { along: 'x', s: CAUSEWAY.startX, e: CAUSEWAY.endX, c: CAUSEWAY.centerZ, h: CAUSEWAY.halfWidth, rail: 0xffffff, deck: 0xe9d9c3 },
    { along: 'x', s: NORTH_CAUSEWAY.startX, e: NORTH_CAUSEWAY.endX, c: NORTH_CAUSEWAY.centerZ, h: NORTH_CAUSEWAY.halfWidth, rail: 0x5fc6c0, deck: 0xf2eee4 },
    { along: 'x', s: EMERALD_CAUSEWAY.startX, e: EMERALD_CAUSEWAY.endX, c: EMERALD_CAUSEWAY.centerZ, h: EMERALD_CAUSEWAY.halfWidth, rail: 0xe0ad3e, deck: 0xfaf1dc },
    { along: 'x', s: PELICAN_CAUSEWAY.startX, e: PELICAN_CAUSEWAY.endX, c: PELICAN_CAUSEWAY.centerZ, h: PELICAN_CAUSEWAY.halfWidth, rail: 0xd8533f, deck: 0xd9cdb6 },
    { along: 'z', s: ISLAND_LINK_BRIDGE.startZ, e: ISLAND_LINK_BRIDGE.endZ, c: ISLAND_LINK_BRIDGE.centerX, h: ISLAND_LINK_BRIDGE.halfWidth, rail: 0xffffff, deck: 0xe9d9c3 },
    { along: 'z', s: PELICAN_EMERALD_BRIDGE.startZ, e: PELICAN_EMERALD_BRIDGE.endZ, c: PELICAN_EMERALD_BRIDGE.centerX, h: PELICAN_EMERALD_BRIDGE.halfWidth, rail: 0xf08a6b, deck: 0xd9cdb6 },
  ] as const;
  for (const b of spans) {
    const at = (s: number, o: number, y: number): P3 => (b.along === 'x' ? [s, y, b.c + o] : [b.c - o, y, s]), n = Math.round((b.e - b.s) / 2), step = (b.e - b.s) / n, h = (s: number) => (b.along === 'x' ? groundAt(Math.min(b.e, Math.max(b.s, s)), b.c) : groundAt(b.c, Math.min(b.e, Math.max(b.s, s))));
    for (let i = 0; i < n; i++) {
      const s = b.s + i * step, e = s + step, p = at((s + e) / 2, 0, 0), k = cells.at(p[0], p[2]).solid, y0 = h(s), y1 = h(e);
      const piece = (o0: number, o1: number, up: number, down: number, c: number, top = c) => k.hexa([at(s, o1, y0 - down), at(e, o1, y1 - down), at(e, o0, y1 - down), at(s, o0, y0 - down)], [at(s, o1, y0 + up), at(e, o1, y1 + up), at(e, o0, y1 + up), at(s, o0, y0 + up)], c, top);
      k.size = 9;
      piece(-b.h + 1.3, b.h - 1.3, 0.015, 0.7, 0xb9b2a4, 0x4a4f57);
      for (const o of [-1, 1]) { piece(o < 0 ? -b.h - 0.3 : b.h - 1.3, o < 0 ? -b.h + 1.3 : b.h + 0.3, 0.16, 1.15, b.deck); k.size = 2; piece(o * b.h - 0.07, o * b.h + 0.07, 1.12, -1.0, b.rail); piece(o * b.h - 0.04, o * b.h + 0.04, 0.68, -0.62, b.rail); k.size = 9; }
      k.size = 2;
      for (const o of [-0.14, 0.14]) piece(o - 0.055, o + 0.055, 0.03, 0, 0xf0b93a);
      if (i % 3 === 0) for (const o of [-1, 1]) { const c = at(s, o * b.h, 0); k.box(c[0] - 0.09, y0 + 0.1, c[2] - 0.09, c[0] + 0.09, y0 + 1.2, c[2] + 0.09, b.rail); }
      k.size = 0;
      if (i % 9 === 4 && y0 > 1.2) for (const o of [-0.55, 0.55]) { const c = at(s, o * b.h, 0); k.round(c[0], -3, c[2], 0.85, 0.7, y0 + 2.3, b.deck, 14); }
      if (i % 9 === 4 && y0 > 1.2) { const c = at(s, 0, 0), w = b.along === 'x' ? 0.8 : b.h * 0.85, d = b.along === 'x' ? b.h * 0.85 : 0.8; k.box(c[0] - w, y0 - 1.5, c[2] - d, c[0] + w, y0 - 0.65, c[2] + d, b.deck); }
    }
  }
}

/** Fishing pier, marina docks and the park footbridge: planks on posts. */
function layPiers(cells: Cells): void {
  const planks = [0xb08a5e, 0xa27c51, 0xbd9669, 0x96714a], P = SOUTH_PIER;
  for (let x = P.startX; x < P.endX; x += 0.5) {
    const k = cells.at(x, P.centerZ).solid, y = groundAt(x + 0.25, P.centerZ), z0 = P.centerZ - P.halfWidth, z1 = P.centerZ + P.halfWidth;
    k.size = 9; k.box(x, y - 0.16, z0, x + 0.47, y, z1, planks[Math.floor(seeded(`pier${x}`)() * 4)]); k.size = 0;
    if (x % 6 === 0 && x > P.rampEndX) for (const z of [z0 + 0.5, z1 - 0.5]) k.round(x, -4, z, 0.24, 0.22, y + 4, 0x6f5637, 10);
    if (x % 3 === 0) for (const z of [z0 + 0.12, z1 - 0.12]) { k.box(x - 0.07, y, z - 0.07, x + 0.07, y + 1.15, z + 0.07, 0xf4efe2); if (x + 3 <= P.endX) { const e = groundAt(x + 3, P.centerZ); for (const h of [1.12, 0.6]) k.rod([x, y + h, z], [x + 3, e + h, z], 0.045, 0xf4efe2, 6); } }
  }
  for (let z = P.centerZ - P.halfWidth; z < P.centerZ + P.halfWidth; z += 2.8) { const k = cells.at(P.endX, z).solid, y = P.deckY; k.box(P.endX - 0.15, y, z - 0.07, P.endX, y + 1.15, z + 0.07, 0xf4efe2); k.rod([P.endX - 0.08, y + 1.12, z], [P.endX - 0.08, y + 1.12, z + 2.8], 0.045, 0xf4efe2, 6); }
  for (const x of [-75, -15, 45]) for (let z = 187; z < 240; z += 0.5) {
    const k = cells.at(x, z).solid, y = groundAt(x, z + 0.25);
    k.size = 9; k.box(x - 4.5, y - 0.16, z, x + 4.5, y, z + 0.46, planks[Math.floor(seeded(`dock${x}${z}`)() * 4)]); k.size = 0;
    if (z % 6 === 0 && z > 194) for (const s of [-4.3, 4.3]) { k.round(x + s, -4, z, 0.2, 0.2, y + 5, 0x7b5f3e, 10); k.round(x + s, y + 1, z, 0.23, 0.05, 0.22, 0xf4efe2, 10); }
  }
  const g = GROVE_BRIDGE;
  for (let x = g.centerX - g.halfSpanX; x < g.centerX + g.halfSpanX; x += 0.41) {
    const k = cells.at(x, g.centerZ).solid, y = groundAt(x + 0.2, g.centerZ);
    k.box(x, y - 0.12, g.centerZ - g.halfWidthZ - 0.2, x + 0.37, y, g.centerZ + g.halfWidthZ + 0.2, 0xc4683f);
    for (const s of [-1, 1]) { const z = g.centerZ + s * (g.halfWidthZ + 0.1), e = groundAt(Math.min(g.centerX + g.halfSpanX, x + 0.61), g.centerZ); k.rod([x, y + 1, z], [x + 0.42, e + 1, z], 0.06, 0xd8533f, 6); if (Math.round((x - g.centerX) / 0.41) % 3 === 0) k.box(x - 0.05, y, z - 0.05, x + 0.05, y + 1, z + 0.05, 0xd8533f); }
  }
}

export function layGround(cells: Cells, map: CityBlueprint): void {
  layLand(cells);
  layShore(cells);
  layStreets(cells, map);
  layOuterRoads(cells, map);
  layBridges(cells);
  layPiers(cells);
}
