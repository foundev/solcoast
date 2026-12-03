import * as THREE from 'three';
import {
  clamp,
  distXZ,
  forwardFromYaw,
  lerpAngle,
  resolveCircleAABB,
  wrapAngle,
  yawFromDir,
  type AABB,
} from '../core/math';
import { forEachNearbyAABB } from '../core/spatialGrid';
import { createHumanRigController, type HumanRigController } from '../entities/humanRig';
import type { CarModelKind, ClonedPerson, NpcUniformKind } from '../world/assets';
import { getGroundHeight, isDeepWater } from '../world/cityData';
import { createContactShadowTexture } from '../world/textures';
import type { TrafficNode } from '../world/types';

export type WantedLevel = 0 | 1 | 2 | 3 | 4 | 5;
export type PursuitPhase = 'clear' | 'chase' | 'searching';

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
}

export interface PursuitCruiser {
  id: number;
  active: boolean;
  isAmbientPatrol: boolean;
  modelKind: 'suv' | 'gt';
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  speed: number;
  maxSpeed: number;
  stuckTimer: number;
  patrolWpIndex: number;
  officerDeployed: boolean;
  /** Whether THIS unit currently has line-of-sight visual lock on the player */
  hasVisual: boolean;
  /** Vision cone reach in meters */
  visionRange: number;
  /** Half-angle of forward vision cone in radians */
  visionHalfAngle: number;
  /** Active road-graph navigation waypoint node IDs */
  routeNodeIds: number[];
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
  homeX: number;
  homeZ: number;
  patrolEndX: number;
  patrolEndZ: number;
  patrolForward: boolean;
  staggerTimer: number;
  downedTimer: number;
  pendingHitReact: boolean;
  hitCount: number;
  avatarVariant: number;
  hasVisual: boolean;
  visionRange: number;
  visionHalfAngle: number;
  searchScanYaw: number;
  searchScanTimer: number;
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
    | 'spotted';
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

const CRUISER_MAX_SPEED_BY_STAR: Record<WantedLevel, { suv: number; gt: number }> = {
  0: { suv: 32, gt: 36 },
  1: { suv: 33, gt: 37 },
  2: { suv: 37, gt: 41 },
  3: { suv: 41, gt: 45 },
  4: { suv: 44, gt: 49 },
  5: { suv: 47, gt: 53 },
};

const OFFENSE_CONFIG: Record<
  LawOffenseKind,
  { minStar: WantedLevel; addStar: number; cooldownSec: number; charge: string; dispatch: string }
> = {
  'car-theft': {
    minStar: 1,
    addStar: 1,
    cooldownSec: 4.0,
    charge: 'Grand Auto Theft',
    dispatch: 'SCPD Dispatch: Stolen civilian vehicle reported — nearest patrol responding!',
  },
  assault: {
    minStar: 1,
    addStar: 1,
    cooldownSec: 4.5,
    charge: 'Public Assault & Battery',
    dispatch: 'SCPD Dispatch: Street assault in progress — metro units moving to intercept!',
  },
  'vehicular-assault': {
    minStar: 2,
    addStar: 1,
    cooldownSec: 4.0,
    charge: 'Felony Hit-and-Run',
    dispatch: 'SCPD Dispatch: Felony hit-and-run reported — interceptors authorized!',
  },
  'reckless-driving': {
    minStar: 1,
    addStar: 1,
    cooldownSec: 7.0,
    charge: 'Reckless Driving & Property Damage',
    dispatch: 'SCPD Dispatch: Reckless driver causing traffic collisions — unit en route!',
  },
  'ram-cruiser': {
    minStar: 2,
    addStar: 1,
    cooldownSec: 4.0,
    charge: 'Ramming a Metro Patrol Cruiser',
    dispatch: 'SCPD Dispatch: Suspect rammed a patrol cruiser — Code 3 pursuit authorized!',
  },
  'excessive-speeding': {
    minStar: 1,
    addStar: 0,
    cooldownSec: 12.0,
    charge: 'Felony Speeding (95+ MPH)',
    dispatch: 'SCPD Radar: Vehicle clocked over 95 MPH past a patrol unit — lights on!',
  },
  'assault-officer': {
    minStar: 3,
    addStar: 1,
    cooldownSec: 3.5,
    charge: 'Assaulting a Police Officer',
    dispatch: 'SCPD Priority 1: Officer assaulted! All nearby tactical units converge!',
  },
  'resisting-arrest': {
    minStar: 2,
    addStar: 1,
    cooldownSec: 6.0,
    charge: 'Evading & Resisting Arrest',
    dispatch: 'SCPD Dispatch: Suspect fled arrest — escalating to high-speed intercept!',
  },
  'heist-alarm': {
    minStar: 3,
    addStar: 0,
    cooldownSec: 4.0,
    charge: 'High-Priority Security Alarm',
    dispatch: 'SCPD Priority 1: Silent alarm triggered — metro interceptors swarming!',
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
  // On-foot suspects moving quietly behind cover have a smaller detection footprint than a speeding car.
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
  // Drop start node if we're already right on top of it and there's a next hop
  if (rev.length > 1 && distXZ(fromX, fromZ, start.x, start.z) < 12) {
    rev.shift();
  }
  return rev;
}

/** 3-whisker local building avoidance steering adjustment so units curve smoothly around corners. */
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

export class PursuitManager {
  public heatLevel: WantedLevel = 0;
  public phase: PursuitPhase = 'clear';
  public evadeProgressSec = 0;
  /** 0..1 live arrest progress when pinned by nearby police officers/cruisers */
  public arrestProgress = 0;
  public isBeingArrested = false;
  public isEvading = false;
  public nearestPoliceDist = Infinity;
  public nearestChasingCruiser: { x: number; z: number; dist: number } | null = null;
  public rapSheet: string[] = [];
  public lastChargeLabel: string | null = null;

  /** Last Known Position (LKP) where police last visually spotted the player */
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

  constructor() {
    for (let i = 0; i < MAX_PURSUIT_CRUISERS; i++) {
      this.cruisers.push({
        id: i,
        active: false,
        isAmbientPatrol: false,
        modelKind: i % 2 === 0 ? 'suv' : 'gt',
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vz: 0,
        yaw: 0,
        speed: 0,
        maxSpeed: i % 2 === 0 ? 33 : 37,
        stuckTimer: 0,
        patrolWpIndex: 0,
        officerDeployed: false,
        hasVisual: false,
        visionRange: 84,
        visionHalfAngle: 1.08,
        routeNodeIds: [],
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
      this.patrolCruisers.push({
        id: 100 + i,
        active: true,
        isAmbientPatrol: true,
        modelKind: i % 2 === 0 ? 'suv' : 'gt',
        x: start.x,
        y: getGroundHeight(start.x, start.z),
        z: start.z,
        vx: 0,
        vz: 0,
        yaw: yawFromDir(next.x - start.x, next.z - start.z),
        speed: 12,
        maxSpeed: 36,
        stuckTimer: 0,
        patrolWpIndex: 1,
        officerDeployed: false,
        hasVisual: false,
        visionRange: 76,
        visionHalfAngle: 1.05,
        routeNodeIds: [],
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
        homeX: post.x,
        homeZ: post.z,
        patrolEndX: post.endX,
        patrolEndZ: post.endZ,
        patrolForward: true,
        staggerTimer: 0,
        downedTimer: 0,
        pendingHitReact: false,
        hitCount: 0,
        avatarVariant: i,
        hasVisual: false,
        visionRange: 46,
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
        homeX: 0,
        homeZ: 0,
        patrolEndX: 0,
        patrolEndZ: 0,
        patrolForward: true,
        staggerTimer: 0,
        downedTimer: 0,
        pendingHitReact: false,
        hitCount: 0,
        avatarVariant: i + 10,
        hasVisual: false,
        visionRange: 48,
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

  public getFineForCurrentLevel(): number {
    return FINE_BY_STAR[this.heatLevel];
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
      for (const off of this.officers) {
        off.hasVisual = false;
        if (off.role === 'pursuit') {
          off.active = false;
          off.speed = 0;
        }
      }
      for (const pc of this.patrolCruisers) {
        pc.officerDeployed = false;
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

    // Level 1 -> 2, Level 2 -> 4, Level 3 -> 6, Level 4 -> 7, Level 5 -> 8
    const targetCount =
      clamped === 0 ? 0 : clamped <= 3 ? clamped * 2 : clamped === 4 ? 7 : 8;
    const speedCaps = CRUISER_MAX_SPEED_BY_STAR[clamped];

    for (let i = 0; i < this.cruisers.length; i++) {
      const c = this.cruisers[i];
      if (i < targetCount) {
        if (!c.active) {
          this.spawnCruiser(c, nodes ?? [], playerX, playerZ, i);
        }
        c.maxSpeed = c.modelKind === 'suv' ? speedCaps.suv : speedCaps.gt;
      } else {
        c.active = false;
        c.speed = 0;
        c.officerDeployed = false;
        c.hasVisual = false;
        c.routeNodeIds = [];
      }
    }

    for (const pc of this.patrolCruisers) {
      pc.maxSpeed = pc.modelKind === 'suv' ? speedCaps.suv : speedCaps.gt;
    }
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

    // Move any ambient patrol cruiser parked right on top of the hospital entrance onto its next waypoint
    for (let i = 0; i < this.patrolCruisers.length; i++) {
      const pc = this.patrolCruisers[i];
      if (distXZ(pc.x, pc.z, releaseX, releaseZ) < 42) {
        const route = AMBIENT_PATROL_ROUTES[i];
        const nextWp = route[(pc.patrolWpIndex + 1) % route.length];
        pc.x = nextWp.x;
        pc.z = nextWp.z;
        pc.y = getGroundHeight(pc.x, pc.z);
        pc.speed = 11;
        pc.patrolWpIndex = (pc.patrolWpIndex + 2) % route.length;
        const afterWp = route[pc.patrolWpIndex];
        pc.yaw = yawFromDir(afterWp.x - pc.x, afterWp.z - pc.z);
      }
    }

    // Calm beat officers back to their posts cleanly
    for (const off of this.officers) {
      if (off.role === 'beat') {
        off.speed = 0;
        off.vx = 0;
        off.vz = 0;
        off.staggerTimer = 0;
        off.downedTimer = 0;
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
   * Escalates Wanted Stars (1–5), logs the charge to the live Rap Sheet, and dispatches cruisers.
   */
  public reportOffense(
    kind: LawOffenseKind,
    nodes?: TrafficNode[],
    playerX = 0,
    playerZ = 0,
  ): OffenseReportResult | null {
    // During post-hospital / post-release grace, suppress minor passive traffic infractions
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
    this.phase = 'chase';
    this.lastKnownX = playerX;
    this.lastKnownZ = playerZ;
    this.hasLastKnown = true;
    this.visualMemorySec = Math.max(this.visualMemorySec, DISPATCH_INITIAL_LOCK_SEC);

    if (nextLevel > prevLevel) {
      this.setHeat(nextLevel, nodes, playerX, playerZ);
    }

    return {
      escalated: nextLevel > prevLevel,
      heatLevel: this.heatLevel,
      chargeLabel: cfg.charge,
      dispatchLine: cfg.dispatch,
    };
  }

  /** Helper for high-speed civilian traffic collisions: 2 hard wrecks within 14s triggers Reckless Driving! */
  public noteCivilianTrafficCrash(
    impactSpeed: number,
    nodes?: TrafficNode[],
    playerX = 0,
    playerZ = 0,
  ): OffenseReportResult | null {
    if (impactSpeed < 10.5 || this.postReleaseGraceSec > 0) return null;
    this.civilianCollisionsCount += 1;
    this.civilianCollisionDecay = 14.0;
    if (this.civilianCollisionsCount >= 2) {
      this.civilianCollisionsCount = 0;
      return this.reportOffense('reckless-driving', nodes, playerX, playerZ);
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
      best.vx = nx * 6.5;
      best.vz = nz * 6.5;
    } else {
      best.staggerTimer = 0.7;
      best.pendingHitReact = true;
      best.vx = nx * 3.2;
      best.vz = nz * 3.2;
    }

    // Punching back disrupts an active arrest countdown!
    this.arrestProgress = Math.max(0, this.arrestProgress - 0.55);

    return {
      officerId: best.id,
      knockout: isKo,
      x: best.x,
      z: best.z,
    };
  }

  /**
   * Resolves solid vehicle-vs-police-cruiser collisions so player cars physically bump/PIT
   * cruisers instead of ghosting through them! Returns impact magnitude (> 0 if hit).
   */
  public resolveVehicleCruiserCollision(
    vehicle: { x: number; z: number; vx: number; vz: number; speed: number },
  ): { hit: boolean; impactSpeed: number; cruiser: PursuitCruiser | null } {
    const minDist = 3.55;
    for (const pool of [this.cruisers, this.patrolCruisers]) {
      for (const c of pool) {
        if (!c.active) continue;
        const dx = vehicle.x - c.x;
        const dz = vehicle.z - c.z;
        const dSq = dx * dx + dz * dz;
        if (dSq >= minDist * minDist || dSq < 1e-6) continue;
        const d = Math.sqrt(dSq);
        const nx = dx / d;
        const nz = dz / d;
        const overlap = minDist - d;

        vehicle.x += nx * overlap * 0.55;
        vehicle.z += nz * overlap * 0.55;
        c.x -= nx * overlap * 0.45;
        c.z -= nz * overlap * 0.45;

        const rvx = vehicle.vx - c.vx;
        const rvz = vehicle.vz - c.vz;
        const closing = -(rvx * nx + rvz * nz);
        if (closing > 0.5) {
          vehicle.vx += nx * closing * 0.55;
          vehicle.vz += nz * closing * 0.55;
          vehicle.speed *= 0.82;
          c.speed *= 0.48;
          return { hit: true, impactSpeed: closing, cruiser: c };
        }
        return { hit: true, impactSpeed: 1.5, cruiser: c };
      }
    }
    return { hit: false, impactSpeed: 0, cruiser: null };
  }

  private spawnCruiser(
    c: PursuitCruiser,
    nodes: TrafficNode[],
    refX: number,
    refZ: number,
    slotIdx: number,
  ): void {
    let best: TrafficNode | null = null;
    let bestScore = Infinity;
    const desiredDist = 110 + slotIdx * 16;
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const d = distXZ(n.x, n.z, refX, refZ);
      if (d < 85 || d > 215) continue;
      // Spread spawn angles around perimeter by slotIdx so cruisers approach from different avenues
      const ang = Math.atan2(n.z - refZ, n.x - refX);
      const prefAng = (slotIdx / MAX_PURSUIT_CRUISERS) * Math.PI * 2;
      const angPenalty = Math.abs(wrapAngle(ang - prefAng)) * 18;
      const score = Math.abs(d - desiredDist) + angPenalty;
      if (score < bestScore) {
        bestScore = score;
        best = n;
      }
    }
    const sx = best ? best.x : refX - 105 - slotIdx * 10;
    const sz = best ? best.z : refZ - 105 + slotIdx * 10;
    c.active = true;
    c.x = sx;
    c.z = sz;
    c.y = getGroundHeight(sx, sz);
    c.yaw = yawFromDir(refX - sx, refZ - sz);
    c.speed = 16;
    c.vx = Math.sin(c.yaw) * c.speed;
    c.vz = -Math.cos(c.yaw) * c.speed;
    c.stuckTimer = 0;
    c.reverseTimer = 0;
    c.officerDeployed = false;
    c.hasVisual = false;
    c.routeNodeIds = [];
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
      // Pick a nearby road intersection within 20..105m of Last Known Position (NEVER the player's hidden spot!)
      const leadX = this.lastKnownX + clamp(this.lastKnownVx * 1.6, -45, 45);
      const leadZ = this.lastKnownZ + clamp(this.lastKnownVz * 1.6, -45, 45);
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
        // Deterministic-feeling spread across slots + gentle cycling over time
        const pick = candidates[(slotIdx * 7 + Math.floor(this.evadeProgressSec * 1.3)) % candidates.length];
        c.searchTargetX = pick.x;
        c.searchTargetZ = pick.z;
        c.routeNodeIds = computeRoadPath(nodes, c.x, c.z, pick.x, pick.z);
        c.repathTimer = 1.4;
        return;
      }
    }

    // Fallback when no road nodes are provided: sweep perimeter points around LKP
    const angle = (slotIdx * 1.15 + this.evadeProgressSec * 0.25) % (Math.PI * 2);
    const radius = 28 + (slotIdx % 3) * 20;
    c.searchTargetX = this.lastKnownX + Math.cos(angle) * radius;
    c.searchTargetZ = this.lastKnownZ + Math.sin(angle) * radius;
    c.routeNodeIds = [];
  }

  private deployOfficerFromCruiser(c: PursuitCruiser, targetX: number, targetZ: number): void {
    if (c.officerDeployed) return;
    const slot = this.officers.find((o) => o.role === 'pursuit' && !o.active);
    if (!slot) return;

    // Place officer safely beside the cruiser door
    const sideX = Math.cos(c.yaw) * 2.1;
    const sideZ = Math.sin(c.yaw) * 2.1;
    const ox = c.x + sideX;
    const oz = c.z + sideZ;
    if (isDeepWater(ox, oz)) return;

    c.officerDeployed = true;
    slot.active = true;
    slot.x = ox;
    slot.z = oz;
    slot.y = getGroundHeight(ox, oz);
    slot.yaw = yawFromDir(targetX - ox, targetZ - oz);
    slot.speed = 0;
    slot.staggerTimer = 0;
    slot.downedTimer = 0;
    slot.hitCount = 0;
    slot.pendingHitReact = false;
    slot.hasVisual = c.hasVisual;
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
    // 1. Handle reverse-out recovery when bumped into a wall corner (no teleporting!)
    if (c.reverseTimer > 0) {
      c.reverseTimer = Math.max(0, c.reverseTimer - dt);
      c.speed = clamp(c.speed - 24 * dt, -9.0, 0);
      c.yaw = wrapAngle(c.yaw + c.reverseSteerDir * 1.9 * dt);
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
      return false;
    }

    // 2. Choose immediate steering waypoint: direct if close & unobstructed, else follow road-graph path
    let steerX = goalX;
    let steerZ = goalZ;
    const distGoal = distXZ(c.x, c.z, goalX, goalZ);
    const useDirect =
      directLosOk && distGoal < 56 && hasLineOfSight(c.x, c.z, goalX, goalZ, colliders);

    if (!useDirect && nodes.length > 0) {
      c.repathTimer -= dt;
      const { byId } = getRoadGraphIndex(nodes);
      // Consume reached road waypoints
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
    const turnRate = distGoal < 24 ? 3.1 : 2.55;
    c.yaw = lerpAngle(c.yaw, avoidedYaw, Math.min(1, dt * turnRate));

    // Realistic cornering speed reduction so cruisers brake for sharp 90-degree intersections!
    const cornerFactor = clamp(1.0 - Math.abs(yawDiff) * 0.5, 0.36, 1.0);
    const desiredSpeed = desiredBaseSpeed * cornerFactor;
    c.speed += clamp(desiredSpeed - c.speed, -24 * dt, 16.5 * dt);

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
        // Real backing-up maneuver around building corners!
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
  ): { spottedSpeeder: boolean; nearestChasingDist: number; nearestChasingRef: { x: number; z: number; dist: number } | null; sawPlayer: boolean; nearestSpottingDist: number } {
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

      // 1. Speed radar check at 0 Stars (requires clear Line-of-Sight — never through skyscrapers!)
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

      // 2. Vision check when Wanted > 0
      if (this.heatLevel > 0 && !inInterior && !playerDowned) {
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

      // 3. Movement: only join chase if in CHASE phase and within radio range, or if THIS patrol unit actually sees player!
      const joinActiveChase =
        this.heatLevel > 0 &&
        !inInterior &&
        !playerDowned &&
        ((this.phase === 'chase' && dPlayer < 115) || c.hasVisual);

      if (joinActiveChase) {
        if (dPlayer < nearestChasingDist) {
          nearestChasingDist = dPlayer;
          nearestChasingRef = { x: c.x, z: c.z, dist: dPlayer };
        }
        const desiredSpeed = dPlayer > 22 ? Math.min(34, c.maxSpeed) : dPlayer > 9 ? 20 : 6;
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
      } else {
        // Calmly patrol city streets at realistic ~28 MPH (even during SEARCHING, unless player enters their sight cone!)
        const wp = route[c.patrolWpIndex % route.length];
        if (distXZ(c.x, c.z, wp.x, wp.z) < 8.5) {
          c.patrolWpIndex = (c.patrolWpIndex + 1) % route.length;
        }
        const nextWp = route[c.patrolWpIndex % route.length];
        const targetYaw = yawFromDir(nextWp.x - c.x, nextWp.z - c.z);
        c.yaw = lerpAngle(c.yaw, targetYaw, Math.min(1, dt * 3.0));
        const desiredSpeed = dPlayer < 10 && this.heatLevel === 0 ? 0 : 12.5;
        c.speed += clamp(desiredSpeed - c.speed, -18 * dt, 10 * dt);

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

  private stepOfficers(
    dt: number,
    playerX: number,
    playerZ: number,
    colliders: readonly AABB[],
    inInterior: boolean,
    opts?: PursuitUpdateOptions,
  ): { nearestOfficerDist: number; nearestLosOfficerDist: number; sawPlayer: boolean; nearestSpottingDist: number } {
    let nearestOfficerDist = Infinity;
    let nearestLosOfficerDist = Infinity;
    let sawPlayer = false;
    let nearestSpottingDist = Infinity;

    const playerInVehicle = opts?.inVehicle ?? true;
    const playerSpeedMps = opts?.playerSpeedMps ?? 0;
    const playerDowned = Boolean(opts?.playerDowned);

    for (const off of this.officers) {
      if (!off.active) continue;

      if (off.downedTimer > 0) {
        off.downedTimer = Math.max(0, off.downedTimer - dt);
        off.hasVisual = false;
        off.speed = 0;
        off.vx *= Math.max(0, 1 - dt * 6);
        off.vz *= Math.max(0, 1 - dt * 6);
        off.x += off.vx * dt;
        off.z += off.vz * dt;
        off.y = getGroundHeight(off.x, off.z);
        continue;
      }

      if (off.staggerTimer > 0) {
        off.staggerTimer = Math.max(0, off.staggerTimer - dt);
        off.speed = 0;
        off.vx *= Math.max(0, 1 - dt * 7);
        off.vz *= Math.max(0, 1 - dt * 7);
        off.x += off.vx * dt;
        off.z += off.vz * dt;
        off.y = getGroundHeight(off.x, off.z);
        continue;
      }

      const dPlayer = distXZ(off.x, off.z, playerX, playerZ);

      // Despawn deployed pursuit officers once far away from LKP/player or Wanted cleared
      if (
        off.role === 'pursuit' &&
        (this.heatLevel === 0 ||
          (dPlayer > 110 && (!this.hasLastKnown || distXZ(off.x, off.z, this.lastKnownX, this.lastKnownZ) > 95)))
      ) {
        off.active = false;
        off.hasVisual = false;
        off.speed = 0;
        continue;
      }

      // Line-of-Sight vision cone check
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

      if (this.heatLevel > 0 && !inInterior && !playerDowned) {
        if (off.hasVisual || (this.phase === 'chase' && dPlayer < 62)) {
          // Active foot pursuit (slower than player sprint 12.2 m/s so player CAN outrun & turn corners!)
          nearestOfficerDist = Math.min(nearestOfficerDist, dPlayer);
          targetX = off.hasVisual ? playerX : this.lastKnownX;
          targetZ = off.hasVisual ? playerZ : this.lastKnownZ;
          const dGoal = distXZ(off.x, off.z, targetX, targetZ);
          desiredSpeed = dGoal > 2.0 ? 6.6 + this.heatLevel * 0.25 : 0;
        } else if (
          this.phase === 'searching' &&
          this.hasLastKnown &&
          distXZ(off.x, off.z, this.lastKnownX, this.lastKnownZ) < 65
        ) {
          // Jog to Last Known Position and scan left/right — NEVER track hidden player through walls!
          nearestOfficerDist = Math.min(nearestOfficerDist, dPlayer);
          const dLkp = distXZ(off.x, off.z, this.lastKnownX, this.lastKnownZ);
          if (dLkp > 5.0) {
            targetX = this.lastKnownX;
            targetZ = this.lastKnownZ;
            desiredSpeed = 4.2;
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
          desiredSpeed = 1.65;
        }
      } else if (off.role === 'beat') {
        targetX = off.patrolForward ? off.patrolEndX : off.homeX;
        targetZ = off.patrolForward ? off.patrolEndZ : off.homeZ;
        if (distXZ(off.x, off.z, targetX, targetZ) < 1.2) {
          off.patrolForward = !off.patrolForward;
          targetX = off.patrolForward ? off.patrolEndX : off.homeX;
          targetZ = off.patrolForward ? off.patrolEndZ : off.homeZ;
        }
        desiredSpeed = 1.65;
      }

      const dx = targetX - off.x;
      const dz = targetZ - off.z;
      const dGoal = Math.hypot(dx, dz);
      if (dGoal > 0.25 && desiredSpeed > 0) {
        const rawYaw = yawFromDir(dx, dz);
        const steeredYaw = computeAvoidanceYaw(off.x, off.z, rawYaw, 3.2, colliders);
        off.yaw = lerpAngle(off.yaw, steeredYaw, clamp(dt * 8.5, 0, 1));
      }
      off.speed += clamp(desiredSpeed - off.speed, -16 * dt, 14 * dt);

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
        if (!isDeepWater(nx, nz)) {
          off.x = nx;
          off.z = nz;
        }
        off.vx = fwd.x * off.speed;
        off.vz = fwd.z * off.speed;
      } else {
        off.vx = 0;
        off.vz = 0;
      }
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
    // Tick offense cooldowns, crash decay & post-release grace even at 0 stars
    for (const [k, v] of this.offenseCooldowns.entries()) {
      const next = v - dt;
      if (next <= 0) this.offenseCooldowns.delete(k);
      else this.offenseCooldowns.set(k, next);
    }
    if (this.civilianCollisionDecay > 0) {
      this.civilianCollisionDecay -= dt;
      if (this.civilianCollisionDecay <= 0) this.civilianCollisionsCount = 0;
    }
    if (this.postReleaseGraceSec > 0) {
      this.postReleaseGraceSec = Math.max(0, this.postReleaseGraceSec - dt);
    }

    // If player is knocked out / dying, immediately clear pursuit so police don't arrest or swarm them!
    if (opts?.playerDowned) {
      if (this.heatLevel > 0) {
        this.onPlayerDowned();
      }
      this.stepAmbientPatrolCruisers(dt, playerX, playerZ, nodes, colliders, true, opts);
      this.stepOfficers(dt, playerX, playerZ, colliders, true, opts);
      this.wasInInterior = inInterior;
      return null;
    }

    // Detect stepping inside a building while wanted:
    // - If police SAW you enter (CHASE), they hold outside the door for a short stakeout before losing trail.
    // - If you slipped inside while SEARCHING (unseen), they have no idea you're inside and heat cools down fast!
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

    // Step ambient patrol cruisers & beat/deployed officers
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
      const rep = this.reportOffense('excessive-speeding', nodes, playerX, playerZ);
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

    const playerSpeedMps = opts?.playerSpeedMps ?? 0;
    const inVehicle = opts?.inVehicle ?? true;
    const playerVx = opts?.playerVx ?? 0;
    const playerVz = opts?.playerVz ?? 0;

    // ─── STEP ACTIVE PURSUIT CRUISERS (LOS + ROAD PATHING + SEARCH SWEEPS) ────
    for (let i = 0; i < this.cruisers.length; i++) {
      const c = this.cruisers[i];
      if (!c.active) continue;

      const distToPlayer = distXZ(c.x, c.z, playerX, playerZ);

      // 1. Real Line-of-Sight vision cone test!
      if (!inInterior) {
        c.hasVisual = canUnitSeeTarget(
          c.x,
          c.z,
          c.yaw,
          c.visionRange,
          c.visionHalfAngle,
          19,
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

      // 2. Reposition far-behind units ONLY during active CHASE (radio ahead for backup!),
      //    NEVER teleport onto a hiding player during SEARCHING!
      if (this.phase === 'chase' && !inInterior && distToPlayer > 280) {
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

      // 3. Determine navigation target based on PursuitPhase (NO PSYCHIC WALL-HACKS!)
      let navX: number;
      let navZ: number;
      let desiredBaseSpeed: number;
      let directLosOk = false;

      if (inInterior) {
        if (this.indoorStakeoutTimer > 0) {
          // Police saw you enter — pull up near the entrance and hold perimeter
          navX = this.lastKnownX;
          navZ = this.lastKnownZ;
          const dEnt = distXZ(c.x, c.z, navX, navZ);
          desiredBaseSpeed = dEnt > 18 ? c.maxSpeed * 0.62 : 0;
        } else {
          // Police don't know you're inside — patrol around LKP!
          if (distXZ(c.x, c.z, c.searchTargetX, c.searchTargetZ) < 14 || c.searchHoldTimer <= 0) {
            this.pickSearchWaypointNearLkp(c, nodes, i);
            c.searchHoldTimer = 6.0;
          }
          c.searchHoldTimer -= dt;
          navX = c.searchTargetX;
          navZ = c.searchTargetZ;
          desiredBaseSpeed = 16.5;
        }
      } else if (this.phase === 'chase' || c.hasVisual) {
        // Active visual chase: intercept toward live LKP (with modest velocity lead if cruiser sees player)
        const leadSec = c.hasVisual && inVehicle && distToPlayer > 18 && distToPlayer < 75 ? 0.55 : 0;
        navX = (c.hasVisual ? playerX : this.lastKnownX) + playerVx * leadSec;
        navZ = (c.hasVisual ? playerZ : this.lastKnownZ) + playerVz * leadSec;
        directLosOk = c.hasVisual;

        const stopForFootArrest =
          c.hasVisual && (!inVehicle || playerSpeedMps < 2.6) && distToPlayer < 13.5;
        if (stopForFootArrest && distToPlayer < 16) {
          this.deployOfficerFromCruiser(c, playerX, playerZ);
        }

        desiredBaseSpeed =
          stopForFootArrest && distToPlayer < 8.5
            ? 0
            : distToPlayer > 48
              ? c.maxSpeed
              : distToPlayer > 16
                ? c.maxSpeed * 0.84
                : c.maxSpeed * 0.56;
      } else {
        // SEARCHING phase: patrol intersections around Last Known Position (NEVER player's true spot!)
        c.searchHoldTimer -= dt;
        const dSearch = distXZ(c.x, c.z, c.searchTargetX, c.searchTargetZ);
        if (dSearch < 14 || c.searchHoldTimer <= 0) {
          this.pickSearchWaypointNearLkp(c, nodes, i);
          c.searchHoldTimer = 5.5 + (i % 3) * 1.5;
        }
        navX = c.searchTargetX;
        navZ = c.searchTargetZ;
        desiredBaseSpeed = 17.5 + this.heatLevel * 0.9;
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

      // Only fallback-reposition if truly wedged for > 5s (and NEVER onto a hidden player!)
      if (hitWall && c.stuckTimer > 5.0) {
        const refX = this.phase === 'chase' ? this.lastKnownX : this.lastKnownX;
        const refZ = this.phase === 'chase' ? this.lastKnownZ : this.lastKnownZ;
        this.spawnCruiser(c, nodes, refX, refZ, i);
        continue;
      }

      if (!inInterior && c.hasVisual && distToPlayer < 4.3 && this.contactCooldown <= 0) {
        this.contactCooldown = 3.2;
        contactEvent = true;
      }
    }

    // Soft cruiser-to-cruiser separation so police cars don't stack into one overlapping blob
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
          // Stakeout expired -> cruisers pull back to search around the block!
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
      // Visual contact!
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
        // Far cone edge (> 38m): require brief 0.35s confirmation so grazing a cone edge feels fair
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
      // No unit currently has Line-of-Sight!
      this.respotAccumSec = Math.max(0, this.respotAccumSec - dt * 2);
      if (this.phase === 'chase') {
        this.visualMemorySec = Math.max(0, this.visualMemorySec - dt);
        if (this.visualMemorySec <= 0) {
          this.phase = 'searching';
          // Initialize search sweep waypoints around Last Known Position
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
      // If suspect breaks away after arrest nearly locked in, escalate once for Resisting Arrest!
      if (this.arrestProgress > 0.45 && !this.resistedArrestThisChase && playerSpeedMps > 6.5) {
        this.resistedArrestThisChase = true;
        this.reportOffense('resisting-arrest', nodes, playerX, playerZ);
      }
      this.arrestProgress = Math.max(0, this.arrestProgress - dt * 1.1);
    }

    // ─── EVASION COOLDOWN (SURVIVE SEARCH PHASE UNSEEN -> FULL ESCAPE!) ───────
    this.isEvading = this.phase === 'searching';
    if (this.isEvading) {
      let rate = 1.0;
      if (inInterior && !this.indoorStakedOut) {
        rate = 1.5; // Hidden indoors unseen
      } else if (this.nearestPoliceDist > 120) {
        rate = 1.35; // Cleanly outran the entire perimeter
      } else if (!inVehicle && playerSpeedMps < 1.5) {
        rate = 1.15; // Lying low quietly out of sight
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
  attachGltfCars: (cloneCar: (kind: CarModelKind) => THREE.Group | null) => void;
  attachGltfOfficers: (
    clonePerson: (variantIndex?: number, uniform?: NpcUniformKind) => ClonedPerson | null,
  ) => void;
  sync: (manager: PursuitManager, elapsed: number, dt?: number) => void;
}

/**
 * Renders Sol Coast Metro Police (SCPD) black-and-white patrol cruisers (push-bumpers,
 * white side panels, gold trim, flashing red/blue LED lightbars) AND uniformed 3D
 * foot officers with navy caps, gold shields, and full skeletal animations!
 */
export function createPursuitRenderer(scene: THREE.Scene): PursuitRenderer {
  const root = new THREE.Group();

  // Authentic Sol Coast Metro Police black-and-white livery materials
  const blackBodyMat = new THREE.MeshStandardMaterial({
    color: 0x0d1320,
    metalness: 0.72,
    roughness: 0.22,
  });
  const whiteDoorMat = new THREE.MeshStandardMaterial({
    color: 0xf4f7fc,
    metalness: 0.18,
    roughness: 0.28,
  });
  const goldTrimMat = new THREE.MeshStandardMaterial({
    color: 0xffcf5c,
    metalness: 0.8,
    roughness: 0.25,
  });
  const bumperMat = new THREE.MeshStandardMaterial({
    color: 0x1e2430,
    metalness: 0.85,
    roughness: 0.32,
  });
  const redOffMat = new THREE.MeshBasicMaterial({ color: 0x551120 });
  const blueOffMat = new THREE.MeshBasicMaterial({ color: 0x0e3b52 });
  const capNavyMat = new THREE.MeshStandardMaterial({ color: 0x0e1d3a, roughness: 0.55 });
  const badgeGoldMat = new THREE.MeshStandardMaterial({
    color: 0xffcf5c,
    metalness: 0.9,
    roughness: 0.2,
    emissive: 0x443000,
    emissiveIntensity: 0.35,
  });

  const makeCruiserRig = () => {
    const g = new THREE.Group();
    g.visible = false;

    const fallback = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.35, 4.5), blackBodyMat);
    fallback.position.y = 0.75;
    g.add(fallback);

    const modelSlot = new THREE.Group();
    g.add(modelSlot);

    // White SCPD side door livery plates + gold beltline stripe + heavy steel front push-bumper
    for (const side of [-1, 1]) {
      const doorPlate = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.46, 1.65), whiteDoorMat);
      doorPlate.position.set(side * 0.98, 0.72, 0.05);
      g.add(doorPlate);

      const goldStripe = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 2.35), goldTrimMat);
      goldStripe.position.set(side * 0.99, 0.94, 0.0);
      g.add(goldStripe);
    }

    // Steel front push-bumper ram bar
    const pushBar = new THREE.Group();
    pushBar.position.set(0, 0.58, -2.26);
    const crossBar = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.09, 0.09), bumperMat);
    crossBar.position.y = 0.14;
    const lowBar = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.08, 0.09), bumperMat);
    lowBar.position.y = -0.06;
    const leftPost = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.44, 0.16), bumperMat);
    leftPost.position.x = -0.44;
    const rightPost = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.44, 0.16), bumperMat);
    rightPost.position.x = 0.44;
    pushBar.add(crossBar, lowBar, leftPost, rightPost);
    g.add(pushBar);

    // Flashing red/blue LED patrol roof lightbar
    const barGroup = new THREE.Group();
    barGroup.position.set(0, 1.68, 0.05);
    const barBase = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.09, 0.26), blackBodyMat);
    const redLamp = new THREE.Mesh(
      new THREE.BoxGeometry(0.54, 0.14, 0.22),
      redOffMat.clone(),
    );
    redLamp.position.x = -0.29;
    const blueLamp = new THREE.Mesh(
      new THREE.BoxGeometry(0.54, 0.14, 0.22),
      blueOffMat.clone(),
    );
    blueLamp.position.x = 0.29;
    barGroup.add(barBase, redLamp, blueLamp);
    g.add(barGroup);

    root.add(g);
    return { group: g, fallback, modelSlot, redLamp, blueLamp, barGroup };
  };

  const pursuitHandles = Array.from({ length: MAX_PURSUIT_CRUISERS }, makeCruiserRig);
  const patrolHandles = Array.from({ length: AMBIENT_PATROL_ROUTES.length }, makeCruiserRig);

  // Uniformed 3D Police Officers
  const shadowTex = createContactShadowTexture();
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.45,
  });
  const shadowGeo = new THREE.PlaneGeometry(0.95, 0.95);
  shadowGeo.rotateX(-Math.PI * 0.5);

  const officerCount = BEAT_OFFICER_POSTS.length + 4;
  const officerHandles = Array.from({ length: officerCount }, () => {
    const g = new THREE.Group();
    g.visible = false;

    const shadow = new THREE.Mesh(shadowGeo, shadowMat);
    shadow.position.y = 0.04;
    g.add(shadow);

    const bodyPivot = new THREE.Group();
    g.add(bodyPivot);

    root.add(g);
    return {
      group: g,
      bodyPivot,
      rig: null as HumanRigController | null,
    };
  });

  scene.add(root);

  const attachCarToHandle = (
    h: ReturnType<typeof makeCruiserRig>,
    kind: CarModelKind,
    cloneCar: (k: CarModelKind) => THREE.Group | null,
  ) => {
    const model = cloneCar(kind);
    if (!model) return;
    model.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
        if (/body|paint|exterior/i.test(obj.name) || /body|paint/i.test(obj.material.name)) {
          obj.material = blackBodyMat;
        }
      }
    });
    h.modelSlot.add(model);
    h.fallback.visible = false;
    h.barGroup.position.y = kind === 'suv' ? 1.88 : 1.44;
  };

  return {
    root,
    attachGltfCars(cloneCar) {
      pursuitHandles.forEach((h, i) => attachCarToHandle(h, i % 2 === 0 ? 'suv' : 'gt', cloneCar));
      patrolHandles.forEach((h, i) => attachCarToHandle(h, i % 2 === 0 ? 'suv' : 'gt', cloneCar));
    },

    attachGltfOfficers(clonePerson) {
      const capCrownGeo = new THREE.CylinderGeometry(0.112, 0.102, 0.085, 14);
      const capBrimGeo = new THREE.BoxGeometry(0.16, 0.015, 0.095);
      const badgeGeo = new THREE.CylinderGeometry(0.028, 0.028, 0.012, 8);
      badgeGeo.rotateX(Math.PI * 0.5);

      officerHandles.forEach((h, i) => {
        const cloned = clonePerson(i + 3, 'security');
        if (!cloned) return;
        cloned.scene.position.y = 0;

        // Add crisp SCPD navy patrol cap + gold shield badge onto the rigged skeleton!
        const headBone = cloned.scene.getObjectByName('Head');
        if (headBone) {
          const cap = new THREE.Group();
          cap.position.set(0, 0.145, -0.005);
          const crown = new THREE.Mesh(capCrownGeo, capNavyMat);
          const brim = new THREE.Mesh(capBrimGeo, blackBodyMat);
          brim.position.set(0, -0.032, 0.088);
          brim.rotation.x = 0.14;
          const capBadge = new THREE.Mesh(badgeGeo, badgeGoldMat);
          capBadge.scale.setScalar(0.65);
          capBadge.position.set(0, 0.0, 0.105);
          cap.add(crown, brim, capBadge);
          headBone.add(cap);
        }
        const chestBone = cloned.scene.getObjectByName('Spine2');
        if (chestBone) {
          const shield = new THREE.Mesh(badgeGeo, badgeGoldMat);
          shield.position.set(0.085, 0.11, 0.125);
          chestBone.add(shield);
        }

        h.bodyPivot.add(cloned.scene);
        const rig = createHumanRigController(cloned.scene, cloned.animations, cloned.preferredWalkClip);
        rig.update(0.016, 0, false, true, i * 0.6);
        h.rig = rig;
      });
    },

    sync(manager, elapsed, dt = 1 / 60) {
      const flashFast = Math.sin(elapsed * 18) > 0;
      const flashSearch = Math.sin(elapsed * 8) > 0;
      const isSearching = manager.phase === 'searching';

      // 1. Active Pursuit Interceptor Cruisers (fast strobe in CHASE, slower sweep flash in SEARCHING)
      for (let i = 0; i < pursuitHandles.length; i++) {
        const c = manager.cruisers[i];
        const h = pursuitHandles[i];
        h.group.visible = c.active;
        if (!c.active) continue;
        h.group.position.set(c.x, c.y, c.z);
        h.group.rotation.y = -c.yaw;
        const flash = isSearching ? flashSearch : flashFast;
        (h.redLamp.material as THREE.MeshBasicMaterial).color.setHex(
          flash ? (isSearching ? 0xffaa2b : 0xff1e44) : 0x3b0b16,
        );
        (h.blueLamp.material as THREE.MeshBasicMaterial).color.setHex(
          flash ? 0x0b2a42 : 0x1ee0ff,
        );
      }

      // 2. Ambient Beat Patrol Cruisers (strobe only during active chase or visual lock!)
      for (let i = 0; i < patrolHandles.length; i++) {
        const c = manager.patrolCruisers[i];
        const h = patrolHandles[i];
        h.group.visible = c.active;
        if (!c.active) continue;
        h.group.position.set(c.x, c.y, c.z);
        h.group.rotation.y = -c.yaw;
        if (manager.heatLevel > 0 && (manager.phase === 'chase' || c.hasVisual)) {
          (h.redLamp.material as THREE.MeshBasicMaterial).color.setHex(flashFast ? 0xff1e44 : 0x3b0b16);
          (h.blueLamp.material as THREE.MeshBasicMaterial).color.setHex(flashFast ? 0x0b2a42 : 0x1ee0ff);
        } else {
          (h.redLamp.material as THREE.MeshBasicMaterial).color.setHex(0x4c1120);
          (h.blueLamp.material as THREE.MeshBasicMaterial).color.setHex(0x164a66);
        }
      }

      // 3. Uniformed Police Officers on foot
      for (let i = 0; i < officerHandles.length && i < manager.officers.length; i++) {
        const off = manager.officers[i];
        const h = officerHandles[i];
        h.group.visible = off.active;
        if (!off.active) continue;

        h.group.position.set(off.x, off.y, off.z);
        h.group.rotation.y = -off.yaw;

        if (off.downedTimer > 0) {
          h.bodyPivot.position.y = 0.22;
          h.bodyPivot.rotation.x = -Math.PI * 0.48;
        } else {
          h.bodyPivot.position.y = 0;
          h.bodyPivot.rotation.x = 0;
        }

        if (h.rig) {
          if (off.pendingHitReact) {
            off.pendingHitReact = false;
            h.rig.playCombatAction('hitReact');
          }
          const isRunning = off.speed > 4.2;
          h.rig.update(
            dt,
            off.speed * 1.4,
            isRunning,
            true,
            elapsed + i,
            off.downedTimer > 0,
            { combatStance: manager.heatLevel > 0 && off.hasVisual && off.speed < 0.5 },
          );
        }
      }
    },
  };
}
