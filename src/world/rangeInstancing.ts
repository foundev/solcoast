import * as THREE from 'three';

/**
 * Keeps the full placement list for one instanced prop (one InstancedMesh per material, all
 * sharing the same per-instance matrices) and only uploads the instances within `radius` of the
 * focus point. Instancing a prop city-wide made every lamp/bollard/bench on the map draw every
 * frame (≈1M triangles); repacking a few hundred matrices when the player has moved `step`
 * metres is far cheaper.
 */
export class RangeInstancedSet {
  private readonly radiusSq: number;
  private readonly stepSq: number;
  private lastX = Number.POSITIVE_INFINITY;
  private lastZ = Number.POSITIVE_INFINITY;
  private dirty = true;
  private readonly tmpPos = new THREE.Vector3();

  constructor(
    readonly meshes: THREE.InstancedMesh[],
    readonly matrices: THREE.Matrix4[],
    radius: number,
    readonly colors?: (THREE.Color | null)[],
    /** Meshes whose instance colors carry per-placement tints (e.g. lamp glow color). */
    readonly coloredMeshes?: ReadonlySet<THREE.InstancedMesh>,
  ) {
    this.radiusSq = radius * radius;
    const step = Math.max(6, radius * 0.08);
    this.stepSq = step * step;
  }

  /** Replace one placement's transform (e.g. a knocked-over hydrant) and repack next update. */
  setMatrix(index: number, m: THREE.Matrix4): void {
    const target = this.matrices[index];
    if (!target) return;
    target.copy(m);
    this.dirty = true;
  }

  /** Force a repack on the next update (after visibility toggles or graphics changes). */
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
