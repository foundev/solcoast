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
    label: 'Downtown Biscayne — Miami Supertall Skyline: Stepped Lanterns, Diagrid Exoskeletons, Slanted & Cantilever Crowns',
    view: [-15, 115, 110, -175, 72, -130, 15.5],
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
  {
    name: '11_airport_overview.png',
    label: 'Sol Coast International Airport (KSLC) — Full Major Airport Aerial Overview',
    view: [-1060, 88.0, -140, -885, 6.0, -455, 16.0],
  },
  {
    name: '12_airport_airliners_jetbridges.png',
    label: 'Sol Coast International — 3 Commercial Airliners Docked at Glass Jetbridges & Grand Terminal',
    view: [-948, 22.0, -395, -845, 7.5, -495, 16.0],
  },
  {
    name: '13_airport_landside_terminal.png',
    label: 'Sol Coast International — Landside Departures Canopy, Terminal Blvd & Grand Entrance',
    view: [-752, 11.5, -425, -794, 6.0, -486, 15.8],
  },
  {
    name: '14_terminal_1f_ticketing.png',
    label: 'INSIDE Terminal 1F — Grand Ticketing & Check-In Hall, FIDS Boards & Elevators',
    view: [-788.5, 2.7, -504.0, -802.0, 2.0, -476.0, 15.8],
    interiorId: 'airport-terminal',
    interiorFloor: 0,
  },
  {
    name: '15_terminal_1f_baggage_claim.png',
    label: 'INSIDE Terminal 1F — Functioning Baggage Claim Carousels, Feed Tunnels, Live Bags & Claimers',
    view: [-811.8, 2.9, -490.0, -823.5, 1.35, -514.0, 15.8],
    interiorId: 'airport-terminal',
    interiorFloor: 0,
  },
  {
    name: '16_terminal_2f_gates_airliner_view.png',
    label: 'INSIDE Terminal 2F — North Gate Concourse (Gates A1–A2) & Live Boarding Overlooking Wide-Body 787!',
    view: [-834.0, 7.6, -498.0, -870.0, 6.2, -528.0, 15.8],
    interiorId: 'airport-terminal',
    interiorFloor: 1,
  },
  {
    name: '17_terminal_2f_tsa_concourse.png',
    label: 'INSIDE Terminal 2F — Bustling TSA Security: Dense Serpentine Ropes, Moms w/ Strollers, Kids, Bags, Police & Scanners!',
    view: [-786.8, 8.6, -468.5, -798.5, 6.2, -476.0, 15.8],
    interiorId: 'airport-terminal',
    interiorFloor: 1,
  },
  {
    name: '18_terminal_2f_food_court.png',
    label: 'INSIDE Terminal 2F — 124m Grand International Food Court, Coffee Shops, Newsstand & Diners!',
    view: [-823.0, 7.6, -490.0, -815.0, 6.2, -522.0, 15.8],
    interiorId: 'airport-terminal',
    interiorFloor: 1,
  },
  {
    name: '19_baggage_feeder_junction.png',
    label: 'CLOSE-UP 1F Baggage Claim — Seamless Carousel 1 Feeder-to-Oval Junction & Wall Vinyl Curtains',
    view: [-821.2, 2.35, -501.4, -826.5, 0.72, -506.4, 15.8],
    interiorId: 'airport-terminal',
    interiorFloor: 0,
  },
  {
    name: '20_tarmac_belt_loader_cargo.png',
    label: 'OUTDOOR TARMAC — Gate A1 787 Aft Belly, Mobile Belt-Loader Truck & Covered Baggage Cart Unloading!',
    view: [-878.0, 4.6, -505.5, -894.0, 1.8, -521.0, 15.8],
  },
  {
    name: '21_baggage_handling_bay.png',
    label: 'OUTDOOR AIRSIDE — Baggage Handling Bay 1 Close-Up: Ramp Worker Lifting Bag off Docked Cart onto Belt!',
    view: [-840.2, 2.0, -509.2, -836.6, 1.0, -505.4, 15.8],
  },
  {
    name: '22_fids_ticketing_screens.png',
    label: 'CLOSE-UP 1F Ticketing — Live Real-Time Departures FIDS Board & Local Airport Clock!',
    view: [-789.8, 2.15, -462.5, -794.8, 2.05, -462.5, 15.8],
    interiorId: 'airport-terminal',
    interiorFloor: 0,
  },
  {
    name: '23_gate_a1_deplaning_crowd.png',
    label: 'INSIDE 2F Gate A1 — Live Gate Podium (SC-302 DEPLANING) & Messy Arriving Passenger Wave!',
    view: [-836.5, 7.2, -523.5, -847.5, 6.2, -526.5, 15.8],
    interiorId: 'airport-terminal',
    interiorFloor: 1,
  },
  {
    name: '24_gate_b1_boarding_crowd.png',
    label: 'INSIDE 2F Gate B1 — Live Gate Podium (SC-881 NOW BOARDING) & Messy Boarding Queue + Sprinters!',
    view: [-834.5, 7.2, -435.5, -847.0, 6.2, -438.5, 15.8],
    interiorId: 'airport-terminal',
    interiorFloor: 1,
  },
  {
    name: '25_tsa_body_scanner_closeup.png',
    label: 'CLOSE-UP 2F TSA Lane 1 — Millimeter-Wave Body Scanner, X-Ray Belt Trays, Glass Barriers & Police!',
    view: [-793.8, 6.9, -464.5, -798.8, 6.2, -461.2, 15.8],
    interiorId: 'airport-terminal',
    interiorFloor: 1,
  },
  {
    name: '26_intl_passport_control.png',
    label: 'INSIDE Terminal 2F — Dedicated International Terminal Passport Control Booths, Ropes & Border Officers!',
    view: [-823.2, 7.8, -451.0, -833.5, 6.4, -454.5, 15.8],
    interiorId: 'airport-terminal',
    interiorFloor: 1,
  },
  {
    name: '28_port_terminal_aerial.png',
    label: 'Port Sol Container Terminal — Aerial: STS Cranes, Berthed Ship, RTG Yard & Rail Spur',
    view: [-475, 60, 415, -475, 4, 272, 11.5],
  },
  {
    name: '29_port_quay_cranes.png',
    label: 'Port Sol Quay — Ship-to-Shore Cranes Working the Berthed Container Ship',
    view: [-365, 9, 268, -480, 14, 295, 11.5],
  },
  {
    name: '32_port_yard_truck.png',
    label: 'Port Sol West Fence — Warehouse B3, Exchange Plaza & West Yard Blocks (Central Gate Road)',
    view: [-614, 12, 196, -555, 2, 242, 11.5],
  },
  {
    name: '33_town_aerial.png',
    label: 'North Plains Town Aerial — Palmetto Estates (gated) & Sunset Village Trailer Park split by the Boulevard',
    view: [-200, 150, -780, -200, 0, -1120, 15],
  },
  {
    name: '34_expressway.png',
    label: 'Biscayne Expressway — 8-Lane Divided Highway with Median Barrier & Sound Walls',
    view: [-160, 14, -520, -205, 2, -640, 15.5],
  },
  {
    name: '35_palmetto_gate.png',
    label: 'Palmetto Estates Gate — Guardhouse, Barrier Arm & Stucco Perimeter Wall',
    view: [-224, 6, -1058, -196, 2.5, -1100, 15.5],
  },
  {
    name: '36_sunset_village.png',
    label: 'Sunset Village Trailer Park — Gravel Streets, Chain-Link Fence & Manufactured Homes',
    view: [-330, 10, -940, -395, 1.5, -1005, 15.5],
  },
  {
    name: '37_palmetto_street.png',
    label: 'Palmetto Estates Street — Mansion Fronts, Driveways to the Street, Hedges, Sidewalks & Mailboxes',
    view: [-468, 6, -1186, -490, 3, -1134, 15.5],
  },
  {
    name: '38_palmetto_culdesac_pond.png',
    label: 'Palmetto Estates Green Belt — Cul-de-Sac Bulb & Island, Retention Pond, Rear Row',
    view: [-240, 45, -1175, -240, 0, -1300, 15],
  },
  {
    name: '39_sunset_village_fence.png',
    label: 'Sunset Village West Fence — Chain-Link Mesh, Utility Poles & Trailer Rows',
    view: [-550, 5, -984, -498, 1.5, -992, 15.5],
  },
  {
    name: '40_bike_cruiser_rider.png',
    label: 'Bike Rider — Cruiser: Feet on Pedals, Hands on Grips, Torso Over the Bars',
    view: [0, 1.5, 0, 0, 0.85, 0, 16.6],
    bikeKind: 'bike_cruiser',
  },
  {
    name: '41_bike_road_rider.png',
    label: 'Bike Rider — Road Aero: Flat Back, Hands on Drops, Pedalling',
    view: [0, 1.5, 0, 0, 0.85, 0, 16.6],
    bikeKind: 'bike_road',
  },
  {
    name: '42_bike_theft_lockpick.png',
    label: 'Bike Theft — Rack-Locked Bike: Player Mid-Lockpick With Progress Prompt',
    view: [0, 1.6, 0, 0, 0.8, 0, 16.6],
    bikeTheft: true,
  },
  {
    name: '27_tsa_queue_phone_gap.png',
    label: 'CLOSE-UP 2F TSA Serpentine Queue — Real Stop-and-Go Line, Phone-Distracted Travelers w/ Glowing Phones, Stroller & Kids!',
    view: [-787.2, 7.3, -472.5, -791.2, 6.1, -464.0, 15.8],
    interiorId: 'airport-terminal',
    interiorFloor: 1,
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
      (s) =>
        s.bikeTheft
          ? window.__solcoastInspect.setBikeTheftView(s.view[6])
          : s.bikeKind
            ? window.__solcoastInspect.setBikeView(s.bikeKind, s.view[6])
          : window.__solcoastInspect.setView(
          s.view[0],
          s.view[1],
          s.view[2],
          s.view[3],
          s.view[4],
          s.view[5],
          s.view[6],
          s.interiorId ?? null,
          s.interiorFloor ?? 0,
        ),
      shot,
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
  server.kill('SIGKILL');
  process.exit(process.exitCode ?? 0);
}
