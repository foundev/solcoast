import { describe, expect, it } from 'vitest';
import { resolveCircleAABB } from '../src/core/math';
import { createTrafficCars, getOrBuildLaneGraph, relocateTrafficCarAway } from '../src/entities/traffic';
import {
  createVehicleConfigForModel,
  createVehicleState,
  stepVehiclePhysics,
} from '../src/entities/vehicle';
import {
  JUNK_SLOTS,
  JUNK_YARD,
  RESPRAY_DOOR_COLLIDERS,
  createCityBlueprint,
  getTerrainHeight,
  isDeepWater,
  isOnRoad,
  isPointOnRoad,
  setResprayDoorColliderOpen,
} from '../src/world/cityData';
import { sampleRoadLane, type LaneGraph } from '../src/world/laneGraph';
import { RESPRAY_BAYS, WorldActivityManager } from '../src/systems/worldActivities';
import { TowSystem, type TowEvent } from '../src/systems/towTruck';
import type { TrafficCarState } from '../src/entities/traffic';

const DT = 1 / 60;

/** Park a traffic car (wrecked, settled) on the Everglade Way lane just north of the junkyard gate. */
function placeWreckedTrafficCar(graph: LaneGraph, cars: TrafficCarState[]): TrafficCarState {
  const lane = graph.lanes.find(
    (l) => Math.abs(l.startX - -646) < 6 && Math.abs(l.endX - -646) < 6 && l.startZ > l.endZ && l.startZ > -290,
  ) ?? graph.lanes[0];
  const pos = sampleRoadLane(lane, lane.length * 0.4);
  const car = cars[0];
  car.laneId = lane.id;
  car.connectorId = -1;
  car.fromNode = lane.fromNode;
  car.toNode = lane.toNode;
  car.distAlong = lane.length * 0.4;
  car.progress = 0.4;
  car.nextConnectorId = lane.outgoingConnectors[0] ?? -1;
  car.x = pos.x;
  car.z = pos.z;
  car.yaw = pos.yaw;
  car.vx = 0;
  car.vz = 0;
  car.speed = 0;
  car.hp = 0;
  car.wrecked = true;
  car.stunnedTimer = 0;
  return car;
}

function runTowUntil(
  tow: TowSystem,
  params: () => Parameters<TowSystem['step']>[1],
  done: (events: TowEvent[]) => boolean,
  maxSec = 240,
): { events: TowEvent[]; elapsed: number } {
  const events: TowEvent[] = [];
  let t = 0;
  while (t < maxSec) {
    const p = params();
    p.elapsed = t;
    const evs = tow.step(DT, p);
    events.push(...evs);
    t += DT;
    if (done(events)) break;
  }
  return { events, elapsed: t };
}

describe('Everglade Junkyard & tow service', () => {
  const blueprint = createCityBlueprint();
  const graph = getOrBuildLaneGraph(blueprint.trafficNodes);

  it('sits the junkyard on a dry, level, off-road lot with a passable gate and clear slots', () => {
    const cx = (JUNK_YARD.fenceMinX + JUNK_YARD.fenceMaxX) * 0.5;
    const cz = (JUNK_YARD.fenceMinZ + JUNK_YARD.fenceMaxZ) * 0.5;
    expect(isDeepWater(cx, cz)).toBe(false);
    expect(isOnRoad(cx, cz)).toBe(false);
    expect(isPointOnRoad(cx, cz, blueprint.roads)).toBe(false);
    expect(getTerrainHeight(cx, cz)).toBe(0);
    // Fence line itself is off road asphalt and off sidewalk centerlines
    for (const [x, z] of [
      [JUNK_YARD.fenceMinX, cz],
      [JUNK_YARD.fenceMaxX, JUNK_YARD.fenceMinZ + 4],
      [cx, JUNK_YARD.fenceMinZ],
      [cx, JUNK_YARD.fenceMaxZ],
    ] as const) {
      expect(isPointOnRoad(x, z, blueprint.roads), `fence point ${x},${z} on road`).toBe(false);
    }
    // Every unloading slot is dry, level, off-road, and free of colliders
    expect(JUNK_SLOTS.length).toBe(8);
    for (const slot of JUNK_SLOTS) {
      expect(isDeepWater(slot.x, slot.z), `slot ${slot.x},${slot.z} in water`).toBe(false);
      expect(isPointOnRoad(slot.x, slot.z, blueprint.roads), `slot ${slot.x},${slot.z} on road`).toBe(false);
      expect(getTerrainHeight(slot.x, slot.z)).toBe(0);
      for (const box of blueprint.colliders) {
        expect(resolveCircleAABB(slot.x, slot.z, 1.8, box).hit, `slot ${slot.x},${slot.z} inside collider`).toBe(false);
      }
    }
    // Gate gap is drivable; fence segments either side of it are solid
    const gateHit = blueprint.colliders.some(
      (b) => resolveCircleAABB(JUNK_YARD.fenceMaxX, JUNK_YARD.gate.centerZ, 1.6, b).hit,
    );
    expect(gateHit).toBe(false);
    const fenceHit = blueprint.colliders.some(
      (b) => resolveCircleAABB(JUNK_YARD.fenceMaxX, JUNK_YARD.fenceMinZ + 6, 1.2, b).hit,
    );
    expect(fenceHit).toBe(true);
    // Depot parking is clear of colliders
    for (const box of blueprint.colliders) {
      expect(resolveCircleAABB(JUNK_YARD.depot.x, JUNK_YARD.depot.z, 1.6, box).hit).toBe(false);
    }
  });

  it('tows a wrecked traffic car to a junkyard slot and returns to depot', () => {
    const cars = createTrafficCars(blueprint.trafficNodes, 12);
    const wreck = placeWreckedTrafficCar(graph, cars);
    const tow = new TowSystem(graph);
    const events: TowEvent[] = [];
    let deliveredSlot = -1;
    let t = 0;
    // Step like the game loop: a delivered traffic wreck is converted to a junker
    // vehicle and its AI slot relocated away — simulate that conversion here.
    while (t < 300 && !(deliveredSlot >= 0 && tow.truck.mode === 'idle')) {
      const evs = tow.step(DT, {
        trafficCars: cars,
        activeTrafficCount: cars.length,
        vehicles: [],
        activeVehicleId: null,
        elapsed: t,
      });
      for (const ev of evs) {
        events.push(ev);
        if (ev.type === 'deliveredTraffic') {
          deliveredSlot = ev.slotIndex;
          relocateTrafficCarAway(ev.car, blueprint.trafficNodes, -646, -155);
        }
      }
      t += DT;
      if (deliveredSlot >= 0 && tow.truck.mode === 'idle') break;
    }
    expect(events.some((e) => e.type === 'dispatched')).toBe(true);
    expect(events.some((e) => e.type === 'loaded')).toBe(true);
    expect(deliveredSlot).toBeGreaterThanOrEqual(0);
    const slot = JUNK_SLOTS[deliveredSlot];
    // The wreck was unloaded at the slot before its AI slot was relocated away.
    expect(slot).toBeDefined();
    expect(wreck.beingTowed).toBe(false);
    expect(t).toBeLessThan(300);
    expect(tow.truck.mode).toBe('idle');
    expect(Math.hypot(tow.truck.x - JUNK_YARD.depot.x, tow.truck.z - JUNK_YARD.depot.z)).toBeLessThan(7);
  }, 60000);

  it('tows an abandoned wrecked fleet vehicle to the yard as impounded', () => {
    const cars = createTrafficCars(blueprint.trafficNodes, 12);
    placeWreckedTrafficCar(graph, cars); // healthy traffic streams; fleet wreck is the job
    cars[0].wrecked = false;
    cars[0].hp = cars[0].maxHp;
    const lane = graph.lanes.find(
      (l) => Math.abs(l.startX - -646) < 6 && Math.abs(l.endX - -646) < 6 && l.startZ < l.endZ,
    ) ?? graph.lanes[0];
    const pos = sampleRoadLane(lane, lane.length * 0.5);
    const vehicle = createVehicleState(
      createVehicleConfigForModel('tow-test-coupe', 'coupe', pos.x, pos.z, pos.yaw),
    );
    vehicle.hp = 0;
    vehicle.wrecked = true;
    const vehicles = [vehicle];
    const tow = new TowSystem(graph);
    const params = () => ({
      trafficCars: cars,
      activeTrafficCount: cars.length,
      vehicles,
      activeVehicleId: null,
      elapsed: 0,
    });
    const { events } = runTowUntil(tow, params, (evs) => evs.some((e) => e.type === 'deliveredVehicle'));
    const delivered = events.find((e) => e.type === 'deliveredVehicle');
    expect(delivered).toBeDefined();
    if (delivered?.type === 'deliveredVehicle') {
      expect(delivered.vehicle.id).toBe(vehicle.id);
      const slot = JUNK_SLOTS[delivered.slotIndex];
      expect(Math.hypot(vehicle.x - slot.x, vehicle.z - slot.z)).toBeLessThan(1.5);
    }
    expect(vehicle.inJunkyard).toBe(true);
    expect(vehicle.wrecked).toBe(true); // reclaim (not free repair) makes it run again
    expect(tow.isCarryingVehicle(vehicle.id)).toBe(false);
  }, 60000);
});

describe('Respray garage sectional doors', () => {
  it('opens on approach, closes when fully inside, reopens after service', () => {
    const mgr = new WorldActivityManager();
    const bay = RESPRAY_BAYS[0];
    const fx = Math.sin(bay.yaw);
    const fz = -Math.cos(bay.yaw);
    const at = (alongFront: number, side = 0) => ({
      x: bay.x + fx * alongFront + Math.cos(bay.yaw) * side,
      z: bay.z + fz * alongFront + Math.sin(bay.yaw) * side,
    });

    // Approach from the street: door opens
    const approach = at(13);
    for (let i = 0; i < 30; i++) mgr.updateResprayDoors(0.1, approach);
    expect(mgr.getResprayRuntime(bay.id)?.doorT ?? 0).toBeGreaterThan(0.9);

    // Fully inside at the pad center: door seals shut behind the car
    const inside = at(0);
    expect(mgr.isVehicleFullyInsideResprayBay(bay, inside.x, inside.z)).toBe(true);
    for (let i = 0; i < 30; i++) mgr.updateResprayDoors(0.1, inside);
    expect(mgr.getResprayRuntime(bay.id)?.doorT ?? 1).toBeLessThan(0.1);

    // Service runs once (second start refused), completes, and the door reopens
    expect(mgr.startResprayService(bay.id)).toBe(true);
    expect(mgr.startResprayService(bay.id)).toBe(false);
    let completed: string | null = null;
    for (let i = 0; i < 60 && !completed; i++) {
      completed = mgr.updateResprayDoors(0.1, inside);
    }
    expect(completed).toBe(bay.id);
    for (let i = 0; i < 30; i++) mgr.updateResprayDoors(0.1, inside);
    expect(mgr.getResprayRuntime(bay.id)?.doorT ?? 0).toBeGreaterThan(0.9);
  });

  it('blocks a closed door with its collider and lets an open door through', () => {
    const bp = createCityBlueprint();
    expect(RESPRAY_DOOR_COLLIDERS.length).toBe(RESPRAY_BAYS.length);
    const bay = RESPRAY_BAYS.find((b) => b.id === 'bay-downtown')!;
    // Downtown bay at (-175,-135) faces south (+Z); front plane z = -129.
    const driveIn = (open: boolean) => {
      setResprayDoorColliderOpen(bay.id, open);
      const car = createVehicleState(
        createVehicleConfigForModel('door-probe', 'coupe', bay.x, bay.z + 17, 0),
      );
      for (let i = 0; i < 300; i++) {
        stepVehiclePhysics(car, { throttle: 1, steer: 0, handbrake: false }, DT, bp.colliders, bp.propObbs);
      }
      return car;
    };
    const blocked = driveIn(false);
    expect(blocked.z).toBeGreaterThan(bay.z + 6.5); // stopped south of the front plane
    const entered = driveIn(true);
    expect(entered.z).toBeLessThan(bay.z + 4); // crossed the plane into the bay
    expect(entered.z).toBeGreaterThan(bay.z - 5.5); // back wall still stops the car
  });
});
