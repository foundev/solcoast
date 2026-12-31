import type { DistrictId } from '../world/types';
import { buildDecoHotel } from './decoHotel';
import type { Plot } from './facade';
import { clump } from './garden';
import { buildClub, buildCottages, buildSpanish, buildWarehouse } from './lowrise';
import { type Kits, seeded } from './meshKit';
import { buildCasino, buildCivic, buildFishing, buildHuts, buildModern, buildRoadside, buildRowhouses, buildShed, buildTerraces } from './outskirts';
import { buildPalm } from './palm';
import { growOrPlant } from './plants';
import type { Tone } from './props/core';
import { buildTower, buildWaveTower } from './tower';

/** Everything that makes one part of town look unlike the next. */
export interface Neighborhood {
  build: (k: Kits, p: Plot) => void;
  names: readonly string[];
  /** Paving colours, slab size and the pattern they are laid in. */
  paving: { colors: readonly number[]; size: number; pattern: 'mixed' | 'checker' | 'bands' | 'dots' };
  tar: number;
  kerb: number;
  /** Yards between the buildings, and the planted ground in them. */
  ground: number;
  lawn: number;
  lamp: { style: 'arm' | 'globe' | 'mast' | 'string'; color: number };
  tree: { kind: 'palm' | 'royal' | 'shade' | 'cypress' | 'bloom' | 'pine' | 'maple' | 'none'; every: number };
  /** Colours of the benches, shelters, meters, signs and café sets. */
  street: Tone;
}

const tone = (fabric: number, second: number, wood: number, metal: number, stone: number, accent: number): Tone => ({ fabric, second, wood, metal, stone, accent });

const OCEAN: Neighborhood = { build: buildDecoHotel, names: ['MARLIN', 'CORAL', 'AVALON', 'SEAVIEW', 'TIDES', 'PELICAN', 'ESSEX', 'SURF', 'BREEZE', 'LUCIA', 'ORCHID', 'PALMERA', 'NEPTUNE', 'VISTA'], paving: { colors: [0xe9d9c3, 0xe3d1ba, 0xeee0cc, 0xdfcdb8], size: 1.33, pattern: 'mixed' }, tar: 0x62666d, kerb: 0xd3cabb, ground: 0xe3d1ba, lawn: 0x86b45c, lamp: { style: 'arm', color: 0x2f5d62 }, tree: { kind: 'none', every: 0 }, street: tone(0x2fb5ac, 0xffb38a, 0xd9a066, 0xf7f3ea, 0xf7f0e2, 0xff6f61) };
const DOWNTOWN: Neighborhood = { build: (k, p) => buildTower(k, p), names: ['BISCAYNE'], paving: { colors: [0xaab0b4, 0x9ea5aa, 0x868e95], size: 2.2, pattern: 'bands' }, tar: 0x54585e, kerb: 0x9aa0a4, ground: 0xb7bbb8, lawn: 0x79ad68, lamp: { style: 'mast', color: 0xc3c9cc }, tree: { kind: 'royal', every: 13 }, street: tone(0x35596a, 0xc7d0d3, 0x8a6a4c, 0x9aa4a8, 0xd7dad8, 0x1f8fb5) };
const CORAL: Neighborhood = { build: buildSpanish, names: ['ALHAMBRA'], paving: { colors: [0xc98a63, 0xbd7c56, 0xd49a72, 0xb27049], size: 0.8, pattern: 'mixed' }, tar: 0x7d746e, kerb: 0xe8d8bb, ground: 0xc98a63, lawn: 0x7fa657, lamp: { style: 'globe', color: 0x2b2623 }, tree: { kind: 'cypress', every: 9 }, street: tone(0xb7472a, 0xf2d4a2, 0x7d4b2e, 0x2b2623, 0xefdcbb, 0x2a7f78) };
const WYNWOOD: Neighborhood = { build: buildWarehouse, names: ['KILN'], paving: { colors: [0xc6c2b9, 0xff6b6b, 0x2ec4b6, 0xffc145], size: 1.6, pattern: 'dots' }, tar: 0x6b6c6f, kerb: 0xb1ada4, ground: 0xbdb3a0, lawn: 0xa3a65f, lamp: { style: 'string', color: 0x33373b }, tree: { kind: 'none', every: 0 }, street: tone(0xff5a4f, 0x2ec4b6, 0xc49a6c, 0x33373b, 0xcfcac0, 0xffc145) };
const GROVE: Neighborhood = { build: buildCottages, names: ['FERN'], paving: { colors: [0xd9c7a2, 0xcdb98f], size: 1.0, pattern: 'mixed' }, tar: 0x737671, kerb: 0xb7ab8d, ground: 0xcdb98f, lawn: 0x5f9447, lamp: { style: 'globe', color: 0x31533f }, tree: { kind: 'shade', every: 12 }, street: tone(0x3f7d5a, 0xf0d9a8, 0x9a6b42, 0x31533f, 0xd9c7a2, 0xe8436f) };
const STRIP: Neighborhood = { build: (k, p) => (p.height > 20 ? buildTower(k, p, true) : buildClub(k, p)), names: ['VOLT', 'COMET', 'MIRAGE', 'ROXY', 'ZEBRA', 'LUNA', 'TURBO', 'FEVER'], paving: { colors: [0x4a4258, 0x5b4f70], size: 1.5, pattern: 'checker' }, tar: 0x474850, kerb: 0x7a6f8c, ground: 0x4b4756, lawn: 0x4c7a55, lamp: { style: 'mast', color: 0x3a3350 }, tree: { kind: 'royal', every: 18 }, street: tone(0x7b2ff7, 0x20e3ff, 0x5a3f52, 0x3a3350, 0x6b6480, 0xff2e93) };
const NORTH: Neighborhood = { build: buildWaveTower, names: ['AZURE'], paving: { colors: [0xf7f3ea, 0xbfe3e2], size: 1.8, pattern: 'bands' }, tar: 0x6a6f76, kerb: 0xf2eee4, ground: 0xeee9de, lawn: 0x7cc070, lamp: { style: 'globe', color: 0xf5f5f0 }, tree: { kind: 'bloom', every: 10 }, street: tone(0x5fc6c0, 0xffffff, 0xe2cfa8, 0xf5f5f0, 0xf7f3ea, 0x2f8fce) };

const HILLS: Neighborhood = { build: buildModern, names: ['RIDGE'], paving: { colors: [0xd8cdbb, 0xcabda8], size: 1.9, pattern: 'mixed' }, tar: 0x6d6e6f, kerb: 0xc7b89f, ground: 0xcabda8, lawn: 0x93a95c, lamp: { style: 'globe', color: 0x5a4a3c }, tree: { kind: 'cypress', every: 16 }, street: tone(0x8a7a5c, 0xf0e2c6, 0x9a6238, 0x5a4a3c, 0xd8cdbb, 0xc9682f) };
const KEY: Neighborhood = { ...HILLS, paving: { colors: [0xffffff, 0xf1e6d2], size: 1.5, pattern: 'checker' }, kerb: 0xffffff, ground: 0xf1e6d2, lawn: 0x7fc36b, tree: { kind: 'royal', every: 10 }, street: tone(0x23527c, 0xffffff, 0xc49a6c, 0xffffff, 0xffffff, 0xf08a6b) };
const EDGE: Neighborhood = { build: buildRoadside, names: ['HWY'], paving: { colors: [0xb9ad98, 0xaea18b, 0xa3957e], size: 2.4, pattern: 'mixed' }, tar: 0x7a7774, kerb: 0xa79b87, ground: 0xb3a68c, lawn: 0xb2ac66, lamp: { style: 'mast', color: 0x7b7f80 }, tree: { kind: 'pine', every: 21 }, street: tone(0x5c7a4a, 0xd9b86a, 0x8a6a4a, 0x7b7f80, 0xb3a68c, 0xd8533f) };
const HIGHLANDS: Neighborhood = { build: buildTerraces, names: ['BLUFF'], paving: { colors: [0xc9c1ae, 0xb9b09c, 0xd6cfbd], size: 1.2, pattern: 'mixed' }, tar: 0x67696d, kerb: 0xb9ad99, ground: 0xb9b09c, lawn: 0x6fa860, lamp: { style: 'arm', color: 0x4a3b30 }, tree: { kind: 'pine', every: 14 }, street: tone(0x4a6d7c, 0xe6d3a8, 0x7a553a, 0x4a3b30, 0xc9c1ae, 0xd98a2b) };
const BAYVIEW: Neighborhood = { build: buildRowhouses, names: ['VIEW'], paving: { colors: [0x9f5f4c, 0x8f5342, 0xad6b56], size: 0.7, pattern: 'mixed' }, tar: 0x606268, kerb: 0xd3cbbd, ground: 0xa8695a, lawn: 0x74a765, lamp: { style: 'globe', color: 0x23303a }, tree: { kind: 'maple', every: 9 }, street: tone(0x2e4a6b, 0xe9dcc2, 0x6e4632, 0x23303a, 0xd3cbbd, 0xb23a48) };
const STARLIGHT: Neighborhood = { build: buildHuts, names: ['STAR'], paving: { colors: [0xc89c66, 0xb98c57], size: 0.9, pattern: 'mixed' }, tar: 0x8e8578, kerb: 0xa27b4d, ground: 0xe9d3a0, lawn: 0x9cb765, lamp: { style: 'string', color: 0x6b4c30 }, tree: { kind: 'palm', every: 8 }, street: tone(0xff9d5c, 0xfff0c9, 0xa27b4d, 0x6b4c30, 0xe9d3a0, 0x1fa3a0) };
const EMERALD: Neighborhood = { build: buildCasino, names: ['EMERALD'], paving: { colors: [0xfaf1dc, 0x2f8a63], size: 1.6, pattern: 'checker' }, tar: 0x55585d, kerb: 0xe0ad3e, ground: 0xf1e6cc, lawn: 0x4fa35f, lamp: { style: 'globe', color: 0xc9982f }, tree: { kind: 'royal', every: 8 }, street: tone(0x1f7a55, 0xf6e7c0, 0x8a5a34, 0xc9982f, 0xfaf1dc, 0xe0ad3e) };
const PELICAN: Neighborhood = { build: buildFishing, names: ['REEF'], paving: { colors: [0x9c8a70, 0x8a795f], size: 0.6, pattern: 'mixed' }, tar: 0x8c867a, kerb: 0x7d6c55, ground: 0xd8c594, lawn: 0xa9b06a, lamp: { style: 'arm', color: 0x57646a }, tree: { kind: 'palm', every: 14 }, street: tone(0x2e5a6b, 0xf3e6c8, 0x8a795f, 0x57646a, 0xd8c594, 0xc7402f) };
const PORT: Neighborhood = { build: buildShed, names: ['PORT'], paving: { colors: [0x9da1a0, 0x8f9493, 0xe5b32d], size: 2.6, pattern: 'bands' }, tar: 0x6b6d6f, kerb: 0xe5b32d, ground: 0x9b9c98, lawn: 0x8f9a72, lamp: { style: 'mast', color: 0xe5b32d }, tree: { kind: 'none', every: 0 }, street: tone(0x4c5a60, 0xe5b32d, 0x8a7a62, 0x7f8788, 0x9b9c98, 0xe5702d) };
const CIVIC: Neighborhood = { build: buildCivic, names: ['CIVIC'], paving: { colors: [0xe5dfd1, 0xd6cfbf], size: 2, pattern: 'checker' }, tar: 0x5d6166, kerb: 0xd8d2c4, ground: 0xd6cfbf, lawn: 0x7db067, lamp: { style: 'globe', color: 0x3c4a52 }, tree: { kind: 'shade', every: 15 }, street: tone(0x3f7f8c, 0xf1ead8, 0x9a7350, 0x3c4a52, 0xe5dfd1, 0x2f6fd6) };

const PLACES: Record<DistrictId, Neighborhood> = {
  'ocean-drive': OCEAN, 'sol-beach': OCEAN, 'south-pier': PELICAN, 'marina-cove': OCEAN,
  'downtown-biscayne': DOWNTOWN, 'palm-plaza': DOWNTOWN, 'midtown-medical': CIVIC, 'neon-strip': STRIP,
  'coral-heights': CORAL, 'wynwood-arts': WYNWOOD, 'coconut-grove': GROVE, 'north-beach': NORTH,
  'sunset-hills': HILLS, 'palmetto-estates': HILLS, 'key-sol': KEY, 'everglade-edge': EDGE, 'sunset-village': EDGE, 'arena-plaza': { ...EDGE, tree: { kind: 'royal', every: 21 } },
  'north-highlands': HIGHLANDS, 'bayview-heights': BAYVIEW, 'starlight-key': STARLIGHT, 'emerald-cay': EMERALD,
  'pelican-cay': PELICAN, 'port-sol': PORT, 'sol-airfield': PORT,
};
export const neighborhoodOf = (id: DistrictId): Neighborhood => PLACES[id];

/** Street trees. Each kind has its own silhouette. */
export function buildTree(k: Kits, kind: Neighborhood['tree']['kind'], id: string, x: number, y: number, z: number): void {
  if (kind !== 'none') growOrPlant(k, kind, id, x, y, z, 1, (kits, seed, far) => growTree(kits, kind, seed, 0, 0, 0, seeded(seed), far));
}

function growTree(k: Kits, kind: Neighborhood['tree']['kind'], id: string, x: number, y: number, z: number, rnd: () => number, far: boolean): void {
  if (kind === 'palm' || kind === 'royal') return buildPalm(k, id, x, y, z, kind === 'royal' ? 9.5 + rnd() * 2 : 7 + rnd() * 3, kind === 'royal', far);
  const blob = (bx: number, by: number, bz: number, r: number, c: number, flat = 0.8) => clump(k, rnd, bx, by, bz, r, r * flat, r, c, 0.2, !far);
  if (kind === 'cypress') { const h = 6 + rnd() * 3; k.solid.round(x, y, z, 0.16, 0.14, 0.8, 0x6b4a34, 8); const n = 11, turn = rnd() * 6, wide = 0.75 + rnd() * 0.25, r = (i: number) => wide * Math.pow(Math.sin(Math.PI * (0.12 + (i / n) * 0.88)), 0.75) * (1 - (i / n) * 0.35); for (let i = 0; i < n; i++) for (let j = 0; j < 10; j++) { const q = (a: number, b: number): readonly [number, number, number] => { const w = r(a) * (b % 2 ? 1 : 0.8), t = turn + (b / 10) * 6.2832 + a * 0.16; return [x + Math.sin(t) * w, y + 0.6 + (a / n) * h, z + Math.cos(t) * w]; }; k.solid.quad(q(i, j), q(i, j + 1), q(i + 1, j + 1), q(i + 1, j), (i + j) % 3 ? 0x2f6b45 : 0x3d8153); } return; }
  if (kind === 'pine') {
    // Slash pine: a tall bare trunk with ragged tufts of needles at the ends of short boughs.
    const h = 8 + rnd() * 4, lean = (rnd() - 0.5) * 0.9, bark = 0x8a644a, top: readonly [number, number, number] = [x + lean, y + h, z];
    k.solid.rod([x, y, z], top, 0.24, bark, 8, 0.1);
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4 + rnd(), t = 0.62 + (i / 9) * 0.38, reach = (1.75 - i * 0.12) * (0.8 + rnd() * 0.4), sx = x + lean * t, sy = y + h * t, ex = sx + Math.cos(a) * reach, ez = z + Math.sin(a) * reach, ey = sy + 0.35 + rnd() * 0.4;
      k.solid.rod([sx, sy, z], [ex, ey, ez], 0.06, bark, 5, 0.03);
      clump(k, rnd, ex, ey + 0.2, ez, 0.85 + rnd() * 0.25, 0.55, 0.85 + rnd() * 0.25, [0x4b7a4a, 0x5d8c52, 0x3f6f49][i % 3], 0.32, !far && i % 2 === 0);
    }
    clump(k, rnd, top[0], top[1] + 0.45, z, 0.8, 0.75, 0.8, 0x5d8c52, 0.3, !far);
    return;
  }
  if (kind === 'maple') { const h = 2.6 + rnd() * 0.5, c = [[0xd9772b, 0xe89a3c], [0x6fa84f, 0x86ba5c], [0xc4502e, 0xdc6b3a]][Math.floor(rnd() * 3)]; k.solid.round(x, y, z, 0.17, 0.12, h, 0x5f4a3c, 8); for (let i = 0; i < 6; i++) { const a = i * 1.05; blob(x + (i ? Math.cos(a) * 0.75 : 0), y + h + 0.9 + (i ? rnd() * 0.5 : 1), z + (i ? Math.sin(a) * 0.75 : 0), i ? 1 : 1.15, c[i % 2], 1.05); } return; }
  const wide = kind === 'shade', h = wide ? 3.4 + rnd() : 2.5 + rnd() * 0.6, spread = wide ? 3.6 : 1.8, bark = wide ? 0x7a6650 : 0x9a8570;
  k.solid.round(x, y, z, wide ? 0.55 : 0.2, wide ? 0.32 : 0.14, h, bark, 10);
  if (wide) for (let i = 0; i < 6; i++) { const a = (i / 6) * 6.28 + rnd(); k.solid.round(x + Math.cos(a) * 0.55, y, z + Math.sin(a) * 0.55, 0.22, 0.05, 1.1 + rnd(), bark, 7); k.solid.round(x + Math.cos(a) * 1.7, y, z + Math.sin(a) * 1.7, 0.06, 0.05, h + 0.6, 0x8d7a62, 6); }
  const leaves = wide ? [0x3f7d3c, 0x4c8f45, 0x356c36, 0x5a9e4e] : [0xe8436f, 0xf26a8d, 0xd93a63, 0x5aa04f];
  for (let i = 0; i < (wide ? 9 : 7); i++) { const a = i * 2.4, d = spread * Math.sqrt(i / (wide ? 9 : 7)); blob(x + Math.cos(a) * d, y + h + (wide ? 1.5 : 1) - d * 0.28 + rnd() * 0.7, z + Math.sin(a) * d, (wide ? 2 : 1.05) * (0.85 + rnd() * 0.35), leaves[i % leaves.length], 0.72); }
}
