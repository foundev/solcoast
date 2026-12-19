import * as THREE from 'three';
import { colorFoldSignature, toFloatGeometry } from './meshMerge';

interface PropBatchEntry {
  mesh: THREE.BatchedMesh;
  geoIds: Map<THREE.BufferGeometry, number>;
  folded: boolean;
}

/** One prop part registered in a {@link SharedPropBatch}. */
export interface PropBatchPart {
  mesh: THREE.BatchedMesh;
  geoId: number;
  /** Folded batches use a white material, so each instance carries the part's own base colour. */
  baseColor: THREE.Color | null;
}

/**
 * Multi-draw batches shared by every range-culled prop: all bench, hydrant, planter, bollard, lamp
 * etc. parts that use the same kind of material become one BatchedMesh (one draw call). Plain PBR
 * materials that differ only by colour share a batch with the colour moved into the per-instance
 * colour; emissive/custom-shader materials keep their identity so runtime changes (night glow) apply.
 */
export class SharedPropBatch {
  private readonly batches = new Map<string, PropBatchEntry>();
  private readonly geoCache = new Map<THREE.BufferGeometry, THREE.BufferGeometry>();

  constructor(private readonly parent: THREE.Object3D) {}

  addPart(geometry: THREE.BufferGeometry, material: THREE.Material): PropBatchPart {
    let geo = this.geoCache.get(geometry);
    if (!geo) {
      geo = toFloatGeometry(geometry);
      geo.deleteAttribute('color'); // vertex colours are only kept when the material uses them
      if ((material as THREE.MeshStandardMaterial).vertexColors && geometry.getAttribute('color')) {
        geo.setAttribute('color', toFloatGeometry(geometry).getAttribute('color'));
      }
      geo.computeBoundingSphere();
      geo.computeBoundingBox();
      this.geoCache.set(geometry, geo);
    }
    const foldSig = colorFoldSignature(material);
    const attrs = Object.keys(geo.attributes).sort().join(',') + (geo.index ? '|i' : '|n');
    const key = foldSig ? `fold|${foldSig}|${attrs}` : `id|${material.uuid}|${attrs}`;
    let entry = this.batches.get(key);
    if (!entry) {
      let mat = material;
      if (foldSig) {
        const m = (material as THREE.MeshStandardMaterial).clone();
        m.color.setRGB(1, 1, 1);
        m.name = `${material.name || 'prop'}-batched`;
        mat = m;
      }
      // Start above 65535 vertices so the index buffer is 32-bit and growth never overflows it.
      const mesh = new THREE.BatchedMesh(64, 70000, 140000, mat);
      mesh.perObjectFrustumCulled = true;
      mesh.sortObjects = mat.transparent;
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      this.parent.add(mesh);
      entry = { mesh, geoIds: new Map(), folded: Boolean(foldSig) };
      this.batches.set(key, entry);
    }
    let geoId = entry.geoIds.get(geo);
    if (geoId === undefined) {
      const mesh = entry.mesh;
      const needV = geo.getAttribute('position').count;
      const needI = geo.index ? geo.index.count : 0;
      if (mesh.unusedVertexCount < needV || mesh.unusedIndexCount < needI) {
        const cur = mesh.geometry;
        const usedV = cur.getAttribute('position').count - mesh.unusedVertexCount;
        const usedI = (cur.index ? cur.index.count : 0) - mesh.unusedIndexCount;
        mesh.setGeometrySize(Math.ceil((usedV + needV) * 1.5), Math.ceil((usedI + needI) * 1.5));
      }
      geoId = mesh.addGeometry(geo);
      entry.geoIds.set(geo, geoId);
    }
    const baseColor = entry.folded ? (material as THREE.MeshStandardMaterial).color.clone() : null;
    return { mesh: entry.mesh, geoId, baseColor };
  }

  addInstance(part: PropBatchPart, matrix: THREE.Matrix4, tint: THREE.Color | null): number {
    const mesh = part.mesh;
    if (mesh.instanceCount >= mesh.maxInstanceCount) {
      mesh.setInstanceCount(Math.ceil(mesh.maxInstanceCount * 1.6) + 16);
    }
    const id = mesh.addInstance(part.geoId);
    mesh.setMatrixAt(id, matrix);
    const c = SharedPropBatch.tmpColor.setRGB(1, 1, 1);
    if (part.baseColor) c.copy(part.baseColor);
    if (tint) c.multiply(tint);
    mesh.setColorAt(id, c);
    mesh.setVisibleAt(id, false);
    return id;
  }

  private static readonly tmpColor = new THREE.Color();
}

/**
 * Keeps the full placement list for one instanced prop (one InstancedMesh per material, all
 * sharing the same per-instance matrices) and only draws the instances within `radius` of the
 * focus point. Instancing a prop city-wide made every lamp/bollard/bench on the map draw every
 * frame (≈1M triangles); the set is refreshed only when the player has moved `step` metres.
 *
 * With a {@link SharedPropBatch} the InstancedMeshes are moved into the shared multi-draw batches
 * and range culling flips per-instance visibility instead of repacking buffers.
 */
export class RangeInstancedSet {
  private readonly radiusSq: number;
  private readonly stepSq: number;
  private lastX = Number.POSITIVE_INFINITY;
  private lastZ = Number.POSITIVE_INFINITY;
  private dirty = true;
  private readonly tmpPos = new THREE.Vector3();
  /** Batched backend: per part, the batch mesh and one instance id per placement. */
  private readonly batchedParts: { mesh: THREE.BatchedMesh; ids: Int32Array }[] = [];
  private readonly batchedVisible: Uint8Array | null = null;

  constructor(
    readonly meshes: THREE.InstancedMesh[],
    readonly matrices: THREE.Matrix4[],
    radius: number,
    readonly colors?: (THREE.Color | null)[],
    /** Meshes whose instance colors carry per-placement tints (e.g. lamp glow color). */
    readonly coloredMeshes?: ReadonlySet<THREE.InstancedMesh>,
    batch?: SharedPropBatch | null,
  ) {
    this.radiusSq = radius * radius;
    const step = Math.max(6, radius * 0.08);
    this.stepSq = step * step;
    if (batch) {
      for (const inst of meshes) {
        const part = batch.addPart(inst.geometry, inst.material as THREE.Material);
        const tinted = coloredMeshes?.has(inst) ?? false;
        const ids = new Int32Array(matrices.length);
        for (let i = 0; i < matrices.length; i++) {
          ids[i] = batch.addInstance(part, matrices[i], tinted ? (colors?.[i] ?? null) : null);
        }
        this.batchedParts.push({ mesh: part.mesh, ids });
        inst.removeFromParent();
        inst.dispose();
      }
      this.batchedVisible = new Uint8Array(matrices.length);
    }
  }

  /** Replace one placement's transform (e.g. a knocked-over hydrant) and repack next update. */
  setMatrix(index: number, m: THREE.Matrix4): void {
    const target = this.matrices[index];
    if (!target) return;
    target.copy(m);
    for (const p of this.batchedParts) p.mesh.setMatrixAt(p.ids[index], m);
    this.dirty = true;
  }

  /** Force a refresh on the next update (after visibility toggles or graphics changes). */
  markDirty(): void {
    this.dirty = true;
  }

  update(focusX: number, focusZ: number): void {
    const mx = focusX - this.lastX;
    const mz = focusZ - this.lastZ;
    if (!this.dirty && mx * mx + mz * mz < this.stepSq) return;
    this.dirty = false;
    this.lastX = focusX;
    this.lastZ = focusZ;

    if (this.batchedVisible) {
      const vis = this.batchedVisible;
      for (let i = 0; i < this.matrices.length; i++) {
        this.tmpPos.setFromMatrixPosition(this.matrices[i]);
        const dx = this.tmpPos.x - focusX;
        const dz = this.tmpPos.z - focusZ;
        const v = dx * dx + dz * dz <= this.radiusSq ? 1 : 0;
        if (v === vis[i]) continue;
        vis[i] = v;
        for (const p of this.batchedParts) p.mesh.setVisibleAt(p.ids[i], v === 1);
      }
      return;
    }

    let n = 0;
    for (let i = 0; i < this.matrices.length; i++) {
      const m = this.matrices[i];
      this.tmpPos.setFromMatrixPosition(m);
      const dx = this.tmpPos.x - focusX;
      const dz = this.tmpPos.z - focusZ;
      if (dx * dx + dz * dz > this.radiusSq) continue;
      const color = this.colors?.[i] ?? null;
      for (let k = 0; k < this.meshes.length; k++) {
        const inst = this.meshes[k];
        inst.setMatrixAt(n, m);
        if (color && this.coloredMeshes?.has(inst)) inst.setColorAt(n, color);
      }
      n++;
    }
    for (let k = 0; k < this.meshes.length; k++) {
      const inst = this.meshes[k];
      inst.count = n;
      inst.visible = n > 0;
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      // Bounds follow the live subset so frustum culling stays correct after the focus moves.
      if (n > 0) inst.computeBoundingSphere();
    }
  }
}
