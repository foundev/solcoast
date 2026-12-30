# Sol Coast — Agent & Contributor Engineering Guide

This guide documents the Sol Coast development environment, 3D Blender asset pipeline, neural TTS voice generation workflow, map/interior/mission conventions, and verification standards for AI coding agents and human contributors.

---

## 1. Quick-Start Tooling Bootstrap (Fresh / Disposable Containers)

In fresh Linux containers (such as Mjolnir), run the one-command bootstrap script before building, running tests, sculpting 3D models, or generating neural TTS voices:

```bash
bash scripts/setup-tools.sh
```

What `scripts/setup-tools.sh` installs & verifies:
- **Node.js 22 LTS + npm** (Vitest 5 requires Node `>= 22.12`)
- **Blender 4.0.2+** (headless `--background --python` 3D mesh, PBR material, skeletal animation, and Draco GLB export)
- **ffmpeg** (audio mastering, radio bandpass DSP, and MP3 encoding)
- **Python 3 + private virtualenv** at `~/.cache/solcoast/venv` (`chmod 700`) with `edge-tts`, `numpy`, `scipy`, and `pillow`
  - Exposed on `PATH` as `solcoast-python` and `edge-tts`
- **GLB Optimizer** (`@gltf-transform/core`, `@gltf-transform/extensions`, `@gltf-transform/functions`, `draco3dgltf`, `meshoptimizer`) at `~/.cache/solcoast/gltf-opt` (`chmod 700`)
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
node scripts/visual-inspect.mjs [outDir]  # Headless WebGL screenshot audit (requires --with-playwright)
```

Always run `npm run typecheck && npm test && npm run build` before committing.

---

## 3. Blender 3D Asset Pipeline

All custom 3D props, landmark buildings, police fleet vehicles, staff uniforms, and skeletal combat animations are generated reproducibly with headless Blender Python scripts in `scripts/generate-blender-*.py`.

### Running a Blender Generator
```bash
blender --background --python scripts/generate-blender-<name>.py
```

### Key Blender Conventions (Blender 4.0.2+ Compatible)
1. **Material nodes:** Always set `mat.use_nodes = True` before accessing `mat.node_tree.nodes.get("Principled BSDF")` (required in Blender 4.0; optional in 5.x).
2. **Coordinate orientation & grounding:**
   - Ground every static prop/building cleanly at `min_z = 0` in Blender (Z-up in Blender maps to Y-up in glTF/Three.js).
   - Vehicles & watercraft face **`-Z` forward** in Three.js (`+Y` or `-Y` in Blender depending on exporter — verify bounding boxes & forward axis when exporting).
   - Enable smooth shading + `BEVEL` modifiers (`angle_limit = 32°`) on hard-surface props so silhouettes catch PBR specular highlights cleanly.
3. **Draco GLB Export & Post-Compression:** Always export with Draco compression enabled so assets stay tiny for WebGL:
   ```python
   bpy.ops.export_scene.gltf(
       filepath=out_path,
       export_format="GLB",
       export_apply=True,
       export_draco_mesh_compression_enable=True,
       export_draco_mesh_compression_level=6,
       export_normals=True,
       export_materials="EXPORT",
   )
   ```
   > **Debian/Ubuntu DFSG Blender note:** Distro `blender 4.0.2+dfsg` omits `libextern_draco.so`. After exporting new GLBs with Blender on Linux, always run `node scripts/compress-props.mjs public/assets/props/<new1>.glb ...` (uses `~/.cache/solcoast/gltf-opt` with `draco3dgltf`) to merge draw calls and achieve ~85% Draco size savings.
4. **Wiring New Props/Models into Three.js:**
   - Add the new prop key to `InteriorPropKind` and `PROP_FILES` in `src/world/assets.ts` (props live in `public/assets/props/*.glb`, vehicles/avatars/staff in `public/assets/models/*.glb`, building kits in `public/assets/buildings/*.glb`).
   - Use `optimize-glbs.mjs` (`node scripts/optimize-glbs.mjs`) when optimizing raw third-party CAD vehicle/boat GLBs.
   - Update `ASSETS.md` if adding third-party licensed assets.

### Existing Blender Scripts
- `scripts/generate-blender-police.py` — SCPD SUV, Interceptor, Air-1 Helicopter, and rigged Police Officer
- `scripts/generate-blender-staff.py` — Rigged uniform staff NPCs (concierge, bellhop, maid, bartender, waiter, security)
- `scripts/generate-blender-combat-anims.py` — 67-bone skeletal melee animation clips
- `scripts/generate-blender-interiors-v2.py` / `v3.py` / `v4.py` — Bespoke interior furnishings, heist props, and landmark equipment
- `scripts/generate-blender-buildings.py`, `hotel.py`, `fountains.py`, `beach.py`, `street.py`, `props.py` — Architectural landmarks & world props
- `scripts/generate-blender-foliage.py` + `scripts/pack-foliage.py` — Tree, hedge and palm sprites used by `src/world/foliage.ts`

### Surfaces, Skies & Planting
- **Building walls:** get materials from `WallMaterialLibrary` (`src/world/wallMaterials.ts`); per-venue finishes are in `src/world/venueExteriors.ts`. Textures map at real-world scale, so don't set UV repeats.
- **Venue walls:** choose `wallPbr` / `wallTint` per room in `interiors.ts`. Patterned coverings come from `scripts/generate-wall-coverings.py`, pictures from `scripts/generate-wall-art.py`.
- **Tarmac:** use `createTarmac(brightness)` in `cityBuilder.ts` for lots and decks.
- **Planting:** add gardens and groves in `cityData.ts`; `planLandscape` keeps plants off roads, doors and mission starts (`tests/landscaping.test.ts`).
- **Skies:** `scripts/build-skies.py`; the numbers it prints go into `SKY_PHOTOS` in `src/world/sky.ts`.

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

### Map, Districts & Buildings (`src/world/cityData.ts`, `src/world/cityBuilder.ts`)
- **Road clearance:** Every building and every outdoor mission giver MUST satisfy `isOnRoad(x, z) === false` / `isPointOnRoad(x, z, blueprint.roads) === false` and `isDeepWater(x, z) === false`.
- **Terrain flattening:** Every new mainland enterable building MUST add an entry to `TERRAIN_FLAT_PADS` in `src/world/cityData.ts` so its storefront sits flush on level ground (`getTerrainHeight(x, z) === 0`).
- **Building colliders:** Every enterable storefront must bolt flush onto a real `BuildingSpec` in `blueprint.buildings` (verified by `tests/world.test.ts`), with matching exterior `colliders` in `cityData.ts`.
- **Traffic graph:** Do not remove or disconnect existing `trafficNodes` — `tests/world.test.ts` and `tests/simulation.test.ts` assert zero traffic deadlocks across 1,200 frames.

### Enterable Interiors (`src/world/interiors.ts`)
- Add the new ID to the `InteriorId` union in `src/world/interiors.ts`.
- Every interior must have:
  - Dry sidewalk `entranceX, entranceZ` matching its exterior building facade
  - At least **3 connected walkable rooms** with doorways aligning cleanly on shared walls
  - Named `InteriorNpcDef` entries (avoid overlapping prop/wall AABBs)
  - Appropriate lighting, PBR floor/wall materials, and Blender `props`
- Update any interior count assertions or add dedicated coverage in `tests/world.test.ts`.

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
- Ensure all newly generated `.glb` and `.mp3` assets in `public/assets/` are staged (`git add`) so nothing is lost across container checkpoints.
- Use clear conventional commit messages (e.g., `feat(voices): ...`, `feat(world): ...`, `chore(tooling): ...`).
