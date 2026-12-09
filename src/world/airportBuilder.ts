import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { InteriorPropKind } from './assets';
import { AIRFIELD_BOUNDS, AIRFIELD_LAYOUT } from './cityData';

export const AIRPORT_LANDMARK_BUILDING_IDS = new Set([
  'airfield-atc-tower',
  'airfield-fuel-farm',
  'airfield-hangar-1',
  'airfield-hangar-2',
]);

export interface AirportSceneHandles {
  root: THREE.Group;
  attachProps: (propsMap: Map<InteriorPropKind, THREE.Group>) => void;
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
  // Grounded structural piers supporting the cantilevered Level 2 West Gate Concourse (X = -846..-828, Z = -532..-428)!
  // Kept cleanly to height 4.55m so column tops seat beneath Level 2's beltSlab (4.62m) with zero floor protrusion!
  for (const cz of [-528, -504, -480, -456, -432]) {
    for (const cx of [-844.5, -835.5]) {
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
  pushBox(gantrySteelGeos, 7.0, 0.42, 74.0, canopyX, Y + 4.95, canopyZ);
  for (const cz of [-512, -496, -464, -448]) {
    pushBox(gantrySteelGeos, 0.36, 5.0, 0.36, canopyX + 2.8, Y + 2.5, cz);
  }
  const termSignTex = createAirfieldSignTexture(
    'SOL COAST INTERNATIONAL AIRPORT',
    '#0d1f35',
    '#ffffff',
    '#f2c138',
    'KSLC · DEPARTURES · ARRIVALS · INTERNATIONAL TERMINAL',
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
  const termSign = new THREE.Mesh(new THREE.PlaneGeometry(34.0, 1.85), termSignMat);
  termSign.rotation.y = Math.PI * 0.5;
  termSign.position.set(canopyX + 3.55, Y + 5.12, canopyZ);
  root.add(termSign);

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
  let ambientAirliner: THREE.Group | null = null;

  const attachProps = (propsMap: Map<InteriorPropKind, THREE.Group>) => {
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

    // 3. 3 MASSIVE COMMERCIAL AIRLINERS DOCKED AT ELEVATED GLASS JETBRIDGES + PUSHBACK TUGS!
    for (const gate of AIRFIELD_LAYOUT.commercialGates) {
      placeModel('aviation_jetbridge', gate.jetbridgeX, Y + 0.02, gate.jetbridgeZ, 0, 1.0, true);
      // rotY = -Math.PI * 0.5 points airliner nose (-Z local) EAST (+X) into the Terminal Jetbridge!
      placeModel('aviation_airliner', gate.airlinerX, Y + 0.03, gate.airlinerZ, -Math.PI * 0.5, gate.scale, true);
      placeModel('aviation_pushback_tug', gate.tugX, Y + 0.03, gate.tugZ, Math.PI * 0.5, 1.0, true);
    }

    // 4. South Executive Ramp Business Jets, Turboprops & Ground Support
    for (const ac of AIRFIELD_LAYOUT.parkedAircraft) {
      placeModel(ac.kind, ac.x, Y + 0.03, ac.z, ac.yaw, 1.0, true);
    }
    for (const gse of AIRFIELD_LAYOUT.groundSupport) {
      placeModel(gse.kind, gse.x, Y + 0.03, gse.z, gse.yaw, 1.0, true);
    }

    // 5. Windsocks (West Segmented Circle + South Helipad)
    placeModel('helicopter_pad_beacon', ws.x, Y + 0.02, ws.z, 0.4, 1.45, false);
    placeModel('helicopter_pad_beacon', hp.x + 11.2, Y + 0.02, hp.z - 8.5, 0.4, 1.1, false);

    // 6. Live Ambient Commercial Airliner gliding in on periodic Runway 36L approaches!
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

  // ─── 14. PER-FRAME ANIMATION ───────────────────────────────────────────────
  const update = (elapsed: number, nightFactor: number, focusX: number, focusZ: number) => {
    const dx = afCX - focusX;
    const dz = afCZ - focusZ;
    const nearAirport = dx * dx + dz * dz < 1050 * 1050;
    root.visible = nearAirport;
    if (!nearAirport) return;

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

  return { root, attachProps, update };
}
