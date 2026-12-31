import * as THREE from 'three';
import type { Kits } from '../meshKit';
import { model } from '../surfaces';
import { airport } from './airport';
import { type Draw, HOUSE, type Tone, pose, within } from './core';
import { furniture } from './furniture';
import { luggage } from './luggage';
import { police } from './police';
import { street } from './street';
import { barAndCafe, garage, hotel, play, work } from './venues';

export { HOUSE, type Tone } from './core';

const ALL = { ...furniture, ...hotel, ...barAndCafe, ...garage, ...play, ...work, ...police, ...airport, ...luggage, ...street };
export type PropKind = keyof typeof ALL;
export const PROP_KINDS = Object.keys(ALL) as PropKind[];

/** Draws a prop into shared meshes, for things that never move. */
export function drawProp(k: Kits, kind: PropKind, x: number, y: number, z: number, yaw = 0, scale = 1, tone: Tone = HOUSE): void {
  within(k, pose(x, y, z, yaw, 0, 0, scale), () => (ALL[kind] as Draw)(k, tone));
}

const made = new Map<string, THREE.Group>();
/** A prop with its own meshes, for things that move, break or get picked up. Copies share their geometry. */
export function createProp(kind: PropKind, tone: Tone = HOUSE): THREE.Group {
  const key = `${kind}|${tone.fabric}|${tone.second}|${tone.accent}`;
  let g = made.get(key);
  if (!g) made.set(key, (g = model((k) => (ALL[kind] as Draw)(k, tone))));
  return g.clone();
}
