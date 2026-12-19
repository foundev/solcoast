import * as THREE from 'three';
import { VEHICLE_MAX_HP_TABLE } from '../core/health';
import {
  clamp,
  createRng,
  distXZ,
  lerp,
  lerpAngle,
  wrapAngle,
  yawFromDir,
  type AABB,
  type OBB2D,
} from '../core/math';
import { resolveCarVsBuildingSAT, resolveCarVsCarSAT, resolveCarVsObbSAT } from '../core/physics';
import { DynamicPointGrid, forEachNearbyAABB, forEachNearbyOBB } from '../core/spatialGrid';
import type { ReflectionsQuality } from '../systems/graphicsSettings';
import type { CarModelKind } from '../world/assets';
import { getGroundHeight, isDeepWater } from '../world/cityData';
import {
  buildLaneGraph,
  getLaneByNodes,
  sampleConnector,
  sampleLookaheadOnRoute,
  sampleRoadLane,
  type IntersectionConnector,
  type LaneGraph,
  type RoadLane,
} from '../world/laneGraph';
import { createLightGlowTexture } from '../world/postfx';
import { createContactShadowTexture } from '../world/textures';
import type { TrafficSignalController } from '../world/trafficSignals';
import type { TrafficNode } from '../world/types';
import { createSculptedTrafficBodyGeometry } from './carGeometry';
import type { VehicleState } from './vehicle';

export interface TrafficCarState {
  id: number;
  modelKind: CarModelKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  yawRate: number;
  mass: number;
  /** Seconds remaining in free-skid crash physics after a heavy collision */
  stunnedTimer: number;
  pitchTilt: number;
  rollTilt: number;
  suspOffset: number;
  speed: number;
  cruiseSpeed: number;
  color: number;
  fromNode: number;
  toNode: number;
  progress: number;
  /** Directed road lane id in LaneGraph (-1 if uninitialized) */
  laneId: number;
  /** Active Bezier intersection connector id (-1 while driving on a straight road lane) */
  connectorId: number;
  /** Pre-selected upcoming Bezier intersection connector id (used for turn blinkers & corner braking) */
  nextConnectorId: number;
  /** Arc-length distance (meters) along the active lane or Bezier connector */
  distAlong: number;
  /** Turn indicator state: -1 = left blinker, 0 = off, +1 = right blinker */
  turnSignal: -1 | 0 | 1;
  /** True while braking or holding stopped at a signal/obstacle (lights up rear brake lamps) */
  braking: boolean;
  /** Seconds spent waiting behind a stationary vehicle in-lane (triggers smooth lateral bypass) */
  blockedTimer: number;
  /** Smooth temporary lateral lane offset (meters, negative = left) while bypassing a parked car */
  lateralOffset: number;
  /** Cumulative wheel rotation angle (radians) */
  wheelSpin: number;
  lastImpactSpeed: number;
  lastImpactX: number;
  lastImpactZ: number;
  lastImpactNx: number;
  lastImpactNz: number;
  lastHitPropObb: OBB2D | null;
  hp: number;
  maxHp: number;
  wrecked: boolean;
  /** Continuous seconds spent (nearly) stopped while lane-driving; drives deadlock aging/curb-yield recovery */
  stuckTimer: number;
  /** True while the city tow truck is carrying this wreck (traffic sim & recycling must leave it alone) */
  beingTowed: boolean;
}

export interface TrafficStepContext {
  elapsed?: number;
  signals?: TrafficSignalController | null;
  laneGraph?: LaneGraph | null;
  playerPos?: { x: number; z: number; onFoot: boolean } | null;
  activeCount?: number;
  activePedCount?: number;
}

const TRAFFIC_MODELS: CarModelKind[] = ['taxi', 'suv', 'ev', 'coupe', 'gt', 'jdm', 'spyder'];

const TRAFFIC_COLORS = [
  0xeaeef2, // Glacier Pearl White
  0x222730, // Obsidian Metallic
  0x9aa2ac, // GT Silver Metallic
  0x4a525d, // Gunmetal Slate
  0x1a3454, // Deep Sapphire Blue
  0x941e28, // Crimson Metallic
  0xc8cdd4, // Liquid Platinum
  0x181c22, // Jet Black
  0x7c7468, // Titanium Bronze
  0x244238, // British Racing Green
  0x2c4a6b, // Coastal Steel Blue
  0x6b2834, // Deep Burgundy
  0x848b94, // Nardo Grey
  0xb5a68e, // Warm Champagne
];

export const TRAFFIC_RENDER_DIST = 225;
const TRAFFIC_RECYCLE_DIST = 320;
const TRAFFIC_SPAWN_MIN = 230;
const TRAFFIC_SPAWN_MAX = 305;

// Industry-standard IDM (Intelligent Driver Model) longitudinal parameters
const IDM_A_MAX = 2.6; // m/s^2 comfortable urban acceleration
const IDM_B_COMF = 3.4; // m/s^2 comfortable braking
const IDM_B_MAX = 10.5; // m/s^2 emergency braking
const IDM_S0 = 2.8; // m minimum standstill bumper-to-bumper gap
const IDM_T = 1.25; // s safe time headway
const HALF_CAR_LEN = 2.28; // m
const TURN_SIGNAL_LOOKAHEAD = 26.0; // m before stop line to start blinking
const TWO_SQRT_AB = 2 * Math.sqrt(IDM_A_MAX * IDM_B_COMF);

// Cached lane graphs per blueprint node array (zero rebuild cost per frame!)
const laneGraphCache = new WeakMap<readonly TrafficNode[], LaneGraph>();

export function getOrBuildLaneGraph(nodes: readonly TrafficNode[]): LaneGraph {
  let cached = laneGraphCache.get(nodes);
  if (!cached) {
    cached = buildLaneGraph(nodes);
    laneGraphCache.set(nodes, cached);
  }
  return cached;
}

/** Deterministic route choice at an intersection, gently preferring straight travel like real urban traffic. */
function pickNextConnector(car: TrafficCarState, lane: RoadLane, graph: LaneGraph): number {
  const outs = lane.outgoingConnectors;
  if (outs.length === 0) return -1;
  if (outs.length === 1) return outs[0];

  const hash = Math.abs(
    Math.imul(car.id + 13, 2654435761) ^
      Math.imul(lane.id + 7, 1597334677) ^
      Math.imul(Math.floor(car.x + car.z) + 1024, 3812015801),
  );
  // Real city drivers continue straight ~55% of the time when a straight option exists
  const straightId = outs.find((cid) => graph.connectors[cid].turnKind === 'straight');
  if (straightId !== undefined && hash % 100 < 55) {
    return straightId;
  }
  return outs[hash % outs.length];
}

/** Evaluates IDM longitudinal acceleration for an obstacle at net bumper gap `gap` with relative closing speed `dv`. */
function computeIdmInteraction(v: number, gap: number, dv: number, minGap = IDM_S0, headway = IDM_T): number {
  const sStar = minGap + Math.max(0, v * headway + (v * dv) / TWO_SQRT_AB);
  const effGap = Math.max(gap, 0.2);
  const ratio = sStar / effGap;
  return -IDM_A_MAX * ratio * ratio;
}

export function createTrafficCars(nodes: TrafficNode[], count = 48): TrafficCarState[] {
  trafficRecycleCursor = 0;
  const rng = createRng(991122);
  const cars: TrafficCarState[] = [];
  if (nodes.length === 0) return cars;

  const graph = getOrBuildLaneGraph(nodes);
  if (graph.lanes.length === 0) return cars;

  // Identify central & coastal lanes so the player's starting neighborhood has lively traffic immediately
  const coreLanes: RoadLane[] = [];
  for (const lane of graph.lanes) {
    const midX = (lane.startX + lane.endX) * 0.5;
    const midZ = (lane.startZ + lane.endZ) * 0.5;
    if (midX >= -240 && midZ >= -240) {
      coreLanes.push(lane);
    }
  }

  for (let i = 0; i < count; i++) {
    const preferCore = coreLanes.length > 0 && i % 5 < 2;
    let chosenLane: RoadLane | null = null;
    let chosenDist = 0;
    let chosenPos = { x: 0, z: 0, yaw: 0 };

    for (let attempt = 0; attempt < 16; attempt++) {
      const lane =
        preferCore && attempt < 9
          ? coreLanes[Math.floor(rng() * coreLanes.length)]
          : graph.lanes[Math.floor(rng() * graph.lanes.length)];
      const frac = 0.1 + rng() * 0.72;
      const dist = frac * lane.length;
      const pos = sampleRoadLane(lane, dist);

      let crowded = false;
      for (let j = 0; j < cars.length; j++) {
        const dx = cars[j].x - pos.x;
        const dz = cars[j].z - pos.z;
        if (dx * dx + dz * dz < 18 * 18) {
          crowded = true;
          break;
        }
      }
      chosenLane = lane;
      chosenDist = dist;
      chosenPos = pos;
      if (!crowded) break;
    }

    if (!chosenLane) continue;
    const modelKind = TRAFFIC_MODELS[i % TRAFFIC_MODELS.length];
    const cruiseSpeed = Math.min(chosenLane.speedLimit + 1.5, 11.5 + rng() * 5.0);
    const initSpeed = Math.min(cruiseSpeed, 10 + rng() * 4.5);
    const mass =
      modelKind === 'suv'
        ? 2150
        : modelKind === 'taxi' || modelKind === 'ev'
          ? 1720
          : 1520;

    const maxHp = VEHICLE_MAX_HP_TABLE[modelKind];
    const car: TrafficCarState = {
      id: i,
      modelKind,
      x: chosenPos.x,
      y: getGroundHeight(chosenPos.x, chosenPos.z),
      z: chosenPos.z,
      vx: Math.sin(chosenPos.yaw) * initSpeed,
      vz: -Math.cos(chosenPos.yaw) * initSpeed,
      yaw: chosenPos.yaw,
      yawRate: 0,
      mass,
      stunnedTimer: 0,
      pitchTilt: 0,
      rollTilt: 0,
      suspOffset: 0,
      speed: initSpeed,
      cruiseSpeed,
      color: modelKind === 'taxi' ? 0xf5b81d : TRAFFIC_COLORS[i % TRAFFIC_COLORS.length],
      fromNode: chosenLane.fromNode,
      toNode: chosenLane.toNode,
      progress: clamp(chosenDist / chosenLane.length, 0, 1),
      laneId: chosenLane.id,
      connectorId: -1,
      nextConnectorId: -1,
      distAlong: chosenDist,
      turnSignal: 0,
      braking: false,
      blockedTimer: 0,
      lateralOffset: 0,
      wheelSpin: rng() * Math.PI * 2,
      lastImpactSpeed: 0,
      lastImpactX: chosenPos.x,
      lastImpactZ: chosenPos.z,
      lastImpactNx: 0,
      lastImpactNz: 1,
      lastHitPropObb: null,
      hp: maxHp,
      maxHp,
      wrecked: false,
      stuckTimer: 0,
      beingTowed: false,
    };
    car.nextConnectorId = pickNextConnector(car, chosenLane, graph);
    cars.push(car);
  }
  return cars;
}

export function findNearestTrafficCar(
  x: number,
  z: number,
  cars: TrafficCarState[],
  maxRange = 5.8,
  activeCount = cars.length,
): { car: TrafficCarState; dist: number } | null {
  let best: TrafficCarState | null = null;
  let bestDist = maxRange;
  const lim = Math.min(cars.length, Math.max(0, activeCount));
  for (let i = 0; i < lim; i++) {
    const c = cars[i];
    const d = distXZ(x, z, c.x, c.z);
    if (d <= bestDist) {
      bestDist = d;
      best = c;
    }
  }
  return best ? { car: best, dist: bestDist } : null;
}

/**
 * Relocates a commandeered AI traffic car slot to a distant road lane (>220m away)
 * so the player drives the taken car as a full VehicleState while street traffic stays lively.
 */
export function relocateTrafficCarAway(
  car: TrafficCarState,
  nodes: TrafficNode[],
  avoidX: number,
  avoidZ: number,
): void {
  if (nodes.length === 0) return;
  const graph = getOrBuildLaneGraph(nodes);
  if (graph.lanes.length === 0) return;

  let chosenLane: RoadLane | null = null;
  let bestDistSq = -1;
  for (let i = 0; i < graph.lanes.length; i++) {
    const lane = graph.lanes[(i + car.id * 7) % graph.lanes.length];
    const mx = (lane.startX + lane.endX) * 0.5;
    const mz = (lane.startZ + lane.endZ) * 0.5;
    const dSq = (mx - avoidX) * (mx - avoidX) + (mz - avoidZ) * (mz - avoidZ);
    if (dSq > 240 * 240 && dSq < 460 * 460) {
      chosenLane = lane;
      break;
    }
    if (dSq > bestDistSq) {
      bestDistSq = dSq;
      chosenLane = lane;
    }
  }
  if (!chosenLane) chosenLane = graph.lanes[0];
  const distAlong = chosenLane.length * 0.25;
  const pos = sampleRoadLane(chosenLane, distAlong);
  car.fromNode = chosenLane.fromNode;
  car.toNode = chosenLane.toNode;
  car.laneId = chosenLane.id;
  car.connectorId = -1;
  car.distAlong = distAlong;
  car.progress = 0.25;
  car.nextConnectorId = pickNextConnector(car, chosenLane, graph);
  car.x = pos.x;
  car.z = pos.z;
  car.y = getGroundHeight(pos.x, pos.z);
  car.yaw = pos.yaw;
  car.yawRate = 0;
  const spd = Math.min(car.cruiseSpeed, chosenLane.speedLimit);
  car.vx = Math.sin(pos.yaw) * spd;
  car.vz = -Math.cos(pos.yaw) * spd;
  car.speed = spd;
  car.stunnedTimer = 0;
  car.pitchTilt = 0;
  car.rollTilt = 0;
  car.suspOffset = 0;
  car.turnSignal = 0;
  car.braking = false;
  car.blockedTimer = 0;
  car.lateralOffset = 0;
  car.hp = car.maxHp;
  car.wrecked = false;
  car.stuckTimer = 0;
  car.beingTowed = false;
  car.lastHitPropObb = null;
}

let trafficRecycleCursor = 0;

/**
 * Invisibly recycles a distant AI traffic car (> TRAFFIC_RECYCLE_DIST away) onto an
 * uncrowded road lane in the outer horizon ring [TRAFFIC_SPAWN_MIN, TRAFFIC_SPAWN_MAX]
 * around the player so every avenue stays lively without cars ever popping into view.
 */
function recycleTrafficNearFocus(
  car: TrafficCarState,
  cars: TrafficCarState[],
  graph: LaneGraph,
  playerVehicles: VehicleState[],
  focusX: number,
  focusZ: number,
): void {
  const lLen = graph.lanes.length;
  if (lLen === 0) return;
  const minSq = TRAFFIC_SPAWN_MIN * TRAFFIC_SPAWN_MIN;
  const maxSq = TRAFFIC_SPAWN_MAX * TRAFFIC_SPAWN_MAX;
  const start = trafficRecycleCursor % lLen;
  trafficRecycleCursor = (trafficRecycleCursor + 11) % lLen;

  for (let step = 0; step < lLen; step++) {
    const lane = graph.lanes[(start + step) % lLen];
    const t = 0.2 + ((car.id * 17 + step * 13) % 50) / 100;
    const dist = t * lane.length;
    const pos = sampleRoadLane(lane, dist);
    const dSq = (pos.x - focusX) * (pos.x - focusX) + (pos.z - focusZ) * (pos.z - focusZ);
    if (dSq < minSq || dSq > maxSq) continue;

    let clear = true;
    for (let j = 0; j < cars.length; j++) {
      const o = cars[j];
      if (o === car) continue;
      const dx = o.x - pos.x;
      const dz = o.z - pos.z;
      if (dx * dx + dz * dz < 20 * 20) {
        clear = false;
        break;
      }
    }
    if (!clear) continue;
    for (let j = 0; j < playerVehicles.length; j++) {
      const pv = playerVehicles[j];
      const dx = pv.x - pos.x;
      const dz = pv.z - pos.z;
      if (dx * dx + dz * dz < 24 * 24) {
        clear = false;
        break;
      }
    }
    if (!clear) continue;

    car.fromNode = lane.fromNode;
    car.toNode = lane.toNode;
    car.laneId = lane.id;
    car.connectorId = -1;
    car.distAlong = dist;
    car.progress = t;
    car.nextConnectorId = pickNextConnector(car, lane, graph);
    car.x = pos.x;
    car.z = pos.z;
    car.y = getGroundHeight(pos.x, pos.z);
    car.yaw = pos.yaw;
    car.yawRate = 0;
    const spd = Math.min(car.cruiseSpeed, lane.speedLimit, 9.5);
    car.speed = spd;
    car.vx = Math.sin(pos.yaw) * spd;
    car.vz = -Math.cos(pos.yaw) * spd;
    car.pitchTilt = 0;
    car.rollTilt = 0;
    car.suspOffset = 0;
    car.turnSignal = 0;
    car.braking = false;
    car.blockedTimer = 0;
    car.lateralOffset = 0;
    car.hp = car.maxHp;
    car.wrecked = false;
    car.stuckTimer = 0;
    car.beingTowed = false;
    car.lastHitPropObb = null;
    return;
  }
}

/**
 * Projects a recovered post-crash traffic car onto the closest directed road lane & distance
 * aligned with its current heading so cars resume driving smoothly without snapping across lanes!
 */
function reattachTrafficToNearestLane(car: TrafficCarState, graph: LaneGraph): void {
  if (graph.lanes.length === 0) return;
  const cFx = Math.sin(car.yaw);
  const cFz = -Math.cos(car.yaw);
  let bestLane = graph.lanes[0];
  let bestDist = 0;
  let bestScore = Infinity;

  for (let i = 0; i < graph.lanes.length; i++) {
    const lane = graph.lanes[i];
    const proj = clamp(
      (car.x - lane.startX) * lane.dirX + (car.z - lane.startZ) * lane.dirZ,
      0,
      lane.length * 0.92,
    );
    const px = lane.startX + lane.dirX * proj;
    const pz = lane.startZ + lane.dirZ * proj;
    const dSq = (car.x - px) * (car.x - px) + (car.z - pz) * (car.z - pz);
    const align = lane.dirX * cFx + lane.dirZ * cFz;
    const score = dSq + (1 - align) * 6;
    if (score < bestScore) {
      bestScore = score;
      bestLane = lane;
      bestDist = proj;
    }
  }

  car.laneId = bestLane.id;
  car.connectorId = -1;
  car.fromNode = bestLane.fromNode;
  car.toNode = bestLane.toNode;
  car.distAlong = bestDist;
  car.progress = clamp(bestDist / bestLane.length, 0, 1);
  car.nextConnectorId = pickNextConnector(car, bestLane, graph);
  car.speed = Math.min(car.speed, 2.5);
  car.yawRate = 0;
  car.blockedTimer = 0;
  car.lateralOffset = 0;
  car.stuckTimer = 0;
}

/** Ensures a car's directed lane/connector state stays synchronized if tests mutate fromNode/toNode/progress. */
function ensureSyncedLaneState(car: TrafficCarState, graph: LaneGraph): RoadLane | null {
  if (car.connectorId >= 0) {
    const conn = graph.connectors[car.connectorId];
    if (conn) return graph.lanes[conn.fromLaneId] ?? null;
    car.connectorId = -1;
  }

  let lane = car.laneId >= 0 ? graph.lanes[car.laneId] : null;
  if (!lane || lane.fromNode !== car.fromNode || lane.toNode !== car.toNode) {
    lane = getLaneByNodes(graph, car.fromNode, car.toNode) ?? graph.lanes[0] ?? null;
    if (!lane) return null;
    car.laneId = lane.id;
    car.connectorId = -1;
    car.distAlong = clamp(car.progress, 0, 1) * lane.length;
    car.nextConnectorId = pickNextConnector(car, lane, graph);
  }
  if (car.nextConnectorId < 0 || graph.connectors[car.nextConnectorId]?.fromLaneId !== lane.id) {
    car.nextConnectorId = pickNextConnector(car, lane, graph);
  }
  return lane;
}

const trafficGrid = new DynamicPointGrid(20, 128, 512);
const trafficPedGrid = new DynamicPointGrid(14, 256, 512);
const trafficPlayerVehicleGrid = new DynamicPointGrid(16, 128, 512);

export function stepTraffic(
  cars: TrafficCarState[],
  nodes: TrafficNode[],
  playerVehicles: VehicleState[],
  dt: number,
  colliders: AABB[] = [],
  propObbs: OBB2D[] = [],
  focusX?: number,
  focusZ?: number,
  pedestrians?: ReadonlyArray<{ x: number; z: number; ragdollMode: string }>,
  context?: TrafficStepContext,
): void {
  const count =
    context?.activeCount !== undefined
      ? Math.min(cars.length, Math.max(0, context.activeCount))
      : cars.length;
  if (count === 0) return;
  const safeDt = clamp(dt, 0.001, 0.05);
  const recycleSq = TRAFFIC_RECYCLE_DIST * TRAFFIC_RECYCLE_DIST;
  const renderDistSq = TRAFFIC_RENDER_DIST * TRAFFIC_RENDER_DIST;
  let recycledThisStep = 0;

  const graph = context?.laneGraph ?? getOrBuildLaneGraph(nodes);
  const signals = context?.signals ?? null;
  const elapsed = context?.elapsed ?? 0;
  const playerPos = context?.playerPos ?? null;

  const pedLim =
    pedestrians && context?.activePedCount !== undefined
      ? Math.min(pedestrians.length, Math.max(0, context.activePedCount))
      : (pedestrians?.length ?? 0);

  // Build O(N) spatial hashes once per tick for active neighbor/pedestrian/vehicle/SAT lookups!
  trafficGrid.rebuild(cars, count);
  if (playerVehicles.length > 0) {
    trafficPlayerVehicleGrid.rebuild(playerVehicles, playerVehicles.length);
  }
  if (pedestrians && pedLim > 0) {
    trafficPedGrid.rebuild(pedestrians, pedLim);
  }

  // 1. Advance either IDM+PurePursuit lane-graph AI or free-skidding post-crash rigid-body physics
  for (let i = 0; i < count; i++) {
    const car = cars[i];
    car.lastImpactSpeed = 0;
    car.lastHitPropObb = null;

    // Invisible horizon recycling keeps bustling traffic around the player across all districts
    let distFocusSq = 0;
    if (
      focusX !== undefined &&
      focusZ !== undefined &&
      !car.beingTowed &&
      (car.stunnedTimer <= 0 || car.wrecked) &&
      recycledThisStep < 2
    ) {
      const dfx = car.x - focusX;
      const dfz = car.z - focusZ;
      distFocusSq = dfx * dfx + dfz * dfz;
      if (distFocusSq > recycleSq) {
        recycleTrafficNearFocus(car, cars, graph, playerVehicles, focusX, focusZ);
        recycledThisStep++;
        const nfx = car.x - focusX;
        const nfz = car.z - focusZ;
        distFocusSq = nfx * nfx + nfz * nfz;
      }
    }

    if (car.beingTowed) {
      // On the tow truck's flatbed: the tow system owns this transform until unload.
      car.vx = 0;
      car.vz = 0;
      car.speed = 0;
      car.braking = false;
      car.turnSignal = 0;
      continue;
    }

    if (car.stunnedTimer > 0 || car.wrecked) {
      // Free-skidding arcade crash physics: car spins & slides freely on its tires, then settles cleanly to a stop
      car.stunnedTimer = Math.max(0, car.stunnedTimer - safeDt);
      car.braking = !car.wrecked;
      car.turnSignal = 0;
      const prevX = car.x;
      const prevZ = car.z;

      const skidDecay = car.wrecked ? -4.2 : -3.2;
      car.vx *= Math.exp(skidDecay * safeDt);
      car.vz *= Math.exp(skidDecay * safeDt);
      car.yawRate *= Math.exp(-3.6 * safeDt);
      const spd = Math.hypot(car.vx, car.vz);
      if (spd > 28) {
        const s = 28 / spd;
        car.vx *= s;
        car.vz *= s;
      }
      car.x += car.vx * safeDt;
      car.z += car.vz * safeDt;
      car.yaw = wrapAngle(car.yaw + car.yawRate * safeDt);

      // Bounce solidly off nearby building walls & outdoor street props & stay out of deep water
      forEachNearbyAABB(colliders, car.x, car.z, 4.0, (box) => {
        const hit = resolveCarVsBuildingSAT(car, box);
        if (hit.hit && hit.closingSpeed > 1.2) {
          car.lastImpactSpeed = Math.max(car.lastImpactSpeed, hit.closingSpeed);
          car.lastImpactX = hit.contactX;
          car.lastImpactZ = hit.contactZ;
          car.lastImpactNx = hit.nx;
          car.lastImpactNz = hit.nz;
          car.suspOffset = -0.09;
        }
      });
      let bestPropImpact = 0;
      forEachNearbyOBB(propObbs, car.x, car.z, 4.0, (obb) => {
        const hit = resolveCarVsObbSAT(car, obb);
        if (hit.hit && hit.closingSpeed > 1.2) {
          if (hit.closingSpeed > bestPropImpact) {
            bestPropImpact = hit.closingSpeed;
            car.lastHitPropObb = obb;
          }
          car.lastImpactSpeed = Math.max(car.lastImpactSpeed, hit.closingSpeed);
          car.lastImpactX = hit.contactX;
          car.lastImpactZ = hit.contactZ;
          car.lastImpactNx = hit.nx;
          car.lastImpactNz = hit.nz;
          car.suspOffset = -0.08;
        }
      });
      if (isDeepWater(car.x, car.z)) {
        car.x = prevX;
        car.z = prevZ;
        car.vx *= -0.3;
        car.vz *= -0.3;
      }

      car.y = getGroundHeight(car.x, car.z);
      car.speed = Math.hypot(car.vx, car.vz);
      car.pitchTilt = lerp(car.pitchTilt, 0, clamp(safeDt * 7, 0, 1));
      car.rollTilt = lerp(car.rollTilt, clamp(car.yawRate * 0.04, -0.1, 0.1), clamp(safeDt * 8, 0, 1));
      car.suspOffset = lerp(car.suspOffset, 0, clamp(safeDt * 9, 0, 1));

      if (!car.wrecked && car.stunnedTimer <= 0) {
        if (car.speed > 1.8) {
          car.stunnedTimer = 0.25;
        } else {
          reattachTrafficToNearestLane(car, graph);
        }
      }
      continue;
    }

    const activeLane = ensureSyncedLaneState(car, graph);
    if (!activeLane) continue;
    const activeConn: IntersectionConnector | null =
      car.connectorId >= 0 ? (graph.connectors[car.connectorId] ?? null) : null;
    const nextConn: IntersectionConnector | null =
      !activeConn && car.nextConnectorId >= 0 ? (graph.connectors[car.nextConnectorId] ?? null) : null;

    // Continuous stopped time (deadlock aging): resets as soon as the car rolls again.
    if (car.speed < 0.4) car.stuckTimer += safeDt;
    else car.stuckTimer = 0;

    const fx = Math.sin(car.yaw);
    const fz = -Math.cos(car.yaw);
    const rx = Math.cos(car.yaw);
    const rz = Math.sin(car.yaw);

    // Desired free-flow speed respects road hierarchy and active Bezier curvature speed cap
    const baseLimit = activeConn ? activeConn.maxSpeed : activeLane.speedLimit;
    const v0 = Math.min(car.cruiseSpeed, baseLimit);
    const v = car.speed;

    // Free-road IDM acceleration term
    const speedRatio = v / Math.max(0.5, v0);
    const aFree = IDM_A_MAX * (1 - speedRatio * speedRatio * speedRatio * speedRatio);
    let minIntAccel = 0; // Most restrictive interaction term (<= 0)
    let hasStopConstraint = false;
    let stoppedForSignalOrPed = false;
    let stationaryBlockerAhead = false;
    let headOnThreat = false;
    let headOnOtherId = Infinity;

    const applyConstraint = (gap: number, vLead: number, minGap = IDM_S0, headway = IDM_T) => {
      const aInt = computeIdmInteraction(v, gap, v - vLead, minGap, headway);
      if (aInt < minIntAccel) minIntAccel = aInt;
      if (gap < minGap + 3.5 && vLead < 0.8) hasStopConstraint = true;
    };

    // 1a. Upcoming turn speed-limit lookahead & turn indicator activation
    if (activeConn) {
      car.turnSignal = activeConn.turnKind === 'left' ? -1 : activeConn.turnKind === 'right' ? 1 : 0;
    } else if (nextConn) {
      const distToStopLine = activeLane.length - car.distAlong;
      if (distToStopLine <= TURN_SIGNAL_LOOKAHEAD) {
        car.turnSignal = nextConn.turnKind === 'left' ? -1 : nextConn.turnKind === 'right' ? 1 : 0;
      } else {
        car.turnSignal = 0;
      }

      // Smooth kinematic corner-entry deceleration before entering a left/right turn connector
      if (nextConn.maxSpeed < v0 && distToStopLine > 0 && distToStopLine < 28) {
        if (v > nextConn.maxSpeed) {
          const reqDecel = (v * v - nextConn.maxSpeed * nextConn.maxSpeed) / (2 * Math.max(distToStopLine, 1.5));
          if (reqDecel > 0.4) {
            minIntAccel = Math.min(minIntAccel, -Math.min(IDM_B_MAX, reqDecel + 0.4) - aFree);
          }
        }
      }
    } else {
      car.turnSignal = 0;
    }

    // 1b. Traffic signal stop-line compliance (4-phase N-S / E-W with yellow-light commitment zone)
    if (!activeConn && signals) {
      const aspect = signals.getVehicleAspect(activeLane.toNode, activeLane.axis, elapsed);
      if (aspect === 'red' || aspect === 'yellow') {
        const bumperGapToLine = activeLane.length - car.distAlong - HALF_CAR_LEN;
        let mustStop = false;
        if (aspect === 'red') {
          // Stop if front bumper hasn't already crossed well past the stop line
          mustStop = bumperGapToLine > -1.2 && bumperGapToLine < 34;
        } else {
          // Yellow commitment zone: stop if comfortable braking distance fits before stop line
          const comfortableStopDist = (v * v) / (2 * 4.2);
          mustStop = bumperGapToLine > 1.2 && bumperGapToLine < 34 && bumperGapToLine >= comfortableStopDist * 0.72;
        }
        if (mustStop) {
          const effGap = Math.max(0.05, bumperGapToLine);
          applyConstraint(effGap, 0, 1.2, 0.55);
          // Crisp stop-line braking floor eliminates asymptotic IDM creep right before the crosswalk
          if (effGap < 18) {
            const stopDecel = (v * v) / (2 * Math.max(effGap - 0.6, 0.25)) + 0.5;
            minIntAccel = Math.min(minIntAccel, -Math.min(IDM_B_MAX, stopDecel) - aFree);
          }
          if (effGap < 2.2 && v < 1.5) {
            minIntAccel = -IDM_B_MAX - aFree;
          }
          stoppedForSignalOrPed = true;
        }
      }
    }

    // 1b-bis. Don't-enter-the-box spillback guard: hold at the stop line while the exit lane
    // is queued back to the intersection, so cross traffic can keep flowing through the junction.
    // (A car held this way for >10s eventually enters anyway, preventing permanent starvation
    // when the exit lane is legitimately parked-full downstream.)
    if (!activeConn && nextConn) {
      const distToLine = activeLane.length - car.distAlong;
      if (distToLine < 16 && distToLine > 0 && car.stuckTimer < 10) {
        const exitLane = graph.lanes[nextConn.toLaneId];
        let exitBlocked = false;
        trafficGrid.forEachIndexInRadius(car.x, car.z, 34, (j) => {
          if (exitBlocked || i === j) return;
          const o = cars[j];
          if (o.speed >= 3.0) return;
          if (o.connectorId === nextConn.id && o.distAlong > nextConn.length - 11) exitBlocked = true;
          else if (o.connectorId < 0 && o.laneId === exitLane.id && o.distAlong < 11) exitBlocked = true;
        });
        if (!exitBlocked) {
          for (const pv of playerVehicles) {
            const pvSpeed = Math.hypot(pv.vx, pv.vz);
            if (pvSpeed >= 3.0) continue;
            const relX = pv.x - exitLane.startX;
            const relZ = pv.z - exitLane.startZ;
            const along = relX * exitLane.dirX + relZ * exitLane.dirZ;
            const lat = Math.abs(relX * exitLane.rightX + relZ * exitLane.rightZ);
            if (along > -2 && along < 11 && lat < 2.6) {
              exitBlocked = true;
              break;
            }
          }
        }
        if (exitBlocked) {
          applyConstraint(Math.max(0.2, distToLine - HALF_CAR_LEN), 0, 1.2, 0.8);
          stoppedForSignalOrPed = true;
        }
      }
    }

    // 1c. Spatial-hash AI car-following, intersection conflict-zone yielding & left-turn yielding
    const approachingStop = !activeConn && activeLane.length - car.distAlong < 14;
    // Commit rule: once a car is inside its connector it clears the box — it never stops
    // mid-junction to yield (left-turn/conflict/cross-traffic yields are approach-only).
    const enteringLeftTurn = approachingStop && nextConn?.turnKind === 'left';

    // Gap acceptance before entering the box: hold at the line while any fast vehicle is
    // bearing down on a conflicting approach lane (cars already inside are handled below).
    // Window scales with the crosser's speed so a left turn never starts in front of a
    // vehicle that will reach the box before the turn clears.
    if (approachingStop && nextConn && nextConn.conflictingConnectorIds.length > 0) {
      const conflictFromLanes = new Set<number>();
      for (const cid of nextConn.conflictingConnectorIds) {
        conflictFromLanes.add(graph.connectors[cid].fromLaneId);
      }
      let holdForGap = false;
      trafficGrid.forEachIndexInRadius(car.x, car.z, 48, (j) => {
        if (holdForGap || i === j) return;
        const o = cars[j];
        if (o.connectorId >= 0 || o.speed <= 2) return;
        if (!conflictFromLanes.has(o.laneId)) return;
        if (car.stuckTimer > 8 && o.speed < 8) return; // aged override vs slow traffic only
        const oLane = graph.lanes[o.laneId];
        if (!oLane) return;
        const oDistToLine = oLane.length - o.distAlong;
        if (oDistToLine < o.speed * 2.3 + 10) holdForGap = true;
      });
      if (holdForGap) {
        applyConstraint(Math.max(0.2, activeLane.length - car.distAlong - HALF_CAR_LEN), 0, 1.4, 1.0);
        stoppedForSignalOrPed = true;
      }
    }

    trafficGrid.forEachIndexInRadius(car.x, car.z, 26, (j) => {
      if (i === j) return;
      const other = cars[j];

      const dx = other.x - car.x;
      const dz = other.z - car.z;
      const dSq = dx * dx + dz * dz;
      if (dSq > 26 * 26) return;
      const dist = Math.sqrt(dSq) || 0.001;
      const fwdProj = dx * fx + dz * fz;
      const latProj = Math.abs(dx * rx + dz * rz);
      const oFx = Math.sin(other.yaw);
      const oFz = -Math.cos(other.yaw);
      const headingDot = fx * oFx + fz * oFz;

      // Mid-turn following: a car inside its connector brakes for its leader on the shared
      // connector or the exit lane even while headings differ through the turn arc.
      if (activeConn && fwdProj > 0.4 && latProj < 3.4) {
        const samePath =
          other.connectorId === car.connectorId ||
          (other.connectorId < 0 && other.laneId === activeConn.toLaneId);
        if (samePath) {
          const netGap = fwdProj - HALF_CAR_LEN * 2;
          const vLead = Math.max(0, other.vx * fx + other.vz * fz);
          applyConstraint(netGap, vLead);
          return;
        }
      }

      // Same-lane / same-connector car-following via IDM (wider footprint when angled or stopped in lane)
      const followLat = other.speed < 2.5 || headingDot < 0.85 ? 3.15 : 2.65;
      if (fwdProj > 0.4 && headingDot > 0.45 && latProj < followLat) {
        const netGap = fwdProj - HALF_CAR_LEN * 2;
        const vLead = Math.max(0, other.vx * fx + other.vz * fz);
        if (other.stunnedTimer > 0) {
          applyConstraint(netGap, 0, 3.2, 1.3);
        } else {
          applyConstraint(netGap, vLead);
        }
        if (other.speed < 0.8 && netGap < 7.5 && other.stunnedTimer <= 0) {
          stationaryBlockerAhead = true;
        }
        return;
      }

      // Head-on obstacle blocking our lane (e.g. spun-out car)
      if (fwdProj > 0.5 && headingDot < -0.65 && latProj < 2.2 && dist < 13) {
        headOnThreat = true;
        if (other.id < headOnOtherId) headOnOtherId = other.id;
        applyConstraint(fwdProj - HALF_CAR_LEN * 2, 0, 3.0, 1.2);
        return;
      }

      // Intersection conflict-zone occupancy (approach-only, per the commit rule): never
      // enter a connector while another car is crossing a conflicting path inside the box.
      const plannedConn = approachingStop ? nextConn : null;
      if (plannedConn && other.connectorId >= 0) {
        const isConflict = plannedConn.conflictingConnectorIds.includes(other.connectorId);
        if (isConflict) {
          const gapToConflict = Math.max(0.2, activeLane.length - car.distAlong - HALF_CAR_LEN);
          applyConstraint(gapToConflict, 0, 1.4, 1.0);
          return;
        }
      }

      // Left-turn yielding: yield to oncoming traffic approaching on opposing lane
      if (enteringLeftTurn && nextConn && nextConn.yieldToLaneIds.length > 0) {
        const isOpposingIncoming =
          other.connectorId < 0 &&
          nextConn.yieldToLaneIds.includes(other.laneId) &&
          other.speed > 1.8;
        if (isOpposingIncoming) {
          const oppLane = graph.lanes[other.laneId];
          const oppDistToBox = oppLane ? oppLane.length - other.distAlong : Infinity;
          if (oppDistToBox < 24) {
            const stopGap = Math.max(0.2, activeLane.length - car.distAlong - HALF_CAR_LEN);
            applyConstraint(stopGap, 0, 1.2, 1.0);
            stoppedForSignalOrPed = true;
            return;
          }
        }
      }

      // General cross-traffic safety yield (approach-only; unsignalized intersections).
      // A car that has waited >6s at the line gains priority over still-approaching cross
      // traffic (it keeps yielding to anything already inside its path), so no approach starves.
      if (!activeConn && fwdProj > 0.5 && Math.abs(headingDot) <= 0.45 && dist < 16 && fwdProj > dist * 0.48) {
        const otherHeadingTowardMe = (car.x - other.x) * oFx + (car.z - other.z) * oFz;
        const otherAlreadyInPath = latProj < 4.5 && fwdProj < 12;
        // Aged priority still respects a fast, close cross vehicle (gap acceptance):
        // only a slow or distant crosser may be pulled out in front of.
        const otherLane = other.connectorId < 0 ? graph.lanes[other.laneId] : null;
        const otherDistToBox = otherLane ? otherLane.length - other.distAlong : Infinity;
        const agedPriority = car.stuckTimer > 6 && (other.speed < 5 || otherDistToBox > 26);
        if (otherAlreadyInPath || (!agedPriority && otherHeadingTowardMe > -2 && (other.speed > car.speed + 0.5 || other.id < car.id))) {
          applyConstraint(Math.max(0.2, fwdProj - HALF_CAR_LEN * 2), 0, 2.2, 1.0);
        }
      }
    });

    // 1d. Brake cleanly for player vehicles (parked or moving), supporting smooth parked-car bypass!
    let stationaryBlockerOnLane = false;
    const bypassWidthThreshold = Math.abs(car.lateralOffset) > 1.0 ? 2.15 : 2.95;
    if (playerVehicles.length > 0) {
      trafficPlayerVehicleGrid.forEachIndexInRadius(car.x, car.z, 22.0, (pvIdx) => {
        const pv = playerVehicles[pvIdx];
        const dx = pv.x - car.x;
        const dz = pv.z - car.z;
        const dSq = dx * dx + dz * dz;
        if (dSq > 22 * 22) return;
        const fwdProj = dx * fx + dz * fz;
        const latProj = Math.abs(dx * rx + dz * rz);
        const pvSpeed = Math.hypot(pv.vx, pv.vz);
        if (pvSpeed < 0.7 && !activeConn) {
          // Track whether the parked car is still beside or ahead of us on the original lane centerline
          const laneDx = pv.x - (activeLane.startX + activeLane.dirX * car.distAlong);
          const laneDz = pv.z - (activeLane.startZ + activeLane.dirZ * car.distAlong);
          const laneFwd = laneDx * activeLane.dirX + laneDz * activeLane.dirZ;
          const laneLat = Math.abs(laneDx * activeLane.rightX + laneDz * activeLane.rightZ);
          if (laneFwd > -5.5 && laneFwd < 15.0 && laneLat < 2.6) {
            stationaryBlockerOnLane = true;
          }
        }
        const effLatThresh = pvSpeed < 0.7 ? bypassWidthThreshold : 2.95;
        if (fwdProj > 0.4 && latProj < effLatThresh) {
          const netGap = fwdProj - HALF_CAR_LEN * 2;
          if (pvSpeed < 0.7) {
            stationaryBlockerAhead = true;
          }
          const vLead = Math.max(0, pv.vx * fx + pv.vz * fz);
          applyConstraint(netGap, vLead, 3.2, 1.35);
        }
      });
    }

    // 1e. Yield calmly for active pedestrians AND the on-foot player crossing directly in front of our bumper
    if (pedestrians && pedLim > 0) {
      trafficPedGrid.forEachIndexInRadius(car.x, car.z, 13.0, (pIdx) => {
        const ped = pedestrians[pIdx];
        if (ped.ragdollMode !== 'normal') return;
        const dx = ped.x - car.x;
        const dz = ped.z - car.z;
        const dSq = dx * dx + dz * dz;
        if (dSq > 13 * 13) return;
        const fwdProj = dx * fx + dz * fz;
        const latProj = Math.abs(dx * rx + dz * rz);
        if (fwdProj > 1.2 && fwdProj < 12.5 && latProj < 2.2) {
          applyConstraint(Math.max(0.1, fwdProj - HALF_CAR_LEN - 0.6), 0, 1.6, 1.0);
          stoppedForSignalOrPed = true;
        }
      });
    }
    if (playerPos && playerPos.onFoot) {
      const dx = playerPos.x - car.x;
      const dz = playerPos.z - car.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < 14 * 14) {
        const fwdProj = dx * fx + dz * fz;
        const latProj = Math.abs(dx * rx + dz * rz);
        if (fwdProj > 1.2 && fwdProj < 13.5 && latProj < 2.3) {
          applyConstraint(Math.max(0.1, fwdProj - HALF_CAR_LEN - 0.7), 0, 1.8, 1.0);
          stoppedForSignalOrPed = true;
        }
      }
    }

    // 1f. Patience-based parked-car lateral bypass (latches until cleanly past the stationary vehicle!)
    // Head-on threat while swung into the oncoming lane: abandon the bypass and pull back.
    if (headOnThreat && car.lateralOffset < -0.5) car.blockedTimer = 0;
    if (
      !activeConn &&
      stationaryBlockerAhead &&
      !stoppedForSignalOrPed &&
      car.speed < 1.2 &&
      activeLane.length - car.distAlong > 14
    ) {
      car.blockedTimer += safeDt;
    } else if (car.blockedTimer > 2.6 && stationaryBlockerOnLane && !activeConn && !stoppedForSignalOrPed) {
      // Hold bypass latch while passing beside the parked vehicle
      car.blockedTimer = 3.0;
    } else if (!stationaryBlockerAhead && !stationaryBlockerOnLane) {
      car.blockedTimer = Math.max(0, car.blockedTimer - safeDt * 1.5);
    }

    let desiredLateral = 0;
    if (!activeConn && car.blockedTimer > 2.6 && !headOnThreat) {
      // Check oncoming lane clearance before swinging slightly left around a parked car
      let oncomingClear = true;
      trafficGrid.forEachIndexInRadius(car.x, car.z, 28, (j) => {
        if (i === j) return;
        const other = cars[j];
        const dx = other.x - car.x;
        const dz = other.z - car.z;
        const fwd = dx * fx + dz * fz;
        const lat = dx * rx + dz * rz;
        if (fwd > -4 && fwd < 28 && lat < -1.0 && lat > -6.5) {
          oncomingClear = false;
          return false;
        }
      });
      if (oncomingClear) {
        desiredLateral = -3.3;
      }
    }
    // Nose-to-nose freeze breaker: after 7s face-to-face, the higher-id car swings to the
    // right curb so the other can pass, then pulls back once the threat clears.
    if (!activeConn && headOnThreat && car.stuckTimer > 7 && car.id > headOnOtherId) {
      desiredLateral = 2.7;
    }
    car.lateralOffset = lerp(car.lateralOffset, desiredLateral, clamp(safeDt * 2.2, 0, 1));
    if (activeConn) car.lateralOffset = lerp(car.lateralOffset, 0, clamp(safeDt * 5.0, 0, 1));

    // Integrate IDM longitudinal acceleration
    const accel = clamp(aFree + minIntAccel, -IDM_B_MAX, IDM_A_MAX);
    car.speed = clamp(car.speed + accel * safeDt, 0, v0 + 1.0);
    if (car.speed < 0.04 && accel <= 0) car.speed = 0;
    car.braking = accel < -0.95 || (car.speed < 0.45 && hasStopConstraint);
    car.wheelSpin += (car.speed * safeDt) / 0.34;

    // 1g. Advance arc-length along active road lane or Bezier intersection connector
    car.distAlong += car.speed * safeDt;
    if (car.connectorId >= 0) {
      const conn = graph.connectors[car.connectorId];
      if (car.distAlong >= conn.length) {
        const overflow = car.distAlong - conn.length;
        const outLane = graph.lanes[conn.toLaneId];
        car.connectorId = -1;
        car.laneId = outLane.id;
        car.fromNode = outLane.fromNode;
        car.toNode = outLane.toNode;
        car.distAlong = Math.min(overflow, outLane.length * 0.5);
        car.nextConnectorId = pickNextConnector(car, outLane, graph);
        car.progress = clamp(car.distAlong / outLane.length, 0, 1);
      } else {
        car.progress = clamp(car.distAlong / conn.length, 0, 1);
      }
    } else {
      const lane = graph.lanes[car.laneId];
      if (car.distAlong >= lane.length) {
        const overflow = car.distAlong - lane.length;
        const enterConnId =
          car.nextConnectorId >= 0 && graph.connectors[car.nextConnectorId]?.fromLaneId === lane.id
            ? car.nextConnectorId
            : pickNextConnector(car, lane, graph);
        if (enterConnId >= 0) {
          const conn = graph.connectors[enterConnId];
          const outLane = graph.lanes[conn.toLaneId];
          car.connectorId = enterConnId;
          car.distAlong = Math.min(overflow, conn.length * 0.8);
          car.fromNode = conn.nodeId;
          car.toNode = outLane.toNode;
          car.progress = clamp(car.distAlong / conn.length, 0, 1);
        } else {
          car.distAlong = lane.length;
          car.progress = 1;
        }
      } else {
        car.progress = clamp(car.distAlong / lane.length, 0, 1);
      }
    }

    // 1h. Pure Pursuit spline tracking with physically bounded velocity (zero teleport/lerp spikes!)
    const prevX = car.x;
    const prevZ = car.z;
    const targetSample =
      car.connectorId >= 0
        ? sampleConnector(graph.connectors[car.connectorId], car.distAlong)
        : sampleRoadLane(graph.lanes[car.laneId], car.distAlong, car.lateralOffset);

    const errX = targetSample.x - car.x;
    const errZ = targetSample.z - car.z;
    const errDist = Math.hypot(errX, errZ);
    const maxStep = Math.max(car.speed, 0.4) * safeDt * 1.25 + 0.005;
    if (errDist > 1e-4) {
      const stepDist = Math.min(errDist, maxStep, errDist * clamp(safeDt * 10.0, 0, 1) + car.speed * safeDt * 0.65);
      car.x += (errX / errDist) * stepDist;
      car.z += (errZ / errDist) * stepDist;
    }

    const rawVx = (car.x - prevX) / safeDt;
    const rawVz = (car.z - prevZ) / safeDt;
    const rawSpd = Math.hypot(rawVx, rawVz);
    const maxPhysSpd = Math.max(car.cruiseSpeed + 2, car.speed + 2);
    if (rawSpd > maxPhysSpd && rawSpd > 0.01) {
      const sc = maxPhysSpd / rawSpd;
      car.vx = rawVx * sc;
      car.vz = rawVz * sc;
    } else {
      car.vx = rawVx;
      car.vz = rawVz;
    }

    const isVisibleCar = focusX === undefined || distFocusSq <= renderDistSq;
    if (isVisibleCar) {
      car.y = getGroundHeight(car.x, car.z);
    }

    // Pure Pursuit lookahead steering: smoothly aims nose along Bezier turn arcs!
    const lookDist = clamp(3.0 + car.speed * 0.36, 3.0, 8.2);
    const lookPt = sampleLookaheadOnRoute(
      graph,
      car.laneId,
      car.connectorId,
      car.nextConnectorId,
      car.distAlong,
      lookDist,
      car.connectorId >= 0 ? 0 : car.lateralOffset,
    );
    const ldx = lookPt.x - car.x;
    const ldz = lookPt.z - car.z;
    const desiredYaw = Math.hypot(ldx, ldz) > 0.6 ? yawFromDir(ldx, ldz) : targetSample.yaw;
    car.yaw = lerpAngle(car.yaw, desiredYaw, clamp(safeDt * (car.speed > 0.4 ? 7.5 : 3.5), 0, 1));
    car.yawRate = 0;

    // Only compute 4-point terrain slope pitch/roll for visible cars on sloped inland/bridge terrain!
    if (isVisibleCar) {
      const isFlatCoastal = car.x >= 106 && car.x <= 148 && car.z > -190 && car.z < 154;
      let tPitch = 0;
      let tRoll = 0;
      if (!isFlatCoastal) {
        const tFx = Math.sin(car.yaw);
        const tFz = -Math.cos(car.yaw);
        const tRx = Math.cos(car.yaw);
        const tRz = Math.sin(car.yaw);
        tPitch = clamp(
          Math.atan2(
            getGroundHeight(car.x + tFx * 1.8, car.z + tFz * 1.8) -
              getGroundHeight(car.x - tFx * 1.8, car.z - tFz * 1.8),
            3.6,
          ),
          -0.24,
          0.24,
        );
        tRoll = clamp(
          Math.atan2(
            getGroundHeight(car.x + tRx * 0.9, car.z + tRz * 0.9) -
              getGroundHeight(car.x - tRx * 0.9, car.z - tRz * 0.9),
            1.8,
          ),
          -0.2,
          0.2,
        );
      }
      // Subtle brake nose-dive & acceleration squat
      const dynamicPitch = clamp(accel * 0.0045, -0.032, 0.018);
      car.pitchTilt = lerp(car.pitchTilt, tPitch + dynamicPitch, clamp(safeDt * 8, 0, 1));
      car.rollTilt = lerp(car.rollTilt, tRoll, clamp(safeDt * 8, 0, 1));
      car.suspOffset = lerp(car.suspOffset, 0, clamp(safeDt * 10, 0, 1));
    }
  }

  // Rebuild grid after motion so SAT collision queries see current-frame active car positions
  trafficGrid.rebuild(cars, count);

  // 2. Exact 2D SAT rigid-body collisions: ALL player vehicles (active & parked!) <-> nearby active AI traffic cars!
  for (let pvi = 0; pvi < playerVehicles.length; pvi++) {
    const pv = playerVehicles[pvi];
    trafficGrid.forEachIndexInRadius(pv.x, pv.z, 6.5, (ci) => {
      const car = cars[ci];
      const contact = resolveCarVsCarSAT(pv, car);
      if (!contact.hit) return;

      if (contact.closingSpeed > 0.35) {
        const impact = contact.closingSpeed;
        if (impact > pv.lastCollisionImpact) {
          pv.lastCollisionImpact = impact;
          pv.lastImpactX = contact.contactX;
          pv.lastImpactZ = contact.contactZ;
          pv.lastImpactNx = contact.nx;
          pv.lastImpactNz = contact.nz;
        }
        pv.suspVel -= clamp(impact * 0.085, 0, 1.5);
        pv.pitchVel -= clamp(impact * 0.048, 0, 0.9);
        const pf = Math.sin(pv.yaw);
        const pzf = -Math.cos(pv.yaw);
        pv.speed = pv.vx * pf + pv.vz * pzf;

        if (impact > 2.4) {
          car.stunnedTimer = Math.max(car.stunnedTimer, clamp(1.1 + impact * 0.075, 1.25, 2.2));
          car.suspOffset = -clamp(impact * 0.012, 0.03, 0.14);
          car.pitchTilt = clamp(impact * 0.012, 0.02, 0.11);
          car.rollTilt = clamp(car.yawRate * 0.035, -0.11, 0.11);
          car.lastImpactSpeed = Math.max(car.lastImpactSpeed, impact);
          car.lastImpactX = contact.contactX;
          car.lastImpactZ = contact.contactZ;
          car.lastImpactNx = -contact.nx;
          car.lastImpactNz = -contact.nz;
        } else {
          car.speed *= 0.2;
        }
      }
    });
  }

  // 3. Controlled SAT collisions between nearby active AI traffic cars via spatial hash!
  for (let i = 0; i < count; i++) {
    const a = cars[i];
    trafficGrid.forEachIndexInRadius(a.x, a.z, 6.2, (j) => {
      if (j <= i) return;
      const b = cars[j];
      const contact = resolveCarVsCarSAT(a, b);
      if (!contact.hit) return;

      const impact = contact.closingSpeed;
      const eitherStunned = a.stunnedTimer > 0 || b.stunnedTimer > 0;
      if (impact < 5.5 && !eitherStunned) {
        a.speed *= 0.2;
        b.speed *= 0.2;
        a.vx *= 0.25;
        a.vz *= 0.25;
        b.vx *= 0.25;
        b.vz *= 0.25;
        a.yawRate = 0;
        b.yawRate = 0;
        return;
      }
      if (impact < 2.2) return;

      const stunDur = clamp(0.85 + impact * 0.055, 0.9, 1.75);
      const suspDrop = -clamp(impact * 0.01, 0.03, 0.12);
      a.stunnedTimer = Math.max(a.stunnedTimer, stunDur);
      a.suspOffset = suspDrop;
      a.lastImpactSpeed = Math.max(a.lastImpactSpeed, impact);
      a.lastImpactX = contact.contactX;
      a.lastImpactZ = contact.contactZ;
      a.lastImpactNx = contact.nx;
      a.lastImpactNz = contact.nz;

      b.stunnedTimer = Math.max(b.stunnedTimer, stunDur);
      b.suspOffset = suspDrop;
      b.lastImpactSpeed = Math.max(b.lastImpactSpeed, impact);
      b.lastImpactX = contact.contactX;
      b.lastImpactZ = contact.contactZ;
      b.lastImpactNx = contact.nx;
      b.lastImpactNz = contact.nz;
    });
  }
}

export interface TrafficRenderer {
  root: THREE.Group;
  attachGltfCars: (cloneCar: (kind: CarModelKind) => THREE.Group | null) => void;
  applyGraphicsOptions: (opts: { renderDist: number; activeCount: number; reflections: ReflectionsQuality }) => void;
  syncFromState: (
    cars: TrafficCarState[],
    nightFactor: number,
    focusX?: number,
    focusZ?: number,
    elapsed?: number,
  ) => void;
}

export function createTrafficMeshes(cars: TrafficCarState[], scene: THREE.Scene): TrafficRenderer {
  const root = new THREE.Group();
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0a1726,
    roughness: 0.04,
    metalness: 0.22,
    clearcoat: 1.0,
    envMapIntensity: 2.0,
  });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x16181f, roughness: 0.88 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xd8e0ec, metalness: 0.9, roughness: 0.16 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xfff8dc, emissive: 0xffe8a3, emissiveIntensity: 1.0 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0xff1e3e, emissive: 0xff1133, emissiveIntensity: 0.9 });
  const brakeGlowMat = new THREE.MeshBasicMaterial({
    color: 0xff2233,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const blinkerMat = new THREE.MeshBasicMaterial({
    color: 0xffaa00,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const shadowMat = new THREE.MeshBasicMaterial({
    map: createContactShadowTexture(),
    transparent: true,
    depthWrite: false,
    opacity: 0.76,
  });
  const glowTex = createLightGlowTexture();
  // Single shared SpriteMaterial across all 68 traffic headlight halos (instead of 68 duplicate materials!)
  const sharedHeadGlowMat = new THREE.SpriteMaterial({
    map: glowTex,
    color: 0xffeeb8,
    transparent: true,
    opacity: 0.25,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const sedanGeos = createSculptedTrafficBodyGeometry('sedan');
  const suvGeos = createSculptedTrafficBodyGeometry('suv');
  const wheelGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 16);
  wheelGeo.rotateZ(Math.PI * 0.5);
  const hubGeo = new THREE.CylinderGeometry(0.21, 0.21, 0.26, 12);
  hubGeo.rotateZ(Math.PI * 0.5);
  const headBarGeo = new THREE.BoxGeometry(1.42, 0.11, 0.08);
  const tailBarGeo = new THREE.BoxGeometry(1.46, 0.11, 0.08);
  const shadowGeo = new THREE.PlaneGeometry(2.7, 5.2);
  shadowGeo.rotateX(-Math.PI * 0.5);
  const brakeLampGeo = new THREE.BoxGeometry(0.42, 0.13, 0.06);
  const blinkerLampGeo = new THREE.BoxGeometry(0.18, 0.12, 0.08);

  const groups: THREE.Group[] = [];
  const proceduralShells: (THREE.Group | null)[] = [];
  const paintMats: THREE.MeshPhysicalMaterial[] = [];
  // Cache traffic clearcoat paint materials by hex color (reuses ~14 materials across all traffic cars)
  const paintMatByColor = new Map<number, THREE.MeshPhysicalMaterial>();
  const wreckedCharMat = new THREE.MeshStandardMaterial({
    color: 0x1c1e22,
    roughness: 0.94,
    metalness: 0.14,
  });
  const brakeLamps: THREE.Group[] = [];
  const leftBlinkers: THREE.Group[] = [];
  const rightBlinkers: THREE.Group[] = [];
  const headGlowSprites: THREE.Sprite[] = [];
  const paintMeshesByCar: THREE.Mesh[][] = [];
  const wreckedApplied: boolean[] = [];
  // Small GLB submeshes (mirrors, plates, interior, spokes, trim…) hidden beyond DETAIL_DIST:
  // each is its own draw call, and a traffic car otherwise costs ~14 draws at any distance.
  const detailMeshesByCar: THREE.Mesh[][] = [];
  const detailShown: boolean[] = [];
  const DETAIL_DIST_SQ = 30 * 30;
  const TINY_PART_RE =
    /caliper|brake|emblem|badge|logo|mirror|interior|seat|dash|steer|console|grille|exhaust|bolt|handle|wiper|plate|spoke|barrel|lip|insert|trim|chrome|cladding/i;

  for (const c of cars) {
    const isSuv = c.modelKind === 'suv';
    const geos = isSuv ? suvGeos : sedanGeos;

    const g = new THREE.Group();
    let paint = paintMatByColor.get(c.color);
    if (!paint) {
      paint = new THREE.MeshPhysicalMaterial({
        color: c.color,
        metalness: 0.58,
        roughness: 0.18,
        clearcoat: 0.95,
        clearcoatRoughness: 0.06,
        envMapIntensity: 1.65,
      });
      paintMatByColor.set(c.color, paint);
    }
    paintMats.push(paint);
    const carPaintMeshes: THREE.Mesh[] = [];
    paintMeshesByCar.push(carPaintMeshes);
    wreckedApplied.push(false);

    const shadow = new THREE.Mesh(shadowGeo, shadowMat);
    shadow.position.y = 0.04;
    g.add(shadow);

    const proc = new THREE.Group();
    const body = new THREE.Mesh(geos.body, paint);
    body.castShadow = false;
    body.receiveShadow = true;
    proc.add(body);
    carPaintMeshes.push(body);

    const cabin = new THREE.Mesh(geos.cabin, glassMat);
    proc.add(cabin);

    const hl = new THREE.Mesh(headBarGeo, headMat);
    hl.position.set(0, isSuv ? 0.68 : 0.56, -2.18);
    proc.add(hl);

    const tl = new THREE.Mesh(tailBarGeo, tailMat);
    tl.position.set(0, isSuv ? 0.76 : 0.66, 2.16);
    proc.add(tl);

    for (const wx of [-0.94, 0.94]) {
      for (const wz of [-1.28, 1.28]) {
        const w = new THREE.Mesh(wheelGeo, tireMat);
        w.position.set(wx, 0.34, wz);
        proc.add(w);
        const h = new THREE.Mesh(hubGeo, rimMat);
        h.position.set(wx, 0.34, wz);
        proc.add(h);
      }
    }
    g.add(proc);
    proceduralShells.push(proc);

    // Per-car brake lamp overlays (shared material, toggled via .visible for zero shader overhead!)
    const lampY = isSuv ? 0.78 : 0.66;
    const brakeGroup = new THREE.Group();
    const bLeft = new THREE.Mesh(brakeLampGeo, brakeGlowMat);
    bLeft.position.set(-0.62, lampY, 2.22);
    const bRight = new THREE.Mesh(brakeLampGeo, brakeGlowMat);
    bRight.position.set(0.62, lampY, 2.22);
    brakeGroup.add(bLeft, bRight);
    brakeGroup.visible = false;
    g.add(brakeGroup);
    brakeLamps.push(brakeGroup);

    // Per-car left & right amber turn-signal indicators (front + rear corners)
    const lBlink = new THREE.Group();
    const lFront = new THREE.Mesh(blinkerLampGeo, blinkerMat);
    lFront.position.set(-0.84, lampY - 0.04, -2.2);
    const lRear = new THREE.Mesh(blinkerLampGeo, blinkerMat);
    lRear.position.set(-0.84, lampY, 2.22);
    lBlink.add(lFront, lRear);
    lBlink.visible = false;
    g.add(lBlink);
    leftBlinkers.push(lBlink);

    const rBlink = new THREE.Group();
    const rFront = new THREE.Mesh(blinkerLampGeo, blinkerMat);
    rFront.position.set(0.84, lampY - 0.04, -2.2);
    const rRear = new THREE.Mesh(blinkerLampGeo, blinkerMat);
    rRear.position.set(0.84, lampY, 2.22);
    rBlink.add(rFront, rRear);
    rBlink.visible = false;
    g.add(rBlink);
    rightBlinkers.push(rBlink);

    // Subtle optical headlight glint at dusk/night only (single shared SpriteMaterial across all traffic cars)
    const hGlow = new THREE.Sprite(sharedHeadGlowMat);
    hGlow.position.set(0, isSuv ? 0.68 : 0.56, -2.35);
    hGlow.scale.set(0.85, 0.42, 1);
    hGlow.visible = false;
    g.add(hGlow);
    headGlowSprites.push(hGlow);

    g.position.set(c.x, c.y, c.z);
    g.rotation.order = 'YXZ';
    g.rotation.set(c.pitchTilt, -c.yaw, c.rollTilt);
    root.add(g);
    groups.push(g);
  }

  scene.add(root);

  let gfxRenderDist = TRAFFIC_RENDER_DIST;
  let gfxActiveCount = groups.length;
  let lastNight = -999;

  return {
    root,
    applyGraphicsOptions(opts: { renderDist: number; activeCount: number; reflections: ReflectionsQuality }) {
      gfxRenderDist = Math.max(40, opts.renderDist);
      gfxActiveCount = Math.min(groups.length, Math.max(0, Math.round(opts.activeCount)));
      for (let i = gfxActiveCount; i < groups.length; i++) {
        groups[i].visible = false;
      }
      const wantClearcoat = opts.reflections === 'full' ? 0.95 : 0.0;
      const wantGlassCc = opts.reflections === 'full' ? 1.0 : 0.0;
      if (glassMat.clearcoat !== wantGlassCc) {
        glassMat.clearcoat = wantGlassCc;
        glassMat.needsUpdate = true;
      }
      for (const pm of paintMatByColor.values()) {
        if (pm.clearcoat !== wantClearcoat) {
          pm.clearcoat = wantClearcoat;
          pm.needsUpdate = true;
        }
      }
    },
    attachGltfCars(cloneCar) {
      let replacedAll = true;
      for (let i = 0; i < cars.length && i < groups.length; i++) {
        const c = cars[i];
        const model = cloneCar(c.modelKind);
        if (!model) {
          replacedAll = false;
          continue;
        }

        const paint = paintMats[i];
        const detailMeshes: THREE.Mesh[] = [];
        model.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          obj.castShadow = false;
          obj.receiveShadow = false;
          const rawMatName = Array.isArray(obj.material) ? '' : (obj.material?.name ?? '');
          const isTinyPart = TINY_PART_RE.test(`${obj.name} ${rawMatName}`);

          const matName = Array.isArray(obj.material)
            ? ''
            : (obj.material?.name ?? '').toLowerCase();
          if (matName === 'paint' || matName.startsWith('body paint')) {
            obj.material = paint;
            paintMeshesByCar[i].push(obj);
          } else if (matName.startsWith('glass') || matName.includes('tinted glass')) {
            obj.material = glassMat;
          } else if (matName === 'redlens' || matName.includes('tail lamp')) {
            obj.material = tailMat;
          } else if (matName === 'clearlens' || matName.includes('clear lamp')) {
            obj.material = headMat;
          } else if (matName.includes('tire') || matName.includes('rubber') || matName.includes('tyre')) {
            obj.material = tireMat;
          } else if (matName.includes('rim') || matName.includes('alloy') || matName.includes('wheel')) {
            obj.material = rimMat;
          }
          const keepsSilhouette =
            obj.material === paint || obj.material === glassMat || obj.material === tailMat || obj.material === headMat || obj.material === tireMat;
          if (isTinyPart && !keepsSilhouette) detailMeshes.push(obj);
        });
        detailMeshesByCar[i] = detailMeshes;
        detailShown[i] = true;

        const oldShell = proceduralShells[i];
        if (oldShell) {
          groups[i].remove(oldShell);
          proceduralShells[i] = null;
        }
        groups[i].add(model);
      }
      if (replacedAll) {
        sedanGeos.body.dispose();
        sedanGeos.cabin.dispose();
        suvGeos.body.dispose();
        suvGeos.cabin.dispose();
        wheelGeo.dispose();
        hubGeo.dispose();
        headBarGeo.dispose();
        tailBarGeo.dispose();
      }
    },

    syncFromState(
      stateCars: TrafficCarState[],
      nightFactor: number,
      focusX?: number,
      focusZ?: number,
      elapsed = 0,
    ) {
      const trafficDusk = Math.max(0, Math.min(1, (nightFactor - 0.28) / 0.45));
      if (Math.abs(nightFactor - lastNight) > 0.004) {
        lastNight = nightFactor;
        headMat.emissiveIntensity = 0.25 + trafficDusk * 1.15;
        tailMat.emissiveIntensity = 0.28 + trafficDusk * 0.95;
        sharedHeadGlowMat.opacity = trafficDusk * 0.2;
      }
      const blinkClock = Math.floor(elapsed * 2.6);
      const renderSq = gfxRenderDist * gfxRenderDist;
      const lim = Math.min(stateCars.length, groups.length, gfxActiveCount);
      for (let i = 0; i < lim; i++) {
        const c = stateCars[i];
        if (focusX !== undefined && focusZ !== undefined) {
          const dSq = (c.x - focusX) * (c.x - focusX) + (c.z - focusZ) * (c.z - focusZ);
          groups[i].visible = dSq <= renderSq;
          if (!groups[i].visible) continue;
          const showDetail = dSq < DETAIL_DIST_SQ;
          const parts = detailMeshesByCar[i];
          if (parts && showDetail !== detailShown[i]) {
            detailShown[i] = showDetail;
            for (let pIdx = 0; pIdx < parts.length; pIdx++) parts[pIdx].visible = showDetail;
          }
        } else {
          groups[i].visible = true;
        }
        groups[i].position.set(c.x, c.y + c.suspOffset, c.z);
        groups[i].rotation.set(c.pitchTilt, -c.yaw, c.rollTilt);

        if (c.wrecked !== wreckedApplied[i]) {
          wreckedApplied[i] = c.wrecked;
          const targetMat = c.wrecked ? wreckedCharMat : paintMats[i];
          const meshes = paintMeshesByCar[i];
          for (let mIdx = 0; mIdx < meshes.length; mIdx++) {
            meshes[mIdx].material = targetMat;
          }
        }

        headGlowSprites[i].visible = !c.wrecked && trafficDusk > 0.05;
        brakeLamps[i].visible = !c.wrecked && c.braking;
        const blinkOn = !c.wrecked && ((blinkClock + c.id) & 1) === 0;
        leftBlinkers[i].visible = c.turnSignal === -1 && blinkOn;
        rightBlinkers[i].visible = c.turnSignal === 1 && blinkOn;
      }
    },
  };
}
