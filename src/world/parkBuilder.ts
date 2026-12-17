import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { LoadedGameAssets } from './assets';
import { SIDEWALK_HEIGHT, getTerrainHeight } from './cityData';
import {
  createBasketballCourtPbr,
  createChainLinkTexture,
  createLeafClusterTexture,
  createParkGrassPbr,
  createParkPaverPbr,
  createTreeBarkPbr,
} from './textures';

/**
 * Helper to push an indexed/non-indexed BufferGeometry normalized to position+normal+uv into a merge bucket.
 */
function normalizeGeo(raw: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) {
    const count = g.attributes.position.count;
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2));
  }
  for (const attr of Object.keys(g.attributes)) {
    if (attr !== 'position' && attr !== 'normal' && attr !== 'uv') {
      g.deleteAttribute(attr);
    }
  }
  return g;
}

class ParkGeoBatcher {
  private buckets = new Map<string, { mat: THREE.Material; geos: THREE.BufferGeometry[]; castShadow: boolean; receiveShadow: boolean }>();

  register(key: string, mat: THREE.Material, castShadow = false, receiveShadow = true): void {
    if (!this.buckets.has(key)) {
      this.buckets.set(key, { mat, geos: [], castShadow, receiveShadow });
    }
  }

  push(key: string, geo: THREE.BufferGeometry): void {
    const b = this.buckets.get(key);
    if (!b) throw new Error(`Unknown park batch key: ${key}`);
    b.geos.push(normalizeGeo(geo));
    geo.dispose();
  }

  box(
    key: string,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    rotX = 0,
    rotY = 0,
    rotZ = 0,
    uvTile = 4.0,
  ): void {
    const g = new THREE.BoxGeometry(w, h, d);
    const uv = g.attributes.uv;
    const scales: [number, number][] = [
      [d / uvTile, h / uvTile],
      [d / uvTile, h / uvTile],
      [w / uvTile, d / uvTile],
      [w / uvTile, d / uvTile],
      [w / uvTile, h / uvTile],
      [w / uvTile, h / uvTile],
    ];
    for (let f = 0; f < 6; f++) {
      const [su, sv] = scales[f];
      for (let k = 0; k < 4; k++) {
        const i = f * 4 + k;
        uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
      }
    }
    if (rotX) g.rotateX(rotX);
    if (rotY) g.rotateY(rotY);
    if (rotZ) g.rotateZ(rotZ);
    g.translate(x, y, z);
    this.push(key, g);
  }

  cyl(
    key: string,
    rTop: number,
    rBot: number,
    h: number,
    segs: number,
    x: number,
    y: number,
    z: number,
    rotX = 0,
    rotY = 0,
    rotZ = 0,
  ): void {
    const g = new THREE.CylinderGeometry(rTop, rBot, h, segs);
    if (rotX) g.rotateX(rotX);
    if (rotY) g.rotateY(rotY);
    if (rotZ) g.rotateZ(rotZ);
    g.translate(x, y, z);
    this.push(key, g);
  }

  sphere(
    key: string,
    radius: number,
    detail: number,
    x: number,
    y: number,
    z: number,
    sx = 1,
    sy = 1,
    sz = 1,
    rotY = 0,
  ): void {
    const g = new THREE.IcosahedronGeometry(radius, detail);
    g.scale(sx, sy, sz);
    if (rotY) g.rotateY(rotY);
    g.translate(x, y, z);
    this.push(key, g);
  }

  /** Creates a terrain-draped subdivided ribbon strip between two world points. */
  terrainPathStrip(
    key: string,
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    width: number,
    yLift: number,
    segs = 14,
    uvScale = 2.6,
  ): void {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    if (len < 0.2) return;
    const nx = (-dz / len) * (width * 0.5);
    const nz = (dx / len) * (width * 0.5);

    const pos: number[] = [];
    const uvs: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const cx = x0 + dx * t;
      const cz = z0 + dz * t;
      const lx = cx - nx;
      const lz = cz - nz;
      const rx = cx + nx;
      const rz = cz + nz;
      pos.push(lx, getTerrainHeight(lx, lz) + SIDEWALK_HEIGHT + yLift, lz);
      pos.push(rx, getTerrainHeight(rx, rz) + SIDEWALK_HEIGHT + yLift, rz);
      uvs.push(0, (t * len) / uvScale, width / uvScale, (t * len) / uvScale);
      if (i < segs) {
        const b = i * 2;
        idx.push(b, b + 1, b + 2, b + 2, b + 1, b + 3);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    this.push(key, g);
  }

  /** Creates a terrain-draped circular plaza disc with deep stone rim skirt. */
  terrainDisc(key: string, cx: number, cz: number, radius: number, yLift: number, segs = 28, uvScale = 2.8): void {
    const pos: number[] = [];
    const uvs: number[] = [];
    const idx: number[] = [];
    const cy = getTerrainHeight(cx, cz) + SIDEWALK_HEIGHT + yLift;
    pos.push(cx, cy, cz);
    uvs.push(0, 0);
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const wx = cx + Math.cos(a) * radius;
      const wz = cz + Math.sin(a) * radius;
      const wy = getTerrainHeight(wx, wz) + SIDEWALK_HEIGHT + yLift;
      pos.push(wx, wy, wz);
      uvs.push((Math.cos(a) * radius) / uvScale, (Math.sin(a) * radius) / uvScale);
    }
    for (let i = 1; i <= segs; i++) {
      idx.push(0, i + 1, i);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    this.push(key, g);
  }

  flush(parent: THREE.Group): void {
    for (const [, bucket] of this.buckets) {
      if (bucket.geos.length === 0) continue;
      const merged = bucket.geos.length === 1 ? bucket.geos[0] : mergeGeometries(bucket.geos, false);
      if (bucket.geos.length > 1) {
        for (const g of bucket.geos) g.dispose();
      }
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, bucket.mat);
      mesh.castShadow = bucket.castShadow;
      mesh.receiveShadow = bucket.receiveShadow;
      parent.add(mesh);
    }
  }
}

/**
 * Builds an architectural reboot of all 3 Sol Coast parks:
 * 1. Palm Plaza Central Park (25, 25): Travertine fountain promenade, curved stone seat-walls,
 *    Art Deco corner entry piers, NW cedar shade pergola with bougainvillea, SW chess garden terrace,
 *    sculpted Royal Poinciana & Live Oak canopy trees, manicured flowerbeds, and vintage globe lamps.
 * 2. Coral Park & Athletic Commons (-335, 25): Full regulation Miami acrylic basketball court with
 *    3-point arcs & keys, see-through chain-link baseline backstop fences, 4 stadium LED floodlight poles,
 *    3-tier aluminum spectator bleachers, Spanish terracotta fountain courtyard, NW Mediterranean pergola,
 *    and lush tropical shade canopy.
 * 3. Grove Botanical Park (-515, -65): Terrain-hugging rolling hillside arboretum, serpentine crushed-stone
 *    trails, sunken boulder-rimmed koi & lotus pond with lily pads & arched cedar timber footbridge,
 *    North overlook glass & white-iron botanical conservatory gazebo, and dense subtropical foliage!
 */
export function buildRebootedParks(
  root: THREE.Group,
  streetLampMaterials: THREE.MeshStandardMaterial[],
  neonMaterials: THREE.MeshStandardMaterial[],
): {
  fallbackHoopsGroup: THREE.Group;
  applyPhotoTextures: (textures: LoadedGameAssets['textures']) => void;
} {
  const parksGroup = new THREE.Group();
  root.add(parksGroup);

  const grassPbr = createParkGrassPbr(1, 1);
  const barkPbr = createTreeBarkPbr();
  const travertinePbr = createParkPaverPbr('travertine', 1, 1);
  const terracottaPbr = createParkPaverPbr('terracotta', 1, 1);
  const gravelPbr = createParkPaverPbr('gravel', 1, 1);
  const courtPbr = createBasketballCourtPbr();
  const chainLinkTex = createChainLinkTexture(14, 3);
  const oakLeafTex = createLeafClusterTexture('oak');
  const poincianaLeafTex = createLeafClusterTexture('poinciana');
  const bougainvilleaLeafTex = createLeafClusterTexture('bougainvillea');
  const hibiscusLeafTex = createLeafClusterTexture('hibiscus');
  const fernLeafTex = createLeafClusterTexture('fern');

  // Shared realistic botanical & architectural materials
  const grassMat = new THREE.MeshStandardMaterial({
    map: grassPbr.map,
    normalMap: grassPbr.normalMap,
    normalScale: new THREE.Vector2(1.05, 1.05),
    roughnessMap: grassPbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.01,
    vertexColors: true,
  });
  const travertineMat = new THREE.MeshStandardMaterial({
    map: travertinePbr.map,
    normalMap: travertinePbr.normalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: travertinePbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.04,
  });
  const terracottaMat = new THREE.MeshStandardMaterial({
    map: terracottaPbr.map,
    normalMap: terracottaPbr.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: terracottaPbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.04,
  });
  const gravelMat = new THREE.MeshStandardMaterial({
    map: gravelPbr.map,
    normalMap: gravelPbr.normalMap,
    normalScale: new THREE.Vector2(0.8, 0.8),
    roughnessMap: gravelPbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.02,
  });
  const limestoneMat = new THREE.MeshStandardMaterial({
    color: 0xe6dfd2,
    roughness: 0.78,
    metalness: 0.04,
  });
  const warmStuccoMat = new THREE.MeshStandardMaterial({
    color: 0xead8c0,
    roughness: 0.82,
    metalness: 0.03,
  });
  const cedarMat = new THREE.MeshStandardMaterial({
    color: 0x875430,
    roughness: 0.74,
    metalness: 0.04,
  });
  const darkIronMat = new THREE.MeshStandardMaterial({
    color: 0x222934,
    roughness: 0.36,
    metalness: 0.76,
  });
  const whiteIronMat = new THREE.MeshStandardMaterial({
    color: 0xf1f4f6,
    roughness: 0.38,
    metalness: 0.45,
  });
  const aluminumMat = new THREE.MeshStandardMaterial({
    color: 0xbcc4ce,
    roughness: 0.32,
    metalness: 0.78,
  });
  const mulchMat = new THREE.MeshStandardMaterial({
    color: 0x4b3526,
    roughness: 0.96,
    metalness: 0.01,
  });
  const barkMat = new THREE.MeshStandardMaterial({
    map: barkPbr.map,
    normalMap: barkPbr.normalMap,
    normalScale: new THREE.Vector2(1.2, 1.2),
    roughness: 0.94,
    metalness: 0.02,
  });
  // Alpha-cutout botanical foliage card materials (real serrated leaf silhouettes, zero cartoon spheres!)
  const makeLeafCardMat = (tex: THREE.CanvasTexture) =>
    new THREE.MeshStandardMaterial({
      map: tex,
      alphaTest: 0.36,
      side: THREE.DoubleSide,
      roughness: 0.78,
      metalness: 0.02,
    });
  const oakCardMat = makeLeafCardMat(oakLeafTex);
  const poincianaCardMat = makeLeafCardMat(poincianaLeafTex);
  const bougainvilleaCardMat = makeLeafCardMat(bougainvilleaLeafTex);
  const hibiscusCardMat = makeLeafCardMat(hibiscusLeafTex);
  const fernCardMat = makeLeafCardMat(fernLeafTex);

  const boulderMat = new THREE.MeshStandardMaterial({
    map: gravelPbr.map,
    normalMap: gravelPbr.normalMap,
    normalScale: new THREE.Vector2(1.1, 1.1),
    color: 0x8f9488,
    roughness: 0.94,
    metalness: 0.04,
  });
  const lilyPadMat = new THREE.MeshStandardMaterial({
    color: 0x3c7d3b,
    roughness: 0.56,
    metalness: 0.04,
  });
  const lotusMat = new THREE.MeshStandardMaterial({
    color: 0xf59ab8,
    roughness: 0.52,
    metalness: 0.04,
  });
  const pondWaterMat = new THREE.MeshPhysicalMaterial({
    color: 0x1a787e,
    emissive: 0x093b44,
    emissiveIntensity: 0.3,
    roughness: 0.07,
    metalness: 0.14,
    clearcoat: 1.0,
    envMapIntensity: 1.85,
  });
  neonMaterials.push(pondWaterMat);

  const glassDomeMat = new THREE.MeshPhysicalMaterial({
    color: 0x8ccbe0,
    roughness: 0.08,
    metalness: 0.22,
    transparent: true,
    opacity: 0.45,
    clearcoat: 1.0,
    envMapIntensity: 1.9,
    depthWrite: true,
  });
  const parkLampGlobeMat = new THREE.MeshStandardMaterial({
    color: 0xfff3d8,
    emissive: 0xffd58a,
    emissiveIntensity: 1.2,
    roughness: 0.22,
  });
  streetLampMaterials.push(parkLampGlobeMat);

  const b = new ParkGeoBatcher();
  b.register('travertine', travertineMat, false, true);
  b.register('terracotta', terracottaMat, false, true);
  b.register('gravel', gravelMat, false, true);
  b.register('limestone', limestoneMat, true, true);
  b.register('stucco', warmStuccoMat, true, true);
  b.register('cedar', cedarMat, true, true);
  b.register('iron', darkIronMat, true, true);
  b.register('whiteIron', whiteIronMat, true, true);
  b.register('aluminum', aluminumMat, true, true);
  b.register('mulch', mulchMat, false, true);
  b.register('bark', barkMat, true, true);
  b.register('oakCard', oakCardMat, false, true);
  b.register('poincianaCard', poincianaCardMat, false, true);
  b.register('bougainvilleaCard', bougainvilleaCardMat, false, true);
  b.register('hibiscusCard', hibiscusCardMat, false, true);
  b.register('fernCard', fernCardMat, false, true);
  b.register('boulder', boulderMat, true, true);
  b.register('lily', lilyPadMat, false, true);
  b.register('lotus', lotusMat, false, true);
  b.register('glassDome', glassDomeMat, false, false);
  b.register('lamp', parkLampGlobeMat, false, false);

  const parkY = SIDEWALK_HEIGHT;

  /**
   * Places a dense volumetric botanical foliage cluster (5 intersecting angled curved cards)
   * so tree canopies look full, rounded, and natural from every street & aerial angle!
   */
  const addFoliageTuft = (
    cardKey: 'oakCard' | 'poincianaCard' | 'bougainvilleaCard' | 'hibiscusCard' | 'fernCard',
    cx: number,
    cy: number,
    cz: number,
    size: number,
    seed: number,
    horizontalCap = true,
  ) => {
    const planes = horizontalCap ? 5 : 3;
    for (let p = 0; p < planes; p++) {
      const g = new THREE.PlaneGeometry(size, size, 2, 2);
      // Slight dome curvature on each card eliminates flat cardboard edge glare!
      const pos = g.attributes.position;
      for (let vi = 0; vi < pos.count; vi++) {
        const px = pos.getX(vi) / (size * 0.5);
        const py = pos.getY(vi) / (size * 0.5);
        pos.setZ(vi, -(px * px + py * py) * size * 0.14);
      }
      g.computeVertexNormals();
      if (p === 4) {
        g.rotateX(-Math.PI * 0.46 + ((seed * 37) % 10) * 0.014);
        g.rotateY(seed * 1.7);
      } else if (p === 3) {
        g.rotateX(-Math.PI * 0.28);
        g.rotateY(seed * 0.9 + 1.1);
      } else {
        g.rotateX(((p % 2 === 0 ? 1 : -1) * 0.26) + (((seed + p) * 19) % 7 - 3) * 0.05);
        g.rotateY(seed * 1.3 + (p * Math.PI) / 3);
      }
      g.translate(cx, cy, cz);
      b.push(cardKey, g);
    }
  };

  // Reusable architectural & botanical builders — gnarled multi-level Live Oaks & umbrella Royal Poincianas!
  const addSculptedShadeTree = (
    tx: number,
    tz: number,
    species: 'oak' | 'poinciana',
    scale = 1.0,
    seed = 1,
  ) => {
    const ty = getTerrainHeight(tx, tz) + SIDEWALK_HEIGHT;
    const trunkH = 3.2 * scale;
    // Root-flared gnarled trunk anchored 1.2m below terrain (zero hillside float!)
    b.cyl('bark', 0.26 * scale, 0.54 * scale, trunkH + 1.2, 10, tx, ty + (trunkH - 1.2) * 0.5, tz);
    // Exposed surface buttress root flares around trunk base
    for (let r = 0; r < 4; r++) {
      const ra = (r / 4) * Math.PI * 2 + seed * 0.5;
      const rg = new THREE.CylinderGeometry(0.08 * scale, 0.20 * scale, 1.05 * scale, 6);
      rg.rotateZ(-0.92);
      rg.rotateY(-ra);
      rg.translate(tx + Math.cos(ra) * 0.36 * scale, ty + 0.14 * scale, tz + Math.sin(ra) * 0.36 * scale);
      b.push('bark', rg);
    }

    const cardKey = species === 'poinciana' ? 'poincianaCard' : 'oakCard';

    // 6 spreading gnarled primary boughs + 12 secondary fork twigs + rich multi-layered canopy dome!
    const limbCount = 6;
    for (let i = 0; i < limbCount; i++) {
      const ang = (i / limbCount) * Math.PI * 2 + seed * 0.73;
      const limbLen = (2.8 + (i % 2) * 0.65) * scale;
      const lx = tx + Math.cos(ang) * limbLen * 0.44;
      const lz = tz + Math.sin(ang) * limbLen * 0.44;
      const ly = ty + trunkH + limbLen * 0.26;
      const tilt = (species === 'poinciana' ? 0.88 : 0.76) + (i % 2) * 0.12;
      const g = new THREE.CylinderGeometry(0.10 * scale, 0.22 * scale, limbLen, 7);
      g.rotateZ(-tilt);
      g.rotateY(-ang);
      g.translate(lx, ly, lz);
      b.push('bark', g);

      // Secondary upper fork branch
      const tipX = tx + Math.cos(ang) * limbLen * 0.86;
      const tipZ = tz + Math.sin(ang) * limbLen * 0.86;
      const tipY = ty + trunkH + limbLen * 0.54;
      for (const side of [-1, 1]) {
        const subAng = ang + side * 0.46;
        const subLen = 1.65 * scale;
        const sg = new THREE.CylinderGeometry(0.05 * scale, 0.10 * scale, subLen, 6);
        sg.rotateZ(-0.62);
        sg.rotateY(-subAng);
        sg.translate(
          tipX + Math.cos(subAng) * subLen * 0.38,
          tipY + subLen * 0.32,
          tipZ + Math.sin(subAng) * subLen * 0.38,
        );
        b.push('bark', sg);

        const fx = tipX + Math.cos(subAng) * subLen * 0.75;
        const fz = tipZ + Math.sin(subAng) * subLen * 0.75;
        const fy = tipY + subLen * 0.55;
        addFoliageTuft(cardKey, fx, fy, fz, (2.75 + (i % 2) * 0.35) * scale, seed * 11 + i * 7 + side * 3, true);
      }

      // Mid-bough lush under-canopy foliage
      addFoliageTuft('oakCard', tipX * 0.6 + tx * 0.4, tipY + 0.55 * scale, tipZ * 0.6 + tz * 0.4, 2.8 * scale, seed * 17 + i * 5, true);
    }

    // Full sunlit upper umbrella dome unifying the canopy naturally
    addFoliageTuft(cardKey, tx, ty + trunkH + 2.65 * scale, tz, 3.8 * scale, seed * 23, true);
    addFoliageTuft(cardKey, tx + 0.9 * scale, ty + trunkH + 2.25 * scale, tz - 0.6 * scale, 3.1 * scale, seed * 29, true);
    addFoliageTuft('oakCard', tx - 0.8 * scale, ty + trunkH + 2.15 * scale, tz + 0.7 * scale, 3.0 * scale, seed * 37, true);
  };

  const addParkGlobeLamp = (lx: number, lz: number, height = 3.8) => {
    const ly = getTerrainHeight(lx, lz) + SIDEWALK_HEIGHT;
    b.cyl('iron', 0.14, 0.22, 0.55, 8, lx, ly + 0.15, lz);
    b.cyl('iron', 0.065, 0.095, height, 8, lx, ly + height * 0.5, lz);
    b.cyl('iron', 0.22, 0.12, 0.12, 10, lx, ly + height + 0.04, lz);
    b.sphere('lamp', 0.24, 1, lx, ly + height + 0.26, lz);
    b.cyl('iron', 0.03, 0.18, 0.12, 8, lx, ly + height + 0.5, lz);
  };

  const addParkBench = (bx: number, bz: number, yaw: number) => {
    const by = getTerrainHeight(bx, bz) + SIDEWALK_HEIGHT;
    const placePart = (key: string, w: number, h: number, d: number, ox: number, oy: number, oz: number) => {
      const g = new THREE.BoxGeometry(w, h, d);
      g.translate(ox, oy, oz);
      g.rotateY(yaw);
      g.translate(bx, by, bz);
      b.push(key, g);
    };
    // Cast-iron legs & armrests + cedar slatted seat & backrest
    for (const sx of [-0.78, 0.78]) {
      placePart('iron', 0.08, 0.48, 0.54, sx, 0.24, 0);
      placePart('iron', 0.07, 0.52, 0.08, sx, 0.72, -0.24);
    }
    placePart('cedar', 1.86, 0.07, 0.48, 0, 0.46, 0.04);
    placePart('cedar', 1.86, 0.36, 0.06, 0, 0.78, -0.21);
  };

  const addFlowerBed = (
    fx: number,
    fz: number,
    w: number,
    d: number,
    flowerKey: 'bougainvillea' | 'hibiscus' | 'poinciana',
    seed = 1,
  ) => {
    const fy = getTerrainHeight(fx, fz) + SIDEWALK_HEIGHT;
    // Carved limestone planter curb + rich dark bark mulch + layered alpha-tested tropical ferns & flowering shrubs!
    b.box('limestone', w + 0.36, 0.34, d + 0.36, fx, fy + 0.05, fz);
    b.box('mulch', w, 0.28, d, fx, fy + 0.1, fz);
    const cardKey =
      flowerKey === 'bougainvillea'
        ? 'bougainvilleaCard'
        : flowerKey === 'hibiscus'
          ? 'hibiscusCard'
          : 'poincianaCard';
    const nx = Math.max(2, Math.round(w / 1.35));
    const nz = Math.max(1, Math.round(d / 1.35));
    for (let ix = 0; ix < nx; ix++) {
      for (let iz = 0; iz < nz; iz++) {
        const px = fx - w * 0.38 + (nx === 1 ? 0 : (ix / (nx - 1)) * w * 0.76);
        const pz = fz - d * 0.32 + (nz === 1 ? 0 : (iz / (nz - 1)) * d * 0.64);
        const py = getTerrainHeight(px, pz) + SIDEWALK_HEIGHT + 0.22;
        const sz = 1.25 + ((ix * 7 + iz * 13 + seed) % 4) * 0.16;
        // Arching fern fan base + flowering tropical shrub sprigs (ZERO bowling-ball spheres!)
        addFoliageTuft('fernCard', px, py + sz * 0.42, pz, sz, seed * 13 + ix * 5 + iz * 3, false);
        addFoliageTuft(cardKey, px, py + sz * 0.56, pz, sz * 0.92, seed * 19 + ix * 11 + iz * 7, true);
      }
    }
  };

  const addPergola = (
    px: number,
    pz: number,
    w: number,
    d: number,
    paverKey: 'travertine' | 'terracotta',
    colKey: 'limestone' | 'stucco',
  ) => {
    const py = getTerrainHeight(px, pz) + SIDEWALK_HEIGHT;
    // Raised paved patio plinth anchored cleanly below ground
    b.box(paverKey, w + 1.4, 0.4, d + 1.4, px, py - 0.12, pz, 0, 0, 0, 2.6);
    b.box('limestone', w + 1.65, 0.18, d + 1.65, px, py - 0.02, pz);
    const colH = 3.35;
    const hw = w * 0.5 - 0.35;
    const hd = d * 0.5 - 0.35;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        // Column pedestal + shaft + capital
        b.box(colKey, 0.62, 0.75, 0.62, px + sx * hw, py + 0.35, pz + sz * hd);
        b.box(colKey, 0.42, colH, 0.42, px + sx * hw, py + colH * 0.5, pz + sz * hd);
        b.box('limestone', 0.58, 0.18, 0.58, px + sx * hw, py + colH + 0.05, pz + sz * hd);
      }
    }
    // Perimeter cedar beams & closely spaced shade louver rafters
    for (const sz of [-hd, hd]) {
      b.box('cedar', w + 0.5, 0.24, 0.22, px, py + colH + 0.22, pz + sz);
    }
    for (const sx of [-hw, hw]) {
      b.box('cedar', 0.22, 0.24, d + 0.5, px + sx, py + colH + 0.22, pz);
    }
    const rafters = Math.max(6, Math.round(w / 0.85));
    for (let i = 0; i <= rafters; i++) {
      const rx = px - (w + 0.3) * 0.5 + ((w + 0.3) * i) / rafters;
      b.box('cedar', 0.1, 0.18, d + 0.8, rx, py + colH + 0.42, pz);
    }
    // Lush climbing bougainvillea foliage draped naturally over pergola rafters
    for (const sx of [-1, 1]) {
      addFoliageTuft('bougainvilleaCard', px + sx * hw, py + colH + 0.62, pz + hd, 1.9, sx * 7 + px, true);
      addFoliageTuft('bougainvilleaCard', px + sx * hw * 0.5, py + colH + 0.58, pz - hd, 1.7, sx * 13 + pz, true);
    }
    // 2 shaded benches facing each other beneath the pergola
    addParkBench(px, pz - hd * 0.52, 0);
    addParkBench(px, pz + hd * 0.52, Math.PI);
  };

  // Helper: terrain-conforming lush textured lawn mesh with organic vertex-color depth (zero visible grid tiling!)
  const createDrapedLawn = (cx: number, cz: number, w: number, d: number, segs: number, yLift = 0.025) => {
    const geo = new THREE.PlaneGeometry(w, d, segs, segs);
    geo.rotateX(-Math.PI * 0.5);
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i);
      const lz = pos.getZ(i);
      const wx = cx + lx;
      const wz = cz + lz;
      pos.setXYZ(i, wx, getTerrainHeight(wx, wz) + SIDEWALK_HEIGHT + yLift, wz);
      // Larger organic world tile (11.5m) eliminates regular checkerboard tiling
      uv.setXY(i, (lx + w * 0.5) / 11.5, (lz + d * 0.5) / 11.5);
      // Organic dappled sunlight / shade tinting + subtle edge darkening near curbs
      const edgeX = Math.abs(lx) / (w * 0.5);
      const edgeZ = Math.abs(lz) / (d * 0.5);
      const edgeAo = 1.0 - Math.pow(Math.max(edgeX, edgeZ), 6) * 0.16;
      const dapple =
        0.92 +
        Math.sin(wx * 0.11 + Math.cos(wz * 0.09) * 1.4) * 0.08 +
        Math.cos(wz * 0.14 - wx * 0.07) * 0.06;
      const tint = edgeAo * dapple;
      colors[i * 3] = tint * 0.96;
      colors[i * 3 + 1] = tint;
      colors[i * 3 + 2] = tint * 0.9;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, grassMat);
    mesh.receiveShadow = true;
    parksGroup.add(mesh);
  };

  // =========================================================================
  // PARK 1: PALM PLAZA CENTRAL PARK (center 25, 25 | 66x66m)
  // =========================================================================
  createDrapedLawn(25, 25, 66, 66, 18, 0.02);

  // Carved low limestone perimeter curb framing Palm Plaza cleanly along all 4 sides (with walkway openings!)
  for (const side of [-1, 1]) {
    // North/South curb segments flanking the 7.4m N-S promenade
    b.box('limestone', 28.6, 0.24, 0.36, 25 - 18.7, parkY + 0.12, 25 + side * 32.8);
    b.box('limestone', 28.6, 0.24, 0.36, 25 + 18.7, parkY + 0.12, 25 + side * 32.8);
    // East/West curb segments flanking the 7.4m E-W promenade
    b.box('limestone', 0.36, 0.24, 28.6, 25 + side * 32.8, parkY + 0.12, 25 - 18.7);
    b.box('limestone', 0.36, 0.24, 28.6, 25 + side * 32.8, parkY + 0.12, 25 + 18.7);
  }

  // Travertine grand cross-promenades + circular central fountain promenade (r = 14.5m)
  b.box('travertine', 7.4, 0.08, 66.2, 25, parkY + 0.02, 25, 0, 0, 0, 3.0);
  b.box('travertine', 66.2, 0.08, 7.4, 25, parkY + 0.02, 25, 0, 0, 0, 3.0);
  b.terrainDisc('travertine', 25, 25, 14.4, 0.065, 32, 3.0);
  // Subtle circular limestone ring border framing the central plaza
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    // Skip cardinal walkway openings
    if (Math.abs(Math.sin(a)) < 0.28 || Math.abs(Math.cos(a)) < 0.28) continue;
    const wx = 25 + Math.cos(a) * 14.3;
    const wz = 25 + Math.sin(a) * 14.3;
    b.box('limestone', 0.55, 0.52, 2.2, wx, parkY + 0.26, wz, 0, -a, 0);
  }

  // Art Deco fluted stone entry piers at all 4 cardinal park entrances
  for (const [ex, ez] of [
    [25 - 4.2, -7.8], [25 + 4.2, -7.8],
    [25 - 4.2, 57.8], [25 + 4.2, 57.8],
    [-7.8, 25 - 4.2], [-7.8, 25 + 4.2],
    [57.8, 25 - 4.2], [57.8, 25 + 4.2],
  ] as const) {
    b.box('limestone', 0.9, 1.85, 0.9, ex, parkY + 0.92, ez);
    b.box('limestone', 1.05, 0.2, 1.05, ex, parkY + 1.92, ez);
    b.sphere('lamp', 0.24, 1, ex, parkY + 2.24, ez);
  }

  // NW Quadrant: Art Deco Cedar Shade Pergola (7.5, 7.5)
  addPergola(7.5, 7.5, 8.8, 6.8, 'travertine', 'limestone');

  // SW Quadrant: Circular Chess & Café Garden Terrace (7.5, 42.5)
  b.terrainDisc('travertine', 7.5, 42.5, 6.8, 0.06, 20, 2.8);
  b.terrainPathStrip('travertine', 7.5, 36.0, 7.5, 28.5, 2.8, 0.055, 4, 2.6);
  b.terrainPathStrip('travertine', 14.0, 42.5, 21.5, 42.5, 2.8, 0.055, 4, 2.6);
  for (const cx of [5.5, 9.5]) {
    b.cyl('limestone', 0.22, 0.28, 0.78, 8, cx, parkY + 0.39, 42.5);
    b.box('limestone', 1.15, 0.1, 1.15, cx, parkY + 0.82, 42.5);
    b.box('iron', 0.72, 0.02, 0.72, cx, parkY + 0.88, 42.5);
    for (const dz of [-1.05, 1.05]) {
      b.cyl('limestone', 0.26, 0.22, 0.46, 8, cx, parkY + 0.23, 42.5 + dz);
    }
  }

  // Lush manicured tropical flowerbeds framing the 4 lawn quadrants (clear of all tree trunks!)
  addFlowerBed(18.5, 11.5, 4.8, 2.2, 'bougainvillea', 1);
  addFlowerBed(31.5, 11.5, 4.8, 2.2, 'hibiscus', 2);
  addFlowerBed(18.5, 38.5, 4.8, 2.2, 'hibiscus', 3);
  addFlowerBed(31.5, 38.5, 4.8, 2.2, 'bougainvillea', 4);
  addFlowerBed(38.5, 4.2, 5.2, 2.2, 'poinciana', 5);
  addFlowerBed(38.5, 46.8, 5.2, 2.2, 'bougainvillea', 6);

  // Palm Plaza Shade Tree Canopy (Royal Poinciana + Coastal Live Oak — matches cityData colliders!)
  const palmPlazaTrees: [number, number, 'oak' | 'poinciana', number][] = [
    [12, 13, 'poinciana', 1.05],
    [38, 12, 'oak', 1.1],
    [44, 15, 'poinciana', 0.95],
    [12, 37, 'oak', 1.05],
    [39, 38, 'poinciana', 1.08],
    [45, 43, 'oak', 1.0],
    [3, 19, 'oak', 0.98],
    [47, 33, 'poinciana', 0.96],
  ];
  palmPlazaTrees.forEach(([tx, tz, sp, sc], i) => addSculptedShadeTree(tx, tz, sp, sc, i + 1));

  // Vintage cast-iron globe park lamps lining the walkways
  for (const [lx, lz] of [
    [20.6, 5], [29.4, 5], [20.6, 45], [29.4, 45],
    [5, 20.6], [5, 29.4], [45, 20.6], [45, 29.4],
  ] as const) {
    addParkGlobeLamp(lx, lz, 3.7);
  }

  // =========================================================================
  // PARK 2: CORAL PARK & ATHLETIC COMMONS (center -335, 25 | 66x66m)
  // =========================================================================
  createDrapedLawn(-335, 25, 66, 66, 18, 0.02);

  // Warm terracotta perimeter walkways & connections to the Spanish fountain courtyard
  b.box('terracotta', 4.4, 0.07, 66, -335, parkY + 0.02, 25, 0, 0, 0, 2.8);
  b.box('terracotta', 66, 0.07, 4.4, -335, parkY + 0.02, 25, 0, 0, 0, 2.8);

  // Raised concrete athletic court apron + Full Regulation Miami Acrylic Basketball Court!
  b.box('limestone', 20.4, 0.1, 33.6, -335, parkY + 0.03, 25);
  const courtMat = new THREE.MeshStandardMaterial({
    map: courtPbr.map,
    roughnessMap: courtPbr.roughnessMap,
    color: 0xd6dce0,
    roughness: 0.82,
    metalness: 0.04,
  });
  const courtMesh = new THREE.Mesh(new THREE.BoxGeometry(17.6, 0.06, 30.8), courtMat);
  courtMesh.position.set(-335, parkY + 0.065, 25);
  courtMesh.receiveShadow = true;
  parksGroup.add(courtMesh);

  // Fallback hoops group (hidden once prop_basketball_hoop.glb attaches in cityBuilder)
  const fallbackHoopsGroup = new THREE.Group();
  parksGroup.add(fallbackHoopsGroup);
  const hoopPostMat = new THREE.MeshStandardMaterial({ color: 0x222938, metalness: 0.7, roughness: 0.32 });
  const backboardMat = new THREE.MeshStandardMaterial({ color: 0xedf6ff, roughness: 0.18, metalness: 0.1 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xff5a22, roughness: 0.35, metalness: 0.6 });
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 3.6, 8), hoopPostMat);
    post.position.set(-335, parkY + 1.8, 25 + side * 14.4);
    fallbackHoopsGroup.add(post);
    const board = new THREE.Mesh(new THREE.BoxGeometry(1.85, 1.15, 0.08), backboardMat);
    board.position.set(-335, parkY + 3.4, 25 + side * 13.7);
    fallbackHoopsGroup.add(board);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.03, 8, 16), rimMat);
    rim.rotation.x = Math.PI * 0.5;
    rim.position.set(-335, parkY + 3.05, 25 + side * 13.3);
    fallbackHoopsGroup.add(rim);
  }

  // See-through 3D chain-link baseline backstop fences behind both hoops (open along sides for free play!)
  const chainLinkMat = new THREE.MeshStandardMaterial({
    map: chainLinkTex,
    transparent: true,
    alphaTest: 0.25,
    side: THREE.DoubleSide,
    roughness: 0.5,
    metalness: 0.6,
  });
  for (const fz of [8.4, 41.6]) {
    // 6 galvanized fence posts + top/mid/bottom rails
    for (let i = 0; i <= 5; i++) {
      const fx = -343.5 + (17.0 * i) / 5;
      b.cyl('aluminum', 0.06, 0.06, 3.6, 6, fx, parkY + 1.8, fz);
    }
    b.cyl('aluminum', 0.045, 0.045, 17.1, 6, -335, parkY + 3.55, fz, 0, 0, Math.PI * 0.5);
    b.cyl('aluminum', 0.035, 0.035, 17.1, 6, -335, parkY + 1.8, fz, 0, 0, Math.PI * 0.5);
    const meshPanel = new THREE.Mesh(new THREE.PlaneGeometry(17.0, 3.45), chainLinkMat);
    meshPanel.position.set(-335, parkY + 1.8, fz);
    parksGroup.add(meshPanel);
  }

  // 4 Tall Stadium-Style Court LED Floodlight Poles at court corners (glowing at dusk/night!)
  for (const [fx, fz] of [
    [-344.2, 9.2], [-325.8, 9.2], [-344.2, 40.8], [-325.8, 40.8],
  ] as const) {
    b.cyl('iron', 0.22, 0.26, 0.6, 8, fx, parkY + 0.3, fz);
    b.cyl('iron', 0.1, 0.15, 8.2, 8, fx, parkY + 4.1, fz);
    const aimSign = fx < -335 ? 1 : -1;
    b.box('iron', 0.9, 0.16, 1.8, fx + aimSign * 0.3, parkY + 8.2, fz);
    b.box('lamp', 0.36, 0.18, 1.5, fx + aimSign * 0.58, parkY + 8.08, fz);
  }

  // 3-Tier Aluminum Spectator Bleachers along West Sideline (-347.5, 25)
  b.box('limestone', 3.4, 0.12, 12.6, -347.5, parkY + 0.04, 25);
  for (let tier = 0; tier < 3; tier++) {
    const bx = -346.5 - tier * 0.78;
    const by = parkY + 0.48 + tier * 0.42;
    b.box('aluminum', 0.38, 0.08, 11.8, bx, by, 25);
    if (tier > 0) {
      b.box('aluminum', 0.32, 0.05, 11.8, bx + 0.38, by - 0.22, 25);
    }
  }
  for (let s = 0; s <= 4; s++) {
    const sz = 19.6 + s * 2.7;
    b.box('iron', 2.4, 0.12, 0.12, -347.4, parkY + 0.12, sz);
    b.box('iron', 0.1, 1.32, 0.1, -348.45, parkY + 0.66, sz);
    b.box('iron', 0.1, 0.9, 0.1, -347.65, parkY + 0.45, sz);
    b.box('iron', 0.1, 0.48, 0.1, -346.85, parkY + 0.24, sz);
  }

  // East Spanish Terracotta Courtyard Plaza framing the existing Talavera Fountain (-314, 25)
  b.terrainDisc('terracotta', -314, 25, 7.4, 0.06, 24, 2.5);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    if (Math.abs(Math.sin(a)) < 0.35) continue; // Open East/West entry paths
    const wx = -314 + Math.cos(a) * 7.3;
    const wz = 25 + Math.sin(a) * 7.3;
    b.box('stucco', 0.48, 0.56, 2.3, wx, parkY + 0.28, wz, 0, -a, 0);
    b.box('terracotta', 0.56, 0.08, 2.38, wx, parkY + 0.59, wz, 0, -a, 0);
  }
  addParkBench(-314, 18.8, 0);
  addParkBench(-314, 31.2, Math.PI);

  // NW Mediterranean Shade Pergola (-356, 7)
  addPergola(-356, 7, 7.8, 5.8, 'terracotta', 'stucco');

  // Coral Park flowerbeds, benches, lamps, & lush shade canopy
  addFlowerBed(-314, 13.5, 4.4, 2.0, 'bougainvillea', 11);
  addFlowerBed(-314, 36.5, 4.4, 2.0, 'hibiscus', 12);
  addFlowerBed(-355, 25, 2.4, 7.2, 'bougainvillea', 13);
  addFlowerBed(-355, 40, 4.8, 2.2, 'poinciana', 14);
  addParkBench(-353, 18.5, Math.PI * 0.5);
  addParkBench(-353, 31.5, Math.PI * 0.5);

  const coralTrees: [number, number, 'oak' | 'poinciana', number][] = [
    [-358, 19, 'oak', 1.08],
    [-358, 34, 'poinciana', 1.05],
    [-355, 46, 'oak', 1.0],
    [-346, 48, 'poinciana', 0.96],
    [-322, 47, 'oak', 1.04],
    [-312, 42, 'poinciana', 1.02],
    [-312, 8, 'oak', 1.06],
    [-324, 3, 'poinciana', 0.98],
  ];
  coralTrees.forEach(([tx, tz, sp, sc], i) => addSculptedShadeTree(tx, tz, sp, sc, i + 20));
  for (const [lx, lz] of [
    [-323, 16], [-323, 34], [-351, 14], [-351, 36], [-306, 21], [-306, 29],
  ] as const) {
    addParkGlobeLamp(lx, lz, 3.6);
  }

  // =========================================================================
  // PARK 3: GROVE BOTANICAL PARK (center -515, -65 | 66x66m Rolling Hillside!)
  // =========================================================================
  createDrapedLawn(-515, -65, 66, 66, 22, 0.03);

  // Terrain-hugging smoothly curved crushed oolite limestone garden loop trail & cardinal connectors!
  const loopPts: [number, number][] = [];
  const loopSteps = 44;
  for (let i = 0; i < loopSteps; i++) {
    const a = (i / loopSteps) * Math.PI * 2;
    const rx = 21.5 + Math.sin(a * 2) * 2.4;
    const rz = 20.5 + Math.cos(a * 3) * 1.7;
    loopPts.push([-515 + Math.cos(a) * rx, -65 + Math.sin(a) * rz]);
  }
  for (let i = 0; i < loopSteps; i++) {
    const p0 = loopPts[i];
    const p1 = loopPts[(i + 1) % loopSteps];
    // Slight tangent overlap seals miter joints seamlessly along curved terrain!
    const dx = p1[0] - p0[0];
    const dz = p1[1] - p0[1];
    const len = Math.hypot(dx, dz) || 1;
    const ext = 0.24 / len;
    b.terrainPathStrip(
      'gravel',
      p0[0] - dx * ext,
      p0[1] - dz * ext,
      p1[0] + dx * ext,
      p1[1] + dz * ext,
      3.0,
      0.06,
      3,
      2.4,
    );
  }
  // Cardinal garden paths linking the street sidewalks into the loop & arched koi pond bridge
  b.terrainPathStrip('gravel', -548, -65, -522.5, -65, 3.2, 0.065, 8, 2.4);
  b.terrainPathStrip('gravel', -507.5, -65, -482, -65, 3.2, 0.065, 8, 2.4);
  b.terrainPathStrip('gravel', -515, -98, -515, -78, 3.2, 0.065, 8, 2.4);
  b.terrainPathStrip('gravel', -515, -52, -515, -32, 3.2, 0.065, 8, 2.4);

  // Central Sunken Botanical Koi & Lotus Pond (-515, -65) — grounded deeply into the hillside slope!
  const pondCx = -515;
  const pondCz = -65;
  const pondBaseY = getTerrainHeight(pondCx, pondCz) + SIDEWALK_HEIGHT;
  // Deep natural stone basin perimeter + reflective turquoise water plane
  const pondWaterGeo = new THREE.CylinderGeometry(8.2, 7.6, 0.25, 28);
  pondWaterGeo.scale(1.12, 1.0, 0.84);
  const pondWater = new THREE.Mesh(pondWaterGeo, pondWaterMat);
  pondWater.position.set(pondCx, pondBaseY + 0.06, pondCz);
  pondWater.receiveShadow = true;
  parksGroup.add(pondWater);

  // Natural mossy coastal limestone boulders ringing the entire pond shoreline (deeply seated into slope!)
  const boulderCount = 26;
  for (let i = 0; i < boulderCount; i++) {
    const a = (i / boulderCount) * Math.PI * 2;
    // Leave clean abutment openings on East & West for the arched cedar timber bridge!
    if (Math.abs(Math.sin(a)) < 0.24) continue;
    const bx = pondCx + Math.cos(a) * (8.9 + (i % 3) * 0.35);
    const bz = pondCz + Math.sin(a) * (6.7 + ((i + 1) % 3) * 0.3);
    const by = Math.min(pondBaseY, getTerrainHeight(bx, bz) + SIDEWALK_HEIGHT);
    const r = 0.85 + (i % 4) * 0.26;
    b.sphere('boulder', r, 1, bx, by + r * 0.28, bz, 1.35, 0.72, 1.15, a);
    if (i % 2 === 0) {
      addFoliageTuft('fernCard', bx + Math.cos(a) * 0.75, by + 0.55, bz + Math.sin(a) * 0.75, 1.4, i * 11, false);
    }
  }
  // Deep stone retaining skirt around downhill pond edge so pond NEVER floats on the Coconut Grove slope!
  const pondSkirt = new THREE.CylinderGeometry(9.4, 9.8, 2.2, 24);
  pondSkirt.scale(1.1, 1.0, 0.86);
  pondSkirt.translate(pondCx, pondBaseY - 1.08, pondCz);
  b.push('boulder', pondSkirt);

  // Floating green lily pads & pink lotus blossoms across the koi pond
  for (let i = 0; i < 20; i++) {
    const a = (i * 2.39996) % (Math.PI * 2);
    const r = 2.0 + (i / 20) * 5.2;
    const lx = pondCx + Math.cos(a) * r * 1.05;
    const lz = pondCz + Math.sin(a) * r * 0.76;
    if (Math.abs(lz - pondCz) < 1.75) continue; // Keep clear under the bridge deck
    b.cyl('lily', 0.42 + (i % 3) * 0.12, 0.42 + (i % 3) * 0.12, 0.04, 10, lx, pondBaseY + 0.2, lz);
    if (i % 3 === 0) {
      b.sphere('lotus', 0.18, 0, lx, pondBaseY + 0.28, lz, 1.1, 0.7, 1.1, a);
    }
  }

  // Graceful Arched Cedar Timber Footbridge spanning East-West right over the Koi Pond!
  const bridgeSpan = 16.4;
  const bridgeSegs = 12;
  const bridgeW = 2.8;
  for (let i = 0; i < bridgeSegs; i++) {
    const t0 = i / bridgeSegs;
    const t1 = (i + 1) / bridgeSegs;
    const tm = (t0 + t1) * 0.5;
    const bx = pondCx - bridgeSpan * 0.5 + tm * bridgeSpan;
    const arch0 = Math.sin(t0 * Math.PI) * 1.15;
    const arch1 = Math.sin(t1 * Math.PI) * 1.15;
    const archM = (arch0 + arch1) * 0.5;
    const slopeZ = Math.atan2(arch1 - arch0, bridgeSpan / bridgeSegs);
    const segLen = Math.hypot(bridgeSpan / bridgeSegs, arch1 - arch0) + 0.06;
    b.box('cedar', segLen, 0.18, bridgeW, bx, pondBaseY + 0.28 + archM, pondCz, 0, 0, slopeZ);
    // Side handrail posts & curved top rail
    if (i % 2 === 0 || i === bridgeSegs - 1) {
      for (const sz of [-bridgeW * 0.46, bridgeW * 0.46]) {
        b.box('cedar', 0.12, 1.05, 0.12, bx, pondBaseY + 0.78 + archM, pondCz + sz);
      }
    }
    for (const sz of [-bridgeW * 0.46, bridgeW * 0.46]) {
      b.box('cedar', segLen, 0.1, 0.12, bx, pondBaseY + 1.28 + archM, pondCz + sz, 0, 0, slopeZ);
      b.box('iron', segLen, 0.05, 0.05, bx, pondBaseY + 0.84 + archM, pondCz + sz, 0, 0, slopeZ);
    }
  }

  // North Overlook Glass & White-Iron Botanical Conservatory Gazebo (-515, -86)!
  const gzX = -515;
  const gzZ = -86;
  const gzY = getTerrainHeight(gzX, gzZ) + SIDEWALK_HEIGHT;
  // Deeply anchored octagonal stone plinth so it never floats on the Coconut Grove slope!
  b.cyl('limestone', 5.0, 5.4, 2.8, 8, gzX, gzY - 1.12, gzZ);
  b.cyl('travertine', 4.8, 4.8, 0.18, 8, gzX, gzY + 0.28, gzZ);
  // 8 slender white-iron conservatory columns + arched ring beam + ribbed glass dome cupola!
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const cx = gzX + Math.cos(a) * 4.35;
    const cz = gzZ + Math.sin(a) * 4.35;
    b.cyl('whiteIron', 0.09, 0.11, 3.6, 8, cx, gzY + 2.1, cz);
    // Ornamental conservatory dome rib arching up to the lantern finial
    const midR = 2.2;
    const g = new THREE.BoxGeometry(0.08, 4.6, 0.08);
    g.rotateZ(0.76);
    g.rotateY(-a);
    g.translate(gzX + Math.cos(a) * midR, gzY + 4.95, gzZ + Math.sin(a) * midR);
    b.push('whiteIron', g);
  }
  b.cyl('whiteIron', 4.65, 4.65, 0.24, 16, gzX, gzY + 3.92, gzZ);
  // Translucent conservatory glass skylight dome + iron cupola lantern
  const domeGeo = new THREE.SphereGeometry(4.45, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.44);
  domeGeo.scale(1, 0.56, 1);
  domeGeo.translate(gzX, gzY + 3.9, gzZ);
  b.push('glassDome', domeGeo);
  b.cyl('whiteIron', 0.85, 1.05, 0.85, 8, gzX, gzY + 6.4, gzZ);
  b.sphere('lamp', 0.32, 1, gzX, gzY + 6.5, gzZ);
  // Central stone botanical display planter inside the conservatory
  b.cyl('limestone', 1.15, 1.25, 0.85, 12, gzX, gzY + 0.72, gzZ);
  addFoliageTuft('fernCard', gzX, gzY + 1.55, gzZ, 1.8, 77, false);
  addFoliageTuft('bougainvilleaCard', gzX, gzY + 1.85, gzZ, 1.65, 83, true);

  // Dense Coconut Grove Arboretum Shade Canopy (12 trees matching cityData colliders!)
  const groveTrees: [number, number, 'oak' | 'poinciana', number][] = [
    [-535, -82, 'oak', 1.18],
    [-530, -72, 'poinciana', 1.08],
    [-536, -56, 'oak', 1.12],
    [-530, -45, 'poinciana', 1.05],
    [-520, -44, 'oak', 1.15],
    [-505, -45, 'poinciana', 1.02],
    [-496, -55, 'oak', 1.14],
    [-494, -68, 'poinciana', 1.1],
    [-498, -81, 'oak', 1.12],
    [-506, -90, 'poinciana', 1.0],
    [-525, -90, 'oak', 1.06],
    [-540, -67, 'poinciana', 1.04],
  ];
  groveTrees.forEach(([tx, tz, sp, sc], i) => addSculptedShadeTree(tx, tz, sp, sc, i + 40));

  // Lush hillside botanical flowerbeds, garden benches, & warm path bollard lights
  addFlowerBed(-526, -78, 4.5, 2.2, 'bougainvillea', 21);
  addFlowerBed(-504, -78, 4.5, 2.2, 'hibiscus', 22);
  addFlowerBed(-526, -52, 4.8, 2.4, 'hibiscus', 23);
  addFlowerBed(-504, -52, 4.8, 2.4, 'poinciana', 24);

  for (const [bx, bz, yaw] of [
    [-529, -61, 0.6], [-501, -61, -0.6], [-529, -69, 2.5], [-501, -69, -2.5],
    [-519, -48, 0.2], [-511, -48, -0.2],
  ] as const) {
    addParkBench(bx, bz, yaw);
  }
  for (let i = 0; i < 11; i++) {
    const pt = loopPts[(i * 4) % loopPts.length];
    const py = getTerrainHeight(pt[0], pt[1]) + SIDEWALK_HEIGHT;
    b.cyl('iron', 0.08, 0.1, 0.85, 8, pt[0], py + 0.42, pt[1]);
    b.cyl('lamp', 0.085, 0.085, 0.22, 8, pt[0], py + 0.82, pt[1]);
  }

  // Merge all static park geometry into compact material-batched GPU draw calls!
  b.flush(parksGroup);

  const disposeOldMatTextures = (mat: THREE.MeshStandardMaterial) => {
    for (const tex of [mat.map, mat.normalMap, mat.roughnessMap]) {
      if (!tex) continue;
      const img = tex.image as unknown;
      if (typeof HTMLCanvasElement !== 'undefined' && img instanceof HTMLCanvasElement) {
        img.width = 0;
        img.height = 0;
        tex.dispose();
      }
    }
  };

  const applyPhotoTextures = (textures: LoadedGameAssets['textures']) => {
    if (textures.grass) {
      disposeOldMatTextures(grassMat);
      grassMat.map = textures.grass.map;
      grassMat.normalMap = textures.grass.normalMap;
      grassMat.normalScale.set(1.2, 1.2);
      grassMat.roughnessMap = textures.grass.roughnessMap;
      grassMat.roughness = 0.96;
      grassMat.color.setHex(0xbcc6a8);
      grassMat.needsUpdate = true;
    }
    if (textures.paverStone) {
      disposeOldMatTextures(travertineMat);
      travertineMat.map = textures.paverStone.map;
      travertineMat.normalMap = textures.paverStone.normalMap;
      travertineMat.normalScale.set(1.05, 1.05);
      travertineMat.roughnessMap = textures.paverStone.roughnessMap;
      travertineMat.roughness = 0.9;
      travertineMat.color.setHex(0xddd4c6);
      travertineMat.needsUpdate = true;

      boulderMat.map = textures.paverStone.map;
      boulderMat.normalMap = textures.paverStone.normalMap;
      boulderMat.roughnessMap = textures.paverStone.roughnessMap;
      boulderMat.color.setHex(0x888d84);
      boulderMat.needsUpdate = true;
    }
    if (textures.paverBrick) {
      disposeOldMatTextures(terracottaMat);
      terracottaMat.map = textures.paverBrick.map;
      terracottaMat.normalMap = textures.paverBrick.normalMap;
      terracottaMat.normalScale.set(1.1, 1.1);
      terracottaMat.roughnessMap = textures.paverBrick.roughnessMap;
      terracottaMat.roughness = 0.9;
      terracottaMat.color.setHex(0xd6b09a);
      terracottaMat.needsUpdate = true;
    }
    if (textures.sidewalk) {
      limestoneMat.map = textures.sidewalk.map;
      limestoneMat.normalMap = textures.sidewalk.normalMap;
      limestoneMat.roughnessMap = textures.sidewalk.roughnessMap;
      limestoneMat.color.setHex(0xd6d0c4);
      limestoneMat.needsUpdate = true;
    }
    if (textures.sand) {
      disposeOldMatTextures(gravelMat);
      const gMap = textures.sand.map.clone();
      gMap.repeat.set(1, 1);
      gMap.needsUpdate = true;
      const gNor = textures.sand.normalMap.clone();
      gNor.repeat.set(1, 1);
      gNor.needsUpdate = true;
      const gRough = textures.sand.roughnessMap.clone();
      gRough.repeat.set(1, 1);
      gRough.needsUpdate = true;
      gravelMat.map = gMap;
      gravelMat.normalMap = gNor;
      gravelMat.normalScale.set(1.15, 1.15);
      gravelMat.roughnessMap = gRough;
      gravelMat.roughness = 0.94;
      gravelMat.color.setHex(0xc8beac);
      gravelMat.needsUpdate = true;
    }
    if (textures.bark) {
      disposeOldMatTextures(barkMat);
      barkMat.map = textures.bark.map;
      barkMat.normalMap = textures.bark.normalMap;
      barkMat.normalScale.set(1.35, 1.35);
      barkMat.roughnessMap = textures.bark.roughnessMap;
      barkMat.roughness = 0.95;
      barkMat.needsUpdate = true;
    }
  };

  return { fallbackHoopsGroup, applyPhotoTextures };
}
