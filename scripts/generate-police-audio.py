"""
Generates high-quality neural TTS police voice lines (with authentic Motorola police-radio
bandpass/squelch DSP) AND rich synthesized police sound effects as MP3s in:
  public/assets/audio/police/*.mp3

Requires:
  - edge-tts (pip install edge-tts)
  - ffmpeg
  - numpy, scipy

Run:
  python3 scripts/generate-police-audio.py
"""
import asyncio
import os
import subprocess
import tempfile
import numpy as np
from scipy.io import wavfile
import edge_tts

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
AUDIO_DIR = os.path.normpath(os.path.join(SCRIPT_DIR, "..", "public", "assets", "audio", "police"))
os.makedirs(AUDIO_DIR, exist_ok=True)

SR = 44100

# (filename, voice, rate, is_radio, text)
VOICE_LINES = [
    (
        "dispatch_speeding.mp3",
        "en-US-AriaNeural",
        "+8%",
        True,
        "All units, radar clock over 95 on suspect vehicle. Lights and sirens, initiate traffic stop.",
    ),
    (
        "dispatch_car_theft.mp3",
        "en-US-AriaNeural",
        "+6%",
        True,
        "Ten-sixteen, grand theft auto reported. Responding units roll Code 2 to last known.",
    ),
    (
        "dispatch_assault.mp3",
        "en-US-AriaNeural",
        "+6%",
        True,
        "Dispatch to nearby units, ten-ten disturbance in progress. Suspect last seen on foot.",
    ),
    (
        "dispatch_hit_run.mp3",
        "en-US-AriaNeural",
        "+8%",
        True,
        "Priority call, felony hit and run. Interceptors authorized, approach with caution.",
    ),
    (
        "dispatch_ram_cruiser.mp3",
        "en-US-GuyNeural",
        "+10%",
        True,
        "Control, suspect just rammed my cruiser! Requesting Code 3 backup immediately!",
    ),
    (
        "dispatch_officer_down.mp3",
        "en-US-GuyNeural",
        "+12%",
        True,
        "Signal zero, officer assaulted! All available metro tactical units converge!",
    ),
    (
        "dispatch_resisting.mp3",
        "en-US-GuyNeural",
        "+10%",
        True,
        "Suspect is fleeing custody! Escalating pursuit, box them in!",
    ),
    (
        "dispatch_heist.mp3",
        "en-US-AriaNeural",
        "+10%",
        True,
        "Priority one, silent security alarm triggered! All units lock down the perimeter!",
    ),
    (
        "dispatch_en_route_fast.mp3",
        "en-US-AriaNeural",
        "+6%",
        True,
        "9-1-1 dispatch received. Nearest metro units rolling to the sector now.",
    ),
    (
        "dispatch_en_route_slow.mp3",
        "en-US-AriaNeural",
        "+4%",
        True,
        "9-1-1 call logged in outer sector. Available patrol units en route, expect delayed arrival.",
    ),
    (
        "dispatch_units_arrived.mp3",
        "en-US-GuyNeural",
        "+8%",
        True,
        "Patrol units on scene! Suspect visual confirmed, engaging pursuit!",
    ),
    (
        "dispatch_lost_sight.mp3",
        "en-US-GuyNeural",
        "+6%",
        True,
        "Control, we lost visual on the suspect. Switching to grid search around last known position.",
    ),
    (
        "dispatch_spotted.mp3",
        "en-US-GuyNeural",
        "+10%",
        True,
        "Visual re-acquired! I have eyes on the suspect, resuming Code 3 pursuit!",
    ),
    (
        "dispatch_escaped.mp3",
        "en-US-AriaNeural",
        "+4%",
        True,
        "All units stand down, suspect evaded the perimeter. Resume normal patrol.",
    ),
    (
        "dispatch_heli_deploy.mp3",
        "en-US-ChristopherNeural",
        "+6%",
        True,
        "Air-One is airborne and on station! Thermal lock active, spotlight sweeping the avenue!",
    ),
    (
        "dispatch_busted.mp3",
        "en-US-GuyNeural",
        "+4%",
        True,
        "Suspect in custody. Transporting to Sol Coast Metro Precinct for booking.",
    ),
    (
        "officer_halt.mp3",
        "en-US-GuyNeural",
        "+10%",
        False,
        "Sol Coast Police! Freeze! Hands up, step away from the vehicle!",
    ),
    (
        "officer_stop.mp3",
        "en-US-ChristopherNeural",
        "+10%",
        False,
        "Metro Police! Stop right there! You are under arrest!",
    ),
]


def write_wav_to_mp3(wav_samples: np.ndarray, out_mp3: str, bitrate="96k"):
    wav_samples = np.clip(wav_samples, -0.98, 0.98)
    pcm = (wav_samples * 32767.0).astype(np.int16)
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tf:
        tmp_wav = tf.name
    try:
        wavfile.write(tmp_wav, SR, pcm)
        subprocess.run(
            ["ffmpeg", "-y", "-loglevel", "error", "-i", tmp_wav, "-codec:a", "libmp3lame", "-b:a", bitrate, out_mp3],
            check=True,
        )
    finally:
        if os.path.exists(tmp_wav):
            os.remove(tmp_wav)


def make_radio_chirp(duration=0.14):
    """Crisp Motorola MDC-style police radio key-up chirp + brief squelch."""
    n = int(SR * duration)
    t = np.linspace(0, duration, n, endpoint=False)
    sig = np.zeros(n, dtype=np.float32)
    # Dual short digital chirp tones (1200 Hz -> 1800 Hz)
    c1 = (t < 0.045)
    c2 = (t >= 0.05) & (t < 0.095)
    sig[c1] = 0.28 * np.sin(2 * np.pi * 1240 * t[c1]) * np.hanning(c1.sum())
    sig[c2] = 0.28 * np.sin(2 * np.pi * 1860 * t[c2]) * np.hanning(c2.sum())
    # Subtle static click burst
    rng = np.random.default_rng(42)
    noise = rng.normal(0, 0.08, n).astype(np.float32)
    env = np.exp(-t * 28.0)
    sig += noise * env
    return sig


def make_squelch_tail(duration=0.11):
    n = int(SR * duration)
    t = np.linspace(0, duration, n, endpoint=False)
    rng = np.random.default_rng(99)
    noise = rng.normal(0, 0.10, n).astype(np.float32)
    env = np.sin(np.pi * t / duration) ** 0.7
    click = 0.15 * np.sin(2 * np.pi * 920 * t) * np.exp(-t * 45.0)
    return (noise * env + click).astype(np.float32)


def generate_sfx():
    # 1. radio_squelch.mp3
    squelch = np.concatenate([make_radio_chirp(0.16), np.zeros(int(SR * 0.04)), make_squelch_tail(0.10)])
    write_wav_to_mp3(squelch, os.path.join(AUDIO_DIR, "radio_squelch.mp3"), bitrate="96k")

    # 2. siren_wail.mp3 (4.0s seamless modern American electronic wail siren loop)
    dur_wail = 4.0
    t = np.linspace(0, dur_wail, int(SR * dur_wail), endpoint=False)
    # Asymmetric realistic Whelen/Federal Signal wail curve (faster rise, smooth descent)
    phase_mod = 0.5 - 0.5 * np.cos(2 * np.pi * t / dur_wail)
    freq = 640.0 + 780.0 * (phase_mod ** 1.15)
    inst_phase = 2 * np.pi * np.cumsum(freq) / SR
    # Warm rich multi-harmonic horn driver tone (fundamental + 2nd + 3rd harmonic)
    wail = (
        0.58 * np.sin(inst_phase)
        + 0.24 * np.sin(2 * inst_phase)
        + 0.11 * np.sin(3 * inst_phase)
        + 0.04 * np.sin(5 * inst_phase)
    )
    wail = np.tanh(wail * 1.15) * 0.72
    write_wav_to_mp3(wail, os.path.join(AUDIO_DIR, "siren_wail.mp3"), bitrate="112k")

    # 3. siren_yelp.mp3 (2.0s seamless high-intensity Code 3 yelp loop, 6 cycles per 2s)
    dur_yelp = 2.0
    t = np.linspace(0, dur_yelp, int(SR * dur_yelp), endpoint=False)
    phase_mod = 0.5 - 0.5 * np.cos(2 * np.pi * 3.0 * t)
    freq = 680.0 + 840.0 * phase_mod
    inst_phase = 2 * np.pi * np.cumsum(freq) / SR
    yelp = (
        0.56 * np.sin(inst_phase)
        + 0.26 * np.sin(2 * inst_phase)
        + 0.12 * np.sin(3 * inst_phase)
    )
    yelp = np.tanh(yelp * 1.2) * 0.72
    write_wav_to_mp3(yelp, os.path.join(AUDIO_DIR, "siren_yelp.mp3"), bitrate="112k")

    # 4. heli_rotor.mp3 (3.0s seamless heavy twin-blade turbine helicopter chop + turbine whine!)
    dur_h = 3.0
    n_h = int(SR * dur_h)
    t = np.linspace(0, dur_h, n_h, endpoint=False)
    rng = np.random.default_rng(7)
    # 12 Hz main rotor blade slap (36 seamless beats in 3.0s)
    blade_rate = 12.0
    slap_env = (0.5 + 0.5 * np.sin(2 * np.pi * blade_rate * t)) ** 3.2
    sub_thump = np.sin(2 * np.pi * 54.0 * t) * slap_env * 0.52
    low_thump = np.sin(2 * np.pi * 108.0 * t + 0.4) * slap_env * 0.28
    # Filtered aerodynamic blade-vortex broadband air whoosh modulated by rotor phase
    white = rng.normal(0, 1.0, n_h).astype(np.float32)
    # Simple moving-average lowpass for warm aerodynamic whoosh
    kernel = np.hanning(48)
    kernel /= kernel.sum()
    whoosh = np.convolve(white, kernel, mode="same")
    whoosh_mod = whoosh * (0.35 + 0.65 * slap_env) * 0.65
    # Subtle turboshaft jet whine (~1180 Hz & ~2360 Hz harmonics)
    turbine = (0.045 * np.sin(2 * np.pi * 1180.0 * t) + 0.02 * np.sin(2 * np.pi * 2360.0 * t)) * (
        0.85 + 0.15 * np.sin(2 * np.pi * 2.0 * t)
    )
    heli = np.tanh((sub_thump + low_thump + whoosh_mod + turbine) * 1.1) * 0.8
    write_wav_to_mp3(heli, os.path.join(AUDIO_DIR, "heli_rotor.mp3"), bitrate="112k")
    print("[police-audio] Generated 4 procedural SFX MP3 loops/stingers!")


async def generate_one_voice(filename, voice, rate, is_radio, text, chirp_wav, tail_wav):
    out_mp3 = os.path.join(AUDIO_DIR, filename)
    with tempfile.NamedTemporaryFile(suffix=".mp3", delete=False) as tf_raw:
        raw_mp3 = tf_raw.name
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tf_proc:
        proc_wav = tf_proc.name
    try:
        comm = edge_tts.Communicate(text, voice, rate=rate)
        await comm.save(raw_mp3)

        if is_radio:
            # Authentic Motorola police radio bandpass + crisp voice compression + slight warm grit
            af = (
                "highpass=f=360,lowpass=f=3150,"
                "acompressor=threshold=-20dB:ratio=4:attack=4:release=60,"
                "volume=1.18"
            )
        else:
            # Crisp outdoor street shout presence
            af = (
                "highpass=f=180,lowpass=f=7200,"
                "acompressor=threshold=-18dB:ratio=3:attack=5:release=70,"
                "volume=1.22"
            )

        subprocess.run(
            ["ffmpeg", "-y", "-loglevel", "error", "-i", raw_mp3, "-ac", "1", "-ar", str(SR), "-af", af, proc_wav],
            check=True,
        )

        if is_radio:
            sr_in, data = wavfile.read(proc_wav)
            samples = data.astype(np.float32) / 32768.0
            # Add gentle radio carrier floor noise behind speech
            rng = np.random.default_rng(abs(hash(filename)) % (2**31))
            carrier = rng.normal(0, 0.011, len(samples)).astype(np.float32)
            combined = np.concatenate([chirp_wav, samples + carrier, tail_wav])
            write_wav_to_mp3(combined, out_mp3, bitrate="96k")
        else:
            subprocess.run(
                ["ffmpeg", "-y", "-loglevel", "error", "-i", proc_wav, "-codec:a", "libmp3lame", "-b:a", "96k", out_mp3],
                check=True,
            )
        kb = os.path.getsize(out_mp3) / 1024.0
        print(f"[police-audio] {filename} ({kb:.1f} KB)")
    finally:
        for p in (raw_mp3, proc_wav):
            if os.path.exists(p):
                os.remove(p)


async def main():
    generate_sfx()
    chirp = make_radio_chirp(0.14)
    tail = make_squelch_tail(0.10)
    # Run in small batches to be gentle with Edge TTS endpoints
    for i in range(0, len(VOICE_LINES), 4):
        batch = VOICE_LINES[i : i + 4]
        await asyncio.gather(*(generate_one_voice(*item, chirp, tail) for item in batch))
    print(f"[police-audio] All {len(VOICE_LINES)} neural TTS voice MP3s + 4 SFX MP3s ready!")


if __name__ == "__main__":
    asyncio.run(main())
