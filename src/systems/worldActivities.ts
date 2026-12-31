import * as THREE from 'three';
import { clamp, distXZ } from '../core/math';
import { speedToMph, type VehicleState } from '../entities/vehicle';
import { type PropKind, drawProp } from '../art/props';
import { drawRamp, drawResprayDoor, drawResprayGarage, drawResprayGear, drawSpeedCamera } from '../art/roadside';
import { model } from '../art/surfaces';
import {
  RESPRAY_DOOR_HEIGHT,
  RESPRAY_GARAGE_DEPTH,
  RESPRAY_GARAGES,
  STUNT_RAMPS,
  type StuntRampSpec,
  getGroundHeight,
} from '../world/cityData';
import type { DistrictId } from '../world/types';

export interface CashStashSpec {
  id: string;
  label: string;
  district: DistrictId;
  x: number;
  z: number;
  rewardCash: number;
}

export interface ResprayBaySpec {
  id: string;
  name: string;
  district: DistrictId;
  x: number;
  z: number;
  /** Garage entry facing (same yaw convention as stunt ramps; 0 = north). */
  yaw: number;
  cost: number;
}

export interface SpeedTrapSpec {
  id: string;
  name: string;
  district: DistrictId;
  x: number;
  z: number;
  /** Where the camera pole stands, east and south of the trap: always beside the road, never on it. */
  camera: readonly [number, number];
  targetMph: number;
  rewardCash: number;
}

export type WorldStationKind = 'atm' | 'hoops' | 'kiosk' | 'ferry' | 'tools';

export interface WorldStationSpec {
  id: string;
  kind: WorldStationKind;
  label: string;
  prompt: string;
  x: number;
  z: number;
  cost: number;
  ferryDest?: { x: number; z: number; yaw: number; destName: string };
}

export const CASH_STASHES: CashStashSpec[] = [
  { id: 'stash-south-pier', label: 'South Pier Smuggler Case', district: 'south-pier', x: 268, z: 163, rewardCash: 1000 },
  { id: 'stash-starlight-heli', label: 'Starlight Key Helipad Drop', district: 'starlight-key', x: 326, z: -384, rewardCash: 1500 },
  { id: 'stash-port-sol', label: 'Port Sol Container Cache', district: 'port-sol', x: -468, z: 274, rewardCash: 1200 },
  { id: 'stash-bayview-park', label: 'Bayview Observatory Stash', district: 'bayview-heights', x: -155, z: -695, rewardCash: 1250 },
  { id: 'stash-everglade-plaza', label: 'Everglade Stunt Yard Case', district: 'everglade-edge', x: -682, z: -268, rewardCash: 1100 },
  { id: 'stash-sunset-hills', label: 'Sunset Ridge Overlook Drop', district: 'sunset-hills', x: -530, z: -470, rewardCash: 1000 },
  { id: 'stash-grove-park', label: 'Botanical Park Briefcase', district: 'coconut-grove', x: -515, z: -65, rewardCash: 900 },
  { id: 'stash-coral-park', label: 'Coral Courts Courtside Bag', district: 'coral-heights', x: -324, z: 42, rewardCash: 850 },
  { id: 'stash-palm-plaza', label: 'Palm Plaza Fountain Case', district: 'palm-plaza', x: 38, z: 38, rewardCash: 800 },
  { id: 'stash-beach-dunes', label: 'Sol Beach Dune Stash', district: 'sol-beach', x: 186, z: -82, rewardCash: 950 },
  { id: 'stash-keysol-cove', label: 'Key Sol East Point Case', district: 'key-sol', x: 344, z: -200, rewardCash: 1200 },
  { id: 'stash-marina-dock', label: 'Marina Cove Slip Drop', district: 'marina-cove', x: -75, z: 232, rewardCash: 950 },
  { id: 'stash-wynwood-alley', label: 'Wynwood Mural Cache', district: 'wynwood-arts', x: -245, z: -335, rewardCash: 1000 },
  { id: 'stash-north-highlands', label: 'North Bay Bluff Case', district: 'north-highlands', x: 146, z: -470, rewardCash: 1150 },
  { id: 'stash-emerald-casino', label: 'Emerald Cay High-Roller Case', district: 'emerald-cay', x: 534, z: -200, rewardCash: 1600 },
  { id: 'stash-emerald-east', label: 'Emerald Cay Lagoon Drop', district: 'emerald-cay', x: 604, z: -152, rewardCash: 1400 },
  { id: 'stash-airfield-north', label: 'Airfield Runway North Stash', district: 'sol-airfield', x: -1022, z: -600, rewardCash: 1500 },
  { id: 'stash-airfield-hangar', label: 'Airfield Hangar Apron Case', district: 'sol-airfield', x: -826, z: -404, rewardCash: 1350 },
  { id: 'stash-precinct-plaza', label: 'Civic Plaza Evidence Case', district: 'midtown-medical', x: -255, z: -155, rewardCash: 1100 },
  { id: 'stash-starlight-studio', label: 'Starlight Studio Backlot Drop', district: 'starlight-key', x: 325, z: -420, rewardCash: 1300 },
  { id: 'stash-ocean-gym', label: 'South Beach Boardwalk Stash', district: 'ocean-drive', x: 158, z: 115, rewardCash: 950 },
  { id: 'stash-palmetto-north', label: 'Palmetto North Overlook Case', district: 'everglade-edge', x: -720, z: -610, rewardCash: 1200 },
  { id: 'stash-pelican-reef', label: 'Pelican Reef Lighthouse Cache', district: 'pelican-cay', x: 534, z: -380, rewardCash: 1650 },
];

const RESPRAY_BAY_NAMES: Record<string, string> = {
  'bay-sol-customs': 'Sol Coast Customs Bay',
  'bay-port-sol': 'Port Sol Harbor Garage',
  'bay-downtown': 'Biscayne Express Respray',
  'bay-north-beach': 'North Beach Paint & Tune',
  'bay-key-sol': 'Key Sol Island Valet Bay',
  'bay-bayview': 'Bayview Ridge Service Bay',
  'bay-emerald-cay': 'Emerald Cay Casino Valet Bay',
  'bay-pelican-reef': 'Pelican Reef Boathouse Spray',
  'bay-airfield-hangar': 'Sol Airfield Hangar Respray',
};

/** Trigger points are the garage pad centers defined in cityData (off-street sidewalk lots). */
export const RESPRAY_BAYS: ResprayBaySpec[] = RESPRAY_GARAGES.map((g) => ({
  id: g.id,
  name: RESPRAY_BAY_NAMES[g.id] ?? g.id,
  district: g.district,
  x: g.x,
  z: g.z,
  yaw: g.yaw,
  cost: 100,
}));

export const SPEED_TRAPS: SpeedTrapSpec[] = [
  { id: 'trap-ocean-drive', name: 'Ocean Drive Radar', district: 'ocean-drive', x: 140, z: -60, camera: [8.8, 0], targetMph: 105, rewardCash: 750 },
  { id: 'trap-causeway', name: 'Key Sol Causeway Arch', district: 'key-sol', x: 200, z: -200, camera: [0, -8.9], targetMph: 115, rewardCash: 950 },
  { id: 'trap-north-bridge', name: 'North Bay Bridge Sprint', district: 'starlight-key', x: 200, z: -380, camera: [0, -8.9], targetMph: 120, rewardCash: 1050 },
  { id: 'trap-palmetto', name: 'Palmetto Expressway Straight', district: 'everglade-edge', x: -740, z: -200, camera: [-9.2, -10.5], targetMph: 125, rewardCash: 1100 },
  { id: 'trap-bayview', name: 'Bayview Blvd Top-Speed', district: 'bayview-heights', x: -200, z: -650, camera: [18.4, 10.5], targetMph: 115, rewardCash: 1000 },
  { id: 'trap-marina', name: 'Marina Blvd Waterfront', district: 'marina-cove', x: -110, z: 160, camera: [9.2, -10.5], targetMph: 100, rewardCash: 800 },
  { id: 'trap-sunset-ridge', name: 'Sunset Ridge Descent', district: 'sunset-hills', x: -560, z: -330, camera: [8.8, 0], targetMph: 110, rewardCash: 900 },
  { id: 'trap-starlight', name: 'Starlight Key Straight', district: 'starlight-key', x: 390, z: -384, camera: [-7.6, 14], targetMph: 95, rewardCash: 850 },
  { id: 'trap-airfield-runway', name: 'Airfield Executive Runway', district: 'sol-airfield', x: -1022, z: -410, camera: [26, 0], targetMph: 135, rewardCash: 1400 },
  { id: 'trap-emerald-causeway', name: 'Emerald Causeway Bridge', district: 'emerald-cay', x: 403, z: -200, camera: [0, -8.4], targetMph: 115, rewardCash: 1100 },
  { id: 'trap-emerald-loop', name: 'Emerald Cay Casino Straight', district: 'emerald-cay', x: 596, z: -175, camera: [-7.6, 0], targetMph: 95, rewardCash: 950 },
  { id: 'trap-pelican-causeway', name: 'Pelican Reef Bridge', district: 'pelican-cay', x: 432, z: -380, camera: [0, -8.4], targetMph: 115, rewardCash: 1150 },
  { id: 'trap-civic-avenue', name: 'Wynwood Civic Sprint', district: 'midtown-medical', x: -200, z: -155, camera: [8.8, 0], targetMph: 100, rewardCash: 850 },
];

export const WORLD_STATIONS: WorldStationSpec[] = [
  {
    id: 'atm-ocean-drive',
    kind: 'atm',
    label: 'Ocean Drive ATM',
    prompt: 'Use Ocean Drive ATM — Collect Daily Dividend (+$400)',
    x: 130,
    z: 18,
    cost: 0,
  },
  {
    id: 'atm-biscayne',
    kind: 'atm',
    label: 'Biscayne Reserve ATM',
    prompt: 'Use Biscayne ATM — Collect Daily Dividend (+$400)',
    x: -124,
    z: -48,
    cost: 0,
  },
  {
    id: 'atm-bayview',
    kind: 'atm',
    label: 'Bayview Sky ATM',
    prompt: 'Use Bayview ATM — Collect Daily Dividend (+$400)',
    x: -34,
    z: -588,
    cost: 0,
  },
  {
    id: 'hoops-coral-park',
    kind: 'hoops',
    label: 'Coral Park Hoops',
    prompt: 'Shoot 3-Pointer at Coral Park Courts (+$150)',
    x: -335,
    z: 25,
    cost: 0,
  },
  {
    id: 'kiosk-boardwalk',
    kind: 'kiosk',
    label: 'Boardwalk Espresso Stand',
    prompt: 'Buy Double Cafecito ($15 · 20s Sprint Boost)',
    x: 158,
    z: -25,
    cost: 15,
  },
  {
    id: 'kiosk-palm-plaza',
    kind: 'kiosk',
    label: 'Palm Plaza Juice Stand',
    prompt: 'Buy Miami Citrus Cooler ($15 · 20s Sprint Boost)',
    x: 10,
    z: 25,
    cost: 15,
  },
  {
    id: 'kiosk-starlight',
    kind: 'kiosk',
    label: 'Starlight Beach Cabana',
    prompt: 'Buy Starlight Tonic ($15 · 20s Sprint Boost)',
    x: 274,
    z: -384,
    cost: 15,
  },
  {
    id: 'ferry-marina',
    kind: 'ferry',
    label: 'Marina Cove Charter Slip',
    prompt: 'Charter Speedboat to Starlight Key ($50)',
    x: -15,
    z: 226,
    cost: 50,
    ferryDest: { x: 258, z: -380, yaw: Math.PI * 0.5, destName: 'Starlight Key' },
  },
  {
    id: 'ferry-starlight',
    kind: 'ferry',
    label: 'Starlight Key Water-Taxi',
    prompt: 'Charter Speedboat to South Pier ($50)',
    x: 254,
    z: -362,
    cost: 50,
    ferryDest: { x: 256, z: 160, yaw: -Math.PI * 0.5, destName: 'South Pier' },
  },
  {
    id: 'ferry-south-pier',
    kind: 'ferry',
    label: 'South Pier Ferry Dock',
    prompt: 'Charter Speedboat to Marina Cove ($50)',
    x: 254,
    z: 164,
    cost: 50,
    ferryDest: { x: -15, z: 218, yaw: 0, destName: 'Marina Cove' },
  },
  {
    id: 'atm-emerald-cay',
    kind: 'atm',
    label: 'Emerald Royale High-Roller ATM',
    prompt: 'Use Emerald Royale ATM — Collect Resort Dividend (+$400)',
    x: 478,
    z: -185,
    cost: 0,
  },
  {
    id: 'ferry-emerald-cay',
    kind: 'ferry',
    label: 'Emerald Cay Yacht Slip',
    prompt: 'Charter Speedboat to Sol Airfield ($50)',
    x: 462,
    z: -136,
    cost: 50,
    ferryDest: { x: -822, z: -380, yaw: -Math.PI * 0.5, destName: 'Sol Coast Airfield' },
  },
  {
    id: 'ferry-airfield',
    kind: 'ferry',
    label: 'Sol Airfield Executive Hopper',
    prompt: 'Board Coastal Charter Flight to Emerald Cay ($50)',
    x: -822,
    z: -415,
    cost: 50,
    ferryDest: { x: 478, z: -215, yaw: Math.PI * 0.5, destName: 'Emerald Cay' },
  },
  {
    id: 'kiosk-surf-beach',
    kind: 'kiosk',
    label: 'Sol Beach Surf & Tonic Shack',
    prompt: 'Grab Coastal Energy Tonic ($15 · 20s Sprint Boost)',
    x: 162,
    z: 115,
    cost: 15,
  },
];

// Lockpick tool counters at every respray garage (dynamic prompt/price in main).
for (const g of RESPRAY_GARAGES) {
  WORLD_STATIONS.push({
    id: `tools-${g.id}`,
    kind: 'tools',
    label: `${RESPRAY_BAY_NAMES[g.id] ?? g.id} Tool Counter`,
    prompt: 'Tool Counter',
    x: g.x,
    z: g.z,
    cost: 0,
  });
}

export const VALID_CASH_STASH_IDS = CASH_STASHES.map((s) => s.id);
export const VALID_STUNT_RAMP_IDS = STUNT_RAMPS.map((r) => r.id);

export interface ActivityEvent {
  type: 'stash' | 'stunt' | 'speedtrap' | 'respray' | 'station';
  message: string;
  rewardCash?: number;
  costCash?: number;
  clearHeat?: boolean;
  sprintBoostSec?: number;
  cyclePaint?: boolean;
  teleportTo?: { x: number; z: number; yaw: number };
}

/** Live sectional-door + service state for one respray garage. */
export interface ResprayBayRuntime {
  /** 0 = closed, 1 = fully open (animated toward doorTarget). */
  doorT: number;
  doorTarget: 0 | 1;
  /** Seconds of respray service remaining (0 = idle). */
  serviceLeft: number;
  /** Seconds spent fully inside with the door closed and no service running. */
  insideIdle: number;
  /** Door held open for a car already inside (post-service / idle reopen) until it leaves. */
  heldOpen: boolean;
}

export const RESPRAY_SERVICE_SEC = 2.2;

export class WorldActivityManager {
  public collectedStashes = new Set<string>();
  public readonly resprayRuntime = new Map<string, ResprayBayRuntime>();

  constructor() {
    for (const bay of RESPRAY_BAYS) {
      this.resprayRuntime.set(bay.id, {
        doorT: 0,
        doorTarget: 0,
        serviceLeft: 0,
        insideIdle: 0,
        heldOpen: false,
      });
    }
  }
  public completedRamps = new Set<string>();
  public completedSpeedTraps = new Set<string>();
  private readonly trapCooldowns = new Map<string, number>();
  private readonly stationCooldowns = new Map<string, number>();

  // Airborne stunt tracking state
  private activeRamp: StuntRampSpec | null = null;
  private launchX = 0;
  private launchZ = 0;
  private wasAirborne = false;
  private peakAirY = 0;

  public update(
    dt: number,
    playerX: number,
    _playerY: number,
    playerZ: number,
    activeVehicle: VehicleState | null,
  ): ActivityEvent | null {
    // Tick cooldowns
    for (const [k, v] of this.trapCooldowns) {
      if (v - dt <= 0) this.trapCooldowns.delete(k);
      else this.trapCooldowns.set(k, v - dt);
    }
    for (const [k, v] of this.stationCooldowns) {
      if (v - dt <= 0) this.stationCooldowns.delete(k);
      else this.stationCooldowns.set(k, v - dt);
    }

    // 1. Proximity auto-collect for spinning Cash Stash Briefcases (within 3.4m on foot or in car!)
    for (const stash of CASH_STASHES) {
      if (this.collectedStashes.has(stash.id)) continue;
      if (distXZ(playerX, playerZ, stash.x, stash.z) <= 3.4) {
        this.collectedStashes.add(stash.id);
        return {
          type: 'stash',
          rewardCash: stash.rewardCash,
          message: `Found ${stash.label} (+$${stash.rewardCash.toLocaleString()}) · ${this.collectedStashes.size}/${CASH_STASHES.length} Stashes`,
        };
      }
    }

    if (!activeVehicle) {
      this.activeRamp = null;
      this.wasAirborne = false;
      return null;
    }

    const mph = speedToMph(activeVehicle.speed);

    // 2. Speed Cameras / Radar Traps
    for (const trap of SPEED_TRAPS) {
      if (this.trapCooldowns.has(trap.id)) continue;
      if (distXZ(activeVehicle.x, activeVehicle.z, trap.x, trap.z) <= 13 && mph >= trap.targetMph) {
        this.trapCooldowns.set(trap.id, 18);
        const firstTime = !this.completedSpeedTraps.has(trap.id);
        this.completedSpeedTraps.add(trap.id);
        const reward = firstTime ? trap.rewardCash : Math.round(trap.rewardCash * 0.25);
        return {
          type: 'speedtrap',
          rewardCash: reward,
          message: firstTime
            ? `SPEED TRAP CLEARED: ${trap.name} at ${mph} MPH! (+$${reward.toLocaleString()})`
            : `Radar Flash: ${trap.name} — ${mph} MPH! (+$${reward})`,
        };
      }
    }

    // 3. Stunt Ramp Jump detection
    if (!this.wasAirborne) {
      for (const ramp of STUNT_RAMPS) {
        if (distXZ(activeVehicle.x, activeVehicle.z, ramp.x, ramp.z) <= ramp.length * 0.65 && mph >= 45) {
          this.activeRamp = ramp;
          this.launchX = activeVehicle.x;
          this.launchZ = activeVehicle.z;
          this.peakAirY = activeVehicle.y;
          break;
        }
      }
      if (this.activeRamp && !activeVehicle.grounded) {
        this.wasAirborne = true;
        this.peakAirY = activeVehicle.y;
      } else if (this.activeRamp && distXZ(activeVehicle.x, activeVehicle.z, this.activeRamp.x, this.activeRamp.z) > 22) {
        this.activeRamp = null;
      }
    } else {
      this.peakAirY = Math.max(this.peakAirY, activeVehicle.y);
      if (activeVehicle.grounded) {
        const jumpDist = Math.round(distXZ(this.launchX, this.launchZ, activeVehicle.x, activeVehicle.z));
        const ramp = this.activeRamp;
        this.wasAirborne = false;
        this.activeRamp = null;
        if (ramp && jumpDist >= Math.max(12, ramp.targetDistM * 0.55)) {
          const hitTarget = jumpDist >= ramp.targetDistM;
          const firstTime = hitTarget && !this.completedRamps.has(ramp.id);
          if (hitTarget) this.completedRamps.add(ramp.id);
          const reward = firstTime ? ramp.rewardCash : Math.round(ramp.rewardCash * 0.3);
          return {
            type: 'stunt',
            rewardCash: reward,
            message: hitTarget
              ? `STUNT JUMP COMPLETED: ${ramp.name} — ${jumpDist}m! (+$${reward.toLocaleString()})`
              : `Nice Air off ${ramp.name} (${jumpDist}m / ${ramp.targetDistM}m target) +$${reward}`,
          };
        }
      }
    }

    return null;
  }

  public findNearbyResprayBay(x: number, z: number): ResprayBaySpec | null {
    for (const bay of RESPRAY_BAYS) {
      if (distXZ(x, z, bay.x, bay.z) <= 9.5) return bay;
    }
    return null;
  }

  /** Vehicle position in a bay's local frame: alongFront > 6 is outside past the door plane. */
  public resprayBayLocal(bay: ResprayBaySpec, x: number, z: number): { alongFront: number; side: number } {
    const fx = Math.sin(bay.yaw);
    const fz = -Math.cos(bay.yaw);
    const rx = Math.cos(bay.yaw);
    const rz = Math.sin(bay.yaw);
    const dx = x - bay.x;
    const dz = z - bay.z;
    return { alongFront: dx * fx + dz * fz, side: dx * rx + dz * rz };
  }

  /** Center fully past the door plane (rear bumper clear) so the sectional door may close. */
  public isVehicleFullyInsideResprayBay(bay: ResprayBaySpec, x: number, z: number): boolean {
    const { alongFront, side } = this.resprayBayLocal(bay, x, z);
    return alongFront < RESPRAY_GARAGE_DEPTH * 0.5 - 2.8 && alongFront > -RESPRAY_GARAGE_DEPTH * 0.5 - 1 && Math.abs(side) < 5.5;
  }

  public getResprayRuntime(bayId: string): ResprayBayRuntime | null {
    return this.resprayRuntime.get(bayId) ?? null;
  }

  public isResprayServiceActive(bayId: string): boolean {
    return (this.resprayRuntime.get(bayId)?.serviceLeft ?? 0) > 0;
  }

  /** Begin the timed respray service (door closes, holds, reopens). False if already running. */
  public startResprayService(bayId: string): boolean {
    const rt = this.resprayRuntime.get(bayId);
    if (!rt || rt.serviceLeft > 0) return false;
    rt.serviceLeft = RESPRAY_SERVICE_SEC;
    rt.doorTarget = 0;
    rt.heldOpen = false;
    rt.insideIdle = 0;
    return true;
  }

  /** Courtesy door hold-open (e.g. payment failed — let the driver back out). */
  public holdResprayDoorOpen(bayId: string): void {
    const rt = this.resprayRuntime.get(bayId);
    if (!rt) return;
    rt.heldOpen = true;
    rt.doorTarget = 1;
    rt.insideIdle = 0;
  }

  /**
   * Advance every garage door/service. Returns the bay id whose service completed
   * this step (door reopens), or null. The active vehicle opens its door on
   * approach, the door closes once the car is fully inside, and reopens when the
   * respray finishes (or after a few idle seconds inside, so nobody is trapped).
   */
  public updateResprayDoors(dt: number, activeVehicle: { x: number; z: number } | null): string | null {
    let completed: string | null = null;
    const doorRate = dt / 0.85;
    for (const bay of RESPRAY_BAYS) {
      const rt = this.resprayRuntime.get(bay.id);
      if (!rt) continue;
      if (rt.serviceLeft > 0) {
        rt.serviceLeft -= dt;
        rt.doorTarget = 0;
        if (rt.serviceLeft <= 0) {
          rt.serviceLeft = 0;
          rt.heldOpen = true;
          rt.doorTarget = 1;
          completed = bay.id;
        }
      } else if (activeVehicle) {
        const { alongFront, side } = this.resprayBayLocal(bay, activeVehicle.x, activeVehicle.z);
        const inCorridor = Math.abs(side) < 6.5;
        const fullyInside =
          alongFront < RESPRAY_GARAGE_DEPTH * 0.5 - 2.8 && alongFront > -RESPRAY_GARAGE_DEPTH * 0.5 - 1 && inCorridor;
        const nearFront = alongFront >= RESPRAY_GARAGE_DEPTH * 0.5 - 2.8 && alongFront < 21 && inCorridor;
        if (fullyInside) {
          if (rt.heldOpen) {
            rt.doorTarget = 1;
            rt.insideIdle = 0;
          } else {
            rt.doorTarget = 0;
            if (rt.doorT < 0.25) {
              rt.insideIdle += dt;
              if (rt.insideIdle > 4) {
                rt.heldOpen = true;
                rt.doorTarget = 1;
                rt.insideIdle = 0;
              }
            }
          }
        } else if (nearFront) {
          rt.heldOpen = false;
          rt.insideIdle = 0;
          rt.doorTarget = 1;
        } else {
          rt.heldOpen = false;
          rt.insideIdle = 0;
          rt.doorTarget = 0;
        }
      } else {
        rt.doorTarget = 0;
      }
      const delta = rt.doorTarget - rt.doorT;
      rt.doorT = clamp(rt.doorT + clamp(delta, -doorRate, doorRate), 0, 1);
    }
    return completed;
  }

  public findNearbyStation(x: number, z: number): WorldStationSpec | null {
    for (const st of WORLD_STATIONS) {
      if (distXZ(x, z, st.x, st.z) <= 4.2) return st;
    }
    return null;
  }

  public interactResprayBay(bay: ResprayBaySpec, cash: number): ActivityEvent {
    if (cash < bay.cost) {
      return {
        type: 'respray',
        message: `${bay.name} requires $${bay.cost} for Respray & Heat Clear.`,
      };
    }
    return {
      type: 'respray',
      costCash: bay.cost,
      clearHeat: true,
      cyclePaint: true,
      message: `${bay.name}: Fresh custom coat applied & City Heat cleared! (-$${bay.cost})`,
    };
  }

  public interactStation(st: WorldStationSpec, cash: number): ActivityEvent {
    if (this.stationCooldowns.has(st.id)) {
      const left = Math.ceil(this.stationCooldowns.get(st.id) ?? 5);
      return {
        type: 'station',
        message: `${st.label} ready again in ${left}s.`,
      };
    }
    if (st.cost > 0 && cash < st.cost) {
      return {
        type: 'station',
        message: `${st.label} costs $${st.cost} — earn more cash first!`,
      };
    }

    if (st.kind === 'atm') {
      this.stationCooldowns.set(st.id, 60);
      return {
        type: 'station',
        rewardCash: 400,
        message: `${st.label}: Collected Coastal Business Dividend (+$400)!`,
      };
    }
    if (st.kind === 'hoops') {
      this.stationCooldowns.set(st.id, 15);
      return {
        type: 'station',
        rewardCash: 150,
        message: 'SWISH! Drained a deep three-pointer at Coral Park Courts (+$150)!',
      };
    }
    if (st.kind === 'kiosk') {
      this.stationCooldowns.set(st.id, 12);
      return {
        type: 'station',
        costCash: st.cost,
        sprintBoostSec: 20,
        message: `${st.label}: Refreshed (-$${st.cost}) — 20s Coastal Sprint Boost active!`,
      };
    }
    if (st.kind === 'tools') {
      // Handled in main (needs the player's lockpick tier); fallback message only.
      return { type: 'station', message: `${st.label}: lockpick tools sold here.` };
    }
    if (st.kind === 'ferry' && st.ferryDest) {
      this.stationCooldowns.set(st.id, 5);
      return {
        type: 'station',
        costCash: st.cost,
        teleportTo: { x: st.ferryDest.x, z: st.ferryDest.z, yaw: st.ferryDest.yaw },
        message: `Chartered speedboat across the bay to ${st.ferryDest.destName} (-$${st.cost})!`,
      };
    }
    return { type: 'station', message: `Visited ${st.label}.` };
  }
}

export interface WorldActivityRenderer {
  root: THREE.Group;
  update: (elapsed: number, manager: WorldActivityManager, focusX: number, focusZ: number) => void;
}

/** A flat glowing ring on the ground that marks a spot to use. */
function groundRing(inner: number, outer: number, color: number, opacity: number): { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial } {
  const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }), mesh = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 36).rotateX(-Math.PI / 2), mat);
  mesh.position.y = 0.08;
  return { mesh, mat };
}

const STATION_LOOK: Record<WorldStationSpec['kind'], { ring: number; prop: PropKind | null; back: number; size: number }> = {
  atm: { ring: 0x46f7b4, prop: 'atm_terminal', back: 1.2, size: 1 },
  ferry: { ring: 0x2cf3ff, prop: 'boat_helm_console', back: 1.4, size: 0.85 },
  hoops: { ring: 0xff8a3d, prop: null, back: 0, size: 1 },
  tools: { ring: 0xff9f43, prop: 'garage_toolbox', back: 1.2, size: 1 },
  kiosk: { ring: 0xffcf5c, prop: 'coffee_cart', back: 1.3, size: 0.95 },
};

/** Things to do in the open: ramps, hidden cash, paint shops, speed cameras, cash machines, ferries. */
export function createWorldActivityVisuals(scene: THREE.Scene): WorldActivityRenderer {
  const root = new THREE.Group();
  /** Groups that are only drawn within `reach` of the player. */
  const spots: { group: THREE.Object3D; x: number; z: number; reach: number }[] = [];
  const place = (x: number, z: number, yaw: number, reach: number, y = getGroundHeight(x, z)): THREE.Group => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = -yaw;
    root.add(g);
    spots.push({ group: g, x, z, reach });
    return g;
  };

  for (const r of STUNT_RAMPS) {
    const g = place(r.x, r.z, r.yaw, 320, Math.max(0, getGroundHeight(r.x, r.z) - (0.08 + 0.5 * (r.height - 0.08)))), { mesh } = groundRing(2.6, 3.2, 0xffcf5c, 0.72);
    mesh.position.z = r.length * 0.75;
    g.add(model((k) => drawRamp(k, r.width, r.length, r.height)), mesh);
  }

  const stashes = CASH_STASHES.map((s) => {
    const group = new THREE.Group(), spinner = model((k) => drawProp(k, 'cash_stash_briefcase', 0, -0.25, 0, 0, 1.35));
    group.position.set(s.x, getGroundHeight(s.x, s.z), s.z);
    group.add(groundRing(0.95, 1.2, 0x46f7b4, 0.78).mesh, spinner);
    root.add(group);
    return { id: s.id, group, spinner, x: s.x, z: s.z };
  });

  // One lamp, lit only while the player is at a closed or busy paint shop.
  const bayLight = new THREE.PointLight(0xffe2b8, 0, 22, 1.4);
  bayLight.visible = false;
  root.add(bayLight);
  const bays = RESPRAY_BAYS.map((bay, i) => {
    const group = place(bay.x, bay.z, bay.yaw, 420), gear = model((k) => drawResprayGear(k, i)), door = model((k) => drawResprayDoor(k, i)), { mesh: ring, mat: ringMat } = groundRing(3.6, 4.1, 0xff8a3d, 0.6);
    door.position.set(0, 0.06, -RESPRAY_GARAGE_DEPTH / 2 + 0.36);
    ring.position.set(0, 0.15, 0.5);
    group.add(model((k) => drawResprayGarage(k, i, bay.name.toUpperCase().replace(/[^A-Z0-9 &+-]/g, ''))), gear, door, ring);
    return { id: bay.id, gear, door, ringMat, x: bay.x, z: bay.z, y: group.position.y };
  });

  for (const trap of SPEED_TRAPS) place(trap.x + trap.camera[0], trap.z + trap.camera[1], 0, 260).add(model(drawSpeedCamera));

  for (const st of WORLD_STATIONS) {
    const look = STATION_LOOK[st.kind], g = place(st.x, st.z, 0, 240), prop = look.prop;
    g.add(groundRing(1.1, 1.4, look.ring, 0.5).mesh);
    if (prop) g.add(model((k) => drawProp(k, prop, 0, 0, -look.back, 0, look.size)));
  }

  scene.add(root);

  return {
    root,
    update(elapsed, manager, focusX, focusZ) {
      const near = (x: number, z: number, reach: number) => (x - focusX) ** 2 + (z - focusZ) ** 2 < reach * reach;
      for (const s of spots) s.group.visible = near(s.x, s.z, s.reach);
      bayLight.visible = false;
      for (const b of bays) {
        if (!near(b.x, b.z, 420)) continue;
        const run = manager.getResprayRuntime(b.id), t = run?.doorT ?? 0, busy = run !== null && run.serviceLeft > 0;
        b.gear.visible = near(b.x, b.z, 70);
        b.door.position.y = 0.06 + t * (RESPRAY_DOOR_HEIGHT - 0.35);
        b.ringMat.opacity = busy ? 0.8 + 0.2 * Math.sin(elapsed * 10) : 0.65;
        if (near(b.x, b.z, 26) && (t < 0.98 || busy)) {
          bayLight.visible = true;
          bayLight.position.set(b.x, b.y + 4.1, b.z);
          bayLight.intensity = 40 * (1 - t * 0.45);
        }
      }
      for (const s of stashes) {
        s.group.visible = !manager.collectedStashes.has(s.id) && near(s.x, s.z, 240);
        if (!s.group.visible) continue;
        s.spinner.rotation.y = elapsed * 1.9;
        s.spinner.position.y = 0.72 + Math.sin(elapsed * 3.1 + s.x) * 0.14;
      }
    },
  };
}
