import type { AABB } from '../core/math';
import type { RoadSegment } from './types';

/**
 * Sol Coast Arena and everything round it: the roads that reach it, a five-level garage, the open car
 * parks and the truck yard. One source for what is drawn, what is solid and where cars may drive.
 *
 * The ground here is the flat northern plain, 0.35 m above the sea.
 */
export const ARENA_GROUND = 0.35;

export interface Area { minX: number; maxX: number; minZ: number; maxZ: number }

/** Everything between the city's edge and the trailer park, kept clear of wild trees. */
export const ARENA_SITE: Area = { minX: -768, maxX: -221, minZ: -924, maxZ: -752 };

/** The building. Its front doors face east, across the plaza to the garage; trucks unload at the west end. */
export const ARENA_HALL: Area & { height: number } = { minX: -540, maxX: -412, minZ: -888, maxZ: -788, height: 31 };
export const ARENA_CENTRE = { x: -476, z: -838 };
export const ARENA_FRONT_DOOR = { x: -409.6, z: -838 };
/** The door the players and the crew use, beside the loading dock. */
export const STAGE_DOOR = { x: -541.9, z: -850 };

export const NORTH_DRIVE = -915;
const WEST_DRIVE = -650, EAST_DRIVE = -380, DRIVE_WIDTH = 12, STREET_EDGE = -747.5;
export const ARENA_ROADS: readonly RoadSegment[] = [
  { x1: WEST_DRIVE, z1: STREET_EDGE, x2: WEST_DRIVE, z2: NORTH_DRIVE, width: DRIVE_WIDTH, flush: true },
  { x1: EAST_DRIVE, z1: STREET_EDGE, x2: EAST_DRIVE, z2: NORTH_DRIVE, width: DRIVE_WIDTH, flush: true },
  { x1: WEST_DRIVE, z1: NORTH_DRIVE, x2: -216.5, z2: NORTH_DRIVE, width: DRIVE_WIDTH, flush: true },
];

// ─── The garage ─────────────────────────────────────────────────────────────
/** Two rows of cars and the aisle between them. */
const BAY = 18.3, STALL_WIDTH = 2.6, STALL_DEPTH = 5.5, AISLE = BAY - 2 * STALL_DEPTH;
export const PARKING = { bay: BAY, stallWidth: STALL_WIDTH, stallDepth: STALL_DEPTH, aisle: AISLE } as const;

export const GARAGE = {
  minX: -360, maxX: -240, minZ: -890.2, maxZ: -817,
  /** Decks above the ground, the open roof included. */
  decks: 4,
  storey: 3.2,
  bays: 4,
  /** Width of the lanes along the two ends that join the aisles. */
  endLane: 8,
} as const;
export const GARAGE_MIDDLE_Z = GARAGE.minZ + 2 * BAY;
export const deckY = (level: number): number => ARENA_GROUND + level * GARAGE.storey;
export const GARAGE_ROOF = deckY(GARAGE.decks);
/** Two-way ramps between the middle bays. Each climbs one level from `foot` to `head`, one above the other. */
export const GARAGE_RAMPS = [{ foot: -352, head: -324 }, { foot: -248, head: -276 }] as const;
export const RAMP_HALF = 4;
/** Middles of the drive-in openings in the west wall. */
export const GARAGE_GATES = [1, 2].map((i) => GARAGE.minZ + BAY * (i + 0.5));
export const GATE_HALF = 3.6;
/** The way in on foot, by the stairs. */
export const GARAGE_FOOT_GATE = { minZ: -830, maxZ: -827.2 };

/** Stairs in the south-west corner: up along the south wall to a half landing, then back. */
export const GARAGE_STAIR = { minX: -359.7, maxX: -352.6, minZ: -822.3, maxZ: -817.2, top: -357.9, bottom: -354.6, middleZ: -819.75 } as const;

const within = (a: { minX: number; maxX: number; minZ: number; maxZ: number }, x: number, z: number): boolean => x > a.minX && x < a.maxX && z > a.minZ && z < a.maxZ;
export const inGarage = (x: number, z: number): boolean => within(GARAGE, x, z);

/** How high somebody or something can step without climbing. */
const STEP = 0.9;

/**
 * The highest garage floor, ramp or stair that something at height `y` stands on, or null where only
 * the ground is below it.
 */
export function garageFloor(x: number, z: number, y: number): number | null {
  if (y < ARENA_GROUND - 0.5 || !inGarage(x, z)) return null;
  const reach = y + STEP;
  let best = -Infinity;
  const offer = (h: number): void => { if (h <= reach && h > best) best = h; };
  const s = GARAGE_STAIR;
  if (within(s, x, z) && x < s.bottom) {
    for (let k = 0; k < GARAGE.decks; k++) {
      const half = deckY(k) + GARAGE.storey / 2;
      if (x < s.top) { offer(half); continue; }
      const up = (s.bottom - x) / (s.bottom - s.top);
      if (z > s.middleZ) offer(deckY(k) + (GARAGE.storey / 2) * up);
      else offer(half + (GARAGE.storey / 2) * (1 - up));
    }
    return best > ARENA_GROUND ? best : null;
  }
  if (Math.abs(z - GARAGE_MIDDLE_Z) < RAMP_HALF) {
    for (const r of GARAGE_RAMPS) {
      const t = (x - r.foot) / (r.head - r.foot);
      if (t < 0 || t > 1) continue;
      for (let k = 0; k < GARAGE.decks; k++) offer(deckY(k + t));
      return best > ARENA_GROUND ? best : null;
    }
  }
  for (let k = 1; k <= GARAGE.decks; k++) offer(deckY(k));
  return best > ARENA_GROUND ? best : null;
}

/** Which garage level something at this height is on; 0 is the ground. */
export const garageLevel = (y: number): number => Math.max(0, Math.min(GARAGE.decks, Math.round((y - ARENA_GROUND) / GARAGE.storey)));

// ─── Parking ────────────────────────────────────────────────────────────────
export interface Stall {
  x: number;
  z: number;
  /** Ground or deck height. */
  y: number;
  /** Garage level, or -1 out in the open. */
  level: number;
  /** Which way the closed end of the space points: -1 north, 1 south. */
  end: 1 | -1;
}

export interface CarPark extends Area { id: string; bays: number; /** Sides with a lane that joins the aisles. */ lanes: number; }

/** Open car parks, with aisles running east and west. */
export const CAR_PARKS: readonly CarPark[] = [
  { id: 'west', minX: -762, maxX: -660, minZ: -904, maxZ: -757.6, bays: 8, lanes: 8 },
  { id: 'players', minX: -640, maxX: -590, minZ: -904, maxZ: -757.6, bays: 8, lanes: 8 },
  { id: 'south', minX: -368, maxX: -236, minZ: -800, maxZ: -763.4, bays: 2, lanes: 8 },
];
/** Short drives from the road to a car park. */
export const LOT_DRIVES: readonly Area[] = [
  ...[1, 6].flatMap((i) => { const z = -904 + BAY * (i + 0.5); return [{ minX: -661, maxX: -655, minZ: z - 3.6, maxZ: z + 3.6 }, { minX: -645, maxX: -639, minZ: z - 3.6, maxZ: z + 3.6 }]; }),
  ...[0, 1].map((i) => { const z = -800 + BAY * (i + 0.5); return { minX: -375, maxX: -367, minZ: z - 3.6, maxZ: z + 3.6 }; }),
  ...GARAGE_GATES.map((z) => ({ minX: -375, maxX: -359.8, minZ: z - GATE_HALF, maxZ: z + GATE_HALF })),
  // Trucks come off the north drive into the yard.
  { minX: -574, maxX: -560, minZ: -910, maxZ: -887 },
];
/** Where the trucks and the team buses stand, west of the building. */
export const TRUCK_YARD: Area = { minX: -586, maxX: -541, minZ: -888, maxZ: -788 };
export const PLAZA: Area = { minX: -412, maxX: -386, minZ: -905, maxZ: -757 };

const rowsOf = (p: CarPark): { z: number; end: 1 | -1 }[] => Array.from({ length: p.bays }, (_, i) => p.minZ + BAY * (i + 0.5)).flatMap((z) => [
  { z: z - AISLE / 2 - STALL_DEPTH / 2, end: -1 as const }, { z: z + AISLE / 2 + STALL_DEPTH / 2, end: 1 as const },
]);

/** Every parking space. */
export const STALLS: readonly Stall[] = (() => {
  const out: Stall[] = [];
  const row = (x0: number, x1: number, z: number, y: number, level: number, end: 1 | -1): void => {
    const n = Math.floor((x1 - x0 + 0.01) / STALL_WIDTH), pad = (x1 - x0 - n * STALL_WIDTH) / 2;
    for (let i = 0; i < n; i++) out.push({ x: x0 + pad + (i + 0.5) * STALL_WIDTH, z, y, level, end });
  };
  const g = GARAGE, garage: CarPark = { id: 'garage', minX: g.minX, maxX: g.maxX, minZ: g.minZ, maxZ: g.maxZ, bays: g.bays, lanes: g.endLane };
  for (let level = 0; level <= g.decks; level++) for (const { z, end } of rowsOf(garage)) {
    const middle = Math.abs(z - GARAGE_MIDDLE_Z) < STALL_DEPTH;
    // Between the ramps only the middle of the strip is left for cars.
    row(middle ? -313 : g.minX + g.endLane, middle ? -287 : g.maxX - g.endLane, z, deckY(level), level, end);
  }
  for (const p of CAR_PARKS) for (const { z, end } of rowsOf(p)) row(p.minX + p.lanes, p.maxX - p.lanes, z, ARENA_GROUND, -1, end);
  return out;
})();

export interface ParkedCar {
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Which body and which colour, as plain numbers. */
  look: number;
  /** Only there on the night of an event. */
  event: boolean;
  collider: AABB;
}

const scatter = (n: number): number => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
const NOWHERE: readonly [number, number] = [9e9, 9e9];
const levelSpan = (level: number): readonly [number, number] => (level < 0 ? [-9, 60] : [level === 0 ? -9 : deckY(level) - 1.2, deckY(level) + 1.9]);

/** Cars belonging to staff, players and guests. Some spaces always stay free. */
export const PARKED_CARS: readonly ParkedCar[] = STALLS.flatMap((s, i) => {
  const roll = scatter(i), roof = s.level === GARAGE.decks, full = roof ? 0.4 : 0.86, quiet = roof ? 0.03 : s.level < 0 ? 0.07 : 0.2 - s.level * 0.04;
  if (roll > full) return [];
  const nose = scatter(i + 7000) < 0.72 ? s.end : (-s.end as 1 | -1), x = s.x + (scatter(i + 3000) - 0.5) * 0.24, z = s.z + (scatter(i + 5000) - 0.5) * 0.3;
  const event = roll > quiet;
  return [{ x, y: s.y, z, yaw: nose < 0 ? 0 : Math.PI, look: Math.floor(scatter(i + 9000) * 1e6), event, collider: { minX: x - 0.92, maxX: x + 0.92, minZ: z - 2.25, maxZ: z + 2.25, minY: s.y, maxY: s.y + 1.5, level: event ? NOWHERE : levelSpan(s.level) } }];
});
const EVENT_SPANS = PARKED_CARS.map((c) => levelSpan(garageAreaLevel(c)));
function garageAreaLevel(c: { x: number; y: number; z: number }): number { return inGarage(c.x, c.z) ? garageLevel(c.y) : -1; }

/** Event spaces left empty because something else, such as the player's car, stands in them. */
const TAKEN = new Set<number>();
export const spaceTaken = (i: number): boolean => TAKEN.has(i);
/** Fills the car parks for an event, or empties them again. `taken` says where there is no room. */
export function setEventParking(full: boolean, taken: (x: number, y: number, z: number) => boolean = () => false): void {
  TAKEN.clear();
  PARKED_CARS.forEach((c, i) => { if (!c.event) return; if (full && taken(c.x, c.y, c.z)) TAKEN.add(i); c.collider.level = full && !TAKEN.has(i) ? EVENT_SPANS[i] : NOWHERE; });
}

// ─── Solid things ───────────────────────────────────────────────────────────
/** Columns of the garage, in line with the ends of the spaces. */
export const GARAGE_COLUMNS: readonly { x: number; z: number }[] = Array.from({ length: GARAGE.bays - 1 }, (_, i) => GARAGE.minZ + BAY * (i + 1)).flatMap((z) => {
  const xs: number[] = [];
  for (let x = GARAGE.minX + GARAGE.endLane; x <= GARAGE.maxX - GARAGE.endLane + 0.1; x += STALL_WIDTH * 4) xs.push(x);
  return xs.filter((x) => Math.abs(z - GARAGE_MIDDLE_Z) > 1 || (x > -315 && x < -285)).map((x) => ({ x, z }));
});

/** Ticket machines and barriers stand on islands beside the lanes. */
export const GATE_BOOTHS: readonly { x: number; z: number }[] = [{ x: -365, z: GARAGE_MIDDLE_Z }];
export const FLOOD_MASTS: readonly { x: number; z: number }[] = CAR_PARKS.flatMap((p) => {
  const out: { x: number; z: number }[] = [];
  for (let b = 1; b < p.bays; b += 2) for (let x = p.minX + p.lanes + 13; x < p.maxX - p.lanes; x += 31.2) out.push({ x, z: p.minZ + BAY * b });
  return out;
});
/** Row ends in the open car parks: a raised bed with a tree. */
export const LOT_ISLANDS: readonly { x: number; z: number }[] = CAR_PARKS.flatMap((p) => Array.from({ length: p.bays - 1 }, (_, i) => p.minZ + BAY * (i + 1)).flatMap((z) => [p.minX + p.lanes - 1.3, p.maxX - p.lanes + 1.3].map((x) => ({ x, z }))));
/** Royal palms down both sides of the plaza and shade trees on the lawns. */
export const PLAZA_PALMS: readonly { x: number; z: number }[] = [-898, -884, -870, -856, -820, -806, -792, -778, -764].flatMap((z) => [{ x: -390, z }, { x: -404, z: z + 5 }]);
export const LAWN_TREES: readonly { x: number; z: number }[] = [-530, -512, -494, -476, -458, -440, -422].flatMap((x, i) => [{ x, z: -776 + (i % 2) * 6 }, { x: x + 6, z: -898 }]);
export const PLAZA_LAMPS: readonly { x: number; z: number; yaw: number }[] = [
  ...[-890, -862, -814, -786, -762].map((z) => ({ x: -387.2, z, yaw: -Math.PI / 2 })),
  ...[-880, -850, -826, -800, -770].map((z) => ({ x: -372.8, z, yaw: Math.PI / 2 })),
  ...[-880, -840, -800, -765].map((z) => ({ x: -657.2, z, yaw: -Math.PI / 2 })),
  ...[-620, -580, -540, -500, -460, -420, -340, -300, -260].map((x) => ({ x, z: -907.8, yaw: Math.PI })),
];
/** Trucks backed up to the dock and the buses that brought the teams. */
export const YARD_TRUCKS: readonly { x: number; z: number; kind: 'truck' | 'bus'; yaw: number }[] = [
  { x: -550.5, z: -833, kind: 'truck', yaw: -Math.PI / 2 }, { x: -550.5, z: -838, kind: 'truck', yaw: -Math.PI / 2 }, { x: -550.5, z: -828, kind: 'truck', yaw: -Math.PI / 2 },
  { x: -580, z: -806, kind: 'bus', yaw: 0 }, { x: -575, z: -806, kind: 'bus', yaw: 0 },
];

/** Steel fence round the yard, with an opening to the north and one to the players' car park. */
export const YARD_FENCES: readonly Area[] = [
  { minX: -587.2, maxX: -587, minZ: -888, maxZ: -860 }, { minX: -587.2, maxX: -587, minZ: -850, maxZ: -788 },
  { minX: -587.2, maxX: -540, minZ: -788, maxZ: -787.8 },
  { minX: -587.2, maxX: -575, minZ: -888.2, maxZ: -888 }, { minX: -559, maxX: -540, minZ: -888.2, maxZ: -888 },
];

/** Everything on the site that stops a car or a person. */
export const ARENA_COLLIDERS: readonly AABB[] = (() => {
  const out: AABB[] = [], g = GARAGE, s = GARAGE_STAIR, roof = GARAGE_ROOF + 1.1;
  const box = (minX: number, maxX: number, minZ: number, maxZ: number, maxY: number, level?: readonly [number, number]): void => { out.push({ minX, maxX, minZ, maxZ, minY: 0, maxY, ...(level ? { level } : {}) }); };
  // Outside walls. The gates are only open on the ground.
  box(g.minX, g.maxX, g.minZ, g.minZ + 0.3, roof);
  box(g.minX, g.maxX, g.maxZ - 0.3, g.maxZ, roof);
  box(g.maxX - 0.3, g.maxX, g.minZ, g.maxZ, roof);
  let from: number = g.minZ;
  for (const [a, b] of [...GARAGE_GATES.map((z) => [z - GATE_HALF, z + GATE_HALF] as const), [GARAGE_FOOT_GATE.minZ, GARAGE_FOOT_GATE.maxZ] as const]) { box(g.minX, g.minX + 0.3, from, a, roof); from = b; }
  box(g.minX, g.minX + 0.3, from, g.maxZ, roof);
  box(g.minX, g.minX + 0.3, g.minZ, g.maxZ, roof, [2.4, 60]);
  for (const c of GARAGE_COLUMNS) box(c.x - 0.3, c.x + 0.3, c.z - 0.3, c.z + 0.3, GARAGE_ROOF, [-9, GARAGE_ROOF - 0.6]);
  for (const r of GARAGE_RAMPS) {
    const lo = Math.min(r.foot, r.head), hi = Math.max(r.foot, r.head), inward = r.head > r.foot ? 1 : -1, end = (x: number, level: readonly [number, number], out: number) => box(Math.min(x, x + 0.3 * out), Math.max(x, x + 0.3 * out), GARAGE_MIDDLE_Z - RAMP_HALF, GARAGE_MIDDLE_Z + RAMP_HALF, roof, level);
    for (const side of [-1, 1]) { const z = GARAGE_MIDDLE_Z + side * (RAMP_HALF + 0.15); box(lo, hi, z - 0.15, z + 0.15, roof); }
    // Under the top of the lowest ramp, and round the hole in the roof.
    end(r.head, [-9, 1.6], -inward);
    end(r.foot, [GARAGE_ROOF - 0.7, 60], inward);
  }
  box(s.minX, s.bottom, s.minZ - 0.1, s.minZ + 0.1, roof);
  box(s.maxX - 0.1, s.maxX + 0.1, s.minZ, s.maxZ, roof);
  box(s.top, s.bottom, s.middleZ - 0.08, s.middleZ + 0.08, roof);
  box(s.bottom - 0.2, s.bottom, s.minZ, s.middleZ, roof, [-9, 1.2]);
  box(s.bottom - 0.2, s.bottom, s.middleZ, s.maxZ, roof, [GARAGE_ROOF - 0.7, 60]);
  for (const b of GATE_BOOTHS) box(b.x - 1.4, b.x + 1.4, b.z - 1.1, b.z + 1.1, 3);
  for (const t of YARD_TRUCKS) { const long = t.kind === 'truck' ? 8.2 : 6.2, w = 1.35, turned = Math.abs(Math.sin(t.yaw)) > 0.5; box(t.x - (turned ? long : w), t.x + (turned ? long : w), t.z - (turned ? w : long), t.z + (turned ? w : long), 4); }
  for (const f of YARD_FENCES) box(f.minX, f.maxX, f.minZ, f.maxZ, 2.4);
  for (const c of PARKED_CARS) out.push(c.collider);
  return out;
})();
