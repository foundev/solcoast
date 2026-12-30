# Third-Party 3D & PBR Assets

Sol Coast code is MIT-licensed ([LICENSE](LICENSE)). The bundled 3D models, motion-capture animations, sky photographs, and photographic PBR textures in `public/assets/` retain their respective creators' licenses and attributions:

## 3D Models & Motion-Capture Animations

- **`public/assets/models/ferrari.glb`** — Ferrari 458 Italia 3D model by **vicent091036** (via Three.js examples / Sketchfab).
  - License: **CC BY 4.0** (Creative Commons Attribution 4.0 International).
- **`public/assets/models/car_spyder.glb`, `car_gt.glb`, `car_ev.glb`, `car_suv.glb`, `car_taxi.glb`, `car_coupe.glb`, `car_jdm.glb`** — 7 additional 3D car models (Convertible Roadster, Grand Tourer Coupe, Electric Hatchback, Compact SUV, City Taxi, Two-Door Coupe, 1990s JDM Sports Coupe) from the **Innerscene 3D Library**, optimized & Draco-compressed for WebGL.
  - License: **CC0 1.0 (Public Domain)**.
- **`public/assets/models/boat_speedboat.glb`, `boat_cruiser.glb`, `boat_sailboat.glb`, `boat_motorboat.glb`, `boat_watertaxi.glb`, `boat_cruiseship.glb`** — 6 3D watercraft models (Speedboat, Cabin Cruiser, 8m Sailing Yacht, Outboard Motorboat, Water Taxi, Atlantic Cruise Liner) from the **Innerscene 3D Library**, optimized & Draco-compressed for WebGL.
  - License: **CC0 1.0 (Public Domain)**.
- **`public/assets/models/avatar_5.glb`** — Exclusive street-tough protagonist avatar (black sleeveless tank, distressed black jeans, beard, equipped with dark street shades & gold Cuban chain) from **Ready Player Me** (`readyplayerme/animation-library-demo`).
- **`public/assets/models/avatar_1..4.glb`, `avatar_6.glb`, `avatar_7.glb`** — 6 base Ready Player Me civilian avatars styled into 50+ distinct Miami locals across all 8 districts (`readyplayerme/animation-library-demo` and `met4citizen/TalkingHead`, MIT).
  - License: **MIT / Ready Player Me Sample Assets**.
- **`public/assets/animations/anim_idle.glb`, `anim_walk.glb`, `anim_walk2.glb`, `anim_walk_f.glb`, `anim_walk_f2.glb`, `anim_run.glb`, `anim_jump.glb`** — Studio optical motion-capture locomotion animations (`M_Standing_Idle_001`, `M_Walk_001`, `M_Walk_002`, `F_Walk_002`, `F_Walk_003`, `M_Run_001`, `M_Jog_Jump_001`) from **Ready Player Me Animation Library** (`readyplayerme/animation-library`).
  - License: **MIT License**.

## Skies (`public/assets/skies/`)

Upper halves of three "Pure Sky" panoramas from **Poly Haven**, **CC0 1.0 (Public Domain)**, colour-graded by `scripts/build-skies.py`. Reflections and ambient light are derived from the same photo.

- **`midday.jpg`** — *kloofendal_48d_partly_cloudy_puresky*
- **`sunset.jpg`** — *evening_road_01_puresky*
- **`night.jpg`** — *qwantani_moon_noon_puresky*

## Photographic PBR Textures (`public/assets/textures/`)

Diffuse, OpenGL normal and roughness maps, all **CC0 1.0 (Public Domain)**.

From **Poly Haven**:

- **`asphalt_*`** — *Asphalt 02*; **`wood_*`** — *Wood Planks*; **`concrete_*`** — *Concrete Floor 02*; **`sidewalk_*`** — *concrete_pavement_02*; **`paver_stone_*`** — *cobblestone_floor_02*; **`paver_brick_*`** — *brick_pavement_02*; **`roof_tile_*`** — *clay_roof_tiles*; **`bark_*`** — *bark_brown_02*
- **Building walls** — `ext_stucco_*` *white_stucco*, `ext_stucco_rough_*` *beige_wall_002*, `ext_stone_*` *stone_tile_wall*, `ext_concrete_*` *concrete_wall_008*, `ext_brick_*` *red_brick*, `ext_brick_painted_*` *whitewashed_brick*, `ext_siding_*` *exterior_wall_cladding_03*
- **Venue walls and floors** — `int_marble_*` *marble_01*, `int_parquet_*` *herringbone_parquet*, `int_brick_*` *whitewashed_brick*, `int_plaster_*` *beige_wall_001*, `int_terracotta_*` *patterned_terracotta_tiling*, `int_tile_white_*` *long_white_tiles*, `int_concrete_*` *concrete_wall_008*, `int_wood_panel_*` *oak_veneer_01*, `int_stone_*` *stone_tile_wall*
- **`foliage_atlas.webp`** — rendered in Blender from *shrub_01* and *shrub_04*

From **ambientCG**: **`grass_*`** — *Grass004*; **`sand_*`** — *Ground080*

## Made for Sol Coast (MIT)

- `int_deco_*`, `int_palm_*`, `int_beadboard_*`, `int_slat_*` wall coverings — `scripts/generate-wall-coverings.py`
- `wall_art.webp`, the framed pictures in venues — `scripts/generate-wall-art.py`
- `foliage_frond.webp`, the palm frond — `scripts/generate-blender-foliage.py`

## Re-fetching Assets

```bash
node scripts/fetch-assets.mjs
node scripts/fetch-interior-textures.mjs --download && node scripts/fetch-interior-textures.mjs --optimize  # ext_* and int_*
solcoast-python scripts/fetch-ground-textures.py   # grass_* and sand_*
solcoast-python scripts/build-skies.py
```
