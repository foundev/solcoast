import type { Uniform } from '../art/people';
import type { PropKind } from '../art/props';
import { ARENA_FRONT_DOOR, STAGE_DOOR } from './arenaSite';
import type { InteriorAABB, InteriorDef, InteriorDoorDef, InteriorNpcDef, InteriorRoomDef } from './interiors';

/**
 * The inside of Sol Coast Arena, in its own space: +Z is the front (east) wall and the floor of the
 * bowl lies in the middle, 34 by 62 m. Three storeys, 4.8 m apart:
 *   0  court level: front hall, court, tunnels, locker rooms, loading dock
 *   1  main concourse, and the lower stand that falls from it to the court
 *   2  upper concourse, and the upper stand that climbs from it
 * Distances from the court are measured by `bowlDistance`, which follows its rounded corners.
 */
export const ARENA_ID = 'sol-arena';
export const CREW_PASS = 'arena-crew';

export type ArenaSet = 'hoops' | 'stage' | 'ring' | 'bare';
/** What the arena is showing. The event schedule writes it; the drawing and the walking code read it. */
export const arenaStage = {
  set: 'hoops' as ArenaSet,
  /** Share of the seats that are taken, 0 to 1: upstairs, and downstairs with the floor. */
  fill: 0,
  fillLow: 0,
  /** Everybody was asked to wear white. */
  whiteOut: false,
  /** How excited the crowd is, 0 to 1. */
  cheer: 0,
  /** 1 with the house lights up, less during a show. */
  lights: 1,
  /** Lines on the scoreboard. */
  board: ['SOL COAST', 'ARENA'] as [string, string],
  /** The turnstiles are locked for somebody without a ticket. */
  gateShut: false,
  /** Where the player is, so what is close can be drawn in full. */
  eye: { x: 0, z: 0, floor: 0 },
  ball: null as { x: number; y: number; z: number } | null,
};

// ─── The bowl ───────────────────────────────────────────────────────────────
export const BOWL = {
  /** Half the floor inside the barrier, and the radius of its corners. */
  hx: 17, hz: 31, corner: 3,
  tread: 0.85, aisle: 0.7,
  /** Lower stand: rows, rise per row, where the walkway along its top begins and ends. */
  lowRows: 12, lowRise: 0.4, lowTop: 10.2, lowBack: 12,
  /** Upper stand: front rail, first row, last row. */
  highFront: 11, highWalk: 12.6, highRows: 11, highRise: 0.5, highBack: 21.95,
  /** Half width of the passages through the upper stand, and of the tunnels through the lower one. */
  passage: 1.2,
  roof: 25,
} as const;
export const STOREY = 4.8;

export type Side = 'x+' | 'x-' | 'z+' | 'z-';
export interface Gap { side: Side; at: number }
const gaps = (side: Side, at: readonly number[]): Gap[] => at.map((a) => ({ side, at: a }));
/** Stairs through the lower stand, each with a doorway to the concourse and a gate to the court. */
export const LOW_AISLES: readonly Gap[] = [...gaps('x+', [-24, -12, 0, 12, 24]), ...gaps('x-', [-24, -12, 0, 12, 24]), ...gaps('z+', [-10, 0, 10]), ...gaps('z-', [-9])];
export const HIGH_AISLES: readonly Gap[] = [...gaps('x+', [-26, -9, 9, 26]), ...gaps('x-', [-26, -9, 9, 26]), ...gaps('z+', [-13, 0, 13]), ...gaps('z-', [-13, 0, 13])];
export const PASSAGES: readonly Gap[] = [...gaps('x+', [-18, 0, 18]), ...gaps('x-', [-18, 0, 18]), ...gaps('z+', [-6.5, 6.5]), ...gaps('z-', [-6.5, 6.5])];
/** Ways onto the court under the west stand: one for trucks and crew, one for the players. */
export const TUNNELS: readonly { min: number; max: number }[] = [{ min: -3, max: 3 }, { min: 8, max: 12 }];

/** How far outside the barrier a spot is; negative on the court. */
export function bowlDistance(x: number, z: number): number {
  const qx = Math.abs(x) - (BOWL.hx - BOWL.corner), qz = Math.abs(z) - (BOWL.hz - BOWL.corner);
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - BOWL.corner;
}
/** The straight side a spot belongs to and its place along it, or null in a corner. */
export function sideOf(x: number, z: number): { side: Side; u: number } | null {
  const qx = Math.abs(x) - (BOWL.hx - BOWL.corner), qz = Math.abs(z) - (BOWL.hz - BOWL.corner);
  if (qx > 0 && qz > 0) return null;
  return qx > qz ? { side: x > 0 ? 'x+' : 'x-', u: z } : { side: z > 0 ? 'z+' : 'z-', u: x };
}
const inGap = (list: readonly Gap[], x: number, z: number, half: number): boolean => { const s = sideOf(x, z); return s !== null && list.some((g) => g.side === s.side && Math.abs(g.at - s.u) < half); };
const inTunnel = (x: number, z: number, room = 0): boolean => z < 0 && TUNNELS.some((t) => x > t.min + room && x < t.max - room);

// ─── Stairs ─────────────────────────────────────────────────────────────────
/** Straight flights. `low` and `high` are where the steps begin and end along Z. */
export interface Flight { floor: number; minX: number; maxX: number; low: number; high: number }
export const FLIGHTS: readonly Flight[] = [
  { floor: 0, minX: 18, maxX: 24, low: 56, high: 47 }, { floor: 0, minX: -24, maxX: -18, low: 56, high: 47 },
  { floor: 1, minX: 43, maxX: 47, low: 10, high: 22 }, { floor: 1, minX: -47, maxX: -43, low: 10, high: 22 },
];
/** Metres at the foot of a flight that still have a full ceiling above them. */
const COVERED = 2;
const headZ = (f: Flight): number => f.low + Math.sign(f.high - f.low) * COVERED;
const flightAt = (f: Flight, x: number, z: number): number | null => { const t = (z - f.low) / (f.high - f.low); return x > f.minX && x < f.maxX && t > 0 && t < 1 ? t * STOREY : null; };

const openAbove = (f: Flight, z: number): boolean => (f.high > f.low ? z > headZ(f) : z < headZ(f));

/** Height of the walking surface above its own storey. */
export function arenaRise(floor: number, x: number, z: number): number {
  for (const f of FLIGHTS) {
    const h = f.floor === floor || (f.floor === floor - 1 && openAbove(f, z)) ? flightAt(f, x, z) : null;
    if (h !== null) return f.floor === floor ? h : h - STOREY;
  }
  const d = bowlDistance(x, z);
  if (floor === 0) return d > 0 && d < BOWL.lowBack && inGap(LOW_AISLES, x, z, BOWL.aisle) ? (Math.min(d, BOWL.lowTop) / BOWL.lowTop) * STOREY : 0;
  if (floor === 1) return d >= BOWL.lowTop ? 0 : (Math.max(d, 0) / BOWL.lowTop) * STOREY - STOREY;
  if (d <= BOWL.highWalk || d >= BOWL.highBack || inGap(PASSAGES, x, z, BOWL.passage + 0.2)) return 0;
  return ((d - BOWL.highWalk) / (BOWL.highBack - BOWL.highWalk)) * BOWL.highRows * BOWL.highRise;
}

/** Lowest height above its storey for the camera's feet, so it never looks out from under the seats. */
export function arenaEyeFloor(floor: number, x: number, z: number): number {
  const d = bowlDistance(x, z);
  if (floor < 2 && d > 0 && d < BOWL.lowBack && Math.abs(x) < 29 && Math.abs(z) < 43 && !(floor === 0 && inTunnel(x, z))) return (Math.min(d, BOWL.lowTop) / BOWL.lowTop) * STOREY - floor * STOREY;
  return arenaRise(floor, x, z);
}

/** The storey somebody belongs to after a step, so stairs lead from one to the next. */
export function arenaFloorAfter(floor: number, x: number, z: number): number {
  for (const f of FLIGHTS) {
    const h = flightAt(f, x, z);
    if (h === null) continue;
    if (floor === f.floor && h > STOREY - 0.35) return floor + 1;
    if (floor === f.floor + 1 && openAbove(f, z) && h < STOREY - 0.65) return floor - 1;
  }
  const d = bowlDistance(x, z);
  if (floor === 0 && d > 0.3 && d < BOWL.lowTop && inGap(LOW_AISLES, x, z, BOWL.aisle)) return 1;
  if (floor === 1 && d < 0.12) return 0;
  return floor;
}

/** What stands on the court for each kind of event. */
export const STAGE_BOX = { minX: -9, maxX: 9, minZ: -28, maxZ: -16, top: 1.4 };
export const RING_BOX = { half: 3.9, top: 1.1 };
export const HOOP_Z = 15.6;
/** Where guests stand or sit on the floor itself. A gangway stays open down the middle. */
export const floorCrowd = (set: ArenaSet): readonly { minX: number; maxX: number; minZ: number; maxZ: number }[] =>
  set === 'stage' ? [{ minX: -13.6, maxX: -1.2, minZ: -12, maxZ: 23 }, { minX: 1.2, maxX: 13.6, minZ: -12, maxZ: 23 }]
    : set === 'ring' ? [-1, 1].flatMap((s) => [{ minX: s > 0 ? 6.4 : -13.6, maxX: s > 0 ? 13.6 : -6.4, minZ: -5, maxZ: 5 }, { minX: -5, maxX: 5, minZ: s > 0 ? 7.4 : -20, maxZ: s > 0 ? 20 : -7.4 }])
      : set === 'hoops' ? [{ minX: -15.4, maxX: -10.4, minZ: -14, maxZ: 14 }, { minX: 12.9, maxX: 15.4, minZ: -14, maxZ: 14 }, ...[-1, 1].flatMap((s) => [-1, 1].map((e) => ({ minX: e > 0 ? 1.6 : -8.8, maxX: e > 0 ? 8.8 : -1.6, minZ: s > 0 ? 18 : -23.4, maxZ: s > 0 ? 23.4 : -18 })))]
        : [];
const SET_SOLIDS: Record<ArenaSet, readonly InteriorAABB[]> = {
  bare: [],
  hoops: [-1, 1].map((s) => ({ minX: -0.7, maxX: 0.7, minZ: s * HOOP_Z - 0.9, maxZ: s * HOOP_Z + 0.9, minY: 0, maxY: 3 })),
  stage: [{ ...STAGE_BOX, minY: 0, maxY: STAGE_BOX.top }, { minX: -9.4, maxX: 9.4, minZ: -13.4, maxZ: -13, minY: 0, maxY: 1.2 }],
  ring: [{ minX: -RING_BOX.half, maxX: RING_BOX.half, minZ: -RING_BOX.half, maxZ: RING_BOX.half, minY: 0, maxY: RING_BOX.top }],
};

/** Seats, rails and barriers: whether a person cannot stand here. */
export function arenaSolid(floor: number, x: number, z: number): boolean {
  const d = bowlDistance(x, z), corner = sideOf(x, z) === null;
  if (floor === 0) {
    if (arenaStage.gateShut && Math.abs(x) < 10.2 && Math.abs(z - TURNSTILE_Z) < 0.6) return true;
    if (Math.abs(x) < 18 && Math.abs(z) < 32) {
      if (d > -0.35 && !inGap(LOW_AISLES, x, z, BOWL.aisle - 0.2) && !inTunnel(x, z, 0.3)) return true;
      const crowd = arenaStage.set === 'ring' || arenaStage.set === 'hoops' || arenaStage.fill > 0 ? floorCrowd(arenaStage.set) : [];
      return [...SET_SOLIDS[arenaStage.set], ...crowd].some((b) => x > b.minX - 0.28 && x < b.maxX + 0.28 && z > b.minZ - 0.28 && z < b.maxZ + 0.28);
    }
    return false;
  }
  if (floor === 1) {
    if (Math.abs(x) > 29 || Math.abs(z) > 43) return false;
    if (corner && d > BOWL.lowBack - 0.3) return true;
    return d < BOWL.lowTop + 0.1 && !inGap(LOW_AISLES, x, z, BOWL.aisle - 0.2);
  }
  if (Math.abs(x) > 39 || Math.abs(z) > 53) return false;
  if (d < BOWL.highFront + 0.35) return true;
  if (d < BOWL.highWalk - 0.05) return false;
  if (inGap(PASSAGES, x, z, BOWL.passage - 0.3)) return false;
  return !(inGap(HIGH_AISLES, x, z, BOWL.aisle - 0.2) && d < BOWL.highBack - 0.4);
}

// ─── Rooms ──────────────────────────────────────────────────────────────────
type Paint = readonly [map: string, floor: InteriorRoomDef['floorPbr'], ceiling: InteriorRoomDef['ceilingStyle']];
const TILE: Paint = ['#2f5a66', 'marble', 'office'], BARE: Paint = ['#4a4d52', 'concrete', 'slab'], SOFT: Paint = ['#5a4a72', 'palm', 'office'], WET: Paint = ['#4f7f86', 'tile_white', 'slab'];
const room = (id: string, name: string, shortLabel: string, floor: number, minX: number, maxX: number, minZ: number, maxZ: number, height: number, [map, floorPbr, ceilingStyle]: Paint, extra: Partial<InteriorRoomDef> = {}): InteriorRoomDef => ({
  id, name, shortLabel, floor, minX, maxX, minZ, maxZ, height, floorColorA: map, floorColorB: map, floorMapTint: map, wallColor: 0xf2ead9, ceilingColor: 0xf4f1ea, lightColor: 0xfff2dc,
  lightIntensity: 1.4, ambientIntensity: 0.8, floorPbr, wallPbr: 'plaster', ceilingStyle, ...extra,
});
const well = (f: Flight) => ({ minX: f.minX, maxX: f.maxX, minZ: Math.min(f.low, f.high), maxZ: Math.max(f.low, f.high) });
/** The hole a flight comes up through. */
export const wellAbove = (f: Flight) => well({ ...f, low: headZ(f) });
const LOBBY_WELLS = FLIGHTS.filter((f) => f.floor === 0).map(wellAbove), SIDE_WELLS = FLIGHTS.filter((f) => f.floor === 1).map(wellAbove);

export const ARENA_ROOMS: InteriorRoomDef[] = [
  room('lobby', 'Front Hall & Box Office', 'FRONT HALL', 0, -29, 29, 43, 64, 4.4, TILE, { ceilingHoles: LOBBY_WELLS }),
  room('team-store', 'Breakers Team Store', 'STORE', 0, 29, 46, 43, 60, 4.2, TILE),
  room('security', 'Arena Security', 'SECURITY', 0, -46, -29, 43, 60, 3.6, BARE, { ceilingStyle: 'office' }),
  room('staff-corridor', 'Staff Corridor', 'STAFF', 0, -34, -29, -43, 43, 3.4, BARE),
  room('officials', 'Referees & First Aid', 'REFEREES', 0, -46, -34, -43, -29, 3.4, WET, { ceilingStyle: 'office' }),
  room('service-hall', 'Service Hall', 'SERVICE HALL', 0, -46, 46, -49, -43, 3.8, BARE),
  room('loading-dock', 'Loading Dock & Stage Door', 'DOCK', 0, -14, 14, -64, -49, 4.5, BARE, { ceilingStyle: 'trusses' }),
  room('home-locker', 'Breakers Locker Room', 'HOME LOCKERS', 0, 14, 32, -62, -49, 3.6, SOFT),
  room('home-showers', 'Breakers Showers & Treatment', 'SHOWERS', 0, 32, 44, -62, -49, 3.4, WET),
  room('visitor-locker', 'Visitors Locker Room', 'VISITORS', 0, -32, -14, -62, -49, 3.4, BARE, { ceilingStyle: 'office' }),
  room('visitor-showers', 'Visitors Showers', 'SHOWERS', 0, -44, -32, -62, -49, 3.4, WET),
  room('green-room', 'Green Room', 'GREEN ROOM', 0, 29, 46, -43, -27, 3.4, SOFT),
  room('service-tunnel', 'Service Tunnel', 'TUNNEL', 0, TUNNELS[0].min, TUNNELS[0].max, -43, -32, 3.6, BARE, { open: true }),
  room('players-tunnel', "Players' Tunnel", 'PLAYERS', 0, TUNNELS[1].min, TUNNELS[1].max, -43, -32, 3.6, BARE, { open: true }),
  room('court', 'Arena Floor', 'FLOOR', 0, -18, 18, -32, 32, 24, ['#a8763f', 'parquet', 'slab'], { open: true, bowl: true }),

  room('bowl', 'Lower Stand', 'LOWER STAND', 1, -29, 29, -43, 43, 20, ['#1d4f5c', 'concrete', 'slab'], { open: true, bowl: true }),
  room('concourse-east', 'Main Concourse, Plaza Side', 'PLAZA SIDE', 1, -44, 44, 43, 64, 4.1, TILE, { floorHoles: LOBBY_WELLS }),
  room('concourse-north', 'Main Concourse, North Side', 'NORTH SIDE', 1, -47, -29, -43, 43, 4.1, TILE, { ceilingHoles: SIDE_WELLS.filter((w) => w.maxX < 0) }),
  room('concourse-south', 'Main Concourse, South Side', 'SOUTH SIDE', 1, 29, 47, -43, 43, 4.1, TILE, { ceilingHoles: SIDE_WELLS.filter((w) => w.minX > 0) }),
  room('concourse-west', 'Main Concourse, Stage Side', 'STAGE SIDE', 1, -44, 44, -57, -43, 4.1, TILE),

  room('upper-bowl', 'Upper Stand', 'UPPER STAND', 2, -39, 39, -53, 53, 15.4, ['#15404c', 'concrete', 'slab'], { open: true, bowl: true }),
  room('upper-east', 'Upper Concourse, Plaza Side', 'PLAZA SIDE', 2, -47, 47, 53, 61, 3.8, TILE),
  room('upper-north', 'Upper Concourse, North Side', 'NORTH SIDE', 2, -47, -39, -53, 53, 3.8, TILE, { floorHoles: SIDE_WELLS.filter((w) => w.maxX < 0) }),
  room('upper-south', 'Upper Concourse, South Side', 'SOUTH SIDE', 2, 39, 47, -53, 53, 3.8, TILE, { floorHoles: SIDE_WELLS.filter((w) => w.minX > 0) }),
  room('upper-west', 'Upper Concourse, Stage Side', 'STAGE SIDE', 2, -47, 47, -61, -53, 3.8, TILE),
];

const FRAME = 0x1f7f8c;
const opening = (axis: 'x' | 'z', coord: number, min: number, max: number, height = 2.6, floor = 0) => ({ axis, coord, min, max, height, floor, frameColor: FRAME });
const ofSide = (g: Gap, low: boolean) => { const half = low ? 1 : BOWL.passage, x = low ? 29 : 39, z = low ? 43 : 53, axis = g.side[0] as 'x' | 'z', far = axis === 'x' ? x : z; return opening(axis, g.side[1] === '+' ? far : -far, g.at - half, g.at + half, 2.5, low ? 1 : 2); };
const DOORWAYS: InteriorDef['doorways'] = [
  opening('x', 29, 46.5, 51.5, 3), opening('x', -29, 46, 47.4), opening('z', 43, -32.6, -31), opening('z', -43, -32.5, -30.5, 2.8), opening('x', -34, -37, -35.6),
  opening('z', -49, -6, 6, 3.6), opening('z', -49, 19, 20.6), opening('z', -49, -20.6, -19), opening('x', 32, -56.4, -54.6), opening('x', -32, -56.4, -54.6), opening('z', -43, 36, 37.6),
  opening('z', -43, TUNNELS[0].min + 0.1, TUNNELS[0].max - 0.1, 3.4), opening('z', -43, TUNNELS[1].min + 0.1, TUNNELS[1].max - 0.1, 3.2), opening('z', -32, TUNNELS[0].min + 0.1, TUNNELS[0].max - 0.1, 3.4), opening('z', -32, TUNNELS[1].min + 0.1, TUNNELS[1].max - 0.1, 3.2),
  ...LOW_AISLES.map((g) => ofSide(g, true)),
  ...[-1, 1].flatMap((s) => [opening('z', 43 * s, 30, 43.4, 3.6, 1), opening('z', 43 * s, -43.4, -30, 3.6, 1), opening('z', 53 * s, 39.6, 46.4, 3.2, 2), opening('z', 53 * s, -46.4, -39.6, 3.2, 2)]),
  ...PASSAGES.map((g) => ofSide(g, false)),
];

const STAFF = 'Staff only. Ask the crew about a pass';
const door = (id: string, label: string, axis: 'x' | 'z', coord: number, min: number, max: number, swingDir: 1 | -1, readerSide: 1 | -1): InteriorDoorDef => ({
  id, label, floor: 0, axis, coord, min, max, height: 2.5, swingDir, readerSide, requiredKeycard: CREW_PASS, lockedPrompt: `${label}: staff only`, lockedToast: `${label} is locked. ${STAFF}.`,
});
const DOORS: InteriorDoorDef[] = [
  door('arena-staff-door', 'Staff Door', 'x', -29, 46, 47.4, -1, 1), door('arena-referees', 'Referees Room', 'x', -34, -37, -35.6, -1, 1),
  door('arena-home-door', 'Breakers Locker Room', 'z', -49, 19, 20.6, -1, 1), door('arena-visitor-door', 'Visitors Locker Room', 'z', -49, -20.6, -19, -1, 1), door('arena-green-door', 'Green Room', 'z', -43, 36, 37.6, 1, -1),
];

// ─── Built-ins ──────────────────────────────────────────────────────────────
/** The gates where tickets are checked, across the front hall. */
export const TURNSTILE_Z = 58;
export const TURNSTILES: readonly number[] = Array.from({ length: 10 }, (_, i) => -9 + i * 2);
export const LOCKER_ROWS: readonly { minX: number; maxX: number; z: number; face: 1 | -1; home: boolean }[] = [
  { minX: 21.6, maxX: 31.6, z: -49.5, face: -1, home: true }, { minX: 14.6, maxX: 31.6, z: -61.5, face: 1, home: true },
  { minX: -31.4, maxX: -21.6, z: -49.5, face: -1, home: false }, { minX: -31.4, maxX: -14.6, z: -61.5, face: 1, home: false },
];
export const STANDS: readonly { x: number; z: number; floor: number; name: string; small: string; face: 1 | -1 }[] = [
  { x: 45.4, z: -28, floor: 1, name: 'CUBANO CORNER', small: 'PRESSED SANDWICHES', face: -1 }, { x: 45.4, z: -6, floor: 1, name: 'HOT DOGS', small: 'FRIES  SODA  BEER', face: -1 }, { x: 45.4, z: 34, floor: 1, name: 'GRILL 305', small: 'BURGERS  WINGS', face: -1 },
  { x: -45.4, z: -28, floor: 1, name: 'PIZZA', small: 'BY THE SLICE', face: 1 }, { x: -45.4, z: -6, floor: 1, name: 'CAFECITO', small: 'COFFEE  PASTELITOS', face: 1 }, { x: -45.4, z: 34, floor: 1, name: 'SNOW CONES', small: 'MANGO  LIME  GUAVA', face: 1 },
  { x: 45.4, z: -20, floor: 2, name: 'HOT DOGS', small: 'FRIES  SODA  BEER', face: -1 }, { x: -45.4, z: -20, floor: 2, name: 'TACOS', small: 'TWO FOR EIGHT', face: 1 },
];
export const COLUMNS: readonly { x: number; z: number }[] = [...[-1, 1].flatMap((s) => [-37, -17, 1, 26, 40].map((z) => ({ x: s * 40.6, z }))), ...[-38, -28, -11, 11, 28, 38].map((x) => ({ x, z: 57.4 })), ...[-38, -20, 10, 38].map((x) => ({ x, z: -49 }))];
const box = (floor: number, minX: number, maxX: number, minZ: number, maxZ: number, maxY = 3): InteriorAABB => ({ floor, minX, maxX, minZ, maxZ, minY: 0, maxY });
const COLLIDERS: InteriorAABB[] = [
  // Turnstiles with a wider gate at each end, and railings on to the walls.
  ...TURNSTILES.map((x) => box(0, x - 0.22, x + 0.22, TURNSTILE_Z - 0.7, TURNSTILE_Z + 0.7, 1.1)), ...[-1, 1].map((s) => box(0, s < 0 ? -28.9 : 10, s < 0 ? -10 : 28.9, TURNSTILE_Z - 0.08, TURNSTILE_Z + 0.08, 1.1)),
  // Box office, on the left before the gates.
  box(0, -25.4, -24.6, 58.3, 63.9, 3),
  // Stairs: sides, the closed space under the top, and rails round the holes.
  ...FLIGHTS.flatMap((f) => { const w = well(f), a = wellAbove(f), back = f.high > f.low, end = back ? w.maxZ : w.minZ; return [
    box(f.floor, w.minX - 0.12, w.minX, w.minZ, w.maxZ), box(f.floor, w.maxX, w.maxX + 0.12, w.minZ, w.maxZ), box(f.floor, w.minX, w.maxX, back ? end : end - 0.12, back ? end + 0.12 : end),
    box(f.floor + 1, w.minX - 0.12, w.minX, a.minZ, a.maxZ, 1.1), box(f.floor + 1, w.maxX, w.maxX + 0.12, a.minZ, a.maxZ, 1.1), box(f.floor + 1, w.minX, w.maxX, back ? a.minZ - 0.12 : a.maxZ, back ? a.minZ : a.maxZ + 0.12, 1.1),
  ]; }),
  ...COLUMNS.map((c) => box(1, c.x - 0.36, c.x + 0.36, c.z - 0.36, c.z + 0.36)),
  ...LOCKER_ROWS.map((l) => box(0, l.minX, l.maxX, l.z - 0.45, l.z + 0.45, 2.2)),
  // Food stands: a counter and two end walls, with the cook behind.
  ...STANDS.flatMap((s) => { const front = s.x + s.face * 1.5, back = s.x - s.face * 1.5; return [box(s.floor, Math.min(front, front - s.face * 0.7), Math.max(front, front - s.face * 0.7), s.z - 3.2, s.z + 3.2, 3), ...[-3.2, 3.05].map((o) => box(s.floor, Math.min(front, back), Math.max(front, back), s.z + o, s.z + o + 0.15, 3))]; }),
  // Shower walls and the ice bath.
  ...[-1, 1].flatMap((s) => [box(0, s > 0 ? 38 : -44, s > 0 ? 44 : -38, -53.1, -52.9, 2.2), box(0, s > 0 ? 38 : -44, s > 0 ? 44 : -38, -56.9, -56.7, 2.2)]), box(0, 33, 35.6, -61.4, -59.4, 1),
  // Dock: road cases and pallets.
  box(0, -13.4, -9.4, -53.2, -49.8, 1.6), box(0, -13, -10.6, -58.6, -56, 1.8), box(0, 9.6, 13.4, -54, -51.4, 1.4),
];

type Put = [PropKind, number, number, number?, number?];
const put = (floor: number, list: readonly Put[]) => list.map(([kind, x, z, rotY = 0, scale = 1]) => ({ kind, x, z, rotY, scale, floor, ...(kind === 'ornate_mirror' ? { y: 1.2 } : {}) }));
const E = -Math.PI / 2, W = Math.PI / 2, N = Math.PI;
const PROPS: InteriorDef['props'] = [
  ...put(0, [
    ['airport_atm_kiosk', 27.8, 62, E], ['airport_queue_barrier', -20.6, 60.6], ['airport_trash_recycling', 12, 63.2, N], ['potted_plant_2', -16.6, 63, 0, 1.4], ['potted_plant_2', 16.6, 63, 0, 1.4], ['airport_fids_board', 0, 43.5],
    ['leaflet_rack', 6, 43.5], ['prop_park_bench', -12, 44.4], ['prop_park_bench', 12, 44.4], ['potted_plant_2', -27.6, 44.6, 0, 1.5], ['potted_plant_2', 27.6, 44.6, 0, 1.5], ['bronze_shark', 0, 50.4, 0, 1.8],
    // Store
    ['airport_newsstand_rack', 34, 44.2], ['airport_newsstand_rack', 38.4, 44.2], ['display_shelves', 45.5, 47, E, 1.2], ['display_shelves', 45.5, 50, E, 1.2], ['display_shelves', 45.5, 53, E, 1.2], ['display_pedestal_glass', 36, 49], ['display_pedestal_glass', 40.5, 49], ['console_table', 36, 53], ['console_table', 40.5, 53], ['hotel_reception_desk', 38, 57.4, N, 0.9], ['ornate_mirror', 30.2, 58.6, W],
    // Security
    ['dispatch_console', -39, 59, N], ['dispatch_console', -42.4, 59, N], ['office_chair', -39, 57.4], ['office_chair', -42.4, 57.4], ['staff_lockers', -45.6, 50, W], ['staff_lockers', -45.6, 48.2, W], ['police_desk', -36, 50.6, 0.0], ['office_chair', -36, 51.8, N], ['water_cooler', -45.6, 53, W], ['cell_bench', -40, 43.6], ['filing_cabinet', -34.6, 59.4, N],
    // Corridor
    ['prop_trash_bin', -33.4, 20], ['hotel_housekeeping_cart', -33.3, 8, W], ['staff_lockers', -33.6, -8, W], ['staff_lockers', -33.6, -10, W], ['linked_seats', -33.5, -20, W], ['water_cooler', -33.7, 30, W],
    // Referees and first aid
    ['hospital_exam_bed', -44.4, -31.4, N], ['medical_monitor_cart', -43, -30.2, N], ['cabinet', -39, -29.4, N], ['staff_lockers', -45.5, -40, W], ['staff_lockers', -45.5, -38, W], ['gallery_bench', -43.6, -39, W], ['hotel_vanity_sink', -38, -42.5], ['police_desk', -36.6, -31.4, E], ['office_chair', -37.8, -31.4, W],
    // Service hall
    ['airport_vending_machine', 26, -43.6, N], ['airport_vending_machine', 27.4, -43.6, N], ['metal_shelves', -40, -43.5, N], ['metal_shelves', -43, -43.5, N], ['prop_trash_bin', 16, -48.4], ['hotel_luggage_cart', -10.6, -44, W], ['cargo_container_stack', 43.6, -46, W], ['warehouse_forklift', 15.4, -44.6, W],
    // Dock
    ['stage_lights', -11.4, -61.6], ['stage_lights', -7.4, -61.6], ['garage_toolbox', 13.3, -56.6, E], ['cargo_container_stack', -12.4, -62.6], ['police_desk', 9.2, -59.6, W], ['office_chair', 10.4, -59.6, E], ['record_turntable_rack', 5.6, -50],
    // Home lockers
    ['gallery_bench', 18, -56, 0, 1.5], ['gallery_bench', 23, -56, 0, 1.5], ['gallery_bench', 28, -56, 0, 1.5], ['chalkboard', 15, -53, W, 1.4], ['water_cooler', 14.6, -58.6, W], ['airport_rolling_suitcase', 25.6, -57.3, 0.4], ['luggage_duffel_wheeled', 20.4, -55.1, 1.2],
    ['hospital_exam_bed', 34, -51.2], ['hospital_exam_bed', 36.2, -51.2], ['medical_monitor_cart', 33, -53.4, W], ['hotel_vanity_sink', 35, -58.8, 0], ['hotel_toilet_bidet', 43.3, -60.6, E],
    // Visitors
    ['gallery_bench', -18, -56, 0, 1.5], ['gallery_bench', -23, -56, 0, 1.5], ['gallery_bench', -28, -56, 0, 1.5], ['chalkboard', -15, -53, E, 1.4], ['water_cooler', -14.6, -58.6, E], ['luggage_duffel_wheeled', -26, -57.2, 0.6], ['luggage_weekender_duffel', -20.6, -55.1, 1.8],
    ['hotel_vanity_sink', -34.4, -49.5], ['hotel_toilet_bidet', -43.3, -60.6, W], ['gallery_bench', -36.4, -61.4], ['hotel_toilet_bidet', -43.3, -58.6, W],
    // Green room
    ['sofa_luxury', 33, -30.6, N], ['coffee_table', 33, -32.4, W], ['armchair', 30.6, -32.6, W], ['armchair', 35.4, -32.6, E], ['hotel_vanity_sink', 45.4, -32, E], ['ornate_mirror', 45.6, -36, E], ['cocktail_bar', 40.6, -28.4, N], ['hotel_tv_minibar', 45.5, -39.6, E], ['potted_plant_1', 30, -42, 0, 1.4], ['potted_plant_1', 45, -28, 0, 1.4], ['grand_piano', 40.4, -36.6, 0.4],
  ]),
  ...put(1, [
    ...([-1, 1] as const).flatMap((s): Put[] => [['bistro_table', 36 * s, -18], ['bistro_table', 36 * s, -30], ['bistro_table', 36 * s, 6], ['bistro_table', 36 * s, 34], ['airport_trash_recycling', 46.3 * s, 2, s > 0 ? E : W], ['airport_vending_machine', 46.2 * s, 28, s > 0 ? E : W], ['prop_park_bench', 30 * s, -18, s > 0 ? W : E], ['prop_park_bench', 30 * s, 6, s > 0 ? W : E], ['prop_park_bench', 30 * s, 30, s > 0 ? W : E], ['airport_vending_machine', 46.2 * s, -38, s > 0 ? E : W]]),
    ['airport_fids_board', 5, 43.5], ['potted_plant_2', -5, 44, 0, 1.4], ['airport_gate_seating', -8, 61.6], ['airport_gate_seating', 8, 61.6], ['airport_gate_seating', -14, 61.6], ['airport_gate_seating', 14, 61.6], ['airport_atm_kiosk', 40.6, 63.3, N], ['airport_trash_recycling', 30, 63.4, N], ['airport_trash_recycling', -30, 63.4, N], ['airport_newsstand_rack', -36, 62.8, N], ['display_pedestal_glass', 0, 53, 0, 1.3],
    ['diner_booth', 16, -55.4, W], ['diner_booth', 20, -55.4, W], ['bistro_table', 4, -51], ['bistro_table', -14, -51], ['pool_table', -26, -51, W], ['arcade_cabinet', -34, -56.2], ['arcade_cabinet', -35, -56.2], ['arcade_cabinet', -36, -56.2], ['cocktail_bar', 28, -55, 0], ['bar_stool', 27, -53.6], ['bar_stool', 29, -53.6],
  ]),
  ...put(2, [
    ['bistro_table', -20, 57.6], ['bistro_table', 20, 57.6], ['bistro_table', 0, 57.6], ['airport_trash_recycling', 30, 60.4, N], ['airport_vending_machine', -30, 60.3, N], ['prop_park_bench', 0, -60.2], ['prop_park_bench', 20, -60.2], ['prop_park_bench', -20, -60.2], ['airport_trash_recycling', 46.3, 34, E], ['airport_trash_recycling', -46.3, 34, W], ['airport_vending_machine', 46.2, -36, E], ['airport_vending_machine', -46.2, -36, W],
  ]),
];

// ─── People ─────────────────────────────────────────────────────────────────
type Extra = Partial<InteriorNpcDef>;
const npc = (id: string, name: string, role: string, x: number, z: number, yaw: number, variantIndex: number, lines: string[], extra: Extra = {}): InteriorNpcDef => ({ id, name, role, x, z, yaw, variantIndex, lines, ...extra });
const guard: Extra = { uniform: 'security' }, up: Extra = { floor: 1 };
const FANS = Array.from({ length: 18 }, (_, i): InteriorNpcDef => {
  const s = i % 2 ? 1 : -1, lane = 33 + (i % 3) * 2.4, z = -38 + i * 4.2, high = i > 13;
  const x = high ? s * (41 + (i % 2)) : s * lane;
  return npc(`arena-fan-${i + 1}`, 'Fan', 'Out for the Night', x, z, 0, 4 + i * 5, ['"I waited all month for this one."', '"Upper deck has the best view. Do not tell anybody."', '"The line for a cubano is worth it."'], { floor: high ? 2 : 1, away: true, hideNameplate: true, uniform: 'fan', patrol: [{ x, z }, { x, z: z > 0 ? z - 14 : z + 14 }], patrolSpeed: 1.1 + (i % 4) * 0.12 });
});
const team = (home: boolean): InteriorNpcDef[] => Array.from({ length: 5 }, (_, i) => npc(`arena-${home ? 'home' : 'away'}-${i + 1}`, home ? 'Breakers Player' : 'Visiting Player', 'On the Court', (i - 2) * 2.6, home ? 3 : -3, home ? 0 : Math.PI, 40 + i * 3 + (home ? 0 : 17), ['"Not now. Game."'], { away: true, hideNameplate: true, uniform: (home ? 'hoops-home' : 'hoops-away') satisfies Uniform, onDuty: true }));

const NPCS: InteriorNpcDef[] = [
  npc('arena-boxoffice', 'Gloria Mendes', 'Box Office', -26.8, 61, W, 9, ['Gloria: "Ticket, will call or a complaint? I can only fix two of those."', 'Gloria: "The big screen outside tells you what is on tonight. Doors at six."']),
  npc('arena-usher', 'Omar Fields', 'Ticket Taker', -9, 57, 0, 15, ['Omar: "Tickets out, bags open. Aisle stairs go down to the floor and up to the concourse."', 'Omar: "No show tonight. Go on in and look around, just stay out of the staff doors."'], guard),
  npc('arena-usher-2', 'Bea Collins', 'Ticket Taker', 9, 57, 0, 24, ['Bea: "Upper deck is two flights up, left and right of the concourse."', 'Bea: "Restrooms by the food stands. Everybody asks."'], guard),
  npc('arena-store', 'Tess Moran', 'Team Store', 38, 58.8, 0, 12, ['Tess: "Breakers jerseys, two for one, unless they win tonight."'], {}),
  npc('arena-nora', 'Nora Quill', 'Private Investigator', 24.6, 60.6, Math.PI * 0.5, 30, ['Nora: "I am here for the hot dogs. That is all you need to know."']),
  npc('arena-chief', 'Dana Holt', 'Head of Arena Security', -37.4, 53.4, -1.2, 18, ['Dana: "Two hundred cameras and I still find people asleep in the ice bath."', 'Dana: "You want backstage, you get a crew pass. No pass, no backstage."'], guard),
  npc('arena-guard-hall', 'Guard Pruitt', 'Service Hall Patrol', -28, -46, W, 21, ['Pruitt: "Keep the hall clear. Forklifts do not stop."'], { ...guard, patrol: [{ x: -28, z: -46 }, { x: 40, z: -46.4 }], patrolSpeed: 1.35 }),
  npc('arena-guard-corridor', 'Guard Ames', 'Corridor Patrol', -31.4, 30, 0, 27, ['Ames: "Badge where I can see it."'], { ...guard, patrol: [{ x: -31.4, z: 36 }, { x: -31.4, z: -38 }], patrolSpeed: 1.3 }),
  npc('arena-guard-floor', 'Guard Lucero', 'Floor Security', 12.6, -29.6, Math.PI, 33, ['Lucero: "On show nights nobody steps past this rail."'], guard),
  npc('arena-guard-floor-2', 'Guard Boone', 'Floor Security', 4.6, 29, 0, 36, ['Boone: "I have seen every game from here and watched none of them."'], guard),
  npc('arena-rico', 'Rico Vale', 'Stage Manager', 7.6, -61, 1.2, 14, ['Rico: "Four trucks, one door, no patience. Mind your toes."', 'Rico: "You want to work a show? I am always one pair of hands short."']),
  npc('arena-hand', 'Jo Bell', 'Stage Hand', -7.4, -55, W, 22, ['Jo: "If it has wheels it goes left. If it has no wheels, find some wheels."'], { patrol: [{ x: -7.4, z: -55 }, { x: 6, z: -53 }] }),
  npc('arena-pops', 'Pops Arroyo', 'Equipment Manager', 16.4, -51, -2.4, 31, ['Pops: "Thirty-one years of washing the same socks. Different feet."']),
  npc('arena-dash', 'Dash Carter', 'Breakers Point Guard', 23, -55.95, Math.PI, 43, ['Dash: "Knees are bad, back is bad. Everything else hurts."'], { uniform: 'hoops-home', seated: true }),
  npc('arena-ty', 'Big Ty Monroe', 'Breakers Center', 28, -55.95, Math.PI, 47, ['Ty: "Door frames. Nobody thinks about door frames."'], { uniform: 'hoops-home', seated: true }),
  npc('arena-skeet', 'Skeet', 'Friend of a Friend', -35.6, -57.6, -2.2, 52, ['Skeet: "You are looking for the bathroom, right? Good. Me too."']),
  npc('arena-visitor', 'Marcus Webb', 'Visiting Forward', -23, -55.95, Math.PI, 56, ['Webb: "Long bus ride. Your vending machine ate my five dollars."'], { uniform: 'hoops-away', seated: true }),
  npc('arena-ref', 'Ref Nolan', 'Head Referee', -40, -35.4, W, 25, ['Nolan: "Everybody loves me until the whistle."'], { uniform: 'referee' }),
  npc('arena-luna', 'Luna Vega', 'Headliner', 33, -34.6, Math.PI, 28, ['Luna: "Forty cities, same green room, same bowl of mints."']),
  npc('arena-vendor', 'Manny Soto', 'Hot Dog Stand', 45.6, -6, E, 17, ['Manny: "One with everything. Mustard is not optional."'], { ...up, uniform: 'bartender', actionCost: 12, actionToast: 'Hot dog with everything (+HP)!' }),
  npc('arena-vendor-2', 'Kiko Reyes', 'Cafecito Stand', -45.6, -6, W, 20, ['Kiko: "Two sips and you will hear the lights."'], { ...up, uniform: 'bartender', actionCost: 8, actionToast: 'Cafecito, extra strong (+HP)!' }),
  npc('arena-cleaner', 'Ines Duarte', 'Cleaner', 33, 20, 0, 23, ['Ines: "Eleven thousand seats. Eleven thousand cups."'], { ...up, uniform: 'maid', patrol: [{ x: 33, z: 24 }, { x: 33, z: -24 }] }),
  npc('arena-cleaner-2', 'Walt Greer', 'Cleaner', -41, 26, 0, 26, ['Walt: "Best seat is up top, row K. You see the whole trick."'], { floor: 2, uniform: 'maid', patrol: [{ x: -41, z: 30 }, { x: -41, z: -30 }] }),
  ...team(true), ...team(false),
  npc('arena-court-ref', 'Referee', 'On the Court', 6.4, 0, 0, 25, ['"Off the floor!"'], { away: true, hideNameplate: true, uniform: 'referee', onDuty: true }),
  npc('arena-boxer-red', 'Red Corner', 'In the Ring', -1.2, 0, W, 61, ['"..."'], { away: true, hideNameplate: true, uniform: 'boxer-red', onDuty: true, lift: RING_BOX.top }),
  npc('arena-boxer-blue', 'Blue Corner', 'In the Ring', 1.2, 0, E, 66, ['"..."'], { away: true, hideNameplate: true, uniform: 'boxer-blue', onDuty: true, lift: RING_BOX.top }),
  ...Array.from({ length: 5 }, (_, i) => npc(`arena-band-${i + 1}`, 'The Tide', 'On Stage', [0, -4, 4, -6.4, 6.4][i], [-18.4, -20.4, -20.4, -23.4, -23.4][i], Math.PI, [28, 11, 34, 45, 50][i], ['"..."'], { away: true, hideNameplate: true, onDuty: true, dancing: true, lift: STAGE_BOX.top })),
  ...FANS,
];

/** The doors at the back, by the loading dock. */
export const ARENA_SIDE_DOOR = { x: 12, z: -62.6, yaw: Math.PI, outX: STAGE_DOOR.x, outZ: STAGE_DOOR.z, outYaw: -Math.PI / 2, label: 'Stage Door' };

/** Rooms with no view of the hall. */
const CLOSED_ROOMS: ReadonlySet<string> = new Set(['team-store', 'security', 'staff-corridor', 'officials', 'home-locker', 'home-showers', 'visitor-locker', 'visitor-showers', 'green-room']);

export const ARENA_CONFIG: Omit<InteriorDef, 'minX' | 'maxX' | 'minZ' | 'maxZ' | 'walls' | 'propColliders'> = {
  id: ARENA_ID,
  name: 'Sol Coast Arena',
  districtLabel: 'Arena Plaza',
  accentColor: 0xff5ca8,
  entranceX: ARENA_FRONT_DOOR.x,
  entranceZ: ARENA_FRONT_DOOR.z,
  outdoorExitYaw: Math.PI / 2,
  storefront: { wallX: -412, centerZ: -838, facingSignX: 1, signText: 'SOL COAST ARENA', subtitle: 'HOME OF THE BREAKERS', style: 'arena' },
  spawnX: 0, spawnZ: 61.6, spawnYaw: 0, exitX: 0, exitZ: 63,
  sideDoor: ARENA_SIDE_DOOR,
  openPlan: true,
  storeysSeenFrom: (id) => (CLOSED_ROOMS.has(id) ? 'own' : 'all'),
  floorNames: ['COURT LEVEL', 'MAIN CONCOURSE', 'UPPER DECK'],
  rise: arenaRise, floorAfter: arenaFloorAfter, eyeFloor: arenaEyeFloor, solidAt: arenaSolid,
  rooms: ARENA_ROOMS,
  doorways: DOORWAYS,
  windows: [
    { axis: 'z', coord: 64, min: -19, max: -2.4, sillY: 0.2, topY: 3.4, frameColor: 0xffffff, cols: 6 }, { axis: 'z', coord: 64, min: 2.4, max: 26, sillY: 0.2, topY: 3.4, frameColor: 0xffffff, cols: 9 },
    { axis: 'z', coord: 64, min: -26, max: 26, sillY: 0.5, topY: 3.6, frameColor: 0xffffff, cols: 16, floor: 1 }, { axis: 'z', coord: 61, min: -24, max: 24, sillY: 0.7, topY: 3.2, frameColor: 0xffffff, cols: 14, floor: 2 },
  ],
  doors: DOORS,
  colliders: COLLIDERS,
  props: PROPS,
  npcs: NPCS,
};
