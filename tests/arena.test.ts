import { describe, expect, it } from 'vitest';
import { resolveCircleAABB, wrapAngle } from '../src/core/math';
import { createInitialPlayerState, stepPlayerOnFoot } from '../src/entities/player';
import { DEFAULT_VEHICLES, createVehicleState, resolveVehiclePairCollisions, stepVehiclePhysics } from '../src/entities/vehicle';
import { ArenaLaw, type ArenaLawContext, type ArenaLawEvent } from '../src/systems/arenaLaw';
import { ARENA_WEEK, ArenaShow, HALL_EMPTY, SHOW_START, eventOn, nextEvent, phaseAt } from '../src/systems/arenaShow';
import { MISSIONS } from '../src/systems/missions';
import { ARENA_ID, CREW_PASS, arenaStage } from '../src/world/arenaInside';
import { ARENA_COLLIDERS, ARENA_GROUND, GARAGE, GARAGE_GATES, GARAGE_ROOF, GARAGE_STAIR, PARKED_CARS, STAGE_DOOR, setEventParking } from '../src/world/arenaSite';
import { createCityBlueprint, getGroundHeight, isPointOnRoad } from '../src/world/cityData';
import { FLOOR_STRIDE_Y, INTERIORS, INTERIOR_ORIGIN_Y, getFloorFromPlayerY, stepPlayerInInterior } from '../src/world/interiors';
import { VenueNav } from '../src/world/venueNav';

const arena = INTERIORS.find((v) => v.id === ARENA_ID)!;
const quiet = () => { Object.assign(arenaStage, { set: 'hoops', fill: 0, fillLow: 0, gateShut: false }); };
const allDoors = new Set((arena.doors ?? []).map((d) => d.id));

/** Walks the player through a list of spots the way the game would, and says where they end up. */
function walk(from: [number, number, number], spots: readonly (readonly [number, number])[], open: ReadonlySet<string> = allDoors) {
  const p = createInitialPlayerState(null);
  Object.assign(p, { x: from[1], z: from[2], y: INTERIOR_ORIGIN_Y + from[0] * FLOOR_STRIDE_Y + (arena.rise?.(from[0], from[1], from[2]) ?? 0), grounded: true, vehicleId: null });
  for (const [x, z] of spots) for (let i = 0; i < 1500 && Math.hypot(x - p.x, z - p.z) > 0.25; i++) stepPlayerInInterior(p, arena, { forward: 1, right: 0, sprint: false, jump: false, cameraYaw: Math.atan2(x - p.x, -(z - p.z)) }, 1 / 60, open);
  return { x: p.x, z: p.z, floor: getFloorFromPlayerY(p.y, arena), rise: p.y - INTERIOR_ORIGIN_Y - getFloorFromPlayerY(p.y, arena) * FLOOR_STRIDE_Y };
}
const near = (a: { x: number; z: number }, x: number, z: number, r = 0.6) => Math.hypot(a.x - x, a.z - z) <= r;

describe('Sol Coast Arena: getting about', () => {
  it('lets somebody with a pass walk to every room and everybody on the ground floor', () => {
    quiet();
    const field = new VenueNav(arena, [], 0.5).field(arena.spawnX, arena.spawnZ);
    for (const r of arena.rooms.filter((q) => (q.floor ?? 0) === 0)) {
      let best = Infinity;
      for (let x = r.minX + 0.6; x < r.maxX; x += 0.8) for (let z = r.minZ + 0.6; z < r.maxZ; z += 0.8) best = Math.min(best, field.at(x, z));
      expect(best, `${r.id} can be walked into`).toBeLessThan(400);
    }
    for (const n of arena.npcs.filter((q) => (q.floor ?? 0) === 0 && !q.away)) {
      let best = Infinity;
      for (let a = 0; a < 16; a++) for (const d of [0.8, 1.6, 2.4]) best = Math.min(best, field.at(n.x + Math.sin(a * 0.39) * d, n.z + Math.cos(a * 0.39) * d));
      expect(best, `${n.id} can be spoken to`).toBeLessThan(400);
    }
  });

  it('keeps everybody without a pass out of the back', () => {
    quiet();
    const locked = (arena.doors ?? []).filter((d) => d.requiredKeycard === CREW_PASS).map((d) => d.id);
    expect(locked.length).toBe(5);
    const field = new VenueNav(arena, locked, 0.5).field(arena.spawnX, arena.spawnZ);
    for (const [name, x, z] of [['staff corridor', -31.4, 20], ['referees room', -40, -35.4], ['home locker room', 25, -54], ['visitors locker room', -25, -54], ['green room', 33, -34]] as const) expect(field.at(x, z), name).toBe(Infinity);
  });

  it('goes from the street up to the concourse, down an aisle to the floor and up to the top row', () => {
    quiet();
    const hall = walk([0, arena.spawnX, arena.spawnZ], [[0, 57], [0, 55]]);
    expect(hall.floor).toBe(0);
    expect(hall.rise, 'the front hall is flat').toBeCloseTo(0, 2);
    expect(near(hall, 0, 55)).toBe(true);
    const up = walk([0, 0, 55], [[14, 57], [21, 57], [21, 45.6]]);
    expect(up.floor, 'the front stairs lead to the concourse').toBe(1);
    const down = walk([1, 21, 45.6], [[10, 44.6], [10, 34], [10, 28]]);
    expect(down.floor, 'an aisle leads down to the floor').toBe(0);
    expect(near(down, 10, 28)).toBe(true);
    const back = walk([0, 10, 28], [[10, 34], [10, 45]]);
    expect(back.floor, 'and back up again').toBe(1);
    const higher = walk([1, 45, 6], [[45, 9], [45, 24]]);
    expect(higher.floor, 'the inner stairs lead to the upper concourse').toBe(2);
    const lower = walk([2, 45, 24], [[45, 8]]);
    expect(lower.floor).toBe(1);
  });

  it('has a stage door on dry ground beside the truck yard that opens onto the loading dock', () => {
    expect(arena.sideDoor).toBeDefined();
    expect(arena.sideDoor!.outX).toBe(STAGE_DOOR.x);
    expect(isPointOnRoad(STAGE_DOOR.x, STAGE_DOOR.z, createCityBlueprint().roads)).toBe(false);
    quiet();
    expect(near(walk([0, arena.sideDoor!.x, arena.sideDoor!.z], [[7.5, -58]]), 7.5, -58)).toBe(true);
  });
});

describe('Sol Coast Arena: the garage', () => {
  type Cell = { x: number; z: number; y: number };
  /** Shortest way through the garage for something `wide` across, from a spot on the ground to another height. */
  function route(from: Cell, to: Cell, wide: number): Cell[] {
    const boxes = ARENA_COLLIDERS.filter((b) => b.maxX > GARAGE.minX - 20 && b.minX < GARAGE.maxX + 4 && b.maxZ > GARAGE.minZ - 4 && b.minZ < GARAGE.maxZ + 4);
    const free = (x: number, z: number, y: number) => !boxes.some((b) => (b.level === undefined || (y >= b.level[0] && y <= b.level[1])) && resolveCircleAABB(x, z, wide, b).hit);
    const key = (c: Cell) => `${Math.round(c.x)},${Math.round(c.z)},${Math.round(c.y * 2)}`, seen = new Map<string, Cell | null>([[key(from), null]]);
    let ring = [from];
    while (ring.length) {
      const next: Cell[] = [];
      for (const c of ring) {
        if (Math.hypot(c.x - to.x, c.z - to.z) < 1.5 && Math.abs(c.y - to.y) < 0.4) { const out: Cell[] = []; for (let q: Cell | null | undefined = c; q; q = seen.get(key(q))) out.unshift(q); return out; }
        for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const x = c.x + a, z = c.z + b, y = getGroundHeight(x, z, c.y), q = { x, z, y };
          if (Math.abs(y - c.y) > 0.6 || x < GARAGE.minX - 12 || seen.has(key(q)) || !free(x, z, y)) continue;
          seen.set(key(q), c);
          next.push(q);
        }
      }
      ring = next;
    }
    return [];
  }

  it('keeps cars on different decks from hitting each other', () => {
    const pair = (above: number): number => {
      const a = createVehicleState(DEFAULT_VEHICLES[0]), b = createVehicleState(DEFAULT_VEHICLES[1]);
      Object.assign(a, { x: -300, z: GARAGE_GATES[0], y: ARENA_GROUND, vz: 4 }); Object.assign(b, { x: -300, z: GARAGE_GATES[0] + 1.5, y: ARENA_GROUND + above });
      resolveVehiclePairCollisions([a, b]);
      return Math.hypot(b.x + 300, b.z - GARAGE_GATES[0] - 1.5);
    };
    expect(pair(0)).toBeGreaterThan(0.05);
    expect(pair(GARAGE.storey)).toBe(0);
  });

  it('is as big as a real one', () => {
    expect(PARKED_CARS.length).toBeGreaterThan(1000);
    expect(PARKED_CARS.some((c) => c.event)).toBe(true);
  });

  it('lets a car drive in from the street and up every ramp to the roof', () => {
    setEventParking(true);
    const start = { x: GARAGE.minX - 8, z: GARAGE_GATES[0], y: getGroundHeight(GARAGE.minX - 8, GARAGE_GATES[0]) }, path = route(start, { x: -300, z: GARAGE_GATES[0], y: GARAGE_ROOF }, 1.35);
    expect(path.length, 'there is a way to the roof').toBeGreaterThan(100);
    const car = createVehicleState(DEFAULT_VEHICLES[0]);
    Object.assign(car, { x: start.x, z: start.z, y: start.y, yaw: Math.PI / 2 });
    let at = 0, high = 0;
    for (let i = 0; i < 60 * 240 && at < path.length - 2; i++) {
      while (at < path.length - 1 && Math.hypot(path[at].x - car.x, path[at].z - car.z) < 4 && Math.abs(path[at].y - car.y) < 1.4) at++;
      const to = path[at], turn = wrapAngle(Math.atan2(to.x - car.x, -(to.z - car.z)) - car.yaw);
      stepVehiclePhysics(car, { throttle: car.speed < 4.5 ? 0.6 : 0, steer: Math.max(-1, Math.min(1, turn * 2)), handbrake: false }, 1 / 60, ARENA_COLLIDERS as never, []);
      high = Math.max(high, car.y);
    }
    setEventParking(false);
    expect(high, `the car got to ${car.x.toFixed(1)}, ${car.z.toFixed(1)} at ${car.y.toFixed(1)}`).toBeGreaterThan(GARAGE_ROOF - 0.3);
  }, 60000);

  it('has stairs somebody on foot can climb to the roof and come down again', () => {
    const s = GARAGE_STAIR, p = createInitialPlayerState(null), east = s.bottom + 1, up = s.middleZ + 1.2, down = s.middleZ - 1.2, west = (s.minX + s.top) / 2;
    Object.assign(p, { x: east, z: up, y: getGroundHeight(east, up), vehicleId: null, grounded: true });
    const go = (x: number, z: number) => { for (let i = 0; i < 400 && Math.hypot(x - p.x, z - p.z) > 0.3; i++) stepPlayerOnFoot(p, { forward: 1, right: 0, sprint: false, jump: false, cameraYaw: Math.atan2(x - p.x, -(z - p.z)) }, 1 / 60, ARENA_COLLIDERS as never, []); };
    for (let level = 0; level < GARAGE.decks; level++) { go(west, up); go(west, down); go(east, down); if (level < GARAGE.decks - 1) go(east, up); }
    expect(p.y).toBeCloseTo(GARAGE_ROOF, 1);
    for (let level = 0; level < GARAGE.decks; level++) { go(east, down); go(west, down); go(west, up); go(east, up); }
    expect(p.y).toBeLessThan(1);
  });
});

describe('Sol Coast Arena: events', () => {
  it('has a week with games, concerts and a fight, and nights off', () => {
    expect(new Set(ARENA_WEEK.map((e) => e?.kind))).toEqual(new Set(['game', 'concert', 'fight', undefined]));
    expect(phaseAt(0, 12)).toBe('closed');
    expect(phaseAt(0, 18.5)).toBe('doors');
    expect(phaseAt(0, 20)).toBe('show');
    expect(phaseAt(0, 23)).toBe('leaving');
    expect(phaseAt(0, HALL_EMPTY)).toBe('closed');
    expect(phaseAt(2, 20)).toBe('closed');
    expect(nextEvent(2, 12)).toEqual({ event: eventOn(3), inDays: 1 });
  });

  it('fills the seats before the start, late downstairs, and empties them afterwards', () => {
    const show = new ArenaShow(arena, () => 0.5);
    const at = (h: number) => { show.tell(h); show.update(1 / 60); return [arenaStage.fill, arenaStage.fillLow]; };
    expect(at(12)).toEqual([0, 0]);
    const start = at(SHOW_START + 0.01);
    expect(start[0]).toBeGreaterThan(0.85);
    expect(start[1], 'the dear seats fill late, as in Miami').toBeLessThan(0.6);
    expect(at(21)[1]).toBeGreaterThan(0.85);
    expect(at(23.2)[0]).toBeLessThan(0.2);
    expect(at(1)).toEqual([0, 0]);
    expect(show.day, 'past midnight is another day').toBe(1);
    quiet();
  });

  it('plays basketball to a believable score without anybody leaving the court', () => {
    let n = 7;
    const show = new ArenaShow(arena, () => { n = (n * 16807) % 2147483647; return n / 2147483647; });
    show.tell(SHOW_START + 0.01);
    show.update(1 / 60);
    const before = [...show.score], sounds = new Set<string>();
    for (let i = 0; i < 60 * 120; i++) { show.tell(SHOW_START + 0.01 + i / 60 / 150); for (const e of show.update(1 / 60)) if (e.sound) sounds.add(e.sound); }
    expect(show.score[0] + show.score[1]).toBeGreaterThan(before[0] + before[1] + 10);
    expect(sounds.has('cheer') && sounds.has('bounce')).toBe(true);
    for (const p of arena.npcs.filter((q) => /^arena-(home|away)-\d/.test(q.id))) { expect(p.away).toBe(false); expect(Math.abs(p.x)).toBeLessThan(8.5); expect(Math.abs(p.z)).toBeLessThan(15.5); }
    show.tell(12); show.update(1 / 60);
    quiet();
  });
});

describe('Sol Coast Arena: house rules', () => {
  const visit = (over: Partial<ArenaLawContext> & { x: number; z: number }): ArenaLawContext => ({ player: { x: over.x, z: over.z, koTimer: 0, hp: 100 }, floor: 0, phase: 'show', day: 0, crew: false, openDoors: new Set(), ...over });
  const run = (law: ArenaLaw, ctx: ArenaLawContext, seconds: number): ArenaLawEvent[] => { const out: ArenaLawEvent[] = []; for (let i = 0; i < seconds * 60; i++) { out.push(...law.update(1 / 60, ctx)); if (out.some((e) => e.type === 'thrown-out')) break; } return out; };

  it('asks for a ticket at the turnstiles on event nights only', () => {
    quiet();
    const law = new ArenaLaw(arena), ctx = visit({ x: 0, z: 60 });
    run(law, ctx, 0.1);
    expect(arenaStage.gateShut).toBe(true);
    expect(walk([0, 0, 60], [[0, 55]]).z).toBeGreaterThan(58);
    law.ticketDay = 0;
    run(law, ctx, 0.1);
    expect(arenaStage.gateShut).toBe(false);
    law.ticketDay = null;
    run(law, { ...ctx, phase: 'closed' }, 0.1);
    expect(arenaStage.gateShut).toBe(false);
    law.reset();
  });

  it('warns somebody on the court, then throws them out and bars them for the day', () => {
    quiet();
    const law = new ArenaLaw(arena);
    law.ticketDay = 0;
    const events = run(law, visit({ x: 4, z: 26 }), 40);
    expect(events.find((e) => e.type === 'say')).toBeDefined();
    const out = events.find((e) => e.type === 'thrown-out');
    expect(out).toMatchObject({ stars: 0 });
    expect(law.barred(0) && !law.barred(1) && !law.hasTicket(0)).toBe(true);
  });

  it('leaves the crew alone, unless a guard sees the bag', () => {
    quiet();
    const law = new ArenaLaw(arena), ctx = visit({ x: -20, z: -46, crew: true });
    expect(run(law, ctx, 20).some((e) => e.type === 'thrown-out')).toBe(false);
    law.carrying = true;
    const pruitt = arena.npcs.find((n) => n.id === 'arena-guard-hall')!;
    Object.assign(pruitt, { x: -24, z: -46, yaw: Math.PI / 2 });
    const out = run(law, ctx, 20).find((e) => e.type === 'thrown-out');
    expect(out).toMatchObject({ stars: 2 });
    expect(law.carrying).toBe(false);
    law.reset();
  });

  it('chases a fighter and rings the police if they get away', () => {
    quiet();
    const law = new ArenaLaw(arena);
    law.struck(false);
    expect(law.alert).toBe(true);
    const events = run(law, visit({ x: 45, z: 0, floor: 2, crew: true }), 20);
    expect(events.some((e) => e.type === 'police')).toBe(true);
    expect(law.alert).toBe(false);
    law.reset();
  });
});

describe('Sol Coast Arena: missions', () => {
  const jobs = MISSIONS.filter((m) => m.id.startsWith('arena-'));
  it('has four, and everybody and everything in them can be reached', () => {
    expect(jobs.length).toBe(4);
    quiet();
    const field = new VenueNav(arena, [], 0.5).field(arena.spawnX, arena.spawnZ);
    for (const m of jobs) for (const s of m.steps) {
      if (s.requireInteriorId !== ARENA_ID) continue;
      if (s.targetNpcId) { const n = arena.npcs.find((q) => q.id === s.targetNpcId); expect(n, s.targetNpcId).toBeDefined(); expect(Math.hypot(n!.x - s.interiorX!, n!.z - s.interiorZ!), `${m.id}: ${s.label}`).toBeLessThan(3); expect(n!.floor ?? 0).toBe(s.interiorFloor); }
      if (s.interiorFloor) continue;
      let best = Infinity;
      for (let a = 0; a < 16; a++) for (const d of [0, 0.8, 1.6]) if (d < s.interiorRadius!) best = Math.min(best, field.at(s.interiorX! + Math.sin(a * 0.39) * d, s.interiorZ! + Math.cos(a * 0.39) * d));
      expect(best, `${m.id}: ${s.label}`).toBeLessThan(400);
    }
  });
});
