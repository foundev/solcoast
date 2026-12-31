# Sol Coast

A Miami-inspired open world to drive and explore on foot, built with **TypeScript**, **Three.js** and **Vite**. All of its art is drawn by code: there are no model or texture files.

## Features

- **A coastal city of distinct neighborhoods**, each with its own buildings, paving, trees, street lamps and colours
  - **Ocean Drive & Sol Beach**: pastel Art Deco hotels with neon names, a boardwalk, a pier and a long beach
  - **Downtown Biscayne** and the **Neon Strip**: glass towers, clubs and marquees
  - **Coral Heights**: arcaded Spanish houses with tiled roofs. **Wynwood**: painted warehouses. **Coconut Grove**: wooden cottages under banyans
  - **North Beach**: white wave-shaped resorts. **Sunset Hills**: flat-roofed villas with pools. **Bayview**: bright gabled terraces under maples. **North Highlands**: stepped apartment blocks
  - **Key Sol, Starlight Key, Emerald Cay and Pelican Reef**: four islands with villas, thatched huts, a domed casino, and a lighthouse and fishing shacks
  - **Everglade Edge, Port Sol, the airport, Palmetto Estates and Sunset Village**: roadside motels, container docks, a working terminal, mansions and a trailer park
- **22 venues to walk into**, from the Hotel Solaire to the airport, each with its own look
- **Seamless Driving & On-Foot Exploration**
  - Start in your **Solstice GT** coupe, or take any other car, bicycle or boat you find around the city.
  - Arcade-sim driving physics with speed-sensitive steering, handbrake drifting (`Space`), dynamic suspension pitch/roll, headlights (`L`), horn (`H`), and 6 metallic Miami paint finishes (`P`).
  - Press `E` anytime to hop out and explore beaches, sidewalks, Palm Plaza, marina docks, and South Pier on foot (walk, sprint, jump, orbit camera).
- **Open-World Missions**
  - Talk to anyone with a golden marker and press `E` to take a job — including coastal checkpoint races, timed neon courier runs, on-foot beachfront exploration, hybrid drive-and-run pier drops, and vehicle-specific valet deliveries.
  - Press `M` anytime to set your minimap GPS to the nearest mission.
- **Persistent World State**
  - Automatically saves to `localStorage` (every 15s, on enter/exit car, on mission complete, on paint change, and on exit — plus `F5` quick save and JSON export in the `Esc` menu).
  - Persists your exact position, whether you are on foot or driving, where every vehicle was parked, custom paint finishes, odometer mileage, cash, rank, discovered districts, completed missions & best times, and time of day.

## Quick Start

```bash
npm install
npm run dev
```

Open the local URL printed by Vite (default `http://localhost:5173`).

## Controls

| Input | Action |
|---|---|
| `W A S D` / Arrows | Drive / Move on foot |
| `Space` | Handbrake Drift (in car) / Jump (on foot) |
| `Shift` | Sprint (on foot) |
| `E` / `F` | Enter or Exit car / Start Mission at beacon |
| Mouse drag + Wheel | Orbit camera / Zoom |
| `C` | Cycle camera angle (Chase / Far / Hood) |
| `M` | Set minimap GPS to nearest mission |
| `X` | Cancel active mission |
| `T` | Cycle Time of Day (Golden Hour / Neon Night / Dawn / Midday) |
| `P` | Repaint current vehicle |
| `L` | Toggle headlights |
| `H` | Horn |
| `U` | Toggle procedural audio |
| `F5` | Quick Save |
| `Esc` | Pause / World Menu (Missions, Export Save, Reset World) |

## Scripts

```bash
npm test                              # Vitest suite: world, art, driving, missions, saves
npm run build                         # Type-check and build
node scripts/visual-inspect.mjs       # Photograph every neighborhood and venue (after a build)
```

With `npm run dev` running, open `/art-lab.html` to fly around the city without playing the game.

## License & Assets

Code and art are MIT-licensed, see [LICENSE](LICENSE). The voice lines are described in [ASSETS.md](ASSETS.md).
