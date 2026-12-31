# Sol Coast — Agent & Contributor Engineering Guide

This guide documents the Sol Coast development environment, how its art is made, the voice generation workflow, map/interior/mission conventions, and verification standards for AI coding agents and human contributors.

---

## 1. Quick-Start Tooling Bootstrap (Fresh / Disposable Containers)

In fresh Linux containers (such as Mjolnir), run the one-command bootstrap script before building, running tests or generating voices:

```bash
bash scripts/setup-tools.sh
```

What `scripts/setup-tools.sh` installs & verifies:
- **Node.js 22 LTS + npm** (Vitest 5 requires Node `>= 22.12`)
- **ffmpeg** (audio mastering, radio bandpass DSP, and MP3 encoding)
- **Python 3 + private virtualenv** at `~/.cache/solcoast/venv` (`chmod 700`) with `edge-tts`, `numpy`, `scipy`, and `pillow`
  - Exposed on `PATH` as `solcoast-python` and `edge-tts`
- **Project npm dependencies** (`node_modules/`)

Useful flags:
```bash
bash scripts/setup-tools.sh --check             # Print tool status without installing
bash scripts/setup-tools.sh --with-playwright   # Also install Playwright + headless Chromium for visual-inspect.mjs
```

> **Note:** All external tool caches live in user-private `~/.cache/solcoast/*` (`0700`) — never in world-writable `/tmp`.

---

## 2. Core Dev, Test & Build Commands

```bash
npm run dev          # Vite dev server
npm run typecheck    # Strict TypeScript check (tsc --noEmit)
npm test             # Run full Vitest suite (world, missions, pursuit, combat, simulation, graphics, security)
npm run build        # Production check + Vite bundle (tsc --noEmit && vite build)
node scripts/visual-inspect.mjs [outDir]  # Photographs every neighborhood and venue (after a build; requires --with-playwright)
```

Always run `npm run typecheck && npm test && npm run build` before committing.

---

## 3. Art

All art is TypeScript in `src/art/`, built when the game loads. There are no model, texture or photo files, and none should be added. Shapes are flat-coloured, seeded by name (so a building looks the same on every visit), and merged into shared meshes.

- **`meshKit.ts`** is the drawing kit: `quad`, `poly`, `box`, `bevel`, `round`, `rod`, `ball` and so on, written into a `Kits` object with one list per surface (`solid`, `glass`, `glow`, `room` for lit windows, `leaf`, `pool`, `clear`). `surfaces.ts` holds their materials. Use `model(...)` for something that moves; draw into `Cells.at(x, z)` for something that never does.
- **Neighborhoods must not look alike.** `neighborhoods.ts` gives each district its own building type, paving, road colour, kerb, lamps, trees and street-furniture colours. The builders are in `decoHotel.ts`, `tower.ts`, `lowrise.ts` and `outskirts.ts`. Buildings in the same neighborhood must differ too; `tests/art.test.ts` checks both.
- **Walls:** build them from `storey`, `face`, `slab` and `spread` in `facade.ts`, which cut real window openings.
- **Venues:** exteriors are themes in `landmarks.ts`; rooms take their floors, walls and colours from `roomLooks.ts` and are built by `rooms.ts`. Furniture and props are in `src/art/props/` — add a kind to `PropKind` and it can be used in `interiors.ts`. Built-ins that belong to one venue go in `roomSets.ts` (the police station's are in `precinct.ts`), with matching `colliders` in the venue. An NPC with `seated: true` sits, so give them a chair or bench.
- **Vehicles** (`vehicles.ts`, `carBody.ts`, `boats.ts`, `aircraft.ts`) and **people** (`people.ts`, `skeleton.ts`, `src/entities/walker.ts`) face **-Z**; props face **+Z**. Everything stands on `y = 0`. Boats have the keel at 0 and are placed lower by the entity code.
- **Ground:** `ground.ts` and `street.ts`; planting comes from `planLandscape` in `src/world/landscaping.ts`, which keeps plants off roads, doors and mission starts.
- **Lights:** rooms and street lamps share the eight lights in `lampPool.ts`. Don't add others.
- **Sky:** `src/world/sky.ts`, a shader with no photos.

Look at your work in the real game at Ultra, not only in tests: `node scripts/visual-inspect.mjs --filter=<name>` photographs places, and `/art-lab.html` under `npm run dev` shows the city without the game.

---

## 4. Neural TTS Voice-Over & SFX Pipeline

Sol Coast uses **Microsoft Edge Neural TTS (`edge-tts`)** + **`ffmpeg` / `numpy` / `scipy`** DSP mastering to generate lightweight, cached MP3 voice lines and SFX loops — loaded lazily on demand in the browser with zero upfront bundle bloat.

### Audio Directories & Scripts
- **Police Radio & SFX** (`public/assets/audio/police/*.mp3`):
  ```bash
  solcoast-python scripts/generate-police-audio.py
  ```
  Applies authentic Motorola police-radio bandpass (`360–3150 Hz`), dynamic compression, subtle carrier static, and MDC-1200 key-up/squelch tail.
- **NPC Character Dialogue & Mission Voices** (`public/assets/audio/voices/*.mp3`):
  ```bash
  solcoast-python scripts/generate-npc-voices.py
  ```
  Generates character-cast neural TTS MP3s (`64 kbps` mono `24 kHz`, ~18–35 KB per line) for mission givers (greetings, mission accept briefings, local intel, and turn-ins/completions) and venue hosts, plus a manifest/registry consumed by `src/core/audio.ts` and `src/ui/npcDialogue.ts`.
  - Pass `--only <stem1,stem2>` to regenerate specific lines quickly without re-synthesizing unchanged files.
  - Existing MP3s are skipped by default unless `--force` is passed (idempotent & fast incremental runs).

### Adding New Voice Lines
1. Add or update the mission giver / NPC dialogue text in `src/systems/missions.ts`, `src/systems/missionsExtra.ts`, or `src/world/interiors.ts`.
2. Run `solcoast-python scripts/generate-npc-voices.py` (it extracts dialogue definitions directly or uses the voice casting map so text and audio never drift out of sync).
3. Verify the generated MP3s exist in `public/assets/audio/voices/` and commit them alongside code changes.

---

## 5. Architecture & Strict World Invariants

All automated tests in `tests/` enforce strict spatial, gameplay, and integrity invariants. Respect these whenever expanding the map, interiors, or missions:

### Map, Districts & Buildings (`src/world/cityData.ts`, `src/art/city.ts`)
- **Road clearance:** Every building and every outdoor mission giver MUST satisfy `isOnRoad(x, z) === false` / `isPointOnRoad(x, z, blueprint.roads) === false` and `isDeepWater(x, z) === false`.
- **Roads lead somewhere:** a road ends at another road or a turning circle (`TOWN_TURNAROUNDS`), never at a wall, and nothing solid or paved stands on it (`tests/roads.test.ts`). Use `avenueHalfWidth(ax, z)` for kerb positions: the expressway is wider than the other avenues.
- **Terrain flattening:** Every new mainland enterable building MUST add an entry to `TERRAIN_FLAT_PADS` in `src/world/cityData.ts` so its storefront sits flush on level ground (`getTerrainHeight(x, z) === 0`).
- **Building colliders:** Every enterable storefront must bolt flush onto a real `BuildingSpec` in `blueprint.buildings` (verified by `tests/world.test.ts`), with matching exterior `colliders` in `cityData.ts`.
- **Traffic graph:** Do not remove or disconnect existing `trafficNodes` — `tests/world.test.ts` and `tests/simulation.test.ts` assert zero traffic deadlocks across 1,200 frames.

### Enterable Interiors (`src/world/interiors.ts`)
- Add the new ID to the `InteriorId` union in `src/world/interiors.ts`.
- Every interior must have:
  - Dry sidewalk `entranceX, entranceZ` matching its exterior building facade
  - At least **3 connected walkable rooms** with doorways aligning cleanly on shared walls
  - Named `InteriorNpcDef` entries (avoid overlapping prop/wall AABBs)
  - A look in `src/art/roomLooks.ts` and `props` of kinds that exist in `src/art/props`
- Update any interior count assertions or add dedicated coverage in `tests/world.test.ts`.
- **Locked doors:** give an `InteriorDoorDef` a `requiredKeycard` and a `lockedPrompt` that says who it is for; `barred` makes it a sliding cell door.
- **Police station rules** live in `src/systems/precinctLaw.ts`: who may pass which door, how officers answer an assault or trespass, the wait in Cell 2 after an arrest, and the escorts. Every arrest goes through `bookIntoCell` in `main.ts`. Officers find their way with `VenueNav` (`src/world/venueNav.ts`), so keep a clear path from each room to the lobby. `tests/precinct.test.ts` walks these routes.

### The Arena (`src/world/arenaSite.ts`, `src/world/arenaInside.ts`)
- **Outside:** `arenaSite.ts` is the one source for the building, the five-level garage, the car parks and every parking space; `arenaOutside.ts` and `parkedCars.ts` draw from it. Its ground lies at 0.35, not 0.
- **Floors above the ground:** `getGroundHeight(x, z, y)` takes the height of whoever is asking; leave `y` out and you get the ground under the garage. A collider with a `level` only stops things at that height. Compare heights before letting two things touch.
- **Inside:** the hall is one room open through all floors (`openPlan`), so the venue has its own `rise` (steps), `floorAfter` (stairs) and `solidAt` (seats, rails, gates). NPCs who are off tonight are `away`: skip them.
- **Nights:** `src/systems/arenaShow.ts` holds the week's programme and moves the show; `src/systems/arenaLaw.ts` holds tickets, passes, bag searches and who is thrown out.
- **The crowd** (`src/art/arenaBowl.ts`) is dressed by `outfit()` from photos of real games. Most people wear plain clothes, about a quarter wear the team's.
- **Mission steps** upstairs need `interiorFloor`; steps on a garage deck need `minY`.
- `tests/arena.test.ts` walks the routes, drives to the roof and tries the rules.

### Missions (`src/systems/missions.ts`, `src/systems/missionsExtra.ts`, `src/systems/missionNpcs.ts`)
- Every mission must have a globally unique `id` and unique `giver.npcId`.
- **Zero road-middle starts:** Outdoor `startX, startZ` must sit on sidewalks, boardwalks, plazas, parks, docks, or islands (`!isPointOnRoad` & `!isDeepWater`).
- **Indoor mission givers:** Set `giver.indoorVenueId` to a valid `InteriorId` and `giver.npcId` to an existing `InteriorNpcDef.id` in that venue; set `startX, startZ` to the venue's `entranceX, entranceZ`.
- **Vehicle requirements:** Any `requireVehicleId` must exist in `DEFAULT_VEHICLES` (`src/entities/vehicle.ts`).
- **Wanted level triggers:** `triggerHeatLevel` supports `0` (clear) through `5` (Air-1 helicopter citywide lockdown).

### Security & Networking (`tests/security.test.ts`, `scripts/lib/safe-net.mjs`)
- Never use `innerHTML` with untrusted/dynamic strings in UI controllers (`npcDialogue.ts`, `questJournal.ts`, `hud.ts`); use `textContent` and DOM APIs.
- Keep local save serialization bounded and strictly validated (`src/systems/persistence.ts`).

---

## 6. Git Workflow

- Verify with `npm run typecheck && npm test && npm run build`.
- Ensure all newly generated `.mp3` files in `public/assets/` are staged (`git add`) so nothing is lost across container checkpoints.
- Use clear conventional commit messages (e.g., `feat(voices): ...`, `feat(world): ...`, `chore(tooling): ...`).
