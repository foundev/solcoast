import { describe, expect, it } from 'vitest';
import { SPEED_TRAPS } from '../src/systems/worldActivities';
import {
  EXPRESSWAY,
  EXPRESSWAY_MEDIANS,
  TOWN,
  TOWN_TURNAROUNDS,
  createCityBlueprint,
  isOnCityBlockSidewalk,
  isOnEstateSidewalk,
  isPointOnRoad,
} from '../src/world/cityData';
import { buildSidewalkGraph } from '../src/world/sidewalkGraph';
import type { RoadSegment } from '../src/world/types';

const blueprint = createCityBlueprint();
const roads = blueprint.roads.filter((r) => !r.isBridge);

/** The tarmac of one road, end to end. */
const rectOf = (r: RoadSegment) => {
  const h = r.width / 2, upright = r.x1 === r.x2;
  return {
    minX: Math.min(r.x1, r.x2) - (upright ? h : 0),
    maxX: Math.max(r.x1, r.x2) + (upright ? h : 0),
    minZ: Math.min(r.z1, r.z2) - (upright ? 0 : h),
    maxZ: Math.max(r.z1, r.z2) + (upright ? 0 : h),
  };
};
const nameOf = (r: RoadSegment) => `road (${r.x1}, ${r.z1}) to (${r.x2}, ${r.z2})`;
const onMedian = (x: number, z: number) =>
  Math.abs(x - EXPRESSWAY.centerX) <= 1 && EXPRESSWAY_MEDIANS.some(([a, b]) => z >= a && z <= b);

describe('Roads lead somewhere', () => {
  it('has no wall, fence, building, tree or pole standing on the tarmac', () => {
    const solids = [
      ...blueprint.colliders.map((c) => ({ minX: c.minX, maxX: c.maxX, minZ: c.minZ, maxZ: c.maxZ })),
      ...blueprint.propObbs.map((o) => {
        const c = Math.abs(Math.cos(o.rotY)), s = Math.abs(Math.sin(o.rotY));
        const w = o.halfW * c + o.halfD * s, d = o.halfW * s + o.halfD * c;
        return { minX: o.cx - w, maxX: o.cx + w, minZ: o.cz - d, maxZ: o.cz + d };
      }),
    ];
    const slack = 0.6; // kerbside things may lean over the edge
    const blocked: string[] = [];
    for (const r of roads) {
      const q = rectOf(r);
      for (const s of solids) {
        if (s.maxX <= q.minX + slack || s.minX >= q.maxX - slack || s.maxZ <= q.minZ + slack || s.minZ >= q.maxZ - slack) continue;
        const x = (s.minX + s.maxX) / 2, z = (s.minZ + s.maxZ) / 2;
        if (onMedian(x, z)) continue;
        if (Math.hypot(x - TOWN.culDeSac.x, z - TOWN.culDeSac.bulbZ) < 0.1) continue; // planted island of the cul-de-sac
        blocked.push(`${nameOf(r)}: solid at (${x.toFixed(1)}, ${z.toFixed(1)})`);
      }
    }
    expect(blocked).toEqual([]);
  });

  it('ends every road at another road or a turning circle', () => {
    const loose: string[] = [];
    for (const r of roads) {
      for (const [x, z] of [[r.x1, r.z1], [r.x2, r.z2]]) {
        if (blueprint.roads.some((o) => o !== r && isPointOnRoad(x, z, [o]))) continue;
        if (TOWN_TURNAROUNDS.some((t) => Math.hypot(t.x - x, t.z - z) < 1)) continue;
        if (z === 258) continue; // the quay road runs out onto open concrete
        if (r.width === 9 && (z === -985 || z === -1030)) continue; // gravel lanes stop beside the last trailer
        loose.push(`${nameOf(r)} stops at (${x}, ${z})`);
      }
    }
    expect(loose).toEqual([]);
  });

  it('keeps raised pavements off the carriageway', () => {
    const over: string[] = [];
    for (const r of roads) {
      const q = rectOf(r);
      for (let x = q.minX + 0.05; x < q.maxX; x += 1) {
        for (let z = q.minZ + 0.05; z < q.maxZ; z += 1) {
          if (isOnEstateSidewalk(x, z) || isOnCityBlockSidewalk(x, z)) over.push(`${nameOf(r)} at (${x.toFixed(1)}, ${z.toFixed(1)})`);
        }
      }
    }
    expect(over.slice(0, 5)).toEqual([]);
  });

  it('keeps every traffic route on tarmac', () => {
    const nodes = blueprint.trafficNodes, off: string[] = [];
    for (const a of nodes) {
      for (const id of a.neighbors) {
        const b = nodes[id], n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 2);
        for (let i = 0; i <= n; i++) {
          const x = a.x + ((b.x - a.x) * i) / n, z = a.z + ((b.z - a.z) * i) / n;
          if (isPointOnRoad(x, z, blueprint.roads, 1)) continue;
          off.push(`(${a.x}, ${a.z}) to (${b.x}, ${b.z})`);
          break;
        }
      }
    }
    expect(off).toEqual([]);
  });

  it('stands speed cameras beside the road and walkers clear of the expressway lanes', () => {
    for (const t of SPEED_TRAPS) {
      const x = t.x + t.camera[0], z = t.z + t.camera[1];
      expect(isPointOnRoad(x, z, blueprint.roads, t.camera[0] === 0 ? 0 : 0.3), `${t.id} camera`).toBe(false);
      expect(Math.hypot(...t.camera), `${t.id} camera is near its trap`).toBeLessThan(27);
    }
    const graph = buildSidewalkGraph(blueprint);
    for (const e of graph.edges) {
      const a = graph.nodes[e.fromNode], b = graph.nodes[e.toNode];
      const crosses = Math.min(a.x, b.x) < EXPRESSWAY.centerX + EXPRESSWAY.halfWidth && Math.max(a.x, b.x) > EXPRESSWAY.centerX - EXPRESSWAY.halfWidth;
      expect(crosses && a.z < EXPRESSWAY.startZ - 8 && b.z < EXPRESSWAY.startZ - 8, `walkway at z ${a.z}`).toBe(false);
    }
  });
});
