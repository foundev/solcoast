import type { PlayerState } from '../entities/player';
import type { VehicleState } from '../entities/vehicle';
import { ALL_DISTRICT_IDS, ESTATE_LOOT } from '../world/cityData';
import type { DistrictId } from '../world/types';
import { MISSIONS, type MissionManager } from './missions';
import { VALID_CASH_STASH_IDS, VALID_STUNT_RAMP_IDS } from './worldActivities';

export const SAVE_STORAGE_KEY = 'solcoast_world_save_v1';
export const SAVE_VERSION = 1;
export const MAX_SAVE_LENGTH = 256 * 1024;

const VALID_DISTRICT_SET = new Set<string>(ALL_DISTRICT_IDS);
const VALID_MISSION_SET = new Set<string>(MISSIONS.map((m) => m.id));
const VALID_STASH_SET = new Set<string>(VALID_CASH_STASH_IDS);
const VALID_RAMP_SET = new Set<string>(VALID_STUNT_RAMP_IDS);
const VALID_ESTATE_LOOT_SET = new Set<string>(ESTATE_LOOT.map((i) => i.id));
export const VALID_HOTEL_KEYCARDS = ['hotel-suite-201', 'hotel-penthouse'] as const;
const VALID_KEYCARD_SET = new Set<string>(VALID_HOTEL_KEYCARDS);
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const WORLD_MIN_X = -1140;
const WORLD_MAX_X = 650;
const WORLD_MIN_Z = -1450;
const WORLD_MAX_Z = 340;
const MAX_CASH = 1_000_000_000;
const MAX_DISTANCE = 100_000_000;
const MAX_VEHICLES = 64;
const MAX_KEYCARDS = 32;

export interface SavedVehicle {
  id: string;
  x: number;
  z: number;
  yaw: number;
  paintIndex: number;
  odometerMeters: number;
  hp?: number;
  /** Junkyard junker flag (no roadside repair); omitted when false. */
  junker?: boolean;
}

export interface WorldSaveData {
  version: number;
  savedAt: string;
  cash: number;
  timeOfDayHours: number;
  player: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    vehicleId: string | null;
    walkedMeters: number;
    hp?: number;
  };
  vehicles: SavedVehicle[];
  completedMissions: string[];
  bestTimes: Record<string, number>;
  discoveredDistricts: DistrictId[];
  hotelKeycards?: string[];
  collectedStashes?: string[];
  completedRamps?: string[];
  /** Owned lockpick tool tier index (0 = bare hands, omitted when 0). */
  lockpickTier?: number;
  /** Estate loot ids taken from mansions (carried in duffle or already sold). */
  stolenEstateLoot?: string[];
  /** Estate loot ids currently in the duffle (subset of stolenEstateLoot). */
  duffleLoot?: string[];
  /** Index-aligned alarm states per estate lot ('armed'|'disabled'|'tripped'|'off'|null). */
  estateAlarms?: (string | null)[];
  /** Index-aligned flags: alarm code for that lot has been found written down in the house. */
  estateKnownCodes?: boolean[];
  /** Days gone by, which sets what is on at the arena (omitted on the first day). */
  arenaDay?: number;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asFiniteNumber(value: unknown, min: number, max: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  if (value < min || value > max) return Math.min(max, Math.max(min, value));
  return value;
}

function asSafeId(value: unknown): string | null {
  if (typeof value !== 'string' || !SAFE_ID_RE.test(value) || FORBIDDEN_KEYS.has(value)) {
    return null;
  }
  return value;
}

export function serializeWorldState(params: {
  cash: number;
  timeOfDayHours: number;
  player: PlayerState;
  vehicles: VehicleState[];
  missions: MissionManager;
  discoveredDistricts: Set<DistrictId>;
  hotelKeycards?: Set<string>;
  collectedStashes?: Set<string>;
  completedRamps?: Set<string>;
  lockpickTier?: number;
  stolenEstateLoot?: readonly string[];
  duffleLoot?: readonly string[];
  estateAlarms?: readonly (string | null)[];
  estateKnownCodes?: readonly boolean[];
  arenaDay?: number;
}): WorldSaveData {
  const bestTimes: Record<string, number> = {};
  for (const [key, val] of Object.entries(params.missions.bestTimes)) {
    if (!FORBIDDEN_KEYS.has(key) && typeof val === 'number' && Number.isFinite(val) && val > 0) {
      bestTimes[key] = val;
    }
  }

  return {
    version: SAVE_VERSION,
    savedAt: new Date().toISOString(),
    cash: params.cash,
    timeOfDayHours: Number(params.timeOfDayHours.toFixed(3)),
    player: {
      x: Number(params.player.x.toFixed(2)),
      y: Number(params.player.y.toFixed(2)),
      z: Number(params.player.z.toFixed(2)),
      yaw: Number(params.player.yaw.toFixed(4)),
      vehicleId: params.player.vehicleId,
      walkedMeters: Number(params.player.walkedMeters.toFixed(1)),
      hp: Number(params.player.hp.toFixed(1)),
    },
    vehicles: params.vehicles.map((v) => ({
      id: v.id,
      x: Number(v.x.toFixed(2)),
      z: Number(v.z.toFixed(2)),
      yaw: Number(v.yaw.toFixed(4)),
      paintIndex: v.paintIndex,
      odometerMeters: Number(v.odometerMeters.toFixed(1)),
      hp: Number(v.hp.toFixed(1)),
      ...(v.junker ? { junker: true } : {}),
    })),
    completedMissions: Array.from(params.missions.completedIds),
    bestTimes,
    discoveredDistricts: Array.from(params.discoveredDistricts),
    hotelKeycards: params.hotelKeycards ? Array.from(params.hotelKeycards) : [],
    collectedStashes: params.collectedStashes ? Array.from(params.collectedStashes) : [],
    completedRamps: params.completedRamps ? Array.from(params.completedRamps) : [],
    ...(params.lockpickTier !== undefined &&
    Number.isFinite(params.lockpickTier) &&
    Math.floor(params.lockpickTier) > 0
      ? { lockpickTier: Math.min(2, Math.floor(params.lockpickTier)) }
      : {}),
    stolenEstateLoot: params.stolenEstateLoot ? [...params.stolenEstateLoot] : [],
    duffleLoot: params.duffleLoot ? [...params.duffleLoot] : [],
    estateAlarms: params.estateAlarms ? [...params.estateAlarms] : [],
    estateKnownCodes: params.estateKnownCodes ? [...params.estateKnownCodes] : [],
    ...(params.arenaDay ? { arenaDay: Math.max(0, Math.trunc(params.arenaDay)) % 7000 } : {}),
  };
}

/**
 * Strictly parses and validates untrusted save JSON (e.g. from localStorage),
 * guarding against prototype pollution, NaN/Infinity physics corruption,
 * out-of-bounds indices, and malformed/injected fields.
 */
export function parseAndValidateSaveData(raw: string): WorldSaveData | null {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_SAVE_LENGTH) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }

  if (!isPlainRecord(parsed) || parsed.version !== SAVE_VERSION) {
    return null;
  }

  const cash = asFiniteNumber(parsed.cash, 0, MAX_CASH);
  if (cash === null) return null;

  if (typeof parsed.timeOfDayHours !== 'number' || !Number.isFinite(parsed.timeOfDayHours)) {
    return null;
  }
  const timeOfDayHours = ((parsed.timeOfDayHours % 24) + 24) % 24;

  if (!isPlainRecord(parsed.player)) return null;
  const px = asFiniteNumber(parsed.player.x, WORLD_MIN_X, WORLD_MAX_X);
  const py = asFiniteNumber(parsed.player.y, -20, 120);
  const pz = asFiniteNumber(parsed.player.z, WORLD_MIN_Z, WORLD_MAX_Z);
  const pyaw = asFiniteNumber(parsed.player.yaw, -1000, 1000);
  const walkedMeters = asFiniteNumber(parsed.player.walkedMeters, 0, MAX_DISTANCE);
  const playerHp = asFiniteNumber(parsed.player.hp, 0, 1000);
  if (px === null || py === null || pz === null || pyaw === null || walkedMeters === null) {
    return null;
  }

  let vehicleId: string | null = null;
  if (parsed.player.vehicleId !== null && parsed.player.vehicleId !== undefined) {
    const safeVid = asSafeId(parsed.player.vehicleId);
    if (safeVid === null) return null;
    vehicleId = safeVid;
  }

  if (!Array.isArray(parsed.vehicles)) return null;
  const vehicles: SavedVehicle[] = [];
  for (const item of parsed.vehicles.slice(0, MAX_VEHICLES)) {
    if (!isPlainRecord(item)) continue;
    const id = asSafeId(item.id);
    const vx = asFiniteNumber(item.x, WORLD_MIN_X, WORLD_MAX_X);
    const vz = asFiniteNumber(item.z, WORLD_MIN_Z, WORLD_MAX_Z);
    const vyaw = asFiniteNumber(item.yaw, -1000, 1000);
    const paintRaw = asFiniteNumber(item.paintIndex, 0, 1000);
    const odo = asFiniteNumber(item.odometerMeters, 0, MAX_DISTANCE);
    const vHp = asFiniteNumber(item.hp, 0, 5000);
    if (id === null || vx === null || vz === null || vyaw === null || paintRaw === null || odo === null) {
      continue;
    }
    const savedVeh: SavedVehicle = {
      id,
      x: vx,
      z: vz,
      yaw: vyaw,
      paintIndex: Math.floor(paintRaw),
      odometerMeters: odo,
    };
    if (vHp !== null) {
      savedVeh.hp = vHp;
    }
    if (item.junker === true) {
      savedVeh.junker = true;
    }
    vehicles.push(savedVeh);
  }

  const completedMissions: string[] = [];
  if (Array.isArray(parsed.completedMissions)) {
    const seen = new Set<string>();
    for (const id of parsed.completedMissions) {
      if (typeof id === 'string' && VALID_MISSION_SET.has(id) && !seen.has(id)) {
        seen.add(id);
        completedMissions.push(id);
      }
    }
  }

  const bestTimes: Record<string, number> = Object.create(null);
  if (isPlainRecord(parsed.bestTimes)) {
    for (const key of Object.keys(parsed.bestTimes)) {
      if (FORBIDDEN_KEYS.has(key) || !VALID_MISSION_SET.has(key)) continue;
      const val = parsed.bestTimes[key];
      if (typeof val === 'number' && Number.isFinite(val) && val > 0 && val <= 86400) {
        bestTimes[key] = Number(val.toFixed(1));
      }
    }
  }

  const discoveredDistricts: DistrictId[] = [];
  if (Array.isArray(parsed.discoveredDistricts)) {
    const seen = new Set<string>();
    for (const d of parsed.discoveredDistricts) {
      if (typeof d === 'string' && VALID_DISTRICT_SET.has(d) && !seen.has(d)) {
        seen.add(d);
        discoveredDistricts.push(d as DistrictId);
      }
    }
  }

  const hotelKeycards: string[] = [];
  if (Array.isArray(parsed.hotelKeycards)) {
    const seen = new Set<string>();
    for (const k of parsed.hotelKeycards.slice(0, MAX_KEYCARDS)) {
      if (typeof k === 'string' && VALID_KEYCARD_SET.has(k) && !seen.has(k)) {
        seen.add(k);
        hotelKeycards.push(k);
      }
    }
  }

  const collectedStashes: string[] = [];
  if (Array.isArray(parsed.collectedStashes)) {
    const seen = new Set<string>();
    for (const s of parsed.collectedStashes.slice(0, 64)) {
      if (typeof s === 'string' && VALID_STASH_SET.has(s) && !seen.has(s)) {
        seen.add(s);
        collectedStashes.push(s);
      }
    }
  }

  const completedRamps: string[] = [];
  if (Array.isArray(parsed.completedRamps)) {
    const seen = new Set<string>();
    for (const r of parsed.completedRamps.slice(0, 64)) {
      if (typeof r === 'string' && VALID_RAMP_SET.has(r) && !seen.has(r)) {
        seen.add(r);
        completedRamps.push(r);
      }
    }
  }

  const parseLootIds = (value: unknown): string[] => {
    const out: string[] = [];
    if (!Array.isArray(value)) return out;
    const seen = new Set<string>();
    for (const s of value.slice(0, 256)) {
      if (typeof s !== 'string' || !VALID_ESTATE_LOOT_SET.has(s) || seen.has(s)) continue;
      seen.add(s);
      out.push(s);
    }
    return out;
  };
  const parseEstateAlarms = (value: unknown): (string | null)[] => {
    const valid = new Set(['armed', 'disabled', 'tripped', 'off']);
    if (!Array.isArray(value)) return [];
    return value.slice(0, 18).map((v) => (typeof v === 'string' && valid.has(v) ? v : null));
  };
  const parseKnownCodes = (value: unknown): boolean[] => {
    if (!Array.isArray(value)) return [];
    return value.slice(0, 18).map((v) => v === true);
  };
  const estateAlarms = parseEstateAlarms(parsed.estateAlarms);
  const estateKnownCodes = parseKnownCodes(parsed.estateKnownCodes);

  const stolenEstateLoot = parseLootIds(parsed.stolenEstateLoot);
  const stolenSet = new Set(stolenEstateLoot);
  const duffleLoot = parseLootIds(parsed.duffleLoot).filter((id) => stolenSet.has(id));

  const savedAt =
    typeof parsed.savedAt === 'string' && parsed.savedAt.length <= 64 ? parsed.savedAt : '';

  const playerSave: WorldSaveData['player'] = {
    x: px,
    y: py,
    z: pz,
    yaw: pyaw,
    vehicleId,
    walkedMeters,
  };
  if (playerHp !== null) {
    playerSave.hp = playerHp;
  }

  const arenaDay = Math.floor(asFiniteNumber(parsed.arenaDay, 0, 7000) ?? 0);
  const lockpickTierRaw = asFiniteNumber(parsed.lockpickTier, 0, 2);
  const lockpickTier = lockpickTierRaw === null ? undefined : Math.floor(lockpickTierRaw);

  return {
    version: SAVE_VERSION,
    savedAt,
    cash,
    timeOfDayHours,
    player: playerSave,
    vehicles,
    completedMissions,
    bestTimes,
    discoveredDistricts,
    hotelKeycards,
    collectedStashes,
    completedRamps,
    ...(lockpickTier !== undefined && lockpickTier > 0 ? { lockpickTier } : {}),
    stolenEstateLoot,
    duffleLoot,
    estateAlarms,
    estateKnownCodes,
    ...(arenaDay > 0 ? { arenaDay } : {}),
  };
}

export function saveWorld(data: WorldSaveData, storage?: StorageLike): boolean {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
  if (!store) return false;
  try {
    store.setItem(SAVE_STORAGE_KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

export function loadWorld(storage?: StorageLike): WorldSaveData | null {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
  if (!store) return null;
  try {
    const raw = store.getItem(SAVE_STORAGE_KEY);
    if (!raw) return null;
    return parseAndValidateSaveData(raw);
  } catch {
    return null;
  }
}

export function clearWorldSave(storage?: StorageLike): void {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
  store?.removeItem(SAVE_STORAGE_KEY);
}

export function computePlayerRank(cash: number, completedCount: number): string {
  if (completedCount >= 6 || cash >= 16000) return 'SOL COAST LEGEND';
  if (completedCount >= 4 || cash >= 10000) return 'NEON KINGPIN';
  if (completedCount >= 2 || cash >= 5000) return 'MIAMI DRIVER';
  return 'COASTAL CRUISER';
}
