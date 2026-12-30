import * as THREE from 'three';

// ─── Pictures ────────────────────────────────────────────────────────────────

/** Pictures on the shared `wall_art.webp` sheet, left to right then down. */
const ART_COLUMNS = 4;
const ART_ROWS = 2;
export const ART_COUNT = ART_COLUMNS * ART_ROWS;

/** One painting from the shared sheet, facing +Z. Paintings are 4:3; other shapes crop rather than stretch. */
export function createPictureGeometry(width: number, height: number, index: number): THREE.PlaneGeometry {
  const geo = new THREE.PlaneGeometry(width, height);
  const cell = ((index % ART_COUNT) + ART_COUNT) % ART_COUNT;
  const col = cell % ART_COLUMNS;
  const row = Math.floor(cell / ART_COLUMNS);
  const aspect = width / height;
  const spanU = Math.min(1, aspect / (4 / 3)) * 0.985;
  const spanV = Math.min(1, 4 / 3 / aspect) * 0.985;
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    const u = 0.5 + (uv.getX(i) - 0.5) * spanU;
    const v = 0.5 + (uv.getY(i) - 0.5) * spanV;
    uv.setXY(i, (col + u) / ART_COLUMNS, 1 - (row + 1 - v) / ART_ROWS);
  }
  return geo;
}

// ─── Rugs ────────────────────────────────────────────────────────────────────

const RUG_PX_PER_METRE = 88;
const rugMaterials = new Map<string, THREE.MeshStandardMaterial>();

function mix(a: THREE.Color, b: THREE.Color, t: number): string {
  return `#${a.clone().lerp(b, t).getHexString()}`;
}

/** Woven rug: striped border, diamond field and centre medallion, in the two given colours. */
function createRugMaterial(width: number, depth: number, field: number, border: number): THREE.MeshStandardMaterial {
  const key = `${width}|${depth}|${field}|${border}`;
  const cached = rugMaterials.get(key);
  if (cached) return cached;

  const scale = Math.min(1, 1024 / (Math.max(width, depth) * RUG_PX_PER_METRE)) * RUG_PX_PER_METRE;
  const w = Math.round(width * scale);
  const h = Math.round(depth * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const main = new THREE.Color(field);
  const edge = new THREE.Color(border);
  const dark = new THREE.Color(field).multiplyScalar(0.45);

  ctx.fillStyle = mix(main, main, 0);
  ctx.fillRect(0, 0, w, h);

  // Nested borders
  const band = Math.min(w, h) * 0.035;
  const frame = (inset: number, thickness: number, colour: string): void => {
    ctx.strokeStyle = colour;
    ctx.lineWidth = thickness;
    ctx.strokeRect(inset, inset, w - inset * 2, h - inset * 2);
  };
  frame(band * 0.6, band * 1.2, mix(dark, main, 0.3));
  frame(band * 2.1, band * 1.7, mix(edge, main, 0.12));
  frame(band * 3.3, band * 0.35, mix(dark, main, 0.2));
  frame(band * 4.1, band * 0.3, mix(edge, main, 0.3));

  const diamond = (x: number, y: number, rx: number, ry: number, colour: string): void => {
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.moveTo(x, y - ry);
    ctx.lineTo(x + rx, y);
    ctx.lineTo(x, y + ry);
    ctx.lineTo(x - rx, y);
    ctx.fill();
  };
  // Motifs along the wide border
  const step = band * 1.9;
  for (const [length, across, horizontal] of [
    [w, h, true],
    [h, w, false],
  ] as const) {
    const count = Math.max(2, Math.round((length - band * 4.2) / step));
    for (let i = 0; i <= count; i++) {
      const along = band * 2.1 + (i / count) * (length - band * 4.2);
      for (const side of [band * 2.1, across - band * 2.1]) {
        diamond(horizontal ? along : side, horizontal ? side : along, band * 0.55, band * 0.55, mix(dark, main, 0.25));
      }
    }
  }
  // Diamond lattice over the field
  ctx.save();
  ctx.beginPath();
  ctx.rect(band * 5, band * 5, w - band * 10, h - band * 10);
  ctx.clip();
  const cell = scale * 0.42;
  for (let row = -1; row * cell * 0.5 < h + cell; row++) {
    for (let col = -1; col * cell < w + cell; col++) {
      const x = w * 0.5 + (col - Math.round(w / cell / 2)) * cell + (row % 2 ? cell * 0.5 : 0);
      const y = h * 0.5 + (row - Math.round(h / cell)) * cell * 0.5;
      diamond(x, y, cell * 0.34, cell * 0.34, mix(main, dark, 0.35));
      diamond(x, y, cell * 0.2, cell * 0.2, mix(main, edge, 0.35));
      diamond(x, y, cell * 0.08, cell * 0.08, mix(main, dark, 0.7));
    }
  }
  ctx.restore();
  const medallion = Math.min(w, h) * 0.26;
  if (Math.max(w, h) < Math.min(w, h) * 3) {
    const stretch = Math.min(1.5, Math.max(w, h) / Math.min(w, h));
    const rx = w > h ? medallion * stretch : medallion;
    const ry = w > h ? medallion : medallion * stretch;
    diamond(w / 2, h / 2, rx, ry, mix(dark, main, 0.25));
    diamond(w / 2, h / 2, rx * 0.86, ry * 0.86, mix(edge, main, 0.2));
    diamond(w / 2, h / 2, rx * 0.72, ry * 0.72, mix(main, dark, 0.2));
    diamond(w / 2, h / 2, rx * 0.36, ry * 0.36, mix(edge, main, 0.35));
    diamond(w / 2, h / 2, rx * 0.2, ry * 0.2, mix(dark, main, 0.3));
  }
  // Weft threads and wear
  for (let y = 0; y < h; y += 2) {
    ctx.fillStyle = y % 4 ? 'rgba(0,0,0,0.09)' : 'rgba(255,244,224,0.05)';
    ctx.fillRect(0, y, w, 1);
  }

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const mat = new THREE.MeshStandardMaterial({
    map,
    roughness: 0.95,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  rugMaterials.set(key, mat);
  return mat;
}

export function createRug(width: number, depth: number, field: number, border: number): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(width, depth);
  geo.rotateX(-Math.PI * 0.5);
  return new THREE.Mesh(geo, createRugMaterial(width, depth, field, border));
}
