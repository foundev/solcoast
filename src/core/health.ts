import type { BoatKind as BoatModelKind } from '../art/boats';
import type { VehicleKind as CarModelKind } from '../art/vehicles';

export const PLAYER_MAX_HP = 100;
export const PED_MAX_HP = 100;
export const SECURITY_MAX_HP = 150;

export const VEHICLE_MAX_HP_TABLE: Record<CarModelKind, number> = {
  ferrari: 125,
  spyder: 120,
  gt: 150,
  jdm: 135,
  coupe: 145,
  ev: 160,
  taxi: 165,
  suv: 240,
  yardtruck: 340,
  bike_cruiser: 90,
  bike_road: 110,
  bike_beach: 95,
};

export const BOAT_MAX_HP_TABLE: Record<BoatModelKind, number> = {
  motorboat: 180,
  speedboat: 200,
  watertaxi: 240,
  sailboat: 260,
  cruiser: 380,
  cruiseship: 5000,
  containership: 6000,
};

export type DestructiblePropKind =
  | 'hydrant'
  | 'bollard'
  | 'lounger'
  | 'cafe'
  | 'bench'
  | 'planter';

export const PROP_MAX_HP_TABLE: Record<DestructiblePropKind, number> = {
  hydrant: 40,
  bollard: 50,
  lounger: 30,
  cafe: 35,
  bench: 60,
  planter: 80,
};

export type HumanAttackKind = 'none' | 'jab' | 'cross' | 'hook' | 'heavy';

export interface HasHealth {
  hp: number;
  maxHp: number;
}

/**
 * Applies non-negative damage to any model with hit points, clamping to [0, maxHp].
 * Returns applied damage and whether HP transitioned from > 0 to 0 on this hit.
 */
export function applyHealthDamage(
  entity: HasHealth,
  amount: number,
): { applied: number; justZeroed: boolean } {
  if (!Number.isFinite(amount) || amount <= 0 || entity.hp <= 0) {
    return { applied: 0, justZeroed: false };
  }
  const prev = entity.hp;
  const next = Math.max(0, prev - amount);
  entity.hp = next;
  return {
    applied: prev - next,
    justZeroed: prev > 0 && next === 0,
  };
}

/** Restores hit points up to maxHp, returning actual amount healed. */
export function healHealth(entity: HasHealth, amount: number): number {
  if (!Number.isFinite(amount) || amount <= 0 || entity.hp >= entity.maxHp) {
    return 0;
  }
  const prev = entity.hp;
  entity.hp = Math.min(entity.maxHp, prev + amount);
  return entity.hp - prev;
}

/** Converts a vehicle collision closing speed (m/s) into hull HP damage. */
export function computeVehicleCollisionDamage(impactSpeed: number, mass = 1550): number {
  if (!Number.isFinite(impactSpeed) || impactSpeed <= 4.2) return 0;
  const massFactor = Math.min(1.3, Math.max(0.55, 1600 / Math.max(800, mass)));
  return (impactSpeed - 4.2) * 2.4 * massFactor;
}

/** Converts a vehicle-vs-human impact speed (m/s) into human HP damage. */
export function computePedestrianCarDamage(impactSpeed: number): number {
  if (!Number.isFinite(impactSpeed) || impactSpeed <= 5.0) return 0;
  return (impactSpeed - 5.0) * 3.8;
}
