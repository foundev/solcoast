import * as THREE from 'three';
import {
  clamp,
  distXZ,
  forwardFromYaw,
  lerpAngle,
  resolveCircleAABB,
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
}

export interface PursuitUpdateOptions {
  playerSpeedMps?: number;
  inVehicle?: boolean;
  playerSpeedMph?: number;
}

export interface PursuitUpdateEvent {
  type: 'heat-dropped' | 'evaded' | 'contact' | 'busted' | 'speeding-spotted';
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

const MAX_PURSUIT_CRUISERS = 8;
const EVADE_SECONDS = 16;
const ARREST_SECONDS = 2.6;

const FINE_BY_STAR: Record<WantedLevel, number> = {
  0: 0,
  1: 250,
  2: 600,
  3: 1200,
  4: 2000,
  5: 3000,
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

export class PursuitManager {
  public heatLevel: WantedLevel = 0;
  public evadeProgressSec = 0;
  /** 0..1 live arrest progress when pinned by nearby police officers/cruisers */
  public arrestProgress = 0;
  public isBeingArrested = false;
  public isEvading = false;
  public nearestPoliceDist = Infinity;
  public nearestChasingCruiser: { x: number; z: number; dist: number } | null = null;
  public rapSheet: string[] = [];
  public lastChargeLabel: string | null = null;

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
        maxSpeed: i % 2 === 0 ? 44 : 52,
        stuckTimer: 0,
        patrolWpIndex: 0,
        officerDeployed: false,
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
        maxSpeed: 42,
        stuckTimer: 0,
        patrolWpIndex: 1,
        officerDeployed: false,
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
      });
    }
  }

  public getEvadeProgressNormalized(): number {
    return clamp(this.evadeProgressSec / EVADE_SECONDS, 0, 1);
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

    if (clamped === 0) {
      this.arrestProgress = 0;
      this.isBeingArrested = false;
      this.rapSheet = [];
      this.lastChargeLabel = null;
      this.resistedArrestThisChase = false;
      this.nearestChasingCruiser = null;
      for (const off of this.officers) {
        if (off.role === 'pursuit') {
          off.active = false;
          off.speed = 0;
        }
      }
      for (const pc of this.patrolCruisers) {
        pc.officerDeployed = false;
      }
    }

    // Level 1 -> 2, Level 2 -> 4, Level 3 -> 6, Level 4 -> 7, Level 5 -> 8
    const targetCount =
      clamped === 0 ? 0 : clamped <= 3 ? clamped * 2 : clamped === 4 ? 7 : 8;

    for (let i = 0; i < this.cruisers.length; i++) {
      const c = this.cruisers[i];
      if (i < targetCount) {
        if (!c.active) {
          this.spawnCruiser(c, nodes ?? [], playerX, playerZ, i);
        }
        // Higher stars boost interceptor aggression & top speed
        const starBoost = (clamped - 1) * 2.5;
        c.maxSpeed = (c.modelKind === 'suv' ? 44 : 52) + starBoost;
      } else {
        c.active = false;
        c.speed = 0;
        c.officerDeployed = false;
      }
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
    }
  }

  public clearHeat(): void {
    this.setHeat(0);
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
    if (impactSpeed < 10.5) return null;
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
      best.downedTimer = 5.5;
      best.staggerTimer = 0;
      best.hitCount = 0;
      best.vx = nx * 6.5;
      best.vz = nz * 6.5;
    } else {
      best.staggerTimer = 0.6;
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
          vehicle.speed *= 0.78;
          c.speed *= 0.55;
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
    playerX: number,
    playerZ: number,
    slotIdx: number,
  ): void {
    let best: TrafficNode | null = null;
    let bestScore = Infinity;
    for (const n of nodes) {
      const d = distXZ(n.x, n.z, playerX, playerZ);
      if (d < 75 || d > 195) continue;
      const score = Math.abs(d - (105 + slotIdx * 14));
      if (score < bestScore) {
        bestScore = score;
        best = n;
      }
    }
    const sx = best ? best.x : playerX - 95;
    const sz = best ? best.z : playerZ - 95;
    c.active = true;
    c.x = sx;
    c.z = sz;
    c.y = getGroundHeight(sx, sz);
    c.yaw = yawFromDir(playerX - sx, playerZ - sz);
    c.speed = 18;
    c.vx = Math.sin(c.yaw) * c.speed;
    c.vz = -Math.cos(c.yaw) * c.speed;
    c.stuckTimer = 0;
    c.officerDeployed = false;
  }

  private deployOfficerFromCruiser(c: PursuitCruiser, playerX: number, playerZ: number): void {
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
    slot.yaw = yawFromDir(playerX - ox, playerZ - oz);
    slot.speed = 0;
    slot.staggerTimer = 0;
    slot.downedTimer = 0;
    slot.hitCount = 0;
    slot.pendingHitReact = false;
  }

  private stepAmbientPatrolCruisers(
    dt: number,
    playerX: number,
    playerZ: number,
    colliders: AABB[],
    inInterior: boolean,
    opts?: PursuitUpdateOptions,
  ): boolean {
    let spottedSpeeder = false;

    for (let i = 0; i < this.patrolCruisers.length; i++) {
      const c = this.patrolCruisers[i];
      const route = AMBIENT_PATROL_ROUTES[i];
      const dPlayer = distXZ(c.x, c.z, playerX, playerZ);

      // If player blasts past a beat cruiser at 95+ MPH while Wanted=0, lights come on!
      if (
        !inInterior &&
        this.heatLevel === 0 &&
        opts?.inVehicle &&
        (opts.playerSpeedMph ?? 0) >= 95 &&
        dPlayer < 36
      ) {
        spottedSpeeder = true;
      }

      if (this.heatLevel > 0 && !inInterior && dPlayer < 130) {
        // Nearby ambient patrol cruiser joins the active pursuit!
        const targetYaw = yawFromDir(playerX - c.x, playerZ - c.z);
        c.yaw = lerpAngle(c.yaw, targetYaw, Math.min(1, dt * 2.6));
        const desiredSpeed = dPlayer > 22 ? 36 : dPlayer > 9 ? 22 : 8;
        c.speed += clamp(desiredSpeed - c.speed, -20 * dt, 16 * dt);
      } else {
        // Calmly patrol city streets at realistic 28 MPH
        const wp = route[c.patrolWpIndex % route.length];
        if (distXZ(c.x, c.z, wp.x, wp.z) < 8.5) {
          c.patrolWpIndex = (c.patrolWpIndex + 1) % route.length;
        }
        const nextWp = route[c.patrolWpIndex % route.length];
        const targetYaw = yawFromDir(nextWp.x - c.x, nextWp.z - c.z);
        c.yaw = lerpAngle(c.yaw, targetYaw, Math.min(1, dt * 3.0));
        const desiredSpeed = dPlayer < 11 ? 0 : 12.5;
        c.speed += clamp(desiredSpeed - c.speed, -18 * dt, 10 * dt);
      }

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

    return spottedSpeeder;
  }

  private stepOfficers(
    dt: number,
    playerX: number,
    playerZ: number,
    colliders: AABB[],
    inInterior: boolean,
  ): number {
    let nearestStandingOfficerDist = Infinity;

    for (const off of this.officers) {
      if (!off.active) continue;

      if (off.downedTimer > 0) {
        off.downedTimer = Math.max(0, off.downedTimer - dt);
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

      // Despawn deployed pursuit officers once far away or Wanted cleared
      if (off.role === 'pursuit' && (this.heatLevel === 0 || dPlayer > 110)) {
        off.active = false;
        off.speed = 0;
        continue;
      }

      let targetX: number;
      let targetZ: number;
      let desiredSpeed: number;

      if (this.heatLevel > 0 && !inInterior && dPlayer < 85) {
        // Sprint directly toward wanted suspect to make the arrest!
        nearestStandingOfficerDist = Math.min(nearestStandingOfficerDist, dPlayer);
        targetX = playerX;
        targetZ = playerZ;
        desiredSpeed = dPlayer > 2.2 ? 7.8 + this.heatLevel * 0.35 : 0;
      } else if (off.role === 'beat') {
        // Peaceful sidewalk beat patrol around landmark
        targetX = off.patrolForward ? off.patrolEndX : off.homeX;
        targetZ = off.patrolForward ? off.patrolEndZ : off.homeZ;
        if (distXZ(off.x, off.z, targetX, targetZ) < 1.2) {
          off.patrolForward = !off.patrolForward;
          targetX = off.patrolForward ? off.patrolEndX : off.homeX;
          targetZ = off.patrolForward ? off.patrolEndZ : off.homeZ;
        }
        desiredSpeed = 1.65;
      } else {
        desiredSpeed = 0;
        targetX = off.x;
        targetZ = off.z;
      }

      const dx = targetX - off.x;
      const dz = targetZ - off.z;
      const dGoal = Math.hypot(dx, dz);
      if (dGoal > 0.2) {
        off.yaw = lerpAngle(off.yaw, yawFromDir(dx, dz), clamp(dt * 8.5, 0, 1));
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

    return nearestStandingOfficerDist;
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
    // Tick offense cooldowns & crash decay even at 0 stars
    for (const [k, v] of this.offenseCooldowns.entries()) {
      const next = v - dt;
      if (next <= 0) this.offenseCooldowns.delete(k);
      else this.offenseCooldowns.set(k, next);
    }
    if (this.civilianCollisionDecay > 0) {
      this.civilianCollisionDecay -= dt;
      if (this.civilianCollisionDecay <= 0) this.civilianCollisionsCount = 0;
    }

    // Always step ambient patrol cruisers & beat officers so Sol Coast feels genuinely policed!
    const spottedSpeeder = this.stepAmbientPatrolCruisers(
      dt,
      playerX,
      playerZ,
      colliders,
      inInterior,
      opts,
    );
    const nearestOfficerDist = this.stepOfficers(dt, playerX, playerZ, colliders, inInterior);

    if (spottedSpeeder && this.heatLevel === 0) {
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

    let nearestCruiserDist = Infinity;
    let nearestCruiserRef: { x: number; z: number; dist: number } | null = null;
    let contactEvent = false;

    const playerSpeedMps = opts?.playerSpeedMps ?? 0;
    const inVehicle = opts?.inVehicle ?? true;

    for (let i = 0; i < this.cruisers.length; i++) {
      const c = this.cruisers[i];
      if (!c.active) continue;

      const dist = distXZ(c.x, c.z, playerX, playerZ);
      if (dist > 260) {
        this.spawnCruiser(c, nodes, playerX, playerZ, i);
        continue;
      }

      if (dist < nearestCruiserDist) {
        nearestCruiserDist = dist;
        nearestCruiserRef = { x: c.x, z: c.z, dist };
      }

      // Steer smoothly toward intercept point near player
      const targetYaw = yawFromDir(playerX - c.x, playerZ - c.z);
      const turnRate = dist < 24 ? 3.2 : 2.3;
      c.yaw = lerpAngle(c.yaw, targetYaw, Math.min(1, dt * turnRate));

      // When suspect is on foot or stopped nearby, brake cleanly & deploy a foot officer!
      const stopForFootArrest = !inInterior && (!inVehicle || playerSpeedMps < 3.0) && dist < 13.5;
      if (stopForFootArrest && dist < 17) {
        this.deployOfficerFromCruiser(c, playerX, playerZ);
      }

      const desiredSpeed =
        inInterior || (stopForFootArrest && dist < 8.5)
          ? 0
          : dist > 45
            ? c.maxSpeed
            : dist > 14
              ? c.maxSpeed * 0.8
              : c.maxSpeed * 0.55;
      c.speed += clamp(desiredSpeed - c.speed, -24 * dt, 18 * dt);

      const fwd = forwardFromYaw(c.yaw);
      const nextX = c.x + fwd.x * c.speed * dt;
      const nextZ = c.z + fwd.z * c.speed * dt;

      if (!isDeepWater(nextX, nextZ)) {
        c.x = nextX;
        c.z = nextZ;
      } else {
        c.yaw += Math.PI * 0.5;
        c.speed *= 0.4;
      }

      let hitWall = false;
      forEachNearbyAABB(colliders, c.x, c.z, 2.5, (box) => {
        const res = resolveCircleAABB(c.x, c.z, 1.9, box);
        if (res.hit) {
          c.x += res.dx;
          c.z += res.dz;
          hitWall = true;
        }
      });

      if (hitWall) {
        c.speed *= 0.55;
        c.stuckTimer += dt;
        if (c.stuckTimer > 2.2) {
          this.spawnCruiser(c, nodes, playerX, playerZ, i);
        }
      } else {
        c.stuckTimer = Math.max(0, c.stuckTimer - dt);
      }

      c.y = getGroundHeight(c.x, c.z);
      c.vx = fwd.x * c.speed;
      c.vz = fwd.z * c.speed;

      if (!inInterior && dist < 4.3 && this.contactCooldown <= 0) {
        this.contactCooldown = 3.0;
        contactEvent = true;
      }
    }

    // Include nearby ambient cruisers that joined the chase
    for (const pc of this.patrolCruisers) {
      const d = distXZ(pc.x, pc.z, playerX, playerZ);
      if (d < 130 && d < nearestCruiserDist) {
        nearestCruiserDist = d;
        nearestCruiserRef = { x: pc.x, z: pc.z, dist: d };
      }
    }

    this.nearestPoliceDist = Math.min(nearestCruiserDist, nearestOfficerDist);
    this.nearestChasingCruiser = nearestCruiserRef;

    // ─── ARREST ("DETAINED") LOGIC ────────────────────────────────────────────
    const pinnedOnFoot =
      !inInterior &&
      !inVehicle &&
      (nearestOfficerDist < 3.4 || (nearestCruiserDist < 4.8 && playerSpeedMps < 2.2));
    const pinnedInCar =
      !inInterior &&
      inVehicle &&
      playerSpeedMps < 2.8 &&
      (nearestCruiserDist < 7.4 || nearestOfficerDist < 4.2);

    this.isBeingArrested = Boolean(opts && (pinnedOnFoot || pinnedInCar));

    if (this.isBeingArrested) {
      this.arrestProgress = clamp(this.arrestProgress + dt / ARREST_SECONDS, 0, 1);
      if (this.arrestProgress >= 1) {
        const fineCash = this.getFineForCurrentLevel();
        const charges =
          this.rapSheet.length > 0 ? [...this.rapSheet] : ['Evading Sol Coast Metro Police'];
        this.clearHeat();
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
      this.arrestProgress = Math.max(0, this.arrestProgress - dt * 0.75);
    }

    // ─── EVASION COOLDOWN (break line-of-sight > 95m from all units) ──────────
    this.isEvading = this.nearestPoliceDist > 95 && !inInterior;
    if (this.isEvading) {
      this.evadeProgressSec += dt;
      if (this.evadeProgressSec >= EVADE_SECONDS) {
        this.evadeProgressSec = 0;
        const nextLevel = (this.heatLevel - 1) as WantedLevel;
        this.setHeat(nextLevel, nodes, playerX, playerZ);
        if (nextLevel === 0) {
          return {
            type: 'evaded',
            heatLevel: 0,
            message: 'PURSUIT EVADED! Sol Coast Metro Police called off the search.',
          };
        }
        return {
          type: 'heat-dropped',
          heatLevel: nextLevel,
          message: `Patrol losing visual — Wanted Level dropped to ${'★'.repeat(nextLevel)}!`,
        };
      }
    } else if (!inInterior) {
      this.evadeProgressSec = Math.max(0, this.evadeProgressSec - dt * 0.6);
    }

    if (contactEvent) {
      return {
        type: 'contact',
        heatLevel: this.heatLevel,
        message: 'SCPD Interceptor closing in! Outrun them or pull into a Respray Bay!',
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
      const flash = Math.sin(elapsed * 18) > 0;

      // 1. Active Pursuit Interceptor Cruisers (always strobing red/blue!)
      for (let i = 0; i < pursuitHandles.length; i++) {
        const c = manager.cruisers[i];
        const h = pursuitHandles[i];
        h.group.visible = c.active;
        if (!c.active) continue;
        h.group.position.set(c.x, c.y, c.z);
        h.group.rotation.y = -c.yaw;
        (h.redLamp.material as THREE.MeshBasicMaterial).color.setHex(flash ? 0xff1e44 : 0x3b0b16);
        (h.blueLamp.material as THREE.MeshBasicMaterial).color.setHex(flash ? 0x0b2a42 : 0x1ee0ff);
      }

      // 2. Ambient Beat Patrol Cruisers (lights calm while cruising, strobe red/blue during active Wanted!)
      const sirensHot = manager.heatLevel > 0;
      for (let i = 0; i < patrolHandles.length; i++) {
        const c = manager.patrolCruisers[i];
        const h = patrolHandles[i];
        h.group.visible = c.active;
        if (!c.active) continue;
        h.group.position.set(c.x, c.y, c.z);
        h.group.rotation.y = -c.yaw;
        if (sirensHot) {
          (h.redLamp.material as THREE.MeshBasicMaterial).color.setHex(flash ? 0xff1e44 : 0x3b0b16);
          (h.blueLamp.material as THREE.MeshBasicMaterial).color.setHex(flash ? 0x0b2a42 : 0x1ee0ff);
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
            { combatStance: manager.heatLevel > 0 && off.speed < 0.5 },
          );
        }
      }
    },
  };
}
