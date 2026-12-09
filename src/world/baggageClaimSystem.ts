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
}

interface LiveBaggageClaimer {
  root: THREE.Group;
  rig: HumanRigController;
  carouselIdx: number;
  sideSign: 1 | -1; // +1 = east side of carousel, -1 = west side
  pickupZ: number;
  pickupS: number; // exact oval arc-length where this passenger stands to grab their bag!
  bagPhase: number; // phase of the bag they claim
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
    const bMat = new THREE.MeshBasicMaterial({ color: 0xffb21a });
    const bMesh = new THREE.Mesh(beaconGeo, bMat);
    // Aligns directly atop the carousel's overhead warning mast (local X = +1.15 -> -Z = cz - 1.15)
    bMesh.position.set(spec.cx, 3.35, spec.cz - 1.15);
    group.add(bMesh);
    beacons.push(bMat);
  }

  // Predefined claimer stations (2 per carousel — 4 live passengers actively pulling bags off the belts!)
  const claimerConfigs: {
    carouselIdx: number;
    sideSign: 1 | -1;
    pickupZ: number;
    pickupS: number;
    bagSlot: number;
    pedVariant: number;
  }[] = [
    // Carousel 1: West side (x = 22.5, z = -15.5) & East side (x = 27.5, z = -16.8)
    { carouselIdx: 0, sideSign: -1, pickupZ: -15.5, pickupS: STRAIGHT_LEN + TURN_LEN + 1.2, bagSlot: 1, pedVariant: 3 },
    { carouselIdx: 0, sideSign: 1,  pickupZ: -16.8, pickupS: 3.9,                           bagSlot: 7, pedVariant: 0 },
    // Carousel 2: West side (x = 42.5, z = -16.0) & East side (x = 47.5, z = -16.2)
    { carouselIdx: 1, sideSign: -1, pickupZ: -16.0, pickupS: STRAIGHT_LEN + TURN_LEN + 1.7, bagSlot: 2, pedVariant: 1 },
    { carouselIdx: 1, sideSign: 1,  pickupZ: -16.2, pickupS: 4.5,                           bagSlot: 8, pedVariant: 4 },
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
      const cloned = clonePedestrian(cfg.pedVariant);
      if (!cloned) continue;
      cloned.scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.castShadow = false;
          obj.receiveShadow = false;
        }
      });
      const pRoot = new THREE.Group();
      pRoot.add(cloned.scene);
      const rig = createHumanRigController(cloned.scene, cloned.animations);
      rig.update(0.016, 0, false, true, i * 0.9);
      group.add(pRoot);
      claimers.push({
        root: pRoot,
        rig,
        carouselIdx: cfg.carouselIdx,
        sideSign: cfg.sideSign,
        pickupZ: cfg.pickupZ,
        pickupS: cfg.pickupS,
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

    // 2. Glide moving conveyor belt cleats continuously around both oval racetracks!
    for (let i = 0; i < cleats.length; i++) {
      const c = cleats[i];
      const spec = CAROUSEL_SPECS[c.carouselIdx];
      const s = c.offsetS + elapsed * spec.beltSpeed;
      const pt = sampleOvalBelt(spec.cx, spec.cz, s);
      c.mesh.position.set(pt.x, 0.558, pt.z);
      c.mesh.rotation.y = pt.yaw;
    }

    // 3. Animate all 24 live bags (Airside Tunnel -> Curtain Push -> Stainless Slide Chute -> 360° Oval Belt -> Passenger Pull!)
    // Total cycle: ~38s per bag so bags flow steadily from the chute and ride 1.5+ laps around the carousel!
    const cycleSec = 38.0;
    const chuteEndU = 0.14; // 0..0.06 inside upper tunnel + curtain push, 0.06..0.14 sliding down stainless ramp

    for (let i = 0; i < bags.length; i++) {
      const b = bags[i];
      const spec = CAROUSEL_SPECS[b.carouselIdx];
      const u = ((elapsed / cycleSec) + b.phase) % 1.0;

      // Determine if this bag is paired with a live passenger who pulls it off the belt!
      const claimer = b.claimedByIdx >= 0 ? claimers[b.claimedByIdx] : undefined;
      // Compute the exact `u` when this bag arrives right in front of its claimer on lap 1
      const totalBeltTravel = (1.0 - chuteEndU) * cycleSec * spec.beltSpeed;
      const pickupU = claimer
        ? chuteEndU + (claimer.pickupS / totalBeltTravel) * (1.0 - chuteEndU)
        : 2.0;

      if (u < 0.06) {
        // Stage 1: Emerging out of the airside back-of-house baggage tunnel & pushing through vinyl strip curtains!
        const p = u / 0.06;
        const z = spec.cz - 9.8 + p * 4.55; // z = cz - 9.8 -> cz - 5.25
        const y = 1.84 - p * 0.36;
        b.mesh.visible = true;
        b.mesh.position.set(spec.cx, y, z);
        b.mesh.rotation.set(b.layFlat ? Math.PI * 0.5 : 0, b.yawJitter, 0, 'YXZ');
      } else if (u < chuteEndU) {
        // Stage 2: Sliding down the angled brushed-stainless chute onto the moving oval conveyor belt!
        const p = (u - 0.06) / (chuteEndU - 0.06);
        const smoothX = p * p * (3 - 2 * p);
        const x = spec.cx + smoothX * TRACK_RADIUS;
        const z = spec.cz - 5.25 + p * (5.25 - STRAIGHT_HALF); // cz - 5.25 -> cz - 3.20
        const y = 1.44 + (BELT_Y + (b.layFlat ? 0.14 : 0.0) - 1.44) * Math.pow(p, 0.85);
        const pitch = (1 - p) * 0.32;
        b.mesh.visible = true;
        b.mesh.position.set(x, y, z);
        b.mesh.rotation.set((b.layFlat ? Math.PI * 0.5 : 0) + pitch, b.yawJitter, 0, 'YXZ');
      } else if (!claimer || u < pickupU) {
        // Stage 3: Riding smoothly all the way around the 360° oval slatted conveyor belt!
        const beltElapsed = (u - chuteEndU) * cycleSec;
        const s = beltElapsed * spec.beltSpeed;
        const pt = sampleOvalBelt(spec.cx, spec.cz, s);
        b.mesh.visible = true;
        b.mesh.position.set(pt.x, BELT_Y + (b.layFlat ? 0.13 : 0.0), pt.z);
        b.mesh.rotation.set(b.layFlat ? Math.PI * 0.5 : 0, pt.yaw + b.yawJitter, 0, 'YXZ');

        // Keep the paired passenger standing at the carousel rail watching the belt for their bag!
        if (claimer) {
          const waitX = spec.cx + claimer.sideSign * 2.42;
          // Slightly before pickup, passenger leans in / turns to track their approaching bag
          claimer.root.visible = true;
          claimer.root.position.set(waitX, 0, claimer.pickupZ);
          const lookBeltYaw = claimer.sideSign > 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
          const glance = Math.sin(elapsed * 1.4 + b.claimedByIdx * 2.1) * 0.25;
          claimer.root.rotation.y = lookBeltYaw + glance;
          claimer.rig.update(safeDt, 0, false, true, elapsed + b.claimedByIdx);
        }
      } else {
        // Stage 4: PASSENGER PHYSICALLY PULLS THEIR SUITCASE OFF THE MOVING BELT & ROLLS IT AWAY!
        const grabDurU = 0.065; // ~2.5s lifting suitcase cleanly off the belt onto the floor
        const leaveEndU = Math.min(0.95, pickupU + 0.32); // ~10s rolling suitcase away toward Arrivals exit
        const waitX = spec.cx + claimer.sideSign * 2.42;
        const exitZ = -8.6;

        if (u < pickupU + grabDurU) {
          // Lifting bag off the moving oval belt over the stainless bumper rail onto the marble floor!
          const gp = (u - pickupU) / grabDurU;
          const ease = gp * gp * (3 - 2 * gp);
          const beltPt = sampleOvalBelt(spec.cx, spec.cz, claimer.pickupS);
          const floorX = waitX + claimer.sideSign * 0.32;
          const floorZ = claimer.pickupZ + 0.15;
          const bx = beltPt.x + (floorX - beltPt.x) * ease;
          const bz = beltPt.z + (floorZ - beltPt.z) * ease;
          // Arc upward over the stainless lip, then set wheels cleanly on y = 0!
          const liftArc = Math.sin(gp * Math.PI) * 0.34;
          const by = (BELT_Y + 0.12) * (1 - ease) + liftArc;
          b.mesh.visible = true;
          b.mesh.position.set(bx, by, bz);
          // Smoothly rotate suitcase from lying flat on belt -> upright on its spinner wheels!
          const rx = b.layFlat ? Math.PI * 0.5 * (1 - ease) : 0;
          b.mesh.rotation.set(rx, beltPt.yaw * (1 - ease), 0, 'YXZ');

          claimer.root.visible = true;
          claimer.root.position.set(waitX + claimer.sideSign * (ease * 0.2), 0, claimer.pickupZ);
          claimer.root.rotation.y = claimer.sideSign > 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
          claimer.rig.update(safeDt, 0.8, false, true, elapsed + b.claimedByIdx);
        } else if (u < leaveEndU) {
          // Passenger turns toward the Arrivals exit (+Z) and walks away rolling their freshly claimed suitcase!
          const lp = (u - (pickupU + grabDurU)) / Math.max(0.01, leaveEndU - (pickupU + grabDurU));
          const px = waitX + claimer.sideSign * 0.25;
          const pz = claimer.pickupZ + (exitZ - claimer.pickupZ) * lp;
          claimer.root.visible = true;
          claimer.root.position.set(px, 0, pz);
          claimer.root.rotation.y = 0; // Walking +Z toward Ticketing / Arrivals Exit!
          claimer.rig.update(safeDt, 2.2, false, true, elapsed + b.claimedByIdx);

          b.mesh.visible = true;
          b.mesh.position.set(px + claimer.sideSign * 0.36, 0, pz - 0.28);
          b.mesh.rotation.set(0, Math.PI * 0.5, 0, 'YXZ');
        } else {
          // Brief handoff: next arriving traveler walks back from the Arrivals entrance to the carousel rail!
          const rp = (u - leaveEndU) / Math.max(0.01, 1.0 - leaveEndU);
          const px = waitX + claimer.sideSign * 0.25;
          const pz = exitZ + (claimer.pickupZ - exitZ) * rp;
          claimer.root.visible = true;
          claimer.root.position.set(px, 0, pz);
          claimer.root.rotation.y = Math.PI; // Walking -Z back up to the carousel rail!
          claimer.rig.update(safeDt, 2.0, false, true, elapsed + b.claimedByIdx);
          b.mesh.visible = false; // Waiting for the next bag to emerge from the chute at u = 0!
        }
      }
    }
  };

  return { group, attachProps, attachNpcs, update };
}
