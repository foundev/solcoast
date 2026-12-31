import { AVENUE_XS, EXPRESSWAY, STREET_ZS, avenueHalfWidth, isDeepWater } from './cityData';
import type { CityBlueprint } from './types';
import type { TravelAxis } from './trafficSignals';

export type SidewalkEdgeKind = 'sidewalk' | 'crosswalk' | 'scenic';

export interface SidewalkNode {
  id: number;
  x: number;
  z: number;
  /** Outgoing edge IDs */
  edges: number[];
  /** True for curb-corner nodes that border a crosswalk */
  isCorner: boolean;
  /** Optional scenic zone tag for distribution/streaming */
  zone:
    | 'city'
    | 'boardwalk'
    | 'beach'
    | 'pier'
    | 'marina'
    | 'park'
    | 'key-sol'
    | 'starlight-key'
    | 'emerald-cay'
    | 'pelican-cay';
}

export interface SidewalkEdge {
  id: number;
  fromNode: number;
  toNode: number;
  length: number;
  kind: SidewalkEdgeKind;
  /** Matching TrafficNode id when kind === 'crosswalk' (for live TrafficSignalController lookup) */
  intersectionNodeId: number;
  /** Axis the pedestrian travels while crossing ('ns' = along Z across E-W street, 'ew' = along X across N-S avenue) */
  walkAxis: TravelAxis | null;
}

export interface SidewalkPoi {
  x: number;
  z: number;
  lookX: number;
  lookZ: number;
  kind: 'cafe' | 'bench' | 'storefront' | 'overlook';
}

export interface SidewalkGraph {
  nodes: SidewalkNode[];
  edges: SidewalkEdge[];
  pois: SidewalkPoi[];
}

/** Ideal sidewalk centerline offset from road center (clears bollards @9.55, lamps @10.5, cafes @10.8, buildings @15.0). */
export const SIDEWALK_OFFSET = 11.4;
/** The same beside the expressway, where people walk behind the sound wall. */
const EXPRESSWAY_WALK_OFFSET = 21.6;

/**
 * Generates a citywide, blueprint-driven Pedestrian Sidewalk & Crosswalk Network:
 * - 4 corner sidewalk nodes + perimeter sidewalk edges for all 64 city blocks
 * - Signal-linked 4-sided crosswalk edges across every avenue & cross-street intersection
 * - Seamless scenic connectors to Boardwalk Promenade, Sol Beach, South Pier, Marina Cove, Parks & Key Sol
 * - Smart-Object POIs (benches, sidewalk cafés, enterable storefronts, ocean overlooks)
 */
export function buildSidewalkGraph(blueprint?: CityBlueprint): SidewalkGraph {
  const nodes: SidewalkNode[] = [];
  const edges: SidewalkEdge[] = [];
  const pois: SidewalkPoi[] = [];

  const aveXs = blueprint?.avenueXs ?? AVENUE_XS;
  const stZs = blueprint?.streetZs ?? STREET_ZS;
  const cols = aveXs.length;
  const gridNodeId = (ix: number, iz: number) => iz * cols + ix;

  const addNode = (
    x: number,
    z: number,
    isCorner: boolean,
    zone: SidewalkNode['zone'] = 'city',
  ): number => {
    const id = nodes.length;
    nodes.push({ id, x, z, edges: [], isCorner, zone });
    return id;
  };

  const addUndirectedEdge = (
    a: number,
    b: number,
    kind: SidewalkEdgeKind,
    intersectionNodeId = -1,
    walkAxis: TravelAxis | null = null,
  ): void => {
    const na = nodes[a];
    const nb = nodes[b];
    if (!na || !nb || a === b) return;
    const len = Math.hypot(nb.x - na.x, nb.z - na.z);
    if (len < 0.5) return;

    const eAB = edges.length;
    edges.push({ id: eAB, fromNode: a, toNode: b, length: len, kind, intersectionNodeId, walkAxis });
    na.edges.push(eAB);

    const eBA = edges.length;
    edges.push({ id: eBA, fromNode: b, toNode: a, length: len, kind, intersectionNodeId, walkAxis });
    nb.edges.push(eBA);
  };

  // 1. Create 4 sidewalk corner nodes per city block (bx in 0..cols-2, bz in 0..rows-2)
  const blockCols = aveXs.length - 1;
  const blockRows = stZs.length - 1;
  interface BlockCorners {
    nw: number;
    ne: number;
    se: number;
    sw: number;
  }
  const blocks: BlockCorners[][] = [];

  for (let bx = 0; bx < blockCols; bx++) {
    blocks[bx] = [];
    for (let bz = 0; bz < blockRows; bz++) {
      const zN = stZs[bz] + SIDEWALK_OFFSET;
      const zS = stZs[bz + 1] - SIDEWALK_OFFSET;
      const offset = (ax: number) => (avenueHalfWidth(ax, (zN + zS) / 2) > 10 ? EXPRESSWAY_WALK_OFFSET : SIDEWALK_OFFSET);
      const xL = aveXs[bx] + offset(aveXs[bx]);
      const xR = aveXs[bx + 1] - offset(aveXs[bx + 1]);

      const nw = addNode(xL, zN, true, 'city');
      const ne = addNode(xR, zN, true, 'city');
      const se = addNode(xR, zS, true, 'city');
      const sw = addNode(xL, zS, true, 'city');
      blocks[bx][bz] = { nw, ne, se, sw };

      // Sidewalk edges framing the city block perimeter
      addUndirectedEdge(nw, ne, 'sidewalk');
      addUndirectedEdge(ne, se, 'sidewalk');
      addUndirectedEdge(se, sw, 'sidewalk');
      addUndirectedEdge(sw, nw, 'sidewalk');
    }
  }

  // 2. Connect signal-linked crosswalks across every interior avenue (E-W walking axis)
  for (let bx = 0; bx < blockCols - 1; bx++) {
    const ix = bx + 1;
    for (let bz = 0; bz < blockRows; bz++) {
      // Nobody crosses eight lanes on foot; the way over is south of where the expressway starts.
      if (aveXs[ix] === EXPRESSWAY.centerX && stZs[bz + 1] <= EXPRESSWAY.startZ) continue;
      const leftBlock = blocks[bx][bz];
      const rightBlock = blocks[bx + 1][bz];
      // North side of block (at street iz = bz)
      addUndirectedEdge(leftBlock.ne, rightBlock.nw, 'crosswalk', gridNodeId(ix, bz), 'ew');
      // South side of block (at street iz = bz + 1)
      addUndirectedEdge(leftBlock.se, rightBlock.sw, 'crosswalk', gridNodeId(ix, bz + 1), 'ew');
    }
  }

  // 3. Connect signal-linked crosswalks across every interior cross-street (N-S walking axis)
  for (let bx = 0; bx < blockCols; bx++) {
    for (let bz = 0; bz < blockRows - 1; bz++) {
      const iz = bz + 1;
      const northBlock = blocks[bx][bz];
      const southBlock = blocks[bx][bz + 1];
      // West side of block (at avenue ix = bx)
      addUndirectedEdge(northBlock.sw, southBlock.nw, 'crosswalk', gridNodeId(bx, iz), 'ns');
      // East side of block (at avenue ix = bx + 1)
      addUndirectedEdge(northBlock.se, southBlock.ne, 'crosswalk', gridNodeId(bx + 1, iz), 'ns');
    }
  }

  // 4. Scenic Boardwalk Promenade (connected across Ocean Drive x=140 via crosswalks!)
  const bwZs = [-170, -110, -20, 70, 148];
  const bwWestIds: number[] = [];
  const bwEastIds: number[] = [];
  for (const z of bwZs) {
    bwWestIds.push(addNode(155.5, z, true, 'boardwalk'));
    bwEastIds.push(addNode(162.5, z, false, 'boardwalk'));
  }
  for (let i = 0; i < bwZs.length; i++) {
    if (i > 0) {
      addUndirectedEdge(bwWestIds[i - 1], bwWestIds[i], 'scenic');
      addUndirectedEdge(bwEastIds[i - 1], bwEastIds[i], 'scenic');
    }
    addUndirectedEdge(bwWestIds[i], bwEastIds[i], 'scenic');
  }
  // Crosswalks from Ocean Drive west-side block corners onto the Boardwalk!
  const eastBx = blockCols - 1;
  const oceanIx = cols - 1;
  for (let bz = 0; bz < blockRows; bz++) {
    const zN = stZs[bz];
    const zS = stZs[bz + 1];
    // Match 12th St (-110), 5th St (-20), 1st St (70) to closest boardwalk node
    const idxN = bwZs.indexOf(zN);
    if (idxN >= 0) {
      addUndirectedEdge(blocks[eastBx][bz].ne, bwWestIds[idxN], 'crosswalk', gridNodeId(oceanIx, bz), 'ew');
    }
    const idxS = bwZs.indexOf(zS);
    if (idxS >= 0) {
      addUndirectedEdge(blocks[eastBx][bz].se, bwWestIds[idxS], 'crosswalk', gridNodeId(oceanIx, bz + 1), 'ew');
    }
  }
  // Also link Ocean Dr southern corner (z = 148.6) to southern Boardwalk node
  addUndirectedEdge(
    blocks[eastBx][blockRows - 1].se,
    bwWestIds[bwWestIds.length - 1],
    'crosswalk',
    gridNodeId(oceanIx, stZs.length - 1),
    'ew',
  );

  // 5. Sol Beach Golden Sand Stroll (linked to Boardwalk East)
  const beachPts = [
    { x: 176, z: -145 },
    { x: 182, z: -55 },
    { x: 184, z: 25 },
    { x: 178, z: 120 },
  ];
  const beachIds = beachPts.map((pt) => addNode(pt.x, pt.z, false, 'beach'));
  for (let i = 1; i < beachIds.length; i++) {
    addUndirectedEdge(beachIds[i - 1], beachIds[i], 'scenic');
  }
  addUndirectedEdge(bwEastIds[1], beachIds[0], 'scenic');
  addUndirectedEdge(bwEastIds[2], beachIds[1], 'scenic');
  addUndirectedEdge(bwEastIds[3], beachIds[2], 'scenic');
  addUndirectedEdge(bwEastIds[4], beachIds[3], 'scenic');

  // 6. South Pier Deck Loop (linked from Boardwalk southern end)
  const pierPts = [
    { x: 166, z: 157 },
    { x: 215, z: 157 },
    { x: 262, z: 157 },
    { x: 262, z: 163 },
    { x: 215, z: 163 },
    { x: 166, z: 163 },
  ];
  const pierIds = pierPts.map((pt) => addNode(pt.x, pt.z, false, 'pier'));
  for (let i = 0; i < pierIds.length; i++) {
    addUndirectedEdge(pierIds[i], pierIds[(i + 1) % pierIds.length], 'scenic');
  }
  addUndirectedEdge(bwEastIds[bwEastIds.length - 1], pierIds[0], 'scenic');
  addUndirectedEdge(bwWestIds[bwWestIds.length - 1], pierIds[pierIds.length - 1], 'scenic');

  // 7. Marina Cove Waterfront Promenade & Docks (linked via crosswalks across Marina Blvd z=160)
  const marinaXs = [-110, -75, -15, 55, 128];
  const marinaIds = marinaXs.map((x) => addNode(x, 176, false, 'marina'));
  for (let i = 1; i < marinaIds.length; i++) {
    addUndirectedEdge(marinaIds[i - 1], marinaIds[i], 'scenic');
  }
  const dock1Tip = addNode(-75, 232, false, 'marina');
  const dock2Tip = addNode(-15, 232, false, 'marina');
  addUndirectedEdge(marinaIds[1], dock1Tip, 'scenic');
  addUndirectedEdge(marinaIds[2], dock2Tip, 'scenic');
  // Crosswalks across Marina Blvd (z=160) into Marina Cove
  const southBz = blockRows - 1;
  const marinaIz = stZs.length - 1;
  const biscayneBx = aveXs.indexOf(-110);
  const neonBx = aveXs.indexOf(-20);
  const collinsBx = aveXs.indexOf(70);
  if (biscayneBx >= 0 && biscayneBx < blockCols) {
    addUndirectedEdge(blocks[biscayneBx][southBz].sw, marinaIds[0], 'crosswalk', gridNodeId(biscayneBx, marinaIz), 'ns');
  }
  if (neonBx >= 0 && neonBx < blockCols) {
    addUndirectedEdge(blocks[neonBx][southBz].sw, marinaIds[2], 'crosswalk', gridNodeId(neonBx, marinaIz), 'ns');
  }
  if (collinsBx >= 0 && collinsBx < blockCols) {
    addUndirectedEdge(blocks[collinsBx][southBz].sw, marinaIds[3], 'crosswalk', gridNodeId(collinsBx, marinaIz), 'ns');
    addUndirectedEdge(blocks[collinsBx][southBz].se, marinaIds[4], 'crosswalk', gridNodeId(oceanIx, marinaIz), 'ns');
  }

  // 8. Park Interior Loops (Palm Plaza, Coral Park, Grove Botanical Park) connected to block corners
  const parkLoops: Array<{ bxVal: number; bzVal: number; pts: Array<{ x: number; z: number }> }> = [
    {
      bxVal: -20,
      bzVal: -20,
      pts: [
        { x: 6, z: 6 },
        { x: 44, z: 6 },
        { x: 44, z: 44 },
        { x: 6, z: 44 },
      ],
    },
    {
      bxVal: -380,
      bzVal: -20,
      pts: [
        { x: -362, z: -2 },
        { x: -308, z: -2 },
        { x: -308, z: 52 },
        { x: -362, z: 52 },
      ],
    },
    {
      bxVal: -560,
      bzVal: -110,
      pts: [
        { x: -540, z: -90 },
        { x: -490, z: -90 },
        { x: -490, z: -40 },
        { x: -540, z: -40 },
      ],
    },
  ];
  for (const pl of parkLoops) {
    const pIds = pl.pts.map((pt) => addNode(pt.x, pt.z, false, 'park'));
    for (let i = 0; i < pIds.length; i++) {
      addUndirectedEdge(pIds[i], pIds[(i + 1) % pIds.length], 'scenic');
    }
    const bx = aveXs.indexOf(pl.bxVal);
    const bz = stZs.indexOf(pl.bzVal);
    if (bx >= 0 && bx < blockCols && bz >= 0 && bz < blockRows) {
      const blk = blocks[bx][bz];
      addUndirectedEdge(blk.nw, pIds[0], 'scenic');
      addUndirectedEdge(blk.ne, pIds[1], 'scenic');
      addUndirectedEdge(blk.se, pIds[2], 'scenic');
      addUndirectedEdge(blk.sw, pIds[3], 'scenic');
    }
  }

  // 9. Offshore Island Pedestrian Loops + Causeway Walkways
  // Every island loop has edge midpoints facing its causeways, and the
  // causeway chains connect the islands to the seawall promenade (and thus
  // to the mainland grid) instead of leaving Key Sol orphaned.
  const walkChain = (pts: Array<{ x: number; z: number }>, zone: SidewalkNode['zone']): number[] => {
    const ids = pts.map((pt) => addNode(pt.x, pt.z, false, zone));
    for (let i = 1; i < ids.length; i++) {
      addUndirectedEdge(ids[i - 1], ids[i], 'scenic');
    }
    return ids;
  };

  // Key Sol Luxury Island Loop (corners + causeway-facing midpoints)
  const keyNW = addNode(254, -245, false, 'key-sol');
  const keyN = addNode(338, -245, false, 'key-sol');
  const keyNE = addNode(344, -245, false, 'key-sol');
  const keyE = addNode(344, -200, false, 'key-sol');
  const keySE = addNode(344, -155, false, 'key-sol');
  const keySW = addNode(254, -155, false, 'key-sol');
  const keyW = addNode(254, -200, false, 'key-sol');
  addUndirectedEdge(keyNW, keyN, 'scenic');
  addUndirectedEdge(keyN, keyNE, 'scenic');
  addUndirectedEdge(keyNE, keyE, 'scenic');
  addUndirectedEdge(keyE, keySE, 'scenic');
  addUndirectedEdge(keySE, keySW, 'scenic');
  addUndirectedEdge(keySW, keyW, 'scenic');
  addUndirectedEdge(keyW, keyNW, 'scenic');

  // Starlight Key Resort Island Loop
  const stNW = addNode(254, -430, false, 'starlight-key');
  const stN = addNode(326, -430, false, 'starlight-key');
  const stNE = addNode(398, -430, false, 'starlight-key');
  const stE = addNode(398, -380, false, 'starlight-key');
  const stSE = addNode(398, -338, false, 'starlight-key');
  const stS = addNode(338, -338, false, 'starlight-key');
  const stSW = addNode(254, -338, false, 'starlight-key');
  const stW = addNode(254, -380, false, 'starlight-key');
  addUndirectedEdge(stNW, stN, 'scenic');
  addUndirectedEdge(stN, stNE, 'scenic');
  addUndirectedEdge(stNE, stE, 'scenic');
  addUndirectedEdge(stE, stSE, 'scenic');
  addUndirectedEdge(stSE, stS, 'scenic');
  addUndirectedEdge(stS, stSW, 'scenic');
  addUndirectedEdge(stSW, stW, 'scenic');
  addUndirectedEdge(stW, stNW, 'scenic');

  // Emerald Cay Casino Island Loop
  const emNW = addNode(464, -246, false, 'emerald-cay');
  const emN = addNode(534, -246, false, 'emerald-cay');
  const emNE = addNode(604, -246, false, 'emerald-cay');
  const emE = addNode(604, -200, false, 'emerald-cay');
  const emSE = addNode(604, -154, false, 'emerald-cay');
  const emSW = addNode(464, -154, false, 'emerald-cay');
  const emW = addNode(464, -200, false, 'emerald-cay');
  addUndirectedEdge(emNW, emN, 'scenic');
  addUndirectedEdge(emN, emNE, 'scenic');
  addUndirectedEdge(emNE, emE, 'scenic');
  addUndirectedEdge(emE, emSE, 'scenic');
  addUndirectedEdge(emSE, emSW, 'scenic');
  addUndirectedEdge(emSW, emW, 'scenic');
  addUndirectedEdge(emW, emNW, 'scenic');

  // Pelican Reef Lighthouse Cay Loop
  const pelNW = addNode(464, -430, false, 'pelican-cay');
  const pelN = addNode(534, -430, false, 'pelican-cay');
  const pelNE = addNode(604, -430, false, 'pelican-cay');
  const pelE = addNode(604, -380, false, 'pelican-cay');
  const pelSE = addNode(604, -338, false, 'pelican-cay');
  const pelS = addNode(534, -338, false, 'pelican-cay');
  const pelSW = addNode(464, -338, false, 'pelican-cay');
  const pelW = addNode(464, -380, false, 'pelican-cay');
  addUndirectedEdge(pelNW, pelN, 'scenic');
  addUndirectedEdge(pelN, pelNE, 'scenic');
  addUndirectedEdge(pelNE, pelE, 'scenic');
  addUndirectedEdge(pelE, pelSE, 'scenic');
  addUndirectedEdge(pelSE, pelS, 'scenic');
  addUndirectedEdge(pelS, pelSW, 'scenic');
  addUndirectedEdge(pelSW, pelW, 'scenic');
  addUndirectedEdge(pelW, pelNW, 'scenic');

  // Seawall promenade along North Bay (connects the two mainland causeways
  // to the Boardwalk at the north end)
  const seawall = walkChain(
    [
      { x: 155, z: -191 },
      { x: 155, z: -230 },
      { x: 155, z: -300 },
      { x: 155, z: -371 },
    ],
    'city',
  );
  addUndirectedEdge(seawall[0], bwWestIds[0], 'scenic');

  // Causeway walkways on the bridge shoulders (mid-deck nodes stay dry via
  // the bridge decks; the chain represents the deck walk)
  const causewayKey = walkChain(
    [
      { x: 200, z: -191.3 },
      { x: 249, z: -191.3 },
    ],
    'key-sol',
  );
  addUndirectedEdge(seawall[0], causewayKey[0], 'scenic');
  addUndirectedEdge(causewayKey[causewayKey.length - 1], keyW, 'scenic');
  const causewayStar = walkChain(
    [
      { x: 200, z: -371.3 },
      { x: 249, z: -371.3 },
    ],
    'starlight-key',
  );
  addUndirectedEdge(seawall[3], causewayStar[0], 'scenic');
  addUndirectedEdge(causewayStar[causewayStar.length - 1], stW, 'scenic');
  const causewayEmerald = walkChain([{ x: 403, z: -191.3 }], 'emerald-cay');
  addUndirectedEdge(keyE, causewayEmerald[0], 'scenic');
  addUndirectedEdge(causewayEmerald[0], emW, 'scenic');
  const causewayPelican = walkChain([{ x: 430, z: -371.3 }], 'pelican-cay');
  addUndirectedEdge(stE, causewayPelican[0], 'scenic');
  addUndirectedEdge(causewayPelican[0], pelW, 'scenic');
  const linkKeyStar = walkChain(
    [
      { x: 345.5, z: -312 },
      { x: 345.5, z: -272 },
    ],
    'key-sol',
  );
  addUndirectedEdge(stS, linkKeyStar[0], 'scenic');
  addUndirectedEdge(linkKeyStar[linkKeyStar.length - 1], keyN, 'scenic');
  const linkEmeraldPelican = walkChain(
    [
      { x: 541.5, z: -312 },
      { x: 541.5, z: -272 },
    ],
    'emerald-cay',
  );
  addUndirectedEdge(pelS, linkEmeraldPelican[0], 'scenic');
  addUndirectedEdge(linkEmeraldPelican[linkEmeraldPelican.length - 1], emN, 'scenic');

  // 10. Smart-Object POIs for realistic pedestrian pausing (storefronts, cafés, benches, ocean overlooks)
  const storefrontPois: SidewalkPoi[] = [
    { x: 127.6, z: -62.0, lookX: 124.0, lookZ: -62.0, kind: 'storefront' }, // Hotel Solaire
    { x: -6.8, z: -48.4, lookX: -1.8, lookZ: -48.4, kind: 'storefront' }, // Club Neon
    { x: -277.6, z: 8.4, lookX: -272.9, lookZ: 8.4, kind: 'storefront' }, // Café Habana
    { x: -187.8, z: -228.4, lookX: -183.6, lookZ: -228.4, kind: 'storefront' }, // Wynwood Gallery
  ];
  for (const sp of storefrontPois) {
    if (!isDeepWater(sp.x, sp.z)) pois.push(sp);
  }
  if (blueprint) {
    for (const sc of blueprint.sidewalkCafes) {
      // Pause politely 1.5m west of café table looking toward the café
      pois.push({ x: sc.x - 1.5, z: sc.z, lookX: sc.x, lookZ: sc.z, kind: 'cafe' });
    }
    for (const bc of blueprint.benches) {
      const fx = Math.sin(bc.yaw);
      const fz = Math.cos(bc.yaw);
      pois.push({ x: bc.x + fx * 1.4, z: bc.z + fz * 1.4, lookX: bc.x, lookZ: bc.z, kind: 'bench' });
    }
  }
  // Boardwalk & Marina ocean overlooks
  for (const oz of [-130, -40, 50, 120]) {
    pois.push({ x: 162.5, z: oz, lookX: 195, lookZ: oz, kind: 'overlook' });
  }
  for (const ox of [-55, 15, 85]) {
    pois.push({ x: ox, z: 176.5, lookX: ox, lookZ: 215, kind: 'overlook' });
  }

  return { nodes, edges, pois };
}
