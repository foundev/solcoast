import * as THREE from 'three';
import {
  PED_MAX_HP,
  PLAYER_MAX_HP,
  applyHealthDamage,
  type HumanAttackKind,
} from '../core/health';
import {
  clamp,
  distXZ,
  forwardFromYaw,
  lerp,
  lerpAngle,
  resolveCircleAABB,
  resolveCircleOBB,
  rightFromYaw,
  yawFromDir,
  type AABB,
  type OBB2D,
} from '../core/math';
import {
  applyCarHitToHuman,
  computeTumblePivotY,
  resolveCircleOrientedCar,
  stepHumanRagdollPhysics,
  type HumanBodyPhysics,
  type HumanRagdollMode,
  type OrientedCarHull,
} from '../core/physics';
import { forEachNearbyAABB, forEachNearbyOBB, standsAt } from '../core/spatialGrid';
import { getGroundHeight, isDeepWater } from '../world/cityData';
import { CAR_PLANS } from '../art/carBody';
import { createHero } from '../art/people';
import { model } from '../art/surfaces';
import { groundShade } from '../art/vehicles';
import {
  AVATAR_POSE_BONES,
  aimBoneInAvatarSpace,
  applyCombatPoseOverlay,
  applyGroundedPose,
  createHumanRigController,
  getAvatarBoneCache,
  type CombatActionKind,
} from './humanRig';
import type { PedestrianState } from './pedestrians';
import type { TrafficCarState } from './traffic';
import { DRIVER_SEAT_OFFSETS, type VehicleState } from './vehicle';
import type { VehicleKind as CarModelKind } from '../art/vehicles';

export type MeleeMoveKind = 'none' | 'punchLeft' | 'punchRight' | 'kick';

export interface MeleeCombatEvent {
  type: 'whoosh' | 'hit' | 'knockout';
  move: Exclude<MeleeMoveKind, 'none'>;
  comboStep: 1 | 2 | 3;
  targetX?: number;
  targetZ?: number;
}

export interface PlayerState extends HumanBodyPhysics {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  speed: number;
  grounded: boolean;
  sprinting: boolean;
  walkPhase: number;
  vehicleId: string | null;
  walkedMeters: number;
  ragdollMode: HumanRagdollMode;
  ragdollTimer: number;
  fallPitch: number;
  fallRoll: number;
  angVelPitch: number;
  angVelRoll: number;
  angVelYaw: number;
  lastImpactSpeed: number;
  lastImpactKind: 'none' | 'bump' | 'body';
  // Melee combat state (driven by the combat clips)
  combatMove: MeleeMoveKind;
  combatElapsed: number;
  combatDuration: number;
  combatHitApplied: boolean;
  combatComboStep: 0 | 1 | 2 | 3;
  combatComboResetTimer: number;
  combatStanceTimer: number;
  pendingCombatAnim: CombatActionKind | null;
  // Hit points & target-combat state
  hp: number;
  maxHp: number;
  blocking: boolean;
  attackKind: HumanAttackKind;
  attackTimer: number;
  attackDuration: number;
  attackHitTriggered: boolean;
  comboStep: 0 | 1 | 2;
  comboResetTimer: number;
  hitFlinchTimer: number;
  hitFlashTimer: number;
  koTimer: number;
  invulnTimer: number;
}

export interface FootMoveInput {
  forward: number;
  right: number;
  sprint: boolean;
  jump: boolean;
  cameraYaw: number;
}

export interface CharacterPose {
  bodyOffsetY: number;
  torsoPitchX: number; // negative = lean forward (-Z)
  torsoTwistY: number;
  headCounterY: number;
  leftHipX: number; // positive = thigh swings forward (-Z)
  leftKneeX: number; // ALWAYS <= 0 (knee bends backward toward +Z)
  leftAnkleX: number;
  rightHipX: number;
  rightKneeX: number; // ALWAYS <= 0
  rightAnkleX: number;
  leftShoulderX: number; // positive = arm swings forward (-Z)
  leftElbowX: number; // ALWAYS >= 0 (elbow bends forward toward -Z)
  rightShoulderX: number;
  rightElbowX: number; // ALWAYS >= 0
}

export function createInitialPlayerState(startingVehicle: VehicleState | null): PlayerState {
  const basePhysics = {
    vx: 0,
    vy: 0,
    vz: 0,
    ragdollMode: 'normal' as HumanRagdollMode,
    ragdollTimer: 0,
    fallPitch: 0,
    fallRoll: 0,
    angVelPitch: 0,
    angVelRoll: 0,
    angVelYaw: 0,
    lastImpactSpeed: 0,
    lastImpactKind: 'none' as const,
    pendingRagdollImpact: null,
    rapierControlled: false,
    combatMove: 'none' as MeleeMoveKind,
    combatElapsed: 0,
    combatDuration: 0,
    combatHitApplied: false,
    combatComboStep: 0 as 0 | 1 | 2 | 3,
    combatComboResetTimer: 0,
    combatStanceTimer: 0,
    pendingCombatAnim: null as CombatActionKind | null,
    hp: PLAYER_MAX_HP,
    maxHp: PLAYER_MAX_HP,
    blocking: false,
    attackKind: 'none' as HumanAttackKind,
    attackTimer: 0,
    attackDuration: 0,
    attackHitTriggered: false,
    comboStep: 0 as 0 | 1 | 2,
    comboResetTimer: 0,
    hitFlinchTimer: 0,
    hitFlashTimer: 0,
    koTimer: 0,
    invulnTimer: 0,
  };
  if (startingVehicle) {
    return {
      ...basePhysics,
      x: startingVehicle.x,
      y: startingVehicle.y,
      z: startingVehicle.z,
      yaw: startingVehicle.yaw,
      speed: 0,
      grounded: true,
      sprinting: false,
      walkPhase: 0,
      vehicleId: startingVehicle.id,
      walkedMeters: 0,
    };
  }
  return {
    ...basePhysics,
    x: 155,
    y: getGroundHeight(155, 28),
    z: 28,
    yaw: 0,
    speed: 0,
    grounded: true,
    sprinting: false,
    walkPhase: 0,
    vehicleId: null,
    walkedMeters: 0,
  };
}

export interface SolidCruiserObstacle {
  id: number;
  active: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  speed: number;
  modelKind?: 'suv' | 'ev' | 'gt';
}

const _playerTcHull: OrientedCarHull = {
  x: 0,
  z: 0,
  yaw: 0,
  vx: 0,
  vz: 0,
  halfWidth: 1.06,
  halfLength: 2.28,
};

const _playerCruiserHull: OrientedCarHull = {
  x: 0,
  z: 0,
  yaw: 0,
  vx: 0,
  vz: 0,
  halfWidth: 1.08,
  halfLength: 2.42,
};

function fillCruiserHull(c: SolidCruiserObstacle, out: OrientedCarHull): OrientedCarHull {
  out.x = c.x;
  out.z = c.z;
  out.yaw = c.yaw;
  out.vx = c.vx;
  out.vz = c.vz;
  if (c.modelKind === 'suv') {
    out.halfWidth = 1.08;
    out.halfLength = 2.42;
  } else {
    out.halfWidth = 1.02;
    out.halfLength = 2.30;
  }
  return out;
}

/**
 * Resolves solid oriented-hull collisions between the on-foot player and all active police
 * cruisers (both pursuit units and ambient patrol cars). Called inside `stepPlayerOnFoot` AND
 * immediately after `pursuit.update()` so moving police cruisers never overlap or ghost through
 * a stationary or running player!
 */
export function resolvePlayerAgainstCruisers(
  p: PlayerState,
  policeCruisers: readonly SolidCruiserObstacle[],
  colliders: AABB[],
  propObbs: OBB2D[] = [],
): boolean {
  if (p.rapierControlled || policeCruisers.length === 0) return false;
  const radius = 0.34;
  let anyHit = false;
  for (let pass = 0; pass < 2; pass++) {
    let passHit = false;
    for (let ci = 0; ci < policeCruisers.length; ci++) {
      const c = policeCruisers[ci];
      if (!c.active) continue;
      const dxc = p.x - c.x;
      const dzc = p.z - c.z;
      if (dxc * dxc + dzc * dzc > 20) continue;
      fillCruiserHull(c, _playerCruiserHull);
      const hit = resolveCircleOrientedCar(p.x, p.z, radius, _playerCruiserHull);
      if (hit.hit) {
        anyHit = true;
        passHit = true;
        const impact = applyCarHitToHuman(p, _playerCruiserHull, hit, true);
        if (impact > 2.2) {
          c.speed *= 0.45;
        }
      }
    }
    if (!passHit) break;
    forEachNearbyAABB(colliders, p.x, p.z, radius + 0.5, (box) => {
      const res = resolveCircleAABB(p.x, p.z, radius, box);
      if (res.hit) {
        p.x += res.dx;
        p.z += res.dz;
      }
    }, p.y);
    forEachNearbyOBB(propObbs, p.x, p.z, radius + 0.5, (obb) => {
      const res = resolveCircleOBB(p.x, p.z, radius, obb);
      if (res.hit) {
        p.x += res.dx;
        p.z += res.dz;
      }
    });
  }
  return anyHit;
}

export function stepPlayerOnFoot(
  p: PlayerState,
  input: FootMoveInput,
  dt: number,
  colliders: AABB[],
  vehicles: VehicleState[],
  trafficCars: TrafficCarState[] = [],
  pedestrians: PedestrianState[] = [],
  propObbs: OBB2D[] = [],
  activeTrafficCount?: number,
  activePedCount?: number,
  policeCruisers: readonly SolidCruiserObstacle[] = [],
): void {
  const safeDt = clamp(dt, 0.001, 0.05);
  p.lastImpactSpeed = 0;
  p.lastImpactKind = 'none';

  // When Rapier3D articulated ragdoll or 3-stage physical get-up owns the player, skip foot locomotion!
  if (p.rapierControlled) {
    p.sprinting = false;
    return;
  }

  // Fallback kinematic ragdoll when Rapier3D isn't mounted (e.g. headless unit tests)
  const ragdollLocked = stepHumanRagdollPhysics(p, safeDt, colliders, true);
  if (ragdollLocked) {
    p.grounded = p.ragdollMode !== 'airborne';
    p.speed = Math.hypot(p.vx, p.vz);
    p.sprinting = false;
    return;
  }

  // Knocked-out player stays downed until recovery/respawn timer finishes
  if (p.koTimer > 0 || p.hp <= 0) {
    p.speed = 0;
    p.vx *= Math.exp(-8 * safeDt);
    p.vz *= Math.exp(-8 * safeDt);
    p.sprinting = false;
    p.blocking = false;
    p.fallPitch = -Math.PI * 0.48;
    p.y = getGroundHeight(p.x, p.z, p.y);
    p.grounded = true;
    return;
  }

  const camFwd = forwardFromYaw(input.cameraYaw);
  const camRight = rightFromYaw(input.cameraYaw);

  let moveX = camFwd.x * input.forward + camRight.x * input.right;
  let moveZ = camFwd.z * input.forward + camRight.z * input.right;
  const moveLen = Math.hypot(moveX, moveZ);

  const stumbleDamp = p.ragdollMode === 'stumble' ? 0.55 : 1.0;
  const isAttacking = p.attackTimer > 0 || p.combatMove !== 'none';
  const blockDamp = p.blocking ? 0.5 : 1.0;
  const attackDamp = isAttacking ? 0.52 : 1.0;
  const allowSprint = input.sprint && !p.blocking && !isAttacking;
  const maxSpeed = (allowSprint ? 12.2 : 6.4) * stumbleDamp * blockDamp * attackDamp;
  p.sprinting = allowSprint && moveLen > 0.1 && p.ragdollMode === 'normal';

  if (moveLen > 0.05) {
    moveX /= moveLen;
    moveZ /= moveLen;
    if (!isAttacking) {
      const targetYaw = yawFromDir(moveX, moveZ);
      p.yaw = lerpAngle(p.yaw, targetYaw, clamp(safeDt * 13, 0, 1));
    }
    p.speed = lerp(p.speed, maxSpeed, clamp(safeDt * 12, 0, 1));
  } else {
    p.speed = lerp(p.speed, 0, clamp(safeDt * 14, 0, 1));
    if (p.speed < 0.08) p.speed = 0;
  }

  const prevX = p.x;
  const prevZ = p.z;
  const desiredVx = moveX * p.speed + (p.ragdollMode === 'stumble' ? p.vx * 0.45 : 0);
  const desiredVz = moveZ * p.speed + (p.ragdollMode === 'stumble' ? p.vz * 0.45 : 0);
  if (p.ragdollMode === 'normal') {
    p.vx = desiredVx;
    p.vz = desiredVz;
  }
  let nextX = p.x + desiredVx * safeDt;
  let nextZ = p.z + desiredVz * safeDt;

  const radius = 0.34;
  forEachNearbyAABB(colliders, nextX, nextZ, radius + 0.5, (box) => {
    const res = resolveCircleAABB(nextX, nextZ, radius, box);
    if (res.hit) {
      nextX += res.dx;
      nextZ += res.dz;
    }
  }, p.y);
  forEachNearbyOBB(propObbs, nextX, nextZ, radius + 0.5, (obb) => {
    const res = resolveCircleOBB(nextX, nextZ, radius, obb);
    if (res.hit) {
      nextX += res.dx;
      nextZ += res.dz;
    }
  });

  // 2-pass solid oriented hull collisions against ALL player vehicles & ALL AI traffic cars
  // (guarantees you can NEVER walk through parked fleet cars, traffic cars, or wedged pairs!)
  p.x = nextX;
  p.z = nextZ;
  for (let pass = 0; pass < 2; pass++) {
    for (let vi = 0; vi < vehicles.length; vi++) {
      const v = vehicles[vi];
      if (Math.abs(p.y - v.y) > 2.2) continue;
      const dxv = p.x - v.x;
      const dzv = p.z - v.z;
      if (dxv * dxv + dzv * dzv > 16) continue;
      const hit = resolveCircleOrientedCar(p.x, p.z, radius, v);
      if (hit.hit) {
        applyCarHitToHuman(p, v, hit, true);
      }
    }

    const trafficLim =
      activeTrafficCount !== undefined
        ? Math.min(trafficCars.length, Math.max(0, activeTrafficCount))
        : trafficCars.length;
    for (let ti = 0; ti < trafficLim; ti++) {
      const tc = trafficCars[ti];
      const dxt = p.x - tc.x;
      const dzt = p.z - tc.z;
      if (dxt * dxt + dzt * dzt > 16) continue;
      _playerTcHull.x = tc.x;
      _playerTcHull.z = tc.z;
      _playerTcHull.yaw = tc.yaw;
      _playerTcHull.vx = tc.vx;
      _playerTcHull.vz = tc.vz;
      const hit = resolveCircleOrientedCar(p.x, p.z, radius, _playerTcHull);
      if (hit.hit) {
        const impact = applyCarHitToHuman(p, _playerTcHull, hit, true);
        if (impact > 2.2) {
          tc.speed *= 0.35;
        }
      }
    }

    for (let ci = 0; ci < policeCruisers.length; ci++) {
      const c = policeCruisers[ci];
      if (!c.active) continue;
      const dxc = p.x - c.x;
      const dzc = p.z - c.z;
      if (dxc * dxc + dzc * dzc > 20) continue;
      fillCruiserHull(c, _playerCruiserHull);
      const hit = resolveCircleOrientedCar(p.x, p.z, radius, _playerCruiserHull);
      if (hit.hit) {
        const impact = applyCarHitToHuman(p, _playerCruiserHull, hit, true);
        if (impact > 2.2) {
          c.speed *= 0.45;
        }
      }
    }

    forEachNearbyAABB(colliders, p.x, p.z, radius + 0.5, (box) => {
      const res = resolveCircleAABB(p.x, p.z, radius, box);
      if (res.hit) {
        p.x += res.dx;
        p.z += res.dz;
      }
    }, p.y);
    forEachNearbyOBB(propObbs, p.x, p.z, radius + 0.5, (obb) => {
      const res = resolveCircleOBB(p.x, p.z, radius, obb);
      if (res.hit) {
        p.x += res.dx;
        p.z += res.dz;
      }
    });
  }

  // Solid shoulder-to-shoulder & sprint-tackle collisions with ALL active sidewalk pedestrians!
  const pedMinDist = 0.86;
  const pedLim =
    activePedCount !== undefined
      ? Math.min(pedestrians.length, Math.max(0, activePedCount))
      : pedestrians.length;
  for (let pi = 0; pi < pedLim; pi++) {
    const ped = pedestrians[pi];
    if (ped.ragdollMode === 'airborne' && ped.y > p.y + 1.4) continue;
    const dx = p.x - ped.x;
    const dz = p.z - ped.z;
    const dSq = dx * dx + dz * dz;
    if (dSq < pedMinDist * pedMinDist && dSq > 1e-6) {
      const d = Math.sqrt(dSq);
      const nx = dx / d; // points from pedestrian -> player
      const nz = dz / d;
      const overlap = pedMinDist - d;

      // Separate both bodies cleanly so you can NEVER walk through someone
      p.x += nx * overlap * 0.52;
      p.z += nz * overlap * 0.52;
      ped.x -= nx * overlap * 0.48;
      ped.z -= nz * overlap * 0.48;

      // Closing speed of player into pedestrian
      const closing = -(desiredVx - ped.vx) * nx - (desiredVz - ped.vz) * nz;
      if (closing > 1.4 && ped.ragdollMode !== 'airborne' && ped.ragdollMode !== 'downed') {
        p.lastImpactSpeed = Math.max(p.lastImpactSpeed, closing);
        if (closing >= 8.2 && p.sprinting) {
          // Full-speed sprint shoulder-tackle triggers real Rapier3D 11-limb knockdown!
          ped.vx = -nx * clamp(closing * 0.85, 5.5, 11.5);
          ped.vz = -nz * clamp(closing * 0.85, 5.5, 11.5);
          ped.vy = 2.6;
          ped.pendingRagdollImpact = {
            vx: ped.vx,
            vy: ped.vy,
            vz: ped.vz,
            hitZone: 'body',
            sideOffset: Math.sin(ped.id * 3.1) >= 0 ? 0.45 : -0.45,
          };
          ped.ragdollMode = 'airborne';
          ped.ragdollTimer = 1.45;
          ped.angVelPitch = 4.6;
          ped.angVelRoll = (Math.sin(ped.id * 3.1) >= 0 ? 1 : -1) * 2.2;
          ped.angVelYaw = 2.5;
          ped.lastImpactSpeed = closing;
          ped.lastImpactKind = 'body';
          p.speed *= 0.48;
          p.lastImpactKind = 'body';
          if (typeof ped.hp === 'number') {
            const { justZeroed } = applyHealthDamage(ped, 18);
            if (justZeroed) {
              ped.knockedOut = true;
              ped.koTimer = 15;
              ped.behaviorMode = 'stroll';
            } else if (ped.hostile) {
              ped.behaviorMode = 'fight';
              ped.behaviorTimer = 12;
            }
          }
        } else {
          // Realistic shoulder bump / stumble recoil
          ped.vx = -nx * clamp(closing * 0.95, 2.2, 5.6);
          ped.vz = -nz * clamp(closing * 0.95, 2.2, 5.6);
          ped.ragdollMode = 'stumble';
          ped.ragdollTimer = 0.48;
          ped.fallPitch = -clamp(closing * 0.055, 0.14, 0.36);
          ped.fallRoll = (Math.sin(ped.id * 5.7) >= 0 ? 1 : -1) * 0.18;
          ped.lastImpactSpeed = closing;
          ped.lastImpactKind = 'bump';
          p.speed *= 0.72;
          p.lastImpactKind = 'bump';
          if (typeof ped.hp === 'number' && ped.hp <= 0) {
            ped.hp = PED_MAX_HP;
          }
        }
      }
    }
  }

  nextX = p.x;
  nextZ = p.z;
  if (isDeepWater(nextX, nextZ)) {
    if (!isDeepWater(nextX, prevZ)) {
      nextZ = prevZ;
    } else if (!isDeepWater(prevX, nextZ)) {
      nextX = prevX;
    } else {
      nextX = prevX;
      nextZ = prevZ;
    }
  }

  p.x = nextX;
  p.z = nextZ;

  const groundY = getGroundHeight(p.x, p.z, p.y);
  if (p.grounded && input.jump && p.ragdollMode === 'normal') {
    p.vy = 8.4;
    p.grounded = false;
  }
  if (p.ragdollMode === 'airborne') {
    p.grounded = false;
  } else if (p.grounded) {
    // Smoothly step up/down curbs, ramps, and boardwalk edges without sinking into geometry
    p.y = lerp(p.y, groundY, clamp(safeDt * 24, 0, 1));
    if (Math.abs(p.y - groundY) < 0.015) p.y = groundY;
    p.vy = 0;
  } else {
    p.vy -= 24.0 * safeDt;
    p.y += p.vy * safeDt;
    if (p.y <= groundY) {
      p.y = groundY;
      p.vy = 0;
      p.grounded = true;
    }
  }

  const moved = Math.hypot(p.x - prevX, p.z - prevZ);
  p.walkedMeters += moved;
  if (p.speed > 0.2 && p.grounded) {
    p.walkPhase += p.speed * safeDt * 1.35;
  }
}

const MELEE_SPEC: Record<
  Exclude<MeleeMoveKind, 'none'>,
  { duration: number; hitTime: number; range: number; impulse: number; knockout: boolean }
> = {
  punchLeft: { duration: 0.42, hitTime: 0.15, range: 2.15, impulse: 3.4, knockout: false },
  punchRight: { duration: 0.49, hitTime: 0.21, range: 2.3, impulse: 5.2, knockout: false },
  kick: { duration: 0.62, hitTime: 0.26, range: 2.55, impulse: 9.2, knockout: true },
};

/**
 * Initiates the next strike in the player's 3-hit melee combo (Left Jab -> Right Cross -> Power Kick).
 * Soft-faces nearby pedestrians within 3.0m so strikes feel crisp and tactile.
 */
export function triggerPlayerMeleeAttack(
  p: PlayerState,
  pedestrians: PedestrianState[],
): MeleeCombatEvent | null {
  if (p.vehicleId !== null || p.rapierControlled || p.ragdollMode !== 'normal' || !p.grounded) {
    return null;
  }
  // Allow snappy combo-chaining once 62% of the current strike has elapsed
  if (p.combatMove !== 'none' && p.combatElapsed < p.combatDuration * 0.62) {
    return null;
  }

  const nextStep = ((p.combatComboStep % 3) + 1) as 1 | 2 | 3;
  const move: Exclude<MeleeMoveKind, 'none'> =
    nextStep === 1 ? 'punchLeft' : nextStep === 2 ? 'punchRight' : 'kick';
  const spec = MELEE_SPEC[move];

  // Soft auto-aim toward the closest standing pedestrian within 3.1m
  let nearest: PedestrianState | null = null;
  let nearestDist = 3.1;
  for (const ped of pedestrians) {
    if (ped.ragdollMode === 'airborne' || ped.ragdollMode === 'downed') continue;
    const d = distXZ(p.x, p.z, ped.x, ped.z);
    if (d < nearestDist) {
      nearestDist = d;
      nearest = ped;
    }
  }
  if (nearest) {
    p.yaw = yawFromDir(nearest.x - p.x, nearest.z - p.z);
  }

  p.combatMove = move;
  p.combatElapsed = 0;
  p.combatDuration = spec.duration;
  p.combatHitApplied = false;
  p.combatComboStep = nextStep;
  p.combatComboResetTimer = 1.15;
  p.combatStanceTimer = 3.6;
  p.blocking = false;
  p.pendingCombatAnim = move;

  return { type: 'whoosh', move, comboStep: nextStep };
}

/**
 * Advances active melee attack timers, applies micro-lunge and hit-frame impact detection
 * against nearby pedestrians (stagger + HitReact on hits 1-2, Rapier3D ragdoll knockout on hit 3!).
 */
export function stepPlayerCombat(
  p: PlayerState,
  dt: number,
  blocking: boolean,
  pedestrians: PedestrianState[],
  colliders: AABB[] = [],
): MeleeCombatEvent | null {
  const safeDt = clamp(dt, 0.001, 0.05);

  if (p.vehicleId !== null || p.rapierControlled || p.ragdollMode !== 'normal') {
    p.combatMove = 'none';
    p.combatElapsed = 0;
    p.blocking = false;
    return null;
  }

  p.blocking = blocking && p.combatMove === 'none' && p.grounded;
  if (p.blocking) {
    p.combatStanceTimer = Math.max(p.combatStanceTimer, 1.5);
  }

  if (p.combatStanceTimer > 0) {
    p.combatStanceTimer = Math.max(0, p.combatStanceTimer - safeDt);
  }
  if (p.combatComboResetTimer > 0) {
    p.combatComboResetTimer -= safeDt;
    if (p.combatComboResetTimer <= 0 && p.combatMove === 'none') {
      p.combatComboStep = 0;
    }
  }

  if (p.combatMove === 'none') return null;

  const move = p.combatMove;
  const spec = MELEE_SPEC[move];
  p.combatElapsed += safeDt;

  // Athletic forward micro-lunge during strike acceleration (before hit frame)
  if (p.combatElapsed < spec.hitTime * 1.1) {
    const fwd = forwardFromYaw(p.yaw);
    const lungeSpeed = move === 'kick' ? 2.6 : 1.9;
    let nx = p.x + fwd.x * lungeSpeed * safeDt;
    let nz = p.z + fwd.z * lungeSpeed * safeDt;
    if (!isDeepWater(nx, nz)) {
      forEachNearbyAABB(colliders, nx, nz, 0.85, (box) => {
        const res = resolveCircleAABB(nx, nz, 0.34, box);
        if (res.hit) {
          nx += res.dx;
          nz += res.dz;
        }
      }, p.y);
      p.x = nx;
      p.z = nz;
    }
  }

  let hitEvent: MeleeCombatEvent | null = null;
  if (!p.combatHitApplied && p.combatElapsed >= spec.hitTime) {
    p.combatHitApplied = true;
    const fwd = forwardFromYaw(p.yaw);
    let bestTarget: PedestrianState | null = null;
    let bestDist = spec.range;
    for (const ped of pedestrians) {
      if (ped.ragdollMode === 'airborne' || ped.ragdollMode === 'downed') continue;
      const dx = ped.x - p.x;
      const dz = ped.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d > bestDist || d < 0.001) continue;
      const dot = (dx / d) * fwd.x + (dz / d) * fwd.z;
      if (dot > 0.25) {
        bestDist = d;
        bestTarget = ped;
      }
    }

    if (bestTarget) {
      const dx = bestTarget.x - p.x;
      const dz = bestTarget.z - p.z;
      const d = Math.hypot(dx, dz) || 1;
      const nx = dx / d;
      const nz = dz / d;
      bestTarget.yaw = yawFromDir(-nx, -nz);

      if (spec.knockout) {
        // 3rd-hit Power Kick launches into real 11-limb Rapier3D articulated ragdoll!
        bestTarget.vx = nx * spec.impulse;
        bestTarget.vz = nz * spec.impulse;
        bestTarget.vy = 2.9;
        bestTarget.pendingRagdollImpact = {
          vx: bestTarget.vx,
          vy: bestTarget.vy,
          vz: bestTarget.vz,
          hitZone: 'body',
          sideOffset: 0.12,
        };
        bestTarget.ragdollMode = 'airborne';
        bestTarget.ragdollTimer = 1.65;
        bestTarget.fallPitch = -0.7;
        bestTarget.angVelPitch = -4.2;
        bestTarget.lastImpactSpeed = spec.impulse;
        bestTarget.lastImpactKind = 'body';
        hitEvent = {
          type: 'knockout',
          move,
          comboStep: p.combatComboStep as 1 | 2 | 3,
          targetX: bestTarget.x,
          targetZ: bestTarget.z,
        };
      } else {
        // Hits 1 & 2 trigger the stagger animation + knockback!
        bestTarget.vx = nx * spec.impulse;
        bestTarget.vz = nz * spec.impulse;
        bestTarget.ragdollMode = 'stumble';
        bestTarget.ragdollTimer = 0.45;
        bestTarget.pendingHitReact = true;
        bestTarget.lastImpactSpeed = spec.impulse;
        bestTarget.lastImpactKind = 'bump';
        hitEvent = {
          type: 'hit',
          move,
          comboStep: p.combatComboStep as 1 | 2 | 3,
          targetX: bestTarget.x,
          targetZ: bestTarget.z,
        };
      }
    }
  }

  if (p.combatElapsed >= p.combatDuration) {
    p.combatMove = 'none';
    p.combatElapsed = 0;
    p.combatDuration = 0;
  }

  return hitEvent;
}

export function findNearestVehicle(
  x: number,
  z: number,
  vehicles: VehicleState[],
  maxRange = 5.2,
  y?: number,
): { vehicle: VehicleState; dist: number } | null {
  let best: VehicleState | null = null;
  let bestDist = maxRange;
  for (const v of vehicles) {
    // Not through the floor of a car park.
    if (y !== undefined && Math.abs(v.y - y) > 2.2) continue;
    const d = distXZ(x, z, v.x, v.z);
    if (d <= bestDist) {
      bestDist = d;
      best = v;
    }
  }
  return best ? { vehicle: best, dist: bestDist } : null;
}

export function computeSafeExitPosition(
  v: VehicleState,
  colliders: AABB[],
): { x: number; y: number; z: number } {
  const r = rightFromYaw(v.yaw);
  const f = forwardFromYaw(v.yaw);
  // Cyclists step off right beside the bike (down-foot side first).
  const isBike = v.style === 'bicycle';
  const sideDist = isBike ? 0.55 : 2.35;
  const endDist = isBike ? 0.9 : 3.1;
  const candidates = [
    { x: v.x - r.x * sideDist + f.x * 0.15, z: v.z - r.z * sideDist + f.z * 0.15 },
    { x: v.x + r.x * sideDist + f.x * 0.15, z: v.z + r.z * sideDist + f.z * 0.15 },
    { x: v.x - f.x * endDist, z: v.z - f.z * endDist },
    { x: v.x + f.x * endDist, z: v.z + f.z * endDist },
  ];

  for (const c of candidates) {
    if (isDeepWater(c.x, c.z)) continue;
    let blocked = false;
    for (const box of colliders) {
      if (standsAt(box, v.y) && resolveCircleAABB(c.x, c.z, 0.65, box).hit) {
        blocked = true;
        break;
      }
    }
    if (!blocked) {
      return { x: c.x, y: getGroundHeight(c.x, c.z, v.y), z: c.z };
    }
  }

  return { x: v.x, y: getGroundHeight(v.x, v.z, v.y) + 0.5, z: v.z };
}

/**
 * Computes anatomically accurate joint angles for Three.js right-handed space
 * where forward is -Z and limbs hang downward along -Y:
 *  - rotateX(+theta) on (0, -L, 0) swings the limb FORWARD (-Z).
 *  - rotateX(-theta) on (0, -L, 0) swings the limb BACKWARD (+Z).
 *  - Therefore: knees ALWAYS bend backward (<= 0), elbows ALWAYS bend forward (>= 0).
 */
function applyProceduralCombatPose(pose: CharacterPose, s: PlayerState): CharacterPose {
  if (s.blocking) {
    pose.leftShoulderX = 0.78;
    pose.leftElbowX = 1.42;
    pose.rightShoulderX = 0.78;
    pose.rightElbowX = 1.42;
    return pose;
  }
  if (s.attackKind !== 'none' && s.attackDuration > 0 && s.attackTimer > 0) {
    const u = clamp(1 - s.attackTimer / s.attackDuration, 0, 1);
    const pulse = u < 0.45 ? u / 0.45 : Math.max(0, 1 - (u - 0.45) / 0.55);
    if (s.attackKind === 'jab') {
      pose.leftShoulderX = lerp(0.65, 1.52, pulse);
      pose.leftElbowX = lerp(1.2, 0.08, pulse);
      pose.rightShoulderX = 0.72;
      pose.rightElbowX = 1.38;
      pose.torsoTwistY = -0.36 * pulse;
    } else if (s.attackKind === 'cross') {
      pose.rightShoulderX = lerp(0.65, 1.56, pulse);
      pose.rightElbowX = lerp(1.2, 0.08, pulse);
      pose.leftShoulderX = 0.72;
      pose.leftElbowX = 1.38;
      pose.torsoTwistY = 0.42 * pulse;
    } else if (s.attackKind === 'hook') {
      pose.leftShoulderX = lerp(0.45, 1.38, pulse);
      pose.leftElbowX = lerp(1.15, 0.78, pulse);
      pose.rightShoulderX = 0.68;
      pose.rightElbowX = 1.35;
      pose.torsoTwistY = -0.55 * pulse;
    } else if (s.attackKind === 'heavy') {
      pose.rightHipX = lerp(pose.rightHipX, 1.32, pulse);
      pose.rightKneeX = lerp(pose.rightKneeX, -0.08, pulse);
      pose.torsoPitchX = 0.16 * pulse;
      pose.leftShoulderX = 0.65;
      pose.leftElbowX = 1.28;
      pose.rightShoulderX = 0.45;
      pose.rightElbowX = 1.1;
    }
    pose.headCounterY = -pose.torsoTwistY * 0.65;
  } else if (s.hitFlinchTimer > 0) {
    const flinch = clamp(s.hitFlinchTimer / 0.22, 0, 1);
    pose.torsoPitchX += 0.24 * flinch;
  }
  return pose;
}

export function computeCharacterPose(s: PlayerState, elapsed = 0): CharacterPose {
  // Mid-air athletic jump pose
  if (!s.grounded) {
    return applyProceduralCombatPose(
      {
        bodyOffsetY: 0,
        torsoPitchX: -0.1,
        torsoTwistY: 0,
        headCounterY: 0,
        leftHipX: 0.42,
        leftKneeX: -0.68,
        leftAnkleX: -0.18,
        rightHipX: -0.18,
        rightKneeX: -0.45,
        rightAnkleX: -0.22,
        leftShoulderX: 0.35,
        leftElbowX: 0.72,
        rightShoulderX: -0.12,
        rightElbowX: 0.58,
      },
      s,
    );
  }

  const moveNorm = clamp(s.speed / 6.2, 0, 1);
  const runBlend = s.sprinting ? clamp((s.speed - 5.5) / 6.0, 0, 1) : 0;

  // Idle relaxed athletic stance with subtle breathing
  if (moveNorm < 0.03) {
    const breath = Math.sin(elapsed * 2.1);
    return applyProceduralCombatPose(
      {
        bodyOffsetY: breath * 0.008,
        torsoPitchX: -0.015,
        torsoTwistY: 0,
        headCounterY: 0,
        leftHipX: 0.02,
        leftKneeX: -0.04,
        leftAnkleX: 0.02,
        rightHipX: -0.02,
        rightKneeX: -0.04,
        rightAnkleX: 0.02,
        leftShoulderX: -0.03,
        leftElbowX: 0.14 + breath * 0.02,
        rightShoulderX: -0.03,
        rightElbowX: 0.14 + breath * 0.02,
      },
      s,
    );
  }

  const pL = s.walkPhase;
  const pR = s.walkPhase + Math.PI;

  const hipAmp = lerp(0.46, 0.86, runBlend) * moveNorm;
  const kneeSwingAmp = lerp(0.74, 1.32, runBlend) * moveNorm;
  const armAmp = lerp(0.36, 0.78, runBlend) * moveNorm;

  // Single-leg biomechanical gait curve:
  //   sin(p) > 0 => thigh forward; cos(p - 0.4) > 0 => swing-through / heel-lift knee flexion backward (< 0)
  const evalLeg = (p: number) => {
    const sinP = Math.sin(p);
    const hipX = sinP * hipAmp + runBlend * 0.12;
    // Knee bends backward (NEGATIVE) most during push-off -> mid-swing, straightens cleanly at heel strike (p ~ PI/2)
    const swingBend = Math.max(0, Math.cos(p - 0.35));
    const stanceSoft = 0.07 + runBlend * 0.12;
    const kneeX = -clamp((stanceSoft + swingBend * kneeSwingAmp), 0, 1.48);
    // Keep foot natural: slight plantarflexion on toe-off, level on forward strike
    const ankleX = clamp(-kneeX * 0.25 - sinP * 0.12 * moveNorm, -0.35, 0.28);
    return { hipX, kneeX, ankleX };
  };

  // Single-arm counter-swing curve (opposite to same-side leg):
  //   Elbows ALWAYS bend forward (POSITIVE), increasing on forward swing and while sprinting
  const evalArm = (legPhase: number) => {
    const swingFwd = -Math.sin(legPhase); // +1 when arm swings forward, -1 when trailing back
    const shoulderX = swingFwd * armAmp - runBlend * 0.08;
    const baseBend = lerp(0.18, 0.92, runBlend);
    const swingBend = Math.max(0, swingFwd) * lerp(0.32, 0.42, runBlend);
    const elbowX = clamp((baseBend + swingBend) * (0.35 + 0.65 * moveNorm), 0.1, 1.48);
    return { shoulderX, elbowX };
  };

  const legL = evalLeg(pL);
  const legR = evalLeg(pR);
  const armL = evalArm(pL);
  const armR = evalArm(pR);

  // Subtle counter-rotation of shoulders vs hips + vertical stride bounce
  const twist = -Math.sin(pL) * lerp(0.065, 0.13, runBlend) * moveNorm;
  const bounce = Math.abs(Math.sin(pL)) * lerp(0.028, 0.065, runBlend) * moveNorm;

  return applyProceduralCombatPose(
    {
      bodyOffsetY: bounce,
      torsoPitchX: -lerp(0.04, 0.18, runBlend) * moveNorm,
      torsoTwistY: twist,
      headCounterY: -twist * 0.75,
      leftHipX: legL.hipX,
      leftKneeX: legL.kneeX,
      leftAnkleX: legL.ankleX,
      rightHipX: legR.hipX,
      rightKneeX: legR.kneeX,
      rightAnkleX: legR.ankleX,
      leftShoulderX: armL.shoulderX,
      leftElbowX: armL.elbowX,
      rightShoulderX: armR.shoulderX,
      rightElbowX: armR.elbowX,
    },
    s,
  );
}

export interface PlayerMeshHandles {
  root: THREE.Group;
  getAvatarRoot: () => THREE.Object3D;
  syncFromState: (
    state: PlayerState,
    elapsed?: number,
    dt?: number,
    activeVehicle?: VehicleState | null,
    activeVehicleBodyGroup?: THREE.Group | null,
    hideInHoodCam?: boolean,
  ) => void;
  /** Show/hide the worn duffle bag (carrying stolen estate loot). */
  setDuffleVisible: (visible: boolean) => void;
}

const _seatPos = new THREE.Vector3();
const _seatQuat = new THREE.Quaternion();
const _seatReclineQ = new THREE.Quaternion();
const _seatHeadTurnQ = new THREE.Quaternion();
const _seatEul = new THREE.Euler(0, 0, 0, 'XYZ');
const _seatRefWorldQ = new THREE.Quaternion();

/** Average length of the thigh and the shin. */
const LEG_HALF = 0.451;
/** How far a driver's ankles sit below the hip joints: from the seat down to just above the car's floor. */
export function footDropIn(kind: CarModelKind): number {
  const plan = kind in CAR_PLANS ? CAR_PLANS[kind as keyof typeof CAR_PLANS] : null, seat = DRIVER_SEAT_OFFSETS[kind];
  return plan && seat ? seat.y - plan.sill - 0.15 : 0.12;
}

/**
 * Poses the player seated in the driver's bucket seat,
 * legs tucked into the footwell, torso reclined slightly, head turning into corners, and both
 * hands gripping the steering wheel at 10-and-2!
 */
export function applySeatedDrivingPose(
  avatarRoot: THREE.Object3D,
  restQuats: Map<string, THREE.Quaternion>,
  steerAngle: number,
  truckPose = false,
  footDrop = 0.12,
): void {
  const bones = getAvatarBoneCache(avatarRoot);

  // Start from clean rest pose so AnimationMixer tracks don't fight or drift
  for (let i = 0; i < bones.all.length; i++) {
    const entry = bones.all[i];
    const rq = restQuats.get(entry.name);
    if (rq) entry.bone.quaternion.copy(rq);
  }

  const { hips, head, lUpLeg, lLeg, lFoot, rUpLeg, rLeg, rFoot, lArm, lFore, lHand, rArm, rFore, rHand } = bones;

  if (hips) {
    // Anchor pelvis right at local (0, 0, 0) (aligned to DRIVER_SEAT_OFFSETS) with sporty recline
    hips.position.set(0, 0, 0);
    _seatEul.set(-0.12, 0, 0);
    _seatReclineQ.setFromEuler(_seatEul);
    hips.quaternion.multiply(_seatReclineQ);
  }

  if (head) {
    _seatEul.set(0.06, -steerAngle * 0.45, 0);
    _seatHeadTurnQ.setFromEuler(_seatEul);
    head.quaternion.multiply(_seatHeadTurnQ);
  }

  // Update ancestor chain (entity root + tumblePivot) AND descendants once before bone aiming
  avatarRoot.updateWorldMatrix(true, true);
  const refObj = avatarRoot.parent ?? avatarRoot;
  refObj.getWorldQuaternion(_seatRefWorldQ);

  // Legs: in a car the feet reach forward to the pedals just above its floor, with the knees
  // raised as far as that leaves them. The yard tractor's pedals sit low in the cab footwell.
  const reach = 0.76, span = Math.hypot(reach, footDrop), bend = Math.acos(clamp(span / (2 * LEG_HALF), 0, 1)), down = Math.atan2(footDrop, reach);
  const thighY = truckPose ? -0.18 : Math.sin(bend - down);
  const thighZ = truckPose ? -0.998 : -Math.cos(bend - down);
  const shinY = truckPose ? -0.82 : -Math.sin(bend + down);
  const shinZ = truckPose ? -0.55 : -Math.cos(bend + down);
  if (lUpLeg && lLeg && lFoot) {
    aimBoneInAvatarSpace(_seatRefWorldQ, lUpLeg, lLeg, _seatPos.set(-0.06, thighY, thighZ));
    aimBoneInAvatarSpace(_seatRefWorldQ, lLeg, lFoot, _seatPos.set(0, shinY, shinZ));
  }
  if (rUpLeg && rLeg && rFoot) {
    aimBoneInAvatarSpace(_seatRefWorldQ, rUpLeg, rLeg, _seatPos.set(0.06, thighY, thighZ));
    aimBoneInAvatarSpace(_seatRefWorldQ, rLeg, rFoot, _seatPos.set(0, shinY, shinZ));
  }

  // Dynamic steering wheel hand motion: elbows tucked inside cabin bolsters while hands grip wheel at 10-and-2.
  // The yard tractor's big wheel sits high and close (cab-over), hands up at chest height.
  const steerShift = clamp(steerAngle * 0.48, -0.22, 0.22);
  const elbowY = truckPose ? -0.55 : -0.46;
  const elbowZ = truckPose ? -0.62 : -0.88;
  const handY = truckPose ? 0.42 : 0.26;
  const handZ = truckPose ? -0.48 : -0.95;
  const handX = truckPose ? 0.05 : 0.14;
  const handShiftAmt = truckPose ? 0.6 : 1.0;
  if (lArm && lFore && lHand) {
    aimBoneInAvatarSpace(_seatRefWorldQ, lArm, lFore, _seatPos.set(-0.1, elbowY + steerShift * 0.35, elbowZ));
    aimBoneInAvatarSpace(_seatRefWorldQ, lFore, lHand, _seatPos.set(handX, handY + steerShift * handShiftAmt, handZ));
  }
  if (rArm && rFore && rHand) {
    aimBoneInAvatarSpace(_seatRefWorldQ, rArm, rFore, _seatPos.set(0.1, elbowY - steerShift * 0.35, elbowZ));
    aimBoneInAvatarSpace(_seatRefWorldQ, rFore, rHand, _seatPos.set(-handX, handY - steerShift * handShiftAmt, handZ));
  }
}

/** Per-bicycle rider fit, measured against the protagonist rig (thigh 0.458 m,
 * shin 0.444 m, upper arm 0.285 m, forearm 0.252 m, hip joints ±0.095 m).
 * All points are in bike bodyGroup space (ground origin, forward -Z). */
export interface BikeFit {
  seat: { x: number; y: number; z: number };
  crank: { y: number; z: number };
  grip: { x: number; y: number; z: number };
  headPoint: { y: number; z: number };
  headAxis: THREE.Vector3;
  torsoLean: number;
}

export const BIKE_FIT: Partial<Record<CarModelKind, BikeFit>> = {
  bike_cruiser: {
    seat: { x: 0, y: 1.01, z: 0.23 },
    crank: { y: 0.3, z: -0.06 },
    grip: { x: 0.27, y: 1.02, z: -0.2 },
    headPoint: { y: 0.94, z: -0.4 },
    headAxis: new THREE.Vector3(0, Math.cos(0.349), Math.sin(0.349)),
    torsoLean: 0.42,
  },
  bike_road: {
    seat: { x: 0, y: 1.01, z: 0.19 },
    crank: { y: 0.29, z: -0.07 },
    grip: { x: 0.19, y: 0.94, z: -0.4 },
    headPoint: { y: 0.9, z: -0.42 },
    headAxis: new THREE.Vector3(0, Math.cos(0.279), Math.sin(0.279)),
    torsoLean: 0.85,
  },
  bike_beach: {
    seat: { x: 0, y: 0.97, z: 0.27 },
    crank: { y: 0.3, z: -0.02 },
    grip: { x: 0.29, y: 1.08, z: -0.22 },
    headPoint: { y: 1.0, z: -0.36 },
    headAxis: new THREE.Vector3(0, Math.cos(0.419), Math.sin(0.419)),
    torsoLean: 0.36,
  },
};

const _bikeEuler = new THREE.Euler();
const _bikeQ = new THREE.Quaternion();
const _bikeTmpB = new THREE.Vector3();
const _bikeTmpC = new THREE.Vector3();
const _bikeTmpD = new THREE.Vector3();
const _bikeKnee = new THREE.Vector3();
const _bikeIkA = new THREE.Vector3();
const _bikeIkB = new THREE.Vector3();
const _bikeSeatW = new THREE.Vector3();

/** Two-bone IK: places the mid joint so both segments reach the end target
 * exactly. `pole` is the bend direction (knees forward/out, elbows down/back). */
function solveKnee(
  hip: THREE.Vector3,
  ankle: THREE.Vector3,
  l1: number,
  l2: number,
  pole: { x: number; y: number; z: number },
  out: THREE.Vector3,
): void {
  _bikeIkA.subVectors(ankle, hip);
  let d = _bikeIkA.length();
  const maxD = (l1 + l2) * 0.995;
  if (d > maxD) d = maxD;
  if (d < 0.15) d = 0.15;
  _bikeIkA.normalize();
  const cosA = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  _bikeIkB.set(pole.x, pole.y, pole.z).normalize();
  const along = _bikeIkB.dot(_bikeIkA);
  _bikeIkB.addScaledVector(_bikeIkA, -along).normalize();
  out.copy(hip).addScaledVector(_bikeIkA, l1 * cosA).addScaledVector(_bikeIkB, l1 * sinA);
}

/**
 * Cycling pose with feet solved onto the pedal circle via two-bone IK, hands
 * solved onto the (steering) grips, torso pitched per bike style with pedal
 * sway, head counter-pitched into the turn, and a standstill foot-down blend.
 * `aimWeight` blends mount/dismount transitions; `hipsPosOverride` lets the
 * dismount animation slide the pelvis back to the standing anchor.
 */
export function applyCyclingPose(
  avatarRoot: THREE.Object3D,
  restQuats: Map<string, THREE.Quaternion>,
  fit: BikeFit,
  v: Pick<VehicleState, 'crankAngle' | 'crankOmega' | 'steerAngle' | 'pedaling' | 'bikeStandBlend' | 'bikeStandSide' | 'rollTilt'>,
  aimWeight = 1,
  hipsPosOverride?: THREE.Vector3,
  bothFeetDown = 0,
): void {
  const bones = getAvatarBoneCache(avatarRoot);
  for (let i = 0; i < bones.all.length; i++) {
    const entry = bones.all[i];
    const rq = restQuats.get(entry.name);
    if (rq) entry.bone.quaternion.copy(rq);
  }
  const { hips, spine1, spine2, head, lUpLeg, lLeg, lFoot, rUpLeg, rLeg, rFoot, lArm, lFore, lHand, rArm, rFore, rHand } = bones;
  if (!hips) return;

  const pedalAmt = v.pedaling ? clamp(v.crankOmega / 3, 0, 1) : 0;
  const standT = v.bikeStandBlend;
  // Forward pedalling: crankAngle INCREASES with crankOmega, but the crank
  // circle is traversed in the wheels' sense (rotation.x = -crankAngle), so
  // leg phase runs backwards through the sin/cos pedal circle below. Using
  // +crankAngle here pedalled the rider backwards while moving forwards.
  const crankPhase = -v.crankAngle;
  const swayX = Math.sin(crankPhase) * 0.016 * pedalAmt;
  const swayY = Math.sin(crankPhase * 2) * 0.007 * pedalAmt;

  if (hipsPosOverride) {
    hips.position.copy(hipsPosOverride);
  } else {
    hips.position.set(v.bikeStandSide * 0.085 * standT + swayX, -0.06 * standT + swayY, 0.015);
  }
  const rollCounter = -v.rollTilt * 0.3;
  // Torso pitches FORWARD over the bars: in this rig's bind frame +X rotation
  // leans the chest forward (-Z world), -X reclines it (the car-seat sign).
  _bikeEuler.set(fit.torsoLean * 0.45, Math.sin(crankPhase) * 0.05 * pedalAmt, rollCounter);
  _bikeQ.setFromEuler(_bikeEuler);
  hips.quaternion.multiply(_bikeQ);
  if (spine1) {
    _bikeEuler.set(fit.torsoLean * 0.3, 0, rollCounter * 0.4);
    _bikeQ.setFromEuler(_bikeEuler);
    spine1.quaternion.multiply(_bikeQ);
  }
  if (spine2) {
    _bikeEuler.set(fit.torsoLean * 0.25, 0, rollCounter * 0.3);
    _bikeQ.setFromEuler(_bikeEuler);
    spine2.quaternion.multiply(_bikeQ);
  }
  if (head) {
    _bikeEuler.set(-fit.torsoLean * 0.52 + 0.05, -v.steerAngle * 0.4, -v.rollTilt * 0.22);
    _bikeQ.setFromEuler(_bikeEuler);
    head.quaternion.multiply(_bikeQ);
  }

  avatarRoot.updateWorldMatrix(true, true);
  const refObj = avatarRoot.parent ?? avatarRoot;
  refObj.getWorldQuaternion(_seatRefWorldQ);

  // ── Legs: ankles ride the pedal circle, knees solved by two-bone IK ──
  const crankRelY = fit.crank.y - fit.seat.y;
  const crankRelZ = fit.crank.z - fit.seat.z;
  const groundRelY = -fit.seat.y;
  const downSide = v.bikeStandSide >= 0 ? 1 : -1;
  const legs: Array<{
    upLeg: typeof lUpLeg; leg: typeof lLeg; foot: typeof lFoot; side: number; phase: number;
  }> = [
    { upLeg: rUpLeg, leg: rLeg, foot: rFoot, side: 1, phase: crankPhase },
    { upLeg: lUpLeg, leg: lLeg, foot: lFoot, side: -1, phase: crankPhase + Math.PI },
  ];
  for (const L of legs) {
    if (!L.upLeg || !L.leg || !L.foot) continue;
    // Ankle target on its pedal (ankle sits just above/behind the spindle).
    const ax = L.side * 0.155;
    const ay = crankRelY + Math.sin(L.phase) * 0.17 + 0.045;
    const az = crankRelZ - Math.cos(L.phase) * 0.17 + 0.05;
    _bikeTmpC.set(ax, ay, az);
    // Standstill / dismount: foot plants on the ground beside the bike.
    const plantAmt = L.side === downSide ? Math.max(standT, bothFeetDown) : bothFeetDown;
    if (plantAmt > 0.001) {
      _bikeTmpD.set(L.side * 0.34, groundRelY + 0.075, -0.04);
      _bikeTmpC.lerp(_bikeTmpD, plantAmt);
    }
    _bikeTmpB.copy(hips.position);
    _bikeTmpB.x += L.side * 0.095;
    if (hipsPosOverride) _bikeTmpB.y += 0.02;
    solveKnee(_bikeTmpB, _bikeTmpC, 0.458, 0.444, { x: L.side * 0.35, y: 0.25, z: -1 }, _bikeKnee);
    _seatPos.subVectors(_bikeKnee, _bikeTmpB).normalize();
    aimBoneInAvatarSpace(_seatRefWorldQ, L.upLeg, L.leg, _seatPos, aimWeight);
    _seatPos.subVectors(_bikeTmpC, _bikeKnee).normalize();
    // Ankle pitch: keep the foot reasonably flat on the pedal through the stroke.
    const footPitch = clamp(Math.atan2(_seatPos.z, -_seatPos.y) * 0.62, -0.7, 0.7);
    aimBoneInAvatarSpace(_seatRefWorldQ, L.leg, L.foot, _seatPos, aimWeight);
    _bikeEuler.set(footPitch, 0, 0);
    _bikeQ.setFromEuler(_bikeEuler);
    L.foot.quaternion.multiply(_bikeQ);
  }

  // ── Arms: hands solved onto the steered grips, elbows out/down ──
  const headRelY = fit.headPoint.y - fit.seat.y;
  const headRelZ = fit.headPoint.z - fit.seat.z;
  const arms: Array<{
    arm: typeof lArm; fore: typeof lFore; hand: typeof lHand; side: number;
  }> = [
    { arm: rArm, fore: rFore, hand: rHand, side: 1 },
    { arm: lArm, fore: lFore, hand: lHand, side: -1 },
  ];
  refObj.getWorldPosition(_bikeSeatW);
  for (const A of arms) {
    if (!A.arm || !A.fore || !A.hand) continue;
    // Grip position rotated about the head-tube axis by the steering angle.
    _bikeTmpC.set(A.side * fit.grip.x, fit.grip.y - fit.seat.y, fit.grip.z - fit.seat.z);
    _bikeTmpD.set(0, headRelY, headRelZ);
    _bikeTmpC.sub(_bikeTmpD).applyAxisAngle(fit.headAxis, -v.steerAngle).add(_bikeTmpD);
    // Shoulder anchor from the REAL shoulder bone (already pitched with the
    // torso above), expressed relative to the seat in the same frame as the
    // grip target. A rest-offset guess here misplaced the elbow badly enough
    // that hands floated ~15cm above the grips.
    A.arm.getWorldPosition(_bikeTmpB);
    _bikeTmpB.sub(_bikeSeatW).add(hips.position);
    solveKnee(_bikeTmpB, _bikeTmpC, 0.285, 0.252, { x: A.side * 0.5, y: -1, z: 0.35 }, _bikeKnee);
    _seatPos.subVectors(_bikeKnee, _bikeTmpB).normalize();
    aimBoneInAvatarSpace(_seatRefWorldQ, A.arm, A.fore, _seatPos, aimWeight);
    _seatPos.subVectors(_bikeTmpC, _bikeKnee).normalize();
    aimBoneInAvatarSpace(_seatRefWorldQ, A.fore, A.hand, _seatPos, aimWeight);
    // Wrap the hand around the grip: point the fingers along the grip tube
    // (inboard + forward toward the stem), rotating with the steering.
    const handChild = A.hand.children[0];
    if (handChild) {
      _bikeTmpD.set(-A.side * 1, 0.08, -0.55)
        .normalize()
        .applyAxisAngle(fit.headAxis, -v.steerAngle);
      aimBoneInAvatarSpace(_seatRefWorldQ, A.hand, handChild, _bikeTmpD, aimWeight);
    }
    // Curl the fingers around the grip tube (rig has full finger chains).
    applyBikeFingerCurl(avatarRoot, A.side > 0 ? 'Right' : 'Left', aimWeight);
  }
}

interface BikeFingerChain {
  bones: THREE.Object3D[];
  rest: THREE.Quaternion[];
  curl: number[];
}

const _bikeFingerQ = new THREE.Quaternion();
const _bikeFingerAxis = new THREE.Vector3(1, 0, 0);

function getBikeFingerChains(avatarRoot: THREE.Object3D): Map<string, BikeFingerChain> {
  const ud = avatarRoot.userData as { __bikeFingers?: Map<string, BikeFingerChain> };
  if (ud.__bikeFingers) return ud.__bikeFingers;
  const chains = new Map<string, BikeFingerChain>();
  for (const sidePrefix of ['Left', 'Right'] as const) {
    for (const finger of ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'] as const) {
      const bones: THREE.Object3D[] = [];
      const rest: THREE.Quaternion[] = [];
      for (let i = 1; i <= 4; i++) {
        const bone = avatarRoot.getObjectByName(`${sidePrefix}Hand${finger}${i}`);
        if (!bone) break;
        bones.push(bone);
        rest.push(bone.quaternion.clone());
      }
      if (bones.length > 0) {
        chains.set(`${sidePrefix}:${finger}`, {
          bones,
          rest,
          curl: finger === 'Thumb' ? [0.38, 0.34, 0.26, 0.18] : [0.66, 0.58, 0.44, 0.3],
        });
      }
    }
  }
  ud.__bikeFingers = chains;
  return chains;
}

function applyBikeFingerCurl(avatarRoot: THREE.Object3D, sidePrefix: string, weight: number): void {
  const chains = getBikeFingerChains(avatarRoot);
  for (const finger of ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky']) {
    const chain = chains.get(`${sidePrefix}:${finger}`);
    if (!chain) continue;
    for (let i = 0; i < chain.bones.length; i++) {
      const bone = chain.bones[i];
      bone.quaternion.copy(chain.rest[i]);
      const amt = chain.curl[i] * weight;
      if (amt > 0.001) {
        _bikeFingerQ.setFromAxisAngle(_bikeFingerAxis, amt);
        bone.quaternion.multiply(_bikeFingerQ);
      }
    }
  }
}

/** Restore flat rest fingers (curl must not leak into walk/combat poses after dismount). */
export function resetBikeFingerPose(avatarRoot: THREE.Object3D): void {
  const chains = getBikeFingerChains(avatarRoot);
  for (const chain of chains.values()) {
    for (let i = 0; i < chain.bones.length; i++) {
      chain.bones[i].quaternion.copy(chain.rest[i]);
    }
  }
}

/** Draws the player character: on foot, seated in a car or riding a bicycle. */
export function createPlayerMesh(scene: THREE.Scene): PlayerMeshHandles {
  const root = new THREE.Group();
  // Turned about the hips, so falls and downed poses lie flush on the ground.
  const tumblePivot = new THREE.Group();
  tumblePivot.position.y = 0.92;
  const contactShadow = groundShade(0.85, 0.85, 0.45);
  root.add(tumblePivot, contactShadow);

  const { scene: avatar, animations, preferredWalkClip } = createHero();
  avatar.position.y = -0.92;
  avatar.traverse((o) => { o.castShadow = o.receiveShadow = true; });
  tumblePivot.add(avatar);

  const restBoneQuats = new Map<string, THREE.Quaternion>();
  const savedHipsPos = new THREE.Vector3(0, 1.02, 0);
  let wasSeated = false;
  // Bicycle mount/dismount blend state (pose weights + root transform snapshots)
  let wasBike = false;
  let bikeMountBlend = 0;
  let bikeFitSnap: BikeFit | null = null;
  let bikePoseSnap: Parameters<typeof applyCyclingPose>[3] | null = null;
  const bikeSnapPos = new THREE.Vector3();
  const bikeSnapQuat = new THREE.Quaternion();
  const bikeSnapHipsPos = new THREE.Vector3();
  const bikeHipsLerp = new THREE.Vector3();

  for (const name of AVATAR_POSE_BONES) {
    const bone = avatar.getObjectByName(name);
    if (bone) restBoneQuats.set(name, bone.quaternion.clone());
  }
  savedHipsPos.copy(avatar.getObjectByName('Hips')!.position);
  const humanRig = createHumanRigController(avatar, animations, preferredWalkClip);

  // Bag for stolen estate loot, worn on the hip until it is sold or dropped.
  const duffle = model((k) => {
    k.solid.rod([-0.27, 0, 0], [0.27, 0, 0], 0.16, 0x4d6a4a, 14);
    for (const x of [-0.15, 0.15]) k.solid.rod([x - 0.02, 0, 0], [x + 0.02, 0, 0], 0.168, 0xd9863d, 14);
    k.solid.box(-0.1, 0.17, -0.015, 0.1, 0.2, 0.015, 0xd9863d);
    k.solid.box(-0.1, -0.09, 0.14, 0.1, 0.05, 0.19, 0x3c5539);
  });
  duffle.position.set(0.16, 0.38, 0.26);
  duffle.rotation.set(0.12, 0, 0.45);
  duffle.visible = false;
  tumblePivot.add(duffle);
  const setDuffleVisible = (visible: boolean) => { duffle.visible = visible; };

  scene.add(root);

  const syncFromState = (
    s: PlayerState,
    elapsed = 0,
    dt = 1 / 60,
    activeVehicle?: VehicleState | null,
    activeVehicleBodyGroup?: THREE.Group | null,
    hideInHoodCam = false,
  ) => {
    // When driving a vehicle, render our REAL street-tough protagonist seated behind the wheel!
    if (s.vehicleId !== null) {
      if (!activeVehicle || !activeVehicleBodyGroup || hideInHoodCam) {
        root.visible = false;
        return;
      }
      root.visible = true;
      contactShadow.visible = false;
      // CRITICAL: updateWorldMatrix(true, false) updates ancestor vehicleMesh.root as well as bodyGroup!
      // updateMatrixWorld(true) alone leaves vehicleMesh.root 1 frame stale, making the driver stick out on turns.
      activeVehicleBodyGroup.updateWorldMatrix(true, false);

      const bikeFit = BIKE_FIT[activeVehicle.config.modelKind];
      const seat = bikeFit ? bikeFit.seat : (DRIVER_SEAT_OFFSETS[activeVehicle.config.modelKind] ?? DRIVER_SEAT_OFFSETS.ferrari)!;
      _seatPos.set(seat.x, seat.y, seat.z).applyMatrix4(activeVehicleBodyGroup.matrixWorld);
      activeVehicleBodyGroup.getWorldQuaternion(_seatQuat);

      root.position.copy(_seatPos);
      root.quaternion.copy(_seatQuat);
      // Center tumblePivot at 0 so Hips local (0,0,0) lands directly on the exact seat coordinate!
      tumblePivot.position.set(0, 0, 0);
      tumblePivot.rotation.set(0, 0, 0);
      avatar.position.y = 0;
      root.updateWorldMatrix(true, true);

      if (bikeFit) {
        bikeMountBlend = Math.min(1, bikeMountBlend + dt * 3.2);
        applyCyclingPose(avatar, restBoneQuats, bikeFit, activeVehicle, bikeMountBlend);
        wasBike = true;
        bikeFitSnap = bikeFit;
        bikePoseSnap = {
          crankAngle: activeVehicle.crankAngle,
          crankOmega: 0,
          steerAngle: activeVehicle.steerAngle,
          pedaling: false,
          bikeStandBlend: 1,
          bikeStandSide: activeVehicle.bikeStandSide,
          rollTilt: activeVehicle.rollTilt,
        };
      } else {
        applySeatedDrivingPose(
          avatar,
          restBoneQuats,
          activeVehicle.steerAngle,
          activeVehicle.config.modelKind === 'yardtruck',
          footDropIn(activeVehicle.config.modelKind),
        );
        wasBike = false;
        bikeMountBlend = 0;
      }
      wasSeated = true;
      return;
    }

    // Restoring on-foot stance cleanly when exiting a car
    if (wasSeated) {
      wasSeated = false;
      if (wasBike && bikeFitSnap !== null) {
        // Bicycle: snapshot the riding transform; the step-off blend below
        // slides the rider down beside the bike over ~0.3 s.
        bikeSnapPos.copy(root.position);
        bikeSnapQuat.copy(root.quaternion);
        const hipsBone = avatar.getObjectByName('Hips');
        if (hipsBone) bikeSnapHipsPos.copy(hipsBone.position);
      } else {
        avatar.position.y = -0.92;
        const hips = avatar.getObjectByName('Hips');
        if (hips) hips.position.copy(savedHipsPos);
        root.rotation.set(0, -s.yaw, 0);
        wasBike = false;
      }
    }

    // Bicycle step-off blend: pelvis slides from saddle to standing anchor,
    // feet settle to the ground, root eases from seat to the exit spot.
    if (wasBike && bikeMountBlend > 0 && bikeFitSnap && bikePoseSnap && s.koTimer <= 0 && s.hp > 0) {
      bikeMountBlend = Math.max(0, bikeMountBlend - dt / 0.3);
      const t = 1 - bikeMountBlend;
      const ease = t * t * (3 - 2 * t);
      root.visible = true;
      contactShadow.visible = true;
      _seatPos.set(s.x, s.y, s.z);
      root.position.lerpVectors(bikeSnapPos, _seatPos, ease);
      _seatQuat.setFromEuler(_bikeEuler.set(0, -s.yaw, 0));
      root.quaternion.slerpQuaternions(bikeSnapQuat, _seatQuat, ease);
      tumblePivot.position.set(0, 0, 0);
      tumblePivot.rotation.set(0, 0, 0);
      avatar.position.y = -0.92 * ease;
      bikeHipsLerp.lerpVectors(bikeSnapHipsPos, savedHipsPos, ease);
      applyCyclingPose(
        avatar,
        restBoneQuats,
        bikeFitSnap,
        bikePoseSnap,
        bikeMountBlend,
        bikeHipsLerp,
        ease,
      );
      if (bikeMountBlend <= 0) wasBike = false;
      return;
    }
    if (wasBike) {
      // KO interrupted the blend: snap cleanly to the standing restore state.
      wasBike = false;
      bikeMountBlend = 0;
      resetBikeFingerPose(avatar);
      avatar.position.y = -0.92;
      const hipsBone = avatar.getObjectByName('Hips');
      if (hipsBone) hipsBone.position.copy(savedHipsPos);
    }

    root.visible = true;
    contactShadow.visible = true;

    // When Rapier3D articulated ragdoll or 3-stage physical get-up owns the player skeleton,
    // keep tumblePivot neutral so Rapier drives every real bone directly without fighting AnimationMixer!
    if (s.rapierControlled) {
      tumblePivot.position.y = 0.92;
      tumblePivot.rotation.set(0, 0, 0);
      return;
    }

    root.position.set(s.x, s.y, s.z);
    root.rotation.set(0, -s.yaw, 0);
    tumblePivot.position.y = computeTumblePivotY(s.fallPitch, s.fallRoll, s.ragdollMode);
    tumblePivot.rotation.set(s.fallPitch, 0, s.fallRoll);

    const ragdollFrozen = s.ragdollMode === 'airborne' || s.ragdollMode === 'downed' || s.koTimer > 0 || s.hp <= 0;
    const visualPitch = s.koTimer > 0 || s.hp <= 0 ? -Math.PI * 0.48 : s.fallPitch;
    if (s.koTimer > 0 || s.hp <= 0) {
      tumblePivot.position.y = computeTumblePivotY(visualPitch, 0, 'downed');
      tumblePivot.rotation.set(visualPitch, 0, 0);
    }
    if (s.pendingCombatAnim) {
      humanRig.playCombatAction(s.pendingCombatAnim);
      s.pendingCombatAnim = null;
    }
    humanRig.update(dt, s.speed, s.sprinting, s.grounded, elapsed, ragdollFrozen, {
      combatStance: s.combatStanceTimer > 0 || s.attackTimer > 0,
      blocking: s.blocking,
    });
    if (ragdollFrozen || s.ragdollMode === 'recovering') {
      applyGroundedPose(avatar, visualPitch, s.fallRoll, s.koTimer > 0 || s.hp <= 0 ? 'downed' : s.ragdollMode, 1);
    } else if (s.ragdollMode === 'normal' && !['punchLeft', 'punchRight', 'kick', 'block', 'hitReact'].includes(humanRig.getActiveMode())) {
      applyCombatPoseOverlay(avatar, s);
    }
  };

  return {
    root,
    getAvatarRoot: () => avatar,
    syncFromState,
    setDuffleVisible,
  };
}
