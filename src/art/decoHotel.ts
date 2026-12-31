import { buildCafeTable, buildShrub } from './garden';
import { type At, type Block, GLASS, type Opening, type Plot, awning, face, slab, spread, storey } from './facade';
import { neonText } from './lettering';
import { type Kits, type P2, type P3, seeded } from './meshKit';

/** Paint schemes: wall, second colour, trim, deep accent, neon. */
const SCHEMES = [
  { wall: 0xf6e3c5, band: 0xf2a48c, trim: 0xfffaf0, deep: 0x2f7f86, neon: 0xff5a8a },
  { wall: 0xbfe3d9, band: 0xffffff, trim: 0xfffaf0, deep: 0xe9785f, neon: 0x4ff0d8 },
  { wall: 0xf7c6b8, band: 0xfff1e0, trim: 0xffffff, deep: 0x5b8fa8, neon: 0xffb347 },
  { wall: 0xfdf6e8, band: 0x8fcdd2, trim: 0xffffff, deep: 0xd9604c, neon: 0x54b8ff },
  { wall: 0xf4dc8f, band: 0xfffdf4, trim: 0xffffff, deep: 0x3f8c7a, neon: 0xff6f61 },
  { wall: 0xcfd9ee, band: 0xf7b9a4, trim: 0xffffff, deep: 0x4b5f97, neon: 0xc58bff },
] as const;
type Scheme = (typeof SCHEMES)[number];

function groundFloor(k: Kits, b: Block, { at, width }: { at: At; width: number }, top: number, s: Scheme, front: boolean, rnd: () => number): void {
  const y = b.y0;
  const open: Opening[] = [];
  const bays = Math.max(2, Math.round(width / (3.6 + rnd() * 1.4)));
  const bay = width / bays, doorBay = front ? Math.floor(rnd() * bays) : -1;
  for (let i = 0; i < bays; i++) {
    const c = -width / 2 + bay * (i + 0.5);
    if (!front && rnd() < 0.35) continue;
    const half = i === doorBay ? 1.05 : bay * (0.3 + rnd() * 0.1);
    open.push({ u0: c - half, u1: c + half, kind: i === doorBay ? 'door' : 'shop' });
  }
  storey(k, at, width, y + 0.55, top, y + 0.56, y + 3.05, open, s.wall, s.deep, rnd);
  slab(k.solid, at, -width / 2 - 0.08, width / 2 + 0.08, y - 0.4, y + 0.55, -0.1, 0.08, s.deep);
  for (const o of open) {
    if (o.kind === 'door') {
      slab(k.solid, at, o.u0 - 0.5, o.u1 + 0.5, y + 3.25, y + 3.5, 0, 1.9, s.trim);
      slab(k.glow, at, o.u0 - 0.5, o.u1 + 0.5, y + 3.3, y + 3.42, 1.9, 1.94, s.neon);
      slab(k.solid, at, o.u0 - 0.4, o.u1 + 0.4, y - 0.4, y + 0.28, 0.08, 1.2, s.trim);
      slab(k.solid, at, o.u0, o.u1, y - 0.4, y + 0.55, 0.05, 0.75, s.trim);
    } else if (front && rnd() < 0.6) awning(k, at, o.u0 - 0.2, o.u1 + 0.2, y + 3.45, s.trim, rnd() < 0.5 ? s.deep : s.band);
  }
}

function roofscape(k: Kits, b: Block, s: Scheme, rnd: () => number, rounded?: P2[]): void {
  const w = b.x1 - b.x0, d = b.z1 - b.z0, y = b.y1;
  if (rounded) k.solid.prism(rounded, y - 0.05, y + 0.02, 0xe4ddd0);
  else k.solid.box(b.x0 + 0.3, y - 0.05, b.z0 + 0.3, b.x1 - 0.3, y + 0.02, b.z1 - 0.3, 0xe4ddd0);
  if (!rounded) for (const [x0, z0, x1, z1] of [[b.x0, b.z1 - 0.3, b.x1, b.z1], [b.x0, b.z0, b.x1, b.z0 + 0.3], [b.x0, b.z0, b.x0 + 0.3, b.z1], [b.x1 - 0.3, b.z0, b.x1, b.z1]]) k.solid.box(x0, y - 0.05, z0, x1, y + 0.75, z1, s.wall, s.trim);
  const px = b.x0 + w * (0.3 + rnd() * 0.4), pz = b.z0 + d * (0.2 + rnd() * 0.3);
  k.solid.box(px - 1.7, y, pz - 1.4, px + 1.7, y + 2.5, pz + 1.4, s.wall, s.trim);
  for (let i = 0, n = 2 + Math.floor(rnd() * 4); i < n; i++) {
    const x = b.x0 + 1.6 + rnd() * (w - 3.2), z = b.z0 + 1.6 + rnd() * (d - 3.2), h = 0.8 + rnd() * 0.5;
    if (Math.abs(x - px) < 2.8 && Math.abs(z - pz) < 2.5) continue;
    k.solid.box(x - 0.7, y + 0.15, z - 0.5, x + 0.7, y + 0.15 + h, z + 0.5, 0xc9cdca, 0xb4b9b7);
    k.solid.round(x, y + 0.15 + h, z, 0.36, 0.36, 0.08, 0x6d7473, 12);
  }
}

/** Ocean Drive: a pastel Art Deco hotel. */
export function buildDecoHotel(k: Kits, { id, x, z, y: baseY, width, depth, height, front, name }: Plot): void {
  const rnd = seeded(id);
  const s = SCHEMES[Math.floor(rnd() * SCHEMES.length)];
  const ground = 4.1, storeyH = 3.15 + rnd() * 0.35;
  const floors = Math.max(2, Math.round((height - ground) / storeyH));
  const body: Block = { x0: x - width / 2, x1: x + width / 2, z0: z - depth / 2, z1: z + depth / 2, y0: baseY, y1: baseY + ground + floors * storeyH };
  const type = Math.floor(rnd() * 4); // centred pylon, offset tower, stacked balconies, streamline bands
  const curve = type === 3 ? 3.4 : type === 2 && rnd() < 0.5 ? 2.2 : 0;
  const size = [1.5, 2.0, 2.5, 3.1][Math.floor(rnd() * 4)], gap = 0.9 + rnd() * 1.1;

  for (let side = 0; side < 4; side++) {
    const isFront = side === front;
    const { at, width: fw } = face(body, side, side === (front + 1) % 4 ? curve : 0, isFront ? curve : 0);
    groundFloor(k, body, { at, width: fw }, baseY + ground, s, isFront, rnd);
    const pw = type === 0 ? 2.6 + rnd() * 1.2 : 2.2;
    const pc = type === 0 ? 0 : (rnd() < 0.5 ? -1 : 1) * fw * 0.24;
    const pylon: P2 | undefined = isFront && type < 2 ? [pc - pw / 2, pc + pw / 2] : undefined;
    const openings = spread(fw, isFront ? size : Math.min(size, 1.7), isFront ? gap : gap + 1.1, pylon);
    for (let f = 0; f < floors; f++) {
      const y0 = baseY + ground + f * storeyH, sill = y0 + 0.95, head = y0 + 2.45;
      storey(k, at, fw, y0, y0 + storeyH, sill, head, openings, s.wall, s.trim, rnd);
      if (!isFront) continue;
      if (type === 3) {
        slab(k.solid, at, -fw / 2, fw / 2, y0 + 0.32, y0 + 0.52, 0, 0.07, s.band);
        slab(k.solid, at, -fw / 2, fw / 2, y0 + 0.62, y0 + 0.82, 0, 0.07, s.band);
        slab(k.solid, at, -fw / 2 - 0.25, fw / 2 + 0.25, head + 0.12, head + 0.26, -0.2, 0.6, s.trim);
      } else for (const o of openings) {
        if (type === 2 && f % 2 === 0) {
          slab(k.solid, at, o.u0 - 0.25, o.u1 + 0.25, y0 + 0.1, y0 + 0.24, 0, 1.15, s.trim);
          slab(k.solid, at, o.u0 - 0.25, o.u1 + 0.25, y0 + 0.24, y0 + 0.95, 1.07, 1.15, s.band);
          slab(k.solid, at, o.u0 - 0.25, o.u0 - 0.17, y0 + 0.24, y0 + 0.95, 0, 1.15, s.band);
          slab(k.solid, at, o.u1 + 0.17, o.u1 + 0.25, y0 + 0.24, y0 + 0.95, 0, 1.15, s.band);
        }
        slab(k.solid, at, o.u0 - 0.22, o.u1 + 0.22, head + 0.1, head + 0.24, 0, 0.55, s.trim);
      }
    }
    if (pylon) {
      const steps = 3, base = body.y1 + 1.2;
      for (let i = 0; i < steps; i++) {
        const inset = i * pw * 0.14;
        slab(k.solid, at, pylon[0] + inset, pylon[1] - inset, baseY + ground, base + i * 1.0 + 0.8, -1.2, 0.35 + i * 0.16, i % 2 ? s.band : s.trim);
      }
      const c = (pylon[0] + pylon[1]) / 2, top = base + (steps - 1) + 0.8;
      const letter = Math.min(1.25, (top - baseY - ground - 1.6) / (name.length * 1.32));
      neonText(k.glow, at, name, c, baseY + ground + 0.9, letter, 0.82, s.neon, true);
      for (const e of [-1, 1]) slab(k.glow, at, c + e * pw * 0.32 - 0.04, c + e * pw * 0.32 + 0.04, baseY + ground + 0.5, top - 0.3, 0.68, 0.74, s.band);
      slab(k.solid, at, c - 0.05, c + 0.05, top, top + 2.6, -0.3, -0.2, s.deep);
    }
    if (curve) slab(k.solid, at, -fw / 2, fw / 2, body.y1 - 0.05, body.y1 + 0.75, -0.3, 0, s.wall);
    slab(k.solid, at, -fw / 2 - (curve ? 0 : 0.12), fw / 2 + (curve ? 0 : 0.12), body.y1 + 0.42, body.y1 + 0.8, -0.32, 0.14, s.trim);
    if (isFront && !pylon) {
      neonText(k.glow, at, name, 0, body.y1 + 1.25, 1.35, 0.1, s.neon);
      for (let u = -name.length * 0.5; u <= name.length * 0.5; u += 1.1) slab(k.solid, at, u - 0.03, u + 0.03, body.y1 + 0.7, body.y1 + 2.5, -0.12, -0.06, s.deep);
      slab(k.solid, at, -name.length * 0.52, name.length * 0.52, body.y1 + 1.08, body.y1 + 1.16, -0.12, 0.02, s.deep);
    }
    if (isFront) slab(k.glow, at, -fw / 2, fw / 2, body.y1 + 0.3, body.y1 + 0.38, 0.06, 0.13, s.neon);
    slab(k.solid, at, -fw / 2 - 0.1, fw / 2 + 0.1, baseY + ground - 0.18, baseY + ground + 0.1, 0, 0.14, s.trim);
  }
  if (curve) corner(k, face(body, front).at, (front % 2 === 0 ? width : depth) / 2, curve, body, ground, floors, storeyH, type === 3, s);
  terrace(k, id, face(body, front), body.y0, s, rnd);
  roofscape(k, body, s, rnd, curve ? cornerOutline(body, front, curve) : undefined);
}

/** Points round the curved corner between the front and the wall to its right. */
const arc = (hw: number, r: number, t: number, o: number): P2 => [hw - r + (r + o) * Math.sin(t), -r + (r + o) * Math.cos(t)];

function cornerOutline(b: Block, front: number, r: number): P2[] {
  const { at, width } = face(b, front), back = face(b, (front + 2) % 4), flat = (p: P3): P2 => [p[0], p[2]];
  const out = [flat(at(-width / 2, 0, 0))];
  for (let i = 0; i <= 10; i++) { const [u, o] = arc(width / 2, r, (i / 10) * Math.PI / 2, 0); out.push(flat(at(u, 0, o))); }
  out.push(flat(back.at(-width / 2, 0, 0)), flat(back.at(width / 2, 0, 0)));
  return out;
}

/** Wraps wall, ribbon glass and sun ledges around the rounded corner. */
function corner(k: Kits, at: At, hw: number, r: number, b: Block, ground: number, floors: number, storeyH: number, ribbon: boolean, s: Scheme): void {
  const n = 10;
  for (let i = 0; i < n; i++) {
    const t0 = (i / n) * Math.PI / 2, t1 = ((i + 1) / n) * Math.PI / 2;
    const p = (t: number, o: number, y: number): P3 => { const [u, out] = arc(hw, r, t, o); return at(u, y, out); };
    const band = (kit: Kits['solid'], y0: number, y1: number, o: number, c: number) => kit.quad(p(t0, o, y0), p(t1, o, y0), p(t1, o, y1), p(t0, o, y1), c);
    const ledge = (y0: number, y1: number, o: number, c: number) => {
      band(k.solid, y0, y1, o, c);
      k.solid.quad(p(t0, o, y1), p(t1, o, y1), p(t1, -0.3, y1), p(t0, -0.3, y1), c);
      k.solid.quad(p(t0, -0.3, y0), p(t1, -0.3, y0), p(t1, o, y0), p(t0, o, y0), c);
    };
    ledge(b.y0 - 0.4, b.y0 + 0.55, 0.08, s.deep);
    band(k.glass, b.y0 + 0.55, b.y0 + 3.05, -0.25, GLASS[1]);
    band(k.solid, b.y0 + 3.05, b.y0 + ground, 0, s.wall);
    if (i % 3 === 0) k.solid.quad(p(t0, -0.2, b.y0 + 0.5), p(t0 + 0.05, -0.2, b.y0 + 0.5), p(t0 + 0.05, -0.2, b.y0 + 3.05), p(t0, -0.2, b.y0 + 3.05), s.trim);
    ledge(b.y0 + ground - 0.18, b.y0 + ground + 0.1, 0.14, s.trim);
    for (let f = 0; f < floors; f++) {
      const y = b.y0 + ground + f * storeyH;
      band(k.solid, y, y + 0.95, 0, s.wall);
      band(f % 2 ? k.room : k.glass, y + 0.95, y + 2.45, -0.2, f % 2 ? 0xffd9a0 : GLASS[0]);
      if (i % 2 === 0) k.solid.quad(p(t0, -0.15, y + 0.95), p(t0 + 0.045, -0.15, y + 0.95), p(t0 + 0.045, -0.15, y + 2.45), p(t0, -0.15, y + 2.45), s.trim);
      band(k.solid, y + 2.45, y + storeyH, 0, s.wall);
      if (ribbon) { ledge(y + 0.32, y + 0.52, 0.07, s.band); ledge(y + 0.62, y + 0.82, 0.07, s.band); }
      ledge(y + 2.57, y + 2.71, 0.6, s.trim);
    }
    band(k.solid, b.y1 - 0.05, b.y1 + 0.75, 0, s.wall);
    k.solid.quad(p(t1, -0.3, b.y1), p(t0, -0.3, b.y1), p(t0, -0.3, b.y1 + 0.75), p(t1, -0.3, b.y1 + 0.75), s.wall);
    ledge(b.y1 + 0.42, b.y1 + 0.8, 0.14, s.trim);
    band(k.glow, b.y1 + 0.3, b.y1 + 0.38, 0.13, s.neon);
  }
}

/** Paved forecourt with tables, clipped shrubs and a low wall. */
function terrace(k: Kits, id: string, { at, width }: { at: At; width: number }, y: number, s: Scheme, rnd: () => number): void {
  for (let u = -width / 2 + 2; u < width / 2; u += 4) { const q = at(u, y + 0.04, 2); k.pool.halo(q[0], q[1], q[2], 4.5, 0xffb070); }
  const deep = 4.3, cols = Math.floor(width / 1.1), rows = 4;
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    const u0 = -width / 2 + (i * width) / cols, u1 = u0 + width / cols, o0 = (j * deep) / rows, o1 = o0 + deep / rows;
    k.solid.quad(at(u0, y + 0.02, o1), at(u1, y + 0.02, o1), at(u1, y + 0.02, o0), at(u0, y + 0.02, o0), (i + j) % 2 ? 0xf3e6d2 : 0xe5b9a3);
  }
  for (const e of [-1, 1]) {
    slab(k.solid, at, Math.min(e * width / 2, e * (width / 2 - 0.7)), Math.max(e * width / 2, e * (width / 2 - 0.7)), y, y + 0.45, 0.3, deep, s.trim);
    for (let o = 0.8; o < deep; o += 0.85) { const p = at(e * (width / 2 - 0.35), y + 0.4, o); buildShrub(k, `${id}${e}${o}`, p[0], p[1], p[2], 0.42); }
  }
  for (let u = -width / 2 + 2.2, i = 0; u < width / 2 - 2; u += 2.7 + rnd() * 1.4, i++) {
    if (rnd() < 0.25) continue;
    const p = at(u, y + 0.02, 2.7 + rnd() * 0.5);
    buildCafeTable(k, p[0], p[1], p[2], s.deep, i % 2 ? s.trim : s.band, rnd() < 0.5 ? 0 : Math.PI / 2);
  }
}
