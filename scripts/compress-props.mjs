/**
 * Draco-compresses & deduplicates newly generated Blender GLBs in public/assets/props/
 * (or any explicit GLB file paths passed as CLI args) using ~/.cache/solcoast/gltf-opt.
 *
 * Needed on Debian/Ubuntu distro Blender builds (DFSG) where Blender's built-in
 * libextern_draco.so is omitted.
 *
 * Usage:
 *   node scripts/compress-props.mjs public/assets/props/observatory_telescope.glb ...
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { assertPrivateToolDir } from './lib/safe-net.mjs';

const gltfOptDir = process.env.SOLCOAST_GLTF_OPT_DIR
  ? path.resolve(process.env.SOLCOAST_GLTF_OPT_DIR)
  : path.join(os.homedir(), '.cache', 'solcoast', 'gltf-opt');
const gltfOptPkg = assertPrivateToolDir(gltfOptDir);
const require = createRequire(gltfOptPkg);

const { NodeIO } = require('@gltf-transform/core');
const { ALL_EXTENSIONS } = require('@gltf-transform/extensions');
const { dedup, draco, flatten, join, prune } = require('@gltf-transform/functions');
const draco3d = require('draco3dgltf');

const targets = process.argv.slice(2);
if (targets.length === 0) {
  console.error('Usage: node scripts/compress-props.mjs <file1.glb> [file2.glb ...]');
  process.exit(1);
}

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({
    'draco3d.decoder': await draco3d.createDecoderModule(),
    'draco3d.encoder': await draco3d.createEncoderModule(),
  });

let totalBefore = 0;
let totalAfter = 0;

for (const file of targets) {
  const abs = path.resolve(file);
  const before = fs.statSync(abs).size;
  totalBefore += before;

  const doc = await io.read(abs);
  const isSkinned = doc.getRoot().listSkins().length > 0;
  // Articulated vehicle parts (named wheel/steer/crank/kickstand pivots) must
  // keep their node hierarchy — flatten()+join() would bake/remove the pivots
  // the game animates (wheel spin, steering, cranks, kickstand, rotors).
  const nodeNames = doc.getRoot().listNodes().map((n) => (n.getName() ?? '').toLowerCase());
  const isArticulated = nodeNames.some((n) =>
    /^(wheelfront|wheelrear|steer$|crank$|kickstand$|wheel_fl$|wheel_fr$|wheel_rl$|wheel_rr$|rotor)/i.test(n),
  );
  if (isSkinned || isArticulated) {
    // Preserve bone hierarchy and skin bindings intact on rigged character GLBs
    await doc.transform(
      dedup(),
      prune({ keepLeaves: true }),
      draco({ method: 'edgebreaker', encodeSpeed: 5, decodeSpeed: 5 }),
    );
  } else {
    await doc.transform(
      dedup(),
      flatten(),
      join(),
      prune(),
      draco({ method: 'edgebreaker', encodeSpeed: 5, decodeSpeed: 5 }),
    );
  }
  await io.write(abs, doc);

  const after = fs.statSync(abs).size;
  totalAfter += after;
  console.log(
    `[compress-props] ${path.basename(abs)}: ${(before / 1024).toFixed(1)} KB -> ${(after / 1024).toFixed(1)} KB (${Math.round((1 - after / before) * 100)}% saved)`,
  );
}

console.log(
  `[compress-props] Total: ${(totalBefore / 1024).toFixed(1)} KB -> ${(totalAfter / 1024).toFixed(1)} KB`,
);
