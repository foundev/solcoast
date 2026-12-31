import * as THREE from 'three';
import { GARAGE_LIGHTS } from '../art/arenaOutside';
import { BOWL_LAMPS } from '../art/arenaBowl';
import { arenaStage } from './arenaInside';
import { GARAGE, garageLevel, inGarage } from './arenaSite';
import { VENUE_LOOKS } from '../art/roomLooks';
import { LampPool } from '../art/lampPool';
import { type RoomLight, type VenueRooms, finishNow, raiseVenueRooms } from '../art/rooms';
import { surfaces } from '../art/surfaces';
import { clamp, lerp, lerpAngle, yawFromDir } from '../core/math';
import { applyCombatPoseOverlay, applyLuggagePullPose, applyPersonMannerismPose, createPersonPersonality } from '../entities/humanRig';
import { type Walker, createWalker } from '../entities/walker';
import { type AirportSecuritySystem, type DynamicSolidCircle, createAirportSecuritySystem } from './airportSecuritySystem';
import type { PlayerFlightTicket } from './airportSimulation';
import { type AirportTerminalLiveSystem, createAirportTerminalLiveSystem } from './airportTerminalLiveSystem';
import { type BaggageClaimSystem, createBaggageClaimSystem } from './baggageClaimSystem';
import { getGroundHeight } from './cityData';
import { INTERIORS, INTERIOR_ORIGIN_Y, REAL_STORY_HEIGHT, type InteriorDef, type InteriorId, type InteriorNpcDef, getFloorFromPlayerY, getInteriorRoomAt, getInteriorWorldAnchor, getVisualFloorBaseY, stepInteriorPatrols } from './interiors';
import { createVariedLuggageMesh } from './luggageVariety';
import { skyUniforms } from './sky';

export interface InteriorSystem {
  /** Call when the player walks through a door; null is back on the street. */
  setActiveInterior(id: InteriorId | null): void;
  applyGraphicsOptions(options: { lightBudget: 2 | 4 | 8 }): void;
  /** Runs `prepare` twice, once lit like a street after dark and once like a room, then switches those lights off again. */
  rehearse(prepare: () => void): void;
  /** People and strollers the player bumps into on this floor. */
  getDynamicSolidCircles(id: InteriorId, floor: number): readonly DynamicSolidCircle[];
  update(elapsed: number, dt: number, activeId: InteriorId | null, playerX: number, playerZ: number, playerY?: number, openDoorIds?: ReadonlySet<string>, ownedKeycards?: ReadonlySet<string>, flightTicket?: PlayerFlightTicket | null): void;
}

interface Resident extends Walker { def: InteriorNpcDef; bag: THREE.Group | null; x: number; z: number }
interface Venue {
  def: InteriorDef;
  root: THREE.Group;
  rooms: VenueRooms;
  people: Resident[];
  rings: THREE.Mesh[];
  airport: { baggage: BaggageClaimSystem; gates: AirportTerminalLiveSystem; security: AirportSecuritySystem } | null;
}

/** How many venues stay in memory after the player has left them. */
const KEEP = 4;
const EXIT_GREEN = 0x46f7b4, LIFT_BLUE = 0x3fd8ff, DOOR_GOLD = 0xffd23f;

const ringShape = new THREE.RingGeometry(0.72, 0.9, 40).rotateX(-Math.PI / 2);
const ringOf = (color: number): THREE.Mesh => new THREE.Mesh(ringShape, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, depthWrite: false }));

/** The same person gets the same temperament every time. */
function temperament(id: string, index: number): number {
  let h = index * 31 + 17;
  for (let i = 0; i < id.length; i++) h = (h * 33 + id.charCodeAt(i)) & 0x7fffffff;
  return h;
}

/** Makes a venue ready bit by bit. */
function* openVenue(def: InteriorDef): Generator<void, Venue> {
  const root = new THREE.Group(), rooms = yield* raiseVenueRooms(def), at = getInteriorWorldAnchor(def, 0);
  root.name = `inside ${def.id}`;
  root.position.set(at.worldX, at.worldY, at.worldZ);
  root.rotation.y = at.worldRotY;
  root.add(rooms.root);
  const people: Resident[] = [];
  for (const [i, npc] of def.npcs.entries()) {
    yield;
    const walker = createWalker(npc.variantIndex, createPersonPersonality(temperament(npc.id, i)), i * 0.8, npc.uniform);
    walker.rig.mixer.setTime((i * 0.85) % 2);
    const bag = npc.carryLuggage ? createVariedLuggageMesh(`${npc.id}:${i}`, true) : null;
    if (bag) walker.root.add(bag);
    walker.root.rotation.order = 'YXZ';
    walker.root.rotation.y = -npc.yaw;
    root.add(walker.root);
    people.push({ ...walker, def: npc, bag, x: npc.x, z: npc.z });
  }
  const exit = ringOf(EXIT_GREEN);
  exit.position.set(def.exitX, 0.048, def.exitZ);
  const side = def.sideDoor ? [ringOf(EXIT_GREEN)] : [];
  side[0]?.position.set(def.sideDoor!.x, 0.048, def.sideDoor!.z);
  const rings = [exit, ...side, ...(def.elevators ?? []).map((e) => { const r = ringOf(LIFT_BLUE); r.position.set(e.x, getVisualFloorBaseY(e.floor) + 0.048, e.z); r.userData.floor = e.floor; return r; })];
  root.add(...rings);
  let airport: Venue['airport'] = null;
  if (def.id === 'airport-terminal') {
    yield;
    const baggage = createBaggageClaimSystem();
    yield;
    const gates = createAirportTerminalLiveSystem(REAL_STORY_HEIGHT);
    yield;
    airport = { baggage, gates, security: createAirportSecuritySystem(REAL_STORY_HEIGHT) };
    root.add(airport.baggage.group, airport.gates.floor0Group, airport.gates.floor1Group, airport.security.group);
  }
  return { def, root, rooms, people, rings, airport };
}

function closeVenue(v: Venue): void {
  v.root.removeFromParent();
  v.root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || o instanceof THREE.SkinnedMesh || o.geometry === ringShape) return;
    o.geometry.dispose();
    if (o.material instanceof THREE.MeshBasicMaterial && o.material !== surfaces.glow && o.material !== surfaces.pool) o.material.map?.dispose();
  });
}

function movePerson(p: Resident, venue: InteriorDef, index: number, elapsed: number, dt: number, floor: number, playerX: number, playerZ: number, hall: boolean): void {
  const { def, root, rig, personality } = p, f = def.floor ?? 0, base = getVisualFloorBaseY(f);
  // In an open-plan venue people on the floor of the hall can be seen from any storey of it, and the rest up to a distance.
  const seen = !venue.openPlan ? f === floor : getInteriorRoomAt(venue, def.x, def.z, f).bowl ? hall || f === floor : f === floor && Math.hypot(def.x - playerX, def.z - playerZ) < 55;
  root.visible = !def.away && seen;
  root.position.set(def.x, base + (def.lift ?? 0) + (venue.rise?.(f, def.x, def.z) ?? 0), def.z);
  if (def.knockedOut) {
    root.position.y += 0.19;
    root.rotation.set(-Math.PI * 0.48, -def.yaw, 0);
    if (root.visible) rig.update(dt, 0, false, true, elapsed + index, true);
    return;
  }
  root.rotation.x = 0;
  root.rotation.z = 0;
  if (!root.visible) return;
  const pace = dt > 0.001 ? Math.hypot(def.x - p.x, def.z - p.z) / dt : 0, speed = pace > 9 ? 0 : pace, walking = speed > 0.15, dx = playerX - def.x, dz = playerZ - def.z;
  const seated = Boolean(def.seated && !def.hostile && !def.onDuty), facing = !def.hostile && !def.onDuty && !seated && speed <= 0.2 && dx * dx + dz * dz < 4.2 * 4.2 ? yawFromDir(dx, dz) : def.yaw;
  root.rotation.y = -lerpAngle(-root.rotation.y, facing, clamp(dt * (def.hostile ? 12 : 5), 0, 1));
  const phase = elapsed + index;
  if (def.dancing && !def.hostile) {
    root.position.y += Math.abs(Math.sin(elapsed * 5.4 + index * 1.1)) * 0.08;
    root.rotation.z = Math.sin(elapsed * 2.7 + index * 0.9) * 0.055;
    rig.update(dt, 0.1, false, true, phase);
  } else {
    rig.update(dt, def.hostile && speed > 0.2 ? speed * 1.3 : speed > 2.6 ? speed * 1.3 : walking ? 2.25 * personality.speedMul : 0, speed > 2.6, true, phase, false, seated ? { seated } : undefined);
    if (!def.hostile && !seated) applyPersonMannerismPose(p.avatarRoot, personality, walking, phase, Boolean(p.bag));
  }
  if (p.bag && !def.hostile) applyLuggagePullPose(p.avatarRoot, p.bag, walking, phase);
  applyCombatPoseOverlay(p.avatarRoot, { attackKind: def.attackKind ?? 'none', attackTimer: def.attackTimer ?? 0, attackDuration: def.attackDuration ?? 0, hitFlinchTimer: def.hitFlinchTimer ?? 0 });
}

function moveDoors(v: Venue, dt: number, open: ReadonlySet<string> | undefined, keys: ReadonlySet<string> | undefined): void {
  for (const d of v.rooms.doors) {
    d.open = lerp(d.open, open?.has(d.def.id) ? 1 : 0, clamp(dt * 7.5, 0, 1));
    if (d.def.barred) { d.a.position.x = d.def.min + d.open * d.def.barred; continue; }
    const swing = d.open * Math.PI * 0.52 * d.def.swingDir;
    d.a.rotation.y = swing;
    if (d.b) d.b.rotation.y = -swing;
    d.led?.color.setHex(!d.def.occupied && (!d.def.requiredKeycard || keys?.has(d.def.requiredKeycard)) ? EXIT_GREEN : 0xff3b5c);
  }
}

/** Draws the venue the player is in, built when first entered. The same few lights serve its lamps and, after dark, the street's. */
export function createInteriorSystem(scene: THREE.Scene, streetLamps: readonly RoomLight[] = []): InteriorSystem {
  const open = new Map<InteriorId, Venue>(), lamps = new LampPool(scene), ceiling = new THREE.HemisphereLight(0xffffff, 0xb8aeb0, 0), doorsteps = INTERIORS.map((def) => {
    const r = ringOf(DOOR_GOLD);
    r.position.set(def.entranceX, getGroundHeight(def.entranceX, def.entranceZ) + 0.05, def.entranceZ);
    scene.add(r);
    return r;
  });
  ceiling.visible = false;
  scene.add(ceiling);
  let current: Venue | null = null, lastFloor = -1, lastDeck = -1, coming: { id: InteriorId; job: Generator<void, Venue> } | null = null;

  /** Gets the closest venue ready while the player is on the way to its door, a few milliseconds per frame. */
  const prepare = (x: number, z: number): void => {
    if (!coming) {
      let near: InteriorDef | null = null, best = 45;
      for (const d of INTERIORS) { const away = Math.hypot(d.entranceX - x, d.entranceZ - z); if (away < best && !open.has(d.id)) { best = away; near = d; } }
      if (!near) return;
      coming = { id: near.id, job: openVenue(near) };
    }
    for (const until = performance.now() + 3; performance.now() < until; ) {
      const step = coming.job.next();
      if (!step.done) continue;
      open.set(coming.id, step.value);
      coming = null;
      for (const [old, v] of open) if (open.size > KEEP) { closeVenue(v); open.delete(old); }
      return;
    }
  };

  const enter = (id: InteriorId | null): void => {
    if (current?.def.id === id) return;
    if (current) current.root.visible = false;
    current = null;
    lastFloor = -1;
    if (id === null) return;
    const def = INTERIORS.find((d) => d.id === id);
    if (!def) return;
    const venue = open.get(id) ?? finishNow(coming?.id === id ? coming.job : openVenue(def));
    if (coming?.id === id) coming = null;
    // Putting it back at the end keeps the most recent ones.
    open.delete(id);
    open.set(id, venue);
    for (const [old, v] of open) if (open.size > KEEP && old !== id) { closeVenue(v); open.delete(old); }
    scene.add(venue.root);
    venue.root.visible = true;
    venue.root.updateMatrixWorld(true);
    current = venue;
  };

  return {
    setActiveInterior: enter,
    applyGraphicsOptions(options) { lamps.budget = options.lightBudget; },
    rehearse(prepare) {
      lamps.rehearse();
      if (lamps.budget > 2) prepare();
      ceiling.visible = true;
      prepare();
      ceiling.visible = false;
      lamps.off();
    },
    getDynamicSolidCircles(id, floor) {
      const a = open.get(id)?.airport;
      if (!a) return [];
      return floor === 0 ? a.baggage.getDynamicSolidCircles() : [...a.security.getDynamicSolidCircles(), ...a.gates.getDynamicSolidCircles()];
    },
    update(elapsed, dt, activeId, playerX, playerZ, playerY = INTERIOR_ORIGIN_Y, openDoorIds, ownedKeycards, flightTicket) {
      enter(activeId);
      const pulse = 1 + Math.sin(elapsed * 3.6) * 0.1;
      doorsteps.forEach((r, i) => { r.visible = !current && Math.hypot(r.position.x - playerX, r.position.z - playerZ) < 120; if (r.visible) r.scale.setScalar(1 + Math.sin(elapsed * 3 + i * 1.3) * 0.08); });
      ceiling.visible = current !== null;
      if (!current) {
        prepare(playerX, playerZ);
        const evening = Math.max(skyUniforms.uNight.value, skyUniforms.uDusk.value * 0.3);
        const deck = inGarage(playerX, playerZ) && playerY > -1 ? garageLevel(playerY) : GARAGE.decks;
        // Under the decks of the arena garage the strip lights are on all day.
        if (deck < GARAGE.decks && lamps.budget > 2) { lamps.shine(GARAGE_LIGHTS, deck, null, playerX, playerZ, dt, Math.max(0.55, evening), lastDeck !== deck); lastDeck = deck; lastFloor = -1; return; }
        if (lastDeck >= 0) { lastDeck = -1; lastFloor = 0; }
        if (evening > 0.08 && lamps.budget > 2) lamps.shine(streetLamps, 0, null, playerX, playerZ, dt, evening, lastFloor !== -1);
        else lamps.off();
        lastFloor = -1;
        return;
      }
      const v = current, floor = getFloorFromPlayerY(playerY, v.def), here = v.def.openPlan ? getInteriorRoomAt(v.def, playerX, playerZ, floor) : null, hall = Boolean(here?.bowl), wide = here !== null && v.def.storeysSeenFrom?.(here.id) !== 'own';
      for (const [f, g] of v.rooms.floors) g.visible = f === floor || wide;
      for (const r of v.rings) { r.visible = (r.userData.floor ?? 0) === floor || Boolean(v.def.openPlan); r.scale.setScalar(pulse); }
      if (v.def.openPlan) { arenaStage.eye.x = playerX; arenaStage.eye.z = playerZ; arenaStage.eye.floor = floor; }
      moveDoors(v, dt, openDoorIds, ownedKeycards);
      v.rooms.animate(elapsed);
      stepInteriorPatrols(v.def, dt, playerX, playerZ, floor);
      v.people.forEach((p, i) => { movePerson(p, v.def, i, elapsed, dt, floor, playerX, playerZ, hall); p.x = p.def.x; p.z = p.def.z; });
      if (v.airport) {
        v.airport.baggage.update(elapsed, dt, floor === 0);
        v.airport.gates.update(elapsed, dt, floor === 0, floor === 1);
        v.airport.security.update(elapsed, dt, floor === 1, { x: playerX, z: playerZ, floor, ticket: flightTicket ?? null });
      }
      const dim = VENUE_LOOKS[v.def.id].dim;
      const lampFloor = hall ? BOWL_LAMPS : floor, house = hall ? arenaStage.lights : 1;
      lamps.shine(v.rooms.lights, lampFloor, v.root.matrixWorld, playerX, playerZ, dt, (lamps.budget === 2 ? 1.35 : lamps.budget === 4 ? 1.15 : 1) * house, lampFloor !== lastFloor);
      ceiling.color.setHex(dim ? 0xb9b3e6 : 0xffffff);
      ceiling.intensity = (dim ? 0.5 : 0.62) * (0.3 + 0.7 * house) * (lamps.budget === 2 ? 1.45 : lamps.budget === 4 ? 1.2 : 1);
      lastFloor = lampFloor;
      // Signs and lampshades indoors are lit at any hour.
      surfaces.glow.color.setScalar(1.5);
    },
  };
}
