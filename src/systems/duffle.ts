import { ESTATE_LOOT_BY_ID, FENCE_PAYOUT_RATE, type EstateLootItem } from '../world/cityData';

/**
 * Duffle-bag burglary loop for Palmetto Estates loot.
 *
 * Stealing an item hides it in the world and adds it to the carried duffle.
 * The duffle stays worn (visible on the player) until the fence buys it
 * (Marlowe pays FENCE_PAYOUT_RATE of face value) — or until the player is
 * knocked out, at which point the goods are dropped and return to the houses.
 */
export interface DuffleState {
  /** Loot ids currently carried in the duffle (in steal order). */
  carriedIds: string[];
  /** Every loot id ever taken and not yet returned (carried or already sold). */
  takenIds: Set<string>;
}

export function createDuffleState(): DuffleState {
  return { carriedIds: [], takenIds: new Set<string>() };
}

export function duffleFaceValue(state: DuffleState): number {
  let total = 0;
  for (const id of state.carriedIds) {
    const item = ESTATE_LOOT_BY_ID.get(id);
    if (item) total += item.value;
  }
  return total;
}

/** Cash Marlowe pays for the current duffle contents. */
export function dufflePayout(state: DuffleState): number {
  return Math.floor(duffleFaceValue(state) * FENCE_PAYOUT_RATE);
}

/**
 * Steal one loot item into the duffle. Returns the item, or null when it was
 * already taken (sold loot never respawns; carried loot is already with you).
 */
export function stealEstateLoot(state: DuffleState, item: EstateLootItem): EstateLootItem | null {
  if (state.takenIds.has(item.id)) return null;
  state.takenIds.add(item.id);
  state.carriedIds.push(item.id);
  return item;
}

/** Sell everything carried to the fence. Returns cash paid (0 when empty). */
export function sellDuffleToFence(state: DuffleState): number {
  const payout = dufflePayout(state);
  state.carriedIds.length = 0;
  return payout;
}

/**
 * Knocked-out drop: carried goods return to their houses (meshes restored by
 * the caller). Returns the returned item ids. Sold loot stays gone forever.
 */
export function dropDuffleOnDowned(state: DuffleState): string[] {
  const returned = [...state.carriedIds];
  for (const id of returned) state.takenIds.delete(id);
  state.carriedIds.length = 0;
  return returned;
}

/** Restore save data (already validated against ESTATE_LOOT ids). */
export function restoreDuffleState(
  state: DuffleState,
  takenIds: readonly string[],
  carriedIds: readonly string[],
): void {
  state.takenIds = new Set(takenIds);
  state.carriedIds = carriedIds.filter((id) => state.takenIds.has(id) && ESTATE_LOOT_BY_ID.has(id));
}
