/**
 * Photographs every neighborhood and a set of interiors in a headless browser, and fails on any console error.
 *
 *   npm run build && node scripts/visual-inspect.mjs [outDir] [--filter=ocean,wynwood] [--preset=ultra]
 *
 * Pictures go to ~/.cache/solcoast/inspect unless you name a folder. Needs `scripts/setup-tools.sh --with-playwright`.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const option = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const outDir = path.resolve(args.find((a) => !a.startsWith('--')) ?? path.join(os.homedir(), '.cache', 'solcoast', 'inspect'));
const filter = option('filter')?.split(',');
const preset = option('preset') ?? 'ultra';

/** Outdoors: camera x, y, z, then the point it looks at, then the hour. */
const VIEWS = {
  'ocean-drive': [148, 7.5, 42, 114, 9, 12, 16.5],
  'ocean-drive-night': [152, 12, 58, 75, 14, -20, 22],
  'downtown': [-15, 40, 60, -150, 60, -110, 15.5],
  'downtown-street': [-104, 2.4, -14, -112, 9, -90, 18.6],
  'neon-strip': [70, 7, -20, 20, 4, -60, 21],
  'coral-heights': [-282, 8.5, 48, -326, 8, 22, 14.5],
  'wynwood': [-112, 7.2, -242, -158, 7.5, -288, 15],
  'coconut-grove': [-515, 24, 5, -515, 2, -66, 10],
  'north-beach': [146, 16, -245, 92, 20, -290, 16.4],
  'sunset-hills': [-440, 14, -360, -520, 8, -400, 10],
  'north-highlands': [30, 5, -540, 60, 4, -580, 9],
  'bayview-heights': [-80, 6, -640, -40, 8, -700, 18],
  'midtown-medical': [-205, 3, -162, -218, 2, -154, 14],
  'everglade-edge': [-560, 5, -300, -600, 3, -330, 11],
  'key-sol': [252, 7, -178, 292, 5, -212, 11],
  'starlight-key': [262, 6, -350, 310, 4, -390, 9],
  'emerald-cay': [456, 12, -150, 520, 6, -200, 16],
  'pelican-reef': [590, 9, -440, 562, 8, -412, 16],
  'palm-plaza': [60, 14.5, 60, 18, 3, 18, 15.8],
  'wynwood-courtyard': [-90, 40, -200, -150, 0, -246, 13],
  'palmetto-estates': [-268, 3, -1246, -268, 2, -1200, 10],
  'sunset-village': [-260, 4, -960, -300, 2, -1000, 17],
  'port': [-365, 9, 268, -480, 14, 295, 11.5],
  'airport': [-748, 9, -440, -784, 1, -480, 11],
  'airfield': [-948, 22, -395, -845, 7.5, -495, 16],
};

const VENUES = [
  'hotel-solaire', 'club-neon', 'cafe-habana', 'wynwood-gallery', 'sol-customs', 'biscayne-vault', 'marina-charter', 'neon-arcade',
  'keysol-safehouse', 'bayview-penthouse', 'emerald-casino', 'sol-precinct', 'biscayne-med', 'ocean-gym', 'starlight-studio', 'port-hangar',
  'port-exchange', 'sunset-observatory', 'grove-conservatory', 'highlands-motorsport', 'pelican-lighthouse', 'airport-terminal',
];

const shots = [
  ...Object.entries(VIEWS).map(([name, view]) => ({ name, call: 'setView', view })),
  // Indoors: the first room from the front door, then the room beyond it.
  ...VENUES.flatMap((id) => [[8, 'front'], [-1.5, 'back']].map(([z, room]) => ({ name: `inside-${id}-${room}`, call: 'setRoomView', view: [id, 0, 0, 1.65, z, 0, 1.2, z - 10, 14] }))),
].filter((s) => !filter || filter.some((f) => s.name.includes(f)));

/** Playwright lives in the project or in the private tool cache. */
let playwright;
try {
  playwright = await import('playwright');
} catch {
  playwright = createRequire(path.join(os.homedir(), '.cache', 'solcoast', 'pw', 'package.json'))('playwright');
}

fs.mkdirSync(outDir, { recursive: true });
const port = 4179, url = `http://127.0.0.1:${port}/`;
const server = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort', '--host', '127.0.0.1'], { stdio: 'ignore', detached: true });
const errors = [];
let browser;
try {
  for (let i = 0; ; i++) {
    if (await fetch(url).then((r) => r.ok, () => false)) break;
    if (i > 60) throw new Error(`Nothing answered at ${url}. Run \`npm run build\` first.`);
    await new Promise((r) => setTimeout(r, 250));
  }
  browser = await playwright.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${url}?inspect=1`);
  await page.waitForFunction(() => window.__solcoastReady === true, null, { timeout: 120000 });
  await page.evaluate((p) => window.__solcoastInspect.setPreset(p), preset);
  for (const { name, call, view } of shots) {
    const { stats, image } = await page.evaluate(({ call, view }) => {
      const stats = window.__solcoastInspect[call](...view);
      return { stats, image: document.querySelector('canvas').toDataURL('image/jpeg', 0.9) };
    }, { call, view });
    fs.writeFileSync(path.join(outDir, `${name}.jpg`), Buffer.from(image.split(',')[1], 'base64'));
    console.log(`${name}: ${stats.drawCalls} draw calls, ${(stats.triangles / 1e6).toFixed(2)}M triangles`);
  }
} finally {
  await browser?.close();
  process.kill(-server.pid);
}
console.log(`${shots.length} pictures in ${outDir}`);
if (errors.length) {
  console.error(`${errors.length} console errors:\n${errors.slice(0, 10).join('\n')}`);
  process.exitCode = 1;
}
