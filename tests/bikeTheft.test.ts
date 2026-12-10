import { describe, expect, it } from 'vitest';
import {
  LOCKPICK_TIERS,
  clampLockpickTier,
  nextLockpickTier,
  purchaseLockpick,
  startTheft,
  stealDurationSec,
  stepTheft,
  theftProgress01,
} from '../src/systems/bikeTheft';
import { parseAndValidateSaveData, serializeWorldState } from '../src/systems/persistence';
import { MissionManager } from '../src/systems/missions';
import { createInitialPlayerState } from '../src/entities/player';
import { createVehicleConfigForModel, createVehicleState } from '../src/entities/vehicle';

describe('bike theft lockpick tiers', () => {
  it('tiers get faster and pricier; top tier has no next', () => {
    expect(LOCKPICK_TIERS.map((t) => t.stealSec)).toEqual([6, 3, 1.2]);
    expect(LOCKPICK_TIERS.map((t) => t.price)).toEqual([0, 450, 1800]);
    expect(nextLockpickTier(0)?.id).toBe('basic');
    expect(nextLockpickTier(1)?.id).toBe('pro');
    expect(nextLockpickTier(2)).toBeNull();
    expect(stealDurationSec(0)).toBe(6);
    expect(stealDurationSec(2)).toBe(1.2);
    expect(clampLockpickTier(-3)).toBe(0);
    expect(clampLockpickTier(99)).toBe(2);
    expect(clampLockpickTier(1.9)).toBe(1);
    expect(clampLockpickTier(Number.NaN)).toBe(0);
  });

  it('purchase spends only on success and reports why not', () => {
    const broke = purchaseLockpick(449, 0);
    expect(broke.ok).toBe(false);
    expect(broke.cost).toBe(0);
    expect(broke.tier).toBe(0);

    const exact = purchaseLockpick(450, 0);
    expect(exact.ok).toBe(true);
    expect(exact.cost).toBe(450);
    expect(exact.tier).toBe(1);

    const pro = purchaseLockpick(5000, 1);
    expect(pro.ok).toBe(true);
    expect(pro.cost).toBe(1800);
    expect(pro.tier).toBe(2);

    const maxed = purchaseLockpick(99999, 2);
    expect(maxed.ok).toBe(false);
    expect(maxed.cost).toBe(0);
    expect(maxed.tier).toBe(2);
  });
});

describe('bike theft channel', () => {
  it('completes only after the full duration spent close to the bike', () => {
    const ch = startTheft('bike-3', 0);
    expect(ch.duration).toBe(6);
    for (let i = 0; i < 59; i++) expect(stepTheft(ch, 0.1, 1.2)).toBe('progress');
    expect(theftProgress01(ch)).toBeLessThan(1);
    // Completes on the 60th tick (one tick of float slack allowed).
    let outcome = stepTheft(ch, 0.1, 1.2);
    if (outcome === 'progress') outcome = stepTheft(ch, 0.1, 1.2);
    expect(outcome).toBe('complete');
    expect(theftProgress01(ch)).toBe(1);
  });

  it('tool tiers shorten the channel proportionally', () => {
    const pro = startTheft('bike-1', 2);
    let steps = 0;
    while (stepTheft(pro, 0.1, 1) === 'progress' && steps < 100) steps++;
    expect(steps).toBe(11); // 1.2s at 0.1s ticks, completes on the 12th
    expect(pro.elapsed).toBeCloseTo(1.2, 5);
  });

  it('cancels when the player walks away, without banking time', () => {
    const ch = startTheft('bike-2', 1);
    expect(stepTheft(ch, 1, 1)).toBe('progress');
    const before = ch.elapsed;
    expect(stepTheft(ch, 1, 5)).toBe('cancelled');
    expect(ch.elapsed).toBe(before);
    // At the prompt's outer edge (4.2m) the channel must still progress:
    // pressing E the moment the prompt appears never self-cancels.
    expect(stepTheft(ch, 0.25, 4.2)).toBe('progress');
    expect(stepTheft(ch, 0.25, 4.5)).toBe('progress');
  });
});

describe('locked rack bikes', () => {
  it('configs marked locked produce locked vehicle states', () => {
    const cfg = createVehicleConfigForModel('bike-x', 'bike_cruiser', 0, 0, 0);
    expect(createVehicleState(cfg).locked).toBe(false);
    cfg.locked = true;
    expect(createVehicleState(cfg).locked).toBe(true);
    const car = createVehicleConfigForModel('car-x', 'suv', 0, 0, 0);
    expect(createVehicleState(car).locked).toBe(false);
  });
});

describe('lockpick tier persistence', () => {
  const makeSave = (lockpickTier?: number) =>
    serializeWorldState({
      cash: 1500,
      timeOfDayHours: 14,
      player: createInitialPlayerState(null),
      vehicles: [],
      missions: new MissionManager(),
      discoveredDistricts: new Set(['ocean-drive']),
      lockpickTier,
    });

  it('round-trips the owned tier', () => {
    const parsed = parseAndValidateSaveData(JSON.stringify(makeSave(2)));
    expect(parsed?.lockpickTier).toBe(2);
    const parsed1 = parseAndValidateSaveData(JSON.stringify(makeSave(1)));
    expect(parsed1?.lockpickTier).toBe(1);
  });

  it('omits tier 0 and tolerates old saves without the field', () => {
    expect(makeSave(0).lockpickTier).toBeUndefined();
    expect(makeSave(undefined).lockpickTier).toBeUndefined();
    const legacy = { ...makeSave(1) };
    delete (legacy as { lockpickTier?: number }).lockpickTier;
    expect(parseAndValidateSaveData(JSON.stringify(legacy))?.lockpickTier).toBeUndefined();
  });

  it('clamps out-of-range tiers and survives garbage types', () => {
    const raw = makeSave(1);
    const clamped = parseAndValidateSaveData(JSON.stringify({ ...raw, lockpickTier: 99 }));
    expect(clamped?.lockpickTier).toBe(2);
    const garbage = parseAndValidateSaveData(JSON.stringify({ ...raw, lockpickTier: 'pro' }));
    expect(garbage).not.toBeNull();
    expect(garbage?.lockpickTier).toBeUndefined();
  });
});
