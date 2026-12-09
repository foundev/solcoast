import * as THREE from 'three';
import type { ClonedPerson, InteriorPropKind, NpcUniformKind } from './assets';
import {
  applyBodyScannerPose,
  applyLuggagePullPose,
  applyLuggageTransferPose,
  applyPersonMannerismPose,
  applyPoliceStopPose,
  applySecurityGesturePose,
  applyStrollerPushPose,
  createHumanRigController,
  createPersonPersonality,
  type HumanRigController,
  type PersonPersonalityProfile,
} from '../entities/humanRig';
import { createVariedLuggageMesh } from './luggageVariety';
import type { PlayerFlightTicket } from './airportSimulation';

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

interface SecurityTraveler {
  laneIdx: number;
  slotIdx: number;
  root: THREE.Group;
  avatarRoot: THREE.Object3D;
  rig: HumanRigController;
  personality: PersonPersonalityProfile;
  bag: THREE.Group | null;
  tray: THREE.Group | null;
  secondaryFlag: boolean;
  phaseOffset: number;
}

interface SerpentineQueueAgent {
  corralSide: -1 | 1;
  rowIdx: number; // 0 = z=12.9, 1 = z=11.1, 2 = z=9.3
  root: THREE.Group;
  avatarRoot: THREE.Object3D;
  rig: HumanRigController;
  personality: PersonPersonalityProfile;
  bag: THREE.Group | null;
  stroller: THREE.Group | null;
  isMomWithStroller: boolean;
  isKid: boolean;
  baseX: number;
  baseZ: number;
  dirSign: 1 | -1;
  phase: number;
}

interface PassportTraveler {
  boothIdx: number;
  slotIdx: number;
  root: THREE.Group;
  avatarRoot: THREE.Object3D;
  rig: HumanRigController;
  personality: PersonPersonalityProfile;
  bag: THREE.Group | null;
  stroller: THREE.Group | null;
  isMomWithStroller: boolean;
  isKid: boolean;
  phaseOffset: number;
}

interface SecurityOfficer {
  role: 'police_overwatch' | 'police_gate' | 'tdc' | 'xray_op' | 'ait_wand' | 'passport_officer' | 'police_intl';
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

export interface SecurityPlayerContext {
  x: number;
  z: number;
  floor: number;
  ticket: PlayerFlightTicket | null;
}

export interface AirportSecuritySystem {
  group: THREE.Group;
  attachProps: (propsMap: Map<InteriorPropKind, THREE.Group>) => void;
  attachNpcs: (
    clonePedestrian: (variantIndex: number, uniform?: NpcUniformKind) => ClonedPerson | null,
  ) => void;
  update: (elapsed: number, dt: number, visible: boolean, playerCtx?: SecurityPlayerContext) => void;
  getDynamicSolidCircles: () => readonly DynamicSolidCircle[];
}

function createWaitTimeSignTexture(waitStdMin: number, waitPreMin: number, tick: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 192;
  const ctx = c.getContext('2d')!;
  drawWaitTimeSign(ctx, c.width, c.height, waitStdMin, waitPreMin, tick);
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
  ctx.font = '900 28px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('TSA SECURITY CHECKPOINT  ·  BOARDING PASS & ID REQUIRED', w * 0.5, 27, w - 28);

  ctx.fillStyle = '#10243d';
  ctx.fillRect(22, 66, 470, 108);
  ctx.fillStyle = '#ffcf48';
  ctx.font = '900 23px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('STANDARD & FAMILY LANES (1–3)', 40, 96);
  ctx.fillStyle = '#ff8b3d';
  ctx.font = '900 32px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText(`BUSY · WAIT: ${waitStdMin} MIN`, 40, 142);

  ctx.fillStyle = '#0f2d28';
  ctx.fillRect(532, 66, 470, 108);
  ctx.fillStyle = '#38f29c';
  ctx.font = '900 23px system-ui, sans-serif';
  ctx.fillText('TSA PreCheck® / PRIORITY (LANE 4)', 550, 96);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 32px ui-monospace, SFMono-Regular, monospace';
  const dot = tick % 2 === 0 ? '● ' : '○ ';
  ctx.fillText(`${dot}WAIT: ${waitPreMin} MIN`, 550, 142);
}

function makePlaqueMesh(
  title: string,
  subtitle: string,
  width: number,
  height: number,
  bgHex: string,
  borderHex: string,
  titleHex: string,
): THREE.Mesh {
  const c = document.createElement('canvas');
  c.width = 768;
  c.height = 160;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.strokeStyle = borderHex;
  ctx.lineWidth = 8;
  ctx.strokeRect(5, 5, c.width - 10, c.height - 10);
  ctx.fillStyle = titleHex;
  ctx.font = '900 34px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, c.width * 0.5, 56, c.width - 44);
  ctx.fillStyle = '#eaf4ff';
  ctx.font = '700 24px system-ui, sans-serif';
  ctx.fillText(subtitle, c.width * 0.5, 112, c.width - 44);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map: tex }));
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
  const queueAgents: SerpentineQueueAgent[] = [];
  const passportTravelers: PassportTraveler[] = [];
  const officers: SecurityOfficer[] = [];
  const bodyScannerFx: BodyScannerFx[] = [];
  const metalDetectorFx: MetalDetectorFx[] = [];
  const solidCircles: DynamicSolidCircle[] = [];
  let loadedPropsMap: Map<InteriorPropKind, THREE.Group> | null = null;

  // ── 1. ARCHITECTURAL FROSTED-GLASS BARRIERS + RETRACTABLE ROPE STANCHION CORRALS ──
  const postMat = new THREE.MeshStandardMaterial({ color: 0xc2ccd6, roughness: 0.24, metalness: 0.86 });
  const baseTrimMat = new THREE.MeshStandardMaterial({ color: 0x132236, roughness: 0.45, metalness: 0.35 });
  const beltNavyMat = new THREE.MeshStandardMaterial({ color: 0x102850, roughness: 0.72, metalness: 0.05 });
  const beltGoldMat = new THREE.MeshStandardMaterial({ color: 0xd9a626, roughness: 0.65, metalness: 0.15 });
  const beltRedMat = new THREE.MeshStandardMaterial({ color: 0xb81d2a, roughness: 0.65, metalness: 0.08 });
  const glassBarrierMat = new THREE.MeshStandardMaterial({
    color: 0xaad4ee,
    roughness: 0.16,
    metalness: 0.10,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  });

  const addGlassWall = (x0: number, x1: number, z0: number, z1: number, height: number) => {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const isX = dx >= dz;
    const len = isX ? dx : dz;
    const midX = (x0 + x1) * 0.5;
    const midZ = (z0 + z1) * 0.5;
    const kick = new THREE.Mesh(
      new THREE.BoxGeometry(isX ? len : 0.14, 0.24, isX ? 0.14 : len),
      baseTrimMat,
    );
    kick.position.set(midX, floor1Y + 0.12, midZ);
    const glass = new THREE.Mesh(
      new THREE.BoxGeometry(isX ? Math.max(0.1, len - 0.08) : 0.04, height - 0.32, isX ? 0.04 : Math.max(0.1, len - 0.08)),
      glassBarrierMat,
    );
    glass.position.set(midX, floor1Y + 0.24 + (height - 0.32) * 0.5, midZ);
    const topRail = new THREE.Mesh(
      new THREE.BoxGeometry(isX ? len : 0.09, 0.06, isX ? 0.09 : len),
      postMat,
    );
    topRail.position.set(midX, floor1Y + height - 0.03, midZ);
    group.add(kick, glass, topRail);
    const postCount = Math.max(2, Math.round(len / 3.5) + 1);
    for (let pi = 0; pi < postCount; pi++) {
      const f = pi / (postCount - 1);
      const px = isX ? x0 + 0.05 + f * Math.max(0.01, len - 0.10) : midX;
      const pz = isX ? midZ : z0 + 0.05 + f * Math.max(0.01, len - 0.10);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.04, height, 8), postMat);
      post.position.set(px, floor1Y + height * 0.5, pz);
      group.add(post);
    }
  };

  // A. TSA Frosted-Glass Security Wall along Z = +3.5
  for (const [x0, x1] of TSA_BARRIER_SEGMENTS) {
    addGlassWall(x0, x1, 3.43, 3.57, 2.2);
  }
  // B. Dedicated International Terminal Passport Control Glass Partitions (Z = -30.2 & Cross-Pier X = 0)
  for (const gb of INTERNATIONAL_PASSPORT_GLASS) {
    addGlassWall(gb.minX, gb.maxX, gb.minZ, gb.maxZ, gb.height);
  }

  // C. Continuous Retractable-Belt Chrome Stanchion Rope Corrals (TSA Serpentine Queues + Passport Queues!)
  const postBaseGeo = new THREE.CylinderGeometry(0.16, 0.17, 0.04, 12);
  const postShaftGeo = new THREE.CylinderGeometry(0.030, 0.032, 0.94, 10);
  const postCapGeo = new THREE.CylinderGeometry(0.042, 0.042, 0.10, 10);

  for (const rb of TSA_ROPE_BARRIERS) {
    const dx = rb.maxX - rb.minX;
    const dz = rb.maxZ - rb.minZ;
    const isX = dx >= dz;
    const len = Math.max(0.3, isX ? dx : dz);
    const midX = (rb.minX + rb.maxX) * 0.5;
    const midZ = (rb.minZ + rb.maxZ) * 0.5;
    const isCenterPoliceGate = Math.abs(midZ - 7.22) < 0.15 && Math.abs(midX) < 1.0;

    // Dual taut horizontal retractable belts (top navy or police-red @ 0.90m, lower gold warning @ 0.48m!)
    const topBelt = new THREE.Mesh(
      new THREE.BoxGeometry(isX ? len : 0.024, 0.072, isX ? 0.024 : len),
      isCenterPoliceGate ? beltRedMat : beltNavyMat,
    );
    topBelt.position.set(midX, floor1Y + 0.90, midZ);
    const lowBelt = new THREE.Mesh(
      new THREE.BoxGeometry(isX ? len : 0.020, 0.056, isX ? 0.020 : len),
      beltGoldMat,
    );
    lowBelt.position.set(midX, floor1Y + 0.48, midZ);
    group.add(topBelt, lowBelt);

    // Weighted chrome stanchion posts spaced cleanly every ~2.2m
    const posts = Math.max(2, Math.round(len / 2.2) + 1);
    for (let pi = 0; pi < posts; pi++) {
      const f = pi / (posts - 1);
      const px = isX ? rb.minX + f * dx : midX;
      const pz = isX ? midZ : rb.minZ + f * dz;
      const base = new THREE.Mesh(postBaseGeo, baseTrimMat);
      base.position.set(px, floor1Y + 0.02, pz);
      const shaft = new THREE.Mesh(postShaftGeo, postMat);
      shaft.position.set(px, floor1Y + 0.50, pz);
      const cap = new THREE.Mesh(postCapGeo, baseTrimMat);
      cap.position.set(px, floor1Y + 0.94, pz);
      group.add(base, shaft, cap);
    }
  }

  // D. Architectural Checkpoint Signage & Plaques
  const policePlaqueF = makePlaqueMesh(
    'SOL COAST AIRPORT POLICE · TSA',
    'BOARDING PASS REQUIRED · DO NOT BYPASS',
    3.1,
    0.72,
    '#0b1b30',
    '#ffd046',
    '#ffd046',
  );
  policePlaqueF.position.set(0, floor1Y + 1.56, 3.58);
  const policePlaqueB = policePlaqueF.clone();
  policePlaqueB.position.set(0, floor1Y + 1.56, 3.42);
  policePlaqueB.rotation.y = Math.PI;
  group.add(policePlaqueF, policePlaqueB);

  // Police checkpoint rope stanchion stand-sign right at center (0, 7.22)
  const gateSignF = makePlaqueMesh(
    'ENTER VIA SECURITY QUEUE LANES',
    'BUY TICKET AT 1F TICKETING · HAVE BOARDING PASS READY',
    2.6,
    0.58,
    '#2a0d12',
    '#ff5252',
    '#ffcf48',
  );
  gateSignF.position.set(0, floor1Y + 1.32, 7.25);
  const gateSignB = gateSignF.clone();
  gateSignB.position.set(0, floor1Y + 1.32, 7.19);
  gateSignB.rotation.y = Math.PI;
  group.add(gateSignF, gateSignB);

  // Dedicated International Terminal Passport Control Overhead Gantry Sign (Z = -28.8, X = -26.0)
  const intlSignF = makePlaqueMesh(
    'INTERNATIONAL TERMINAL · CONCOURSE B',
    'PASSPORT CONTROL REQUIRED  ·  GATE B1 & INTERNATIONAL SKY CLUB',
    8.4,
    1.45,
    '#0a1930',
    '#f2c138',
    '#ffd24c',
  );
  const intlSignFrame = new THREE.Mesh(new THREE.BoxGeometry(8.56, 1.56, 0.14), baseTrimMat);
  intlSignFrame.position.set(-26.0, floor1Y + 4.55, -28.6);
  intlSignF.position.set(-26.0, floor1Y + 4.55, -28.52);
  const intlSignB = intlSignF.clone();
  intlSignB.position.set(-26.0, floor1Y + 4.55, -28.68);
  intlSignB.rotation.y = Math.PI;
  for (const rx of [-29.2, -22.8]) {
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 1.0, 8), postMat);
    rod.position.set(rx, floor1Y + 5.72, -28.6);
    group.add(rod);
  }
  group.add(intlSignFrame, intlSignF, intlSignB);

  // Cross-Pier International Sterile Divider Plaque (X = 0, Z = -39.0)
  const pierSignE = makePlaqueMesh(
    'INTERNATIONAL TERMINAL · CONCOURSE B',
    'PASSPORT CONTROL REQUIRED — ENTER VIA SOUTH CONCOURSE',
    4.2,
    0.84,
    '#0a1930',
    '#f2c138',
    '#ffd24c',
  );
  pierSignE.position.set(0.16, floor1Y + 1.65, -39.0);
  pierSignE.rotation.y = Math.PI * 0.5;
  const pierSignW = pierSignE.clone();
  pierSignW.position.set(-0.16, floor1Y + 1.65, -39.0);
  pierSignW.rotation.y = -Math.PI * 0.5;
  group.add(pierSignE, pierSignW);

  // Live Overhead TSA Wait-Time & Lane Status Sign mounted on ceiling suspension rods (z = +9.8)
  const signCanvas = document.createElement('canvas');
  signCanvas.width = 1024;
  signCanvas.height = 192;
  const signCtx = signCanvas.getContext('2d')!;
  const signTex = createWaitTimeSignTexture(11, 3, 0);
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

  const attachProps = (propsMap: Map<InteriorPropKind, THREE.Group>) => {
    loadedPropsMap = propsMap;
    const traySrc = propsMap.get('airport_tsa_tray') ?? null;
    const strollerSrc = propsMap.get('airport_baby_stroller') ?? null;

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
    for (let qi = 0; qi < queueAgents.length; qi++) {
      const qa = queueAgents[qi];
      if (qa.isMomWithStroller && !qa.stroller && strollerSrc) {
        const st = strollerSrc.clone(true);
        st.position.set(0, 0, -0.78);
        qa.root.add(st);
        qa.stroller = st;
      } else if (!qa.isMomWithStroller && !qa.isKid && !qa.bag && qi % 4 !== 3) {
        const bag = createVariedLuggageMesh(propsMap, `tsa-queue-${qi}`, true);
        if (bag) {
          qa.root.add(bag);
          qa.bag = bag;
        }
      }
    }
    for (let pi = 0; pi < passportTravelers.length; pi++) {
      const pt = passportTravelers[pi];
      if (pt.isMomWithStroller && !pt.stroller && strollerSrc) {
        const st = strollerSrc.clone(true);
        st.position.set(0, 0, -0.78);
        pt.root.add(st);
        pt.stroller = st;
      } else if (!pt.isMomWithStroller && !pt.isKid && !pt.bag && pi % 3 !== 2) {
        const bag = createVariedLuggageMesh(propsMap, `intl-passport-${pi}`, true);
        if (bag) {
          pt.root.add(bag);
          pt.bag = bag;
        }
      }
    }
  };

  const attachNpcs = (
    clonePedestrian: (variantIndex: number, uniform?: NpcUniformKind) => ClonedPerson | null,
  ) => {
    const wandGeo = new THREE.BoxGeometry(0.045, 0.045, 0.34);
    const wandMat = new THREE.MeshStandardMaterial({ color: 0x161a22, roughness: 0.4, metalness: 0.5 });
    const traySrc = loadedPropsMap?.get('airport_tsa_tray') ?? null;
    const strollerSrc = loadedPropsMap?.get('airport_baby_stroller') ?? null;

    // A. Spawn 4 Armed Airport Police Officers + 6 TSA Screening Officers + 3 CBP Passport Control Officers!
    const officerDefs: {
      role: SecurityOfficer['role'];
      laneIdx: number;
      uniform: NpcUniformKind;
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

    // B. Spawn 20 Active 8-Stage Screening Travelers (5 per lane × 4 lanes)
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
          secondaryFlag: li < 2 && si === 2,
          phaseOffset: (si / 5.0 + li * 0.13) % 1.0,
        });
      }
    }

    // C. Spawn 28 Bustling Serpentine Queue People — Including 3 Moms with Baby Strollers & 5 Kids!
    //    Packed organically across all 3 switchback rows inside BOTH South & North rope corrals!
    const queueRowDefs: {
      side: -1 | 1;
      rowIdx: number;
      x: number;
      z: number;
      dir: 1 | -1;
      mom?: boolean;
      kid?: boolean;
    }[] = [
      // South Corral Row 0 (z = 12.9, moving West/South toward left turn)
      { side: -1, rowIdx: 0, x: -7.8,  z: 12.9, dir: -1 },
      { side: -1, rowIdx: 0, x: -10.8, z: 12.85, dir: -1, mom: true },
      { side: -1, rowIdx: 0, x: -12.0, z: 13.05, dir: -1, kid: true }, // Kid walking right beside Mom & stroller!
      { side: -1, rowIdx: 0, x: -14.8, z: 12.9, dir: -1 },
      { side: -1, rowIdx: 0, x: -17.6, z: 12.85, dir: -1 },
      { side: -1, rowIdx: 0, x: -20.8, z: 12.95, dir: -1 },
      // South Corral Row 1 (z = 11.1, moving back East/North toward right turn)
      { side: -1, rowIdx: 1, x: -21.8, z: 11.1, dir: 1 },
      { side: -1, rowIdx: 1, x: -18.5, z: 11.05, dir: 1 },
      { side: -1, rowIdx: 1, x: -15.4, z: 11.15, dir: 1 },
      { side: -1, rowIdx: 1, x: -14.3, z: 10.95, dir: 1, kid: true }, // Family kid in queue!
      { side: -1, rowIdx: 1, x: -11.4, z: 11.1, dir: 1 },
      { side: -1, rowIdx: 1, x: -8.2,  z: 11.1, dir: 1 },
      // South Corral Row 2 (z = 9.3, funneling directly to South TDC Podium at x = -13.5!)
      { side: -1, rowIdx: 2, x: -8.8,  z: 9.3,  dir: -1, mom: true },
      { side: -1, rowIdx: 2, x: -17.2, z: 9.3,  dir: 1 },
      { side: -1, rowIdx: 2, x: -21.0, z: 9.3,  dir: 1 },

      // North Corral Row 0 (z = 12.9, moving North toward right turn)
      { side: 1, rowIdx: 0, x: 8.2,   z: 12.9, dir: 1 },
      { side: 1, rowIdx: 0, x: 11.4,  z: 12.85, dir: 1 },
      { side: 1, rowIdx: 0, x: 12.5,  z: 13.05, dir: 1, kid: true },
      { side: 1, rowIdx: 0, x: 15.4,  z: 12.9, dir: 1, mom: true },
      { side: 1, rowIdx: 0, x: 19.2,  z: 12.9, dir: 1 },
      { side: 1, rowIdx: 0, x: 22.0,  z: 12.9, dir: 1 },
      // North Corral Row 1 (z = 11.1, returning South toward left turn)
      { side: 1, rowIdx: 1, x: 21.4,  z: 11.1, dir: -1 },
      { side: 1, rowIdx: 1, x: 18.0,  z: 11.1, dir: -1 },
      { side: 1, rowIdx: 1, x: 14.8,  z: 11.05, dir: -1 },
      { side: 1, rowIdx: 1, x: 13.7,  z: 11.25, dir: -1, kid: true },
      { side: 1, rowIdx: 1, x: 10.6,  z: 11.1, dir: -1 },
      // North Corral Row 2 (z = 9.3, funneling into North TDC Podium at x = +13.5!)
      { side: 1, rowIdx: 2, x: 8.8,   z: 9.3,  dir: 1 },
      { side: 1, rowIdx: 2, x: 18.2,  z: 9.3,  dir: -1, kid: true },
    ];

    for (let qi = 0; qi < queueRowDefs.length; qi++) {
      const qd = queueRowDefs[qi];
      // Moms use female variants (0, 2, 5); kids use scaled-down lively avatars (0.66–0.73× height!)
      const variant = qd.mom ? ([0, 2, 5][qi % 3]) : (qi * 5 + 1) % 6;
      const cloned = clonePedestrian(variant);
      if (!cloned) continue;
      cloned.scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.castShadow = false;
          obj.receiveShadow = false;
        }
      });
      const baseP = createPersonPersonality(800 + qi * 23);
      const personality: PersonPersonalityProfile = qd.kid
        ? { ...baseP, kind: qi % 2 === 0 ? 'curious_tourist' : 'impatient', heightScale: 0.66 + (qi % 3) * 0.035, speedMul: 1.24 }
        : baseP;

      const pRoot = new THREE.Group();
      cloned.scene.scale.setScalar(personality.heightScale);
      pRoot.add(cloned.scene);

      let stroller: THREE.Group | null = null;
      let bag: THREE.Group | null = null;
      if (qd.mom && strollerSrc) {
        stroller = strollerSrc.clone(true);
        stroller.position.set(0, 0, -0.78);
        pRoot.add(stroller);
      } else if (!qd.mom && !qd.kid && loadedPropsMap && qi % 4 !== 3) {
        bag = createVariedLuggageMesh(loadedPropsMap, `tsa-queue-${qi}`, true);
        if (bag) pRoot.add(bag);
      }

      const rig = createHumanRigController(cloned.scene, cloned.animations, personality.walkClip);
      rig.update(0.016, 0, false, true, qi * 0.7);
      group.add(pRoot);

      queueAgents.push({
        corralSide: qd.side,
        rowIdx: qd.rowIdx,
        root: pRoot,
        avatarRoot: cloned.scene,
        rig,
        personality,
        bag,
        stroller,
        isMomWithStroller: Boolean(qd.mom),
        isKid: Boolean(qd.kid),
        baseX: qd.x,
        baseZ: qd.z,
        dirSign: qd.dir,
        phase: qi * 1.17,
      });
    }

    // D. Spawn 12 International Travelers Queuing & Clearing PASSPORT CONTROL into International Concourse B!
    //    Includes 1 Mom pushing a Baby Stroller + 1 Kid!
    for (let bi = 0; bi < 3; bi++) {
      for (let si = 0; si < 4; si++) {
        const idx = bi * 4 + si;
        const isMom = bi === 1 && si === 1;
        const isKid = bi === 1 && si === 2;
        const variant = isMom ? 2 : (idx * 2 + 1) % 6;
        const cloned = clonePedestrian(variant);
        if (!cloned) continue;
        cloned.scene.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.castShadow = false;
            obj.receiveShadow = false;
          }
        });
        const baseP = createPersonPersonality(1200 + idx * 17);
        const personality: PersonPersonalityProfile = isKid
          ? { ...baseP, kind: 'curious_tourist', heightScale: 0.69, speedMul: 1.22 }
          : baseP;
        const pRoot = new THREE.Group();
        cloned.scene.scale.setScalar(personality.heightScale);
        pRoot.add(cloned.scene);

        let stroller: THREE.Group | null = null;
        let bag: THREE.Group | null = null;
        if (isMom && strollerSrc) {
          stroller = strollerSrc.clone(true);
          stroller.position.set(0, 0, -0.78);
          pRoot.add(stroller);
        } else if (!isMom && !isKid && loadedPropsMap && idx % 3 !== 2) {
          bag = createVariedLuggageMesh(loadedPropsMap, `intl-passport-${idx}`, true);
          if (bag) pRoot.add(bag);
        }

        const rig = createHumanRigController(cloned.scene, cloned.animations, personality.walkClip);
        rig.update(0.016, 0, false, true, idx * 0.6);
        group.add(pRoot);

        passportTravelers.push({
          boothIdx: bi,
          slotIdx: si,
          root: pRoot,
          avatarRoot: cloned.scene,
          rig,
          personality,
          bag,
          stroller,
          isMomWithStroller: isMom,
          isKid,
          phaseOffset: (si / 4.0 + bi * 0.19) % 1.0,
        });
      }
    }

    update(0, 0.016, true);
  };

  const faceDir = (dx: number, dz: number) => Math.atan2(-dx, -dz);
  const _xferFrom = new THREE.Vector3();
  const _xferTo = new THREE.Vector3();
  const passportBoothXs = [-30.5, -26.0, -21.5] as const;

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
      signTex.image = signCanvas;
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

      if (u < 0.22) {
        const q = u / 0.22;
        const laneMidX = lane.tdcX + (tr.laneIdx % 2 === 0 ? -1.1 : 1.1);
        const startX = laneMidX + (tr.slotIdx % 2 === 0 ? -0.6 : 0.6);
        const startZ = 9.65;
        const endX = lane.tdcX + (lane.laneIdx % 2 === 0 ? -0.35 : 0.35);
        const endZ = 8.95;
        const stopGo = Math.sin(q * Math.PI * 4 + seed);
        const moving = stopGo > -0.20;
        const px = startX + (endX - startX) * q;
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
        const idP = (u - 0.22) / 0.08;
        const tx = lane.tdcX + (lane.laneIdx % 2 === 0 ? -0.35 : 0.35);
        const tz = 8.95;
        tdcBusy[lane.tdcX < 0 ? 0 : 1] = true;

        tr.root.position.set(tx, floor1Y, tz);
        tr.root.rotation.y = 0;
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
        const divP = (u - 0.30) / 0.12;
        const fromX = lane.tdcX + (lane.laneIdx % 2 === 0 ? -0.35 : 0.35);
        const loadSideSign = lane.portalX > lane.xrayX ? 1 : -1;
        const standX = lane.xrayX + loadSideSign * 1.15;
        const standZ = 5.65;

        if (divP < 0.45) {
          const w = divP / 0.45;
          const px = fromX + (standX - fromX) * w;
          const pz = 8.95 + (standZ - 8.95) * w;
          tr.root.position.set(px, floor1Y, pz);
          tr.root.rotation.y = faceDir(standX - fromX, standZ - 8.95);
          tr.rig.update(safeDt, 1.85 * p.speedMul, false, true, elapsed + seed);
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

    // ── 2. ANIMATE 28 DENSE SERPENTINE QUEUE PEOPLE (Moms with Baby Strollers, Kids & Travelers!) ──
    for (let qi = 0; qi < queueAgents.length; qi++) {
      const qa = queueAgents[qi];
      // Organic stop-and-go inching forward along each serpentine rope aisle!
      const wave = Math.sin(elapsed * 0.42 + qa.phase);
      const inchOffset = Math.sin(elapsed * 0.22 + qa.rowIdx * 1.4 + qa.corralSide) * 0.65;
      const shuffling = Math.cos(elapsed * 0.22 + qa.rowIdx * 1.4 + qa.corralSide) > 0.55;
      const kidBounce = qa.isKid ? Math.abs(Math.sin(elapsed * 5.2 + qa.phase)) * 0.055 : 0;
      const px = qa.baseX + qa.dirSign * inchOffset;
      const pz = qa.baseZ + (qa.isKid ? Math.sin(elapsed * 1.6 + qa.phase) * 0.14 : wave * 0.05);

      qa.root.position.set(px, floor1Y + kidBounce, pz);
      qa.root.rotation.y = faceDir(qa.dirSign, 0) + (qa.isKid ? Math.sin(elapsed * 1.4 + qa.phase) * 0.45 : Math.sin(elapsed * 0.5 + qa.phase) * 0.12);
      qa.rig.update(safeDt, shuffling ? 1.15 * qa.personality.speedMul : 0, false, true, elapsed + qa.phase);

      if (qa.isMomWithStroller) {
        applyStrollerPushPose(qa.avatarRoot, shuffling, elapsed + qa.phase);
        // Solid circles for BOTH Mom AND Baby Stroller in front of her!
        solidCircles.push({ x: px, z: pz, radius: 0.36 });
        solidCircles.push({ x: px + qa.dirSign * 0.74, z: pz, radius: 0.36 });
      } else {
        applyPersonMannerismPose(qa.avatarRoot, qa.personality, shuffling, elapsed + qa.phase, Boolean(qa.bag));
        if (qa.bag) {
          applyLuggagePullPose(qa.avatarRoot, qa.bag, shuffling, elapsed + qa.phase, false);
        }
        solidCircles.push({ x: px, z: pz, radius: qa.isKid ? 0.26 : 0.34 });
      }
    }

    // ── 3. ANIMATE 12 INTERNATIONAL TERMINAL PASSPORT CONTROL TRAVELERS ──
    for (let pi = 0; pi < passportTravelers.length; pi++) {
      const pt = passportTravelers[pi];
      const bx = passportBoothXs[pt.boothIdx];
      const slotX = bx + 0.95; // Walk-through inspection slot right beside the glass Passport Booth!
      const u = ((elapsed / 38.0) + pt.phaseOffset) % 1.0;
      const seed = 300 + pi * 11;

      let px = slotX;
      let pz = -26.0;
      let moving = true;
      let presenting = false;

      if (u < 0.42) {
        // Queuing inside the International Passport Control stanchion corral (z = -24.0 -> -28.6)
        const q = u / 0.42;
        const stopGo = Math.sin(q * Math.PI * 4 + seed);
        moving = stopGo > -0.25;
        px = slotX + Math.sin(q * Math.PI * 2 + seed) * 0.25;
        pz = -25.4 + (-28.8 - -25.4) * q;
        pt.root.rotation.y = 0; // Face -Z toward Passport Booth
      } else if (u < 0.64) {
        // Standing directly at CBP Passport Control window presenting passport & boarding pass!
        px = slotX;
        pz = -29.35;
        moving = false;
        presenting = true;
        passportBusy[pt.boothIdx] = true;
        pt.root.rotation.y = Math.PI * 0.35; // Turn slightly toward Passport Officer window
      } else {
        // Cleared International Border! Walk straight into International Concourse B (Gate B1 & Sky Club)!
        const ep = (u - 0.64) / 0.36;
        px = slotX + Math.sin(ep * Math.PI + seed) * 0.8;
        pz = -29.35 + (-36.5 - -29.35) * ep;
        pt.root.rotation.y = 0;
      }

      const kidHop = pt.isKid ? Math.abs(Math.sin(elapsed * 5.0 + seed)) * 0.05 : 0;
      pt.root.position.set(px, floor1Y + kidHop, pz);
      pt.rig.update(safeDt, moving ? 1.55 * pt.personality.speedMul : 0, false, true, elapsed + seed);
      if (pt.isMomWithStroller) {
        applyStrollerPushPose(pt.avatarRoot, moving, elapsed + seed);
        solidCircles.push({ x: px, z: pz, radius: 0.36 });
        solidCircles.push({ x: px, z: pz - 0.74, radius: 0.36 });
      } else {
        if (presenting) {
          applySecurityGesturePose(pt.avatarRoot, 'present_id', elapsed, 0.92);
        } else {
          applyPersonMannerismPose(pt.avatarRoot, pt.personality, moving, elapsed + seed, Boolean(pt.bag));
        }
        if (pt.bag) {
          applyLuggagePullPose(pt.avatarRoot, pt.bag, moving, elapsed + seed, false);
        }
        solidCircles.push({ x: px, z: pz, radius: pt.isKid ? 0.26 : 0.34 });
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
    attachProps,
    attachNpcs,
    update,
    getDynamicSolidCircles: () => solidCircles,
  };
}
