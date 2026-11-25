/**
 * Fetches genuine 1K photographic CC0 PBR texture sets (Diffuse, NormalGL, Roughness)
 * from Poly Haven's public CC0 API (`https://api.polyhaven.com`) into `public/assets/textures/`.
 *
 * Replaces low-res 256px thumbnails and flat synthetic canvas textures with crisp 1K real-world
 * photography across buildings, city sidewalks, park lawns, pavers, Spanish tile roofs, and tree bark.
 *
 * Run:
 *   node scripts/fetch-pbr-textures.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, '..', 'public', 'assets', 'textures');
fs.mkdirSync(OUT_DIR, { recursive: true });

const TEXTURE_MAP = [
  // New photographic outdoor world PBR sets (1K)
  { localPrefix: 'grass', assetId: 'leafy_grass' },
  { localPrefix: 'sidewalk', assetId: 'concrete_pavement_02' },
  { localPrefix: 'paver_stone', assetId: 'cobblestone_floor_02' },
  { localPrefix: 'paver_brick', assetId: 'brick_pavement_02' },
  { localPrefix: 'roof_tile', assetId: 'clay_roof_tiles' },
  { localPrefix: 'bark', assetId: 'bark_brown_02' },
  // 1K crisp photographic upgrades for existing architectural building & interior maps
  { localPrefix: 'int_plaster', assetId: 'painted_plaster_wall' },
  { localPrefix: 'int_concrete', assetId: 'concrete_wall_001' },
  { localPrefix: 'int_brick', assetId: 'brick_4' },
  { localPrefix: 'int_marble', assetId: 'marble_01' },
  { localPrefix: 'int_wood_panel', assetId: 'japanese_cedar_planks' },
  { localPrefix: 'int_terracotta', assetId: 'terracotta_floor_tiles' },
];

async function downloadFile(url, dest) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} downloading ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(dest, buf);
  return buf.byteLength;
}

function pickChannelUrl(filesJson, channelKeys) {
  for (const ch of channelKeys) {
    const entry = filesJson[ch]?.['1k'];
    if (entry?.jpg?.url) return entry.jpg.url;
    if (entry?.png?.url) return entry.png.url;
  }
  return null;
}

async function fetchSet({ localPrefix, assetId }) {
  const metaRes = await fetch(`https://api.polyhaven.com/files/${assetId}`);
  if (!metaRes.ok) throw new Error(`Failed metadata for ${assetId}: HTTP ${metaRes.status}`);
  const files = await metaRes.json();

  const diffUrl = pickChannelUrl(files, ['Diffuse', 'diffuse', 'albedo']);
  const norUrl = pickChannelUrl(files, ['nor_gl', 'Normal']);
  const roughUrl = pickChannelUrl(files, ['Rough', 'roughness', 'arm']);

  if (!diffUrl || !norUrl || !roughUrl) {
    throw new Error(
      `Missing channel URLs for ${assetId}: diff=${Boolean(diffUrl)} nor=${Boolean(norUrl)} rough=${Boolean(roughUrl)}`,
    );
  }

  const [b1, b2, b3] = await Promise.all([
    downloadFile(diffUrl, path.join(OUT_DIR, `${localPrefix}_diff.jpg`)),
    downloadFile(norUrl, path.join(OUT_DIR, `${localPrefix}_nor.jpg`)),
    downloadFile(roughUrl, path.join(OUT_DIR, `${localPrefix}_rough.jpg`)),
  ]);
  const totalKb = ((b1 + b2 + b3) / 1024).toFixed(0);
  console.log(`✓ ${localPrefix.padEnd(16)} <- ${assetId.padEnd(24)} (${totalKb.padStart(4)} KB total 1K PBR)`);
}

console.log('Fetching 12 genuine 1K photographic CC0 PBR texture sets from Poly Haven…');
for (const item of TEXTURE_MAP) {
  await fetchSet(item);
}
console.log('Done! All 1K photographic PBR textures ready in public/assets/textures/.');
