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

let cachedGrainCanvas: HTMLCanvasElement | null = null;
function getStuccoGrainTile(): HTMLCanvasElement {
  if (cachedGrainCanvas) return cachedGrainCanvas;
  const s = 128;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(s, s);
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const n1 = hash2(x, y);
      const n2 = hash2(Math.floor(x / 3), Math.floor(y / 3));
      const n3 = hash2(Math.floor(x / 8), Math.floor(y / 8));
      const v = n1 * 0.4 + n2 * 0.35 + n3 * 0.25;
      const idx = (y * s + x) * 4;
      const bright = v > 0.5;
      img.data[idx] = bright ? 255 : 0;
      img.data[idx + 1] = bright ? 252 : 2;
      img.data[idx + 2] = bright ? 246 : 8;
      img.data[idx + 3] = Math.round(Math.abs(v - 0.5) * 46);
    }
  }
  ctx.putImageData(img, 0, 0);
  cachedGrainCanvas = c;
  return c;
}

function overlayStuccoGrain(ctx: CanvasRenderingContext2D, size: number, alpha = 0.85): void {
  const pat = ctx.createPattern(getStuccoGrainTile(), 'repeat');
  if (!pat) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = pat;
  ctx.fillRect(0, 0, size, size);
  ctx.restore();
}

/**
 * Draws a photorealistic recessed architectural window with cast lintel shadow (baked AO),
 * stone/metal sill, perimeter frame + mullions, interior room depth (blinds/drapes/ceiling),
 * subtle diagonal coastal sky reflection, low-roughness glass mask, and realistic night emissive!
 */
function drawDetailedWindow(
  dCtx: CanvasRenderingContext2D,
  rCtx: CanvasRenderingContext2D,
  eCtx: CanvasRenderingContext2D,
  height: Float32Array,
  hSize: number,
  tSize: number,
  x: number,
  y: number,
  w: number,
  h: number,
  seed: number,
  opts: {
    litChance: number;
    frameColor: string;
    sillColor?: string;
    mullionCols?: number;
    mullionRows?: number;
    arched?: boolean;
    skyTintTop?: string;
    skyTintBot?: string;
    blinds?: boolean;
  },
): void {
  const isLit = seed < opts.litChance;
  const hScale = hSize / tSize;

  // Baked ambient-occlusion shadow halo around window reveal
  dCtx.fillStyle = 'rgba(12, 16, 24, 0.28)';
  if (opts.arched) {
    const r = w * 0.5 + 4;
    dCtx.fillRect(x - 4, y + r - 2, w + 8, h - r + 7);
    dCtx.beginPath();
    dCtx.arc(x + w * 0.5, y + r - 2, r, Math.PI, 0);
    dCtx.fill();
  } else {
    dCtx.fillRect(x - 3, y - 3, w + 6, h + 6);
  }

  // Outer frame / stone surround
  dCtx.fillStyle = opts.frameColor;
  if (opts.arched) {
    const r = w * 0.5 + 3;
    dCtx.fillRect(x - 3, y + r - 2, w + 6, h - r + 5);
    dCtx.beginPath();
    dCtx.arc(x + w * 0.5, y + r - 2, r, Math.PI, 0);
    dCtx.fill();
  } else {
    dCtx.fillRect(x - 2, y - 2, w + 4, h + 4);
  }

  // Clip to glass opening
  dCtx.save();
  dCtx.beginPath();
  if (opts.arched) {
    const r = w * 0.5;
    dCtx.moveTo(x, y + h);
    dCtx.lineTo(x, y + r);
    dCtx.arc(x + r, y + r, r, Math.PI, 0);
    dCtx.lineTo(x + w, y + h);
    dCtx.closePath();
  } else {
    dCtx.rect(x, y, w, h);
  }
  dCtx.clip();

  // Glass + interior depth gradient
  const gGrad = dCtx.createLinearGradient(x, y, x, y + h);
  if (isLit) {
    gGrad.addColorStop(0, seed < opts.litChance * 0.45 ? '#7c8f9e' : '#6c8598');
    gGrad.addColorStop(0.55, '#3b5368');
    gGrad.addColorStop(1, '#1d2d3d');
  } else {
    gGrad.addColorStop(0, opts.skyTintTop ?? '#2a4c68');
    gGrad.addColorStop(0.5, '#193147');
    gGrad.addColorStop(1, opts.skyTintBot ?? '#0d1b2a');
  }
  dCtx.fillStyle = gGrad;
  dCtx.fillRect(x, y, w, h);

  // Subtle interior ceiling & wall perspective band
  dCtx.fillStyle = isLit ? 'rgba(255, 224, 178, 0.22)' : 'rgba(150, 200, 235, 0.1)';
  dCtx.fillRect(x, y, w, h * 0.26);

  // Optional Venetian blinds or side drapes (varied per room!)
  const blindStyle = hash2(seed * 91.3, x * 0.17);
  if (opts.blinds !== false && blindStyle < 0.58) {
    const blindDrop = h * (0.22 + (blindStyle / 0.58) * 0.52);
    dCtx.fillStyle = isLit ? 'rgba(244, 232, 212, 0.28)' : 'rgba(200, 215, 230, 0.14)';
    for (let by = y + 3; by < y + blindDrop; by += 5) {
      dCtx.fillRect(x, by, w, 2);
    }
  } else if (blindStyle > 0.72) {
    // Soft side curtains framing the glass
    const cw = w * 0.22;
    dCtx.fillStyle = 'rgba(22, 26, 36, 0.42)';
    dCtx.fillRect(x, y, cw, h);
    dCtx.fillRect(x + w - cw, y, cw, h);
  }

  // Crisp diagonal sky Fresnel sheen across glass
  const sheen = dCtx.createLinearGradient(x, y, x + w, y + h);
  sheen.addColorStop(0, 'rgba(190, 230, 255, 0.22)');
  sheen.addColorStop(0.42, 'rgba(190, 230, 255, 0.04)');
  sheen.addColorStop(0.46, 'rgba(255, 255, 255, 0.12)');
  sheen.addColorStop(0.54, 'rgba(255, 255, 255, 0.0)');
  sheen.addColorStop(1, 'rgba(0, 0, 0, 0.14)');
  dCtx.fillStyle = sheen;
  dCtx.fillRect(x, y, w, h);

  // Deep top lintel shadow inside the glass recess
  const topAO = dCtx.createLinearGradient(x, y, x, y + Math.min(14, h * 0.28));
  topAO.addColorStop(0, 'rgba(4, 8, 14, 0.62)');
  topAO.addColorStop(1, 'rgba(4, 8, 14, 0)');
  dCtx.fillStyle = topAO;
  dCtx.fillRect(x, y, w, Math.min(14, h * 0.28));

  // Interior mullions / window sash dividers
  const cols = opts.mullionCols ?? 2;
  const rows = opts.mullionRows ?? 1;
  dCtx.fillStyle = opts.frameColor;
  for (let c = 1; c < cols; c++) {
    const mx = Math.round(x + (w * c) / cols) - 1;
    dCtx.fillRect(mx, y, 2, h);
  }
  for (let r = 1; r < rows; r++) {
    const my = Math.round(y + (h * r) / rows) - 1;
    dCtx.fillRect(x, my, w, 2);
  }
  dCtx.restore();

  // Protruding bottom sill ledge + cast shadow beneath sill
  if (opts.sillColor) {
    dCtx.fillStyle = opts.sillColor;
    dCtx.fillRect(x - 4, y + h, w + 8, 5);
    dCtx.fillStyle = 'rgba(0, 0, 0, 0.24)';
    dCtx.fillRect(x - 3, y + h + 5, w + 6, 4);
  }

  // Mirror-smooth glass roughness vs matte frame/wall
  rCtx.fillStyle = 'rgb(18,18,18)';
  rCtx.fillRect(x + 1, y + 1, Math.max(1, w - 2), Math.max(1, h - 2));
  rCtx.fillStyle = 'rgb(115,115,115)';
  for (let c = 1; c < cols; c++) {
    rCtx.fillRect(Math.round(x + (w * c) / cols) - 1, y, 2, h);
  }

  // Nighttime interior room illumination with natural warm/cool variety & partial blind masking
  if (isLit) {
    const temp = hash2(seed * 37.1, y * 0.11);
    const colTop =
      temp < 0.35
        ? '#ffe5b0'
        : temp < 0.65
          ? '#ffcf94'
          : temp < 0.85
            ? '#fff2d6'
            : '#cdeeff';
    const colBot = temp < 0.85 ? '#6e4e34' : '#3a5970';
    const eGrad = eCtx.createLinearGradient(x, y, x, y + h);
    eGrad.addColorStop(0, colTop);
    eGrad.addColorStop(0.58, colTop);
    eGrad.addColorStop(1, colBot);
    eCtx.fillStyle = eGrad;
    eCtx.fillRect(x + 2, y + 2, Math.max(1, w - 4), Math.max(1, h - 4));

    // Mask mullions & blinds out of emissive so lit rooms have crisp silhouettes!
    eCtx.fillStyle = '#000000';
    for (let c = 1; c < cols; c++) {
      eCtx.fillRect(Math.round(x + (w * c) / cols) - 1, y, 2, h);
    }
    for (let r = 1; r < rows; r++) {
      eCtx.fillRect(x, Math.round(y + (h * r) / rows) - 1, w, 2);
    }
    if (opts.blinds !== false && blindStyle < 0.45) {
      eCtx.fillStyle = 'rgba(0, 0, 0, 0.55)';
      eCtx.fillRect(x, y, w, h * (0.25 + blindStyle * 0.7));
    }
  }

  // Recess window depth in height map so mullions & frames catch sharp directional sunlight
  const hx0 = Math.max(0, Math.floor(x * hScale));
  const hx1 = Math.min(hSize, Math.ceil((x + w) * hScale));
  const hy0 = Math.max(0, Math.floor(y * hScale));
  const hy1 = Math.min(hSize, Math.ceil((y + h) * hScale));
  for (let py = hy0; py < hy1; py++) {
    const rowOff = py * hSize;
    for (let px = hx0; px < hx1; px++) {
      height[rowOff + px] = 0.22;
    }
  }
}

/**
 * High-resolution 1024x1024 architectural PBR facade generator with separate diffuse,
 * roughness (mirror glass vs brushed aluminum mullions vs matte troweled stucco/brick),
 * 512x512 baked normal depth, and varied warm/cool night-lit room interiors!
 */
export function createBuildingFacadePbr(
  baseHex: number,
  style: 'skyscraper' | 'art-deco' | 'neon-club' | 'warehouse-mural' | 'mediterranean' | 'resort-tower',
  repeatX = 1,
  repeatY = 1,
): PbrTextureSet {
  const size = 1024;
  const hSize = 512;

  const dCanvas = document.createElement('canvas');
  dCanvas.width = size;
  dCanvas.height = size;
  const dCtx = dCanvas.getContext('2d')!;

  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d')!;

  const eCanvas = document.createElement('canvas');
  eCanvas.width = size;
  eCanvas.height = size;
  const eCtx = eCanvas.getContext('2d')!;

  const height = new Float32Array(hSize * hSize);
  height.fill(0.78);

  const baseColor = new THREE.Color(baseHex);
  dCtx.fillStyle = `#${baseColor.getHexString()}`;
  dCtx.fillRect(0, 0, size, size);

  // Default matte roughness for concrete/stucco, black for unlit emissive
  rCtx.fillStyle = style === 'skyscraper' ? 'rgb(138,138,138)' : 'rgb(216,216,216)';
  rCtx.fillRect(0, 0, size, size);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, size, size);

  if (style === 'skyscraper') {
    // Authentic Miami/Brickell glass curtain wall: 8 floors x 8 bays per tile (~3.8m floor, ~2.0m bay)
    const floorH = 128;
    const bayW = 128;
    const hScale = hSize / size;

    // Subtle vertical metallic cladding grain
    overlayStuccoGrain(dCtx, size, 0.3);

    for (let fy = 0; fy < size; fy += floorH) {
      // Spandrel structural floor slab panel (brushed anodized aluminum + dark shadow-box glass)
      const spGrad = dCtx.createLinearGradient(0, fy, 0, fy + 30);
      spGrad.addColorStop(0, 'rgba(200, 218, 234, 0.34)');
      spGrad.addColorStop(0.25, 'rgba(95, 118, 138, 0.45)');
      spGrad.addColorStop(0.85, 'rgba(42, 58, 76, 0.65)');
      spGrad.addColorStop(1, 'rgba(18, 28, 40, 0.8)');
      dCtx.fillStyle = spGrad;
      dCtx.fillRect(0, fy, size, 30);
      rCtx.fillStyle = 'rgb(112,112,112)';
      rCtx.fillRect(0, fy, size, 30);

      // Raised horizontal transom in height map
      const hy0 = Math.floor(fy * hScale);
      const hy1 = Math.min(hSize, Math.ceil((fy + 30) * hScale));
      for (let py = hy0; py < hy1; py++) {
        for (let px = 0; px < hSize; px++) height[py * hSize + px] = 0.94;
      }

      // Per-floor tenant lighting coherence (some office floors mostly lit, others quiet)
      const floorActivity = hash2(fy * 0.017, baseHex * 0.0001);
      const floorLitChance = floorActivity < 0.35 ? 0.68 : floorActivity < 0.7 ? 0.32 : 0.14;

      for (let fx = 0; fx < size; fx += bayW) {
        const seed = hash2(fx * 0.071 + baseHex * 0.0003, fy * 0.093);
        drawDetailedWindow(dCtx, rCtx, eCtx, height, hSize, size, fx + 8, fy + 34, bayW - 16, floorH - 40, seed, {
          litChance: floorLitChance,
          frameColor: '#253344',
          mullionCols: 2,
          mullionRows: 1,
          skyTintTop: '#3a6688',
          skyTintBot: '#12263a',
        });

        // Crisp vertical extruded aluminum curtain-wall mullion fin
        dCtx.fillStyle = 'rgba(185, 204, 222, 0.42)';
        dCtx.fillRect(fx, fy, 5, floorH);
        dCtx.fillStyle = 'rgba(16, 24, 34, 0.55)';
        dCtx.fillRect(fx + 5, fy, 3, floorH);
        rCtx.fillStyle = 'rgb(96,96,96)';
        rCtx.fillRect(fx, fy, 8, floorH);
      }
    }
  } else if (style === 'art-deco') {
    // Classic South Beach Miami Art Deco: troweled pastel stucco, cream fluted stringcourses, recessed hotel windows
    overlayStuccoGrain(dCtx, size, 0.95);
    const floorH = 256; // 4 stories per 14.4m tile (~3.6m per story)
    const bayW = 170; // 6 crisp hotel window bays across 16m
    const hScale = hSize / size;

    // Subtle vertical rain-wash weathering gradient per story
    for (let fy = 0; fy < size; fy += floorH) {
      // Cream Art Deco stepped stringcourse + eyebrow shadow band
      dCtx.fillStyle = 'rgba(255, 252, 246, 0.78)';
      dCtx.fillRect(0, fy, size, 16);
      dCtx.fillStyle = 'rgba(225, 218, 206, 0.7)';
      dCtx.fillRect(0, fy + 16, size, 6);
      const aoGrad = dCtx.createLinearGradient(0, fy + 22, 0, fy + 44);
      aoGrad.addColorStop(0, 'rgba(20, 18, 28, 0.24)');
      aoGrad.addColorStop(1, 'rgba(20, 18, 28, 0)');
      dCtx.fillStyle = aoGrad;
      dCtx.fillRect(0, fy + 22, size, 22);

      // Raised horizontal concrete band in height map
      const hy0 = Math.floor(fy * hScale);
      const hy1 = Math.min(hSize, Math.ceil((fy + 22) * hScale));
      for (let py = hy0; py < hy1; py++) {
        for (let px = 0; px < hSize; px++) height[py * hSize + px] = 0.96;
      }

      // Vertical fluted Deco pilasters between bays
      for (let col = 0; col < 6; col++) {
        const px = Math.round(col * bayW);
        dCtx.fillStyle = 'rgba(255, 255, 255, 0.24)';
        dCtx.fillRect(px + 2, fy + 22, 10, floorH - 22);
        dCtx.fillStyle = 'rgba(0, 0, 0, 0.11)';
        dCtx.fillRect(px + 12, fy + 22, 4, floorH - 22);

        const wx = px + 34;
        const wy = fy + 56;
        const ww = 104;
        const wh = 138;
        const seed = hash2(col * 13.7 + baseHex * 0.0002, fy * 0.031);

        // Cream Art Deco window eyebrow hood above each window
        dCtx.fillStyle = 'rgba(255, 251, 245, 0.85)';
        dCtx.fillRect(wx - 10, wy - 14, ww + 20, 9);
        dCtx.fillStyle = 'rgba(0, 0, 0, 0.24)';
        dCtx.fillRect(wx - 8, wy - 5, ww + 16, 6);

        drawDetailedWindow(dCtx, rCtx, eCtx, height, hSize, size, wx, wy, ww, wh, seed, {
          litChance: 0.48,
          frameColor: '#f3eee6',
          sillColor: '#efe9df',
          mullionCols: 2,
          mullionRows: 2,
          skyTintTop: '#3b6482',
          skyTintBot: '#192b3d',
        });
      }
    }
  } else if (style === 'warehouse-mural') {
    // Authentic Wynwood Arts District: textured running-bond brick wall with curated pop-art mural OVER brick mortar!
    const muralPalettes = [
      ['#e03e7d', '#1fb6cc', '#e8b948', '#222038', '#f2ece1'],
      ['#d95f30', '#18a3a6', '#e6c95a', '#261e36', '#efe8dc'],
      ['#7e4ec4', '#d94c93', '#1cc4ad', '#1d2236', '#f0ebe3'],
      ['#d6455d', '#e0a92b', '#3373d6', '#1c2030', '#ede8df'],
    ];
    const pal = muralPalettes[baseHex % muralPalettes.length];

    // 1. Paint bold curated mural composition first
    dCtx.fillStyle = pal[3];
    dCtx.fillRect(0, 0, size, size);

    // Lower painted brick wainscoting band + diagonal mural shapes + Miami sun motif
    dCtx.fillStyle = pal[4];
    dCtx.fillRect(0, size * 0.74, size, size * 0.26);

    dCtx.fillStyle = pal[0];
    dCtx.beginPath();
    dCtx.moveTo(0, size * 0.28);
    dCtx.lineTo(size * 0.62, size * 0.14);
    dCtx.lineTo(size, size * 0.46);
    dCtx.lineTo(size * 0.28, size * 0.74);
    dCtx.closePath();
    dCtx.fill();

    dCtx.fillStyle = pal[1];
    dCtx.beginPath();
    dCtx.arc(size * 0.73, size * 0.42, size * 0.2, 0, Math.PI * 2);
    dCtx.fill();

    // Stylized geometric horizon stripes & waves
    dCtx.fillStyle = pal[2];
    for (let s = 0; s < 5; s++) {
      dCtx.fillRect(64 + s * 38, size * 0.56 + s * 22, size * 0.46, 16);
    }

    // 2. Overlay authentic running-bond brick courses & weathered mortar joints right over the paint!
    const brickH = 24;
    const brickW = 64;
    const hScale = hSize / size;
    dCtx.strokeStyle = 'rgba(15, 16, 22, 0.34)';
    dCtx.lineWidth = 3;
    for (let row = 0; row < size / brickH; row++) {
      const y = row * brickH;
      dCtx.beginPath();
      dCtx.moveTo(0, y);
      dCtx.lineTo(size, y);
      dCtx.stroke();

      const shift = (row & 1) * (brickW * 0.5);
      for (let x = shift; x < size; x += brickW) {
        dCtx.beginPath();
        dCtx.moveTo(x, y);
        dCtx.lineTo(x, y + brickH);
        dCtx.stroke();
        // Subtle per-brick tone variation
        const bVar = (hash2(x * 0.13, row * 3.7) - 0.5) * 0.12;
        dCtx.fillStyle = bVar > 0 ? `rgba(255,255,255,${bVar})` : `rgba(0,0,0,${-bVar})`;
        dCtx.fillRect(x + 2, y + 2, brickW - 4, brickH - 4);
      }

      // Mortar groove in height map
      const hy = Math.min(hSize - 1, Math.floor(y * hScale));
      for (let px = 0; px < hSize; px++) height[hy * hSize + px] = 0.35;
    }
    overlayStuccoGrain(dCtx, size, 0.9);

    // 3. Exposed structural concrete pilasters & upper steel clerestory gallery windows
    dCtx.fillStyle = '#c8c4bc';
    dCtx.fillRect(0, 0, 28, size);
    dCtx.fillRect(size - 28, 0, 28, size);
    dCtx.fillRect(0, 0, size, 28);
    dCtx.fillStyle = 'rgba(0,0,0,0.22)';
    dCtx.fillRect(28, 0, 10, size);
    dCtx.fillRect(0, 28, size, 12);

    for (let col = 0; col < 5; col++) {
      const wx = 68 + col * 184;
      const seed = hash2(col * 7.3, baseHex * 0.001);
      drawDetailedWindow(dCtx, rCtx, eCtx, height, hSize, size, wx, 52, 136, 94, seed, {
        litChance: 0.72,
        frameColor: '#252a33',
        sillColor: '#b7b3ab',
        mullionCols: 3,
        mullionRows: 2,
        blinds: false,
      });
    }
  } else if (style === 'mediterranean') {
    // Authentic Coral Heights / Coral Gables Spanish Revival: mottled warm stucco, stone moldings, arched windows & wrought iron
    overlayStuccoGrain(dCtx, size, 1.0);
    const floorH = 341; // ~3 stories per 11m tile (~3.6m per story)
    const bayW = 256; // 4 generous Mediterranean bays per 16m
    const hScale = hSize / size;

    // Subtle warm terracotta/ochre plaster mottling
    for (let p = 0; p < 36; p++) {
      const mx = hash2(p, 1.3) * size;
      const my = hash2(p, 5.7) * size;
      const mr = 80 + hash2(p, 9.1) * 140;
      const mGrad = dCtx.createRadialGradient(mx, my, 8, mx, my, mr);
      mGrad.addColorStop(0, p % 2 === 0 ? 'rgba(255, 240, 215, 0.09)' : 'rgba(130, 82, 48, 0.08)');
      mGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      dCtx.fillStyle = mGrad;
      dCtx.fillRect(mx - mr, my - mr, mr * 2, mr * 2);
    }

    for (let row = 0; row < 3; row++) {
      const fy = Math.round(row * floorH);
      // Carved coral-limestone stringcourse molding + underside shadow
      dCtx.fillStyle = '#efe3ce';
      dCtx.fillRect(0, fy, size, 18);
      dCtx.fillStyle = '#d4c3a7';
      dCtx.fillRect(0, fy + 18, size, 6);
      const ao = dCtx.createLinearGradient(0, fy + 24, 0, fy + 48);
      ao.addColorStop(0, 'rgba(42, 26, 14, 0.28)');
      ao.addColorStop(1, 'rgba(42, 26, 14, 0)');
      dCtx.fillStyle = ao;
      dCtx.fillRect(0, fy + 24, size, 24);

      const hy0 = Math.floor(fy * hScale);
      const hy1 = Math.min(hSize, Math.ceil((fy + 22) * hScale));
      for (let py = hy0; py < hy1; py++) {
        for (let px = 0; px < hSize; px++) height[py * hSize + px] = 0.95;
      }

      for (let col = 0; col < 4; col++) {
        const wx = col * bayW + 66;
        const wy = fy + 68;
        const ww = 124;
        const wh = 192;
        const seed = hash2(col * 11.3 + baseHex * 0.0002, row * 7.9);

        // Cream limestone arch keystone surround
        dCtx.fillStyle = '#f2e6d0';
        dCtx.fillRect(wx - 12, wy + 56, ww + 24, wh - 46);
        dCtx.beginPath();
        dCtx.arc(wx + ww * 0.5, wy + 62, ww * 0.5 + 12, Math.PI, 0);
        dCtx.fill();

        drawDetailedWindow(dCtx, rCtx, eCtx, height, hSize, size, wx, wy, ww, wh, seed, {
          litChance: 0.45,
          frameColor: '#4c3422',
          sillColor: '#e5d4b8',
          mullionCols: 2,
          mullionRows: 3,
          arched: true,
          skyTintTop: '#31526d',
          skyTintBot: '#182534',
        });

        // Ornate dark wrought-iron Juliet balcony balustrade across lower third + cast shadow
        const railY = wy + wh - 66;
        dCtx.fillStyle = 'rgba(20, 14, 10, 0.25)';
        dCtx.fillRect(wx - 14, railY + 6, ww + 28, 66);
        dCtx.fillStyle = '#1b1f27';
        dCtx.fillRect(wx - 16, railY, ww + 32, 6);
        dCtx.fillRect(wx - 16, wy + wh - 4, ww + 32, 5);
        for (let bx = wx - 12; bx <= wx + ww + 12; bx += 14) {
          dCtx.fillRect(bx, railY, 4, 66);
        }
        rCtx.fillStyle = 'rgb(110,110,110)';
        rCtx.fillRect(wx - 16, railY, ww + 32, 6);
      }
    }
  } else if (style === 'resort-tower') {
    // Sleek North Beach / Sunny Isles oceanfront luxury condo: bright white concrete slabs + deep shadow + panoramic glass
    overlayStuccoGrain(dCtx, size, 0.45);
    const floorH = 170; // 6 luxury condo stories per 22m tile (~3.65m per story)
    const bayW = 256;
    const hScale = hSize / size;

    for (let row = 0; row < 6; row++) {
      const fy = Math.round(row * floorH);

      // Crisp architectural white concrete balcony fascia + underside shadow AO
      dCtx.fillStyle = '#f2f5f9';
      dCtx.fillRect(0, fy, size, 28);
      dCtx.fillStyle = '#d3dce6';
      dCtx.fillRect(0, fy + 28, size, 6);
      const underShadow = dCtx.createLinearGradient(0, fy + 34, 0, fy + 76);
      underShadow.addColorStop(0, 'rgba(12, 22, 34, 0.48)');
      underShadow.addColorStop(1, 'rgba(12, 22, 34, 0)');
      dCtx.fillStyle = underShadow;
      dCtx.fillRect(0, fy + 34, size, 42);
      rCtx.fillStyle = 'rgb(185,185,185)';
      rCtx.fillRect(0, fy, size, 34);

      const hy0 = Math.floor(fy * hScale);
      const hy1 = Math.min(hSize, Math.ceil((fy + 30) * hScale));
      for (let py = hy0; py < hy1; py++) {
        for (let px = 0; px < hSize; px++) height[py * hSize + px] = 0.96;
      }

      for (let col = 0; col < 4; col++) {
        const bx = col * bayW;
        const seed = hash2(col * 19.3 + baseHex * 0.0001, row * 11.7);

        // White vertical apartment divider shear wall
        dCtx.fillStyle = '#eaedf2';
        dCtx.fillRect(bx, fy + 34, 18, floorH - 34);
        dCtx.fillStyle = 'rgba(0,0,0,0.22)';
        dCtx.fillRect(bx + 18, fy + 34, 6, floorH - 34);

        // Floor-to-ceiling sliding glass balcony doors
        drawDetailedWindow(
          dCtx,
          rCtx,
          eCtx,
          height,
          hSize,
          size,
          bx + 24,
          fy + 36,
          bayW - 30,
          floorH - 40,
          seed,
          {
            litChance: 0.42,
            frameColor: '#2c3948',
            mullionCols: 3,
            mullionRows: 1,
            skyTintTop: '#4e8ca8',
            skyTintBot: '#1b475c',
          },
        );

        // Translucent coastal-aqua tempered glass guardrail across bottom 35% of balcony opening
        const railTop = fy + floorH - 52;
        dCtx.fillStyle = 'rgba(125, 208, 226, 0.24)';
        dCtx.fillRect(bx + 24, railTop, bayW - 30, 48);
        dCtx.fillStyle = 'rgba(235, 245, 255, 0.75)';
        dCtx.fillRect(bx + 24, railTop, bayW - 30, 4);
      }
    }
  } else {
    // Sleek Midtown Miami / Design District architectural club & lounge: dark charcoal fluted concrete + warm smoked glazing
    overlayStuccoGrain(dCtx, size, 0.85);
    const floorH = 256;
    const hScale = hSize / size;

    // Subtle dark architectural concrete panel joints & vertical fluting
    for (let x = 0; x < size; x += 64) {
      dCtx.fillStyle = 'rgba(255, 255, 255, 0.04)';
      dCtx.fillRect(x, 0, 3, size);
      dCtx.fillStyle = 'rgba(0, 0, 0, 0.28)';
      dCtx.fillRect(x + 3, 0, 3, size);
    }

    for (let row = 0; row < 4; row++) {
      const fy = row * floorH;
      // Brushed dark bronze horizontal fascia band
      dCtx.fillStyle = '#2d2838';
      dCtx.fillRect(0, fy, size, 24);
      dCtx.fillStyle = 'rgba(255,255,255,0.08)';
      dCtx.fillRect(0, fy, size, 4);
      rCtx.fillStyle = 'rgb(108,108,108)';
      rCtx.fillRect(0, fy, size, 24);

      const hy0 = Math.floor(fy * hScale);
      const hy1 = Math.min(hSize, Math.ceil((fy + 24) * hScale));
      for (let py = hy0; py < hy1; py++) {
        for (let px = 0; px < hSize; px++) height[py * hSize + px] = 0.94;
      }

      // Recessed smoked-glass lounge bays with vertical acoustic bronze louvers
      for (let col = 0; col < 4; col++) {
        const wx = col * 256 + 24;
        const wy = fy + 56;
        const ww = 208;
        const wh = 148;
        const seed = hash2(col * 17.1 + baseHex * 0.0005, row * 23.3);
        drawDetailedWindow(dCtx, rCtx, eCtx, height, hSize, size, wx, wy, ww, wh, seed, {
          litChance: 0.65,
          frameColor: '#1a1926',
          sillColor: '#353145',
          mullionCols: 3,
          mullionRows: 1,
          skyTintTop: '#242942',
          skyTintBot: '#101222',
        });

        // Tasteful thin architectural LED covelight strip tucked under top lintel (not giant candy blocks!)
        const accentHex = (row + col) % 2 === 0 ? '#ff5ca8' : '#3ee6ff';
        eCtx.fillStyle = accentHex;
        eCtx.fillRect(wx + 6, wy + 2, ww - 12, 5);
      }
    }
  }

  // Add subtle architectural stucco/concrete micro-noise to normal height map
  for (let i = 0; i < height.length; i++) {
    const x = i % hSize;
    const y = (i / hSize) | 0;
    height[i] += (hash2(x, y) - 0.5) * 0.07;
  }

  const map = new THREE.CanvasTexture(dCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeatX, repeatY);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(repeatX, repeatY);

  const emissiveMap = new THREE.CanvasTexture(eCanvas);
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.repeat.set(repeatX, repeatY);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;

  const normalMap = heightToNormalTexture(height, hSize, 2.4, repeatX, repeatY);

  return { map, normalMap, roughnessMap, emissiveMap };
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
 * Fine-troweled coastal architectural stucco / limestone PBR texture for villas, parapets & trims.
 */
export function createStuccoPbr(baseHex = 0xf4efe6): PbrTextureSet {
  const size = 256;
  const dCanvas = document.createElement('canvas');
  dCanvas.width = size;
  dCanvas.height = size;
  const dCtx = dCanvas.getContext('2d')!;

  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d')!;

  const c = new THREE.Color(baseHex);
  const br = Math.round(c.r * 255);
  const bg = Math.round(c.g * 255);
  const bb = Math.round(c.b * 255);

  const height = new Float32Array(size * size);
  const dImg = dCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n1 = hash2(x, y);
      const n2 = hash2(Math.floor(x / 3), Math.floor(y / 3));
      const n3 = hash2(Math.floor(x / 10), Math.floor(y / 10));
      const v = n1 * 0.4 + n2 * 0.35 + n3 * 0.25;
      const delta = (v - 0.5) * 18;
      const idx = (y * size + x) * 4;
      dImg.data[idx] = clampByte(br + delta);
      dImg.data[idx + 1] = clampByte(bg + delta);
      dImg.data[idx + 2] = clampByte(bb + delta * 0.9);
      dImg.data[idx + 3] = 255;

      const rv = clampByte((0.8 + (n2 - 0.5) * 0.14) * 255);
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;
      height[y * size + x] = 0.6 + v * 0.4;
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

  const normalMap = heightToNormalTexture(height, size, 1.4, 1, 1);
  return { map, normalMap, roughnessMap };
}

/**
 * Ground-floor commercial retail / hotel lobby storefront PBR texture (1024x512, 16m wide x 4m tall).
 * Features stone kick-plate dado, dark anodized aluminum mullions, glass transom windows,
 * recessed double entry doors with chrome handles, and warm lived-in lobby/shop interiors!
 */
export function createStorefrontPbr(): PbrTextureSet {
  const w = 1024;
  const h = 512;
  const dCanvas = document.createElement('canvas');
  dCanvas.width = w;
  dCanvas.height = h;
  const dCtx = dCanvas.getContext('2d')!;

  const rCanvas = document.createElement('canvas');
  rCanvas.width = w;
  rCanvas.height = h;
  const rCtx = rCanvas.getContext('2d')!;

  const eCanvas = document.createElement('canvas');
  eCanvas.width = w;
  eCanvas.height = h;
  const eCtx = eCanvas.getContext('2d')!;

  // Dark stone/concrete base framing
  dCtx.fillStyle = '#333842';
  dCtx.fillRect(0, 0, w, h);
  rCtx.fillStyle = 'rgb(190,190,190)';
  rCtx.fillRect(0, 0, w, h);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, w, h);

  // Upper structural entablature lintel fascia (top 14%)
  dCtx.fillStyle = '#d8d4cc';
  dCtx.fillRect(0, 0, w, 68);
  dCtx.fillStyle = 'rgba(0,0,0,0.28)';
  dCtx.fillRect(0, 68, w, 12);

  // Lower stone kick-plate dado (bottom 15%)
  dCtx.fillStyle = '#565a62';
  dCtx.fillRect(0, h - 76, w, 76);
  dCtx.fillStyle = '#3e424a';
  dCtx.fillRect(0, h - 80, w, 6);
  overlayStuccoGrain(dCtx, h, 0.7);

  // 4 storefront bays across 16m (each bay ~4m wide): bay 1 & 3 are display glazing, bay 2 is double entry doors!
  const bayW = 256;
  for (let b = 0; b < 4; b++) {
    const bx = b * bayW;
    const isDoorBay = b === 1;

    // Structural stone pilaster between bays
    dCtx.fillStyle = '#cfc9be';
    dCtx.fillRect(bx, 68, 24, h - 68);
    dCtx.fillStyle = 'rgba(0,0,0,0.25)';
    dCtx.fillRect(bx + 24, 68, 6, h - 68);

    const gx = bx + 32;
    const gw = bayW - 40;
    const gy = 84;
    const gh = isDoorBay ? h - 92 : h - 168;

    // Dark anodized aluminum frame
    dCtx.fillStyle = '#1e242e';
    dCtx.fillRect(gx - 6, gy - 6, gw + 12, gh + 12);

    // Warm sunlit/nightlit retail or lobby interior behind glass
    const intGrad = dCtx.createLinearGradient(gx, gy, gx, gy + gh);
    intGrad.addColorStop(0, '#5d6b78');
    intGrad.addColorStop(0.28, '#384654');
    intGrad.addColorStop(0.7, '#222b36');
    intGrad.addColorStop(1, '#121820');
    dCtx.fillStyle = intGrad;
    dCtx.fillRect(gx, gy, gw, gh);

    // Subtle interior pendant lamp pools & back-wall shelving silhouette
    dCtx.fillStyle = 'rgba(255, 222, 168, 0.16)';
    dCtx.fillRect(gx + 10, gy + 12, gw - 20, gh * 0.34);
    dCtx.fillStyle = 'rgba(14, 18, 26, 0.38)';
    dCtx.fillRect(gx + 14, gy + gh * 0.62, gw - 28, gh * 0.34);

    // Glossy sky reflection diagonal
    const refl = dCtx.createLinearGradient(gx, gy, gx + gw, gy + gh);
    refl.addColorStop(0, 'rgba(180, 224, 250, 0.24)');
    refl.addColorStop(0.45, 'rgba(180, 224, 250, 0.04)');
    refl.addColorStop(0.5, 'rgba(255, 255, 255, 0.14)');
    refl.addColorStop(0.58, 'rgba(255, 255, 255, 0)');
    dCtx.fillStyle = refl;
    dCtx.fillRect(gx, gy, gw, gh);

    // Transom divider bar + vertical mullions (or double door center stile + stainless handles)
    dCtx.fillStyle = '#1a202a';
    dCtx.fillRect(gx, gy + 74, gw, 8);
    if (isDoorBay) {
      dCtx.fillRect(gx + gw * 0.5 - 5, gy + 74, 10, gh - 74);
      // Brushed stainless vertical door pull handles
      dCtx.fillStyle = '#d4dde8';
      dCtx.fillRect(gx + gw * 0.5 - 18, gy + 185, 5, 58);
      dCtx.fillRect(gx + gw * 0.5 + 13, gy + 185, 5, 58);
    } else {
      dCtx.fillRect(gx + gw * 0.5 - 3, gy, 6, gh);
    }

    // Mirror-smooth glass roughness
    rCtx.fillStyle = 'rgb(16,16,16)';
    rCtx.fillRect(gx, gy, gw, gh);

    // Warm inviting interior glow at dusk/night (masked by mullions & transom!)
    const eGrad = eCtx.createLinearGradient(gx, gy, gx, gy + gh);
    eGrad.addColorStop(0, '#ffe3b0');
    eGrad.addColorStop(0.55, '#e8b97a');
    eGrad.addColorStop(1, '#5c4228');
    eCtx.fillStyle = eGrad;
    eCtx.fillRect(gx + 4, gy + 4, gw - 8, gh - 8);
    eCtx.fillStyle = '#000000';
    eCtx.fillRect(gx, gy + 74, gw, 8);
    eCtx.fillRect(gx + gw * 0.5 - 4, gy, 8, gh);
  }

  const map = new THREE.CanvasTexture(dCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.ClampToEdgeWrapping;

  const emissiveMap = new THREE.CanvasTexture(eCanvas);
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.ClampToEdgeWrapping;
  emissiveMap.colorSpace = THREE.SRGBColorSpace;

  // Lightweight normal map from height (pillared storefront depth)
  const hSize = 256;
  const height = new Float32Array(hSize * hSize);
  height.fill(0.3);
  for (let y = 0; y < hSize; y++) {
    const isTop = y < 34;
    const isBot = y > hSize - 38;
    for (let x = 0; x < hSize; x++) {
      const isPilaster = x % 64 < 8;
      height[y * hSize + x] = isTop || isBot || isPilaster ? 0.92 : 0.22;
    }
  }
  const normalMap = heightToNormalTexture(height, hSize, 2.2, 1, 1);

  return { map, normalMap, roughnessMap, emissiveMap };
}

/**
 * High-resolution 512x1024 botanical pinnate Miami palm frond alpha-cutout texture:
 * 46 pairs of dense overlapping tapering leaflets with natural midrib veins, sunlit olive-emerald
 * variation, and subtle weathered straw tips (zero spiky cartoon stick-legs!).
 */
export function createPalmFrondTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  // Tapering central woody rachis petiole (thicker at base, needle-fine at tip)
  const stemGrad = ctx.createLinearGradient(0, h, 0, 0);
  stemGrad.addColorStop(0, '#5a6330');
  stemGrad.addColorStop(0.35, '#4c6d32');
  stemGrad.addColorStop(1, '#3e692c');
  ctx.fillStyle = stemGrad;
  ctx.beginPath();
  ctx.moveTo(w * 0.5 - 10, h);
  ctx.lineTo(w * 0.5 + 10, h);
  ctx.lineTo(w * 0.5 + 2.5, 22);
  ctx.lineTo(w * 0.5 - 2.5, 22);
  ctx.closePath();
  ctx.fill();

  // 46 dense pairs of lush arching palm leaflets with double-pass depth (dark under-leaflets + sunlit top leaflets)
  const pairs = 46;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < pairs; i++) {
      const t = i / (pairs - 1); // 0 = base near crown, 1 = tip
      const y = h - 38 - t * (h - 72);
      const envelope = Math.sin(Math.pow(t, 0.62) * Math.PI);
      const len = (36 + envelope * 212) * (pass === 0 ? 0.94 : 1.0);
      const thickness = (11 + envelope * 8.5) * (pass === 0 ? 1.05 : 0.88);

      for (const side of [-1, 1]) {
        const j = hash2(i * 3 + pass * 71, side + 4);
        const shade = Math.round((j - 0.5) * 26) + (pass === 0 ? -18 : 10);
        const dryTip = j > 0.86 ? 24 : 0;
        const r = Math.max(18, Math.min(185, 42 + Math.round(t * 24) + Math.round(shade * 0.4) + dryTip));
        const g = Math.max(36, Math.min(180, 88 + Math.round(t * 30) + shade + Math.round(dryTip * 0.5)));
        const b = Math.max(16, Math.min(110, 32 + Math.round(t * 10) + Math.round(shade * 0.25)));
        ctx.fillStyle = `rgb(${r},${g},${b})`;

        const droop = (1 - t) * 44 + (pass === 0 ? 16 : -6) + (j - 0.5) * 18;
        const sweep = -28 - t * 48;
        const midX = w * 0.5 + side * len * 0.56;
        const midY = y + sweep * 0.48 + droop * 0.28;
        const tipX = w * 0.5 + side * len;
        const tipY = y + sweep + droop;

        ctx.beginPath();
        ctx.moveTo(w * 0.5 + side * 2, y);
        ctx.quadraticCurveTo(midX, midY - thickness * 0.58, tipX, tipY);
        ctx.quadraticCurveTo(midX, midY + thickness * 0.62, w * 0.5 + side * 2, y + thickness * 0.42);
        ctx.closePath();
        ctx.fill();
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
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
 * Rich, natural Miami St. Augustine park turf PBR texture set:
 * deep subtropical olive-emerald tones with organic multi-octave soil/clover mottling,
 * fine grass-blade height normal map, and matte botanical roughness (zero flat neon green or repetitive grid!).
 */
export function createParkGrassPbr(repeatX = 1, repeatY = 1): PbrTextureSet {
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

  // Tileable value-noise helper (exact periodic wrap across `period` cells)
  const tileNoise = (x: number, y: number, period: number) => {
    const gx = (x / size) * period;
    const gy = (y / size) * period;
    const ix = Math.floor(gx);
    const iy = Math.floor(gy);
    const fx = gx - ix;
    const fy = gy - iy;
    const u = fx * fx * (3 - 2 * fx);
    const v = fy * fy * (3 - 2 * fy);
    const h00 = hash2(ix % period, iy % period);
    const h10 = hash2((ix + 1) % period, iy % period);
    const h01 = hash2(ix % period, (iy + 1) % period);
    const h11 = hash2((ix + 1) % period, (iy + 1) % period);
    return (h00 * (1 - u) + h10 * u) * (1 - v) + (h01 * (1 - u) + h11 * u) * v;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nMacro = tileNoise(x, y, 4) * 0.55 + tileNoise(x, y, 8) * 0.45;
      const nMed = tileNoise(x, y, 16) * 0.6 + tileNoise(x, y, 32) * 0.4;
      const blade = hash2(x, y) * 0.58 + hash2(Math.floor(x / 2), Math.floor(y / 2)) * 0.42;
      const dryBlade = hash2(x * 1.9 + 11, y * 1.9 + 23) > 0.91 ? 1 : 0;
      const cloverDark = nMed < 0.34 ? -12 : 0;

      // Deep realistic subtropical turf palette (rich olive-emerald, never washed-out pastel lime!)
      const r = 42 + nMacro * 24 + nMed * 12 + blade * 16 + dryBlade * 34 + cloverDark * 0.5;
      const g = 74 + nMacro * 28 + nMed * 16 + blade * 24 + dryBlade * 24 + cloverDark;
      const b = 30 + nMacro * 10 + nMed * 8 + blade * 10 + dryBlade * 8 + cloverDark * 0.4;

      const idx = (y * size + x) * 4;
      dImg.data[idx] = Math.min(255, Math.max(0, Math.round(r)));
      dImg.data[idx + 1] = Math.min(255, Math.max(0, Math.round(g)));
      dImg.data[idx + 2] = Math.min(255, Math.max(0, Math.round(b)));
      dImg.data[idx + 3] = 255;

      const rough = Math.round((0.86 + (1 - blade) * 0.12) * 255);
      rImg.data[idx] = rough;
      rImg.data[idx + 1] = rough;
      rImg.data[idx + 2] = rough;
      rImg.data[idx + 3] = 255;

      height[y * size + x] = blade * 0.72 + nMed * 0.28;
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

  const normalMap = heightToNormalTexture(height, size, 2.8, repeatX, repeatY);
  return { map, normalMap, roughnessMap };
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
 * High-detail alpha-cutout botanical leaf-sprig & blossom-cluster card texture (512px)
 * for realistic multi-layered tree canopies, Royal Poinciana blossoms, bougainvillea shrubs & tropical ferns!
 */
export function createLeafClusterTexture(
  variant: 'oak' | 'poinciana' | 'bougainvillea' | 'hibiscus' | 'fern',
): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const cx = size * 0.5;
  const cy = size * 0.5;

  // Deterministic pseudo-random helper
  let s =
    variant === 'oak'
      ? 101
      : variant === 'poinciana'
        ? 209
        : variant === 'bougainvillea'
          ? 317
          : variant === 'hibiscus'
            ? 421
            : 533;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };

  if (variant === 'fern') {
    // Arching tropical sword-fern / palmetto frond cluster springing from bottom center
    const fronds = 9;
    for (let f = 0; f < fronds; f++) {
      const ang = -Math.PI * 0.88 + (f / (fronds - 1)) * Math.PI * 0.76 + (rnd() - 0.5) * 0.08;
      const len = 185 + rnd() * 65;
      const ex = cx + Math.cos(ang) * len;
      const ey = size * 0.9 + Math.sin(ang) * len;

      // Woody green central stem
      ctx.strokeStyle = '#2d5724';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(cx, size * 0.92);
      ctx.lineTo(ex, ey);
      ctx.stroke();

      // Paired serrated fern leaflets along stem
      const pairs = 18;
      for (let p = 2; p < pairs; p++) {
        const t = p / pairs;
        const px = cx + (ex - cx) * t;
        const py = size * 0.92 + (ey - size * 0.92) * t;
        const leafLen = Math.sin(t * Math.PI) * 44 + 8;
        const shade = Math.round(t * 28);
        for (const side of [-1, 1]) {
          const la = ang + side * 1.08;
          ctx.fillStyle = `rgb(${44 + shade}, ${96 + shade * 1.4}, ${36 + Math.round(shade * 0.5)})`;
          ctx.beginPath();
          ctx.ellipse(
            px + Math.cos(la) * leafLen * 0.5,
            py + Math.sin(la) * leafLen * 0.5,
            leafLen * 0.54,
            6.5,
            la,
            0,
            Math.PI * 2,
          );
          ctx.fill();
        }
      }
    }
  } else {
    // Woody interior twigs radiating from cluster center
    ctx.strokeStyle = '#3d2d21';
    ctx.lineWidth = 6;
    const twigs = 7;
    for (let t = 0; t < twigs; t++) {
      const a = (t / twigs) * Math.PI * 2 + rnd() * 0.4;
      const len = 135 + rnd() * 55;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
      ctx.stroke();
    }

    // Dense multi-layered organic botanical foliage spray (320+ fine leaves with shaded core -> sunlit crown!)
    const leafCount = variant === 'poinciana' ? 320 : 280;
    for (let i = 0; i < leafCount; i++) {
      const a = rnd() * Math.PI * 2;
      const dist = Math.pow(rnd(), 0.56) * 208;
      const lx = cx + Math.cos(a) * dist;
      const ly = cy + Math.sin(a) * dist;
      const orient = a + (rnd() - 0.5) * 1.4;
      const radial = dist / 208; // 0 = shadowed core, 1 = sunlit outer rim

      const lw = variant === 'poinciana' ? 11 + rnd() * 9 : 16 + rnd() * 14;
      const lh = variant === 'poinciana' ? 4.5 + rnd() * 3.5 : 8 + rnd() * 6;

      // Natural deep subtropical Live Oak / Poinciana emerald-olive (muted, realistic, never neon!)
      const r = Math.round(20 + radial * 30 + rnd() * 14);
      const g = Math.round(44 + radial * 48 + rnd() * 18);
      const b = Math.round(18 + radial * 18 + rnd() * 10);
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.beginPath();
      ctx.ellipse(lx, ly, lw, lh, orient, 0, Math.PI * 2);
      ctx.fill();

      if (radial > 0.45 && i % 4 === 0) {
        ctx.strokeStyle = `rgba(${Math.min(255, r + 22)},${Math.min(255, g + 28)},${Math.min(255, b + 14)},0.42)`;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(lx - Math.cos(orient) * lw * 0.7, ly - Math.sin(orient) * lw * 0.7);
        ctx.lineTo(lx + Math.cos(orient) * lw * 0.7, ly + Math.sin(orient) * lw * 0.7);
        ctx.stroke();
      }
    }

    // Natural subtropical floral sprays blended organically into outer canopy (never cartoon orange blobs!)
    if (variant !== 'oak') {
      const bloomCount = variant === 'poinciana' ? 110 : 85;
      for (let i = 0; i < bloomCount; i++) {
        const a = rnd() * Math.PI * 2;
        const dist = (0.25 + Math.pow(rnd(), 0.72) * 0.75) * 194;
        const bx = cx + Math.cos(a) * dist;
        const by = cy + Math.sin(a) * dist;
        const petals = 4 + Math.floor(rnd() * 2);
        const pr = variant === 'poinciana' ? 7.5 + rnd() * 5.5 : 9 + rnd() * 6;
        for (let p = 0; p < petals; p++) {
          const pa = (p / petals) * Math.PI * 2 + rnd() * 0.4;
          const v = rnd();
          if (variant === 'poinciana') {
            ctx.fillStyle = `rgb(${Math.round(176 + v * 46)}, ${Math.round(46 + v * 36)}, ${Math.round(28 + v * 16)})`;
          } else if (variant === 'bougainvillea') {
            ctx.fillStyle = `rgb(${Math.round(166 + v * 48)}, ${Math.round(32 + v * 30)}, ${Math.round(92 + v * 38)})`;
          } else {
            ctx.fillStyle = `rgb(${Math.round(196 + v * 34)}, ${Math.round(126 + v * 46)}, ${Math.round(32 + v * 20)})`;
          }
          ctx.beginPath();
          ctx.ellipse(
            bx + Math.cos(pa) * pr * 0.55,
            by + Math.sin(pa) * pr * 0.55,
            pr * 0.65,
            pr * 0.42,
            pa,
            0,
            Math.PI * 2,
          );
          ctx.fill();
        }
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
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
