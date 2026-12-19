/**
 * Builds a distance LOD for the hero Solstice GT (public/assets/models/ferrari.glb ->
 * ferrari_lod.glb) using meshoptimizer simplification via ~/.cache/solcoast/gltf-opt.
 *
 * The LOD keeps the exact node hierarchy, node order and materials of the source so the game can
 * swap geometries mesh-for-mesh (wheel pivots, paint swaps and shadows keep working). The error
 * budget on exterior parts is small (the earlier one-shot simplify of the hero car tore the body
 * shell); interior-only parts collapse much harder since they are barely visible at range.
 *
 * Usage: node scripts/build-hero-lod.mjs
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
// Windows reports synthetic POSIX mode bits, so the private-dir permission check cannot pass there.
const gltfOptPkg =
  process.platform === 'win32' ? path.join(gltfOptDir, 'package.json') : assertPrivateToolDir(gltfOptDir);
const require = createRequire(gltfOptPkg);

const { Logger, NodeIO } = require('@gltf-transform/core');
const { ALL_EXTENSIONS } = require('@gltf-transform/extensions');
const { draco, prune } = require('@gltf-transform/functions');
const { MeshoptSimplifier } = require('meshoptimizer');
const draco3d = require('draco3dgltf');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const src = path.resolve(__dirname, '..', 'public', 'assets', 'models', 'ferrari.glb');
const dst = path.resolve(__dirname, '..', 'public', 'assets', 'models', 'ferrari_lod.glb');

await MeshoptSimplifier.ready;
const io = new NodeIO()
  .setLogger(new Logger(Logger.Verbosity.ERROR))
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({
    'draco3d.decoder': await draco3d.createDecoderModule(),
    'draco3d.encoder': await draco3d.createEncoderModule(),
  });

const doc = await io.read(src);

/**
 * The source meshes split vertices at every normal/UV seam (the body has 46k vertices for 19k
 * positions), which leaves a seam-aware simplifier no edges to collapse. Weld by position only,
 * simplify that topology, then rebuild the primitive from the welded vertices with the first
 * normal and UV seen at each position. Slightly softened creases are invisible at LOD range.
 */
function simplifyWelded(prim, ratio, error) {
  const pos = prim.getAttribute('POSITION').getArray();
  const nrmAttr = prim.getAttribute('NORMAL');
  const uvAttr = prim.getAttribute('TEXCOORD_0');
  const nrm = nrmAttr ? nrmAttr.getArray() : null;
  const uv = uvAttr ? uvAttr.getArray() : null;
  const srcIdx = prim.getIndices().getArray();
  const vCount = pos.length / 3;

  const canonOf = new Uint32Array(vCount);
  const keyToCanon = new Map();
  const canonFirst = [];
  for (let i = 0; i < vCount; i++) {
    const key = `${pos[i * 3]},${pos[i * 3 + 1]},${pos[i * 3 + 2]}`;
    let c = keyToCanon.get(key);
    if (c === undefined) {
      c = canonFirst.length;
      keyToCanon.set(key, c);
      canonFirst.push(i);
    }
    canonOf[i] = c;
  }
  const cCount = canonFirst.length;
  const cPos = new Float32Array(cCount * 3);
  const cNrm = new Float32Array(cCount * 3);
  const cUv = new Float32Array(cCount * 2);
  for (let c = 0; c < cCount; c++) {
    const i = canonFirst[c];
    cPos.set(pos.subarray(i * 3, i * 3 + 3), c * 3);
    if (uv) cUv.set(uv.subarray(i * 2, i * 2 + 2), c * 2);
  }
  // One representative normal per welded vertex: averaging cancels out where thin double-sided
  // panels (inner + outer skin) share positions, which rendered as white speckle on the body.
  if (nrm) {
    for (let c = 0; c < cCount; c++) {
      const i = canonFirst[c];
      cNrm.set(nrm.subarray(i * 3, i * 3 + 3), c * 3);
    }
  }
  const cIdx = new Uint32Array(srcIdx.length);
  for (let k = 0; k < srcIdx.length; k++) cIdx[k] = canonOf[srcIdx[k]];

  const target = Math.max(3, Math.floor((cIdx.length * ratio) / 3) * 3);
  const [outIdx] = MeshoptSimplifier.simplify(cIdx, cPos, 3, target, error, []);

  // Compact to the vertices actually referenced
  const remap = new Int32Array(cCount).fill(-1);
  let n = 0;
  for (let k = 0; k < outIdx.length; k++) if (remap[outIdx[k]] < 0) remap[outIdx[k]] = n++;
  const fPos = new Float32Array(n * 3);
  const fNrm = new Float32Array(n * 3);
  const fUv = new Float32Array(n * 2);
  for (let c = 0; c < cCount; c++) {
    const r = remap[c];
    if (r < 0) continue;
    fPos.set(cPos.subarray(c * 3, c * 3 + 3), r * 3);
    fNrm.set(cNrm.subarray(c * 3, c * 3 + 3), r * 3);
    fUv.set(cUv.subarray(c * 2, c * 2 + 2), r * 2);
  }
  const fIdx = new Uint32Array(outIdx.length);
  for (let k = 0; k < outIdx.length; k++) fIdx[k] = remap[outIdx[k]];

  const accessor = (arr, type) => doc.createAccessor().setType(type).setArray(arr);
  for (const sem of prim.listSemantics()) {
    if (sem !== 'POSITION' && sem !== 'NORMAL' && sem !== 'TEXCOORD_0') prim.setAttribute(sem, null);
  }
  prim.setAttribute('POSITION', accessor(fPos, 'VEC3'));
  if (nrm) prim.setAttribute('NORMAL', accessor(fNrm, 'VEC3'));
  if (uv) prim.setAttribute('TEXCOORD_0', accessor(fUv, 'VEC2'));
  prim.setIndices(accessor(fIdx, 'SCALAR'));
}

const INTERIOR_RE = /interior|leather|steering|carbon|carpet|seat|dash|console|column|brake/i;
let before = 0;
let after = 0;
const countTris = (prim) => {
  const idx = prim.getIndices();
  return (idx ? idx.getCount() : prim.getAttribute('POSITION').getCount()) / 3;
};
for (const node of doc.getRoot().listNodes()) {
  const mesh = node.getMesh();
  if (!mesh) continue;
  const interior = INTERIOR_RE.test(node.getName());
  for (const prim of mesh.listPrimitives()) {
    const tris = countTris(prim);
    before += tris;
    if (tris > 600 && prim.getIndices()) {
      simplifyWelded(prim, interior ? 0.15 : tris > 20000 ? 0.25 : 0.35, interior ? 0.004 : 0.0015);
    }
    after += countTris(prim);
  }
}
await doc.transform(prune());
await doc.transform(draco({ method: 'edgebreaker' }));
await io.write(dst, doc);
console.log(
  `ferrari_lod.glb: ${Math.round(before)} -> ${Math.round(after)} tris, ${(fs.statSync(dst).size / 1024).toFixed(0)} KB`,
);
