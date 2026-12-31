import * as THREE from 'three';
import { type PropKind, type Tone, HOUSE, createProp } from '../art/props';

/** Bags that roll behind a traveller. */
export const ROLLING_LUGGAGE_KINDS: readonly PropKind[] = [
  'luggage_hardshell_ribbed', 'luggage_hardshell_checked', 'luggage_softside_carryon', 'luggage_softside_checked', 'luggage_duffel_wheeled', 'luggage_trunk_vintage',
  'luggage_pilot_case', 'luggage_backpack_roller', 'luggage_garment_roller', 'luggage_stacked_set', 'luggage_compact_dome',
];
export const ALL_LUGGAGE_KINDS: readonly PropKind[] = [...ROLLING_LUGGAGE_KINDS, 'luggage_weekender_duffel'];

/** Shell and trim colours. */
export const LUGGAGE_PALETTES: readonly (readonly [shell: number, trim: number])[] = [
  [0x2b2f36, 0xffc23d], [0xd3dadd, 0x4d6a78], [0x24456b, 0xf3b6a4], [0x4a525c, 0xff7a5c], [0x9c2f56, 0xf4d9c6], [0x1f6b52, 0xe3b04b], [0xb9824f, 0x5a3820], [0xf1e8d8, 0xb07a4c],
  [0x6b7683, 0xbfe36a], [0x6b4428, 0xe3b866], [0x5f7043, 0xf0dca8], [0x4d7fa3, 0xf4efe2], [0xe3c98c, 0x7c5c34], [0xd1633c, 0xfbe3c8], [0x363b44, 0x3bb7c4], [0x1c9c8e, 0xf7f3e8],
  [0xe59aa3, 0x8a4753], [0x2f63c8, 0xffce3a], [0x6a3a78, 0xf08fb0], [0xd8c7a6, 0x8a7452], [0xd23b3b, 0xfbf8f1], [0x8fb59a, 0x3d6a52], [0xf0ab2e, 0x6b4a14], [0xff8f6b, 0x2f8f8c],
];

/** The same name always gives the same bag. */
export function hashLuggageSeed(id: string | number): number {
  if (typeof id === 'number') return Math.abs(Math.floor(id));
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function luggageTone(index: number): Tone {
  const n = LUGGAGE_PALETTES.length, [fabric, second] = LUGGAGE_PALETTES[((index % n) + n) % n];
  return { ...HOUSE, fabric, second };
}

/**
 * One of many bags, picked by `seed`. `userData.handleH` is the height of the handle and
 * `userData.wheelHalfD` the distance from the middle to the wheels, which the pulling pose needs.
 */
export function createVariedLuggageMesh(seed: string | number, rollingOnly = true): THREE.Group {
  const h = hashLuggageSeed(seed), pool = rollingOnly ? ROLLING_LUGGAGE_KINDS : ALL_LUGGAGE_KINDS;
  const bag = createProp(pool[(h * 7 + 3) % pool.length], luggageTone((h * 13 + 5) % LUGGAGE_PALETTES.length));
  bag.scale.setScalar(0.91 + ((h >>> 4) % 9) * 0.02);
  bag.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(bag);
  bag.userData.handleH = Math.max(0.75, box.max.y);
  bag.userData.wheelHalfD = Math.max(0.06, Math.min(0.14, (box.max.z - box.min.z) * 0.34));
  return bag;
}
