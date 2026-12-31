import * as THREE from 'three';
import { applyLuggagePullPose, applyLuggageTransferPose, applyPersonMannerismPose, createHumanRigController, createPersonPersonality, type HumanRigController, type PersonPersonalityProfile } from '../entities/humanRig';
import { BAGS_PER_FLIGHT, BAG_TIMING, evaluateAirportSimulation } from '../world/airportSimulation';
import { AIRFIELD_BOUNDS, AIRFIELD_LAYOUT } from '../world/cityData';
import { createVariedLuggageMesh } from '../world/luggageVariety';
import { LIVERIES, drawAirliner, drawBaggageCart, drawBeltLoader, drawTug } from './aircraft';
import { GATE_LIVERIES } from './airfield';
import { lamps } from './lamps';
import { newKits } from './meshKit';
import { type Uniform, createPerson } from './people';
import { meshesOf, model } from './surfaces';
import { type CarKind, carPaint, createCar } from './vehicles';

const Y = AIRFIELD_BOUNDS.baseY;

interface Walker { root: THREE.Group; avatarRoot: THREE.Object3D; rig: HumanRigController; personality: PersonPersonalityProfile; bag: THREE.Group | null }
interface CurbStop {
  car: THREE.Group; hazardGlow: THREE.Object3D; bayZ: number; phaseOffset: number; isPickup: boolean;
  passenger: THREE.Object3D; passengerAvatar: THREE.Object3D; passengerRig: HumanRigController; passengerBag: THREE.Group;
  friend: THREE.Object3D | null; friendRig: HumanRigController | null;
}
interface Boarder extends Walker { gateIdx: number; gateX: number; gateZ: number; lateralOffsetZ: number; phaseOffset: number; speed: number }
interface CurbWalker extends Walker { x: number; zMin: number; zMax: number; phaseOffset: number; speed: number }
interface Handler { carouselIdx: 0 | 1; workerRoot: THREE.Object3D; workerAvatar: THREE.Object3D; workerRig: HumanRigController; bayZ: number; flightBags: THREE.Group[] }
interface Cargo { gateIdx: number; beltLoaderX: number; beltLoaderZ: number; boomBags: THREE.Group[]; outboundBoomBags: THREE.Group[]; trainRoot: THREE.Group; cartBags: THREE.Group[]; planeX: number; planeZ: number; bayX: number; bayZ: number }

/** Planes coming and going, baggage on its way to the carousels, and cars dropping people off. */
export function createAirfieldLife(): { root: THREE.Group; update(elapsed: number, x: number, z: number): void } {
  const root = new THREE.Group(), activityRoot = new THREE.Group(), _xferFrom = new THREE.Vector3(), _xferTo = new THREE.Vector3();
  const curbDropoffs: CurbStop[] = [], jetbridgeBoarders: Boarder[] = [], curbWalkers: CurbWalker[] = [], baggageHandlers: Handler[] = [], gateCargoUnits: Cargo[] = [];
  root.name = 'airfield life';
  root.add(activityRoot);

  const planes = AIRFIELD_LAYOUT.commercialGates.map((g, i) => {
    const plane = model((k) => drawAirliner(k, GATE_LIVERIES[i], g.scale < 0.9), true), tug = model((k) => drawTug(k), true);
    plane.rotation.y = -Math.PI / 2;
    tug.rotation.y = Math.PI / 2;
    root.add(plane, tug);
    return { g, plane, tug };
  });
  const visitor = model((k) => drawAirliner(k, LIVERIES.coastal), true);
  visitor.traverse((o) => { o.castShadow = false; });
  root.add(visitor);

  // Made a piece at a time while the player approaches, so no frame stalls.
  const build = function* (): Generator<void> {
    let bags = 1;
    const rolling = (name: string) => createVariedLuggageMesh(`${name}:${bags++}`);
    const paints = new Map<number, THREE.Material>();
    const car = (kind: CarKind, color: number) => {
      let paint = paints.get(color);
      if (!paint) paints.set(color, (paint = carPaint(color)));
      const c = createCar(kind, { paint, head: lamps.headOn, tail: lamps.tailOn }).root;
      c.traverse((o) => { o.castShadow = false; });
      activityRoot.add(c);
      return c;
    };
    const person = (variant: number, uniform?: Uniform) => {
      const p = createPerson(variant, uniform), rig = createHumanRigController(p.scene, p.animations), holder = new THREE.Group();
      holder.add(p.scene);
      activityRoot.add(holder);
      return { holder, avatar: p.scene, rig };
    };
    const walker = (variant: number, uniform: Uniform | undefined, seed: number, bagName: string | null): Walker => {
      const p = createPerson(variant, uniform), personality = createPersonPersonality(seed), holder = new THREE.Group(), bag = bagName ? rolling(bagName) : null;
      p.scene.scale.multiplyScalar(personality.heightScale);
      holder.add(p.scene);
      if (bag) holder.add(bag);
      activityRoot.add(holder);
      return { root: holder, avatarRoot: p.scene, rig: createHumanRigController(p.scene, p.animations, personality.walkClip), personality, bag };
    };
    const hiddenBags = (n: number, name: string, parent: THREE.Object3D = activityRoot) => Array.from({ length: n }, (_, i) => { const b = createVariedLuggageMesh(`${name}-${i}`, false); b.visible = false; parent.add(b); return b; });

    const TAXI = 0xffc529;
    const stops: readonly (readonly [CarKind, number, number, number, boolean, number, number?])[] = [
      ['taxi', TAXI, -454, 0.42, true, 0], ['suv', 0x2f7f86, -478, 0.5, true, 1, 5], ['taxi', TAXI, -502, 0.58, false, 3],
      ['ev', 0xf4f0e6, -466, 0.14, true, 2, 4], ['taxi', TAXI, -490, 0.78, false, 4], ['coupe', 0xd8483b, -512, 0.92, false, 5],
    ];
    const blink = newKits();
    for (const x of [-0.78, 0.78]) blink.glow.box(x - 0.14, 0.64, 2.2, x + 0.14, 0.76, 2.28, 0xffa51f);
    for (const [i, [kind, color, bayZ, phaseOffset, isPickup, who, friendly]] of stops.entries()) {
      yield;
      const c = car(kind, color), hazardGlow = new THREE.Group(), p = person(who), friend = friendly === undefined ? null : person(friendly), passengerBag = rolling(`curb-dropoff-${i}`);
      hazardGlow.add(...meshesOf(blink));
      c.add(hazardGlow);
      activityRoot.add(passengerBag);
      if (friend) friend.holder.visible = false;
      curbDropoffs.push({ car: c, hazardGlow, bayZ, phaseOffset, isPickup, passenger: p.holder, passengerAvatar: p.avatar, passengerRig: p.rig, passengerBag, friend: friend?.holder ?? null, friendRig: friend?.rig ?? null });
    }
    for (const [kind, color, z] of [['taxi', TAXI, -515], ['taxi', TAXI, -505], ['suv', 0xe9e2d2, -495], ['ev', 0x3b7fc4, -475], ['taxi', TAXI, -465], ['coupe', 0x7a3f8f, -445]] as const) {
      yield;
      const c = car(kind, color);
      c.position.set(-757.5, 0.04, z);
      c.rotation.y = Math.PI / 2;
    }
    const walks: readonly (readonly [number, number, number, number, number, number, Uniform?])[] = [
      [-781.2, -516, -474, 0.12, 1.35, 2], [-782.4, -498, -454, 0.45, 1.25, 4], [-781.6, -482, -440, 0.78, 1.4, 1],
      [-783.2, -512, -468, 0.3, 1.15, 0, 'ramp'], [-782.8, -490, -446, 0.64, 1.2, 5, 'ramp'], [-780.8, -522, -480, 0.88, 1.3, 3],
    ];
    for (const [i, [x, zMin, zMax, phaseOffset, speed, who, uniform]] of walks.entries()) {
      yield;
      const w = walker(who, uniform, 700 + i * 29, uniform ? null : `curb-walker-${i}`);
      curbWalkers.push({ ...w, x, zMin, zMax, phaseOffset, speed: speed * w.personality.speedMul });
    }
    // Seven people per boarding bridge, in loose groups.
    const phases = [0.04, 0.09, 0.23, 0.38, 0.42, 0.67, 0.84], sides = [-0.42, 0.38, -0.18, 0.44, -0.32, 0.22, -0.1], paces = [0.052, 0.05, 0.039, 0.056, 0.054, 0.044, 0.048];
    for (const [g, gate] of AIRFIELD_LAYOUT.commercialGates.entries()) for (const [i, phase] of phases.entries()) {
      yield;
      const w = walker(g * 13 + i * 7 + 2, undefined, 900 + g * 43 + i * 17, i % 5 === 4 ? null : `jetbridge-${gate.gateLabel}-${i}`);
      jetbridgeBoarders.push({ ...w, gateIdx: g, gateX: gate.jetbridgeX, gateZ: gate.jetbridgeZ, lateralOffsetZ: sides[i], phaseOffset: (phase + g * 0.13) % 1, speed: paces[i] * w.personality.speedMul });
    }
    // The same names as in baggageClaimSystem.ts, so a bag looks the same from plane to carousel.
    for (const [carouselIdx, bayZ, who] of [[0, -506.36, 2], [1, -526.36, 3]] as const) {
      yield;
      const p = person(who, 'ramp');
      baggageHandlers.push({ carouselIdx, workerRoot: p.holder, workerAvatar: p.avatar, workerRig: p.rig, bayZ, flightBags: hiddenBags(BAGS_PER_FLIGHT, `flight-carousel-c${carouselIdx + 1}-bag`) });
    }
    const routes = [[-841.8, -523.51, 'flight-carousel-c2'], [-841.8, -503.51, 'flight-carousel-c1'], [-846, -449.5, 'flight-gate-b1']] as const;
    for (const [gateIdx, gate] of AIRFIELD_LAYOUT.commercialGates.entries()) {
      yield;
      const [bayX, bayZ, name] = routes[gateIdx], x = gate.airlinerX - 11.2 * gate.scale, z = gate.airlinerZ + 2.35 * gate.scale + 3.65, loader = model(drawBeltLoader, true), trainRoot = new THREE.Group(), tug = model((k) => drawTug(k, 0x2f8f8c, false), true), cart = model(drawBaggageCart), back = 4.85;
      loader.position.set(x, Y + 0.02, z);
      tug.scale.setScalar(0.74);
      cart.position.z = back;
      trainRoot.add(tug, cart);
      activityRoot.add(loader, trainRoot);
      const cartBags = hiddenBags(BAGS_PER_FLIGHT, `${name}-bag`, trainRoot);
      cartBags.forEach((b, i) => { b.position.set(-0.34 + (i % 2) * 0.68, 0.5, back - 0.96 + Math.floor(i / 2) * 0.64); b.rotation.y = ((i % 3) - 1) * 0.14; });
      gateCargoUnits.push({ gateIdx, beltLoaderX: x, beltLoaderZ: z, boomBags: hiddenBags(BAGS_PER_FLIGHT, `${name}-bag`), outboundBoomBags: hiddenBags(3, `outbound-${gate.gateLabel}`), trainRoot, cartBags, planeX: x + 6.4, planeZ: z + 4.35, bayX, bayZ });
    }
  };

  const act = (elapsed: number, dt: number) => {
    const safeDt = Math.min(0.05, Math.max(0.004, dt));
    const sim = evaluateAirportSimulation(elapsed);
    const curbPeriods = [39.0, 47.0, 43.0, 53.0, 41.0, 57.0];
    for (let i = 0; i < curbDropoffs.length; i++) {
      const u = curbDropoffs[i];
      const cycleSec = curbPeriods[i % curbPeriods.length];
      const t = ((elapsed / cycleSec) + u.phaseOffset) % 1.0;
      const startZ = -325.0;
      const endZ = -562.0;
      let cx = -775.4;
      let cz = startZ;
      let yaw = 0;
      let stopped = false;
      if (t < 0.34) {
        const p = t / 0.34;
        const ease = 1 - Math.pow(1 - p, 2.1);
        cz = startZ + (u.bayZ - startZ) * ease;
        const mergeT = Math.max(0, Math.min(1, (p - 0.55) / 0.45));
        const smoothMerge = mergeT * mergeT * (3 - 2 * mergeT);
        cx = -775.4 + (-777.9 - -775.4) * smoothMerge;
        yaw = mergeT > 0.02 && mergeT < 0.98 ? 0.14 * Math.sin(mergeT * Math.PI) : 0;
      } else if (t < 0.68) {
        cx = -777.9;
        cz = u.bayZ;
        yaw = 0;
        stopped = true;
      } else {
        const p = (t - 0.68) / 0.32;
        const ease = p * p;
        cz = u.bayZ + (endZ - u.bayZ) * ease;
        const unmergeT = Math.max(0, Math.min(1, p / 0.35));
        const smoothUnmerge = unmergeT * unmergeT * (3 - 2 * unmergeT);
        cx = -777.9 + (-775.4 - -777.9) * smoothUnmerge;
        yaw = unmergeT > 0.02 && unmergeT < 0.98 ? -0.14 * Math.sin(unmergeT * Math.PI) : 0;
      }
      u.car.position.set(cx, 0.04, cz);
      u.car.rotation.y = yaw;
      u.hazardGlow.visible = stopped && Math.floor(elapsed * 2.6 + i) % 2 === 0;
      {
        const faceDir = (dx: number, dz: number) => Math.atan2(-dx, -dz);
        if (stopped) {
          const stopP = (t - 0.34) / 0.34;
          const terminalX = -785.6;
          const curbX = -779.6;
          const trunkX = -778.1;
          const trunkZ = u.bayZ + 2.55;
          const doorX = -779.15;
          const doorZ = u.bayZ + 0.25;
          if (u.isPickup) {
            if (u.friend && u.friendRig) {
              u.friend.visible = stopP > 0.05 && stopP < 0.88;
              if (u.friend.visible) {
                const friendZ = stopP < 0.68 ? u.bayZ + 1.45 : u.bayZ + 1.45 - ((stopP - 0.68) / 0.20) * 1.45;
                u.friend.position.set(-779.25, Y, friendZ);
                u.friend.rotation.y = stopP < 0.68 ? Math.PI * 0.5 : 0;
                u.friendRig.update(safeDt, stopP < 0.68 ? 0 : 1.8, false, true, elapsed + i * 2.1);
              }
            }
            if (stopP < 0.48) {
              const p = stopP / 0.48;
              const px = terminalX + (curbX - terminalX) * p;
              const startZ = u.bayZ + (-480.0 - u.bayZ) * 0.25;
              const pz = startZ + (trunkZ - startZ) * p;
              u.passenger.visible = true;
              u.passenger.position.set(px, Y, pz);
              u.passenger.rotation.y = faceDir(curbX - terminalX, trunkZ - startZ);
              u.passengerRig.update(safeDt, 2.2, false, true, elapsed + i);
              u.passengerBag.visible = true;
              applyLuggagePullPose(u.passengerAvatar, u.passengerBag, true, elapsed + i, true);
            } else if (stopP < 0.68) {
              const lp = (stopP - 0.48) / 0.20;
              u.passenger.visible = true;
              u.passenger.position.set(curbX + 0.55, Y, trunkZ);
              u.passenger.rotation.y = 0;
              u.passengerRig.update(safeDt, 0, false, true, elapsed + i);
              _xferFrom.set(curbX + 0.50, Y, trunkZ - 0.34);
              _xferTo.set(trunkX, Y + 0.78, trunkZ - 0.80);
              applyLuggageTransferPose(u.passengerAvatar, u.passengerBag, {
                progress: lp,
                fromPos: _xferFrom,
                toPos: _xferTo,
                fromPitch: 0,
                toPitch: Math.PI * 0.45,
                fromYaw: 0,
                toYaw: 0,
                carryHeight: 0.94,
                carryForward: 0.36,
                liftClearance: 0.12,
                hideAfterRelease: true,
              });
            } else if (stopP < 0.88) {
              const gp = (stopP - 0.68) / 0.20;
              const px = curbX + 0.35 + (doorX - (curbX + 0.35)) * gp;
              const pz = trunkZ + (doorZ - trunkZ) * gp;
              u.passenger.visible = gp < 0.88;
              u.passenger.position.set(px, Y, pz);
              u.passenger.rotation.y = gp < 0.72 ? 0 : -Math.PI * 0.5;
              u.passengerRig.update(safeDt, 2.0, false, true, elapsed + i);
              u.passengerBag.visible = false;
            } else {
              u.passenger.visible = false;
              u.passengerBag.visible = false;
            }
          } else {
            if (stopP < 0.06 || stopP > 0.96) {
              u.passenger.visible = false;
              u.passengerBag.visible = false;
            } else if (stopP < 0.24) {
              const p = (stopP - 0.06) / 0.18;
              const px = doorX + (curbX + 0.4 - doorX) * p;
              const pz = doorZ + (trunkZ - doorZ) * p;
              u.passenger.visible = true;
              u.passenger.position.set(px, Y, pz);
              u.passenger.rotation.y = Math.PI;
              u.passengerRig.update(safeDt, 2.0, false, true, elapsed + i);
              u.passengerBag.visible = false;
            } else if (stopP < 0.44) {
              const up = (stopP - 0.24) / 0.20;
              u.passenger.visible = true;
              u.passenger.position.set(curbX + 0.45, Y, trunkZ);
              u.passenger.rotation.y = 0;
              u.passengerRig.update(safeDt, 0, false, true, elapsed + i);
              _xferFrom.set(trunkX, Y + 0.78, trunkZ - 0.80);
              _xferTo.set(curbX + 0.42, Y, trunkZ - 0.34);
              applyLuggageTransferPose(u.passengerAvatar, u.passengerBag, {
                progress: up,
                fromPos: _xferFrom,
                toPos: _xferTo,
                fromPitch: Math.PI * 0.45,
                toPitch: 0,
                fromYaw: 0,
                toYaw: 0,
                carryHeight: 0.92,
                carryForward: 0.36,
                liftClearance: 0.10,
                hideBeforeGrip: true,
              });
            } else {
              const wp = (stopP - 0.44) / 0.52;
              const px = curbX + (terminalX - curbX) * wp;
              const endZ = u.bayZ + (-480.0 - u.bayZ) * 0.25;
              const pz = trunkZ + (endZ - trunkZ) * wp;
              u.passenger.visible = true;
              u.passenger.position.set(px, Y, pz);
              u.passenger.rotation.y = faceDir(terminalX - curbX, endZ - trunkZ);
              u.passengerRig.update(safeDt, 2.2, false, true, elapsed + i);
              u.passengerBag.visible = true;
              applyLuggagePullPose(u.passengerAvatar, u.passengerBag, true, elapsed + i, true);
            }
          }
        } else {
          u.passenger.visible = false;
          u.passengerBag.visible = false;
          if (u.friend) u.friend.visible = false;
        }
      }
    }
    for (let i = 0; i < curbWalkers.length; i++) {
      const w = curbWalkers[i];
      const span = Math.max(1, w.zMax - w.zMin);
      const raw = ((elapsed * w.speed) / (span * 2) + w.phaseOffset) % 1.0;
      const goingNorth = raw < 0.5;
      const p = goingNorth ? raw * 2 : (1 - raw) * 2;
      const wz = w.zMax - p * span;
      w.root.position.set(w.x, Y, wz);
      w.root.rotation.y = goingNorth ? 0 : Math.PI;
      w.rig.update(safeDt, 2.1 * w.personality.speedMul, false, true, elapsed + i * 1.1);
      applyPersonMannerismPose(w.avatarRoot, w.personality, true, elapsed + i * 1.1, Boolean(w.bag));
      if (w.bag) {
        applyLuggagePullPose(w.avatarRoot, w.bag, true, elapsed + i * 1.1, false);
      }
    }
    for (let i = 0; i < jetbridgeBoarders.length; i++) {
      const b = jetbridgeBoarders[i];
      const gateSim = sim.gates[b.gateIdx];
      if (!gateSim || gateSim.jetbridgeFlow === 'NONE') {
        b.root.visible = false;
        continue;
      }
      b.root.visible = true;
      const p = (elapsed * b.speed + b.phaseOffset) % 1.0;
      const swayZ = b.lateralOffsetZ + Math.sin(p * Math.PI * 3 + i) * 0.14;
      if (gateSim.jetbridgeFlow === 'DEPLANING') {
        const bx = b.gateX - 19.8 + p * 17.2;
        b.root.position.set(bx, Y + 5.34, b.gateZ + swayZ);
        b.root.rotation.y = -Math.PI * 0.5;
      } else {
        const bx = b.gateX - 2.6 - p * 17.2;
        b.root.position.set(bx, Y + 5.34, b.gateZ + swayZ);
        b.root.rotation.y = Math.PI * 0.5;
      }
      b.rig.update(safeDt, 1.95 * b.personality.speedMul, false, true, elapsed + i * 0.8);
      applyPersonMannerismPose(b.avatarRoot, b.personality, true, elapsed + i * 0.8, Boolean(b.bag));
      if (b.bag) {
        applyLuggagePullPose(b.avatarRoot, b.bag, true, elapsed + i * 0.8, false);
      }
    }
    const beltStartX = -836.6;
    const backBeltLen = 6.6;
    for (let i = 0; i < baggageHandlers.length; i++) {
      const h = baggageHandlers[i];
      const gateSim = sim.carousels[h.carouselIdx];
      const wx = beltStartX;
      for (let bi = 0; bi < h.flightBags.length; bi++) {
        const fb = h.flightBags[bi];
        const bs = gateSim.bags[bi];
        if (!bs) {
          fb.visible = false;
          continue;
        }
        if (bs.stage === 'BACK_BELT') {
          fb.visible = true;
          fb.position.set(beltStartX + bs.stageProgress * backBeltLen, Y + 0.64, h.bayZ + 0.12);
          fb.rotation.set(Math.PI * 0.5, (((bi * 37) % 11) - 5) * 0.05, 0, 'YXZ');
        } else if (bs.stage !== 'HANDLER_LIFTING') {
          fb.visible = false;
        }
      }
      if (gateSim.handlerActiveBagIdx >= 0) {
        const p = gateSim.handlerLiftProgress;
        const activeBag = h.flightBags[gateSim.handlerActiveBagIdx] ?? null;
        const turnU = Math.max(0, Math.min(1, (p - 0.34) / 0.30));
        const turnEase = turnU * turnU * (3 - 2 * turnU);
        const isStepping = p > 0.34 && p < 0.64;
        const wz = h.bayZ + 1.50 - turnEase * 0.66;
        const wyaw = Math.PI * (1 - turnEase);
        h.workerRoot.position.set(wx, Y, wz);
        h.workerRoot.rotation.y = wyaw;
        h.workerRig.update(safeDt, isStepping ? 1.35 : 0, false, true, elapsed + i);
        _xferFrom.set(wx, Y + 0.54, h.bayZ + 2.18);
        _xferTo.set(wx, Y + 0.64, h.bayZ + 0.12);
        const bagYaw = (((gateSim.handlerActiveBagIdx * 37) % 11) - 5) * 0.05;
        applyLuggageTransferPose(h.workerAvatar, activeBag, {
          progress: p,
          fromPos: _xferFrom,
          toPos: _xferTo,
          fromPitch: 0,
          toPitch: Math.PI * 0.5,
          fromYaw: Math.PI,
          toYaw: bagYaw,
          carryHeight: 0.82,
          carryForward: 0.36,
          liftClearance: 0.10,
        });
      } else if (gateSim.tugState === 'UNLOADING_AT_BAY') {
        const sinceFirst = gateSim.tInCycle - BAG_TIMING.LIFT_START_OFFSET;
        const gapDur = Math.max(0.2, BAG_TIMING.LIFT_INTERVAL - BAG_TIMING.HANDLER_LIFT_DUR);
        const modT = sinceFirst >= 0 ? sinceFirst % BAG_TIMING.LIFT_INTERVAL : -1;
        const returnU =
          modT >= BAG_TIMING.HANDLER_LIFT_DUR
            ? Math.max(0, Math.min(1, (modT - BAG_TIMING.HANDLER_LIFT_DUR) / gapDur))
            : 1;
        const rEase = returnU * returnU * (3 - 2 * returnU);
        h.workerRoot.position.set(wx, Y, h.bayZ + 0.84 + rEase * 0.66);
        h.workerRoot.rotation.y = Math.PI * rEase;
        h.workerRig.update(safeDt, returnU < 0.96 ? 1.35 : 0, false, true, elapsed + i);
      } else {
        h.workerRoot.position.set(-834.8, Y, h.bayZ + 1.02);
        h.workerRoot.rotation.y = Math.PI * 0.48 + Math.sin(elapsed * 0.65 + i) * 0.14;
        h.workerRig.update(safeDt, 0, false, true, elapsed + i);
      }
    }
    const boomPitchRad = Math.atan2(2.68 - 0.82, 3.55 - (-3.30));
    for (let i = 0; i < gateCargoUnits.length; i++) {
      const cu = gateCargoUnits[i];
      const gateSim = sim.gates[cu.gateIdx];
      if (!gateSim) continue;
      for (let bi = 0; bi < cu.boomBags.length; bi++) {
        const bb = cu.boomBags[bi];
        const bs = gateSim.bags[bi];
        if (gateSim.beltLoaderMode === 'UNLOADING' && bs && bs.stage === 'ON_BELT_LOADER') {
          const p = bs.stageProgress;
          const localZ = -3.45 + p * 6.65;
          const localY = 2.74 - p * (2.68 - 0.82);
          bb.visible = true;
          bb.position.set(cu.beltLoaderX - 0.34, Y + localY, cu.beltLoaderZ + localZ);
          bb.rotation.set(Math.PI * 0.5 + boomPitchRad, 0, 0, 'YXZ');
        } else {
          bb.visible = false;
        }
      }
      for (let oi = 0; oi < cu.outboundBoomBags.length; oi++) {
        const ob = cu.outboundBoomBags[oi];
        if (gateSim.beltLoaderMode === 'LOADING') {
          const p = ((elapsed * 0.28) + oi / cu.outboundBoomBags.length) % 1.0;
          const localZ = 3.20 - p * 6.65;
          const localY = 0.88 + p * (2.68 - 0.82);
          ob.visible = true;
          ob.position.set(cu.beltLoaderX - 0.34, Y + localY, cu.beltLoaderZ + localZ);
          ob.rotation.set(Math.PI * 0.5 + boomPitchRad, 0, 0, 'YXZ');
        } else {
          ob.visible = false;
        }
      }
      {
        const p = gateSim.tugRouteProgress;
        const apronX = -858.0;
        let tx: number;
        let tz: number;
        let tyaw: number;
        if (p >= 0.68) {
          const u = (p - 0.68) / 0.32;
          const ease = u * u * (3 - 2 * u);
          tx = apronX + (cu.bayX - apronX) * ease;
          tz = cu.bayZ;
          tyaw = Math.PI * 0.5;
        } else if (p >= 0.52) {
          const u = (p - 0.52) / 0.16;
          const ease = u * u * (3 - 2 * u);
          const toBayYaw = Math.atan2(-(apronX - cu.planeX), -(cu.bayZ - cu.planeZ));
          const toPlaneYaw = Math.atan2(-(cu.planeX - apronX), -(cu.planeZ - cu.bayZ));
          const legYaw =
            gateSim.tugState === 'RETURNING_EMPTY' || gateSim.tugState === 'HAULING_OUTBOUND'
              ? toPlaneYaw
              : toBayYaw;
          let dYaw = Math.PI * 0.5 - legYaw;
          while (dYaw > Math.PI) dYaw -= Math.PI * 2;
          while (dYaw < -Math.PI) dYaw += Math.PI * 2;
          tx = apronX;
          tz = cu.bayZ;
          tyaw = legYaw + dYaw * ease;
        } else {
          const u = p / 0.52;
          const ease = u * u * (3 - 2 * u);
          tx = cu.planeX + (apronX - cu.planeX) * ease;
          tz = cu.planeZ + (cu.bayZ - cu.planeZ) * ease;
          if (p <= 0.01) {
            tyaw = -Math.PI * 0.5;
          } else if (gateSim.tugState === 'RETURNING_EMPTY' || gateSim.tugState === 'HAULING_OUTBOUND') {
            tyaw = Math.atan2(-(cu.planeX - apronX), -(cu.planeZ - cu.bayZ));
          } else {
            tyaw = Math.atan2(-(apronX - cu.planeX), -(cu.bayZ - cu.planeZ));
          }
        }
        cu.trainRoot.position.set(tx, Y + 0.03, tz);
        cu.trainRoot.rotation.y = tyaw;
        for (let bi = 0; bi < cu.cartBags.length; bi++) {
          const cb = cu.cartBags[bi];
          if (gateSim.phase === 'DEPARTURE_BOARDING') {
            cb.visible = bi < gateSim.bagsOnCart;
          } else {
            const bs = gateSim.bags[bi];
            cb.visible = Boolean(bs && bs.stage === 'ON_CART');
          }
        }
      }
    }
  };

  const run = AIRFIELD_LAYOUT.runway, hall = AIRFIELD_LAYOUT.terminal;
  let last = -1, built = false, building: Generator<void> | null = null;
  return {
    root,
    update(elapsed, x, z) {
      const near = Math.hypot(-946 - x, -390 - z);
      root.visible = near < 1050;
      if (!root.visible) return;
      const dt = last < 0 ? 0.016 : Math.max(0.004, Math.min(0.05, elapsed - last)), sim = evaluateAirportSimulation(elapsed);
      last = elapsed;
      planes.forEach(({ g, plane, tug }, i) => {
        const s = sim.gates[i];
        plane.visible = s.aircraftMotion !== 'AWAY';
        plane.position.set(g.airlinerX - s.aircraftOffsetM, Y + 0.03, g.airlinerZ);
        tug.position.set(g.tugX - (s.aircraftMotion === 'PUSHING_BACK' ? s.aircraftOffsetM : 0), Y + 0.03, g.tugZ);
      });
      // People, cars and bags only matter near the terminal.
      const away = Math.hypot((hall.minX + hall.maxX) / 2 - x, (hall.minZ + hall.maxZ) / 2 - z);
      if (!built && away < 420) built = !!(building ??= build()).next().done;
      activityRoot.visible = built && away < 275;
      if (activityRoot.visible) act(elapsed, dt);
      // Another plane circles over the sea and swoops low along the runway.
      const a = ((elapsed % 64) / 64) * Math.PI * 2, rx = 260, rz = 560, low = Math.max(0, Math.cos(a));
      visitor.position.set(run.centerX - rx + Math.cos(a) * rx, 135 - Math.pow(low, 2.2) * 106, (run.startZ + run.endZ) / 2 - Math.sin(a) * rz);
      visitor.rotation.set(-Math.sin(a) * low * 0.1, Math.atan2(Math.sin(a) * rx, Math.cos(a) * rz), -0.3 * Math.pow(Math.abs(Math.sin(a)), 1.6), 'YXZ');
    },
  };
}
