import * as THREE from 'three';
import { bakeColorIntoVertices, colorFoldSignature, mergeBakedGeometries } from './meshMerge';
import { PED_MAX_HP, SECURITY_MAX_HP, type HumanAttackKind } from '../core/health';
import type { WindowPeekMode } from '../systems/graphicsSettings';
import {
  clamp,
  distXZ,
  forwardFromYaw,
  lerp,
  lerpAngle,
  resolveCircleAABB,
  resolveCircleOBB,
  rightFromYaw,
  yawFromDir,
  type AABB,
  type OBB2D,
} from '../core/math';
import {
  applyCombatPoseOverlay,
  applyLuggagePullPose,
  applyPersonMannerismPose,
  createHumanRigController,
  createPersonPersonality,
  type HumanRigController,
  type PersonPersonalityProfile,
} from '../entities/humanRig';
import { AIRPORT_TERMINAL_CONFIG } from './airportTerminalInterior';
import { createBaggageClaimSystem, type BaggageClaimSystem } from './baggageClaimSystem';
import {
  createAirportTerminalLiveSystem,
  type AirportTerminalLiveSystem,
} from './airportTerminalLiveSystem';
import {
  createAirportSecuritySystem,
  type AirportSecuritySystem,
  type DynamicSolidCircle,
} from './airportSecuritySystem';
import type { PlayerFlightTicket } from './airportSimulation';
import { applyLuggagePalette, createVariedLuggageMesh } from './luggageVariety';
import type { FootMoveInput, PlayerState } from '../entities/player';
import type {
  ClonedPerson,
  InteriorPropKind,
  InteriorTextureKey,
  InteriorTextureMap,
  NpcUniformKind,
} from './assets';
import { getGroundHeight } from './cityData';
import { createFountainWaterEffect, type AnimatedFountainWater } from './fountains';
import { createContactShadowTexture } from './textures';

export type InteriorId =
  | 'hotel-solaire'
  | 'club-neon'
  | 'cafe-habana'
  | 'wynwood-gallery'
  | 'sol-customs'
  | 'biscayne-vault'
  | 'marina-charter'
  | 'neon-arcade'
  | 'keysol-safehouse'
  | 'bayview-penthouse'
  | 'emerald-casino'
  | 'sol-precinct'
  | 'biscayne-med'
  | 'ocean-gym'
  | 'starlight-studio'
  | 'port-hangar'
  | 'port-exchange'
  | 'sunset-observatory'
  | 'grove-conservatory'
  | 'highlands-motorsport'
  | 'pelican-lighthouse'
  | 'airport-terminal';

export type CeilingStyle =
  | 'coffered'
  | 'rafters'
  | 'trusses'
  | 'skylight'
  | 'gallery-track'
  | 'neon-cove';

export interface InteriorRoomDef {
  id: string;
  name: string;
  shortLabel: string;
  /** Zero-indexed floor level (0 = 1F, 1 = 2F, 2 = 3F). Defaults to 0. */
  floor?: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  height: number;
  floorColorA: string;
  floorColorB: string;
  floorMapTint: string;
  wallColor: number;
  ceilingColor: number;
  lightColor: number;
  lightIntensity: number;
  ambientIntensity: number;
  floorRoughness?: number;
  floorMetalness?: number;
  /** Photographic Poly Haven PBR texture set for floor & walls */
  floorPbr: InteriorTextureKey;
  floorTint?: number;
  wallPbr: InteriorTextureKey;
  wallTint?: number;
  /** Architectural wainscoting lower wall + chair rail + crown molding */
  wainscotColor?: number;
  crownColor?: number;
  ceilingStyle: CeilingStyle;
  sconceColor?: number;
}

export interface InteriorDoorwayDef {
  /** Wall plane axis: 'x' means wall at x = coord spanning z in [min, max] */
  axis: 'x' | 'z';
  coord: number;
  min: number;
  max: number;
  height: number;
  frameColor: number;
  accentNeon?: number;
  floor?: number;
}

export interface InteriorWindowDef {
  /** Wall plane axis: 'x' means wall at x = coord spanning z in [min, max] */
  axis: 'x' | 'z';
  coord: number;
  min: number;
  max: number;
  sillY: number;
  topY: number;
  frameColor: number;
  cols?: number;
  tintColor?: number;
  opacity?: number;
  /** Optional intentional exterior tint color & darker exterior opacity (e.g. nightclub or bathroom privacy tint) */
  exteriorTintColor?: number;
  exteriorOpacity?: number;
  floor?: number;
}

export interface InteriorPropPlacement {
  kind: InteriorPropKind;
  x: number;
  y?: number;
  z: number;
  rotY?: number;
  scale?: number;
  /** If true, y is ceiling height and prop hangs downward from y */
  hangFromCeiling?: boolean;
  floor?: number;
}

export interface InteriorNpcDef {
  id: string;
  name: string;
  role: string;
  x: number;
  z: number;
  yaw: number;
  variantIndex: number;
  lines: string[];
  actionCost?: number;
  actionToast?: string;
  dancing?: boolean;
  floor?: number;
  /** Optional 3D hotel staff uniform (bellhop, maid, concierge, bartender, waiter, security) */
  uniform?: NpcUniformKind;
  /** Optional living patrol loop inside the interior (walks between waypoints using mocap Walk) */
  patrol?: { x: number; z: number }[];
  patrolIndex?: number;
  patrolPause?: number;
  /** Optional walk speed override (default 1.25 m/s) */
  patrolSpeed?: number;
  /** When true, after reaching the final patrol waypoint the NPC loops seamlessly back to waypoint 0 (for boarding/TSA queues!) */
  queueLoop?: boolean;
  /** When true, attaches a rolling carry-on suitcase trailing beside the NPC! */
  carryLuggage?: boolean;
  /** When true, suppresses floating overhead nameplate (for random passengers / ambient crowd patrons) */
  hideNameplate?: boolean;
  hp?: number;
  maxHp?: number;
  knockedOut?: boolean;
  koTimer?: number;
  hostile?: boolean;
  attackKind?: HumanAttackKind;
  attackTimer?: number;
  attackDuration?: number;
  attackHitTriggered?: boolean;
  attackCooldown?: number;
  hitFlinchTimer?: number;
  homeX?: number;
  homeZ?: number;
  homeYaw?: number;
}

export function ensureNpcHealth(npc: InteriorNpcDef): { hp: number; maxHp: number } {
  if (npc.maxHp === undefined) {
    npc.maxHp = npc.uniform === 'security' ? SECURITY_MAX_HP : PED_MAX_HP;
  }
  if (npc.hp === undefined) {
    npc.hp = npc.maxHp;
  }
  if (npc.homeX === undefined) npc.homeX = npc.x;
  if (npc.homeZ === undefined) npc.homeZ = npc.z;
  if (npc.homeYaw === undefined) npc.homeYaw = npc.yaw;
  return { hp: npc.hp, maxHp: npc.maxHp };
}

export interface InteriorDoorDef {
  id: string;
  label: string;
  floor: number;
  axis: 'x' | 'z';
  coord: number;
  min: number;
  max: number;
  height: number;
  /** +1 or -1 swing direction when opening into the room */
  swingDir: 1 | -1;
  doubleDoor?: boolean;
  /** Optional keycard id required to unlock/open this door (e.g. 'hotel-suite-201', 'hotel-penthouse') */
  requiredKeycard?: string;
  /** If true, door belongs to an occupied guest room — cannot be unlocked; pressing [E] knocks! */
  occupied?: boolean;
  lockedToast?: string;
  knockLines?: string[];
  /** Side (+1 or -1 along wall normal) where electronic keycard reader sits (for suite entry doors) */
  readerSide?: 1 | -1;
}

export interface InteriorElevatorDef {
  floor: number;
  floorLabel: string;
  shortFloor: string;
  /** Interactive call trigger position right in front of the brass elevator doors */
  x: number;
  z: number;
  /** Player arrival spawn when stepping out of the elevator onto this floor */
  spawnX: number;
  spawnZ: number;
  spawnYaw: number;
  /** Optional keycard required to select this floor in the elevator (e.g. 'hotel-penthouse') */
  requiredKeycard?: string;
  lockedToast?: string;
}

export interface StorefrontDef {
  /** Exact world-space building wall plane to bolt the storefront flush onto */
  wallX: number;
  centerZ: number;
  /** Which direction the storefront faces into the street (+1 = East/+X, -1 = West/-X) */
  facingSignX: 1 | -1;
  signText: string;
  subtitle: string;
  style:
    | 'art-deco-hotel'
    | 'neon-club'
    | 'cuban-cafe'
    | 'modern-gallery'
    | 'auto-customs'
    | 'reserve-bank'
    | 'yacht-club'
    | 'retro-arcade'
    | 'luxury-villa'
    | 'sky-lounge'
    | 'grand-casino'
    | 'metro-precinct'
    | 'medical-center'
    | 'surf-gym'
    | 'sound-studio'
    | 'aviation-hangar'
    | 'maritime-exchange'
    | 'observatory'
    | 'botanical-conservatory'
    | 'motorsport-club'
    | 'lighthouse-lounge'
    | 'international-terminal';
}

export interface InteriorPropObb extends OBB2D {
  floor?: number;
}

export interface InteriorAABB extends AABB {
  floor?: number;
}

export interface InteriorDef {
  id: InteriorId;
  name: string;
  districtLabel: string;
  accentColor: number;
  /** World-space outdoor doorway trigger on sidewalk right in front of the double doors */
  entranceX: number;
  entranceZ: number;
  /** Facing yaw when stepping back outside */
  outdoorExitYaw: number;
  storefront: StorefrontDef;
  /** Overall bounding box across all rooms (for minimap framing) */
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  rooms: InteriorRoomDef[];
  doorways: InteriorDoorwayDef[];
  windows?: InteriorWindowDef[];
  doors?: InteriorDoorDef[];
  elevators?: InteriorElevatorDef[];
  /** Auto-generated perimeter & interior partition walls (with doorway cutouts) */
  walls: InteriorAABB[];
  /** Auto-generated exact tight rotated 2D OBB colliders for every floor-standing 3D prop! */
  propColliders: InteriorPropObb[];
  spawnX: number;
  spawnZ: number;
  spawnYaw: number;
  exitX: number;
  exitZ: number;
  /** Exact architectural built-in colliders (bars, counters, DJ stage, sculpture plinths) */
  colliders: InteriorAABB[];
  props: InteriorPropPlacement[];
  npcs: InteriorNpcDef[];
}

export const INTERIOR_ORIGIN_Y = -60;
export const FLOOR_STRIDE_Y = 12;
export const REAL_STORY_HEIGHT = 4.8;

/** Visual Y offset of a floor inside venue.group so all floors stack flush at their true 3D story heights! */
export function getVisualFloorBaseY(floor: number): number {
  return floor * REAL_STORY_HEIGHT;
}

export function getFloorFromPlayerY(playerY: number, def?: InteriorDef | null): number {
  const raw = Math.max(0, Math.round((playerY - INTERIOR_ORIGIN_Y) / FLOOR_STRIDE_Y));
  if (!def) return raw;
  let maxFloor = 0;
  for (const r of def.rooms) {
    if ((r.floor ?? 0) > maxFloor) maxFloor = r.floor ?? 0;
  }
  return clamp(raw, 0, maxFloor);
}

export function getInteriorWorldAnchor(
  def: InteriorDef,
  currentFloor = 0,
): { worldX: number; worldY: number; worldZ: number; worldRotY: number } {
  const worldRotY = def.storefront.facingSignX === 1 ? Math.PI * 0.5 : -Math.PI * 0.5;
  const exitRoom = getInteriorRoomAt(def, def.exitX, def.exitZ, 0);
  const exitWallZ = exitRoom.maxZ;
  const worldX = def.storefront.wallX - def.storefront.facingSignX * exitWallZ;
  // Step 1F floor 14cm above the outdoor sidewalk slab (0.22 -> 0.36m) so the floor & rugs NEVER Z-fight/flash!
  const baseGroundY = getGroundHeight(def.entranceX, def.entranceZ) + 0.14;
  const worldY = baseGroundY - currentFloor * (FLOOR_STRIDE_Y - REAL_STORY_HEIGHT);
  const worldZ = def.storefront.centerZ;
  return { worldX, worldY, worldZ, worldRotY };
}

export function interiorLocalToWorld(
  def: InteriorDef,
  lx: number,
  py: number,
  lz: number,
  currentFloor = getFloorFromPlayerY(py, def),
): { x: number; y: number; z: number; rotY: number } {
  const { worldX, worldY, worldZ, worldRotY } = getInteriorWorldAnchor(def, currentFloor);
  const sinR = Math.sin(worldRotY);
  const cosR = Math.cos(worldRotY);
  return {
    x: worldX + lx * cosR + lz * sinR,
    y: worldY + (py - INTERIOR_ORIGIN_Y),
    z: worldZ - lx * sinR + lz * cosR,
    rotY: worldRotY,
  };
}

export function getInteriorFloorLabel(def: InteriorDef, floor: number): string | null {
  const elev = def.elevators?.find((e) => e.floor === floor);
  return elev ? elev.shortFloor : null;
}

export function findNearbyInteriorElevator(
  def: InteriorDef,
  floor: number,
  x: number,
  z: number,
  maxRange = 2.6,
): InteriorElevatorDef | null {
  if (!def.elevators) return null;
  for (const e of def.elevators) {
    if (e.floor !== floor) continue;
    if (distXZ(x, z, e.x, e.z) <= maxRange) {
      return e;
    }
  }
  return null;
}

export function findNearbyInteriorDoor(
  def: InteriorDef,
  floor: number,
  x: number,
  z: number,
  maxRange = 2.1,
): InteriorDoorDef | null {
  if (!def.doors) return null;
  let best: InteriorDoorDef | null = null;
  let bestDist = maxRange;
  for (const d of def.doors) {
    if (d.floor !== floor) continue;
    const mid = (d.min + d.max) * 0.5;
    const dx = d.axis === 'x' ? x - d.coord : x - mid;
    const dz = d.axis === 'x' ? z - mid : z - d.coord;
    const dist = Math.hypot(dx, dz);
    if (dist <= bestDist) {
      bestDist = dist;
      best = d;
    }
  }
  return best;
}

/** Steps patrolling hotel staff smoothly along their floor waypoints (stops politely when player approaches). */
export function stepInteriorPatrols(
  def: InteriorDef,
  dt: number,
  playerX: number,
  playerZ: number,
  playerFloor: number,
): void {
  const safeDt = clamp(dt, 0.001, 0.05);
  for (const npc of def.npcs) {
    if (npc.knockedOut || npc.hostile) continue;
    if (!npc.patrol || npc.patrol.length < 2) continue;
    const npcFloor = npc.floor ?? 0;
    // Pause politely when a guest approaches on the same floor
    if (npcFloor === playerFloor && distXZ(playerX, playerZ, npc.x, npc.z) < 2.8) {
      continue;
    }
    if ((npc.patrolPause ?? 0) > 0) {
      npc.patrolPause = Math.max(0, (npc.patrolPause ?? 0) - safeDt);
      continue;
    }
    const idx = npc.patrolIndex ?? 1;
    const target = npc.patrol[idx % npc.patrol.length];
    const dx = target.x - npc.x;
    const dz = target.z - npc.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.22) {
      const nextIdx = idx + 1;
      if (npc.queueLoop && nextIdx >= npc.patrol.length) {
        // Seamless queue/boarding stream wrap: return to the tail of the line after stepping through the gate/checkpoint!
        npc.x = npc.patrol[0].x;
        npc.z = npc.patrol[0].z;
        npc.patrolIndex = 1;
        npc.patrolPause = 1.6;
      } else {
        npc.patrolIndex = nextIdx % npc.patrol.length;
        npc.patrolPause = npc.queueLoop ? 2.8 : 2.4;
      }
      continue;
    }
    const walkSpeed = npc.patrolSpeed ?? 1.25;
    const step = Math.min(dist, walkSpeed * safeDt);
    npc.x += (dx / dist) * step;
    npc.z += (dz / dist) * step;
    npc.yaw = lerpAngle(npc.yaw, yawFromDir(dx, dz), clamp(safeDt * 6.5, 0, 1));
  }
}

interface WallSegment {
  axis: 'x' | 'z';
  coord: number;
  start: number;
  end: number;
  outwardSign: 1 | -1;
  height: number;
  wallColor: number;
  room: InteriorRoomDef;
  floor: number;
  isExterior: boolean;
}

export interface ExteriorClerestorySpan {
  axis: 'x' | 'z';
  coord: number;
  start: number;
  end: number;
  outwardSign: 1 | -1;
  floor: number;
  room: InteriorRoomDef;
  bottomY: number;
  topY: number;
}

export interface ExteriorCornerColumnSpec {
  x: number;
  z: number;
  qx: 1 | -1;
  qz: 1 | -1;
  floor: number;
  bottomY: number;
  topY: number;
  room: InteriorRoomDef;
  kind: 'convex' | 'concave' | 'diagonal';
}

interface Rect2D {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

function subtractRects2D(base: Rect2D, cutters: Rect2D[]): Rect2D[] {
  let rects: Rect2D[] = [base];
  for (const c of cutters) {
    const next: Rect2D[] = [];
    for (const r of rects) {
      const ix0 = Math.max(r.minX, c.minX);
      const ix1 = Math.min(r.maxX, c.maxX);
      const iz0 = Math.max(r.minZ, c.minZ);
      const iz1 = Math.min(r.maxZ, c.maxZ);
      if (ix1 <= ix0 + 0.05 || iz1 <= iz0 + 0.05) {
        next.push(r);
        continue;
      }
      if (ix0 > r.minX + 0.05) next.push({ minX: r.minX, maxX: ix0, minZ: r.minZ, maxZ: r.maxZ });
      if (ix1 < r.maxX - 0.05) next.push({ minX: ix1, maxX: r.maxX, minZ: r.minZ, maxZ: r.maxZ });
      if (iz0 > r.minZ + 0.05) next.push({ minX: ix0, maxX: ix1, minZ: r.minZ, maxZ: iz0 });
      if (iz1 < r.maxZ - 0.05) next.push({ minX: ix0, maxX: ix1, minZ: iz1, maxZ: r.maxZ });
    }
    rects = next;
  }
  return rects;
}

/**
 * Computes exterior step-up clerestory wall spans wherever a taller room rises above
 * an adjacent shorter room on the same floor, ensuring zero open ceiling-level gaps.
 */
export function computeExteriorClerestorySpans(
  rooms: InteriorRoomDef[],
  getStoryHeight: (r: InteriorRoomDef) => number = (r) => r.height,
): ExteriorClerestorySpan[] {
  const spans: ExteriorClerestorySpan[] = [];
  for (const r of rooms) {
    const rFloor = r.floor ?? 0;
    const myH = getStoryHeight(r);
    const sameFloorOthers = rooms.filter((o) => o !== r && (o.floor ?? 0) === rFloor);
    const checkEdge = (
      axis: 'x' | 'z',
      coord: number,
      start: number,
      end: number,
      outwardSign: 1 | -1,
    ) => {
      const touching: { min: number; max: number; height: number }[] = [];
      for (const o of sameFloorOthers) {
        if (axis === 'x') {
          const touchCoord = outwardSign > 0 ? o.minX : o.maxX;
          if (Math.abs(touchCoord - coord) < 0.08) {
            const ovMin = Math.max(start, o.minZ);
            const ovMax = Math.min(end, o.maxZ);
            if (ovMax > ovMin + 0.05) touching.push({ min: ovMin, max: ovMax, height: getStoryHeight(o) });
          }
        } else {
          const touchCoord = outwardSign > 0 ? o.minZ : o.maxZ;
          if (Math.abs(touchCoord - coord) < 0.08) {
            const ovMin = Math.max(start, o.minX);
            const ovMax = Math.min(end, o.maxX);
            if (ovMax > ovMin + 0.05) touching.push({ min: ovMin, max: ovMax, height: getStoryHeight(o) });
          }
        }
      }
      if (touching.length === 0) return;

      const splitPts = new Set<number>([start, end]);
      for (const sp of touching) {
        if (sp.min > start + 0.05 && sp.min < end - 0.05) splitPts.add(sp.min);
        if (sp.max > start + 0.05 && sp.max < end - 0.05) splitPts.add(sp.max);
      }
      const sortedPts = Array.from(splitPts).sort((a, b) => a - b);
      for (let i = 0; i < sortedPts.length - 1; i++) {
        const s0 = sortedPts[i];
        const s1 = sortedPts[i + 1];
        if (s1 - s0 < 0.05) continue;
        const mid = (s0 + s1) * 0.5;
        const hits = touching.filter((sp) => mid >= sp.min + 0.02 && mid <= sp.max - 0.02);
        if (hits.length === 0) continue;
        const neighborH = Math.max(...hits.map((h) => h.height));
        if (myH > neighborH + 0.05) {
          spans.push({
            axis,
            coord,
            start: s0,
            end: s1,
            outwardSign,
            floor: rFloor,
            room: r,
            bottomY: neighborH,
            topY: myH,
          });
        }
      }
    };
    checkEdge('x', r.minX, r.minZ, r.maxZ, -1);
    checkEdge('x', r.maxX, r.minZ, r.maxZ, 1);
    checkEdge('z', r.minZ, r.minX, r.maxX, -1);
    checkEdge('z', r.maxZ, r.minX, r.maxX, 1);
  }
  return spans;
}

/**
 * Slices every floor by distinct room heights and computes solid 3D exterior corner columns
 * at every convex outer corner, concave inner L-corner, diagonal corner, and upper height-step corner.
 * Columns sit strictly in outside quadrants (zero interior room intrusion) and merge vertically.
 */
export function computeExteriorCornerColumns(
  rooms: InteriorRoomDef[],
  getStoryHeight: (r: InteriorRoomDef) => number = (r) => r.height,
): ExteriorCornerColumnSpec[] {
  const floors = Array.from(new Set(rooms.map((r) => r.floor ?? 0))).sort((a, b) => a - b);
  const merged = new Map<string, ExteriorCornerColumnSpec[]>();

  for (const fl of floors) {
    const fRooms = rooms.filter((r) => (r.floor ?? 0) === fl);
    const heightLevels = Array.from(
      new Set<number>([0, ...fRooms.map((r) => Math.round(getStoryHeight(r) * 100) / 100)]),
    ).sort((a, b) => a - b);

    for (let hi = 0; hi < heightLevels.length - 1; hi++) {
      const h0 = heightLevels[hi];
      const h1 = heightLevels[hi + 1];
      if (h1 - h0 < 0.05) continue;
      const activeRooms = fRooms.filter((r) => getStoryHeight(r) >= h1 - 0.04);
      if (activeRooms.length === 0) continue;

      const verts = new Map<string, [number, number]>();
      for (const r of activeRooms) {
        for (const vx of [r.minX, r.maxX]) {
          for (const vz of [r.minZ, r.maxZ]) {
            const key = `${Math.round(vx * 100)},${Math.round(vz * 100)}`;
            if (!verts.has(key)) verts.set(key, [vx, vz]);
          }
        }
      }

      const pushCol = (
        vx: number,
        vz: number,
        qx: 1 | -1,
        qz: 1 | -1,
        room: InteriorRoomDef,
        kind: 'convex' | 'concave' | 'diagonal',
      ) => {
        const colKey = `${fl}|${Math.round(vx * 100)}|${Math.round(vz * 100)}|${qx}|${qz}`;
        const list = merged.get(colKey);
        if (list) {
          const prev = list[list.length - 1];
          if (Math.abs(prev.topY - h0) < 0.05) {
            prev.topY = h1;
            return;
          }
          list.push({ x: vx, z: vz, qx, qz, floor: fl, bottomY: h0, topY: h1, room, kind });
        } else {
          merged.set(colKey, [{ x: vx, z: vz, qx, qz, floor: fl, bottomY: h0, topY: h1, room, kind }]);
        }
      };

      const quadrants: readonly [1 | -1, 1 | -1][] = [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ];

      for (const [vx, vz] of verts.values()) {
        const inside: { qx: 1 | -1; qz: 1 | -1; room: InteriorRoomDef }[] = [];
        const outside: { qx: 1 | -1; qz: 1 | -1 }[] = [];
        for (const [qx, qz] of quadrants) {
          const px = vx + qx * 0.12;
          const pz = vz + qz * 0.12;
          const hit = activeRooms.find((r) => px > r.minX && px < r.maxX && pz > r.minZ && pz < r.maxZ);
          if (hit) inside.push({ qx, qz, room: hit });
          else outside.push({ qx, qz });
        }

        if (inside.length === 1) {
          const { qx, qz, room } = inside[0];
          pushCol(vx, vz, (-qx) as 1 | -1, (-qz) as 1 | -1, room, 'convex');
        } else if (inside.length === 3 && outside.length === 1) {
          const { qx, qz } = outside[0];
          const primaryRoom = inside.reduce((best, cur) =>
            getStoryHeight(cur.room) > getStoryHeight(best.room) ? cur : best,
          ).room;
          pushCol(vx, vz, qx, qz, primaryRoom, 'concave');
        } else if (inside.length === 2 && outside.length === 2) {
          // Only diagonal checkerboard touches form corners here; straight wall seams are already flush
          const isDiagonal = inside[0].qx === -inside[1].qx && inside[0].qz === -inside[1].qz;
          if (isDiagonal) {
            const primaryRoom =
              getStoryHeight(inside[0].room) >= getStoryHeight(inside[1].room) ? inside[0].room : inside[1].room;
            for (const { qx, qz } of outside) {
              pushCol(vx, vz, qx, qz, primaryRoom, 'diagonal');
            }
          }
        }
      }
    }
  }

  const out: ExteriorCornerColumnSpec[] = [];
  for (const list of merged.values()) out.push(...list);
  return out;
}

function subtractIntervals(
  start: number,
  end: number,
  cuts: { min: number; max: number }[],
): { start: number; end: number }[] {
  let segs = [{ start, end }];
  for (const cut of cuts) {
    const next: { start: number; end: number }[] = [];
    for (const s of segs) {
      if (cut.max <= s.start + 0.01 || cut.min >= s.end - 0.01) {
        next.push(s);
      } else {
        if (cut.min > s.start + 0.05) next.push({ start: s.start, end: cut.min });
        if (cut.max < s.end - 0.05) next.push({ start: cut.max, end: s.end });
      }
    }
    segs = next;
  }
  return segs;
}

function computeRoomWallSegments(rooms: InteriorRoomDef[], doorways: InteriorDoorwayDef[]): WallSegment[] {
  const segs: WallSegment[] = [];
  for (const r of rooms) {
    const rFloor = r.floor ?? 0;
    const sameFloorOthers = rooms.filter((o) => o !== r && (o.floor ?? 0) === rFloor);
    const addEdge = (
      axis: 'x' | 'z',
      coord: number,
      start: number,
      end: number,
      outwardSign: 1 | -1,
    ) => {
      // Find adjacent rooms on the same floor touching the outward face of this wall edge
      const touchingSpans: { min: number; max: number }[] = [];
      for (const o of sameFloorOthers) {
        if (axis === 'x') {
          const touchCoord = outwardSign > 0 ? o.minX : o.maxX;
          if (Math.abs(touchCoord - coord) < 0.08) {
            const ovMin = Math.max(start, o.minZ);
            const ovMax = Math.min(end, o.maxZ);
            if (ovMax > ovMin + 0.05) touchingSpans.push({ min: ovMin, max: ovMax });
          }
        } else {
          const touchCoord = outwardSign > 0 ? o.minZ : o.maxZ;
          if (Math.abs(touchCoord - coord) < 0.08) {
            const ovMin = Math.max(start, o.minX);
            const ovMax = Math.min(end, o.maxX);
            if (ovMax > ovMin + 0.05) touchingSpans.push({ min: ovMin, max: ovMax });
          }
        }
      }

      // Split [start, end] at adjacent room boundaries so every sub-span is purely interior or purely exterior
      const splitPts = new Set<number>([start, end]);
      for (const sp of touchingSpans) {
        if (sp.min > start + 0.05 && sp.min < end - 0.05) splitPts.add(sp.min);
        if (sp.max > start + 0.05 && sp.max < end - 0.05) splitPts.add(sp.max);
      }
      const sortedPts = Array.from(splitPts).sort((a, b) => a - b);

      const cuts = doorways
        .filter((d) => (d.floor ?? 0) === rFloor && d.axis === axis && Math.abs(d.coord - coord) < 0.05)
        .map((d) => ({ min: Math.max(start, d.min), max: Math.min(end, d.max) }))
        .filter((c) => c.max > c.min + 0.05);

      for (let i = 0; i < sortedPts.length - 1; i++) {
        const s0 = sortedPts[i];
        const s1 = sortedPts[i + 1];
        if (s1 - s0 < 0.05) continue;
        const mid = (s0 + s1) * 0.5;
        const isShared = touchingSpans.some((sp) => mid >= sp.min + 0.02 && mid <= sp.max - 0.02);
        for (const s of subtractIntervals(s0, s1, cuts)) {
          segs.push({
            axis,
            coord,
            start: s.start,
            end: s.end,
            outwardSign,
            height: r.height,
            wallColor: r.wallColor,
            room: r,
            floor: rFloor,
            isExterior: !isShared,
          });
        }
      }
    };
    addEdge('x', r.minX, r.minZ, r.maxZ, -1);
    addEdge('x', r.maxX, r.minZ, r.maxZ, 1);
    addEdge('z', r.minZ, r.minX, r.maxX, -1);
    addEdge('z', r.maxZ, r.minX, r.maxX, 1);
  }
  return segs;
}

function buildWallColliders(rooms: InteriorRoomDef[], doorways: InteriorDoorwayDef[]): InteriorAABB[] {
  const segs = computeRoomWallSegments(rooms, doorways);
  const thick = 0.28;
  return segs.map((s) => {
    if (s.axis === 'x') {
      const x0 = s.outwardSign > 0 ? s.coord : s.coord - thick;
      const x1 = s.outwardSign > 0 ? s.coord + thick : s.coord;
      return { minX: x0, maxX: x1, minZ: s.start, maxZ: s.end, minY: 0, maxY: s.height, floor: s.floor };
    }
    const z0 = s.outwardSign > 0 ? s.coord : s.coord - thick;
    const z1 = s.outwardSign > 0 ? s.coord + thick : s.coord;
    return { minX: s.start, maxX: s.end, minZ: z0, maxZ: z1, minY: 0, maxY: s.height, floor: s.floor };
  });
}

// Exact measured floor-standing GLB footprints [widthX, depthZ] in meters (inset ~4-6cm on soft edges/leaves
// so collisions hug the visible 3D mesh tightly with zero invisible forcefields!)
const PROP_FOOTPRINTS: Partial<Record<InteriorPropKind, [number, number]>> = {
  armchair: [0.74, 0.86],
  art_deco_fountain: [3.28, 3.28],
  fountain_plaza_grand: [11.8, 11.8],
  fountain_spanish_courtyard: [3.28, 3.28],
  fountain_modern_zen: [4.52, 3.12],
  artist_easel: [1.02, 0.84],
  bar_stool: [0.42, 0.42],
  bed_suite: [1.44, 1.98],
  bistro_table: [1.26, 1.26],
  cabinet: [2.36, 0.48],
  chalkboard: [0.78, 0.58],
  coffee_cart: [2.04, 0.98],
  coffee_table: [0.54, 1.12],
  console_table: [1.46, 0.52],
  dining_chair: [0.38, 0.48],
  dining_table: [2.16, 1.30],
  display_shelves: [0.34, 1.02],
  dj_booth_rig: [5.05, 1.00],
  gallery_bench: [1.10, 0.44],
  grand_piano: [1.44, 2.48],
  grandfather_clock: [0.58, 0.40],
  hotel_elevator_doors: [2.70, 0.42],
  hotel_housekeeping_cart: [1.40, 0.54],
  hotel_ice_machine: [0.94, 0.70],
  hotel_luggage_cart: [1.18, 0.64],
  hotel_reception_desk: [4.95, 1.48],
  hotel_room_service_cart: [0.94, 0.72],
  hotel_soaking_tub: [2.00, 0.92],
  hotel_toilet_bidet: [0.64, 0.66],
  hotel_tv_minibar: [2.10, 0.58],
  hotel_vanity_sink: [2.10, 0.62],
  lounge_chair: [0.88, 1.02],
  metal_shelves: [2.26, 0.66],
  neon_sculpture_arch: [2.04, 2.04],
  pastry_display_case: [1.82, 0.82],
  potted_plant_1: [0.40, 0.40],
  potted_plant_2: [0.44, 0.44],
  sofa_club: [1.50, 0.60],
  sofa_luxury: [2.62, 0.86],
  stage_lights: [3.40, 1.30],
  cocktail_bar_set: [4.20, 1.35],
  neon_palm_sign: [1.35, 0.36],
  boombox: [0.58, 0.28],
  marble_bust: [0.46, 0.46],
  bronze_shark: [0.64, 0.44],
  garage_car_lift: [3.30, 0.90],
  garage_toolbox: [1.28, 0.62],
  garage_tire_rack: [2.00, 0.62],
  arcade_cabinet: [0.76, 0.80],
  pool_table: [1.44, 2.44],
  bank_vault_door: [2.90, 0.68],
  atm_terminal: [0.78, 0.68],
  display_pedestal_glass: [0.92, 0.92],
  tactical_workbench: [2.18, 1.04],
  boat_helm_console: [1.80, 0.94],
  record_turntable_rack: [1.88, 0.64],
  diner_booth: [1.42, 2.08],
  cash_stash_briefcase: [0.68, 0.28],
  casino_roulette_table: [2.42, 1.28],
  casino_slot_machine: [0.76, 0.72],
  gym_weight_bench: [2.06, 1.44],
  gym_treadmill: [0.88, 1.92],
  hospital_exam_bed: [1.04, 2.02],
  medical_monitor_cart: [0.72, 0.58],
  police_dispatch_desk: [2.72, 1.02],
  holding_cell_bars: [2.88, 0.90],
  prop_trash_bin: [0.55, 0.55],
  prop_bollard: [0.3, 0.3],
  prop_park_bench: [1.9, 0.65],
  prop_bike_rack: [1.6, 0.5],
  cinema_projector_rig: [0.70, 0.88],
  recording_mixing_desk: [2.36, 1.04],
  surfboard_rack: [1.72, 0.68],
  helicopter_pad_beacon: [0.72, 0.72],
  observatory_telescope: [1.85, 1.85],
  watch_vault_showcase: [1.22, 0.88],
  cargo_container_stack: [1.96, 1.34],
  warehouse_forklift: [1.30, 2.40],
  smuggler_radio_rig: [1.86, 0.86],
  botanical_glass_planter: [1.92, 1.92],
  apothecary_bench: [1.90, 0.88],
  tea_ceremony_table: [1.56, 1.48],
  boxing_ring_octagon: [4.85, 4.85],
  hypercar_turntable: [5.40, 5.40],
  nautical_radar_station: [2.10, 0.96],
  lighthouse_fresnel_beacon: [1.36, 1.36],
  airport_checkin_desk: [4.55, 1.30],
  airport_tsa_scanner: [1.18, 4.35],
  // Note: `airport_body_scanner` and `airport_metal_detector` intentionally omit solid center OBBs
  // so players can walk directly through the screening portals while colliding with explicit side-post colliders!
  airport_tsa_tdc_podium: [1.02, 0.76],
  airport_tsa_bench: [2.80, 0.56],
  airport_baby_stroller: [0.58, 0.92],
  airport_luggage_pile: [1.28, 0.88],
  airport_passport_booth: [1.86, 1.36],
  airport_queue_barrier: [3.26, 0.34],
  airport_baggage_carousel: [10.30, 3.95],
  airport_gate_seating: [3.32, 0.72],
  airport_gate_podium: [2.28, 0.92],
  airport_fids_board: [4.45, 0.56],
  airport_stanchion: [2.08, 0.34],
  airport_food_kiosk: [5.30, 1.50],
  airport_coffee_bar: [4.70, 1.36],
  airport_newsstand_rack: [2.62, 0.98],
  airport_foodcourt_table: [2.05, 2.05],
  airport_vending_machine: [1.14, 0.84],
  airport_atm_kiosk: [0.76, 0.66],
  airport_charging_station: [2.25, 1.15],
  airport_trash_recycling: [1.46, 0.56],
  airport_rolling_suitcase: [0.46, 0.28],
  luggage_hardshell_ribbed: [0.44, 0.26],
  luggage_hardshell_checked: [0.52, 0.32],
  luggage_softside_carryon: [0.42, 0.28],
  luggage_softside_checked: [0.50, 0.32],
  luggage_duffel_wheeled: [0.40, 0.30],
  luggage_weekender_duffel: [0.56, 0.34],
  luggage_trunk_vintage: [0.44, 0.38],
  luggage_pilot_case: [0.50, 0.28],
  luggage_backpack_roller: [0.40, 0.28],
  luggage_garment_roller: [0.56, 0.22],
  luggage_stacked_set: [0.44, 0.28],
  luggage_compact_dome: [0.42, 0.28],
};

function buildPropColliders(props: InteriorPropPlacement[]): InteriorPropObb[] {
  const out: InteriorPropObb[] = [];
  for (const p of props) {
    if (p.hangFromCeiling) continue;
    // Only floor-standing props collide at walking height (tabletop/wall/stage-top props skip)
    if ((p.y ?? 0) >= 0.35) continue;
    const fp = PROP_FOOTPRINTS[p.kind];
    if (!fp) continue;
    const sc = p.scale ?? 1.0;
    out.push({
      cx: p.x,
      cz: p.z,
      halfW: fp[0] * sc * 0.5,
      halfD: fp[1] * sc * 0.5,
      rotY: p.rotY ?? 0,
      floor: p.floor ?? 0,
    });
  }
  return out;
}

function makeVenue(
  raw: Omit<InteriorDef, 'minX' | 'maxX' | 'minZ' | 'maxZ' | 'walls' | 'propColliders'>,
): InteriorDef {
  const minX = Math.min(...raw.rooms.map((r) => r.minX));
  const maxX = Math.max(...raw.rooms.map((r) => r.maxX));
  const minZ = Math.min(...raw.rooms.map((r) => r.minZ));
  const maxZ = Math.max(...raw.rooms.map((r) => r.maxZ));
  return {
    ...raw,
    minX,
    maxX,
    minZ,
    maxZ,
    walls: buildWallColliders(raw.rooms, raw.doorways),
    propColliders: buildPropColliders(raw.props),
  };
}

export const INTERIORS: InteriorDef[] = [
  // ─── 1. HOTEL SOLAIRE (OCEAN DRIVE — 3-FLOOR, 10-ROOM LUXURY ART DECO HOTEL) ──
  // Centered cleanly inside Ocean Drive block (x: 82..128, z: -98..-32) with generous sidewalk setbacks on all 4 sides!
  makeVenue({
    id: 'hotel-solaire',
    name: 'Hotel Solaire',
    districtLabel: 'Ocean Drive',
    accentColor: 0xff6ca8,
    entranceX: 126.5,
    entranceZ: -62.0,
    outdoorExitYaw: Math.PI * 0.5,
    storefront: {
      wallX: 124.0,
      centerZ: -62.0,
      facingSignX: 1,
      signText: 'HOTEL SOLAIRE',
      subtitle: 'OCEAN DRIVE · 3 FLOORS · SUITES · PENTHOUSE',
      style: 'art-deco-hotel',
    },
    spawnX: 0,
    spawnZ: 9.6,
    spawnYaw: 0,
    exitX: 0,
    exitZ: 11.2,
    elevators: [
      {
        floor: 0,
        floorLabel: '1F — Grand Lobby & Lounge',
        shortFloor: '1F LOBBY',
        x: 0,
        z: -2.4,
        spawnX: 0,
        spawnZ: -1.7,
        spawnYaw: Math.PI,
      },
      {
        floor: 1,
        floorLabel: '2F — Guest Suites (201–204)',
        shortFloor: '2F SUITES',
        x: 0,
        z: -0.4,
        spawnX: 0,
        spawnZ: 0.4,
        spawnYaw: Math.PI,
      },
      {
        floor: 2,
        floorLabel: '3F — The Ocean Penthouse',
        shortFloor: '3F PENTHOUSE',
        x: 0,
        z: 8.4,
        spawnX: 0,
        spawnZ: 7.4,
        spawnYaw: 0,
        requiredKeycard: 'hotel-penthouse',
        lockedToast: 'Floor 3 Penthouse requires a VIP Keycard — check in with Concierge Elena on 1F ($500)!',
      },
    ],
    rooms: [
      // ── FLOOR 0 (1F: GRAND LOBBY & OCEAN LOUNGE) ──
      {
        id: 'atrium',
        name: '1F Grand Marble Lobby',
        shortLabel: 'LOBBY',
        floor: 0,
        minX: -10,
        maxX: 10,
        minZ: -4,
        maxZ: 12,
        height: 4.65,
        floorColorA: '#f5efe4',
        floorColorB: '#d9ccb6',
        floorMapTint: '#363c52',
        wallColor: 0xf6e6dc,
        ceilingColor: 0x2a2030,
        lightColor: 0xffdfb0,
        lightIntensity: 1.5,
        ambientIntensity: 0.9,
        floorRoughness: 0.24,
        floorPbr: 'marble',
        floorTint: 0xfff8ee,
        wallPbr: 'plaster',
        wallTint: 0xfaeae0,
        wainscotColor: 0x3b2418,
        crownColor: 0xe6bd68,
        ceilingStyle: 'coffered',
        sconceColor: 0xffd28a,
      },
      {
        id: 'lounge',
        name: '1F Ocean Cocktail Lounge',
        shortLabel: 'BAR LOUNGE',
        floor: 0,
        minX: 10,
        maxX: 23,
        minZ: -4,
        maxZ: 10,
        height: 4.65,
        floorColorA: '#543525',
        floorColorB: '#44291c',
        floorMapTint: '#3e2d39',
        wallColor: 0x1e3a42,
        ceilingColor: 0x191620,
        lightColor: 0xffb870,
        lightIntensity: 1.35,
        ambientIntensity: 0.65,
        floorRoughness: 0.35,
        floorPbr: 'parquet',
        floorTint: 0xc29874,
        wallPbr: 'plaster',
        wallTint: 0x2b5059,
        wainscotColor: 0x361e12,
        crownColor: 0xd4a44a,
        ceilingStyle: 'coffered',
        sconceColor: 0xffb866,
      },

      // ── FLOOR 1 (2F: GUEST CORRIDOR + ENTERABLE SUITES 201 & 202 + EN-SUITE BATHS) ──
      {
        id: 'corridor-2f',
        name: '2F Guest Suites Corridor',
        shortLabel: '2F HALL',
        floor: 1,
        minX: -12,
        maxX: 12,
        minZ: -2,
        maxZ: 5,
        height: 3.6,
        floorColorA: '#6b2232',
        floorColorB: '#591c2a',
        floorMapTint: '#482636',
        wallColor: 0xf4e8dc,
        ceilingColor: 0xede4da,
        lightColor: 0xffe0b2,
        lightIntensity: 1.3,
        ambientIntensity: 0.85,
        floorRoughness: 0.82,
        floorPbr: 'parquet',
        floorTint: 0x997054,
        wallPbr: 'plaster',
        wallTint: 0xf6ebe0,
        wainscotColor: 0x3d2417,
        crownColor: 0xd9a84e,
        ceilingStyle: 'coffered',
        sconceColor: 0xffd28a,
      },
      {
        id: 'suite-201',
        name: 'Suite 201 — Ocean Breeze King',
        shortLabel: 'SUITE 201',
        floor: 1,
        minX: -22,
        maxX: -12,
        minZ: -4,
        maxZ: 6,
        height: 3.6,
        floorColorA: '#e4d8c6',
        floorColorB: '#d9cbb6',
        floorMapTint: '#3b3750',
        wallColor: 0xf6efe6,
        ceilingColor: 0xf0e9e0,
        lightColor: 0xffe2ba,
        lightIntensity: 1.35,
        ambientIntensity: 0.88,
        floorRoughness: 0.45,
        floorPbr: 'parquet',
        floorTint: 0xe6d2b8,
        wallPbr: 'plaster',
        wallTint: 0xf8f1e8,
        wainscotColor: 0xd8c8b4,
        crownColor: 0xd9a84e,
        ceilingStyle: 'coffered',
        sconceColor: 0xffe0ad,
      },
      {
        id: 'bath-201',
        name: 'Suite 201 — Marble Bath',
        shortLabel: 'BATH 201',
        floor: 1,
        minX: -22,
        maxX: -15,
        minZ: -10,
        maxZ: -4,
        height: 3.4,
        floorColorA: '#f2f0ec',
        floorColorB: '#e4e1db',
        floorMapTint: '#2b4752',
        wallColor: 0xf4f7f9,
        ceilingColor: 0xf5f7fa,
        lightColor: 0xfff6ea,
        lightIntensity: 1.45,
        ambientIntensity: 0.92,
        floorRoughness: 0.18,
        floorPbr: 'marble',
        floorTint: 0xffffff,
        wallPbr: 'tile_white',
        wallTint: 0xf7fafc,
        crownColor: 0xd9a84e,
        ceilingStyle: 'coffered',
      },
      {
        id: 'suite-202',
        name: 'Suite 202 — Art Deco Deluxe',
        shortLabel: 'SUITE 202',
        floor: 1,
        minX: 12,
        maxX: 22,
        minZ: -4,
        maxZ: 6,
        height: 3.6,
        floorColorA: '#dfd4c4',
        floorColorB: '#d2c4b0',
        floorMapTint: '#2d3f4d',
        wallColor: 0xedf4f2,
        ceilingColor: 0xedf2f0,
        lightColor: 0xffe2ba,
        lightIntensity: 1.35,
        ambientIntensity: 0.88,
        floorRoughness: 0.45,
        floorPbr: 'parquet',
        floorTint: 0xdfc9ae,
        wallPbr: 'plaster',
        wallTint: 0xeef5f2,
        wainscotColor: 0x2c575c,
        crownColor: 0xd9a84e,
        ceilingStyle: 'coffered',
        sconceColor: 0xffe0ad,
      },
      {
        id: 'bath-202',
        name: 'Suite 202 — Marble Bath',
        shortLabel: 'BATH 202',
        floor: 1,
        minX: 15,
        maxX: 22,
        minZ: -10,
        maxZ: -4,
        height: 3.4,
        floorColorA: '#f2f0ec',
        floorColorB: '#e4e1db',
        floorMapTint: '#2b4752',
        wallColor: 0xf4f7f9,
        ceilingColor: 0xf5f7fa,
        lightColor: 0xfff6ea,
        lightIntensity: 1.45,
        ambientIntensity: 0.92,
        floorRoughness: 0.18,
        floorPbr: 'marble',
        floorTint: 0xffffff,
        wallPbr: 'tile_white',
        wallTint: 0xf7fafc,
        crownColor: 0xd9a84e,
        ceilingStyle: 'coffered',
      },

      // ── FLOOR 2 (3F: THE OCEAN PENTHOUSE — FOYER, GRAND SALON, MASTER & SPA BATH) ──
      {
        id: 'foyer-ph',
        name: '3F Penthouse Elevator Foyer',
        shortLabel: 'PH FOYER',
        floor: 2,
        minX: -5,
        maxX: 5,
        minZ: 4,
        maxZ: 10,
        height: 4.2,
        floorColorA: '#f5efe4',
        floorColorB: '#dfd3c0',
        floorMapTint: '#3e334a',
        wallColor: 0xf6ece2,
        ceilingColor: 0x241d2a,
        lightColor: 0xffdfb4,
        lightIntensity: 1.35,
        ambientIntensity: 0.85,
        floorRoughness: 0.2,
        floorPbr: 'marble',
        floorTint: 0xfff8ef,
        wallPbr: 'plaster',
        wallTint: 0xf7eee5,
        wainscotColor: 0x3b2418,
        crownColor: 0xe6bd68,
        ceilingStyle: 'coffered',
        sconceColor: 0xffd28a,
      },
      {
        id: 'ph-salon',
        name: '3F Penthouse Salon & Wet Bar',
        shortLabel: 'PH SALON',
        floor: 2,
        minX: -12,
        maxX: 12,
        minZ: -8,
        maxZ: 4,
        height: 4.8,
        floorColorA: '#ebe2d4',
        floorColorB: '#ddd1be',
        floorMapTint: '#44354c',
        wallColor: 0xf7f0e8,
        ceilingColor: 0x261f2e,
        lightColor: 0xffd8a8,
        lightIntensity: 1.5,
        ambientIntensity: 0.9,
        floorRoughness: 0.28,
        floorPbr: 'marble',
        floorTint: 0xfff8ee,
        wallPbr: 'plaster',
        wallTint: 0xf8f1e8,
        wainscotColor: 0x382319,
        crownColor: 0xe6bd68,
        ceilingStyle: 'coffered',
        sconceColor: 0xffd596,
      },
      {
        id: 'ph-master',
        name: '3F Penthouse Master Bedroom',
        shortLabel: 'PH MASTER',
        floor: 2,
        minX: -22,
        maxX: -12,
        minZ: -8,
        maxZ: 4,
        height: 4.2,
        floorColorA: '#e4d6c2',
        floorColorB: '#d7c6ae',
        floorMapTint: '#3b3248',
        wallColor: 0xf5ece2,
        ceilingColor: 0xede5dc,
        lightColor: 0xffd9ad,
        lightIntensity: 1.4,
        ambientIntensity: 0.88,
        floorRoughness: 0.42,
        floorPbr: 'parquet',
        floorTint: 0xe8d4ba,
        wallPbr: 'plaster',
        wallTint: 0xf7efe6,
        wainscotColor: 0xd6c4ae,
        crownColor: 0xe6bd68,
        ceilingStyle: 'coffered',
        sconceColor: 0xffe0ad,
      },
      {
        id: 'ph-spa',
        name: '3F Penthouse Marble Spa',
        shortLabel: 'PH SPA',
        floor: 2,
        minX: -22,
        maxX: -12,
        minZ: 4,
        maxZ: 10,
        height: 3.6,
        floorColorA: '#f5f2ec',
        floorColorB: '#e6e1d8',
        floorMapTint: '#2b4a52',
        wallColor: 0xf5f8fa,
        ceilingColor: 0xf5f7fa,
        lightColor: 0xfff5e6,
        lightIntensity: 1.5,
        ambientIntensity: 0.92,
        floorRoughness: 0.16,
        floorPbr: 'marble',
        floorTint: 0xfffdf8,
        wallPbr: 'tile_white',
        wallTint: 0xf8fafc,
        crownColor: 0xe6bd68,
        ceilingStyle: 'coffered',
      },
    ],
    doorways: [
      // Floor 0: Grand Lobby <-> Ocean Cocktail Lounge (open brass hotel archway)
      { floor: 0, axis: 'x', coord: 10, min: 1.5, max: 6.5, height: 3.8, frameColor: 0xd9a84e },
      // Floor 1: 2F Corridor <-> Suite 201 & Suite 202 (fitted with real hinged keycard doors!), plus En-Suite Bath doors
      { floor: 1, axis: 'x', coord: -12, min: 0.75, max: 2.25, height: 2.6, frameColor: 0xd9a84e },
      { floor: 1, axis: 'x', coord: 12, min: 0.75, max: 2.25, height: 2.6, frameColor: 0xd9a84e },
      { floor: 1, axis: 'z', coord: -4, min: -19.8, max: -18.4, height: 2.5, frameColor: 0xd9a84e },
      { floor: 1, axis: 'z', coord: -4, min: 18.4, max: 19.8, height: 2.5, frameColor: 0xd9a84e },
      // Floor 2: Penthouse Foyer <-> Grand Salon (double doors), Master Bedroom & Marble Spa (hinged doors)
      { floor: 2, axis: 'z', coord: 4, min: -1.5, max: 1.5, height: 3.0, frameColor: 0xe6bd68 },
      { floor: 2, axis: 'x', coord: -12, min: -3.2, max: -1.6, height: 2.7, frameColor: 0xe6bd68 },
      { floor: 2, axis: 'z', coord: 4, min: -17.8, max: -16.2, height: 2.6, frameColor: 0xe6bd68 },
    ],
    windows: [
      // Floor 0 (1F Grand Marble Lobby & Ocean Cocktail Lounge): 1-to-1 matching exterior/interior windows!
      { floor: 0, axis: 'z', coord: 12, min: -8.3, max: -4.1, sillY: 0.85, topY: 3.85, frameColor: 0xd9a84e, cols: 3 },
      { floor: 0, axis: 'z', coord: 12, min: 4.1, max: 8.3, sillY: 0.85, topY: 3.85, frameColor: 0xd9a84e, cols: 3 },
      { floor: 0, axis: 'x', coord: -10, min: 5.2, max: 9.6, sillY: 0.95, topY: 3.85, frameColor: 0xd9a84e, cols: 3 },
      { floor: 0, axis: 'z', coord: -4, min: 4.2, max: 8.2, sillY: 0.95, topY: 3.85, frameColor: 0xd9a84e, cols: 3 },
      { floor: 0, axis: 'z', coord: 10, min: 13.8, max: 19.2, sillY: 0.95, topY: 3.55, frameColor: 0xd9a84e, cols: 3 },
      { floor: 0, axis: 'x', coord: 23, min: 7.3, max: 9.4, sillY: 0.95, topY: 3.55, frameColor: 0xd9a84e, cols: 2 },
      { floor: 0, axis: 'z', coord: -4, min: 11.8, max: 14.8, sillY: 0.95, topY: 3.55, frameColor: 0xd9a84e, cols: 2 },
      // Floor 1 (2F Guest Corridor + Suite 201 + Bath 201 + Suite 202 + Bath 202): 1-to-1 matching front, side & rear windows!
      { floor: 1, axis: 'z', coord: 5, min: -6.6, max: -4.6, sillY: 0.95, topY: 2.85, frameColor: 0xd9a84e, cols: 2 },
      { floor: 1, axis: 'z', coord: 5, min: 4.6, max: 6.6, sillY: 0.95, topY: 2.85, frameColor: 0xd9a84e, cols: 2 },
      { floor: 1, axis: 'z', coord: 6, min: -20.8, max: -17.2, sillY: 0.8, topY: 2.95, frameColor: 0xd9a84e, cols: 3 },
      { floor: 1, axis: 'x', coord: -22, min: 2.2, max: 4.8, sillY: 0.85, topY: 2.95, frameColor: 0xd9a84e, cols: 2 },
      { floor: 1, axis: 'z', coord: -4, min: -14.6, max: -12.5, sillY: 0.85, topY: 2.95, frameColor: 0xd9a84e, cols: 2 },
      {
        floor: 1,
        axis: 'z',
        coord: -10,
        min: -21.0,
        max: -18.4,
        sillY: 1.2,
        topY: 2.75,
        frameColor: 0xd9a84e,
        cols: 2,
        exteriorTintColor: 0x263844,
        exteriorOpacity: 0.5,
      },
      { floor: 1, axis: 'z', coord: 6, min: 17.2, max: 20.8, sillY: 0.8, topY: 2.95, frameColor: 0xd9a84e, cols: 3 },
      { floor: 1, axis: 'x', coord: 22, min: 2.2, max: 4.8, sillY: 0.85, topY: 2.95, frameColor: 0xd9a84e, cols: 2 },
      { floor: 1, axis: 'z', coord: -4, min: 12.5, max: 14.6, sillY: 0.85, topY: 2.95, frameColor: 0xd9a84e, cols: 2 },
      {
        floor: 1,
        axis: 'z',
        coord: -10,
        min: 18.4,
        max: 21.0,
        sillY: 1.2,
        topY: 2.75,
        frameColor: 0xd9a84e,
        cols: 2,
        exteriorTintColor: 0x263844,
        exteriorOpacity: 0.5,
      },
      // Floor 2 (3F The Ocean Penthouse): 1-to-1 matching front, side & rear panoramic glass walls!
      { floor: 2, axis: 'z', coord: 10, min: -4.2, max: -1.8, sillY: 0.65, topY: 3.4, frameColor: 0xe6bd68, cols: 2 },
      { floor: 2, axis: 'z', coord: 10, min: 1.8, max: 4.2, sillY: 0.65, topY: 3.4, frameColor: 0xe6bd68, cols: 2 },
      { floor: 2, axis: 'x', coord: 5, min: 5.4, max: 8.6, sillY: 0.65, topY: 3.4, frameColor: 0xe6bd68, cols: 2 },
      { floor: 2, axis: 'z', coord: -8, min: -10.5, max: 10.5, sillY: 0.35, topY: 4.15, frameColor: 0x1a1e2a, cols: 6 },
      { floor: 2, axis: 'z', coord: 4, min: -10.6, max: -5.6, sillY: 0.45, topY: 4.0, frameColor: 0xe6bd68, cols: 3 },
      { floor: 2, axis: 'z', coord: 4, min: 5.6, max: 10.6, sillY: 0.45, topY: 4.0, frameColor: 0xe6bd68, cols: 3 },
      { floor: 2, axis: 'z', coord: -8, min: -20.8, max: -13.6, sillY: 0.35, topY: 3.65, frameColor: 0x1a1e2a, cols: 4 },
      { floor: 2, axis: 'x', coord: -22, min: -6.6, max: -3.6, sillY: 0.55, topY: 3.55, frameColor: 0xe6bd68, cols: 2 },
      {
        floor: 2,
        axis: 'z',
        coord: 10,
        min: -21.0,
        max: -17.2,
        sillY: 0.85,
        topY: 3.1,
        frameColor: 0xe6bd68,
        cols: 3,
        exteriorTintColor: 0x263844,
        exteriorOpacity: 0.46,
      },
    ],
    doors: [
      {
        id: 'door-201',
        label: 'Suite 201 (Ocean Breeze King)',
        floor: 1,
        axis: 'x',
        coord: -12,
        min: 0.75,
        max: 2.25,
        height: 2.6,
        swingDir: 1,
        requiredKeycard: 'hotel-suite-201',
        readerSide: 1,
        lockedToast: 'Suite 201 is locked — check in with Concierge Elena at the 1F Front Desk ($150) for your keycard!',
      },
      {
        id: 'door-bath-201',
        label: 'Suite 201 Bathroom',
        floor: 1,
        axis: 'z',
        coord: -4,
        min: -19.8,
        max: -18.4,
        height: 2.5,
        swingDir: -1,
      },
      {
        id: 'door-202',
        label: 'Suite 202 (Occupied)',
        floor: 1,
        axis: 'x',
        coord: 12,
        min: 0.75,
        max: 2.25,
        height: 2.6,
        swingDir: -1,
        occupied: true,
        readerSide: -1,
        knockLines: [
          'Camila (from inside Suite 202): "Housekeeping? Could you come back in an hour, please?"',
          'Camila (from inside Suite 202): "Occupied! Please respect the Privacy sign."',
        ],
      },
      {
        id: 'door-bath-202',
        label: 'Suite 202 Bathroom',
        floor: 1,
        axis: 'z',
        coord: -4,
        min: 18.4,
        max: 19.8,
        height: 2.5,
        swingDir: -1,
      },
      {
        id: 'door-ph-entry',
        label: 'Ocean Penthouse Double Doors',
        floor: 2,
        axis: 'z',
        coord: 4,
        min: -1.5,
        max: 1.5,
        height: 3.0,
        swingDir: 1,
        doubleDoor: true,
        requiredKeycard: 'hotel-penthouse',
        readerSide: 1,
        lockedToast: 'Penthouse doors require a VIP Keycard — rent the 3F Penthouse with Elena on 1F ($500)!',
      },
      {
        id: 'door-ph-master',
        label: 'Penthouse Master Bedroom',
        floor: 2,
        axis: 'x',
        coord: -12,
        min: -3.2,
        max: -1.6,
        height: 2.7,
        swingDir: 1,
      },
      {
        id: 'door-ph-spa',
        label: 'Penthouse Marble Spa',
        floor: 2,
        axis: 'z',
        coord: 4,
        min: -17.8,
        max: -16.2,
        height: 2.6,
        swingDir: 1,
      },
    ],
    colliders: [
      // Floor 0: 1F Grand Lobby 4 Art Deco Marble Columns (radius 0.36m)
      { floor: 0, minX: -9.56, maxX: -8.84, minZ: -3.56, maxZ: -2.84, minY: 0, maxY: 5.8 },
      { floor: 0, minX: 8.84, maxX: 9.56, minZ: -3.56, maxZ: -2.84, minY: 0, maxY: 5.8 },
      { floor: 0, minX: -9.56, maxX: -8.84, minZ: 10.84, maxZ: 11.56, minY: 0, maxY: 5.8 },
      { floor: 0, minX: 8.84, maxX: 9.56, minZ: 10.84, maxZ: 11.56, minY: 0, maxY: 5.8 },
      // Floor 0: Ocean Cocktail Lounge mahogany bar counter (exact mesh bounds: 1.8x9.2 centered at 19.8, 2.8)
      { floor: 0, minX: 18.9, maxX: 20.7, minZ: -1.8, maxZ: 7.4, minY: 0, maxY: 1.2 },
      // Floor 1: Suite 201 & 202 glass shower curbs/enclosures (walk-in glass partition panels)
      { floor: 1, minX: -17.15, maxX: -17.0, minZ: -9.9, maxZ: -8.3, minY: 0, maxY: 2.4 },
      { floor: 1, minX: 17.0, maxX: 17.15, minZ: -9.9, maxZ: -8.3, minY: 0, maxY: 2.4 },
      // Floor 2: Penthouse Salon private wet bar counter (exact mesh bounds: 1.5x6.8 centered at 9.15, -2.0)
      { floor: 2, minX: 8.4, maxX: 9.9, minZ: -5.4, maxZ: 1.4, minY: 0, maxY: 1.2 },
      // Floor 2: Penthouse Spa glass rain shower partition
      { floor: 2, minX: -16.25, maxX: -16.1, minZ: 8.1, maxZ: 9.9, minY: 0, maxY: 2.4 },
    ],
    props: [
      // ── FLOOR 0: 1F GRAND MARBLE LOBBY ──
      { floor: 0, kind: 'hotel_elevator_doors', x: 0, z: -3.76, rotY: 0, scale: 1.0 },
      { floor: 0, kind: 'hotel_reception_desk', x: -6.2, z: -0.6, rotY: 0, scale: 1.04 },
      { floor: 0, kind: 'art_deco_fountain', x: 0, z: 4.2, scale: 1.0 },
      { floor: 0, kind: 'grand_piano', x: 6.4, z: -0.4, rotY: -Math.PI * 0.28, scale: 1.05 },
      { floor: 0, kind: 'chandelier', x: -4.2, y: 4.65, z: 4.6, scale: 1.65, hangFromCeiling: true },
      { floor: 0, kind: 'chandelier', x: 4.2, y: 4.65, z: 4.6, scale: 1.65, hangFromCeiling: true },
      { floor: 0, kind: 'sofa_luxury', x: -6.2, z: 8.2, rotY: Math.PI, scale: 1.05 },
      { floor: 0, kind: 'coffee_table', x: -6.2, z: 6.7, rotY: Math.PI * 0.5, scale: 1.1 },
      { floor: 0, kind: 'lounge_chair', x: -4.1, z: 6.8, rotY: -Math.PI * 0.5, scale: 0.95 },
      { floor: 0, kind: 'sofa_luxury', x: 6.2, z: 8.2, rotY: Math.PI, scale: 1.05 },
      { floor: 0, kind: 'coffee_table', x: 6.2, z: 6.7, rotY: Math.PI * 0.5, scale: 1.1 },
      { floor: 0, kind: 'armchair', x: 4.1, z: 6.8, rotY: Math.PI * 0.5, scale: 1.0 },
      { floor: 0, kind: 'grandfather_clock', x: -9.3, z: 3.2, rotY: Math.PI * 0.5, scale: 1.1 },
      { floor: 0, kind: 'hotel_luggage_cart', x: -4.8, z: 10.2, rotY: 0.28, scale: 1.0 },
      { floor: 0, kind: 'hotel_luggage_cart', x: 4.8, z: 10.2, rotY: -0.32, scale: 1.0 },
      { floor: 0, kind: 'potted_plant_1', x: -3.4, z: 10.9, scale: 1.3 },
      { floor: 0, kind: 'potted_plant_1', x: 3.4, z: 10.9, scale: 1.3 },
      { floor: 0, kind: 'potted_plant_2', x: -2.2, z: -3.2, scale: 1.15 },
      { floor: 0, kind: 'potted_plant_2', x: 2.2, z: -3.2, scale: 1.15 },

      // ── FLOOR 0: 1F OCEAN COCKTAIL LOUNGE ──
      { floor: 0, kind: 'bar_stool', x: 18.1, z: -0.6, scale: 1.1 },
      { floor: 0, kind: 'bar_stool', x: 18.1, z: 1.4, scale: 1.1 },
      { floor: 0, kind: 'bar_stool', x: 18.1, z: 3.4, scale: 1.1 },
      { floor: 0, kind: 'bar_stool', x: 18.1, z: 5.4, scale: 1.1 },
      { floor: 0, kind: 'cocktail_bar_set', x: 19.7, y: 1.19, z: 0.6, scale: 1.15 },
      { floor: 0, kind: 'cocktail_bar_set', x: 19.7, y: 1.19, z: 4.4, rotY: 1.4, scale: 1.15 },
      { floor: 0, kind: 'neon_palm_sign', x: 16.5, y: 2.1, z: -3.86, rotY: 0, scale: 1.15 },
      { floor: 0, kind: 'cabinet', x: 22.3, z: 0.8, rotY: -Math.PI * 0.5, scale: 1.15 },
      { floor: 0, kind: 'cabinet', x: 22.3, z: 4.6, rotY: -Math.PI * 0.5, scale: 1.15 },
      { floor: 0, kind: 'wine_bottles', x: 22.3, y: 0.78, z: 0.2, rotY: Math.PI * 0.5, scale: 1.35 },
      { floor: 0, kind: 'wine_bottles', x: 22.3, y: 0.78, z: 1.5, rotY: Math.PI * 0.5, scale: 1.35 },
      { floor: 0, kind: 'wine_bottles', x: 22.3, y: 0.78, z: 4.0, rotY: Math.PI * 0.5, scale: 1.35 },
      { floor: 0, kind: 'wine_bottles', x: 22.3, y: 0.78, z: 5.3, rotY: Math.PI * 0.5, scale: 1.35 },
      { floor: 0, kind: 'wine_bottles', x: 19.7, y: 1.14, z: 2.2, rotY: Math.PI * 0.5, scale: 1.2 },
      { floor: 0, kind: 'sofa_luxury', x: 13.8, z: -2.6, rotY: 0, scale: 1.05 },
      { floor: 0, kind: 'coffee_table', x: 13.8, z: -1.1, rotY: Math.PI * 0.5, scale: 1.1 },
      { floor: 0, kind: 'sofa_luxury', x: 13.8, z: 8.6, rotY: Math.PI, scale: 1.05 },
      { floor: 0, kind: 'coffee_table', x: 13.8, z: 7.2, rotY: Math.PI * 0.5, scale: 1.1 },
      { floor: 0, kind: 'potted_plant_1', x: 11.2, z: -2.8, scale: 1.15 },
      { floor: 0, kind: 'potted_plant_2', x: 11.2, z: 8.8, scale: 1.15 },
      { floor: 0, kind: 'pendant_lamp', x: 14.2, y: 4.6, z: 3.0, scale: 1.25, hangFromCeiling: true },
      { floor: 0, kind: 'pendant_lamp', x: 19.0, y: 4.6, z: 1.0, scale: 1.1, hangFromCeiling: true },
      { floor: 0, kind: 'pendant_lamp', x: 19.0, y: 4.6, z: 5.0, scale: 1.1, hangFromCeiling: true },

      // ── FLOOR 1: 2F GUEST CORRIDOR (HOUSEKEEPING CARTS, ROOM SERVICE, ICE MACHINE & LINENS) ──
      { floor: 1, kind: 'hotel_elevator_doors', x: 0, z: -1.76, rotY: 0, scale: 1.0 },
      { floor: 1, kind: 'hotel_ice_machine', x: -9.6, z: -1.62, rotY: 0, scale: 1.0 },
      { floor: 1, kind: 'hotel_housekeeping_cart', x: -5.8, z: -1.35, rotY: 0, scale: 1.0 },
      { floor: 1, kind: 'hotel_housekeeping_cart', x: 8.6, z: -1.35, rotY: 0, scale: 1.0 },
      { floor: 1, kind: 'hotel_room_service_cart', x: 5.2, z: 3.9, rotY: Math.PI, scale: 1.0 },
      { floor: 1, kind: 'console_table', x: 0, z: 4.42, rotY: Math.PI, scale: 1.1 },
      { floor: 1, kind: 'ornate_mirror', x: 0, y: 1.55, z: 4.86, rotY: Math.PI, scale: 1.5 },
      { floor: 1, kind: 'potted_plant_1', x: -2.2, z: -1.2, scale: 1.1 },
      { floor: 1, kind: 'potted_plant_1', x: 2.2, z: -1.2, scale: 1.1 },
      { floor: 1, kind: 'potted_plant_2', x: -11.2, z: -1.2, scale: 1.0 },
      { floor: 1, kind: 'potted_plant_2', x: 11.2, z: -1.2, scale: 1.0 },
      { floor: 1, kind: 'pendant_lamp', x: -6.2, y: 3.6, z: 1.5, scale: 1.0, hangFromCeiling: true },
      { floor: 1, kind: 'pendant_lamp', x: 0, y: 3.6, z: 1.5, scale: 1.05, hangFromCeiling: true },
      { floor: 1, kind: 'pendant_lamp', x: 6.2, y: 3.6, z: 1.5, scale: 1.0, hangFromCeiling: true },

      // ── FLOOR 1: SUITE 201 — OCEAN BREEZE KING & MARBLE BATH ──
      { floor: 1, kind: 'bed_suite', x: -20.5, z: 0.8, rotY: Math.PI * 0.5, scale: 1.25 },
      { floor: 1, kind: 'hotel_tv_minibar', x: -12.5, z: 4.1, rotY: -Math.PI * 0.5, scale: 1.0 },
      { floor: 1, kind: 'console_table', x: -15.4, z: 5.2, rotY: Math.PI, scale: 1.1 },
      { floor: 1, kind: 'dining_chair', x: -15.4, z: 4.1, rotY: 0, scale: 1.0 },
      { floor: 1, kind: 'ornate_mirror', x: -15.4, y: 1.55, z: 5.84, rotY: Math.PI, scale: 1.3 },
      { floor: 1, kind: 'lounge_chair', x: -19.8, z: 4.6, rotY: Math.PI * 0.25, scale: 0.95 },
      { floor: 1, kind: 'coffee_table', x: -18.4, z: 4.3, rotY: 0, scale: 0.9 },
      { floor: 1, kind: 'cabinet', x: -13.1, z: -2.2, rotY: -Math.PI * 0.5, scale: 0.95 },
      { floor: 1, kind: 'potted_plant_1', x: -21.0, z: -2.9, scale: 1.05 },
      { floor: 1, kind: 'chandelier', x: -17.0, y: 3.6, z: 1.0, scale: 0.9, hangFromCeiling: true },
      // Bath 201 (Soaking Tub + Double Vanity + Glass Rain Shower + Modern Toilet!)
      { floor: 1, kind: 'hotel_soaking_tub', x: -19.8, z: -8.6, rotY: 0, scale: 1.0 },
      { floor: 1, kind: 'hotel_vanity_sink', x: -15.45, z: -6.8, rotY: -Math.PI * 0.5, scale: 1.0 },
      { floor: 1, kind: 'hotel_toilet_bidet', x: -21.3, z: -5.3, rotY: Math.PI * 0.5, scale: 1.0 },

      // ── FLOOR 1: SUITE 202 — ART DECO DELUXE & MARBLE BATH ──
      { floor: 1, kind: 'bed_suite', x: 20.5, z: 0.8, rotY: -Math.PI * 0.5, scale: 1.25 },
      { floor: 1, kind: 'hotel_tv_minibar', x: 12.5, z: 4.1, rotY: Math.PI * 0.5, scale: 1.0 },
      { floor: 1, kind: 'bistro_table', x: 18.8, z: 4.4, scale: 0.82 },
      { floor: 1, kind: 'armchair', x: 17.0, z: 4.4, rotY: Math.PI * 0.5, scale: 0.95 },
      { floor: 1, kind: 'console_table', x: 14.8, z: 5.2, rotY: Math.PI, scale: 1.05 },
      { floor: 1, kind: 'ornate_mirror', x: 14.8, y: 1.55, z: 5.84, rotY: Math.PI, scale: 1.3 },
      { floor: 1, kind: 'cabinet', x: 13.1, z: -2.2, rotY: Math.PI * 0.5, scale: 0.95 },
      { floor: 1, kind: 'potted_plant_1', x: 21.0, z: -2.9, scale: 1.05 },
      { floor: 1, kind: 'chandelier', x: 17.0, y: 3.6, z: 1.0, scale: 0.9, hangFromCeiling: true },
      // Bath 202
      { floor: 1, kind: 'hotel_soaking_tub', x: 19.8, z: -8.6, rotY: Math.PI, scale: 1.0 },
      { floor: 1, kind: 'hotel_vanity_sink', x: 15.45, z: -6.8, rotY: Math.PI * 0.5, scale: 1.0 },
      { floor: 1, kind: 'hotel_toilet_bidet', x: 21.3, z: -5.3, rotY: -Math.PI * 0.5, scale: 1.0 },

      // ── FLOOR 2: 3F PENTHOUSE FOYER, GRAND SALON, MASTER & SPA ──
      { floor: 2, kind: 'hotel_elevator_doors', x: 0, z: 9.76, rotY: Math.PI, scale: 1.0 },
      { floor: 2, kind: 'console_table', x: -4.2, z: 7.2, rotY: Math.PI * 0.5, scale: 1.1 },
      { floor: 2, kind: 'ornate_mirror', x: -4.85, y: 1.6, z: 7.2, rotY: Math.PI * 0.5, scale: 1.5 },
      { floor: 2, kind: 'potted_plant_1', x: -3.6, z: 5.0, scale: 1.2 },
      { floor: 2, kind: 'potted_plant_1', x: 3.6, z: 5.0, scale: 1.2 },
      { floor: 2, kind: 'chandelier', x: 0, y: 4.2, z: 7.0, scale: 1.1, hangFromCeiling: true },
      // Penthouse Grand Salon & Private Wet Bar
      { floor: 2, kind: 'sofa_luxury', x: -3.6, z: -1.8, rotY: Math.PI * 0.5, scale: 1.15 },
      { floor: 2, kind: 'sofa_luxury', x: 3.6, z: -1.8, rotY: -Math.PI * 0.5, scale: 1.15 },
      { floor: 2, kind: 'coffee_table', x: 0, z: -1.8, rotY: 0, scale: 1.25 },
      { floor: 2, kind: 'armchair', x: 0, z: -4.8, rotY: 0, scale: 1.05 },
      { floor: 2, kind: 'hotel_room_service_cart', x: -6.4, z: -5.6, rotY: 0.45, scale: 1.05 },
      { floor: 2, kind: 'bar_stool', x: 7.6, z: -4.2, scale: 1.1 },
      { floor: 2, kind: 'bar_stool', x: 7.6, z: -2.0, scale: 1.1 },
      { floor: 2, kind: 'bar_stool', x: 7.6, z: 0.2, scale: 1.1 },
      { floor: 2, kind: 'cocktail_bar_set', x: 9.1, y: 1.19, z: -3.4, scale: 1.15 },
      { floor: 2, kind: 'wine_bottles', x: 9.1, y: 1.14, z: -1.2, rotY: Math.PI * 0.5, scale: 1.3 },
      { floor: 2, kind: 'cabinet', x: 11.4, z: -2.0, rotY: -Math.PI * 0.5, scale: 1.15 },
      { floor: 2, kind: 'wine_bottles', x: 11.4, y: 0.78, z: -2.6, rotY: Math.PI * 0.5, scale: 1.35 },
      { floor: 2, kind: 'wine_bottles', x: 11.4, y: 0.78, z: -1.4, rotY: Math.PI * 0.5, scale: 1.35 },
      { floor: 2, kind: 'potted_plant_2', x: -10.6, z: -6.6, scale: 1.3 },
      { floor: 2, kind: 'potted_plant_2', x: -10.6, z: 2.6, scale: 1.2 },
      { floor: 2, kind: 'chandelier', x: -4.2, y: 4.8, z: -2.0, scale: 1.45, hangFromCeiling: true },
      { floor: 2, kind: 'chandelier', x: 4.2, y: 4.8, z: -2.0, scale: 1.45, hangFromCeiling: true },
      // Penthouse Master Bedroom
      { floor: 2, kind: 'bed_suite', x: -20.3, z: -1.8, rotY: Math.PI * 0.5, scale: 1.38 },
      { floor: 2, kind: 'hotel_tv_minibar', x: -12.5, z: -5.2, rotY: -Math.PI * 0.5, scale: 1.02 },
      { floor: 2, kind: 'lounge_chair', x: -16.8, z: -5.8, rotY: Math.PI * 0.2, scale: 1.05 },
      { floor: 2, kind: 'coffee_table', x: -15.3, z: -5.4, rotY: 0, scale: 0.95 },
      { floor: 2, kind: 'console_table', x: -13.1, z: 2.0, rotY: -Math.PI * 0.5, scale: 1.15 },
      { floor: 2, kind: 'ornate_mirror', x: -12.16, y: 1.6, z: 2.0, rotY: -Math.PI * 0.5, scale: 1.5 },
      { floor: 2, kind: 'cabinet', x: -21.2, z: 2.0, rotY: Math.PI * 0.5, scale: 1.05 },
      { floor: 2, kind: 'potted_plant_1', x: -20.8, z: -6.6, scale: 1.25 },
      { floor: 2, kind: 'chandelier', x: -17.0, y: 4.2, z: -1.8, scale: 1.2, hangFromCeiling: true },
      // Penthouse Marble Spa Bath
      { floor: 2, kind: 'hotel_soaking_tub', x: -19.2, z: 8.2, rotY: 0, scale: 1.12 },
      { floor: 2, kind: 'hotel_vanity_sink', x: -12.48, z: 7.0, rotY: -Math.PI * 0.5, scale: 1.08 },
      { floor: 2, kind: 'hotel_toilet_bidet', x: -21.2, z: 5.2, rotY: Math.PI * 0.5, scale: 1.05 },
      { floor: 2, kind: 'potted_plant_2', x: -13.2, z: 5.0, scale: 1.0 },
    ],
    npcs: [
      {
        id: 'solaire-concierge',
        name: 'Elena',
        role: 'Chief Concierge',
        floor: 0,
        uniform: 'concierge',
        x: -6.6,
        z: -2.2,
        yaw: Math.PI,
        variantIndex: 13,
        lines: [
          'Elena: "Welcome to Hotel Solaire! Your keycards are active — enjoy Suite 201 and the 3rd-Floor Ocean Penthouse."',
          'Elena: "Speak with Claire right beside me anytime you are ready for Express Check-Out."',
        ],
      },
      {
        id: 'solaire-clerk',
        name: 'Claire',
        role: 'Front Desk · Check-Out',
        floor: 0,
        uniform: 'concierge',
        x: -4.7,
        z: -2.2,
        yaw: Math.PI,
        variantIndex: 31,
        lines: [
          'Claire: "Welcome! Check in with Chief Concierge Elena beside me to book Suite 201 ($150) or the Penthouse ($500)."',
        ],
      },
      {
        id: 'solaire-bellhop',
        name: 'Marco',
        role: 'Bell Captain',
        floor: 0,
        uniform: 'bellhop',
        x: 3.3,
        z: 8.6,
        yaw: -Math.PI * 0.35,
        variantIndex: 22,
        lines: [
          'Marco: "Welcome to Hotel Solaire! Check in at the reception desk on your left to receive your brass keycard."',
          'Marco: "Our bellhops will bring your bags right up to Suite 201 as soon as you check in!"',
        ],
      },
      {
        id: 'solaire-bellhop-2',
        name: 'Leo',
        role: 'Bellhop',
        floor: 0,
        uniform: 'bellhop',
        x: -3.4,
        z: 8.8,
        yaw: 0,
        variantIndex: 15,
        patrol: [
          { x: -3.4, z: 8.8 },
          { x: -3.2, z: 2.2 },
          { x: -2.6, z: -1.4 },
          { x: -3.2, z: 2.2 },
        ],
        lines: [
          'Leo: "Delivering luggage up to the 2nd floor! Need help with your bags?"',
          'Leo: "Suite 201 is freshly turned down and ready whenever you check in with Elena."',
        ],
      },
      {
        id: 'solaire-security',
        name: 'Marcus',
        role: 'Hotel Security',
        floor: 0,
        uniform: 'security',
        x: 2.5,
        z: -2.0,
        yaw: Math.PI,
        variantIndex: 28,
        lines: [
          'Marcus: "Good evening. Floor 3 Penthouse is private VIP access only — keycard required in the elevator."',
          'Marcus: "All guest suites on Floor 2 are electronic keycard-locked for resident privacy."',
        ],
      },
      {
        id: 'solaire-bartender',
        name: 'Mateo',
        role: 'Master Mixologist',
        floor: 0,
        uniform: 'bartender',
        x: 21.4,
        z: 2.6,
        yaw: -Math.PI * 0.5,
        variantIndex: 18,
        actionCost: 20,
        actionToast: 'Mateo poured you a chilled Sol Coast Mojito at the Ocean Lounge (-$20)!',
        lines: ['Mateo: "House special mojito? Mint fresh from Palm Plaza."'],
      },
      {
        id: 'solaire-guest-2',
        name: 'Devon',
        role: 'Lounge Guest',
        floor: 0,
        x: 13.8,
        z: 0.4,
        yaw: Math.PI * 0.4,
        variantIndex: 32,
        lines: ['Devon: "Best cocktail lounge on Ocean Drive. Mateo never misses."'],
      },
      {
        id: 'solaire-housekeeper',
        name: 'Rosa',
        role: 'Senior Housekeeper',
        floor: 1,
        uniform: 'maid',
        x: -4.2,
        z: -0.4,
        yaw: Math.PI * 0.85,
        variantIndex: 39,
        lines: [
          'Rosa: "Just finished turning down Suite 201 with fresh linens and bath towels! Tap your keycard on the door lock."',
          'Rosa: "Suites 202 through 206 are occupied — please respect the Do Not Disturb signs."',
        ],
      },
      {
        id: 'solaire-maid-2',
        name: 'Lucia',
        role: 'Housekeeping Maid',
        floor: 1,
        uniform: 'maid',
        x: -8.6,
        z: 2.4,
        yaw: Math.PI * 0.5,
        variantIndex: 44,
        patrol: [
          { x: -8.6, z: 2.4 },
          { x: -2.0, z: 2.4 },
          { x: 6.4, z: 2.4 },
          { x: 9.4, z: 0.6 },
          { x: -2.0, z: 2.4 },
        ],
        lines: [
          'Lucia: "Restocking fresh towels and toiletries along Floor 2 — let us know if Suite 201 needs anything!"',
          'Lucia: "Extra bathrobes and minibar refills are on our housekeeping trolley anytime."',
        ],
      },
      {
        id: 'solaire-room-service',
        name: 'Javier',
        role: 'Room Service',
        floor: 1,
        uniform: 'waiter',
        x: 3.4,
        z: 0.8,
        yaw: Math.PI * 0.5,
        variantIndex: 20,
        actionCost: 30,
        actionToast: 'Javier served you a fresh Hotel Solaire Cuban Sandwich & Espresso from the silver cloche (-$30)!',
        patrol: [
          { x: 3.4, z: 0.8 },
          { x: 8.4, z: 0.8 },
          { x: 8.4, z: 3.2 },
          { x: 3.4, z: 3.2 },
        ],
        lines: ['Javier: "Room service! Hot silver-cloche lunch & champagne straight to your suite for $30."'],
      },
      {
        id: 'solaire-guest-1',
        name: 'Camila',
        role: 'Suite 202 Guest',
        floor: 1,
        x: 15.8,
        z: 2.2,
        yaw: -Math.PI * 0.35,
        variantIndex: 25,
        lines: ['Camila: "Love this Art Deco Deluxe suite! The freestanding soaking tub in the marble bath is heaven."'],
      },
      {
        id: 'solaire-ph-butler',
        name: 'Henri',
        role: 'Penthouse Butler',
        floor: 2,
        uniform: 'waiter',
        x: 10.6,
        z: -2.0,
        yaw: -Math.PI * 0.5,
        variantIndex: 47,
        actionCost: 45,
        actionToast: 'Butler Henri uncorked a chilled bottle of Vintage Rosé Champagne at the Penthouse Wet Bar (-$45)!',
        lines: ['Henri: "Good evening. Vintage champagne at your private Penthouse wet bar?"'],
      },
      {
        id: 'solaire-suite-vip',
        name: 'Valery',
        role: 'Penthouse Guest',
        floor: 2,
        x: 4.2,
        z: -4.8,
        yaw: -Math.PI * 0.35,
        variantIndex: 41,
        lines: [
          'Valery: "Look at that sunset over the Atlantic from the 3rd-floor Penthouse — worth every penny."',
          'Valery: "Butler Henri keeps the champagne chilled and the marble spa is right through the master suite."',
        ],
      },
    ],
  }),

  // ─── 2. CLUB NEON (NEON STRIP — 3-ROOM UNDERGROUND NIGHTCLUB) ────────────────
  // Bolted flush onto real Neon Club building b-89 (box x:-1.8..18.6, z:-60.8..-35.9)
  makeVenue({
    id: 'club-neon',
    name: 'Club Neon',
    districtLabel: 'Neon Strip',
    accentColor: 0x2cf3ff,
    entranceX: -4.3,
    entranceZ: -48.4,
    outdoorExitYaw: -Math.PI * 0.5,
    storefront: {
      wallX: -1.8,
      centerZ: -48.4,
      facingSignX: -1,
      signText: 'CLUB NEON',
      subtitle: 'LIVE DJ · DANCE HALL · VIP BAR',
      style: 'neon-club',
    },
    spawnX: 0,
    spawnZ: 16.4,
    spawnYaw: 0,
    exitX: 0,
    exitZ: 18.2,
    rooms: [
      {
        id: 'foyer',
        name: 'Velvet Entry Tunnel',
        shortLabel: 'ENTRY',
        minX: -4,
        maxX: 4,
        minZ: 10,
        maxZ: 19,
        height: 3.6,
        floorColorA: '#130c22',
        floorColorB: '#1c1230',
        floorMapTint: '#2b1b42',
        wallColor: 0x160f28,
        ceilingColor: 0x0b0816,
        lightColor: 0xff2e93,
        lightIntensity: 1.2,
        ambientIntensity: 0.45,
        floorRoughness: 0.22,
        floorPbr: 'concrete',
        floorTint: 0x261d38,
        wallPbr: 'concrete',
        wallTint: 0x261a3d,
        crownColor: 0xff2e93,
        ceilingStyle: 'neon-cove',
        sconceColor: 0xff2e93,
      },
      {
        id: 'main-floor',
        name: 'Main Dance Hall & DJ Stage',
        shortLabel: 'DANCE HALL',
        minX: -12,
        maxX: 12,
        minZ: -12,
        maxZ: 10,
        height: 7.6,
        floorColorA: '#0f0c1d',
        floorColorB: '#17122b',
        floorMapTint: '#1f1938',
        wallColor: 0x100e1e,
        ceilingColor: 0x06060d,
        lightColor: 0x2cf3ff,
        lightIntensity: 1.4,
        ambientIntensity: 0.5,
        floorRoughness: 0.16,
        floorMetalness: 0.25,
        floorPbr: 'concrete',
        floorTint: 0x1d1a2e,
        wallPbr: 'concrete',
        wallTint: 0x1f1c33,
        crownColor: 0x2cf3ff,
        ceilingStyle: 'trusses',
        sconceColor: 0x2cf3ff,
      },
      {
        id: 'vip-bar',
        name: 'Neon VIP Lounge & Bar',
        shortLabel: 'VIP BAR',
        minX: -25,
        maxX: -12,
        minZ: -9,
        maxZ: 7,
        height: 4.4,
        floorColorA: '#190e26',
        floorColorB: '#221233',
        floorMapTint: '#361b47',
        wallColor: 0x1c102b,
        ceilingColor: 0x0e0817,
        lightColor: 0xff46b8,
        lightIntensity: 1.35,
        ambientIntensity: 0.55,
        floorRoughness: 0.2,
        floorPbr: 'parquet',
        floorTint: 0x452b4f,
        wallPbr: 'brick',
        wallTint: 0x3b224a,
        wainscotColor: 0x140c1f,
        crownColor: 0xff46b8,
        ceilingStyle: 'neon-cove',
        sconceColor: 0xff46b8,
      },
      {
        id: 'afterhours-lounge',
        name: 'After-Hours Bottle Lounge',
        shortLabel: 'VIP BOOTHS',
        minX: -25,
        maxX: -12,
        minZ: -21,
        maxZ: -9,
        height: 4.6,
        floorColorA: '#120d22',
        floorColorB: '#1c1432',
        floorMapTint: '#2b1a44',
        wallColor: 0x140e24,
        ceilingColor: 0x090714,
        lightColor: 0x2cf3ff,
        lightIntensity: 1.35,
        ambientIntensity: 0.52,
        floorRoughness: 0.18,
        floorMetalness: 0.2,
        floorPbr: 'concrete',
        floorTint: 0x221b38,
        wallPbr: 'concrete',
        wallTint: 0x221a3a,
        wainscotColor: 0x110b1c,
        crownColor: 0x2cf3ff,
        ceilingStyle: 'neon-cove',
        sconceColor: 0x2cf3ff,
      },
    ],
    doorways: [
      { axis: 'z', coord: 10, min: -2.4, max: 2.4, height: 3.1, frameColor: 0x221636, accentNeon: 0xff2e93 },
      { axis: 'x', coord: -12, min: -3.5, max: 2.5, height: 3.6, frameColor: 0x1a1430, accentNeon: 0x2cf3ff },
      { axis: 'z', coord: -9, min: -21.0, max: -17.0, height: 3.4, frameColor: 0x1a1430, accentNeon: 0x2cf3ff },
    ],
    windows: [
      // Classic dark-tinted nightclub windows (heavily smoked mirror-tinted outside @ 0.78, clear smoked view out from inside @ 0.26!)
      {
        axis: 'z',
        coord: 19,
        min: -3.5,
        max: -1.9,
        sillY: 0.85,
        topY: 2.95,
        frameColor: 0xff2e93,
        cols: 2,
        tintColor: 0x203052,
        opacity: 0.26,
        exteriorTintColor: 0x060a14,
        exteriorOpacity: 0.78,
      },
      {
        axis: 'z',
        coord: 19,
        min: 1.9,
        max: 3.5,
        sillY: 0.85,
        topY: 2.95,
        frameColor: 0xff2e93,
        cols: 2,
        tintColor: 0x203052,
        opacity: 0.26,
        exteriorTintColor: 0x060a14,
        exteriorOpacity: 0.78,
      },
      // Main Dance Hall front flanks facing Neon Strip
      {
        axis: 'z',
        coord: 10,
        min: -10.6,
        max: -5.4,
        sillY: 1.1,
        topY: 4.6,
        frameColor: 0x2cf3ff,
        cols: 3,
        tintColor: 0x203052,
        opacity: 0.26,
        exteriorTintColor: 0x060a14,
        exteriorOpacity: 0.78,
      },
      {
        axis: 'z',
        coord: 10,
        min: 5.4,
        max: 10.6,
        sillY: 1.1,
        topY: 4.6,
        frameColor: 0xff2e93,
        cols: 3,
        tintColor: 0x203052,
        opacity: 0.26,
        exteriorTintColor: 0x060a14,
        exteriorOpacity: 0.78,
      },
      // Main Dance Hall south wall facing South cross-street
      {
        axis: 'x',
        coord: 12,
        min: -4.6,
        max: 0.6,
        sillY: 1.15,
        topY: 4.6,
        frameColor: 0x2cf3ff,
        cols: 3,
        tintColor: 0x203052,
        opacity: 0.26,
        exteriorTintColor: 0x060a14,
        exteriorOpacity: 0.78,
      },
      {
        axis: 'x',
        coord: 12,
        min: 2.2,
        max: 7.4,
        sillY: 1.15,
        topY: 4.6,
        frameColor: 0xff2e93,
        cols: 3,
        tintColor: 0x203052,
        opacity: 0.26,
        exteriorTintColor: 0x060a14,
        exteriorOpacity: 0.78,
      },
      // Main Dance Hall rear windows flanking DJ Stage overlooking the Club Neon VIP Parking Lot!
      {
        axis: 'z',
        coord: -12,
        min: -10.8,
        max: -6.4,
        sillY: 1.1,
        topY: 4.8,
        frameColor: 0x2cf3ff,
        cols: 2,
        tintColor: 0x203052,
        opacity: 0.26,
        exteriorTintColor: 0x060a14,
        exteriorOpacity: 0.78,
      },
      {
        axis: 'z',
        coord: -12,
        min: 6.4,
        max: 10.8,
        sillY: 1.1,
        topY: 4.8,
        frameColor: 0xff2e93,
        cols: 2,
        tintColor: 0x203052,
        opacity: 0.26,
        exteriorTintColor: 0x060a14,
        exteriorOpacity: 0.78,
      },
      // VIP Bar front & north tinted windows
      {
        axis: 'z',
        coord: 7,
        min: -20.2,
        max: -14.6,
        sillY: 0.9,
        topY: 3.4,
        frameColor: 0x2cf3ff,
        cols: 3,
        tintColor: 0x203052,
        opacity: 0.26,
        exteriorTintColor: 0x060a14,
        exteriorOpacity: 0.78,
      },
      {
        axis: 'x',
        coord: -25,
        min: 3.2,
        max: 6.0,
        sillY: 0.9,
        topY: 3.4,
        frameColor: 0xff2e93,
        cols: 2,
        tintColor: 0x203052,
        opacity: 0.26,
        exteriorTintColor: 0x060a14,
        exteriorOpacity: 0.78,
      },
      // After-Hours Bottle Lounge panoramic tinted windows overlooking the VIP Parking Lot & North Valet Lot!
      {
        axis: 'z',
        coord: -21,
        min: -23.4,
        max: -13.6,
        sillY: 0.65,
        topY: 3.75,
        frameColor: 0x2cf3ff,
        cols: 5,
        tintColor: 0x203052,
        opacity: 0.26,
        exteriorTintColor: 0x060a14,
        exteriorOpacity: 0.78,
      },
      {
        axis: 'x',
        coord: -25,
        min: -19.2,
        max: -11.0,
        sillY: 0.75,
        topY: 3.75,
        frameColor: 0xff2e93,
        cols: 4,
        tintColor: 0x203052,
        opacity: 0.26,
        exteriorTintColor: 0x060a14,
        exteriorOpacity: 0.78,
      },
    ],
    colliders: [
      // Elevated DJ Stage (exact mesh bounds: 11.4x4.4 centered at 0, -9.2)
      { minX: -5.7, maxX: 5.7, minZ: -11.4, maxZ: -7.0, minY: 0, maxY: 3.0 },
      // VIP Lounge Neon Bar Counter (exact mesh bounds: 1.85x10.4 centered at -21.3, -1.0)
      { minX: -22.22, maxX: -20.38, minZ: -6.2, maxZ: 4.2, minY: 0, maxY: 1.2 },
    ],
    props: [
      // Foyer
      { kind: 'cabinet', x: 3.2, z: 13.3, rotY: -Math.PI * 0.5, scale: 1.15 },
      { kind: 'neon_palm_sign', x: -3.86, y: 1.6, z: 14.8, rotY: Math.PI * 0.5, scale: 1.05 },
      { kind: 'potted_plant_2', x: -3.1, z: 12.2, scale: 1.1 },
      // Main Dance Hall & DJ Stage — full custom Blender twin-turntable DJ rig facing +Z dance floor!
      { kind: 'dj_booth_rig', x: 0, y: 0.9, z: -7.8, rotY: 0, scale: 1.22 },
      { kind: 'stage_lights', x: -4.2, y: 0.9, z: -10.4, rotY: 0.25, scale: 0.9 },
      { kind: 'stage_lights', x: 4.2, y: 0.9, z: -10.4, rotY: -0.25, scale: 0.9 },
      { kind: 'sofa_club', x: 10.6, z: -3.2, rotY: -Math.PI * 0.5, scale: 1.3 },
      { kind: 'sofa_club', x: 10.6, z: 0.2, rotY: -Math.PI * 0.5, scale: 1.3 },
      { kind: 'sofa_club', x: 10.6, z: 3.6, rotY: -Math.PI * 0.5, scale: 1.3 },
      { kind: 'coffee_table', x: 9.2, z: -1.5, rotY: 0, scale: 1.15 },
      { kind: 'coffee_table', x: 9.2, z: 2.5, rotY: 0, scale: 1.15 },
      { kind: 'wine_bottles', x: 9.2, y: 0.44, z: -1.5, scale: 1.25 },
      { kind: 'wine_bottles', x: 9.2, y: 0.44, z: 2.5, scale: 1.25 },
      { kind: 'potted_plant_1', x: -10.6, z: 8.6, scale: 1.25 },
      { kind: 'potted_plant_1', x: 10.6, z: 8.6, scale: 1.25 },
      // VIP Lounge & Neon Bar
      { kind: 'bar_stool', x: -19.6, z: -4.2, scale: 1.1 },
      { kind: 'bar_stool', x: -19.6, z: -2.0, scale: 1.1 },
      { kind: 'bar_stool', x: -19.6, z: 0.2, scale: 1.1 },
      { kind: 'bar_stool', x: -19.6, z: 2.4, scale: 1.1 },
      { kind: 'cocktail_bar_set', x: -21.2, y: 1.19, z: -3.8, scale: 1.15 },
      { kind: 'cocktail_bar_set', x: -21.2, y: 1.19, z: 2.1, rotY: 2.0, scale: 1.15 },
      { kind: 'neon_palm_sign', x: -15.6, y: 2.1, z: -8.86, rotY: 0, scale: 1.3 },
      { kind: 'metal_shelves', x: -24.3, z: -3.2, rotY: Math.PI * 0.5, scale: 1.0 },
      { kind: 'metal_shelves', x: -24.3, z: 1.2, rotY: Math.PI * 0.5, scale: 1.0 },
      { kind: 'wine_bottles', x: -21.2, y: 1.14, z: -2.5, rotY: Math.PI * 0.5, scale: 1.3 },
      { kind: 'wine_bottles', x: -21.2, y: 1.14, z: 0.8, rotY: Math.PI * 0.5, scale: 1.3 },
      { kind: 'sofa_club', x: -15.8, z: -7.4, rotY: 0, scale: 1.35 },
      { kind: 'coffee_table', x: -15.8, z: -5.8, rotY: Math.PI * 0.5, scale: 1.15 },
      { kind: 'wine_bottles', x: -15.8, y: 0.44, z: -5.8, scale: 1.2 },
      { kind: 'sofa_club', x: -15.8, z: 5.4, rotY: Math.PI, scale: 1.35 },
      { kind: 'coffee_table', x: -15.8, z: 4.0, rotY: Math.PI * 0.5, scale: 1.15 },
      { kind: 'armchair', x: -13.6, z: -6.0, rotY: -Math.PI * 0.4, scale: 1.0 },
      { kind: 'pendant_lamp', x: -16.2, y: 4.4, z: -1.0, scale: 1.2, hangFromCeiling: true },
      { kind: 'pendant_lamp', x: -21.0, y: 4.4, z: -3.0, scale: 1.1, hangFromCeiling: true },
      { kind: 'pendant_lamp', x: -21.0, y: 4.4, z: 1.5, scale: 1.1, hangFromCeiling: true },
      // After-Hours Bottle Lounge (overlooking the lit VIP Parking Lot!)
      { kind: 'sofa_club', x: -14.8, z: -18.2, rotY: -Math.PI * 0.5, scale: 1.35 },
      { kind: 'sofa_club', x: -14.8, z: -13.2, rotY: -Math.PI * 0.5, scale: 1.35 },
      { kind: 'coffee_table', x: -16.5, z: -15.8, rotY: 0, scale: 1.15 },
      { kind: 'wine_bottles', x: -16.5, y: 0.44, z: -15.8, scale: 1.3 },
      { kind: 'sofa_club', x: -22.2, z: -18.2, rotY: Math.PI * 0.5, scale: 1.35 },
      { kind: 'coffee_table', x: -20.5, z: -18.2, rotY: 0, scale: 1.05 },
      { kind: 'wine_bottles', x: -20.5, y: 0.44, z: -18.2, scale: 1.25 },
      { kind: 'armchair', x: -22.4, z: -13.2, rotY: Math.PI * 0.35, scale: 1.05 },
      { kind: 'potted_plant_1', x: -13.2, z: -20.0, scale: 1.25 },
      { kind: 'potted_plant_2', x: -23.8, z: -10.2, scale: 1.2 },
      { kind: 'pendant_lamp', x: -18.5, y: 4.6, z: -15.5, scale: 1.3, hangFromCeiling: true },
      { kind: 'pendant_lamp', x: -15.5, y: 4.6, z: -18.0, scale: 1.15, hangFromCeiling: true },
    ],
    npcs: [
      {
        id: 'neon-bouncer',
        name: 'Dante',
        role: 'Club Host',
        x: -2.4,
        z: 14.2,
        yaw: Math.PI * 0.5,
        variantIndex: 10,
        lines: ['Dante: "Welcome to Club Neon — main dance floor straight ahead, VIP bottle lounge through the west portal."'],
      },
      {
        id: 'neon-dj',
        name: 'DJ Solis',
        role: 'Resident DJ',
        x: 0,
        z: -8.3,
        yaw: Math.PI,
        variantIndex: 20,
        dancing: true,
        lines: [
          'DJ Solis: "Vice Wave 98.5 live from Club Neon! Keep the bass loud, Sol Coast!"',
          'DJ Solis: "Dropping the sunset synth set next — hit the floor!"',
        ],
      },
      {
        id: 'neon-bartender',
        name: 'Rico',
        role: 'VIP Bartender',
        x: -22.9,
        z: -0.9,
        yaw: Math.PI * 0.5,
        variantIndex: 29,
        actionCost: 25,
        actionToast: 'Rico slid you an Electric Neon Spritz in the VIP Bar (-$25)!',
        lines: ['Rico: "First round is on the house... alright, $25."'],
      },
      {
        id: 'neon-dancer-1',
        name: 'Maya',
        role: 'Clubber',
        x: -2.4,
        z: -1.8,
        yaw: 0.25,
        variantIndex: 7,
        dancing: true,
        lines: ['Maya: "This LED floor goes crazy at midnight!"'],
      },
      {
        id: 'neon-dancer-2',
        name: 'Julian',
        role: 'Clubber',
        x: 2.2,
        z: -2.2,
        yaw: -0.35,
        variantIndex: 14,
        dancing: true,
        lines: ['Julian: "Best sound system on the entire Neon Strip."'],
      },
      {
        id: 'neon-vip-1',
        name: 'Marcus',
        role: 'VIP Regular',
        x: -15.4,
        z: -3.2,
        yaw: -Math.PI * 0.4,
        variantIndex: 46,
        lines: ['Marcus: "Big drift meet happening over by Sol Coast Arena later tonight."'],
      },
      {
        id: 'neon-vip-2',
        name: 'Sienna',
        role: 'Bottle Service Host',
        x: -18.5,
        z: -14.2,
        yaw: Math.PI * 0.2,
        variantIndex: 35,
        actionCost: 40,
        actionToast: 'Sienna brought a sparkler-lit Rosé Magnum to your After-Hours VIP Booth (-$40)!',
        lines: [
          'Sienna: "Welcome to the After-Hours Lounge — best view of the supercars out in the VIP parking lot!"',
          'Sienna: "Love these smoked privacy windows — we can watch the whole Neon Strip from inside."',
        ],
      },
    ],
  }),

  // ─── 3. CAFÉ HABANA (CORAL HEIGHTS — 3-ROOM CUBAN CAFÉ & ROASTERY) ──────────
  // Bolted flush onto real Mediterranean building b-30 (box x:-272.9..-250.4, z:-4.0..20.8)
  makeVenue({
    id: 'cafe-habana',
    name: 'Café Habana',
    districtLabel: 'Coral Heights',
    accentColor: 0xffb347,
    entranceX: -275.4,
    entranceZ: 8.4,
    outdoorExitYaw: -Math.PI * 0.5,
    storefront: {
      wallX: -272.9,
      centerZ: 8.4,
      facingSignX: -1,
      signText: 'CAFÉ HABANA',
      subtitle: 'CAFECITO · BAKERY · ROASTERY',
      style: 'cuban-cafe',
    },
    spawnX: 0,
    spawnZ: 8.8,
    spawnYaw: 0,
    exitX: 0,
    exitZ: 10.3,
    rooms: [
      {
        id: 'bakery',
        name: 'Espresso Bar & Bakery',
        shortLabel: 'ESPRESSO BAR',
        minX: -8,
        maxX: 8,
        minZ: 0,
        maxZ: 11,
        height: 4.4,
        floorColorA: '#c9744d',
        floorColorB: '#b8633e',
        floorMapTint: '#4f3529',
        wallColor: 0xf7e3c8,
        ceilingColor: 0x5c3c28,
        lightColor: 0xffd296,
        lightIntensity: 1.4,
        ambientIntensity: 0.9,
        floorRoughness: 0.52,
        floorPbr: 'terracotta',
        floorTint: 0xffe8d6,
        wallPbr: 'plaster',
        wallTint: 0xf7e1c2,
        wainscotColor: 0x59341f,
        crownColor: 0x4a2a18,
        ceilingStyle: 'rafters',
        sconceColor: 0xffcf88,
      },
      {
        id: 'conservatory',
        name: 'Palm Conservatory Dining',
        shortLabel: 'DINING ROOM',
        minX: 8,
        maxX: 22,
        minZ: -2,
        maxZ: 11,
        height: 4.8,
        floorColorA: '#e8d9be',
        floorColorB: '#3c7a7a',
        floorMapTint: '#2b4744',
        wallColor: 0xf9ebd4,
        ceilingColor: 0xdff2fa,
        lightColor: 0xfff0cc,
        lightIntensity: 1.5,
        ambientIntensity: 0.95,
        floorRoughness: 0.45,
        floorPbr: 'terracotta',
        floorTint: 0xf2f0e6,
        wallPbr: 'brick',
        wallTint: 0xf0d5be,
        wainscotColor: 0x356968,
        crownColor: 0x59341f,
        ceilingStyle: 'skylight',
        sconceColor: 0xffe4ad,
      },
      {
        id: 'roastery',
        name: 'Coffee Roastery & Kitchen',
        shortLabel: 'KITCHEN',
        minX: -8,
        maxX: 8,
        minZ: -10,
        maxZ: 0,
        height: 3.8,
        floorColorA: '#3d4550',
        floorColorB: '#4c5664',
        floorMapTint: '#2f3742',
        wallColor: 0xedf1f5,
        ceilingColor: 0x303640,
        lightColor: 0xfff5e4,
        lightIntensity: 1.35,
        ambientIntensity: 0.85,
        floorRoughness: 0.4,
        floorPbr: 'concrete',
        floorTint: 0x7b838f,
        wallPbr: 'tile_white',
        wallTint: 0xf5f8fc,
        crownColor: 0x4a525e,
        ceilingStyle: 'gallery-track',
      },
    ],
    doorways: [
      { axis: 'x', coord: 8, min: 3.0, max: 8.0, height: 3.6, frameColor: 0x6b4128 },
      { axis: 'z', coord: 0, min: 2.0, max: 6.2, height: 3.2, frameColor: 0x6b4128 },
    ],
    windows: [
      { axis: 'z', coord: 11, min: -6.6, max: -3.0, sillY: 0.85, topY: 3.3, frameColor: 0x59341f, cols: 3 },
      { axis: 'z', coord: 11, min: 3.0, max: 6.6, sillY: 0.85, topY: 3.3, frameColor: 0x59341f, cols: 3 },
      { axis: 'x', coord: -8, min: 6.4, max: 9.6, sillY: 0.9, topY: 3.3, frameColor: 0x59341f, cols: 2 },
      { axis: 'z', coord: 11, min: 11.4, max: 18.6, sillY: 0.8, topY: 3.6, frameColor: 0x59341f, cols: 5 },
      { axis: 'x', coord: 22, min: 0.4, max: 3.5, sillY: 0.8, topY: 3.6, frameColor: 0x59341f, cols: 2 },
      { axis: 'x', coord: 22, min: 6.1, max: 9.2, sillY: 0.8, topY: 3.6, frameColor: 0x59341f, cols: 2 },
      { axis: 'x', coord: -8, min: -5.2, max: -2.0, sillY: 1.05, topY: 3.05, frameColor: 0x4a525e, cols: 2 },
      { axis: 'x', coord: 8, min: -7.5, max: -3.5, sillY: 1.05, topY: 3.05, frameColor: 0x4a525e, cols: 3 },
    ],
    colliders: [
      // Espresso & pastry bar counter (exact mesh bounds: 5.4x2.0 centered at -4.1, 3.2)
      { minX: -6.8, maxX: -1.4, minZ: 2.2, maxZ: 4.2, minY: 0, maxY: 1.2 },
      // Kitchen stainless prep island (exact mesh bounds: 4.4x1.6 centered at -0.9, -5.3)
      { minX: -3.1, maxX: 1.3, minZ: -6.1, maxZ: -4.5, minY: 0, maxY: 1.1 },
    ],
    props: [
      // Espresso Bar & Bakery — custom Blender 3-group espresso machine & glass pastry vitrine facing customers (+Z)!
      { kind: 'espresso_machine', x: -5.2, y: 1.17, z: 3.2, rotY: 0, scale: 1.1 },
      { kind: 'pastry_display_case', x: 0.2, z: 3.0, rotY: 0, scale: 1.05 },
      { kind: 'coffee_cart', x: -5.6, z: 0.9, rotY: 0, scale: 0.92 },
      { kind: 'cake_display', x: -2.5, y: 1.17, z: 3.2, scale: 1.65 },
      { kind: 'bar_stool', x: -5.6, z: 4.9, scale: 1.05 },
      { kind: 'bar_stool', x: -4.1, z: 4.9, scale: 1.05 },
      { kind: 'bar_stool', x: -2.6, z: 4.9, scale: 1.05 },
      { kind: 'chalkboard', x: -6.4, z: 8.6, rotY: Math.PI * 0.3, scale: 1.05 },
      { kind: 'display_shelves', x: -7.5, z: 5.8, rotY: Math.PI * 0.5, scale: 1.15 },
      { kind: 'bistro_table', x: 4.3, z: 8.5, scale: 0.9 },
      { kind: 'dining_chair', x: 3.1, z: 8.5, rotY: Math.PI * 0.5, scale: 1.05 },
      { kind: 'dining_chair', x: 5.5, z: 8.5, rotY: -Math.PI * 0.5, scale: 1.05 },
      { kind: 'potted_plant_1', x: -2.4, z: 10.0, scale: 1.1 },
      { kind: 'pendant_lamp', x: -4.1, y: 4.4, z: 3.2, scale: 1.15, hangFromCeiling: true },
      { kind: 'pendant_lamp', x: 3.5, y: 4.4, z: 6.0, scale: 1.15, hangFromCeiling: true },
      // Palm Conservatory Dining (featuring a bubbling Spanish Courtyard Talavera Tile Fountain!)
      { kind: 'fountain_spanish_courtyard', x: 15.5, z: 4.7, scale: 0.72 },
      { kind: 'dining_table', x: 12.8, z: 1.6, rotY: 0, scale: 1.0 },
      { kind: 'dining_chair', x: 12.2, z: 0.3, rotY: 0, scale: 1.05 },
      { kind: 'dining_chair', x: 13.4, z: 0.3, rotY: 0, scale: 1.05 },
      { kind: 'dining_chair', x: 12.8, z: 2.9, rotY: Math.PI, scale: 1.05 },
      { kind: 'dining_table', x: 18.3, z: 1.6, rotY: 0, scale: 1.0 },
      { kind: 'dining_chair', x: 17.7, z: 0.3, rotY: 0, scale: 1.05 },
      { kind: 'dining_chair', x: 18.9, z: 2.9, rotY: Math.PI, scale: 1.05 },
      { kind: 'bistro_table', x: 12.8, z: 7.8, scale: 0.95 },
      { kind: 'dining_chair', x: 11.6, z: 7.8, rotY: Math.PI * 0.5, scale: 1.05 },
      { kind: 'bistro_table', x: 18.0, z: 7.8, scale: 0.95 },
      { kind: 'dining_chair', x: 19.2, z: 7.8, rotY: -Math.PI * 0.5, scale: 1.05 },
      { kind: 'potted_plant_1', x: 9.2, z: -0.9, scale: 1.35 },
      { kind: 'potted_plant_1', x: 20.9, z: -0.9, scale: 1.35 },
      { kind: 'potted_plant_1', x: 20.9, z: 9.8, scale: 1.3 },
      { kind: 'potted_plant_2', x: 15.6, z: -1.0, scale: 1.25 },
      { kind: 'potted_plant_2', x: 9.4, z: 9.8, scale: 1.2 },
      { kind: 'display_shelves', x: 21.4, z: 4.8, rotY: -Math.PI * 0.5, scale: 1.2 },
      { kind: 'pendant_lamp', x: 12.8, y: 4.8, z: 1.6, scale: 1.2, hangFromCeiling: true },
      { kind: 'pendant_lamp', x: 18.3, y: 4.8, z: 1.6, scale: 1.2, hangFromCeiling: true },
      { kind: 'pendant_lamp', x: 15.4, y: 4.8, z: 7.8, scale: 1.2, hangFromCeiling: true },
      // Roastery & Kitchen
      { kind: 'coffee_cart', x: -5.8, z: -7.8, rotY: Math.PI * 0.5, scale: 1.1 },
      { kind: 'metal_shelves', x: -1.2, z: -9.3, rotY: 0, scale: 1.0 },
      { kind: 'metal_shelves', x: 3.6, z: -9.3, rotY: 0, scale: 1.0 },
      { kind: 'cake_display', x: -0.9, y: 1.06, z: -5.3, scale: 1.7 },
      { kind: 'pendant_lamp', x: -0.9, y: 3.8, z: -5.3, scale: 1.05, hangFromCeiling: true },
    ],
    npcs: [
      {
        id: 'habana-barista',
        name: 'Sofia',
        role: 'Head Barista',
        x: -3.9,
        z: 1.5,
        yaw: Math.PI,
        variantIndex: 11,
        actionCost: 8,
        actionToast: 'Sofia brewed you a strong Coral Heights Cafecito (-$8)!',
        lines: ['Sofia: "Fresh cafecito at the bar — or step into the palm dining room and kitchen!"'],
      },
      {
        id: 'habana-local-1',
        name: 'Carlos',
        role: 'Neighborhood Regular',
        x: 15.4,
        z: 8.8,
        yaw: 0,
        variantIndex: 24,
        lines: ['Carlos: "Love sitting beside the tiled courtyard fountain here. Try Diego’s pastelitos in the back kitchen!"'],
      },
      {
        id: 'habana-local-2',
        name: 'Nadia',
        role: 'Local',
        x: 10.6,
        z: 5.0,
        yaw: Math.PI * 0.6,
        variantIndex: 37,
        lines: ['Nadia: "Nice shades. You driving that supercar parked out front?"'],
      },
      {
        id: 'habana-baker',
        name: 'Diego',
        role: 'Master Baker & Roaster',
        x: -0.9,
        z: -7.2,
        yaw: Math.PI,
        variantIndex: 19,
        actionCost: 12,
        actionToast: 'Diego handed you a warm box of Guava Pastelitos right from the oven (-$12)!',
        lines: ['Diego: "Small-batch Cuban roast every morning!"'],
      },
    ],
  }),

  // ─── 4. WYNWOOD ART GALLERY (WYNWOOD ARTS — 3-ROOM CONTEMPORARY MUSEUM) ─────
  // Bolted flush onto real mural warehouse b-43 (box x:-183.6..-159.6, z:-240.5..-216.3)
  makeVenue({
    id: 'wynwood-gallery',
    name: 'Wynwood Art Gallery',
    districtLabel: 'Wynwood Arts',
    accentColor: 0xffcf5c,
    entranceX: -186.1,
    entranceZ: -228.4,
    outdoorExitYaw: -Math.PI * 0.5,
    storefront: {
      wallX: -183.6,
      centerZ: -228.4,
      facingSignX: -1,
      signText: 'WYNWOOD GALLERY',
      subtitle: 'CONTEMPORARY · LIGHT LAB · STUDIO',
      style: 'modern-gallery',
    },
    spawnX: 0,
    spawnZ: 7.8,
    spawnYaw: 0,
    exitX: 0,
    exitZ: 9.3,
    rooms: [
      {
        id: 'atrium',
        name: 'White-Cube Main Atrium',
        shortLabel: 'GALLERY',
        minX: -11,
        maxX: 11,
        minZ: -6,
        maxZ: 10,
        height: 6.2,
        floorColorA: '#e0e1e6',
        floorColorB: '#d5d6dc',
        floorMapTint: '#3e4454',
        wallColor: 0xf7f8fb,
        ceilingColor: 0x262a35,
        lightColor: 0xfffaf0,
        lightIntensity: 1.55,
        ambientIntensity: 0.95,
        floorRoughness: 0.32,
        floorPbr: 'concrete',
        floorTint: 0xd9dce3,
        wallPbr: 'plaster',
        wallTint: 0xfafbff,
        crownColor: 0x262a35,
        ceilingStyle: 'gallery-track',
      },
      {
        id: 'darkroom',
        name: 'Neon Light Installation Wing',
        shortLabel: 'LIGHT LAB',
        minX: -24,
        maxX: -11,
        minZ: -8,
        maxZ: 8,
        height: 5.4,
        floorColorA: '#080910',
        floorColorB: '#0c0e18',
        floorMapTint: '#16132b',
        wallColor: 0x090a10,
        ceilingColor: 0x05060a,
        lightColor: 0x2cf3ff,
        lightIntensity: 0.9,
        ambientIntensity: 0.35,
        floorRoughness: 0.1,
        floorMetalness: 0.35,
        floorPbr: 'concrete',
        floorTint: 0x161824,
        wallPbr: 'concrete',
        wallTint: 0x12141e,
        crownColor: 0x2cf3ff,
        ceilingStyle: 'trusses',
      },
      {
        id: 'studio',
        name: 'Artist Studio Loft',
        shortLabel: 'ART STUDIO',
        minX: -10,
        maxX: 10,
        minZ: -18,
        maxZ: -6,
        height: 5.0,
        floorColorA: '#7a593d',
        floorColorB: '#6d4e34',
        floorMapTint: '#47392e',
        wallColor: 0xa6634c,
        ceilingColor: 0x2a2422,
        lightColor: 0xffe4bc,
        lightIntensity: 1.4,
        ambientIntensity: 0.85,
        floorRoughness: 0.65,
        floorPbr: 'parquet',
        floorTint: 0xcfa782,
        wallPbr: 'brick',
        wallTint: 0xe6d4c8,
        crownColor: 0x2e221b,
        ceilingStyle: 'rafters',
        sconceColor: 0xffe0ad,
      },
    ],
    doorways: [
      { axis: 'x', coord: -11, min: -1.5, max: 3.5, height: 3.8, frameColor: 0x161822, accentNeon: 0x2cf3ff },
      { axis: 'z', coord: -6, min: -2.8, max: 2.8, height: 3.8, frameColor: 0x2b2e38 },
    ],
    windows: [
      { axis: 'z', coord: 10, min: -8.0, max: -2.8, sillY: 0.45, topY: 4.5, frameColor: 0x1b1e28, cols: 3 },
      { axis: 'z', coord: 10, min: 2.8, max: 8.0, sillY: 0.45, topY: 4.5, frameColor: 0x1b1e28, cols: 3 },
      { axis: 'x', coord: 11, min: 5.8, max: 8.8, sillY: 0.65, topY: 4.5, frameColor: 0x1b1e28, cols: 2 },
      { axis: 'x', coord: -10, min: -12.8, max: -8.8, sillY: 0.9, topY: 3.9, frameColor: 0x1b1e28, cols: 3 },
      { axis: 'x', coord: 10, min: -13.8, max: -9.2, sillY: 0.9, topY: 3.9, frameColor: 0x1b1e28, cols: 3 },
    ],
    colliders: [
      // Atrium central sculpture plinth (exact mesh bounds: 4.6x3.2 centered at 0, 1.1)
      { minX: -2.3, maxX: 2.3, minZ: -0.5, maxZ: 2.7, minY: 0, maxY: 2.4 },
      // Darkroom 4 glowing neon monolith columns (exact 0.45x0.45 columns)
      { minX: -15.05, maxX: -14.55, minZ: -4.85, maxZ: -4.35, minY: 0, maxY: 4.2 },
      { minX: -21.05, maxX: -20.55, minZ: -4.65, maxZ: -4.15, minY: 0, maxY: 4.2 },
      { minX: -15.05, maxX: -14.55, minZ: 4.35, maxZ: 4.85, minY: 0, maxY: 4.2 },
      { minX: -21.05, maxX: -20.55, minZ: 4.15, maxZ: 4.65, minY: 0, maxY: 4.2 },
      // Artist Studio Loft: oversized leaning WIP canvases along north brick wall
      { minX: -7.2, maxX: -4.4, minZ: -18.0, maxZ: -17.45, minY: 0, maxY: 2.2 },
      { minX: 1.2, maxX: 4.0, minZ: -18.0, maxZ: -17.45, minY: 0, maxY: 2.2 },
    ],
    props: [
      // Main White-Cube Atrium
      { kind: 'marble_bust', x: -1.1, y: 1.15, z: 1.1, rotY: 0.2, scale: 2.1 },
      { kind: 'bronze_shark', x: 1.1, y: 1.15, z: 1.1, rotY: -0.45, scale: 2.0 },
      { kind: 'gallery_bench', x: -6.2, z: 1.2, rotY: Math.PI * 0.5, scale: 1.3 },
      { kind: 'gallery_bench', x: 6.2, z: -1.2, rotY: -Math.PI * 0.5, scale: 1.3 },
      { kind: 'gallery_bench', x: 0, z: -3.4, rotY: 0, scale: 1.35 },
      { kind: 'console_table', x: 7.0, z: 5.6, rotY: 0, scale: 1.4 },
      { kind: 'potted_plant_1', x: -9.6, z: 8.6, scale: 1.35 },
      { kind: 'potted_plant_1', x: 9.6, z: 8.6, scale: 1.35 },
      { kind: 'pendant_lamp', x: -5.5, y: 6.2, z: 2.0, scale: 1.35, hangFromCeiling: true },
      { kind: 'pendant_lamp', x: 5.5, y: 6.2, z: 2.0, scale: 1.35, hangFromCeiling: true },
      { kind: 'pendant_lamp', x: 0, y: 6.2, z: 1.1, scale: 1.5, hangFromCeiling: true },
      // Darkroom Light Installation Wing — custom Blender kinetic chrome & neon light sculpture!
      { kind: 'neon_sculpture_arch', x: -17.5, z: 0, scale: 1.18 },
      { kind: 'gallery_bench', x: -17.5, z: 5.4, rotY: Math.PI, scale: 1.35 },
      { kind: 'gallery_bench', x: -17.5, z: -5.4, rotY: 0, scale: 1.35 },
      { kind: 'stage_lights', x: -21.5, y: 0, z: -5.5, rotY: Math.PI * 0.25, scale: 0.85 },
      // Artist Studio Loft — custom Blender hardwood A-frame easels with canvases & brushes!
      { kind: 'artist_easel', x: -0.6, z: -13.6, rotY: 0.25, scale: 1.15 },
      { kind: 'artist_easel', x: 2.4, z: -14.8, rotY: -0.35, scale: 1.15 },
      { kind: 'dining_table', x: -5.0, z: -12.6, rotY: 0, scale: 1.15 },
      { kind: 'spray_paint', x: -5.7, y: 1.0, z: -12.6, scale: 1.8 },
      { kind: 'spray_paint', x: -4.8, y: 1.0, z: -12.3, rotY: 1.1, scale: 1.7 },
      { kind: 'spray_paint', x: -4.2, y: 1.0, z: -12.9, rotY: 2.3, scale: 1.8 },
      { kind: 'bistro_table', x: -7.8, z: -8.6, scale: 0.9 },
      { kind: 'spray_paint', x: -7.8, y: 0.91, z: -8.6, scale: 1.8 },
      { kind: 'metal_shelves', x: -9.2, z: -14.8, rotY: Math.PI * 0.5, scale: 1.05 },
      { kind: 'metal_shelves', x: -1.8, z: -17.3, rotY: 0, scale: 1.05 },
      { kind: 'sofa_club', x: 6.6, z: -15.6, rotY: 0, scale: 1.3 },
      { kind: 'lounge_chair', x: 5.0, z: -13.0, rotY: Math.PI * 0.7, scale: 1.05 },
      { kind: 'coffee_table', x: 6.8, z: -13.6, rotY: Math.PI * 0.5, scale: 1.1 },
      { kind: 'boombox', x: 6.8, y: 0.44, z: -13.6, rotY: -0.4, scale: 1.15 },
      { kind: 'potted_plant_2', x: 8.6, z: -8.0, scale: 1.25 },
      { kind: 'pendant_lamp', x: -5.0, y: 5.0, z: -12.6, scale: 1.25, hangFromCeiling: true },
      { kind: 'pendant_lamp', x: 6.0, y: 5.0, z: -13.8, scale: 1.25, hangFromCeiling: true },
    ],
    npcs: [
      {
        id: 'wynwood-curator',
        name: 'André',
        role: 'Gallery Curator',
        x: 7.0,
        z: 7.2,
        yaw: 0,
        variantIndex: 16,
        lines: [
          'André: "Welcome to Wynwood Contemporary! Visit the Neon Light Lab on the west wing or our live Artist Studio to the north."',
          'André: "That bronze shark sculpture was cast right here on the Sol Coast waterfront."',
        ],
      },
      {
        id: 'wynwood-visitor-1',
        name: 'Liam',
        role: 'Art Collector',
        x: -4.4,
        z: 2.2,
        yaw: Math.PI * 0.4,
        variantIndex: 27,
        lines: ['Liam: "The palette on these Miami canvases is unreal."'],
      },
      {
        id: 'wynwood-visitor-2',
        name: 'Chloe',
        role: 'Photographer',
        x: -14.2,
        z: -3.2,
        yaw: -Math.PI * 0.4,
        variantIndex: 34,
        lines: ['Chloe: "The reflection of those neon monoliths off the obsidian floor is pure magic."'],
      },
      {
        id: 'wynwood-artist',
        name: 'Kira',
        role: 'Mural Artist',
        x: -2.2,
        z: -11.4,
        yaw: -Math.PI * 0.45,
        variantIndex: 43,
        lines: [
          'Kira: "Painting the next 40-foot mural for Wynwood right here in the studio loft!"',
          'Kira: "Grab a seat on the studio sofa anytime — the boombox is always spinning."',
        ],
      },
    ],
  }),

  // ─── 5. SOL COAST CUSTOMS (EVERGLADE EDGE — 3-ROOM PERFORMANCE GARAGE & TUNING SHOP) ──
  makeVenue({
    id: 'sol-customs',
    name: 'Sol Coast Customs',
    districtLabel: 'Everglade Edge',
    accentColor: 0xff8a3d,
    entranceX: -575.5,
    entranceZ: -155.0,
    outdoorExitYaw: Math.PI * 0.5,
    storefront: {
      wallX: -578.0,
      centerZ: -155.0,
      facingSignX: 1,
      signText: 'SOL COAST CUSTOMS',
      subtitle: 'RESPRAY · TURBO TUNING · GARAGE',
      style: 'auto-customs',
    },
    spawnX: 0,
    spawnZ: 8.0,
    spawnYaw: 0,
    exitX: 0,
    exitZ: 9.4,
    rooms: [
      {
        id: 'showroom',
        name: 'Customs Reception & Showroom',
        shortLabel: 'SHOWROOM',
        minX: -10,
        maxX: 10,
        minZ: 0,
        maxZ: 10,
        height: 4.8,
        floorColorA: '#2c323d',
        floorColorB: '#363d4a',
        floorMapTint: '#2b323f',
        wallColor: 0xdce2ec,
        ceilingColor: 0x1b1f29,
        lightColor: 0xfff0d6,
        lightIntensity: 1.5,
        ambientIntensity: 0.9,
        floorRoughness: 0.25,
        floorMetalness: 0.16,
        floorPbr: 'concrete',
        floorTint: 0x8d95a4,
        wallPbr: 'plaster',
        wallTint: 0xd8dee8,
        wainscotColor: 0x1f2530,
        crownColor: 0xff8a3d,
        ceilingStyle: 'trusses',
      },
      {
        id: 'garage-bay',
        name: 'Dual-Bay Performance Workshop',
        shortLabel: 'GARAGE BAY',
        minX: -12,
        maxX: 10,
        minZ: -18,
        maxZ: 0,
        height: 5.8,
        floorColorA: '#252a32',
        floorColorB: '#2d333c',
        floorMapTint: '#242a33',
        wallColor: 0x454e5e,
        ceilingColor: 0x161920,
        lightColor: 0xeaf6ff,
        lightIntensity: 1.6,
        ambientIntensity: 0.85,
        floorRoughness: 0.55,
        floorPbr: 'concrete',
        floorTint: 0x626a78,
        wallPbr: 'brick',
        wallTint: 0x6c7482,
        crownColor: 0x2cf3ff,
        ceilingStyle: 'trusses',
      },
      {
        id: 'paint-office',
        name: 'Paint Booth & Parts Office',
        shortLabel: 'PAINT LAB',
        minX: 10,
        maxX: 22,
        minZ: -14,
        maxZ: 2,
        height: 4.6,
        floorColorA: '#1d222b',
        floorColorB: '#262d38',
        floorMapTint: '#1f2633',
        wallColor: 0xedf2f8,
        ceilingColor: 0x1a1e26,
        lightColor: 0xdff6ff,
        lightIntensity: 1.5,
        ambientIntensity: 0.85,
        floorRoughness: 0.35,
        floorPbr: 'concrete',
        floorTint: 0x707988,
        wallPbr: 'tile_white',
        wallTint: 0xeef4fa,
        crownColor: 0x2cf3ff,
        ceilingStyle: 'gallery-track',
      },
    ],
    doorways: [
      { axis: 'z', coord: 0, min: -3.2, max: 3.2, height: 3.8, frameColor: 0x202632, accentNeon: 0xff8a3d },
      { axis: 'x', coord: 10, min: -8.5, max: -3.5, height: 3.6, frameColor: 0x202632, accentNeon: 0x2cf3ff },
    ],
    windows: [
      { axis: 'z', coord: 10, min: -8.2, max: -2.8, sillY: 0.5, topY: 3.6, frameColor: 0x1b2029, cols: 3 },
      { axis: 'z', coord: 10, min: 2.8, max: 8.2, sillY: 0.5, topY: 3.6, frameColor: 0x1b2029, cols: 3 },
      { axis: 'x', coord: -12, min: -13.0, max: -5.0, sillY: 1.2, topY: 4.0, frameColor: 0x1b2029, cols: 4 },
      { axis: 'x', coord: 22, min: -10.0, max: -2.0, sillY: 0.9, topY: 3.5, frameColor: 0x1b2029, cols: 4 },
    ],
    colliders: [],
    props: [
      // Showroom
      { kind: 'hotel_reception_desk', x: -5.4, z: 3.8, rotY: 0, scale: 0.92 },
      { kind: 'sofa_club', x: 6.2, z: 6.8, rotY: -Math.PI * 0.5, scale: 1.25 },
      { kind: 'coffee_table', x: 4.6, z: 6.8, rotY: 0, scale: 1.05 },
      { kind: 'display_pedestal_glass', x: 6.2, z: 2.2, scale: 1.05 },
      { kind: 'garage_tire_rack', x: -8.8, z: 5.5, rotY: Math.PI * 0.5, scale: 1.05 },
      { kind: 'neon_palm_sign', x: 8.8, z: 4.0, rotY: -Math.PI * 0.5, scale: 1.0 },
      { kind: 'potted_plant_1', x: -8.6, z: 8.8, scale: 1.2 },
      { kind: 'potted_plant_1', x: 8.6, z: 8.8, scale: 1.2 },
      { kind: 'pendant_lamp', x: -4.5, y: 4.8, z: 5.0, scale: 1.2, hangFromCeiling: true },
      { kind: 'pendant_lamp', x: 4.5, y: 4.8, z: 5.0, scale: 1.2, hangFromCeiling: true },
      // Dual-Bay Performance Workshop
      { kind: 'garage_car_lift', x: -5.4, z: -9.5, rotY: 0, scale: 1.05 },
      { kind: 'garage_car_lift', x: 4.4, z: -9.5, rotY: 0, scale: 1.05 },
      { kind: 'garage_toolbox', x: -10.5, z: -4.2, rotY: Math.PI * 0.5, scale: 1.05 },
      { kind: 'garage_toolbox', x: -10.5, z: -12.5, rotY: Math.PI * 0.5, scale: 1.05 },
      { kind: 'garage_toolbox', x: 9.2, z: -14.2, rotY: -Math.PI * 0.5, scale: 1.05 },
      { kind: 'garage_tire_rack', x: -4.5, z: -17.0, rotY: 0, scale: 1.1 },
      { kind: 'garage_tire_rack', x: 3.5, z: -17.0, rotY: 0, scale: 1.1 },
      { kind: 'tactical_workbench', x: -0.6, z: -16.8, rotY: 0, scale: 1.05 },
      { kind: 'metal_shelves', x: -10.8, z: -16.2, rotY: Math.PI * 0.5, scale: 1.0 },
      { kind: 'boombox', x: -10.4, y: 1.12, z: -4.2, rotY: Math.PI * 0.4, scale: 1.1 },
      { kind: 'pendant_lamp', x: -5.4, y: 5.8, z: -9.5, scale: 1.35, hangFromCeiling: true },
      { kind: 'pendant_lamp', x: 4.4, y: 5.8, z: -9.5, scale: 1.35, hangFromCeiling: true },
      // Paint Booth & Parts Office
      { kind: 'tactical_workbench', x: 16.5, z: -10.8, rotY: 0, scale: 1.05 },
      { kind: 'spray_paint', x: 16.0, y: 0.96, z: -10.8, scale: 1.7 },
      { kind: 'spray_paint', x: 16.9, y: 0.96, z: -10.6, scale: 1.7 },
      { kind: 'metal_shelves', x: 12.2, z: -13.2, rotY: 0, scale: 1.05 },
      { kind: 'metal_shelves', x: 20.6, z: -4.5, rotY: -Math.PI * 0.5, scale: 1.05 },
      { kind: 'garage_tire_rack', x: 16.0, z: 0.8, rotY: Math.PI, scale: 1.0 },
      { kind: 'pendant_lamp', x: 16.0, y: 4.6, z: -6.0, scale: 1.25, hangFromCeiling: true },
    ],
    npcs: [
      {
        id: 'customs-rico',
        name: 'Rico',
        role: 'Master Tuner',
        x: -1.8,
        z: -5.2,
        yaw: 0,
        variantIndex: 8,
        actionCost: 100,
        actionToast: 'Rico tuned your timing & cleared your city profile (-$100)! Pull into the bay outside for paint.',
        lines: [
          'Rico: "Welcome to Sol Coast Customs! Need a hot respray, turbo tune, or a midnight boost contract?"',
          'Rico: "Pull any ride into our drive-in Respray Garage outside to shake heat and swap paint in seconds."',
        ],
      },
      {
        id: 'customs-tessa',
        name: 'Tessa',
        role: 'Paint Specialist',
        x: 15.8,
        z: -7.5,
        yaw: Math.PI * 0.2,
        variantIndex: 17,
        lines: ['Tessa: "We mix metallic Miami coral, electric cyan, and midnight violet right in this booth."'],
      },
      {
        id: 'customs-marco',
        name: 'Marco',
        role: 'Lead Mechanic',
        x: 7.4,
        z: -8.0,
        yaw: -Math.PI * 0.5,
        variantIndex: 29,
        lines: ['Marco: "Twin hydraulic lifts and forged track tires — ready for Key Sol Causeway runs."'],
      },
      {
        id: 'customs-devon',
        name: 'Devon',
        role: 'Street Racer',
        x: 3.4,
        z: 5.5,
        yaw: -Math.PI * 0.4,
        variantIndex: 35,
        lines: ['Devon: "Hit the stunt ramp over at Everglade Stunt Plaza just north of here if you want big air."'],
      },
    ],
  }),

  // ─── 6. BISCAYNE RESERVE BANK (DOWNTOWN BISCAYNE — 3-ROOM MARBLE BANK & VAULT) ──
  makeVenue({
    id: 'biscayne-vault',
    name: 'Biscayne Reserve Bank',
    districtLabel: 'Downtown Biscayne',
    accentColor: 0x46f7b4,
    entranceX: -125.5,
    entranceZ: -65.0,
    outdoorExitYaw: Math.PI * 0.5,
    storefront: {
      wallX: -128.0,
      centerZ: -65.0,
      facingSignX: 1,
      signText: 'BISCAYNE RESERVE',
      subtitle: 'PRIVATE BANKING · SAFE DEPOSIT VAULT',
      style: 'reserve-bank',
    },
    spawnX: 0,
    spawnZ: 7.8,
    spawnYaw: 0,
    exitX: 0,
    exitZ: 9.3,
    rooms: [
      {
        id: 'teller-hall',
        name: 'Grand Marble Teller Hall',
        shortLabel: 'TELLER HALL',
        minX: -11,
        maxX: 11,
        minZ: -2,
        maxZ: 10,
        height: 5.8,
        floorColorA: '#e8e2d6',
        floorColorB: '#d8d0c2',
        floorMapTint: '#3e3d3a',
        wallColor: 0xf4efe4,
        ceilingColor: 0xeae4d6,
        lightColor: 0xfff4dd,
        lightIntensity: 1.55,
        ambientIntensity: 0.95,
        floorRoughness: 0.16,
        floorMetalness: 0.08,
        floorPbr: 'marble',
        floorTint: 0xf5f0e6,
        wallPbr: 'marble',
        wallTint: 0xefe9dd,
        wainscotColor: 0x3b2c20,
        crownColor: 0xd6a54b,
        ceilingStyle: 'coffered',
        sconceColor: 0xffe4a8,
      },
      {
        id: 'boardroom',
        name: 'Executive Private Banking',
        shortLabel: 'BOARDROOM',
        minX: -23,
        maxX: -11,
        minZ: -8,
        maxZ: 8,
        height: 4.8,
        floorColorA: '#543824',
        floorColorB: '#482f1d',
        floorMapTint: '#36271d',
        wallColor: 0x4a3121,
        ceilingColor: 0xede7dc,
        lightColor: 0xffdfad,
        lightIntensity: 1.35,
        ambientIntensity: 0.85,
        floorRoughness: 0.35,
        floorPbr: 'parquet',
        floorTint: 0xab825c,
        wallPbr: 'wood_panel',
        wallTint: 0x7c5438,
        crownColor: 0xd6a54b,
        ceilingStyle: 'coffered',
        sconceColor: 0xffd288,
      },
      {
        id: 'vault-corridor',
        name: 'Reinforced Steel Reserve Vault',
        shortLabel: 'STEEL VAULT',
        minX: -9,
        maxX: 9,
        minZ: -18,
        maxZ: -2,
        height: 4.8,
        floorColorA: '#222832',
        floorColorB: '#2a313e',
        floorMapTint: '#1b222e',
        wallColor: 0x2d3542,
        ceilingColor: 0x181c24,
        lightColor: 0xaef7ff,
        lightIntensity: 1.3,
        ambientIntensity: 0.65,
        floorRoughness: 0.32,
        floorMetalness: 0.35,
        floorPbr: 'concrete',
        floorTint: 0x6c7585,
        wallPbr: 'concrete',
        wallTint: 0x566070,
        crownColor: 0x46f7b4,
        ceilingStyle: 'gallery-track',
      },
    ],
    doorways: [
      { axis: 'x', coord: -11, min: -0.5, max: 4.5, height: 3.8, frameColor: 0x3b2c20 },
      { axis: 'z', coord: -2, min: -2.6, max: 2.6, height: 3.6, frameColor: 0x232a36, accentNeon: 0x46f7b4 },
    ],
    windows: [
      { axis: 'z', coord: 10, min: -8.5, max: -2.8, sillY: 0.6, topY: 4.2, frameColor: 0xd6a54b, cols: 3 },
      { axis: 'z', coord: 10, min: 2.8, max: 8.5, sillY: 0.6, topY: 4.2, frameColor: 0xd6a54b, cols: 3 },
      { axis: 'x', coord: -23, min: -4.5, max: 4.5, sillY: 0.8, topY: 3.6, frameColor: 0x3b2c20, cols: 4 },
    ],
    colliders: [],
    props: [
      // Grand Teller Hall
      { kind: 'hotel_reception_desk', x: 5.5, z: 2.4, rotY: -Math.PI * 0.5, scale: 1.0 },
      { kind: 'atm_terminal', x: -7.5, z: 8.8, rotY: Math.PI, scale: 1.05 },
      { kind: 'atm_terminal', x: -5.4, z: 8.8, rotY: Math.PI, scale: 1.05 },
      { kind: 'atm_terminal', x: 7.2, z: 8.8, rotY: Math.PI, scale: 1.05 },
      { kind: 'sofa_luxury', x: -6.4, z: 3.8, rotY: Math.PI * 0.5, scale: 0.95 },
      { kind: 'coffee_table', x: -4.6, z: 3.8, rotY: 0, scale: 1.0 },
      { kind: 'marble_bust', x: -9.2, z: -0.6, rotY: 0.4, scale: 1.8 },
      { kind: 'marble_bust', x: 9.2, z: -0.6, rotY: -0.4, scale: 1.8 },
      { kind: 'grandfather_clock', x: 9.8, z: 6.4, rotY: -Math.PI * 0.5, scale: 1.15 },
      { kind: 'potted_plant_1', x: -9.4, z: 8.4, scale: 1.35 },
      { kind: 'potted_plant_1', x: 9.4, z: 8.4, scale: 1.35 },
      { kind: 'chandelier', x: 0, y: 5.8, z: 4.2, scale: 1.3, hangFromCeiling: true },
      { kind: 'chandelier', x: 5.2, y: 5.8, z: 4.2, scale: 1.0, hangFromCeiling: true },
      // Executive Boardroom
      { kind: 'dining_table', x: -17.0, z: 0.0, rotY: Math.PI * 0.5, scale: 1.35 },
      { kind: 'armchair', x: -17.0, z: -3.2, rotY: 0, scale: 1.05 },
      { kind: 'armchair', x: -17.0, z: 3.2, rotY: Math.PI, scale: 1.05 },
      { kind: 'dining_chair', x: -15.2, z: -1.4, rotY: -Math.PI * 0.5, scale: 1.05 },
      { kind: 'dining_chair', x: -15.2, z: 1.4, rotY: -Math.PI * 0.5, scale: 1.05 },
      { kind: 'dining_chair', x: -18.8, z: -1.4, rotY: Math.PI * 0.5, scale: 1.05 },
      { kind: 'dining_chair', x: -18.8, z: 1.4, rotY: Math.PI * 0.5, scale: 1.05 },
      { kind: 'cabinet', x: -17.0, z: -7.1, rotY: 0, scale: 1.1 },
      { kind: 'ornate_mirror', x: -17.0, y: 1.7, z: 7.85, rotY: Math.PI, scale: 1.2 },
      { kind: 'chandelier', x: -17.0, y: 4.8, z: 0, scale: 1.1, hangFromCeiling: true },
      // Reinforced Steel Vault
      { kind: 'bank_vault_door', x: 0, z: -16.8, rotY: 0, scale: 1.15 },
      { kind: 'display_pedestal_glass', x: -5.4, z: -10.0, scale: 1.1 },
      { kind: 'display_pedestal_glass', x: 5.4, z: -10.0, scale: 1.1 },
      { kind: 'metal_shelves', x: -7.8, z: -6.2, rotY: Math.PI * 0.5, scale: 1.05 },
      { kind: 'metal_shelves', x: 7.8, z: -6.2, rotY: -Math.PI * 0.5, scale: 1.05 },
      { kind: 'tactical_workbench', x: -5.2, z: -15.2, rotY: 0.25, scale: 0.92 },
      { kind: 'cash_stash_briefcase', x: -5.2, y: 0.96, z: -15.2, rotY: 0.2, scale: 1.2 },
      { kind: 'pendant_lamp', x: 0, y: 4.8, z: -10.0, scale: 1.3, hangFromCeiling: true },
    ],
    npcs: [
      {
        id: 'bank-teller',
        name: 'Maya',
        role: 'Senior Private Teller',
        x: 7.2,
        z: 2.4,
        yaw: -Math.PI * 0.5,
        variantIndex: 14,
        uniform: 'concierge',
        lines: [
          'Maya: "Welcome to Biscayne Reserve Bank. Our ATMs are online 24/7."',
          'Maya: "The main steel vault in the back holds Sol Coast’s highest-security bearer bonds."',
        ],
      },
      {
        id: 'bank-security',
        name: 'Grant',
        role: 'Vault Security Chief',
        x: 3.4,
        z: -4.2,
        yaw: 0,
        variantIndex: 4,
        uniform: 'security',
        lines: [
          'Grant: "Eyes forward. That twelve-inch brushed steel vault door is biometric-locked."',
          'Grant: "Try anything reckless in here and half the city patrol grid will light up."',
        ],
      },
      {
        id: 'bank-manager',
        name: 'Arthur',
        role: 'Branch Director',
        x: -14.2,
        z: 0.4,
        yaw: Math.PI * 0.5,
        variantIndex: 20,
        uniform: 'concierge',
        lines: ['Arthur: "Biscayne Reserve finances half the skyline towers on this avenue."'],
      },
      {
        id: 'bank-auditor',
        name: 'Julian',
        role: 'Vault Auditor',
        x: -3.2,
        z: -12.6,
        yaw: 0.3,
        variantIndex: 31,
        lines: ['Julian: "Quarterly bullion inventory checks out — every case accounted for."'],
      },
    ],
  }),

  // ─── 7. MARINA COVE YACHT CLUB (MARINA COVE — 3-ROOM WATERFRONT CHARTER CLUB) ──
  makeVenue({
    id: 'marina-charter',
    name: 'Marina Cove Yacht Club',
    districtLabel: 'Marina Cove',
    accentColor: 0x2cf3ff,
    entranceX: -35.5,
    entranceZ: 115.0,
    outdoorExitYaw: Math.PI * 0.5,
    storefront: {
      wallX: -38.0,
      centerZ: 115.0,
      facingSignX: 1,
      signText: 'MARINA YACHT CLUB',
      subtitle: 'CHARTERS · CAPTAINS LOUNGE · BAR',
      style: 'yacht-club',
    },
    spawnX: 0,
    spawnZ: 8.0,
    spawnYaw: 0,
    exitX: 0,
    exitZ: 9.4,
    rooms: [
      {
        id: 'charter-desk',
        name: 'Harbor Charter & Map Hall',
        shortLabel: 'CHARTER DESK',
        minX: -10,
        maxX: 10,
        minZ: 0,
        maxZ: 10,
        height: 4.6,
        floorColorA: '#9e754a',
        floorColorB: '#8c663f',
        floorMapTint: '#3e3326',
        wallColor: 0xf4f8fc,
        ceilingColor: 0xe6eff6,
        lightColor: 0xfff5e4,
        lightIntensity: 1.5,
        ambientIntensity: 0.92,
        floorRoughness: 0.34,
        floorPbr: 'parquet',
        floorTint: 0xdab68c,
        wallPbr: 'plaster',
        wallTint: 0xf2f7fb,
        wainscotColor: 0x163854,
        crownColor: 0x163854,
        ceilingStyle: 'rafters',
        sconceColor: 0xffe4ad,
      },
      {
        id: 'captains-lounge',
        name: "Captains' Billiard Lounge",
        shortLabel: 'LOUNGE',
        minX: -10,
        maxX: 10,
        minZ: -14,
        maxZ: 0,
        height: 4.6,
        floorColorA: '#6c492d',
        floorColorB: '#5c3c24',
        floorMapTint: '#30251c',
        wallColor: 0x1c354c,
        ceilingColor: 0x243444,
        lightColor: 0xffe2b4,
        lightIntensity: 1.4,
        ambientIntensity: 0.85,
        floorRoughness: 0.38,
        floorPbr: 'parquet',
        floorTint: 0xb68a60,
        wallPbr: 'wood_panel',
        wallTint: 0x456078,
        crownColor: 0xd6a54b,
        ceilingStyle: 'coffered',
        sconceColor: 0xffcf80,
      },
      {
        id: 'deck-bar',
        name: 'Harbor Conservatory Bar',
        shortLabel: 'HARBOR BAR',
        minX: 10,
        maxX: 22,
        minZ: -12,
        maxZ: 4,
        height: 4.8,
        floorColorA: '#dfe7ee',
        floorColorB: '#c8d6e2',
        floorMapTint: '#263a47',
        wallColor: 0xf0f6fa,
        ceilingColor: 0xdff2fa,
        lightColor: 0xdff8ff,
        lightIntensity: 1.5,
        ambientIntensity: 0.92,
        floorRoughness: 0.28,
        floorPbr: 'marble',
        floorTint: 0xeaf4fa,
        wallPbr: 'plaster',
        wallTint: 0xedf5fa,
        wainscotColor: 0x1b5c72,
        crownColor: 0x2cf3ff,
        ceilingStyle: 'skylight',
      },
    ],
    doorways: [
      { axis: 'z', coord: 0, min: -3.0, max: 3.0, height: 3.6, frameColor: 0x163854 },
      { axis: 'x', coord: 10, min: -8.2, max: -3.2, height: 3.6, frameColor: 0x163854, accentNeon: 0x2cf3ff },
    ],
    windows: [
      { axis: 'z', coord: 10, min: -8.2, max: -2.8, sillY: 0.7, topY: 3.5, frameColor: 0x163854, cols: 3 },
      { axis: 'z', coord: 10, min: 2.8, max: 8.2, sillY: 0.7, topY: 3.5, frameColor: 0x163854, cols: 3 },
      { axis: 'x', coord: 22, min: -9.5, max: 1.5, sillY: 0.7, topY: 3.7, frameColor: 0x163854, cols: 5 },
      { axis: 'x', coord: -10, min: -10.5, max: -3.5, sillY: 0.9, topY: 3.4, frameColor: 0x163854, cols: 3 },
    ],
    colliders: [],
    props: [
      // Charter Desk & Map Hall
      { kind: 'boat_helm_console', x: -5.2, z: 3.6, rotY: 0, scale: 1.1 },
      { kind: 'tactical_workbench', x: 5.4, z: 4.0, rotY: -Math.PI * 0.5, scale: 1.0 },
      { kind: 'bronze_shark', x: 0, y: 0.92, z: 4.5, rotY: 0.3, scale: 1.85 },
      { kind: 'console_table', x: 0, z: 4.5, rotY: 0, scale: 1.1 },
      { kind: 'lounge_chair', x: -7.5, z: 7.4, rotY: 0.6, scale: 1.0 },
      { kind: 'lounge_chair', x: 7.5, z: 7.4, rotY: -0.6, scale: 1.0 },
      { kind: 'potted_plant_1', x: -8.8, z: 8.8, scale: 1.25 },
      { kind: 'potted_plant_1', x: 8.8, z: 8.8, scale: 1.25 },
      { kind: 'pendant_lamp', x: -5.0, y: 4.6, z: 4.2, scale: 1.15, hangFromCeiling: true },
      { kind: 'pendant_lamp', x: 5.0, y: 4.6, z: 4.2, scale: 1.15, hangFromCeiling: true },
      // Captains' Billiard Lounge
      { kind: 'pool_table', x: -3.8, z: -7.2, rotY: 0, scale: 1.05 },
      { kind: 'pool_table', x: 3.8, z: -7.2, rotY: 0, scale: 1.05 },
      { kind: 'sofa_luxury', x: 0, z: -12.6, rotY: 0, scale: 1.15 },
      { kind: 'coffee_table', x: 0, z: -10.8, rotY: 0, scale: 1.0 },
      { kind: 'armchair', x: -8.2, z: -11.0, rotY: 0.7, scale: 1.05 },
      { kind: 'armchair', x: 8.2, z: -11.0, rotY: -0.7, scale: 1.05 },
      { kind: 'display_shelves', x: -9.4, z: -6.5, rotY: Math.PI * 0.5, scale: 1.2 },
      { kind: 'chandelier', x: -3.8, y: 4.6, z: -7.2, scale: 0.95, hangFromCeiling: true },
      { kind: 'chandelier', x: 3.8, y: 4.6, z: -7.2, scale: 0.95, hangFromCeiling: true },
      // Harbor Conservatory Bar
      { kind: 'cocktail_bar_set', x: 16.0, z: -9.6, rotY: 0, scale: 1.05 },
      { kind: 'bar_stool', x: 14.2, z: -7.8, scale: 1.05 },
      { kind: 'bar_stool', x: 15.4, z: -7.8, scale: 1.05 },
      { kind: 'bar_stool', x: 16.6, z: -7.8, scale: 1.05 },
      { kind: 'bar_stool', x: 17.8, z: -7.8, scale: 1.05 },
      { kind: 'bistro_table', x: 14.0, z: -1.8, scale: 0.95 },
      { kind: 'dining_chair', x: 12.8, z: -1.8, rotY: Math.PI * 0.5, scale: 1.05 },
      { kind: 'bistro_table', x: 18.6, z: -1.8, scale: 0.95 },
      { kind: 'dining_chair', x: 19.8, z: -1.8, rotY: -Math.PI * 0.5, scale: 1.05 },
      { kind: 'potted_plant_2', x: 20.6, z: 2.6, scale: 1.3 },
      { kind: 'pendant_lamp', x: 16.0, y: 4.8, z: -3.2, scale: 1.2, hangFromCeiling: true },
    ],
    npcs: [
      {
        id: 'marina-vega',
        name: 'Captain Vega',
        role: 'Harbor Master',
        x: -5.2,
        z: 1.8,
        yaw: 0,
        variantIndex: 12,
        lines: [
          'Captain Vega: "Welcome aboard! Port Sol’s cargo slips are just west down Marina Blvd."',
          'Captain Vega: "Need fast passage across the bay? Use our charter dock down on the pier."',
        ],
      },
      {
        id: 'marina-bartender',
        name: 'Mateo',
        role: 'Yacht Club Bartender',
        x: 16.0,
        z: -10.8,
        yaw: 0,
        variantIndex: 5,
        uniform: 'bartender',
        actionCost: 18,
        actionToast: 'Mateo poured you a chilled Key Sol Mojito at the Harbor Bar (-$18)!',
        lines: ['Mateo: "Best rum and sunset views on Marina Cove!"'],
      },
      {
        id: 'marina-sienna',
        name: 'Sienna',
        role: 'Yacht Skipper',
        x: -1.5,
        z: -4.2,
        yaw: -0.4,
        variantIndex: 28,
        lines: ['Sienna: "Rack ’em up! The emerald tables here stay busy until midnight."'],
      },
      {
        id: 'marina-owen',
        name: 'Owen',
        role: 'Charter Broker',
        x: 3.4,
        z: 4.0,
        yaw: Math.PI * 0.5,
        variantIndex: 33,
        lines: ['Owen: "Starlight Key’s new North Bay bridge cut travel time from the marina in half."'],
      },
    ],
  }),

  // ─── 8. SUNSET ARCADE & VINYL LOUNGE (NORTH BEACH — 3-ROOM RETRO HANGOUT) ───
  makeVenue({
    id: 'neon-arcade',
    name: 'Sunset Arcade & Vinyl Lounge',
    districtLabel: 'North Beach',
    accentColor: 0xff2e93,
    entranceX: -4.5,
    entranceZ: -245.0,
    outdoorExitYaw: -Math.PI * 0.5,
    storefront: {
      wallX: -2.0,
      centerZ: -245.0,
      facingSignX: -1,
      signText: 'SUNSET ARCADE',
      subtitle: 'SYNTH GAMES · RETRO DINER · VINYL',
      style: 'retro-arcade',
    },
    spawnX: 0,
    spawnZ: 8.0,
    spawnYaw: 0,
    exitX: 0,
    exitZ: 9.4,
    rooms: [
      {
        id: 'arcade-floor',
        name: 'Neon Synthwave Arcade Floor',
        shortLabel: 'ARCADE',
        minX: -11,
        maxX: 11,
        minZ: -2,
        maxZ: 10,
        height: 4.8,
        floorColorA: '#131026',
        floorColorB: '#1c1638',
        floorMapTint: '#1b1436',
        wallColor: 0x16122c,
        ceilingColor: 0x0c0a1a,
        lightColor: 0xff62b8,
        lightIntensity: 1.35,
        ambientIntensity: 0.68,
        floorRoughness: 0.25,
        floorMetalness: 0.2,
        floorPbr: 'concrete',
        floorTint: 0x262044,
        wallPbr: 'concrete',
        wallTint: 0x1c1634,
        crownColor: 0xff2e93,
        ceilingStyle: 'neon-cove',
        sconceColor: 0x2cf3ff,
      },
      {
        id: 'retro-diner',
        name: 'Pastel Coastal Retro Diner',
        shortLabel: 'DINER',
        minX: -10,
        maxX: 10,
        minZ: -16,
        maxZ: -2,
        height: 4.4,
        floorColorA: '#f2f2f6',
        floorColorB: '#222632',
        floorMapTint: '#2b3842',
        wallColor: 0xdff8f4,
        ceilingColor: 0xf4f8fa,
        lightColor: 0xfff0d4,
        lightIntensity: 1.5,
        ambientIntensity: 0.92,
        floorRoughness: 0.24,
        floorPbr: 'tile_white',
        floorTint: 0xeef4f8,
        wallPbr: 'plaster',
        wallTint: 0xdaf7f2,
        wainscotColor: 0x14a8a4,
        crownColor: 0xff5e8e,
        ceilingStyle: 'neon-cove',
      },
      {
        id: 'vinyl-lounge',
        name: 'Hi-Fi Vinyl Listening Lounge',
        shortLabel: 'VINYL LOUNGE',
        minX: 11,
        maxX: 23,
        minZ: -10,
        maxZ: 6,
        height: 4.4,
        floorColorA: '#68452a',
        floorColorB: '#5a3a22',
        floorMapTint: '#3b2b1e',
        wallColor: 0x5c3624,
        ceilingColor: 0x261a14,
        lightColor: 0xffcc88,
        lightIntensity: 1.3,
        ambientIntensity: 0.78,
        floorRoughness: 0.44,
        floorPbr: 'parquet',
        floorTint: 0xc29368,
        wallPbr: 'brick',
        wallTint: 0xb87458,
        crownColor: 0xffcf5c,
        ceilingStyle: 'rafters',
        sconceColor: 0xffb347,
      },
    ],
    doorways: [
      { axis: 'z', coord: -2, min: -3.2, max: 3.2, height: 3.6, frameColor: 0x18142c, accentNeon: 0x2cf3ff },
      { axis: 'x', coord: 11, min: -3.0, max: 3.0, height: 3.5, frameColor: 0x3b2416, accentNeon: 0xffcf5c },
    ],
    windows: [
      { axis: 'z', coord: 10, min: -8.5, max: -2.8, sillY: 0.65, topY: 3.6, frameColor: 0x18142c, cols: 3 },
      { axis: 'z', coord: 10, min: 2.8, max: 8.5, sillY: 0.65, topY: 3.6, frameColor: 0x18142c, cols: 3 },
      { axis: 'x', coord: -10, min: -12.5, max: -5.5, sillY: 0.85, topY: 3.3, frameColor: 0x14a8a4, cols: 3 },
      { axis: 'x', coord: 23, min: -6.5, max: 2.5, sillY: 0.9, topY: 3.4, frameColor: 0x3b2416, cols: 4 },
    ],
    colliders: [],
    props: [
      // Neon Arcade Floor
      { kind: 'arcade_cabinet', x: -9.8, z: 6.2, rotY: Math.PI * 0.5, scale: 1.05 },
      { kind: 'arcade_cabinet', x: -9.8, z: 4.4, rotY: Math.PI * 0.5, scale: 1.05 },
      { kind: 'arcade_cabinet', x: -9.8, z: 2.6, rotY: Math.PI * 0.5, scale: 1.05 },
      { kind: 'arcade_cabinet', x: -9.8, z: 0.8, rotY: Math.PI * 0.5, scale: 1.05 },
      { kind: 'arcade_cabinet', x: -5.2, z: -0.9, rotY: 0, scale: 1.05 },
      { kind: 'arcade_cabinet', x: 5.2, z: -0.9, rotY: 0, scale: 1.05 },
      { kind: 'arcade_cabinet', x: 7.4, z: -0.9, rotY: 0, scale: 1.05 },
      { kind: 'arcade_cabinet', x: 9.6, z: 6.2, rotY: -Math.PI * 0.5, scale: 1.05 },
      { kind: 'pool_table', x: -3.2, z: 4.2, rotY: Math.PI * 0.5, scale: 0.95 },
      { kind: 'neon_palm_sign', x: 4.8, z: 5.4, rotY: -0.4, scale: 1.05 },
      { kind: 'potted_plant_2', x: 9.4, z: 8.6, scale: 1.15 },
      { kind: 'pendant_lamp', x: -3.2, y: 4.8, z: 4.2, scale: 1.2, hangFromCeiling: true },
      { kind: 'pendant_lamp', x: 4.5, y: 4.8, z: 4.2, scale: 1.2, hangFromCeiling: true },
      // Retro Diner
      { kind: 'diner_booth', x: -7.4, z: -5.4, rotY: Math.PI * 0.5, scale: 1.0 },
      { kind: 'diner_booth', x: -7.4, z: -9.4, rotY: Math.PI * 0.5, scale: 1.0 },
      { kind: 'diner_booth', x: -7.4, z: -13.4, rotY: Math.PI * 0.5, scale: 1.0 },
      { kind: 'cocktail_bar_set', x: 5.4, z: -12.6, rotY: 0, scale: 1.0 },
      { kind: 'espresso_machine', x: 4.4, y: 1.12, z: -12.6, rotY: 0, scale: 1.0 },
      { kind: 'pastry_display_case', x: 7.6, z: -9.0, rotY: -Math.PI * 0.5, scale: 1.0 },
      { kind: 'bar_stool', x: 3.6, z: -10.6, scale: 1.05 },
      { kind: 'bar_stool', x: 4.8, z: -10.6, scale: 1.05 },
      { kind: 'bar_stool', x: 6.0, z: -10.6, scale: 1.05 },
      { kind: 'bar_stool', x: 7.2, z: -10.6, scale: 1.05 },
      { kind: 'pendant_lamp', x: -5.0, y: 4.4, z: -9.4, scale: 1.15, hangFromCeiling: true },
      { kind: 'pendant_lamp', x: 5.4, y: 4.4, z: -9.4, scale: 1.15, hangFromCeiling: true },
      // Hi-Fi Vinyl Listening Lounge
      { kind: 'record_turntable_rack', x: 17.0, z: -8.6, rotY: 0, scale: 1.1 },
      { kind: 'record_turntable_rack', x: 17.0, z: 4.6, rotY: Math.PI, scale: 1.1 },
      { kind: 'sofa_club', x: 17.0, z: -2.0, rotY: Math.PI, scale: 1.25 },
      { kind: 'coffee_table', x: 17.0, z: -4.0, rotY: 0, scale: 1.0 },
      { kind: 'boombox', x: 17.0, y: 0.44, z: -4.0, rotY: 0, scale: 1.15 },
      { kind: 'lounge_chair', x: 20.8, z: -2.0, rotY: -Math.PI * 0.5, scale: 1.05 },
      { kind: 'potted_plant_1', x: 21.6, z: 4.4, scale: 1.2 },
      { kind: 'pendant_lamp', x: 17.0, y: 4.4, z: -2.0, scale: 1.2, hangFromCeiling: true },
    ],
    npcs: [
      {
        id: 'arcade-zane',
        name: 'Zane',
        role: 'Arcade Owner',
        x: 6.8,
        z: 2.5,
        yaw: -Math.PI * 0.5,
        variantIndex: 13,
        actionCost: 5,
        actionToast: 'Zane dropped $5 in tokens into Outrun Sol — new arcade high score (-$5)!',
        lines: ['Zane: "Original 1986 CRT cabinets — beat the high score or grab a shake in the diner!"'],
      },
      {
        id: 'arcade-rosa',
        name: 'Rosa',
        role: 'Diner Chef',
        x: 5.4,
        z: -14.2,
        yaw: 0,
        variantIndex: 21,
        actionCost: 14,
        actionToast: 'Rosa slid over a Sunset Vanilla Shake & Cuban Burger (-$14)!',
        lines: ['Rosa: "Hot off the flat-top! Sit in any turquoise booth."'],
      },
      {
        id: 'arcade-echo',
        name: 'DJ Echo',
        role: 'Vinyl Curator',
        x: 15.2,
        z: -6.8,
        yaw: 0.3,
        variantIndex: 30,
        lines: [
          'DJ Echo: "Spinning rare coastal synthwave dubplates all night in the Vinyl Lounge."',
          'DJ Echo: "Club Neon always sends couriers over here before midnight sets."',
        ],
      },
      {
        id: 'arcade-toby',
        name: 'Toby',
        role: 'High-Score Hunter',
        x: -7.8,
        z: 4.4,
        yaw: -Math.PI * 0.5,
        variantIndex: 38,
        lines: ['Toby: "One more quarter and I’m taking the #1 spot on the leaderboard!"'],
      },
    ],
  }),

  // ─── 9. KEY SOL VILLA SAFEHOUSE (KEY SOL ISLAND — 3-ROOM LUXURY SAFEHOUSE) ──
  makeVenue({
    id: 'keysol-safehouse',
    name: 'Key Sol Villa Safehouse',
    districtLabel: 'Key Sol',
    accentColor: 0x3ce8f5,
    entranceX: 273.5,
    entranceZ: -222.0,
    outdoorExitYaw: -Math.PI * 0.5,
    storefront: {
      wallX: 276.0,
      centerZ: -222.0,
      facingSignX: -1,
      signText: 'KEY SOL VILLA',
      subtitle: 'PRIVATE SAFEHOUSE · OPS DEN · SUITE',
      style: 'luxury-villa',
    },
    spawnX: 0,
    spawnZ: 7.2,
    spawnYaw: 0,
    exitX: 0,
    exitZ: 8.5,
    rooms: [
      {
        id: 'villa-living',
        name: 'Oceanview Villa Salon',
        shortLabel: 'SALON',
        minX: -8,
        maxX: 8,
        minZ: -1,
        maxZ: 9,
        height: 4.8,
        floorColorA: '#f2ece2',
        floorColorB: '#e6dfd4',
        floorMapTint: '#3e3c38',
        wallColor: 0xfbf8f2,
        ceilingColor: 0xf6f3ed,
        lightColor: 0xfff5e4,
        lightIntensity: 1.5,
        ambientIntensity: 0.95,
        floorRoughness: 0.2,
        floorPbr: 'marble',
        floorTint: 0xfaf5ee,
        wallPbr: 'plaster',
        wallTint: 0xfcf8f2,
        crownColor: 0x3ce8f5,
        ceilingStyle: 'coffered',
        sconceColor: 0xffe4b8,
      },
      {
        id: 'ops-den',
        name: 'Private Ops Planning Den',
        shortLabel: 'OPS DEN',
        minX: -8,
        maxX: 8,
        minZ: -13,
        maxZ: -1,
        height: 4.4,
        floorColorA: '#232834',
        floorColorB: '#2a303e',
        floorMapTint: '#1f2533',
        wallColor: 0x262d3c,
        ceilingColor: 0x161a24,
        lightColor: 0x9cf4ff,
        lightIntensity: 1.35,
        ambientIntensity: 0.72,
        floorRoughness: 0.35,
        floorPbr: 'concrete',
        floorTint: 0x5c6678,
        wallPbr: 'wood_panel',
        wallTint: 0x3f4c62,
        crownColor: 0x3ce8f5,
        ceilingStyle: 'gallery-track',
      },
      {
        id: 'master-suite',
        name: 'Key Sol Master Suite',
        shortLabel: 'MASTER SUITE',
        minX: 8,
        maxX: 18,
        minZ: -11,
        maxZ: 3,
        height: 4.6,
        floorColorA: '#c69e74',
        floorColorB: '#b89066',
        floorMapTint: '#3e3328',
        wallColor: 0xf7eee2,
        ceilingColor: 0xfaf6f0,
        lightColor: 0xffe8c6,
        lightIntensity: 1.45,
        ambientIntensity: 0.9,
        floorRoughness: 0.36,
        floorPbr: 'parquet',
        floorTint: 0xdcb992,
        wallPbr: 'plaster',
        wallTint: 0xf8efe4,
        wainscotColor: 0x4c3626,
        crownColor: 0xd6a54b,
        ceilingStyle: 'coffered',
        sconceColor: 0xffd79e,
      },
    ],
    doorways: [
      { axis: 'z', coord: -1, min: -2.6, max: 2.6, height: 3.5, frameColor: 0x1f2533, accentNeon: 0x3ce8f5 },
      { axis: 'x', coord: 8, min: -7.2, max: -2.8, height: 3.4, frameColor: 0x4c3626 },
    ],
    windows: [
      { axis: 'z', coord: 9, min: -6.8, max: -2.6, sillY: 0.5, topY: 3.8, frameColor: 0x1e2530, cols: 3 },
      { axis: 'z', coord: 9, min: 2.6, max: 6.8, sillY: 0.5, topY: 3.8, frameColor: 0x1e2530, cols: 3 },
      { axis: 'x', coord: 18, min: -8.5, max: 0.5, sillY: 0.5, topY: 3.7, frameColor: 0x4c3626, cols: 4 },
      { axis: 'x', coord: -8, min: -9.5, max: -3.5, sillY: 0.85, topY: 3.4, frameColor: 0x1e2530, cols: 3 },
    ],
    colliders: [],
    props: [
      // Oceanview Salon
      { kind: 'sofa_luxury', x: -4.8, z: 3.8, rotY: Math.PI * 0.5, scale: 1.05 },
      { kind: 'coffee_table', x: -2.8, z: 3.8, rotY: 0, scale: 1.05 },
      { kind: 'lounge_chair', x: -2.8, z: 6.2, rotY: Math.PI, scale: 1.0 },
      { kind: 'grand_piano', x: 4.8, z: 4.2, rotY: -Math.PI * 0.4, scale: 0.9 },
      { kind: 'art_deco_fountain', x: 0, z: 2.8, scale: 0.58 },
      { kind: 'potted_plant_1', x: -6.8, z: 7.8, scale: 1.25 },
      { kind: 'potted_plant_1', x: 6.8, z: 7.8, scale: 1.25 },
      { kind: 'chandelier', x: 0, y: 4.8, z: 3.8, scale: 1.15, hangFromCeiling: true },
      // Private Ops Planning Den
      { kind: 'tactical_workbench', x: 0, z: -7.2, rotY: 0, scale: 1.15 },
      { kind: 'cash_stash_briefcase', x: 0.4, y: 1.04, z: -7.2, rotY: -0.25, scale: 1.25 },
      { kind: 'bank_vault_door', x: 0, z: -12.3, rotY: 0, scale: 0.86 },
      { kind: 'record_turntable_rack', x: -6.6, z: -6.5, rotY: Math.PI * 0.5, scale: 1.0 },
      { kind: 'pool_table', x: 4.8, z: -7.0, rotY: 0, scale: 0.92 },
      { kind: 'metal_shelves', x: -6.8, z: -11.4, rotY: 0, scale: 0.95 },
      { kind: 'sofa_club', x: -4.2, z: -3.2, rotY: 0, scale: 1.1 },
      { kind: 'pendant_lamp', x: 0, y: 4.4, z: -7.2, scale: 1.25, hangFromCeiling: true },
      { kind: 'pendant_lamp', x: 4.8, y: 4.4, z: -7.0, scale: 1.1, hangFromCeiling: true },
      // Master Coastal Suite
      { kind: 'bed_suite', x: 14.8, z: -4.2, rotY: -Math.PI * 0.5, scale: 1.15 },
      { kind: 'hotel_tv_minibar', x: 9.2, z: -4.2, rotY: Math.PI * 0.5, scale: 1.05 },
      { kind: 'hotel_soaking_tub', x: 15.6, z: -9.2, rotY: 0, scale: 1.0 },
      { kind: 'hotel_vanity_sink', x: 11.4, z: -10.2, rotY: 0, scale: 0.95 },
      { kind: 'armchair', x: 15.2, z: 0.8, rotY: -Math.PI * 0.75, scale: 1.0 },
      { kind: 'bistro_table', x: 13.4, z: 1.2, scale: 0.85 },
      { kind: 'ornate_mirror', x: 17.85, y: 1.65, z: -0.5, rotY: -Math.PI * 0.5, scale: 1.1 },
      { kind: 'potted_plant_2', x: 9.2, z: 1.6, scale: 1.2 },
      { kind: 'chandelier', x: 13.0, y: 4.6, z: -4.2, scale: 1.0, hangFromCeiling: true },
    ],
    npcs: [
      {
        id: 'safehouse-mina',
        name: 'Mina',
        role: 'Safehouse Manager',
        x: -3.2,
        z: 1.2,
        yaw: 0,
        variantIndex: 15,
        lines: [
          'Mina: "Welcome home to Key Sol Villa! Stepping in here lays low from any city heat and auto-saves your progress."',
          'Mina: "Your ops blueprint table and secure safe are all set up in the den."',
        ],
      },
      {
        id: 'safehouse-kieran',
        name: 'Kieran',
        role: 'Ops Tech Specialist',
        x: -1.8,
        z: -5.4,
        yaw: 0.4,
        variantIndex: 22,
        lines: [
          'Kieran: "Scanner feeds across all 18 Sol Coast districts are green."',
          'Kieran: "Whenever Valeria or Captain Vega drops a contract, we track it right on this table."',
        ],
      },
      {
        id: 'safehouse-tomas',
        name: 'Tomas',
        role: 'Private Chef',
        x: 3.2,
        z: 6.4,
        yaw: -0.5,
        variantIndex: 25,
        uniform: 'waiter',
        lines: ['Tomas: "Fresh espresso and chilled fruit on the terrace whenever you finish a run."'],
      },
      {
        id: 'safehouse-victor',
        name: 'Victor',
        role: 'Estate Security',
        x: 6.2,
        z: 0.5,
        yaw: -Math.PI * 0.5,
        variantIndex: 6,
        uniform: 'security',
        lines: ['Victor: "Causeway cameras are clear. No patrol cruisers followed you onto Key Sol."'],
      },
    ],
  }),

  // ─── 10. BAYVIEW SKY LOUNGE & BOUTIQUE (BAYVIEW HEIGHTS — 3-ROOM HIGH-ROLLER VENUE) ──
  makeVenue({
    id: 'bayview-penthouse',
    name: 'Bayview Sky Lounge & Boutique',
    districtLabel: 'Bayview Heights',
    accentColor: 0xffcf5c,
    entranceX: -35.5,
    entranceZ: -605.0,
    outdoorExitYaw: Math.PI * 0.5,
    storefront: {
      wallX: -38.0,
      centerZ: -605.0,
      facingSignX: 1,
      signText: 'BAYVIEW SKY LOUNGE',
      subtitle: 'LUXURY BOUTIQUE · COCKTAIL TERRACE · VIP',
      style: 'sky-lounge',
    },
    spawnX: 0,
    spawnZ: 8.0,
    spawnYaw: 0,
    exitX: 0,
    exitZ: 9.4,
    rooms: [
      {
        id: 'boutique',
        name: 'Luxury Watch & Jewelry Boutique',
        shortLabel: 'BOUTIQUE',
        minX: -10,
        maxX: 10,
        minZ: 0,
        maxZ: 10,
        height: 5.0,
        floorColorA: '#181b24',
        floorColorB: '#222633',
        floorMapTint: '#1f2330',
        wallColor: 0xf4eee4,
        ceilingColor: 0x161922,
        lightColor: 0xffecc4,
        lightIntensity: 1.5,
        ambientIntensity: 0.88,
        floorRoughness: 0.14,
        floorMetalness: 0.15,
        floorPbr: 'marble',
        floorTint: 0x424858,
        wallPbr: 'marble',
        wallTint: 0xf2ece2,
        crownColor: 0xffcf5c,
        ceilingStyle: 'coffered',
        sconceColor: 0xffd780,
      },
      {
        id: 'sky-lounge',
        name: 'Panoramic Cocktail Terrace',
        shortLabel: 'SKY LOUNGE',
        minX: -11,
        maxX: 11,
        minZ: -14,
        maxZ: 0,
        height: 5.4,
        floorColorA: '#2a2234',
        floorColorB: '#332940',
        floorMapTint: '#2b2038',
        wallColor: 0x20192b,
        ceilingColor: 0x120f1c,
        lightColor: 0xffd596,
        lightIntensity: 1.4,
        ambientIntensity: 0.78,
        floorRoughness: 0.22,
        floorMetalness: 0.16,
        floorPbr: 'marble',
        floorTint: 0x524864,
        wallPbr: 'wood_panel',
        wallTint: 0x3e324c,
        crownColor: 0xffcf5c,
        ceilingStyle: 'neon-cove',
        sconceColor: 0xffcf5c,
      },
      {
        id: 'vip-vault',
        name: 'High-Roller Private Backroom',
        shortLabel: 'VIP BACKROOM',
        minX: -21,
        maxX: -11,
        minZ: -12,
        maxZ: 4,
        height: 4.6,
        floorColorA: '#543522',
        floorColorB: '#482d1c',
        floorMapTint: '#362319',
        wallColor: 0x2a1d19,
        ceilingColor: 0x181110,
        lightColor: 0xffd288,
        lightIntensity: 1.35,
        ambientIntensity: 0.76,
        floorRoughness: 0.36,
        floorPbr: 'parquet',
        floorTint: 0xa87d56,
        wallPbr: 'wood_panel',
        wallTint: 0x563928,
        crownColor: 0xd6a54b,
        ceilingStyle: 'coffered',
        sconceColor: 0xffbe64,
      },
    ],
    doorways: [
      { axis: 'z', coord: 0, min: -3.2, max: 3.2, height: 3.8, frameColor: 0xd6a54b, accentNeon: 0xffcf5c },
      { axis: 'x', coord: -11, min: -7.4, max: -2.6, height: 3.6, frameColor: 0xd6a54b },
    ],
    windows: [
      { axis: 'z', coord: 10, min: -8.2, max: -2.8, sillY: 0.5, topY: 3.9, frameColor: 0xd6a54b, cols: 3 },
      { axis: 'z', coord: 10, min: 2.8, max: 8.2, sillY: 0.5, topY: 3.9, frameColor: 0xd6a54b, cols: 3 },
      { axis: 'x', coord: 11, min: -11.0, max: -2.5, sillY: 0.45, topY: 4.2, frameColor: 0xd6a54b, cols: 4 },
      { axis: 'z', coord: -14, min: -7.5, max: 7.5, sillY: 0.45, topY: 4.2, frameColor: 0xd6a54b, cols: 6 },
    ],
    colliders: [],
    props: [
      // Luxury Watch & Art Boutique
      { kind: 'display_pedestal_glass', x: -5.4, z: 5.0, scale: 1.1 },
      { kind: 'display_pedestal_glass', x: -2.2, z: 3.6, scale: 1.1 },
      { kind: 'display_pedestal_glass', x: 2.2, z: 3.6, scale: 1.1 },
      { kind: 'display_pedestal_glass', x: 5.4, z: 5.0, scale: 1.1 },
      { kind: 'console_table', x: -8.2, z: 2.2, rotY: Math.PI * 0.5, scale: 1.2 },
      { kind: 'console_table', x: 8.2, z: 2.2, rotY: -Math.PI * 0.5, scale: 1.2 },
      { kind: 'ornate_mirror', x: -9.85, y: 1.75, z: 5.0, rotY: Math.PI * 0.5, scale: 1.25 },
      { kind: 'ornate_mirror', x: 9.85, y: 1.75, z: 5.0, rotY: -Math.PI * 0.5, scale: 1.25 },
      { kind: 'potted_plant_1', x: -8.6, z: 8.6, scale: 1.3 },
      { kind: 'potted_plant_1', x: 8.6, z: 8.6, scale: 1.3 },
      { kind: 'chandelier', x: 0, y: 5.0, z: 5.0, scale: 1.3, hangFromCeiling: true },
      // Panoramic Cocktail Terrace
      { kind: 'cocktail_bar_set', x: 6.4, z: -10.8, rotY: -Math.PI * 0.25, scale: 1.1 },
      { kind: 'bar_stool', x: 4.4, z: -9.2, scale: 1.05 },
      { kind: 'bar_stool', x: 5.5, z: -8.2, scale: 1.05 },
      { kind: 'bar_stool', x: 6.6, z: -7.2, scale: 1.05 },
      { kind: 'grand_piano', x: -5.8, z: -10.2, rotY: Math.PI * 0.35, scale: 0.95 },
      { kind: 'art_deco_fountain', x: 0, z: -6.8, scale: 0.65 },
      { kind: 'sofa_luxury', x: -7.6, z: -3.2, rotY: Math.PI * 0.5, scale: 1.05 },
      { kind: 'coffee_table', x: -5.6, z: -3.2, rotY: 0, scale: 1.0 },
      { kind: 'lounge_chair', x: 6.8, z: -3.2, rotY: -Math.PI * 0.5, scale: 1.05 },
      { kind: 'bistro_table', x: 4.8, z: -3.2, scale: 0.9 },
      { kind: 'chandelier', x: 0, y: 5.4, z: -6.8, scale: 1.35, hangFromCeiling: true },
      // High-Roller VIP Backroom
      { kind: 'tactical_workbench', x: -16.0, z: -6.2, rotY: 0, scale: 1.15 },
      { kind: 'cash_stash_briefcase', x: -15.6, y: 1.04, z: -6.2, rotY: 0.3, scale: 1.2 },
      { kind: 'sofa_luxury', x: -16.0, z: 1.8, rotY: Math.PI, scale: 1.1 },
      { kind: 'armchair', x: -19.2, z: -3.8, rotY: Math.PI * 0.5, scale: 1.05 },
      { kind: 'armchair', x: -19.2, z: -8.6, rotY: Math.PI * 0.5, scale: 1.05 },
      { kind: 'cabinet', x: -16.0, z: -11.1, rotY: 0, scale: 1.1 },
      { kind: 'potted_plant_2', x: -19.6, z: 2.6, scale: 1.25 },
      { kind: 'chandelier', x: -16.0, y: 4.6, z: -5.2, scale: 1.05, hangFromCeiling: true },
    ],
    npcs: [
      {
        id: 'bayview-valeria',
        name: 'Valeria',
        role: 'High-Roller Fixer',
        x: -14.0,
        z: -4.2,
        yaw: Math.PI * 0.25,
        variantIndex: 18,
        lines: [
          'Valeria: "Bayview Heights sits above the whole city — best place to plan a score."',
          'Valeria: "When you are ready for the Biscayne Reserve Vault Job, look for my beacon out front."',
        ],
      },
      {
        id: 'bayview-celeste',
        name: 'Celeste',
        role: 'Boutique Director',
        x: 0,
        z: 1.6,
        yaw: 0,
        variantIndex: 26,
        uniform: 'concierge',
        lines: ['Celeste: "Rare Swiss chronographs and Art Deco jewelry — straight from our private vault."'],
      },
      {
        id: 'bayview-julian',
        name: 'Julian',
        role: 'Sky Lounge Mixologist',
        x: 7.4,
        z: -11.4,
        yaw: -Math.PI * 0.25,
        variantIndex: 9,
        uniform: 'bartender',
        actionCost: 30,
        actionToast: 'Julian served a Gold-Leaf Sol Sunset Cocktail (-$30)!',
        lines: ['Julian: "Top shelf only up here in Bayview Heights."'],
      },
      {
        id: 'bayview-dante',
        name: 'Dante',
        role: 'VIP Security',
        x: -9.2,
        z: -5.0,
        yaw: Math.PI * 0.5,
        variantIndex: 7,
        uniform: 'security',
        lines: ['Dante: "Valeria’s expecting you in the VIP Backroom. Keep it discreet."'],
      },
    ],
  }),

  // ─── 11. THE EMERALD ROYALE CASINO (EMERALD CAY — 3-ROOM LUXURY CASINO RESORT) ──
  makeVenue({
    id: 'emerald-casino',
    name: 'The Emerald Royale Casino',
    districtLabel: 'Emerald Cay',
    accentColor: 0x46f7b4,
    entranceX: 483.5,
    entranceZ: -200.0,
    outdoorExitYaw: -Math.PI * 0.5,
    storefront: {
      wallX: 486.0,
      centerZ: -200.0,
      facingSignX: -1,
      signText: 'EMERALD ROYALE',
      subtitle: 'ROULETTE · SLOTS · HIGH-LIMIT SALON',
      style: 'grand-casino',
    },
    spawnX: 0,
    spawnZ: 8.0,
    spawnYaw: 0,
    exitX: 0,
    exitZ: 9.4,
    rooms: [
      {
        id: 'casino-floor',
        name: 'Grand Roulette & Slot Floor',
        shortLabel: 'CASINO FLOOR',
        minX: -12,
        maxX: 12,
        minZ: -2,
        maxZ: 10,
        height: 5.6,
        floorColorA: '#0b2b24',
        floorColorB: '#0f382f',
        floorMapTint: '#12382f',
        wallColor: 0x102822,
        ceilingColor: 0x0a1c18,
        lightColor: 0xffe4a8,
        lightIntensity: 1.55,
        ambientIntensity: 0.85,
        floorRoughness: 0.35,
        floorPbr: 'marble',
        floorTint: 0x1e5c4c,
        wallPbr: 'wood_panel',
        wallTint: 0x26483e,
        crownColor: 0xd6a54b,
        ceilingStyle: 'coffered',
        sconceColor: 0xffcf5c,
      },
      {
        id: 'high-limit',
        name: 'High-Limit Velvet Salon',
        shortLabel: 'HIGH LIMIT',
        minX: -12,
        maxX: 12,
        minZ: -18,
        maxZ: -2,
        height: 5.4,
        floorColorA: '#2a1222',
        floorColorB: '#36182c',
        floorMapTint: '#36162b',
        wallColor: 0x241020,
        ceilingColor: 0x160a14,
        lightColor: 0xffd288,
        lightIntensity: 1.45,
        ambientIntensity: 0.78,
        floorRoughness: 0.42,
        floorPbr: 'parquet',
        floorTint: 0x7d3c52,
        wallPbr: 'wood_panel',
        wallTint: 0x4c2438,
        crownColor: 0xffcf5c,
        ceilingStyle: 'neon-cove',
        sconceColor: 0xffcf5c,
      },
      {
        id: 'cashier-cage',
        name: 'Emerald Reserve Cashier Cage',
        shortLabel: 'CASHIER CAGE',
        minX: 12,
        maxX: 22,
        minZ: -16,
        maxZ: 0,
        height: 4.8,
        floorColorA: '#1d242e',
        floorColorB: '#26303d',
        floorMapTint: '#1f2836',
        wallColor: 0x2a3442,
        ceilingColor: 0x161c24,
        lightColor: 0xaef8e0,
        lightIntensity: 1.4,
        ambientIntensity: 0.75,
        floorRoughness: 0.25,
        floorMetalness: 0.3,
        floorPbr: 'marble',
        floorTint: 0x5c6b78,
        wallPbr: 'concrete',
        wallTint: 0x4c5868,
        crownColor: 0x46f7b4,
        ceilingStyle: 'gallery-track',
      },
    ],
    doorways: [
      { axis: 'z', coord: -2, min: -3.2, max: 3.2, height: 3.8, frameColor: 0xd6a54b, accentNeon: 0x46f7b4 },
      { axis: 'x', coord: 12, min: -10.0, max: -5.0, height: 3.6, frameColor: 0xd6a54b, accentNeon: 0xffcf5c },
    ],
    windows: [
      { axis: 'z', coord: 10, min: -9.5, max: -3.0, sillY: 0.6, topY: 4.0, frameColor: 0xd6a54b, cols: 3 },
      { axis: 'z', coord: 10, min: 3.0, max: 9.5, sillY: 0.6, topY: 4.0, frameColor: 0xd6a54b, cols: 3 },
      { axis: 'x', coord: -12, min: -14.0, max: -5.5, sillY: 0.7, topY: 4.0, frameColor: 0xd6a54b, cols: 4 },
    ],
    colliders: [],
    props: [
      // Casino Floor
      { kind: 'casino_roulette_table', x: -5.2, z: 3.8, rotY: 0, scale: 1.05 },
      { kind: 'casino_roulette_table', x: 5.2, z: 3.8, rotY: 0, scale: 1.05 },
      { kind: 'casino_slot_machine', x: -10.8, z: 6.4, rotY: Math.PI * 0.5, scale: 1.05 },
      { kind: 'casino_slot_machine', x: -10.8, z: 4.8, rotY: Math.PI * 0.5, scale: 1.05 },
      { kind: 'casino_slot_machine', x: -10.8, z: 3.2, rotY: Math.PI * 0.5, scale: 1.05 },
      { kind: 'casino_slot_machine', x: -10.8, z: 1.6, rotY: Math.PI * 0.5, scale: 1.05 },
      { kind: 'casino_slot_machine', x: 10.8, z: 6.4, rotY: -Math.PI * 0.5, scale: 1.05 },
      { kind: 'casino_slot_machine', x: 10.8, z: 4.8, rotY: -Math.PI * 0.5, scale: 1.05 },
      { kind: 'casino_slot_machine', x: 10.8, z: 3.2, rotY: -Math.PI * 0.5, scale: 1.05 },
      { kind: 'casino_slot_machine', x: 10.8, z: 1.6, rotY: -Math.PI * 0.5, scale: 1.05 },
      { kind: 'art_deco_fountain', x: 0, z: 3.5, scale: 0.62 },
      { kind: 'potted_plant_1', x: -9.8, z: 8.6, scale: 1.3 },
      { kind: 'potted_plant_1', x: 9.8, z: 8.6, scale: 1.3 },
      { kind: 'chandelier', x: -5.2, y: 5.6, z: 3.8, scale: 1.15, hangFromCeiling: true },
      { kind: 'chandelier', x: 5.2, y: 5.6, z: 3.8, scale: 1.15, hangFromCeiling: true },
      // High-Limit Velvet Salon
      { kind: 'casino_roulette_table', x: -4.2, z: -10.0, rotY: Math.PI * 0.5, scale: 1.1 },
      { kind: 'pool_table', x: 4.2, z: -10.0, rotY: 0, scale: 1.05 },
      { kind: 'cocktail_bar_set', x: 0, z: -16.4, rotY: 0, scale: 1.05 },
      { kind: 'bar_stool', x: -1.6, z: -14.6, scale: 1.05 },
      { kind: 'bar_stool', x: 0, z: -14.6, scale: 1.05 },
      { kind: 'bar_stool', x: 1.6, z: -14.6, scale: 1.05 },
      { kind: 'sofa_luxury', x: -9.4, z: -12.0, rotY: Math.PI * 0.5, scale: 1.05 },
      { kind: 'display_pedestal_glass', x: 9.2, z: -14.6, scale: 1.1 },
      { kind: 'chandelier', x: 0, y: 5.4, z: -10.0, scale: 1.35, hangFromCeiling: true },
      // Cashier Cage & Reserve Vault
      { kind: 'bank_vault_door', x: 17.0, z: -15.0, rotY: 0, scale: 1.05 },
      { kind: 'atm_terminal', x: 13.6, z: -1.4, rotY: Math.PI, scale: 1.05 },
      { kind: 'atm_terminal', x: 15.8, z: -1.4, rotY: Math.PI, scale: 1.05 },
      { kind: 'tactical_workbench', x: 19.6, z: -7.5, rotY: -Math.PI * 0.5, scale: 1.0 },
      { kind: 'cash_stash_briefcase', x: 19.6, y: 0.96, z: -7.5, rotY: 0.2, scale: 1.2 },
      { kind: 'pendant_lamp', x: 17.0, y: 4.8, z: -8.0, scale: 1.25, hangFromCeiling: true },
    ],
    npcs: [
      {
        id: 'casino-camila',
        name: 'Camila',
        role: 'Head Roulette Croupier',
        x: -5.2,
        z: 1.8,
        yaw: 0,
        variantIndex: 14,
        uniform: 'concierge',
        lines: ['Camila: "Place your chips on red, black, or Emerald Zero — spin the wheel for $100!"'],
      },
      {
        id: 'casino-lorenzo',
        name: 'Lorenzo',
        role: 'Pit Boss',
        x: 0,
        z: -6.2,
        yaw: 0,
        variantIndex: 19,
        uniform: 'security',
        lines: ['Lorenzo: "High-limit velvet salon is invitation only — keep it classy."'],
      },
      {
        id: 'casino-niko',
        name: 'Niko',
        role: 'Salon Bartender',
        x: 0,
        z: -17.2,
        yaw: 0,
        variantIndex: 5,
        uniform: 'bartender',
        actionCost: 25,
        actionToast: 'Niko poured an Emerald Cay Vintage Champagne (-$25)!',
        lines: ['Niko: "Winner’s toast is always cold at the High-Limit Bar."'],
      },
      {
        id: 'casino-sloane',
        name: 'Sloane',
        role: 'Vault Cashier',
        x: 16.8,
        z: -11.6,
        yaw: 0,
        variantIndex: 28,
        uniform: 'concierge',
        lines: ['Sloane: "All high-roller chip redemptions clear through the Emerald Reserve Cage."'],
      },
    ],
  }),

  // ─── 12. SOL COAST METRO PRECINCT (BISCAYNE CIVIC — 3-ROOM HEADQUARTERS) ────
  makeVenue({
    id: 'sol-precinct',
    name: 'Sol Coast Metro Precinct',
    districtLabel: 'Biscayne Civic & Medical',
    accentColor: 0x51779e,
    entranceX: -215.5,
    entranceZ: -155.0,
    outdoorExitYaw: Math.PI * 0.5,
    storefront: {
      wallX: -218.0,
      centerZ: -155.0,
      facingSignX: 1,
      signText: 'SOL COAST POLICE',
      subtitle: 'METRO PRECINCT · PUBLIC ENTRANCE',
      style: 'metro-precinct',
    },
    spawnX: 0,
    spawnZ: 8.0,
    spawnYaw: 0,
    exitX: 0,
    exitZ: 9.4,
    rooms: [
      {
        id: 'desk-lobby',
        name: 'Precinct Front Desk',
        shortLabel: 'FRONT DESK',
        minX: -10,
        maxX: 10,
        minZ: 0,
        maxZ: 10,
        height: 4.8,
        floorColorA: '#cfd6e0',
        floorColorB: '#bfc8d4',
        floorMapTint: '#363f4c',
        wallColor: 0xe6ebf2,
        ceilingColor: 0x26303d,
        lightColor: 0xf0f7ff,
        lightIntensity: 1.5,
        ambientIntensity: 0.9,
        floorRoughness: 0.28,
        floorPbr: 'marble',
        floorTint: 0xd4dce6,
        wallPbr: 'plaster',
        wallTint: 0xe8edf4,
        wainscotColor: 0x1a2c44,
        crownColor: 0x3d5a76,
        ceilingStyle: 'gallery-track',
      },
      {
        id: 'dispatch-ops',
        name: 'Dispatch & Radio Operations',
        shortLabel: 'DISPATCH',
        minX: -10,
        maxX: 10,
        minZ: -14,
        maxZ: 0,
        height: 4.6,
        floorColorA: '#1d2430',
        floorColorB: '#252e3d',
        floorMapTint: '#1a2230',
        wallColor: 0x1e2838,
        ceilingColor: 0x121822,
        lightColor: 0xb6ecff,
        lightIntensity: 1.35,
        ambientIntensity: 0.72,
        floorRoughness: 0.38,
        floorPbr: 'concrete',
        floorTint: 0x4f5a6c,
        wallPbr: 'concrete',
        wallTint: 0x38455a,
        crownColor: 0x36536e,
        ceilingStyle: 'trusses',
      },
      {
        id: 'holding-cells',
        name: 'Booking & Holding',
        shortLabel: 'HOLDING',
        minX: 10,
        maxX: 20,
        minZ: -12,
        maxZ: 4,
        height: 4.4,
        floorColorA: '#3a404a',
        floorColorB: '#444b57',
        floorMapTint: '#2b303a',
        wallColor: 0xcfd6de,
        ceilingColor: 0x2a3038,
        lightColor: 0xeef4fa,
        lightIntensity: 1.4,
        ambientIntensity: 0.82,
        floorRoughness: 0.45,
        floorPbr: 'concrete',
        floorTint: 0x767e8a,
        wallPbr: 'tile_white',
        wallTint: 0xdbe2ea,
        crownColor: 0x3b4452,
        ceilingStyle: 'gallery-track',
      },
    ],
    doorways: [
      { axis: 'z', coord: 0, min: -3.0, max: 3.0, height: 3.5, frameColor: 0x1a2c44, accentNeon: 0x51779e },
      { axis: 'x', coord: 10, min: -7.5, max: -2.5, height: 3.4, frameColor: 0x26303d },
    ],
    windows: [
      { axis: 'z', coord: 10, min: -8.2, max: -2.8, sillY: 0.7, topY: 3.6, frameColor: 0x1a2c44, cols: 3 },
      { axis: 'z', coord: 10, min: 2.8, max: 8.2, sillY: 0.7, topY: 3.6, frameColor: 0x1a2c44, cols: 3 },
      { axis: 'x', coord: -10, min: -10.5, max: -3.5, sillY: 0.9, topY: 3.4, frameColor: 0x1a2c44, cols: 3 },
    ],
    colliders: [],
    props: [
      // Front Desk Lobby: duty counter, public waiting benches, records/forms shelving
      { kind: 'police_dispatch_desk', x: 0, z: 3.6, rotY: 0, scale: 1.0 },
      { kind: 'dining_chair', x: -1.7, z: 5.4, rotY: Math.PI, scale: 1.05 },
      { kind: 'dining_chair', x: 1.7, z: 5.4, rotY: Math.PI, scale: 1.05 },
      { kind: 'gallery_bench', x: -6.8, z: 6.4, rotY: Math.PI * 0.5, scale: 1.2 },
      { kind: 'gallery_bench', x: 6.8, z: 6.4, rotY: -Math.PI * 0.5, scale: 1.2 },
      { kind: 'prop_trash_bin', x: -8.6, z: 1.4, rotY: 0, scale: 1.0 },
      { kind: 'metal_shelves', x: 8.8, z: 2.5, rotY: -Math.PI * 0.5, scale: 1.0 },
      { kind: 'cabinet', x: -8.8, z: 5.2, rotY: Math.PI * 0.5, scale: 1.0 },
      { kind: 'potted_plant_1', x: -8.8, z: 8.8, scale: 1.2 },
      { kind: 'pendant_lamp', x: -4.5, y: 4.8, z: 5.0, scale: 1.2, hangFromCeiling: true },
      { kind: 'pendant_lamp', x: 4.5, y: 4.8, z: 5.0, scale: 1.2, hangFromCeiling: true },
      // Dispatch & Radio Operations: console desks, radio bench, evidence shelving
      { kind: 'police_dispatch_desk', x: 0, z: -11.2, rotY: 0, scale: 1.1 },
      { kind: 'police_dispatch_desk', x: -6.2, z: -5.8, rotY: Math.PI * 0.5, scale: 0.92 },
      { kind: 'police_dispatch_desk', x: 6.2, z: -5.8, rotY: -Math.PI * 0.5, scale: 0.92 },
      { kind: 'tactical_workbench', x: 0, z: -6.4, rotY: 0, scale: 1.05 },
      { kind: 'metal_shelves', x: -8.8, z: -12.6, rotY: 0, scale: 1.0 },
      { kind: 'metal_shelves', x: 8.8, z: -12.6, rotY: 0, scale: 1.0 },
      { kind: 'dining_chair', x: 0, z: -9.4, rotY: Math.PI, scale: 1.05 },
      { kind: 'dining_chair', x: -6.2, z: -7.7, rotY: Math.PI, scale: 1.05 },
      { kind: 'dining_chair', x: 6.2, z: -7.7, rotY: Math.PI, scale: 1.05 },
      { kind: 'pendant_lamp', x: 0, y: 4.6, z: -7.5, scale: 1.3, hangFromCeiling: true },
      // Booking & Holding: barred cells, steel bench inside, booking counter & property cabinet
      { kind: 'holding_cell_bars', x: 16.2, z: -9.8, rotY: 0, scale: 1.0 },
      { kind: 'holding_cell_bars', x: 16.2, z: -4.2, rotY: 0, scale: 1.0 },
      { kind: 'holding_cell_bars', x: 16.2, z: 1.6, rotY: 0, scale: 1.0 },
      { kind: 'gallery_bench', x: 18.4, z: -7.0, rotY: Math.PI * 0.5, scale: 1.15 },
      { kind: 'cabinet', x: 11.4, z: 2.2, rotY: Math.PI * 0.5, scale: 1.1 },
      { kind: 'cabinet', x: 11.4, z: -10.8, rotY: Math.PI * 0.5, scale: 1.0 },
      { kind: 'pendant_lamp', x: 15.0, y: 4.4, z: -4.2, scale: 1.2, hangFromCeiling: true },
      { kind: 'pendant_lamp', x: 15.0, y: 4.4, z: 1.4, scale: 1.1, hangFromCeiling: true },
    ],
    npcs: [
      {
        id: 'precinct-morales',
        name: 'Detective Morales',
        role: 'Metro Investigations',
        x: -2.0,
        z: -5.4,
        yaw: 0.4,
        variantIndex: 10,
        uniform: 'police',
        lines: [
          'Detective Morales: "Our dispatch grid watches all 3 causeways and the Airfield runway."',
          'Detective Morales: "Keep your record clean — or help us track down missing evidence."',
        ],
      },
      {
        id: 'precinct-harper',
        name: 'Sgt. Harper',
        role: 'Tactical Dispatch',
        x: 0,
        z: -9.8,
        yaw: Math.PI,
        variantIndex: 23,
        uniform: 'police',
        lines: ['Sgt. Harper: "All patrol sectors quiet across Ocean Drive and Key Sol."'],
      },
      {
        id: 'precinct-vance',
        name: 'Officer Vance',
        role: 'Front Desk',
        x: 0,
        z: 2.15,
        yaw: 0,
        variantIndex: 16,
        uniform: 'police',
        lines: ['Officer Vance: "Welcome to Sol Coast Metro Precinct. Need to file a report?"'],
      },
      {
        id: 'precinct-reyes',
        name: 'Guard Reyes',
        role: 'Holding Wing',
        x: 12.6,
        z: -4.2,
        yaw: Math.PI * 0.5,
        variantIndex: 32,
        uniform: 'police',
        lines: ['Guard Reyes: "All cells clear on tonight’s shift."'],
      },
    ],
  }),

  // ─── 13. BISCAYNE COASTAL MEDICAL CENTER (BISCAYNE CIVIC — 3-ROOM CLINIC) ────
  makeVenue({
    id: 'biscayne-med',
    name: 'Biscayne Coastal Medical Center',
    districtLabel: 'Biscayne Civic & Medical',
    accentColor: 0x1ea8c6,
    entranceX: -215.5,
    entranceZ: -65.0,
    outdoorExitYaw: Math.PI * 0.5,
    storefront: {
      wallX: -218.0,
      centerZ: -65.0,
      facingSignX: 1,
      signText: 'BISCAYNE MEDICAL',
      subtitle: 'URGENT CARE · TRAUMA WING · PHARMACY',
      style: 'medical-center',
    },
    spawnX: 0,
    spawnZ: 8.0,
    spawnYaw: 0,
    exitX: 0,
    exitZ: 9.4,
    rooms: [
      {
        id: 'er-reception',
        name: 'Coastal Medical Reception',
        shortLabel: 'RECEPTION',
        minX: -10,
        maxX: 10,
        minZ: 0,
        maxZ: 10,
        height: 4.6,
        floorColorA: '#eef4f8',
        floorColorB: '#e0ecf4',
        floorMapTint: '#364b54',
        wallColor: 0xf7fbfe,
        ceilingColor: 0xf0f6fa,
        lightColor: 0xf4fcff,
        lightIntensity: 1.55,
        ambientIntensity: 0.95,
        floorRoughness: 0.2,
        floorPbr: 'tile_white',
        floorTint: 0xf2f8fc,
        wallPbr: 'plaster',
        wallTint: 0xf6fbfe,
        wainscotColor: 0x1ea8c6,
        crownColor: 0x1ea8c6,
        ceilingStyle: 'gallery-track',
      },
      {
        id: 'trauma-wing',
        name: 'Coastal Trauma & Exam Wing',
        shortLabel: 'EXAM WING',
        minX: -10,
        maxX: 10,
        minZ: -14,
        maxZ: 0,
        height: 4.4,
        floorColorA: '#e8f1f5',
        floorColorB: '#dce8ee',
        floorMapTint: '#2f454e',
        wallColor: 0xf2f8fb,
        ceilingColor: 0xebf3f7,
        lightColor: 0xf2ffff,
        lightIntensity: 1.55,
        ambientIntensity: 0.92,
        floorRoughness: 0.22,
        floorPbr: 'tile_white',
        floorTint: 0xeef6fa,
        wallPbr: 'tile_white',
        wallTint: 0xf5fafc,
        crownColor: 0x46f7b4,
        ceilingStyle: 'gallery-track',
      },
      {
        id: 'pharmacy-lab',
        name: 'Wellness Pharmacy & Lab',
        shortLabel: 'PHARMACY',
        minX: 10,
        maxX: 20,
        minZ: -12,
        maxZ: 4,
        height: 4.4,
        floorColorA: '#e4eef2',
        floorColorB: '#d8e6ec',
        floorMapTint: '#2b4048',
        wallColor: 0xf4f9fc,
        ceilingColor: 0xeaf2f6,
        lightColor: 0xf0fffb,
        lightIntensity: 1.5,
        ambientIntensity: 0.9,
        floorRoughness: 0.24,
        floorPbr: 'marble',
        floorTint: 0xedf6fa,
        wallPbr: 'plaster',
        wallTint: 0xf4f9fc,
        crownColor: 0x1ea8c6,
        ceilingStyle: 'skylight',
      },
    ],
    doorways: [
      { axis: 'z', coord: 0, min: -3.2, max: 3.2, height: 3.5, frameColor: 0x1ea8c6, accentNeon: 0x46f7b4 },
      { axis: 'x', coord: 10, min: -7.5, max: -2.5, height: 3.4, frameColor: 0x1ea8c6 },
    ],
    windows: [
      { axis: 'z', coord: 10, min: -8.2, max: -2.8, sillY: 0.65, topY: 3.5, frameColor: 0x1ea8c6, cols: 3 },
      { axis: 'z', coord: 10, min: 2.8, max: 8.2, sillY: 0.65, topY: 3.5, frameColor: 0x1ea8c6, cols: 3 },
      { axis: 'x', coord: 20, min: -8.5, max: 0.5, sillY: 0.8, topY: 3.4, frameColor: 0x1ea8c6, cols: 4 },
    ],
    colliders: [],
    props: [
      // Reception
      { kind: 'hotel_reception_desk', x: 0, z: 3.4, rotY: 0, scale: 0.92 },
      { kind: 'sofa_luxury', x: -6.8, z: 6.2, rotY: Math.PI * 0.5, scale: 0.95 },
      { kind: 'sofa_luxury', x: 6.8, z: 6.2, rotY: -Math.PI * 0.5, scale: 0.95 },
      { kind: 'coffee_table', x: -4.8, z: 6.2, rotY: 0, scale: 0.95 },
      { kind: 'coffee_table', x: 4.8, z: 6.2, rotY: 0, scale: 0.95 },
      { kind: 'potted_plant_1', x: -8.8, z: 8.8, scale: 1.25 },
      { kind: 'potted_plant_1', x: 8.8, z: 8.8, scale: 1.25 },
      { kind: 'pendant_lamp', x: -4.5, y: 4.6, z: 5.0, scale: 1.15, hangFromCeiling: true },
      { kind: 'pendant_lamp', x: 4.5, y: 4.6, z: 5.0, scale: 1.15, hangFromCeiling: true },
      // Trauma & Exam Wing
      { kind: 'hospital_exam_bed', x: -6.4, z: -4.6, rotY: Math.PI * 0.5, scale: 1.05 },
      { kind: 'hospital_exam_bed', x: -6.4, z: -10.2, rotY: Math.PI * 0.5, scale: 1.05 },
      { kind: 'hospital_exam_bed', x: 6.4, z: -4.6, rotY: -Math.PI * 0.5, scale: 1.05 },
      { kind: 'hospital_exam_bed', x: 6.4, z: -10.2, rotY: -Math.PI * 0.5, scale: 1.05 },
      { kind: 'medical_monitor_cart', x: -4.2, z: -3.2, rotY: 0.4, scale: 1.05 },
      { kind: 'medical_monitor_cart', x: -4.2, z: -8.8, rotY: 0.4, scale: 1.05 },
      { kind: 'medical_monitor_cart', x: 4.2, z: -3.2, rotY: -0.4, scale: 1.05 },
      { kind: 'medical_monitor_cart', x: 4.2, z: -8.8, rotY: -0.4, scale: 1.05 },
      { kind: 'cabinet', x: 0, z: -13.1, rotY: 0, scale: 1.15 },
      { kind: 'pendant_lamp', x: -5.0, y: 4.4, z: -7.4, scale: 1.2, hangFromCeiling: true },
      { kind: 'pendant_lamp', x: 5.0, y: 4.4, z: -7.4, scale: 1.2, hangFromCeiling: true },
      // Pharmacy & Lab
      { kind: 'display_shelves', x: 18.8, z: -8.5, rotY: -Math.PI * 0.5, scale: 1.2 },
      { kind: 'display_shelves', x: 18.8, z: -3.5, rotY: -Math.PI * 0.5, scale: 1.2 },
      { kind: 'display_shelves', x: 18.8, z: 1.2, rotY: -Math.PI * 0.5, scale: 1.2 },
      { kind: 'tactical_workbench', x: 15.0, z: -10.4, rotY: 0, scale: 0.95 },
      { kind: 'medical_monitor_cart', x: 13.5, z: 1.6, rotY: Math.PI, scale: 1.0 },
      { kind: 'potted_plant_2', x: 11.4, z: 2.6, scale: 1.2 },
      { kind: 'pendant_lamp', x: 15.0, y: 4.4, z: -4.0, scale: 1.2, hangFromCeiling: true },
    ],
    npcs: [
      {
        id: 'med-drlin',
        name: 'Dr. Lin',
        role: 'Chief Coastal Physician',
        x: 0,
        z: -6.8,
        yaw: 0,
        variantIndex: 11,
        uniform: 'waiter',
        lines: ['Dr. Lin: "Need a coastal electrolyte IV & stamina boost? Talk to me anytime ($35)!"'],
      },
      {
        id: 'med-clara',
        name: 'Nurse Clara',
        role: 'Triage Lead',
        x: 0,
        z: 1.8,
        yaw: 0,
        variantIndex: 24,
        lines: ['Nurse Clara: "Biscayne Coastal Medical is open 24/7 right beside Metro Precinct."'],
      },
      {
        id: 'med-sam',
        name: 'Sam',
        role: 'Pharmacist',
        x: 15.2,
        z: -6.2,
        yaw: -Math.PI * 0.5,
        variantIndex: 29,
        lines: ['Sam: "Fresh vitamin drips and coastal recovery tonics stocked in the lab."'],
      },
      {
        id: 'med-devon',
        name: 'EMT Marco',
        role: 'Paramedic',
        x: -3.2,
        z: -11.4,
        yaw: 0.5,
        variantIndex: 35,
        lines: ['EMT Marco: "Easy on those Ocean Drive stunt ramps — we see plenty of wild landings!"'],
      },
    ],
  }),

  // ─── 14. SOL BEACH IRON & SURF CLUB (OCEAN DRIVE — 3-ROOM FITNESS & SURF) ───
  makeVenue({
    id: 'ocean-gym',
    name: 'Sol Beach Iron & Surf Club',
    districtLabel: 'Ocean Drive',
    accentColor: 0xff5e8e,
    entranceX: 124.5,
    entranceZ: 115.0,
    outdoorExitYaw: Math.PI * 0.5,
    storefront: {
      wallX: 122.0,
      centerZ: 115.0,
      facingSignX: 1,
      signText: 'SOL BEACH IRON',
      subtitle: 'SURF SHOP · GYM · RECOVERY BAR',
      style: 'surf-gym',
    },
    spawnX: 0,
    spawnZ: 8.0,
    spawnYaw: 0,
    exitX: 0,
    exitZ: 9.4,
    rooms: [
      {
        id: 'surf-shop',
        name: 'Ocean Drive Surf Pro Shop',
        shortLabel: 'SURF SHOP',
        minX: -10,
        maxX: 10,
        minZ: 0,
        maxZ: 10,
        height: 4.6,
        floorColorA: '#e6caa4',
        floorColorB: '#d8ba92',
        floorMapTint: '#4a3d2e',
        wallColor: 0xfff5e8,
        ceilingColor: 0xdff6fa,
        lightColor: 0xfff2d6,
        lightIntensity: 1.55,
        ambientIntensity: 0.94,
        floorRoughness: 0.45,
        floorPbr: 'parquet',
        floorTint: 0xeed4b2,
        wallPbr: 'plaster',
        wallTint: 0xfff4e6,
        wainscotColor: 0x22c8d8,
        crownColor: 0xff5e8e,
        ceilingStyle: 'rafters',
      },
      {
        id: 'iron-floor',
        name: 'Main Iron & Cardio Gym Floor',
        shortLabel: 'IRON GYM',
        minX: -10,
        maxX: 10,
        minZ: -14,
        maxZ: 0,
        height: 4.8,
        floorColorA: '#1d2028',
        floorColorB: '#252933',
        floorMapTint: '#20242e',
        wallColor: 0x2c3240,
        ceilingColor: 0x161922,
        lightColor: 0xe6f8ff,
        lightIntensity: 1.5,
        ambientIntensity: 0.82,
        floorRoughness: 0.72,
        floorPbr: 'concrete',
        floorTint: 0x3b404c,
        wallPbr: 'brick',
        wallTint: 0x5c6472,
        crownColor: 0x2cf3ff,
        ceilingStyle: 'trusses',
      },
      {
        id: 'recovery-bar',
        name: 'Tropical Smoothie & Recovery Bar',
        shortLabel: 'JUICE BAR',
        minX: 10,
        maxX: 20,
        minZ: -12,
        maxZ: 4,
        height: 4.4,
        floorColorA: '#f2e8d6',
        floorColorB: '#e6d8c0',
        floorMapTint: '#3e3a32',
        wallColor: 0xfef5ea,
        ceilingColor: 0xddf4f8,
        lightColor: 0xffefd2,
        lightIntensity: 1.5,
        ambientIntensity: 0.92,
        floorRoughness: 0.35,
        floorPbr: 'terracotta',
        floorTint: 0xf4e8d4,
        wallPbr: 'plaster',
        wallTint: 0xfff6ec,
        wainscotColor: 0xff5e8e,
        crownColor: 0x46f7b4,
        ceilingStyle: 'skylight',
      },
    ],
    doorways: [
      { axis: 'z', coord: 0, min: -3.2, max: 3.2, height: 3.6, frameColor: 0x22c8d8, accentNeon: 0xff5e8e },
      { axis: 'x', coord: 10, min: -7.5, max: -2.5, height: 3.4, frameColor: 0xff5e8e },
    ],
    windows: [
      { axis: 'z', coord: 10, min: -8.2, max: -2.8, sillY: 0.55, topY: 3.5, frameColor: 0x22c8d8, cols: 3 },
      { axis: 'z', coord: 10, min: 2.8, max: 8.2, sillY: 0.55, topY: 3.5, frameColor: 0x22c8d8, cols: 3 },
      { axis: 'x', coord: 20, min: -8.5, max: 0.5, sillY: 0.65, topY: 3.5, frameColor: 0xff5e8e, cols: 4 },
    ],
    colliders: [],
    props: [
      // Surf Pro Shop
      { kind: 'surfboard_rack', x: -7.2, z: 5.2, rotY: Math.PI * 0.5, scale: 1.1 },
      { kind: 'surfboard_rack', x: -7.2, z: 2.2, rotY: Math.PI * 0.5, scale: 1.1 },
      { kind: 'surfboard_rack', x: 7.2, z: 5.2, rotY: -Math.PI * 0.5, scale: 1.1 },
      { kind: 'surfboard_rack', x: 7.2, z: 2.2, rotY: -Math.PI * 0.5, scale: 1.1 },
      { kind: 'neon_palm_sign', x: 0, z: 1.2, rotY: 0, scale: 1.0 },
      { kind: 'potted_plant_1', x: -8.8, z: 8.8, scale: 1.2 },
      { kind: 'potted_plant_1', x: 8.8, z: 8.8, scale: 1.2 },
      { kind: 'pendant_lamp', x: -4.2, y: 4.6, z: 5.0, scale: 1.15, hangFromCeiling: true },
      { kind: 'pendant_lamp', x: 4.2, y: 4.6, z: 5.0, scale: 1.15, hangFromCeiling: true },
      // Iron & Cardio Floor
      { kind: 'gym_weight_bench', x: -6.2, z: -4.2, rotY: 0, scale: 1.05 },
      { kind: 'gym_weight_bench', x: -6.2, z: -9.8, rotY: 0, scale: 1.05 },
      { kind: 'gym_weight_bench', x: 0, z: -10.8, rotY: 0, scale: 1.05 },
      { kind: 'gym_weight_bench', x: 6.2, z: -10.8, rotY: 0, scale: 1.05 },
      { kind: 'gym_treadmill', x: 6.6, z: -2.8, rotY: -Math.PI * 0.5, scale: 1.05 },
      { kind: 'gym_treadmill', x: 6.6, z: -5.4, rotY: -Math.PI * 0.5, scale: 1.05 },
      { kind: 'gym_treadmill', x: 6.6, z: -8.0, rotY: -Math.PI * 0.5, scale: 1.05 },
      { kind: 'gym_treadmill', x: -1.4, z: -4.0, rotY: Math.PI, scale: 1.05 },
      { kind: 'boombox', x: -8.8, z: -12.6, rotY: 0.6, scale: 1.25 },
      { kind: 'pendant_lamp', x: -4.8, y: 4.8, z: -7.2, scale: 1.25, hangFromCeiling: true },
      { kind: 'pendant_lamp', x: 4.8, y: 4.8, z: -7.2, scale: 1.25, hangFromCeiling: true },
      // Tropical Smoothie & Recovery Bar
      { kind: 'cocktail_bar_set', x: 15.2, z: -9.8, rotY: 0, scale: 0.95 },
      { kind: 'bar_stool', x: 13.6, z: -8.0, scale: 1.05 },
      { kind: 'bar_stool', x: 15.0, z: -8.0, scale: 1.05 },
      { kind: 'bar_stool', x: 16.4, z: -8.0, scale: 1.05 },
      { kind: 'lounge_chair', x: 13.2, z: 1.2, rotY: 0.5, scale: 1.0 },
      { kind: 'lounge_chair', x: 17.4, z: 1.2, rotY: -0.5, scale: 1.0 },
      { kind: 'bistro_table', x: 15.3, z: 1.2, scale: 0.85 },
      { kind: 'potted_plant_2', x: 18.8, z: 2.6, scale: 1.25 },
      { kind: 'pendant_lamp', x: 15.2, y: 4.4, z: -3.6, scale: 1.2, hangFromCeiling: true },
    ],
    npcs: [
      {
        id: 'gym-darius',
        name: 'Coach Darius',
        role: 'Head Strength Trainer',
        x: -2.4,
        z: -7.4,
        yaw: 0.3,
        variantIndex: 9,
        lines: ['Coach Darius: "Hit a quick set with me ($20) for a 40-second Sprint Turbo boost across Sol Beach!"'],
      },
      {
        id: 'gym-kai',
        name: 'Kai',
        role: 'Master Surf Shaper',
        x: -3.2,
        z: 4.8,
        yaw: Math.PI * 0.5,
        variantIndex: 17,
        lines: ['Kai: "Clean swell rolling onto Sol Beach right across Ocean Drive today."'],
      },
      {
        id: 'gym-lola',
        name: 'Lola',
        role: 'Smoothie Barista',
        x: 15.2,
        z: -11.0,
        yaw: 0,
        variantIndex: 25,
        actionCost: 12,
        actionToast: 'Lola blended a Sol Mango-Acai Protein Smoothie (-$12)!',
        lines: ['Lola: "Fuel up before you hit the boardwalk run!"'],
      },
      {
        id: 'gym-maya',
        name: 'Maya',
        role: 'Triathlete',
        x: 3.4,
        z: -5.4,
        yaw: Math.PI * 0.5,
        variantIndex: 31,
        lines: ['Maya: "Treadmills overlooking Ocean Drive — nowhere better to train."'],
      },
    ],
  }),

  // ─── 15. STARLIGHT SOUND & CINEMA STUDIO (STARLIGHT KEY — 3-ROOM MEDIA HQ) ──
  makeVenue({
    id: 'starlight-studio',
    name: 'Starlight Sound & Cinema Studio',
    districtLabel: 'Starlight Key',
    accentColor: 0xff70a6,
    entranceX: 273.5,
    entranceZ: -405.0,
    outdoorExitYaw: -Math.PI * 0.5,
    storefront: {
      wallX: 276.0,
      centerZ: -405.0,
      facingSignX: -1,
      signText: 'STARLIGHT STUDIOS',
      subtitle: 'RECORDING · MIXING · PRIVATE CINEMA',
      style: 'sound-studio',
    },
    spawnX: 0,
    spawnZ: 8.0,
    spawnYaw: 0,
    exitX: 0,
    exitZ: 9.4,
    rooms: [
      {
        id: 'studio-lobby',
        name: 'Art Deco Cinema Lobby',
        shortLabel: 'LOBBY',
        minX: -10,
        maxX: 10,
        minZ: 0,
        maxZ: 10,
        height: 4.8,
        floorColorA: '#261830',
        floorColorB: '#322040',
        floorMapTint: '#2b1b38',
        wallColor: 0x20152a,
        ceilingColor: 0x120c18,
        lightColor: 0xffd2a8,
        lightIntensity: 1.45,
        ambientIntensity: 0.8,
        floorRoughness: 0.3,
        floorPbr: 'marble',
        floorTint: 0x523864,
        wallPbr: 'wood_panel',
        wallTint: 0x422a52,
        crownColor: 0xffcf5c,
        ceilingStyle: 'neon-cove',
        sconceColor: 0xff70a6,
      },
      {
        id: 'mixing-room',
        name: 'Starlight Mastering & Recording Live Room',
        shortLabel: 'MIXING ROOM',
        minX: -10,
        maxX: 10,
        minZ: -14,
        maxZ: 0,
        height: 5.0,
        floorColorA: '#5c3c24',
        floorColorB: '#4e321e',
        floorMapTint: '#362418',
        wallColor: 0x241c24,
        ceilingColor: 0x141016,
        lightColor: 0xffc6e0,
        lightIntensity: 1.35,
        ambientIntensity: 0.74,
        floorRoughness: 0.36,
        floorPbr: 'parquet',
        floorTint: 0xb68458,
        wallPbr: 'wood_panel',
        wallTint: 0x4a3438,
        crownColor: 0xff70a6,
        ceilingStyle: 'rafters',
        sconceColor: 0x2cf3ff,
      },
      {
        id: 'screening-room',
        name: 'Private 35mm Screening Theater',
        shortLabel: 'CINEMA',
        minX: -20,
        maxX: -10,
        minZ: -12,
        maxZ: 2,
        height: 4.8,
        floorColorA: '#361220',
        floorColorB: '#2a0e18',
        floorMapTint: '#30101c',
        wallColor: 0x260f18,
        ceilingColor: 0x10080c,
        lightColor: 0xffcf96,
        lightIntensity: 1.15,
        ambientIntensity: 0.58,
        floorRoughness: 0.6,
        floorPbr: 'parquet',
        floorTint: 0x6a2838,
        wallPbr: 'plaster',
        wallTint: 0x481c2c,
        crownColor: 0xffcf5c,
        ceilingStyle: 'neon-cove',
      },
    ],
    doorways: [
      { axis: 'z', coord: 0, min: -3.0, max: 3.0, height: 3.6, frameColor: 0xd6a54b, accentNeon: 0xff70a6 },
      { axis: 'x', coord: -10, min: -7.5, max: -2.5, height: 3.5, frameColor: 0xd6a54b, accentNeon: 0xffcf5c },
    ],
    windows: [
      { axis: 'z', coord: 10, min: -8.2, max: -2.8, sillY: 0.65, topY: 3.6, frameColor: 0xd6a54b, cols: 3 },
      { axis: 'z', coord: 10, min: 2.8, max: 8.2, sillY: 0.65, topY: 3.6, frameColor: 0xd6a54b, cols: 3 },
      { axis: 'x', coord: 10, min: -10.5, max: -3.5, sillY: 0.85, topY: 3.6, frameColor: 0xd6a54b, cols: 3 },
    ],
    colliders: [],
    props: [
      // Lobby
      { kind: 'hotel_reception_desk', x: 5.2, z: 3.4, rotY: -Math.PI * 0.5, scale: 0.9 },
      { kind: 'neon_sculpture_arch', x: -5.4, z: 4.2, scale: 0.9 },
      { kind: 'sofa_club', x: 0, z: 4.5, rotY: 0, scale: 1.25 },
      { kind: 'coffee_table', x: 0, z: 6.2, rotY: 0, scale: 1.0 },
      { kind: 'potted_plant_1', x: -8.8, z: 8.8, scale: 1.25 },
      { kind: 'potted_plant_1', x: 8.8, z: 8.8, scale: 1.25 },
      { kind: 'chandelier', x: 0, y: 4.8, z: 4.8, scale: 1.15, hangFromCeiling: true },
      // Mixing & Live Recording Room
      { kind: 'recording_mixing_desk', x: 0, z: -5.2, rotY: 0, scale: 1.15 },
      { kind: 'recording_mixing_desk', x: -6.4, z: -11.4, rotY: Math.PI * 0.5, scale: 0.95 },
      { kind: 'grand_piano', x: 5.6, z: -9.8, rotY: -Math.PI * 0.35, scale: 0.95 },
      { kind: 'record_turntable_rack', x: 0, z: -12.8, rotY: 0, scale: 1.1 },
      { kind: 'record_turntable_rack', x: 8.6, z: -4.8, rotY: -Math.PI * 0.5, scale: 1.0 },
      { kind: 'stage_lights', x: 6.8, z: -12.2, rotY: -0.6, scale: 0.8 },
      { kind: 'boombox', x: -6.4, z: -3.2, rotY: 0.4, scale: 1.2 },
      { kind: 'pendant_lamp', x: 0, y: 5.0, z: -6.8, scale: 1.25, hangFromCeiling: true },
      { kind: 'pendant_lamp', x: 5.6, y: 5.0, z: -9.8, scale: 1.15, hangFromCeiling: true },
      // Private 35mm Screening Theater
      { kind: 'cinema_projector_rig', x: -15.0, z: 0.6, rotY: Math.PI, scale: 1.1 },
      { kind: 'cinema_projector_rig', x: -12.2, z: 0.6, rotY: Math.PI, scale: 0.95 },
      { kind: 'sofa_club', x: -15.0, z: -3.2, rotY: Math.PI, scale: 1.4 },
      { kind: 'sofa_club', x: -15.0, z: -6.0, rotY: Math.PI, scale: 1.4 },
      { kind: 'sofa_club', x: -15.0, z: -8.8, rotY: Math.PI, scale: 1.4 },
      { kind: 'lounge_chair', x: -18.4, z: -4.6, rotY: Math.PI * 0.75, scale: 1.0 },
      { kind: 'lounge_chair', x: -18.4, z: -7.4, rotY: Math.PI * 0.75, scale: 1.0 },
      { kind: 'potted_plant_2', x: -18.8, z: 0.8, scale: 1.15 },
      { kind: 'pendant_lamp', x: -15.0, y: 4.8, z: -5.8, scale: 1.2, hangFromCeiling: true },
    ],
    npcs: [
      {
        id: 'studio-nova',
        name: 'Producer Nova',
        role: 'Executive Producer',
        x: 0,
        z: -3.4,
        yaw: 0,
        variantIndex: 18,
        lines: [
          'Producer Nova: "Welcome to Starlight Studios! We cut Sol Coast’s biggest synth records right on this 32-channel board."',
          'Producer Nova: "If you want high-stakes island contracts, check our studio beacon out front."',
        ],
      },
      {
        id: 'studio-rami',
        name: 'Rami',
        role: 'Mastering Engineer',
        x: -4.2,
        z: -10.8,
        yaw: Math.PI * 0.5,
        variantIndex: 27,
        lines: ['Rami: "Analog tape warmth plus crisp ocean acoustics — pure gold."'],
      },
      {
        id: 'studio-jules',
        name: 'Jules',
        role: '35mm Projectionist',
        x: -13.6,
        z: -0.8,
        yaw: 0.4,
        variantIndex: 34,
        lines: ['Jules: "Tonight’s private screening starts at midnight."'],
      },
      {
        id: 'studio-aria',
        name: 'Aria',
        role: 'Lead Vocalist',
        x: 4.2,
        z: -7.8,
        yaw: -0.4,
        variantIndex: 41,
        lines: ['Aria: "Love crossing North Bay Causeway at sunset before a session."'],
      },
    ],
  }),

  // ─── 16. SOL AIRFIELD PRIVATE HANGAR LOUNGE (SOL AIRFIELD — 3-ROOM AVIATION HQ) ──
  makeVenue({
    id: 'port-hangar',
    name: 'Sol Airfield Private Hangar',
    districtLabel: 'Sol Coast Airfield',
    accentColor: 0xffcf5c,
    entranceX: -814.5,
    entranceZ: -380.0,
    outdoorExitYaw: -Math.PI * 0.5,
    storefront: {
      wallX: -812.0,
      centerZ: -380.0,
      facingSignX: -1,
      signText: 'SOL AIRFIELD HANGAR',
      subtitle: 'EXECUTIVE CHARTER · FLIGHT OPS · BAY',
      style: 'aviation-hangar',
    },
    spawnX: 0,
    spawnZ: 8.0,
    spawnYaw: 0,
    exitX: 0,
    exitZ: 9.4,
    rooms: [
      {
        id: 'charter-lounge',
        name: 'Executive Aviation Charter Lounge',
        shortLabel: 'CHARTER',
        minX: -10,
        maxX: 10,
        minZ: 0,
        maxZ: 10,
        height: 4.8,
        floorColorA: '#2a303b',
        floorColorB: '#343b48',
        floorMapTint: '#2b3240',
        wallColor: 0xeaeef4,
        ceilingColor: 0x1b2029,
        lightColor: 0xfff3dc,
        lightIntensity: 1.5,
        ambientIntensity: 0.88,
        floorRoughness: 0.28,
        floorPbr: 'marble',
        floorTint: 0x8a95a6,
        wallPbr: 'plaster',
        wallTint: 0xe6ecf2,
        wainscotColor: 0x202733,
        crownColor: 0xffcf5c,
        ceilingStyle: 'trusses',
      },
      {
        id: 'flight-ops',
        name: 'Tactical Flight Operations & Radar',
        shortLabel: 'FLIGHT OPS',
        minX: -10,
        maxX: 10,
        minZ: -14,
        maxZ: 0,
        height: 5.2,
        floorColorA: '#1d222b',
        floorColorB: '#262c38',
        floorMapTint: '#1f2632',
        wallColor: 0x242b38,
        ceilingColor: 0x141820,
        lightColor: 0xd4f4ff,
        lightIntensity: 1.45,
        ambientIntensity: 0.78,
        floorRoughness: 0.42,
        floorPbr: 'concrete',
        floorTint: 0x5c6472,
        wallPbr: 'concrete',
        wallTint: 0x424c5c,
        crownColor: 0xffcf5c,
        ceilingStyle: 'trusses',
      },
      {
        id: 'hangar-workshop',
        name: 'Private Jet & Supercar Hangar Bay',
        shortLabel: 'HANGAR BAY',
        minX: 10,
        maxX: 20,
        minZ: -12,
        maxZ: 2,
        height: 5.4,
        floorColorA: '#262b33',
        floorColorB: '#303640',
        floorMapTint: '#242932',
        wallColor: 0x3b4452,
        ceilingColor: 0x181c24,
        lightColor: 0xfff5e0,
        lightIntensity: 1.55,
        ambientIntensity: 0.84,
        floorRoughness: 0.5,
        floorPbr: 'concrete',
        floorTint: 0x6a7280,
        wallPbr: 'brick',
        wallTint: 0x66707e,
        crownColor: 0x2cf3ff,
        ceilingStyle: 'trusses',
      },
    ],
    doorways: [
      { axis: 'z', coord: 0, min: -3.2, max: 3.2, height: 3.8, frameColor: 0x202733, accentNeon: 0xffcf5c },
      { axis: 'x', coord: 10, min: -7.5, max: -2.5, height: 3.8, frameColor: 0x202733, accentNeon: 0x2cf3ff },
    ],
    windows: [
      { axis: 'z', coord: 10, min: -8.2, max: -2.8, sillY: 0.55, topY: 3.8, frameColor: 0x202733, cols: 3 },
      { axis: 'z', coord: 10, min: 2.8, max: 8.2, sillY: 0.55, topY: 3.8, frameColor: 0x202733, cols: 3 },
      { axis: 'x', coord: -10, min: -10.5, max: -3.5, sillY: 0.85, topY: 3.8, frameColor: 0x202733, cols: 3 },
    ],
    colliders: [],
    props: [
      // Charter Lounge
      { kind: 'boat_helm_console', x: -5.4, z: 3.6, rotY: 0, scale: 1.05 },
      { kind: 'sofa_luxury', x: 5.6, z: 5.8, rotY: -Math.PI * 0.5, scale: 1.1 },
      { kind: 'coffee_table', x: 3.6, z: 5.8, rotY: 0, scale: 1.0 },
      { kind: 'lounge_chair', x: 3.6, z: 2.8, rotY: 0, scale: 1.05 },
      { kind: 'pool_table', x: -5.4, z: 7.4, rotY: Math.PI * 0.5, scale: 0.9 },
      { kind: 'potted_plant_1', x: -8.8, z: 8.8, scale: 1.25 },
      { kind: 'potted_plant_1', x: 8.8, z: 8.8, scale: 1.25 },
      { kind: 'pendant_lamp', x: -4.8, y: 4.8, z: 4.8, scale: 1.2, hangFromCeiling: true },
      { kind: 'pendant_lamp', x: 4.8, y: 4.8, z: 4.8, scale: 1.2, hangFromCeiling: true },
      // Flight Ops
      { kind: 'police_dispatch_desk', x: 0, z: -11.4, rotY: 0, scale: 1.1 },
      { kind: 'tactical_workbench', x: -5.6, z: -6.2, rotY: Math.PI * 0.5, scale: 1.1 },
      { kind: 'tactical_workbench', x: 5.6, z: -6.2, rotY: -Math.PI * 0.5, scale: 1.1 },
      { kind: 'cash_stash_briefcase', x: -5.6, y: 1.0, z: -6.2, rotY: 0.3, scale: 1.2 },
      { kind: 'helicopter_pad_beacon', x: -8.6, z: -12.4, scale: 0.9 },
      { kind: 'metal_shelves', x: 8.4, z: -12.6, rotY: 0, scale: 1.0 },
      { kind: 'pendant_lamp', x: 0, y: 5.2, z: -7.2, scale: 1.3, hangFromCeiling: true },
      // Hangar Workshop Bay
      { kind: 'garage_car_lift', x: 15.0, z: -6.4, rotY: 0, scale: 1.05 },
      { kind: 'garage_toolbox', x: 11.4, z: -10.8, rotY: 0, scale: 1.05 },
      { kind: 'garage_toolbox', x: 18.6, z: -10.8, rotY: 0, scale: 1.05 },
      { kind: 'garage_tire_rack', x: 15.0, z: -11.2, rotY: 0, scale: 1.05 },
      { kind: 'garage_tire_rack', x: 15.0, z: 1.0, rotY: Math.PI, scale: 1.05 },
      { kind: 'metal_shelves', x: 18.8, z: -2.2, rotY: -Math.PI * 0.5, scale: 1.0 },
      { kind: 'pendant_lamp', x: 15.0, y: 5.4, z: -6.4, scale: 1.3, hangFromCeiling: true },
      { kind: 'potted_plant_2', x: 11.4, z: 0.8, scale: 1.15 },
      { kind: 'boombox', x: 11.4, y: 1.12, z: -10.8, rotY: 0.3, scale: 1.1 },
    ],
    npcs: [
      {
        id: 'hangar-ace',
        name: 'Pilot Ace',
        role: 'Chief Charter Pilot',
        x: -2.6,
        z: -5.8,
        yaw: 0.4,
        variantIndex: 12,
        lines: [
          'Pilot Ace: "320 meters of clean asphalt right outside — best place in Sol Coast to hit 150+ MPH!"',
          'Pilot Ace: "Ready for a midnight runway extraction? Check the beacon out on the tarmac."',
        ],
      },
      {
        id: 'hangar-lina',
        name: 'Lina',
        role: 'Flight Dispatcher',
        x: 0,
        z: -9.8,
        yaw: Math.PI,
        variantIndex: 22,
        lines: ['Lina: "Wind 8 knots out of the Atlantic — skies clear all the way to Emerald Cay."'],
      },
      {
        id: 'hangar-gabe',
        name: 'Gabe',
        role: 'Aviation Mechanic',
        x: 13.0,
        z: -4.2,
        yaw: Math.PI * 0.5,
        variantIndex: 30,
        lines: ['Gabe: "We keep both jets and getaway exotics tuned to the millimeter in this bay."'],
      },
      {
        id: 'hangar-sterling',
        name: 'Sterling',
        role: 'Charter VIP',
        x: 3.4,
        z: 4.4,
        yaw: -0.4,
        variantIndex: 36,
        lines: ['Sterling: "Flying straight from Sol Airfield to Emerald Cay beats downtown rush hour."'],
      },
    ],
  }),

  // ─── 17. PORT SOL MARITIME EXCHANGE & SYNDICATE WAREHOUSE (PORT SOL — 3-ROOM HARBOR HQ) ──
  makeVenue({
    id: 'port-exchange',
    name: 'Port Sol Maritime Exchange',
    districtLabel: 'Port Sol',
    accentColor: 0xff8a3d,
    entranceX: -550.5,
    entranceZ: 224.0,
    outdoorExitYaw: -Math.PI * 0.5,
    storefront: {
      wallX: -548.0,
      centerZ: 224.0,
      facingSignX: -1,
      signText: 'PORT SOL EXCHANGE',
      subtitle: 'MARITIME CUSTOMS · CARGO VAULT · DOCK BAR',
      style: 'maritime-exchange',
    },
    spawnX: 0,
    spawnZ: 8.0,
    spawnYaw: 0,
    exitX: 0,
    exitZ: 9.4,
    rooms: [
      {
        id: 'customs-hall',
        name: 'Maritime Customs & Manifest Lobby',
        shortLabel: 'CUSTOMS',
        minX: -10,
        maxX: 10,
        minZ: 0,
        maxZ: 10,
        height: 4.8,
        floorColorA: '#28313c',
        floorColorB: '#323c49',
        floorMapTint: '#2b3440',
        wallColor: 0xdce4ec,
        ceilingColor: 0x181f28,
        lightColor: 0xfff0d6,
        lightIntensity: 1.5,
        ambientIntensity: 0.85,
        floorRoughness: 0.45,
        floorPbr: 'concrete',
        floorTint: 0x6f7b8a,
        wallPbr: 'brick',
        wallTint: 0x748292,
        wainscotColor: 0x202935,
        crownColor: 0xff8a3d,
        ceilingStyle: 'trusses',
      },
      {
        id: 'cargo-vault',
        name: 'Bonded Container & Contraband Vault',
        shortLabel: 'CARGO VAULT',
        minX: -10,
        maxX: 10,
        minZ: -14,
        maxZ: 0,
        height: 5.4,
        floorColorA: '#20262e',
        floorColorB: '#2a313b',
        floorMapTint: '#1f2630',
        wallColor: 0x2b3440,
        ceilingColor: 0x14181f,
        lightColor: 0xd8f3ff,
        lightIntensity: 1.55,
        ambientIntensity: 0.8,
        floorRoughness: 0.56,
        floorPbr: 'concrete',
        floorTint: 0x586270,
        wallPbr: 'concrete',
        wallTint: 0x45505e,
        crownColor: 0x2cf3ff,
        ceilingStyle: 'trusses',
      },
      {
        id: 'dockside-radio-bar',
        name: "Smuggler's Radio Room & Dockside Bar",
        shortLabel: 'RADIO BAR',
        minX: 10,
        maxX: 20,
        minZ: -12,
        maxZ: 2,
        height: 4.6,
        floorColorA: '#3a271c',
        floorColorB: '#483123',
        floorMapTint: '#3b281d',
        wallColor: 0x26201c,
        ceilingColor: 0x161210,
        lightColor: 0xffd08a,
        lightIntensity: 1.45,
        ambientIntensity: 0.78,
        floorRoughness: 0.46,
        floorPbr: 'parquet',
        floorTint: 0x8a6448,
        wallPbr: 'brick',
        wallTint: 0x5a463a,
        crownColor: 0xffcf5c,
        ceilingStyle: 'rafters',
      },
    ],
    doorways: [
      { axis: 'z', coord: 0, min: -3.2, max: 3.2, height: 3.8, frameColor: 0x202935, accentNeon: 0xff8a3d },
      { axis: 'x', coord: 10, min: -7.5, max: -2.5, height: 3.6, frameColor: 0x202935, accentNeon: 0x2cf3ff },
    ],
    windows: [
      { axis: 'z', coord: 10, min: -8.2, max: -2.8, sillY: 0.6, topY: 3.8, frameColor: 0x202935, cols: 3 },
      { axis: 'z', coord: 10, min: 2.8, max: 8.2, sillY: 0.6, topY: 3.8, frameColor: 0x202935, cols: 3 },
    ],
    colliders: [],
    props: [
      // Customs Hall
      { kind: 'hotel_reception_desk', x: 0, z: 2.6, rotY: 0, scale: 1.05 },
      { kind: 'nautical_radar_station', x: -6.2, z: 3.4, rotY: 0.35, scale: 1.0 },
      { kind: 'atm_terminal', x: 8.4, z: 7.4, rotY: -Math.PI * 0.5, scale: 1.0 },
      { kind: 'lounge_chair', x: -6.4, z: 7.4, rotY: 0.5, scale: 1.0 },
      { kind: 'coffee_table', x: -4.4, z: 7.4, rotY: 0, scale: 0.95 },
      { kind: 'potted_plant_1', x: -8.8, z: 8.8, scale: 1.15 },
      { kind: 'potted_plant_1', x: 8.8, z: 8.8, scale: 1.15 },
      { kind: 'pendant_lamp', x: -4.5, y: 4.8, z: 5.0, scale: 1.15, hangFromCeiling: true },
      { kind: 'pendant_lamp', x: 4.5, y: 4.8, z: 5.0, scale: 1.15, hangFromCeiling: true },
      // Bonded Cargo Vault
      { kind: 'cargo_container_stack', x: -6.2, z: -4.5, rotY: 0.08, scale: 1.15 },
      { kind: 'cargo_container_stack', x: -6.2, z: -10.4, rotY: -0.06, scale: 1.15 },
      { kind: 'cargo_container_stack', x: 5.8, z: -10.8, rotY: 0.14, scale: 1.12 },
      { kind: 'warehouse_forklift', x: 1.8, z: -7.2, rotY: -0.55, scale: 1.05 },
      { kind: 'tactical_workbench', x: 6.4, z: -2.4, rotY: -Math.PI * 0.5, scale: 1.05 },
      { kind: 'cash_stash_briefcase', x: 6.4, y: 1.0, z: -2.4, rotY: 0.25, scale: 1.15 },
      { kind: 'metal_shelves', x: -0.4, z: -12.8, rotY: 0, scale: 1.1 },
      { kind: 'garage_toolbox', x: -8.6, z: -1.8, rotY: Math.PI * 0.5, scale: 1.0 },
      { kind: 'pendant_lamp', x: -4.5, y: 5.4, z: -7.0, scale: 1.25, hangFromCeiling: true },
      { kind: 'pendant_lamp', x: 4.5, y: 5.4, z: -7.0, scale: 1.25, hangFromCeiling: true },
      // Smuggler's Radio Room & Dockside Bar
      { kind: 'smuggler_radio_rig', x: 15.0, z: -10.6, rotY: 0, scale: 1.08 },
      { kind: 'cocktail_bar_set', x: 17.8, z: -2.2, rotY: -Math.PI * 0.5, scale: 1.0 },
      { kind: 'bar_stool', x: 16.0, z: -1.4, scale: 1.0 },
      { kind: 'bar_stool', x: 16.0, z: -3.0, scale: 1.0 },
      { kind: 'diner_booth', x: 12.6, z: 0.4, rotY: Math.PI, scale: 1.0 },
      { kind: 'wine_bottles', x: 18.2, y: 1.05, z: -2.2, scale: 1.05 },
      { kind: 'pendant_lamp', x: 15.0, y: 4.6, z: -5.2, scale: 1.15, hangFromCeiling: true },
    ],
    npcs: [
      {
        id: 'port-viktor',
        name: 'Harbor Master Viktor',
        role: 'Port Customs Chief',
        x: 0.2,
        z: 4.4,
        yaw: 0,
        variantIndex: 14,
        lines: [
          'Viktor: "Every container off the Atlantic comes past my desk — most stay on the manifest, some don\'t."',
          'Viktor: "Port Sol runs all night. Watch the gantry cranes if you tear out of here at 100 MPH."',
        ],
      },
      {
        id: 'port-nadia',
        name: 'Broker Nadia',
        role: 'Black-Market Freight Broker',
        x: 4.2,
        z: -5.4,
        yaw: -0.9,
        variantIndex: 25,
        lines: [
          'Nadia: "Container 44-B just rolled off the freighter. High risk, five-figure payout."',
          'Nadia: "SCPD takes over a minute to reach Port Sol — plenty of time to vanish."',
        ],
      },
      {
        id: 'port-dex',
        name: 'Radio Tech Dex',
        role: 'Coastal Signal Specialist',
        x: 14.8,
        z: -8.6,
        yaw: 0.15,
        variantIndex: 19,
        lines: [
          'Dex: "I track every Coast Watch transponder from Port Sol all the way to Pelican Reef."',
        ],
      },
      {
        id: 'port-sal',
        name: 'Longshoreman Sal',
        role: 'Dockside Bartender',
        x: 16.6,
        z: -2.2,
        yaw: -Math.PI * 0.5,
        variantIndex: 32,
        uniform: 'bartender',
        actionCost: 18,
        actionToast: 'Sal slides you a spiced harbor espresso rum (+HP)!',
        lines: ['Sal: "Fresh off the crane shift — grab a harbor tonic before your next run."'],
      },
    ],
  }),

  // ─── 18. SUNSET RIDGE OBSERVATORY & COLLECTORS' CLUB (SUNSET HILLS — 3-ROOM DOME HQ) ──
  makeVenue({
    id: 'sunset-observatory',
    name: 'Sunset Ridge Observatory',
    districtLabel: 'Sunset Hills',
    accentColor: 0xffcf5c,
    entranceX: -483.5,
    entranceZ: -335.0,
    outdoorExitYaw: Math.PI * 0.5,
    storefront: {
      wallX: -486.0,
      centerZ: -335.0,
      facingSignX: 1,
      signText: 'SUNSET OBSERVATORY',
      subtitle: 'CELESTIAL DOME · WATCH VAULT · TERRACE',
      style: 'observatory',
    },
    spawnX: 0,
    spawnZ: 8.0,
    spawnYaw: 0,
    exitX: 0,
    exitZ: 9.4,
    rooms: [
      {
        id: 'dome-rotunda',
        name: 'Celestial Brass Telescope Rotunda',
        shortLabel: 'DOME ROTUNDA',
        minX: -10,
        maxX: 10,
        minZ: 0,
        maxZ: 10,
        height: 5.4,
        floorColorA: '#1c2030',
        floorColorB: '#262b40',
        floorMapTint: '#1f2436',
        wallColor: 0xf0eadf,
        ceilingColor: 0x111526,
        lightColor: 0xfff0d4,
        lightIntensity: 1.55,
        ambientIntensity: 0.88,
        floorRoughness: 0.2,
        floorPbr: 'marble',
        floorTint: 0x9aa4bc,
        wallPbr: 'plaster',
        wallTint: 0xf4eee4,
        wainscotColor: 0x1c2233,
        crownColor: 0xffcf5c,
        ceilingStyle: 'skylight',
      },
      {
        id: 'horology-vault',
        name: "Collectors' Tourbillon & Artifact Vault",
        shortLabel: 'WATCH VAULT',
        minX: -10,
        maxX: 10,
        minZ: -14,
        maxZ: 0,
        height: 4.8,
        floorColorA: '#221814',
        floorColorB: '#2e201a',
        floorMapTint: '#251a15',
        wallColor: 0x1e2430,
        ceilingColor: 0x12151e,
        lightColor: 0xffe4b8,
        lightIntensity: 1.5,
        ambientIntensity: 0.8,
        floorRoughness: 0.28,
        floorPbr: 'parquet',
        floorTint: 0x6e4e38,
        wallPbr: 'plaster',
        wallTint: 0x303848,
        wainscotColor: 0x181c26,
        crownColor: 0xd6a54b,
        ceilingStyle: 'coffered',
      },
      {
        id: 'horizon-terrace',
        name: 'Horizon Starlight Espresso Terrace',
        shortLabel: 'TERRACE',
        minX: 10,
        maxX: 20,
        minZ: -12,
        maxZ: 2,
        height: 4.6,
        floorColorA: '#e8e0d4',
        floorColorB: '#ddd3c4',
        floorMapTint: '#e2d9cb',
        wallColor: 0xf7f1e7,
        ceilingColor: 0x202636,
        lightColor: 0xffebd0,
        lightIntensity: 1.48,
        ambientIntensity: 0.86,
        floorRoughness: 0.24,
        floorPbr: 'marble',
        floorTint: 0xeee6da,
        wallPbr: 'plaster',
        wallTint: 0xf6f0e6,
        crownColor: 0xffcf5c,
        ceilingStyle: 'coffered',
      },
    ],
    doorways: [
      { axis: 'z', coord: 0, min: -3.2, max: 3.2, height: 3.8, frameColor: 0xd6a54b, accentNeon: 0xffcf5c },
      { axis: 'x', coord: 10, min: -7.5, max: -2.5, height: 3.6, frameColor: 0xd6a54b, accentNeon: 0x2cf3ff },
    ],
    windows: [
      { axis: 'z', coord: 10, min: -8.2, max: -2.8, sillY: 0.55, topY: 4.0, frameColor: 0xd6a54b, cols: 3 },
      { axis: 'z', coord: 10, min: 2.8, max: 8.2, sillY: 0.55, topY: 4.0, frameColor: 0xd6a54b, cols: 3 },
    ],
    colliders: [],
    props: [
      // Dome Rotunda
      { kind: 'observatory_telescope', x: 0, z: 3.8, rotY: 0.4, scale: 1.15 },
      { kind: 'gallery_bench', x: -5.8, z: 5.4, rotY: Math.PI * 0.5, scale: 1.05 },
      { kind: 'gallery_bench', x: 5.8, z: 5.4, rotY: -Math.PI * 0.5, scale: 1.05 },
      { kind: 'marble_bust', x: -7.8, z: 1.8, rotY: 0.5, scale: 1.1 },
      { kind: 'marble_bust', x: 7.8, z: 1.8, rotY: -0.5, scale: 1.1 },
      { kind: 'potted_plant_1', x: -8.6, z: 8.6, scale: 1.2 },
      { kind: 'potted_plant_1', x: 8.6, z: 8.6, scale: 1.2 },
      { kind: 'chandelier', x: -5.2, y: 5.4, z: 5.0, scale: 1.0, hangFromCeiling: true },
      { kind: 'chandelier', x: 5.2, y: 5.4, z: 5.0, scale: 1.0, hangFromCeiling: true },
      // Watch Vault
      { kind: 'watch_vault_showcase', x: -5.2, z: -4.2, rotY: 0.25, scale: 1.1 },
      { kind: 'watch_vault_showcase', x: 0, z: -7.2, rotY: 0, scale: 1.2 },
      { kind: 'watch_vault_showcase', x: 5.2, z: -4.2, rotY: -0.25, scale: 1.1 },
      { kind: 'bank_vault_door', x: 0, z: -13.2, rotY: 0, scale: 1.05 },
      { kind: 'display_pedestal_glass', x: -6.4, z: -10.8, scale: 1.05 },
      { kind: 'display_pedestal_glass', x: 6.4, z: -10.8, scale: 1.05 },
      { kind: 'grandfather_clock', x: -8.8, z: -7.0, rotY: Math.PI * 0.5, scale: 1.05 },
      { kind: 'armchair', x: 7.4, z: -1.8, rotY: -2.4, scale: 1.0 },
      { kind: 'pendant_lamp', x: -4.8, y: 4.8, z: -7.0, scale: 1.15, hangFromCeiling: true },
      { kind: 'pendant_lamp', x: 4.8, y: 4.8, z: -7.0, scale: 1.15, hangFromCeiling: true },
      // Horizon Espresso Terrace
      { kind: 'espresso_machine', x: 18.4, y: 0.92, z: -10.0, rotY: -Math.PI * 0.5, scale: 1.05 },
      { kind: 'console_table', x: 18.4, z: -10.0, rotY: -Math.PI * 0.5, scale: 1.05 },
      { kind: 'bistro_table', x: 13.6, z: -8.4, scale: 1.0 },
      { kind: 'bistro_table', x: 13.6, z: -2.4, scale: 1.0 },
      { kind: 'sofa_luxury', x: 16.8, z: -1.4, rotY: -Math.PI * 0.5, scale: 1.0 },
      { kind: 'grand_piano', x: 15.8, z: -5.4, rotY: -Math.PI * 0.5, scale: 0.9 },
      { kind: 'potted_plant_2', x: 11.4, z: 0.6, scale: 1.15 },
      { kind: 'pendant_lamp', x: 15.0, y: 4.6, z: -5.4, scale: 1.15, hangFromCeiling: true },
    ],
    npcs: [
      {
        id: 'obs-celeste',
        name: 'Astronomer Celeste',
        role: 'Observatory Director',
        x: -2.6,
        z: 4.4,
        yaw: 0.55,
        variantIndex: 17,
        lines: [
          'Celeste: "From Sunset Ridge we can calibrate the optical relay all the way to Pelican Reef Lighthouse."',
        ],
      },
      {
        id: 'obs-julian-k',
        name: 'Collector Julian K.',
        role: 'High-Stakes Artifact Broker',
        x: -2.4,
        z: -6.4,
        yaw: 0.4,
        variantIndex: 8,
        lines: [
          'Julian K.: "Three million dollars of platinum horology behind bulletproof glass. Interested in a job?"',
        ],
      },
      {
        id: 'obs-henrik',
        name: 'Horologist Henrik',
        role: 'Master Swiss Watchmaker',
        x: 3.4,
        z: -6.6,
        yaw: -0.5,
        variantIndex: 31,
        lines: [
          'Henrik: "A tourbillon movement demands smooth suspension and zero fender benders."',
        ],
      },
      {
        id: 'obs-maya',
        name: 'Barista Maya',
        role: 'Terrace Coffee Sommelier',
        x: 16.6,
        z: -9.8,
        yaw: -Math.PI * 0.5,
        variantIndex: 23,
        uniform: 'waiter',
        actionCost: 22,
        actionToast: 'Maya serves a Sunset Ridge single-origin espresso (+HP)!',
        lines: ['Maya: "Best skyline view in Sunset Hills — pair it with a double ristretto."'],
      },
    ],
  }),

  // ─── 19. GROVE BOTANICAL CONSERVATORY & TEA HOUSE (COCONUT GROVE — 3-ROOM GLASSHOUSE) ──
  makeVenue({
    id: 'grove-conservatory',
    name: 'Grove Botanical Conservatory',
    districtLabel: 'Coconut Grove',
    accentColor: 0x46f7b4,
    entranceX: -393.5,
    entranceZ: -65.0,
    outdoorExitYaw: Math.PI * 0.5,
    storefront: {
      wallX: -396.0,
      centerZ: -65.0,
      facingSignX: 1,
      signText: 'GROVE CONSERVATORY',
      subtitle: 'ORCHID ATRIUM · APOTHECARY · TEA SALON',
      style: 'botanical-conservatory',
    },
    spawnX: 0,
    spawnZ: 8.0,
    spawnYaw: 0,
    exitX: 0,
    exitZ: 9.4,
    rooms: [
      {
        id: 'orchid-atrium',
        name: 'Sunlit Tropical Orchid Glasshouse',
        shortLabel: 'GLASSHOUSE',
        minX: -10,
        maxX: 10,
        minZ: 0,
        maxZ: 10,
        height: 5.2,
        floorColorA: '#d9d0c0',
        floorColorB: '#cbc1af',
        floorMapTint: '#d4cab8',
        wallColor: 0xeaf4ec,
        ceilingColor: 0x1d342a,
        lightColor: 0xf4ffe8,
        lightIntensity: 1.58,
        ambientIntensity: 0.92,
        floorRoughness: 0.34,
        floorPbr: 'terracotta',
        floorTint: 0xdcc6b0,
        wallPbr: 'plaster',
        wallTint: 0xe6f2e8,
        wainscotColor: 0x204032,
        crownColor: 0x46f7b4,
        ceilingStyle: 'skylight',
      },
      {
        id: 'apothecary-lab',
        name: 'Rare Specimen Apothecary & Distillation Lab',
        shortLabel: 'APOTHECARY',
        minX: -10,
        maxX: 10,
        minZ: -14,
        maxZ: 0,
        height: 4.8,
        floorColorA: '#3d2c1e',
        floorColorB: '#4a3626',
        floorMapTint: '#402f20',
        wallColor: 0x24382e,
        ceilingColor: 0x16241d,
        lightColor: 0xffeacc,
        lightIntensity: 1.48,
        ambientIntensity: 0.84,
        floorRoughness: 0.38,
        floorPbr: 'parquet',
        floorTint: 0x8c6848,
        wallPbr: 'plaster',
        wallTint: 0x355044,
        crownColor: 0xd6a54b,
        ceilingStyle: 'rafters',
      },
      {
        id: 'banyan-tea-salon',
        name: 'Banyan Courtyard Tea & Jazz Salon',
        shortLabel: 'TEA SALON',
        minX: 10,
        maxX: 20,
        minZ: -12,
        maxZ: 2,
        height: 4.6,
        floorColorA: '#4d3726',
        floorColorB: '#5c432f',
        floorMapTint: '#523b29',
        wallColor: 0xf3eadc,
        ceilingColor: 0x241d17,
        lightColor: 0xffdfad,
        lightIntensity: 1.45,
        ambientIntensity: 0.85,
        floorRoughness: 0.36,
        floorPbr: 'parquet',
        floorTint: 0x9e7754,
        wallPbr: 'plaster',
        wallTint: 0xf0e5d4,
        crownColor: 0xffcf5c,
        ceilingStyle: 'rafters',
      },
    ],
    doorways: [
      { axis: 'z', coord: 0, min: -3.2, max: 3.2, height: 3.8, frameColor: 0x204032, accentNeon: 0x46f7b4 },
      { axis: 'x', coord: 10, min: -7.5, max: -2.5, height: 3.6, frameColor: 0x204032, accentNeon: 0xffcf5c },
    ],
    windows: [
      { axis: 'z', coord: 10, min: -8.2, max: -2.8, sillY: 0.55, topY: 4.0, frameColor: 0x204032, cols: 3 },
      { axis: 'z', coord: 10, min: 2.8, max: 8.2, sillY: 0.55, topY: 4.0, frameColor: 0x204032, cols: 3 },
    ],
    colliders: [],
    props: [
      // Orchid Glasshouse Atrium
      { kind: 'botanical_glass_planter', x: -5.4, z: 4.6, rotY: 0.2, scale: 1.12 },
      { kind: 'botanical_glass_planter', x: 5.4, z: 4.6, rotY: -0.2, scale: 1.12 },
      { kind: 'fountain_spanish_courtyard', x: 0, z: 4.6, scale: 0.92 },
      { kind: 'gallery_bench', x: -7.6, z: 8.2, rotY: 0.3, scale: 1.0 },
      { kind: 'gallery_bench', x: 7.6, z: 8.2, rotY: -0.3, scale: 1.0 },
      { kind: 'potted_plant_2', x: -8.8, z: 1.4, scale: 1.3 },
      { kind: 'potted_plant_2', x: 8.8, z: 1.4, scale: 1.3 },
      { kind: 'pendant_lamp', x: -4.8, y: 5.2, z: 5.0, scale: 1.1, hangFromCeiling: true },
      { kind: 'pendant_lamp', x: 4.8, y: 5.2, z: 5.0, scale: 1.1, hangFromCeiling: true },
      // Apothecary Lab
      { kind: 'apothecary_bench', x: -5.6, z: -5.2, rotY: Math.PI * 0.5, scale: 1.08 },
      { kind: 'apothecary_bench', x: 5.6, z: -5.2, rotY: -Math.PI * 0.5, scale: 1.08 },
      { kind: 'apothecary_bench', x: 0, z: -12.0, rotY: 0, scale: 1.12 },
      { kind: 'botanical_glass_planter', x: -6.4, z: -11.2, rotY: 0.6, scale: 0.95 },
      { kind: 'botanical_glass_planter', x: 6.4, z: -11.2, rotY: -0.6, scale: 0.95 },
      { kind: 'display_shelves', x: -8.6, z: -2.0, rotY: Math.PI * 0.5, scale: 1.0 },
      { kind: 'cabinet', x: 8.6, z: -2.0, rotY: -Math.PI * 0.5, scale: 1.0 },
      { kind: 'pendant_lamp', x: 0, y: 4.8, z: -6.8, scale: 1.2, hangFromCeiling: true },
      // Banyan Tea Salon
      { kind: 'tea_ceremony_table', x: 14.8, z: -8.8, rotY: 0, scale: 1.05 },
      { kind: 'tea_ceremony_table', x: 14.8, z: -1.8, rotY: Math.PI, scale: 1.05 },
      { kind: 'display_shelves', x: 18.8, z: -5.4, rotY: -Math.PI * 0.5, scale: 1.0 },
      { kind: 'potted_plant_1', x: 11.4, z: -10.8, scale: 1.2 },
      { kind: 'potted_plant_2', x: 18.6, z: -10.8, scale: 1.2 },
      { kind: 'potted_plant_1', x: 11.4, z: 0.8, scale: 1.2 },
      { kind: 'ornate_mirror', x: 19.8, y: 1.65, z: -0.6, rotY: -Math.PI * 0.5, scale: 1.1 },
      { kind: 'pendant_lamp', x: 15.0, y: 4.6, z: -5.2, scale: 1.15, hangFromCeiling: true },
    ],
    npcs: [
      {
        id: 'grove-paloma',
        name: 'Botanist Dr. Paloma',
        role: 'Chief Tropical Botanist',
        x: -2.4,
        z: 3.4,
        yaw: 0.45,
        variantIndex: 15,
        lines: [
          'Dr. Paloma: "Our rare midnight ghost orchids only bloom along Coconut Grove and Pelican Reef."',
        ],
      },
      {
        id: 'grove-mateo',
        name: 'Herbalist Mateo',
        role: 'Apothecary Chemist',
        x: 0.4,
        z: -9.8,
        yaw: 0,
        variantIndex: 27,
        lines: [
          'Mateo: "Distilling coastal botanicals for Biscayne Medical keeps this lab humming past midnight."',
        ],
      },
      {
        id: 'grove-mei',
        name: 'Tea Master Mei',
        role: 'Banyan Tea Salon Host',
        x: 16.4,
        z: -6.8,
        yaw: -0.9,
        variantIndex: 21,
        actionCost: 24,
        actionToast: 'Mei pours a fragrant Coconut Grove oolong blend (+HP)!',
        lines: [
          'Mei: "A quiet cup of highland oolong calms the nerves before you hit Biscayne traffic."',
        ],
      },
      {
        id: 'grove-sofia',
        name: 'Patron Sofia',
        role: 'Botanical Collector',
        x: 13.0,
        z: -2.2,
        yaw: 0.7,
        variantIndex: 29,
        lines: ['Sofia: "The acoustic reverb under this glass roof is magical during golden hour."'],
      },
    ],
  }),

  // ─── 20. HIGHLANDS MOTORSPORT & FIGHT CLUB (NORTH BAY HIGHLANDS — 3-ROOM EXOTIC HQ) ──
  makeVenue({
    id: 'highlands-motorsport',
    name: 'Highlands Motorsport & Fight Club',
    districtLabel: 'North Bay Highlands',
    accentColor: 0xff2e93,
    entranceX: 56.5,
    entranceZ: -515.0,
    outdoorExitYaw: Math.PI * 0.5,
    storefront: {
      wallX: 54.0,
      centerZ: -515.0,
      facingSignX: 1,
      signText: 'HIGHLANDS MOTORSPORT',
      subtitle: 'EXOTIC SHOWROOM · VIP BAR · FIGHT CLUB',
      style: 'motorsport-club',
    },
    spawnX: 0,
    spawnZ: 8.0,
    spawnYaw: 0,
    exitX: 0,
    exitZ: 9.4,
    rooms: [
      {
        id: 'exotic-showroom',
        name: 'Carbon & Neon Hypercar Showroom',
        shortLabel: 'SHOWROOM',
        minX: -10,
        maxX: 10,
        minZ: 0,
        maxZ: 10,
        height: 5.2,
        floorColorA: '#171b24',
        floorColorB: '#202633',
        floorMapTint: '#1a1f2b',
        wallColor: 0x202634,
        ceilingColor: 0x10131c,
        lightColor: 0xe6f8ff,
        lightIntensity: 1.62,
        ambientIntensity: 0.88,
        floorRoughness: 0.14,
        floorPbr: 'marble',
        floorTint: 0x465066,
        wallPbr: 'concrete',
        wallTint: 0x3b4458,
        crownColor: 0x2cf3ff,
        ceilingStyle: 'neon-cove',
      },
      {
        id: 'neon-fight-arena',
        name: 'Underground Neon Octagon Fight Club',
        shortLabel: 'FIGHT CLUB',
        minX: -10,
        maxX: 10,
        minZ: -14,
        maxZ: 0,
        height: 5.4,
        floorColorA: '#16131f',
        floorColorB: '#1f1a2b',
        floorMapTint: '#181422',
        wallColor: 0x1b1626,
        ceilingColor: 0x0e0b14,
        lightColor: 0xffa6d0,
        lightIntensity: 1.55,
        ambientIntensity: 0.78,
        floorRoughness: 0.44,
        floorPbr: 'concrete',
        floorTint: 0x423a52,
        wallPbr: 'brick',
        wallTint: 0x3a2f4a,
        crownColor: 0xff2e93,
        ceilingStyle: 'trusses',
      },
      {
        id: 'telemetry-vip-bar',
        name: 'Telemetry Lounge & High-Stakes Bar',
        shortLabel: 'VIP BAR',
        minX: 10,
        maxX: 20,
        minZ: -12,
        maxZ: 2,
        height: 4.6,
        floorColorA: '#1e1929',
        floorColorB: '#282136',
        floorMapTint: '#211b2d',
        wallColor: 0x241d32,
        ceilingColor: 0x120e1a,
        lightColor: 0xffd088,
        lightIntensity: 1.45,
        ambientIntensity: 0.76,
        floorRoughness: 0.28,
        floorPbr: 'parquet',
        floorTint: 0x5c4666,
        wallPbr: 'plaster',
        wallTint: 0x3a2e4d,
        crownColor: 0xffcf5c,
        ceilingStyle: 'neon-cove',
      },
    ],
    doorways: [
      { axis: 'z', coord: 0, min: -3.2, max: 3.2, height: 3.8, frameColor: 0x1a1e2e, accentNeon: 0xff2e93 },
      { axis: 'x', coord: 10, min: -7.5, max: -2.5, height: 3.6, frameColor: 0x1a1e2e, accentNeon: 0x2cf3ff },
    ],
    windows: [
      { axis: 'z', coord: 10, min: -8.2, max: -2.8, sillY: 0.5, topY: 4.0, frameColor: 0x1a1e2e, cols: 3 },
      { axis: 'z', coord: 10, min: 2.8, max: 8.2, sillY: 0.5, topY: 4.0, frameColor: 0x1a1e2e, cols: 3 },
    ],
    colliders: [],
    props: [
      // Exotic Showroom
      { kind: 'hypercar_turntable', x: -3.4, z: 4.4, rotY: 0.45, scale: 0.92 },
      { kind: 'hotel_reception_desk', x: 6.4, z: 3.2, rotY: -Math.PI * 0.5, scale: 0.95 },
      { kind: 'garage_tire_rack', x: 8.2, z: 7.4, rotY: -Math.PI * 0.5, scale: 1.0 },
      { kind: 'sofa_club', x: 6.0, z: 7.6, rotY: Math.PI, scale: 1.0 },
      { kind: 'potted_plant_1', x: -8.8, z: 8.8, scale: 1.2 },
      { kind: 'potted_plant_1', x: 8.8, z: 1.2, scale: 1.2 },
      { kind: 'stage_lights', x: -3.4, y: 5.2, z: 4.4, scale: 1.25, hangFromCeiling: true },
      { kind: 'pendant_lamp', x: 5.4, y: 5.2, z: 5.0, scale: 1.15, hangFromCeiling: true },
      // Underground Neon Fight Arena
      { kind: 'boxing_ring_octagon', x: 0, z: -7.4, rotY: 0, scale: 1.08 },
      { kind: 'gym_weight_bench', x: -7.6, z: -3.2, rotY: Math.PI * 0.5, scale: 1.0 },
      { kind: 'gym_weight_bench', x: -7.6, z: -11.4, rotY: Math.PI * 0.5, scale: 1.0 },
      { kind: 'boombox', x: 7.4, z: -12.4, rotY: -0.6, scale: 1.2 },
      { kind: 'neon_sculpture_arch', x: 0, z: -13.2, rotY: 0, scale: 1.1 },
      { kind: 'lounge_chair', x: 7.4, z: -4.2, rotY: -Math.PI * 0.5, scale: 1.0 },
      { kind: 'lounge_chair', x: 7.4, z: -9.8, rotY: -Math.PI * 0.5, scale: 1.0 },
      { kind: 'stage_lights', x: 0, y: 5.4, z: -7.4, scale: 1.4, hangFromCeiling: true },
      // Telemetry VIP Bar
      { kind: 'cocktail_bar_set', x: 17.8, z: -5.4, rotY: -Math.PI * 0.5, scale: 1.05 },
      { kind: 'bar_stool', x: 16.0, z: -4.4, scale: 1.0 },
      { kind: 'bar_stool', x: 16.0, z: -6.4, scale: 1.0 },
      { kind: 'police_dispatch_desk', x: 14.6, z: -10.8, rotY: 0, scale: 0.95 },
      { kind: 'sofa_luxury', x: 14.6, z: 0.2, rotY: Math.PI, scale: 1.0 },
      { kind: 'coffee_table', x: 14.6, z: -1.6, scale: 1.0 },
      { kind: 'cash_stash_briefcase', x: 14.6, y: 0.52, z: -1.6, rotY: 0.4, scale: 1.15 },
      { kind: 'wine_bottles', x: 18.2, y: 1.06, z: -5.4, scale: 1.05 },
      { kind: 'pendant_lamp', x: 14.8, y: 4.6, z: -5.4, scale: 1.15, hangFromCeiling: true },
    ],
    npcs: [
      {
        id: 'highlands-dante',
        name: 'Dealer Dante',
        role: 'Exotic Hypercar Importer',
        x: 4.2,
        z: 3.4,
        yaw: -0.7,
        variantIndex: 11,
        lines: [
          'Dante: "Twin-turbo Italian carbon on the turntable — and an even faster boost contract waiting."',
        ],
      },
      {
        id: 'highlands-tasha',
        name: 'Fight Promoter Tasha',
        role: 'Underground Ring Promoter',
        x: 4.4,
        z: -6.6,
        yaw: -Math.PI * 0.5,
        variantIndex: 24,
        lines: [
          'Tasha: "First rule of the Highlands Neon Ring: keep your guard up and deliver the purses on time."',
        ],
      },
      {
        id: 'highlands-hector',
        name: 'Cornerman Hector',
        role: 'Track Coach & Cutman',
        x: -5.2,
        z: -6.8,
        yaw: Math.PI * 0.5,
        variantIndex: 16,
        lines: [
          'Hector: "North Bay Highlands switchbacks separate weekend cruisers from apex legends."',
        ],
      },
      {
        id: 'highlands-bruno',
        name: 'VIP Speculator Bruno',
        role: 'High-Roller Club Bartender',
        x: 16.4,
        z: -5.4,
        yaw: -Math.PI * 0.5,
        variantIndex: 35,
        uniform: 'bartender',
        actionCost: 30,
        actionToast: 'Bruno pours a Highlands nitro-citrus energy tonic (+HP)!',
        lines: ['Bruno: "Paddock passes and fight odds — everything moves fast up on the bluff."'],
      },
    ],
  }),

  // ─── 21. PELICAN REEF LIGHTHOUSE LOUNGE (PELICAN REEF ISLAND — 3-ROOM MARITIME HQ) ──
  makeVenue({
    id: 'pelican-lighthouse',
    name: 'Pelican Reef Lighthouse Lounge',
    districtLabel: 'Pelican Reef',
    accentColor: 0xff9f43,
    entranceX: 483.5,
    entranceZ: -380.0,
    outdoorExitYaw: -Math.PI * 0.5,
    storefront: {
      wallX: 486.0,
      centerZ: -380.0,
      facingSignX: -1,
      signText: 'PELICAN LIGHTHOUSE',
      subtitle: 'FRESNEL GALLERY · COAST WATCH · SMUGGLER COVE',
      style: 'lighthouse-lounge',
    },
    spawnX: 0,
    spawnZ: 10.0,
    spawnYaw: 0,
    exitX: 0,
    exitZ: 11.4,
    rooms: [
      {
        id: 'lantern-gallery',
        name: 'Fresnel Beacon & Maritime Gallery',
        shortLabel: 'LANTERN HALL',
        minX: -12,
        maxX: 12,
        minZ: 0,
        maxZ: 12,
        height: 5.4,
        floorColorA: '#e8e2d5',
        floorColorB: '#dcd4c4',
        floorMapTint: '#e2dacb',
        wallColor: 0xf6f1e6,
        ceilingColor: 0x162536,
        lightColor: 0xfff0cc,
        lightIntensity: 1.6,
        ambientIntensity: 0.9,
        floorRoughness: 0.24,
        floorPbr: 'marble',
        floorTint: 0xe6dfd2,
        wallPbr: 'plaster',
        wallTint: 0xf7f2e8,
        wainscotColor: 0x17314a,
        crownColor: 0xffcf5c,
        ceilingStyle: 'skylight',
      },
      {
        id: 'coast-watch-ops',
        name: 'Coast Watch Radar & Navigation Deck',
        shortLabel: 'COAST WATCH',
        minX: -12,
        maxX: 12,
        minZ: -16,
        maxZ: 0,
        height: 5.0,
        floorColorA: '#1c2836',
        floorColorB: '#243344',
        floorMapTint: '#1f2c3b',
        wallColor: 0x1f3042,
        ceilingColor: 0x101a26,
        lightColor: 0xc8f6ff,
        lightIntensity: 1.48,
        ambientIntensity: 0.8,
        floorRoughness: 0.36,
        floorPbr: 'concrete',
        floorTint: 0x526478,
        wallPbr: 'parquet',
        wallTint: 0x3b4d62,
        crownColor: 0x2cf3ff,
        ceilingStyle: 'rafters',
      },
      {
        id: 'smuggler-boathouse',
        name: "Reef Smuggler's Boathouse & Rum Bar",
        shortLabel: 'BOATHOUSE',
        minX: 12,
        maxX: 22,
        minZ: -14,
        maxZ: 2,
        height: 4.8,
        floorColorA: '#3d2a1c',
        floorColorB: '#4b3424',
        floorMapTint: '#412d1f',
        wallColor: 0x2c221b,
        ceilingColor: 0x18130f,
        lightColor: 0xffcb80,
        lightIntensity: 1.5,
        ambientIntensity: 0.82,
        floorRoughness: 0.44,
        floorPbr: 'parquet',
        floorTint: 0x8f6644,
        wallPbr: 'parquet',
        wallTint: 0x624a38,
        crownColor: 0xff9f43,
        ceilingStyle: 'rafters',
      },
    ],
    doorways: [
      { axis: 'z', coord: 0, min: -3.5, max: 3.5, height: 3.8, frameColor: 0x17314a, accentNeon: 0xffcf5c },
      { axis: 'x', coord: 12, min: -8.5, max: -3.5, height: 3.6, frameColor: 0x17314a, accentNeon: 0xff9f43 },
    ],
    windows: [
      { axis: 'z', coord: 12, min: -9.5, max: -3.2, sillY: 0.55, topY: 4.0, frameColor: 0x17314a, cols: 3 },
      { axis: 'z', coord: 12, min: 3.2, max: 9.5, sillY: 0.55, topY: 4.0, frameColor: 0x17314a, cols: 3 },
    ],
    colliders: [],
    props: [
      // Lantern Gallery
      { kind: 'lighthouse_fresnel_beacon', x: 0, z: 4.8, rotY: 0, scale: 1.25 },
      { kind: 'bronze_shark', x: -6.8, z: 5.4, rotY: 0.5, scale: 1.1 },
      { kind: 'surfboard_rack', x: 7.4, z: 5.4, rotY: -Math.PI * 0.5, scale: 1.1 },
      { kind: 'gallery_bench', x: -5.4, z: 9.6, rotY: 0.25, scale: 1.05 },
      { kind: 'gallery_bench', x: 5.4, z: 9.6, rotY: -0.25, scale: 1.05 },
      { kind: 'potted_plant_1', x: -10.4, z: 10.4, scale: 1.25 },
      { kind: 'potted_plant_1', x: 10.4, z: 10.4, scale: 1.25 },
      { kind: 'pendant_lamp', x: -5.8, y: 5.4, z: 6.0, scale: 1.2, hangFromCeiling: true },
      { kind: 'pendant_lamp', x: 5.8, y: 5.4, z: 6.0, scale: 1.2, hangFromCeiling: true },
      // Coast Watch Ops
      { kind: 'nautical_radar_station', x: 0, z: -13.2, rotY: 0, scale: 1.15 },
      { kind: 'smuggler_radio_rig', x: -7.2, z: -8.0, rotY: Math.PI * 0.5, scale: 1.08 },
      { kind: 'boat_helm_console', x: 7.4, z: -8.0, rotY: -Math.PI * 0.5, scale: 1.1 },
      { kind: 'tactical_workbench', x: -6.8, z: -14.2, rotY: 0, scale: 1.05 },
      { kind: 'cash_stash_briefcase', x: -6.8, y: 1.0, z: -14.2, rotY: 0.35, scale: 1.2 },
      { kind: 'helicopter_pad_beacon', x: 9.8, z: -14.2, scale: 0.95 },
      { kind: 'pendant_lamp', x: -4.8, y: 5.0, z: -7.6, scale: 1.2, hangFromCeiling: true },
      { kind: 'pendant_lamp', x: 4.8, y: 5.0, z: -7.6, scale: 1.2, hangFromCeiling: true },
      // Smuggler's Boathouse Bar
      { kind: 'cocktail_bar_set', x: 19.6, z: -6.0, rotY: -Math.PI * 0.5, scale: 1.05 },
      { kind: 'bar_stool', x: 17.8, z: -5.0, scale: 1.0 },
      { kind: 'bar_stool', x: 17.8, z: -7.0, scale: 1.0 },
      { kind: 'cargo_container_stack', x: 16.4, z: -12.0, rotY: 0.12, scale: 1.05 },
      { kind: 'diner_booth', x: 15.2, z: -0.4, rotY: Math.PI, scale: 1.0 },
      { kind: 'wine_bottles', x: 20.0, y: 1.06, z: -6.0, scale: 1.05 },
      { kind: 'neon_palm_sign', x: 14.0, z: -13.2, rotY: 0, scale: 0.95 },
      { kind: 'pendant_lamp', x: 16.8, y: 4.8, z: -6.0, scale: 1.15, hangFromCeiling: true },
    ],
    npcs: [
      {
        id: 'pelican-morgan',
        name: 'Keeper Morgan',
        role: 'Pelican Reef Lighthouse Keeper',
        x: -2.8,
        z: 5.6,
        yaw: 0.5,
        variantIndex: 13,
        lines: [
          'Morgan: "This brass Fresnel beam guides every captain from Key Sol to the open Atlantic."',
        ],
      },
      {
        id: 'pelican-mireya',
        name: 'Smuggler Queen Mireya',
        role: 'Outer Islands Syndicate Boss',
        x: 0.2,
        z: -9.8,
        yaw: 0,
        variantIndex: 20,
        lines: [
          'Mireya: "Four islands, five bridges, one blackout window. Think you can outrun Air-1?"',
        ],
      },
      {
        id: 'pelican-raul',
        name: 'Skipper Raul',
        role: 'Reef Boathouse Bartender',
        x: 18.2,
        z: -6.0,
        yaw: -Math.PI * 0.5,
        variantIndex: 33,
        uniform: 'bartender',
        actionCost: 25,
        actionToast: 'Raul pours a chilled Pelican Reef key-lime rum punch (+HP)!',
        lines: ['Raul: "Fast boats, faster cars, and cold key-lime rum — welcome to the outer reef."'],
      },
      {
        id: 'pelican-chloe',
        name: 'Diver Chloe',
        role: 'Reef Salvage Specialist',
        x: 5.4,
        z: -4.2,
        yaw: -0.8,
        variantIndex: 28,
        lines: ['Chloe: "The coral shelf east of Pelican Reef hides more sunken cargo than Port Sol."'],
      },
    ],
  }),

  // ─── 22. SOL COAST INTERNATIONAL AIRPORT TERMINAL (2-FLOOR, 8-HALL ~9,000 m² WALKABLE MAJOR TERMINAL!) ──
  makeVenue(AIRPORT_TERMINAL_CONFIG),
];

/** Returns the specific room the point (x, z) is inside on the given floor (or closest room on that floor). */
export function getInteriorRoomAt(def: InteriorDef, x: number, z: number, floor = 0): InteriorRoomDef {
  const candidates = def.rooms.filter((r) => (r.floor ?? 0) === floor);
  const pool = candidates.length > 0 ? candidates : def.rooms;
  for (const r of pool) {
    if (x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ) {
      return r;
    }
  }
  let best = pool[0];
  let bestDist = Infinity;
  for (const r of pool) {
    const cx = clamp(x, r.minX, r.maxX);
    const cz = clamp(z, r.minZ, r.maxZ);
    const d = Math.hypot(x - cx, z - cz);
    if (d < bestDist) {
      bestDist = d;
      best = r;
    }
  }
  return best;
}

export function findNearbyBuildingEntrance(x: number, z: number, maxRange = 3.8): InteriorDef | null {
  for (const def of INTERIORS) {
    if (distXZ(x, z, def.entranceX, def.entranceZ) <= maxRange) {
      return def;
    }
  }
  return null;
}

export function findNearbyInteriorNpc(
  def: InteriorDef,
  x: number,
  z: number,
  maxRange = 4.2,
  floor = 0,
): InteriorNpcDef | null {
  let best: InteriorNpcDef | null = null;
  let bestDist = maxRange;
  for (const npc of def.npcs) {
    if ((npc.floor ?? 0) !== floor) continue;
    if (npc.knockedOut || npc.hostile) continue;
    const d = distXZ(x, z, npc.x, npc.z);
    if (d <= bestDist) {
      bestDist = d;
      best = npc;
    }
  }
  return best;
}

function isPointInsideVenueFloor(
  def: InteriorDef,
  x: number,
  z: number,
  margin = 0.25,
  floor = 0,
): boolean {
  for (const r of def.rooms) {
    if ((r.floor ?? 0) !== floor) continue;
    if (x >= r.minX - margin && x <= r.maxX + margin && z >= r.minZ - margin && z <= r.maxZ + margin) {
      return true;
    }
  }
  return false;
}

/**
 * Steps player walking, sprinting, jumping & solid multi-room wall/door/furniture/NPC collisions.
 */
export type InteriorStepEvent =
  | 'tsa_blocked_no_ticket'
  | 'passport_blocked_domestic'
  | 'tsa_verified'
  | 'passport_verified'
  | null;

export interface InteriorStepOptions {
  dynamicSolidCircles?: readonly DynamicSolidCircle[];
  flightTicket?: PlayerFlightTicket | null;
}

export function stepPlayerInInterior(
  p: PlayerState,
  def: InteriorDef,
  input: FootMoveInput,
  dt: number,
  openDoorIds?: ReadonlySet<string>,
  options?: InteriorStepOptions,
): InteriorStepEvent {
  const safeDt = clamp(dt, 0.001, 0.05);
  if (p.koTimer > 0 || p.hp <= 0) {
    p.speed = 0;
    p.sprinting = false;
    p.blocking = false;
    p.fallPitch = -Math.PI * 0.48;
    return null;
  }

  const camFwd = forwardFromYaw(input.cameraYaw);
  const camRight = rightFromYaw(input.cameraYaw);

  let moveX = camFwd.x * input.forward + camRight.x * input.right;
  let moveZ = camFwd.z * input.forward + camRight.z * input.right;
  const moveLen = Math.hypot(moveX, moveZ);

  const allowSprint = input.sprint && !p.blocking && p.attackTimer <= 0;
  const blockDamp = p.blocking ? 0.58 : 1.0;
  const attackDamp = p.attackTimer > 0 ? 0.65 : 1.0;
  const maxSpeed = (allowSprint ? 7.6 : 4.6) * blockDamp * attackDamp;
  p.sprinting = allowSprint && moveLen > 0.1;

  if (moveLen > 0.05) {
    moveX /= moveLen;
    moveZ /= moveLen;
    if (p.attackTimer <= 0) {
      const targetYaw = yawFromDir(moveX, moveZ);
      p.yaw = lerpAngle(p.yaw, targetYaw, clamp(safeDt * 13, 0, 1));
    }
    p.speed = lerp(p.speed, maxSpeed, clamp(safeDt * 12, 0, 1));
  } else {
    p.speed = lerp(p.speed, 0, clamp(safeDt * 14, 0, 1));
    if (p.speed < 0.08) p.speed = 0;
  }

  const prevX = p.x;
  const prevZ = p.z;
  let nextX = p.x + moveX * p.speed * safeDt;
  let nextZ = p.z + moveZ * p.speed * safeDt;

  // Tight realistic human torso radius (28cm -> 56cm wide) so furniture never feels like an invisible forcefield!
  const radius = 0.28;
  const floor = getFloorFromPlayerY(p.y, def);

  // 2 passes resolve tight corners cleanly across walls, built-ins, and all individual 3D prop OBBs on this floor
  for (let pass = 0; pass < 2; pass++) {
    for (const wall of def.walls) {
      if ((wall.floor ?? 0) !== floor) continue;
      const res = resolveCircleAABB(nextX, nextZ, radius, wall);
      if (res.hit) {
        nextX += res.dx;
        nextZ += res.dz;
      }
    }
    // Closed hinged room doors are 100% solid — players cannot walk into locked suites or penthouses!
    for (const door of def.doors ?? []) {
      if (door.floor !== floor) continue;
      if (openDoorIds?.has(door.id)) continue;
      const doorBox: AABB =
        door.axis === 'x'
          ? { minX: door.coord - 0.14, maxX: door.coord + 0.14, minZ: door.min, maxZ: door.max, minY: 0, maxY: door.height }
          : { minX: door.min, maxX: door.max, minZ: door.coord - 0.14, maxZ: door.coord + 0.14, minY: 0, maxY: door.height };
      const res = resolveCircleAABB(nextX, nextZ, radius, doorBox);
      if (res.hit) {
        nextX += res.dx;
        nextZ += res.dz;
      }
    }
    for (const box of def.colliders) {
      if ((box.floor ?? 0) !== floor) continue;
      const res = resolveCircleAABB(nextX, nextZ, radius, box);
      if (res.hit) {
        nextX += res.dx;
        nextZ += res.dz;
      }
    }
    for (const obb of def.propColliders) {
      if ((obb.floor ?? 0) !== floor) continue;
      const res = resolveCircleOBB(nextX, nextZ, radius, obb);
      if (res.hit) {
        nextX += res.dx;
        nextZ += res.dz;
      }
    }
  }

  // Solid indoor NPC bodies on this floor (tight natural 60cm personal space)
  const npcMinDist = 0.6;
  for (const npc of def.npcs) {
    if ((npc.floor ?? 0) !== floor || npc.knockedOut) continue;
    const dx = nextX - npc.x;
    const dz = nextZ - npc.z;
    const d = Math.hypot(dx, dz);
    if (d < npcMinDist) {
      const nx = d > 0.001 ? dx / d : 0;
      const nz = d > 0.001 ? dz / d : 1;
      nextX = npc.x + nx * npcMinDist;
      nextZ = npc.z + nz * npcMinDist;
    }
  }

  // Solid dynamic simulated airport crowds (Police, TSA & Passport Officers, Travelers, Moms, Baby Strollers, Kids!)
  const dynCircles = options?.dynamicSolidCircles;
  if (dynCircles && dynCircles.length > 0) {
    for (let ci = 0; ci < dynCircles.length; ci++) {
      const c = dynCircles[ci];
      const minDist = radius + c.radius;
      const dx = nextX - c.x;
      const dz = nextZ - c.z;
      const d = Math.hypot(dx, dz);
      if (d < minDist) {
        const nx = d > 0.001 ? dx / d : 0;
        const nz = d > 0.001 ? dz / d : 1;
        nextX = c.x + nx * minDist;
        nextZ = c.z + nz * minDist;
      }
    }
  }

  // Airport Police Ticket-Gated TSA Security & International Terminal Passport Control Enforcement!
  let stepEvent: InteriorStepEvent = null;
  if (def.id === 'airport-terminal' && floor === 1) {
    const ticket = options?.flightTicket ?? null;
    if (!ticket) {
      // Without a valid boarding pass, Airport Police & TDC officers physically hold the line at Z = 7.85
      // so you CANNOT run past security without buying a ticket downstairs at Level 1 Ticketing!
      if (nextZ < 7.85 && nextZ > 2.2 && Math.abs(nextX) < 35.5) {
        nextZ = Math.max(nextZ, 7.85);
        stepEvent = 'tsa_blocked_no_ticket';
      } else if (Math.abs(nextX) < 5.0 && nextZ < 7.72 && nextZ > 6.8 && moveZ < -0.2) {
        stepEvent = 'tsa_blocked_no_ticket';
      }
    } else {
      // Ticketed traveler cleared TDC -> trigger boarding pass verification event!
      if (!ticket.tsaVerified && nextZ < 7.8 && nextZ > -6.0 && Math.abs(nextX) < 35.0) {
        stepEvent = 'tsa_verified';
      }
      // Dedicated International Terminal (Concourse B) Passport Control Enforcement at Z = -29.3!
      if (!ticket.isInternational) {
        if (nextZ < -29.3 && nextZ > -32.2 && nextX < -17.5 && nextX > -34.8) {
          nextZ = Math.max(nextZ, -29.3);
          stepEvent = 'passport_blocked_domestic';
        }
      } else if (!ticket.passportVerified && nextZ < -30.9 && nextX < -17.5 && nextX > -34.8) {
        stepEvent = 'passport_verified';
      }
    }
  }

  // 4. Safety guard: never escape outside the union of room footprints on this floor
  if (!isPointInsideVenueFloor(def, nextX, nextZ, 0.1, floor)) {
    nextX = prevX;
    nextZ = prevZ;
  }

  p.x = nextX;
  p.z = nextZ;
  p.vx = (nextX - prevX) / safeDt;
  p.vz = (nextZ - prevZ) / safeDt;

  const floorY = INTERIOR_ORIGIN_Y + floor * FLOOR_STRIDE_Y;
  if (input.jump && p.grounded) {
    p.vy = 6.2;
    p.grounded = false;
  }
  if (p.grounded) {
    p.y = floorY;
    p.vy = 0;
  } else {
    p.vy -= 22.0 * safeDt;
    p.y += p.vy * safeDt;
    if (p.y <= floorY) {
      p.y = floorY;
      p.vy = 0;
      p.grounded = true;
    }
  }

  p.walkedMeters += Math.hypot(p.x - prevX, p.z - prevZ);
  if (p.speed > 0.2 && p.grounded) {
    p.walkPhase += p.speed * safeDt * 1.35;
  }
  return stepEvent;
}

// ─── PROCEDURAL TEXTURES FOR FLOORS, ARTWORK, SIGNS & PANORAMIC WINDOW ────────

function createFloorTileTexture(colA: string, colB: string, grid = 4): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const cell = size / grid;
  for (let y = 0; y < grid; y++) {
    for (let x = 0; x < grid; x++) {
      ctx.fillStyle = (x + y) % 2 === 0 ? colA : colB;
      ctx.fillRect(x * cell, y * cell, cell, cell);
      ctx.strokeStyle = 'rgba(0,0,0,0.12)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x * cell, y * cell, cell, cell);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const signTextureCache = new Map<string, THREE.CanvasTexture>();

function createSignTexture(title: string, subtitle: string, bg: string, fg: string, accent: string): THREE.CanvasTexture {
  const cacheKey = `${title}|${subtitle}|${bg}|${fg}|${accent}`;
  const cached = signTextureCache.get(cacheKey);
  if (cached) return cached;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  // Brushed architectural metal/enamel sign plate with top specular sheen & recessed bevel
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, bg);
  grad.addColorStop(0.5, '#151820');
  grad.addColorStop(1, '#0b0d12');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 128);

  // Subtle brushed metal grain lines
  ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
  for (let y = 0; y < 128; y += 3) {
    ctx.fillRect(0, y, 512, 1);
  }

  // Refined thin architectural metallic trim rule (no chunky MS-Paint border!)
  ctx.strokeStyle = 'rgba(218, 198, 160, 0.45)';
  ctx.lineWidth = 2;
  ctx.strokeRect(10, 10, 492, 108);
  ctx.fillStyle = accent;
  ctx.globalAlpha = 0.72;
  ctx.fillRect(10, 10, 492, 3);
  ctx.globalAlpha = 1.0;

  // Drop shadow for backlit dimensional channel letters
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(0, 0, 0, 0.75)';
  ctx.font = '700 40px Georgia, "Times New Roman", serif';
  ctx.fillText(title, 258, 53);
  ctx.fillStyle = fg;
  ctx.fillText(title, 256, 51);

  ctx.fillStyle = 'rgba(225, 218, 206, 0.85)';
  ctx.font = '600 15px system-ui, -apple-system, sans-serif';
  ctx.fillText(subtitle.toUpperCase(), 256, 94);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  signTextureCache.set(cacheKey, tex);
  return tex;
}

function createGalleryArtworkTexture(seed: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 384;
  const ctx = c.getContext('2d')!;
  // Contemporary Wynwood mixed-media abstract gallery painting (layered impasto, geometric planes, gallery matte!)
  const palettes = [
    ['#1d242e', '#b84a39', '#d49a4a', '#e6dfd3', '#2e5f68'],
    ['#1a1e24', '#2b5862', '#c86b42', '#e8dec8', '#7a342e'],
    ['#242024', '#8c3b4a', '#c9a054', '#dfd8cc', '#384c60'],
    ['#1c2329', '#3b6472', '#a8523c', '#e4dccb', '#566b52'],
  ];
  const p = palettes[seed % palettes.length];
  ctx.fillStyle = p[0];
  ctx.fillRect(0, 0, 512, 384);

  // Layered painterly color fields & diagonal architectural slashes
  const g1 = ctx.createLinearGradient(0, 0, 512, 384);
  g1.addColorStop(0, p[0]);
  g1.addColorStop(0.55, p[4]);
  g1.addColorStop(1, p[0]);
  ctx.fillStyle = g1;
  ctx.fillRect(16, 16, 480, 352);

  for (let i = 0; i < 14; i++) {
    const t = ((seed * 17 + i * 31) % 100) / 100;
    const t2 = ((seed * 29 + i * 47) % 100) / 100;
    ctx.fillStyle = p[(i % 3) + 1];
    ctx.globalAlpha = 0.35 + (i % 3) * 0.2;
    ctx.save();
    ctx.translate(60 + t * 390, 50 + t2 * 280);
    ctx.rotate((t - 0.5) * 1.4);
    ctx.fillRect(-75, -24, 150, 48);
    ctx.restore();
  }
  ctx.globalAlpha = 1.0;

  // Fine gallery canvas framing & crisp museum border
  ctx.strokeStyle = '#14161a';
  ctx.lineWidth = 14;
  ctx.strokeRect(7, 7, 498, 370);
  ctx.strokeStyle = 'rgba(235, 228, 214, 0.55)';
  ctx.lineWidth = 2;
  ctx.strokeRect(16, 16, 480, 352);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ─── ARCHITECTURAL OUTDOOR STOREFRONT BUILDER (BOLTED TO REAL BUILDINGS!) ─────

interface OutdoorStorefrontHandle {
  group: THREE.Group;
  thresholdRing: THREE.Mesh;
  propMountSlots: { kind: InteriorPropKind; pos: THREE.Vector3; rotY: number; scale: number }[];
  phase: number;
  x: number;
  z: number;
}

function buildArchitecturalStorefront(def: InteriorDef, index: number): OutdoorStorefrontHandle {
  const sf = def.storefront;
  const gy = getGroundHeight(def.entranceX, def.entranceZ);
  const group = new THREE.Group();
  // Local +Z faces outward onto the sidewalk; local X runs along the building facade
  group.position.set(sf.wallX, gy, sf.centerZ);
  group.rotation.y = sf.facingSignX === 1 ? Math.PI * 0.5 : -Math.PI * 0.5;

  const propMountSlots: OutdoorStorefrontHandle['propMountSlots'] = [];

  const accentHex = `#${def.accentColor.toString(16).padStart(6, '0')}`;
  const signBg =
    sf.style === 'modern-gallery'
      ? '#14171f'
      : sf.style === 'cuban-cafe'
        ? '#4a2417'
        : sf.style === 'auto-customs' || sf.style === 'aviation-hangar' || sf.style === 'maritime-exchange'
          ? '#1a202b'
          : sf.style === 'reserve-bank' || sf.style === 'grand-casino' || sf.style === 'botanical-conservatory'
            ? '#0c2620'
            : sf.style === 'yacht-club' ||
                sf.style === 'metro-precinct' ||
                sf.style === 'lighthouse-lounge' ||
                sf.style === 'international-terminal'
              ? '#0e2438'
              : sf.style === 'observatory'
                ? '#1b172c'
                : sf.style === 'motorsport-club'
                  ? '#1a1026'
                  : sf.style === 'medical-center'
                    ? '#0f3340'
                : sf.style === 'surf-gym'
                  ? '#1a2834'
                  : sf.style === 'luxury-villa'
                    ? '#152a36'
                    : sf.style === 'sky-lounge' || sf.style === 'sound-studio'
                      ? '#1a1426'
                      : '#120d1f';
  const signTex = createSignTexture(sf.signText, sf.subtitle, signBg, '#ffffff', accentHex);

  const frameColor =
    sf.style === 'art-deco-hotel' ||
    sf.style === 'reserve-bank' ||
    sf.style === 'sky-lounge' ||
    sf.style === 'grand-casino' ||
    sf.style === 'sound-studio'
      ? 0xd6a54b
      : sf.style === 'neon-club' || sf.style === 'retro-arcade'
        ? 0x161422
        : sf.style === 'cuban-cafe'
          ? 0x5c341f
          : sf.style === 'yacht-club' ||
              sf.style === 'luxury-villa' ||
              sf.style === 'metro-precinct' ||
              sf.style === 'medical-center'
            ? 0x18344c
            : 0x1b1e28;
  const frameMat = new THREE.MeshStandardMaterial({
    color: frameColor,
    roughness: 0.28,
    metalness: sf.style === 'cuban-cafe' ? 0.15 : 0.72,
  });

  if (sf.style === 'metro-precinct') {
    // Discreet civic entrance: stone surround, steel-and-glass double doors with push bars,
    // frosted POLICE transom lettering, and one small wall plaque beside the door.
    // Real precincts do not project a glowing marquee over the sidewalk — no canopy, no big sign.
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x8f8a82, roughness: 0.8, metalness: 0.05 });
    for (const s of [-1, 1]) {
      const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.4, 3.7, 0.55), stoneMat);
      jamb.position.set(s * 1.85, 1.85, 0.42);
      group.add(jamb);
    }
    const header = new THREE.Mesh(new THREE.BoxGeometry(4.1, 0.55, 0.55), stoneMat);
    header.position.set(0, 3.85, 0.42);
    const step = new THREE.Mesh(new THREE.BoxGeometry(4.1, 0.14, 1.5), stoneMat);
    step.position.set(0, 0.07, 0.95);
    group.add(header, step);
    const doorGlassMat = new THREE.MeshPhysicalMaterial({
      color: 0x9fc4d8,
      roughness: 0.08,
      metalness: 0,
      transparent: true,
      opacity: 0.42,
    });
    for (const s of [-1, 1]) {
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(1.5, 3.1, 0.07), doorGlassMat);
      leaf.position.set(s * 0.78, 1.62, 0.3);
      group.add(leaf);
      const barGeo = new THREE.CylinderGeometry(0.035, 0.035, 1.15, 8);
      barGeo.rotateZ(Math.PI / 2);
      const bar = new THREE.Mesh(barGeo, frameMat);
      bar.position.set(s * 0.78, 1.05, 0.42);
      group.add(bar);
      const stile = new THREE.Mesh(new THREE.BoxGeometry(0.1, 3.1, 0.1), frameMat);
      stile.position.set(s * 1.5, 1.62, 0.31);
      group.add(stile);
    }
    const transomCanvas = document.createElement('canvas');
    transomCanvas.width = 512;
    transomCanvas.height = 112;
    const tCtx = transomCanvas.getContext('2d')!;
    tCtx.clearRect(0, 0, 512, 112);
    tCtx.fillStyle = 'rgba(216, 198, 160, 0.95)';
    tCtx.font = '700 64px Georgia, "Times New Roman", serif';
    tCtx.textAlign = 'center';
    tCtx.textBaseline = 'middle';
    tCtx.fillText('P O L I C E', 256, 58);
    const transomTex = new THREE.CanvasTexture(transomCanvas);
    transomTex.colorSpace = THREE.SRGBColorSpace;
    const transom = new THREE.Mesh(
      new THREE.PlaneGeometry(2.4, 0.52),
      new THREE.MeshBasicMaterial({ map: transomTex, transparent: true }),
    );
    transom.position.set(0, 3.3, 0.34);
    group.add(transom);
    const plaqueBack = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.72, 0.1), frameMat);
    plaqueBack.position.set(-2.85, 1.75, 0.3);
    const plaque = new THREE.Mesh(
      new THREE.PlaneGeometry(1.8, 0.6),
      new THREE.MeshBasicMaterial({ map: signTex }),
    );
    plaque.position.set(-2.85, 1.75, 0.36);
    group.add(plaqueBack, plaque);
    const lanternMat = new THREE.MeshStandardMaterial({
      color: 0xdfeaf5,
      emissive: 0xcfe2f2,
      emissiveIntensity: 0.9,
      roughness: 0.4,
    });
    for (const s of [-1, 1]) {
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.3, 0.14), lanternMat);
      lamp.position.set(s * 2.35, 2.95, 0.38);
      group.add(lamp);
    }
  } else {
    // Projecting 3D architectural entrance canopy + illuminated marquee sign mounted flush onto the real unified building front wall (z = 0.26)!
    const canopyW =
      sf.style === 'neon-club' || sf.style === 'retro-arcade'
        ? 6.8
        : sf.style === 'modern-gallery' || sf.style === 'reserve-bank' || sf.style === 'auto-customs'
          ? 6.4
          : 5.8;
    const canopyD = 1.72;
    const canopyY = 3.22;
    const canopySlab = new THREE.Mesh(
      new THREE.BoxGeometry(canopyW, 0.22, canopyD),
      frameMat,
    );
    canopySlab.position.set(0, canopyY, 0.26 + canopyD * 0.5);
    const canopyGlow = new THREE.Mesh(
      new THREE.BoxGeometry(canopyW + 0.08, 0.07, canopyD + 0.06),
      new THREE.MeshBasicMaterial({ color: def.accentColor }),
    );
    canopyGlow.position.set(0, canopyY - 0.13, 0.26 + canopyD * 0.5);
    group.add(canopySlab, canopyGlow);

    const signW = sf.style === 'neon-club' ? 6.6 : sf.style === 'modern-gallery' ? 6.2 : 5.6;
    const signH = 1.15;
    const signY = canopyY + 0.72;
    const signZ = 0.26 + canopyD;
    const signBack = new THREE.Mesh(new THREE.BoxGeometry(signW + 0.24, signH + 0.18, 0.22), frameMat);
    signBack.position.set(0, signY, signZ - 0.12);
    const signMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(signW, signH),
      new THREE.MeshBasicMaterial({ map: signTex }),
    );
    signMesh.position.set(0, signY, signZ + 0.01);
    group.add(signBack, signMesh);
  }

  // Real Poly Haven 3D sidewalk accents framing each bespoke Blender showcase entrance!
  if (sf.style === 'metro-precinct') {
    // Bollards guarding the doors (vehicle barrier), waiting bench, bicycle rack
    propMountSlots.push(
      { kind: 'prop_bollard', pos: new THREE.Vector3(-2.3, 0, 2.2), rotY: 0, scale: 1.0 },
      { kind: 'prop_bollard', pos: new THREE.Vector3(2.3, 0, 2.2), rotY: 0, scale: 1.0 },
      { kind: 'prop_park_bench', pos: new THREE.Vector3(4.4, 0, 1.9), rotY: 0, scale: 1.0 },
      { kind: 'prop_bike_rack', pos: new THREE.Vector3(-4.4, 0, 1.9), rotY: 0, scale: 1.0 },
    );
  } else if (sf.style === 'art-deco-hotel') {
    propMountSlots.push(
      { kind: 'potted_plant_1', pos: new THREE.Vector3(-2.1, 0, 1.8), rotY: 0, scale: 1.35 },
      { kind: 'potted_plant_1', pos: new THREE.Vector3(2.1, 0, 1.8), rotY: 0.9, scale: 1.35 },
    );
  } else if (sf.style === 'neon-club') {
    propMountSlots.push(
      { kind: 'potted_plant_2', pos: new THREE.Vector3(-3.0, 0, 1.4), rotY: 0, scale: 1.2 },
      { kind: 'potted_plant_2', pos: new THREE.Vector3(3.0, 0, 1.4), rotY: 1.4, scale: 1.2 },
    );
  } else if (sf.style === 'cuban-cafe') {
    propMountSlots.push(
      { kind: 'chalkboard', pos: new THREE.Vector3(-2.2, 0, 1.7), rotY: 0.35, scale: 1.05 },
      { kind: 'potted_plant_1', pos: new THREE.Vector3(2.3, 0, 1.6), rotY: 0.4, scale: 1.25 },
      { kind: 'bistro_table', pos: new THREE.Vector3(4.8, 0, 1.8), rotY: 0, scale: 0.85 },
      { kind: 'dining_chair', pos: new THREE.Vector3(3.8, 0, 1.8), rotY: Math.PI * 0.5, scale: 1.0 },
      { kind: 'dining_chair', pos: new THREE.Vector3(5.8, 0, 1.8), rotY: -Math.PI * 0.5, scale: 1.0 },
      { kind: 'bistro_table', pos: new THREE.Vector3(-4.8, 0, 1.8), rotY: 0, scale: 0.85 },
      { kind: 'dining_chair', pos: new THREE.Vector3(-5.8, 0, 1.8), rotY: Math.PI * 0.5, scale: 1.0 },
    );
  } else {
    propMountSlots.push(
      { kind: 'potted_plant_1', pos: new THREE.Vector3(-3.2, 0, 1.6), rotY: 0, scale: 1.3 },
      { kind: 'potted_plant_1', pos: new THREE.Vector3(3.2, 0, 1.6), rotY: 1.1, scale: 1.3 },
    );
  }

  // Crisp glowing doorway threshold ring right in front of the double doors
  const thresholdRing = new THREE.Mesh(
    new THREE.RingGeometry(0.85, 1.18, 28),
    new THREE.MeshBasicMaterial({
      color: def.accentColor,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    }),
  );
  thresholdRing.rotation.x = -Math.PI * 0.5;
  thresholdRing.position.set(0, 0.06, 2.5);
  group.add(thresholdRing);

  return { group, thresholdRing, propMountSlots, phase: index * 1.3, x: def.entranceX, z: def.entranceZ };
}

// ─── MULTI-ROOM INTERIOR ARCHITECTURE BUILDER ─────────────────────────────────

interface BuiltNpcHandle {
  def: InteriorNpcDef;
  root: THREE.Group;
  avatarRoot: THREE.Object3D | null;
  luggageRoot?: THREE.Group;
  rig: HumanRigController | null;
  personality: PersonPersonalityProfile;
  prevX: number;
  prevZ: number;
}

interface BuiltDoorHandle {
  def: InteriorDoorDef;
  pivotA: THREE.Group;
  pivotB?: THREE.Group;
  openProgress: number;
  readerLedMat?: THREE.MeshBasicMaterial;
  lastLedHex?: number;
}

interface PbrSurfaceBinding {
  mat: THREE.MeshStandardMaterial;
  key: InteriorTextureKey;
  tintHex: number;
}

interface RoomLightSpec {
  worldX: number;
  worldY: number;
  worldZ: number;
  color: number;
  intensity: number;
  distance: number;
  floor: number;
}

interface BuiltVenue {
  def: InteriorDef;
  group: THREE.Group;
  propsRoot: THREE.Group;
  propsByFloor: Map<number, THREE.Group>;
  pbrBindings: PbrSurfaceBinding[];
  fountainEffects: AnimatedFountainWater[];
  fountainFloors: number[];
  npcs: BuiltNpcHandle[];
  doors: BuiltDoorHandle[];
  /** Hinged doors + keycard readers; only rendered when the interior itself is (they're dozens of small boxes). */
  doorsRoot: THREE.Group;
  roomLights: RoomLightSpec[];
  roomLightsByFloor: Map<number, RoomLightSpec[]>;
  danceFloorMat?: THREE.MeshStandardMaterial;
  lasers?: THREE.Mesh[];
  monolithMats?: THREE.MeshStandardMaterial[];
  baggageClaim?: BaggageClaimSystem;
  airportLive?: AirportTerminalLiveSystem;
  airportSecurity?: AirportSecuritySystem;
  exitRing: THREE.Mesh;
  elevatorRings: THREE.Mesh[];
}

const EMPTY_ROOM_LIGHTS: RoomLightSpec[] = [];

function scaleGeoUvs(geo: THREE.BufferGeometry, repeatX: number, repeatY: number): THREE.BufferGeometry {
  const uv = geo.attributes.uv;
  if (uv) {
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, uv.getX(i) * repeatX, uv.getY(i) * repeatY);
    }
    uv.needsUpdate = true;
  }
  return geo;
}

/**
 * Merges all static meshes in `srcGroup` into `targetGroup`, collapsing hundreds of individual walls,
 * trim mouldings, beams, frames and glass panes into one draw per material. Plain PBR materials that
 * differ only by base colour are folded into one shared vertex-coloured material (venues build a
 * material per tint, so this roughly halves what a venue costs to draw). Materials in `keepIdentity`
 * (runtime-retextured surfaces), custom-shader and emissive materials keep their own identity.
 */
const foldedArchMaterials = new Map<string, THREE.Material>();
function mergeStaticArchitectureGroup(
  srcGroup: THREE.Group,
  targetGroup: THREE.Group,
  keepIdentity: ReadonlySet<THREE.Material>,
): void {
  srcGroup.updateMatrixWorld(true);
  interface ArchBucket {
    mat: THREE.Material;
    fold: boolean;
    geos: THREE.BufferGeometry[];
  }
  const buckets = new Map<string, ArchBucket>();
  const passthrough: THREE.Mesh[] = [];
  const seenGeos = new Set<THREE.BufferGeometry>();

  srcGroup.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mat = obj.material;
    if (Array.isArray(mat) || obj.matrixWorld.determinant() < 0) {
      passthrough.push(obj);
      return;
    }
    let geo: THREE.BufferGeometry = obj.geometry;
    if (seenGeos.has(geo)) geo = geo.clone();
    seenGeos.add(geo);
    geo.applyMatrix4(obj.matrixWorld);
    const foldSig = keepIdentity.has(mat) ? null : colorFoldSignature(mat);
    let key: string;
    if (foldSig) {
      const std = mat as THREE.MeshStandardMaterial;
      bakeColorIntoVertices(geo, std.color, std.vertexColors && Boolean(geo.getAttribute('color')));
      const attrs = Object.keys(geo.attributes).sort().join(',');
      key = `fold|${foldSig}|${attrs}`;
    } else {
      key = `id|${mat.uuid}`;
    }
    let bucket = buckets.get(key);
    if (!bucket) {
      let bucketMat: THREE.Material = mat;
      if (foldSig) {
        let shared = foldedArchMaterials.get(foldSig);
        if (!shared) {
          const m = (mat as THREE.MeshStandardMaterial).clone();
          m.color.setRGB(1, 1, 1);
          m.vertexColors = true;
          m.name = `${mat.name || 'arch'}-folded`;
          shared = m;
          foldedArchMaterials.set(foldSig, shared);
        }
        bucketMat = shared;
      }
      bucket = { mat: bucketMat, fold: Boolean(foldSig), geos: [] };
      buckets.set(key, bucket);
    }
    bucket.geos.push(geo);
  });

  for (const mesh of passthrough) {
    mesh.matrixWorld.decompose(mesh.position, mesh.quaternion, mesh.scale);
    targetGroup.add(mesh);
  }

  for (const bucket of buckets.values()) {
    const { mat, geos } = bucket;
    if (geos.length === 1) {
      targetGroup.add(new THREE.Mesh(geos[0], mat));
      continue;
    }
    const merged = mergeBakedGeometries(geos);
    if (merged) {
      for (const g of geos) g.dispose();
      targetGroup.add(new THREE.Mesh(merged, mat));
    } else {
      for (const g of geos) {
        targetGroup.add(new THREE.Mesh(g, mat));
      }
    }
  }
}

const rugMatCache = new Map<string, THREE.MeshStandardMaterial>();
function getRugMat(hex: number, roughness: number, offset: number): THREE.MeshStandardMaterial {
  const key = `${hex}|${roughness}|${offset}`;
  let m = rugMatCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color: hex,
      roughness,
      polygonOffset: true,
      polygonOffsetFactor: offset,
      polygonOffsetUnits: offset,
    });
    rugMatCache.set(key, m);
  }
  return m;
}

const sharedPlaqueBackMat = new THREE.MeshStandardMaterial({ color: 0xd9a84e, metalness: 0.88, roughness: 0.22 });
const sharedClosedDoorWoodMat = new THREE.MeshStandardMaterial({ color: 0x452617, roughness: 0.44, metalness: 0.1 });
const sharedShowerGlassMat = new THREE.MeshPhysicalMaterial({
  color: 0xdaf6ff,
  roughness: 0.06,
  metalness: 0.05,
  transparent: true,
  opacity: 0.34,
});
const sharedShowerChromeMat = new THREE.MeshStandardMaterial({ color: 0xd8e0e8, metalness: 0.94, roughness: 0.16 });
const sharedShowerMarbleMat = new THREE.MeshStandardMaterial({ color: 0xeee9e0, roughness: 0.2 });

export interface InteriorGraphicsOptions {
  lightBudget: 2 | 4 | 8;
  windowPeek: WindowPeekMode;
  buildingScale: number;
  fountainsAndBirds: boolean;
}

export interface InteriorSystemHandles {
  outdoorMarkersRoot: THREE.Group;
  attachGltfNpcs: (
    clonePedestrian: (variantIndex: number, uniform?: NpcUniformKind) => ClonedPerson | null,
  ) => void;
  attachGltfProps: (propsMap: Map<InteriorPropKind, THREE.Group>) => void;
  applyPbrTextures: (texMap: InteriorTextureMap) => void;
  setActiveInterior: (id: InteriorId | null) => void;
  applyGraphicsOptions: (opts: InteriorGraphicsOptions) => void;
  getDynamicSolidCircles: (id: InteriorId, floor: number) => readonly DynamicSolidCircle[];
  update: (
    elapsed: number,
    dt: number,
    activeId: InteriorId | null,
    playerX: number,
    playerZ: number,
    playerY?: number,
    openDoorIds?: ReadonlySet<string>,
    ownedKeycards?: ReadonlySet<string>,
    flightTicket?: PlayerFlightTicket | null,
  ) => void;
}

function addAreaRug(
  group: THREE.Group,
  cx: number,
  cz: number,
  w: number,
  d: number,
  mainHex: number,
  borderHex: number,
  baseY = 0,
): void {
  const outerGeo = new THREE.PlaneGeometry(w, d);
  outerGeo.rotateX(-Math.PI * 0.5);
  const outer = new THREE.Mesh(outerGeo, getRugMat(borderHex, 0.92, -1));
  outer.position.set(cx, baseY + 0.012, cz);

  const innerGeo = new THREE.PlaneGeometry(w - 0.34, d - 0.34);
  innerGeo.rotateX(-Math.PI * 0.5);
  const inner = new THREE.Mesh(innerGeo, getRugMat(mainHex, 0.95, -2));
  inner.position.set(cx, baseY + 0.024, cz);
  group.add(outer, inner);
}

function addRoomNumberPlaque(
  group: THREE.Group,
  x: number,
  y: number,
  z: number,
  rotY: number,
  roomNum: string,
  subtitle = 'SUITE',
): void {
  const tex = createSignTexture(roomNum, subtitle, '#1d1410', '#ffe6a8', '#d9a84e');
  const plaqueGroup = new THREE.Group();
  plaqueGroup.position.set(x, y, z);
  plaqueGroup.rotation.y = rotY;
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.3, 0.04), sharedPlaqueBackMat);
  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(0.5, 0.24),
    new THREE.MeshBasicMaterial({ map: tex }),
  );
  face.position.z = 0.025;
  plaqueGroup.add(back, face);
  group.add(plaqueGroup);
}

function addClosedHotelDoor(
  group: THREE.Group,
  x: number,
  baseY: number,
  z: number,
  rotY: number,
  roomNum: string,
): void {
  const doorGroup = new THREE.Group();
  doorGroup.position.set(x, baseY, z);
  doorGroup.rotation.y = rotY;
  const frame = new THREE.Mesh(new THREE.BoxGeometry(1.36, 2.48, 0.1), sharedPlaqueBackMat);
  frame.position.set(0, 1.24, 0.05);
  const slab = new THREE.Mesh(new THREE.BoxGeometry(1.18, 2.38, 0.08), sharedClosedDoorWoodMat);
  slab.position.set(0, 1.19, 0.09);
  const panelTop = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.9, 0.03), sharedPlaqueBackMat);
  panelTop.position.set(0, 1.72, 0.13);
  const panelBot = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.8, 0.03), sharedPlaqueBackMat);
  panelBot.position.set(0, 0.68, 0.13);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), sharedPlaqueBackMat);
  knob.position.set(0.42, 1.05, 0.18);
  doorGroup.add(frame, slab, panelTop, panelBot, knob);
  group.add(doorGroup);
  addRoomNumberPlaque(group, x, baseY + 1.88, z + (Math.cos(rotY) >= 0 ? 0.15 : -0.15), rotY, roomNum, 'DO NOT DISTURB');
}

function addGlassShower(
  group: THREE.Group,
  x: number,
  baseY: number,
  z: number,
  w: number,
  d: number,
  glassSide: 'west' | 'east',
): void {
  // Shower tray curb
  const tray = new THREE.Mesh(new THREE.BoxGeometry(w, 0.09, d), sharedShowerMarbleMat);
  tray.position.set(x, baseY + 0.045, z);
  group.add(tray);

  // Frameless tempered glass partition + chrome rail
  const gx = glassSide === 'west' ? x - w * 0.5 + 0.03 : x + w * 0.5 - 0.03;
  const panel = new THREE.Mesh(new THREE.BoxGeometry(0.05, 2.32, d), sharedShowerGlassMat);
  panel.position.set(gx, baseY + 1.25, z);
  const topBar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, d), sharedShowerChromeMat);
  topBar.position.set(gx, baseY + 2.41, z);
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.45, 10), sharedShowerChromeMat);
  handle.position.set(gx, baseY + 1.15, z + d * 0.25);

  // Overhead rain shower pipe & wide square chrome rain head!
  const riser = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.5, 10), sharedShowerChromeMat);
  riser.position.set(x, baseY + 1.72, z - d * 0.42);
  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.45, 10), sharedShowerChromeMat);
  arm.rotation.x = Math.PI * 0.5;
  arm.position.set(x, baseY + 2.42, z - d * 0.22);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.04, 0.32), sharedShowerChromeMat);
  head.position.set(x, baseY + 2.38, z);

  group.add(panel, topBar, handle, riser, arm, head);
}

function buildVenueGeometry(def: InteriorDef): BuiltVenue {
  const group = new THREE.Group();
  // Temporary container for all static non-animated architecture; merged by material at the end of buildVenueGeometry!
  const staticArch = new THREE.Group();
  // Anchor the unified building permanently at its real 3D world position & keep it visible at all times
  // so every window inside and outside is literally the exact same window at the exact same 3D coordinates!
  const anchor0 = getInteriorWorldAnchor(def, 0);
  group.position.set(anchor0.worldX, anchor0.worldY, anchor0.worldZ);
  group.rotation.y = anchor0.worldRotY;
  group.visible = true;
  const pbrBindings: PbrSurfaceBinding[] = [];
  const roomLights: RoomLightSpec[] = [];
  const cosAnchor = Math.cos(anchor0.worldRotY);
  const sinAnchor = Math.sin(anchor0.worldRotY);

  // Venue-scoped material caches to deduplicate hundreds of identical materials & enable static mesh batching
  const stdMatCache = new Map<string, THREE.MeshStandardMaterial>();
  const getStdMat = (
    color: number,
    roughness: number,
    metalness = 0,
    side: THREE.Side = THREE.FrontSide,
  ): THREE.MeshStandardMaterial => {
    const k = `${color}|${roughness}|${metalness}|${side}`;
    let m = stdMatCache.get(k);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color, roughness, metalness, side });
      stdMatCache.set(k, m);
    }
    return m;
  };
  const basicMatCache = new Map<string, THREE.MeshBasicMaterial>();
  const getBasicMat = (color: number, side: THREE.Side = THREE.FrontSide): THREE.MeshBasicMaterial => {
    const k = `${color}|${side}`;
    let m = basicMatCache.get(k);
    if (!m) {
      m = new THREE.MeshBasicMaterial({ color, side });
      basicMatCache.set(k, m);
    }
    return m;
  };
  const glassMatCache = new Map<string, THREE.MeshPhysicalMaterial>();
  const getGlassMat = (key: string, create: () => THREE.MeshPhysicalMaterial): THREE.MeshPhysicalMaterial => {
    let m = glassMatCache.get(key);
    if (!m) {
      m = create();
      glassMatCache.set(key, m);
    }
    return m;
  };
  const pbrMatCache = new Map<string, THREE.MeshStandardMaterial>();
  const getPbrMat = (
    key: InteriorTextureKey,
    fallbackColor: number,
    tintHex: number,
    roughness: number,
    metalness: number,
    fallbackFloorColors?: [string, string],
  ): THREE.MeshStandardMaterial => {
    const k = `${key}|${tintHex}|${roughness}|${metalness}`;
    let m = pbrMatCache.get(k);
    if (!m) {
      const opts: THREE.MeshStandardMaterialParameters = {
        color: fallbackFloorColors ? 0xffffff : fallbackColor,
        roughness,
        metalness,
        side: THREE.FrontSide,
      };
      if (fallbackFloorColors) {
        opts.map = createFloorTileTexture(fallbackFloorColors[0], fallbackFloorColors[1], 4);
      }
      m = new THREE.MeshStandardMaterial(opts);
      pbrMatCache.set(k, m);
      pbrBindings.push({ mat: m, key, tintHex });
    }
    return m;
  };

  const EXT_Z = -0.26;
  const getStoryExtH = (r: InteriorRoomDef): number =>
    def.id === 'hotel-solaire' || (def.id === 'airport-terminal' && (r.floor ?? 0) === 0)
      ? REAL_STORY_HEIGHT
      : r.height;

  const getRoomExteriorConfig = (
    r: InteriorRoomDef,
  ): { pbr: InteriorTextureKey; tint: number; trimHex: number; plinthHex: number } => {
  if (def.id === 'hotel-solaire') {
      return { pbr: 'plaster', tint: 0xe6ddd0, trimHex: 0x9b8976, plinthHex: 0x5c4f42 };
    }
    if (def.id === 'club-neon') {
      return { pbr: 'concrete', tint: 0x22252c, trimHex: 0x5a6878, plinthHex: 0x14171c };
    }
    if (def.id === 'cafe-habana') {
      return { pbr: 'plaster', tint: 0xdfd0ba, trimHex: 0x8f4c36, plinthHex: 0x543c2c };
    }
    if (def.id === 'sol-customs') {
      return { pbr: 'concrete', tint: 0x3a3f46, trimHex: 0x8a5838, plinthHex: 0x22262b };
    }
    if (def.id === 'biscayne-vault') {
      return { pbr: 'marble', tint: 0xdad3c6, trimHex: 0x6e6250, plinthHex: 0x2b3038 };
    }
    if (def.id === 'marina-charter') {
      return { pbr: 'plaster', tint: 0xe4e6e4, trimHex: 0x2a4459, plinthHex: 0x1f3344 };
    }
    if (def.id === 'neon-arcade') {
      return { pbr: 'concrete', tint: 0x2b2d36, trimHex: 0x6e4a5c, plinthHex: 0x1a1c22 };
    }
    if (def.id === 'keysol-safehouse') {
      return { pbr: 'plaster', tint: 0xe8e2d8, trimHex: 0x7b756b, plinthHex: 0xbcb4a8 };
    }
    if (def.id === 'bayview-penthouse') {
      return { pbr: 'marble', tint: 0x2e3138, trimHex: 0x8f7a56, plinthHex: 0x1d2026 };
    }
    if (def.id === 'emerald-casino') {
      return { pbr: 'marble', tint: 0x1b302a, trimHex: 0x9c8250, plinthHex: 0x12201c };
    }
    if (def.id === 'sol-precinct') {
      return { pbr: 'concrete', tint: 0xb9bcb4, trimHex: 0x4a5a68, plinthHex: 0x39424c };
    }
    if (def.id === 'biscayne-med') {
      return { pbr: 'plaster', tint: 0xe6eaec, trimHex: 0x4b7485, plinthHex: 0xbec9cf };
    }
    if (def.id === 'ocean-gym') {
      return { pbr: 'plaster', tint: 0xe5dcd0, trimHex: 0x7a685c, plinthHex: 0x455861 };
    }
    if (def.id === 'starlight-studio') {
      return { pbr: 'concrete', tint: 0x2e2c34, trimHex: 0x78656e, plinthHex: 0x1d1c22 };
    }
    if (def.id === 'port-hangar') {
      return { pbr: 'plaster', tint: 0xd8dfe6, trimHex: 0x162d4a, plinthHex: 0x5c646e };
    }
    if (def.id === 'airport-terminal') {
      return { pbr: 'plaster', tint: 0xe8edf4, trimHex: 0x162d4c, plinthHex: 0x454f5c };
    }
    if (def.id === 'port-exchange') {
      return { pbr: 'concrete', tint: 0x384048, trimHex: 0x527370, plinthHex: 0x232930 };
    }
    if (def.id === 'sunset-observatory') {
      return { pbr: 'marble', tint: 0xddd6cc, trimHex: 0x8c7754, plinthHex: 0x32343d };
    }
    if (def.id === 'grove-conservatory') {
      return { pbr: 'plaster', tint: 0xe6e0d4, trimHex: 0x3e6654, plinthHex: 0x2b4539 };
    }
    if (def.id === 'highlands-motorsport') {
      return { pbr: 'concrete', tint: 0x2c2e34, trimHex: 0x7c444c, plinthHex: 0x1b1d22 };
    }
    if (def.id === 'pelican-lighthouse') {
      return { pbr: 'plaster', tint: 0xe8e4dc, trimHex: 0x8c3c36, plinthHex: 0x283e50 };
    }
    if (r.id === 'darkroom') {
      return { pbr: 'concrete', tint: 0x242730, trimHex: 0x4c6270, plinthHex: 0x16181e };
    }
    if (r.id === 'studio') {
      return { pbr: 'brick', tint: 0x9c5e4a, trimHex: 0x2c3038, plinthHex: 0x1e2128 };
    }
    return { pbr: 'plaster', tint: 0xe4e2dc, trimHex: 0x2c3038, plinthHex: 0x343840 };
  };

  const extStoneMat = getStdMat(
    def.id === 'hotel-solaire' || def.id === 'keysol-safehouse' || def.id === 'pelican-lighthouse'
      ? 0xf4e6d8
      : def.id === 'club-neon' || def.id === 'neon-arcade' || def.id === 'highlands-motorsport'
        ? 0x12101e
        : def.id === 'cafe-habana'
          ? 0xc25435
          : def.id === 'biscayne-vault' || def.id === 'sunset-observatory'
            ? 0xdfd8c8
            : def.id === 'marina-charter' || def.id === 'port-exchange'
              ? 0x163854
              : def.id === 'grove-conservatory'
                ? 0x265442
                : def.id === 'sol-precinct'
                  ? 0x8f8a82
                  : def.id === 'sol-customs'
                    ? 0x232934
                : def.id === 'airport-terminal' || def.id === 'port-hangar'
                  ? 0xd0d6df
                  : def.id === 'bayview-penthouse'
                    ? 0x1f1b2c
                    : 0x262a35,
    0.58,
    0.14,
  );

  // 1. Build every individual room's PBR floor, architectural ceiling structure, exterior roof/terrace slabs & lighting!
  const maxVenueFloor = def.rooms.reduce((mx, r) => Math.max(mx, r.floor ?? 0), 0);
  for (let roomIdx = 0; roomIdx < def.rooms.length; roomIdx++) {
    const room = def.rooms[roomIdx];
    const rFloor = room.floor ?? 0;
    const baseY = getVisualFloorBaseY(rFloor);
    const storyExtH = getStoryExtH(room);
    const rw = room.maxX - room.minX;
    const rd = room.maxZ - room.minZ;
    const cx = (room.minX + room.maxX) * 0.5;
    const cz = (room.minZ + room.maxZ) * 0.5;
    const slabStagger = roomIdx * 0.0025;

    const floorMat = getPbrMat(
      room.floorPbr,
      0xffffff,
      room.floorTint ?? 0xffffff,
      room.floorRoughness ?? 0.4,
      room.floorMetalness ?? 0.08,
      [room.floorColorA, room.floorColorB],
    );

    const floorGeo = scaleGeoUvs(
      new THREE.BoxGeometry(rw, 0.12, rd),
      Math.max(2, rw / 2.2),
      Math.max(2, rd / 2.2),
    );
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.position.set(cx, baseY - 0.06, cz);
    staticArch.add(floor);

    // Exterior foundation plinth (Floor 0), clean inter-floor exterior belt course (upper floors), & top roof cap
    // Staggered by 3mm per room & kept strictly outside interior floor/ceiling planes so slabs NEVER Z-fight or flash!
    if (rFloor === 0) {
      const basePlinth = new THREE.Mesh(
        new THREE.BoxGeometry(rw + 0.56, 0.14, rd + 0.56),
        extStoneMat,
      );
      basePlinth.position.set(cx, baseY - 0.14 - slabStagger, cz);
      staticArch.add(basePlinth);
    } else {
      const beltSlab = new THREE.Mesh(
        new THREE.BoxGeometry(rw + 0.58, 0.14, rd + 0.58),
        extStoneMat,
      );
      beltSlab.position.set(cx, baseY - 0.08 - slabStagger, cz);
      staticArch.add(beltSlab);
    }
    // Add exterior roof cap to every top-floor room, every uncovered lower-floor setback wing,
    // AND any partially-exposed lower-floor terrace overhang (strictly excluding upper-floor footprints)!
    const upperRooms = def.rooms.filter((upper) => (upper.floor ?? 0) === rFloor + 1);
    const hasRoomAbove = upperRooms.some(
      (upper) =>
        Math.min(room.maxX, upper.maxX) > Math.max(room.minX, upper.minX) + 0.25 &&
        Math.min(room.maxZ, upper.maxZ) > Math.max(room.minZ, upper.minZ) + 0.25,
    );
    if (rFloor >= maxVenueFloor || !hasRoomAbove) {
      const roofCap = new THREE.Mesh(
        new THREE.BoxGeometry(rw + 0.62, 0.22, rd + 0.62),
        extStoneMat,
      );
      roofCap.position.set(cx, baseY + storyExtH + 0.11 + slabStagger, cz);
      staticArch.add(roofCap);
    } else {
      const exposedTerraces = subtractRects2D(
        { minX: room.minX, maxX: room.maxX, minZ: room.minZ, maxZ: room.maxZ },
        upperRooms.map((u) => ({ minX: u.minX, maxX: u.maxX, minZ: u.minZ, maxZ: u.maxZ })),
      );
      const terraceH = Math.max(0.1, Math.min(0.14, storyExtH - room.height - 0.015));
      for (const rect of exposedTerraces) {
        const padMinX = Math.abs(rect.minX - room.minX) < 0.05 ? 0.3 : 0;
        const padMaxX = Math.abs(rect.maxX - room.maxX) < 0.05 ? 0.3 : 0;
        const padMinZ = Math.abs(rect.minZ - room.minZ) < 0.05 ? 0.3 : 0;
        const padMaxZ = Math.abs(rect.maxZ - room.maxZ) < 0.05 ? 0.3 : 0;
        const x0 = rect.minX - padMinX;
        const x1 = rect.maxX + padMaxX;
        const z0 = rect.minZ - padMinZ;
        const z1 = rect.maxZ + padMaxZ;
        const tw = x1 - x0;
        const td = z1 - z0;
        if (tw < 0.15 || td < 0.15) continue;
        const terraceCap = new THREE.Mesh(new THREE.BoxGeometry(tw, terraceH, td), extStoneMat);
        terraceCap.position.set(
          (x0 + x1) * 0.5,
          baseY + storyExtH - terraceH * 0.5 - 0.005 - slabStagger,
          (z0 + z1) * 0.5,
        );
        staticArch.add(terraceCap);
      }
    }

    const ceilColorObj = new THREE.Color(room.ceilingColor);
    const isLightAiryCeiling = ceilColorObj.r + ceilColorObj.g + ceilColorObj.b > 1.8;
    const ceilMat = getStdMat(room.ceilingColor, 0.85, 0, THREE.DoubleSide);
    const finalCeilMat = isLightAiryCeiling
      ? (() => {
          const m = ceilMat.clone();
          m.emissive.copy(ceilColorObj);
          m.emissiveIntensity = 0.24;
          return m;
        })()
      : ceilMat;
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(rw, rd), finalCeilMat);
    ceil.rotation.x = Math.PI * 0.5;
    ceil.position.set(cx, baseY + room.height, cz);
    staticArch.add(ceil);

    // Architectural Ceiling Structure tailored per room style!
    const beamMat = getStdMat(
      room.ceilingStyle === 'rafters' || room.ceilingStyle === 'skylight' ? 0x452817 : room.crownColor ?? 0x262934,
      room.ceilingStyle === 'trusses' || room.ceilingStyle === 'gallery-track' ? 0.35 : 0.65,
      room.ceilingStyle === 'trusses' || room.ceilingStyle === 'gallery-track' ? 0.65 : 0.1,
    );

    if (room.ceilingStyle === 'coffered') {
      // Art Deco coffered ceiling grid: primary girders slightly deeper than cross-beams (zero Z-fighting!)
      const stepsX = Math.max(2, Math.round(rw / 4.5));
      for (let i = 1; i < stepsX; i++) {
        const bx = room.minX + (i / stepsX) * rw;
        const beam = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.22, rd - 0.36), beamMat);
        beam.position.set(bx, baseY + room.height - 0.13, cz);
        staticArch.add(beam);
      }
      const stepsZ = Math.max(2, Math.round(rd / 4.5));
      for (let j = 1; j < stepsZ; j++) {
        const bz = room.minZ + (j / stepsZ) * rd;
        const beam = new THREE.Mesh(new THREE.BoxGeometry(rw - 0.36, 0.17, 0.26), beamMat);
        beam.position.set(cx, baseY + room.height - 0.105, bz);
        staticArch.add(beam);
      }
    } else if (room.ceilingStyle === 'rafters' || room.ceilingStyle === 'skylight') {
      // Exposed timber ceiling rafters spanning cleanly inside crown molding
      const count = Math.max(3, Math.round(rd / 2.4));
      for (let i = 1; i < count; i++) {
        const bz = room.minZ + (i / count) * rd;
        const rafter = new THREE.Mesh(new THREE.BoxGeometry(rw - 0.36, 0.22, 0.18), beamMat);
        rafter.position.set(cx, baseY + room.height - 0.14, bz);
        staticArch.add(rafter);
      }
    } else if (room.ceilingStyle === 'trusses') {
      // Exposed industrial black steel ceiling trusses
      for (let bz = room.minZ + 3.2; bz < room.maxZ - 2.0; bz += 4.5) {
        const truss = new THREE.Mesh(new THREE.BoxGeometry(rw - 0.44, 0.34, 0.28), beamMat);
        truss.position.set(cx, baseY + room.height - 0.38, bz);
        staticArch.add(truss);
      }
    } else if (room.ceilingStyle === 'gallery-track') {
      // Contemporary museum black track-lighting rails + glowing recessed cans
      const railMat = getStdMat(0x161820, 0.3, 0.75);
      const glowMat = getBasicMat(0xfff6e0);
      for (const offset of [-0.26, 0.26]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(rw - 2.4, 0.08, 0.1), railMat);
        rail.position.set(cx, baseY + room.height - 0.18, cz + rd * offset);
        staticArch.add(rail);
        for (let sx = room.minX + 2.8; sx <= room.maxX - 2.8; sx += 3.2) {
          const spot = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.18, 10), railMat);
          spot.position.set(sx, baseY + room.height - 0.31, cz + rd * offset);
          const bulb = new THREE.Mesh(new THREE.CircleGeometry(0.068, 10), glowMat);
          bulb.rotation.x = Math.PI * 0.5;
          bulb.position.set(sx, baseY + room.height - 0.415, cz + rd * offset);
          staticArch.add(spot, bulb);
        }
      }
    } else if (room.ceilingStyle === 'neon-cove') {
      // Glowing perimeter neon ceiling cove strips
      const coveMat = getBasicMat(room.crownColor ?? 0xff2e93);
      const barN = new THREE.Mesh(new THREE.BoxGeometry(rw - 0.6, 0.07, 0.08), coveMat);
      barN.position.set(cx, baseY + room.height - 0.24, room.minZ + 0.18);
      const barS = new THREE.Mesh(new THREE.BoxGeometry(rw - 0.6, 0.07, 0.08), coveMat);
      barS.position.set(cx, baseY + room.height - 0.24, room.maxZ - 0.18);
      staticArch.add(barN, barS);
    }

    // Record room light coordinates for the shared 8-light floor-locked interior pool
    // (Large halls > 12m get 2 distributed ceiling lights; compact rooms get 1 centered light so EVERY floor
    //  fits 100% inside the 8-light pool with ZERO per-frame light swapping or flashing!)
    const isLargeHall = Math.max(rw, rd) > 12;
    const signs = isLargeHall ? [-1, 1] : [0];
    const spreadX = rw > rd ? rw * 0.24 : 0;
    const spreadZ = rd >= rw ? rd * 0.24 : 0;
    const intensityMult = isLargeHall ? 14 : 18;
    for (const sign of signs) {
      const lx = cx + sign * spreadX;
      const ly = baseY + room.height - 0.75;
      const lz = cz + sign * spreadZ;
      roomLights.push({
        worldX: anchor0.worldX + lx * cosAnchor + lz * sinAnchor,
        worldY: anchor0.worldY + ly,
        worldZ: anchor0.worldZ - lx * sinAnchor + lz * cosAnchor,
        color: room.lightColor,
        intensity: room.lightIntensity * intensityMult,
        distance: Math.max(rw, rd) * 1.65,
        floor: rFloor,
      });
    }
  }

  // 2. Build all perimeter & multi-room partition walls with photographic PBR textures,
  //    architectural wainscoting, chair rail, baseboards, crown molding, wall sconces,
  //    cohesive exterior architectural cladding, AND real 1-to-1 cut-out transparent glass windows!
  const exitRoom = getInteriorRoomAt(def, def.exitX, def.exitZ, 0);
  const exitWallZ = exitRoom.maxZ;
  const exitDoorCut: InteriorDoorwayDef = {
    floor: 0,
    axis: 'z',
    coord: exitWallZ,
    min: def.exitX - 1.6,
    max: def.exitX + 1.6,
    height: 2.8,
    frameColor: 0x1a1e2a,
  };
  const windowCuts: InteriorDoorwayDef[] = (def.windows ?? []).map((w) => ({
    floor: w.floor ?? 0,
    axis: w.axis,
    coord: w.coord,
    min: w.min,
    max: w.max,
    height: w.topY,
    frameColor: w.frameColor,
  }));
  const wallSegs = computeRoomWallSegments(def.rooms, [...def.doorways, exitDoorCut, ...windowCuts]);
  const baseboardMat = getStdMat(0x221a16, 0.48, 0.15);
  const sconceMetalMat = getStdMat(0xd4a44a, 0.22, 0.88);

  let extWallIdx = 0;
  for (const seg of wallSegs) {
    const len = seg.end - seg.start;
    if (len < 0.05) continue;
    const mid = (seg.start + seg.end) * 0.5;
    const room = seg.room;
    const baseY = getVisualFloorBaseY(seg.floor);
    const storyExtH = getStoryExtH(room);

    const wallMat = getPbrMat(
      room.wallPbr,
      seg.wallColor,
      room.wallTint ?? seg.wallColor,
      0.82,
      0,
    );

    const segGroup = new THREE.Group();
    if (seg.axis === 'x') {
      segGroup.position.set(seg.coord, baseY, mid);
      segGroup.rotation.y = seg.outwardSign > 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
    } else {
      segGroup.position.set(mid, baseY, seg.coord);
      segGroup.rotation.y = seg.outwardSign > 0 ? Math.PI : 0;
    }

    // Offset shared interior partition walls +1.5cm inward into their own room (3cm solid partition thickness!)
    // so adjacent rooms' opposite wall faces NEVER occupy the same plane or Z-fight!
    const inZ = seg.isExterior ? 0 : 0.015;
    const axisYStagger = seg.axis === 'x' ? 0.002 : 0;
    const axisZStagger = seg.axis === 'x' ? -0.002 : 0;

    // Main PBR textured interior wall plane (strictly FrontSide facing local +Z inward into room)
    const wallMesh = new THREE.Mesh(
      scaleGeoUvs(new THREE.PlaneGeometry(len, seg.height), Math.max(1, len / 2.6), Math.max(1, seg.height / 2.6)),
      wallMat,
    );
    wallMesh.position.set(0, seg.height * 0.5, inZ);
    segGroup.add(wallMesh);

    // Exterior architectural building facade skin (at z = -0.26, facing local -Z outward to the street!)
    if (seg.isExterior) {
      const extCfg = getRoomExteriorConfig(room);
      const hasRoomAt = (px: number, pz: number, fl: number): boolean =>
        def.rooms.some((o) => (o.floor ?? 0) === fl && px > o.minX && px < o.maxX && pz > o.minZ && pz < o.maxZ);
      // Extend BOTH Z-axis and X-axis exterior cladding by 0.26m ONLY at true convex outer corners
      // (never at window/door cuts and never through concave inner L-corners into adjacent rooms!)
      let extStart = 0;
      let extEnd = 0;
      if (seg.axis === 'z') {
        if (
          Math.abs(seg.start - room.minX) < 0.05 &&
          !hasRoomAt(seg.start - 0.12, seg.coord - seg.outwardSign * 0.12, seg.floor) &&
          !hasRoomAt(seg.start - 0.12, seg.coord + seg.outwardSign * 0.12, seg.floor)
        ) {
          extStart = 0.26;
        }
        if (
          Math.abs(seg.end - room.maxX) < 0.05 &&
          !hasRoomAt(seg.end + 0.12, seg.coord - seg.outwardSign * 0.12, seg.floor) &&
          !hasRoomAt(seg.end + 0.12, seg.coord + seg.outwardSign * 0.12, seg.floor)
        ) {
          extEnd = 0.26;
        }
      } else {
        if (
          Math.abs(seg.start - room.minZ) < 0.05 &&
          !hasRoomAt(seg.coord - seg.outwardSign * 0.12, seg.start - 0.12, seg.floor) &&
          !hasRoomAt(seg.coord + seg.outwardSign * 0.12, seg.start - 0.12, seg.floor)
        ) {
          extStart = 0.26;
        }
        if (
          Math.abs(seg.end - room.maxZ) < 0.05 &&
          !hasRoomAt(seg.coord - seg.outwardSign * 0.12, seg.end + 0.12, seg.floor) &&
          !hasRoomAt(seg.coord + seg.outwardSign * 0.12, seg.end + 0.12, seg.floor)
        ) {
          extEnd = 0.26;
        }
      }
      const extLen = len + extStart + extEnd;
      // Local +X runs along:
      //   axis='z', outwardSign=-1 (rotY=0)     -> +worldX
      //   axis='z', outwardSign=+1 (rotY=PI)    -> -worldX
      //   axis='x', outwardSign=-1 (rotY=+PI/2) -> -worldZ
      //   axis='x', outwardSign=+1 (rotY=-PI/2) -> +worldZ
      const extShiftX =
        seg.axis === 'z'
          ? seg.outwardSign > 0
            ? (extStart - extEnd) * 0.5
            : (extEnd - extStart) * 0.5
          : seg.outwardSign > 0
            ? (extEnd - extStart) * 0.5
            : (extStart - extEnd) * 0.5;
      const extZ = EXT_Z + (seg.axis === 'x' ? -0.004 : 0);
      const extMat = getPbrMat(extCfg.pbr, extCfg.tint, extCfg.tint, 0.72, 0);
      const extFace = new THREE.Mesh(
        scaleGeoUvs(new THREE.PlaneGeometry(extLen, storyExtH), Math.max(1, extLen / 2.8), Math.max(1, storyExtH / 2.8)),
        extMat,
      );
      extFace.rotation.y = Math.PI;
      extFace.position.set(extShiftX, storyExtH * 0.5, extZ);
      segGroup.add(extFace);

      const trimMat = getStdMat(extCfg.trimHex, 0.45, 0.25);
      const plinthMat = getStdMat(extCfg.plinthHex, 0.35, 0.45);

      const topFrieze = new THREE.Mesh(new THREE.BoxGeometry(extLen, 0.22, 0.08), trimMat);
      topFrieze.position.set(extShiftX, storyExtH - 0.14 + axisYStagger, extZ - 0.04);
      const botDado = new THREE.Mesh(new THREE.BoxGeometry(extLen, 0.32, 0.07), plinthMat);
      botDado.position.set(extShiftX, 0.18 + axisYStagger, extZ - 0.035);
      segGroup.add(topFrieze, botDado);

      if (def.id === 'hotel-solaire' && len >= 2.8) {
        const pilaster = new THREE.Mesh(new THREE.BoxGeometry(0.32, storyExtH, 0.12), trimMat);
        pilaster.position.set(0, storyExtH * 0.5, extZ - 0.06);
        segGroup.add(pilaster);
      } else if (def.id === 'club-neon' && len >= 3.2) {
        const neonCol = extWallIdx % 2 === 0 ? 0xff2e93 : 0x2cf3ff;
        const tube = new THREE.Mesh(
          new THREE.BoxGeometry(0.1, storyExtH - 0.8, 0.1),
          getBasicMat(neonCol),
        );
        tube.position.set(0, storyExtH * 0.5, extZ - 0.06);
        segGroup.add(tube);
      } else if (def.id === 'wynwood-gallery' && len >= 5.2) {
        const muralW = Math.min(6.4, len - 1.2);
        const muralH = Math.min(3.4, storyExtH - 1.4);
        const muralFrame = new THREE.Mesh(
          new THREE.BoxGeometry(muralW + 0.24, muralH + 0.24, 0.06),
          plinthMat,
        );
        muralFrame.position.set(0, storyExtH * 0.52, extZ - 0.03);
        const muralArt = new THREE.Mesh(
          new THREE.PlaneGeometry(muralW, muralH),
          new THREE.MeshBasicMaterial({ map: createGalleryArtworkTexture(extWallIdx) }),
        );
        muralArt.rotation.y = Math.PI;
        muralArt.position.set(0, storyExtH * 0.52, extZ - 0.07);
        segGroup.add(muralFrame, muralArt);
      }
      extWallIdx++;
    }

    // Inset trim ends cleanly + stagger X-axis vs Z-axis trim by 2mm so 90-degree room corners NEVER Z-fight!
    const trimLen = Math.max(0.05, len - (seg.axis === 'x' ? 0.26 : 0.04));

    // Baseboard trim (y: 0.01..0.19, proud of wall & clear of floor plane and wainscoting)
    const baseboard = new THREE.Mesh(new THREE.BoxGeometry(trimLen, 0.175, 0.046), baseboardMat);
    baseboard.position.set(0, 0.098 + axisYStagger, inZ + 0.048 + axisZStagger);
    segGroup.add(baseboard);

    // Architectural Wainscoting (y: 0.20..1.06) + Chair Rail (y: 1.07..1.15) with clean vertical separation!
    if (room.wainscotColor !== undefined) {
      const wainMat = getStdMat(room.wainscotColor, 0.55, 0.1);
      const wainPanel = new THREE.Mesh(new THREE.BoxGeometry(trimLen, 0.85, 0.028), wainMat);
      wainPanel.position.set(0, 0.625 + axisYStagger, inZ + 0.032 + axisZStagger);
      const rail = new THREE.Mesh(
        new THREE.BoxGeometry(trimLen, 0.075, 0.066),
        getStdMat(room.crownColor ?? room.wainscotColor, 0.32, 0.45),
      );
      rail.position.set(0, 1.11 + axisYStagger, inZ + 0.054 + axisZStagger);
      segGroup.add(wainPanel, rail);
    }

    // Crown Molding cleanly separated from ceiling & wall (zero Z-fighting!)
    if (room.crownColor !== undefined) {
      const crownMat = getStdMat(room.crownColor, 0.35, 0.3);
      const crown = new THREE.Mesh(new THREE.BoxGeometry(trimLen, 0.135, 0.095), crownMat);
      crown.position.set(0, seg.height - 0.105 - axisYStagger, inZ + 0.078 + axisZStagger);
      segGroup.add(crown);
    }

    // Architectural Wall Sconces spaced cleanly along longer walls!
    if (room.sconceColor !== undefined && len >= 4.2) {
      const glowMat = getBasicMat(room.sconceColor);
      const sconceCount = Math.min(3, Math.floor(len / 4.2));
      for (let si = 0; si < sconceCount; si++) {
        const sx = -len * 0.5 + ((si + 0.5) / sconceCount) * len;
        const backplate = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.36, 0.06), sconceMetalMat);
        backplate.position.set(sx, 2.35, inZ + 0.042);
        const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.06, 0.24, 10), glowMat);
        shade.position.set(sx, 2.42, inZ + 0.13);
        segGroup.add(backplate, shade);
      }
    }

    staticArch.add(segGroup);
  }

  // 2a. Seal EVERY exterior step-up clerestory (where a taller room rises above an adjacent shorter wing)
  //     AND place solid 3D exterior architectural corner columns at every convex, concave, diagonal, and step vertex!
  const clerestorySpans = computeExteriorClerestorySpans(def.rooms, getStoryExtH);
  for (const cl of clerestorySpans) {
    const baseY = getVisualFloorBaseY(cl.floor);
    const len = cl.end - cl.start;
    if (len < 0.05) continue;
    const mid = (cl.start + cl.end) * 0.5;
    const clH = cl.topY - cl.bottomY + 0.12;
    const clLocalY = cl.bottomY - 0.12 + clH * 0.5;
    const extCfg = getRoomExteriorConfig(cl.room);
    const extMat = getPbrMat(extCfg.pbr, extCfg.tint, extCfg.tint, 0.72, 0);
    const trimMat = getStdMat(extCfg.trimHex, 0.45, 0.25);

    const hasUpperRoomAt = (px: number, pz: number): boolean =>
      def.rooms.some(
        (o) =>
          (o.floor ?? 0) === cl.floor &&
          getStoryExtH(o) >= cl.topY - 0.04 &&
          px > o.minX &&
          px < o.maxX &&
          pz > o.minZ &&
          pz < o.maxZ,
      );

    let clExtStart = 0.04;
    let clExtEnd = 0.04;
    if (cl.axis === 'z') {
      if (
        !hasUpperRoomAt(cl.start - 0.12, cl.coord - cl.outwardSign * 0.12) &&
        !hasUpperRoomAt(cl.start - 0.12, cl.coord + cl.outwardSign * 0.12)
      ) {
        clExtStart = 0.26;
      }
      if (
        !hasUpperRoomAt(cl.end + 0.12, cl.coord - cl.outwardSign * 0.12) &&
        !hasUpperRoomAt(cl.end + 0.12, cl.coord + cl.outwardSign * 0.12)
      ) {
        clExtEnd = 0.26;
      }
    } else {
      if (
        !hasUpperRoomAt(cl.coord - cl.outwardSign * 0.12, cl.start - 0.12) &&
        !hasUpperRoomAt(cl.coord + cl.outwardSign * 0.12, cl.start - 0.12)
      ) {
        clExtStart = 0.26;
      }
      if (
        !hasUpperRoomAt(cl.coord - cl.outwardSign * 0.12, cl.end + 0.12) &&
        !hasUpperRoomAt(cl.coord + cl.outwardSign * 0.12, cl.end + 0.12)
      ) {
        clExtEnd = 0.26;
      }
    }
    const clLen = len + clExtStart + clExtEnd;
    const clShiftX =
      cl.axis === 'z'
        ? cl.outwardSign > 0
          ? (clExtStart - clExtEnd) * 0.5
          : (clExtEnd - clExtStart) * 0.5
        : cl.outwardSign > 0
          ? (clExtEnd - clExtStart) * 0.5
          : (clExtStart - clExtEnd) * 0.5;
    const axisYStagger = cl.axis === 'x' ? 0.002 : 0;
    const extZ = EXT_Z + (cl.axis === 'x' ? -0.004 : 0);

    const clGroup = new THREE.Group();
    if (cl.axis === 'x') {
      clGroup.position.set(cl.coord, baseY, mid);
      clGroup.rotation.y = cl.outwardSign > 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
    } else {
      clGroup.position.set(mid, baseY, cl.coord);
      clGroup.rotation.y = cl.outwardSign > 0 ? Math.PI : 0;
    }

    // Solid 0.21m-thick exterior clerestory wall (outer face flush with extZ, inner face strictly behind interior walls & doorway headers)
    const clWall = new THREE.Mesh(
      scaleGeoUvs(new THREE.BoxGeometry(clLen, clH, 0.21), Math.max(1, clLen / 2.8), Math.max(0.5, clH / 2.8)),
      extMat,
    );
    clWall.position.set(clShiftX, clLocalY, extZ + 0.105);
    const clFrieze = new THREE.Mesh(new THREE.BoxGeometry(clLen, 0.22, 0.08), trimMat);
    clFrieze.position.set(clShiftX, cl.topY - 0.14 + axisYStagger, extZ - 0.04);
    clGroup.add(clWall, clFrieze);
    staticArch.add(clGroup);
  }

  const cornerCols = computeExteriorCornerColumns(def.rooms, getStoryExtH);
  for (const col of cornerCols) {
    const baseY = getVisualFloorBaseY(col.floor);
    const y0 = baseY + col.bottomY - (col.bottomY > 0.05 ? 0.1 : 0.06);
    const y1 = baseY + col.topY + 0.06;
    const colH = Math.max(0.16, y1 - y0);
    const colW = 0.295;
    // Strictly inside the outside quadrant [0, +colW] -> ZERO intrusion into any interior room!
    const cx = col.x + col.qx * (colW * 0.5);
    const cz = col.z + col.qz * (colW * 0.5);
    const extCfg = getRoomExteriorConfig(col.room);
    const extMat = getPbrMat(extCfg.pbr, extCfg.tint, extCfg.tint, 0.72, 0);
    const trimMat = getStdMat(extCfg.trimHex, 0.45, 0.25);
    const plinthMat = getStdMat(extCfg.plinthHex, 0.35, 0.45);

    const post = new THREE.Mesh(
      scaleGeoUvs(new THREE.BoxGeometry(colW, colH, colW), 0.25, Math.max(0.5, colH / 2.8)),
      extMat,
    );
    post.position.set(cx, (y0 + y1) * 0.5, cz);
    staticArch.add(post);

    // Wrap top frieze & ground plinth shoe cleanly around every exterior corner column (strictly in outside quadrant [0, +0.35])
    const trimW = 0.35;
    const tcx = col.x + col.qx * (trimW * 0.5);
    const tcz = col.z + col.qz * (trimW * 0.5);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(trimW, 0.23, trimW), trimMat);
    cap.position.set(tcx, baseY + col.topY - 0.14 + 0.004, tcz);
    staticArch.add(cap);
    if (col.bottomY < 0.05) {
      const shoe = new THREE.Mesh(new THREE.BoxGeometry(trimW, 0.33, trimW), plinthMat);
      shoe.position.set(tcx, baseY + 0.18 + 0.004, tcz);
      staticArch.add(shoe);
    }
  }

  // 2b. Build real 1-to-1 cut-out Transparent Architectural Windows shared identically between inside (z=0) and outside (z=-0.26)!
  for (const win of def.windows ?? []) {
    const winFloor = win.floor ?? 0;
    const baseY = getVisualFloorBaseY(winFloor);
    const span = win.max - win.min;
    const mid = (win.min + win.max) * 0.5;
    if (span < 0.1) continue;

    const ownerRoom = def.rooms.find(
      (r) =>
        (r.floor ?? 0) === winFloor &&
        (win.axis === 'x'
          ? (Math.abs(r.minX - win.coord) < 0.08 || Math.abs(r.maxX - win.coord) < 0.08) &&
            mid >= r.minZ &&
            mid <= r.maxZ
          : (Math.abs(r.minZ - win.coord) < 0.08 || Math.abs(r.maxZ - win.coord) < 0.08) &&
            mid >= r.minX &&
            mid <= r.maxX),
    );
    if (!ownerRoom) continue;

    const storyExtH = getStoryExtH(ownerRoom);
    const extCfg = getRoomExteriorConfig(ownerRoom);
    const extTrimMat = getStdMat(extCfg.trimHex, 0.45, 0.25);
    const extPlinthMat = getStdMat(extCfg.plinthHex, 0.35, 0.45);

    const outwardSign: 1 | -1 =
      win.axis === 'x'
        ? Math.abs(ownerRoom.maxX - win.coord) < 0.08
          ? 1
          : -1
        : Math.abs(ownerRoom.maxZ - win.coord) < 0.08
          ? 1
          : -1;

    const winSlotGroup = new THREE.Group();
    if (win.axis === 'x') {
      winSlotGroup.position.set(win.coord, baseY, mid);
      winSlotGroup.rotation.y = outwardSign > 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
    } else {
      winSlotGroup.position.set(mid, baseY, win.coord);
      winSlotGroup.rotation.y = outwardSign > 0 ? Math.PI : 0;
    }

    // Lower wall apron below the window sill (0 .. win.sillY): interior face at z=0, exterior face at z=-0.26!
    const winTrimLen = Math.max(0.05, span - 0.06);
    const winAxisY = win.axis === 'x' ? 0.002 : 0;
    const winAxisZ = win.axis === 'x' ? -0.002 : 0;
    const winExtZ = EXT_Z + (win.axis === 'x' ? -0.004 : 0);
    if (win.sillY > 0.05) {
      const lowMat = getPbrMat(
        ownerRoom.wallPbr,
        ownerRoom.wallColor,
        ownerRoom.wallTint ?? ownerRoom.wallColor,
        0.82,
        0,
      );
      const lowWall = new THREE.Mesh(
        scaleGeoUvs(new THREE.PlaneGeometry(span, win.sillY), Math.max(1, span / 2.6), Math.max(0.25, win.sillY / 2.6)),
        lowMat,
      );
      lowWall.position.set(0, win.sillY * 0.5, 0);
      const base = new THREE.Mesh(new THREE.BoxGeometry(winTrimLen, 0.175, 0.046), baseboardMat);
      base.position.set(0, 0.098 + winAxisY, 0.048 + winAxisZ);

      const extLowMat = getPbrMat(extCfg.pbr, extCfg.tint, extCfg.tint, 0.72, 0);
      const extLowWall = new THREE.Mesh(
        scaleGeoUvs(new THREE.PlaneGeometry(span, win.sillY), Math.max(1, span / 2.8), Math.max(0.25, win.sillY / 2.8)),
        extLowMat,
      );
      extLowWall.rotation.y = Math.PI;
      extLowWall.position.set(0, win.sillY * 0.5, winExtZ);
      const botDado = new THREE.Mesh(new THREE.BoxGeometry(span - 0.02, Math.min(0.32, win.sillY), 0.07), extPlinthMat);
      botDado.position.set(0, Math.min(0.18, win.sillY * 0.5) + winAxisY, winExtZ - 0.035);
      winSlotGroup.add(lowWall, base, extLowWall, botDado);

      if (ownerRoom.wainscotColor !== undefined && win.sillY >= 0.45) {
        const wH = Math.min(0.85, win.sillY - 0.21);
        const wainMat = getStdMat(ownerRoom.wainscotColor, 0.55, 0.1);
        const wainPanel = new THREE.Mesh(new THREE.BoxGeometry(winTrimLen, wH, 0.028), wainMat);
        wainPanel.position.set(0, 0.2 + wH * 0.5 + winAxisY, 0.032 + winAxisZ);
        winSlotGroup.add(wainPanel);
      }
    }

    // Upper wall spandrel above the window head (win.topY .. ownerRoom.height inside, win.topY .. storyExtH outside)!
    const topH = ownerRoom.height - win.topY;
    if (topH > 0.05) {
      const topMat = getPbrMat(
        ownerRoom.wallPbr,
        ownerRoom.wallColor,
        ownerRoom.wallTint ?? ownerRoom.wallColor,
        0.82,
        0,
      );
      const topWall = new THREE.Mesh(
        scaleGeoUvs(new THREE.PlaneGeometry(span, topH), Math.max(1, span / 2.6), Math.max(0.25, topH / 2.6)),
        topMat,
      );
      topWall.position.set(0, win.topY + topH * 0.5, 0);
      winSlotGroup.add(topWall);

      if (ownerRoom.crownColor !== undefined) {
        const crownMat = getStdMat(ownerRoom.crownColor, 0.35, 0.3);
        const crown = new THREE.Mesh(new THREE.BoxGeometry(winTrimLen, 0.135, 0.095), crownMat);
        crown.position.set(0, ownerRoom.height - 0.105 - winAxisY, 0.078 + winAxisZ);
        winSlotGroup.add(crown);
      }
    }

    const extTopH = storyExtH - win.topY;
    if (extTopH > 0.05) {
      const extTopMat = getPbrMat(extCfg.pbr, extCfg.tint, extCfg.tint, 0.72, 0);
      const extTopWall = new THREE.Mesh(
        scaleGeoUvs(new THREE.PlaneGeometry(span, extTopH), Math.max(1, span / 2.8), Math.max(0.25, extTopH / 2.8)),
        extTopMat,
      );
      extTopWall.rotation.y = Math.PI;
      extTopWall.position.set(0, win.topY + extTopH * 0.5, winExtZ);
      const topFrieze = new THREE.Mesh(new THREE.BoxGeometry(span - 0.02, 0.22, 0.08), extTrimMat);
      topFrieze.position.set(0, storyExtH - 0.14 + winAxisY, winExtZ - 0.04);
      winSlotGroup.add(extTopWall, topFrieze);
    }

    // Transparent Architectural Glass Pane(s) + 3D Casing bridging z = +0.04 (inside) to z = -0.30 (outside)!
    const winH = Math.max(0.2, win.topY - win.sillY);
    const winCY = (win.sillY + win.topY) * 0.5;
    const isClubTint = def.id === 'club-neon' && win.exteriorOpacity !== undefined;
    const frameMat = getStdMat(
      isClubTint ? 0x11131c : win.frameColor,
      isClubTint ? 0.22 : 0.32,
      isClubTint ? 0.85 : 0.55,
    );

    if (win.exteriorOpacity !== undefined) {
      // Intentionally treated darker exterior-tinted window (e.g. Club Neon mirror-smoked privacy glass or Hotel bath tint):
      // Inward-facing clear/smoked film pane + outward-facing high-gloss mirror-tinted privacy pane at the exact same opening!
      const inCol = win.tintColor ?? 0xd8f0ff;
      const inOp = win.opacity ?? 0.22;
      const inGlassMat = getGlassMat(`in|${inCol}|${inOp}`, () =>
        new THREE.MeshPhysicalMaterial({
          color: inCol,
          roughness: 0.05,
          metalness: 0.12,
          transparent: true,
          opacity: inOp,
          clearcoat: 1.0,
          side: THREE.FrontSide,
          depthWrite: false,
        }),
      );
      const outCol = win.exteriorTintColor ?? 0x060a14;
      const outOp = win.exteriorOpacity;
      const outGlassMat = getGlassMat(`out|${outCol}|${outOp}|${isClubTint ? 1 : 0}`, () =>
        new THREE.MeshPhysicalMaterial({
          color: outCol,
          roughness: isClubTint ? 0.04 : 0.06,
          metalness: isClubTint ? 0.82 : 0.42,
          transparent: true,
          opacity: outOp,
          clearcoat: 1.0,
          clearcoatRoughness: 0.03,
          envMapIntensity: isClubTint ? 2.2 : 1.3,
          side: THREE.FrontSide,
          depthWrite: false,
        }),
      );
      const paneIn = new THREE.Mesh(new THREE.PlaneGeometry(span, winH), inGlassMat);
      paneIn.position.set(0, winCY, -0.09);
      const paneOut = new THREE.Mesh(new THREE.PlaneGeometry(span, winH), outGlassMat);
      paneOut.rotation.y = Math.PI;
      paneOut.position.set(0, winCY, -0.17);
      winSlotGroup.add(paneIn, paneOut);
    } else {
      // Standard crystal-clear window: identical transparency from both inside and outside!
      const clrCol = win.tintColor ?? 0xd8f0ff;
      const clrOp = win.opacity ?? 0.18;
      const clearGlassMat = getGlassMat(`clr|${clrCol}|${clrOp}`, () =>
        new THREE.MeshPhysicalMaterial({
          color: clrCol,
          roughness: 0.04,
          metalness: 0.08,
          transparent: true,
          opacity: clrOp,
          clearcoat: 1.0,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(span, winH), clearGlassMat);
      pane.position.set(0, winCY, -0.13);
      winSlotGroup.add(pane);
    }

    // Full-depth 3D window header, sill, side jambs & mullions spanning from interior (+0.05) to exterior (-0.31)
    const topBar = new THREE.Mesh(new THREE.BoxGeometry(span + 0.24, 0.14, 0.36), frameMat);
    topBar.position.set(0, win.topY, -0.13);
    const botSill = new THREE.Mesh(new THREE.BoxGeometry(span + 0.32, 0.14, 0.42), frameMat);
    botSill.position.set(0, win.sillY, -0.13);
    winSlotGroup.add(topBar, botSill);

    const cols = win.cols ?? 3;
    for (let i = 0; i <= cols; i++) {
      const mx = -span * 0.5 + (i / cols) * span;
      const isEdge = i === 0 || i === cols;
      const mull = new THREE.Mesh(
        new THREE.BoxGeometry(isEdge ? 0.12 : 0.085, winH + 0.08, isEdge ? 0.36 : 0.3),
        frameMat,
      );
      mull.position.set(mx, winCY, -0.13);
      winSlotGroup.add(mull);
    }
    const midBar = new THREE.Mesh(new THREE.BoxGeometry(span, 0.07, 0.26), frameMat);
    midBar.position.set(0, winCY + winH * 0.16, -0.13);
    winSlotGroup.add(midBar);

    // Venue-specific exterior window architectural treatments on the outside face (z < -0.26)
  if (def.id === 'hotel-solaire') {
      const coralEyebrowMat = getStdMat(0xf6b8be, 0.65);
      const eyebrow = new THREE.Mesh(new THREE.BoxGeometry(span + 0.85, 0.22, 0.78), coralEyebrowMat);
      eyebrow.position.set(0, win.topY + 0.18, EXT_Z - 0.36);
      winSlotGroup.add(eyebrow);

      if (winFloor >= 1) {
        const balcSlabMat = getStdMat(0xf7eee4, 0.68);
        const balcGlassMat = getGlassMat('balc', () =>
          new THREE.MeshPhysicalMaterial({
            color: 0xd8f0ff,
            roughness: 0.05,
            transparent: true,
            opacity: 0.22,
            side: THREE.DoubleSide,
            depthWrite: false,
          }),
        );
        const balcSlab = new THREE.Mesh(new THREE.BoxGeometry(span + 0.56, 0.16, 0.85), balcSlabMat);
        balcSlab.position.set(0, 0.08, EXT_Z - 0.42);
        const balcGlass = new THREE.Mesh(new THREE.BoxGeometry(span + 0.44, 0.86, 0.05), balcGlassMat);
        balcGlass.position.set(0, 0.58, EXT_Z - 0.8);
        const balcRail = new THREE.Mesh(new THREE.BoxGeometry(span + 0.52, 0.06, 0.08), frameMat);
        balcRail.position.set(0, 1.03, EXT_Z - 0.8);
        winSlotGroup.add(balcSlab, balcGlass, balcRail);
      }
    } else if (def.id === 'club-neon') {
      const neonMat = getBasicMat(win.frameColor);
      const neonTop = new THREE.Mesh(new THREE.BoxGeometry(span + 0.28, 0.08, 0.08), neonMat);
      neonTop.position.set(0, win.topY + 0.12, EXT_Z - 0.06);
      const neonBot = new THREE.Mesh(new THREE.BoxGeometry(span + 0.28, 0.06, 0.08), neonMat);
      neonBot.position.set(0, win.sillY - 0.1, EXT_Z - 0.06);
      winSlotGroup.add(neonTop, neonBot);
    } else if (def.id === 'cafe-habana') {
      const awningMat = getStdMat(0xc25435, 0.7);
      const awning = new THREE.Mesh(new THREE.BoxGeometry(span + 0.48, 0.14, 0.82), awningMat);
      awning.rotation.x = -0.24;
      awning.position.set(0, win.topY + 0.22, EXT_Z - 0.38);
      winSlotGroup.add(awning);
    }

    staticArch.add(winSlotGroup);
  }

  // 3. Build architectural Doorway Archways, Frames & Upper Header Transoms (zero gaps to void!)
  for (const dw of def.doorways) {
    const dwFloor = dw.floor ?? 0;
    const baseY = getVisualFloorBaseY(dwFloor);
    const span = dw.max - dw.min;
    const mid = (dw.min + dw.max) * 0.5;
    const frameMat = getStdMat(dw.frameColor, 0.3, 0.65);

    const adjacentRooms = def.rooms.filter(
      (r) =>
        (r.floor ?? 0) === dwFloor &&
        (dw.axis === 'x'
          ? Math.abs(r.minX - dw.coord) < 0.1 || Math.abs(r.maxX - dw.coord) < 0.1
          : Math.abs(r.minZ - dw.coord) < 0.1 || Math.abs(r.maxZ - dw.coord) < 0.1),
    );
    const maxH = Math.max(...adjacentRooms.map((r) => r.height), dw.height + 0.4);
    const headerH = Math.max(0.25, maxH - dw.height);

    const header = new THREE.Mesh(
      new THREE.BoxGeometry(dw.axis === 'z' ? span - 0.04 : 0.08, headerH - 0.04, dw.axis === 'x' ? span - 0.04 : 0.08),
      getStdMat(adjacentRooms[0]?.wallColor ?? 0x222530, 0.78),
    );
    const lintel = new THREE.Mesh(
      new THREE.BoxGeometry(dw.axis === 'z' ? span + 0.32 : 0.44, 0.22, dw.axis === 'x' ? span + 0.32 : 0.44),
      frameMat,
    );

    const jambH = dw.height - 0.012;
    if (dw.axis === 'x') {
      header.position.set(dw.coord, baseY + dw.height + headerH * 0.5, mid);
      lintel.position.set(dw.coord, baseY + dw.height, mid);
      for (const edgeZ of [dw.min, dw.max]) {
        const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.26, jambH, 0.18), frameMat);
        jamb.position.set(dw.coord, baseY + 0.008 + jambH * 0.5, edgeZ);
        staticArch.add(jamb);
      }
    } else {
      header.position.set(mid, baseY + dw.height + headerH * 0.5, dw.coord);
      lintel.position.set(mid, baseY + dw.height, dw.coord);
      for (const edgeX of [dw.min, dw.max]) {
        const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.18, jambH, 0.26), frameMat);
        jamb.position.set(edgeX, baseY + 0.008 + jambH * 0.5, dw.coord);
        staticArch.add(jamb);
      }
    }
    staticArch.add(header, lintel);

    if (dw.accentNeon) {
      const neonMat = getBasicMat(dw.accentNeon);
      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(dw.axis === 'z' ? span : 0.48, 0.08, dw.axis === 'x' ? span : 0.48),
        neonMat,
      );
      strip.position.set(dw.axis === 'x' ? dw.coord : mid, baseY + dw.height - 0.08, dw.axis === 'x' ? mid : dw.coord);
      staticArch.add(strip);
    }
  }

  // 3b. Build real 3D Animated Hinged Room Doors & Electronic Keycard Readers!
  const doors: BuiltDoorHandle[] = [];
  const doorsRoot = new THREE.Group();
  group.add(doorsRoot);
  const doorWoodMat = new THREE.MeshStandardMaterial({ color: 0x452516, roughness: 0.4, metalness: 0.12 });
  const doorBrassMat = new THREE.MeshStandardMaterial({ color: 0xe0b452, roughness: 0.2, metalness: 0.92 });
  const readerBodyMat = new THREE.MeshStandardMaterial({ color: 0x161922, roughness: 0.3, metalness: 0.7 });

  const createDoorLeaf = (
    axis: 'x' | 'z',
    leafWidth: number,
    leafHeight: number,
    dirSign: 1 | -1,
    hasPeephole: boolean,
  ): THREE.Group => {
    const pivot = new THREE.Group();
    const w = Math.max(0.4, leafWidth - 0.04);
    const slab = new THREE.Mesh(
      axis === 'x'
        ? new THREE.BoxGeometry(0.09, leafHeight - 0.04, w)
        : new THREE.BoxGeometry(w, leafHeight - 0.04, 0.09),
      doorWoodMat,
    );
    if (axis === 'x') {
      slab.position.set(0, leafHeight * 0.5, dirSign * (leafWidth * 0.5));
    } else {
      slab.position.set(dirSign * (leafWidth * 0.5), leafHeight * 0.5, 0);
    }
    pivot.add(slab);

    // Art Deco raised brass trim border + kickplate + brass lever handles on both sides
    const kick = new THREE.Mesh(
      axis === 'x' ? new THREE.BoxGeometry(0.105, 0.22, w - 0.06) : new THREE.BoxGeometry(w - 0.06, 0.22, 0.105),
      doorBrassMat,
    );
    kick.position.set(
      axis === 'z' ? dirSign * (leafWidth * 0.5) : 0,
      0.13,
      axis === 'x' ? dirSign * (leafWidth * 0.5) : 0,
    );
    pivot.add(kick);

    const panelTrim = new THREE.Mesh(
      axis === 'x'
        ? new THREE.BoxGeometry(0.102, leafHeight * 0.58, w * 0.68)
        : new THREE.BoxGeometry(w * 0.68, leafHeight * 0.58, 0.102),
      doorBrassMat,
    );
    panelTrim.position.set(
      axis === 'z' ? dirSign * (leafWidth * 0.5) : 0,
      leafHeight * 0.56,
      axis === 'x' ? dirSign * (leafWidth * 0.5) : 0,
    );
    const panelInset = new THREE.Mesh(
      axis === 'x'
        ? new THREE.BoxGeometry(0.11, leafHeight * 0.54, w * 0.62)
        : new THREE.BoxGeometry(w * 0.62, leafHeight * 0.54, 0.11),
      doorWoodMat,
    );
    panelInset.position.copy(panelTrim.position);
    pivot.add(panelTrim, panelInset);

    // Brass door lever handles on both faces near latch edge
    const latchDist = dirSign * (leafWidth - 0.16);
    for (const faceSign of [-1, 1]) {
      const handle = new THREE.Mesh(
        axis === 'x' ? new THREE.BoxGeometry(0.06, 0.035, 0.14) : new THREE.BoxGeometry(0.14, 0.035, 0.06),
        doorBrassMat,
      );
      if (axis === 'x') {
        handle.position.set(faceSign * 0.075, 1.05, latchDist);
      } else {
        handle.position.set(latchDist, 1.05, faceSign * 0.075);
      }
      pivot.add(handle);
    }

    if (hasPeephole) {
      const peep = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.115, 10), doorBrassMat);
      if (axis === 'x') {
        peep.rotation.z = Math.PI * 0.5;
        peep.position.set(0, 1.56, dirSign * (leafWidth * 0.5));
      } else {
        peep.rotation.x = Math.PI * 0.5;
        peep.position.set(dirSign * (leafWidth * 0.5), 1.56, 0);
      }
      pivot.add(peep);
    }

    return pivot;
  };

  for (const d of def.doors ?? []) {
    const baseY = getVisualFloorBaseY(d.floor);
    const span = d.max - d.min;
    const isSuiteEntry = Boolean(d.requiredKeycard || d.occupied);

    let pivotA: THREE.Group;
    let pivotB: THREE.Group | undefined;

    if (d.doubleDoor) {
      const halfW = span * 0.5;
      pivotA = createDoorLeaf(d.axis, halfW, d.height, 1, false);
      pivotB = createDoorLeaf(d.axis, halfW, d.height, -1, false);
      if (d.axis === 'x') {
        pivotA.position.set(d.coord, baseY, d.min);
        pivotB.position.set(d.coord, baseY, d.max);
      } else {
        pivotA.position.set(d.min, baseY, d.coord);
        pivotB.position.set(d.max, baseY, d.coord);
      }
      doorsRoot.add(pivotA, pivotB);
    } else {
      pivotA = createDoorLeaf(d.axis, span, d.height, 1, isSuiteEntry);
      if (d.axis === 'x') {
        pivotA.position.set(d.coord, baseY, d.min);
      } else {
        pivotA.position.set(d.min, baseY, d.coord);
      }
      doorsRoot.add(pivotA);
    }

    // Electronic keycard scanner box with red/green status LED mounted next to keycard/occupied doors!
    let readerLedMat: THREE.MeshBasicMaterial | undefined;
    if (d.readerSide !== undefined) {
      const rGroup = new THREE.Group();
      if (d.axis === 'x') {
        rGroup.position.set(d.coord + d.readerSide * 0.13, baseY + 1.24, d.max + 0.16);
        rGroup.rotation.y = d.readerSide > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      } else {
        rGroup.position.set(d.max + 0.16, baseY + 1.24, d.coord + d.readerSide * 0.13);
        rGroup.rotation.y = d.readerSide > 0 ? 0 : Math.PI;
      }
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.22, 0.045), readerBodyMat);
      readerLedMat = new THREE.MeshBasicMaterial({ color: 0xff3b5c });
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.026, 0.02), readerLedMat);
      led.position.set(0, 0.055, 0.02);
      const slot = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.08, 0.015), doorBrassMat);
      slot.position.set(0, -0.025, 0.02);
      rGroup.add(box, led, slot);
      doorsRoot.add(rGroup);
    }

    doors.push({ def: d, pivotA, pivotB, openProgress: 0, readerLedMat });
  }

  // 4. Illuminated Front Exit Transparent Glass Double Doors + Upper Wall Transom (Interior & Exterior!) + Glowing Exit Ring (Floor 0)
  const doorFrameMat = getStdMat(0x1a1e2a, 0.3, 0.7);
  if (def.id === 'club-neon') {
    // Classic smoked mirror-tinted double entrance doors matching Club Neon's exterior glazing
    const clubDoorInMat = getGlassMat('clubDoorIn', () =>
      new THREE.MeshPhysicalMaterial({
        color: 0x203052,
        roughness: 0.05,
        metalness: 0.12,
        transparent: true,
        opacity: 0.26,
        clearcoat: 1.0,
        side: THREE.FrontSide,
        depthWrite: false,
      }),
    );
    const clubDoorOutMat = getGlassMat('clubDoorOut', () =>
      new THREE.MeshPhysicalMaterial({
        color: 0x060a14,
        roughness: 0.04,
        metalness: 0.82,
        transparent: true,
        opacity: 0.78,
        clearcoat: 1.0,
        clearcoatRoughness: 0.03,
        envMapIntensity: 2.2,
        side: THREE.FrontSide,
        depthWrite: false,
      }),
    );
    const exitDoorIn = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 2.8), clubDoorInMat);
    exitDoorIn.rotation.y = Math.PI;
    exitDoorIn.position.set(def.exitX, 1.4, exitWallZ + 0.09);
    const exitDoorOut = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 2.8), clubDoorOutMat);
    exitDoorOut.position.set(def.exitX, 1.4, exitWallZ + 0.17);
    staticArch.add(exitDoorIn, exitDoorOut);
  } else {
    const exitGlassMat = getGlassMat('exitGlass', () =>
      new THREE.MeshPhysicalMaterial({
        color: 0xc8ebff,
        roughness: 0.05,
        metalness: 0.12,
        transparent: true,
        opacity: 0.22,
        clearcoat: 1.0,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    const exitDoorMesh = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 2.8), exitGlassMat);
    exitDoorMesh.position.set(def.exitX, 1.4, exitWallZ + 0.13);
    staticArch.add(exitDoorMesh);
  }
  for (const dx of [-1.6, 0, 1.6]) {
    const stile = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.82, 0.36), doorFrameMat);
    stile.position.set(def.exitX + dx, 1.42, exitWallZ + 0.13);
    staticArch.add(stile);
  }
  const doorHeaderBar = new THREE.Mesh(new THREE.BoxGeometry(3.36, 0.16, 0.38), doorFrameMat);
  doorHeaderBar.position.set(def.exitX, 2.82, exitWallZ + 0.13);
  staticArch.add(doorHeaderBar);

  const exitTopH = exitRoom.height - 2.8;
  if (exitTopH > 0.05) {
    const exitTopMat = getPbrMat(
      exitRoom.wallPbr,
      exitRoom.wallColor,
      exitRoom.wallTint ?? exitRoom.wallColor,
      0.82,
      0,
    );
    const exitTopWall = new THREE.Mesh(
      scaleGeoUvs(new THREE.PlaneGeometry(3.2, exitTopH), 3.2 / 2.6, Math.max(0.3, exitTopH / 2.6)),
      exitTopMat,
    );
    exitTopWall.position.set(def.exitX, 2.8 + exitTopH * 0.5, exitWallZ);
    exitTopWall.rotation.y = Math.PI;
    staticArch.add(exitTopWall);
  }

  const exitStoryExtH = getStoryExtH(exitRoom);
  const exitExtTopH = exitStoryExtH - 2.8;
  if (exitExtTopH > 0.05) {
    const exitExtCfg = getRoomExteriorConfig(exitRoom);
    const exitExtTopMat = getPbrMat(exitExtCfg.pbr, exitExtCfg.tint, exitExtCfg.tint, 0.72, 0);
    const exitExtTopWall = new THREE.Mesh(
      scaleGeoUvs(new THREE.PlaneGeometry(3.2, exitExtTopH), 3.2 / 2.8, Math.max(0.3, exitExtTopH / 2.8)),
      exitExtTopMat,
    );
    exitExtTopWall.position.set(def.exitX, 2.8 + exitExtTopH * 0.5, exitWallZ - EXT_Z);
    staticArch.add(exitExtTopWall);
  }

  const exitSignTex = createSignTexture('EXIT', 'PRESS [E] TO STEP OUTSIDE', '#0c261d', '#46f7b4', '#46f7b4');
  const exitSign = new THREE.Mesh(
    new THREE.PlaneGeometry(2.1, 0.55),
    new THREE.MeshBasicMaterial({ map: exitSignTex }),
  );
  exitSign.position.set(def.exitX, 3.22, exitWallZ - 0.08);
  exitSign.rotation.y = Math.PI;
  staticArch.add(exitSign);

  const exitRing = new THREE.Mesh(
    new THREE.RingGeometry(0.85, 1.2, 28),
    new THREE.MeshBasicMaterial({
      color: 0x46f7b4,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
    }),
  );
  exitRing.rotation.x = -Math.PI * 0.5;
  exitRing.position.set(def.exitX, 0.048, def.exitZ);
  exitRing.visible = false;
  group.add(exitRing);

  // 4b. Glowing Cyan Elevator Call Rings on every elevator floor landing!
  const elevatorRings: THREE.Mesh[] = [];
  if ((def.elevators?.length ?? 0) > 0) {
    const elevRingGeo = new THREE.RingGeometry(0.75, 1.08, 28);
    const elevRingMat = new THREE.MeshBasicMaterial({
      color: 0x2cf3ff,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    });
    for (const elev of def.elevators ?? []) {
      const eBaseY = getVisualFloorBaseY(elev.floor);
      const eRing = new THREE.Mesh(elevRingGeo, elevRingMat);
      eRing.rotation.x = -Math.PI * 0.5;
      eRing.position.set(elev.x, eBaseY + 0.048, elev.z);
      eRing.visible = false;
      group.add(eRing);
      elevatorRings.push(eRing);
    }
  }

  // 5. Coherent Room-Specific Architectural Setpieces (windows, rugs, feature walls, bars, kitchen hood!)
  let danceFloorMat: THREE.MeshStandardMaterial | undefined;
  let lasers: THREE.Mesh[] | undefined;
  let monolithMats: THREE.MeshStandardMaterial[] | undefined;
  let baggageClaim: BaggageClaimSystem | undefined;
  let airportLive: AirportTerminalLiveSystem | undefined;
  let airportSecurity: AirportSecuritySystem | undefined;

  const goldMat = getStdMat(0xe6b958, 0.22, 0.85);
  const darkWoodMat = getStdMat(0x422619, 0.42, 0.12);
  const marbleMat = getStdMat(0xf4eee6, 0.22, 0.08);

  if (def.id === 'airport-terminal') {
    const f1Y = getVisualFloorBaseY(1);
    const poleMat = getStdMat(0x7c8794, 0.32, 0.78);
    const addHangingAirportSign = (
      floorY: number,
      ceilH: number,
      x: number,
      z: number,
      w: number,
      h: number,
      title: string,
      sub: string,
      bg = '#0d2038',
      fg = '#ffffff',
      accent = '#f2c138',
      rotY = 0,
    ) => {
      const signY = floorY + ceilH - 1.15;
      const rodH = ceilH - (signY - floorY) - h * 0.5;
      const tex = createSignTexture(title, sub, bg, fg, accent);
      const boxMat = getStdMat(0x16202c, 0.4, 0.65);
      const grp = new THREE.Group();
      grp.position.set(x, signY, z);
      grp.rotation.y = rotY;
      const cabinet = new THREE.Mesh(new THREE.BoxGeometry(w + 0.14, h + 0.12, 0.18), boxMat);
      const faceF = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex }));
      faceF.position.z = 0.1;
      const faceB = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex }));
      faceB.rotation.y = Math.PI;
      faceB.position.z = -0.1;
      grp.add(cabinet, faceF, faceB);
      if (rodH > 0.05) {
        for (const rx of [-w * 0.36, w * 0.36]) {
          const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, rodH, 6), poleMat);
          rod.position.set(rx, h * 0.5 + rodH * 0.5, 0);
          grp.add(rod);
        }
      }
      staticArch.add(grp);
    };

    // Floor 0 — Overhead International Terminal Wayfinding Signage (Ticketing, Newsstand, Café Sol, Elevators, Baggage & Customs)
    addHangingAirportSign(0, 4.55, 0, 9.5, 6.2, 1.05, 'SOL COAST INTERNATIONAL', 'TICKETING · CHECK-IN · ELEVATORS TO 2F GATES ↑', '#0c1f36', '#ffffff', '#f2c138');
    addHangingAirportSign(0, 4.55, 0, -3.5, 4.8, 0.9, 'ELEVATORS TO LEVEL 2', 'TSA SECURITY · FOOD COURT · GATES A1–B1', '#0c2638', '#ffffff', '#2cf3ff');
    addHangingAirportSign(0, 4.55, 19.0, -5.0, 5.2, 0.9, 'BAGGAGE CLAIM →', 'CAROUSELS 1 & 2 · INTERNATIONAL ARRIVALS', '#0d2038', '#ffffff', '#2cf3ff');
    addHangingAirportSign(0, 4.55, -19.0, -5.0, 5.4, 0.9, '← CUSTOMS & IMMIGRATION', 'PASSPORT CONTROL · BORDER CLEARANCE', '#0d2038', '#ffffff', '#f2c138');
    addHangingAirportSign(0, 4.55, 48.0, 4.0, 5.6, 0.95, 'SOL COAST NEWS & TRAVEL', 'MAGAZINES · BOOKS · SNACKS · TRAVEL GEAR', '#10223a', '#ffffff', '#f2c138');
    addHangingAirportSign(0, 4.55, -49.0, 4.0, 5.6, 0.95, 'CAFÉ SOL ROASTERS', 'ESPRESSO · ARTISAN PASTRIES · COLD BREW', '#261812', '#ffe9c6', '#f2c138');
    addHangingAirportSign(0, 4.55, 34.0, -17.0, 5.4, 0.95, 'BAGGAGE CLAIM 1–2', 'LONDON · MADRID · NEW YORK · TOKYO', '#0c1f36', '#ffffff', '#f2c138');
    addHangingAirportSign(0, 4.55, -26.0, -17.0, 5.8, 0.95, 'PASSPORT CONTROL', 'ALL PASSPORTS · SOL COAST CITIZENS · VISITORS', '#12243b', '#ffffff', '#f2c138');

    // Floor 1 — Overhead Departures Concourse, TSA, Grand Food Court, Restaurants, Coffee Shops, Newsstand, Gates & Sky Club!
    // (Live TSA Security Checkpoint Wait-Time overhead sign is mounted directly by `airportSecuritySystem.ts`!)
    addHangingAirportSign(f1Y, 6.2, 0, -12.0, 7.6, 1.2, 'INTERNATIONAL FOOD COURT & DINING', '← GATE B1 · SKY CLUB  |  GATES A1–A2 →', '#0c1f36', '#ffffff', '#f2c138');
    addHangingAirportSign(f1Y, 6.2, 42.0, -11.5, 5.4, 1.0, 'BISCAYNE BURGER & GRILL', 'SMASH BURGERS · FRIES · MILKSHAKES', '#381312', '#ffffff', '#ff8a3d');
    addHangingAirportSign(f1Y, 6.2, 24.0, -11.5, 5.4, 1.0, 'SOL ROAST COFFEE CO.', 'ESPRESSO · LATTE · FRESH CROISSANTS', '#241811', '#ffe8c2', '#f2c138');
    addHangingAirportSign(f1Y, 6.2, 0.0, -25.2, 5.4, 1.0, 'SOL COAST WOOD-FIRED PIZZA', 'ARTISAN SLICES · PASTA · ESPRESSO', '#2c1412', '#ffffff', '#ff8a3d');
    addHangingAirportSign(f1Y, 6.2, -24.0, -11.5, 5.4, 1.0, 'HAVANA EXPRESS KITCHEN', 'CUBAN BOWLS · EMPANADAS · CAFECITO', '#16281c', '#ffffff', '#46f7b4');
    addHangingAirportSign(f1Y, 6.2, -42.0, -11.5, 5.4, 1.0, 'PACIFIC SUSHI & NOODLE', 'RAMEN · POKE BOWLS · FRESH SUSHI', '#18182e', '#ffffff', '#2cf3ff');
    addHangingAirportSign(f1Y, 6.2, 52.0, -23.0, 5.4, 1.0, 'COASTLINE NEWS & BOOKS', 'NEWSPAPERS · BESTSELLERS · SNACKS', '#0e223b', '#ffffff', '#f2c138');
    addHangingAirportSign(f1Y, 6.2, 26.0, -25.0, 5.2, 1.0, 'SOL COAST DUTY-FREE', 'LUXURY WATCHES · FRAGRANCE · TAX-FREE', '#1a1526', '#ffe8b8', '#f2c138');
    addHangingAirportSign(f1Y, 6.2, -46.0, -25.0, 5.2, 1.0, 'TARMAC SUNSET BAR', 'CRAFT COCKTAILS · ESPRESSO · RUNWAY VIEWS', '#1d1824', '#ffffff', '#ff8a3d');
    addHangingAirportSign(f1Y, 6.2, 48.0, -40.0, 5.6, 1.1, 'GATE A1 · NORTH PIER', 'INTERNATIONAL ARRIVALS & DEPARTURES · SEE MONITOR', '#0b223a', '#ffffff', '#2cf3ff');
    addHangingAirportSign(f1Y, 6.2, 26.0, -34.5, 4.6, 0.95, 'GATE A COFFEE BAR', 'GRAB & GO ESPRESSO · PASTRIES', '#261812', '#ffe8c2', '#f2c138');
    addHangingAirportSign(f1Y, 6.2, 6.0, -40.0, 5.4, 1.1, 'GATE A2 · NORTH PIER', 'INTERNATIONAL ARRIVALS & DEPARTURES · SEE MONITOR', '#0b223a', '#ffffff', '#2cf3ff');
    addHangingAirportSign(f1Y, 6.2, -44.0, -40.0, 5.6, 1.1, 'GATE B1 · SOUTH PIER', 'INTERNATIONAL ARRIVALS & DEPARTURES · SEE MONITOR', '#0b223a', '#ffffff', '#f2c138');
    addHangingAirportSign(f1Y, 6.2, -16.0, -36.0, 5.8, 1.1, 'SOL COAST SKY CLUB', 'FIRST CLASS & VIP EXECUTIVE LOUNGE', '#161b2a', '#ffe6a8', '#f2c138');

    // Illuminated Jetbridge Boarding Portal Frames along Floor 1 West Airside Wall (z = -47.92) at Gates A1, A2 & B1!
    const portalFrameMat = getStdMat(0x162b44, 0.32, 0.72);
    const portalGlassMat = new THREE.MeshStandardMaterial({
      color: 0x2cf3ff,
      emissive: 0x1678b8,
      emissiveIntensity: 0.45,
      roughness: 0.2,
      transparent: true,
      opacity: 0.35,
    });
    for (const [gx, label] of [
      [48.0, 'JETBRIDGE A1 · BOARDING'],
      [4.0, 'JETBRIDGE A2 · BOARDING'],
      [-44.0, 'JETBRIDGE B1 · BOARDING'],
    ] as const) {
      const pTop = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.24, 0.36), portalFrameMat);
      pTop.position.set(gx, f1Y + 2.85, -47.82);
      const pL = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.85, 0.34), portalFrameMat);
      pL.position.set(gx - 1.65, f1Y + 1.425, -47.82);
      const pR = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.85, 0.34), portalFrameMat);
      pR.position.set(gx + 1.65, f1Y + 1.425, -47.82);
      const pGlow = new THREE.Mesh(new THREE.PlaneGeometry(3.05, 2.7), portalGlassMat);
      pGlow.position.set(gx, f1Y + 1.36, -47.88);
      const pSign = new THREE.Mesh(
        new THREE.PlaneGeometry(3.2, 0.56),
        new THREE.MeshBasicMaterial({
          map: createSignTexture(label, 'PLEASE HAVE BOARDING PASS READY', '#0a1f36', '#ffffff', '#2cf3ff'),
        }),
      );
      pSign.position.set(gx, f1Y + 3.26, -47.72);
      staticArch.add(pTop, pL, pR, pGlow, pSign);
    }

    // Luminous Linear LED Architectural Ceiling Strips spanning the full 124m international terminal!
    const ledCeilingMat = getBasicMat(0xf4f9ff);
    for (const [lx, ly, lz, lw, ld] of [
      // Floor 0 Ticketing, Newsstand, Café Sol, Baggage & Customs linear LED troughs
      [13, 4.49, 10.5, 90, 0.44],
      [13, 4.49, 0.5, 90, 0.44],
      [-49, 4.49, 5.5, 22, 0.44],
      [35, 4.49, -12.0, 48, 0.44],
      [35, 4.49, -22.0, 48, 0.44],
      [-27, 4.49, -12.0, 62, 0.44],
      [-27, 4.49, -22.0, 62, 0.44],
      // Floor 1 TSA, 124m Grand Food Court & North/South Gate Piers linear LED troughs
      [0, f1Y + 6.13, 10.5, 64, 0.55],
      [0, f1Y + 6.13, 0.5, 64, 0.55],
      [0, f1Y + 6.13, -12.5, 116, 0.58],
      [0, f1Y + 6.13, -23.5, 116, 0.58],
      [31, f1Y + 6.13, -34.5, 56, 0.54],
      [31, f1Y + 6.13, -43.0, 56, 0.54],
      [-31, f1Y + 6.13, -34.5, 56, 0.54],
      [-31, f1Y + 6.13, -43.0, 56, 0.54],
    ] as const) {
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(lw, ld), ledCeilingMat);
      strip.rotation.x = Math.PI * 0.5;
      strip.position.set(lx, ly, lz);
      staticArch.add(strip);
    }

    // Live Functioning Baggage Claim System (event-driven carousels, dynamic displays, moving cleats & claimers!)
    baggageClaim = createBaggageClaimSystem();
    group.add(baggageClaim.group);

    // Live Terminal Flight Information Displays (8 dual-sided FIDS screens + 3 Gate Podium screens)
    // AND messy, real-life Level 2 Gate Deplaning & Boarding passenger crowds!
    airportLive = createAirportTerminalLiveSystem(f1Y);
    group.add(airportLive.floor0Group, airportLive.floor1Group);

    // Live Multi-Stage Level 2 TSA Security Checkpoint (frosted glass barriers, Police + TSA officers,
    // X-Ray belts with trays & bags, hands-up AIT body scanners, wand checks & individualized travelers!)
    airportSecurity = createAirportSecuritySystem(f1Y);
    group.add(airportSecurity.group);

    // Architectural brushed-steel airport concourse columns on Floor 0 & Floor 1 (cleanly away from walkways)
    for (const [cx, cz] of [
      [-16, 12], [16, 12], [38, 12], [-32, -17], [14, -17],
    ]) {
      const col0 = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.34, 4.5, 12), poleMat);
      col0.position.set(cx, 2.25, cz);
      staticArch.add(col0);
    }
    for (const [cx, cz] of [
      [-40, -18], [-14, -18], [14, -18], [40, -18],
    ]) {
      const col1 = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.36, 6.1, 12), poleMat);
      col1.position.set(cx, f1Y + 3.05, cz);
      staticArch.add(col1);
    }
  }

  if (def.id === 'hotel-solaire') {
    const f1Y = getVisualFloorBaseY(1);
    const f2Y = getVisualFloorBaseY(2);

    // ── EXTERIOR ART DECO GROUNDING PODIUMS, COLONNADE PILLARS & WEDDING-CAKE PENTHOUSE CROWN ──
    const extDecoStucco = getStdMat(0xfbf0e4, 0.7);
    const extCoralTrim = getStdMat(0xf59eb2, 0.5);
    // Ground-floor podiums under Suite 201 wing & Bath 201/202 wings — inset cleanly below Floor 2 (4.80m)
    // and pulled back 0.30m from 1F Lobby/Lounge interior walls so ZERO faces are coplanar with any room wall or floor!
    const podH = REAL_STORY_HEIGHT - 0.26;
    const podSouth = new THREE.Mesh(new THREE.BoxGeometry(11.94, podH, 8.72), extDecoStucco);
    podSouth.position.set(-16.27, podH * 0.5, 0.4);
    const podBathS = new THREE.Mesh(new THREE.BoxGeometry(7.2, podH, 5.9), extDecoStucco);
    podBathS.position.set(-18.64, podH * 0.5, -7.29);
    const podBathN = new THREE.Mesh(new THREE.BoxGeometry(7.2, podH, 5.9), extDecoStucco);
    podBathN.position.set(18.64, podH * 0.5, -7.29);
    staticArch.add(podSouth, podBathS, podBathN);

    // Fluted Art Deco colonnade pillars supporting 3F Penthouse front & rear terraces
    for (const [px, pz, y0, y1] of [
      [-4.75, 9.75, f1Y, f2Y],
      [4.75, 9.75, f1Y, f2Y],
      [-21.75, 9.75, f1Y, f2Y],
      [-12.25, 9.75, f1Y, f2Y],
      [-11.6, -7.75, 0, f2Y],
      [0, -7.75, 0, f2Y],
      [11.6, -7.75, 0, f2Y],
    ] as const) {
      const colH = y1 - y0;
      const pil = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, colH, 12), extDecoStucco);
      pil.position.set(px, y0 + colH * 0.5, pz);
      staticArch.add(pil);
    }

    // Art Deco Stepped Rooftop Crown & Glowing Neon Spire atop the 3F Penthouse roof (y = f2Y + 4.8 = 14.4m)
    const roofY = f2Y + REAL_STORY_HEIGHT + 0.22;
    const crownTier1 = new THREE.Mesh(new THREE.BoxGeometry(10.4, 1.5, 8.4), extDecoStucco);
    crownTier1.position.set(0, roofY + 0.75, -1.0);
    const crownTier2 = new THREE.Mesh(new THREE.BoxGeometry(6.2, 1.3, 5.2), extCoralTrim);
    crownTier2.position.set(0, roofY + 2.15, -1.0);
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.28, 3.8, 10), goldMat);
    spire.position.set(0, roofY + 4.7, -1.0);
    const spireBeacon = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 12, 10),
      getBasicMat(0x2cf3ff),
    );
    spireBeacon.position.set(0, roofY + 6.65, -1.0);
    staticArch.add(crownTier1, crownTier2, spire, spireBeacon);

    // ── FLOOR 0 (1F GRAND LOBBY & OCEAN LOUNGE) ──
    addAreaRug(staticArch, -5.8, 7.5, 5.2, 3.8, 0x7b2839, 0xd9a84e, 0);
    addAreaRug(staticArch, 5.8, 7.5, 5.2, 3.8, 0x7b2839, 0xd9a84e, 0);
    addAreaRug(staticArch, 6.4, -0.4, 3.8, 3.8, 0x274c52, 0xd9a84e, 0);

    // Check-In Feature Wall directly behind Concierge Elena with Wood Slats & Brass "HOTEL SOLAIRE" Crest
    const featureWall = new THREE.Mesh(new THREE.BoxGeometry(5.6, 4.2, 0.16), darkWoodMat);
    featureWall.position.set(-6.2, 2.1, -3.88);
    const hotelCrest = new THREE.Mesh(
      new THREE.PlaneGeometry(4.4, 1.05),
      new THREE.MeshBasicMaterial({
        map: createSignTexture('HOTEL SOLAIRE', 'EST. 1938 · CHECK-IN & CONCIERGE', '#2b1a14', '#ffe6b0', '#d9a84e'),
      }),
    );
    hotelCrest.position.set(-6.2, 3.2, -3.76);
    staticArch.add(featureWall, hotelCrest);

    // Elevator Directory Sign beside Floor 1 brass elevator doors
    const dir1 = new THREE.Mesh(
      new THREE.PlaneGeometry(1.6, 0.85),
      new THREE.MeshBasicMaterial({
        map: createSignTexture('ELEVATOR', '1F LOBBY · 2F SUITES · 3F PENTHOUSE', '#171110', '#ffe6b0', '#2cf3ff'),
      }),
    );
    dir1.position.set(2.35, 2.05, -3.88);
    staticArch.add(dir1);

    // Ocean Cocktail Lounge Mahogany Bar Counter + Glowing Backlit Mirrored Liquor Wall!
    const bar = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.1, 9.0), darkWoodMat);
    bar.position.set(19.8, 0.55, 2.8);
    const barTop = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.1, 9.2), marbleMat);
    barTop.position.set(19.8, 1.14, 2.8);
    const barFootRail = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 9.0, 8), goldMat);
    barFootRail.rotation.x = Math.PI * 0.5;
    barFootRail.position.set(18.85, 0.22, 2.8);
    staticArch.add(bar, barTop, barFootRail);

    const backMirrorMat = new THREE.MeshStandardMaterial({
      color: 0xffd296,
      emissive: 0xff9e4a,
      emissiveIntensity: 0.42,
      roughness: 0.1,
      metalness: 0.85,
    });
    const backMirror = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.8, 8.4), backMirrorMat);
    backMirror.position.set(22.88, 2.3, 2.8);
    staticArch.add(backMirror);
    for (const sy of [1.55, 2.2, 2.85]) {
      const shelf = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.06, 8.2), goldMat);
      shelf.position.set(22.66, sy, 2.8);
      staticArch.add(shelf);
    }

    // Art Deco Marble Columns in Grand Lobby (cleanly clear of floor & ceiling planes)
    for (const [px, pz] of [
      [-9.2, -3.2],
      [9.2, -3.2],
      [-9.2, 11.2],
      [9.2, 11.2],
    ]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 4.4, 14), marbleMat);
      col.position.set(px, 2.21, pz);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.36, 0.2, 14), goldMat);
      cap.position.set(px, 4.5, pz);
      staticArch.add(col, cap);
    }

    // ── FLOOR 1 (2F GUEST CORRIDOR + SUITES 201 & 202 + EN-SUITE MARBLE BATHS) ──
    addAreaRug(staticArch, 0, 1.5, 22.4, 3.2, 0x732031, 0xd9a84e, f1Y); // Full-length hallway carpet runner
    addAreaRug(staticArch, -18.5, 0.8, 4.8, 4.4, 0xdccbb4, 0x9e7d4b, f1Y); // Suite 201 bedroom rug
    addAreaRug(staticArch, 18.5, 0.8, 4.8, 4.4, 0x2a5458, 0xd9a84e, f1Y); // Suite 202 bedroom rug

    // Elevator Floor 2 Directory Plaque + Numbered Suite Plaques (201–206) + Ice Machine Alcove!
    const dir2 = new THREE.Mesh(
      new THREE.PlaneGeometry(1.8, 0.76),
      new THREE.MeshBasicMaterial({
        map: createSignTexture('FLOOR 2', '← 201 · SUITES 201–206 · 202 →', '#171110', '#ffe6b0', '#2cf3ff'),
      }),
    );
    dir2.position.set(2.35, f1Y + 1.95, -1.88);
    staticArch.add(dir2);

    addRoomNumberPlaque(staticArch, -11.9, f1Y + 1.95, 0.15, Math.PI * 0.5, '201', 'KEYCARD SUITE');
    addRoomNumberPlaque(staticArch, 11.9, f1Y + 1.95, 0.15, -Math.PI * 0.5, '202', 'OCCUPIED');
    addClosedHotelDoor(staticArch, -8.2, f1Y, 4.92, Math.PI, '203');
    addClosedHotelDoor(staticArch, -3.2, f1Y, 4.92, Math.PI, '204');
    addClosedHotelDoor(staticArch, 3.2, f1Y, 4.92, Math.PI, '205');
    addClosedHotelDoor(staticArch, 8.2, f1Y, 4.92, Math.PI, '206');

    // 2F Corridor Complimentary Ice Service Wall Sign above the bespoke Blender hotel_ice_machine.glb!
    const iceSign = new THREE.Mesh(
      new THREE.PlaneGeometry(0.96, 0.30),
      new THREE.MeshBasicMaterial({
        map: createSignTexture('ICE', 'COMPLIMENTARY · 2F', '#141a24', '#9ceeff', '#2cf3ff'),
      }),
    );
    iceSign.position.set(-9.6, f1Y + 2.02, -1.94);
    staticArch.add(iceSign);

    // Framed coastal hotel art along 2F Corridor North Wall
    for (const [ax, seed] of [
      [-6.5, 0],
      [6.5, 2],
    ] as const) {
      const f = new THREE.Mesh(new THREE.BoxGeometry(2.0, 1.3, 0.07), darkWoodMat);
      f.position.set(ax, f1Y + 2.0, -1.93);
      const a = new THREE.Mesh(
        new THREE.PlaneGeometry(1.82, 1.12),
        new THREE.MeshBasicMaterial({ map: createGalleryArtworkTexture(seed) }),
      );
      a.position.set(ax, f1Y + 2.0, -1.86);
      staticArch.add(f, a);
    }

    // En-Suite Walk-In Glass Rain Showers in Bath 201 & Bath 202!
    addGlassShower(staticArch, -16.1, f1Y, -9.1, 2.0, 1.6, 'west');
    addGlassShower(staticArch, 16.1, f1Y, -9.1, 2.0, 1.6, 'east');

    // ── FLOOR 2 (3F THE OCEAN PENTHOUSE: FOYER, SALON, WET BAR, MASTER & SPA) ──
    addAreaRug(staticArch, 0, -2.0, 8.2, 6.2, 0x7b2839, 0xe6bd68, f2Y); // Penthouse Grand Salon rug
    addAreaRug(staticArch, -18.2, -1.8, 5.4, 5.2, 0xe2d2be, 0xb08a4e, f2Y); // Master Bedroom rug

    // Penthouse Elevator Plaque
    const dir3 = new THREE.Mesh(
      new THREE.PlaneGeometry(1.6, 0.72),
      new THREE.MeshBasicMaterial({
        map: createSignTexture('PENTHOUSE 3F', 'PRIVATE RESIDENCE · ELEVATOR', '#171110', '#ffe6b0', '#2cf3ff'),
      }),
    );
    dir3.position.set(-2.35, f2Y + 1.95, 9.88);
    dir3.rotation.y = Math.PI;
    staticArch.add(dir3);

    // Penthouse Private Wet Bar Counter & Glowing Back-Bar Mirror!
    const phBar = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.1, 6.6), darkWoodMat);
    phBar.position.set(9.15, f2Y + 0.55, -2.0);
    const phBarTop = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.1, 6.8), marbleMat);
    phBarTop.position.set(9.15, f2Y + 1.14, -2.0);
    const phMirror = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.5, 5.8), backMirrorMat);
    phMirror.position.set(11.88, f2Y + 2.25, -2.0);
    staticArch.add(phBar, phBarTop, phMirror);

    // Penthouse Spa Walk-In Glass Rain Shower!
    addGlassShower(staticArch, -15.2, f2Y, 9.0, 2.0, 1.8, 'west');
  } else if (def.id === 'club-neon') {
    // Rooftop glowing neon halo crown above Main Dance Hall (y = 7.82m) & After-Hours Lounge (y = 4.82m)
    const pinkHaloMat = getBasicMat(0xff2e93);
    const cyanHaloMat = getBasicMat(0x2cf3ff);
    for (const [rw, rd, rx, ry, rz, mat] of [
      [24.5, 0.14, 0, 7.9, 10.25, pinkHaloMat],
      [24.5, 0.14, 0, 7.9, -12.25, cyanHaloMat],
      [0.14, 22.5, 12.25, 7.9, -1.0, pinkHaloMat],
      [0.14, 22.5, -12.25, 7.9, -1.0, cyanHaloMat],
      [13.4, 0.14, -18.5, 4.9, -21.25, cyanHaloMat],
      [0.14, 28.5, -25.25, 4.9, -7.0, pinkHaloMat],
    ] as const) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(rw, 0.16, rd), mat);
      strip.position.set(rx, ry, rz);
      staticArch.add(strip);
    }

    // Velvet Entry Tunnel Carpet Runner + VIP Lounge & After-Hours Rugs + Glowing Neon Ribs!
    addAreaRug(staticArch, 0, 14.4, 2.8, 7.8, 0x5c1138, 0xff2e93);
    addAreaRug(staticArch, -15.8, -6.2, 4.4, 3.6, 0x26113b, 0x2cf3ff);
    addAreaRug(staticArch, -15.8, 4.6, 4.4, 3.4, 0x26113b, 0xff2e93);
    addAreaRug(staticArch, -18.5, -15.8, 8.8, 7.4, 0x1c1238, 0x2cf3ff);

    for (let z = 11.5; z <= 17.5; z += 2.0) {
      const ribMat = z % 4 === 1.5 ? pinkHaloMat : cyanHaloMat;
      const topRib = new THREE.Mesh(new THREE.BoxGeometry(7.8, 0.08, 0.1), ribMat);
      topRib.position.set(0, 3.45, z);
      const lRib = new THREE.Mesh(new THREE.BoxGeometry(0.08, 3.4, 0.1), ribMat);
      lRib.position.set(-3.92, 1.7, z);
      const rRib = new THREE.Mesh(new THREE.BoxGeometry(0.08, 3.4, 0.1), ribMat);
      rRib.position.set(3.92, 1.7, z);
      staticArch.add(topRib, lRib, rRib);
    }

    // Elevated DJ Stage + LED Backdrop (DJ console & speaker stacks come from custom Blender dj_booth_rig.glb!)
    const stage = new THREE.Mesh(
      new THREE.BoxGeometry(11.4, 0.9, 4.4),
      getStdMat(0x161426, 0.4, 0.4),
    );
    stage.position.set(0, 0.45, -9.2);
    const backdrop = new THREE.Mesh(
      new THREE.PlaneGeometry(10.5, 4.5),
      new THREE.MeshBasicMaterial({
        map: createSignTexture('CLUB NEON', 'VICE WAVE 98.5 LIVE', '#0c071a', '#2cf3ff', '#ff2e93'),
      }),
    );
    backdrop.position.set(0, 3.6, -11.88);
    staticArch.add(stage, backdrop);

    // Pulsing Color-Cycling LED Dance Floor (animated — kept outside staticArch)
    danceFloorMat = new THREE.MeshStandardMaterial({
      color: 0x18102c,
      emissive: 0xff2e93,
      emissiveIntensity: 1.2,
      roughness: 0.12,
      metalness: 0.35,
    });
    const danceFloor = new THREE.Mesh(new THREE.BoxGeometry(11.0, 0.05, 11.0), danceFloorMat);
    danceFloor.position.set(0, 0.025, 0.4);
    group.add(danceFloor);

    // Sweeping Volumetric Laser Beams (animated — kept outside staticArch)
    lasers = [];
    const laserColors = [0xff2e93, 0x2cf3ff, 0xa855f7, 0x46f7b4, 0xffcf5c, 0xff2e93];
    const laserGeo = new THREE.ConeGeometry(0.9, 10.5, 12, 1, true);
    for (let i = 0; i < 6; i++) {
      const beam = new THREE.Mesh(
        laserGeo,
        new THREE.MeshBasicMaterial({
          color: laserColors[i],
          transparent: true,
          opacity: 0.16,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      beam.position.set(-6 + i * 2.4, 7.2, -5.8);
      group.add(beam);
      lasers.push(beam);
    }

    // VIP Lounge Glowing Neon Bar Counter + Backlit Cyan Bottle Wall!
    const vipBar = new THREE.Mesh(
      new THREE.BoxGeometry(1.6, 1.1, 10.2),
      new THREE.MeshStandardMaterial({
        color: 0x161028,
        emissive: 0x2cf3ff,
        emissiveIntensity: 0.25,
        roughness: 0.25,
      }),
    );
    vipBar.position.set(-21.3, 0.55, -1.0);
    const vipBarTop = new THREE.Mesh(
      new THREE.BoxGeometry(1.85, 0.1, 10.4),
      getStdMat(0x0b0d16, 0.12, 0.5),
    );
    vipBarTop.position.set(-21.3, 1.14, -1.0);
    const vipBackGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(9.2, 2.4),
      getBasicMat(0x221044),
    );
    vipBackGlow.rotation.y = Math.PI * 0.5;
    vipBackGlow.position.set(-24.88, 2.3, -1.0);
    staticArch.add(vipBar, vipBarTop, vipBackGlow);
  } else if (def.id === 'cafe-habana') {
    // Warm Espresso & Bakery Counter with Brass Trim + Wall-Mounted Menu Board Behind Barista!
    const counter = new THREE.Mesh(new THREE.BoxGeometry(5.2, 1.08, 1.8), darkWoodMat);
    counter.position.set(-4.1, 0.54, 3.2);
    const counterTop = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.1, 2.0), marbleMat);
    counterTop.position.set(-4.1, 1.12, 3.2);
    const counterTrim = new THREE.Mesh(new THREE.BoxGeometry(5.26, 0.1, 1.86), goldMat);
    counterTrim.position.set(-4.1, 0.92, 3.2);
    staticArch.add(counter, counterTop, counterTrim);

    // Wall-mounted CAFÉ HABANA Menu Board directly behind Barista Sofia!
    const menuSign = new THREE.Mesh(
      new THREE.PlaneGeometry(4.4, 1.35),
      new THREE.MeshBasicMaterial({
        map: createSignTexture('CAFÉ HABANA MENU', 'CAFECITO $8 · CORTADITO · PASTELITOS $12', '#261a14', '#fff5e0', '#ffb347'),
      }),
    );
    menuSign.position.set(-4.1, 2.65, 0.12);
    staticArch.add(menuSign);

    // Conservatory Overhead Skylight Panels
    const skyLightMat = new THREE.MeshBasicMaterial({ color: 0xe6f8ff, transparent: true, opacity: 0.45 });
    for (const sx of [11.5, 15.0, 18.5]) {
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 9.5), skyLightMat);
      panel.rotation.x = Math.PI * 0.5;
      panel.position.set(sx, 4.74, 4.5);
      staticArch.add(panel);
    }

    // Kitchen Stainless Prep Island + Overhead Commercial Stainless Range Hood!
    const steelMat = getStdMat(0xcfd6de, 0.22, 0.85);
    const island = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.02, 1.6), steelMat);
    island.position.set(-0.9, 0.51, -5.3);
    const hoodCanopy = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.55, 1.7), steelMat);
    hoodCanopy.position.set(-0.9, 2.95, -5.3);
    const hoodDuct = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.6, 0.9), steelMat);
    hoodDuct.position.set(-0.9, 3.5, -5.3);
    staticArch.add(island, hoodCanopy, hoodDuct);

    // Framed Vintage Havana Art on Conservatory North Wall (4 cm proud of frame to prevent Z-fighting)
    for (let i = 0; i < 3; i++) {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.6, 0.08), darkWoodMat);
      frame.position.set(10.8 + i * 4.0, 2.4, -1.92);
      const art = new THREE.Mesh(
        new THREE.PlaneGeometry(2.0, 1.4),
        new THREE.MeshBasicMaterial({ map: createGalleryArtworkTexture(i + 1) }),
      );
      art.position.set(10.8 + i * 4.0, 2.4, -1.84);
      staticArch.add(frame, art);
    }
  } else if (def.id === 'wynwood-gallery') {
    // Wynwood Art Gallery — Main Atrium Dual Sculpture Pedestal
    const plinth = new THREE.Mesh(
      new THREE.BoxGeometry(4.6, 1.15, 3.2),
      getStdMat(0xf0f2f7, 0.35),
    );
    plinth.position.set(0, 0.575, 1.1);
    staticArch.add(plinth);

    // Framed Miami Pop-Art Canvases with Dark Museum Frames & White Wall Title Placards!
    const canvasSpots: [number, number, number, number][] = [
      [-6.5, 2.8, -5.88, 0],
      [6.5, 2.8, -5.88, 0],
      [10.88, 2.8, -1.5, -Math.PI * 0.5],
      [10.88, 2.8, 3.5, -Math.PI * 0.5],
      [-10.88, 2.8, -4.0, Math.PI * 0.5],
      [-10.88, 2.8, 6.2, Math.PI * 0.5],
    ];
    const placardMat = getBasicMat(0xffffff);
    canvasSpots.forEach(([x, y, z, ry], idx) => {
      const frameGroup = new THREE.Group();
      frameGroup.position.set(x, y, z);
      frameGroup.rotation.y = ry;
      const frame = new THREE.Mesh(new THREE.BoxGeometry(3.64, 2.64, 0.08), doorFrameMat);
      frame.position.z = -0.04;
      const art = new THREE.Mesh(
        new THREE.PlaneGeometry(3.4, 2.4),
        new THREE.MeshBasicMaterial({ map: createGalleryArtworkTexture(idx) }),
      );
      art.position.z = 0.035;
      const placard = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.22, 0.03), placardMat);
      placard.position.set(1.55, -1.48, -0.02);
      frameGroup.add(frame, art, placard);
      staticArch.add(frameGroup);
    });

    // Artist Studio Loft area rug
    addAreaRug(staticArch, 6.2, -14.2, 4.8, 4.6, 0x3b2f45, 0xffcf5c);

    // Darkroom Wing: 4 Flanking Animated Neon Light Monoliths around the custom Blender kinetic sculpture!
    monolithMats = [];
    const monoCoords: [number, number, number][] = [
      [-14.8, -4.6, 0xff2e93],
      [-20.8, -4.4, 0xa855f7],
      [-14.8, 4.6, 0xffcf5c],
      [-20.8, 4.4, 0x46f7b4],
    ];
    const monolithGeo = new THREE.BoxGeometry(0.45, 4.2, 0.45);
    for (const [mx, mz, col] of monoCoords) {
      const mMat = new THREE.MeshStandardMaterial({
        color: col,
        emissive: col,
        emissiveIntensity: 1.8,
        roughness: 0.1,
      });
      monolithMats.push(mMat);
      const monolith = new THREE.Mesh(monolithGeo, mMat);
      monolith.position.set(mx, 2.1, mz);
      group.add(monolith);
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(1.0, 1.18, 28),
        getBasicMat(col, THREE.DoubleSide),
      );
      ring.rotation.x = -Math.PI * 0.5;
      ring.position.set(mx, 0.04, mz);
      staticArch.add(ring);
    }

    // Artist Studio Loft: Oversized Works-In-Progress Canvases Leaning on Brick Wall!
    for (let i = 0; i < 3; i++) {
      const wip = new THREE.Mesh(
        new THREE.BoxGeometry(2.8, 2.2, 0.08),
        new THREE.MeshBasicMaterial({ map: createGalleryArtworkTexture(i + 2) }),
      );
      wip.position.set(-5.8 + i * 4.2, 1.15, -17.6);
      wip.rotation.x = -0.14;
      staticArch.add(wip);
    }
  }

  // Merge all opaque static architecture meshes by material (~1200 meshes/venue -> ~30 merged meshes/venue!)
  mergeStaticArchitectureGroup(staticArch, group, new Set(pbrBindings.map((b) => b.mat)));

  // Container for real 3D GLB furniture & prop models (grouped by floor for interior floor culling!)
  const propsRoot = new THREE.Group();
  const propsByFloor = new Map<number, THREE.Group>();
  group.add(propsRoot);

  // Pre-bucket room lights by floor so update() never allocates a filtered array each frame
  const roomLightsByFloor = new Map<number, RoomLightSpec[]>();
  for (const ls of roomLights) {
    let list = roomLightsByFloor.get(ls.floor);
    if (!list) {
      list = [];
      roomLightsByFloor.set(ls.floor, list);
    }
    list.push(ls);
  }

  // Live animated water jets & ripples for every indoor fountain prop!
  const fountainEffects: AnimatedFountainWater[] = [];
  const fountainFloors: number[] = [];
  for (const p of def.props) {
    const fStyle =
      p.kind === 'art_deco_fountain'
        ? 'art-deco'
        : p.kind === 'fountain_spanish_courtyard'
          ? 'spanish-courtyard'
          : p.kind === 'fountain_modern_zen'
            ? 'modern-zen'
            : p.kind === 'fountain_plaza_grand'
              ? 'plaza-grand'
              : null;
    if (!fStyle) continue;
    const fFloor = p.floor ?? 0;
    const fx = createFountainWaterEffect(fStyle, p.scale ?? 1.0);
    fx.group.position.set(p.x, getVisualFloorBaseY(fFloor) + (p.y ?? 0), p.z);
    if (p.rotY) fx.group.rotation.y = p.rotY;
    group.add(fx.group);
    fountainEffects.push(fx);
    fountainFloors.push(fFloor);
  }

  // Indoor NPC mount points
  const npcs: BuiltNpcHandle[] = [];
  for (let ni = 0; ni < def.npcs.length; ni++) {
    const nDef = def.npcs[ni];
    const npcRoot = new THREE.Group();
    npcRoot.position.set(nDef.x, getVisualFloorBaseY(nDef.floor ?? 0), nDef.z);
    npcRoot.rotation.y = -nDef.yaw;
    group.add(npcRoot);
    let idHash = ni * 31 + 17;
    for (let ci = 0; ci < nDef.id.length; ci++) idHash = (idHash * 33 + nDef.id.charCodeAt(ci)) & 0x7fffffff;
    const personality = createPersonPersonality(idHash);
    npcs.push({ def: nDef, root: npcRoot, avatarRoot: null, rig: null, personality, prevX: nDef.x, prevZ: nDef.z });
  }

  return {
    def,
    group,
    propsRoot,
    propsByFloor,
    pbrBindings,
    fountainEffects,
    fountainFloors,
    npcs,
    doors,
    doorsRoot,
    roomLights,
    roomLightsByFloor,
    danceFloorMat,
    lasers,
    monolithMats,
    baggageClaim,
    airportLive,
    airportSecurity,
    exitRing,
    elevatorRings,
  };
}

export function createInteriorSystem(scene: THREE.Scene): InteriorSystemHandles {
  const venues = new Map<InteriorId, BuiltVenue>();
  const outdoorMarkersRoot = new THREE.Group();
  const storefronts: OutdoorStorefrontHandle[] = [];

  // Shared fixed-size pool of 8 PointLights + 1 interior HemisphereLight.
  // Keep `.visible = false` whenever outdoors so Three.js runs a ZERO-PointLight PBR fragment
  // shader across the entire outdoor city; only turn on the active floor's lights when stepping
  // inside an interior (discrete [E] doorway transition, cached by WebGLPrograms after 1st visit).
  const LIGHT_POOL_SIZE = 8;
  const lightPool: THREE.PointLight[] = [];
  for (let i = 0; i < LIGHT_POOL_SIZE; i++) {
    const pt = new THREE.PointLight(0xfff1dc, 0, 28, 1.35);
    pt.visible = false;
    scene.add(pt);
    lightPool.push(pt);
  }
  const interiorHemi = new THREE.HemisphereLight(0xfff1dc, 0x2a2834, 0);
  interiorHemi.visible = false;
  scene.add(interiorHemi);

  let gfxLightBudget: 2 | 4 | 8 = 8;
  let gfxWindowPeek: WindowPeekMode = 'full';
  let gfxBuildingScaleSq = 1.0;
  let gfxFountainsEnabled = true;

  for (let i = 0; i < INTERIORS.length; i++) {
    const def = INTERIORS[i];
    const built = buildVenueGeometry(def);
    scene.add(built.group);
    venues.set(def.id, built);

    const sf = buildArchitecturalStorefront(def, i);
    outdoorMarkersRoot.add(sf.group);
    storefronts.push(sf);
  }
  scene.add(outdoorMarkersRoot);

  const shadowTex = createContactShadowTexture();
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.55,
  });
  const shadowGeo = new THREE.PlaneGeometry(1.0, 1.0);
  shadowGeo.rotateX(-Math.PI * 0.5);

  return {
    outdoorMarkersRoot,

    applyGraphicsOptions(opts: InteriorGraphicsOptions) {
      gfxLightBudget = opts.lightBudget;
      gfxWindowPeek = opts.windowPeek;
      gfxBuildingScaleSq = opts.buildingScale * opts.buildingScale;
      gfxFountainsEnabled = opts.fountainsAndBirds;
      for (let i = 0; i < LIGHT_POOL_SIZE; i++) {
        if (i >= gfxLightBudget) {
          lightPool[i].visible = false;
          lightPool[i].intensity = 0;
        }
      }
    },

    getDynamicSolidCircles(id: InteriorId, floor: number) {
      const venue = venues.get(id);
      if (!venue) return [];
      const out: DynamicSolidCircle[] = [];
      if (floor === 0 && venue.baggageClaim) {
        const bc = venue.baggageClaim.getDynamicSolidCircles();
        for (let i = 0; i < bc.length; i++) out.push(bc[i]);
      }
      if (floor === 1) {
        if (venue.airportSecurity) {
          const sc = venue.airportSecurity.getDynamicSolidCircles();
          for (let i = 0; i < sc.length; i++) out.push(sc[i]);
        }
        if (venue.airportLive) {
          const lc = venue.airportLive.getDynamicSolidCircles();
          for (let i = 0; i < lc.length; i++) out.push(lc[i]);
        }
      }
      return out;
    },

    attachGltfNpcs(clonePedestrian) {
      for (const venue of venues.values()) {
        for (let i = 0; i < venue.npcs.length; i++) {
          const handle = venue.npcs[i];
          const cloned = clonePedestrian(handle.def.variantIndex, handle.def.uniform);
          if (!cloned) continue;
          cloned.scene.traverse((obj) => {
            if (obj instanceof THREE.Mesh) {
              obj.castShadow = false;
              obj.receiveShadow = false;
            }
          });
          const shadow = new THREE.Mesh(shadowGeo, shadowMat);
          shadow.position.y = 0.036;
          cloned.scene.scale.setScalar(handle.personality.heightScale);
          handle.root.add(shadow, cloned.scene);
          handle.avatarRoot = cloned.scene;

          const rig = createHumanRigController(cloned.scene, cloned.animations, handle.personality.walkClip);
          rig.update(0.016, 0, false, true, i * 0.8);
          rig.mixer.setTime((i * 0.85) % 2.0);
          handle.rig = rig;
        }
        venue.baggageClaim?.attachNpcs(clonePedestrian);
        venue.airportLive?.attachNpcs(clonePedestrian);
        venue.airportSecurity?.attachNpcs(clonePedestrian);
      }
    },

    attachGltfProps(propsMap) {
      // Populate every indoor room across all floors with photorealistic CC0 & Blender 3D furniture & prop GLBs,
      // bucketed into per-floor groups so non-active floors can be culled while indoors!
      for (const venue of venues.values()) {
        for (const p of venue.def.props) {
          const src = propsMap.get(p.kind);
          if (!src) continue;
          const f = p.floor ?? 0;
          let floorGroup = venue.propsByFloor.get(f);
          if (!floorGroup) {
            floorGroup = new THREE.Group();
            venue.propsByFloor.set(f, floorGroup);
            venue.propsRoot.add(floorGroup);
          }
          const instance = src.clone(true);
          instance.position.set(p.x, getVisualFloorBaseY(f) + (p.y ?? 0), p.z);
          instance.rotation.y = p.rotY ?? 0;
          const sc = p.scale ?? 1.0;
          instance.scale.setScalar(sc);
          if (p.kind.startsWith('luggage_') || p.kind === 'airport_rolling_suitcase') {
            applyLuggagePalette(instance, Math.abs(Math.round(p.x * 11 + p.z * 17)));
          }
          floorGroup.add(instance);
        }

        // Attach realistic varied rolling luggage (11 distinct 3D silhouettes × 24 real-world palettes) beside travelers!
        for (let ni = 0; ni < venue.npcs.length; ni++) {
          const handle = venue.npcs[ni];
          if (!handle.def.carryLuggage) continue;
          const bag = createVariedLuggageMesh(propsMap, `${handle.def.id}:${ni}`, true);
          if (!bag) continue;
          handle.luggageRoot = bag;
          handle.root.add(bag);
          if (handle.avatarRoot) {
            applyLuggagePullPose(handle.avatarRoot, bag, false, ni * 0.7);
          }
        }
        venue.baggageClaim?.attachProps(propsMap);
        venue.airportLive?.attachProps(propsMap);
        venue.airportSecurity?.attachProps(propsMap);
      }

      // Also mount outdoor sidewalk storefront props (potted palms & café chalkboard!)
      for (const sf of storefronts) {
        for (const slot of sf.propMountSlots) {
          const src = propsMap.get(slot.kind);
          if (!src) continue;
          const instance = src.clone(true);
          instance.position.copy(slot.pos);
          instance.rotation.y = slot.rotY;
          instance.scale.setScalar(slot.scale);
          sf.group.add(instance);
        }
      }
    },

    applyPbrTextures(texMap) {
      // UVs are pre-scaled per surface geometry, so every material shares the base PBR textures directly
      // with zero texture cloning (~750 cloned textures -> 24 shared GPU textures)!
      for (const pbr of Object.values(texMap)) {
        if (!pbr) continue;
        pbr.map.wrapS = THREE.RepeatWrapping;
        pbr.map.wrapT = THREE.RepeatWrapping;
        pbr.normalMap.wrapS = THREE.RepeatWrapping;
        pbr.normalMap.wrapT = THREE.RepeatWrapping;
        pbr.roughnessMap.wrapS = THREE.RepeatWrapping;
        pbr.roughnessMap.wrapT = THREE.RepeatWrapping;
      }

      const disposedFallbackMaps = new Set<THREE.Texture>();
      for (const venue of venues.values()) {
        for (const b of venue.pbrBindings) {
          const pbr = texMap[b.key];
          if (!pbr) continue;
          if (b.mat.map && b.mat.map !== pbr.map && !disposedFallbackMaps.has(b.mat.map)) {
            disposedFallbackMaps.add(b.mat.map);
            const img = b.mat.map.image as unknown;
            if (typeof HTMLCanvasElement !== 'undefined' && img instanceof HTMLCanvasElement) {
              img.width = 0;
              img.height = 0;
            }
            b.mat.map.dispose();
          }
          b.mat.map = pbr.map;
          b.mat.normalMap = pbr.normalMap;
          b.mat.roughnessMap = pbr.roughnessMap;
          b.mat.color.setHex(b.tintHex);
          b.mat.needsUpdate = true;
        }
      }
    },

    setActiveInterior(id: InteriorId | null) {
      // Every venue building & its outdoor storefront remain visible at all times so inside and outside windows
      // are 1-to-1 physical openings you can see through from both the sidewalk and inside the rooms!
      outdoorMarkersRoot.visible = true;
      for (const sf of storefronts) {
        sf.thresholdRing.visible = id === null;
      }
      for (const [vid, venue] of venues) {
        venue.group.visible = true;
        const isCurrent = vid === id;
        venue.exitRing.visible = isCurrent;
        for (const eRing of venue.elevatorRings) {
          eRing.visible = isCurrent;
        }
      }
    },

    update(
      elapsed: number,
      dt: number,
      activeId: InteriorId | null,
      playerX: number,
      playerZ: number,
      playerY = INTERIOR_ORIGIN_Y,
      openDoorIds?: ReadonlySet<string>,
      ownedKeycards?: ReadonlySet<string>,
      flightTicket?: PlayerFlightTicket | null,
    ) {
      const exitPulse = 1 + Math.sin(elapsed * 3.6) * 0.1;

      // Compute player world coordinates & active floor for deterministic, rock-steady interior lighting
      let pWorldX = playerX;
      let pWorldZ = playerZ;
      let activeFloor = 0;
      const activeVenue = activeId ? venues.get(activeId) : undefined;
      if (activeVenue) {
        activeFloor = getFloorFromPlayerY(playerY, activeVenue.def);
        const pw = interiorLocalToWorld(activeVenue.def, playerX, playerY, playerZ, activeFloor);
        pWorldX = pw.x;
        pWorldZ = pw.z;
      }

      // Distance-cull outdoor architectural storefronts (~250+ meshes across 22 venues)
      const storefrontCullSq = 300 * 300 * Math.max(0.5, gfxBuildingScaleSq);
      const ringPulseSq = 120 * 120;
      for (let i = 0; i < storefronts.length; i++) {
        const sf = storefronts[i];
        const sdx = sf.x - pWorldX;
        const sdz = sf.z - pWorldZ;
        const sdSq = sdx * sdx + sdz * sdz;
        const showSf = sdSq < storefrontCullSq;
        sf.group.visible = showSf;
        if (showSf && activeId === null) {
          const showRing = sdSq < ringPulseSq;
          sf.thresholdRing.visible = showRing;
          if (showRing) {
            const s = 1 + Math.sin(elapsed * 3.0 + sf.phase) * 0.08;
            sf.thresholdRing.scale.set(s, s, 1);
          }
        } else if (activeId !== null) {
          sf.thresholdRing.visible = false;
        }
      }

      for (const [vid, venue] of venues) {
        const isActive = vid === activeId;
        const edx = pWorldX - venue.def.entranceX;
        const edz = pWorldZ - venue.def.entranceZ;
        const distSq = edx * edx + edz * edz;

        // Keep architectural exterior shells visible up to scaled building range (with an expanded floor for
        // the 104m Sol Coast International Terminal so it stays solid across the entire airfield & runway!),
        // while gating dense indoor GLB props, rigged staff NPCs, and animated fountains by windowPeek setting!
        const shellDistSq =
          vid === 'airport-terminal'
            ? Math.max(620 * 620, 460 * 460 * gfxBuildingScaleSq)
            : 460 * 460 * gfxBuildingScaleSq;
        const showShell = isActive || distSq < shellDistSq;
        const outdoorPeekDistSq = gfxWindowPeek === 'full' ? 68 * 68 : gfxWindowPeek === 'nearby' ? 42 * 42 : 0;
        const showInside = isActive || (outdoorPeekDistSq > 0 && distSq < outdoorPeekDistSq);
        // When outdoors peeking through street-level windows, only render ground floor (floor 0) —
        // upper floors (e.g. Airport 2F gates, Hotel 2F/3F suites) aren't visible from the street anyway!
        const outdoorGroundFloorOnly = !isActive;
        venue.group.visible = showShell;
        venue.propsRoot.visible = showInside;
        venue.doorsRoot.visible = showInside;

        if (showInside) {
          // When indoors, cull non-active floors' dense furniture & NPCs; when outdoors in 'nearby' peek
          // mode, show only ground-floor lobby props visible through street-level windows!
          for (const [fl, fGroup] of venue.propsByFloor) {
            fGroup.visible = isActive ? fl === activeFloor : !outdoorGroundFloorOnly || fl === 0;
          }
          for (let i = 0; i < venue.npcs.length; i++) {
            const h = venue.npcs[i];
            const npcFl = h.def.floor ?? 0;
            h.root.visible = isActive ? npcFl === activeFloor : !outdoorGroundFloorOnly || npcFl === 0;
          }
          for (let i = 0; i < venue.fountainEffects.length; i++) {
            venue.fountainEffects[i].group.visible =
              gfxFountainsEnabled && (isActive ? venue.fountainFloors[i] === activeFloor : !outdoorGroundFloorOnly || venue.fountainFloors[i] === 0);
          }
          venue.baggageClaim?.update(elapsed, dt, !isActive || activeFloor === 0);
          venue.airportLive?.update(elapsed, dt, !isActive || activeFloor === 0, isActive && activeFloor === 1);
          venue.airportSecurity?.update(
            elapsed,
            dt,
            isActive && activeFloor === 1,
            isActive ? { x: playerX, z: playerZ, floor: activeFloor, ticket: flightTicket ?? null } : undefined,
          );
        } else {
          for (let i = 0; i < venue.npcs.length; i++) {
            venue.npcs[i].root.visible = false;
          }
          for (let i = 0; i < venue.fountainEffects.length; i++) {
            venue.fountainEffects[i].group.visible = false;
          }
          venue.baggageClaim?.update(elapsed, dt, false);
          venue.airportLive?.update(elapsed, dt, false, false);
          venue.airportSecurity?.update(elapsed, dt, false);
        }

        if (!showInside) continue;

        if (isActive) {
          venue.exitRing.visible = true;
          venue.exitRing.scale.set(exitPulse, exitPulse, 1);
          for (const eRing of venue.elevatorRings) {
            eRing.visible = true;
            eRing.scale.set(exitPulse, exitPulse, 1);
          }
        }

        // Smoothly swing real 3D hinged doors open/closed & update electronic keycard reader LEDs!
        for (const dh of venue.doors) {
          const wantOpen = isActive && openDoorIds?.has(dh.def.id) ? 1 : 0;
          dh.openProgress = lerp(dh.openProgress, wantOpen, clamp(dt * 7.5, 0, 1));
          const angle = dh.openProgress * Math.PI * 0.52 * dh.def.swingDir;
          dh.pivotA.rotation.y = angle;
          if (dh.pivotB) {
            dh.pivotB.rotation.y = -angle;
          }
          if (dh.readerLedMat) {
            const unlocked =
              !dh.def.occupied &&
              (!dh.def.requiredKeycard || Boolean(ownedKeycards?.has(dh.def.requiredKeycard)));
            const ledHex = unlocked ? 0x46f7b4 : 0xff3b5c;
            if (dh.lastLedHex !== ledHex) {
              dh.lastLedHex = ledHex;
              dh.readerLedMat.color.setHex(ledHex);
            }
          }
        }

        // Animate Club Neon pulsing LED floor & sweeping lasers
        if (venue.danceFloorMat) {
          const hue = (elapsed * 0.14) % 1;
          venue.danceFloorMat.emissive.setHSL(hue, 0.95, 0.55);
          venue.danceFloorMat.emissiveIntensity = 1.1 + Math.sin(elapsed * 6.4) * 0.45;
        }
        if (venue.lasers) {
          for (let idx = 0; idx < venue.lasers.length; idx++) {
            const beam = venue.lasers[idx];
            beam.rotation.z = Math.sin(elapsed * (1.4 + idx * 0.3) + idx * 1.2) * 0.55;
            beam.rotation.x = Math.cos(elapsed * (1.1 + idx * 0.25) + idx) * 0.35;
          }
        }

        // Animate Wynwood Gallery Neon Light Installation monoliths!
        if (venue.monolithMats) {
          for (let idx = 0; idx < venue.monolithMats.length; idx++) {
            const mat = venue.monolithMats[idx];
            const hue = (elapsed * 0.08 + idx * 0.19) % 1;
            mat.emissive.setHSL(hue, 0.95, 0.58);
            mat.emissiveIntensity = 1.5 + Math.sin(elapsed * 2.5 + idx) * 0.5;
          }
        }

        // Animate visible indoor fountain water jets & ripples!
        for (let i = 0; i < venue.fountainEffects.length; i++) {
          const fx = venue.fountainEffects[i];
          if (fx.group.visible) fx.update(elapsed);
        }

        const playerFloor = isActive ? activeFloor : -1;
        const localPlayerX = isActive ? playerX : 9999;
        const localPlayerZ = isActive ? playerZ : 9999;

        // Step living hotel staff patrols (bellhops, maids, room service) & drive real mocap Walk/Idle!
        for (let i = 0; i < venue.npcs.length; i++) {
          const h = venue.npcs[i];
          h.prevX = h.def.x;
          h.prevZ = h.def.z;
        }
        stepInteriorPatrols(venue.def, dt, localPlayerX, localPlayerZ, playerFloor);

        for (let i = 0; i < venue.npcs.length; i++) {
          const handle = venue.npcs[i];
          const npcFloor = handle.def.floor ?? 0;
          const npcBaseY = getVisualFloorBaseY(npcFloor);

          handle.root.position.x = handle.def.x;
          handle.root.position.z = handle.def.z;
          if (handle.def.knockedOut) {
            handle.root.position.y = npcBaseY + 0.19;
            handle.root.rotation.order = 'YXZ';
            handle.root.rotation.set(-Math.PI * 0.48, -handle.def.yaw, 0);
            if (handle.rig && handle.root.visible) {
              handle.rig.update(dt, 0, false, true, elapsed + i, true);
            }
            continue;
          }
          handle.root.rotation.order = 'YXZ';
          handle.root.rotation.x = 0;
          handle.root.rotation.z = 0;
          if (!handle.def.dancing) {
            handle.root.position.y = npcBaseY;
          }

          if (!handle.rig || !handle.root.visible) continue;

          const moved = Math.hypot(handle.def.x - handle.prevX, handle.def.z - handle.prevZ);
          const speedMps = dt > 0.001 ? moved / dt : 0;

          const dx = localPlayerX - handle.def.x;
          const dz = localPlayerZ - handle.def.z;
          const dSq = dx * dx + dz * dz;
          const targetYaw =
            handle.def.hostile || speedMps > 0.2
              ? handle.def.yaw
              : npcFloor === playerFloor && dSq < 4.2 * 4.2
                ? yawFromDir(dx, dz)
                : handle.def.yaw;
          const curYaw = -handle.root.rotation.y;
          const nextYaw = lerpAngle(curYaw, targetYaw, clamp(dt * (handle.def.hostile ? 12.0 : 5.0), 0, 1));
          handle.root.rotation.y = -nextYaw;

          if (handle.def.dancing && !handle.def.hostile) {
            handle.root.position.y = npcBaseY + Math.abs(Math.sin(elapsed * 5.4 + i * 1.1)) * 0.08;
            handle.root.rotation.z = Math.sin(elapsed * 2.7 + i * 0.9) * 0.055;
            handle.rig.update(dt, 0.1, false, true, elapsed + i);
          } else {
            const animSpeed =
              handle.def.hostile && speedMps > 0.2
                ? speedMps * 2.4
                : speedMps > 0.15
                  ? 2.25 * handle.personality.speedMul
                  : 0;
            handle.rig.update(dt, animSpeed, Boolean(handle.def.hostile && speedMps > 2.0), true, elapsed + i);
          }
          if (handle.avatarRoot && !handle.def.knockedOut) {
            if (!handle.def.hostile && !handle.def.dancing) {
              applyPersonMannerismPose(
                handle.avatarRoot,
                handle.personality,
                speedMps > 0.15,
                elapsed + i,
                Boolean(handle.luggageRoot),
              );
            }
            if (handle.luggageRoot && !handle.def.hostile) {
              applyLuggagePullPose(handle.avatarRoot, handle.luggageRoot, speedMps > 0.15, elapsed + i);
            }
            applyCombatPoseOverlay(handle.avatarRoot, {
              attackKind: handle.def.attackKind ?? 'none',
              attackTimer: handle.def.attackTimer ?? 0,
              attackDuration: handle.def.attackDuration ?? 0,
              hitFlinchTimer: handle.def.hitFlinchTimer ?? 0,
            });
          }
        }
      }

      // Assign the fixed light pool ONLY when inside an interior.
      // Outdoors, keep ALL interior point lights & interior hemi hidden (`visible = false`)
      // so Three.js runs without an 8-PointLight PBR fragment shader across the entire city!
      const assignedSpecs: RoomLightSpec[] = activeVenue
        ? activeVenue.roomLightsByFloor.get(activeFloor) ?? EMPTY_ROOM_LIGHTS
        : EMPTY_ROOM_LIGHTS;
      const lightsActive = Boolean(activeVenue) && assignedSpecs.length > 0;
      const budget = gfxLightBudget;
      const budgetBoost = budget === 2 ? 1.35 : budget === 4 ? 1.15 : 1.0;

      for (let i = 0; i < LIGHT_POOL_SIZE; i++) {
        const pt = lightPool[i];
        const enabledSlot = lightsActive && i < budget;
        const spec = enabledSlot ? assignedSpecs[i] : undefined;
        if (spec) {
          pt.visible = true;
          pt.position.set(spec.worldX, spec.worldY, spec.worldZ);
          pt.color.setHex(spec.color);
          pt.intensity = spec.intensity * budgetBoost;
          pt.distance = spec.distance;
        } else {
          pt.visible = false;
          pt.intensity = 0;
        }
      }
      if (activeVenue) {
        const pr = activeVenue.def.rooms[0];
        const isDarkClub =
          activeVenue.def.id === 'club-neon' ||
          activeVenue.def.id === 'neon-arcade' ||
          activeVenue.def.id === 'bayview-penthouse' ||
          activeVenue.def.id === 'emerald-casino';
        interiorHemi.visible = true;
        interiorHemi.color.setHex(pr.lightColor);
        interiorHemi.groundColor.setHex(isDarkClub ? 0x2c2436 : 0xa6b0be);
        interiorHemi.intensity = pr.ambientIntensity * (budget === 2 ? 1.45 : budget === 4 ? 1.2 : 1.0);
      } else {
        interiorHemi.visible = false;
        interiorHemi.intensity = 0;
      }
    },
  };
}
