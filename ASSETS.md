# Assets

Sol Coast code is MIT-licensed ([LICENSE](LICENSE)).

## Art

There are no model files, textures, photographs or motion captures in the game. Every building, car, boat, plane, person, tree, prop, room and sky is drawn by TypeScript in [`src/art`](src/art) and [`src/world/sky.ts`](src/world/sky.ts) when the game loads, and is covered by the MIT licence like the rest of the code.

## Audio (`public/assets/audio/`)

- **`police/*.mp3`** — radio calls and effects made by `scripts/generate-police-audio.py`
- **`voices/*.mp3`** — character lines made by `scripts/generate-npc-voices.py`

Both use Microsoft Edge neural voices through [`edge-tts`](https://github.com/rany2/edge-tts), then `ffmpeg`, `numpy` and `scipy` for mastering.
