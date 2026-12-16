import * as THREE from 'three';
import { clamp, distXZ, lerp, lerpAngle, wrapAngle, yawFromDir } from '../core/math';
import type { TrafficCarState } from '../entities/traffic';
import type { VehicleState } from '../entities/vehicle';
import { JUNK_SLOTS, JUNK_YARD, getGroundHeight, isInJunkYard } from '../world/cityData';
import { getLaneByNodes, sampleRoadLane, type LaneGraph } from '../world/laneGraph';

/**
 * City tow service: when a traffic car or a player-fleet vehicle is wrecked and
 * abandoned on a street, the Everglade Junkyard tow truck drives out along the
 * lane graph, winches the wreck onto its flatbed, hauls it to a junkyard slot,
 * and unloads it there (traffic wrecks become stealable junkers; fleet wrecks
 * wait for reclaim). Pure logic here; visuals in createTowTruckMesh below.
 */

export type TowMode = 'idle' | 'toWreck' | 'loading' | 'toYard' | 'unloading' | 'returning';

export interface TowTruckState {
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  wheelSpin: number;
  mode: TowMode;
}

export type TowEvent =
  | { type: 'dispatched'; vehicleName: string; isPlayerVehicle: boolean; x: number; z: number }
  | { type: 'loaded'; vehicleName: string; isPlayerVehicle: boolean }
  | { type: 'deliveredTraffic'; car: TrafficCarState; slotIndex: number }
  | { type: 'deliveredVehicle'; vehicle: VehicleState; slotIndex: number }
  | { type: 'aborted' };

export interface TowStepParams {
  trafficCars: TrafficCarState[];
  activeTrafficCount: number;
  vehicles: VehicleState[];
  activeVehicleId: string | null;
  elapsed: number;
}

type TowTarget = { kind: 'traffic'; id: number } | { kind: 'vehicle'; id: string };

const SETTLE_SEC = 5; // wreck must sit still this long before dispatch (lets crashes settle)
const LOAD_SEC = 3.4;
const UNLOAD_SEC = 2.4;
const BED_BACK = 1.2; // meters behind truck center where a loaded wreck rides (deck center)
const BED_Y = 0.98; // flatbed deck height above ground
const TOW_CRUISE = 12.5;

interface Waypoint {
  x: number;
  z: number;
}

export class TowSystem {
  readonly truck: TowTruckState;
  private readonly graph: LaneGraph;
  private mode: TowMode = 'idle';
  private route: Waypoint[] = [];
  private routeIdx = 0;
  private target: TowTarget | null = null;
  private slotIndex = -1;
  private hook: Waypoint = { x: 0, z: 0 };
  private loadTimer = 0;
  private unloadTimer = 0;
  private loadFrom = { x: 0, z: 0, y: 0, yaw: 0 };
  private readonly settledSince = new Map<string, number>();
  private readonly carriedVehicles = new Set<string>();

  constructor(graph: LaneGraph) {
    this.graph = graph;
    this.truck = {
      x: JUNK_YARD.depot.x,
      y: getGroundHeight(JUNK_YARD.depot.x, JUNK_YARD.depot.z),
      z: JUNK_YARD.depot.z,
      yaw: JUNK_YARD.depot.yaw,
      speed: 0,
      wheelSpin: 0,
      mode: 'idle',
    };
  }

  isCarryingVehicle(id: string): boolean {
    return this.carriedVehicles.has(id);
  }

  private targetKey(t: TowTarget): string {
    return t.kind === 'traffic' ? `t:${t.id}` : `v:${t.id}`;
  }

  private findTraffic(id: number, cars: TrafficCarState[]): TrafficCarState | null {
    return cars.find((c) => c.id === id) ?? null;
  }

  private findVehicle(id: string, vehicles: VehicleState[]): VehicleState | null {
    return vehicles.find((v) => v.id === id) ?? null;
  }

  private nearestNode(x: number, z: number): number {
    let best = 0;
    let bestSq = Infinity;
    const nodes = this.graph.nodes;
    for (let i = 0; i < nodes.length; i++) {
      const dx = nodes[i].x - x;
      const dz = nodes[i].z - z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestSq) {
        bestSq = dSq;
        best = i;
      }
    }
    return best;
  }

  /** Lane-graph route (sampled waypoints) from one point to another via BFS over intersections. */
  private buildRoute(fromX: number, fromZ: number, toX: number, toZ: number): Waypoint[] {
    const nodes = this.graph.nodes;
    const start = this.nearestNode(fromX, fromZ);
    const goal = this.nearestNode(toX, toZ);
    const pts: Waypoint[] = [{ x: fromX, z: fromZ }];
    if (start === goal) {
      pts.push({ x: toX, z: toZ });
      return pts;
    }
    // BFS for the node path
    const prev = new Map<number, number>();
    const seen = new Set<number>([start]);
    const queue = [start];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      if (cur === goal) break;
      for (const nb of nodes[cur].neighbors) {
        if (!seen.has(nb)) {
          seen.add(nb);
          prev.set(nb, cur);
          queue.push(nb);
        }
      }
    }
    if (!prev.has(goal) && goal !== start) {
      pts.push({ x: toX, z: toZ });
      return pts;
    }
    const path: number[] = [];
    let cur: number | undefined = goal;
    while (cur !== undefined) {
      path.unshift(cur);
      if (cur === start) break;
      cur = prev.get(cur);
    }
    for (let i = 0; i + 1 < path.length; i++) {
      const lane = getLaneByNodes(this.graph, path[i], path[i + 1]);
      if (!lane) continue;
      const steps = Math.max(1, Math.ceil(lane.length / 9));
      for (let s = 1; s <= steps; s++) {
        const p = sampleRoadLane(lane, (s / steps) * lane.length);
        pts.push({ x: p.x, z: p.z });
      }
    }
    pts.push({ x: toX, z: toZ });
    return pts;
  }

  /** In-yard driving waypoints from the gate to a slot (aisles only, clear of salvage solids). */
  private yardRouteToSlot(slotIndex: number): Waypoint[] {
    const slot = JUNK_SLOTS[slotIndex];
    const pts: Waypoint[] = [
      { x: JUNK_YARD.apronMaxX + 2, z: JUNK_YARD.gate.centerZ },
      { x: JUNK_YARD.fenceMaxX - 4, z: JUNK_YARD.gate.centerZ },
      { x: slot.x, z: JUNK_YARD.gate.centerZ },
    ];
    if (slot.z < JUNK_YARD.gate.centerZ - 4) {
      pts.push({ x: slot.x, z: -168 });
    } else if (slot.z > JUNK_YARD.gate.centerZ + 4) {
      pts.push({ x: slot.x, z: -144 });
    }
    pts.push({ x: slot.x, z: slot.z });
    return pts;
  }

  private slotFree(slotIndex: number, params: TowStepParams, ignoreReserved = false): boolean {
    if (!ignoreReserved && slotIndex === this.slotIndex) return true;
    const slot = JUNK_SLOTS[slotIndex];
    for (const v of params.vehicles) {
      if (this.target?.kind === 'vehicle' && v.id === this.target.id) continue;
      if (distXZ(v.x, v.z, slot.x, slot.z) < 5.2) return false;
    }
    const lim = Math.min(params.trafficCars.length, Math.max(0, params.activeTrafficCount));
    for (let i = 0; i < lim; i++) {
      const c = params.trafficCars[i];
      if (c.beingTowed) continue;
      if (this.target?.kind === 'traffic' && c.id === this.target.id) continue;
      if (distXZ(c.x, c.z, slot.x, slot.z) < 5.2) return false;
    }
    return true;
  }

  private findFreeSlot(params: TowStepParams): number {
    for (let i = 0; i < JUNK_SLOTS.length; i++) {
      if (this.slotFree(i, params)) return i;
    }
    return -1;
  }

  private targetPos(t: TowTarget, params: TowStepParams): { x: number; z: number; yaw: number } | null {
    if (t.kind === 'traffic') {
      const c = this.findTraffic(t.id, params.trafficCars);
      return c ? { x: c.x, z: c.z, yaw: c.yaw } : null;
    }
    const v = this.findVehicle(t.id, params.vehicles);
    return v ? { x: v.x, z: v.z, yaw: v.yaw } : null;
  }

  private targetName(t: TowTarget, params: TowStepParams): string {
    if (t.kind === 'traffic') {
      const c = this.findTraffic(t.id, params.trafficCars);
      return c ? c.modelKind : 'car';
    }
    return this.findVehicle(t.id, params.vehicles)?.name ?? 'vehicle';
  }

  private targetStillValid(t: TowTarget, params: TowStepParams): boolean {
    if (t.kind === 'traffic') {
      const c = this.findTraffic(t.id, params.trafficCars);
      return !!c && c.wrecked && !c.beingTowed;
    }
    const v = this.findVehicle(t.id, params.vehicles);
    return !!v && v.wrecked && v.id !== params.activeVehicleId && !isInJunkYard(v.x, v.z);
  }

  /** Scan for settled wrecks and return the nearest due job (null while busy/no slot). */
  private discoverJob(params: TowStepParams): TowTarget | null {
    const due: TowTarget[] = [];
    const seenNow = new Set<string>();
    const consider = (t: TowTarget) => {
      const key = this.targetKey(t);
      seenNow.add(key);
      const since = this.settledSince.get(key);
      if (since === undefined) {
        this.settledSince.set(key, params.elapsed);
        return;
      }
      if (params.elapsed - since >= SETTLE_SEC) due.push(t);
    };
    const lim = Math.min(params.trafficCars.length, Math.max(0, params.activeTrafficCount));
    for (let i = 0; i < lim; i++) {
      const c = params.trafficCars[i];
      if (c.wrecked && !c.beingTowed && c.speed < 0.9) consider({ kind: 'traffic', id: c.id });
    }
    for (const v of params.vehicles) {
      if (
        v.wrecked &&
        v.id !== params.activeVehicleId &&
        !this.carriedVehicles.has(v.id) &&
        !isInJunkYard(v.x, v.z) &&
        Math.hypot(v.vx, v.vz) < 0.9
      ) {
        consider({ kind: 'vehicle', id: v.id });
      }
    }
    for (const key of [...this.settledSince.keys()]) {
      if (!seenNow.has(key)) this.settledSince.delete(key);
    }
    if (due.length === 0) return null;
    let best: TowTarget | null = null;
    let bestD = Infinity;
    for (const t of due) {
      const p = this.targetPos(t, params);
      if (!p) continue;
      const d = distXZ(this.truck.x, this.truck.z, p.x, p.z);
      if (d < bestD) {
        bestD = d;
        best = t;
      }
    }
    return best;
  }

  private bedPos(): { x: number; z: number } {
    const fx = Math.sin(this.truck.yaw);
    const fz = -Math.cos(this.truck.yaw);
    return { x: this.truck.x - fx * BED_BACK, z: this.truck.z - fz * BED_BACK };
  }

  private setTargetTransform(
    t: TowTarget,
    params: TowStepParams,
    x: number,
    z: number,
    y: number,
    yaw: number,
  ): void {
    if (t.kind === 'traffic') {
      const c = this.findTraffic(t.id, params.trafficCars);
      if (!c) return;
      c.x = x;
      c.z = z;
      c.y = y;
      c.yaw = yaw;
      c.vx = 0;
      c.vz = 0;
      c.speed = 0;
      c.pitchTilt = 0;
      c.rollTilt = 0;
      c.yawRate = 0;
      return;
    }
    const v = this.findVehicle(t.id, params.vehicles);
    if (!v) return;
    v.x = x;
    v.z = z;
    v.y = y;
    v.yaw = yaw;
    v.vx = 0;
    v.vz = 0;
    v.vy = 0;
    v.speed = 0;
    v.yawRate = 0;
    v.pitchTilt = 0;
    v.rollTilt = 0;
    v.pitchVel = 0;
    v.rollVel = 0;
  }

  /** Nearest unobstructed gap (m) to a vehicle ahead in the tow corridor; Infinity if clear. */
  private obstacleGap(params: TowStepParams, excludeTarget: boolean): number {
    const fx = Math.sin(this.truck.yaw);
    const fz = -Math.cos(this.truck.yaw);
    const rx = Math.cos(this.truck.yaw);
    const rz = Math.sin(this.truck.yaw);
    let best = Infinity;
    const scan = (x: number, z: number) => {
      const dx = x - this.truck.x;
      const dz = z - this.truck.z;
      const along = dx * fx + dz * fz;
      if (along < 0 || along > 16) return;
      const lat = Math.abs(dx * rx + dz * rz);
      if (lat < 2.4) best = Math.min(best, along - 6.0);
    };
    const lim = Math.min(params.trafficCars.length, Math.max(0, params.activeTrafficCount));
    for (let i = 0; i < lim; i++) {
      const c = params.trafficCars[i];
      if (c.beingTowed) continue;
      if (excludeTarget && this.target?.kind === 'traffic' && c.id === this.target.id) continue;
      const dx = c.x - this.truck.x;
      const dz = c.z - this.truck.z;
      if (dx * dx + dz * dz < 18 * 18) scan(c.x, c.z);
    }
    for (const v of params.vehicles) {
      if (this.carriedVehicles.has(v.id)) continue;
      if (excludeTarget && this.target?.kind === 'vehicle' && v.id === this.target.id) continue;
      const dx = v.x - this.truck.x;
      const dz = v.z - this.truck.z;
      if (dx * dx + dz * dz < 18 * 18) scan(v.x, v.z);
    }
    return best;
  }

  /** Steer along the route; returns distance to the final route point. */
  private driveRoute(dt: number, params: TowStepParams, excludeTarget: boolean): number {
    const truck = this.truck;
    if (this.routeIdx >= this.route.length) {
      truck.speed = Math.max(0, truck.speed - 6 * dt);
      return 0;
    }
    const goal = this.route[this.route.length - 1];
    const distFinal = distXZ(truck.x, truck.z, goal.x, goal.z);
    let wp = this.route[this.routeIdx];
    while (this.routeIdx < this.route.length - 1 && distXZ(truck.x, truck.z, wp.x, wp.z) < 4.5) {
      this.routeIdx++;
      wp = this.route[this.routeIdx];
    }
    const dx = wp.x - truck.x;
    const dz = wp.z - truck.z;
    const distWp = Math.hypot(dx, dz) || 0.001;
    const desiredYaw = yawFromDir(dx / distWp, dz / distWp);
    const yawDiff = Math.abs(wrapAngle(desiredYaw - truck.yaw));
    truck.yaw = lerpAngle(truck.yaw, desiredYaw, clamp(dt * 2.4, 0, 1));

    let desired = TOW_CRUISE;
    if (yawDiff > 0.45) desired = Math.min(desired, 5.5);
    if (distFinal < 22) desired = Math.min(desired, 1.4 + distFinal * 0.32);
    const gap = this.obstacleGap(params, excludeTarget);
    if (gap < 7) desired = Math.min(desired, Math.max(0, gap * 0.55));

    const accel = desired > truck.speed ? 3.0 : -6.5;
    truck.speed = clamp(truck.speed + accel * dt, 0, TOW_CRUISE);
    if (Math.abs(desired - truck.speed) < 0.4 && desired < truck.speed) {
      truck.speed = Math.max(desired, truck.speed - 6.5 * dt);
    }
    const fx = Math.sin(truck.yaw);
    const fz = -Math.cos(truck.yaw);
    truck.x += fx * truck.speed * dt;
    truck.z += fz * truck.speed * dt;
    truck.y = getGroundHeight(truck.x, truck.z);
    truck.wheelSpin += (truck.speed * dt) / 0.52;
    return distFinal;
  }

  private setRoute(pts: Waypoint[]): void {
    this.route = pts;
    this.routeIdx = pts.length > 1 ? 1 : 0;
  }

  private hookPointFor(p: { x: number; z: number; yaw: number }): Waypoint {
    const fx = Math.sin(p.yaw);
    const fz = -Math.cos(p.yaw);
    return { x: p.x - fx * 5.0, z: p.z - fz * 5.0 };
  }

  private abortToDepot(events: TowEvent[]): void {
    this.target = null;
    this.slotIndex = -1;
    this.carriedVehicles.clear();
    this.mode = 'returning';
    this.setRoute(this.buildRoute(this.truck.x, this.truck.z, JUNK_YARD.depot.x, JUNK_YARD.depot.z));
    events.push({ type: 'aborted' });
  }

  step(dt: number, params: TowStepParams): TowEvent[] {
    const events: TowEvent[] = [];
    const truck = this.truck;
    const safeDt = clamp(dt, 0.001, 0.05);
    // Keep wreck settle-timers fresh while busy so the next dispatch is immediate.
    if (this.mode !== 'idle') this.discoverJob(params);

    switch (this.mode) {
      case 'idle': {
        truck.speed = 0;
        if (distXZ(truck.x, truck.z, JUNK_YARD.depot.x, JUNK_YARD.depot.z) > 3) {
          this.mode = 'returning';
          this.setRoute(this.buildRoute(truck.x, truck.z, JUNK_YARD.depot.x, JUNK_YARD.depot.z));
          break;
        }
        truck.yaw = lerpAngle(truck.yaw, JUNK_YARD.depot.yaw, clamp(safeDt * 3, 0, 1));
        const job = this.discoverJob(params);
        if (job) {
          const slot = this.findFreeSlot(params);
          const p = this.targetPos(job, params);
          if (slot >= 0 && p) {
            this.target = job;
            this.slotIndex = slot;
            this.hook = this.hookPointFor(p);
            this.setRoute(this.buildRoute(truck.x, truck.z, this.hook.x, this.hook.z));
            this.mode = 'toWreck';
            events.push({
              type: 'dispatched',
              vehicleName: this.targetName(job, params),
              isPlayerVehicle: job.kind === 'vehicle',
              x: p.x,
              z: p.z,
            });
          }
        }
        break;
      }
      case 'toWreck': {
        const t = this.target;
        if (!t || !this.targetStillValid(t, params)) {
          this.abortToDepot(events);
          break;
        }
        const p = this.targetPos(t, params)!;
        const freshHook = this.hookPointFor(p);
        if (distXZ(freshHook.x, freshHook.z, this.route[this.route.length - 1].x, this.route[this.route.length - 1].z) > 4) {
          this.hook = freshHook;
          this.route[this.route.length - 1] = { ...freshHook };
        }
        const distFinal = this.driveRoute(safeDt, params, true);
        if (distFinal < 2.6 && truck.speed < 1.6) {
          truck.speed = 0;
          this.mode = 'loading';
          this.loadTimer = LOAD_SEC;
          this.loadFrom = { x: p.x, z: p.z, y: getGroundHeight(p.x, p.z), yaw: p.yaw };
          if (t.kind === 'traffic') {
            const c = this.findTraffic(t.id, params.trafficCars);
            if (c) {
              c.beingTowed = true;
              this.loadFrom.y = c.y;
            }
          } else {
            this.loadFrom.y = this.findVehicle(t.id, params.vehicles)?.y ?? this.loadFrom.y;
            this.carriedVehicles.add(t.id);
          }
          events.push({ type: 'loaded', vehicleName: this.targetName(t, params), isPlayerVehicle: t.kind === 'vehicle' });
        }
        break;
      }
      case 'loading': {
        const t = this.target;
        if (!t) {
          this.abortToDepot(events);
          break;
        }
        truck.speed = 0;
        this.loadTimer -= safeDt;
        const k = clamp(1 - this.loadTimer / LOAD_SEC, 0, 1);
        const ease = k * k * (3 - 2 * k);
        const bed = this.bedPos();
        const bedY = getGroundHeight(bed.x, bed.z) + BED_Y;
        this.setTargetTransform(
          t,
          params,
          lerp(this.loadFrom.x, bed.x, ease),
          lerp(this.loadFrom.z, bed.z, ease),
          lerp(this.loadFrom.y, bedY, ease),
          lerpAngle(this.loadFrom.yaw, truck.yaw, ease),
        );
        if (this.loadTimer <= 0) {
          // Haul via the lane graph to the yard gate apron, then aisle-drive to the slot.
          const gateOut = { x: JUNK_YARD.apronMaxX + 2, z: JUNK_YARD.gate.centerZ };
          const road = this.buildRoute(truck.x, truck.z, gateOut.x, gateOut.z);
          const yardLeg = this.yardRouteToSlot(this.slotIndex);
          this.setRoute([...road, ...yardLeg.slice(1)]);
          this.mode = 'toYard';
        }
        break;
      }
      case 'toYard': {
        const t = this.target;
        if (!t) {
          this.abortToDepot(events);
          break;
        }
        const distFinal = this.driveRoute(safeDt, params, false);
        const bed = this.bedPos();
        this.setTargetTransform(t, params, bed.x, bed.z, getGroundHeight(bed.x, bed.z) + BED_Y, truck.yaw);
        if (distFinal < 2.8 && truck.speed < 1.6) {
          if (!this.slotFree(this.slotIndex, params, true)) {
            const alt = this.findFreeSlot(params);
            if (alt >= 0) {
              this.slotIndex = alt;
              this.setRoute(this.yardRouteToSlot(alt));
              break;
            }
          }
          truck.speed = 0;
          this.mode = 'unloading';
          this.unloadTimer = UNLOAD_SEC;
          this.loadFrom = { x: bed.x, z: bed.z, y: getGroundHeight(bed.x, bed.z) + BED_Y, yaw: truck.yaw };
        }
        break;
      }
      case 'unloading': {
        const t = this.target;
        if (!t) {
          this.abortToDepot(events);
          break;
        }
        truck.speed = 0;
        this.unloadTimer -= safeDt;
        const k = clamp(1 - this.unloadTimer / UNLOAD_SEC, 0, 1);
        const ease = k * k * (3 - 2 * k);
        const slot = JUNK_SLOTS[this.slotIndex];
        this.setTargetTransform(
          t,
          params,
          lerp(this.loadFrom.x, slot.x, ease),
          lerp(this.loadFrom.z, slot.z, ease),
          lerp(this.loadFrom.y, getGroundHeight(slot.x, slot.z), ease),
          lerpAngle(this.loadFrom.yaw, slot.yaw, ease),
        );
        if (this.unloadTimer <= 0) {
          if (t.kind === 'traffic') {
            const c = this.findTraffic(t.id, params.trafficCars);
            if (c) c.beingTowed = false;
            events.push({ type: 'deliveredTraffic', car: c!, slotIndex: this.slotIndex });
          } else {
            const v = this.findVehicle(t.id, params.vehicles);
            if (v) {
              v.inJunkyard = true;
              events.push({ type: 'deliveredVehicle', vehicle: v, slotIndex: this.slotIndex });
            }
            this.carriedVehicles.delete(t.id);
          }
          this.target = null;
          this.slotIndex = -1;
          this.mode = 'returning';
          this.setRoute(this.buildRoute(truck.x, truck.z, JUNK_YARD.depot.x, JUNK_YARD.depot.z));
        }
        break;
      }
      case 'returning': {
        const distFinal = this.driveRoute(safeDt, params, false);
        if (distFinal < 3.5 && truck.speed < 2.2) {
          truck.speed = 0;
          this.mode = 'idle';
        }
        break;
      }
    }

    this.truck.mode = this.mode;
    return events;
  }
}

export interface TowTruckRenderer {
  root: THREE.Group;
  attachGltf?: (gltfRoot: THREE.Group) => void;
  sync: (truck: TowTruckState, elapsed: number, dt: number, focusX?: number, focusZ?: number) => void;
}

/** Procedural city flatbed tow truck (cab + deck + crane + amber beacon; local -Z forward). */
export function createTowTruckMesh(scene: THREE.Scene): TowTruckRenderer {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);
  const cabMat = new THREE.MeshStandardMaterial({ color: 0xf59b23, metalness: 0.35, roughness: 0.42 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x22262e, metalness: 0.55, roughness: 0.6 });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x8b95a3, metalness: 0.85, roughness: 0.38 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x10202f, metalness: 0.4, roughness: 0.12 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x141519, roughness: 0.9 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xc9d2de, metalness: 0.9, roughness: 0.25 });
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0xffa726,
    emissive: 0xff9500,
    emissiveIntensity: 0.4,
    roughness: 0.3,
  });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xfff3c4, emissive: 0xffedb0, emissiveIntensity: 0.9 });
  const tailRedMat = new THREE.MeshStandardMaterial({ color: 0x7a101c, emissive: 0xff2038, emissiveIntensity: 0.5 });

  const box = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = bodyGroup) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };

  // Chassis + flatbed deck (deck top at y=1.0; wrecks ride centered z=+1.2 in world bed math)
  box(2.3, 0.42, 7.6, darkMat, 0, 0.68, 0);
  box(2.36, 0.14, 4.9, steelMat, 0, 0.96, 1.25);
  for (const sx of [-1.12, 1.12]) box(0.08, 0.3, 4.9, darkMat, sx, 1.18, 1.25);
  // Cab + hood + glass band + roof cap
  box(2.28, 0.95, 1.9, cabMat, 0, 1.32, -2.35);
  box(2.05, 0.62, 1.75, glassMat, 0, 2.02, -2.35);
  box(2.14, 0.62, 1.5, cabMat, 0, 0.98, -3.55);
  box(2.20, 0.14, 1.84, cabMat, 0, 2.38, -2.35);
  // Livery stripe + beacon bar
  box(2.32, 0.22, 1.92, darkMat, 0, 1.12, -2.35);
  const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.42, 0.26, 12), beaconMat);
  beacon.position.set(0, 2.58, -2.35);
  bodyGroup.add(beacon);
  // Crane post behind cab + angled boom + cable/hook over the deck
  box(0.34, 1.5, 0.34, cabMat, 0, 1.85, -1.15);
  const boom = box(0.2, 0.24, 2.7, steelMat, 0, 2.72, 0.05);
  boom.rotation.x = 0.42;
  const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.1, 6), darkMat);
  cable.position.set(0, 2.55, 1.05);
  bodyGroup.add(cable);
  box(0.22, 0.3, 0.22, darkMat, 0, 1.95, 1.05);
  // Fuel tank + lights
  const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 1.5, 12), steelMat);
  tank.rotation.x = Math.PI / 2;
  tank.position.set(0.95, 0.62, -1.2);
  bodyGroup.add(tank);
  for (const sx of [-0.72, 0.72]) {
    box(0.5, 0.18, 0.08, headMat, sx, 1.02, -4.32);
    box(0.5, 0.16, 0.08, tailRedMat, sx, 0.92, 3.82);
  }
  // Wheels (front pair steered visually by truck yaw only; all spin with speed)
  const wheels: THREE.Object3D[] = [];
  let wheelRadius = 0.52;
  const beaconMats: THREE.MeshStandardMaterial[] = [beaconMat];
  const wheelGeo = new THREE.CylinderGeometry(0.52, 0.52, 0.34, 16);
  wheelGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.26, 0.26, 0.38, 10);
  hubGeo.rotateZ(Math.PI / 2);
  for (const [wx, wz] of [[-1.06, -2.7], [1.06, -2.7], [-1.06, 2.35], [1.06, 2.35]] as const) {
    const w = new THREE.Mesh(wheelGeo, tireMat);
    w.position.set(wx, 0.52, wz);
    bodyGroup.add(w);
    wheels.push(w);
    const hub = new THREE.Mesh(hubGeo, rimMat);
    hub.position.set(wx, 0.52, wz);
    bodyGroup.add(hub);
    wheels.push(hub);
  }

  root.rotation.order = 'YXZ';
  scene.add(root);

  return {
    root,
    attachGltf(gltfRoot) {
      bodyGroup.clear();
      wheels.length = 0;
      beaconMats.length = 0;
      wheelRadius = 0.46;
      gltfRoot.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        obj.castShadow = true;
        obj.receiveShadow = true;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (!(m instanceof THREE.MeshStandardMaterial)) continue;
          const mname = (m.name || '').toLowerCase();
          if (mname === 'glass') {
            m.transparent = true;
            m.opacity = 0.78;
            m.roughness = 0.08;
            m.needsUpdate = true;
          } else if (mname === 'amberbeacon') {
            m.emissive.setHex(0xff9500);
            m.emissiveIntensity = 0.4;
            beaconMats.push(m);
          } else if (mname === 'clearlens') {
            m.emissive.setHex(0xffedb0);
            m.emissiveIntensity = 0.85;
          } else if (mname === 'redlens') {
            m.emissive.setHex(0xff2038);
            m.emissiveIntensity = 0.45;
          }
        }
      });
      for (const wn of ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr']) {
        const wPivot = gltfRoot.getObjectByName(wn);
        if (wPivot) wheels.push(wPivot);
      }
      bodyGroup.add(gltfRoot);
    },
    sync(truck, elapsed, dt, focusX, focusZ) {
      if (focusX !== undefined && focusZ !== undefined) {
        const dx = truck.x - focusX;
        const dz = truck.z - focusZ;
        root.visible = dx * dx + dz * dz < 280 * 280;
        if (!root.visible) return;
      } else {
        root.visible = true;
      }
      root.position.set(truck.x, truck.y, truck.z);
      root.rotation.set(0, -truck.yaw, 0);
      const active = truck.mode !== 'idle';
      const intensity = active ? (Math.sin(elapsed * 9) > 0 ? 2.6 : 0.25) : 0.35;
      for (const bm of beaconMats) bm.emissiveIntensity = intensity;
      const spin = (truck.speed * dt) / wheelRadius;
      for (const w of wheels) w.rotation.x -= spin;
    },
  };
}
