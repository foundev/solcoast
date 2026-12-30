import { describe, expect, it } from 'vitest';
import { DEFAULT_VEHICLES } from '../src/entities/vehicle';
import { MISSIONS } from '../src/systems/missions';
import { createCityBlueprint, isDeepWater, isPointOnRoad } from '../src/world/cityData';
import { INTERIORS } from '../src/world/interiors';
import { subtractRects } from '../src/world/landscaping';

const blueprint = createCityBlueprint();
const { lawns, trees, shrubs } = blueprint.landscape;

describe('street planting', () => {
  it('cuts holes out of a rectangle without losing or overlapping any ground', () => {
    const parts = subtractRects({ minX: 0, maxX: 10, minZ: 0, maxZ: 10 }, [
      { minX: 2, maxX: 4, minZ: 3, maxZ: 6 },
      { minX: 3, maxX: 12, minZ: 5, maxZ: 7 },
    ]);
    for (let x = 0.25; x < 10; x += 0.5) {
      for (let z = 0.25; z < 10; z += 0.5) {
        const inHole = (x > 2 && x < 4 && z > 3 && z < 6) || (x > 3 && z > 5 && z < 7);
        const covers = parts.filter((p) => x > p.minX && x < p.maxX && z > p.minZ && z < p.maxZ).length;
        expect(covers, `(${x}, ${z})`).toBe(inHole ? 0 : 1);
      }
    }
  });

  it('keeps lawns off the roads and out of the sea', () => {
    expect(lawns.length).toBeGreaterThan(500);
    for (const r of lawns) {
      for (const x of [r.minX, (r.minX + r.maxX) / 2, r.maxX]) {
        for (const z of [r.minZ, (r.minZ + r.maxZ) / 2, r.maxZ]) {
          expect(isPointOnRoad(x, z, blueprint.roads), `lawn on road at ${x}, ${z}`).toBe(false);
          expect(isDeepWater(x, z), `lawn in water at ${x}, ${z}`).toBe(false);
        }
      }
    }
  });

  it('never plants a tree or shrub on a road, in water or inside a building', () => {
    expect(trees.length).toBeGreaterThan(1000);
    for (const p of [...trees, ...shrubs]) {
      expect(isPointOnRoad(p.x, p.z, blueprint.roads), `${p.species} on road at ${p.x}, ${p.z}`).toBe(false);
      expect(isDeepWater(p.x, p.z), `${p.species} in water at ${p.x}, ${p.z}`).toBe(false);
      const inside = blueprint.colliders.some((c) => p.x > c.minX && p.x < c.maxX && p.z > c.minZ && p.z < c.maxZ);
      expect(inside, `${p.species} inside a wall at ${p.x}, ${p.z}`).toBe(false);
    }
  });

  it('leaves room to stand at every door, mission stop and parked vehicle', () => {
    const spots = [
      ...INTERIORS.map((v) => ({ what: v.id, x: v.entranceX, z: v.entranceZ, room: 1.6 })),
      ...MISSIONS.flatMap((m) => [
        { what: `${m.id} start`, x: m.startX, z: m.startZ, room: 1.6 },
        ...m.steps.map((step) => ({ what: `${m.id}: ${step.label}`, x: step.x, z: step.z, room: 1.2 })),
      ]),
      ...DEFAULT_VEHICLES.map((v) => ({ what: v.id, x: v.spawnX, z: v.spawnZ, room: 2.6 })),
    ];
    for (const s of spots) {
      const nearest = Math.min(...trees.map((t) => Math.hypot(t.x - s.x, t.z - s.z)));
      expect(nearest, `tree blocks ${s.what} at ${s.x}, ${s.z}`).toBeGreaterThan(s.room);
    }
  });
});
