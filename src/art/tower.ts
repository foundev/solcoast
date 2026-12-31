import { type Plot, blockOf, edge, face, slab, storey } from './facade';
import { type Kits, type P2, seeded } from './meshKit';

const SKINS = [
  { glass: [0x2c5f86, 0x35709a, 0x28567a], line: 0xe8eef0, stone: 0xd9d5cb },
  { glass: [0x4a4038, 0x5a4b3e, 0x3e362f], line: 0xc49a62, stone: 0xb9a68c },
  { glass: [0x2f7272, 0x388383, 0x286464], line: 0xf4f6f3, stone: 0xe6e4dc },
  { glass: [0x39465c, 0x445470, 0x303c50], line: 0x8f9bab, stone: 0x9ea6ad },
  { glass: [0x7fb2c6, 0x8cc0d2, 0x70a4ba], line: 0xffffff, stone: 0xf0ede4 },
] as const;

/** Tower footprints: square, notched corners, rounded, sail. Runs front-left, front-right, back-right, back-left. */
function footprint(kind: number, hw: number, hd: number): P2[] {
  if (kind === 1) { const n = Math.min(hw, hd) * 0.34; return [[-hw + n, hd], [hw - n, hd], [hw, hd - n], [hw, -hd + n], [hw - n, -hd], [-hw + n, -hd], [-hw, -hd + n], [-hw, hd - n]]; }
  if (kind === 2) return Array.from({ length: 28 }, (_, i) => { const a = -Math.PI * 0.75 + (i / 28) * Math.PI * 2, c = Math.cos(a - Math.PI / 2), s = Math.sin(a - Math.PI / 2), p = 0.62; return [Math.sign(c) * -Math.pow(Math.abs(c), p) * -hw, Math.sign(s) * Math.pow(Math.abs(s), p) * -hd] as const; }).reverse();
  if (kind === 3) { const out: P2[] = []; for (let i = 0; i <= 12; i++) out.push([-hw + (i / 12) * hw * 2, hd * (0.42 + 0.58 * Math.sin((i / 12) * Math.PI))]); return [...out, [hw, -hd], [-hw, -hd]]; }
  return [[-hw, hd], [hw, hd], [hw, -hd], [-hw, -hd]];
}

const area = (o: P2[]) => o.reduce((s, p, i) => { const q = o[(i + 1) % o.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0);

/** Downtown: a glass skyscraper with its own footprint, setbacks, skin and crown. */
export function buildTower(k: Kits, p: Plot, nightlife = false): void {
  const rnd = seeded(p.id), skin = SKINS[Math.floor(rnd() * SKINS.length)], kind = Math.floor(rnd() * 4), fh = 3.7;
  const tiers = p.height > 70 ? 2 + Math.floor(rnd() * 3) : p.height > 30 ? 2 : 1, podium = Math.min(9, p.height * 0.35);
  const fins = rnd() < 0.55, bay = 1.7 + rnd() * 1.5, neon = [0xff3d9a, 0x35e0ff, 0xffb02e][Math.floor(rnd() * 3)];
  const base = blockOf(p, p.y + podium);
  for (let side = 0; side < 4; side++) {
    const { at, width } = face(base, side), n = Math.max(2, Math.round(width / 4.2)), w = width / n;
    storey(k, at, width, p.y, base.y1, p.y + 0.3, base.y1 - 1.1, Array.from({ length: n }, (_, i) => ({ u0: -width / 2 + i * w + 0.5, u1: -width / 2 + (i + 1) * w - 0.5, kind: 'shop' as const })), skin.stone, 0x2d3236, rnd);
    for (let i = 0; i <= n; i++) slab(k.solid, at, -width / 2 + i * w - 0.32, -width / 2 + i * w + 0.32, p.y, base.y1, 0, 0.35, skin.stone);
    slab(k.solid, at, -width / 2 - 0.6, width / 2 + 0.6, base.y1 - 0.5, base.y1 + 0.15, -0.3, 0.6, skin.line);
    if (side === p.front) { slab(k.solid, at, -4, 4, p.y + 4.1, p.y + 4.4, 0, 3.4, skin.line); slab(k.glow, at, -3.9, 3.9, p.y + 4.05, p.y + 4.1, 0.2, 3.3, 0xfff0d0); }
  }
  k.solid.box(base.x0, base.y1 - 0.2, base.z0, base.x1, base.y1, base.z1, 0xb9bdb8);
  let y = base.y1, scale = 0.94, outline: P2[] = [];
  const total = Math.max(1, Math.round((p.height - podium) / fh));
  for (let t = 0, left = total; t < tiers; t++) {
    const floors = t === tiers - 1 ? left : Math.max(1, Math.round((left / (tiers - t)) * (0.9 + rnd() * 0.4)));
    left -= floors;
    let o = footprint(kind, (p.width / 2) * scale, (p.depth / 2) * scale);
    if (area(o) > 0) o = [...o].reverse();
    outline = o.map(([a, b]) => [p.x + a, p.z + b] as const);
    outline.forEach((q, i) => {
      const { at, width } = edge(q, outline[(i + 1) % outline.length]), n = Math.max(1, Math.round(width / bay)), w = width / n;
      for (let f = 0; f < floors; f++) {
        const y0 = y + f * fh;
        for (let j = 0; j < n; j++) {
          const lit = rnd() < 0.17, u = -width / 2 + j * w;
          (lit ? k.room : k.glass).quad(at(u, y0, 0), at(u + w, y0, 0), at(u + w, y0 + fh, 0), at(u, y0 + fh, 0), lit ? 0xd9ecff : skin.glass[Math.floor(rnd() * 3)]);
        }
        slab(k.solid, at, -width / 2, width / 2, y0 + fh - 0.34, y0 + fh, 0, fins ? 0.08 : 0.24, skin.line);
      }
      if (fins) for (let j = 0; j <= n; j += outline.length > 12 ? n : 2) slab(k.solid, at, -width / 2 + j * w - 0.09, -width / 2 + j * w + 0.09, y, y + floors * fh, 0, 0.42, skin.line);
      if (nightlife) slab(k.glow, at, -width / 2, width / 2, y + floors * fh, y + floors * fh + 0.28, 0, 0.16, neon);
    });
    y += floors * fh;
    k.solid.prism(outline, y - 0.05, y + 0.12, skin.line, 0xaeb3b0);
    scale *= 0.7 + rnd() * 0.13;
  }
  const inner = outline.map(([a, b]) => [p.x + (a - p.x) * 0.72, p.z + (b - p.z) * 0.72] as const), top = Math.floor(rnd() * 3);
  if (top === 0) { k.glow.prism(inner, y, y + 3.4, 0xffe6b8); k.solid.prism(inner, y + 3.4, y + 4.1, skin.line); }
  else if (top === 1) { k.solid.prism(inner, y, y + 4.5, skin.stone); k.solid.round(p.x, y + 4.5, p.z, 0.7, 0.08, 6 + p.height * 0.1, skin.line, 10); }
  else outline.forEach((q, i) => { const e = edge(q, outline[(i + 1) % outline.length]); slab(k.solid, e.at, -e.width / 2, e.width / 2, y, y + 2.6, -0.3, 0.1, skin.line); });
}

/** North Beach: a white resort whose balconies ripple along the front and back. */
export function buildWaveTower(k: Kits, p: Plot): void {
  const rnd = seeded(p.id), fh = 3.35, floors = Math.max(2, Math.round((p.height - 5) / fh)), across = p.front % 2 === 1;
  const len = across ? p.depth : p.width, thick = across ? p.width : p.depth, amp = 0.9 + rnd() * 0.9, waves = 1 + rnd() * 2, drift = (rnd() - 0.5) * 0.7, phase = rnd() * 6;
  const rail = [0x9fd8dc, 0xb9e2d4, 0xc9d9ea][Math.floor(rnd() * 3)], warm = [0xf2d9b8, 0xe7c5a4, 0xd9e6e4][Math.floor(rnd() * 3)];
  const put = (u: number, v: number): P2 => (across ? [p.x + v, p.z - u] : [p.x + u, p.z + v]), n = 22, ends = len / 2;
  const shape = (f: number, grow: number): P2[] => {
    const wave = (u: number, s: number) => s * (thick / 2 - amp + grow) + s * amp * Math.sin((u / len) * waves * Math.PI * 2 + phase + f * drift + (s < 0 ? 2 : 0));
    return [...Array.from({ length: n + 1 }, (_, i) => { const u = -ends + (i / n) * len; return put(u, wave(u, 1)); }), ...Array.from({ length: n + 1 }, (_, i) => { const u = ends - (i / n) * len; return put(u, wave(u, -1)); })];
  };
  const core = [put(-ends + 1.2, thick / 2 - amp - 1.7), put(ends - 1.2, thick / 2 - amp - 1.7), put(ends - 1.2, -thick / 2 + amp + 1.7), put(-ends + 1.2, -thick / 2 + amp + 1.7)];
  const wall = (y0: number, h: number) => core.forEach((q, i) => {
    const { at, width } = edge(q, core[(i + 1) % 4]), c = Math.max(1, Math.round(width / 2.6)), w = width / c;
    for (let j = 0; j < c; j++) {
      const u = -width / 2 + j * w, lit = rnd() < 0.3;
      slab(k.solid, at, u, u + 0.4, y0, y0 + h, -0.1, 0.1, warm);
      (lit ? k.room : k.glass).quad(at(u + 0.4, y0, 0), at(u + w, y0, 0), at(u + w, y0 + h, 0), at(u + 0.4, y0 + h, 0), lit ? 0xffdca8 : [0x3b7186, 0x477f92, 0x315f73][Math.floor(rnd() * 3)]);
    }
  });
  wall(p.y, 5);
  for (let i = 0; i < 9; i++) for (const s of [-1, 1]) { const c = put(-ends + 1.2 + (i / 8) * (len - 2.4), s * (thick / 2 - amp - 0.3)); k.solid.round(c[0], p.y, c[1], 0.34, 0.24, 5, 0xffffff, 12); }
  for (let f = 0; f <= floors; f++) {
    const y = p.y + 5 + f * fh, o = shape(f, 0);
    k.solid.prism(o, y, y + 0.34, 0xffffff, f === floors ? 0xe9e6dd : 0xf6ead8);
    if (f === floors) break;
    wall(y + 0.34, fh - 0.34);
    o.forEach((a, i) => { if (i === n || i === o.length - 1) return; const b = o[i + 1], e = edge(a, b); k.glass.quad(e.at(-e.width / 2, y + 0.34, -0.12), e.at(e.width / 2, y + 0.34, -0.12), e.at(e.width / 2, y + 1.35, -0.12), e.at(-e.width / 2, y + 1.35, -0.12), rail); slab(k.solid, e.at, -e.width / 2, e.width / 2, y + 1.33, y + 1.4, -0.16, -0.08, 0xffffff); });
  }
  const y = p.y + 5 + floors * fh + 0.34, r = put(rnd() * len * 0.3 - len * 0.15, 0);
  k.solid.box(r[0] - 3, y, r[1] - 3, r[0] + 3, y + 3.2, r[1] + 3, 0xffffff);
  k.glass.box(r[0] - 2, y + 3.2, r[1] - 2, r[0] + 2, y + 3.4, r[1] + 2, 0x7fd3dc);
}
