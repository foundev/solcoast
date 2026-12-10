/**
 * Locked-bike theft: rack-parked bicycles cannot simply be mounted.
 * The player channels a lockpick (staying close to the bike) for a
 * duration that shrinks with better purchased tools, then rides away.
 */

export interface LockpickTier {
  id: string;
  name: string;
  /** Price to buy this tier (0 = the free starting "tier"). */
  price: number;
  /** Seconds a theft channel takes with this tier. */
  stealSec: number;
}

export const LOCKPICK_TIERS: LockpickTier[] = [
  { id: 'hands', name: 'Bare Hands', price: 0, stealSec: 6 },
  { id: 'basic', name: 'Basic Lockpick Set', price: 450, stealSec: 3 },
  { id: 'pro', name: 'Pro Torque Tool', price: 1800, stealSec: 1.2 },
];

/**
 * Theft is cancelled once the player strays farther than this from the bike.
 * Must exceed the prompt radius (4.2m in main): pressing E the moment the
 * prompt appears must never instantly cancel on distance alone.
 */
export const THEFT_CANCEL_DIST = 4.5;

export function clampLockpickTier(tier: number): number {
  if (!Number.isFinite(tier)) return 0;
  return Math.min(LOCKPICK_TIERS.length - 1, Math.max(0, Math.floor(tier)));
}

export function lockpickTierAt(tier: number): LockpickTier {
  return LOCKPICK_TIERS[clampLockpickTier(tier)];
}

export function stealDurationSec(tier: number): number {
  return lockpickTierAt(tier).stealSec;
}

/** Next purchasable tier above `tier`, or null at the top tier. */
export function nextLockpickTier(tier: number): LockpickTier | null {
  const next = LOCKPICK_TIERS[clampLockpickTier(tier) + 1];
  return next ?? null;
}

export interface LockpickPurchase {
  ok: boolean;
  /** Cash actually spent (0 when declined). */
  cost: number;
  /** Resulting tier (unchanged when declined). */
  tier: number;
  message: string;
}

export function purchaseLockpick(cash: number, tier: number): LockpickPurchase {
  const current = clampLockpickTier(tier);
  const next = nextLockpickTier(current);
  if (!next) {
    return {
      ok: false,
      cost: 0,
      tier: current,
      message: `You already own the ${lockpickTierAt(current).name} — bike locks fear you.`,
    };
  }
  if (cash < next.price) {
    return {
      ok: false,
      cost: 0,
      tier: current,
      message: `${next.name} costs $${next.price} — earn more cash first!`,
    };
  }
  return {
    ok: true,
    cost: next.price,
    tier: current + 1,
    message: `Bought ${next.name} (-$${next.price}) — bikes now pop in ${next.stealSec}s!`,
  };
}

export interface TheftChannel {
  vehicleId: string;
  elapsed: number;
  duration: number;
}

export function startTheft(vehicleId: string, tier: number): TheftChannel {
  return { vehicleId, elapsed: 0, duration: stealDurationSec(tier) };
}

export type TheftStep = 'progress' | 'complete' | 'cancelled';

/**
 * Advance a theft channel by dt seconds. Completes once elapsed reaches
 * the duration; cancels when the player is farther than THEFT_CANCEL_DIST
 * from the bike.
 */
export function stepTheft(channel: TheftChannel, dt: number, distToBike: number): TheftStep {
  if (distToBike > THEFT_CANCEL_DIST) return 'cancelled';
  channel.elapsed += Math.max(0, dt);
  return channel.elapsed >= channel.duration ? 'complete' : 'progress';
}

export function theftProgress01(channel: TheftChannel): number {
  if (channel.duration <= 0) return 1;
  return Math.min(1, Math.max(0, channel.elapsed / channel.duration));
}
