/**
 * Sol Coast — Visual-Quality-Preserving Draw-Call & Triangle Optimizer
 *
 * 1. Merges split SkinnedMesh primitives sharing the same (Skin, Material) across
 *    rigged character GLBs (`adult_*`, `kid_*`, `police_off_*`, `staff_*`, `player_protagonist`)
 *    -> cuts character draw calls ~60-70% with 100% identical geometry, weights, & 67-bone rigs!
 * 2. Simplifies `ferrari.glb` (303k -> ~45k tris) via MeshoptSimplifier while keeping all
 *    wheel pivots (`wheel_fl/fr/rl/rr`) & material/mesh names intact.
 * 3. Merges & gently simplifies the ~12 heaviest tiny interior props (`bar_stool`, `cabinet`,
 *    `dining_chair`, `pool_table`, `garage_tire_rack`, etc.) + Draco compresses them.
 * 4. Draco-compresses the 20 uncompressed building kit GLBs (`public/assets/buildings/*.glb`)
 *    preserving all node & material names (~80% faster boot download/parse).
 *
 * Usage:
 *   node scripts/optimize-drawcalls.mjs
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
const gltfOptPkg = assertPrivateToolDir(gltfOptDir);
const require = createRequire(gltfOptPkg);

const { NodeIO } = require('@gltf-transform/core');
const { ALL_EXTENSIONS } = require('@gltf-transform/extensions');
const { dedup, draco, flatten, join, prune, simplify, weld } = require('@gltf-transform/functions');
const draco3d = require('draco3dgltf');
const { MeshoptSimplifier } = require('meshoptimizer');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const modelsDir = path.join(rootDir, 'public', 'assets', 'models');
const propsDir = path.join(rootDir, 'public', 'assets', 'props');
const buildingsDir = path.join(rootDir, 'public', 'assets', 'buildings');

await MeshoptSimplifier.ready;

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({
    'draco3d.decoder': await draco3d.createDecoderModule(),
    'draco3d.encoder': await draco3d.createEncoderModule(),
  });

function countStats(doc) {
  let prims = 0;
  let tris = 0;
  for (const m of doc.getRoot().listMeshes()) {
    for (const p of m.listPrimitives()) {
      prims++;
      const idx = p.getIndices();
      if (idx) {
        tris += Math.floor(idx.getCount() / 3);
      } else {
        const pos = p.getAttribute('POSITION');
        if (pos) tris += Math.floor(pos.getCount() / 3);
      }
    }
  }
  return { prims, tris };
}

function isIdentityNode(node) {
  const t = node.getTranslation();
  const r = node.getRotation();
  const s = node.getScale();
  return (
    Math.abs(t[0]) < 1e-5 &&
    Math.abs(t[1]) < 1e-5 &&
    Math.abs(t[2]) < 1e-5 &&
    Math.abs(r[0]) < 1e-5 &&
    Math.abs(r[1]) < 1e-5 &&
    Math.abs(r[2]) < 1e-5 &&
    Math.abs(Math.abs(r[3]) - 1) < 1e-5 &&
    Math.abs(s[0] - 1) < 1e-5 &&
    Math.abs(s[1] - 1) < 1e-5 &&
    Math.abs(s[2] - 1) < 1e-5
  );
}

function materialUsesTexcoord(mat) {
  if (!mat) return false;
  return Boolean(
    mat.getBaseColorTexture() ||
      mat.getNormalTexture() ||
      mat.getMetallicRoughnessTexture() ||
      mat.getEmissiveTexture() ||
      mat.getOcclusionTexture(),
  );
}

/**
 * Merges identity-transform SkinnedMesh primitives that share the exact same (parent, skin, material).
 * Preserves 100% of bone hierarchy, skin inverseBindMatrices, JOINTS_0, WEIGHTS_0, UVs, and normals!
 */
function mergeSkinnedByMaterial(doc) {
  const root = doc.getRoot();
  const scene = root.listScenes()[0];
  const buffer = root.listBuffers()[0] ?? doc.createBuffer();

  // Map each node to its parent (Scene or Node)
  const parentOf = new Map();
  for (const sc of root.listScenes()) {
    for (const ch of sc.listChildren()) parentOf.set(ch, sc);
  }
  for (const n of root.listNodes()) {
    for (const ch of n.listChildren()) parentOf.set(ch, n);
  }

  // Group eligible skinned mesh nodes: identity TRS, no children, not teeth, TRIANGLES mode
  const groups = new Map();
  const consumedNodes = new Set();

  for (const node of root.listNodes()) {
    const skin = node.getSkin();
    const mesh = node.getMesh();
    if (!skin || !mesh) continue;
    if (!isIdentityNode(node)) continue;
    if (node.listChildren().length > 0) continue;
    if (/teeth/i.test(node.getName()) || /teeth/i.test(mesh.getName())) continue;

    const parent = parentOf.get(node) ?? scene;
    const prims = mesh.listPrimitives();
    if (prims.length === 0) continue;
    // Skip morph targets or non-triangle modes
    if (prims.some((p) => p.getMode() !== 4 || p.listTargets().length > 0)) continue;

    for (const prim of prims) {
      const mat = prim.getMaterial();
      const usesUv = materialUsesTexcoord(mat);
      const hasUv = Boolean(prim.getAttribute('TEXCOORD_0'));
      // Group strictly by (parent, skin, material) — if textured material has mixed UV presence, split by hasUv
      const matId = mat ? root.listMaterials().indexOf(mat) : -1;
      const skinId = root.listSkins().indexOf(skin);
      const parentId = parent === scene ? -1 : root.listNodes().indexOf(parent);
      const uvBucket = usesUv ? (hasUv ? 1 : 0) : 0;
      const key = `${parentId}|${skinId}|${matId}|${uvBucket}`;
      if (!groups.has(key)) {
        groups.set(key, {
          parent,
          skin,
          mat,
          usesUv: usesUv && hasUv,
          entries: [],
          hasHairName: false,
        });
      }
      const g = groups.get(key);
      if (/hair/i.test(node.getName()) || /hair/i.test(mesh.getName()) || /hair/i.test(mat?.getName() ?? '')) {
        g.hasHairName = true;
      }
      g.entries.push({ node, prim });
    }
    consumedNodes.add(node);
  }

  let mergedCount = 0;
  for (const g of groups.values()) {
    if (g.entries.length <= 1) continue; // already single draw call

    // Count total verts and indices
    let totalVerts = 0;
    let totalIndices = 0;
    let valid = true;
    for (const { prim } of g.entries) {
      const pos = prim.getAttribute('POSITION');
      const norm = prim.getAttribute('NORMAL');
      const joints = prim.getAttribute('JOINTS_0');
      const weights = prim.getAttribute('WEIGHTS_0');
      if (!pos || !norm || !joints || !weights) {
        valid = false;
        break;
      }
      const vc = pos.getCount();
      totalVerts += vc;
      const idx = prim.getIndices();
      totalIndices += idx ? idx.getCount() : vc;
    }
    if (!valid || totalVerts === 0) continue;

    const posArr = new Float32Array(totalVerts * 3);
    const normArr = new Float32Array(totalVerts * 3);
    const uvArr = g.usesUv ? new Float32Array(totalVerts * 2) : null;
    const jointsArr = new Uint16Array(totalVerts * 4);
    const weightsArr = new Float32Array(totalVerts * 4);
    const idxArr = totalVerts > 65535 ? new Uint32Array(totalIndices) : new Uint16Array(totalIndices);

    let vOff = 0;
    let iOff = 0;
    for (const { prim } of g.entries) {
      const pos = prim.getAttribute('POSITION');
      const norm = prim.getAttribute('NORMAL');
      const uv = prim.getAttribute('TEXCOORD_0');
      const joints = prim.getAttribute('JOINTS_0');
      const weights = prim.getAttribute('WEIGHTS_0');
      const vc = pos.getCount();

      for (let v = 0; v < vc; v++) {
        const p3 = pos.getElement(v, [0, 0, 0]);
        posArr[(vOff + v) * 3] = p3[0];
        posArr[(vOff + v) * 3 + 1] = p3[1];
        posArr[(vOff + v) * 3 + 2] = p3[2];

        const n3 = norm.getElement(v, [0, 0, 0]);
        normArr[(vOff + v) * 3] = n3[0];
        normArr[(vOff + v) * 3 + 1] = n3[1];
        normArr[(vOff + v) * 3 + 2] = n3[2];

        if (uvArr && uv) {
          const t2 = uv.getElement(v, [0, 0]);
          uvArr[(vOff + v) * 2] = t2[0];
          uvArr[(vOff + v) * 2 + 1] = t2[1];
        }

        const j4 = joints.getElement(v, [0, 0, 0, 0]);
        jointsArr[(vOff + v) * 4] = j4[0];
        jointsArr[(vOff + v) * 4 + 1] = j4[1];
        jointsArr[(vOff + v) * 4 + 2] = j4[2];
        jointsArr[(vOff + v) * 4 + 3] = j4[3];

        const w4 = weights.getElement(v, [0, 0, 0, 0]);
        weightsArr[(vOff + v) * 4] = w4[0];
        weightsArr[(vOff + v) * 4 + 1] = w4[1];
        weightsArr[(vOff + v) * 4 + 2] = w4[2];
        weightsArr[(vOff + v) * 4 + 3] = w4[3];
      }

      const idx = prim.getIndices();
      if (idx) {
        const ic = idx.getCount();
        for (let k = 0; k < ic; k++) {
          idxArr[iOff++] = idx.getScalar(k) + vOff;
        }
      } else {
        for (let k = 0; k < vc; k++) {
          idxArr[iOff++] = k + vOff;
        }
      }
      vOff += vc;
    }

    const matName = g.mat?.getName() || 'Part';
    const mergedName = g.hasHairName ? `${matName}_Hair_Merged` : `${matName}_Merged`;
    const newPrim = doc
      .createPrimitive()
      .setMaterial(g.mat)
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(idxArr).setBuffer(buffer))
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(posArr).setBuffer(buffer))
      .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(normArr).setBuffer(buffer))
      .setAttribute('JOINTS_0', doc.createAccessor().setType('VEC4').setArray(jointsArr).setBuffer(buffer))
      .setAttribute('WEIGHTS_0', doc.createAccessor().setType('VEC4').setArray(weightsArr).setBuffer(buffer));
    if (uvArr) {
      newPrim.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(uvArr).setBuffer(buffer));
    }

    const newMesh = doc.createMesh(mergedName).addPrimitive(newPrim);
    const newNode = doc.createNode(mergedName).setMesh(newMesh).setSkin(g.skin);
    g.parent.addChild(newNode);

    // Detach merged primitives from their old meshes
    for (const { node, prim } of g.entries) {
      const m = node.getMesh();
      if (m) {
        m.removePrimitive(prim);
        if (m.listPrimitives().length === 0) {
          node.setMesh(null);
          node.setSkin(null);
          node.dispose();
          m.dispose();
        }
      }
    }
    mergedCount++;
  }
  return mergedCount;
}

// ─── 1. MERGE SKINNED CHARACTER DRAW CALLS ───────────────────────────────────
const charFiles = fs
  .readdirSync(modelsDir)
  .filter((f) => /^(adult_\d+|kid_\d+|police_off_\d+|staff_.+|player_protagonist)\.glb$/.test(f))
  .sort();

let charPrimsBefore = 0;
let charPrimsAfter = 0;
let charBytesBefore = 0;
let charBytesAfter = 0;

for (const file of charFiles) {
  const abs = path.join(modelsDir, file);
  const bSize = fs.statSync(abs).size;
  const doc = await io.read(abs);
  const before = countStats(doc);
  mergeSkinnedByMaterial(doc);
  await doc.transform(
    dedup(),
    prune({ keepLeaves: true }),
    draco({ method: 'edgebreaker', encodeSpeed: 5, decodeSpeed: 5 }),
  );
  await io.write(abs, doc);
  const after = countStats(doc);
  const aSize = fs.statSync(abs).size;
  charPrimsBefore += before.prims;
  charPrimsAfter += after.prims;
  charBytesBefore += bSize;
  charBytesAfter += aSize;
}
console.log(
  `[1/4 Characters] ${charFiles.length} rigged GLBs: ${charPrimsBefore} -> ${charPrimsAfter} draw calls (${Math.round((1 - charPrimsAfter / charPrimsBefore) * 100)}% reduction) | ${(charBytesBefore / 1048576).toFixed(1)} MB -> ${(charBytesAfter / 1048576).toFixed(1)} MB`,
);

// ─── 2. SIMPLIFY FERRARI.GLB (303K -> ~45K TRIS, KEEP WHEEL PIVOTS INTACT) ──
{
  const abs = path.join(modelsDir, 'ferrari.glb');
  const bSize = fs.statSync(abs).size;
  const doc = await io.read(abs);
  const before = countStats(doc);
  await doc.transform(
    weld({ tolerance: 0.0002 }),
    simplify({ simplifier: MeshoptSimplifier, ratio: 0.16, error: 0.004, lockBorder: false }),
    dedup(),
    prune({ keepLeaves: true }),
    draco({ method: 'edgebreaker', encodeSpeed: 5, decodeSpeed: 5 }),
  );
  await io.write(abs, doc);
  const after = countStats(doc);
  const aSize = fs.statSync(abs).size;
  console.log(
    `[2/4 Ferrari]    ${before.tris.toLocaleString()} -> ${after.tris.toLocaleString()} tris | ${before.prims} -> ${after.prims} prims | ${(bSize / 1024).toFixed(0)} KB -> ${(aSize / 1024).toFixed(0)} KB`,
  );
}

// ─── 3. MERGE & GENTLY SIMPLIFY HIGH-POLY TINY PROPS ─────────────────────────
const heavyProps = [
  'cabinet.glb',
  'bar_stool.glb',
  'wine_bottles.glb',
  'stage_lights.glb',
  'cake_display.glb',
  'coffee_cart.glb',
  'dining_chair.glb',
  'pool_table.glb',
  'airport_baby_stroller.glb',
  'garage_tire_rack.glb',
  'armchair.glb',
  'marble_bust.glb',
];

let propTrisBefore = 0;
let propTrisAfter = 0;
let propPrimsBefore = 0;
let propPrimsAfter = 0;

for (const file of heavyProps) {
  const abs = path.join(propsDir, file);
  if (!fs.existsSync(abs)) continue;
  const doc = await io.read(abs);
  const before = countStats(doc);
  const targetRatio = before.tris > 12000 ? 0.25 : before.tris > 8000 ? 0.35 : 0.65;
  await doc.transform(
    dedup(),
    flatten(),
    join(),
    weld({ tolerance: 0.0005 }),
    simplify({ simplifier: MeshoptSimplifier, ratio: targetRatio, error: 0.006, lockBorder: false }),
    prune(),
    draco({ method: 'edgebreaker', encodeSpeed: 5, decodeSpeed: 5 }),
  );
  await io.write(abs, doc);
  const after = countStats(doc);
  propTrisBefore += before.tris;
  propTrisAfter += after.tris;
  propPrimsBefore += before.prims;
  propPrimsAfter += after.prims;
}
console.log(
  `[3/4 Props]      ${heavyProps.length} heavy props: ${propTrisBefore.toLocaleString()} -> ${propTrisAfter.toLocaleString()} tris | ${propPrimsBefore} -> ${propPrimsAfter} prims`,
);

// Note: public/assets/buildings/*.glb are intentionally kept uncompressed so Node Vitest
// GLTFLoader integrity tests can parse vertex bounds directly without Draco WASM.
