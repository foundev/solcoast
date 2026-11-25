/**
 * Sol Coast — Modular 3D Architectural Building Kit GLB Generator (Option A)
 *
 * Generates 14 bespoke, high-detail architectural GLB archetypes into `public/assets/buildings/`
 * with REAL 3D recessed window cavities, mullions, sills, eyebrows, arched Mediterranean arcades,
 * cantilevered modernist villas, slanted/stepped Miami skyscrapers, sculpted wave-balcony condos,
 * brick Wynwood galleries, rooftop parapets/HVAC, and deep below-grade hillside foundations.
 *
 * Every GLB uses semantic PBR material names (`PBR_Plaster_Wall`, `PBR_Concrete_Base`,
 * `PBR_Brick_Wall`, `PBR_Terracotta_Roof`, `PBR_Marble_Trim`, `PBR_Wood_Cedar`,
 * `Glass_Window_Lit`, `Glass_Window_Dark`, `Glass_Storefront`, `Glass_Balcony`,
 * `Metal_Dark`, `Metal_Hvac`, `Roof_Membrane`, `Neon_Accent`) so Sol Coast automatically
 * binds real Poly Haven photographic normal/roughness/diffuse maps + per-lot color tints
 * and live day/night emissive lighting at runtime.
 *
 * Run:
 *   node scripts/generate-building-kit.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, '..', 'public', 'assets', 'buildings');
fs.mkdirSync(OUT_DIR, { recursive: true });

// ─── Semantic Material Presets (bound to Poly Haven PBR maps at runtime) ─────────
const MATERIAL_DEFS = {
  PBR_Plaster_Wall: { baseColor: [0.92, 0.90, 0.87, 1], metallic: 0.03, roughness: 0.82 },
  PBR_Plaster_Trim: { baseColor: [0.95, 0.93, 0.89, 1], metallic: 0.03, roughness: 0.72 },
  PBR_Accent_Trim: { baseColor: [0.80, 0.52, 0.56, 1], metallic: 0.08, roughness: 0.62 },
  PBR_Concrete_Base: { baseColor: [0.62, 0.63, 0.65, 1], metallic: 0.06, roughness: 0.86 },
  PBR_Concrete_Dark: { baseColor: [0.22, 0.23, 0.28, 1], metallic: 0.14, roughness: 0.76 },
  PBR_Brick_Wall: { baseColor: [0.68, 0.44, 0.36, 1], metallic: 0.04, roughness: 0.86 },
  PBR_Terracotta_Roof: { baseColor: [0.76, 0.36, 0.22, 1], metallic: 0.04, roughness: 0.78 },
  PBR_Marble_Trim: { baseColor: [0.93, 0.91, 0.86, 1], metallic: 0.06, roughness: 0.45 },
  PBR_Wood_Cedar: { baseColor: [0.56, 0.36, 0.21, 1], metallic: 0.04, roughness: 0.72 },
  Roof_Membrane: { baseColor: [0.36, 0.37, 0.39, 1], metallic: 0.05, roughness: 0.90 },
  Metal_Dark: { baseColor: [0.15, 0.17, 0.22, 1], metallic: 0.68, roughness: 0.34 },
  Metal_Hvac: { baseColor: [0.50, 0.53, 0.58, 1], metallic: 0.38, roughness: 0.68 },
  Glass_Window_Dark: { baseColor: [0.12, 0.23, 0.33, 1], metallic: 0.42, roughness: 0.07 },
  Glass_Window_Lit: {
    baseColor: [0.34, 0.44, 0.52, 1],
    metallic: 0.25,
    roughness: 0.08,
    emissive: [1.0, 0.84, 0.58],
  },
  Glass_Window_CoolLit: {
    baseColor: [0.32, 0.46, 0.56, 1],
    metallic: 0.28,
    roughness: 0.08,
    emissive: [0.76, 0.92, 1.0],
  },
  Glass_Storefront: {
    baseColor: [0.18, 0.27, 0.36, 1],
    metallic: 0.32,
    roughness: 0.06,
    emissive: [0.96, 0.80, 0.54],
  },
  Glass_Balcony: {
    baseColor: [0.36, 0.62, 0.74, 0.58],
    metallic: 0.22,
    roughness: 0.08,
    alphaMode: 'BLEND',
  },
  Pool_Water: {
    baseColor: [0.12, 0.82, 0.90, 1],
    metallic: 0.05,
    roughness: 0.08,
    emissive: [0.04, 0.38, 0.46],
  },
  Neon_Accent: {
    baseColor: [0.95, 0.42, 0.70, 1],
    metallic: 0.1,
    roughness: 0.2,
    emissive: [0.95, 0.42, 0.70],
  },
};

function hash2(a, b) {
  const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

/** Ensures geometry is indexed with clean Float32 position, normal, and metric UV attributes. */
function normalizeGeo(raw) {
  const g = raw.clone();
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) {
    const count = g.attributes.position.count;
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2));
  }
  if (!g.index) {
    const count = g.attributes.position.count;
    const idx = count > 65535 ? new Uint32Array(count) : new Uint16Array(count);
    for (let i = 0; i < count; i++) idx[i] = i;
    g.setIndex(new THREE.BufferAttribute(idx, 1));
  }
  // Delete extra attributes if any so mergeGeometries never fails
  for (const attr of Object.keys(g.attributes)) {
    if (attr !== 'position' && attr !== 'normal' && attr !== 'uv') {
      g.deleteAttribute(attr);
    }
  }
  return g;
}

/** Creates an outward-facing single quad (4 verts, 2 tris) with world-metric UVs. */
function metricQuad(sw, sh, axis, sign, tileMeters = 2.0) {
  const g = new THREE.PlaneGeometry(sw, sh);
  const uv = g.attributes.uv;
  const su = sw / tileMeters;
  const sv = sh / tileMeters;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  }
  if (axis === 'z') {
    if (sign < 0) g.rotateY(Math.PI);
  } else {
    g.rotateY(sign > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
  }
  return normalizeGeo(g);
}

/** Creates a BoxGeometry with world-metric UVs (1 UV unit = `tileMeters` meters) so PBR textures NEVER stretch! */
function metricBox(w, h, d, tileMeters = 4.0) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  const scales = [
    [d / tileMeters, h / tileMeters], // +X
    [d / tileMeters, h / tileMeters], // -X
    [w / tileMeters, d / tileMeters], // +Y
    [w / tileMeters, d / tileMeters], // -Y
    [w / tileMeters, h / tileMeters], // +Z
    [w / tileMeters, h / tileMeters], // -Z
  ];
  for (let f = 0; f < 6; f++) {
    const [su, sv] = scales[f];
    for (let k = 0; k < 4; k++) {
      const i = f * 4 + k;
      uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
    }
  }
  return normalizeGeo(g);
}

class BuildingBuilder {
  constructor(name, footprintW, footprintH, footprintD) {
    this.name = name;
    this.footprintW = footprintW;
    this.footprintH = footprintH;
    this.footprintD = footprintD;
    this.buckets = new Map();
  }

  push(matName, geo) {
    if (!MATERIAL_DEFS[matName]) throw new Error(`Unknown semantic material: ${matName}`);
    let list = this.buckets.get(matName);
    if (!list) {
      list = [];
      this.buckets.set(matName, list);
    }
    list.push(normalizeGeo(geo));
  }

  box(matName, w, h, d, x, y, z, rotX = 0, rotY = 0, rotZ = 0, tileMeters = 4.0) {
    if (w <= 0.005 || h <= 0.005 || d <= 0.005) return;
    const g = metricBox(w, h, d, tileMeters);
    if (rotX) g.rotateX(rotX);
    if (rotY) g.rotateY(rotY);
    if (rotZ) g.rotateZ(rotZ);
    g.translate(x, y, z);
    this.push(matName, g);
  }

  quad(matName, sw, sh, axis, sign, x, y, z, tileMeters = 2.0) {
    if (sw <= 0.005 || sh <= 0.005) return;
    const g = metricQuad(sw, sh, axis, sign, tileMeters);
    g.translate(x, y, z);
    this.push(matName, g);
  }

  cyl(matName, rTop, rBot, h, segs, x, y, z, rotX = 0, rotZ = 0) {
    const g = new THREE.CylinderGeometry(rTop, rBot, h, segs);
    if (rotX) g.rotateX(rotX);
    if (rotZ) g.rotateZ(rotZ);
    g.translate(x, y, z);
    this.push(matName, g);
  }

  /** 4 thin hollow perimeter railing/parapet walls (NO top/bottom solid glass lids!). */
  hollowPerimeter(matName, w, d, h, thick, centerY, ox = 0, oz = 0) {
    const hw = w * 0.5;
    const hd = d * 0.5;
    const innerD = Math.max(0.05, d - thick * 2);
    this.box(matName, w, h, thick, ox, centerY, oz + hd - thick * 0.5);
    this.box(matName, w, h, thick, ox, centerY, oz - hd + thick * 0.5);
    this.box(matName, thick, h, innerD, ox + hw - thick * 0.5, centerY, oz);
    this.box(matName, thick, h, innerD, ox - hw + thick * 0.5, centerY, oz);
  }

  /** Deep below-grade concrete foundation plinth so sloped Sunset Hills / Coconut Grove buildings NEVER float! */
  foundation(w, d, depth = 4.5, matName = 'PBR_Concrete_Base') {
    this.box(matName, w + 0.04, depth, d + 0.04, 0, -depth * 0.5 + 0.04, 0, 0, 0, 0, 4.5);
  }

  /**
   * Builds a true 3D perforated architectural wall band on all 4 facades with:
   * - Solid spandrel wall below sills + solid lintel header above windows + solid vertical piers between bays
   * - Physically recessed glass cavity (`recess` meters deep!) with varied lit/unlit rooms
   * - Extruded 3D mullions, projecting sills, and optional lintel hoods / Juliet iron railings!
   */
  recessedWindowBand(w, d, yBase, storyH, opts) {
    const {
      wallMat = 'PBR_Plaster_Wall',
      trimMat = 'PBR_Plaster_Trim',
      frameMat = 'Metal_Dark',
      baySpan = 3.2,
      winRatioW = 0.58,
      sillFrac = 0.24,
      headFrac = 0.16,
      recess = 0.34,
      mullionV = 1,
      mullionH = 0,
      litChance = 0.42,
      coolLitRatio = 0.25,
      sillOut = 0.08,
      eyebrowOut = 0.0,
      julietRail = false,
      innerFrames = true,
      seed = 1,
      centerX = 0,
      centerZ = 0,
    } = opts;

    const sillH = storyH * sillFrac;
    const headH = storyH * headFrac;
    const winH = Math.max(0.5, storyH - sillH - headH);
    const hw = w * 0.5;
    const hd = d * 0.5;

    // Inner solid structural core behind recessed glass cavities (guarantees zero light leaks!)
    const coreW = Math.max(0.5, w - recess * 2 - 0.12);
    const coreD = Math.max(0.5, d - recess * 2 - 0.12);
    this.box('PBR_Concrete_Dark', coreW, storyH - 0.04, coreD, centerX, yBase + storyH * 0.5, centerZ);

    // Helper builds one facade side in local (u across wall, y up, out normal)
    const buildSide = (axis, sign, spanLen, halfNormal) => {
      const nBays = Math.max(2, Math.round(spanLen / baySpan));
      const actualBay = spanLen / nBays;
      const winW = actualBay * winRatioW;
      const pierW = actualBay - winW;
      const wallThick = recess + 0.08;

      const place = (mat, lu, ly, lOut, sw, sh, sd, tile = 4.0) => {
        if (axis === 'z') {
          this.box(mat, sw, sh, sd, centerX + lu, ly, centerZ + sign * (halfNormal + lOut), 0, 0, 0, tile);
        } else {
          this.box(mat, sd, sh, sw, centerX + sign * (halfNormal + lOut), ly, centerZ + lu, 0, 0, 0, tile);
        }
      };

      const placeQuad = (mat, lu, ly, lOut, sw, sh, tile = 2.0) => {
        if (axis === 'z') {
          this.quad(mat, sw, sh, 'z', sign, centerX + lu, ly, centerZ + sign * (halfNormal + lOut), tile);
        } else {
          this.quad(mat, sw, sh, 'x', sign, centerX + sign * (halfNormal + lOut), ly, centerZ + lu, tile);
        }
      };

      // Continuous spandrel below windows & lintel header above windows (outer wall flush!)
      place(wallMat, 0, yBase + sillH * 0.5, -wallThick * 0.5, spanLen, sillH, wallThick);
      place(wallMat, 0, yBase + storyH - headH * 0.5, -wallThick * 0.5, spanLen, headH, wallThick);

      // Continuous projecting stone sill ledge & optional Art Deco eyebrow across the entire facade band!
      if (sillOut > 0) {
        place(trimMat, 0, yBase + sillH - 0.04, sillOut * 0.5 - 0.04, spanLen + 0.08, 0.12, sillOut + 0.14);
      }
      if (eyebrowOut > 0) {
        place(trimMat, 0, yBase + sillH + winH + 0.08, eyebrowOut * 0.5 - 0.02, spanLen + 0.16, 0.12, eyebrowOut + 0.12);
      }

      // Vertical masonry piers separating every recessed window bay
      for (let i = 0; i <= nBays; i++) {
        const isEnd = i === 0 || i === nBays;
        const pw = isEnd ? pierW * 0.55 : pierW;
        const lu =
          i === 0
            ? -spanLen * 0.5 + pw * 0.5
            : i === nBays
              ? spanLen * 0.5 - pw * 0.5
              : -spanLen * 0.5 + i * actualBay;
        place(wallMat, lu, yBase + sillH + winH * 0.5, -wallThick * 0.5, pw, winH, wallThick);
      }

      // Recessed window panes + 3D frames + mullions + optional Juliet railings
      for (let b = 0; b < nBays; b++) {
        const lu = -spanLen * 0.5 + (b + 0.5) * actualBay;
        const roomSeed = hash2(seed * 13.7 + b * 3.1 + (axis === 'x' ? 41 : 0) + sign * 7, yBase * 0.91);
        const isLit = roomSeed < litChance;
        const glassMat = isLit
          ? roomSeed < litChance * coolLitRatio
            ? 'Glass_Window_CoolLit'
            : 'Glass_Window_Lit'
          : 'Glass_Window_Dark';

        const wy = yBase + sillH + winH * 0.5;
        // Deeply recessed outward-facing glass quad sitting at `-recess` inside the wall cavity! (2 tris!)
        placeQuad(glassMat, lu, wy, -recess + 0.02, winW + 0.06, winH + 0.06, 2.0);

        // Optional 3D outer window frame surround inside the recess (for low/mid-rise street-close buildings)
        if (innerFrames) {
          const ft = 0.08;
          place(frameMat, lu, yBase + sillH + ft * 0.5, -recess + 0.06, winW, ft, 0.09);
          place(frameMat, lu, yBase + sillH + winH - ft * 0.5, -recess + 0.06, winW, ft, 0.09);
          place(frameMat, lu - winW * 0.5 + ft * 0.5, wy, -recess + 0.06, ft, winH, 0.09);
          place(frameMat, lu + winW * 0.5 - ft * 0.5, wy, -recess + 0.06, ft, winH, 0.09);
        }

        // 3D interior window mullions
        for (let m = 1; m <= mullionV; m++) {
          const mu = lu - winW * 0.5 + (winW * m) / (mullionV + 1);
          place(frameMat, mu, wy, -recess + 0.06, 0.06, winH, 0.08);
        }
        for (let m = 1; m <= mullionH; m++) {
          const my = yBase + sillH + (winH * m) / (mullionH + 1);
          place(frameMat, lu, my, -recess + 0.06, winW, 0.06, 0.08);
        }

        // Optional wrought-iron Juliet balcony rail across lower third of upper-story window
        if (julietRail && yBase >= 3.5) {
          const railY = yBase + sillH + 0.42;
          place(trimMat, lu, yBase + sillH - 0.05, 0.14, winW + 0.24, 0.14, 0.34);
          place(frameMat, lu, railY + 0.36, 0.28, winW + 0.2, 0.06, 0.06);
          const bars = Math.max(3, Math.round(winW / 0.45));
          for (let k = 0; k <= bars; k++) {
            const bu = lu - winW * 0.5 + (winW * k) / bars;
            place(frameMat, bu, railY, 0.28, 0.04, 0.72, 0.04);
          }
        }
      }
    };

    buildSide('z', 1, w, hd);
    buildSide('z', -1, w, hd);
    buildSide('x', 1, d, hw);
    buildSide('x', -1, d, hw);
  }

  /**
   * Builds a grounded, realistic street-level retail/hotel storefront podium (y = 0..lobbyH)
   * with recessed glazing, stone kick-plate dado, double entry frames, and pilasters anchored to y = -4.5m!
   */
  groundStorefront(w, d, lobbyH, opts = {}) {
    const {
      pierMat = 'PBR_Marble_Trim',
      baseMat = 'PBR_Concrete_Base',
      frameMat = 'Metal_Dark',
      baySpan = 4.2,
      recess = 0.36,
      arched = false,
    } = opts;

    const hw = w * 0.5;
    const hd = d * 0.5;
    const anchorDown = 4.5;
    const pierTotalH = lobbyH + anchorDown;
    const pierCenterY = (lobbyH - anchorDown) * 0.5;

    // Recessed warm-lit commercial storefront glass core
    this.box('Glass_Storefront', w - recess * 2, lobbyH - 0.12, d - recess * 2, 0, lobbyH * 0.5, 0, 0, 0, 0, 4.0);
    // Solid stone kick-plate dado hugging the storefront glazing (anchored below grade!)
    this.box(baseMat, w - 0.04, 0.65 + anchorDown, d - 0.04, 0, (0.65 - anchorDown) * 0.5, 0);
    // Upper ground-floor stone entablature lintel fascia
    this.box(pierMat, w + 0.24, 0.42, d + 0.24, 0, lobbyH - 0.12, 0);
    this.box(frameMat, w + 0.28, 0.08, d + 0.28, 0, lobbyH + 0.12, 0);

    const buildSide = (axis, sign, spanLen, halfNormal) => {
      const nBays = Math.max(2, Math.round(spanLen / baySpan));
      const actualBay = spanLen / nBays;
      const place = (mat, lu, ly, lOut, sw, sh, sd) => {
        if (axis === 'z') {
          this.box(mat, sw, sh, sd, lu, ly, sign * (halfNormal + lOut));
        } else {
          this.box(mat, sd, sh, sw, sign * (halfNormal + lOut), ly, lu);
        }
      };

      for (let i = 0; i <= nBays; i++) {
        const isCorner = i === 0 || i === nBays;
        const pw = isCorner ? 0.68 : 0.46;
        const lu =
          i === 0
            ? -spanLen * 0.5 + pw * 0.5
            : i === nBays
              ? spanLen * 0.5 - pw * 0.5
              : -spanLen * 0.5 + i * actualBay;
        // Grounded structural stone pier extending down to y = -4.5m!
        place(pierMat, lu, pierCenterY, -0.06, pw, pierTotalH, recess + 0.2);
      }

      for (let b = 0; b < nBays; b++) {
        const lu = -spanLen * 0.5 + (b + 0.5) * actualBay;
        const openW = actualBay - 0.48;
        // Storefront transom bar & vertical aluminum mullions
        place(frameMat, lu, lobbyH - 0.95, -recess + 0.06, openW, 0.1, 0.12);
        place(frameMat, lu, lobbyH * 0.5, -recess + 0.06, 0.08, lobbyH - 0.4, 0.1);

        // True 3D semicircular Spanish arch spandrels for Mediterranean colonnades!
        if (arched) {
          const archR = Math.min(openW * 0.48, 1.45);
          const springY = lobbyH - 0.36 - archR;
          const segs = 6;
          for (let s = 0; s < segs; s++) {
            const a0 = Math.PI - (s / segs) * Math.PI;
            const a1 = Math.PI - ((s + 1) / segs) * Math.PI;
            const uMid = Math.cos((a0 + a1) * 0.5) * archR;
            const uSpan = Math.abs(Math.cos(a1) - Math.cos(a0)) * archR + 0.04;
            const archY = springY + Math.sin((a0 + a1) * 0.5) * archR;
            const spandrelH = Math.max(0.12, lobbyH - 0.3 - archY);
            place(pierMat, lu + uMid, archY + spandrelH * 0.5, -0.06, uSpan, spandrelH, recess + 0.16);
          }
        }
      }
    };

    buildSide('z', 1, w, hd);
    buildSide('z', -1, w, hd);
    buildSide('x', 1, d, hw);
    buildSide('x', -1, d, hw);
  }

  /** Raised 4-sided parapet wall + metal coping + roof membrane + elevator bulkhead + louvered HVAC chillers! */
  rooftopPackage(w, d, roofY, seed, opts = {}) {
    const parapetH = opts.parapetH ?? 0.9;
    const parapetMat = opts.parapetMat ?? 'PBR_Plaster_Trim';
    const thick = 0.42;

    // Flat roof membrane slab
    this.box('Roof_Membrane', w - 0.1, 0.24, d - 0.1, 0, roofY - 0.1, 0, 0, 0, 0, 6.0);
    // 4-sided raised parapet wall + dark metal coping cap
    this.hollowPerimeter(parapetMat, w, d, parapetH, thick, roofY + parapetH * 0.5);
    this.hollowPerimeter('Metal_Dark', w + 0.12, d + 0.12, 0.1, thick + 0.12, roofY + parapetH + 0.05);

    if (opts.bulkhead !== false && w >= 12 && d >= 12) {
      const bhW = Math.min(w * 0.26, 4.8);
      const bhD = Math.min(d * 0.26, 4.4);
      const bhH = 2.6 + (seed % 3) * 0.35;
      const ox = (seed % 2 === 0 ? -1 : 1) * w * 0.18;
      const oz = ((seed >> 1) % 2 === 0 ? -1 : 1) * d * 0.18;
      this.box(parapetMat, bhW, bhH, bhD, ox, roofY + bhH * 0.5, oz);
      this.box('Metal_Dark', bhW + 0.2, 0.14, bhD + 0.2, ox, roofY + bhH + 0.07, oz);
      this.box('Metal_Dark', 1.0, 2.0, 0.12, ox, roofY + 1.0, oz + bhD * 0.5 + 0.04);
    }

    if (opts.hvac !== false && w >= 10 && d >= 10) {
      for (let u = 0; u < 2; u++) {
        const ux = (u === 0 ? 1 : -1) * w * 0.22;
        const uz = (u === 0 ? -1 : 1) * d * 0.22;
        this.box('Metal_Hvac', 2.4, 1.25, 1.8, ux, roofY + 0.62, uz);
        this.box('Metal_Dark', 1.7, 0.16, 1.2, ux, roofY + 1.32, uz);
      }
    }
  }

  /** Overhanging 4-slope Spanish Mediterranean hipped terracotta barrel-tile roof with ridge cap & dark soffit! */
  hippedTileRoof(w, d, baseY, roofH, overhang = 0.85, ox = 0, oz = 0) {
    const ew = w + overhang * 2;
    const ed = d + overhang * 2;
    const hw = ew * 0.5;
    const hd = ed * 0.5;
    const ridgeAlongX = ew >= ed;
    const halfRidge = Math.max(0.25, Math.abs(ew - ed) * 0.42);
    const rA = ridgeAlongX ? [-halfRidge, roofH, 0] : [0, roofH, -halfRidge];
    const rB = ridgeAlongX ? [halfRidge, roofH, 0] : [0, roofH, halfRidge];
    const fl = [-hw, 0, hd];
    const fr = [hw, 0, hd];
    const br = [hw, 0, -hd];
    const bl = [-hw, 0, -hd];

    const pos = [];
    const uvs = [];
    const tileM = 3.6;
    const tri = (a, b, c, span, slope) => {
      pos.push(...a, ...b, ...c);
      uvs.push(0, 0, span / tileM, 0, (span * 0.5) / tileM, slope / tileM);
    };
    const trap = (a, b, t1, t0, baseS, topS, slope) => {
      const pad = (baseS - topS) * 0.5;
      pos.push(...a, ...b, ...t1, ...a, ...t1, ...t0);
      uvs.push(
        0, 0, baseS / tileM, 0, (baseS - pad) / tileM, slope / tileM,
        0, 0, (baseS - pad) / tileM, slope / tileM, pad / tileM, slope / tileM,
      );
    };
    if (ridgeAlongX) {
      const sz = Math.hypot(hd, roofH);
      const sx = Math.hypot(hw - halfRidge, roofH);
      trap(fl, fr, rB, rA, ew, halfRidge * 2, sz);
      trap(br, bl, rA, rB, ew, halfRidge * 2, sz);
      tri(fr, br, rB, ed, sx);
      tri(bl, fl, rA, ed, sx);
    } else {
      const sx = Math.hypot(hw, roofH);
      const sz = Math.hypot(hd - halfRidge, roofH);
      trap(fr, br, rA, rB, ed, halfRidge * 2, sx);
      trap(bl, fl, rB, rA, ed, halfRidge * 2, sx);
      tri(fl, fr, rB, ew, sz);
      tri(br, bl, rA, ew, sz);
    }

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.computeVertexNormals();
    g.translate(ox, baseY, oz);
    this.push('PBR_Terracotta_Roof', g);

    // Solid dark-wood eave soffit underside so overhanging eaves look substantial from street level!
    this.box('PBR_Wood_Cedar', ew - 0.1, 0.16, ed - 0.1, ox, baseY - 0.06, oz);
    // Ridge beam cap
    if (ridgeAlongX) {
      this.box('PBR_Terracotta_Roof', halfRidge * 2 + 0.3, 0.24, 0.32, ox, baseY + roofH, oz);
    } else {
      this.box('PBR_Terracotta_Roof', 0.32, 0.24, halfRidge * 2 + 0.3, ox, baseY + roofH, oz);
    }
  }

  /** Sloped wedge glass crown for Brickell slanted-roof skyscrapers. */
  slantedCrown(w, h, d, baseY) {
    const hw = w * 0.5;
    const hd = d * 0.5;
    const hLow = h * 0.22;
    const ty = (zSign) => (zSign > 0 ? h : hLow);
    const wPos = [];
    const wUv = [];
    const quad = (a, b, c, e, uS, vA, vB) => {
      wPos.push(...a, ...b, ...c, ...a, ...c, ...e);
      wUv.push(0, 0, uS, 0, uS, vB, 0, 0, uS, vB, 0, vA);
    };
    quad([-hw, 0, hd], [hw, 0, hd], [hw, ty(1), hd], [-hw, ty(1), hd], w / 4, ty(1) / 4, ty(1) / 4);
    quad([hw, 0, -hd], [-hw, 0, -hd], [-hw, ty(-1), -hd], [hw, ty(-1), -hd], w / 4, ty(-1) / 4, ty(-1) / 4);
    quad([hw, 0, hd], [hw, 0, -hd], [hw, ty(-1), -hd], [hw, ty(1), hd], d / 4, ty(1) / 4, ty(-1) / 4);
    quad([-hw, 0, -hd], [-hw, 0, hd], [-hw, ty(1), hd], [-hw, ty(-1), -hd], d / 4, ty(-1) / 4, ty(1) / 4);

    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.Float32BufferAttribute(wPos, 3));
    wg.setAttribute('uv', new THREE.Float32BufferAttribute(wUv, 2));
    wg.computeVertexNormals();
    wg.translate(0, baseY, 0);
    this.push('Glass_Window_Dark', wg);

    // Architectural dark steel curtain-wall mullions framing the slanted glass crown
    const nCols = 5;
    for (let i = 0; i <= nCols; i++) {
      const u = -hw + (w * i) / nCols;
      this.box('Metal_Dark', 0.24, ty(1), 0.28, u, baseY + ty(1) * 0.5, hd + 0.04);
      this.box('Metal_Dark', 0.24, ty(-1), 0.28, u, baseY + ty(-1) * 0.5, -hd - 0.04);
    }
    const nSide = 4;
    for (let i = 1; i < nSide; i++) {
      const t = i / nSide;
      const zPos = hd - d * t;
      const colH = h + (hLow - h) * t;
      this.box('Metal_Dark', 0.28, colH, 0.24, hw + 0.04, baseY + colH * 0.5, zPos);
      this.box('Metal_Dark', 0.28, colH, 0.24, -hw - 0.04, baseY + colH * 0.5, zPos);
    }
    // Horizontal crown spandrel band on front tall glass face
    this.box('Metal_Dark', w + 0.16, 0.26, 0.28, 0, baseY + h * 0.5, hd + 0.04);
    // Crisp dark steel fascia along upper front crest
    this.box('Metal_Dark', w + 0.28, 0.34, 0.34, 0, baseY + h - 0.1, hd);

    // Slanted roof membrane cap
    const rPos = [];
    const rUv = [];
    rPos.push(-hw, ty(1), hd, hw, ty(1), hd, hw, ty(-1), -hd, -hw, ty(1), hd, hw, ty(-1), -hd, -hw, ty(-1), -hd);
    rUv.push(0, 0, w / 6, 0, w / 6, d / 6, 0, 0, w / 6, d / 6, 0, d / 6);
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.Float32BufferAttribute(rPos, 3));
    rg.setAttribute('uv', new THREE.Float32BufferAttribute(rUv, 2));
    rg.computeVertexNormals();
    rg.translate(0, baseY, 0);
    this.push('Roof_Membrane', rg);
  }

  /**
   * Validates architectural grounding & collider-envelope invariants, merges by material,
   * and writes a compact spec-compliant glTF 2.0 binary (.glb) file!
   */
  exportGlb(filePath) {
    const mergedMeshes = [];
    const halfW = this.footprintW * 0.5;
    const halfD = this.footprintD * 0.5;
    let minY = Infinity;
    let maxY = -Infinity;
    let maxGroundOutX = 0;
    let maxGroundOutZ = 0;
    let totalTris = 0;

    for (const [matName, list] of this.buckets.entries()) {
      if (list.length === 0) continue;
      const merged = list.length === 1 ? list[0] : mergeGeometries(list, false);
      if (!merged) throw new Error(`mergeGeometries failed for ${this.name}:${matName}`);

      const pos = merged.attributes.position.array;
      const norm = merged.attributes.normal.array;
      for (let i = 0; i < pos.length; i += 3) {
        const vx = pos[i];
        const vy = pos[i + 1];
        const vz = pos[i + 2];
        if (!Number.isFinite(vx) || !Number.isFinite(vy) || !Number.isFinite(vz)) {
          throw new Error(`Non-finite vertex in ${this.name}:${matName}`);
        }
        if (!Number.isFinite(norm[i]) || !Number.isFinite(norm[i + 1]) || !Number.isFinite(norm[i + 2])) {
          throw new Error(`Non-finite normal in ${this.name}:${matName}`);
        }
        if (vy < minY) minY = vy;
        if (vy > maxY) maxY = vy;
        // Strict ground-level footprint invariant: NOTHING at pedestrian/ground height (-0.2..3.3m)
        // may jut out as an uncollided floating patio or awning!
        if (vy >= -0.2 && vy < 3.3) {
          maxGroundOutX = Math.max(maxGroundOutX, Math.abs(vx) - halfW);
          maxGroundOutZ = Math.max(maxGroundOutZ, Math.abs(vz) - halfD);
        }
      }
      totalTris += merged.index ? merged.index.count / 3 : pos.length / 9;
      mergedMeshes.push({ matName, geo: merged });
    }

    if (minY > -3.5) {
      throw new Error(`${this.name}: foundation minY (${minY.toFixed(2)}) must extend <= -3.5m for hillside grounding!`);
    }
    if (maxGroundOutX > 0.35 || maxGroundOutZ > 0.35) {
      throw new Error(
        `${this.name}: ground-level geometry protrudes too far outside footprint (outX=${maxGroundOutX.toFixed(2)}, outZ=${maxGroundOutZ.toFixed(2)})!`,
      );
    }

    const glb = serializeToGlb(this.name, mergedMeshes, {
      nativeWidth: this.footprintW,
      nativeHeight: this.footprintH,
      nativeDepth: this.footprintD,
    });
    fs.writeFileSync(filePath, glb);
    const kb = (glb.byteLength / 1024).toFixed(1);
    console.log(
      `✓ ${path.basename(filePath).padEnd(28)} ${kb.padStart(6)} KB | mats:${String(mergedMeshes.length).padStart(2)} | tris:${String(Math.round(totalTris)).padStart(5)} | base:${this.footprintW}x${this.footprintH}x${this.footprintD}m`,
    );
  }
}

/** Pure-Node spec-compliant glTF 2.0 binary (.glb) serializer. */
function serializeToGlb(rootName, meshes, extras) {
  const binChunks = [];
  let byteOffset = 0;

  const bufferViews = [];
  const accessors = [];
  const materials = [];
  const gltfMeshes = [];
  const nodes = [];

  const appendAligned = (typedArray, target) => {
    const rawBytes = new Uint8Array(typedArray.buffer, typedArray.byteOffset, typedArray.byteLength);
    const pad = (4 - (byteOffset % 4)) % 4;
    if (pad > 0) {
      binChunks.push(new Uint8Array(pad));
      byteOffset += pad;
    }
    const bvIdx = bufferViews.length;
    bufferViews.push({
      buffer: 0,
      byteOffset,
      byteLength: rawBytes.byteLength,
      target,
    });
    binChunks.push(rawBytes);
    byteOffset += rawBytes.byteLength;
    return bvIdx;
  };

  for (let i = 0; i < meshes.length; i++) {
    const { matName, geo } = meshes[i];
    const def = MATERIAL_DEFS[matName];

    const posArr = new Float32Array(geo.attributes.position.array);
    const normArr = new Float32Array(geo.attributes.normal.array);
    const uvArr = new Float32Array(geo.attributes.uv.array);
    const count = posArr.length / 3;
    const rawIdx = geo.index ? geo.index.array : null;
    const useUint32 = count > 65535;
    const idxArr = rawIdx ? (useUint32 ? new Uint32Array(rawIdx) : new Uint16Array(rawIdx)) : null;

    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let k = 0; k < posArr.length; k += 3) {
      if (posArr[k] < minX) minX = posArr[k];
      if (posArr[k + 1] < minY) minY = posArr[k + 1];
      if (posArr[k + 2] < minZ) minZ = posArr[k + 2];
      if (posArr[k] > maxX) maxX = posArr[k];
      if (posArr[k + 1] > maxY) maxY = posArr[k + 1];
      if (posArr[k + 2] > maxZ) maxZ = posArr[k + 2];
    }

    const posBv = appendAligned(posArr, 34962);
    const normBv = appendAligned(normArr, 34962);
    const uvBv = appendAligned(uvArr, 34962);
    const idxBv = idxArr ? appendAligned(idxArr, 34963) : -1;

    const posAcc = accessors.length;
    accessors.push({
      bufferView: posBv,
      componentType: 5126,
      count,
      type: 'VEC3',
      min: [minX, minY, minZ],
      max: [maxX, maxY, maxZ],
    });
    const normAcc = accessors.length;
    accessors.push({ bufferView: normBv, componentType: 5126, count, type: 'VEC3' });
    const uvAcc = accessors.length;
    accessors.push({ bufferView: uvBv, componentType: 5126, count, type: 'VEC2' });
    let idxAcc = -1;
    if (idxArr) {
      idxAcc = accessors.length;
      accessors.push({
        bufferView: idxBv,
        componentType: useUint32 ? 5125 : 5123,
        count: idxArr.length,
        type: 'SCALAR',
      });
    }

    const matJson = {
      name: matName,
      pbrMetallicRoughness: {
        baseColorFactor: def.baseColor,
        metallicFactor: def.metallic,
        roughnessFactor: def.roughness,
      },
      alphaMode: def.alphaMode ?? 'OPAQUE',
    };
    if (def.emissive) matJson.emissiveFactor = def.emissive;
    const matIdx = materials.length;
    materials.push(matJson);

    const primitive = {
      attributes: { POSITION: posAcc, NORMAL: normAcc, TEXCOORD_0: uvAcc },
      material: matIdx,
    };
    if (idxAcc >= 0) primitive.indices = idxAcc;

    const meshIdx = gltfMeshes.length;
    gltfMeshes.push({
      name: `${rootName}_${matName}`,
      primitives: [primitive],
    });
    nodes.push({ name: matName, mesh: meshIdx });
  }

  // Pad binary chunk to 4-byte boundary
  const binPad = (4 - (byteOffset % 4)) % 4;
  if (binPad > 0) {
    binChunks.push(new Uint8Array(binPad));
    byteOffset += binPad;
  }

  const rootNodeIdx = nodes.length;
  nodes.push({
    name: rootName,
    children: Array.from({ length: meshes.length }, (_, idx) => idx),
    extras,
  });

  const gltfJson = {
    asset: { version: '2.0', generator: 'SolCoast BuildingKit Generator' },
    scene: 0,
    scenes: [{ name: rootName, nodes: [rootNodeIdx] }],
    nodes,
    meshes: gltfMeshes,
    materials,
    accessors,
    bufferViews,
    buffers: [{ byteLength: byteOffset }],
  };

  let jsonStr = JSON.stringify(gltfJson);
  const jsonBytesRaw = Buffer.from(jsonStr, 'utf8');
  const jsonPad = (4 - (jsonBytesRaw.byteLength % 4)) % 4;
  const jsonChunkLen = jsonBytesRaw.byteLength + jsonPad;

  const totalLen = 12 + 8 + jsonChunkLen + 8 + byteOffset;
  const out = Buffer.alloc(totalLen);

  // GLB Header: magic 'glTF', version 2, totalLength
  out.writeUInt32LE(0x46546c67, 0);
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(totalLen, 8);

  // JSON chunk header
  out.writeUInt32LE(jsonChunkLen, 12);
  out.writeUInt32LE(0x4e4f534a, 16);
  jsonBytesRaw.copy(out, 20);
  for (let p = 0; p < jsonPad; p++) out[20 + jsonBytesRaw.byteLength + p] = 0x20;

  // BIN chunk header
  const binHeaderOff = 20 + jsonChunkLen;
  out.writeUInt32LE(byteOffset, binHeaderOff);
  out.writeUInt32LE(0x004e4942, binHeaderOff + 4);
  let cursor = binHeaderOff + 8;
  for (const chunk of binChunks) {
    Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength).copy(out, cursor);
    cursor += chunk.byteLength;
  }

  return out;
}

// ─── 14 BESPOKE ARCHITECTURAL BUILDING ARCHETYPES ────────────────────────────────

function buildArtDecoZiggurat() {
  const W = 18, H = 18, D = 18, lobbyH = 3.8;
  const b = new BuildingBuilder('kit_artdeco_ziggurat', W, H, D);
  b.foundation(W, D);
  b.groundStorefront(W, D, lobbyH, { pierMat: 'PBR_Marble_Trim', baySpan: 4.4 });

  // 4 stories of deeply recessed South Beach hotel windows + cream horizontal eyebrow bands
  const storyH = (H - lobbyH) / 4;
  for (let s = 0; s < 4; s++) {
    const y = lobbyH + s * storyH;
    b.recessedWindowBand(W, D, y, storyH, {
      wallMat: 'PBR_Plaster_Wall',
      trimMat: 'PBR_Plaster_Trim',
      baySpan: 3.0,
      winRatioW: 0.56,
      recess: 0.36,
      mullionV: 1,
      mullionH: 1,
      sillOut: 0.1,
      eyebrowOut: 0.34,
      seed: 101 + s * 7,
    });
    if (s > 0) b.box('PBR_Plaster_Trim', W + 0.44, 0.2, D + 0.44, 0, y, 0);
  }

  // Iconic stepped central Ocean Drive ziggurat pediment + triple fluted vertical speed-fins!
  b.box('PBR_Plaster_Trim', W * 0.68, 1.3, D * 0.72, 0, H + 0.65, 0);
  b.box('PBR_Plaster_Wall', W * 0.42, 2.8, D * 0.54, 0, H + 1.9, 0);
  b.box('PBR_Accent_Trim', W * 0.44, 0.24, D * 0.56, 0, H + 3.35, 0);
  for (const off of [-0.9, 0, 0.9]) {
    b.box('PBR_Plaster_Trim', 0.24, H - lobbyH + 2.6, 0.28, off, lobbyH + (H - lobbyH + 2.6) * 0.5, D * 0.5 + 0.1);
    b.box('PBR_Plaster_Trim', 0.24, H - lobbyH + 2.6, 0.28, off, lobbyH + (H - lobbyH + 2.6) * 0.5, -D * 0.5 - 0.1);
  }
  b.box('Neon_Accent', W + 0.16, 0.14, D + 0.16, 0, H - 0.12, 0);
  b.rooftopPackage(W, D, H, 1, { parapetH: 0.95, bulkhead: false });
  b.exportGlb(path.join(OUT_DIR, 'kit_artdeco_ziggurat.glb'));
}

function buildArtDecoStreamline() {
  const W = 18, H = 15, D = 18, lobbyH = 3.8;
  const b = new BuildingBuilder('kit_artdeco_streamline', W, H, D);
  b.foundation(W, D);
  b.groundStorefront(W, D, lobbyH, { pierMat: 'PBR_Plaster_Trim', baySpan: 4.5 });

  const storyH = (H - lobbyH) / 3;
  for (let s = 0; s < 3; s++) {
    const y = lobbyH + s * storyH;
    b.recessedWindowBand(W, D, y, storyH, {
      wallMat: 'PBR_Plaster_Wall',
      trimMat: 'PBR_Plaster_Trim',
      baySpan: 3.6,
      winRatioW: 0.68,
      recess: 0.34,
      mullionV: 2,
      eyebrowOut: 0.42,
      seed: 205 + s * 11,
    });
    b.box('PBR_Plaster_Trim', W + 0.52, 0.22, D + 0.52, 0, y + 0.04, 0);
  }

  // Streamline Moderne rounded corner turret embedded cleanly inside the NE corner footprint + grounded below grade!
  const r = 3.2;
  const cx = W * 0.5 - r + 0.18;
  const cz = D * 0.5 - r + 0.18;
  b.cyl('PBR_Plaster_Trim', r, r, H + 6.2, 20, cx, (H + 1.8 - 4.4) * 0.5, cz);
  for (let ty = lobbyH + 1.2; ty < H + 1.2; ty += storyH) {
    b.cyl('Metal_Dark', r + 0.08, r + 0.08, 0.24, 20, cx, ty, cz);
  }
  b.box('PBR_Accent_Trim', W * 0.56, 1.4, D * 0.56, 0, H + 0.7, 0);
  b.box('Neon_Accent', W + 0.16, 0.14, D + 0.16, 0, H - 0.12, 0);
  b.rooftopPackage(W, D, H, 2, { parapetH: 0.9, bulkhead: false });
  b.exportGlb(path.join(OUT_DIR, 'kit_artdeco_streamline.glb'));
}

function buildArtDecoTripartite() {
  const W = 18, H = 17, D = 18, lobbyH = 3.8;
  const b = new BuildingBuilder('kit_artdeco_tripartite', W, H, D);
  b.foundation(W, D);
  b.groundStorefront(W, D, lobbyH, { pierMat: 'PBR_Marble_Trim', baySpan: 4.5 });

  // Grounded bold Art Deco corner stone pylons
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.box('PBR_Plaster_Trim', 1.4, H + 5.6, 1.4, sx * (W * 0.5 - 0.58), (H + 1.2 - 4.4) * 0.5, sz * (D * 0.5 - 0.58));
      b.box('PBR_Accent_Trim', 1.5, 0.24, 1.5, sx * (W * 0.5 - 0.58), H + 1.25, sz * (D * 0.5 - 0.58));
    }
  }

  const storyH = (H - lobbyH) / 4;
  for (let s = 0; s < 4; s++) {
    const y = lobbyH + s * storyH;
    b.recessedWindowBand(W, D, y, storyH, {
      wallMat: 'PBR_Plaster_Wall',
      trimMat: 'PBR_Plaster_Trim',
      baySpan: 3.0,
      winRatioW: 0.56,
      recess: 0.36,
      mullionV: 1,
      sillOut: 0.12,
      eyebrowOut: 0.28,
      seed: 309 + s * 13,
    });
  }

  b.box('PBR_Plaster_Trim', W * 0.52, 2.0, D * 0.52, 0, H + 1.0, 0);
  b.box('Neon_Accent', W + 0.14, 0.14, D + 0.14, 0, H - 0.1, 0);
  b.rooftopPackage(W, D, H, 3, { parapetH: 0.9, bulkhead: false });
  b.exportGlb(path.join(OUT_DIR, 'kit_artdeco_tripartite.glb'));
}

function buildSkyscraperStepped() {
  const W = 22, H = 56, D = 22, lobbyH = 4.4;
  const b = new BuildingBuilder('kit_skyscraper_stepped', W, H, D);
  b.foundation(W, D);
  b.groundStorefront(W, D, lobbyH, { pierMat: 'PBR_Concrete_Base', baySpan: 4.4 });

  // Grounded dark steel structural corner fins
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.box('Metal_Dark', 0.7, H + 4.5, 0.7, sx * (W * 0.5 - 0.22), (H - 4.5) * 0.5, sz * (D * 0.5 - 0.22));
    }
  }

  const floors = 13;
  const storyH = (H - lobbyH) / floors;
  for (let s = 0; s < floors; s++) {
    const y = lobbyH + s * storyH;
    if (s === 7) {
      // Mid-shaft recessed dark mechanical louver floor (signature real high-rise detail!)
      b.box('Metal_Dark', W - 0.4, storyH, D - 0.4, 0, y + storyH * 0.5, 0);
      b.box('PBR_Concrete_Base', W + 0.2, 0.34, D + 0.2, 0, y + 0.17, 0);
      b.box('PBR_Concrete_Base', W + 0.2, 0.34, D + 0.2, 0, y + storyH - 0.17, 0);
      continue;
    }
    b.recessedWindowBand(W, D, y, storyH, {
      wallMat: 'PBR_Concrete_Dark',
      trimMat: 'Metal_Dark',
      baySpan: 3.6,
      winRatioW: 0.78,
      sillFrac: 0.18,
      headFrac: 0.14,
      recess: 0.28,
      mullionV: 1,
      innerFrames: false,
      litChance: s % 3 === 0 ? 0.58 : 0.28,
      coolLitRatio: 0.42,
      sillOut: 0.04,
      seed: 401 + s * 17,
    });
  }

  // Double stepped Biscayne skyline setback crown + twin spires!
  const t1W = W * 0.76, t1D = D * 0.76, t1H = 7.4;
  b.recessedWindowBand(t1W, t1D, H, t1H * 0.5, { wallMat: 'PBR_Concrete_Dark', baySpan: 3.4, winRatioW: 0.78, recess: 0.24, innerFrames: false, seed: 488 });
  b.recessedWindowBand(t1W, t1D, H + t1H * 0.5, t1H * 0.5, { wallMat: 'PBR_Concrete_Dark', baySpan: 3.4, winRatioW: 0.78, recess: 0.24, innerFrames: false, seed: 489 });
  b.rooftopPackage(W, D, H, 4, { parapetH: 1.0, bulkhead: false, hvac: false });
  b.rooftopPackage(t1W, t1D, H + t1H, 4, { parapetH: 1.2, bulkhead: true, hvac: true });
  b.box('Neon_Accent', t1W + 0.16, 0.2, t1D + 0.16, 0, H + t1H + 1.15, 0);
  for (const sx of [-1, 1]) {
    b.cyl('Metal_Dark', 0.08, 0.3, 13, 8, sx * 3.2, H + t1H + 6.5, 0);
  }
  b.exportGlb(path.join(OUT_DIR, 'kit_skyscraper_stepped.glb'));
}

function buildSkyscraperSlanted() {
  const W = 22, H = 50, D = 22, lobbyH = 4.4;
  const b = new BuildingBuilder('kit_skyscraper_slanted', W, H, D);
  b.foundation(W, D);
  b.groundStorefront(W, D, lobbyH, { pierMat: 'PBR_Concrete_Base', baySpan: 4.4 });

  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.box('Metal_Dark', 0.75, H + 4.5, 0.75, sx * (W * 0.5 - 0.22), (H - 4.5) * 0.5, sz * (D * 0.5 - 0.22));
    }
  }

  const floors = 12;
  const storyH = (H - lobbyH) / floors;
  for (let s = 0; s < floors; s++) {
    const y = lobbyH + s * storyH;
    b.recessedWindowBand(W, D, y, storyH, {
      wallMat: 'PBR_Concrete_Dark',
      trimMat: 'Metal_Dark',
      baySpan: 3.6,
      winRatioW: 0.78,
      sillFrac: 0.18,
      headFrac: 0.12,
      recess: 0.28,
      mullionV: 1,
      innerFrames: false,
      litChance: s % 4 === 1 ? 0.62 : 0.3,
      coolLitRatio: 0.45,
      seed: 503 + s * 19,
    });
  }

  // Iconic Brickell slanted glass crown!
  b.slantedCrown(W * 0.96, 10.5, D * 0.96, H);
  b.box('Metal_Dark', W + 0.26, 0.4, D + 0.26, 0, H + 0.1, 0);
  b.box('Neon_Accent', W + 0.18, 0.18, D + 0.18, 0, H - 0.15, 0);
  b.exportGlb(path.join(OUT_DIR, 'kit_skyscraper_slanted.glb'));
}

function buildSkyscraperCantilever() {
  const W = 22, H = 46, D = 22, lobbyH = 4.4;
  const b = new BuildingBuilder('kit_skyscraper_cantilever', W, H, D);
  b.foundation(W, D);
  b.groundStorefront(W, D, lobbyH, { pierMat: 'PBR_Marble_Trim', baySpan: 4.4 });

  // Vertical limestone-clad structural ribs up the facade
  for (let i = 0; i <= 4; i++) {
    const u = -W * 0.5 + (W * i) / 4;
    const isCorner = i === 0 || i === 4;
    const rw = isCorner ? 0.7 : 0.42;
    b.box('PBR_Plaster_Trim', rw, H + 4.4, 0.36, u, (H - 4.4) * 0.5, D * 0.5 + 0.04);
    b.box('PBR_Plaster_Trim', rw, H + 4.4, 0.36, u, (H - 4.4) * 0.5, -D * 0.5 - 0.04);
  }

  const floors = 11;
  const storyH = (H - lobbyH) / floors;
  for (let s = 0; s < floors; s++) {
    const y = lobbyH + s * storyH;
    b.recessedWindowBand(W, D, y, storyH, {
      wallMat: 'PBR_Concrete_Dark',
      trimMat: 'PBR_Plaster_Trim',
      baySpan: 3.6,
      winRatioW: 0.74,
      sillFrac: 0.2,
      headFrac: 0.14,
      recess: 0.3,
      mullionV: 1,
      innerFrames: false,
      litChance: 0.4,
      coolLitRatio: 0.4,
      seed: 607 + s * 23,
    });
  }

  // Offset upper modernist shaft + hollow glass sky-terrace deck!
  const uW = W * 0.66, uD = D * 0.72, uH = 8.4, offX = (W - uW) * 0.42;
  b.recessedWindowBand(uW, uD, H, uH * 0.5, { wallMat: 'PBR_Concrete_Dark', baySpan: 3.4, winRatioW: 0.76, recess: 0.24, innerFrames: false, centerX: offX, seed: 690 });
  b.recessedWindowBand(uW, uD, H + uH * 0.5, uH * 0.5, { wallMat: 'PBR_Concrete_Dark', baySpan: 3.4, winRatioW: 0.76, recess: 0.24, innerFrames: false, centerX: offX, seed: 691 });
  b.box('Roof_Membrane', W - 0.2, 0.22, D - 0.2, 0, H - 0.08, 0);
  b.hollowPerimeter('Glass_Balcony', W - 0.4, D - 0.4, 1.25, 0.1, H + 0.62);
  b.hollowPerimeter('Metal_Dark', W - 0.36, D - 0.36, 0.08, 0.12, H + 1.26);
  b.box('Roof_Membrane', uW - 0.2, 0.22, uD - 0.2, offX, H + uH - 0.08, 0);
  b.hollowPerimeter('Metal_Dark', uW, uD, 1.0, 0.35, H + uH + 0.5, offX, 0);
  b.box('Metal_Hvac', uW * 0.4, 2.2, uD * 0.36, offX, H + uH + 1.1, 0);
  b.box('Neon_Accent', uW + 0.16, 0.18, uD + 0.16, offX, H + uH + 0.95, 0);
  b.exportGlb(path.join(OUT_DIR, 'kit_skyscraper_cantilever.glb'));
}

function buildResortWave() {
  const W = 24, H = 40, D = 20, lobbyH = 4.2;
  const b = new BuildingBuilder('kit_resort_wave', W, H, D);
  b.foundation(W, D);
  b.groundStorefront(W, D, lobbyH, { pierMat: 'PBR_Marble_Trim', baySpan: 4.8 });

  const floors = 10;
  const storyH = (H - lobbyH) / floors;
  for (let s = 0; s < floors; s++) {
    const y = lobbyH + s * storyH;
    // Recessed floor-to-ceiling coastal sliding glass doors
    b.recessedWindowBand(W - 0.4, D - 0.4, y, storyH, {
      wallMat: 'PBR_Plaster_Trim',
      trimMat: 'PBR_Plaster_Trim',
      baySpan: 4.4,
      winRatioW: 0.78,
      sillFrac: 0.08,
      headFrac: 0.1,
      recess: 0.42,
      mullionV: 1,
      innerFrames: false,
      litChance: 0.44,
      coolLitRatio: 0.35,
      seed: 701 + s * 13,
    });
    // Sculpted white concrete wave-profile balcony slab + hollow 4-sided glass balustrade!
    const wave = Math.sin(s * 0.85) * 0.55;
    const sw = W + 1.3 + wave;
    const sd = D + 1.3 - wave * 0.4;
    b.box('PBR_Plaster_Trim', sw, 0.28, sd, 0, y, 0);
    b.hollowPerimeter('Glass_Balcony', sw - 0.14, sd - 0.14, 0.96, 0.08, y + 0.62);
    b.hollowPerimeter('Metal_Dark', sw - 0.1, sd - 0.1, 0.06, 0.1, y + 1.12);
  }

  // Rooftop sky-lounge + hollow glass windbreak + framed turquoise lap pool + supported cedar pergola!
  b.box('Roof_Membrane', W - 0.2, 0.24, D - 0.2, 0, H - 0.08, 0);
  b.hollowPerimeter('Glass_Balcony', W - 0.3, D - 0.3, 1.3, 0.1, H + 0.65);
  b.hollowPerimeter('Metal_Dark', W - 0.26, D - 0.26, 0.08, 0.12, H + 1.32);

  const phW = W * 0.46, phD = D * 0.48, phH = 3.6;
  b.recessedWindowBand(phW, phD, H, phH, { wallMat: 'PBR_Plaster_Trim', baySpan: 3.4, winRatioW: 0.75, recess: 0.25, centerX: -W * 0.16, centerZ: -D * 0.1, seed: 799 });
  b.box('PBR_Plaster_Trim', phW + 1.2, 0.34, phD + 1.2, -W * 0.16, H + phH + 0.17, -D * 0.1);

  // Framed rooftop lap pool
  const spW = W * 0.3, spD = D * 0.42, spX = W * 0.24, spZ = D * 0.12;
  b.hollowPerimeter('PBR_Marble_Trim', spW + 0.7, spD + 0.7, 0.3, 0.35, H + 0.15, spX, spZ);
  b.box('Pool_Water', spW, 0.22, spD, spX, H + 0.13, spZ);

  // Supported cedar pergola (4 steel columns + rafters)
  const pgW = W * 0.28, pgD = 4.2, pgX = W * 0.24, pgZ = -D * 0.24;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.box('Metal_Dark', 0.16, 2.8, 0.16, pgX + sx * pgW * 0.46, H + 1.4, pgZ + sz * pgD * 0.46);
    }
  }
  for (let k = -2; k <= 2; k++) {
    b.box('PBR_Wood_Cedar', pgW, 0.14, 0.16, pgX, H + 2.84, pgZ + k * 0.9);
  }
  b.box('Neon_Accent', W + 0.2, 0.14, D + 0.2, 0, H - 0.12, 0);
  b.exportGlb(path.join(OUT_DIR, 'kit_resort_wave.glb'));
}

function buildResortTerrace() {
  const W = 24, H = 34, D = 20, lobbyH = 4.2;
  const b = new BuildingBuilder('kit_resort_terrace', W, H, D);
  b.foundation(W, D);
  b.groundStorefront(W, D, lobbyH, { pierMat: 'PBR_Marble_Trim', baySpan: 4.8 });

  const floors = 8;
  const storyH = (H - lobbyH) / floors;
  for (let s = 0; s < floors; s++) {
    const y = lobbyH + s * storyH;
    // Upper 2 stories step back into luxury penthouse terraces!
    const scale = s >= 6 ? 0.84 : 1.0;
    const fw = W * scale;
    const fd = D * scale;
    b.recessedWindowBand(fw - 0.3, fd - 0.3, y, storyH, {
      wallMat: 'PBR_Plaster_Trim',
      trimMat: 'PBR_Plaster_Trim',
      baySpan: 4.4,
      winRatioW: 0.76,
      sillFrac: 0.1,
      headFrac: 0.1,
      recess: 0.38,
      mullionV: 1,
      innerFrames: false,
      litChance: 0.46,
      seed: 809 + s * 17,
    });
    // Balcony slab + warm cedar soffit + hollow glass rail
    b.box('PBR_Plaster_Trim', fw + 1.2, 0.26, fd + 1.2, 0, y, 0);
    b.box('PBR_Wood_Cedar', fw + 1.0, 0.08, fd + 1.0, 0, y - 0.16, 0);
    b.hollowPerimeter('Glass_Balcony', fw + 1.06, fd + 1.06, 0.94, 0.08, y + 0.6);
    b.hollowPerimeter('Metal_Dark', fw + 1.08, fd + 1.08, 0.06, 0.1, y + 1.08);
    if (s === 6) {
      b.box('Roof_Membrane', W - 0.2, 0.2, D - 0.2, 0, y - 0.06, 0);
    }
  }

  b.rooftopPackage(W * 0.84, D * 0.84, H, 8, { parapetH: 0.9, bulkhead: true, hvac: true });
  b.box('Neon_Accent', W * 0.84 + 0.18, 0.14, D * 0.84 + 0.18, 0, H + 0.85, 0);
  b.exportGlb(path.join(OUT_DIR, 'kit_resort_terrace.glb'));
}

function buildMediterraneanCourtyard() {
  const W = 18, H = 12, D = 18, lobbyH = 4.0;
  const b = new BuildingBuilder('kit_med_courtyard', W, H, D);
  b.foundation(W, D);
  // True 3D semicircular Spanish arched arcade along ground floor!
  b.groundStorefront(W, D, lobbyH, { pierMat: 'PBR_Plaster_Trim', baySpan: 4.5, arched: true });

  // Grounded stone corner quoins/pilasters
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.box('PBR_Marble_Trim', 0.72, H + 4.5, 0.72, sx * (W * 0.5 - 0.26), (H - 4.5) * 0.5, sz * (D * 0.5 - 0.26));
    }
  }

  const storyH = (H - lobbyH) / 2;
  for (let s = 0; s < 2; s++) {
    const y = lobbyH + s * storyH;
    b.recessedWindowBand(W, D, y, storyH, {
      wallMat: 'PBR_Plaster_Wall',
      trimMat: 'PBR_Marble_Trim',
      frameMat: 'PBR_Wood_Cedar',
      baySpan: 3.6,
      winRatioW: 0.5,
      sillFrac: 0.22,
      headFrac: 0.18,
      recess: 0.36,
      mullionV: 1,
      mullionH: 1,
      sillOut: 0.12,
      julietRail: true,
      seed: 901 + s * 19,
    });
  }

  // Carved cornice + overhanging 4-slope Spanish barrel-tile hipped roof!
  b.box('PBR_Marble_Trim', W + 0.52, 0.36, D + 0.52, 0, H - 0.14, 0);
  b.hippedTileRoof(W, D, H, 3.4, 0.95);
  b.exportGlb(path.join(OUT_DIR, 'kit_med_courtyard.glb'));
}

function buildMediterraneanBelvedere() {
  const W = 18, H = 15, D = 18, lobbyH = 4.0;
  const b = new BuildingBuilder('kit_med_belvedere', W, H, D);
  b.foundation(W, D);
  b.groundStorefront(W, D, lobbyH, { pierMat: 'PBR_Marble_Trim', baySpan: 4.5, arched: true });

  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.box('PBR_Marble_Trim', 0.72, H + 4.5, 0.72, sx * (W * 0.5 - 0.26), (H - 4.5) * 0.5, sz * (D * 0.5 - 0.26));
    }
  }

  const storyH = (H - lobbyH) / 3;
  for (let s = 0; s < 3; s++) {
    const y = lobbyH + s * storyH;
    b.recessedWindowBand(W, D, y, storyH, {
      wallMat: 'PBR_Plaster_Wall',
      trimMat: 'PBR_Marble_Trim',
      frameMat: 'PBR_Wood_Cedar',
      baySpan: 3.6,
      winRatioW: 0.5,
      sillFrac: 0.22,
      headFrac: 0.18,
      recess: 0.36,
      mullionV: 1,
      mullionH: 1,
      sillOut: 0.12,
      julietRail: s === 1,
      seed: 1009 + s * 23,
    });
  }

  b.box('PBR_Marble_Trim', W + 0.52, 0.36, D + 0.52, 0, H - 0.14, 0);
  b.hippedTileRoof(W, D, H, 3.4, 0.95);

  // Authentic Coral Gables corner belvedere tower with arched belfry windows & tile roof!
  const tw = 5.6, th = 3.8, tx = W * 0.5 - tw * 0.5 - 0.35, tz = D * 0.5 - tw * 0.5 - 0.35;
  b.recessedWindowBand(tw, tw, H + 0.2, th, {
    wallMat: 'PBR_Plaster_Wall',
    trimMat: 'PBR_Marble_Trim',
    baySpan: 2.8,
    winRatioW: 0.54,
    recess: 0.26,
    centerX: tx,
    centerZ: tz,
    seed: 1099,
  });
  b.hippedTileRoof(tw, tw, H + 0.2 + th, 2.0, 0.55, tx, tz);
  b.exportGlb(path.join(OUT_DIR, 'kit_med_belvedere.glb'));
}

function buildVillaModern() {
  const W = 18, H = 10, D = 16, lowerH = 4.6, upperH = 4.8;
  const b = new BuildingBuilder('kit_villa_modern', W, H, D);
  b.foundation(W, D);

  // Ground floor: deeply recessed panoramic glass framed by grounded white limestone shear walls (NO exterior floating patio!)
  b.groundStorefront(W, D, lowerH, { pierMat: 'PBR_Plaster_Trim', baseMat: 'PBR_Marble_Trim', baySpan: 4.5, recess: 0.4 });
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.box('PBR_Plaster_Wall', 2.2, lowerH + 4.5, 1.8, sx * (W * 0.5 - 1.05), (lowerH - 4.5) * 0.5, sz * (D * 0.5 - 0.85));
    }
  }

  // Cantilevered 2nd-floor terrace slab with warm cedar soffit + hollow 4-sided frameless glass railing!
  const tw = W + 1.4, td = D + 1.4;
  b.box('PBR_Plaster_Trim', tw, 0.36, td, 0, lowerH, 0);
  b.box('PBR_Wood_Cedar', tw - 0.28, 0.1, td - 0.28, 0, lowerH - 0.22, 0);
  b.hollowPerimeter('Glass_Balcony', tw - 0.14, td - 0.14, 0.96, 0.08, lowerH + 0.66);
  b.hollowPerimeter('Metal_Dark', tw - 0.12, td - 0.12, 0.06, 0.1, lowerH + 1.16);

  // Upper suite volume (set back to form wrap-around balcony!) + vertical cedar privacy louver screen
  const uw = W * 0.8, ud = D * 0.78;
  b.recessedWindowBand(uw, ud, lowerH + 0.18, upperH, {
    wallMat: 'PBR_Plaster_Wall',
    trimMat: 'PBR_Plaster_Trim',
    baySpan: 3.6,
    winRatioW: 0.74,
    sillFrac: 0.1,
    headFrac: 0.12,
    recess: 0.36,
    mullionV: 2,
    litChance: 0.55,
    seed: 1105,
  });
  for (let k = 0; k < 7; k++) {
    b.box('PBR_Wood_Cedar', 0.1, upperH, 0.26, uw * 0.1 + k * 0.42, lowerH + 0.18 + upperH * 0.5, ud * 0.5 + 0.16);
  }

  // Deep cantilevered flat roof canopy with warm cedar soffit & crisp dark metal coping!
  const rw = W + 1.8, rd = D + 1.8;
  b.box('PBR_Plaster_Trim', rw, 0.44, rd, 0, lowerH + upperH + 0.36, 0);
  b.box('Roof_Membrane', rw - 0.3, 0.14, rd - 0.3, 0, lowerH + upperH + 0.58, 0);
  b.box('PBR_Wood_Cedar', rw - 0.32, 0.1, rd - 0.32, 0, lowerH + upperH + 0.1, 0);
  b.hollowPerimeter('Metal_Dark', rw, rd, 0.24, 0.2, lowerH + upperH + 0.7);
  b.exportGlb(path.join(OUT_DIR, 'kit_villa_modern.glb'));
}

function buildVillaTerrace() {
  const W = 18, H = 11, D = 16, lowerH = 4.6, upperH = 4.6;
  const b = new BuildingBuilder('kit_villa_terrace', W, H, D);
  b.foundation(W, D);
  b.groundStorefront(W, D, lowerH, { pierMat: 'PBR_Marble_Trim', baseMat: 'PBR_Concrete_Base', baySpan: 4.5, recess: 0.4 });

  // Asymmetric modernist limestone wing wall anchored deep below grade
  b.box('PBR_Plaster_Wall', 2.8, H + 4.5, D * 0.62, -W * 0.5 + 1.35, (H - 4.5) * 0.5, 0);
  b.box('PBR_Plaster_Trim', W + 1.2, 0.36, D + 1.2, 0, lowerH, 0);
  b.box('PBR_Wood_Cedar', W + 0.9, 0.1, D + 0.9, 0, lowerH - 0.22, 0);
  b.hollowPerimeter('Glass_Balcony', W + 1.06, D + 1.06, 0.94, 0.08, lowerH + 0.64);

  const uw = W * 0.72, ud = D * 0.78, offX = W * 0.08;
  b.recessedWindowBand(uw, ud, lowerH + 0.18, upperH, {
    wallMat: 'PBR_Plaster_Wall',
    trimMat: 'PBR_Marble_Trim',
    baySpan: 3.4,
    winRatioW: 0.72,
    sillFrac: 0.1,
    headFrac: 0.12,
    recess: 0.34,
    mullionV: 1,
    centerX: offX,
    seed: 1211,
  });

  // Roof deck with framed rooftop plunge pool (100% inside building footprint — ZERO floating patios!)
  const roofY = lowerH + upperH + 0.18;
  b.box('PBR_Plaster_Trim', uw + 1.6, 0.42, ud + 1.6, offX, roofY + 0.2, 0);
  b.box('Roof_Membrane', uw + 1.2, 0.12, ud + 1.2, offX, roofY + 0.42, 0);
  b.box('PBR_Wood_Cedar', uw + 1.3, 0.1, ud + 1.3, offX, roofY - 0.04, 0);
  b.hollowPerimeter('Glass_Balcony', uw + 1.4, ud + 1.4, 1.0, 0.08, roofY + 0.92, offX, 0);
  b.hollowPerimeter('PBR_Marble_Trim', 5.2, 3.6, 0.28, 0.3, roofY + 0.56, offX + 1.2, 0);
  b.box('Pool_Water', 4.6, 0.22, 3.0, offX + 1.2, roofY + 0.54, 0);
  b.exportGlb(path.join(OUT_DIR, 'kit_villa_terrace.glb'));
}

function buildClubLounge() {
  const W = 18, H = 16, D = 18, lobbyH = 4.2;
  const b = new BuildingBuilder('kit_club_lounge', W, H, D);
  b.foundation(W, D, 4.5, 'PBR_Concrete_Dark');
  b.groundStorefront(W, D, lobbyH, { pierMat: 'PBR_Concrete_Dark', baseMat: 'PBR_Concrete_Dark', baySpan: 4.5 });

  // Grounded fluted dark architectural corner piers
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.box('Metal_Dark', 0.9, H + 5.2, 0.9, sx * (W * 0.5 - 0.34), (H + 0.8 - 4.4) * 0.5, sz * (D * 0.5 - 0.34));
    }
  }

  const storyH = (H - lobbyH) / 3;
  for (let s = 0; s < 3; s++) {
    const y = lobbyH + s * storyH;
    b.recessedWindowBand(W, D, y, storyH, {
      wallMat: 'PBR_Concrete_Dark',
      trimMat: 'Metal_Dark',
      baySpan: 4.5,
      winRatioW: 0.72,
      sillFrac: 0.22,
      headFrac: 0.2,
      recess: 0.38,
      mullionV: 2,
      litChance: 0.65,
      coolLitRatio: 0.5,
      seed: 1307 + s * 17,
    });
    // Tasteful thin LED accent covelight tucked beneath floor slab lip
    if (s === 0 || s === 2) {
      b.box('Neon_Accent', W + 0.14, 0.12, D + 0.14, 0, y + storyH - 0.12, 0);
    }
  }

  b.rooftopPackage(W, D, H, 13, { parapetH: 0.95, parapetMat: 'PBR_Concrete_Dark' });
  b.exportGlb(path.join(OUT_DIR, 'kit_club_lounge.glb'));
}

function buildWynwoodGallery() {
  const W = 20, H = 11.5, D = 18, lobbyH = 4.0;
  const b = new BuildingBuilder('kit_wynwood_gallery', W, H, D);
  b.foundation(W, D);

  // Grounded exposed concrete structural pilasters dividing textured brick mural bays!
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.box('PBR_Concrete_Base', 0.82, H + 5.1, 0.82, sx * (W * 0.5 - 0.32), (H + 0.7 - 4.4) * 0.5, sz * (D * 0.5 - 0.32));
    }
  }

  // Lower solid painted-brick gallery wall + recessed corrugated steel roll-up loading doors
  b.box('PBR_Brick_Wall', W - 0.1, H - 3.0, D - 0.1, 0, (H - 3.0) * 0.5, 0, 0, 0, 0, 3.6);
  const doorW = 4.6, doorH = 3.3;
  for (const zSign of [-1, 1]) {
    b.box('Metal_Dark', doorW + 0.32, doorH + 0.24, 0.24, 0, doorH * 0.5, zSign * (D * 0.5 - 0.04));
    for (let ry = 0.5; ry < doorH - 0.2; ry += 0.48) {
      b.box('Metal_Hvac', doorW - 0.12, 0.1, 0.28, 0, ry, zSign * (D * 0.5 - 0.01));
    }
  }
  for (const xSign of [-1, 1]) {
    b.box('Glass_Storefront', 0.22, lobbyH - 0.6, 5.2, xSign * (W * 0.5 - 0.12), (lobbyH - 0.2) * 0.5, 0);
    b.box('Metal_Dark', 0.28, 0.16, 5.4, xSign * (W * 0.5 - 0.06), lobbyH - 0.3, 0);
  }

  // Upper industrial multi-pane clerestory factory window band (real recessed bays!)
  b.recessedWindowBand(W, D, H - 3.0, 3.0, {
    wallMat: 'PBR_Brick_Wall',
    trimMat: 'PBR_Concrete_Base',
    baySpan: 4.0,
    winRatioW: 0.72,
    sillFrac: 0.16,
    headFrac: 0.18,
    recess: 0.32,
    mullionV: 3,
    mullionH: 1,
    litChance: 0.75,
    sillOut: 0.08,
    seed: 1419,
  });

  // Parapet + authentic industrial sawtooth skylight bays
  b.rooftopPackage(W, D, H, 14, { parapetH: 0.75, parapetMat: 'PBR_Concrete_Base', bulkhead: false, hvac: false });
  const ridges = 3;
  const ridgeD = (D - 1.6) / ridges;
  for (let r = 0; r < ridges; r++) {
    const rz = -(D - 1.6) * 0.5 + (r + 0.5) * ridgeD;
    b.box('Metal_Hvac', W - 1.4, 0.26, ridgeD * 0.82, 0, H + 1.0, rz, 0.32);
    b.box('Glass_Window_Lit', W - 1.6, 1.15, 0.12, 0, H + 0.78, rz - ridgeD * 0.38);
    b.box('Metal_Dark', W - 1.3, 0.14, 0.2, 0, H + 1.42, rz - ridgeD * 0.38);
  }
  b.exportGlb(path.join(OUT_DIR, 'kit_wynwood_gallery.glb'));
}

// Run all 14 architectural generators!
console.log('Generating Sol Coast 3D Modular Building Kit GLBs…');
buildArtDecoZiggurat();
buildArtDecoStreamline();
buildArtDecoTripartite();
buildSkyscraperStepped();
buildSkyscraperSlanted();
buildSkyscraperCantilever();
buildResortWave();
buildResortTerrace();
buildMediterraneanCourtyard();
buildMediterraneanBelvedere();
buildVillaModern();
buildVillaTerrace();
buildClubLounge();
buildWynwoodGallery();
console.log('Done! All 14 modular building GLBs generated & validated.');
