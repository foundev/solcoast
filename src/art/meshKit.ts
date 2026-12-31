import * as THREE from 'three';

export type P3 = readonly [number, number, number];
export type P2 = readonly [number, number];

/** Deterministic random numbers from a name, so a building looks the same every visit. */
export function seeded(name: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Details smaller than these sizes (metres) are skipped at middle and long range. */
const MID = 0.36, FAR = 1.05;

const tint = new THREE.Color();
const packed = new Map<number, readonly [number, number, number]>();
/** Colour as bytes holding the square root of its linear value; the materials square it again. */
function pack(hex: number): readonly [number, number, number] {
  let c = packed.get(hex);
  if (!c) {
    tint.setHex(hex);
    c = [Math.round(Math.sqrt(tint.r) * 255), Math.round(Math.sqrt(tint.g) * 255), Math.round(Math.sqrt(tint.b) * 255)];
    packed.set(hex, c);
  }
  return c;
}

/** Collects flat-coloured faces into one vertex-coloured geometry. */
export class MeshKit {
  private pos = new Float32Array(1152);
  private nor = new Int16Array(1536);
  private col = new Uint8Array(1536);
  /** Size of the feature each triangle belongs to. */
  private tri = new Float32Array(128);
  private n = 0;
  /** Set while building something that must stay visible (or may vanish) as a whole. */
  size = 0;
  /** Where the thing being drawn stands; every corner is moved and turned by it. */
  place: THREE.Matrix4 | null = null;
  /** Moves each corner up by this height, to lay flat things over hills. */
  drape: ((x: number, z: number) => number) | null = null;

  private vertex(p: P3, n: P3, hex: number, size: number): void {
    const i = this.n++;
    if (this.place) {
      const e = this.place.elements, [x, y, z] = p, [u, v, w] = n;
      const a = e[0] * u + e[4] * v + e[8] * w, b = e[1] * u + e[5] * v + e[9] * w, c = e[2] * u + e[6] * v + e[10] * w, l = Math.hypot(a, b, c) || 1;
      p = [e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]];
      n = [a / l, b / l, c / l];
    }
    if (i * 3 + 3 > this.pos.length) {
      const grow = <T extends Float32Array | Int16Array | Uint8Array>(a: T): T => {
        const b = new (a.constructor as new (length: number) => T)(a.length * 2);
        b.set(a as never);
        return b;
      };
      this.pos = grow(this.pos); this.nor = grow(this.nor); this.col = grow(this.col); this.tri = grow(this.tri);
    }
    this.pos[i * 3] = p[0]; this.pos[i * 3 + 1] = p[1] + (this.drape ? this.drape(p[0], p[2]) : 0); this.pos[i * 3 + 2] = p[2];
    this.nor[i * 4] = n[0] * 32767; this.nor[i * 4 + 1] = n[1] * 32767; this.nor[i * 4 + 2] = n[2] * 32767;
    const c = pack(hex);
    this.col[i * 4] = c[0]; this.col[i * 4 + 1] = c[1]; this.col[i * 4 + 2] = c[2]; this.col[i * 4 + 3] = 255;
    if (i % 3 === 0) this.tri[i / 3] = size;
  }

  /** Corners run counter-clockwise seen from outside. `top` colours c and d for a vertical fade. */
  quad(a: P3, b: P3, c: P3, d: P3, color: number, top = color, size = 0): void {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    let l = Math.hypot(nx, ny, nz);
    const s = this.size || size || Math.sqrt(l);
    if (l < 1e-9) {
      const wx = c[0] - a[0], wy = c[1] - a[1], wz = c[2] - a[2];
      nx = uy * wz - uz * wy; ny = uz * wx - ux * wz; nz = ux * wy - uy * wx; l = Math.hypot(nx, ny, nz) || 1;
    }
    const n: P3 = [nx / l, ny / l, nz / l];
    this.vertex(a, n, color, s); this.vertex(b, n, color, s); this.vertex(c, n, top, s);
    this.vertex(a, n, color, s); this.vertex(c, n, top, s); this.vertex(d, n, top, s);
  }

  /** Flat convex shape, corners counter-clockwise from outside. */
  poly(points: readonly P3[], color: number): void {
    for (let i = 1; i + 1 < points.length; i++) this.quad(points[0], points[i], points[i + 1], points[i + 1], color);
  }

  /** Any six-sided solid: bottom and top corners as front-left, front-right, back-right, back-left. */
  hexa(b: readonly P3[], t: readonly P3[], color: number, top = color): void {
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; this.quad(b[i], b[j], t[j], t[i], color); }
    this.quad(t[0], t[1], t[2], t[3], top);
    this.quad(b[3], b[2], b[1], b[0], color);
  }

  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: number, top = color): void {
    const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0, s = Math.sqrt(Math.max(dx * dy, dy * dz, dx * dz));
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], color, color, s);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], color, color, s);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], color, color, s);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], color, color, s);
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], top, top, s);
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], color, color, s);
  }

  /** A box with softly rounded edges of radius `r`. */
  bevel(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, r: number, color: number): void {
    const lo = [x0, y0, z0], hi = [x1, y1, z1], dx = x1 - x0, dy = y1 - y0, dz = z1 - z0, s = this.size || Math.sqrt(Math.max(dx * dy, dy * dz, dx * dz));
    // The corner of the face whose axis is `a`, at the end picked by the signs.
    const at = (a: number, g: readonly number[]): P3 => { const p = [0, 1, 2].map((i) => (g[i] < 0 ? lo[i] + (i === a ? 0 : r) : hi[i] - (i === a ? 0 : r))); return [p[0], p[1], p[2]]; };
    const out = (a: number, g: readonly number[]): P3 => [a === 0 ? g[0] : 0, a === 1 ? g[1] : 0, a === 2 ? g[2] : 0];
    const tri = (p: readonly (readonly [P3, P3])[], flip: boolean) => { for (const i of flip ? [0, 2, 1] : [0, 1, 2]) this.vertex(p[i][0], p[i][1], color, s); };
    for (let a = 0; a < 3; a++) {
      const b = (a + 1) % 3, c = (a + 2) % 3, sign = (p: number, q: number, w: number) => { const g = [0, 0, 0]; g[a] = p; g[b] = q; g[c] = w; return g; };
      for (const e of [-1, 1]) {
        const f = [sign(e, -1, -1), sign(e, 1, -1), sign(e, 1, 1), sign(e, -1, 1)].map((g) => [at(a, g), out(a, g)] as const);
        tri([f[0], f[1], f[2]], e < 0); tri([f[0], f[2], f[3]], e < 0);
        // The edge shared with the next axis, running along the third.
        for (const h of [-1, 1]) { const g0 = sign(e, h, -1), g1 = sign(e, h, 1), p = [[at(a, g0), out(a, g0)], [at(b, g0), out(b, g0)], [at(b, g1), out(b, g1)], [at(a, g1), out(a, g1)]] as const; tri([p[0], p[1], p[2]], e * h < 0); tri([p[0], p[2], p[3]], e * h < 0); }
      }
    }
    for (const u of [-1, 1]) for (const v of [-1, 1]) for (const w of [-1, 1]) { const g = [u, v, w]; tri([[at(0, g), out(0, g)], [at(1, g), out(1, g)], [at(2, g), out(2, g)]], u * v * w < 0); }
  }

  /** A box standing on y0, centred on x and z and turned by `yaw`. */
  turned(x: number, y0: number, z: number, w: number, h: number, d: number, yaw: number, color: number, top = color): void {
    const c = Math.cos(yaw), s = Math.sin(yaw), at = (u: number, y: number, v: number): P3 => [x + u * c + v * s, y, z - u * s + v * c];
    const ring = (y: number) => [at(-w / 2, y, d / 2), at(w / 2, y, d / 2), at(w / 2, y, -d / 2), at(-w / 2, y, -d / 2)];
    const keep = this.size;
    this.size ||= Math.sqrt(Math.max(w * h, d * h, w * d));
    this.hexa(ring(y0), ring(y0 + h), color, top);
    this.size = keep;
  }

  /** Vertical extrusion of an outline that runs front-left, front-right, back-right, back-left. */
  prism(outline: readonly P2[], y0: number, y1: number, color: number, cap = color): void {
    let cx = 0, cz = 0;
    for (const p of outline) { cx += p[0] / outline.length; cz += p[1] / outline.length; }
    const s = this.size || 3;
    outline.forEach((p, i) => {
      const q = outline[(i + 1) % outline.length];
      this.quad([p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]], color, color, s);
      this.vertex([cx, y1, cz], [0, 1, 0], cap, s); this.vertex([p[0], y1, p[1]], [0, 1, 0], cap, s); this.vertex([q[0], y1, q[1]], [0, 1, 0], cap, s);
      this.vertex([cx, y0, cz], [0, -1, 0], color, s); this.vertex([q[0], y0, q[1]], [0, -1, 0], color, s); this.vertex([p[0], y0, p[1]], [0, -1, 0], color, s);
    });
  }

  /** Smooth round column, cone or disc standing on y0. */
  round(x: number, y0: number, z: number, r0: number, r1: number, h: number, color: number, seg = 16): void {
    const wide = Math.max(r0, r1) * 2, s = this.size || Math.sqrt(Math.max(wide * h, wide * wide));
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2, b = ((i + 1) / seg) * Math.PI * 2;
      const na: P3 = [Math.sin(a), 0, Math.cos(a)], nb: P3 = [Math.sin(b), 0, Math.cos(b)];
      const p0: P3 = [x + na[0] * r0, y0, z + na[2] * r0], p1: P3 = [x + nb[0] * r0, y0, z + nb[2] * r0];
      const p2: P3 = [x + nb[0] * r1, y0 + h, z + nb[2] * r1], p3: P3 = [x + na[0] * r1, y0 + h, z + na[2] * r1];
      if (r0 > 0) { this.vertex(p0, na, color, s); this.vertex(p1, nb, color, s); this.vertex(p2, nb, color, s); }
      if (r1 > 0) {
        this.vertex(p0, na, color, s); this.vertex(p2, nb, color, s); this.vertex(p3, na, color, s);
        this.vertex([x, y0 + h, z], [0, 1, 0], color, s); this.vertex(p3, [0, 1, 0], color, s); this.vertex(p2, [0, 1, 0], color, s);
      }
    }
  }

  /** Straight round rod between two points. */
  rod(a: P3, b: P3, r: number, color: number, seg = 8, r1 = r): void {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), l = d.length();
    if (l < 1e-6) return;
    d.divideScalar(l);
    const u = new THREE.Vector3(Math.abs(d.y) > 0.9 ? 1 : 0, Math.abs(d.y) > 0.9 ? 0 : 1, 0).cross(d).normalize(), v = d.clone().cross(u), s = this.size || Math.sqrt(r * 2 * l) * 0.7;
    for (let i = 0; i < seg; i++) {
      const p = (i / seg) * Math.PI * 2, q = ((i + 1) / seg) * Math.PI * 2;
      const np: P3 = [u.x * Math.cos(p) + v.x * Math.sin(p), u.y * Math.cos(p) + v.y * Math.sin(p), u.z * Math.cos(p) + v.z * Math.sin(p)], nq: P3 = [u.x * Math.cos(q) + v.x * Math.sin(q), u.y * Math.cos(q) + v.y * Math.sin(q), u.z * Math.cos(q) + v.z * Math.sin(q)];
      const on = (c: P3, n: P3, w: number): P3 => [c[0] + n[0] * w, c[1] + n[1] * w, c[2] + n[2] * w], a0 = on(a, np, r), a1 = on(a, nq, r), b0 = on(b, np, r1), b1 = on(b, nq, r1), out: P3 = [d.x, d.y, d.z], back: P3 = [-d.x, -d.y, -d.z];
      this.vertex(a0, np, color, s); this.vertex(a1, nq, color, s); this.vertex(b1, nq, color, s);
      this.vertex(a0, np, color, s); this.vertex(b1, nq, color, s); this.vertex(b0, np, color, s);
      this.vertex(b, out, color, s); this.vertex(b0, out, color, s); this.vertex(b1, out, color, s);
      this.vertex(a, back, color, s); this.vertex(a1, back, color, s); this.vertex(a0, back, color, s);
    }
  }

  /** Soft pool of light on the ground, brightest in the middle. */
  halo(x: number, y: number, z: number, r: number, color: number): void {
    const n = 20, up: P3 = [0, 1, 0];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, b = ((i + 1) / n) * Math.PI * 2;
      this.vertex([x, y, z], up, color, r);
      this.vertex([x + Math.sin(a) * r, y, z + Math.cos(a) * r], up, 0, r);
      this.vertex([x + Math.sin(b) * r, y, z + Math.cos(b) * r], up, 0, r);
    }
  }

  /** Adds an existing three.js geometry in one colour. */
  add(geometry: THREE.BufferGeometry, color: number, matrix = new THREE.Matrix4()): void {
    const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    g.applyMatrix4(matrix);
    g.computeBoundingBox();
    const e = g.boundingBox!.getSize(new THREE.Vector3()), s = this.size || Math.sqrt(Math.max(e.x * e.y, e.y * e.z, e.x * e.z));
    const p = g.getAttribute('position'), n = g.getAttribute('normal');
    for (let i = 0; i < p.count; i++) this.vertex([p.getX(i), p.getY(i), p.getZ(i)], [n.getX(i), n.getY(i), n.getZ(i)], color, s);
    g.dispose();
  }

  /** Copies another kit's faces in, all in one colour if given. */
  append(from: MeshKit, color?: number): void {
    for (let i = 0; i < from.n; i++) {
      const c = from.col, o = i * 4;
      this.vertex([from.pos[i * 3], from.pos[i * 3 + 1], from.pos[i * 3 + 2]], [from.nor[o] / 32767, from.nor[o + 1] / 32767, from.nor[o + 2] / 32767], color ?? 0, from.tri[Math.floor(i / 3)]);
      if (color === undefined) this.col.set(c.subarray(o, o + 3), (this.n - 1) * 4);
    }
  }

  /** A smooth upright body through oval rings [height, half width, half depth, how far back], from the bottom up. */
  loft(rings: readonly (readonly [number, number, number, number])[], color: number, seg = 10): void {
    const n = rings.length, tall = rings[n - 1][0] - rings[0][0], s = this.size || Math.sqrt(tall * Math.max(...rings.map((r) => r[1])) * 2);
    const at = (i: number, j: number): [P3, P3] => {
      const [y, w, d, z] = rings[i], a = (j / seg) * Math.PI * 2, u = Math.sin(a), v = Math.cos(a), lo = rings[Math.max(0, i - 1)], hi = rings[Math.min(n - 1, i + 1)], slope = -((hi[1] + hi[2]) - (lo[1] + lo[2])) / 2 / Math.max(1e-4, hi[0] - lo[0]);
      const nx = u / w, nz = v / d, l = Math.hypot(nx, nz), m = Math.hypot(1, slope);
      return [[u * w, y, z + v * d], [nx / l / m, slope / m, nz / l / m]];
    };
    const put = (q: [P3, P3]) => this.vertex(q[0], q[1], color, s);
    for (let i = 0; i + 1 < n; i++) for (let j = 0; j < seg; j++) { const a = at(i, j), b = at(i, j + 1), c = at(i + 1, j + 1), d = at(i + 1, j); put(a); put(b); put(c); put(a); put(c); put(d); }
  }

  /** A smooth ball or egg. `color` may depend on the direction from its middle. */
  ball(x: number, y: number, z: number, rx: number, ry: number, rz: number, color: number | ((x: number, y: number, z: number) => number), seg = 10): void {
    const paint = (a: P3, b: P3, c: P3): number => (typeof color === 'number' ? color : color((a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3));
    const rows = Math.max(3, Math.round(seg * 0.6)), s = this.size || Math.sqrt(Math.max(rx * ry, ry * rz, rx * rz)) * 2;
    const at = (i: number, j: number): P3 => { const t = (i / rows) * Math.PI, a = (j / seg) * Math.PI * 2; return [Math.sin(t) * Math.sin(a), Math.cos(t), Math.sin(t) * Math.cos(a)]; };
    const put = (q: P3, tone: number) => { const l = Math.hypot(q[0] / rx, q[1] / ry, q[2] / rz) || 1; this.vertex([x + q[0] * rx, y + q[1] * ry, z + q[2] * rz], [q[0] / rx / l, q[1] / ry / l, q[2] / rz / l], tone, s); };
    for (let i = 0; i < rows; i++) for (let j = 0; j < seg; j++) {
      const a = at(i + 1, j), b = at(i + 1, j + 1), c = at(i, j + 1), d = at(i, j);
      if (i < rows - 1) { const t = paint(a, b, c); put(a, t); put(b, t); put(c, t); }
      if (i > 0) { const t = paint(a, c, d); put(a, t); put(c, t); put(d, t); }
    }
  }

  /**
   * Smooth curved panel through a grid of points. Going down the list of rows and then along a row
   * turns counter-clockwise seen from outside; `flip` swaps that.
   */
  sheet(grid: readonly (readonly P3[])[], color: number, flip = false): void {
    const rows = grid.length, cols = grid[0].length, sum = new Float64Array(rows * cols * 3), sign = flip ? -1 : 1;
    let area = 0;
    for (let i = 0; i + 1 < rows; i++) for (let j = 0; j + 1 < cols; j++) {
      const a = grid[i][j], b = grid[i + 1][j], c = grid[i + 1][j + 1], d = grid[i][j + 1];
      const ux = c[0] - a[0], uy = c[1] - a[1], uz = c[2] - a[2], vx = d[0] - b[0], vy = d[1] - b[1], vz = d[2] - b[2];
      const n = [(uy * vz - uz * vy) * sign, (uz * vx - ux * vz) * sign, (ux * vy - uy * vx) * sign];
      area += Math.hypot(n[0], n[1], n[2]) / 2;
      for (const at of [i * cols + j, (i + 1) * cols + j, (i + 1) * cols + j + 1, i * cols + j + 1]) for (let k = 0; k < 3; k++) sum[at * 3 + k] += n[k];
    }
    const s = this.size || Math.sqrt(area), normal = (i: number, j: number): P3 => { const o = (i * cols + j) * 3, l = Math.hypot(sum[o], sum[o + 1], sum[o + 2]) || 1; return [sum[o] / l, sum[o + 1] / l, sum[o + 2] / l]; };
    const put = (i: number, j: number) => this.vertex(grid[i][j], normal(i, j), color, s);
    for (let i = 0; i + 1 < rows; i++) for (let j = 0; j + 1 < cols; j++) {
      if (flip) { put(i, j); put(i, j + 1); put(i + 1, j + 1); put(i, j); put(i + 1, j + 1); put(i + 1, j); }
      else { put(i, j); put(i + 1, j); put(i + 1, j + 1); put(i, j); put(i + 1, j + 1); put(i, j + 1); }
    }
  }

  get empty(): boolean {
    return this.n === 0;
  }

  get triangles(): number {
    return this.n / 3;
  }

  /** Drops triangles without any area and gives every corner a real direction: one that has none turns pixels black. */
  private tidy(): void {
    const { pos, nor, col, tri } = this, count = this.n / 3;
    let to = 0;
    for (let i = 0; i < count; i++) {
      const o = i * 9, ux = pos[o + 3] - pos[o], uy = pos[o + 4] - pos[o + 1], uz = pos[o + 5] - pos[o + 2], vx = pos[o + 6] - pos[o], vy = pos[o + 7] - pos[o + 1], vz = pos[o + 8] - pos[o + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz);
      if (!(l > 1e-8)) continue;
      for (let v = i * 12; v < i * 12 + 12; v += 4) {
        if (Math.hypot(nor[v], nor[v + 1], nor[v + 2]) > 8000) continue;
        nor[v] = (nx / l) * 32767; nor[v + 1] = (ny / l) * 32767; nor[v + 2] = (nz / l) * 32767;
      }
      if (to !== i) {
        pos.copyWithin(to * 9, o, o + 9); nor.copyWithin(to * 12, i * 12, i * 12 + 12); col.copyWithin(to * 12, i * 12, i * 12 + 12);
        tri[to] = tri[i];
      }
      to++;
    }
    this.n = to * 3;
  }

  /**
   * Large features come first; `userData.tiers` holds how many corners to draw far off, at middle range
   * and close up. With `around` the corners are stored as short numbers measured from that point, in
   * the units of `userData.unit`, which takes a third less memory. `fine` keeps precise normals for glossy
   * curved things.
   */
  build(around?: P2, fine = false): THREE.BufferGeometry {
    this.tidy();
    const count = this.n / 3, tier = new Uint8Array(count), start = [0, 0, 0];
    for (let i = 0; i < count; i++) { tier[i] = this.tri[i] >= FAR ? 0 : this.tri[i] >= MID ? 1 : 2; start[tier[i]]++; }
    const tiers = [start[0] * 3, (start[0] + start[1]) * 3, this.n];
    const next = [0, start[0], start[0] + start[1]], pos = new Float32Array(this.n * 3), nor = fine ? new Int16Array(this.n * 4) : new Int8Array(this.n * 4), col = new Uint8Array(this.n * 4);
    for (let i = 0; i < count; i++) {
      const o = next[tier[i]]++ * 3;
      pos.set(this.pos.subarray(i * 9, i * 9 + 9), o * 3);
      if (fine) nor.set(this.nor.subarray(i * 12, i * 12 + 12), o * 4);
      else for (let v = 0; v < 12; v++) nor[o * 4 + v] = Math.round(this.nor[i * 12 + v] / 258);
      col.set(this.col.subarray(i * 12, i * 12 + 12), o * 4);
    }
    const g = new THREE.BufferGeometry();
    if (around) {
      let high = 1;
      for (let i = 1; i < pos.length; i += 3) high = Math.max(high, Math.abs(pos[i]));
      const flat = 1 / 256, up = [1 / 1024, 1 / 512, 1 / 256, 1 / 96].find((u) => high < u * 32000) ?? 1 / 96, short = new Int16Array(this.n * 4);
      for (let i = 0; i < this.n; i++) { short[i * 4] = Math.round((pos[i * 3] - around[0]) / flat); short[i * 4 + 1] = Math.round(pos[i * 3 + 1] / up); short[i * 4 + 2] = Math.round((pos[i * 3 + 2] - around[1]) / flat); }
      g.setAttribute('position', new THREE.BufferAttribute(short, 4));
      g.userData.unit = [flat, up, flat];
    } else g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true));
    g.setAttribute('color', new THREE.BufferAttribute(col, 4, true));
    g.userData.tiers = tiers;
    return g;
  }
}

/** The surfaces everything in the city is made of. */
export interface Kits {
  solid: MeshKit;
  glass: MeshKit;
  /** Neon, lamps and signs. */
  glow: MeshKit;
  /** Window panes that light up after dark. */
  room: MeshKit;
  /** Thin leaves, drawn from both sides. */
  leaf: MeshKit;
  /** Light falling on the ground at night. */
  pool: MeshKit;
  /** See-through glass. */
  clear: MeshKit;
}

export const newKits = (): Kits => ({ solid: new MeshKit(), glass: new MeshKit(), glow: new MeshKit(), room: new MeshKit(), leaf: new MeshKit(), pool: new MeshKit(), clear: new MeshKit() });
