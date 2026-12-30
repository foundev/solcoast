import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ShrubSpecies, TreeSpecies } from './landscaping';

export interface FoliageTextures {
  /** 2×2 sheet of leafy sprigs: oak, poinciana / hibiscus, hedge. */
  atlas?: THREE.Texture;
  /** A single palm frond, stem at the bottom. */
  frond?: THREE.Texture;
}

type LeafKind = TreeSpecies | ShrubSpecies;

const ATLAS_CELL: Record<LeafKind, readonly [number, number]> = {
  oak: [0, 0.5],
  poinciana: [0.5, 0.5],
  hibiscus: [0, 0],
  hedge: [0.5, 0],
};

const CELL_METRES = 180;
const TREE_VIEW_DISTANCE = 900;
const SHRUB_VIEW_DISTANCE = 230;

function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Collects leafy cards whose shading follows the shape of the whole crown, not each flat card. */
class LeafCards {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly uv: number[] = [];
  private readonly col: number[] = [];
  private readonly idx: number[] = [];

  public constructor(
    private readonly kind: LeafKind,
    private readonly crown: THREE.Vector3,
    private readonly lowest: number,
    private readonly highest: number,
  ) {}

  public card(at: THREE.Vector3, facing: THREE.Vector3, size: number, roll: number): void {
    const n = facing.clone().normalize();
    const ref = Math.abs(n.y) > 0.92 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const right = ref.cross(n).normalize();
    const up = n.clone().cross(right);
    const c = Math.cos(roll);
    const s = Math.sin(roll);
    const ax = right.clone().multiplyScalar(c).addScaledVector(up, s);
    const ay = up.clone().multiplyScalar(c).addScaledVector(right, -s);
    const [u0, v0] = ATLAS_CELL[this.kind];
    const base = this.pos.length / 3;
    const inset = 0.006;
    // Four corners pulled back from a raised centre, so a card is never seen as a flat sheet.
    for (const [cx, cy] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]] as const) {
      const p = at
        .clone()
        .addScaledVector(ax, cx * size * 0.5)
        .addScaledVector(ay, cy * size * 0.5)
        .addScaledVector(n, cx === 0 ? size * 0.16 : -size * 0.06);
      const out = p.clone().sub(this.crown).normalize();
      out.y += 0.35;
      out.normalize();
      const depth = THREE.MathUtils.clamp((p.y - this.lowest) / (this.highest - this.lowest), 0, 1);
      const shade = 0.5 + 0.55 * depth;
      this.pos.push(p.x, p.y, p.z);
      this.nor.push(out.x, out.y, out.z);
      this.uv.push(u0 + 0.25 + cx * (0.25 - inset), v0 + 0.25 + cy * (0.25 - inset));
      this.col.push(shade, shade, shade * 0.97);
    }
    for (let k = 0; k < 4; k++) this.idx.push(base + k, base + ((k + 1) % 4), base + 4);
  }

  public build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    return g;
  }
}

function limb(points: THREE.Vector3[], r0: number, r1: number, sides: number): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points);
  const rings = points.length * 2;
  const g = new THREE.TubeGeometry(curve, rings, 1, sides, false);
  const pos = g.attributes.position;
  const uv = g.attributes.uv;
  const p = new THREE.Vector3();
  const len = curve.getLength();
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const c = curve.getPointAt(t);
    const r = r0 + (r1 - r0) * Math.pow(t, 0.8);
    for (let j = 0; j <= sides; j++) {
      const k = i * (sides + 1) + j;
      p.fromBufferAttribute(pos, k).sub(c).multiplyScalar(r).add(c);
      pos.setXYZ(k, p.x, p.y, p.z);
      uv.setXY(k, (j / sides) * 2, (t * len) / 1.6);
    }
  }
  return g;
}

interface TreeModel {
  wood: THREE.BufferGeometry;
  leaves: THREE.BufferGeometry;
}

/** Oaks are tall and rounded; poincianas are low, flat and wide like a parasol. */
function growTree(species: TreeSpecies, seed: number): TreeModel {
  const rnd = seededRandom(seed);
  const flat = species === 'poinciana';
  const fork = flat ? 2.1 : 2.4;
  const spread = flat ? 3.5 : 2.7;
  const crown = new THREE.Vector3(0, flat ? 3.6 : 4.1, 0);
  const cards = new LeafCards(species, crown, flat ? 3.2 : 2.6, flat ? 5.9 : 7.2);
  const wood: THREE.BufferGeometry[] = [];

  const lean = new THREE.Vector3((rnd() - 0.5) * 0.5, fork, (rnd() - 0.5) * 0.5);
  wood.push(
    limb(
      [
        new THREE.Vector3(0, -0.5, 0),
        new THREE.Vector3(0, 0.1, 0),
        new THREE.Vector3(lean.x * 0.3, fork * 0.55, lean.z * 0.6),
        lean,
      ],
      0.36,
      0.21,
      8,
    ),
  );

  const lobes: { c: THREE.Vector3; r: number }[] = [];
  const arms = flat ? 7 : 6;
  for (let i = 0; i < arms; i++) {
    const a = ((i + rnd() * 0.5) / arms) * Math.PI * 2;
    const reach = spread * (0.75 + rnd() * 0.3);
    const tipY = flat ? 4.1 + rnd() * 0.5 : 3.9 + rnd() * 1.1;
    const tip = new THREE.Vector3(Math.cos(a) * reach, tipY, Math.sin(a) * reach);
    const elbow = lean.clone().lerp(tip, 0.45);
    elbow.y += flat ? 0.55 : 0.25;
    wood.push(limb([lean.clone(), elbow, tip], 0.15, 0.045, 5));
    lobes.push({ c: tip, r: flat ? 1.35 : 1.45 });
  }
  if (flat) {
    lobes.push({ c: new THREE.Vector3(0, 4.9, 0), r: 1.6 });
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      lobes.push({ c: new THREE.Vector3(Math.cos(a) * 1.7, 4.8, Math.sin(a) * 1.7), r: 1.25 });
    }
  } else {
    lobes.push({ c: new THREE.Vector3(0.2, 6.0, -0.1), r: 1.5 });
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.9;
      lobes.push({ c: new THREE.Vector3(Math.cos(a) * 1.5, 5.3 + rnd() * 0.3, Math.sin(a) * 1.5), r: 1.4 });
    }
  }

  const dir = new THREE.Vector3();
  for (const lobe of lobes) {
    const count = 9;
    for (let i = 0; i < count; i++) {
      const y = 1 - ((i + 0.5) / count) * 1.45;
      const ring = Math.sqrt(Math.max(0, 1 - y * y));
      const a = i * 2.39996 + rnd() * 0.6;
      dir.set(Math.cos(a) * ring, y * (flat ? 0.55 : 0.85), Math.sin(a) * ring);
      const at = lobe.c.clone().addScaledVector(dir, lobe.r * 0.62);
      dir.x += (rnd() - 0.5) * 0.5;
      dir.z += (rnd() - 0.5) * 0.5;
      cards.card(at, dir, lobe.r * (1.35 + rnd() * 0.35), rnd() * Math.PI * 2);
    }
  }
  const merged = mergeGeometries(wood, false);
  for (const g of wood) g.dispose();
  return { wood: merged, leaves: cards.build() };
}

function growShrub(species: ShrubSpecies, seed: number): THREE.BufferGeometry {
  const rnd = seededRandom(seed);
  const cards = new LeafCards(species, new THREE.Vector3(0, 0.1, 0), -0.1, 1.15);
  const dir = new THREE.Vector3();
  for (let i = 0; i < 9; i++) {
    const y = 1 - ((i + 0.5) / 9) * 0.95;
    const ring = Math.sqrt(1 - y * y);
    const a = i * 2.39996 + rnd() * 0.5;
    dir.set(Math.cos(a) * ring, y, Math.sin(a) * ring);
    const at = new THREE.Vector3(dir.x * 0.42, 0.34 + dir.y * 0.36, dir.z * 0.42);
    cards.card(at, dir, 0.98 + rnd() * 0.22, rnd() * Math.PI * 2);
  }
  return cards.build();
}

/** Crown of about twenty arching fronds: upright new growth in the middle, old ones hanging low. */
export function createPalmCrownGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const rnd = seededRandom(91);
  const steps = 7;
  const tiers = [
    { n: 5, pitch: 1.2, len: 3.0, droop: 1.1 },
    { n: 8, pitch: 0.78, len: 4.0, droop: 1.8 },
    { n: 10, pitch: 0.28, len: 4.4, droop: 1.75 },
    { n: 8, pitch: -0.3, len: 3.9, droop: 1.15 },
  ];
  tiers.forEach((tier, ti) => {
    for (let f = 0; f < tier.n; f++) {
      const yaw = ((f + ti * 0.37) / tier.n) * Math.PI * 2 + (rnd() - 0.5) * 0.35;
      const len = tier.len * (0.9 + rnd() * 0.2);
      const width = 1.25;
      const pitch0 = tier.pitch + (rnd() - 0.5) * 0.22;
      const twist = (rnd() - 0.5) * 0.7;
      const out = new THREE.Vector3(Math.cos(yaw), 0, Math.sin(yaw));
      const side = new THREE.Vector3(-out.z, 0, out.x);
      const p = new THREE.Vector3(0, 0.05, 0);
      const base = pos.length / 3;
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const pitch = pitch0 - tier.droop * t * t - 0.15 * t;
        const along = out.clone().multiplyScalar(Math.cos(pitch));
        along.y = Math.sin(pitch);
        if (s > 0) p.addScaledVector(along, len / steps);
        const face = out.clone().multiplyScalar(-Math.sin(pitch));
        face.y = Math.cos(pitch);
        const across = side.clone().applyAxisAngle(along, twist * t);
        const light = ti === 3 ? 0.62 : 0.72 + 0.12 * (2 - ti);
        const shade = light * (0.62 + 0.42 * Math.min(1, t * 1.6));
        const old = ti === 3 ? 1.16 : 1;
        for (const h of [-1, 0, 1]) {
          const q = p.clone().addScaledVector(across, h * width * 0.5);
          // Leaflets hang from the rib in a shallow upside-down V.
          if (h !== 0) q.addScaledVector(face, -width * 0.26);
          const n = face.clone().addScaledVector(across, h * 0.45).normalize();
          n.y = Math.abs(n.y) * 0.8 + 0.25;
          n.normalize();
          pos.push(q.x, q.y, q.z);
          nor.push(n.x, n.y, n.z);
          uv.push(0.5 + h * 0.5, t);
          col.push(shade * old, shade, shade * 0.9);
        }
        if (s < steps) {
          const a = base + s * 3;
          idx.push(a, a + 3, a + 1, a + 1, a + 3, a + 4, a + 1, a + 4, a + 2, a + 2, a + 4, a + 5);
        }
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

/**
 * Leaf shading shared by every plant: both sides of a leaf are lit from the crown's shape, light
 * glows through from behind, cut-out edges stay full in the distance, and crowns stir in the wind.
 */
function createLeafMaterial(time: { value: number }, sway: number, color: number, fill: number): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.86,
    metalness: 0,
    side: THREE.DoubleSide,
    vertexColors: true,
    alphaTest: 0.42,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWindTime;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          vec3 root = vec3(0.0);
          #ifdef USE_INSTANCING
            root = instanceMatrix[3].xyz;
          #endif
          float phase = root.x * 0.13 + root.z * 0.17;
          float bend = ${sway.toFixed(3)} * length(transformed.xz) + ${(sway * 0.35).toFixed(3)} * max(transformed.y, 0.0);
          transformed.x += sin(uWindTime * 1.1 + phase + transformed.y * 0.6) * bend;
          transformed.z += cos(uWindTime * 0.9 + phase * 1.3 + transformed.x * 0.5) * bend * 0.7;
          transformed.y += sin(uWindTime * 1.7 + phase + transformed.x * 1.4 + transformed.z) * bend * 0.35;
        }`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        #ifdef USE_MAP
        {
          vec2 texel = vMapUv * vec2(textureSize(map, 0));
          vec2 dx = dFdx(texel);
          vec2 dy = dFdy(texel);
          float mip = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
          diffuseColor.a *= 1.0 + mip * ${fill.toFixed(2)};
        }
        #endif`,
      )
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);')
      .replace(
        '#include <lights_physical_fragment>',
        '#include <lights_physical_fragment>\nmaterial.specularF90 = 0.15;',
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        #if NUM_DIR_LIGHTS > 0
        {
          float through = saturate(dot(-normal, directionalLights[0].direction)) * 0.35
            + pow(saturate(dot(-geometryViewDir, directionalLights[0].direction)), 3.0) * 0.4;
          reflectedLight.directDiffuse += directionalLights[0].color * diffuseColor.rgb
            * vec3(0.95, 1.1, 0.45) * through * 0.32;
        }
        #endif`,
      );
  };
  mat.customProgramCacheKey = () => `leaf-${sway}`;
  // Hidden until the leaf picture arrives; without it the cards would show as solid squares.
  mat.visible = false;
  return mat;
}

interface Placed {
  matrix: THREE.Matrix4;
  tint: THREE.Color;
}

interface CulledCell {
  mesh: THREE.InstancedMesh;
  x: number;
  z: number;
  reach: number;
}

/** Collects every planted tree and shrub, then draws them in instanced, distance-culled cells. */
export class FoliagePlanter {
  public readonly group = new THREE.Group();
  public readonly palmFrondMaterial: THREE.MeshStandardMaterial;
  private readonly time = { value: 0 };
  private readonly leafMat: THREE.MeshStandardMaterial;
  private readonly woodMat = new THREE.MeshStandardMaterial({ color: 0x7d7062, roughness: 0.95 });
  private readonly placed = new Map<string, Placed[]>();
  private readonly cells: CulledCell[] = [];
  private seed = 1;

  public constructor() {
    this.leafMat = createLeafMaterial(this.time, 0.014, 0xeef0dc, 0.2);
    this.palmFrondMaterial = createLeafMaterial(this.time, 0.022, 0xa9b38c, 0.1);
  }

  public tree(species: TreeSpecies, x: number, y: number, z: number, scale: number, yaw: number): void {
    const form = this.seed % 3;
    this.place(`${species}:${form}`, x, y, z, scale, yaw, 0.12);
  }

  /** `width` is roughly the shrub's spread in metres. */
  public shrub(species: ShrubSpecies, x: number, y: number, z: number, width: number, yaw: number): void {
    this.place(`${species}:0`, x, y, z, width / 1.5, yaw, 0.1);
  }

  private place(kind: string, x: number, y: number, z: number, scale: number, yaw: number, vary: number): void {
    const rnd = seededRandom((this.seed++ * 7919) ^ Math.round(x * 31 + z * 57));
    rnd();
    const matrix = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw),
      new THREE.Vector3(scale, scale * (0.93 + rnd() * 0.16), scale),
    );
    const v = 1 - vary + rnd() * vary * 2;
    const tint = new THREE.Color(v * (0.97 + rnd() * 0.1), v, v * (0.9 + rnd() * 0.1));
    const key = `${kind}|${Math.floor(x / CELL_METRES)}|${Math.floor(z / CELL_METRES)}`;
    const list = this.placed.get(key);
    if (list) list.push({ matrix, tint });
    else this.placed.set(key, [{ matrix, tint }]);
  }

  /** Turns everything planted so far into meshes. Call once, after all planting is done. */
  public build(): void {
    const trees = new Map<string, TreeModel>();
    const shrubs = new Map<string, THREE.BufferGeometry>();
    for (const [key, list] of this.placed) {
      const kind = key.slice(0, key.indexOf('|'));
      const [species, form] = kind.split(':');
      if (species === 'oak' || species === 'poinciana') {
        let model = trees.get(kind);
        if (!model) {
          model = growTree(species, 1000 + Number(form) * 77 + (species === 'oak' ? 0 : 5000));
          trees.set(kind, model);
        }
        this.addCell(model.wood, this.woodMat, list, TREE_VIEW_DISTANCE, true, false);
        this.addCell(model.leaves, this.leafMat, list, TREE_VIEW_DISTANCE, true, true);
      } else {
        let geo = shrubs.get(kind);
        if (!geo) {
          geo = growShrub(species as ShrubSpecies, species === 'hedge' ? 11 : 23);
          shrubs.set(kind, geo);
        }
        this.addCell(geo, this.leafMat, list, SHRUB_VIEW_DISTANCE, false, true);
      }
    }
    this.placed.clear();
  }

  private addCell(
    geo: THREE.BufferGeometry,
    mat: THREE.MeshStandardMaterial,
    list: readonly Placed[],
    reach: number,
    castShadow: boolean,
    tinted: boolean,
  ): void {
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    let x = 0;
    let z = 0;
    list.forEach((p, i) => {
      mesh.setMatrixAt(i, p.matrix);
      if (tinted) mesh.setColorAt(i, p.tint);
      x += p.matrix.elements[12] / list.length;
      z += p.matrix.elements[14] / list.length;
    });
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    this.group.add(mesh);
    this.cells.push({ mesh, x, z, reach: reach + (mesh.boundingSphere?.radius ?? 0) });
  }

  public setTextures(tex: FoliageTextures, bark?: { map: THREE.Texture; normalMap: THREE.Texture }): void {
    const bind = (mat: THREE.MeshStandardMaterial, map: THREE.Texture | undefined): void => {
      if (!map) return;
      map.wrapS = THREE.ClampToEdgeWrapping;
      map.wrapT = THREE.ClampToEdgeWrapping;
      mat.map = map;
      mat.visible = true;
      mat.needsUpdate = true;
    };
    bind(this.leafMat, tex.atlas);
    bind(this.palmFrondMaterial, tex.frond);
    if (bark) {
      this.woodMat.map = bark.map;
      this.woodMat.normalMap = bark.normalMap;
      this.woodMat.color.setHex(0xe6dccd);
      this.woodMat.needsUpdate = true;
    }
  }

  public setShadows(on: boolean): void {
    for (const c of this.cells) if (c.reach > TREE_VIEW_DISTANCE) c.mesh.castShadow = on;
  }

  public update(elapsed: number, focusX: number, focusZ: number): void {
    this.time.value = elapsed;
    for (const c of this.cells) c.mesh.visible = Math.hypot(c.x - focusX, c.z - focusZ) < c.reach;
  }
}
