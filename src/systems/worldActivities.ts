import * as THREE from 'three';
import { distXZ } from '../core/math';
import { speedToMph, type VehicleState } from '../entities/vehicle';
import type { InteriorPropKind } from '../world/assets';
import { STUNT_RAMPS, getGroundHeight, type StuntRampSpec } from '../world/cityData';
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

export type WorldStationKind = 'atm' | 'hoops' | 'kiosk' | 'ferry';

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
  { id: 'stash-airfield-north', label: 'Airfield Runway North Stash', district: 'sol-airfield', x: -860, z: -522, rewardCash: 1500 },
  { id: 'stash-airfield-hangar', label: 'Airfield Hangar Apron Case', district: 'sol-airfield', x: -885, z: -380, rewardCash: 1350 },
  { id: 'stash-precinct-plaza', label: 'Civic Plaza Evidence Case', district: 'midtown-medical', x: -255, z: -155, rewardCash: 1100 },
  { id: 'stash-starlight-studio', label: 'Starlight Studio Backlot Drop', district: 'starlight-key', x: 325, z: -420, rewardCash: 1300 },
  { id: 'stash-ocean-gym', label: 'South Beach Boardwalk Stash', district: 'ocean-drive', x: 158, z: 115, rewardCash: 950 },
  { id: 'stash-palmetto-north', label: 'Palmetto North Overlook Case', district: 'everglade-edge', x: -720, z: -610, rewardCash: 1200 },
  { id: 'stash-pelican-reef', label: 'Pelican Reef Lighthouse Cache', district: 'pelican-cay', x: 534, z: -380, rewardCash: 1650 },
];

export const RESPRAY_BAYS: ResprayBaySpec[] = [
  { id: 'bay-sol-customs', name: 'Sol Coast Customs Bay', district: 'everglade-edge', x: -560, z: -155, cost: 100 },
  { id: 'bay-port-sol', name: 'Port Sol Harbor Garage', district: 'port-sol', x: -560, z: 225, cost: 100 },
  { id: 'bay-downtown', name: 'Biscayne Express Respray', district: 'downtown-biscayne', x: -200, z: -110, cost: 100 },
  { id: 'bay-north-beach', name: 'North Beach Paint & Tune', district: 'north-beach', x: 70, z: -290, cost: 100 },
  { id: 'bay-key-sol', name: 'Key Sol Island Valet Bay', district: 'key-sol', x: 262, z: -176, cost: 100 },
  { id: 'bay-bayview', name: 'Bayview Ridge Service Bay', district: 'bayview-heights', x: -20, z: -650, cost: 100 },
  { id: 'bay-emerald-cay', name: 'Emerald Cay Casino Valet Bay', district: 'emerald-cay', x: 472, z: -165, cost: 100 },
  { id: 'bay-pelican-reef', name: 'Pelican Reef Boathouse Spray', district: 'pelican-cay', x: 472, z: -348, cost: 100 },
  { id: 'bay-airfield-hangar', name: 'Sol Airfield Hangar Respray', district: 'sol-airfield', x: -828, z: -290, cost: 100 },
];

export const SPEED_TRAPS: SpeedTrapSpec[] = [
  { id: 'trap-ocean-drive', name: 'Ocean Drive Radar', district: 'ocean-drive', x: 140, z: -60, targetMph: 105, rewardCash: 750 },
  { id: 'trap-causeway', name: 'Key Sol Causeway Arch', district: 'key-sol', x: 200, z: -200, targetMph: 115, rewardCash: 950 },
  { id: 'trap-north-bridge', name: 'North Bay Bridge Sprint', district: 'starlight-key', x: 200, z: -380, targetMph: 120, rewardCash: 1050 },
  { id: 'trap-palmetto', name: 'Palmetto Expressway Straight', district: 'everglade-edge', x: -740, z: -200, targetMph: 125, rewardCash: 1100 },
  { id: 'trap-bayview', name: 'Bayview Blvd Top-Speed', district: 'bayview-heights', x: -200, z: -650, targetMph: 115, rewardCash: 1000 },
  { id: 'trap-marina', name: 'Marina Blvd Waterfront', district: 'marina-cove', x: -110, z: 160, targetMph: 100, rewardCash: 800 },
  { id: 'trap-sunset-ridge', name: 'Sunset Ridge Descent', district: 'sunset-hills', x: -560, z: -330, targetMph: 110, rewardCash: 900 },
  { id: 'trap-starlight', name: 'Starlight Key Straight', district: 'starlight-key', x: 390, z: -384, targetMph: 95, rewardCash: 850 },
  { id: 'trap-airfield-runway', name: 'Airfield Executive Runway', district: 'sol-airfield', x: -860, z: -410, targetMph: 135, rewardCash: 1400 },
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

export class WorldActivityManager {
  public collectedStashes = new Set<string>();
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

  // 3. Drive-In Respray & Heat-Clear Bays (glowing neon magenta/orange drive-in pad + overhead arch)
  const bayArchMat = new THREE.MeshStandardMaterial({ color: 0x1a202c, metalness: 0.75, roughness: 0.3 });
  const bayNeonMat = new THREE.MeshStandardMaterial({
    color: 0xff8a3d,
    emissive: 0xff8a3d,
    emissiveIntensity: 1.8,
  });
  const bayRingMat = new THREE.MeshBasicMaterial({
    color: 0xff8a3d,
    transparent: true,
    opacity: 0.65,
    side: THREE.DoubleSide,
  });
  for (const bay of RESPRAY_BAYS) {
    const g = new THREE.Group();
    const gy = getGroundHeight(bay.x, bay.z);
    g.position.set(bay.x, gy, bay.z);
    const ring = new THREE.Mesh(new THREE.RingGeometry(3.6, 4.4, 28), bayRingMat);
    ring.rotation.x = -Math.PI * 0.5;
    ring.position.y = 0.08;
    g.add(ring);

    for (const sx of [-4.2, 4.2]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.32, 4.2, 0.32), bayArchMat);
      post.position.set(sx, 2.1, 0);
      g.add(post);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.45, 0.42), bayArchMat);
    beam.position.set(0, 4.2, 0);
    const neon = new THREE.Mesh(new THREE.BoxGeometry(8.4, 0.12, 0.48), bayNeonMat);
    neon.position.set(0, 3.92, 0);
    g.add(beam, neon);
    root.add(g);
  }

  // 4. Speed Trap Radar Cameras (roadside poles with cyan sensor flash)
  const trapPoleMat = new THREE.MeshStandardMaterial({ color: 0x262e3d, metalness: 0.8, roughness: 0.3 });
  const trapGlowMat = new THREE.MeshStandardMaterial({
    color: 0x2cf3ff,
    emissive: 0x2cf3ff,
    emissiveIntensity: 2.0,
  });
  for (const trap of SPEED_TRAPS) {
    const g = new THREE.Group();
    const gy = getGroundHeight(trap.x, trap.z);
    g.position.set(trap.x + 8.8, gy, trap.z);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 4.4, 8), trapPoleMat);
    pole.position.y = 2.2;
    const camBox = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.5, 0.55), trapPoleMat);
    camBox.position.y = 4.45;
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.15, 12), trapGlowMat);
    lens.rotation.z = Math.PI * 0.5;
    lens.position.set(-0.32, 4.45, 0);
    g.add(pole, camBox, lens);
    root.add(g);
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
            : 0xffcf5c;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1.1, 1.48, 24),
      new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.72, side: THREE.DoubleSide }),
    );
    ring.rotation.x = -Math.PI * 0.5;
    ring.position.y = 0.08;
    g.add(ring);

    const propSlot = new THREE.Group();
    g.add(propSlot);
    root.add(g);
    stationHandles.push({ spec: st, group: g, propSlot });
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
