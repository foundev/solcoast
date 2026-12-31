import { type AABB, resolveCircleAABB, resolveCircleOBB } from '../core/math';
import type { InteriorDef, InteriorDoorDef } from './interiors';

/** How wide a person is. */
const BODY = 0.29;

export const doorBox = (d: InteriorDoorDef): AABB => (d.axis === 'x'
  ? { minX: d.coord - 0.14, maxX: d.coord + 0.14, minZ: d.min, maxZ: d.max, minY: 0, maxY: d.height }
  : { minX: d.min, maxX: d.max, minZ: d.coord - 0.14, maxZ: d.coord + 0.14, minY: 0, maxY: d.height });

/** How far a spot is from a door. */
export function doorDistance(d: InteriorDoorDef, x: number, z: number): number {
  const b = doorBox(d);
  return Math.hypot(Math.max(b.minX - x, 0, x - b.maxX), Math.max(b.minZ - z, 0, z - b.maxZ));
}

/** How far along the way from a to b a box begins, 0 to 1, or Infinity when it is not in the way. */
function meets(ax: number, az: number, bx: number, bz: number, b: AABB): number {
  let near = 0, far = 1;
  for (const [from, to, lo, hi] of [[ax, bx, b.minX, b.maxX], [az, bz, b.minZ, b.maxZ]]) {
    const d = to - from;
    if (Math.abs(d) < 1e-6) {
      if (from < lo || from > hi) return Infinity;
      continue;
    }
    const s = (lo - from) / d, e = (hi - from) / d;
    near = Math.max(near, Math.min(s, e));
    far = Math.min(far, Math.max(s, e));
    if (near > far) return Infinity;
  }
  return near;
}
const crosses = (ax: number, az: number, bx: number, bz: number, b: AABB): boolean => meets(ax, az, bx, bz, b) <= 1;

/** How much of the way from a to b is free of walls and shut doors, 0 to 1. */
export function clearShare(def: InteriorDef, floor: number, open: ReadonlySet<string> | undefined, ax: number, az: number, bx: number, bz: number): number {
  let share = 1;
  for (const w of def.walls) if ((w.floor ?? 0) === floor) share = Math.min(share, meets(ax, az, bx, bz, w));
  for (const d of def.doors ?? []) if (d.floor === floor && !open?.has(d.id)) share = Math.min(share, meets(ax, az, bx, bz, doorBox(d)));
  return share;
}

/** Whether nothing solid stands between two people: no wall, glass, bars or shut door. */
export function armsReachClear(def: InteriorDef, floor: number, open: ReadonlySet<string> | undefined, ax: number, az: number, bx: number, bz: number): boolean {
  if (def.walls.some((w) => (w.floor ?? 0) === floor && crosses(ax, az, bx, bz, w))) return false;
  if (def.colliders.some((c) => (c.floor ?? 0) === floor && (c.maxY ?? 3) > 1.4 && crosses(ax, az, bx, bz, c))) return false;
  return !(def.doors ?? []).some((d) => d.floor === floor && !open?.has(d.id) && crosses(ax, az, bx, bz, doorBox(d)));
}

/** Walking distance from every spot on the ground floor to one place. */
export interface NavField { at(x: number, z: number): number; next(x: number, z: number): { x: number; z: number } | null }

/**
 * Finds ways through a venue's ground floor. Doors count as passable, except the ones named in `shut`.
 * `cell` is how finely the floor is divided, in metres.
 */
export class VenueNav {
  private readonly x0: number;
  private readonly z0: number;
  private readonly w: number;
  private readonly h: number;
  private readonly free: Uint8Array;

  constructor(def: InteriorDef, shut: readonly string[] = [], private readonly cell = 0.25) {
    const CELL = cell;
    const rooms = def.rooms.filter((r) => (r.floor ?? 0) === 0);
    this.x0 = Math.min(...rooms.map((r) => r.minX));
    this.z0 = Math.min(...rooms.map((r) => r.minZ));
    this.w = Math.ceil((Math.max(...rooms.map((r) => r.maxX)) - this.x0) / CELL);
    this.h = Math.ceil((Math.max(...rooms.map((r) => r.maxZ)) - this.z0) / CELL);
    this.free = new Uint8Array(this.w * this.h);
    const solid = [...def.walls, ...def.colliders].filter((b) => (b.floor ?? 0) === 0).map((b) => b as AABB).concat((def.doors ?? []).filter((d) => shut.includes(d.id)).map(doorBox));
    const props = def.propColliders.filter((b) => (b.floor ?? 0) === 0);
    for (let j = 0; j < this.h; j++) for (let i = 0; i < this.w; i++) {
      const x = this.x0 + (i + 0.5) * CELL, z = this.z0 + (j + 0.5) * CELL;
      const inside = rooms.some((r) => x > r.minX && x < r.maxX && z > r.minZ && z < r.maxZ);
      this.free[j * this.w + i] = inside && !def.solidAt?.(0, x, z) ? 1 : 0;
    }
    // Each obstacle only concerns the spots around it.
    const block = (minX: number, maxX: number, minZ: number, maxZ: number, hits: (x: number, z: number) => boolean) => {
      for (let j = Math.max(0, Math.floor((minZ - BODY - this.z0) / CELL) - 1); j <= Math.min(this.h - 1, Math.ceil((maxZ + BODY - this.z0) / CELL)); j++) for (let i = Math.max(0, Math.floor((minX - BODY - this.x0) / CELL) - 1); i <= Math.min(this.w - 1, Math.ceil((maxX + BODY - this.x0) / CELL)); i++) {
        if (this.free[j * this.w + i] && hits(this.x0 + (i + 0.5) * CELL, this.z0 + (j + 0.5) * CELL)) this.free[j * this.w + i] = 0;
      }
    };
    for (const b of solid) block(b.minX, b.maxX, b.minZ, b.maxZ, (x, z) => resolveCircleAABB(x, z, BODY, b).hit);
    for (const o of props) { const r = Math.hypot(o.halfW, o.halfD); block(o.cx - r, o.cx + r, o.cz - r, o.cz + r, (x, z) => resolveCircleOBB(x, z, BODY, o).hit); }
  }

  /** The closest spot somebody can stand on, as a cell number. */
  private nearest(x: number, z: number): number {
    const CELL = this.cell;
    const ci = Math.floor((x - this.x0) / CELL), cj = Math.floor((z - this.z0) / CELL);
    let best = -1, away = Infinity;
    for (let j = Math.max(0, cj - 5); j <= Math.min(this.h - 1, cj + 5); j++) for (let i = Math.max(0, ci - 5); i <= Math.min(this.w - 1, ci + 5); i++) {
      if (!this.free[j * this.w + i]) continue;
      const d = Math.hypot(this.x0 + (i + 0.5) * CELL - x, this.z0 + (j + 0.5) * CELL - z);
      if (d < away) { away = d; best = j * this.w + i; }
    }
    return best;
  }

  /** Steps from a cell to its neighbours; a diagonal needs both cells beside it clear. */
  private *around(c: number): Generator<[number, number]> {
    const i = c % this.w, j = (c - i) / this.w, ok = (a: number, b: number) => a >= 0 && b >= 0 && a < this.w && b < this.h && this.free[b * this.w + a] === 1;
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (ok(i + a, j + b)) yield [c + a + b * this.w, 1];
    for (const [a, b] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) if (ok(i + a, j + b) && ok(i + a, j) && ok(i, j + b)) yield [c + a + b * this.w, 1.414];
  }

  field(goalX: number, goalZ: number): NavField {
    const CELL = this.cell;
    const dist = new Float32Array(this.w * this.h).fill(Infinity), start = this.nearest(goalX, goalZ);
    if (start >= 0) {
      dist[start] = 0;
      for (let ring = [start]; ring.length; ) {
        const later: number[] = [];
        for (const c of ring) for (const [n, cost] of this.around(c)) if (dist[c] + cost < dist[n] - 1e-4) { dist[n] = dist[c] + cost; later.push(n); }
        ring = later;
      }
    }
    return {
      at: (x, z) => { const c = this.nearest(x, z); return c < 0 ? Infinity : dist[c] * CELL; },
      next: (x, z) => {
        let c = this.nearest(x, z);
        if (c < 0 || !Number.isFinite(dist[c])) return null;
        // Looking two steps ahead keeps the walk smooth.
        for (let hop = 0; hop < 2; hop++) { let best = c; for (const [n] of this.around(c)) if (dist[n] < dist[best]) best = n; c = best; }
        const i = c % this.w;
        return { x: this.x0 + (i + 0.5) * CELL, z: this.z0 + ((c - i) / this.w + 0.5) * CELL };
      },
    };
  }
}
