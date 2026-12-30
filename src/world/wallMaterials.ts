import * as THREE from 'three';
import type { LoadedPbrTextures } from './assets';

/** Real scanned wall finishes in `public/assets/textures/ext_*`. */
export type WallFinish =
  | 'stucco'
  | 'stucco_rough'
  | 'stone'
  | 'concrete'
  | 'brick'
  | 'brick_painted'
  | 'siding';

export const WALL_FINISHES: readonly WallFinish[] = [
  'stucco',
  'stucco_rough',
  'stone',
  'concrete',
  'brick',
  'brick_painted',
  'siding',
];

export type WallTextureMap = Partial<Record<WallFinish, LoadedPbrTextures>>;

/** Width in metres covered by one texture tile, and how strongly its relief catches light. */
const FINISH_SPECS: Record<WallFinish, { metres: number; relief: number }> = {
  stucco: { metres: 2.0, relief: 1.0 },
  stucco_rough: { metres: 3.0, relief: 1.3 },
  stone: { metres: 2.6, relief: 0.9 },
  concrete: { metres: 2.7, relief: 0.8 },
  brick: { metres: 1.5, relief: 1.0 },
  brick_painted: { metres: 2.0, relief: 0.9 },
  siding: { metres: 2.2, relief: 1.0 },
};

/**
 * Maps a material's textures from world position instead of the mesh's own UVs. Building parts are
 * stretched to fit their lots and stacked storey by storey, so UV-mapped walls smear and break at
 * every floor; mapped this way each finish keeps its true size and runs unbroken across the wall.
 * Works for plain, instanced and batched meshes. The geometry itself is untouched.
 */
export function applyWorldScaleMapping(mat: THREE.MeshStandardMaterial, metres: number): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWallTile = { value: 1 / metres };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWallTile;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          vec4 wallPos = vec4(transformed, 1.0);
          vec3 wallN = objectNormal;
          #if defined( USE_BATCHING )
            wallPos = batchingMatrix * wallPos;
            wallN = mat3(batchingMatrix) * wallN;
          #elif defined( USE_INSTANCING )
            wallPos = instanceMatrix * wallPos;
            wallN = mat3(instanceMatrix) * wallN;
          #endif
          vec3 wp = (modelMatrix * wallPos).xyz;
          vec3 wn = abs(normalize(mat3(modelMatrix) * wallN));
          vec2 wallUv = wn.y > 0.72 ? wp.xz : (wn.x > wn.z ? wp.zy : wp.xy);
          wallUv *= uWallTile;
          #ifdef USE_MAP
            vMapUv = wallUv;
          #endif
          #ifdef USE_NORMALMAP
            vNormalMapUv = wallUv;
          #endif
          #ifdef USE_ROUGHNESSMAP
            vRoughnessMapUv = wallUv;
          #endif
        }`,
      );
  };
  mat.customProgramCacheKey = () => 'world-scale-mapping';
}

/** Hands out wall materials before their textures arrive, then fills them in once loaded. */
export class WallMaterialLibrary {
  private readonly cache = new Map<string, THREE.MeshStandardMaterial>();
  private readonly finishOf = new Map<THREE.MeshStandardMaterial, WallFinish>();
  private textures: WallTextureMap = {};

  public get(finish: WallFinish, color = 0xffffff, vertexColors = false): THREE.MeshStandardMaterial {
    const key = `${finish}|${color}|${vertexColors ? 1 : 0}`;
    let mat = this.cache.get(key);
    if (!mat) {
      const spec = FINISH_SPECS[finish];
      mat = new THREE.MeshStandardMaterial({ color, roughness: 1, metalness: 0, vertexColors });
      mat.normalScale.setScalar(spec.relief);
      applyWorldScaleMapping(mat, spec.metres);
      this.cache.set(key, mat);
      this.finishOf.set(mat, finish);
      this.bind(mat, finish);
    }
    return mat;
  }

  public setTextures(textures: WallTextureMap): void {
    this.textures = textures;
    for (const [mat, finish] of this.finishOf) this.bind(mat, finish);
  }

  private bind(mat: THREE.MeshStandardMaterial, finish: WallFinish): void {
    const set = this.textures[finish];
    if (!set) return;
    mat.map = set.map;
    mat.normalMap = set.normalMap;
    mat.roughnessMap = set.roughnessMap;
    mat.needsUpdate = true;
  }
}
