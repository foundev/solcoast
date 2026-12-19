/**
 * Compresses the stackable building kit GLBs in public/assets/buildings/ with
 * EXT_meshopt_compression + KHR_mesh_quantization (via ~/.cache/solcoast/gltf-opt).
 *
 * Meshopt was chosen over Draco because three's MeshoptDecoder is a self-contained JS/WASM
 * module that also runs in Node, so the Vitest kit-integrity test can still decode every
 * vertex with plain GLTFLoader (Draco's decoder needs Web Workers).
 *
 * The node hierarchy (variant / segment empties and their extras) is preserved; quantization
 * may add dequantizing transforms to mesh nodes, which consumers must honour (matrixWorld).
 *
 * Usage:
 *   node scripts/compress-building-kits.mjs                 # all kits
 *   node scripts/compress-building-kits.mjs kit_a.glb ...   # specific files
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertPrivateToolDir } from './lib/safe-net.mjs';

const gltfOptDir = process.env.SOLCOAST_GLTF_OPT_DIR
  ? path.resolve(process.env.SOLCOAST_GLTF_OPT_DIR)
  : path.join(os.homedir(), '.cache', 'solcoast', 'gltf-opt');
// On Windows, Node reports synthetic POSIX mode bits (always 0o666) and no uid, so the
// world-writable/ownership checks cannot pass there; access is governed by NTFS ACLs instead.
const gltfOptPkg =
  process.platform === 'win32' ? path.join(gltfOptDir, 'package.json') : assertPrivateToolDir(gltfOptDir);
if (!fs.existsSync(gltfOptPkg)) {
  throw new Error(`Missing gltf-transform tooling at ${gltfOptDir} (see scripts/setup-tools.sh)`);
}
const require = createRequire(gltfOptPkg);

const { Logger, NodeIO } = require('@gltf-transform/core');
const { ALL_EXTENSIONS } = require('@gltf-transform/extensions');
const { dedup, meshopt, weld } = require('@gltf-transform/functions');
const { MeshoptDecoder, MeshoptEncoder } = require('meshoptimizer');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const buildingsDir = path.resolve(__dirname, '..', 'public', 'assets', 'buildings');

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;

const io = new NodeIO()
  .setLogger(new Logger(Logger.Verbosity.ERROR))
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

const args = process.argv.slice(2);
const targets = args.length
  ? args.map((f) => path.resolve(f))
  : fs
      .readdirSync(buildingsDir)
      .filter((f) => f.startsWith('kit_') && f.endsWith('.glb'))
      .map((f) => path.join(buildingsDir, f));

let totalBefore = 0;
let totalAfter = 0;
for (const abs of targets) {
  const before = fs.statSync(abs).size;
  const doc = await io.read(abs);
  await doc.transform(dedup(), weld(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  await io.write(abs, doc);
  const after = fs.statSync(abs).size;
  totalBefore += before;
  totalAfter += after;
  console.log(`${path.basename(abs).padEnd(34)} ${(before / 1024).toFixed(0).padStart(6)} KB -> ${(after / 1024).toFixed(0).padStart(5)} KB`);
}
console.log(
  `Total: ${(totalBefore / 1048576).toFixed(1)} MB -> ${(totalAfter / 1048576).toFixed(1)} MB`,
);
