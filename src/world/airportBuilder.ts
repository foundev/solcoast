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
  ctx.fillStyle = '#252930';
  ctx.fillRect(0, 0, 256, 256);
  // Subtle aggregate grain + longitudinal paving seams + micro-grooving
  for (let i = 0; i < 3200; i++) {
    const x = (i * 73) % 256;
    const y = (i * 151) % 256;
    const v = 30 + ((i * 29) % 24);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    ctx.fillRect(x, y, 2, 2);
  }
  ctx.fillStyle = 'rgba(12, 14, 18, 0.24)';
  for (let y = 0; y < 256; y += 4) {
    ctx.fillRect(0, y, 256, 1);
  }
  ctx.fillStyle = 'rgba(255, 255, 255, 0.03)';
  for (let x = 0; x < 256; x += 64) {
    ctx.fillRect(x, 0, 1, 256);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 36);
  return tex;
}

function createApronConcreteTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#8e9399';
  ctx.fillRect(0, 0, 256, 256);
  // Subtle concrete slab tonal variation + expansion joint tar seams
  for (let gx = 0; gx < 4; gx++) {
    for (let gy = 0; gy < 4; gy++) {
      const shade = 136 + (((gx * 17 + gy * 31) % 5) - 2) * 4;
      ctx.fillStyle = `rgb(${shade},${shade + 2},${shade + 4})`;
      ctx.fillRect(gx * 64 + 2, gy * 64 + 2, 60, 60);
    }
  }
  ctx.strokeStyle = 'rgba(42, 46, 52, 0.55)';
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
  tex.repeat.set(4, 24);
  return tex;
}

function createMowedTurfTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  // Natural Florida coastal Bahiagrass airfield turf with subtle alternating mower bands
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
  tex.repeat.set(3, 18);
  return tex;
}

function createRunwayNumberTexture(num: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);
  ctx.fillStyle = 'rgba(238, 242, 248, 0.92)';
  ctx.font = '900 182px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(num, 128, 134);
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
  // Subtle concrete radial seam & crisp yellow aiming circle + H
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
  root.name = 'SolCoastExecutiveAirport';
  parent.add(root);

  const Y = AIRFIELD_BOUNDS.baseY;
  const rw = AIRFIELD_LAYOUT.runway;
  const tw = AIRFIELD_LAYOUT.taxiwayAlpha;
  const ap = AIRFIELD_LAYOUT.apron;

  // ─── 1. ENGINEERED COASTAL SEAWALL COPING & BASALT RIPRAP EMBANKMENT ───────
  const seawallMat = new THREE.MeshStandardMaterial({ color: 0x767d85, roughness: 0.86 });
  const riprapMat = new THREE.MeshStandardMaterial({ color: 0x3b4046, roughness: 0.94 });
  const seawallGeos: THREE.BufferGeometry[] = [];
  const riprapGeos: THREE.BufferGeometry[] = [];
  const afW = AIRFIELD_BOUNDS.maxX - AIRFIELD_BOUNDS.minX;
  const afD = AIRFIELD_BOUNDS.maxZ - AIRFIELD_BOUNDS.minZ;
  const afCX = (AIRFIELD_BOUNDS.minX + AIRFIELD_BOUNDS.maxX) * 0.5;
  const afCZ = (AIRFIELD_BOUNDS.minZ + AIRFIELD_BOUNDS.maxZ) * 0.5;

  // Flush engineered concrete seawall coping along West, North, and South ocean edges
  pushBox(seawallGeos, 1.4, 0.42, afD + 0.6, AIRFIELD_BOUNDS.minX + 0.5, Y - 0.17, afCZ);
  pushBox(seawallGeos, afW, 0.42, 1.4, afCX, Y - 0.17, AIRFIELD_BOUNDS.minZ + 0.5);
  pushBox(seawallGeos, afW, 0.42, 1.4, afCX, Y - 0.17, AIRFIELD_BOUNDS.maxZ - 0.5);

  // Sloped basalt rock riprap armor berm stepping cleanly into the water
  pushBox(riprapGeos, 3.2, 1.1, afD + 4.0, AIRFIELD_BOUNDS.minX - 1.5, Y - 0.65, afCZ);
  pushBox(riprapGeos, afW + 3.0, 1.1, 3.2, afCX - 1.0, Y - 0.65, AIRFIELD_BOUNDS.minZ - 1.5);
  pushBox(riprapGeos, afW + 3.0, 1.1, 3.2, afCX - 1.0, Y - 0.65, AIRFIELD_BOUNDS.maxZ + 1.5);
  addMerged(root, seawallGeos, seawallMat, false, true);
  addMerged(root, riprapGeos, riprapMat, false, true);

  // ─── 2. MOWED COASTAL TURF RUNWAY SHOULDERS & TAXIWAY MEDIAN ───────────────
  const turfMat = new THREE.MeshStandardMaterial({
    map: createMowedTurfTexture(),
    roughness: 0.93,
    metalness: 0.01,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const turfGeos: THREE.BufferGeometry[] = [];
  // West Runway Safety Area turf (-960 .. -915.5)
  pushPlane(turfGeos, 44.5, afD - 4.0, -937.75, Y + 0.018, afCZ);
  // Runway-to-Taxiway turf median (-884.5 .. -865.5), split cleanly between connector taxiways!
  const connZs = AIRFIELD_LAYOUT.connectorZs;
  const medianIntervals: [number, number][] = [
    [AIRFIELD_BOUNDS.minZ + 2, connZs[0] - 8.5],
    [connZs[0] + 8.5, connZs[1] - 8.5],
    [connZs[1] + 8.5, connZs[2] - 8.5],
    [connZs[2] + 8.5, connZs[3] - 8.5],
    [connZs[3] + 8.5, AIRFIELD_BOUNDS.maxZ - 2],
  ];
  for (const [z0, z1] of medianIntervals) {
    if (z1 - z0 > 2) {
      pushPlane(turfGeos, 19.0, z1 - z0, -875.0, Y + 0.018, (z0 + z1) * 0.5);
    }
  }
  // North & South grass safety strips east of Taxiway A + Landscaped Landside Coastal Buffer Lawn along Perimeter Fence (-784..-749)!
  pushPlane(turfGeos, 70.0, 24.0, -823.0, Y + 0.018, AIRFIELD_BOUNDS.minZ + 14.0);
  pushPlane(turfGeos, 70.0, 24.0, -823.0, Y + 0.018, AIRFIELD_BOUNDS.maxZ - 14.0);
  // Lush landscaped lawn strip north & south of Terminal Blvd between perimeter fence (-784) & Palmetto Expwy (-749)
  pushPlane(turfGeos, 34.0, 114.0, -766.5, 0.022, -535.0);
  pushPlane(turfGeos, 34.0, 102.0, -766.5, 0.022, -230.0);
  addMerged(root, turfGeos, turfMat, false, true);

  // ─── 3. GROOVED DARK RUNWAY 18/36, PARALLEL TAXIWAY ALPHA & CONNECTORS ─────
  const runwayAsphaltTex = createRunwayAsphaltTexture();
  const runwayMat = new THREE.MeshStandardMaterial({
    map: runwayAsphaltTex,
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

  // Parallel Taxiway Alpha + 4 Connector Taxiways (A1..A4)
  const twGeos: THREE.BufferGeometry[] = [];
  pushPlane(twGeos, tw.width, tw.endZ - tw.startZ + 12, tw.centerX, Y + 0.03, (tw.startZ + tw.endZ) * 0.5);
  for (const cz of connZs) {
    // Connector spanning from Runway East Edge (-885) through Taxiway A (-858) to Apron Edge (-851)
    pushPlane(twGeos, 36.0, 15.0, -868.0, Y + 0.029, cz);
  }
  addMerged(root, twGeos, taxiwayMat, false, true);

  // ─── 4. WEATHERED CONCRETE EXECUTIVE APRON & GATE DRIVEWAYS ────────────────
  const apronMat = new THREE.MeshStandardMaterial({
    map: createApronConcreteTexture(),
    roughness: 0.78,
    metalness: 0.04,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const apronGeos: THREE.BufferGeometry[] = [];
  pushPlane(apronGeos, ap.maxX - ap.minX + 30, ap.maxZ - ap.minZ, (ap.minX + ap.maxX) * 0.5 + 15, Y + 0.026, (ap.minZ + ap.maxZ) * 0.5);
  // Paved security gate driveways linking Landside Terminal Blvd (-768) cleanly onto the concrete apron!
  for (const gz of AIRFIELD_LAYOUT.gateZs) {
    const gGeo = new THREE.PlaneGeometry(38, 15, 10, 2);
    gGeo.rotateX(-Math.PI * 0.5);
    const gPos = gGeo.attributes.position;
    for (let i = 0; i < gPos.count; i++) {
      const wx = gPos.getX(i) - 792;
      const gy =
        wx <= AIRFIELD_BOUNDS.maxX - 2
          ? Y
          : wx >= AIRFIELD_BOUNDS.maxX + 6
            ? 0
            : ((AIRFIELD_BOUNDS.maxX + 6 - wx) / 8) * Y;
      gPos.setY(i, gy + 0.036);
    }
    gGeo.computeVertexNormals();
    gGeo.translate(-792, 0, gz);
    apronGeos.push(gGeo);
  }
  addMerged(root, apronGeos, apronMat, false, true);

  // ─── 5. FAA / ICAO RUNWAY, TAXIWAY & APRON PAINT MARKINGS ──────────────────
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
    opacity: 0.58,
    depthWrite: false,
  });

  const whiteMarkGeos: THREE.BufferGeometry[] = [];
  const yellowMarkGeos: THREE.BufferGeometry[] = [];
  const redMarkGeos: THREE.BufferGeometry[] = [];
  const skidGeos: THREE.BufferGeometry[] = [];
  const markY = Y + 0.052;

  // 5a. Runway side stripes (crisp solid white along ±14.0m)
  for (const side of [-1, 1]) {
    pushPlane(whiteMarkGeos, 0.72, rw.endZ - rw.startZ, rw.centerX + side * 14.0, markY, rwMidZ);
  }

  // 5b. Threshold Piano Keys (10 crisp longitudinal white stripes at Runway 18 & Runway 36!)
  for (const threshZ of [rw.startZ + 8.5, rw.endZ - 8.5]) {
    for (let k = -5; k <= 5; k++) {
      if (k === 0) continue;
      const sx = rw.centerX + k * 2.35;
      pushPlane(whiteMarkGeos, 1.25, 13.5, sx, markY, threshZ);
    }
  }

  // 5c. Dashed White Runway Centerline (between numbers)
  for (let z = rw.startZ + 44; z <= rw.endZ - 44; z += 26) {
    pushPlane(whiteMarkGeos, 0.85, 14.5, rw.centerX, markY, z);
  }

  // 5d. Aiming Point Blocks (bold twin white rectangles) & Touchdown Zone Bars
  for (const aimZ of [rw.startZ + 62, rw.endZ - 62]) {
    for (const side of [-1, 1]) {
      pushPlane(whiteMarkGeos, 4.2, 22.0, rw.centerX + side * 6.8, markY, aimZ);
    }
  }
  for (const tdzZ of [rw.startZ + 42, rw.startZ + 88, rw.endZ - 88, rw.endZ - 42]) {
    for (const side of [-1, 1]) {
      for (const bx of [5.4, 7.8]) {
        pushPlane(whiteMarkGeos, 1.2, 11.0, rw.centerX + side * bx, markY, tdzZ);
      }
    }
  }

  // 5e. Touchdown Tire Rubber Skid Marks
  for (const tz of [rw.startZ + 58, rw.endZ - 58]) {
    for (const sx of [-4.2, -2.6, 2.6, 4.2]) {
      pushPlane(skidGeos, 1.35, 38.0, rw.centerX + sx, markY - 0.008, tz);
    }
  }

  // 5f. Runway Designation Numbers ('18' at north end facing south, '36' at south end facing north)
  const num18Mat = new THREE.MeshStandardMaterial({
    map: createRunwayNumberTexture('18'),
    transparent: true,
    roughness: 0.65,
    polygonOffset: true,
    polygonOffsetFactor: -5,
    polygonOffsetUnits: -5,
  });
  const num18 = new THREE.Mesh(new THREE.PlaneGeometry(11.5, 12.5), num18Mat);
  num18.rotation.x = -Math.PI * 0.5;
  num18.rotation.z = Math.PI; // Readable when approaching from north (heading south = 180°)
  num18.position.set(rw.centerX, markY + 0.004, rw.startZ + 25.5);
  root.add(num18);

  const num36Mat = new THREE.MeshStandardMaterial({
    map: createRunwayNumberTexture('36'),
    transparent: true,
    roughness: 0.65,
    polygonOffset: true,
    polygonOffsetFactor: -5,
    polygonOffsetUnits: -5,
  });
  const num36 = new THREE.Mesh(new THREE.PlaneGeometry(11.5, 12.5), num36Mat);
  num36.rotation.x = -Math.PI * 0.5;
  num36.position.set(rw.centerX, markY + 0.004, rw.endZ - 25.5);
  root.add(num36);

  // 5g. Yellow Overrun Blast-Pad Chevrons at North & South Runway Ends
  for (const isNorth of [true, false]) {
    const baseZ = isNorth ? rw.startZ - 7.5 : rw.endZ + 7.5;
    const dir = isNorth ? 1 : -1;
    for (const offset of [-3.8, 2.8]) {
      const cz = baseZ + offset * dir;
      // Left & right 45° chevron arms pointing toward runway threshold
      pushPlane(yellowMarkGeos, 1.1, 14.0, rw.centerX - 5.2, markY, cz, dir * Math.PI * 0.25);
      pushPlane(yellowMarkGeos, 1.1, 14.0, rw.centerX + 5.2, markY, cz, -dir * Math.PI * 0.25);
    }
    // Threshold bar separating blast pad from active runway
    pushPlane(yellowMarkGeos, rw.width - 1.0, 0.9, rw.centerX, markY, isNorth ? rw.startZ : rw.endZ);
  }

  // 5h. Parallel Taxiway Alpha Yellow Centerline, Double Edge Stripes & Hold-Short Bars!
  pushPlane(yellowMarkGeos, 0.48, tw.endZ - tw.startZ, tw.centerX, markY, (tw.startZ + tw.endZ) * 0.5);
  for (const side of [-1, 1]) {
    pushPlane(yellowMarkGeos, 0.24, tw.endZ - tw.startZ, tw.centerX + side * (tw.width * 0.5 - 0.55), markY, (tw.startZ + tw.endZ) * 0.5);
  }
  for (const cz of connZs) {
    // Connector taxiway yellow centerline
    pushPlane(yellowMarkGeos, 38.0, 0.48, -870.0, markY, cz);
    // FAA Runway Hold-Short Pattern at X = -878 (2 solid + 2 dashed yellow bars facing runway!)
    pushPlane(yellowMarkGeos, 0.36, 13.8, -877.6, markY, cz);
    pushPlane(yellowMarkGeos, 0.36, 13.8, -878.3, markY, cz);
    for (let dz = -5.6; dz <= 5.6; dz += 2.8) {
      pushPlane(yellowMarkGeos, 0.36, 1.5, -879.0, markY, cz + dz);
      pushPlane(yellowMarkGeos, 0.36, 1.5, -879.7, markY, cz + dz);
    }
  }

  // 5i. Apron Aircraft Stand Lead-in Lines, T-Stop Nosewheel Marks & Red Wingtip Safety Boundary
  pushPlane(redMarkGeos, 0.36, ap.maxZ - ap.minZ - 10, ap.minX + 0.5, markY, (ap.minZ + ap.maxZ) * 0.5);
  for (const ac of AIRFIELD_LAYOUT.parkedAircraft) {
    pushPlane(yellowMarkGeos, 24.0, 0.36, ac.x - 4.0, markY, ac.z);
    // Nosewheel T-stop bar
    pushPlane(yellowMarkGeos, 0.42, 4.6, ac.x - 5.2, markY, ac.z);
    // Red stand clearance outline
    pushPlane(redMarkGeos, 18.0, 0.24, ac.x, markY, ac.z - 9.2);
    pushPlane(redMarkGeos, 18.0, 0.24, ac.x, markY, ac.z + 9.2);
  }
  // VIP Red Carpet Walkway from Sol Airfield Private Hangar (port-hangar entrance -814.5, -380) toward VIP Stand 3
  pushPlane(redMarkGeos, 11.5, 2.2, -821.5, markY + 0.004, -380.0);

  // 5j. Painted White Segmented Circle around West Windsock (-938, -385)
  const ws = AIRFIELD_LAYOUT.windsock;
  for (let i = 0; i < 12; i++) {
    const ang = (i / 12) * Math.PI * 2;
    pushPlane(whiteMarkGeos, 2.4, 0.75, ws.x + Math.cos(ang) * 7.5, markY, ws.z + Math.sin(ang) * 7.5, -ang + Math.PI * 0.5);
  }

  addMerged(root, whiteMarkGeos, whitePaintMat, false, true);
  addMerged(root, yellowMarkGeos, yellowPaintMat, false, true);
  addMerged(root, redMarkGeos, redPaintMat, false, true);
  addMerged(root, skidGeos, skidMat, false, false);

  // ─── 6. EXECUTIVE COASTAL HELIPAD (-799, -226) ─────────────────────────────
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

  // ─── 7. AUTHENTIC FAA AVIATION LIGHTING (WHITE/AMBER/GREEN/RED/BLUE/PAPI) ──
  const rwWhiteMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xfff6dc,
    emissiveIntensity: 2.2,
  });
  const rwAmberMat = new THREE.MeshStandardMaterial({
    color: 0xffb830,
    emissive: 0xffa618,
    emissiveIntensity: 2.3,
  });
  const rwGreenMat = new THREE.MeshStandardMaterial({
    color: 0x2ef07a,
    emissive: 0x22e868,
    emissiveIntensity: 2.4,
  });
  const rwRedMat = new THREE.MeshStandardMaterial({
    color: 0xff3b30,
    emissive: 0xff2a20,
    emissiveIntensity: 2.4,
  });
  const twBlueMat = new THREE.MeshStandardMaterial({
    color: 0x2c8cff,
    emissive: 0x1e78ff,
    emissiveIntensity: 2.5,
  });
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

  // Runway Edge Lights (White along middle, Amber in last 65m caution zone on both ends!)
  for (let rz = rw.startZ; rz <= rw.endZ; rz += 20) {
    const isCaution = rz < rw.startZ + 62 || rz > rw.endZ - 62;
    const bucket = isCaution ? rwAmberGeos : rwWhiteGeos;
    for (const sx of [-16.2, 16.2]) {
      pushLightFixture(bucket, rw.centerX + sx, Y, rz, 0.17, 0.42);
    }
  }
  // Threshold Green & Runway End Red Bar Lights at both ends
  for (const threshZ of [rw.startZ - 0.6, rw.endZ + 0.6]) {
    for (let lx = -13.5; lx <= 13.5; lx += 3.0) {
      pushLightFixture(rwGreenGeos, rw.centerX + lx, Y, threshZ, 0.16, 0.32);
      pushLightFixture(rwRedGeos, rw.centerX + lx, Y, threshZ + (threshZ < -380 ? -0.9 : 0.9), 0.16, 0.32);
    }
  }
  // PAPI-4 Precision Approach Path Indicator Racks (2 White + 2 Red on-glidepath!)
  for (const papiZ of [rw.startZ + 62, rw.endZ - 62]) {
    for (let pi = 0; pi < 4; pi++) {
      const px = rw.centerX - 20.5 - pi * 2.4;
      pushBox(fixBaseGeos, 1.0, 0.62, 0.85, px, Y + 0.38, papiZ);
      const lampGeo = new THREE.BoxGeometry(0.72, 0.34, 0.92);
      lampGeo.translate(px, Y + 0.46, papiZ);
      if (pi < 2) rwRedGeos.push(lampGeo);
      else rwWhiteGeos.push(lampGeo);
    }
  }
  // Blue Taxiway Edge Lights along Parallel Taxiway Alpha & Connectors
  for (let tz = tw.startZ; tz <= tw.endZ; tz += 18) {
    const nearConn = connZs.some((cz) => Math.abs(tz - cz) < 10);
    if (!nearConn) {
      pushLightFixture(twBlueGeos, tw.centerX - tw.width * 0.5 - 0.8, Y, tz, 0.14, 0.34);
    }
    pushLightFixture(twBlueGeos, tw.centerX + tw.width * 0.5 + 0.8, Y, tz, 0.14, 0.34);
  }
  for (const cz of connZs) {
    for (const cx of [-880, -870]) {
      pushLightFixture(twBlueGeos, cx, Y, cz - 8.2, 0.14, 0.34);
      pushLightFixture(twBlueGeos, cx, Y, cz + 8.2, 0.14, 0.34);
    }
  }
  // Executive Helipad Green/Amber Perimeter Lights
  for (let hi = 0; hi < 12; hi++) {
    const ang = (hi / 12) * Math.PI * 2;
    const target = hi % 2 === 0 ? rwGreenGeos : rwAmberGeos;
    pushLightFixture(target, hp.x + Math.cos(ang) * (hp.radius - 0.3), Y + 0.16, hp.z + Math.sin(ang) * (hp.radius - 0.3), 0.13, 0.24);
  }

  // Overwater Approach Light Piers (ALSF-2) + Sequenced Animated "Rabbit" Strobe Lights!
  const pierMat = new THREE.MeshStandardMaterial({ color: 0x4b525c, roughness: 0.88 });
  const pierGeos: THREE.BufferGeometry[] = [];
  const strobeMats: THREE.MeshStandardMaterial[] = [];
  for (let si = 0; si < 5; si++) {
    const sm = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xe6f8ff,
      emissiveIntensity: 0.4,
    });
    strobeMats.push(sm);
    const sGeos: THREE.BufferGeometry[] = [];
    for (const isNorth of [true, false]) {
      // Furthest out is si = 0, ripples inward to si = 4 near threshold!
      const distOut = 28 - si * 5.2;
      const sz = isNorth ? AIRFIELD_BOUNDS.minZ - distOut : AIRFIELD_BOUNDS.maxZ + distOut;
      // Timber/concrete piling trestle rising out of ocean
      pushBox(pierGeos, 5.4, 0.28, 0.75, rw.centerX, Y + 0.45, sz);
      for (const px of [-2.2, 2.2]) {
        pushBox(pierGeos, 0.32, 3.2, 0.32, rw.centerX + px, Y - 1.1, sz);
      }
      // Sequenced bright strobe bar
      for (const sx of [-1.8, 0, 1.8]) {
        const g = new THREE.SphereGeometry(0.24, 8, 6);
        g.translate(rw.centerX + sx, Y + 0.78, sz);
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
    for (const szOff of [-8.8, 8.8]) {
      pushBox(fixBaseGeos, 0.6, 0.85, 0.55, -878.5, Y + 0.42, cz + szOff);
      const ga = new THREE.SphereGeometry(0.18, 8, 6);
      ga.translate(-878.5, Y + 0.92, cz + szOff - 0.18);
      wwGeosA.push(ga);
      const gb = new THREE.SphereGeometry(0.18, 8, 6);
      gb.translate(-878.5, Y + 0.92, cz + szOff + 0.18);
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

  // ─── 8. ILLUMINATED FAA AIRFIELD SIGNS (18-36 HOLD, TAXIWAY A, DISTANCE 3-2-1) ─
  const holdSignTex = createAirfieldSignTexture('18 - 36', '#c92222', '#ffffff', '#ffffff', undefined, 256, 128);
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
    pushBox(signPostGeos, 0.14, 0.55, 0.14, -877.8, Y + 0.28, cz - 9.8);
    pushBox(signPostGeos, 0.14, 0.55, 0.14, -877.8, Y + 0.28, cz - 7.8);
    const sb = new THREE.BoxGeometry(0.32, 0.92, 2.5);
    sb.translate(-877.8, Y + 0.92, cz - 8.8);
    holdSignGeos.push(sb);
  }
  addMerged(root, holdSignGeos, holdSignMat, false, false);

  // Runway Distance-Remaining Signs ('3', '2', '1') along West Safety Strip (X = -920)
  for (const [label, dz] of [
    ['3', -480],
    ['2', -385],
    ['1', -290],
  ] as const) {
    const tex = createAirfieldSignTexture(label, '#12151a', '#ffffff', '#dce2ea', undefined, 128, 128);
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      emissiveMap: tex,
      emissive: 0xffffff,
      emissiveIntensity: 0.45,
      roughness: 0.45,
    });
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.35, 1.35, 1.35), mat);
    box.position.set(-920.5, Y + 0.95, dz);
    root.add(box);
    pushBox(signPostGeos, 0.12, 0.5, 0.12, -920.5, Y + 0.25, dz);
  }
  addMerged(root, signPostGeos, fixtureBaseMat, false, true);

  // ─── 9. APRON LED FLOODLIGHT MASTS (6 TALL POLES ILLUMINATING AIRCRAFT STANDS) ─
  const mastSteelMat = new THREE.MeshStandardMaterial({ color: 0x7b8490, roughness: 0.42, metalness: 0.72 });
  const floodGlowMat = new THREE.MeshStandardMaterial({
    color: 0xfff8e6,
    emissive: 0xfff3d4,
    emissiveIntensity: 2.0,
  });
  neonMaterials.push(floodGlowMat);
  const mastGeos: THREE.BufferGeometry[] = [];
  const floodGeos: THREE.BufferGeometry[] = [];
  for (const mz of [-545, -480, -408, -352, -280, -215]) {
    const mx = -813.2;
    const pole = new THREE.CylinderGeometry(0.16, 0.24, 14.5, 8);
    pole.translate(mx, Y + 7.25, mz);
    mastGeos.push(pole);
    pushBox(mastGeos, 0.45, 0.35, 3.6, mx - 0.3, Y + 14.4, mz);
    pushBox(floodGeos, 0.25, 0.45, 3.2, mx - 0.62, Y + 14.25, mz);
  }
  addMerged(root, mastGeos, mastSteelMat, false, true);
  addMerged(root, floodGeos, floodGlowMat, false, false);

  // ─── 10. AIRPORT PERIMETER SECURITY FENCE, GUARD BOOTHS & GATE GANTRIES ────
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
    [-592, -479],
    [-461, -391],
    [-346, -299],
    [-281, -178],
  ];
  const fx = AIRFIELD_LAYOUT.fenceX;
  for (const [z0, z1] of fenceSegs) {
    const segLen = z1 - z0;
    const midZ = (z0 + z1) * 0.5;
    // Chain-link mesh panel (3.0m tall)
    const pGeo = new THREE.PlaneGeometry(segLen, 3.0);
    pGeo.rotateY(Math.PI * 0.5);
    const uv = pGeo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * (segLen / 6.0));
    pGeo.translate(fx, Y + 1.5, midZ);
    fenceMeshGeos.push(pGeo);
    // Top rail + barbed-wire outrigger bar
    pushBox(fencePostGeos, 0.08, 0.08, segLen, fx, Y + 3.02, midZ);
    pushBox(fencePostGeos, 0.06, 0.06, segLen, fx + 0.35, Y + 3.45, midZ);
    for (let pz = z0; pz <= z1 + 0.1; pz += 5.0) {
      pushBox(fencePostGeos, 0.10, 3.1, 0.10, fx, Y + 1.55, Math.min(pz, z1));
      pushBox(fencePostGeos, 0.55, 0.07, 0.07, fx + 0.18, Y + 3.24, Math.min(pz, z1));
    }
  }
  addMerged(root, fencePostGeos, mastSteelMat, false, true);
  addMerged(root, fenceMeshGeos, chainMat, false, false);

  // North & South Flight-Line Security Gate Guard Booths + Raised Red/White Barrier Arms + Overhead Gate Sign
  const boothWallMat = new THREE.MeshStandardMaterial({ color: 0xd8dfe8, roughness: 0.6 });
  const boothGlassMat = new THREE.MeshStandardMaterial({ color: 0x162634, roughness: 0.15, metalness: 0.45 });
  const gateSignTex = createAirfieldSignTexture(
    'FLIGHT LINE ACCESS',
    '#102238',
    '#ffffff',
    '#f2c138',
    'SOL COAST EXECUTIVE AIRPORT · KSLC',
    512,
    128,
  );
  const gateSignMat = new THREE.MeshStandardMaterial({
    map: gateSignTex,
    emissiveMap: gateSignTex,
    emissive: 0xffffff,
    emissiveIntensity: 0.35,
    roughness: 0.4,
  });
  const boothWallGeos: THREE.BufferGeometry[] = [];
  const boothGlassGeos: THREE.BufferGeometry[] = [];
  const gantrySteelGeos: THREE.BufferGeometry[] = [];
  const redArmGeos: THREE.BufferGeometry[] = [];

  for (const gz of AIRFIELD_LAYOUT.gateZs) {
    // Concrete security guard booth just north of gate lane
    pushBox(boothWallGeos, 3.2, 2.9, 2.4, fx - 0.4, Y + 1.45, gz - 10.8);
    pushBox(boothGlassGeos, 3.28, 1.1, 2.48, fx - 0.4, Y + 1.95, gz - 10.8);
    pushBox(gantrySteelGeos, 3.8, 0.22, 3.0, fx - 0.4, Y + 2.98, gz - 10.8);

    // Overhead Flight-Line Gate Arch spanning 18m gate opening (5.4m clearance for trucks/exotics!)
    pushBox(gantrySteelGeos, 0.45, 5.8, 0.45, fx, Y + 2.9, gz - 8.8);
    pushBox(gantrySteelGeos, 0.45, 5.8, 0.45, fx, Y + 2.9, gz + 8.8);
    pushBox(gantrySteelGeos, 0.55, 1.45, 18.4, fx, Y + 5.95, gz);

    // Raised red/white barrier arm angled upright so player can blast straight through!
    const arm = new THREE.BoxGeometry(0.14, 4.4, 0.14);
    arm.rotateX(0.12);
    arm.translate(fx + 0.6, Y + 3.0, gz - 8.2);
    redArmGeos.push(arm);

    for (const sx of [-0.32, 0.32]) {
      const signMesh = new THREE.Mesh(new THREE.PlaneGeometry(13.0, 1.3), gateSignMat);
      signMesh.rotation.y = sx > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      signMesh.position.set(fx + sx, Y + 5.95, gz);
      root.add(signMesh);
    }
  }

  // ─── 11. LANDSIDE TERMINAL ARRIVALS CANOPY & HIGHWAY GATEWAY SIGN ──────────
  // Covered FBO Landside Arrivals / Departures Canopy facing Terminal Blvd (-772) at Z = -380!
  const canopyX = -780.5;
  const canopyZ = -380.0;
  pushBox(gantrySteelGeos, 6.4, 0.36, 26.0, canopyX, 4.35, canopyZ);
  for (const cz of [-390, -380, -370]) {
    pushBox(gantrySteelGeos, 0.32, 4.35, 0.32, canopyX + 2.4, 2.18, cz);
    pushBox(gantrySteelGeos, 0.32, 4.35, 0.32, canopyX - 2.4, 2.18, cz);
  }
  const termSignTex = createAirfieldSignTexture(
    'SOL COAST EXECUTIVE TERMINAL',
    '#0d1f35',
    '#ffffff',
    '#f2c138',
    'KSLC · ARRIVALS · DEPARTURES · PRIVATE FBO',
    1024,
    160,
  );
  const termSignMat = new THREE.MeshStandardMaterial({
    map: termSignTex,
    emissiveMap: termSignTex,
    emissive: 0xffffff,
    emissiveIntensity: 0.42,
    roughness: 0.35,
  });
  const termSign = new THREE.Mesh(new THREE.PlaneGeometry(24.0, 1.45), termSignMat);
  termSign.rotation.y = Math.PI * 0.5; // Faces +X toward Terminal Blvd & Palmetto Expwy!
  termSign.position.set(canopyX + 3.24, 4.42, canopyZ);
  root.add(termSign);

  // Landside Short-Term Terminal Curb Parking Stalls east of Terminal Blvd (X = -757.5)
  const landsideLotGeo = new THREE.PlaneGeometry(13.0, 118.0);
  landsideLotGeo.rotateX(-Math.PI * 0.5);
  const landsideLot = new THREE.Mesh(landsideLotGeo, taxiwayMat);
  landsideLot.position.set(-755.5, 0.032, -380.0);
  landsideLot.receiveShadow = true;
  root.add(landsideLot);

  const landsideMarkGeos: THREE.BufferGeometry[] = [];
  for (let pz = -430; pz <= -330; pz += 10) {
    pushPlane(landsideMarkGeos, 5.4, 0.16, -757.5, 0.054, pz);
  }
  // Yellow Arrivals / Taxi Drop-Off curb stripe along west edge of Terminal Blvd (-775.4)
  pushPlane(landsideMarkGeos, 0.36, 56.0, -775.4, 0.056, -380.0);
  addMerged(root, landsideMarkGeos, yellowPaintMat, false, false);

  // Highway Monument Sign facing Palmetto Expressway (X = -750, Z = -380)
  pushBox(boothWallGeos, 1.4, 3.6, 12.6, -750.5, 1.8, -380.0);
  pushBox(gantrySteelGeos, 1.55, 0.28, 13.0, -750.5, 3.7, -380.0);
  const monSign = new THREE.Mesh(new THREE.PlaneGeometry(11.8, 2.2), termSignMat);
  monSign.rotation.y = Math.PI * 0.5;
  monSign.position.set(-749.76, 2.05, -380.0);
  root.add(monSign);

  // Hangar 01 & Hangar 02 illuminated fascia signs mounted above the open bay doors (facing -X!)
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

  // ─── 12. ANIMATED ATC TOWER RADAR SCANNER & GREEN/WHITE AIRPORT BEACON ─────
  const towerTop = new THREE.Group();
  towerTop.position.set(AIRFIELD_LAYOUT.atcTower.x, Y + 27.55, AIRFIELD_LAYOUT.atcTower.z);
  root.add(towerTop);

  const radarBar = new THREE.Group();
  const radarDish = new THREE.Mesh(
    new THREE.BoxGeometry(4.4, 0.62, 0.24),
    new THREE.MeshStandardMaterial({ color: 0xe6ecf4, roughness: 0.32, metalness: 0.55 }),
  );
  radarDish.position.y = 0.55;
  const radarFeed = new THREE.Mesh(
    new THREE.BoxGeometry(0.18, 0.18, 0.9),
    new THREE.MeshStandardMaterial({ color: 0xd93832, roughness: 0.35 }),
  );
  radarFeed.position.set(0, 0.55, 0.45);
  radarBar.add(radarDish, radarFeed);
  towerTop.add(radarBar);

  // Classic alternating Green & White Rotating Civilian Airport Beacon mounted beside radar!
  const beaconSpin = new THREE.Group();
  beaconSpin.position.set(-2.2, 0.45, -1.8);
  const beaconBody = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.28, 0.65, 10),
    fixtureBaseMat,
  );
  beaconBody.rotation.z = Math.PI * 0.5;
  const beaconGreenLens = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), rwGreenMat);
  beaconGreenLens.position.x = 0.36;
  const beaconWhiteLens = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), rwWhiteMat);
  beaconWhiteLens.position.x = -0.36;
  beaconSpin.add(beaconBody, beaconGreenLens, beaconWhiteLens);
  towerTop.add(beaconSpin);

  // ─── 13. BESPOKE BLENDER GLB LANDMARKS, PARKED AIRCRAFT, GSE & AMBIENT JET ─
  const gltfRoot = new THREE.Group();
  root.add(gltfRoot);
  let ambientJet: THREE.Group | null = null;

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

    // 1. Coastal 30m ATC Control Tower
    placeModel('aviation_atc_tower', AIRFIELD_LAYOUT.atcTower.x, Y, AIRFIELD_LAYOUT.atcTower.z, 0, 1.0, true);

    // 2. Twin Arched Barrel-Roof Coastal Aviation Hangars (facing -X West onto Apron)
    for (const h of AIRFIELD_LAYOUT.hangars) {
      placeModel('aviation_hangar', h.x, Y, h.z, 0, 1.0, true);
    }

    // 3. Jet-A / 100LL Aviation Fuel Farm
    placeModel('aviation_fuel_farm', AIRFIELD_LAYOUT.fuelFarm.x, Y, AIRFIELD_LAYOUT.fuelFarm.z, 0, 1.0, true);

    // 4. Parked Executive Business Jets & Coastal Charter Turboprops on Concrete Apron Stands
    for (const ac of AIRFIELD_LAYOUT.parkedAircraft) {
      placeModel(ac.kind, ac.x, Y + 0.03, ac.z, ac.yaw, 1.0, true);
    }

    // 5. Ground Support Equipment (Jet-A Refueler Truck + Mobile Boarding Airstairs)
    for (const gse of AIRFIELD_LAYOUT.groundSupport) {
      placeModel(gse.kind, gse.x, Y + 0.03, gse.z, gse.yaw, 1.0, true);
    }

    // 6. Illuminated Orange Windsocks (West Segmented Circle + South Helipad)
    placeModel('helicopter_pad_beacon', ws.x, Y + 0.02, ws.z, 0.4, 1.35, false);
    placeModel('helicopter_pad_beacon', hp.x + 11.2, Y + 0.02, hp.z - 8.5, 0.4, 1.1, false);

    // 7. Live Ambient Coastal Business Jet executing periodic approaches & flyovers over Runway 18/36!
    const jetSrc = propsMap.get('aviation_bizjet');
    if (jetSrc) {
      ambientJet = jetSrc.clone(true);
      ambientJet.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.castShadow = false;
          obj.receiveShadow = false;
        }
      });
      gltfRoot.add(ambientJet);
    }
  };

  // ─── 14. PER-FRAME ANIMATION (RADAR, AIRPORT BEACON, RABBIT STROBES, JET) ──
  const update = (elapsed: number, nightFactor: number, focusX: number, focusZ: number) => {
    const dx = afCX - focusX;
    const dz = afCZ - focusZ;
    const nearAirport = dx * dx + dz * dz < 900 * 900;
    root.visible = nearAirport;
    if (!nearAirport) return;

    // Spin ATC primary radar scanner & green/white civilian airport beacon
    radarBar.rotation.y = elapsed * 1.45;
    beaconSpin.rotation.y = elapsed * 1.25;

    // Sequenced ALSF "rabbit" approach strobes rippling rapidly toward the threshold (2 Hz sweep!)
    const activeStrobe = Math.floor((elapsed * 10.0) % strobeMats.length);
    const strobeBoost = 0.65 + nightFactor * 1.4;
    for (let i = 0; i < strobeMats.length; i++) {
      strobeMats[i].emissiveIntensity = i === activeStrobe ? 3.8 * strobeBoost : 0.25;
    }

    // Alternating amber Runway Guard Lights (wig-wags) at 1.4 Hz
    const wigOn = Math.floor(elapsed * 2.8) % 2 === 0;
    wigWagMatA.emissiveIntensity = wigOn ? 2.6 : 0.22;
    wigWagMatB.emissiveIntensity = wigOn ? 0.22 : 2.6;

    // Smooth coastal executive jet circuit + low Runway 36 approach & go-around (56s period)
    if (ambientJet) {
      const period = 56.0;
      const u = (elapsed % period) / period; // 0..1
      const theta = u * Math.PI * 2;
      // Oval racetrack circuit aligned with Runway 36 (-900) on the east leg and sweeping out over the western bay!
      const rx = 210;
      const rz = 460;
      const cx = rw.centerX - rx;
      const cz = rwMidZ;
      const x = cx + Math.cos(theta) * rx;
      const z = cz - Math.sin(theta) * rz;
      // Tangent vector for heading
      const vx = -Math.sin(theta) * rx;
      const vz = -Math.cos(theta) * rz;
      const heading = Math.atan2(-vx, -vz); // Three.js mesh local forward is -Z!
      // Descend smoothly to 22m low pass right over Runway 36 when cos(theta) ~ +1, climb to 115m out over the bay!
      const approachBlend = Math.max(0, Math.cos(theta));
      const alt = 115 - Math.pow(approachBlend, 2.2) * 93;
      const bank = -0.34 * Math.pow(Math.abs(Math.sin(theta)), 1.6);
      const pitch = -Math.sin(theta) * approachBlend * 0.12;

      ambientJet.position.set(x, alt, z);
      ambientJet.rotation.set(pitch, heading, bank, 'YXZ');
    }
  };

  return { root, attachProps, update };
}
