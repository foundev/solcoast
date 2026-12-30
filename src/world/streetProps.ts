import * as THREE from 'three';
import { RangeInstancedSet, SharedPropBatch } from './rangeInstancing';
import { supportsMultiDraw } from './meshMerge';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { DestructiblePropKind } from '../core/health';
import { createRng } from '../core/math';
import {
  AVENUE_XS,
  ROAD_WIDTH,
  SIDEWALK_HEIGHT,
  SOUTH_PIER,
  STREET_ZS,
  getDistrictAt,
  getGroundHeight,
  getTerrainHeight,
} from './cityData';
import { createLampPoolTexture, createLightGlowTexture } from './postfx';
import {
  createCurbstonePbr,
  createDistrictSidewalkPbr,
  createStormGrateTexture,
  createTactilePadTexture,
  type SidewalkDistrictStyle,
} from './textures';
import { evaluateSignalPhase } from './trafficSignals';
import type { InteriorPropKind, LoadedGameAssets } from './assets';
import type { CityBlueprint } from './types';

export interface StreetPropsGraphicsOptions {
  propScale: number;
  streetProps: boolean;
  fountainsAndBirds: boolean;
}

export interface StreetPropsHandles {
  root: THREE.Group;
  applyPhotoTextures: (textures: LoadedGameAssets['textures']) => void;
  attachGltfProps: (propsMap: Map<InteriorPropKind, THREE.Group>) => void;
  applyGraphicsOptions: (opts: StreetPropsGraphicsOptions) => void;
  markPropBroken: (
    kind: DestructiblePropKind,
    index: number,
    x: number,
    y: number,
    z: number,
    yaw: number,
    nx?: number,
    nz?: number,
  ) => void;
  update: (elapsed: number, nightFactor: number, focusX?: number, focusZ?: number) => void;
}

interface TrafficSignalCluster {
  group: THREE.Object3D;
  nsRedMat: THREE.MeshStandardMaterial;
  nsAmberMat: THREE.MeshStandardMaterial;
  nsGreenMat: THREE.MeshStandardMaterial;
  ewRedMat: THREE.MeshStandardMaterial;
  ewAmberMat: THREE.MeshStandardMaterial;
  ewGreenMat: THREE.MeshStandardMaterial;
  phaseOffset: number;
}

interface CulledPropEntry {
  obj: THREE.Object3D;
  x: number;
  z: number;
  maxDistSq: number;
}

interface SeagullAgent {
  group: THREE.Group;
  leftWing: THREE.Mesh;
  rightWing: THREE.Mesh;
  centerX: number;
  centerZ: number;
  radius: number;
  altitude: number;
  speed: number;
  phase: number;
}

function createNeonSignTexture(title: string, subtitle: string, bgHex: string, fgHex: string, accentHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext('2d')!;

  // Architectural brushed dark-bronze / charcoal hotel marquee plate (subtle depth, zero cartoon box!)
  const grad = ctx.createLinearGradient(0, 0, 0, 160);
  grad.addColorStop(0, '#1d2129');
  grad.addColorStop(0.5, bgHex === '#0f0b1f' ? '#14171f' : '#181c24');
  grad.addColorStop(1, '#0e1016');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 160);

  // Subtle brushed metal grain
  ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
  for (let y = 0; y < 160; y += 3) ctx.fillRect(0, y, 512, 1);

  // Refined thin Art Deco brass pinstripe border
  ctx.strokeStyle = 'rgba(214, 184, 122, 0.72)';
  ctx.lineWidth = 3;
  ctx.strokeRect(12, 12, 488, 136);
  ctx.strokeStyle = accentHex;
  ctx.globalAlpha = 0.45;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(20, 20, 472, 120);
  ctx.globalAlpha = 1.0;

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
  ctx.font = '700 44px Georgia, "Times New Roman", serif';
  ctx.fillText(title, 258, 66);
  ctx.fillStyle = fgHex === '#ffe680' ? '#f3e5c3' : '#f4f1ea';
  ctx.fillText(title, 256, 64);

  ctx.fillStyle = '#c9b48a';
  ctx.font = '600 17px system-ui, -apple-system, sans-serif';
  ctx.fillText(subtitle.toUpperCase(), 256, 114);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createBillboardTexture(headline: string, sub: string, gradA: string, gradB: string, badge: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  // Muted, realistic editorial outdoor-advertising print aesthetic (no MS-Paint circles!)
  const grad = ctx.createLinearGradient(0, 0, 512, 256);
  grad.addColorStop(0, '#141923');
  grad.addColorStop(0.58, gradA);
  grad.addColorStop(1, '#1d2532');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  // Subtle architectural editorial diagonal color band
  ctx.save();
  ctx.fillStyle = gradB;
  ctx.globalAlpha = 0.24;
  ctx.beginPath();
  ctx.moveTo(310, 0);
  ctx.lineTo(512, 0);
  ctx.lineTo(512, 256);
  ctx.lineTo(240, 256);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Subtle print halftone & weather vignette
  const vig = ctx.createRadialGradient(256, 128, 60, 256, 128, 320);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(6,8,12,0.45)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, 512, 256);

  // Crisp editorial eyebrow tag
  ctx.fillStyle = 'rgba(235, 224, 200, 0.9)';
  ctx.fillRect(28, 30, 4, 24);
  ctx.fillStyle = '#e8dcc4';
  ctx.font = '700 15px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(badge.toUpperCase(), 42, 48);

  // Editorial display headline with crisp drop shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
  ctx.font = '800 50px Georgia, "Times New Roman", serif';
  ctx.fillText(headline, 30, 134);
  ctx.fillStyle = '#f5f2eb';
  ctx.fillText(headline, 28, 132);

  ctx.fillStyle = 'rgba(228, 220, 204, 0.88)';
  ctx.font = '600 19px system-ui, -apple-system, sans-serif';
  ctx.fillText(sub, 28, 186);

  // Thin bottom print margin bar
  ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.fillRect(28, 222, 456, 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Adds high-density open-world street-level realism across Sol Coast:
 * - Raised 3D concrete curbs framing city blocks
 * - Live cycling intersection traffic signal gantries
 * - Readable glowing Ocean Drive hotel marquees & roadside billboards
 * - Sidewalk café umbrellas & bistro tables, park benches, fire hydrants
 * - Tropical bougainvillea median planters & beach dune grass
 * - Additive volumetric streetlamp light halos & circling coastal seagulls!
 */
export function buildStreetProps(scene: THREE.Scene, blueprint: CityBlueprint): StreetPropsHandles {
  const root = new THREE.Group();
  const rng = createRng(773305);
  const glowTex = createLightGlowTexture();

  const signals: TrafficSignalCluster[] = [];
  const culledProps: CulledPropEntry[] = [];
  const signMaterials: THREE.MeshStandardMaterial[] = [];
  const seagulls: SeagullAgent[] = [];

  const poleMat = new THREE.MeshStandardMaterial({ color: 0x262d3a, metalness: 0.78, roughness: 0.3 });
  const hydrantMat = new THREE.MeshStandardMaterial({ color: 0xd92b3a, roughness: 0.42, metalness: 0.35 });
  const woodBenchMat = new THREE.MeshStandardMaterial({ color: 0x8a5b38, roughness: 0.75 });
  const planterStoneMat = new THREE.MeshStandardMaterial({ color: 0xe6dfd4, roughness: 0.8 });
  const hedgeMat = new THREE.MeshStandardMaterial({ color: 0x276e3c, roughness: 0.88 });
  const blossomMat = new THREE.MeshStandardMaterial({ color: 0xf2388f, roughness: 0.65 });

  // 1. Terrain-Conforming Architectural Miami Sidewalks across all 64 city blocks:
  //    - Subdivided top paving mesh draped cleanly onto getTerrainHeight(x, z) + SIDEWALK_HEIGHT so sidewalks
  //      rise & slope naturally with rolling hills, plus deep granite curb skirts down into the roadbed!
  //    - District-specific high-res 512px PBR sidewalk paving (Coastal Terrazzo, Coral Heights Travertine, Urban Concrete)
  //    - Slope-aligned concrete gutters, cast-iron storm drains, ADA yellow tactile curb ramps, & palm tree grates!
  const halfRoad = ROAD_WIDTH * 0.5;

  // Collect all 64 city-block terrain-draped sidewalk slabs & granite curb skirts and merge by material
  // (128 draw calls -> 4 single draw calls across the entire 9x9 metropolis!)
  const topGeosByStyle: Record<SidewalkDistrictStyle, THREE.BufferGeometry[]> = {
    coastal: [],
    mediterranean: [],
    urban: [],
    gritty: [],
  };
  const curbSkirtGeos: THREE.BufferGeometry[] = [];

  const collectTerrainBlockGeos = (
    cx: number,
    cz: number,
    w: number,
    d: number,
    style: SidewalkDistrictStyle,
  ): void => {
    const segs = 18;

    // Top paved sidewalk surface conforming vertex-by-vertex to rolling terrain (pre-baked into world space)
    const topGeo = new THREE.PlaneGeometry(w, d, segs, segs);
    topGeo.rotateX(-Math.PI * 0.5);
    const tPos = topGeo.attributes.position;
    const tUv = topGeo.attributes.uv;
    for (let i = 0; i < tPos.count; i++) {
      const lx = tPos.getX(i);
      const lz = tPos.getZ(i);
      tPos.setXYZ(i, cx + lx, getTerrainHeight(cx + lx, cz + lz) + SIDEWALK_HEIGHT, cz + lz);
      tUv.setXY(i, lx / 2.4, lz / 2.4);
    }
    topGeo.computeVertexNormals();
    topGeosByStyle[style].push(topGeo);

    // 4-sided terrain-hugging granite curbstone skirt dropping 0.55m below road surface
    const skirtVerts: number[] = [];
    const skirtUvs: number[] = [];
    const skirtIdx: number[] = [];
    let vBase = 0;
    const addCurbSide = (x0: number, z0: number, x1: number, z1: number) => {
      const steps = segs;
      const sideLen = Math.hypot(x1 - x0, z1 - z0);
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const wx = x0 + (x1 - x0) * t;
        const wz = z0 + (z1 - z0) * t;
        const ty = getTerrainHeight(wx, wz);
        skirtVerts.push(wx, ty + SIDEWALK_HEIGHT, wz);
        skirtVerts.push(wx, ty - 0.55, wz);
        skirtUvs.push((t * sideLen) / 1.4, 0);
        skirtUvs.push((t * sideLen) / 1.4, 1);
        if (s < steps) {
          const i0 = vBase + s * 2;
          skirtIdx.push(i0, i0 + 1, i0 + 2, i0 + 2, i0 + 1, i0 + 3);
        }
      }
      vBase += (steps + 1) * 2;
    };
    const xL = cx - w * 0.5;
    const xR = cx + w * 0.5;
    const zN = cz - d * 0.5;
    const zS = cz + d * 0.5;
    addCurbSide(xL, zS, xR, zS); // South face (+Z)
    addCurbSide(xR, zS, xR, zN); // East face (+X)
    addCurbSide(xR, zN, xL, zN); // North face (-Z)
    addCurbSide(xL, zN, xL, zS); // West face (-X)

    const skirtGeo = new THREE.BufferGeometry();
    skirtGeo.setAttribute('position', new THREE.Float32BufferAttribute(skirtVerts, 3));
    skirtGeo.setAttribute('uv', new THREE.Float32BufferAttribute(skirtUvs, 2));
    skirtGeo.setIndex(skirtIdx);
    skirtGeo.computeVertexNormals();
    curbSkirtGeos.push(skirtGeo);
  };

  const coastalPbr = createDistrictSidewalkPbr('coastal');
  const medPbr = createDistrictSidewalkPbr('mediterranean');
  const urbanPbr = createDistrictSidewalkPbr('urban');
  const grittyPbr = createDistrictSidewalkPbr('gritty');
  const curbPbr = createCurbstonePbr();

  const sidewalkTopMats: Record<SidewalkDistrictStyle, THREE.MeshStandardMaterial> = {
    coastal: new THREE.MeshStandardMaterial({
      map: coastalPbr.map,
      normalMap: coastalPbr.normalMap,
      normalScale: new THREE.Vector2(0.8, 0.8),
      roughnessMap: coastalPbr.roughnessMap,
      roughness: 1.0,
    }),
    mediterranean: new THREE.MeshStandardMaterial({
      map: medPbr.map,
      normalMap: medPbr.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: medPbr.roughnessMap,
      roughness: 1.0,
    }),
    urban: new THREE.MeshStandardMaterial({
      map: urbanPbr.map,
      normalMap: urbanPbr.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: urbanPbr.roughnessMap,
      roughness: 1.0,
    }),
    gritty: new THREE.MeshStandardMaterial({
      map: grittyPbr.map,
      normalMap: grittyPbr.normalMap,
      normalScale: new THREE.Vector2(1.05, 1.05),
      roughnessMap: grittyPbr.roughnessMap,
      roughness: 1.0,
    }),
  };

  const curbEdgeMat = new THREE.MeshStandardMaterial({
    map: curbPbr.map,
    normalMap: curbPbr.normalMap,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughness: 0.84,
  });

  // Collect instanced sidewalk street-level details across all 64 city blocks
  const tactileMatrices: THREE.Matrix4[] = [];
  const grateMatrices: THREE.Matrix4[] = [];
  const bollardMatrices: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();
  const upVec = new THREE.Vector3(0, 1, 0);
  const sNorm = new THREE.Vector3();
  const sQuat = new THREE.Quaternion();
  const yQuat = new THREE.Quaternion();
  const alignToTerrain = (wx: number, wz: number, yaw = 0) => {
    const hx = (getTerrainHeight(wx + 1.5, wz) - getTerrainHeight(wx - 1.5, wz)) / 3.0;
    const hz = (getTerrainHeight(wx, wz + 1.5) - getTerrainHeight(wx, wz - 1.5)) / 3.0;
    sNorm.set(-hx, 1, -hz).normalize();
    sQuat.setFromUnitVectors(upVec, sNorm);
    if (yaw !== 0) {
      yQuat.setFromAxisAngle(upVec, yaw);
      sQuat.multiply(yQuat);
    }
    return sQuat;
  };

  for (let bx = 0; bx < AVENUE_XS.length - 1; bx++) {
    for (let bz = 0; bz < STREET_ZS.length - 1; bz++) {
      const minX = AVENUE_XS[bx] + halfRoad + 0.4;
      const maxX = AVENUE_XS[bx + 1] - halfRoad - 0.4;
      const minZ = STREET_ZS[bz] + halfRoad + 0.4;
      const maxZ = STREET_ZS[bz + 1] - halfRoad - 0.4;
      const w = maxX - minX;
      const d = maxZ - minZ;
      const cx = (minX + maxX) * 0.5;
      const cz = (minZ + maxZ) * 0.5;

      // Pick socioeconomic district-specific sidewalk paving style by world position
      const distId = getDistrictAt(cx, cz).id;
      const style: SidewalkDistrictStyle =
        distId === 'everglade-edge' || distId === 'port-sol' || distId === 'sol-airfield'
          ? 'gritty'
          : distId === 'ocean-drive' ||
              distId === 'north-beach' ||
              distId === 'neon-strip' ||
              distId === 'key-sol' ||
              distId === 'bayview-heights'
            ? 'coastal'
            : distId === 'sunset-hills' || distId === 'coral-heights' || distId === 'coconut-grove'
              ? 'mediterranean'
              : 'urban';

      collectTerrainBlockGeos(cx, cz, w, d, style);

      // Cast-iron storm drain grates nestled into the avenue gutters (2 per block side)
      for (const side of [-1, 1]) {
        for (const zOff of [-0.28, 0.28]) {
          const gx = cx + side * (w * 0.5 + 0.28);
          const gz = cz + d * zOff;
          dummy.position.set(gx, getTerrainHeight(gx, gz) + 0.044, gz);
          dummy.quaternion.copy(alignToTerrain(gx, gz, 0));
          dummy.scale.set(0.54, 1, 0.92);
          dummy.updateMatrix();
          grateMatrices.push(dummy.matrix.clone());
        }
      }

      // Bright safety-yellow ADA tactile curb-ramp warning pads & corner bollards on rolling terrain!
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const tx1 = cx + sx * (w * 0.5 - 3.0);
          const tz1 = cz + sz * (d * 0.5 - 0.58);
          dummy.position.set(tx1, getTerrainHeight(tx1, tz1) + SIDEWALK_HEIGHT + 0.015, tz1);
          dummy.quaternion.copy(alignToTerrain(tx1, tz1, 0));
          dummy.scale.set(2.1, 1, 0.72);
          dummy.updateMatrix();
          tactileMatrices.push(dummy.matrix.clone());

          const tx2 = cx + sx * (w * 0.5 - 0.58);
          const tz2 = cz + sz * (d * 0.5 - 3.0);
          dummy.position.set(tx2, getTerrainHeight(tx2, tz2) + SIDEWALK_HEIGHT + 0.015, tz2);
          dummy.quaternion.copy(alignToTerrain(tx2, tz2, Math.PI * 0.5));
          dummy.scale.set(2.1, 1, 0.72);
          dummy.updateMatrix();
          tactileMatrices.push(dummy.matrix.clone());

          // Sleek charcoal corner safety bollards guarding each corner
          const bxPos = cx + sx * (w * 0.5 - 1.15);
          const bzPos = cz + sz * (d * 0.5 - 1.15);
          dummy.position.set(bxPos, getTerrainHeight(bxPos, bzPos) + SIDEWALK_HEIGHT, bzPos);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          bollardMatrices.push(dummy.matrix.clone());
        }
      }
    }
  }

  // Add Ocean Drive East Coastal Promenade between Ocean Drive east curb & Boardwalk west edge!
  const promMinX = 140 + halfRoad + 0.4;
  const promMaxX = 152.1;
  const promW = promMaxX - promMinX;
  const promCx = (promMinX + promMaxX) * 0.5;
  for (let s = 0; s < 4; s++) {
    const z0 = -188 + s * 94;
    const z1 = z0 + 94;
    collectTerrainBlockGeos(promCx, (z0 + z1) * 0.5, promW, 94, 'coastal');
  }

  // Merge all city blocks & Ocean Drive East Promenade into 5 single meshes (4 paving styles + 1 granite curb skirt)!
  for (const style of ['coastal', 'mediterranean', 'urban', 'gritty'] as const) {
    const list = topGeosByStyle[style];
    if (list.length > 0) {
      const merged = mergeGeometries(list, false);
      for (const g of list) g.dispose();
      if (merged) {
        const m = new THREE.Mesh(merged, sidewalkTopMats[style]);
        m.receiveShadow = true;
        root.add(m);
      }
    }
  }
  if (curbSkirtGeos.length > 0) {
    const mergedSkirt = mergeGeometries(curbSkirtGeos, false);
    for (const g of curbSkirtGeos) g.dispose();
    if (mergedSkirt) {
      const m = new THREE.Mesh(mergedSkirt, curbEdgeMat);
      m.receiveShadow = true;
      root.add(m);
    }
  }

  // Batch tactile ADA pads, storm drain grates, & corner bollards into 3 single draw calls!
  const tactileGeo = new THREE.PlaneGeometry(1, 1);
  tactileGeo.rotateX(-Math.PI * 0.5);
  const tactileMat = new THREE.MeshStandardMaterial({ map: createTactilePadTexture(), roughness: 0.65 });
  const tactileInst = new THREE.InstancedMesh(tactileGeo, tactileMat, tactileMatrices.length);
  tactileInst.receiveShadow = true;
  tactileMatrices.forEach((m, i) => tactileInst.setMatrixAt(i, m));
  tactileInst.instanceMatrix.needsUpdate = true;
  root.add(tactileInst);

  const grateGeo = new THREE.PlaneGeometry(1, 1);
  grateGeo.rotateX(-Math.PI * 0.5);
  const grateMat = new THREE.MeshStandardMaterial({
    map: createStormGrateTexture(),
    metalness: 0.75,
    roughness: 0.45,
  });
  const grateInst = new THREE.InstancedMesh(grateGeo, grateMat, grateMatrices.length);
  grateMatrices.forEach((m, i) => grateInst.setMatrixAt(i, m));
  grateInst.instanceMatrix.needsUpdate = true;
  root.add(grateInst);

  const bollardGeo = new THREE.CylinderGeometry(0.085, 0.1, 0.82, 10);
  bollardGeo.translate(0, 0.41, 0);
  const bollardInst = new THREE.InstancedMesh(bollardGeo, poleMat, bollardMatrices.length);
  bollardMatrices.forEach((m, i) => bollardInst.setMatrixAt(i, m));
  bollardInst.instanceMatrix.needsUpdate = true;
  root.add(bollardInst);

  // Cast-iron decorative tree grates framing concrete sidewalk palm trees (skip park lawn palms!)
  const inParkLawn = (x: number, z: number) =>
    (x > -8 && x < 58 && z > -8 && z < 58) ||
    (x > -368 && x < -302 && z > -8 && z < 58) ||
    (x > -548 && x < -482 && z > -98 && z < -32);
  const sidewalkPalms = blueprint.palms.filter(
    (p) => Math.abs(p.y - (getTerrainHeight(p.x, p.z) + SIDEWALK_HEIGHT)) < 0.05 && !inParkLawn(p.x, p.z),
  );
  if (sidewalkPalms.length > 0) {
    const grateRingGeo = new THREE.BoxGeometry(1.55, 0.03, 1.55);
    const treeGrateMat = new THREE.MeshStandardMaterial({
      map: createStormGrateTexture(),
      color: 0x3b404a,
      metalness: 0.65,
      roughness: 0.55,
    });
    const treeGrateInst = new THREE.InstancedMesh(grateRingGeo, treeGrateMat, sidewalkPalms.length);
    sidewalkPalms.forEach((p, i) => {
      dummy.position.set(p.x, p.y + 0.014, p.z);
      dummy.quaternion.copy(alignToTerrain(p.x, p.z, 0));
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      treeGrateInst.setMatrixAt(i, dummy.matrix);
    });
    treeGrateInst.instanceMatrix.needsUpdate = true;
    root.add(treeGrateInst);
  }

  // 1b. Readable 3D Corner Street Name Signs at Every Intersection (Atlas-merged: 324 draws -> 3 total draws!)
  if (blueprint.streetSigns.length > 0) {
    const ATLAS_COLS = 4;
    const ATLAS_ROWS = 8;
    const SLOT_W = 256;
    const SLOT_H = 64;
    const atlasCanvas = document.createElement('canvas');
    atlasCanvas.width = ATLAS_COLS * SLOT_W;
    atlasCanvas.height = ATLAS_ROWS * SLOT_H;
    const aCtx = atlasCanvas.getContext('2d')!;
    aCtx.fillStyle = '#0f5c35';
    aCtx.fillRect(0, 0, atlasCanvas.width, atlasCanvas.height);

    const slotMap = new Map<string, number>();
    const ensureAtlasSlot = (label: string, style: 'green' | 'coastal'): number => {
      const key = `${style}:${label}`;
      const existing = slotMap.get(key);
      if (existing !== undefined) return existing;
      const idx = Math.min(ATLAS_COLS * ATLAS_ROWS - 1, slotMap.size);
      slotMap.set(key, idx);
      const col = idx % ATLAS_COLS;
      const row = Math.floor(idx / ATLAS_COLS);
      const ox = col * SLOT_W;
      const oy = row * SLOT_H;
      aCtx.fillStyle = style === 'coastal' ? '#0d5e66' : '#0f5c35';
      aCtx.fillRect(ox, oy, SLOT_W, SLOT_H);
      aCtx.strokeStyle = style === 'coastal' ? '#ffd166' : '#ffffff';
      aCtx.lineWidth = 4;
      aCtx.strokeRect(ox + 4, oy + 4, SLOT_W - 8, SLOT_H - 8);
      aCtx.fillStyle = '#ffffff';
      aCtx.font = '900 24px system-ui, sans-serif';
      aCtx.textAlign = 'center';
      aCtx.textBaseline = 'middle';
      aCtx.fillText(label, ox + SLOT_W * 0.5, oy + SLOT_H * 0.52, SLOT_W - 24);
      return idx;
    };

    // Steel sign post terminates cleanly at y = 2.97m right below the lower blade (never pierces or chops the sign text!)
    const signPostGeo = new THREE.CylinderGeometry(0.052, 0.064, 2.97, 8);
    signPostGeo.translate(0, 1.485, 0);
    const signPostInst = new THREE.InstancedMesh(signPostGeo, poleMat, blueprint.streetSigns.length);
    signPostInst.castShadow = false;

    const bladeEdgeGeos: THREE.BufferGeometry[] = [];
    const bladeFaceGeos: THREE.BufferGeometry[] = [];

    const pushSignBlade = (x: number, y: number, z: number, rotY: number, slotIdx: number) => {
      // Metallic backing plate
      const edge = new THREE.BoxGeometry(1.38, 0.3, 0.04);
      if (rotY !== 0) edge.rotateY(rotY);
      edge.translate(x, y, z);
      bladeEdgeGeos.push(edge);

      // Front & back readable text face quads mapped to this street name's atlas UV slot
      const col = slotIdx % ATLAS_COLS;
      const row = Math.floor(slotIdx / ATLAS_COLS);
      const u0 = col / ATLAS_COLS + 0.002;
      const u1 = (col + 1) / ATLAS_COLS - 0.002;
      const vTop = 1 - row / ATLAS_ROWS - 0.004;
      const vBot = 1 - (row + 1) / ATLAS_ROWS + 0.004;

      for (const side of [1, -1]) {
        const quad = new THREE.PlaneGeometry(1.36, 0.28);
        const uvAttr = quad.attributes.uv;
        for (let vi = 0; vi < uvAttr.count; vi++) {
          const u = uvAttr.getX(vi);
          const v = uvAttr.getY(vi);
          uvAttr.setXY(vi, u0 + u * (u1 - u0), vBot + v * (vTop - vBot));
        }
        if (side < 0) quad.rotateY(Math.PI);
        quad.translate(0, 0, side * 0.023);
        if (rotY !== 0) quad.rotateY(rotY);
        quad.translate(x, y, z);
        bladeFaceGeos.push(quad);
      }
    };

    blueprint.streetSigns.forEach((ss, idx) => {
      dummy.position.set(ss.x, ss.y, ss.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      signPostInst.setMatrixAt(idx, dummy.matrix);

      const aveSlot = ensureAtlasSlot(ss.avenueName, ss.style);
      const stSlot = ensureAtlasSlot(ss.streetName, ss.style);

      // Stacked top-mount street blades: lower Avenue blade (2.97..3.27m) + cross-coupler (3.27..3.31m) + upper Street blade (3.31..3.61m)
      pushSignBlade(ss.x, ss.y + 3.12, ss.z, Math.PI * 0.5, aveSlot);
      const coupler = new THREE.BoxGeometry(0.14, 0.04, 0.14);
      coupler.translate(ss.x, ss.y + 3.29, ss.z);
      bladeEdgeGeos.push(coupler);
      pushSignBlade(ss.x, ss.y + 3.46, ss.z, 0, stSlot);
    });
    signPostInst.instanceMatrix.needsUpdate = true;
    root.add(signPostInst);

    const atlasTex = new THREE.CanvasTexture(atlasCanvas);
    atlasTex.colorSpace = THREE.SRGBColorSpace;
    atlasTex.anisotropy = 4;
    const bladeFaceMat = new THREE.MeshStandardMaterial({
      map: atlasTex,
      roughness: 0.36,
      metalness: 0.16,
    });
    const bladeEdgeMat = new THREE.MeshStandardMaterial({ color: 0xd8e0ea, roughness: 0.35, metalness: 0.7 });

    const mergedFaces = mergeGeometries(bladeFaceGeos, false);
    for (const g of bladeFaceGeos) g.dispose();
    if (mergedFaces) root.add(new THREE.Mesh(mergedFaces, bladeFaceMat));

    const mergedEdges = mergeGeometries(bladeEdgeGeos, false);
    for (const g of bladeEdgeGeos) g.dispose();
    if (mergedEdges) root.add(new THREE.Mesh(mergedEdges, bladeEdgeMat));
  }

  // 2. Live Cycling Intersection Traffic Signal Gantries (shared exact coords & 4-phase N-S/E-W controller!)
  const fallbackSignalsRoot = new THREE.Group();
  root.add(fallbackSignalsRoot);
  const signalBoxMat = new THREE.MeshStandardMaterial({ color: 0x1a1e26, roughness: 0.5, metalness: 0.4 });
  const lensGeo = new THREE.SphereGeometry(0.11, 8, 8);
  const buildSignalArm = (
    rMat: THREE.MeshStandardMaterial,
    aMat: THREE.MeshStandardMaterial,
    gMat: THREE.MeshStandardMaterial,
  ): THREE.Group => {
    const armGroup = new THREE.Group();
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 7.6, 8), poleMat);
    arm.rotation.z = Math.PI * 0.5;
    arm.position.set(3.8, 6.1, 0);
    armGroup.add(arm);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.46, 1.25, 0.36), signalBoxMat);
    head.position.set(5.4, 5.75, 0);
    armGroup.add(head);

    const rLens = new THREE.Mesh(lensGeo, rMat);
    rLens.position.set(5.4, 6.1, 0.16);
    const aLens = new THREE.Mesh(lensGeo, aMat);
    aLens.position.set(5.4, 5.75, 0.16);
    const gLens = new THREE.Mesh(lensGeo, gMat);
    gLens.position.set(5.4, 5.4, 0.16);
    armGroup.add(rLens, aLens, gLens);

    const rLensB = rLens.clone();
    rLensB.position.z = -0.16;
    const aLensB = aLens.clone();
    aLensB.position.z = -0.16;
    const gLensB = gLens.clone();
    gLensB.position.z = -0.16;
    armGroup.add(rLensB, aLensB, gLensB);
    return armGroup;
  };

  for (const sigSpec of blueprint.trafficSignals) {
    const nsRedMat = new THREE.MeshStandardMaterial({ color: 0x330808, emissive: 0xff1e2d, emissiveIntensity: 0.2 });
    const nsAmberMat = new THREE.MeshStandardMaterial({ color: 0x332406, emissive: 0xffb703, emissiveIntensity: 0.1 });
    const nsGreenMat = new THREE.MeshStandardMaterial({ color: 0x063318, emissive: 0x22ff77, emissiveIntensity: 2.2 });
    const ewRedMat = new THREE.MeshStandardMaterial({ color: 0x330808, emissive: 0xff1e2d, emissiveIntensity: 2.2 });
    const ewAmberMat = new THREE.MeshStandardMaterial({ color: 0x332406, emissive: 0xffb703, emissiveIntensity: 0.1 });
    const ewGreenMat = new THREE.MeshStandardMaterial({ color: 0x063318, emissive: 0x22ff77, emissiveIntensity: 0.1 });

    const gantry = new THREE.Group();
    gantry.position.set(sigSpec.x, sigSpec.y, sigSpec.z);

    signals.push({
      group: gantry,
      nsRedMat,
      nsAmberMat,
      nsGreenMat,
      ewRedMat,
      ewAmberMat,
      ewGreenMat,
      phaseOffset: sigSpec.phaseOffset,
    });

    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 6.4, 8), poleMat);
    post.position.y = 3.2;
    post.castShadow = true;
    gantry.add(post);

    // Dual perpendicular cantilevered mast arms: N-S avenue arm (+X) & E-W street arm (+Z)
    gantry.add(buildSignalArm(nsRedMat, nsAmberMat, nsGreenMat));
    const ewArm = buildSignalArm(ewRedMat, ewAmberMat, ewGreenMat);
    ewArm.rotation.y = -Math.PI * 0.5;
    gantry.add(ewArm);

    fallbackSignalsRoot.add(gantry);
    culledProps.push({ obj: gantry, x: sigSpec.x, z: sigSpec.z, maxDistSq: 175 * 175 });
  }

  // 3. Architectural Hotel & District Monument Signs (refined proportions, stone plinths & bronze frame!)
  const bronzeTrimMat = new THREE.MeshStandardMaterial({ color: 0x7c6438, metalness: 0.85, roughness: 0.28 });
  const galvSteelMat = new THREE.MeshStandardMaterial({ color: 0x78808a, metalness: 0.72, roughness: 0.44 });
  for (const m of blueprint.marquees) {
    const tex = createNeonSignTexture(m.title, m.sub, m.bg, m.fg, m.acc);
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      emissive: new THREE.Color(0xfff4df),
      emissiveMap: tex,
      emissiveIntensity: 0.42,
      roughness: 0.34,
      metalness: 0.12,
    });
    signMaterials.push(mat);

    const signFrame = new THREE.Group();
    const gy = getGroundHeight(m.x, m.z);
    signFrame.position.set(m.x, gy + 4.35, m.z);
    signFrame.rotation.y = Math.PI * 0.5;

    // Refined 5.4m x 1.65m brushed-bronze framed architectural fascia box
    const board = new THREE.Mesh(new THREE.BoxGeometry(5.4, 1.65, 0.34), [
      poleMat,
      poleMat,
      bronzeTrimMat,
      bronzeTrimMat,
      mat,
      mat,
    ]);
    board.castShadow = true;
    signFrame.add(board);

    // Top & bottom architectural cornice moldings
    const capTop = new THREE.Mesh(new THREE.BoxGeometry(5.62, 0.12, 0.44), bronzeTrimMat);
    capTop.position.y = 0.88;
    const capBot = new THREE.Mesh(new THREE.BoxGeometry(5.58, 0.10, 0.42), bronzeTrimMat);
    capBot.position.y = -0.87;
    signFrame.add(capTop, capBot);

    // Grounded architectural steel piers with carved coral-stone plinth bases
    for (const bx of [-2.25, 2.25]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 3.6, 10), poleMat);
      post.position.set(bx, -2.55, 0);
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.72, 0.46), planterStoneMat);
      plinth.position.set(bx, -4.0, 0);
      const collar = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.10, 0.32), bronzeTrimMat);
      collar.position.set(bx, -3.62, 0);
      signFrame.add(post, plinth, collar);
    }

    root.add(signFrame);
  }

  // 4. Roadside & Rooftop Miami Billboards (real galvanized monopole, catwalk grate & overhead floodlight hoods!)
  for (const bb of blueprint.billboards) {
    const tex = createBillboardTexture(bb.headline, bb.sub, bb.a, bb.b, bb.badge);
    const faceMat = new THREE.MeshStandardMaterial({
      map: tex,
      emissive: new THREE.Color(0xfff6e8),
      emissiveMap: tex,
      emissiveIntensity: 0.36,
      roughness: 0.44,
    });
    signMaterials.push(faceMat);

    const g = new THREE.Group();
    g.position.set(bb.x, bb.y, bb.z);
    g.rotation.y = bb.yaw;

    // Flanged concrete footing + tapered steel monopole column
    const footing = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.72, 0.55, 12), planterStoneMat);
    footing.position.y = 0.275;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.30, 0.40, 8.2, 12), galvSteelMat);
    leg.position.y = 4.1;
    leg.castShadow = true;
    const crossHead = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.42, 0.62), galvSteelMat);
    crossHead.position.y = 7.4;
    g.add(footing, leg, crossHead);

    const panel = new THREE.Mesh(new THREE.BoxGeometry(11.4, 5.2, 0.46), [
      poleMat,
      poleMat,
      poleMat,
      poleMat,
      faceMat,
      faceMat,
    ]);
    panel.position.y = 9.6;
    panel.castShadow = true;
    g.add(panel);

    // Front maintenance catwalk walkway & safety rail + 4 angled overhead floodlight booms
    for (const side of [-1, 1]) {
      const walk = new THREE.Mesh(new THREE.BoxGeometry(11.6, 0.08, 0.68), galvSteelMat);
      walk.position.set(0, 6.92, side * 0.62);
      const rail = new THREE.Mesh(new THREE.BoxGeometry(11.6, 0.05, 0.05), galvSteelMat);
      rail.position.set(0, 7.65, side * 0.92);
      g.add(walk, rail);
      for (const lx of [-4.0, -1.35, 1.35, 4.0]) {
        const boom = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 1.15), galvSteelMat);
        boom.position.set(lx, 6.82, side * 0.95);
        const lampHood = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.16, 0.28), poleMat);
        lampHood.position.set(lx, 6.92, side * 1.48);
        g.add(boom, lampHood);
      }
    }

    root.add(g);
  }

  // 5. Ocean Drive Sidewalk Cafés & Tropical Bougainvillea Planters (exact blueprint coords!)
  const fallbackCafesRoot = new THREE.Group();
  const fallbackPlantersRoot = new THREE.Group();
  const fallbackBenchesRoot = new THREE.Group();
  const fallbackHydrantsRoot = new THREE.Group();
  root.add(fallbackCafesRoot, fallbackPlantersRoot, fallbackBenchesRoot, fallbackHydrantsRoot);

  const cafeGroups: THREE.Group[] = [];
  const loungerGroups: THREE.Group[] = [];
  const planterFallbackGroups: THREE.Group[] = [];
  const benchFallbackGroups: THREE.Group[] = [];
  const hydrantFallbackGroups: THREE.Group[] = [];
  const hydrantInsts: THREE.InstancedMesh[] = [];
  const benchInsts: THREE.InstancedMesh[] = [];
  const planterInsts: THREE.InstancedMesh[] = [];
  const bollardInsts: THREE.InstancedMesh[] = [bollardInst];
  // GLB street furniture is range-culled: only placements near the player are uploaded/drawn.
  const STREET_FURNITURE_RANGE = 150;
  const rangeSets: RangeInstancedSet[] = [];
  const rangeSetByInst = new Map<THREE.InstancedMesh, RangeInstancedSet>();
  // With multi-draw, every range-culled furniture part shares material batches (one draw each).
  let propBatch: SharedPropBatch | null | undefined;
  const registerRangeSet = (meshes: THREE.InstancedMesh[], matrices: THREE.Matrix4[]) => {
    if (meshes.length === 0) return;
    if (propBatch === undefined) propBatch = supportsMultiDraw() ? new SharedPropBatch(gltfStreetPropsRoot) : null;
    const set = new RangeInstancedSet(meshes, matrices, STREET_FURNITURE_RANGE, undefined, undefined, propBatch);
    rangeSets.push(set);
    for (const m of meshes) rangeSetByInst.set(m, set);
  };

  for (const sc of blueprint.sidewalkCafes) {
    const cafe = new THREE.Group();
    cafe.position.set(sc.x, sc.y, sc.z);
    const tablePost = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.78, 8), poleMat);
    tablePost.position.y = 0.39;
    cafe.add(tablePost);
    const tableTop = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.06, 14), planterStoneMat);
    tableTop.position.y = 0.78;
    tableTop.castShadow = true;
    cafe.add(tableTop);

    const umbPole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 2.5, 6), poleMat);
    umbPole.position.y = 1.25;
    cafe.add(umbPole);
    const umbTop = new THREE.Mesh(
      new THREE.ConeGeometry(1.55, 0.52, 10),
      new THREE.MeshStandardMaterial({ color: sc.color, roughness: 0.65 }),
    );
    umbTop.position.y = 2.5;
    umbTop.castShadow = true;
    cafe.add(umbTop);
    fallbackCafesRoot.add(cafe);
    cafeGroups.push(cafe);
  }

  for (const pl of blueprint.planters) {
    const planter = new THREE.Group();
    planter.position.set(pl.x, pl.y, pl.z);
    const box = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.55, 4.6), planterStoneMat);
    box.position.y = 0.28;
    box.castShadow = true;
    planter.add(box);
    const bush = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.65, 4.2), hedgeMat);
    bush.position.y = 0.78;
    bush.castShadow = true;
    planter.add(bush);
    for (let b = -1.6; b <= 1.6; b += 0.85) {
      const flower = new THREE.Mesh(new THREE.SphereGeometry(0.24, 6, 6), blossomMat);
      flower.position.set((rng() - 0.5) * 0.6, 1.05 + rng() * 0.14, b);
      planter.add(flower);
    }
    fallbackPlantersRoot.add(planter);
    planterFallbackGroups.push(planter);
  }

  // 6. Park Benches in Palm Plaza & along the Boardwalk + Fire Hydrants at street corners
  for (const bc of blueprint.benches) {
    const bench = new THREE.Group();
    bench.position.set(bc.x, bc.y, bc.z);
    bench.rotation.y = bc.yaw;
    const seat = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.1, 0.56), woodBenchMat);
    seat.position.y = 0.48;
    seat.castShadow = true;
    const back = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.42, 0.08), woodBenchMat);
    back.position.set(0, 0.78, 0.24);
    back.rotation.x = -0.15;
    bench.add(seat, back);
    for (const lx of [-0.85, 0.85]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.48, 0.5), poleMat);
      leg.position.set(lx, 0.24, 0);
      bench.add(leg);
    }
    fallbackBenchesRoot.add(bench);
    benchFallbackGroups.push(bench);
  }

  // Fire hydrants near avenue corners
  for (const hy of blueprint.hydrants) {
    const hyd = new THREE.Group();
    hyd.position.set(hy.x, hy.y, hy.z);
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 0.72, 8), hydrantMat);
    cyl.position.y = 0.36;
    cyl.castShadow = true;
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), hydrantMat);
    cap.position.y = 0.74;
    hyd.add(cyl, cap);
    fallbackHydrantsRoot.add(hyd);
    hydrantFallbackGroups.push(hyd);
  }

  // 6b. Beach Loungers & Colorful Towels resting flush on the sculpted Sol Beach dunes
  const fallbackLoungersRoot = new THREE.Group();
  root.add(fallbackLoungersRoot);
  const gltfStreetPropsRoot = new THREE.Group();
  root.add(gltfStreetPropsRoot);

  const loungerFrameMat = new THREE.MeshStandardMaterial({ color: 0xf4f6fa, roughness: 0.45 });
  for (const lg of blueprint.loungers) {
    const towelMat = new THREE.MeshStandardMaterial({ color: lg.color, roughness: 0.86 });
    const lounger = new THREE.Group();
    lounger.position.set(lg.x, lg.y, lg.z);
    lounger.rotation.y = lg.yaw;
    const slopeX = getGroundHeight(lg.x + 1, lg.z) - getGroundHeight(lg.x - 1, lg.z);
    lounger.rotation.x = Math.atan2(slopeX, 2) * 0.65;

    const base = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.08, 1.85), loungerFrameMat);
    base.position.y = 0.24;
    const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.07, 1.45), towelMat);
    cushion.position.set(0, 0.3, 0.16);
    const backrest = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.07, 0.62), towelMat);
    backrest.position.set(0, 0.44, -0.68);
    backrest.rotation.x = 0.52;
    lounger.add(base, cushion, backrest);
    fallbackLoungersRoot.add(lounger);
    loungerGroups.push(lounger);
  }

  // 7. Additive Streetlamp Light Halos (1 THREE.Points draw call), Ground Light-Pool Decals (1 InstancedMesh!),
  //    and a Dynamic Pool of 8 REAL Three.js PointLights tracking the 8 closest lamps to the player at night!
  const slCount = blueprint.streetLights.length;
  const haloPositions = new Float32Array(slCount * 3);
  const haloColors = new Float32Array(slCount * 3);
  const haloTmpCol = new THREE.Color();

  // Precomputed world-space lamp head positions for ultra-fast nearest-8 PointLight assignment every frame
  const lampHeads: { x: number; y: number; z: number; color: number }[] = [];

  const poolGeo = new THREE.PlaneGeometry(17, 17);
  poolGeo.rotateX(-Math.PI * 0.5);
  const poolMat = new THREE.MeshBasicMaterial({
    map: createLampPoolTexture(),
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  const groundPoolsInst = new THREE.InstancedMesh(poolGeo, poolMat, Math.max(1, slCount));
  groundPoolsInst.frustumCulled = false;
  groundPoolsInst.visible = false;

  const naturalWarmWhite = new THREE.Color(0xfff1d8);
  for (let i = 0; i < slCount; i++) {
    const sl = blueprint.streetLights[i];
    const dx = Math.sin(sl.yaw) * 1.45;
    const dz = Math.cos(sl.yaw) * 1.45;
    const hx = sl.x + dx;
    const hy = sl.y + 6.45;
    const hz = sl.z + dz;
    lampHeads.push({ x: hx, y: hy, z: hz, color: sl.color });

    haloPositions[i * 3 + 0] = hx;
    haloPositions[i * 3 + 1] = hy;
    haloPositions[i * 3 + 2] = hz;
    // Blend fixture tint toward natural warm-white LED/sodium so street lighting looks grounded, not cartoon neon
    haloTmpCol.setHex(sl.color).lerp(naturalWarmWhite, 0.45);
    haloColors[i * 3 + 0] = haloTmpCol.r;
    haloColors[i * 3 + 1] = haloTmpCol.g;
    haloColors[i * 3 + 2] = haloTmpCol.b;

    // Subtle ground spill pool directly on the street/sidewalk beneath each lamp head
    const gy = getGroundHeight(hx, hz) + 0.09;
    dummy.position.set(hx, gy, hz);
    dummy.quaternion.copy(alignToTerrain(hx, hz, 0));
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    groundPoolsInst.setMatrixAt(i, dummy.matrix);
    groundPoolsInst.setColorAt(i, haloTmpCol);
  }
  groundPoolsInst.instanceMatrix.needsUpdate = true;
  if (groundPoolsInst.instanceColor) groundPoolsInst.instanceColor.needsUpdate = true;
  root.add(groundPoolsInst);

  // Pool of 4 real dynamic PointLights that naturally light up roads, cars, sidewalks, terraces & peds at dusk/night.
  // Keep `.visible` constant during gameplay (only changed in applyGraphicsOptions) and modulate `.intensity` so
  // Three.js never triggers synchronous mid-game GLSL shader recompilations or Metal PSO leaks!
  const STREET_POINT_LIGHT_COUNT = 4;
  const streetPointLights: THREE.PointLight[] = [];
  for (let i = 0; i < STREET_POINT_LIGHT_COUNT; i++) {
    const pl = new THREE.PointLight(0xfff0d4, 0, 24, 1.75);
    pl.visible = false;
    root.add(pl);
    streetPointLights.push(pl);
  }
  const nearestLampIdx = new Int32Array(STREET_POINT_LIGHT_COUNT);
  const nearestLampDistSq = new Float32Array(STREET_POINT_LIGHT_COUNT);

  const haloGeo = new THREE.BufferGeometry();
  haloGeo.setAttribute('position', new THREE.BufferAttribute(haloPositions, 3));
  haloGeo.setAttribute('color', new THREE.BufferAttribute(haloColors, 3));
  const haloPointsMat = new THREE.PointsMaterial({
    map: glowTex,
    vertexColors: true,
    transparent: true,
    opacity: 0.0,
    size: 2.2,
    sizeAttenuation: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const haloPoints = new THREE.Points(haloGeo, haloPointsMat);
  root.add(haloPoints);

  // 8. Coastal Seagulls soaring lazily above Sol Beach, South Pier, and Marina Cove
  const gullMat = new THREE.MeshStandardMaterial({ color: 0xf4f7fb, roughness: 0.6 });
  const wingGeo = new THREE.BoxGeometry(0.65, 0.04, 0.2);
  const bodyGeo = new THREE.CapsuleGeometry(0.08, 0.32, 4, 6);
  bodyGeo.rotateX(Math.PI * 0.5);

  const gullFlocks = [
    { cx: 225, cz: SOUTH_PIER.centerZ, r: 34, alt: 19 },
    { cx: 195, cz: 35, r: 42, alt: 24 },
    { cx: 195, cz: -75, r: 38, alt: 22 },
    { cx: -10, cz: 215, r: 36, alt: 21 },
  ];

  for (let i = 0; i < 12; i++) {
    const flock = gullFlocks[i % gullFlocks.length];
    const g = new THREE.Group();
    const bMesh = new THREE.Mesh(bodyGeo, gullMat);
    const lWing = new THREE.Mesh(wingGeo, gullMat);
    lWing.position.x = -0.34;
    const rWing = new THREE.Mesh(wingGeo, gullMat);
    rWing.position.x = 0.34;
    g.add(bMesh, lWing, rWing);
    root.add(g);

    seagulls.push({
      group: g,
      leftWing: lWing,
      rightWing: rWing,
      centerX: flock.cx + (rng() - 0.5) * 18,
      centerZ: flock.cz + (rng() - 0.5) * 18,
      radius: flock.r + (rng() - 0.5) * 14,
      altitude: flock.alt + (rng() - 0.5) * 8,
      speed: 0.28 + rng() * 0.16,
      phase: rng() * Math.PI * 2,
    });
  }

  scene.add(root);

  const disposeSubtree = (obj: THREE.Object3D) => {
    if (obj.parent) obj.parent.remove(obj);
    obj.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
  };

  const instanceGltfProp = (
    src: THREE.Group,
    transforms: { x: number; y: number; z: number; yaw?: number }[],
    outInsts?: THREE.InstancedMesh[],
  ): number => {
    if (transforms.length === 0) return 0;
    src.updateMatrixWorld(true);
    const matrices = transforms.map((t) => {
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(0, t.yaw ?? 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      return dummy.matrix.clone();
    });
    const meshes: THREE.InstancedMesh[] = [];
    src.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const geo = obj.geometry.clone();
      geo.applyMatrix4(obj.matrixWorld);
      const inst = new THREE.InstancedMesh(geo, obj.material, transforms.length);
      inst.castShadow = false;
      inst.receiveShadow = true;
      gltfStreetPropsRoot.add(inst);
      outInsts?.push(inst);
      meshes.push(inst);
    });
    registerRangeSet(meshes, matrices);
    return meshes.length;
  };

  interface CulledInstPropGroup {
    entries: Array<{ x: number; z: number; matrix: THREE.Matrix4; color?: THREE.Color; visible: boolean }>;
    maxDistSq: number;
    meshes: Array<{ inst: THREE.InstancedMesh; useInstanceColor: boolean }>;
    dirty: boolean;
  }
  const culledInstPropGroups: CulledInstPropGroup[] = [];

  interface InstancedTrafficSignalSystem {
    intersections: Array<{
      x: number;
      z: number;
      phaseOffset: number;
      nsMatrix: THREE.Matrix4;
      ewMatrix: THREE.Matrix4;
      visible: boolean;
      lastNsCode: number;
      lastEwCode: number;
    }>;
    staticMeshes: THREE.InstancedMesh[];
    redInst: THREE.InstancedMesh | null;
    amberInst: THREE.InstancedMesh | null;
    greenInst: THREE.InstancedMesh | null;
    visibleIndices: number[];
    dirty: boolean;
    lastBoost: number;
  }
  let instancedSignals: InstancedTrafficSignalSystem | null = null;
  const sigTmpColor = new THREE.Color();

  let gfxPropScaleSq = 1.0;
  let gfxStreetPropsEnabled = true;
  let gfxBirdsEnabled = true;
  let lastSignNight = -999;

  return {
    root,
    applyPhotoTextures(textures: LoadedGameAssets['textures']) {
      const disposedFallback = new Set<THREE.Texture>();
      const releaseOld = (tex: THREE.Texture | null | undefined, replacement: THREE.Texture) => {
        if (!tex || tex === replacement || disposedFallback.has(tex)) return;
        disposedFallback.add(tex);
        const img = tex.image as unknown;
        if (typeof HTMLCanvasElement !== 'undefined' && img instanceof HTMLCanvasElement) {
          img.width = 0;
          img.height = 0;
        }
        tex.dispose();
      };
      // Upgrade all 64 city block sidewalks & granite curbs from synthetic canvas fills to real Poly Haven PBR!
      if (textures.sidewalk) {
        for (const [style, tint, rough, normScale] of [
          ['coastal', 0xd8d2c6, 0.9, 1.05],
          ['urban', 0xbcc0c5, 0.93, 1.08],
          ['gritty', 0x8f8c84, 0.97, 1.35],
        ] as const) {
          const m = sidewalkTopMats[style];
          releaseOld(m.map, textures.sidewalk.map);
          releaseOld(m.normalMap, textures.sidewalk.normalMap);
          releaseOld(m.roughnessMap, textures.sidewalk.roughnessMap);
          m.map = textures.sidewalk.map;
          m.normalMap = textures.sidewalk.normalMap;
          m.normalScale.set(normScale, normScale);
          m.roughnessMap = textures.sidewalk.roughnessMap;
          m.roughness = rough;
          m.color.setHex(tint);
          m.needsUpdate = true;
        }
        releaseOld(curbEdgeMat.map, textures.sidewalk.map);
        releaseOld(curbEdgeMat.normalMap, textures.sidewalk.normalMap);
        releaseOld(curbEdgeMat.roughnessMap, textures.sidewalk.roughnessMap);
        curbEdgeMat.map = textures.sidewalk.map;
        curbEdgeMat.normalMap = textures.sidewalk.normalMap;
        curbEdgeMat.roughnessMap = textures.sidewalk.roughnessMap;
        curbEdgeMat.color.setHex(0xa8abb2);
        curbEdgeMat.needsUpdate = true;
      }
      if (textures.sidewalk) {
        const med = sidewalkTopMats.mediterranean;
        releaseOld(med.map, textures.sidewalk.map);
        releaseOld(med.normalMap, textures.sidewalk.normalMap);
        releaseOld(med.roughnessMap, textures.sidewalk.roughnessMap);
        med.map = textures.sidewalk.map;
        med.normalMap = textures.sidewalk.normalMap;
        med.normalScale.set(0.45, 0.45);
        med.roughnessMap = textures.sidewalk.roughnessMap;
        med.roughness = 0.88;
        med.color.setHex(0xe8dfd0);
        med.needsUpdate = true;
      }
    },
    applyGraphicsOptions(opts: StreetPropsGraphicsOptions) {
      gfxPropScaleSq = opts.propScale * opts.propScale;
      gfxStreetPropsEnabled = opts.streetProps;
      gfxBirdsEnabled = opts.fountainsAndBirds;

      gltfStreetPropsRoot.visible = opts.streetProps;
      fallbackSignalsRoot.visible = opts.streetProps;
      fallbackCafesRoot.visible = opts.streetProps;
      fallbackPlantersRoot.visible = opts.streetProps;
      fallbackBenchesRoot.visible = opts.streetProps;
      fallbackHydrantsRoot.visible = opts.streetProps;
      fallbackLoungersRoot.visible = opts.streetProps;
      bollardInst.visible = opts.streetProps;
      haloPoints.visible = opts.streetProps;
      groundPoolsInst.visible = opts.streetProps;
      for (const pl of streetPointLights) {
        if (!opts.streetProps) {
          pl.visible = false;
          pl.intensity = 0;
        }
      }
      for (let i = 0; i < culledInstPropGroups.length; i++) {
        culledInstPropGroups[i].dirty = true;
      }
      if (instancedSignals) {
        instancedSignals.dirty = true;
      }

      if (!opts.fountainsAndBirds) {
        for (const gull of seagulls) {
          gull.group.visible = false;
        }
      }
    },
    attachGltfProps(propsMap: Map<InteriorPropKind, THREE.Group>) {
      const tintCache = new Map<string, THREE.MeshStandardMaterial>();
      const getTinted = (m: THREE.MeshStandardMaterial, colorHex: number): THREE.MeshStandardMaterial => {
        const key = `${m.uuid}:${colorHex}`;
        let cached = tintCache.get(key);
        if (!cached) {
          cached = m.clone();
          cached.color.setHex(colorHex);
          tintCache.set(key, cached);
        }
        return cached;
      };

      const loungerSrc = propsMap.get('prop_beach_lounger');
      if (loungerSrc) {
        loungerGroups.length = 0;
        for (const lg of blueprint.loungers) {
          const inst = loungerSrc.clone(true);
          inst.position.set(lg.x, lg.y, lg.z);
          inst.rotation.y = lg.yaw;
          const slopeX = getGroundHeight(lg.x + 1, lg.z) - getGroundHeight(lg.x - 1, lg.z);
          inst.rotation.x = Math.atan2(slopeX, 2) * 0.65;
          inst.traverse((obj) => {
            if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
              if (/TintTowel/i.test(obj.material.name)) {
                obj.material = getTinted(obj.material, lg.color);
              }
            }
          });
          gltfStreetPropsRoot.add(inst);
          loungerGroups.push(inst);
          culledProps.push({ obj: inst, x: lg.x, z: lg.z, maxDistSq: 135 * 135 });
        }
        disposeSubtree(fallbackLoungersRoot);
      }

      // Batch all untinted street furniture (benches, fire hydrants, planters) into InstancedMeshes!
      const benchSrc = propsMap.get('prop_park_bench');
      if (benchSrc && instanceGltfProp(benchSrc, blueprint.benches, benchInsts) > 0) {
        benchFallbackGroups.length = 0;
        disposeSubtree(fallbackBenchesRoot);
      }

      const hydrantSrc = propsMap.get('prop_fire_hydrant');
      if (hydrantSrc && instanceGltfProp(hydrantSrc, blueprint.hydrants, hydrantInsts) > 0) {
        hydrantFallbackGroups.length = 0;
        disposeSubtree(fallbackHydrantsRoot);
      }

      const planterSrc = propsMap.get('prop_bougainvillea_planter');
      if (planterSrc && instanceGltfProp(planterSrc, blueprint.planters, planterInsts) > 0) {
        planterFallbackGroups.length = 0;
        disposeSubtree(fallbackPlantersRoot);
      }

      const cafeSrc = propsMap.get('prop_sidewalk_cafe');
      if (cafeSrc) {
        cafeGroups.length = 0;
        for (const sc of blueprint.sidewalkCafes) {
          const inst = cafeSrc.clone(true);
          inst.position.set(sc.x, sc.y, sc.z);
          inst.traverse((obj) => {
            if (!(obj instanceof THREE.Mesh)) return;
            obj.castShadow = false;
            obj.receiveShadow = true;
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            const cloned = mats.map((m) =>
              m instanceof THREE.MeshStandardMaterial && /TintCanopy/i.test(m.name)
                ? getTinted(m, sc.color)
                : m,
            );
            obj.material = Array.isArray(obj.material) ? cloned : cloned[0];
          });
          gltfStreetPropsRoot.add(inst);
          cafeGroups.push(inst);
          culledProps.push({ obj: inst, x: sc.x, z: sc.z, maxDistSq: 145 * 145 });
        }
        disposeSubtree(fallbackCafesRoot);
      }

      // 5 New Real-City Streetscape Blender GLBs: Restaurant Terraces, Bus Shelters, Bike Racks, Parking Meters & Trash Bins!
      // Instance all 81 terrace patios (1,053 meshes -> 13 InstancedMeshes with per-patio canopy instanceColor!)
      const terraceSrc = propsMap.get('prop_terrace_patio');
      if (terraceSrc && blueprint.terracePatios.length > 0) {
        terraceSrc.updateMatrixWorld(true);
        const entries = blueprint.terracePatios.map((tp) => {
          dummy.position.set(tp.x, tp.y, tp.z);
          dummy.rotation.set(0, tp.yaw, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          return {
            x: tp.x,
            z: tp.z,
            matrix: dummy.matrix.clone(),
            color: new THREE.Color(tp.color),
            visible: false,
          };
        });
        let sharedCandleMat: THREE.MeshStandardMaterial | null = null;
        const meshes: Array<{ inst: THREE.InstancedMesh; useInstanceColor: boolean }> = [];
        terraceSrc.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          const geo = obj.geometry.clone();
          geo.applyMatrix4(obj.matrixWorld);
          const rawMat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
          let mat: THREE.Material = rawMat;
          let useInstanceColor = false;
          if (rawMat instanceof THREE.MeshStandardMaterial) {
            if (/TintCanopy/i.test(rawMat.name)) {
              const base = rawMat.clone();
              base.color.setHex(0xffffff);
              mat = base;
              useInstanceColor = true;
            } else if (/TerraceGlow/i.test(rawMat.name)) {
              if (!sharedCandleMat) {
                sharedCandleMat = rawMat.clone();
                signMaterials.push(sharedCandleMat);
              }
              mat = sharedCandleMat;
            }
          }
          const inst = new THREE.InstancedMesh(geo, mat, entries.length);
          inst.castShadow = false;
          inst.receiveShadow = true;
          inst.frustumCulled = false;
          inst.count = 0;
          inst.visible = false;
          gltfStreetPropsRoot.add(inst);
          meshes.push({ inst, useInstanceColor });
        });
        if (meshes.length > 0) {
          culledInstPropGroups.push({ entries, maxDistSq: 165 * 165, meshes, dirty: true });
        }
      }

      // Instance all 14 bus shelters (84 meshes -> 6 InstancedMeshes, distance-culled at 180m!)
      const shelterSrc = propsMap.get('prop_bus_shelter');
      if (shelterSrc && blueprint.busShelters.length > 0) {
        shelterSrc.updateMatrixWorld(true);
        const entries = blueprint.busShelters.map((bs) => {
          dummy.position.set(bs.x, bs.y, bs.z);
          dummy.rotation.set(0, bs.yaw, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          return {
            x: bs.x,
            z: bs.z,
            matrix: dummy.matrix.clone(),
            visible: false,
          };
        });
        let sharedAdMat: THREE.MeshStandardMaterial | null = null;
        const meshes: Array<{ inst: THREE.InstancedMesh; useInstanceColor: boolean }> = [];
        shelterSrc.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          const geo = obj.geometry.clone();
          geo.applyMatrix4(obj.matrixWorld);
          const rawMat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
          let mat: THREE.Material = rawMat;
          if (rawMat instanceof THREE.MeshStandardMaterial && /ShelterGlow/i.test(rawMat.name)) {
            if (!sharedAdMat) {
              sharedAdMat = rawMat.clone();
              signMaterials.push(sharedAdMat);
            }
            mat = sharedAdMat;
          }
          const inst = new THREE.InstancedMesh(geo, mat, entries.length);
          inst.castShadow = false;
          inst.receiveShadow = true;
          inst.frustumCulled = false;
          inst.count = 0;
          inst.visible = false;
          gltfStreetPropsRoot.add(inst);
          meshes.push({ inst, useInstanceColor: false });
        });
        if (meshes.length > 0) {
          culledInstPropGroups.push({ entries, maxDistSq: 180 * 180, meshes, dirty: true });
        }
      }

      const bikeRackSrc = propsMap.get('prop_bike_rack');
      if (bikeRackSrc && blueprint.bikeRacks.length > 0) {
        instanceGltfProp(bikeRackSrc, blueprint.bikeRacks);
      }

      const meterSrc = propsMap.get('prop_parking_meter');
      if (meterSrc && blueprint.parkingMeters.length > 0) {
        instanceGltfProp(meterSrc, blueprint.parkingMeters);
      }

      const trashSrc = propsMap.get('prop_trash_bin');
      if (trashSrc && blueprint.trashBins.length > 0) {
        instanceGltfProp(trashSrc, blueprint.trashBins);
      }

      const bollardSrc = propsMap.get('prop_bollard');
      if (bollardSrc && bollardMatrices.length > 0) {
        bollardSrc.updateMatrixWorld(true);
        const newBollards: THREE.InstancedMesh[] = [];
        bollardSrc.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          const geo = obj.geometry.clone();
          geo.applyMatrix4(obj.matrixWorld);
          const inst = new THREE.InstancedMesh(geo, obj.material, bollardMatrices.length);
          inst.castShadow = false;
          inst.receiveShadow = true;
          gltfStreetPropsRoot.add(inst);
          newBollards.push(inst);
        });
        if (newBollards.length > 0) {
          registerRangeSet(newBollards, bollardMatrices.map((m) => m.clone()));
          bollardInsts.length = 0;
          bollardInsts.push(...newBollards);
          disposeSubtree(bollardInst);
        }
      }

      // Instance all 61 traffic signal intersections x 2 arms (854 meshes + 366 cloned mats -> 7 InstancedMeshes!)
      const signalSrc = propsMap.get('prop_traffic_signal');
      if (signalSrc && blueprint.trafficSignals.length > 0) {
        signals.length = 0;
        // Remove old fallback signal entries from culledProps before disposing fallbackSignalsRoot
        for (let i = culledProps.length - 1; i >= 0; i--) {
          if (culledProps[i].obj.parent === fallbackSignalsRoot) {
            culledProps.splice(i, 1);
          }
        }
        signalSrc.updateMatrixWorld(true);
        const maxArms = blueprint.trafficSignals.length * 2;
        const intersections = blueprint.trafficSignals.map((sigSpec) => {
          dummy.position.set(sigSpec.x, sigSpec.y, sigSpec.z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          const nsMatrix = dummy.matrix.clone();
          dummy.rotation.set(0, -Math.PI * 0.5, 0);
          dummy.updateMatrix();
          const ewMatrix = dummy.matrix.clone();
          return {
            x: sigSpec.x,
            z: sigSpec.z,
            phaseOffset: sigSpec.phaseOffset,
            nsMatrix,
            ewMatrix,
            visible: false,
            lastNsCode: -1,
            lastEwCode: -1,
          };
        });

        const staticMeshes: THREE.InstancedMesh[] = [];
        let redInst: THREE.InstancedMesh | null = null;
        let amberInst: THREE.InstancedMesh | null = null;
        let greenInst: THREE.InstancedMesh | null = null;

        signalSrc.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          const geo = obj.geometry.clone();
          geo.applyMatrix4(obj.matrixWorld);
          const rawMat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
          const matName = rawMat && 'name' in rawMat ? rawMat.name : '';
          if (/SigRed/i.test(matName)) {
            const m = new THREE.MeshBasicMaterial({ color: 0xffffff });
            const inst = new THREE.InstancedMesh(geo, m, maxArms);
            inst.frustumCulled = false;
            inst.count = 0;
            inst.visible = false;
            gltfStreetPropsRoot.add(inst);
            redInst = inst;
          } else if (/SigAmber/i.test(matName)) {
            const m = new THREE.MeshBasicMaterial({ color: 0xffffff });
            const inst = new THREE.InstancedMesh(geo, m, maxArms);
            inst.frustumCulled = false;
            inst.count = 0;
            inst.visible = false;
            gltfStreetPropsRoot.add(inst);
            amberInst = inst;
          } else if (/SigGreen/i.test(matName)) {
            const m = new THREE.MeshBasicMaterial({ color: 0xffffff });
            const inst = new THREE.InstancedMesh(geo, m, maxArms);
            inst.frustumCulled = false;
            inst.count = 0;
            inst.visible = false;
            gltfStreetPropsRoot.add(inst);
            greenInst = inst;
          } else {
            const inst = new THREE.InstancedMesh(geo, rawMat, maxArms);
            inst.castShadow = false;
            inst.receiveShadow = true;
            inst.frustumCulled = false;
            inst.count = 0;
            inst.visible = false;
            gltfStreetPropsRoot.add(inst);
            staticMeshes.push(inst);
          }
        });

        instancedSignals = {
          intersections,
          staticMeshes,
          redInst,
          amberInst,
          greenInst,
          visibleIndices: [],
          dirty: true,
          lastBoost: -1,
        };
        disposeSubtree(fallbackSignalsRoot);
      }
    },
    markPropBroken(
      kind: DestructiblePropKind,
      index: number,
      x: number,
      y: number,
      z: number,
      yaw: number,
      nx = 0,
      nz = 1,
    ) {
      const nLen = Math.hypot(nx, nz) || 1;
      const ux = nx / nLen;
      const uz = nz / nLen;

      if (kind === 'hydrant') {
        // Sheared fire hydrant stump
        dummy.position.set(x, y, z);
        dummy.rotation.set(0.22 * uz, yaw, -0.22 * ux);
        dummy.scale.set(0.92, 0.36, 0.92);
      } else {
        // Tipped-over street furniture / bollard / cafe / lounger / planter
        dummy.position.set(x + ux * 0.45, y + 0.14, z + uz * 0.45);
        dummy.rotation.set(1.38 * uz, yaw, -1.38 * ux);
        dummy.scale.set(kind === 'planter' ? 0.72 : 0.92, kind === 'planter' ? 0.52 : 0.92, 0.92);
      }
      dummy.updateMatrix();

      const updateGroup = (groups: THREE.Group[]) => {
        const g = groups[index];
        if (!g) return;
        g.position.copy(dummy.position);
        g.rotation.copy(dummy.rotation);
        g.scale.copy(dummy.scale);
      };
      const updateInsts = (insts: THREE.InstancedMesh[]) => {
        const rangeSet = insts.length > 0 ? rangeSetByInst.get(insts[0]) : undefined;
        if (rangeSet) {
          rangeSet.setMatrix(index, dummy.matrix);
          return;
        }
        for (const inst of insts) {
          if (index >= 0 && index < inst.count) {
            inst.setMatrixAt(index, dummy.matrix);
            inst.instanceMatrix.needsUpdate = true;
          }
        }
      };

      if (kind === 'cafe') updateGroup(cafeGroups);
      else if (kind === 'lounger') updateGroup(loungerGroups);
      else if (kind === 'hydrant') {
        if (hydrantInsts.length > 0) updateInsts(hydrantInsts);
        else updateGroup(hydrantFallbackGroups);
      } else if (kind === 'bench') {
        if (benchInsts.length > 0) updateInsts(benchInsts);
        else updateGroup(benchFallbackGroups);
      } else if (kind === 'planter') {
        if (planterInsts.length > 0) updateInsts(planterInsts);
        else updateGroup(planterFallbackGroups);
      } else if (kind === 'bollard') {
        updateInsts(bollardInsts);
      }
    },
    update(elapsed: number, nightFactor: number, focusX = 0, focusZ = 0) {
      for (let i = 0; i < rangeSets.length; i++) rangeSets[i].update(focusX, focusZ);
      // Distance-cull small street furniture & distant traffic signals beyond visual detail range!
      if (gfxStreetPropsEnabled) {
        for (let i = 0; i < culledProps.length; i++) {
          const cp = culledProps[i];
          const dx = cp.x - focusX;
          const dz = cp.z - focusZ;
          cp.obj.visible = dx * dx + dz * dz < cp.maxDistSq * gfxPropScaleSq;
        }

        // Distance-cull instanced terrace patios & bus shelters (repack GPU buffers ONLY when visibility changes!)
        for (let gi = 0; gi < culledInstPropGroups.length; gi++) {
          const grp = culledInstPropGroups[gi];
          const limSq = grp.maxDistSq * gfxPropScaleSq;
          let changed = grp.dirty;
          for (let ei = 0; ei < grp.entries.length; ei++) {
            const e = grp.entries[ei];
            const dx = e.x - focusX;
            const dz = e.z - focusZ;
            const vis = dx * dx + dz * dz < limSq;
            if (vis !== e.visible) {
              e.visible = vis;
              changed = true;
            }
          }
          if (changed) {
            grp.dirty = false;
            for (let mi = 0; mi < grp.meshes.length; mi++) {
              const { inst, useInstanceColor } = grp.meshes[mi];
              let count = 0;
              for (let ei = 0; ei < grp.entries.length; ei++) {
                const e = grp.entries[ei];
                if (!e.visible) continue;
                inst.setMatrixAt(count, e.matrix);
                if (useInstanceColor && e.color) {
                  inst.setColorAt(count, e.color);
                }
                count++;
              }
              inst.count = count;
              inst.visible = count > 0;
              if (count > 0) {
                inst.instanceMatrix.needsUpdate = true;
                if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
              }
            }
          }
        }

        // Live 4-phase traffic signal cycle synchronized with TrafficSignalController (N-S vs E-W + All-Red!)
        const boost = 0.95 + nightFactor * 0.75;
        if (instancedSignals) {
          const sys = instancedSignals;
          const sigLimSq = 175 * 175 * gfxPropScaleSq;
          let visChanged = sys.dirty;
          for (let i = 0; i < sys.intersections.length; i++) {
            const inter = sys.intersections[i];
            const dx = inter.x - focusX;
            const dz = inter.z - focusZ;
            const vis = dx * dx + dz * dz < sigLimSq;
            if (vis !== inter.visible) {
              inter.visible = vis;
              visChanged = true;
            }
          }
          if (visChanged) {
            sys.dirty = false;
            sys.visibleIndices.length = 0;
            for (let i = 0; i < sys.intersections.length; i++) {
              const inter = sys.intersections[i];
              if (!inter.visible) continue;
              const slot = sys.visibleIndices.length;
              sys.visibleIndices.push(i);
              const nsIdx = slot * 2;
              const ewIdx = nsIdx + 1;
              for (let sm = 0; sm < sys.staticMeshes.length; sm++) {
                sys.staticMeshes[sm].setMatrixAt(nsIdx, inter.nsMatrix);
                sys.staticMeshes[sm].setMatrixAt(ewIdx, inter.ewMatrix);
              }
              sys.redInst?.setMatrixAt(nsIdx, inter.nsMatrix);
              sys.redInst?.setMatrixAt(ewIdx, inter.ewMatrix);
              sys.amberInst?.setMatrixAt(nsIdx, inter.nsMatrix);
              sys.amberInst?.setMatrixAt(ewIdx, inter.ewMatrix);
              sys.greenInst?.setMatrixAt(nsIdx, inter.nsMatrix);
              sys.greenInst?.setMatrixAt(ewIdx, inter.ewMatrix);
              inter.lastNsCode = -1;
              inter.lastEwCode = -1;
            }
            const armCount = sys.visibleIndices.length * 2;
            for (let sm = 0; sm < sys.staticMeshes.length; sm++) {
              const m = sys.staticMeshes[sm];
              m.count = armCount;
              m.visible = armCount > 0;
              if (armCount > 0) m.instanceMatrix.needsUpdate = true;
            }
            for (const lens of [sys.redInst, sys.amberInst, sys.greenInst]) {
              if (!lens) continue;
              lens.count = armCount;
              lens.visible = armCount > 0;
              if (armCount > 0) lens.instanceMatrix.needsUpdate = true;
            }
          }

          if (sys.visibleIndices.length > 0) {
            const boostChanged = Math.abs(boost - sys.lastBoost) > 0.015;
            if (boostChanged) sys.lastBoost = boost;
            let colorsDirty = false;
            for (let slot = 0; slot < sys.visibleIndices.length; slot++) {
              const inter = sys.intersections[sys.visibleIndices[slot]];
              const phase = evaluateSignalPhase(elapsed, inter.phaseOffset);
              const nsCode = phase.nsLight === 'green' ? 2 : phase.nsLight === 'yellow' ? 1 : 0;
              const ewCode = phase.ewLight === 'green' ? 2 : phase.ewLight === 'yellow' ? 1 : 0;
              if (!boostChanged && nsCode === inter.lastNsCode && ewCode === inter.lastEwCode) continue;
              inter.lastNsCode = nsCode;
              inter.lastEwCode = ewCode;
              colorsDirty = true;

              const nsIdx = slot * 2;
              const ewIdx = nsIdx + 1;
              if (sys.redInst) {
                sigTmpColor.setRGB(nsCode === 0 ? 1.15 * boost : 0.14, nsCode === 0 ? 0.14 * boost : 0.03, nsCode === 0 ? 0.12 * boost : 0.03);
                sys.redInst.setColorAt(nsIdx, sigTmpColor);
                sigTmpColor.setRGB(ewCode === 0 ? 1.15 * boost : 0.14, ewCode === 0 ? 0.14 * boost : 0.03, ewCode === 0 ? 0.12 * boost : 0.03);
                sys.redInst.setColorAt(ewIdx, sigTmpColor);
              }
              if (sys.amberInst) {
                sigTmpColor.setRGB(nsCode === 1 ? 1.15 * boost : 0.16, nsCode === 1 ? 0.78 * boost : 0.11, nsCode === 1 ? 0.08 * boost : 0.02);
                sys.amberInst.setColorAt(nsIdx, sigTmpColor);
                sigTmpColor.setRGB(ewCode === 1 ? 1.15 * boost : 0.16, ewCode === 1 ? 0.78 * boost : 0.11, ewCode === 1 ? 0.08 * boost : 0.02);
                sys.amberInst.setColorAt(ewIdx, sigTmpColor);
              }
              if (sys.greenInst) {
                sigTmpColor.setRGB(nsCode === 2 ? 0.12 * boost : 0.02, nsCode === 2 ? 1.15 * boost : 0.13, nsCode === 2 ? 0.44 * boost : 0.06);
                sys.greenInst.setColorAt(nsIdx, sigTmpColor);
                sigTmpColor.setRGB(ewCode === 2 ? 0.12 * boost : 0.02, ewCode === 2 ? 1.15 * boost : 0.13, ewCode === 2 ? 0.44 * boost : 0.06);
                sys.greenInst.setColorAt(ewIdx, sigTmpColor);
              }
            }
            if (colorsDirty) {
              if (sys.redInst?.instanceColor) sys.redInst.instanceColor.needsUpdate = true;
              if (sys.amberInst?.instanceColor) sys.amberInst.instanceColor.needsUpdate = true;
              if (sys.greenInst?.instanceColor) sys.greenInst.instanceColor.needsUpdate = true;
            }
          }
        } else {
          for (const sig of signals) {
            if (!sig.group.visible) continue;
            const phase = evaluateSignalPhase(elapsed, sig.phaseOffset);
            sig.nsGreenMat.emissiveIntensity = phase.nsLight === 'green' ? boost : 0.05;
            sig.nsAmberMat.emissiveIntensity = phase.nsLight === 'yellow' ? boost : 0.05;
            sig.nsRedMat.emissiveIntensity = phase.nsLight === 'red' ? boost : 0.05;
            sig.ewGreenMat.emissiveIntensity = phase.ewLight === 'green' ? boost : 0.05;
            sig.ewAmberMat.emissiveIntensity = phase.ewLight === 'yellow' ? boost : 0.05;
            sig.ewRedMat.emissiveIntensity = phase.ewLight === 'red' ? boost : 0.05;
          }
        }
      }

      // Gently illuminate signage & streetlamps once dusk arrives (never blasting fake glare during sunny daytime!)
      if (Math.abs(nightFactor - lastSignNight) > 0.002) {
        lastSignNight = nightFactor;
        const signGlow = 0.15 + nightFactor * 0.72;
        for (const sm of signMaterials) {
          sm.emissiveIntensity = signGlow;
        }
      }
      const lampFade = Math.max(0, Math.min(1, (nightFactor - 0.28) / 0.45));
      const lampsActive = lampFade > 0.01;
      haloPoints.visible = gfxStreetPropsEnabled && lampsActive;
      if (haloPoints.visible) {
        haloPointsMat.opacity = lampFade * 0.28;
        haloPointsMat.size = 1.4 + lampFade * 1.2;
      }
      groundPoolsInst.visible = gfxStreetPropsEnabled && lampsActive;
      if (groundPoolsInst.visible) {
        poolMat.opacity = lampFade * 0.42;
      }

      // Dynamically move the 8 pooled REAL Three.js PointLights to the 8 nearest streetlamps around the player!
      if (lampsActive && gfxStreetPropsEnabled && lampHeads.length > 0) {
        const activeCount = STREET_POINT_LIGHT_COUNT;
        const maxRangeSq = 100 * 100;
        for (let k = 0; k < activeCount; k++) {
          nearestLampIdx[k] = -1;
          nearestLampDistSq[k] = maxRangeSq;
        }
        for (let i = 0; i < lampHeads.length; i++) {
          const lh = lampHeads[i];
          const dx = lh.x - focusX;
          const dz = lh.z - focusZ;
          const dSq = dx * dx + dz * dz;
          if (dSq >= nearestLampDistSq[activeCount - 1]) continue;
          // Insert into sorted top-K nearest array
          let pos = activeCount - 1;
          while (pos > 0 && dSq < nearestLampDistSq[pos - 1]) {
            nearestLampDistSq[pos] = nearestLampDistSq[pos - 1];
            nearestLampIdx[pos] = nearestLampIdx[pos - 1];
            pos--;
          }
          nearestLampDistSq[pos] = dSq;
          nearestLampIdx[pos] = i;
        }

        const baseIntensity = lampFade * 42.0;
        for (let k = 0; k < STREET_POINT_LIGHT_COUNT; k++) {
          const pl = streetPointLights[k];
          pl.visible = true;
          const idx = nearestLampIdx[k];
          if (idx >= 0) {
            const lh = lampHeads[idx];
            pl.position.set(lh.x, lh.y - 0.35, lh.z);
            pl.color.setHex(lh.color).lerp(naturalWarmWhite, 0.45);
            // Smooth fade-out at outer edge of 100m radius so lights never pop abruptly
            const distFade = Math.max(0, 1 - Math.sqrt(nearestLampDistSq[k]) / 100);
            const intensity = baseIntensity * Math.min(1, distFade * 2.2);
            pl.intensity = intensity > 0.15 ? intensity : 0;
          } else {
            pl.intensity = 0;
          }
        }
      } else {
        for (let k = 0; k < STREET_POINT_LIGHT_COUNT; k++) {
          streetPointLights[k].visible = false;
          streetPointLights[k].intensity = 0;
        }
      }

      // Animate nearby circling coastal seagulls (distance-culled & toggleable!)
      if (gfxBirdsEnabled) {
        const GULL_DIST_SQ = 280 * 280 * gfxPropScaleSq;
        for (const gull of seagulls) {
          const dx = gull.centerX - focusX;
          const dz = gull.centerZ - focusZ;
          const vis = dx * dx + dz * dz < GULL_DIST_SQ;
          gull.group.visible = vis;
          if (!vis) continue;
          const ang = elapsed * gull.speed + gull.phase;
          const x = gull.centerX + Math.cos(ang) * gull.radius;
          const z = gull.centerZ + Math.sin(ang) * gull.radius;
          const y = gull.altitude + Math.sin(elapsed * 0.9 + gull.phase) * 1.6;
          gull.group.position.set(x, y, z);
          gull.group.rotation.y = -ang;
          gull.group.rotation.z = 0.18;
          const flap = Math.sin(elapsed * 5.2 + gull.phase * 3) * 0.38;
          gull.leftWing.rotation.z = flap;
          gull.rightWing.rotation.z = -flap;
        }
      }
    },
  };
}
