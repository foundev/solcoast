import type { Kits, MeshKit, P3 } from './meshKit';

/** Splits a straight run into equal pieces and hands each its two ends. */
function pieces(x0: number, z0: number, x1: number, z1: number, step: number, each: (ax: number, az: number, bx: number, bz: number, i: number) => void): void {
  const l = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(l / step));
  for (let i = 0; i < n; i++) each(x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n, x0 + ((x1 - x0) * (i + 1)) / n, z0 + ((z1 - z0) * (i + 1)) / n, i);
}

/** Wire mesh between steel posts. */
export function wireFence(k: Kits, x0: number, z0: number, x1: number, z1: number, y: (x: number, z: number) => number, h: number, color = 0xaab4b8): void {
  pieces(x0, z0, x1, z1, 3, (ax, az, bx, bz) => {
    const a = y(ax, az), b = y(bx, bz), l = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / l, uz = (bz - az) / l;
    k.solid.round(ax, a - 0.2, az, 0.05, 0.05, h + 0.3, color, 6); k.solid.rod([ax, a + h, az], [bx, b + h, bz], 0.03, color, 5); k.solid.rod([ax, a + 0.08, az], [bx, b + 0.08, bz], 0.02, color, 5);
    k.clear.quad([ax, a, az], [bx, b, bz], [bx, b + h, bz], [ax, a + h, az], color);
    k.solid.size = 0.3;
    const wire = (u0: number, v0: number, u1: number, v1: number) => { const p = (u: number, v: number, o: number): P3 => [ax + ux * u, a + ((b - a) * u) / l + v + o, az + uz * u]; for (const f of [0, 1]) { const q = [p(u0, v0, -0.012), p(u1, v1, -0.012), p(u1, v1, 0.012), p(u0, v0, 0.012)]; if (f) q.reverse(); k.solid.quad(q[0], q[1], q[2], q[3], color); } };
    for (let s = -h; s < l; s += 0.42) { const lo = Math.max(0, s), hi = Math.min(l, s + h); if (hi - lo > 0.05) { wire(lo, lo - s, hi, hi - s); wire(lo, h - (lo - s), hi, h - (hi - s)); } }
    k.solid.size = 0;
  });
}

/** Masonry wall with piers and a coping. */
export function gardenWall(m: MeshKit, x0: number, z0: number, x1: number, z1: number, y: (x: number, z: number) => number, h: number, thick: number, wall: number, cap: number, pier = 6): void {
  pieces(x0, z0, x1, z1, pier, (ax, az, bx, bz) => {
    const g = Math.min(y(ax, az), y(bx, bz)), t = thick / 2, w = t * 0.7, along = Math.abs(bx - ax) > Math.abs(bz - az), box = (o: number, e: number, lo: number, hi: number, c: number, top = c) => (along ? m.box(Math.min(ax, bx) + e, lo, az - o, Math.max(ax, bx) - e, hi, az + o, c, top) : m.box(ax - o, lo, Math.min(az, bz) + e, ax + o, hi, Math.max(az, bz) - e, c, top));
    box(w, 0.35, g - 0.5, g + h - 0.16, wall); box(t, 0.3, g + h - 0.16, g + h, cap);
    for (const [px, pz] of [[ax, az], [bx, bz]]) { m.box(px - t, g - 0.5, pz - t, px + t, g + h + 0.12, pz + t, cap); m.box(px - t - 0.06, g + h + 0.12, pz - t - 0.06, px + t + 0.06, g + h + 0.22, pz + t + 0.06, wall); }
  });
}

/** Clipped hedge. */
export function hedge(m: MeshKit, x0: number, z0: number, x1: number, z1: number, y: number, h: number, half: number, dark = 0x3f7d3c, light = 0x64a653): void {
  pieces(x0, z0, x1, z1, 1.4, (ax, az, bx, bz, i) => {
    const along = Math.abs(bx - ax) > Math.abs(bz - az), j = ((i * 7) % 5) * 0.018, a = Math.min(ax, bx), b = Math.max(ax, bx), c = Math.min(az, bz), d = Math.max(az, bz);
    if (along) m.box(a, y, az - half + j, b, y + h - j, az + half - j, i % 2 ? dark : 0x47873f, i % 3 ? light : 0x5a9c4c); else m.box(ax - half + j, y, c, ax + half - j, y + h - j, d, i % 2 ? dark : 0x47873f, i % 3 ? light : 0x5a9c4c);
  });
}
