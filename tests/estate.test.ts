import { describe, expect, it } from 'vitest';
import { resolveCircleAABB } from '../src/core/math';
import { createInitialPlayerState, stepPlayerOnFoot, type FootMoveInput } from '../src/entities/player';
import {
  ESTATE_DOORS,
  ESTATE_FLOOR_Y,
  ESTATE_HOUSES,
  ESTATE_LOOT,
  ESTATE_LOTS,
  ESTATE_SIDEWALK_Y,
  ESTATE_STEP_Y,
  ESTATE_VARIANT_BLOCKS,
  FENCE_PAYOUT_RATE,
  FENCE_SPEC,
  createCityBlueprint,
  estateLocalToWorld,
  getGroundHeight,
  isDeepWater,
  isOnEstateSidewalk,
  isPointOnRoad,
  setEstateDoorColliderOpen,
} from '../src/world/cityData';
import {
  createDuffleState,
  dropDuffleOnDowned,
  duffleFaceValue,
  dufflePayout,
  sellDuffleToFence,
  stealEstateLoot,
} from '../src/systems/duffle';
import { MissionManager } from '../src/systems/missions';
import { parseAndValidateSaveData, serializeWorldState } from '../src/systems/persistence';

const blueprint = createCityBlueprint();
const TOWN_Y = 0.35;

function pointHitsCollider(x: number, z: number, radius: number): boolean {
  for (const box of blueprint.colliders) {
    if (resolveCircleAABB(x, z, radius, box).hit) return true;
  }
  return false;
}

function walkToward(
  startX: number,
  startZ: number,
  dirX: number,
  dirZ: number,
  maxSteps: number,
): { x: number; z: number; y: number; steps: number } {
  const player = createInitialPlayerState(null);
  player.x = startX;
  player.z = startZ;
  player.y = getGroundHeight(startX, startZ);
  player.grounded = true;
  const yaw = Math.atan2(dirX, -dirZ);
  const input: FootMoveInput = { forward: 1, right: 0, sprint: false, jump: false, cameraYaw: yaw };
  let steps = 0;
  for (let i = 0; i < maxSteps; i++) {
    stepPlayerOnFoot(player, input, 1 / 60, blueprint.colliders, [], [], [], blueprint.propObbs);
    steps++;
  }
  return { x: player.x, z: player.z, y: player.y, steps };
}

describe('Palmetto Estates enterable mansions', () => {
  it('gives every lot a front door and a garage door with clear, dry triggers off the road', () => {
    expect(ESTATE_DOORS.length).toBe(ESTATE_LOTS.length * 3);
    for (const door of ESTATE_DOORS) {
      expect(door.collider, `${door.id} collider registered`).not.toBeNull();
      expect(isDeepWater(door.triggerX, door.triggerZ), `${door.id} trigger in water`).toBe(false);
      expect(
        isPointOnRoad(door.triggerX, door.triggerZ, blueprint.roads),
        `${door.id} trigger on road`,
      ).toBe(false);
      expect(
        pointHitsCollider(door.triggerX, door.triggerZ, 0.45),
        `${door.id} trigger blocked by a collider`,
      ).toBe(false);
    }
    // One of each kind per lot
    for (let i = 0; i < ESTATE_LOTS.length; i++) {
      const mine = ESTATE_DOORS.filter((d) => d.lotIndex === i);
      expect(mine.map((d) => d.kind).sort()).toEqual(['back', 'front', 'garage']);
    }
  });

  it('blocks the doorway when the leaf is closed and clears it when opened', () => {
    const door = ESTATE_DOORS.find((d) => d.kind === 'front')!;
    const lot = ESTATE_LOTS[door.lotIndex];
    const house = ESTATE_HOUSES[door.lotIndex];
    const local = house.doors.find((d) => d.kind === 'front')!;
    const atDoor = estateLocalToWorld(lot, local.cx, local.cz);
    try {
      expect(pointHitsCollider(atDoor.x, atDoor.z, 0.34), 'closed front leaf must block').toBe(true);
      setEstateDoorColliderOpen(door, true);
      expect(pointHitsCollider(atDoor.x, atDoor.z, 0.34), 'open front leaf must clear the doorway').toBe(false);
    } finally {
      setEstateDoorColliderOpen(door, false);
    }
    const garage = ESTATE_DOORS.find((d) => d.kind === 'garage')!;
    const glocal = ESTATE_HOUSES[garage.lotIndex].doors.find((d) => d.kind === 'garage')!;
    const gLot = ESTATE_LOTS[garage.lotIndex];
    const atGarage = estateLocalToWorld(gLot, glocal.cx, glocal.cz);
    try {
      expect(pointHitsCollider(atGarage.x, atGarage.z, 0.34), 'closed garage door must block').toBe(true);
      setEstateDoorColliderOpen(garage, true);
      expect(pointHitsCollider(atGarage.x, atGarage.z, 0.34), 'open garage door must clear the opening').toBe(false);
    } finally {
      setEstateDoorColliderOpen(garage, false);
    }
  });

  it('lets the player walk up the porch steps and through the front door into the foyer (every lot)', () => {
    for (let i = 0; i < ESTATE_LOTS.length; i++) {
      const lot = ESTATE_LOTS[i];
      const house = ESTATE_HOUSES[i];
      const front = house.doors.find((d) => d.kind === 'front')!;
      const door = ESTATE_DOORS.find((d) => d.lotIndex === i && d.kind === 'front')!;
      const f = lot.facing;
      // Outside the porch, on the front walk
      const start = estateLocalToWorld(lot, front.cx, front.cz + 6.0);
      // Phase 1 (door closed): must reach the porch without the steps blocking
      const toPorch = walkToward(start.x, start.z, 0, -f, 150);
      const porchLocalZ = (toPorch.z - lot.z) * f;
      expect(
        porchLocalZ,
        `lot ${i} ${house.address}: steps blocked the walk to the porch (localZ=${porchLocalZ.toFixed(2)}, doorZ=${front.cz})`,
      ).toBeLessThan(front.cz + 3.2);
      expect(toPorch.y, `lot ${i}: porch height`).toBeCloseTo(TOWN_Y + ESTATE_FLOOR_Y, 1);
      // Phase 2 (door open): must cross the threshold into the foyer
      try {
        setEstateDoorColliderOpen(door, true);
        const inside = walkToward(start.x, start.z, 0, -f, 220);
        const insideLocalZ = (inside.z - lot.z) * f;
        expect(
          insideLocalZ,
          `lot ${i} ${house.address}: could not enter through the front door`,
        ).toBeLessThan(front.cz - 1.6);
        expect(inside.y, `lot ${i}: interior floor height`).toBeCloseTo(TOWN_Y + ESTATE_FLOOR_Y, 1);
      } finally {
        setEstateDoorColliderOpen(door, false);
      }
    }
  });

  it('lets the player walk in and out of the back door onto the pool patio (every lot)', () => {
    for (let i = 0; i < ESTATE_LOTS.length; i++) {
      const lot = ESTATE_LOTS[i];
      const house = ESTATE_HOUSES[i];
      const back = house.doors.find((d) => d.kind === 'back')!;
      const door = ESTATE_DOORS.find((d) => d.lotIndex === i && d.kind === 'back')!;
      const [M] = ESTATE_VARIANT_BLOCKS[lot.variant];
      const mz0 = M.z - M.d / 2;
      expect(back.cz).toBeCloseTo(mz0, 3);
      const f = lot.facing;
      // Outside on the patio side, heading into the dining room (+local Z)
      const start = estateLocalToWorld(lot, back.cx, back.cz - 1.7);
      // Closed: the leaf blocks at the back wall
      const blocked = walkToward(start.x, start.z, 0, f, 150);
      const blockedLocalZ = (blocked.z - lot.z) * f;
      expect(
        blockedLocalZ,
        `lot ${i} ${house.address}: closed back door did not block`,
      ).toBeLessThan(mz0 + 0.4);
      // Open: walk straight into the dining room
      try {
        setEstateDoorColliderOpen(door, true);
        const inside = walkToward(start.x, start.z, 0, f, 220);
        const insideLocalZ = (inside.z - lot.z) * f;
        expect(
          insideLocalZ,
          `lot ${i} ${house.address}: could not enter through the back door`,
        ).toBeGreaterThan(mz0 + 1.4);
        expect(inside.y, `lot ${i}: dining floor height`).toBeCloseTo(TOWN_Y + ESTATE_FLOOR_Y, 1);
      } finally {
        setEstateDoorColliderOpen(door, false);
      }
    }
  });

  it('lets the player walk (and the path stay clear) into every garage', () => {
    for (let i = 0; i < ESTATE_LOTS.length; i++) {
      const lot = ESTATE_LOTS[i];
      const house = ESTATE_HOUSES[i];
      const garDoorLocal = house.doors.find((d) => d.kind === 'garage')!;
      const door = ESTATE_DOORS.find((d) => d.lotIndex === i && d.kind === 'garage')!;
      const f = lot.facing;
      const start = estateLocalToWorld(lot, garDoorLocal.cx, garDoorLocal.cz + 3.2);
      try {
        setEstateDoorColliderOpen(door, true);
        const inside = walkToward(start.x, start.z, 0, -f, 200);
        const insideLocalZ = (inside.z - lot.z) * f;
        expect(
          insideLocalZ,
          `lot ${i} ${house.address}: could not enter the garage`,
        ).toBeLessThan(garDoorLocal.cz - 1.4);
      } finally {
        setEstateDoorColliderOpen(door, false);
      }
    }
  });

  it('keeps every room centre and doorway gap walkable', () => {
    for (let i = 0; i < ESTATE_LOTS.length; i++) {
      const lot = ESTATE_LOTS[i];
      const house = ESTATE_HOUSES[i];
      const [M, W, G] = ESTATE_VARIANT_BLOCKS[lot.variant];
      const mz1 = M.z + M.d / 2;
      const splitZ = M.z + 0.8;
      const centers: Array<[string, number, number]> = [
        ['foyer', M.x, mz1 - 2.2],
        ['living', M.x - 4.5, splitZ + 1.15],
        ['den', M.x + 4.6, splitZ + 1.8],
        ['dining', M.x - 2.2, splitZ - 3.4],
        ['kitchen', M.x + 2.4, splitZ - 3.6],
        ['garage', G.x, G.z],
      ];
      if (lot.variant !== 2) centers.push(['wing suite', W.x, W.z + 1.2]);
      else centers.push(['wing vestibule', W.x, W.z + 2.2]);
      for (const [name, lx, lz] of centers) {
        const w = estateLocalToWorld(lot, lx, lz);
        expect(
          pointHitsCollider(w.x, w.z, 0.34),
          `lot ${i} ${house.address}: ${name} centre blocked`,
        ).toBe(false);
      }
      // Doorway gaps: partition gaps + inter-room doors
      const gaps: Array<[string, number, number]> = [
        ['living-foyer', M.x - 2.6, splitZ + 4.3],
        ['foyer-den', M.x + 2.6, splitZ + 4.3],
        ['living-dining', M.x - 3.4, splitZ],
        ['den-kitchen', M.x + 3.6, splitZ],
        ['dining-kitchen', M.x + 1.2, M.z - M.d / 2 + 2.4],
        ['house-garage', M.x + M.w / 2, G.z],
      ];
      if (lot.variant !== 2) gaps.push(['house-wing', M.x - M.w / 2, W.z]);
      for (const [name, lx, lz] of gaps) {
        const w = estateLocalToWorld(lot, lx, lz);
        expect(
          pointHitsCollider(w.x, w.z, 0.34),
          `lot ${i} ${house.address}: doorway ${name} blocked`,
        ).toBe(false);
      }
    }
  });

  it('aligns ground physics with the visuals: sidewalks raised, lawns flush, floors and steps lifted', () => {
    // Estate sidewalk band sits exactly ESTATE_SIDEWALK_Y above the plateau
    expect(isOnEstateSidewalk(-300, -1165 + 7.2)).toBe(true);
    expect(getGroundHeight(-300, -1165 + 7.2)).toBeCloseTo(TOWN_Y + ESTATE_SIDEWALK_Y, 3);
    expect(getGroundHeight(-300, -1165)).toBeCloseTo(TOWN_Y, 3); // asphalt carries no raise
    for (let i = 0; i < ESTATE_LOTS.length; i++) {
      const lot = ESTATE_LOTS[i];
      const house = ESTATE_HOUSES[i];
      const [M] = ESTATE_VARIANT_BLOCKS[lot.variant];
      const front = house.doors.find((d) => d.kind === 'front')!;
      const inside = estateLocalToWorld(lot, M.x, M.z);
      expect(getGroundHeight(inside.x, inside.z), `lot ${i} interior floor`).toBeCloseTo(TOWN_Y + ESTATE_FLOOR_Y, 3);
      const porch = estateLocalToWorld(lot, front.cx, front.cz + 1.5);
      expect(getGroundHeight(porch.x, porch.z), `lot ${i} porch`).toBeCloseTo(TOWN_Y + ESTATE_FLOOR_Y, 3);
      const step = estateLocalToWorld(lot, front.cx, front.cz + 3.65);
      expect(getGroundHeight(step.x, step.z), `lot ${i} step`).toBeCloseTo(TOWN_Y + ESTATE_STEP_Y, 3);
      const lawn = estateLocalToWorld(lot, 19, 13);
      expect(getGroundHeight(lawn.x, lawn.z), `lot ${i} lawn flush`).toBeCloseTo(TOWN_Y, 3);
    }
  });

  it('stocks every house with reachable, uniquely-id loot that scales with wealth tier', () => {
    const ids = new Set<string>();
    const tierTotals: Record<number, number[]> = { 0: [], 1: [], 2: [] };
    for (let i = 0; i < ESTATE_LOTS.length; i++) {
      const house = ESTATE_HOUSES[i];
      const mine = ESTATE_LOOT.filter((l) => l.lotIndex === i);
      if (house.tier === 0) expect(mine.length, `lot ${i} tier0 loot count`).toBeGreaterThanOrEqual(5);
      if (house.tier === 1) expect(mine.length, `lot ${i} tier1 loot count`).toBeGreaterThanOrEqual(9);
      if (house.tier === 2) expect(mine.length, `lot ${i} tier2 loot count`).toBeGreaterThanOrEqual(12);
      expect(mine.length, `lot ${i} must have stealable loot`).toBeGreaterThan(0);
      tierTotals[house.tier].push(mine.reduce((s, l) => s + l.value, 0));
      for (const item of mine) {
        expect(ids.has(item.id), `duplicate loot id ${item.id}`).toBe(false);
        ids.add(item.id);
        expect(item.value).toBeGreaterThan(0);
        expect(isDeepWater(item.x, item.z), `${item.id} in water`).toBe(false);
        expect(isPointOnRoad(item.x, item.z, blueprint.roads), `${item.id} on road`).toBe(false);
        // Reachable: some stand spot ~1m from the item (any side) is clear
        let reachable = false;
        for (let a = 0; a < 8 && !reachable; a++) {
          const ang = (a / 8) * Math.PI * 2;
          const sx = item.x + Math.cos(ang) * 1.05;
          const sz = item.z + Math.sin(ang) * 1.05;
          if (!pointHitsCollider(sx, sz, 0.34)) reachable = true;
        }
        expect(reachable, `${item.id} (${item.label}) unreachable — every stand spot blocked`).toBe(true);
      }
    }
    expect(ESTATE_LOOT.length).toBe(ids.size);
    const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    expect(avg(tierTotals[2]), 'richest houses must hold the most loot value').toBeGreaterThan(avg(tierTotals[0]));
    expect(Math.max(...tierTotals[2])).toBeGreaterThan(Math.max(...tierTotals[0]));
  });

  it('places Marlowe the fence on dry, clear ground by the trailer-park office', () => {
    expect(isDeepWater(FENCE_SPEC.x, FENCE_SPEC.z)).toBe(false);
    expect(isPointOnRoad(FENCE_SPEC.x, FENCE_SPEC.z, blueprint.roads)).toBe(false);
    expect(pointHitsCollider(FENCE_SPEC.x, FENCE_SPEC.z, 0.6)).toBe(false);
    expect(getGroundHeight(FENCE_SPEC.x, FENCE_SPEC.z)).toBeCloseTo(TOWN_Y, 3);
  });
});

describe('Duffle burglary loop', () => {
  it('steals into the duffle, pays out at the fence rate, and cannot re-steal sold loot', () => {
    const state = createDuffleState();
    const rich = ESTATE_LOOT.filter((l) => ESTATE_HOUSES[l.lotIndex].tier === 2).slice(0, 3);
    expect(rich.length).toBe(3);
    for (const item of rich) {
      expect(stealEstateLoot(state, item)).not.toBeNull();
      expect(stealEstateLoot(state, item)).toBeNull();
    }
    const face = rich.reduce((s, l) => s + l.value, 0);
    expect(duffleFaceValue(state)).toBe(face);
    expect(dufflePayout(state)).toBe(Math.floor(face * FENCE_PAYOUT_RATE));
    const paid = sellDuffleToFence(state);
    expect(paid).toBe(Math.floor(face * FENCE_PAYOUT_RATE));
    expect(state.carriedIds.length).toBe(0);
    // Sold loot stays gone
    expect(stealEstateLoot(state, rich[0])).toBeNull();
  });

  it('returns carried loot to the houses when the player is knocked out, but keeps sold loot gone', () => {
    const state = createDuffleState();
    const [a, b] = ESTATE_LOOT.slice(0, 2);
    stealEstateLoot(state, a);
    sellDuffleToFence(state);
    stealEstateLoot(state, b);
    const returned = dropDuffleOnDowned(state);
    expect(returned).toEqual([b.id]);
    expect(state.takenIds.has(a.id)).toBe(true);
    expect(state.takenIds.has(b.id)).toBe(false);
    expect(stealEstateLoot(state, b)).not.toBeNull();
  });

  it('persists stolen and carried loot ids through strict save validation', () => {
    const player = createInitialPlayerState(null);
    player.x = -200;
    player.z = -1150;
    const missions = new MissionManager();
    const [a, b] = ESTATE_LOOT.slice(0, 2);
    const payload = serializeWorldState({
      cash: 5000,
      timeOfDayHours: 12,
      player,
      vehicles: [],
      missions,
      discoveredDistricts: new Set(['palmetto-estates']),
      stolenEstateLoot: [a.id, b.id],
      duffleLoot: [b.id],
    });
    const parsed = parseAndValidateSaveData(JSON.stringify(payload));
    expect(parsed).not.toBeNull();
    expect(parsed!.stolenEstateLoot).toEqual([a.id, b.id]);
    expect(parsed!.duffleLoot).toEqual([b.id]);
    // Injected/unknown ids and duffle items never stolen are filtered out
    const poisoned = parseAndValidateSaveData(
      JSON.stringify({
        ...payload,
        stolenEstateLoot: [a.id, 'loot-999-0', '__proto__', 42],
        duffleLoot: [a.id, b.id],
      }),
    );
    expect(poisoned).not.toBeNull();
    expect(poisoned!.stolenEstateLoot).toEqual([a.id]);
    expect(poisoned!.duffleLoot).toEqual([a.id]);
  });

  it('accepts saves in the north-plains town (z below the old -800 clamp)', () => {
    const player = createInitialPlayerState(null);
    player.x = -200;
    player.z = -1150;
    const payload = serializeWorldState({
      cash: 100,
      timeOfDayHours: 12,
      player,
      vehicles: [],
      missions: new MissionManager(),
      discoveredDistricts: new Set(['palmetto-estates']),
    });
    const parsed = parseAndValidateSaveData(JSON.stringify(payload));
    expect(parsed).not.toBeNull();
    expect(parsed!.player.z).toBe(-1150);
  });
});

import { CameraController } from '../src/systems/camera';
import { createVehicleConfigForModel, createVehicleState } from '../src/entities/vehicle';
import * as THREE from 'three';

describe('Estate interior camera', () => {
  function blockRect(lotIndex: number, blockIdx: number) {
    const lot = ESTATE_LOTS[lotIndex];
    const b = ESTATE_VARIANT_BLOCKS[lot.variant][blockIdx];
    const c = estateLocalToWorld(lot, b.x, b.z);
    return { minX: c.x - b.w / 2, maxX: c.x + b.w / 2, minZ: c.z - b.d / 2, maxZ: c.z + b.d / 2 };
  }

  it('keeps the on-foot camera inside the mansion shell at every orbit angle', () => {
    const lot = ESTATE_LOTS[0];
    const rect = blockRect(0, 0);
    const inside = estateLocalToWorld(lot, 0, 2);
    for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2, 0.7, 2.9]) {
      for (const pitch of [0.1, 0.5, 0.85]) {
        const player = createInitialPlayerState(null);
        player.x = inside.x;
        player.z = inside.z;
        player.y = getGroundHeight(inside.x, inside.z);
        const ctrl = new CameraController();
        ctrl.yaw = yaw;
        ctrl.pitch = pitch;
        const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 1000);
        for (let k = 0; k < 20; k++) ctrl.update(camera, 1 / 60, player, null, null);
        expect(camera.position.x, `yaw=${yaw} pitch=${pitch} camX outside shell`).toBeGreaterThanOrEqual(rect.minX + 0.3);
        expect(camera.position.x, `yaw=${yaw} pitch=${pitch} camX outside shell`).toBeLessThanOrEqual(rect.maxX - 0.3);
        expect(camera.position.z, `yaw=${yaw} pitch=${pitch} camZ outside shell`).toBeGreaterThanOrEqual(rect.minZ + 0.3);
        expect(camera.position.z, `yaw=${yaw} pitch=${pitch} camZ outside shell`).toBeLessThanOrEqual(rect.maxZ - 0.3);
        expect(camera.position.y).toBeLessThanOrEqual(player.y + 2.6);
      }
    }
  });

  it('keeps the chase camera inside the garage when the car is parked in it', () => {
    const lot = ESTATE_LOTS[0];
    const rect = blockRect(0, 2);
    const inside = estateLocalToWorld(lot, 14, 0.5);
    const car = createVehicleState(createVehicleConfigForModel('cam-probe', 'suv', inside.x, inside.z, 0));
    car.speed = 0;
    const player = createInitialPlayerState(null);
    const ctrl = new CameraController();
    ctrl.yaw = 0.9;
    ctrl.pitch = 0.3;
    const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 1000);
    for (let k = 0; k < 20; k++) ctrl.update(camera, 1 / 60, player, car, null);
    expect(camera.position.x).toBeGreaterThanOrEqual(rect.minX + 0.3);
    expect(camera.position.x).toBeLessThanOrEqual(rect.maxX - 0.3);
    expect(camera.position.z).toBeGreaterThanOrEqual(rect.minZ + 0.3);
    expect(camera.position.z).toBeLessThanOrEqual(rect.maxZ - 0.3);
  });

  it('does not clamp the camera outdoors', () => {
    const player = createInitialPlayerState(null);
    player.x = -488;
    player.z = -1160; // in the street in front of lot 0
    player.y = getGroundHeight(player.x, player.z);
    const ctrl = new CameraController();
    ctrl.yaw = 0;
    ctrl.pitch = 0.24;
    const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 1000);
    for (let k = 0; k < 20; k++) ctrl.update(camera, 1 / 60, player, null, null);
    const d = Math.hypot(camera.position.x - player.x, camera.position.z - player.z);
    expect(d).toBeGreaterThan(4.5);
  });
});
