import type { AABB, OBB2D } from '../core/math';
import type { BuildingSpec, DistrictId, RoadSegment } from './types';

export type TreeSpecies = 'oak' | 'poinciana';
export type ShrubSpecies = 'hibiscus' | 'hedge';

export interface PlantSpec<S extends string> {
  species: S;
  x: number;
  z: number;
  scale: number;
  yaw: number;
}

export interface LawnRect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** Lawns, shade trees and planting beds that fill the open ground around the buildings. */
export interface LandscapePlan {
  lawns: LawnRect[];
  trees: PlantSpec<TreeSpecies>[];
  shrubs: PlantSpec<ShrubSpecies>[];
}

export interface LandscapeInput {
  avenueXs: readonly number[];
  streetZs: readonly number[];
  roadWidth: number;
  buildings: readonly BuildingSpec[];
  colliders: readonly AABB[];
  propObbs: readonly OBB2D[];
  /** Ground that must stay as built: parks, plazas, car parks, yards. */
  reserved: readonly LawnRect[];
  districtAt: (x: number, z: number) => DistrictId;
  /** Ground inside the ring roads of the islands, planted like a city block with a sandy verge. */
  gardens: readonly LawnRect[];
  /** Open country and parkland dotted with trees. */
  groves: readonly GroveSpec[];
  roads: readonly RoadSegment[];
}

export interface GroveSpec {
  area: LawnRect;
  /** Distance between trees if none were blocked, in metres. */
  spacing: number;
  /** House plots, ponds and drives inside the area. */
  holes: readonly LawnRect[];
}

/** Width of paving kept along the kerb. Busy districts get a wide promenade, homes a normal pavement. */
const PAVED_EDGE: Partial<Record<DistrictId, number>> = {
  'ocean-drive': 8.4,
  'neon-strip': 8.4,
  'downtown-biscayne': 8.4,
  'midtown-medical': 5.6,
  'north-beach': 6.4,
  'wynwood-arts': 6.4,
};
const DEFAULT_PAVED_EDGE = 3.6;
const UNPLANTED = new Set<DistrictId>(['port-sol', 'sol-airfield']);
const BUILDING_APRON = 1.1;
const PATH_WIDTH = 3.0;
const MIN_LAWN = 1.6;
const GARDEN_VERGE = 2.6;
const ROAD_VERGE = 2.5;
/** Beside the expressway: room for the sound wall and the footpath behind it. */
const EXPRESSWAY_VERGE = 5.6;
const GROVE_ROAD_CLEARANCE = 5.5;

function rngFrom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const overlaps = (a: LawnRect, b: LawnRect): boolean =>
  a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ;

/** Splits `area` minus `holes` into as few axis-aligned rectangles as a simple sweep allows. */
export function subtractRects(area: LawnRect, holes: readonly LawnRect[]): LawnRect[] {
  const cut = holes.filter((h) => overlaps(area, h));
  const edges = (lo: number, hi: number, vals: number[]): number[] =>
    [...new Set([lo, hi, ...vals.filter((v) => v > lo && v < hi)])].sort((a, b) => a - b);
  const xs = edges(area.minX, area.maxX, cut.flatMap((h) => [h.minX, h.maxX]));
  const zs = edges(area.minZ, area.maxZ, cut.flatMap((h) => [h.minZ, h.maxZ]));

  const out: LawnRect[] = [];
  let open: LawnRect[] = [];
  for (let zi = 0; zi < zs.length - 1; zi++) {
    const row: LawnRect[] = [];
    const zm = (zs[zi] + zs[zi + 1]) * 0.5;
    for (let xi = 0; xi < xs.length - 1; xi++) {
      const xm = (xs[xi] + xs[xi + 1]) * 0.5;
      if (cut.some((h) => xm > h.minX && xm < h.maxX && zm > h.minZ && zm < h.maxZ)) continue;
      const last = row[row.length - 1];
      if (last && last.maxX === xs[xi]) last.maxX = xs[xi + 1];
      else row.push({ minX: xs[xi], maxX: xs[xi + 1], minZ: zs[zi], maxZ: zs[zi + 1] });
    }
    // Extend rectangles from the row above that have the same width.
    open = row.map((r) => {
      const above = open.find((o) => o.minX === r.minX && o.maxX === r.maxX && o.maxZ === r.minZ);
      if (!above) {
        out.push(r);
        return r;
      }
      above.maxZ = r.maxZ;
      return above;
    });
  }
  return out;
}

export function planLandscape(input: LandscapeInput): LandscapePlan {
  const lawns: LawnRect[] = [];
  const trees: PlantSpec<TreeSpecies>[] = [];
  const shrubs: PlantSpec<ShrubSpecies>[] = [];
  const half = input.roadWidth * 0.5 + 0.4;

  for (let bx = 0; bx < input.avenueXs.length - 1; bx++) {
    for (let bz = 0; bz < input.streetZs.length - 1; bz++) {
      const slab: LawnRect = {
        minX: input.avenueXs[bx] + half,
        maxX: input.avenueXs[bx + 1] - half,
        minZ: input.streetZs[bz] + half,
        maxZ: input.streetZs[bz + 1] - half,
      };
      const district = input.districtAt((slab.minX + slab.maxX) * 0.5, (slab.minZ + slab.maxZ) * 0.5);
      if (UNPLANTED.has(district)) continue;
      plantBlock(slab, PAVED_EDGE[district] ?? DEFAULT_PAVED_EDGE, rngFrom(bx * 7919 + bz * 104729 + 17));
    }
  }
  input.gardens.forEach((slab, i) => plantBlock(slab, GARDEN_VERGE, rngFrom(i * 6151 + 41)));
  input.groves.forEach((grove, i) => plantGrove(grove, rngFrom(i * 3571 + 97)));
  return { lawns, trees, shrubs };

  function plantGrove(grove: GroveSpec, rng: () => number): void {
    const { area, spacing } = grove;
    for (let x = area.minX; x < area.maxX; x += spacing) {
      for (let z = area.minZ; z < area.maxZ; z += spacing) {
        const px = x + rng() * spacing;
        const pz = z + rng() * spacing;
        const roll = rng();
        const scale = 0.85 + rng() * 0.6;
        const yaw = rng() * Math.PI * 2;
        if (roll > 0.72 || px > area.maxX || pz > area.maxZ) continue;
        if (grove.holes.some((h) => px > h.minX && px < h.maxX && pz > h.minZ && pz < h.maxZ)) continue;
        if (input.roads.some((r) => distanceToRoad(r, px, pz) < r.width * 0.5 + GROVE_ROAD_CLEARANCE)) continue;
        if (input.colliders.some((c) => px > c.minX - 3 && px < c.maxX + 3 && pz > c.minZ - 3 && pz < c.maxZ + 3)) continue;
        if (input.propObbs.some((o) => Math.hypot(o.cx - px, o.cz - pz) < Math.max(o.halfW, o.halfD) + 3)) continue;
        trees.push({ species: roll < 0.12 ? 'poinciana' : 'oak', x: px, z: pz, scale, yaw });
      }
    }
  }

  function plantBlock(slab: LawnRect, edge: number, rng: () => number): void {
    const cx = (slab.minX + slab.maxX) * 0.5;
    const cz = (slab.minZ + slab.maxZ) * 0.5;
    const garden: LawnRect = {
      minX: slab.minX + edge,
      maxX: slab.maxX - edge,
      minZ: slab.minZ + edge,
      maxZ: slab.maxZ - edge,
    };

    const homes = input.buildings.filter((b) => b.x > slab.minX && b.x < slab.maxX && b.z > slab.minZ && b.z < slab.maxZ);
    const holes: LawnRect[] = input.reserved.filter((r) => overlaps(r, slab)).map((r) => ({ ...r }));
    for (const b of homes) {
      const hw = b.width * 0.5 + BUILDING_APRON;
      const hd = b.depth * 0.5 + BUILDING_APRON;
      holes.push({ minX: b.x - hw, maxX: b.x + hw, minZ: b.z - hd, maxZ: b.z + hd });
      // One path from each street-facing side out to the pavement.
      const p = PATH_WIDTH * 0.5;
      if (b.z - cz > 0) holes.push({ minX: b.x - p, maxX: b.x + p, minZ: b.z, maxZ: slab.maxZ });
      else holes.push({ minX: b.x - p, maxX: b.x + p, minZ: slab.minZ, maxZ: b.z });
      if (b.x - cx > 0) holes.push({ minX: b.x, maxX: slab.maxX, minZ: b.z - p, maxZ: b.z + p });
      else holes.push({ minX: slab.minX, maxX: b.x, minZ: b.z - p, maxZ: b.z + p });
    }
    // Most roads end where the block begins; the expressway is wider and has walls beside it.
    for (const r of input.roads) {
      const reach = r.width * 0.5 + (r.width > 20 ? EXPRESSWAY_VERGE : ROAD_VERGE);
      const strip: LawnRect = {
        minX: Math.min(r.x1, r.x2) - reach,
        maxX: Math.max(r.x1, r.x2) + reach,
        minZ: Math.min(r.z1, r.z2) - reach,
        maxZ: Math.max(r.z1, r.z2) + reach,
      };
      if (overlaps(strip, slab)) holes.push(strip);
    }
    for (const c of input.colliders) {
      if (!overlaps(c, slab)) continue;
      holes.push({ minX: c.minX - 0.6, maxX: c.maxX + 0.6, minZ: c.minZ - 0.6, maxZ: c.maxZ + 0.6 });
    }

    const blockLawns = subtractRects(garden, holes).filter(
      (r) => r.maxX - r.minX >= MIN_LAWN && r.maxZ - r.minZ >= MIN_LAWN,
    );
    lawns.push(...blockLawns);

    const props = input.propObbs.filter((o) => o.cx > slab.minX && o.cx < slab.maxX && o.cz > slab.minZ && o.cz < slab.maxZ);
    const clearOf = (x: number, z: number, pad: number): boolean =>
      props.every((o) => Math.hypot(o.cx - x, o.cz - z) > Math.max(o.halfW, o.halfD) + pad);

    // Shade trees: jittered grid over the lawns, never closer than 9 m to each other.
    const blockTrees: PlantSpec<TreeSpecies>[] = [];
    for (const r of blockLawns) {
      for (let x = r.minX + 1.4; x <= r.maxX - 1.4; x += 5.5) {
        for (let z = r.minZ + 1.4; z <= r.maxZ - 1.4; z += 5.5) {
          const px = Math.min(r.maxX - 1.2, x + rng() * 3);
          const pz = Math.min(r.maxZ - 1.2, z + rng() * 3);
          const roll = rng();
          const scale = 0.85 + rng() * 0.45;
          const yaw = rng() * Math.PI * 2;
          if (roll > 0.6 || !clearOf(px, pz, 2.6)) continue;
          if (homes.some((b) => Math.abs(px - b.x) < b.width * 0.5 + 2.9 && Math.abs(pz - b.z) < b.depth * 0.5 + 2.9)) continue;
          if (blockTrees.some((t) => Math.hypot(t.x - px, t.z - pz) < 9)) continue;
          blockTrees.push({ species: roll < 0.12 ? 'poinciana' : 'oak', x: px, z: pz, scale, yaw });
        }
      }
    }
    trees.push(...blockTrees);

    // Planting beds: shrubs in runs along each side of the buildings, where there is lawn to root in.
    for (const b of homes) {
      const hw = b.width * 0.5 + BUILDING_APRON + 0.7;
      const hd = b.depth * 0.5 + BUILDING_APRON + 0.7;
      const flowering = rng() < 0.45;
      const plantRun = (x0: number, z0: number, x1: number, z1: number) => {
        const n = Math.floor(Math.hypot(x1 - x0, z1 - z0) / 1.15);
        for (let i = 0; i <= n; i++) {
          const t = n === 0 ? 0 : i / n;
          const x = x0 + (x1 - x0) * t;
          const z = z0 + (z1 - z0) * t;
          const scale = 0.8 + rng() * 0.35;
          const yaw = rng() * Math.PI * 2;
          const rooted = blockLawns.some((r) => x > r.minX + 0.3 && x < r.maxX - 0.3 && z > r.minZ + 0.3 && z < r.maxZ - 0.3);
          if (!rooted || !clearOf(x, z, 0.7)) continue;
          shrubs.push({ species: flowering && i % 3 !== 0 ? 'hibiscus' : 'hedge', x, z, scale, yaw });
        }
      };
      plantRun(b.x - hw, b.z - hd, b.x + hw, b.z - hd);
      plantRun(b.x - hw, b.z + hd, b.x + hw, b.z + hd);
      plantRun(b.x - hw, b.z - hd, b.x - hw, b.z + hd);
      plantRun(b.x + hw, b.z - hd, b.x + hw, b.z + hd);
    }
  }
}

function distanceToRoad(r: RoadSegment, x: number, z: number): number {
  const dx = r.x2 - r.x1;
  const dz = r.z2 - r.z1;
  const t = Math.max(0, Math.min(1, ((x - r.x1) * dx + (z - r.z1) * dz) / Math.max(1e-6, dx * dx + dz * dz)));
  return Math.hypot(r.x1 + dx * t - x, r.z1 + dz * t - z);
}
