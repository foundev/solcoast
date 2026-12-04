import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import {
  BOAT_MAX_HP_TABLE,
  PLAYER_MAX_HP,
  PROP_MAX_HP_TABLE,
  VEHICLE_MAX_HP_TABLE,
  applyHealthDamage,
  computePedestrianCarDamage,
  healHealth,
} from '../src/core/health';
import { InputManager } from '../src/core/input';
import { computeTumblePivotY } from '../src/core/physics';
import { resolveCircleOBB } from '../src/core/math';
import { createCoastalBoatFleet, stepBoats } from '../src/entities/boats';
import {
  applyCombatPoseOverlay,
  applyGroundedPose,
  buildGetUpStageQuats,
  captureAvatarRestPose,
  createHumanRigController,
} from '../src/entities/humanRig';
import { clampQuatConeFromRest } from '../src/systems/ragdollWorld';
import { createPedestrians, stepPedestrians } from '../src/entities/pedestrians';
import { createInitialPlayerState } from '../src/entities/player';
import { createTrafficCars, relocateTrafficCarAway } from '../src/entities/traffic';
import { DEFAULT_VEHICLES, createVehicleState, stepVehiclePhysics } from '../src/entities/vehicle';
import {
  createDestructibleProps,
  damagePlayer,
  respawnKnockedOutPlayer,
  startPlayerAttack,
  stepCombatSystem,
  triggerExplosionBlast,
  type CombatEvent,
} from '../src/systems/combat';
import { MissionManager } from '../src/systems/missions';
import { parseAndValidateSaveData, serializeWorldState } from '../src/systems/persistence';
import { createCityBlueprint } from '../src/world/cityData';
import { INTERIORS, INTERIOR_ORIGIN_Y, ensureNpcHealth } from '../src/world/interiors';
import { buildSidewalkGraph } from '../src/world/sidewalkGraph';

describe('Hit Points, Punching & Melee Combat System', () => {
  const blueprint = createCityBlueprint();
  const sidewalkGraph = buildSidewalkGraph(blueprint);

  it('initializes positive hit points across player, all vehicle classes, traffic, pedestrians, boats, and street props', () => {
    const startVeh = createVehicleState(DEFAULT_VEHICLES[0]);
    const player = createInitialPlayerState(startVeh);
    expect(player.hp).toBe(PLAYER_MAX_HP);
    expect(player.maxHp).toBe(PLAYER_MAX_HP);

    for (const cfg of DEFAULT_VEHICLES) {
      const v = createVehicleState(cfg);
      expect(v.maxHp).toBe(VEHICLE_MAX_HP_TABLE[cfg.modelKind]);
      expect(v.hp).toBe(v.maxHp);
      expect(v.wrecked).toBe(false);
    }

    const traffic = createTrafficCars(blueprint.trafficNodes, 24);
    for (const tc of traffic) {
      expect(tc.maxHp).toBe(VEHICLE_MAX_HP_TABLE[tc.modelKind]);
      expect(tc.hp).toBe(tc.maxHp);
      expect(tc.wrecked).toBe(false);
    }

    const peds = createPedestrians(20, sidewalkGraph);
    for (const ped of peds) {
      expect(ped.maxHp).toBeGreaterThanOrEqual(90);
      expect(ped.hp).toBe(ped.maxHp);
      expect(ped.knockedOut).toBe(false);
    }

    const boats = createCoastalBoatFleet();
    for (const boat of boats) {
      expect(boat.maxHp).toBe(BOAT_MAX_HP_TABLE[boat.kind]);
      expect(boat.hp).toBe(boat.maxHp);
      expect(boat.wrecked).toBe(false);
    }

    const propRegistry = createDestructibleProps(blueprint);
    const expectedDestructibleCount =
      blueprint.bollards.length +
      blueprint.sidewalkCafes.length +
      blueprint.planters.length +
      blueprint.benches.length +
      blueprint.hydrants.length +
      blueprint.loungers.length;
    expect(propRegistry.props.length).toBe(expectedDestructibleCount);
    for (const kind of ['hydrant', 'bollard', 'cafe', 'bench', 'planter', 'lounger'] as const) {
      const subset = propRegistry.props.filter((p) => p.kind === kind);
      expect(subset.length).toBeGreaterThan(0);
      for (const prop of subset) {
        expect(prop.maxHp).toBe(PROP_MAX_HP_TABLE[kind]);
        expect(prop.hp).toBe(prop.maxHp);
        expect(prop.obb).not.toBeNull();
        expect(propRegistry.byObb.get(prop.obb!)).toBe(prop);
      }
    }

    // Preserve existing high-speed non-lethal car-bump survival curve for gameplay & tests
    expect(computePedestrianCarDamage(18)).toBeLessThan(100);
    expect(computePedestrianCarDamage(38)).toBeGreaterThanOrEqual(100);
  });

  it('cycles a 3-hit jab/cross/hook punch combo, performs heavy strikes with knockdown, and reduces incoming damage while blocking', () => {
    const baseVeh = createVehicleState(DEFAULT_VEHICLES[0]);
    const player = createInitialPlayerState(baseVeh);
    player.vehicleId = null;
    player.x = 12;
    player.z = 12;
    player.y = 0;
    player.yaw = 0;

    const peds = createPedestrians(6, sidewalkGraph);
    // Keep nearby peds parked cleanly in front of player (-Z direction for yaw=0)
    const peacefulPed = peds.find((p) => !p.hostile)!;
    peacefulPed.x = 12.1;
    peacefulPed.z = 10.7;
    peacefulPed.y = 0;
    peacefulPed.hp = peacefulPed.maxHp;

    const swingEvents: CombatEvent[] = [];
    expect(
      startPlayerAttack(player, false, { pedestrians: peds, activePedCount: peds.length }, swingEvents),
    ).toBe(true);
    expect(player.attackKind).toBe('jab');

    const stepUntilIdle = (blockHeld = false): CombatEvent[] => {
      const collected: CombatEvent[] = [];
      for (let i = 0; i < 40; i++) {
        collected.push(
          ...stepCombatSystem(1 / 60, {
            player,
            blockHeld,
            vehicles: [baseVeh],
            activeVehicle: null,
            trafficCars: [],
            activeTrafficCount: 0,
            pedestrians: peds,
            activePedCount: peds.length,
          }),
        );
        if (player.attackTimer <= 0) break;
      }
      return collected;
    };

    const jabEvents = stepUntilIdle(false);
    expect(jabEvents.some((e) => e.kind === 'hit' && e.hitMaterial === 'flesh')).toBe(true);
    expect(peacefulPed.hp).toBeLessThan(peacefulPed.maxHp);
    expect(peacefulPed.behaviorMode).toBe('flee');

    // Reset ped right in front for cross -> hook combo progression
    peacefulPed.x = 12;
    peacefulPed.z = 10.6;
    peacefulPed.ragdollMode = 'normal';

    expect(
      startPlayerAttack(player, false, { pedestrians: peds, activePedCount: peds.length }, swingEvents),
    ).toBe(true);
    expect(player.attackKind).toBe('cross');
    stepUntilIdle(false);

    peacefulPed.x = 12;
    peacefulPed.z = 10.6;
    peacefulPed.ragdollMode = 'normal';

    expect(
      startPlayerAttack(player, false, { pedestrians: peds, activePedCount: peds.length }, swingEvents),
    ).toBe(true);
    expect(player.attackKind).toBe('hook');
    stepUntilIdle(false);
    // Completing the 3-hit chain wraps comboStep back to 0 and launches hook knockdown
    expect(player.comboStep).toBe(0);
    expect(peacefulPed.ragdollMode).toBe('airborne');

    // Heavy strike (R) knocks down a fresh pedestrian with major damage
    const freshPed = peds.find((p) => p !== peacefulPed)!;
    freshPed.x = 12;
    freshPed.z = 10.55;
    freshPed.y = 0;
    freshPed.hp = freshPed.maxHp;
    expect(
      startPlayerAttack(player, true, { pedestrians: peds, activePedCount: peds.length }, swingEvents),
    ).toBe(true);
    expect(player.attackKind).toBe('heavy');
    const heavyEvents = stepUntilIdle(false);
    expect(freshPed.hp).toBeLessThanOrEqual(freshPed.maxHp - 40);
    expect(freshPed.ragdollMode).toBe('airborne');
    expect(heavyEvents.some((e) => e.heavy)).toBe(true);

    // Block (G held) cuts incoming melee damage by 75% and prevents hit-flinch
    const blockEvents: CombatEvent[] = [];
    player.blocking = true;
    const hpBeforeUnblocked = player.hp;
    damagePlayer(player, 20, blockEvents, { melee: true, ignoreInvuln: true });
    const blockedDmg = hpBeforeUnblocked - player.hp;
    expect(blockedDmg).toBeCloseTo(5, 3);
    expect(player.hitFlinchTimer).toBe(0);
    expect(blockEvents[0]?.hitMaterial).toBe('block');

    player.blocking = false;
    const hpBeforeDirect = player.hp;
    damagePlayer(player, 20, blockEvents, { melee: true, ignoreInvuln: true });
    expect(hpBeforeDirect - player.hp).toBeCloseTo(20, 3);
    expect(player.hitFlinchTimer).toBeGreaterThan(0);

    // Healing restores HP up to maxHp
    const healed = healHealth(player, 100);
    expect(healed).toBeGreaterThan(0);
    expect(player.hp).toBe(player.maxHp);
  });

  it('triggers fight-back AI on hostile pedestrians, KO awards cash, and wrecks/explodes/repairs vehicles safely', () => {
    const fleet = DEFAULT_VEHICLES.slice(0, 2).map(createVehicleState);
    // Keep test cars south on Ocean Drive while testing on-foot brawl on clear Ocean Drive pavement
    const arenaX = fleet[0].x;
    const arenaZ = fleet[0].z;
    fleet[0].z += 40;
    fleet[1].z += 48;

    const player = createInitialPlayerState(fleet[0]);
    player.vehicleId = null;
    player.x = arenaX;
    player.z = arenaZ;
    player.y = 0;
    player.yaw = 0;

    const peds = createPedestrians(10, sidewalkGraph);
    const toughPed = peds.find((p) => p.hostile)!;
    toughPed.x = arenaX;
    toughPed.z = arenaZ - 1.1;
    toughPed.y = 0;

    // Punching a hostile local puts them into 'fight' mode and they punch back
    const events: CombatEvent[] = [];
    startPlayerAttack(player, false, { pedestrians: peds, activePedCount: peds.length }, events);
    const hpStart = player.hp;
    for (let i = 0; i < 160; i++) {
      events.push(
        ...stepCombatSystem(1 / 60, {
          player,
          blockHeld: false,
          vehicles: fleet,
          activeVehicle: null,
          trafficCars: [],
          activeTrafficCount: 0,
          pedestrians: peds,
          activePedCount: peds.length,
        }),
      );
      stepPedestrians(
        peds,
        fleet,
        1 / 60,
        [],
        blueprint.colliders,
        player.x,
        player.z,
        blueprint.propObbs,
        {
          elapsed: i / 60,
          sidewalkGraph,
          activeCount: peds.length,
          activeTrafficCount: 0,
          playerTarget: {
            x: player.x,
            z: player.z,
            onFoot: true,
            alive: player.hp > 0 && player.koTimer <= 0,
          },
        },
      );
      if (toughPed.behaviorMode === 'fight' && player.hp < hpStart) break;
    }
    expect(toughPed.behaviorMode).toBe('fight');
    expect(player.hp).toBeLessThan(hpStart);

    // Finishing the hostile ped zeroes HP -> knockedOut = true + ko event
    toughPed.hp = 15;
    toughPed.attackCooldown = 0;
    player.attackTimer = 0;
    player.x = toughPed.x;
    player.z = toughPed.z + 1.1;
    player.yaw = 0;
    startPlayerAttack(player, true, { pedestrians: peds, activePedCount: peds.length }, events);
    const koEvents: CombatEvent[] = [];
    for (let i = 0; i < 35; i++) {
      koEvents.push(
        ...stepCombatSystem(1 / 60, {
          player,
          blockHeld: false,
          vehicles: fleet,
          activeVehicle: null,
          trafficCars: [],
          activeTrafficCount: 0,
          pedestrians: peds,
          activePedCount: peds.length,
        }),
      );
    }
    expect(toughPed.hp).toBe(0);
    expect(toughPed.knockedOut).toBe(true);
    expect(koEvents.some((e) => e.kind === 'ko' && (e.cashReward ?? 0) > 0)).toBe(true);

    // Vehicle heavy crash/damage -> wreck -> immobilized -> explosion blast -> traffic recycle
    const victimCar = fleet[0];
    const parkedNeighbor = fleet[1];
    parkedNeighbor.x = victimCar.x + 4.5;
    parkedNeighbor.z = victimCar.z;
    const traffic = createTrafficCars(blueprint.trafficNodes, 6);
    const tc = traffic[0];
    tc.x = victimCar.x - 4.0;
    tc.z = victimCar.z;
    const trafficHpBefore = tc.hp;

    victimCar.hp = 20;
    victimCar.lastCollisionImpact = 25;
    const blastEvents = stepCombatSystem(1 / 60, {
      player,
      blockHeld: false,
      vehicles: fleet,
      activeVehicle: null,
      trafficCars: traffic,
      activeTrafficCount: traffic.length,
      pedestrians: peds,
      activePedCount: peds.length,
    });
    expect(victimCar.hp).toBe(0);
    expect(victimCar.wrecked).toBe(true);
    expect(blastEvents.some((e) => e.kind === 'explosion')).toBe(true);
    expect(parkedNeighbor.hp).toBeLessThan(parkedNeighbor.maxHp);
    expect(tc.hp).toBeLessThan(trafficHpBefore);

    // Wrecked fleet car cannot accelerate
    victimCar.speed = 0;
    victimCar.vx = 0;
    victimCar.vz = 0;
    for (let i = 0; i < 30; i++) {
      stepVehiclePhysics(victimCar, { throttle: 1, steer: 0, handbrake: false }, 1 / 60, blueprint.colliders);
    }
    expect(Math.hypot(victimCar.vx, victimCar.vz)).toBeLessThan(0.05);

    // Relocating a wrecked traffic car restores full HP & non-wrecked state
    applyHealthDamage(tc, tc.maxHp + 10);
    tc.wrecked = true;
    relocateTrafficCarAway(tc, blueprint.trafficNodes, player.x, player.z);
    expect(tc.wrecked).toBe(false);
    expect(tc.hp).toBe(tc.maxHp);

    // Wrecked boats stop moving on water
    const boats = createCoastalBoatFleet();
    const movingBoat = boats.find((b) => !b.moored)!;
    const bx = movingBoat.x;
    const bz = movingBoat.z;
    movingBoat.wrecked = true;
    movingBoat.hp = 0;
    for (let i = 0; i < 60; i++) stepBoats(boats, 1 / 60);
    expect(movingBoat.x).toBe(bx);
    expect(movingBoat.z).toBe(bz);

    // Explosion blast helper also damages boats within radius
    const coastalTarget = boats[0];
    coastalTarget.wrecked = false;
    coastalTarget.hp = coastalTarget.maxHp;
    const directBlastEvents: CombatEvent[] = [];
    triggerExplosionBlast(
      coastalTarget.x + 2,
      coastalTarget.z,
      {
        player,
        vehicles: fleet,
        trafficCars: traffic,
        pedestrians: peds,
        boats,
      },
      directBlastEvents,
    );
    expect(coastalTarget.hp).toBeLessThan(coastalTarget.maxHp);

    // Save/load preserves player HP and vehicle HP
    player.hp = 64.5;
    fleet[0].hp = 42;
    const save = serializeWorldState({
      cash: 1500,
      timeOfDayHours: 14,
      player,
      vehicles: fleet,
      missions: new MissionManager(),
      discoveredDistricts: new Set(['ocean-drive']),
    });
    const parsed = parseAndValidateSaveData(JSON.stringify(save));
    expect(parsed).not.toBeNull();
    expect(parsed!.player.hp).toBeCloseTo(64.5, 1);
    expect(parsed!.vehicles[0].hp).toBeCloseTo(42, 1);
  });

  it('destroys street props and bursts fire hydrants, disabling their OBB collision', () => {
    const propRegistry = createDestructibleProps(blueprint);
    const hydrant = propRegistry.props.find((p) => p.kind === 'hydrant' && p.obb !== null)!;
    const bench = propRegistry.props.find((p) => p.kind === 'bench' && p.obb !== null)!;
    expect(hydrant).toBeDefined();
    expect(bench).toBeDefined();

    const startVeh = createVehicleState(DEFAULT_VEHICLES[0]);
    const player = createInitialPlayerState(startVeh);
    player.vehicleId = null;

    // Stand directly behind the hydrant facing it and finish it with heavy strikes
    const fwdToHydrant = { x: 0, z: -1 };
    player.x = hydrant.x - fwdToHydrant.x * 1.1;
    player.z = hydrant.z - fwdToHydrant.z * 1.1;
    player.y = hydrant.y;
    player.yaw = 0;

    // Confirm OBB initially blocks a pedestrian circle right at the hydrant edge
    const hitBefore = resolveCircleOBB(hydrant.x + 0.1, hydrant.z, 0.45, hydrant.obb!);
    expect(hitBefore.hit).toBe(true);

    const events: CombatEvent[] = [];
    for (let strike = 0; strike < 3 && !hydrant.broken; strike++) {
      player.attackTimer = 0;
      startPlayerAttack(player, true, {}, events);
      for (let f = 0; f < 30; f++) {
        events.push(
          ...stepCombatSystem(1 / 60, {
            player,
            blockHeld: false,
            vehicles: [],
            activeVehicle: null,
            trafficCars: [],
            activeTrafficCount: 0,
            pedestrians: [],
            activePedCount: 0,
            propRegistry,
          }),
        );
        if (player.attackTimer <= 0) break;
      }
    }

    expect(hydrant.hp).toBe(0);
    expect(hydrant.broken).toBe(true);
    expect(hydrant.geyserTimer).toBeGreaterThan(10);
    expect(hydrant.obb!.disabled).toBe(true);
    expect(events.some((e) => e.kind === 'hydrant-burst' && e.propKind === 'hydrant')).toBe(true);

    // Once broken, OBB collision lets entities pass freely
    const hitAfter = resolveCircleOBB(hydrant.x + 0.1, hydrant.z, 0.45, hydrant.obb!);
    expect(hitAfter.hit).toBe(false);

    // Vehicle slamming into a bench shatters it and disables its OBB
    const ramCar = createVehicleState(DEFAULT_VEHICLES[0]);
    ramCar.x = bench.x;
    ramCar.z = bench.z;
    ramCar.lastCollisionImpact = 25;
    ramCar.lastImpactNx = 0;
    ramCar.lastImpactNz = -1;
    ramCar.lastHitPropObb = bench.obb;
    const ramEvents = stepCombatSystem(1 / 60, {
      player,
      blockHeld: false,
      vehicles: [ramCar],
      activeVehicle: ramCar,
      trafficCars: [],
      activeTrafficCount: 0,
      pedestrians: [],
      activePedCount: 0,
      propRegistry,
    });
    expect(bench.broken).toBe(true);
    expect(bench.obb!.disabled).toBe(true);
    expect(ramEvents.some((e) => e.kind === 'prop-break' && e.propKind === 'bench')).toBe(true);
  });

  it('triggers indoor security guard retaliation, player KO recovery, and Left-Click tap vs drag distinction', () => {
    // 1. Interior combat: find an interior with a Security guard on ground floor + another NPC
    const club = INTERIORS.find(
      (i) =>
        i.npcs.some((n) => (n.floor ?? 0) === 0 && /security|bouncer/i.test(n.role)) &&
        i.npcs.some((n) => (n.floor ?? 0) === 0 && !/security|bouncer/i.test(n.role)),
    )!;
    expect(club).toBeDefined();

    const guard = club.npcs.find((n) => (n.floor ?? 0) === 0 && /security|bouncer/i.test(n.role))!;
    const patron = club.npcs.find((n) => (n.floor ?? 0) === 0 && !/security|bouncer/i.test(n.role))!;
    const origGuardX = guard.x;
    const origGuardZ = guard.z;
    ensureNpcHealth(guard);
    ensureNpcHealth(patron);
    guard.x = patron.x + 0.8;
    guard.z = patron.z + 1.1;
    guard.hp = guard.maxHp;
    guard.knockedOut = false;
    guard.hostile = false;
    patron.hp = patron.maxHp;
    patron.knockedOut = false;
    patron.hostile = false;

    const baseVeh = createVehicleState(DEFAULT_VEHICLES[0]);
    const player = createInitialPlayerState(baseVeh);
    player.vehicleId = null;
    player.y = INTERIOR_ORIGIN_Y;
    player.x = patron.x;
    player.z = patron.z + 1.1;
    player.yaw = 0;

    const events: CombatEvent[] = [];
    startPlayerAttack(
      player,
      false,
      { interior: club, currentFloor: 0 },
      events,
    );
    const hpStart = player.hp;
    for (let i = 0; i < 160; i++) {
      events.push(
        ...stepCombatSystem(1 / 60, {
          player,
          blockHeld: false,
          vehicles: [],
          activeVehicle: null,
          trafficCars: [],
          activeTrafficCount: 0,
          pedestrians: [],
          activePedCount: 0,
          activeInterior: club,
          openDoorIds: new Set(),
        }),
      );
      if (guard.hostile && player.hp < hpStart) break;
    }
    expect(patron.hp!).toBeLessThan(patron.maxHp!);
    expect(guard.hostile).toBe(true);
    expect(player.hp).toBeLessThan(hpStart);

    // Taking fatal damage knocks player out -> respawn restores full HP cleanly
    damagePlayer(player, player.hp + 50, events, { ignoreInvuln: true });
    expect(player.hp).toBe(0);
    expect(player.koTimer).toBeGreaterThan(0);
    expect(player.ragdollMode).toBe('downed');

    respawnKnockedOutPlayer(player, 10, 12, 0.5);
    expect(player.hp).toBe(PLAYER_MAX_HP);
    expect(player.koTimer).toBe(0);
    expect(player.ragdollMode).toBe('normal');

    // Clean up mutated shared interior NPC state for subsequent tests
    guard.x = origGuardX;
    guard.z = origGuardZ;
    guard.hp = guard.maxHp;
    guard.hostile = false;
    guard.knockedOut = false;
    guard.koTimer = 0;
    guard.attackTimer = 0;
    patron.hp = patron.maxHp;
    patron.hostile = false;
    patron.knockedOut = false;
    patron.koTimer = 0;

    // 2. Left click quick tap fires punchPressed, while camera orbit drag (> 6px) does NOT punch
    const winListeners = new Map<string, Array<(e: unknown) => void>>();
    const docListeners = new Map<string, Array<(e: unknown) => void>>();
    const canvasListeners = new Map<string, Array<(e: unknown) => void>>();
    const prevWin = (globalThis as unknown as { window?: unknown }).window;
    const prevDoc = (globalThis as unknown as { document?: unknown }).document;
    try {
      (globalThis as unknown as { window: unknown }).window = {
        addEventListener: (ev: string, fn: (e: unknown) => void) => {
          const list = winListeners.get(ev) ?? [];
          list.push(fn);
          winListeners.set(ev, list);
        },
        removeEventListener: () => {},
      };
      (globalThis as unknown as { document: unknown }).document = {
        pointerLockElement: null,
        addEventListener: (ev: string, fn: (e: unknown) => void) => {
          const list = docListeners.get(ev) ?? [];
          list.push(fn);
          docListeners.set(ev, list);
        },
        removeEventListener: () => {},
      };
      const fakeCanvas = {
        addEventListener: (ev: string, fn: (e: unknown) => void) => {
          const list = canvasListeners.get(ev) ?? [];
          list.push(fn);
          canvasListeners.set(ev, list);
        },
        removeEventListener: () => {},
        requestPointerLock: () => {},
      } as unknown as HTMLCanvasElement;

      const input = new InputManager(fakeCanvas);
      // Quick non-drag click at (200, 200) -> tap triggers punchPressed
      for (const fn of canvasListeners.get('mousedown') ?? []) {
        fn({ button: 0, clientX: 200, clientY: 200 });
      }
      for (const fn of winListeners.get('mouseup') ?? []) {
        fn({ button: 0, clientX: 201, clientY: 201 });
      }
      expect(input.poll().punchPressed).toBe(true);
      expect(input.poll().punchPressed).toBe(false);

      // Orbit drag (> 6px motion) must NOT fire a punch
      for (const fn of canvasListeners.get('mousedown') ?? []) {
        fn({ button: 0, clientX: 200, clientY: 200 });
      }
      for (const fn of winListeners.get('mousemove') ?? []) {
        fn({ clientX: 225, clientY: 200, movementX: 25, movementY: 0 });
      }
      for (const fn of winListeners.get('mouseup') ?? []) {
        fn({ button: 0, clientX: 225, clientY: 200 });
      }
      expect(input.poll().punchPressed).toBe(false);

      input.dispose();
    } finally {
      (globalThis as unknown as { window?: unknown }).window = prevWin;
      (globalThis as unknown as { document?: unknown }).document = prevDoc;
    }
  });

  it('extends arms and leg cleanly on the real Ready Player Me avatar GLTF during jab, cross, heavy kick, and guard poses', async () => {
    const prevSelf = (globalThis as unknown as { self?: unknown }).self;
    const prevCreateBitmap = (globalThis as unknown as { createImageBitmap?: unknown }).createImageBitmap;
    try {
      (globalThis as unknown as { self: unknown }).self = globalThis;
      (globalThis as unknown as { createImageBitmap: unknown }).createImageBitmap = async () => ({
        width: 1,
        height: 1,
        close() {},
      });

      const loader = new GLTFLoader();
      const buf = fs.readFileSync(path.resolve(__dirname, '../public/assets/models/avatar_5.glb'));
      const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
      const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) =>
        loader.parse(ab, '', resolve, reject),
      );

      const avatar = gltf.scene;
      const parent = new THREE.Group();
      avatar.rotation.y = Math.PI;
      parent.add(avatar);

      // Snapshot rest pose quaternions & positions
      const restQuats = new Map<string, THREE.Quaternion>();
      avatar.traverse((o) => restQuats.set(o.name, o.quaternion.clone()));
      parent.updateMatrixWorld(true);
      const wp = (name: string) => avatar.getObjectByName(name)!.getWorldPosition(new THREE.Vector3());
      const restLHand = wp('LeftHand');
      const restRHand = wp('RightHand');
      const restRFoot = wp('RightFoot');

      const resetRest = () => {
        avatar.traverse((o) => {
          const q = restQuats.get(o.name);
          if (q) o.quaternion.copy(q);
        });
        parent.updateMatrixWorld(true);
      };

      // Jab extends LeftHand strongly toward forward (-Z)
      resetRest();
      applyCombatPoseOverlay(avatar, { attackKind: 'jab', attackTimer: 0.14, attackDuration: 0.25 });
      parent.updateMatrixWorld(true);
      const jabLHand = wp('LeftHand');
      expect(jabLHand.z).toBeLessThan(restLHand.z - 0.3);

      // Cross extends RightHand strongly toward forward (-Z)
      resetRest();
      applyCombatPoseOverlay(avatar, { attackKind: 'cross', attackTimer: 0.16, attackDuration: 0.28 });
      parent.updateMatrixWorld(true);
      const crossRHand = wp('RightHand');
      expect(crossRHand.z).toBeLessThan(restRHand.z - 0.3);

      // Heavy strike kicks RightFoot forward & upward
      resetRest();
      applyCombatPoseOverlay(avatar, { attackKind: 'heavy', attackTimer: 0.24, attackDuration: 0.44 });
      parent.updateMatrixWorld(true);
      const kickRFoot = wp('RightFoot');
      expect(kickRFoot.z).toBeLessThan(restRFoot.z - 0.25);
      expect(kickRFoot.y).toBeGreaterThan(restRFoot.y + 0.35);

      // Guard raises both fists forward and up
      resetRest();
      applyCombatPoseOverlay(avatar, {
        attackKind: 'none',
        attackTimer: 0,
        attackDuration: 0,
        blocking: true,
      });
      parent.updateMatrixWorld(true);
      const guardLHand = wp('LeftHand');
      const guardRHand = wp('RightHand');
      expect(guardLHand.z).toBeLessThan(restLHand.z - 0.12);
      expect(guardRHand.z).toBeLessThan(restRHand.z - 0.12);
      expect(guardLHand.y).toBeGreaterThan(restLHand.y + 0.25);
      expect(guardRHand.y).toBeGreaterThan(restRHand.y + 0.25);

      // Grounded / Downed / Get-Up checks on the same real Ready Player Me avatar rig:
      // 1. ragdollFrozen must NEVER trigger mid-air Jump animation
      const dummyIdle = new THREE.AnimationClip('Idle', 1.0, []);
      const dummyJump = new THREE.AnimationClip('Jump', 1.0, []);
      const rig = createHumanRigController(avatar, [dummyIdle, dummyJump]);
      rig.update(0.016, 0, false, true, 0, true);
      expect(rig.getActiveMode()).not.toBe('jump');

      // 2. Grounded prone & supine poses keep all limbs resting flush on top of pavement (zero underground burial or sky limbs)
      resetRest();
      parent.remove(avatar);
      const entityRoot = new THREE.Group();
      const tumblePivot = new THREE.Group();
      tumblePivot.position.y = 0.92;
      entityRoot.add(tumblePivot);
      avatar.position.y = -0.92;
      tumblePivot.add(avatar);
      const rest = captureAvatarRestPose(avatar);

      for (const pitch of [-Math.PI * 0.5, Math.PI * 0.5]) {
        tumblePivot.position.y = computeTumblePivotY(pitch, 0, 'downed');
        tumblePivot.rotation.set(pitch, 0, 0);
        applyGroundedPose(avatar, pitch, 0, 'downed', 3);
        entityRoot.updateMatrixWorld(true);
        for (const boneName of ['Head', 'Spine2', 'Hips', 'LeftHand', 'RightHand', 'LeftFoot', 'RightFoot']) {
          const p = wp(boneName);
          expect(p.y, `pitch=${pitch.toFixed(2)} ${boneName} must stay above pavement`).toBeGreaterThanOrEqual(0.03);
          expect(p.y, `pitch=${pitch.toFixed(2)} ${boneName} must not stick up in the air`).toBeLessThanOrEqual(0.32);
        }
        // Sneakers/feet must rest flush on pavement (never floating 25cm in the air!)
        expect(wp('LeftFoot').y).toBeLessThanOrEqual(0.14);
        expect(wp('RightFoot').y).toBeLessThanOrEqual(0.14);
      }

      // 3. Vector-aimed get-up 'kneel' & 'crouch' stages must stay symmetric & evenly grounded (zero flamingo leg!)
      tumblePivot.position.y = 0.92;
      tumblePivot.rotation.set(0, 0, 0);
      const kneel = buildGetUpStageQuats(avatar, rest.quats, 'kneel');
      for (const [k, q] of kneel) {
        const b = avatar.getObjectByName(k);
        if (b) b.quaternion.copy(q);
      }
      const hips = avatar.getObjectByName('Hips')!;
      hips.position.y = rest.hipsPos.y * 0.46;
      entityRoot.updateMatrixWorld(true);
      const klh = wp('LeftHand');
      const krh = wp('RightHand');
      expect(Math.abs(klh.y - krh.y)).toBeLessThan(0.04);
      expect(Math.abs(klh.x + krh.x)).toBeLessThan(0.04);

      const crouch = buildGetUpStageQuats(avatar, rest.quats, 'crouch');
      for (const [k, q] of crouch) {
        const b = avatar.getObjectByName(k);
        if (b) b.quaternion.copy(q);
      }
      hips.position.y = rest.hipsPos.y * 0.72;
      entityRoot.updateMatrixWorld(true);
      expect(Math.abs(wp('LeftFoot').y - wp('RightFoot').y)).toBeLessThan(0.05);

      // 4. Gimbal-lock-free cone clamping bounds extreme rotations symmetrically without flipping
      const qRest = new THREE.Quaternion();
      const qExtreme = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0.3, -0.5).normalize(), 2.8);
      clampQuatConeFromRest(qExtreme, qRest, 0.55, 0);
      const clampedAngle = 2 * Math.acos(Math.min(1, Math.abs(qRest.dot(qExtreme))));
      expect(clampedAngle).toBeLessThanOrEqual(0.56);
    } finally {
      (globalThis as unknown as { self?: unknown }).self = prevSelf;
      (globalThis as unknown as { createImageBitmap?: unknown }).createImageBitmap = prevCreateBitmap;
    }
  });
});
