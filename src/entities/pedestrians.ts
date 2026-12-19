import * as THREE from 'three';
import { PED_MAX_HP, type HumanAttackKind } from '../core/health';
import {
  clamp,
  createRng,
  lerp,
  lerpAngle,
  resolveCircleAABB,
  resolveCircleOBB,
  yawFromDir,
  type AABB,
  type OBB2D,
} from '../core/math';
import {
  applyCarHitToHuman,
  computeTumblePivotY,
  resolveCircleOrientedCar,
  stepHumanRagdollPhysics,
  type HumanBodyPhysics,
  type HumanRagdollMode,
  type OrientedCarHull,
} from '../core/physics';
import { DynamicPointGrid, forEachNearbyAABB, forEachNearbyOBB } from '../core/spatialGrid';
import { SpatialHash2D } from '../core/spatialHash';
import type { ClonedPerson } from '../world/assets';
import { getGroundHeight, isDeepWater } from '../world/cityData';
import {
  buildSidewalkGraph,
  type SidewalkEdge,
  type SidewalkGraph,
  type SidewalkPoi,
} from '../world/sidewalkGraph';
import { createContactShadowTexture } from '../world/textures';
import type { TrafficSignalController } from '../world/trafficSignals';
import type { RagdollPhysicsWorld } from '../systems/ragdollWorld';
import {
  applyCombatPoseOverlay,
  applyGroundedPose,
  createHumanRigController,
  type HumanRigController,
} from './humanRig';
import type { TrafficCarState } from './traffic';
import type { VehicleState } from './vehicle';

export type PedestrianBehaviorMode = 'stroll' | 'wait_crosswalk' | 'crossing' | 'idle_poi' | 'flee' | 'fight';

export interface PedestrianDangerPulse {
  x: number;
  z: number;
  radius: number;
}

export interface PedestrianStepContext {
  elapsed?: number;
  signals?: TrafficSignalController | null;
  sidewalkGraph?: SidewalkGraph | null;
  propObbs?: readonly OBB2D[];
  dangerPulses?: readonly PedestrianDangerPulse[];
  activeCount?: number;
  activeTrafficCount?: number;
  policeCruisers?: readonly {
    active: boolean;
    x: number;
    y: number;
    z: number;
    yaw: number;
    vx: number;
    vz: number;
    speed: number;
    modelKind?: 'suv' | 'ev' | 'gt';
  }[];
  playerTarget?: { x: number; z: number; onFoot: boolean; alive: boolean } | null;
}

export interface PedestrianState extends HumanBodyPhysics {
  id: number;
  routeIndex: number;
  /** Unique deterministic appearance index guaranteed never to collide with neighbors on the same route */
  variantIndex: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  /** Desired cruise speed (m/s) while strolling/jogging */
  speed: number;
  /** Actual smoothed ground displacement speed (m/s), used to drive Idle/Walk/Run animation & footsteps */
  actualSpeed: number;
  walkPhase: number;
  waypoints: { x: number; z: number }[];
  wpIndex: number;
  dir: 1 | -1;
  /** Active SidewalkGraph navigation state (-1 when following custom/legacy waypoints) */
  navEdgeId: number;
  navFromNode: number;
  navToNode: number;
  /** High-level city-life behavioral FSM state */
  behaviorMode: PedestrianBehaviorMode;
  behaviorTimer: number;
  poiCooldown: number;
  lookTargetYaw: number;
  fleeDirX: number;
  fleeDirZ: number;
  ragdollMode: HumanRagdollMode;
  ragdollTimer: number;
  fallPitch: number;
  fallRoll: number;
  angVelPitch: number;
  angVelRoll: number;
  angVelYaw: number;
  lastImpactSpeed: number;
  lastImpactKind: 'none' | 'bump' | 'body';
  /** Triggers Blender HitReact skeletal flinch animation when struck in melee */
  pendingHitReact?: boolean;
  hp: number;
  maxHp: number;
  knockedOut: boolean;
  koTimer: number;
  hostile: boolean;
  attackKind: HumanAttackKind;
  attackTimer: number;
  attackDuration: number;
  attackHitTriggered: boolean;
  attackCooldown: number;
  hitFlinchTimer: number;
}

// 38 scenic pedestrian stroll corridors spanning ALL 14 Sol Coast districts (retained for compatibility & reference!)
export const STROLL_ROUTES: { x: number; z: number }[][] = [
  // 1. Boardwalk Promenade West Lane
  [
    { x: 156, z: -165 },
    { x: 156, z: -50 },
    { x: 156, z: 65 },
    { x: 156, z: 155 },
  ],
  // 2. Boardwalk Promenade East Lane
  [
    { x: 162, z: 150 },
    { x: 162, z: 35 },
    { x: 162, z: -85 },
    { x: 162, z: -170 },
  ],
  // 3. Ocean Drive West Café Sidewalk
  [
    { x: 128, z: -165 },
    { x: 128, z: -55 },
    { x: 128, z: 55 },
    { x: 128, z: 145 },
  ],
  // 4. Sol Beach Golden Sand Shoreline Stroll
  [
    { x: 176, z: -145 },
    { x: 184, z: -30 },
    { x: 180, z: 75 },
    { x: 175, z: 135 },
  ],
  // 5. Palm Plaza Central Park Loop (Inner)
  [
    { x: 6, z: 6 },
    { x: 44, z: 6 },
    { x: 44, z: 44 },
    { x: 6, z: 44 },
  ],
  // 6. Palm Plaza Outer Sidewalk
  [
    { x: -7, z: -7 },
    { x: 57, z: -7 },
    { x: 57, z: 57 },
    { x: -7, z: 57 },
  ],
  // 7. Marina Cove Waterfront Promenade
  [
    { x: -115, z: 176 },
    { x: -30, z: 176 },
    { x: 55, z: 176 },
    { x: 120, z: 176 },
  ],
  // 8. Marina Cove Timber Yacht Docks
  [
    { x: -75, z: 184 },
    { x: -75, z: 234 },
    { x: -75, z: 184 },
    { x: -15, z: 184 },
    { x: -15, z: 234 },
  ],
  // 9. South Pier Deck Stroll
  [
    { x: 166, z: 157 },
    { x: 215, z: 157 },
    { x: 262, z: 157 },
    { x: 262, z: 163 },
    { x: 172, z: 163 },
  ],
  // 10. Neon Strip Boulevard Sidewalk (East)
  [
    { x: -8, z: -175 },
    { x: -8, z: -65 },
    { x: -8, z: 45 },
    { x: -8, z: 145 },
  ],
  // 11. Downtown Biscayne Plaza Sidewalk
  [
    { x: -122, z: -165 },
    { x: -122, z: -45 },
    { x: -122, z: 75 },
    { x: -188, z: 75 },
    { x: -188, z: -125 },
  ],
  // 12. Key Sol Island Resort Loop
  [
    { x: 254, z: -245 },
    { x: 254, z: -155 },
    { x: 344, z: -155 },
    { x: 344, z: -245 },
  ],
  // 13. Wynwood Mural Gallery Walk (North-South)
  [
    { x: -188, z: -365 },
    { x: -188, z: -275 },
    { x: -188, z: -215 },
    { x: -122, z: -215 },
    { x: -122, z: -365 },
  ],
  // 14. Wynwood Street-Art East-West Corridor
  [
    { x: -275, z: -278 },
    { x: -175, z: -278 },
    { x: -95, z: -278 },
    { x: -95, z: -302 },
    { x: -275, z: -302 },
  ],
  // 15. Sol Coast Arena Perimeter Plaza
  [
    { x: -365, z: -276 },
    { x: -305, z: -276 },
    { x: -305, z: -214 },
    { x: -365, z: -214 },
  ],
  // 16. Coral Heights Mediterranean Boulevard
  [
    { x: -278, z: -165 },
    { x: -278, z: -45 },
    { x: -278, z: 75 },
    { x: -278, z: 145 },
  ],
  // 17. Coral Park & Basketball Courts Promenade
  [
    { x: -364, z: -4 },
    { x: -306, z: -4 },
    { x: -306, z: 54 },
    { x: -364, z: 54 },
  ],
  // 18. North Beach Waterfront Promenade (overlooking North Bay & Key Sol)
  [
    { x: 128, z: -368 },
    { x: 128, z: -290 },
    { x: 128, z: -215 },
    { x: 82, z: -215 },
    { x: 82, z: -368 },
  ],
  // 19. Ocean Drive Café Sidewalk Counter-Flow (Hotel Solaire Strip)
  [
    { x: 130, z: 148 },
    { x: 130, z: 45 },
    { x: 130, z: -55 },
    { x: 130, z: -168 },
  ],
  // 20. Collins Avenue West Sidewalk
  [
    { x: 60, z: -368 },
    { x: 60, z: -188 },
    { x: 60, z: -8 },
    { x: 60, z: 148 },
  ],
  // 21. Collins Avenue East Sidewalk
  [
    { x: 80, z: 148 },
    { x: 80, z: -8 },
    { x: 80, z: -188 },
    { x: 80, z: -368 },
  ],
  // 22. Sol Beach Mid-Sand & Surf Counter-Stroll
  [
    { x: 186, z: 140 },
    { x: 182, z: 38 },
    { x: 188, z: -55 },
    { x: 180, z: -152 },
  ],
  // 23. Neon Boulevard West Sidewalk (Midtown & Club Neon)
  [
    { x: -30, z: 148 },
    { x: -30, z: 30 },
    { x: -30, z: -90 },
    { x: -30, z: -210 },
  ],
  // 24. Biscayne Avenue East Sidewalk (Financial District)
  [
    { x: -100, z: -280 },
    { x: -100, z: -150 },
    { x: -100, z: -20 },
    { x: -100, z: 148 },
  ],
  // 25. 12th Street Cross-Town Corridor (Hotel Solaire <-> Club Neon <-> Downtown)
  [
    { x: 128, z: -100 },
    { x: 20, z: -100 },
    { x: -110, z: -100 },
    { x: -278, z: -100 },
  ],
  // 26. 5th Street Cross-Town Corridor (Café Habana <-> Palm Plaza <-> Ocean Dr)
  [
    { x: -280, z: -10 },
    { x: -140, z: -10 },
    { x: -10, z: -10 },
    { x: 128, z: -10 },
  ],
  // 27. 1st Street Cross-Town Corridor (Coral Heights <-> Downtown <-> South Beach)
  [
    { x: 128, z: 80 },
    { x: 10, z: 80 },
    { x: -130, z: 80 },
    { x: -280, z: 80 },
  ],
  // 28. Causeway Boulevard North Midtown Promenade
  [
    { x: -280, z: -190 },
    { x: -140, z: -190 },
    { x: -10, z: -190 },
    { x: 128, z: -190 },
  ],
  // 29. North Bay Highlands — Highland Pkwy Scenic Sidewalk
  [
    { x: -548, z: -550 },
    { x: -370, z: -550 },
    { x: -190, z: -550 },
    { x: -10, z: -550 },
    { x: 128, z: -550 },
  ],
  // 30. North Bay Highlands — Vista Crest Rd Promenade
  [
    { x: 128, z: -460 },
    { x: -40, z: -460 },
    { x: -210, z: -460 },
    { x: -380, z: -460 },
    { x: -548, z: -460 },
  ],
  // 31. North Bay Rd Cross-City Bluff Walk
  [
    { x: -548, z: -370 },
    { x: -370, z: -370 },
    { x: -190, z: -370 },
    { x: -10, z: -370 },
    { x: 128, z: -370 },
  ],
  // 32. Sunset Hills — Sunset Ridge Dr Hilltop Overlook
  [
    { x: -550, z: -548 },
    { x: -550, z: -410 },
    { x: -550, z: -280 },
    { x: -550, z: -150 },
  ],
  // 33. Sunset Hills — Grove Terrace Hillside Stroll
  [
    { x: -460, z: -548 },
    { x: -460, z: -380 },
    { x: -460, z: -220 },
    { x: -460, z: -80 },
  ],
  // 34. Coconut Grove — Grove Botanical Park Loop
  [
    { x: -542, z: -92 },
    { x: -488, z: -92 },
    { x: -488, z: -38 },
    { x: -542, z: -38 },
  ],
  // 35. Coconut Grove — Coral Way South Boulevard
  [
    { x: -370, z: -210 },
    { x: -370, z: -70 },
    { x: -370, z: 60 },
    { x: -370, z: 148 },
  ],
  // 36. Coconut Grove — Southwest Terrace Loop
  [
    { x: -460, z: -10 },
    { x: -460, z: 148 },
    { x: -550, z: 148 },
    { x: -550, z: -10 },
  ],
  // 37. Sunset Hills — Coral Way North Ridge Sidewalk
  [
    { x: -370, z: -548 },
    { x: -370, z: -430 },
    { x: -370, z: -310 },
    { x: -370, z: -215 },
  ],
  // 38. North Bay Highlands — Palm Grove Ave North Sidewalk
  [
    { x: -280, z: -548 },
    { x: -280, z: -430 },
    { x: -280, z: -310 },
    { x: -280, z: -215 },
  ],
  // 39. Bayview Heights — Bayview Blvd Promenade (West)
  [
    { x: -540, z: -639 },
    { x: -370, z: -639 },
    { x: -200, z: -639 },
    { x: -30, z: -639 },
  ],
  // 40. Bayview Heights — Northline Pkwy Overlook
  [
    { x: -460, z: -729 },
    { x: -280, z: -729 },
    { x: -100, z: -729 },
    { x: 110, z: -729 },
  ],
  // 41. Bayview Observatory Park Loop
  [
    { x: -182, z: -722 },
    { x: -128, z: -722 },
    { x: -128, z: -668 },
    { x: -182, z: -668 },
  ],
  // 42. Everglade Edge — Everglade Way Sidewalk
  [
    { x: -639, z: -640 },
    { x: -639, z: -420 },
    { x: -639, z: -210 },
    { x: -639, z: 90 },
  ],
  // 43. Everglade Edge — Palmetto Expressway Sidewalk
  [
    { x: -729, z: -550 },
    { x: -729, z: -320 },
    { x: -729, z: -110 },
    { x: -729, z: 120 },
  ],
  // 44. Port Sol Cargo Terminal Waterfront Promenade (perimeter loop inside the fences)
  [
    { x: -612, z: 200 },
    { x: -612, z: 267 },
    { x: -372, z: 267 },
    { x: -372, z: 200 },
  ],
  // 45. Starlight Key — West Promenade
  [
    { x: 254, z: -435 },
    { x: 254, z: -332 },
  ],
  // 46. Starlight Key — East Bay Overlook
  [
    { x: 398, z: -435 },
    { x: 398, z: -332 },
  ],
  // 47. Starlight Key — South Lagoon Walk
  [
    { x: 270, z: -320 },
    { x: 382, z: -320 },
  ],
  // 48. Starlight Key — North Resort Walk
  [
    { x: 270, z: -448 },
    { x: 382, z: -448 },
  ],
  // 49. Emerald Cay — Casino Boulevard West
  [
    { x: 466, z: -248 },
    { x: 466, z: -152 },
  ],
  // 50. Emerald Cay — East Resort Promenade
  [
    { x: 604, z: -248 },
    { x: 604, z: -152 },
  ],
  // 51. Emerald Cay — North Lagoon Walk
  [
    { x: 480, z: -264 },
    { x: 588, z: -264 },
  ],
  // 52. Sol Coast International Airport — Landside Terminal Arrivals Curb Promenade
  [
    { x: -781, z: -532 },
    { x: -781, z: -424 },
  ],
  // 53. Sol Coast International Airport — Departures Canopy Inner Sidewalk
  [
    { x: -783.5, z: -518 },
    { x: -783.5, z: -442 },
  ],
  // 54. Sol Coast International Airport — Short-Term Parking & Taxi Stand Sidewalk
  [
    { x: -763.5, z: -528 },
    { x: -763.5, z: -432 },
  ],
];

const BASE_AVATAR_COUNT = 6;
export const PED_RENDER_DIST = 110;
/** Eyes, back-of-head hair and sunglasses are separate skinned draws that vanish at range. */
const PED_DETAIL_DIST_SQ = 20 * 20;
const PED_DETAIL_PART_RE = /eye|teeth|hairback|shades/i;
const PED_RECYCLE_DIST = 175;
const PED_SPAWN_MIN = 112;
const PED_SPAWN_MAX = 170;

let defaultSidewalkGraph: SidewalkGraph | null = null;
export function getDefaultSidewalkGraph(): SidewalkGraph {
  if (!defaultSidewalkGraph) {
    defaultSidewalkGraph = buildSidewalkGraph();
  }
  return defaultSidewalkGraph;
}

// Spatial hash cache for static sidewalk POIs (zero per-frame rebuild!)
const pedPoiHashCache = new WeakMap<SidewalkGraph, SpatialHash2D<SidewalkPoi>>();
const queryPoiBuf: SidewalkPoi[] = [];

function getPedPoiHash(graph: SidewalkGraph): SpatialHash2D<SidewalkPoi> | null {
  if (graph.pois.length === 0) return null;
  let cached = pedPoiHashCache.get(graph);
  if (!cached) {
    cached = new SpatialHash2D<SidewalkPoi>(14);
    for (let i = 0; i < graph.pois.length; i++) {
      const poi = graph.pois[i];
      cached.insertPoint(poi.x, poi.z, poi);
    }
    pedPoiHashCache.set(graph, cached);
  }
  return cached;
}

/** Finds the closest walkable non-crosswalk sidewalk/scenic edge to re-anchor a pedestrian after fleeing. */
function reattachPedToNearestEdge(p: PedestrianState, graph: SidewalkGraph): void {
  let bestEdge: SidewalkEdge | null = null;
  let bestDistSq = Infinity;
  for (let i = 0; i < graph.edges.length; i++) {
    const e = graph.edges[i];
    if (e.kind === 'crosswalk') continue;
    const a = graph.nodes[e.fromNode];
    const b = graph.nodes[e.toNode];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const lenSq = dx * dx + dz * dz || 1;
    const t = clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / lenSq, 0, 1);
    const px = a.x + dx * t;
    const pz = a.z + dz * t;
    const dSq = (p.x - px) * (p.x - px) + (p.z - pz) * (p.z - pz);
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestEdge = e;
    }
  }
  if (bestEdge) {
    p.navEdgeId = bestEdge.id;
    p.navFromNode = bestEdge.fromNode;
    p.navToNode = bestEdge.toNode;
  }
}

/** Checks whether a crosswalk edge is currently safe to enter (signal Walk phase + no speeding vehicle approaching). */
function isCrosswalkSafeToEnter(
  edge: SidewalkEdge,
  graph: SidewalkGraph,
  signals: TrafficSignalController | null,
  elapsed: number,
  vehicles: VehicleState[],
  trafficCars: TrafficCarState[],
): boolean {
  if (signals && edge.intersectionNodeId >= 0 && edge.walkAxis) {
    if (!signals.canPedestrianWalk(edge.intersectionNodeId, edge.walkAxis, elapsed)) {
      return false;
    }
  }

  const a = graph.nodes[edge.fromNode];
  const b = graph.nodes[edge.toNode];
  const midX = (a.x + b.x) * 0.5;
  const midZ = (a.z + b.z) * 0.5;

  // Check oncoming fast player vehicles near the crosswalk
  for (let i = 0; i < vehicles.length; i++) {
    const v = vehicles[i];
    const dx = midX - v.x;
    const dz = midZ - v.z;
    const dSq = dx * dx + dz * dz;
    if (dSq > 20 * 20 || dSq < 0.01) continue;
    const d = Math.sqrt(dSq);
    const approachingSpd = (v.vx * dx + v.vz * dz) / d;
    if (approachingSpd > 3.5) return false;
  }

  // Check oncoming fast AI traffic cars near the crosswalk via spatial grid
  let safe = true;
  if (trafficCars.length > 0) {
    pedTrafficGrid.forEachIndexInRadius(midX, midZ, 18, (ci) => {
      const tc = trafficCars[ci];
      const dx = midX - tc.x;
      const dz = midZ - tc.z;
      const dSq = dx * dx + dz * dz;
      if (dSq > 18 * 18 || dSq < 0.01) return;
      const d = Math.sqrt(dSq);
      const approachingSpd = (tc.vx * dx + tc.vz * dz) / d;
      if (approachingSpd > 3.5) {
        safe = false;
        return false;
      }
    });
  }

  return safe;
}
/** Deterministic selection of the next sidewalk/crosswalk edge at a corner node (avoids instant U-turns). */
function pickNextSidewalkEdge(
  p: PedestrianState,
  graph: SidewalkGraph,
  arrivedNodeId: number,
  prevNodeId: number,
): SidewalkEdge | null {
  const node = graph.nodes[arrivedNodeId];
  if (!node || node.edges.length === 0) return null;

  const nonBacktrack = node.edges.filter((eid) => graph.edges[eid].toNode !== prevNodeId);
  const pool = nonBacktrack.length > 0 ? nonBacktrack : node.edges;
  if (pool.length === 1) return graph.edges[pool[0]];

  const hash = Math.abs(
    Math.imul(p.id + 31, 2654435761) ^
      Math.imul(arrivedNodeId + 17, 1597334677) ^
      Math.imul(Math.floor(p.walkPhase * 10) + 19, 3812015801),
  );

  // Gently prefer continuing on sidewalks/scenic or crossing streets naturally (varied corner turning!)
  return graph.edges[pool[hash % pool.length]];
}

/**
 * Spawns varied locals & joggers across the blueprint Sidewalk & Crosswalk Graph (turning street corners,
 * crossing crosswalks, and strolling beaches/parks/piers) while guaranteeing distinct base avatars per bucket.
 */
export function createPedestrians(count = 144, sidewalkGraph?: SidewalkGraph): PedestrianState[] {
  const rng = createRng(551305);
  const peds: PedestrianState[] = [];
  const graph = sidewalkGraph ?? getDefaultSidewalkGraph();
  const routeCount = STROLL_ROUTES.length;

  // Spawn strictly on non-crosswalk edges (sidewalks & scenic paths) so nobody starts in the middle of asphalt!
  const walkableEdges = graph.edges.filter((e) => e.kind !== 'crosswalk');

  for (let i = 0; i < count; i++) {
    const routeIdx = i % routeCount;
    const slotOnRoute = Math.floor(i / routeCount);
    const route = STROLL_ROUTES[routeIdx];

    // Pick a well-distributed sidewalk or scenic edge across all 14 districts
    const edgeIdx = (Math.floor((i * walkableEdges.length) / Math.max(1, count)) + (i % 7) * 3) % walkableEdges.length;
    const edge = walkableEdges[edgeIdx];
    const fromNode = graph.nodes[edge.fromNode];
    const toNode = graph.nodes[edge.toNode];
    const t = 0.14 + rng() * 0.72;
    const x = fromNode.x + (toNode.x - fromNode.x) * t + (rng() - 0.5) * 0.6;
    const z = fromNode.z + (toNode.z - fromNode.z) * t + (rng() - 0.5) * 0.6;

    // Guarantee each slot (0..perRoute-1) on the SAME route bucket gets a DIFFERENT base avatar (0..5)!
    const avatarBase = (slotOnRoute + routeIdx * 5) % BASE_AVATAR_COUNT;
    const styleTier = (routeIdx + slotOnRoute * 3) % 12;
    const variantIndex = styleTier * BASE_AVATAR_COUNT + avatarBase;

    // Mix casual strollers (1.2-1.75 m/s) with energetic boardwalk/park/avenue joggers (2.2-2.7 m/s)
    const isJogger = (i * 7 + routeIdx) % 11 === 0;
    const speed = isJogger ? 2.2 + rng() * 0.5 : 1.2 + rng() * 0.55;
    const initYaw = yawFromDir(toNode.x - fromNode.x, toNode.z - fromNode.z);

    peds.push({
      id: i,
      routeIndex: routeIdx,
      variantIndex,
      x,
      y: getGroundHeight(x, z),
      z,
      vx: Math.sin(initYaw) * speed,
      vy: 0,
      vz: -Math.cos(initYaw) * speed,
      yaw: initYaw,
      speed,
      actualSpeed: speed,
      walkPhase: rng() * Math.PI * 2,
      waypoints: route,
      wpIndex: 1,
      dir: slotOnRoute % 2 === 0 ? 1 : -1,
      navEdgeId: edge.id,
      navFromNode: edge.fromNode,
      navToNode: edge.toNode,
      behaviorMode: 'stroll',
      behaviorTimer: 0,
      poiCooldown: 6 + rng() * 14,
      lookTargetYaw: initYaw,
      fleeDirX: 0,
      fleeDirZ: 0,
      ragdollMode: 'normal',
      ragdollTimer: 0,
      fallPitch: 0,
      fallRoll: 0,
      angVelPitch: 0,
      angVelRoll: 0,
      angVelYaw: 0,
      lastImpactSpeed: 0,
      lastImpactKind: 'none',
      pendingRagdollImpact: null,
      rapierControlled: false,
      hp: PED_MAX_HP,
      maxHp: PED_MAX_HP,
      knockedOut: false,
      koTimer: 0,
      hostile: i % 5 < 2,
      attackKind: 'none',
      attackTimer: 0,
      attackDuration: 0,
      attackHitTriggered: false,
      attackCooldown: 0,
      hitFlinchTimer: 0,
    });
  }

  return peds;
}

let pedRecycleCursor = 0;

/**
 * Invisibly streams distant non-ragdolling pedestrians (> PED_RECYCLE_DIST away) onto active
 * sidewalks & scenic paths in the outer ring [PED_SPAWN_MIN, PED_SPAWN_MAX] around the player.
 */
function recyclePedestrianNearFocus(
  p: PedestrianState,
  peds: PedestrianState[],
  graph: SidewalkGraph,
  focusX: number,
  focusZ: number,
): void {
  const eCount = graph.edges.length;
  if (eCount === 0) return;
  const minSq = PED_SPAWN_MIN * PED_SPAWN_MIN;
  const maxSq = PED_SPAWN_MAX * PED_SPAWN_MAX;
  const startEdge = pedRecycleCursor % eCount;
  pedRecycleCursor = (pedRecycleCursor + 13) % eCount;

  for (let step = 0; step < eCount; step++) {
    const eIdx = (startEdge + step) % eCount;
    const edge = graph.edges[eIdx];
    if (edge.kind === 'crosswalk') continue; // Never spawn mid-street!
    const a = graph.nodes[edge.fromNode];
    const b = graph.nodes[edge.toNode];

    // Quick midpoint reject before fine sampling
    const midX = (a.x + b.x) * 0.5;
    const midZ = (a.z + b.z) * 0.5;
    const maxReach = PED_SPAWN_MAX + edge.length * 0.6;
    if ((midX - focusX) * (midX - focusX) + (midZ - focusZ) * (midZ - focusZ) > maxReach * maxReach) {
      continue;
    }

    for (let s = 0; s < 5; s++) {
      const jitter = ((p.id * 17 + step * 11 + s * 7) % 11) * 0.01;
      const t = 0.1 + s * 0.18 + jitter;
      const sx = a.x + (b.x - a.x) * t;
      const sz = a.z + (b.z - a.z) * t;
      const dSq = (sx - focusX) * (sx - focusX) + (sz - focusZ) * (sz - focusZ);
      if (dSq < minSq || dSq > maxSq) continue;
      if (isDeepWater(sx, sz)) continue;

      let crowded = false;
      for (let j = 0; j < peds.length; j++) {
        const o = peds[j];
        if (o === p) continue;
        const ox = o.x - sx;
        const oz = o.z - sz;
        if (ox * ox + oz * oz < 3.4 * 3.4) {
          crowded = true;
          break;
        }
      }
      if (crowded) continue;

      p.navEdgeId = edge.id;
      p.navFromNode = edge.fromNode;
      p.navToNode = edge.toNode;
      p.behaviorMode = 'stroll';
      p.behaviorTimer = 0;
      p.x = sx;
      p.z = sz;
      p.y = getGroundHeight(sx, sz);
      p.yaw = yawFromDir(b.x - a.x, b.z - a.z);
      p.vx = Math.sin(p.yaw) * p.speed;
      p.vz = -Math.cos(p.yaw) * p.speed;
      p.actualSpeed = p.speed;
      p.hp = p.maxHp;
      p.knockedOut = false;
      p.koTimer = 0;
      p.attackKind = 'none';
      p.attackTimer = 0;
      p.attackDuration = 0;
      p.attackHitTriggered = false;
      p.attackCooldown = 0;
      p.hitFlinchTimer = 0;
      return;
    }
  }
}

const pedGrid = new DynamicPointGrid(6, 256, 1024);
const pedTrafficGrid = new DynamicPointGrid(10, 128, 512);
const pedVehicleGrid = new DynamicPointGrid(12, 128, 512);
const _pedTcHull: OrientedCarHull = {
  x: 0,
  z: 0,
  yaw: 0,
  vx: 0,
  vz: 0,
  halfWidth: 1.04,
  halfLength: 2.24,
};

export function stepPedestrians(
  peds: PedestrianState[],
  vehicles: VehicleState[],
  dt: number,
  trafficCars: TrafficCarState[] = [],
  colliders: AABB[] = [],
  focusX?: number,
  focusZ?: number,
  propObbs: OBB2D[] = [],
  context?: PedestrianStepContext,
): void {
  const count =
    context?.activeCount !== undefined
      ? Math.min(peds.length, Math.max(0, context.activeCount))
      : peds.length;
  if (count === 0) return;
  const safeDt = clamp(dt, 0.001, 0.05);
  const pedRadius = 0.44;
  const recycleSq = PED_RECYCLE_DIST * PED_RECYCLE_DIST;
  const activeSimSq = (PED_RENDER_DIST + 30) * (PED_RENDER_DIST + 30);
  let recycledThisStep = 0;

  const graph = context?.sidewalkGraph ?? getDefaultSidewalkGraph();
  const signals = context?.signals ?? null;
  const elapsed = context?.elapsed ?? 0;
  const dangerPulses = context?.dangerPulses;
  const effectiveObbs = context?.propObbs ?? propObbs;
  const poiHash = getPedPoiHash(graph);

  // Build spatial grids once per tick to eliminate O(N^2) ped-ped, ped-vehicle, ped-traffic, and TTC crowd scans (active slots only!)
  pedGrid.rebuild(peds, count);
  const hasVehicles = vehicles.length > 0;
  if (hasVehicles) {
    pedVehicleGrid.rebuild(vehicles, vehicles.length);
  }
  const tCount =
    context?.activeTrafficCount !== undefined
      ? Math.min(trafficCars.length, Math.max(0, context.activeTrafficCount))
      : trafficCars.length;
  const hasTraffic = tCount > 0;
  pedTrafficGrid.rebuild(trafficCars, tCount);

  for (let i = 0; i < count; i++) {
    const p = peds[i];
    p.lastImpactSpeed = 0;
    p.lastImpactKind = 'none';

    let distFocusSq = 0;
    if (focusX !== undefined && focusZ !== undefined) {
      const dfx = p.x - focusX;
      const dfz = p.z - focusZ;
      distFocusSq = dfx * dfx + dfz * dfz;
      if (
        p.ragdollMode === 'normal' &&
        !p.rapierControlled &&
        distFocusSq > recycleSq &&
        recycledThisStep < 4
      ) {
        recyclePedestrianNearFocus(p, peds, graph, focusX, focusZ);
        recycledThisStep++;
        const nfx = p.x - focusX;
        const nfz = p.z - focusZ;
        distFocusSq = nfx * nfx + nfz * nfz;
      }
    }
    const isNearFocus = focusX === undefined || distFocusSq <= activeSimSq;

    // 1. Check solid oriented vehicle collisions against player vehicles & nearby AI traffic cars!
    if (isNearFocus && hasVehicles) {
      pedVehicleGrid.forEachIndexInRadius(p.x, p.z, 4.5, (vi) => {
        const v = vehicles[vi];
        if (p.ragdollMode === 'airborne' && p.y > v.y + 2.0) return;
        const dxv = p.x - v.x;
        const dzv = p.z - v.z;
        if (dxv * dxv + dzv * dzv > 12) return;
        const hit = resolveCircleOrientedCar(p.x, p.z, pedRadius, v);
        if (hit.hit) {
          const impact = applyCarHitToHuman(p, v, hit, false);
          if (impact > 2.0) {
            const damp = clamp(1 - impact * 0.0035, 0.9, 0.99);
            v.vx *= damp;
            v.vz *= damp;
            v.pitchTilt = clamp(v.pitchTilt + 0.018, -0.065, 0.065);
            v.lastCollisionImpact = Math.max(v.lastCollisionImpact, impact * 0.65);
          }
        }
      });
    }

    if (isNearFocus && hasTraffic) {
      pedTrafficGrid.forEachIndexInRadius(p.x, p.z, 3.6, (ti) => {
        const tc = trafficCars[ti];
        if (p.ragdollMode === 'airborne' && p.y > tc.y + 2.0) return;
        const dxt = p.x - tc.x;
        const dzt = p.z - tc.z;
        if (dxt * dxt + dzt * dzt > 12) return;
        _pedTcHull.x = tc.x;
        _pedTcHull.z = tc.z;
        _pedTcHull.yaw = tc.yaw;
        _pedTcHull.vx = tc.vx;
        _pedTcHull.vz = tc.vz;
        _pedTcHull.halfWidth = 1.04;
        _pedTcHull.halfLength = 2.24;
        const hit = resolveCircleOrientedCar(p.x, p.z, pedRadius, _pedTcHull);
        if (hit.hit) {
          const impact = applyCarHitToHuman(p, _pedTcHull, hit, false);
          if (impact > 2.0) {
            tc.speed *= 0.4;
          }
        }
      });
    }

    // Solid oriented hull collisions against ALL active police cruisers (pursuit + ambient patrol)
    const policeCruisers = context?.policeCruisers;
    if (isNearFocus && policeCruisers && policeCruisers.length > 0) {
      for (let ci = 0; ci < policeCruisers.length; ci++) {
        const c = policeCruisers[ci];
        if (!c.active) continue;
        if (p.ragdollMode === 'airborne' && p.y > c.y + 2.2) continue;
        const dxc = p.x - c.x;
        const dzc = p.z - c.z;
        if (dxc * dxc + dzc * dzc > 16) continue;
        _pedTcHull.x = c.x;
        _pedTcHull.z = c.z;
        _pedTcHull.yaw = c.yaw;
        _pedTcHull.vx = c.vx;
        _pedTcHull.vz = c.vz;
        _pedTcHull.halfWidth = c.modelKind === 'suv' ? 1.08 : 1.02;
        _pedTcHull.halfLength = c.modelKind === 'suv' ? 2.42 : 2.30;
        const hit = resolveCircleOrientedCar(p.x, p.z, pedRadius, _pedTcHull);
        if (hit.hit) {
          const impact = applyCarHitToHuman(p, _pedTcHull, hit, false);
          if (impact > 2.2) {
            c.speed *= 0.55;
          }
        }
      }
    }

    if (p.knockedOut) {
      p.koTimer = Math.max(0, p.koTimer - safeDt);
      if (p.ragdollMode === 'downed' && p.koTimer > 0) {
        p.ragdollTimer = Math.max(p.ragdollTimer, 0.25);
      }
      if (p.koTimer <= 0) {
        p.knockedOut = false;
        p.hp = Math.round(p.maxHp * 0.55);
        p.ragdollMode = 'recovering';
        p.ragdollTimer = 0.65;
        p.behaviorMode = 'flee';
        p.behaviorTimer = 4.0;
        p.fleeDirX = Math.sin(p.yaw);
        p.fleeDirZ = -Math.cos(p.yaw);
      }
    }

    // 2. When Rapier3D articulated ragdoll or 3-stage physical get-up owns this pedestrian, skip strolling!
    if (p.rapierControlled) {
      p.actualSpeed = 0;
      continue;
    }

    // 3. Fallback tumble/stumble/slide/recovery when Rapier3D isn't active (light stumbles or headless tests)
    if (stepHumanRagdollPhysics(p, safeDt, colliders, false)) {
      p.actualSpeed = Math.hypot(p.vx, p.vz);
      continue;
    }

    if (p.knockedOut) {
      p.ragdollMode = 'downed';
      p.ragdollTimer = 0.25;
      p.fallPitch = -Math.PI * 0.5;
      p.vx = 0;
      p.vz = 0;
      p.actualSpeed = 0;
      continue;
    }

    // 4. City-Life Behavioral FSM: fight -> panic/flee -> crosswalk waiting/crossing -> Smart-Object POI -> strolling
    const usingCustomWaypoints = p.waypoints !== STROLL_ROUTES[p.routeIndex] || p.navEdgeId < 0;

    // 4a. Check nearby danger pulses (crashes, horns, struck pedestrians) & out-of-control skidding traffic cars!
    if (isNearFocus && p.behaviorMode !== 'flee' && p.behaviorMode !== 'fight') {
      let threatX = 0;
      let threatZ = 0;
      let triggered = false;
      if (dangerPulses && dangerPulses.length > 0) {
        for (let dIdx = 0; dIdx < dangerPulses.length; dIdx++) {
          const dp = dangerPulses[dIdx];
          const dxD = p.x - dp.x;
          const dzD = p.z - dp.z;
          if (dxD * dxD + dzD * dzD <= dp.radius * dp.radius) {
            threatX = dp.x;
            threatZ = dp.z;
            triggered = true;
            break;
          }
        }
      }
      if (!triggered && hasTraffic) {
        pedTrafficGrid.forEachIndexInRadius(p.x, p.z, 16, (cIdx) => {
          const tc = trafficCars[cIdx];
          if (tc.stunnedTimer > 0.35 && Math.hypot(tc.vx, tc.vz) > 3.5) {
            const dxT = p.x - tc.x;
            const dzT = p.z - tc.z;
            if (dxT * dxT + dzT * dzT <= 16 * 16) {
              threatX = tc.x;
              threatZ = tc.z;
              triggered = true;
              return false;
            }
          }
        });
      }
      if (triggered) {
        const ax = p.x - threatX;
        const az = p.z - threatZ;
        const aLen = Math.hypot(ax, az);
        const baseAngle = aLen > 0.05 ? Math.atan2(ax, az) : p.yaw;
        const spread = ((p.id % 7) - 3) * 0.14;
        p.fleeDirX = Math.sin(baseAngle + spread);
        p.fleeDirZ = Math.cos(baseAngle + spread);
        p.behaviorMode = 'flee';
        p.behaviorTimer = 3.0 + (p.id % 5) * 0.35;
      }
    }

    // 4b. Handle FIGHT or FLEE state
    let targetX = p.x;
    let targetZ = p.z;
    let modeSpeedMul = 1.0;

    if (p.behaviorMode === 'fight') {
      p.behaviorTimer -= safeDt;
      const pt = context?.playerTarget;
      const dToPlayer = pt ? Math.hypot(pt.x - p.x, pt.z - p.z) : Infinity;
      if (!pt || !pt.onFoot || !pt.alive || p.behaviorTimer <= 0 || dToPlayer > 28) {
        p.behaviorMode = 'stroll';
        p.behaviorTimer = 0;
        if (!usingCustomWaypoints) {
          reattachPedToNearestEdge(p, graph);
        }
      } else if (dToPlayer <= 1.38 || p.attackTimer > 0) {
        p.vx = 0;
        p.vz = 0;
        p.actualSpeed = lerp(p.actualSpeed, 0, clamp(safeDt * 12, 0, 1));
        p.yaw = lerpAngle(p.yaw, yawFromDir(pt.x - p.x, pt.z - p.z), clamp(safeDt * 14, 0, 1));
        continue;
      } else {
        targetX = pt.x;
        targetZ = pt.z;
        modeSpeedMul = Math.max(2.2, 4.3 / Math.max(0.8, p.speed));
      }
    }

    if (p.behaviorMode === 'flee') {
      p.behaviorTimer -= safeDt;
      if (p.behaviorTimer <= 0) {
        p.behaviorMode = 'stroll';
        p.behaviorTimer = 0;
        if (!usingCustomWaypoints) {
          reattachPedToNearestEdge(p, graph);
        }
      } else {
        targetX = p.x + p.fleeDirX * 14;
        targetZ = p.z + p.fleeDirZ * 14;
        modeSpeedMul = Math.max(2.1, 3.6 / Math.max(0.8, p.speed));
      }
    }

    // 4c. Handle IDLE_POI state (stand naturally facing café/storefront/bench/ocean, then resume stroll)
    if (p.behaviorMode === 'idle_poi') {
      p.behaviorTimer -= safeDt;
      p.vx = 0;
      p.vz = 0;
      p.actualSpeed = lerp(p.actualSpeed, 0, clamp(safeDt * 10, 0, 1));
      p.yaw = lerpAngle(p.yaw, p.lookTargetYaw, clamp(safeDt * 5.0, 0, 1));
      if (p.behaviorTimer <= 0) {
        p.behaviorMode = 'stroll';
        p.behaviorTimer = 0;
      }
      continue;
    }

    // 4d. Handle WAIT_CROSSWALK state (wait politely at curb until Walk phase + traffic gap clears!)
    if (p.behaviorMode === 'wait_crosswalk' && !usingCustomWaypoints) {
      p.behaviorTimer += safeDt;
      const waitEdge = graph.edges[p.navEdgeId];
      if (!waitEdge || waitEdge.kind !== 'crosswalk') {
        p.behaviorMode = 'stroll';
        p.behaviorTimer = 0;
      } else if (isCrosswalkSafeToEnter(waitEdge, graph, signals, elapsed, vehicles, trafficCars)) {
        p.behaviorMode = 'crossing';
        p.behaviorTimer = 0;
      } else if (p.behaviorTimer > 22) {
        // Impatience fallback: turn along an adjacent sidewalk instead of waiting indefinitely
        const corner = graph.nodes[waitEdge.fromNode];
        const altId = corner?.edges.find((eid) => graph.edges[eid].kind !== 'crosswalk');
        if (altId !== undefined) {
          const alt = graph.edges[altId];
          p.navEdgeId = alt.id;
          p.navFromNode = alt.fromNode;
          p.navToNode = alt.toNode;
        }
        p.behaviorMode = 'stroll';
        p.behaviorTimer = 0;
      } else {
        p.vx = 0;
        p.vz = 0;
        p.actualSpeed = lerp(p.actualSpeed, 0, clamp(safeDt * 10, 0, 1));
        p.yaw = lerpAngle(p.yaw, p.lookTargetYaw, clamp(safeDt * 5.5, 0, 1));
        continue;
      }
    }

    // 4e. Determine normal/crossing navigation goal when not fleeing or fighting
    if (p.behaviorMode !== 'flee' && p.behaviorMode !== 'fight') {
      if (usingCustomWaypoints) {
        const target = p.waypoints[p.wpIndex];
        targetX = target.x;
        targetZ = target.z;
        const dist = Math.hypot(targetX - p.x, targetZ - p.z);
        if (dist < 2.2) {
          let next = p.wpIndex + p.dir;
          if (next >= p.waypoints.length || next < 0) {
            p.dir = p.dir === 1 ? -1 : 1;
            next = clamp(p.wpIndex + p.dir, 0, p.waypoints.length - 1);
          }
          p.wpIndex = next;
          targetX = p.waypoints[p.wpIndex].x;
          targetZ = p.waypoints[p.wpIndex].z;
        }
      } else {
        let curEdge = graph.edges[p.navEdgeId];
        if (!curEdge) {
          curEdge = graph.edges[0];
          p.navEdgeId = curEdge.id;
          p.navFromNode = curEdge.fromNode;
          p.navToNode = curEdge.toNode;
        }
        let toNode = graph.nodes[p.navToNode];
        const distToNode = Math.hypot(toNode.x - p.x, toNode.z - p.z);

        // Smart-Object POI pauses along sidewalks & overlooks (casual strollers pause to admire storefronts/views!)
        if (
          p.behaviorMode === 'stroll' &&
          curEdge.kind !== 'crosswalk' &&
          p.speed < 2.05 &&
          isNearFocus &&
          poiHash
        ) {
          p.poiCooldown = Math.max(0, p.poiCooldown - safeDt);
          if (p.poiCooldown <= 0) {
            poiHash.queryRadius(p.x, p.z, 2.5, queryPoiBuf);
            if (queryPoiBuf.length > 0) {
              const poi = queryPoiBuf[0];
              const dPoiSq = (poi.x - p.x) * (poi.x - p.x) + (poi.z - p.z) * (poi.z - p.z);
              if (dPoiSq <= 2.4 * 2.4) {
                p.behaviorMode = 'idle_poi';
                p.behaviorTimer = 2.8 + ((p.id * 19 + Math.floor(elapsed)) % 35) * 0.1;
                p.poiCooldown = 24 + ((p.id * 11) % 18);
                p.lookTargetYaw = yawFromDir(poi.lookX - p.x, poi.lookZ - p.z);
                p.vx = 0;
                p.vz = 0;
                p.actualSpeed = lerp(p.actualSpeed, 0, clamp(safeDt * 10, 0, 1));
                continue;
              }
            }
          }
        }

        if (distToNode < 1.9) {
          // Finished crossing -> back to stroll!
          if (p.behaviorMode === 'crossing') {
            p.behaviorMode = 'stroll';
          }
          const nextEdge = pickNextSidewalkEdge(p, graph, p.navToNode, p.navFromNode);
          if (nextEdge) {
            p.navEdgeId = nextEdge.id;
            p.navFromNode = nextEdge.fromNode;
            p.navToNode = nextEdge.toNode;
            toNode = graph.nodes[nextEdge.toNode];

            if (nextEdge.kind === 'crosswalk') {
              p.lookTargetYaw = yawFromDir(toNode.x - p.x, toNode.z - p.z);
              if (isCrosswalkSafeToEnter(nextEdge, graph, signals, elapsed, vehicles, trafficCars)) {
                p.behaviorMode = 'crossing';
                p.behaviorTimer = 0;
              } else {
                p.behaviorMode = 'wait_crosswalk';
                p.behaviorTimer = 0;
                p.vx = 0;
                p.vz = 0;
                p.actualSpeed = lerp(p.actualSpeed, 0, clamp(safeDt * 10, 0, 1));
                continue;
              }
            }
          }
        }
        if (p.behaviorMode === 'crossing') {
          modeSpeedMul = 1.18; // Brisk crosswalk pace — never freeze mid-road!
        }
        targetX = toNode.x;
        targetZ = toNode.z;
      }
    }

    let dx = targetX - p.x;
    let dz = targetZ - p.z;
    const dist = Math.hypot(dx, dz);

    // 5. Predictive TTC crowd avoidance + smooth car & outdoor prop OBB steering!
    let avoidX = 0;
    let avoidZ = 0;
    let speedBoost = 1.0;
    const goalDirX = dist > 0.05 ? dx / dist : 0;
    const goalDirZ = dist > 0.05 ? dz / dist : 0;

    if (isNearFocus) {
      const steerAroundCar = (cx: number, cz: number, cvx: number, cvz: number, radius: number) => {
        if (cvx * cvx + cvz * cvz > 196) return;
        const ox = p.x - cx;
        const oz = p.z - cz;
        const dSq = ox * ox + oz * oz;
        if (dSq >= radius * radius || dSq <= 0.0001) return;
        const d = Math.sqrt(dSq);
        const nx = ox / d;
        const nz = oz / d;
        const tx = -nz;
        const tz = nx;
        const sideSign = tx * goalDirX + tz * goalDirZ >= 0 ? 1 : -1;
        const strength = clamp((radius - d) / radius, 0.2, 1.0) * 1.45;
        avoidX += (nx * 0.65 + tx * sideSign * 0.75) * strength;
        avoidZ += (nz * 0.65 + tz * sideSign * 0.75) * strength;
        speedBoost = Math.max(speedBoost, 1.25);
      };

      if (hasVehicles) {
        pedVehicleGrid.forEachIndexInRadius(p.x, p.z, 5.2, (vi) => {
          const v = vehicles[vi];
          steerAroundCar(v.x, v.z, v.vx, v.vz, 4.4);
        });
      }
      if (hasTraffic) {
        pedTrafficGrid.forEachIndexInRadius(p.x, p.z, 3.9, (ti) => {
          const tc = trafficCars[ti];
          steerAroundCar(tc.x, tc.z, tc.vx, tc.vz, 3.8);
        });
      }

      // Proactive tangential sidestep around outdoor street furniture (cafés, palms, benches, planters, bollards!)
      if (effectiveObbs.length > 0) {
        forEachNearbyOBB(effectiveObbs, p.x, p.z, 2.8, (obb) => {
          if (obb.disabled) return;
          const ox = p.x - obb.cx;
          const oz = p.z - obb.cz;
          const effR = Math.hypot(obb.halfW, obb.halfD) + pedRadius + 0.75;
          const dSq = ox * ox + oz * oz;
          if (dSq >= effR * effR || dSq <= 1e-6) return;
          const d = Math.sqrt(dSq);
          // Only steer if obstacle is roughly ahead or very close
          const fwdDot = (-ox / d) * goalDirX + (-oz / d) * goalDirZ;
          if (fwdDot < -0.15 && d > effR * 0.65) return;
          const nx = ox / d;
          const nz = oz / d;
          const tx = -nz;
          const tz = nx;
          const sideSign = tx * goalDirX + tz * goalDirZ >= 0 ? 1 : -1;
          const strength = clamp((effR - d) / effR, 0.15, 1.0) * 1.1;
          avoidX += (nx * 0.55 + tx * sideSign * 0.85) * strength;
          avoidZ += (nz * 0.55 + tz * sideSign * 0.85) * strength;
        });
      }

      // Predictive TTC (Time-To-Collision) + right-hand passing crowd avoidance via spatial hash!
      const desiredVx = goalDirX * p.speed;
      const desiredVz = goalDirZ * p.speed;
      pedGrid.forEachIndexInRadius(p.x, p.z, 4.4, (j) => {
        if (i === j) return;
        const other = peds[j];
        const ox = p.x - other.x;
        const oz = p.z - other.z;
        const dSq = ox * ox + oz * oz;
        if (dSq <= 1e-6 || dSq > 4.4 * 4.4) return;
        const d = Math.sqrt(dSq);

        // 1) Immediate personal-space separation (< 1.65m) with right-hand pass bias
        if (d < 1.65) {
          const nx = ox / d;
          const nz = oz / d;
          const push = (1.65 - d) * 0.45;
          avoidX += (nx * 0.65 - nz * 0.48) * push;
          avoidZ += (nz * 0.65 + nx * 0.48) * push;
          return;
        }

        // 2) Predictive Time-To-Collision (1.65m .. 4.4m): smoothly curve right before meeting oncoming walkers
        const relPosX = other.x - p.x;
        const relPosZ = other.z - p.z;
        const relVelX = desiredVx - other.vx;
        const relVelZ = desiredVz - other.vz;
        const relVelSq = relVelX * relVelX + relVelZ * relVelZ;
        if (relVelSq > 0.15) {
          const closingDot = relPosX * relVelX + relPosZ * relVelZ;
          if (closingDot > 0) {
            const ttc = closingDot / relVelSq;
            if (ttc > 0 && ttc < 2.2) {
              // Closest point of approach distance squared
              const cpaX = relPosX - relVelX * ttc;
              const cpaZ = relPosZ - relVelZ * ttc;
              const cpaDistSq = cpaX * cpaX + cpaZ * cpaZ;
              if (cpaDistSq < 1.05 * 1.05) {
                const urgency = ((2.2 - ttc) / 2.2) * 0.42;
                // Polite right-hand sidestep relative to our goal direction
                const rightX = -goalDirZ;
                const rightZ = goalDirX;
                avoidX += rightX * urgency;
                avoidZ += rightZ * urgency;
              }
            }
          }
        }
      });
    }

    // Clamp avoidance magnitude so walkers stay smoothly forward-moving instead of oscillating in place
    const avoidMagSq = avoidX * avoidX + avoidZ * avoidZ;
    if (avoidMagSq > 0.88 * 0.88) {
      const sc = 0.88 / Math.sqrt(avoidMagSq);
      avoidX *= sc;
      avoidZ *= sc;
    }

    const prevX = p.x;
    const prevZ = p.z;

    if (dist > 0.05) {
      dx = goalDirX + avoidX;
      dz = goalDirZ + avoidZ;
      const len = Math.hypot(dx, dz) || 1;
      dx /= len;
      dz /= len;

      const curSpeed = p.speed * speedBoost * modeSpeedMul;
      let nextX = p.x + dx * curSpeed * safeDt;
      let nextZ = p.z + dz * curSpeed * safeDt;

      // Resolve building facade AABBs via spatial grid
      if (isNearFocus && colliders.length > 0) {
        forEachNearbyAABB(colliders, nextX, nextZ, pedRadius + 0.5, (box) => {
          const res = resolveCircleAABB(nextX, nextZ, pedRadius, box);
          if (res.hit) {
            nextX += res.dx;
            nextZ += res.dz;
          }
        });
      }

      // Resolve outdoor street furniture OBBs (cafés, benches, palms, planters, bollards, hydrants, loungers!)
      if (isNearFocus && effectiveObbs.length > 0) {
        forEachNearbyOBB(effectiveObbs, nextX, nextZ, 2.5, (obb) => {
          const res = resolveCircleOBB(nextX, nextZ, pedRadius, obb);
          if (res.hit) {
            nextX += res.dx;
            nextZ += res.dz;
          }
        });
      }

      if (!isDeepWater(nextX, nextZ)) {
        p.x = nextX;
        p.z = nextZ;
      }
      if (isNearFocus) {
        p.y = getGroundHeight(p.x, p.z);
      }

      const movedX = p.x - prevX;
      const movedZ = p.z - prevZ;
      p.vx = movedX / safeDt;
      p.vz = movedZ / safeDt;
      const instSpeed = Math.hypot(p.vx, p.vz);
      p.actualSpeed = lerp(p.actualSpeed, instSpeed, clamp(safeDt * 10, 0, 1));

      if (instSpeed > 0.12) {
        p.yaw = lerpAngle(p.yaw, yawFromDir(dx, dz), clamp(safeDt * 6.5, 0, 1));
        p.walkPhase += instSpeed * safeDt * 2.1;
      }
    } else {
      p.vx = 0;
      p.vz = 0;
      p.actualSpeed = lerp(p.actualSpeed, 0, clamp(safeDt * 10, 0, 1));
    }
  }
}

export interface PedestrianRenderer {
  root: THREE.Group;
  attachGltfPeople: (clonePerson: (variantIndex: number) => ClonedPerson | null) => void;
  applyGraphicsOptions: (opts: { renderDist: number; activeCount: number }) => void;
  spawnPendingRagdolls: (peds: PedestrianState[], ragdollWorld: RagdollPhysicsWorld, focusX: number, focusZ: number) => void;
  syncFromState: (
    peds: PedestrianState[],
    dt: number,
    focusX: number,
    focusZ: number,
    ragdollWorld?: RagdollPhysicsWorld | null,
  ) => void;
}

interface PedInstance {
  root: THREE.Group;
  tumblePivot: THREE.Group;
  avatarRoot: THREE.Object3D | null;
  /** Small facial/hair submeshes (eyes, back hair, shades) only drawn up close. */
  detailMeshes?: THREE.Mesh[];
  detailShown?: boolean;
  variantIndex: number;
  rig: HumanRigController | null;
}

/**
 * Renders 144 varied locals across all 14 districts using styled Ready Player Me
 * civilian avatars driven by 4 distinct studio optical mocap walk clips + idle/run,
 * seamlessly handing off to live 11-limb Rapier3D articulated ragdolls & 3-stage physical get-ups on impact!
 */
export function createPedestrianMeshes(peds: PedestrianState[], scene: THREE.Scene): PedestrianRenderer {
  const container = new THREE.Group();
  const shadowTex = createContactShadowTexture();
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.65,
  });
  const shadowGeo = new THREE.PlaneGeometry(1.0, 1.0);
  shadowGeo.rotateX(-Math.PI * 0.5);

  const instances: PedInstance[] = [];
  for (const p of peds) {
    const pedRoot = new THREE.Group();
    pedRoot.position.set(p.x, p.y, p.z);
    pedRoot.rotation.y = -p.yaw;
    pedRoot.visible = false;

    const tumblePivot = new THREE.Group();
    tumblePivot.position.y = 0.92;
    pedRoot.add(tumblePivot);

    container.add(pedRoot);
    instances.push({ root: pedRoot, tumblePivot, avatarRoot: null, variantIndex: p.variantIndex, rig: null });
  }
  scene.add(container);

  let elapsedAccum = 0;
  let frameCount = 0;
  let gfxRenderDist = PED_RENDER_DIST;
  let gfxActiveCount = instances.length;

  return {
    root: container,
    applyGraphicsOptions(opts: { renderDist: number; activeCount: number }) {
      gfxRenderDist = Math.max(20, opts.renderDist);
      gfxActiveCount = Math.min(instances.length, Math.max(0, Math.round(opts.activeCount)));
      for (let i = gfxActiveCount; i < instances.length; i++) {
        instances[i].root.visible = false;
      }
    },
    attachGltfPeople(clonePerson) {
      for (let i = 0; i < instances.length; i++) {
        const inst = instances[i];
        const cloned = clonePerson(inst.variantIndex);
        if (!cloned) continue;

        cloned.scene.position.y = -0.92;
        const detailMeshes: THREE.Mesh[] = [];
        cloned.scene.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.castShadow = false;
            obj.receiveShadow = false;
            if (PED_DETAIL_PART_RE.test(obj.name)) detailMeshes.push(obj);
          }
        });
        inst.detailMeshes = detailMeshes;
        inst.detailShown = true;

        const shadow = new THREE.Mesh(shadowGeo, shadowMat);
        shadow.position.y = 0.03;
        inst.root.add(shadow);
        inst.tumblePivot.add(cloned.scene);
        inst.avatarRoot = cloned.scene;

        const rig = createHumanRigController(
          cloned.scene,
          cloned.animations,
          cloned.preferredWalkClip,
        );
        rig.update(0.016, 4.0, false, true, i * 0.73);
        rig.mixer.setTime((i * 0.73) % 2.0);
        inst.rig = rig;
      }
    },

    spawnPendingRagdolls(statePeds, ragdollWorld, focusX, focusZ) {
      for (let i = 0; i < statePeds.length && i < instances.length; i++) {
        const p = statePeds[i];
        const impact = p.pendingRagdollImpact;
        if (!impact) continue;
        p.pendingRagdollImpact = null;

        const inst = instances[i];
        if (!inst.avatarRoot) continue;
        const dSq = (p.x - focusX) * (p.x - focusX) + (p.z - focusZ) * (p.z - focusZ);
        if (dSq > PED_RENDER_DIST * PED_RENDER_DIST) continue;

        // Ensure neutral tumblePivot & fresh world matrices before spawning 11-limb Rapier ragdoll
        inst.root.visible = true;
        inst.root.position.set(p.x, p.y, p.z);
        inst.root.rotation.set(0, -p.yaw, 0);
        inst.tumblePivot.position.y = 0.92;
        inst.tumblePivot.rotation.set(0, 0, 0);
        inst.root.updateMatrixWorld(true);

        const spawned = ragdollWorld.spawnRagdoll(`ped:${p.id}`, inst.root, inst.avatarRoot, impact, false, p.knockedOut);
        if (spawned) {
          p.rapierControlled = true;
          p.fallPitch = 0;
          p.fallRoll = 0;
        }
      }
    },

    syncFromState(
      statePeds: PedestrianState[],
      dt: number,
      focusX: number,
      focusZ: number,
      ragdollWorld?: RagdollPhysicsWorld | null,
    ) {
      elapsedAccum += dt;
      frameCount++;
      const renderDistSq = gfxRenderDist * gfxRenderDist;
      // Animation LOD: full rate up close, half rate mid-range, quarter rate far away.
      const halfRateDist = Math.min(25, gfxRenderDist * 0.3);
      const halfRateSq = halfRateDist * halfRateDist;
      const quarterRateDist = Math.min(60, gfxRenderDist * 0.6);
      const quarterRateSq = quarterRateDist * quarterRateDist;
      const activeLim = Math.min(statePeds.length, instances.length, gfxActiveCount);
      for (let i = 0; i < activeLim; i++) {
        const p = statePeds[i];
        const inst = instances[i];
        if (!inst.rig) continue;

        // Sync active Rapier3D ragdoll / knocked-out sprawl / 3-stage physical get-up back into PedestrianState
        if (p.rapierControlled && ragdollWorld) {
          ragdollWorld.setStayDown(`ped:${p.id}`, p.knockedOut);
          const status = ragdollWorld.getStatus(`ped:${p.id}`);
          if (status) {
            p.x = status.x;
            p.y = status.y;
            p.z = status.z;
            p.yaw = status.yaw;
            p.ragdollMode =
              status.phase === 'ragdoll' ? 'airborne' : status.phase === 'downed' ? 'downed' : 'recovering';
            inst.root.visible = true;
            inst.tumblePivot.position.y = 0.92;
            inst.tumblePivot.rotation.set(0, 0, 0);
            continue;
          } else {
            p.rapierControlled = false;
            p.ragdollMode = 'normal';
            p.fallPitch = 0;
            p.fallRoll = 0;
            p.vx = 0;
            p.vz = 0;
            p.actualSpeed = 0;
          }
        }

        // Distance-cull far skinned pedestrians (>110m) & half-rate animate distant walkers (68-110m)
        const dSq = (p.x - focusX) * (p.x - focusX) + (p.z - focusZ) * (p.z - focusZ);
        if (dSq > renderDistSq) {
          inst.root.visible = false;
          continue;
        }
        inst.root.visible = true;
        inst.root.position.set(p.x, p.y, p.z);
        inst.root.rotation.y = -p.yaw;
        inst.tumblePivot.position.y = computeTumblePivotY(p.fallPitch, p.fallRoll, p.ragdollMode);
        inst.tumblePivot.rotation.set(p.fallPitch, 0, p.fallRoll);

        const showDetail = dSq < PED_DETAIL_DIST_SQ;
        if (inst.detailMeshes && showDetail !== inst.detailShown) {
          inst.detailShown = showDetail;
          for (let m = 0; m < inst.detailMeshes.length; m++) inst.detailMeshes[m].visible = showDetail;
        }

        const animStride = dSq > quarterRateSq ? 4 : dSq > halfRateSq ? 2 : 1;
        if (animStride > 1 && (i + frameCount) % animStride !== 0 && p.behaviorMode !== 'fight' && p.hitFlinchTimer <= 0) {
          continue;
        }
        if (p.pendingHitReact) {
          p.pendingHitReact = false;
          inst.rig.playCombatAction('hitReact');
        }
        const rigDt = dt * animStride;
        const ragdollFrozen = p.knockedOut || p.ragdollMode === 'airborne' || p.ragdollMode === 'downed';
        // Drive mocap Idle/Walk/Run & playback speed from ACTUAL ground velocity (zero moonwalking!)
        const isJogging = p.actualSpeed > 2.05;
        const animSpeed =
          p.ragdollMode === 'normal'
            ? p.actualSpeed * 2.4
            : p.ragdollMode === 'recovering'
              ? 0.1
              : 1.0;
        inst.rig.update(rigDt, animSpeed, isJogging, p.ragdollMode !== 'airborne', elapsedAccum + i, ragdollFrozen);
        if (inst.avatarRoot && (ragdollFrozen || p.ragdollMode === 'recovering')) {
          applyGroundedPose(inst.avatarRoot, p.fallPitch, p.fallRoll, p.ragdollMode, p.id);
        } else if (
          inst.avatarRoot &&
          !ragdollFrozen &&
          p.ragdollMode === 'normal' &&
          inst.rig.getActiveMode() !== 'hitReact'
        ) {
          applyCombatPoseOverlay(inst.avatarRoot, p);
        }
      }
    },
  };
}
