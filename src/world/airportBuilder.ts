import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CarModelKind, ClonedPerson, InteriorPropKind, NpcUniformKind } from './assets';
import {
  applyLuggagePullPose,
  applyLuggageTransferPose,
  applyPersonMannerismPose,
  createHumanRigController,
  createPersonPersonality,
  type HumanRigController,
  type PersonPersonalityProfile,
} from '../entities/humanRig';
import { AIRFIELD_BOUNDS, AIRFIELD_LAYOUT } from './cityData';
import {
  BAG_TIMING,
  BAGS_PER_FLIGHT,
  evaluateAirportSimulation,
} from './airportSimulation';
import { createVariedLuggageMesh } from './luggageVariety';

export const AIRPORT_LANDMARK_BUILDING_IDS = new Set([
  'airfield-atc-tower',
  'airfield-fuel-farm',
  'airfield-hangar-1',
  'airfield-hangar-2',
]);

export interface AirportSceneHandles {
  root: THREE.Group;
  attachProps: (propsMap: Map<InteriorPropKind, THREE.Group>) => void;
  attachActivity: (
    cloneCar: (kind: CarModelKind) => THREE.Group | null,
    clonePedestrian: (variantIndex?: number, uniform?: NpcUniformKind) => ClonedPerson | null,
  ) => void;
  update: (elapsed: number, nightFactor: number, focusX: number, focusZ: number) => void;
}

function addMerged(
  parent: THREE.Object3D,
  geos: THREE.BufferGeometry[],
  mat: THREE.Material,
  castShadow = false,
  receiveShadow = true,
): THREE.Mesh | null {
  if (geos.length === 0) return null;
  const nonIndexed = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  const merged = mergeGeometries(nonIndexed, false);
  for (const g of nonIndexed) g.dispose();
  if (!merged) return null;
  const mesh = new THREE.Mesh(merged, mat);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  parent.add(mesh);
  return mesh;
}

function pushBox(
  geos: THREE.BufferGeometry[],
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  rotY = 0,
): void {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rotY !== 0) g.rotateY(rotY);
  g.translate(x, y, z);
  geos.push(g);
}

function pushPlane(
  geos: THREE.BufferGeometry[],
  w: number,
  d: number,
  x: number,
  y: number,
  z: number,
  rotY = 0,
): void {
  const g = new THREE.PlaneGeometry(w, d);
  g.rotateX(-Math.PI * 0.5);
  if (rotY !== 0) g.rotateY(rotY);
  g.translate(x, y, z);
  geos.push(g);
}

function createRunwayAsphaltTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#24282f';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 3400; i++) {
    const x = (i * 73) % 256;
    const y = (i * 151) % 256;
    const v = 28 + ((i * 29) % 24);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    ctx.fillRect(x, y, 2, 2);
  }
  ctx.fillStyle = 'rgba(12, 14, 18, 0.24)';
  for (let y = 0; y < 256; y += 4) ctx.fillRect(0, y, 256, 1);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.03)';
  for (let x = 0; x < 256; x += 64) ctx.fillRect(x, 0, 1, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 44);
  return tex;
}

function createApronConcreteTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#8e939a';
  ctx.fillRect(0, 0, 256, 256);
  for (let gx = 0; gx < 4; gx++) {
    for (let gy = 0; gy < 4; gy++) {
      const shade = 136 + (((gx * 17 + gy * 31) % 5) - 2) * 4;
      ctx.fillStyle = `rgb(${shade},${shade + 2},${shade + 4})`;
      ctx.fillRect(gx * 64 + 2, gy * 64 + 2, 60, 60);
    }
  }
  ctx.strokeStyle = 'rgba(42, 46, 52, 0.52)';
  ctx.lineWidth = 2;
  for (let k = 0; k <= 256; k += 64) {
    ctx.beginPath();
    ctx.moveTo(k, 0);
    ctx.lineTo(k, 256);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, k);
    ctx.lineTo(256, k);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(9, 28);
  return tex;
}

function createMowedTurfTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  for (let x = 0; x < 256; x += 64) {
    ctx.fillStyle = (x / 64) % 2 === 0 ? '#4e6c42' : '#537246';
    ctx.fillRect(x, 0, 64, 256);
  }
  for (let i = 0; i < 4200; i++) {
    const x = (i * 97 + (i % 13) * 7) % 256;
    const y = (i * 193 + (i % 17) * 5) % 256;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(136, 154, 92, 0.24)' : 'rgba(46, 68, 36, 0.26)';
    ctx.fillRect(x, y, 2, 3);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 22);
  return tex;
}

function createRunwayNumberTexture(num: string, sub?: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);
  ctx.fillStyle = 'rgba(238, 242, 248, 0.92)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (sub) {
    ctx.font = '900 132px system-ui, -apple-system, sans-serif';
    ctx.fillText(num, 128, 92);
    ctx.font = '900 94px system-ui, -apple-system, sans-serif';
    ctx.fillText(sub, 128, 202);
  } else {
    ctx.font = '900 182px system-ui, -apple-system, sans-serif';
    ctx.fillText(num, 128, 134);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createHelipadTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#5a616b';
  ctx.fillRect(0, 0, 512, 512);
  ctx.strokeStyle = '#f2c138';
  ctx.lineWidth = 22;
  ctx.beginPath();
  ctx.arc(256, 256, 198, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = '#eef2f8';
  ctx.lineWidth = 10;
  ctx.setLineDash([28, 18]);
  ctx.beginPath();
  ctx.arc(256, 256, 230, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = '#f2c138';
  ctx.font = '900 220px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('H', 256, 264);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createAirfieldSignTexture(
  text: string,
  bg: string,
  fg: string,
  border: string,
  sub?: string,
  w = 512,
  h = 128,
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = border;
  ctx.lineWidth = Math.max(4, Math.round(h * 0.06));
  ctx.strokeRect(4, 4, w - 8, h - 8);
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (sub) {
    ctx.font = `900 ${Math.round(h * 0.30)}px system-ui, sans-serif`;
    ctx.fillText(text, w * 0.5, h * 0.37, w - 36);
    ctx.fillStyle = border;
    ctx.font = `700 ${Math.round(h * 0.19)}px system-ui, sans-serif`;
    ctx.fillText(sub, w * 0.5, h * 0.74, w - 36);
  } else {
    ctx.font = `900 ${Math.round(h * 0.50)}px system-ui, sans-serif`;
    ctx.fillText(text, w * 0.5, h * 0.53, w - 32);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createChainLinkTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 64, 64);
  ctx.strokeStyle = 'rgba(182, 194, 206, 0.72)';
  ctx.lineWidth = 2;
  for (let i = -64; i <= 128; i += 16) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 64, 64);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(i + 64, 0);
    ctx.lineTo(i, 64);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 2);
  return tex;
}

export function buildAirportScene(
  parent: THREE.Group,
  neonMaterials: THREE.MeshStandardMaterial[],
): AirportSceneHandles {
  const root = new THREE.Group();
  root.name = 'SolCoastInternationalAirport';
  parent.add(root);

  const Y = AIRFIELD_BOUNDS.baseY;
  const rw = AIRFIELD_LAYOUT.runway;
  const tw = AIRFIELD_LAYOUT.taxiwayAlpha;
  const ap = AIRFIELD_LAYOUT.apron;
  const connZs = AIRFIELD_LAYOUT.connectorZs;

  // ─── 1. ENGINEERED COASTAL SEAWALL COPING & BASALT RIPRAP EMBANKMENT ───────
  const seawallMat = new THREE.MeshStandardMaterial({ color: 0x767d85, roughness: 0.86 });
  const riprapMat = new THREE.MeshStandardMaterial({ color: 0x3b4046, roughness: 0.94 });
  const seawallGeos: THREE.BufferGeometry[] = [];
  const riprapGeos: THREE.BufferGeometry[] = [];
  const afW = AIRFIELD_BOUNDS.maxX - AIRFIELD_BOUNDS.minX;
  const afD = AIRFIELD_BOUNDS.maxZ - AIRFIELD_BOUNDS.minZ;
  const afCX = (AIRFIELD_BOUNDS.minX + AIRFIELD_BOUNDS.maxX) * 0.5;
  const afCZ = (AIRFIELD_BOUNDS.minZ + AIRFIELD_BOUNDS.maxZ) * 0.5;

  pushBox(seawallGeos, 1.4, 0.42, afD + 0.6, AIRFIELD_BOUNDS.minX + 0.5, Y - 0.17, afCZ);
  pushBox(seawallGeos, afW, 0.42, 1.4, afCX, Y - 0.17, AIRFIELD_BOUNDS.minZ + 0.5);
  pushBox(seawallGeos, afW, 0.42, 1.4, afCX, Y - 0.17, AIRFIELD_BOUNDS.maxZ - 0.5);

  pushBox(riprapGeos, 3.6, 1.1, afD + 4.4, AIRFIELD_BOUNDS.minX - 1.6, Y - 0.65, afCZ);
  pushBox(riprapGeos, afW + 3.4, 1.1, 3.6, afCX - 1.0, Y - 0.65, AIRFIELD_BOUNDS.minZ - 1.6);
  pushBox(riprapGeos, afW + 3.4, 1.1, 3.6, afCX - 1.0, Y - 0.65, AIRFIELD_BOUNDS.maxZ + 1.6);
  addMerged(root, seawallGeos, seawallMat, false, true);
  addMerged(root, riprapGeos, riprapMat, false, true);

  // ─── 2. MOWED COASTAL TURF SHOULDERS, MEDIAN & LANDSIDE LAWNS ──────────────
  const turfMat = new THREE.MeshStandardMaterial({
    map: createMowedTurfTexture(),
    roughness: 0.93,
    metalness: 0.01,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const turfGeos: THREE.BufferGeometry[] = [];
  const rwWestEdge = rw.centerX - rw.width * 0.5;
  const rwEastEdge = rw.centerX + rw.width * 0.5;
  const twWestEdge = tw.centerX - tw.width * 0.5;
  const twEastEdge = tw.centerX + tw.width * 0.5;

  // West Runway Safety Area turf (-1098 .. -1040)
  const westTurfW = rwWestEdge - (AIRFIELD_BOUNDS.minX + 1.5);
  pushPlane(turfGeos, westTurfW, afD - 4.0, AIRFIELD_BOUNDS.minX + 1.5 + westTurfW * 0.5, Y + 0.018, afCZ);

  // Runway-to-Taxiway turf median (-1004 .. -980), cut cleanly around all 5 connector taxiways!
  const medW = twWestEdge - rwEastEdge;
  const medCX = (rwEastEdge + twWestEdge) * 0.5;
  const medianIntervals: [number, number][] = [[AIRFIELD_BOUNDS.minZ + 2, connZs[0] - 9.5]];
  for (let i = 0; i < connZs.length - 1; i++) {
    medianIntervals.push([connZs[i] + 9.5, connZs[i + 1] - 9.5]);
  }
  medianIntervals.push([connZs[connZs.length - 1] + 9.5, AIRFIELD_BOUNDS.maxZ - 2]);
  for (const [z0, z1] of medianIntervals) {
    if (z1 - z0 > 2) pushPlane(turfGeos, medW, z1 - z0, medCX, Y + 0.018, (z0 + z1) * 0.5);
  }
  // North & South turf strips east of Taxiway A
  pushPlane(turfGeos, 174.0, 28.0, -874.0, Y + 0.018, AIRFIELD_BOUNDS.minZ + 16.0);
  pushPlane(turfGeos, 174.0, 24.0, -874.0, Y + 0.018, AIRFIELD_BOUNDS.maxZ - 14.0);
  // Landscaped landside coastal lawns north & south of Terminal Blvd (-784..-749)
  pushPlane(turfGeos, 34.0, 74.0, -766.5, 0.022, -604.0);
  pushPlane(turfGeos, 34.0, 142.0, -766.5, 0.022, -212.0);
  addMerged(root, turfGeos, turfMat, false, true);

  // ─── 3. WIDE-BODY COMMERCIAL RUNWAY 18R/36L, TAXIWAY ALPHA & 5 CONNECTORS ──
  const runwayMat = new THREE.MeshStandardMaterial({
    map: createRunwayAsphaltTexture(),
    roughness: 0.84,
    metalness: 0.06,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const taxiwayMat = new THREE.MeshStandardMaterial({
    color: 0x323740,
    roughness: 0.86,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const rwFullLen = rw.endZ - rw.startZ + rw.blastPadLen * 2;
  const rwMidZ = (rw.startZ + rw.endZ) * 0.5;
  const rwMesh = new THREE.Mesh(new THREE.PlaneGeometry(rw.width, rwFullLen), runwayMat);
  rwMesh.rotation.x = -Math.PI * 0.5;
  rwMesh.position.set(rw.centerX, Y + 0.032, rwMidZ);
  rwMesh.receiveShadow = true;
  root.add(rwMesh);

  const twGeos: THREE.BufferGeometry[] = [];
  pushPlane(twGeos, tw.width, tw.endZ - tw.startZ + 14, tw.centerX, Y + 0.03, (tw.startZ + tw.endZ) * 0.5);
  const connW = ap.minX - rwEastEdge + 4;
  const connCX = (rwEastEdge + ap.minX) * 0.5 + 1;
  for (const cz of connZs) {
    pushPlane(twGeos, connW, 17.5, connCX, Y + 0.029, cz);
  }
  addMerged(root, twGeos, taxiwayMat, false, true);

  // ─── 4. MASSIVE CONCRETE COMMERCIAL & EXECUTIVE APRON + GATE DRIVEWAYS ─────
  const apronMat = new THREE.MeshStandardMaterial({
    map: createApronConcreteTexture(),
    roughness: 0.78,
    metalness: 0.04,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const apronGeos: THREE.BufferGeometry[] = [];
  const fullApronW = AIRFIELD_BOUNDS.maxX - ap.minX;
  pushPlane(apronGeos, fullApronW, ap.maxZ - ap.minZ, ap.minX + fullApronW * 0.5, Y + 0.026, (ap.minZ + ap.maxZ) * 0.5);

  // Security gate driveways linking Landside Terminal Blvd (-772) smoothly onto the concrete apron!
  for (const gz of AIRFIELD_LAYOUT.gateZs) {
    const gGeo = new THREE.PlaneGeometry(36, 15, 10, 2);
    gGeo.rotateX(-Math.PI * 0.5);
    const gPos = gGeo.attributes.position;
    for (let i = 0; i < gPos.count; i++) {
      const wx = gPos.getX(i) - 792;
      const gy =
        wx <= AIRFIELD_BOUNDS.maxX + 2
          ? Y
          : wx >= AIRFIELD_BOUNDS.maxX + 8
            ? 0
            : ((AIRFIELD_BOUNDS.maxX + 8 - wx) / 6) * Y;
      gPos.setY(i, gy + 0.036);
    }
    gGeo.computeVertexNormals();
    gGeo.translate(-792, 0, gz);
    apronGeos.push(gGeo);
  }
  addMerged(root, apronGeos, apronMat, false, true);

  // ─── 5. FAA / ICAO RUNWAY, TAXIWAY & COMMERCIAL GATE PAINT MARKINGS ────────
  const whitePaintMat = new THREE.MeshStandardMaterial({
    color: 0xeef2f7,
    roughness: 0.62,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  const yellowPaintMat = new THREE.MeshStandardMaterial({
    color: 0xf2c138,
    roughness: 0.58,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  const redPaintMat = new THREE.MeshStandardMaterial({
    color: 0xc92a2a,
    roughness: 0.62,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  const skidMat = new THREE.MeshStandardMaterial({
    color: 0x111317,
    roughness: 0.94,
    transparent: true,
    opacity: 0.56,
    depthWrite: false,
  });

  const whiteMarkGeos: THREE.BufferGeometry[] = [];
  const yellowMarkGeos: THREE.BufferGeometry[] = [];
  const redMarkGeos: THREE.BufferGeometry[] = [];
  const skidGeos: THREE.BufferGeometry[] = [];
  const markY = Y + 0.052;

  // 5a. Runway side stripes (crisp solid white along ±16.8m)
  for (const side of [-1, 1]) {
    pushPlane(whiteMarkGeos, 0.85, rw.endZ - rw.startZ, rw.centerX + side * 16.8, markY, rwMidZ);
  }
  // 5b. Threshold Piano Keys (12 crisp bars for wide-body 36m runway!)
  for (const threshZ of [rw.startZ + 9.0, rw.endZ - 9.0]) {
    for (let k = -6; k <= 6; k++) {
      if (k === 0) continue;
      pushPlane(whiteMarkGeos, 1.35, 14.5, rw.centerX + k * 2.45, markY, threshZ);
    }
  }
  // 5c. Dashed White Runway Centerline
  for (let z = rw.startZ + 48; z <= rw.endZ - 48; z += 28) {
    pushPlane(whiteMarkGeos, 0.95, 15.5, rw.centerX, markY, z);
  }
  // 5d. Aiming Point Blocks & Touchdown Zone Bars
  for (const aimZ of [rw.startZ + 68, rw.endZ - 68]) {
    for (const side of [-1, 1]) {
      pushPlane(whiteMarkGeos, 5.0, 24.0, rw.centerX + side * 8.2, markY, aimZ);
    }
  }
  for (const tdzZ of [rw.startZ + 44, rw.startZ + 96, rw.endZ - 96, rw.endZ - 44]) {
    for (const side of [-1, 1]) {
      for (const bx of [6.4, 9.2]) {
        pushPlane(whiteMarkGeos, 1.35, 12.0, rw.centerX + side * bx, markY, tdzZ);
      }
    }
  }
  // 5e. Touchdown Tire Rubber Skid Marks
  for (const tz of [rw.startZ + 64, rw.endZ - 64]) {
    for (const sx of [-5.2, -3.2, 3.2, 5.2]) {
      pushPlane(skidGeos, 1.55, 44.0, rw.centerX + sx, markY - 0.008, tz);
    }
  }
  // 5f. Giant Runway Designation Numbers ('18R' North, '36L' South)
  const num18 = new THREE.Mesh(
    new THREE.PlaneGeometry(13.5, 16.0),
    new THREE.MeshStandardMaterial({
      map: createRunwayNumberTexture('18', 'R'),
      transparent: true,
      roughness: 0.65,
      polygonOffset: true,
      polygonOffsetFactor: -5,
      polygonOffsetUnits: -5,
    }),
  );
  num18.rotation.x = -Math.PI * 0.5;
  num18.rotation.z = Math.PI;
  num18.position.set(rw.centerX, markY + 0.004, rw.startZ + 28.0);
  root.add(num18);

  const num36 = new THREE.Mesh(
    new THREE.PlaneGeometry(13.5, 16.0),
    new THREE.MeshStandardMaterial({
      map: createRunwayNumberTexture('36', 'L'),
      transparent: true,
      roughness: 0.65,
      polygonOffset: true,
      polygonOffsetFactor: -5,
      polygonOffsetUnits: -5,
    }),
  );
  num36.rotation.x = -Math.PI * 0.5;
  num36.position.set(rw.centerX, markY + 0.004, rw.endZ - 28.0);
  root.add(num36);

  // 5g. Yellow Overrun Blast-Pad Chevrons at North & South Runway Ends
  for (const isNorth of [true, false]) {
    const baseZ = isNorth ? rw.startZ - 8.0 : rw.endZ + 8.0;
    const dir = isNorth ? 1 : -1;
    for (const offset of [-4.2, 3.2]) {
      const cz = baseZ + offset * dir;
      pushPlane(yellowMarkGeos, 1.25, 16.5, rw.centerX - 6.2, markY, cz, dir * Math.PI * 0.25);
      pushPlane(yellowMarkGeos, 1.25, 16.5, rw.centerX + 6.2, markY, cz, -dir * Math.PI * 0.25);
    }
    pushPlane(yellowMarkGeos, rw.width - 1.0, 1.0, rw.centerX, markY, isNorth ? rw.startZ : rw.endZ);
  }

  // 5h. Parallel Taxiway Alpha Yellow Centerline, Double Edge Stripes & FAA Hold-Short Bars
  const holdX = rwEastEdge + 8.5;
  pushPlane(yellowMarkGeos, 0.54, tw.endZ - tw.startZ, tw.centerX, markY, (tw.startZ + tw.endZ) * 0.5);
  for (const side of [-1, 1]) {
    pushPlane(yellowMarkGeos, 0.26, tw.endZ - tw.startZ, tw.centerX + side * (tw.width * 0.5 - 0.6), markY, (tw.startZ + tw.endZ) * 0.5);
  }
  for (const cz of connZs) {
    pushPlane(yellowMarkGeos, connW, 0.54, connCX, markY, cz);
    pushPlane(yellowMarkGeos, 0.4, 16.2, holdX + 0.7, markY, cz);
    pushPlane(yellowMarkGeos, 0.4, 16.2, holdX, markY, cz);
    for (let dz = -6.4; dz <= 6.4; dz += 3.2) {
      pushPlane(yellowMarkGeos, 0.4, 1.7, holdX - 0.7, markY, cz + dz);
      pushPlane(yellowMarkGeos, 0.4, 1.7, holdX - 1.4, markY, cz + dz);
    }
  }

  // 5i. Commercial Wide-Body Gate Stand Markings (Yellow Lead-In, Nosewheel T-Bars, Red Safety Envelopes & Apron Road!)
  // Two-lane white-bordered Airside Apron Service Road running along X = -944!
  pushPlane(whiteMarkGeos, 0.28, ap.maxZ - ap.minZ - 16, -948.0, markY, (ap.minZ + ap.maxZ) * 0.5);
  pushPlane(whiteMarkGeos, 0.28, ap.maxZ - ap.minZ - 16, -940.0, markY, (ap.minZ + ap.maxZ) * 0.5);
  for (let rz = ap.minZ + 14; rz <= ap.maxZ - 14; rz += 12) {
    pushPlane(whiteMarkGeos, 0.22, 5.0, -944.0, markY, rz);
  }

  for (const gate of AIRFIELD_LAYOUT.commercialGates) {
    // Yellow nose-in gate lead-in line from Taxiway Alpha edge (-962) straight to nosewheel stop bar!
    pushPlane(yellowMarkGeos, 86.0, 0.52, -914.0, markY, gate.airlinerZ);
    pushPlane(yellowMarkGeos, 0.55, 6.4, gate.airlinerX + 14.5, markY, gate.airlinerZ);
    // Red wide-body wingtip & blast safety envelope box around the gate
    const envD = gate.halfD + 1.4;
    pushPlane(redMarkGeos, 54.0, 0.34, gate.airlinerX + 2, markY, gate.airlinerZ - envD);
    pushPlane(redMarkGeos, 54.0, 0.34, gate.airlinerX + 2, markY, gate.airlinerZ + envD);
    pushPlane(redMarkGeos, 0.34, envD * 2, gate.airlinerX - 25.0, markY, gate.airlinerZ);
  }

  // South Executive Apron Stands + VIP Red Carpet from Sol Airfield Private Hangar (-814.5, -380)
  for (const ac of AIRFIELD_LAYOUT.parkedAircraft) {
    pushPlane(yellowMarkGeos, 24.0, 0.36, ac.x - 4.0, markY, ac.z);
    pushPlane(yellowMarkGeos, 0.42, 4.6, ac.x - 5.2, markY, ac.z);
    pushPlane(redMarkGeos, 18.0, 0.24, ac.x, markY, ac.z - 9.2);
    pushPlane(redMarkGeos, 18.0, 0.24, ac.x, markY, ac.z + 9.2);
  }
  pushPlane(redMarkGeos, 11.5, 2.2, -821.5, markY + 0.004, -380.0);

  // Segmented Circle around West Windsock (-1070, -390)
  const ws = AIRFIELD_LAYOUT.windsock;
  for (let i = 0; i < 12; i++) {
    const ang = (i / 12) * Math.PI * 2;
    pushPlane(whiteMarkGeos, 2.6, 0.8, ws.x + Math.cos(ang) * 8.2, markY, ws.z + Math.sin(ang) * 8.2, -ang + Math.PI * 0.5);
  }

  addMerged(root, whiteMarkGeos, whitePaintMat, false, true);
  addMerged(root, yellowMarkGeos, yellowPaintMat, false, true);
  addMerged(root, redMarkGeos, redPaintMat, false, true);
  addMerged(root, skidGeos, skidMat, false, false);

  // ─── 6. ELEVATED TERMINAL GATE PIER CONCRETE SUPPORT COLUMNS (UNDER LEVEL 2!) ─
  const pierColMat = new THREE.MeshStandardMaterial({ color: 0xced5de, roughness: 0.72, metalness: 0.1 });
  const pierColGeos: THREE.BufferGeometry[] = [];
  // Grounded structural piers supporting the cantilevered Level 2 West Gate Concourse (X = -850..-832, Z = -542..-418)!
  // Kept cleanly to height 4.55m so column tops seat beneath Level 2's beltSlab (4.62m) with zero floor protrusion!
  for (const cz of [-536, -514, -492, -468, -446, -424]) {
    for (const cx of [-848.5, -839.5]) {
      const col = new THREE.CylinderGeometry(0.68, 0.78, 4.55, 12);
      col.translate(cx, Y + 2.28, cz);
      pierColGeos.push(col);
      pushBox(pierColGeos, 2.2, 0.45, 2.2, cx, Y + 0.22, cz);
    }
  }
  addMerged(root, pierColGeos, pierColMat, true, true);

  // Illuminated Exterior Gate Number Boards (A1, A2, B1) mounted above each Jetbridge on Terminal West Wall!
  for (const gate of AIRFIELD_LAYOUT.commercialGates) {
    const gTex = createAirfieldSignTexture(`GATE ${gate.gateLabel}`, '#0d2038', '#ffffff', '#f2c138', undefined, 256, 96);
    const gMat = new THREE.MeshStandardMaterial({
      map: gTex,
      emissiveMap: gTex,
      emissive: 0xffffff,
      emissiveIntensity: 0.55,
      roughness: 0.35,
    });
    const gSign = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 1.65), gMat);
    gSign.rotation.y = -Math.PI * 0.5;
    gSign.position.set(gate.jetbridgeX - 0.32, Y + 9.4, gate.jetbridgeZ);
    root.add(gSign);
  }

  // ─── 7. EXECUTIVE COASTAL HELIPAD (-799, -226) ─────────────────────────────
  const hp = AIRFIELD_LAYOUT.helipad;
  const hpDeck = new THREE.Mesh(
    new THREE.CylinderGeometry(hp.radius, hp.radius + 0.5, 0.24, 8),
    new THREE.MeshStandardMaterial({ color: 0x525a64, roughness: 0.8 }),
  );
  hpDeck.position.set(hp.x, Y + 0.12, hp.z);
  hpDeck.receiveShadow = true;
  root.add(hpDeck);

  const hpTop = new THREE.Mesh(
    new THREE.CircleGeometry(hp.radius - 0.4, 32),
    new THREE.MeshStandardMaterial({
      map: createHelipadTexture(),
      roughness: 0.72,
      polygonOffset: true,
      polygonOffsetFactor: -5,
      polygonOffsetUnits: -5,
    }),
  );
  hpTop.rotation.x = -Math.PI * 0.5;
  hpTop.position.set(hp.x, Y + 0.26, hp.z);
  hpTop.receiveShadow = true;
  root.add(hpTop);

  // ─── 8. AUTHENTIC FAA AVIATION LIGHTING (WHITE/AMBER/GREEN/RED/BLUE/PAPI) ──
  const rwWhiteMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff6dc, emissiveIntensity: 2.2 });
  const rwAmberMat = new THREE.MeshStandardMaterial({ color: 0xffb830, emissive: 0xffa618, emissiveIntensity: 2.3 });
  const rwGreenMat = new THREE.MeshStandardMaterial({ color: 0x2ef07a, emissive: 0x22e868, emissiveIntensity: 2.4 });
  const rwRedMat = new THREE.MeshStandardMaterial({ color: 0xff3b30, emissive: 0xff2a20, emissiveIntensity: 2.4 });
  const twBlueMat = new THREE.MeshStandardMaterial({ color: 0x2c8cff, emissive: 0x1e78ff, emissiveIntensity: 2.5 });
  const fixtureBaseMat = new THREE.MeshStandardMaterial({ color: 0x242a32, roughness: 0.55, metalness: 0.65 });
  neonMaterials.push(rwWhiteMat, rwAmberMat, rwGreenMat, rwRedMat, twBlueMat);

  const rwWhiteGeos: THREE.BufferGeometry[] = [];
  const rwAmberGeos: THREE.BufferGeometry[] = [];
  const rwGreenGeos: THREE.BufferGeometry[] = [];
  const rwRedGeos: THREE.BufferGeometry[] = [];
  const twBlueGeos: THREE.BufferGeometry[] = [];
  const fixBaseGeos: THREE.BufferGeometry[] = [];

  const pushLightFixture = (
    target: THREE.BufferGeometry[],
    x: number,
    y: number,
    z: number,
    radius = 0.16,
    height = 0.34,
  ) => {
    const base = new THREE.CylinderGeometry(radius * 1.15, radius * 1.35, height * 0.55, 8);
    base.translate(x, y + height * 0.28, z);
    fixBaseGeos.push(base);
    const bulb = new THREE.SphereGeometry(radius, 8, 6);
    bulb.translate(x, y + height * 0.72, z);
    target.push(bulb);
  };

  for (let rz = rw.startZ; rz <= rw.endZ; rz += 22) {
    const isCaution = rz < rw.startZ + 72 || rz > rw.endZ - 72;
    const bucket = isCaution ? rwAmberGeos : rwWhiteGeos;
    for (const sx of [-(rw.width * 0.5 + 1.4), rw.width * 0.5 + 1.4]) {
      pushLightFixture(bucket, rw.centerX + sx, Y, rz, 0.18, 0.44);
    }
  }
  for (const threshZ of [rw.startZ - 0.6, rw.endZ + 0.6]) {
    for (let lx = -16.5; lx <= 16.5; lx += 3.0) {
      pushLightFixture(rwGreenGeos, rw.centerX + lx, Y, threshZ, 0.16, 0.32);
      pushLightFixture(rwRedGeos, rw.centerX + lx, Y, threshZ + (threshZ < -390 ? -0.9 : 0.9), 0.16, 0.32);
    }
  }
  // PAPI-4 Precision Approach Path Indicator Racks
  for (const papiZ of [rw.startZ + 68, rw.endZ - 68]) {
    for (let pi = 0; pi < 4; pi++) {
      const px = rwWestEdge - 6.5 - pi * 2.5;
      pushBox(fixBaseGeos, 1.05, 0.64, 0.88, px, Y + 0.38, papiZ);
      const lampGeo = new THREE.BoxGeometry(0.74, 0.36, 0.94);
      lampGeo.translate(px, Y + 0.46, papiZ);
      if (pi < 2) rwRedGeos.push(lampGeo);
      else rwWhiteGeos.push(lampGeo);
    }
  }
  // Blue Taxiway Edge Lights along Parallel Taxiway Alpha & 5 Connectors
  for (let tz = tw.startZ; tz <= tw.endZ; tz += 20) {
    const nearConn = connZs.some((cz) => Math.abs(tz - cz) < 11);
    if (!nearConn) pushLightFixture(twBlueGeos, twWestEdge - 0.85, Y, tz, 0.15, 0.34);
    pushLightFixture(twBlueGeos, twEastEdge + 0.85, Y, tz, 0.15, 0.34);
  }
  for (const cz of connZs) {
    for (const cx of [rwEastEdge + 6, twWestEdge - 4]) {
      pushLightFixture(twBlueGeos, cx, Y, cz - 9.4, 0.15, 0.34);
      pushLightFixture(twBlueGeos, cx, Y, cz + 9.4, 0.15, 0.34);
    }
  }
  // Helipad Perimeter Lights
  for (let hi = 0; hi < 12; hi++) {
    const ang = (hi / 12) * Math.PI * 2;
    pushLightFixture(
      hi % 2 === 0 ? rwGreenGeos : rwAmberGeos,
      hp.x + Math.cos(ang) * (hp.radius - 0.3),
      Y + 0.2,
      hp.z + Math.sin(ang) * (hp.radius - 0.3),
      0.13,
      0.24,
    );
  }

  // Overwater ALSF-2 Approach Light Piers + Sequenced Animated "Rabbit" Strobes
  const pierMat = new THREE.MeshStandardMaterial({ color: 0x4b525c, roughness: 0.88 });
  const pierGeos: THREE.BufferGeometry[] = [];
  const strobeMats: THREE.MeshStandardMaterial[] = [];
  for (let si = 0; si < 5; si++) {
    const sm = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xe6f8ff, emissiveIntensity: 0.4 });
    strobeMats.push(sm);
    const sGeos: THREE.BufferGeometry[] = [];
    for (const isNorth of [true, false]) {
      const distOut = 30 - si * 5.6;
      const sz = isNorth ? AIRFIELD_BOUNDS.minZ - distOut : AIRFIELD_BOUNDS.maxZ + distOut;
      pushBox(pierGeos, 6.4, 0.28, 0.78, rw.centerX, Y + 0.45, sz);
      for (const px of [-2.6, 2.6]) pushBox(pierGeos, 0.34, 3.2, 0.34, rw.centerX + px, Y - 1.1, sz);
      for (const sx of [-2.0, 0, 2.0]) {
        const g = new THREE.SphereGeometry(0.25, 8, 6);
        g.translate(rw.centerX + sx, Y + 0.8, sz);
        sGeos.push(g);
      }
    }
    addMerged(root, sGeos, sm, false, false);
  }
  addMerged(root, pierGeos, pierMat, false, true);

  // Pulsing Amber Runway Guard Lights (Wig-Wags) at every Hold-Short intersection
  const wigWagMatA = new THREE.MeshStandardMaterial({ color: 0xffb830, emissive: 0xffa618, emissiveIntensity: 2.5 });
  const wigWagMatB = new THREE.MeshStandardMaterial({ color: 0xffb830, emissive: 0xffa618, emissiveIntensity: 0.3 });
  const wwGeosA: THREE.BufferGeometry[] = [];
  const wwGeosB: THREE.BufferGeometry[] = [];
  for (const cz of connZs) {
    for (const szOff of [-10.0, 10.0]) {
      pushBox(fixBaseGeos, 0.62, 0.88, 0.56, holdX, Y + 0.44, cz + szOff);
      const ga = new THREE.SphereGeometry(0.18, 8, 6);
      ga.translate(holdX, Y + 0.94, cz + szOff - 0.18);
      wwGeosA.push(ga);
      const gb = new THREE.SphereGeometry(0.18, 8, 6);
      gb.translate(holdX, Y + 0.94, cz + szOff + 0.18);
      wwGeosB.push(gb);
    }
  }
  addMerged(root, wwGeosA, wigWagMatA, false, false);
  addMerged(root, wwGeosB, wigWagMatB, false, false);

  addMerged(root, fixBaseGeos, fixtureBaseMat, false, true);
  addMerged(root, rwWhiteGeos, rwWhiteMat, false, false);
  addMerged(root, rwAmberGeos, rwAmberMat, false, false);
  addMerged(root, rwGreenGeos, rwGreenMat, false, false);
  addMerged(root, rwRedGeos, rwRedMat, false, false);
  addMerged(root, twBlueGeos, twBlueMat, false, false);

  // ─── 9. ILLUMINATED FAA AIRFIELD SIGNS ('18R - 36L' & DISTANCE 4-3-2-1) ────
  const holdSignTex = createAirfieldSignTexture('18R - 36L', '#c92222', '#ffffff', '#ffffff', undefined, 256, 128);
  const holdSignMat = new THREE.MeshStandardMaterial({
    map: holdSignTex,
    emissiveMap: holdSignTex,
    emissive: 0xffffff,
    emissiveIntensity: 0.55,
    roughness: 0.4,
  });
  const signPostGeos: THREE.BufferGeometry[] = [];
  const holdSignGeos: THREE.BufferGeometry[] = [];
  for (const cz of connZs) {
    pushBox(signPostGeos, 0.14, 0.55, 0.14, holdX + 0.4, Y + 0.28, cz - 11.2);
    pushBox(signPostGeos, 0.14, 0.55, 0.14, holdX + 0.4, Y + 0.28, cz - 9.0);
    const sb = new THREE.BoxGeometry(0.32, 0.95, 2.8);
    sb.translate(holdX + 0.4, Y + 0.95, cz - 10.1);
    holdSignGeos.push(sb);
  }
  addMerged(root, holdSignGeos, holdSignMat, false, false);

  for (const [label, dz] of [
    ['4', -525],
    ['3', -435],
    ['2', -345],
    ['1', -255],
  ] as const) {
    const tex = createAirfieldSignTexture(label, '#12151a', '#ffffff', '#dce2ea', undefined, 128, 128);
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      emissiveMap: tex,
      emissive: 0xffffff,
      emissiveIntensity: 0.45,
      roughness: 0.45,
    });
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.36, 1.4, 1.4), mat);
    box.position.set(rwWestEdge - 6.0, Y + 0.98, dz);
    root.add(box);
    pushBox(signPostGeos, 0.12, 0.5, 0.12, rwWestEdge - 6.0, Y + 0.25, dz);
  }
  addMerged(root, signPostGeos, fixtureBaseMat, false, true);

  // ─── 10. APRON LED FLOODLIGHT MASTS ────────────────────────────────────────
  const mastSteelMat = new THREE.MeshStandardMaterial({ color: 0x7b8490, roughness: 0.42, metalness: 0.72 });
  const floodGlowMat = new THREE.MeshStandardMaterial({ color: 0xfff8e6, emissive: 0xfff3d4, emissiveIntensity: 2.0 });
  neonMaterials.push(floodGlowMat);
  const mastGeos: THREE.BufferGeometry[] = [];
  const floodGeos: THREE.BufferGeometry[] = [];
  for (const [mx, mz] of [
    [-848, -540],
    [-848, -420],
    [-813, -398],
    [-813, -348],
    [-813, -278],
    [-813, -206],
  ] as const) {
    const pole = new THREE.CylinderGeometry(0.18, 0.26, 16.5, 8);
    pole.translate(mx, Y + 8.25, mz);
    mastGeos.push(pole);
    pushBox(mastGeos, 0.48, 0.36, 4.0, mx - 0.3, Y + 16.4, mz);
    pushBox(floodGeos, 0.26, 0.48, 3.6, mx - 0.64, Y + 16.25, mz);
  }
  addMerged(root, mastGeos, mastSteelMat, false, true);
  addMerged(root, floodGeos, floodGlowMat, false, false);

  // ─── 11. PERIMETER SECURITY FENCE, 3 FLIGHT-LINE GATES & LANDSIDE CANOPY ───
  const fencePostGeos: THREE.BufferGeometry[] = [];
  const fenceMeshGeos: THREE.BufferGeometry[] = [];
  const chainMat = new THREE.MeshStandardMaterial({
    map: createChainLinkTexture(),
    transparent: true,
    alphaTest: 0.15,
    side: THREE.DoubleSide,
    roughness: 0.5,
    metalness: 0.75,
  });

  const fenceSegs: [number, number][] = [
    [-636, -569],
    [-551, -532],
    [-428, -417],
    [-399, -391],
    [-346, -299],
    [-281, -144],
  ];
  const fx = AIRFIELD_LAYOUT.fenceX;
  for (const [z0, z1] of fenceSegs) {
    const segLen = z1 - z0;
    const midZ = (z0 + z1) * 0.5;
    const pGeo = new THREE.PlaneGeometry(segLen, 3.0);
    pGeo.rotateY(Math.PI * 0.5);
    const uv = pGeo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * (segLen / 6.0));
    pGeo.translate(fx, Y + 1.5, midZ);
    fenceMeshGeos.push(pGeo);
    pushBox(fencePostGeos, 0.08, 0.08, segLen, fx, Y + 3.02, midZ);
    pushBox(fencePostGeos, 0.06, 0.06, segLen, fx + 0.35, Y + 3.45, midZ);
    for (let pz = z0; pz <= z1 + 0.1; pz += 5.0) {
      pushBox(fencePostGeos, 0.1, 3.1, 0.1, fx, Y + 1.55, Math.min(pz, z1));
      pushBox(fencePostGeos, 0.55, 0.07, 0.07, fx + 0.18, Y + 3.24, Math.min(pz, z1));
    }
  }
  addMerged(root, fencePostGeos, mastSteelMat, false, true);
  addMerged(root, fenceMeshGeos, chainMat, false, false);

  const boothWallMat = new THREE.MeshStandardMaterial({ color: 0xd8dfe8, roughness: 0.6 });
  const boothGlassMat = new THREE.MeshStandardMaterial({ color: 0x162634, roughness: 0.15, metalness: 0.45 });
  const gateSignTex = createAirfieldSignTexture(
    'FLIGHT LINE ACCESS',
    '#102238',
    '#ffffff',
    '#f2c138',
    'SOL COAST INTERNATIONAL AIRPORT · KSLC',
    1024,
    160,
  );
  const gateSignMat = new THREE.MeshStandardMaterial({
    map: gateSignTex,
    emissiveMap: gateSignTex,
    emissive: 0xffffff,
    emissiveIntensity: 0.38,
    roughness: 0.4,
  });
  const boothWallGeos: THREE.BufferGeometry[] = [];
  const boothGlassGeos: THREE.BufferGeometry[] = [];
  const gantrySteelGeos: THREE.BufferGeometry[] = [];
  const redArmGeos: THREE.BufferGeometry[] = [];

  for (const gz of AIRFIELD_LAYOUT.gateZs) {
    pushBox(boothWallGeos, 3.2, 2.9, 2.4, fx - 0.4, Y + 1.45, gz - 10.8);
    pushBox(boothGlassGeos, 3.28, 1.1, 2.48, fx - 0.4, Y + 1.95, gz - 10.8);
    pushBox(gantrySteelGeos, 3.8, 0.22, 3.0, fx - 0.4, Y + 2.98, gz - 10.8);

    pushBox(gantrySteelGeos, 0.45, 5.8, 0.45, fx, Y + 2.9, gz - 8.8);
    pushBox(gantrySteelGeos, 0.45, 5.8, 0.45, fx, Y + 2.9, gz + 8.8);
    pushBox(gantrySteelGeos, 0.55, 1.45, 18.4, fx, Y + 5.95, gz);

    const arm = new THREE.BoxGeometry(0.14, 4.4, 0.14);
    arm.rotateX(0.12);
    arm.translate(fx + 0.6, Y + 3.0, gz - 8.2);
    redArmGeos.push(arm);

    for (const sx of [-0.32, 0.32]) {
      const signMesh = new THREE.Mesh(new THREE.PlaneGeometry(13.6, 1.35), gateSignMat);
      signMesh.rotation.y = sx > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      signMesh.position.set(fx + sx, Y + 5.95, gz);
      root.add(signMesh);
    }
  }

  // Grand Landside Departures / Arrivals Curb Canopy spanning the front of Sol Coast International Terminal!
  const canopyX = -782.4;
  const canopyZ = -480.0;
  pushBox(gantrySteelGeos, 7.2, 0.42, 92.0, canopyX, Y + 4.95, canopyZ);
  for (const cz of [-522, -504, -488, -472, -456, -438]) {
    pushBox(gantrySteelGeos, 0.36, 5.0, 0.36, canopyX + 2.9, Y + 2.5, cz);
  }
  const termSignTex = createAirfieldSignTexture(
    'SOL COAST INTERNATIONAL AIRPORT',
    '#0d1f35',
    '#ffffff',
    '#f2c138',
    'KSLC · DEPARTURES · ARRIVALS · TAXI & RIDESHARE CURB',
    1024,
    160,
  );
  const termSignMat = new THREE.MeshStandardMaterial({
    map: termSignTex,
    emissiveMap: termSignTex,
    emissive: 0xffffff,
    emissiveIntensity: 0.45,
    roughness: 0.35,
  });
  const termSign = new THREE.Mesh(new THREE.PlaneGeometry(36.0, 1.9), termSignMat);
  termSign.rotation.y = Math.PI * 0.5;
  termSign.position.set(canopyX + 3.65, Y + 5.12, canopyZ);
  root.add(termSign);

  // Curbside Drop-Off Zone Signage (ZONE 1 TAXI / ZONE 2 DEPARTURES / ZONE 3 ARRIVALS)
  for (const [bz, label, sub] of [
    [-504, 'ZONE 1 · TAXI & SHUTTLE', 'DROP-OFF & PICK-UP'],
    [-456, 'ZONE 3 · RIDESHARE', 'DEPARTURES & ARRIVALS'],
  ] as const) {
    const zTex = createAirfieldSignTexture(label, '#0e223a', '#ffffff', '#2cf3ff', sub, 512, 96);
    const zSign = new THREE.Mesh(
      new THREE.PlaneGeometry(11.0, 1.1),
      new THREE.MeshStandardMaterial({
        map: zTex,
        emissiveMap: zTex,
        emissive: 0xffffff,
        emissiveIntensity: 0.42,
        roughness: 0.35,
      }),
    );
    zSign.rotation.y = Math.PI * 0.5;
    zSign.position.set(canopyX + 3.65, Y + 5.1, bz);
    root.add(zSign);
  }

  // Landside Short-Term Terminal Curb Parking Lot east of Terminal Blvd (-757.5, Z = -540..-360)
  const landsideLotGeo = new THREE.PlaneGeometry(13.0, 180.0);
  landsideLotGeo.rotateX(-Math.PI * 0.5);
  const landsideLot = new THREE.Mesh(landsideLotGeo, taxiwayMat);
  landsideLot.position.set(-755.5, 0.032, -450.0);
  landsideLot.receiveShadow = true;
  root.add(landsideLot);

  const landsideMarkGeos: THREE.BufferGeometry[] = [];
  for (let pz = -530; pz <= -370; pz += 10) {
    pushPlane(landsideMarkGeos, 5.4, 0.16, -757.5, 0.054, pz);
  }
  // Yellow Arrivals / Taxi Drop-Off curb stripe along west edge of Terminal Blvd (-779.4)
  pushPlane(landsideMarkGeos, 0.38, 96.0, -779.4, 0.056, -480.0);
  addMerged(root, landsideMarkGeos, yellowPaintMat, false, false);

  // Highway Monument Sign facing both Palmetto Expressway (+X) and Terminal Blvd (-X)
  pushBox(boothWallGeos, 1.5, 4.2, 16.0, -750.5, 2.1, -480.0);
  pushBox(gantrySteelGeos, 1.65, 0.3, 16.4, -750.5, 4.32, -480.0);
  const monSignEast = new THREE.Mesh(new THREE.PlaneGeometry(15.0, 2.5), termSignMat);
  monSignEast.rotation.y = Math.PI * 0.5;
  monSignEast.position.set(-749.7, 2.3, -480.0);
  const monSignWest = new THREE.Mesh(new THREE.PlaneGeometry(15.0, 2.5), termSignMat);
  monSignWest.rotation.y = -Math.PI * 0.5;
  monSignWest.position.set(-751.3, 2.3, -480.0);
  root.add(monSignEast, monSignWest);

  // Hangar 01 & Hangar 02 illuminated fascia signs
  for (const h of AIRFIELD_LAYOUT.hangars) {
    const hTex = createAirfieldSignTexture(h.label, '#0f2036', '#ffffff', '#f2c138', undefined, 512, 96);
    const hMat = new THREE.MeshStandardMaterial({
      map: hTex,
      emissiveMap: hTex,
      emissive: 0xffffff,
      emissiveIntensity: 0.35,
      roughness: 0.38,
    });
    const hSign = new THREE.Mesh(new THREE.PlaneGeometry(14.0, 1.65), hMat);
    hSign.rotation.y = -Math.PI * 0.5;
    hSign.position.set(h.x - h.w * 0.5 - 0.35, Y + 9.65, h.z);
    root.add(hSign);
  }

  addMerged(root, boothWallGeos, boothWallMat, false, true);
  addMerged(root, boothGlassGeos, boothGlassMat, false, false);
  addMerged(root, gantrySteelGeos, fixtureBaseMat, false, true);
  addMerged(root, redArmGeos, redPaintMat, false, false);

  // ─── 12. ANIMATED 38m ATC TOWER RADAR SCANNER & GREEN/WHITE AIRPORT BEACON ─
  const atc = AIRFIELD_LAYOUT.atcTower;
  const towerTop = new THREE.Group();
  towerTop.position.set(atc.x, Y + 27.55 * atc.scale, atc.z);
  root.add(towerTop);

  const radarBar = new THREE.Group();
  const radarDish = new THREE.Mesh(
    new THREE.BoxGeometry(5.2, 0.72, 0.28),
    new THREE.MeshStandardMaterial({ color: 0xe6ecf4, roughness: 0.32, metalness: 0.55 }),
  );
  radarDish.position.y = 0.65;
  const radarFeed = new THREE.Mesh(
    new THREE.BoxGeometry(0.22, 0.22, 1.1),
    new THREE.MeshStandardMaterial({ color: 0xd93832, roughness: 0.35 }),
  );
  radarFeed.position.set(0, 0.65, 0.55);
  radarBar.add(radarDish, radarFeed);
  towerTop.add(radarBar);

  const beaconSpin = new THREE.Group();
  beaconSpin.position.set(-2.6, 0.55, -2.2);
  const beaconBody = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.75, 10), fixtureBaseMat);
  beaconBody.rotation.z = Math.PI * 0.5;
  const beaconGreenLens = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), rwGreenMat);
  beaconGreenLens.position.x = 0.42;
  const beaconWhiteLens = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), rwWhiteMat);
  beaconWhiteLens.position.x = -0.42;
  beaconSpin.add(beaconBody, beaconGreenLens, beaconWhiteLens);
  towerTop.add(beaconSpin);

  // ─── 13. BESPOKE BLENDER GLBS (AIRLINERS, JETBRIDGES, ATC, HANGARS, JETS) ──
  const gltfRoot = new THREE.Group();
  root.add(gltfRoot);
  const activityRoot = new THREE.Group();
  root.add(activityRoot);
  let ambientAirliner: THREE.Group | null = null;
  let loadedPropsMap: Map<InteriorPropKind, THREE.Group> | null = null;
  let luggageCartTemplate: THREE.Group | null = null;

  interface CurbDropoffUnit {
    car: THREE.Group;
    hazardGlow: THREE.Mesh;
    hazardMat: THREE.MeshBasicMaterial;
    passenger: THREE.Group | null;
    passengerAvatar: THREE.Object3D | null;
    passengerRig: HumanRigController | null;
    passengerBag: THREE.Group | null;
    friend: THREE.Group | null;
    friendAvatar: THREE.Object3D | null;
    friendRig: HumanRigController | null;
    bayZ: number;
    phaseOffset: number;
    isPickup: boolean;
    isFriendCar: boolean;
  }
  interface JetbridgeBoarder {
    root: THREE.Group;
    avatarRoot: THREE.Object3D;
    bag: THREE.Group | null;
    rig: HumanRigController;
    personality: PersonPersonalityProfile;
    gateIdx: number;
    gateX: number;
    gateZ: number;
    lateralOffsetZ: number;
    phaseOffset: number;
    speed: number;
  }
  interface GateAircraftUnit {
    gateIdx: number;
    airliner: THREE.Group | null;
    pushbackTug: THREE.Group | null;
    dockedX: number;
    dockedZ: number;
    tugDockedX: number;
    tugDockedZ: number;
  }
  interface CurbWalker {
    root: THREE.Group;
    avatarRoot: THREE.Object3D;
    bag: THREE.Group | null;
    rig: HumanRigController;
    personality: PersonPersonalityProfile;
    x: number;
    zMin: number;
    zMax: number;
    phaseOffset: number;
    speed: number;
  }
  interface BaggageHandlerUnit {
    carouselIdx: 0 | 1;
    workerRoot: THREE.Group;
    workerAvatar: THREE.Object3D;
    workerRig: HumanRigController;
    bayZ: number;
    /** Exact 8 flight suitcases matching `baggageClaimSystem.ts` seeds for seamless handoff! */
    flightBags: THREE.Group[];
  }
  interface GateCargoUnit {
    gateIdx: number;
    beltLoaderRoot: THREE.Group | null;
    beltLoaderX: number;
    beltLoaderZ: number;
    /** 8 tracked arrival bags (exact same seeds as carousel) + 3 outbound departure bags on boom! */
    boomBags: THREE.Group[];
    outboundBoomBags: THREE.Group[];
    trainRoot: THREE.Group | null;
    cartBags: THREE.Group[];
    planeX: number;
    planeZ: number;
    bayX: number;
    bayZ: number;
  }

  const curbDropoffs: CurbDropoffUnit[] = [];
  const jetbridgeBoarders: JetbridgeBoarder[] = [];
  const gateAircraftUnits: GateAircraftUnit[] = [];
  const curbWalkers: CurbWalker[] = [];
  const baggageHandlers: BaggageHandlerUnit[] = [];
  const gateCargoUnits: GateCargoUnit[] = [];
  let lastAnimElapsed = -1;
  const _xferFrom = new THREE.Vector3();
  const _xferTo = new THREE.Vector3();

  const attachProps = (propsMap: Map<InteriorPropKind, THREE.Group>) => {
    loadedPropsMap = propsMap;
    luggageCartTemplate = propsMap.get('hotel_luggage_cart') ?? null;

    const placeModel = (
      kind: InteriorPropKind,
      x: number,
      y: number,
      z: number,
      rotY = 0,
      scale = 1.0,
      castShadow = true,
    ): THREE.Group | null => {
      const src = propsMap.get(kind);
      if (!src) return null;
      const inst = src.clone(true);
      inst.position.set(x, y, z);
      inst.rotation.y = rotY;
      if (scale !== 1.0) inst.scale.setScalar(scale);
      inst.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.castShadow = castShadow;
          obj.receiveShadow = true;
        }
      });
      gltfRoot.add(inst);
      return inst;
    };

    // 1. 38m Major-Airport ATC Control Tower
    placeModel('aviation_atc_tower', atc.x, Y, atc.z, 0, atc.scale, true);

    // 2. Arched Barrel-Roof Executive Hangars & Fuel Farm
    for (const h of AIRFIELD_LAYOUT.hangars) {
      placeModel('aviation_hangar', h.x, Y, h.z, 0, 1.0, true);
    }
    placeModel('aviation_fuel_farm', AIRFIELD_LAYOUT.fuelFarm.x, Y, AIRFIELD_LAYOUT.fuelFarm.z, 0, 1.0, true);

    // 3. 3 MASSIVE COMMERCIAL AIRLINERS AT TRANSLUCENT GLASS JETBRIDGES + PUSHBACK TUGS!
    //    Each airliner & pushback tug dynamically taxis in and pushes back in lockstep with the live FIDS schedule!
    for (let gi = 0; gi < AIRFIELD_LAYOUT.commercialGates.length; gi++) {
      const gate = AIRFIELD_LAYOUT.commercialGates[gi];
      const jb = placeModel('aviation_jetbridge', gate.jetbridgeX, Y + 0.02, gate.jetbridgeZ, 0, 1.0, true);
      if (jb) {
        // Make jetbridge side glass translucent so boarding & deplaning crowds are clearly visible!
        jb.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) {
            if (m instanceof THREE.MeshStandardMaterial && m.name === 'Jetway_Glass') {
              m.transparent = true;
              m.opacity = 0.34;
              m.depthWrite = false;
              m.needsUpdate = true;
            }
          }
        });
      }
      // rotY = -Math.PI * 0.5 points airliner nose (-Z local) EAST (+X) into the Terminal Jetbridge!
      const airliner = placeModel('aviation_airliner', gate.airlinerX, Y + 0.03, gate.airlinerZ, -Math.PI * 0.5, gate.scale, true);
      const pushbackTug = placeModel('aviation_pushback_tug', gate.tugX, Y + 0.03, gate.tugZ, Math.PI * 0.5, 1.0, true);
      gateAircraftUnits.push({
        gateIdx: gi,
        airliner,
        pushbackTug,
        dockedX: gate.airlinerX,
        dockedZ: gate.airlinerZ,
        tugDockedX: gate.tugX,
        tugDockedZ: gate.tugZ,
      });
    }

    // 4. South Executive Ramp Business Jets, Turboprops & Ground Support
    for (const ac of AIRFIELD_LAYOUT.parkedAircraft) {
      placeModel(ac.kind, ac.x, Y + 0.03, ac.z, ac.yaw, 1.0, true);
    }
    for (const gse of AIRFIELD_LAYOUT.groundSupport) {
      placeModel(gse.kind, gse.x, Y + 0.03, gse.z, gse.yaw, 1.0, true);
    }

    // 4b. ENCLOSED AIRSIDE BAGGAGE HANDLING & SORTATION ROOM (DIRECTLY BEHIND BAGGAGE CLAIM UNDER LEVEL 2!)
    // Tucked cleanly underneath the Level 2 North Gate Pier (X = -842.0..-830.2, Z = -534.0..-498.0, H = 4.52m)
    // so bags feeding through the floor-level wall curtains visibly originate from a REAL enclosed Baggage Sortation Room!
    const bagRoomWallMat = new THREE.MeshStandardMaterial({ color: 0xd0d7e0, roughness: 0.72, metalness: 0.12 });
    const bagRoomIntMat = new THREE.MeshStandardMaterial({ color: 0x3b4450, roughness: 0.78, metalness: 0.15 });
    const bagRoomLightMat = new THREE.MeshBasicMaterial({ color: 0xf4f9ff });
    const bagBeltMat = new THREE.MeshStandardMaterial({ color: 0x1a1e24, roughness: 0.82 });
    const bagSteelMat = new THREE.MeshStandardMaterial({ color: 0x7c8692, roughness: 0.35, metalness: 0.75 });
    const bagHazardMat = new THREE.MeshStandardMaterial({ color: 0xf2c138, roughness: 0.45 });

    // North & South solid industrial walls enclosing the Baggage Handling Room (-534 & -498) + ceiling soffit (4.48m)
    const bagWallN = new THREE.Mesh(new THREE.BoxGeometry(11.8, 4.48, 0.38), bagRoomWallMat);
    bagWallN.position.set(-836.1, Y + 2.24, -534.0);
    const bagWallS = new THREE.Mesh(new THREE.BoxGeometry(11.8, 4.48, 0.38), bagRoomWallMat);
    bagWallS.position.set(-836.1, Y + 2.24, -498.0);
    const bagCeiling = new THREE.Mesh(new THREE.BoxGeometry(11.8, 0.18, 36.0), bagRoomIntMat);
    bagCeiling.position.set(-836.1, Y + 4.42, -516.0);
    // West facade columns & upper header framing 2 wide open Airside Roll-Up Loading Bays (X = -842.0)
    const bagWestHeader = new THREE.Mesh(new THREE.BoxGeometry(0.42, 1.08, 36.2), bagRoomWallMat);
    bagWestHeader.position.set(-842.0, Y + 3.94, -516.0);
    const bagMidPier = new THREE.Mesh(new THREE.BoxGeometry(0.45, 3.45, 5.2), bagRoomWallMat);
    bagMidPier.position.set(-842.0, Y + 1.72, -516.0);
    gltfRoot.add(bagWallN, bagWallS, bagCeiling, bagWestHeader, bagMidPier);

    // Illuminated Overhead Industrial Fluorescent Strip Lights inside the Baggage Handling Room
    for (const lz of [-526.0, -516.0, -506.0]) {
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(8.8, 0.42), bagRoomLightMat);
      strip.rotation.x = Math.PI * 0.5;
      strip.position.set(-836.0, Y + 4.30, lz);
      gltfRoot.add(strip);
    }

    // Airside Baggage Make-Up Belt Feeders & Bay Structure inside BOTH bays (Carousel 1 & 2)!
    // Aligned directly behind Carousel 1 feeder (local x=26.36 -> worldZ=-506.36) & Carousel 2 feeder (local x=46.36 -> worldZ=-526.36)!
    for (const [bi, bz] of [
      [1, -506.36],
      [2, -526.36],
    ] as const) {
      // Back-of-house Sortation Infeed Conveyor Line running straight through the Baggage Handling Room into the wall!
      const sortBase = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.50, 1.38), bagSteelMat);
      sortBase.position.set(-834.0, Y + 0.25, bz);
      const sortBelt = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.08, 1.18), bagBeltMat);
      sortBelt.position.set(-834.0, Y + 0.52, bz);
      gltfRoot.add(sortBase, sortBelt);

      // Yellow safety bollards flanking each open Airside Loading Bay
      for (const dz of [-4.2, 4.2]) {
        const bol = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 1.1, 8), bagHazardMat);
        bol.position.set(-842.3, Y + 0.55, bz + dz);
        gltfRoot.add(bol);
      }

      // Yellow floor docking box marking the painted baggage-cart vehicle lane (Z = bz + 2.85 ± 0.85, 100% clear of worker aisle!)
      const dockStripe = new THREE.Mesh(new THREE.PlaneGeometry(5.8, 1.95), bagHazardMat);
      dockStripe.rotation.x = -Math.PI * 0.5;
      dockStripe.position.set(-837.2, Y + 0.03, bz + 2.85);
      gltfRoot.add(dockStripe);

      // Exterior Bay Header Sign above each Airside Baggage Handling Garage Bay (-842.26)
      const infeedTex = createAirfieldSignTexture(`BAGGAGE HANDLING BAY ${bi}`, '#141c28', '#ffffff', '#f2c138', `SORTATION ROOM · CAROUSEL ${bi}`, 512, 96);
      const infeedSign = new THREE.Mesh(
        new THREE.PlaneGeometry(5.2, 0.86),
        new THREE.MeshBasicMaterial({ map: infeedTex }),
      );
      infeedSign.rotation.y = -Math.PI * 0.5;
      infeedSign.position.set(-842.26, Y + 3.94, bz);
      gltfRoot.add(infeedSign);
    }

    // 5. Outdoor Departures Curbside Luggage Carts & Rolling Suitcases under the canopy!
    if (luggageCartTemplate) {
      for (const [cx, cz, ry] of [
        [-783.6, -492.0, 0.25],
        [-783.6, -468.0, -0.2],
        [-783.6, -508.0, 0.15],
      ] as const) {
        const cart = luggageCartTemplate.clone(true);
        cart.position.set(cx, Y, cz);
        cart.rotation.y = ry;
        gltfRoot.add(cart);
      }
    }

    // 6. Windsocks (West Segmented Circle + South Helipad)
    placeModel('helicopter_pad_beacon', ws.x, Y + 0.02, ws.z, 0.4, 1.45, false);
    placeModel('helicopter_pad_beacon', hp.x + 11.2, Y + 0.02, hp.z - 8.5, 0.4, 1.1, false);

    // 7. Live Ambient Commercial Airliner gliding in on periodic Runway 36L approaches!
    const airlinerSrc = propsMap.get('aviation_airliner') ?? propsMap.get('aviation_bizjet');
    if (airlinerSrc) {
      ambientAirliner = airlinerSrc.clone(true);
      ambientAirliner.scale.setScalar(0.82);
      ambientAirliner.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.castShadow = false;
          obj.receiveShadow = false;
        }
      });
      gltfRoot.add(ambientAirliner);
    }
  };

  // ─── 13b. BUSTLING LIVE CURBSIDE TAXI DROP-OFFS, TRAVELERS & JETBRIDGE BOARDING! ─
  const attachActivity = (
    cloneCar: (kind: CarModelKind) => THREE.Group | null,
    clonePedestrian: (variantIndex?: number, uniform?: NpcUniformKind) => ClonedPerson | null,
  ) => {
    let luggageSeq = 1;
    const makeRollingBag = (seedKey: string): THREE.Group | null => {
      if (!loadedPropsMap) return null;
      return createVariedLuggageMesh(loadedPropsMap, `${seedKey}:${luggageSeq++}`, true);
    };

    // A. 6 Live Airport Curbside Taxis & Friends' Cars continuously pulling up, stopping with hazard lights:
    //    - Arrivals Pick-Ups (Taxi + Friends' SUV/EV): Traveler walks out of terminal pulling tilted suitcase ->
    //      greets friend (for friend's car) -> walks to rear trunk & lifts suitcase inside -> gets into car -> drives off!
    //    - Departures Drop-Offs (Taxi + Friend's Coupe): Passenger steps out -> unloads suitcase from rear trunk ->
    //      pulls tilted rolling suitcase straight through the glass Departures doors -> car drives off!
    const curbSpecs: {
      kind: CarModelKind;
      bayZ: number;
      phaseOffset: number;
      isPickup: boolean;
      pedVariant: number;
      friendVariant?: number;
    }[] = [
      { kind: 'taxi',  bayZ: -454.0, phaseOffset: 0.42, isPickup: true,  pedVariant: 0 },
      { kind: 'suv',   bayZ: -478.0, phaseOffset: 0.50, isPickup: true,  pedVariant: 1, friendVariant: 5 },
      { kind: 'taxi',  bayZ: -502.0, phaseOffset: 0.58, isPickup: false, pedVariant: 3 },
      { kind: 'ev',    bayZ: -466.0, phaseOffset: 0.14, isPickup: true,  pedVariant: 2, friendVariant: 4 },
      { kind: 'taxi',  bayZ: -490.0, phaseOffset: 0.78, isPickup: false, pedVariant: 4 },
      { kind: 'coupe', bayZ: -512.0, phaseOffset: 0.92, isPickup: false, pedVariant: 5 },
    ];
    const hazardGeo = new THREE.BoxGeometry(1.75, 0.16, 0.12);

    for (let i = 0; i < curbSpecs.length; i++) {
      const spec = curbSpecs[i];
      const car = cloneCar(spec.kind) ?? cloneCar('ev');
      if (!car) continue;
      car.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.castShadow = false;
          obj.receiveShadow = true;
        }
      });
      const hazardMat = new THREE.MeshBasicMaterial({ color: 0xffa818 });
      const hazardGlow = new THREE.Mesh(hazardGeo, hazardMat);
      hazardGlow.position.set(0, 0.72, 2.15);
      hazardGlow.visible = false;
      car.add(hazardGlow);
      activityRoot.add(car);

      const clonedPed = clonePedestrian(spec.pedVariant);
      let passenger: THREE.Group | null = null;
      let passengerAvatar: THREE.Object3D | null = null;
      let passengerRig: HumanRigController | null = null;
      let passengerBag: THREE.Group | null = null;
      if (clonedPed) {
        passenger = new THREE.Group();
        passenger.add(clonedPed.scene);
        passengerAvatar = clonedPed.scene;
        passengerRig = createHumanRigController(clonedPed.scene, clonedPed.animations);
        passengerRig.update(0.016, 2.2, false, true, i * 0.7);
        activityRoot.add(passenger);

        // Keep bag as sibling in activityRoot so it can smoothly transition between trunk loading & hand-pulled rolling!
        passengerBag = makeRollingBag(`curb-dropoff-${i}`);
        if (passengerBag) activityRoot.add(passengerBag);
      }

      // Friend / Driver greeting arriving traveler beside their car for friend pickups!
      let friend: THREE.Group | null = null;
      let friendAvatar: THREE.Object3D | null = null;
      let friendRig: HumanRigController | null = null;
      if (spec.isPickup && spec.friendVariant !== undefined) {
        const clonedFriend = clonePedestrian(spec.friendVariant);
        if (clonedFriend) {
          friend = new THREE.Group();
          friend.add(clonedFriend.scene);
          friendAvatar = clonedFriend.scene;
          friendRig = createHumanRigController(clonedFriend.scene, clonedFriend.animations);
          friendRig.update(0.016, 0, false, true, i * 1.3);
          friend.visible = false;
          activityRoot.add(friend);
        }
      }

      curbDropoffs.push({
        car,
        hazardGlow,
        hazardMat,
        passenger,
        passengerAvatar,
        passengerRig,
        passengerBag,
        friend,
        friendAvatar,
        friendRig,
        bayZ: spec.bayZ,
        phaseOffset: spec.phaseOffset,
        isPickup: spec.isPickup,
        isFriendCar: spec.kind !== 'taxi',
      });
    }

    // B. 6 Parked Taxis & Passenger Cars lining the Short-Term Parking & Airport Taxi Stand (-757.5)!
    const lotCars: { kind: CarModelKind; z: number }[] = [
      { kind: 'taxi', z: -515 },
      { kind: 'taxi', z: -505 },
      { kind: 'suv', z: -495 },
      { kind: 'ev', z: -475 },
      { kind: 'taxi', z: -465 },
      { kind: 'coupe', z: -445 },
    ];
    for (const lc of lotCars) {
      const c = cloneCar(lc.kind) ?? cloneCar('ev');
      if (!c) continue;
      c.position.set(-757.5, 0.04, lc.z);
      c.rotation.y = Math.PI * 0.5;
      activityRoot.add(c);
    }

    // C. 6 Live Curbside Travelers & Skycap Porters bustling under the Departures/Arrivals Canopy!
    const walkerSpecs: { x: number; zMin: number; zMax: number; phase: number; speed: number; variant: number; uniform?: NpcUniformKind }[] = [
      { x: -781.2, zMin: -516, zMax: -474, phase: 0.12, speed: 1.35, variant: 2 },
      { x: -782.4, zMin: -498, zMax: -454, phase: 0.45, speed: 1.25, variant: 4 },
      { x: -781.6, zMin: -482, zMax: -440, phase: 0.78, speed: 1.4, variant: 1 },
      { x: -783.2, zMin: -512, zMax: -468, phase: 0.30, speed: 1.15, variant: 0, uniform: 'ramp' },
      { x: -782.8, zMin: -490, zMax: -446, phase: 0.64, speed: 1.2, variant: 5, uniform: 'ramp' },
      { x: -780.8, zMin: -522, zMax: -480, phase: 0.88, speed: 1.3, variant: 3 },
    ];
    for (let i = 0; i < walkerSpecs.length; i++) {
      const wsSpec = walkerSpecs[i];
      const clonedPed = clonePedestrian(wsSpec.variant, wsSpec.uniform);
      if (!clonedPed) continue;
      const personality = createPersonPersonality(700 + i * 29);
      const pRoot = new THREE.Group();
      clonedPed.scene.scale.setScalar(personality.heightScale);
      pRoot.add(clonedPed.scene);
      const bag = !wsSpec.uniform ? makeRollingBag(`curb-walker-${i}`) : null;
      if (bag) pRoot.add(bag);
      const rig = createHumanRigController(clonedPed.scene, clonedPed.animations, personality.walkClip);
      rig.update(0.016, 2.2 * personality.speedMul, false, true, i * 0.9);
      activityRoot.add(pRoot);
      curbWalkers.push({
        root: pRoot,
        avatarRoot: clonedPed.scene,
        bag,
        rig,
        personality,
        x: wsSpec.x,
        zMin: wsSpec.zMin,
        zMax: wsSpec.zMax,
        phaseOffset: wsSpec.phase,
        speed: wsSpec.speed * personality.speedMul,
      });
    }

    // D. 21 Messy, Clumpy Live Jetbridge Passengers (7 per gate — couples, staggered clusters, varied speeds!
    //    Deplaning EAST on arrivals, Boarding WEST on departures, QUIET between flights!)
    const clumpyPhases = [0.04, 0.09, 0.23, 0.38, 0.42, 0.67, 0.84];
    const clumpyLatZ = [-0.42, 0.38, -0.18, 0.44, -0.32, 0.22, -0.10];
    const clumpySpeeds = [0.052, 0.050, 0.039, 0.056, 0.054, 0.044, 0.048];
    for (let gi = 0; gi < AIRFIELD_LAYOUT.commercialGates.length; gi++) {
      const gate = AIRFIELD_LAYOUT.commercialGates[gi];
      for (let bi = 0; bi < clumpyPhases.length; bi++) {
        const clonedPed = clonePedestrian(gi * 13 + bi * 7 + 2);
        if (!clonedPed) continue;
        const personality = createPersonPersonality(900 + gi * 43 + bi * 17);
        const pRoot = new THREE.Group();
        clonedPed.scene.scale.setScalar(personality.heightScale);
        pRoot.add(clonedPed.scene);
        const bag = bi % 5 !== 4 ? makeRollingBag(`jetbridge-${gate.gateLabel}-${bi}`) : null;
        if (bag) pRoot.add(bag);
        const rig = createHumanRigController(clonedPed.scene, clonedPed.animations, personality.walkClip);
        rig.update(0.016, 2.1 * personality.speedMul, false, true, (gi * 7 + bi) * 0.65);
        activityRoot.add(pRoot);
        jetbridgeBoarders.push({
          root: pRoot,
          avatarRoot: clonedPed.scene,
          bag,
          rig,
          personality,
          gateIdx: gi,
          gateX: gate.jetbridgeX,
          gateZ: gate.jetbridgeZ,
          lateralOffsetZ: clumpyLatZ[bi],
          phaseOffset: (clumpyPhases[bi] + gi * 0.13) % 1.0,
          speed: clumpySpeeds[bi] * personality.speedMul,
        });
      }
    }

    // E. 2 LIVE RAMP BAGGAGE HANDLERS inside Baggage Handling Bays 1 & 2 lifting the exact 8 flight suitcases
    //    from the docked covered baggage cart onto the back-of-house belt (synced 1:1 with `airportSimulation.ts`!)
    const bayHandlerDefs: { carouselIdx: 0 | 1; cid: string; bayZ: number; pedVariant: number }[] = [
      { carouselIdx: 0, cid: 'c1', bayZ: -506.36, pedVariant: 2 },
      { carouselIdx: 1, cid: 'c2', bayZ: -526.36, pedVariant: 3 },
    ];
    for (const bd of bayHandlerDefs) {
      // Proper KSLC Airport Ramp Crew Uniform (hi-vis lime safety vest, reflective stripes & ear defenders!)
      const clonedWorker = clonePedestrian(bd.pedVariant, 'ramp');
      if (!clonedWorker) continue;
      const wRoot = new THREE.Group();
      wRoot.add(clonedWorker.scene);
      const wRig = createHumanRigController(clonedWorker.scene, clonedWorker.animations);
      wRig.update(0.016, 0, false, true, bd.carouselIdx * 1.1);
      activityRoot.add(wRoot);

      const flightBags: THREE.Group[] = [];
      if (loadedPropsMap) {
        for (let bi = 0; bi < BAGS_PER_FLIGHT; bi++) {
          // Exact same seed key as `baggageClaimSystem.ts` so the SAME suitcase travels from plane -> bay -> carousel!
          const fb = createVariedLuggageMesh(loadedPropsMap, `flight-carousel-${bd.cid}-bag-${bi}`, false);
          if (!fb) continue;
          fb.visible = false;
          activityRoot.add(fb);
          flightBags.push(fb);
        }
      }
      baggageHandlers.push({
        carouselIdx: bd.carouselIdx,
        workerRoot: wRoot,
        workerAvatar: clonedWorker.scene,
        workerRig: wRig,
        bayZ: bd.bayZ,
        flightBags,
      });
    }

    // F. 3 MOBILE BELT-LOADER TRUCKS + 3 COVERED BAGGAGE CART TRAINS servicing Gates A1, A2 & B1!
    //    Unloads actual suitcases DOWN the inclined belt loader from each 787's aft cargo hold onto the
    //    covered baggage cart -> tractor hauls the full cart straight into Baggage Handling Bay 1 or 2!
    const tugSrc = loadedPropsMap?.get('aviation_pushback_tug') ?? null;
    const beltLoaderSrc = loadedPropsMap?.get('aviation_belt_loader') ?? null;
    const bagCartSrc = loadedPropsMap?.get('aviation_baggage_cart') ?? null;

    const gateRouteTargets: { bayX: number; bayZ: number; seedPrefix: string }[] = [
      { bayX: -841.8, bayZ: -526.36 + 2.85, seedPrefix: 'flight-carousel-c2' }, // Gate A1 -> Bay 2 (Carousel 2)
      { bayX: -841.8, bayZ: -506.36 + 2.85, seedPrefix: 'flight-carousel-c1' }, // Gate A2 -> Bay 1 (Carousel 1)
      { bayX: -846.0, bayZ: -449.5,         seedPrefix: 'flight-gate-b1' },     // Gate B1 -> South Cargo Bay
    ];

    for (let gi = 0; gi < AIRFIELD_LAYOUT.commercialGates.length; gi++) {
      const gate = AIRFIELD_LAYOUT.commercialGates[gi];
      const target = gateRouteTargets[gi];
      // Park Belt-Loader Truck cleanly behind the wing trailing edge, kissing the 787 starboard aft belly cargo door!
      const blX = gate.airlinerX - 11.2 * gate.scale;
      const blZ = gate.airlinerZ + 2.35 * gate.scale + 3.65;
      let beltLoaderRoot: THREE.Group | null = null;
      if (beltLoaderSrc) {
        beltLoaderRoot = beltLoaderSrc.clone(true);
        beltLoaderRoot.position.set(blX, Y + 0.02, blZ);
        beltLoaderRoot.rotation.y = 0; // -Z nose (elevated conveyor tip) kisses the 787 aft belly cargo door!
        beltLoaderRoot.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
          }
        });
        activityRoot.add(beltLoaderRoot);
      }

      // Tracked arrival suitcases riding DOWN the belt loader boom + outbound suitcases riding UP during boarding!
      const boomBags: THREE.Group[] = [];
      const outboundBoomBags: THREE.Group[] = [];
      if (loadedPropsMap) {
        for (let bi = 0; bi < BAGS_PER_FLIGHT; bi++) {
          const bb = createVariedLuggageMesh(loadedPropsMap, `${target.seedPrefix}-bag-${bi}`, false);
          if (!bb) continue;
          bb.visible = false;
          activityRoot.add(bb);
          boomBags.push(bb);
        }
        for (let oi = 0; oi < 3; oi++) {
          const ob = createVariedLuggageMesh(loadedPropsMap, `outbound-${gate.gateLabel}-${oi}`, false);
          if (!ob) continue;
          ob.visible = false;
          activityRoot.add(ob);
          outboundBoomBags.push(ob);
        }
      }

      // Live Tarmac Baggage Tractor + Covered Airport Baggage Cart (`aviation_baggage_cart.glb`)!
      let trainRoot: THREE.Group | null = null;
      const cartBags: THREE.Group[] = [];
      if (tugSrc) {
        trainRoot = new THREE.Group();
        const tug = tugSrc.clone(true);
        tug.scale.setScalar(0.74);
        trainRoot.add(tug);

        const cartZ = 5.65;
        if (bagCartSrc) {
          const cart = bagCartSrc.clone(true);
          // Positioned cleanly behind the tug (+Z = +5.65m) so its A-frame towbar eye hitches right to the rear pintle!
          cart.position.set(0, 0, cartZ);
          cart.traverse((obj) => {
            if (obj instanceof THREE.Mesh) {
              obj.castShadow = true;
              obj.receiveShadow = true;
            }
          });
          trainRoot.add(cart);
        }

        if (loadedPropsMap) {
          // Place all 8 flight suitcases solidly ON the galvanized steel cart deck (y = 0.50m, zero floating!)
          // arranged in 2 rows × 4 columns strictly inside the open-sided canopy cage!
          for (let bi = 0; bi < BAGS_PER_FLIGHT; bi++) {
            const cb = createVariedLuggageMesh(loadedPropsMap, `${target.seedPrefix}-bag-${bi}`, false);
            if (!cb) continue;
            const col = bi % 2;
            const row = Math.floor(bi / 2); // 0..3 along cart length (-0.96 .. +0.96)
            const zRow = cartZ - 0.96 + row * 0.64;
            cb.position.set(-0.34 + col * 0.68, 0.50, zRow);
            cb.rotation.y = (bi % 3 - 1) * 0.14;
            cb.visible = false;
            trainRoot.add(cb);
            cartBags.push(cb);
          }
        }
        activityRoot.add(trainRoot);
      }

      gateCargoUnits.push({
        gateIdx: gi,
        beltLoaderRoot,
        beltLoaderX: blX,
        beltLoaderZ: blZ,
        boomBags,
        outboundBoomBags,
        trainRoot,
        cartBags,
        planeX: blX + 6.4,
        planeZ: blZ + 4.35,
        bayX: target.bayX,
        bayZ: target.bayZ,
      });
    }

    // Immediately position every dynamic airport entity at elapsed=0 so initial screenshots reflect exact sim state!
    updateDynamicActivity(0, 0.016);
  };

  const updateDynamicActivity = (elapsed: number, dt: number) => {
    const safeDt = Math.min(0.05, Math.max(0.004, dt));
    const sim = evaluateAirportSimulation(elapsed);

    // 1. Update 6 Curbside Drop-Off / Pick-Up Taxis & Friends' Cars on staggered non-synced periods!
    //    Each curb bay runs on its own distinct period (37s..59s) so cars never form an artificial synced loop,
    //    and arrival pickup waves stay busiest when flights are actively discharging bags!
    const curbPeriods = [39.0, 47.0, 43.0, 53.0, 41.0, 57.0];
    for (let i = 0; i < curbDropoffs.length; i++) {
      const u = curbDropoffs[i];
      const cycleSec = curbPeriods[i % curbPeriods.length];
      const t = ((elapsed / cycleSec) + u.phaseOffset) % 1.0;
      const startZ = -325.0;
      const endZ = -562.0;
      let cx = -775.4;
      let cz = startZ;
      let yaw = 0; // -Z forward = driving North along Terminal Blvd!
      let stopped = false;

      if (t < 0.34) {
        // Approach from south along Terminal Blvd and merge smoothly into the Departures/Arrivals curb bay
        const p = t / 0.34;
        const ease = 1 - Math.pow(1 - p, 2.1);
        cz = startZ + (u.bayZ - startZ) * ease;
        const mergeT = Math.max(0, Math.min(1, (p - 0.55) / 0.45));
        const smoothMerge = mergeT * mergeT * (3 - 2 * mergeT);
        cx = -775.4 + (-777.9 - -775.4) * smoothMerge;
        yaw = mergeT > 0.02 && mergeT < 0.98 ? 0.14 * Math.sin(mergeT * Math.PI) : 0;
      } else if (t < 0.68) {
        // Stopped at the yellow airport curb with hazard lights blinking while passenger exits/enters!
        cx = -777.9;
        cz = u.bayZ;
        yaw = 0;
        stopped = true;
      } else {
        // Pull back out into Terminal Blvd and accelerate north toward Palmetto Expressway
        const p = (t - 0.68) / 0.32;
        const ease = p * p;
        cz = u.bayZ + (endZ - u.bayZ) * ease;
        const unmergeT = Math.max(0, Math.min(1, p / 0.35));
        const smoothUnmerge = unmergeT * unmergeT * (3 - 2 * unmergeT);
        cx = -777.9 + (-775.4 - -777.9) * smoothUnmerge;
        yaw = unmergeT > 0.02 && unmergeT < 0.98 ? -0.14 * Math.sin(unmergeT * Math.PI) : 0;
      }

      u.car.position.set(cx, 0.04, cz);
      u.car.rotation.y = yaw;
      u.hazardGlow.visible = stopped && Math.floor(elapsed * 2.6 + i) % 2 === 0;

      if (u.passenger && u.passengerAvatar && u.passengerRig) {
        const faceDir = (dx: number, dz: number) => Math.atan2(-dx, -dz);
        if (stopped) {
          const stopP = (t - 0.34) / 0.34; // 0..1 while car is halted at the airport curb
          const terminalX = -785.6;
          const curbX = -779.6;
          const trunkX = -778.1;
          const trunkZ = u.bayZ + 2.55; // Behind rear bumper of car facing -Z
          const doorX = -779.15;
          const doorZ = u.bayZ + 0.25;

          if (u.isPickup) {
            // ── ARRIVALS PICK-UP (TAXI OR FRIEND'S CAR!) ──
            // 0.00..0.48: Arriving traveler walks OUT of terminal pulling tilted rolling suitcase to rear trunk!
            // 0.48..0.68: Traveler lifts suitcase UP & INTO the rear trunk!
            // 0.68..0.88: Traveler walks forward to passenger door & gets inside!
            if (u.friend && u.friendAvatar && u.friendRig) {
              // Friend stands beside their car waving/greeting until both get inside!
              u.friend.visible = stopP > 0.05 && stopP < 0.88;
              if (u.friend.visible) {
                const friendZ = stopP < 0.68 ? u.bayZ + 1.45 : u.bayZ + 1.45 - ((stopP - 0.68) / 0.20) * 1.45;
                u.friend.position.set(-779.25, Y, friendZ);
                u.friend.rotation.y = stopP < 0.68 ? Math.PI * 0.5 : 0; // Face West toward terminal, then walk to driver/curb door
                u.friendRig.update(safeDt, stopP < 0.68 ? 0 : 1.8, false, true, elapsed + i * 2.1);
              }
            }

            if (stopP < 0.48) {
              const p = stopP / 0.48;
              const px = terminalX + (curbX - terminalX) * p;
              const startZ = u.bayZ + (-480.0 - u.bayZ) * 0.25;
              const pz = startZ + (trunkZ - startZ) * p;
              u.passenger.visible = true;
              u.passenger.position.set(px, Y, pz);
              u.passenger.rotation.y = faceDir(curbX - terminalX, trunkZ - startZ);
              u.passengerRig.update(safeDt, 2.2, false, true, elapsed + i);
              if (u.passengerBag) {
                u.passengerBag.visible = true;
                applyLuggagePullPose(u.passengerAvatar, u.passengerBag, true, elapsed + i, true);
              }
            } else if (stopP < 0.68) {
              // Biomechanical two-hand squat-grip -> heave -> lean & set suitcase neatly INTO rear trunk!
              const lp = (stopP - 0.48) / 0.20;
              u.passenger.visible = true;
              u.passenger.position.set(curbX + 0.55, Y, trunkZ);
              u.passenger.rotation.y = 0; // Face -Z straight into the car's open rear trunk!
              u.passengerRig.update(safeDt, 0, false, true, elapsed + i);
              _xferFrom.set(curbX + 0.50, Y, trunkZ - 0.34);
              _xferTo.set(trunkX, Y + 0.78, trunkZ - 0.80);
              applyLuggageTransferPose(u.passengerAvatar, u.passengerBag, {
                progress: lp,
                fromPos: _xferFrom,
                toPos: _xferTo,
                fromPitch: 0,
                toPitch: Math.PI * 0.45,
                fromYaw: 0,
                toYaw: 0,
                carryHeight: 0.94,
                carryForward: 0.36,
                liftClearance: 0.12,
                hideAfterRelease: true,
              });
            } else if (stopP < 0.88) {
              // Walk forward along curb to passenger door & get inside the taxi / friend's car!
              const gp = (stopP - 0.68) / 0.20;
              const px = curbX + 0.35 + (doorX - (curbX + 0.35)) * gp;
              const pz = trunkZ + (doorZ - trunkZ) * gp;
              u.passenger.visible = gp < 0.88;
              u.passenger.position.set(px, Y, pz);
              u.passenger.rotation.y = gp < 0.72 ? 0 : -Math.PI * 0.5; // Walk -Z to door, then turn East into cabin!
              u.passengerRig.update(safeDt, 2.0, false, true, elapsed + i);
              if (u.passengerBag) u.passengerBag.visible = false; // Stowed in trunk!
            } else {
              u.passenger.visible = false;
              if (u.passengerBag) u.passengerBag.visible = false;
            }
          } else {
            // ── DEPARTURES DROP-OFF (TAXI OR FRIEND'S CAR!) ──
            // 0.06..0.24: Passenger steps out of door & walks to rear trunk
            // 0.24..0.44: Lifts suitcase OUT of trunk onto the curb
            // 0.44..0.96: Grips handle & pulls tilted rolling suitcase straight into the Departures doors!
            if (u.friend) u.friend.visible = false;
            if (stopP < 0.06 || stopP > 0.96) {
              u.passenger.visible = false;
              if (u.passengerBag) u.passengerBag.visible = false;
            } else if (stopP < 0.24) {
              const p = (stopP - 0.06) / 0.18;
              const px = doorX + (curbX + 0.4 - doorX) * p;
              const pz = doorZ + (trunkZ - doorZ) * p;
              u.passenger.visible = true;
              u.passenger.position.set(px, Y, pz);
              u.passenger.rotation.y = Math.PI; // Walk +Z back to the trunk!
              u.passengerRig.update(safeDt, 2.0, false, true, elapsed + i);
              if (u.passengerBag) u.passengerBag.visible = false;
            } else if (stopP < 0.44) {
              // Biomechanical reach into rear trunk -> heave out -> squat & plant wheels cleanly onto curb!
              const up = (stopP - 0.24) / 0.20;
              u.passenger.visible = true;
              u.passenger.position.set(curbX + 0.45, Y, trunkZ);
              u.passenger.rotation.y = 0; // Face -Z into the rear trunk!
              u.passengerRig.update(safeDt, 0, false, true, elapsed + i);
              _xferFrom.set(trunkX, Y + 0.78, trunkZ - 0.80);
              _xferTo.set(curbX + 0.42, Y, trunkZ - 0.34);
              applyLuggageTransferPose(u.passengerAvatar, u.passengerBag, {
                progress: up,
                fromPos: _xferFrom,
                toPos: _xferTo,
                fromPitch: Math.PI * 0.45,
                toPitch: 0,
                fromYaw: 0,
                toYaw: 0,
                carryHeight: 0.92,
                carryForward: 0.36,
                liftClearance: 0.10,
                hideBeforeGrip: true,
              });
            } else {
              const wp = (stopP - 0.44) / 0.52;
              const px = curbX + (terminalX - curbX) * wp;
              const endZ = u.bayZ + (-480.0 - u.bayZ) * 0.25;
              const pz = trunkZ + (endZ - trunkZ) * wp;
              u.passenger.visible = true;
              u.passenger.position.set(px, Y, pz);
              u.passenger.rotation.y = faceDir(terminalX - curbX, endZ - trunkZ);
              u.passengerRig.update(safeDt, 2.2, false, true, elapsed + i);
              if (u.passengerBag) {
                u.passengerBag.visible = true;
                applyLuggagePullPose(u.passengerAvatar, u.passengerBag, true, elapsed + i, true);
              }
            }
          }
        } else {
          u.passenger.visible = false;
          if (u.passengerBag) u.passengerBag.visible = false;
          if (u.friend) u.friend.visible = false;
        }
      }
    }

    // 2. Update 6 Curbside Travelers & Skycaps walking along the Arrivals/Departures canopy sidewalk
    for (let i = 0; i < curbWalkers.length; i++) {
      const w = curbWalkers[i];
      const span = Math.max(1, w.zMax - w.zMin);
      const raw = ((elapsed * w.speed) / (span * 2) + w.phaseOffset) % 1.0;
      const goingNorth = raw < 0.5;
      const p = goingNorth ? raw * 2 : (1 - raw) * 2;
      const wz = w.zMax - p * span;
      w.root.position.set(w.x, Y, wz);
      w.root.rotation.y = goingNorth ? 0 : Math.PI;
      w.rig.update(safeDt, 2.1 * w.personality.speedMul, false, true, elapsed + i * 1.1);
      applyPersonMannerismPose(w.avatarRoot, w.personality, true, elapsed + i * 1.1, Boolean(w.bag));
      if (w.bag) {
        applyLuggagePullPose(w.avatarRoot, w.bag, true, elapsed + i * 1.1, false);
      }
    }

    // 3. Update 21 Messy Clumpy Live Jetbridge Passengers + 3 Wide-Body Airliners (Taxi-In & Pushback!)
    for (let i = 0; i < gateAircraftUnits.length; i++) {
      const ga = gateAircraftUnits[i];
      const gateSim = sim.gates[ga.gateIdx];
      if (!gateSim) continue;
      const away = gateSim.aircraftMotion === 'AWAY';
      if (ga.airliner) {
        ga.airliner.visible = !away;
        ga.airliner.position.set(ga.dockedX - gateSim.aircraftOffsetM, Y + 0.03, ga.dockedZ);
      }
      if (ga.pushbackTug) {
        const tugShift = gateSim.aircraftMotion === 'PUSHING_BACK' ? gateSim.aircraftOffsetM : 0;
        ga.pushbackTug.position.set(ga.tugDockedX - tugShift, Y + 0.03, ga.tugDockedZ);
      }
    }

    for (let i = 0; i < jetbridgeBoarders.length; i++) {
      const b = jetbridgeBoarders[i];
      const gateSim = sim.gates[b.gateIdx];
      if (!gateSim || gateSim.jetbridgeFlow === 'NONE') {
        b.root.visible = false;
        continue;
      }
      b.root.visible = true;
      const p = (elapsed * b.speed + b.phaseOffset) % 1.0;
      const swayZ = b.lateralOffsetZ + Math.sin(p * Math.PI * 3 + i) * 0.14;
      if (gateSim.jetbridgeFlow === 'DEPLANING') {
        // Walk EAST (+X) from Aircraft L1 Door (-19.8) -> Terminal Rotunda (-2.6)!
        const bx = b.gateX - 19.8 + p * 17.2;
        b.root.position.set(bx, Y + 5.34, b.gateZ + swayZ);
        b.root.rotation.y = -Math.PI * 0.5; // -Z forward points +X (East into terminal!)
      } else {
        // Walk WEST (-X) from Terminal Rotunda (-2.6) -> Aircraft L1 Door (-19.8)!
        const bx = b.gateX - 2.6 - p * 17.2;
        b.root.position.set(bx, Y + 5.34, b.gateZ + swayZ);
        b.root.rotation.y = Math.PI * 0.5; // -Z forward points -X (West into 787!)
      }
      b.rig.update(safeDt, 1.95 * b.personality.speedMul, false, true, elapsed + i * 0.8);
      applyPersonMannerismPose(b.avatarRoot, b.personality, true, elapsed + i * 0.8, Boolean(b.bag));
      if (b.bag) {
        applyLuggagePullPose(b.avatarRoot, b.bag, true, elapsed + i * 0.8, false);
      }
    }

    // 4. Update 2 Live Ramp Baggage Handlers inside Baggage Handling Bays 1 & 2 (synced 1:1 with Carousel 1 & 2!)
    //    Full biomechanical pick-up off docked covered cart -> heave to waist -> smooth 180° pivot & step ->
    //    bend & set suitcase flat onto the moving back-of-house belt (-836.6 -> -830.0) -> release & walk back!
    const beltStartX = -836.6;
    const backBeltLen = 6.6; // -836.6 -> -830.0 (straight through the wall into Baggage Claim!)
    for (let i = 0; i < baggageHandlers.length; i++) {
      const h = baggageHandlers[i];
      const gateSim = sim.carousels[h.carouselIdx];
      const wx = beltStartX;

      // Position any of the 8 flight bags currently riding the back-of-house belt (HANDLER_LIFTING is driven by IK!)
      for (let bi = 0; bi < h.flightBags.length; bi++) {
        const fb = h.flightBags[bi];
        const bs = gateSim.bags[bi];
        if (!bs) {
          fb.visible = false;
          continue;
        }
        if (bs.stage === 'BACK_BELT') {
          fb.visible = true;
          fb.position.set(beltStartX + bs.stageProgress * backBeltLen, Y + 0.64, h.bayZ + 0.12);
          fb.rotation.set(Math.PI * 0.5, (((bi * 37) % 11) - 5) * 0.05, 0, 'YXZ');
        } else if (bs.stage !== 'HANDLER_LIFTING') {
          fb.visible = false;
        }
      }

      // Animate Bay Ramp Worker: smooth biomechanical pick-up, 180° pivot, set-down & return walk!
      if (gateSim.handlerActiveBagIdx >= 0) {
        const p = gateSim.handlerLiftProgress;
        const activeBag = h.flightBags[gateSim.handlerActiveBagIdx] ?? null;
        // 0.00..0.34: Planted facing cart (+Z, rotY=PI) reaching & lifting suitcase off cart deck
        // 0.34..0.64: Smooth 180° pivot (PI -> 0) while stepping from cart (bayZ+1.48) -> belt edge (bayZ+0.84)!
        // 0.64..1.00: Planted facing belt (-Z, rotY=0) leaning forward to set suitcase flat onto moving belt & release!
        const turnU = Math.max(0, Math.min(1, (p - 0.34) / 0.30));
        const turnEase = turnU * turnU * (3 - 2 * turnU);
        const isStepping = p > 0.34 && p < 0.64;

        const wz = h.bayZ + 1.50 - turnEase * 0.66;
        const wyaw = Math.PI * (1 - turnEase); // Smooth 180° turn (zero snap!)
        h.workerRoot.position.set(wx, Y, wz);
        h.workerRoot.rotation.y = wyaw;
        h.workerRig.update(safeDt, isStepping ? 1.35 : 0, false, true, elapsed + i);

        _xferFrom.set(wx, Y + 0.54, h.bayZ + 2.18); // Resting cleanly inside docked covered cart (lane Z = bayZ+2.85!)
        _xferTo.set(wx, Y + 0.64, h.bayZ + 0.12);   // Flat landing spot on back-of-house sortation belt!
        const bagYaw = (((gateSim.handlerActiveBagIdx * 37) % 11) - 5) * 0.05;
        applyLuggageTransferPose(h.workerAvatar, activeBag, {
          progress: p,
          fromPos: _xferFrom,
          toPos: _xferTo,
          fromPitch: 0,
          toPitch: Math.PI * 0.5,
          fromYaw: Math.PI,
          toYaw: bagYaw,
          carryHeight: 0.82,
          carryForward: 0.36,
          liftClearance: 0.10,
        });
      } else if (gateSim.tugState === 'UNLOADING_AT_BAY') {
        // Smooth 180° turn & walk back from belt edge (bayZ+0.84) -> cart aisle (bayZ+1.50) ready for next suitcase!
        const sinceFirst = gateSim.tInCycle - BAG_TIMING.LIFT_START_OFFSET;
        const gapDur = Math.max(0.2, BAG_TIMING.LIFT_INTERVAL - BAG_TIMING.HANDLER_LIFT_DUR);
        const modT = sinceFirst >= 0 ? sinceFirst % BAG_TIMING.LIFT_INTERVAL : -1;
        const returnU =
          modT >= BAG_TIMING.HANDLER_LIFT_DUR
            ? Math.max(0, Math.min(1, (modT - BAG_TIMING.HANDLER_LIFT_DUR) / gapDur))
            : 1;
        const rEase = returnU * returnU * (3 - 2 * returnU);
        h.workerRoot.position.set(wx, Y, h.bayZ + 0.84 + rEase * 0.66);
        h.workerRoot.rotation.y = Math.PI * rEase;
        h.workerRig.update(safeDt, returnU < 0.96 ? 1.35 : 0, false, true, elapsed + i);
      } else {
        // Safe belt-side standby position (Z = bayZ+1.02, >= 1.0m CLEAR of the painted vehicle lane while tug enters/exits!)
        h.workerRoot.position.set(-834.8, Y, h.bayZ + 1.02);
        h.workerRoot.rotation.y = Math.PI * 0.48 + Math.sin(elapsed * 0.65 + i) * 0.14; // Facing West watching bay lane!
        h.workerRig.update(safeDt, 0, false, true, elapsed + i);
      }
    }

    // 5. Update 3 Mobile Belt-Loader Trucks & Covered Baggage Cart Trains across Gates A1, A2 & B1!
    const boomPitchRad = Math.atan2(2.68 - 0.82, 3.55 - (-3.30)); // ~15.2 deg matching aviation_belt_loader.glb
    for (let i = 0; i < gateCargoUnits.length; i++) {
      const cu = gateCargoUnits[i];
      const gateSim = sim.gates[cu.gateIdx];
      if (!gateSim) continue;

      // A. Animate suitcases sliding DOWN the inclined belt loader (on Arrivals) or UP (on Departures)!
      for (let bi = 0; bi < cu.boomBags.length; bi++) {
        const bb = cu.boomBags[bi];
        const bs = gateSim.bags[bi];
        if (gateSim.beltLoaderMode === 'UNLOADING' && bs && bs.stage === 'ON_BELT_LOADER') {
          const p = bs.stageProgress; // 0 = upper 787 cargo door, 1 = lower rear end beside baggage cart!
          const localZ = -3.45 + p * 6.65; // -Z is up-ramp aircraft nose, +Z is lower cart loading tail
          const localY = 2.74 - p * (2.68 - 0.82);
          bb.visible = true;
          bb.position.set(cu.beltLoaderX - 0.34, Y + localY, cu.beltLoaderZ + localZ);
          bb.rotation.set(Math.PI * 0.5 + boomPitchRad, 0, 0, 'YXZ');
        } else {
          bb.visible = false;
        }
      }
      for (let oi = 0; oi < cu.outboundBoomBags.length; oi++) {
        const ob = cu.outboundBoomBags[oi];
        if (gateSim.beltLoaderMode === 'LOADING') {
          // Outbound checked suitcases riding UP from baggage cart into the 787 aft belly!
          const p = ((elapsed * 0.28) + oi / cu.outboundBoomBags.length) % 1.0;
          const localZ = 3.20 - p * 6.65;
          const localY = 0.88 + p * (2.68 - 0.82);
          ob.visible = true;
          ob.position.set(cu.beltLoaderX - 0.34, Y + localY, cu.beltLoaderZ + localZ);
          ob.rotation.set(Math.PI * 0.5 + boomPitchRad, 0, 0, 'YXZ');
        } else {
          ob.visible = false;
        }
      }

      // B. Collision-Free 3-Stage Straight-Lane Bay Docking Path (NEVER whips 180° inside the bay or hits workers!):
      //    - p in [0.00, 0.52]: Drive across open West Apron between 787 (planeX, planeZ) and staging point (-858, bayZ)
      //    - p in [0.52, 0.68]: Smoothly align nose-WEST (+PI/2) out on the open apron (16m clear of Bay!)
      //    - p in [0.68, 1.00]: Straight East-West back-in / pull-out strictly along vehicle lane Z = bayZ!
      if (cu.trainRoot) {
        const p = gateSim.tugRouteProgress;
        const apronX = -858.0;
        let tx: number;
        let tz: number;
        let tyaw: number;

        if (p >= 0.68) {
          // Straight-line back-in (driving to bay) or straight pull-out (leaving bay) strictly along Z = cu.bayZ!
          const u = (p - 0.68) / 0.32;
          const ease = u * u * (3 - 2 * u);
          tx = apronX + (cu.bayX - apronX) * ease;
          tz = cu.bayZ;
          tyaw = Math.PI * 0.5; // Nose steadily faces West (+PI/2) -> zero swinging carts inside bay!
        } else if (p >= 0.52) {
          // Smooth turn out on the open apron staging zone (-858, bayZ) completely outside the Bay walls!
          const u = (p - 0.52) / 0.16;
          const ease = u * u * (3 - 2 * u);
          const toBayYaw = Math.atan2(-(apronX - cu.planeX), -(cu.bayZ - cu.planeZ));
          const toPlaneYaw = Math.atan2(-(cu.planeX - apronX), -(cu.planeZ - cu.bayZ));
          const legYaw =
            gateSim.tugState === 'RETURNING_EMPTY' || gateSim.tugState === 'HAULING_OUTBOUND'
              ? toPlaneYaw
              : toBayYaw;
          let dYaw = Math.PI * 0.5 - legYaw;
          while (dYaw > Math.PI) dYaw -= Math.PI * 2;
          while (dYaw < -Math.PI) dYaw += Math.PI * 2;
          tx = apronX;
          tz = cu.bayZ;
          tyaw = legYaw + dYaw * ease;
        } else {
          // Open-apron transit between 787 cargo belt loader and open apron staging point (-858, bayZ)
          const u = p / 0.52;
          const ease = u * u * (3 - 2 * u);
          tx = cu.planeX + (apronX - cu.planeX) * ease;
          tz = cu.planeZ + (cu.bayZ - cu.planeZ) * ease;
          if (p <= 0.01) {
            tyaw = -Math.PI * 0.5; // Parked cleanly alongside belt loader tail
          } else if (gateSim.tugState === 'RETURNING_EMPTY' || gateSim.tugState === 'HAULING_OUTBOUND') {
            tyaw = Math.atan2(-(cu.planeX - apronX), -(cu.planeZ - cu.bayZ));
          } else {
            tyaw = Math.atan2(-(apronX - cu.planeX), -(cu.bayZ - cu.planeZ));
          }
        }

        cu.trainRoot.position.set(tx, Y + 0.03, tz);
        cu.trainRoot.rotation.y = tyaw;

        // Show exact individual suitcases currently on the covered baggage cart!
        for (let bi = 0; bi < cu.cartBags.length; bi++) {
          const cb = cu.cartBags[bi];
          if (gateSim.phase === 'DEPARTURE_BOARDING') {
            cb.visible = bi < gateSim.bagsOnCart;
          } else {
            const bs = gateSim.bags[bi];
            cb.visible = Boolean(bs && bs.stage === 'ON_CART');
          }
        }
      }
    }
  };

  // ─── 14. PER-FRAME ANIMATION ───────────────────────────────────────────────
  const termCX = (AIRFIELD_LAYOUT.terminal.minX + AIRFIELD_LAYOUT.terminal.maxX) * 0.5;
  const termCZ = (AIRFIELD_LAYOUT.terminal.minZ + AIRFIELD_LAYOUT.terminal.maxZ) * 0.5;
  const update = (elapsed: number, nightFactor: number, focusX: number, focusZ: number) => {
    const dx = afCX - focusX;
    const dz = afCZ - focusZ;
    const nearAirport = dx * dx + dz * dz < 1050 * 1050;
    root.visible = nearAirport;
    if (!nearAirport) return;

    const dt = lastAnimElapsed < 0 ? 0.016 : Math.max(0.004, Math.min(0.05, elapsed - lastAnimElapsed));
    lastAnimElapsed = elapsed;

    // Keep the macro airfield/runway/airliners visible out to 1050m, but gate the 37 rigged NPCs,
    // animated curbside cars, and ~100 luggage props to within 275m of the terminal so Downtown/Midtown
    // never pays ~400-600 skinned draw calls & AnimationMixer updates for tiny distant airport people!
    const tdx = termCX - focusX;
    const tdz = termCZ - focusZ;
    const nearTerminalActivity = tdx * tdx + tdz * tdz < 275 * 275;
    activityRoot.visible = nearTerminalActivity;
    if (nearTerminalActivity) {
      updateDynamicActivity(elapsed, dt);
    }

    radarBar.rotation.y = elapsed * 1.45;
    beaconSpin.rotation.y = elapsed * 1.25;

    const activeStrobe = Math.floor((elapsed * 10.0) % strobeMats.length);
    const strobeBoost = 0.65 + nightFactor * 1.4;
    for (let i = 0; i < strobeMats.length; i++) {
      strobeMats[i].emissiveIntensity = i === activeStrobe ? 3.8 * strobeBoost : 0.25;
    }

    const wigOn = Math.floor(elapsed * 2.8) % 2 === 0;
    wigWagMatA.emissiveIntensity = wigOn ? 2.6 : 0.22;
    wigWagMatB.emissiveIntensity = wigOn ? 0.22 : 2.6;

    if (ambientAirliner) {
      const period = 64.0;
      const u = (elapsed % period) / period;
      const theta = u * Math.PI * 2;
      const rx = 260;
      const rz = 560;
      const cx = rw.centerX - rx;
      const cz = rwMidZ;
      const x = cx + Math.cos(theta) * rx;
      const z = cz - Math.sin(theta) * rz;
      const vx = -Math.sin(theta) * rx;
      const vz = -Math.cos(theta) * rz;
      const heading = Math.atan2(-vx, -vz);
      const approachBlend = Math.max(0, Math.cos(theta));
      const alt = 135 - Math.pow(approachBlend, 2.2) * 106;
      const bank = -0.3 * Math.pow(Math.abs(Math.sin(theta)), 1.6);
      const pitch = -Math.sin(theta) * approachBlend * 0.1;

      ambientAirliner.position.set(x, alt, z);
      ambientAirliner.rotation.set(pitch, heading, bank, 'YXZ');
    }
  };

  return { root, attachProps, attachActivity, update };
}
