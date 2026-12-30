import * as THREE from 'three';

export interface PbrTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  emissiveMap?: THREE.CanvasTexture;
}

/**
 * Generates a tangent-space normal map from a scalar height buffer (0..255).
 * Optimized inner loop (bitmask power-of-two wrap, no per-pixel closure or Math.hypot).
 */
function heightToNormalTexture(
  height: Float32Array,
  size: number,
  strength: number,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const mask = size - 1;
  const isPow2 = (size & mask) === 0;

  for (let y = 0; y < size; y++) {
    const yUp = isPow2 ? (y - 1) & mask : (y - 1 + size) % size;
    const yDn = isPow2 ? (y + 1) & mask : (y + 1) % size;
    const rowOff = y * size;
    const rowUp = yUp * size;
    const rowDn = yDn * size;
    for (let x = 0; x < size; x++) {
      const xL = isPow2 ? (x - 1) & mask : (x - 1 + size) % size;
      const xR = isPow2 ? (x + 1) & mask : (x + 1) % size;

      const nx = (height[rowOff + xL] - height[rowOff + xR]) * strength;
      const ny = (height[rowUp + x] - height[rowDn + x]) * strength;
      const invLen = 1 / Math.sqrt(nx * nx + ny * ny + 1.0);

      const idx = (rowOff + x) << 2;
      data[idx] = ((nx * invLen * 0.5 + 0.5) * 255 + 0.5) | 0;
      data[idx + 1] = ((ny * invLen * 0.5 + 0.5) * 255 + 0.5) | 0;
      data[idx + 2] = ((invLen * 0.5 + 0.5) * 255 + 0.5) | 0;
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  return tex;
}

function hash2(x: number, y: number): number {
  // Fast deterministic integer hash (replaces slow Math.sin across millions of startup pixels!)
  let h = Math.imul((x * 374761393) | 0, 668265263) ^ Math.imul((y * 1274126177) | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) * (1 / 4294967296);
}

/**
 * Realistic asphalt road PBR set with aggregate stone grain, subtle worn tire
 * tracks (slightly glossier in roughness map), double yellow dashed centerline,
 * and crisp white edge lines.
 */
export function createAsphaltPbrSet(): PbrTextureSet {
  const size = 256;
  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = size;
  diffCanvas.height = size;
  const dCtx = diffCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  const height = new Float32Array(size * size);

  const dImg = dCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // Tire wear tracks around lane centers (0.28 and 0.72)
      const trackL = Math.exp(-Math.pow((u - 0.27) / 0.11, 2));
      const trackR = Math.exp(-Math.pow((u - 0.73) / 0.11, 2));
      const wear = Math.max(trackL, trackR);

      const n1 = hash2(x, y);
      const n2 = hash2(Math.floor(x / 3), Math.floor(y / 3));
      const grain = (n1 * 0.65 + n2 * 0.35);

      const base = 34 + grain * 18 - wear * 6;
      const idx = (y * size + x) * 4;
      dImg.data[idx] = Math.round(base);
      dImg.data[idx + 1] = Math.round(base + 1);
      dImg.data[idx + 2] = Math.round(base + 5);
      dImg.data[idx + 3] = 255;

      // Glossier along worn tire tracks so sunset & streetlights shimmer subtly
      const roughVal = Math.round((0.88 - wear * 0.24 + (grain - 0.5) * 0.14) * 255);
      rImg.data[idx] = roughVal;
      rImg.data[idx + 1] = roughVal;
      rImg.data[idx + 2] = roughVal;
      rImg.data[idx + 3] = 255;

      height[y * size + x] = grain * 0.8 - wear * 0.12;
    }
  }
  dCtx.putImageData(dImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Subtle asphalt tar seam lines
  dCtx.strokeStyle = 'rgba(14, 16, 20, 0.5)';
  dCtx.lineWidth = 2;
  dCtx.beginPath();
  dCtx.moveTo(size * 0.5, 0);
  dCtx.lineTo(size * 0.5, size);
  dCtx.stroke();

  // Crisp weathered white shoulder markings
  dCtx.fillStyle = 'rgba(232, 237, 246, 0.86)';
  dCtx.fillRect(16, 0, 8, size);
  dCtx.fillRect(size - 24, 0, 8, size);

  // Miami double-amber centerline (dashed)
  dCtx.fillStyle = 'rgba(244, 192, 66, 0.92)';
  for (let y = 24; y < size; y += 128) {
    dCtx.fillRect(size * 0.5 - 10, y, 6, 68);
    dCtx.fillRect(size * 0.5 + 4, y, 6, 68);
  }

  // Painted markings have slightly lower roughness
  rCtx.fillStyle = 'rgb(145,145,145)';
  rCtx.fillRect(16, 0, 8, size);
  rCtx.fillRect(size - 24, 0, 8, size);

  const map = new THREE.CanvasTexture(diffCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = 8;

  const normalMap = heightToNormalTexture(height, size, 1.8);
  return { map, normalMap, roughnessMap };
}

/**
 * Sun-bleached Miami coastal concrete sidewalk / paver slabs with joints & micro-grain.
 */
export function createSidewalkPbrSet(): PbrTextureSet {
  const size = 256;
  const dCanvas = document.createElement('canvas');
  dCanvas.width = size;
  dCanvas.height = size;
  const dCtx = dCanvas.getContext('2d')!;

  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d')!;

  const height = new Float32Array(size * size);
  const dImg = dCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const gx = x % 64;
      const gy = y % 64;
      const joint = gx < 2 || gy < 2 ? 1 : 0;
      const g = hash2(x, y) * 0.5 + hash2(Math.floor(x / 4), Math.floor(y / 4)) * 0.5;
      const tileTint = (hash2(Math.floor(x / 64), Math.floor(y / 64)) - 0.5) * 14;
      const lum = (joint ? 148 : 204 + tileTint) + (g - 0.5) * 18;

      const idx = (y * size + x) * 4;
      dImg.data[idx] = Math.round(lum);
      dImg.data[idx + 1] = Math.round(lum - 2);
      dImg.data[idx + 2] = Math.round(lum - 6);
      dImg.data[idx + 3] = 255;

      const rv = Math.round((joint ? 0.96 : 0.78 + (g - 0.5) * 0.14) * 255);
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;

      height[y * size + x] = joint ? 0.1 : 0.75 + g * 0.25;
    }
  }
  dCtx.putImageData(dImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = new THREE.CanvasTexture(dCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(42, 42);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(42, 42);

  const normalMap = heightToNormalTexture(height, size, 2.2, 42, 42);
  return { map, normalMap, roughnessMap };
}

export type SidewalkDistrictStyle = 'coastal' | 'mediterranean' | 'urban' | 'gritty';

/**
 * High-resolution 512x512 district-specific sidewalk PBR set (2x2 scored slabs = 2.4m x 2.4m repeat).
 * Produces crisp expansion joints, beveled joint normal grooves, trowel-brushed concrete aggregate,
 * slab-to-slab tonal variation, and weathered grime/cracks in working-class industrial barrios.
 */
export function createDistrictSidewalkPbr(style: SidewalkDistrictStyle): PbrTextureSet {
  const size = 512;
  const dCanvas = document.createElement('canvas');
  dCanvas.width = size;
  dCanvas.height = size;
  const dCtx = dCanvas.getContext('2d')!;

  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d')!;

  const height = new Float32Array(size * size);
  const dImg = dCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  // Base RGB palettes tailored per Miami socioeconomic district
  const baseRgb =
    style === 'coastal'
      ? [226, 218, 202] // Sun-warmed Ocean Drive coral-limestone terrazzo
      : style === 'mediterranean'
        ? [210, 178, 150] // Warm Coral Heights travertine & terracotta pavers
        : style === 'gritty'
          ? [144, 140, 134] // Weathered cracked concrete in Everglade Edge & Port Sol
          : [186, 185, 181]; // Brushed architectural urban concrete
  const jointRgb =
    style === 'mediterranean'
      ? [134, 106, 86]
      : style === 'gritty'
        ? [76, 74, 68]
        : [116, 114, 110];
  const cell = style === 'mediterranean' ? 128 : 256; // 4x4 pavers for Coral Heights, 2x2 slabs elsewhere

  for (let y = 0; y < size; y++) {
    const row = Math.floor(y / cell);
    const ly = y % cell;
    for (let x = 0; x < size; x++) {
      // Stagger running-bond pavers in Mediterranean Coral Heights
      const xShift = style === 'mediterranean' && row % 2 === 1 ? cell / 2 : 0;
      const sx = (x + xShift) % size;
      const col = Math.floor(sx / cell);
      const lx = sx % cell;

      const edgeDist = Math.min(lx, cell - 1 - lx, ly, cell - 1 - ly);
      const isJoint = edgeDist < (style === 'gritty' ? 4 : 3);
      const isBevel = !isJoint && edgeDist < 7;

      const micro = hash2(x, y);
      const medium = hash2(Math.floor(x / 3), Math.floor(y / 3));
      const brush = hash2(Math.floor(x / 10), Math.floor(y / 2));
      const slabVar = (hash2(col + 17, row + 31) - 0.5) * (style === 'gritty' ? 24 : 16);

      // Hairline concrete cracks & dark oil/damp patches for distressed working-class districts
      const crackWave = Math.sin(x * 0.045 + Math.sin(y * 0.03) * 2.2) * 18 + (y % 256) - 128;
      const isCrack = style === 'gritty' && Math.abs(crackWave) < 1.35 && hash2(Math.floor(x / 8), Math.floor(y / 8)) > 0.28;
      const grimePatch = style === 'gritty' ? hash2(Math.floor(x / 24), Math.floor(y / 24)) : 0;
      const stainDark = style === 'gritty' && grimePatch > 0.62 ? (grimePatch - 0.62) * 65 : 0;

      // Subtle coastal terrazzo coral/quartz aggregate flecks
      const isFleck = style === 'coastal' && micro > 0.965;
      const fleckWarm = isFleck ? (hash2(x + 9, y + 5) > 0.5 ? 1 : -1) : 0;

      const grain = (micro * 0.4 + medium * 0.35 + brush * 0.25 - 0.5) * (style === 'gritty' ? 28 : 20);
      const idx = (y * size + x) * 4;

      if (isJoint || isCrack) {
        const darkMul = isCrack ? 0.88 : 1.0;
        dImg.data[idx] = Math.max(0, Math.min(255, Math.round((jointRgb[0] + grain * 0.6) * darkMul)));
        dImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round((jointRgb[1] + grain * 0.6) * darkMul)));
        dImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round((jointRgb[2] + grain * 0.6) * darkMul)));
        rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = 248;
        height[y * size + x] = isCrack ? 0.14 : 0.05;
      } else {
        const bevelShade = isBevel ? -9 : 0;
        let r = baseRgb[0] + slabVar + grain + bevelShade - stainDark;
        let g = baseRgb[1] + slabVar + grain + bevelShade - stainDark * 0.95;
        let b = baseRgb[2] + slabVar + grain + bevelShade - stainDark * 0.85;
        if (fleckWarm > 0) {
          r += 18;
          g -= 8;
          b -= 6;
        } else if (fleckWarm < 0) {
          r -= 24;
          g -= 22;
          b -= 18;
        }
        dImg.data[idx] = Math.max(0, Math.min(255, Math.round(r)));
        dImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
        dImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
        const rough = isBevel ? 0.88 : style === 'gritty' ? 0.88 : style === 'coastal' ? 0.72 : 0.8;
        const rv = Math.round(Math.max(0.48, Math.min(0.98, rough + (medium - 0.5) * 0.16)) * 255);
        rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rv;
        height[y * size + x] = (isBevel ? 0.55 : 0.82) + micro * 0.18;
      }
      dImg.data[idx + 3] = 255;
      rImg.data[idx + 3] = 255;
    }
  }

  dCtx.putImageData(dImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = new THREE.CanvasTexture(dCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = 4;

  const normalMap = heightToNormalTexture(height, size, 3.0, 1, 1);
  return { map, normalMap, roughnessMap };
}

/**
 * Weathered granite curbstone PBR texture with vertical block seams and subtle lower gutter weathering.
 */
export function createCurbstonePbr(): PbrTextureSet {
  const size = 256;
  const dCanvas = document.createElement('canvas');
  dCanvas.width = size;
  dCanvas.height = size;
  const dCtx = dCanvas.getContext('2d')!;
  const height = new Float32Array(size * size);
  const dImg = dCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const vNorm = y / size; // 0 = top bevel, 1 = bottom near asphalt
    const grime = vNorm > 0.65 ? (vNorm - 0.65) * 75 : 0;
    for (let x = 0; x < size; x++) {
      const joint = x % 128 < 4;
      const g = (hash2(x, y) * 0.55 + hash2(Math.floor(x / 3), Math.floor(y / 3)) * 0.45 - 0.5) * 24;
      const blockVar = (hash2(Math.floor(x / 128), 3) - 0.5) * 14;
      const lum = (joint ? 110 : 178 + blockVar) + g - grime;
      const idx = (y * size + x) * 4;
      dImg.data[idx] = Math.max(0, Math.min(255, Math.round(lum + 3)));
      dImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(lum + 1)));
      dImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(lum - 4)));
      dImg.data[idx + 3] = 255;
      height[y * size + x] = joint ? 0.1 : 0.78 + hash2(x, y) * 0.22;
    }
  }
  dCtx.putImageData(dImg, 0, 0);

  const map = new THREE.CanvasTexture(dCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const normalMap = heightToNormalTexture(height, size, 2.6, 1, 1);
  return { map, normalMap, roughnessMap: map };
}

/**
 * Bright safety-yellow ADA tactile detectable warning curb-ramp pad texture with raised domes.
 */
export function createTactilePadTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#e5b920';
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = '#9c7b10';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, size - 4, size - 4);

  const step = 16;
  for (let y = 12; y < size - 6; y += step) {
    for (let x = 12; x < size - 6; x += step) {
      ctx.fillStyle = '#8f6f0c';
      ctx.beginPath();
      ctx.arc(x + 1, y + 1.5, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffe052';
      ctx.beginPath();
      ctx.arc(x, y, 3.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Cast-iron slotted street storm-drain grate texture.
 */
export function createStormGrateTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#2d323a';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#0c0e12';
  for (let x = 14; x < size - 14; x += 14) {
    ctx.fillRect(x, 12, 7, 46);
    ctx.fillRect(x, 70, 7, 46);
  }
  ctx.strokeStyle = '#474e59';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, size - 6, size - 6);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Golden wind-rippled beach sand PBR textures.
 */
export function createBeachSandPbrSet(): PbrTextureSet {
  const size = 256;
  const dCanvas = document.createElement('canvas');
  dCanvas.width = size;
  dCanvas.height = size;
  const dCtx = dCanvas.getContext('2d')!;

  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d')!;

  const height = new Float32Array(size * size);
  const dImg = dCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const ripple = Math.sin((x / size) * Math.PI * 10 + Math.sin((y / size) * Math.PI * 4) * 1.4) * 0.5 + 0.5;
      const grain = hash2(x, y);
      const hVal = ripple * 0.65 + grain * 0.35;
      height[y * size + x] = hVal;

      const idx = (y * size + x) * 4;
      dImg.data[idx] = Math.round(230 + (hVal - 0.5) * 26);
      dImg.data[idx + 1] = Math.round(201 + (hVal - 0.5) * 24);
      dImg.data[idx + 2] = Math.round(150 + (hVal - 0.5) * 22);
      dImg.data[idx + 3] = 255;

      // Occasional tiny quartz sparkle
      const rv = grain > 0.96 ? 90 : Math.round((0.86 + (grain - 0.5) * 0.1) * 255);
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;
    }
  }
  dCtx.putImageData(dImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = new THREE.CanvasTexture(dCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(10, 48);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(10, 48);

  const normalMap = heightToNormalTexture(height, size, 1.5, 10, 48);
  return { map, normalMap, roughnessMap };
}

/**
 * Weathered coastal boardwalk / pier timber planks with wood grain & normal grooves.
 */
export function createWoodPlankPbrSet(): PbrTextureSet {
  const size = 256;
  const dCanvas = document.createElement('canvas');
  dCanvas.width = size;
  dCanvas.height = size;
  const dCtx = dCanvas.getContext('2d')!;

  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d')!;

  const height = new Float32Array(size * size);
  const dImg = dCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const plankIdx = Math.floor(y / 32);
    const localY = y % 32;
    const gap = localY < 2;
    const plankTone = (hash2(plankIdx, 7) - 0.5) * 24;

    for (let x = 0; x < size; x++) {
      const fiber = Math.sin(x * 0.08 + hash2(plankIdx, Math.floor(y / 2)) * 6) * 0.5 + 0.5;
      const grain = hash2(Math.floor(x / 2), y) * 0.5 + fiber * 0.5;
      const idx = (y * size + x) * 4;
      if (gap) {
        dImg.data[idx] = 48;
        dImg.data[idx + 1] = 34;
        dImg.data[idx + 2] = 22;
        dImg.data[idx + 3] = 255;
        rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = 245;
        rImg.data[idx + 3] = 255;
        height[y * size + x] = 0.05;
      } else {
        dImg.data[idx] = Math.round(156 + plankTone + (grain - 0.5) * 20);
        dImg.data[idx + 1] = Math.round(118 + plankTone * 0.8 + (grain - 0.5) * 16);
        dImg.data[idx + 2] = Math.round(82 + plankTone * 0.6 + (grain - 0.5) * 14);
        dImg.data[idx + 3] = 255;
        const rv = Math.round((0.78 + (grain - 0.5) * 0.16) * 255);
        rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rv;
        rImg.data[idx + 3] = 255;
        height[y * size + x] = 0.72 + grain * 0.25;
      }
    }
  }
  dCtx.putImageData(dImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = new THREE.CanvasTexture(dCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(14, 2);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(14, 2);

  const normalMap = heightToNormalTexture(height, size, 2.4, 14, 2);
  return { map, normalMap, roughnessMap };
}

/**
 * Weathered commercial tar-and-gravel / rolled-membrane flat rooftop PBR texture.
 * Applied exclusively to roof faces so buildings NEVER display windows on their roofs!
 */
export function createRoofMembranePbr(): PbrTextureSet {
  const size = 512;
  const dCanvas = document.createElement('canvas');
  dCanvas.width = size;
  dCanvas.height = size;
  const dCtx = dCanvas.getContext('2d')!;

  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d')!;

  const height = new Float32Array(size * size);
  const dImg = dCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const seamY = y % 128 < 4;
    for (let x = 0; x < size; x++) {
      const g1 = hash2(x, y);
      const g2 = hash2(Math.floor(x / 4), Math.floor(y / 4));
      const g3 = hash2(Math.floor(x / 18), Math.floor(y / 18));
      const grain = g1 * 0.45 + g2 * 0.35 + g3 * 0.2;
      const base = seamY ? 68 : 96 + (grain - 0.5) * 34;
      const idx = (y * size + x) * 4;
      dImg.data[idx] = Math.round(base + 2);
      dImg.data[idx + 1] = Math.round(base + 1);
      dImg.data[idx + 2] = Math.round(base - 2);
      dImg.data[idx + 3] = 255;

      const rv = Math.round((seamY ? 0.68 : 0.88 + (g1 - 0.5) * 0.1) * 255);
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;

      height[y * size + x] = seamY ? 0.3 : 0.65 + grain * 0.35;
    }
  }
  dCtx.putImageData(dImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = new THREE.CanvasTexture(dCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;

  const normalMap = heightToNormalTexture(height, size, 2.0, 1, 1);
  return { map, normalMap, roughnessMap };
}

/**
 * Overlapping Spanish barrel terracotta clay roof tiles PBR texture with scalloped ridges,
 * warm kiln-fired color variation, and deep normal grooves for Coral Heights / Coconut Grove roofs.
 */
export function createTerracottaTilePbr(): PbrTextureSet {
  const size = 512;
  const dCanvas = document.createElement('canvas');
  dCanvas.width = size;
  dCanvas.height = size;
  const dCtx = dCanvas.getContext('2d')!;

  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d')!;

  const height = new Float32Array(size * size);
  const dImg = dCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  const tileW = 32;
  const tileH = 48;

  for (let y = 0; y < size; y++) {
    const row = Math.floor(y / tileH);
    const ly = (y % tileH) / tileH; // 0 = upper overlap, 1 = lower lip
    const lipShadow = ly > 0.86 ? (ly - 0.86) / 0.14 : 0;
    for (let x = 0; x < size; x++) {
      const col = Math.floor(x / tileW);
      const lx = (x % tileW) / tileW; // 0..1 across barrel curve
      const arch = Math.sin(lx * Math.PI); // 0 in trough, 1 on barrel crest
      const tileVar = (hash2(col + 11, row + 23) - 0.5) * 32;
      const micro = (hash2(x, y) - 0.5) * 14;

      const shade = 0.62 + arch * 0.42 - lipShadow * 0.34;
      const r = clampByte((194 + tileVar) * shade + micro);
      const g = clampByte((92 + tileVar * 0.55) * shade + micro * 0.6);
      const b = clampByte((60 + tileVar * 0.35) * shade + micro * 0.5);

      const idx = (y * size + x) * 4;
      dImg.data[idx] = r;
      dImg.data[idx + 1] = g;
      dImg.data[idx + 2] = b;
      dImg.data[idx + 3] = 255;

      const rv = clampByte((0.72 + (1 - arch) * 0.2 + (hash2(x, y) - 0.5) * 0.08) * 255);
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;

      height[y * size + x] = arch * 0.78 + (1 - lipShadow) * 0.22;
    }
  }
  dCtx.putImageData(dImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = new THREE.CanvasTexture(dCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;

  const normalMap = heightToNormalTexture(height, size, 3.4, 1, 1);
  return { map, normalMap, roughnessMap };
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/**
 * Ringed silvery-grey Cuban Royal & fibrous Coastal Palm trunk PBR set (256px)
 * with realistic horizontal leaf-scar rings and vertical fiber crevices.
 */
export function createPalmBarkPbrSet(): PbrTextureSet {
  const size = 256;
  const dCanvas = document.createElement('canvas');
  dCanvas.width = size;
  dCanvas.height = size;
  const dCtx = dCanvas.getContext('2d')!;
  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d')!;
  const height = new Float32Array(size * size);
  const dImg = dCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    // Authentic horizontal leaf-scar rings with sharp ridge + shadowed groove beneath
    const phase = (y / size) * 14.0;
    const frac = phase - Math.floor(phase);
    const ringScar = frac < 0.22 ? 0.16 : 0.66 + Math.sin(frac * Math.PI) * 0.28;
    const bandTone = (hash2(Math.floor(phase), 13) - 0.5) * 24;
    for (let x = 0; x < size; x++) {
      const fiber = hash2(Math.floor(x / 3), Math.floor(y / 5)) * 0.45 + hash2(x, y) * 0.55;
      const h = ringScar * 0.76 + fiber * 0.24;
      height[y * size + x] = h;
      const idx = (y * size + x) * 4;
      // Weathered coastal warm silvery-tan palm bark with crisp dark horizontal scar rings
      const lum = 92 + h * 68 + bandTone;
      dImg.data[idx] = Math.max(36, Math.min(205, Math.round(lum + 10)));
      dImg.data[idx + 1] = Math.max(34, Math.min(198, Math.round(lum + 3)));
      dImg.data[idx + 2] = Math.max(30, Math.min(186, Math.round(lum - 9)));
      dImg.data[idx + 3] = 255;
      const rv = Math.round((0.88 + (1 - h) * 0.1) * 255);
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;
    }
  }
  dCtx.putImageData(dImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = new THREE.CanvasTexture(dCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(1, 5);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(1, 5);

  const normalMap = heightToNormalTexture(height, size, 3.2, 1, 5);
  return { map, normalMap, roughnessMap };
}

/**
 * Soft radial ground contact-shadow (ambient occlusion) texture placed beneath
 * cars and characters so they feel physically grounded on asphalt & sidewalks.
 */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size * 0.5, size * 0.5, size * 0.08, size * 0.5, size * 0.5, size * 0.5);
  grad.addColorStop(0, 'rgba(5, 8, 16, 0.72)');
  grad.addColorStop(0.55, 'rgba(5, 8, 16, 0.36)');
  grad.addColorStop(1, 'rgba(5, 8, 16, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  return tex;
}

/**
 * Soft radial smoke puff texture for tire drift smoke.
 */
export function createSmokePuffTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size * 0.5, size * 0.5, 2, size * 0.5, size * 0.5, size * 0.5);
  grad.addColorStop(0, 'rgba(235, 240, 248, 0.65)');
  grad.addColorStop(0.5, 'rgba(210, 220, 232, 0.28)');
  grad.addColorStop(1, 'rgba(200, 210, 225, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

/**
 * Fissured dark subtropical Live Oak & Poinciana tree bark PBR set.
 */
export function createTreeBarkPbr(): PbrTextureSet {
  const size = 256;
  const dCanvas = document.createElement('canvas');
  dCanvas.width = size;
  dCanvas.height = size;
  const dCtx = dCanvas.getContext('2d')!;
  const height = new Float32Array(size * size);
  const dImg = dCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const furrow =
        Math.sin((x / size) * Math.PI * 18 + Math.sin((y / size) * Math.PI * 6) * 1.4) * 0.5 + 0.5;
      const grain = hash2(x, Math.floor(y / 2)) * 0.5 + hash2(x, y) * 0.5;
      const h = furrow * 0.65 + grain * 0.35;
      height[y * size + x] = h;
      const idx = (y * size + x) * 4;
      dImg.data[idx] = Math.round(58 + h * 46);
      dImg.data[idx + 1] = Math.round(46 + h * 38);
      dImg.data[idx + 2] = Math.round(36 + h * 30);
      dImg.data[idx + 3] = 255;
    }
  }
  dCtx.putImageData(dImg, 0, 0);

  const map = new THREE.CanvasTexture(dCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2, 3);
  map.anisotropy = 4;
  map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = heightToNormalTexture(height, size, 3.0, 2, 3);
  return { map, normalMap, roughnessMap: map };
}

/**
 * Warm Miami Coral Stone / travertine brick park walkway paver PBR set
 * with staggered stone blocks, recessed mortar joints, and stone-grain roughness.
 */
export function createParkPaverPbr(
  style: 'travertine' | 'terracotta' | 'gravel' = 'travertine',
  repeatX = 1,
  repeatY = 1,
): PbrTextureSet {
  const size = 512;
  const dCanvas = document.createElement('canvas');
  dCanvas.width = size;
  dCanvas.height = size;
  const dCtx = dCanvas.getContext('2d')!;

  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d')!;

  const height = new Float32Array(size * size);
  const dImg = dCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  const cols = style === 'terracotta' ? 8 : 6;
  const rows = style === 'terracotta' ? 16 : 12;
  const cw = size / cols;
  const rh = size / rows;

  for (let y = 0; y < size; y++) {
    const row = Math.floor(y / rh);
    const ly = y - row * rh;
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      if (style === 'gravel') {
        const g1 = hash2(Math.floor(x / 2), Math.floor(y / 2));
        const g2 = hash2(x, y);
        const pebble = g1 * 0.65 + g2 * 0.35;
        dImg.data[idx] = Math.round(142 + pebble * 40);
        dImg.data[idx + 1] = Math.round(128 + pebble * 36);
        dImg.data[idx + 2] = Math.round(108 + pebble * 30);
        dImg.data[idx + 3] = 255;
        const rv = Math.round((0.9 - pebble * 0.14) * 255);
        rImg.data[idx] = rv;
        rImg.data[idx + 1] = rv;
        rImg.data[idx + 2] = rv;
        rImg.data[idx + 3] = 255;
        height[y * size + x] = pebble;
        continue;
      }

      const xShift = (row % 2) * (cw * 0.5);
      const sx = (x + xShift) % size;
      const col = Math.floor(sx / cw);
      const lx = sx - col * cw;

      const isJoint = lx < 3.5 || lx > cw - 3.5 || ly < 3.0 || ly > rh - 3.0;
      const tileSeed = hash2(col + 13, row + 29);
      const grain = hash2(x, y) * 0.5 + hash2(Math.floor(x / 3), Math.floor(y / 3)) * 0.5;

      let r: number;
      let g: number;
      let b: number;
      if (isJoint) {
        r = 104 + grain * 18;
        g = 98 + grain * 16;
        b = 88 + grain * 14;
      } else if (style === 'terracotta') {
        r = 162 + tileSeed * 32 + grain * 16;
        g = 96 + tileSeed * 22 + grain * 14;
        b = 70 + tileSeed * 16 + grain * 12;
      } else {
        r = 186 + tileSeed * 24 + grain * 12;
        g = 172 + tileSeed * 22 + grain * 12;
        b = 150 + tileSeed * 18 + grain * 10;
      }
      dImg.data[idx] = Math.min(255, Math.round(r));
      dImg.data[idx + 1] = Math.min(255, Math.round(g));
      dImg.data[idx + 2] = Math.min(255, Math.round(b));
      dImg.data[idx + 3] = 255;

      const rv = Math.round((isJoint ? 0.94 : 0.72 + grain * 0.16) * 255);
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;
      height[y * size + x] = isJoint ? 0.12 : 0.76 + grain * 0.22;
    }
  }
  dCtx.putImageData(dImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = new THREE.CanvasTexture(dCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeatX, repeatY);
  map.anisotropy = 8;
  map.colorSpace = THREE.SRGBColorSpace;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(repeatX, repeatY);

  const normalMap = heightToNormalTexture(height, size, 2.0, repeatX, repeatY);
  return { map, normalMap, roughnessMap };
}

/**
 * Full regulation Miami coastal acrylic basketball court PBR texture (1024x1024):
 * weathered painted concrete grain, deep oceanic teal court apron, rich sunset-coral keys
 * and center circle, crisp white sidelines, baselines, 3-point arcs, free-throw lanes & hash marks!
 */
export function createBasketballCourtPbr(): PbrTextureSet {
  const w = 512;
  const h = 1024;
  const dCanvas = document.createElement('canvas');
  dCanvas.width = w;
  dCanvas.height = h;
  const ctx = dCanvas.getContext('2d')!;

  const rCanvas = document.createElement('canvas');
  rCanvas.width = w;
  rCanvas.height = h;
  const rCtx = rCanvas.getContext('2d')!;

  // 1. Out-of-bounds concrete apron (warm slate-coastal teal)
  ctx.fillStyle = '#2d4b57';
  ctx.fillRect(0, 0, w, h);

  // 2. Main playing court surface (deep Miami turquoise-teal acrylic)
  const padX = 44;
  const padY = 48;
  const cw = w - padX * 2;
  const ch = h - padY * 2;
  ctx.fillStyle = '#1c6d7d';
  ctx.fillRect(padX, padY, cw, ch);

  // 3. Painted sunset-coral keys & center jump circle
  const keyW = cw * 0.34;
  const keyH = ch * 0.19;
  const keyX = (w - keyW) * 0.5;
  ctx.fillStyle = '#d45a6e';
  ctx.fillRect(keyX, padY, keyW, keyH);
  ctx.fillRect(keyX, h - padY - keyH, keyW, keyH);

  ctx.beginPath();
  ctx.arc(w * 0.5, h * 0.5, cw * 0.135, 0, Math.PI * 2);
  ctx.fillStyle = '#d45a6e';
  ctx.fill();

  // 4. Crisp regulation white court markings
  ctx.strokeStyle = '#f2f5f7';
  ctx.lineWidth = 5;
  ctx.strokeRect(padX, padY, cw, ch);

  // Half-court line & center circle
  ctx.beginPath();
  ctx.moveTo(padX, h * 0.5);
  ctx.lineTo(w - padX, h * 0.5);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(w * 0.5, h * 0.5, cw * 0.135, 0, Math.PI * 2);
  ctx.stroke();

  // Both ends: free-throw lane, free-throw circle, restricted arc, & 3-point arc!
  const drawEndMarkings = (isTop: boolean) => {
    const baseY = isTop ? padY : h - padY;
    const dir = isTop ? 1 : -1;
    const ftY = baseY + dir * keyH;
    const hoopY = baseY + dir * (ch * 0.055);

    // Key box
    ctx.strokeRect(keyX, isTop ? baseY : ftY, keyW, keyH);

    // Free-throw circle
    ctx.beginPath();
    ctx.arc(w * 0.5, ftY, keyW * 0.5, 0, Math.PI * 2);
    ctx.stroke();

    // 3-point corner lines + arc
    const cornerInset = cw * 0.085;
    const arcR = cw * 0.415;
    const cornerLen = ch * 0.095;
    ctx.beginPath();
    ctx.moveTo(padX + cornerInset, baseY);
    ctx.lineTo(padX + cornerInset, baseY + dir * cornerLen);
    ctx.moveTo(w - padX - cornerInset, baseY);
    ctx.lineTo(w - padX - cornerInset, baseY + dir * cornerLen);
    ctx.stroke();

    ctx.beginPath();
    if (isTop) {
      ctx.arc(w * 0.5, hoopY, arcR, 0.12 * Math.PI, 0.88 * Math.PI);
    } else {
      ctx.arc(w * 0.5, hoopY, arcR, 1.12 * Math.PI, 1.88 * Math.PI);
    }
    ctx.stroke();

    // Lane hash ticks
    for (let k = 1; k <= 4; k++) {
      const ty = baseY + dir * (keyH * (0.28 + k * 0.16));
      ctx.beginPath();
      ctx.moveTo(keyX - 10, ty);
      ctx.lineTo(keyX, ty);
      ctx.moveTo(keyX + keyW, ty);
      ctx.lineTo(keyX + keyW + 10, ty);
      ctx.stroke();
    }
  };
  drawEndMarkings(true);
  drawEndMarkings(false);

  // 5. Realistic concrete micro-grain & subtle shoe-scuff wear overlay
  const dImg = ctx.getImageData(0, 0, w, h);
  const rImg = rCtx.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const n = (hash2(x, y) - 0.5) * 16;
      const idx = (y * w + x) * 4;
      dImg.data[idx] = Math.min(255, Math.max(0, Math.round(dImg.data[idx] + n)));
      dImg.data[idx + 1] = Math.min(255, Math.max(0, Math.round(dImg.data[idx + 1] + n)));
      dImg.data[idx + 2] = Math.min(255, Math.max(0, Math.round(dImg.data[idx + 2] + n)));
      const rv = Math.round((0.66 + (hash2(x + 7, y + 13) - 0.5) * 0.16) * 255);
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(dImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = new THREE.CanvasTexture(dCanvas);
  map.anisotropy = 8;
  map.colorSpace = THREE.SRGBColorSpace;
  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  const normalMap = roughnessMap;
  return { map, normalMap, roughnessMap };
}

/**
 * Tileable diamond chain-link fence alpha texture for authentic park athletic court backstops.
 */
export function createChainLinkTexture(repeatX = 14, repeatY = 4): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(195, 206, 218, 0.85)';
  ctx.lineWidth = 4;
  const step = 32;
  for (let i = -size; i <= size * 2; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + size, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(i + size, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
