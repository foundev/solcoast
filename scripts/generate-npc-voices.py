"""
Generates character-cast Microsoft Edge Neural TTS voice-over MP3s for ALL Sol Coast
mission givers (greeting, mission accept send-off, and local intel answer) PLUS key
mission/venue callouts into:
  public/assets/audio/voices/*.mp3
and generates the TypeScript manifest:
  src/core/voiceManifest.ts

Requires:
  - edge-tts, ffmpeg (installed via `bash scripts/setup-tools.sh`)

Run:
  solcoast-python scripts/generate-npc-voices.py
  solcoast-python scripts/generate-npc-voices.py --force
  solcoast-python scripts/generate-npc-voices.py --only port-viktor_greet,port-viktor_accept
"""
import argparse
import asyncio
import hashlib
import os
import re
import subprocess
import sys
import tempfile
import edge_tts

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.normpath(os.path.join(SCRIPT_DIR, ".."))
VOICES_DIR = os.path.join(REPO_ROOT, "public", "assets", "audio", "voices")
MANIFEST_PATH = os.path.join(REPO_ROOT, "src", "core", "voiceManifest.ts")
os.makedirs(VOICES_DIR, exist_ok=True)

MISSION_FILES = [
    os.path.join(REPO_ROOT, "src", "systems", "missions.ts"),
    os.path.join(REPO_ROOT, "src", "systems", "missionsExtra.ts"),
    os.path.join(REPO_ROOT, "src", "systems", "missionsExpansion.ts"),
]

# Diverse neural voice casts for Sol Coast's cosmopolitan Miami cast
FEMALE_VOICES = [
    ("en-US-AvaNeural", "+4%"),
    ("en-US-EmmaNeural", "+3%"),
    ("en-US-AriaNeural", "+5%"),
    ("en-US-JennyNeural", "+4%"),
    ("en-US-MichelleNeural", "+3%"),
    ("en-GB-SoniaNeural", "+2%"),
    ("en-AU-NatashaNeural", "+4%"),
    ("en-CA-ClaraNeural", "+3%"),
]

MALE_VOICES = [
    ("en-US-AndrewNeural", "+4%"),
    ("en-US-BrianNeural", "+3%"),
    ("en-US-GuyNeural", "+5%"),
    ("en-US-ChristopherNeural", "+2%"),
    ("en-US-EricNeural", "+4%"),
    ("en-US-SteffanNeural", "+3%"),
    ("en-US-RogerNeural", "+2%"),
    ("en-GB-RyanNeural", "+3%"),
    ("en-AU-WilliamNeural", "+4%"),
]

# Explicit casting hints for recognizable character personas & international accents
SPECIAL_VOICE_MAP = {
    "wynwood-curator": ("en-GB-RyanNeural", "+2%"),
    "obs-henrik": ("en-GB-RyanNeural", "+0%"),
    "obs-celeste": ("en-GB-SoniaNeural", "+2%"),
    "pelican-mireya": ("en-US-AriaNeural", "+4%"),
    "port-viktor": ("en-US-RogerNeural", "+0%"),
    "grove-paloma": ("en-US-AvaNeural", "+2%"),
    "grove-mei": ("en-US-JennyNeural", "+1%"),
    "highlands-dante": ("en-US-AndrewNeural", "+5%"),
    "highlands-tasha": ("en-US-MichelleNeural", "+6%"),
    "casino-camila": ("en-US-EmmaNeural", "+3%"),
    "med-dr-lin": ("en-US-JennyNeural", "+4%"),
    "precinct-morales": ("en-US-ChristopherNeural", "+4%"),
    "precinct-delgado": ("en-US-BrianNeural", "+3%"),
    "hangar-ace": ("en-US-GuyNeural", "+6%"),
    "arena-vendor": ("en-US-RogerNeural", "+6%"),
    "arena-nora": ("en-US-MichelleNeural", "+0%"),
    "arena-store": ("en-US-EmmaNeural", "+6%"),
    "arena-rico": ("en-US-GuyNeural", "+12%"),
    "solaire-concierge": ("en-GB-SoniaNeural", "+2%"),
}

FEMALE_NAME_TOKENS = {
    "valeria", "elena", "camila", "nova", "talia", "sunny", "kira", "sienna",
    "roxy", "rhea", "celeste", "paloma", "mei", "sofia", "tasha", "mireya",
    "nadia", "salina", "maya", "chloe", "lina", "carmen", "isabella", "amara",
    "zara", "bianca", "claire", "lucia", "nina", "monica", "eva", "jade",
    "marisol", "rosa", "vera", "lydia", "diana", "serena", "lin", "scarlett",
    "gabriella", "carmen", "vivian", "priya", "naomi", "clara", "queen",
    "duchess", "sister", "lady", "ms.", "mrs.", "mrs", "ms",
}

# Universal mission & venue callouts
SYSTEM_VOICE_LINES = [
    ("mission_complete_1", "en-US-AvaNeural", "+5%", "Contract complete! Payout wired straight to your Sol Coast account."),
    ("mission_complete_2", "en-US-AndrewNeural", "+5%", "Clean execution. Reputation up and cash cleared!"),
    ("mission_failed", "en-US-ChristopherNeural", "+2%", "Contract blown. Lay low, regroup, and try that run again."),
    ("venue_casino_jackpot", "en-US-EmmaNeural", "+6%", "Emerald Zero Jackpot! Five hundred dollars sliding across the felt!"),
    ("venue_customs_wipe", "en-US-GuyNeural", "+5%", "Profile wiped clean and E C U tuned. Pull into the bay anytime for fresh paint."),
    ("venue_medical_heal", "en-US-JennyNeural", "+3%", "Electrolyte wellness treatment complete. You are patched up and ready to roll."),
    ("venue_safehouse_save", "en-US-AndrewNeural", "+2%", "You are off the grid now. City heat cleared and world progress saved."),
    ("venue_hotel_checkin", "en-GB-SoniaNeural", "+2%", "Welcome to Hotel Solaire. Your private suite keycard is active on the elevator."),
    ("venue_bail_cleared", "en-US-ChristopherNeural", "+3%", "Bail posted and warrant cleared. Keep it clean out on the streets."),
    ("venue_gym_boost", "en-US-SteffanNeural", "+6%", "Solid set! Coastal sprint turbo is active — go crush the boardwalk!"),
    # Said by officers in the police station (src/systems/precinctLaw.ts)
    ("custody_warrant", "en-US-GuyNeural", "+2%", "There is a warrant out for you. Come to the desk and settle it, or we settle it for you."),
    ("custody_follow", "en-US-RogerNeural", "+0%", "You are processed. On your feet, and follow me."),
    ("custody_property", "en-US-SteffanNeural", "+3%", "Wallet, keys, phone. All there. Sign here and you can go."),
    ("custody_goodbye", "en-US-RogerNeural", "+0%", "Door is right behind you. I do not want to see you back here."),
    ("custody_stay", "en-US-EricNeural", "+4%", "Stay with me. You do not wander around in here."),
    ("custody_visit", "en-US-EricNeural", "+2%", "Here for a prisoner? You get searched first. Walk with me."),
    # Said by the door staff and guards at the arena (src/systems/arenaLaw.ts)
    ("arena_ticket", "en-US-BrianNeural", "+3%", "Ticket first, my friend. Box office is right behind you on the left."),
    ("arena_pass", "en-US-SteffanNeural", "+4%", "You there. Where is your crew pass?"),
    ("arena_floor", "en-US-ChristopherNeural", "+3%", "Off the floor. Back behind the rail, please."),
    ("arena_bag", "en-US-EricNeural", "+4%", "Hold on. What is in the bag?"),
    ("arena_chase", "en-US-ChristopherNeural", "+8%", "All units, we have one to walk out."),
    ("custody_trespass", "en-US-EricNeural", "+8%", "Hey! You cannot be back here. Out, now."),
]


def unescape_ts_string(s: str) -> str:
    return (
        s.replace("\\'", "'")
        .replace('\\"', '"')
        .replace("\\n", " ")
        .replace("`", "")
        .replace("**", "")
    ).strip()


def extract_field(block: str, field: str) -> str:
    # Matches single-quoted, double-quoted, or concatenated multi-line TS string values
    m = re.search(rf"\b{field}\s*:\s*\n?\s*(['\"])((?:\\.|(?!\1).)*)\1", block, re.S)
    if not m:
        return ""
    return unescape_ts_string(m.group(2))


def parse_mission_givers():
    givers = []
    seen = set()
    for path in MISSION_FILES:
        with open(path, "r", encoding="utf-8") as f:
            text = f.read()
        # Find each `giver: { ... }` block
        for m in re.finditer(r"giver\s*:\s*\{(.*?)\n\s*\},", text, re.S):
            blk = m.group(1)
            npc_id = extract_field(blk, "npcId")
            name = extract_field(blk, "name")
            role = extract_field(blk, "role")
            greeting = extract_field(blk, "greeting")
            accept_line = extract_field(blk, "acceptLine")
            intel_resp = extract_field(blk, "intelResponse")
            if not npc_id or npc_id in seen:
                continue
            seen.add(npc_id)
            givers.append(
                {
                    "npcId": npc_id,
                    "name": name,
                    "role": role,
                    "greeting": greeting,
                    "acceptLine": accept_line,
                    "intelResponse": intel_resp,
                }
            )
    return givers


def pick_voice(npc_id: str, name: str, role: str):
    if npc_id in SPECIAL_VOICE_MAP:
        return SPECIAL_VOICE_MAP[npc_id]
    tokens = set(re.findall(r"[a-z.]+", f"{name} {role}".lower()))
    is_female = bool(tokens & FEMALE_NAME_TOKENS)
    pool = FEMALE_VOICES if is_female else MALE_VOICES
    h = int(hashlib.sha256(npc_id.encode("utf-8")).hexdigest()[:8], 16)
    return pool[h % len(pool)]


def clean_speech_text(text: str) -> str:
    # Make inline technical hints sound natural when spoken aloud
    t = re.sub(r"\(`[^`]+`\)", "", text)
    t = re.sub(r"\[([A-Za-z0-9]+)\]", r"\1", t)
    t = re.sub(r"\s{2,}", " ", t).strip()
    return t


async def synthesize_one(stem: str, voice: str, rate: str, text: str, force: bool, sem: asyncio.Semaphore):
    out_mp3 = os.path.join(VOICES_DIR, f"{stem}.mp3")
    if not force and os.path.exists(out_mp3) and os.path.getsize(out_mp3) > 1500:
        return (stem, False, os.path.getsize(out_mp3))

    spoken = clean_speech_text(text)
    if not spoken:
        return (stem, False, 0)

    async with sem:
        last_err = None
        for attempt in range(4):
            raw_mp3 = None
            try:
                with tempfile.NamedTemporaryFile(suffix=".mp3", delete=False) as tf:
                    raw_mp3 = tf.name
                comm = edge_tts.Communicate(spoken, voice, rate=rate)
                await comm.save(raw_mp3)
                # Warm crisp dialogue mastering + compact 48k mono 24kHz MP3
                af = (
                    "highpass=f=105,lowpass=f=8600,"
                    "acompressor=threshold=-20dB:ratio=2.6:attack=6:release=80,"
                    "volume=1.12"
                )
                subprocess.run(
                    [
                        "ffmpeg", "-y", "-loglevel", "error",
                        "-i", raw_mp3,
                        "-ac", "1", "-ar", "24000",
                        "-af", af,
                        "-codec:a", "libmp3lame", "-b:a", "48k",
                        out_mp3,
                    ],
                    check=True,
                )
                sz = os.path.getsize(out_mp3)
                return (stem, True, sz)
            except Exception as exc:
                last_err = exc
                await asyncio.sleep(0.8 * (attempt + 1))
            finally:
                if raw_mp3 and os.path.exists(raw_mp3):
                    os.remove(raw_mp3)
        raise RuntimeError(f"Failed TTS for {stem} ({voice}): {last_err}")


def write_manifest(stems: list[str], cast_map: dict[str, str]):
    sorted_stems = sorted(set(stems))
    lines = [
        "// Auto-generated by scripts/generate-npc-voices.py — do not edit manually.",
        "// Lists all neural-TTS NPC & mission voice stems bundled under public/assets/audio/voices/*.mp3.",
        "",
        "export const AVAILABLE_NPC_VOICE_STEMS: ReadonlySet<string> = new Set([",
    ]
    for s in sorted_stems:
        lines.append(f"  '{s}',")
    lines.append("]);")
    lines.append("")
    lines.append("export const NPC_VOICE_CAST: Readonly<Record<string, string>> = {")
    for k in sorted(cast_map.keys()):
        lines.append(f"  '{k}': '{cast_map[k]}',")
    lines.append("};")
    lines.append("")
    with open(MANIFEST_PATH, "w", encoding="utf-8") as f:
        f.write("\n".join(lines))
    print(f"[npc-voices] Wrote manifest {MANIFEST_PATH} ({len(sorted_stems)} clips, {len(cast_map)} cast NPCs)")


async def main():
    parser = argparse.ArgumentParser(description="Generate Sol Coast neural TTS character voice MP3s")
    parser.add_argument("--force", action="store_true", help="Regenerate existing MP3 files")
    parser.add_argument("--only", type=str, default="", help="Comma-separated list of specific stems to generate")
    args = parser.parse_args()

    only_set = {s.strip() for s in args.only.split(",") if s.strip()} if args.only else None

    givers = parse_mission_givers()
    print(f"[npc-voices] Parsed {len(givers)} unique mission givers across {len(MISSION_FILES)} files.")

    jobs = []
    cast_map = {}
    all_stems = []

    for g in givers:
        voice, rate = pick_voice(g["npcId"], g["name"], g["role"])
        cast_map[g["npcId"]] = voice
        for suffix, field in (("greet", "greeting"), ("accept", "acceptLine"), ("intel", "intelResponse")):
            text = g[field]
            if not text:
                continue
            stem = f"{g['npcId']}_{suffix}"
            all_stems.append(stem)
            if only_set is None or stem in only_set:
                jobs.append((stem, voice, rate, text))

    for stem, voice, rate, text in SYSTEM_VOICE_LINES:
        all_stems.append(stem)
        if only_set is None or stem in only_set:
            jobs.append((stem, voice, rate, text))

    sem = asyncio.Semaphore(6)
    tasks = [synthesize_one(stem, voice, rate, text, args.force, sem) for stem, voice, rate, text in jobs]

    generated = 0
    skipped = 0
    total_bytes = 0
    done = 0
    for coro in asyncio.as_completed(tasks):
        stem, was_gen, sz = await coro
        done += 1
        total_bytes += sz
        if was_gen:
            generated += 1
        else:
            skipped += 1
        if done % 25 == 0 or done == len(tasks):
            print(f"[npc-voices] Progress: {done}/{len(tasks)} (generated={generated}, cached={skipped})")

    # Verify all manifest stems exist on disk
    existing_stems = [
        s for s in all_stems if os.path.exists(os.path.join(VOICES_DIR, f"{s}.mp3")) and os.path.getsize(os.path.join(VOICES_DIR, f"{s}.mp3")) > 1000
    ]
    write_manifest(existing_stems, cast_map)
    print(
        f"[npc-voices] Done! {len(existing_stems)}/{len(all_stems)} neural TTS MP3s ready "
        f"({total_bytes / (1024 * 1024):.2f} MB total)."
    )
    if len(existing_stems) < len(all_stems):
        sys.exit(1)


if __name__ == "__main__":
    asyncio.run(main())
