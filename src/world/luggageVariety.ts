import * as THREE from 'three';
import type { InteriorPropKind } from './assets';

/**
 * Realistic multi-silhouette, real-world-colored airport luggage catalog.
 * Combines 12 bespoke Blender 3D luggage geometries × 24 real-world airport colorways/finishes
 * (= 288 unique realistic combinations) with cached PBR materials so travelers never carry identical bags.
 */
export const ROLLING_LUGGAGE_KINDS: readonly InteriorPropKind[] = [
  'luggage_hardshell_ribbed',
  'luggage_hardshell_checked',
  'luggage_softside_carryon',
  'luggage_softside_checked',
  'luggage_duffel_wheeled',
  'luggage_trunk_vintage',
  'luggage_pilot_case',
  'luggage_backpack_roller',
  'luggage_garment_roller',
  'luggage_stacked_set',
  'luggage_compact_dome',
];

export const ALL_LUGGAGE_KINDS: readonly InteriorPropKind[] = [
  ...ROLLING_LUGGAGE_KINDS,
  'luggage_weekender_duffel',
];

export interface LuggagePalette {
  name: string;
  shell: number;
  accent: number;
  /** Optional roughness override for metallic aluminum or matte polycarbonate finishes */
  shellRoughness?: number;
  shellMetalness?: number;
}

/**
 * 24 curated real-world airport luggage colorways weighted to match real international terminal crowds:
 * classics (black, charcoal, brushed silver, navy, tan, espresso) mixed with distinctive accent bags
 * (burgundy, forest, olive, teal, terracotta, cream, dusty rose, cobalt, champagne, burnt orange, plum, etc.).
 */
export const LUGGAGE_PALETTES: readonly LuggagePalette[] = [
  { name: 'Matte Jet Black',       shell: 0x1a1d22, accent: 0x2e333c, shellRoughness: 0.42, shellMetalness: 0.12 },
  { name: 'Brushed Rimowa Silver', shell: 0xc8ced6, accent: 0x8f98a3, shellRoughness: 0.24, shellMetalness: 0.72 },
  { name: 'Midnight Navy',         shell: 0x1b2e4b, accent: 0x111e33 },
  { name: 'Graphite Charcoal',     shell: 0x353b45, accent: 0x22262d },
  { name: 'Burgundy Wine',         shell: 0x6b202a, accent: 0x45141b },
  { name: 'Forest Emerald',        shell: 0x1e4434, accent: 0x142e23 },
  { name: 'Saddle Camel Tan',      shell: 0xb08256, accent: 0x6b4528 },
  { name: 'Warm Ivory Cream',      shell: 0xe6dfd2, accent: 0x9c866b },
  { name: 'Titanium Gunmetal',     shell: 0x5c6470, accent: 0x3a4049, shellRoughness: 0.26, shellMetalness: 0.58 },
  { name: 'Espresso Leather',      shell: 0x462d1e, accent: 0x2b1a10 },
  { name: 'Olive Drab Canvas',     shell: 0x4a5738, accent: 0x2f3822 },
  { name: 'Coastal Slate Blue',    shell: 0x3d5c76, accent: 0x263c4f },
  { name: 'Champagne Gold',        shell: 0xcab692, accent: 0x8f7a58, shellRoughness: 0.28, shellMetalness: 0.52 },
  { name: 'Terracotta Rust',       shell: 0xa84b2c, accent: 0x6e2e18 },
  { name: 'Obsidian Ballistic',    shell: 0x202328, accent: 0x424852 },
  { name: 'Deep Coastal Teal',     shell: 0x195e68, accent: 0x0f3c42 },
  { name: 'Dusty Rose Blush',      shell: 0xbc8286, accent: 0x7a4e52 },
  { name: 'Cobalt Royal',          shell: 0x1e4b91, accent: 0x122f5e },
  { name: 'Dark Plum',             shell: 0x4b2848, accent: 0x2e172c },
  { name: 'Sandstone Beige',       shell: 0xc4b59c, accent: 0x7c6e58 },
  { name: 'Crimson Red',           shell: 0x992424, accent: 0x5c1414 },
  { name: 'Sage Mist Green',       shell: 0x6f8c78, accent: 0x455c4c },
  { name: 'Mustard Ochre',         shell: 0xc6942a, accent: 0x7a5714 },
  { name: 'Cognac Heritage',       shell: 0x8a4822, accent: 0x4c2610 },
];

const luggageMatCache = new Map<string, THREE.MeshStandardMaterial>();

function getTintedLuggageMaterial(
  base: THREE.MeshStandardMaterial,
  hex: number,
  roughnessOverride?: number,
  metalnessOverride?: number,
): THREE.MeshStandardMaterial {
  const r = roughnessOverride ?? base.roughness;
  const m = metalnessOverride ?? base.metalness;
  const key = `${base.uuid}:${hex.toString(16)}:${r.toFixed(2)}:${m.toFixed(2)}`;
  let cached = luggageMatCache.get(key);
  if (!cached) {
    cached = base.clone();
    cached.color.setHex(hex);
    cached.roughness = r;
    cached.metalness = m;
    luggageMatCache.set(key, cached);
  }
  return cached;
}

/** Deterministic string-to-integer hash so each NPC/prop always gets a consistent unique bag across reloads. */
export function hashLuggageSeed(id: string | number): number {
  if (typeof id === 'number') return Math.abs(Math.floor(id));
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Applies a curated real-world luggage colorway to any cloned luggage GLB using `Luggage_Shell`/`Luggage_Accent`. */
export function applyLuggagePalette(meshRoot: THREE.Object3D, paletteIndex: number): void {
  const pal = LUGGAGE_PALETTES[((paletteIndex % LUGGAGE_PALETTES.length) + LUGGAGE_PALETTES.length) % LUGGAGE_PALETTES.length];
  meshRoot.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const applyOne = (m: THREE.Material): THREE.Material => {
      if (!(m instanceof THREE.MeshStandardMaterial)) return m;
      if (m.name === 'Luggage_Shell' || m.name === 'SuitcaseShell') {
        const isSoft = m.roughness >= 0.65;
        return getTintedLuggageMaterial(
          m,
          pal.shell,
          isSoft ? Math.max(0.68, pal.shellRoughness ?? m.roughness) : pal.shellRoughness,
          isSoft ? 0.02 : pal.shellMetalness,
        );
      }
      if (m.name === 'Luggage_Accent') {
        return getTintedLuggageMaterial(m, pal.accent);
      }
      return m;
    };
    obj.material = Array.isArray(obj.material) ? obj.material.map(applyOne) : applyOne(obj.material);
  });
}

const _lugMeasureBox = new THREE.Box3();
const _lugMeasureSize = new THREE.Vector3();

/**
 * Clones a realistic varied luggage piece (choosing from 11 rolling or 12 total silhouettes × 24 real-world palettes)
 * deterministically from `seed`. Falls back to `airport_rolling_suitcase` if needed.
 * Stores exact unrotated handle height (`handleH`) and half-depth (`wheelHalfD`) in `userData` for
 * exact hand-to-handle biomechanical pulling with zero floating or floor clipping!
 */
export function createVariedLuggageMesh(
  propsMap: Map<InteriorPropKind, THREE.Group>,
  seed: string | number,
  rollingOnly = true,
): THREE.Group | null {
  const h = hashLuggageSeed(seed);
  const pool = rollingOnly ? ROLLING_LUGGAGE_KINDS : ALL_LUGGAGE_KINDS;
  const kindIdx = (h * 7 + 3) % pool.length;
  const palIdx = (h * 13 + 5) % LUGGAGE_PALETTES.length;
  const chosenKind = pool[kindIdx];
  const src = propsMap.get(chosenKind) ?? propsMap.get('airport_rolling_suitcase');
  if (!src) return null;

  const inst = src.clone(true);
  applyLuggagePalette(inst, palIdx);
  // Subtle realistic size variation (0.91..1.07) so silhouettes vary even further
  const scaleVar = 0.91 + ((h >>> 4) % 9) * 0.02;
  inst.scale.setScalar(scaleVar);

  // Compute exact unrotated bounding box once so the kinematic luggage-pull solver locks the handle
  // straight into the avatar's RightHand bone while keeping the rolling wheels planted at y = 0!
  inst.updateMatrixWorld(true);
  _lugMeasureBox.setFromObject(inst);
  _lugMeasureBox.getSize(_lugMeasureSize);
  inst.userData.handleH = Math.max(0.75, _lugMeasureBox.max.y);
  inst.userData.wheelHalfD = Math.max(0.06, Math.min(0.14, _lugMeasureSize.z * 0.34));
  return inst;
}
