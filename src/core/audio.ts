import type { EngineSoundProfile } from '../entities/vehicle';
import { clamp, rightFromYaw } from './math';
import { AVAILABLE_NPC_VOICE_STEMS } from './voiceManifest';

export interface EngineSynthVoicing {
  harmonics: number[];
  idleHz: number;
  redlineHz: number;
  bankRatio: number;
  bankGainIdle: number;
  bankGainHigh: number;
  subRatio: number;
  subLvl: number;
  lopeRatio: number;
  lopeDepth: number;
  resHz: number;
  mufBase: number;
  mufSpan: number;
  baseVol: number;
  airVol: number;
  turboVol: number;
}

/**
 * Unified Web Audio PeriodicWave + combustion-lope + dual-muffler voicings for all 8 vehicle classes.
 * Runs identically on both HTTP dev and HTTPS production (no SecureContext-only AudioWorklet divergence).
 */
export const ENGINE_SYNTH_PROFILES: Record<EngineSoundProfile, EngineSynthVoicing> = {
  // Singing Italian V12: warm refined purr at idle, silky harmonic wail climbing toward redline
  'exotic-v12': {
    harmonics: [1.0, 0.72, 0.5, 0.32, 0.16, 0.12, 0.05, 0.02],
    idleHz: 48,
    redlineHz: 215,
    bankRatio: 1.5,
    bankGainIdle: 0.14,
    bankGainHigh: 0.36,
    subRatio: 0.5,
    subLvl: 0.36,
    lopeRatio: 0.25,
    lopeDepth: 0.1,
    resHz: 255,
    mufBase: 280,
    mufSpan: 860,
    baseVol: 0.056,
    airVol: 0.028,
    turboVol: 0,
  },
  // Deep throaty cross-plane V8: unmistakable chesty idle lope + muscular exhaust rumble
  'muscle-v8': {
    harmonics: [1.0, 0.84, 0.44, 0.28, 0.12, 0.06, 0.02],
    idleHz: 29,
    redlineHz: 116,
    bankRatio: 1.026,
    bankGainIdle: 0.44,
    bankGainHigh: 0.48,
    subRatio: 0.5,
    subLvl: 0.72,
    lopeRatio: 0.5,
    lopeDepth: 0.24,
    resHz: 132,
    mufBase: 168,
    mufSpan: 470,
    baseVol: 0.064,
    airVol: 0.034,
    turboVol: 0.007,
  },
  // Warm boxer flat-6: distinctive off-beat mid-bass bark without harsh organ intervals
  flat6: {
    harmonics: [0.94, 0.78, 0.54, 0.26, 0.16, 0.07, 0.02],
    idleHz: 40,
    redlineHz: 172,
    bankRatio: 1.016,
    bankGainIdle: 0.38,
    bankGainHigh: 0.46,
    subRatio: 0.5,
    subLvl: 0.46,
    lopeRatio: 0.375,
    lopeDepth: 0.17,
    resHz: 215,
    mufBase: 240,
    mufSpan: 720,
    baseVol: 0.054,
    airVol: 0.028,
    turboVol: 0,
  },
  // Tuned turbo JDM coupe: crisp revvy pull + silky air spool & blow-off on shifts
  'turbo-jdm': {
    harmonics: [0.95, 0.8, 0.46, 0.25, 0.13, 0.05],
    idleHz: 42,
    redlineHz: 184,
    bankRatio: 1.011,
    bankGainIdle: 0.36,
    bankGainHigh: 0.44,
    subRatio: 0.5,
    subLvl: 0.42,
    lopeRatio: 0.5,
    lopeDepth: 0.15,
    resHz: 205,
    mufBase: 230,
    mufSpan: 690,
    baseVol: 0.05,
    airVol: 0.03,
    turboVol: 0.017,
  },
  // Refined grand-touring sport V6 purr
  'sport-v6': {
    harmonics: [1.0, 0.64, 0.42, 0.18, 0.08, 0.03],
    idleHz: 35,
    redlineHz: 144,
    bankRatio: 1.014,
    bankGainIdle: 0.34,
    bankGainHigh: 0.42,
    subRatio: 0.5,
    subLvl: 0.48,
    lopeRatio: 0.333,
    lopeDepth: 0.13,
    resHz: 172,
    mufBase: 195,
    mufSpan: 540,
    baseVol: 0.048,
    airVol: 0.022,
    turboVol: 0,
  },
  // Silky quiet EV dual-motor hum (silent at standstill, smooth warm rise under power)
  'electric-ev': {
    harmonics: [1.0, 0.14, 0.03],
    idleHz: 84,
    redlineHz: 340,
    bankRatio: 1.5,
    bankGainIdle: 0.18,
    bankGainHigh: 0.26,
    subRatio: 0.5,
    subLvl: 0.22,
    lopeRatio: 0.5,
    lopeDepth: 0,
    resHz: 310,
    mufBase: 280,
    mufSpan: 720,
    baseVol: 0.024,
    airVol: 0.006,
    turboVol: 0.005,
  },
  // Calm, warm 4-cylinder city taxi hum
  'commuter-i4': {
    harmonics: [1.0, 0.56, 0.25, 0.1, 0.03],
    idleHz: 33,
    redlineHz: 120,
    bankRatio: 1.008,
    bankGainIdle: 0.32,
    bankGainHigh: 0.38,
    subRatio: 0.5,
    subLvl: 0.44,
    lopeRatio: 0.5,
    lopeDepth: 0.14,
    resHz: 160,
    mufBase: 170,
    mufSpan: 390,
    baseVol: 0.042,
    airVol: 0.017,
    turboVol: 0,
  },
  // Heavy bassy luxury SUV V8 rumble
  'heavy-v8': {
    harmonics: [1.0, 0.76, 0.34, 0.18, 0.06, 0.02],
    idleHz: 25,
    redlineHz: 94,
    bankRatio: 1.022,
    bankGainIdle: 0.42,
    bankGainHigh: 0.46,
    subRatio: 0.5,
    subLvl: 0.76,
    lopeRatio: 0.5,
    lopeDepth: 0.22,
    resHz: 112,
    mufBase: 138,
    mufSpan: 350,
    baseVol: 0.062,
    airVol: 0.026,
    turboVol: 0,
  },
};

export type FootstepSurface = 'concrete' | 'sand' | 'wood' | 'tile' | 'carpet';

export interface SpatialAudioSample {
  gain: number;
  pan: number;
  dist: number;
}

/**
 * Computes stereo pan (-0.88..+0.88) and smooth inverse-square distance attenuation (0..1)
 * relative to a listener's world XZ position and compass yaw (0 = North/-Z, +PI/2 = East/+X).
 */
export function computeSpatialPanGain(
  listenerX: number,
  listenerZ: number,
  listenerYaw: number,
  srcX: number,
  srcZ: number,
  maxDist: number,
): SpatialAudioSample {
  const dx = srcX - listenerX;
  const dz = srcZ - listenerZ;
  const dist = Math.hypot(dx, dz);
  if (dist >= maxDist || maxDist <= 0) {
    return { gain: 0, pan: 0, dist };
  }
  const t = 1 - dist / maxDist;
  const gain = t * t;
  if (dist < 0.25) {
    return { gain, pan: 0, dist };
  }
  const r = rightFromYaw(listenerYaw);
  const pan = clamp((dx * r.x + dz * r.z) / dist, -0.88, 0.88);
  return { gain, pan, dist };
}

/** Classifies outdoor ground material for realistic surface-specific footstep audio. */
export function detectOutdoorFootstepSurface(x: number, z: number): FootstepSurface {
  // South Pier timber deck
  if (x >= 152 && x <= 286 && Math.abs(z - 160) <= 7.2) {
    return 'wood';
  }
  // Boardwalk promenade planks
  if (x >= 152 && x <= 165.5 && z >= -188 && z <= 188) {
    return 'wood';
  }
  // Marina Cove wooden yacht docks
  if (z >= 187 && z <= 242 && x >= -100 && x <= 70) {
    return 'wood';
  }
  // Sol Beach sandy dunes & wet foreshore
  if (x > 165.5 && x <= 232 && z >= -186 && z <= 192) {
    return 'sand';
  }
  return 'concrete';
}

/** Classifies interior floor PBR material for realistic indoor footsteps. */
export function detectInteriorFootstepSurface(floorPbr: string): FootstepSurface {
  if (floorPbr === 'carpet') return 'carpet';
  if (floorPbr === 'wood') return 'wood';
  if (floorPbr === 'marble' || floorPbr === 'tile' || floorPbr === 'terrazzo') return 'tile';
  return 'concrete';
}

const MAX_NPC_VOICE_CACHE = 12;
const MAX_POLICE_AUDIO_CACHE = 16;
const PINNED_POLICE_AUDIO = new Set(['siren_wail', 'siren_yelp', 'heli_rotor', 'radio_squelch']);

/**
 * Explicitly disconnects transient WebAudio node chains once playback ends.
 * Prevents native audio-render-thread node accumulation on iOS Safari WebKit over long sessions.
 */
function autoDisconnect(src: AudioScheduledSourceNode, ...nodes: AudioNode[]): void {
  src.onended = () => {
    src.onended = null;
    try {
      src.disconnect();
    } catch {
      // ignore
    }
    for (let i = 0; i < nodes.length; i++) {
      try {
        nodes[i].disconnect();
      } catch {
        // ignore
      }
    }
  };
}

export interface WorldAmbienceParams {
  elapsed: number;
  inCar: boolean;
  inInteriorId: string | null;
  oceanProximity: number; // 0 (inland) .. 1 (on the beach/pier/marina)
  clubProximity: number; // 0 (far) .. 1 (inside Club Neon)
  /** Murmur of a full hall, 0 to 1, and how excited it is. */
  crowd?: number;
  crowdKeen?: number;
  nearestTraffic: {
    gain: number;
    pan: number;
    speedMps: number;
  } | null;
}

/**
 * Grounded procedural Web Audio engine for Sol Coast:
 * - Vehicle engine, tire drift hiss, dual-tone horn & car door latches
 * - Surface-aware player footsteps (concrete, sand, wood, marble tile, carpet), jump/land thuds
 * - Spatialized (stereo-panned + distance-attenuated) nearby pedestrian footsteps & passing traffic hum
 * - Subtle coastal ocean surf swells, interior door latches, brass elevator bell & Club Neon sub-bass
 */
export type PoliceVoiceKey =
  | 'dispatch_speeding'
  | 'dispatch_car_theft'
  | 'dispatch_assault'
  | 'dispatch_hit_run'
  | 'dispatch_ram_cruiser'
  | 'dispatch_officer_down'
  | 'dispatch_resisting'
  | 'dispatch_heist'
  | 'dispatch_en_route_fast'
  | 'dispatch_en_route_slow'
  | 'dispatch_units_arrived'
  | 'dispatch_lost_sight'
  | 'dispatch_spotted'
  | 'dispatch_escaped'
  | 'dispatch_heli_deploy'
  | 'dispatch_busted'
  | 'officer_halt'
  | 'officer_stop';

const POLICE_AUDIO_BASE = '/assets/audio/police/';
const NPC_VOICE_BASE = '/assets/audio/voices/';

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuf: AudioBuffer | null = null;

  // Unified Web Audio PeriodicWave + combustion-lope + dual-muffler engine synth + road roll + turbo air
  private engineOscA: OscillatorNode | null = null;
  private engineOscB: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
  private engineLopeOsc: OscillatorNode | null = null;
  private engineLopeDepth: GainNode | null = null;
  private engineWaveMap: Partial<Record<EngineSoundProfile, PeriodicWave>> = {};
  private engineOscAGain: GainNode | null = null;
  private engineOscBGain: GainNode | null = null;
  private engineSubGain: GainNode | null = null;
  private engineResonator: BiquadFilterNode | null = null;
  private engineMuffler1: BiquadFilterNode | null = null;
  private engineMuffler2: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private exhaustNoiseFilter: BiquadFilterNode | null = null;
  private exhaustNoiseGain: GainNode | null = null;
  private roadRollFilter: BiquadFilterNode | null = null;
  private roadRollGain: GainNode | null = null;
  private turboAirFilter: BiquadFilterNode | null = null;
  private turboAirGain: GainNode | null = null;
  private activeEngineProfile: EngineSoundProfile | null = null;
  private driftGain: GainNode | null = null;
  private hornOscA: OscillatorNode | null = null;
  private hornOscB: OscillatorNode | null = null;
  private hornGain: GainNode | null = null;

  // Spatialized nearby passing traffic car continuous nodes
  private trafficOsc: OscillatorNode | null = null;
  private trafficFilter: BiquadFilterNode | null = null;
  private trafficPanner: StereoPannerNode | null = null;
  private trafficGain: GainNode | null = null;

  // Coastal ocean surf & Club Neon subtle low-end ambience
  private oceanGain: GainNode | null = null;
  private crowdGain: GainNode | null = null;
  private crowdFilter: BiquadFilterNode | null = null;
  private oceanFilter: BiquadFilterNode | null = null;
  private clubOsc: OscillatorNode | null = null;
  private clubGain: GainNode | null = null;

  // Spatialized Sol Coast Metro Police wail/yelp siren (MP3 loops + instant synth fallback)
  private sirenOsc: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;
  private sirenPanner: StereoPannerNode | null = null;
  private sirenMp3Source: AudioBufferSourceNode | null = null;
  private sirenMp3Mode: 'none' | 'wail' | 'yelp' = 'none';
  private sirenMp3Gain: GainNode | null = null;
  private sirenMp3Panner: StereoPannerNode | null = null;

  // Spatialized 5-Star SCPD Air-1 Police Helicopter turbine rotor chop loop
  private heliSource: AudioBufferSourceNode | null = null;
  private heliGain: GainNode | null = null;
  private heliPanner: StereoPannerNode | null = null;

  // Cached decoded MP3 AudioBuffers & active police voice source (prevents overlapping radio chatter)
  private policeAudioCache = new Map<string, AudioBuffer>();
  private policeAudioPending = new Map<string, Promise<AudioBuffer | null>>();
  private activeVoiceSource: AudioBufferSourceNode | null = null;
  private lastVoiceStartMs = 0;

  // Cached decoded neural-TTS NPC dialogue & mission voice-over buffers (lazy on-demand)
  private npcVoiceCache = new Map<string, AudioBuffer>();
  private npcVoicePending = new Map<string, Promise<AudioBuffer | null>>();
  private activeNpcVoiceSource: AudioBufferSourceNode | null = null;
  private activeNpcVoiceGain: GainNode | null = null;
  private activeNpcVoiceOnEnd: (() => void) | null = null;
  private npcVoiceRequestSeq = 0;
  public npcVoicesEnabled = true;

  // Idle flags avoid flooding 12-32 redundant WebAudio setTargetAtTime(0, ...) calls every frame
  private drivingSilenced = true;
  private sirenSilenced = true;
  private heliSilenced = true;

  private lastImpactTime = 0;
  private lastPlayerStepTime = 0;
  private lastNpcStepTime = 0;
  public enabled = true;

  public unlock(): void {
    if (this.ctx || typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    // Shared 2-second white noise buffer (crisp transients) + warm pink noise buffer (exhaust, road roll, surf!)
    const bufLen = Math.floor(ctx.sampleRate * 2.0);
    const noiseBuf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    const warmBuf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const wData = warmBuf.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < bufLen; i++) {
      const white = Math.random() * 2 - 1;
      data[i] = white;
      // Smooth 1/f pink noise filter — warm, velvety acoustic air with zero harsh digital hiss!
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      wData[i] = clamp((b0 + b1 + b2 + white * 0.1848) * 0.22, -1, 1);
    }
    this.noiseBuf = noiseBuf;

    // Helper: craft warm band-limited PeriodicWave spectra per engine architecture (ZERO harsh sawtooth buzz!)
    const makeEngineWave = (harmonics: number[]): PeriodicWave => {
      const real = new Float32Array(harmonics.length + 1);
      const imag = new Float32Array(harmonics.length + 1);
      for (let i = 0; i < harmonics.length; i++) {
        imag[i + 1] = harmonics[i];
      }
      return ctx.createPeriodicWave(real, imag, { disableNormalization: false });
    };
    this.engineWaveMap = {};
    for (const [k, cfg] of Object.entries(ENGINE_SYNTH_PROFILES) as Array<[EngineSoundProfile, EngineSynthVoicing]>) {
      this.engineWaveMap[k] = makeEngineWave(cfg.harmonics);
    }

    // Soft warm exhaust-manifold waveshaper curve (gentle analog warmth, no harsh clipping)
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const x = (i * 2) / 256 - 1;
      curve[i] = Math.tanh(x * 1.28);
    }
    shaper.curve = curve;

    // 1. Acoustic Engine Synth: dual cylinder-bank PeriodicWave oscillators + warm sine sub
    //    -> combustion-lope AM stage -> soft exhaust saturation -> exhaust formant -> steep 24dB/oct dual muffler!
    const oscA = ctx.createOscillator();
    const oscB = ctx.createOscillator();
    const subOsc = ctx.createOscillator();
    oscA.setPeriodicWave(this.engineWaveMap['exotic-v12']!);
    oscB.setPeriodicWave(this.engineWaveMap['exotic-v12']!);
    subOsc.type = 'sine';
    oscA.frequency.value = 50;
    oscB.frequency.value = 50.6;
    subOsc.frequency.value = 25;

    const oscAGain = ctx.createGain();
    oscAGain.gain.value = 0.56;
    const oscBGain = ctx.createGain();
    oscBGain.gain.value = 0.35;
    const subGain = ctx.createGain();
    subGain.gain.value = 0.45;

    // Subtle combustion-firing amplitude lope (gives idle & low RPM real mechanical chug instead of flat hum!)
    const lopeCarrier = ctx.createGain();
    lopeCarrier.gain.value = 1.0;
    const lopeOsc = ctx.createOscillator();
    lopeOsc.type = 'sine';
    lopeOsc.frequency.value = 18;
    const lopeDepth = ctx.createGain();
    lopeDepth.gain.value = 0.14;
    lopeOsc.connect(lopeDepth);
    lopeDepth.connect(lopeCarrier.gain);
    lopeOsc.start();

    const resonator = ctx.createBiquadFilter();
    resonator.type = 'peaking';
    resonator.frequency.value = 185;
    resonator.Q.value = 1.5;
    resonator.gain.value = 4.5;

    const muffler1 = ctx.createBiquadFilter();
    muffler1.type = 'lowpass';
    muffler1.frequency.value = 380;
    muffler1.Q.value = 0.72;

    const muffler2 = ctx.createBiquadFilter();
    muffler2.type = 'lowpass';
    muffler2.frequency.value = 620;
    muffler2.Q.value = 0.58;

    const engineGain = ctx.createGain();
    engineGain.gain.value = 0;

    oscA.connect(oscAGain);
    oscB.connect(oscBGain);
    subOsc.connect(subGain);
    oscAGain.connect(lopeCarrier);
    oscBGain.connect(lopeCarrier);
    subGain.connect(lopeCarrier);
    lopeCarrier.connect(shaper);
    shaper.connect(resonator);
    resonator.connect(muffler1);
    muffler1.connect(muffler2);
    muffler2.connect(engineGain);
    engineGain.connect(ctx.destination);
    oscA.start();
    oscB.start();
    subOsc.start();

    // 1b. Throaty Exhaust & Intake Air Chuff (warm pink noise — mechanical breathiness, zero static hiss!)
    const exhaustNoiseSrc = ctx.createBufferSource();
    exhaustNoiseSrc.buffer = warmBuf;
    exhaustNoiseSrc.loop = true;
    const exhaustNoiseFilter = ctx.createBiquadFilter();
    exhaustNoiseFilter.type = 'bandpass';
    exhaustNoiseFilter.frequency.value = 260;
    exhaustNoiseFilter.Q.value = 1.2;
    const exhaustNoiseGain = ctx.createGain();
    exhaustNoiseGain.gain.value = 0;
    exhaustNoiseSrc.connect(exhaustNoiseFilter);
    exhaustNoiseFilter.connect(exhaustNoiseGain);
    exhaustNoiseGain.connect(ctx.destination);
    exhaustNoiseSrc.start();

    // 1c. Warm Tire-on-Asphalt Road & Wind Rush (scales naturally with vehicle speed)
    const roadRollSrc = ctx.createBufferSource();
    roadRollSrc.buffer = warmBuf;
    roadRollSrc.loop = true;
    const roadRollFilter = ctx.createBiquadFilter();
    roadRollFilter.type = 'lowpass';
    roadRollFilter.frequency.value = 280;
    roadRollFilter.Q.value = 0.6;
    const roadRollGain = ctx.createGain();
    roadRollGain.gain.value = 0;
    roadRollSrc.connect(roadRollFilter);
    roadRollFilter.connect(roadRollGain);
    roadRollGain.connect(ctx.destination);
    roadRollSrc.start();

    // 1d. Silky Filtered-Air Turbo Spool (soft high-Q filtered air rush, NEVER a piercing sine mosquito!)
    const turboAirSrc = ctx.createBufferSource();
    turboAirSrc.buffer = noiseBuf;
    turboAirSrc.loop = true;
    const turboAirFilter = ctx.createBiquadFilter();
    turboAirFilter.type = 'bandpass';
    turboAirFilter.frequency.value = 1600;
    turboAirFilter.Q.value = 5.5;
    const turboAirGain = ctx.createGain();
    turboAirGain.gain.value = 0;
    turboAirSrc.connect(turboAirFilter);
    turboAirFilter.connect(turboAirGain);
    turboAirGain.connect(ctx.destination);
    turboAirSrc.start();

    this.engineOscA = oscA;
    this.engineOscB = oscB;
    this.engineSubOsc = subOsc;
    this.engineLopeOsc = lopeOsc;
    this.engineLopeDepth = lopeDepth;
    this.engineOscAGain = oscAGain;
    this.engineOscBGain = oscBGain;
    this.engineSubGain = subGain;
    this.engineResonator = resonator;
    this.engineMuffler1 = muffler1;
    this.engineMuffler2 = muffler2;
    this.engineGain = engineGain;
    this.exhaustNoiseFilter = exhaustNoiseFilter;
    this.exhaustNoiseGain = exhaustNoiseGain;
    this.roadRollFilter = roadRollFilter;
    this.roadRollGain = roadRollGain;
    this.turboAirFilter = turboAirFilter;
    this.turboAirGain = turboAirGain;

    // 2. Tire drift screech (filtered looping noise)
    const driftNoiseSrc = ctx.createBufferSource();
    driftNoiseSrc.buffer = noiseBuf;
    driftNoiseSrc.loop = true;

    const bandpass = ctx.createBiquadFilter();
    bandpass.type = 'bandpass';
    bandpass.frequency.value = 1350;
    bandpass.Q.value = 4.2;

    const driftGain = ctx.createGain();
    driftGain.gain.value = 0;

    driftNoiseSrc.connect(bandpass);
    bandpass.connect(driftGain);
    driftGain.connect(ctx.destination);
    driftNoiseSrc.start();
    this.driftGain = driftGain;

    // 3. Dual-tone modern car horn
    const hornGain = ctx.createGain();
    hornGain.gain.value = 0;
    const hornA = ctx.createOscillator();
    hornA.type = 'sawtooth';
    hornA.frequency.value = 405;
    const hornB = ctx.createOscillator();
    hornB.type = 'sawtooth';
    hornB.frequency.value = 505;
    const hornFilter = ctx.createBiquadFilter();
    hornFilter.type = 'lowpass';
    hornFilter.frequency.value = 1400;

    hornA.connect(hornFilter);
    hornB.connect(hornFilter);
    hornFilter.connect(hornGain);
    hornGain.connect(ctx.destination);
    hornA.start();
    hornB.start();

    this.hornOscA = hornA;
    this.hornOscB = hornB;
    this.hornGain = hornGain;

    // 4. Spatialized passing AI traffic car hum + road tire roll
    const trafficOsc = ctx.createOscillator();
    trafficOsc.type = 'triangle';
    trafficOsc.frequency.value = 72;

    const trafficNoise = ctx.createBufferSource();
    trafficNoise.buffer = noiseBuf;
    trafficNoise.loop = true;

    const trafficNoiseGain = ctx.createGain();
    trafficNoiseGain.gain.value = 0.42;

    const trafficFilter = ctx.createBiquadFilter();
    trafficFilter.type = 'lowpass';
    trafficFilter.frequency.value = 340;

    const trafficGain = ctx.createGain();
    trafficGain.gain.value = 0;

    const trafficPanner = ctx.createStereoPanner();
    trafficPanner.pan.value = 0;

    trafficOsc.connect(trafficFilter);
    trafficNoise.connect(trafficNoiseGain);
    trafficNoiseGain.connect(trafficFilter);
    trafficFilter.connect(trafficGain);
    trafficGain.connect(trafficPanner);
    trafficPanner.connect(ctx.destination);
    trafficOsc.start();
    trafficNoise.start();

    this.trafficOsc = trafficOsc;
    this.trafficFilter = trafficFilter;
    this.trafficGain = trafficGain;
    this.trafficPanner = trafficPanner;

    // 5. Gentle coastal Atlantic surf bed (velvety pink noise waves)
    const oceanNoise = ctx.createBufferSource();
    oceanNoise.buffer = warmBuf;
    oceanNoise.loop = true;

    const oceanFilter = ctx.createBiquadFilter();
    oceanFilter.type = 'lowpass';
    oceanFilter.frequency.value = 320;
    oceanFilter.Q.value = 0.7;

    const oceanGain = ctx.createGain();
    oceanGain.gain.value = 0;

    oceanNoise.connect(oceanFilter);
    oceanFilter.connect(oceanGain);
    oceanGain.connect(ctx.destination);
    oceanNoise.start();

    this.oceanFilter = oceanFilter;
    this.oceanGain = oceanGain;

    // 5b. Thousands of people talking at once
    const crowdNoise = ctx.createBufferSource();
    crowdNoise.buffer = warmBuf;
    crowdNoise.loop = true;
    const crowdFilter = ctx.createBiquadFilter();
    crowdFilter.type = 'bandpass';
    crowdFilter.frequency.value = 520;
    crowdFilter.Q.value = 0.55;
    const crowdGain = ctx.createGain();
    crowdGain.gain.value = 0;
    crowdNoise.connect(crowdFilter);
    crowdFilter.connect(crowdGain);
    crowdGain.connect(ctx.destination);
    crowdNoise.start(0, 0.7);
    this.crowdFilter = crowdFilter;
    this.crowdGain = crowdGain;

    // 6. Muffled Club Neon deep sub-bass pulse
    const clubOsc = ctx.createOscillator();
    clubOsc.type = 'sine';
    clubOsc.frequency.value = 54;

    const clubGain = ctx.createGain();
    clubGain.gain.value = 0;

    clubOsc.connect(clubGain);
    clubGain.connect(ctx.destination);
    clubOsc.start();

    this.clubOsc = clubOsc;
    this.clubGain = clubGain;

    // 7. Spatialized Sol Coast Metro Police wail/yelp siren (warm lowpass-filtered triangle)
    const sirenOsc = ctx.createOscillator();
    sirenOsc.type = 'sawtooth';
    sirenOsc.frequency.value = 660;
    const sirenFilter = ctx.createBiquadFilter();
    sirenFilter.type = 'lowpass';
    sirenFilter.frequency.value = 1450;
    const sirenGain = ctx.createGain();
    sirenGain.gain.value = 0;
    const sirenPanner = ctx.createStereoPanner();
    sirenPanner.pan.value = 0;
    sirenOsc.connect(sirenFilter);
    sirenFilter.connect(sirenGain);
    sirenGain.connect(sirenPanner);
    sirenPanner.connect(ctx.destination);
    sirenOsc.start();
    this.sirenOsc = sirenOsc;
    this.sirenGain = sirenGain;
    this.sirenPanner = sirenPanner;

    // 8. Dedicated spatialized buses for MP3 police siren loops & 5-star Air-1 helicopter rotor
    const sirenMp3Gain = ctx.createGain();
    sirenMp3Gain.gain.value = 0;
    const sirenMp3Panner = ctx.createStereoPanner();
    sirenMp3Panner.pan.value = 0;
    sirenMp3Gain.connect(sirenMp3Panner);
    sirenMp3Panner.connect(ctx.destination);
    this.sirenMp3Gain = sirenMp3Gain;
    this.sirenMp3Panner = sirenMp3Panner;

    const heliGain = ctx.createGain();
    heliGain.gain.value = 0;
    const heliPanner = ctx.createStereoPanner();
    heliPanner.pan.value = 0;
    heliGain.connect(heliPanner);
    heliPanner.connect(ctx.destination);
    this.heliGain = heliGain;
    this.heliPanner = heliPanner;

    // Preload core looping police SFX MP3s asynchronously in background
    void this.loadPoliceBuffer('siren_wail');
    void this.loadPoliceBuffer('siren_yelp');
    void this.loadPoliceBuffer('heli_rotor');
    void this.loadPoliceBuffer('radio_squelch');
  }

  private loadPoliceBuffer(stem: string): Promise<AudioBuffer | null> {
    if (!this.ctx || typeof fetch === 'undefined') return Promise.resolve(null);
    const cached = this.policeAudioCache.get(stem);
    if (cached) return Promise.resolve(cached);
    const pending = this.policeAudioPending.get(stem);
    if (pending) return pending;

    const ctx = this.ctx;
    const req = fetch(`${POLICE_AUDIO_BASE}${stem}.mp3`)
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .then((buf) => (buf ? ctx.decodeAudioData(buf) : null))
      .then((decoded) => {
        if (decoded) {
          this.policeAudioCache.delete(stem);
          this.policeAudioCache.set(stem, decoded);
          if (this.policeAudioCache.size > MAX_POLICE_AUDIO_CACHE) {
            for (const oldKey of this.policeAudioCache.keys()) {
              if (!PINNED_POLICE_AUDIO.has(oldKey)) {
                this.policeAudioCache.delete(oldKey);
                if (this.policeAudioCache.size <= MAX_POLICE_AUDIO_CACHE) break;
              }
            }
          }
        }
        this.policeAudioPending.delete(stem);
        return decoded;
      })
      .catch(() => {
        this.policeAudioPending.delete(stem);
        return null;
      });
    this.policeAudioPending.set(stem, req);
    return req;
  }

  public toggle(): boolean {
    this.enabled = !this.enabled;
    if (!this.enabled) {
      this.silenceContinuous();
      this.stopNpcVoice();
    }
    return this.enabled;
  }

  public toggleNpcVoices(): boolean {
    this.npcVoicesEnabled = !this.npcVoicesEnabled;
    if (!this.npcVoicesEnabled) {
      this.stopNpcVoice();
    }
    return this.npcVoicesEnabled;
  }

  public hasNpcVoice(stem: string): boolean {
    return AVAILABLE_NPC_VOICE_STEMS.has(stem);
  }

  public stopNpcVoice(): void {
    this.npcVoiceRequestSeq += 1;
    if (this.activeNpcVoiceSource) {
      const src = this.activeNpcVoiceSource;
      this.activeNpcVoiceSource = null;
      src.onended = null;
      try {
        src.stop();
      } catch {
        // already stopped
      }
      try {
        src.disconnect();
      } catch {
        // ignore
      }
    }
    if (this.activeNpcVoiceGain) {
      const g = this.activeNpcVoiceGain;
      this.activeNpcVoiceGain = null;
      try {
        g.disconnect();
      } catch {
        // ignore
      }
    }
    const cb = this.activeNpcVoiceOnEnd;
    this.activeNpcVoiceOnEnd = null;
    cb?.();
  }

  private loadNpcVoiceBuffer(stem: string): Promise<AudioBuffer | null> {
    if (!this.ctx || typeof fetch === 'undefined' || !AVAILABLE_NPC_VOICE_STEMS.has(stem)) {
      return Promise.resolve(null);
    }
    const cached = this.npcVoiceCache.get(stem);
    if (cached) return Promise.resolve(cached);
    const pending = this.npcVoicePending.get(stem);
    if (pending) return pending;

    const ctx = this.ctx;
    const req = fetch(`${NPC_VOICE_BASE}${stem}.mp3`)
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .then((buf) => (buf ? ctx.decodeAudioData(buf) : null))
      .then((decoded) => {
        if (decoded) {
          this.npcVoiceCache.delete(stem);
          this.npcVoiceCache.set(stem, decoded);
          while (this.npcVoiceCache.size > MAX_NPC_VOICE_CACHE) {
            const oldest = this.npcVoiceCache.keys().next().value;
            if (oldest === undefined) break;
            this.npcVoiceCache.delete(oldest);
          }
        }
        this.npcVoicePending.delete(stem);
        return decoded;
      })
      .catch(() => {
        this.npcVoicePending.delete(stem);
        return null;
      });
    this.npcVoicePending.set(stem, req);
    return req;
  }

  /** Plays a character-cast neural-TTS NPC dialogue or mission voice-over MP3 lazily on demand. */
  public playNpcVoice(
    stem: string,
    opts?: { volume?: number; onStart?: () => void; onEnd?: () => void },
  ): boolean {
    if (!this.ctx || !this.enabled || !this.npcVoicesEnabled || !AVAILABLE_NPC_VOICE_STEMS.has(stem)) {
      return false;
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    this.stopNpcVoice();
    const seq = ++this.npcVoiceRequestSeq;
    const ctx = this.ctx;
    const volume = opts?.volume ?? 0.72;

    void this.loadNpcVoiceBuffer(stem).then((buf) => {
      if (!buf || !this.enabled || !this.npcVoicesEnabled || this.ctx !== ctx || seq !== this.npcVoiceRequestSeq) {
        return;
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const g = ctx.createGain();
      g.gain.value = volume;
      src.connect(g);
      g.connect(ctx.destination);
      this.activeNpcVoiceSource = src;
      this.activeNpcVoiceGain = g;
      this.activeNpcVoiceOnEnd = opts?.onEnd ?? null;
      src.onended = () => {
        src.onended = null;
        try {
          src.disconnect();
          g.disconnect();
        } catch {
          // ignore
        }
        if (this.activeNpcVoiceSource === src) {
          this.activeNpcVoiceSource = null;
          this.activeNpcVoiceGain = null;
          const cb = this.activeNpcVoiceOnEnd;
          this.activeNpcVoiceOnEnd = null;
          cb?.();
        }
      };
      opts?.onStart?.();
      src.start();
    });
    return true;
  }

  public silenceContinuous(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.engineGain?.gain.setTargetAtTime(0, now, 0.05);
    this.exhaustNoiseGain?.gain.setTargetAtTime(0, now, 0.05);
    this.roadRollGain?.gain.setTargetAtTime(0, now, 0.06);
    this.turboAirGain?.gain.setTargetAtTime(0, now, 0.05);
    this.driftGain?.gain.setTargetAtTime(0, now, 0.04);
    this.hornGain?.gain.setTargetAtTime(0, now, 0.03);
    this.trafficGain?.gain.setTargetAtTime(0, now, 0.08);
    this.oceanGain?.gain.setTargetAtTime(0, now, 0.12);
    this.crowdGain?.gain.setTargetAtTime(0, now, 0.12);
    this.clubGain?.gain.setTargetAtTime(0, now, 0.08);
    this.sirenGain?.gain.setTargetAtTime(0, now, 0.06);
    this.sirenMp3Gain?.gain.setTargetAtTime(0, now, 0.06);
    this.heliGain?.gain.setTargetAtTime(0, now, 0.08);
    if (this.activeVoiceSource) {
      try {
        this.activeVoiceSource.stop();
      } catch {
        // already ended
      }
      this.activeVoiceSource = null;
    }
  }

  /** Spatialized Metro Police wail/yelp siren (rich MP3 loops with instant synth fallback). */
  public updatePoliceSiren(
    active: boolean,
    elapsed: number,
    gainNorm: number,
    pan: number,
    heatLevel: number,
  ): void {
    if (!this.ctx || !this.enabled || !this.sirenOsc || !this.sirenGain || !this.sirenPanner) return;
    const now = this.ctx.currentTime;
    if (!active || gainNorm <= 0.004) {
      if (!this.sirenSilenced) {
        this.sirenSilenced = true;
        this.sirenGain.gain.setTargetAtTime(0, now, 0.09);
        this.sirenMp3Gain?.gain.setTargetAtTime(0, now, 0.09);
      }
      return;
    }
    this.sirenSilenced = false;

    const wantMode: 'wail' | 'yelp' = heatLevel >= 3 ? 'yelp' : 'wail';
    const mp3Buf = this.policeAudioCache.get(wantMode === 'yelp' ? 'siren_yelp' : 'siren_wail');

    if (mp3Buf && this.sirenMp3Gain && this.sirenMp3Panner) {
      // Mute synth fallback once rich MP3 siren loop is ready
      this.sirenGain.gain.setTargetAtTime(0, now, 0.05);
      if (this.sirenMp3Mode !== wantMode || !this.sirenMp3Source) {
        if (this.sirenMp3Source) {
          try {
            this.sirenMp3Source.stop();
          } catch {
            // ignore
          }
          try {
            this.sirenMp3Source.disconnect();
          } catch {
            // ignore
          }
        }
        const src = this.ctx.createBufferSource();
        src.buffer = mp3Buf;
        src.loop = true;
        src.connect(this.sirenMp3Gain);
        src.start();
        this.sirenMp3Source = src;
        this.sirenMp3Mode = wantMode;
      }
      this.sirenMp3Panner.pan.setTargetAtTime(clamp(pan, -0.88, 0.88), now, 0.05);
      this.sirenMp3Gain.gain.setTargetAtTime(clamp(gainNorm, 0, 1) * 0.16, now, 0.07);
      return;
    }

    // Fallback oscillator siren while MP3 buffers are still decoding
    const rate = heatLevel >= 3 ? 2.85 : 0.72;
    const sweep = 0.5 + 0.5 * Math.sin(elapsed * Math.PI * 2 * rate);
    const freq = 590 + sweep * 660;
    this.sirenOsc.frequency.setTargetAtTime(freq, now, 0.025);
    this.sirenPanner.pan.setTargetAtTime(clamp(pan, -0.88, 0.88), now, 0.05);
    this.sirenGain.gain.setTargetAtTime(clamp(gainNorm, 0, 1) * 0.055, now, 0.06);
  }

  /** Spatialized 5-star SCPD Air-1 helicopter turbine rotor chop overhead! */
  public updateHelicopterRotor(active: boolean, gainNorm: number, pan: number): void {
    if (!this.ctx || !this.enabled || !this.heliGain || !this.heliPanner) return;
    const now = this.ctx.currentTime;
    if (!active || gainNorm <= 0.004) {
      if (!this.heliSilenced) {
        this.heliSilenced = true;
        this.heliGain.gain.setTargetAtTime(0, now, 0.14);
      }
      return;
    }
    this.heliSilenced = false;

    const heliBuf = this.policeAudioCache.get('heli_rotor');
    if (heliBuf) {
      if (!this.heliSource) {
        const src = this.ctx.createBufferSource();
        src.buffer = heliBuf;
        src.loop = true;
        src.connect(this.heliGain);
        src.start();
        this.heliSource = src;
      }
      this.heliPanner.pan.setTargetAtTime(clamp(pan, -0.85, 0.85), now, 0.06);
      this.heliGain.gain.setTargetAtTime(clamp(gainNorm, 0, 1) * 0.34, now, 0.1);
    } else {
      void this.loadPoliceBuffer('heli_rotor');
    }
  }

  /** Plays a neural-TTS Sol Coast Metro Police radio callout or street-officer shout MP3 cleanly. */
  public playPoliceVoice(key: PoliceVoiceKey, priority = false): void {
    if (!this.ctx || !this.enabled) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    const nowMs = performance.now();
    if (!priority && this.activeVoiceSource && nowMs - this.lastVoiceStartMs < 2400) {
      return;
    }
    this.lastVoiceStartMs = nowMs;

    const ctx = this.ctx;
    void this.loadPoliceBuffer(key).then((buf) => {
      if (!buf || !this.enabled || this.ctx !== ctx) return;
      if (this.activeVoiceSource) {
        try {
          this.activeVoiceSource.stop();
        } catch {
          // ignore
        }
        this.activeVoiceSource = null;
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const g = ctx.createGain();
      g.gain.value = key.startsWith('officer_') ? 0.56 : 0.46;
      src.connect(g);
      g.connect(ctx.destination);
      src.onended = () => {
        src.onended = null;
        try {
          src.disconnect();
          g.disconnect();
        } catch {
          // ignore
        }
        if (this.activeVoiceSource === src) {
          this.activeVoiceSource = null;
        }
      };
      this.activeVoiceSource = src;
      src.start();
    });
  }

  /** Crisp police radio dispatch squelch & dual-tone alert beep when a law offense escalates Wanted Stars. */
  public playPoliceDispatch(): void {
    if (!this.ctx || !this.noiseBuf || !this.enabled) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    const now = this.ctx.currentTime;
    // Brief radio squelch burst
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2100;
    bp.Q.value = 2.4;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.001, now);
    ng.gain.linearRampToValueAtTime(0.04, now + 0.008);
    ng.gain.exponentialRampToValueAtTime(0.0008, now + 0.065);
    src.connect(bp);
    bp.connect(ng);
    ng.connect(this.ctx.destination);
    autoDisconnect(src, bp, ng);
    src.start(now, Math.random() * 1.2, 0.075);

    // Dual police dispatch chirp
    for (const [offset, freq] of [
      [0.04, 1180],
      [0.13, 1520],
    ] as const) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      g.gain.setValueAtTime(0.0008, now + offset);
      g.gain.linearRampToValueAtTime(0.055, now + offset + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0006, now + offset + 0.075);
      osc.connect(g);
      g.connect(this.ctx.destination);
      autoDisconnect(osc, g);
      osc.start(now + offset);
      osc.stop(now + offset + 0.085);
    }
  }

  public updateDriving(
    inCar: boolean,
    rpmNorm: number,
    throttle: number,
    driftAmount: number,
    horn: boolean,
    profile: EngineSoundProfile = 'exotic-v12',
    shiftActive = false,
    speedNorm = 0,
  ): void {
    if (!this.ctx || !this.enabled) {
      this.silenceContinuous();
      return;
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    const now = this.ctx.currentTime;
    if (!inCar) {
      if (!this.drivingSilenced) {
        this.drivingSilenced = true;
        this.engineGain?.gain.setTargetAtTime(0, now, 0.05);
        this.exhaustNoiseGain?.gain.setTargetAtTime(0, now, 0.05);
        this.roadRollGain?.gain.setTargetAtTime(0, now, 0.06);
        this.turboAirGain?.gain.setTargetAtTime(0, now, 0.05);
        this.driftGain?.gain.setTargetAtTime(0, now, 0.04);
        this.hornGain?.gain.setTargetAtTime(0, now, 0.03);
      }
      return;
    }
    this.drivingSilenced = false;

    const rpm = clamp(rpmNorm, 0.04, 1.05);
    const spd = clamp(speedNorm, 0, 1.1);
    const load = clamp(Math.abs(throttle), 0, 1);

    // Unified band-limited PeriodicWave + combustion-lope + dual-muffler acoustic engine synth
    if (this.activeEngineProfile !== profile && this.engineOscA && this.engineOscB) {
      this.activeEngineProfile = profile;
      const wave = this.engineWaveMap[profile] ?? this.engineWaveMap['sport-v6'];
      if (wave) {
        this.engineOscA.setPeriodicWave(wave);
        this.engineOscB.setPeriodicWave(wave);
      }
    }

    const cfg = ENGINE_SYNTH_PROFILES[profile] ?? ENGINE_SYNTH_PROFILES['sport-v6'];
    const freq = cfg.idleHz + (cfg.redlineHz - cfg.idleHz) * rpm;
    const shiftDip = shiftActive && profile !== 'electric-ev' ? 0.42 : 1.0;

    this.engineOscA?.frequency.setTargetAtTime(freq, now, 0.024);
    this.engineOscB?.frequency.setTargetAtTime(freq * cfg.bankRatio, now, 0.024);
    this.engineSubOsc?.frequency.setTargetAtTime(freq * cfg.subRatio, now, 0.024);
    this.engineOscAGain?.gain.setTargetAtTime(0.56, now, 0.04);
    const bankGain = cfg.bankGainIdle + (cfg.bankGainHigh - cfg.bankGainIdle) * rpm;
    this.engineOscBGain?.gain.setTargetAtTime(bankGain, now, 0.04);
    this.engineSubGain?.gain.setTargetAtTime(cfg.subLvl, now, 0.04);

    // Combustion-firing lope: stronger tactile idle/low-RPM chug, smoothing out cleanly into a high-RPM sing
    const lopeHz = Math.max(4, freq * cfg.lopeRatio);
    const lopeAmt = cfg.lopeDepth * (1 - rpm * 0.55) * (0.75 + load * 0.35);
    this.engineLopeOsc?.frequency.setTargetAtTime(lopeHz, now, 0.03);
    this.engineLopeDepth?.gain.setTargetAtTime(lopeAmt, now, 0.04);

    // Dynamic muffler cutoff: opens up warmly under throttle & high RPM, mellows down when coasting!
    const mufCutoff = cfg.mufBase + cfg.mufSpan * (rpm * 0.62 + load * 0.42);
    this.engineResonator?.frequency.setTargetAtTime(cfg.resHz + rpm * 65, now, 0.04);
    this.engineMuffler1?.frequency.setTargetAtTime(mufCutoff, now, 0.03);
    this.engineMuffler2?.frequency.setTargetAtTime(mufCutoff * 1.45, now, 0.03);

    const engVol =
      profile === 'electric-ev'
        ? cfg.baseVol * clamp((rpm - 0.05) * 1.15, 0, 1) * (0.55 + load * 0.55)
        : (cfg.baseVol * 0.38 + cfg.baseVol * 0.46 * load + cfg.baseVol * 0.34 * rpm) * shiftDip;
    this.engineGain?.gain.setTargetAtTime(engVol, now, 0.032);

    // Mechanical exhaust/intake breath noise tied to RPM + throttle load
    const exVol =
      profile === 'electric-ev'
        ? cfg.airVol * spd
        : cfg.airVol * (0.2 + rpm * 0.55 + load * 0.68) * shiftDip;
    this.exhaustNoiseFilter?.frequency.setTargetAtTime(160 + rpm * 420 + load * 190, now, 0.04);
    this.exhaustNoiseGain?.gain.setTargetAtTime(exVol, now, 0.04);

    // Warm asphalt tire-roll & wind rush scaling smoothly with vehicle speed (grounds every car!)
    const rollVol = clamp(spd * spd * 0.036 + spd * 0.012, 0, 0.044);
    this.roadRollFilter?.frequency.setTargetAtTime(180 + spd * 340, now, 0.08);
    this.roadRollGain?.gain.setTargetAtTime(rollVol, now, 0.08);

    // Silky filtered-air turbo spool rush (no piercing sine whistle)
    if (cfg.turboVol > 0) {
      const tAir =
        profile === 'electric-ev'
          ? cfg.turboVol * clamp((rpm - 0.1) * 1.1, 0, 1)
          : cfg.turboVol * clamp((rpm - 0.38) * 1.5, 0, 1) * (0.25 + load * 0.85) * shiftDip;
      this.turboAirFilter?.frequency.setTargetAtTime(1150 + rpm * 1450, now, 0.045);
      this.turboAirGain?.gain.setTargetAtTime(tAir, now, 0.05);
    } else {
      this.turboAirGain?.gain.setTargetAtTime(0, now, 0.05);
    }

    const driftVol = clamp(driftAmount * 0.075, 0, 0.075);
    this.driftGain?.gain.setTargetAtTime(driftVol, now, 0.04);

    this.hornGain?.gain.setTargetAtTime(horn ? 0.065 : 0, now, 0.02);
    void this.hornOscA;
    void this.hornOscB;
  }

  /**
   * Subtle, organic exhaust/air transients accompanying real gear shifts
   * (main pitch drop / rev-match comes naturally from the engine voice itself — zero cheesy synth beeps!).
   */
  public playGearShift(profile: EngineSoundProfile, kind: 'up' | 'down'): void {
    if (!this.ctx || !this.noiseBuf || !this.enabled || profile === 'electric-ev') return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    const now = this.ctx.currentTime;

    if (kind === 'up') {
      if (profile === 'turbo-jdm') {
        // Clean, subtle pneumatic blow-off air release ("tssh")
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuf;
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(1950, now);
        bp.frequency.exponentialRampToValueAtTime(1100, now + 0.14);
        bp.Q.value = 3.2;
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.0008, now);
        g.gain.linearRampToValueAtTime(0.032, now + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0005, now + 0.15);
        src.connect(bp);
        bp.connect(g);
        g.connect(this.ctx.destination);
        autoDisconnect(src, bp, g);
        src.start(now, Math.random() * 1.2, 0.16);
      } else if (profile === 'exotic-v12' || profile === 'muscle-v8' || profile === 'flat6') {
        // Warm, muted dual-clutch exhaust pressure puff (lowpass filtered, no harsh buzz)
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuf;
        const lp = this.ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = profile === 'muscle-v8' ? 280 : 440;
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(0.038, now + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0006, now + 0.075);
        src.connect(lp);
        lp.connect(g);
        g.connect(this.ctx.destination);
        autoDisconnect(src, lp, g);
        src.start(now, Math.random() * 1.2, 0.085);
      } else {
        // Very subtle muted mechanical shift thump on V6 / Taxi / SUV
        const thud = this.ctx.createOscillator();
        const tg = this.ctx.createGain();
        thud.type = 'sine';
        thud.frequency.setValueAtTime(78, now);
        thud.frequency.exponentialRampToValueAtTime(42, now + 0.055);
        tg.gain.setValueAtTime(0.001, now);
        tg.gain.linearRampToValueAtTime(0.022, now + 0.006);
        tg.gain.exponentialRampToValueAtTime(0.0006, now + 0.06);
        thud.connect(tg);
        tg.connect(this.ctx.destination);
        autoDisconnect(thud, tg);
        thud.start(now);
        thud.stop(now + 0.07);
      }
    } else {
      // Downshift: subtle warm exhaust overrun puff while the main engine voice smoothly rev-matches up!
      const isSporty =
        profile === 'exotic-v12' || profile === 'muscle-v8' || profile === 'flat6' || profile === 'turbo-jdm';
      if (!isSporty) return;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = profile === 'muscle-v8' ? 210 : 340;
      bp.Q.value = 1.4;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.028, now + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0006, now + 0.09);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.ctx.destination);
      autoDisconnect(src, bp, g);
      src.start(now, Math.random() * 1.2, 0.1);
    }
  }

  /** Updates subtle continuous spatialized ambience (passing traffic hum, ocean surf, Club Neon bass). */
  public updateWorldAmbience(params: WorldAmbienceParams): void {
    if (!this.ctx || !this.enabled) return;
    const now = this.ctx.currentTime;

    // Passing traffic tire/engine roll (more audible on foot, subtly attenuated inside a car cabin or indoors)
    if (params.nearestTraffic && params.nearestTraffic.gain > 0.005) {
      const cabinAtten = params.inInteriorId ? 0.22 : params.inCar ? 0.45 : 1.0;
      const spdFactor = clamp(params.nearestTraffic.speedMps / 16, 0.25, 1.25);
      const vol = params.nearestTraffic.gain * 0.028 * spdFactor * cabinAtten;
      this.trafficGain?.gain.setTargetAtTime(vol, now, 0.07);
      this.trafficPanner?.pan.setTargetAtTime(params.nearestTraffic.pan, now, 0.06);
      this.trafficOsc?.frequency.setTargetAtTime(52 + spdFactor * 44, now, 0.08);
      this.trafficFilter?.frequency.setTargetAtTime(220 + spdFactor * 260, now, 0.08);
    } else {
      this.trafficGain?.gain.setTargetAtTime(0, now, 0.09);
    }

    // Gentle coastal ocean surf swell (7-second natural wave cycle)
    if (params.oceanProximity > 0.02 && !params.inInteriorId) {
      const swell = 0.62 + 0.38 * Math.sin(params.elapsed * 0.85);
      const carAtten = params.inCar ? 0.45 : 1.0;
      const vol = params.oceanProximity * swell * 0.024 * carAtten;
      this.oceanGain?.gain.setTargetAtTime(vol, now, 0.14);
      this.oceanFilter?.frequency.setTargetAtTime(240 + swell * 190, now, 0.16);
    } else {
      this.oceanGain?.gain.setTargetAtTime(0, now, 0.15);
    }

    const crowd = clamp(params.crowd ?? 0, 0, 1), keen = clamp(params.crowdKeen ?? 0, 0, 1);
    const sway = 0.85 + 0.15 * Math.sin(params.elapsed * 0.7) * Math.sin(params.elapsed * 0.23 + 1);
    this.crowdGain?.gain.setTargetAtTime(crowd * sway * (0.05 + keen * 0.09), now, 0.35);
    this.crowdFilter?.frequency.setTargetAtTime(480 + keen * 520, now, 0.35);

    // Subtle muffled Club Neon 124 BPM sub-bass pulse inside or right outside the nightclub
    if (params.clubProximity > 0.04) {
      const beatPhase = (params.elapsed * (124 / 60)) % 1;
      const kickEnv = Math.exp(-beatPhase * 8.5);
      const vol = params.clubProximity * kickEnv * 0.052;
      this.clubOsc?.frequency.setTargetAtTime(48 + kickEnv * 26, now, 0.015);
      this.clubGain?.gain.setTargetAtTime(vol, now, 0.015);
    } else {
      this.clubGain?.gain.setTargetAtTime(0, now, 0.1);
    }
  }

  /**
   * Understated, realistic surface-aware footstep (works for both the player and nearby spatialized NPCs).
   */
  public playFootstep(
    surface: FootstepSurface,
    volume = 1.0,
    pan = 0,
    isSprint = false,
    isAmbientNpc = false,
  ): void {
    if (!this.ctx || !this.noiseBuf || !this.enabled || volume <= 0.02) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    const now = this.ctx.currentTime;
    if (isAmbientNpc) {
      if (now - this.lastNpcStepTime < 0.085) return;
      this.lastNpcStepTime = now;
    } else {
      if (now - this.lastPlayerStepTime < 0.135) return;
      this.lastPlayerStepTime = now;
    }

    // Subtle natural step-to-step pitch & amplitude jitter so walking never sounds robotic
    const jitter = 0.9 + Math.random() * 0.2;
    const sprintBoost = isSprint ? 1.32 : 1.0;
    const v = clamp(volume, 0.02, 1.2) * sprintBoost;

    const panner = this.ctx.createStereoPanner();
    panner.pan.value = clamp(pan, -0.88, 0.88);
    panner.connect(this.ctx.destination);

    // 1. Filtered shoe-scuff noise transient (reusing shared noiseBuf at a random offset)
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;

    const filter = this.ctx.createBiquadFilter();
    const nGain = this.ctx.createGain();
    let dur = 0.055;
    let noiseVol = 0.042;
    let thumpHz = 115;
    let thumpVol = 0.032;

    if (surface === 'sand') {
      filter.type = 'lowpass';
      filter.frequency.value = 720 * jitter;
      filter.Q.value = 0.6;
      dur = 0.095;
      noiseVol = 0.052;
      thumpVol = 0.0; // Sand has soft granular crunch, no hard heel knock
    } else if (surface === 'wood') {
      filter.type = 'bandpass';
      filter.frequency.value = 460 * jitter;
      filter.Q.value = 1.6;
      dur = 0.065;
      noiseVol = 0.048;
      thumpHz = 148 * jitter;
      thumpVol = 0.044;
    } else if (surface === 'tile') {
      filter.type = 'bandpass';
      filter.frequency.value = 1520 * jitter;
      filter.Q.value = 2.2;
      dur = 0.045;
      noiseVol = 0.042;
      thumpHz = 162 * jitter;
      thumpVol = 0.034;
    } else if (surface === 'carpet') {
      filter.type = 'lowpass';
      filter.frequency.value = 310 * jitter;
      filter.Q.value = 0.7;
      dur = 0.058;
      noiseVol = 0.032;
      thumpHz = 86 * jitter;
      thumpVol = 0.02;
    } else {
      // concrete / asphalt
      filter.type = 'bandpass';
      filter.frequency.value = 840 * jitter;
      filter.Q.value = 1.1;
      dur = 0.052;
      noiseVol = 0.044;
      thumpHz = 118 * jitter;
      thumpVol = 0.032;
    }

    const hasThump = thumpVol > 0.001;
    let pendingPannerUsers = hasThump ? 2 : 1;
    const releasePanner = () => {
      if (--pendingPannerUsers <= 0) {
        try {
          panner.disconnect();
        } catch {
          // ignore
        }
      }
    };

    const startOffset = Math.random() * 1.4;
    nGain.gain.setValueAtTime(0.0008, now);
    nGain.gain.linearRampToValueAtTime(noiseVol * v, now + 0.006);
    nGain.gain.exponentialRampToValueAtTime(0.0005, now + dur);

    src.connect(filter);
    filter.connect(nGain);
    nGain.connect(panner);
    src.onended = () => {
      src.onended = null;
      try {
        src.disconnect();
        filter.disconnect();
        nGain.disconnect();
      } catch {
        // ignore
      }
      releasePanner();
    };
    src.start(now, startOffset, dur + 0.01);

    // 2. Subtle damped heel-weight body thud (gives steps real physical grounding)
    if (hasThump) {
      const osc = this.ctx.createOscillator();
      const oGain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(thumpHz, now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(42, thumpHz * 0.42), now + 0.048);

      oGain.gain.setValueAtTime(0.0008, now);
      oGain.gain.linearRampToValueAtTime(thumpVol * v, now + 0.005);
      oGain.gain.exponentialRampToValueAtTime(0.0005, now + 0.052);

      osc.connect(oGain);
      oGain.connect(panner);
      osc.onended = () => {
        osc.onended = null;
        try {
          osc.disconnect();
          oGain.disconnect();
        } catch {
          // ignore
        }
        releasePanner();
      };
      osc.start(now);
      osc.stop(now + 0.06);
    }
  }

  /** Subtle push-off scuff when jumping on foot. */
  public playJump(surface: FootstepSurface): void {
    this.playFootstep(surface, 0.75, 0, true, false);
  }

  /** Grounded two-foot landing thud scaled gently by fall speed. */
  public playLand(surface: FootstepSurface, impactNorm = 0.65): void {
    if (!this.ctx || !this.noiseBuf || !this.enabled) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    const now = this.ctx.currentTime;
    const strength = clamp(impactNorm, 0.25, 1.0);

    // Low kinetic landing thump
    const osc = this.ctx.createOscillator();
    const oGain = this.ctx.createGain();
    osc.type = 'sine';
    const startHz = surface === 'wood' ? 125 : surface === 'sand' || surface === 'carpet' ? 78 : 102;
    osc.frequency.setValueAtTime(startHz, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.095);
    oGain.gain.setValueAtTime(0.001, now);
    oGain.gain.linearRampToValueAtTime(0.085 * strength, now + 0.007);
    oGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.11);
    osc.connect(oGain);
    oGain.connect(this.ctx.destination);
    autoDisconnect(osc, oGain);
    osc.start(now);
    osc.stop(now + 0.12);

    // Matching surface scuff
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = surface === 'sand' || surface === 'carpet' ? 'lowpass' : 'bandpass';
    filter.frequency.value = surface === 'sand' ? 620 : surface === 'tile' ? 1200 : 680;
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.001, now);
    nGain.gain.linearRampToValueAtTime(0.06 * strength, now + 0.006);
    nGain.gain.exponentialRampToValueAtTime(0.0006, now + 0.09);
    src.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.ctx.destination);
    autoDisconnect(src, filter, nGain);
    src.start(now, Math.random() * 1.2, 0.1);
  }

  /** Realistic mechanical door latch / car door thud / warm brass hotel elevator bell. */
  public playDoorLatch(kind: 'car' | 'room' | 'elevator'): void {
    if (!this.ctx || !this.noiseBuf || !this.enabled) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    const now = this.ctx.currentTime;

    if (kind === 'elevator') {
      // Classic warm brass hotel elevator bell ("ding!")
      for (const [freq, amp, decay] of [
        [1046.5, 0.075, 0.65],
        [2093.0, 0.025, 0.38],
      ] as const) {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        g.gain.setValueAtTime(0.0008, now);
        g.gain.linearRampToValueAtTime(amp, now + 0.006);
        g.gain.exponentialRampToValueAtTime(0.0006, now + decay);
        osc.connect(g);
        g.connect(this.ctx.destination);
        autoDisconnect(osc, g);
        osc.start(now);
        osc.stop(now + decay + 0.02);
      }
      return;
    }

    // Crisp metallic latch click
    const clickSrc = this.ctx.createBufferSource();
    clickSrc.buffer = this.noiseBuf;
    const clickFilter = this.ctx.createBiquadFilter();
    clickFilter.type = 'bandpass';
    clickFilter.frequency.value = kind === 'car' ? 1850 : 1250;
    clickFilter.Q.value = 3.0;
    const clickGain = this.ctx.createGain();
    clickGain.gain.setValueAtTime(0.001, now);
    clickGain.gain.linearRampToValueAtTime(0.055, now + 0.004);
    clickGain.gain.exponentialRampToValueAtTime(0.0006, now + 0.032);
    clickSrc.connect(clickFilter);
    clickFilter.connect(clickGain);
    clickGain.connect(this.ctx.destination);
    autoDisconnect(clickSrc, clickFilter, clickGain);
    clickSrc.start(now, Math.random() * 1.2, 0.04);

    // Solid door shut thump slightly after handle latch
    const tClose = now + (kind === 'car' ? 0.065 : 0.035);
    const thud = this.ctx.createOscillator();
    const thudGain = this.ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(kind === 'car' ? 115 : 155, tClose);
    thud.frequency.exponentialRampToValueAtTime(kind === 'car' ? 38 : 56, tClose + 0.095);
    thudGain.gain.setValueAtTime(0.001, tClose);
    thudGain.gain.linearRampToValueAtTime(kind === 'car' ? 0.14 : 0.065, tClose + 0.007);
    thudGain.gain.exponentialRampToValueAtTime(0.0006, tClose + 0.11);
    thud.connect(thudGain);
    thudGain.connect(this.ctx.destination);
    autoDisconnect(thud, thudGain);
    thud.start(tClose);
    thud.stop(tClose + 0.12);
  }

  /** Crisp melee swing whoosh (jab, cross, or heavy kick). */
  public playMeleeWhoosh(kind: 'punchLeft' | 'punchRight' | 'kick'): void {
    if (!this.ctx || !this.noiseBuf || !this.enabled) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    const startFreq = kind === 'kick' ? 680 : kind === 'punchRight' ? 920 : 1180;
    const endFreq = kind === 'kick' ? 240 : 380;
    const dur = kind === 'kick' ? 0.18 : 0.12;
    bp.frequency.setValueAtTime(startFreq, now);
    bp.frequency.exponentialRampToValueAtTime(endFreq, now + dur);
    bp.Q.value = 1.6;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(kind === 'kick' ? 0.12 : 0.085, now + 0.025);
    g.gain.exponentialRampToValueAtTime(0.0008, now + dur);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.ctx.destination);
    autoDisconnect(src, bp, g);
    src.start(now, Math.random() * 1.2, dur + 0.02);
  }

  /** Punchy melee impact thud (light jab/cross pop or heavy kick knockout crunch). */
  public playMeleeHit(heavy: boolean): void {
    if (!this.ctx || !this.noiseBuf || !this.enabled) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(heavy ? 155 : 195, now);
    osc.frequency.exponentialRampToValueAtTime(heavy ? 36 : 58, now + (heavy ? 0.17 : 0.095));
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(heavy ? 0.24 : 0.15, now + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0008, now + (heavy ? 0.18 : 0.11));
    osc.connect(g);
    g.connect(this.ctx.destination);
    autoDisconnect(osc, g);
    osc.start(now);
    osc.stop(now + (heavy ? 0.2 : 0.12));

    const snap = this.ctx.createBufferSource();
    snap.buffer = this.noiseBuf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = heavy ? 820 : 1250;
    filter.Q.value = 1.2;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.001, now);
    ng.gain.linearRampToValueAtTime(heavy ? 0.16 : 0.1, now + 0.004);
    ng.gain.exponentialRampToValueAtTime(0.0008, now + (heavy ? 0.11 : 0.065));
    snap.connect(filter);
    filter.connect(ng);
    ng.connect(this.ctx.destination);
    autoDisconnect(snap, filter, ng);
    snap.start(now, Math.random() * 1.2, heavy ? 0.12 : 0.075);
  }

  /** Sounds from an arena floor: the crowd, the referee's whistle, the bell and the ball. */
  public playArena(kind: 'cheer' | 'groan' | 'whistle' | 'bell' | 'bounce', volume = 1): void {
    if (!this.ctx || !this.noiseBuf || !this.enabled || volume < 0.02) return;
    const now = this.ctx.currentTime, g = this.ctx.createGain();
    g.connect(this.ctx.destination);
    g.gain.setValueAtTime(0.0008, now);
    if (kind === 'cheer' || kind === 'groan') {
      const src = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), long = kind === 'cheer' ? 2.8 : 1.3;
      src.buffer = this.noiseBuf;
      src.loop = true;
      f.type = 'bandpass';
      f.Q.value = 0.8;
      f.frequency.setValueAtTime(kind === 'cheer' ? 700 : 620, now);
      f.frequency.linearRampToValueAtTime(kind === 'cheer' ? 1250 : 330, now + long * 0.4);
      g.gain.linearRampToValueAtTime((kind === 'cheer' ? 0.13 : 0.05) * volume, now + 0.25);
      g.gain.exponentialRampToValueAtTime(0.0008, now + long);
      src.connect(f);
      f.connect(g);
      autoDisconnect(src, f, g);
      src.start(now, Math.random());
      src.stop(now + long + 0.05);
      return;
    }
    const long = kind === 'whistle' ? 0.5 : kind === 'bell' ? 1.8 : 0.12, tones = kind === 'whistle' ? [2650, 2790] : kind === 'bell' ? [880, 2210, 3540] : [92];
    g.gain.linearRampToValueAtTime((kind === 'whistle' ? 0.035 : kind === 'bell' ? 0.07 : 0.16) * volume, now + 0.008);
    if (kind === 'whistle') g.gain.setValueAtTime(0.035 * volume, now + 0.38);
    g.gain.exponentialRampToValueAtTime(0.0008, now + long);
    tones.forEach((hz, i) => {
      const osc = this.ctx!.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(kind === 'bounce' ? 150 : hz, now);
      if (kind === 'bounce') osc.frequency.exponentialRampToValueAtTime(hz, now + 0.05);
      osc.connect(g);
      if (i === tones.length - 1) autoDisconnect(osc, g); else autoDisconnect(osc);
      osc.start(now);
      osc.stop(now + long + 0.02);
    });
  }

  public playChime(kind: 'checkpoint' | 'complete' | 'enter' | 'paint' | 'fail'): void {
    if (!this.ctx || !this.enabled) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    const now = this.ctx.currentTime;
    const notes: Record<typeof kind, number[]> = {
      checkpoint: [587.33, 880],
      complete: [523.25, 659.25, 783.99, 1046.5],
      enter: [330, 440],
      paint: [440, 554.37, 659.25],
      fail: [311.13, 233.08],
    };

    notes[kind].forEach((freq, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = kind === 'fail' ? 'sawtooth' : 'triangle';
      osc.frequency.value = freq;
      const t0 = now + idx * 0.075;
      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.linearRampToValueAtTime(0.09, t0 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.24);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      autoDisconnect(osc, gain);
      osc.start(t0);
      osc.stop(t0 + 0.26);
    });
  }

  /**
   * Realistic synthesized impact audio for shoulder bumps, car-hits-person thuds,
   * and metallic vehicle fender-bender collisions. Cooldown-gated to prevent audio clipping.
   */
  public playImpact(kind: 'bump' | 'body' | 'car', intensity = 0.6): void {
    if (!this.ctx || !this.enabled) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    const now = this.ctx.currentTime;
    if (now - this.lastImpactTime < 0.085) return;
    this.lastImpactTime = now;

    const strength = clamp(intensity, 0.15, 1.0);

    // Low-end kinetic thump (sine pitch-drop)
    const thump = this.ctx.createOscillator();
    const thumpGain = this.ctx.createGain();
    thump.type = kind === 'car' ? 'triangle' : 'sine';
    const startHz = kind === 'car' ? 145 : kind === 'body' ? 120 : 95;
    const endHz = kind === 'car' ? 36 : 30;
    thump.frequency.setValueAtTime(startHz, now);
    thump.frequency.exponentialRampToValueAtTime(endHz, now + 0.14);

    const vol = (kind === 'bump' ? 0.14 : kind === 'body' ? 0.24 : 0.28) * strength;
    thumpGain.gain.setValueAtTime(0.001, now);
    thumpGain.gain.linearRampToValueAtTime(vol, now + 0.008);
    thumpGain.gain.exponentialRampToValueAtTime(0.0008, now + (kind === 'car' ? 0.22 : 0.16));

    thump.connect(thumpGain);
    thumpGain.connect(this.ctx.destination);
    autoDisconnect(thump, thumpGain);
    thump.start(now);
    thump.stop(now + 0.24);

    // Brief filtered noise crunch for car metal or heavy body knockdowns
    if ((kind === 'car' || kind === 'body') && this.noiseBuf) {
      const dur = kind === 'car' ? 0.18 : 0.1;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;

      const filter = this.ctx.createBiquadFilter();
      filter.type = kind === 'car' ? 'bandpass' : 'lowpass';
      filter.frequency.value = kind === 'car' ? 780 : 420;
      filter.Q.value = kind === 'car' ? 1.4 : 0.9;

      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime((kind === 'car' ? 0.2 : 0.12) * strength, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

      src.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.ctx.destination);
      autoDisconnect(src, filter, nGain);
      src.start(now, Math.random() * 1.2, dur + 0.01);
    }
  }

  public playPunchSwing(heavy = false): void {
    if (!this.ctx || !this.enabled || !this.noiseBuf) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    const now = this.ctx.currentTime;
    const dur = heavy ? 0.19 : 0.11;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(heavy ? 360 : 620, now);
    filter.frequency.exponentialRampToValueAtTime(heavy ? 180 : 280, now + dur);
    filter.Q.value = 1.6;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(heavy ? 0.16 : 0.11, now + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    autoDisconnect(src, filter, gain);
    src.start(now, Math.random() * 1.0, dur + 0.02);
  }

  public playPunchHit(kind: 'flesh' | 'metal' | 'wood' | 'block', heavy = false): void {
    if (!this.ctx || !this.enabled) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = kind === 'metal' || kind === 'block' ? 'triangle' : 'sine';
    const startHz =
      kind === 'metal' ? 460 : kind === 'block' ? 210 : kind === 'wood' ? 240 : heavy ? 175 : 155;
    const endHz = kind === 'metal' ? 120 : kind === 'block' ? 95 : 42;
    const dur = kind === 'metal' ? 0.18 : heavy ? 0.19 : 0.13;
    osc.frequency.setValueAtTime(startHz, now);
    osc.frequency.exponentialRampToValueAtTime(endHz, now + dur);

    const vol = (kind === 'block' ? 0.16 : heavy ? 0.3 : 0.22);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + dur);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    autoDisconnect(osc, gain);
    osc.start(now);
    osc.stop(now + dur + 0.01);

    if (this.noiseBuf) {
      const nDur = kind === 'metal' ? 0.11 : 0.075;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;

      const filter = this.ctx.createBiquadFilter();
      filter.type = kind === 'metal' || kind === 'wood' ? 'bandpass' : 'lowpass';
      filter.frequency.value = kind === 'metal' ? 1450 : kind === 'wood' ? 950 : 620;
      filter.Q.value = kind === 'metal' ? 2.2 : 1.0;

      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(heavy ? 0.18 : 0.12, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + nDur);

      src.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.ctx.destination);
      autoDisconnect(src, filter, nGain);
      src.start(now, Math.random() * 1.1, nDur + 0.01);
    }
  }

  public playExplosion(): void {
    if (!this.ctx || !this.enabled) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    const now = this.ctx.currentTime;

    const sub = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(115, now);
    sub.frequency.exponentialRampToValueAtTime(24, now + 0.65);
    subGain.gain.setValueAtTime(0.001, now);
    subGain.gain.linearRampToValueAtTime(0.38, now + 0.02);
    subGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.72);
    sub.connect(subGain);
    subGain.connect(this.ctx.destination);
    autoDisconnect(sub, subGain);
    sub.start(now);
    sub.stop(now + 0.74);

    if (this.noiseBuf) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1400, now);
      filter.frequency.exponentialRampToValueAtTime(140, now + 0.85);

      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.32, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.9);

      src.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.ctx.destination);
      autoDisconnect(src, filter, nGain);
      src.start(now, Math.random() * 0.4, 0.92);
    }
  }

  public playHydrantSpray(): void {
    if (!this.ctx || !this.enabled || !this.noiseBuf) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    const now = this.ctx.currentTime;
    const dur = 0.75;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1900, now);
    filter.frequency.exponentialRampToValueAtTime(980, now + dur);
    filter.Q.value = 0.85;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    autoDisconnect(src, filter, gain);
    src.start(now, Math.random() * 0.6, dur + 0.02);
  }
}
