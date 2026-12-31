import * as THREE from 'three';
import type { Uniform } from '../art/people';
import { createProp } from '../art/props';
import { CHROME, INK, pad } from '../art/props/core';
import { board, hanging } from '../art/roomSets';
import { model } from '../art/surfaces';
import {
  applyAnnoyedBehindPose,
  applyBodyScannerPose,
  applyLuggagePullPose,
  applyLuggageTransferPose,
  applyPersonMannerismPose,
  applyPhoneDistractedPose,
  applyPoliceStopPose,
  applySecurityGesturePose,
  applyStrollerPushPose,
  createPersonPersonality,
  type PersonPersonalityProfile,
} from '../entities/humanRig';
import { type Walker, createWalker } from '../entities/walker';
import { createVariedLuggageMesh, luggageTone } from './luggageVariety';
import type { PlayerFlightTicket } from './airportSimulation';
import {
  buildQueuePath,
  PedestrianQueueSim,
  type QueueAgentConfig,
  type QueueBehaviorKind,
} from './queueSimulation';

export interface DynamicSolidCircle {
  x: number;
  z: number;
  radius: number;
}

export interface SecurityBarrierBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  height: number;
}

interface SecurityLaneSpec {
  laneIdx: number;
  label: string;
  isPreCheck: boolean;
  xrayX: number;
  portalX: number;
  tdcX: number;
  benchX: number;
  cycleSec: number;
  hasBodyScanner: boolean;
}

/**
 * Wall-to-wall frosted-glass security divider segments along Z = +3.5 (Floor 1 TSA Checkpoint)
 * sealing EVERY bypass gap between the 4 screening portals!
 */
export const TSA_BARRIER_SEGMENTS: readonly [number, number][] = [
  [-35.6, -22.25],  // Far south perimeter glass barrier
  [-19.85, -18.42], // Infill between Lane 1 X-Ray & Body Scanner
  [-16.58, -10.75], // Divider between Lane 1 & Lane 2
  [-8.35, -6.92],   // Infill between Lane 2 X-Ray & Body Scanner
  [-5.08, 4.75],    // Central Airport Police / TSA Security Checkpoint barrier wall
  [7.15, 8.85],     // Infill between Lane 3 X-Ray & Metal Detector
  [10.15, 16.25],   // Divider between Lane 3 & Lane 4
  [18.65, 20.35],   // Infill between Lane 4 X-Ray & Metal Detector
  [21.65, 35.6],    // Far north perimeter glass barrier
];

/**
 * Continuous retractable-belt chrome stanchion rope barriers forming real zig-zag serpentine
 * TSA queues (Z = 7.2..13.8) AND International Passport Control queues (Z = -26.8..-24.8)!
 * Exported so both visual rails and solid Floor 1 colliders stay 100% synchronized!
 */
export const TSA_ROPE_BARRIERS: readonly SecurityBarrierBox[] = [
  // South Standard Lanes 1-2 serpentine stanchion maze (X: -25.2..-4.8, Z: 8.4..13.8)
  { minX: -25.2, maxX: -7.4,  minZ: 13.70, maxZ: 13.90, height: 1.0 },
  { minX: -22.6, maxX: -4.8,  minZ: 11.90, maxZ: 12.10, height: 1.0 },
  { minX: -25.2, maxX: -7.4,  minZ: 10.10, maxZ: 10.30, height: 1.0 },
  { minX: -25.2, maxX: -15.3, minZ: 8.30,  maxZ: 8.50,  height: 1.0 },
  { minX: -11.7, maxX: -4.8,  minZ: 8.30,  maxZ: 8.50,  height: 1.0 },
  { minX: -25.3, maxX: -25.1, minZ: 8.35,  maxZ: 13.85, height: 1.0 },
  { minX: -4.9,  maxX: -4.7,  minZ: 7.15,  maxZ: 13.85, height: 1.0 },

  // North Standard + PreCheck Lanes 3-4 serpentine stanchion maze (X: +4.8..+25.2, Z: 8.4..13.8)
  { minX: 7.4,  maxX: 25.2, minZ: 13.70, maxZ: 13.90, height: 1.0 },
  { minX: 4.8,  maxX: 22.6, minZ: 11.90, maxZ: 12.10, height: 1.0 },
  { minX: 7.4,  maxX: 25.2, minZ: 10.10, maxZ: 10.30, height: 1.0 },
  { minX: 4.8,  maxX: 11.7, minZ: 8.30,  maxZ: 8.50,  height: 1.0 },
  { minX: 15.3, maxX: 25.2, minZ: 8.30,  maxZ: 8.50,  height: 1.0 },
  { minX: 4.7,  maxX: 4.9,  minZ: 7.15,  maxZ: 13.85, height: 1.0 },
  { minX: 25.1, maxX: 25.3, minZ: 8.35,  maxZ: 13.85, height: 1.0 },

  // Central Airport Police "BOARDING PASS REQUIRED" rope gate sealing the center elevator lane!
  { minX: -4.8, maxX: 4.8,  minZ: 7.12,  maxZ: 7.32,  height: 1.0 },

  // Dedicated International Terminal Passport Control serpentine rope corrals (Z = -24.8 & -26.8)
  { minX: -33.6, maxX: -20.6, minZ: -24.90, maxZ: -24.70, height: 1.0 },
  { minX: -31.2, maxX: -18.2, minZ: -26.90, maxZ: -26.70, height: 1.0 },
  { minX: -33.7, maxX: -33.5, minZ: -29.80, maxZ: -24.75, height: 1.0 },
  { minX: -18.3, maxX: -18.1, minZ: -29.80, maxZ: -24.75, height: 1.0 },
];

/**
 * Frosted-glass International Border partitions sealing the International Terminal (Concourse B)
 * entrance at Z = -30.2 around the 3 CBP Passport Booths AND sealing the cross-pier connector at X = 0!
 */
export const INTERNATIONAL_PASSPORT_GLASS: readonly SecurityBarrierBox[] = [
  // Flanking walls between Concourse B portal edges & the 3 Passport Booths (leaving 1.4m pass-through slots!)
  { minX: -34.2, maxX: -32.2, minZ: -30.32, maxZ: -30.08, height: 2.3 },
  { minX: -28.6, maxX: -27.8, minZ: -30.32, maxZ: -30.08, height: 2.3 },
  { minX: -24.1, maxX: -23.3, minZ: -30.32, maxZ: -30.08, height: 2.3 },
  { minX: -19.6, maxX: -17.8, minZ: -30.32, maxZ: -30.08, height: 2.3 },
  // Cross-pier International Sterile Zone Glass Wall at X = 0 (prevents bypassing Passport Control from Domestic Pier!)
  { minX: -0.14, maxX: 0.14,  minZ: -44.2,  maxZ: -33.8,  height: 2.4 },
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

interface SecurityTraveler extends Walker {
  laneIdx: number;
  slotIdx: number;
  bag: THREE.Group | null;
  tray: THREE.Group | null;
  secondaryFlag: boolean;
  phaseOffset: number;
}

interface QueuedPersonVisual extends Walker {
  simKind: 'south_tsa' | 'north_tsa' | 'intl_passport';
  agentIdx: number;
  bag: THREE.Group | null;
  stroller: THREE.Group | null;
  phoneMesh: THREE.Group | null;
  isMomWithStroller: boolean;
  isKid: boolean;
  phase: number;
}

interface SecurityOfficer extends Walker {
  role: 'police_overwatch' | 'police_gate' | 'tdc' | 'xray_op' | 'ait_wand' | 'passport_officer' | 'police_intl';
  laneIdx: number;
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

export interface SecurityPlayerContext {
  x: number;
  z: number;
  floor: number;
  ticket: PlayerFlightTicket | null;
}

export interface AirportSecuritySystem {
  group: THREE.Group;
  update: (elapsed: number, dt: number, visible: boolean, playerCtx?: SecurityPlayerContext) => void;
  getDynamicSolidCircles: () => readonly DynamicSolidCircle[];
}

function drawWaitTimeSign(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  waitStdMin: number,
  waitPreMin: number,
  tick: number,
): void {
  ctx.fillStyle = '#163a52';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#1c5d7d';
  ctx.fillRect(0, 0, w, 52);

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 28px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('SECURITY  ·  HAVE YOUR BOARDING PASS READY', w * 0.5, 27, w - 28);

  ctx.fillStyle = '#1b4a68';
  ctx.fillRect(22, 66, 470, 108);
  ctx.fillStyle = '#ffd23f';
  ctx.font = '900 23px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('STANDARD & FAMILY LANES (1–3)', 40, 96);
  ctx.fillStyle = '#ff9d7d';
  ctx.font = '900 32px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText(`BUSY · WAIT: ${waitStdMin} MIN`, 40, 142);

  ctx.fillStyle = '#14624f';
  ctx.fillRect(532, 66, 470, 108);
  ctx.fillStyle = '#6cf5bd';
  ctx.font = '900 23px system-ui, sans-serif';
  ctx.fillText('PRIORITY LANE (4)', 550, 96);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 32px ui-monospace, SFMono-Regular, monospace';
  const dot = tick % 2 === 0 ? '● ' : '○ ';
  ctx.fillText(`${dot}WAIT: ${waitPreMin} MIN`, 550, 142);
}

/**
 * Full High-Density Level 2 TSA Security Checkpoint & Dedicated International Terminal Passport Control:
 *  - Continuous chrome retractable-belt rope corrals (solid!) across both TSA & Passport Control queues
 *  - Frosted-glass security partition walls sealing every gap + Cross-Pier International Sterile Wall
 *  - Bustling ~58-person crowd: Moms pushing real 3D Baby Strollers, Kids walking & fidgeting beside parents,
 *    overloaded luggage piles, dense zig-zag queues, 8-stage X-Ray / Body-Scanner / Wand travelers,
 *    and International travelers presenting passports at the 3 glass CBP booths!
 *  - Live Airport Police ticket enforcement (officers physically turn & hold up STOP hand when player lacks a ticket!)
 *  - Exports live solid circles for EVERY visible person & stroller so the player cannot run through people!
 */
export function createAirportSecuritySystem(floor1Y: number): AirportSecuritySystem {
  const group = new THREE.Group();
  const travelers: SecurityTraveler[] = [];
  const queuedVisuals: QueuedPersonVisual[] = [];
  const officers: SecurityOfficer[] = [];
  const bodyScannerFx: BodyScannerFx[] = [];
  const metalDetectorFx: MetalDetectorFx[] = [];
  const solidCircles: DynamicSolidCircle[] = [];

  // ── REAL HUMAN STOP-AND-GO SERPENTINE QUEUE PHYSICS SIMULATORS ──
  // Exact zig-zag polylines winding cleanly down every rope aisle & smoothly rounding every stanchion post!
  const southTsaPath = buildQueuePath(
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
  const northTsaPath = buildQueuePath(
    [
      { x: 6.1, z: 14.8 },
      { x: 6.1, z: 12.9 },
      { x: 23.9, z: 12.9 },
      { x: 23.9, z: 11.1 },
      { x: 6.1, z: 11.1 },
      { x: 6.1, z: 9.3 },
      { x: 13.5, z: 9.3 },
      { x: 13.5, z: 8.92 },
    ],
    0.58,
  );
  const intlPassportPath = buildQueuePath(
    [
      { x: -19.4, z: -23.2 },
      { x: -19.4, z: -25.8 },
      { x: -32.4, z: -25.8 },
      { x: -32.4, z: -27.9 },
      { x: -25.1, z: -27.9 },
      { x: -25.1, z: -29.25 },
    ],
    0.55,
  );

  // Realistic human mixes: attentive flyers, impatient commuters right behind phone-glued scrollers,
  // moms pushing baby strollers, and kids staying right beside their parent!
  const buildTsaQueueRoster = (baseSeed: number): QueueAgentConfig[] => {
    // Halved line length (8 primary travelers + 3 kids, down from 16 + 5): same
    // front-to-back behaviour mix over a shorter serpentine.
    const behaviors: QueueBehaviorKind[] = [
      'attentive',
      'impatient',
      'phone_glued',      // Distracted on phone -> opens realistic gap!
      'impatient',        // Right behind phone-scroller -> leans out & checks watch annoyed!
      'family_stroller',  // Mom pushing baby stroller!
      'calm',
      'phone_glued',      // Second phone-glued scroller further back!
      'attentive',
    ];
    const cfgs: QueueAgentConfig[] = behaviors.map((behavior, idx) => ({
      id: idx,
      behavior,
      seed: baseSeed + idx * 19,
    }));
    // 3 kids of varied ages traveling with parents & families!
    cfgs.push({ id: 100, behavior: 'kid', parentId: 1, lateralOffset: 0.34, seed: baseSeed + 501 });
    cfgs.push({ id: 101, behavior: 'kid', parentId: 4, lateralOffset: 0.36, seed: baseSeed + 502 });
    cfgs.push({ id: 102, behavior: 'kid', parentId: 6, lateralOffset: -0.34, seed: baseSeed + 503 });
    return cfgs;
  };

  const buildPassportQueueRoster = (): QueueAgentConfig[] => {
    // Halved line length (6 primary travelers + 2 kids, down from 11 + 3).
    const behaviors: QueueBehaviorKind[] = [
      'attentive',
      'calm',
      'phone_glued',      // Distracted on phone in Passport Control line!
      'impatient',        // Stuck right behind phone-scroller!
      'family_stroller',  // Mom with baby stroller!
      'attentive',
    ];
    const cfgs: QueueAgentConfig[] = behaviors.map((behavior, idx) => ({
      id: idx,
      behavior,
      seed: 2200 + idx * 23,
    }));
    // 2 kids of different ages queuing with families for International Concourse B!
    cfgs.push({ id: 200, behavior: 'kid', parentId: 1, lateralOffset: -0.34, seed: 2501 });
    cfgs.push({ id: 201, behavior: 'kid', parentId: 4, lateralOffset: 0.34, seed: 2502 });
    return cfgs;
  };

  const southQueueSim = new PedestrianQueueSim(southTsaPath, buildTsaQueueRoster(1100));
  const northQueueSim = new PedestrianQueueSim(northTsaPath, buildTsaQueueRoster(1500));
  const passportQueueSim = new PedestrianQueueSim(intlPassportPath, buildPassportQueueRoster());

  // Pre-warm all 3 real queue simulations by ~16s so genuine stop-and-go compression waves &
  // phone-distraction gaps are already happening organically the very moment you arrive on Level 2!
  for (let w = 0; w < 320; w++) {
    southQueueSim.step(0.05);
    northQueueSim.step(0.05);
    passportQueueSim.step(0.05);
  }

  // Glass walls, queue ropes and signs, all in one model.
  const NAVY = 0x1c5d7d, BLUE = 0x24557a, SUN = 0xffd23f, CORAL = 0xff7a5c, WHITE = 0xffffff, y = floor1Y;
  group.add(model((k) => {
    const wall = (x0: number, x1: number, z0: number, z1: number, height: number) => {
      const along = x1 - x0 >= z1 - z0, a = along ? x0 : z0, b = along ? x1 : z1, mid = along ? (z0 + z1) / 2 : (x0 + x1) / 2, n = Math.max(1, Math.round((b - a) / 2.4));
      const slab = (kit: typeof k.solid, u0: number, u1: number, half: number, v0: number, v1: number, color: number) => along ? kit.box(u0, y + v0, mid - half, u1, y + v1, mid + half, color) : kit.box(mid - half, y + v0, u0, mid + half, y + v1, u1, color);
      slab(k.solid, a, b, 0.07, 0, 0.22, NAVY);
      slab(k.solid, a, b, 0.05, height - 0.07, height, WHITE);
      slab(k.clear, a, b, 0.012, 0.22, height - 0.07, 0xcdeef5);
      for (const f of [-1, 1]) slab(k.solid, a, b, 0.016, 1.18 + f * 0.05, 1.21 + f * 0.05, f > 0 ? SUN : WHITE);
      for (let i = 0; i <= n; i++) { const u = Math.min(b - 0.04, Math.max(a + 0.04, a + ((b - a) * i) / n)); slab(k.glass, u - 0.03, u + 0.03, 0.045, 0.2, height, CHROME); }
    };
    for (const [x0, x1] of TSA_BARRIER_SEGMENTS) wall(x0, x1, 3.43, 3.57, 2.2);
    for (const g of INTERNATIONAL_PASSPORT_GLASS) wall(g.minX, g.maxX, g.minZ, g.maxZ, g.height);
    for (const r of TSA_ROPE_BARRIERS) {
      const dx = r.maxX - r.minX, dz = r.maxZ - r.minZ, along = dx >= dz, len = Math.max(0.3, along ? dx : dz), mx = (r.minX + r.maxX) / 2, mz = (r.minZ + r.maxZ) / 2, shut = Math.abs(mz - 7.22) < 0.15 && Math.abs(mx) < 1;
      for (const [v, h, c] of [[0.9, 0.055, shut ? CORAL : NAVY], [0.5, 0.045, shut ? CORAL : SUN]] as const) k.solid.box(mx - (along ? len / 2 : 0.012), y + v - h, mz - (along ? 0.012 : len / 2), mx + (along ? len / 2 : 0.012), y + v + h * 0.3, mz + (along ? 0.012 : len / 2), c);
      const n = Math.max(2, Math.round(len / 2.2) + 1);
      for (let i = 0; i < n; i++) {
        const f = i / (n - 1), x = along ? r.minX + f * dx : mx, z = along ? mz : r.minZ + f * dz;
        k.solid.round(x, y, z, 0.17, 0.15, 0.04, INK, 14); k.glass.round(x, y + 0.04, z, 0.032, 0.032, 0.86, CHROME, 8); k.solid.round(x, y + 0.88, z, 0.046, 0.046, 0.1, shut ? CORAL : NAVY, 10);
      }
    }
    for (const e of [1, -1]) {
      const turn = e > 0 ? 0 : Math.PI;
      board(k, 0, y + 1.62, 3.5 + e * 0.08, turn, 3.1, 0.62, 'AIRPORT POLICE', 'BOARDING PASS REQUIRED', BLUE, SUN, WHITE);
      board(k, 0, y + 1.32, 7.22 + e * 0.04, turn, 2.6, 0.5, 'USE SIDE LANES', 'TICKETS ON LEVEL 1', CORAL, WHITE, WHITE);
      board(k, e * 0.14, y + 1.65, -39, e * Math.PI / 2, 4.2, 0.8, 'INTERNATIONAL', 'PASSPORT CONTROL FIRST', BLUE, SUN, WHITE);
    }
    hanging(k, -26, y + 6.1, -28.6, 8.4, 1.3, 'INTERNATIONAL', 'PASSPORT CONTROL   GATE B1', BLUE, 0xffffff, SUN);
    pad(k.solid, -3.7, y + 3.82, 9.72, 3.7, y + 5.28, 9.88, WHITE, 0.03);
    for (const x of [-2.8, 2.8]) k.solid.rod([x, y + 5.28, 9.8], [x, y + 6.1, 9.8], 0.03, CHROME, 8);
  }));

  // Live board with the waiting times, hung over the queues.
  const signCanvas = document.createElement('canvas');
  signCanvas.width = 1024;
  signCanvas.height = 192;
  const signCtx = signCanvas.getContext('2d')!;
  drawWaitTimeSign(signCtx, 1024, 192, 11, 3, 0);
  const signTex = new THREE.CanvasTexture(signCanvas);
  signTex.colorSpace = THREE.SRGBColorSpace;
  const signMat = new THREE.MeshBasicMaterial({ map: signTex });
  const signY = floor1Y + 4.55;
  const signZ = 9.8;
  const signFront = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 1.35), signMat);
  signFront.position.set(0, signY, signZ + 0.08);
  const signBack = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 1.35), signMat);
  signBack.position.set(0, signY, signZ - 0.08);
  signBack.rotation.y = Math.PI;
  group.add(signFront, signBack);
  let lastSignTick = -1;

  // ── 2. LIVE SCANNER FX (Sweeping Millimeter-Wave Antenna + Status Rings & Metal Detector LEDs!) ──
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

  const wandGeo = new THREE.BoxGeometry(0.045, 0.045, 0.34);
  const wandMat = new THREE.MeshStandardMaterial({ color: INK, roughness: 0.6 });
    // A. Spawn 4 Armed Airport Police Officers + 6 TSA Screening Officers + 3 CBP Passport Control Officers!
    const officerDefs: {
      role: SecurityOfficer['role'];
      laneIdx: number;
      uniform: Uniform;
      variant: number;
      x: number;
      z: number;
      yaw: number;
    }[] = [
      // 2 Airport Police Officers guarding the landside entry & boarding-pass checkpoint (physically stop unticketed players!)
      { role: 'police_gate',      laneIdx: -1, uniform: 'police',   variant: 0, x: -2.2,  z: 7.85, yaw: Math.PI },
      { role: 'police_gate',      laneIdx: -1, uniform: 'police',   variant: 2, x:  2.2,  z: 7.85, yaw: Math.PI },
      // 1 Airside Airport Police Overwatch Officer
      { role: 'police_overwatch', laneIdx: -1, uniform: 'police',   variant: 4, x:  0.0,  z: -1.4, yaw: 0 },
      // 1 Airport Police Officer guarding the Cross-Pier International Sterile Divider (X = 0, Z = -39.0)
      { role: 'police_intl',      laneIdx: -1, uniform: 'police',   variant: 1, x:  1.15, z: -39.0, yaw: -Math.PI * 0.5 },
      // 2 Travel Document Checker (TDC) Officers behind glass-shielded ID-check podiums
      { role: 'tdc',              laneIdx: 0,  uniform: 'police',   variant: 1, x: -13.5, z: 7.55, yaw: Math.PI },
      { role: 'tdc',              laneIdx: 2,  uniform: 'police',   variant: 3, x:  13.5, z: 7.55, yaw: Math.PI },
      // 2 X-Ray Operator Officers watching the dual-energy cyan X-Ray screens
      { role: 'xray_op',          laneIdx: 0,  uniform: 'security', variant: 4, x: -22.2, z: 3.1,  yaw: -Math.PI * 0.5 },
      { role: 'xray_op',          laneIdx: 3,  uniform: 'security', variant: 5, x:  16.2, z: 3.1,  yaw: -Math.PI * 0.5 },
      // 2 Millimeter-Wave AIT Scanner / Secondary Wand Officers beside Lanes 1 & 2 body scanners
      { role: 'ait_wand',         laneIdx: 0,  uniform: 'police',   variant: 2, x: -15.9, z: 2.3,  yaw: Math.PI * 0.5 },
      { role: 'ait_wand',         laneIdx: 1,  uniform: 'police',   variant: 0, x:  -4.4, z: 2.3,  yaw: Math.PI * 0.5 },
      // 3 Uniformed CBP / Passport Control Officers manning the 3 International Terminal Booths (Z = -30.5)!
      { role: 'passport_officer', laneIdx: 0,  uniform: 'police',   variant: 3, x: -30.5, z: -31.05, yaw: Math.PI },
      { role: 'passport_officer', laneIdx: 1,  uniform: 'police',   variant: 5, x: -26.0, z: -31.05, yaw: Math.PI },
      { role: 'passport_officer', laneIdx: 2,  uniform: 'police',   variant: 1, x: -21.5, z: -31.05, yaw: Math.PI },
    ];

    for (let oi = 0; oi < officerDefs.length; oi++) {
      const od = officerDefs[oi];
      const walker = createWalker(od.variant, { ...createPersonPersonality(500 + oi * 19), kind: oi % 2 === 0 ? 'calm' : 'brisk_business', leanBias: -0.02 }, oi * 1.1, od.uniform);
      walker.root.position.set(od.x, floor1Y, od.z);
      walker.root.rotation.y = od.yaw;
      group.add(walker.root);
      let wandMesh: THREE.Mesh | undefined;
      if (od.role === 'ait_wand') {
        wandMesh = new THREE.Mesh(wandGeo, wandMat);
        wandMesh.position.set(0, 0.14, 0.04);
        wandMesh.visible = false;
        walker.avatarRoot.getObjectByName('RightHand')?.add(wandMesh);
      }
      officers.push({ ...walker, role: od.role, laneIdx: od.laneIdx, baseX: od.x, baseZ: od.z, baseYaw: od.yaw, wandMesh });
    }

    // Five people in each lane work through screening.
    for (let li = 0; li < TSA_SECURITY_LANES.length; li++) {
      for (let si = 0; si < 5; si++) {
        const seed = li * 41 + si * 11 + 7;
        const walker = createWalker(li * 11 + si * 7 + 3, createPersonPersonality(seed), seed * 0.4), bag = createVariedLuggageMesh(`tsa-l${li}-s${si}`, true), tray = createProp('airport_tsa_tray');
        group.add(walker.root, bag, tray);
        travelers.push({ ...walker, laneIdx: li, slotIdx: si, bag, tray, secondaryFlag: li < 2 && si === 2, phaseOffset: (si / 5.0 + li * 0.13) % 1.0 });
      }
    }

    // Everyone waiting in the three queues: parents with strollers, children, people glued to a phone.
    const phone = () => { const g = model((k) => { pad(k.solid, -0.036, -0.0725, -0.006, 0.036, 0.0725, 0.006, INK, 0.004); k.glow.box(-0.031, -0.065, 0.006, 0.031, 0.065, 0.0075, 0x8be4ff); }); g.position.set(0.02, 0.09, 0.04); g.rotation.set(-0.45, 0.25, 0.15); return g; };
    const spawnQueueVisuals = (simKind: QueuedPersonVisual['simKind'], sim: PedestrianQueueSim, seedBase: number) => {
      for (let ai = 0; ai < sim.agents.length; ai++) {
        const { behavior } = sim.agents[ai], isMom = behavior === 'family_stroller', isKid = behavior === 'kid', isPhone = behavior === 'phone_glued', base = createPersonPersonality(seedBase + ai * 29);
        const personality: PersonPersonalityProfile = isKid
          ? { ...base, kind: 'curious_tourist', heightScale: 1.0, speedMul: 1.24 }
          : isPhone ? { ...base, kind: 'phone_scroll' } : behavior === 'impatient' || behavior === 'calm' ? { ...base, kind: behavior } : base;
        const walker = createWalker(isKid ? seedBase + ai * 7 : isMom ? [1, 3, 5][ai % 3] + (seedBase % 7) * 2 : seedBase + ai * 5, personality, (seedBase + ai) * 0.4, isKid ? 'kid' : undefined);
        const phoneMesh = isPhone ? phone() : null, stroller = isMom ? createProp('airport_baby_stroller', luggageTone(ai)) : null, bag = !isMom && !isKid && ai % 4 !== 3 ? createVariedLuggageMesh(`queue-real-${simKind}-${ai}`, true) : null;
        if (phoneMesh) walker.avatarRoot.getObjectByName('LeftHand')?.add(phoneMesh);
        if (stroller) { stroller.position.set(0, 0, -0.78); walker.root.add(stroller); }
        if (bag) walker.root.add(bag);
        group.add(walker.root);
        queuedVisuals.push({ ...walker, simKind, agentIdx: ai, bag, stroller, phoneMesh, isMomWithStroller: isMom, isKid, phase: (seedBase + ai) * 0.87 });
      }
    };

    spawnQueueVisuals('south_tsa', southQueueSim, 900);
    spawnQueueVisuals('north_tsa', northQueueSim, 1300);
    spawnQueueVisuals('intl_passport', passportQueueSim, 1700);

  const faceDir = (dx: number, dz: number) => Math.atan2(-dx, -dz);
  const _xferFrom = new THREE.Vector3();
  const _xferTo = new THREE.Vector3();

  const update = (elapsed: number, dt: number, visible: boolean, playerCtx?: SecurityPlayerContext) => {
    group.visible = visible;
    solidCircles.length = 0;
    if (!visible) return;
    const safeDt = Math.min(0.05, Math.max(0.004, dt));

    // Update overhead TSA Wait-Time sign every ~2s (realistic busy airport wait times: 9–14 min Std, 2–4 min PreCheck!)
    const tick = Math.floor(elapsed * 0.5);
    if (tick !== lastSignTick) {
      lastSignTick = tick;
      const waitStd = 9 + (Math.floor(elapsed / 40) % 6);
      const waitPre = 2 + (Math.floor(elapsed / 65) % 3);
      drawWaitTimeSign(signCtx, signCanvas.width, signCanvas.height, waitStd, waitPre, tick);
      signTex.needsUpdate = true;
    }

    const laneScanState: ('idle' | 'scanning' | 'clear' | 'secondary')[] = ['idle', 'idle', 'idle', 'idle'];
    const laneScanProg: number[] = [0, 0, 0, 0];
    const tdcBusy: [boolean, boolean] = [false, false];
    const passportBusy: [boolean, boolean, boolean] = [false, false, false];

    // If the player themselves walks through a Body Scanner or Metal Detector with a ticket, light up the scanner!
    const playerHasTicket = Boolean(playerCtx?.ticket);
    const playerOnFloor1 = playerCtx?.floor === 1;
    if (playerOnFloor1 && playerCtx) {
      for (const lane of TSA_SECURITY_LANES) {
        if (Math.abs(playerCtx.x - lane.portalX) < 0.85 && Math.abs(playerCtx.z - 3.5) < 1.0) {
          laneScanState[lane.laneIdx] = playerHasTicket ? 'clear' : 'secondary';
        }
      }
    }

    // ── 1. ANIMATE 20 ACTIVE 8-STAGE SCREENING TRAVELERS ──
    for (let i = 0; i < travelers.length; i++) {
      const tr = travelers[i];
      const lane = TSA_SECURITY_LANES[tr.laneIdx];
      const u = ((elapsed / lane.cycleSec) + tr.phaseOffset) % 1.0;
      const seed = tr.laneIdx * 13 + tr.slotIdx;
      const p = tr.personality;

      if (u < 0.30) {
        // Post-TDC approach & short pause waiting for an open divestiture spot at the X-Ray intake rollers!
        const q = u / 0.30;
        const loadSideSign = lane.portalX > lane.xrayX ? 1 : -1;
        const startX = lane.tdcX + (lane.laneIdx % 2 === 0 ? -1.15 : 1.15);
        const startZ = 7.65;
        const waitX = lane.xrayX + loadSideSign * 1.15;
        const waitZ = 6.75;
        const walking = q < 0.55;
        const moveP = Math.min(1, q / 0.55);
        const px = startX + (waitX - startX) * moveP;
        const pz = startZ + (waitZ - startZ) * moveP;

        tr.root.position.set(px, floor1Y, pz);
        tr.root.rotation.y = walking ? faceDir(waitX - startX, waitZ - startZ) : 0;
        tr.rig.update(safeDt, walking ? 1.55 * p.speedMul : 0, false, true, elapsed + seed);
        applyPersonMannerismPose(tr.avatarRoot, p, walking, elapsed, true);
        if (tr.bag) {
          tr.bag.visible = true;
          applyLuggagePullPose(tr.avatarRoot, tr.bag, walking, elapsed + seed, true);
        }
        if (tr.tray) tr.tray.visible = false;
      } else if (u < 0.42) {
        const divP = (u - 0.30) / 0.12;
        const loadSideSign = lane.portalX > lane.xrayX ? 1 : -1;
        const standX = lane.xrayX + loadSideSign * 1.15;
        const standZ = 5.65;

        if (divP < 0.45) {
          const w = divP / 0.45;
          const pz = 6.75 + (standZ - 6.75) * w;
          tr.root.position.set(standX, floor1Y, pz);
          tr.root.rotation.y = 0;
          tr.rig.update(safeDt, 1.55 * p.speedMul, false, true, elapsed + seed);
          applyPersonMannerismPose(tr.avatarRoot, p, true, elapsed, true);
          if (tr.bag) {
            tr.bag.visible = true;
            applyLuggagePullPose(tr.avatarRoot, tr.bag, true, elapsed + seed, true);
          }
          if (tr.tray) tr.tray.visible = false;
        } else {
          const lp = (divP - 0.45) / 0.55;
          tr.root.position.set(standX, floor1Y, standZ);
          tr.root.rotation.y = loadSideSign > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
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
          if (u < 0.47) {
            const w = (u - 0.42) / 0.05;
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
            tr.root.rotation.y = 0;
            tr.rig.update(safeDt, 0, false, true, elapsed + seed);
            applyBodyScannerPose(tr.avatarRoot, raiseW);
            laneScanState[tr.laneIdx] = sp > 0.80 ? (tr.secondaryFlag ? 'secondary' : 'clear') : 'scanning';
            laneScanProg[tr.laneIdx] = sp;
          } else if (tr.secondaryFlag && u < 0.65) {
            const wp = (u - 0.57) / 0.08;
            tr.root.position.set(lane.portalX, floor1Y, 2.15);
            tr.root.rotation.y = -Math.PI * 0.5;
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

      // Register solid person collider so player CANNOT run through screening travelers!
      solidCircles.push({ x: tr.root.position.x, z: tr.root.position.z, radius: 0.34 });
    }

    // ── 2. STEP & ANIMATE ALL 3 REAL HUMAN STOP-AND-GO SERPENTINE QUEUES (TSA South, TSA North & Int'l Passport!) ──
    southQueueSim.step(safeDt);
    northQueueSim.step(safeDt);
    passportQueueSim.step(safeDt);

    for (let qi = 0; qi < queuedVisuals.length; qi++) {
      const qv = queuedVisuals[qi];
      const sim =
        qv.simKind === 'south_tsa'
          ? southQueueSim
          : qv.simKind === 'north_tsa'
            ? northQueueSim
            : passportQueueSim;
      const ag = sim.agents[qv.agentIdx];
      if (!ag) continue;

      const moving = ag.speed > 0.12;
      const atCounter = ag.state === 'at_counter';
      if (atCounter) {
        if (qv.simKind === 'south_tsa') tdcBusy[0] = true;
        else if (qv.simKind === 'north_tsa') tdcBusy[1] = true;
        else passportBusy[1] = true;
      }

      qv.root.position.set(ag.x, floor1Y, ag.z);
      qv.root.rotation.y = ag.yaw;

      const animSpeed = moving ? ag.speed : 0;
      qv.rig.update(safeDt, animSpeed, false, true, elapsed + qv.phase);

      if (qv.phoneMesh) {
        qv.phoneMesh.visible = ag.holdingPhone || ag.phoneAlertLookUp > 0.05;
      }

      if (qv.isMomWithStroller) {
        applyStrollerPushPose(qv.avatarRoot, moving, elapsed + qv.phase);
        solidCircles.push({ x: ag.x, z: ag.z, radius: 0.36 });
        const fwdX = -Math.sin(ag.yaw);
        const fwdZ = -Math.cos(ag.yaw);
        solidCircles.push({ x: ag.x + fwdX * 0.74, z: ag.z + fwdZ * 0.74, radius: 0.36 });
      } else {
        if (atCounter) {
          applySecurityGesturePose(qv.avatarRoot, 'present_id', elapsed, 0.92);
        } else if (ag.behavior === 'phone_glued' && (ag.holdingPhone || ag.phoneAlertLookUp > 0.05)) {
          applyPhoneDistractedPose(
            qv.avatarRoot,
            elapsed + qv.phase,
            ag.phoneAlertLookUp,
            moving,
            Boolean(qv.bag),
          );
        } else if (ag.annoyedAtAhead && !moving) {
          applyAnnoyedBehindPose(qv.avatarRoot, elapsed + qv.phase, Boolean(qv.bag));
        } else {
          applyPersonMannerismPose(qv.avatarRoot, qv.personality, moving, elapsed + qv.phase, Boolean(qv.bag));
        }
        if (qv.bag) {
          applyLuggagePullPose(qv.avatarRoot, qv.bag, moving, elapsed + qv.phase, false);
        }
        solidCircles.push({ x: ag.x, z: ag.z, radius: qv.isKid ? 0.26 : 0.34 });
      }
    }

    // ── 4. ANIMATE BODY SCANNER SWEEPING BARS & STATUS RINGS ──
    for (const fx of bodyScannerFx) {
      const st = laneScanState[fx.laneIdx];
      if (st === 'scanning') {
        fx.sweepPivot.visible = true;
        fx.sweepPivot.rotation.y = -Math.PI * 0.45 + laneScanProg[fx.laneIdx] * Math.PI * 1.9;
        fx.ringMat.color.setHex(0xffb824);
      } else if (st === 'secondary') {
        fx.sweepPivot.visible = false;
        fx.ringMat.color.setHex(Math.floor(elapsed * 5) % 2 === 0 ? 0xff3b3b : 0x7a1212);
      } else if (st === 'clear') {
        fx.sweepPivot.visible = false;
        fx.ringMat.color.setHex(0x28f288);
      } else {
        fx.sweepPivot.visible = false;
        fx.ringMat.color.setHex(0x1f7ca8);
      }
    }
    for (const fx of metalDetectorFx) {
      const st = laneScanState[fx.laneIdx];
      fx.ledMat.color.setHex(st === 'clear' ? 0x30ff90 : 0x168052);
    }

    // ── 5. ANIMATE ALL 13 AIRPORT POLICE, TSA & PASSPORT CONTROL OFFICERS (WITH LIVE NO-TICKET STOP!) ──
    const unticketedApproachTsa =
      playerOnFloor1 && !playerHasTicket && playerCtx != null && playerCtx.z < 12.2 && playerCtx.z > 2.5 && Math.abs(playerCtx.x) < 28;
    const unauthApproachIntl =
      playerOnFloor1 &&
      (!playerCtx?.ticket || !playerCtx.ticket.isInternational) &&
      playerCtx != null &&
      ((playerCtx.z < -23.5 && playerCtx.z > -32.0 && playerCtx.x < -16 && playerCtx.x > -36) ||
        (Math.abs(playerCtx.x) < 4.5 && playerCtx.z < -33.0 && playerCtx.z > -45.0));

    for (let oi = 0; oi < officers.length; oi++) {
      const o = officers[oi];
      o.rig.update(safeDt, 0, false, true, elapsed + oi * 1.3);
      if (o.wandMesh) o.wandMesh.visible = false;

      if (o.role === 'police_gate') {
        // Airport Police physically turn, step slightly toward unticketed player, and throw up STOP hand!
        if (unticketedApproachTsa && playerCtx && Math.hypot(playerCtx.x - o.baseX, playerCtx.z - o.baseZ) < 11.0) {
          o.root.rotation.y = faceDir(playerCtx.x - o.baseX, playerCtx.z - o.baseZ);
          o.root.position.set(o.baseX, floor1Y, o.baseZ + 0.35);
          applyPoliceStopPose(o.avatarRoot, 1.0);
        } else {
          o.root.position.set(o.baseX, floor1Y, o.baseZ);
          o.root.rotation.y = o.baseYaw + Math.sin(elapsed * 0.55 + oi * 2.1) * 0.35;
          applyPersonMannerismPose(o.avatarRoot, o.personality, false, elapsed, false);
        }
      } else if (o.role === 'police_intl') {
        if (unauthApproachIntl && playerCtx && Math.hypot(playerCtx.x - o.baseX, playerCtx.z - o.baseZ) < 7.5) {
          o.root.rotation.y = faceDir(playerCtx.x - o.baseX, playerCtx.z - o.baseZ);
          applyPoliceStopPose(o.avatarRoot, 1.0);
        } else {
          o.root.rotation.y = o.baseYaw + Math.sin(elapsed * 0.5 + oi) * 0.25;
          applyPersonMannerismPose(o.avatarRoot, o.personality, false, elapsed, false);
        }
      } else if (o.role === 'police_overwatch') {
        o.root.rotation.y = o.baseYaw + Math.sin(elapsed * 0.55 + oi * 2.1) * 0.42;
        applyPersonMannerismPose(o.avatarRoot, o.personality, false, elapsed, false);
      } else if (o.role === 'tdc') {
        if (unticketedApproachTsa && playerCtx && Math.hypot(playerCtx.x - o.baseX, playerCtx.z - o.baseZ) < 6.5) {
          o.root.rotation.y = faceDir(playerCtx.x - o.baseX, playerCtx.z - o.baseZ);
          applyPoliceStopPose(o.avatarRoot, 1.0);
        } else {
          const busy = tdcBusy[o.laneIdx === 0 ? 0 : 1];
          o.root.rotation.y = o.baseYaw + Math.sin(elapsed * 0.9 + oi) * 0.16;
          if (busy) {
            applySecurityGesturePose(o.avatarRoot, 'officer_wave', elapsed, 0.72);
          } else {
            applyPersonMannerismPose(o.avatarRoot, o.personality, false, elapsed, false);
          }
        }
      } else if (o.role === 'passport_officer') {
        if (unauthApproachIntl && playerCtx && Math.hypot(playerCtx.x - o.baseX, playerCtx.z - o.baseZ) < 5.5) {
          o.root.rotation.y = faceDir(playerCtx.x - o.baseX, playerCtx.z - o.baseZ);
          applyPoliceStopPose(o.avatarRoot, 1.0);
        } else {
          const busy = passportBusy[o.laneIdx] ?? false;
          o.root.rotation.y = o.baseYaw + Math.sin(elapsed * 0.7 + oi) * 0.14;
          if (busy) {
            applySecurityGesturePose(o.avatarRoot, 'officer_wave', elapsed, 0.65);
          } else {
            applyPersonMannerismPose(o.avatarRoot, o.personality, false, elapsed, false);
          }
        }
      } else if (o.role === 'xray_op') {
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

      // Every single Police, TSA & Passport Officer is 100% solid!
      solidCircles.push({ x: o.root.position.x, z: o.root.position.z, radius: 0.40 });
    }
  };

  return {
    group,
    update,
    getDynamicSolidCircles: () => solidCircles,
  };
}
