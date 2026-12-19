import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Draw-call reduction helpers for static GLB content.
 *
 * Blender exports every object as its own mesh, so a bench made of 8 parts that all use "Iron" costs
 * 8 draws per placement (or 8 InstancedMeshes when instanced). Merging siblings that share a material
 * keeps the material objects (and their names, which the game uses for tinting/glow lookups) intact.
 */

function attributeSignature(geo: THREE.BufferGeometry): string {
  const parts: string[] = [];
  for (const name of Object.keys(geo.attributes).sort()) {
    const a = geo.getAttribute(name);
    parts.push(`${name}:${a.itemSize}`);
  }
  return parts.join(',');
}

/** Copy of a geometry with every attribute expanded to plain float32 (quantized meshopt data can't be
 * transformed in place) and no interleaving, so it can be baked and merged. */
export function toFloatGeometry(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  for (const name of Object.keys(src.attributes)) {
    const a = src.getAttribute(name) as THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
    const out = new Float32Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i++) {
      for (let c = 0; c < a.itemSize; c++) out[i * a.itemSize + c] = a.getComponent(i, c);
    }
    geo.setAttribute(name, new THREE.BufferAttribute(out, a.itemSize));
  }
  if (src.index) geo.setIndex(new THREE.BufferAttribute(Uint32Array.from(src.index.array as ArrayLike<number>), 1));
  return geo;
}

/** Merges baked geometries into one, converting to non-indexed when indexed and non-indexed are mixed. */
export function mergeBakedGeometries(geos: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  const hasIndexed = geos.some((g) => g.index);
  const hasNonIndexed = geos.some((g) => !g.index);
  const prepared = hasIndexed && hasNonIndexed ? geos.map((g) => (g.index ? g.toNonIndexed() : g)) : geos;
  return mergeGeometries(prepared, false);
}

function isMergeCandidate(obj: THREE.Object3D): obj is THREE.Mesh {
  if (!(obj instanceof THREE.Mesh)) return false;
  if ((obj as THREE.SkinnedMesh).isSkinnedMesh) return false;
  if ((obj as THREE.InstancedMesh).isInstancedMesh) return false;
  if ((obj as unknown as { isBatchedMesh?: boolean }).isBatchedMesh) return false;
  if (obj.children.length > 0) return false;
  if (Array.isArray(obj.material)) return false;
  if (!obj.geometry.getAttribute('position')) return false;
  if (Object.keys(obj.geometry.morphAttributes).length > 0) return false;
  obj.updateMatrix();
  // Mirrored transforms flip winding once baked; leave those meshes alone.
  return obj.matrix.determinant() > 0;
}

/**
 * In-place: under every node of `root`, merges direct child meshes that share the same material and
 * render flags into a single mesh (baked into the parent's space). Returns the number of meshes removed.
 * Only use on content no code holds mesh references into yet (e.g. a GLB template before cloning).
 */
export function mergeSiblingMeshesByMaterial(root: THREE.Object3D): number {
  const parents: THREE.Object3D[] = [];
  root.traverse((o) => {
    if (o.children.length > 1) parents.push(o);
  });
  let removed = 0;
  for (const parent of parents) {
    const groups = new Map<string, THREE.Mesh[]>();
    for (const child of parent.children) {
      if (!isMergeCandidate(child)) continue;
      const mat = child.material as THREE.Material;
      const key = [
        mat.uuid,
        child.castShadow ? 1 : 0,
        child.receiveShadow ? 1 : 0,
        child.renderOrder,
        child.visible ? 1 : 0,
        child.frustumCulled ? 1 : 0,
        child.layers.mask,
        attributeSignature(child.geometry),
      ].join('|');
      let list = groups.get(key);
      if (!list) {
        list = [];
        groups.set(key, list);
      }
      list.push(child);
    }
    for (const list of groups.values()) {
      if (list.length < 2) continue;
      const baked = list.map((m) => toFloatGeometry(m.geometry).applyMatrix4(m.matrix));
      const merged = mergeBakedGeometries(baked);
      for (const g of baked) g.dispose();
      if (!merged) continue;
      merged.computeBoundingSphere();
      merged.computeBoundingBox();
      const first = list[0];
      const mesh = new THREE.Mesh(merged, first.material);
      mesh.name = first.name;
      mesh.castShadow = first.castShadow;
      mesh.receiveShadow = first.receiveShadow;
      mesh.renderOrder = first.renderOrder;
      mesh.frustumCulled = first.frustumCulled;
      mesh.visible = first.visible;
      mesh.layers.mask = first.layers.mask;
      parent.add(mesh);
      for (const m of list) parent.remove(m);
      removed += list.length - 1;
    }
  }
  return removed;
}

const BASE_ON_BEFORE_COMPILE = THREE.Material.prototype.onBeforeCompile;

function texId(t: THREE.Texture | null | undefined): string {
  return t ? t.uuid : '';
}

/**
 * Key for materials that render identically apart from their base colour, or null when the material
 * must keep its own identity (custom shaders, emissive/animated surfaces, non-PBR types).
 */
export function colorFoldSignature(mat: THREE.Material): string | null {
  if (!(mat instanceof THREE.MeshStandardMaterial)) return null;
  if (mat.onBeforeCompile !== BASE_ON_BEFORE_COMPILE) return null;
  if (mat.emissive.getHex() !== 0 || mat.emissiveMap) return null;
  const parts: (string | number | boolean)[] = [
    mat.type,
    mat.transparent,
    mat.opacity,
    mat.alphaTest,
    mat.side,
    mat.depthWrite,
    mat.depthTest,
    mat.blending,
    mat.roughness,
    mat.metalness,
    mat.envMapIntensity,
    mat.flatShading,
    mat.fog,
    mat.toneMapped,
    mat.vertexColors,
    mat.polygonOffset,
    mat.polygonOffsetFactor,
    mat.polygonOffsetUnits,
    mat.normalScale.x,
    mat.normalScale.y,
    mat.aoMapIntensity,
    texId(mat.map),
    texId(mat.normalMap),
    texId(mat.roughnessMap),
    texId(mat.metalnessMap),
    texId(mat.aoMap),
    texId(mat.alphaMap),
    texId(mat.bumpMap),
    texId(mat.envMap),
    texId(mat.lightMap),
  ];
  if (mat instanceof THREE.MeshPhysicalMaterial) {
    parts.push(
      mat.transmission,
      mat.ior,
      mat.thickness,
      mat.clearcoat,
      mat.clearcoatRoughness,
      mat.sheen,
      mat.iridescence,
      mat.specularIntensity,
      mat.specularColor.getHex(),
      mat.attenuationColor.getHex(),
      mat.attenuationDistance,
      mat.dispersion,
      mat.anisotropy,
    );
  }
  return parts.join('|');
}

/** Writes `color` into a per-vertex colour attribute (multiplying any existing vertex colours). */
export function bakeColorIntoVertices(geo: THREE.BufferGeometry, color: THREE.Color, multiplyExisting: boolean): void {
  const count = geo.getAttribute('position').count;
  const existing = multiplyExisting ? geo.getAttribute('color') : undefined;
  const out = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const er = existing ? existing.getX(i) : 1;
    const eg = existing ? existing.getY(i) : 1;
    const eb = existing ? existing.getZ(i) : 1;
    out[i * 3] = color.r * er;
    out[i * 3 + 1] = color.g * eg;
    out[i * 3 + 2] = color.b * eb;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(out, 3));
}

let multiDrawSupported: boolean | null = null;
/** WEBGL_multi_draw lets a BatchedMesh submit all its instances in one call; without it three.js
 * loops one draw per instance, so building kits fall back to InstancedMesh batches. */
export function supportsMultiDraw(): boolean {
  if (multiDrawSupported !== null) return multiDrawSupported;
  multiDrawSupported = false;
  try {
    const gl = typeof document !== 'undefined' ? document.createElement('canvas').getContext('webgl2') : null;
    if (gl) {
      multiDrawSupported = gl.getExtension('WEBGL_multi_draw') !== null;
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch {
    multiDrawSupported = false;
  }
  return multiDrawSupported;
}

