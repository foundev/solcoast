import * as THREE from 'three';
import type { LoadedPbrTextures } from './assets';
import { getGroundHeight } from './cityData';
import type { LawnRect } from './landscaping';
import { applyWorldScaleMapping } from './wallMaterials';

const LAWN_TILE_METRES = 2.4;
/** Lawns sit just proud of the paving so the two never fight for the same depth. */
const LAWN_LIFT = 0.045;

/**
 * Mown grass for every lawn in the game. The scan is laid at true scale from world position, then
 * a second, much larger reading of the same scan varies its brightness so no repeat shows.
 */
export function createLawnMaterial(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ color: 0x5b7038, roughness: 1, metalness: 0 });
  applyWorldScaleMapping(mat, LAWN_TILE_METRES);
  const mapFromWorld = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    mapFromWorld.call(mat, shader, renderer);
    shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <map_fragment>',
      `#include <map_fragment>
      #ifdef USE_MAP
        float broad = dot(texture2D(map, vMapUv * 0.043, 2.0).rgb, vec3(0.6, 1.1, 0.4));
        float mid = dot(texture2D(map, vMapUv.yx * 0.171, 2.0).rgb, vec3(0.6, 1.1, 0.4));
        diffuseColor.rgb *= clamp(0.35 + (broad + mid) * 1.75, 0.72, 1.3);
      #endif`,
    )
    // Blades of grass scatter light every way; a flat sheet would mirror the sky at low angles.
    .replace(
      '#include <lights_physical_fragment>',
      '#include <lights_physical_fragment>\nmaterial.specularColor = vec3(0.004); material.specularF90 = 0.0;',
    );
  };
  mat.customProgramCacheKey = () => 'lawn';
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = -1;
  mat.polygonOffsetUnits = -1;
  return mat;
}

export function applyLawnTextures(mat: THREE.MeshStandardMaterial, grass: LoadedPbrTextures | undefined): void {
  if (!grass) return;
  mat.map = grass.map;
  mat.normalMap = grass.normalMap;
  mat.normalScale.set(0.8, 0.8);
  mat.roughnessMap = grass.roughnessMap;
  mat.color.setHex(0xeae4d0);
  mat.needsUpdate = true;
}

/** One mesh covering all the given lawns, following the hills underneath them. */
export function buildLawnGeometry(rects: readonly LawnRect[], groundY?: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  const heightAt = (x: number, z: number): number =>
    (groundY ?? getGroundHeight(x, z)) + LAWN_LIFT;

  for (const r of rects) {
    const w = r.maxX - r.minX;
    const d = r.maxZ - r.minZ;
    const flat =
      groundY !== undefined ||
      [0, 0.25, 0.5, 0.75, 1].every((u) =>
        [0, 0.5, 1].every((v) => Math.abs(heightAt(r.minX + w * u, r.minZ + d * v) - heightAt(r.minX, r.minZ)) < 0.004),
      );
    const nx = flat ? 1 : Math.max(1, Math.ceil(w / 3));
    const nz = flat ? 1 : Math.max(1, Math.ceil(d / 3));
    const base = positions.length / 3;
    for (let iz = 0; iz <= nz; iz++) {
      for (let ix = 0; ix <= nx; ix++) {
        const x = r.minX + (w * ix) / nx;
        const z = r.minZ + (d * iz) / nz;
        positions.push(x, heightAt(x, z), z);
      }
    }
    for (let iz = 0; iz < nz; iz++) {
      for (let ix = 0; ix < nx; ix++) {
        const a = base + iz * (nx + 1) + ix;
        const c = a + nx + 1;
        indices.push(a, c, a + 1, a + 1, c, c + 1);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(positions);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  // UVs are replaced by world mapping in the shader, but the attribute must exist to enable it.
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}
