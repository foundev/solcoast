/**
 * Downloads the CC0 wall and floor PBR sets (diffuse + normal + roughness) from Poly Haven into
 * public/assets/textures/.
 *
 * - `ext_*` are exterior wall finishes, mapped at true scale by src/world/wallMaterials.ts.
 * - `int_*` are venue wall and floor finishes.
 * - `neutral` sets have their hue removed and brightness levelled, so the building's own paint
 *   colour multiplies in cleanly instead of being muddied by the photo.
 *
 *   node scripts/fetch-interior-textures.mjs --download && node scripts/fetch-interior-textures.mjs --optimize
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchBufferSafe, writeFileAtomicNoSymlink } from './lib/safe-net.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(__dirname, '..', 'public', 'assets', 'textures');
const cacheRoot = process.env.SOLCOAST_CACHE_DIR
  ? path.resolve(process.env.SOLCOAST_CACHE_DIR)
  : path.join(os.homedir(), '.cache', 'solcoast');
const cacheDir = path.join(cacheRoot, 'ph-int-tex');

const POLYHAVEN_HOSTS = new Set(['api.polyhaven.com', 'dl.polyhaven.org', 'cdn.polyhaven.org']);
const MAX_DOWNLOAD_BYTES = 50 * 1024 * 1024;

const TEX_SPECS = [
  { prefix: 'ext_stucco', phId: 'white_stucco', neutral: true, size: 1024 },
  { prefix: 'ext_stucco_rough', phId: 'beige_wall_002', neutral: true, size: 1024 },
  { prefix: 'ext_stone', phId: 'stone_tile_wall', neutral: true, size: 1024 },
  { prefix: 'ext_concrete', phId: 'concrete_wall_008', neutral: true, size: 1024 },
  { prefix: 'ext_brick', phId: 'red_brick', size: 1024 },
  { prefix: 'ext_brick_painted', phId: 'whitewashed_brick', neutral: true, size: 1024 },
  { prefix: 'ext_siding', phId: 'exterior_wall_cladding_03', neutral: true, size: 1024 },
  { prefix: 'int_marble', phId: 'marble_01', neutral: true, size: 1024 },
  { prefix: 'int_parquet', phId: 'herringbone_parquet', size: 512 },
  { prefix: 'int_brick', phId: 'whitewashed_brick', neutral: true, size: 1024 },
  { prefix: 'int_plaster', phId: 'beige_wall_001', neutral: true, size: 1024 },
  { prefix: 'int_terracotta', phId: 'patterned_terracotta_tiling', size: 512 },
  { prefix: 'int_tile_white', phId: 'long_white_tiles', neutral: true, size: 1024 },
  { prefix: 'int_concrete', phId: 'concrete_wall_008', neutral: true, size: 1024 },
  { prefix: 'int_wood_panel', phId: 'oak_veneer_01', neutral: true, size: 1024 },
  { prefix: 'int_stone', phId: 'stone_tile_wall', neutral: true, size: 1024 },
];

const UA = { 'User-Agent': 'asset-fetcher/1.0' };

async function downloadFile(url, dest) {
  if (fs.existsSync(dest) && fs.statSync(dest).size > 0) return;
  const buf = await fetchBufferSafe(url, {
    headers: UA,
    allowedHosts: POLYHAVEN_HOSTS,
    maxBytes: MAX_DOWNLOAD_BYTES,
  });
  writeFileAtomicNoSymlink(cacheDir, dest, buf, { dirMode: 0o700, fileMode: 0o600 });
}

async function downloadAll() {
  fs.mkdirSync(cacheDir, { recursive: true, mode: 0o700 });
  await Promise.all(
    TEX_SPECS.map(async (spec) => {
      const metaBuf = await fetchBufferSafe(`https://api.polyhaven.com/files/${spec.phId}`, {
        headers: UA,
        allowedHosts: POLYHAVEN_HOSTS,
        maxBytes: 2 * 1024 * 1024,
      });
      const meta = JSON.parse(metaBuf.toString('utf8'));

      const pickUrl = (keys) => {
        for (const k of keys) {
          const node = meta[k]?.['1k']?.jpg ?? meta[k]?.['1k']?.png ?? meta[k]?.['2k']?.jpg;
          if (node?.url) return node.url;
        }
        return null;
      };

      const diffUrl = pickUrl(['Diffuse', 'diff', 'albedo']);
      const norUrl = pickUrl(['nor_gl', 'Normal', 'nor_dx']);
      const roughUrl = pickUrl(['Rough', 'rough', 'arm']);
      if (!diffUrl || !norUrl || !roughUrl) {
        throw new Error(`Missing maps for ${spec.phId}: keys=${Object.keys(meta).join(',')}`);
      }

      await Promise.all([
        downloadFile(diffUrl, path.join(cacheDir, `${spec.phId}_diff.raw`)),
        downloadFile(norUrl, path.join(cacheDir, `${spec.phId}_nor.raw`)),
        downloadFile(roughUrl, path.join(cacheDir, `${spec.phId}_rough.raw`)),
      ]);
      console.log(`[downloaded] ${spec.prefix} <- ${spec.phId}`);
    }),
  );
}

function optimizeAll() {
  fs.mkdirSync(outDir, { recursive: true });
  let total = 0;
  const py = `
from PIL import Image
import sys
import numpy as np
Image.MAX_IMAGE_PIXELS = 40_000_000
src, dst, kind, size, neutral = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4]), sys.argv[5] == '1'
im = Image.open(src).convert('RGB')
im.thumbnail((size, size), Image.Resampling.LANCZOS)
if kind == 'diff' and neutral:
    a = np.asarray(im, dtype=np.float32) / 255.0
    luma = a @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    # Level broad stains out with a wrap-around blur (keeps the tile seamless), keep the fine relief.
    f = np.fft.rfft2(luma)
    fy = np.fft.fftfreq(luma.shape[0])[:, None]
    fx = np.fft.rfftfreq(luma.shape[1])[None, :]
    low = np.fft.irfft2(f * np.exp(-((fx * fx + fy * fy) * (2 * np.pi * size * 0.08) ** 2) / 2), s=luma.shape)
    detail = luma / np.maximum(low, 1e-3)
    out = np.clip(0.9 * np.clip(detail, 0.45, 1.18), 0, 1)
    tint = a / np.maximum(luma[..., None], 1e-3)
    tint = 1 + (tint / tint.mean(axis=(0, 1)) - 1) * 0.35  # leave a trace of natural colour variation
    im = Image.fromarray((np.clip(out[..., None] * tint, 0, 1) * 255).astype(np.uint8))
quality = {'diff': 84, 'nor': 88, 'rough': 74}[kind]
im.save(dst, 'JPEG', quality=quality, optimize=True, subsampling=0 if kind == 'nor' else 2)
`;
  const python = process.env.SOLCOAST_PYTHON ?? path.join(cacheRoot, 'venv', 'bin', 'python');
  for (const spec of TEX_SPECS) {
    for (const map of ['diff', 'nor', 'rough']) {
      const src = path.join(cacheDir, `${spec.phId}_${map}.raw`);
      const dst = path.join(outDir, `${spec.prefix}_${map}.jpg`);
      execFileSync(python, ['-I', '-c', py, src, dst, map, String(spec.size), spec.neutral ? '1' : '0']);
      total += fs.statSync(dst).size;
    }
    console.log(`[opt] ${spec.prefix}_{diff,nor,rough}.jpg`);
  }
  console.log(`Total ${TEX_SPECS.length} wall & floor PBR sets: ${(total / 1048576).toFixed(1)} MB`);
}

if (process.argv[2] === '--download') {
  await downloadAll();
} else if (process.argv[2] === '--optimize') {
  optimizeAll();
} else {
  console.error('Usage: node scripts/fetch-interior-textures.mjs [--download|--optimize]');
  process.exit(1);
}
