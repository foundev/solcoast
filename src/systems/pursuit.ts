import * as THREE from 'three';
import {
  clamp,
  distXZ,
  forwardFromYaw,
  lerp,
  lerpAngle,
  resolveCircleAABB,
  wrapAngle,
  yawFromDir,
  type AABB,
} from '../core/math';
import { computeTumblePivotY } from '../core/physics';
import { forEachNearbyAABB } from '../core/spatialGrid';
import { applyGroundedPose, createHumanRigController, type HumanRigController } from '../entities/humanRig';
import type {
  ClonedPerson,
  NpcUniformKind,
  PoliceVehicleModelKind,
} from '../world/assets';
import {
  getDistrictAt,
  getGroundHeight,
  isDeepWater,
  PRECINCT_DISPATCH_BAYS,
  PRECINCT_YARD,
  precinctEgressWaypoints,
} from '../world/cityData';
import { applyHealthDamage, computeVehicleCollisionDamage } from '../core/health';
import { createContactShadowTexture } from '../world/textures';
import type { DistrictId, TrafficNode } from '../world/types';

export type WantedLevel = 0 | 1 | 2 | 3 | 4 | 5;
export type PursuitPhase = 'clear' | 'dispatched' | 'chase' | 'searching';
export type DistrictPolicingTier = 'high-security' | 'standard' | 'low-priority' | 'sparse';

export interface DistrictPoliceProfile {
  tier: DistrictPolicingTier;
  /** Seconds before dispatched units arrive when no patrol officer witnessed the crime on-scene */
  baseEtaSec: number;
  label: string;
}

export type LawOffenseKind =
  | 'car-theft'
  | 'assault'
  | 'vehicular-assault'
  | 'reckless-driving'
  | 'ram-cruiser'
  | 'excessive-speeding'
  | 'assault-officer'
  | 'resisting-arrest'
  | 'heist-alarm';

export interface OffenseReportResult {
  escalated: boolean;
  heatLevel: WantedLevel;
  chargeLabel: string;
  dispatchLine: string;
  witnessedOnScene: boolean;
  dispatchEtaSec: number;
}

export interface PursuitCruiser {
  id: number;
  active: boolean;
  isAmbientPatrol: boolean;
  modelKind: 'suv' | 'ev' | 'gt';
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  speed: number;
  prevSpeed: number;
  prevYaw: number;
  pitchTilt: number;
  rollTilt: number;
  braking: boolean;
  maxSpeed: number;
  stuckTimer: number;
  patrolWpIndex: number;
  officerDeployed: boolean;
  /** Officer id deployed from this cruiser (-1 = none). The cruiser parks driverless while deployed. */
  deployedOfficerId: number;
  /** Whether THIS unit currently has line-of-sight visual lock on the player */
  hasVisual: boolean;
  /** Vision cone reach in meters */
  visionRange: number;
  /** Half-angle of forward vision cone in radians */
  visionHalfAngle: number;
  /** Active road-graph navigation waypoint node IDs */
  routeNodeIds: number[];
  /** Precinct-yard egress waypoints (bay -> aisle -> south gate -> street) while rolling out of the secure lot; empty once on the road graph */
  egressWaypoints: { x: number; z: number }[];
  repathTimer: number;
  reverseTimer: number;
  reverseSteerDir: number;
  searchTargetX: number;
  searchTargetZ: number;
  searchHoldTimer: number;
}

export interface PoliceOfficer {
  id: number;
  role: 'beat' | 'pursuit';
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  speed: number;
  /** Real ground-displacement speed (m/s) used to drive foot-synced mocap animation */
  actualSpeed: number;
  homeX: number;
  homeZ: number;
  patrolEndX: number;
  patrolEndZ: number;
  patrolForward: boolean;
  staggerTimer: number;
  downedTimer: number;
  fallPitch: number;
  doorExitTimer: number;
  doorExitDirX: number;
  doorExitDirZ: number;
  pendingHitReact: boolean;
  hitCount: number;
  avatarVariant: number;
  hasVisual: boolean;
  visionRange: number;
  visionHalfAngle: number;
  searchScanYaw: number;
  searchScanTimer: number;
}

export interface PursuitHelicopter {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  pitchTilt: number;
  rollTilt: number;
  orbitAngle: number;
  rotorAngle: number;
  tailRotorAngle: number;
  spotX: number;
  spotY: number;
  spotZ: number;
  spotRadius: number;
  hasVisual: boolean;
}

export interface PursuitUpdateOptions {
  playerSpeedMps?: number;
  inVehicle?: boolean;
  playerSpeedMph?: number;
  playerDowned?: boolean;
  playerVx?: number;
  playerVz?: number;
}

export interface PursuitUpdateEvent {
  type:
    | 'heat-dropped'
    | 'evaded'
    | 'contact'
    | 'busted'
    | 'speeding-spotted'
    | 'lost-sight'
    | 'spotted'
    | 'units-arrived'
    | 'pulled-out'
    | 'helicopter-deployed';
  heatLevel: number;
  message?: string;
  fineCash?: number;
  charges?: string[];
  releaseX?: number;
  releaseZ?: number;
  releaseYaw?: number;
}

export interface OfficerMeleeHitResult {
  officerId: number;
  knockout: boolean;
  x: number;
  z: number;
}

export const METRO_PRECINCT_RELEASE = {
  x: -215.5,
  z: -155.0,
  yaw: Math.PI * 0.5,
};

/** Biscayne Coastal Medical Center front entrance (main Sol Coast hospital). */
export const HOSPITAL_RELEASE = {
  x: -215.5,
  z: -65.0,
  yaw: Math.PI * 0.5,
};

const MAX_PURSUIT_CRUISERS = 8;
const ARREST_SECONDS = 2.6;
const VISUAL_MEMORY_SEC = 2.2;
const DISPATCH_INITIAL_LOCK_SEC = 2.8;
const RESPOT_FAR_DELAY_SEC = 0.35;
const INDOOR_STAKED_OUT_SEC = 8.0;
const POST_RELEASE_GRACE_SEC = 5.0;

/** Total time spent out of sight in SEARCHING phase to clear the entire Wanted Level. */
const EVADE_SECONDS_BY_STAR: Record<WantedLevel, number> = {
  0: 0,
  1: 11,
  2: 16,
  3: 22,
  4: 28,
  5: 34,
};

const FINE_BY_STAR: Record<WantedLevel, number> = {
  0: 0,
  1: 250,
  2: 600,
  3: 1200,
  4: 2000,
  5: 3000,
};

/**
 * Realistic street-pursuit cruiser top speeds (m/s).
 * Even at 5 stars, metro interceptors top out around ~98 MPH so real sports cars and smart cornering
 * can genuinely pull away instead of facing arcade super-cars.
 */
const CRUISER_MAX_SPEED_BY_STAR: Record<WantedLevel, { suv: number; ev: number; gt: number }> = {
  0: { suv: 25, ev: 27, gt: 29 },
  1: { suv: 26, ev: 28, gt: 30 },
  2: { suv: 29, ev: 31, gt: 33 },
  3: { suv: 32, ev: 34, gt: 37 },
  4: { suv: 35, ev: 37, gt: 40 },
  5: { suv: 38, ev: 41, gt: 44 },
};

/**
 * Realistic district-tiered 911 response times across all 21 Sol Coast neighborhoods.
 * Wealthy / civic / financial / casino districts get fast dispatch (~12–25s);
 * standard commercial districts take ~32–44s; industrial / warehouse / airfield take ~55–65s;
 * docks & western outskirts take ~85–95s unless a patrol unit happens to be right there!
 */
const DISTRICT_POLICE_PROFILES: Record<DistrictId, DistrictPoliceProfile> = {
  'midtown-medical': { tier: 'high-security', baseEtaSec: 12, label: 'Metro Precinct Sector' },
  'downtown-biscayne': { tier: 'high-security', baseEtaSec: 18, label: 'Financial District' },
  'emerald-cay': { tier: 'high-security', baseEtaSec: 20, label: 'Casino Resort Security' },
  'pelican-cay': { tier: 'standard', baseEtaSec: 44, label: 'Reef Coast Watch' },
  'key-sol': { tier: 'high-security', baseEtaSec: 22, label: 'Private Island Patrol' },
  'bayview-heights': { tier: 'high-security', baseEtaSec: 24, label: 'Upscale Ridge Sector' },
  'sunset-hills': { tier: 'high-security', baseEtaSec: 25, label: 'Hilltop Estates Sector' },

  'ocean-drive': { tier: 'standard', baseEtaSec: 32, label: 'Resort Strip' },
  'palm-plaza': { tier: 'standard', baseEtaSec: 34, label: 'Midtown Square' },
  'neon-strip': { tier: 'standard', baseEtaSec: 36, label: 'Nightlife Corridor' },
  'marina-cove': { tier: 'standard', baseEtaSec: 38, label: 'Harbor Waterfront' },
  'sol-beach': { tier: 'standard', baseEtaSec: 38, label: 'Beachfront' },
  'coral-heights': { tier: 'standard', baseEtaSec: 40, label: 'Residential District' },
  'north-beach': { tier: 'standard', baseEtaSec: 40, label: 'North Beach' },
  'starlight-key': { tier: 'standard', baseEtaSec: 42, label: 'Outer Causeway Island' },
  'coconut-grove': { tier: 'standard', baseEtaSec: 42, label: 'Garden Suburbs' },
  'south-pier': { tier: 'standard', baseEtaSec: 44, label: 'South Pier' },

  'wynwood-arts': { tier: 'low-priority', baseEtaSec: 55, label: 'Warehouse Arts District' },
  'north-highlands': { tier: 'low-priority', baseEtaSec: 60, label: 'Northern Coastal Bluffs' },
  'sol-airfield': { tier: 'low-priority', baseEtaSec: 65, label: 'Remote Airfield Sector' },

  'port-sol': { tier: 'sparse', baseEtaSec: 85, label: 'Industrial Cargo Docks' },
  'everglade-edge': { tier: 'sparse', baseEtaSec: 95, label: 'Western Outskirts' },
  'palmetto-estates': { tier: 'high-security', baseEtaSec: 26, label: 'Gated Estates Security Liaison' },
  'sunset-village': { tier: 'sparse', baseEtaSec: 80, label: 'North Plains Outskirts' },
};

export function getDistrictPoliceProfile(districtId: DistrictId): DistrictPoliceProfile {
  return DISTRICT_POLICE_PROFILES[districtId] ?? DISTRICT_POLICE_PROFILES['ocean-drive'];
}

const OFFENSE_CONFIG: Record<
  LawOffenseKind,
  {
    minStar: WantedLevel;
    addStar: number;
    cooldownSec: number;
    charge: string;
    dispatch: string;
    alwaysImmediate: boolean;
  }
> = {
  'car-theft': {
    minStar: 1,
    addStar: 1,
    cooldownSec: 4.0,
    charge: 'Grand Auto Theft',
    dispatch: '911 Call: Stolen vehicle reported',
    alwaysImmediate: false,
  },
  assault: {
    minStar: 1,
    addStar: 1,
    cooldownSec: 4.5,
    charge: 'Public Assault & Battery',
    dispatch: '911 Call: Street disturbance reported',
    alwaysImmediate: false,
  },
  'vehicular-assault': {
    minStar: 2,
    addStar: 1,
    cooldownSec: 4.0,
    charge: 'Felony Hit-and-Run',
    dispatch: '911 Call: Felony hit-and-run reported',
    alwaysImmediate: false,
  },
  'reckless-driving': {
    minStar: 1,
    addStar: 1,
    cooldownSec: 7.0,
    charge: 'Reckless Driving & Property Damage',
    dispatch: '911 Call: Reckless driver causing collisions',
    alwaysImmediate: false,
  },
  'ram-cruiser': {
    minStar: 2,
    addStar: 1,
    cooldownSec: 4.0,
    charge: 'Ramming a Metro Patrol Cruiser',
    dispatch: 'SCPD Dispatch: Suspect rammed a patrol cruiser — Code 3 pursuit live!',
    alwaysImmediate: true,
  },
  'excessive-speeding': {
    minStar: 1,
    addStar: 0,
    cooldownSec: 12.0,
    charge: 'Felony Speeding (95+ MPH)',
    dispatch: 'SCPD Radar: Vehicle clocked over 95 MPH past a patrol unit — lights on!',
    alwaysImmediate: true,
  },
  'assault-officer': {
    minStar: 3,
    addStar: 1,
    cooldownSec: 3.5,
    charge: 'Assaulting a Police Officer',
    dispatch: 'SCPD Priority 1: Officer assaulted! Nearby tactical units converge!',
    alwaysImmediate: true,
  },
  'resisting-arrest': {
    minStar: 2,
    addStar: 1,
    cooldownSec: 6.0,
    charge: 'Evading & Resisting Arrest',
    dispatch: 'SCPD Dispatch: Suspect fled arrest — escalating pursuit!',
    alwaysImmediate: true,
  },
  'heist-alarm': {
    minStar: 3,
    addStar: 0,
    cooldownSec: 4.0,
    charge: 'High-Priority Security Alarm',
    dispatch: 'SCPD Priority 1: Silent alarm triggered — metro interceptors swarming!',
    alwaysImmediate: true,
  },
};

/** 4 continuous road-loop routes for ambient Sol Coast Metro Police beat cruisers. */
const AMBIENT_PATROL_ROUTES: { x: number; z: number }[][] = [
  // Ocean Drive & Collins Resort Strip
  [
    { x: 140, z: 145 },
    { x: 140, z: -185 },
    { x: 70, z: -185 },
    { x: 70, z: 145 },
  ],
  // Downtown Biscayne & Metro Precinct Loop
  [
    { x: -200, z: -200 },
    { x: -110, z: -200 },
    { x: -110, z: 70 },
    { x: -200, z: 70 },
  ],
  // Neon Strip & Marina Waterfront Beat
  [
    { x: -20, z: -200 },
    { x: -20, z: 160 },
    { x: -200, z: 160 },
    { x: -200, z: -20 },
  ],
  // Key Sol Causeway & North Beach Corridor
  [
    { x: 140, z: -200 },
    { x: 262, z: -200 },
    { x: 262, z: -255 },
    { x: 338, z: -255 },
    { x: 338, z: -200 },
    { x: 140, z: -200 },
  ],
];

/** 6 uniformed beat officers stationed on landmark sidewalks across Sol Coast (off road asphalt!). */
const BEAT_OFFICER_POSTS: { x: number; z: number; endX: number; endZ: number }[] = [
  // 1. Sol Coast Metro Precinct front steps
  { x: -212.5, z: -148.0, endX: -212.5, endZ: -168.0 },
  // 2. Biscayne Reserve Bank sidewalk
  { x: -123.0, z: -56.0, endX: -123.0, endZ: -78.0 },
  // 3. Ocean Drive / Hotel Solaire boardwalk corner
  { x: 129.0, z: -50.0, endX: 129.0, endZ: -76.0 },
  // 4. Palm Plaza Park north walk
  { x: 12.0, z: 6.0, endX: 40.0, endZ: 6.0 },
  // 5. Marina Cove Promenade
  { x: -12.0, z: 174.0, endX: 28.0, endZ: 174.0 },
  // 6. Emerald Royale Casino walkway
  { x: 486.0, z: -188.0, endX: 486.0, endZ: -212.0 },
];

// ─── 2D SEGMENT-VS-BUILDING LINE-OF-SIGHT & ROAD-GRAPH PATHFINDING ────────────

function segmentIntersectsAABB2D(
  ax: number,
  az: number,
  dx: number,
  dz: number,
  box: AABB,
): boolean {
  let tMin = 0.02;
  let tMax = 0.98;

  if (Math.abs(dx) < 1e-6) {
    if (ax < box.minX || ax > box.maxX) return false;
  } else {
    const inv = 1 / dx;
    let t1 = (box.minX - ax) * inv;
    let t2 = (box.maxX - ax) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return false;
  }

  if (Math.abs(dz) < 1e-6) {
    if (az < box.minZ || az > box.maxZ) return false;
  } else {
    const inv = 1 / dz;
    let t1 = (box.minZ - az) * inv;
    let t2 = (box.maxZ - az) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return false;
  }

  return tMax >= tMin;
}

/**
 * Exact 2D raycast against tall building/wall AABBs (`height >= 2.0m`).
 * Returns `true` when there is an unobstructed line-of-sight between `(ax, az)` and `(bx, bz)`.
 */
export function hasLineOfSight(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  colliders: readonly AABB[],
): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  const distSq = dx * dx + dz * dz;
  if (distSq < 0.04) return true;

  const midX = (ax + bx) * 0.5;
  const midZ = (az + bz) * 0.5;
  const radius = Math.max(Math.abs(dx), Math.abs(dz)) * 0.5 + 1.5;

  let blocked = false;
  forEachNearbyAABB(colliders, midX, midZ, radius, (box) => {
    if (blocked) return;
    if (box.maxY - box.minY < 2.0) return;
    if (segmentIntersectsAABB2D(ax, az, dx, dz, box)) {
      blocked = true;
    }
  });
  return !blocked;
}

function canUnitSeeTarget(
  ux: number,
  uz: number,
  uyaw: number,
  baseRange: number,
  halfAngle: number,
  peripheralRange: number,
  tx: number,
  tz: number,
  colliders: readonly AABB[],
  targetInVehicle: boolean,
  targetSpeedMps: number,
): boolean {
  const stealthMult = targetInVehicle ? 1.0 : targetSpeedMps < 3.5 ? 0.72 : 0.86;
  const effectiveRange = baseRange * stealthMult;
  const effectivePeripheral = peripheralRange * stealthMult;

  const dx = tx - ux;
  const dz = tz - uz;
  const dSq = dx * dx + dz * dz;
  if (dSq > effectiveRange * effectiveRange) return false;

  const d = Math.sqrt(dSq);
  if (d > effectivePeripheral) {
    const angleToTarget = yawFromDir(dx, dz);
    if (Math.abs(wrapAngle(angleToTarget - uyaw)) > halfAngle) {
      return false;
    }
  }

  return hasLineOfSight(ux, uz, tx, tz, colliders);
}

interface RoadGraphIndex {
  byId: Map<number, TrafficNode>;
  nodes: readonly TrafficNode[];
}

const roadGraphCache = new WeakMap<readonly TrafficNode[], RoadGraphIndex>();

function getRoadGraphIndex(nodes: readonly TrafficNode[]): RoadGraphIndex {
  let cached = roadGraphCache.get(nodes);
  if (!cached || cached.nodes.length !== nodes.length) {
    const byId = new Map<number, TrafficNode>();
    for (let i = 0; i < nodes.length; i++) {
      byId.set(nodes[i].id, nodes[i]);
    }
    cached = { byId, nodes };
    roadGraphCache.set(nodes, cached);
  }
  return cached;
}

function findNearestRoadNode(nodes: readonly TrafficNode[], x: number, z: number): TrafficNode | null {
  let best: TrafficNode | null = null;
  let bestDSq = Infinity;
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    const dx = n.x - x;
    const dz = n.z - z;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDSq) {
      bestDSq = dSq;
      best = n;
    }
  }
  return best;
}

/** Fast bounded BFS shortest road path on the city's TrafficNode graph. */
function computeRoadPath(
  nodes: readonly TrafficNode[],
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
): number[] {
  if (nodes.length === 0) return [];
  const start = findNearestRoadNode(nodes, fromX, fromZ);
  const goal = findNearestRoadNode(nodes, toX, toZ);
  if (!start || !goal) return [];
  if (start.id === goal.id) return [goal.id];

  const { byId } = getRoadGraphIndex(nodes);
  const parent = new Map<number, number>();
  const queue: number[] = [start.id];
  parent.set(start.id, -1);

  let found = false;
  let closestId = start.id;
  let closestGoalDSq = (start.x - goal.x) ** 2 + (start.z - goal.z) ** 2;
  let head = 0;

  while (head < queue.length && head < 160) {
    const curId = queue[head++];
    if (curId === goal.id) {
      found = true;
      break;
    }
    const cur = byId.get(curId);
    if (!cur) continue;
    for (let i = 0; i < cur.neighbors.length; i++) {
      const nbId = cur.neighbors[i];
      if (parent.has(nbId)) continue;
      const nb = byId.get(nbId);
      if (!nb) continue;
      parent.set(nbId, curId);
      const dSq = (nb.x - goal.x) ** 2 + (nb.z - goal.z) ** 2;
      if (dSq < closestGoalDSq) {
        closestGoalDSq = dSq;
        closestId = nbId;
      }
      queue.push(nbId);
    }
  }

  const endId = found ? goal.id : closestId;
  const rev: number[] = [];
  let walk = endId;
  while (walk !== -1 && rev.length < 18) {
    rev.push(walk);
    walk = parent.get(walk) ?? -1;
  }
  rev.reverse();
  if (rev.length > 1 && distXZ(fromX, fromZ, start.x, start.z) < 12) {
    rev.shift();
  }
  return rev;
}

/** Multi-whisker local building avoidance steering adjustment so units curve smoothly around corners. */
function computeAvoidanceYaw(
  x: number,
  z: number,
  desiredYaw: number,
  probeDist: number,
  colliders: readonly AABB[],
): number {
  const fwd = forwardFromYaw(desiredYaw);
  const centerClear = hasLineOfSight(x, z, x + fwd.x * probeDist, z + fwd.z * probeDist, colliders);
  if (centerClear) return desiredYaw;

  const offsets = [0.48, -0.48, 0.92, -0.92, 1.35, -1.35];
  for (let i = 0; i < offsets.length; i++) {
    const testYaw = wrapAngle(desiredYaw + offsets[i]);
    const tf = forwardFromYaw(testYaw);
    if (hasLineOfSight(x, z, x + tf.x * probeDist, z + tf.z * probeDist, colliders)) {
      return testYaw;
    }
  }
  return desiredYaw;
}

function getTargetCruiserCount(level: WantedLevel): number {
  return level === 0 ? 0 : level <= 3 ? level * 2 : level === 4 ? 7 : 8;
}

export class PursuitManager {
  public heatLevel: WantedLevel = 0;
  public phase: PursuitPhase = 'clear';
  public evadeProgressSec = 0;
  /** Seconds remaining until dispatched units arrive at an unwitnessed crime scene (0 when already on-scene) */
  public dispatchEtaSec = 0;
  public dispatchTotalSec = 0;
  public dispatchDistrictName = '';
  /** 0..1 live arrest progress when pinned by nearby police officers/cruisers */
  public arrestProgress = 0;
  public isBeingArrested = false;
  public isEvading = false;
  public nearestPoliceDist = Infinity;
  public nearestChasingCruiser: { x: number; z: number; dist: number } | null = null;
  public rapSheet: string[] = [];
  public lastChargeLabel: string | null = null;

  /** Last Known Position (LKP) / reported crime scene coordinates */
  public lastKnownX = 0;
  public lastKnownZ = 0;
  public lastKnownVx = 0;
  public lastKnownVz = 0;
  public hasLastKnown = false;

  /** True when police actually saw the player enter an indoor building and are staking out the entrance */
  public indoorStakedOut = false;

  /** Active pursuit interceptor pool (level 1->2, 2->4, 3->6, 4->7, 5->8) */
  public readonly cruisers: PursuitCruiser[] = [];
  /** Always-present ambient Sol Coast Metro Police beat cruisers */
  public readonly patrolCruisers: PursuitCruiser[] = [];
  /** Uniformed beat + deployed tactical foot officers */
  public readonly officers: PoliceOfficer[] = [];
  /** 5-Star SCPD Air-1 Tactical Police Helicopter with sweeping spotlight */
  public readonly helicopter: PursuitHelicopter = {
    active: false,
    x: 0,
    y: 48,
    z: 0,
    vx: 0,
    vz: 0,
    yaw: 0,
    pitchTilt: 0,
    rollTilt: 0,
    orbitAngle: 0,
    rotorAngle: 0,
    tailRotorAngle: 0,
    spotX: 0,
    spotY: 0,
    spotZ: 0,
    spotRadius: 10.5,
    hasVisual: false,
  };

  private helicopterAnnounced = false;
  private contactCooldown = 0;
  private offenseCooldowns = new Map<LawOffenseKind, number>();
  private civilianCollisionsCount = 0;
  private civilianCollisionDecay = 0;
  private resistedArrestThisChase = false;
  private visualMemorySec = 0;
  private respotAccumSec = 0;
  private indoorStakeoutTimer = 0;
  private wasInInterior = false;
  private postReleaseGraceSec = 0;
  /** Seconds a deployed officer has been standing at the driver's window of the stopped suspect car */
  private carPullOutTimer = 0;
  /** Whether the pull-out already fired for this stop (re-arms once the player is driving fast again) */
  private pulledOutThisStop = false;
  /** Cooldown between cruiser-impact disable-damage applications (one solid hit, not per touching frame) */
  private disableDamageCooldown = 0;

  constructor() {
    for (let i = 0; i < MAX_PURSUIT_CRUISERS; i++) {
      // Mix of Metro Interceptor SUVs, sleek 4-door Metro Sedans (ev), and high-star GT Interceptors
      const modelKind: 'suv' | 'ev' | 'gt' = i % 3 === 0 ? 'suv' : i % 3 === 1 ? 'ev' : 'gt';
      this.cruisers.push({
        id: i,
        active: false,
        isAmbientPatrol: false,
        modelKind,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vz: 0,
        yaw: 0,
        speed: 0,
        prevSpeed: 0,
        prevYaw: 0,
        pitchTilt: 0,
        rollTilt: 0,
        braking: false,
        maxSpeed: CRUISER_MAX_SPEED_BY_STAR[1][modelKind],
        stuckTimer: 0,
        patrolWpIndex: 0,
        officerDeployed: false,
        deployedOfficerId: -1,
        hasVisual: false,
        visionRange: 82,
        visionHalfAngle: 1.06,
        routeNodeIds: [],
        egressWaypoints: [],
        repathTimer: 0,
        reverseTimer: 0,
        reverseSteerDir: 1,
        searchTargetX: 0,
        searchTargetZ: 0,
        searchHoldTimer: 0,
      });
    }

    for (let i = 0; i < AMBIENT_PATROL_ROUTES.length; i++) {
      const start = AMBIENT_PATROL_ROUTES[i][0];
      const next = AMBIENT_PATROL_ROUTES[i][1];
      const modelKind: 'suv' | 'ev' = i % 2 === 0 ? 'suv' : 'ev';
      const initYaw = yawFromDir(next.x - start.x, next.z - start.z);
      this.patrolCruisers.push({
        id: 100 + i,
        active: true,
        isAmbientPatrol: true,
        modelKind,
        x: start.x,
        y: getGroundHeight(start.x, start.z),
        z: start.z,
        vx: 0,
        vz: 0,
        yaw: initYaw,
        speed: 11.5,
        prevSpeed: 11.5,
        prevYaw: initYaw,
        pitchTilt: 0,
        rollTilt: 0,
        braking: false,
        maxSpeed: CRUISER_MAX_SPEED_BY_STAR[1][modelKind],
        stuckTimer: 0,
        patrolWpIndex: 1,
        officerDeployed: false,
        deployedOfficerId: -1,
        hasVisual: false,
        visionRange: 74,
        visionHalfAngle: 1.04,
        routeNodeIds: [],
        egressWaypoints: [],
        repathTimer: 0,
        reverseTimer: 0,
        reverseSteerDir: 1,
        searchTargetX: start.x,
        searchTargetZ: start.z,
        searchHoldTimer: 0,
      });
    }

    // 6 permanent beat officers + 4 deployable pursuit officers
    for (let i = 0; i < BEAT_OFFICER_POSTS.length; i++) {
      const post = BEAT_OFFICER_POSTS[i];
      this.officers.push({
        id: i,
        role: 'beat',
        active: true,
        x: post.x,
        y: getGroundHeight(post.x, post.z),
        z: post.z,
        vx: 0,
        vz: 0,
        yaw: yawFromDir(post.endX - post.x, post.endZ - post.z),
        speed: 0,
        actualSpeed: 0,
        homeX: post.x,
        homeZ: post.z,
        patrolEndX: post.endX,
        patrolEndZ: post.endZ,
        patrolForward: true,
        staggerTimer: 0,
        downedTimer: 0,
        fallPitch: 0,
        doorExitTimer: 0,
        doorExitDirX: 0,
        doorExitDirZ: 0,
        pendingHitReact: false,
        hitCount: 0,
        avatarVariant: i,
        hasVisual: false,
        visionRange: 44,
        visionHalfAngle: 1.04,
        searchScanYaw: 0,
        searchScanTimer: 0,
      });
    }
    for (let i = 0; i < 4; i++) {
      this.officers.push({
        id: 20 + i,
        role: 'pursuit',
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vz: 0,
        yaw: 0,
        speed: 0,
        actualSpeed: 0,
        homeX: 0,
        homeZ: 0,
        patrolEndX: 0,
        patrolEndZ: 0,
        patrolForward: true,
        staggerTimer: 0,
        downedTimer: 0,
        fallPitch: 0,
        doorExitTimer: 0,
        doorExitDirX: 0,
        doorExitDirZ: 0,
        pendingHitReact: false,
        hitCount: 0,
        avatarVariant: i + 10,
        hasVisual: false,
        visionRange: 46,
        visionHalfAngle: 1.06,
        searchScanYaw: 0,
        searchScanTimer: 0,
      });
    }
  }

  public getEvadeDurationSec(): number {
    return EVADE_SECONDS_BY_STAR[this.heatLevel];
  }

  public getEvadeProgressNormalized(): number {
    const dur = this.getEvadeDurationSec();
    if (dur <= 0) return 0;
    return clamp(this.evadeProgressSec / dur, 0, 1);
  }

  public getDispatchProgressNormalized(): number {
    if (this.dispatchTotalSec <= 0) return 0;
    return clamp(1 - this.dispatchEtaSec / this.dispatchTotalSec, 0, 1);
  }

  public getFineForCurrentLevel(): number {
    return FINE_BY_STAR[this.heatLevel];
  }

  /**
   * Returns true if any patrol cruiser, beat officer, or active pursuit unit is on-scene
   * near `(x, z)` with unobstructed line-of-sight (or close proximity if no colliders provided).
   */
  public isWitnessedByOnScenePatrol(
    x: number,
    z: number,
    colliders: readonly AABB[] = [],
  ): boolean {
    for (const pc of this.patrolCruisers) {
      if (!pc.active) continue;
      if (distXZ(pc.x, pc.z, x, z) <= 78 && hasLineOfSight(pc.x, pc.z, x, z, colliders)) {
        return true;
      }
    }
    for (const c of this.cruisers) {
      if (!c.active) continue;
      if (distXZ(c.x, c.z, x, z) <= 92 && hasLineOfSight(c.x, c.z, x, z, colliders)) {
        return true;
      }
    }
    for (const off of this.officers) {
      if (!off.active || off.downedTimer > 0) continue;
      if (distXZ(off.x, off.z, x, z) <= 54 && hasLineOfSight(off.x, off.z, x, z, colliders)) {
        return true;
      }
    }
    return false;
  }

  private activateCruisersForLevel(
    level: WantedLevel,
    nodes: TrafficNode[],
    refX: number,
    refZ: number,
  ): void {
    const targetCount = getTargetCruiserCount(level);
    const speedCaps = CRUISER_MAX_SPEED_BY_STAR[level];

    for (let i = 0; i < this.cruisers.length; i++) {
      const c = this.cruisers[i];
      if (i < targetCount) {
        if (!c.active) {
          this.spawnCruiser(c, nodes, refX, refZ, i);
        }
        c.maxSpeed = speedCaps[c.modelKind];
      } else {
        c.active = false;
        c.speed = 0;
        c.officerDeployed = false;
        c.deployedOfficerId = -1;
        c.hasVisual = false;
        c.routeNodeIds = [];
        c.egressWaypoints = [];
      }
    }

    for (const pc of this.patrolCruisers) {
      pc.maxSpeed = speedCaps[pc.modelKind];
    }

    // 5-Star Lockdown automatically scrambles SCPD Air-1 Police Helicopter!
    if (level >= 5) {
      if (!this.helicopter.active) {
        this.deployHelicopter(refX, refZ);
      }
    } else if (this.helicopter.active) {
      this.helicopter.active = false;
      this.helicopter.hasVisual = false;
      this.helicopterAnnounced = false;
    }
  }

  private deployHelicopter(refX: number, refZ: number): void {
    const h = this.helicopter;
    // Air-1 is based at the Metro Precinct helipad: it spools up on the pad in the
    // secure yard, lifts, and flies out to join the pursuit (stepHelicopter climbs
    // it to patrol altitude and steers it onto the orbit around the player).
    const pad = PRECINCT_YARD.helipad;
    const groundY = getGroundHeight(pad.x, pad.z);
    h.active = true;
    h.x = pad.x;
    h.z = pad.z;
    h.y = groundY + 10;
    h.vx = 0;
    h.vz = 0;
    h.yaw = yawFromDir(refX - pad.x, refZ - pad.z);
    h.pitchTilt = -0.1;
    h.rollTilt = 0;
    h.orbitAngle = Math.atan2(pad.z - refZ, pad.x - refX);
    h.spotX = refX;
    h.spotZ = refZ;
    h.spotY = getGroundHeight(refX, refZ);
    h.hasVisual = false;
    this.helicopterAnnounced = false;
  }

  private stepHelicopter(
    dt: number,
    playerX: number,
    playerZ: number,
    inInterior: boolean,
    opts?: PursuitUpdateOptions,
  ): { sawPlayer: boolean; distToPlayer: number } {
    const h = this.helicopter;
    if (!h.active) return { sawPlayer: false, distToPlayer: Infinity };

    const safeDt = Math.max(dt, 1e-4);
    h.rotorAngle = (h.rotorAngle + dt * 26.0) % (Math.PI * 2);
    h.tailRotorAngle = (h.tailRotorAngle + dt * 52.0) % (Math.PI * 2);

    const isSearching = this.phase === 'searching' || inInterior;
    const centerX = isSearching ? this.lastKnownX : playerX;
    const centerZ = isSearching ? this.lastKnownZ : playerZ;
    const orbitRadius = isSearching ? 54 : 34;
    const orbitSpeed = isSearching ? 0.42 : 0.56;
    h.orbitAngle = (h.orbitAngle + dt * orbitSpeed) % (Math.PI * 2);

    const goalX = centerX + Math.cos(h.orbitAngle) * orbitRadius;
    const goalZ = centerZ + Math.sin(h.orbitAngle) * orbitRadius;
    const dx = goalX - h.x;
    const dz = goalZ - h.z;
    const distGoal = Math.hypot(dx, dz);

    // Helicopter top cruise speed capped at 36 m/s (~80 MPH) so fast sports/supercars CAN genuinely outrun Air-1!
    const maxCruise = isSearching ? 24 : 36;
    const desiredSpeed = Math.min(maxCruise, distGoal * 1.15);
    const desiredVx = distGoal > 0.5 ? (dx / distGoal) * desiredSpeed : 0;
    const desiredVz = distGoal > 0.5 ? (dz / distGoal) * desiredSpeed : 0;
    const velSmooth = clamp(dt * 2.2, 0, 1);
    h.vx = lerp(h.vx, desiredVx, velSmooth);
    h.vz = lerp(h.vz, desiredVz, velSmooth);
    h.x += h.vx * dt;
    h.z += h.vz * dt;

    const groundBelow = getGroundHeight(h.x, h.z);
    const targetAlt = groundBelow + (isSearching ? 49 : 43);
    h.y = lerp(h.y, targetAlt, clamp(dt * 2.5, 0, 1));

    const horizSpeed = Math.hypot(h.vx, h.vz);
    const desiredYaw =
      horizSpeed > 3.5 ? yawFromDir(h.vx, h.vz) : yawFromDir(centerX - h.x, centerZ - h.z);
    const yawDiff = wrapAngle(desiredYaw - h.yaw);
    h.yaw = lerpAngle(h.yaw, desiredYaw, clamp(dt * 2.8, 0, 1));
    h.pitchTilt = lerp(h.pitchTilt, -clamp(horizSpeed / 38, 0, 1) * 0.16, clamp(dt * 4.0, 0, 1));
    h.rollTilt = lerp(h.rollTilt, clamp(yawDiff * 0.55, -0.32, 0.32), clamp(dt * 4.5, 0, 1));

    // Sweeping spotlight ground pool:
    // - In CHASE: tracks player smoothly with realistic slew lag (sharp turns & high speed can break beam!)
    // - In SEARCHING: sweeps in a wide search pattern around LKP (NEVER psychically tracking hidden player!)
    let targetSpotX = this.lastKnownX;
    let targetSpotZ = this.lastKnownZ;
    if (isSearching) {
      const sweepR = 26 + Math.sin(h.orbitAngle * 2.1) * 18;
      targetSpotX = this.lastKnownX + Math.cos(h.orbitAngle * 1.65) * sweepR;
      targetSpotZ = this.lastKnownZ + Math.sin(h.orbitAngle * 1.65) * sweepR;
    } else {
      const lead = (opts?.inVehicle ? 0.35 : 0.1);
      targetSpotX = playerX + (opts?.playerVx ?? 0) * lead;
      targetSpotZ = playerZ + (opts?.playerVz ?? 0) * lead;
    }

    const slewSpeed = isSearching ? 24 : 30;
    const sdx = targetSpotX - h.spotX;
    const sdz = targetSpotZ - h.spotZ;
    const sDist = Math.hypot(sdx, sdz);
    const maxStep = slewSpeed * safeDt;
    if (sDist > maxStep && sDist > 1e-4) {
      h.spotX += (sdx / sDist) * maxStep;
      h.spotZ += (sdz / sDist) * maxStep;
    } else {
      h.spotX = targetSpotX;
      h.spotZ = targetSpotZ;
    }
    h.spotY = getGroundHeight(h.spotX, h.spotZ);

    const distToPlayer = distXZ(h.x, h.z, playerX, playerZ);
    const distSpotToPlayer = distXZ(h.spotX, h.spotZ, playerX, playerZ);
    // Air-1 spots player ONLY if outdoors, within 145m horizontal distance, AND caught inside the spotlight cone!
    h.hasVisual = !inInterior && distToPlayer < 145 && distSpotToPlayer <= h.spotRadius;
    return { sawPlayer: h.hasVisual, distToPlayer };
  }

  public setHeat(
    level: WantedLevel | number,
    nodes?: TrafficNode[],
    playerX = 0,
    playerZ = 0,
  ): void {
    const clamped = clamp(Math.round(level), 0, 5) as WantedLevel;
    this.heatLevel = clamped;
    this.evadeProgressSec = 0;
    this.isEvading = false;
    this.respotAccumSec = 0;
    this.dispatchEtaSec = 0;
    this.dispatchTotalSec = 0;
    this.dispatchDistrictName = '';
    this.carPullOutTimer = 0;
    this.pulledOutThisStop = false;

    if (clamped === 0) {
      this.phase = 'clear';
      this.arrestProgress = 0;
      this.isBeingArrested = false;
      this.rapSheet = [];
      this.lastChargeLabel = null;
      this.resistedArrestThisChase = false;
      this.nearestChasingCruiser = null;
      this.nearestPoliceDist = Infinity;
      this.hasLastKnown = false;
      this.visualMemorySec = 0;
      this.indoorStakeoutTimer = 0;
      this.indoorStakedOut = false;
      this.helicopter.active = false;
      this.helicopter.hasVisual = false;
      this.helicopterAnnounced = false;
      for (const off of this.officers) {
        off.hasVisual = false;
        if (off.role === 'pursuit') {
          off.active = false;
          off.speed = 0;
          off.actualSpeed = 0;
        }
      }
      for (const pc of this.patrolCruisers) {
        pc.officerDeployed = false;
        pc.deployedOfficerId = -1;
        pc.hasVisual = false;
        pc.routeNodeIds = [];
      }
    } else {
      this.phase = 'chase';
      this.lastKnownX = playerX;
      this.lastKnownZ = playerZ;
      this.hasLastKnown = true;
      this.visualMemorySec = Math.max(this.visualMemorySec, DISPATCH_INITIAL_LOCK_SEC);
      this.indoorStakeoutTimer = 0;
      this.indoorStakedOut = false;
    }

    this.activateCruisersForLevel(clamped, nodes ?? [], playerX, playerZ);
  }

  public raiseHeat(
    minLevel: Exclude<WantedLevel, 0>,
    nodes?: TrafficNode[],
    playerX = 0,
    playerZ = 0,
  ): void {
    if (minLevel > this.heatLevel) {
      this.setHeat(minLevel, nodes, playerX, playerZ);
    } else {
      this.evadeProgressSec = 0;
      this.dispatchEtaSec = 0;
      this.phase = 'chase';
      this.lastKnownX = playerX;
      this.lastKnownZ = playerZ;
      this.hasLastKnown = true;
      this.visualMemorySec = Math.max(this.visualMemorySec, VISUAL_MEMORY_SEC);
    }
  }

  public clearHeat(): void {
    this.setHeat(0);
  }

  /**
   * Called the instant the player is knocked out / incapacitated so police stand down
   * immediately instead of swarming or arresting an unconscious player en route to Urgent Care.
   */
  public onPlayerDowned(): void {
    this.clearHeat();
    this.civilianCollisionsCount = 0;
    this.civilianCollisionDecay = 0;
    this.offenseCooldowns.clear();
  }

  /**
   * Called when the player is discharged from Biscayne Coastal Medical Center (or released from Precinct).
   * Guarantees zero Wanted Stars, clears all active pursuit units, calms nearby beat units,
   * and grants a brief post-release grace period.
   */
  public onHospitalRelease(
    releaseX = HOSPITAL_RELEASE.x,
    releaseZ = HOSPITAL_RELEASE.z,
  ): void {
    this.clearHeat();
    this.civilianCollisionsCount = 0;
    this.civilianCollisionDecay = 0;
    this.offenseCooldowns.clear();
    this.postReleaseGraceSec = POST_RELEASE_GRACE_SEC;

    for (let i = 0; i < this.patrolCruisers.length; i++) {
      const pc = this.patrolCruisers[i];
      if (distXZ(pc.x, pc.z, releaseX, releaseZ) < 42) {
        const route = AMBIENT_PATROL_ROUTES[i];
        const nextWp = route[(pc.patrolWpIndex + 1) % route.length];
        pc.x = nextWp.x;
        pc.z = nextWp.z;
        pc.y = getGroundHeight(pc.x, pc.z);
        pc.speed = 11;
        pc.prevSpeed = 11;
        pc.patrolWpIndex = (pc.patrolWpIndex + 2) % route.length;
        const afterWp = route[pc.patrolWpIndex];
        pc.yaw = yawFromDir(afterWp.x - pc.x, afterWp.z - pc.z);
        pc.prevYaw = pc.yaw;
      }
    }

    for (const off of this.officers) {
      if (off.role === 'beat') {
        off.speed = 0;
        off.actualSpeed = 0;
        off.vx = 0;
        off.vz = 0;
        off.staggerTimer = 0;
        off.downedTimer = 0;
        off.fallPitch = 0;
        off.hitCount = 0;
        if (distXZ(off.x, off.z, releaseX, releaseZ) < 30) {
          off.x = off.homeX;
          off.z = off.homeZ;
          off.y = getGroundHeight(off.x, off.z);
        }
      }
    }
  }

  /**
   * Reports a law-breaking act committed by the player.
   * - If a patrol officer/cruiser is on-scene (or offense is direct against police / silent alarm):
   *   immediate active CHASE response!
   * - Otherwise (unwitnessed street crime): realistic district-tiered 911 dispatch ETA (12s–95s)
   *   before units arrive at the crime scene, letting you leave before cops even get there!
   */
  public reportOffense(
    kind: LawOffenseKind,
    nodes?: TrafficNode[],
    playerX = 0,
    playerZ = 0,
    colliders: readonly AABB[] = [],
  ): OffenseReportResult | null {
    if (
      this.postReleaseGraceSec > 0 &&
      (kind === 'excessive-speeding' || kind === 'reckless-driving')
    ) {
      return null;
    }

    const cfg = OFFENSE_CONFIG[kind];
    const remaining = this.offenseCooldowns.get(kind) ?? 0;
    if (remaining > 0) return null;
    this.offenseCooldowns.set(kind, cfg.cooldownSec);

    const prevLevel = this.heatLevel;
    const nextLevel = clamp(
      Math.max(cfg.minStar, prevLevel + cfg.addStar),
      1,
      5,
    ) as WantedLevel;

    if (!this.rapSheet.includes(cfg.charge)) {
      this.rapSheet.push(cfg.charge);
    }
    this.lastChargeLabel = cfg.charge;
    this.evadeProgressSec = 0;
    this.lastKnownX = playerX;
    this.lastKnownZ = playerZ;
    this.hasLastKnown = true;

    const alreadyChasing = this.phase === 'chase';
    const witnessedOnScene =
      cfg.alwaysImmediate ||
      alreadyChasing ||
      this.isWitnessedByOnScenePatrol(playerX, playerZ, colliders);

    if (witnessedOnScene) {
      this.heatLevel = nextLevel;
      this.phase = 'chase';
      this.dispatchEtaSec = 0;
      this.dispatchTotalSec = 0;
      this.visualMemorySec = Math.max(this.visualMemorySec, DISPATCH_INITIAL_LOCK_SEC);
      this.activateCruisersForLevel(nextLevel, nodes ?? [], playerX, playerZ);
      return {
        escalated: nextLevel > prevLevel,
        heatLevel: this.heatLevel,
        chargeLabel: cfg.charge,
        dispatchLine: cfg.dispatch,
        witnessedOnScene: true,
        dispatchEtaSec: 0,
      };
    }

    // Unwitnessed street crime: realistic neighborhood-based 911 response delay!
    const district = getDistrictAt(playerX, playerZ);
    const profile = getDistrictPoliceProfile(district.id);
    const priorityScale = nextLevel >= 3 ? 0.58 : nextLevel === 2 ? 0.78 : 1.0;
    const computedEta = Math.max(10, Math.round(profile.baseEtaSec * priorityScale));

    this.heatLevel = nextLevel;
    this.dispatchDistrictName = district.name;

    if (this.phase === 'dispatched' && this.dispatchEtaSec > 0) {
      // Additional 911 calls trim remaining ETA slightly, never instant-spawning cruisers
      this.dispatchEtaSec = Math.min(this.dispatchEtaSec, computedEta);
    } else if (this.phase === 'searching') {
      // Cruisers are already out searching nearby — route them toward the new 911 call after a shorter delay
      this.phase = 'dispatched';
      this.dispatchEtaSec = Math.max(8, Math.round(computedEta * 0.45));
      this.dispatchTotalSec = this.dispatchEtaSec;
    } else {
      this.phase = 'dispatched';
      this.dispatchEtaSec = computedEta;
      this.dispatchTotalSec = computedEta;
    }

    const etaLabel = `${Math.ceil(this.dispatchEtaSec)}s`;
    return {
      escalated: nextLevel > prevLevel,
      heatLevel: this.heatLevel,
      chargeLabel: cfg.charge,
      dispatchLine: `${cfg.dispatch} in ${district.name} — patrol ETA ~${etaLabel}`,
      witnessedOnScene: false,
      dispatchEtaSec: this.dispatchEtaSec,
    };
  }

  /** Helper for high-speed civilian traffic collisions: 2 hard wrecks within 14s triggers Reckless Driving! */
  public noteCivilianTrafficCrash(
    impactSpeed: number,
    nodes?: TrafficNode[],
    playerX = 0,
    playerZ = 0,
    colliders: readonly AABB[] = [],
  ): OffenseReportResult | null {
    if (impactSpeed < 10.5 || this.postReleaseGraceSec > 0) return null;
    this.civilianCollisionsCount += 1;
    this.civilianCollisionDecay = 14.0;
    if (this.civilianCollisionsCount >= 2) {
      this.civilianCollisionsCount = 0;
      return this.reportOffense('reckless-driving', nodes, playerX, playerZ, colliders);
    }
    return null;
  }

  /**
   * Resolves player melee punches/kicks against nearby standing Sol Coast Police Officers.
   * Returns hit details if a strike landed (caller should report 'assault-officer' offense!).
   */
  public strikePoliceOfficer(
    playerX: number,
    playerZ: number,
    playerYaw: number,
    range: number,
    knockout: boolean,
  ): OfficerMeleeHitResult | null {
    const fwd = forwardFromYaw(playerYaw);
    let best: PoliceOfficer | null = null;
    let bestDist = range;

    for (const off of this.officers) {
      if (!off.active || off.downedTimer > 0) continue;
      const dx = off.x - playerX;
      const dz = off.z - playerZ;
      const d = Math.hypot(dx, dz);
      if (d > bestDist || d < 0.001) continue;
      const dot = (dx / d) * fwd.x + (dz / d) * fwd.z;
      if (dot > 0.2) {
        bestDist = d;
        best = off;
      }
    }

    if (!best) return null;
    const dx = best.x - playerX;
    const dz = best.z - playerZ;
    const d = Math.hypot(dx, dz) || 1;
    const nx = dx / d;
    const nz = dz / d;

    best.yaw = yawFromDir(-nx, -nz);
    best.hitCount += 1;
    const isKo = knockout || best.hitCount >= 3;

    if (isKo) {
      best.downedTimer = 6.5;
      best.staggerTimer = 0;
      best.hitCount = 0;
      best.hasVisual = false;
      best.vx = nx * 5.8;
      best.vz = nz * 5.8;
    } else {
      best.staggerTimer = 0.7;
      best.pendingHitReact = true;
      best.vx = nx * 3.0;
      best.vz = nz * 3.0;
    }

    this.arrestProgress = Math.max(0, this.arrestProgress - 0.55);

    return {
      officerId: best.id,
      knockout: isKo,
      x: best.x,
      z: best.z,
    };
  }

  /**
   * Collects all currently active police vehicles (pursuit units + ambient beat cruisers)
   * into a caller-owned array without per-frame allocations.
   */
  public fillActiveCruisers(out: PursuitCruiser[]): PursuitCruiser[] {
    out.length = 0;
    for (let i = 0; i < this.cruisers.length; i++) {
      if (this.cruisers[i].active) out.push(this.cruisers[i]);
    }
    for (let i = 0; i < this.patrolCruisers.length; i++) {
      if (this.patrolCruisers[i].active) out.push(this.patrolCruisers[i]);
    }
    return out;
  }

  /**
   * Resolves solid vehicle-vs-police-cruiser collisions using dual-axle oriented bounding spheres
   * (front & rear bumper circles on both vehicles) so player & parked cars physically bump/PIT
   * cruisers without nose clipping or side ghosting! Returns impact magnitude (> 0 if hit).
   */
  public resolveVehicleCruiserCollision(
    vehicle: {
      x: number;
      z: number;
      vx: number;
      vz: number;
      speed: number;
      yaw?: number;
      yawRate?: number;
      hp?: number;
      maxHp?: number;
      mass?: number;
      wrecked?: boolean;
    },
    isParked = false,
  ): { hit: boolean; impactSpeed: number; cruiser: PursuitCruiser | null } {
    const axleOffV = vehicle.yaw !== undefined ? 1.25 : 0;
    const vFwdX = vehicle.yaw !== undefined ? Math.sin(vehicle.yaw) : 0;
    const vFwdZ = vehicle.yaw !== undefined ? -Math.cos(vehicle.yaw) : 0;
    const rV = vehicle.yaw !== undefined ? 1.12 : 1.78;
    const rC = 1.12;
    const minDist = rV + rC;
    const minDistSq = minDist * minDist;

    let bestHitCruiser: PursuitCruiser | null = null;
    let bestImpact = 0;

    for (const pool of [this.cruisers, this.patrolCruisers]) {
      for (const c of pool) {
        if (!c.active) continue;
        // Fast broadphase check
        const bdx = vehicle.x - c.x;
        const bdz = vehicle.z - c.z;
        if (bdx * bdx + bdz * bdz > 30) continue;

        const cFwdX = Math.sin(c.yaw);
        const cFwdZ = -Math.cos(c.yaw);
        const axleOffC = c.modelKind === 'suv' ? 1.32 : 1.24;

        let maxOverlap = 0;
        let hitNx = 0;
        let hitNz = 0;
        let hitPx = 0;
        let hitPz = 0;

        const vStops = axleOffV > 0 ? [-axleOffV, axleOffV] : [0];
        for (let vi = 0; vi < vStops.length; vi++) {
          const vxPt = vehicle.x + vFwdX * vStops[vi];
          const vzPt = vehicle.z + vFwdZ * vStops[vi];
          for (let ci = -1; ci <= 1; ci += 2) {
            const cxPt = c.x + cFwdX * (ci * axleOffC);
            const czPt = c.z + cFwdZ * (ci * axleOffC);
            const dx = vxPt - cxPt;
            const dz = vzPt - czPt;
            const dSq = dx * dx + dz * dz;
            if (dSq >= minDistSq || dSq < 1e-6) continue;
            const d = Math.sqrt(dSq);
            const overlap = minDist - d;
            if (overlap > maxOverlap) {
              maxOverlap = overlap;
              hitNx = dx / d;
              hitNz = dz / d;
              hitPx = vxPt;
              hitPz = vzPt;
            }
          }
        }

        if (maxOverlap <= 0) continue;

        const vShare = isParked ? 0.15 : 0.55;
        const cShare = 1 - vShare;
        vehicle.x += hitNx * maxOverlap * vShare;
        vehicle.z += hitNz * maxOverlap * vShare;
        c.x -= hitNx * maxOverlap * cShare;
        c.z -= hitNz * maxOverlap * cShare;

        const rvx = vehicle.vx - c.vx;
        const rvz = vehicle.vz - c.vz;
        const closing = -(rvx * hitNx + rvz * hitNz);
        if (closing > 0.5) {
          if (!isParked) {
            vehicle.vx += hitNx * closing * 0.55;
            vehicle.vz += hitNz * closing * 0.55;
            vehicle.speed *= 0.82;
            // SCPD disable tactics: cruiser impacts physically damage the suspect
            // vehicle (PIT spins it via a yaw impulse at the contact lever arm, hard
            // hits chew hull HP until the engine dies and the car is wrecked).
            const disableHitReady = this.disableDamageCooldown <= 0;
            if (
              vehicle.hp !== undefined &&
              vehicle.maxHp !== undefined &&
              !vehicle.wrecked &&
              disableHitReady
            ) {
              const disableDmg = computeVehicleCollisionDamage(closing, vehicle.mass ?? 1550) * 2.1;
              if (disableDmg > 0) {
                const holder = vehicle as { hp: number; maxHp: number };
                const { justZeroed } = applyHealthDamage(holder, disableDmg);
                if (justZeroed) vehicle.wrecked = true;
                if (disableDmg > 14) vehicle.speed *= 0.9;
                this.disableDamageCooldown = 0.35;
              }
            }
            if (vehicle.yawRate !== undefined && closing > 3.5 && disableHitReady) {
              const rx = hitPx - vehicle.x;
              const rz = hitPz - vehicle.z;
              const impX = hitNx * closing * 240;
              const impZ = hitNz * closing * 240;
              vehicle.yawRate = clamp(
                vehicle.yawRate + (rx * impZ - rz * impX) / 2400,
                -2.4,
                2.4,
              );
            }
          }
          c.speed *= 0.45;
          if (closing > bestImpact) {
            bestImpact = closing;
            bestHitCruiser = c;
          }
        } else if (!bestHitCruiser) {
          c.speed *= 0.72;
          bestImpact = 1.5;
          bestHitCruiser = c;
        }
      }
    }
    return bestHitCruiser
      ? { hit: true, impactSpeed: bestImpact, cruiser: bestHitCruiser }
      : { hit: false, impactSpeed: 0, cruiser: null };
  }

  private spawnCruiser(
    c: PursuitCruiser,
    nodes: TrafficNode[],
    refX: number,
    refZ: number,
    slotIdx: number,
  ): void {
    // Primary dispatch: slots 0-1 roll out of the Metro Precinct secure yard —
    // parked in the sally-port dispatch bays, they pull into the yard aisle and
    // exit through the south sliding gate onto the street (see egress steering
    // in driveCruiserToward), then join the road graph toward the call. For calls
    // far across the city the slots instead ring-spawn as units already in the
    // field (this also keeps the >290 m reposition-respawn below from looping
    // a precinct unit straight back into its bay).
    if (slotIdx < 2 && distXZ(PRECINCT_DISPATCH_BAYS[slotIdx].x, PRECINCT_DISPATCH_BAYS[slotIdx].z, refX, refZ) < 250) {
      const bay = PRECINCT_DISPATCH_BAYS[slotIdx];
      c.active = true;
      c.x = bay.x;
      c.z = bay.z;
      c.y = getGroundHeight(bay.x, bay.z);
      c.yaw = bay.yaw;
      c.prevYaw = bay.yaw;
      c.speed = 0;
      c.prevSpeed = 0;
      c.pitchTilt = 0;
      c.rollTilt = 0;
      c.braking = false;
      c.vx = 0;
      c.vz = 0;
      c.stuckTimer = 0;
      c.reverseTimer = 0;
      c.officerDeployed = false;
      c.deployedOfficerId = -1;
      c.hasVisual = false;
      c.routeNodeIds = [];
      c.egressWaypoints = precinctEgressWaypoints(bay.z);
      c.repathTimer = (slotIdx % 4) * 0.2;
      c.searchTargetX = refX;
      c.searchTargetZ = refZ;
      c.searchHoldTimer = 0;
      return;
    }
    let best: TrafficNode | null = null;
    let bestScore = Infinity;
    const desiredDist = 115 + slotIdx * 18;
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const d = distXZ(n.x, n.z, refX, refZ);
      if (d < 90 || d > 235) continue;
      const ang = Math.atan2(n.z - refZ, n.x - refX);
      const prefAng = (slotIdx / MAX_PURSUIT_CRUISERS) * Math.PI * 2;
      const angPenalty = Math.abs(wrapAngle(ang - prefAng)) * 18;
      const score = Math.abs(d - desiredDist) + angPenalty;
      if (score < bestScore) {
        bestScore = score;
        best = n;
      }
    }
    const sx = best ? best.x : refX - 115 - slotIdx * 10;
    const sz = best ? best.z : refZ - 115 + slotIdx * 10;
    const syaw = yawFromDir(refX - sx, refZ - sz);
    c.active = true;
    c.x = sx;
    c.z = sz;
    c.y = getGroundHeight(sx, sz);
    c.yaw = syaw;
    c.prevYaw = syaw;
    c.speed = 14;
    c.prevSpeed = 14;
    c.pitchTilt = 0;
    c.rollTilt = 0;
    c.braking = false;
    c.vx = Math.sin(c.yaw) * c.speed;
    c.vz = -Math.cos(c.yaw) * c.speed;
    c.stuckTimer = 0;
    c.reverseTimer = 0;
    c.officerDeployed = false;
    c.deployedOfficerId = -1;
    c.hasVisual = false;
    c.routeNodeIds = [];
    c.egressWaypoints = [];
    c.repathTimer = (slotIdx % 4) * 0.2;
    c.searchTargetX = refX;
    c.searchTargetZ = refZ;
    c.searchHoldTimer = 0;
  }

  private pickSearchWaypointNearLkp(
    c: PursuitCruiser,
    nodes: readonly TrafficNode[],
    slotIdx: number,
  ): void {
    if (nodes.length > 0) {
      const leadX = this.lastKnownX + clamp(this.lastKnownVx * 1.4, -42, 42);
      const leadZ = this.lastKnownZ + clamp(this.lastKnownVz * 1.4, -42, 42);
      const candidates: TrafficNode[] = [];
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        const dLkp = distXZ(n.x, n.z, leadX, leadZ);
        if (dLkp >= 14 && dLkp <= 105) {
          const dSelf = distXZ(n.x, n.z, c.x, c.z);
          if (dSelf > 18) {
            candidates.push(n);
          }
        }
      }
      if (candidates.length > 0) {
        const pick = candidates[(slotIdx * 7 + Math.floor(this.evadeProgressSec * 1.3)) % candidates.length];
        c.searchTargetX = pick.x;
        c.searchTargetZ = pick.z;
        c.routeNodeIds = computeRoadPath(nodes, c.x, c.z, pick.x, pick.z);
        c.repathTimer = 1.4;
        return;
      }
    }

    const angle = (slotIdx * 1.15 + this.evadeProgressSec * 0.25) % (Math.PI * 2);
    const radius = 28 + (slotIdx % 3) * 20;
    c.searchTargetX = this.lastKnownX + Math.cos(angle) * radius;
    c.searchTargetZ = this.lastKnownZ + Math.sin(angle) * radius;
    c.routeNodeIds = [];
  }

  /**
   * Deploys a foot officer cleanly from the driver/passenger door ONLY after the cruiser has braked
   * to a near-stop on level dry ground (zero mid-air floating spawns beside moving vehicles!).
   */
  private deployOfficerFromCruiser(
    c: PursuitCruiser,
    targetX: number,
    targetZ: number,
    colliders: readonly AABB[],
    maxDeploySpeed = 2.2,
  ): void {
    if (c.officerDeployed || Math.abs(c.speed) > maxDeploySpeed) return;
    const slot = this.officers.find((o) => o.role === 'pursuit' && !o.active);
    if (!slot) return;

    // Try driver side (-right) first, then passenger side (+right), verifying dry flat ground & no wall clip
    const rightX = Math.cos(c.yaw);
    const rightZ = Math.sin(c.yaw);
    let chosenX = 0;
    let chosenZ = 0;
    let chosenY = 0;
    let chosenSideX = 0;
    let chosenSideZ = 0;
    let foundSpot = false;

    for (const side of [-1, 1]) {
      let ox = c.x + rightX * side * 1.68;
      let oz = c.z + rightZ * side * 1.68;
      if (isDeepWater(ox, oz)) continue;
      let blocked = false;
      forEachNearbyAABB(colliders, ox, oz, 1.0, (box) => {
        const res = resolveCircleAABB(ox, oz, 0.55, box);
        if (res.hit) {
          ox += res.dx;
          oz += res.dz;
          // If pushed back inside the cruiser hull, reject this side
          if (distXZ(ox, oz, c.x, c.z) < 1.3) blocked = true;
        }
      });
      if (blocked || isDeepWater(ox, oz)) continue;
      const oy = getGroundHeight(ox, oz);
      if (Math.abs(oy - c.y) > 0.55) continue;
      chosenX = ox;
      chosenZ = oz;
      chosenY = oy;
      chosenSideX = rightX * side;
      chosenSideZ = rightZ * side;
      foundSpot = true;
      break;
    }

    if (!foundSpot) return;

    c.officerDeployed = true;
    c.deployedOfficerId = slot.id;
    slot.active = true;
    slot.x = chosenX;
    slot.z = chosenZ;
    slot.y = chosenY;
    slot.yaw = yawFromDir(chosenSideX, chosenSideZ);
    slot.speed = 1.6;
    slot.actualSpeed = 1.6;
    // Rolling deploy (alongside a fleeing suspect on foot): inherit cruiser pace so
    // the officer exits already moving with the car instead of dropping from the sky.
    slot.vx = c.vx;
    slot.vz = c.vz;
    slot.doorExitTimer = 0.42;
    slot.doorExitDirX = chosenSideX;
    slot.doorExitDirZ = chosenSideZ;
    slot.staggerTimer = 0;
    slot.downedTimer = 0;
    slot.fallPitch = 0;
    slot.hitCount = 0;
    slot.pendingHitReact = false;
    slot.hasVisual = c.hasVisual;
    // Slight face toward suspect once cleared of door
    if (distXZ(chosenX, chosenZ, targetX, targetZ) < 3.5) {
      slot.doorExitTimer = 0.2;
    }
  }

  /**
   * Finds a driverless pursuit cruiser the player can commandeer: parked with
   * its officer deployed AND that officer downed (knocked out) or lured away
   * from the car. Returns the cruiser + distance, or null.
   */
  public findStealableCruiser(
    x: number,
    z: number,
    maxDist = 5.8,
  ): { cruiser: PursuitCruiser; dist: number } | null {
    let best: PursuitCruiser | null = null;
    let bestDist = maxDist;
    for (const c of this.cruisers) {
      if (!c.active || !c.officerDeployed || Math.abs(c.speed) > 1.5) continue;
      const off = this.officers.find((o) => o.id === c.deployedOfficerId);
      const officerDown = !!off && off.active && off.downedTimer > 0;
      const officerAway = !!off && off.active && distXZ(off.x, off.z, c.x, c.z) > 9;
      if (!officerDown && !officerAway) continue;
      const d = distXZ(x, z, c.x, c.z);
      if (d < bestDist) {
        bestDist = d;
        best = c;
      }
    }
    return best ? { cruiser: best, dist: bestDist } : null;
  }

  /**
   * Hands a cruiser over to the player as a drivable vehicle: the pursuit
   * slot deactivates (its mesh hides) and a fresh unit can respawn later via
   * the normal level scaling. The deployed officer keeps his foot pursuit.
   */
  public takeCruiser(c: PursuitCruiser): boolean {
    if (!c.active) return false;
    c.active = false;
    c.speed = 0;
    c.vx = 0;
    c.vz = 0;
    c.hasVisual = false;
    c.routeNodeIds = [];
    c.officerDeployed = false;
    c.deployedOfficerId = -1;
    return true;
  }

  private updateCruiserSuspension(c: PursuitCruiser, dt: number): void {
    const safeDt = Math.max(dt, 1e-3);
    const accel = (c.speed - c.prevSpeed) / safeDt;
    const yawRate = wrapAngle(c.yaw - c.prevYaw) / safeDt;
    c.braking = accel < -2.2 || (Math.abs(c.speed) < 0.8 && this.heatLevel > 0);
    const targetPitch = clamp(-accel * 0.0055, -0.055, 0.06);
    const targetRoll = clamp(yawRate * (c.speed / 24) * 0.045, -0.07, 0.07);
    const damp = Math.min(1, dt * 8.5);
    c.pitchTilt = lerp(c.pitchTilt, targetPitch, damp);
    c.rollTilt = lerp(c.rollTilt, targetRoll, damp);
    c.prevSpeed = c.speed;
    c.prevYaw = c.yaw;
  }

  private driveCruiserToward(
    c: PursuitCruiser,
    dt: number,
    goalX: number,
    goalZ: number,
    desiredBaseSpeed: number,
    nodes: readonly TrafficNode[],
    colliders: readonly AABB[],
    directLosOk: boolean,
  ): boolean {
    // Realistic vehicle acceleration/braking (no superhuman 1.6s 0-60 launches!)
    const maxAccel = c.modelKind === 'suv' ? 7.2 : c.modelKind === 'ev' ? 8.0 : 8.8;
    const maxDecel = 17.5;

    if (c.reverseTimer > 0) {
      c.reverseTimer = Math.max(0, c.reverseTimer - dt);
      c.speed = clamp(c.speed - 16 * dt, -7.5, 0);
      c.yaw = wrapAngle(c.yaw + c.reverseSteerDir * 1.6 * dt);
      const fwd = forwardFromYaw(c.yaw);
      const nx = c.x + fwd.x * c.speed * dt;
      const nz = c.z + fwd.z * c.speed * dt;
      if (!isDeepWater(nx, nz)) {
        c.x = nx;
        c.z = nz;
      }
      forEachNearbyAABB(colliders, c.x, c.z, 2.5, (box) => {
        const res = resolveCircleAABB(c.x, c.z, 1.85, box);
        if (res.hit) {
          c.x += res.dx;
          c.z += res.dz;
        }
      });
      c.y = getGroundHeight(c.x, c.z);
      c.vx = fwd.x * c.speed;
      c.vz = fwd.z * c.speed;
      this.updateCruiserSuspension(c, dt);
      return false;
    }

    let steerX = goalX;
    let steerZ = goalZ;
    const distGoal = distXZ(c.x, c.z, goalX, goalZ);
    const useDirect =
      directLosOk && distGoal < 54 && hasLineOfSight(c.x, c.z, goalX, goalZ, colliders);

    // Precinct egress: roll out of the secure yard through the south gate first.
    // The road graph only knows intersections, so without these fixed waypoints the
    // cruiser would cut diagonally across the lot and fence line. A waypoint queue
    // mysteriously far away (unit relocated by hand) is dropped instead of obeyed.
    if (c.egressWaypoints.length > 0) {
      if (c.officerDeployed) {
        c.egressWaypoints = [];
      } else if (distXZ(c.x, c.z, c.egressWaypoints[0].x, c.egressWaypoints[0].z) > 120) {
        c.egressWaypoints = [];
      } else {
        while (
          c.egressWaypoints.length > 0 &&
          distXZ(c.x, c.z, c.egressWaypoints[0].x, c.egressWaypoints[0].z) < 4.5
        ) {
          c.egressWaypoints.shift();
        }
        if (c.egressWaypoints.length > 0) {
          steerX = c.egressWaypoints[0].x;
          steerZ = c.egressWaypoints[0].z;
        }
      }
    }

    if (!useDirect && nodes.length > 0 && c.egressWaypoints.length === 0) {
      c.repathTimer -= dt;
      const { byId } = getRoadGraphIndex(nodes);
      while (c.routeNodeIds.length > 0) {
        const wp = byId.get(c.routeNodeIds[0]);
        if (!wp || distXZ(c.x, c.z, wp.x, wp.z) < 11.5) {
          c.routeNodeIds.shift();
        } else {
          break;
        }
      }
      if (c.repathTimer <= 0 || c.routeNodeIds.length === 0) {
        c.routeNodeIds = computeRoadPath(nodes, c.x, c.z, goalX, goalZ);
        c.repathTimer = 1.0 + (c.id % 3) * 0.25;
      }
      if (c.routeNodeIds.length > 0) {
        const wp = byId.get(c.routeNodeIds[0]);
        if (wp) {
          steerX = wp.x;
          steerZ = wp.z;
        }
      }
    }

    const rawYaw = yawFromDir(steerX - c.x, steerZ - c.z);
    const avoidedYaw = computeAvoidanceYaw(c.x, c.z, rawYaw, 13.5, colliders);
    const yawDiff = wrapAngle(avoidedYaw - c.yaw);
    const turnRate = distGoal < 24 ? 2.45 : 2.1;
    c.yaw = lerpAngle(c.yaw, avoidedYaw, Math.min(1, dt * turnRate));

    // Realistic cornering brake-down so cruisers must slow down for 90-degree city intersections
    const cornerFactor = clamp(1.0 - Math.abs(yawDiff) * 0.58, 0.3, 1.0);
    // Slow, controlled roll-out inside the secure yard; normal pace once through the gate.
    const egressSpeedCap =
      c.egressWaypoints.length > 0 ? (c.z < -190 ? 13 : 8.5) : desiredBaseSpeed;
    const desiredSpeed = Math.min(desiredBaseSpeed, egressSpeedCap) * cornerFactor;
    c.speed += clamp(desiredSpeed - c.speed, -maxDecel * dt, maxAccel * dt);

    const fwd = forwardFromYaw(c.yaw);
    const nextX = c.x + fwd.x * c.speed * dt;
    const nextZ = c.z + fwd.z * c.speed * dt;

    if (!isDeepWater(nextX, nextZ)) {
      c.x = nextX;
      c.z = nextZ;
    } else {
      c.reverseTimer = 0.75;
      c.reverseSteerDir = c.id % 2 === 0 ? 1 : -1;
      c.speed *= 0.25;
    }

    let hitWall = false;
    forEachNearbyAABB(colliders, c.x, c.z, 2.5, (box) => {
      const res = resolveCircleAABB(c.x, c.z, 1.85, box);
      if (res.hit) {
        c.x += res.dx;
        c.z += res.dz;
        hitWall = true;
      }
    });

    if (hitWall) {
      c.speed *= 0.5;
      c.stuckTimer += dt;
      if (c.stuckTimer > 0.75) {
        c.reverseTimer = 0.7;
        c.reverseSteerDir = yawDiff >= 0 ? -1 : 1;
        c.repathTimer = 0;
      }
    } else {
      c.stuckTimer = Math.max(0, c.stuckTimer - dt * 1.4);
    }

    c.y = getGroundHeight(c.x, c.z);
    c.vx = fwd.x * c.speed;
    c.vz = fwd.z * c.speed;
    this.updateCruiserSuspension(c, dt);
    return hitWall;
  }

  private stepAmbientPatrolCruisers(
    dt: number,
    playerX: number,
    playerZ: number,
    nodes: readonly TrafficNode[],
    colliders: readonly AABB[],
    inInterior: boolean,
    opts?: PursuitUpdateOptions,
  ): {
    spottedSpeeder: boolean;
    nearestChasingDist: number;
    nearestChasingRef: { x: number; z: number; dist: number } | null;
    sawPlayer: boolean;
    nearestSpottingDist: number;
  } {
    let spottedSpeeder = false;
    let nearestChasingDist = Infinity;
    let nearestChasingRef: { x: number; z: number; dist: number } | null = null;
    let sawPlayer = false;
    let nearestSpottingDist = Infinity;

    const playerInVehicle = opts?.inVehicle ?? true;
    const playerSpeedMps = opts?.playerSpeedMps ?? 0;
    const playerDowned = Boolean(opts?.playerDowned);

    for (let i = 0; i < this.patrolCruisers.length; i++) {
      const c = this.patrolCruisers[i];
      const route = AMBIENT_PATROL_ROUTES[i];
      const dPlayer = distXZ(c.x, c.z, playerX, playerZ);

      if (
        !inInterior &&
        !playerDowned &&
        this.heatLevel === 0 &&
        this.postReleaseGraceSec <= 0 &&
        playerInVehicle &&
        (opts?.playerSpeedMph ?? 0) >= 95 &&
        dPlayer < 36 &&
        hasLineOfSight(c.x, c.z, playerX, playerZ, colliders)
      ) {
        spottedSpeeder = true;
      }

      if (this.heatLevel > 0 && !inInterior && !playerDowned) {
        c.hasVisual = canUnitSeeTarget(
          c.x,
          c.z,
          c.yaw,
          c.visionRange,
          c.visionHalfAngle,
          17,
          playerX,
          playerZ,
          colliders,
          playerInVehicle,
          playerSpeedMps,
        );
        if (c.hasVisual) {
          sawPlayer = true;
          if (dPlayer < nearestSpottingDist) nearestSpottingDist = dPlayer;
        }
      } else {
        c.hasVisual = false;
      }

      const joinActiveChase =
        this.heatLevel > 0 &&
        !inInterior &&
        !playerDowned &&
        ((this.phase === 'chase' && dPlayer < 105) || c.hasVisual);

      if (joinActiveChase) {
        if (dPlayer < nearestChasingDist) {
          nearestChasingDist = dPlayer;
          nearestChasingRef = { x: c.x, z: c.z, dist: dPlayer };
        }
        if (!playerInVehicle) {
          // Suspect is on foot: roll up to a standoff point short of the suspect
          // and brake — never drive straight through the person (driveCruiserToward
          // road routing still handles getting around buildings to reach it).
          const invD = 1 / Math.max(dPlayer, 0.001);
          const stopX = dPlayer > 11.5 ? playerX + (c.x - playerX) * invD * 11.5 : c.x;
          const stopZ = dPlayer > 11.5 ? playerZ + (c.z - playerZ) * invD * 11.5 : c.z;
          const desiredSpeed = dPlayer > 30 ? 20 : dPlayer > 17 ? 9 : dPlayer > 12.5 ? 3 : 0;
          this.driveCruiserToward(c, dt, stopX, stopZ, desiredSpeed, nodes, colliders, c.hasVisual);
        } else {
          const desiredSpeed = dPlayer > 22 ? Math.min(28, c.maxSpeed) : dPlayer > 9 ? 16 : 5;
          this.driveCruiserToward(
            c,
            dt,
            this.lastKnownX,
            this.lastKnownZ,
            desiredSpeed,
            nodes,
            colliders,
            c.hasVisual,
          );
        }
      } else {
        const wp = route[c.patrolWpIndex % route.length];
        if (distXZ(c.x, c.z, wp.x, wp.z) < 8.5) {
          c.patrolWpIndex = (c.patrolWpIndex + 1) % route.length;
        }
        const nextWp = route[c.patrolWpIndex % route.length];
        const targetYaw = yawFromDir(nextWp.x - c.x, nextWp.z - c.z);
        c.yaw = lerpAngle(c.yaw, targetYaw, Math.min(1, dt * 2.6));
        const desiredSpeed = dPlayer < 10 && this.heatLevel === 0 ? 0 : 11.5;
        c.speed += clamp(desiredSpeed - c.speed, -14 * dt, 6.5 * dt);

        const fwd = forwardFromYaw(c.yaw);
        const nextX = c.x + fwd.x * c.speed * dt;
        const nextZ = c.z + fwd.z * c.speed * dt;
        if (!isDeepWater(nextX, nextZ)) {
          c.x = nextX;
          c.z = nextZ;
        }
        forEachNearbyAABB(colliders, c.x, c.z, 2.4, (box) => {
          const res = resolveCircleAABB(c.x, c.z, 1.85, box);
          if (res.hit) {
            c.x += res.dx;
            c.z += res.dz;
            c.speed *= 0.6;
          }
        });
        c.y = getGroundHeight(c.x, c.z);
        c.vx = fwd.x * c.speed;
        c.vz = fwd.z * c.speed;
        this.updateCruiserSuspension(c, dt);
      }
    }

    return {
      spottedSpeeder,
      nearestChasingDist,
      nearestChasingRef,
      sawPlayer,
      nearestSpottingDist,
    };
  }

  private resolveOfficerAgainstCruisers(nx: number, nz: number): { x: number; z: number } {
    let x = nx;
    let z = nz;
    for (const pool of [this.cruisers, this.patrolCruisers]) {
      for (const c of pool) {
        if (!c.active) continue;
        // Oriented local-space check against cruiser footprint (halfW = 1.05, halfL = 2.38 + officer radius 0.42)
        const dx = x - c.x;
        const dz = z - c.z;
        if (dx * dx + dz * dz > 3.6 * 3.6) continue;
        const fwd = forwardFromYaw(c.yaw);
        const rightX = Math.cos(c.yaw);
        const rightZ = Math.sin(c.yaw);
        const localRight = dx * rightX + dz * rightZ;
        const localFwd = dx * fwd.x + dz * fwd.z;
        const halfW = 1.48;
        const halfL = 2.75;
        if (Math.abs(localRight) < halfW && Math.abs(localFwd) < halfL) {
          const penR = halfW - Math.abs(localRight);
          const penF = halfL - Math.abs(localFwd);
          if (penR < penF) {
            const sign = localRight >= 0 ? 1 : -1;
            x += rightX * sign * penR;
            z += rightZ * sign * penR;
          } else {
            const sign = localFwd >= 0 ? 1 : -1;
            x += fwd.x * sign * penF;
            z += fwd.z * sign * penF;
          }
        }
      }
    }
    return { x, z };
  }

  private stepOfficers(
    dt: number,
    playerX: number,
    playerZ: number,
    colliders: readonly AABB[],
    inInterior: boolean,
    opts?: PursuitUpdateOptions,
  ): {
    nearestOfficerDist: number;
    nearestLosOfficerDist: number;
    sawPlayer: boolean;
    nearestSpottingDist: number;
  } {
    let nearestOfficerDist = Infinity;
    let nearestLosOfficerDist = Infinity;
    let sawPlayer = false;
    let nearestSpottingDist = Infinity;

    const playerInVehicle = opts?.inVehicle ?? true;
    const playerSpeedMps = opts?.playerSpeedMps ?? 0;
    const playerDowned = Boolean(opts?.playerDowned);
    const safeDt = Math.max(dt, 1e-4);

    for (const off of this.officers) {
      if (!off.active) continue;

      const prevX = off.x;
      const prevZ = off.z;

      if (off.downedTimer > 0) {
        off.downedTimer = Math.max(0, off.downedTimer - dt);
        off.hasVisual = false;
        off.speed = 0;
        off.actualSpeed = 0;
        off.fallPitch = lerp(off.fallPitch, -Math.PI * 0.48, clamp(dt * 11, 0, 1));
        off.vx *= Math.max(0, 1 - dt * 6);
        off.vz *= Math.max(0, 1 - dt * 6);
        let nx = off.x + off.vx * dt;
        let nz = off.z + off.vz * dt;
        forEachNearbyAABB(colliders, nx, nz, 0.9, (box) => {
          const res = resolveCircleAABB(nx, nz, 0.45, box);
          if (res.hit) {
            nx += res.dx;
            nz += res.dz;
          }
        });
        if (!isDeepWater(nx, nz)) {
          off.x = nx;
          off.z = nz;
        }
        off.y = getGroundHeight(off.x, off.z);
        continue;
      }

      // Smoothly stand back up after knockdown
      if (Math.abs(off.fallPitch) > 0.01) {
        off.fallPitch = lerp(off.fallPitch, 0, clamp(dt * 9, 0, 1));
      } else {
        off.fallPitch = 0;
      }

      if (off.staggerTimer > 0) {
        off.staggerTimer = Math.max(0, off.staggerTimer - dt);
        off.speed = 0;
        off.actualSpeed = 0;
        off.vx *= Math.max(0, 1 - dt * 7);
        off.vz *= Math.max(0, 1 - dt * 7);
        let nx = off.x + off.vx * dt;
        let nz = off.z + off.vz * dt;
        forEachNearbyAABB(colliders, nx, nz, 0.9, (box) => {
          const res = resolveCircleAABB(nx, nz, 0.42, box);
          if (res.hit) {
            nx += res.dx;
            nz += res.dz;
          }
        });
        if (!isDeepWater(nx, nz)) {
          off.x = nx;
          off.z = nz;
        }
        off.y = getGroundHeight(off.x, off.z);
        continue;
      }

      const dPlayer = distXZ(off.x, off.z, playerX, playerZ);

      if (
        off.role === 'pursuit' &&
        (this.heatLevel === 0 ||
          (dPlayer > 110 &&
            (!this.hasLastKnown || distXZ(off.x, off.z, this.lastKnownX, this.lastKnownZ) > 95)))
      ) {
        off.active = false;
        off.hasVisual = false;
        off.speed = 0;
        off.actualSpeed = 0;
        continue;
      }

      if (this.heatLevel > 0 && !inInterior && !playerDowned) {
        off.hasVisual = canUnitSeeTarget(
          off.x,
          off.z,
          off.yaw,
          off.visionRange,
          off.visionHalfAngle,
          11,
          playerX,
          playerZ,
          colliders,
          playerInVehicle,
          playerSpeedMps,
        );
        if (off.hasVisual) {
          sawPlayer = true;
          if (dPlayer < nearestSpottingDist) nearestSpottingDist = dPlayer;
          if (dPlayer < nearestLosOfficerDist) nearestLosOfficerDist = dPlayer;
        }
      } else {
        off.hasVisual = false;
      }

      let targetX = off.x;
      let targetZ = off.z;
      let desiredSpeed = 0;

      if (off.doorExitTimer > 0) {
        // Smoothly step cleanly clear of the cruiser door before turning to sprint!
        off.doorExitTimer = Math.max(0, off.doorExitTimer - dt);
        targetX = off.x + off.doorExitDirX * 2.0;
        targetZ = off.z + off.doorExitDirZ * 2.0;
        desiredSpeed = 2.4;
      } else if (this.heatLevel > 0 && !inInterior && !playerDowned) {
        if (off.hasVisual || (this.phase === 'chase' && dPlayer < 58)) {
          nearestOfficerDist = Math.min(nearestOfficerDist, dPlayer);
          targetX = off.hasVisual ? playerX : this.lastKnownX;
          targetZ = off.hasVisual ? playerZ : this.lastKnownZ;
          // Suspect seated in a car: run to the driver's window on the officer's
          // side and stop at the glass (the pull-out sequence in update() follows).
          if (playerInVehicle && off.hasVisual) {
            const dxW = off.x - playerX;
            const dzW = off.z - playerZ;
            const dW = Math.max(0.001, Math.hypot(dxW, dzW));
            targetX = playerX + (dxW / dW) * 1.85;
            targetZ = playerZ + (dzW / dW) * 1.85;
          }
          const dGoal = distXZ(off.x, off.z, targetX, targetZ);
          // Realistic duty-gear pursuit jog/sprint (5.45..6.45 m/s) — player sprint (12.2 m/s) outruns cleanly!
          desiredSpeed = dGoal > 2.0 ? 5.2 + this.heatLevel * 0.25 : 0;
        } else if (
          this.phase === 'searching' &&
          this.hasLastKnown &&
          distXZ(off.x, off.z, this.lastKnownX, this.lastKnownZ) < 65
        ) {
          nearestOfficerDist = Math.min(nearestOfficerDist, dPlayer);
          const dLkp = distXZ(off.x, off.z, this.lastKnownX, this.lastKnownZ);
          if (dLkp > 5.0) {
            targetX = this.lastKnownX;
            targetZ = this.lastKnownZ;
            desiredSpeed = 3.4;
          } else {
            desiredSpeed = 0;
            off.searchScanTimer += dt;
            if (off.searchScanTimer > 1.8) {
              off.searchScanTimer = 0;
              off.searchScanYaw = wrapAngle(off.yaw + ((off.id % 2 === 0 ? 1 : -1) * 1.15));
            }
            off.yaw = lerpAngle(off.yaw, off.searchScanYaw, clamp(dt * 2.4, 0, 1));
          }
        } else if (off.role === 'beat') {
          targetX = off.patrolForward ? off.patrolEndX : off.homeX;
          targetZ = off.patrolForward ? off.patrolEndZ : off.homeZ;
          if (distXZ(off.x, off.z, targetX, targetZ) < 1.2) {
            off.patrolForward = !off.patrolForward;
            targetX = off.patrolForward ? off.patrolEndX : off.homeX;
            targetZ = off.patrolForward ? off.patrolEndZ : off.homeZ;
          }
          desiredSpeed = 1.45;
        }
      } else if (off.role === 'beat') {
        targetX = off.patrolForward ? off.patrolEndX : off.homeX;
        targetZ = off.patrolForward ? off.patrolEndZ : off.homeZ;
        if (distXZ(off.x, off.z, targetX, targetZ) < 1.2) {
          off.patrolForward = !off.patrolForward;
          targetX = off.patrolForward ? off.patrolEndX : off.homeX;
          targetZ = off.patrolForward ? off.patrolEndZ : off.homeZ;
        }
        desiredSpeed = 1.45;
      }

      const dx = targetX - off.x;
      const dz = targetZ - off.z;
      const dGoal = Math.hypot(dx, dz);
      if (dGoal > 0.25 && desiredSpeed > 0) {
        const rawYaw = yawFromDir(dx, dz);
        const steeredYaw = computeAvoidanceYaw(off.x, off.z, rawYaw, 3.2, colliders);
        off.yaw = lerpAngle(off.yaw, steeredYaw, clamp(dt * 8.0, 0, 1));
      }
      off.speed += clamp(desiredSpeed - off.speed, -14 * dt, 11 * dt);

      if (off.speed > 0.08 && dGoal > 0.2) {
        const fwd = forwardFromYaw(off.yaw);
        let nx = off.x + fwd.x * off.speed * dt;
        let nz = off.z + fwd.z * off.speed * dt;
        forEachNearbyAABB(colliders, nx, nz, 0.9, (box) => {
          const res = resolveCircleAABB(nx, nz, 0.42, box);
          if (res.hit) {
            nx += res.dx;
            nz += res.dz;
          }
        });
        const cleared = this.resolveOfficerAgainstCruisers(nx, nz);
        nx = cleared.x;
        nz = cleared.z;
        if (!isDeepWater(nx, nz)) {
          off.x = nx;
          off.z = nz;
        }
        off.vx = (off.x - prevX) / safeDt;
        off.vz = (off.z - prevZ) / safeDt;
      } else {
        off.vx = 0;
        off.vz = 0;
      }

      // Compute TRUE foot-synced ground displacement speed (zero moonwalking against walls or cars!)
      const frameDispSpeed = Math.hypot(off.x - prevX, off.z - prevZ) / safeDt;
      off.actualSpeed = lerp(off.actualSpeed, frameDispSpeed, clamp(dt * 14, 0, 1));
      if (off.actualSpeed < 0.05) off.actualSpeed = 0;
      off.y = getGroundHeight(off.x, off.z);
    }

    return {
      nearestOfficerDist,
      nearestLosOfficerDist,
      sawPlayer,
      nearestSpottingDist,
    };
  }

  public update(
    dt: number,
    playerX: number,
    playerZ: number,
    nodes: TrafficNode[],
    colliders: AABB[],
    inInterior: boolean,
    opts?: PursuitUpdateOptions,
  ): PursuitUpdateEvent | null {
    for (const [k, v] of this.offenseCooldowns.entries()) {
      const next = v - dt;
      if (next <= 0) this.offenseCooldowns.delete(k);
      else this.offenseCooldowns.set(k, next);
    }
    if (this.civilianCollisionDecay > 0) {
      this.civilianCollisionDecay -= dt;
      if (this.civilianCollisionDecay <= 0) this.civilianCollisionsCount = 0;
    }
    if (this.disableDamageCooldown > 0) {
      this.disableDamageCooldown = Math.max(0, this.disableDamageCooldown - dt);
    }
    if (this.postReleaseGraceSec > 0) {
      this.postReleaseGraceSec = Math.max(0, this.postReleaseGraceSec - dt);
    }

    if (opts?.playerDowned) {
      if (this.heatLevel > 0) {
        this.onPlayerDowned();
      }
      this.stepAmbientPatrolCruisers(dt, playerX, playerZ, nodes, colliders, true, opts);
      this.stepOfficers(dt, playerX, playerZ, colliders, true, opts);
      this.wasInInterior = inInterior;
      return null;
    }

    if (inInterior && !this.wasInInterior && this.heatLevel > 0) {
      if (this.phase === 'chase') {
        this.indoorStakeoutTimer = INDOOR_STAKED_OUT_SEC;
        this.indoorStakedOut = true;
        this.lastKnownX = playerX;
        this.lastKnownZ = playerZ;
        this.hasLastKnown = true;
      } else {
        this.indoorStakeoutTimer = 0;
        this.indoorStakedOut = false;
      }
    } else if (!inInterior && this.wasInInterior) {
      this.indoorStakeoutTimer = 0;
      this.indoorStakedOut = false;
    }
    this.wasInInterior = inInterior;

    const ambientRes = this.stepAmbientPatrolCruisers(
      dt,
      playerX,
      playerZ,
      nodes,
      colliders,
      inInterior,
      opts,
    );
    const officerRes = this.stepOfficers(dt, playerX, playerZ, colliders, inInterior, opts);

    if (ambientRes.spottedSpeeder && this.heatLevel === 0) {
      const rep = this.reportOffense('excessive-speeding', nodes, playerX, playerZ, colliders);
      if (rep) {
        return {
          type: 'speeding-spotted',
          heatLevel: rep.heatLevel,
          message: rep.dispatchLine,
        };
      }
    }

    if (this.heatLevel === 0) {
      this.phase = 'clear';
      this.nearestPoliceDist = Infinity;
      this.nearestChasingCruiser = null;
      this.isBeingArrested = false;
      this.isEvading = false;
      this.arrestProgress = 0;
      return null;
    }

    // ─── REALISTIC 911 DISPATCH EN-ROUTE PHASE (NO INSTANT MAGIC SPAWNS!) ─────
    if (this.phase === 'dispatched') {
      this.isBeingArrested = false;
      this.arrestProgress = Math.max(0, this.arrestProgress - dt * 1.2);

      // If you happen to run right past a beat officer or ambient patrol cruiser while wanted, they spot you now!
      if (!inInterior && (ambientRes.sawPlayer || officerRes.sawPlayer)) {
        this.phase = 'chase';
        this.dispatchEtaSec = 0;
        this.visualMemorySec = VISUAL_MEMORY_SEC;
        this.lastKnownX = playerX;
        this.lastKnownZ = playerZ;
        this.hasLastKnown = true;
        this.activateCruisersForLevel(this.heatLevel, nodes, playerX, playerZ);
        return {
          type: 'spotted',
          heatLevel: this.heatLevel,
          message: 'Patrol unit spotted you on-scene! Pursuit active!',
        };
      }

      this.dispatchEtaSec = Math.max(0, this.dispatchEtaSec - dt);
      this.isEvading = false;

      if (this.dispatchEtaSec <= 0) {
        // Units finally arrive at the REPORTED CRIME SCENE (lastKnownX, lastKnownZ) — NOT your hidden location!
        const distFromScene = distXZ(playerX, playerZ, this.lastKnownX, this.lastKnownZ);
        const stillAtScene = !inInterior && distFromScene < 85;
        this.activateCruisersForLevel(this.heatLevel, nodes, this.lastKnownX, this.lastKnownZ);

        if (stillAtScene) {
          this.phase = 'chase';
          this.visualMemorySec = VISUAL_MEMORY_SEC;
          return {
            type: 'units-arrived',
            heatLevel: this.heatLevel,
            message: `SCPD units arrived in ${this.dispatchDistrictName || 'the area'} — pursuit active!`,
          };
        }

        // Player already fled the crime scene before cops arrived! Cruisers sweep the empty scene!
        this.phase = 'searching';
        this.isEvading = true;
        for (let i = 0; i < this.cruisers.length; i++) {
          if (this.cruisers[i].active) {
            this.pickSearchWaypointNearLkp(this.cruisers[i], nodes, i);
            this.cruisers[i].searchHoldTimer = 4.5 + (i % 3) * 1.5;
          }
        }
        return {
          type: 'lost-sight',
          heatLevel: this.heatLevel,
          message: `SCPD arrived at the scene in ${this.dispatchDistrictName || 'the area'} — you're already clear! Stay out of sight!`,
        };
      }

      return null;
    }

    if (this.contactCooldown > 0) {
      this.contactCooldown = Math.max(0, this.contactCooldown - dt);
    }

    let nearestCruiserDist = ambientRes.nearestChasingDist;
    let nearestLosCruiserDist = Infinity;
    let nearestCruiserRef = ambientRes.nearestChasingRef;
    let anyUnitSeesPlayer = ambientRes.sawPlayer || officerRes.sawPlayer;
    let nearestSpottingDist = Math.min(
      ambientRes.nearestSpottingDist,
      officerRes.nearestSpottingDist,
    );
    let contactEvent = false;
    let heliDeployedEvent = false;

    // ─── STEP 5-STAR SCPD AIR-1 POLICE HELICOPTER ────────────────────────────
    if (this.heatLevel >= 5 && !this.helicopter.active) {
      this.deployHelicopter(this.lastKnownX, this.lastKnownZ);
    } else if (this.heatLevel < 5 && this.helicopter.active) {
      this.helicopter.active = false;
      this.helicopter.hasVisual = false;
      this.helicopterAnnounced = false;
    }
    if (this.helicopter.active) {
      if (!this.helicopterAnnounced) {
        this.helicopterAnnounced = true;
        heliDeployedEvent = true;
      }
      const heliRes = this.stepHelicopter(dt, playerX, playerZ, inInterior, opts);
      if (heliRes.sawPlayer) {
        anyUnitSeesPlayer = true;
        if (heliRes.distToPlayer < nearestSpottingDist) {
          nearestSpottingDist = heliRes.distToPlayer;
        }
      }
    }

    const playerSpeedMps = opts?.playerSpeedMps ?? 0;
    const inVehicle = opts?.inVehicle ?? true;
    const playerVx = opts?.playerVx ?? 0;
    const playerVz = opts?.playerVz ?? 0;

    // ─── STEP ACTIVE PURSUIT CRUISERS (LOS + ROAD PATHING + SEARCH SWEEPS) ────
    for (let i = 0; i < this.cruisers.length; i++) {
      const c = this.cruisers[i];
      if (!c.active) continue;

      const distToPlayer = distXZ(c.x, c.z, playerX, playerZ);

      if (!inInterior) {
        c.hasVisual = canUnitSeeTarget(
          c.x,
          c.z,
          c.yaw,
          c.visionRange,
          c.visionHalfAngle,
          18,
          playerX,
          playerZ,
          colliders,
          inVehicle,
          playerSpeedMps,
        );
        if (c.hasVisual) {
          anyUnitSeesPlayer = true;
          if (distToPlayer < nearestSpottingDist) nearestSpottingDist = distToPlayer;
          if (distToPlayer < nearestLosCruiserDist) nearestLosCruiserDist = distToPlayer;
        }
      } else {
        c.hasVisual = false;
      }

      if (distToPlayer < nearestCruiserDist) {
        nearestCruiserDist = distToPlayer;
        nearestCruiserRef = { x: c.x, z: c.z, dist: distToPlayer };
      }

      // Driver is on foot: the cruiser rolls to a stop and stays parked
      // (never ghost-chases the player with nobody at the wheel).
      if (c.officerDeployed) {
        const fwdX = Math.sin(c.yaw);
        const fwdZ = -Math.cos(c.yaw);
        this.driveCruiserToward(c, dt, c.x + fwdX * 6, c.z + fwdZ * 6, 0, nodes, colliders, false);
        continue;
      }

      if (this.phase === 'chase' && !inInterior && distToPlayer > 290) {
        this.spawnCruiser(c, nodes, this.lastKnownX, this.lastKnownZ, i);
        continue;
      }
      if (this.phase === 'searching' && this.hasLastKnown) {
        const distToLkp = distXZ(c.x, c.z, this.lastKnownX, this.lastKnownZ);
        if (distToLkp > 260) {
          this.spawnCruiser(c, nodes, this.lastKnownX, this.lastKnownZ, i);
          continue;
        }
      }

      let navX: number;
      let navZ: number;
      let desiredBaseSpeed: number;
      let directLosOk = false;

      if (inInterior) {
        if (this.indoorStakeoutTimer > 0) {
          navX = this.lastKnownX;
          navZ = this.lastKnownZ;
          const dEnt = distXZ(c.x, c.z, navX, navZ);
          desiredBaseSpeed = dEnt > 18 ? c.maxSpeed * 0.62 : 0;
        } else {
          if (distXZ(c.x, c.z, c.searchTargetX, c.searchTargetZ) < 14 || c.searchHoldTimer <= 0) {
            this.pickSearchWaypointNearLkp(c, nodes, i);
            c.searchHoldTimer = 6.0;
          }
          c.searchHoldTimer -= dt;
          navX = c.searchTargetX;
          navZ = c.searchTargetZ;
          desiredBaseSpeed = 14.5;
        }
      } else if (this.phase === 'chase' || c.hasVisual) {
        if (!inVehicle) {
          // On foot: CONTAIN, never charge. Each cruiser takes a standoff slot on the
          // ring around the suspect on ITS OWN side (never crossing through the runner
          // to reach the far side) and brakes to a stop there; the deployed officer
          // does the snatching on foot. Driving straight at a runner just rams them.
          const baseAng = Math.atan2(c.z - playerZ, c.x - playerX);
          const standAng = baseAng + (i - 1) * 0.6;
          const standDist = 11.5;
          navX = playerX + Math.cos(standAng) * standDist;
          navZ = playerZ + Math.sin(standAng) * standDist;
          directLosOk = distToPlayer < 40;
          desiredBaseSpeed =
            distToPlayer > 30
              ? c.maxSpeed * 0.75
              : distToPlayer > 17
                ? 9
                : distToPlayer > 12.5
                  ? 3
                  : 0;
          // Deploy from a slow roll alongside the runner (matched pace), not only at a dead stop.
          if (c.hasVisual && distToPlayer < 17 && Math.abs(c.speed) <= 7.5) {
            this.deployOfficerFromCruiser(c, playerX, playerZ, colliders, 7.5);
          }
        } else {
          const leadSec = c.hasVisual && distToPlayer > 18 && distToPlayer < 72 ? 0.5 : 0;
          navX = (c.hasVisual ? playerX : this.lastKnownX) + playerVx * leadSec;
          navZ = (c.hasVisual ? playerZ : this.lastKnownZ) + playerVz * leadSec;
          directLosOk = c.hasVisual;

          // PIT attempt: when alongside/behind a moving suspect car, aim the push
          // bumper at the rear quarter panel on the cruiser's side so the impact
          // spins the suspect car instead of just rear-ending it (damage + yaw
          // impulse in resolveVehicleCruiserCollision do the disabling).
          const pSpeed = Math.hypot(playerVx, playerVz);
          let pitAim = false;
          if (c.hasVisual && pSpeed > 7 && distToPlayer >= 6.5 && distToPlayer <= 36) {
            const fdx = playerVx / pSpeed;
            const fdz = playerVz / pSpeed;
            const rdx = -fdz;
            const rdz = fdx;
            const side = (c.x - playerX) * rdx + (c.z - playerZ) * rdz >= 0 ? 1 : -1;
            navX = playerX - fdx * 3.3 + rdx * side * 1.75 + playerVx * 0.32;
            navZ = playerZ - fdz * 3.3 + rdz * side * 1.75 + playerVz * 0.32;
            directLosOk = true;
            pitAim = true;
          }

          const stopForFootArrest =
            c.hasVisual && playerSpeedMps < 2.6 && distToPlayer < 13.5;

          desiredBaseSpeed =
            stopForFootArrest && distToPlayer < 9.5
              ? 0
              : distToPlayer > 48
                ? c.maxSpeed
                : distToPlayer > 16
                  ? c.maxSpeed * 0.82
                  : c.maxSpeed * 0.52;
          if (pitAim) {
            // Overtake gently onto the rear quarter — enough closing pace to spin, not a full-speed ram.
            desiredBaseSpeed = Math.min(c.maxSpeed, pSpeed + 6.5);
          } else if (distToPlayer < 9 && playerSpeedMps > 7) {
            // Right on the bumper of a moving car: match pace instead of repeated full-speed rear-enders.
            desiredBaseSpeed = Math.min(desiredBaseSpeed, playerSpeedMps + 2);
          }

          // Deploy a foot officer ONLY once the cruiser has actually come to a stop on flat ground!
          if (stopForFootArrest && distToPlayer < 14 && Math.abs(c.speed) <= 2.2) {
            this.deployOfficerFromCruiser(c, playerX, playerZ, colliders);
          }
        }
      } else {
        c.searchHoldTimer -= dt;
        const dSearch = distXZ(c.x, c.z, c.searchTargetX, c.searchTargetZ);
        if (dSearch < 14 || c.searchHoldTimer <= 0) {
          this.pickSearchWaypointNearLkp(c, nodes, i);
          c.searchHoldTimer = 5.5 + (i % 3) * 1.5;
        }
        navX = c.searchTargetX;
        navZ = c.searchTargetZ;
        desiredBaseSpeed = 14.5 + this.heatLevel * 0.8;
      }

      const hitWall = this.driveCruiserToward(
        c,
        dt,
        navX,
        navZ,
        desiredBaseSpeed,
        nodes,
        colliders,
        directLosOk,
      );

      if (hitWall && c.stuckTimer > 5.0) {
        this.spawnCruiser(c, nodes, this.lastKnownX, this.lastKnownZ, i);
        continue;
      }

      if (!inInterior && c.hasVisual && distToPlayer < 4.3 && this.contactCooldown <= 0) {
        this.contactCooldown = 3.2;
        contactEvent = true;
      }
    }

    // Soft cruiser-to-cruiser separation
    for (let i = 0; i < this.cruisers.length; i++) {
      const a = this.cruisers[i];
      if (!a.active) continue;
      for (let j = i + 1; j < this.cruisers.length; j++) {
        const b = this.cruisers[j];
        if (!b.active) continue;
        const dx = a.x - b.x;
        const dz = a.z - b.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < 3.6 * 3.6 && dSq > 1e-4) {
          const d = Math.sqrt(dSq);
          const push = (3.6 - d) * 0.5;
          const nx = dx / d;
          const nz = dz / d;
          a.x += nx * push;
          a.z += nz * push;
          b.x -= nx * push;
          b.z -= nz * push;
        }
      }
    }

    this.nearestPoliceDist = Math.min(nearestCruiserDist, officerRes.nearestOfficerDist);
    this.nearestChasingCruiser = nearestCruiserRef;

    // ─── PURSUIT PHASE STATE MACHINE (CHASE <-> SEARCHING) ────────────────────
    let phaseEvent: PursuitUpdateEvent | null = null;

    if (inInterior) {
      if (this.indoorStakeoutTimer > 0) {
        this.indoorStakeoutTimer = Math.max(0, this.indoorStakeoutTimer - dt);
        this.indoorStakedOut = this.indoorStakeoutTimer > 0;
        this.phase = this.indoorStakedOut ? 'chase' : 'searching';
        if (!this.indoorStakedOut) {
          for (let i = 0; i < this.cruisers.length; i++) {
            if (this.cruisers[i].active) {
              this.pickSearchWaypointNearLkp(this.cruisers[i], nodes, i);
            }
          }
          phaseEvent = {
            type: 'lost-sight',
            heatLevel: this.heatLevel,
            message: 'SCPD lost your trail outside — laying low indoors!',
          };
        }
      } else {
        this.indoorStakedOut = false;
        this.phase = 'searching';
      }
    } else if (anyUnitSeesPlayer) {
      const instantRespot = this.phase === 'chase' || nearestSpottingDist <= 38;
      if (instantRespot) {
        const wasSearching = this.phase === 'searching';
        this.phase = 'chase';
        this.visualMemorySec = VISUAL_MEMORY_SEC;
        this.respotAccumSec = 0;
        this.lastKnownX = playerX;
        this.lastKnownZ = playerZ;
        this.lastKnownVx = playerVx;
        this.lastKnownVz = playerVz;
        this.hasLastKnown = true;
        this.evadeProgressSec = Math.max(0, this.evadeProgressSec - dt * 2.5);
        if (wasSearching) {
          this.evadeProgressSec = 0;
          phaseEvent = {
            type: 'spotted',
            heatLevel: this.heatLevel,
            message: 'SCPD re-acquired visual! Break line of sight!',
          };
        }
      } else {
        this.respotAccumSec += dt;
        if (this.respotAccumSec >= RESPOT_FAR_DELAY_SEC) {
          this.phase = 'chase';
          this.visualMemorySec = VISUAL_MEMORY_SEC;
          this.respotAccumSec = 0;
          this.lastKnownX = playerX;
          this.lastKnownZ = playerZ;
          this.lastKnownVx = playerVx;
          this.lastKnownVz = playerVz;
          this.hasLastKnown = true;
          this.evadeProgressSec = 0;
          phaseEvent = {
            type: 'spotted',
            heatLevel: this.heatLevel,
            message: 'SCPD spotted you! Duck behind cover or outrun them!',
          };
        }
      }
    } else {
      this.respotAccumSec = Math.max(0, this.respotAccumSec - dt * 2);
      if (this.phase === 'chase') {
        this.visualMemorySec = Math.max(0, this.visualMemorySec - dt);
        if (this.visualMemorySec <= 0) {
          this.phase = 'searching';
          for (let i = 0; i < this.cruisers.length; i++) {
            if (this.cruisers[i].active) {
              this.pickSearchWaypointNearLkp(this.cruisers[i], nodes, i);
              this.cruisers[i].searchHoldTimer = 4.5 + (i % 3) * 1.5;
            }
          }
          phaseEvent = {
            type: 'lost-sight',
            heatLevel: this.heatLevel,
            message: 'Line of sight broken! Stay out of police sight cones to escape!',
          };
        }
      }
    }

    // ─── PULL-OUT ("DRIVER OUT OF THE CAR!") ──────────────────────────────────
    // An officer standing at the driver's window of a stopped suspect car physically
    // pulls the driver out onto the street; the on-foot arrest then takes over.
    // (main ejects the player from the vehicle on this event.)
    if (
      !inInterior &&
      inVehicle &&
      this.heatLevel > 0 &&
      playerSpeedMps < 2.4 &&
      officerRes.nearestLosOfficerDist < 4.2
    ) {
      if (!this.pulledOutThisStop) {
        this.carPullOutTimer += dt;
        if (this.carPullOutTimer >= 1.15) {
          this.carPullOutTimer = 0;
          this.pulledOutThisStop = true;
          return {
            type: 'pulled-out',
            heatLevel: this.heatLevel,
            message: 'SCPD officer pulled you out of your car!',
          };
        }
      }
    } else {
      this.carPullOutTimer = Math.max(0, this.carPullOutTimer - dt * 2);
    }
    if (playerSpeedMps > 3.5) this.pulledOutThisStop = false;

    // ─── ARREST ("DETAINED") LOGIC (REQUIRES DIRECT LINE-OF-SIGHT!) ────────────
    const pinnedOnFoot =
      !inInterior &&
      !inVehicle &&
      (officerRes.nearestLosOfficerDist < 3.4 ||
        (nearestLosCruiserDist < 4.6 && playerSpeedMps < 2.2));
    const pinnedInCar =
      !inInterior &&
      inVehicle &&
      playerSpeedMps < 2.4 &&
      (nearestLosCruiserDist < 7.0 || officerRes.nearestLosOfficerDist < 4.0);

    this.isBeingArrested = Boolean(opts && (pinnedOnFoot || pinnedInCar));

    if (this.isBeingArrested) {
      this.arrestProgress = clamp(this.arrestProgress + dt / ARREST_SECONDS, 0, 1);
      if (this.arrestProgress >= 1) {
        const fineCash = this.getFineForCurrentLevel();
        const charges =
          this.rapSheet.length > 0 ? [...this.rapSheet] : ['Evading Sol Coast Metro Police'];
        this.clearHeat();
        this.postReleaseGraceSec = POST_RELEASE_GRACE_SEC;
        return {
          type: 'busted',
          heatLevel: 0,
          fineCash,
          charges,
          releaseX: METRO_PRECINCT_RELEASE.x,
          releaseZ: METRO_PRECINCT_RELEASE.z,
          releaseYaw: METRO_PRECINCT_RELEASE.yaw,
          message: `DETAINED BY SOL COAST METRO POLICE — Bail & Impound Fine: $${fineCash.toLocaleString()}`,
        };
      }
    } else {
      if (this.arrestProgress > 0.45 && !this.resistedArrestThisChase && playerSpeedMps > 6.5) {
        this.resistedArrestThisChase = true;
        this.reportOffense('resisting-arrest', nodes, playerX, playerZ, colliders);
      }
      this.arrestProgress = Math.max(0, this.arrestProgress - dt * 1.1);
    }

    // ─── EVASION COOLDOWN (SURVIVE SEARCH PHASE UNSEEN -> FULL ESCAPE!) ───────
    this.isEvading = this.phase === 'searching';
    if (this.isEvading) {
      let rate = 1.0;
      if (inInterior && !this.indoorStakedOut) {
        rate = 1.5;
      } else if (this.nearestPoliceDist > 120) {
        rate = 1.35;
      } else if (!inVehicle && playerSpeedMps < 1.5) {
        rate = 1.15;
      }

      this.evadeProgressSec += dt * rate;
      const evadeDuration = this.getEvadeDurationSec();
      if (this.evadeProgressSec >= evadeDuration) {
        this.clearHeat();
        return {
          type: 'evaded',
          heatLevel: 0,
          message: 'ESCAPED! Sol Coast Metro Police called off the search.',
        };
      }
    } else if (this.phase === 'chase') {
      this.evadeProgressSec = Math.max(0, this.evadeProgressSec - dt * 1.5);
    }

    if (heliDeployedEvent) {
      return {
        type: 'helicopter-deployed',
        heatLevel: this.heatLevel,
        message: 'PRIORITY 1 LOCKDOWN — SCPD Air-1 Police Helicopter deployed overhead!',
      };
    }

    if (phaseEvent) {
      return phaseEvent;
    }

    if (contactEvent) {
      return {
        type: 'contact',
        heatLevel: this.heatLevel,
        message: 'SCPD Interceptor closing in! Break line of sight or hit a Respray Bay!',
      };
    }

    return null;
  }
}

export interface PursuitRenderer {
  root: THREE.Group;
  attachGltfCars: (cloneCar: (kind: PoliceVehicleModelKind) => THREE.Group | null) => void;
  attachGltfHelicopter: (cloneHeli: () => THREE.Group | null) => void;
  attachGltfOfficers: (
    clonePerson: (variantIndex?: number, uniform?: NpcUniformKind) => ClonedPerson | null,
  ) => void;
  sync: (
    manager: PursuitManager,
    elapsed: number,
    dt?: number,
    nightFactor?: number,
    focusX?: number,
    focusZ?: number,
  ) => void;
}

/** Exact roof mount & grille coordinates measured directly from car_suv.glb, car_ev.glb, and car_gt.glb. */
const CRUISER_FIT: Record<
  'suv' | 'ev' | 'gt',
  {
    roofY: number;
    roofZ: number;
    barScaleX: number;
    grilleZ: number;
    grilleY: number;
    headY: number;
    headZ: number;
    headX: number;
    tailY: number;
    tailZ: number;
    showPushBar: boolean;
  }
> = {
  suv: {
    roofY: 1.735,
    roofZ: 0.08,
    barScaleX: 1.0,
    grilleZ: -2.37,
    grilleY: 0.72,
    headY: 0.86,
    headZ: -2.36,
    headX: 0.72,
    tailY: 0.94,
    tailZ: 2.34,
    showPushBar: true,
  },
  ev: {
    roofY: 1.535,
    roofZ: 0.14,
    barScaleX: 0.92,
    grilleZ: -2.2,
    grilleY: 0.56,
    headY: 0.72,
    headZ: -2.18,
    headX: 0.68,
    tailY: 0.82,
    tailZ: 2.18,
    showPushBar: false,
  },
  gt: {
    roofY: 1.28,
    roofZ: 0.16,
    barScaleX: 0.86,
    grilleZ: -2.32,
    grilleY: 0.44,
    headY: 0.62,
    headZ: -2.29,
    headX: 0.68,
    tailY: 0.68,
    tailZ: 2.28,
    showPushBar: false,
  },
};

/**
 * Renders showroom-quality Sol Coast Metro Police (SCPD) clearcoat interceptors
 * (flush-mounted aerodynamic LED lightbar + bloom strobe halos, grille wig-wags, SUV PIT push-bumper,
 * tinted clearcoat glass, glowing LED headlights/taillights, grounded contact shadow & dynamic suspension)
 * AND properly grounded, foot-synced 3D uniformed police officers!
 */
export function createPursuitRenderer(scene: THREE.Scene): PursuitRenderer {
  const root = new THREE.Group();

  // High-gloss clearcoat automotive police materials (matching player & traffic PBR quality)
  const paintMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b1220,
    metalness: 0.78,
    roughness: 0.14,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    envMapIntensity: 1.7,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x050b16,
    roughness: 0.04,
    metalness: 0.25,
    clearcoat: 1.0,
    envMapIntensity: 2.0,
  });
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xfff8e6,
    emissive: 0xffeec0,
    emissiveIntensity: 1.5,
  });
  const tailMat = new THREE.MeshStandardMaterial({
    color: 0xff1e3e,
    emissive: 0xff1133,
    emissiveIntensity: 1.15,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe6edf8,
    metalness: 0.94,
    roughness: 0.12,
  });
  const bumperSteelMat = new THREE.MeshStandardMaterial({
    color: 0x161b24,
    metalness: 0.86,
    roughness: 0.3,
  });
  const barHousingMat = new THREE.MeshStandardMaterial({
    color: 0x10151f,
    metalness: 0.75,
    roughness: 0.26,
  });
  const smokedLensMat = new THREE.MeshPhysicalMaterial({
    color: 0xdbe6f6,
    roughness: 0.08,
    metalness: 0.05,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.42,
  });
  const uniformNavyMat = new THREE.MeshStandardMaterial({
    color: 0x111f3c,
    roughness: 0.76,
    metalness: 0.04,
  });

  const shadowTex = createContactShadowTexture();
  const glowCanvas = document.createElement('canvas');
  glowCanvas.width = 64;
  glowCanvas.height = 64;
  const gCtx = glowCanvas.getContext('2d');
  if (gCtx) {
    const grad = gCtx.createRadialGradient(32, 32, 2, 32, 32, 31);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.35, 'rgba(255,255,255,0.65)');
    grad.addColorStop(0.75, 'rgba(255,255,255,0.16)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    gCtx.fillStyle = grad;
    gCtx.fillRect(0, 0, 64, 64);
  }
  const glowTex = new THREE.CanvasTexture(glowCanvas);

  const carShadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.56,
  });
  const carShadowGeo = new THREE.PlaneGeometry(2.55, 5.1);
  carShadowGeo.rotateX(-Math.PI * 0.5);

  const headGlowMat = new THREE.SpriteMaterial({
    map: glowTex,
    color: 0xfff3d4,
    transparent: true,
    opacity: 0.38,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const brakeGlowMat = new THREE.SpriteMaterial({
    map: glowTex,
    color: 0xff2238,
    transparent: true,
    opacity: 0.48,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const makeCruiserRig = () => {
    const g = new THREE.Group();
    g.visible = false;

    // Grounded contact shadow directly on road surface (never tilts with chassis pitch/roll!)
    const contactShadow = new THREE.Mesh(carShadowGeo, carShadowMat);
    contactShadow.position.y = 0.035;
    g.add(contactShadow);

    // Suspended chassis pivot for realistic braking dive & corner body roll
    const bodyPivot = new THREE.Group();
    g.add(bodyPivot);

    const fallback = new THREE.Mesh(new THREE.BoxGeometry(1.92, 1.28, 4.45), paintMat);
    fallback.position.y = 0.72;
    bodyPivot.add(fallback);

    const modelSlot = new THREE.Group();
    bodyPivot.add(modelSlot);

    // Sculpted tubular steel PIT push-bumper (mounted ONLY on SUV cruisers, flush to front nose!)
    const pushBar = new THREE.Group();
    pushBar.position.set(0, 0.58, -2.39);
    const tubeGeo = new THREE.CylinderGeometry(0.032, 0.032, 1.06, 10);
    tubeGeo.rotateZ(Math.PI * 0.5);
    const topTube = new THREE.Mesh(tubeGeo, bumperSteelMat);
    topTube.position.y = 0.16;
    const midTube = new THREE.Mesh(tubeGeo, bumperSteelMat);
    midTube.position.y = -0.02;
    const uprightGeo = new THREE.BoxGeometry(0.065, 0.44, 0.14);
    const leftUp = new THREE.Mesh(uprightGeo, bumperSteelMat);
    leftUp.position.set(-0.36, 0.06, 0.03);
    const rightUp = new THREE.Mesh(uprightGeo, bumperSteelMat);
    rightUp.position.set(0.36, 0.06, 0.03);
    pushBar.add(topTube, midTube, leftUp, rightUp);
    bodyPivot.add(pushBar);

    // Flush-mounted sleek aerodynamic low-profile LED lightbar with rubber roof mounting feet
    const barGroup = new THREE.Group();
    barGroup.position.set(0, 1.735, 0.08);
    // Mounting feet reaching down cleanly into the roof curve (zero floating gap!)
    const footGeo = new THREE.BoxGeometry(0.08, 0.09, 0.14);
    const leftFoot = new THREE.Mesh(footGeo, barHousingMat);
    leftFoot.position.set(-0.46, -0.025, 0);
    const rightFoot = new THREE.Mesh(footGeo, barHousingMat);
    rightFoot.position.set(0.46, -0.025, 0);
    // Low-profile chamfered aluminum center spine
    const barSpine = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.036, 0.2), barHousingMat);
    barSpine.position.y = 0.02;
    const centerCap = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.068, 0.22), barHousingMat);
    centerCap.position.y = 0.048;
    // Left Red & Right Blue high-intensity LED cores inside smoked optical housings
    const redCoreMat = new THREE.MeshBasicMaterial({ color: 0x551120 });
    const blueCoreMat = new THREE.MeshBasicMaterial({ color: 0x0e3b52 });
    const redCore = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.046, 0.14), redCoreMat);
    redCore.position.set(-0.29, 0.052, 0);
    const blueCore = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.046, 0.14), blueCoreMat);
    blueCore.position.set(0.29, 0.052, 0);
    const leftLens = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.066, 0.21), smokedLensMat);
    leftLens.position.set(-0.3, 0.052, 0);
    const rightLens = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.066, 0.21), smokedLensMat);
    rightLens.position.set(0.3, 0.052, 0);
    // Additive emergency strobe bloom halos
    const redHaloMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: 0xff1e44,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const blueHaloMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: 0x1ee0ff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const redHalo = new THREE.Sprite(redHaloMat);
    redHalo.position.set(-0.32, 0.07, 0);
    redHalo.scale.set(1.35, 1.35, 1);
    const blueHalo = new THREE.Sprite(blueHaloMat);
    blueHalo.position.set(0.32, 0.07, 0);
    blueHalo.scale.set(1.35, 1.35, 1);

    barGroup.add(leftFoot, rightFoot, barSpine, centerCap, redCore, blueCore, leftLens, rightLens, redHalo, blueHalo);
    bodyPivot.add(barGroup);

    // Front grille wig-wag strobe LEDs (tucked cleanly into intake)
    const grilleGroup = new THREE.Group();
    const grilleRed = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.036, 0.03), redCoreMat);
    grilleRed.position.x = -0.22;
    const grilleBlue = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.036, 0.03), blueCoreMat);
    grilleBlue.position.x = 0.22;
    grilleGroup.add(grilleRed, grilleBlue);
    bodyPivot.add(grilleGroup);

    // Headlight & brake-light subtle glow sprites
    const headLeft = new THREE.Sprite(headGlowMat);
    headLeft.scale.set(0.68, 0.68, 1);
    const headRight = new THREE.Sprite(headGlowMat);
    headRight.scale.set(0.68, 0.68, 1);
    const brakeLeft = new THREE.Sprite(brakeGlowMat);
    brakeLeft.scale.set(0.62, 0.62, 1);
    const brakeRight = new THREE.Sprite(brakeGlowMat);
    brakeRight.scale.set(0.62, 0.62, 1);
    bodyPivot.add(headLeft, headRight, brakeLeft, brakeRight);

    root.add(g);
    return {
      group: g,
      bodyPivot,
      fallback,
      modelSlot,
      pushBar,
      barGroup,
      grilleGroup,
      redCoreMat,
      blueCoreMat,
      redHalo,
      blueHalo,
      redHaloMat,
      blueHaloMat,
      headLeft,
      headRight,
      brakeLeft,
      brakeRight,
    };
  };

  const pursuitHandles = Array.from({ length: MAX_PURSUIT_CRUISERS }, makeCruiserRig);
  const patrolHandles = Array.from({ length: AMBIENT_PATROL_ROUTES.length }, makeCruiserRig);

  // ─── 5-STAR SCPD AIR-1 POLICE HELICOPTER RIG + VOLUMETRIC SEARCHLIGHT BEAM ──
  const heliRoot = new THREE.Group();
  heliRoot.visible = false;
  const heliBodyPivot = new THREE.Group();
  heliRoot.add(heliBodyPivot);
  const heliModelSlot = new THREE.Group();
  heliBodyPivot.add(heliModelSlot);

  // Fallback silhouette in case GLB is still loading
  const heliFallback = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.5, 5.2), paintMat);
  heliFallback.position.y = 1.6;
  heliBodyPivot.add(heliFallback);

  const heliStrobeRedMat = new THREE.MeshBasicMaterial({ color: 0xff1e44 });
  const heliStrobeBlueMat = new THREE.MeshBasicMaterial({ color: 0x1ee0ff });
  const heliRedHaloMat = new THREE.SpriteMaterial({
    map: glowTex,
    color: 0xff1e44,
    transparent: true,
    opacity: 0.7,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const heliBlueHaloMat = new THREE.SpriteMaterial({
    map: glowTex,
    color: 0x1ee0ff,
    transparent: true,
    opacity: 0.7,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const heliRedHalo = new THREE.Sprite(heliRedHaloMat);
  heliRedHalo.position.set(-0.32, 0.82, -0.35);
  heliRedHalo.scale.set(2.4, 2.4, 1);
  const heliBlueHalo = new THREE.Sprite(heliBlueHaloMat);
  heliBlueHalo.position.set(0.32, 0.82, -0.35);
  heliBlueHalo.scale.set(2.4, 2.4, 1);
  heliBodyPivot.add(heliRedHalo, heliBlueHalo);

  // Exact Nightsun SX-16 chin-pod searchlight mount anchor (matches SearchlightLens in police_helicopter.glb!)
  const heliSearchlightOrigin = new THREE.Object3D();
  heliSearchlightOrigin.position.set(0.75, 0.74, -2.31);
  heliBodyPivot.add(heliSearchlightOrigin);

  // Bright xenon lens core flare directly on the Nightsun pod
  const heliLensFlareMat = new THREE.SpriteMaterial({
    map: glowTex,
    color: 0xeaf6ff,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const heliLensFlare = new THREE.Sprite(heliLensFlareMat);
  heliLensFlare.scale.set(2.0, 2.0, 1);
  heliSearchlightOrigin.add(heliLensFlare);

  // Real physical Three.js SpotLight casting directional xenon illumination onto streets, cars & player!
  // Kept visible = true permanently (intensity = 0 when inactive) to avoid mid-game GLSL shader recompiles.
  const heliSpotTarget = new THREE.Object3D();
  root.add(heliSpotTarget);
  const heliSpotLight = new THREE.SpotLight(0xeef6ff, 0, 145, 0.175, 0.52, 1.15);
  heliSpotLight.visible = false;
  heliSpotLight.target = heliSpotTarget;
  root.add(heliSpotLight);

  // Custom soft-edge Fresnel + axial-attenuation volumetric xenon beam shaft (ZERO hard plastic cone edges!)
  const beamGeo = new THREE.CylinderGeometry(1.0, 1.0, 1.0, 28, 6, true);
  beamGeo.translate(0, -0.5, 0);
  const beamUniforms = {
    uColor: { value: new THREE.Color(0xd9eeff) },
    uOpacity: { value: 0.1 },
    uTopRadius: { value: 0.16 },
    uBottomRadius: { value: 8.5 },
    uBeamLen: { value: 50.0 },
    uTime: { value: 0.0 },
  };
  const beamMat = new THREE.ShaderMaterial({
    uniforms: beamUniforms,
    vertexShader: `
      uniform float uTopRadius;
      uniform float uBottomRadius;
      uniform float uBeamLen;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vPosView;
      void main() {
        vUv = uv;
        float t = clamp(1.0 - uv.y, 0.0, 1.0);
        float radius = mix(uTopRadius, uBottomRadius, t);
        vec3 pos = vec3(position.x * radius, position.y * uBeamLen, position.z * radius);
        float slope = (uBottomRadius - uTopRadius) / max(1.0, uBeamLen);
        vec3 coneNormal = normalize(vec3(normal.x, slope, normal.z));
        vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
        vPosView = mvPos.xyz;
        vNormalView = normalize(normalMatrix * coneNormal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vPosView;
      void main() {
        vec3 viewDir = normalize(-vPosView);
        float fresnel = abs(dot(normalize(vNormalView), viewDir));
        float edgeFade = pow(smoothstep(0.06, 0.88, fresnel), 2.15);
        // Brightest near the Nightsun lens, attenuating realistically down through coastal haze
        float axial = pow(clamp(vUv.y, 0.0, 1.0), 0.72)
          * smoothstep(0.0, 0.15, vUv.y)
          * smoothstep(1.0, 0.96, vUv.y);
        float dust = 0.91 + 0.09 * sin(vUv.y * 16.0 - uTime * 1.7 + vUv.x * 12.566);
        float alpha = edgeFade * axial * dust * uOpacity;
        if (alpha < 0.002) discard;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const searchlightBeam = new THREE.Mesh(beamGeo, beamMat);
  searchlightBeam.frustumCulled = false;
  searchlightBeam.visible = false;
  root.add(searchlightBeam);

  // Realistic tightly-bounded soft-penumbra elliptical ground illumination pool (matches oblique cone projection!)
  const spotCanvas = document.createElement('canvas');
  spotCanvas.width = 128;
  spotCanvas.height = 128;
  const sCtx = spotCanvas.getContext('2d');
  if (sCtx) {
    const sGrad = sCtx.createRadialGradient(64, 64, 4, 64, 64, 62);
    sGrad.addColorStop(0.0, 'rgba(244, 250, 255, 1.0)');
    sGrad.addColorStop(0.45, 'rgba(228, 242, 255, 0.68)');
    sGrad.addColorStop(0.76, 'rgba(204, 228, 255, 0.20)');
    sGrad.addColorStop(1.0, 'rgba(185, 215, 255, 0.0)');
    sCtx.fillStyle = sGrad;
    sCtx.fillRect(0, 0, 128, 128);
  }
  const spotPoolTex = new THREE.CanvasTexture(spotCanvas);
  const spotPoolGeo = new THREE.PlaneGeometry(2, 2);
  spotPoolGeo.rotateX(-Math.PI * 0.5);
  const spotPoolMat = new THREE.MeshBasicMaterial({
    map: spotPoolTex,
    color: 0xeef7ff,
    transparent: true,
    opacity: 0.22,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const spotPoolMesh = new THREE.Mesh(spotPoolGeo, spotPoolMat);
  spotPoolMesh.visible = false;
  root.add(spotPoolMesh);

  let heliMainRotor: THREE.Object3D | null = null;
  let heliTailRotor: THREE.Object3D | null = null;
  const _beamFrom = new THREE.Vector3();
  const _beamTo = new THREE.Vector3();
  const _beamDir = new THREE.Vector3();
  const _beamUp = new THREE.Vector3(0, -1, 0);
  const _beamQuat = new THREE.Quaternion();

  root.add(heliRoot);

  // Uniformed 3D Police Officers with grounded tumblePivot matching pedestrians.ts!
  const officerShadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.48,
  });
  const officerShadowGeo = new THREE.PlaneGeometry(0.95, 0.95);
  officerShadowGeo.rotateX(-Math.PI * 0.5);

  const officerCount = BEAT_OFFICER_POSTS.length + 4;
  const officerHandles = Array.from({ length: officerCount }, () => {
    const g = new THREE.Group();
    g.visible = false;

    const shadow = new THREE.Mesh(officerShadowGeo, officerShadowMat);
    shadow.position.y = 0.03;
    g.add(shadow);

    const tumblePivot = new THREE.Group();
    tumblePivot.position.y = 0.92;
    g.add(tumblePivot);

    root.add(g);
    return {
      group: g,
      tumblePivot,
      avatarRoot: null as THREE.Object3D | null,
      rig: null as HumanRigController | null,
    };
  });

  scene.add(root);

  const attachCarToHandle = (
    h: ReturnType<typeof makeCruiserRig>,
    kind: 'suv' | 'ev' | 'gt',
    cloneCar: (k: PoliceVehicleModelKind) => THREE.Group | null,
  ) => {
    const policeKind: PoliceVehicleModelKind = kind === 'suv' ? 'suv' : 'interceptor';
    const model = cloneCar(policeKind);
    if (!model) return;
    let hasBuiltInLightbar = false;
    let hasBuiltInPushBar = false;
    model.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      obj.castShadow = false;
      obj.receiveShadow = false;
      const objName = obj.name.toLowerCase();
      const matName = Array.isArray(obj.material)
        ? ''
        : (obj.material?.name ?? '').toLowerCase();

      if (objName.includes('lightbarred') || objName.includes('grillered')) {
        obj.material = h.redCoreMat;
        hasBuiltInLightbar = true;
      } else if (objName.includes('lightbarblue') || objName.includes('grilleblue')) {
        obj.material = h.blueCoreMat;
        hasBuiltInLightbar = true;
      } else if (objName.includes('pushbar')) {
        hasBuiltInPushBar = true;
      } else if (matName === 'paint' || matName.startsWith('body paint') || matName === 'body_color') {
        obj.material = paintMat;
      } else if (matName.startsWith('glass') || matName.includes('tinted glass') || matName === 'policetintglass') {
        obj.material = glassMat;
      } else if (matName === 'redlens' || matName.includes('tail lamp') || matName === 'policetaillight') {
        obj.material = tailMat;
      } else if (matName === 'clearlens' || matName.includes('clear lamp') || matName === 'policeheadlight') {
        obj.material = headMat;
      } else if (matName === 'chrome' || matName === 'metal_chrome' || matName === 'policechrome') {
        obj.material = chromeMat;
      }
    });
    h.modelSlot.add(model);
    h.fallback.visible = false;

    const fit = CRUISER_FIT[policeKind === 'suv' ? 'suv' : 'ev'];
    h.barGroup.position.set(0, fit.roofY, fit.roofZ);
    h.barGroup.scale.set(fit.barScaleX, 1, 1);
    if (hasBuiltInLightbar) {
      // Hide procedural lightbar geometry & keep ONLY the bright red/blue bloom strobe halos over the Blender lightbar!
      for (const child of h.barGroup.children) {
        child.visible = child instanceof THREE.Sprite;
      }
      h.grilleGroup.visible = false;
    }
    h.pushBar.visible = !hasBuiltInPushBar && fit.showPushBar;
    h.grilleGroup.position.set(0, fit.grilleY, fit.grilleZ);
    h.headLeft.position.set(-fit.headX, fit.headY, fit.headZ);
    h.headRight.position.set(fit.headX, fit.headY, fit.headZ);
    h.brakeLeft.position.set(-fit.headX, fit.tailY, fit.tailZ);
    h.brakeRight.position.set(fit.headX, fit.tailY, fit.tailZ);
  };

  return {
    root,
    attachGltfCars(cloneCar) {
      pursuitHandles.forEach((h, i) => {
        const kind: 'suv' | 'ev' | 'gt' = i % 3 === 0 ? 'suv' : i % 3 === 1 ? 'ev' : 'gt';
        attachCarToHandle(h, kind, cloneCar);
      });
      patrolHandles.forEach((h, i) => {
        const kind: 'suv' | 'ev' = i % 2 === 0 ? 'suv' : 'ev';
        attachCarToHandle(h, kind, cloneCar);
      });
    },

    attachGltfHelicopter(cloneHeli) {
      const model = cloneHeli();
      if (!model) return;
      model.traverse((obj) => {
        if (obj.name === 'MainRotor') {
          heliMainRotor = obj;
        } else if (obj.name === 'TailRotor') {
          heliTailRotor = obj;
        } else if (obj instanceof THREE.Mesh) {
          obj.castShadow = false;
          obj.receiveShadow = false;
          if (obj.name === 'StrobeRed') {
            obj.material = heliStrobeRedMat;
          } else if (obj.name === 'StrobeBlue') {
            obj.material = heliStrobeBlueMat;
          }
        }
      });
      heliModelSlot.add(model);
      heliFallback.visible = false;
    },

    attachGltfOfficers(clonePerson) {
      officerHandles.forEach((h, i) => {
        // Use dedicated Blender-tailored Sol Coast Metro Police officer GLB (uniform: 'police')!
        const cloned = clonePerson(i + 3, 'police') ?? clonePerson(i + 3, 'security');
        if (!cloned) return;
        // Align avatar feet solidly to y=0 under tumblePivot at y=0.92 (exact match with pedestrians.ts!)
        cloned.scene.position.y = -0.92;

        // Only apply fallback recolor if the dedicated police GLB wasn't available
        const hasPoliceCap = Boolean(cloned.scene.getObjectByName('PoliceCapCrown'));
        if (!hasPoliceCap) {
          cloned.scene.traverse((obj) => {
            if (!(obj instanceof THREE.Mesh)) return;
            const matName = Array.isArray(obj.material) ? '' : (obj.material?.name ?? '');
            if (matName === 'SecBlackSuit' || matName === 'SecBlackPants') {
              obj.material = uniformNavyMat;
            }
          });
        }

        h.tumblePivot.add(cloned.scene);
        h.avatarRoot = cloned.scene;
        const rig = createHumanRigController(cloned.scene, cloned.animations, cloned.preferredWalkClip);
        rig.update(0.016, 0, false, true, i * 0.6);
        h.rig = rig;
      });
    },

    sync(manager, elapsed, dt = 1 / 60, nightFactor = 0.35, focusX?: number, focusZ?: number) {
      const flashFast = Math.sin(elapsed * 20) > 0;
      const flashSearch = Math.sin(elapsed * 9) > 0;
      const isSearching = manager.phase === 'searching';
      const hasFocus = focusX !== undefined && focusZ !== undefined;
      const pursuitCullSq = 320 * 320;
      const patrolCullSq = 240 * 240;
      const officerCullSq = 125 * 125;
      const officerAnimSq = 85 * 85;

      // 1. Active Pursuit Interceptor Cruisers
      for (let i = 0; i < pursuitHandles.length; i++) {
        const c = manager.cruisers[i];
        const h = pursuitHandles[i];
        let vis = c.active;
        if (vis && hasFocus) {
          const dx = c.x - focusX!;
          const dz = c.z - focusZ!;
          vis = dx * dx + dz * dz < pursuitCullSq;
        }
        h.group.visible = vis;
        if (!vis) continue;
        h.group.position.set(c.x, c.y, c.z);
        h.group.rotation.y = -c.yaw;
        h.bodyPivot.rotation.set(c.pitchTilt, 0, c.rollTilt);

        const flash = isSearching ? flashSearch : flashFast;
        const redHex = flash ? (isSearching ? 0xffae33 : 0xff1e44) : 0x3b0b16;
        const blueHex = flash ? 0x0b2a42 : 0x1ee0ff;
        h.redCoreMat.color.setHex(redHex);
        h.blueCoreMat.color.setHex(blueHex);
        h.redHalo.visible = true;
        h.blueHalo.visible = true;
        h.redHaloMat.opacity = flash ? (isSearching ? 0.55 : 0.85) : 0.04;
        h.blueHaloMat.opacity = flash ? 0.04 : isSearching ? 0.55 : 0.85;
        h.brakeLeft.visible = c.braking;
        h.brakeRight.visible = c.braking;
      }

      // 2. Ambient Beat Patrol Cruisers
      for (let i = 0; i < patrolHandles.length; i++) {
        const c = manager.patrolCruisers[i];
        const h = patrolHandles[i];
        let vis = c.active;
        if (vis && hasFocus) {
          const dx = c.x - focusX!;
          const dz = c.z - focusZ!;
          vis = dx * dx + dz * dz < patrolCullSq;
        }
        h.group.visible = vis;
        if (!vis) continue;
        h.group.position.set(c.x, c.y, c.z);
        h.group.rotation.y = -c.yaw;
        h.bodyPivot.rotation.set(c.pitchTilt, 0, c.rollTilt);

        const lightsHot = manager.heatLevel > 0 && (manager.phase === 'chase' || c.hasVisual);
        if (lightsHot) {
          h.redCoreMat.color.setHex(flashFast ? 0xff1e44 : 0x3b0b16);
          h.blueCoreMat.color.setHex(flashFast ? 0x0b2a42 : 0x1ee0ff);
          h.redHalo.visible = true;
          h.blueHalo.visible = true;
          h.redHaloMat.opacity = flashFast ? 0.8 : 0.04;
          h.blueHaloMat.opacity = flashFast ? 0.04 : 0.8;
        } else {
          h.redCoreMat.color.setHex(0x4c1120);
          h.blueCoreMat.color.setHex(0x164a66);
          h.redHalo.visible = false;
          h.blueHalo.visible = false;
        }
        h.brakeLeft.visible = c.braking;
        h.brakeRight.visible = c.braking;
      }

      // 3. Uniformed Police Officers on foot (distance-culled + skip distant AnimationMixer!)
      for (let i = 0; i < officerHandles.length && i < manager.officers.length; i++) {
        const off = manager.officers[i];
        const h = officerHandles[i];
        let vis = off.active;
        let dSq = 0;
        if (vis && hasFocus) {
          const dx = off.x - focusX!;
          const dz = off.z - focusZ!;
          dSq = dx * dx + dz * dz;
          vis = dSq < officerCullSq;
        }
        h.group.visible = vis;
        if (!vis) continue;

        h.group.position.set(off.x, off.y, off.z);
        h.group.rotation.y = -off.yaw;

        const downed = off.downedTimer > 0;
        const mode = downed ? 'downed' : Math.abs(off.fallPitch) > 0.05 ? 'recovering' : 'normal';
        h.tumblePivot.position.y = computeTumblePivotY(off.fallPitch, 0, mode);
        h.tumblePivot.rotation.set(off.fallPitch, 0, 0);

        if (h.rig && (!hasFocus || dSq < officerAnimSq)) {
          if (off.pendingHitReact) {
            off.pendingHitReact = false;
            h.rig.playCombatAction('hitReact');
          }
          const isRunning = !downed && off.actualSpeed > 2.6;
          const animSpeed = downed ? 0.1 : off.actualSpeed * 2.25;
          h.rig.update(
            dt,
            animSpeed,
            isRunning,
            true,
            elapsed + i,
            downed,
            { combatStance: manager.heatLevel > 0 && off.hasVisual && off.actualSpeed < 0.25 },
          );
          if (h.avatarRoot && (downed || Math.abs(off.fallPitch) > 0.12)) {
            applyGroundedPose(h.avatarRoot, off.fallPitch, 0, mode, i + 7);
          }
        }
      }

      // 4. 5-Star SCPD Air-1 Police Helicopter (spinning main/tail rotors + Nightsun xenon searchlight!)
      const heli = manager.helicopter;
      heliRoot.visible = heli.active;
      searchlightBeam.visible = heli.active;
      spotPoolMesh.visible = heli.active;
      if (heli.active) {
        heliRoot.position.set(heli.x, heli.y, heli.z);
        heliRoot.rotation.y = -heli.yaw;
        heliBodyPivot.rotation.set(heli.pitchTilt, 0, heli.rollTilt);

        if (heliMainRotor) {
          heliMainRotor.rotation.y = heli.rotorAngle;
        }
        if (heliTailRotor) {
          heliTailRotor.rotation.x = heli.tailRotorAngle;
        }

        heliStrobeRedMat.color.setHex(flashFast ? 0xff1e44 : 0x3a0a14);
        heliStrobeBlueMat.color.setHex(flashFast ? 0x0b2a42 : 0x1ee0ff);
        heliRedHaloMat.opacity = flashFast ? 0.82 : 0.08;
        heliBlueHaloMat.opacity = flashFast ? 0.08 : 0.82;

        // Measure exact world position of the Nightsun searchlight pod on the banking fuselage
        heliRoot.updateMatrixWorld(true);
        heliSearchlightOrigin.getWorldPosition(_beamFrom);
        _beamTo.set(heli.spotX, heli.spotY + 0.06, heli.spotZ);
        _beamDir.subVectors(_beamTo, _beamFrom);
        const beamLen = Math.max(4, _beamDir.length());
        _beamDir.divideScalar(beamLen);
        _beamQuat.setFromUnitVectors(_beamUp, _beamDir);

        // Adapt searchlight beam, real SpotLight & ground ellipse realistically to day/dusk/night!
        const nf = clamp(nightFactor, 0, 1);
        const halfAngle = 0.165; // ~9.5 deg crisp Nightsun xenon half-angle
        const beamEndRadius = clamp(beamLen * Math.tan(halfAngle), 3.2, 11.2);

        // Real Three.js SpotLight casting directional light onto asphalt, buildings, vehicles & player
        heliSpotLight.visible = true;
        heliSpotLight.position.copy(_beamFrom);
        heliSpotLight.angle = halfAngle + 0.015;
        heliSpotLight.intensity = lerp(16, 125, nf);
        heliSpotTarget.position.set(heli.spotX, heli.spotY, heli.spotZ);
        heliSpotTarget.updateMatrixWorld();

        // Crisp Nightsun lens flare on chin pod
        heliLensFlareMat.opacity = lerp(0.55, 0.95, nf);
        const flareScale = lerp(1.5, 2.5, nf);
        heliLensFlare.scale.set(flareScale, flareScale, 1);

        // Soft-edge Fresnel volumetric shaft (subtle in sunny daylight, atmospheric xenon beam at dusk/night)
        searchlightBeam.position.copy(_beamFrom);
        searchlightBeam.quaternion.copy(_beamQuat);
        beamUniforms.uTopRadius.value = 0.16;
        beamUniforms.uBottomRadius.value = beamEndRadius;
        beamUniforms.uBeamLen.value = beamLen;
        beamUniforms.uOpacity.value = lerp(0.025, 0.155, nf);
        beamUniforms.uTime.value = elapsed;

        // Perspective-matched elliptical ground pool hugging terrain along the oblique beam direction
        const sinElev = clamp((_beamFrom.y - _beamTo.y) / beamLen, 0.38, 1.0);
        const minorR = beamEndRadius * 0.96;
        const majorR = Math.min(minorR / sinElev, 15.0);
        const poolPulse = 0.985 + 0.015 * Math.sin(elapsed * 7.5);
        spotPoolMesh.position.set(heli.spotX, heli.spotY + 0.08, heli.spotZ);
        spotPoolMesh.rotation.set(0, Math.atan2(_beamFrom.x - _beamTo.x, _beamFrom.z - _beamTo.z), 0);
        spotPoolMesh.scale.set(minorR * poolPulse, 1, majorR * poolPulse);
        spotPoolMat.opacity = lerp(0.055, 0.24, nf);
      } else {
        heliSpotLight.visible = false;
        heliSpotLight.intensity = 0;
      }
    },
  };
}
