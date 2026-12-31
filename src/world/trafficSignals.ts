import { AVENUE_XS, STREET_ZS, avenueHalfWidth } from './cityData';
import type { OutdoorTrafficSignalSpec } from './types';

export type SignalAspect = 'green' | 'yellow' | 'red';
export type TravelAxis = 'ns' | 'ew';

export interface IntersectionSignalState {
  /** Signal aspect for North-South avenue traffic (traveling along Z). */
  nsLight: SignalAspect;
  /** Signal aspect for East-West cross-street traffic (traveling along X). */
  ewLight: SignalAspect;
  /** Walk phase for pedestrians walking North-South (crossing the East-West street). */
  nsPedWalk: boolean;
  /** Walk phase for pedestrians walking East-West (crossing the North-South avenue). */
  ewPedWalk: boolean;
  /** Seconds remaining until the active green/yellow/clearance sub-phase ends. */
  phaseTimeRemaining: number;
}

export interface SignalizedIntersection {
  /** Matching TrafficNode id on the 9x9 grid (iz * AVENUE_XS.length + ix). */
  nodeId: number;
  ix: number;
  iz: number;
  x: number;
  z: number;
  phaseOffset: number;
}

/**
 * Standard 4-phase urban signal timing (26s cycle):
 *   0.0 ..  9.0 : N-S Green  (Ped N-S Walk 0.0..6.5)   | E-W Red
 *   9.0 .. 11.5 : N-S Yellow (Ped Don't Walk)          | E-W Red
 *  11.5 .. 13.0 : All-Red Clearance                    | All-Red Clearance
 *  13.0 .. 22.0 : N-S Red                              | E-W Green (Ped E-W Walk 13.0..19.5)
 *  22.0 .. 24.5 : N-S Red                              | E-W Yellow (Ped Don't Walk)
 *  24.5 .. 26.0 : All-Red Clearance                    | All-Red Clearance
 */
export const SIGNAL_GREEN_SEC = 9.0;
export const SIGNAL_YELLOW_SEC = 2.5;
export const SIGNAL_ALL_RED_SEC = 1.5;
export const SIGNAL_HALF_CYCLE_SEC = SIGNAL_GREEN_SEC + SIGNAL_YELLOW_SEC + SIGNAL_ALL_RED_SEC; // 13.0s
export const SIGNAL_CYCLE_SEC = SIGNAL_HALF_CYCLE_SEC * 2; // 26.0s
export const SIGNAL_PED_WALK_SEC = 6.5;

/** Evaluates a single signalized intersection's live aspect at simulation time `elapsed`. */
export function evaluateSignalPhase(elapsed: number, phaseOffset: number): IntersectionSignalState {
  const raw = (elapsed + phaseOffset) % SIGNAL_CYCLE_SEC;
  const t = raw < 0 ? raw + SIGNAL_CYCLE_SEC : raw;

  if (t < SIGNAL_GREEN_SEC) {
    return {
      nsLight: 'green',
      ewLight: 'red',
      nsPedWalk: t < SIGNAL_PED_WALK_SEC,
      ewPedWalk: false,
      phaseTimeRemaining: SIGNAL_GREEN_SEC - t,
    };
  }
  if (t < SIGNAL_GREEN_SEC + SIGNAL_YELLOW_SEC) {
    return {
      nsLight: 'yellow',
      ewLight: 'red',
      nsPedWalk: false,
      ewPedWalk: false,
      phaseTimeRemaining: SIGNAL_GREEN_SEC + SIGNAL_YELLOW_SEC - t,
    };
  }
  if (t < SIGNAL_HALF_CYCLE_SEC) {
    return {
      nsLight: 'red',
      ewLight: 'red',
      nsPedWalk: false,
      ewPedWalk: false,
      phaseTimeRemaining: SIGNAL_HALF_CYCLE_SEC - t,
    };
  }

  const t2 = t - SIGNAL_HALF_CYCLE_SEC;
  if (t2 < SIGNAL_GREEN_SEC) {
    return {
      nsLight: 'red',
      ewLight: 'green',
      nsPedWalk: false,
      ewPedWalk: t2 < SIGNAL_PED_WALK_SEC,
      phaseTimeRemaining: SIGNAL_GREEN_SEC - t2,
    };
  }
  if (t2 < SIGNAL_GREEN_SEC + SIGNAL_YELLOW_SEC) {
    return {
      nsLight: 'red',
      ewLight: 'yellow',
      nsPedWalk: false,
      ewPedWalk: false,
      phaseTimeRemaining: SIGNAL_GREEN_SEC + SIGNAL_YELLOW_SEC - t2,
    };
  }
  return {
    nsLight: 'red',
    ewLight: 'red',
    nsPedWalk: false,
    ewPedWalk: false,
    phaseTimeRemaining: SIGNAL_HALF_CYCLE_SEC - t2,
  };
}

/**
 * Single source of truth for all signalized city intersections.
 * Read identically by 3D traffic light gantries (`streetProps.ts`),
 * AI traffic (`traffic.ts`), and sidewalk crosswalk pedestrians (`pedestrians.ts`).
 */
export class TrafficSignalController {
  private readonly byNodeId = new Map<number, SignalizedIntersection>();
  private readonly byGridKey = new Map<number, SignalizedIntersection>();
  readonly intersections: SignalizedIntersection[] = [];

  constructor(signals?: readonly OutdoorTrafficSignalSpec[]) {
    const cols = AVENUE_XS.length;
    if (signals && signals.length > 0) {
      // Match every physical signal gantry to its exact grid intersection (gantry stands at its north-west kerb)
      for (const sig of signals) {
        let bestIx = -1;
        let bestIz = -1;
        let bestDistSq = Infinity;
        for (let ix = 0; ix < AVENUE_XS.length; ix++) {
          for (let iz = 0; iz < STREET_ZS.length; iz++) {
            const dx = AVENUE_XS[ix] - avenueHalfWidth(AVENUE_XS[ix], STREET_ZS[iz] - 9.4) - 1.4 - sig.x;
            const dz = STREET_ZS[iz] - 9.4 - sig.z;
            const dSq = dx * dx + dz * dz;
            if (dSq < bestDistSq) {
              bestDistSq = dSq;
              bestIx = ix;
              bestIz = iz;
            }
          }
        }
        if (bestIx >= 0 && bestIz >= 0 && bestDistSq < 16) {
          this.register(bestIx, bestIz, cols, sig.phaseOffset);
        }
      }
    } else {
      for (let ix = 0; ix < AVENUE_XS.length; ix++) {
        for (let iz = 0; iz < STREET_ZS.length; iz++) {
          if ((ix + iz) % 2 === 0) {
            this.register(ix, iz, cols, (ix * 3 + iz * 5) * 1.9);
          }
        }
      }
    }
  }

  private register(ix: number, iz: number, cols: number, phaseOffset: number): void {
    const nodeId = iz * cols + ix;
    if (this.byNodeId.has(nodeId)) return;
    const entry: SignalizedIntersection = {
      nodeId,
      ix,
      iz,
      x: AVENUE_XS[ix],
      z: STREET_ZS[iz],
      phaseOffset,
    };
    this.byNodeId.set(nodeId, entry);
    this.byGridKey.set(ix * 64 + iz, entry);
    this.intersections.push(entry);
  }

  isSignalizedNode(nodeId: number): boolean {
    return this.byNodeId.has(nodeId);
  }

  getIntersectionByNode(nodeId: number): SignalizedIntersection | undefined {
    return this.byNodeId.get(nodeId);
  }

  getIntersectionByGrid(ix: number, iz: number): SignalizedIntersection | undefined {
    return this.byGridKey.get(ix * 64 + iz);
  }

  getStateForNode(nodeId: number, elapsed: number): IntersectionSignalState | null {
    const entry = this.byNodeId.get(nodeId);
    if (!entry) return null;
    return evaluateSignalPhase(elapsed, entry.phaseOffset);
  }

  getStateForGrid(ix: number, iz: number, elapsed: number): IntersectionSignalState | null {
    const entry = this.byGridKey.get(ix * 64 + iz);
    if (!entry) return null;
    return evaluateSignalPhase(elapsed, entry.phaseOffset);
  }

  /** Returns the traffic light color facing vehicles traveling along `axis` ('ns' or 'ew'), or null if unsignalized. */
  getVehicleAspect(nodeId: number, axis: TravelAxis, elapsed: number): SignalAspect | null {
    const st = this.getStateForNode(nodeId, elapsed);
    if (!st) return null;
    return axis === 'ns' ? st.nsLight : st.ewLight;
  }

  /**
   * Returns whether pedestrians walking along `walkAxis` ('ns' = crossing E-W street, 'ew' = crossing N-S avenue)
   * have a WALK phase. Unsignalized intersections return `true` (pedestrians yield by gap check).
   */
  canPedestrianWalk(nodeId: number, walkAxis: TravelAxis, elapsed: number): boolean {
    const st = this.getStateForNode(nodeId, elapsed);
    if (!st) return true;
    return walkAxis === 'ns' ? st.nsPedWalk : st.ewPedWalk;
  }
}

export function createTrafficSignalController(
  signals?: readonly OutdoorTrafficSignalSpec[],
): TrafficSignalController {
  return new TrafficSignalController(signals);
}
