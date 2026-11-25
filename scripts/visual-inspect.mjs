/**
 * Sol Coast — Automated WebGL Visual Inspection Script (Option A)
 *
 * Boots `vite preview` on localhost, launches headless Chromium with WebGL,
 * teleports through 7 representative Sol Coast districts (including sloped Sunset Hills,
 * Ocean Drive Art Deco, Downtown Biscayne skyscrapers, North Beach wave resorts,
 * Coral Heights Mediterranean arcades, Wynwood galleries, and Night Neon skyline),
 * captures screenshots, and verifies zero console/page errors!
 *
 * Usage:
 *   node scripts/visual-inspect.mjs [outDir]
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const outDir = path.resolve(
  process.argv[2] || path.join(os.tmpdir(), 'solcoast-inspect'),
);
const filterArg = process.argv.find((a) => a.startsWith('--filter='));
const filterPrefixes = filterArg ? filterArg.slice('--filter='.length).split(',') : null;
fs.mkdirSync(outDir, { recursive: true });

// Resolve playwright either from local node_modules or ~/.cache/solcoast/pw
let playwright;
try {
  playwright = await import('playwright');
} catch {
  const cacheReq = createRequire(
    path.join(os.homedir(), '.cache', 'solcoast', 'pw', 'package.json'),
  );
  playwright = cacheReq('playwright');
}

const PORT = 4179;
const URL = `http://127.0.0.1:${PORT}/?inspect=1`;

const SHOTS = [
  {
    name: '01_ocean_drive_artdeco.png',
    label: 'Ocean Drive — Art Deco Ziggurat & Streamline (Golden Hour)',
    view: [148, 7.5, 42, 114, 9.0, 12, 16.5],
  },
  {
    name: '02_downtown_biscayne_skyline.png',
    label: 'Downtown Biscayne — Stepped/Slanted/Cantilevered Skyscrapers',
    view: [-102, 22, 18, -195, 28, -58, 16.5],
  },
  {
    name: '03_sunset_hills_slope_villas.png',
    label: 'Sunset Hills — Hillside Grounding & Modernist Villas (Slope Audit)',
    view: [-422, 13.5, -342, -468, 9.5, -396, 15.2],
  },
  {
    name: '04_coral_heights_mediterranean.png',
    label: 'Coral Heights — Spanish Arched Arcades & Hipped Tile Roofs',
    view: [-282, 8.5, 48, -326, 8.0, 22, 14.5],
  },
  {
    name: '05_north_beach_resort_wave.png',
    label: 'North Beach — Sculpted Wave-Balcony Oceanfront Resorts',
    view: [146, 16, -245, 92, 20, -290, 16.4],
  },
  {
    name: '06_wynwood_brick_gallery.png',
    label: 'Wynwood Arts — Brick Galleries & Sawtooth Skylights',
    view: [-112, 7.2, -242, -158, 7.5, -288, 15.0],
  },
  {
    name: '07_ocean_drive_midnight_neon.png',
    label: 'Ocean Drive & Downtown — Midnight Neon & Lit Windows',
    view: [152, 12, 58, 75, 14, -20, 22.4],
  },
  {
    name: '08_park_palm_plaza.png',
    label: 'Palm Plaza Central Park — Fountain Promenade, Pergola & Poinciana Canopy',
    view: [60, 14.5, 60, 18, 3.0, 18, 15.8],
  },
  {
    name: '09_park_coral_athletic.png',
    label: 'Coral Park — Regulation Court, Bleachers, Backstops & Spanish Courtyard',
    view: [-296, 15.0, 62, -338, 3.0, 22, 15.4],
  },
  {
    name: '10_park_grove_botanical.png',
    label: 'Grove Botanical Park — Hillside Arboretum, Koi Pond, Bridge & Conservatory',
    view: [-476, 18.0, -32, -516, 4.5, -70, 15.6],
  },
];

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Preview server failed to respond at ${url}`);
}

const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--host', '127.0.0.1'], {
  stdio: ['ignore', 'pipe', 'pipe'],
});

const consoleErrors = [];
let browser;

try {
  await waitForServer(`http://127.0.0.1:${PORT}/`);
  browser = await playwright.chromium.launch({
    headless: true,
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
    ],
  });

  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => consoleErrors.push(String(err)));

  console.log(`Loading Sol Coast at ${URL}…`);
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => window.__solcoastReady === true, null, { timeout: 90000 });
  const activeShots = filterPrefixes
    ? SHOTS.filter((s) => filterPrefixes.some((p) => s.name.startsWith(p)))
    : SHOTS;
  console.log(`Sol Coast loaded! Capturing ${activeShots.length} district views…`);

  for (const shot of activeShots) {
    const stats = await page.evaluate(
      (v) => window.__solcoastInspect.setView(v[0], v[1], v[2], v[3], v[4], v[5], v[6]),
      shot.view,
    );
    await new Promise((r) => setTimeout(r, 120));
    const dest = path.join(outDir, shot.name);
    await page.screenshot({ path: dest });
    console.log(
      `✓ ${shot.name.padEnd(36)} drawCalls:${String(stats.drawCalls).padStart(4)} | tris:${String(stats.triangles).padStart(7)} | ${shot.label}`,
    );
  }

  if (consoleErrors.length > 0) {
    console.error('Console/page errors detected:\n' + consoleErrors.join('\n'));
    process.exitCode = 1;
  } else {
    console.log(`Zero console/page errors! Screenshots saved to ${outDir}`);
  }
} finally {
  if (browser) await browser.close();
  server.kill('SIGTERM');
}
