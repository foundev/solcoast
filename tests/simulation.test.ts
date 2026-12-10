import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import {
  ENGINE_SYNTH_PROFILES,
  computeSpatialPanGain,
  detectInteriorFootstepSurface,
  detectOutdoorFootstepSurface,
} from '../src/core/audio';
import { InputManager } from '../src/core/input';
import { SpatialHash2D, buildColliderSpatialHash, buildObbSpatialHash } from '../src/core/spatialHash';
import { buildLaneGraph, getLaneByNodes, sampleRoadLane } from '../src/world/laneGraph';
import { buildSidewalkGraph } from '../src/world/sidewalkGraph';
import { resolveCircleOBB } from '../src/core/math';
import {
  SIGNAL_CYCLE_SEC,
  createTrafficSignalController,
  evaluateSignalPhase,
} from '../src/world/trafficSignals';
import { createCoastalBoatFleet, stepBoats } from '../src/entities/boats';
import { createSculptedCarBodyGeometry, createSculptedCabinGeometry } from '../src/entities/carGeometry';
import {
  applyAnnoyedBehindPose,
  applyBodyScannerPose,
  applyLuggageTransferPose,
  applyPersonMannerismPose,
  applyPhoneDistractedPose,
  applySecurityGesturePose,
  applyStrollerPushPose,
  captureAvatarRestPose,
  createHumanRigController,
  createPersonPersonality,
} from '../src/entities/humanRig';
import { buildQueuePath, PedestrianQueueSim } from '../src/world/queueSimulation';
import {
  PED_RENDER_DIST,
  STROLL_ROUTES,
  createPedestrians,
  stepPedestrians,
} from '../src/entities/pedestrians';
import {
  BIKE_FIT,
  applyCyclingPose,
  applySeatedDrivingPose,
  computeCharacterPose,
  computeSafeExitPosition,
  createInitialPlayerState,
  createPlayerMesh,
  findNearestVehicle,
  stepPlayerCombat,
  stepPlayerOnFoot,
  triggerPlayerMeleeAttack,
} from '../src/entities/player';
import {
  TRAFFIC_RENDER_DIST,
  createTrafficCars,
  findNearestTrafficCar,
  getOrBuildLaneGraph,
  relocateTrafficCarAway,
  stepTraffic,
} from '../src/entities/traffic';
import {
  DEFAULT_VEHICLES,
  DRIVER_SEAT_OFFSETS,
  MODEL_SPEC_TABLE,
  computeGear,
  computeGroundSlopeTilt,
  createVehicleConfigForModel,
  createVehicleState,
  formatVehicleGear,
  getModelDisplayName,
  resolveVehiclePairCollisions,
  speedToMph,
  stepVehiclePhysics,
} from '../src/entities/vehicle';
import { RagdollPhysicsWorld } from '../src/systems/ragdollWorld';
import { DRACO_DECODER_PATH, INTERIOR_PROP_KINDS, INTERIOR_TEXTURE_KEYS } from '../src/world/assets';
import { ESTATE_LOTS, PORT_YARD_BLOCK_RECTS, TRAILER_LOTS, createCityBlueprint, getGroundHeight, isDeepWater, isOnCityBlockSidewalk } from '../src/world/cityData';
import {
  FLOOR_STRIDE_Y,
  INTERIOR_ORIGIN_Y,
  INTERIORS,
  findNearbyBuildingEntrance,
  findNearbyInteriorDoor,
  findNearbyInteriorElevator,
  findNearbyInteriorNpc,
  getFloorFromPlayerY,
  getInteriorRoomAt,
  getVisualFloorBaseY,
  interiorLocalToWorld,
  stepInteriorPatrols,
  stepPlayerInInterior,
} from '../src/world/interiors';

describe('Driving, On-Foot & Traffic Simulation', () => {
  const blueprint = createCityBlueprint();

  it('accelerates, steers, drifts, and tracks odometer on modern vehicles', () => {
    const car = createVehicleState(DEFAULT_VEHICLES[0]);
    const startZ = car.z;

    // Accelerate north along Ocean Drive for 2 seconds
    for (let i = 0; i < 120; i++) {
      stepVehiclePhysics(car, { throttle: 1, steer: 0, handbrake: false }, 1 / 60, blueprint.colliders);
    }

    expect(car.z).toBeLessThan(startZ - 20);
    expect(speedToMph(car.speed)).toBeGreaterThan(55);
    expect(car.odometerMeters).toBeGreaterThan(20);
    expect(computeGear(car.speed)).not.toBe('N');

    // Handbrake drift turn to the right
    const yawBefore = car.yaw;
    for (let i = 0; i < 30; i++) {
      stepVehiclePhysics(car, { throttle: 0.4, steer: 1, handbrake: true }, 1 / 60, blueprint.colliders);
    }
    expect(car.yaw).toBeGreaterThan(yawBefore + 0.3);
    expect(car.drifting).toBe(true);
  });

  it('pedals bicycles with synced cadence, lean-into-turns, no reverse, and standstill foot-down lean', () => {
    const bike = createVehicleState(
      createVehicleConfigForModel('test-bike', 'bike_cruiser', 140, 80, 0),
    );
    expect(bike.halfWidth).toBe(0.3);
    expect(bike.halfLength).toBe(0.92);

    // Pedal hard for 3 s: speed builds, cranks follow road speed, never negative.
    let minSpeed = Infinity;
    for (let i = 0; i < 180; i++) {
      stepVehiclePhysics(bike, { throttle: 1, steer: 0, handbrake: false }, 1 / 60, blueprint.colliders);
      minSpeed = Math.min(minSpeed, bike.speed);
    }
    expect(minSpeed).toBeGreaterThanOrEqual(0);
    expect(bike.speed).toBeGreaterThan(5);
    expect(bike.pedaling).toBe(true);
    expect(bike.crankOmega).toBeGreaterThan(3);
    expect(bike.crankAngle).toBeGreaterThan(2); // &gt; 1/3 turn sustained
    expect(Number.parseInt(formatVehicleGear(bike), 10)).toBeGreaterThan(30); // cadence rpm

    // Lean into a right turn at speed (negative roll = right side down).
    for (let i = 0; i < 30; i++) {
      stepVehiclePhysics(bike, { throttle: 0.6, steer: 1, handbrake: false }, 1 / 60, blueprint.colliders);
    }
    expect(bike.rollTilt).toBeLessThan(-0.05);
    expect(bike.drifting).toBe(false);

    // Coast: cranks freewheel down while the bike keeps rolling.
    const speedBeforeCoast = bike.speed;
    for (let i = 0; i < 60; i++) {
      stepVehiclePhysics(bike, { throttle: 0, steer: 0, handbrake: false }, 1 / 60, blueprint.colliders);
    }
    expect(bike.crankOmega).toBeLessThan(1.5);
    expect(bike.speed).toBeGreaterThan(1);

    // Brake to a stop with reverse throttle: never rolls backward.
    for (let i = 0; i < 300 && bike.speed > 0.02; i++) {
      stepVehiclePhysics(bike, { throttle: -1, steer: 0, handbrake: false }, 1 / 60, blueprint.colliders);
      expect(bike.speed).toBeGreaterThanOrEqual(-0.001);
    }
    expect(bike.speed).toBeLessThan(0.05);
    const stopX = bike.x;
    const stopZ = bike.z;
    for (let i = 0; i < 60; i++) {
      stepVehiclePhysics(bike, { throttle: -1, steer: 0, handbrake: false }, 1 / 60, blueprint.colliders);
    }
    expect(Math.abs(bike.x - stopX)).toBeLessThan(0.15);
    expect(Math.abs(bike.z - stopZ)).toBeLessThan(0.15);

    // Standstill: foot-down blend engages and the bike rests leaned on that side.
    expect(bike.bikeStandBlend).toBeGreaterThan(0.9);
    expect(bike.rollTilt).toBeLessThan(-0.1);
    expect(speedBeforeCoast).toBeGreaterThan(bike.speed);

    // Wrecked: pedaling stops and the frame tips all the way onto its side.
    bike.wrecked = true;
    bike.speed = 3;
    for (let i = 0; i < 120; i++) {
      stepVehiclePhysics(bike, { throttle: 1, steer: 0, handbrake: false }, 1 / 60, blueprint.colliders);
    }
    expect(bike.pedaling).toBe(false);
    expect(Math.abs(bike.rollTilt)).toBeGreaterThan(1.0);
  });

  it('port container stacks are solid for the player, cars, and bicycles', () => {
    const walk = (cameraYaw: number) => ({ forward: 1, right: 0, sprint: true, jump: false, cameraYaw });
    const runInto = (sx: number, sz: number, cameraYaw: number, steps = 240) => {
      const p = createInitialPlayerState(null);
      p.x = sx; p.z = sz; p.y = getGroundHeight(sx, sz);
      for (let i = 0; i < steps; i++) {
        stepPlayerOnFoot(p, walk(cameraYaw), 1 / 60, blueprint.colliders, []);
      }
      return p;
    };

    // Every yard block rect has a solid collider: sprinting at each face stops.
    // (approach points sit on open aprons/roads outside the rects)
    const approaches: Array<{ rect: number; x: number; z: number; yaw: number; axis: 'x' | 'z'; face: number }> = [
      { rect: 0, x: -575, z: 234, yaw: Math.PI / 2, axis: 'x', face: PORT_YARD_BLOCK_RECTS[0].minX }, // west bay
      { rect: 1, x: -600, z: 246.9, yaw: Math.PI / 2, axis: 'x', face: PORT_YARD_BLOCK_RECTS[1].minX }, // west-end south row
      { rect: 2, x: -463, z: 234, yaw: Math.PI / 2, axis: 'x', face: PORT_YARD_BLOCK_RECTS[2].minX }, // east bay -453
      { rect: 3, x: -421, z: 252, yaw: 0, axis: 'z', face: PORT_YARD_BLOCK_RECTS[3].maxZ }, // east south rows (from south)
      { rect: 4, x: -399, z: 234, yaw: Math.PI / 2, axis: 'x', face: PORT_YARD_BLOCK_RECTS[4].minX }, // east bays -389/-377
    ];
    for (const a of approaches) {
      const p = runInto(a.x, a.z, a.yaw);
      const pos = a.axis === 'x' ? p.x : p.z;
      if (a.axis === 'x') {
        expect(pos).toBeLessThan(a.face - 0.2);
        expect(pos).toBeGreaterThan(a.face - 1.2);
      } else {
        expect(pos).toBeGreaterThan(a.face + 0.2);
        expect(pos).toBeLessThan(a.face + 1.2);
      }
    }

    // Reefer row + quay transfer stacks are solid too.
    const reefer = runInto(-570, 213, Math.PI);
    expect(reefer.z).toBeGreaterThan(216.9);
    expect(reefer.z).toBeLessThan(217.3);

    // A car and a bicycle are both stopped by the stacks (no drive-through).
    const suv = createVehicleState(createVehicleConfigForModel('probe-suv', 'suv', -590, 234, Math.PI / 2));
    for (let i = 0; i < 300; i++) {
      stepVehiclePhysics(suv, { throttle: 1, steer: 0, handbrake: false }, 1 / 60, blueprint.colliders);
    }
    expect(suv.x).toBeLessThan(-572);

    const bike = createVehicleState(createVehicleConfigForModel('probe-bike', 'bike_cruiser', -466, 234, Math.PI / 2));
    for (let i = 0; i < 420; i++) {
      stepVehiclePhysics(bike, { throttle: 1, steer: 0, handbrake: false }, 1 / 60, blueprint.colliders);
    }
    expect(bike.x).toBeLessThan(PORT_YARD_BLOCK_RECTS[2].minX - 0.4);
  });

  it('north-plains town: estates wall/gate, mansions, trailers, and highway median are solid', () => {
    const walk = (cameraYaw: number) => ({ forward: 1, right: 0, sprint: true, jump: false, cameraYaw });
    const runInto = (sx: number, sz: number, cameraYaw: number, steps = 360) => {
      const p = createInitialPlayerState(null);
      p.x = sx; p.z = sz; p.y = getGroundHeight(sx, sz);
      for (let i = 0; i < steps; i++) {
        stepPlayerOnFoot(p, walk(cameraYaw), 1 / 60, blueprint.colliders, []);
      }
      return p;
    };

    // Plains plateau is dry, level land (not ocean).
    expect(getGroundHeight(-300, -1000)).toBeGreaterThan(0.3);
    expect(isDeepWater(-300, -1000)).toBe(false);
    expect(isDeepWater(-200, -900)).toBe(false); // expressway corridor

    // Estates perimeter wall blocks away from the gate (south wall z=-1096).
    const wallHit = runInto(-300, -1088, 0); // walk north (-Z) into the wall
    expect(wallHit.z).toBeGreaterThan(-1096.5);
    expect(wallHit.z).toBeLessThan(-1095.0);

    // The gate gap (x -214..-186) is passable: walking north at x=-200 enters.
    const throughGate = runInto(-200, -1088, 0, 180);
    expect(throughGate.z).toBeLessThan(-1105);

    // A mansion blocks — at its closed front door (porch steps are walkable,
    // the portico is open air; the door leaf at the front wall stops the walk).
    const mansion = runInto(ESTATE_LOTS[0].x, ESTATE_LOTS[0].z - 16, Math.PI);
    expect(mansion.z).toBeGreaterThan(ESTATE_LOTS[0].z - 6.9);
    expect(mansion.z).toBeLessThan(ESTATE_LOTS[0].z - 6.2);

    // A trailer collider blocks.
    const t0 = TRAILER_LOTS[0];
    const trailerHit = runInto(t0.x, t0.z - 8, Math.PI, 240);
    expect(trailerHit.z).toBeGreaterThan(t0.z - 3.4);
    expect(trailerHit.z).toBeLessThan(t0.z - 2.4);

    // Highway median barrier blocks crossing at mid-block (z=-900, plains).
    const medianHit = runInto(-212, -900, Math.PI / 2); // walk east (+X) into median
    expect(medianHit.x).toBeGreaterThan(-201.6);
    expect(medianHit.x).toBeLessThan(-200.6);

    // The median gaps at trailer-park street crossings (z=-985): eastbound
    // across the highway corridor and into the park's east section is open.
    const medianGap = runInto(-212, -985, Math.PI / 2);
    expect(medianGap.x).toBeGreaterThan(-170);

    // The expressway itself is never fenced across: walking/driving north on
    // the west carriageway passes the trailer park's south (z=-928) and north
    // (z=-1065) fence lines through the open highway corridor.
    const hwyWalk = runInto(-205, -1040, 0, 300);
    expect(hwyWalk.z).toBeLessThan(-1085);

    const hwyDrive = createVehicleState(
      createVehicleConfigForModel('probe-hwy', 'suv', -205, -880, 0),
    );
    for (let i = 0; i < 600; i++) {
      stepVehiclePhysics(hwyDrive, { throttle: 1, steer: 0, handbrake: false }, 1 / 60, blueprint.colliders);
    }
    expect(hwyDrive.z).toBeLessThan(-1100); // through both fence lines + estates gate gap
  });

  it('suburb objects are solid: no driving or walking through wings, hedges, sheds, campers, boats, poles', () => {
    const walk = (cameraYaw: number) => ({ forward: 1, right: 0, sprint: true, jump: false, cameraYaw });
    const runInto = (sx: number, sz: number, cameraYaw: number, steps = 360) => {
      const p = createInitialPlayerState(null);
      p.x = sx; p.z = sz; p.y = getGroundHeight(sx, sz);
      for (let i = 0; i < steps; i++) {
        stepPlayerOnFoot(p, walk(cameraYaw), 1 / 60, blueprint.colliders, [], [], [], blueprint.propObbs);
      }
      return p;
    };
    const drive = (sx: number, sz: number, yaw: number, steps = 600) => {
      const v = createVehicleState(createVehicleConfigForModel('probe-suburb', 'suv', sx, sz, yaw));
      for (let i = 0; i < steps; i++) {
        stepVehiclePhysics(v, { throttle: 1, steer: 0, handbrake: false }, 1 / 60, blueprint.colliders, blueprint.propObbs);
      }
      return v;
    };

    // Mansion garage wing (variant 0: garage local x=+14, lot faces -1 so garage spans x lot.x-19.5..lot.x-8.5).
    // The old ±11m blanket collider let cars straight through this wing.
    // (Drive at lot.x-17: the lot palm at lot.x-13 correctly clips a car aimed at garage centre.)
    const lot0 = ESTATE_LOTS[0];
    const garX = lot0.x - 17;
    const garHit = drive(garX, lot0.z - 20, Math.PI);
    expect(garHit.z).toBeLessThan(lot0.z - 5.5);
    expect(garHit.z).toBeGreaterThan(lot0.z - 9.5);

    // Front hedge segment blocks from inside the yard (walk north at local x=+5).
    const hedge = runInto(lot0.x - 5, lot0.z - 12, 0, 240);
    expect(hedge.z).toBeGreaterThan(lot0.z - 16.2);
    expect(hedge.z).toBeLessThan(lot0.z - 14.5);

    // Pool coping blocks from behind the house (lot0 faces -1, pool sits south at z≈lot.z+11).
    const pool = runInto(lot0.x + 2, lot0.z + 20, 0, 240);
    expect(pool.z).toBeGreaterThan(lot0.z + 14.0);
    expect(pool.z).toBeLessThan(lot0.z + 15.3);

    // Camper van storage row (first camper west edge x=-468.85) blocks an eastbound car.
    const camper = drive(-495, -944, -Math.PI / 2);
    expect(camper.x).toBeLessThan(-469.5);

    // Fishing boat on its trailer (at x=-352,z=-941) blocks a northbound car from the south strip.
    const boat = drive(-352, -915, 0);
    expect(boat.z).toBeGreaterThan(-938.5);

    // Estates gate pillar (x=-185) blocks a westbound car on the wall line.
    const pillar = drive(-160, -1096, Math.PI / 2);
    expect(pillar.x).toBeGreaterThan(-184.2);

    // Dumpster at (-444,-990) blocks an eastbound car.
    const dumpster = drive(-470, -990, -Math.PI / 2);
    expect(dumpster.x).toBeLessThan(-446.2);

    // Storage shed behind a trailer (seed%4==1, facing -1) blocks a northbound walker.
    const shedLot = TRAILER_LOTS.find((l) => l.seed % 4 === 1 && l.facing === -1);
    expect(shedLot).toBeDefined();
    const sW = shedLot!.doubleWide ? 5.2 : 3.4;
    const sL = shedLot!.doubleWide ? 15 : 11;
    const shedX = shedLot!.x + (sL / 2 - 2);
    const shedZ = shedLot!.z + (sW / 2 + 2.2);
    const shed = runInto(shedX, shedZ + 7, 0, 240);
    expect(shed.z).toBeGreaterThan(shedZ + 0.9);
    expect(shed.z).toBeLessThan(shedZ + 2.0);

    // Utility pole at (-505,-979.5) blocks a northbound walker.
    const pole = runInto(-505, -970, 0, 240);
    expect(pole.z).toBeGreaterThan(-979.6);
    expect(pole.z).toBeLessThan(-978.2);

    // Pavilion post at (-41.8,-944.6) blocks a northbound walker.
    const post = runInto(-41.8, -938, 0, 240);
    expect(post.z).toBeGreaterThan(-944.4);
    expect(post.z).toBeLessThan(-943.7);
  });

  it('cyclist pose: feet ride the pedals, hands reach the grips, torso leans forward', async () => {
    const prevSelf = (globalThis as unknown as { self?: unknown }).self;
    const prevCreateBitmap = (globalThis as unknown as { createImageBitmap?: unknown }).createImageBitmap;
    try {
      (globalThis as unknown as { self: unknown }).self = globalThis;
      (globalThis as unknown as { createImageBitmap: unknown }).createImageBitmap = async () => ({ width: 1, height: 1, close() {} });
      const loader = new GLTFLoader();
      const buf = fs.readFileSync(path.resolve(__dirname, '../public/assets/models/avatar_5.glb'));
      const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
      const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => loader.parse(ab, '', resolve, reject));
      const avatar = gltf.scene;
      avatar.rotation.y = Math.PI; // cloneProtagonist mount: Native +Z -> -Z forward
      const rest = captureAvatarRestPose(avatar);
      const root = new THREE.Group();
      const tumble = new THREE.Group();
      root.add(tumble);
      tumble.add(avatar);
      avatar.position.y = 0;
      const wp = (name: string) => avatar.getObjectByName(name)!.getWorldPosition(new THREE.Vector3());

      for (const [kind, fit] of Object.entries(BIKE_FIT)) {
        if (!fit) continue;
        root.position.set(fit.seat.x, fit.seat.y, fit.seat.z);
        for (const crankAngle of [0, Math.PI / 2, Math.PI]) {
          applyCyclingPose(avatar, rest.quats, fit, {
            crankAngle, crankOmega: 6, steerAngle: 0.15, pedaling: true, bikeStandBlend: 0, bikeStandSide: 1, rollTilt: 0,
          }, 1);
          root.updateMatrixWorld(true);
          const phase = -crankAngle; // forward pedalling traverses the circle wheels-sense
          const expR = new THREE.Vector3(0.155, fit.crank.y + Math.sin(phase) * 0.17 + 0.045, fit.crank.z - Math.cos(phase) * 0.17 + 0.05);
          const expL = new THREE.Vector3(-0.155, fit.crank.y + Math.sin(phase + Math.PI) * 0.17 + 0.045, fit.crank.z - Math.cos(phase + Math.PI) * 0.17 + 0.05);
          expect(wp('RightFoot').distanceTo(expR), `${kind}@${crankAngle} right foot on pedal`).toBeLessThan(0.07);
          expect(wp('LeftFoot').distanceTo(expL), `${kind}@${crankAngle} left foot on pedal`).toBeLessThan(0.07);
          expect(wp('RightHand').distanceTo(new THREE.Vector3(fit.grip.x, fit.grip.y, fit.grip.z)), `${kind} right hand on grip`).toBeLessThan(0.16);
          expect(wp('LeftHand').distanceTo(new THREE.Vector3(-fit.grip.x, fit.grip.y, fit.grip.z)), `${kind} left hand on grip`).toBeLessThan(0.16);
          expect(wp('Head').z, `${kind} torso leans forward`).toBeLessThan(wp('Hips').z - 0.08);
          const rFoot = wp('RightFoot');
          const toe = avatar.getObjectByName('RightFoot')!.children[0]?.getWorldPosition(new THREE.Vector3());
          expect(toe, `${kind} toe exists`).toBeDefined();
          expect(toe!.z, `${kind} toe points forward`).toBeLessThan(rFoot.z - 0.05);
        }
        // Direction: as crankAngle increases (forward pedalling), the right
        // foot at the FRONT of the circle must drive DOWN (power stroke) and
        // at the TOP must move FORWARD (-Z). Backwards pedalling fails both.
        const sweep: THREE.Vector3[] = [];
        for (let i = 0; i < 24; i++) {
          applyCyclingPose(avatar, rest.quats, fit, {
            crankAngle: (i * Math.PI) / 12, crankOmega: 6, steerAngle: 0, pedaling: true, bikeStandBlend: 0, bikeStandSide: 1, rollTilt: 0,
          }, 1);
          root.updateMatrixWorld(true);
          sweep.push(wp('RightFoot'));
        }
        let frontIdx = 0;
        for (let i = 1; i < sweep.length; i++) if (sweep[i].z < sweep[frontIdx].z) frontIdx = i;
        expect(sweep[(frontIdx + 1) % sweep.length].y, `${kind} front foot drives down`).toBeLessThan(sweep[frontIdx].y);
        let topIdx = 0;
        for (let i = 1; i < sweep.length; i++) if (sweep[i].y > sweep[topIdx].y) topIdx = i;
        expect(sweep[(topIdx + 1) % sweep.length].z, `${kind} top foot moves forward`).toBeLessThan(sweep[topIdx].z);
        // Standstill: down-side foot plants on the ground beside the bike.
        applyCyclingPose(avatar, rest.quats, fit, {
          crankAngle: 0, crankOmega: 0, steerAngle: 0, pedaling: false, bikeStandBlend: 1, bikeStandSide: 1, rollTilt: 0,
        }, 1);
        root.updateMatrixWorld(true);
        expect(wp('RightFoot').y, `${kind} standstill foot on ground`).toBeLessThan(0.25);
      }
    } finally {
      (globalThis as unknown as { self?: unknown }).self = prevSelf;
      (globalThis as unknown as { createImageBitmap?: unknown }).createImageBitmap = prevCreateBitmap;
    }
  });

  it('prevents vehicles from driving off into deep ocean water', () => {
    const car = createVehicleState(DEFAULT_VEHICLES[0]);
    car.x = 205;
    car.z = 20;
    car.yaw = Math.PI * 0.5; // Facing directly East into Atlantic Ocean

    for (let i = 0; i < 120; i++) {
      stepVehiclePhysics(car, { throttle: 1, steer: 0, handbrake: false }, 1 / 60, blueprint.colliders);
    }
    expect(car.x).toBeLessThanOrEqual(212.5);
  });

  it('allows seamlessly exiting a vehicle, walking/sprinting/jumping on foot, and re-entering', () => {
    const vehicles = DEFAULT_VEHICLES.map(createVehicleState);
    const car = vehicles[0];
    const player = createInitialPlayerState(car);
    expect(player.vehicleId).toBe(car.id);

    // Exit car cleanly onto street/sidewalk
    const exitPos = computeSafeExitPosition(car, blueprint.colliders);
    player.vehicleId = null;
    player.x = exitPos.x;
    player.y = exitPos.y;
    player.z = exitPos.z;

    const found = findNearestVehicle(player.x, player.z, vehicles);
    expect(found?.vehicle.id).toBe(car.id);

    // Walk + sprint North + jump
    const startZ = player.z;
    stepPlayerOnFoot(
      player,
      { forward: 1, right: 0, sprint: true, jump: true, cameraYaw: 0 },
      1 / 60,
      blueprint.colliders,
      vehicles,
    );
    expect(player.grounded).toBe(false);
    expect(player.y).toBeGreaterThan(0);

    for (let i = 0; i < 60; i++) {
      stepPlayerOnFoot(
        player,
        { forward: 1, right: 0, sprint: true, jump: false, cameraYaw: 0 },
        1 / 60,
        blueprint.colliders,
        vehicles,
      );
    }
    expect(player.z).toBeLessThan(startZ - 6);
    expect(player.walkedMeters).toBeGreaterThan(6);
    expect(player.grounded).toBe(true);
  });

  it('moves ambient AI traffic cars cleanly along road lanes', () => {
    const vehicles = DEFAULT_VEHICLES.map(createVehicleState);
    const traffic = createTrafficCars(blueprint.trafficNodes, 12);
    const initialPositions = traffic.map((c) => ({ x: c.x, z: c.z }));

    for (let i = 0; i < 90; i++) {
      stepTraffic(traffic, blueprint.trafficNodes, vehicles, 1 / 60);
    }

    const movedCount = traffic.filter(
      (c, i) => Math.hypot(c.x - initialPositions[i].x, c.z - initialPositions[i].z) > 2,
    ).length;
    expect(movedCount).toBeGreaterThanOrEqual(8);
  });

  it('never leaves cars hanging stopped inside an intersection box (deadlock regression)', () => {
    const signals = createTrafficSignalController(blueprint.trafficSignals);
    const graph = getOrBuildLaneGraph(blueprint.trafficNodes);
    const vehicles = DEFAULT_VEHICLES.map(createVehicleState);
    const traffic = createTrafficCars(blueprint.trafficNodes, 48);
    const focusX = -110;
    const focusZ = -20;
    const boxStoppedFor = new Map<number, number>();
    let maxBoxStopSec = 0;
    let laneTransitions = 0;
    const prevLane = new Map<number, number>();
    for (let f = 0; f < 1200; f++) {
      stepTraffic(traffic, blueprint.trafficNodes, vehicles, 1 / 60, blueprint.colliders, blueprint.propObbs, focusX, focusZ, [], {
        elapsed: f / 60,
        signals,
        laneGraph: graph,
        activeCount: traffic.length,
        activePedCount: 0,
      });
      for (const c of traffic) {
        if (c.connectorId >= 0 && c.speed < 0.5) {
          const t = (boxStoppedFor.get(c.id) ?? 0) + 1 / 60;
          boxStoppedFor.set(c.id, t);
          maxBoxStopSec = Math.max(maxBoxStopSec, t);
        } else {
          boxStoppedFor.set(c.id, 0);
        }
        const prev = prevLane.get(c.id);
        if (prev !== undefined && prev !== c.laneId) laneTransitions++;
        prevLane.set(c.id, c.laneId);
      }
    }
    // Cars may queue at stop lines, but nobody may freeze mid-junction for long
    // (the old in-box yield/severed-queue behavior froze cars for 20s+).
    expect(maxBoxStopSec).toBeLessThan(3);
    expect(laneTransitions).toBeGreaterThan(60);
  });

  it('bends character knees strictly backward (+Z) and elbows strictly forward (-Z) across walk, sprint, and jump', () => {
    const xAxis = new THREE.Vector3(1, 0, 0);
    const downLimb = new THREE.Vector3(0, -1, 0);

    const states = [
      { speed: 0, sprinting: false, grounded: true },
      { speed: 6.4, sprinting: false, grounded: true },
      { speed: 12.2, sprinting: true, grounded: true },
      { speed: 8.0, sprinting: true, grounded: false },
    ];

    for (const cfg of states) {
      for (let step = 0; step < 32; step++) {
        const phase = (step / 32) * Math.PI * 2;
        const player = createInitialPlayerState(null);
        player.speed = cfg.speed;
        player.sprinting = cfg.sprinting;
        player.grounded = cfg.grounded;
        player.walkPhase = phase;

        const pose = computeCharacterPose(player, step * 0.1);

        // Knees must ALWAYS bend backward (rotation.x <= 0 -> hanging calf rotates to +Z)
        expect(pose.leftKneeX).toBeLessThanOrEqual(0);
        expect(pose.rightKneeX).toBeLessThanOrEqual(0);
        const leftShinDir = downLimb.clone().applyAxisAngle(xAxis, pose.leftKneeX);
        const rightShinDir = downLimb.clone().applyAxisAngle(xAxis, pose.rightKneeX);
        expect(leftShinDir.z).toBeGreaterThanOrEqual(0);
        expect(rightShinDir.z).toBeGreaterThanOrEqual(0);

        // Elbows must ALWAYS bend forward (rotation.x >= 0 -> hanging forearm rotates to -Z)
        expect(pose.leftElbowX).toBeGreaterThanOrEqual(0);
        expect(pose.rightElbowX).toBeGreaterThanOrEqual(0);
        const leftForearmDir = downLimb.clone().applyAxisAngle(xAxis, pose.leftElbowX);
        const rightForearmDir = downLimb.clone().applyAxisAngle(xAxis, pose.rightElbowX);
        expect(leftForearmDir.z).toBeLessThanOrEqual(0);
        expect(rightForearmDir.z).toBeLessThanOrEqual(0);

        // Torso must lean forward (-Z) when moving
        if (cfg.speed > 1) {
          expect(pose.torsoPitchX).toBeLessThan(0);
        }
      }
    }
  });

  it('builds valid curved lofted car geometries and strolls sidewalk pedestrians cleanly', () => {
    for (const style of ['supercar', 'sedan', 'spyder', 'coupe'] as const) {
      const bodyGeo = createSculptedCarBodyGeometry(style);
      expect(bodyGeo.attributes.position.count).toBeGreaterThan(80);
      expect(bodyGeo.attributes.normal.count).toBe(bodyGeo.attributes.position.count);
      const cabinGeo = createSculptedCabinGeometry(style);
      expect(cabinGeo.attributes.position.count).toBeGreaterThan(50);
    }

    const vehicles = DEFAULT_VEHICLES.map(createVehicleState);
    const peds = createPedestrians(12);
    const startPos = peds.map((p) => ({ x: p.x, z: p.z }));
    for (let i = 0; i < 90; i++) {
      stepPedestrians(peds, vehicles, 1 / 60);
    }
    const walked = peds.filter((p, i) => Math.hypot(p.x - startPos[i].x, p.z - startPos[i].z) > 1.2).length;
    expect(walked).toBeGreaterThanOrEqual(8);
  });

  it('drives Ready Player Me civilian avatar with in-place optical mocap Idle, Walk, and Run clips', async () => {
    (globalThis as unknown as { self: unknown; createImageBitmap: unknown }).self = globalThis;
    (globalThis as unknown as { createImageBitmap: unknown }).createImageBitmap = async () => ({
      width: 1,
      height: 1,
      close() {},
    });

    const loader = new GLTFLoader();
    const loadLocal = (rel: string) =>
      new Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>((resolve, reject) => {
        const buf = fs.readFileSync(path.resolve(__dirname, '../public/assets', rel));
        const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
        loader.parse(ab, '', resolve, reject);
      });

    const [avatar, idleG, walkG, runG, jumpG] = await Promise.all([
      loadLocal('models/avatar_5.glb'),
      loadLocal('animations/anim_idle.glb'),
      loadLocal('animations/anim_walk.glb'),
      loadLocal('animations/anim_run.glb'),
      loadLocal('animations/anim_jump.glb'),
    ]);

    const clips = [
      Object.assign(idleG.animations[0].clone(), { name: 'Idle' }),
      Object.assign(walkG.animations[0].clone(), { name: 'Walk' }),
      Object.assign(runG.animations[0].clone(), { name: 'Run' }),
      Object.assign(jumpG.animations[0].clone(), { name: 'Jump' }),
    ];

    const model = avatar.scene;
    const rig = createHumanRigController(model, clips);
    const wp = (name: string) => model.getObjectByName(name)!.getWorldPosition(new THREE.Vector3());

    // 1. Idle: relaxed natural human stance with arms beside hips
    rig.update(0.016, 0, false, true, 0);
    model.updateMatrixWorld(true);
    const handL = wp('LeftHand');
    const handR = wp('RightHand');
    expect(Math.abs(handL.x)).toBeLessThan(0.32);
    expect(Math.abs(handR.x)).toBeLessThan(0.32);
    expect(wp('Hips').y).toBeGreaterThan(0.9);

    // 2. Run: allow 0.24s crossfade from Idle into Run, then verify horizontal root-motion stays in place
    //    (|hips.z| < 0.05) while real studio mocap arms counter-swing naturally!
    for (let warm = 0; warm < 8; warm++) {
      rig.update(0.03, 11.5, true, true, warm * 0.03);
    }
    let maxLeftAhead = 0;
    let maxRightAhead = 0;
    for (let step = 0; step < 30; step++) {
      rig.update(0.03, 11.5, true, true, (step + 8) * 0.03);
      model.updateMatrixWorld(true);
      const hips = wp('Hips');
      expect(Math.abs(hips.z)).toBeLessThan(0.05);
      const fL = wp('LeftFoot');
      const fR = wp('RightFoot');
      const hL = wp('LeftHand');
      const hR = wp('RightHand');
      if (fL.z - fR.z > 0.45) {
        expect(hR.z).toBeGreaterThan(hL.z + 0.1);
        maxRightAhead = Math.max(maxRightAhead, hR.z - hL.z);
      }
      if (fR.z - fL.z > 0.45) {
        expect(hL.z).toBeGreaterThan(hR.z + 0.1);
        maxLeftAhead = Math.max(maxLeftAhead, hL.z - hR.z);
      }
    }
    expect(maxLeftAhead).toBeGreaterThan(0.35);
    expect(maxRightAhead).toBeGreaterThan(0.35);
  });

  it('plays all 6 Blender 5.2 skeletal combat clips on the real protagonist rig and lands the 3-hit melee combo', async () => {
    const loader = new GLTFLoader();
    const loadLocal = (rel: string) =>
      new Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>((resolve, reject) => {
        const buf = fs.readFileSync(path.resolve(__dirname, '../public/assets', rel));
        const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
        loader.parse(ab, '', resolve, reject);
      });

    const [avatar, idleG, combatIdleG, punchLG, punchRG, kickG, blockG, hitReactG] = await Promise.all([
      loadLocal('models/avatar_5.glb'),
      loadLocal('animations/anim_idle.glb'),
      loadLocal('animations/anim_combat_idle.glb'),
      loadLocal('animations/anim_punch_l.glb'),
      loadLocal('animations/anim_punch_r.glb'),
      loadLocal('animations/anim_kick.glb'),
      loadLocal('animations/anim_block.glb'),
      loadLocal('animations/anim_hit_react.glb'),
    ]);

    const clips = [
      Object.assign(idleG.animations[0].clone(), { name: 'Idle' }),
      Object.assign(combatIdleG.animations[0].clone(), { name: 'CombatIdle' }),
      Object.assign(punchLG.animations[0].clone(), { name: 'PunchLeft' }),
      Object.assign(punchRG.animations[0].clone(), { name: 'PunchRight' }),
      Object.assign(kickG.animations[0].clone(), { name: 'Kick' }),
      Object.assign(blockG.animations[0].clone(), { name: 'Block' }),
      Object.assign(hitReactG.animations[0].clone(), { name: 'HitReact' }),
    ];

    const model = avatar.scene;
    const rig = createHumanRigController(model, clips);
    const wp = (name: string) => model.getObjectByName(name)!.getWorldPosition(new THREE.Vector3());

    // 1. Left Jab reaches cleanly forward (+Z in glTF space) at shoulder height
    expect(rig.playCombatAction('punchLeft')).toBe(true);
    let maxLeftPunchZ = -1;
    for (let i = 0; i < 14; i++) {
      rig.update(0.03, 0, false, true, i * 0.03, false, { combatStance: true });
      model.updateMatrixWorld(true);
      maxLeftPunchZ = Math.max(maxLeftPunchZ, wp('LeftHand').z);
    }
    expect(maxLeftPunchZ).toBeGreaterThan(0.45);

    // 2. Right Cross reaches cleanly forward (+Z)
    expect(rig.playCombatAction('punchRight')).toBe(true);
    let maxRightPunchZ = -1;
    for (let i = 0; i < 16; i++) {
      rig.update(0.03, 0, false, true, i * 0.03, false, { combatStance: true });
      model.updateMatrixWorld(true);
      maxRightPunchZ = Math.max(maxRightPunchZ, wp('RightHand').z);
    }
    expect(maxRightPunchZ).toBeGreaterThan(0.45);

    // 3. Front Snap Kick drives right foot high & far forward (+Z)
    expect(rig.playCombatAction('kick')).toBe(true);
    let maxKickZ = -1;
    let maxKickY = 0;
    for (let i = 0; i < 20; i++) {
      rig.update(0.03, 0, false, true, i * 0.03, false, { combatStance: true });
      model.updateMatrixWorld(true);
      const foot = wp('RightFoot');
      maxKickZ = Math.max(maxKickZ, foot.z);
      maxKickY = Math.max(maxKickY, foot.y);
    }
    expect(maxKickZ).toBeGreaterThan(0.55);
    expect(maxKickY).toBeGreaterThan(0.8);

    // 4. Blocking transitions into Block mode cleanly
    rig.update(0.4, 0, false, true, 1.0, false, { combatStance: true, blocking: true });
    expect(rig.getActiveMode()).toBe('block');

    // 5. 3-hit melee combo gameplay: Hit 1 Jab -> HitReact, Hit 2 Cross -> HitReact, Hit 3 Kick -> Ragdoll Knockout!
    const player = createInitialPlayerState(null);
    player.x = 155;
    player.z = 28;
    const peds = createPedestrians(4);
    const target = peds[0];
    target.x = 155;
    target.z = 26.6;
    target.ragdollMode = 'normal';

    const w1 = triggerPlayerMeleeAttack(player, [target]);
    expect(w1?.move).toBe('punchLeft');
    let h1 = null;
    for (let t = 0; t < 10; t++) {
      h1 = stepPlayerCombat(player, 0.03, false, [target]) ?? h1;
    }
    expect(h1?.type).toBe('hit');
    expect(target.pendingHitReact).toBe(true);

    // Reset target distance & advance combo to Hit 2 (Right Cross)
    target.x = player.x;
    target.z = player.z - 1.4;
    target.ragdollMode = 'normal';
    target.pendingHitReact = false;
    const w2 = triggerPlayerMeleeAttack(player, [target]);
    expect(w2?.move).toBe('punchRight');
    let h2 = null;
    for (let t = 0; t < 12; t++) {
      h2 = stepPlayerCombat(player, 0.03, false, [target]) ?? h2;
    }
    expect(h2?.type).toBe('hit');
    expect(target.pendingHitReact).toBe(true);

    // Advance combo to Hit 3 (Power Kick Finisher -> Rapier3D knockout!)
    target.x = player.x;
    target.z = player.z - 1.5;
    target.ragdollMode = 'normal';
    const w3 = triggerPlayerMeleeAttack(player, [target]);
    expect(w3?.move).toBe('kick');
    let h3 = null;
    for (let t = 0; t < 14; t++) {
      h3 = stepPlayerCombat(player, 0.03, false, [target]) ?? h3;
    }
    expect(h3?.type).toBe('knockout');
    expect(target.pendingRagdollImpact).not.toBeNull();
  });

  it('populates 72 non-clumping locals, 8 drivable car models, multi-model traffic, cruising boats, and valid optimized GLB assets', () => {
    // 1. 72 distinct pedestrians evenly distributed with NO duplicate base avatars on the same route!
    const peds = createPedestrians(72);
    expect(peds.length).toBe(72);
    const byRoute = new Map<number, number[]>();
    for (const p of peds) {
      const list = byRoute.get(p.routeIndex) ?? [];
      list.push(p.variantIndex % 6);
      byRoute.set(p.routeIndex, list);
    }
    for (const [routeIdx, bases] of byRoute) {
      expect(new Set(bases).size, `route ${routeIdx} must not clone the same base avatar`).toBe(bases.length);
    }

    const vehicles = DEFAULT_VEHICLES.map(createVehicleState);
    expect(vehicles.length).toBe(8);
    expect(new Set(vehicles.map((v) => v.config.modelKind)).size).toBe(8);

    // 2. Multi-model AI traffic covers 7 distinct car models
    const traffic = createTrafficCars(blueprint.trafficNodes, 18);
    expect(new Set(traffic.map((t) => t.modelKind)).size).toBe(7);

    // 3. Coastal boat fleet has moored marina craft + actively cruising offshore boats + cruise liner
    const boats = createCoastalBoatFleet();
    expect(boats.length).toBeGreaterThanOrEqual(12);
    expect(new Set(boats.map((b) => b.kind)).size).toBe(7);
    // Container ships in their loading dwell at berth intentionally stay put.
    const movingStart = boats
      .filter((b) => !b.moored && !(b.kind === 'containership' && (b.holdTimer ?? 0) > 0))
      .map((b) => ({ id: b.id, x: b.x, z: b.z }));
    for (let i = 0; i < 120; i++) {
      stepBoats(boats, 1 / 60);
    }
    for (const s of movingStart) {
      const now = boats.find((b) => b.id === s.id)!;
      expect(Math.hypot(now.x - s.x, now.z - s.z)).toBeGreaterThan(4);
    }

    // 4. Every bundled car & boat GLB is present, valid binary glTF, and game-optimized (< 1 MB)
    const modelsDir = path.resolve(__dirname, '../public/assets/models');
    const requiredModels = [
      'ferrari.glb',
      'car_spyder.glb',
      'car_gt.glb',
      'car_ev.glb',
      'car_suv.glb',
      'car_taxi.glb',
      'car_coupe.glb',
      'car_jdm.glb',
      'boat_speedboat.glb',
      'boat_cruiser.glb',
      'boat_sailboat.glb',
      'boat_motorboat.glb',
      'boat_watertaxi.glb',
      'boat_cruiseship.glb',
      'boat_containership.glb',
      'staff_concierge_f.glb',
      'staff_security_m.glb',
      'staff_bartender_m.glb',
      'staff_waiter_m.glb',
      'staff_bellhop_m.glb',
      'staff_maid_f.glb',
    ];
    const dec = new TextDecoder();
    for (const file of requiredModels) {
      const full = path.resolve(modelsDir, file);
      const buf = fs.readFileSync(full);
      expect(buf.byteLength, `${file} non-empty`).toBeGreaterThan(10_000);
      expect(dec.decode(buf.subarray(0, 4)), `${file} magic`).toBe('glTF');
      const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
      const jsonLen = view.getUint32(12, true);
      const gltf = JSON.parse(dec.decode(buf.subarray(20, 20 + jsonLen)));
      expect(gltf.extensionsUsed ?? [], `${file} must not use slow transmission pass`).not.toContain(
        'KHR_materials_transmission',
      );
    }
  });

  it('resolves realistic solid collisions, hood launches, tumbles, slides, and recovery for people & cars', () => {
    // 1. High-speed car hitting a pedestrian launches them realistically -> airborne -> downed -> recovering -> normal
    const car = createVehicleState(DEFAULT_VEHICLES[0]);
    car.x = 140;
    car.z = 20;
    car.yaw = 0; // heading North (-Z)
    car.vx = 0;
    car.vz = -18;
    car.speed = 18;

    const peds = createPedestrians(1);
    const ped = peds[0];
    ped.x = 140;
    ped.z = 17.6; // right in front of bumper
    ped.y = 0;

    stepPedestrians(peds, [car], 1 / 60, [], blueprint.colliders);
    expect(ped.ragdollMode).toBe('airborne');
    expect(ped.vy).toBeGreaterThan(3);
    expect(ped.vz).toBeLessThan(-10);
    expect(car.lastCollisionImpact).toBeGreaterThan(2);

    // Park the car and simulate 6 seconds so the pedestrian arcs, lands, slides, recovers, and stands back up!
    car.vx = 0;
    car.vz = 0;
    car.speed = 0;
    let sawDowned = false;
    let sawRecovering = false;
    let maxAirY = 0;
    for (let i = 0; i < 360; i++) {
      stepPedestrians(peds, [car], 1 / 60, [], blueprint.colliders);
      maxAirY = Math.max(maxAirY, ped.y);
      if (ped.ragdollMode === 'downed') sawDowned = true;
      if (ped.ragdollMode === 'recovering') sawRecovering = true;
    }
    expect(maxAirY).toBeGreaterThan(0.35);
    expect(sawDowned).toBe(true);
    expect(sawRecovering).toBe(true);
    expect(ped.ragdollMode).toBe('normal');

    // 2. Player on foot cannot walk through a pedestrian (solid separation + stumble/tackle!)
    const player = createInitialPlayerState(null);
    player.x = 140;
    player.z = 50;
    player.y = 0;
    player.speed = 11.5;
    player.sprinting = true;

    const bystander = createPedestrians(1)[0];
    bystander.x = 140;
    bystander.z = 49.4; // overlapping ahead
    bystander.y = 0;

    stepPlayerOnFoot(
      player,
      { forward: 1, right: 0, sprint: true, jump: false, cameraYaw: 0 },
      1 / 60,
      blueprint.colliders,
      [],
      [],
      [bystander],
    );
    expect(Math.hypot(player.x - bystander.x, player.z - bystander.z)).toBeGreaterThanOrEqual(0.8);
    expect(bystander.ragdollMode === 'airborne' || bystander.ragdollMode === 'stumble').toBe(true);

    // 3. Moving traffic car hitting the player on foot knocks the player airborne & tumbles!
    const walker = createInitialPlayerState(null);
    walker.x = 140;
    walker.z = 0;
    walker.y = 0;
    const traffic = createTrafficCars(blueprint.trafficNodes, 1);
    traffic[0].x = 140;
    traffic[0].z = 2.0;
    traffic[0].yaw = 0; // heading North (-Z)
    traffic[0].vx = 0;
    traffic[0].vz = -14;
    traffic[0].speed = 14;

    stepPlayerOnFoot(
      walker,
      { forward: 0, right: 0, sprint: false, jump: false, cameraYaw: 0 },
      1 / 60,
      blueprint.colliders,
      [],
      traffic,
      [],
    );
    expect(walker.ragdollMode).toBe('airborne');
    expect(walker.vy).toBeGreaterThan(2.5);
    expect(walker.vz).toBeLessThan(-6);

    // 4. Walking or sprinting right up to a PARKED car stops cleanly at the door (NEVER launches you flying!)
    const parked = createVehicleState(DEFAULT_VEHICLES[0]);
    parked.x = 140;
    parked.z = 20;
    parked.yaw = 0;
    parked.vx = 0;
    parked.vz = 0;

    const boarder = createInitialPlayerState(null);
    boarder.x = 138.6; // right beside driver door
    boarder.z = 20;
    boarder.y = 0;
    boarder.speed = 11;
    boarder.sprinting = true;

    for (let i = 0; i < 10; i++) {
      stepPlayerOnFoot(
        boarder,
        { forward: 0, right: 1, sprint: true, jump: false, cameraYaw: 0 },
        1 / 60,
        blueprint.colliders,
        [parked],
        [],
        [],
      );
    }
    expect(boarder.ragdollMode).toBe('normal');
    expect(boarder.pendingRagdollImpact).toBeNull();
    expect(Math.hypot(boarder.x - parked.x, boarder.z - parked.z)).toBeLessThan(2.2);
  });

  it('runs real Rapier3D 11-limb articulated ragdolls with independent limb bending & 3-stage physical get-up', async () => {
    (globalThis as unknown as { self: unknown; createImageBitmap: unknown }).self = globalThis;
    (globalThis as unknown as { createImageBitmap: unknown }).createImageBitmap = async () => ({
      width: 1,
      height: 1,
      close() {},
    });

    const loader = new GLTFLoader();
    const buf = fs.readFileSync(path.resolve(__dirname, '../public/assets/models/avatar_5.glb'));
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => loader.parse(ab, '', resolve, reject));

    const entityRoot = new THREE.Group();
    entityRoot.position.set(140, 0, 20);
    const tumblePivot = new THREE.Group();
    tumblePivot.position.y = 0.92;
    entityRoot.add(tumblePivot);
    const avatarRoot = gltf.scene;
    avatarRoot.rotation.y = Math.PI;
    avatarRoot.position.y = -0.92;
    tumblePivot.add(avatarRoot);
    entityRoot.updateMatrixWorld(true);

    const ragdollWorld = await RagdollPhysicsWorld.create(blueprint);
    const leftArmBefore = avatarRoot.getObjectByName('LeftArm')!.quaternion.clone();
    const leftLegBefore = avatarRoot.getObjectByName('LeftLeg')!.quaternion.clone();

    const ok = ragdollWorld.spawnRagdoll(
      'ped:test',
      entityRoot,
      avatarRoot,
      { vx: 1.5, vy: 4.5, vz: -12, hitZone: 'bumper', sideOffset: 0.4 },
      false,
    );
    expect(ok).toBe(true);
    expect(ragdollWorld.getActiveCount()).toBe(1);

    let sawRagdoll = false;
    let sawGetUp = false;
    let maxArmDelta = 0;
    let maxLegDelta = 0;
    let minGetUpHipsY = Infinity;
    let maxGetUpHipsY = -Infinity;

    for (let i = 0; i < 420; i++) {
      ragdollWorld.step(1 / 60);
      const st = ragdollWorld.getStatus('ped:test');
      if (!st) break;
      if (st.phase === 'ragdoll') {
        sawRagdoll = true;
        maxArmDelta = Math.max(maxArmDelta, leftArmBefore.angleTo(avatarRoot.getObjectByName('LeftArm')!.quaternion));
        maxLegDelta = Math.max(maxLegDelta, leftLegBefore.angleTo(avatarRoot.getObjectByName('LeftLeg')!.quaternion));
      } else if (st.phase === 'getup') {
        sawGetUp = true;
        const hy = avatarRoot.getObjectByName('Hips')!.position.y;
        minGetUpHipsY = Math.min(minGetUpHipsY, hy);
        maxGetUpHipsY = Math.max(maxGetUpHipsY, hy);
      }
    }

    expect(sawRagdoll).toBe(true);
    expect(sawGetUp).toBe(true);
    // Verify limbs actually articulated freely under Rapier3D physics (NOT a stiff plank!)
    expect(maxArmDelta).toBeGreaterThan(0.18);
    expect(maxLegDelta).toBeGreaterThan(0.12);
    // Verify 3-stage get-up physically lifted hips off the ground to standing height
    expect(maxGetUpHipsY - minGetUpHipsY).toBeGreaterThan(0.35);
    // Ragdoll cleanly tore down its Rapier bodies once standing back up
    expect(ragdollWorld.getStatus('ped:test')).toBeNull();
    expect(ragdollWorld.getActiveCount()).toBe(0);
  });

  it('simulates arcade-sim car yaw momentum, suspension squat/roll, and airborne jumps over ramps', () => {
    const car = createVehicleState(DEFAULT_VEHICLES[0]);
    // 1. Hard acceleration squats the rear suspension (nose lifts -> positive pitchTilt)
    for (let i = 0; i < 20; i++) {
      stepVehiclePhysics(car, { throttle: 1, steer: 0, handbrake: false }, 1 / 60, blueprint.colliders);
    }
    expect(car.pitchTilt).toBeGreaterThan(0.01);

    // 2. Handbrake powerslide builds real yawRate momentum & body roll
    for (let i = 0; i < 60; i++) {
      stepVehiclePhysics(car, { throttle: 1, steer: 0, handbrake: false }, 1 / 60, blueprint.colliders);
    }
    for (let i = 0; i < 20; i++) {
      stepVehiclePhysics(car, { throttle: 0.4, steer: 1, handbrake: true }, 1 / 60, blueprint.colliders);
    }
    expect(Math.abs(car.yawRate)).toBeGreaterThan(0.6);
    expect(car.drifting).toBe(true);
    expect(Math.abs(car.rollTilt)).toBeGreaterThan(0.015);
  });

  it('prevents ghosting through parked fleet cars & traffic cars with real SAT rigid-body PIT/T-bone physics', () => {
    // 1. Player Ferrari ramming a parked Taxi transfers momentum + spins the taxi (NEVER drives through!)
    const ferrari = createVehicleState(DEFAULT_VEHICLES[0]);
    const taxi = createVehicleState(DEFAULT_VEHICLES[4]);
    ferrari.x = 140;
    ferrari.z = 20;
    ferrari.yaw = 0; // heading North (-Z)
    ferrari.vx = 0;
    ferrari.vz = -22;
    ferrari.speed = 22;

    // Offset slightly right so corner impact produces real PIT-style rotational torque!
    taxi.x = 140.9;
    taxi.z = 15.8;
    taxi.yaw = 0;
    taxi.vx = 0;
    taxi.vz = 0;

    resolveVehiclePairCollisions([ferrari, taxi]);
    expect(taxi.vz).toBeLessThan(-6);
    expect(Math.abs(taxi.yawRate)).toBeGreaterThan(0.5);
    expect(ferrari.vz).toBeGreaterThan(-20); // Ferrari loses momentum on impact
    expect(ferrari.lastCollisionImpact).toBeGreaterThan(10);

    // 2. T-boning an AI traffic car puts it into free-skid crash physics (`stunnedTimer > 0`) with spin!
    const traffic = createTrafficCars(blueprint.trafficNodes, 1);
    const tc = traffic[0];
    const tcRightX = Math.cos(tc.yaw);
    const tcRightZ = Math.sin(tc.yaw);
    const tcFwdX = Math.sin(tc.yaw);
    const tcFwdZ = -Math.cos(tc.yaw);

    const striker = createVehicleState(DEFAULT_VEHICLES[0]);
    // Slam broadside into traffic car's rear-right door panel!
    striker.x = tc.x + tcRightX * 2.9 - tcFwdX * 0.9;
    striker.z = tc.z + tcRightZ * 2.9 - tcFwdZ * 0.9;
    striker.yaw = tc.yaw - Math.PI * 0.5;
    striker.vx = -tcRightX * 22;
    striker.vz = -tcRightZ * 22;

    stepTraffic(traffic, blueprint.trafficNodes, [striker], 1 / 60, blueprint.colliders);
    expect(tc.stunnedTimer).toBeGreaterThan(1.0);
    expect(Math.abs(tc.yawRate)).toBeGreaterThan(0.8);
    expect(Math.hypot(tc.vx, tc.vz)).toBeGreaterThan(3.5);

    // Stepping forward lets the struck traffic car actually skid & spin out freely instead of snapping to its lane
    const yawAtHit = tc.yaw;
    for (let i = 0; i < 15; i++) {
      stepTraffic(traffic, blueprint.trafficNodes, [], 1 / 60, blueprint.colliders);
    }
    expect(Math.abs(tc.yaw - yawAtHit)).toBeGreaterThan(0.2);
  });

  it('prevents stuck movement keys on macOS Meta shortcuts, accent-hold keys, blur, and pause', () => {
    const winListeners = new Map<string, Set<(e: unknown) => void>>();
    const docListeners = new Map<string, Set<(e: unknown) => void>>();
    const fakeWin = {
      addEventListener: (t: string, fn: (e: unknown) => void) => {
        if (!winListeners.has(t)) winListeners.set(t, new Set());
        winListeners.get(t)!.add(fn);
      },
      removeEventListener: (t: string, fn: (e: unknown) => void) => winListeners.get(t)?.delete(fn),
    };
    const fakeDoc = {
      hidden: false,
      activeElement: null,
      pointerLockElement: null,
      addEventListener: (t: string, fn: (e: unknown) => void) => {
        if (!docListeners.has(t)) docListeners.set(t, new Set());
        docListeners.get(t)!.add(fn);
      },
      removeEventListener: (t: string, fn: (e: unknown) => void) => docListeners.get(t)?.delete(fn),
    };
    const fakeCanvas = {
      addEventListener: () => {},
      removeEventListener: () => {},
    } as unknown as HTMLCanvasElement;

    const prevWin = (globalThis as unknown as { window?: unknown }).window;
    const prevDoc = (globalThis as unknown as { document?: unknown }).document;
    (globalThis as unknown as { window: unknown }).window = fakeWin;
    (globalThis as unknown as { document: unknown }).document = fakeDoc;

    try {
      const input = new InputManager(fakeCanvas);
      const fireWin = (type: string, ev: Record<string, unknown> = {}) => {
        for (const fn of winListeners.get(type) ?? []) fn(ev);
      };

      // 1. Holding W/A prevents default (blocks macOS accent popup!) and registers movement
      let prevented = false;
      fireWin('keydown', {
        code: 'KeyW',
        shiftKey: true,
        metaKey: false,
        ctrlKey: false,
        altKey: false,
        repeat: false,
        preventDefault: () => {
          prevented = true;
        },
      });
      expect(prevented).toBe(true);
      expect(input.poll().forward).toBe(1);

      // 2. Pressing macOS Command/Meta while holding W immediately clears held keys so W cannot stick!
      fireWin('keydown', {
        code: 'MetaLeft',
        metaKey: true,
        ctrlKey: false,
        altKey: false,
        shiftKey: false,
        preventDefault: () => {},
      });
      expect(input.poll().forward).toBe(0);

      // 3. Window focus regain or blur clears any stale keys
      fireWin('keydown', {
        code: 'KeyA',
        metaKey: false,
        ctrlKey: false,
        altKey: false,
        shiftKey: false,
        preventDefault: () => {},
      });
      expect(input.poll().right).toBe(-1);
      fireWin('focus', {});
      expect(input.poll().right).toBe(0);

      // 4. Visibility change (tab switch / Mission Control) clears stuck keys
      fireWin('keydown', {
        code: 'KeyD',
        metaKey: false,
        ctrlKey: false,
        altKey: false,
        shiftKey: false,
        preventDefault: () => {},
      });
      expect(input.poll().right).toBe(1);
      fakeDoc.hidden = true;
      for (const fn of docListeners.get('visibilitychange') ?? []) fn({});
      expect(input.poll().right).toBe(0);

      input.dispose();
    } finally {
      (globalThis as unknown as { window?: unknown }).window = prevWin;
      (globalThis as unknown as { document?: unknown }).document = prevDoc;
    }
  });

  it('seats the real street-tough protagonist cleanly behind the wheel at 10-and-2 with legs in the footwell', async () => {
    (globalThis as unknown as { self: unknown; createImageBitmap: unknown }).self = globalThis;
    (globalThis as unknown as { createImageBitmap: unknown }).createImageBitmap = async () => ({
      width: 1,
      height: 1,
      close() {},
    });

    const loader = new GLTFLoader();
    const buf = fs.readFileSync(path.resolve(__dirname, '../public/assets/models/avatar_5.glb'));
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => loader.parse(ab, '', resolve, reject));

    const parent = new THREE.Group();
    const avatar = gltf.scene;
    avatar.rotation.y = Math.PI;
    parent.add(avatar);
    parent.updateMatrixWorld(true);

    const restQuats = new Map<string, THREE.Quaternion>();
    avatar.traverse((o) => restQuats.set(o.name, o.quaternion.clone()));

    applySeatedDrivingPose(avatar, restQuats, 0.35);
    parent.updateMatrixWorld(true);

    const wp = (name: string) => avatar.getObjectByName(name)!.getWorldPosition(new THREE.Vector3());
    const lHand = wp('LeftHand');
    const rHand = wp('RightHand');
    const head = wp('Head');
    const lFoot = wp('LeftFoot');

    // Both hands forward on the steering wheel (-Z), separated ~28-38cm horizontally
    expect(lHand.z).toBeLessThan(-0.28);
    expect(rHand.z).toBeLessThan(-0.28);
    expect(rHand.x - lHand.x).toBeGreaterThan(0.22);
    expect(rHand.x - lHand.x).toBeLessThan(0.45);
    // Turning right (+steerAngle) lifts left hand higher than right hand on the wheel rim
    expect(lHand.y).toBeGreaterThan(rHand.y + 0.03);
    // Head upright above Hips and feet tucked down in the pedal footwell
    expect(head.y).toBeGreaterThan(0.5);
    expect(lFoot.y).toBeLessThan(-0.3);
  });

  it('supports multi-room building interiors, valid 3D prop GLBs, doorway traversal, and solid wall/furniture/NPC collisions', () => {
    // 1. Draco decoder files exist at DRACO_DECODER_PATH and all 40 CC0 + Blender interior GLBs are valid
    const dracoDir = path.resolve(__dirname, '../public', DRACO_DECODER_PATH.replace(/^\/+/, ''));
    expect(fs.readFileSync(path.resolve(dracoDir, 'draco_decoder.wasm')).byteLength).toBeGreaterThan(50_000);
    expect(fs.readFileSync(path.resolve(dracoDir, 'draco_wasm_wrapper.js')).byteLength).toBeGreaterThan(10_000);

    // All 8 photographic Poly Haven interior PBR texture sets (diffuse + normal + roughness) exist
    const texDir = path.resolve(__dirname, '../public/assets/textures');
    for (const key of INTERIOR_TEXTURE_KEYS) {
      for (const map of ['diff', 'nor', 'rough']) {
        expect(fs.readFileSync(path.resolve(texDir, `int_${key}_${map}.jpg`)).byteLength).toBeGreaterThan(1_000);
      }
    }

    const propsDir = path.resolve(__dirname, '../public/assets/props');
    const dec = new TextDecoder();
    expect(INTERIOR_PROP_KINDS.length).toBe(160);
    for (const kind of INTERIOR_PROP_KINDS) {
      const buf = fs.readFileSync(path.resolve(propsDir, `${kind}.glb`));
      expect(buf.byteLength, `${kind}.glb non-empty`).toBeGreaterThan(2_000);
      expect(dec.decode(buf.subarray(0, 4)), `${kind}.glb magic`).toBe('glTF');
      const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
      const jsonLen = view.getUint32(12, true);
      const gltf = JSON.parse(dec.decode(buf.subarray(20, 20 + jsonLen)));
      expect(gltf.extensionsUsed ?? []).not.toContain('KHR_materials_transmission');
    }

    // 2. Outdoor doorway detection at real Hotel Solaire facade
    const hotel = INTERIORS.find((v) => v.id === 'hotel-solaire')!;
    expect(findNearbyBuildingEntrance(hotel.entranceX + 0.5, hotel.entranceZ)?.id).toBe('hotel-solaire');
    expect(findNearbyBuildingEntrance(0, 0)).toBeNull();
    expect(hotel.elevators?.length).toBe(3);
    expect(hotel.rooms.length).toBe(11);
    expect(hotel.doors?.length).toBe(7);
    expect(hotel.windows?.length).toBeGreaterThanOrEqual(16);
    // Interior local (0, 0, 12) aligns with Hotel Solaire's real Ocean Drive storefront (124.0, ~0.36, -62.0),
    // and upper floors step up by REAL_STORY_HEIGHT (4.8m) so windows look out onto the live 3D world!
    const w1F = interiorLocalToWorld(hotel, 0, INTERIOR_ORIGIN_Y, 12, 0);
    expect(w1F.x).toBeCloseTo(124.0, 2);
    expect(w1F.z).toBeCloseTo(-62.0, 2);
    expect(w1F.y).toBeCloseTo(0.36, 2);
    const w2F = interiorLocalToWorld(hotel, 0, INTERIOR_ORIGIN_Y + FLOOR_STRIDE_Y, 12, 1);
    const w3F = interiorLocalToWorld(hotel, 0, INTERIOR_ORIGIN_Y + FLOOR_STRIDE_Y * 2, 12, 2);
    expect(w2F.y - w1F.y).toBeCloseTo(4.8, 2);
    expect(w3F.y - w2F.y).toBeCloseTo(4.8, 2);
    expect(getVisualFloorBaseY(0)).toBeCloseTo(0, 3);
    expect(getVisualFloorBaseY(1)).toBeCloseTo(w2F.y - w1F.y, 3);
    expect(getVisualFloorBaseY(2)).toBeCloseTo(w3F.y - w1F.y, 3);

    // Every single window across all 4 venues sits on a true exterior perimeter wall (never blocked by an adjacent room!)
    for (const v of INTERIORS) {
      expect(v.windows?.length ?? 0, `${v.id} must have windows`).toBeGreaterThan(0);
      for (const win of v.windows ?? []) {
        const wf = win.floor ?? 0;
        const mid = (win.min + win.max) * 0.5;
        const sameFloorRooms = v.rooms.filter((r) => (r.floor ?? 0) === wf);
        const owner = sameFloorRooms.find((r) =>
          win.axis === 'x'
            ? (Math.abs(r.minX - win.coord) < 0.08 || Math.abs(r.maxX - win.coord) < 0.08) &&
              mid >= r.minZ &&
              mid <= r.maxZ
            : (Math.abs(r.minZ - win.coord) < 0.08 || Math.abs(r.maxZ - win.coord) < 0.08) &&
              mid >= r.minX &&
              mid <= r.maxX,
        );
        expect(owner, `${v.id} window at ${win.axis}=${win.coord} (${win.min}..${win.max}) must belong to a room`).toBeDefined();
        const outSign =
          win.axis === 'x'
            ? Math.abs(owner!.maxX - win.coord) < 0.08
              ? 1
              : -1
            : Math.abs(owner!.maxZ - win.coord) < 0.08
              ? 1
              : -1;
        const testX = win.axis === 'x' ? win.coord + outSign * 0.25 : mid;
        const testZ = win.axis === 'z' ? win.coord + outSign * 0.25 : mid;
        const blockedByOtherRoom = sameFloorRooms.some(
          (r) => r !== owner && testX > r.minX + 0.02 && testX < r.maxX - 0.02 && testZ > r.minZ + 0.02 && testZ < r.maxZ - 0.02,
        );
        expect(
          blockedByOtherRoom,
          `${v.id} window at ${win.axis}=${win.coord} (${win.min}..${win.max}) must face the exterior world`,
        ).toBe(false);
      }
    }
    // Floor 3 Penthouse elevator requires VIP keycard!
    expect(hotel.elevators!.find((e) => e.floor === 2)?.requiredKeycard).toBe('hotel-penthouse');
    // Uniformed hotel staff (concierge, bellhop, maid, security, bartender, waiter) present!
    expect(new Set(hotel.npcs.map((n) => n.uniform).filter(Boolean)).size).toBe(6);

    // 3. Floor 0 (1F Lobby): start in Grand Marble Lobby, walk East into Ocean Cocktail Lounge
    const p = createInitialPlayerState(null);
    p.x = 6.0;
    p.y = INTERIOR_ORIGIN_Y;
    p.z = 4.0;
    p.yaw = hotel.spawnYaw;
    expect(getFloorFromPlayerY(p.y)).toBe(0);
    expect(getInteriorRoomAt(hotel, p.x, p.z, 0).id).toBe('atrium');
    expect(findNearbyInteriorElevator(hotel, 0, 0, -2.4)?.floor).toBe(0);

    for (let i = 0; i < 120; i++) {
      stepPlayerInInterior(p, hotel, { forward: 0, right: 1, sprint: true, jump: false, cameraYaw: 0 }, 1 / 60);
    }
    expect(p.y).toBeCloseTo(INTERIOR_ORIGIN_Y, 3);
    expect(getInteriorRoomAt(hotel, p.x, p.z, 0).id).toBe('lounge');

    // 4. Walking into solid interior partition wall (x = 10 at z = 9.0, outside the z: 1.5..6.5 doorway) is blocked!
    p.x = 8.5;
    p.z = 9.0;
    for (let i = 0; i < 80; i++) {
      stepPlayerInInterior(p, hotel, { forward: 0, right: 1, sprint: true, jump: false, cameraYaw: 0 }, 1 / 60);
    }
    expect(p.x).toBeLessThanOrEqual(9.75);

    // 5. Standing at Ocean Cocktail Lounge mahogany bar reaches Bartender Mateo across the counter on Floor 0
    expect(findNearbyInteriorNpc(hotel, 18.2, 2.6, 4.2, 0)?.id).toBe('solaire-bartender');
    // And Floor 1 Housekeeper Rosa is NOT reachable on Floor 0!
    expect(findNearbyInteriorNpc(hotel, -4.2, -0.4, 4.2, 0)?.id).not.toBe('solaire-housekeeper');

    // 6. Floor 1 (2F Guest Suites): Suite 201 door is SOLID when closed/locked — cannot wander in!
    const elev2F = hotel.elevators!.find((e) => e.floor === 1)!;
    p.x = elev2F.spawnX;
    p.y = INTERIOR_ORIGIN_Y + FLOOR_STRIDE_Y;
    p.z = elev2F.spawnZ;
    expect(getFloorFromPlayerY(p.y)).toBe(1);
    expect(findNearbyInteriorElevator(hotel, 1, p.x, p.z)?.floor).toBe(1);
    expect(getInteriorRoomAt(hotel, p.x, p.z, 1).id).toBe('corridor-2f');
    expect(findNearbyInteriorNpc(hotel, -4.2, -0.4, 4.2, 1)?.id).toBe('solaire-housekeeper');

    // Try walking West into Suite 201 with closed/locked door -> BLOCKED!
    p.x = -10.5;
    p.z = 1.5;
    expect(findNearbyInteriorDoor(hotel, 1, -11.2, 1.5)?.requiredKeycard).toBe('hotel-suite-201');
    for (let i = 0; i < 90; i++) {
      stepPlayerInInterior(p, hotel, { forward: 0, right: -1, sprint: true, jump: false, cameraYaw: 0 }, 1 / 60);
    }
    expect(getInteriorRoomAt(hotel, p.x, p.z, 1).id).toBe('corridor-2f');
    expect(p.x).toBeGreaterThanOrEqual(-11.7);

    // Occupied Suite 202 door is ALSO solid & marked occupied!
    expect(findNearbyInteriorDoor(hotel, 1, 11.2, 1.5)?.occupied).toBe(true);

    // Once checked in and door-201 + door-bath-201 are opened, walk cleanly into Suite 201 & Marble Bath 201!
    const openDoors = new Set(['door-201', 'door-bath-201', 'door-ph-entry']);
    p.x = -10.5;
    p.z = 1.5;
    for (let i = 0; i < 110; i++) {
      stepPlayerInInterior(
        p,
        hotel,
        { forward: 0, right: -1, sprint: true, jump: false, cameraYaw: 0 },
        1 / 60,
        openDoors,
      );
    }
    expect(p.y).toBeCloseTo(INTERIOR_ORIGIN_Y + FLOOR_STRIDE_Y, 3);
    expect(getInteriorRoomAt(hotel, p.x, p.z, 1).id).toBe('suite-201');

    // Walk North from Suite 201 through its opened hinged bathroom door (x = -19.1) into Bath 201!
    p.x = -19.1;
    p.z = -2.2;
    for (let i = 0; i < 140; i++) {
      stepPlayerInInterior(
        p,
        hotel,
        { forward: 1, right: 0, sprint: true, jump: false, cameraYaw: 0 },
        1 / 60,
        openDoors,
      );
    }
    expect(getInteriorRoomAt(hotel, p.x, p.z, 1).id).toBe('bath-201');
    // Stopped cleanly against the freestanding marble soaking tub at (-19.8, -8.6), NOT walking through it!
    expect(p.z).toBeGreaterThanOrEqual(-8.6 + 0.65);

    // 7. Floor 2 (3F Ocean Penthouse): double doors block foyer -> salon when closed, open cleanly with VIP keycard!
    const elev3F = hotel.elevators!.find((e) => e.floor === 2)!;
    p.x = elev3F.spawnX;
    p.y = INTERIOR_ORIGIN_Y + FLOOR_STRIDE_Y * 2;
    p.z = elev3F.spawnZ;
    expect(getFloorFromPlayerY(p.y)).toBe(2);
    expect(getInteriorRoomAt(hotel, p.x, p.z, 2).id).toBe('foyer-ph');
    // Closed Penthouse double doors stop player in foyer
    for (let i = 0; i < 90; i++) {
      stepPlayerInInterior(p, hotel, { forward: 1, right: 0, sprint: true, jump: false, cameraYaw: 0 }, 1 / 60);
    }
    expect(getInteriorRoomAt(hotel, p.x, p.z, 2).id).toBe('foyer-ph');
    // With Penthouse double doors opened, walk straight into the Grand Salon!
    for (let i = 0; i < 120; i++) {
      stepPlayerInInterior(
        p,
        hotel,
        { forward: 1, right: 0, sprint: true, jump: false, cameraYaw: 0 },
        1 / 60,
        openDoors,
      );
    }
    expect(p.y).toBeCloseTo(INTERIOR_ORIGIN_Y + FLOOR_STRIDE_Y * 2, 3);
    expect(getInteriorRoomAt(hotel, p.x, p.z, 2).id).toBe('ph-salon');

    // 7b. Patrolling uniformed hotel maids & bellhops walk smoothly along their patrol routes!
    const maid = hotel.npcs.find((n) => n.id === 'solaire-maid-2')!;
    const maidStartX = maid.x;
    const maidStartZ = maid.z;
    for (let i = 0; i < 120; i++) {
      stepInteriorPatrols(hotel, 1 / 60, 0, 0, 0);
    }
    expect(Math.hypot(maid.x - maidStartX, maid.z - maidStartZ)).toBeGreaterThan(1.0);

    // 7c. Floor clamping guarantees single-floor venues & multi-floor venues NEVER float above the top floor!
    const cafeVenue = INTERIORS.find((v) => v.id === 'cafe-habana')!;
    expect(getFloorFromPlayerY(0, cafeVenue)).toBe(0);
    expect(getFloorFromPlayerY(0, hotel)).toBe(2);
    expect(getFloorFromPlayerY(INTERIOR_ORIGIN_Y, hotel)).toBe(0);

    // 8. Indoor NPC bodies stay solid (tight 60cm personal space)
    const npc = hotel.npcs.find((n) => n.id === 'solaire-bellhop')!;
    p.x = npc.x;
    p.y = INTERIOR_ORIGIN_Y;
    p.z = npc.z + 1.4;
    expect(findNearbyInteriorNpc(hotel, p.x, p.z, 4.2, 0)?.id).toBe(npc.id);
    for (let i = 0; i < 40; i++) {
      stepPlayerInInterior(p, hotel, { forward: 1, right: 0, sprint: false, jump: false, cameraYaw: 0 }, 1 / 60);
    }
    expect(Math.hypot(p.x - npc.x, p.z - npc.z)).toBeGreaterThanOrEqual(0.58);
    expect(Math.hypot(p.x - npc.x, p.z - npc.z)).toBeLessThan(0.85);

    // 8. Individual 3D props have tight per-object OBB colliders (never walk through, never stopped 4ft away!)
    const gallery = INTERIORS.find((v) => v.id === 'wynwood-gallery')!;
    expect(gallery.propColliders.length).toBeGreaterThanOrEqual(15);
    // Walk right up to the Gallery Bench at (0, -3.4) (halfD = 0.44 * 1.35 * 0.5 = 0.297m) from south
    p.x = 0;
    p.z = -1.5;
    for (let i = 0; i < 90; i++) {
      stepPlayerInInterior(p, gallery, { forward: 1, right: 0, sprint: false, jump: false, cameraYaw: 0 }, 1 / 60);
    }
    // Stopped right against the bench edge (~0.58m from bench center, NOT 2m away and NOT inside it!)
    expect(p.z).toBeGreaterThanOrEqual(-3.4 + 0.52);
    expect(p.z).toBeLessThan(-3.4 + 0.72);

    // Walk up to a Café Habana bar stool at (-4.1, 4.9) (cannot walk through it!)
    const cafe = INTERIORS.find((v) => v.id === 'cafe-habana')!;
    p.x = -4.1;
    p.z = 6.2;
    for (let i = 0; i < 60; i++) {
      stepPlayerInInterior(p, cafe, { forward: 1, right: 0, sprint: false, jump: false, cameraYaw: 0 }, 1 / 60);
    }
    expect(p.z).toBeGreaterThanOrEqual(4.9 + 0.45);
    expect(p.z).toBeLessThan(4.9 + 0.65);

    // 8b. Every floor-standing prop across all venues produces a tight OBB collider (zero ghost props!),
    // except walk-through security portals (`airport_body_scanner` / `airport_metal_detector`) which use
    // explicit left/right side-tower colliders so players can walk directly through the center scanner archway!
    const WALK_THROUGH_PORTAL_PROPS = new Set(['airport_body_scanner', 'airport_metal_detector']);
    for (const venue of INTERIORS) {
      const floorStanding = venue.props.filter(
        (pr) => !pr.hangFromCeiling && (pr.y ?? 0) < 0.35 && !WALK_THROUGH_PORTAL_PROPS.has(pr.kind),
      );
      expect(
        venue.propColliders.length,
        `${venue.id} must generate tight OBBs for every floor-standing prop`,
      ).toBe(floorStanding.length);
    }

    // Hotel Solaire 2F commercial ice machine & 1F lobby marble columns are 100% solid!
    p.x = -9.6;
    p.y = INTERIOR_ORIGIN_Y + FLOOR_STRIDE_Y;
    p.z = 0.2;
    for (let i = 0; i < 80; i++) {
      stepPlayerInInterior(p, hotel, { forward: 1, right: 0, sprint: false, jump: false, cameraYaw: 0 }, 1 / 60);
    }
    expect(p.z).toBeGreaterThanOrEqual(-1.62 + 0.58);
    expect(p.z).toBeLessThan(-1.62 + 0.85);

    p.x = -9.2;
    p.y = INTERIOR_ORIGIN_Y;
    p.z = -1.2;
    for (let i = 0; i < 80; i++) {
      stepPlayerInInterior(p, hotel, { forward: 1, right: 0, sprint: false, jump: false, cameraYaw: 0 }, 1 / 60);
    }
    expect(p.z).toBeGreaterThanOrEqual(-3.2 + 0.58);

    // 9. Outdoor world props (planters, benches, lifeguard towers, palms) all use the unified tight OBB collision!
    const planter = blueprint.planters[0];
    const walker = createInitialPlayerState(null);
    walker.x = planter.x - 2.2;
    walker.z = planter.z;
    walker.y = 0;
    for (let i = 0; i < 80; i++) {
      stepPlayerOnFoot(
        walker,
        { forward: 0, right: 1, sprint: false, jump: false, cameraYaw: 0 },
        1 / 60,
        blueprint.colliders,
        [],
        [],
        [],
        blueprint.propObbs,
      );
    }
    // Stopped tightly against the 1.6m-wide stone planter edge (halfW=0.8 + radius=0.34 = 1.14m from center)
    expect(walker.x).toBeLessThanOrEqual(planter.x - 1.05);
    expect(walker.x).toBeGreaterThan(planter.x - 1.35);

    // Cars also collide solidly with outdoor prop OBBs (e.g. beach lifeguard tower!)
    const lgTower = blueprint.beachProps.find((bp) => bp.kind === 'lifeguard')!;
    const car = createVehicleState(DEFAULT_VEHICLES[0]);
    car.x = lgTower.x - 4.2;
    car.z = lgTower.z;
    car.yaw = Math.PI * 0.5;
    car.vx = 14;
    car.vz = 0;
    car.speed = 14;
    for (let i = 0; i < 30; i++) {
      stepVehiclePhysics(
        car,
        { throttle: 1, steer: 0, handbrake: false },
        1 / 60,
        blueprint.colliders,
        blueprint.propObbs,
      );
    }
    expect(car.x).toBeLessThan(lgTower.x - 2.0);
  });

  it('never crashes or produces invalid traffic nodes in deep negative northwest Sunset Hills coordinates', () => {
    const traffic = createTrafficCars(blueprint.trafficNodes, 24);
    // Explicitly place several cars right at the northwest corner (-560, -560) where x + z < -1000
    const nwNode = blueprint.trafficNodes.find((n) => n.x === -560 && n.z === -560)!;
    expect(nwNode).toBeDefined();
    for (let i = 0; i < 6; i++) {
      traffic[i].fromNode = nwNode.neighbors[i % nwNode.neighbors.length];
      traffic[i].toNode = nwNode.id;
      traffic[i].x = nwNode.x;
      traffic[i].z = nwNode.z;
      traffic[i].progress = 0.99;
    }

    const vehicles = DEFAULT_VEHICLES.map(createVehicleState);
    for (let step = 0; step < 1200; step++) {
      stepTraffic(traffic, blueprint.trafficNodes, vehicles, 1 / 20, blueprint.colliders, blueprint.propObbs);
    }

    for (const tc of traffic) {
      expect(tc.fromNode).toBeGreaterThanOrEqual(0);
      expect(tc.fromNode).toBeLessThan(blueprint.trafficNodes.length);
      expect(tc.toNode).toBeGreaterThanOrEqual(0);
      expect(tc.toNode).toBeLessThan(blueprint.trafficNodes.length);
      expect(Number.isFinite(tc.x)).toBe(true);
      expect(Number.isFinite(tc.y)).toBe(true);
      expect(Number.isFinite(tc.z)).toBe(true);
      expect(Number.isFinite(tc.yaw)).toBe(true);
      expect(Number.isFinite(tc.pitchTilt)).toBe(true);
      expect(Number.isFinite(tc.rollTilt)).toBe(true);
    }
  });

  it('allows entering any roaming AI traffic car or Club Neon VIP lot car and relocates the AI traffic slot far away', () => {
    const traffic = createTrafficCars(blueprint.trafficNodes, 18);
    const target = traffic[3];
    const px = target.x + 2.5;
    const pz = target.z;
    const found = findNearestTrafficCar(px, pz, traffic, 5.8);
    expect(found).not.toBeNull();
    expect(found!.car.id).toBe(target.id);

    // Promote traffic car into a full drivable VehicleState preserving its exact color & pose
    const cfg = createVehicleConfigForModel(
      'street-test-1',
      found!.car.modelKind,
      found!.car.x,
      found!.car.z,
      found!.car.yaw,
      undefined,
      found!.car.color,
    );
    const drivable = createVehicleState(cfg);
    expect(drivable.name).toBe(getModelDisplayName(found!.car.modelKind));
    expect(drivable.config.customColorHex).toBe(found!.car.color);

    // Relocate AI traffic slot well away from player so street traffic stays full
    relocateTrafficCarAway(target, blueprint.trafficNodes, px, pz);
    expect(Math.hypot(target.x - px, target.z - pz)).toBeGreaterThan(200);
    expect(Number.isFinite(target.x) && Number.isFinite(target.z)).toBe(true);

    // Every Club Neon VIP parking lot car converts cleanly into a drivable VehicleState
    expect(blueprint.parkedLotCars.length).toBeGreaterThanOrEqual(7);
    for (let i = 0; i < blueprint.parkedLotCars.length; i++) {
      const pc = blueprint.parkedLotCars[i];
      const v = createVehicleState(
        createVehicleConfigForModel(`vip-lot-${i}`, pc.modelKind, pc.x, pc.z, pc.yaw, undefined, pc.paintHex),
      );
      expect(v.config.customColorHex).toBe(pc.paintHex);
      expect(Number.isFinite(v.y)).toBe(true);
    }
  });

  it('aligns all 4 vehicle wheels flush with hillside road inclines at every heading (never inverted)', () => {
    // Pick a steep hillside avenue point in Sunset Hills (-380, -340) where terrain rises to the west (-X)
    const sx = -380;
    const sz = -340;
    const centerY = getGroundHeight(sx, sz);

    for (const yaw of [0, Math.PI * 0.5, Math.PI, -Math.PI * 0.5]) {
      const { pitch, roll } = computeGroundSlopeTilt(sx, sz, yaw);
      const qYaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -yaw);
      const qTilt = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, 0, roll, 'YXZ'));
      const qFull = qYaw.clone().multiply(qTilt);

      // Verify all 4 tire contact points (FL, FR, RL, RR) match the actual terrain height within 3cm!
      for (const [lx, lz] of [
        [-0.9, -1.8],
        [0.9, -1.8],
        [-0.9, 1.8],
        [0.9, 1.8],
      ]) {
        const localPt = new THREE.Vector3(lx, 0, lz).applyQuaternion(qFull);
        const wheelWorldY = centerY + localPt.y;
        const groundY = getGroundHeight(sx + localPt.x, sz + localPt.z);
        expect(Math.abs(wheelWorldY - groundY)).toBeLessThan(0.035);
      }
    }
  });

  it('computes accurate stereo pan, distance attenuation, and surface-aware footstep materials', () => {
    // Listener facing North (yaw = 0): right is +X, left is -X
    const rightClose = computeSpatialPanGain(0, 0, 0, 3, 0, 15);
    const rightFar = computeSpatialPanGain(0, 0, 0, 11, 0, 15);
    const leftClose = computeSpatialPanGain(0, 0, 0, -3, 0, 15);
    const outOfRange = computeSpatialPanGain(0, 0, 0, 20, 0, 15);

    expect(rightClose.pan).toBeGreaterThan(0.8);
    expect(leftClose.pan).toBeLessThan(-0.8);
    expect(rightClose.gain).toBeGreaterThan(rightFar.gain);
    expect(rightFar.gain).toBeGreaterThan(0);
    expect(outOfRange.gain).toBe(0);

    // Outdoor surface detection (sand, boardwalk/pier wood, city concrete)
    expect(detectOutdoorFootstepSurface(180, 10)).toBe('sand');
    expect(detectOutdoorFootstepSurface(158, 10)).toBe('wood');
    expect(detectOutdoorFootstepSurface(220, 160)).toBe('wood');
    expect(detectOutdoorFootstepSurface(140, 10)).toBe('concrete');

    // Interior surface detection (plush carpet, marble tile, timber wood)
    expect(detectInteriorFootstepSurface('carpet')).toBe('carpet');
    expect(detectInteriorFootstepSurface('marble')).toBe('tile');
    expect(detectInteriorFootstepSurface('wood')).toBe('wood');
  });

  it('gives all 12 vehicle models distinct performance/sound profiles and simulates real upshifting & downshifting', () => {
    const models = Object.values(MODEL_SPEC_TABLE);
    expect(models.length).toBe(12); // 8 cars + yard tractor + 3 bicycles
    // The 8 car classes each have a distinct PeriodicWave engine voicing;
    // the yard tractor shares the SUV's heavy-V8 voice, bicycles are silent.
    expect(new Set(models.map((m) => m.engineSound)).size).toBe(8);
    for (const m of models) {
      const voicing = ENGINE_SYNTH_PROFILES[m.engineSound];
      expect(voicing).toBeDefined();
      expect(voicing.harmonics.length).toBeGreaterThanOrEqual(3);
      expect(voicing.redlineHz).toBeGreaterThan(voicing.idleHz);
    }
    // Supercar top speed & EV launch torque clearly beat heavy SUV / Taxi
    expect(MODEL_SPEC_TABLE.ferrari.maxSpeed).toBeGreaterThan(MODEL_SPEC_TABLE.suv.maxSpeed + 25);
    expect(MODEL_SPEC_TABLE.ev.accel).toBeGreaterThan(MODEL_SPEC_TABLE.taxi.accel + 8);

    // Accelerate the 7-speed Solstice GT and verify real upshifts fire, then brake and verify downshifts fire!
    const ferrari = createVehicleState(DEFAULT_VEHICLES[0]);
    ferrari.x = 140;
    ferrari.z = 120;
    ferrari.yaw = 0;
    let upshifts = 0;
    for (let i = 0; i < 420; i++) {
      stepVehiclePhysics(ferrari, { throttle: 1, steer: 0, handbrake: false }, 1 / 60, []);
      if (ferrari.lastShiftKind === 'up') upshifts++;
    }
    expect(upshifts).toBeGreaterThanOrEqual(3);
    expect(ferrari.gear).toBeGreaterThanOrEqual(4);

    let downshifts = 0;
    for (let i = 0; i < 200; i++) {
      stepVehiclePhysics(ferrari, { throttle: -1, steer: 0, handbrake: false }, 1 / 60, []);
      if (ferrari.lastShiftKind === 'down') downshifts++;
    }
    expect(downshifts).toBeGreaterThanOrEqual(2);

    // EV uses 1-speed direct drive ('D') with zero gear shifts!
    const ev = createVehicleState(DEFAULT_VEHICLES[1]);
    let evShifts = 0;
    for (let i = 0; i < 180; i++) {
      stepVehiclePhysics(ev, { throttle: 1, steer: 0, handbrake: false }, 1 / 60, []);
      if (ev.lastShiftKind !== 'none') evShifts++;
    }
    expect(evShifts).toBe(0);
    expect(formatVehicleGear(ev)).toBe('D');
  });

  it('keeps the seated driver locked inside the cabin with zero 1-frame lag during high-speed turns across all vehicle models', async () => {
    (globalThis as unknown as { self: unknown; createImageBitmap: unknown }).self = globalThis;
    (globalThis as unknown as { createImageBitmap: unknown }).createImageBitmap = async () => ({
      width: 1,
      height: 1,
      close() {},
    });

    const prevDoc = (globalThis as unknown as { document?: unknown }).document;
    (globalThis as unknown as { document: unknown }).document = {
      createElement: () => ({
        width: 128,
        height: 128,
        getContext: () => ({
          createRadialGradient: () => ({ addColorStop: () => {} }),
          fillRect: () => {},
          fillStyle: '',
        }),
      }),
    };

    try {
      const loader = new GLTFLoader();
      const buf = fs.readFileSync(path.resolve(__dirname, '../public/assets/models/avatar_5.glb'));
      const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
      const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => loader.parse(ab, '', resolve, reject));
      gltf.scene.rotation.y = Math.PI;

      const scene = new THREE.Scene();
      const playerMesh = createPlayerMesh(scene);
      playerMesh.attachGltfCharacter(gltf.scene, []);

      // Vehicle hierarchy matching createVehicleMesh: scene -> vehicleRoot -> bodyGroup
      const vehicleRoot = new THREE.Group();
      const bodyGroup = new THREE.Group();
      vehicleRoot.add(bodyGroup);
      scene.add(vehicleRoot);

      const car = createVehicleState(DEFAULT_VEHICLES[0]); // Ferrari
      const player = createInitialPlayerState(car);
      player.vehicleId = car.id;

      // Frame 0: vehicle at origin, matrices flushed (simulates previous rendered frame)
      vehicleRoot.position.set(0, 0, 0);
      vehicleRoot.rotation.set(0, 0, 0);
      bodyGroup.position.set(0, 0, 0);
      bodyGroup.rotation.set(0, 0, 0);
      scene.updateMatrixWorld(true);
      playerMesh.syncFromState(player, 0, 1 / 60, car, bodyGroup, false);

      // Frame 1: vehicle moves 1.4m & turns sharply with roll/pitch — WITHOUT flushing scene matrices first!
      car.x = 1.1;
      car.y = 0.25;
      car.z = -0.9;
      car.yaw = 0.85;
      car.rollTilt = 0.08;
      car.pitchTilt = -0.04;
      car.suspOffset = 0.02;
      car.steerAngle = 0.45;

      vehicleRoot.position.set(car.x, car.y, car.z);
      vehicleRoot.rotation.y = -car.yaw;
      bodyGroup.position.y = car.suspOffset;
      bodyGroup.rotation.x = car.pitchTilt;
      bodyGroup.rotation.z = car.rollTilt;

      playerMesh.syncFromState(player, 1 / 60, 1 / 60, car, bodyGroup, false);

      // Compute exact ground-truth current-frame world seat position & quaternion
      const refRoot = vehicleRoot.clone(true);
      refRoot.updateMatrixWorld(true);
      const refBody = refRoot.children[0];
      const seat = DRIVER_SEAT_OFFSETS[car.config.modelKind]!;
      const expectedPos = new THREE.Vector3(seat.x, seat.y, seat.z).applyMatrix4(refBody.matrixWorld);
      const expectedQuat = refBody.getWorldQuaternion(new THREE.Quaternion());

      // Zero 1-frame lag: driver root matches current-frame car transform to sub-millimeter precision!
      expect(playerMesh.root.position.distanceTo(expectedPos)).toBeLessThan(1e-4);
      expect(playerMesh.root.quaternion.angleTo(expectedQuat)).toBeLessThan(1e-4);

      // Verify every upper-body & leg bone stays cleanly inside the cabin envelope at full left & right lock
      // across every vehicle model (cars + yard tractor)!
      const roofHeights: Record<keyof typeof DRIVER_SEAT_OFFSETS, number> = {
        ferrari: 1.24,
        spyder: 1.3,
        gt: 1.29,
        coupe: 1.36,
        jdm: 1.42,
        ev: 1.56,
        taxi: 1.8,
        suv: 1.82,
        yardtruck: 3.16,
        // Bicycles have no cabin; entries satisfy the Record type (loop below
        // only iterates kinds present in DRIVER_SEAT_OFFSETS, i.e. cars/truck).
        bike_cruiser: 1.6,
        bike_road: 1.55,
        bike_beach: 1.58,
      };
      const invBody = new THREE.Matrix4();
      const localBone = new THREE.Vector3();
      for (const modelKind of Object.keys(DRIVER_SEAT_OFFSETS) as Array<keyof typeof DRIVER_SEAT_OFFSETS>) {
        car.config = createVehicleConfigForModel(`test-${modelKind}`, modelKind, 0, 0, 0);
        for (const steer of [-0.45, 0, 0.45]) {
          car.steerAngle = steer;
          playerMesh.syncFromState(player, 0.1, 1 / 60, car, bodyGroup, false);
          bodyGroup.updateWorldMatrix(true, false);
          playerMesh.root.updateWorldMatrix(true, true);
          invBody.copy(bodyGroup.matrixWorld).invert();

          for (const boneName of [
            'Head',
            'HeadTop_End',
            'LeftArm',
            'LeftForeArm',
            'LeftHand',
            'RightArm',
            'RightForeArm',
            'RightHand',
          ]) {
            const b = gltf.scene.getObjectByName(boneName)!;
            b.getWorldPosition(localBone).applyMatrix4(invBody);
            // Never protrudes laterally outside the narrowest car cabin door (-0.86..+0.86)
            expect(localBone.x, `${modelKind} steer=${steer} ${boneName}.x`).toBeGreaterThan(-0.65);
            expect(localBone.x, `${modelKind} steer=${steer} ${boneName}.x`).toBeLessThan(0.25);
            // Never pokes above the car's roof / windshield top!
            expect(localBone.y, `${modelKind} steer=${steer} ${boneName}.y`).toBeLessThan(roofHeights[modelKind] - 0.02);
          }

          // Feet stay tucked above the asphalt (never dangling beneath the car's floorpan)
          for (const footName of ['LeftFoot', 'RightFoot']) {
            const f = gltf.scene.getObjectByName(footName)!;
            f.getWorldPosition(localBone).applyMatrix4(invBody);
            expect(localBone.y, `${modelKind} steer=${steer} ${footName}.y`).toBeGreaterThan(-0.02);
          }
        }
      }
    } finally {
      (globalThis as unknown as { document?: unknown }).document = prevDoc;
    }
  });

  it('maintains lively proximity-streamed traffic and pedestrians across all 14 districts without water/building spawns', () => {
    // 1. All 36 stroll routes cover the full expanded city (including Sunset Hills & North Bay Highlands)
    //    and every waypoint sits on dry walkable ground outside building colliders!
    expect(STROLL_ROUTES.length).toBeGreaterThanOrEqual(36);
    expect(STROLL_ROUTES.some((r) => r.some((pt) => pt.x <= -540 && pt.z <= -450))).toBe(true);
    expect(STROLL_ROUTES.some((r) => r.some((pt) => pt.z <= -540))).toBe(true);

    for (let ri = 0; ri < STROLL_ROUTES.length; ri++) {
      for (const wp of STROLL_ROUTES[ri]) {
        expect(isDeepWater(wp.x, wp.z), `route ${ri + 1} (${wp.x},${wp.z}) must not be in deep water`).toBe(false);
        const insideBuilding = blueprint.colliders.some(
          (b) => wp.x > b.minX + 0.2 && wp.x < b.maxX - 0.2 && wp.z > b.minZ + 0.2 && wp.z < b.maxZ - 0.2,
        );
        expect(insideBuilding, `route ${ri + 1} (${wp.x},${wp.z}) must not lie inside a building`).toBe(false);
      }
    }

    // 2. High-density fleet (68 traffic cars & 144 pedestrians) invisibly streams lively crowds around the player
    const traffic = createTrafficCars(blueprint.trafficNodes, 68);
    const peds = createPedestrians(144);
    expect(traffic.length).toBe(68);
    expect(peds.length).toBe(144);

    // Step around Ocean Drive (140, -60) then relocate focus to Sunset Hills (-470, -470)
    for (const [fx, fz, label] of [
      [140, -60, 'Ocean Drive'],
      [-470, -470, 'Sunset Hills'],
    ] as const) {
      for (let step = 0; step < 120; step++) {
        stepTraffic(traffic, blueprint.trafficNodes, [], 1 / 60, blueprint.colliders, blueprint.propObbs, fx, fz);
        stepPedestrians(peds, [], 1 / 60, traffic, blueprint.colliders, fx, fz);
      }
      const nearTraffic = traffic.filter((c) => Math.hypot(c.x - fx, c.z - fz) <= TRAFFIC_RENDER_DIST + 85).length;
      const nearPeds = peds.filter((p) => Math.hypot(p.x - fx, p.z - fz) <= PED_RENDER_DIST + 65).length;
      expect(nearTraffic, `${label} should have lively local traffic`).toBeGreaterThanOrEqual(40);
      expect(nearPeds, `${label} should have lively local pedestrian crowds`).toBeGreaterThanOrEqual(60);
    }
  });

  it('prevents traffic velocity spikes, never-ending car ricochet chain reactions, and pedestrian oscillation glitches', () => {
    const traffic = createTrafficCars(blueprint.trafficNodes, 68);
    const peds = createPedestrians(144);

    // 1. Run 10 full seconds (600 frames) of dense AI traffic + pedestrians around Ocean Drive
    let maxTrafficSpeed = 0;
    let maxSimultaneousStunned = 0;
    for (let f = 0; f < 600; f++) {
      stepTraffic(
        traffic,
        blueprint.trafficNodes,
        [],
        1 / 60,
        blueprint.colliders,
        blueprint.propObbs,
        140,
        -60,
        peds,
      );
      stepPedestrians(peds, [], 1 / 60, traffic, blueprint.colliders, 140, -60);

      let stunnedNow = 0;
      for (const c of traffic) {
        const spd = Math.hypot(c.vx, c.vz);
        if (spd > maxTrafficSpeed) maxTrafficSpeed = spd;
        if (c.stunnedTimer > 0) stunnedNow++;
      }
      if (stunnedNow > maxSimultaneousStunned) maxSimultaneousStunned = stunnedNow;
    }

    // No phantom lerp velocity spikes (previously hit 45-400+ m/s on turns & post-crash recovery!)
    expect(maxTrafficSpeed).toBeLessThan(26);
    // Normal AI traffic must NOT devolve into a chain-reaction pinball pileup!
    expect(maxSimultaneousStunned).toBeLessThanOrEqual(2);

    // 2. Even after a hard collision sends a traffic car spinning, it settles smoothly and re-joins traffic
    //    WITHOUT rocketing back to its old lane or triggering an infinite ricochet chain!
    const target = traffic[0];
    target.vx = 18;
    target.vz = -12;
    target.yawRate = 2.8;
    target.stunnedTimer = 1.6;
    let maxPostCrashSpeed = 0;
    for (let f = 0; f < 300; f++) {
      stepTraffic(
        traffic,
        blueprint.trafficNodes,
        [],
        1 / 60,
        blueprint.colliders,
        blueprint.propObbs,
        target.x,
        target.z,
        peds,
      );
      const spd = Math.hypot(target.vx, target.vz);
      if (spd > maxPostCrashSpeed) maxPostCrashSpeed = spd;
    }
    expect(maxPostCrashSpeed).toBeLessThan(29);
    expect(target.stunnedTimer).toBe(0);

    // 3. Two pedestrians walking directly head-on on a sidewalk smoothly pass each other (zero oscillation!)
    const headOn = createPedestrians(2);
    headOn[0].waypoints = [
      { x: 128, z: -20 },
      { x: 128, z: 20 },
    ];
    headOn[0].wpIndex = 1;
    headOn[0].dir = 1;
    headOn[0].x = 128;
    headOn[0].z = -4;
    headOn[0].speed = 1.6;

    headOn[1].waypoints = [
      { x: 128, z: -20 },
      { x: 128, z: 20 },
    ];
    headOn[1].wpIndex = 0;
    headOn[1].dir = -1;
    headOn[1].x = 128;
    headOn[1].z = 4;
    headOn[1].speed = 1.6;

    for (let f = 0; f < 300; f++) {
      stepPedestrians(headOn, [], 1 / 60, [], blueprint.colliders);
    }
    // Both walkers smoothly passed each other and progressed past z=0!
    expect(headOn[0].z).toBeGreaterThan(2.5);
    expect(headOn[1].z).toBeLessThan(-2.5);

    // Zero pedestrians ended up in deep water
    for (const p of peds) {
      expect(isDeepWater(p.x, p.z)).toBe(false);
    }
  });

  it('indexes static colliders and props in SpatialHash2D and runs mutually-exclusive 4-phase intersection signals', () => {
    // 1. SpatialHash2D returns deduplicated exact matches for points & multi-cell AABBs
    const colHash = buildColliderSpatialHash(blueprint.colliders, 24);
    const obbHash = buildObbSpatialHash(blueprint.propObbs, 16);
    expect(colHash.size).toBe(blueprint.colliders.length);
    expect(obbHash.size).toBe(blueprint.propObbs.length);

    const nearHotel = colHash.queryRadius(116, -56, 4);
    expect(nearHotel.length).toBeGreaterThan(0);
    expect(new Set(nearHotel).size).toBe(nearHotel.length); // Zero duplicates across cells

    const nearCafe = obbHash.queryRadius(129.2, 1, 12);
    expect(nearCafe.length).toBeGreaterThan(0);
    expect(new Set(nearCafe).size).toBe(nearCafe.length);

    const pointHash = new SpatialHash2D<number>(10);
    pointHash.insertPoint(-540, -540, 1);
    pointHash.insertPoint(-535, -538, 2);
    pointHash.insertPoint(140, 20, 3);
    const nwHits = pointHash.queryRadius(-538, -539, 8);
    expect(nwHits.sort()).toEqual([1, 2]);

    // 2. Shared TrafficSignalController matches physical blueprint signals & enforces safe clearance phases
    const signals = createTrafficSignalController(blueprint.trafficSignals);
    expect(signals.intersections.length).toBe(blueprint.trafficSignals.length);

    let sawNsGreen = false;
    let sawEwGreen = false;
    let sawAllRed = false;
    let sawNsPedWalk = false;
    let sawEwPedWalk = false;
    for (let t = 0; t < SIGNAL_CYCLE_SEC; t += 0.25) {
      const st = evaluateSignalPhase(t, 0);
      // Safety invariant: N-S and E-W can NEVER both be green or yellow simultaneously!
      expect(st.nsLight !== 'red' && st.ewLight !== 'red').toBe(false);
      // Pedestrian walk never fires when cross-traffic has green or yellow
      if (st.nsPedWalk) expect(st.ewLight).toBe('red');
      if (st.ewPedWalk) expect(st.nsLight).toBe('red');
      if (st.nsLight === 'green') sawNsGreen = true;
      if (st.ewLight === 'green') sawEwGreen = true;
      if (st.nsLight === 'red' && st.ewLight === 'red') sawAllRed = true;
      if (st.nsPedWalk) sawNsPedWalk = true;
      if (st.ewPedWalk) sawEwPedWalk = true;
    }
    expect(sawNsGreen && sawEwGreen && sawAllRed && sawNsPedWalk && sawEwPedWalk).toBe(true);
  });

  it('drives traffic with IDM car-following, red-light stop-line compliance, smooth Bezier turns, player yielding, and parked-car bypass', () => {
    const graph = buildLaneGraph(blueprint.trafficNodes);
    const signals = createTrafficSignalController(blueprint.trafficSignals);

    // 1. Lane graph builds directed lanes & Bezier turn connectors with curvature speed limits
    expect(graph.lanes.length).toBeGreaterThan(250);
    expect(graph.connectors.length).toBeGreaterThan(600);
    const rightConns = graph.connectors.filter((c) => c.turnKind === 'right');
    const leftConns = graph.connectors.filter((c) => c.turnKind === 'left');
    expect(rightConns.length).toBeGreaterThan(100);
    expect(leftConns.length).toBeGreaterThan(100);
    for (const rc of rightConns) {
      expect(rc.maxSpeed).toBeLessThan(8.5);
    }
    for (const lc of leftConns) {
      expect(lc.maxSpeed).toBeLessThan(9.5);
    }

    // Pick a central signalized intersection (Collins Ave x=70, 5th St z=-20 -> ix=7, iz=6? let's query signals!)
    const sigInt = signals.intersections.find((s) => s.ix >= 2 && s.ix <= 6 && s.iz >= 2 && s.iz <= 6)!;
    expect(sigInt).toBeDefined();
    // Incoming N-S lane heading North from (ix, iz+1) -> (ix, iz)
    const southNodeId = (sigInt.iz + 1) * blueprint.avenueXs.length + sigInt.ix;
    const nsLane = getLaneByNodes(graph, southNodeId, sigInt.nodeId)!;
    expect(nsLane).toBeDefined();
    expect(nsLane.axis).toBe('ns');

    // Find an elapsed time where N-S is RED (right at start of E-W green)
    let redTime = 0;
    for (let t = 0; t < SIGNAL_CYCLE_SEC; t += 0.2) {
      if (signals.getVehicleAspect(sigInt.nodeId, 'ns', t) === 'red') {
        // Pick a moment with at least 4s of red remaining
        if (signals.getVehicleAspect(sigInt.nodeId, 'ns', t + 4.0) === 'red') {
          redTime = t;
          break;
        }
      }
    }

    // 2. Red-light stop-line compliance: car brakes and halts before stop line, lighting brake lamps!
    const redCar = createTrafficCars(blueprint.trafficNodes, 1)[0];
    const startDist = nsLane.length - 26;
    const startSample = sampleRoadLane(nsLane, startDist);
    redCar.laneId = nsLane.id;
    redCar.connectorId = -1;
    redCar.fromNode = nsLane.fromNode;
    redCar.toNode = nsLane.toNode;
    redCar.distAlong = startDist;
    redCar.progress = startDist / nsLane.length;
    redCar.x = startSample.x;
    redCar.z = startSample.z;
    redCar.yaw = startSample.yaw;
    redCar.speed = 12;
    redCar.vx = startSample.tx * 12;
    redCar.vz = startSample.tz * 12;
    redCar.nextConnectorId = nsLane.outgoingConnectors.find((cid) => graph.connectors[cid].turnKind === 'straight')!;

    let sawBraking = false;
    for (let f = 0; f < 210; f++) {
      stepTraffic([redCar], blueprint.trafficNodes, [], 1 / 60, blueprint.colliders, blueprint.propObbs, undefined, undefined, undefined, {
        elapsed: redTime + f / 60,
        signals,
        laneGraph: graph,
      });
      if (redCar.braking) sawBraking = true;
    }
    expect(sawBraking).toBe(true);
    expect(redCar.connectorId).toBe(-1); // Still behind stop line, never ran the red light!
    expect(redCar.speed).toBeLessThan(0.6);
    expect(redCar.distAlong).toBeLessThanOrEqual(nsLane.length + 0.5);

    // Once signal turns GREEN, the car accelerates smoothly through the intersection!
    let greenTime = redTime;
    while (signals.getVehicleAspect(sigInt.nodeId, 'ns', greenTime) !== 'green') {
      greenTime += 0.5;
    }
    for (let f = 0; f < 300; f++) {
      stepTraffic([redCar], blueprint.trafficNodes, [], 1 / 60, blueprint.colliders, blueprint.propObbs, undefined, undefined, undefined, {
        elapsed: greenTime + f / 60,
        signals,
        laneGraph: graph,
      });
    }
    expect(redCar.speed).toBeGreaterThan(7.0);
    expect(redCar.laneId).not.toBe(nsLane.id); // Cleared the intersection onto the outgoing lane!

    // 3. Smooth Bezier right turn: activates right turn signal, slows down for the corner, never clips sidewalk!
    const turnCar = createTrafficCars(blueprint.trafficNodes, 1)[0];
    const rightConnId = nsLane.outgoingConnectors.find((cid) => graph.connectors[cid].turnKind === 'right')!;
    expect(rightConnId).toBeDefined();
    const tStartDist = nsLane.length - 20;
    const tSample = sampleRoadLane(nsLane, tStartDist);
    turnCar.laneId = nsLane.id;
    turnCar.connectorId = -1;
    turnCar.fromNode = nsLane.fromNode;
    turnCar.toNode = nsLane.toNode;
    turnCar.distAlong = tStartDist;
    turnCar.progress = tStartDist / nsLane.length;
    turnCar.x = tSample.x;
    turnCar.z = tSample.z;
    turnCar.yaw = tSample.yaw;
    turnCar.speed = 14;
    turnCar.nextConnectorId = rightConnId;

    let sawRightBlinker = false;
    let enteredRightConn = false;
    let maxTurnSpeed = 0;
    for (let f = 0; f < 240; f++) {
      stepTraffic([turnCar], blueprint.trafficNodes, [], 1 / 60, blueprint.colliders, blueprint.propObbs, undefined, undefined, undefined, {
        laneGraph: graph,
      });
      if (turnCar.turnSignal === 1) sawRightBlinker = true;
      if (turnCar.connectorId === rightConnId) {
        enteredRightConn = true;
        maxTurnSpeed = Math.max(maxTurnSpeed, turnCar.speed);
      }
      expect(isOnCityBlockSidewalk(turnCar.x, turnCar.z), 'turning car must never clip raised sidewalk corner').toBe(false);
    }
    expect(sawRightBlinker).toBe(true);
    expect(enteredRightConn).toBe(true);
    expect(maxTurnSpeed).toBeLessThan(9.5); // Decelerated cleanly for 90-deg turn instead of 15 m/s!

    // 4. Traffic yields cleanly for the on-foot player standing ahead in the lane!
    const yieldCar = createTrafficCars(blueprint.trafficNodes, 1)[0];
    const ySample = sampleRoadLane(nsLane, 10);
    const playerAhead = sampleRoadLane(nsLane, 21);
    yieldCar.laneId = nsLane.id;
    yieldCar.connectorId = -1;
    yieldCar.fromNode = nsLane.fromNode;
    yieldCar.toNode = nsLane.toNode;
    yieldCar.distAlong = 10;
    yieldCar.progress = 10 / nsLane.length;
    yieldCar.x = ySample.x;
    yieldCar.z = ySample.z;
    yieldCar.yaw = ySample.yaw;
    yieldCar.speed = 10;
    for (let f = 0; f < 180; f++) {
      stepTraffic([yieldCar], blueprint.trafficNodes, [], 1 / 60, blueprint.colliders, blueprint.propObbs, undefined, undefined, undefined, {
        laneGraph: graph,
        playerPos: { x: playerAhead.x, z: playerAhead.z, onFoot: true },
      });
    }
    expect(yieldCar.speed).toBeLessThan(0.5);
    expect(Math.hypot(yieldCar.x - playerAhead.x, yieldCar.z - playerAhead.z)).toBeGreaterThan(2.4);

    // 5. Parked-car bypass: car stuck behind a stationary player vehicle swings around and passes it!
    const bypassCar = createTrafficCars(blueprint.trafficNodes, 1)[0];
    const bStart = sampleRoadLane(nsLane, 8);
    const parkedPos = sampleRoadLane(nsLane, 20);
    bypassCar.laneId = nsLane.id;
    bypassCar.connectorId = -1;
    bypassCar.fromNode = nsLane.fromNode;
    bypassCar.toNode = nsLane.toNode;
    bypassCar.distAlong = 8;
    bypassCar.progress = 8 / nsLane.length;
    bypassCar.x = bStart.x;
    bypassCar.z = bStart.z;
    bypassCar.yaw = bStart.yaw;
    bypassCar.speed = 8;

    const parkedCar = createVehicleState(DEFAULT_VEHICLES[0]);
    parkedCar.x = parkedPos.x;
    parkedCar.z = parkedPos.z;
    parkedCar.yaw = parkedPos.yaw;
    parkedCar.vx = 0;
    parkedCar.vz = 0;
    parkedCar.speed = 0;

    let minLateral = 0;
    for (let f = 0; f < 540; f++) {
      stepTraffic([bypassCar], blueprint.trafficNodes, [parkedCar], 1 / 60, blueprint.colliders, blueprint.propObbs, undefined, undefined, undefined, {
        laneGraph: graph,
      });
      minLateral = Math.min(minLateral, bypassCar.lateralOffset);
    }
    expect(minLateral).toBeLessThan(-1.8);
    expect(bypassCar.distAlong).toBeGreaterThan(28); // Successfully passed the parked vehicle!
    expect(Math.abs(bypassCar.lateralOffset)).toBeLessThan(1.2); // Merged cleanly back into right lane!
  });

  it('builds a connected Sidewalk & Crosswalk Graph, steers pedestrians cleanly around street props, and tracks real actualSpeed', () => {
    const swGraph = buildSidewalkGraph(blueprint);
    expect(swGraph.nodes.length).toBeGreaterThan(280);
    expect(swGraph.edges.length).toBeGreaterThan(900);
    const crosswalkEdges = swGraph.edges.filter((e) => e.kind === 'crosswalk');
    expect(crosswalkEdges.length).toBeGreaterThan(250);
    expect(swGraph.pois.length).toBeGreaterThan(15);

    // Every sidewalk graph node is reachable from node 0 (no orphaned loops)
    {
      const adj = new Map<number, number[]>();
      for (const e of swGraph.edges) {
        const a = adj.get(e.fromNode) ?? [];
        a.push(e.toNode);
        adj.set(e.fromNode, a);
      }
      const seen = new Set<number>([0]);
      const stack = [0];
      while (stack.length > 0) {
        const c = stack.pop()!;
        for (const nb of adj.get(c) ?? []) {
          if (!seen.has(nb)) {
            seen.add(nb);
            stack.push(nb);
          }
        }
      }
      expect(seen.size).toBe(swGraph.nodes.length);
    }

    // Every sidewalk graph node sits on dry walkable ground outside building colliders
    for (const node of swGraph.nodes) {
      expect(isDeepWater(node.x, node.z), `sidewalk node ${node.id} (${node.x},${node.z}) in deep water`).toBe(false);
      const inBuilding = blueprint.colliders.some(
        (b) => node.x > b.minX + 0.1 && node.x < b.maxX - 0.1 && node.z > b.minZ + 0.1 && node.z < b.maxZ - 0.1,
      );
      expect(inBuilding, `sidewalk node ${node.id} (${node.x},${node.z}) inside building`).toBe(false);
    }

    // 1. Pedestrian walking straight toward an Ocean Drive sidewalk café OBB smoothly curves around it (zero clipping!)
    const cafeSpec = blueprint.sidewalkCafes[0];
    expect(cafeSpec).toBeDefined();
    const cafeObb = blueprint.propObbs.find(
      (o) => Math.abs(o.cx - cafeSpec.x) < 0.05 && Math.abs(o.cz - cafeSpec.z) < 0.05,
    )!;
    expect(cafeObb).toBeDefined();

    const walker = createPedestrians(1, swGraph)[0];
    walker.waypoints = [
      { x: cafeSpec.x, z: cafeSpec.z - 6 },
      { x: cafeSpec.x, z: cafeSpec.z + 6 },
    ];
    walker.wpIndex = 1;
    walker.dir = 1;
    walker.x = cafeSpec.x;
    walker.z = cafeSpec.z - 5;
    walker.speed = 1.6;

    let maxLatOffset = 0;
    for (let f = 0; f < 360; f++) {
      stepPedestrians([walker], [], 1 / 60, [], blueprint.colliders, cafeSpec.x, cafeSpec.z, blueprint.propObbs, {
        sidewalkGraph: swGraph,
      });
      maxLatOffset = Math.max(maxLatOffset, Math.abs(walker.x - cafeSpec.x));
      // Never clips into the café table OBB!
      expect(resolveCircleOBB(walker.x, walker.z, 0.38, cafeObb).hit).toBe(false);
    }
    expect(maxLatOffset).toBeGreaterThan(0.8); // Actively curved around the café table
    expect(walker.z).toBeGreaterThan(cafeSpec.z + 2.0); // Successfully passed past it
    expect(walker.actualSpeed).toBeGreaterThan(0.8);

    // 2. Graph-navigating pedestrians roam across connected sidewalk & crosswalk edges over time
    const crowd = createPedestrians(48, swGraph);
    const startEdges = crowd.map((p) => p.navEdgeId);
    for (let f = 0; f < 600; f++) {
      stepPedestrians(crowd, [], 1 / 60, [], blueprint.colliders, undefined, undefined, blueprint.propObbs, {
        sidewalkGraph: swGraph,
      });
    }
    const transitioned = crowd.filter((p, idx) => p.navEdgeId !== startEdges[idx]).length;
    expect(transitioned).toBeGreaterThanOrEqual(8);
  });

  it('runs living pedestrian FSM: waits at red crosswalks, crosses on Walk, pauses at POIs, and flees crashes/horns', () => {
    const swGraph = buildSidewalkGraph(blueprint);
    const signals = createTrafficSignalController(blueprint.trafficSignals);

    // 1. Crosswalk waiting & brisk crossing tied to TrafficSignalController
    const sigCwEdge = swGraph.edges.find(
      (e) => e.kind === 'crosswalk' && e.walkAxis !== null && signals.isSignalizedNode(e.intersectionNodeId),
    )!;
    expect(sigCwEdge).toBeDefined();

    // Find a time when pedestrian Walk is OFF (Don't Walk) and another when Walk is ON
    let dontWalkTime = 0;
    for (let t = 0; t < SIGNAL_CYCLE_SEC; t += 0.2) {
      if (
        !signals.canPedestrianWalk(sigCwEdge.intersectionNodeId, sigCwEdge.walkAxis!, t) &&
        !signals.canPedestrianWalk(sigCwEdge.intersectionNodeId, sigCwEdge.walkAxis!, t + 3.0)
      ) {
        dontWalkTime = t;
        break;
      }
    }
    let walkTime = dontWalkTime;
    while (!signals.canPedestrianWalk(sigCwEdge.intersectionNodeId, sigCwEdge.walkAxis!, walkTime)) {
      walkTime += 0.25;
    }

    const fromCorner = swGraph.nodes[sigCwEdge.fromNode];
    const toCorner = swGraph.nodes[sigCwEdge.toNode];
    const cwPed = createPedestrians(1, swGraph)[0];
    cwPed.navEdgeId = sigCwEdge.id;
    cwPed.navFromNode = sigCwEdge.fromNode;
    cwPed.navToNode = sigCwEdge.toNode;
    cwPed.behaviorMode = 'wait_crosswalk';
    cwPed.behaviorTimer = 0;
    cwPed.x = fromCorner.x;
    cwPed.z = fromCorner.z;
    cwPed.actualSpeed = 1.4;

    // During Don't Walk: pedestrian waits calmly at the curb and slows to idle!
    for (let f = 0; f < 90; f++) {
      stepPedestrians([cwPed], [], 1 / 60, [], blueprint.colliders, fromCorner.x, fromCorner.z, blueprint.propObbs, {
        elapsed: dontWalkTime + f / 60,
        signals,
        sidewalkGraph: swGraph,
      });
    }
    expect(cwPed.behaviorMode).toBe('wait_crosswalk');
    expect(cwPed.actualSpeed).toBeLessThan(0.15);
    expect(Math.hypot(cwPed.x - fromCorner.x, cwPed.z - fromCorner.z)).toBeLessThan(0.5);

    // Once Walk turns on: pedestrian enters 'crossing' and crosses cleanly to the far curb!
    let sawCrossing = false;
    for (let f = 0; f < 180; f++) {
      stepPedestrians([cwPed], [], 1 / 60, [], blueprint.colliders, fromCorner.x, fromCorner.z, blueprint.propObbs, {
        elapsed: walkTime + f / 60,
        signals,
        sidewalkGraph: swGraph,
      });
      if ((cwPed.behaviorMode as string) === 'crossing') sawCrossing = true;
    }
    expect(sawCrossing).toBe(true);
    expect(Math.hypot(cwPed.x - toCorner.x, cwPed.z - toCorner.z)).toBeLessThan(
      Math.hypot(fromCorner.x - toCorner.x, fromCorner.z - toCorner.z) - 2.5,
    );

    // 2. Smart-Object POI pause: casual stroller pauses near Hotel Solaire storefront, then resumes strolling
    const poi = swGraph.pois[0];
    expect(poi).toBeDefined();
    const poiPed = createPedestrians(1, swGraph)[0];
    poiPed.speed = 1.45;
    poiPed.poiCooldown = 0;
    poiPed.behaviorMode = 'stroll';
    poiPed.x = poi.x + 0.3;
    poiPed.z = poi.z + 0.3;
    // Keep nav edge non-crosswalk
    const nonCw = swGraph.edges.find((e) => e.kind === 'sidewalk')!;
    poiPed.navEdgeId = nonCw.id;
    poiPed.navFromNode = nonCw.fromNode;
    poiPed.navToNode = nonCw.toNode;

    let sawIdlePoi = false;
    let minIdleSpeed = Infinity;
    for (let f = 0; f < 450; f++) {
      stepPedestrians([poiPed], [], 1 / 60, [], blueprint.colliders, poi.x, poi.z, blueprint.propObbs, {
        elapsed: f / 60,
        sidewalkGraph: swGraph,
      });
      if ((poiPed.behaviorMode as string) === 'idle_poi') {
        sawIdlePoi = true;
        minIdleSpeed = Math.min(minIdleSpeed, poiPed.actualSpeed);
      }
    }
    expect(sawIdlePoi).toBe(true);
    expect(minIdleSpeed).toBeLessThan(0.2);
    expect(poiPed.behaviorMode).toBe('stroll'); // Resumed strolling after pausing!

    // 3. Panic / Flee reaction: nearby crash/horn danger pulse sends walker sprinting away
    const fleePed = createPedestrians(1, swGraph)[0];
    fleePed.x = 156;
    fleePed.z = 20;
    fleePed.speed = 1.4;
    fleePed.behaviorMode = 'stroll';
    const dangerX = 156;
    const dangerZ = 25;

    let sawFlee = false;
    let maxFleeSpeed = 0;
    for (let f = 0; f < 300; f++) {
      stepPedestrians([fleePed], [], 1 / 60, [], blueprint.colliders, fleePed.x, fleePed.z, blueprint.propObbs, {
        elapsed: f / 60,
        sidewalkGraph: swGraph,
        dangerPulses: f === 0 ? [{ x: dangerX, z: dangerZ, radius: 18 }] : [],
      });
      if ((fleePed.behaviorMode as string) === 'flee') {
        sawFlee = true;
        maxFleeSpeed = Math.max(maxFleeSpeed, fleePed.actualSpeed);
      }
    }
    expect(sawFlee).toBe(true);
    expect(maxFleeSpeed).toBeGreaterThan(2.5);
    expect(Math.hypot(fleePed.x - dangerX, fleePed.z - dangerZ)).toBeGreaterThan(10);
    expect(fleePed.behaviorMode).toBe('stroll'); // Recovered cleanly back to normal strolling!
  });

  it('runs unified 68-car + 144-pedestrian city simulation for 1,200 frames with signals, turns, crosswalks, and zero deadlocks', () => {
    const graph = buildLaneGraph(blueprint.trafficNodes);
    const swGraph = buildSidewalkGraph(blueprint);
    const signals = createTrafficSignalController(blueprint.trafficSignals);
    const fleet = DEFAULT_VEHICLES.map(createVehicleState);
    const traffic = createTrafficCars(blueprint.trafficNodes, 68);
    const peds = createPedestrians(144, swGraph);

    let sawCarBraking = false;
    let sawTurnSignal = false;
    let sawBezierConnector = false;
    let sawPedWait = false;
    let sawPedCross = false;
    let maxCarSpeed = 0;

    const startCarPos = traffic.map((c) => ({ x: c.x, z: c.z }));
    const focusX = 70; // Collins Ave & 5th St — dense signalized Midtown/Ocean Dr corridor
    const focusZ = -20;

    for (let f = 0; f < 1200; f++) {
      const elapsed = f / 60;
      stepTraffic(
        traffic,
        blueprint.trafficNodes,
        fleet,
        1 / 60,
        blueprint.colliders,
        blueprint.propObbs,
        focusX,
        focusZ,
        peds,
        { elapsed, signals, laneGraph: graph },
      );
      stepPedestrians(
        peds,
        fleet,
        1 / 60,
        traffic,
        blueprint.colliders,
        focusX,
        focusZ,
        blueprint.propObbs,
        { elapsed, signals, sidewalkGraph: swGraph },
      );

      for (let i = 0; i < traffic.length; i++) {
        const c = traffic[i];
        if (c.braking) sawCarBraking = true;
        if (c.turnSignal !== 0) sawTurnSignal = true;
        if (c.connectorId >= 0) sawBezierConnector = true;
        const spd = Math.hypot(c.vx, c.vz);
        if (spd > maxCarSpeed) maxCarSpeed = spd;
      }
      for (let i = 0; i < peds.length; i++) {
        const p = peds[i];
        if (p.behaviorMode === 'wait_crosswalk') sawPedWait = true;
        if (p.behaviorMode === 'crossing') sawPedCross = true;
      }
    }

    // Traffic health & realism invariants
    expect(sawCarBraking).toBe(true);
    expect(sawTurnSignal).toBe(true);
    expect(sawBezierConnector).toBe(true);
    expect(maxCarSpeed).toBeLessThan(26);
    const carsMoved = traffic.filter(
      (c, idx) => Math.hypot(c.x - startCarPos[idx].x, c.z - startCarPos[idx].z) > 15,
    ).length;
    expect(carsMoved).toBeGreaterThanOrEqual(45); // Fluid citywide traffic with zero global gridlock!

    for (const c of traffic) {
      expect(Number.isFinite(c.x) && Number.isFinite(c.y) && Number.isFinite(c.z)).toBe(true);
      expect(Number.isFinite(c.yaw)).toBe(true);
      expect(isDeepWater(c.x, c.z)).toBe(false);
    }

    // Pedestrian health & city-life invariants
    expect(sawPedWait).toBe(true);
    expect(sawPedCross).toBe(true);
    for (const p of peds) {
      expect(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z)).toBe(true);
      expect(Number.isFinite(p.yaw)).toBe(true);
      expect(isDeepWater(p.x, p.z)).toBe(false);
    }
  });

  it('drives two-hand suitcase pick-up, core carry, and grounded set-down with analytical arm IK and hip squat', () => {
    const parent = new THREE.Group();
    const personRoot = new THREE.Group();
    const avatarRoot = new THREE.Group();
    avatarRoot.rotation.y = Math.PI; // Same -Z forward convention as loaded human GLBs
    personRoot.add(avatarRoot);
    parent.add(personRoot);

    const makeBone = (name: string, x: number, y: number, z: number, p: THREE.Object3D) => {
      const b = new THREE.Object3D();
      b.name = name;
      b.position.set(x, y, z);
      p.add(b);
      return b;
    };

    const hips = makeBone('Hips', 0, 0.96, 0, avatarRoot);
    const spine = makeBone('Spine', 0, 0.14, 0, hips);
    const spine1 = makeBone('Spine1', 0, 0.16, 0, spine);
    const spine2 = makeBone('Spine2', 0, 0.16, 0, spine1);
    const neck = makeBone('Neck', 0, 0.14, 0, spine2);
    makeBone('Head', 0, 0.14, 0, neck);

    const lArm = makeBone('LeftArm', 0.18, 0.10, 0, spine2);
    const lFore = makeBone('LeftForeArm', 0, -0.28, 0, lArm);
    const lHand = makeBone('LeftHand', 0, -0.26, 0, lFore);

    const rArm = makeBone('RightArm', -0.18, 0.10, 0, spine2);
    const rFore = makeBone('RightForeArm', 0, -0.28, 0, rArm);
    const rHand = makeBone('RightHand', 0, -0.26, 0, rFore);

    const lUpLeg = makeBone('LeftUpLeg', 0.10, -0.04, 0, hips);
    const lLeg = makeBone('LeftLeg', 0, -0.44, 0, lUpLeg);
    makeBone('LeftFoot', 0, -0.44, 0, lLeg);

    const rUpLeg = makeBone('RightUpLeg', -0.10, -0.04, 0, hips);
    const rLeg = makeBone('RightLeg', 0, -0.44, 0, rUpLeg);
    makeBone('RightFoot', 0, -0.44, 0, rLeg);

    const rest = captureAvatarRestPose(avatarRoot);
    const bag = new THREE.Group();
    parent.add(bag);

    const fromPos = new THREE.Vector3(0, 0.0, -0.42); // Floor pickup in front of person
    const toPos = new THREE.Vector3(0, 0.66, -0.46); // Waist-high conveyor belt set-down

    // 1. Reach & Grip phase (p = 0.18): bag stays firmly planted on floor while hips squat downward!
    hips.position.copy(rest.hipsPos);
    applyLuggageTransferPose(avatarRoot, bag, {
      progress: 0.18,
      fromPos,
      toPos,
      fromPitch: 0,
      toPitch: Math.PI * 0.5,
      fromYaw: 0,
      toYaw: 0,
    });
    expect(hips.position.y).toBeLessThan(rest.hipsPos.y - 0.08);
    expect(bag.position.distanceTo(fromPos)).toBeLessThan(1e-4);

    // 2. Carry phase (p = 0.52): bag is physically held right between LeftHand and RightHand palms!
    hips.position.copy(rest.hipsPos);
    applyLuggageTransferPose(avatarRoot, bag, {
      progress: 0.52,
      fromPos,
      toPos,
      fromPitch: 0,
      toPitch: Math.PI * 0.5,
      fromYaw: 0,
      toYaw: 0,
    });
    parent.updateMatrixWorld(true);
    const handMid = lHand
      .getWorldPosition(new THREE.Vector3())
      .add(rHand.getWorldPosition(new THREE.Vector3()))
      .multiplyScalar(0.5);
    expect(bag.position.distanceTo(handMid)).toBeLessThan(0.24);
    expect(bag.position.y).toBeGreaterThan(0.5);

    // 3. Release phase (p = 0.90): bag rests solidly on destination belt at exact toPos & toPitch!
    hips.position.copy(rest.hipsPos);
    applyLuggageTransferPose(avatarRoot, bag, {
      progress: 0.90,
      fromPos,
      toPos,
      fromPitch: 0,
      toPitch: Math.PI * 0.5,
      fromYaw: 0,
      toYaw: 0,
    });
    expect(bag.position.distanceTo(toPos)).toBeLessThan(1e-4);
    expect(bag.rotation.x).toBeCloseTo(Math.PI * 0.5, 4);
  });

  it('diversifies human gaits/temperaments and poses hands cleanly overhead in the TSA millimeter-wave body scanner', () => {
    // 1. Deterministic personality distribution covers all 6 distinct temperaments & all 4 real mocap walk clips!
    const kinds = new Set<string>();
    const clips = new Set<string>();
    let minSpd = Infinity;
    let maxSpd = -Infinity;
    for (let s = 0; s < 48; s++) {
      const p = createPersonPersonality(s * 7 + 3);
      kinds.add(p.kind);
      clips.add(p.walkClip);
      minSpd = Math.min(minSpd, p.speedMul);
      maxSpd = Math.max(maxSpd, p.speedMul);
      expect(p.heightScale).toBeGreaterThanOrEqual(0.93);
      expect(p.heightScale).toBeLessThanOrEqual(1.06);
    }
    expect(kinds.size).toBe(6);
    expect(clips.size).toBe(4);
    expect(maxSpd - minSpd).toBeGreaterThan(0.35);

    // 2. Verify `applyBodyScannerPose`, `applyPersonMannerismPose` & `applySecurityGesturePose` on a full humanoid skeleton
    const avatarRoot = new THREE.Group();
    const makeBone = (name: string, x: number, y: number, z: number, p: THREE.Object3D): THREE.Bone => {
      const b = new THREE.Bone();
      b.name = name;
      b.position.set(x, y, z);
      p.add(b);
      return b;
    };
    const hips = makeBone('Hips', 0, 0.96, 0, avatarRoot);
    const spine = makeBone('Spine', 0, 0.14, 0, hips);
    const spine1 = makeBone('Spine1', 0, 0.14, 0, spine);
    const spine2 = makeBone('Spine2', 0, 0.14, 0, spine1);
    const neck = makeBone('Neck', 0, 0.14, 0, spine2);
    makeBone('Head', 0, 0.14, 0, neck);
    const lArm = makeBone('LeftArm', 0.18, 0.10, 0, spine2);
    const lFore = makeBone('LeftForeArm', 0, -0.28, 0, lArm);
    const lHand = makeBone('LeftHand', 0, -0.26, 0, lFore);
    const rArm = makeBone('RightArm', -0.18, 0.10, 0, spine2);
    const rFore = makeBone('RightForeArm', 0, -0.28, 0, rArm);
    const rHand = makeBone('RightHand', 0, -0.26, 0, rFore);
    makeBone('LeftUpLeg', 0.10, -0.04, 0, hips);
    makeBone('RightUpLeg', -0.10, -0.04, 0, hips);

    // Hands-up Millimeter-Wave AIT Body Scanner pose lifts BOTH hands above shoulder height!
    avatarRoot.updateMatrixWorld(true);
    const lShoulderY = lArm.getWorldPosition(new THREE.Vector3()).y;
    const rShoulderY = rArm.getWorldPosition(new THREE.Vector3()).y;
    applyBodyScannerPose(avatarRoot, 1.0);
    avatarRoot.updateMatrixWorld(true);
    expect(lHand.getWorldPosition(new THREE.Vector3()).y).toBeGreaterThan(lShoulderY + 0.12);
    expect(rHand.getWorldPosition(new THREE.Vector3()).y).toBeGreaterThan(rShoulderY + 0.12);

    // Every temperament & security gesture runs cleanly with finite bone rotations
    for (let s = 0; s < 12; s++) {
      const prof = createPersonPersonality(s * 13);
      applyPersonMannerismPose(avatarRoot, prof, s % 2 === 0, 4.5 + s, s % 3 === 0);
    }
    for (const mode of ['present_id', 'officer_wave', 'wand_sweep'] as const) {
      applySecurityGesturePose(avatarRoot, mode, 3.2, 1.0);
    }
    avatarRoot.traverse((o) => {
      expect(Number.isFinite(o.rotation.x)).toBe(true);
      expect(Number.isFinite(o.rotation.y)).toBe(true);
      expect(Number.isFinite(o.rotation.z)).toBe(true);
    });

    // 3. Solid dynamic NPC collisions & Ticket-Gated Airport Police / Passport Control Enforcement!
    const terminal = INTERIORS.find((v) => v.id === 'airport-terminal')!;
    const p = createInitialPlayerState(createVehicleState(DEFAULT_VEHICLES[0]));
    p.y = INTERIOR_ORIGIN_Y + FLOOR_STRIDE_Y; // Floor 1 (Level 2 TSA & Passport Control)

    // 3a. Dynamic solid person circle prevents walking right through a crowd member/officer!
    p.x = -13.5;
    p.z = 11.2;
    const dynCrowd = [{ x: -13.5, z: 10.2, radius: 0.36 }];
    for (let i = 0; i < 40; i++) {
      stepPlayerInInterior(
        p,
        terminal,
        { forward: 1, right: 0, sprint: true, jump: false, cameraYaw: 0 },
        1 / 60,
        undefined,
        { dynamicSolidCircles: dynCrowd, flightTicket: null },
      );
    }
    expect(Math.hypot(p.x - -13.5, p.z - 10.2)).toBeGreaterThanOrEqual(0.60);

    // 3b. Attempting to run through TSA Security WITHOUT a ticket (through TDC pass-through lane) is blocked by Airport Police!
    p.x = -12.3;
    p.z = 8.6;
    let blockedEv: string | null = null;
    for (let i = 0; i < 40; i++) {
      const ev = stepPlayerInInterior(
        p,
        terminal,
        { forward: 1, right: 0, sprint: true, jump: false, cameraYaw: 0 },
        1 / 60,
        undefined,
        { flightTicket: null },
      );
      if (ev) blockedEv = ev;
    }
    expect(blockedEv).toBe('tsa_blocked_no_ticket');
    expect(p.z).toBeGreaterThanOrEqual(7.84);

    // 3c. With a bought Domestic US ticket (New York JFK), TSA clears the player straight through!
    const usTicket = {
      flightId: 'us-jfk',
      flightCode: 'SC-115',
      destination: 'NEW YORK JFK',
      airportCode: 'JFK',
      gate: 'A2' as const,
      concourse: 'Concourse A (Domestic)' as const,
      isInternational: false,
      seat: '14C',
      boardingGroup: 'Group 2',
      tsaVerified: false,
      passportVerified: false,
    };
    p.x = -17.5;
    p.z = 7.9;
    let verifiedEv: string | null = null;
    for (let i = 0; i < 90; i++) {
      const ev = stepPlayerInInterior(
        p,
        terminal,
        { forward: 1, right: 0, sprint: false, jump: false, cameraYaw: 0 },
        1 / 60,
        undefined,
        { flightTicket: usTicket },
      );
      if (ev === 'tsa_verified') {
        verifiedEv = ev;
        usTicket.tsaVerified = true;
      }
    }
    expect(verifiedEv).toBe('tsa_verified');
    expect(p.z).toBeLessThan(3.0); // Walked cleanly through the Millimeter-Wave Body Scanner!

    // 3d. Trying to enter International Terminal Concourse B with only a Domestic US ticket is stopped at Passport Control!
    p.x = -24.7;
    p.z = -28.6;
    let intlBlockEv: string | null = null;
    for (let i = 0; i < 40; i++) {
      const ev = stepPlayerInInterior(
        p,
        terminal,
        { forward: 1, right: 0, sprint: true, jump: false, cameraYaw: 0 },
        1 / 60,
        undefined,
        { flightTicket: usTicket },
      );
      if (ev) intlBlockEv = ev;
    }
    expect(intlBlockEv).toBe('passport_blocked_domestic');
    expect(p.z).toBeGreaterThanOrEqual(-29.31);

    // 3e. With an International ticket (London LHR), Passport Control clears the player into International Concourse B!
    const intlTicket = { ...usTicket, flightId: 'intl-lhr', flightCode: 'BA-208', destination: 'LONDON LHR', gate: 'B1' as const, isInternational: true, passportVerified: false };
    p.x = -24.7;
    p.z = -28.6;
    let passClearEv: string | null = null;
    for (let i = 0; i < 60; i++) {
      const ev = stepPlayerInInterior(
        p,
        terminal,
        { forward: 1, right: 0, sprint: false, jump: false, cameraYaw: 0 },
        1 / 60,
        undefined,
        { flightTicket: intlTicket },
      );
      if (ev === 'passport_verified') {
        passClearEv = ev;
        intlTicket.passportVerified = true;
      }
    }
    expect(passClearEv).toBe('passport_verified');
    expect(p.z).toBeLessThan(-31.2);

    // 4. Real Human Stop-and-Go Serpentine Queue Physics (Discrete Steps, Phone Distraction Gaps & Annoyed Neighbors!)
    const qPath = buildQueuePath(
      [
        { x: -6.1, z: 14.8 },
        { x: -6.1, z: 12.9 },
        { x: -23.9, z: 12.9 },
        { x: -23.9, z: 11.1 },
        { x: -6.1, z: 11.1 },
        { x: -6.1, z: 9.3 },
        { x: -13.5, z: 9.3 },
        { x: -13.5, z: 8.92 },
      ],
      0.58,
    );
    expect(qPath.totalLength).toBeGreaterThan(45);

    const qSim = new PedestrianQueueSim(qPath, [
      { id: 0, behavior: 'attentive', seed: 10 },
      { id: 1, behavior: 'impatient', seed: 20 },
      { id: 2, behavior: 'phone_glued', seed: 30 },
      { id: 3, behavior: 'impatient', seed: 40 },
      { id: 4, behavior: 'family_stroller', seed: 50 },
      { id: 5, behavior: 'calm', seed: 60 },
      { id: 100, behavior: 'kid', parentId: 4, lateralOffset: 0.35, seed: 70 },
    ]);

    const prevS = qSim.agents.map((a) => a.s);
    const prevCycles = qSim.agents.map((a) => a.cyclesCompleted);
    let sawStopped = false;
    let sawStepping = false;
    let sawPhoneBigGap = false;
    let sawPhoneCatchUp = false;
    let sawAnnoyedBehind = false;

    for (let step = 0; step < 900; step++) {
      qSim.step(0.05); // 45 simulated seconds
      for (let ai = 0; ai < qSim.agents.length; ai++) {
        const ag = qSim.agents[ai];
        // Strictly monotonic forward progression (NEVER oscillating backward!)
        if (ag.parentId === undefined && ag.cyclesCompleted === prevCycles[ai]) {
          expect(ag.s, `agent ${ag.id} must never walk backward in queue`).toBeGreaterThanOrEqual(prevS[ai] - 1e-6);
        }
        prevS[ai] = ag.s;
        prevCycles[ai] = ag.cyclesCompleted;

        if (ag.speed === 0) sawStopped = true;
        if (ag.state === 'stepping' && ag.speed > 0.8) sawStepping = true;
        if (ag.state === 'catching_up' && ag.phoneAlertLookUp > 0.4) sawPhoneCatchUp = true;
        if (ag.annoyedAtAhead) sawAnnoyedBehind = true;
      }

      // Check phone-distracted agent #2 opening a genuine >1.8m awkward gap ahead while staring at phone!
      const phoneAg = qSim.agents.find((a) => a.id === 2)!;
      const aheadList = qSim.agents.filter((a) => a.parentId === undefined && a.s > phoneAg.s);
      if (phoneAg.state === 'phone_distracted' && aheadList.length > 0) {
        const nearestAhead = aheadList.reduce((best, cur) => (cur.s < best.s ? cur : best));
        const gap = nearestAhead.s - phoneAg.s - phoneAg.personalSpace;
        if (gap > 1.8) sawPhoneBigGap = true;
      }

      // Tethered kid always stays close alongside parent #4!
      const parentAg = qSim.agents.find((a) => a.id === 4)!;
      const kidAg = qSim.agents.find((a) => a.id === 100)!;
      expect(Math.abs(parentAg.s - kidAg.s)).toBeLessThan(1.5);
    }

    expect(sawStopped).toBe(true);
    expect(sawStepping).toBe(true);
    expect(sawPhoneBigGap).toBe(true);
    expect(sawPhoneCatchUp).toBe(true);
    expect(sawAnnoyedBehind).toBe(true);
    expect(qSim.agents.some((a) => a.cyclesCompleted >= 1)).toBe(true);

    // Verify phone-distracted, annoyed-behind, and 2-bone IK stroller push poses!
    applyPhoneDistractedPose(avatarRoot, 4.2, 0.0, false, false);
    applyPhoneDistractedPose(avatarRoot, 4.8, 0.9, true, true);
    applyAnnoyedBehindPose(avatarRoot, 5.1, false);
    applyStrollerPushPose(avatarRoot, true, 2.5);
    avatarRoot.updateMatrixWorld(true);
    const lHandPos = lHand.getWorldPosition(new THREE.Vector3());
    const rHandPos = rHand.getWorldPosition(new THREE.Vector3());
    expect(lHandPos.y).toBeGreaterThan(0.84);
    expect(lHandPos.y).toBeLessThan(1.12);
    expect(rHandPos.y).toBeGreaterThan(0.84);
    expect(rHandPos.y).toBeLessThan(1.12);
    avatarRoot.traverse((o) => {
      expect(Number.isFinite(o.rotation.x)).toBe(true);
      expect(Number.isFinite(o.rotation.y)).toBe(true);
      expect(Number.isFinite(o.rotation.z)).toBe(true);
    });
  });
});
