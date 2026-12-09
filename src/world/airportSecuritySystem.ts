import * as THREE from 'three';
import type { ClonedPerson, InteriorPropKind, NpcUniformKind } from './assets';
import {
  applyBodyScannerPose,
  applyLuggagePullPose,
  applyLuggageTransferPose,
  applyPersonMannerismPose,
  applySecurityGesturePose,
  createHumanRigController,
  createPersonPersonality,
  type HumanRigController,
  type PersonPersonalityProfile,
} from '../entities/humanRig';
import { createVariedLuggageMesh } from './luggageVariety';

interface SecurityLaneSpec {
  laneIdx: number;
  label: string;
  isPreCheck: boolean;
  /** X coordinate of the X-Ray bag conveyor scanner. */
  xrayX: number;
  /** X coordinate of the Body Scanner (lanes 0,1) or Walk-Through Metal Detector (lanes 2,3). */
  portalX: number;
  /** Which TDC ID-check podium serves this lane. */
  tdcX: number;
  /** Recomposition bench X coordinate airside. */
  benchX: number;
  /** Distinct cycle duration (seconds) so lanes move organically & PreCheck moves faster! */
  cycleSec: number;
  /** Whether portal is a full-body AIT scanner (hands-up scan) vs. walk-through metal detector. */
  hasBodyScanner: boolean;
}

export const TSA_BARRIER_SEGMENTS: readonly [number, number][] = [
  [-35.6, -22.25], // Far south perimeter glass barrier
  [-19.85, -18.42], // Infill between Lane 1 X-Ray & Body Scanner
  [-16.58, -10.75], // Divider between Lane 1 & Lane 2
  [-8.35, -6.92],  // Infill between Lane 2 X-Ray & Body Scanner
  [-5.08, 4.75],   // Central Airport Police / TSA Security Checkpoint barrier wall
  [7.15, 8.85],    // Infill between Lane 3 X-Ray & Metal Detector
  [10.15, 16.25],  // Divider between Lane 3 & Lane 4
  [18.65, 20.35],  // Infill between Lane 4 X-Ray & Metal Detector
  [21.65, 35.6],   // Far north perimeter glass barrier
];

export const TSA_SECURITY_LANES: readonly SecurityLaneSpec[] = [
  {
    laneIdx: 0,
    label: 'LANE 1 · STANDARD',
    isPreCheck: false,
    xrayX: -21.0,
    portalX: -17.5,
    tdcX: -13.5,
    benchX: -19.2,
    cycleSec: 46.0,
    hasBodyScanner: true,
  },
  {
    laneIdx: 1,
    label: 'LANE 2 · STANDARD',
    isPreCheck: false,
    xrayX: -9.5,
    portalX: -6.0,
    tdcX: -13.5,
    benchX: -7.8,
    cycleSec: 51.0,
    hasBodyScanner: true,
  },
  {
    laneIdx: 2,
    label: 'LANE 3 · STANDARD',
    isPreCheck: false,
    xrayX: 6.0,
    portalX: 9.5,
    tdcX: 13.5,
    benchX: 7.8,
    cycleSec: 39.0,
    hasBodyScanner: false,
  },
  {
    laneIdx: 3,
    label: 'LANE 4 · TSA PreCheck',
    isPreCheck: true,
    xrayX: 17.5,
    portalX: 21.0,
    tdcX: 13.5,
    benchX: 19.2,
    cycleSec: 31.0,
    hasBodyScanner: false,
  },
];

interface SecurityTraveler {
  laneIdx: number;
  slotIdx: number;
  root: THREE.Group;
  avatarRoot: THREE.Object3D;
  rig: HumanRigController;
  personality: PersonPersonalityProfile;
  bag: THREE.Group | null;
  tray: THREE.Group | null;
  /** Whether this passenger slot triggers a realistic brief secondary handheld-wand check! */
  secondaryFlag: boolean;
  phaseOffset: number;
}

interface SecurityOfficer {
  role: 'police_overwatch' | 'tdc' | 'xray_op' | 'ait_wand';
  laneIdx: number;
  root: THREE.Group;
  avatarRoot: THREE.Object3D;
  rig: HumanRigController;
  personality: PersonPersonalityProfile;
  baseX: number;
  baseZ: number;
  baseYaw: number;
  wandMesh?: THREE.Mesh;
}

interface BodyScannerFx {
  laneIdx: number;
  sweepPivot: THREE.Group;
  ringMat: THREE.MeshBasicMaterial;
}

interface MetalDetectorFx {
  laneIdx: number;
  ledMat: THREE.MeshBasicMaterial;
}

export interface AirportSecuritySystem {
  group: THREE.Group;
  attachProps: (propsMap: Map<InteriorPropKind, THREE.Group>) => void;
  attachNpcs: (
    clonePedestrian: (variantIndex: number, uniform?: NpcUniformKind) => ClonedPerson | null,
  ) => void;
  update: (elapsed: number, dt: number, visible: boolean) => void;
}

function createWaitTimeSignTexture(waitStdMin: number, waitPreMin: number, clockSec: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 192;
  const ctx = c.getContext('2d')!;
  drawWaitTimeSign(ctx, c.width, c.height, waitStdMin, waitPreMin, clockSec);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function drawWaitTimeSign(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  waitStdMin: number,
  waitPreMin: number,
  tick: number,
): void {
  ctx.fillStyle = '#09172b';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#1462b8';
  ctx.fillRect(0, 0, w, 52);
  ctx.strokeStyle = '#36d6ff';
  ctx.lineWidth = 4;
  ctx.strokeRect(3, 3, w - 6, h - 6);

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 30px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('TSA SECURITY CHECKPOINT  ·  ID & BOARDING PASS REQUIRED', w * 0.5, 27);

  // Left box: Standard Screening Lanes 1-3
  ctx.fillStyle = '#10243d';
  ctx.fillRect(22, 66, 470, 108);
  ctx.fillStyle = '#ffcf48';
  ctx.font = '900 24px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('STANDARD SCREENING (LANES 1–3)', 40, 96);
  ctx.fillStyle = '#38f29c';
  ctx.font = '900 34px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText(`EST. WAIT: ${waitStdMin} MIN`, 40, 142);

  // Right box: TSA PreCheck Lane 4
  ctx.fillStyle = '#0f2d28';
  ctx.fillRect(532, 66, 470, 108);
  ctx.fillStyle = '#38f29c';
  ctx.font = '900 24px system-ui, sans-serif';
  ctx.fillText('TSA PreCheck® / PRIORITY (LANE 4)', 550, 96);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 34px ui-monospace, SFMono-Regular, monospace';
  const dot = tick % 2 === 0 ? '● ' : '○ ';
  ctx.fillText(`${dot}WAIT: ${waitPreMin} MIN`, 550, 142);
}

/**
 * Full High-Quality Level 2 TSA Security Screening Simulation:
 *  - Frosted security glass partition barriers separating landside queues from airside screening
 *  - 2 Uniformed Airport Police Officers (`uniform: 'police'`) on active checkpoint overwatch
 *  - 6 Uniformed TSA Security Officers (2 TDC ID checkers, 2 X-Ray monitor operators, 2 AIT wand screeners)
 *  - 20 Individualized Travelers (distinct gaits, speeds, mocap walk clips & impatient/calm/phone/tired mannerisms!)
 *    moving end-to-end through: Serpentine Queue -> TDC ID Check -> Two-Hand Bag/Tray Divestiture ->
 *    Live X-Ray Belt Screening -> Hands-Up Millimeter-Wave AIT Scan / Metal Detector -> Occasional Wand Check ->
 *    Two-Hand Bag Retrieval -> Recomposition Bench -> Airside Concourse!
 */
export function createAirportSecuritySystem(floor1Y: number): AirportSecuritySystem {
  const group = new THREE.Group();
  const travelers: SecurityTraveler[] = [];
  const officers: SecurityOfficer[] = [];
  const bodyScannerFx: BodyScannerFx[] = [];
  const metalDetectorFx: MetalDetectorFx[] = [];
  let loadedPropsMap: Map<InteriorPropKind, THREE.Group> | null = null;

  // ── 1. ARCHITECTURAL FROSTED-GLASS SECURITY BARRIER WALLS (Preventing bypassing lanes!) ──
  const postMat = new THREE.MeshStandardMaterial({ color: 0xbac4d0, roughness: 0.28, metalness: 0.82 });
  const baseTrimMat = new THREE.MeshStandardMaterial({ color: 0x152438, roughness: 0.45, metalness: 0.35 });
  const glassBarrierMat = new THREE.MeshStandardMaterial({
    color: 0xaad4ee,
    roughness: 0.16,
    metalness: 0.10,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  });

  // Security divider barrier segments along Z = +3.5 sealing EVERY gap between the 4 screening lanes
  // so nobody can bypass X-Ray / Body Scanner / Metal Detector screening!
  for (const [x0, x1] of TSA_BARRIER_SEGMENTS) {
    const segW = x1 - x0;
    const midX = (x0 + x1) * 0.5;
    const kick = new THREE.Mesh(new THREE.BoxGeometry(segW, 0.24, 0.14), baseTrimMat);
    kick.position.set(midX, floor1Y + 0.12, 3.5);
    const glass = new THREE.Mesh(new THREE.BoxGeometry(Math.max(0.1, segW - 0.08), 1.88, 0.04), glassBarrierMat);
    glass.position.set(midX, floor1Y + 1.18, 3.5);
    const topRail = new THREE.Mesh(new THREE.BoxGeometry(segW, 0.06, 0.09), postMat);
    topRail.position.set(midX, floor1Y + 2.14, 3.5);
    group.add(kick, glass, topRail);
    for (const px of [x0 + 0.05, x1 - 0.05]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.04, 2.16, 8), postMat);
      post.position.set(px, floor1Y + 1.08, 3.5);
      group.add(post);
    }
  }

  // Central Airport Police / TSA Security Checkpoint header plaque mounted on the center glass wall (x=0, z=3.5)
  const badgeCanvas = document.createElement('canvas');
  badgeCanvas.width = 512;
  badgeCanvas.height = 128;
  const bCtx = badgeCanvas.getContext('2d')!;
  bCtx.fillStyle = '#0c1c32';
  bCtx.fillRect(0, 0, 512, 128);
  bCtx.strokeStyle = '#ffd046';
  bCtx.lineWidth = 6;
  bCtx.strokeRect(4, 4, 504, 120);
  bCtx.fillStyle = '#ffd046';
  bCtx.font = '900 24px system-ui, sans-serif';
  bCtx.textAlign = 'center';
  bCtx.textBaseline = 'middle';
  bCtx.fillText('SOL COAST AIRPORT POLICE · TSA', 256, 44, 468);
  bCtx.fillStyle = '#e8f4ff';
  bCtx.font = '700 20px system-ui, sans-serif';
  bCtx.fillText('SCREENING REQUIRED · DO NOT BYPASS', 256, 88, 468);
  const badgeTex = new THREE.CanvasTexture(badgeCanvas);
  badgeTex.colorSpace = THREE.SRGBColorSpace;
  const badgeMat = new THREE.MeshBasicMaterial({ map: badgeTex });
  const badgeFront = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 0.70), badgeMat);
  badgeFront.position.set(0, floor1Y + 1.55, 3.56);
  const badgeBack = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 0.70), badgeMat);
  badgeBack.position.set(0, floor1Y + 1.55, 3.44);
  badgeBack.rotation.y = Math.PI;
  group.add(badgeFront, badgeBack);

  // Live Overhead TSA Wait-Time & Lane Status Sign mounted cleanly on ceiling suspension rods (z = +9.8)!
  const signCanvas = document.createElement('canvas');
  signCanvas.width = 1024;
  signCanvas.height = 192;
  const signCtx = signCanvas.getContext('2d')!;
  const signTex = createWaitTimeSignTexture(4, 1, 0);
  const signMat = new THREE.MeshBasicMaterial({ map: signTex });
  const signY = floor1Y + 4.55;
  const signZ = 9.8;
  const signFrame = new THREE.Mesh(new THREE.BoxGeometry(7.36, 1.46, 0.14), baseTrimMat);
  signFrame.position.set(0, signY, signZ);
  const signFront = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 1.35), signMat);
  signFront.position.set(0, signY, signZ + 0.08);
  const signBack = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 1.35), signMat);
  signBack.position.set(0, signY, signZ - 0.08);
  signBack.rotation.y = Math.PI;
  for (const rx of [-2.8, 2.8]) {
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 1.0, 8), postMat);
    rod.position.set(rx, floor1Y + 5.72, signZ);
    group.add(rod);
  }
  group.add(signFrame, signFront, signBack);
  let lastSignTick = -1;

  // ── 2. LIVE SCANNER FX (Sweeping Millimeter-Wave Antenna Arc + Status Rings & Metal Detector LEDs!) ──
  const sweepBarMat = new THREE.MeshBasicMaterial({ color: 0x32f0ff });
  for (const lane of TSA_SECURITY_LANES) {
    if (lane.hasBodyScanner) {
      const sweepPivot = new THREE.Group();
      sweepPivot.position.set(lane.portalX, floor1Y + 1.18, 3.5);
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.035, 1.85, 0.05), sweepBarMat);
      bar.position.set(0.66, 0, 0);
      sweepPivot.add(bar);
      group.add(sweepPivot);

      const ringMat = new THREE.MeshBasicMaterial({ color: 0x24e87c });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.86, 0.032, 8, 28), ringMat);
      ring.rotation.x = Math.PI * 0.5;
      ring.position.set(lane.portalX, floor1Y + 2.24, 3.5);
      group.add(ring);
      bodyScannerFx.push({ laneIdx: lane.laneIdx, sweepPivot, ringMat });
    } else {
      const ledMat = new THREE.MeshBasicMaterial({ color: 0x24e87c });
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.10, 0.06), ledMat);
      led.position.set(lane.portalX, floor1Y + 2.26, 3.90);
      group.add(led);
      metalDetectorFx.push({ laneIdx: lane.laneIdx, ledMat });
    }
  }

  const attachProps = (propsMap: Map<InteriorPropKind, THREE.Group>) => {
    loadedPropsMap = propsMap;
    const traySrc = propsMap.get('airport_tsa_tray') ?? null;
    for (const tr of travelers) {
      if (!tr.bag) {
        const bag = createVariedLuggageMesh(propsMap, `tsa-l${tr.laneIdx}-s${tr.slotIdx}`, true);
        if (bag) {
          bag.visible = false;
          group.add(bag);
          tr.bag = bag;
        }
      }
      if (!tr.tray && traySrc) {
        const tray = traySrc.clone(true);
        tray.visible = false;
        group.add(tray);
        tr.tray = tray;
      }
    }
  };

  const attachNpcs = (
    clonePedestrian: (variantIndex: number, uniform?: NpcUniformKind) => ClonedPerson | null,
  ) => {
    const wandGeo = new THREE.BoxGeometry(0.045, 0.045, 0.34);
    const wandMat = new THREE.MeshStandardMaterial({ color: 0x161a22, roughness: 0.4, metalness: 0.5 });

    // A. Spawn 2 Armed Uniformed Airport Police Officers (`uniform: 'police'`) + 6 TSA Screening Officers!
    const officerDefs: {
      role: SecurityOfficer['role'];
      laneIdx: number;
      uniform: NpcUniformKind;
      variant: number;
      x: number;
      z: number;
      yaw: number;
    }[] = [
      // 2 Airport Police Officers on high-visibility checkpoint overwatch (flanking the central police barrier!)
      { role: 'police_overwatch', laneIdx: -1, uniform: 'police',   variant: 0, x: -2.3,  z: 7.4, yaw: Math.PI },
      { role: 'police_overwatch', laneIdx: -1, uniform: 'police',   variant: 2, x:  2.3,  z: -1.4, yaw: 0 },
      // 2 Travel Document Checker (TDC) Officers in navy TSA-style uniforms behind glass-shielded ID-check podiums
      { role: 'tdc',              laneIdx: 0,  uniform: 'police',   variant: 1, x: -13.5, z: 7.9, yaw: Math.PI },
      { role: 'tdc',              laneIdx: 2,  uniform: 'police',   variant: 3, x:  13.5, z: 7.9, yaw: Math.PI },
      // 2 X-Ray Operator Officers watching the dual-energy cyan X-Ray screens
      { role: 'xray_op',          laneIdx: 0,  uniform: 'security', variant: 4, x: -22.2, z: 3.1, yaw: -Math.PI * 0.5 },
      { role: 'xray_op',          laneIdx: 3,  uniform: 'security', variant: 5, x:  16.2, z: 3.1, yaw: -Math.PI * 0.5 },
      // 2 Millimeter-Wave AIT Scanner / Secondary Wand Officers in navy uniforms beside Lanes 1 & 2 body scanners!
      { role: 'ait_wand',         laneIdx: 0,  uniform: 'police',   variant: 2, x: -15.9, z: 2.3, yaw: Math.PI * 0.5 },
      { role: 'ait_wand',         laneIdx: 1,  uniform: 'police',   variant: 0, x:  -4.4, z: 2.3, yaw: Math.PI * 0.5 },
    ];

    for (let oi = 0; oi < officerDefs.length; oi++) {
      const od = officerDefs[oi];
      const cloned = clonePedestrian(od.variant, od.uniform);
      if (!cloned) continue;
      cloned.scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.castShadow = false;
          obj.receiveShadow = false;
        }
      });
      const oRoot = new THREE.Group();
      oRoot.add(cloned.scene);
      oRoot.position.set(od.x, floor1Y, od.z);
      oRoot.rotation.y = od.yaw;
      // Officers maintain alert, authoritative posture (never tourist ceiling-gazing or tired slouching!)
      const baseProf = createPersonPersonality(500 + oi * 19);
      const personality: PersonPersonalityProfile = {
        ...baseProf,
        kind: oi % 2 === 0 ? 'calm' : 'brisk_business',
        leanBias: -0.02,
      };
      const rig = createHumanRigController(cloned.scene, cloned.animations, personality.walkClip);
      rig.update(0.016, 0, false, true, oi * 1.1);
      group.add(oRoot);

      let wandMesh: THREE.Mesh | undefined;
      if (od.role === 'ait_wand') {
        const rHand = cloned.scene.getObjectByName('RightHand');
        wandMesh = new THREE.Mesh(wandGeo, wandMat);
        wandMesh.position.set(0, 0.14, 0.04);
        wandMesh.visible = false;
        if (rHand) rHand.add(wandMesh);
      }

      officers.push({
        role: od.role,
        laneIdx: od.laneIdx,
        root: oRoot,
        avatarRoot: cloned.scene,
        rig,
        personality,
        baseX: od.x,
        baseZ: od.z,
        baseYaw: od.yaw,
        wandMesh,
      });
    }

    // B. Spawn 20 Individualized TSA Travelers (5 staggered slots per lane × 4 lanes!)
    const traySrc = loadedPropsMap?.get('airport_tsa_tray') ?? null;
    for (let li = 0; li < TSA_SECURITY_LANES.length; li++) {
      for (let si = 0; si < 5; si++) {
        const seed = li * 41 + si * 11 + 7;
        const personality = createPersonPersonality(seed);
        const variant = (li * 5 + si * 2) % 6;
        const cloned = clonePedestrian(variant);
        if (!cloned) continue;
        cloned.scene.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.castShadow = false;
            obj.receiveShadow = false;
          }
        });
        const pRoot = new THREE.Group();
        pRoot.scale.setScalar(personality.heightScale);
        pRoot.add(cloned.scene);
        const rig = createHumanRigController(cloned.scene, cloned.animations, personality.walkClip);
        rig.update(0.016, 0, false, true, seed * 0.4);
        group.add(pRoot);

        // Keep bag & tray as siblings in `group` so they can move independently down the X-Ray belt!
        const bag = loadedPropsMap
          ? createVariedLuggageMesh(loadedPropsMap, `tsa-l${li}-s${si}`, true)
          : null;
        if (bag) group.add(bag);

        const tray = traySrc ? traySrc.clone(true) : null;
        if (tray) group.add(tray);

        travelers.push({
          laneIdx: li,
          slotIdx: si,
          root: pRoot,
          avatarRoot: cloned.scene,
          rig,
          personality,
          bag,
          tray,
          secondaryFlag: li < 2 && si === 2, // Realistic occasional secondary wand screening on Standard Lanes 1 & 2!
          phaseOffset: (si / 5.0 + li * 0.13) % 1.0,
        });
      }
    }
    update(0, 0.016, true);
  };

  const faceDir = (dx: number, dz: number) => Math.atan2(-dx, -dz);
  const _xferFrom = new THREE.Vector3();
  const _xferTo = new THREE.Vector3();

  const update = (elapsed: number, dt: number, visible: boolean) => {
    group.visible = visible;
    if (!visible) return;
    const safeDt = Math.min(0.05, Math.max(0.004, dt));

    // Update overhead TSA Wait-Time sign every ~2s
    const tick = Math.floor(elapsed * 0.5);
    if (tick !== lastSignTick) {
      lastSignTick = tick;
      const waitStd = 3 + (Math.floor(elapsed / 45) % 4); // fluctuates naturally 3–6 min!
      const waitPre = 1 + (Math.floor(elapsed / 70) % 2); // 1–2 min!
      drawWaitTimeSign(signCtx, signCanvas.width, signCanvas.height, waitStd, waitPre, tick);
      signTex.image = signCanvas;
      signTex.needsUpdate = true;
    }

    // Track per-lane active states so scanners, status rings, and TSA officers react causally to real travelers!
    const laneScanState: ('idle' | 'scanning' | 'clear' | 'secondary')[] = ['idle', 'idle', 'idle', 'idle'];
    const laneScanProg: number[] = [0, 0, 0, 0];
    const tdcBusy: [boolean, boolean] = [false, false];

    for (let i = 0; i < travelers.length; i++) {
      const tr = travelers[i];
      const lane = TSA_SECURITY_LANES[tr.laneIdx];
      const u = ((elapsed / lane.cycleSec) + tr.phaseOffset) % 1.0;
      const seed = tr.laneIdx * 13 + tr.slotIdx;
      const p = tr.personality;

      // Exact milestone progression through all 8 real TSA checkpoint stages:
      //   0.00..0.22: Serpentine Queue (stanchion switchback z=+13.6 -> +9.7)
      //   0.22..0.30: TDC ID & Boarding Pass Verification (z=+9.6, presenting ID to officer)
      //   0.30..0.42: Divestiture — Lift bag + push packed gray tray onto X-Ray belt (z=+6.1)
      //   0.42..0.58: Walk into AIT Body Scanner (hands-up!) OR Metal Detector (z=+3.5) while bag rides X-Ray!
      //   0.58..0.67: Secondary Wand Check (if flagged) OR walk to X-Ray exit roller (z=+1.9 -> +0.8)
      //   0.67..0.77: Two-hand lift bag back off X-Ray exit rollers onto floor (z=+0.8)
      //   0.77..0.85: Brief recomposition pause by shoe-tying bench (z=-2.2)
      //   0.85..1.00: Wheel suitcase forward airside out into the Grand Food Court (z=-2.2 -> -5.8)!

      if (u < 0.22) {
        // STAGE 1: Serpentine Queue shuffling stop-and-go toward the TDC ID Podium
        const q = u / 0.22;
        const laneMidX = (lane.xrayX + lane.portalX) * 0.5;
        const startX = laneMidX + (tr.slotIdx % 2 === 0 ? -1.4 : 1.4);
        const startZ = 13.6;
        const endX = lane.tdcX + (lane.laneIdx % 2 === 0 ? -0.45 : 0.45);
        const endZ = 9.75;
        const stopGo = Math.sin(q * Math.PI * 5 + seed);
        const moving = stopGo > -0.25;
        const px = startX + (endX - startX) * q + Math.sin(q * Math.PI * 2 + seed) * 0.35;
        const pz = startZ + (endZ - startZ) * q;

        tr.root.position.set(px, floor1Y, pz);
        tr.root.rotation.y = faceDir(endX - startX, endZ - startZ);
        tr.rig.update(safeDt, moving ? 1.15 * p.speedMul : 0, false, true, elapsed + seed);
        applyPersonMannerismPose(tr.avatarRoot, p, moving, elapsed, true);
        if (tr.bag) {
          tr.bag.visible = true;
          applyLuggagePullPose(tr.avatarRoot, tr.bag, moving, elapsed + seed, true);
        }
        if (tr.tray) tr.tray.visible = false;
      } else if (u < 0.30) {
        // STAGE 2: TDC Podium ID & Boarding Pass Verification
        const idP = (u - 0.22) / 0.08;
        const tx = lane.tdcX + (lane.laneIdx % 2 === 0 ? -0.35 : 0.35);
        const tz = 9.55;
        tdcBusy[lane.tdcX < 0 ? 0 : 1] = true;

        tr.root.position.set(tx, floor1Y, tz);
        tr.root.rotation.y = 0; // Face -Z directly at TDC Officer behind acrylic shield!
        tr.rig.update(safeDt, 0, false, true, elapsed + seed);
        if (idP > 0.15 && idP < 0.85) {
          applySecurityGesturePose(tr.avatarRoot, 'present_id', elapsed, Math.sin(((idP - 0.15) / 0.70) * Math.PI));
        } else {
          applyPersonMannerismPose(tr.avatarRoot, p, false, elapsed, true);
        }
        if (tr.bag) {
          tr.bag.visible = true;
          applyLuggagePullPose(tr.avatarRoot, tr.bag, false, elapsed + seed, true);
        }
        if (tr.tray) tr.tray.visible = false;
      } else if (u < 0.42) {
        // STAGE 3: Walk to X-Ray Intake Table & Load Suitcase + Gray Bin onto X-Ray Belt!
        const divP = (u - 0.30) / 0.12;
        const fromX = lane.tdcX + (lane.laneIdx % 2 === 0 ? -0.35 : 0.35);
        const loadSideSign = lane.portalX > lane.xrayX ? 1 : -1;
        const standX = lane.xrayX + loadSideSign * 1.15;
        const standZ = 5.65;

        if (divP < 0.45) {
          const w = divP / 0.45;
          const px = fromX + (standX - fromX) * w;
          const pz = 9.55 + (standZ - 9.55) * w;
          tr.root.position.set(px, floor1Y, pz);
          tr.root.rotation.y = faceDir(standX - fromX, standZ - 9.55);
          tr.rig.update(safeDt, 1.85 * p.speedMul, false, true, elapsed + seed);
          applyPersonMannerismPose(tr.avatarRoot, p, true, elapsed, true);
          if (tr.bag) {
            tr.bag.visible = true;
            applyLuggagePullPose(tr.avatarRoot, tr.bag, true, elapsed + seed, true);
          }
          if (tr.tray) tr.tray.visible = false;
        } else {
          // Two-hand biomechanical lift of carry-on suitcase onto X-Ray intake rollers!
          const lp = (divP - 0.45) / 0.55;
          tr.root.position.set(standX, floor1Y, standZ);
          tr.root.rotation.y = loadSideSign > 0 ? Math.PI * 0.5 : -Math.PI * 0.5; // Face X-Ray belt!
          tr.rig.update(safeDt, 0, false, true, elapsed + seed);
          _xferFrom.set(standX - loadSideSign * 0.32, floor1Y, standZ + 0.18);
          _xferTo.set(lane.xrayX, floor1Y + 0.88, 5.55);
          applyLuggageTransferPose(tr.avatarRoot, tr.bag, {
            progress: lp,
            fromPos: _xferFrom,
            toPos: _xferTo,
            fromPitch: 0,
            toPitch: Math.PI * 0.5,
            fromYaw: 0,
            toYaw: 0,
            carryHeight: 0.94,
            carryForward: 0.34,
            liftClearance: 0.10,
          });
          if (tr.tray) {
            tr.tray.visible = lp > 0.35;
            tr.tray.position.set(lane.xrayX, floor1Y + 0.87, 5.05);
            tr.tray.rotation.set(0, 0, 0);
          }
        }
      } else if (u < 0.67) {
        // STAGE 4 & 5: Bag & Gray Tray ride straight through lead-curtained X-Ray Tunnel (z = +5.55 -> +1.35)
        //              while Traveler passes through Millimeter-Wave Body Scanner (HANDS UP!) or Metal Detector!
        const beltP = Math.min(1, (u - 0.42) / 0.25);
        if (tr.bag) {
          tr.bag.visible = true;
          tr.bag.position.set(lane.xrayX, floor1Y + 0.90, 5.55 - beltP * 4.20);
          tr.bag.rotation.set(Math.PI * 0.5, 0, 0, 'YXZ');
        }
        if (tr.tray) {
          tr.tray.visible = true;
          tr.tray.position.set(lane.xrayX, floor1Y + 0.87, 5.05 - beltP * 4.25);
          tr.tray.rotation.set(0, 0, 0);
        }

        const loadSideSign = lane.portalX > lane.xrayX ? 1 : -1;
        const startX = lane.xrayX + loadSideSign * 1.15;

        if (lane.hasBodyScanner) {
          // Standard Millimeter-Wave AIT Body Scanner sequence:
          //   0.42..0.47: Walk onto yellow footprint pads inside translucent glass chamber (z = 3.5)
          //   0.47..0.57: HANDS RAISED OVER HEAD (`applyBodyScannerPose`) while millimeter-wave mast sweeps!
          //   0.57..0.67: Exit chamber — if `secondaryFlag`, brief wand sweep by officer at z=2.1; else walk to rollers!
          if (u < 0.47) {
            const w = (u - 0.42) / 0.05;
            // Two-step clean entry: slide over to portal centerline before stepping straight into glass chamber!
            let px: number;
            let pz: number;
            if (w < 0.52) {
              const s = w / 0.52;
              px = startX + (lane.portalX - startX) * s;
              pz = 5.65 + (4.75 - 5.65) * s;
              tr.root.rotation.y = faceDir(lane.portalX - startX, 4.75 - 5.65);
            } else {
              const s = (w - 0.52) / 0.48;
              px = lane.portalX;
              pz = 4.75 + (3.5 - 4.75) * s;
              tr.root.rotation.y = 0;
            }
            tr.root.position.set(px, floor1Y, pz);
            tr.rig.update(safeDt, 1.7 * p.speedMul, false, true, elapsed + seed);
            applyPersonMannerismPose(tr.avatarRoot, p, true, elapsed, false);
          } else if (u < 0.57) {
            const sp = (u - 0.47) / 0.10;
            const raiseW = sp < 0.18 ? sp / 0.18 : sp > 0.84 ? (1 - sp) / 0.16 : 1.0;
            tr.root.position.set(lane.portalX, floor1Y + 0.08, 3.5);
            tr.root.rotation.y = 0; // Face forward (-Z) standing squarely on the yellow footprint decals!
            tr.rig.update(safeDt, 0, false, true, elapsed + seed);
            applyBodyScannerPose(tr.avatarRoot, raiseW);
            laneScanState[tr.laneIdx] = sp > 0.80 ? (tr.secondaryFlag ? 'secondary' : 'clear') : 'scanning';
            laneScanProg[tr.laneIdx] = sp;
          } else if (tr.secondaryFlag && u < 0.65) {
            // Secondary handheld-wand screening right outside the scanner exit with TSA Officer!
            const wp = (u - 0.57) / 0.08;
            tr.root.position.set(lane.portalX, floor1Y, 2.15);
            tr.root.rotation.y = -Math.PI * 0.5; // Face East toward TSA wand officer!
            tr.rig.update(safeDt, 0, false, true, elapsed + seed);
            applyBodyScannerPose(tr.avatarRoot, 0.48 * Math.sin(wp * Math.PI));
            laneScanState[tr.laneIdx] = 'secondary';
          } else {
            const w = (u - (tr.secondaryFlag ? 0.65 : 0.57)) / (tr.secondaryFlag ? 0.02 : 0.10);
            const clW = Math.max(0, Math.min(1, w));
            let px: number;
            let pz: number;
            if (!tr.secondaryFlag && clW < 0.42) {
              const s = clW / 0.42;
              px = lane.portalX;
              pz = 3.5 + (2.30 - 3.5) * s;
              tr.root.rotation.y = 0;
            } else {
              const s = tr.secondaryFlag ? clW : (clW - 0.42) / 0.58;
              const exitZ = tr.secondaryFlag ? 2.15 : 2.30;
              px = lane.portalX + (startX - lane.portalX) * s;
              pz = exitZ + (1.25 - exitZ) * s;
              tr.root.rotation.y = faceDir(startX - lane.portalX, 1.25 - exitZ);
            }
            tr.root.position.set(px, floor1Y, pz);
            tr.rig.update(safeDt, 1.75 * p.speedMul, false, true, elapsed + seed);
            applyPersonMannerismPose(tr.avatarRoot, p, true, elapsed, false);
          }
        } else {
          // TSA PreCheck / Metal Detector lane: crisp straight walk-through (green LED flash!)
          const w = (u - 0.42) / 0.25;
          let px: number;
          let pz: number;
          if (w < 0.26) {
            const s = w / 0.26;
            px = startX + (lane.portalX - startX) * s;
            pz = 5.65 + (4.75 - 5.65) * s;
            tr.root.rotation.y = faceDir(lane.portalX - startX, 4.75 - 5.65);
          } else if (w < 0.72) {
            const s = (w - 0.26) / 0.46;
            px = lane.portalX;
            pz = 4.75 + (2.15 - 4.75) * s;
            tr.root.rotation.y = 0;
          } else {
            const s = (w - 0.72) / 0.28;
            px = lane.portalX + (startX - lane.portalX) * s;
            pz = 2.15 + (1.25 - 2.15) * s;
            tr.root.rotation.y = faceDir(startX - lane.portalX, 1.25 - 2.15);
          }
          if (Math.abs(pz - 3.5) < 1.1) laneScanState[tr.laneIdx] = 'clear';
          tr.root.position.set(px, floor1Y, pz);
          tr.rig.update(safeDt, 1.95 * p.speedMul, false, true, elapsed + seed);
          applyPersonMannerismPose(tr.avatarRoot, p, true, elapsed, false);
        }
      } else if (u < 0.77) {
        // STAGE 6: Two-Hand Bag Retrieval off X-Ray Exit Rollers back onto Marble Floor!
        const rp = (u - 0.67) / 0.10;
        const loadSideSign = lane.portalX > lane.xrayX ? 1 : -1;
        const standX = lane.xrayX + loadSideSign * 1.15;
        const standZ = 1.25;

        tr.root.position.set(standX, floor1Y, standZ);
        tr.root.rotation.y = loadSideSign > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
        tr.rig.update(safeDt, 0, false, true, elapsed + seed);
        _xferFrom.set(lane.xrayX, floor1Y + 0.90, 1.35);
        _xferTo.set(standX - loadSideSign * 0.30, floor1Y, standZ - 0.18);
        applyLuggageTransferPose(tr.avatarRoot, tr.bag, {
          progress: rp,
          fromPos: _xferFrom,
          toPos: _xferTo,
          fromPitch: Math.PI * 0.5,
          toPitch: 0,
          fromYaw: 0,
          toYaw: 0,
          carryHeight: 0.90,
          carryForward: 0.34,
          liftClearance: 0.08,
        });
        if (tr.tray) {
          tr.tray.visible = rp < 0.65;
          tr.tray.position.set(lane.xrayX, floor1Y + 0.87, 0.80);
        }
      } else if (u < 0.85) {
        // STAGE 7: Brief Recomposition Pause near Shoe-Tying Bench (impatient folks hurry right past!)
        const bp = (u - 0.77) / 0.08;
        const loadSideSign = lane.portalX > lane.xrayX ? 1 : -1;
        const startX = lane.xrayX + loadSideSign * 1.15;
        const pauseX = lane.benchX + (tr.slotIdx % 2 === 0 ? -0.6 : 0.6);
        const pauseZ = -2.35;
        const walking = bp < 0.45 || p.kind === 'impatient' || p.kind === 'brisk_business';
        const moveP = p.kind === 'impatient' || p.kind === 'brisk_business' ? bp : Math.min(1, bp / 0.45);
        const px = startX + (pauseX - startX) * moveP;
        const pz = 1.25 + (pauseZ - 1.25) * moveP;

        tr.root.position.set(px, floor1Y, pz);
        tr.root.rotation.y = faceDir(pauseX - startX, pauseZ - 1.25);
        tr.rig.update(safeDt, walking ? 1.8 * p.speedMul : 0, false, true, elapsed + seed);
        applyPersonMannerismPose(tr.avatarRoot, p, walking, elapsed, true);
        if (tr.bag) {
          tr.bag.visible = true;
          applyLuggagePullPose(tr.avatarRoot, tr.bag, walking, elapsed + seed, true);
        }
        if (tr.tray) tr.tray.visible = false;
      } else {
        // STAGE 8: Clear Airside! Wheel suitcase through the open concourse doorways into the Grand Food Court!
        const ep = (u - 0.85) / 0.15;
        const startX = lane.benchX + (tr.slotIdx % 2 === 0 ? -0.6 : 0.6);
        const portalTargetX = lane.portalX < 0 ? -12.0 + (tr.slotIdx - 2) * 0.65 : 12.0 + (tr.slotIdx - 2) * 0.65;
        const px = startX + (portalTargetX - startX) * ep;
        const pz = -2.35 + (-5.95 - -2.35) * ep;

        tr.root.position.set(px, floor1Y, pz);
        tr.root.rotation.y = faceDir(portalTargetX - startX, -5.95 - -2.35);
        tr.rig.update(safeDt, 2.0 * p.speedMul, false, true, elapsed + seed);
        applyPersonMannerismPose(tr.avatarRoot, p, true, elapsed, true);
        if (tr.bag) {
          tr.bag.visible = true;
          applyLuggagePullPose(tr.avatarRoot, tr.bag, true, elapsed + seed, true);
        }
        if (tr.tray) tr.tray.visible = false;
      }
    }

    // 3. Animate Body Scanner Sweeping Millimeter-Wave Bars & Status Ring Colors!
    for (const fx of bodyScannerFx) {
      const st = laneScanState[fx.laneIdx];
      if (st === 'scanning') {
        fx.sweepPivot.visible = true;
        fx.sweepPivot.rotation.y = -Math.PI * 0.45 + laneScanProg[fx.laneIdx] * Math.PI * 1.9;
        fx.ringMat.color.setHex(0xffb824); // Amber = active millimeter-wave scan!
      } else if (st === 'secondary') {
        fx.sweepPivot.visible = false;
        fx.ringMat.color.setHex(Math.floor(elapsed * 5) % 2 === 0 ? 0xff3b3b : 0x7a1212); // Flashing red = wand check!
      } else if (st === 'clear') {
        fx.sweepPivot.visible = false;
        fx.ringMat.color.setHex(0x28f288); // Bright emerald green = cleared!
      } else {
        fx.sweepPivot.visible = false;
        fx.ringMat.color.setHex(0x1f7ca8); // Calm standby cyan
      }
    }
    for (const fx of metalDetectorFx) {
      const st = laneScanState[fx.laneIdx];
      fx.ledMat.color.setHex(st === 'clear' ? 0x30ff90 : 0x168052);
    }

    // 4. Animate the 2 Airport Police Officers + 6 TSA Screening Officers!
    for (let oi = 0; oi < officers.length; oi++) {
      const o = officers[oi];
      o.rig.update(safeDt, 0, false, true, elapsed + oi * 1.3);
      if (o.wandMesh) o.wandMesh.visible = false;

      if (o.role === 'police_overwatch') {
        // Alert Airport Police overwatch: authoritative stance scanning the screening queues & airside exit
        o.root.rotation.y = o.baseYaw + Math.sin(elapsed * 0.55 + oi * 2.1) * 0.42;
        applyPersonMannerismPose(o.avatarRoot, o.personality, false, elapsed, false);
      } else if (o.role === 'tdc') {
        const busy = tdcBusy[o.laneIdx === 0 ? 0 : 1];
        o.root.rotation.y = o.baseYaw + Math.sin(elapsed * 0.9 + oi) * 0.16;
        if (busy) {
          applySecurityGesturePose(o.avatarRoot, 'officer_wave', elapsed, 0.72);
        } else {
          applyPersonMannerismPose(o.avatarRoot, o.personality, false, elapsed, false);
        }
      } else if (o.role === 'xray_op') {
        // Focused X-Ray operator leaning subtly toward glowing dual-energy monitor
        o.root.rotation.y = o.baseYaw + Math.sin(elapsed * 0.7 + oi) * 0.10;
        applyPersonMannerismPose(o.avatarRoot, o.personality, false, elapsed, false);
      } else if (o.role === 'ait_wand') {
        const st = laneScanState[o.laneIdx];
        if (st === 'secondary') {
          o.root.position.set(o.baseX - 0.55, floor1Y, 2.15);
          o.root.rotation.y = Math.PI * 0.5;
          if (o.wandMesh) o.wandMesh.visible = true;
          applySecurityGesturePose(o.avatarRoot, 'wand_sweep', elapsed, 0.95);
        } else if (st === 'clear') {
          o.root.position.set(o.baseX, floor1Y, o.baseZ);
          o.root.rotation.y = o.baseYaw;
          applySecurityGesturePose(o.avatarRoot, 'officer_wave', elapsed, 0.85);
        } else {
          o.root.position.set(o.baseX, floor1Y, o.baseZ);
          o.root.rotation.y = o.baseYaw + Math.sin(elapsed * 0.8 + oi) * 0.18;
          applyPersonMannerismPose(o.avatarRoot, o.personality, false, elapsed, false);
        }
      }
    }
  };

  return { group, attachProps, attachNpcs, update };
}
