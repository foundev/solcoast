import * as THREE from 'three';
import type { BuildingStyle } from './types';

export interface FacadeTileMetric {
  tileW: number;
  tileH: number;
}

/** Exact real-world meter dimensions of one 1024x1024 facade texture tile per style (zero UV stretch!). */
export const FACADE_TILE_METRICS: Record<BuildingStyle, FacadeTileMetric> = {
  skyscraper: { tileW: 16.0, tileH: 29.6 }, // 8 floors x 8 bays (~3.7m floor, 2.0m bay)
  'art-deco': { tileW: 16.2, tileH: 14.4 }, // 4 floors x 6 bays (~3.6m floor, 2.7m bay)
  mediterranean: { tileW: 14.4, tileH: 10.8 }, // 3 floors x 4 bays (~3.6m floor, 3.6m bay)
  'resort-tower': { tileW: 16.0, tileH: 21.6 }, // 6 floors x 4 bays (~3.6m floor, 4.0m bay)
  'neon-club': { tileW: 15.2, tileH: 15.2 }, // 4 floors x 4 bays (~3.8m floor, 3.8m bay)
  'warehouse-mural': { tileW: 16.0, tileH: 10.8 }, // 1 full mural bay with brick courses
  villa: { tileW: 7.5, tileH: 7.5 },
  pavilion: { tileW: 6.0, tileH: 6.0 },
  stadium: { tileW: 16.0, tileH: 16.0 },
};

/**
 * Creates a BoxGeometry with exact world-metric UVs on every face (preventing stretched/squashed windows
 * on narrow vs. wide facades) and clean 2-material groups:
 *   - materialIndex 0: vertical walls (+X, -X, +Z, -Z)
 *   - materialIndex 1: horizontal roof & underside (+Y, -Y) — NEVER puts facade windows on rooftops!
 */
export function createMetricBuildingBox(
  w: number,
  h: number,
  d: number,
  tileW: number,
  tileH: number,
  roofTile = 8.0,
): THREE.BoxGeometry {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.attributes.uv;

  // BoxGeometry face order: 0:+X (d x h), 1:-X (d x h), 2:+Y (w x d), 3:-Y (w x d), 4:+Z (w x h), 5:-Z (w x h)
  const faceScales: Array<[number, number, number]> = [
    [d / tileW, h / tileH, 0],
    [d / tileW, h / tileH, 0],
    [w / roofTile, d / roofTile, 1],
    [1, 1, 1],
    [w / tileW, h / tileH, 0],
    [w / tileW, h / tileH, 0],
  ];

  for (let face = 0; face < 6; face++) {
    const [su, sv, matIdx] = faceScales[face];
    const vStart = face * 4;
    for (let k = 0; k < 4; k++) {
      const idx = vStart + k;
      uv.setXY(idx, uv.getX(idx) * su, uv.getY(idx) * sv);
    }
    if (geo.groups[face]) {
      geo.groups[face].materialIndex = matIdx;
    }
  }
  uv.needsUpdate = true;
  return geo;
}

/**
 * Ground-floor storefront podium box with metric horizontal bay repeat and exact 0..1 vertical UV
 * so stone kick-plates sit flush on the sidewalk and upper entablatures align with the 2nd floor!
 */
export function createMetricStorefrontBox(
  w: number,
  h: number,
  d: number,
  bayTileW = 16.0,
): THREE.BoxGeometry {
  return createMetricBuildingBox(w, h, d, bayTileW, h, 8.0);
}

/**
 * Creates a sloped wedge/chamfered skyscraper crown volume (sloping along +Z/-Z or +X/-X)
 * with clean metric UVs and separate roof slope material index.
 */
export function createSlantedCrownGeometry(
  w: number,
  h: number,
  d: number,
  tileW: number,
  tileH: number,
  slopeAlongX = false,
): THREE.BufferGeometry {
  const hw = w * 0.5;
  const hd = d * 0.5;
  // 8 corners: bottom y=0, top y=h on high side, y=h*0.22 on low side
  const hLow = h * 0.22;
  const topY = (xSign: number, zSign: number) => {
    if (slopeAlongX) return xSign > 0 ? h : hLow;
    return zSign > 0 ? h : hLow;
  };

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let vBase = 0;

  const pushQuad = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    e: [number, number, number],
    uSpan: number,
    vSpanA: number,
    vSpanB: number,
  ) => {
    positions.push(...a, ...b, ...c, ...e);
    uvs.push(0, 0, uSpan, 0, uSpan, vSpanB, 0, vSpanA);
    indices.push(vBase, vBase + 1, vBase + 2, vBase, vBase + 2, vBase + 3);
    vBase += 4;
  };

  // +Z face
  pushQuad([-hw, 0, hd], [hw, 0, hd], [hw, topY(1, 1), hd], [-hw, topY(-1, 1), hd], w / tileW, topY(-1, 1) / tileH, topY(1, 1) / tileH);
  // -Z face
  pushQuad([hw, 0, -hd], [-hw, 0, -hd], [-hw, topY(-1, -1), -hd], [hw, topY(1, -1), -hd], w / tileW, topY(1, -1) / tileH, topY(-1, -1) / tileH);
  // +X face
  pushQuad([hw, 0, hd], [hw, 0, -hd], [hw, topY(1, -1), -hd], [hw, topY(1, 1), hd], d / tileW, topY(1, 1) / tileH, topY(1, -1) / tileH);
  // -X face
  pushQuad([-hw, 0, -hd], [-hw, 0, hd], [-hw, topY(-1, 1), hd], [-hw, topY(-1, -1), -hd], d / tileW, topY(-1, -1) / tileH, topY(-1, 1) / tileH);

  const wallIndexCount = indices.length;

  // Slanted roof face
  pushQuad(
    [-hw, topY(-1, 1), hd],
    [hw, topY(1, 1), hd],
    [hw, topY(1, -1), -hd],
    [-hw, topY(-1, -1), -hd],
    w / 8,
    d / 8,
    d / 8,
  );
  const roofIndexCount = indices.length - wallIndexCount;

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.addGroup(0, wallIndexCount, 0);
  geo.addGroup(wallIndexCount, roofIndexCount, 1);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds an authentic overhanging 4-slope Spanish Mediterranean hipped roof with a horizontal ridge
 * along the longer building axis and true slope-aligned UVs so barrel clay tiles flow cleanly down every pitch!
 */
export function createHippedTileRoofGeometry(
  w: number,
  d: number,
  roofH: number,
  overhang = 0.85,
  tileMeters = 4.2,
): THREE.BufferGeometry {
  const ew = w + overhang * 2;
  const ed = d + overhang * 2;
  const hw = ew * 0.5;
  const hd = ed * 0.5;

  // Horizontal ridge along the longer dimension
  const ridgeAlongX = ew >= ed;
  const halfRidge = Math.max(0.25, Math.abs(ew - ed) * 0.42);
  const rA: [number, number, number] = ridgeAlongX ? [-halfRidge, roofH, 0] : [0, roofH, -halfRidge];
  const rB: [number, number, number] = ridgeAlongX ? [halfRidge, roofH, 0] : [0, roofH, halfRidge];

  const fl: [number, number, number] = [-hw, 0, hd]; // SW
  const fr: [number, number, number] = [hw, 0, hd]; // SE
  const br: [number, number, number] = [hw, 0, -hd]; // NE
  const bl: [number, number, number] = [-hw, 0, -hd]; // NW

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let vBase = 0;

  const pushTri = (
    p0: [number, number, number],
    p1: [number, number, number],
    p2: [number, number, number],
    baseSpan: number,
    slopeLen: number,
  ) => {
    positions.push(...p0, ...p1, ...p2);
    uvs.push(0, 0, baseSpan / tileMeters, 0, (baseSpan * 0.5) / tileMeters, slopeLen / tileMeters);
    indices.push(vBase, vBase + 1, vBase + 2);
    vBase += 3;
  };

  const pushTrap = (
    p0: [number, number, number],
    p1: [number, number, number],
    top1: [number, number, number],
    top0: [number, number, number],
    baseSpan: number,
    topSpan: number,
    slopeLen: number,
  ) => {
    const pad = (baseSpan - topSpan) * 0.5;
    positions.push(...p0, ...p1, ...top1, ...top0);
    uvs.push(
      0,
      0,
      baseSpan / tileMeters,
      0,
      (baseSpan - pad) / tileMeters,
      slopeLen / tileMeters,
      pad / tileMeters,
      slopeLen / tileMeters,
    );
    indices.push(vBase, vBase + 1, vBase + 2, vBase, vBase + 2, vBase + 3);
    vBase += 4;
  };

  if (ridgeAlongX) {
    const slopeZ = Math.hypot(hd, roofH);
    const slopeX = Math.hypot(hw - halfRidge, roofH);
    pushTrap(fl, fr, rB, rA, ew, halfRidge * 2, slopeZ); // South slope (+Z)
    pushTrap(br, bl, rA, rB, ew, halfRidge * 2, slopeZ); // North slope (-Z)
    pushTri(fr, br, rB, ed, slopeX); // East hip (+X)
    pushTri(bl, fl, rA, ed, slopeX); // West hip (-X)
  } else {
    const slopeX = Math.hypot(hw, roofH);
    const slopeZ = Math.hypot(hd - halfRidge, roofH);
    pushTrap(fr, br, rA, rB, ed, halfRidge * 2, slopeX); // East slope (+X)
    pushTrap(bl, fl, rB, rA, ed, halfRidge * 2, slopeX); // West slope (-X)
    pushTri(fl, fr, rB, ew, slopeZ); // South hip (+Z)
    pushTri(br, bl, rA, ew, slopeZ); // North hip (-Z)
  }

  // Add dark shaded soffit underside plane so eaves never look paper-thin from street level!
  positions.push(...fl, ...bl, ...br, ...fr);
  uvs.push(0, 0, 0, 1, 1, 1, 1, 0);
  indices.push(vBase, vBase + 1, vBase + 2, vBase, vBase + 2, vBase + 3);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function addBox(
  list: THREE.BufferGeometry[],
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
): void {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  list.push(g);
}

/**
 * Builds 4 thin hollow perimeter railing/parapet panels (N, S, E, W) with NO top/bottom solid box lids!
 * Eliminates alpha-sorting corruption and floating solid glass blocks on balconies & terraces.
 */
export function pushHollowPerimeterRailing(
  list: THREE.BufferGeometry[],
  w: number,
  d: number,
  h: number,
  thick: number,
  centerY: number,
  offsetX = 0,
  offsetZ = 0,
): void {
  const hw = w * 0.5;
  const hd = d * 0.5;
  const innerD = Math.max(0.1, d - thick * 2);
  addBox(list, w, h, thick, offsetX, centerY, offsetZ + hd - thick * 0.5);
  addBox(list, w, h, thick, offsetX, centerY, offsetZ - hd + thick * 0.5);
  addBox(list, thick, h, innerD, offsetX + hw - thick * 0.5, centerY, offsetZ);
  addBox(list, thick, h, innerD, offsetX - hw + thick * 0.5, centerY, offsetZ);
}

/**
 * Adds grounded architectural ground-floor 3D relief hugging the building facade:
 * - Corner & bay structural pilasters anchored deep below y = 0 (so they NEVER float on sloped hills!)
 * - Clean stone/concrete cornice belt separating the ground floor from the upper shaft
 * Stays tightly within the building collider margin (no floating head-height patios or awnings!).
 */
export function appendStreetLevelStorefrontDetails(
  w: number,
  d: number,
  lobbyH: number,
  trimGeos: THREE.BufferGeometry[],
  darkMetalGeos: THREE.BufferGeometry[],
  _canopyGeos: THREE.BufferGeometry[],
  _includeAwning = false,
): void {
  const hw = w * 0.5;
  const hd = d * 0.5;

  // Ground-to-upper architectural cornice belt ledge (tight 0.24m architectural relief)
  addBox(trimGeos, w + 0.48, 0.34, d + 0.48, 0, lobbyH + 0.04, 0);
  addBox(darkMetalGeos, w + 0.52, 0.08, d + 0.52, 0, lobbyH + 0.23, 0);

  // Structural corner piers + bay pilasters anchored down to y = -3.6m so sloped hills NEVER expose floating bases!
  const anchorDepth = 3.6;
  const colH = lobbyH + anchorDepth;
  const colCenterY = (lobbyH - anchorDepth) * 0.5;

  const xCols = Math.max(2, Math.round(w / 5.2));
  for (let i = 0; i <= xCols; i++) {
    const px = -hw + (w * i) / xCols;
    const isCorner = i === 0 || i === xCols;
    const pw = isCorner ? 0.54 : 0.34;
    const pd = isCorner ? 0.54 : 0.24;
    addBox(trimGeos, pw, colH, pd, px, colCenterY, hd + 0.03);
    addBox(trimGeos, pw, colH, pd, px, colCenterY, -hd - 0.03);
  }
  const zCols = Math.max(2, Math.round(d / 5.2));
  for (let i = 1; i < zCols; i++) {
    const pz = -hd + (d * i) / zCols;
    addBox(trimGeos, 0.24, colH, 0.34, hw + 0.03, colCenterY, pz);
    addBox(trimGeos, 0.24, colH, 0.34, -hw - 0.03, colCenterY, pz);
  }
}

/**
 * Adds realistic rooftop architecture onto any flat roof:
 * - 4-sided raised parapet wall + overhanging coping cap (no paper-sharp box edges!)
 * - Concrete elevator bulkhead penthouse + access door frame
 * - Louvered HVAC chiller boxes + dark recessed rooftop fan housings
 */
export function appendRooftopParapetAndMechanicals(
  w: number,
  d: number,
  roofY: number,
  seed: number,
  parapetGeos: THREE.BufferGeometry[],
  hvacGeos: THREE.BufferGeometry[],
  darkMetalGeos: THREE.BufferGeometry[],
  opts?: { parapetH?: number; includeBulkhead?: boolean; includeUnits?: boolean },
): void {
  const parapetH = opts?.parapetH ?? 0.85;
  const thick = 0.42;
  const hw = w * 0.5;
  const hd = d * 0.5;

  // 4-sided raised perimeter parapet wall
  addBox(parapetGeos, w, parapetH, thick, 0, roofY + parapetH * 0.5, hd - thick * 0.5);
  addBox(parapetGeos, w, parapetH, thick, 0, roofY + parapetH * 0.5, -hd + thick * 0.5);
  addBox(parapetGeos, thick, parapetH, Math.max(0.2, d - thick * 2), hw - thick * 0.5, roofY + parapetH * 0.5, 0);
  addBox(parapetGeos, thick, parapetH, Math.max(0.2, d - thick * 2), -hw + thick * 0.5, roofY + parapetH * 0.5, 0);

  // Subtle dark metal coping cap along top of parapet
  addBox(darkMetalGeos, w + 0.12, 0.1, thick + 0.12, 0, roofY + parapetH + 0.05, hd - thick * 0.5);
  addBox(darkMetalGeos, w + 0.12, 0.1, thick + 0.12, 0, roofY + parapetH + 0.05, -hd + thick * 0.5);
  addBox(darkMetalGeos, thick + 0.12, 0.1, d + 0.12, hw - thick * 0.5, roofY + parapetH + 0.05, 0);
  addBox(darkMetalGeos, thick + 0.12, 0.1, d + 0.12, -hw + thick * 0.5, roofY + parapetH + 0.05, 0);

  if (w < 8 || d < 8) return;

  // Concrete elevator / stair bulkhead penthouse
  if (opts?.includeBulkhead !== false && w >= 11 && d >= 11) {
    const bhW = Math.min(w * 0.28, 5.2);
    const bhD = Math.min(d * 0.28, 4.6);
    const bhH = 2.6 + (seed % 3) * 0.45;
    const ox = ((seed % 2) === 0 ? -1 : 1) * (w * 0.16);
    const oz = (((seed >> 1) % 2) === 0 ? -1 : 1) * (d * 0.16);
    addBox(parapetGeos, bhW, bhH, bhD, ox, roofY + bhH * 0.5, oz);
    addBox(darkMetalGeos, bhW + 0.24, 0.14, bhD + 0.24, ox, roofY + bhH + 0.07, oz);
    // Access door recess on bulkhead face
    addBox(darkMetalGeos, 1.05, 2.05, 0.14, ox, roofY + 1.05, oz + bhD * 0.5 + 0.04);
  }

  // Commercial HVAC rooftop chiller units with dark top fan grilles
  if (opts?.includeUnits !== false) {
    const unitCount = w * d > 360 ? 3 : 2;
    for (let u = 0; u < unitCount; u++) {
      const uw = 2.1 + ((seed + u * 3) % 3) * 0.45;
      const ud = 1.6 + ((seed + u * 5) % 2) * 0.5;
      const uh = 1.15 + ((seed + u) % 2) * 0.35;
      const ux = ((u % 2 === 0 ? 1 : -1) * w * 0.22) + (u === 2 ? -w * 0.12 : 0);
      const uz = ((u < 2 ? -1 : 1) * d * 0.22);
      if (Math.abs(ux) + uw * 0.5 > hw - 1.1 || Math.abs(uz) + ud * 0.5 > hd - 1.1) continue;
      // Steel curb + chiller cabinet + dark top fan shroud
      addBox(hvacGeos, uw, uh, ud, ux, roofY + uh * 0.5, uz);
      addBox(darkMetalGeos, uw * 0.68, 0.16, ud * 0.68, ux, roofY + uh + 0.08, uz);
    }
  }
}
