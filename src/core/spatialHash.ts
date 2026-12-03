import type { AABB, OBB2D } from './math';

interface HashEntry<T> {
  item: T;
  stamp: number;
}

const HASH_BIAS = 32768;
const HASH_STRIDE = 65536;

/**
 * Lightweight 2D uniform spatial hash grid in the world XZ plane.
 * Turns O(N^2) neighbor, collider, and prop-OBB checks into O(1) local queries
 * with zero per-query Set allocations (monotonic query stamps).
 */
export class SpatialHash2D<T> {
  readonly cellSize: number;
  private readonly invCellSize: number;
  private readonly buckets = new Map<number, HashEntry<T>[]>();
  private readonly allEntries: HashEntry<T>[] = [];
  private queryStamp = 0;

  constructor(cellSize = 18) {
    this.cellSize = Math.max(1, cellSize);
    this.invCellSize = 1 / this.cellSize;
  }

  private cellKey(cx: number, cz: number): number {
    return (cx + HASH_BIAS) * HASH_STRIDE + (cz + HASH_BIAS);
  }

  clear(): void {
    for (const bucket of this.buckets.values()) {
      bucket.length = 0;
    }
    this.allEntries.length = 0;
  }

  get size(): number {
    return this.allEntries.length;
  }

  insertPoint(x: number, z: number, item: T): void {
    const cx = Math.floor(x * this.invCellSize);
    const cz = Math.floor(z * this.invCellSize);
    const entry: HashEntry<T> = { item, stamp: 0 };
    this.allEntries.push(entry);
    const key = this.cellKey(cx, cz);
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = [];
      this.buckets.set(key, bucket);
    }
    bucket.push(entry);
  }

  insertBounds(minX: number, minZ: number, maxX: number, maxZ: number, item: T): void {
    const cMinX = Math.floor(minX * this.invCellSize);
    const cMaxX = Math.floor(maxX * this.invCellSize);
    const cMinZ = Math.floor(minZ * this.invCellSize);
    const cMaxZ = Math.floor(maxZ * this.invCellSize);
    const entry: HashEntry<T> = { item, stamp: 0 };
    this.allEntries.push(entry);

    for (let cx = cMinX; cx <= cMaxX; cx++) {
      for (let cz = cMinZ; cz <= cMaxZ; cz++) {
        const key = this.cellKey(cx, cz);
        let bucket = this.buckets.get(key);
        if (!bucket) {
          bucket = [];
          this.buckets.set(key, bucket);
        }
        bucket.push(entry);
      }
    }
  }

  queryBounds(minX: number, minZ: number, maxX: number, maxZ: number, out: T[] = []): T[] {
    out.length = 0;
    const stamp = ++this.queryStamp;
    const cMinX = Math.floor(minX * this.invCellSize);
    const cMaxX = Math.floor(maxX * this.invCellSize);
    const cMinZ = Math.floor(minZ * this.invCellSize);
    const cMaxZ = Math.floor(maxZ * this.invCellSize);

    for (let cx = cMinX; cx <= cMaxX; cx++) {
      for (let cz = cMinZ; cz <= cMaxZ; cz++) {
        const bucket = this.buckets.get(this.cellKey(cx, cz));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const entry = bucket[i];
          if (entry.stamp !== stamp) {
            entry.stamp = stamp;
            out.push(entry.item);
          }
        }
      }
    }
    return out;
  }

  queryRadius(x: number, z: number, radius: number, out: T[] = []): T[] {
    return this.queryBounds(x - radius, z - radius, x + radius, z + radius, out);
  }
}

export function buildColliderSpatialHash(colliders: readonly AABB[], cellSize = 24): SpatialHash2D<AABB> {
  const hash = new SpatialHash2D<AABB>(cellSize);
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    hash.insertBounds(b.minX, b.minZ, b.maxX, b.maxZ, b);
  }
  return hash;
}

export function buildObbSpatialHash(obbs: readonly OBB2D[], cellSize = 16): SpatialHash2D<OBB2D> {
  const hash = new SpatialHash2D<OBB2D>(cellSize);
  for (let i = 0; i < obbs.length; i++) {
    const o = obbs[i];
    const r = Math.hypot(o.halfW, o.halfD);
    hash.insertBounds(o.cx - r, o.cz - r, o.cx + r, o.cz + r, o);
  }
  return hash;
}
