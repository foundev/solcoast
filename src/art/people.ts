import * as THREE from 'three';
import { captureAvatarRestPose } from '../entities/humanRig';
import { curve } from './carBody';
import { type P3, seeded } from './meshKit';
import { boneIndex, createBones, personClips } from './skeleton';
import { surfaces } from './surfaces';

export type Uniform = 'concierge' | 'bellhop' | 'maid' | 'bartender' | 'waiter' | 'security' | 'police' | 'ramp' | 'kid' | 'hoops-home' | 'hoops-away' | 'referee' | 'boxer-red' | 'boxer-blue' | 'fan';
export interface Person { scene: THREE.Object3D; animations: THREE.AnimationClip[]; preferredWalkClip: string }

type Weights = readonly (readonly [string, number])[];
/** Colour of a patch of body, given where it is. */
type Paint = number | ((x: number, y: number, z: number) => number);
interface Ring { at: P3; /** Half size across, toward the front and toward the back. */ size: P3; w: Weights }

const tint = new THREE.Color(), tones = new Map<number, P3>();
/** Colour as the bytes the materials expect: the square root of its linear value. */
function tone(hex: number): P3 {
  let c = tones.get(hex);
  if (!c) { tint.setHex(hex); tones.set(hex, (c = [Math.round(Math.sqrt(tint.r) * 255), Math.round(Math.sqrt(tint.g) * 255), Math.round(Math.sqrt(tint.b) * 255)])); }
  return c;
}
/** Collects the skin and clothes of one figure, tied to its bones. */
class Skin {
  private pos: number[] = []; private nor: number[] = []; private col: number[] = []; private bone: number[] = []; private weight: number[] = [];

  private corner(p: P3, n: P3, hex: number, w: Weights): void {
    const c = tone(hex);
    this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0], n[1], n[2]); this.col.push(c[0], c[1], c[2], 255);
    for (let i = 0; i < 4; i++) { this.bone.push(w[i] ? boneIndex.get(w[i][0])! : 0); this.weight.push(w[i]?.[1] ?? 0); }
  }

  /** Smooth surface through a grid of points; rows run up, columns run counter-clockwise seen from above. */
  grid(p: readonly (readonly P3[])[], w: (i: number, j: number) => Weights, paint: Paint, wrap: boolean): void {
    const rows = p.length, cols = p[0].length, sum = p.map((r) => r.map(() => [0, 0, 0])), last = cols - 1;
    for (let i = 0; i + 1 < rows; i++) for (let j = 0; j < last; j++) {
      const a = p[i][j], b = p[i][j + 1], c = p[i + 1][j + 1], d = p[i + 1][j], u = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], v = [d[0] - b[0], d[1] - b[1], d[2] - b[2]];
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      for (const s of [sum[i][j], sum[i][j + 1], sum[i + 1][j + 1], sum[i + 1][j]]) for (let k = 0; k < 3; k++) s[k] += n[k];
    }
    if (wrap) for (let i = 0; i < rows; i++) { const a = sum[i][0], b = sum[i][last]; for (let k = 0; k < 3; k++) a[k] = b[k] = a[k] + b[k]; }
    const N = (i: number, j: number): P3 => { const s = sum[i][j], l = Math.hypot(s[0], s[1], s[2]) || 1; return [s[0] / l, s[1] / l, s[2] / l]; };
    for (let i = 0; i + 1 < rows; i++) for (let j = 0; j < last; j++) {
      const a = p[i][j], c = p[i + 1][j + 1], hex = typeof paint === 'number' ? paint : paint((a[0] + c[0]) / 2, (a[1] + c[1]) / 2, (a[2] + c[2]) / 2);
      for (const [r, q] of [[i, j], [i, j + 1], [i + 1, j + 1], [i, j], [i + 1, j + 1], [i + 1, j]] as const) this.corner(p[r][q], N(r, q), hex, w(r, q));
    }
  }

  /** A rounded tube through rings, closed at both ends. `axis` is the way it runs. */
  tube(rings: readonly Ring[], paint: Paint, axis: 'up' | 'down' | 'left' | 'right' = 'up', seg = 14, square = 2.3, front = false): void {
    const shape = (a: number) => { const c = Math.cos(a), s = Math.sin(a), k = Math.pow(Math.pow(Math.abs(c), square) + Math.pow(Math.abs(s), square), -1 / square); return [c * k, s * k]; };
    const point = (r: Ring, j: number): P3 => {
      const u = (j / seg) * 2 - 1, even = (j / seg) * Math.PI * 2 + Math.PI / 2, [c, s] = shape(front ? Math.PI / 2 + Math.PI * (0.34 * u + 0.66 * u * u * u) : even), f = s > 0 ? r.size[1] : r.size[2];
      if (axis === 'up') return [r.at[0] + c * r.size[0], r.at[1], r.at[2] - s * -f];
      if (axis === 'down') return [r.at[0] - c * r.size[0], r.at[1], r.at[2] + s * f];
      if (axis === 'left') return [r.at[0], r.at[1] + c * r.size[0], r.at[2] - s * -f * -1];
      return [r.at[0], r.at[1] - c * r.size[0], r.at[2] + s * f];
    };
    const tip = (r: Ring) => Array.from({ length: seg + 1 }, () => r.at), all = [tip(rings[0]), ...rings.map((r) => Array.from({ length: seg + 1 }, (_, j) => point(r, j))), tip(rings[rings.length - 1])], w = [rings[0], ...rings, rings[rings.length - 1]];
    this.grid(all.map((r) => (axis === 'up' ? [...r].reverse() : [...r].reverse())), (i) => w[i].w, paint, true);
  }

  /** An egg shape on one bone. */
  ball(x: number, y: number, z: number, rx: number, ry: number, rz: number, color: number, bone: string, seg = 10): void {
    const rows = Math.max(4, Math.round(seg * 0.6)), w: Weights = [[bone, 1]];
    this.grid(Array.from({ length: rows + 1 }, (_, i) => { const t = Math.PI * (1 - i / rows), s = Math.sin(t); return Array.from({ length: seg + 1 }, (_, j) => { const a = (j / seg) * Math.PI * 2; return [x + rx * s * Math.sin(a), y + ry * Math.cos(t), z + rz * s * Math.cos(a)] as P3; }); }), () => w, color, true);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(this.nor.map((v) => Math.round(v * 127))), 3, true));
    g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(this.col), 4, true));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint8Array(this.bone), 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.weight, 4));
    return g;
  }
}

type Hair = 'crop' | 'swept' | 'curly' | 'bob' | 'long' | 'bun' | 'tail' | 'bald' | 'afro';
type Top = 'tee' | 'tank' | 'shirt' | 'suit' | 'vest' | 'polo' | 'dress' | 'bikini' | 'bare' | 'hoodie' | 'crop';
type Bottom = 'trousers' | 'shorts' | 'skirt' | 'long' | 'swim';
type Hat = 'cap' | 'straw' | 'police' | 'pillbox' | 'none' | 'ears';
export interface Look {
  woman: boolean; skin: number; hair: number; cut: Hair; hat: Hat; hatColor: number; shades: boolean; beard: boolean; build: number;
  top: Top; topColor: number; trim: number; bottom: Bottom; bottomColor: number; shoes: number; child?: boolean; apron?: boolean; band?: boolean; tie?: number; badge?: boolean;
}

const mirror = (rings: readonly Ring[]): Ring[] => rings.map((r) => ({ at: [-r.at[0], r.at[1], r.at[2]], size: r.size, w: r.w.map(([b, v]) => [b.replace('Left', 'Right'), v] as const) }));
const one = (bone: string): Weights => [[bone, 1]];
const both = (a: string, b: string, t = 0.5): Weights => [[a, 1 - t], [b, t]];

function buildFigure(l: Look): THREE.BufferGeometry {
  const stubble = tint.setHex(l.skin).lerp(new THREE.Color(l.hair), 0.55).getHex(), k = new Skin(), W = l.woman, bulk = l.build, skin = l.skin, dark = tint.setHex(skin).multiplyScalar(0.62).getHex();
  const cloth = l.top !== 'bare' && l.top !== 'bikini', jacket = l.top === 'suit', loose = cloth ? (l.top === 'hoodie' ? 0.016 : l.top === 'shirt' || jacket ? 0.011 : 0.006) : 0;
  // Torso, from hips to neck: half width, front, back.
  const body: [number, number, number, number, Weights][] = W
    ? [[0.875, 0.1, 0.075, 0.09, one('Hips')], [0.93, 0.158, 0.095, 0.122, one('Hips')], [0.99, 0.168, 0.1, 0.122, one('Hips')], [1.05, 0.154, 0.098, 0.1, both('Hips', 'Spine')], [1.12, 0.132, 0.09, 0.082, both('Spine', 'Spine1', 0.3)], [1.18, 0.126, 0.09, 0.08, both('Spine', 'Spine1', 0.7)], [1.25, 0.136, 0.108, 0.088, both('Spine1', 'Spine2', 0.4)], [1.31, 0.146, 0.128, 0.094, both('Spine1', 'Spine2', 0.8)], [1.36, 0.152, 0.118, 0.096, one('Spine2')], [1.42, 0.156, 0.086, 0.092, one('Spine2')], [1.462, 0.134, 0.062, 0.078, one('Spine2')], [1.492, 0.062, 0.046, 0.056, one('Spine2')]]
    : [[0.875, 0.105, 0.08, 0.09, one('Hips')], [0.93, 0.15, 0.1, 0.112, one('Hips')], [0.99, 0.158, 0.106, 0.114, one('Hips')], [1.05, 0.15, 0.106, 0.1, both('Hips', 'Spine')], [1.12, 0.146, 0.104, 0.092, both('Spine', 'Spine1', 0.3)], [1.18, 0.15, 0.108, 0.092, both('Spine', 'Spine1', 0.7)], [1.25, 0.16, 0.118, 0.1, both('Spine1', 'Spine2', 0.4)], [1.31, 0.172, 0.126, 0.108, both('Spine1', 'Spine2', 0.8)], [1.36, 0.179, 0.122, 0.112, one('Spine2')], [1.42, 0.178, 0.098, 0.106, one('Spine2')], [1.465, 0.152, 0.072, 0.088, one('Spine2')], [1.495, 0.072, 0.052, 0.062, one('Spine2')]];
  const waist = l.top === 'crop' ? 1.16 : l.bottom === 'trousers' || l.bottom === 'shorts' ? (l.top === 'suit' || l.top === 'shirt' || l.top === 'hoodie' ? 0.925 : 1.0) : 1.04;
  const neckline = l.top === 'tank' || l.top === 'crop' ? 1.42 : l.top === 'dress' ? 1.4 : 1.475;
  const topPaint: Paint = (x, y, z) => {
    const front = z > 0.02, ax = Math.abs(x);
    if (l.top === 'bare') return y < 1.03 ? l.bottomColor : skin;
    if (l.top === 'bikini') return (y > 1.27 && y < 1.35 && (front || y < 1.315)) || (ax > 0.07 && ax < 0.085 && y > 1.3 && y < 1.44) ? l.topColor : y < 0.985 ? l.bottomColor : skin;
    if (y < waist) return l.bottomColor;
    if (l.top === 'crop' && y < waist + 0.02) return skin;
    if ((l.top === 'tank' || l.top === 'dress' || l.top === 'crop') && y > 1.37 && !(ax > 0.06 && ax < 0.115)) return front || y > neckline ? skin : l.topColor;
    if (jacket || l.top === 'vest') { const open = 0.012 + 0.075 * Math.max(0, (y - 1.17) / 0.27); if (front && y > 1.17 && ax < open) return l.tie !== undefined && ax < 0.018 ? l.tie : l.trim; if (front && y > 1.17 && ax < open + 0.02) return tint.setHex(l.topColor).multiplyScalar(0.72).getHex(); if (front && ax < 0.008) return tint.setHex(l.topColor).multiplyScalar(0.6).getHex(); }
    if (l.top === 'shirt') { const open = Math.max(0, (y - 1.36) * 0.62); if (front && ax < open) return skin; if (front && ax < 0.011) return l.trim; if (l.trim !== l.topColor && ((ax > 0.06 && ax < 0.085) || (!front && ax < 0.02))) return l.trim; }
    if (l.top === 'polo' && y > 1.45) return l.trim;
    if (l.top === 'hoodie' && y < waist + 0.05) return l.trim;
    if (l.top === 'tee' && l.trim !== l.topColor && y > 1.21 && y < 1.3) return l.trim;
    if (l.band && ((y > 1.12 && y < 1.17) || (ax > 0.07 && ax < 0.11 && y > 1.17))) return 0xf1f3e4;
    if (l.apron && front && ax < 0.105) return 0xf7f3e8;
    if (l.badge && front && x > 0.055 && x < 0.1 && y > 1.33 && y < 1.38) return 0xe6b64a;
    return l.topColor;
  };
  // Extra rows so stripes and hems have crisp edges.
  const rows: Ring[] = [];
  const col = (i: 1 | 2 | 3) => curve(body.map((b) => [b[0], b[i]] as const)), hw = col(1), df = col(2), db = col(3), nearest = (y: number) => body.reduce((a, b) => (Math.abs(b[0] - y) < Math.abs(a[0] - y) ? b : a))[4];
  for (let y = 0.875; y <= 1.4925; y += 0.0253) { const g = y > waist && y < 1.47 ? loose : 0.004; rows.push({ at: [0, y, 0], size: [hw(y) * (y < 1.3 ? bulk : 1) + g, df(y) * bulk + g, db(y) * bulk + g], w: nearest(y) }); }
  k.tube(rows, topPaint, 'up', 30, 2.35, true);
  if ((l.bottom === 'trousers' || l.bottom === 'shorts') && waist >= 1) k.tube([1.0, 1.035].map((y) => ({ at: [0, y, 0], size: [hw(y) * bulk + 0.009, df(y) * bulk + 0.009, db(y) * bulk + 0.009], w: nearest(y) })), (x, _y, z) => (z > 0 && Math.abs(x) < 0.025 ? 0xd9c27a : 0x3b2a20), 'up', 24, 2.35);

  // Neck and head.
  k.tube([[1.46, 0.062], [1.5, 0.052], [1.545, 0.05], [1.59, 0.052]].map(([y, r], i) => ({ at: [0, y, 0.002 + i * 0.004], size: [r * (W ? 0.86 : 1), r, r], w: i < 1 ? one('Spine2') : i === 1 ? both('Spine2', 'Neck') : i === 2 ? one('Neck') : one('Head') })), skin, 'up', 12);
  const big = l.child ? 1.2 : 1, HY = 1.6, hs = (v: number) => HY + (v - HY) * big, face = 0.012;
  const skull: [number, number, number, number][] = W ? [[1.55, 0.026, 0.07, 0.02], [1.572, 0.045, 0.088, 0.045], [1.588, 0.053, 0.091, 0.06], [1.605, 0.06, 0.094, 0.072], [1.645, 0.07, 0.096, 0.09], [1.69, 0.075, 0.096, 0.1], [1.735, 0.075, 0.093, 0.1], [1.775, 0.064, 0.079, 0.088], [1.803, 0.044, 0.053, 0.062], [1.817, 0.018, 0.022, 0.026]] : [[1.543, 0.036, 0.076, 0.02], [1.567, 0.056, 0.094, 0.05], [1.586, 0.063, 0.097, 0.066], [1.605, 0.068, 0.099, 0.078], [1.645, 0.074, 0.099, 0.094], [1.69, 0.078, 0.099, 0.102], [1.735, 0.078, 0.096, 0.103], [1.775, 0.067, 0.083, 0.09], [1.803, 0.047, 0.056, 0.064], [1.817, 0.02, 0.024, 0.028]];
  k.tube(skull.map(([y, x, f, b]) => ({ at: [0, hs(y), face], size: [x * big, f * big, b * big], w: one('Head') })), (x, y, z) => (l.beard && z > -0.01 && y < hs(1.602 + 0.5 * Math.max(0, Math.abs(x) - 0.022)) ? stubble : skin), 'up', 26, 2.25);
  const on = (x: number, y: number, z: number): P3 => [x * big, hs(y), face + (z - face) * big];
  const dab = (x: number, y: number, z: number, rx: number, ry: number, rz: number, c: number, seg = 8) => { const p = on(x, y, z); k.ball(p[0], p[1], p[2], rx * big, ry * big, rz * big, c, 'Head', seg); };
  for (const s of [-1, 1]) {
    dab(s * 0.08, 1.662, 0.004, 0.012, 0.024, 0.016, skin);
    dab(s * 0.031, 1.684, 0.101, 0.0135, W ? 0.0095 : 0.008, 0.007, 0xfbf7ee); dab(s * 0.031, 1.684, 0.1065, 0.0062, 0.0072, 0.004, 0x3a2a20);
    dab(s * 0.032, 1.707, 0.102, 0.018, 0.0035, 0.006, l.hair);
  }
  dab(0, 1.66, 0.111, 0.011, 0.02, 0.012, skin); dab(0, 1.647, 0.116, 0.014, 0.0095, 0.012, skin);
  dab(0, 1.612, 0.104, 0.021, W ? 0.0055 : 0.0035, 0.007, W ? 0xb8564f : dark);

  // Hair: a shell over the skull whose lower edge follows the cut.
  const radius = (i: 1 | 2 | 3) => curve(skull.map((s) => [s[0], s[i]] as const)), rx = radius(1), rf = radius(2), rb = radius(3);
  const shell = (edge: (a: number) => number, thick: number, puff: number, drop = 0, color = l.hair, top = 1.832) => {
    const seg = 22, n = 9;
    const at = (a: number, t: number): P3 => { const y = top + (edge(a) - top) * Math.pow(t, 0.8), yy = Math.min(1.813, Math.max(1.6, y - 0.018 * (1 - t))), c = Math.sin(a), s = Math.cos(a), f = s > 0 ? rf(yy) : rb(yy), g = t === 0 ? 0 : 1, fall = drop * Math.max(0, 1.62 - y); return on(c * (rx(yy) * g + thick + puff * Math.sin(Math.PI * Math.min(1, t))) * (t === 0 ? 0 : 1), y, face + s * (f * g + thick + puff * Math.sin(Math.PI * Math.min(1, t))) * (t === 0 ? 0 : 1) - fall); };
    const g = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: seg + 1 }, (_, j) => at((j / seg) * Math.PI * 2, 1 - i / n)));
    k.grid(g, () => one('Head'), color, true);
    // Turn the lower edge inwards so the shell looks solid.
    k.grid([Array.from({ length: seg + 1 }, (_, j) => { const p = at((j / seg) * Math.PI * 2, 1), q = on(0, 0, face); return [p[0] * 0.86, p[1] + 0.004, q[2] + (p[2] - q[2]) * 0.86] as P3; }), g[0]], () => one('Head'), color, true);
  };
  const side = (a: number) => Math.abs(Math.sin(a)), front = (a: number) => Math.max(0, Math.cos(a)), rear = (a: number) => Math.max(0, -Math.cos(a));
  const hatted = l.hat !== 'none' && l.hat !== 'ears';
  if (l.cut === 'crop') shell((a) => 1.752 - 0.06 * side(a) - 0.12 * rear(a), 0.008, 0.002);
  if (l.cut === 'swept') { shell((a) => 1.757 - 0.07 * side(a) - 0.14 * rear(a), 0.01, hatted ? 0 : 0.008); if (!hatted) for (let i = 0; i < 5; i++) dab(-0.045 + i * 0.022, 1.8 + 0.007 * Math.sin(i * 1.4), 0.072 - i * 0.004, 0.022, 0.02, 0.034, l.hair); }
  if (l.cut === 'curly') { shell((a) => 1.755 - 0.085 * side(a) - 0.15 * rear(a), 0.012, 0.006); if (!hatted) for (let i = 0; i < 22; i++) { const a = i * 2.4, y = 1.72 + 0.1 * (i / 22), r = Math.sqrt(Math.max(0.08, 1 - ((y - 1.7) / 0.13) ** 2)); if (Math.cos(a) > 0.5 && y < 1.76) continue; dab(Math.sin(a) * 0.082 * r, y + 0.006, face + Math.cos(a) * 0.1 * r, 0.026, 0.026, 0.026, l.hair, 7); } }
  if (l.cut === 'afro') shell((a) => 1.765 - 0.12 * side(a) - 0.15 * rear(a), 0.03, hatted ? 0 : 0.045, 0, l.hair, 1.88);
  if (l.cut === 'bob') shell((a) => (front(a) > 0.62 ? 1.752 : 1.752 - 0.17 * Math.min(1, (0.62 - front(a)) * 2.4)), 0.013, 0.007);
  if (l.cut === 'long') shell((a) => (front(a) > 0.6 ? 1.757 : 1.757 - 0.34 * Math.min(1, (0.6 - front(a)) * 2.2)), 0.014, 0.008, 0.12);
  if (l.cut === 'bun' || l.cut === 'tail') shell((a) => 1.757 - 0.075 * side(a) - 0.12 * rear(a), 0.009, 0.004);
  if (l.cut === 'bun') dab(0, 1.79, -0.095, 0.042, 0.04, 0.038, l.hair, 10);
  if (l.cut === 'tail') { dab(0, 1.755, -0.108, 0.024, 0.024, 0.026, l.hair); for (let i = 0; i < 6; i++) dab(0, 1.73 - i * 0.036, -0.13 - 0.012 * Math.sin(i * 0.8), 0.027 - i * 0.002, 0.034, 0.024 - i * 0.002, l.hair); }
  const brim = (y: number, out: number, color: number, fr: number, onlyFront = false) => { const seg = 20, ring = (r: number, dy: number) => Array.from({ length: seg + 1 }, (_, j) => { const a = onlyFront ? -1.05 + (j / seg) * 2.1 : (j / seg) * Math.PI * 2; return on(Math.sin(a) * (0.084 + r), y + dy - (onlyFront ? 0.018 * (r / 0.08) * (Math.abs(Math.sin(a)) + 0.3) : 0), face + Math.cos(a) * (0.1 * fr + r)); }); k.grid([ring(out, 0.004), ring(0, 0.006)], () => one('Head'), color, !onlyFront); k.grid([ring(0, -0.004), ring(out, -0.002)], () => one('Head'), color, !onlyFront); };
  if (l.hat === 'cap') { shell(() => 1.752, 0.016, 0.004, 0, l.hatColor, 1.838); brim(1.756, 0.075, l.trim === l.hatColor ? l.hatColor : l.hatColor, 1, true); }
  if (l.hat === 'straw') { shell(() => 1.755, 0.018, 0.004, 0, l.hatColor, 1.858); brim(1.758, 0.085, l.hatColor, 1); shell(() => 1.757, 0.0215, 0, 0, l.trim, 1.79); }
  if (l.hat === 'police') { shell(() => 1.755, 0.015, 0, 0, 0x16213a, 1.8); const ring = (r: number, y: number) => Array.from({ length: 23 }, (_, j) => { const a = (j / 22) * Math.PI * 2; return on(Math.sin(a) * (0.09 + r), y, face + Math.cos(a) * (0.11 + r)); }); k.grid([ring(0.0, 1.785), ring(0.028, 1.812), ring(0.02, 1.83), ring(-0.05, 1.842), ring(-0.09, 1.843)], () => one('Head'), 0x22335a, true); brim(1.757, 0.05, 0x11151c, 1, true); dab(0, 1.795, 0.128, 0.016, 0.018, 0.006, 0xe6b64a); }
  if (l.hat === 'pillbox') shell(() => 1.768, 0.012, 0.0, 0, l.hatColor, 1.85);
  if (l.hat === 'ears') for (const s of [-1, 1]) dab(s * 0.092, 1.665, 0.004, 0.022, 0.036, 0.03, 0xf0a020);
  if (l.shades) { for (const s of [-1, 1]) { dab(s * 0.032, 1.684, 0.108, 0.026, 0.018, 0.008, 0x15191e, 10); const a = on(s * 0.07, 1.69, 0.05); k.ball(a[0], a[1], a[2], 0.005 * big, 0.005 * big, 0.05 * big, 0x15191e, 'Head', 6); } dab(0, 1.69, 0.114, 0.012, 0.004, 0.005, 0x15191e, 6); }

  // Arms, drawn for the left side and mirrored.
  const slim = (W ? 0.86 : 1) * (0.5 + 0.5 * bulk), J = 1.42, z = -0.01, sleeve = l.top === 'suit' || l.top === 'hoodie' || (l.top === 'shirt' && l.bottom === 'long') ? 0.7 : l.top === 'tee' || l.top === 'shirt' || l.top === 'polo' ? 0.36 : l.top === 'vest' ? 0.7 : 0;
  const sleeveColor = l.top === 'vest' ? l.trim : l.topColor, arm: Ring[] = [];
  const armAt = curve([[0.1, 0.03], [0.124, 0.05], [0.146, 0.064], [0.165, 0.069], [0.185, 0.068], [0.21, 0.061], [0.24, 0.054], [0.34, 0.047], [0.44, 0.04], [0.5, 0.041], [0.58, 0.037], [0.717, 0.026]]);
  const marks = [0.1, 0.124, 0.146, 0.165, 0.185, 0.21, 0.24, 0.3, 0.36, 0.361, 0.4, 0.44, 0.465, 0.49, 0.54, 0.6, 0.66, 0.7, 0.701, 0.73];
  // The first rings follow the chest as well as the arm, so the shoulder stretches instead of opening.
  for (const x of marks) { const covered = sleeve > 0 && x <= sleeve, r = armAt(x) * slim + (covered ? 0.006 + 0.012 * Math.max(0, (x - 0.2) / 0.5) * (sleeve < 0.5 ? 1.6 : 0.5) : 0), bend = x < 0.22 ? both('Spine2', 'LeftArm', Math.min(0.85, Math.max(0, (x - 0.1) * 7.5))) : x < 0.43 ? one('LeftArm') : x < 0.45 ? both('LeftArm', 'LeftForeArm', 0.25) : x < 0.48 ? both('LeftArm', 'LeftForeArm') : x < 0.5 ? both('LeftArm', 'LeftForeArm', 0.75) : one('LeftForeArm'); arm.push({ at: [x, J, z], size: [r, r * 0.95, r], w: bend }); }
  const armPaint: Paint = (x) => (sleeve > 0 && Math.abs(x) < sleeve ? (l.top === 'hoodie' && Math.abs(x) > 0.66 ? l.trim : l.band && Math.abs(x) > 0.28 && Math.abs(x) < 0.33 ? 0xf1f3e4 : jacket && Math.abs(x) > 0.67 ? l.trim : sleeveColor) : skin);
  const hand: Ring[] = [[0.71, 0.02, 0.024], [0.74, 0.017, 0.036], [0.78, 0.016, 0.042], [0.805, 0.0155, 0.041], [0.84, 0.014, 0.037], [0.87, 0.012, 0.031], [0.893, 0.007, 0.017]].map(([x, a, b], i) => ({ at: [x, J - 0.001, z], size: [a, b, b], w: i < 2 ? one('LeftHand') : i === 2 ? both('LeftHand', 'LeftHandMiddle1', 0.3) : i === 3 ? both('LeftHand', 'LeftHandMiddle1', 0.8) : i === 4 ? both('LeftHandMiddle1', 'LeftHandMiddle2') : one('LeftHandMiddle3') }));
  const thumb: Ring[] = [[0.735, 0.013, 0.02], [0.76, 0.012, 0.042], [0.79, 0.011, 0.054], [0.812, 0.007, 0.058]].map(([x, r, dz]) => ({ at: [x, J - 0.004, z + dz], size: [r, r, r], w: one('LeftHandThumb1') }));
  for (const [rings, paint, seg] of [[arm, armPaint, 12], [hand, skin, 10], [thumb, skin, 7]] as const) { k.tube(rings, paint, 'left', seg); k.tube(mirror(rings), paint, 'right', seg); }

  // Legs and shoes.
  const heavy = (W ? 1.02 : 1) * (0.45 + 0.55 * bulk), legAt = curve([[0.075, 0.034], [0.12, 0.034], [0.2, 0.042], [0.36, 0.054], [0.46, 0.05], [0.53, 0.05], [0.6, 0.055], [0.75, 0.071], [0.9, 0.083], [0.98, 0.086]]);
  const hem = l.bottom === 'trousers' ? 0.1 : l.bottom === 'shorts' ? 0.6 : l.bottom === 'swim' ? 0.74 : 2;
  const leg: Ring[] = [0.985, 0.95, 0.88, 0.8, 0.741, 0.74, 0.68, 0.601, 0.6, 0.57, 0.532, 0.49, 0.42, 0.34, 0.26, 0.18, 0.12, 0.1, 0.099, 0.075].map((y) => {
    const on0 = y >= hem, r = legAt(y) * heavy + (on0 ? (l.bottom === 'trousers' ? 0.007 + 0.016 * Math.max(0, (0.5 - y) / 0.4) : 0.008 + 0.022 * Math.max(0, (0.95 - y) / 0.35)) : 0);
    return { at: [0.088 + (W ? 0.002 : 0.006), y, -0.004 - 0.012 * Math.max(0, 1 - Math.abs(y - 0.36) / 0.16)], size: [r * 0.94, r, r * 1.04], w: y > 0.6 ? one('LeftUpLeg') : y > 0.55 ? both('LeftUpLeg', 'LeftLeg', 0.2) : y > 0.51 ? both('LeftUpLeg', 'LeftLeg') : y > 0.45 ? both('LeftUpLeg', 'LeftLeg', 0.82) : one('LeftLeg') };
  });
  const legPaint: Paint = (_x, y) => (y > hem ? l.bottomColor : l.shoes === 0xf6f3ea && y < 0.13 ? 0xf6f3ea : skin);
  k.tube(leg, legPaint, 'down', 14); k.tube(mirror(leg), legPaint, 'down', 14);
  const barefoot = l.top === 'bikini' || (l.top === 'bare' && l.bottom === 'swim'), shoe = barefoot ? skin : l.shoes;
  for (const s of [-1, 1]) {
    const b = s > 0 ? 'Left' : 'Right', x = s * 0.096;
    const foot: Ring[] = [[-0.064, 0.026, 0.05, 0.034], [-0.045, 0.036, 0.075, 0.0], [-0.01, 0.038, 0.09, 0.0], [0.03, 0.039, 0.08, 0.0], [0.075, 0.043, 0.06, 0.0], [0.115, 0.044, 0.05, 0.0], [0.15, 0.036, 0.042, 0.0], [0.172, 0.018, 0.03, 0.01]].map(([z0, w0, top, low]) => ({ at: [x + s * 0.004 * (z0 > 0.05 ? 1 : 0), (top + low) / 2 + 0.002, z0], size: [w0, (top - low) / 2, 0], w: z0 > 0.1 ? both(`${b}Foot`, `${b}ToeBase`, 0.7) : one(`${b}Foot`) }));
    const seg = 12, ringPts = foot.map((r) => Array.from({ length: seg + 1 }, (_, j) => { const a = -(j / seg) * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a), q = Math.pow(Math.pow(Math.abs(c), 2.8) + Math.pow(Math.abs(sn), 2.8), -1 / 2.8); return [r.at[0] + c * q * r.size[0], r.at[1] + sn * q * r.size[1], r.at[2]] as P3; }));
    const cap = (r: Ring) => Array.from({ length: seg + 1 }, () => r.at);
    k.grid([cap(foot[0]), ...ringPts, cap(foot[foot.length - 1])], (i) => foot[Math.min(foot.length - 1, Math.max(0, i - 1))].w, (_x, y) => (!barefoot && y < 0.02 ? (l.shoes === 0xf6f3ea ? 0xd3ccbc : 0x1b1d20) : shoe), true);
  }

  // Skirts hang from the hips and follow each leg a little.
  if (l.bottom === 'skirt' || l.bottom === 'long') {
    const end = l.bottom === 'long' ? 0.24 : 0.58, seg = 24, flare = l.bottom === 'long' ? 0.09 : 0.1, levels = Array.from({ length: 9 }, (_, i) => 1.05 + ((end - 1.05) * i) / 8), color = l.top === 'dress' ? l.topColor : l.bottomColor;
    const pts = levels.map((y) => Array.from({ length: seg + 1 }, (_, j) => { const a = (j / seg) * Math.PI * 2, d = (1.05 - y) / (1.05 - end), fold = 1 + 0.05 * d * Math.cos(a * 6), yy = Math.max(0.93, y); return [Math.sin(a) * ((hw(yy) * bulk + 0.012 + flare * d) * fold), y, Math.cos(a) * ((Math.cos(a) > 0 ? df(yy) : db(yy)) * bulk + 0.012 + flare * d) * fold] as P3; }));
    const hang = (i: number, j: number): Weights => { const y = levels[levels.length - 1 - i], x = Math.sin((j / seg) * Math.PI * 2), t = Math.min(0.72, Math.max(0, (0.98 - y) * 1.7)), s = 0.5 + 0.5 * Math.min(1, Math.max(-1, x * 1.6)); return [['Hips', 1 - t], ['LeftUpLeg', t * s], ['RightUpLeg', t * (1 - s)]]; };
    const paint: Paint = (x, y, zz) => (l.apron && zz > 0.03 && Math.abs(x) < 0.12 && y > end + 0.1 ? 0xf7f3e8 : y < end + 0.03 && l.top !== 'dress' ? l.trim : color), up = [...pts].reverse();
    k.grid(up, hang, paint, true);
    k.grid(up.map((r) => [...r].reverse()), (i, j) => hang(i, seg - j), tint.setHex(color).multiplyScalar(0.7).getHex(), true);
  }
  if (l.badge) { k.tube([1.0, 1.045].map((y) => ({ at: [0, y, 0], size: [hw(y) * bulk + 0.016, df(y) * bulk + 0.016, db(y) * bulk + 0.016], w: nearest(y) })), 0x14171c, 'up', 24, 2.35); for (const [x, zz] of [[-0.17, 0.02], [0.16, 0.05], [0.13, -0.09]]) k.ball(x * bulk, 0.985, zz, 0.024, 0.055, 0.03, 0x14171c, 'Hips', 8); }
  return k.build();
}

const SKINS = [0xf3cdab, 0xe2ab83, 0xc98a5e, 0xa3683f, 0x7a4a2e, 0x57331f], HAIRS = [0x1b1512, 0x3a2519, 0x6b4226, 0xc08a45, 0xe2bf7a, 0x9b3f22, 0xb9b3ab];
const BRIGHTS = [0xff7a66, 0x2fa8a3, 0xf6c445, 0x4d7fc4, 0xf4f1e8, 0xe85d8a, 0x7cc08a, 0xf29b4b, 0x8b6fc0, 0x2c3e57], CALM = [0x2f3f56, 0xe6dac2, 0x8d6e52, 0x33373d, 0x7f9bb4, 0xf3efe4, 0x5d6b4c], SHOES = [0xf6f3ea, 0x33373d, 0xc06a45, 0x8a5a3c, 0xf6f3ea];

/** A passer-by, different for every number. */
/** Somebody out at a Breakers game: a team jersey or shirt more often than not, some caps, and every build. */
function fanLook(n: number): Look {
  const r = seeded(`fan-${n}`), base = civilianLook(n * 2 + (n % 5 < 2 ? 1 : 0) + 60), team = n % 10, plain = [0xe9e6de, 0x23272d, 0x7d858c, 0x2b3a55][n % 4];
  const shirt: Partial<Look> = team < 4 ? { top: 'tank', topColor: team === 3 ? 0xf4efe4 : 0x1f9fb0, trim: team === 3 ? 0x1f9fb0 : 0xffffff } : team < 7 ? { top: 'tee', topColor: team === 6 ? 0xf4efe4 : 0x1f9fb0, trim: team === 6 ? 0x1f9fb0 : 0xf4efe4 } : { top: 'tee', topColor: plain, trim: plain };
  return { ...base, ...shirt, hat: n % 10 === 1 || n % 10 === 5 || n % 10 === 8 ? 'cap' : 'none', hatColor: n % 10 === 8 ? 0x23272d : 0x1f9fb0, cut: /afro|curly|swept/.test(base.cut) ? 'crop' : base.cut, shades: false, build: [0.88, 1.0, 1.32, 0.95, 1.2, 1.05, 1.42, 1.1][n % 8] * (0.98 + r() * 0.04), bottom: n % 3 === 0 ? 'shorts' : 'trousers', bottomColor: [0x2f3f56, 0x23262b, 0x5f7fa3, 0xb9a688][(n >> 1) % 4] };
}
export function civilianLook(n: number): Look {
  const r = seeded(`local-${n}`), pick = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length)], woman = n % 2 === 1, topColor = pick(BRIGHTS), beach = n % 7 === 3;
  const top: Top = beach ? (woman ? 'bikini' : 'bare') : pick(woman ? (['tee', 'tank', 'dress', 'dress', 'crop', 'shirt'] as const) : (['tee', 'tee', 'shirt', 'shirt', 'tank', 'polo', 'hoodie', 'suit'] as const));
  const bottom: Bottom = beach ? 'swim' : top === 'dress' ? pick(['skirt', 'long'] as const) : top === 'suit' ? 'trousers' : woman ? pick(['shorts', 'skirt', 'trousers', 'skirt'] as const) : pick(['trousers', 'shorts', 'shorts', 'trousers'] as const);
  const look: Look = {
    woman, skin: pick(SKINS), hair: pick(HAIRS), cut: pick(woman ? (['long', 'bob', 'bun', 'tail', 'long', 'afro'] as const) : (['crop', 'swept', 'curly', 'crop', 'swept', 'bald', 'afro'] as const)), hat: r() < 0.14 ? 'cap' : r() < 0.12 ? 'straw' : 'none', hatColor: r() < 0.5 ? pick(BRIGHTS) : 0xe9d3a1, shades: r() < 0.3, beard: !woman && r() < 0.28, build: 0.92 + r() * (woman ? 0.2 : 0.3),
    top, topColor: top === 'suit' ? pick([0x2c3e57, 0xe8dcc6, 0x5c7f8d, 0xf0b7a4]) : topColor, trim: top === 'suit' ? 0xf7f3ea : r() < 0.45 ? pick(BRIGHTS) : top === 'shirt' ? 0xf7f3ea : topColor, bottom, bottomColor: top === 'suit' ? pick([0x2c3e57, 0xe8dcc6]) : beach || bottom === 'skirt' ? pick(BRIGHTS) : pick(CALM), shoes: pick(SHOES),
  };
  if (look.hat !== 'none' && /afro|curly|swept/.test(look.cut)) look.cut = 'crop';
  return look;
}

const HERO: Look = { woman: false, skin: 0xd59a6c, hair: 0x2a1a12, cut: 'swept', hat: 'none', hatColor: 0, shades: true, beard: true, build: 1.02, top: 'shirt', topColor: 0x1fa6a0, trim: 0xfdf3dc, bottom: 'trousers', bottomColor: 0x29313d, shoes: 0xf6f3ea };

function uniformLook(kind: Exclude<Uniform, 'kid'>, n: number): Look {
  if (kind === 'fan') return fanLook(n);
  const base = civilianLook(n * 5 + (kind === 'maid' || kind === 'concierge' ? 1 : 2)), worn: Look = { ...base, hat: 'none', shades: false, build: Math.min(1.12, base.build), cut: base.woman ? (base.cut === 'long' || base.cut === 'afro' ? 'bun' : base.cut) : base.cut, shoes: 0x23262b, bottom: 'trousers', bottomColor: 0x23262b };
  const over: Record<Exclude<Uniform, 'kid' | 'fan'>, Partial<Look>> = {
    concierge: { top: 'suit', topColor: 0x1f5f6b, trim: 0xfdf6e6, tie: 0xe6b64a, bottomColor: 0x1f5f6b }, bellhop: { top: 'suit', topColor: 0xb23a48, trim: 0xf7e3b0, hat: 'pillbox', hatColor: 0xb23a48, bottomColor: 0x23262b },
    maid: { top: 'dress', topColor: 0x4f9d94, trim: 0xf7f3e8, bottom: 'skirt', bottomColor: 0x4f9d94, apron: true, shoes: 0xf6f3ea }, bartender: { top: 'vest', topColor: 0x23262b, trim: 0xf7f3ea, tie: 0xb23a48 },
    waiter: { top: 'suit', topColor: 0xf7f3ea, trim: 0xf7f3ea, tie: 0x23262b }, security: { top: 'suit', topColor: 0x262a31, trim: 0xf2f0ea, tie: 0x262a31, shades: true, build: 1.14 },
    police: { top: 'shirt', topColor: 0x2b4272, trim: 0x2b4272, bottomColor: 0x1b2742, hat: 'police', badge: true, shades: n % 3 === 0 }, ramp: { top: 'tee', topColor: 0xf28a1e, trim: 0xf28a1e, band: true, bottom: 'shorts', bottomColor: 0x2f3f56, hat: 'ears', shoes: 0x8a5a3c },
    'hoops-home': { woman: false, top: 'tank', topColor: 0x1f9fb0, trim: 0xffffff, bottom: 'shorts', bottomColor: 0x1f9fb0, shoes: 0xf6f3ea }, 'hoops-away': { woman: false, top: 'tank', topColor: 0xf4efe4, trim: 0xc23b3b, bottom: 'shorts', bottomColor: 0xc23b3b, shoes: 0xf6f3ea },
    referee: { top: 'shirt', topColor: 0xf4f1ea, trim: 0x1c1f24 }, 'boxer-red': { woman: false, top: 'bare', bottom: 'shorts', bottomColor: 0xc8302f, shoes: 0xc8302f }, 'boxer-blue': { woman: false, top: 'bare', bottom: 'shorts', bottomColor: 0x2f63c8, shoes: 0x2f63c8 },
  };
  const look = { ...worn, ...over[kind] };
  if (look.hat !== 'none' && /afro|curly|swept/.test(look.cut)) look.cut = 'crop';
  return look;
}

const geometries = new Map<string, THREE.BufferGeometry>();
const WALKS = [['Walk', 'WalkF'], ['Walk2', 'WalkF2']] as const;
/** How tall each of the 25 children stands next to a grown-up. */
export const KID_SCALES: readonly number[] = [0.54, 0.53, 0.56, 0.54, 0.55, 0.64, 0.62, 0.63, 0.66, 0.61, 0.65, 0.62, 0.66, 0.63, 0.65, 0.64, 0.67, 0.74, 0.72, 0.76, 0.73, 0.77, 0.74, 0.76, 0.75];

/** A figure ready to animate, facing -Z with feet at y = 0. */
function assemble(key: string, look: Look, n: number, shadow: boolean): Person {
  let g = geometries.get(key);
  if (!g) { g = buildFigure(look); geometries.set(key, g); }
  const scene = new THREE.Group(), bones = createBones(), mesh = new THREE.SkinnedMesh(g, surfaces.solid);
  scene.name = 'Person';
  mesh.name = 'Figure';
  mesh.castShadow = shadow; mesh.receiveShadow = true;
  scene.add(bones[0], mesh);
  scene.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(bones), new THREE.Matrix4());
  // Wide enough for any pose, so the figure is never cut away while on screen.
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 1.5);
  mesh.boundingBox = new THREE.Box3(new THREE.Vector3(-1.4, -0.6, -1.4), new THREE.Vector3(1.4, 2.4, 1.4));
  scene.rotation.y = Math.PI;
  captureAvatarRestPose(scene);
  return { scene, animations: personClips(), preferredWalkClip: WALKS[n % 2][look.woman ? 1 : 0] };
}

export const createHero = (): Person => assemble('hero', HERO, 0, true);

/** The same look, but nobody in swimwear: for places away from the beach. */
export const dressed = (n: number): number => { const i = Math.abs(Math.trunc(n)) % 48; return i % 7 === 3 ? i + 2 : i; };

/** Civilians repeat after 48 looks, staff after 6. */
export function createPerson(variant = 0, uniform?: Uniform): Person {
  const n = Math.abs(Math.trunc(variant));
  if (uniform === 'kid') {
    const i = n % KID_SCALES.length, base = civilianLook(300 + i), p = assemble(`kid-${i}`, { ...base, child: true, beard: false, shades: false, build: 0.96, top: base.top === 'bikini' || base.top === 'bare' || base.top === 'suit' ? 'tee' : base.top, bottom: base.bottom === 'swim' ? 'shorts' : base.bottom, cut: base.cut === 'bald' ? 'crop' : base.cut }, i, false);
    p.scene.scale.setScalar(KID_SCALES[i]);
    return p;
  }
  const i = uniform === 'fan' ? n % 20 : uniform ? n % 6 : n % 48, p = assemble(uniform ? `${uniform}-${i}` : `local-${i}`, uniform ? uniformLook(uniform, i) : civilianLook(i), i, false), tall = (0.95 + (((n * 37) % 13) / 12) * 0.09) * (uniform === 'hoops-home' || uniform === 'hoops-away' ? 1.12 : 1);
  p.scene.scale.setScalar(tall);
  return p;
}
