import { clamp, createRng, type AABB, type OBB2D } from '../core/math';
import { ARENA_CENTRE, ARENA_COLLIDERS, ARENA_FRONT_DOOR, ARENA_GROUND, ARENA_HALL, ARENA_ROADS, ARENA_SITE, FLOOD_MASTS, LAWN_TREES, LOT_ISLANDS, NORTH_DRIVE, PLAZA_LAMPS, PLAZA_PALMS, STAGE_DOOR, garageFloor } from './arenaSite';
import { planLandscape, type GroveSpec, type LawnRect } from './landscaping';
import type {
  BeachPropSpec,
  BikeLaneSegmentSpec,
  BuildingSpec,
  BuildingStyle,
  CityBlueprint,
  DistrictId,
  DistrictInfo,
  OutdoorBenchSpec,
  OutdoorBikeRackSpec,
  OutdoorBillboardSpec,
  OutdoorBollardSpec,
  OutdoorBusShelterSpec,
  OutdoorCafeSetSpec,
  OutdoorHydrantSpec,
  OutdoorLoungerSpec,
  OutdoorMarqueeSpec,
  OutdoorParkingMeterSpec,
  OutdoorPlanterSpec,
  OutdoorStreetSignSpec,
  OutdoorTerracePatioSpec,
  OutdoorTrafficSignalSpec,
  OutdoorTrashBinSpec,
  PalmSpec,
  ParkedLotCarSpec,
  RoadSegment,
  StreetLightSpec,
  StreetParkingBaySpec,
  TrafficNode,
  YachtSpec,
} from './types';

export const AVENUE_XS = [-740, -650, -560, -470, -380, -290, -200, -110, -20, 70, 140];
export const STREET_ZS = [-740, -650, -560, -470, -380, -290, -200, -110, -20, 70, 160];

export const AVENUE_NAMES: Record<number, string> = {
  [-740]: 'PALMETTO EXPWY',
  [-650]: 'EVERGLADE WAY',
  [-560]: 'SUNSET RIDGE DR',
  [-470]: 'GROVE TERRACE',
  [-380]: 'CORAL WAY',
  [-290]: 'PALM GROVE AVE',
  [-200]: 'WYNWOOD BLVD',
  [-110]: 'BISCAYNE AVE',
  [-20]: 'NEON BLVD',
  70: 'COLLINS AVE',
  140: 'OCEAN DR',
};

export const STREET_NAMES: Record<number, string> = {
  [-740]: 'NORTHLINE PKWY',
  [-650]: 'BAYVIEW BLVD',
  [-560]: 'HIGHLAND PKWY',
  [-470]: 'VISTA CREST RD',
  [-380]: 'NORTH BAY RD',
  [-290]: '24TH ST · WYNWOOD',
  [-200]: 'CAUSEWAY BLVD',
  [-110]: '12TH ST',
  [-20]: '5TH ST',
  70: '1ST ST',
  160: 'MARINA BLVD',
};

export const MAINLAND_BOUNDS = {
  minX: -788,
  maxX: 156,
  // Northward extension: flat inland plains (terrain is 0 beyond z=-755)
  // holding the Palmetto Estates / Sunset Village suburban town.
  minZ: -1420,
  maxZ: 192.8,
};

export const PORT_SOL_BOUNDS = {
  minX: -620,
  maxX: -340,
  minZ: 192,
  maxZ: 288,
  baseY: 0.35,
};

/**
 * Port Sol yard layout shared by cityBuilder visuals (section 5c) and the
 * collision AABBs below. RTG container blocks sit BETWEEN the central gate
 * road (x=-470) and the terminal edges — never on a road.
 */
export const PORT_YARD_BLOCK_RECTS = [
  // West block is carved around the Maritime Exchange plaza and the three
  // port warehouse buildings (B1 x-507..-477, B2 x-442..-408, B3 x-601..-583):
  // stacks only stand on the rects below (south rows beside B1/B2 included).
  { minX: -571, maxX: -558.2, minZ: 220.9, maxZ: 248.4 }, // west bay -564.6
  { minX: -596.5, maxX: -570.8, minZ: 245.4, maxZ: 248.4 }, // west end south-row stacks (-590/-577.3, row 246.9) past the B3 skip edge
  { minX: -459.4, maxX: -446.6, minZ: 220.9, maxZ: 248.4 }, // east bay -453
  { minX: -446.7, maxX: -395.8, minZ: 236.5, maxZ: 248.4 }, // east south rows beside B2
  { minX: -395.8, maxX: -370.4, minZ: 220.9, maxZ: 248.4 }, // east bays -389.5/-376.8
];

/** Parked container chassis pool along the east fence (static visuals + colliders). */
export const PORT_CHASSIS_POOL = [
  { x: -362, z: 228 },
  { x: -362, z: 240 },
  { x: -362, z: 252 },
  { x: -362, z: 264 },
];

/**
 * Biscayne Expressway: 8-lane divided highway on Avenue -200 from the
 * downtown north edge (z=-290) through the north rim and across the plains
 * to the Palmetto Estates / Sunset Village suburban town. Flanking blocks
 * along the widened stretch carry sound walls + landscaped lots instead of
 * buildings.
 */
export const EXPRESSWAY = {
  centerX: -200,
  halfWidth: 17,
  width: 34,
  startZ: -290,
};

/** Median barrier runs along the expressway, open at every cross street. The sound walls follow the ones inside the city. */
export const EXPRESSWAY_MEDIANS: ReadonlyArray<readonly [number, number]> = [
  [-369, -301], [-459, -391], [-549, -481], [-639, -571], [-729, -661], // between the city streets
  [-904, -751], [-978, -926], [-1023, -992], [-1069, -1037], // the plains, open where the arena drive joins and the trailer-park lanes cross
];

/** Half the carriageway of an avenue at a given Z: the expressway is wider than the rest. */
export function avenueHalfWidth(ax: number, z: number): number {
  return ax === EXPRESSWAY.centerX && z < EXPRESSWAY.startZ - ROAD_WIDTH * 0.5 ? EXPRESSWAY.halfWidth : ROAD_WIDTH * 0.5;
}

/** Suburban town layout on the north plains (single source for colliders + visuals). */
export const TOWN = {
  boulevardZ: -1080,
  highwayX: -200,
  boulevardMinX: -540,
  boulevardMaxX: 120,
  estatesRect: { minX: -522, maxX: 122, minZ: -1312, maxZ: -1096 },
  trailerRect: { minX: -522, maxX: 122, minZ: -1065, maxZ: -928 },
  estatesGateX: -200,
  trailerGateX: -260,
  estateStreetsZ: [-1165, -1245],
  estateStreetsX: [-420, -20],
  trailerStreetsZ: [-985, -1030],
  /** Rear-lane cul-de-sac off the -1245 street into the north green belt. */
  culDeSac: { x: -320, streetZ: -1245, bulbZ: -1298, bulbR: 9 },
  /** Retention pond in the north green belt behind the rear estate row. */
  pond: { x: -160, z: -1301, hw: 18, hd: 6.5 },
};

/**
 * Every street of the suburban town. The estates have one gate, so no other street may reach the
 * perimeter wall; park lanes stay inside their fence apart from the entrance drive.
 */
export const TOWN_ROADS: readonly RoadSegment[] = [
  { x1: TOWN.boulevardMinX, z1: TOWN.boulevardZ, x2: TOWN.boulevardMaxX, z2: TOWN.boulevardZ, width: 18 },
  { x1: TOWN.estatesGateX, z1: TOWN.boulevardZ, x2: TOWN.estatesGateX, z2: -1165, width: 13 }, // estates gate drive
  { x1: -500, z1: -1165, x2: 100, z2: -1165, width: 12 },
  { x1: -500, z1: -1245, x2: 100, z2: -1245, width: 12 },
  { x1: -420, z1: -1165, x2: -420, z2: -1298, width: 12 },
  { x1: -20, z1: -1165, x2: -20, z2: -1298, width: 12 },
  { x1: TOWN.culDeSac.x, z1: TOWN.culDeSac.streetZ, x2: TOWN.culDeSac.x, z2: TOWN.culDeSac.bulbZ, width: 9 },
  { x1: -500, z1: -985, x2: 100, z2: -985, width: 9 },
  { x1: -500, z1: -1030, x2: 100, z2: -1030, width: 9 },
  { x1: -450, z1: -985, x2: -450, z2: -1030, width: 9 },
  { x1: -310, z1: -985, x2: -310, z2: -1030, width: 9 },
  { x1: 10, z1: -985, x2: 10, z2: -1030, width: 9 },
  { x1: 70, z1: -985, x2: 70, z2: -1030, width: 9 },
  { x1: TOWN.trailerGateX, z1: TOWN.boulevardZ, x2: TOWN.trailerGateX, z2: -1030, width: 9 }, // trailer-park entrance drive
];

/** Round turning circles where a town street ends. */
export const TOWN_TURNAROUNDS: ReadonlyArray<{ x: number; z: number; r: number }> = [
  { x: TOWN.culDeSac.x, z: TOWN.culDeSac.bulbZ, r: TOWN.culDeSac.bulbR },
  { x: -420, z: -1298, r: 9 },
  { x: -20, z: -1298, r: 9 },
  { x: -500, z: -1165, r: 9 },
  { x: -500, z: -1245, r: 9 },
  { x: 100, z: -1165, r: 9 },
  { x: 100, z: -1245, r: 9 },
  { x: TOWN.boulevardMinX, z: TOWN.boulevardZ, r: 13.5 },
  { x: TOWN.boulevardMaxX, z: TOWN.boulevardZ, r: 13.5 },
];

/** True on the tarmac or gravel of the suburban town, the expressway included. */
export function isOnTownRoad(x: number, z: number, margin = 0): boolean {
  if (Math.abs(x - EXPRESSWAY.centerX) <= EXPRESSWAY.halfWidth + margin && z <= -740 && z >= TOWN.boulevardZ) return true;
  if (TOWN_TURNAROUNDS.some((t) => Math.hypot(x - t.x, z - t.z) <= t.r + margin)) return true;
  return isPointOnRoad(x, z, TOWN_ROADS, margin) || isPointOnRoad(x, z, ARENA_ROADS, margin);
}

export interface EstateLot {
  x: number;
  z: number;
  /** Front faces +Z (1, toward the boulevard side street) or -Z (-1). */
  facing: 1 | -1;
  variant: number;
  wallColor: number;
  roofColor: number;
  hasPool: boolean;
  /** Centreline Z of the street the lot fronts (driveway + mailbox run to it). */
  streetZ: number;
}

/** One mansion massing block in lot-local coords (front = +Z local). Shared by colliders + visuals. */
export interface EstateBlock {
  w: number;
  h: number;
  d: number;
  x: number;
  z: number;
}

/** Mansion massing per variant: [main, side wing, garage]. Single source for visuals + colliders. */
export const ESTATE_VARIANT_BLOCKS: EstateBlock[][] = [
  [
    { w: 18, h: 7, d: 12, x: 0, z: 0 },
    { w: 9.5, h: 4.5, d: 9.5, x: -13.5, z: 0.5 },
    { w: 11, h: 3.6, d: 8, x: 14, z: 0.5 },
  ],
  [
    { w: 16, h: 8, d: 13, x: 0, z: 0 },
    { w: 9, h: 5.5, d: 15, x: -12, z: 1 },
    { w: 11, h: 3.6, d: 8, x: 13, z: 1 },
  ],
  [
    { w: 22, h: 5.5, d: 13, x: 0, z: 0 },
    { w: 6.5, h: 10, d: 6.5, x: 0, z: 4.5 },
    { w: 13, h: 3.8, d: 8, x: 16, z: 0 },
  ],
];

const ESTATE_WALLS = [0xf0e4cb, 0xe2c79c, 0xf3ede0, 0xd9b48a, 0xcfa77c, 0xe8d6b6];
const ESTATE_ROOFS = [0x8a4b38, 0x6e5a50, 0x9c5a44, 0x7a6a5c, 0xa35f45];

export const ESTATE_LOTS: EstateLot[] = (() => {
  const lots: EstateLot[] = [];
  const rows: Array<{ z: number; facing: 1 | -1; streetZ: number }> = [
    { z: -1132, facing: -1, streetZ: -1165 }, // south of -1165, fronts north to it
    { z: -1198, facing: -1, streetZ: -1245 }, // south of -1245, fronts north to it (backs face -1165)
    { z: -1274, facing: 1, streetZ: -1245 }, // north of -1245, fronts south to it
  ];
  const cols = [-488, -358, -268, -148, 18, 84];
  let n = 0;
  rows.forEach((row, ri) => {
    for (const x of cols) {
      if (Math.abs(x + 420) < 26 || Math.abs(x + 20) < 26) continue; // N-S streets
      if (ri === 0 && Math.abs(x + 200) < 26) continue; // gate drive corridor
      lots.push({
        x,
        z: row.z,
        facing: row.facing,
        variant: n % 3,
        wallColor: ESTATE_WALLS[n % ESTATE_WALLS.length],
        roofColor: ESTATE_ROOFS[(n * 2 + 1) % ESTATE_ROOFS.length],
        hasPool: n % 2 === 0,
        streetZ: row.streetZ,
      });
      n++;
    }
  });
  return lots;
})();

export interface TrailerLot {
  x: number;
  z: number;
  facing: 1 | -1;
  doubleWide: boolean;
  color: number;
  seed: number;
}

const TRAILER_COLORS = [0xe9e1cc, 0x9fc3b2, 0xe0b878, 0x8fb5c9, 0xd99a80, 0xb7c79a];

export const TRAILER_LOTS: TrailerLot[] = (() => {
  const lots: TrailerLot[] = [];
  const rows: Array<{ z: number; facing: 1 | -1 }> = [
    { z: -971, facing: -1 }, // front north to the -985 street
    { z: -999, facing: 1 }, // front south to the -985 street
    { z: -1018, facing: -1 }, // front north to the -1030 street
    { z: -1042, facing: 1 }, // front south to the -1030 street
  ];
  const streetXs = [-450, -310, 10, 70];
  // Tight cursor pitch (single 13m / double-wide 17m) so rows read dense
  // like a real park; ~82% occupied with occasional vacant pads + sheds.
  const sections: Array<[number, number]> = [
    [-503, -240], // west section (highway corridor starts at -226)
    [-160, 104], // east section
  ];
  let s = 0;
  rows.forEach((row, ri) => {
    for (const [sx0, sx1] of sections) {
      let x = sx0;
      let slot = 0;
      while (x <= sx1) {
        const doubleWide = (slot * 3 + ri) % 4 === 0;
        const pitch = doubleWide ? 17 : 13;
        let cx = x + pitch / 2;
        // Homes between the two lanes stand clear of the side lanes joining them, tow hitch and all.
        const halfHome = (doubleWide ? 7.5 : 5.5) + 2.2;
        const lane = ri === 1 || ri === 2 ? streetXs.find((sx) => Math.abs(cx - sx) < halfHome + 4.5) : undefined;
        if (lane !== undefined) {
          x = lane + 4.5 + halfHome - pitch / 2;
          cx = lane + 4.5 + halfHome;
        }
        const nearStreet = lane === undefined && streetXs.some((sx) => Math.abs(cx - sx) < 8);
        const vacant = ((slot * 7 + ri * 3 + s) % 10) >= 8; // ~20% vacant pads
        if (!nearStreet && !vacant && cx <= sx1) {
          lots.push({
            x: cx,
            z: row.z,
            facing: row.facing,
            doubleWide,
            color: TRAILER_COLORS[s % TRAILER_COLORS.length],
            seed: s++,
          });
        }
        x += pitch;
        slot++;
      }
    }
  });
  return lots;
})();

/** Mailbox spot for an estate lot: yard side of the sidewalk, beside the driveway apron. */
export function estateMailboxPos(lot: EstateLot): { x: number; z: number } {
  const gar = ESTATE_VARIANT_BLOCKS[lot.variant][2];
  const edgeZ = lot.streetZ - lot.facing * 6; // street edge (12m wide streets)
  return { x: lot.x + lot.facing * (gar.x + 4.6), z: edgeZ - lot.facing * 2.4 };
}

// ─── Enterable Palmetto Estates mansions (in-place hollow houses) ─────────────
// Every mansion block is a real walkable house: segmented exterior walls with
// window/door openings, interior partitions, furnished rooms and a garage with
// a working sectional door. Layouts are lot-local (front = +Z local, floor top
// at ESTATE_FLOOR_Y) and shared by colliders (createCityBlueprint) and visuals
// (cityBuilder) so the two never drift. Wealth tiers dress the richest houses
// (tier 2) with pianos, safes, wine racks and the most valuable loot.

export const ESTATE_FLOOR_Y = 0.18;
export const ESTATE_STEP_Y = 0.09;
/** Raised height of the estate sidewalk strips above the town plateau. */
export const ESTATE_SIDEWALK_Y = 0.12;

export interface EstateLocalBox {
  x: number;
  z: number;
  w: number;
  d: number;
  y0: number;
  y1: number;
}

export interface EstateGlassPane {
  x: number;
  z: number;
  /** 'x' = pane runs along X (front/back walls); 'z' = runs along Z (side walls). */
  axis: 'x' | 'z';
  w: number;
  y0: number;
  y1: number;
}

export type EstateFurnitureKind =
  | 'sofa' | 'armchair' | 'coffeeTable' | 'sideTable' | 'tvConsole' | 'tv'
  | 'floorLamp' | 'bookshelf' | 'piano' | 'kitchenCounter' | 'kitchenIsland'
  | 'stool' | 'fridge' | 'diningTable' | 'diningChair' | 'sideboard'
  | 'consoleTable' | 'bed' | 'nightstand' | 'wardrobe' | 'dresser'
  | 'desk' | 'deskChair' | 'workbench' | 'toolCabinet' | 'tireStack'
  | 'shelfUnit' | 'plantPot' | 'bench' | 'pedestal' | 'rug' | 'chandelier'
  | 'wineRack' | 'safe' | 'surfboard';

export interface EstateFurniture {
  kind: EstateFurnitureKind;
  x: number;
  z: number;
  /** Footprint along local X / Z (already axis-resolved). */
  w: number;
  d: number;
  /** Long axis of the piece: 'x' or 'z'. */
  axis: 'x' | 'z';
  /** Direction a seated/standing user faces: +1 = +axis-cross direction, -1 = opposite. */
  face: 1 | -1;
  color: number;
  y0: number;
}

export type EstateLootKind =
  | 'cash' | 'gold' | 'jewelry' | 'watch' | 'laptop' | 'wine'
  | 'painting' | 'tools' | 'books' | 'diamond' | 'handbag' | 'sculpture' | 'silver';

export interface EstateLootItem {
  id: string;
  lotIndex: number;
  kind: EstateLootKind;
  label: string;
  /** Face value; the fence pays FENCE_PAYOUT_RATE of this. */
  value: number;
  /** World-space position (for interaction prompts). */
  x: number;
  z: number;
  /** Lot-local Y of the surface the item rests on (visuals only). */
  y: number;
  axis: 'x' | 'z';
}

export interface EstateDoorLocal {
  id: string;
  kind: 'front' | 'garage' | 'back';
  label: string;
  /** Lot-local centre of the doorway. */
  cx: number;
  cz: number;
  w: number;
}

export interface EstateHouseLayout {
  lotIndex: number;
  tier: 0 | 1 | 2;
  address: string;
  shellBoxes: EstateLocalBox[];
  partitionBoxes: EstateLocalBox[];
  floors: Array<{ x: number; z: number; w: number; d: number }>;
  ceilings: Array<{ x: number; z: number; w: number; d: number; y: number }>;
  glassPanes: EstateGlassPane[];
  furniture: EstateFurniture[];
  wallDecor: Array<{ kind: 'mirror'; x: number; z: number; axis: 'x' | 'z'; y: number; w: number; h: number }>;
  doors: EstateDoorLocal[];
  /** Alarm keypad spot inside the foyer beside the front door (local). */
  alarmPanel: { x: number; z: number };
  /** Where the owners scribbled the (silly) alarm code down (local).
   * Every house hides it somewhere different — see buildEstateHouseLayout. */
  alarmNote: { x: number; z: number; y: number; kind: AlarmNoteKind };
}

export type AlarmNoteKind =
  | 'foyerConsole' | 'sofaCushion' | 'pianoBench' | 'bookshelfTop' | 'behindTv'
  | 'coffeeTableUnder' | 'diningSideboard' | 'diningTable' | 'kitchenCounter'
  | 'fridgeDoor' | 'kitchenIsland' | 'garageWorkbench' | 'garageToolCabinet'
  | 'foyerBench' | 'denDesk' | 'safeTop' | 'denSideTable' | 'wingNightstand'
  | 'wingDresser' | 'vestibuleBench' | 'livingSideTable';

/** The ridiculous-but-real alarm PIN for each lot, in ESTATE_LOTS order.
 * Owners keep writing them down instead of memorizing them. */
export const ESTATE_ALARM_CODES: string[] = [
  '1234', '0420', '6969', '8008', '1111', '3141', '7777', '0000', '4321',
  '2468', '1357', '9999', '4242', '2718', '1007', '2026', '5555', '1337',
];

interface WallOpening {
  c: number;
  w: number;
  y0: number;
  y1: number;
  glass?: boolean;
}

const ESTATE_WALL_T = 0.3;

function estateWallRunX(
  out: EstateLocalBox[], panes: EstateGlassPane[],
  coordZ: number, fromX: number, toX: number, height: number, openings: WallOpening[],
): void {
  const ops = [...openings].sort((a, b) => a.c - b.c);
  let cursor = fromX;
  const seg = (a: number, b: number, y0: number, y1: number) => {
    if (b - a < 0.06 || y1 - y0 < 0.04) return;
    out.push({ x: (a + b) / 2, z: coordZ, w: b - a, d: ESTATE_WALL_T, y0, y1 });
  };
  for (const op of ops) {
    const a = op.c - op.w / 2;
    const b = op.c + op.w / 2;
    seg(cursor, a, 0, height);
    seg(a, b, 0, op.y0);
    seg(a, b, op.y1, height);
    if (op.glass) panes.push({ x: op.c, z: coordZ, axis: 'x', w: op.w, y0: op.y0, y1: op.y1 });
    cursor = b;
  }
  seg(cursor, toX, 0, height);
}

function estateWallRunZ(
  out: EstateLocalBox[], panes: EstateGlassPane[],
  coordX: number, fromZ: number, toZ: number, height: number, openings: WallOpening[],
): void {
  const ops = [...openings].sort((a, b) => a.c - b.c);
  let cursor = fromZ;
  const seg = (a: number, b: number, y0: number, y1: number) => {
    if (b - a < 0.06 || y1 - y0 < 0.04) return;
    out.push({ x: coordX, z: (a + b) / 2, w: ESTATE_WALL_T, d: b - a, y0, y1 });
  };
  for (const op of ops) {
    const a = op.c - op.w / 2;
    const b = op.c + op.w / 2;
    seg(cursor, a, 0, height);
    seg(a, b, 0, op.y0);
    seg(a, b, op.y1, height);
    if (op.glass) panes.push({ x: coordX, z: op.c, axis: 'z', w: op.w, y0: op.y0, y1: op.y1 });
    cursor = b;
  }
  seg(cursor, toZ, 0, height);
}

const winOp = (c: number, w = 1.8): WallOpening => ({ c, w, y0: 0.95, y1: 2.45, glass: true });
const doorOp = (c: number, w = 1.9): WallOpening => ({ c, w, y0: 0, y1: 2.7 });

function buildEstateHouseLayout(lot: EstateLot, lotIndex: number): EstateHouseLayout {
  const tier = ((lotIndex * 7 + 2) % 3) as 0 | 1 | 2;
  const [M, W, G] = ESTATE_VARIANT_BLOCKS[lot.variant];
  const F = ESTATE_FLOOR_Y;
  const shell: EstateLocalBox[] = [];
  const parts: EstateLocalBox[] = [];
  const panes: EstateGlassPane[] = [];
  const mx0 = M.x - M.w / 2;
  const mx1 = M.x + M.w / 2;
  const mz0 = M.z - M.d / 2;
  const mz1 = M.z + M.d / 2;
  const splitZ = M.z + 0.8;
  const winOffs = (w: number): number[] =>
    [-0.38 * w, -0.2 * w, 0.2 * w, 0.38 * w].filter((o) => Math.abs(o) > 2.3);

  // ── Main block shell ──
  if (lot.variant === 2) {
    // Wing tower protrudes through the centre of the front wall: the wing's
    // front wall carries the door; main front wall runs either side of it.
    const wx0 = W.x - W.w / 2;
    const wx1 = W.x + W.w / 2;
    estateWallRunX(shell, panes, mz1, mx0, wx0, M.h, winOffs(M.w).filter((o) => M.x + o < wx0 - 1.2).map((o) => winOp(M.x + o)));
    estateWallRunX(shell, panes, mz1, wx1, mx1, M.h, winOffs(M.w).filter((o) => M.x + o > wx1 + 1.2).map((o) => winOp(M.x + o)));
    estateWallRunX(shell, panes, W.z + W.d / 2, wx0, wx1, W.h, [doorOp(W.x), winOp(W.x - 2.3, 1.4), winOp(W.x + 2.3, 1.4)]);
    estateWallRunZ(shell, panes, W.x - W.w / 2, W.z - W.d / 2, W.z + W.d / 2, W.h, [winOp(W.z, 1.5)]);
    estateWallRunZ(shell, panes, W.x + W.w / 2, W.z - W.d / 2, W.z + W.d / 2, W.h, [winOp(W.z, 1.5)]);
  } else {
    estateWallRunX(shell, panes, mz1, mx0, mx1, M.h, [doorOp(M.x), ...winOffs(M.w).map((o) => winOp(M.x + o))]);
  }
  estateWallRunX(shell, panes, mz0, mx0, mx1, M.h, [
    doorOp(M.x - 0.27 * M.w, 1.6),
    ...[-0.08 * M.w, 0.12 * M.w, 0.32 * M.w].map((o) => winOp(M.x + o, 1.9)),
  ]);
  const wingDoorZ = W.z;
  const inWingSpan = (z: number) => z > W.z - W.d / 2 - 0.6 && z < W.z + W.d / 2 + 0.6;
  const inGarSpan = (z: number) => z > G.z - G.d / 2 - 0.4 && z < G.z + G.d / 2 + 0.4;
  const sideWinZ = [M.z - 0.32 * M.d, M.z, M.z + 0.32 * M.d];
  if (lot.variant === 2) {
    estateWallRunZ(shell, panes, mx0, mz0, mz1, M.h, sideWinZ.map((z) => winOp(z)));
  } else {
    estateWallRunZ(shell, panes, mx0, mz0, mz1, M.h, [
      doorOp(wingDoorZ, 1.7),
      ...sideWinZ.filter((z) => !inWingSpan(z)).map((z) => winOp(z)),
    ]);
  }
  estateWallRunZ(shell, panes, mx1, mz0, mz1, M.h, [
    doorOp(G.z, 1.7),
    ...sideWinZ.filter((z) => !inGarSpan(z)).map((z) => winOp(z)),
  ]);

  // ── Wing shell (V0/V1: primary suite; V2: entry tower handled above) ──
  if (lot.variant !== 2) {
    const wx0 = W.x - W.w / 2;
    const wx1 = W.x + W.w / 2;
    const wz0 = W.z - W.d / 2;
    const wz1 = W.z + W.d / 2;
    estateWallRunX(shell, panes, wz1, wx0, wx1, W.h, [winOp(W.x - 0.26 * W.w), winOp(W.x + 0.26 * W.w)]);
    estateWallRunX(shell, panes, wz0, wx0, wx1, W.h, [winOp(W.x - 0.25 * W.w), winOp(W.x + 0.25 * W.w), winOp(W.x, 1.6)]);
    estateWallRunZ(shell, panes, wx0, wz0, wz1, W.h, [winOp(W.z - 0.28 * W.d), winOp(W.z + 0.28 * W.d)]);
    estateWallRunZ(shell, panes, wx1, wz0, wz1, W.h, [doorOp(wingDoorZ, 1.7)]);
  }

  // ── Garage shell ──
  const gx0 = G.x - G.w / 2;
  const gx1 = G.x + G.w / 2;
  const gz0 = G.z - G.d / 2;
  const gz1 = G.z + G.d / 2;
  estateWallRunX(shell, panes, gz1, gx0, gx1, G.h, [{ c: G.x, w: 9.4, y0: 0, y1: 2.75 }]);
  estateWallRunX(shell, panes, gz0, gx0, gx1, G.h, [
    { c: G.x - 3.2, w: 1.1, y0: 0, y1: 2.2 },
    { c: G.x + 2.4, w: 1.6, y0: 1.5, y1: 2.4, glass: true },
  ]);
  estateWallRunZ(shell, panes, gx0, gz0, gz1, G.h, [doorOp(G.z, 1.7)]);
  estateWallRunZ(shell, panes, gx1, gz0, gz1, G.h, [{ c: G.z, w: 2.2, y0: 1.5, y1: 2.4, glass: true }]);

  // ── Interior partitions (main block) ──
  const pWallX = (out: EstateLocalBox[], coordX: number, fromZ: number, toZ: number, gaps: Array<[number, number]>) => {
    let cur = fromZ;
    for (const [gc, gw] of [...gaps].sort((a, b) => a[0] - b[0])) {
      if (gc - gw / 2 > cur + 0.05) out.push({ x: coordX, z: (cur + gc - gw / 2) / 2, w: 0.18, d: gc - gw / 2 - cur, y0: F, y1: F + 3.3 });
      cur = gc + gw / 2;
    }
    if (toZ > cur + 0.05) out.push({ x: coordX, z: (cur + toZ) / 2, w: 0.18, d: toZ - cur, y0: F, y1: F + 3.3 });
  };
  const pWallZ = (out: EstateLocalBox[], coordZ: number, fromX: number, toX: number, gaps: Array<[number, number]>) => {
    let cur = fromX;
    for (const [gc, gw] of [...gaps].sort((a, b) => a[0] - b[0])) {
      if (gc - gw / 2 > cur + 0.05) out.push({ x: (cur + gc - gw / 2) / 2, z: coordZ, w: gc - gw / 2 - cur, d: 0.18, y0: F, y1: F + 3.3 });
      cur = gc + gw / 2;
    }
    if (toX > cur + 0.05) out.push({ x: (cur + toX) / 2, z: coordZ, w: toX - cur, d: 0.18, y0: F, y1: F + 3.3 });
  };
  // P1 stops 1.4m short of both side walls: the wing/garage doorways in those
  // walls sit near splitZ, and a full-length partition would seal their corners.
  pWallZ(parts, splitZ, mx0 + 1.4, mx1 - 1.4, [[M.x - 3.4, 1.6], [M.x + 3.6, 1.6]]);
  // Foyer side gaps sit near the front wall, clear of the TV console (west)
  // and the foyer console table + den bookshelf (east).
  pWallX(parts, M.x - 2.6, splitZ, mz1, [[splitZ + 4.3, 1.5]]);
  pWallX(parts, M.x + 2.6, splitZ, mz1, [[splitZ + 4.3, 1.5]]);
  pWallX(parts, M.x + 1.2, mz0, splitZ, [[mz0 + 2.4, 1.5]]);

  // ── Floors & ceilings ──
  const floors = [M, W, G].map((b) => ({ x: b.x, z: b.z, w: b.w + 0.34, d: b.d + 0.34 }));
  const ceilings = [
    { x: M.x, z: M.z, w: M.w, d: M.d, y: Math.min(M.h - 0.4, 3.55) },
    ...(lot.variant === 2 ? [] : [{ x: W.x, z: W.z, w: W.w, d: W.d, y: Math.min(W.h - 0.4, 3.35) }]),
    { x: G.x, z: G.z, w: G.w, d: G.d, y: G.h - 0.35 },
  ];

  // ── Furniture ──
  const furn: EstateFurniture[] = [];
  const add = (kind: EstateFurnitureKind, x: number, z: number, w: number, d: number, axis: 'x' | 'z', face: 1 | -1, color: number, y0 = F) => {
    furn.push({ kind, x, z, w, d, axis, face, color, y0 });
  };
  const sofaColor = tier === 2 ? 0x7a2e3a : tier === 1 ? 0x3f5a6b : 0x77805e;
  const woodColor = tier === 2 ? 0x4a2e1c : 0x6e4a2f;
  const rugColor = tier === 2 ? 0x7a2432 : tier === 1 ? 0x2e4a66 : 0x5d6b48;
  // Living (west front): sofa faces east toward TV on the P2 partition face
  add('rug', M.x - 4.6, mz1 - 2.9, 4.8, 3.8, 'x', 1, rugColor);
  add('sofa', M.x - 5.7, mz1 - 2.9, 1.05, 2.6, 'z', 1, sofaColor);
  add('coffeeTable', M.x - 4.35, mz1 - 2.9, 0.65, 1.25, 'z', 1, woodColor);
  add('tvConsole', M.x - 3.1, mz1 - 2.9, 0.5, 2.4, 'z', -1, woodColor);
  add('tv', M.x - 3.1, mz1 - 2.9, 0.14, 1.6, 'z', -1, 0x14181e, F + 0.55);
  add('sideTable', M.x - 5.7, mz1 - 1.15, 0.55, 0.55, 'x', 1, woodColor);
  add('armchair', mx0 + 1.35, mz1 - 0.95, 1.0, 0.95, 'x', 1, sofaColor);
  add('floorLamp', mx0 + 0.65, mz1 - 1.7, 0.36, 0.36, 'x', 1, 0x2c2c30);
  add('bookshelf', mx0 + 0.45, mz1 - 3.4, 0.42, 2.0, 'z', 1, woodColor);
  add('piano', M.x - 5.9, splitZ + 1.15, 1.5, 1.35, 'x', 1, 0x17181c);
  if (tier === 2) add('pedestal', mx0 + 0.85, splitZ + 0.8, 0.5, 0.5, 'x', 1, 0xd8d2c2);
  // Foyer (centre front)
  add('rug', M.x, mz1 - 2.3, 1.9, 3.6, 'x', 1, rugColor);
  add('consoleTable', M.x + 2.32, mz1 - 3.1, 0.38, 1.7, 'z', -1, woodColor);
  add('bench', M.x + 1.35, mz1 - 1.15, 1.5, 0.45, 'x', 1, woodColor);
  add('plantPot', M.x - 2.05, mz1 - 2.9, 0.42, 0.42, 'x', 1, 0x9c5a44);
  if (lot.variant === 2) {
    add('bench', W.x - 1.9, W.z + W.d / 2 - 0.85, 1.3, 0.42, 'x', -1, woodColor);
    add('plantPot', W.x + 2.55, W.z + W.d / 2 - 0.8, 0.42, 0.42, 'x', 1, 0x9c5a44);
  }
  // Den / study (east front)
  if (tier >= 1) {
    add('desk', M.x + 4.7, mz1 - 0.95, 2.0, 0.85, 'x', -1, woodColor);
    // Chair sits beside the desk (not behind it) so the desk front stays reachable
    add('deskChair', M.x + 6.05, mz1 - 0.95, 0.55, 0.55, 'x', 1, 0x3a3f46);
    add('safe', mx1 - 1.0, mz1 - 1.0, 0.95, 0.9, 'x', -1, 0x2e3438);
    add('bookshelf', M.x + 3.05, mz1 - 3.3, 0.42, 2.0, 'z', 1, woodColor);
    if (tier === 2) add('bookshelf', mx1 - 0.45, splitZ + 1.7, 0.42, 2.0, 'z', -1, woodColor);
    add('armchair', mx1 - 1.5, splitZ + 1.5, 1.0, 0.95, 'x', -1, sofaColor);
  } else {
    add('armchair', M.x + 4.4, mz1 - 1.6, 1.0, 0.95, 'x', -1, sofaColor);
    add('sideTable', M.x + 4.4, mz1 - 0.65, 0.55, 0.55, 'x', 1, woodColor);
    add('bookshelf', mx1 - 0.45, mz1 - 2.6, 0.42, 1.8, 'z', -1, woodColor);
    add('floorLamp', mx1 - 0.85, mz1 - 0.85, 0.36, 0.36, 'x', 1, 0x2c2c30);
  }
  // Dining (west back)
  const tableX = mx0 + 3.6;
  const tableZ = splitZ - 2.7;
  add('diningTable', tableX, tableZ, 2.6, 1.2, 'x', 1, woodColor);
  for (const cx of [-0.85, 0, 0.85]) {
    add('diningChair', tableX + cx, tableZ + 0.98, 0.46, 0.5, 'x', -1, woodColor);
    add('diningChair', tableX + cx, tableZ - 0.98, 0.46, 0.5, 'x', 1, woodColor);
  }
  add('diningChair', tableX - 1.65, tableZ, 0.5, 0.46, 'z', 1, woodColor);
  add('diningChair', tableX + 1.65, tableZ, 0.5, 0.46, 'z', -1, woodColor);
  add('sideboard', mx0 + 0.42, tableZ, 0.52, 2.2, 'z', 1, woodColor);
  add('chandelier', tableX, tableZ, 0.9, 0.9, 'x', 1, 0xd8a832, F + 2.35);
  add('plantPot', mx0 + 0.85, mz0 + 1.0, 0.42, 0.42, 'x', 1, 0x9c5a44);
  // Kitchen (east back)
  const counterW = mx1 - 0.3 - (M.x + 1.2 + 0.3);
  add('kitchenCounter', (M.x + 1.5 + mx1 - 0.3) / 2, mz0 + 0.55, counterW, 0.7, 'x', 1, tier === 2 ? 0xe6dfd2 : 0xb9c4b2);
  add('kitchenIsland', M.x + 4.6, splitZ - 2.5, 2.4, 1.0, 'x', 1, tier === 2 ? 0xe6dfd2 : 0xb9c4b2);
  add('stool', M.x + 4.0, splitZ - 3.35, 0.42, 0.42, 'x', 1, woodColor);
  add('stool', M.x + 5.2, splitZ - 3.35, 0.42, 0.42, 'x', 1, woodColor);
  add('fridge', mx1 - 0.52, mz0 + 1.75, 0.82, 0.95, 'z', -1, 0xb9c0c6);
  add('shelfUnit', M.x + 1.55, splitZ - 2.3, 0.4, 1.8, 'z', 1, woodColor);
  if (tier === 2) add('wineRack', mx1 - 1.15, mz0 + 0.55, 1.0, 0.55, 'x', 1, woodColor, F + 0.95);
  // Wing suite (V0/V1) / vestibule dressing (V2)
  if (lot.variant !== 2) {
    const bedZ = W.z - W.d / 2 + 1.3;
    add('rug', W.x, bedZ + 1.6, 2.8, 3.6, 'x', 1, rugColor);
    add('bed', W.x, bedZ, 1.95, 2.3, 'z', 1, tier === 2 ? 0x8a3b46 : 0x5d7a8a);
    add('nightstand', W.x - 1.4, bedZ - 0.55, 0.52, 0.46, 'x', 1, woodColor);
    add('nightstand', W.x + 1.4, bedZ - 0.55, 0.52, 0.46, 'x', 1, woodColor);
    add('wardrobe', W.x - W.w / 2 + 1.5, W.z + W.d / 2 - 0.42, 2.2, 0.62, 'x', -1, woodColor);
    add('dresser', W.x + W.w / 2 - 0.48, W.z - 1.6, 0.6, 1.9, 'z', -1, woodColor);
    add('bench', W.x, bedZ + 1.5, 1.5, 0.45, 'x', 1, woodColor);
    add('plantPot', W.x + W.w / 2 - 0.85, W.z + W.d / 2 - 0.85, 0.42, 0.42, 'x', 1, 0x9c5a44);
  }
  // Garage
  add('workbench', gx0 + 1.7, gz0 + 0.55, 2.6, 0.7, 'x', 1, woodColor);
  add('toolCabinet', gx1 - 0.75, gz0 + 0.52, 1.15, 0.62, 'x', 1, 0xa32a22);
  add('shelfUnit', gx1 - 0.48, G.z + 0.7, 0.55, 2.6, 'z', -1, 0x8a8f96);
  add('tireStack', gx0 + 0.68, G.z + 1.3, 0.7, 0.7, 'x', 1, 0x1c1e22);
  add('tireStack', gx0 + 0.68, G.z + 2.25, 0.7, 0.7, 'x', 1, 0x1c1e22);
  add('shelfUnit', gx0 + 0.62, gz0 + 1.9, 0.6, 1.5, 'z', 1, 0x8a8f96);
  add('surfboard', gx0 + 0.48, gz1 - 1.5, 0.4, 0.62, 'z', 1, tier === 2 ? 0xd94f3a : 0x3f7a9c);

  // The alarm-code note: hidden somewhere different in every single house,
  // tucked into furniture the player has to go looking through. The pool is
  // shuffled per lot so neighbouring houses never share a hiding place.
  const alarmNote = ((): { x: number; z: number; y: number; kind: AlarmNoteKind } => {
    const spots: Array<{ x: number; z: number; y: number; kind: AlarmNoteKind }> = [
      { kind: 'foyerConsole', x: M.x + 2.32, z: mz1 - 3.1, y: F + 0.88 },
      { kind: 'sofaCushion', x: M.x - 5.95, z: mz1 - 2.2, y: F + 0.68 },
      { kind: 'pianoBench', x: M.x - 5.9, z: splitZ + 2.24, y: F + 0.54 },
      { kind: 'bookshelfTop', x: mx0 + 0.45, z: mz1 - 3.4, y: F + 1.66 },
      { kind: 'behindTv', x: M.x - 3.1, z: mz1 - 1.95, y: F + 0.58 },
      { kind: 'coffeeTableUnder', x: M.x - 4.5, z: mz1 - 2.55, y: F + 0.17 },
      { kind: 'diningSideboard', x: mx0 + 0.42, z: tableZ - 0.7, y: F + 0.94 },
      { kind: 'diningTable', x: tableX + 0.85, z: tableZ + 0.2, y: F + 0.8 },
      { kind: 'kitchenCounter', x: M.x + 2.1, z: mz0 + 0.55, y: F + 0.98 },
      { kind: 'fridgeDoor', x: mx1 - 0.96, z: mz0 + 1.75, y: F + 1.3 },
      { kind: 'kitchenIsland', x: M.x + 3.7, z: splitZ - 2.5, y: F + 0.98 },
      { kind: 'garageWorkbench', x: gx0 + 2.7, z: gz0 + 0.55, y: F + 0.99 },
      { kind: 'garageToolCabinet', x: gx1 - 0.75, z: gz0 + 0.52, y: F + 1.16 },
      { kind: 'foyerBench', x: M.x + 1.0, z: mz1 - 1.15, y: F + 0.54 },
      { kind: 'livingSideTable', x: M.x - 5.7, z: mz1 - 1.32, y: F + 0.66 },
    ];
    if (tier >= 1) {
      spots.push({ kind: 'denDesk', x: M.x + 4.1, z: mz1 - 0.95, y: F + 0.82 });
      spots.push({ kind: 'safeTop', x: mx1 - 1.0, z: mz1 - 1.15, y: F + 1.03 });
    } else {
      spots.push({ kind: 'denSideTable', x: M.x + 4.4, z: mz1 - 0.8, y: F + 0.66 });
    }
    if (lot.variant !== 2) {
      const bedZ = W.z - W.d / 2 + 1.3;
      spots.push({ kind: 'wingNightstand', x: W.x - 1.4, z: bedZ - 0.55, y: F + 0.58 });
      spots.push({ kind: 'wingDresser', x: W.x + W.w / 2 - 0.48, z: W.z - 1.6, y: F + 0.93 });
    } else {
      spots.push({ kind: 'vestibuleBench', x: W.x - 1.9, z: W.z + W.d / 2 - 0.85, y: F + 0.54 });
    }
    return spots[lotIndex % spots.length];
  })();

  const streetName = lot.streetZ === -1165 ? 'Palmetto Ln' : 'Sunset Ridge Dr';
  const frontDoorCx = lot.variant === 2 ? W.x : M.x;
  const frontZ = lot.variant === 2 ? W.z + W.d / 2 : mz1;
  const alarmPanel = { x: frontDoorCx + 1.55, z: frontZ - 0.2 };
  const backDoorCx = M.x - 0.27 * M.w;
  const doors: EstateDoorLocal[] = [
    { id: `estate-${lotIndex}-front`, kind: 'front', label: 'Front Door', cx: lot.variant === 2 ? W.x : M.x, cz: frontZ, w: 1.9 },
    { id: `estate-${lotIndex}-garage`, kind: 'garage', label: 'Garage Door', cx: G.x, cz: gz1, w: 9.4 },
    { id: `estate-${lotIndex}-back`, kind: 'back', label: 'Back Door', cx: backDoorCx, cz: mz0, w: 1.6 },
  ];

  return {
    lotIndex,
    tier,
    address: `${100 + lotIndex * 7} ${streetName}`,
    shellBoxes: shell,
    partitionBoxes: parts,
    floors,
    ceilings,
    glassPanes: panes,
    furniture: furn,
    wallDecor: [
      { kind: 'mirror', x: M.x + 2.48, z: mz1 - 3.1, axis: 'z', y: F + 1.45, w: 1.3, h: 1.1 },
    ],
    doors,
    alarmPanel,
    alarmNote,
  };
}

/** One enterable-house layout per estate lot (same order as ESTATE_LOTS). */
export const ESTATE_HOUSES: EstateHouseLayout[] = ESTATE_LOTS.map((lot, i) => buildEstateHouseLayout(lot, i));

/** Lot-local → world transform shared by colliders, doors and loot. */
export function estateLocalToWorld(lot: EstateLot, lx: number, lz: number): { x: number; z: number } {
  return { x: lot.x + lot.facing * lx, z: lot.z + lot.facing * lz };
}

function buildEstateLoot(): EstateLootItem[] {
  const items: EstateLootItem[] = [];
  const push = (
    lot: EstateLot, lotIndex: number, kind: EstateLootKind, label: string, value: number,
    lx: number, lz: number, y: number, axis: 'x' | 'z' = 'x',
  ) => {
    const w = estateLocalToWorld(lot, lx, lz);
    items.push({ id: `loot-${lotIndex}-${items.filter((i) => i.lotIndex === lotIndex).length}`, lotIndex, kind, label, value, x: w.x, z: w.z, y, axis });
  };
  ESTATE_LOTS.forEach((lot, i) => {
    const h = ESTATE_HOUSES[i];
    const [M, W, G] = ESTATE_VARIANT_BLOCKS[lot.variant];
    const F = ESTATE_FLOOR_Y;
    const mx0 = M.x - M.w / 2;
    const mx1 = M.x + M.w / 2;
    const mz0 = M.z - M.d / 2;
    const mz1 = M.z + M.d / 2;
    const splitZ = M.z + 0.8;
    const t = h.tier;
    // Living room
    if (t === 0) push(lot, i, 'watch', 'Brass Watch', 140, M.x - 5.7, mz1 - 1.15, F + 0.62);
    if (t === 1) push(lot, i, 'jewelry', 'Jewelry Box', 260, M.x - 5.7, mz1 - 1.15, F + 0.62);
    if (t === 2) push(lot, i, 'diamond', 'Diamond Necklace', 850, M.x - 5.7, mz1 - 1.15, F + 0.62);
    if (t === 2) push(lot, i, 'watch', 'Gold Watch', 720, M.x - 3.1, mz1 - 2.9 - 0.85, F + 0.55, 'z');
    else push(lot, i, 'laptop', 'Laptop', t === 1 ? 380 : 240, M.x - 3.1, mz1 - 2.9 + 0.85, F + 0.55, 'z');
    if (t >= 1) push(lot, i, 'wine', 'Wine Gift Set', 180, M.x - 4.35, mz1 - 2.9, F + 0.42, 'z');
    if (t === 2) {
      push(lot, i, 'books', 'Rare Book Set', 420, mx0 + 0.45, mz1 - 3.4, F + 1.62, 'z');
      push(lot, i, 'sculpture', 'Bronze Sculpture', 1050, mx0 + 0.85, splitZ + 0.8, F + 1.15);
      push(lot, i, 'painting', 'Oil Painting', 1200, mx0 + 3.4, splitZ + 0.14, F + 1.75, 'x');
    }
    if (t === 1) push(lot, i, 'painting', 'Landscape Painting', 380, mx0 + 3.4, splitZ + 0.14, F + 1.75, 'x');
    // Foyer
    if (t === 1) push(lot, i, 'gold', 'Gold Candlesticks', 230, M.x + 2.32, mz1 - 3.1, F + 0.85, 'z');
    if (t === 2) {
      push(lot, i, 'handbag', 'Designer Handbag', 560, M.x + 2.32, mz1 - 3.1, F + 0.85, 'z');
      push(lot, i, 'painting', 'Foyer Oil Painting', 760, M.x - 2.42, mz1 - 3.6, F + 1.75, 'z');
    }
    // Den / study
    if (t === 0) push(lot, i, 'wine', 'Bottle of Wine', 95, M.x + 4.4, mz1 - 0.65, F + 0.62);
    if (t >= 1) {
      push(lot, i, 'cash', t === 2 ? 'Stacked Cash Briefcase' : 'Cash Briefcase', t === 2 ? 700 : 450, M.x + 4.7, mz1 - 0.95, F + 0.78);
      push(lot, i, 'gold', 'Gold Bars', t === 2 ? 1400 : 950, mx1 - 1.0, mz1 - 1.0, F + 1.02);
    }
    // Kitchen & dining
    if (t === 2) {
      push(lot, i, 'laptop', 'Gaming Laptop', 520, M.x + 4.6, splitZ - 2.5, F + 0.95);
      push(lot, i, 'wine', 'Vintage Wine Case', 690, mx1 - 1.15, mz0 + 0.55, F + 0.95);
      push(lot, i, 'gold', 'Gold Tableware Set', 480, mx0 + 0.42, splitZ - 2.7, F + 0.92, 'z');
    } else {
      push(lot, i, 'wine', 'Wine Bottles', t === 1 ? 130 : 70, M.x + 2.1, mz0 + 0.55, F + 0.95);
      if (t === 1) push(lot, i, 'silver', 'Silverware Set', 210, mx0 + 0.42, splitZ - 2.7, F + 0.92, 'z');
    }
    // Wing suite
    if (lot.variant !== 2) {
      const bedZ = W.z - W.d / 2 + 1.3;
      if (t === 0) push(lot, i, 'cash', 'Cash Stash', 180, W.x - 1.4, bedZ - 0.55, F + 0.6);
      else push(lot, i, 'jewelry', 'Jewelry Box', t === 2 ? 380 : 300, W.x - 1.4, bedZ - 0.55, F + 0.6);
      if (t === 1) push(lot, i, 'watch', 'Gold Bracelet', 310, W.x + W.w / 2 - 0.48, W.z - 1.6, F + 0.9, 'z');
      if (t === 2) {
        push(lot, i, 'diamond', 'Diamond Earrings', 640, W.x + W.w / 2 - 0.48, W.z - 1.6, F + 0.9, 'z');
        push(lot, i, 'painting', 'Suite Painting', 540, W.x + 1.7, W.z - W.d / 2 + 0.14, F + 1.75, 'x');
      }
    }
    // Garage
    push(lot, i, 'tools', t === 0 ? 'Power Tools' : 'Pro Tool Set', t === 0 ? 130 : 260, G.x + G.w / 2 - 0.75, G.z - G.d / 2 + 0.52, F + 1.15);
    if (t === 2) push(lot, i, 'cash', 'Cash in Toolbox', 340, G.x - G.w / 2 + 1.1, G.z - G.d / 2 + 0.55, F + 0.95);
  });
  return items;
}

/** Every stealable item in every Palmetto Estates mansion (world positions). */
export const ESTATE_LOOT: EstateLootItem[] = buildEstateLoot();
export const ESTATE_LOOT_BY_ID = new Map<string, EstateLootItem>(ESTATE_LOOT.map((i) => [i.id, i]));

/** A working estate door (front leaf or garage sectional). Colliders are live
 * references into the current blueprint; toggled by setEstateDoorColliderOpen. */
export interface EstateDoorSpec {
  id: string;
  lotIndex: number;
  kind: 'front' | 'garage' | 'back';
  label: string;
  triggerX: number;
  triggerZ: number;
  collider: AABB | null;
  closed: { minX: number; maxX: number; minZ: number; maxZ: number; minY: number; maxY: number } | null;
}

/** Filled by createCityBlueprint (reset on every call). */
export const ESTATE_DOORS: EstateDoorSpec[] = [];

export function setEstateDoorColliderOpen(door: EstateDoorSpec, open: boolean): void {
  if (!door.collider || !door.closed) return;
  const c = door.collider;
  if (open) {
    c.minX = 99999;
    c.maxX = 99999;
    c.minZ = 99999;
    c.maxZ = 99999;
  } else {
    c.minX = door.closed.minX;
    c.maxX = door.closed.maxX;
    c.minZ = door.closed.minZ;
    c.maxZ = door.closed.maxZ;
    c.minY = door.closed.minY;
    c.maxY = door.closed.maxY;
  }
}

/** Marlowe, the Sunset Village fence: buys duffle loot at FENCE_PAYOUT_RATE. */
export const FENCE_PAYOUT_RATE = 0.55;
export const FENCE_SPEC = {
  id: 'fence-marlowe',
  name: 'Marlowe',
  role: 'Fence · No Questions Asked',
  x: -278.5,
  z: -1052,
  facingYaw: Math.PI / 2,
  avatarIndex: 14,
} as const;

/** Raised estate sidewalk bands (visual strips sit +ESTATE_SIDEWALK_Y). */
export function isOnEstateSidewalk(x: number, z: number): boolean {
  const band = (v: number, c: number, half: number) => Math.abs(v - c) <= half;
  const alongX =
    (x >= -500 && x <= 100 && TOWN.estateStreetsZ.some((sz) => band(z, sz - 7.2, 1.2) || band(z, sz + 7.2, 1.2))) ||
    (x >= -540 && x <= 120 && (band(z, TOWN.boulevardZ - 10.2, 1.2) || band(z, TOWN.boulevardZ + 10.2, 1.2))) ||
    (x >= -510 && x <= 110 && band(z, -1309, 1.0));
  const alongZ =
    (z >= -1165 && z <= -1080 && (band(x, TOWN.estatesGateX - 7.7, 1.2) || band(x, TOWN.estatesGateX + 7.7, 1.2))) ||
    (z >= -1298 && z <= -1165 && TOWN.estateStreetsX.some((sx) => band(x, sx - 7.2, 1.2) || band(x, sx + 7.2, 1.2)));
  // A pavement stops at the kerb of whatever it meets, rather than running over the road.
  return (alongX || alongZ) && !isOnTownRoad(x, z);
}

/** Interior floor / porch / step lift above the town plateau inside estate lots. */
export function getEstateGroundLift(x: number, z: number): number {
  const ER = TOWN.estatesRect;
  if (x < ER.minX - 32 || x > ER.maxX + 32 || z < ER.minZ - 32 || z > ER.maxZ + 32) return 0;
  let lift = 0;
  for (const lot of ESTATE_LOTS) {
    if (Math.abs(x - lot.x) > 34 || Math.abs(z - lot.z) > 34) continue;
    const f = lot.facing;
    const lx = (x - lot.x) * f;
    const lz = (z - lot.z) * f;
    const [M, W, G] = ESTATE_VARIANT_BLOCKS[lot.variant];
    for (const b of [M, W, G]) {
      if (Math.abs(lx - b.x) <= b.w / 2 && Math.abs(lz - b.z) <= b.d / 2) {
        lift = Math.max(lift, ESTATE_FLOOR_Y);
      }
    }
    const frontZ = lot.variant === 2 ? W.z + W.d / 2 : M.z + M.d / 2;
    const doorCx = lot.variant === 2 ? W.x : M.x;
    if (Math.abs(lx - doorCx) <= 3.4 && lz >= frontZ && lz <= frontZ + 3.0) lift = Math.max(lift, ESTATE_FLOOR_Y);
    if (Math.abs(lx - doorCx) <= 3.0 && lz > frontZ + 3.0 && lz <= frontZ + 4.3) lift = Math.max(lift, ESTATE_STEP_Y);
    const backDoorCx = M.x - 0.27 * M.w;
    const backZ = M.z - M.d / 2;
    if (Math.abs(lx - backDoorCx) <= 1.7 && lz >= backZ - 1.3 && lz < backZ) lift = Math.max(lift, ESTATE_STEP_Y);
  }
  return lift;
}

/** Shade-tree spots for Palmetto Estates streets, green belt and corners (visuals + trunk OBBs). */
export const TOWN_TREES: Array<{ x: number; z: number; scale: number }> = (() => {
  const trees: Array<{ x: number; z: number; scale: number }> = [];
  const nearDriveway = (x: number, z: number): boolean =>
    ESTATE_LOTS.some((lot) => {
      if ((z - lot.z) * lot.facing <= 0) return false; // only on the lot's front side
      const gx = lot.x + lot.facing * ESTATE_VARIANT_BLOCKS[lot.variant][2].x;
      return Math.abs(x - gx) < 6;
    });
  let ti = 0;
  const push = (x: number, z: number): void => {
    const scale = 0.85 + ((ti++ * 37) % 10) * 0.045;
    if (!isOnTownRoad(x, z, 1)) trees.push({ x, z, scale });
  };
  for (const sz of [-1165, -1245]) {
    for (const side of [-1, 1]) {
      const z = sz + side * 8.4;
      for (let x = -492; x <= 96; x += 36) {
        const tx = x + (side > 0 ? 14 : 0);
        if (Math.abs(tx + 420) < 11 || Math.abs(tx + 20) < 11) continue; // N-S streets
        if (Math.abs(tx + 320) < 9 && sz === -1245) continue; // cul-de-sac lane mouth
        if (nearDriveway(tx, z)) continue;
        push(tx, z);
      }
    }
  }
  // North green-belt row (clear of the pond and the cul-de-sac bulb).
  for (let x = -502; x <= 104; x += 42) {
    if (x > TOWN.pond.x - TOWN.pond.hw - 6 && x < TOWN.pond.x + TOWN.pond.hw + 6) continue;
    if (Math.abs(x - TOWN.culDeSac.x) < TOWN.culDeSac.bulbR + 5) continue;
    push(x, -1304.5);
  }
  // Corner pocket-park clusters inside the perimeter wall.
  for (const [x, z] of [
    [-506, -1112],
    [-506, -1296],
    [106, -1112],
    [106, -1296],
  ] as const) {
    push(x, z);
  }
  return trees;
})();

/** Drivable yard-tractor parking spots along the west fence. */
export const PORT_TRACTOR_SPOTS = [
  { x: -608, z: 222, yaw: 0 },
  { x: -608, z: 236, yaw: 0 },
  { x: -608, z: 250, yaw: 0 },
];

export const STARLIGHT_KEY_BOUNDS = {
  minX: 246,
  maxX: 410,
  minZ: -458,
  maxZ: -312,
  baseY: 0.65,
};

export const NORTH_CAUSEWAY = {
  startX: 150,
  endX: 250,
  centerZ: -380,
  halfWidth: 9.5,
  peakY: 4.4,
  /** Arch asymmetry: >1 shifts the crest toward the far end, <1 toward the near end. */
  asym: 0.85,
};

export const ISLAND_LINK_BRIDGE = {
  centerX: 338,
  startZ: -316,
  endZ: -268,
  halfWidth: 8.0,
  peakY: 2.8,
  asym: 1.3,
};

export const EMERALD_CAY_BOUNDS = {
  minX: 455,
  maxX: 615,
  minZ: -272,
  maxZ: -128,
  baseY: 0.7,
};

export const EMERALD_CAUSEWAY = {
  startX: 344,
  endX: 462,
  centerZ: -200,
  halfWidth: 9.0,
  peakY: 4.5,
  asym: 0.9,
};

export const PELICAN_CAY_BOUNDS = {
  minX: 455,
  maxX: 615,
  minZ: -458,
  maxZ: -312,
  baseY: 0.72,
};

export const PELICAN_CAUSEWAY = {
  startX: 404,
  endX: 462,
  centerZ: -380,
  halfWidth: 9.0,
  peakY: 4.4,
  asym: 1.1,
};

export const PELICAN_EMERALD_BRIDGE = {
  centerX: 534,
  startZ: -318,
  endZ: -266,
  halfWidth: 8.5,
  peakY: 3.4,
  asym: 0.8,
};

export const AIRFIELD_BOUNDS = {
  minX: -1100,
  maxX: -784,
  minZ: -640,
  maxZ: -140,
  baseY: 0.25,
};

/** Single source of truth for Sol Coast International Airport (KSLC) major commercial & executive aviation geometry. */
export const AIRFIELD_LAYOUT = {
  runway: {
    centerX: -1022,
    width: 36,
    startZ: -610, // North threshold (Runway 18R)
    endZ: -170, // South threshold (Runway 36L)
    blastPadLen: 16, // Yellow overrun chevron blast pads on both ends (-626..-610 and -170..-154)
  },
  taxiwayAlpha: {
    centerX: -971,
    width: 18,
    startZ: -604,
    endZ: -176,
  },
  connectorZs: [-598, -500, -400, -300, -182] as readonly number[],
  apron: {
    minX: -962,
    maxX: -814,
    minZ: -608,
    maxZ: -165,
  },
  terminal: {
    wallX: -786.0,
    centerZ: -480.0,
    minX: -846.0,
    maxX: -786.0,
    minZ: -532.0,
    maxZ: -428.0,
  },
  terminalRoadX: -772,
  terminalRoadMinZ: -560,
  terminalRoadMaxZ: -290,
  gateZs: [-560, -408, -290] as readonly number[],
  fenceX: -784,
  atcTower: { x: -804, z: -588, w: 18.0, d: 18.0, h: 37.5, scale: 1.25 },
  fuelFarm: { x: -838, z: -614, w: 16, d: 18, h: 5.5 },
  hangars: [
    { id: 'airfield-hangar-1', label: 'HANGAR 01 · SOL JET', x: -799, z: -326, w: 24, d: 34, h: 12.2 },
    { id: 'airfield-hangar-2', label: 'HANGAR 02 · COASTAL AIR', x: -799, z: -182, w: 24, d: 34, h: 12.2 },
  ] as readonly { id: string; label: string; x: number; z: number; w: number; d: number; h: number }[],
  helipad: { x: -799, z: -226, radius: 10.5 },
  windsock: { x: -1070, z: -390 },
  /** Commercial passenger airliners docked nose-east at Level 2 elevated glass jetbridges outside the walkable terminal! */
  commercialGates: [
    {
      gateLabel: 'A1',
      jetbridgeX: -850.0,
      jetbridgeZ: -528.0,
      airlinerX: -887.0,
      airlinerZ: -525.3,
      scale: 1.0,
      halfW: 21.0,
      halfD: 21.5,
      tugX: -859.5,
      tugZ: -525.3,
    },
    {
      gateLabel: 'A2',
      jetbridgeX: -850.0,
      jetbridgeZ: -484.0,
      airlinerX: -883.0,
      airlinerZ: -482.0,
      scale: 0.74,
      halfW: 15.8,
      halfD: 16.0,
      tugX: -861.0,
      tugZ: -482.0,
    },
    {
      gateLabel: 'B1',
      jetbridgeX: -850.0,
      jetbridgeZ: -436.0,
      airlinerX: -887.0,
      airlinerZ: -433.3,
      scale: 1.0,
      halfW: 21.0,
      halfD: 21.5,
      tugX: -859.5,
      tugZ: -433.3,
    },
  ] as readonly {
    gateLabel: string;
    jetbridgeX: number;
    jetbridgeZ: number;
    airlinerX: number;
    airlinerZ: number;
    scale: number;
    halfW: number;
    halfD: number;
    tugX: number;
    tugZ: number;
  }[],
  parkedAircraft: [
    // South Executive Aviation / FBO Ramp (yaw = Math.PI * 0.5 points nose West toward Taxiway A & Runway)
    { kind: 'aviation_bizjet' as const, x: -837, z: -376, yaw: Math.PI * 0.5, halfW: 8.4, halfD: 8.0 },
    { kind: 'aviation_bizjet' as const, x: -837, z: -326, yaw: Math.PI * 0.5, halfW: 8.4, halfD: 8.0 },
    { kind: 'aviation_bizjet' as const, x: -898, z: -352, yaw: Math.PI * 0.5, halfW: 8.4, halfD: 8.0 },
    { kind: 'aviation_turboprop' as const, x: -838, z: -184, yaw: Math.PI * 0.5, halfW: 6.4, halfD: 7.2 },
    { kind: 'aviation_turboprop' as const, x: -898, z: -260, yaw: Math.PI * 0.5, halfW: 6.4, halfD: 7.2 },
  ],
  groundSupport: [
    { kind: 'aviation_fuel_truck' as const, x: -826, z: -308, yaw: 0, halfW: 1.35, halfD: 4.0 },
    { kind: 'aviation_fuel_truck' as const, x: -868, z: -502, yaw: Math.PI * 0.5, halfW: 4.0, halfD: 1.35 },
    // Boarding airstairs docked cleanly to the forward port cabin door (+Z side) of executive jets
    { kind: 'aviation_boarding_stairs' as const, x: -841.2, z: -372.6, yaw: 0, halfW: 1.0, halfD: 2.3 },
    { kind: 'aviation_boarding_stairs' as const, x: -841.2, z: -322.6, yaw: 0, halfW: 1.0, halfD: 2.3 },
  ],
};

export interface StuntRampSpec {
  id: string;
  name: string;
  district: DistrictId;
  x: number;
  z: number;
  /** Direction the ramp launches along (yaw radians: 0 = -Z North, PI/2 = +X East, PI = +Z South, -PI/2 = -X West) */
  yaw: number;
  width: number;
  length: number;
  height: number;
  targetDistM: number;
  rewardCash: number;
}

// Stunt ramps live ONLY in dedicated off-road venues (stunt plaza, pier deck, airfield apron) —
// never on drivable roads, where their lift would bump traffic mid-street.
export const STUNT_RAMPS: StuntRampSpec[] = [
  {
    id: 'ramp-everglade-plaza',
    name: 'Everglade Stunt Yard',
    district: 'everglade-edge',
    x: -695,
    z: -245,
    yaw: 0,
    width: 6.2,
    length: 11.5,
    height: 2.35,
    targetDistM: 32,
    rewardCash: 950,
  },
  {
    id: 'ramp-south-pier',
    name: 'South Pier Jetty Jump',
    district: 'south-pier',
    x: 215,
    z: 160,
    yaw: Math.PI * 0.5,
    width: 5.4,
    length: 10.5,
    height: 2.0,
    targetDistM: 26,
    rewardCash: 900,
  },
  {
    id: 'ramp-airfield-runway',
    name: 'Airfield Apron Lift-Off',
    district: 'sol-airfield',
    x: -842,
    z: -242,
    yaw: 0,
    width: 6.4,
    length: 12.0,
    height: 2.45,
    targetDistM: 38,
    rewardCash: 1250,
  },
];

export const ROAD_WIDTH = 16;
export const SIDEWALK_WIDTH = 4;
export const SIDEWALK_HEIGHT = 0.22;
export const BOARDWALK_HEIGHT = 0.14;
export const SEAWALL_HEIGHT = 0.24;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

// Level architectural pads around all 10 enterable multi-room buildings & landmark flat parks/arena
const TERRAIN_FLAT_PADS = [
  { minX: 88, maxX: 136, minZ: -96, maxZ: -28 }, // Hotel Solaire
  { minX: -16, maxX: 66, minZ: -104, maxZ: -24 }, // Club Neon + Rear VIP Parking Lot
  { minX: -286, maxX: -236, minZ: -14, maxZ: 44 }, // Café Habana
  { minX: -198, maxX: -142, minZ: -266, maxZ: -204 }, // Wynwood Art Gallery
  { minX: -644, maxX: -566, minZ: -194, maxZ: -116 }, // Sol Coast Customs Garage
  { minX: -194, maxX: -116, minZ: -104, maxZ: -26 }, // Biscayne Reserve Bank
  { minX: -104, maxX: -26, minZ: 76, maxZ: 154 }, // Marina Cove Yacht Club
  { minX: -14, maxX: 64, minZ: -284, maxZ: -206 }, // Sunset Arcade & Vinyl Lounge
  { minX: -104, maxX: -26, minZ: -644, maxZ: -566 }, // Bayview Sky Lounge & Boutique
  { minX: -284, maxX: -206, minZ: -194, maxZ: -116 }, // Sol Coast Metro Precinct
  { minX: -284, maxX: -206, minZ: -104, maxZ: -26 }, // Biscayne Coastal Medical Center
  { minX: 76, maxX: 134, minZ: 76, maxZ: 154 }, // Sol Beach Iron & Surf Club
  { minX: -526, maxX: -480, minZ: -366, maxZ: -306 }, // Sunset Ridge Observatory
  { minX: -436, maxX: -390, minZ: -96, maxZ: -44 }, // Grove Botanical Conservatory
  { minX: 14, maxX: 60, minZ: -546, maxZ: -486 }, // Highlands Motorsport & Fight Club
  { minX: -734, maxX: -656, minZ: -284, maxZ: -206 }, // Everglade Stunt Plaza
  { minX: -12, maxX: 62, minZ: -12, maxZ: 62 }, // Palm Plaza Central Park
  { minX: -372, maxX: -298, minZ: -12, maxZ: 62 }, // Coral Park & Basketball Courts
  { minX: -372, maxX: -298, minZ: -282, maxZ: -208 }, // Palm Grove lofts
  { minX: -197, maxX: -153, minZ: -157, maxZ: -113 }, // Biscayne Express Respray garage lot
  { minX: 73, maxX: 117, minZ: -287, maxZ: -243 }, // North Beach Paint & Tune garage lot
  { minX: -67, maxX: -23, minZ: -697, maxZ: -653 }, // Bayview Ridge Service garage lot
  { minX: -732, maxX: -664, minZ: -199, maxZ: -111 }, // Everglade Junkyard salvage lot
  { minX: -788, maxX: -754, minZ: -610, maxZ: -170 }, // Sol Coast International Airport Landside Terminal Drive & Parking
];

/** Drive-in respray garage shell (open front faces `yaw`; pad center is the trigger point). */
export interface ResprayGarageSpec {
  id: string;
  district: DistrictId;
  x: number;
  z: number;
  /** Entry facing: 0 = -Z north, PI/2 = +X east, PI = +Z south, -PI/2 = -X west (same convention as stunt ramps). */
  yaw: number;
}

/** Respray garages sit on sidewalk lots beside their roads — never in the middle of the street. */
export const RESPRAY_GARAGES: ResprayGarageSpec[] = [
  { id: 'bay-sol-customs', district: 'everglade-edge', x: -618, z: -134, yaw: Math.PI },
  { id: 'bay-port-sol', district: 'port-sol', x: -470, z: 275, yaw: 0 },
  { id: 'bay-downtown', district: 'downtown-biscayne', x: -175, z: -135, yaw: Math.PI },
  { id: 'bay-north-beach', district: 'north-beach', x: 95, z: -265, yaw: 0 },
  { id: 'bay-key-sol', district: 'key-sol', x: 292, z: -238, yaw: 0 },
  { id: 'bay-bayview', district: 'bayview-heights', x: -45, z: -675, yaw: Math.PI },
  { id: 'bay-emerald-cay', district: 'emerald-cay', x: 534, z: -235, yaw: 0 },
  { id: 'bay-pelican-reef', district: 'pelican-cay', x: 505, z: -415, yaw: -Math.PI * 0.5 },
  { id: 'bay-airfield-hangar', district: 'sol-airfield', x: -818, z: -268, yaw: 0 },
];

/**
 * Sol Coast Metro Precinct secure rear yard (west of the precinct building on the
 * Biscayne Civic block, avenues -290/-200 × streets -200/-110). Chain-link fenced
 * patrol parking yard with a sliding south gate, sally-port bays along the building's
 * west wall, static parked interceptors, and the Air-1 ground helipad in the NW corner.
 * Shared by visuals (cityBuilder), pursuit dispatch (pursuit.ts), and colliders (below).
 */
export const PRECINCT_YARD = {
  fenceMinX: -275.5,
  fenceMaxX: -244,
  fenceMinZ: -186,
  fenceMaxZ: -120,
  gate: { minX: -270, maxX: -258, z: -186, centerX: -264 },
  booth: { x: -252, z: -182.5 },
  sallyPortZ: -155,
  helipad: { x: -262, z: -129, radius: 8.5 },
  floodPoles: [
    { x: -276, z: -123 },
    { x: -276, z: -183 },
    { x: -246.5, z: -183 },
    { x: -246, z: -171 },
  ],
};

/** Blocks and lots with their own ground (parks, plazas, car parks), left alone by the street planting. */
const UNPLANTED_GROUND: readonly LawnRect[] = [
  { minX: -20, maxX: 70, minZ: -20, maxZ: 70 }, // Palm Plaza
  { minX: -380, maxX: -290, minZ: -20, maxZ: 70 }, // Coral Park
  { minX: -560, maxX: -470, minZ: -110, maxZ: -20 }, // Banyan Grove
  { minX: -200, maxX: -110, minZ: -110, maxZ: -20 }, // Biscayne Reserve Plaza
  { minX: -200, maxX: -110, minZ: -290, maxZ: -200 }, // Wynwood Courtyard
  { minX: -740, maxX: -650, minZ: -290, maxZ: -200 }, // Stunt plaza
  { minX: 1, maxX: 64, minZ: -103, maxZ: -31 }, // Club valet lots
  { minX: -277, maxX: -210, minZ: -197, maxZ: -118 }, // Precinct yard and forecourt
  { minX: -728, maxX: -654, minZ: -189, maxZ: -121 }, // Junkyard and its gate
  { minX: -548, maxX: -542, minZ: -488, maxZ: -482 }, // Sunset Hills hillclimb start
];

/** Island ground enclosed by the ring roads. */
const ISLAND_GARDENS: readonly LawnRect[] = [
  { minX: 269, maxX: 331, minZ: -248, maxZ: -152 }, // Key Sol
  { minX: 269, maxX: 383, minZ: -433, maxZ: -335 }, // Starlight Key
  { minX: 479, maxX: 589, minZ: -249, maxZ: -151 }, // Emerald Cay
  { minX: 479, maxX: 589, minZ: -433, maxZ: -335 }, // Pelican Cay
];

/** Parkland between the estate plots, trees through the trailer park, and the green belt round both. */
const GROVES: readonly GroveSpec[] = (() => {
  const { estatesRect, trailerRect, pond, culDeSac } = TOWN;
  const plots: LawnRect[] = ESTATE_LOTS.map((lot) => ({
    minX: lot.x - 30,
    maxX: lot.x + 30,
    minZ: Math.min(lot.z - 22, lot.streetZ),
    maxZ: Math.max(lot.z + 22, lot.streetZ),
  }));
  plots.push(
    { minX: pond.x - pond.hw - 5, maxX: pond.x + pond.hw + 5, minZ: pond.z - pond.hd - 5, maxZ: pond.z + pond.hd + 5 },
    { minX: culDeSac.x - 18, maxX: culDeSac.x + 18, minZ: culDeSac.bulbZ - 18, maxZ: culDeSac.streetZ },
  );
  return [
    { area: { minX: estatesRect.minX + 6, maxX: estatesRect.maxX - 6, minZ: estatesRect.minZ + 5, maxZ: estatesRect.maxZ - 5 }, spacing: 13, holes: plots },
    { area: { minX: trailerRect.minX + 8, maxX: trailerRect.maxX - 8, minZ: trailerRect.minZ + 6, maxZ: trailerRect.maxZ - 6 }, spacing: 22, holes: [] },
    { area: { minX: -735, maxX: estatesRect.minX - 10, minZ: -1310, maxZ: -765 }, spacing: 24, holes: [ARENA_SITE] },
    { area: { minX: trailerRect.minX, maxX: trailerRect.maxX, minZ: trailerRect.maxZ + 12, maxZ: -765 }, spacing: 24, holes: [ARENA_SITE] },
  ];
})();

/** Dispatch bays along the precinct west wall (cars parked facing west, ready to roll). Bays 0-1 are live pursuit spawns. */
export const PRECINCT_DISPATCH_BAYS = [-162, -154, -146, -138].map((z) => ({
  x: -248.5,
  z,
  yaw: -Math.PI * 0.5,
}));

/** Fixed egress route from a dispatch bay: pull into the yard aisle, south through the gate, onto Wynwood Blvd (street z=-200). */
export function precinctEgressWaypoints(bayZ: number): { x: number; z: number }[] {
  return [
    { x: -260, z: bayZ },
    { x: -260, z: -178 },
    { x: -263, z: -188 },
    { x: -264, z: -196 },
    { x: -264, z: -201 },
  ];
}

/** Static parked SCPD interceptors dressing the secure yard (visual clones + AABB colliders). Bays 2-3 host the last two dispatch-bay cars. */
export const PRECINCT_PARKED_CARS: { x: number; z: number; yaw: number; kind: 'suv' | 'interceptor' }[] = [
  // West row, nose-in facing east into the aisle
  { x: -272.0, z: -172, yaw: Math.PI * 0.5, kind: 'suv' },
  { x: -272.0, z: -165, yaw: Math.PI * 0.5, kind: 'interceptor' },
  { x: -272.0, z: -158, yaw: Math.PI * 0.5, kind: 'suv' },
  { x: -272.0, z: -151, yaw: Math.PI * 0.5, kind: 'interceptor' },
  { x: -272.0, z: -144, yaw: Math.PI * 0.5, kind: 'suv' },
  // Dispatch bays 2-3 (bays 0-1 are left empty for live pursuit spawns)
  { x: -248.5, z: -146, yaw: -Math.PI * 0.5, kind: 'interceptor' },
  { x: -248.5, z: -138, yaw: -Math.PI * 0.5, kind: 'suv' },
  // North row beside the helipad shed, facing south
  { x: -250, z: -124.5, yaw: Math.PI, kind: 'suv' },
];

/** Sectional roll-up door closing each respray garage front (visuals animate it; collider toggles). */
export const RESPRAY_DOOR_WIDTH = 9;
export const RESPRAY_DOOR_HEIGHT = 3.3;

/** Live door colliders by garage id (same object references as in the blueprint colliders array). */
export interface ResprayDoorColliderSpec {
  id: string;
  collider: AABB;
  closed: { minX: number; maxX: number; minZ: number; maxZ: number; minY: number; maxY: number };
}

/** Filled by createCityBlueprint (reset on every call). */
export const RESPRAY_DOOR_COLLIDERS: ResprayDoorColliderSpec[] = [];

export function setResprayDoorColliderOpen(id: string, open: boolean): void {
  const spec = RESPRAY_DOOR_COLLIDERS.find((d) => d.id === id);
  if (!spec) return;
  const c = spec.collider;
  if (open) {
    c.minX = 99999;
    c.maxX = 99999;
    c.minZ = 99999;
    c.maxZ = 99999;
  } else {
    c.minX = spec.closed.minX;
    c.maxX = spec.closed.maxX;
    c.minZ = spec.closed.minZ;
    c.maxZ = spec.closed.maxZ;
    c.minY = spec.closed.minY;
    c.maxY = spec.closed.maxY;
  }
}

/**
 * Everglade Junkyard & Auto Salvage on the west edge of town (Palmetto/Everglade block,
 * streets -200/-110). Chain-link fenced salvage lot where the city tow truck delivers
 * wrecks: stacked junkers, fire-sale repair sheds, garbage piles, and an office trailer.
 * Shared by colliders (below), visuals (worldActivities), and the tow system (towTruck.ts).
 */
export const JUNK_YARD = {
  id: 'everglade-junkyard',
  name: 'Everglade Junkyard & Salvage',
  /** Fence rect inside the block building lines (clear of roads & sidewalk centerlines). */
  fenceMinX: -724,
  fenceMaxX: -668,
  fenceMinZ: -185.5,
  fenceMaxZ: -124,
  /** Open gate gap in the east fence (z range) plus the apron outside it. */
  gate: { minZ: -163, maxZ: -147, centerZ: -155 },
  apronMinX: -668,
  apronMaxX: -656,
  /** Tow-truck depot parking inside the gate (facing east, ready to roll out). */
  depot: { x: -676, z: -155, yaw: Math.PI * 0.5 },
  office: { x: -718.5, z: -182.5 },
  /** Open-front repair shed along the south fence (two lift bays, visuals in worldActivities). */
  shed: { minX: -694, maxX: -670, minZ: -132, maxZ: -123.5 },
} as const;

/** Parking slots where towed wrecks are unloaded (vehicle yaw: 0 = nose north, PI = nose south). */
export const JUNK_SLOTS: { x: number; z: number; yaw: number }[] = [
  { x: -714, z: -174, yaw: Math.PI },
  { x: -700, z: -174, yaw: Math.PI },
  { x: -686, z: -174, yaw: Math.PI },
  { x: -672, z: -174, yaw: Math.PI },
  { x: -714, z: -138, yaw: 0 },
  { x: -700, z: -138, yaw: 0 },
  { x: -686, z: -138, yaw: 0 },
  { x: -720, z: -155, yaw: Math.PI * 0.5 },
];

/** True when (x,z) sits inside the junkyard fence (wrecks delivered here are impounded). */
export function isInJunkYard(x: number, z: number): boolean {
  return (
    x >= JUNK_YARD.fenceMinX - 2 && x <= JUNK_YARD.fenceMaxX + 2 &&
    z >= JUNK_YARD.fenceMinZ - 2 && z <= JUNK_YARD.fenceMaxZ + 2
  );
}

/** Garage shell dimensions shared by collision (here) and visuals (worldActivities). */
export const RESPRAY_GARAGE_WIDTH = 14;
export const RESPRAY_GARAGE_DEPTH = 12;
export const RESPRAY_GARAGE_WALL_HEIGHT = 4.6;
export const RESPRAY_GARAGE_WALL_THICK = 0.5;

/** Outer lot rect (building + driveway apron) used to clear procedural buildings from garage lots. */
function resprayGarageLotRect(g: ResprayGarageSpec): { minX: number; maxX: number; minZ: number; maxZ: number } {
  const facingNS = Math.abs(Math.cos(g.yaw)) > 0.5; // facing north/south → lot runs along Z
  const halfW = facingNS ? RESPRAY_GARAGE_WIDTH * 0.5 + 2 : RESPRAY_GARAGE_DEPTH * 0.5 + 2;
  const halfD = facingNS ? RESPRAY_GARAGE_DEPTH * 0.5 + 12 : RESPRAY_GARAGE_WIDTH * 0.5 + 2;
  // Apron extends toward the street (entry side).
  const fx = Math.sin(g.yaw);
  const fz = -Math.cos(g.yaw);
  const cxA = g.x + fx * 4;
  const czA = g.z + fz * 4;
  return { minX: cxA - halfW, maxX: cxA + halfW, minZ: czA - halfD, maxZ: czA + halfD };
}

/**
 * Raw mainland terrain (hills + flat-pad leveling, WITHOUT road-corridor smoothing).
 * Hill fronts are wide (220-270m) so off-road grades stay under ~4%; flat-pad transitions
 * widen with local height so pad edges never cliff-drop beside streets.
 */
const _rawTerrainOut = { height: 0, padFactor: 1 };

function getRawTerrain(x: number, z: number): { height: number; padFactor: number } {
  if (x >= 104 || z >= 154 || x <= -772 || z <= -755) {
    _rawTerrainOut.height = 0;
    _rawTerrainOut.padFactor = 1;
    return _rawTerrainOut;
  }

  // Smooth coastal & seawall edge falloff so shorelines and waterfront promenades stay cleanly at sea level.
  // West/north rims are wide (215-252m) so the full NW hill height never cliffs at the map edge.
  const eastMask = smoothstep(104, 16, x);
  const southMask = smoothstep(154, 64, z);
  const northRimMask = smoothstep(-755, -540, z);
  const westRimMask = smoothstep(-772, -520, x);
  const mask = eastMask * southMask * northRimMask * westRimMask;
  if (mask <= 0.0005) {
    _rawTerrainOut.height = 0;
    _rawTerrainOut.padFactor = 1;
    return _rawTerrainOut;
  }

  // 1. Subtle rolling urban variance across Downtown, Midtown, Wynwood & Coral Heights (0.4..2.8m)
  const urbanRoll =
    (Math.sin(x * 0.0082 + 0.55) * 0.5 + 0.5) * 1.45 +
    (Math.cos(z * 0.0088 - 0.35) * 0.5 + 0.5) * 1.2 +
    Math.sin(x * 0.0165 - z * 0.0135) * 0.55 +
    Math.cos(x * 0.022 + z * 0.018) * 0.28;

  // 2. Sunset Hills Northwest Ridge — wide 270m front so street grades stay gentle (peak ~3%)
  const sunsetHill =
    smoothstep(-270, -540, x) *
    smoothstep(-130, -390, z) *
    (4.6 + Math.sin(x * 0.018 + z * 0.015) * 1.05);

  // 3. Coconut Grove rolling Southwest terraces (+2.0..4.5m)
  const groveHill =
    smoothstep(-270, -520, x) *
    smoothstep(-260, -40, z) *
    (2.1 + Math.cos(x * 0.02 - z * 0.017) * 0.6);

  // 4. North Bay Highlands coastal bluff (+3.0..6.0m) — wide 240m front
  const northRidge =
    smoothstep(-280, -520, z) *
    (4.8 + Math.sin(x * 0.014 + 0.7) * 1.0);

  const hPre = Math.max(0, (urbanRoll + sunsetHill + groveHill + northRidge) * mask);

  // Level out around enterable venues & flat landmark parks. Transition width grows with
  // local height (26m on flat ground -> ~110m in the hills) so pad edges grade gently
  // instead of cliff-dropping beside streets.
  const padWidth = Math.min(110, 26 + hPre * 10);
  const padWidthSq = padWidth * padWidth;
  let padFactor = 1;
  for (let i = 0; i < TERRAIN_FLAT_PADS.length; i++) {
    const pad = TERRAIN_FLAT_PADS[i];
    const dx = x < pad.minX ? pad.minX - x : x > pad.maxX ? x - pad.maxX : 0;
    if (dx >= padWidth) continue;
    const dz = z < pad.minZ ? pad.minZ - z : z > pad.maxZ ? z - pad.maxZ : 0;
    if (dz >= padWidth) continue;
    const dSq = dx * dx + dz * dz;
    if (dSq < padWidthSq) {
      padFactor *= smoothstep(0, padWidth, Math.sqrt(dSq));
      if (padFactor === 0) break;
    }
  }
  _rawTerrainOut.height = Math.max(0, hPre * padFactor);
  _rawTerrainOut.padFactor = padFactor;
  return _rawTerrainOut;
}

function getRawTerrainHeight(x: number, z: number): number {
  return getRawTerrain(x, z).height;
}

// --- Road-corridor elevation profiles ---------------------------------------------------
// Roads are engineered grades, not raw hillside: each avenue/street centreline elevation is
// the raw terrain heavily smoothed along its length (320m box blur ×2), and terrain blends
// to that profile within the road+sidewalk corridor. This caps drivable grades at a few
// percent everywhere while hills keep their shape between streets.
const ROAD_BLEND_FULL = 10; // fully on-profile at/inside this distance from a centreline
const ROAD_BLEND_EDGE = 28; // raw terrain owns the ground beyond this distance
const ROAD_PROFILE_STEP = 8;
const ROAD_PROFILE_BLUR = 20; // samples each side (~320m window)

interface RoadProfile {
  from: number;
  step: number;
  values: number[];
}

function buildRoadProfile(sample: (along: number) => number, from: number, to: number): RoadProfile {
  const count = Math.round((to - from) / ROAD_PROFILE_STEP) + 1;
  let values = Array.from({ length: count }, (_, i) => sample(from + i * ROAD_PROFILE_STEP));
  // Two box-blur passes: spreads pad-edge steps and urban-roll bumps over ~200m of street.
  for (let pass = 0; pass < 2; pass++) {
    const blurred = new Array<number>(count);
    for (let i = 0; i < count; i++) {
      let sum = 0;
      let n = 0;
      for (let k = -ROAD_PROFILE_BLUR; k <= ROAD_PROFILE_BLUR; k++) {
        const j = Math.min(count - 1, Math.max(0, i + k));
        sum += values[j];
        n++;
      }
      blurred[i] = sum / n;
    }
    values = blurred;
  }
  return { from, step: ROAD_PROFILE_STEP, values };
}

let avenueProfiles: Map<number, RoadProfile> | null = null;
let streetProfiles: Map<number, RoadProfile> | null = null;

function ensureRoadProfiles(): void {
  if (avenueProfiles) return;
  avenueProfiles = new Map();
  for (const ax of AVENUE_XS) {
    // Sample past the road ends so the blur keeps full context at the termini.
    avenueProfiles.set(ax, buildRoadProfile((z) => getRawTerrainHeight(ax, z), -820, 240));
  }
  streetProfiles = new Map();
  for (const sz of STREET_ZS) {
    streetProfiles.set(sz, buildRoadProfile((x) => getRawTerrainHeight(x, sz), -820, 220));
  }
}

function profileAt(profile: RoadProfile, along: number): number {
  const t = (along - profile.from) / profile.step;
  const i = Math.min(profile.values.length - 2, Math.max(0, Math.floor(t)));
  const f = Math.min(1, Math.max(0, t - i));
  return profile.values[i] * (1 - f) + profile.values[i + 1] * f;
}

function nearestGridLine(lines: readonly number[], v: number): number {
  let best = lines[0];
  let bestD = Infinity;
  for (const line of lines) {
    const d = Math.abs(v - line);
    if (d < bestD) {
      bestD = d;
      best = line;
    }
  }
  return best;
}

/**
 * Continuous, deterministic real-world mainland terrain elevation (meters above sea level).
 * Stays level (0.0m) along Ocean Drive, Marina Cove, North Bay seawalls, and all enterable building pads,
 * rises into rolling inland hills (Sunset Hills, North Bay Highlands, Coconut Grove) between streets,
 * and follows smoothed road-corridor profiles on streets so drivable grades stay gentle everywhere.
 */
export function getTerrainHeight(x: number, z: number): number {
  // North plains town plateau: dry flat land above the ocean swell (Port Sol pattern).
  if (z <= -755 && x > -772 && x < 104) return 0.35;
  if (x >= 104 || z >= 154 || x <= -772 || z <= -755) return 0;
  const { height: raw, padFactor } = getRawTerrain(x, z);
  ensureRoadProfiles();

  // Avenue corridor (vertical roads span z -740..160)
  const ax = nearestGridLine(AVENUE_XS, x);
  const clampedZ = Math.min(160, Math.max(-740, z));
  const dA = Math.hypot(x - ax, z - clampedZ);
  // Street corridor (horizontal roads span x -740..140)
  const sz = nearestGridLine(STREET_ZS, z);
  const clampedX = Math.min(140, Math.max(-740, x));
  const dS = Math.hypot(z - sz, x - clampedX);

  const inA = dA < ROAD_BLEND_EDGE;
  const inS = dS < ROAD_BLEND_EDGE;
  if (!inA && !inS) return raw;

  const fA = inA ? 1 - smoothstep(ROAD_BLEND_FULL, ROAD_BLEND_EDGE, dA) : 0;
  const fS = inS ? 1 - smoothstep(ROAD_BLEND_FULL, ROAD_BLEND_EDGE, dS) : 0;
  let target: number;
  if (inA && inS) {
    const yA = profileAt(avenueProfiles!.get(ax)!, clampedZ);
    const yS = profileAt(streetProfiles!.get(sz)!, clampedX);
    const wA = ROAD_BLEND_EDGE - dA;
    const wS = ROAD_BLEND_EDGE - dS;
    target = (yA * wA + yS * wS) / (wA + wS);
  } else if (inA) {
    target = profileAt(avenueProfiles!.get(ax)!, clampedZ);
  } else {
    target = profileAt(streetProfiles!.get(sz)!, clampedX);
  }
  // Fade the corridor blend out at the outer map boundaries so smoothed profiles
  // never cliff against the flat beyond-edge zones (raw already falls to 0 there).
  const edgeF =
    smoothstep(104, 16, x) *
    smoothstep(154, 64, z) *
    smoothstep(-755, -540, z) *
    smoothstep(-772, -520, x);
  const f = Math.max(fA, fS) * edgeF;
  // Re-apply the pads' own wide falloff to the blended height: pad interiors stay at
  // exactly 0 while roads passing pad corners descend on the same gentle grade as raw.
  return Math.max(0, (raw * (1 - f) + target * f) * padFactor);
}

/**
 * Natural scalloped Miami Beach shoreline curve (world X of waterline as a function of Z).
 * Shared identically by beach terrain geometry, deep-water collision, and ocean surf shader.
 */
export function getShorelineX(z: number): number {
  return 203.5 + Math.sin(z * 0.018) * 5.5 + Math.cos(z * 0.041 + 0.7) * 2.5;
}

/**
 * Deterministic sculpted 3D sand dune & foreshore elevation for Sol Beach (x >= 165).
 * Shared identically by the high-resolution beach mesh and player/vehicle ground physics
 * so feet, tires, umbrellas, and lifeguard towers rest flush on the sand curves.
 */
export function getBeachHeight(x: number, z: number): number {
  const shoreX = getShorelineX(z);
  const startX = 165.5;

  // Smooth transition off the boardwalk edge (0.14m) into the coastal dune zone
  const fromBoardwalk = clamp((x - startX) / 5.5, 0, 1);
  const boardBlend = fromBoardwalk * fromBoardwalk * (3 - 2 * fromBoardwalk);

  // Rolling wind-sculpted coastal dunes concentrated behind the foreshore berm (x ~ 170..192)
  const duneBand = Math.exp(-Math.pow((x - 177.5) / 8.8, 2));
  const duneWave =
    Math.sin(z * 0.055 + x * 0.09) * 0.36 +
    Math.cos(z * 0.115 - x * 0.065 + 1.1) * 0.22 +
    Math.sin(z * 0.024 + 0.4) * 0.18;
  // Keep a gentler carved pathway right by the South Pier entrance
  const pierFlatten = 1 - 0.85 * Math.exp(-Math.pow((z - SOUTH_PIER.centerZ) / 14, 2));
  const duneLift = (0.58 + duneWave) * duneBand * pierFlatten;

  // Mid-beach sunbathing berm gently sloping down toward the curving surf line
  const shoreT = (x - startX) / Math.max(12, shoreX - startX);
  let baseSlope: number;
  if (shoreT <= 0.72) {
    // Gentle wide upper/mid beach terrace (+0.14m -> +0.28m -> +0.16m)
    const u = clamp(shoreT / 0.72, 0, 1);
    baseSlope = BOARDWALK_HEIGHT + Math.sin(u * Math.PI) * 0.18;
  } else if (shoreT <= 1.0) {
    // Smooth foreshore wet-sand slope down to waterline (y = -0.08m at shoreX)
    const u = (shoreT - 0.72) / 0.28;
    const smoothU = u * u * (3 - 2 * u);
    baseSlope = BOARDWALK_HEIGHT * (1 - smoothU) - 0.08 * smoothU;
  } else {
    // Natural seabed shelving cleanly under the turquoise Atlantic ocean
    const offshoreDist = x - shoreX;
    baseSlope = -0.08 - Math.min(2.2, offshoreDist * 0.11);
  }

  // Subtle organic micro-undulation across the sand terrace
  const microRipple =
    (Math.sin(x * 0.22 + z * 0.17) * 0.045 + Math.cos(x * 0.13 - z * 0.29) * 0.035) *
    boardBlend *
    clamp(1.15 - shoreT, 0, 1);

  return BOARDWALK_HEIGHT * (1 - boardBlend) + (baseSlope + duneLift + microRipple) * boardBlend;
}

export const KEY_SOL_BOUNDS = {
  minX: 246,
  maxX: 356,
  minZ: -272,
  maxZ: -128,
  baseY: 0.6,
};

export const SOUTH_PIER = {
  startX: 152,
  rampEndX: 168,
  endX: 286,
  centerZ: 160,
  halfWidth: 7,
  deckY: 1.25,
};

export const CAUSEWAY = {
  startX: 150,
  endX: 250,
  centerZ: -200,
  halfWidth: 9.5,
  peakY: 4.0,
  asym: 1.15,
};

/** Arched cedar timber footbridge spanning the Koi & Lotus Pond in Grove Botanical Park. */
export const GROVE_BRIDGE = {
  centerX: -515,
  centerZ: -65,
  halfSpanX: 8.2,
  halfWidthZ: 1.45,
  deckBaseOffset: 0.37,
  archPeak: 1.15,
};

export const DISTRICTS: Record<DistrictId, DistrictInfo> = {
  'ocean-drive': {
    id: 'ocean-drive',
    name: 'Ocean Drive',
    tagline: 'Pastel Art Deco hotels & palm-lined coastal boulevard',
  },
  'sol-beach': {
    id: 'sol-beach',
    name: 'Sol Beach & Boardwalk',
    tagline: 'Golden sand, turquoise surf & sunset boardwalk',
  },
  'south-pier': {
    id: 'south-pier',
    name: 'South Pier',
    tagline: 'Wooden Atlantic pier & beacon pavilion',
  },
  'neon-strip': {
    id: 'neon-strip',
    name: 'Neon Strip',
    tagline: 'Midtown nightlife, clubs & electric marquees',
  },
  'palm-plaza': {
    id: 'palm-plaza',
    name: 'Palm Plaza',
    tagline: 'Central fountain square & tropical courtyard',
  },
  'downtown-biscayne': {
    id: 'downtown-biscayne',
    name: 'Downtown Biscayne',
    tagline: 'Reflective glass towers & coastal skyline',
  },
  'key-sol': {
    id: 'key-sol',
    name: 'Key Sol',
    tagline: 'Causeway bridge & luxury island villas',
  },
  'marina-cove': {
    id: 'marina-cove',
    name: 'Marina Cove',
    tagline: 'Harbor promenade, boat slips & coastal yachts',
  },
  'wynwood-arts': {
    id: 'wynwood-arts',
    name: 'Wynwood Arts',
    tagline: 'Street-art mural warehouses, galleries & Palm Grove lofts',
  },
  'coral-heights': {
    id: 'coral-heights',
    name: 'Coral Heights',
    tagline: 'Terracotta Mediterranean boulevards & Coral Park courts',
  },
  'north-beach': {
    id: 'north-beach',
    name: 'North Beach',
    tagline: 'Wave-balcony resort towers overlooking North Bay',
  },
  'sunset-hills': {
    id: 'sunset-hills',
    name: 'Sunset Hills',
    tagline: 'Panoramic hilltop estates & winding coastal ridge drives',
  },
  'coconut-grove': {
    id: 'coconut-grove',
    name: 'Coconut Grove',
    tagline: 'Rolling leafy terraces, botanical gardens & shaded avenues',
  },
  'north-highlands': {
    id: 'north-highlands',
    name: 'North Bay Highlands',
    tagline: 'Elevated northern coastal bluffs & resort overlooks',
  },
  'starlight-key': {
    id: 'starlight-key',
    name: 'Starlight Key',
    tagline: 'Offshore resort island, twin-causeway loop & bay overlook',
  },
  'port-sol': {
    id: 'port-sol',
    name: 'Port Sol',
    tagline: 'Harbor cargo terminal, shipping yards & waterfront docks',
  },
  'everglade-edge': {
    id: 'everglade-edge',
    name: 'Everglade Edge',
    tagline: 'Western expressway, custom auto shops & stunt plaza',
  },
  'bayview-heights': {
    id: 'bayview-heights',
    name: 'Bayview Heights',
    tagline: 'Northern coastal ridge, observatory park & sky lounges',
  },
  'emerald-cay': {
    id: 'emerald-cay',
    name: 'Emerald Cay',
    tagline: 'Offshore casino resort island, grand promenade & yacht bay',
  },
  'pelican-cay': {
    id: 'pelican-cay',
    name: 'Pelican Reef',
    tagline: 'Outer lighthouse cay, reef smuggler cove & four-island bridge',
  },
  'sol-airfield': {
    id: 'sol-airfield',
    name: 'Sol Coast Airfield',
    tagline: 'Executive coastal runway, private hangars & high-speed tarmac',
  },
  'midtown-medical': {
    id: 'midtown-medical',
    name: 'Biscayne Civic & Medical',
    tagline: 'Metro precinct headquarters, coastal medical center & civic avenue',
  },
  'palmetto-estates': {
    id: 'palmetto-estates',
    name: 'Palmetto Estates',
    tagline: 'Gated luxury community, manicured lawns & palmetto-lined boulevards',
  },
  'sunset-village': {
    id: 'sunset-village',
    name: 'Sunset Village',
    tagline: 'Trailer park community off the Biscayne Expressway north plains',
  },
  'arena-plaza': {
    id: 'arena-plaza',
    name: 'Arena Plaza',
    tagline: 'Sol Coast Arena, its five-level garage & the car parks around it',
  },
};

export const ALL_DISTRICT_IDS = Object.keys(DISTRICTS) as DistrictId[];

type IslandEdge = 'west' | 'east' | 'north' | 'south';

interface IslandLanding {
  edge: IslandEdge;
  at: number;
  half: number;
}

interface IslandBoundsLike {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/**
 * Causeway landing corridors per island. Edges stay straight (indent tapers
 * to zero) at landings so bridges always touch dry ground.
 */
const KEY_SOL_LANDINGS: IslandLanding[] = [
  { edge: 'west', at: CAUSEWAY.centerZ, half: CAUSEWAY.halfWidth + 6 },
  { edge: 'east', at: EMERALD_CAUSEWAY.centerZ, half: EMERALD_CAUSEWAY.halfWidth + 6 },
  { edge: 'south', at: ISLAND_LINK_BRIDGE.centerX, half: ISLAND_LINK_BRIDGE.halfWidth + 6 },
];

const STARLIGHT_LANDINGS: IslandLanding[] = [
  { edge: 'west', at: NORTH_CAUSEWAY.centerZ, half: NORTH_CAUSEWAY.halfWidth + 6 },
  { edge: 'east', at: PELICAN_CAUSEWAY.centerZ, half: PELICAN_CAUSEWAY.halfWidth + 6 },
  { edge: 'north', at: ISLAND_LINK_BRIDGE.centerX, half: ISLAND_LINK_BRIDGE.halfWidth + 6 },
];

const EMERALD_LANDINGS: IslandLanding[] = [
  { edge: 'west', at: EMERALD_CAUSEWAY.centerZ, half: EMERALD_CAUSEWAY.halfWidth + 6 },
  { edge: 'south', at: PELICAN_EMERALD_BRIDGE.centerX, half: PELICAN_EMERALD_BRIDGE.halfWidth + 6 },
];

const PELICAN_LANDINGS: IslandLanding[] = [
  { edge: 'west', at: PELICAN_CAUSEWAY.centerZ, half: PELICAN_CAUSEWAY.halfWidth + 6 },
  { edge: 'north', at: PELICAN_EMERALD_BRIDGE.centerX, half: PELICAN_EMERALD_BRIDGE.halfWidth + 6 },
];

function landingTaper(edge: IslandEdge, pos: number, landings: readonly IslandLanding[]): number {
  let best = 1;
  for (const l of landings) {
    if (l.edge !== edge) continue;
    const d = Math.abs(pos - l.at) - l.half;
    if (d <= 0) return 0;
    if (d < 8) {
      const u = d / 8;
      best = Math.min(best, u * u * (3 - 2 * u));
    }
  }
  return best;
}

/** Cove indent (meters inward) of one edge at one along-edge position. */
function edgeIndent(
  b: IslandBoundsLike,
  landings: readonly IslandLanding[],
  edge: IslandEdge,
  pos: number,
): number {
  const phase = (b.minX + b.maxX) * 0.013 + (b.minZ + b.maxZ) * 0.007;
  const amp = 3.8;
  switch (edge) {
    case 'west':
      return Math.max(0, Math.sin(pos * 0.083 + phase)) * amp * landingTaper('west', pos, landings);
    case 'east':
      return Math.max(0, Math.sin(pos * 0.091 + phase * 1.7 + 1.3)) * amp * landingTaper('east', pos, landings);
    case 'north':
      return Math.max(0, Math.sin(pos * 0.079 + phase * 2.1 + 2.6)) * amp * landingTaper('north', pos, landings);
    case 'south':
      return Math.max(0, Math.sin(pos * 0.087 + phase * 0.9 + 4.1)) * amp * landingTaper('south', pos, landings);
  }
}

/**
 * Signed clearance to the wavy island edge (meters; positive inside). The
 * skirt (4m) matches the shoreline sand taper in cityBuilder, so the visual
 * beach meets physics at the same line.
 */
function islandEdgeClearance(
  b: IslandBoundsLike,
  landings: readonly IslandLanding[],
  x: number,
  z: number,
  skirt: number,
): number {
  return Math.min(
    x - (b.minX - skirt + edgeIndent(b, landings, 'west', z)),
    b.maxX + skirt - edgeIndent(b, landings, 'east', z) - x,
    z - (b.minZ - skirt + edgeIndent(b, landings, 'north', x)),
    b.maxZ + skirt - edgeIndent(b, landings, 'south', x) - z,
  );
}

export interface PeninsulaSpec {
  bounds: IslandBoundsLike;
  landings: readonly IslandLanding[];
  /** Per-edge outward skirt in meters (0 = exact bounds). */
  skirts: { west: number; east: number; north: number; south: number };
}

/**
 * Mainland-connected peninsulas (Port Sol, Airfield). The attach edge is
 * fully landed (no coves); the water edges scallop exactly like the islands.
 * Physics skirts: Port extends 2m north into its approach ramp, Airfield 2m
 * east into the Palmetto approach.
 */
export const PORT_PENINSULA: PeninsulaSpec = {
  bounds: PORT_SOL_BOUNDS,
  landings: [{ edge: 'north', at: (PORT_SOL_BOUNDS.minX + PORT_SOL_BOUNDS.maxX) * 0.5, half: 10000 }],
  skirts: { west: 0, east: 0, north: 2, south: 0 },
};

export const AIRFIELD_PENINSULA: PeninsulaSpec = {
  bounds: AIRFIELD_BOUNDS,
  // Engineered straight coastal seawall on all 4 edges (no sandy beach coves cutting into runway safety areas!)
  landings: [
    { edge: 'east', at: (AIRFIELD_BOUNDS.minZ + AIRFIELD_BOUNDS.maxZ) * 0.5, half: 10000 },
    { edge: 'west', at: (AIRFIELD_BOUNDS.minZ + AIRFIELD_BOUNDS.maxZ) * 0.5, half: 10000 },
    { edge: 'north', at: (AIRFIELD_BOUNDS.minX + AIRFIELD_BOUNDS.maxX) * 0.5, half: 10000 },
    { edge: 'south', at: (AIRFIELD_BOUNDS.minX + AIRFIELD_BOUNDS.maxX) * 0.5, half: 10000 },
  ],
  skirts: { west: 0, east: 4, north: 0, south: 0 },
};

/** Signed clearance (meters, positive inside) to a peninsula's wavy edge. */
export function peninsulaClearance(spec: PeninsulaSpec, x: number, z: number): number {
  const b = spec.bounds;
  const s = spec.skirts;
  return Math.min(
    x - (b.minX - s.west + edgeIndent(b, spec.landings, 'west', z)),
    b.maxX + s.east - edgeIndent(b, spec.landings, 'east', z) - x,
    z - (b.minZ - s.north + edgeIndent(b, spec.landings, 'north', x)),
    b.maxZ + s.south - edgeIndent(b, spec.landings, 'south', x) - z,
  );
}

/**
 * Cove indent (meters inward from the skirt-expanded edge) for one peninsula
 * edge at one along-edge position — lets the builder extrude shaped decks.
 */
export function peninsulaEdgeIndent(spec: PeninsulaSpec, edge: IslandEdge, pos: number): number {
  return edgeIndent(spec.bounds, spec.landings, edge, pos);
}

export type PeninsulaEdge = IslandEdge;

/**
 * Offshore-island containment with deterministic scalloped edges ("coves").
 * Cuts in up to 3.8m from the expanded bounds — never past the exact bounds,
 * so loops, venues, and causeway landings stay dry. Shared identically by
 * getBaseGroundHeight and isDeepWater so ground and water always agree.
 */
function islandContains(
  b: IslandBoundsLike,
  landings: readonly IslandLanding[],
  x: number,
  z: number,
  skirt: number,
): boolean {
  return islandEdgeClearance(b, landings, x, z, skirt) >= 0;
}

export type IslandId = 'key-sol' | 'emerald-cay' | 'pelican-cay' | 'starlight-key';

/**
 * Signed clearance (meters, positive inside) to the wavy edge of the named
 * island, for shaping beach meshes to the same line physics uses.
 */
export function getIslandClearance(island: IslandId, x: number, z: number): number {
  switch (island) {
    case 'key-sol':
      return islandEdgeClearance(KEY_SOL_BOUNDS, KEY_SOL_LANDINGS, x, z, 4);
    case 'emerald-cay':
      return islandEdgeClearance(EMERALD_CAY_BOUNDS, EMERALD_LANDINGS, x, z, 4);
    case 'pelican-cay':
      return islandEdgeClearance(PELICAN_CAY_BOUNDS, PELICAN_LANDINGS, x, z, 4);
    case 'starlight-key':
      return islandEdgeClearance(STARLIGHT_KEY_BOUNDS, STARLIGHT_LANDINGS, x, z, 4);
  }
}

/**
 * Computes optional stunt-ramp height lift above base ground at (x, z).
 * Returns 0 when not on a ramp.
 */
export function getStuntRampLift(x: number, z: number): number {
  for (const r of STUNT_RAMPS) {
    const dx = x - r.x;
    const dz = z - r.z;
    if (dx * dx + dz * dz > (r.length + r.width) * (r.length + r.width)) continue;
    // Forward direction along launch yaw: (sin(yaw), -cos(yaw))
    const fx = Math.sin(r.yaw);
    const fz = -Math.cos(r.yaw);
    const rx = Math.cos(r.yaw);
    const rz = Math.sin(r.yaw);
    const along = dx * fx + dz * fz;
    const across = dx * rx + dz * rz;
    if (Math.abs(across) <= r.width * 0.52 && along >= -r.length * 0.5 && along <= r.length * 0.5) {
      const t = clamp((along + r.length * 0.5) / r.length, 0, 1);
      return 0.08 + t * (r.height - 0.08);
    }
  }
  return 0;
}

/**
 * Computes base walkable/drivable ground elevation at world coordinate (x, z) before stunt ramps.
 */
function getBaseGroundHeight(x: number, z: number): number {
  // South Pier (smooth ramp rising from boardwalk deck up to elevated pier deck)
  if (
    x >= SOUTH_PIER.startX &&
    x <= SOUTH_PIER.endX &&
    Math.abs(z - SOUTH_PIER.centerZ) <= SOUTH_PIER.halfWidth
  ) {
    if (x < SOUTH_PIER.rampEndX) {
      const t = (x - SOUTH_PIER.startX) / (SOUTH_PIER.rampEndX - SOUTH_PIER.startX);
      return BOARDWALK_HEIGHT + t * (SOUTH_PIER.deckY - BOARDWALK_HEIGHT);
    }
    return SOUTH_PIER.deckY;
  }

  // Key Sol Causeway bridge arch
  if (
    x >= CAUSEWAY.startX &&
    x <= CAUSEWAY.endX &&
    Math.abs(z - CAUSEWAY.centerZ) <= CAUSEWAY.halfWidth
  ) {
    const t = (x - CAUSEWAY.startX) / (CAUSEWAY.endX - CAUSEWAY.startX);
    const arch = Math.sin(Math.PI * Math.pow(t, CAUSEWAY.asym)) * CAUSEWAY.peakY;
    const baseBlend = t * KEY_SOL_BOUNDS.baseY;
    return baseBlend + arch;
  }

  // North Bay Causeway bridge arch to Starlight Key
  if (
    x >= NORTH_CAUSEWAY.startX &&
    x <= NORTH_CAUSEWAY.endX &&
    Math.abs(z - NORTH_CAUSEWAY.centerZ) <= NORTH_CAUSEWAY.halfWidth
  ) {
    const t = (x - NORTH_CAUSEWAY.startX) / (NORTH_CAUSEWAY.endX - NORTH_CAUSEWAY.startX);
    const arch = Math.sin(Math.PI * Math.pow(t, NORTH_CAUSEWAY.asym)) * NORTH_CAUSEWAY.peakY;
    const baseBlend = t * STARLIGHT_KEY_BOUNDS.baseY;
    return baseBlend + arch;
  }

  // Island Link Bridge connecting Key Sol North to Starlight Key South
  if (
    z >= ISLAND_LINK_BRIDGE.startZ &&
    z <= ISLAND_LINK_BRIDGE.endZ &&
    Math.abs(x - ISLAND_LINK_BRIDGE.centerX) <= ISLAND_LINK_BRIDGE.halfWidth
  ) {
    const t = (z - ISLAND_LINK_BRIDGE.startZ) / (ISLAND_LINK_BRIDGE.endZ - ISLAND_LINK_BRIDGE.startZ);
    const arch = Math.sin(Math.PI * Math.pow(t, ISLAND_LINK_BRIDGE.asym)) * ISLAND_LINK_BRIDGE.peakY;
    const baseBlend = STARLIGHT_KEY_BOUNDS.baseY * (1 - t) + KEY_SOL_BOUNDS.baseY * t;
    return baseBlend + arch;
  }

  // Emerald Causeway Bridge connecting Key Sol East to Emerald Cay
  if (
    x >= EMERALD_CAUSEWAY.startX &&
    x <= EMERALD_CAUSEWAY.endX &&
    Math.abs(z - EMERALD_CAUSEWAY.centerZ) <= EMERALD_CAUSEWAY.halfWidth
  ) {
    const t = (x - EMERALD_CAUSEWAY.startX) / (EMERALD_CAUSEWAY.endX - EMERALD_CAUSEWAY.startX);
    const arch = Math.sin(Math.PI * Math.pow(t, EMERALD_CAUSEWAY.asym)) * EMERALD_CAUSEWAY.peakY;
    const baseBlend = KEY_SOL_BOUNDS.baseY * (1 - t) + EMERALD_CAY_BOUNDS.baseY * t;
    return baseBlend + arch;
  }

  // Pelican Causeway Bridge connecting Starlight Key East to Pelican Reef
  if (
    x >= PELICAN_CAUSEWAY.startX &&
    x <= PELICAN_CAUSEWAY.endX &&
    Math.abs(z - PELICAN_CAUSEWAY.centerZ) <= PELICAN_CAUSEWAY.halfWidth
  ) {
    const t = (x - PELICAN_CAUSEWAY.startX) / (PELICAN_CAUSEWAY.endX - PELICAN_CAUSEWAY.startX);
    const arch = Math.sin(Math.PI * Math.pow(t, PELICAN_CAUSEWAY.asym)) * PELICAN_CAUSEWAY.peakY;
    const baseBlend = STARLIGHT_KEY_BOUNDS.baseY * (1 - t) + PELICAN_CAY_BOUNDS.baseY * t;
    return baseBlend + arch;
  }

  // Pelican-Emerald Bridge linking Pelican Reef South directly to Emerald Cay North
  if (
    z >= PELICAN_EMERALD_BRIDGE.startZ &&
    z <= PELICAN_EMERALD_BRIDGE.endZ &&
    Math.abs(x - PELICAN_EMERALD_BRIDGE.centerX) <= PELICAN_EMERALD_BRIDGE.halfWidth
  ) {
    const t = (z - PELICAN_EMERALD_BRIDGE.startZ) / (PELICAN_EMERALD_BRIDGE.endZ - PELICAN_EMERALD_BRIDGE.startZ);
    const arch = Math.sin(Math.PI * Math.pow(t, PELICAN_EMERALD_BRIDGE.asym)) * PELICAN_EMERALD_BRIDGE.peakY;
    const baseBlend = PELICAN_CAY_BOUNDS.baseY * (1 - t) + EMERALD_CAY_BOUNDS.baseY * t;
    return baseBlend + arch;
  }

  // Key Sol luxury island (scalloped cove edges, +4m skirt shared with isDeepWater)
  if (islandContains(KEY_SOL_BOUNDS, KEY_SOL_LANDINGS, x, z, 4)) {
    return KEY_SOL_BOUNDS.baseY;
  }

  // Emerald Cay luxury casino resort island
  if (islandContains(EMERALD_CAY_BOUNDS, EMERALD_LANDINGS, x, z, 4)) {
    return EMERALD_CAY_BOUNDS.baseY;
  }

  // Pelican Reef Lighthouse Cay offshore island
  if (islandContains(PELICAN_CAY_BOUNDS, PELICAN_LANDINGS, x, z, 4)) {
    return PELICAN_CAY_BOUNDS.baseY;
  }

  // Starlight Key offshore resort island
  if (islandContains(STARLIGHT_KEY_BOUNDS, STARLIGHT_LANDINGS, x, z, 4)) {
    return STARLIGHT_KEY_BOUNDS.baseY;
  }

  // Sol Coast International Airport Tarmac, Apron, Terminal & Runway (smooth ramp at x = -782..-776 so terminal curb -783.5 sits dead-flat at baseY!)
  if (
    x >= AIRFIELD_BOUNDS.minX &&
    x <= AIRFIELD_BOUNDS.maxX + 8 &&
    z >= AIRFIELD_BOUNDS.minZ &&
    z <= AIRFIELD_BOUNDS.maxZ
  ) {
    if (x > AIRFIELD_BOUNDS.maxX + 2) {
      const t = clamp((AIRFIELD_BOUNDS.maxX + 8 - x) / 6, 0, 1);
      return t * AIRFIELD_BOUNDS.baseY;
    }
    if (peninsulaClearance(AIRFIELD_PENINSULA, x, z) >= 0) {
      return AIRFIELD_BOUNDS.baseY;
    }
  }

  // Port Sol Cargo Terminal peninsula (smooth approach off Marina Blvd on the
  // attached north edge; scalloped coves on the water edges)
  if (
    x >= PORT_SOL_BOUNDS.minX &&
    x <= PORT_SOL_BOUNDS.maxX &&
    z >= PORT_SOL_BOUNDS.minZ - 2 &&
    z <= PORT_SOL_BOUNDS.maxZ
  ) {
    if (z < PORT_SOL_BOUNDS.minZ + 6) {
      const t = clamp((z - (PORT_SOL_BOUNDS.minZ - 2)) / 8, 0, 1);
      return t * PORT_SOL_BOUNDS.baseY;
    }
    if (peninsulaClearance(PORT_PENINSULA, x, z) >= 0) {
      return PORT_SOL_BOUNDS.baseY;
    }
  }

  // Marina Cove wooden yacht piers & smooth approach ramps from promenade
  if (z >= 187 && z <= 242 && isOnMarinaDock(x, Math.max(z, 190))) {
    if (z < 194) {
      const t = clamp((z - 187) / 7, 0, 1);
      return t * 0.45;
    }
    return 0.45;
  }

  // Marina Cove waterfront seawall promenade edge (low walkable curb, never knee-high!)
  if (z >= 190.4 && z <= 193.2 && x >= MAINLAND_BOUNDS.minX && x <= 160) {
    return SEAWALL_HEIGHT;
  }

  // North Bay waterfront seawall promenade (east edge north of Causeway, north rim & west rim)
  if (x >= 153.2 && x <= 156.2 && z >= MAINLAND_BOUNDS.minZ && z <= -212) {
    return SEAWALL_HEIGHT;
  }
  if (z >= MAINLAND_BOUNDS.minZ - 0.5 && z <= MAINLAND_BOUNDS.minZ + 2.5 && x >= MAINLAND_BOUNDS.minX && x <= 156) {
    return SEAWALL_HEIGHT;
  }

  // Boardwalk Promenade (elevated timber walkway east of Ocean Drive)
  if (x >= 152 && x <= 165.5 && z >= -188 && z <= 188) {
    return BOARDWALK_HEIGHT;
  }

  // Sculpted Golden Sandy Beach with rolling dunes & curving surf line
  if (x > 165.5 && x <= 232 && z >= -186 && z <= 192) {
    return getBeachHeight(x, z);
  }

  const baseTerrainY = getTerrainHeight(x, z);

  // Grove Botanical Park arched cedar timber footbridge over the Koi & Lotus Pond
  if (
    Math.abs(x - GROVE_BRIDGE.centerX) <= GROVE_BRIDGE.halfSpanX &&
    Math.abs(z - GROVE_BRIDGE.centerZ) <= GROVE_BRIDGE.halfWidthZ
  ) {
    const t = clamp(
      (x - (GROVE_BRIDGE.centerX - GROVE_BRIDGE.halfSpanX)) / (GROVE_BRIDGE.halfSpanX * 2),
      0,
      1,
    );
    const pondBaseY = getTerrainHeight(GROVE_BRIDGE.centerX, GROVE_BRIDGE.centerZ) + SIDEWALK_HEIGHT;
    const bridgeDeckY = pondBaseY + GROVE_BRIDGE.deckBaseOffset + Math.sin(t * Math.PI) * GROVE_BRIDGE.archPeak;
    return Math.max(baseTerrainY + SIDEWALK_HEIGHT, bridgeDeckY);
  }

  // Raised city-block concrete sidewalks draped over rolling mainland terrain
  if (isOnCityBlockSidewalk(x, z)) {
    return baseTerrainY + SIDEWALK_HEIGHT;
  }

  // Palmetto Estates: raised sidewalk strips, interior floors, porch & steps
  // (visual tops sit at exactly these heights, so feet never float or sink)
  if (isOnEstateSidewalk(x, z)) {
    return baseTerrainY + ESTATE_SIDEWALK_Y;
  }
  const estateLift = getEstateGroundLift(x, z);
  if (estateLift > 0) {
    return baseTerrainY + estateLift;
  }

  return baseTerrainY;
}

/**
 * Computes walkable/drivable ground elevation at world coordinate (x, z). With `y`, the height of
 * whatever stands there, the decks and ramps of the arena garage count too.
 */
export function getGroundHeight(x: number, z: number, y?: number): number {
  if (y !== undefined) {
    const deck = garageFloor(x, z, y);
    if (deck !== null) return deck;
  }
  const base = getBaseGroundHeight(x, z);
  const rampLift = getStuntRampLift(x, z);
  return base + rampLift;
}

export function isOnCityBlockSidewalk(x: number, z: number): boolean {
  const halfRoad = ROAD_WIDTH * 0.5 + 0.4;
  if (
    x < AVENUE_XS[0] + halfRoad ||
    x > AVENUE_XS[AVENUE_XS.length - 1] - halfRoad ||
    z < STREET_ZS[0] + halfRoad ||
    z > STREET_ZS[STREET_ZS.length - 1] - halfRoad
  ) {
    return false;
  }
  for (const ax of AVENUE_XS) {
    if (Math.abs(x - ax) < avenueHalfWidth(ax, z) + 0.4) return false;
  }
  for (const sz of STREET_ZS) {
    if (Math.abs(z - sz) < halfRoad) return false;
  }
  return true;
}

export function isOnMarinaDock(x: number, z: number): boolean {
  if (z < 190 || z > 240) return false;
  const dockXs = [-75, -15, 45];
  for (const dx of dockXs) {
    if (Math.abs(x - dx) <= 4.5) return true;
  }
  return false;
}

/**
 * Returns true when (x, z) is deep water (ocean, bay lagoon, or marina basin)
 * where neither cars nor pedestrians may travel.
 */
export function isDeepWater(x: number, z: number): boolean {
  // On South Pier
  if (
    x >= SOUTH_PIER.startX &&
    x <= SOUTH_PIER.endX &&
    Math.abs(z - SOUTH_PIER.centerZ) <= SOUTH_PIER.halfWidth
  ) {
    return false;
  }

  // On Key Sol Causeway
  if (
    x >= CAUSEWAY.startX &&
    x <= CAUSEWAY.endX &&
    Math.abs(z - CAUSEWAY.centerZ) <= CAUSEWAY.halfWidth
  ) {
    return false;
  }

  // On North Bay Causeway
  if (
    x >= NORTH_CAUSEWAY.startX &&
    x <= NORTH_CAUSEWAY.endX &&
    Math.abs(z - NORTH_CAUSEWAY.centerZ) <= NORTH_CAUSEWAY.halfWidth
  ) {
    return false;
  }

  // On Island Link Bridge (Key Sol <-> Starlight Key)
  if (
    z >= ISLAND_LINK_BRIDGE.startZ &&
    z <= ISLAND_LINK_BRIDGE.endZ &&
    Math.abs(x - ISLAND_LINK_BRIDGE.centerX) <= ISLAND_LINK_BRIDGE.halfWidth
  ) {
    return false;
  }

  // On Emerald Causeway Bridge
  if (
    x >= EMERALD_CAUSEWAY.startX &&
    x <= EMERALD_CAUSEWAY.endX &&
    Math.abs(z - EMERALD_CAUSEWAY.centerZ) <= EMERALD_CAUSEWAY.halfWidth
  ) {
    return false;
  }

  // On Pelican Causeway Bridge
  if (
    x >= PELICAN_CAUSEWAY.startX &&
    x <= PELICAN_CAUSEWAY.endX &&
    Math.abs(z - PELICAN_CAUSEWAY.centerZ) <= PELICAN_CAUSEWAY.halfWidth
  ) {
    return false;
  }

  // On Pelican-Emerald Link Bridge
  if (
    z >= PELICAN_EMERALD_BRIDGE.startZ &&
    z <= PELICAN_EMERALD_BRIDGE.endZ &&
    Math.abs(x - PELICAN_EMERALD_BRIDGE.centerX) <= PELICAN_EMERALD_BRIDGE.halfWidth
  ) {
    return false;
  }

  // On Key Sol Island (scalloped cove edges shared with getBaseGroundHeight)
  if (islandContains(KEY_SOL_BOUNDS, KEY_SOL_LANDINGS, x, z, 4)) {
    return false;
  }

  // On Emerald Cay Island
  if (islandContains(EMERALD_CAY_BOUNDS, EMERALD_LANDINGS, x, z, 4)) {
    return false;
  }

  // On Pelican Reef Lighthouse Island
  if (islandContains(PELICAN_CAY_BOUNDS, PELICAN_LANDINGS, x, z, 4)) {
    return false;
  }

  // On Starlight Key Island
  if (islandContains(STARLIGHT_KEY_BOUNDS, STARLIGHT_LANDINGS, x, z, 4)) {
    return false;
  }

  // Peninsula approach ramps win over edges here exactly as in getBaseGroundHeight
  if (
    x >= AIRFIELD_BOUNDS.minX &&
    x > AIRFIELD_BOUNDS.maxX + 2 &&
    x <= AIRFIELD_BOUNDS.maxX + 8 &&
    z >= AIRFIELD_BOUNDS.minZ &&
    z <= AIRFIELD_BOUNDS.maxZ
  ) {
    return false;
  }
  if (
    x >= PORT_SOL_BOUNDS.minX &&
    x <= PORT_SOL_BOUNDS.maxX &&
    z >= PORT_SOL_BOUNDS.minZ - 2 &&
    z < PORT_SOL_BOUNDS.minZ + 6
  ) {
    return false;
  }

  // On Sol Coast Airfield (scalloped water edges shared with getBaseGroundHeight;
  // east of the +2 skirt the mainland continues anyway)
  if (peninsulaClearance(AIRFIELD_PENINSULA, x, z) >= 0) {
    return false;
  }

  // On Port Sol Cargo Terminal Peninsula (scalloped water edges shared with
  // getBaseGroundHeight, including the minZ-2 north approach)
  if (peninsulaClearance(PORT_PENINSULA, x, z) >= 0) {
    return false;
  }

  // On Marina Cove Docks
  if (isOnMarinaDock(x, z)) {
    return false;
  }

  // Mainland peninsula boundary with natural curved eastern beach shoreline
  const shoreLimitX = z >= -186 && z <= 192 ? getShorelineX(z) + 1.5 : 156;
  const onMainland =
    x >= MAINLAND_BOUNDS.minX &&
    x <= shoreLimitX &&
    z >= MAINLAND_BOUNDS.minZ &&
    z <= MAINLAND_BOUNDS.maxZ;
  if (onMainland) {
    // Cutout North Bay inlet east of Ocean Drive (north of Z = -182) so Causeways cross open water
    if (x > 156 && z < -182) {
      return true;
    }
    return false;
  }

  return true;
}

function onHBridge(
  x: number,
  z: number,
  b: { startX: number; endX: number; centerZ: number; halfWidth: number },
): boolean {
  return x >= b.startX && x <= b.endX && Math.abs(z - b.centerZ) <= b.halfWidth;
}

function onVBridge(
  x: number,
  z: number,
  b: { centerX: number; startZ: number; endZ: number; halfWidth: number },
): boolean {
  return z >= b.startZ && z <= b.endZ && Math.abs(x - b.centerX) <= b.halfWidth;
}

export function getDistrictAt(x: number, z: number): DistrictInfo {
  // Offshore districts own their wavy footprint plus 25m of near-shore water
  // (and the causeway decks leading to them) — open ocean no longer reads as
  // an island merely for sharing its latitude.
  if (onHBridge(x, z, PELICAN_CAUSEWAY)) return DISTRICTS['pelican-cay'];
  if (onVBridge(x, z, PELICAN_EMERALD_BRIDGE)) return DISTRICTS['emerald-cay'];
  if (onHBridge(x, z, NORTH_CAUSEWAY)) return DISTRICTS['starlight-key'];
  if (onVBridge(x, z, ISLAND_LINK_BRIDGE)) return DISTRICTS['starlight-key'];
  if (onHBridge(x, z, EMERALD_CAUSEWAY)) return DISTRICTS['emerald-cay'];
  if (onHBridge(x, z, CAUSEWAY)) return DISTRICTS['key-sol'];
  if (getIslandClearance('pelican-cay', x, z) >= -25) return DISTRICTS['pelican-cay'];
  if (getIslandClearance('emerald-cay', x, z) >= -25) return DISTRICTS['emerald-cay'];
  if (getIslandClearance('starlight-key', x, z) >= -25) return DISTRICTS['starlight-key'];
  if (getIslandClearance('key-sol', x, z) >= -25) return DISTRICTS['key-sol'];
  if (x >= 216 && Math.abs(z - SOUTH_PIER.centerZ) <= 22) return DISTRICTS['south-pier'];
  if (x <= -760 && z >= -650 && z <= -130) return DISTRICTS['sol-airfield'];
  if (z >= 190 && x >= PORT_SOL_BOUNDS.minX - 10 && x <= PORT_SOL_BOUNDS.maxX + 10) return DISTRICTS['port-sol'];
  if (z >= 168 && x < 216) return DISTRICTS['marina-cove'];
  if (x >= 152 && z > -186) return DISTRICTS['sol-beach'];
  if (x > ARENA_SITE.minX && x < ARENA_SITE.maxX && z > ARENA_SITE.minZ && z < ARENA_SITE.maxZ) return DISTRICTS['arena-plaza'];
  if (z < -770) {
    return z < TOWN.boulevardZ ? DISTRICTS['palmetto-estates'] : DISTRICTS['sunset-village'];
  }
  if (z < -570) return DISTRICTS['bayview-heights'];
  if (x < -570) return DISTRICTS['everglade-edge'];
  if (x < -385) {
    return z < -200 ? DISTRICTS['sunset-hills'] : DISTRICTS['coconut-grove'];
  }
  if (z < -385) {
    return DISTRICTS['north-highlands'];
  }
  if (z < -208) {
    if (x >= -65) return DISTRICTS['north-beach'];
    if (x >= -335) return DISTRICTS['wynwood-arts'];
    return DISTRICTS['coral-heights'];
  }
  if (x >= -292 && x <= -202 && z >= -202 && z <= -18) return DISTRICTS['midtown-medical'];
  if (x < -245) return DISTRICTS['coral-heights'];
  if (x >= -12 && x <= 62 && z >= -12 && z <= 62) return DISTRICTS['palm-plaza'];
  if (x >= 60 && x < 152) return DISTRICTS['ocean-drive'];
  if (x >= -75 && x < 60) return DISTRICTS['neon-strip'];
  return DISTRICTS['downtown-biscayne'];
}

export function isOnRoad(x: number, z: number): boolean {
  const half = ROAD_WIDTH * 0.5 + 1.5;
  if (z < -740 && isPointOnRoad(x, z, ARENA_ROADS, 1.5)) return true;
  // Main avenues (11 avenues spanning -740..140, Z: -740..160)
  for (const ax of AVENUE_XS) {
    if (Math.abs(x - ax) <= half && z >= -748 && z <= 168) return true;
  }
  // Main streets (11 streets spanning -740..160, X: -740..140)
  for (const sz of STREET_ZS) {
    if (Math.abs(z - sz) <= half && x >= -748 && x <= 148) return true;
  }
  // Sol Coast International Airport — Landside Terminal Boulevard (-560..-290), Flight-Line Gates, Parallel Taxiway Alpha & Runway 18R/36L
  if (x >= -780 && x <= -740) {
    if (Math.abs(z - AIRFIELD_LAYOUT.terminalRoadMinZ) <= half || Math.abs(z - AIRFIELD_LAYOUT.terminalRoadMaxZ) <= half) {
      return true;
    }
  }
  if (
    Math.abs(x - AIRFIELD_LAYOUT.terminalRoadX) <= half &&
    z >= AIRFIELD_LAYOUT.terminalRoadMinZ - 8 &&
    z <= AIRFIELD_LAYOUT.terminalRoadMaxZ + 8
  ) {
    return true;
  }
  // Airside security gate driveways (-814..-780 at z = -560, -408 & -290)
  if (x >= -814 && x <= -780) {
    if (AIRFIELD_LAYOUT.gateZs.some((gz) => Math.abs(z - gz) <= 8)) return true;
  }
  // Commercial Runway 18R/36L (-1022) & Parallel Taxiway Alpha (-971)
  if (
    Math.abs(x - AIRFIELD_LAYOUT.runway.centerX) <= AIRFIELD_LAYOUT.runway.width * 0.5 + 1.5 &&
    z >= AIRFIELD_LAYOUT.runway.startZ - AIRFIELD_LAYOUT.runway.blastPadLen - 2 &&
    z <= AIRFIELD_LAYOUT.runway.endZ + AIRFIELD_LAYOUT.runway.blastPadLen + 2
  ) {
    return true;
  }
  if (
    Math.abs(x - AIRFIELD_LAYOUT.taxiwayAlpha.centerX) <= AIRFIELD_LAYOUT.taxiwayAlpha.width * 0.5 + 1.0 &&
    z >= AIRFIELD_LAYOUT.taxiwayAlpha.startZ - 2 &&
    z <= AIRFIELD_LAYOUT.taxiwayAlpha.endZ + 2
  ) {
    return true;
  }

  // Port Sol Cargo Terminal access roads & waterfront yard avenue
  if (z >= 160 && z <= 266) {
    if (Math.abs(x - -560) <= half || Math.abs(x - -380) <= half) return true;
  }
  if (Math.abs(z - 258) <= half && x >= -568 && x <= -372) return true;

  // Key Sol Causeway & island loop
  if (Math.abs(z - CAUSEWAY.centerZ) <= half && x >= 140 && x <= 268) return true;
  if (x >= 254 && x <= 346 && z >= -263 && z <= -137) {
    if (Math.abs(x - 262) <= half || Math.abs(x - 338) <= half) return true;
    if (Math.abs(z - -255) <= half || Math.abs(z - -145) <= half) return true;
  }
  // Emerald Causeway & Emerald Cay resort loop
  if (Math.abs(z - EMERALD_CAUSEWAY.centerZ) <= half && x >= 338 && x <= 480) return true;
  if (x >= 464 && x <= 604 && z >= -264 && z <= -136) {
    if (Math.abs(x - 472) <= half || Math.abs(x - 596) <= half) return true;
    if (Math.abs(z - -256) <= half || Math.abs(z - -144) <= half) return true;
  }
  // North Bay Causeway, Island Link Bridge & Starlight Key perimeter loop
  if (Math.abs(z - NORTH_CAUSEWAY.centerZ) <= half && x >= 140 && x <= 268) return true;
  if (Math.abs(x - ISLAND_LINK_BRIDGE.centerX) <= half && z >= -332 && z <= -250) return true;
  if (x >= 254 && x <= 398 && z >= -448 && z <= -320) {
    if (Math.abs(x - 262) <= half || Math.abs(x - 390) <= half) return true;
    if (Math.abs(z - -440) <= half || Math.abs(z - -328) <= half) return true;
  }
  // Pelican Causeway, Pelican-Emerald Bridge & Pelican Reef Lighthouse perimeter loop
  if (Math.abs(z - PELICAN_CAUSEWAY.centerZ) <= half && x >= 390 && x <= 480) return true;
  if (Math.abs(x - PELICAN_EMERALD_BRIDGE.centerX) <= half && z >= -332 && z <= -250) return true;
  if (x >= 464 && x <= 604 && z >= -448 && z <= -320) {
    if (Math.abs(x - 472) <= half || Math.abs(x - 596) <= half) return true;
    if (Math.abs(z - -440) <= half || Math.abs(z - -328) <= half) return true;
  }
  return false;
}

/**
 * Returns true if world coordinate (x, z) falls on drivable road asphalt
 * (within half-width + margin of any road segment in the city network).
 */
export function isPointOnRoad(
  x: number,
  z: number,
  roads: readonly RoadSegment[],
  margin = 0,
): boolean {
  for (const r of roads) {
    const hw = r.width * 0.5 + margin;
    const minX = Math.min(r.x1, r.x2);
    const maxX = Math.max(r.x1, r.x2);
    const minZ = Math.min(r.z1, r.z2);
    const maxZ = Math.max(r.z1, r.z2);
    if (Math.abs(r.x1 - r.x2) < 0.01) {
      if (Math.abs(x - r.x1) <= hw && z >= minZ - hw && z <= maxZ + hw) return true;
    } else if (Math.abs(r.z1 - r.z2) < 0.01) {
      if (Math.abs(z - r.z1) <= hw && x >= minX - hw && x <= maxX + hw) return true;
    }
  }
  return false;
}

// Ocean Drive paint: true flamingo, mint, butter, sky, coral and lavender. Bright sun washes pale
// tints out to white, so these are deeper than they look on screen.
const ART_DECO_WALLS = [0xe6b3a6, 0xb3cfbd, 0xe9d3a0, 0xafc6d2, 0xe2ab88, 0xc3bbd0, 0xf1ebdd, 0x9fc0ba];
const ART_DECO_ACCENTS = [0xf3ede0, 0x6e9a9a, 0xf3ede0, 0xc98468, 0x74879e];
const NEON_COLORS = [0xe85a8e, 0x3ecae0, 0xebb95a, 0x56c89a, 0x9b72d4];
const SKYSCRAPER_WALLS = [0x3b4958, 0x455362, 0x2f3b48, 0x4d5966, 0x384452];
const VILLA_WALLS = [0xf0ebe0, 0xe2d2b8, 0xd9dcd8, 0xcfb99a];
const MEDITERRANEAN_WALLS = [0xe3b277, 0xd98f63, 0xeed9b0, 0xc97a55, 0xe8c48a, 0xf0e6d2];
const TERRACOTTA_ROOFS = [0xa84c32, 0x9c422a, 0xb55939, 0x8f3a23];
const RESORT_WALLS = [0xf1efe9, 0xe3ddd0, 0xd3e0e2, 0xecd9c4];
const MURAL_SEEDS = [0x110000, 0x110001, 0x110002, 0x110003];

export interface SquareThing extends OBB2D {
  kind: 'royal' | 'bloom' | 'statue' | 'bar' | 'table' | 'mast' | 'leg' | 'totem' | 'stand' | 'tyres' | 'post';
}

/** Solid things in the public squares, drawn by `src/art/squares.ts`. Legs and posts come in pairs with something across the top. */
export const SQUARE_THINGS: readonly SquareThing[] = (() => {
  const at = (kind: SquareThing['kind'], halfW: number, halfD: number, spots: readonly (readonly [number, number])[]): SquareThing[] => spots.map(([cx, cz]) => ({ kind, cx, cz, halfW, halfD, rotY: 0 }));
  return [
    // Biscayne Reserve Plaza
    ...at('royal', 0.32, 0.32, [[-178, -88], [-178, -72], [-178, -57], [-164, -88], [-164, -72], [-164, -57], [-149, -88], [-134, -88]]),
    ...at('statue', 0.9, 0.9, [[-171, -64.5]]),
    // Wynwood Courtyard
    ...at('bar', 3.05, 1.2, [[-131, -266], [-131, -222]]),
    ...at('table', 0.62, 0.62, [[-136.5, -260.5], [-131.5, -259.8], [-127, -260.8], [-136, -228], [-128.5, -227.6]]),
    ...at('mast', 0.14, 0.14, [[-149, -257], [-127, -257], [-127, -233], [-149, -233]]),
    ...at('leg', 0.42, 0.42, [[-147.4, -249], [-142.6, -249], [-138, -242.4], [-138, -237.6]]),
    ...at('totem', 0.8, 0.8, [[-146, -239]]),
    ...at('bloom', 0.32, 0.32, [[-175, -266], [-166, -272], [-161, -262]]),
    // Everglade Stunt Yard
    ...at('stand', 1.9, 9, [[-723, -245]]),
    ...at('tyres', 3.2, 0.36, [[-722, -275.4], [-668, -275.4], [-722, -214.6], [-668, -214.6]]),
    ...at('tyres', 0.36, 3.2, [[-725.4, -272], [-664.6, -272], [-725.4, -218], [-664.6, -218]]),
    ...at('post', 0.14, 0.14, [[-675.7, -252], [-675.7, -238]]),
  ];
})();

/** What stands on the pavement outside each venue's front door. The footprint says what it is; see `furnish`. */
export const STOREFRONT_PROPS: readonly OBB2D[] = [
  // Hotel Solaire (wallX: 124, centerZ: -62.0, facing +X)
  { cx: 125.8, cz: -59.9, halfW: 0.28, halfD: 0.28, rotY: 0 },
  { cx: 125.8, cz: -64.1, halfW: 0.28, halfD: 0.28, rotY: 0 },
  // Club Neon (wallX: -1.8, centerZ: -48.4, facing -X)
  { cx: -3.2, cz: -51.4, halfW: 0.28, halfD: 0.28, rotY: 0 },
  { cx: -3.2, cz: -45.4, halfW: 0.28, halfD: 0.28, rotY: 0 },
  // Café Habana (wallX: -272.9, centerZ: 8.4, facing -X)
  { cx: -274.6, cz: 6.2, halfW: 0.4, halfD: 0.32, rotY: 0.35 },
  { cx: -274.5, cz: 10.7, halfW: 0.28, halfD: 0.28, rotY: 0 },
  { cx: -274.7, cz: 13.2, halfW: 0.62, halfD: 0.62, rotY: 0 },
  { cx: -274.7, cz: 3.6, halfW: 0.62, halfD: 0.62, rotY: 0 },
  // Wynwood Art Gallery (wallX: -183.6, centerZ: -228.4, facing -X)
  { cx: -185.2, cz: -231.6, halfW: 0.28, halfD: 0.28, rotY: 0 },
  { cx: -185.2, cz: -225.2, halfW: 0.28, halfD: 0.28, rotY: 0 },
  // Sol Coast Customs (wallX: -578.0, centerZ: -155.0, facing +X)
  { cx: -576.4, cz: -158.2, halfW: 0.28, halfD: 0.28, rotY: 0 },
  { cx: -576.4, cz: -151.8, halfW: 0.28, halfD: 0.28, rotY: 0 },
  // Biscayne Reserve Bank (wallX: -128.0, centerZ: -65.0, facing +X)
  { cx: -126.4, cz: -68.2, halfW: 0.28, halfD: 0.28, rotY: 0 },
  { cx: -126.4, cz: -61.8, halfW: 0.28, halfD: 0.28, rotY: 0 },
  // Marina Cove Yacht Club (wallX: -38.0, centerZ: 115.0, facing +X)
  { cx: -36.4, cz: 111.8, halfW: 0.28, halfD: 0.28, rotY: 0 },
  { cx: -36.4, cz: 118.2, halfW: 0.28, halfD: 0.28, rotY: 0 },
  // Sunset Arcade & Vinyl Lounge (wallX: -2.0, centerZ: -245.0, facing -X)
  { cx: -3.6, cz: -248.2, halfW: 0.28, halfD: 0.28, rotY: 0 },
  { cx: -3.6, cz: -241.8, halfW: 0.28, halfD: 0.28, rotY: 0 },
  // Key Sol Villa Safehouse (wallX: 276.0, centerZ: -222.0, facing -X)
  { cx: 274.4, cz: -225.2, halfW: 0.28, halfD: 0.28, rotY: 0 },
  { cx: 274.4, cz: -218.8, halfW: 0.28, halfD: 0.28, rotY: 0 },
  // Bayview Sky Lounge & Boutique (wallX: -38.0, centerZ: -605.0, facing +X)
  { cx: -36.4, cz: -608.2, halfW: 0.28, halfD: 0.28, rotY: 0 },
  { cx: -36.4, cz: -601.8, halfW: 0.28, halfD: 0.28, rotY: 0 },
  // The Emerald Royale Casino (wallX: 486.0, centerZ: -200.0, facing -X)
  { cx: 484.4, cz: -203.2, halfW: 0.28, halfD: 0.28, rotY: 0 },
  { cx: 484.4, cz: -196.8, halfW: 0.28, halfD: 0.28, rotY: 0 },
  // Sol Coast Metro Precinct (wallX: -218.0, centerZ: -155.0, facing +X): door bollards, bench, bike rack
  { cx: -215.8, cz: -152.7, halfW: 0.16, halfD: 0.16, rotY: 0 },
  { cx: -215.8, cz: -157.3, halfW: 0.16, halfD: 0.16, rotY: 0 },
  { cx: -216.1, cz: -159.4, halfW: 0.95, halfD: 0.32, rotY: Math.PI * 0.5 },
  { cx: -216.1, cz: -150.6, halfW: 0.8, halfD: 0.25, rotY: Math.PI * 0.5 },
  // Biscayne Coastal Medical Center (wallX: -218.0, centerZ: -65.0, facing +X)
  { cx: -216.4, cz: -68.2, halfW: 0.28, halfD: 0.28, rotY: 0 },
  { cx: -216.4, cz: -61.8, halfW: 0.28, halfD: 0.28, rotY: 0 },
  // Sol Beach Iron & Surf Club (wallX: 122.0, centerZ: 115.0, facing +X)
  { cx: 123.6, cz: 111.8, halfW: 0.28, halfD: 0.28, rotY: 0 },
  { cx: 123.6, cz: 118.2, halfW: 0.28, halfD: 0.28, rotY: 0 },
  // Starlight Sound & Cinema Studio (wallX: 276.0, centerZ: -405.0, facing -X)
  { cx: 274.4, cz: -408.2, halfW: 0.28, halfD: 0.28, rotY: 0 },
  { cx: 274.4, cz: -401.8, halfW: 0.28, halfD: 0.28, rotY: 0 },
  // Sol Airfield Private Hangar Lounge (wallX: -812.0, centerZ: -380.0, facing -X)
  { cx: -813.6, cz: -383.2, halfW: 0.28, halfD: 0.28, rotY: 0 },
  { cx: -813.6, cz: -376.8, halfW: 0.28, halfD: 0.28, rotY: 0 },
  // Port Sol Maritime Exchange (wallX: -548.0, centerZ: 224.0, facing -X)
  { cx: -549.6, cz: 220.8, halfW: 0.28, halfD: 0.28, rotY: 0 },
  { cx: -549.6, cz: 227.2, halfW: 0.28, halfD: 0.28, rotY: 0 },
  // Sunset Ridge Observatory (wallX: -486.0, centerZ: -335.0, facing +X)
  { cx: -484.4, cz: -338.2, halfW: 0.28, halfD: 0.28, rotY: 0 },
  { cx: -484.4, cz: -331.8, halfW: 0.28, halfD: 0.28, rotY: 0 },
  // Grove Botanical Conservatory (wallX: -396.0, centerZ: -65.0, facing +X)
  { cx: -394.4, cz: -68.2, halfW: 0.28, halfD: 0.28, rotY: 0 },
  { cx: -394.4, cz: -61.8, halfW: 0.28, halfD: 0.28, rotY: 0 },
  // Highlands Motorsport & Fight Club (wallX: 54.0, centerZ: -515.0, facing +X)
  { cx: 55.6, cz: -518.2, halfW: 0.28, halfD: 0.28, rotY: 0 },
  { cx: 55.6, cz: -511.8, halfW: 0.28, halfD: 0.28, rotY: 0 },
  // Pelican Reef Lighthouse Lounge (wallX: 486.0, centerZ: -380.0, facing -X)
  { cx: 484.4, cz: -383.2, halfW: 0.28, halfD: 0.28, rotY: 0 },
  { cx: 484.4, cz: -376.8, halfW: 0.28, halfD: 0.28, rotY: 0 },
];

export function createCityBlueprint(): CityBlueprint {
  const rng = createRng(3052026);
  const roads: RoadSegment[] = [];
  const buildings: BuildingSpec[] = [];
  const colliders: AABB[] = [];
  const propObbs: OBB2D[] = [];
  const palms: PalmSpec[] = [];
  const streetLights: StreetLightSpec[] = [];
  const yachts: YachtSpec[] = [];
  const beachProps: BeachPropSpec[] = [];
  const benches: OutdoorBenchSpec[] = [];
  const planters: OutdoorPlanterSpec[] = [];
  const sidewalkCafes: OutdoorCafeSetSpec[] = [];
  const hydrants: OutdoorHydrantSpec[] = [];
  const loungers: OutdoorLoungerSpec[] = [];
  const bollards: OutdoorBollardSpec[] = [];
  const trafficSignals: OutdoorTrafficSignalSpec[] = [];
  const streetSigns: OutdoorStreetSignSpec[] = [];
  const billboards: OutdoorBillboardSpec[] = [];
  const marquees: OutdoorMarqueeSpec[] = [];
  const terracePatios: OutdoorTerracePatioSpec[] = [];
  const bikeRacks: OutdoorBikeRackSpec[] = [];
  const busShelters: OutdoorBusShelterSpec[] = [];
  const parkingMeters: OutdoorParkingMeterSpec[] = [];
  const trashBins: OutdoorTrashBinSpec[] = [];
  const parkingBays: StreetParkingBaySpec[] = [];
  const bikeLanes: BikeLaneSegmentSpec[] = [];

  // 1. Road network segments (expanded 11x11 coastal metropolis grid + twin causeways + Starlight Key + Port Sol!)
  for (const ax of AVENUE_XS) {
    if (ax === EXPRESSWAY.centerX) {
      // Biscayne Expressway: downtown avenue stays 2-lane to the north edge
      // of downtown, then widens to a divided 8-lane highway running north.
      roads.push({ x1: ax, z1: EXPRESSWAY.startZ, x2: ax, z2: 160, width: ROAD_WIDTH });
      roads.push({ x1: ax, z1: -740, x2: ax, z2: EXPRESSWAY.startZ, width: EXPRESSWAY.width });
    } else {
      roads.push({ x1: ax, z1: -740, x2: ax, z2: 160, width: ROAD_WIDTH });
    }
  }
  // Expressway continues at grade across the north plains rim into the town.
  roads.push({ x1: EXPRESSWAY.centerX, z1: -740, x2: EXPRESSWAY.centerX, z2: TOWN.boulevardZ, width: EXPRESSWAY.width });
  // Suburban town streets: boulevard + gated-estate loop + trailer-park gravel grid.
  roads.push(...TOWN_ROADS, ...ARENA_ROADS);
  for (const sz of STREET_ZS) {
    roads.push({ x1: -740, z1: sz, x2: 140, z2: sz, width: ROAD_WIDTH });
  }
  // Port Sol Cargo Terminal: ONE central gate road (x=-470) from Marina Blvd
  // to the quay connector, threading between the yard blocks & warehouses.
  // (The old twin verticals at x=-560/-380 ran straight through the stacks.)
  roads.push({ x1: -470, z1: 160, x2: -470, z2: 258, width: 15 });
  roads.push({ x1: -560, z1: 258, x2: -380, z2: 258, width: 15 });

  // Port Sol solid colliders (cityBuilder 5c visuals): container blocks you
  // cannot run/walk through, warehouses, rail wagons, chassis pool, STS
  // crane legs, gate booth, floodlight masts and perimeter fences.
  for (const r of PORT_YARD_BLOCK_RECTS) {
    colliders.push({ minX: r.minX, maxX: r.maxX, minZ: r.minZ, maxZ: r.maxZ, minY: 0, maxY: 16 });
  }
  for (const rx of [-570, -556, -520]) {
    colliders.push({ minX: rx - 6.3, maxX: rx + 6.3, minZ: 217.3, maxZ: 219.9, minY: 0, maxY: 6 });
  }
  colliders.push(
    { minX: -578, maxX: -515, minZ: 202, maxZ: 216, minY: 0, maxY: 9 },
    { minX: -400, maxX: -345, minZ: 202, maxZ: 216, minY: 0, maxY: 9 },
  );
  for (const wx of [-545, -505, -390]) {
    colliders.push({ minX: wx - 6.7, maxX: wx + 6.7, minZ: 195.5, maxZ: 198.5, minY: 0, maxY: 3.4 });
  }
  for (const tx of [-565, -485, -405]) {
    colliders.push({ minX: tx - 6.3, maxX: tx + 6.3, minZ: 268.6, maxZ: 271.4, minY: 0, maxY: 8 });
  }
  for (const spot of PORT_CHASSIS_POOL) {
    colliders.push({ minX: spot.x - 1.5, maxX: spot.x + 1.5, minZ: spot.z - 6.4, maxZ: spot.z + 6.4, minY: 0, maxY: 4.2 });
  }
  for (const craneX of [-540, -470, -400]) {
    for (const sx of [-7.8, 7.8]) {
      for (const sz of [-6, 6]) {
        colliders.push({
          minX: craneX + sx - 0.85, maxX: craneX + sx + 0.85,
          minZ: 282 + sz - 0.95, maxZ: 282 + sz + 0.95, minY: 0, maxY: 26,
        });
      }
    }
  }
  colliders.push(
    { minX: -353.8, maxX: -350.2, minZ: 233.2, maxZ: 236.8, minY: 0, maxY: 3.4 },
  );
  for (const [mx, mz] of [[-608, 240], [-352, 240], [-480, 207], [-480, 266]] as const) {
    colliders.push({ minX: mx - 0.45, maxX: mx + 0.45, minZ: mz - 0.45, maxZ: mz + 0.45, minY: 0, maxY: 17 });
  }
  colliders.push(
    { minX: -617.4, maxX: -616.6, minZ: 196, maxZ: 286, minY: 0, maxY: 2.6 },
    { minX: -343.4, maxX: -342.6, minZ: 196, maxZ: 286, minY: 0, maxY: 2.6 },
  );

  // Sol Coast Arena, its garage and car parks (north plains, see arenaSite.ts).
  {
    const h = ARENA_HALL;
    const collider: AABB = { minX: h.minX, maxX: h.maxX, minZ: h.minZ, maxZ: h.maxZ, minY: 0, maxY: h.height };
    buildings.push({
      id: 'sol-arena', x: ARENA_CENTRE.x, z: ARENA_CENTRE.z, width: h.maxX - h.minX, depth: h.maxZ - h.minZ, height: h.height,
      baseY: ARENA_GROUND, style: 'stadium', wallColor: 0xf4efe4, accentColor: 0x1f9fb0, neonColor: 0xff5ca8, collider,
    });
    colliders.push(collider, ...ARENA_COLLIDERS);
  }

  // Biscayne Expressway + suburban town colliders (north plains):
  // median barrier + sound walls (gapped at cross streets), gated-estates
  // perimeter wall (gate gap at x=-200), trailer-park chain-link fence
  // (entrance gap at x=-260, frontage gaps where park streets meet highway),
  // guardhouse, mansions, trailers, trailer-park office.
  {
    for (const [z1, z2] of EXPRESSWAY_MEDIANS) {
      colliders.push({ minX: -201, maxX: -199, minZ: z1, maxZ: z2, minY: -0.5, maxY: 1.1 });
      // Sound walls only along the in-city stretch.
      if (z1 > -740) {
        colliders.push({ minX: -220.5, maxX: -218.5, minZ: z1, maxZ: z2, minY: -0.5, maxY: 3.2 });
        colliders.push({ minX: -181.5, maxX: -179.5, minZ: z1, maxZ: z2, minY: -0.5, maxY: 3.2 });
      }
    }
    const ER = TOWN.estatesRect;
    const wallY = { minY: -0.5, maxY: 2.6 };
    colliders.push(
      { minX: ER.minX, maxX: TOWN.estatesGateX - 14, minZ: ER.maxZ - 0.6, maxZ: ER.maxZ + 0.6, ...wallY },
      { minX: TOWN.estatesGateX + 14, maxX: ER.maxX, minZ: ER.maxZ - 0.6, maxZ: ER.maxZ + 0.6, ...wallY },
      { minX: ER.minX, maxX: ER.maxX, minZ: ER.minZ - 0.6, maxZ: ER.minZ + 0.6, ...wallY },
      { minX: ER.minX - 0.6, maxX: ER.minX + 0.6, minZ: ER.minZ, maxZ: ER.maxZ, ...wallY },
      { minX: ER.maxX - 0.6, maxX: ER.maxX + 0.6, minZ: ER.minZ, maxZ: ER.maxZ, ...wallY },
    );
    const TR = TOWN.trailerRect;
    const fenceY = { minY: -0.5, maxY: 2.2 };
    // North/south fences stop at the highway corridor (x -226..-174 stays open —
    // the expressway itself must never be fenced across).
    colliders.push(
      { minX: TR.minX, maxX: TOWN.trailerGateX - 12, minZ: TR.minZ - 0.5, maxZ: TR.minZ + 0.5, ...fenceY },
      { minX: TOWN.trailerGateX + 12, maxX: -226.5, minZ: TR.minZ - 0.5, maxZ: TR.minZ + 0.5, ...fenceY },
      { minX: -173.5, maxX: TR.maxX, minZ: TR.minZ - 0.5, maxZ: TR.minZ + 0.5, ...fenceY },
      { minX: TR.minX, maxX: -226.5, minZ: TR.maxZ - 0.5, maxZ: TR.maxZ + 0.5, ...fenceY },
      { minX: -173.5, maxX: TR.maxX, minZ: TR.maxZ - 0.5, maxZ: TR.maxZ + 0.5, ...fenceY },
      { minX: TR.minX - 0.5, maxX: TR.minX + 0.5, minZ: TR.minZ, maxZ: TR.maxZ, ...fenceY },
      { minX: TR.maxX - 0.5, maxX: TR.maxX + 0.5, minZ: TR.minZ, maxZ: TR.maxZ, ...fenceY },
    );
    // Chain-link fences separating the park sections from the highway corridor
    // (gaps where the park's E-W streets cross to the frontage).
    const hwyFenceSegs: Array<[number, number]> = [
      [TR.minZ, -1036], [-1024, -991], [-979, TR.maxZ],
    ];
    for (const [fz1, fz2] of hwyFenceSegs) {
      colliders.push({ minX: -226.5, maxX: -225.5, minZ: fz1, maxZ: fz2, ...fenceY });
      colliders.push({ minX: -174.5, maxX: -173.5, minZ: fz1, maxZ: fz2, ...fenceY });
    }
    // Gate guardhouse (east of the estates gate drive)
    colliders.push({ minX: -188, maxX: -180, minZ: -1108, maxZ: -1100, minY: -0.5, maxY: 3.6 });

    const solidBox = (cx: number, cz: number, hw: number, hd: number, maxY: number): void => {
      colliders.push({ minX: cx - hw, maxX: cx + hw, minZ: cz - hd, maxZ: cz + hd, minY: -0.5, maxY });
    };

    // Mansions are hollow, walkable houses: colliders follow the segmented
    // shell + partition walls and furniture footprints from ESTATE_HOUSES
    // (single source shared with visuals). Front/garage door leaves get their
    // own toggleable colliders; porch steps are visual-only (low, walkable).
    ESTATE_DOORS.length = 0;
    const NO_COLLIDER_FURNITURE = new Set(['rug', 'chandelier', 'floorLamp', 'tv']);
    ESTATE_LOTS.forEach((lot, lotIndex) => {
      const f = lot.facing;
      const blocks = ESTATE_VARIANT_BLOCKS[lot.variant];
      const [main, , gar] = blocks;
      const house = ESTATE_HOUSES[lotIndex];
      const pushLocalBox = (b: EstateLocalBox) => {
        // Header segments above door/window openings sit over head height and
        // must not block walking through the opening (2D collision ignores Y)
        if (b.y0 >= 2.4) return;
        const c = estateLocalToWorld(lot, b.x, b.z);
        colliders.push({
          minX: c.x - b.w / 2, maxX: c.x + b.w / 2,
          minZ: c.z - b.d / 2, maxZ: c.z + b.d / 2,
          minY: -0.5, maxY: b.y1 + 1,
        });
      };
      for (const b of house.shellBoxes) pushLocalBox(b);
      for (const b of house.partitionBoxes) pushLocalBox(b);
      for (const fu of house.furniture) {
        if (NO_COLLIDER_FURNITURE.has(fu.kind)) continue;
        const c = estateLocalToWorld(lot, fu.x, fu.z);
        colliders.push({
          minX: c.x - fu.w / 2, maxX: c.x + fu.w / 2,
          minZ: c.z - fu.d / 2, maxZ: c.z + fu.d / 2,
          minY: -0.5, maxY: 3,
        });
      }
      for (const door of house.doors) {
        const c = estateLocalToWorld(lot, door.cx, door.cz);
        const leaf: AABB = {
          minX: c.x - door.w / 2, maxX: c.x + door.w / 2,
          minZ: c.z - 0.14, maxZ: c.z + 0.14,
          minY: -0.5, maxY: 3.2,
        };
        colliders.push(leaf);
        const trig = estateLocalToWorld(lot, door.cx, door.cz + (door.kind === 'front' ? 1.7 : door.kind === 'back' ? -1.15 : 2.0));
        ESTATE_DOORS.push({
          id: door.id,
          lotIndex,
          kind: door.kind,
          label: `${house.address} ${door.label}`,
          triggerX: trig.x,
          triggerZ: trig.z,
          collider: leaf,
          closed: { ...leaf },
        });
      }
      // Wall AC unit protruding from the main block's west wall (local -X).
      solidBox(lot.x + f * (-main.w / 2 - 0.35), lot.z + f * (main.z + (lot.variant === 2 ? 2 : 3.8)), 0.32, 0.7, 2.0);
      // Pool coping at the back of the lot.
      if (lot.hasPool) {
        solidBox(lot.x + f * (main.x - 2), lot.z + f * (main.z - main.d / 2 - 5.2), 6.1, 3.3, 0.6);
      }
      // Front hedge segments (gaps at walkway + driveway) and side hedges.
      const hedgeSegs: Array<[number, number]> = [
        [-23, main.x - 1.9],
        [main.x + 1.9, gar.x - 4.2],
        [gar.x + 4.2, 23],
      ];
      for (const [a, b] of hedgeSegs) {
        const wx1 = lot.x + f * a;
        const wx2 = lot.x + f * b;
        solidBox((wx1 + wx2) / 2, lot.z + f * 16.5, Math.abs(wx2 - wx1) / 2, 0.65, 1.1);
      }
      for (const sx of [-22.5, 22.5]) {
        solidBox(lot.x + sx, lot.z + f * 2, 0.65, 15.1, 1.1);
      }
    });

    // Trailers: body, hitch, porch/carport, shed, propane, AC, clothesline, bin.
    for (const lot of TRAILER_LOTS) {
      const f = lot.facing;
      const L = lot.doubleWide ? 15 : 11;
      const W = lot.doubleWide ? 5.2 : 3.4;
      solidBox(lot.x, lot.z, L / 2 + 0.1, W / 2 + 0.1, 3.2); // body
      solidBox(lot.x + f * (-L / 2 - 0.95), lot.z, 1.15, 1.05, 1.0); // hitch A-frame + coupler
      const carport = lot.seed % 3 === 0;
      const frontExtent = carport ? W / 2 + 4.8 : W / 2 + 2.25;
      const doorWorldX = lot.x + f * (L / 2 - 3.6);
      solidBox(
        doorWorldX,
        lot.z + (f * (W / 2 - 0.2 + frontExtent)) / 2,
        carport ? 3.7 : 1.5,
        (frontExtent - (W / 2 - 0.2)) / 2,
        2.8,
      ); // porch + steps, or carport on posts
      if (lot.seed % 4 === 1) solidBox(lot.x - f * (L / 2 - 2), lot.z - f * (W / 2 + 2.2), 1.3, 1.1, 2.5); // storage shed
      if (lot.seed % 3 === 0) solidBox(lot.x + f * (-L / 2 + 1.2), lot.z + f * (-W / 2 - 0.85), 0.5, 0.5, 1.8); // propane tank
      solidBox(lot.x + f * (L / 2 - 1.6), lot.z + f * (-W / 2 - 0.25), 0.65, 0.4, 2.1); // wall AC unit
      if (lot.seed % 4 === 0) {
        for (const px of [-3.4, 3.4]) solidBox(lot.x + f * px, lot.z + f * (-W / 2 - 3.2), 0.2, 0.2, 2.0); // clothesline posts
      }
      if (lot.seed % 2 === 1) solidBox(lot.x + f * (L / 2 - 5.3), lot.z + f * (W / 2 + 1.1), 0.42, 0.42, 1.0); // trash bin
    }

    // Trailer-park office (rotated 90° in the builder: 6m wide x 10m deep).
    solidBox(-285, -1052, 3.1, 5.1, 3.6);
    // Marlowe's dealing table beside the office front (FENCE_SPEC stands east of it).
    solidBox(-280.3, -1052, 0.55, 1.0, 1.0);
    // Gate pillars + raised barrier-arm post (the arm is up; both are solid).
    for (const px of [TOWN.estatesGateX - 15, TOWN.estatesGateX + 15]) solidBox(px, ER.maxZ, 0.85, 0.85, 6.0);
    solidBox(-207.5, ER.maxZ - 1.5, 0.4, 0.4, 1.3);
    // Retention pond waterline in the north green belt.
    solidBox(TOWN.pond.x, TOWN.pond.z, TOWN.pond.hw, TOWN.pond.hd, 0.45);
    // South-strip solid objects in the trailer park.
    for (let i = 0; i < 5; i++) solidBox(-465 + i * 17 + 0.8, -944, 4.65, 1.3, 3.1); // camper vans
    for (let bi = 0; bi < 3; bi++) solidBox(-352 + bi * 21 + 0.6, -941, 3.8, 1.2, 2.2); // boats on trailers
    for (const [ox, oz] of [[-3.2, -2.4], [3.2, -2.4], [-3.2, 2.4], [3.2, 2.4]] as const) {
      solidBox(-45 + ox, -947 + oz, 0.18, 0.18, 2.7); // pavilion posts
    }
    solidBox(-46.7, -947, 1.0, 0.9, 1.1); // pavilion picnic tables
    solidBox(-43.3, -946.4, 1.0, 0.9, 1.1);
    solidBox(-508.5, -948, 0.18, 0.18, 3.9); // basketball pole
    for (const [dx, dz] of [[-444, -990], [-316, -990], [-244, -1024], [64, -990]] as const) {
      solidBox(dx, dz, 1.25, 0.7, 1.6); // dumpsters
    }
    solidBox(-269, -1059, 1.85, 0.45, 2.3); // mailbox kiosk
    solidBox(-478, -952, 0.16, 0.16, 2.5); // swing frame legs
    solidBox(-472, -952, 0.16, 0.16, 2.5);
    solidBox(-468, -950, 0.55, 1.7, 1.8); // slide
    for (const [poleZ, step] of [[-979.5, 42], [-1036.5, 56]] as const) {
      for (let x = -505; x <= 105; x += step) {
        if (Math.abs(x + 200) < 24) continue;
        if ([-450, -310, 10, 70].some((sx) => Math.abs(x - sx) < 7)) continue;
        solidBox(x, poleZ, 0.16, 0.16, 6.4); // utility poles along the park streets
      }
    }
  }

  // Sol Coast International Airport Landside Terminal Boulevard (Arrivals / Departures Drop-Off Loop off Palmetto Expwy — keeps city traffic strictly LANDSIDE!)
  roads.push({ x1: -740, z1: AIRFIELD_LAYOUT.terminalRoadMinZ, x2: AIRFIELD_LAYOUT.terminalRoadX, z2: AIRFIELD_LAYOUT.terminalRoadMinZ, width: 15 });
  roads.push({ x1: -740, z1: AIRFIELD_LAYOUT.terminalRoadMaxZ, x2: AIRFIELD_LAYOUT.terminalRoadX, z2: AIRFIELD_LAYOUT.terminalRoadMaxZ, width: 15 });
  roads.push({
    x1: AIRFIELD_LAYOUT.terminalRoadX,
    z1: AIRFIELD_LAYOUT.terminalRoadMinZ,
    x2: AIRFIELD_LAYOUT.terminalRoadX,
    z2: AIRFIELD_LAYOUT.terminalRoadMaxZ,
    width: 15,
  });

  // Key Sol Causeway bridge & perimeter loop
  roads.push({ x1: 140, z1: -200, x2: 262, z2: -200, width: ROAD_WIDTH, isBridge: true });
  roads.push({ x1: 262, z1: -255, x2: 338, z2: -255, width: 13 });
  roads.push({ x1: 262, z1: -145, x2: 338, z2: -145, width: 13 });
  roads.push({ x1: 262, z1: -255, x2: 262, z2: -145, width: 13 });
  roads.push({ x1: 338, z1: -255, x2: 338, z2: -145, width: 13 });

  // Emerald Causeway bridge & Emerald Cay casino island loop
  roads.push({ x1: 338, z1: -200, x2: 472, z2: -200, width: ROAD_WIDTH, isBridge: true });
  roads.push({ x1: 472, z1: -256, x2: 596, z2: -256, width: 13 });
  roads.push({ x1: 472, z1: -144, x2: 596, z2: -144, width: 13 });
  roads.push({ x1: 472, z1: -256, x2: 472, z2: -144, width: 13 });
  roads.push({ x1: 596, z1: -256, x2: 596, z2: -144, width: 13 });

  // North Bay Causeway bridge, Island Link Bridge & Starlight Key perimeter loop
  roads.push({ x1: 140, z1: -380, x2: 262, z2: -380, width: ROAD_WIDTH, isBridge: true });
  roads.push({ x1: 338, z1: -255, x2: 338, z2: -328, width: 14, isBridge: true });
  roads.push({ x1: 262, z1: -440, x2: 390, z2: -440, width: 13 });
  roads.push({ x1: 262, z1: -328, x2: 390, z2: -328, width: 13 });
  roads.push({ x1: 262, z1: -440, x2: 262, z2: -328, width: 13 });
  roads.push({ x1: 390, z1: -440, x2: 390, z2: -328, width: 13 });

  // Pelican Causeway bridge, Pelican-Emerald Bridge & Pelican Reef Lighthouse perimeter loop
  roads.push({ x1: 390, z1: -380, x2: 472, z2: -380, width: ROAD_WIDTH, isBridge: true });
  roads.push({ x1: 534, z1: -328, x2: 534, z2: -256, width: 14, isBridge: true });
  roads.push({ x1: 472, z1: -440, x2: 596, z2: -440, width: 13 });
  roads.push({ x1: 472, z1: -328, x2: 596, z2: -328, width: 13 });
  roads.push({ x1: 472, z1: -440, x2: 472, z2: -328, width: 13 });
  roads.push({ x1: 596, z1: -440, x2: 596, z2: -328, width: 13 });

  // 2. City block buildings (36 blocks spanning 11 distinct districts & 9 architectural styles!)
  const margin = ROAD_WIDTH * 0.5 + SIDEWALK_WIDTH + 3; // 15m from road center
  let buildingIdx = 0;

  for (let bx = 0; bx < AVENUE_XS.length - 1; bx++) {
    for (let bz = 0; bz < STREET_ZS.length - 1; bz++) {
      const minX = AVENUE_XS[bx] + margin;
      const maxX = AVENUE_XS[bx + 1] - margin;
      const minZ = STREET_ZS[bz] + margin;
      const maxZ = STREET_ZS[bz + 1] - margin;
      const centerX = (minX + maxX) * 0.5;
      const centerZ = (minZ + maxZ) * 0.5;

      // Landmark Open Park 1: Palm Plaza Central Park (-20..70, -20..70)
      if (AVENUE_XS[bx] === -20 && STREET_ZS[bz] === -20) {
        colliders.push({
          minX: centerX - 6.5,
          maxX: centerX + 6.5,
          minZ: centerZ - 6.5,
          maxZ: centerZ + 6.5,
          minY: 0,
          maxY: 4,
        });
        for (let i = 0; i < 12; i++) {
          // Those on the axes step aside, off the paths.
          const angle = (i / 12) * Math.PI * 2 + (i % 3 ? 0 : 0.17);
          const r = 21 + (i % 2) * 4;
          palms.push({
            x: centerX + Math.cos(angle) * r,
            y: SIDEWALK_HEIGHT,
            z: centerZ + Math.sin(angle) * r,
            height: 8.5 + rng() * 3.5,
            leanX: (rng() - 0.5) * 0.14,
            leanZ: (rng() - 0.5) * 0.14,
            seed: rng() * 100,
          });
        }
        continue;
      }

      // Landmark Open Park 2: Coral Park & Outdoor Basketball Courts (-380..-290, -20..70)
      if (AVENUE_XS[bx] === -380 && STREET_ZS[bz] === -20) {
        // Spanish Courtyard Terracotta & Talavera Fountain on East lawn beside basketball court (-314, 25)
        colliders.push({
          minX: -315.8,
          maxX: -312.2,
          minZ: 23.2,
          maxZ: 26.8,
          minY: 0,
          maxY: 2.5,
        });
        for (let i = 0; i < 10; i++) {
          const angle = (i / 10) * Math.PI * 2 + (i % 5 ? 0 : 0.42);
          const r = 26;
          palms.push({
            x: centerX + Math.cos(angle) * r,
            y: SIDEWALK_HEIGHT,
            z: centerZ + Math.sin(angle) * r,
            height: 8.5 + rng() * 3.0,
            leanX: (rng() - 0.5) * 0.12,
            leanZ: (rng() - 0.5) * 0.12,
            seed: rng() * 100,
          });
        }
        continue;
      }

      // Palm Grove lofts: four mural warehouses round a crossing of two lanes (-380..-290, -290..-200)
      if (AVENUE_XS[bx] === -380 && STREET_ZS[bz] === -290) {
        for (const [i, [sx, sz, h, wall, accent]] of ([[-1, -1, 9, 0xe8c7a0, 0xff6b4a], [1, -1, 7.5, 0xbfd8d2, 0xf2b233], [-1, 1, 7.5, 0xf0dfc4, 0x2fa79f], [1, 1, 10.5, 0xd9a08a, 0x3a4bd8]] as const).entries()) {
          const x = centerX + sx * 14.5, z = centerZ + sz * 14.5;
          const collider: AABB = { minX: x - 12, maxX: x + 12, minZ: z - 12, maxZ: z + 12, minY: 0, maxY: h };
          buildings.push({ id: `grove-loft-${i + 1}`, x, z, width: 24, depth: 24, height: h, baseY: SIDEWALK_HEIGHT, style: 'warehouse-mural', wallColor: wall, accentColor: accent, collider });
          colliders.push(collider);
        }
        continue;
      }

      // Landmark Open Park 3: Grove Botanical Park (-560..-470, -110..-20) in Coconut Grove
      if (AVENUE_XS[bx] === -560 && STREET_ZS[bz] === -110) {
        for (let i = 0; i < 12; i++) {
          const angle = (i / 12) * Math.PI * 2;
          const r = 22 + (i % 2) * 5;
          const px = centerX + Math.cos(angle) * r;
          const pz = centerZ + Math.sin(angle) * r;
          palms.push({
            x: px,
            y: getGroundHeight(px, pz),
            z: pz,
            height: 9.0 + rng() * 3.5,
            leanX: (rng() - 0.5) * 0.14,
            leanZ: (rng() - 0.5) * 0.14,
            seed: rng() * 100,
          });
        }
        continue;
      }

      // Landmark Open Park 4: Bayview Observatory Park (-200..-110, -740..-650) in Bayview Heights
      if (AVENUE_XS[bx] === -200 && STREET_ZS[bz] === -740) {
        for (let i = 0; i < 10; i++) {
          const angle = (i / 10) * Math.PI * 2;
          const r = 24;
          const px = centerX + Math.cos(angle) * r;
          const pz = centerZ + Math.sin(angle) * r;
          palms.push({
            x: px,
            y: getGroundHeight(px, pz),
            z: pz,
            height: 9.5 + rng() * 3.0,
            leanX: (rng() - 0.5) * 0.12,
            leanZ: (rng() - 0.5) * 0.12,
            seed: rng() * 100,
          });
        }
        continue;
      }

      // Landmark Open Plaza 5: Everglade Stunt & Drift Plaza (-740..-650, -290..-200)
      if (AVENUE_XS[bx] === -740 && STREET_ZS[bz] === -290) {
        continue;
      }

      // Biscayne Expressway reservation: blocks flanking Avenue -200 north of
      // downtown carry sound walls + landscaped lots instead of buildings.
      if ((AVENUE_XS[bx] === -290 || AVENUE_XS[bx] === -200) && centerZ < EXPRESSWAY.startZ) {
        continue;
      }

      // Determine neighborhood architectural style cleanly by world coordinates across all 14 districts!
      let style: BuildingStyle;
      if (centerZ < -380) {
        if (centerX < -380) {
          style = rng() < 0.6 ? 'villa' : 'mediterranean'; // Sunset Hills panoramic hillside estates
        } else if (centerX >= -110) {
          style = 'resort-tower'; // North Bay Highlands coastal ridge resort towers
        } else {
          style = rng() < 0.55 ? 'mediterranean' : 'warehouse-mural'; // North Wynwood hillside lofts
        }
      } else if (centerX < -380) {
        style = centerZ < -200 ? (rng() < 0.55 ? 'villa' : 'mediterranean') : 'mediterranean'; // Sunset Hills & Coconut Grove
      } else if (centerZ < -200) {
        if (centerX >= -20) {
          style = 'resort-tower'; // North Beach oceanfront wave-balcony condos
        } else if (centerX >= -290) {
          style = 'warehouse-mural'; // Wynwood Arts mural warehouses & galleries
        } else {
          style = 'mediterranean'; // Northwest Coral Heights
        }
      } else if (centerX < -200) {
        style = 'mediterranean'; // Coral Heights / Little Havana terracotta plazas
      } else if (centerX < -110) {
        style = 'skyscraper'; // Downtown Biscayne glass financial skyline
      } else if (centerX < -20) {
        style = rng() < 0.65 ? 'skyscraper' : 'neon-club';
      } else if (centerX < 70) {
        style = 'neon-club'; // Neon Strip Midtown
      } else {
        style = 'art-deco'; // Iconic Ocean Drive Pastel Art Deco
      }

      // Varied urban block subdivisions so blocks aren't repetitive 2x2 grids!
      const bigLot = rng() < 0.12;
      const cols = bigLot
        ? 1
        : style === 'skyscraper' && rng() < 0.45
          ? 1
          : style === 'resort-tower' && rng() < 0.5
            ? 1
            : style === 'warehouse-mural' && rng() < 0.4
              ? 1
              : 2;
      const rows = bigLot || (style === 'resort-tower' && cols === 1) ? 1 : 2;
      const gap = 4 + rng() * 5;
      const cellW = (maxX - minX - gap * (cols - 1)) / cols;
      const cellD = (maxZ - minZ - gap * (rows - 1)) / rows;

      for (let cx = 0; cx < cols; cx++) {
        for (let cz = 0; cz < rows; cz++) {
          const w = cellW * (0.76 + rng() * 0.18);
          const d = cellD * (0.76 + rng() * 0.18);
          const slackX = (cellW - w) * 0.5;
          const slackZ = (cellD - d) * 0.5;
          const x = minX + cx * (cellW + gap) + cellW * 0.5 + (rng() - 0.5) * slackX;
          const z = minZ + cz * (cellD + gap) + cellD * 0.5 + (rng() - 0.5) * slackZ;

          let height: number;
          let wallColor: number;
          let accentColor: number;
          let neonColor: number | undefined;
          let hasRoofSign = false;

          if (style === 'skyscraper') {
            // Miami-scale height tiers clustered near the Biscayne core
            // (Panorama Tower 265m/85st · One Thousand Museum 216m/62st · Paramount 213m/60st).
            const coreDist = Math.hypot(centerX + 160, centerZ + 110);
            const roll = rng();
            if (coreDist < 140 && roll < 0.35) height = 228 + rng() * 37;
            else if (coreDist < 230 && roll < 0.5) height = 168 + rng() * 58;
            else if (roll < 0.7) height = 108 + rng() * 62;
            else height = 52 + rng() * 52;
            wallColor = SKYSCRAPER_WALLS[Math.floor(rng() * SKYSCRAPER_WALLS.length)];
            accentColor = 0x5be3ff;
            neonColor = rng() < 0.7 ? NEON_COLORS[Math.floor(rng() * NEON_COLORS.length)] : undefined;
          } else if (style === 'resort-tower') {
            height = 28 + rng() * 34;
            wallColor = RESORT_WALLS[Math.floor(rng() * RESORT_WALLS.length)];
            accentColor = 0x2cf3ff;
            neonColor = rng() < 0.8 ? 0x2cf3ff : 0xff70a6;
          } else if (style === 'warehouse-mural') {
            height = 8.5 + rng() * 6.5;
            wallColor = MURAL_SEEDS[Math.floor(rng() * MURAL_SEEDS.length)];
            accentColor = NEON_COLORS[Math.floor(rng() * NEON_COLORS.length)];
            neonColor = rng() < 0.55 ? accentColor : undefined;
            hasRoofSign = rng() < 0.35;
          } else if (style === 'mediterranean') {
            height = 9.5 + rng() * 8.5;
            wallColor = MEDITERRANEAN_WALLS[Math.floor(rng() * MEDITERRANEAN_WALLS.length)];
            accentColor = TERRACOTTA_ROOFS[Math.floor(rng() * TERRACOTTA_ROOFS.length)];
            neonColor = undefined;
          } else if (style === 'neon-club') {
            height = 13 + rng() * 16;
            wallColor = rng() < 0.5 ? 0x26203b : 0x34234a;
            accentColor = NEON_COLORS[Math.floor(rng() * NEON_COLORS.length)];
            neonColor = accentColor;
            hasRoofSign = rng() < 0.6;
          } else {
            // Iconic Ocean Drive Pastel Art Deco boutique hotels
            height = 12 + rng() * 15;
            wallColor = ART_DECO_WALLS[Math.floor(rng() * ART_DECO_WALLS.length)];
            accentColor = ART_DECO_ACCENTS[Math.floor(rng() * ART_DECO_ACCENTS.length)];
            neonColor = NEON_COLORS[Math.floor(rng() * NEON_COLORS.length)];
            hasRoofSign = cx === cols - 1;
          }

          const baseY = getTerrainHeight(x, z) + SIDEWALK_HEIGHT;
          const collider: AABB = {
            minX: x - w * 0.5,
            maxX: x + w * 0.5,
            minZ: z - d * 0.5,
            maxZ: z + d * 0.5,
            minY: baseY - 2.0,
            maxY: baseY + height,
          };

          buildings.push({
            id: `b-${buildingIdx++}`,
            x,
            z,
            width: w,
            depth: d,
            height,
            baseY,
            style,
            wallColor,
            accentColor,
            neonColor,
            hasRoofSign,
            collider,
          });
          colliders.push(collider);
        }
      }
    }
  }

  // 2b. Replace procedural box buildings on all 9 mainland enterable venue blocks (after all block rng() calls complete
  //     so deterministic RNG state is 100% preserved) with the exact multi-wing world-space colliders of the
  //     unified inside/outside 3D venue buildings!
  const VENUE_HOST_BLOCKS = [
    { minX: 74, maxX: 135, minZ: -105, maxZ: -22 }, // Hotel Solaire block
    { minX: -15, maxX: 65, minZ: -105, maxZ: -22 }, // Club Neon block
    { minX: -285, maxX: -202, minZ: -35, maxZ: 65 }, // Café Habana block
    { minX: -195, maxX: -112, minZ: -285, maxZ: -202 }, // Wynwood Art Gallery block
    { minX: -646, maxX: -564, minZ: -196, maxZ: -114 }, // Sol Coast Customs Garage block
    { minX: -196, maxX: -114, minZ: -106, maxZ: -24 }, // Biscayne Reserve Bank block
    { minX: -106, maxX: -24, minZ: 74, maxZ: 156 }, // Marina Cove Yacht Club block
    { minX: -16, maxX: 66, minZ: -286, maxZ: -204 }, // Sunset Arcade & Vinyl Lounge block
    { minX: -106, maxX: -24, minZ: -646, maxZ: -564 }, // Bayview Sky Lounge & Boutique block
    { minX: -286, maxX: -204, minZ: -196, maxZ: -114 }, // Sol Coast Metro Precinct block
    { minX: -286, maxX: -204, minZ: -106, maxZ: -24 }, // Biscayne Coastal Medical Center block
    { minX: 74, maxX: 136, minZ: 74, maxZ: 156 }, // Sol Beach Iron & Surf Club block
    { minX: -556, maxX: -474, minZ: -376, maxZ: -294 }, // Sunset Ridge Observatory block
    { minX: -466, maxX: -384, minZ: -106, maxZ: -24 }, // Grove Botanical Conservatory block
    { minX: -16, maxX: 66, minZ: -556, maxZ: -474 }, // Highlands Motorsport & Fight Club block
  ];
  for (let i = buildings.length - 1; i >= 0; i--) {
    const b = buildings[i];
    const inHostBlock = VENUE_HOST_BLOCKS.some(
      (hb) => b.x >= hb.minX && b.x <= hb.maxX && b.z >= hb.minZ && b.z <= hb.maxZ,
    );
    if (inHostBlock) {
      const cIdx = colliders.indexOf(b.collider);
      if (cIdx !== -1) colliders.splice(cIdx, 1);
      buildings.splice(i, 1);
    }
  }
  // Snapshot surviving grid buildings so respray-garage lots only ever clear procedural boxes.
  const PROCEDURAL_BUILDING_IDS = new Set(buildings.map((b) => b.id));

  // Exact world-space building specs & multi-wing exterior wall footprint colliders for all 10 unified enterable buildings
  const hotelMainCol: AABB = { minX: 108.0, maxX: 124.0, minZ: -72.0, maxZ: -40.0, minY: 0, maxY: 16.0 };
  const clubMainCol: AABB = { minX: -1.8, maxX: 7.2, minZ: -52.4, maxZ: -44.4, minY: 0, maxY: 5.0 };
  const cafeMainCol: AABB = { minX: -272.9, maxX: -251.9, minZ: 0.4, maxZ: 16.4, minY: 0, maxY: 5.5 };
  const galleryMainCol: AABB = { minX: -183.6, maxX: -167.6, minZ: -239.4, maxZ: -217.4, minY: 0, maxY: 7.0 };
  const customsMainCol: AABB = { minX: -588.0, maxX: -578.0, minZ: -165.0, maxZ: -145.0, minY: 0, maxY: 6.2 };
  const bankMainCol: AABB = { minX: -140.0, maxX: -128.0, minZ: -76.0, maxZ: -54.0, minY: 0, maxY: 7.2 };
  const charterMainCol: AABB = { minX: -48.0, maxX: -38.0, minZ: 105.0, maxZ: 125.0, minY: 0, maxY: 5.8 };
  const arcadeMainCol: AABB = { minX: -2.0, maxX: 10.0, minZ: -256.0, maxZ: -234.0, minY: 0, maxY: 6.0 };
  const safehouseMainCol: AABB = { minX: 276.0, maxX: 286.0, minZ: -230.0, maxZ: -214.0, minY: KEY_SOL_BOUNDS.baseY, maxY: KEY_SOL_BOUNDS.baseY + 5.6 };
  const bayviewMainCol: AABB = { minX: -48.0, maxX: -38.0, minZ: -615.0, maxZ: -595.0, minY: 0, maxY: 6.8 };
  const casinoMainCol: AABB = { minX: 486.0, maxX: 498.0, minZ: -212.0, maxZ: -188.0, minY: EMERALD_CAY_BOUNDS.baseY, maxY: EMERALD_CAY_BOUNDS.baseY + 6.8 };
  const precinctMainCol: AABB = { minX: -228.0, maxX: -218.0, minZ: -165.0, maxZ: -145.0, minY: 0, maxY: 6.4 };
  const medicalMainCol: AABB = { minX: -228.0, maxX: -218.0, minZ: -75.0, maxZ: -55.0, minY: 0, maxY: 6.2 };
  const gymMainCol: AABB = { minX: 112.0, maxX: 122.0, minZ: 105.0, maxZ: 125.0, minY: 0, maxY: 5.8 };
  const studioMainCol: AABB = { minX: 276.0, maxX: 286.0, minZ: -415.0, maxZ: -395.0, minY: STARLIGHT_KEY_BOUNDS.baseY, maxY: STARLIGHT_KEY_BOUNDS.baseY + 6.2 };
  const hangarMainCol: AABB = { minX: -812.0, maxX: -802.0, minZ: -390.0, maxZ: -370.0, minY: AIRFIELD_BOUNDS.baseY, maxY: AIRFIELD_BOUNDS.baseY + 6.4 };
  // Sol Coast International Terminal (2-floor 124m x 64m walkable mega-terminal; storefront wallX = -786.0 facing +X!)
  const airportTerminalMainCol: AABB = {
    minX: -808.0,
    maxX: -786.0,
    minZ: -542.0,
    maxZ: -418.0,
    minY: AIRFIELD_BOUNDS.baseY,
    maxY: AIRFIELD_BOUNDS.baseY + 11.4,
  };
  const portExchangeMainCol: AABB = { minX: -548.0, maxX: -538.0, minZ: 214.0, maxZ: 234.0, minY: PORT_SOL_BOUNDS.baseY, maxY: PORT_SOL_BOUNDS.baseY + 6.4 };
  const observatoryMainCol: AABB = { minX: -496.0, maxX: -486.0, minZ: -345.0, maxZ: -325.0, minY: 0, maxY: 6.8 };
  const conservatoryMainCol: AABB = { minX: -406.0, maxX: -396.0, minZ: -75.0, maxZ: -55.0, minY: 0, maxY: 6.2 };
  const highlandsMainCol: AABB = { minX: 44.0, maxX: 54.0, minZ: -525.0, maxZ: -505.0, minY: 0, maxY: 6.4 };
  const pelicanMainCol: AABB = { minX: 486.0, maxX: 498.0, minZ: -392.0, maxZ: -368.0, minY: PELICAN_CAY_BOUNDS.baseY, maxY: PELICAN_CAY_BOUNDS.baseY + 7.2 };

  buildings.push(
    {
      id: 'b-108',
      x: 116.0,
      z: -56.0,
      width: 16.0,
      depth: 32.0,
      height: 15.0,
      baseY: SIDEWALK_HEIGHT,
      style: 'art-deco',
      wallColor: 0xfbf0e4,
      accentColor: 0xff6ca8,
      neonColor: 0x2cf3ff,
      hasRoofSign: true,
      collider: hotelMainCol,
    },
    {
      id: 'b-89',
      x: 13.7,
      z: -48.4,
      width: 31.0,
      depth: 24.0,
      height: 8.0,
      baseY: SIDEWALK_HEIGHT,
      style: 'neon-club',
      wallColor: 0x151224,
      accentColor: 0x2cf3ff,
      neonColor: 0xff2e93,
      hasRoofSign: true,
      collider: clubMainCol,
    },
    {
      id: 'b-30',
      x: -262.4,
      z: 8.4,
      width: 21.0,
      depth: 16.0,
      height: 5.0,
      baseY: SIDEWALK_HEIGHT,
      style: 'mediterranean',
      wallColor: 0xf3d7b4,
      accentColor: 0xc25435,
      collider: cafeMainCol,
    },
    {
      id: 'b-43',
      x: -175.6,
      z: -228.4,
      width: 16.0,
      depth: 22.0,
      height: 6.5,
      baseY: SIDEWALK_HEIGHT,
      style: 'warehouse-mural',
      wallColor: 0x110000,
      accentColor: 0xffcf5c,
      neonColor: 0x2cf3ff,
      hasRoofSign: true,
      collider: galleryMainCol,
    },
    {
      id: 'b-customs',
      x: -583.0,
      z: -155.0,
      width: 10.0,
      depth: 20.0,
      height: 6.0,
      baseY: SIDEWALK_HEIGHT,
      style: 'warehouse-mural',
      wallColor: 0x242a34,
      accentColor: 0xff8a3d,
      neonColor: 0x2cf3ff,
      hasRoofSign: true,
      collider: customsMainCol,
    },
    {
      id: 'b-bank',
      x: -134.0,
      z: -65.0,
      width: 12.0,
      depth: 22.0,
      height: 7.0,
      baseY: SIDEWALK_HEIGHT,
      style: 'art-deco',
      wallColor: 0xede8dc,
      accentColor: 0xd6a54b,
      neonColor: 0x46f7b4,
      hasRoofSign: true,
      collider: bankMainCol,
    },
    {
      id: 'b-charter',
      x: -43.0,
      z: 115.0,
      width: 10.0,
      depth: 20.0,
      height: 5.6,
      baseY: SIDEWALK_HEIGHT,
      style: 'mediterranean',
      wallColor: 0xf2f6fa,
      accentColor: 0x1ea8c6,
      neonColor: 0x2cf3ff,
      collider: charterMainCol,
    },
    {
      id: 'b-arcade',
      x: 4.0,
      z: -245.0,
      width: 12.0,
      depth: 22.0,
      height: 5.8,
      baseY: SIDEWALK_HEIGHT,
      style: 'neon-club',
      wallColor: 0x1b1533,
      accentColor: 0xff2e93,
      neonColor: 0xff2e93,
      hasRoofSign: true,
      collider: arcadeMainCol,
    },
    {
      id: 'b-safehouse',
      x: 281.0,
      z: -222.0,
      width: 10.0,
      depth: 16.0,
      height: 5.4,
      baseY: KEY_SOL_BOUNDS.baseY,
      style: 'villa',
      wallColor: 0xf8f4ec,
      accentColor: 0x3ce8f5,
      neonColor: 0x3ce8f5,
      collider: safehouseMainCol,
    },
    {
      id: 'b-bayview',
      x: -43.0,
      z: -605.0,
      width: 10.0,
      depth: 20.0,
      height: 6.6,
      baseY: SIDEWALK_HEIGHT,
      style: 'resort-tower',
      wallColor: 0xeef3f8,
      accentColor: 0xffcf5c,
      neonColor: 0xffcf5c,
      hasRoofSign: true,
      collider: bayviewMainCol,
    },
    {
      id: 'b-casino',
      x: 492.0,
      z: -200.0,
      width: 12.0,
      depth: 24.0,
      height: 6.6,
      baseY: EMERALD_CAY_BOUNDS.baseY,
      style: 'art-deco',
      wallColor: 0x0e2824,
      accentColor: 0x46f7b4,
      neonColor: 0x46f7b4,
      hasRoofSign: true,
      collider: casinoMainCol,
    },
    {
      id: 'b-precinct',
      x: -223.0,
      z: -155.0,
      width: 10.0,
      depth: 20.0,
      height: 6.2,
      baseY: SIDEWALK_HEIGHT,
      style: 'skyscraper',
      wallColor: 0x263448,
      accentColor: 0x2cf3ff,
      neonColor: 0x2cf3ff,
      collider: precinctMainCol,
    },
    {
      id: 'b-medical',
      x: -223.0,
      z: -65.0,
      width: 10.0,
      depth: 20.0,
      height: 6.0,
      baseY: SIDEWALK_HEIGHT,
      style: 'resort-tower',
      wallColor: 0xf4f8fc,
      accentColor: 0x1ea8c6,
      neonColor: 0x46f7b4,
      collider: medicalMainCol,
    },
    {
      id: 'b-gym',
      x: 117.0,
      z: 115.0,
      width: 10.0,
      depth: 20.0,
      height: 5.6,
      baseY: SIDEWALK_HEIGHT,
      style: 'art-deco',
      wallColor: 0xfef0e4,
      accentColor: 0xff5e8e,
      neonColor: 0x2cf3ff,
      collider: gymMainCol,
    },
    {
      id: 'b-studio',
      x: 281.0,
      z: -405.0,
      width: 10.0,
      depth: 20.0,
      height: 6.0,
      baseY: STARLIGHT_KEY_BOUNDS.baseY,
      style: 'neon-club',
      wallColor: 0x1d1730,
      accentColor: 0xff70a6,
      neonColor: 0xffcf5c,
      hasRoofSign: true,
      collider: studioMainCol,
    },
    {
      id: 'b-hangar',
      x: -807.0,
      z: -380.0,
      width: 10.0,
      depth: 20.0,
      height: 6.2,
      baseY: AIRFIELD_BOUNDS.baseY,
      style: 'warehouse-mural',
      wallColor: 0x2b3440,
      accentColor: 0xffcf5c,
      neonColor: 0xffcf5c,
      collider: hangarMainCol,
    },
    {
      id: 'b-port-exchange',
      x: -543.0,
      z: 224.0,
      width: 10.0,
      depth: 20.0,
      height: 6.4,
      baseY: PORT_SOL_BOUNDS.baseY,
      style: 'warehouse-mural',
      wallColor: 0x243344,
      accentColor: 0xff8a3d,
      neonColor: 0x2cf3ff,
      hasRoofSign: true,
      collider: portExchangeMainCol,
    },
    {
      id: 'b-sunset-observatory',
      x: -491.0,
      z: -335.0,
      width: 10.0,
      depth: 20.0,
      height: 6.8,
      baseY: SIDEWALK_HEIGHT,
      style: 'art-deco',
      wallColor: 0xf4efe6,
      accentColor: 0xd6a54b,
      neonColor: 0xffcf5c,
      hasRoofSign: true,
      collider: observatoryMainCol,
    },
    {
      id: 'b-grove-conservatory',
      x: -401.0,
      z: -65.0,
      width: 10.0,
      depth: 20.0,
      height: 6.2,
      baseY: SIDEWALK_HEIGHT,
      style: 'mediterranean',
      wallColor: 0xedf6ef,
      accentColor: 0x2ec486,
      neonColor: 0x46f7b4,
      collider: conservatoryMainCol,
    },
    {
      id: 'b-highlands-motorsport',
      x: 49.0,
      z: -515.0,
      width: 10.0,
      depth: 20.0,
      height: 6.4,
      baseY: SIDEWALK_HEIGHT,
      style: 'neon-club',
      wallColor: 0x1a1e2e,
      accentColor: 0xff2e93,
      neonColor: 0x2cf3ff,
      hasRoofSign: true,
      collider: highlandsMainCol,
    },
    {
      id: 'b-pelican-lighthouse',
      x: 492.0,
      z: -380.0,
      width: 12.0,
      depth: 24.0,
      height: 7.2,
      baseY: PELICAN_CAY_BOUNDS.baseY,
      style: 'art-deco',
      wallColor: 0xf8f3e8,
      accentColor: 0xff8a3d,
      neonColor: 0xffcf5c,
      hasRoofSign: true,
      collider: pelicanMainCol,
    },
    {
      id: 'b-airport-terminal',
      x: -797.0,
      z: -480.0,
      width: 22.0,
      depth: 124.0,
      height: 11.4,
      baseY: AIRFIELD_BOUNDS.baseY,
      style: 'resort-tower',
      wallColor: 0xe6ecf4,
      accentColor: 0x2cf3ff,
      neonColor: 0xffcf5c,
      hasRoofSign: true,
      collider: airportTerminalMainCol,
    },
  );

  colliders.push(
    // Hotel Solaire (Ocean Drive, centered at z = -62.0): Main Lobby + South Suite Podium, North Ocean Lounge Wing & Rear Bath Podiums
    hotelMainCol,
    { minX: 108.0, maxX: 122.0, minZ: -85.0, maxZ: -72.0, minY: 0, maxY: 16.0 },
    { minX: 102.0, maxX: 108.0, minZ: -47.0, maxZ: -40.0, minY: 0, maxY: 16.0 },
    { minX: 102.0, maxX: 108.0, minZ: -84.0, maxZ: -77.0, minY: 0, maxY: 16.0 },
    // Club Neon (Neon Strip): Velvet Entry Foyer, Main Dance Hall, VIP Bar Wing & After-Hours Glass Lounge
    clubMainCol,
    { minX: 7.2, maxX: 29.2, minZ: -60.4, maxZ: -36.4, minY: 0, maxY: 9.0 },
    { minX: 10.2, maxX: 26.2, minZ: -73.4, maxZ: -60.4, minY: 0, maxY: 5.5 },
    { minX: 26.2, maxX: 38.2, minZ: -73.4, maxZ: -60.4, minY: 0, maxY: 5.5 },
    // Café Habana (Coral Heights): Espresso Bar + Roastery & Palm Conservatory Dining
    cafeMainCol,
    { minX: -272.9, maxX: -259.9, minZ: 16.4, maxZ: 30.4, minY: 0, maxY: 5.8 },
    // Wynwood Art Gallery (Wynwood Arts): Main Atrium, Light Lab Wing & Artist Studio Loft
    galleryMainCol,
    { minX: -181.6, maxX: -165.6, minZ: -252.4, maxZ: -239.4, minY: 0, maxY: 6.2 },
    { minX: -167.6, maxX: -155.6, minZ: -238.4, maxZ: -218.4, minY: 0, maxY: 5.8 },
    // Sol Coast Customs (Everglade Edge): Showroom, Dual-Bay Workshop & Paint Office
    customsMainCol,
    { minX: -606.0, maxX: -588.0, minZ: -165.0, maxZ: -143.0, minY: 0, maxY: 6.4 },
    { minX: -602.0, maxX: -586.0, minZ: -177.0, maxZ: -165.0, minY: 0, maxY: 5.4 },
    // Biscayne Reserve Bank (Downtown Biscayne): Teller Hall, Executive Boardroom & Steel Vault
    bankMainCol,
    { minX: -146.0, maxX: -130.0, minZ: -54.0, maxZ: -42.0, minY: 0, maxY: 6.0 },
    { minX: -156.0, maxX: -140.0, minZ: -74.0, maxZ: -56.0, minY: 0, maxY: 6.4 },
    // Marina Cove Yacht Club (Marina Cove): Charter Desk, Captains' Lounge & Harbor Deck Bar
    charterMainCol,
    { minX: -62.0, maxX: -48.0, minZ: 105.0, maxZ: 125.0, minY: 0, maxY: 5.8 },
    { minX: -60.0, maxX: -44.0, minZ: 93.0, maxZ: 105.0, minY: 0, maxY: 5.4 },
    // Sunset Arcade & Vinyl Lounge (North Beach): Arcade Floor, Retro Diner & Vinyl Lounge
    arcadeMainCol,
    { minX: 10.0, maxX: 24.0, minZ: -255.0, maxZ: -235.0, minY: 0, maxY: 5.8 },
    { minX: 2.0, maxX: 18.0, minZ: -234.0, maxZ: -222.0, minY: 0, maxY: 5.4 },
    // Key Sol Villa Safehouse (Key Sol Island): Living Room, Ops Den & Master Suite
    safehouseMainCol,
    { minX: 286.0, maxX: 298.0, minZ: -230.0, maxZ: -214.0, minY: KEY_SOL_BOUNDS.baseY, maxY: KEY_SOL_BOUNDS.baseY + 5.6 },
    { minX: 282.0, maxX: 296.0, minZ: -214.0, maxZ: -204.0, minY: KEY_SOL_BOUNDS.baseY, maxY: KEY_SOL_BOUNDS.baseY + 5.2 },
    // Bayview Sky Lounge & Boutique (Bayview Heights): Luxury Boutique, Cocktail Terrace & VIP Backroom
    bayviewMainCol,
    { minX: -62.0, maxX: -48.0, minZ: -616.0, maxZ: -594.0, minY: 0, maxY: 6.8 },
    { minX: -60.0, maxX: -44.0, minZ: -594.0, maxZ: -584.0, minY: 0, maxY: 5.8 },
    // The Emerald Royale Casino (Emerald Cay): Roulette Floor, High-Limit Salon & Cashier Cage
    casinoMainCol,
    { minX: 498.0, maxX: 514.0, minZ: -212.0, maxZ: -188.0, minY: EMERALD_CAY_BOUNDS.baseY, maxY: EMERALD_CAY_BOUNDS.baseY + 6.8 },
    { minX: 496.0, maxX: 512.0, minZ: -188.0, maxZ: -178.0, minY: EMERALD_CAY_BOUNDS.baseY, maxY: EMERALD_CAY_BOUNDS.baseY + 5.8 },
    // Sol Coast Metro Precinct (Biscayne Civic): Desk Lobby, Tactical Dispatch & Holding Cell Block
    precinctMainCol,
    { minX: -242.0, maxX: -228.0, minZ: -165.0, maxZ: -145.0, minY: 0, maxY: 6.4 },
    { minX: -240.0, maxX: -224.0, minZ: -175.0, maxZ: -165.0, minY: 0, maxY: 5.4 },
    // Precinct secure yard: chain-link fence runs (gap at the south sliding gate, x -270..-258),
    // guard booth, helipad shed/drums, windsock pole, floodlight poles, gate posts & sally-port bollards.
    // (East fence meets the building's west wall; short connectors close the 2 m jogs at z=-165/-145.)
    { minX: -275.8, maxX: -275.2, minZ: -186.0, maxZ: -120.0, minY: 0, maxY: 2.4 },
    { minX: -275.5, maxX: -244.0, minZ: -120.3, maxZ: -119.7, minY: 0, maxY: 2.4 },
    { minX: -244.3, maxX: -243.7, minZ: -186.0, maxZ: -165.0, minY: 0, maxY: 2.4 },
    { minX: -244.3, maxX: -243.7, minZ: -145.0, maxZ: -120.0, minY: 0, maxY: 2.4 },
    { minX: -244.0, maxX: -242.0, minZ: -165.3, maxZ: -164.7, minY: 0, maxY: 2.4 },
    { minX: -244.0, maxX: -242.0, minZ: -145.3, maxZ: -144.7, minY: 0, maxY: 2.4 },
    { minX: -275.5, maxX: -270.0, minZ: -186.3, maxZ: -185.7, minY: 0, maxY: 2.4 },
    { minX: -258.0, maxX: -244.0, minZ: -186.3, maxZ: -185.7, minY: 0, maxY: 2.4 },
    { minX: -253.2, maxX: -250.8, minZ: -183.7, maxZ: -181.3, minY: 0, maxY: 2.9 },
    { minX: -250.0, maxX: -246.0, minZ: -134.5, maxZ: -131.5, minY: 0, maxY: 3.1 },
    { minX: -246.9, maxX: -245.1, minZ: -128.9, maxZ: -127.1, minY: 0, maxY: 1.1 },
    { minX: -253.8, maxX: -253.2, minZ: -121.8, maxZ: -121.2, minY: 0, maxY: 5.0 },
    { minX: -270.3, maxX: -269.7, minZ: -186.3, maxZ: -185.7, minY: 0, maxY: 2.6 },
    { minX: -258.3, maxX: -257.7, minZ: -186.3, maxZ: -185.7, minY: 0, maxY: 2.6 },
    { minX: -244.6, maxX: -244.2, minZ: -152.2, maxZ: -151.8, minY: 0, maxY: 1.0 },
    { minX: -244.6, maxX: -244.2, minZ: -158.2, maxZ: -157.8, minY: 0, maxY: 1.0 },
    { minX: -214.1, maxX: -213.5, minZ: -140.8, maxZ: -140.2, minY: 0, maxY: 9.0 },
    ...PRECINCT_YARD.floodPoles.map((p) => ({
      minX: p.x - 0.25,
      maxX: p.x + 0.25,
      minZ: p.z - 0.25,
      maxZ: p.z + 0.25,
      minY: 0,
      maxY: 7.2,
    })),
    ...PRECINCT_PARKED_CARS.map((car) => {
      const alongX = Math.abs(Math.sin(car.yaw)) > 0.5; // facing ±X: length runs along X
      const halfW = alongX ? 2.7 : 1.15;
      const halfD = alongX ? 1.15 : 2.7;
      return {
        minX: car.x - halfW,
        maxX: car.x + halfW,
        minZ: car.z - halfD,
        maxZ: car.z + halfD,
        minY: 0,
        maxY: 1.6,
      };
    }),
    // Biscayne Coastal Medical Center (Biscayne Civic): Emergency Reception, Trauma Wing & Pharmacy Lab
    medicalMainCol,
    { minX: -242.0, maxX: -228.0, minZ: -75.0, maxZ: -55.0, minY: 0, maxY: 6.2 },
    { minX: -240.0, maxX: -224.0, minZ: -85.0, maxZ: -75.0, minY: 0, maxY: 5.4 },
    // Sol Beach Iron & Surf Club (Ocean Drive): Surf Pro Shop, Iron Weight Room & Recovery Lounge
    gymMainCol,
    { minX: 98.0, maxX: 112.0, minZ: 105.0, maxZ: 125.0, minY: 0, maxY: 5.8 },
    { minX: 100.0, maxX: 116.0, minZ: 95.0, maxZ: 105.0, minY: 0, maxY: 5.2 },
    // Starlight Sound & Cinema Studio (Starlight Key): Screening Lobby, Mixing Studio & Theater
    studioMainCol,
    { minX: 286.0, maxX: 300.0, minZ: -415.0, maxZ: -395.0, minY: STARLIGHT_KEY_BOUNDS.baseY, maxY: STARLIGHT_KEY_BOUNDS.baseY + 6.2 },
    { minX: 284.0, maxX: 298.0, minZ: -425.0, maxZ: -415.0, minY: STARLIGHT_KEY_BOUNDS.baseY, maxY: STARLIGHT_KEY_BOUNDS.baseY + 5.6 },
    // Sol Airfield Private Hangar Lounge (Sol Coast Airfield): Aviation Lounge, Flight Ops & Hangar Bay
    hangarMainCol,
    { minX: -802.0, maxX: -788.0, minZ: -390.0, maxZ: -370.0, minY: AIRFIELD_BOUNDS.baseY, maxY: AIRFIELD_BOUNDS.baseY + 6.4 },
    { minX: -804.0, maxX: -790.0, minZ: -370.0, maxZ: -360.0, minY: AIRFIELD_BOUNDS.baseY, maxY: AIRFIELD_BOUNDS.baseY + 5.4 },
    // Sol Coast International Terminal (2-Floor 124m x 64m Walkable Major Terminal: Ticketing, Café, Newsstand, Baggage, Customs, TSA, Food Court & Gates A1-B1)
    airportTerminalMainCol,
    { minX: -830.0, maxX: -808.0, minZ: -542.0, maxZ: -418.0, minY: AIRFIELD_BOUNDS.baseY, maxY: AIRFIELD_BOUNDS.baseY + 11.4 },
    // Port Sol Maritime Exchange (Port Sol): Customs Desk, Contraband Container Vault & Dockside Radio Bar
    portExchangeMainCol,
    { minX: -538.0, maxX: -524.0, minZ: 214.0, maxZ: 234.0, minY: PORT_SOL_BOUNDS.baseY, maxY: PORT_SOL_BOUNDS.baseY + 6.4 },
    { minX: -540.0, maxX: -526.0, minZ: 234.0, maxZ: 244.0, minY: PORT_SOL_BOUNDS.baseY, maxY: PORT_SOL_BOUNDS.baseY + 5.6 },
    // Sunset Ridge Observatory (Sunset Hills): Telescope Dome Rotunda, Watch Vault & Horizon Espresso Terrace
    observatoryMainCol,
    { minX: -510.0, maxX: -496.0, minZ: -345.0, maxZ: -325.0, minY: 0, maxY: 6.8 },
    { minX: -508.0, maxX: -494.0, minZ: -355.0, maxZ: -345.0, minY: 0, maxY: 5.8 },
    // Grove Botanical Conservatory (Coconut Grove): Orchid Glasshouse, Apothecary Lab & Banyan Tea Salon
    conservatoryMainCol,
    { minX: -420.0, maxX: -406.0, minZ: -75.0, maxZ: -55.0, minY: 0, maxY: 6.2 },
    { minX: -418.0, maxX: -404.0, minZ: -85.0, maxZ: -75.0, minY: 0, maxY: 5.4 },
    // Highlands Motorsport & Fight Club (North Bay Highlands): Hypercar Showroom, Telemetry Bar & Neon Boxing Ring
    highlandsMainCol,
    { minX: 30.0, maxX: 44.0, minZ: -525.0, maxZ: -505.0, minY: 0, maxY: 6.4 },
    { minX: 32.0, maxX: 46.0, minZ: -535.0, maxZ: -525.0, minY: 0, maxY: 5.6 },
    // Pelican Reef Lighthouse Lounge (Pelican Reef): Lantern Gallery, Coast Watch Radar & Smuggler Boathouse
    pelicanMainCol,
    { minX: 498.0, maxX: 514.0, minZ: -392.0, maxZ: -368.0, minY: PELICAN_CAY_BOUNDS.baseY, maxY: PELICAN_CAY_BOUNDS.baseY + 7.2 },
    { minX: 496.0, maxX: 512.0, minZ: -368.0, maxZ: -358.0, minY: PELICAN_CAY_BOUNDS.baseY, maxY: PELICAN_CAY_BOUNDS.baseY + 5.8 },
  );

  // 3. Key Sol luxury coastal villas inside the island loop (NW slot hosts the enterable Key Sol Villa Safehouse!)
  const villaCoords = [
    { x: 316, z: -225, w: 20, d: 17, h: 11 },
    { x: 288, z: -176, w: 21, d: 19, h: 10 },
    { x: 315, z: -176, w: 22, d: 18, h: 8.5 },
  ];
  for (const v of villaCoords) {
    const collider: AABB = {
      minX: v.x - v.w * 0.5,
      maxX: v.x + v.w * 0.5,
      minZ: v.z - v.d * 0.5,
      maxZ: v.z + v.d * 0.5,
      minY: KEY_SOL_BOUNDS.baseY,
      maxY: KEY_SOL_BOUNDS.baseY + v.h,
    };
    buildings.push({
      id: `villa-${buildingIdx++}`,
      x: v.x,
      z: v.z,
      width: v.w,
      depth: v.d,
      height: v.h,
      baseY: KEY_SOL_BOUNDS.baseY,
      style: 'villa',
      wallColor: VILLA_WALLS[Math.floor(rng() * VILLA_WALLS.length)],
      accentColor: 0x3ce8f5,
      neonColor: 0x3ce8f5,
      collider,
    });
    colliders.push(collider);
  }

  // 3b. Starlight Key offshore luxury resort towers & coastal estates (NW slot hosts enterable Starlight Sound Studio!)
  const starlightBuildings = [
    { x: 356, z: -410, w: 26, d: 22, h: 22, style: 'resort-tower' as BuildingStyle },
    { x: 294, z: -358, w: 22, d: 18, h: 11, style: 'villa' as BuildingStyle },
    { x: 358, z: -358, w: 22, d: 20, h: 13, style: 'villa' as BuildingStyle },
  ];
  for (const sb of starlightBuildings) {
    const collider: AABB = {
      minX: sb.x - sb.w * 0.5,
      maxX: sb.x + sb.w * 0.5,
      minZ: sb.z - sb.d * 0.5,
      maxZ: sb.z + sb.d * 0.5,
      minY: STARLIGHT_KEY_BOUNDS.baseY,
      maxY: STARLIGHT_KEY_BOUNDS.baseY + sb.h,
    };
    buildings.push({
      id: `starlight-${buildingIdx++}`,
      x: sb.x,
      z: sb.z,
      width: sb.w,
      depth: sb.d,
      height: sb.h,
      baseY: STARLIGHT_KEY_BOUNDS.baseY,
      style: sb.style,
      wallColor: sb.style === 'resort-tower' ? 0xf2f7fb : 0xfff5e9,
      accentColor: 0x2cf3ff,
      neonColor: sb.style === 'resort-tower' ? 0xff70a6 : 0x3ce8f5,
      hasRoofSign: sb.style === 'resort-tower',
      collider,
    });
    colliders.push(collider);
  }

  // 3b2. Emerald Cay luxury resort towers & beachfront casino villas
  const emeraldBuildings = [
    { x: 562, z: -225, w: 26, d: 22, h: 28, style: 'resort-tower' as BuildingStyle },
    { x: 562, z: -174, w: 26, d: 22, h: 24, style: 'resort-tower' as BuildingStyle },
  ];
  for (const eb of emeraldBuildings) {
    const collider: AABB = {
      minX: eb.x - eb.w * 0.5,
      maxX: eb.x + eb.w * 0.5,
      minZ: eb.z - eb.d * 0.5,
      maxZ: eb.z + eb.d * 0.5,
      minY: EMERALD_CAY_BOUNDS.baseY,
      maxY: EMERALD_CAY_BOUNDS.baseY + eb.h,
    };
    buildings.push({
      id: `emerald-${buildingIdx++}`,
      x: eb.x,
      z: eb.z,
      width: eb.w,
      depth: eb.d,
      height: eb.h,
      baseY: EMERALD_CAY_BOUNDS.baseY,
      style: eb.style,
      wallColor: 0xeef8f4,
      accentColor: 0x46f7b4,
      neonColor: 0x46f7b4,
      hasRoofSign: true,
      collider,
    });
    colliders.push(collider);
  }

  // 3b2b. Pelican Reef Lighthouse Cay coastal resort towers, headland villa & lighthouse spire
  const pelicanBuildings = [
    { x: 562, z: -412, w: 24, d: 20, h: 26, style: 'resort-tower' as BuildingStyle, wall: 0xf7f4ec, acc: 0xffcf5c, neon: 0xffcf5c },
    { x: 562, z: -356, w: 22, d: 18, h: 12, style: 'villa' as BuildingStyle, wall: 0xfff5e8, acc: 0xff8a3d, neon: 0x2cf3ff },
    { x: 528, z: -414, w: 12, d: 12, h: 24, style: 'pavilion' as BuildingStyle, wall: 0xfff8ee, acc: 0xff5e8e, neon: 0xffcf5c },
  ];
  for (const plb of pelicanBuildings) {
    const collider: AABB = {
      minX: plb.x - plb.w * 0.5,
      maxX: plb.x + plb.w * 0.5,
      minZ: plb.z - plb.d * 0.5,
      maxZ: plb.z + plb.d * 0.5,
      minY: PELICAN_CAY_BOUNDS.baseY,
      maxY: PELICAN_CAY_BOUNDS.baseY + plb.h,
    };
    buildings.push({
      id: `pelican-${buildingIdx++}`,
      x: plb.x,
      z: plb.z,
      width: plb.w,
      depth: plb.d,
      height: plb.h,
      baseY: PELICAN_CAY_BOUNDS.baseY,
      style: plb.style,
      wallColor: plb.wall,
      accentColor: plb.acc,
      neonColor: plb.neon,
      hasRoofSign: plb.style === 'resort-tower',
      collider,
    });
    colliders.push(collider);
  }

  // 3b3. Sol Coast Executive Airport — ATC Control Tower, Barrel-Roof Aviation Hangars & Jet-A Fuel Farm
  //      (Drawn by src/art/airfield.ts and src/art/landmarks.ts)
  const airfieldBuildings = [
    { id: 'airfield-atc-tower', ...AIRFIELD_LAYOUT.atcTower, wall: 0xdce4ee, acc: 0xffcf5c },
    { id: 'airfield-fuel-farm', ...AIRFIELD_LAYOUT.fuelFarm, wall: 0xe6ecf2, acc: 0xe03a3a },
    ...AIRFIELD_LAYOUT.hangars.map((h) => ({
      id: h.id,
      x: h.x,
      z: h.z,
      w: h.w,
      d: h.d,
      h: h.h,
      wall: 0xc2cbd6,
      acc: 0xffcf5c,
    })),
  ];
  for (const ab of airfieldBuildings) {
    const collider: AABB = {
      minX: ab.x - ab.w * 0.5,
      maxX: ab.x + ab.w * 0.5,
      minZ: ab.z - ab.d * 0.5,
      maxZ: ab.z + ab.d * 0.5,
      minY: AIRFIELD_BOUNDS.baseY,
      maxY: AIRFIELD_BOUNDS.baseY + ab.h,
    };
    buildings.push({
      id: ab.id,
      x: ab.x,
      z: ab.z,
      width: ab.w,
      depth: ab.d,
      height: ab.h,
      baseY: AIRFIELD_BOUNDS.baseY,
      style: 'warehouse-mural',
      wallColor: ab.wall,
      accentColor: ab.acc,
      neonColor: ab.acc,
      collider,
    });
    colliders.push(collider);
  }

  // Airside/Landside Airport Perimeter Security Fence colliders along X = -784
  // (Wide 18m drive-through flight-line gates open at Z = -560, -408 & -290; Terminal seals -532..-428!)
  const fenceSegs: [number, number][] = [
    [-636, -569],
    [-551, -532],
    [-428, -417],
    [-399, -391],
    [-346, -299],
    [-281, -144],
  ];
  for (const [z0, z1] of fenceSegs) {
    colliders.push({
      minX: AIRFIELD_LAYOUT.fenceX - 0.35,
      maxX: AIRFIELD_LAYOUT.fenceX + 0.35,
      minZ: z0,
      maxZ: z1,
      minY: AIRFIELD_BOUNDS.baseY,
      maxY: AIRFIELD_BOUNDS.baseY + 3.4,
    });
  }
  // Security Gate Guard Booth colliders beside the North, Central & South Flight-Line Gates
  for (const gz of AIRFIELD_LAYOUT.gateZs) {
    colliders.push({
      minX: AIRFIELD_LAYOUT.fenceX - 2.2,
      maxX: AIRFIELD_LAYOUT.fenceX + 1.4,
      minZ: gz - 12.2,
      maxZ: gz - 9.4,
      minY: AIRFIELD_BOUNDS.baseY,
      maxY: AIRFIELD_BOUNDS.baseY + 3.2,
    });
  }

  // Solid outdoor colliders for Airside Baggage Handling Bays 1 & 2 (walls, center pier & sortation conveyor belts!)
  colliders.push(
    {
      minX: -842.2,
      maxX: -830.0,
      minZ: -534.25,
      maxZ: -533.75,
      minY: AIRFIELD_BOUNDS.baseY,
      maxY: AIRFIELD_BOUNDS.baseY + 4.5,
    },
    {
      minX: -842.2,
      maxX: -830.0,
      minZ: -498.25,
      maxZ: -497.75,
      minY: AIRFIELD_BOUNDS.baseY,
      maxY: AIRFIELD_BOUNDS.baseY + 4.5,
    },
    {
      minX: -842.28,
      maxX: -841.72,
      minZ: -518.6,
      maxZ: -513.4,
      minY: AIRFIELD_BOUNDS.baseY,
      maxY: AIRFIELD_BOUNDS.baseY + 3.5,
    },
    // Bay 1 back-of-house sortation conveyor belt (feeds Carousel 1)
    {
      minX: -837.85,
      maxX: -830.0,
      minZ: -507.08,
      maxZ: -505.64,
      minY: AIRFIELD_BOUNDS.baseY,
      maxY: AIRFIELD_BOUNDS.baseY + 0.95,
    },
    // Bay 2 back-of-house sortation conveyor belt (feeds Carousel 2)
    {
      minX: -837.85,
      maxX: -830.0,
      minZ: -527.08,
      maxZ: -525.64,
      minY: AIRFIELD_BOUNDS.baseY,
      maxY: AIRFIELD_BOUNDS.baseY + 0.95,
    },
  );

  // Tight 2D OBB colliders for Wide-Body Airliners, Pushback Tugs, Mobile Belt-Loaders, Executive Jets, Turboprops, GSE & Windsock
  for (const gate of AIRFIELD_LAYOUT.commercialGates) {
    propObbs.push({ cx: gate.airlinerX, cz: gate.airlinerZ, halfW: gate.halfW, halfD: gate.halfD, rotY: 0 });
    propObbs.push({ cx: gate.tugX, cz: gate.tugZ, halfW: 1.4, halfD: 4.6, rotY: 0 });
    propObbs.push({
      cx: gate.airlinerX - 11.2 * gate.scale,
      cz: gate.airlinerZ + 2.35 * gate.scale + 3.65,
      halfW: 1.05,
      halfD: 3.55,
      rotY: 0,
    });
  }
  for (const ac of AIRFIELD_LAYOUT.parkedAircraft) {
    propObbs.push({ cx: ac.x, cz: ac.z, halfW: ac.halfW, halfD: ac.halfD, rotY: 0 });
  }
  for (const gse of AIRFIELD_LAYOUT.groundSupport) {
    propObbs.push({ cx: gse.x, cz: gse.z, halfW: gse.halfW, halfD: gse.halfD, rotY: 0 });
  }
  propObbs.push({ cx: AIRFIELD_LAYOUT.windsock.x, cz: AIRFIELD_LAYOUT.windsock.z, halfW: 0.45, halfD: 0.45, rotY: 0 });

  // 3c. Port Sol Industrial Harbor Cargo Warehouses & Shipping Containers
  const portBuildings = [
    { x: -492, z: 224, w: 30, d: 22, h: 11, wall: 0x384454, acc: 0xff8a3d },
    { x: -425, z: 224, w: 34, d: 22, h: 11, wall: 0x2e3b4a, acc: 0x2cf3ff },
    { x: -592, z: 230, w: 18, d: 34, h: 9.5, wall: 0x453d38, acc: 0xffcf5c },
  ];
  for (const pb of portBuildings) {
    const collider: AABB = {
      minX: pb.x - pb.w * 0.5,
      maxX: pb.x + pb.w * 0.5,
      minZ: pb.z - pb.d * 0.5,
      maxZ: pb.z + pb.d * 0.5,
      minY: PORT_SOL_BOUNDS.baseY,
      maxY: PORT_SOL_BOUNDS.baseY + pb.h,
    };
    buildings.push({
      id: `port-${buildingIdx++}`,
      x: pb.x,
      z: pb.z,
      width: pb.w,
      depth: pb.d,
      height: pb.h,
      baseY: PORT_SOL_BOUNDS.baseY,
      style: 'warehouse-mural',
      wallColor: pb.wall,
      accentColor: pb.acc,
      neonColor: pb.acc,
      collider,
    });
    colliders.push(collider);
  }

  // 3d. Respray garages: clear procedural grid buildings from each sidewalk lot,
  //     then push U-wall colliders (side + back + front corner segments) plus a
  //     toggleable sectional-door collider sealing the front opening.
  RESPRAY_DOOR_COLLIDERS.length = 0;
  for (const g of RESPRAY_GARAGES) {
    const lot = resprayGarageLotRect(g);
    for (let i = buildings.length - 1; i >= 0; i--) {
      const b = buildings[i];
      if (!PROCEDURAL_BUILDING_IDS.has(b.id)) continue;
      const overlap =
        b.collider.maxX > lot.minX && b.collider.minX < lot.maxX &&
        b.collider.maxZ > lot.minZ && b.collider.minZ < lot.maxZ;
      if (overlap) {
        const cIdx = colliders.indexOf(b.collider);
        if (cIdx !== -1) colliders.splice(cIdx, 1);
        buildings.splice(i, 1);
      }
    }
    const gy = getGroundHeight(g.x, g.z);
    const minY = gy - 2.0;
    const maxY = gy + RESPRAY_GARAGE_WALL_HEIGHT;
    const t = RESPRAY_GARAGE_WALL_THICK * 0.5;
    const facingNS = Math.abs(Math.cos(g.yaw)) > 0.5;
    const hw = RESPRAY_GARAGE_WIDTH * 0.5;
    const hd = RESPRAY_GARAGE_DEPTH * 0.5;
    const doorHw = RESPRAY_DOOR_WIDTH * 0.5;
    const doorMaxY = gy + RESPRAY_DOOR_HEIGHT;
    if (facingNS) {
      const backZ = g.yaw === 0 ? g.z + hd : g.z - hd;
      const frontZ = g.yaw === 0 ? g.z - hd : g.z + hd;
      colliders.push(
        { minX: g.x - hw, maxX: g.x - hw + RESPRAY_GARAGE_WALL_THICK, minZ: g.z - hd - t, maxZ: g.z + hd + t, minY, maxY },
        { minX: g.x + hw - RESPRAY_GARAGE_WALL_THICK, maxX: g.x + hw, minZ: g.z - hd - t, maxZ: g.z + hd + t, minY, maxY },
        { minX: g.x - hw - t, maxX: g.x + hw + t, minZ: backZ - t, maxZ: backZ + t, minY, maxY },
        // Front corner segments (door opening between them)
        { minX: g.x - hw - t, maxX: g.x - doorHw, minZ: frontZ - t, maxZ: frontZ + t, minY, maxY: gy + RESPRAY_DOOR_HEIGHT + 1.3 },
        { minX: g.x + doorHw, maxX: g.x + hw + t, minZ: frontZ - t, maxZ: frontZ + t, minY, maxY: gy + RESPRAY_DOOR_HEIGHT + 1.3 },
      );
      const doorCollider: AABB = {
        minX: g.x - doorHw, maxX: g.x + doorHw, minZ: frontZ - t, maxZ: frontZ + t, minY, maxY: doorMaxY,
      };
      colliders.push(doorCollider);
      RESPRAY_DOOR_COLLIDERS.push({ id: g.id, collider: doorCollider, closed: { ...doorCollider } });
    } else {
      const backX = g.yaw === -Math.PI * 0.5 ? g.x + hd : g.x - hd;
      const frontX = g.yaw === -Math.PI * 0.5 ? g.x - hd : g.x + hd;
      colliders.push(
        { minX: g.x - hd - t, maxX: g.x + hd + t, minZ: g.z - hw, maxZ: g.z - hw + RESPRAY_GARAGE_WALL_THICK, minY, maxY },
        { minX: g.x - hd - t, maxX: g.x + hd + t, minZ: g.z + hw - RESPRAY_GARAGE_WALL_THICK, maxZ: g.z + hw, minY, maxY },
        { minX: backX - t, maxX: backX + t, minZ: g.z - hw - t, maxZ: g.z + hw + t, minY, maxY },
        { minX: frontX - t, maxX: frontX + t, minZ: g.z - hw - t, maxZ: g.z - doorHw, minY, maxY: gy + RESPRAY_DOOR_HEIGHT + 1.3 },
        { minX: frontX - t, maxX: frontX + t, minZ: g.z + doorHw, maxZ: g.z + hw + t, minY, maxY: gy + RESPRAY_DOOR_HEIGHT + 1.3 },
      );
      const doorCollider: AABB = {
        minX: frontX - t, maxX: frontX + t, minZ: g.z - doorHw, maxZ: g.z + doorHw, minY, maxY: doorMaxY,
      };
      colliders.push(doorCollider);
      RESPRAY_DOOR_COLLIDERS.push({ id: g.id, collider: doorCollider, closed: { ...doorCollider } });
    }
  }

  // 3e. Everglade Junkyard: clear procedural buildings from the salvage lot (+ gate apron),
  //     then fence colliders (east gate gap stays drivable), office trailer & repair-shed walls.
  {
    const lot = {
      minX: JUNK_YARD.fenceMinX - 4,
      maxX: JUNK_YARD.apronMaxX + 2,
      minZ: JUNK_YARD.fenceMinZ - 4,
      maxZ: JUNK_YARD.fenceMaxZ + 4,
    };
    for (let i = buildings.length - 1; i >= 0; i--) {
      const b = buildings[i];
      if (!PROCEDURAL_BUILDING_IDS.has(b.id)) continue;
      const overlap =
        b.collider.maxX > lot.minX && b.collider.minX < lot.maxX &&
        b.collider.maxZ > lot.minZ && b.collider.minZ < lot.maxZ;
      if (overlap) {
        const cIdx = colliders.indexOf(b.collider);
        if (cIdx !== -1) colliders.splice(cIdx, 1);
        buildings.splice(i, 1);
      }
    }
    const jy = getGroundHeight(JUNK_YARD.depot.x, JUNK_YARD.depot.z);
    const fMinY = jy - 1.5;
    const fMaxY = jy + 3.0;
    const ft = 0.18; // fence half-thickness
    const { fenceMinX: fx0, fenceMaxX: fx1, fenceMinZ: fz0, fenceMaxZ: fz1 } = JUNK_YARD;
    colliders.push(
      // North + south fences
      { minX: fx0 - ft, maxX: fx1 + ft, minZ: fz0 - ft, maxZ: fz0 + ft, minY: fMinY, maxY: fMaxY },
      { minX: fx0 - ft, maxX: fx1 + ft, minZ: fz1 - ft, maxZ: fz1 + ft, minY: fMinY, maxY: fMaxY },
      // West fence
      { minX: fx0 - ft, maxX: fx0 + ft, minZ: fz0 - ft, maxZ: fz1 + ft, minY: fMinY, maxY: fMaxY },
      // East fence with the open gate gap
      { minX: fx1 - ft, maxX: fx1 + ft, minZ: fz0 - ft, maxZ: JUNK_YARD.gate.minZ, minY: fMinY, maxY: fMaxY },
      { minX: fx1 - ft, maxX: fx1 + ft, minZ: JUNK_YARD.gate.maxZ, maxZ: fz1 + ft, minY: fMinY, maxY: fMaxY },
      // Office trailer (NW corner, 11m x 5m)
      { minX: JUNK_YARD.office.x - 5.5, maxX: JUNK_YARD.office.x + 5.5, minZ: JUNK_YARD.office.z - 2.5, maxZ: JUNK_YARD.office.z + 2.5, minY: fMinY, maxY: jy + 3.4 },
    );
    // Repair shed along the south fence: back + side walls (open front faces north into the lot)
    const sh = JUNK_YARD.shed;
    const sMaxY = jy + 4.4;
    colliders.push(
      { minX: sh.minX, maxX: sh.maxX, minZ: sh.maxZ - 0.25, maxZ: sh.maxZ + 0.25, minY: fMinY, maxY: sMaxY },
      { minX: sh.minX - 0.25, maxX: sh.minX + 0.25, minZ: sh.minZ, maxZ: sh.maxZ, minY: fMinY, maxY: sMaxY },
      { minX: sh.maxX - 0.25, maxX: sh.maxX + 0.25, minZ: sh.minZ, maxZ: sh.maxZ, minY: fMinY, maxY: sMaxY },
    );
    // Solid salvage dressing: dumpsters, tire-stack bases & crushed-cube stacks
    const solid = (cx: number, cz: number, hw: number, hd: number, h: number) =>
      colliders.push({ minX: cx - hw, maxX: cx + hw, minZ: cz - hd, maxZ: cz + hd, minY: fMinY, maxY: jy + h });
    solid(-706, -165, 2.2, 1.1, 1.4); // dumpster 1 (between north slot row and the tow lane)
    solid(-684, -165, 2.2, 1.1, 1.4); // dumpster 2
    solid(-712, -122, 1.6, 1.6, 1.8); // crushed stack SW
    solid(-664, -176, 1.6, 1.6, 1.8); // crushed stack NE
    solid(-720, -140, 1.3, 1.3, 1.5); // tire stack W
    solid(-678, -140, 1.3, 1.3, 1.5); // tire stack mid-east (south of the gate aisle)
    solid(-722.8, -172, 1.2, 2.4, 2.2); // stacked junk cars against the west fence NW
    solid(-722.8, -138, 1.2, 2.4, 2.2); // stacked junk cars against the west fence SW
  }

  // Key Sol Island central Modernist Basalt Infinity Fountain (301, -200)
  colliders.push({
    minX: 298.6,
    maxX: 303.4,
    minZ: -201.7,
    maxZ: -198.3,
    minY: KEY_SOL_BOUNDS.baseY,
    maxY: KEY_SOL_BOUNDS.baseY + 3.0,
  });

  // Marina Cove Waterfront Promenade Modernist Basalt Infinity Fountain (-45, 182)
  colliders.push({
    minX: -47.4,
    maxX: -42.6,
    minZ: 180.3,
    maxZ: 183.7,
    minY: 0,
    maxY: 3.0,
  });

  // 4. South Pier Lighthouse Pavilion at the tip of the pier
  const pierPavilion: BuildingSpec = {
    id: 'south-pier-lighthouse',
    x: 279,
    z: SOUTH_PIER.centerZ,
    width: 7,
    depth: 7,
    height: 14,
    baseY: SOUTH_PIER.deckY,
    style: 'pavilion',
    wallColor: 0xfff4e8,
    accentColor: 0xff5e8e,
    neonColor: 0xffcf5c,
    collider: {
      minX: 275.5,
      maxX: 282.5,
      minZ: SOUTH_PIER.centerZ - 3.5,
      maxZ: SOUTH_PIER.centerZ + 3.5,
      minY: SOUTH_PIER.deckY,
      maxY: SOUTH_PIER.deckY + 14,
    },
  };
  buildings.push(pierPavilion);
  colliders.push(pierPavilion.collider);

  // 5. Iconic Palm Trees along Ocean Drive, Boardwalk, Marina Cove, and Key Sol
  for (let z = -182; z <= 170; z += 18) {
    // East side of Ocean Drive / Boardwalk edge
    if (Math.abs(z - SOUTH_PIER.centerZ) > 12) {
      palms.push({
        x: 152.5,
        y: 0,
        z,
        height: 9.5 + rng() * 3.5,
        leanX: 0.08 + rng() * 0.08,
        leanZ: (rng() - 0.5) * 0.08,
        seed: rng() * 100,
      });
    }
    // Beachfront palm clusters
    if (Math.abs(z - SOUTH_PIER.centerZ) > 16 && rng() < 0.7) {
      const bx = 171 + rng() * 14;
      palms.push({
        x: bx,
        y: getGroundHeight(bx, z),
        z: z + (rng() - 0.5) * 6,
        height: 8.5 + rng() * 4.5,
        leanX: 0.1 + rng() * 0.1,
        leanZ: (rng() - 0.5) * 0.12,
        seed: rng() * 100,
      });
    }
  }

  // Avenue sidewalk palms along Palmetto, Sunset Ridge, Grove Terrace, Coral Blvd, Collins Way & Neon Ave
  for (const ax of [-650, -470, -290, -110, -20, 70]) {
    for (let z = -715; z <= 135; z += 36) {
      if (STREET_ZS.some((sz) => Math.abs(z - sz) < 16)) continue;
      const px = ax + 11.2;
      palms.push({
        x: px,
        y: getGroundHeight(px, z),
        z,
        height: 8 + rng() * 2.8,
        leanX: (rng() - 0.5) * 0.08,
        leanZ: (rng() - 0.5) * 0.08,
        seed: rng() * 100,
      });
    }
  }
  // North Bay waterfront palms (overlooking Key Sol & Starlight Key across turquoise water)
  for (let z = -742; z <= -220; z += 24) {
    if (Math.abs(z - NORTH_CAUSEWAY.centerZ) < 16) continue;
    palms.push({
      x: 151.5,
      y: getGroundHeight(151.5, z),
      z,
      height: 9.2 + rng() * 3.0,
      leanX: 0.09,
      leanZ: (rng() - 0.5) * 0.08,
      seed: rng() * 100,
    });
  }

  // Marina Cove waterfront palms (extended west along Coral Heights, Coconut Grove & Everglade harbor!)
  for (let x = -755; x <= 115; x += 28) {
    if (x >= PORT_SOL_BOUNDS.minX - 6 && x <= PORT_SOL_BOUNDS.maxX + 6) continue;
    palms.push({
      x,
      y: getGroundHeight(x, 184),
      z: 184,
      height: 8.5 + rng() * 3,
      leanX: (rng() - 0.5) * 0.08,
      leanZ: 0.08,
      seed: rng() * 100,
    });
  }

  // Key Sol Island perimeter palms (keep Island Link Bridge at x = 338 clear!)
  for (let x = 252; x <= 348; x += 20) {
    if (Math.abs(x - ISLAND_LINK_BRIDGE.centerX) > 12) {
      palms.push({
        x,
        y: KEY_SOL_BOUNDS.baseY,
        z: -266,
        height: 9 + rng() * 3,
        leanX: (rng() - 0.5) * 0.1,
        leanZ: -0.09,
        seed: rng() * 100,
      });
    }
    palms.push({
      x,
      y: KEY_SOL_BOUNDS.baseY,
      z: -134,
      height: 9 + rng() * 3,
      leanX: (rng() - 0.5) * 0.1,
      leanZ: 0.09,
      seed: rng() * 100,
    });
  }

  // Starlight Key Island perimeter palms
  for (let x = 256; x <= 402; x += 22) {
    palms.push({
      x,
      y: STARLIGHT_KEY_BOUNDS.baseY,
      z: -452,
      height: 9.5 + rng() * 3,
      leanX: (rng() - 0.5) * 0.1,
      leanZ: -0.09,
      seed: rng() * 100,
    });
    if (Math.abs(x - ISLAND_LINK_BRIDGE.centerX) > 12) {
      palms.push({
        x,
        y: STARLIGHT_KEY_BOUNDS.baseY,
        z: -318,
        height: 9.5 + rng() * 3,
        leanX: (rng() - 0.5) * 0.1,
        leanZ: 0.09,
        seed: rng() * 100,
      });
    }
  }

  // Emerald Cay Island perimeter palms
  for (let x = 466; x <= 604; x += 24) {
    palms.push({
      x,
      y: EMERALD_CAY_BOUNDS.baseY,
      z: -266,
      height: 9.5 + rng() * 3,
      leanX: (rng() - 0.5) * 0.1,
      leanZ: -0.09,
      seed: rng() * 100,
    });
    palms.push({
      x,
      y: EMERALD_CAY_BOUNDS.baseY,
      z: -134,
      height: 9.5 + rng() * 3,
      leanX: (rng() - 0.5) * 0.1,
      leanZ: 0.09,
      seed: rng() * 100,
    });
  }

  // Pelican Reef Lighthouse Cay perimeter palms
  for (let x = 466; x <= 604; x += 24) {
    palms.push({
      x,
      y: PELICAN_CAY_BOUNDS.baseY,
      z: -450,
      height: 9.2 + rng() * 3.2,
      leanX: (rng() - 0.5) * 0.12,
      leanZ: -0.09,
      seed: rng() * 100,
    });
    if (Math.abs(x - PELICAN_EMERALD_BRIDGE.centerX) > 16) {
      palms.push({
        x,
        y: PELICAN_CAY_BOUNDS.baseY,
        z: -318,
        height: 9.2 + rng() * 3.2,
        leanX: (rng() - 0.5) * 0.12,
        leanZ: 0.09,
        seed: rng() * 100,
      });
    }
  }

  // 6. Dense Citywide Streetlights: BOTH sides of N-S avenues (staggered), E-W cross-streets,
  //    all 5 coastal bridges, all 4 offshore islands, and Port Sol waterfront!
  const lampColorForAvenue = (ax: number) =>
    ax === 140
      ? 0xffb3d1 // Ocean Drive warm blush-amber
      : ax === -20
        ? 0x6ef2ff // Neon Strip crisp cyan-white
        : ax === 70 || ax === -110
          ? 0xffe4ad // Coastal warm golden LED
          : 0xffd58f; // Warm street-lamp amber

  // 6a. N-S Avenues: both west curb (ax - 9.0, arm +X) and east curb (ax + 9.0, arm -X), staggered every 45m!
  for (const ax of AVENUE_XS) {
    const col = lampColorForAvenue(ax);
    for (let bz = 0; bz < STREET_ZS.length - 1; bz++) {
      const z0 = STREET_ZS[bz];
      const z1 = STREET_ZS[bz + 1];
      if (avenueHalfWidth(ax, z0) > ROAD_WIDTH * 0.5 && z1 <= EXPRESSWAY.startZ) continue; // the expressway has its own lamps
      const zA = z0 + 26;
      const zB = z0 + 64;
      // West curb lamp (faces east +X into avenue)
      const wx = ax - 9.0;
      streetLights.push({ x: wx, y: getGroundHeight(wx, zA), z: zA, yaw: Math.PI * 0.5, color: col });
      // East curb lamp (faces west -X into avenue — skip east of Ocean Drive x=140 so boardwalk stays wide)
      if (ax < 140) {
        const ex = ax + 9.0;
        streetLights.push({ x: ex, y: getGroundHeight(ex, zB), z: zB, yaw: -Math.PI * 0.5, color: col });
      } else {
        // Ocean Drive boardwalk side: warm coastal promenade lamps along x = 149.2 facing west into Ocean Drive!
        streetLights.push({ x: 149.2, y: getGroundHeight(149.2, zB), z: zB, yaw: -Math.PI * 0.5, color: 0xffe0a3 });
      }
      if (z1 - z0 >= 80 && ax >= -290 && ax <= 70) {
        // Extra downtown/midtown lamp for bright walkable avenue pools
        const midZ = (z0 + z1) * 0.5;
        const sideX = bz % 2 === 0 ? ax - 9.0 : ax + 9.0;
        const sideYaw = bz % 2 === 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
        streetLights.push({ x: sideX, y: getGroundHeight(sideX, midZ), z: midZ, yaw: sideYaw, color: col });
      }
    }
  }

  // 6b. E-W Streets: mid-block streetlights on north & south curbs across every cross-street!
  for (const sz of STREET_ZS) {
    const col = sz === 160 ? 0xffe4ad : sz === -20 || sz === -290 ? 0xffdfa0 : 0xffd38a;
    for (let bx = 0; bx < AVENUE_XS.length - 1; bx++) {
      const x0 = AVENUE_XS[bx];
      const x1 = AVENUE_XS[bx + 1];
      const xMid = (x0 + x1) * 0.5;
      // South curb lamp (faces north -Z into street) except south of Marina Blvd seawall
      if (sz < 160) {
        const zS = sz + 9.0;
        streetLights.push({ x: xMid - 14, y: getGroundHeight(xMid - 14, zS), z: zS, yaw: Math.PI, color: col });
      }
      // North curb lamp (faces south +Z into street)
      const zN = sz - 9.0;
      streetLights.push({ x: xMid + 14, y: getGroundHeight(xMid + 14, zN), z: zN, yaw: 0, color: col });
    }
  }

  // 6c. All 4 East-West Causeway Arch Bridges & North-South Island Link Bridges!
  for (const [cw, colA, colB] of [
    [CAUSEWAY, 0x3ef2ff, 0xff6da3],
    [NORTH_CAUSEWAY, 0xffcf5c, 0x3ef2ff],
    [EMERALD_CAUSEWAY, 0x46f7b4, 0xffcf5c],
    [PELICAN_CAUSEWAY, 0xff9f43, 0xffcf5c],
  ] as const) {
    const span = cw.endX - cw.startX;
    const steps = Math.max(3, Math.round(span / 20));
    for (let i = 1; i < steps; i++) {
      const x = cw.startX + (span * i) / steps;
      const y = getGroundHeight(x, cw.centerZ);
      streetLights.push({ x, y, z: cw.centerZ - (cw.halfWidth - 0.6), yaw: Math.PI, color: colA });
      streetLights.push({ x, y, z: cw.centerZ + (cw.halfWidth - 0.6), yaw: 0, color: colB });
    }
  }
  for (const [br, col] of [
    [ISLAND_LINK_BRIDGE, 0xff6da3],
    [PELICAN_EMERALD_BRIDGE, 0xffcf5c],
  ] as const) {
    const span = br.endZ - br.startZ;
    for (let i = 1; i <= 2; i++) {
      const z = br.startZ + (span * i) / 3;
      const y = getGroundHeight(br.centerX, z);
      streetLights.push({ x: br.centerX - (br.halfWidth - 0.6), y, z, yaw: Math.PI * 0.5, color: col });
      streetLights.push({ x: br.centerX + (br.halfWidth - 0.6), y, z, yaw: -Math.PI * 0.5, color: col });
    }
  }

  // 6d. Island Perimeter Boulevards (Key Sol, Starlight Key, Emerald Cay, Pelican Reef) & Port Sol!
  const islandLampLoops = [
    { xMin: 262, xMax: 338, zMin: -255, zMax: -145, col: 0xffe4ad },
    { xMin: 262, xMax: 390, zMin: -440, zMax: -328, col: 0xffe0b5 },
    { xMin: 472, xMax: 596, zMin: -256, zMax: -144, col: 0x9ef7d4 },
    { xMin: 472, xMax: 596, zMin: -440, zMax: -328, col: 0xffd594 },
  ];
  for (const lp of islandLampLoops) {
    for (let x = lp.xMin + 24; x <= lp.xMax - 24; x += 36) {
      streetLights.push({ x, y: getGroundHeight(x, lp.zMin - 7.4), z: lp.zMin - 7.4, yaw: 0, color: lp.col });
      streetLights.push({ x, y: getGroundHeight(x, lp.zMax + 7.4), z: lp.zMax + 7.4, yaw: Math.PI, color: lp.col });
    }
    for (let z = lp.zMin + 28; z <= lp.zMax - 28; z += 40) {
      streetLights.push({ x: lp.xMin - 7.4, y: getGroundHeight(lp.xMin - 7.4, z), z, yaw: Math.PI * 0.5, color: lp.col });
      streetLights.push({ x: lp.xMax + 7.4, y: getGroundHeight(lp.xMax + 7.4, z), z, yaw: -Math.PI * 0.5, color: lp.col });
    }
  }
  // Port Sol Waterfront Avenue Lamps
  for (let x = -535; x <= -405; x += 32) {
    streetLights.push({ x, y: getGroundHeight(x, 266.5), z: 266.5, yaw: Math.PI, color: 0xffca7a });
  }

  // Biscayne Expressway + suburban town streetlights & palms (north plains)
  for (let z = -320; z >= -1060; z -= 38) {
    const side = Math.round(z / 38) % 2 === 0 ? -1 : 1;
    const lx = EXPRESSWAY.centerX + side * 18.5;
    if (STREET_ZS.some((sz) => Math.abs(z - sz) < 11) || isOnTownRoad(lx, z, 0.5)) continue; // clear of cross streets
    streetLights.push({ x: lx, y: getGroundHeight(lx, z), z, yaw: side > 0 ? -Math.PI / 2 : Math.PI / 2, color: 0xffe0a3 });
  }
  for (let x = -520; x <= 100; x += 42) {
    if (!isOnTownRoad(x, TOWN.boulevardZ - 10.5, 0.5)) streetLights.push({ x, y: getGroundHeight(x, TOWN.boulevardZ - 10.5), z: TOWN.boulevardZ - 10.5, yaw: 0, color: 0xffe0a3 });
    if (!isOnTownRoad(x + 21, TOWN.boulevardZ + 10.5, 0.5)) streetLights.push({ x: x + 21, y: getGroundHeight(x + 21, TOWN.boulevardZ + 10.5), z: TOWN.boulevardZ + 10.5, yaw: Math.PI, color: 0xffe0a3 });
  }
  for (const sz of TOWN.estateStreetsZ) {
    for (let x = -490; x <= 95; x += 48) {
      streetLights.push({ x, y: getGroundHeight(x, sz - 7.5), z: sz - 7.5, yaw: 0, color: 0xffe8c0 });
    }
  }
  for (const sz of TOWN.trailerStreetsZ) {
    for (let x = -490; x <= 95; x += 56) {
      if (isOnTownRoad(x, sz - 6, 0.5)) continue;
      streetLights.push({ x, y: getGroundHeight(x, sz - 6), z: sz - 6, yaw: 0, color: 0xffd9a0 });
    }
  }
  // Arena plaza, drives and car parks
  for (const l of PLAZA_LAMPS) streetLights.push({ x: l.x, y: getGroundHeight(l.x, l.z), z: l.z, yaw: l.yaw, color: 0xffe0a3 });
  for (const m of FLOOD_MASTS) for (const yaw of [0, Math.PI]) streetLights.push({ x: m.x, y: ARENA_GROUND, z: m.z, yaw, color: 0xffe0a3 });
  for (const p of PLAZA_PALMS) palms.push({ x: p.x, y: ARENA_GROUND, z: p.z, height: 11, leanX: 0, leanZ: 0, seed: Math.abs(p.z) % 83 });
  // Expressway median palms + boulevard palms + estate-lot palms
  for (let z = -310; z >= -1065; z -= 26) {
    if (!EXPRESSWAY_MEDIANS.some(([z1, z2]) => z > z1 + 1 && z < z2 - 1)) continue;
    palms.push({
      x: EXPRESSWAY.centerX, y: getGroundHeight(EXPRESSWAY.centerX, z), z,
      height: 8.5 + (Math.abs(z) % 7) * 0.4, leanX: 0, leanZ: 0, seed: Math.abs(z) % 97,
    });
  }
  for (let x = -510; x <= 100; x += 34) {
    if (isOnTownRoad(x, TOWN.boulevardZ - 12, 0.5)) continue;
    palms.push({
      x, y: getGroundHeight(x, TOWN.boulevardZ - 12), z: TOWN.boulevardZ - 12,
      height: 9 + (x % 5) * 0.5, leanX: 0.03, leanZ: -0.02, seed: Math.abs(x) % 89,
    });
  }
  for (const lot of ESTATE_LOTS) {
    // Yard palms clear of the driveway, front walk and wing/garage footprints:
    // west front yard (local -19, +9) and east back yard (local +20, -9).
    const palmWest = estateLocalToWorld(lot, -19, 9);
    const palmEastBack = estateLocalToWorld(lot, 20, -9);
    palms.push({
      x: palmWest.x, y: 0, z: palmWest.z,
      height: 9.5 + (lot.x % 4), leanX: 0.04, leanZ: 0.02, seed: Math.abs(lot.x) % 83,
    });
    palms.push({
      x: palmEastBack.x, y: 0, z: palmEastBack.z,
      height: 8.5 + (lot.z % 3), leanX: -0.03, leanZ: 0.05, seed: Math.abs(lot.z) % 79,
    });
  }
  for (let x = -500; x <= 100; x += 64) {
    if (Math.abs(x - EXPRESSWAY.centerX) < 30 || isOnTownRoad(x, -1010, 1)) continue;
    palms.push({
      x, y: 0, z: -1010,
      height: 8 + (x % 4) * 0.6, leanX: 0.06, leanZ: -0.04, seed: Math.abs(x) % 71,
    });
  }
  // Cul-de-sac bulb island palm (centre of the turning circle).
  palms.push({
    x: TOWN.culDeSac.x, y: 0, z: TOWN.culDeSac.bulbZ,
    height: 9, leanX: 0.02, leanZ: -0.03, seed: 41,
  });

  // 7. Beach lifeguard towers & umbrellas following the curving shoreline
  const lifeguardZs = [-95, 10, 105];
  const lifeguardColors = [0xc26e5c, 0x4b7e86, 0xc9a86a];
  lifeguardZs.forEach((z, idx) => {
    const x = getShorelineX(z) - 14.5;
    beachProps.push({
      kind: 'lifeguard',
      x,
      y: getGroundHeight(x, z),
      z,
      color: lifeguardColors[idx % lifeguardColors.length],
      yaw: Math.PI * 0.5,
    });
  });

  const umbrellaColors = [0x264b68, 0x9c4836, 0xc8b48c, 0x3b6354, 0xe8e2d5];
  for (let z = -150; z <= 135; z += 22) {
    if (Math.abs(z - SOUTH_PIER.centerZ) < 18) continue;
    const shore = getShorelineX(z);
    const x = 180 + rng() * Math.max(4, shore - 192);
    beachProps.push({
      kind: 'umbrella',
      x,
      y: getGroundHeight(x, z),
      z,
      color: umbrellaColors[Math.floor(rng() * umbrellaColors.length)],
      yaw: rng() * Math.PI * 2,
    });
  }

  // 8. Moored luxury yachts in Marina Cove & offshore Atlantic
  const marinaSlips = [
    { x: -88, z: 215, yaw: 0 },
    { x: -62, z: 222, yaw: Math.PI },
    { x: -28, z: 218, yaw: 0 },
    { x: -2, z: 226, yaw: Math.PI },
    { x: 32, z: 216, yaw: 0 },
    { x: 58, z: 224, yaw: Math.PI },
  ];
  for (const s of marinaSlips) {
    yachts.push({
      x: s.x,
      z: s.z,
      yaw: s.yaw,
      length: 13 + rng() * 5,
      accentColor: ART_DECO_ACCENTS[Math.floor(rng() * ART_DECO_ACCENTS.length)],
    });
  }
  // Offshore cruising yachts
  yachts.push(
    { x: 268, z: -45, yaw: 0.25, length: 22, accentColor: 0x2cf3ff },
    { x: 315, z: 65, yaw: -0.4, length: 26, accentColor: 0xff5e8e },
    { x: 255, z: 245, yaw: 1.1, length: 18, accentColor: 0xffcf5c },
  );

  // 9. Traffic intersection waypoint graph (matches exact grid + Key Sol loop)
  const trafficNodes: TrafficNode[] = [];
  const gridNodeId = (ix: number, iz: number) => iz * AVENUE_XS.length + ix;

  for (let iz = 0; iz < STREET_ZS.length; iz++) {
    for (let ix = 0; ix < AVENUE_XS.length; ix++) {
      const neighbors: number[] = [];
      if (ix > 0) neighbors.push(gridNodeId(ix - 1, iz));
      if (ix < AVENUE_XS.length - 1) neighbors.push(gridNodeId(ix + 1, iz));
      if (iz > 0) neighbors.push(gridNodeId(ix, iz - 1));
      if (iz < STREET_ZS.length - 1) neighbors.push(gridNodeId(ix, iz + 1));
      trafficNodes.push({
        id: gridNodeId(ix, iz),
        x: AVENUE_XS[ix],
        z: STREET_ZS[iz],
        neighbors,
      });
    }
  }

  // Connect Key Sol Causeway & island loop into traffic network
  const baseIdx = trafficNodes.length;
  const causewayStreetIdx = STREET_ZS.indexOf(-200);
  const oceanNorthIdx = gridNodeId(AVENUE_XS.length - 1, causewayStreetIdx); // (140, -200)
  const northCausewayStreetIdx = STREET_ZS.indexOf(-380);
  const oceanNorthBayIdx = gridNodeId(AVENUE_XS.length - 1, northCausewayStreetIdx); // (140, -380)

  trafficNodes.push(
    { id: baseIdx + 0, x: 262, z: -200, neighbors: [oceanNorthIdx, baseIdx + 1, baseIdx + 4] },
    { id: baseIdx + 1, x: 262, z: -255, neighbors: [baseIdx + 0, baseIdx + 2] },
    { id: baseIdx + 2, x: 338, z: -255, neighbors: [baseIdx + 1, baseIdx + 3, baseIdx + 10] }, // Links north to Starlight Key!
    { id: baseIdx + 3, x: 338, z: -145, neighbors: [baseIdx + 2, baseIdx + 4] },
    { id: baseIdx + 4, x: 262, z: -145, neighbors: [baseIdx + 3, baseIdx + 0] },
    // Starlight Key island loop + North Bay Causeway + Island Link Bridge
    { id: baseIdx + 5, x: 262, z: -380, neighbors: [oceanNorthBayIdx, baseIdx + 6, baseIdx + 9] },
    { id: baseIdx + 6, x: 262, z: -440, neighbors: [baseIdx + 5, baseIdx + 7] },
    { id: baseIdx + 7, x: 390, z: -440, neighbors: [baseIdx + 6, baseIdx + 8] },
    { id: baseIdx + 8, x: 390, z: -328, neighbors: [baseIdx + 7, baseIdx + 10] },
    { id: baseIdx + 9, x: 262, z: -328, neighbors: [baseIdx + 5, baseIdx + 10] },
    { id: baseIdx + 10, x: 338, z: -328, neighbors: [baseIdx + 8, baseIdx + 9, baseIdx + 2] },
  );
  trafficNodes[oceanNorthIdx].neighbors.push(baseIdx + 0);
  trafficNodes[oceanNorthBayIdx].neighbors.push(baseIdx + 5);

  // Connect Port Sol central gate road into traffic network (dead-end loop at the quay)
  const portBase = trafficNodes.length;
  const marinaStreetIdx = STREET_ZS.indexOf(160);
  const centralMarinaIdx = gridNodeId(AVENUE_XS.indexOf(-470), marinaStreetIdx);
  trafficNodes.push(
    { id: portBase + 0, x: -470, z: 258, neighbors: [centralMarinaIdx] },
  );
  trafficNodes[centralMarinaIdx].neighbors.push(portBase + 0);

  // Connect Emerald Cay island loop (via Emerald Causeway from Key Sol east side!)
  const emBase = trafficNodes.length;
  const keySolEastMid = emBase + 0;
  trafficNodes.push(
    { id: emBase + 0, x: 338, z: -200, neighbors: [baseIdx + 2, baseIdx + 3, emBase + 1] },
    { id: emBase + 1, x: 472, z: -200, neighbors: [keySolEastMid, emBase + 2, emBase + 5] },
    { id: emBase + 2, x: 472, z: -256, neighbors: [emBase + 1, emBase + 3] },
    { id: emBase + 3, x: 596, z: -256, neighbors: [emBase + 2, emBase + 4] },
    { id: emBase + 4, x: 596, z: -144, neighbors: [emBase + 3, emBase + 5] },
    { id: emBase + 5, x: 472, z: -144, neighbors: [emBase + 4, emBase + 1] },
  );
  trafficNodes[baseIdx + 2].neighbors.push(keySolEastMid);
  trafficNodes[baseIdx + 3].neighbors.push(keySolEastMid);

  // Connect Sol Coast International Airport Landside Terminal Drop-Off Loop (-560..-290) off Palmetto Expwy (keeps AI traffic off runway!)
  const airBase = trafficNodes.length;
  const palmettoIdx = AVENUE_XS.indexOf(-740);
  const airNorthLink = gridNodeId(palmettoIdx, STREET_ZS.indexOf(AIRFIELD_LAYOUT.terminalRoadMinZ));
  const airSouthLink = gridNodeId(palmettoIdx, STREET_ZS.indexOf(AIRFIELD_LAYOUT.terminalRoadMaxZ));
  trafficNodes.push(
    { id: airBase + 0, x: AIRFIELD_LAYOUT.terminalRoadX, z: AIRFIELD_LAYOUT.terminalRoadMinZ, neighbors: [airNorthLink, airBase + 1] },
    { id: airBase + 1, x: AIRFIELD_LAYOUT.terminalRoadX, z: AIRFIELD_LAYOUT.terminalRoadMaxZ, neighbors: [airSouthLink, airBase + 0] },
  );
  trafficNodes[airNorthLink].neighbors.push(airBase + 0);
  trafficNodes[airSouthLink].neighbors.push(airBase + 1);

  // Connect Pelican Reef Lighthouse Cay loop (via Pelican Causeway from Starlight Key & Pelican-Emerald Bridge!)
  const pelBase = trafficNodes.length;
  const starlightEastMid = pelBase + 0;
  trafficNodes.push(
    { id: pelBase + 0, x: 390, z: -380, neighbors: [baseIdx + 7, baseIdx + 8, pelBase + 1] },
    { id: pelBase + 1, x: 472, z: -380, neighbors: [starlightEastMid, pelBase + 2, pelBase + 5] },
    { id: pelBase + 2, x: 472, z: -440, neighbors: [pelBase + 1, pelBase + 3] },
    { id: pelBase + 3, x: 596, z: -440, neighbors: [pelBase + 2, pelBase + 4] },
    { id: pelBase + 4, x: 596, z: -328, neighbors: [pelBase + 3, pelBase + 6] },
    { id: pelBase + 5, x: 472, z: -328, neighbors: [pelBase + 1, pelBase + 6] },
    { id: pelBase + 6, x: 534, z: -328, neighbors: [pelBase + 4, pelBase + 5, pelBase + 7] },
    { id: pelBase + 7, x: 534, z: -256, neighbors: [emBase + 2, emBase + 3, pelBase + 6] },
  );
  trafficNodes[baseIdx + 7].neighbors.push(starlightEastMid);
  trafficNodes[baseIdx + 8].neighbors.push(starlightEastMid);
  trafficNodes[emBase + 2].neighbors.push(pelBase + 7);
  trafficNodes[emBase + 3].neighbors.push(pelBase + 7);

  // Connect Biscayne Expressway + suburban town (north plains) into traffic network:
  // highway chain from Avenue -200's north grid node → boulevard → estates gate
  // loop + trailer-park gravel grid (dead-end cul-de-sacs at street termini).
  {
    const tBase = trafficNodes.length;
    const rimIdx = gridNodeId(AVENUE_XS.indexOf(-200), STREET_ZS.indexOf(-740));
    const tn = (
      x: number,
      z: number,
      neighbors: number[],
    ) => trafficNodes.push({ id: tBase + trafficNodes.length - tBase, x, z, neighbors });
    const N = (off: number) => tBase + off;
    tn(-200, -770, [rimIdx, N(1)]);
    tn(-200, -855, [N(0), N(2)]);
    tn(-200, -1080, [N(1), N(3), N(4), N(7)]);
    tn(-420, -1080, [N(2), N(5), N(15)]);
    tn(-20, -1080, [N(2), N(6)]);
    tn(-500, -1080, [N(3)]);
    tn(100, -1080, [N(4)]);
    tn(-200, -1102, [N(2), N(8)]);
    tn(-200, -1165, [N(7), N(9), N(10)]);
    tn(-420, -1165, [N(8), N(10), N(11)]);
    tn(-20, -1165, [N(8), N(9), N(12)]);
    tn(-420, -1245, [N(9), N(13)]);
    tn(-20, -1245, [N(10), N(14)]);
    tn(-420, -1298, [N(11)]);
    tn(-20, -1298, [N(12)]);
    // Trailer park: boulevard link (15) → entrance drive (16) → gravel grid.
    // Offsets: 15(-260,-1080) 16(-260,-1030) 17(-450,-1030) 18(-450,-985)
    // 19(-310,-985) 20(-310,-1030) 21(-260,-985) 22(10,-985) 23(10,-1030)
    // 24(70,-985) 25(70,-1030)
    tn(-260, -1080, [N(3), N(2), N(16)]);
    tn(-260, -1030, [N(15), N(20), N(23)]);
    tn(-450, -1030, [N(20), N(18)]);
    tn(-450, -985, [N(17), N(19)]);
    tn(-310, -985, [N(18), N(21), N(20)]);
    tn(-310, -1030, [N(19), N(17), N(16)]);
    tn(-260, -985, [N(19), N(22)]);
    tn(10, -985, [N(21), N(24), N(23)]);
    tn(10, -1030, [N(22), N(25), N(16)]);
    tn(70, -985, [N(22), N(25)]);
    tn(70, -1030, [N(24), N(23)]);
    // Cul-de-sac lane + bulb off the -1245 estate street (dead-end turnaround).
    tn(TOWN.culDeSac.x, TOWN.culDeSac.streetZ, [N(11), N(12), N(27)]);
    tn(TOWN.culDeSac.x, TOWN.culDeSac.bulbZ, [N(26)]);
    // Arena loop: up the west drive, along the north drive to the expressway, and back down the east drive.
    const west = gridNodeId(AVENUE_XS.indexOf(-650), 0), east = gridNodeId(AVENUE_XS.indexOf(-380), 0);
    tn(-650, NORTH_DRIVE, [west, N(29)]);
    tn(-380, NORTH_DRIVE, [N(28), N(30), east]);
    tn(-200, NORTH_DRIVE, [N(29), N(1), N(2)]);
    trafficNodes[west].neighbors.push(N(28));
    trafficNodes[east].neighbors.push(N(29));
    trafficNodes[N(1)].neighbors = trafficNodes[N(1)].neighbors.map((n) => (n === N(2) ? N(30) : n));
    trafficNodes[N(2)].neighbors = trafficNodes[N(2)].neighbors.map((n) => (n === N(1) ? N(30) : n));
    trafficNodes[rimIdx].neighbors.push(N(0));
    const link = (a: number, b: number) => {
      if (!trafficNodes[a].neighbors.includes(b)) trafficNodes[a].neighbors.push(b);
    };
    link(N(2), N(15));
    link(N(3), N(15));
    link(N(11), N(26));
    link(N(12), N(26));
  }

  // 10. Deterministic Street, Park, Beach, Pier & Storefront Props + Tight 2D OBB Colliders!
  //     Every physical outdoor object shares ONE single source of truth for visuals & modern OBB collision!
  const propRng = createRng(773305);
  const halfRoad = ROAD_WIDTH * 0.5;

  // 10a. Sidewalk corner safety bollards (4 corners of every city block)
  for (let bx = 0; bx < AVENUE_XS.length - 1; bx++) {
    for (let bz = 0; bz < STREET_ZS.length - 1; bz++) {
      const midZ = (STREET_ZS[bz] + STREET_ZS[bz + 1]) * 0.5;
      const minX = AVENUE_XS[bx] + avenueHalfWidth(AVENUE_XS[bx], midZ) + 0.4;
      const maxX = AVENUE_XS[bx + 1] - avenueHalfWidth(AVENUE_XS[bx + 1], midZ) - 0.4;
      const minZ = STREET_ZS[bz] + halfRoad + 0.4;
      const maxZ = STREET_ZS[bz + 1] - halfRoad - 0.4;
      const w = maxX - minX;
      const d = maxZ - minZ;
      const cx = (minX + maxX) * 0.5;
      const cz = (minZ + maxZ) * 0.5;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const x = cx + sx * (w * 0.5 - 1.15);
          const z = cz + sz * (d * 0.5 - 1.15);
          bollards.push({ x, y: getGroundHeight(x, z), z });
          propObbs.push({ cx: x, cz: z, halfW: 0.1, halfD: 0.1, rotY: 0 });
        }
      }
    }
  }

  // 10b. Live Intersection Traffic Signal Gantries & Corner Street Name Signs!
  for (let ix = 0; ix < AVENUE_XS.length; ix++) {
    for (let iz = 0; iz < STREET_ZS.length; iz++) {
      const ax = AVENUE_XS[ix];
      const sz = STREET_ZS[iz];
      if ((ix + iz) % 2 === 0) {
        const z = sz - 9.4;
        const x = ax - avenueHalfWidth(ax, z) - 1.4;
        trafficSignals.push({ x, y: getGroundHeight(x, z), z, phaseOffset: (ix * 3 + iz * 5) * 1.9 });
        propObbs.push({ cx: x, cz: z, halfW: 0.2, halfD: 0.2, rotY: 0 });
      }

      // Readable crossed street-name blades on the opposite sidewalk corner at every single intersection!
      const signZ = ax === 140 ? sz + 9.6 : sz - 9.6;
      const signX = ax === 140 ? ax - 9.6 : ax + avenueHalfWidth(ax, signZ) + 1.6;
      streetSigns.push({
        x: signX,
        y: getGroundHeight(signX, signZ),
        z: signZ,
        avenueName: AVENUE_NAMES[ax] ?? `${ax} AVE`,
        streetName: STREET_NAMES[sz] ?? `${sz} ST`,
        style: ax >= 70 || ax === -20 ? 'coastal' : 'green',
      });
      propObbs.push({ cx: signX, cz: signZ, halfW: 0.12, halfD: 0.12, rotY: 0 });
    }
  }

  // 10c. Readable Neon Hotel & District Marquees + dual support posts
  const marqueeSpecs: OutdoorMarqueeSpec[] = [
    { title: 'HOTEL SOLAIRE', sub: 'OCEAN DRIVE · ART DECO', bg: '#1e102b', fg: '#ff6ca8', acc: '#2cf3ff', x: 127, z: -36 },
    { title: 'THE FLAMINGO', sub: 'ROOFTOP LOUNGE & BAR', bg: '#161b30', fg: '#ffd166', acc: '#ff4d8d', x: 125, z: 25 },
    { title: 'PALM ROYALE', sub: 'SOUTH BEACH SUITES', bg: '#0e242c', fg: '#46f7b4', acc: '#ffcf5c', x: 125, z: 94 },
    { title: 'CLUB NEON', sub: 'OPEN LATE · LIVE SYNTH', bg: '#180c2e', fg: '#2cf3ff', acc: '#ff2e93', x: -5, z: -65 },
    { title: 'VELVET PALMS', sub: 'MIDTOWN NIGHTCLUB', bg: '#220f24', fg: '#ff70a6', acc: '#ffe066', x: -5, z: 25 },
    { title: 'MARINA CLUB', sub: 'YACHT CHARTERS & GRILL', bg: '#0c2032', fg: '#72efdd', acc: '#ffb703', x: 12, z: 145 },
    { title: 'WYNWOOD WALLS', sub: 'STREET ART · GALLERIES', bg: '#1a1030', fg: '#ffcf5c', acc: '#ff2e93', x: -185, z: -245 },
    { title: 'GROVE LOFTS', sub: 'STUDIOS TO LET · RING BELL 4', bg: '#0c182e', fg: '#2cf3ff', acc: '#ff4d8d', x: -275, z: -245 },
    { title: 'CAFE HABANA', sub: 'CORAL HEIGHTS · ESPRESSO', bg: '#2c1610', fg: '#ffd166', acc: '#ff8a3d', x: -275, z: 25 },
    { title: 'BAYSIDE RESORT', sub: 'NORTH BEACH TOWERS', bg: '#0c2233', fg: '#72efdd', acc: '#2cf3ff', x: 125, z: -245 },
  ];
  for (const m of marqueeSpecs) {
    marquees.push(m);
    for (const bz of [-3.2, 3.2]) {
      propObbs.push({ cx: m.x, cz: m.z + bz, halfW: 0.14, halfD: 0.14, rotY: 0 });
    }
  }

  // 10d. Roadside & Rooftop Miami Billboards + heavy steel monopoles
  const bbSpecs = [
    { headline: 'SOLSTICE GT', sub: '0-60 IN 2.6s · OWN THE COAST', a: '#181436', b: '#ff427b', badge: 'SOL MOTORS', x: 151, z: -155, yaw: -0.35 },
    { headline: 'VICE WAVE 98.5', sub: 'NON-STOP SUNSET SYNTH & COASTAL BEATS', a: '#0c1f3a', b: '#00b4d8', badge: 'LIVE ON AIR', x: -101, z: -62, yaw: Math.PI * 0.5 },
    { headline: 'KEY SOL VILLAS', sub: 'PRIVATE ISLAND LIVING ACROSS THE CAUSEWAY', a: '#122938', b: '#18a999', badge: 'LUXURY REALTY', x: 152, z: -188, yaw: 0.25 },
    { headline: 'SOL COLA', sub: 'ICE COLD MIAMI CITRUS REFRESHMENT', a: '#4a1228', b: '#ff8a3d', badge: 'STAY COOL', x: -188, z: 112, yaw: 0.4 },
  ];
  for (const bb of bbSpecs) {
    billboards.push({ ...bb, y: getGroundHeight(bb.x, bb.z) });
    propObbs.push({ cx: bb.x, cz: bb.z, halfW: 0.4, halfD: 0.4, rotY: 0 });
  }

  // 10e. Ocean Drive Sidewalk Cafés & Boardwalk Bougainvillea Stone Planters
  const cafeColors = [0x24463c, 0x8f4030, 0x283e56, 0xc8b99e];
  for (let z = -155; z <= 125; z += 26) {
    if (STREET_ZS.some((sz) => Math.abs(z - sz) < 16)) continue;
    // Skip right in front of Hotel Solaire entrance (z = -62.0)
    if (Math.abs(z - -62.0) > 6.0) {
      sidewalkCafes.push({ x: 129.2, y: SIDEWALK_HEIGHT, z, color: cafeColors[Math.abs(z) % cafeColors.length] });
      propObbs.push({ cx: 129.2, cz: z, halfW: 0.62, halfD: 0.62, rotY: 0 });
    }
    planters.push({ x: 151.0, y: 0.0, z: z + 10 });
    propObbs.push({ cx: 151.0, cz: z + 10, halfW: 0.8, halfD: 2.3, rotY: 0 });
  }

  // 10f. Park & Boardwalk Benches (rotated OBBs!)
  const benchCoords = [
    { x: 16, z: 16, yaw: 0.78 },
    { x: 34, z: 16, yaw: -0.78 },
    { x: 16, z: 34, yaw: 2.35 },
    { x: 34, z: 34, yaw: -2.35 },
    { x: 163.5, z: -55, yaw: Math.PI * 0.5 },
    { x: 163.5, z: 15, yaw: Math.PI * 0.5 },
    { x: 163.5, z: 85, yaw: Math.PI * 0.5 },
  ];
  for (const bc of benchCoords) {
    benches.push({ x: bc.x, y: getGroundHeight(bc.x, bc.z), z: bc.z, yaw: bc.yaw });
    propObbs.push({ cx: bc.x, cz: bc.z, halfW: 1.05, halfD: 0.3, rotY: bc.yaw });
  }

  // 10g. Street-corner Fire Hydrants
  for (const ax of AVENUE_XS) {
    for (const sz of STREET_ZS) {
      if ((ax + sz) % 40 !== 0) continue;
      const hz = sz + 9.2;
      const hx = ax + avenueHalfWidth(ax, hz) + 1.2;
      hydrants.push({ x: hx, y: getGroundHeight(hx, hz), z: hz });
      propObbs.push({ cx: hx, cz: hz, halfW: 0.19, halfD: 0.19, rotY: 0 });
    }
  }

  // 10h. Sol Beach Sun Loungers paired beside every beach umbrella (rotated OBBs!)
  const towelColors = [0xff5e8e, 0x22d3ee, 0xffd166, 0x34d399, 0xa855f7];
  for (const prop of beachProps) {
    if (prop.kind === 'lifeguard') {
      propObbs.push({ cx: prop.x, cz: prop.z, halfW: 1.55, halfD: 1.55, rotY: prop.yaw });
    } else {
      // Umbrella pole (can walk under canopy shade, collides cleanly with the pole!)
      propObbs.push({ cx: prop.x, cz: prop.z, halfW: 0.12, halfD: 0.12, rotY: 0 });
      const tx = prop.x + 1.5;
      const tz = prop.z + 0.8;
      const yaw = Math.PI * 0.5 + (propRng() - 0.5) * 0.35;
      const col = towelColors[Math.abs(Math.round(prop.z)) % towelColors.length];
      loungers.push({ x: tx, y: getGroundHeight(tx, tz) + 0.02, z: tz, yaw, color: col });
      propObbs.push({ cx: tx, cz: tz, halfW: 0.4, halfD: 0.94, rotY: yaw });
    }
  }

  // 10i. Palm Tree Trunks (~150+ palms — tight 0.48m diameter trunk colliders!)
  // Nothing grows or stands on a garage's drive.
  const garageLots = RESPRAY_GARAGES.map(resprayGarageLotRect);
  for (const list of [palms, streetLights]) {
    for (let i = list.length - 1; i >= 0; i--) if (garageLots.some((r) => list[i].x > r.minX && list[i].x < r.maxX && list[i].z > r.minZ && list[i].z < r.maxZ)) list.splice(i, 1);
  }
  // Nor straight in front of a venue's door and sign.
  const venueClearZones: [number, number][] = [
    [126.5, -62.0], [-4.3, -48.4], [-275.4, 8.4], [-186.1, -228.4], [-575.5, -155.0],
    [-125.5, -65.0], [-35.5, 115.0], [-4.5, -245.0], [273.5, -222.0], [-35.5, -605.0],
    [483.5, -200.0], [-215.5, -155.0], [-215.5, -65.0], [124.5, 115.0], [273.5, -405.0],
    [-814.5, -380.0], [-550.5, 224.0], [-483.5, -335.0], [-393.5, -65.0], [56.5, -515.0],
    [483.5, -380.0],
    [-783.5, -480.0], [ARENA_FRONT_DOOR.x, ARENA_FRONT_DOOR.z], [STAGE_DOOR.x, STAGE_DOOR.z],
  ];
  for (let i = palms.length - 1; i >= 0; i--) if (venueClearZones.some(([x, z]) => Math.hypot(palms[i].x - x, palms[i].z - z) < 6.5)) palms.splice(i, 1);
  for (const palm of palms) {
    propObbs.push({ cx: palm.x, cz: palm.z, halfW: 0.24, halfD: 0.24, rotY: 0 });
  }

  // 10i2. Palmetto Estates shade trees, mailboxes & cul-de-sac island (solid trunks/posts).
  for (const tree of TOWN_TREES) {
    propObbs.push({ cx: tree.x, cz: tree.z, halfW: 0.3, halfD: 0.3, rotY: 0 });
  }
  for (const lot of ESTATE_LOTS) {
    const mb = estateMailboxPos(lot);
    propObbs.push({ cx: mb.x, cz: mb.z, halfW: 0.55, halfD: 0.35, rotY: 0 });
  }
  propObbs.push({ cx: TOWN.culDeSac.x, cz: TOWN.culDeSac.bulbZ, halfW: 2.2, halfD: 2.2, rotY: 0 }); // bulb island curb

  // 10j. Streetlight Poles (tight 0.32m pole colliders!)
  for (const sl of streetLights) {
    propObbs.push({ cx: sl.x, cz: sl.z, halfW: 0.16, halfD: 0.16, rotY: 0 });
  }

  // 10k. Coral Park Basketball Hoop Stanchions, Bleachers, Backstop Fences, & Park Architecture/Trees!
  for (const side of [-1, 1]) {
    propObbs.push({ cx: -335, cz: 25 + side * 14.4, halfW: 0.18, halfD: 0.18, rotY: 0 });
  }
  // Coral Park bleachers, court floodlight poles, baseline backstop fences, & NW Mediterranean pergola columns
  propObbs.push(
    { cx: -347.5, cz: 25, halfW: 1.45, halfD: 6.0, rotY: 0 },
    { cx: -335, cz: 8.4, halfW: 8.6, halfD: 0.16, rotY: 0 },
    { cx: -335, cz: 41.6, halfW: 8.6, halfD: 0.16, rotY: 0 },
    { cx: -344.2, cz: 9.2, halfW: 0.22, halfD: 0.22, rotY: 0 },
    { cx: -325.8, cz: 9.2, halfW: 0.22, halfD: 0.22, rotY: 0 },
    { cx: -344.2, cz: 40.8, halfW: 0.22, halfD: 0.22, rotY: 0 },
    { cx: -325.8, cz: 40.8, halfW: 0.22, halfD: 0.22, rotY: 0 },
  );
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      // Coral Park NW Pergola columns (-356, 7)
      propObbs.push({ cx: -356 + sx * 3.6, cz: 7 + sz * 2.6, halfW: 0.28, halfD: 0.28, rotY: 0 });
      // Palm Plaza NW Art Deco Shade Pergola columns (7.5, 7.5)
      propObbs.push({ cx: 7.5 + sx * 4.1, cz: 7.5 + sz * 3.1, halfW: 0.3, halfD: 0.3, rotY: 0 });
    }
  }
  // Palm Plaza SW Chess Tables (5.5, 42.5) & (9.5, 42.5)
  propObbs.push(
    { cx: 5.5, cz: 42.5, halfW: 0.65, halfD: 0.65, rotY: 0 },
    { cx: 9.5, cz: 42.5, halfW: 0.65, halfD: 0.65, rotY: 0 },
  );
  // Grove Botanical Park North Overlook Conservatory planter, Koi Pond boulder banks, & bridge side railings!
  propObbs.push(
    { cx: -515, cz: -86, halfW: 1.1, halfD: 1.1, rotY: 0 },
    { cx: -515, cz: -72.5, halfW: 3.6, halfD: 1.2, rotY: 0 },
    { cx: -515, cz: -57.5, halfW: 3.6, halfD: 1.2, rotY: 0 },
    // Bridge north & south timber handrails so players walk cleanly over the arched deck (never through the sides!)
    { cx: GROVE_BRIDGE.centerX, cz: GROVE_BRIDGE.centerZ - 1.38, halfW: GROVE_BRIDGE.halfSpanX, halfD: 0.14, rotY: 0 },
    { cx: GROVE_BRIDGE.centerX, cz: GROVE_BRIDGE.centerZ + 1.38, halfW: GROVE_BRIDGE.halfSpanX, halfD: 0.14, rotY: 0 },
  );
  // Park Live Oak & Royal Poinciana shade tree trunk colliders across all 3 rebooted parks
  for (const [tx, tz] of [
    // Palm Plaza shade trees (keeping East mission walkway @ (40,25) completely clear!)
    [12, 13], [38, 12], [44, 15], [12, 37], [39, 38], [45, 43], [3, 19], [47, 33],
    // Coral Park shade trees
    [-358, 19], [-358, 34], [-355, 46], [-346, 48], [-322, 47], [-312, 42], [-312, 8], [-324, 3],
    // Grove Botanical Park hillside arboretum trees
    [-535, -82], [-530, -72], [-536, -56], [-530, -45], [-520, -44], [-505, -45],
    [-496, -55], [-494, -68], [-498, -81], [-506, -90], [-525, -90], [-540, -67],
  ] as const) {
    propObbs.push({ cx: tx, cz: tz, halfW: 0.32, halfD: 0.32, rotY: 0 });
  }

  // 10l. South Pier Wooden Railing Bollards
  for (let px = SOUTH_PIER.rampEndX + 6; px <= SOUTH_PIER.endX - 2; px += 14) {
    for (const side of [-5.8, 5.8]) {
      propObbs.push({ cx: px, cz: SOUTH_PIER.centerZ + side * 1.15, halfW: 0.15, halfD: 0.15, rotY: 0 });
    }
  }

  // 10m. What stands outside each venue's front door
  for (const t of [...LAWN_TREES, ...LOT_ISLANDS]) propObbs.push({ cx: t.x, cz: t.z, halfW: 0.35, halfD: 0.35, rotY: 0 });
  propObbs.push(...STOREFRONT_PROPS, ...SQUARE_THINGS);

  // 10n. Club Neon Rear VIP Parking Lot & North Valet Lot: Drivable 3D Nightclub Cars, Floodlight Poles & Entrance Arch!
  //      (Spawned as live drivable VehicleStates in main.ts so players can hop into & drive every VIP lot car!)
  const parkedLotCars: ParkedLotCarSpec[] = [
    { x: 56.6, y: SIDEWALK_HEIGHT + 0.02, z: -87.0, yaw: -Math.PI * 0.5, modelKind: 'gt', paintHex: 0x9c1622 },
    { x: 56.6, y: SIDEWALK_HEIGHT + 0.02, z: -75.0, yaw: -Math.PI * 0.5, modelKind: 'spyder', paintHex: 0xa2aab4 },
    { x: 56.6, y: SIDEWALK_HEIGHT + 0.02, z: -63.0, yaw: -Math.PI * 0.5, modelKind: 'suv', paintHex: 0x161922 },
    { x: 56.6, y: SIDEWALK_HEIGHT + 0.02, z: -36.5, yaw: -Math.PI * 0.5, modelKind: 'jdm', paintHex: 0x1e385c },
    { x: 33.4, y: SIDEWALK_HEIGHT + 0.02, z: -53.0, yaw: Math.PI * 0.5, modelKind: 'coupe', paintHex: 0x9e845c },
    { x: 33.4, y: SIDEWALK_HEIGHT + 0.02, z: -45.0, yaw: Math.PI * 0.5, modelKind: 'ev', paintHex: 0xe8ecf0 },
    { x: 10.0, y: SIDEWALK_HEIGHT + 0.02, z: -93.6, yaw: Math.PI, modelKind: 'gt', paintHex: 0x1a382c },
    // Sol Coast International Airport — Landside Terminal Arrivals Curb & Executive Valet Cars
    { x: -757.5, y: 0.06, z: -512.0, yaw: 0, modelKind: 'ev', paintHex: 0xf4c430 },
    { x: -757.5, y: 0.06, z: -492.0, yaw: 0, modelKind: 'suv', paintHex: 0x181e28 },
    { x: -757.5, y: 0.06, z: -468.0, yaw: 0, modelKind: 'gt', paintHex: 0xe8ecf0 },
    { x: -757.5, y: 0.06, z: -448.0, yaw: 0, modelKind: 'spyder', paintHex: 0x1e385c },
    { x: -757.5, y: 0.06, z: -380.0, yaw: 0, modelKind: 'coupe', paintHex: 0x8c2028 },
  ];
  // Parking lot floodlight poles & VIP Parking entrance arch columns
  for (const [lx, lz] of [
    [47.5, -84.0],
    [47.5, -64.0],
    [47.5, -39.0],
    [22.0, -78.5],
    [59.8, -56.4],
    [59.8, -43.6],
  ] as const) {
    propObbs.push({ cx: lx, cz: lz, halfW: 0.24, halfD: 0.24, rotY: 0 });
  }

  // 10o. Real Urban Streetscape: Green Bike Lanes, Curbside Parallel Parking Bays + Drivable Street Cars,
  //      Restaurant Dining Terraces, City Bike Racks, Metrobus Shelters, Solar Parking Meters,
  //      Twin Trash & Recycling Bins, and Expanded Sidewalk Benches!
  const missionClearZones: [number, number][] = [
    [154.5, 10.0], [154.5, 132.0], [-9.5, -34.0], [34.0, 24.0], [10.0, 175.0],
    [-98.5, -98.5], [-122.0, -276.0], [-314.0, 46.0], [82.0, -278.0], [152.5, -290.0],
    [-172.0, -678.0], [-670.0, -245.0], [154.5, -156.0], [-545.0, -485.0], [-515.0, -65.0],
    [-364.0, 242.0], [-832.0, -222.0], [274.0, -242.0], [505.0, -158.0], [312.0, -384.0],
    [82.0, 18.0], [-186.0, -38.0], [-274.0, 28.0], [-186.0, -268.0], [-726.0, -124.0],
    [-146.0, -695.0], [-124.0, -546.0], [154.5, 68.0], [484.0, -426.0], [582.0, -340.0],
  ];

  const isClearForStreetFurniture = (x: number, z: number, radius: number): boolean => {
    if (isDeepWater(x, z) || isPointOnRoad(x, z, roads, 0.35)) return false;
    // Keep clear of all 21 enterable doorways (generous 5.2m welcome apron)
    for (const [vx, vz] of venueClearZones) {
      if (Math.hypot(x - vx, z - vz) < 5.2 + radius) return false;
    }
    // Keep clear of outdoor mission giver standing positions
    for (const [mx, mz] of missionClearZones) {
      if (Math.hypot(x - mx, z - mz) < 3.6 + radius) return false;
    }
    // Keep clear of building colliders
    for (const box of colliders) {
      if (
        x >= box.minX - radius - 0.25 &&
        x <= box.maxX + radius + 0.25 &&
        z >= box.minZ - radius - 0.25 &&
        z <= box.maxZ + radius + 0.25
      ) {
        return false;
      }
    }
    // Keep clear of already placed outdoor props
    for (const obb of propObbs) {
      const r = Math.max(obb.halfW, obb.halfD) + radius + 0.35;
      if (Math.abs(x - obb.cx) < r && Math.abs(z - obb.cz) < r) {
        return false;
      }
    }
    return true;
  };

  // 10o-1. Protected Green Miami Bike Lanes (1.6m wide painted curb-side lanes on key avenues & cross-streets!)
  const bikeAvenues = [140, 70, -110]; // Ocean Drive, Collins Ave, Biscayne Ave
  for (const ax of bikeAvenues) {
    for (let bz = 0; bz < STREET_ZS.length - 1; bz++) {
      const z1 = STREET_ZS[bz] + 12.5;
      const z2 = STREET_ZS[bz + 1] - 12.5;
      // Dedicated northbound/east-side green bike lane at ax + 6.45 (clear of traffic lanes at ±3.8m!)
      bikeLanes.push({ x1: ax + 6.45, z1, x2: ax + 6.45, z2, width: 1.65 });
      if (ax === 140) {
        // Ocean Drive also has a southbound coastal bike lane on the west curb edge
        bikeLanes.push({ x1: ax - 6.45, z1, x2: ax - 6.45, z2, width: 1.65 });
      }
    }
  }
  const bikeStreets = [160, -20, -290]; // Marina Blvd, 5th St, 24th St · Wynwood
  for (const sz of bikeStreets) {
    for (let bx = 3; bx < AVENUE_XS.length - 1; bx++) {
      const x1 = AVENUE_XS[bx] + 12.5;
      const x2 = AVENUE_XS[bx + 1] - 12.5;
      bikeLanes.push({ x1, z1: sz - 6.45, x2, z2: sz - 6.45, width: 1.65 });
    }
  }

  // 10o-2. Curbside Parallel Parking Bays (painted white T-marks along street edges) + Solar Parking Meters + Drivable Parked Cars!
  const parkingAvenues = [70, -20, -110, -200, -290, -380]; // Collins, Neon, Biscayne, Wynwood, Palm Grove, Coral Way
  const streetCarModels: ParkedLotCarSpec['modelKind'][] = ['coupe', 'ev', 'suv', 'jdm', 'gt', 'spyder'];
  const streetCarPaints = [0xe8ecf0, 0x1e242e, 0x243f60, 0x8c2028, 0x22463a, 0x9c8258, 0x626a74, 0xa8b0ba, 0x383d46, 0x7a4834];
  let curbCarSeed = 0;

  for (const ax of parkingAvenues) {
    const hasEastBikeLane = bikeAvenues.includes(ax);
    for (let bz = 3; bz < STREET_ZS.length - 1; bz++) {
      const z0 = STREET_ZS[bz];
      const z1 = STREET_ZS[bz + 1];
      if (z1 - z0 < 60) continue;
      // Place 3 parallel parking bays per block side (6.4m long x 2.15m wide at ±6.65m — clear of AI traffic at ±3.8m!)
      const sides: (-1 | 1)[] = hasEastBikeLane ? [-1] : [-1, 1];
      for (const side of sides) {
        const bayX = ax + side * 6.65;
        const meterX = ax + side * 9.05;
        const meterZ = z0 + 36;
        if (isClearForStreetFurniture(meterX, meterZ, 0.45)) {
          parkingMeters.push({
            x: meterX,
            y: getGroundHeight(meterX, meterZ),
            z: meterZ,
            yaw: side === 1 ? -Math.PI * 0.5 : Math.PI * 0.5,
          });
          propObbs.push({ cx: meterX, cz: meterZ, halfW: 0.24, halfD: 0.22, rotY: 0 });
        }
        for (let slot = 0; slot < 3; slot++) {
          const bayZ = z0 + 26 + slot * 16;
          if (bayZ > z1 - 22 || avenueHalfWidth(ax, bayZ) > halfRoad) continue; // no parking on the expressway
          parkingBays.push({ x: bayX, z: bayZ, yaw: 0, length: 6.4, width: 2.15 });
          // Populate ~24 realistic drivable curbside parked cars in selected downtown/coastal bays!
          curbCarSeed++;
          if (
            parkedLotCars.length < 31 &&
            curbCarSeed % 5 === 1 &&
            ax >= -290 &&
            ax <= 70 &&
            z0 >= -290 &&
            z0 <= 70
          ) {
            const cY = getGroundHeight(bayX, bayZ) + 0.02;
            parkedLotCars.push({
              x: bayX,
              y: cY,
              z: bayZ,
              yaw: side === 1 ? 0 : Math.PI,
              modelKind: streetCarModels[curbCarSeed % streetCarModels.length],
              paintHex: streetCarPaints[(curbCarSeed * 3) % streetCarPaints.length],
            });
          }
        }
      }
    }
  }
  // E-W Street Parallel Parking Bays on 1st St (70), 12th St (-110), Causeway Blvd (-200)
  for (const sz of [70, -110, -200]) {
    for (let bx = 4; bx < AVENUE_XS.length - 1; bx++) {
      const x0 = AVENUE_XS[bx];
      const x1 = AVENUE_XS[bx + 1];
      if (x1 - x0 < 60) continue;
      const bayZ = sz + 6.65;
      for (let slot = 0; slot < 2; slot++) {
        const bayX = x0 + 28 + slot * 22;
        if (bayX > x1 - 22) continue;
        parkingBays.push({ x: bayX, z: bayZ, yaw: Math.PI * 0.5, length: 6.4, width: 2.15 });
      }
    }
  }

  // 10o-3. Sidewalk Restaurant Terraces (teak deck, planter rail, tables, chairs, umbrellas & warm night lanterns!)
  //        Placed along building frontages (±13.3m from avenue center) across ALL vibrant dining districts!
  const terraceColors = [0x24483e, 0x8c3f2f, 0xc8b89a, 0x273d56, 0x6b4b34, 0x38524a];
  const diningAvenues = [140, 70, -20, -110, -200, -290, -380];
  let terraceIdx = 0;
  for (const ax of diningAvenues) {
    for (let bz = 3; bz < STREET_ZS.length - 1; bz++) {
      const z0 = STREET_ZS[bz];
      const z1 = STREET_ZS[bz + 1];
      const zMid = (z0 + z1) * 0.5;
      // Skip open park blocks & stadium where no restaurant frontage sits
      const sides: (-1 | 1)[] = ax === 140 ? [-1] : [-1, 1];
      for (const side of sides) {
        for (const zOff of [-14, 14]) {
          const tx = ax + side * 13.35;
          const tz = zMid + zOff;
          // Keep terraces on urban/coastal walkable core (-380..140, -380..160)
          if (tz < -370 || tz > 148) continue;
          if (!isClearForStreetFurniture(tx, tz, 1.9)) continue;
          // Only place every other candidate outside Ocean Drive/Neon Strip so streets have lively natural rhythm
          terraceIdx++;
          if (ax !== 140 && ax !== -20 && terraceIdx % 2 !== 0) continue;
          const yaw = side === 1 ? -Math.PI * 0.5 : Math.PI * 0.5;
          terracePatios.push({
            x: tx,
            y: getGroundHeight(tx, tz),
            z: tz,
            yaw,
            color: terraceColors[terraceIdx % terraceColors.length],
          });
          // Tight OBB collider matching terrace platform (3.4m along street Z, 1.72m deep along X)
          propObbs.push({ cx: tx, cz: tz, halfW: 0.92, halfD: 1.72, rotY: 0 });
        }
      }
    }
  }

  // 10o-4. City Bike Racks with Parked Miami Cruisers (along bike lanes, parks, cafés & boardwalk!)
  const bikeRackAvenues = [140, 70, -20, -110, -200, -290];
  for (const ax of bikeRackAvenues) {
    for (let bz = 4; bz < STREET_ZS.length - 1; bz++) {
      const zMid = (STREET_ZS[bz] + STREET_ZS[bz + 1]) * 0.5;
      const side = (ax + bz) % 2 === 0 ? -1 : 1;
      const rx = ax === 140 ? 151.4 : ax + side * 9.65;
      const rz = zMid + 8;
      if (!isClearForStreetFurniture(rx, rz, 0.95)) continue;
      const yaw = ax === 140 ? Math.PI * 0.5 : side === 1 ? Math.PI * 0.5 : -Math.PI * 0.5;
      bikeRacks.push({ x: rx, y: getGroundHeight(rx, rz), z: rz, yaw });
      propObbs.push({ cx: rx, cz: rz, halfW: 0.55, halfD: 1.05, rotY: 0 });
    }
  }

  // 10o-5. Modern Glass Metrobus Stop Shelters on Major Transit Avenues (Collins, Biscayne, Wynwood, Coral Way, Marina Blvd)
  const busStopSpots: { x: number; z: number; yaw: number }[] = [
    { x: 70 - 9.75, z: -142, yaw: Math.PI * 0.5 },
    { x: 70 + 9.75, z: 38, yaw: -Math.PI * 0.5 },
    { x: 70 + 9.75, z: -322, yaw: -Math.PI * 0.5 },
    { x: -110 - 9.75, z: -142, yaw: Math.PI * 0.5 },
    { x: -110 + 9.75, z: 38, yaw: -Math.PI * 0.5 },
    { x: -110 - 9.75, z: -322, yaw: Math.PI * 0.5 },
    { x: -110 + 9.75, z: 124, yaw: -Math.PI * 0.5 },
    { x: -20 - 9.75, z: -142, yaw: Math.PI * 0.5 },
    { x: -20 + 9.75, z: -322, yaw: -Math.PI * 0.5 },
    { x: -200 - 9.75, z: 38, yaw: Math.PI * 0.5 },
    { x: -200 + 9.75, z: -322, yaw: -Math.PI * 0.5 },
    { x: -290 - 9.75, z: -142, yaw: Math.PI * 0.5 },
    { x: -380 + 9.75, z: -142, yaw: -Math.PI * 0.5 },
    { x: -380 - 9.75, z: 38, yaw: Math.PI * 0.5 },
    { x: -245, z: 160 - 9.75, yaw: 0 },
    { x: 25, z: 160 - 9.75, yaw: 0 },
  ];
  for (const bs of busStopSpots) {
    if (!isClearForStreetFurniture(bs.x, bs.z, 1.2)) continue;
    busShelters.push({ x: bs.x, y: getGroundHeight(bs.x, bs.z), z: bs.z, yaw: bs.yaw });
    const alongZ = Math.abs(Math.sin(bs.yaw)) > 0.5;
    propObbs.push({
      cx: bs.x,
      cz: bs.z,
      halfW: alongZ ? 0.85 : 1.75,
      halfD: alongZ ? 1.75 : 0.85,
      rotY: 0,
    });
  }

  // 10o-6. Twin Coastal Trash & Recycling Bins + Extra Sidewalk Benches across busy blocks!
  for (const ax of [140, 70, -20, -110, -200, -290, -380]) {
    for (const sz of [-380, -290, -200, -110, -20, 70, 160]) {
      // Corner trash & recycling duo near crosswalks
      const tx = ax === 140 ? ax - 9.3 : ax + 9.3;
      const tz = sz === 160 ? sz - 13.8 : sz + 13.8;
      if (isClearForStreetFurniture(tx, tz, 0.72)) {
        const yaw = ax === 140 ? Math.PI * 0.5 : -Math.PI * 0.5;
        trashBins.push({ x: tx, y: getGroundHeight(tx, tz), z: tz, yaw });
        propObbs.push({ cx: tx, cz: tz, halfW: 0.36, halfD: 0.62, rotY: 0 });
      }
      // Mid-block sidewalk bench along avenues
      if (sz < 160) {
        const bx = ax === 140 ? 151.6 : ax - 9.35;
        const bz = sz + 45;
        if (isClearForStreetFurniture(bx, bz, 1.15)) {
          const byaw = ax === 140 ? -Math.PI * 0.5 : Math.PI * 0.5;
          benches.push({ x: bx, y: getGroundHeight(bx, bz), z: bz, yaw: byaw });
          propObbs.push({ cx: bx, cz: bz, halfW: 0.34, halfD: 1.05, rotY: 0 });
        }
      }
    }
  }

  // Keep the precinct secure yard clear of procedurally scattered palms (patrol
  // parking, the egress aisle, and rotor clearance over the Air-1 pad).
  for (let i = palms.length - 1; i >= 0; i--) {
    const p = palms[i];
    if (
      p.x > PRECINCT_YARD.fenceMinX - 1 &&
      p.x < PRECINCT_YARD.fenceMaxX + 1 &&
      p.z > PRECINCT_YARD.fenceMinZ - 1 &&
      p.z < PRECINCT_YARD.fenceMaxZ + 1
    ) {
      palms.splice(i, 1);
    }
  }

  // Palms along the verge inside each island's ring road
  for (const g of ISLAND_GARDENS) {
    const inset = 1.5;
    const spots: [number, number][] = [];
    for (let x = g.minX + 7; x < g.maxX - 4; x += 15) spots.push([x, g.minZ + inset], [x + 6, g.maxZ - inset]);
    for (let z = g.minZ + 9; z < g.maxZ - 6; z += 15) spots.push([g.minX + inset, z], [g.maxX - inset, z + 5]);
    for (const [x, z] of spots) {
      const blocked =
        colliders.some((c) => x > c.minX - 2 && x < c.maxX + 2 && z > c.minZ - 2 && z < c.maxZ + 2) ||
        propObbs.some((o) => Math.hypot(o.cx - x, o.cz - z) < Math.max(o.halfW, o.halfD) + 2) ||
        garageLots.some((r) => x > r.minX && x < r.maxX && z > r.minZ && z < r.maxZ) ||
        // keep the way from the road to each front door open
        buildings.some((b) => Math.abs(b.z - z) < 5 && Math.abs(b.x - x) < 40);
      if (blocked) continue;
      palms.push({
        x,
        y: getGroundHeight(x, z),
        z,
        height: 8.5 + Math.abs(Math.sin(x * 3.1 + z)) * 3.5,
        leanX: Math.sin(x + z * 1.7) * 0.08,
        leanZ: Math.cos(x * 1.3 - z) * 0.08,
        seed: Math.abs(x * 7 + z * 13) % 100,
      });
    }
  }

  const landscape = planLandscape({
    avenueXs: AVENUE_XS,
    streetZs: STREET_ZS,
    roadWidth: ROAD_WIDTH,
    buildings,
    colliders,
    propObbs,
    reserved: [...UNPLANTED_GROUND, ...garageLots, { minX: 314, maxX: 338, minZ: -396, maxZ: -372 }], // and the Starlight Key helipad
    gardens: ISLAND_GARDENS,
    groves: GROVES,
    roads,
    districtAt: (x, z) => getDistrictAt(x, z).id,
  });
  for (const tree of landscape.trees) {
    propObbs.push({ cx: tree.x, cz: tree.z, halfW: 0.3, halfD: 0.3, rotY: 0 });
  }

  return {
    avenueXs: AVENUE_XS,
    streetZs: STREET_ZS,
    roadWidth: ROAD_WIDTH,
    sidewalkWidth: SIDEWALK_WIDTH,
    roads,
    buildings,
    colliders,
    propObbs,
    palms,
    landscape,
    streetLights,
    yachts,
    beachProps,
    benches,
    planters,
    sidewalkCafes,
    hydrants,
    loungers,
    bollards,
    trafficSignals,
    streetSigns,
    billboards,
    marquees,
    terracePatios,
    bikeRacks,
    busShelters,
    parkingMeters,
    trashBins,
    parkingBays,
    bikeLanes,
    parkedLotCars,
    trafficNodes,
    districts: DISTRICTS,
  };
}
