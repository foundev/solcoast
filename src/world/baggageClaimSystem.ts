import * as THREE from 'three';
import type { ClonedPerson, InteriorPropKind, NpcUniformKind } from './assets';
import { createHumanRigController, type HumanRigController } from '../entities/humanRig';
import { createVariedLuggageMesh } from './luggageVariety';

interface CarouselSpec {
  id: string;
  cx: number;
  cz: number;
  flightLabel: string;
  destLabel: string;
  bagCount: number;
  beltSpeed: number;
}

const CAROUSEL_SPECS: readonly CarouselSpec[] = [
  {
    id: 'c1',
    cx: 25.0,
    cz: -17.5,
    flightLabel: 'CAROUSEL 1 · SC-101',
    destLabel: 'LONDON HEATHROW · ARRIVED',
    bagCount: 12,
    beltSpeed: 0.92,
  },
  {
    id: 'c2',
    cx: 45.0,
    cz: -17.5,
    flightLabel: 'CAROUSEL 2 · SC-302',
    destLabel: 'MADRID BARAJAS · BAGS ON BELT',
    bagCount: 12,
    beltSpeed: 0.86,
  },
];

// Exact racetrack dimensions matching `airport_baggage_carousel.glb` (rotated +PI/2 so local +X -> -Z west!)
const STRAIGHT_HALF = 3.2;
const TRACK_RADIUS = 1.36;
const STRAIGHT_LEN = STRAIGHT_HALF * 2; // 6.4m
const TURN_LEN = Math.PI * TRACK_RADIUS; // 4.2726m
const OVAL_PERIMETER = STRAIGHT_LEN * 2 + TURN_LEN * 2; // 21.345m
const BELT_Y = 0.59;

/** Evaluates position (x, z) and forward tangent angle along the oval baggage belt from arc-length `s`. */
function sampleOvalBelt(
  cx: number,
  cz: number,
  sRaw: number,
): { x: number; z: number; yaw: number } {
  const s = ((sRaw % OVAL_PERIMETER) + OVAL_PERIMETER) % OVAL_PERIMETER;
  if (s < STRAIGHT_LEN) {
    // 1. East-side southbound straight (+Z, from west chute end z = cz - 3.2 to east end z = cz + 3.2)
    return { x: cx + TRACK_RADIUS, z: cz - STRAIGHT_HALF + s, yaw: 0 };
  }
  const s1 = s - STRAIGHT_LEN;
  if (s1 < TURN_LEN) {
    // 2. East semicircular turn (clockwise around (cx, cz + 3.2): +X -> +Z -> -X)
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
  // 4. West semicircular turn (around (cx, cz - 3.2): -X -> -Z -> +X, passing beneath the slide chute!)
  const ang = (s3 / TURN_LEN) * Math.PI;
  return {
    x: cx - Math.cos(ang) * TRACK_RADIUS,
    z: cz - STRAIGHT_HALF - Math.sin(ang) * TRACK_RADIUS,
    yaw: Math.PI - ang,
  };
}

interface LiveCarouselBag {
  mesh: THREE.Group;
  carouselIdx: number;
  phase: number;
  yawJitter: number;
  layFlat: boolean;
  claimedByIdx: number; // -1 if stays riding the belt, >= 0 if claimed by a live BaggageClaimer!
}

interface LiveBeltCleat {
  mesh: THREE.Mesh;
  carouselIdx: number;
  offsetS: number;
  isFeeder?: boolean;
}

interface LiveBaggageClaimer {
  /** Rotating pool of 3 distinct arriving traveler avatars so a new person arrives after each departure! */
  avatars: { root: THREE.Group; rig: HumanRigController }[];
  carouselIdx: number;
  sideSign: 1 | -1; // +1 = east side of carousel, -1 = west side
  pickupZ: number;
  pickupS: number; // exact oval arc-length where this passenger stands to grab their bag!
  enterX: number;
  enterZ: number;
  exitX: number;
  exitZ: number;
  bagPhase: number;
}

export interface BaggageClaimSystem {
  group: THREE.Group;
  attachProps: (propsMap: Map<InteriorPropKind, THREE.Group>) => void;
  attachNpcs: (
    clonePedestrian: (variantIndex: number, uniform?: NpcUniformKind) => ClonedPerson | null,
  ) => void;
  update: (elapsed: number, dt: number, visible: boolean) => void;
}

/**
 * Builds a live, physically functioning Baggage Claim Carousel system for 1F North Baggage Claim:
 *  - Animated moving conveyor cleats gliding continuously around both oval racetracks
 *  - 24 real, individually varied 3D suitcases (12 silhouettes × 24 real-world palettes) emerging through
 *    the black vinyl curtains from the airside baggage feed tunnel, sliding down the angled stainless chute,
 *    and riding 360° all the way around both oval carousels
 *  - 4 animated Baggage Claim passengers waiting at the rails, grabbing their designated suitcase right off
 *    the moving belt onto the marble floor, and rolling it away toward the Arrivals exit!
 */
export function createBaggageClaimSystem(): BaggageClaimSystem {
  const group = new THREE.Group();
  const bags: LiveCarouselBag[] = [];
  const cleats: LiveBeltCleat[] = [];
  const claimers: LiveBaggageClaimer[] = [];
  const beacons: THREE.MeshBasicMaterial[] = [];

  // 1. Animated Moving Conveyor Slat Markers + Glowing Amber Running Beacons on both carousels
  const cleatGeo = new THREE.BoxGeometry(0.86, 0.022, 0.06);
  const cleatMat = new THREE.MeshStandardMaterial({
    color: 0x3b424d,
    roughness: 0.45,
    metalness: 0.65,
  });
  const beaconGeo = new THREE.SphereGeometry(0.085, 10, 8);

  const FEEDER_LEN = 7.0; // Straight floor-level feeder belt length from wall portal (cz - 10.2) -> oval entry (cz - 3.2)

  for (let ci = 0; ci < CAROUSEL_SPECS.length; ci++) {
    const spec = CAROUSEL_SPECS[ci];
    const cleatCount = 26;
    for (let k = 0; k < cleatCount; k++) {
      const m = new THREE.Mesh(cleatGeo, cleatMat);
      group.add(m);
      cleats.push({
        mesh: m,
        carouselIdx: ci,
        offsetS: (k / cleatCount) * OVAL_PERIMETER,
      });
    }
    // Moving cleats along the straight floor-level feeder belt emerging from the Baggage Handling Room!
    const feedCleatCount = 9;
    for (let k = 0; k < feedCleatCount; k++) {
      const m = new THREE.Mesh(cleatGeo, cleatMat);
      group.add(m);
      cleats.push({
        mesh: m,
        carouselIdx: ci,
        offsetS: (k / feedCleatCount) * FEEDER_LEN,
        isFeeder: true,
      });
    }
    const bMat = new THREE.MeshBasicMaterial({ color: 0xffb21a });
    const bMesh = new THREE.Mesh(beaconGeo, bMat);
    // Aligns directly atop the carousel's overhead warning mast (local X = +1.15 -> -Z = cz - 1.15)
    bMesh.position.set(spec.cx, 3.35, spec.cz - 1.15);
    group.add(bMesh);
    beacons.push(bMat);
  }

  // Predefined claimer stations (2 per carousel — each cycles across 3 different arriving travelers walking
  // one-way from Customs/Arrivals -> Carousel Rail -> pulling bag off -> walking all the way out to Ticketing!)
  const claimerConfigs: {
    carouselIdx: number;
    sideSign: 1 | -1;
    pickupZ: number;
    pickupS: number;
    enterX: number;
    enterZ: number;
    exitX: number;
    exitZ: number;
    bagSlot: number;
    pedVariants: [number, number, number];
  }[] = [
    // Carousel 1: West side (walks in from Customs doorway x=9 -> waits -> exits north-east doorway x=19, z=-3.5)
    { carouselIdx: 0, sideSign: -1, pickupZ: -15.5, pickupS: STRAIGHT_LEN + TURN_LEN + 1.2, enterX: 9.0,  enterZ: -16.5, exitX: 19.0, exitZ: -3.2, bagSlot: 1, pedVariants: [3, 1, 5] },
    { carouselIdx: 0, sideSign: 1,  pickupZ: -16.8, pickupS: 3.9,                           enterX: 33.5, enterZ: -19.5, exitX: 21.5, exitZ: -3.2, bagSlot: 7, pedVariants: [0, 4, 2] },
    // Carousel 2: West & East sides (walks in from center corridor -> waits -> exits north doorway x=44, z=-3.2)
    { carouselIdx: 1, sideSign: -1, pickupZ: -16.0, pickupS: STRAIGHT_LEN + TURN_LEN + 1.7, enterX: 35.5, enterZ: -18.5, exitX: 43.0, exitZ: -3.2, bagSlot: 2, pedVariants: [1, 5, 3] },
    { carouselIdx: 1, sideSign: 1,  pickupZ: -16.2, pickupS: 4.5,                           enterX: 54.0, enterZ: -17.0, exitX: 45.5, exitZ: -3.2, bagSlot: 8, pedVariants: [4, 2, 0] },
  ];

  const attachProps = (propsMap: Map<InteriorPropKind, THREE.Group>) => {
    for (let ci = 0; ci < CAROUSEL_SPECS.length; ci++) {
      const spec = CAROUSEL_SPECS[ci];
      for (let bi = 0; bi < spec.bagCount; bi++) {
        const bag = createVariedLuggageMesh(propsMap, `carousel-${spec.id}-bag-${bi}`, false);
        if (!bag) continue;
        // Check if this bag slot is actively claimed by one of the 4 live Baggage Claim passengers!
        const claimedByIdx = claimerConfigs.findIndex(
          (cc) => cc.carouselIdx === ci && cc.bagSlot === bi,
        );
        group.add(bag);
        bags.push({
          mesh: bag,
          carouselIdx: ci,
          phase: bi / spec.bagCount,
          yawJitter: (((bi * 37 + ci * 19) % 11) - 5) * 0.055,
          layFlat: bi % 4 !== 0, // Most checked suitcases ride laid flat on the belt; duffels/compact bags sit upright!
          claimedByIdx,
        });
      }
    }
    update(0, 0.016, true);
  };

  const attachNpcs = (
    clonePedestrian: (variantIndex: number, uniform?: NpcUniformKind) => ClonedPerson | null,
  ) => {
    for (let i = 0; i < claimerConfigs.length; i++) {
      const cfg = claimerConfigs[i];
      const spec = CAROUSEL_SPECS[cfg.carouselIdx];
      const avatars: { root: THREE.Group; rig: HumanRigController }[] = [];
      for (let v = 0; v < cfg.pedVariants.length; v++) {
        const cloned = clonePedestrian(cfg.pedVariants[v]);
        if (!cloned) continue;
        cloned.scene.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.castShadow = false;
            obj.receiveShadow = false;
          }
        });
        const pRoot = new THREE.Group();
        pRoot.add(cloned.scene);
        pRoot.visible = false;
        const rig = createHumanRigController(cloned.scene, cloned.animations);
        rig.update(0.016, 0, false, true, (i * 3 + v) * 0.9);
        group.add(pRoot);
        avatars.push({ root: pRoot, rig });
      }
      if (avatars.length === 0) continue;
      claimers.push({
        avatars,
        carouselIdx: cfg.carouselIdx,
        sideSign: cfg.sideSign,
        pickupZ: cfg.pickupZ,
        pickupS: cfg.pickupS,
        enterX: cfg.enterX,
        enterZ: cfg.enterZ,
        exitX: cfg.exitX,
        exitZ: cfg.exitZ,
        bagPhase: cfg.bagSlot / spec.bagCount,
      });
    }
    update(0, 0.016, true);
  };

  const update = (elapsed: number, dt: number, visible: boolean) => {
    group.visible = visible;
    if (!visible) return;
    const safeDt = Math.min(0.05, Math.max(0.004, dt));

    // 1. Pulse amber carousel warning beacons
    for (let i = 0; i < beacons.length; i++) {
      const pulse = 0.55 + 0.45 * Math.sin(elapsed * 5.2 + i * 1.7);
      beacons[i].color.setRGB(1.0 * pulse, 0.68 * pulse, 0.08 * pulse);
    }

    // 2. Glide moving conveyor belt cleats continuously along BOTH the floor-level feeder belt & oval racetrack!
    for (let i = 0; i < cleats.length; i++) {
      const c = cleats[i];
      const spec = CAROUSEL_SPECS[c.carouselIdx];
      if (c.isFeeder) {
        const fs = (c.offsetS + elapsed * spec.beltSpeed) % FEEDER_LEN;
        c.mesh.position.set(spec.cx + TRACK_RADIUS, 0.558, spec.cz - STRAIGHT_HALF - FEEDER_LEN + fs);
        c.mesh.rotation.y = 0;
      } else {
        const s = c.offsetS + elapsed * spec.beltSpeed;
        const pt = sampleOvalBelt(spec.cx, spec.cz, s);
        c.mesh.position.set(pt.x, 0.558, pt.z);
        c.mesh.rotation.y = pt.yaw;
      }
    }

    // 3. Animate all 24 live bags (Baggage Handling Room Wall Portal -> Vinyl Strip Curtains ->
    //    Classic Floor-Level Feeder Belt -> Seamless Tangential Merge onto 360° Oval Belt -> Passenger Pull!)
    // Total cycle: ~38s per bag so bags flow steadily out of the Baggage Handling Room at exact belt height!
    const cycleSec = 38.0;
    const feederEndU = FEEDER_LEN / (cycleSec * 0.90); // ~0.205 -> exact constant belt speed across feeder & oval!

    for (let i = 0; i < bags.length; i++) {
      const b = bags[i];
      const spec = CAROUSEL_SPECS[b.carouselIdx];
      const rawCycle = (elapsed / cycleSec) + b.phase;
      const cycleIdx = Math.floor(rawCycle);
      const u = rawCycle - cycleIdx;

      // Determine if this bag is paired with a rotating pool of arriving travelers who claim it!
      const claimer = b.claimedByIdx >= 0 ? claimers[b.claimedByIdx] : undefined;
      let activeAvatar: { root: THREE.Group; rig: HumanRigController } | undefined;
      if (claimer && claimer.avatars.length > 0) {
        const activeIdx = ((cycleIdx % claimer.avatars.length) + claimer.avatars.length) % claimer.avatars.length;
        for (let ai = 0; ai < claimer.avatars.length; ai++) {
          if (ai === activeIdx) activeAvatar = claimer.avatars[ai];
          else claimer.avatars[ai].root.visible = false;
        }
      }

      // Compute the exact `u` when this bag arrives right in front of its claimer on lap 1
      const totalBeltTravel = (1.0 - feederEndU) * cycleSec * spec.beltSpeed;
      const pickupU = claimer
        ? feederEndU + (claimer.pickupS / totalBeltTravel) * (1.0 - feederEndU)
        : 2.0;

      // Helper to face human GLB (-Z local nose) cleanly toward travel vector (dx, dz) — NEVER walks backwards!
      const faceDir = (dx: number, dz: number) => Math.atan2(-dx, -dz);
      const lookBeltYaw = claimer ? (claimer.sideSign > 0 ? Math.PI * 0.5 : -Math.PI * 0.5) : 0;
      const waitX = claimer ? spec.cx + claimer.sideSign * 2.42 : 0;

      if (u < feederEndU) {
        // Stage 1: Bag emerges at exact belt height from Baggage Handling Room through vinyl curtains!
        const p = u / feederEndU;
        const z = spec.cz - STRAIGHT_HALF - FEEDER_LEN + p * FEEDER_LEN;
        b.mesh.visible = true;
        b.mesh.position.set(spec.cx + TRACK_RADIUS, BELT_Y + (b.layFlat ? 0.13 : 0.0), z);
        b.mesh.rotation.set(b.layFlat ? Math.PI * 0.5 : 0, b.yawJitter, 0, 'YXZ');

        // A FRESH arriving traveler walks forward from Customs/corridor right up to the carousel rail!
        if (claimer && activeAvatar) {
          const arriveP = Math.min(1, u / 0.15);
          const px = claimer.enterX + (waitX - claimer.enterX) * arriveP;
          const pz = claimer.enterZ + (claimer.pickupZ - claimer.enterZ) * arriveP;
          activeAvatar.root.visible = true;
          activeAvatar.root.position.set(px, 0, pz);
          if (arriveP < 0.99) {
            activeAvatar.root.rotation.y = faceDir(waitX - claimer.enterX, claimer.pickupZ - claimer.enterZ);
            activeAvatar.rig.update(safeDt, 2.0, false, true, elapsed + b.claimedByIdx);
          } else {
            activeAvatar.root.rotation.y = lookBeltYaw + Math.sin(elapsed * 1.4 + b.claimedByIdx) * 0.22;
            activeAvatar.rig.update(safeDt, 0, false, true, elapsed + b.claimedByIdx);
          }
        }
      } else if (!claimer || !activeAvatar || u < pickupU) {
        // Stage 2: Bag glides seamlessly around the 360° oval slatted conveyor racetrack!
        const beltElapsed = (u - feederEndU) * cycleSec;
        const s = beltElapsed * spec.beltSpeed;
        const pt = sampleOvalBelt(spec.cx, spec.cz, s);
        b.mesh.visible = true;
        b.mesh.position.set(pt.x, BELT_Y + (b.layFlat ? 0.13 : 0.0), pt.z);
        b.mesh.rotation.set(b.layFlat ? Math.PI * 0.5 : 0, pt.yaw + b.yawJitter, 0, 'YXZ');

        if (claimer && activeAvatar) {
          activeAvatar.root.visible = true;
          activeAvatar.root.position.set(waitX, 0, claimer.pickupZ);
          activeAvatar.root.rotation.y = lookBeltYaw + Math.sin(elapsed * 1.4 + b.claimedByIdx * 2.1) * 0.24;
          activeAvatar.rig.update(safeDt, 0, false, true, elapsed + b.claimedByIdx);
        }
      } else {
        // Stage 3 & 4: Traveler pulls their suitcase off the belt and walks FORWARD all the way out of Baggage Claim!
        const grabDurU = 0.065; // ~2.5s lifting suitcase off moving belt onto marble floor
        if (u < pickupU + grabDurU) {
          const gp = (u - pickupU) / grabDurU;
          const ease = gp * gp * (3 - 2 * gp);
          const beltPt = sampleOvalBelt(spec.cx, spec.cz, claimer.pickupS);
          const floorX = waitX + claimer.sideSign * 0.34;
          const floorZ = claimer.pickupZ + 0.15;
          const bx = beltPt.x + (floorX - beltPt.x) * ease;
          const bz = beltPt.z + (floorZ - beltPt.z) * ease;
          const liftArc = Math.sin(gp * Math.PI) * 0.34;
          const by = (BELT_Y + 0.12) * (1 - ease) + liftArc;
          b.mesh.visible = true;
          b.mesh.position.set(bx, by, bz);
          const rx = b.layFlat ? Math.PI * 0.5 * (1 - ease) : 0;
          b.mesh.rotation.set(rx, beltPt.yaw * (1 - ease), 0, 'YXZ');

          activeAvatar.root.visible = true;
          activeAvatar.root.position.set(waitX + claimer.sideSign * (ease * 0.22), 0, claimer.pickupZ);
          activeAvatar.root.rotation.y = lookBeltYaw;
          activeAvatar.rig.update(safeDt, 0.8, false, true, elapsed + b.claimedByIdx);
        } else {
          // Traveler walks FORWARD all the way out through the open Arrivals Exit doorway WITH their suitcase!
          const lp = (u - (pickupU + grabDurU)) / Math.max(0.01, 1.0 - (pickupU + grabDurU));
          const startX = waitX + claimer.sideSign * 0.24;
          const startZ = claimer.pickupZ;
          // 2-leg natural walk: first straight +Z past the carousel end (z = -10.5), then cleanly out the open doorway!
          const midZ = -10.5;
          let px: number;
          let pz: number;
          let moveDx: number;
          let moveDz: number;
          if (lp < 0.45) {
            const p1 = lp / 0.45;
            px = startX;
            pz = startZ + (midZ - startZ) * p1;
            moveDx = 0;
            moveDz = midZ - startZ;
          } else {
            const p2 = (lp - 0.45) / 0.55;
            px = startX + (claimer.exitX - startX) * p2;
            pz = midZ + (claimer.exitZ - midZ) * p2;
            moveDx = claimer.exitX - startX;
            moveDz = claimer.exitZ - midZ;
          }
          const heading = faceDir(moveDx, moveDz);
          activeAvatar.root.visible = true;
          activeAvatar.root.position.set(px, 0, pz);
          activeAvatar.root.rotation.y = heading;
          activeAvatar.rig.update(safeDt, 2.2, false, true, elapsed + b.claimedByIdx);

          // Roll their claimed suitcase cleanly right beside/behind their hand the ENTIRE way out!
          const len = Math.max(0.001, Math.hypot(moveDx, moveDz));
          const fwdX = moveDx / len;
          const fwdZ = moveDz / len;
          const rightX = -fwdZ;
          const rightZ = fwdX;
          b.mesh.visible = true;
          b.mesh.position.set(
            px + rightX * 0.40 - fwdX * 0.30,
            0,
            pz + rightZ * 0.40 - fwdZ * 0.30,
          );
          b.mesh.rotation.set(0, heading + Math.PI * 0.5, 0, 'YXZ');
        }
      }
    }
  };

  return { group, attachProps, attachNpcs, update };
}
