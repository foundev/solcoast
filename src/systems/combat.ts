import {
  PLAYER_MAX_HP,
  PROP_MAX_HP_TABLE,
  applyHealthDamage,
  computePedestrianCarDamage,
  computeVehicleCollisionDamage,
  type DestructiblePropKind,
  type HumanAttackKind,
} from '../core/health';
import {
  clamp,
  distXZ,
  forwardFromYaw,
  lerpAngle,
  resolveCircleAABB,
  resolveCircleOBB,
  yawFromDir,
  type AABB,
  type OBB2D,
} from '../core/math';
import { resolveCircleOrientedCar } from '../core/physics';
import type { BoatState } from '../entities/boats';
import type { PedestrianDangerPulse, PedestrianState } from '../entities/pedestrians';
import type { PlayerState } from '../entities/player';
import type { TrafficCarState } from '../entities/traffic';
import { getModelDisplayName, type VehicleState } from '../entities/vehicle';
import { getGroundHeight } from '../world/cityData';
import {
  ensureNpcHealth,
  getFloorFromPlayerY,
  type InteriorDef,
  type InteriorNpcDef,
} from '../world/interiors';
import { armsReachClear } from '../world/venueNav';
import type { CityBlueprint } from '../world/types';

export interface DestructiblePropState {
  id: string;
  kind: DestructiblePropKind;
  index: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  broken: boolean;
  hitTiltTimer: number;
  geyserTimer: number;
  obb: OBB2D | null;
}

export interface DestructiblePropRegistry {
  props: DestructiblePropState[];
  byObb: Map<OBB2D, DestructiblePropState>;
}

export interface CombatTargetInfo {
  label: string;
  hp: number;
  maxHp: number;
  kind: 'person' | 'vehicle' | 'boat' | 'prop';
  dead: boolean;
  timer: number;
}

export interface CombatEvent {
  kind:
    | 'swing'
    | 'hit'
    | 'ko'
    | 'explosion'
    | 'prop-damage'
    | 'prop-break'
    | 'hydrant-burst'
    | 'player-hurt'
    | 'player-ko';
  hitMaterial?: 'flesh' | 'metal' | 'wood' | 'block';
  x: number;
  y: number;
  z: number;
  nx?: number;
  nz?: number;
  intensity: number;
  heavy?: boolean;
  cashReward?: number;
  propKind?: DestructiblePropKind;
  propIndex?: number;
  propX?: number;
  propY?: number;
  propZ?: number;
  propYaw?: number;
  targetLabel?: string;
  targetHp?: number;
  targetMaxHp?: number;
  targetKind?: 'person' | 'vehicle' | 'boat' | 'prop';
  targetDead?: boolean;
  /** The person hit inside a venue. */
  targetNpcId?: string;
}

interface AttackSpec {
  duration: number;
  hitFraction: number;
  range: number;
  minDot: number;
  pedDmg: number;
  objDmg: number;
  knockback: number;
  lift: number;
  knockdown: boolean;
}

const ATTACK_SPECS: Record<Exclude<HumanAttackKind, 'none'>, AttackSpec> = {
  jab: {
    duration: 0.25,
    hitFraction: 0.42,
    range: 2.15,
    minDot: 0.25,
    pedDmg: 16,
    objDmg: 10,
    knockback: 3.1,
    lift: 0,
    knockdown: false,
  },
  cross: {
    duration: 0.28,
    hitFraction: 0.44,
    range: 2.28,
    minDot: 0.25,
    pedDmg: 22,
    objDmg: 13,
    knockback: 4.3,
    lift: 0,
    knockdown: false,
  },
  hook: {
    duration: 0.36,
    hitFraction: 0.46,
    range: 2.4,
    minDot: 0.15,
    pedDmg: 34,
    objDmg: 19,
    knockback: 7.6,
    lift: 2.6,
    knockdown: true,
  },
  heavy: {
    duration: 0.46,
    hitFraction: 0.48,
    range: 2.55,
    minDot: 0.2,
    pedDmg: 42,
    objDmg: 28,
    knockback: 9.2,
    lift: 3.1,
    knockdown: true,
  },
};

const PROP_DISPLAY_NAMES: Record<DestructiblePropKind, string> = {
  hydrant: 'Fire Hydrant',
  bollard: 'Safety Bollard',
  lounger: 'Beach Lounger',
  cafe: 'Sidewalk Café Set',
  bench: 'Park Bench',
  planter: 'Bougainvillea Planter',
};

function findMatchingObb(
  obbs: readonly OBB2D[],
  used: Set<OBB2D>,
  x: number,
  z: number,
): OBB2D | null {
  let best: OBB2D | null = null;
  let bestDistSq = 0.09; // within 0.30m
  for (let i = 0; i < obbs.length; i++) {
    const o = obbs[i];
    if (used.has(o)) continue;
    const dx = o.cx - x;
    const dz = o.cz - z;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      best = o;
    }
  }
  if (best) used.add(best);
  return best;
}

export function createDestructibleProps(blueprint: CityBlueprint): DestructiblePropRegistry {
  const props: DestructiblePropState[] = [];
  const byObb = new Map<OBB2D, DestructiblePropState>();
  const usedObbs = new Set<OBB2D>();

  const register = (
    kind: DestructiblePropKind,
    index: number,
    x: number,
    y: number,
    z: number,
    yaw = 0,
  ) => {
    const maxHp = PROP_MAX_HP_TABLE[kind];
    const obb = findMatchingObb(blueprint.propObbs, usedObbs, x, z);
    const prop: DestructiblePropState = {
      id: `${kind}-${index}`,
      kind,
      index,
      x,
      y,
      z,
      yaw,
      hp: maxHp,
      maxHp,
      broken: false,
      hitTiltTimer: 0,
      geyserTimer: 0,
      obb,
    };
    props.push(prop);
    if (obb) byObb.set(obb, prop);
  };

  blueprint.hydrants.forEach((h, i) => register('hydrant', i, h.x, h.y, h.z, 0));
  blueprint.bollards.forEach((b, i) => register('bollard', i, b.x, b.y, b.z, 0));
  blueprint.loungers.forEach((l, i) => register('lounger', i, l.x, l.y, l.z, l.yaw));
  blueprint.sidewalkCafes.forEach((c, i) => register('cafe', i, c.x, c.y, c.z, 0));
  blueprint.benches.forEach((b, i) => register('bench', i, b.x, b.y, b.z, b.yaw));
  blueprint.planters.forEach((p, i) => register('planter', i, p.x, p.y, p.z, 0));

  return { props, byObb };
}

function recordTargetEvent(
  events: CombatEvent[],
  ev: CombatEvent,
  label: string,
  hp: number,
  maxHp: number,
  kind: 'person' | 'vehicle' | 'boat' | 'prop',
  dead: boolean,
): void {
  ev.targetLabel = label;
  ev.targetHp = Math.max(0, Math.round(hp));
  ev.targetMaxHp = maxHp;
  ev.targetKind = kind;
  ev.targetDead = dead;
  events.push(ev);
}

export function damagePlayer(
  player: PlayerState,
  rawDamage: number,
  events: CombatEvent[],
  options: {
    melee?: boolean;
    knockX?: number;
    knockZ?: number;
    ignoreInvuln?: boolean;
  } = {},
): number {
  if (player.koTimer > 0 || player.hp <= 0 || rawDamage <= 0) return 0;
  if (!options.ignoreInvuln && player.invulnTimer > 0) return 0;

  const blocked = Boolean(options.melee && player.blocking);
  const effectiveDamage = blocked ? Math.max(1, rawDamage * 0.25) : rawDamage;
  const { applied, justZeroed } = applyHealthDamage(player, effectiveDamage);
  if (applied <= 0) return 0;

  if (!blocked) {
    player.hitFlashTimer = 0.26;
    player.pendingCombatAnim = 'hitReact';
    if (options.melee) {
      player.hitFlinchTimer = 0.22;
      if (options.knockX !== undefined && options.knockZ !== undefined) {
        player.vx += options.knockX;
        player.vz += options.knockZ;
      }
    }
  }

  events.push({
    kind: justZeroed ? 'player-ko' : 'player-hurt',
    hitMaterial: blocked ? 'block' : 'flesh',
    x: player.x,
    y: player.y + 1.0,
    z: player.z,
    intensity: clamp(applied / 30, 0.25, 1),
  });

  if (justZeroed) {
    player.koTimer = 2.6;
    player.blocking = false;
    player.attackKind = 'none';
    player.attackTimer = 0;
    player.attackHitTriggered = false;
    player.combatMove = 'none';
    player.combatElapsed = 0;
    player.combatDuration = 0;
    player.combatHitApplied = false;
    player.combatComboStep = 0;
    player.combatStanceTimer = 0;
    player.ragdollMode = 'downed';
    player.fallPitch = -Math.PI * 0.48;
  }

  return applied;
}

export function respawnKnockedOutPlayer(
  player: PlayerState,
  x: number,
  z: number,
  yaw = 0,
): void {
  player.vehicleId = null;
  player.x = x;
  player.y = getGroundHeight(x, z);
  player.z = z;
  player.yaw = yaw;
  player.vx = 0;
  player.vy = 0;
  player.vz = 0;
  player.speed = 0;
  player.hp = player.maxHp || PLAYER_MAX_HP;
  player.koTimer = 0;
  player.invulnTimer = 1.6;
  player.hitFlashTimer = 0;
  player.hitFlinchTimer = 0;
  player.blocking = false;
  player.attackKind = 'none';
  player.attackTimer = 0;
  player.attackHitTriggered = false;
  player.combatMove = 'none';
  player.combatElapsed = 0;
  player.combatDuration = 0;
  player.combatHitApplied = false;
  player.combatComboStep = 0;
  player.combatComboResetTimer = 0;
  player.combatStanceTimer = 0;
  player.pendingCombatAnim = null;
  player.ragdollMode = 'normal';
  player.ragdollTimer = 0;
  player.fallPitch = 0;
  player.fallRoll = 0;
  player.pendingRagdollImpact = null;
  player.rapierControlled = false;
}

export function damageVehicleState(
  v: VehicleState,
  rawDamage: number,
  events: CombatEvent[],
  reportTarget = true,
): { applied: number; exploded: boolean } {
  if (v.wrecked || rawDamage <= 0) return { applied: 0, exploded: false };
  const { applied, justZeroed } = applyHealthDamage(v, rawDamage);
  if (applied <= 0) return { applied: 0, exploded: false };

  if (justZeroed) {
    v.wrecked = true;
    v.headlightsOn = false;
    v.suspVel -= 1.8;
    const ev: CombatEvent = {
      kind: 'explosion',
      hitMaterial: 'metal',
      x: v.x,
      y: v.y + 0.6,
      z: v.z,
      intensity: 1.0,
    };
    if (reportTarget) {
      recordTargetEvent(events, ev, v.name, 0, v.maxHp, 'vehicle', true);
    } else {
      events.push(ev);
    }
    return { applied, exploded: true };
  }

  if (reportTarget) {
    events.push({
      kind: 'hit',
      hitMaterial: 'metal',
      x: v.x,
      y: v.y + 0.7,
      z: v.z,
      intensity: clamp(applied / 25, 0.25, 0.9),
      targetLabel: v.name,
      targetHp: Math.round(v.hp),
      targetMaxHp: v.maxHp,
      targetKind: 'vehicle',
      targetDead: false,
    });
  }
  return { applied, exploded: false };
}

export function damageTrafficCarState(
  tc: TrafficCarState,
  rawDamage: number,
  events: CombatEvent[],
  reportTarget = true,
): { applied: number; exploded: boolean } {
  if (tc.wrecked || rawDamage <= 0) return { applied: 0, exploded: false };
  const { applied, justZeroed } = applyHealthDamage(tc, rawDamage);
  if (applied <= 0) return { applied: 0, exploded: false };

  const label = getModelDisplayName(tc.modelKind);
  if (justZeroed) {
    tc.wrecked = true;
    tc.stunnedTimer = Math.max(tc.stunnedTimer, 0.9);
    tc.suspOffset = -0.14;
    const ev: CombatEvent = {
      kind: 'explosion',
      hitMaterial: 'metal',
      x: tc.x,
      y: tc.y + 0.6,
      z: tc.z,
      intensity: 1.0,
    };
    if (reportTarget) {
      recordTargetEvent(events, ev, label, 0, tc.maxHp, 'vehicle', true);
    } else {
      events.push(ev);
    }
    return { applied, exploded: true };
  }

  if (reportTarget) {
    events.push({
      kind: 'hit',
      hitMaterial: 'metal',
      x: tc.x,
      y: tc.y + 0.7,
      z: tc.z,
      intensity: clamp(applied / 25, 0.25, 0.9),
      targetLabel: label,
      targetHp: Math.round(tc.hp),
      targetMaxHp: tc.maxHp,
      targetKind: 'vehicle',
      targetDead: false,
    });
  }
  return { applied, exploded: false };
}

export function damageDestructibleProp(
  prop: DestructiblePropState,
  rawDamage: number,
  hitNx: number,
  hitNz: number,
  events: CombatEvent[],
  reportTarget = true,
): boolean {
  if (prop.broken || rawDamage <= 0) return false;
  const { applied, justZeroed } = applyHealthDamage(prop, rawDamage);
  if (applied <= 0) return false;

  const isMetal = prop.kind === 'hydrant' || prop.kind === 'bollard';
  const hitMaterial: 'metal' | 'wood' = isMetal ? 'metal' : 'wood';

  if (justZeroed) {
    prop.broken = true;
    if (prop.obb) prop.obb.disabled = true;
    if (prop.kind === 'hydrant') {
      prop.geyserTimer = 16.0;
    }
    const ev: CombatEvent = {
      kind: prop.kind === 'hydrant' ? 'hydrant-burst' : 'prop-break',
      hitMaterial,
      x: prop.x,
      y: prop.y + 0.45,
      z: prop.z,
      nx: hitNx,
      nz: hitNz,
      intensity: 0.85,
      propKind: prop.kind,
      propIndex: prop.index,
      propX: prop.x,
      propY: prop.y,
      propZ: prop.z,
      propYaw: prop.yaw,
    };
    if (reportTarget) {
      recordTargetEvent(events, ev, PROP_DISPLAY_NAMES[prop.kind], 0, prop.maxHp, 'prop', true);
    } else {
      events.push(ev);
    }
    return true;
  }

  prop.hitTiltTimer = 0.25;
  const ev: CombatEvent = {
    kind: 'prop-damage',
    hitMaterial,
    x: prop.x,
    y: prop.y + 0.45,
    z: prop.z,
    nx: hitNx,
    nz: hitNz,
    intensity: clamp(applied / 25, 0.25, 0.8),
    propKind: prop.kind,
    propIndex: prop.index,
    propX: prop.x,
    propY: prop.y,
    propZ: prop.z,
    propYaw: prop.yaw,
  };
  if (reportTarget) {
    recordTargetEvent(events, ev, PROP_DISPLAY_NAMES[prop.kind], prop.hp, prop.maxHp, 'prop', false);
  } else {
    events.push(ev);
  }
  return false;
}

function applyBlastToHuman(
  human: {
    x: number;
    y: number;
    z: number;
    vx: number;
    vz: number;
    vy: number;
    hp: number;
    maxHp: number;
    ragdollMode: PlayerState['ragdollMode'];
    ragdollTimer: number;
    pendingRagdollImpact: PlayerState['pendingRagdollImpact'];
    angVelPitch: number;
    angVelRoll: number;
    angVelYaw: number;
  },
  cx: number,
  cz: number,
  radius: number,
  maxDmg: number,
): { dist: number; dmg: number; nx: number; nz: number } | null {
  const dx = human.x - cx;
  const dz = human.z - cz;
  const d = Math.hypot(dx, dz);
  if (d > radius) return null;
  const falloff = clamp(1 - d / radius, 0.1, 1);
  const nx = d > 0.05 ? dx / d : 0;
  const nz = d > 0.05 ? dz / d : 1;
  const push = 11.5 * falloff;
  human.vx = clamp(nx * push, -16, 16);
  human.vz = clamp(nz * push, -16, 16);
  human.vy = clamp(4.2 * falloff, 1.8, 5.4);
  human.pendingRagdollImpact = {
    vx: human.vx,
    vy: human.vy,
    vz: human.vz,
    hitZone: 'body',
    sideOffset: 0.35,
  };
  human.ragdollMode = 'airborne';
  human.ragdollTimer = 1.6;
  human.angVelPitch = 4.5;
  human.angVelRoll = 2.0;
  human.angVelYaw = 2.5;
  return { dist: d, dmg: maxDmg * falloff, nx, nz };
}

export function triggerExplosionBlast(
  cx: number,
  cz: number,
  params: {
    player: PlayerState;
    vehicles: VehicleState[];
    trafficCars: TrafficCarState[];
    pedestrians: PedestrianState[];
    boats?: BoatState[];
    propRegistry?: DestructiblePropRegistry | null;
    excludeVehicle?: VehicleState | null;
    excludeTraffic?: TrafficCarState | null;
    dangerPulses?: PedestrianDangerPulse[];
  },
  events: CombatEvent[],
): void {
  const radius = 10.5;
  params.dangerPulses?.push({ x: cx, z: cz, radius: 28 });

  // 1. Player (on foot nearby)
  if (params.player.vehicleId === null && params.player.hp > 0) {
    const hit = applyBlastToHuman(params.player, cx, cz, radius, 65);
    if (hit) {
      damagePlayer(params.player, hit.dmg, events, { ignoreInvuln: true });
    }
  }

  // 2. Pedestrians
  for (let i = 0; i < params.pedestrians.length; i++) {
    const ped = params.pedestrians[i];
    const dx = ped.x - cx;
    const dz = ped.z - cz;
    if (dx * dx + dz * dz > radius * radius) continue;
    const hit = applyBlastToHuman(ped, cx, cz, radius, 110);
    if (hit) {
      const { justZeroed } = applyHealthDamage(ped, hit.dmg);
      if (justZeroed) {
        ped.knockedOut = true;
        ped.koTimer = 16;
        ped.behaviorMode = 'stroll';
      } else {
        ped.behaviorMode = 'flee';
        ped.behaviorTimer = 5.0;
        ped.fleeDirX = hit.nx;
        ped.fleeDirZ = hit.nz;
      }
    }
  }

  // 3. Nearby fleet vehicles (secondary chain damage without endless recursion loop — cap at 2 steps via iterative queue or direct non-recursive damage)
  for (const v of params.vehicles) {
    if (v === params.excludeVehicle || v.wrecked) continue;
    const d = distXZ(cx, cz, v.x, v.z);
    if (d <= radius) {
      const falloff = clamp(1 - d / radius, 0.15, 1);
      const nx = d > 0.1 ? (v.x - cx) / d : 0;
      const nz = d > 0.1 ? (v.z - cz) / d : 1;
      v.vx += nx * 7.5 * falloff;
      v.vz += nz * 7.5 * falloff;
      v.suspVel -= 1.2 * falloff;
      damageVehicleState(v, 70 * falloff, events, false);
    }
  }

  for (const tc of params.trafficCars) {
    if (tc === params.excludeTraffic || tc.wrecked) continue;
    const d = distXZ(cx, cz, tc.x, tc.z);
    if (d <= radius) {
      const falloff = clamp(1 - d / radius, 0.15, 1);
      const nx = d > 0.1 ? (tc.x - cx) / d : 0;
      const nz = d > 0.1 ? (tc.z - cz) / d : 1;
      tc.vx += nx * 8.0 * falloff;
      tc.vz += nz * 8.0 * falloff;
      tc.stunnedTimer = Math.max(tc.stunnedTimer, 1.4);
      damageTrafficCarState(tc, 70 * falloff, events, false);
    }
  }

  if (params.boats) {
    for (const b of params.boats) {
      if (b.wrecked) continue;
      const d = distXZ(cx, cz, b.x, b.z);
      if (d <= radius + 3.0) {
        const { justZeroed } = applyHealthDamage(b, 85);
        if (justZeroed) b.wrecked = true;
      }
    }
  }

  if (params.propRegistry) {
    for (const prop of params.propRegistry.props) {
      if (prop.broken) continue;
      const d = distXZ(cx, cz, prop.x, prop.z);
      if (d <= radius) {
        const nx = d > 0.05 ? (prop.x - cx) / d : 0;
        const nz = d > 0.05 ? (prop.z - cz) / d : 1;
        damageDestructibleProp(prop, 65, nx, nz, events, false);
      }
    }
  }
}

export function applyPedestrianPunchToState(
  ped: PedestrianState,
  attackerX: number,
  attackerZ: number,
  damage: number,
  knockback: number,
  lift: number,
  knockdown: boolean,
  events: CombatEvent[],
): void {
  const dx = ped.x - attackerX;
  const dz = ped.z - attackerZ;
  const d = Math.hypot(dx, dz) || 1;
  const nx = dx / d;
  const nz = dz / d;

  const { applied, justZeroed } = applyHealthDamage(ped, damage);
  ped.lastImpactSpeed = Math.max(ped.lastImpactSpeed, knockback);
  ped.lastImpactKind = knockdown || justZeroed ? 'body' : 'bump';

  if (justZeroed || knockdown) {
    ped.vx = nx * knockback;
    ped.vz = nz * knockback;
    ped.vy = Math.max(lift, justZeroed ? 2.5 : lift);
    ped.pendingRagdollImpact = {
      vx: ped.vx,
      vy: ped.vy,
      vz: ped.vz,
      hitZone: 'body',
      sideOffset: Math.sin(ped.id * 2.3) >= 0 ? 0.35 : -0.35,
    };
    ped.ragdollMode = 'airborne';
    ped.ragdollTimer = justZeroed ? 1.5 : 1.15;
    ped.angVelPitch = 4.2;
    ped.angVelRoll = 1.8;
    ped.angVelYaw = 2.0;
  } else {
    ped.vx = nx * knockback;
    ped.vz = nz * knockback;
    ped.ragdollMode = 'stumble';
    ped.ragdollTimer = 0.42;
    ped.fallPitch = -0.26;
    ped.fallRoll = 0.14;
    ped.hitFlinchTimer = 0.24;
    ped.pendingHitReact = true;
  }

  if (justZeroed) {
    ped.knockedOut = true;
    ped.koTimer = 16.0;
    ped.behaviorMode = 'stroll';
    ped.attackKind = 'none';
    ped.attackTimer = 0;
  } else if (ped.hostile) {
    ped.behaviorMode = 'fight';
    ped.behaviorTimer = 14.0;
  } else {
    ped.behaviorMode = 'flee';
    ped.behaviorTimer = 5.0;
    ped.fleeDirX = nx;
    ped.fleeDirZ = nz;
  }

  const reward = justZeroed ? 15 + ((ped.id * 7) % 21) : 0;
  const ev: CombatEvent = {
    kind: justZeroed ? 'ko' : 'hit',
    hitMaterial: 'flesh',
    x: ped.x,
    y: ped.y + 1.15,
    z: ped.z,
    nx,
    nz,
    intensity: clamp(applied / 30, 0.35, 1),
    heavy: knockdown || justZeroed,
    cashReward: reward,
  };
  recordTargetEvent(events, ev, ped.hostile ? 'Tough Local' : 'Sol Coast Local', ped.hp, ped.maxHp, 'person', justZeroed);
}

export function startPlayerAttack(
  player: PlayerState,
  heavy: boolean,
  targets: {
    pedestrians?: PedestrianState[];
    activePedCount?: number;
    interior?: InteriorDef | null;
    currentFloor?: number;
    cameraYaw?: number;
  },
  events: CombatEvent[],
): boolean {
  if (
    player.vehicleId !== null ||
    player.hp <= 0 ||
    player.koTimer > 0 ||
    player.rapierControlled ||
    player.ragdollMode !== 'normal' ||
    player.attackTimer > 0
  ) {
    return false;
  }

  const kind: Exclude<HumanAttackKind, 'none'> = heavy
    ? 'heavy'
    : player.comboStep === 0
      ? 'jab'
      : player.comboStep === 1
        ? 'cross'
        : 'hook';
  const spec = ATTACK_SPECS[kind];

  player.attackKind = kind;
  player.attackDuration = spec.duration;
  player.attackTimer = spec.duration;
  player.attackHitTriggered = false;
  player.blocking = false;
  player.comboResetTimer = 0.9;
  player.combatStanceTimer = 3.6;
  player.pendingCombatAnim =
    kind === 'heavy' || kind === 'hook' ? 'kick' : kind === 'cross' ? 'punchRight' : 'punchLeft';
  if (!heavy) {
    player.comboStep = ((player.comboStep + 1) % 3) as 0 | 1 | 2;
  } else {
    player.comboStep = 0;
  }

  // Gentle melee target assist: face nearest person within 3.2m if roughly ahead
  const baseYaw = targets.cameraYaw ?? player.yaw;
  const baseFwd = forwardFromYaw(player.yaw);
  const camFwd = forwardFromYaw(baseYaw);
  let bestYaw: number | null = null;
  let bestScore = Infinity;

  const considerTarget = (tx: number, tz: number) => {
    const dx = tx - player.x;
    const dz = tz - player.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.1 || d > 3.2) return;
    const ux = dx / d;
    const uz = dz / d;
    const dotPlayer = ux * baseFwd.x + uz * baseFwd.z;
    const dotCam = ux * camFwd.x + uz * camFwd.z;
    if (Math.max(dotPlayer, dotCam) < -0.25) return;
    const score = d - Math.max(dotPlayer, dotCam) * 0.8;
    if (score < bestScore) {
      bestScore = score;
      bestYaw = yawFromDir(dx, dz);
    }
  };

  if (targets.interior) {
    const floor = targets.currentFloor ?? 0;
    for (const npc of targets.interior.npcs) {
      if ((npc.floor ?? 0) !== floor || npc.knockedOut || npc.away) continue;
      considerTarget(npc.x, npc.z);
    }
  } else if (targets.pedestrians) {
    const lim =
      targets.activePedCount !== undefined
        ? Math.min(targets.pedestrians.length, targets.activePedCount)
        : targets.pedestrians.length;
    for (let i = 0; i < lim; i++) {
      const ped = targets.pedestrians[i];
      if (ped.knockedOut) continue;
      considerTarget(ped.x, ped.z);
    }
  }

  if (bestYaw !== null) {
    player.yaw = bestYaw;
  }

  // Short crisp lunge into the punch
  const fwd = forwardFromYaw(player.yaw);
  player.vx += fwd.x * (heavy ? 3.2 : 2.1);
  player.vz += fwd.z * (heavy ? 3.2 : 2.1);

  events.push({
    kind: 'swing',
    x: player.x,
    y: player.y + 1.2,
    z: player.z,
    intensity: heavy ? 0.9 : 0.55,
    heavy,
  });
  return true;
}

function resolvePlayerMeleeStrike(
  player: PlayerState,
  spec: AttackSpec,
  params: {
    pedestrians: PedestrianState[];
    activePedCount: number;
    vehicles: VehicleState[];
    trafficCars: TrafficCarState[];
    activeTrafficCount: number;
    boats?: BoatState[];
    propRegistry?: DestructiblePropRegistry | null;
    interior?: InteriorDef | null;
    currentFloor?: number;
    openDoorIds?: ReadonlySet<string>;
  },
  events: CombatEvent[],
): void {
  const fwd = forwardFromYaw(player.yaw);

  // 1. Indoor NPCs
  if (params.interior) {
    const floor = params.currentFloor ?? 0;
    let bestNpc: InteriorNpcDef | null = null;
    let bestDist = spec.range;
    for (const npc of params.interior.npcs) {
      if ((npc.floor ?? 0) !== floor || npc.knockedOut || npc.away) continue;
      const dx = npc.x - player.x;
      const dz = npc.z - player.z;
      const d = Math.hypot(dx, dz);
      if (d > spec.range || d < 0.05) continue;
      const dot = (dx * fwd.x + dz * fwd.z) / d;
      if (dot < spec.minDot) continue;
      // No punching through walls, glass or cell bars.
      if (!armsReachClear(params.interior, floor, params.openDoorIds, player.x, player.z, npc.x, npc.z)) continue;
      if (d < bestDist) {
        bestDist = d;
        bestNpc = npc;
      }
    }
    if (bestNpc) {
      const h = ensureNpcHealth(bestNpc);
      const { applied, justZeroed } = applyHealthDamage(
        { hp: h.hp, maxHp: h.maxHp },
        spec.pedDmg,
      );
      bestNpc.hp = Math.max(0, h.hp - applied);
      bestNpc.hitFlinchTimer = 0.28;
      const dx = bestNpc.x - player.x;
      const dz = bestNpc.z - player.z;
      const d = Math.hypot(dx, dz) || 1;
      const nx = dx / d;
      const nz = dz / d;

      if (justZeroed) {
        bestNpc.knockedOut = true;
        bestNpc.koTimer = 14.0;
        bestNpc.hostile = false;
        bestNpc.attackKind = 'none';
        bestNpc.attackTimer = 0;
      } else if (bestNpc.uniform === 'security' || bestNpc.role.toLowerCase().includes('security')) {
        bestNpc.hostile = true;
      }

      // Any venue security guards on the same floor rush to intervene!
      for (const other of params.interior.npcs) {
        if (
          (other.floor ?? 0) === floor &&
          !other.knockedOut &&
          (other.uniform === 'security' || other.role.toLowerCase().includes('security'))
        ) {
          ensureNpcHealth(other);
          other.hostile = true;
        }
      }

      const ev: CombatEvent = {
        kind: justZeroed ? 'ko' : 'hit',
        hitMaterial: 'flesh',
        x: bestNpc.x,
        y: player.y + 1.15,
        z: bestNpc.z,
        nx,
        nz,
        intensity: clamp(applied / 30, 0.35, 1),
        heavy: spec.knockdown || justZeroed,
        cashReward: justZeroed && bestNpc.uniform !== 'police' ? 25 : 0,
        targetNpcId: bestNpc.id,
      };
      recordTargetEvent(
        events,
        ev,
        `${bestNpc.name} (${bestNpc.role})`,
        bestNpc.hp,
        bestNpc.maxHp ?? 100,
        'person',
        justZeroed,
      );
    }
    return;
  }

  // 2. Outdoor Pedestrians (highest priority outdoors)
  let bestPed: PedestrianState | null = null;
  let bestPedDist = spec.range;
  const pedLim = Math.min(params.pedestrians.length, params.activePedCount);
  for (let i = 0; i < pedLim; i++) {
    const ped = params.pedestrians[i];
    if (ped.knockedOut || ped.rapierControlled) continue;
    const dx = ped.x - player.x;
    const dz = ped.z - player.z;
    const d = Math.hypot(dx, dz);
    if (d > spec.range || d < 0.05) continue;
    const dot = (dx * fwd.x + dz * fwd.z) / d;
    if (dot < spec.minDot) continue;
    if (d < bestPedDist) {
      bestPedDist = d;
      bestPed = ped;
    }
  }
  if (bestPed) {
    applyPedestrianPunchToState(
      bestPed,
      player.x,
      player.z,
      spec.pedDmg,
      spec.knockback,
      spec.lift,
      spec.knockdown,
      events,
    );
    return;
  }

  // 3. Destructible Street Props (hydrants, bollards, benches, cafés, loungers, planters)
  const strikeX = player.x + fwd.x * (spec.range * 0.56);
  const strikeZ = player.z + fwd.z * (spec.range * 0.56);
  if (params.propRegistry) {
    let bestProp: DestructiblePropState | null = null;
    let bestPropDist = spec.range * 0.85;
    for (let i = 0; i < params.propRegistry.props.length; i++) {
      const prop = params.propRegistry.props[i];
      if (prop.broken) continue;
      const d = distXZ(strikeX, strikeZ, prop.x, prop.z);
      const reach = prop.obb ? Math.max(prop.obb.halfW, prop.obb.halfD) + 0.85 : 1.1;
      if (d <= reach && d < bestPropDist) {
        bestPropDist = d;
        bestProp = prop;
      }
    }
    if (bestProp) {
      damageDestructibleProp(bestProp, spec.objDmg * 1.35, fwd.x, fwd.z, events, true);
      return;
    }
  }

  // 4. Player / Parked Fleet Vehicles
  const punchHullReach = 0.85;
  for (let i = 0; i < params.vehicles.length; i++) {
    const v = params.vehicles[i];
    if (v.wrecked) continue;
    if (distXZ(strikeX, strikeZ, v.x, v.z) > 4.2 || Math.abs(player.y - v.y) > 2.2) continue;
    const hit = resolveCircleOrientedCar(strikeX, strikeZ, punchHullReach, v);
    if (hit.hit) {
      v.suspVel -= spec.knockdown ? 0.85 : 0.45;
      v.rollVel += (hit.localX >= 0 ? 1 : -1) * 0.22;
      const { exploded } = damageVehicleState(v, spec.objDmg, events, true);
      if (exploded) {
        triggerExplosionBlast(v.x, v.z, { ...params, player, excludeVehicle: v }, events);
      }
      return;
    }
  }

  // 5. AI Traffic Cars
  const tcLim = Math.min(params.trafficCars.length, params.activeTrafficCount);
  for (let i = 0; i < tcLim; i++) {
    const tc = params.trafficCars[i];
    if (tc.wrecked) continue;
    if (distXZ(strikeX, strikeZ, tc.x, tc.z) > 4.2) continue;
    const hit = resolveCircleOrientedCar(strikeX, strikeZ, punchHullReach, {
      x: tc.x,
      z: tc.z,
      yaw: tc.yaw,
      vx: tc.vx,
      vz: tc.vz,
      halfWidth: 1.06,
      halfLength: 2.28,
    });
    if (hit.hit) {
      tc.suspOffset = -0.06;
      tc.speed = Math.min(tc.speed, 1.0);
      const { exploded } = damageTrafficCarState(tc, spec.objDmg, events, true);
      if (exploded) {
        triggerExplosionBlast(tc.x, tc.z, { ...params, player, excludeTraffic: tc }, events);
      }
      return;
    }
  }

  // 6. Moored Boats near docks/piers
  if (params.boats) {
    for (const b of params.boats) {
      if (b.wrecked) continue;
      const d = distXZ(strikeX, strikeZ, b.x, b.z);
      if (d <= 4.8) {
        const { applied, justZeroed } = applyHealthDamage(b, spec.objDmg);
        if (applied > 0) {
          if (justZeroed) b.wrecked = true;
          const ev: CombatEvent = {
            kind: justZeroed ? 'explosion' : 'hit',
            hitMaterial: 'metal',
            x: b.x,
            y: 0.4,
            z: b.z,
            intensity: justZeroed ? 1.0 : 0.6,
          };
          recordTargetEvent(events, ev, `Marina ${b.kind}`, b.hp, b.maxHp, 'boat', justZeroed);
          return;
        }
      }
    }
  }
}

function stepHostilePedCombat(
  ped: PedestrianState,
  player: PlayerState,
  dt: number,
  events: CombatEvent[],
): void {
  if (ped.hitFlinchTimer > 0) ped.hitFlinchTimer = Math.max(0, ped.hitFlinchTimer - dt);
  if (ped.attackCooldown > 0) ped.attackCooldown = Math.max(0, ped.attackCooldown - dt);

  if (ped.behaviorMode !== 'fight' || ped.knockedOut || ped.ragdollMode !== 'normal' || ped.rapierControlled) {
    if (ped.attackTimer > 0) {
      ped.attackTimer = 0;
      ped.attackKind = 'none';
      ped.attackHitTriggered = false;
    }
    return;
  }
  if (player.vehicleId !== null || player.hp <= 0 || player.koTimer > 0) {
    if (ped.attackTimer > 0) {
      ped.attackTimer = 0;
      ped.attackKind = 'none';
      ped.attackHitTriggered = false;
    }
    return;
  }

  const dx = player.x - ped.x;
  const dz = player.z - ped.z;
  const dist = Math.hypot(dx, dz);

  if (ped.attackTimer > 0) {
    const prevElapsed = ped.attackDuration - ped.attackTimer;
    ped.attackTimer = Math.max(0, ped.attackTimer - dt);
    const nowElapsed = ped.attackDuration - ped.attackTimer;
    if (!ped.attackHitTriggered && ped.attackDuration > 0 && nowElapsed >= ped.attackDuration * 0.46) {
      ped.attackHitTriggered = true;
      if (dist <= 1.9 && prevElapsed <= ped.attackDuration) {
        const nx = dist > 0.05 ? dx / dist : 0;
        const nz = dist > 0.05 ? dz / dist : 1;
        damagePlayer(player, 11, events, {
          melee: true,
          knockX: nx * 2.8,
          knockZ: nz * 2.8,
        });
      }
    }
    if (ped.attackTimer === 0) {
      ped.attackKind = 'none';
      ped.attackHitTriggered = false;
    }
    return;
  }

  if (dist <= 1.75 && ped.attackCooldown <= 0) {
    ped.attackKind = (ped.id + Math.floor(ped.behaviorTimer * 3)) % 2 === 0 ? 'jab' : 'cross';
    ped.attackDuration = 0.36;
    ped.attackTimer = 0.36;
    ped.attackHitTriggered = false;
    ped.attackCooldown = 1.05;
    events.push({
      kind: 'swing',
      x: ped.x,
      y: ped.y + 1.2,
      z: ped.z,
      intensity: 0.45,
    });
  }
}

export function stepInteriorNpcCombat(
  interior: InteriorDef,
  player: PlayerState,
  currentFloor: number,
  dt: number,
  openDoorIds: ReadonlySet<string>,
  events: CombatEvent[],
): void {
  const safeDt = clamp(dt, 0.001, 0.05);
  for (const npc of interior.npcs) {
    if (npc.hitFlinchTimer && npc.hitFlinchTimer > 0) {
      npc.hitFlinchTimer = Math.max(0, npc.hitFlinchTimer - safeDt);
    }
    if (npc.attackCooldown && npc.attackCooldown > 0) {
      npc.attackCooldown = Math.max(0, npc.attackCooldown - safeDt);
    }

    if (npc.knockedOut) {
      npc.koTimer = Math.max(0, (npc.koTimer ?? 0) - safeDt);
      if ((npc.koTimer ?? 0) <= 0) {
        npc.knockedOut = false;
        npc.hostile = false;
        npc.hp = npc.maxHp ?? 100;
        npc.attackKind = 'none';
        npc.attackTimer = 0;
      }
      continue;
    }

    if (!npc.hostile) continue;
    const npcFloor = npc.floor ?? 0;
    if (npcFloor !== currentFloor || player.hp <= 0 || player.koTimer > 0) {
      npc.hostile = false;
      npc.attackKind = 'none';
      npc.attackTimer = 0;
      continue;
    }

    const dx = player.x - npc.x;
    const dz = player.z - npc.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 0.05) {
      npc.yaw = lerpAngle(npc.yaw, yawFromDir(dx, dz), clamp(safeDt * 12, 0, 1));
    }

    if (npc.attackTimer && npc.attackTimer > 0) {
      const dur = npc.attackDuration ?? 0.36;
      npc.attackTimer = Math.max(0, npc.attackTimer - safeDt);
      const elapsed = dur - npc.attackTimer;
      if (!npc.attackHitTriggered && elapsed >= dur * 0.46) {
        npc.attackHitTriggered = true;
        if (dist <= 1.9) {
          const nx = dist > 0.05 ? dx / dist : 0;
          const nz = dist > 0.05 ? dz / dist : 1;
          damagePlayer(player, 14, events, {
            melee: true,
            knockX: nx * 2.6,
            knockZ: nz * 2.6,
          });
        }
      }
      if (npc.attackTimer === 0) {
        npc.attackKind = 'none';
        npc.attackHitTriggered = false;
      }
      continue;
    }

    if (dist <= 1.75 && armsReachClear(interior, npcFloor, openDoorIds, npc.x, npc.z, player.x, player.z)) {
      if ((npc.attackCooldown ?? 0) <= 0) {
        npc.attackKind = Math.random() < 0.5 ? 'jab' : 'cross';
        npc.attackDuration = 0.36;
        npc.attackTimer = 0.36;
        npc.attackHitTriggered = false;
        npc.attackCooldown = 1.05;
        events.push({ kind: 'swing', x: npc.x, y: player.y + 1.2, z: npc.z, intensity: 0.45 });
      }
      continue;
    }

    if (npc.onDuty) continue;

    // Pursue player across room while respecting walls & closed doors
    const speed = 3.2;
    let nx = npc.x + (dx / dist) * speed * safeDt;
    let nz = npc.z + (dz / dist) * speed * safeDt;
    const radius = 0.3;
    for (const wall of interior.walls) {
      if ((wall.floor ?? 0) !== npcFloor) continue;
      const res = resolveCircleAABB(nx, nz, radius, wall);
      if (res.hit) {
        nx += res.dx;
        nz += res.dz;
      }
    }
    for (const door of interior.doors ?? []) {
      if (door.floor !== npcFloor || openDoorIds.has(door.id)) continue;
      const doorBox: AABB =
        door.axis === 'x'
          ? { minX: door.coord - 0.14, maxX: door.coord + 0.14, minZ: door.min, maxZ: door.max, minY: 0, maxY: door.height }
          : { minX: door.min, maxX: door.max, minZ: door.coord - 0.14, maxZ: door.coord + 0.14, minY: 0, maxY: door.height };
      const res = resolveCircleAABB(nx, nz, radius, doorBox);
      if (res.hit) {
        nx += res.dx;
        nz += res.dz;
      }
    }
    for (const box of interior.colliders) {
      if ((box.floor ?? 0) !== npcFloor) continue;
      const res = resolveCircleAABB(nx, nz, radius, box);
      if (res.hit) {
        nx += res.dx;
        nz += res.dz;
      }
    }
    for (const obb of interior.propColliders) {
      if ((obb.floor ?? 0) !== npcFloor) continue;
      const res = resolveCircleOBB(nx, nz, radius, obb);
      if (res.hit) {
        nx += res.dx;
        nz += res.dz;
      }
    }
    npc.x = nx;
    npc.z = nz;
  }
}

export function stepCombatSystem(
  dt: number,
  params: {
    player: PlayerState;
    blockHeld: boolean;
    vehicles: VehicleState[];
    activeVehicle: VehicleState | null;
    trafficCars: TrafficCarState[];
    activeTrafficCount: number;
    pedestrians: PedestrianState[];
    activePedCount: number;
    boats?: BoatState[];
    propRegistry?: DestructiblePropRegistry | null;
    activeInterior?: InteriorDef | null;
    openDoorIds?: ReadonlySet<string>;
    dangerPulses?: PedestrianDangerPulse[];
  },
): CombatEvent[] {
  const safeDt = clamp(dt, 0.001, 0.05);
  const events: CombatEvent[] = [];
  const { player } = params;

  // 1. Update player combat timers
  if (player.hitFlashTimer > 0) player.hitFlashTimer = Math.max(0, player.hitFlashTimer - safeDt);
  if (player.hitFlinchTimer > 0) player.hitFlinchTimer = Math.max(0, player.hitFlinchTimer - safeDt);
  if (player.invulnTimer > 0) player.invulnTimer = Math.max(0, player.invulnTimer - safeDt);
  if (player.combatStanceTimer > 0) {
    player.combatStanceTimer = Math.max(0, player.combatStanceTimer - safeDt);
  }

  const canBlock =
    player.vehicleId === null &&
    player.hp > 0 &&
    player.koTimer <= 0 &&
    player.attackTimer <= 0 &&
    player.ragdollMode === 'normal' &&
    !player.rapierControlled;
  player.blocking = Boolean(params.blockHeld && canBlock);

  if (player.attackTimer > 0 && player.attackKind !== 'none') {
    player.attackTimer = Math.max(0, player.attackTimer - safeDt);
    const spec = ATTACK_SPECS[player.attackKind];
    const progress = player.attackDuration > 0 ? 1 - player.attackTimer / player.attackDuration : 1;
    if (!player.attackHitTriggered && progress >= spec.hitFraction) {
      player.attackHitTriggered = true;
      const currentFloor = params.activeInterior
        ? getFloorFromPlayerY(player.y, params.activeInterior)
        : 0;
      resolvePlayerMeleeStrike(
        player,
        spec,
        {
          pedestrians: params.pedestrians,
          activePedCount: params.activePedCount,
          vehicles: params.vehicles,
          trafficCars: params.trafficCars,
          activeTrafficCount: params.activeTrafficCount,
          boats: params.boats,
          propRegistry: params.propRegistry,
          interior: params.activeInterior,
          currentFloor,
          openDoorIds: params.openDoorIds,
        },
        events,
      );
    }
    if (player.attackTimer === 0) {
      player.attackKind = 'none';
      player.attackHitTriggered = false;
    }
  } else if (player.comboResetTimer > 0) {
    player.comboResetTimer = Math.max(0, player.comboResetTimer - safeDt);
    if (player.comboResetTimer === 0) player.comboStep = 0;
  }

  // 2. Indoor vs Outdoor combat resolution
  if (params.activeInterior) {
    const currentFloor = getFloorFromPlayerY(player.y, params.activeInterior);
    stepInteriorNpcCombat(
      params.activeInterior,
      player,
      currentFloor,
      safeDt,
      params.openDoorIds ?? new Set<string>(),
      events,
    );
    return events;
  }

  // 3. Apply collision damage to fleet vehicles, AI traffic cars, and struck street props
  for (let i = 0; i < params.vehicles.length; i++) {
    const v = params.vehicles[i];
    if (v.lastHitPropObb && params.propRegistry && v.lastCollisionImpact > 1.8) {
      const prop = params.propRegistry.byObb.get(v.lastHitPropObb);
      if (prop && !prop.broken) {
        const propDmg = computeVehicleCollisionDamage(v.lastCollisionImpact, 1200) * 1.45;
        damageDestructibleProp(
          prop,
          propDmg,
          -v.lastImpactNx,
          -v.lastImpactNz,
          events,
          params.activeVehicle === v,
        );
      }
    }
    if (v.lastCollisionImpact > 4.2 && !v.wrecked) {
      const hullDmg = computeVehicleCollisionDamage(v.lastCollisionImpact, v.mass);
      const isActive = params.activeVehicle === v;
      const { exploded } = damageVehicleState(v, hullDmg, events, isActive);
      if (isActive && v.lastCollisionImpact > 12) {
        damagePlayer(player, (v.lastCollisionImpact - 12) * 1.35, events);
      }
      if (exploded) {
        if (params.activeVehicle === v && player.vehicleId === v.id) {
          damagePlayer(player, 28, events, { ignoreInvuln: true });
        }
        triggerExplosionBlast(
          v.x,
          v.z,
          {
            player,
            vehicles: params.vehicles,
            trafficCars: params.trafficCars,
            pedestrians: params.pedestrians,
            boats: params.boats,
            propRegistry: params.propRegistry,
            excludeVehicle: v,
            dangerPulses: params.dangerPulses,
          },
          events,
        );
      }
    }
  }

  const tcLim = Math.min(params.trafficCars.length, params.activeTrafficCount);
  for (let i = 0; i < tcLim; i++) {
    const tc = params.trafficCars[i];
    if (tc.lastHitPropObb && params.propRegistry && tc.lastImpactSpeed > 1.8) {
      const prop = params.propRegistry.byObb.get(tc.lastHitPropObb);
      if (prop && !prop.broken) {
        const propDmg = computeVehicleCollisionDamage(tc.lastImpactSpeed, 1200) * 1.45;
        damageDestructibleProp(prop, propDmg, -tc.lastImpactNx, -tc.lastImpactNz, events, false);
      }
    }
    if (tc.lastImpactSpeed > 4.2 && !tc.wrecked) {
      const hullDmg = computeVehicleCollisionDamage(tc.lastImpactSpeed, tc.mass);
      const { exploded } = damageTrafficCarState(tc, hullDmg, events, false);
      if (exploded) {
        triggerExplosionBlast(
          tc.x,
          tc.z,
          {
            player,
            vehicles: params.vehicles,
            trafficCars: params.trafficCars,
            pedestrians: params.pedestrians,
            boats: params.boats,
            propRegistry: params.propRegistry,
            excludeTraffic: tc,
            dangerPulses: params.dangerPulses,
          },
          events,
        );
      }
    }
  }

  // 4. Car-hit damage on player on foot
  if (player.vehicleId === null && player.lastImpactSpeed > 4.5) {
    const carDmg = computePedestrianCarDamage(player.lastImpactSpeed);
    if (carDmg > 0) {
      damagePlayer(player, carDmg, events);
    }
  }

  // 5. Car-hit damage on pedestrians + hostile pedestrian fistfights
  const pedLim = Math.min(params.pedestrians.length, params.activePedCount);
  for (let i = 0; i < pedLim; i++) {
    const ped = params.pedestrians[i];
    if (ped.lastImpactSpeed > 5.0 && !ped.knockedOut) {
      const dmg = computePedestrianCarDamage(ped.lastImpactSpeed);
      if (dmg > 0) {
        const { justZeroed } = applyHealthDamage(ped, dmg);
        if (justZeroed) {
          ped.knockedOut = true;
          ped.koTimer = 16.0;
          ped.behaviorMode = 'stroll';
          events.push({
            kind: 'ko',
            hitMaterial: 'flesh',
            x: ped.x,
            y: ped.y + 1.0,
            z: ped.z,
            intensity: 0.75,
            cashReward: 15 + ((ped.id * 7) % 21),
            targetLabel: 'Sol Coast Local',
            targetHp: 0,
            targetMaxHp: ped.maxHp,
            targetKind: 'person',
            targetDead: true,
          });
        } else if (ped.behaviorMode !== 'fight') {
          ped.behaviorMode = 'flee';
          ped.behaviorTimer = 4.5;
        }
      }
    }
    stepHostilePedCombat(ped, player, safeDt, events);
  }

  // 6. Tick prop timers (hit tilt & fire hydrant geyser)
  if (params.propRegistry) {
    for (let i = 0; i < params.propRegistry.props.length; i++) {
      const prop = params.propRegistry.props[i];
      if (prop.hitTiltTimer > 0) prop.hitTiltTimer = Math.max(0, prop.hitTiltTimer - safeDt);
      if (prop.geyserTimer > 0) prop.geyserTimer = Math.max(0, prop.geyserTimer - safeDt);
    }
  }

  return events;
}
