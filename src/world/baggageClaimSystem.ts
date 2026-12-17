import * as THREE from 'three';
import type { ClonedPerson, InteriorPropKind, NpcUniformKind } from './assets';
import {
  applyLuggagePullPose,
  applyLuggageTransferPose,
  applyPersonMannerismPose,
  createHumanRigController,
  createPersonPersonality,
  type HumanRigController,
  type PersonPersonalityProfile,
} from '../entities/humanRig';
import {
  BAGS_PER_FLIGHT,
  evaluateAirportSimulation,
  type GateRuntimeState,
} from './airportSimulation';
import { createVariedLuggageMesh } from './luggageVariety';

interface CarouselSpec {
  id: string;
  carouselIdx: 0 | 1;
  cx: number;
  cz: number;
  enterX: number;
  enterZ: number;
  exitX: number;
  exitZ: number;
}

const CAROUSEL_SPECS: readonly CarouselSpec[] = [
  {
    id: 'c1',
    carouselIdx: 0,
    cx: 25.0,
    cz: -17.5,
    enterX: 10.5,
    enterZ: -16.8,
    exitX: 20.5,
    exitZ: -3.0,
  },
  {
    id: 'c2',
    carouselIdx: 1,
    cx: 45.0,
    cz: -17.5,
    enterX: 35.0,
    enterZ: -18.2,
    exitX: 44.0,
    exitZ: -3.0,
  },
];

// Exact racetrack dimensions matching `airport_baggage_carousel.glb` (rotated +PI/2 so Blender +X -> -Z west!)
const STRAIGHT_HALF = 3.2;
const TRACK_RADIUS = 1.36;
const STRAIGHT_LEN = STRAIGHT_HALF * 2; // 6.4m
const TURN_LEN = Math.PI * TRACK_RADIUS; // 4.2726m
const OVAL_PERIMETER = STRAIGHT_LEN * 2 + TURN_LEN * 2; // 21.345m
const BELT_Y = 0.57;

// Floor-level feeder spans from Wall Vinyl Curtains (local z = cz - 10.05) -> Oval entry (local z = cz - 3.20)
const FEEDER_ENTRY_OFFSET = 10.05;
const FEEDER_MERGE_OFFSET = STRAIGHT_HALF; // 3.20
const FEEDER_TRAVEL_LEN = FEEDER_ENTRY_OFFSET - FEEDER_MERGE_OFFSET; // 6.85m
// Feeder belt cleats stay strictly inside the straight feeder mouth (cz - 9.95 .. cz - 5.10) — zero overlap with oval curve!
const FEEDER_CLEAT_START = 9.95;
const FEEDER_CLEAT_END = 5.10;
const FEEDER_CLEAT_SPAN = FEEDER_CLEAT_START - FEEDER_CLEAT_END;

/** Evaluates position (x, z) and forward tangent angle along the oval baggage belt from arc-length `s`. */
function sampleOvalBelt(
  cx: number,
  cz: number,
  sRaw: number,
): { x: number; z: number; yaw: number } {
  const s = ((sRaw % OVAL_PERIMETER) + OVAL_PERIMETER) % OVAL_PERIMETER;
  if (s < STRAIGHT_LEN) {
    // 1. East-side southbound straight (+Z, from west merge z = cz - 3.2 to east end z = cz + 3.2)
    return { x: cx + TRACK_RADIUS, z: cz - STRAIGHT_HALF + s, yaw: 0 };
  }
  const s1 = s - STRAIGHT_LEN;
  if (s1 < TURN_LEN) {
    // 2. East semicircular turn (around (cx, cz + 3.2): +X -> +Z -> -X)
    const ang = (s1 / TURN_LEN) * Math.PI;
    return {
      x: cx + Math.cos(ang) * TRACK_RADIUS,
      z: cz + STRAIGHT_HALF + Math.sin(ang) * TRACK_RADIUS,
      yaw: -ang,
    };
  }
  const s2 = s1 - TURN_LEN;
  if (s2 < STRAIGHT_LEN) {
    // 3. West-side northbound straight (-Z, from east end z = cz + 3.2 back to west end z = cz - 3.2)
    return { x: cx - TRACK_RADIUS, z: cz + STRAIGHT_HALF - s2, yaw: Math.PI };
  }
  const s3 = s2 - STRAIGHT_LEN;
  // 4. West semicircular turn (around (cx, cz - 3.2): -X -> -Z -> +X)
  const ang = (s3 / TURN_LEN) * Math.PI;
  return {
    x: cx - Math.cos(ang) * TRACK_RADIUS,
    z: cz - STRAIGHT_HALF - Math.sin(ang) * TRACK_RADIUS,
    yaw: Math.PI - ang,
  };
}

interface DynamicCarouselDisplay {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
  lastKey: string;
}

function createCarouselDisplay(): DynamicCarouselDisplay {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return { canvas, ctx, texture, lastKey: '' };
}

function renderCarouselDisplay(disp: DynamicCarouselDisplay, gate: GateRuntimeState): void {
  const key = `${gate.displayHeader}|${gate.displayStatus}|${gate.displayAccent}`;
  if (key === disp.lastKey) return;
  disp.lastKey = key;

  const { ctx, canvas } = disp;
  const w = canvas.width;
  const h = canvas.height;

  const bgByAccent: Record<GateRuntimeState['displayAccent'], string> = {
    standby: '#0c1522',
    approaching: '#102138',
    delivering: '#0c2740',
    winding_down: '#182436',
  };
  const pillByAccent: Record<GateRuntimeState['displayAccent'], string> = {
    standby: '#4a607a',
    approaching: '#f2b824',
    delivering: '#24d97c',
    winding_down: '#f2a830',
  };

  ctx.fillStyle = bgByAccent[gate.displayAccent];
  ctx.fillRect(0, 0, w, h);

  // Top color accent bar
  ctx.fillStyle = pillByAccent[gate.displayAccent];
  ctx.fillRect(0, 0, w, 10);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 3;
  ctx.strokeRect(3, 3, w - 6, h - 6);

  // Header line (e.g. "CAROUSEL 1 · SC-101" or "CAROUSEL 2 · STANDBY")
  ctx.fillStyle = gate.displayAccent === 'standby' ? '#a6b8cc' : '#ffffff';
  ctx.font = '900 34px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(gate.displayHeader, w * 0.5, 48, w - 28);

  // Status sub-line
  ctx.fillStyle = pillByAccent[gate.displayAccent];
  ctx.font = '800 24px system-ui, -apple-system, sans-serif';
  const dot = gate.displayAccent === 'delivering' ? '● ' : '';
  ctx.fillText(`${dot}${gate.displayStatus}`, w * 0.5, 96, w - 28);

  disp.texture.needsUpdate = true;
}

interface LiveBeltCleat {
  index: number;
  carouselIdx: 0 | 1;
  offsetS: number;
  isFeeder?: boolean;
}

interface TrackedFlightBagSlot {
  carouselIdx: 0 | 1;
  bagIdx: number;
  mesh: THREE.Group;
  yawJitter: number;
  layFlat: boolean;
}

interface TrackedTravelerSlot {
  carouselIdx: 0 | 1;
  bagIdx: number;
  root: THREE.Group;
  avatarRoot: THREE.Object3D;
  rig: HumanRigController;
  personality: PersonPersonalityProfile;
  /** Optional traveling kid standing right beside this parent at Baggage Claim! */
  kidRoot?: THREE.Group;
  kidAvatar?: THREE.Object3D;
  kidRig?: HumanRigController;
  kidPersonality?: PersonPersonalityProfile;
  /** Offset along rail so waiting passengers spread naturally without stacking on each other! */
  waitSideSign: 1 | -1;
  waitOffsetZ: number;
  /** Time into ARRIVAL_DEPLANING when this passenger arrives at Baggage Claim from Customs. */
  arriveAtSec: number;
}

export interface BaggageClaimSystem {
  group: THREE.Group;
  attachProps: (propsMap: Map<InteriorPropKind, THREE.Group>) => void;
  attachNpcs: (
    clonePedestrian: (variantIndex: number, uniform?: NpcUniformKind) => ClonedPerson | null,
  ) => void;
  update: (elapsed: number, dt: number, visible: boolean) => void;
  getDynamicSolidCircles: () => readonly { x: number; z: number; radius: number }[];
}

/**
 * Event-driven real-life Baggage Claim Carousel controller driven directly by `airportSimulation.ts`:
 *  - Active vs. Standby/Quiet phases per carousel (stopped belts, unlit beacons, STANDBY displays,
 *    and empty belts between arriving flights!)
 *  - Dynamic overhead Flight Status Monitors updating in real time (`STANDBY` -> `UNLOADING AIRCRAFT`
 *    -> `BAGS EN ROUTE` -> `● BAGS DELIVERING` -> `LAST BAGS` -> `STANDBY`)
 *  - Exact 1:1 bag continuity with the Airside Baggage Handling Room & 787 cargo unload:
 *    only the 8 real suitcases unloaded from that flight's aircraft & lifted by the Bay worker
 *    emerge through the vinyl curtains, glide seamlessly across the flush feeder onto the oval
 *    carousel, and get lifted & wheeled forward out the Arrivals doors by waiting travelers!
 */
export function createBaggageClaimSystem(): BaggageClaimSystem {
  const group = new THREE.Group();
  const bagSlots: TrackedFlightBagSlot[] = [];
  const travelerSlots: TrackedTravelerSlot[] = [];
  const cleats: LiveBeltCleat[] = [];
  const beacons: THREE.MeshBasicMaterial[] = [];
  const displays: DynamicCarouselDisplay[] = [];
  const solidCircles: { x: number; z: number; radius: number }[] = [];

  const cleatGeo = new THREE.BoxGeometry(0.84, 0.020, 0.055);
  const cleatMat = new THREE.MeshStandardMaterial({
    color: 0x3b424d,
    roughness: 0.45,
    metalness: 0.65,
  });
  const beaconGeo = new THREE.SphereGeometry(0.085, 10, 8);
  const screenGeo = new THREE.PlaneGeometry(2.52, 0.48);

  const cleatCount = 26;
  const feedCleatCount = 7;
  const totalCleats = CAROUSEL_SPECS.length * (cleatCount + feedCleatCount);
  const cleatInst = new THREE.InstancedMesh(cleatGeo, cleatMat, totalCleats);
  cleatInst.frustumCulled = false;
  group.add(cleatInst);
  const cleatDummy = new THREE.Object3D();
  const lastBeltDist = [-1, -1];
  let cleatIdx = 0;

  for (let ci = 0; ci < CAROUSEL_SPECS.length; ci++) {
    const spec = CAROUSEL_SPECS[ci];
    for (let k = 0; k < cleatCount; k++) {
      cleats.push({
        index: cleatIdx++,
        carouselIdx: spec.carouselIdx,
        offsetS: (k / cleatCount) * OVAL_PERIMETER,
      });
    }
    // Moving cleats strictly along the straight feeder section (zero overlap with west semicircle!)
    for (let k = 0; k < feedCleatCount; k++) {
      cleats.push({
        index: cleatIdx++,
        carouselIdx: spec.carouselIdx,
        offsetS: (k / feedCleatCount) * FEEDER_CLEAT_SPAN,
        isFeeder: true,
      });
    }

    // Dynamic Warning Beacon (dark smoked-amber when OFF/STANDBY, flashing bright amber when ACTIVE!)
    const bMat = new THREE.MeshBasicMaterial({ color: 0x3b2806 });
    const bMesh = new THREE.Mesh(beaconGeo, bMat);
    bMesh.position.set(spec.cx, 3.34, spec.cz - 1.15);
    group.add(bMesh);
    beacons.push(bMat);

    // Live Dual-Sided Overhead Flight Status Display mounted flush onto `DispScreenF` / `DispScreenB`!
    const disp = createCarouselDisplay();
    displays.push(disp);
    const dispMat = new THREE.MeshBasicMaterial({ map: disp.texture });
    const screenE = new THREE.Mesh(screenGeo, dispMat);
    screenE.position.set(spec.cx + 0.104, 2.86, spec.cz);
    screenE.rotation.y = Math.PI * 0.5;
    const screenW = new THREE.Mesh(screenGeo, dispMat);
    screenW.position.set(spec.cx - 0.104, 2.86, spec.cz);
    screenW.rotation.y = -Math.PI * 0.5;
    group.add(screenE, screenW);
  }

  const attachProps = (propsMap: Map<InteriorPropKind, THREE.Group>) => {
    for (const spec of CAROUSEL_SPECS) {
      for (let bi = 0; bi < BAGS_PER_FLIGHT; bi++) {
        const bag = createVariedLuggageMesh(propsMap, `flight-carousel-${spec.id}-bag-${bi}`, false);
        if (!bag) continue;
        bag.visible = false;
        group.add(bag);
        bagSlots.push({
          carouselIdx: spec.carouselIdx,
          bagIdx: bi,
          mesh: bag,
          yawJitter: (((bi * 37 + spec.carouselIdx * 19) % 11) - 5) * 0.05,
          layFlat: bi % 4 !== 0,
        });
      }
    }
    update(0, 0.016, true);
  };

  const attachNpcs = (
    clonePedestrian: (variantIndex: number, uniform?: NpcUniformKind) => ClonedPerson | null,
  ) => {
    for (const spec of CAROUSEL_SPECS) {
      for (let bi = 0; bi < BAGS_PER_FLIGHT; bi++) {
        const variant = bi * 7 + spec.carouselIdx * 13 + 2;
        const cloned = clonePedestrian(variant);
        if (!cloned) continue;
        cloned.scene.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.castShadow = false;
            obj.receiveShadow = false;
          }
        });
        const personality = createPersonPersonality(spec.carouselIdx * 37 + bi * 13 + 5);
        const pRoot = new THREE.Group();
        cloned.scene.scale.setScalar(personality.heightScale);
        pRoot.add(cloned.scene);
        pRoot.visible = false;
        const rig = createHumanRigController(cloned.scene, cloned.animations, personality.walkClip);
        rig.update(0.016, 0, false, true, (spec.carouselIdx * 8 + bi) * 0.7);
        group.add(pRoot);

        // Spawn 4 traveling kids beside arriving parents (bi=1 & bi=4 on both Carousels 1 & 2)!
        let kidRoot: THREE.Group | undefined;
        let kidAvatar: THREE.Object3D | undefined;
        let kidRig: HumanRigController | undefined;
        let kidPersonality: PersonPersonalityProfile | undefined;
        if (bi === 1 || bi === 4) {
          const kIdx = spec.carouselIdx * 2 + (bi === 1 ? 0 : 1);
          const clonedKid = clonePedestrian(kIdx * 5 + 3, 'kid');
          if (clonedKid) {
            clonedKid.scene.traverse((obj) => {
              if (obj instanceof THREE.Mesh) {
                obj.castShadow = false;
                obj.receiveShadow = false;
              }
            });
            kidPersonality = { ...createPersonPersonality(710 + kIdx * 23), kind: 'curious_tourist', heightScale: 1.0 };
            kidRoot = new THREE.Group();
            kidRoot.add(clonedKid.scene);
            kidRoot.visible = false;
            kidAvatar = clonedKid.scene;
            kidRig = createHumanRigController(clonedKid.scene, clonedKid.animations, kidPersonality.walkClip);
            kidRig.update(0.016, 0, false, true, kIdx * 0.9);
            group.add(kidRoot);
          }
        }

        // Even bags claim on East flank (+1), odd bags claim on West flank (-1) — matching BAG_PICKUP_ARCS!
        const waitSideSign: 1 | -1 = bi % 2 === 0 ? 1 : -1;
        travelerSlots.push({
          carouselIdx: spec.carouselIdx,
          bagIdx: bi,
          root: pRoot,
          avatarRoot: cloned.scene,
          rig,
          personality,
          kidRoot,
          kidAvatar,
          kidRig,
          kidPersonality,
          waitSideSign,
          waitOffsetZ: (Math.floor(bi / 2) - 1.5) * 1.15,
          arriveAtSec: 40.0 + bi * 3.8, // Staggered passenger arrivals from Customs/Jetbridge!
        });
      }
    }
    update(0, 0.016, true);
  };

  const faceDir = (dx: number, dz: number) => Math.atan2(-dx, -dz);
  const _claimFrom = new THREE.Vector3();
  const _claimTo = new THREE.Vector3();

  const update = (elapsed: number, dt: number, visible: boolean) => {
    group.visible = visible;
    solidCircles.length = 0;
    if (!visible) return;
    const safeDt = Math.min(0.05, Math.max(0.004, dt));

    const sim = evaluateAirportSimulation(elapsed);

    // 1. Update Overhead Carousel Displays & Warning Beacons (ACTIVE vs. STANDBY!)
    for (let ci = 0; ci < CAROUSEL_SPECS.length; ci++) {
      const gate = sim.carousels[ci];
      renderCarouselDisplay(displays[ci], gate);

      if (gate.beaconActive) {
        const pulse = 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(elapsed * 6.5 + ci * 1.4), 1.6);
        beacons[ci].color.setRGB(1.0 * pulse, 0.66 * pulse, 0.08 * pulse);
      } else {
        // Visually OFF / unlit smoked amber dome when carousel is stopped!
        beacons[ci].color.setRGB(0.20, 0.14, 0.04);
      }
    }

    // 2. Position Moving Conveyor Cleats using 1 InstancedMesh (66 draws -> 1 draw!)
    //    Skip matrix rebuild entirely for any carousel whose beltDistanceM hasn't changed (STANDBY)!
    let cleatsDirty = false;
    for (let ci = 0; ci < CAROUSEL_SPECS.length; ci++) {
      const gate = sim.carousels[ci];
      if (Math.abs(gate.beltDistanceM - lastBeltDist[ci]) <= 1e-5) continue;
      lastBeltDist[ci] = gate.beltDistanceM;
      cleatsDirty = true;
      const spec = CAROUSEL_SPECS[ci];
      for (let i = 0; i < cleats.length; i++) {
        const c = cleats[i];
        if (c.carouselIdx !== ci) continue;
        if (c.isFeeder) {
          const fs = ((c.offsetS + gate.beltDistanceM) % FEEDER_CLEAT_SPAN + FEEDER_CLEAT_SPAN) % FEEDER_CLEAT_SPAN;
          cleatDummy.position.set(spec.cx + TRACK_RADIUS, 0.556, spec.cz - FEEDER_CLEAT_START + fs);
          cleatDummy.rotation.set(0, 0, 0);
        } else {
          const s = c.offsetS + gate.beltDistanceM;
          const pt = sampleOvalBelt(spec.cx, spec.cz, s);
          cleatDummy.position.set(pt.x, 0.556, pt.z);
          cleatDummy.rotation.set(0, pt.yaw, 0);
        }
        cleatDummy.updateMatrix();
        cleatInst.setMatrixAt(c.index, cleatDummy.matrix);
      }
    }
    if (cleatsDirty) {
      cleatInst.instanceMatrix.needsUpdate = true;
    }

    // 3. Position each of the 8 tracked Flight Bags & their matching Arriving Travelers!
    for (let i = 0; i < bagSlots.length; i++) {
      const slot = bagSlots[i];
      const spec = CAROUSEL_SPECS[slot.carouselIdx];
      const gate = sim.carousels[slot.carouselIdx];
      const bagState = gate.bags[slot.bagIdx];
      const directTrav = travelerSlots[i];
      const trav =
        directTrav && directTrav.carouselIdx === slot.carouselIdx && directTrav.bagIdx === slot.bagIdx
          ? directTrav
          : travelerSlots.find((t) => t.carouselIdx === slot.carouselIdx && t.bagIdx === slot.bagIdx);

      // Compute exact waiting spot along the carousel rail matching `bagState.pickupS`!
      const pickupPt = sampleOvalBelt(spec.cx, spec.cz, bagState.pickupS);
      const sideSign: 1 | -1 = pickupPt.x >= spec.cx ? 1 : -1;
      const waitX = spec.cx + sideSign * 2.46;
      const waitZ = Math.max(spec.cz - 3.0, Math.min(spec.cz + 3.0, pickupPt.z));
      const lookBeltYaw = sideSign > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;

      // ── A. BAG POSITION (Strictly visible indoors ONLY after emerging through the wall curtains!) ──
      if (bagState.stage === 'FEEDER_BELT') {
        const z = spec.cz - FEEDER_ENTRY_OFFSET + bagState.stageProgress * FEEDER_TRAVEL_LEN;
        slot.mesh.visible = true;
        slot.mesh.position.set(spec.cx + TRACK_RADIUS, BELT_Y + (slot.layFlat ? 0.12 : 0.0), z);
        slot.mesh.rotation.set(slot.layFlat ? Math.PI * 0.5 : 0, slot.yawJitter, 0, 'YXZ');
      } else if (bagState.stage === 'OVAL_BELT') {
        const pt = sampleOvalBelt(spec.cx, spec.cz, bagState.ovalS);
        slot.mesh.visible = true;
        slot.mesh.position.set(pt.x, BELT_Y + (slot.layFlat ? 0.12 : 0.0), pt.z);
        slot.mesh.rotation.set(slot.layFlat ? Math.PI * 0.5 : 0, pt.yaw + slot.yawJitter, 0, 'YXZ');
      } else if (bagState.stage === 'PASSENGER_CLAIMING') {
        // Driven directly by the traveler's two-hand biomechanical transfer IK below (zero floating!)
        slot.mesh.visible = true;
      } else if (bagState.stage === 'PASSENGER_EXITING') {
        // Positioned cleanly via biomechanical `applyLuggagePullPose` below!
        slot.mesh.visible = true;
      } else {
        // Still on 787 / belt loader / tarmac cart / Handling Bay back belt / already exited!
        slot.mesh.visible = false;
      }

      // ── B. MATCHING ARRIVING TRAVELER (Walks in from Customs -> Waits -> Claims Bag -> Exits!) ──
      if (!trav) continue;
      const seed = slot.carouselIdx * 10 + slot.bagIdx;

      if (gate.phase === 'QUIET_STANDBY' || gate.phase === 'DEPARTURE_BOARDING' || bagState.stage === 'EXITED') {
        // Hall is genuinely calm/quiet when no arriving flight is claiming bags!
        trav.root.visible = false;
      } else if (bagState.stage === 'PASSENGER_CLAIMING') {
        const gp = bagState.stageProgress;
        // Step back smoothly ONLY during the carry/turn window (0.34..0.64) while feet stay planted during reach & set-down!
        const stepU = Math.max(0, Math.min(1, (gp - 0.34) / 0.30));
        const stepEase = stepU * stepU * (3 - 2 * stepU);
        const stepActive = gp > 0.34 && gp < 0.64;
        const standX = (waitX - sideSign * 0.12) + sideSign * (stepEase * 0.36);
        // Subtle 22° body pivot toward the floor set-down side as they lower the suitcase upright onto its wheels
        const bodyYaw = lookBeltYaw + sideSign * (-0.34 * stepEase);

        trav.root.visible = true;
        trav.root.position.set(standX, 0, waitZ);
        trav.root.rotation.y = bodyYaw;
        trav.rig.update(safeDt, stepActive ? 1.1 : 0, false, true, elapsed + seed);

        _claimFrom.set(pickupPt.x, BELT_Y + (slot.layFlat ? 0.12 : 0.0), pickupPt.z);
        // Plant wheels solidly on marble floor (y = 0) right beside the traveler ready to grab handle & roll!
        _claimTo.set(waitX + sideSign * 0.24 - sideSign * 0.34, 0.0, waitZ + 0.18);
        applyLuggageTransferPose(trav.avatarRoot, slot.mesh, {
          progress: gp,
          fromPos: _claimFrom,
          toPos: _claimTo,
          fromPitch: slot.layFlat ? Math.PI * 0.5 : 0,
          toPitch: 0,
          fromYaw: pickupPt.yaw + slot.yawJitter,
          toYaw: faceDir(0, -10.2 - waitZ),
          carryHeight: 0.82,
          carryForward: 0.36,
          liftClearance: 0.09,
        });
      } else if (bagState.stage === 'PASSENGER_EXITING') {
        // Traveler grips handle & walks FORWARD all the way out through the north Arrivals Exit doorway!
        const lp = bagState.stageProgress;
        const startX = waitX + sideSign * 0.24;
        const startZ = waitZ;
        const midZ = -10.2;
        const exitX = spec.exitX + ((slot.bagIdx % 3) - 1) * 1.1;
        let px: number;
        let pz: number;
        let moveDx: number;
        let moveDz: number;
        if (lp < 0.42) {
          const p1 = lp / 0.42;
          px = startX;
          pz = startZ + (midZ - startZ) * p1;
          moveDx = 0;
          moveDz = midZ - startZ;
        } else {
          const p2 = (lp - 0.42) / 0.58;
          px = startX + (exitX - startX) * p2;
          pz = midZ + (spec.exitZ - midZ) * p2;
          moveDx = exitX - startX;
          moveDz = spec.exitZ - midZ;
        }
        trav.root.visible = true;
        trav.root.position.set(px, 0, pz);
        trav.root.rotation.y = faceDir(moveDx, moveDz);
        trav.rig.update(safeDt, 2.05 * trav.personality.speedMul, false, true, elapsed + seed);
        applyPersonMannerismPose(trav.avatarRoot, trav.personality, true, elapsed + seed, true);
        applyLuggagePullPose(trav.avatarRoot, slot.mesh, true, elapsed + seed, true);
      } else {
        // Arriving passenger walks in from Customs after their plane lands, then waits with their own temperament at the rail!
        const walkDur = 9.0 / trav.personality.speedMul;
        if (gate.tInCycle < trav.arriveAtSec) {
          trav.root.visible = false;
        } else if (gate.tInCycle < trav.arriveAtSec + walkDur) {
          const wp = (gate.tInCycle - trav.arriveAtSec) / walkDur;
          const enterX = sideSign < 0 ? spec.enterX : spec.cx + 9.0;
          const enterZ = spec.enterZ + (slot.bagIdx % 3 - 1) * 1.2;
          const px = enterX + (waitX - enterX) * wp;
          const pz = enterZ + (waitZ - enterZ) * wp;
          trav.root.visible = true;
          trav.root.position.set(px, 0, pz);
          trav.root.rotation.y = faceDir(waitX - enterX, waitZ - enterZ);
          trav.rig.update(safeDt, 1.9 * trav.personality.speedMul, false, true, elapsed + seed);
          applyPersonMannerismPose(trav.avatarRoot, trav.personality, true, elapsed + seed, false);
        } else {
          // Standing beside the carousel with individualized temperament (impatient pacing/watch-checking, calm, phone-scrolling, tired!)
          trav.root.visible = true;
          const impatientShift =
            trav.personality.kind === 'impatient' ? Math.sin(elapsed * 2.2 + seed) * 0.16 : 0;
          trav.root.position.set(waitX, 0, waitZ + impatientShift);
          trav.root.rotation.y = lookBeltYaw + Math.sin(elapsed * 1.15 + seed * 1.7) * 0.28;
          trav.rig.update(safeDt, 0, false, true, elapsed + seed);
          applyPersonMannerismPose(trav.avatarRoot, trav.personality, false, elapsed + seed, false);
        }
      }
      if (trav.root.visible) {
        solidCircles.push({ x: trav.root.position.x, z: trav.root.position.z, radius: 0.34 });
      }
      // Keep tethered Baggage Claim kid right beside Mom/Dad!
      if (trav.kidRoot && trav.kidAvatar && trav.kidRig && trav.kidPersonality) {
        trav.kidRoot.visible = trav.root.visible;
        if (trav.root.visible) {
          const kidWalking = bagState.stage === 'PASSENGER_EXITING' || (gate.tInCycle >= trav.arriveAtSec && gate.tInCycle < trav.arriveAtSec + 9.0 / trav.personality.speedMul);
          const offX = sideSign * 0.56;
          const offZ = 0.42;
          trav.kidRoot.position.set(trav.root.position.x + offX, 0, trav.root.position.z + offZ);
          trav.kidRoot.rotation.y = trav.root.rotation.y;
          trav.kidRig.update(safeDt, kidWalking ? 1.6 : 0, false, true, elapsed + seed + 3.1);
          applyPersonMannerismPose(trav.kidAvatar, trav.kidPersonality, kidWalking, elapsed + seed + 3.1, false);
          solidCircles.push({ x: trav.kidRoot.position.x, z: trav.kidRoot.position.z, radius: 0.25 });
        }
      }
    }
  };

  return { group, attachProps, attachNpcs, update, getDynamicSolidCircles: () => solidCircles };
}
