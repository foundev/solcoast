import { describe, expect, it } from 'vitest';
import { resolveCircleAABB, resolveCircleOBB } from '../src/core/math';
import { createInitialPlayerState } from '../src/entities/player';
import { type CombatEvent, startPlayerAttack, stepCombatSystem } from '../src/systems/combat';
import { MISSIONS } from '../src/systems/missions';
import { JAIL_CELL, JAIL_VISIT_ID, type LawContext, type LawEvent, PrecinctLaw, VISITOR_PASS } from '../src/systems/precinctLaw';
import { INTERIORS, INTERIOR_ORIGIN_Y } from '../src/world/interiors';
import { VenueNav, armsReachClear, doorDistance } from '../src/world/venueNav';

const station = INTERIORS.find((v) => v.id === 'sol-precinct')!;
const STEP = 0.15, BODY = 0.28, key = (i: number, j: number) => `${i},${j}`;

/** Every spot a walker can get to from the street door, with the given doors locked. */
function walkable(locked: readonly string[]): (x: number, z: number, near?: number) => boolean {
  const solid = [...station.walls, ...station.colliders, ...(station.doors ?? []).filter((d) => locked.includes(d.id)).map((d) => (d.axis === 'x' ? { minX: d.coord - 0.14, maxX: d.coord + 0.14, minZ: d.min, maxZ: d.max } : { minX: d.min, maxX: d.max, minZ: d.coord - 0.14, maxZ: d.coord + 0.14 })).map((b) => ({ ...b, minY: 0, maxY: 3 }))];
  const free = (x: number, z: number) => !solid.some((b) => resolveCircleAABB(x, z, BODY, b).hit) && !station.propColliders.some((o) => resolveCircleOBB(x, z, BODY, o).hit);
  const seen = new Set<string>([key(Math.round(station.spawnX / STEP), Math.round(station.spawnZ / STEP))]), queue = [...seen].map((k) => k.split(',').map(Number));
  while (queue.length) {
    const [i, j] = queue.pop()!;
    for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
      if (seen.has(key(a, b)) || !free(a * STEP, b * STEP)) continue;
      seen.add(key(a, b));
      queue.push([a, b]);
    }
  }
  const spots = [...seen].map((k) => k.split(',').map((n) => Number(n) * STEP));
  return (x, z, near = 0.4) => spots.some(([a, b]) => Math.hypot(a - x, b - z) <= near);
}

describe('Sol Coast Metro Precinct', () => {
  it('lets visitors reach every room and every officer once the doors are opened', () => {
    const reach = walkable([]);
    for (const [room, x, z] of [['public-lobby', 0, 7], ['squad-room', 3, -4], ['dispatch', 1.8, -10], ['interview', -7, 0.7], ['observation', -7, -4], ['evidence', -7.5, -8], ['booking', 9, -1.5], ['cell-block', 12, -5.6]] as const) {
      expect(station.rooms.some((r) => r.id === room), room).toBe(true);
      expect(reach(x, z), `${room} can be walked into`).toBe(true);
    }
    for (const n of station.npcs.filter((p) => p.uniform)) expect(reach(n.x, n.z, 2.4), `${n.id} can be spoken to`).toBe(true);
  });

  it('keeps the public out of the back and prisoners behind bars', () => {
    const locked = station.doors!.filter((d) => d.requiredKeycard);
    expect(locked.length).toBe(station.doors!.length);
    const lobbyOnly = walkable(locked.map((d) => d.id));
    for (const [x, z] of [[3, -4], [-1, 3.1], [9, -1.5], [12, -5.6]]) expect(lobbyOnly(x, z), `(${x}, ${z}) is behind the staff door`).toBe(false);
    const visitor = walkable(locked.filter((d) => d.requiredKeycard !== VISITOR_PASS).map((d) => d.id));
    expect(visitor(3, -4) && visitor(1.8, -10), 'a visitor pass opens the squad room and dispatch').toBe(true);
    for (const [x, z] of [[-1, 3.1], [-7, 0.7], [-7, -4], [-7.5, -8], [9, -1.5], [12, -5.6]]) expect(visitor(x, z), `(${x}, ${z}) needs an officer`).toBe(false);
    const reach = walkable([]);
    for (const [name, x, z] of [['cell 1', 7, -8.9], ['cell 3', 12, -8.9], ['holding tank', 15, -9]] as const) expect(reach(x, z), `${name} is locked`).toBe(false);
  });

  it('gives every cell a toilet and somewhere to lie or sit', () => {
    for (const [x0, x1] of [[6, 8.5], [8.5, 11], [11, 13.5], [13.5, 18]]) {
      const inside = station.props.filter((p) => p.x > x0 && p.x < x1 && p.z < -7.4).map((p) => p.kind);
      expect(inside).toContain('cell_toilet');
      expect(inside.some((k) => k === 'cell_bunk' || k === 'cell_bench')).toBe(true);
    }
  });
});

const TICK = 1 / 30, officer = (id: string) => station.npcs.find((n) => n.id === id)!;

/** A player who walks after somebody, the way a person would, and is stopped by shut doors. */
function follower(x: number, z: number, open: ReadonlySet<string>) {
  const nav = new VenueNav(station), p = { ...createInitialPlayerState(null), x, z, y: INTERIOR_ORIGIN_Y };
  return { p, follow(to: { x: number; z: number }, stop = 1.3) {
    if (Math.hypot(to.x - p.x, to.z - p.z) < stop) return;
    const next = nav.field(to.x, to.z).next(p.x, p.z);
    if (!next) return;
    const d = Math.hypot(next.x - p.x, next.z - p.z) || 1, go = Math.min(d, 3.5 * TICK);
    const nx = p.x + ((next.x - p.x) / d) * go, nz = p.z + ((next.z - p.z) / d) * go;
    if (station.doors!.some((q) => !open.has(q.id) && doorDistance(q, nx, nz) < 0.2)) return;
    p.x = nx;
    p.z = nz;
  } };
}

describe('police station rules', () => {
  it('releases a prisoner from cell 2 after a wait and walks them past booking to the lobby', () => {
    const law = new PrecinctLaw(), openDoors = new Set<string>(), { p, follow } = follower(JAIL_CELL.x, JAIL_CELL.z, openDoors), ctx: LawContext = { player: p, heatLevel: 0, openDoors, visit: null }, said: string[] = [];
    law.hold(2);
    expect(law.exitLocked).toBe(true);
    for (let t = 0; t < 17; t += TICK) law.update(TICK, ctx);
    expect(ctx.openDoors.has(JAIL_CELL.door), 'still locked in after 17 s').toBe(false);
    let passedBooking = false;
    for (let t = 0; t < 70 && !(law.phase === 'open'); t += TICK) {
      for (const e of law.update(TICK, ctx)) if (e.type === 'say') said.push(e.text);
      if (law.phase === 'release') follow(officer('precinct-reyes'));
      if (p.x > 9 && p.z > -2) passedBooking = true;
    }
    expect(law.phase).toBe('open');
    expect(passedBooking).toBe(true);
    expect(p.z, 'ends up in the lobby').toBeGreaterThan(4.8);
    expect(said.length).toBe(3);
    // Everybody goes back to work and no door is left open.
    for (let t = 0; t < 40; t += TICK) law.update(TICK, ctx);
    expect(ctx.openDoors.size).toBe(0);
    expect(officer('precinct-reyes').onDuty).toBe(false);
  });

  it('answers an attack on an officer with a lockdown, a fight and handcuffs', () => {
    const law = new PrecinctLaw(), p = { ...createInitialPlayerState(null), x: 4.4, z: 3.7, y: INTERIOR_ORIGIN_Y, yaw: Math.PI / 2 }, ctx: LawContext = { player: p, heatLevel: 0, openDoors: new Set(), visit: null }, seen: LawEvent[] = [], events: CombatEvent[] = [];
    law.reset();
    startPlayerAttack(p, true, { interior: station, currentFloor: 0 }, events);
    let hitBack = false, most = 0;
    for (let t = 0; t < 40 && !seen.some((e) => e.type === 'booked') && p.hp > 0; t += TICK) {
      const evs = stepCombatSystem(TICK, { player: p, blockHeld: false, vehicles: [], activeVehicle: null, trafficCars: [], activeTrafficCount: 0, pedestrians: [], activePedCount: 0, activeInterior: station, openDoorIds: ctx.openDoors });
      for (const e of evs) { if (e.targetNpcId) seen.push(...law.struck()); if (e.kind === 'player-hurt') hitBack = true; }
      seen.push(...law.update(TICK, ctx));
      most = Math.max(most, station.npcs.filter((n) => n.uniform === 'police' && Math.hypot(n.x - p.x, n.z - p.z) < 3).length);
    }
    expect(seen.some((e) => e.type === 'alarm'), 'the alarm goes up').toBe(true);
    expect(hitBack, 'officers fight back').toBe(true);
    expect(most, 'officers come from other rooms').toBeGreaterThanOrEqual(3);
    expect(seen.some((e) => e.type === 'booked') || p.hp <= 0).toBe(true);
    law.reset();
    expect(station.npcs.every((n) => !n.hostile && n.x === n.homeX && n.z === n.homeZ)).toBe(true);
  });

  it('arrests a wanted visitor who ignores the desk, and leaves one who settles up alone', () => {
    for (const settles of [true, false]) {
      const law = new PrecinctLaw(), ctx: LawContext = { player: { ...createInitialPlayerState(null), x: 0, z: 8 }, heatLevel: 2, openDoors: new Set(), visit: null }, seen = law.enter(2);
      expect(seen.length).toBe(1);
      for (let t = 0; t < 45 && !seen.some((e) => e.type === 'booked'); t += TICK) { if (settles && t > 5) ctx.heatLevel = 0; seen.push(...law.update(TICK, ctx)); }
      expect(seen.some((e) => e.type === 'booked')).toBe(!settles);
      law.reset();
    }
  });

  it('takes a visitor to be searched, to the bars of cell 1 and back out, and detains one who wanders off', () => {
    const steps = MISSIONS.find((m) => m.id === JAIL_VISIT_ID)!.steps, stages = ['search', 'cell', 'leave'] as const;
    for (const wanders of [false, true]) {
      const law = new PrecinctLaw(), openDoors = new Set<string>(), { p, follow } = follower(-0.75, 5.6, openDoors), ctx: LawContext = { player: p, heatLevel: 0, openDoors, visit: 'search' }, seen: LawEvent[] = [];
      law.reset();
      let stage = 0;
      for (let t = 0; t < 120 && !seen.some((e) => e.type === 'booked'); t += TICK) {
        ctx.visit = stages[stage];
        seen.push(...law.update(TICK, ctx));
        if (stage === 2 && law.phase === 'open') break;
        const s = steps[stage + 2], near = stage < 2 && Math.hypot(p.x - s.interiorX!, p.z - s.interiorZ!) <= s.interiorRadius!;
        if (near) stage++;
        else if (wanders && stage === 1) follow({ x: 14.5, z: -2.5 });
        else if (stage < 2 && Math.hypot(officer('precinct-tate').x - s.interiorX!, officer('precinct-tate').z - s.interiorZ!) < 2.2) follow({ x: s.interiorX!, z: s.interiorZ! }, 0.5);
        else follow(officer('precinct-tate'));
        if (stage === 1 && !wanders && near) expect(armsReachClear(station, 0, ctx.openDoors, p.x, p.z, 7, -8.2), 'bars stay between them').toBe(false);
      }
      expect(seen.some((e) => e.type === 'booked')).toBe(wanders);
      if (!wanders) { expect(stage).toBe(2); expect(p.z).toBeGreaterThan(2); }
      law.reset();
    }
  });
});
