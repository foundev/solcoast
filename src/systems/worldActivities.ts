import * as THREE from 'three';
import { clamp, distXZ } from '../core/math';
import { speedToMph, type VehicleState } from '../entities/vehicle';
import type { InteriorPropKind } from '../world/assets';
import {
  JUNK_YARD,
  RESPRAY_DOOR_HEIGHT,
  RESPRAY_DOOR_WIDTH,
  RESPRAY_GARAGE_DEPTH,
  RESPRAY_GARAGE_WALL_HEIGHT,
  RESPRAY_GARAGE_WALL_THICK,
  RESPRAY_GARAGE_WIDTH,
  RESPRAY_GARAGES,
  STUNT_RAMPS,
  getGroundHeight,
  type StuntRampSpec,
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
  { id: 'trap-ocean-drive', name: 'Ocean Drive Radar', district: 'ocean-drive', x: 140, z: -60, targetMph: 105, rewardCash: 750 },
  { id: 'trap-causeway', name: 'Key Sol Causeway Arch', district: 'key-sol', x: 200, z: -200, targetMph: 115, rewardCash: 950 },
  { id: 'trap-north-bridge', name: 'North Bay Bridge Sprint', district: 'starlight-key', x: 200, z: -380, targetMph: 120, rewardCash: 1050 },
  { id: 'trap-palmetto', name: 'Palmetto Expressway Straight', district: 'everglade-edge', x: -740, z: -200, targetMph: 125, rewardCash: 1100 },
  { id: 'trap-bayview', name: 'Bayview Blvd Top-Speed', district: 'bayview-heights', x: -200, z: -650, targetMph: 115, rewardCash: 1000 },
  { id: 'trap-marina', name: 'Marina Blvd Waterfront', district: 'marina-cove', x: -110, z: 160, targetMph: 100, rewardCash: 800 },
  { id: 'trap-sunset-ridge', name: 'Sunset Ridge Descent', district: 'sunset-hills', x: -560, z: -330, targetMph: 110, rewardCash: 900 },
  { id: 'trap-starlight', name: 'Starlight Key Straight', district: 'starlight-key', x: 390, z: -384, targetMph: 95, rewardCash: 850 },
  { id: 'trap-airfield-runway', name: 'Airfield Executive Runway', district: 'sol-airfield', x: -1022, z: -410, targetMph: 135, rewardCash: 1400 },
  { id: 'trap-emerald-causeway', name: 'Emerald Causeway Bridge', district: 'emerald-cay', x: 403, z: -200, targetMph: 115, rewardCash: 1100 },
  { id: 'trap-emerald-loop', name: 'Emerald Cay Casino Straight', district: 'emerald-cay', x: 596, z: -175, targetMph: 95, rewardCash: 950 },
  { id: 'trap-pelican-causeway', name: 'Pelican Reef Bridge', district: 'pelican-cay', x: 432, z: -380, targetMph: 115, rewardCash: 1150 },
  { id: 'trap-civic-avenue', name: 'Wynwood Civic Sprint', district: 'midtown-medical', x: -200, z: -155, targetMph: 100, rewardCash: 850 },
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
  attachProps: (propsMap: Map<InteriorPropKind, THREE.Group>) => void;
  update: (elapsed: number, manager: WorldActivityManager, focusX: number, focusZ: number) => void;
}

export function createWorldActivityVisuals(scene: THREE.Scene): WorldActivityRenderer {
  const root = new THREE.Group();

  // 1. Stunt Jump Ramps (fallback ramp wedge replaced cleanly when stunt_ramp_steel.glb attaches!)
  const rampGroups = new Map<string, { group: THREE.Group; fallback: THREE.Object3D; spec: StuntRampSpec }>();
  const rampDeckMat = new THREE.MeshStandardMaterial({ color: 0x262c38, roughness: 0.55, metalness: 0.6 });
  const rampGlowMat = new THREE.MeshBasicMaterial({ color: 0xffcf5c, transparent: true, opacity: 0.72, side: THREE.DoubleSide });
  for (const r of STUNT_RAMPS) {
    const g = new THREE.Group();
    const gy = getGroundHeight(r.x, r.z) - (0.08 + 0.5 * (r.height - 0.08));
    g.position.set(r.x, Math.max(0, gy), r.z);
    // In Blender, ramp launches toward +Y (which exports as -Z in glTF, i.e., yaw = 0 launches toward -Z!)
    g.rotation.y = -r.yaw;

    const fb = new THREE.Group();
    const slopeAng = Math.atan2(r.height, r.length);
    const slab = new THREE.Mesh(
      new THREE.BoxGeometry(r.width, 0.28, Math.hypot(r.length, r.height)),
      rampDeckMat,
    );
    slab.rotation.x = slopeAng;
    slab.position.set(0, r.height * 0.5, 0);
    fb.add(slab);
    g.add(fb);

    const ring = new THREE.Mesh(new THREE.RingGeometry(2.6, 3.2, 24), rampGlowMat);
    ring.rotation.x = -Math.PI * 0.5;
    ring.position.set(0, 0.08, r.length * 0.55);
    g.add(ring);

    root.add(g);
    rampGroups.set(r.id, { group: g, fallback: fb, spec: r });
  }

  // 2. Spinning Glowing Cash Stash Briefcases
  const stashHandles: { id: string; group: THREE.Group; spinner: THREE.Group; fallback: THREE.Object3D; x: number; z: number }[] = [];
  const stashRingMat = new THREE.MeshBasicMaterial({
    color: 0x46f7b4,
    transparent: true,
    opacity: 0.78,
    side: THREE.DoubleSide,
  });
  const stashCaseMat = new THREE.MeshStandardMaterial({
    color: 0xdce4ee,
    metalness: 0.9,
    roughness: 0.2,
    emissive: 0x1ea878,
    emissiveIntensity: 0.55,
  });
  for (const s of CASH_STASHES) {
    const g = new THREE.Group();
    const gy = getGroundHeight(s.x, s.z);
    g.position.set(s.x, gy, s.z);

    const ring = new THREE.Mesh(new THREE.RingGeometry(0.95, 1.32, 22), stashRingMat);
    ring.rotation.x = -Math.PI * 0.5;
    ring.position.y = 0.08;
    g.add(ring);

    const spinner = new THREE.Group();
    spinner.position.y = 0.72;
    const fb = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.48, 0.24), stashCaseMat);
    spinner.add(fb);
    g.add(spinner);

    root.add(g);
    stashHandles.push({ id: s.id, group: g, spinner, fallback: fb, x: s.x, z: s.z });
  }

  // 3. Drive-In Respray Garages (enclosed U-wall bay + roof + concrete apron on a sidewalk lot)
  const garageWallMat = new THREE.MeshStandardMaterial({ color: 0xd4d8df, metalness: 0.06, roughness: 0.74 });
  const garageRoofMat = new THREE.MeshStandardMaterial({ color: 0x5c6876, metalness: 0.35, roughness: 0.48 });
  const garagePadMat = new THREE.MeshStandardMaterial({ color: 0x626a74, metalness: 0.1, roughness: 0.86 });
  const garageTrimMat = new THREE.MeshStandardMaterial({ color: 0xf07a32, metalness: 0.22, roughness: 0.4 });
  const bayNeonMat = new THREE.MeshStandardMaterial({
    color: 0xff8a3d,
    emissive: 0xff8a3d,
    emissiveIntensity: 1.75,
  });
  const bayRingMat = new THREE.MeshBasicMaterial({
    color: 0xff8a3d,
    transparent: true,
    opacity: 0.6,
    side: THREE.DoubleSide,
  });
  // Soft atmospheric rooftop beacon cone — guides drivers without harsh white spike blowout.
  const bayBeaconGeo = new THREE.CylinderGeometry(0.45, 0.85, 22, 10, 1, true);
  const bayBeaconMat = new THREE.MeshBasicMaterial({
    color: 0xff9448,
    transparent: true,
    opacity: 0.15,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const W = RESPRAY_GARAGE_WIDTH;
  const D = RESPRAY_GARAGE_DEPTH;
  const H = RESPRAY_GARAGE_WALL_HEIGHT;
  const T = RESPRAY_GARAGE_WALL_THICK;
  const doorMat = new THREE.MeshStandardMaterial({ color: 0x5d6b7a, metalness: 0.65, roughness: 0.42 });
  const doorSeamMat = new THREE.MeshStandardMaterial({ color: 0x39434f, metalness: 0.6, roughness: 0.5 });
  const glassMatShared = new THREE.MeshStandardMaterial({ color: 0x14222f, metalness: 0.4, roughness: 0.15 });
  const interiorStripMat = new THREE.MeshStandardMaterial({
    color: 0xfff2d8,
    emissive: 0xffdf9e,
    emissiveIntensity: 2.4,
  });
  // One shared interior light, visible only while the player is right at a closing/servicing bay.
  const bayInteriorLight = new THREE.PointLight(0xffd9a8, 0, 22, 1.4);
  bayInteriorLight.visible = false;
  root.add(bayInteriorLight);
  const bayHandles: { id: string; group: THREE.Group; interior: THREE.Group; x: number; z: number; gy: number; door: THREE.Group; ringMat: THREE.MeshBasicMaterial }[] = [];
  const garagePropSlots = new Map<string, { lift: THREE.Group; toolbox: THREE.Group; tireRack: THREE.Group; spray: THREE.Group }>();
  const paintBayTokens: { texture: THREE.CanvasTexture; canvas: HTMLCanvasElement }[] = [];
  for (const bay of RESPRAY_BAYS) {
    const g = new THREE.Group();
    const gy = getGroundHeight(bay.x, bay.z);
    g.position.set(bay.x, gy, bay.z);
    g.rotation.y = -bay.yaw; // local -Z = entry front (same convention as stunt ramps)
    const frontZ = -D * 0.5;
    const backZ = D * 0.5;

    // Concrete floor slab + dusty apron apron in front of the bay door
    const pad = new THREE.Mesh(new THREE.BoxGeometry(W + 0.8, 0.12, D + 0.8), garagePadMat);
    pad.position.y = 0.06;
    const apron = new THREE.Mesh(new THREE.BoxGeometry(W - 1.2, 0.08, 9), garagePadMat);
    apron.position.set(0, 0.04, frontZ - 4.5);
    g.add(pad, apron);

    // Side walls + back wall (match cityData colliders exactly)
    for (const sx of [-(W * 0.5 - T * 0.5), W * 0.5 - T * 0.5]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(T, H, D + T), garageWallMat);
      wall.position.set(sx, H * 0.5, 0);
      g.add(wall);
    }
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(W + T, H, T), garageWallMat);
    backWall.position.set(0, H * 0.5, backZ - T * 0.5);
    g.add(backWall);

    // Roof slab + header beam over the open front (opening ~3.4m tall, 13m wide)
    const roof = new THREE.Mesh(new THREE.BoxGeometry(W + 1.4, 0.35, D + 1.4), garageRoofMat);
    roof.position.set(0, H + 0.18, 0);
    const header = new THREE.Mesh(new THREE.BoxGeometry(W + T, 1.1, 0.42), garageWallMat);
    header.position.set(0, 3.95, frontZ + 0.21);
    const trim = new THREE.Mesh(new THREE.BoxGeometry(W - 0.6, 0.16, 0.46), garageTrimMat);
    trim.position.set(0, 3.42, frontZ + 0.21);
    const neon = new THREE.Mesh(new THREE.BoxGeometry(W - 1.0, 0.1, 0.48), bayNeonMat);
    neon.position.set(0, 3.34, frontZ + 0.21);
    g.add(roof, header, trim, neon);

    // Enclosed front: corner wall segments flanking a sectional roll-up door
    // (door slides up behind the header when open; manager owns doorT).
    const frontSegW = (W - RESPRAY_DOOR_WIDTH) * 0.5 + T;
    for (const sx of [-(RESPRAY_DOOR_WIDTH * 0.5 + frontSegW * 0.5 - T * 0.5), RESPRAY_DOOR_WIDTH * 0.5 + frontSegW * 0.5 - T * 0.5]) {
      const seg = new THREE.Mesh(new THREE.BoxGeometry(frontSegW, RESPRAY_DOOR_HEIGHT + 0.12, T), garageWallMat);
      seg.position.set(sx, (RESPRAY_DOOR_HEIGHT + 0.12) * 0.5, frontZ);
      g.add(seg);
    }
    const doorGroup = new THREE.Group();
    doorGroup.position.set(0, 0.06, frontZ + 0.18);
    const slatCount = 4;
    const slatH = RESPRAY_DOOR_HEIGHT / slatCount;
    for (let i = 0; i < slatCount; i++) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(RESPRAY_DOOR_WIDTH, slatH - 0.05, 0.12), doorMat);
      slat.position.set(0, slatH * (i + 0.5), 0);
      doorGroup.add(slat);
      if (i > 0) {
        const seam = new THREE.Mesh(new THREE.BoxGeometry(RESPRAY_DOOR_WIDTH, 0.07, 0.05), doorSeamMat);
        seam.position.set(0, slatH * i, 0.08);
        doorGroup.add(seam);
      }
      if (i === 2) {
        for (const wx of [-3.1, -1.05, 1.05, 3.1]) {
          const win = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.34, 0.05), glassMatShared);
          win.position.set(wx, slatH * (i + 0.5), 0.08);
          doorGroup.add(win);
        }
      }
      if (i === 0) {
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(RESPRAY_DOOR_WIDTH, 0.2, 0.05), garageTrimMat);
        stripe.position.set(0, 0.32, 0.08);
        doorGroup.add(stripe);
        const handle = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.09, 0.1), doorSeamMat);
        handle.position.set(0, 0.62, 0.12);
        doorGroup.add(handle);
      }
    }
    g.add(doorGroup);

    // Ceiling work-light strips (visible glow inside the enclosed bay)
    for (const lz of [-2.6, 2.4]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.07, 0.34), interiorStripMat);
      strip.position.set(0, H - 0.12, lz);
      g.add(strip);
    }

    // Glowing spray ring on the bay floor (per-bay material so service can pulse it)
    const ringMat = bayRingMat.clone();
    const ring = new THREE.Mesh(new THREE.RingGeometry(3.4, 4.2, 28), ringMat);
    ring.rotation.x = -Math.PI * 0.5;
    ring.position.set(0, 0.14, 0.5);
    g.add(ring);

    // Paint-bay sign face above the door (canvas texture, no DOM)
    const signCanvas = document.createElement('canvas');
    signCanvas.width = 512;
    signCanvas.height = 128;
    const ctx = signCanvas.getContext('2d')!;
    ctx.fillStyle = '#12171f';
    ctx.fillRect(0, 0, 512, 128);
    ctx.strokeStyle = '#ff8a3d';
    ctx.lineWidth = 6;
    ctx.strokeRect(4, 4, 504, 120);
    ctx.fillStyle = '#ff8a3d';
    ctx.font = 'bold 44px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('RESPRAY', 256, 48);
    ctx.fillStyle = '#e8ecf2';
    ctx.font = '28px sans-serif';
    ctx.fillText(bay.name.toUpperCase(), 256, 92);
    const signTex = new THREE.CanvasTexture(signCanvas);
    signTex.colorSpace = THREE.SRGBColorSpace;
    paintBayTokens.push({ texture: signTex, canvas: signCanvas });
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(W - 1.2, 1.05),
      new THREE.MeshStandardMaterial({ map: signTex, emissive: 0x33_22_11, emissiveIntensity: 0.6, metalness: 0.2, roughness: 0.5 }),
    );
    sign.position.set(0, 3.95, frontZ - 0.01);
    sign.rotation.y = Math.PI;
    g.add(sign);

    // Beacon pillar rising above the roof so the bay reads from the street
    const beacon = new THREE.Mesh(bayBeaconGeo, bayBeaconMat);
    beacon.position.set(0, H + 13, 0);
    g.add(beacon);

    // Interior equipment slots (clone GLB props in attachProps)
    const lift = new THREE.Group();
    lift.position.set(-3.4, 0.12, 1.6);
    const toolbox = new THREE.Group();
    toolbox.position.set(-6.0, 0.12, 4.2);
    const tireRack = new THREE.Group();
    tireRack.position.set(5.6, 0.12, 4.6);
    const spray = new THREE.Group();
    spray.position.set(4.8, 0.12, -3.4);
    // Equipment GLBs are dense (dozens of submeshes each): only drawn up close, the shell reads from afar.
    const interior = new THREE.Group();
    interior.add(lift, toolbox, tireRack, spray);
    g.add(interior);
    garagePropSlots.set(bay.id, { lift, toolbox, tireRack, spray });
    bayHandles.push({ id: bay.id, group: g, interior, x: bay.x, z: bay.z, gy, door: doorGroup, ringMat });
    root.add(g);
  }

  // 4. Speed Trap Radar Cameras (roadside poles with cyan sensor flash — shared geometries + distance-culled)
  const trapPoleMat = new THREE.MeshStandardMaterial({ color: 0x262e3d, metalness: 0.8, roughness: 0.3 });
  const trapGlowMat = new THREE.MeshStandardMaterial({
    color: 0x2cf3ff,
    emissive: 0x2cf3ff,
    emissiveIntensity: 2.0,
  });
  const trapPoleGeo = new THREE.CylinderGeometry(0.12, 0.16, 4.4, 8);
  const trapCamBoxGeo = new THREE.BoxGeometry(0.65, 0.5, 0.55);
  const trapLensGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.15, 12);
  const speedTrapHandles: { group: THREE.Group; x: number; z: number }[] = [];
  for (const trap of SPEED_TRAPS) {
    const g = new THREE.Group();
    const gy = getGroundHeight(trap.x, trap.z);
    g.position.set(trap.x + 8.8, gy, trap.z);
    const pole = new THREE.Mesh(trapPoleGeo, trapPoleMat);
    pole.position.y = 2.2;
    const camBox = new THREE.Mesh(trapCamBoxGeo, trapPoleMat);
    camBox.position.y = 4.45;
    const lens = new THREE.Mesh(trapLensGeo, trapGlowMat);
    lens.rotation.z = Math.PI * 0.5;
    lens.position.set(-0.32, 4.45, 0);
    g.add(pole, camBox, lens);
    root.add(g);
    speedTrapHandles.push({ group: g, x: trap.x + 8.8, z: trap.z });
  }

  // 5. Interactive Street Stations (ATMs, Kiosks, Ferry Docks, Coral Park Hoops ring)
  const stationHandles: { spec: WorldStationSpec; group: THREE.Group; propSlot: THREE.Group }[] = [];
  for (const st of WORLD_STATIONS) {
    const g = new THREE.Group();
    const gy = getGroundHeight(st.x, st.z);
    g.position.set(st.x, gy, st.z);
    const col =
      st.kind === 'atm'
        ? 0x46f7b4
        : st.kind === 'ferry'
          ? 0x2cf3ff
          : st.kind === 'hoops'
            ? 0xff8a3d
            : st.kind === 'tools'
              ? 0xff9f43
              : 0xffcf5c;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1.1, 1.48, 24),
      new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false }),
    );
    ring.rotation.x = -Math.PI * 0.5;
    ring.position.y = 0.08;
    g.add(ring);

    const propSlot = new THREE.Group();
    g.add(propSlot);
    root.add(g);
    stationHandles.push({ spec: st, group: g, propSlot });
  }

  // 6. Everglade Junkyard & Salvage (fenced lot: office, repair shed, junk stacks, garbage)
  const junkPropSlots: THREE.Group[] = [];
  const junkyardGroup = new THREE.Group();
  const junkyardCx = (JUNK_YARD.fenceMinX + JUNK_YARD.fenceMaxX) * 0.5;
  const junkyardCz = (JUNK_YARD.fenceMinZ + JUNK_YARD.fenceMaxZ) * 0.5;
  {
    const jy = getGroundHeight(JUNK_YARD.depot.x, JUNK_YARD.depot.z);
    const yard = junkyardGroup;
    yard.position.set(0, jy, 0);
    const { fenceMinX: fx0, fenceMaxX: fx1, fenceMinZ: fz0, fenceMaxZ: fz1 } = JUNK_YARD;
    const yardW = fx1 - fx0;
    const yardD = fz1 - fz0;
    const yardCx = (fx0 + fx1) * 0.5;
    const yardCz = (fz0 + fz1) * 0.5;

    const gravelMat = new THREE.MeshStandardMaterial({ color: 0x6f675c, roughness: 1, metalness: 0.02 });
    const dirtMat = new THREE.MeshStandardMaterial({ color: 0x584f43, roughness: 1, metalness: 0 });
    const rustMats = [0x8a4a32, 0x6e5638, 0x596066, 0x7a3b3b].map(
      (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.92, metalness: 0.25 }),
    );
    const steelDarkMat = new THREE.MeshStandardMaterial({ color: 0x39404a, roughness: 0.7, metalness: 0.5 });
    const tireMatJ = new THREE.MeshStandardMaterial({ color: 0x17181c, roughness: 0.95 });
    const dumpMat = new THREE.MeshStandardMaterial({ color: 0x3d5a3a, roughness: 0.8, metalness: 0.35 });

    const jbox = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, ry = 0) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.rotation.y = ry;
      yard.add(m);
      return m;
    };

    // Gravel slab + gate apron + worn dirt patches / oil stains
    jbox(yardW + 0.6, 0.1, yardD + 0.6, gravelMat, yardCx, 0.05, yardCz);
    jbox(14, 0.08, 18, dirtMat, JUNK_YARD.fenceMaxX + 6, 0.04, JUNK_YARD.gate.centerZ);
    const stainMat = new THREE.MeshStandardMaterial({ color: 0x23211d, roughness: 1 });
    const patchSpots: Array<[number, number, number]> = [
      [-714, -168, 3.4], [-688, -150, 2.6], [-700, -140, 3.0], [-672, -176, 2.2], [-720, -160, 2.4], [-694, -182, 2.8],
    ];
    for (const [px, pz, pr] of patchSpots) {
      const stain = new THREE.Mesh(new THREE.CircleGeometry(pr, 18), (px + pz) % 2 === 0 ? stainMat : dirtMat);
      stain.rotation.x = -Math.PI / 2;
      stain.position.set(px, 0.12, pz);
      yard.add(stain);
    }

    // Chain-link fence: posts + diamond-mesh canvas panels (east side keeps the gate gap)
    const linkCanvas = document.createElement('canvas');
    linkCanvas.width = 128;
    linkCanvas.height = 128;
    const lctx = linkCanvas.getContext('2d')!;
    lctx.clearRect(0, 0, 128, 128);
    lctx.strokeStyle = 'rgba(175,188,200,0.95)';
    lctx.lineWidth = 2;
    for (let i = -128; i < 256; i += 16) {
      lctx.beginPath();
      lctx.moveTo(i, 0);
      lctx.lineTo(i + 128, 128);
      lctx.stroke();
      lctx.beginPath();
      lctx.moveTo(i + 128, 0);
      lctx.lineTo(i, 128);
      lctx.stroke();
    }
    const linkTex = new THREE.CanvasTexture(linkCanvas);
    linkTex.wrapS = THREE.RepeatWrapping;
    linkTex.wrapT = THREE.RepeatWrapping;
    linkTex.repeat.set(30, 1.6);
    const linkMat = new THREE.MeshBasicMaterial({
      map: linkTex,
      transparent: true,
      alphaTest: 0.12,
      side: THREE.DoubleSide,
      color: 0xaeb9c4,
    });
    const fencePanel = (x0: number, z0: number, x1: number, z1: number) => {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(len, 2.9), linkMat);
      panel.position.set((x0 + x1) * 0.5, 1.5, (z0 + z1) * 0.5);
      panel.rotation.y = Math.atan2(-(z1 - z0), x1 - x0) + (x1 === x0 ? Math.PI / 2 : 0);
      if (x1 === x0) panel.rotation.y = Math.PI / 2;
      yard.add(panel);
      const posts = Math.max(2, Math.round(len / 7));
      for (let i = 0; i <= posts; i++) {
        const t = i / posts;
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 3.1, 6), steelDarkMat);
        post.position.set(x0 + (x1 - x0) * t, 1.55, z0 + (z1 - z0) * t);
        yard.add(post);
      }
    };
    fencePanel(fx0, fz0, fx1, fz0); // north
    fencePanel(fx0, fz1, fx1, fz1); // south
    fencePanel(fx0, fz0, fx0, fz1); // west
    fencePanel(fx1, fz0, fx1, JUNK_YARD.gate.minZ); // east north of gate
    fencePanel(fx1, JUNK_YARD.gate.maxZ, fx1, fz1); // east south of gate
    // Sliding gate panel parked open along the inside of the east fence (north side)
    const gatePanel = new THREE.Mesh(new THREE.PlaneGeometry(15, 2.9), linkMat);
    gatePanel.position.set(fx1 - 0.45, 1.5, JUNK_YARD.gate.minZ - 7.6);
    gatePanel.rotation.y = Math.PI / 2;
    yard.add(gatePanel);
    jbox(0.18, 0.24, 15.4, steelDarkMat, fx1 - 0.45, 2.95, JUNK_YARD.gate.minZ - 7.6);

    // Office trailer (NW corner) with door, windows, steps and a painted sign
    const office = new THREE.Group();
    office.position.set(JUNK_YARD.office.x, 0, JUNK_YARD.office.z);
    yard.add(office);
    const trailerMat = new THREE.MeshStandardMaterial({ color: 0xd8d2c0, roughness: 0.75, metalness: 0.2 });
    const trailerBody = new THREE.Mesh(new THREE.BoxGeometry(11, 2.7, 5), trailerMat);
    trailerBody.position.y = 1.85;
    office.add(trailerBody);
    const trailerRoof = new THREE.Mesh(new THREE.BoxGeometry(11.5, 0.18, 5.5), steelDarkMat);
    trailerRoof.position.y = 3.28;
    office.add(trailerRoof);
    for (const [bx, bz] of [[-4.6, -1.9], [4.6, -1.9], [-4.6, 1.9], [4.6, 1.9]] as const) {
      const block = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.55, 0.7), dirtMat);
      block.position.set(bx, 0.28, bz);
      office.add(block);
    }
    const offDoor = new THREE.Mesh(new THREE.BoxGeometry(1.0, 2.1, 0.1), dumpMat);
    offDoor.position.set(2.5, 1.55, 2.55);
    office.add(offDoor);
    for (const wx of [-3.4, -0.6, 4.3]) {
      const win = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.95, 0.08), glassMatShared);
      win.position.set(wx, 2.15, 2.54);
      office.add(win);
    }
    const steps = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.5, 1.1), steelDarkMat);
    steps.position.set(2.5, 0.25, 3.2);
    office.add(steps);

    // Painted salvage sign on the office south face
    const signCanvas = document.createElement('canvas');
    signCanvas.width = 1024;
    signCanvas.height = 160;
    const sctx = signCanvas.getContext('2d')!;
    sctx.fillStyle = '#241d16';
    sctx.fillRect(0, 0, 1024, 160);
    sctx.strokeStyle = '#e8b23a';
    sctx.lineWidth = 8;
    sctx.strokeRect(8, 8, 1008, 144);
    sctx.fillStyle = '#f2e3bb';
    sctx.font = 'bold 62px sans-serif';
    sctx.textAlign = 'center';
    sctx.fillText('EVERGLADE SALVAGE', 512, 72);
    sctx.font = '34px sans-serif';
    sctx.fillStyle = '#e8b23a';
    sctx.fillText('TOW-IN · RECLAIM · U-PULL PARTS', 512, 124);
    const signTex = new THREE.CanvasTexture(signCanvas);
    signTex.colorSpace = THREE.SRGBColorSpace;
    const yardSign = new THREE.Mesh(
      new THREE.PlaneGeometry(9.5, 1.5),
      new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.7, metalness: 0.15 }),
    );
    yardSign.position.set(JUNK_YARD.office.x, 3.55, JUNK_YARD.office.z + 2.56);
    yard.add(yardSign);

    // Repair shed along the south fence: back/side walls, roof, front pillars, work lights
    const sh = JUNK_YARD.shed;
    const shedCx = (sh.minX + sh.maxX) * 0.5;
    const shedCz = (sh.minZ + sh.maxZ) * 0.5;
    const shedMat = new THREE.MeshStandardMaterial({ color: 0x4a4238, roughness: 0.85, metalness: 0.3 });
    jbox(sh.maxX - sh.minX, 4.4, 0.5, shedMat, shedCx, 2.2, sh.maxZ);
    jbox(0.5, 4.4, sh.maxZ - sh.minZ, shedMat, sh.minX, 2.2, shedCz);
    jbox(0.5, 4.4, sh.maxZ - sh.minZ, shedMat, sh.maxX, 2.2, shedCz);
    const shedRoof = jbox(sh.maxX - sh.minX + 1.2, 0.22, sh.maxZ - sh.minZ + 1.6, steelDarkMat, shedCx, 4.55, shedCz);
    shedRoof.rotation.x = 0.05;
    for (const px of [sh.minX + 0.4, shedCx, sh.maxX - 0.4]) {
      jbox(0.45, 4.4, 0.45, steelDarkMat, px, 2.2, sh.minZ + 0.25);
    }
    const shedSignBand = jbox(sh.maxX - sh.minX, 0.8, 0.18, rustMats[0], shedCx, 4.0, sh.minZ - 0.05);
    shedSignBand.rotation.y = 0;
    for (const lx of [shedCx - 5.5, shedCx + 5.5]) {
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.09, 0.3), interiorStripMat);
      lamp.position.set(lx, 4.15, shedCz);
      yard.add(lamp);
    }
    // Prop slots inside the shed (lift/toolbox/tire-rack clones in attachProps)
    for (const lx of [shedCx - 5.5, shedCx + 5.5]) {
      const slot = new THREE.Group();
      slot.position.set(lx, 0.12, shedCz + 1.2);
      yard.add(slot);
      junkPropSlots.push(slot);
    }

    // Dumpsters (lid ajar) + oil barrels
    const dumpster = (x: number, z: number, ry: number) => {
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      g.rotation.y = ry;
      const body = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.35, 2.2), dumpMat);
      body.position.y = 0.72;
      const lid = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.12, 2.2), steelDarkMat);
      lid.position.set(0, 1.55, -0.35);
      lid.rotation.x = -0.28;
      g.add(body, lid);
      yard.add(g);
    };
    dumpster(-706, -165, 0.1);
    dumpster(-684, -165, -0.06);
    const barrelGeo = new THREE.CylinderGeometry(0.42, 0.42, 1.05, 12);
    const barrelSpots: Array<[number, number]> = [
      [-702, -166], [-701.1, -166.6], [-701.6, -165.2], [-664, -130], [-663.2, -130.7], [-710, -183.5], [-676, -183.5],
    ];
    barrelSpots.forEach(([bx, bz], i) => {
      const b = new THREE.Mesh(barrelGeo, rustMats[i % rustMats.length]);
      b.position.set(bx, 0.55, bz);
      if (i === 5) b.rotation.z = Math.PI / 2;
      yard.add(b);
    });

    // Tire stacks (torus piles matching the solid colliders + dressing)
    const tireGeo = new THREE.TorusGeometry(0.52, 0.21, 8, 18);
    const tireStack = (x: number, z: number, count: number) => {
      for (let i = 0; i < count; i++) {
        const t = new THREE.Mesh(tireGeo, tireMatJ);
        t.rotation.x = Math.PI / 2;
        t.rotation.z = i * 0.7;
        t.position.set(x + (i % 2) * 0.12 - 0.06, 0.25 + i * 0.4, z);
        yard.add(t);
      }
    };
    tireStack(-720, -140, 4);
    tireStack(-678, -140, 4);
    tireStack(-664, -158, 3);
    tireStack(-720, -130, 3);

    // Crushed-cube stacks (matching solid colliders)
    const crushedStack = (x: number, z: number, levels: number, seed: number) => {
      for (let i = 0; i < levels; i++) {
        jbox(3.1 - i * 0.25, 0.95, 2.0, rustMats[(seed + i) % rustMats.length], x + (i % 2) * 0.3 - 0.15, 0.55 + i * 0.98, z, (seed + i) * 0.17);
      }
    };
    crushedStack(-712, -122, 2, 1);
    crushedStack(-664, -176, 2, 2);

    // Stacked junk-car husks against the west fence (crushed-slab bodies)
    const husk = (x: number, z: number, mat: THREE.Material, ry: number) => {
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      g.rotation.y = ry;
      const lower = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.75, 4.5), mat);
      lower.position.y = 0.55;
      const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.55, 2.2), glassMatShared);
      cabin.position.set(0, 1.15, 0.25);
      const upper = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.7, 4.5), mat);
      upper.position.y = 1.75;
      upper.rotation.y = 0.12;
      g.add(lower, cabin, upper);
      yard.add(g);
    };
    husk(-722.8, -172, rustMats[0], 0.04);
    husk(-722.8, -138, rustMats[2], -0.05);

    // Garbage piles: flattened cones + scattered debris (deterministic scatter)
    const garbageMat = new THREE.MeshStandardMaterial({ color: 0x5c5648, roughness: 1 });
    const garbageNormal = new THREE.MeshStandardMaterial({ color: 0x77694e, roughness: 1 });
    const pileSpots: Array<[number, number, number]> = [
      [-710, -160, 1.8], [-692, -136, 1.4], [-668, -168, 1.6], [-722, -148, 1.3], [-682, -180, 1.7], [-704, -129, 1.2],
    ];
    pileSpots.forEach(([px, pz, pr], pi) => {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(pr, pr * 0.55, 14), pi % 2 ? garbageMat : garbageNormal);
      cone.position.set(px, pr * 0.26, pz);
      yard.add(cone);
    });
    const debrisGeo = new THREE.BoxGeometry(0.5, 0.18, 0.35);
    for (let i = 0; i < 46; i++) {
      const hx = Math.sin(i * 127.1 + 311.7) * 43758.5453;
      const hz = Math.sin(i * 269.5 + 183.3) * 28001.8384;
      const bx = fx0 + 4 + (hx - Math.floor(hx)) * (yardW - 8);
      const bz = fz0 + 4 + (hz - Math.floor(hz)) * (yardD - 8);
      const d = new THREE.Mesh(debrisGeo, i % 3 === 0 ? rustMats[i % 4] : garbageNormal);
      d.position.set(bx, 0.2, bz);
      d.rotation.y = (i * 1.37) % Math.PI;
      d.rotation.z = ((i * 0.61) % 1) * 0.5;
      yard.add(d);
    }

    root.add(yard);
  }

  scene.add(root);

  return {
    root,
    attachProps(propsMap) {
      const rampSrc = propsMap.get('stunt_ramp_steel');
      if (rampSrc) {
        for (const entry of rampGroups.values()) {
          const inst = rampSrc.clone(true);
          inst.scale.set(entry.spec.width / 5.6, entry.spec.height / 2.15, entry.spec.length / 11.0);
          entry.group.add(inst);
          entry.fallback.visible = false;
        }
      }
      const caseSrc = propsMap.get('cash_stash_briefcase');
      if (caseSrc) {
        for (const sh of stashHandles) {
          const inst = caseSrc.clone(true);
          inst.scale.setScalar(1.35);
          sh.spinner.add(inst);
          sh.fallback.visible = false;
        }
      }
      const liftSrc = propsMap.get('garage_car_lift');
      const toolboxSrc = propsMap.get('garage_toolbox');
      const tireRackSrc = propsMap.get('garage_tire_rack');
      const spraySrc = propsMap.get('spray_paint');
      if (liftSrc || toolboxSrc || tireRackSrc || spraySrc) {
        for (const slot of garagePropSlots.values()) {
          if (liftSrc) {
            const inst = liftSrc.clone(true);
            inst.scale.setScalar(0.95);
            slot.lift.add(inst);
          }
          if (toolboxSrc) {
            const inst = toolboxSrc.clone(true);
            inst.scale.setScalar(0.95);
            slot.toolbox.add(inst);
          }
          if (tireRackSrc) {
            const inst = tireRackSrc.clone(true);
            inst.scale.setScalar(0.95);
            slot.tireRack.add(inst);
          }
          if (spraySrc) {
            const inst = spraySrc.clone(true);
            inst.scale.setScalar(1.4);
            slot.spray.add(inst);
          }
        }
      }
      // Junkyard repair-shed dressing (lift + toolbox + tire rack in each bay)
      if (liftSrc || toolboxSrc || tireRackSrc) {
        for (const slot of junkPropSlots) {
          if (liftSrc) {
            const inst = liftSrc.clone(true);
            inst.scale.setScalar(0.95);
            slot.add(inst);
          }
          if (toolboxSrc) {
            const inst = toolboxSrc.clone(true);
            inst.scale.setScalar(0.95);
            inst.position.set(2.6, 0, -0.6);
            slot.add(inst);
          }
          if (tireRackSrc) {
            const inst = tireRackSrc.clone(true);
            inst.scale.setScalar(0.95);
            inst.position.set(-2.6, 0, 0.5);
            slot.add(inst);
          }
        }
      }
      const atmSrc = propsMap.get('atm_terminal');
      const helmSrc = propsMap.get('boat_helm_console');
      const cartSrc = propsMap.get('coffee_cart');
      for (const sh of stationHandles) {
        if (sh.spec.kind === 'atm' && atmSrc) {
          const inst = atmSrc.clone(true);
          inst.position.set(0, 0, -1.2);
          sh.propSlot.add(inst);
        } else if (sh.spec.kind === 'ferry' && helmSrc) {
          const inst = helmSrc.clone(true);
          inst.position.set(0, 0, -1.4);
          inst.scale.setScalar(0.85);
          sh.propSlot.add(inst);
        } else if (sh.spec.kind === 'kiosk' && cartSrc) {
          const inst = cartSrc.clone(true);
          inst.position.set(0, 0, -1.3);
          inst.scale.setScalar(0.95);
          sh.propSlot.add(inst);
        }
      }
    },
    update(elapsed, manager, focusX, focusZ) {
      bayBeaconMat.opacity = 0.28 + 0.12 * Math.sin(elapsed * 2.2);
      // Respray sectional doors follow manager doorT (slides up behind the header);
      // the shared interior light rides the nearest bay the player is interacting with.
      let lightBay: { x: number; z: number; gy: number; t: number } | null = null;
      let lightBayD = 26 * 26;
      const bayCullSq = 340 * 340;
      const BAY_INTERIOR_CULL_SQ = 70 * 70;
      for (const handle of bayHandles) {
        const dx = handle.x - focusX;
        const dz = handle.z - focusZ;
        const dSq = dx * dx + dz * dz;
        const vis = dSq < bayCullSq;
        handle.group.visible = vis;
        if (!vis) continue;
        handle.interior.visible = dSq < BAY_INTERIOR_CULL_SQ;
        const rt = manager.getResprayRuntime(handle.id);
        const t = rt?.doorT ?? 0;
        handle.door.position.y = 0.06 + t * (RESPRAY_DOOR_HEIGHT - 0.55);
        handle.door.rotation.x = t * 0.16;
        const busy = rt !== null && rt.serviceLeft > 0;
        handle.ringMat.opacity = busy ? 0.8 + 0.2 * Math.sin(elapsed * 10) : 0.65;
        if (dSq < lightBayD && (t < 0.98 || busy)) {
          lightBayD = dSq;
          lightBay = { x: handle.x, z: handle.z, gy: handle.gy, t };
        }
      }
      if (lightBay) {
        bayInteriorLight.visible = true;
        bayInteriorLight.position.set(lightBay.x, lightBay.gy + 4.1, lightBay.z);
        bayInteriorLight.intensity = 55 * (1 - lightBay.t * 0.45);
      } else {
        bayInteriorLight.visible = false;
        bayInteriorLight.intensity = 0;
      }

      // Distance-cull Everglade Junkyard (~145 meshes), Stunt Ramps, Speed Traps, & Street Stations
      const jdx = junkyardCx - focusX;
      const jdz = junkyardCz - focusZ;
      const jdSq = jdx * jdx + jdz * jdz;
      junkyardGroup.visible = jdSq < 360 * 360;
      // Repair-shed GLB equipment only matters up close (the yard itself is ~60m across)
      const junkPropsVisible = jdSq < 110 * 110;
      for (let i = 0; i < junkPropSlots.length; i++) junkPropSlots[i].visible = junkPropsVisible;

      const rampCullSq = 320 * 320;
      for (const rg of rampGroups.values()) {
        const dx = rg.spec.x - focusX;
        const dz = rg.spec.z - focusZ;
        rg.group.visible = dx * dx + dz * dz < rampCullSq;
      }
      const trapCullSq = 260 * 260;
      for (let i = 0; i < speedTrapHandles.length; i++) {
        const st = speedTrapHandles[i];
        const dx = st.x - focusX;
        const dz = st.z - focusZ;
        st.group.visible = dx * dx + dz * dz < trapCullSq;
      }
      const stationCullSq = 240 * 240;
      for (let i = 0; i < stationHandles.length; i++) {
        const sh = stationHandles[i];
        const dx = sh.spec.x - focusX;
        const dz = sh.spec.z - focusZ;
        sh.group.visible = dx * dx + dz * dz < stationCullSq;
      }

      const cullSq = 240 * 240;
      for (const sh of stashHandles) {
        const collected = manager.collectedStashes.has(sh.id);
        if (collected) {
          sh.group.visible = false;
          continue;
        }
        const dx = sh.x - focusX;
        const dz = sh.z - focusZ;
        const vis = dx * dx + dz * dz < cullSq;
        sh.group.visible = vis;
        if (vis) {
          sh.spinner.rotation.y = elapsed * 1.9;
          sh.spinner.position.y = 0.72 + Math.sin(elapsed * 3.1 + sh.x) * 0.14;
        }
      }
    },
  };
}
