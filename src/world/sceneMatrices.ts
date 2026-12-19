import * as THREE from 'three';

/**
 * Per-frame world-matrix update that skips hidden subtrees.
 *
 * three.js' default `scene.updateMatrixWorld()` walks every object in the scene each frame, visible
 * or not. Sol Coast keeps ~60k objects resident (distance-culled venues, NPC rigs, props) of which a
 * few thousand are visible, and that walk alone cost ~36 ms of CPU per frame. Hidden objects are not
 * rendered, and every visited node recomputes its world matrix from its parent, so a subtree that
 * becomes visible again is correct on the frame it reappears. Code that needs a hidden object's world
 * transform should use `getWorldPosition()` / `updateWorldMatrix(true, false)`, which update on demand.
 *
 * Call {@link enableVisibleOnlyMatrixUpdates} once (it does a full update first), then
 * {@link updateVisibleWorldMatrices} before every render.
 */
export function enableVisibleOnlyMatrixUpdates(scene: THREE.Scene): void {
  scene.updateMatrixWorld(true);
  scene.matrixWorldAutoUpdate = false;
}

function updateNode(obj: THREE.Object3D, parentWorld: THREE.Matrix4 | null): void {
  if (obj.matrixAutoUpdate) obj.updateMatrix();
  if (parentWorld) obj.matrixWorld.multiplyMatrices(parentWorld, obj.matrix);
  else obj.matrixWorld.copy(obj.matrix);
  obj.matrixWorldNeedsUpdate = false;
  const children = obj.children;
  for (let i = 0, n = children.length; i < n; i++) {
    const child = children[i];
    // Same opt-out three.js honours: a subtree with matrixWorldAutoUpdate off is managed by its owner.
    if (child.visible && child.matrixWorldAutoUpdate) updateNode(child, obj.matrixWorld);
  }
}

export function updateVisibleWorldMatrices(scene: THREE.Scene): void {
  updateNode(scene, null);
}
