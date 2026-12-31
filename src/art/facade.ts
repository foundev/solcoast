import type { Kits, MeshKit, P2, P3 } from './meshKit';

/** Where a building stands. `front` is the side facing the street (0 +z, 1 +x, 2 -z, 3 -x). */
export interface Plot { id: string; x: number; z: number; y: number; width: number; depth: number; height: number; front: number; name: string }

export const GLASS = [0x2b4a5a, 0x35596a, 0x274250, 0x3f6877];
export const BLINDS = [0xe9dfca, 0xd7e3e0, 0xf0d9c4];

export interface Block { x0: number; x1: number; z0: number; z1: number; y0: number; y1: number }

export type At = (u: number, y: number, out: number) => P3;

/** Wall-space for one side of a block: u runs left to right seen from outside, `out` points away. */
export function face(b: Block, side: number, cutLeft = 0, cutRight = 0): { at: At; width: number } {
  const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
  const hw = (b.x1 - b.x0) / 2, hd = (b.z1 - b.z0) / 2;
  const shift = (cutLeft - cutRight) / 2;
  const base: At = side === 0 ? (u, y, o) => [cx + u, y, b.z1 + o]
    : side === 1 ? (u, y, o) => [b.x1 + o, y, cz - u]
    : side === 2 ? (u, y, o) => [cx - u, y, b.z0 - o]
    : (u, y, o) => [b.x0 - o, y, cz + u];
  return { at: (u, y, o) => base(u + shift, y, o), width: (side % 2 === 0 ? hw : hd) * 2 - cutLeft - cutRight };
}

/** A box in wall-space. */
export function slab(k: Kits['solid'], at: At, u0: number, u1: number, y0: number, y1: number, o0: number, o1: number, color: number): void {
  k.quad(at(u0, y0, o1), at(u1, y0, o1), at(u1, y1, o1), at(u0, y1, o1), color);
  k.quad(at(u1, y0, o1), at(u1, y0, o0), at(u1, y1, o0), at(u1, y1, o1), color);
  k.quad(at(u0, y0, o0), at(u0, y0, o1), at(u0, y1, o1), at(u0, y1, o0), color);
  k.quad(at(u0, y1, o1), at(u1, y1, o1), at(u1, y1, o0), at(u0, y1, o0), color);
  k.quad(at(u0, y0, o0), at(u1, y0, o0), at(u1, y0, o1), at(u0, y0, o1), color);
}

export interface Opening { u0: number; u1: number; kind: 'window' | 'door' | 'shop' | 'arch' }

/** One storey of wall with real openings: piers, sill, head, reveals, frame and set-back glass. */
export function storey(k: Kits, at: At, width: number, y0: number, y1: number, sill: number, head: number, openings: Opening[], wall: number, frame: number, rnd: () => number): void {
  const L = -width / 2, R = width / 2, w = (u0: number, u1: number, a: number, b: number) => {
    if (u1 - u0 > 0.001 && b - a > 0.001) k.solid.quad(at(u0, a, 0), at(u1, a, 0), at(u1, b, 0), at(u0, b, 0), wall, wall, 9);
  };
  // The piers run a hair into the bands above and below, so no cracks show where they meet.
  const lap = 0.004;
  w(L, R, y0, sill);
  w(L, R, head, y1);
  let u = L;
  for (const o of openings) {
    w(u, o.u0, sill - lap, head + lap);
    u = o.u1;
    const d = o.kind === 'window' ? -0.24 : -0.5;
    k.solid.quad(at(o.u0, sill, 0), at(o.u0, sill, d), at(o.u0, head, d), at(o.u0, head, 0), wall);
    k.solid.quad(at(o.u1, sill, d), at(o.u1, sill, 0), at(o.u1, head, 0), at(o.u1, head, d), wall);
    k.solid.quad(at(o.u0, sill, 0), at(o.u1, sill, 0), at(o.u1, sill, d), at(o.u0, sill, d), frame);
    k.solid.quad(at(o.u0, head, d), at(o.u1, head, d), at(o.u1, head, 0), at(o.u0, head, 0), wall);
    if (o.kind === 'arch') {
      const r = (o.u1 - o.u0) / 2, c = (o.u0 + o.u1) / 2, n = 10, p = (i: number) => [c - r * Math.cos((i / n) * Math.PI), head - r + r * Math.sin((i / n) * Math.PI)] as const;
      for (let i = 0; i < n; i++) {
        const [a, b] = [p(i), p(i + 1)];
        k.solid.quad(at(a[0], a[1], 0), at(b[0], b[1], 0), at(b[0], head, 0), at(a[0], head, 0), wall, wall, 9);
        k.solid.quad(at(a[0], a[1], d), at(b[0], b[1], d), at(b[0], b[1], 0), at(a[0], a[1], 0), frame);
      }
    }
    const lit = rnd() < 0.4 ? k.room : k.glass;
    const pane = lit === k.room ? 0xffd9a0 : GLASS[Math.floor(rnd() * GLASS.length)];
    lit.quad(at(o.u0, sill, d), at(o.u1, sill, d), at(o.u1, head, d), at(o.u0, head, d), pane, pane, 9);
    const f = d + 0.05, t = 0.07;
    slab(k.solid, at, o.u0, o.u1, sill, sill + t, d, f, frame);
    slab(k.solid, at, o.u0, o.u1, head - t, head, d, f, frame);
    slab(k.solid, at, o.u0, o.u0 + t, sill, head, d, f, frame);
    slab(k.solid, at, o.u1 - t, o.u1, sill, head, d, f, frame);
    const lights = Math.max(1, Math.round((o.u1 - o.u0) / 0.95));
    for (let i = 1; i < lights; i++) {
      const m = o.u0 + ((o.u1 - o.u0) * i) / lights;
      slab(k.solid, at, m - 0.03, m + 0.03, sill, head, d, f, frame);
    }
    if (o.kind === 'window' && rnd() < 0.45) {
      const drop = head - (head - sill) * (0.2 + rnd() * 0.6);
      k.solid.quad(at(o.u0 + t, drop, d + 0.02), at(o.u1 - t, drop, d + 0.02), at(o.u1 - t, head - t, d + 0.02), at(o.u0 + t, head - t, d + 0.02), BLINDS[Math.floor(rnd() * BLINDS.length)]);
    }
  }
  w(u, R, sill - lap, head + lap);
}

/** Openings placed evenly across a wall, leaving `keep` clear for a pylon. */
export function spread(width: number, size: number, gap: number, keep?: P2): Opening[] {
  const n = Math.max(1, Math.floor((width - 1.6 + gap) / (size + gap)));
  const step = (width - 1.6 - size) / Math.max(1, n - 1);
  const out: Opening[] = [];
  for (let i = 0; i < n; i++) {
    const u0 = n === 1 ? -size / 2 : -width / 2 + 0.8 + step * i;
    if (keep && u0 + size > keep[0] - 0.3 && u0 < keep[1] + 0.3) continue;
    out.push({ u0, u1: u0 + size, kind: 'window' });
  }
  return out;
}

export function awning(k: Kits, at: At, u0: number, u1: number, y: number, a: number, b: number): void {
  const n = Math.max(3, Math.round((u1 - u0) / 0.38));
  for (let i = 0; i < n; i++) {
    const p = u0 + ((u1 - u0) * i) / n, q = u0 + ((u1 - u0) * (i + 1)) / n, c = i % 2 ? a : b;
    k.solid.quad(at(p, y - 0.62, 1.25), at(q, y - 0.62, 1.25), at(q, y, 0.02), at(p, y, 0.02), c);
    k.solid.quad(at(p, y - 0.84, 1.25), at(q, y - 0.84, 1.25), at(q, y - 0.62, 1.25), at(p, y - 0.62, 1.25), c);
    k.solid.quad(at(q, y - 0.63, 1.24), at(p, y - 0.63, 1.24), at(p, y - 0.02, 0.02), at(q, y - 0.02, 0.02), c);
  }
}


/** Wall-space for the edge from p to q of an outline. */
export function edge(p: P2, q: P2): { at: At; width: number } {
  const w = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, dx = (q[0] - p[0]) / w, dz = (q[1] - p[1]) / w;
  return { width: w, at: (u, y, o) => [(p[0] + q[0]) / 2 + dx * u - dz * o, y, (p[1] + q[1]) / 2 + dz * u + dx * o] };
}

export const blockOf = (p: Plot, y1: number): Block => ({ x0: p.x - p.width / 2, x1: p.x + p.width / 2, z0: p.z - p.depth / 2, z1: p.z + p.depth / 2, y0: p.y, y1 });

/** Hipped roof with raised rows of tile. */
export function hipRoof(k: MeshKit, b: Block, rise: number, tiles: readonly number[]): void {
  const run = Math.min(b.x1 - b.x0, b.z1 - b.z0) / 2;
  for (let side = 0; side < 4; side++) {
    const { at, width } = face(b, side), n = Math.max(4, Math.round(width / 0.42)), w = width / n;
    const top = (u: number, lift: number) => { const r = Math.max(0, Math.min(run, width / 2 - Math.abs(u))); return at(u, b.y1 + (rise * r) / run + lift, -r); };
    for (let i = 0; i < n; i++) {
      const u0 = -width / 2 + i * w, m = u0 + w / 2, u1 = u0 + w, c = tiles[(i * 7 + side * 3) % tiles.length];
      k.quad(at(u0, b.y1, 0), at(m, b.y1 + 0.1, 0), top(m, 0.1), top(u0, 0), c);
      k.quad(at(m, b.y1 + 0.1, 0), at(u1, b.y1, 0), top(u1, 0), top(m, 0.1), c);
    }
  }
}
