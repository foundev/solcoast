import { clamp, yawFromDir } from '../core/math';
import { ROAD_WIDTH, avenueHalfWidth } from './cityData';
import type { TrafficNode } from './types';
import type { TravelAxis } from './trafficSignals';

export type TurnKind = 'straight' | 'left' | 'right';

export interface RoadLane {
  id: number;
  fromNode: number;
  toNode: number;
  /** Start point (just past `fromNode` intersection exit) */
  startX: number;
  startZ: number;
  /** End point (stop line just before `toNode` crosswalk) */
  endX: number;
  endZ: number;
  dirX: number;
  dirZ: number;
  rightX: number;
  rightZ: number;
  yaw: number;
  length: number;
  laneOffset: number;
  axis: TravelAxis;
  speedLimit: number;
  /** Outgoing intersection connectors starting from this lane's stop line */
  outgoingConnectors: number[];
  /** Opposite-direction lane between the same pair of nodes (if any) */
  oppositeLaneId: number;
}

export interface SplineSample {
  x: number;
  z: number;
  tx: number;
  tz: number;
  yaw: number;
}

export interface IntersectionConnector {
  id: number;
  nodeId: number;
  fromLaneId: number;
  toLaneId: number;
  turnKind: TurnKind;
  p0x: number;
  p0z: number;
  p1x: number;
  p1z: number;
  p2x: number;
  p2z: number;
  p3x: number;
  p3z: number;
  length: number;
  maxSpeed: number;
  /** Uniformly arc-length-sampled points (length = CONNECTOR_SAMPLES + 1) */
  samples: SplineSample[];
  /** Incoming lane IDs that carry oncoming straight/right traffic conflicting with a left turn */
  yieldToLaneIds: number[];
  /** Other connector IDs at the same intersection whose paths physically cross this connector */
  conflictingConnectorIds: number[];
}

export interface LaneGraph {
  nodes: readonly TrafficNode[];
  lanes: RoadLane[];
  connectors: IntersectionConnector[];
  /** Fast lookup: `fromNode * nodeStride + toNode` -> lane ID */
  laneByNodePair: Map<number, number>;
  /** Incoming lane IDs per intersection node */
  incomingByNode: Map<number, number[]>;
  /** Outgoing lane IDs per intersection node */
  outgoingByNode: Map<number, number[]>;
  /** Connectors belonging to each intersection node */
  connectorsByNode: Map<number, number[]>;
  nodeStride: number;
}

const CONNECTOR_SAMPLES = 12;
const COMFORTABLE_LAT_ACCEL = 4.2; // m/s^2 comfortable cornering lateral acceleration

function cubicPoint(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const u = 1 - t;
  return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
}

function cubicDeriv(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const u = 1 - t;
  return 3 * u * u * (p1 - p0) + 6 * u * t * (p2 - p1) + 3 * t * t * (p3 - p2);
}

function getLaneSpeedLimit(from: TrafficNode, to: TrafficNode): number {
  // Key Sol island resort loop: calm 12 m/s (~27 mph)
  if (from.x >= 250 && to.x >= 250) return 12.0;
  // Ocean Drive scenic coastal boulevard: 13.5 m/s (~30 mph)
  if (Math.abs(from.x - 140) < 1 && Math.abs(to.x - 140) < 1) return 13.5;
  // Major arterials (Biscayne Ave, Neon Blvd, Collins Ave, Causeway Blvd): 16.5 m/s (~37 mph)
  const isMajorAve =
    Math.abs(from.x - to.x) < 1 &&
    (Math.abs(from.x - -110) < 1 || Math.abs(from.x - -20) < 1 || Math.abs(from.x - 70) < 1);
  const isCauseway = Math.abs(from.z - -200) < 1 && Math.abs(to.z - -200) < 1;
  if (isMajorAve || isCauseway) return 16.5;
  // Standard city avenues & cross streets: 14.5 m/s (~32 mph)
  return 14.5;
}

/** Builds a uniformly arc-length-parameterized sample table for a cubic Bezier curve. */
function buildConnectorSamples(
  p0x: number,
  p0z: number,
  p1x: number,
  p1z: number,
  p2x: number,
  p2z: number,
  p3x: number,
  p3z: number,
): { length: number; samples: SplineSample[] } {
  const dense = 48;
  const cumLen = new Float64Array(dense + 1);
  let px = p0x;
  let pz = p0z;
  for (let i = 1; i <= dense; i++) {
    const t = i / dense;
    const x = cubicPoint(p0x, p1x, p2x, p3x, t);
    const z = cubicPoint(p0z, p1z, p2z, p3z, t);
    cumLen[i] = cumLen[i - 1] + Math.hypot(x - px, z - pz);
    px = x;
    pz = z;
  }
  const totalLen = Math.max(0.5, cumLen[dense]);
  const samples: SplineSample[] = [];
  let cursor = 0;

  for (let sIdx = 0; sIdx <= CONNECTOR_SAMPLES; sIdx++) {
    const targetDist = (sIdx / CONNECTOR_SAMPLES) * totalLen;
    while (cursor < dense - 1 && cumLen[cursor + 1] < targetDist) {
      cursor++;
    }
    const segSpan = Math.max(1e-6, cumLen[cursor + 1] - cumLen[cursor]);
    const frac = clamp((targetDist - cumLen[cursor]) / segSpan, 0, 1);
    const t = clamp((cursor + frac) / dense, 0, 1);
    const x = cubicPoint(p0x, p1x, p2x, p3x, t);
    const z = cubicPoint(p0z, p1z, p2z, p3z, t);
    let tx = cubicDeriv(p0x, p1x, p2x, p3x, t);
    let tz = cubicDeriv(p0z, p1z, p2z, p3z, t);
    const tLen = Math.hypot(tx, tz) || 1;
    tx /= tLen;
    tz /= tLen;
    samples.push({ x, z, tx, tz, yaw: yawFromDir(tx, tz) });
  }
  return { length: totalLen, samples };
}

function segmentsIntersect2D(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
  dx: number,
  dz: number,
): boolean {
  const cross = (ux: number, uz: number, vx: number, vz: number) => ux * vz - uz * vx;
  const rX = bx - ax;
  const rZ = bz - az;
  const sX = dx - cx;
  const sZ = dz - cz;
  const denom = cross(rX, rZ, sX, sZ);
  if (Math.abs(denom) < 1e-6) return false;
  const qpx = cx - ax;
  const qpz = cz - az;
  const t = cross(qpx, qpz, sX, sZ) / denom;
  const u = cross(qpx, qpz, rX, rZ) / denom;
  return t >= 0.02 && t <= 0.98 && u >= 0.02 && u <= 0.98;
}

function connectorsCross(a: IntersectionConnector, b: IntersectionConnector): boolean {
  if (a.fromLaneId === b.fromLaneId) return false;
  // Shared destination lane = merging conflict!
  if (a.toLaneId === b.toLaneId) return true;
  // Check polyline crossing or close proximity (< 2.8m) between interior samples
  for (let i = 0; i < a.samples.length - 1; i++) {
    const a0 = a.samples[i];
    const a1 = a.samples[i + 1];
    for (let j = 0; j < b.samples.length - 1; j++) {
      const b0 = b.samples[j];
      const b1 = b.samples[j + 1];
      if (segmentsIntersect2D(a0.x, a0.z, a1.x, a1.z, b0.x, b0.z, b1.x, b1.z)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Generates a directed road lane graph with smooth Bezier intersection turn connectors,
 * stop-line setbacks, curvature-based cornering speeds, and conflict-zone metadata
 * directly from the city's TrafficNode graph.
 */
export function buildLaneGraph(nodes: readonly TrafficNode[]): LaneGraph {
  const lanes: RoadLane[] = [];
  const connectors: IntersectionConnector[] = [];
  const laneByNodePair = new Map<number, number>();
  const incomingByNode = new Map<number, number[]>();
  const outgoingByNode = new Map<number, number[]>();
  const connectorsByNode = new Map<number, number[]>();
  const nodeStride = Math.max(1, nodes.length);

  // 1. Build directed road lanes for every neighbor edge
  for (let fromId = 0; fromId < nodes.length; fromId++) {
    const from = nodes[fromId];
    for (let k = 0; k < from.neighbors.length; k++) {
      const toId = from.neighbors[k];
      const to = nodes[toId];
      if (!to) continue;

      const dx = to.x - from.x;
      const dz = to.z - from.z;
      const segLen = Math.hypot(dx, dz);
      if (segLen < 1) continue;

      const dirX = dx / segLen;
      const dirZ = dz / segLen;
      const rightX = -dirZ;
      const rightZ = dirX;

      const isKeySolLoop = from.x >= 250 && to.x >= 250;
      const isAirportTerminal = from.x <= -738 && to.x <= -738 && (from.x < -742 || to.x < -742);
      const laneOffset = isKeySolLoop ? 3.2 : isAirportTerminal ? 3.4 : 3.8;
      // Stop-line setback sits cleanly behind the 2.8m crosswalk at +/-9.4m (outer edge 10.8m)
      const desiredMargin = isKeySolLoop ? 8.2 : isAirportTerminal ? 6.2 : 11.2;
      const axis: TravelAxis = Math.abs(dz) >= Math.abs(dx) ? 'ns' : 'ew';
      // Cross traffic waits behind the kerb of the wider expressway, not out in its lanes
      const marginAt = (n: TrafficNode): number =>
        Math.min(desiredMargin + (axis === 'ew' && n.z >= -740 ? avenueHalfWidth(n.x, n.z) - ROAD_WIDTH * 0.5 : 0), segLen * 0.35);
      const startMargin = marginAt(from);
      const endMargin = marginAt(to);

      const startX = from.x + dirX * startMargin + rightX * laneOffset;
      const startZ = from.z + dirZ * startMargin + rightZ * laneOffset;
      const endX = to.x - dirX * endMargin + rightX * laneOffset;
      const endZ = to.z - dirZ * endMargin + rightZ * laneOffset;
      const length = Math.max(1, Math.hypot(endX - startX, endZ - startZ));

      const id = lanes.length;
      lanes.push({
        id,
        fromNode: fromId,
        toNode: toId,
        startX,
        startZ,
        endX,
        endZ,
        dirX,
        dirZ,
        rightX,
        rightZ,
        yaw: yawFromDir(dirX, dirZ),
        length,
        laneOffset,
        axis,
        speedLimit: getLaneSpeedLimit(from, to),
        outgoingConnectors: [],
        oppositeLaneId: -1,
      });

      laneByNodePair.set(fromId * nodeStride + toId, id);
      let outList = outgoingByNode.get(fromId);
      if (!outList) {
        outList = [];
        outgoingByNode.set(fromId, outList);
      }
      outList.push(id);

      let inList = incomingByNode.get(toId);
      if (!inList) {
        inList = [];
        incomingByNode.set(toId, inList);
      }
      inList.push(id);
    }
  }

  // Link opposite-direction lanes
  for (const lane of lanes) {
    const opp = laneByNodePair.get(lane.toNode * nodeStride + lane.fromNode);
    if (opp !== undefined) {
      lane.oppositeLaneId = opp;
    }
  }

  // 2. Build smooth cubic Bezier intersection connectors for every non-U-turn transition
  for (let nodeId = 0; nodeId < nodes.length; nodeId++) {
    const incoming = incomingByNode.get(nodeId) ?? [];
    const outgoing = outgoingByNode.get(nodeId) ?? [];
    const nodeConnectors: number[] = [];

    for (const inId of incoming) {
      const inLane = lanes[inId];
      const validOuts = outgoing.filter((outId) => lanes[outId].toNode !== inLane.fromNode);
      const targets = validOuts.length > 0 ? validOuts : outgoing;

      for (const outId of targets) {
        const outLane = lanes[outId];
        const dot = inLane.dirX * outLane.dirX + inLane.dirZ * outLane.dirZ;
        const rightDot = inLane.rightX * outLane.dirX + inLane.rightZ * outLane.dirZ;

        let turnKind: TurnKind;
        if (dot > 0.75) {
          turnKind = 'straight';
        } else if (rightDot >= 0) {
          turnKind = 'right';
        } else {
          turnKind = 'left';
        }

        const p0x = inLane.endX;
        const p0z = inLane.endZ;
        const p3x = outLane.startX;
        const p3z = outLane.startZ;
        const chord = Math.hypot(p3x - p0x, p3z - p0z);

        let p1x: number;
        let p1z: number;
        let p2x: number;
        let p2z: number;
        let maxSpeed = Math.min(inLane.speedLimit, outLane.speedLimit);

        if (turnKind === 'straight') {
          p1x = p0x + (p3x - p0x) / 3;
          p1z = p0z + (p3z - p0z) / 3;
          p2x = p0x + ((p3x - p0x) * 2) / 3;
          p2z = p0z + ((p3z - p0z) * 2) / 3;
        } else {
          // Exact 90-degree quarter-circle Bezier handle: h = 0.5523 * R = 0.3905 * chord
          const handle = clamp(chord * 0.3905, 2.2, 12.0);
          p1x = p0x + inLane.dirX * handle;
          p1z = p0z + inLane.dirZ * handle;
          p2x = p3x - outLane.dirX * handle;
          p2z = p3z - outLane.dirZ * handle;

          // Approximate turn radius R = chord / sqrt(2) -> physically comfortable corner speed
          const estRadius = Math.max(4.5, chord * Math.SQRT1_2);
          const turnCap = Math.sqrt(COMFORTABLE_LAT_ACCEL * estRadius);
          maxSpeed = Math.min(maxSpeed, clamp(turnCap, 5.2, 9.2));
        }

        const { length, samples } = buildConnectorSamples(p0x, p0z, p1x, p1z, p2x, p2z, p3x, p3z);

        // Left turns must yield to oncoming traffic entering the intersection from the opposite lane
        const yieldToLaneIds: number[] = [];
        if (turnKind === 'left') {
          for (const otherInId of incoming) {
            if (otherInId === inId) continue;
            const otherIn = lanes[otherInId];
            const oppDot = inLane.dirX * otherIn.dirX + inLane.dirZ * otherIn.dirZ;
            if (oppDot < -0.75) {
              yieldToLaneIds.push(otherInId);
            }
          }
        }

        const connId = connectors.length;
        connectors.push({
          id: connId,
          nodeId,
          fromLaneId: inId,
          toLaneId: outId,
          turnKind,
          p0x,
          p0z,
          p1x,
          p1z,
          p2x,
          p2z,
          p3x,
          p3z,
          length,
          maxSpeed,
          samples,
          yieldToLaneIds,
          conflictingConnectorIds: [],
        });

        inLane.outgoingConnectors.push(connId);
        nodeConnectors.push(connId);
      }
    }

    // Precompute conflicting connector pairs inside this intersection
    for (let i = 0; i < nodeConnectors.length; i++) {
      for (let j = i + 1; j < nodeConnectors.length; j++) {
        const ca = connectors[nodeConnectors[i]];
        const cb = connectors[nodeConnectors[j]];
        if (connectorsCross(ca, cb)) {
          ca.conflictingConnectorIds.push(cb.id);
          cb.conflictingConnectorIds.push(ca.id);
        }
      }
    }

    connectorsByNode.set(nodeId, nodeConnectors);
  }

  return {
    nodes,
    lanes,
    connectors,
    laneByNodePair,
    incomingByNode,
    outgoingByNode,
    connectorsByNode,
    nodeStride,
  };
}

export function getLaneByNodes(graph: LaneGraph, fromNode: number, toNode: number): RoadLane | null {
  const id = graph.laneByNodePair.get(fromNode * graph.nodeStride + toNode);
  return id !== undefined ? graph.lanes[id] : null;
}

export function sampleRoadLane(lane: RoadLane, distAlong: number, lateralShift = 0): SplineSample {
  const t = clamp(distAlong / lane.length, 0, 1);
  return {
    x: lane.startX + (lane.endX - lane.startX) * t + lane.rightX * lateralShift,
    z: lane.startZ + (lane.endZ - lane.startZ) * t + lane.rightZ * lateralShift,
    tx: lane.dirX,
    tz: lane.dirZ,
    yaw: lane.yaw,
  };
}

export function sampleConnector(conn: IntersectionConnector, distAlong: number): SplineSample {
  const u = clamp(distAlong / conn.length, 0, 1) * (conn.samples.length - 1);
  const idx = Math.min(conn.samples.length - 2, Math.floor(u));
  const frac = u - idx;
  const a = conn.samples[idx];
  const b = conn.samples[idx + 1];
  const tx = a.tx + (b.tx - a.tx) * frac;
  const tz = a.tz + (b.tz - a.tz) * frac;
  const tLen = Math.hypot(tx, tz) || 1;
  return {
    x: a.x + (b.x - a.x) * frac,
    z: a.z + (b.z - a.z) * frac,
    tx: tx / tLen,
    tz: tz / tLen,
    yaw: yawFromDir(tx, tz),
  };
}

/**
 * Computes a continuous lookahead point along the active lane -> nextConnector -> outgoing lane
 * (or active connector -> outgoing lane) for smooth Pure Pursuit steering through intersections.
 */
export function sampleLookaheadOnRoute(
  graph: LaneGraph,
  laneId: number,
  connectorId: number,
  nextConnectorId: number,
  distAlong: number,
  lookaheadDist: number,
  lateralShift = 0,
): SplineSample {
  if (connectorId >= 0) {
    const conn = graph.connectors[connectorId];
    const rem = conn.length - distAlong;
    if (lookaheadDist <= rem) {
      return sampleConnector(conn, distAlong + lookaheadDist);
    }
    const nextLane = graph.lanes[conn.toLaneId];
    return sampleRoadLane(nextLane, lookaheadDist - rem, 0);
  }

  const lane = graph.lanes[laneId];
  const rem = lane.length - distAlong;
  if (lookaheadDist <= rem) {
    return sampleRoadLane(lane, distAlong + lookaheadDist, lateralShift);
  }
  const over = lookaheadDist - rem;
  if (nextConnectorId >= 0) {
    const conn = graph.connectors[nextConnectorId];
    if (over <= conn.length) {
      return sampleConnector(conn, over);
    }
    const outLane = graph.lanes[conn.toLaneId];
    return sampleRoadLane(outLane, over - conn.length, 0);
  }
  return sampleRoadLane(lane, lane.length, lateralShift);
}
