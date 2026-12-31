import { PED_MAX_HP, SECURITY_MAX_HP, type HumanAttackKind } from '../core/health';
import { clamp, distXZ, forwardFromYaw, lerp, lerpAngle, resolveCircleAABB, resolveCircleOBB, rightFromYaw, yawFromDir, type AABB, type OBB2D } from '../core/math';
import type { PropKind } from '../art/props';
import type { Uniform } from '../art/people';
import type { FootMoveInput, PlayerState } from '../entities/player';
import type { DynamicSolidCircle } from './airportSecuritySystem';
import type { PlayerFlightTicket } from './airportSimulation';
import { AIRPORT_TERMINAL_CONFIG } from './airportTerminalInterior';
import { ARENA_CONFIG } from './arenaInside';
import { getGroundHeight } from './cityData';

/** What a floor or wall is made of. */
export type InteriorTextureKey = 'marble' | 'parquet' | 'brick' | 'plaster' | 'terracotta' | 'tile_white' | 'concrete' | 'wood_panel' | 'stone' | 'deco' | 'palm' | 'beadboard' | 'slat';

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
  | 'airport-terminal'
  | 'sol-arena';

export type CeilingStyle =
  | 'coffered'
  | 'rafters'
  | 'trusses'
  | 'skylight'
  | 'gallery-track'
  | 'neon-cove'
  /** Tiles in a metal grid with flat light panels. */
  | 'office'
  /** Bare concrete. */
  | 'slab';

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
  /** Drawn by the venue itself: no walls, floor, ceiling or lamps of its own. */
  open?: boolean;
  /** Part of one great space shared by several storeys, such as the seats of an arena. */
  bowl?: boolean;
  /** Holes for stairs. */
  floorHoles?: readonly { minX: number; maxX: number; minZ: number; maxZ: number }[];
  ceilingHoles?: readonly { minX: number; maxX: number; minZ: number; maxZ: number }[];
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
  kind: PropKind;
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
  /** Sits on the chair or bench at this spot, facing `yaw`, unless provoked. */
  seated?: boolean;
  /** Being moved by the police station's rules, so the usual patrol waits. */
  onDuty?: boolean;
  /** Not in the building at the moment. */
  away?: boolean;
  /** Stands on something this high. */
  lift?: number;
  floor?: number;
  /** Optional 3D hotel staff uniform (bellhop, maid, concierge, bartender, waiter, security) */
  uniform?: Uniform;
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
  /** Said instead of the hotel's keycard hint when the door is locked. */
  lockedPrompt?: string;
  /** A cell door of steel bars that slides this many metres along the wall. */
  barred?: number;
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
    | 'international-terminal'
    | 'arena';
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
  /** A second way in and out: where it is inside, and where it leads. */
  sideDoor?: { x: number; z: number; yaw: number; outX: number; outZ: number; outYaw: number; label: string };
  /** Every storey can be seen from the others, so all are drawn at once. */
  openPlan?: boolean;
  /** Which storeys can be seen from a room of an open-plan venue. */
  storeysSeenFrom?(roomId: string): 'own' | 'all';
  floorNames?: readonly string[];
  /** Height of the walking surface above its storey: stairs, ramps and rows of seats. */
  rise?(floor: number, x: number, z: number): number;
  /** Like `rise`, for the ground under the camera. */
  eyeFloor?(floor: number, x: number, z: number): number;
  /** The storey somebody belongs to after walking to a spot. */
  floorAfter?(floor: number, x: number, z: number): number;
  /** Whether a spot is taken up by something that is not a box. */
  solidAt?(floor: number, x: number, z: number): boolean;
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
  if (def.floorNames) return def.floorNames[floor] ?? null;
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
    if (npc.knockedOut || npc.hostile || npc.onDuty || npc.away) continue;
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

export interface WallSegment {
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

export function computeRoomWallSegments(rooms: InteriorRoomDef[], doorways: InteriorDoorwayDef[]): WallSegment[] {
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
const PROP_FOOTPRINTS: Partial<Record<PropKind, [number, number]>> = {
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
  display_shelves: [1.04, 0.36],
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
  cocktail_bar: [4.20, 1.35],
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
  police_desk: [1.52, 0.76],
  office_chair: [0.56, 0.56],
  dispatch_console: [2.60, 1.00],
  filing_cabinet: [0.46, 0.62],
  office_copier: [0.94, 0.64],
  coffee_station: [1.46, 0.60],
  linked_seats: [2.20, 0.54],
  leaflet_rack: [0.72, 0.36],
  water_cooler: [0.36, 0.34],
  booking_counter: [3.32, 1.10],
  fingerprint_station: [0.74, 0.66],
  mugshot_camera: [0.50, 0.50],
  cuff_bench: [2.60, 0.46],
  interview_table: [1.52, 0.84],
  steel_chair: [0.44, 0.46],
  cell_bunk: [1.96, 0.72],
  cell_toilet: [0.50, 0.62],
  cell_bench: [2.24, 0.48],
  evidence_lockers: [1.50, 0.50],
  gun_lockers: [0.86, 0.24],
  staff_lockers: [1.50, 0.46],
  evidence_shelving: [2.14, 0.52],
  wall_flag: [0.34, 0.34],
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
        wallColor: 0xe8cfb4,
        ceilingColor: 0xefe5d5,
        lightColor: 0xffdfb8,
        lightIntensity: 1.5,
        ambientIntensity: 0.9,
        floorRoughness: 0.3,
        floorPbr: 'marble',
        floorTint: 0xe4d8c6,
        wallPbr: 'deco',
        wallTint: 0xe8cfb4,
        wainscotColor: 0x6a4631,
        crownColor: 0xf1e7d6,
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
        wallColor: 0x5f7a58,
        ceilingColor: 0xe8dec9,
        lightColor: 0xffd9a8,
        lightIntensity: 1.35,
        ambientIntensity: 0.65,
        floorRoughness: 0.4,
        floorPbr: 'parquet',
        floorTint: 0xb98a62,
        wallPbr: 'palm',
        wallTint: 0xffffff,
        wainscotColor: 0x2f4a3d,
        crownColor: 0xe9dfc8,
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
        wallColor: 0xd5bfa0,
        ceilingColor: 0xece2d2,
        lightColor: 0xffe0b8,
        lightIntensity: 1.3,
        ambientIntensity: 0.85,
        floorRoughness: 0.7,
        floorPbr: 'parquet',
        floorTint: 0x9a7458,
        wallPbr: 'deco',
        wallTint: 0xd5bfa0,
        wainscotColor: 0x6a4631,
        crownColor: 0xeee4d2,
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
        wallColor: 0xe5d3bd,
        ceilingColor: 0xf0e8da,
        lightColor: 0xffe2c0,
        lightIntensity: 1.35,
        ambientIntensity: 0.88,
        floorRoughness: 0.5,
        floorPbr: 'parquet',
        floorTint: 0xd9bd98,
        wallPbr: 'plaster',
        wallTint: 0xe5d3bd,
        wainscotColor: 0xefe6d6,
        crownColor: 0xf3ebdd,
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
        wallColor: 0xf0eee8,
        ceilingColor: 0xf1efe9,
        lightColor: 0xfff0dc,
        lightIntensity: 1.45,
        ambientIntensity: 0.92,
        floorRoughness: 0.25,
        floorPbr: 'marble',
        floorTint: 0xdcd8d0,
        wallPbr: 'tile_white',
        wallTint: 0xf0eee8,
        crownColor: 0xefe9de,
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
        wallColor: 0xb9cfc4,
        ceilingColor: 0xeeeade,
        lightColor: 0xffe2c0,
        lightIntensity: 1.35,
        ambientIntensity: 0.88,
        floorRoughness: 0.5,
        floorPbr: 'parquet',
        floorTint: 0xd0b48f,
        wallPbr: 'deco',
        wallTint: 0xb9cfc4,
        wainscotColor: 0x3f665c,
        crownColor: 0xf0eadc,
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
        wallColor: 0xdfe9e4,
        ceilingColor: 0xf1efe9,
        lightColor: 0xfff0dc,
        lightIntensity: 1.45,
        ambientIntensity: 0.92,
        floorRoughness: 0.25,
        floorPbr: 'marble',
        floorTint: 0xd8d8d2,
        wallPbr: 'tile_white',
        wallTint: 0xdfe9e4,
        crownColor: 0xefe9de,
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
        wallColor: 0xe2c9a8,
        ceilingColor: 0xeee3d1,
        lightColor: 0xffdfb8,
        lightIntensity: 1.35,
        ambientIntensity: 0.85,
        floorRoughness: 0.28,
        floorPbr: 'marble',
        floorTint: 0xdccfbb,
        wallPbr: 'deco',
        wallTint: 0xe2c9a8,
        wainscotColor: 0x6a4631,
        crownColor: 0xf1e7d6,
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
        wallColor: 0xeadbc8,
        ceilingColor: 0xefe5d6,
        lightColor: 0xffdcb0,
        lightIntensity: 1.5,
        ambientIntensity: 0.9,
        floorRoughness: 0.3,
        floorPbr: 'marble',
        floorTint: 0xe2d6c4,
        wallPbr: 'plaster',
        wallTint: 0xeadbc8,
        wainscotColor: 0x6a4631,
        crownColor: 0xf3eadb,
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
        wallColor: 0x5f7a58,
        ceilingColor: 0xefe6d8,
        lightColor: 0xffdcb4,
        lightIntensity: 1.4,
        ambientIntensity: 0.88,
        floorRoughness: 0.45,
        floorPbr: 'parquet',
        floorTint: 0xcfae86,
        wallPbr: 'palm',
        wallTint: 0xffffff,
        wainscotColor: 0xefe6d6,
        crownColor: 0xf3eadb,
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
        wallColor: 0xe6e6de,
        ceilingColor: 0xf1efe9,
        lightColor: 0xfff0dc,
        lightIntensity: 1.5,
        ambientIntensity: 0.92,
        floorRoughness: 0.25,
        floorPbr: 'marble',
        floorTint: 0xd9d4c8,
        wallPbr: 'tile_white',
        wallTint: 0xe6e6de,
        crownColor: 0xefe9de,
        ceilingStyle: 'coffered',
      },
    ],
    doorways: [
      // Floor 0: Grand Lobby <-> Ocean Cocktail Lounge (open brass hotel archway)
      { floor: 0, axis: 'x', coord: 10, min: 1.5, max: 6.5, height: 3.8, frameColor: 0x6a4631 },
      // Floor 1: 2F Corridor <-> Suite 201 & Suite 202 (fitted with real hinged keycard doors!), plus En-Suite Bath doors
      { floor: 1, axis: 'x', coord: -12, min: 0.75, max: 2.25, height: 2.6, frameColor: 0x6a4631 },
      { floor: 1, axis: 'x', coord: 12, min: 0.75, max: 2.25, height: 2.6, frameColor: 0x6a4631 },
      { floor: 1, axis: 'z', coord: -4, min: -19.8, max: -18.4, height: 2.5, frameColor: 0x6a4631 },
      { floor: 1, axis: 'z', coord: -4, min: 18.4, max: 19.8, height: 2.5, frameColor: 0x6a4631 },
      // Floor 2: Penthouse Foyer <-> Grand Salon (double doors), Master Bedroom & Marble Spa (hinged doors)
      { floor: 2, axis: 'z', coord: 4, min: -1.5, max: 1.5, height: 3.0, frameColor: 0x6a4631 },
      { floor: 2, axis: 'x', coord: -12, min: -3.2, max: -1.6, height: 2.7, frameColor: 0x6a4631 },
      { floor: 2, axis: 'z', coord: 4, min: -17.8, max: -16.2, height: 2.6, frameColor: 0x6a4631 },
    ],
    windows: [
      // Floor 0 (1F Grand Marble Lobby & Ocean Cocktail Lounge): 1-to-1 matching exterior/interior windows!
      { floor: 0, axis: 'z', coord: 12, min: -8.3, max: -4.1, sillY: 0.85, topY: 3.85, frameColor: 0xf0e6d6, cols: 3 },
      { floor: 0, axis: 'z', coord: 12, min: 4.1, max: 8.3, sillY: 0.85, topY: 3.85, frameColor: 0xf0e6d6, cols: 3 },
      { floor: 0, axis: 'x', coord: -10, min: 5.2, max: 9.6, sillY: 0.95, topY: 3.85, frameColor: 0xf0e6d6, cols: 3 },
      { floor: 0, axis: 'z', coord: -4, min: 4.2, max: 8.2, sillY: 0.95, topY: 3.85, frameColor: 0xf0e6d6, cols: 3 },
      { floor: 0, axis: 'z', coord: 10, min: 13.8, max: 19.2, sillY: 0.95, topY: 3.55, frameColor: 0xf0e6d6, cols: 3 },
      { floor: 0, axis: 'x', coord: 23, min: 7.3, max: 9.4, sillY: 0.95, topY: 3.55, frameColor: 0xf0e6d6, cols: 2 },
      { floor: 0, axis: 'z', coord: -4, min: 11.8, max: 14.8, sillY: 0.95, topY: 3.55, frameColor: 0xf0e6d6, cols: 2 },
      // Floor 1 (2F Guest Corridor + Suite 201 + Bath 201 + Suite 202 + Bath 202): 1-to-1 matching front, side & rear windows!
      { floor: 1, axis: 'z', coord: 5, min: -6.6, max: -4.6, sillY: 0.95, topY: 2.85, frameColor: 0xf0e6d6, cols: 2 },
      { floor: 1, axis: 'z', coord: 5, min: 4.6, max: 6.6, sillY: 0.95, topY: 2.85, frameColor: 0xf0e6d6, cols: 2 },
      { floor: 1, axis: 'z', coord: 6, min: -20.8, max: -17.2, sillY: 0.8, topY: 2.95, frameColor: 0xf0e6d6, cols: 3 },
      { floor: 1, axis: 'x', coord: -22, min: 2.2, max: 4.8, sillY: 0.85, topY: 2.95, frameColor: 0xf0e6d6, cols: 2 },
      { floor: 1, axis: 'z', coord: -4, min: -14.6, max: -12.5, sillY: 0.85, topY: 2.95, frameColor: 0xf0e6d6, cols: 2 },
      {
        floor: 1,
        axis: 'z',
        coord: -10,
        min: -21.0,
        max: -18.4,
        sillY: 1.2,
        topY: 2.75,
        frameColor: 0xf0e6d6,
        cols: 2,
        exteriorTintColor: 0x263844,
        exteriorOpacity: 0.5,
      },
      { floor: 1, axis: 'z', coord: 6, min: 17.2, max: 20.8, sillY: 0.8, topY: 2.95, frameColor: 0xf0e6d6, cols: 3 },
      { floor: 1, axis: 'x', coord: 22, min: 2.2, max: 4.8, sillY: 0.85, topY: 2.95, frameColor: 0xf0e6d6, cols: 2 },
      { floor: 1, axis: 'z', coord: -4, min: 12.5, max: 14.6, sillY: 0.85, topY: 2.95, frameColor: 0xf0e6d6, cols: 2 },
      {
        floor: 1,
        axis: 'z',
        coord: -10,
        min: 18.4,
        max: 21.0,
        sillY: 1.2,
        topY: 2.75,
        frameColor: 0xf0e6d6,
        cols: 2,
        exteriorTintColor: 0x263844,
        exteriorOpacity: 0.5,
      },
      // Floor 2 (3F The Ocean Penthouse): 1-to-1 matching front, side & rear panoramic glass walls!
      { floor: 2, axis: 'z', coord: 10, min: -4.2, max: -1.8, sillY: 0.65, topY: 3.4, frameColor: 0xf0e6d6, cols: 2 },
      { floor: 2, axis: 'z', coord: 10, min: 1.8, max: 4.2, sillY: 0.65, topY: 3.4, frameColor: 0xf0e6d6, cols: 2 },
      { floor: 2, axis: 'x', coord: 5, min: 5.4, max: 8.6, sillY: 0.65, topY: 3.4, frameColor: 0xf0e6d6, cols: 2 },
      { floor: 2, axis: 'z', coord: -8, min: -10.5, max: 10.5, sillY: 0.35, topY: 4.15, frameColor: 0xf0e6d6, cols: 6 },
      { floor: 2, axis: 'z', coord: 4, min: -10.6, max: -5.6, sillY: 0.45, topY: 4.0, frameColor: 0xf0e6d6, cols: 3 },
      { floor: 2, axis: 'z', coord: 4, min: 5.6, max: 10.6, sillY: 0.45, topY: 4.0, frameColor: 0xf0e6d6, cols: 3 },
      { floor: 2, axis: 'z', coord: -8, min: -20.8, max: -13.6, sillY: 0.35, topY: 3.65, frameColor: 0xf0e6d6, cols: 4 },
      { floor: 2, axis: 'x', coord: -22, min: -6.6, max: -3.6, sillY: 0.55, topY: 3.55, frameColor: 0xf0e6d6, cols: 2 },
      {
        floor: 2,
        axis: 'z',
        coord: 10,
        min: -21.0,
        max: -17.2,
        sillY: 0.85,
        topY: 3.1,
        frameColor: 0xf0e6d6,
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
      { kind: 'bistro_table', x: -8, z: 0.8, rotY: 0, floor: 2 },
      { kind: 'dining_chair', x: -8.98, z: 0.8, rotY: Math.PI * 0.5, floor: 2 },
      { kind: 'dining_chair', x: -7.02, z: 0.8, rotY: -Math.PI * 0.5, floor: 2 },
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
        wallColor: 0x5a4250,
        ceilingColor: 0x1c1820,
        lightColor: 0xff9ac4,
        lightIntensity: 1.2,
        ambientIntensity: 0.45,
        floorRoughness: 0.35,
        floorPbr: 'concrete',
        floorTint: 0x57524e,
        wallPbr: 'slat',
        wallTint: 0x5a4250,
        crownColor: 0x2a232c,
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
        wallColor: 0x3e3a4a,
        ceilingColor: 0x121016,
        lightColor: 0xb8d8ff,
        lightIntensity: 1.4,
        ambientIntensity: 0.5,
        floorRoughness: 0.3,
        floorMetalness: 0.25,
        floorPbr: 'concrete',
        floorTint: 0x46423f,
        wallPbr: 'slat',
        wallTint: 0x3e3a4a,
        crownColor: 0x25222c,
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
        wallColor: 0x7c5a62,
        ceilingColor: 0x1a1518,
        lightColor: 0xffb890,
        lightIntensity: 1.35,
        ambientIntensity: 0.55,
        floorRoughness: 0.35,
        floorPbr: 'parquet',
        floorTint: 0x5c4038,
        wallPbr: 'brick',
        wallTint: 0x7c5a62,
        wainscotColor: 0x2c2226,
        crownColor: 0x3a2c30,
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
        wallColor: 0x4a3a46,
        ceilingColor: 0x16131a,
        lightColor: 0xc4b0ff,
        lightIntensity: 1.35,
        ambientIntensity: 0.52,
        floorRoughness: 0.35,
        floorMetalness: 0.2,
        floorPbr: 'concrete',
        floorTint: 0x4c4744,
        wallPbr: 'slat',
        wallTint: 0x4a3a46,
        wainscotColor: 0x2a232c,
        crownColor: 0x2a2430,
        ceilingStyle: 'neon-cove',
        sconceColor: 0x2cf3ff,
      },
    ],
    doorways: [
      { axis: 'z', coord: 10, min: -2.4, max: 2.4, height: 3.1, frameColor: 0x2a2630, accentNeon: 0xff2e93 },
      { axis: 'x', coord: -12, min: -3.5, max: 2.5, height: 3.6, frameColor: 0x2a2630, accentNeon: 0x2cf3ff },
      { axis: 'z', coord: -9, min: -21.0, max: -17.0, height: 3.4, frameColor: 0x2a2630, accentNeon: 0x2cf3ff },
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
        frameColor: 0x2a2630,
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
        frameColor: 0x2a2630,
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
        frameColor: 0x2a2630,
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
        frameColor: 0x2a2630,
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
        frameColor: 0x2a2630,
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
        frameColor: 0x2a2630,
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
        frameColor: 0x2a2630,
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
        frameColor: 0x2a2630,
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
        frameColor: 0x2a2630,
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
        frameColor: 0x2a2630,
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
        frameColor: 0x2a2630,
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
        frameColor: 0x2a2630,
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
      // Main Dance Hall & DJ Stage — twin-turntable DJ rig facing +Z dance floor!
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
        wallColor: 0xe9cf9f,
        ceilingColor: 0xe8dcc2,
        lightColor: 0xffd9a4,
        lightIntensity: 1.4,
        ambientIntensity: 0.9,
        floorRoughness: 0.55,
        floorPbr: 'terracotta',
        floorTint: 0xe6d0c0,
        wallPbr: 'beadboard',
        wallTint: 0xe9cf9f,
        wainscotColor: 0x6b4226,
        crownColor: 0xf1e4c8,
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
        wallColor: 0x5f7a58,
        ceilingColor: 0xe4ecea,
        lightColor: 0xfff0d2,
        lightIntensity: 1.5,
        ambientIntensity: 0.95,
        floorRoughness: 0.5,
        floorPbr: 'terracotta',
        floorTint: 0xddd0c0,
        wallPbr: 'palm',
        wallTint: 0xffffff,
        wainscotColor: 0x3f6b62,
        crownColor: 0xf0e6d0,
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
        wallColor: 0xeceae2,
        ceilingColor: 0xd8d3c8,
        lightColor: 0xfff0da,
        lightIntensity: 1.35,
        ambientIntensity: 0.85,
        floorRoughness: 0.5,
        floorPbr: 'concrete',
        floorTint: 0xa39d94,
        wallPbr: 'tile_white',
        wallTint: 0xeceae2,
        crownColor: 0x4a4540,
        ceilingStyle: 'gallery-track',
      },
    ],
    doorways: [
      { axis: 'x', coord: 8, min: 3.0, max: 8.0, height: 3.6, frameColor: 0x5c3c26 },
      { axis: 'z', coord: 0, min: 2.0, max: 6.2, height: 3.2, frameColor: 0x5c3c26 },
    ],
    windows: [
      { axis: 'z', coord: 11, min: -6.6, max: -3.0, sillY: 0.85, topY: 3.3, frameColor: 0x5c3c26, cols: 3 },
      { axis: 'z', coord: 11, min: 3.0, max: 6.6, sillY: 0.85, topY: 3.3, frameColor: 0x5c3c26, cols: 3 },
      { axis: 'x', coord: -8, min: 6.4, max: 9.6, sillY: 0.9, topY: 3.3, frameColor: 0x5c3c26, cols: 2 },
      { axis: 'z', coord: 11, min: 11.4, max: 18.6, sillY: 0.8, topY: 3.6, frameColor: 0x5c3c26, cols: 5 },
      { axis: 'x', coord: 22, min: 0.4, max: 3.5, sillY: 0.8, topY: 3.6, frameColor: 0x5c3c26, cols: 2 },
      { axis: 'x', coord: 22, min: 6.1, max: 9.2, sillY: 0.8, topY: 3.6, frameColor: 0x5c3c26, cols: 2 },
      { axis: 'x', coord: -8, min: -5.2, max: -2.0, sillY: 1.05, topY: 3.05, frameColor: 0x5c3c26, cols: 2 },
      { axis: 'x', coord: 8, min: -7.5, max: -3.5, sillY: 1.05, topY: 3.05, frameColor: 0x5c3c26, cols: 3 },
    ],
    colliders: [
      // Espresso & pastry bar counter (exact mesh bounds: 5.4x2.0 centered at -4.1, 3.2)
      { minX: -6.8, maxX: -1.4, minZ: 2.2, maxZ: 4.2, minY: 0, maxY: 1.2 },
      // Kitchen stainless prep island (exact mesh bounds: 4.4x1.6 centered at -0.9, -5.3)
      { minX: -3.1, maxX: 1.3, minZ: -6.1, maxZ: -4.5, minY: 0, maxY: 1.1 },
    ],
    props: [
      { kind: 'bistro_table', x: 5.4, z: -6.2, rotY: 0 },
      { kind: 'dining_chair', x: 4.42, z: -6.2, rotY: Math.PI * 0.5 },
      { kind: 'dining_chair', x: 6.38, z: -6.2, rotY: -Math.PI * 0.5 },
      { kind: 'display_shelves', x: 7.5, z: -3.2, rotY: -Math.PI * 0.5 },
      { kind: 'coffee_cart', x: -6.8, z: -3, rotY: Math.PI * 0.5 },
      // Espresso Bar & Bakery — 3-group espresso machine & glass pastry vitrine facing customers (+Z)!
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
        wallColor: 0xf0ece4,
        ceilingColor: 0x3a3a3c,
        lightColor: 0xfff2e0,
        lightIntensity: 1.55,
        ambientIntensity: 0.95,
        floorRoughness: 0.38,
        floorPbr: 'concrete',
        floorTint: 0xb9b4ab,
        wallPbr: 'plaster',
        wallTint: 0xf0ece4,
        crownColor: 0xdcd7cd,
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
        wallColor: 0x4a4a52,
        ceilingColor: 0x17171b,
        lightColor: 0xcfd8ff,
        lightIntensity: 0.9,
        ambientIntensity: 0.35,
        floorRoughness: 0.3,
        floorMetalness: 0.35,
        floorPbr: 'concrete',
        floorTint: 0x45454b,
        wallPbr: 'concrete',
        wallTint: 0x4a4a52,
        crownColor: 0x2e2e33,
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
        wallColor: 0xe0c6b4,
        ceilingColor: 0xd9cfc2,
        lightColor: 0xffe4c0,
        lightIntensity: 1.4,
        ambientIntensity: 0.85,
        floorRoughness: 0.6,
        floorPbr: 'parquet',
        floorTint: 0xc79c74,
        wallPbr: 'brick',
        wallTint: 0xe0c6b4,
        crownColor: 0x5a4334,
        ceilingStyle: 'rafters',
        sconceColor: 0xffe0ad,
      },
    ],
    doorways: [
      { axis: 'x', coord: -11, min: -1.5, max: 3.5, height: 3.8, frameColor: 0x33363a },
      { axis: 'z', coord: -6, min: -2.8, max: 2.8, height: 3.8, frameColor: 0x33363a },
    ],
    windows: [
      { axis: 'z', coord: 10, min: -8.0, max: -2.8, sillY: 0.45, topY: 4.5, frameColor: 0x33363a, cols: 3 },
      { axis: 'z', coord: 10, min: 2.8, max: 8.0, sillY: 0.45, topY: 4.5, frameColor: 0x33363a, cols: 3 },
      { axis: 'x', coord: 11, min: 5.8, max: 8.8, sillY: 0.65, topY: 4.5, frameColor: 0x33363a, cols: 2 },
      { axis: 'x', coord: -10, min: -12.8, max: -8.8, sillY: 0.9, topY: 3.9, frameColor: 0x33363a, cols: 3 },
      { axis: 'x', coord: 10, min: -13.8, max: -9.2, sillY: 0.9, topY: 3.9, frameColor: 0x33363a, cols: 3 },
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
      { kind: 'dining_table', x: 3.8, z: -10.4, rotY: 0 },
      { kind: 'spray_paint', x: 3.2, z: -10.4, rotY: 0, y: 1 },
      { kind: 'spray_paint', x: 4.4, z: -10.2, rotY: 0.4, y: 1 },
      { kind: 'artist_easel', x: 6.6, z: -10.6, rotY: -0.5 },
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
      // Darkroom Light Installation Wing — kinetic chrome & neon light sculpture!
      { kind: 'neon_sculpture_arch', x: -17.5, z: 0, scale: 1.18 },
      { kind: 'gallery_bench', x: -17.5, z: 5.4, rotY: Math.PI, scale: 1.35 },
      { kind: 'gallery_bench', x: -17.5, z: -5.4, rotY: 0, scale: 1.35 },
      { kind: 'stage_lights', x: -21.5, y: 0, z: -5.5, rotY: Math.PI * 0.25, scale: 0.85 },
      // Artist Studio Loft — hardwood A-frame easels with canvases & brushes!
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
        wallColor: 0xd8d3c8,
        ceilingColor: 0x3a3c3f,
        lightColor: 0xfff0dc,
        lightIntensity: 1.5,
        ambientIntensity: 0.9,
        floorRoughness: 0.3,
        floorMetalness: 0.16,
        floorPbr: 'concrete',
        floorTint: 0xa8a49c,
        wallPbr: 'concrete',
        wallTint: 0xd8d3c8,
        wainscotColor: 0x3c3f42,
        crownColor: 0x3c3f42,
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
        wallColor: 0xc9b5a4,
        ceilingColor: 0x2d2f32,
        lightColor: 0xfdf4e6,
        lightIntensity: 1.6,
        ambientIntensity: 0.85,
        floorRoughness: 0.5,
        floorPbr: 'concrete',
        floorTint: 0x8e8b86,
        wallPbr: 'brick',
        wallTint: 0xc9b5a4,
        crownColor: 0x45484a,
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
        wallColor: 0xebe9e3,
        ceilingColor: 0x46494c,
        lightColor: 0xfbf6ec,
        lightIntensity: 1.5,
        ambientIntensity: 0.85,
        floorRoughness: 0.4,
        floorPbr: 'concrete',
        floorTint: 0x9a9791,
        wallPbr: 'tile_white',
        wallTint: 0xebe9e3,
        crownColor: 0x5a5d5f,
        ceilingStyle: 'gallery-track',
      },
    ],
    doorways: [
      { axis: 'z', coord: 0, min: -3.2, max: 3.2, height: 3.8, frameColor: 0x3c3f42 },
      { axis: 'x', coord: 10, min: -8.5, max: -3.5, height: 3.6, frameColor: 0x3c3f42 },
    ],
    windows: [
      { axis: 'z', coord: 10, min: -8.2, max: -2.8, sillY: 0.5, topY: 3.6, frameColor: 0x3c3f42, cols: 3 },
      { axis: 'z', coord: 10, min: 2.8, max: 8.2, sillY: 0.5, topY: 3.6, frameColor: 0x3c3f42, cols: 3 },
      { axis: 'x', coord: -12, min: -13.0, max: -5.0, sillY: 1.2, topY: 4.0, frameColor: 0x3c3f42, cols: 4 },
      { axis: 'x', coord: 22, min: -10.0, max: -2.0, sillY: 0.9, topY: 3.5, frameColor: 0x3c3f42, cols: 4 },
    ],
    colliders: [],
    props: [
      { kind: 'hypercar_turntable', x: -0.5, z: -12.6, rotY: 0 },
      { kind: 'garage_toolbox', x: 21.2, z: -11.6, rotY: -Math.PI * 0.5 },
      { kind: 'tactical_workbench', x: 16.6, z: -2.6, rotY: 0 },
      { kind: 'spray_paint', x: 16.1, z: -2.6, rotY: 0, y: 0.96 },
      { kind: 'spray_paint', x: 17.1, z: -2.5, rotY: 0, y: 0.96 },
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
        wallColor: 0xe6dcc8,
        ceilingColor: 0xebe2d0,
        lightColor: 0xffeccd,
        lightIntensity: 1.55,
        ambientIntensity: 0.95,
        floorRoughness: 0.22,
        floorMetalness: 0.08,
        floorPbr: 'marble',
        floorTint: 0xd8ccb8,
        wallPbr: 'stone',
        wallTint: 0xe6dcc8,
        wainscotColor: 0x4f3a2c,
        crownColor: 0xefe6d4,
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
        wallColor: 0x8a5c3c,
        ceilingColor: 0xeae0cf,
        lightColor: 0xffdfb0,
        lightIntensity: 1.35,
        ambientIntensity: 0.85,
        floorRoughness: 0.4,
        floorPbr: 'parquet',
        floorTint: 0xa87c56,
        wallPbr: 'wood_panel',
        wallTint: 0x8a5c3c,
        crownColor: 0x5e3f2a,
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
        wallColor: 0xb2b1ac,
        ceilingColor: 0x4a4c4f,
        lightColor: 0xeaf2f4,
        lightIntensity: 1.3,
        ambientIntensity: 0.65,
        floorRoughness: 0.4,
        floorMetalness: 0.35,
        floorPbr: 'concrete',
        floorTint: 0x8f8e8a,
        wallPbr: 'concrete',
        wallTint: 0xb2b1ac,
        crownColor: 0x55585a,
        ceilingStyle: 'gallery-track',
      },
    ],
    doorways: [
      { axis: 'x', coord: -11, min: -0.5, max: 4.5, height: 3.8, frameColor: 0x6b5436 },
      { axis: 'z', coord: -2, min: -2.6, max: 2.6, height: 3.6, frameColor: 0x6b5436 },
    ],
    windows: [
      { axis: 'z', coord: 10, min: -8.5, max: -2.8, sillY: 0.6, topY: 4.2, frameColor: 0x6b5436, cols: 3 },
      { axis: 'z', coord: 10, min: 2.8, max: 8.5, sillY: 0.6, topY: 4.2, frameColor: 0x6b5436, cols: 3 },
      { axis: 'x', coord: -23, min: -4.5, max: 4.5, sillY: 0.8, topY: 3.6, frameColor: 0x6b5436, cols: 4 },
    ],
    colliders: [],
    props: [
      { kind: 'tactical_workbench', x: 0, z: -8, rotY: 0 },
      { kind: 'cash_stash_briefcase', x: -0.4, z: -8, rotY: 0.2, y: 0.96 },
      { kind: 'cash_stash_briefcase', x: 0.5, z: -8, rotY: -0.1, y: 0.96 },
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
        wallColor: 0xeef0ea,
        ceilingColor: 0xeceee9,
        lightColor: 0xfff0da,
        lightIntensity: 1.5,
        ambientIntensity: 0.92,
        floorRoughness: 0.4,
        floorPbr: 'parquet',
        floorTint: 0xcfa47a,
        wallPbr: 'beadboard',
        wallTint: 0xeef0ea,
        wainscotColor: 0x3b6580,
        crownColor: 0xeef0ec,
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
        wallColor: 0x7d5a40,
        ceilingColor: 0xe4dccb,
        lightColor: 0xffe0b4,
        lightIntensity: 1.4,
        ambientIntensity: 0.85,
        floorRoughness: 0.42,
        floorPbr: 'parquet',
        floorTint: 0xb08357,
        wallPbr: 'wood_panel',
        wallTint: 0x7d5a40,
        crownColor: 0x4c3526,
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
        wallColor: 0xa9c7cc,
        ceilingColor: 0xe8eeec,
        lightColor: 0xfff2dc,
        lightIntensity: 1.5,
        ambientIntensity: 0.92,
        floorRoughness: 0.32,
        floorPbr: 'marble',
        floorTint: 0xd6d6cf,
        wallPbr: 'beadboard',
        wallTint: 0xa9c7cc,
        wainscotColor: 0xeef0ea,
        crownColor: 0xeef0ea,
        ceilingStyle: 'skylight',
      },
    ],
    doorways: [
      { axis: 'z', coord: 0, min: -3.0, max: 3.0, height: 3.6, frameColor: 0x3b6580 },
      { axis: 'x', coord: 10, min: -8.2, max: -3.2, height: 3.6, frameColor: 0x3b6580 },
    ],
    windows: [
      { axis: 'z', coord: 10, min: -8.2, max: -2.8, sillY: 0.7, topY: 3.5, frameColor: 0xeef0ea, cols: 3 },
      { axis: 'z', coord: 10, min: 2.8, max: 8.2, sillY: 0.7, topY: 3.5, frameColor: 0xeef0ea, cols: 3 },
      { axis: 'x', coord: 22, min: -9.5, max: 1.5, sillY: 0.7, topY: 3.7, frameColor: 0xeef0ea, cols: 5 },
      { axis: 'x', coord: -10, min: -10.5, max: -3.5, sillY: 0.9, topY: 3.4, frameColor: 0xeef0ea, cols: 3 },
    ],
    colliders: [],
    props: [
      { kind: 'bistro_table', x: -7, z: -2.6, rotY: 0 },
      { kind: 'dining_chair', x: -7.98, z: -2.6, rotY: Math.PI * 0.5 },
      { kind: 'dining_chair', x: -6.02, z: -2.6, rotY: -Math.PI * 0.5 },
      { kind: 'bistro_table', x: 5.6, z: -2.4, rotY: 0 },
      { kind: 'dining_chair', x: 4.62, z: -2.4, rotY: Math.PI * 0.5 },
      { kind: 'dining_chair', x: 6.58, z: -2.4, rotY: -Math.PI * 0.5 },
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
      { kind: 'cocktail_bar', x: 16.0, z: -9.6, rotY: 0, scale: 1.05 },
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
        wallColor: 0x4a4458,
        ceilingColor: 0x17151d,
        lightColor: 0xd8b8ff,
        lightIntensity: 1.35,
        ambientIntensity: 0.68,
        floorRoughness: 0.35,
        floorMetalness: 0.2,
        floorPbr: 'concrete',
        floorTint: 0x55504c,
        wallPbr: 'slat',
        wallTint: 0x4a4458,
        crownColor: 0x2c2936,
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
        wallColor: 0xa9d6cf,
        ceilingColor: 0xf0ece0,
        lightColor: 0xffeccd,
        lightIntensity: 1.5,
        ambientIntensity: 0.92,
        floorRoughness: 0.3,
        floorPbr: 'tile_white',
        floorTint: 0xe6e4dc,
        wallPbr: 'tile_white',
        wallTint: 0xa9d6cf,
        wainscotColor: 0xd8664e,
        crownColor: 0xf1ead8,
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
        wallColor: 0xb0714f,
        ceilingColor: 0x5a4334,
        lightColor: 0xffd09a,
        lightIntensity: 1.3,
        ambientIntensity: 0.78,
        floorRoughness: 0.45,
        floorPbr: 'parquet',
        floorTint: 0xb07c52,
        wallPbr: 'brick',
        wallTint: 0xb0714f,
        crownColor: 0x4a3225,
        ceilingStyle: 'rafters',
        sconceColor: 0xffb347,
      },
    ],
    doorways: [
      { axis: 'z', coord: -2, min: -3.2, max: 3.2, height: 3.6, frameColor: 0x3a3646, accentNeon: 0x2cf3ff },
      { axis: 'x', coord: 11, min: -3.0, max: 3.0, height: 3.5, frameColor: 0x3a3646, accentNeon: 0xffcf5c },
    ],
    windows: [
      { axis: 'z', coord: 10, min: -8.5, max: -2.8, sillY: 0.65, topY: 3.6, frameColor: 0x3a3646, cols: 3 },
      { axis: 'z', coord: 10, min: 2.8, max: 8.5, sillY: 0.65, topY: 3.6, frameColor: 0x3a3646, cols: 3 },
      { axis: 'x', coord: -10, min: -12.5, max: -5.5, sillY: 0.85, topY: 3.3, frameColor: 0x3a3646, cols: 3 },
      { axis: 'x', coord: 23, min: -6.5, max: 2.5, sillY: 0.9, topY: 3.4, frameColor: 0x3a3646, cols: 4 },
    ],
    colliders: [],
    props: [
      { kind: 'arcade_cabinet', x: 2.2, z: 3.75, rotY: 0 },
      { kind: 'arcade_cabinet', x: 3.1, z: 3.75, rotY: 0 },
      { kind: 'arcade_cabinet', x: 2.2, z: 2.88, rotY: Math.PI },
      { kind: 'arcade_cabinet', x: 3.1, z: 2.88, rotY: Math.PI },
      { kind: 'bistro_table', x: -2.4, z: -5.6, rotY: 0 },
      { kind: 'dining_chair', x: -3.38, z: -5.6, rotY: Math.PI * 0.5 },
      { kind: 'dining_chair', x: -1.42, z: -5.6, rotY: -Math.PI * 0.5 },
      { kind: 'bistro_table', x: -2.4, z: -9.4, rotY: 0 },
      { kind: 'dining_chair', x: -3.38, z: -9.4, rotY: Math.PI * 0.5 },
      { kind: 'dining_chair', x: -1.42, z: -9.4, rotY: -Math.PI * 0.5 },
      { kind: 'bistro_table', x: 2.4, z: -6.6, rotY: 0 },
      { kind: 'dining_chair', x: 1.42, z: -6.6, rotY: Math.PI * 0.5 },
      { kind: 'dining_chair', x: 3.38, z: -6.6, rotY: -Math.PI * 0.5 },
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
      { kind: 'cocktail_bar', x: 5.4, z: -12.6, rotY: 0, scale: 1.0 },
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
        wallColor: 0xf0e6d8,
        ceilingColor: 0xf1eadd,
        lightColor: 0xfff0da,
        lightIntensity: 1.5,
        ambientIntensity: 0.95,
        floorRoughness: 0.3,
        floorPbr: 'marble',
        floorTint: 0xded2c0,
        wallPbr: 'plaster',
        wallTint: 0xf0e6d8,
        crownColor: 0xf3ecdf,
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
        wallColor: 0x6b5a4a,
        ceilingColor: 0x35322e,
        lightColor: 0xffe8cc,
        lightIntensity: 1.35,
        ambientIntensity: 0.72,
        floorRoughness: 0.4,
        floorPbr: 'concrete',
        floorTint: 0x85827c,
        wallPbr: 'slat',
        wallTint: 0x6b5a4a,
        crownColor: 0x3c352e,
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
        wallColor: 0x5f7a58,
        ceilingColor: 0xf1eadd,
        lightColor: 0xffe6c6,
        lightIntensity: 1.45,
        ambientIntensity: 0.9,
        floorRoughness: 0.42,
        floorPbr: 'parquet',
        floorTint: 0xcfa87c,
        wallPbr: 'palm',
        wallTint: 0xffffff,
        wainscotColor: 0xefe6d6,
        crownColor: 0xf3ebdd,
        ceilingStyle: 'coffered',
        sconceColor: 0xffd79e,
      },
    ],
    doorways: [
      { axis: 'z', coord: -1, min: -2.6, max: 2.6, height: 3.5, frameColor: 0xf0e8da },
      { axis: 'x', coord: 8, min: -7.2, max: -2.8, height: 3.4, frameColor: 0xf0e8da },
    ],
    windows: [
      { axis: 'z', coord: 9, min: -6.8, max: -2.6, sillY: 0.5, topY: 3.8, frameColor: 0xf0e8da, cols: 3 },
      { axis: 'z', coord: 9, min: 2.6, max: 6.8, sillY: 0.5, topY: 3.8, frameColor: 0xf0e8da, cols: 3 },
      { axis: 'x', coord: 18, min: -8.5, max: 0.5, sillY: 0.5, topY: 3.7, frameColor: 0xf0e8da, cols: 4 },
      { axis: 'x', coord: -8, min: -9.5, max: -3.5, sillY: 0.85, topY: 3.4, frameColor: 0xf0e8da, cols: 3 },
    ],
    colliders: [],
    props: [
      { kind: 'bistro_table', x: -3.2, z: -9.6, rotY: 0 },
      { kind: 'dining_chair', x: -4.18, z: -9.6, rotY: Math.PI * 0.5 },
      { kind: 'dining_chair', x: -2.22, z: -9.6, rotY: -Math.PI * 0.5 },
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
        wallColor: 0xd9cfbf,
        ceilingColor: 0xe6ddcd,
        lightColor: 0xffecc8,
        lightIntensity: 1.5,
        ambientIntensity: 0.88,
        floorRoughness: 0.25,
        floorMetalness: 0.15,
        floorPbr: 'marble',
        floorTint: 0x8d8579,
        wallPbr: 'stone',
        wallTint: 0xd9cfbf,
        crownColor: 0x8a7250,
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
        wallColor: 0x6a4c38,
        ceilingColor: 0x2c2723,
        lightColor: 0xffd9a4,
        lightIntensity: 1.4,
        ambientIntensity: 0.78,
        floorRoughness: 0.28,
        floorMetalness: 0.16,
        floorPbr: 'marble',
        floorTint: 0x6d665e,
        wallPbr: 'slat',
        wallTint: 0x6a4c38,
        crownColor: 0x8a7250,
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
        wallColor: 0x6b452f,
        ceilingColor: 0xd8ccb8,
        lightColor: 0xffd9a4,
        lightIntensity: 1.35,
        ambientIntensity: 0.76,
        floorRoughness: 0.4,
        floorPbr: 'parquet',
        floorTint: 0x94693f,
        wallPbr: 'wood_panel',
        wallTint: 0x6b452f,
        crownColor: 0x4a3222,
        ceilingStyle: 'coffered',
        sconceColor: 0xffbe64,
      },
    ],
    doorways: [
      { axis: 'z', coord: 0, min: -3.2, max: 3.2, height: 3.8, frameColor: 0x6b5842 },
      { axis: 'x', coord: -11, min: -7.4, max: -2.6, height: 3.6, frameColor: 0x6b5842 },
    ],
    windows: [
      { axis: 'z', coord: 10, min: -8.2, max: -2.8, sillY: 0.5, topY: 3.9, frameColor: 0x6b5842, cols: 3 },
      { axis: 'z', coord: 10, min: 2.8, max: 8.2, sillY: 0.5, topY: 3.9, frameColor: 0x6b5842, cols: 3 },
      { axis: 'x', coord: 11, min: -11.0, max: -2.5, sillY: 0.45, topY: 4.2, frameColor: 0x6b5842, cols: 4 },
      { axis: 'z', coord: -14, min: -7.5, max: 7.5, sillY: 0.45, topY: 4.2, frameColor: 0x6b5842, cols: 6 },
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
      { kind: 'cocktail_bar', x: 6.4, z: -10.8, rotY: -Math.PI * 0.25, scale: 1.1 },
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
        wallColor: 0x3f7561,
        ceilingColor: 0xe6dcc6,
        lightColor: 0xffe6b8,
        lightIntensity: 1.55,
        ambientIntensity: 0.85,
        floorRoughness: 0.28,
        floorPbr: 'marble',
        floorTint: 0xd2c6ae,
        wallPbr: 'deco',
        wallTint: 0x3f7561,
        wainscotColor: 0x5a3b29,
        crownColor: 0x9a7d4c,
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
        wallColor: 0x8c3f45,
        ceilingColor: 0x3a2a24,
        lightColor: 0xffd9a4,
        lightIntensity: 1.45,
        ambientIntensity: 0.78,
        floorRoughness: 0.42,
        floorPbr: 'parquet',
        floorTint: 0x8a5a40,
        wallPbr: 'deco',
        wallTint: 0x8c3f45,
        wainscotColor: 0x4f3224,
        crownColor: 0x9a7d4c,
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
        wallColor: 0xcfc6b4,
        ceilingColor: 0xd9d2c2,
        lightColor: 0xf4f4e6,
        lightIntensity: 1.4,
        ambientIntensity: 0.75,
        floorRoughness: 0.3,
        floorMetalness: 0.3,
        floorPbr: 'marble',
        floorTint: 0xa9a395,
        wallPbr: 'stone',
        wallTint: 0xcfc6b4,
        crownColor: 0x55604f,
        ceilingStyle: 'gallery-track',
      },
    ],
    doorways: [
      { axis: 'z', coord: -2, min: -3.2, max: 3.2, height: 3.8, frameColor: 0x6b5436 },
      { axis: 'x', coord: 12, min: -10.0, max: -5.0, height: 3.6, frameColor: 0x6b5436 },
    ],
    windows: [
      { axis: 'z', coord: 10, min: -9.5, max: -3.0, sillY: 0.6, topY: 4.0, frameColor: 0x6b5436, cols: 3 },
      { axis: 'z', coord: 10, min: 3.0, max: 9.5, sillY: 0.6, topY: 4.0, frameColor: 0x6b5436, cols: 3 },
      { axis: 'x', coord: -12, min: -14.0, max: -5.5, sillY: 0.7, topY: 4.0, frameColor: 0x6b5436, cols: 4 },
    ],
    colliders: [],
    props: [
      { kind: 'casino_roulette_table', x: -6.6, z: -5.6, rotY: 0 },
      { kind: 'bistro_table', x: 5.4, z: -5.4, rotY: 0 },
      { kind: 'lounge_chair', x: 4.1, z: -5.4, rotY: Math.PI * 0.5 },
      { kind: 'lounge_chair', x: 6.7, z: -5.4, rotY: -Math.PI * 0.5 },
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
      { kind: 'cocktail_bar', x: 0, z: -16.4, rotY: 0, scale: 1.05 },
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
        z: -17.45,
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

  // ─── 12. SOL COAST METRO PRECINCT ───────────────────────────────────────────
  // Laid out like a working station. The public gets the lobby; staff pass a locked door into the squad room,
  // with dispatch, interview and evidence off it; prisoners come in by the sally port to booking and the cells.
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
        id: 'public-lobby', name: 'Public Lobby', shortLabel: 'LOBBY',
        minX: -6, maxX: 6, minZ: 2, maxZ: 10, height: 3.8,
        floorColorA: '#e6e5de', floorColorB: '#d9d8d0', floorMapTint: '#3a4654',
        wallColor: 0xf3f0e6, ceilingColor: 0xf0f0ea, lightColor: 0xf4f8ff, lightIntensity: 1.4, ambientIntensity: 0.85,
        floorPbr: 'concrete', wallPbr: 'plaster', ceilingStyle: 'office',
      },
      {
        id: 'squad-room', name: 'Squad Room', shortLabel: 'SQUAD ROOM',
        minX: -6, maxX: 6, minZ: -8, maxZ: 2, height: 3.4,
        floorColorA: '#6d7f8e', floorColorB: '#677989', floorMapTint: '#2f3c48',
        wallColor: 0xeeeade, ceilingColor: 0xf0f0ea, lightColor: 0xf4f8ff, lightIntensity: 1.4, ambientIntensity: 0.85,
        floorPbr: 'concrete', wallPbr: 'plaster', ceilingStyle: 'office',
      },
      {
        id: 'dispatch', name: '911 Dispatch', shortLabel: 'DISPATCH',
        minX: -6, maxX: 6, minZ: -14, maxZ: -8, height: 3.4,
        floorColorA: '#46535f', floorColorB: '#414e5a', floorMapTint: '#1c2833',
        wallColor: 0x8fa0ad, ceilingColor: 0xf0f0ea, lightColor: 0xf4f8ff, lightIntensity: 1.4, ambientIntensity: 0.85,
        floorPbr: 'concrete', wallPbr: 'plaster', ceilingStyle: 'office',
      },
      {
        id: 'interview', name: 'Interview Room 1', shortLabel: 'INTERVIEW',
        minX: -10.5, maxX: -6, minZ: -2, maxZ: 2, height: 3.2,
        floorColorA: '#767d80', floorColorB: '#70777a', floorMapTint: '#343b40',
        wallColor: 0xd5d8d4, ceilingColor: 0xf0f0ea, lightColor: 0xf4f8ff, lightIntensity: 1.4, ambientIntensity: 0.85,
        floorPbr: 'concrete', wallPbr: 'plaster', ceilingStyle: 'office',
      },
      {
        id: 'observation', name: 'Observation', shortLabel: 'OBSERVE',
        minX: -10.5, maxX: -6, minZ: -5, maxZ: -2, height: 3.2,
        floorColorA: '#4c565e', floorColorB: '#475159', floorMapTint: '#20282e',
        wallColor: 0x6f7f8b, ceilingColor: 0xf0f0ea, lightColor: 0xf4f8ff, lightIntensity: 1.4, ambientIntensity: 0.85,
        floorPbr: 'concrete', wallPbr: 'plaster', ceilingStyle: 'office',
      },
      {
        id: 'evidence', name: 'Evidence & Property', shortLabel: 'EVIDENCE',
        minX: -12, maxX: -6, minZ: -14, maxZ: -5, height: 3.2,
        floorColorA: '#a9aba6', floorColorB: '#a2a49f', floorMapTint: '#3b4044',
        wallColor: 0xe9e6da, ceilingColor: 0xf0f0ea, lightColor: 0xf4f8ff, lightIntensity: 1.4, ambientIntensity: 0.85,
        floorPbr: 'concrete', wallPbr: 'plaster', ceilingStyle: 'slab',
      },
      {
        id: 'booking', name: 'Booking & Intake', shortLabel: 'BOOKING',
        minX: 6, maxX: 16, minZ: -4, maxZ: 3, height: 3.4,
        floorColorA: '#a7a59c', floorColorB: '#9f9d94', floorMapTint: '#2b3f57',
        wallColor: 0xf0ede2, ceilingColor: 0xf0f0ea, lightColor: 0xf4f8ff, lightIntensity: 1.4, ambientIntensity: 0.85,
        floorPbr: 'concrete', wallPbr: 'plaster', ceilingStyle: 'office',
      },
      {
        id: 'cell-block', name: 'Cell Block', shortLabel: 'CELLS',
        minX: 6, maxX: 18, minZ: -11, maxZ: -4, height: 3.2,
        floorColorA: '#9d9b92', floorColorB: '#959389', floorMapTint: '#3a3c3a',
        wallColor: 0xe9e6da, ceilingColor: 0xf0f0ea, lightColor: 0xf4f8ff, lightIntensity: 1.4, ambientIntensity: 0.85,
        floorPbr: 'concrete', wallPbr: 'plaster', ceilingStyle: 'slab',
      },
    ],
    doorways: [
      // Doors
      { axis: 'z', coord: 2, min: 3.4, max: 4.8, height: 2.3, frameColor: 0x2f4a63 },
      { axis: 'z', coord: 2, min: -5.6, max: -4.4, height: 2.3, frameColor: 0x2f4a63 },
      { axis: 'x', coord: -6, min: 0.1, max: 1.3, height: 2.3, frameColor: 0x2f4a63 },
      { axis: 'x', coord: -6, min: -4.4, max: -3.2, height: 2.3, frameColor: 0x2f4a63 },
      { axis: 'x', coord: -6, min: -7.6, max: -6.4, height: 2.3, frameColor: 0x2f4a63 },
      { axis: 'z', coord: -8, min: 2.4, max: 3.9, height: 2.3, frameColor: 0x2f4a63 },
      { axis: 'x', coord: 6, min: -1.2, max: 0.6, height: 2.3, frameColor: 0x2f4a63 },
      { axis: 'z', coord: -4, min: 7.2, max: 8.6, height: 2.3, frameColor: 0x2f4a63 },
      // Openings filled with glass
      { axis: 'z', coord: -8, min: -4.2, max: 1.4, height: 2.3, frameColor: 0x2f4a63 },
      { axis: 'z', coord: -2, min: -9.6, max: -7, height: 2.1, frameColor: 0x2f4a63 },
      { axis: 'z', coord: -4, min: 12.9, max: 15.2, height: 2.3, frameColor: 0x2f4a63 },
    ],
    windows: [
      { axis: 'z', coord: 10, min: -5.4, max: -2.2, sillY: 0.7, topY: 3, frameColor: 0x2f4a63, cols: 2 },
      { axis: 'z', coord: 10, min: 2.2, max: 5.4, sillY: 0.7, topY: 3, frameColor: 0x2f4a63, cols: 2 },
      { axis: 'z', coord: 3, min: 13.2, max: 15.4, sillY: 2.45, topY: 2.95, frameColor: 0x2f4a63, cols: 2 },
      { axis: 'z', coord: -11, min: 6.75, max: 7.75, sillY: 2.35, topY: 2.8, frameColor: 0x2f4a63, cols: 1 },
      { axis: 'z', coord: -11, min: 9.25, max: 10.25, sillY: 2.35, topY: 2.8, frameColor: 0x2f4a63, cols: 1 },
      { axis: 'z', coord: -11, min: 11.75, max: 12.75, sillY: 2.35, topY: 2.8, frameColor: 0x2f4a63, cols: 1 },
      { axis: 'z', coord: -11, min: 15.1, max: 16.1, sillY: 2.35, topY: 2.8, frameColor: 0x2f4a63, cols: 1 },
    ],
    doors: [
      { id: 'precinct-staff-door', label: 'Staff Door', floor: 0, axis: 'z', coord: 2, min: 3.4, max: 4.8, height: 2.3, swingDir: 1, readerSide: 1, requiredKeycard: 'precinct-visitor', lockedPrompt: 'Staff only. Sign in at the front desk', lockedToast: 'Staff only. Officer Vance at the front desk can sign you in.' },
      { id: 'precinct-desk-door', label: 'Front Desk', floor: 0, axis: 'z', coord: 2, min: -5.6, max: -4.4, height: 2.3, swingDir: -1, readerSide: -1, requiredKeycard: 'precinct-staff', lockedPrompt: 'Officers only', lockedToast: 'Only officers go behind the front desk.' },
      { id: 'precinct-interview-door', label: 'Interview Room 1', floor: 0, axis: 'x', coord: -6, min: 0.1, max: 1.3, height: 2.3, swingDir: 1, readerSide: 1, requiredKeycard: 'precinct-staff', lockedPrompt: 'Interview in progress', lockedToast: 'Interview in progress. Officers only.' },
      { id: 'precinct-observation-door', label: 'Observation', floor: 0, axis: 'x', coord: -6, min: -4.4, max: -3.2, height: 2.3, swingDir: 1, readerSide: 1, requiredKeycard: 'precinct-staff', lockedPrompt: 'Officers only', lockedToast: 'Observation is for officers only.' },
      { id: 'precinct-evidence-door', label: 'Evidence', floor: 0, axis: 'x', coord: -6, min: -7.6, max: -6.4, height: 2.3, swingDir: 1, readerSide: 1, requiredKeycard: 'precinct-staff', lockedPrompt: 'Officers only', lockedToast: 'The evidence store is for officers only.' },
      { id: 'precinct-custody-door', label: 'Custody', floor: 0, axis: 'x', coord: 6, min: -1.2, max: 0.6, height: 2.3, swingDir: 1, doubleDoor: true, readerSide: -1, requiredKeycard: 'precinct-staff', lockedPrompt: 'Custody. Escort required', lockedToast: 'Nobody goes into custody without an officer.' },
      { id: 'precinct-cells-door', label: 'Cell Block', floor: 0, axis: 'z', coord: -4, min: 7.2, max: 8.6, height: 2.3, swingDir: 1, readerSide: 1, requiredKeycard: 'precinct-staff', lockedPrompt: 'Cell block. Escort required', lockedToast: 'Nobody goes into the cell block without an officer.' },
      { id: 'precinct-cell-2', label: 'Cell 2', floor: 0, axis: 'z', coord: -7.4, min: 9.25, max: 10.15, height: 2.4, swingDir: 1, barred: 0.86, requiredKeycard: 'precinct-staff', lockedPrompt: 'Cell 2 is locked', lockedToast: 'The cell door does not move.' },
    ],
    colliders: [
      // Front desk
      { minX: -6, maxX: 2.5, minZ: 4.2, maxZ: 4.8, minY: 0, maxY: 3.8 },
      { minX: 2.3, maxX: 2.5, minZ: 2, maxZ: 4.5, minY: 0, maxY: 3.8 },
      // Glass into dispatch, the one-way mirror and the window onto the cells
      { minX: -4.2, maxX: 1.4, minZ: -8.1, maxZ: -7.9, minY: 0, maxY: 3.4 },
      { minX: -9.6, maxX: -7, minZ: -2.1, maxZ: -1.9, minY: 0, maxY: 3.2 },
      { minX: 12.9, maxX: 15.2, minZ: -4.1, maxZ: -3.9, minY: 0, maxY: 3.4 },
      // Cell fronts (the gap is the door of cell 2) and the walls between them
      { minX: 6, maxX: 8.5, minZ: -7.5, maxZ: -7.25, minY: 0, maxY: 3.2 },
      { minX: 8.5, maxX: 9.25, minZ: -7.5, maxZ: -7.25, minY: 0, maxY: 3.2 },
      { minX: 10.15, maxX: 11, minZ: -7.5, maxZ: -7.25, minY: 0, maxY: 3.2 },
      { minX: 11, maxX: 18, minZ: -7.5, maxZ: -7.25, minY: 0, maxY: 3.2 },
      { minX: 8.42, maxX: 8.58, minZ: -11, maxZ: -7.4, minY: 0, maxY: 3.2 },
      { minX: 10.92, maxX: 11.08, minZ: -11, maxZ: -7.4, minY: 0, maxY: 3.2 },
      { minX: 13.42, maxX: 13.58, minZ: -11, maxZ: -7.4, minY: 0, maxY: 3.2 },
      { minX: 16.36, maxX: 16.48, minZ: -11, maxZ: -10.05, minY: 0, maxY: 1.25 },
    ],
    props: [
      // Public lobby and the desk behind the glass
      { kind: 'linked_seats', x: -5.55, z: 7.7, rotY: Math.PI * 0.5 },
      { kind: 'linked_seats', x: 5.55, z: 6.3, rotY: -Math.PI * 0.5 },
      { kind: 'linked_seats', x: 5.55, z: 8.6, rotY: -Math.PI * 0.5 },
      { kind: 'airport_vending_machine', x: -5.45, z: 5.35, rotY: Math.PI * 0.5 },
      { kind: 'leaflet_rack', x: 2.95, z: 2.3, rotY: 0 },
      { kind: 'wall_flag', x: 5.55, z: 2.5, rotY: 0 },
      { kind: 'potted_plant_1', x: -5.4, z: 9.45, rotY: 0 },
      { kind: 'police_desk', x: -2.9, z: 3.85, rotY: 0 },
      { kind: 'police_desk', x: 0.9, z: 3.85, rotY: 0 },
      { kind: 'office_chair', x: -2.9, z: 3.05, rotY: 0 },
      { kind: 'filing_cabinet', x: -0.9, z: 2.42, rotY: 0 },
      { kind: 'filing_cabinet', x: -0.4, z: 2.42, rotY: 0 },
      // Squad room: four pairs of desks, files, copier and coffee
      { kind: 'police_desk', x: -3.6, z: -2.09, rotY: 0 },
      { kind: 'police_desk', x: -3.6, z: -1.31, rotY: Math.PI },
      { kind: 'office_chair', x: -3.6, z: -2.82, rotY: 0 },
      { kind: 'office_chair', x: -3.6, z: -0.58, rotY: Math.PI },
      { kind: 'police_desk', x: -3.6, z: -5.59, rotY: 0 },
      { kind: 'police_desk', x: -3.6, z: -4.81, rotY: Math.PI },
      { kind: 'office_chair', x: -3.6, z: -6.32, rotY: 0 },
      { kind: 'office_chair', x: -3.6, z: -4.08, rotY: Math.PI },
      { kind: 'police_desk', x: 0.6, z: -2.09, rotY: 0 },
      { kind: 'police_desk', x: 0.6, z: -1.31, rotY: Math.PI },
      { kind: 'office_chair', x: 0.6, z: -2.82, rotY: 0 },
      { kind: 'office_chair', x: 0.6, z: -0.58, rotY: Math.PI },
      { kind: 'police_desk', x: 0.6, z: -5.59, rotY: 0 },
      { kind: 'police_desk', x: 0.6, z: -4.81, rotY: Math.PI },
      { kind: 'office_chair', x: 0.6, z: -4.08, rotY: Math.PI },
      { kind: 'evidence_lockers', x: -5.72, z: -5.45, rotY: Math.PI * 0.5 },
      { kind: 'office_copier', x: 5.62, z: -7.2, rotY: -Math.PI * 0.5 },
      { kind: 'filing_cabinet', x: 5.66, z: -6.2, rotY: -Math.PI * 0.5 },
      { kind: 'filing_cabinet', x: 5.66, z: -5.7, rotY: -Math.PI * 0.5 },
      { kind: 'filing_cabinet', x: 5.66, z: -5.2, rotY: -Math.PI * 0.5 },
      { kind: 'coffee_station', x: 5.68, z: -3.6, rotY: -Math.PI * 0.5 },
      { kind: 'water_cooler', x: 5.76, z: -2.5, rotY: -Math.PI * 0.5 },
      { kind: 'staff_lockers', x: 5.75, z: 1.18, rotY: -Math.PI * 0.5 },
      // Dispatch
      { kind: 'dispatch_console', x: -3.9, z: -12.2, rotY: Math.PI },
      { kind: 'dispatch_console', x: 0, z: -12.2, rotY: Math.PI },
      { kind: 'dispatch_console', x: 3.9, z: -12.2, rotY: Math.PI },
      { kind: 'office_chair', x: 0, z: -11.2, rotY: Math.PI },
      { kind: 'filing_cabinet', x: 5.66, z: -9, rotY: -Math.PI * 0.5 },
      { kind: 'water_cooler', x: -5.7, z: -8.6, rotY: Math.PI * 0.5 },
      // Interview and observation
      { kind: 'interview_table', x: -8.3, z: 0, rotY: Math.PI },
      { kind: 'steel_chair', x: -8.75, z: -0.85, rotY: 0 },
      { kind: 'steel_chair', x: -7.85, z: -0.85, rotY: 0 },
      { kind: 'police_desk', x: -8.3, z: -2.5, rotY: 0 },
      { kind: 'office_chair', x: -8.3, z: -3.35, rotY: 0 },
      // Evidence store
      { kind: 'evidence_shelving', x: -11.68, z: -12.3, rotY: Math.PI * 0.5 },
      { kind: 'evidence_shelving', x: -11.68, z: -10.1, rotY: Math.PI * 0.5 },
      { kind: 'evidence_shelving', x: -11.68, z: -7.9, rotY: Math.PI * 0.5 },
      { kind: 'evidence_shelving', x: -9.35, z: -12.1, rotY: Math.PI * 0.5 },
      { kind: 'evidence_shelving', x: -8.8, z: -12.1, rotY: -Math.PI * 0.5 },
      { kind: 'evidence_shelving', x: -9.35, z: -9.9, rotY: Math.PI * 0.5 },
      { kind: 'evidence_shelving', x: -8.8, z: -9.9, rotY: -Math.PI * 0.5 },
      { kind: 'evidence_shelving', x: -6.32, z: -12.3, rotY: -Math.PI * 0.5 },
      { kind: 'evidence_shelving', x: -6.32, z: -10.1, rotY: -Math.PI * 0.5 },
      { kind: 'police_desk', x: -9.2, z: -5.9, rotY: Math.PI },
      { kind: 'filing_cabinet', x: -10.4, z: -5.36, rotY: Math.PI },
      // Booking
      { kind: 'booking_counter', x: 11.6, z: 1.3, rotY: Math.PI },
      { kind: 'filing_cabinet', x: 8.6, z: 2.66, rotY: Math.PI },
      { kind: 'filing_cabinet', x: 9.1, z: 2.66, rotY: Math.PI },
      { kind: 'staff_lockers', x: 6.28, z: 2.0, rotY: Math.PI * 0.5 },
      { kind: 'mugshot_camera', x: 13.95, z: 1.9, rotY: Math.PI * 0.5 },
      { kind: 'fingerprint_station', x: 15.55, z: 0.72, rotY: -Math.PI * 0.5 },
      { kind: 'cuff_bench', x: 11.0, z: -3.7, rotY: 0 },
      { kind: 'gun_lockers', x: 6.62, z: -3.85, rotY: 0 },
      // Cells: a bunk and steel toilet each, benches in the holding tank
      { kind: 'cell_bunk', x: 7.12, z: -10.6, rotY: 0 },
      { kind: 'cell_toilet', x: 8.13, z: -8.5, rotY: -Math.PI * 0.5 },
      { kind: 'cell_bunk', x: 9.62, z: -10.6, rotY: 0 },
      { kind: 'cell_toilet', x: 10.63, z: -8.5, rotY: -Math.PI * 0.5 },
      { kind: 'cell_bunk', x: 12.12, z: -10.6, rotY: 0 },
      { kind: 'cell_toilet', x: 13.13, z: -8.5, rotY: -Math.PI * 0.5 },
      { kind: 'cell_bench', x: 15.1, z: -10.7, rotY: 0 },
      { kind: 'cell_bench', x: 17.7, z: -8.75, rotY: -Math.PI * 0.5 },
      { kind: 'cell_toilet', x: 17.1, z: -10.7, rotY: 0 },
    ],
    npcs: [
      {
        id: 'precinct-morales', name: 'Detective Morales', role: 'Metro Investigations', x: -1.8, z: -5.4, yaw: 0.4, variantIndex: 10, uniform: 'police',
        lines: [
          'Detective Morales: "Our dispatch grid watches all 3 causeways and the Airfield runway."',
          'Detective Morales: "Keep your record clean — or help us track down missing evidence."',
        ],
      },
      {
        id: 'precinct-harper', name: 'Sgt. Harper', role: 'Tactical Dispatch', x: 0, z: -9.8, yaw: 0, variantIndex: 23, uniform: 'police',
        lines: [
          'Sgt. Harper: "All patrol sectors quiet across Ocean Drive and Key Sol."',
        ],
      },
      {
        id: 'precinct-vance', name: 'Officer Vance', role: 'Front Desk', x: -0.75, z: 3.4, yaw: Math.PI, variantIndex: 16, uniform: 'police',
        lines: [
          'Officer Vance: "Welcome to Sol Coast Metro Precinct. Need to file a report?"',
          'Officer Vance: "Staff door stays locked. Sign in with me and tell me who you are here to see."',
        ],
      },
      {
        id: 'precinct-reyes', name: 'Guard Reyes', role: 'Holding Wing', x: 8.4, z: -5.6, yaw: Math.PI * 0.5, variantIndex: 32, uniform: 'police', patrol: [{ x: 8.4, z: -5.6 }, { x: 16.6, z: -5.6 }], patrolSpeed: 0.9,
        lines: [
          'Guard Reyes: "Three singles and a tank. Two is free, and I would like to keep it that way."',
        ],
      },
      {
        id: 'precinct-tate', name: 'Officer Tate', role: 'Escort Duty', x: 5.35, z: 3.7, yaw: -Math.PI * 0.5, variantIndex: 34, uniform: 'police',
        lines: [
          'Officer Tate: "Nobody goes past this door alone. Sign in at the desk first."',
        ],
      },
      {
        id: 'precinct-delgado', name: 'Luis Delgado', role: 'Public Defender', x: -5.5, z: 7.43, yaw: Math.PI * 0.5, variantIndex: 2, seated: true,
        lines: [
          'Luis Delgado: "Forty clients, one bench. I practically live in this lobby."',
        ],
      },
      {
        id: 'precinct-ortiz', name: 'Officer Ortiz', role: 'Booking', x: 11.6, z: 2.25, yaw: 0, variantIndex: 28, uniform: 'police',
        lines: [
          'Officer Ortiz: "Prints, photo, property, phone call. In that order."',
        ],
      },
      {
        id: 'precinct-dunn', name: 'Dispatcher Dunn', role: '911 Operator', x: -3.9, z: -11.2, yaw: 0, variantIndex: 7, uniform: 'police', seated: true,
        lines: [
          'Dispatcher Dunn: "911, what is the address of your emergency?"',
        ],
      },
      {
        id: 'precinct-abara', name: 'Dispatcher Abara', role: '911 Operator', x: 3.9, z: -11.2, yaw: 0, variantIndex: 14, uniform: 'police', seated: true,
        lines: [
          'Dispatcher Abara: "Unit 14, copy. Show you on scene at the Airfield."',
        ],
      },
      {
        id: 'precinct-kline', name: 'Detective Kline', role: 'Burglary', x: 0.6, z: -6.32, yaw: Math.PI, variantIndex: 41, uniform: 'police', seated: true,
        lines: [
          'Detective Kline: "Forty reports, one typewriter finger. Come back Tuesday."',
        ],
      },
      {
        id: 'precinct-suspect', name: 'Man in Interview', role: 'Detained', x: -8.3, z: 0.95, yaw: 0, variantIndex: 20, seated: true,
        lines: [
          'Man in Interview: "I said I want my lawyer. Twice."',
        ],
      },
      {
        id: 'precinct-intake', name: 'New Arrival', role: 'Awaiting Booking', x: 10.4, z: -3.66, yaw: Math.PI, variantIndex: 19, seated: true,
        lines: [
          'New Arrival: "It was a rental. Ask anybody."',
        ],
      },
      {
        id: 'precinct-cell-one', name: 'Eddie Salas', role: 'Cell 1', x: 7.0, z: -10.45, yaw: Math.PI, variantIndex: 18, seated: true,
        lines: [
          'Eddie Salas: "Hey. What time is it out there?"',
        ],
      },
      {
        id: 'precinct-tank-a', name: 'Holding Tank', role: 'Detained', x: 15.3, z: -10.62, yaw: Math.PI, variantIndex: 32, seated: true,
        lines: [
          'Holding Tank: "They had doughnuts. I could smell them."',
        ],
      },
      {
        id: 'precinct-tank-b', name: 'Holding Tank', role: 'Detained', x: 14.9, z: -8.2, yaw: Math.PI, variantIndex: 42,
        lines: [
          'Holding Tank: "You here to bail somebody out?"',
        ],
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
        wallColor: 0xeef0ea,
        ceilingColor: 0xeceeea,
        lightColor: 0xfbf6ec,
        lightIntensity: 1.55,
        ambientIntensity: 0.95,
        floorRoughness: 0.35,
        floorPbr: 'tile_white',
        floorTint: 0xdfe0da,
        wallPbr: 'plaster',
        wallTint: 0xeef0ea,
        wainscotColor: 0x8db9b5,
        crownColor: 0xeef0ea,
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
        wallColor: 0xdfe9e4,
        ceilingColor: 0xeaeeea,
        lightColor: 0xf6f8f6,
        lightIntensity: 1.55,
        ambientIntensity: 0.92,
        floorRoughness: 0.35,
        floorPbr: 'tile_white',
        floorTint: 0xd9dbd5,
        wallPbr: 'tile_white',
        wallTint: 0xdfe9e4,
        crownColor: 0x9cc0ba,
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
        wallColor: 0xdfe8e2,
        ceilingColor: 0xeaeeea,
        lightColor: 0xf6f8f2,
        lightIntensity: 1.5,
        ambientIntensity: 0.9,
        floorRoughness: 0.35,
        floorPbr: 'marble',
        floorTint: 0xd6d8d2,
        wallPbr: 'beadboard',
        wallTint: 0xdfe8e2,
        crownColor: 0x9cc0ba,
        ceilingStyle: 'skylight',
      },
    ],
    doorways: [
      { axis: 'z', coord: 0, min: -3.2, max: 3.2, height: 3.5, frameColor: 0x8db9b5 },
      { axis: 'x', coord: 10, min: -7.5, max: -2.5, height: 3.4, frameColor: 0x8db9b5 },
    ],
    windows: [
      { axis: 'z', coord: 10, min: -8.2, max: -2.8, sillY: 0.65, topY: 3.5, frameColor: 0xe8ebe6, cols: 3 },
      { axis: 'z', coord: 10, min: 2.8, max: 8.2, sillY: 0.65, topY: 3.5, frameColor: 0xe8ebe6, cols: 3 },
      { axis: 'x', coord: 20, min: -8.5, max: 0.5, sillY: 0.8, topY: 3.4, frameColor: 0xe8ebe6, cols: 4 },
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
        wallColor: 0xf0e4cc,
        ceilingColor: 0xe9efe9,
        lightColor: 0xfff0d8,
        lightIntensity: 1.55,
        ambientIntensity: 0.94,
        floorRoughness: 0.5,
        floorPbr: 'parquet',
        floorTint: 0xd3b084,
        wallPbr: 'beadboard',
        wallTint: 0xf0e4cc,
        wainscotColor: 0x6fb3b0,
        crownColor: 0xf3ead8,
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
        wallColor: 0xb9b0a6,
        ceilingColor: 0x2c2d2f,
        lightColor: 0xf8f6f0,
        lightIntensity: 1.5,
        ambientIntensity: 0.82,
        floorRoughness: 0.75,
        floorPbr: 'concrete',
        floorTint: 0x5e5d5c,
        wallPbr: 'brick',
        wallTint: 0xb9b0a6,
        crownColor: 0x3c3d3e,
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
        wallColor: 0x5f7a58,
        ceilingColor: 0xebe6d8,
        lightColor: 0xffeed4,
        lightIntensity: 1.5,
        ambientIntensity: 0.92,
        floorRoughness: 0.45,
        floorPbr: 'terracotta',
        floorTint: 0xe3d3c2,
        wallPbr: 'palm',
        wallTint: 0xffffff,
        wainscotColor: 0xe08a72,
        crownColor: 0xf3ead8,
        ceilingStyle: 'skylight',
      },
    ],
    doorways: [
      { axis: 'z', coord: 0, min: -3.2, max: 3.2, height: 3.6, frameColor: 0x6fb3b0 },
      { axis: 'x', coord: 10, min: -7.5, max: -2.5, height: 3.4, frameColor: 0x6fb3b0 },
    ],
    windows: [
      { axis: 'z', coord: 10, min: -8.2, max: -2.8, sillY: 0.55, topY: 3.5, frameColor: 0xf0e8d8, cols: 3 },
      { axis: 'z', coord: 10, min: 2.8, max: 8.2, sillY: 0.55, topY: 3.5, frameColor: 0xf0e8d8, cols: 3 },
      { axis: 'x', coord: 20, min: -8.5, max: 0.5, sillY: 0.65, topY: 3.5, frameColor: 0xf0e8d8, cols: 4 },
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
      { kind: 'cocktail_bar', x: 15.2, z: -9.8, rotY: 0, scale: 0.95 },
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
        wallColor: 0x7a5a44,
        ceilingColor: 0x2a2522,
        lightColor: 0xffdcb4,
        lightIntensity: 1.45,
        ambientIntensity: 0.8,
        floorRoughness: 0.32,
        floorPbr: 'marble',
        floorTint: 0x8a7f76,
        wallPbr: 'slat',
        wallTint: 0x7a5a44,
        crownColor: 0x8a7250,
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
        wallColor: 0x5c4436,
        ceilingColor: 0x241e1b,
        lightColor: 0xffdcc0,
        lightIntensity: 1.35,
        ambientIntensity: 0.74,
        floorRoughness: 0.4,
        floorPbr: 'parquet',
        floorTint: 0xa2754e,
        wallPbr: 'slat',
        wallTint: 0x5c4436,
        crownColor: 0x3a2c24,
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
        wallColor: 0x7a2f34,
        ceilingColor: 0x1e1715,
        lightColor: 0xffd6a4,
        lightIntensity: 1.15,
        ambientIntensity: 0.58,
        floorRoughness: 0.6,
        floorPbr: 'parquet',
        floorTint: 0x6a4030,
        wallPbr: 'deco',
        wallTint: 0x7a2f34,
        wainscotColor: 0x3f2620,
        crownColor: 0x8a7250,
        ceilingStyle: 'neon-cove',
      },
    ],
    doorways: [
      { axis: 'z', coord: 0, min: -3.0, max: 3.0, height: 3.6, frameColor: 0x4a382c },
      { axis: 'x', coord: -10, min: -7.5, max: -2.5, height: 3.5, frameColor: 0x4a382c },
    ],
    windows: [
      { axis: 'z', coord: 10, min: -8.2, max: -2.8, sillY: 0.65, topY: 3.6, frameColor: 0x4a382c, cols: 3 },
      { axis: 'z', coord: 10, min: 2.8, max: 8.2, sillY: 0.65, topY: 3.6, frameColor: 0x4a382c, cols: 3 },
      { axis: 'x', coord: 10, min: -10.5, max: -3.5, sillY: 0.85, topY: 3.6, frameColor: 0x4a382c, cols: 3 },
    ],
    colliders: [],
    props: [
      { kind: 'sofa_club', x: 5.2, z: -1.6, rotY: Math.PI },
      { kind: 'coffee_table', x: 5.2, z: -3, rotY: Math.PI * 0.5 },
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
        wallColor: 0xe3e4de,
        ceilingColor: 0x3a3e42,
        lightColor: 0xfff2de,
        lightIntensity: 1.5,
        ambientIntensity: 0.88,
        floorRoughness: 0.35,
        floorPbr: 'marble',
        floorTint: 0xa9aaa6,
        wallPbr: 'beadboard',
        wallTint: 0xe3e4de,
        wainscotColor: 0x44566a,
        crownColor: 0xc9ccc8,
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
        wallColor: 0xb4b6b5,
        ceilingColor: 0x33373b,
        lightColor: 0xf0f4f8,
        lightIntensity: 1.45,
        ambientIntensity: 0.78,
        floorRoughness: 0.45,
        floorPbr: 'concrete',
        floorTint: 0x858789,
        wallPbr: 'concrete',
        wallTint: 0xb4b6b5,
        crownColor: 0x4a5056,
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
        wallColor: 0xbdb6ac,
        ceilingColor: 0x2d3033,
        lightColor: 0xfff2de,
        lightIntensity: 1.55,
        ambientIntensity: 0.84,
        floorRoughness: 0.55,
        floorPbr: 'concrete',
        floorTint: 0x8b8a86,
        wallPbr: 'brick',
        wallTint: 0xbdb6ac,
        crownColor: 0x45484b,
        ceilingStyle: 'trusses',
      },
    ],
    doorways: [
      { axis: 'z', coord: 0, min: -3.2, max: 3.2, height: 3.8, frameColor: 0x4a525a },
      { axis: 'x', coord: 10, min: -7.5, max: -2.5, height: 3.8, frameColor: 0x4a525a },
    ],
    windows: [
      { axis: 'z', coord: 10, min: -8.2, max: -2.8, sillY: 0.55, topY: 3.8, frameColor: 0x4a525a, cols: 3 },
      { axis: 'z', coord: 10, min: 2.8, max: 8.2, sillY: 0.55, topY: 3.8, frameColor: 0x4a525a, cols: 3 },
      { axis: 'x', coord: -10, min: -10.5, max: -3.5, sillY: 0.85, topY: 3.8, frameColor: 0x4a525a, cols: 3 },
    ],
    colliders: [],
    props: [
      { kind: 'dining_table', x: -5.2, z: -10.4, rotY: Math.PI * 0.5 },
      { kind: 'dining_chair', x: -6.4, z: -10.4, rotY: Math.PI * 0.5 },
      { kind: 'dining_chair', x: -4, z: -10.4, rotY: -Math.PI * 0.5 },
      { kind: 'nautical_radar_station', x: 4.6, z: -13, rotY: 0 },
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
        wallColor: 0xd6d2c8,
        ceilingColor: 0x33383a,
        lightColor: 0xfff0dc,
        lightIntensity: 1.5,
        ambientIntensity: 0.85,
        floorRoughness: 0.48,
        floorPbr: 'concrete',
        floorTint: 0x96938d,
        wallPbr: 'brick',
        wallTint: 0xd6d2c8,
        wainscotColor: 0x3f5a5a,
        crownColor: 0x4a5252,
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
        wallColor: 0xa5a6a3,
        ceilingColor: 0x2a2d2f,
        lightColor: 0xf0f4f6,
        lightIntensity: 1.55,
        ambientIntensity: 0.8,
        floorRoughness: 0.55,
        floorPbr: 'concrete',
        floorTint: 0x7e7e7b,
        wallPbr: 'concrete',
        wallTint: 0xa5a6a3,
        crownColor: 0x4a4e50,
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
        wallColor: 0x75543c,
        ceilingColor: 0x2e241c,
        lightColor: 0xffd29a,
        lightIntensity: 1.45,
        ambientIntensity: 0.78,
        floorRoughness: 0.5,
        floorPbr: 'parquet',
        floorTint: 0x8f6844,
        wallPbr: 'wood_panel',
        wallTint: 0x75543c,
        crownColor: 0x3e2c20,
        ceilingStyle: 'rafters',
      },
    ],
    doorways: [
      { axis: 'z', coord: 0, min: -3.2, max: 3.2, height: 3.8, frameColor: 0x45504f },
      { axis: 'x', coord: 10, min: -7.5, max: -2.5, height: 3.6, frameColor: 0x45504f },
    ],
    windows: [
      { axis: 'z', coord: 10, min: -8.2, max: -2.8, sillY: 0.6, topY: 3.8, frameColor: 0x45504f, cols: 3 },
      { axis: 'z', coord: 10, min: 2.8, max: 8.2, sillY: 0.6, topY: 3.8, frameColor: 0x45504f, cols: 3 },
    ],
    colliders: [],
    props: [
      { kind: 'cargo_container_stack', x: -2.4, z: -5.2, rotY: 0 },
      { kind: 'metal_shelves', x: -9.3, z: -7.6, rotY: Math.PI * 0.5 },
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
      { kind: 'cocktail_bar', x: 17.8, z: -2.2, rotY: -Math.PI * 0.5, scale: 1.0 },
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
        x: 18.95,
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
        wallColor: 0xd9cdb8,
        ceilingColor: 0x2a3550,
        lightColor: 0xffeed0,
        lightIntensity: 1.55,
        ambientIntensity: 0.88,
        floorRoughness: 0.28,
        floorPbr: 'marble',
        floorTint: 0xb8b0a2,
        wallPbr: 'deco',
        wallTint: 0xd9cdb8,
        wainscotColor: 0x33405a,
        crownColor: 0x8a7250,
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
        wallColor: 0x6a4630,
        ceilingColor: 0xe0d6c4,
        lightColor: 0xffe2b8,
        lightIntensity: 1.5,
        ambientIntensity: 0.8,
        floorRoughness: 0.35,
        floorPbr: 'parquet',
        floorTint: 0x8a6242,
        wallPbr: 'wood_panel',
        wallTint: 0x6a4630,
        wainscotColor: 0x3a281d,
        crownColor: 0x9a7d4c,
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
        wallColor: 0xece0cc,
        ceilingColor: 0xece3d2,
        lightColor: 0xffecd0,
        lightIntensity: 1.48,
        ambientIntensity: 0.86,
        floorRoughness: 0.3,
        floorPbr: 'marble',
        floorTint: 0xd8cdba,
        wallPbr: 'plaster',
        wallTint: 0xece0cc,
        crownColor: 0xefe6d4,
        ceilingStyle: 'coffered',
      },
    ],
    doorways: [
      { axis: 'z', coord: 0, min: -3.2, max: 3.2, height: 3.8, frameColor: 0x6b5436 },
      { axis: 'x', coord: 10, min: -7.5, max: -2.5, height: 3.6, frameColor: 0x6b5436 },
    ],
    windows: [
      { axis: 'z', coord: 10, min: -8.2, max: -2.8, sillY: 0.55, topY: 4.0, frameColor: 0x6b5436, cols: 3 },
      { axis: 'z', coord: 10, min: 2.8, max: 8.2, sillY: 0.55, topY: 4.0, frameColor: 0x6b5436, cols: 3 },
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
        wallColor: 0x5f7a58,
        ceilingColor: 0xdfe8de,
        lightColor: 0xfbfbe8,
        lightIntensity: 1.58,
        ambientIntensity: 0.92,
        floorRoughness: 0.4,
        floorPbr: 'terracotta',
        floorTint: 0xd8c6b2,
        wallPbr: 'palm',
        wallTint: 0xffffff,
        wainscotColor: 0x3c5f4c,
        crownColor: 0xe9e6d6,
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
        wallColor: 0x6f8f78,
        ceilingColor: 0xe6e0d0,
        lightColor: 0xffeccd,
        lightIntensity: 1.48,
        ambientIntensity: 0.84,
        floorRoughness: 0.42,
        floorPbr: 'parquet',
        floorTint: 0x9c7650,
        wallPbr: 'beadboard',
        wallTint: 0x6f8f78,
        crownColor: 0xe3dcc8,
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
        wallColor: 0x94694a,
        ceilingColor: 0xe2d8c4,
        lightColor: 0xffe0b4,
        lightIntensity: 1.45,
        ambientIntensity: 0.85,
        floorRoughness: 0.42,
        floorPbr: 'parquet',
        floorTint: 0x9e7754,
        wallPbr: 'wood_panel',
        wallTint: 0x94694a,
        crownColor: 0x5a3f2c,
        ceilingStyle: 'rafters',
      },
    ],
    doorways: [
      { axis: 'z', coord: 0, min: -3.2, max: 3.2, height: 3.8, frameColor: 0x4c6f5c },
      { axis: 'x', coord: 10, min: -7.5, max: -2.5, height: 3.6, frameColor: 0x4c6f5c },
    ],
    windows: [
      { axis: 'z', coord: 10, min: -8.2, max: -2.8, sillY: 0.55, topY: 4.0, frameColor: 0x4c6f5c, cols: 3 },
      { axis: 'z', coord: 10, min: 2.8, max: 8.2, sillY: 0.55, topY: 4.0, frameColor: 0x4c6f5c, cols: 3 },
    ],
    colliders: [],
    props: [
      { kind: 'tea_ceremony_table', x: -3.6, z: -8.4, rotY: 0 },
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
        wallColor: 0xc4c2bc,
        ceilingColor: 0x2a2b2d,
        lightColor: 0xfdf6ea,
        lightIntensity: 1.62,
        ambientIntensity: 0.88,
        floorRoughness: 0.2,
        floorPbr: 'marble',
        floorTint: 0x8e8d8b,
        wallPbr: 'concrete',
        wallTint: 0xc4c2bc,
        crownColor: 0x3a3b3d,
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
        wallColor: 0x8a7a78,
        ceilingColor: 0x1c1a1c,
        lightColor: 0xffd0c0,
        lightIntensity: 1.55,
        ambientIntensity: 0.78,
        floorRoughness: 0.5,
        floorPbr: 'concrete',
        floorTint: 0x6a6768,
        wallPbr: 'brick',
        wallTint: 0x8a7a78,
        crownColor: 0x3a3436,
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
        wallColor: 0x5e4638,
        ceilingColor: 0x241f1c,
        lightColor: 0xffd6a0,
        lightIntensity: 1.45,
        ambientIntensity: 0.76,
        floorRoughness: 0.4,
        floorPbr: 'parquet',
        floorTint: 0x84583c,
        wallPbr: 'slat',
        wallTint: 0x5e4638,
        crownColor: 0x8a7250,
        ceilingStyle: 'neon-cove',
      },
    ],
    doorways: [
      { axis: 'z', coord: 0, min: -3.2, max: 3.2, height: 3.8, frameColor: 0x35373a },
      { axis: 'x', coord: 10, min: -7.5, max: -2.5, height: 3.6, frameColor: 0x35373a },
    ],
    windows: [
      { axis: 'z', coord: 10, min: -8.2, max: -2.8, sillY: 0.5, topY: 4.0, frameColor: 0x35373a, cols: 3 },
      { axis: 'z', coord: 10, min: 2.8, max: 8.2, sillY: 0.5, topY: 4.0, frameColor: 0x35373a, cols: 3 },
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
      { kind: 'cocktail_bar', x: 17.8, z: -5.4, rotY: -Math.PI * 0.5, scale: 1.05 },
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
        x: 18.95,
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
        wallColor: 0xf0ece0,
        ceilingColor: 0xe4e6de,
        lightColor: 0xfff0d4,
        lightIntensity: 1.6,
        ambientIntensity: 0.9,
        floorRoughness: 0.3,
        floorPbr: 'marble',
        floorTint: 0xcfc8ba,
        wallPbr: 'beadboard',
        wallTint: 0xf0ece0,
        wainscotColor: 0x3a5f7a,
        crownColor: 0xeeeadd,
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
        wallColor: 0x8fa9b4,
        ceilingColor: 0xdfe2da,
        lightColor: 0xf4f6f4,
        lightIntensity: 1.48,
        ambientIntensity: 0.8,
        floorRoughness: 0.42,
        floorPbr: 'concrete',
        floorTint: 0x8b8d8c,
        wallPbr: 'beadboard',
        wallTint: 0x8fa9b4,
        crownColor: 0xe6e6dc,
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
        wallColor: 0x7a5840,
        ceilingColor: 0x3a2a1e,
        lightColor: 0xffd29a,
        lightIntensity: 1.5,
        ambientIntensity: 0.82,
        floorRoughness: 0.5,
        floorPbr: 'parquet',
        floorTint: 0x8f6644,
        wallPbr: 'wood_panel',
        wallTint: 0x7a5840,
        crownColor: 0x45311f,
        ceilingStyle: 'rafters',
      },
    ],
    doorways: [
      { axis: 'z', coord: 0, min: -3.5, max: 3.5, height: 3.8, frameColor: 0x3a5f7a },
      { axis: 'x', coord: 12, min: -8.5, max: -3.5, height: 3.6, frameColor: 0x3a5f7a },
    ],
    windows: [
      { axis: 'z', coord: 12, min: -9.5, max: -3.2, sillY: 0.55, topY: 4.0, frameColor: 0xf0ece0, cols: 3 },
      { axis: 'z', coord: 12, min: 3.2, max: 9.5, sillY: 0.55, topY: 4.0, frameColor: 0xf0ece0, cols: 3 },
    ],
    colliders: [],
    props: [
      { kind: 'dining_table', x: -1.4, z: -5.6, rotY: 0 },
      { kind: 'dining_chair', x: -2, z: -4.4, rotY: Math.PI },
      { kind: 'dining_chair', x: -0.8, z: -4.4, rotY: Math.PI },
      { kind: 'nautical_radar_station', x: -3.4, z: -14.6, rotY: 0 },
      { kind: 'observatory_telescope', x: -9, z: -3.6, rotY: 0.6 },
      { kind: 'display_shelves', x: -11.5, z: -6.4, rotY: Math.PI * 0.5 },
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
      { kind: 'cocktail_bar', x: 19.6, z: -6.0, rotY: -Math.PI * 0.5, scale: 1.05 },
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
        x: 20.75,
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

  // ─── 23. SOL COAST ARENA (see arenaInside.ts) ──
  makeVenue(ARENA_CONFIG),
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
    if (npc.knockedOut || npc.hostile || npc.away) continue;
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
    if ((npc.floor ?? 0) !== floor || npc.knockedOut || npc.away) continue;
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

  // Seats, rails and platforms: slide along them.
  if (def.solidAt?.(floor, nextX, nextZ)) {
    if (!def.solidAt(floor, nextX, prevZ)) nextZ = prevZ;
    else if (!def.solidAt(floor, prevX, nextZ)) nextX = prevX;
    else if (!def.solidAt(floor, prevX, prevZ)) { nextX = prevX; nextZ = prevZ; }
  }

  p.x = nextX;
  p.z = nextZ;
  p.vx = (nextX - prevX) / safeDt;
  p.vz = (nextZ - prevZ) / safeDt;

  // Stairs lead to the next storey. Its floor is drawn 4.8 m up but lies 12 m up in the player's numbers.
  const landed = def.floorAfter?.(floor, nextX, nextZ) ?? floor;
  if (landed !== floor) p.y += (landed - floor) * (FLOOR_STRIDE_Y - REAL_STORY_HEIGHT);
  const floorY = INTERIOR_ORIGIN_Y + landed * FLOOR_STRIDE_Y + (def.rise?.(landed, nextX, nextZ) ?? 0);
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
