import * as THREE from 'three';
import { garageLevel, inGarage } from './world/arenaSite';
import { enableVisibleOnlyMatrixUpdates, updateVisibleWorldMatrices } from './world/sceneMatrices';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

import {
  SoundEngine,
  computeSpatialPanGain,
  detectInteriorFootstepSurface,
  detectOutdoorFootstepSurface,
} from './core/audio';
import { InputManager } from './core/input';
import { clamp, distXZ, forwardFromYaw } from './core/math';
import { createCoastalBoatFleet, createCoastalBoatMeshes } from './entities/boats';
import {
  createPedestrianMeshes,
  createPedestrians,
  stepPedestrians,
} from './entities/pedestrians';
import {
  computeSafeExitPosition,
  createInitialPlayerState,
  createPlayerMesh,
  findNearestVehicle,
  resolvePlayerAgainstCruisers,
  stepPlayerOnFoot,
  type PlayerState,
} from './entities/player';
import {
  createTrafficCars,
  createTrafficMeshes,
  findNearestTrafficCar,
  relocateTrafficCarAway,
  stepTraffic,
} from './entities/traffic';
import {
  DEFAULT_VEHICLES,
  PAINT_FINISHES,
  createActiveHeadlightRig,
  createVehicleConfigForModel,
  createVehicleMesh,
  createVehicleState,
  getModelDisplayName,
  resolveVehiclePairCollisions,
  speedToMph,
  stepVehiclePhysics,
  type VehicleConfig,
  type VehicleMeshHandles,
  type VehicleState,
} from './entities/vehicle';
import { createCity } from './art/city';
import { lightLamps } from './art/lamps';
import { peek } from './art/surfaces';
import type { VehicleKind as CarModelKind } from './art/vehicles';
import { CameraController } from './systems/camera';
import { healHealth } from './core/health';
import {
  createDestructibleProps,
  respawnKnockedOutPlayer,
  startPlayerAttack,
  stepCombatSystem,
  type CombatEvent,
  type CombatTargetInfo,
} from './systems/combat';
import { CrashEffectsSystem } from './systems/crashEffects';
import {
  DRAW_DISTANCE_PROFILES,
  createPresetSettings,
  type GraphicsPresetId,
  detectHardwareProfile,
  loadGraphicsSettings,
  probeGpuRendererString,
  saveGraphicsSettings,
  type GraphicsSettings,
} from './systems/graphicsSettings';
import { MissionManager, createMissionBeacons, type MissionDef } from './systems/missions';
import { createMissionNpcRenderer } from './systems/missionNpcs';
import {
  clearWorldSave,
  loadWorld,
  saveWorld,
  serializeWorldState,
} from './systems/persistence';
import {
  HOSPITAL_RELEASE,
  METRO_PRECINCT_RELEASE,
  PursuitManager,
  createPursuitRenderer,
  type LawOffenseKind,
} from './systems/pursuit';
import { RESPRAY_BAYS, WorldActivityManager, createWorldActivityVisuals } from './systems/worldActivities';
import { TowSystem, createTowTruckMesh, type TowEvent } from './systems/towTruck';
import {
  lockpickTierAt,
  nextLockpickTier,
  purchaseLockpick,
  startTheft,
  stealDurationSec,
  stepTheft,
  theftProgress01,
  type TheftChannel,
} from './systems/bikeTheft';
import {
  createDuffleState,
  dropDuffleOnDowned,
  duffleFaceValue,
  dufflePayout,
  restoreDuffleState,
  sellDuffleToFence,
  stealEstateLoot,
} from './systems/duffle';
import {
  clearEstateEntryDelays,
  createEstateSecurity,
  estateAlarmNoteText,
  resetTrippedEstateAlarms,
  residentReachedPanel,
  restoreEstateAlarmStates,
  tickEstateSecurity,
  tryEstateDisarm,
  tryEstateTakedown,
  witnessEstateSteal,
  type EstateSecurityEvent,
} from './systems/estateSecurity';
import { EstateResidents } from './systems/estateResidents';
// Type-only: the real module (and its 4.3 MB Rapier3D WASM chunk) is
// dynamic-imported lazily in bootstrap() — see ensureRagdollWorld().
import type { RagdollPhysicsWorld } from './systems/ragdollWorld';
import { HudController } from './ui/hud';
import { MinimapRenderer } from './ui/minimap';
import { NpcDialogueController, type DialogueOption } from './ui/npcDialogue';
import { QuestJournalController } from './ui/questJournal';
import { TouchControlsController, type TouchControlsMode } from './ui/touchControls';
import {
  createCityBlueprint,
  getDistrictAt,
  getGroundHeight,
  isDeepWater,
  ESTATE_DOORS,
  ESTATE_HOUSES,
  ESTATE_LOOT,
  ESTATE_LOTS,
  ESTATE_VARIANT_BLOCKS,
  estateLocalToWorld,
  FENCE_PAYOUT_RATE,
  FENCE_SPEC,
  PORT_TRACTOR_SPOTS,
  PRECINCT_YARD,
  TOWN,
  TRAILER_LOTS,
  isInJunkYard,
  setEstateDoorColliderOpen,
  setResprayDoorColliderOpen,
  type EstateDoorSpec,
  type EstateLootItem,
} from './world/cityData';
import {
  BOOKABLE_FLIGHTS,
  evaluateAirportSimulation,
  type PlayerFlightTicket,
} from './world/airportSimulation';
import {
  FLOOR_STRIDE_Y,
  INTERIORS,
  INTERIOR_ORIGIN_Y,
  findNearbyBuildingEntrance,
  findNearbyInteriorDoor,
  findNearbyInteriorElevator,
  findNearbyInteriorNpc,
  getFloorFromPlayerY,
  getInteriorRoomAt,
  interiorLocalToWorld,
  stepPlayerInInterior,
  type InteriorDef,
  type InteriorNpcDef,
} from './world/interiors';
import { createInteriorSystem } from './world/interiorSystem';
import { SkySystem, TIME_PRESETS, formatTimeLabel } from './world/sky';
import {
  BLOOM_CONFIG,
  computeBloomStrength,
  computeExposure,
  createCinematicGradePass,
  ScreenSpaceAoPass,
} from './world/postfx';
import { buildLaneGraph } from './world/laneGraph';
import { buildSidewalkGraph } from './world/sidewalkGraph';
import { createTrafficSignalController } from './world/trafficSignals';
import type { DistrictId } from './world/types';
import { ARENA_ID, CREW_PASS, arenaStage } from './world/arenaInside';
import { ARENA_CENTRE, setEventParking } from './world/arenaSite';
import { ArenaLaw, type ArenaLawEvent, GO_IN_AGAIN } from './systems/arenaLaw';
import { ArenaShow, DOORS_OPEN, SHOW_START, nextEvent } from './systems/arenaShow';
import { JAIL_CELL, JAIL_VISIT_ID, PRECINCT_ID, PrecinctLaw, VISITOR_PASS, type LawEvent } from './systems/precinctLaw';

async function bootstrap(): Promise<void> {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  const minimapCanvas = document.getElementById('minimap-canvas') as HTMLCanvasElement;
  const loadingScreen = document.getElementById('loading-screen');
  const loadingBarFill = document.getElementById('loading-bar-fill');
  const loadingStatus = document.getElementById('loading-status');
  const loadingPct = document.getElementById('loading-pct');
  const loadingTip = document.getElementById('loading-tip');
  const hudEl = document.getElementById('hud');

  const tips = [
    'Tip: Look for glowing golden [!] markers above sidewalk & indoor contacts — press [E] to talk, ask for intel, and accept contracts!',
    'Tip: Press [J] anytime to open your full Mission Journal, read up on every contract, and lock GPS directly onto any contact.',
    'Tip: On foot, tap Left-Click (or [G]) for a 3-hit melee combo (Jab → Cross → Power Kick KO) and hold [Q] or Right-Click to guard!',
    'Tip: Drive into any paint-splattered Respray Garage (follow the minimap square) — the door opens, closes behind you, and reopens when the respray is done. Press [E] inside for paint, repair & heat clear.',
    'Tip: Wrecked cars get towed to the Everglade Junkyard on the west edge — reclaim yours there, or steal a junker and limp it to a garage for a full rebuild.',
  ];
  if (loadingTip) {
    loadingTip.textContent = tips[Math.floor(Math.random() * tips.length)];
  }

  const totalSteps = 100;
  let completedSteps = 0;
  const advanceLoading = (label?: string, count = 1) => {
    completedSteps = Math.min(totalSteps, completedSteps + count);
    const pct = Math.round((completedSteps / totalSteps) * 100);
    if (loadingBarFill) loadingBarFill.style.width = `${Math.max(2, pct)}%`;
    if (loadingPct) loadingPct.textContent = `${pct}%`;
    if (label && loadingStatus) loadingStatus.textContent = label;
  };

  // Yield 2 animation frames so the browser immediately paints the loading screen on frame 0 (zero black screen!)
  await new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );
  advanceLoading('Building Sol Coast metropolis…', 1);

  // Detect host device tier (powerful Mac/PC vs Samsung tablet / mobile) and load persisted graphics preferences
  const isIPhoneHost = /iPhone|iPod/i.test(navigator.userAgent ?? '');
  const initialProbeGpu = probeGpuRendererString();
  const initialHwProfile = detectHardwareProfile({ gpuRenderer: initialProbeGpu });
  let graphicsSettings: GraphicsSettings = loadGraphicsSettings(initialHwProfile.recommendedPreset);
  if (isIPhoneHost && graphicsSettings.preset === 'low') {
    // Ensure returning iPhone players receive updated low-preset VRAM guardrails (e.g. reflections: 'off')
    graphicsSettings = createPresetSettings('low');
  }
  const activeWebGLAntialias = graphicsSettings.antialias;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: activeWebGLAntialias,
    powerPreference: 'high-performance',
  });
  let webglContextLost = false;
  canvas.addEventListener(
    'webglcontextlost',
    (e) => {
      e.preventDefault();
      webglContextLost = true;
      console.warn('[SolCoast] WebGL context lost; pausing render loop.');
    },
    false,
  );
  canvas.addEventListener(
    'webglcontextrestored',
    () => {
      webglContextLost = false;
      renderer.setPixelRatio(effectivePixelRatio);
      renderer.setSize(window.innerWidth, window.innerHeight, false);
    },
    false,
  );
  const hwProfile = detectHardwareProfile({
    gpuRenderer: probeGpuRendererString(renderer.getContext()) || initialProbeGpu,
  });
  const computeTargetPixelRatio = (scale: number) =>
    Math.min(Math.max(window.devicePixelRatio || 1, 1), Math.max(0.5, scale));

  // Accumulate draw/triangle stats across every pass of a frame (shadow map, scene, post-FX);
  // with autoReset each composer pass wiped the counters and the overlay showed "1 draws".
  renderer.info.autoReset = false;
  let effectivePixelRatio = computeTargetPixelRatio(graphicsSettings.resolutionScale);
  renderer.setPixelRatio(effectivePixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = graphicsSettings.shadows !== 'off';
  renderer.shadowMap.type =
    graphicsSettings.shadows === 'high' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = computeExposure(0);

  const initialDrawProf = DRAW_DISTANCE_PROFILES[graphicsSettings.drawDistance];
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(
    62,
    window.innerWidth / window.innerHeight,
    0.25,
    initialDrawProf.cameraFar,
  );

  // Lazily-allocated Post-Processing Pipeline (RenderPass -> Crisp HDR Bloom -> OutputPass -> Photographic Grade).
  // When Post-FX is 'off', skips allocating the offscreen HalfFloat MSAA FBO entirely (saves ~40-80MB VRAM + bandwidth on tablets!).
  let composer: EffectComposer | null = null;
  let bloomPass: UnrealBloomPass | null = null;
  let aoPass: ScreenSpaceAoPass | null = null;
  let cinematicPass: ReturnType<typeof createCinematicGradePass> | null = null;
  const syncCinematicTexelSize = (w: number, h: number) => {
    if (cinematicPass?.uniforms.uTexelSize) {
      cinematicPass.uniforms.uTexelSize.value.set(1 / Math.max(1, w * effectivePixelRatio), 1 / Math.max(1, h * effectivePixelRatio));
    }
  };
  const ensureComposer = () => {
    if (composer) return;
    // 2x MSAA on HalfFloat FBO cuts MSAA bandwidth in half while keeping razor-sharp edges
    const fboSamples = activeWebGLAntialias ? 2 : 0;
    const renderTarget = new THREE.WebGLRenderTarget(window.innerWidth, window.innerHeight, {
      type: THREE.HalfFloatType,
      samples: fboSamples,
      // Scene depth is kept as a texture so the AO pass can read it without re-rendering the city
      depthTexture: new THREE.DepthTexture(window.innerWidth, window.innerHeight),
    });
    composer = new EffectComposer(renderer, renderTarget);
    composer.setPixelRatio(effectivePixelRatio);
    composer.setSize(window.innerWidth, window.innerHeight);
    composer.addPass(new RenderPass(scene, camera));
    aoPass = new ScreenSpaceAoPass(camera, window.innerWidth, window.innerHeight);
    composer.addPass(aoPass);
    bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      BLOOM_CONFIG.dayStrength,
      BLOOM_CONFIG.radius,
      BLOOM_CONFIG.threshold,
    );
    composer.addPass(bloomPass);
    composer.addPass(new OutputPass());
    cinematicPass = createCinematicGradePass();
    syncCinematicTexelSize(window.innerWidth, window.innerHeight);
    composer.addPass(cinematicPass);
  };
  if (graphicsSettings.postProcessing !== 'off') {
    ensureComposer();
  }

  let lastNightFactor = 0.0;
  const renderFrame = (nightFactor: number, speedNorm = 0) => {
    lastNightFactor = nightFactor;
    updateVisibleWorldMatrices(scene);
    renderer.toneMappingExposure = computeExposure(nightFactor);
    if (graphicsSettings.postProcessing === 'off') {
      renderer.render(scene, camera);
      return;
    }
    ensureComposer();
    // Skip the 16-pass UnrealBloomPass during bright daylight (where bloomStrength is 0.03 and
    // threshold 1.32 is virtually invisible); seamlessly activates at dusk/night for neon & headlights!
    const bloomStrength = computeBloomStrength(nightFactor);
    const useBloom = graphicsSettings.postProcessing === 'full' && nightFactor > 0.12;
    if (aoPass) aoPass.enabled = graphicsSettings.postProcessing === 'full';
    if (bloomPass) {
      bloomPass.enabled = useBloom;
      if (useBloom) {
        bloomPass.strength = bloomStrength;
      }
    }
    if (cinematicPass) {
      cinematicPass.uniforms.uNightFactor.value = nightFactor;
      cinematicPass.uniforms.uSpeedNorm.value = speedNorm;
    }
    composer!.render();
  };

  // Yields between steps so the loading bar keeps moving while the city is put up.
  const yieldFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  const blueprint = createCityBlueprint();
  const trafficSignals = createTrafficSignalController(blueprint.trafficSignals);
  const laneGraph = buildLaneGraph(blueprint.trafficNodes);
  const sidewalkGraph = buildSidewalkGraph(blueprint);
  const sky = new SkySystem(scene, renderer);
  const cityStart = completedSteps;
  const cityHandles = await createCity(scene, blueprint, async (share) => {
    const label = share <= 0.2 ? 'Laying out streets & beaches…' : share < 0.7 ? 'Raising the neighborhoods…' : share < 0.9 ? 'Planting palms & parks…' : 'Finishing the skyline…';
    advanceLoading(label, Math.round(cityStart + share * 70) - completedSteps);
    await yieldFrame();
  });
  const beaconRenderer = createMissionBeacons(scene);
  const interiorSystem = createInteriorSystem(scene, cityHandles.streetLamps);
  const worldActivityVisuals = createWorldActivityVisuals(scene);
  const pursuitRenderer = createPursuitRenderer(scene);

  // Create all drivable vehicles: 8 coastal fleet cars + 7 Club Neon VIP Parking Lot cars + curbside parked street cars!
  const vipLotConfigs = blueprint.parkedLotCars.map((pc, idx) =>
    createVehicleConfigForModel(
      idx < 7 ? `vip-lot-${idx}` : `street-parked-${idx - 7}`,
      pc.modelKind,
      pc.x,
      pc.z,
      pc.yaw,
      idx < 7 ? `VIP ${getModelDisplayName(pc.modelKind)}` : `Parked ${getModelDisplayName(pc.modelKind)}`,
      pc.paintHex,
    ),
  );
  // Drivable Port Sol yard tractors parked along the west fence.
  const tractorConfigs = PORT_TRACTOR_SPOTS.map((spot, idx) =>
    createVehicleConfigForModel(
      `port-tractor-${idx + 1}`,
      'yardtruck',
      spot.x,
      spot.z,
      spot.yaw,
      `Yard Tractor ${idx + 1}`,
    ),
  );
  // Rideable bicycles parked beside the city bike racks (+ a few bespoke spots).
  const bikeKinds: CarModelKind[] = ['bike_cruiser', 'bike_road', 'bike_beach'];
  const bikeConfigs: VehicleConfig[] = [];
  const bikeSpots: Array<{ x: number; z: number; yaw: number }> = blueprint.bikeRacks
    .filter((_, i) => i % 2 === 0)
    .map((rack) => ({ x: rack.x, z: rack.z + 2.1, yaw: rack.yaw }));
  const rackSpotCount = bikeSpots.length; // rack spots are locked; bespoke spots below are free
  bikeSpots.push(
    { x: 152.5, z: 34, yaw: Math.PI * 0.5 },
    { x: 152.5, z: 52, yaw: Math.PI * 0.5 },
    { x: -352, z: 258, yaw: 0 },
    { x: -608, z: 264, yaw: 0 },
  );
  for (const [spotIdx, spot] of bikeSpots.entries()) {
    // Cap raised from 56: every rack spot must get its locked bike (the old
    // cap silently left the later avenues' racks empty).
    if (DEFAULT_VEHICLES.length + vipLotConfigs.length + tractorConfigs.length + bikeConfigs.length >= 72) break;
    if (isDeepWater(spot.x, spot.z)) continue;
    const idx = bikeConfigs.length;
    const cfg = createVehicleConfigForModel(
      `bike-${idx + 1}`,
      bikeKinds[idx % bikeKinds.length],
      spot.x,
      spot.z,
      spot.yaw,
      undefined,
      undefined,
      idx % 4,
    );
    if (spotIdx < rackSpotCount) cfg.locked = true;
    bikeConfigs.push(cfg);
  }
  // Parked cars in the north-plains town driveways (estates + trailer park).
  const townCarConfigs: VehicleConfig[] = [];
  {
    const estateKinds: CarModelKind[] = ['ev', 'gt', 'suv'];
    ESTATE_LOTS.slice(0, 3).forEach((lot, i) => {
      townCarConfigs.push(
        createVehicleConfigForModel(
          `town-estate-${i + 1}`,
          estateKinds[i % estateKinds.length],
          lot.x + 14,
          lot.z + lot.facing * 10,
          lot.facing > 0 ? Math.PI : 0,
        ),
      );
    });
    const trailerKinds: CarModelKind[] = ['suv', 'coupe', 'jdm', 'suv', 'gt', 'ev'];
    [1, 5, 9, 18, 36, 54].forEach((lotIdx, i) => {
      const lot = TRAILER_LOTS[lotIdx];
      if (!lot) return;
      townCarConfigs.push(
        createVehicleConfigForModel(
          `town-trailer-${i + 1}`,
          trailerKinds[i % trailerKinds.length],
          lot.x + 3,
          lot.z + lot.facing * 5.5,
          lot.facing > 0 ? Math.PI : 0,
        ),
      );
    });
  }
  const vehicles: VehicleState[] = [
    ...DEFAULT_VEHICLES,
    ...vipLotConfigs,
    ...tractorConfigs,
    ...bikeConfigs,
    ...townCarConfigs,
  ].map(createVehicleState);
  const vehicleMeshes = new Map<string, VehicleMeshHandles>();
  for (const v of vehicles) {
    vehicleMeshes.set(v.id, createVehicleMesh(v, scene));
  }
  const activeHeadlights = createActiveHeadlightRig(scene);
  let commandeeredCounter = 0;

  // Player, missions, world activities, pursuit & persistent world state
  const missions = new MissionManager();
  const worldActivities = new WorldActivityManager();
  const pursuit = new PursuitManager();
  let sprintBoostTimer = 0;
  let cash = 1500;
  let lockpickTier = 0;
  let bikeTheft: TheftChannel | null = null;
  let timeOfDayHours = TIME_PRESETS[0].hour;
  let timePresetIdx = 0;
  const discoveredDistricts = new Set<DistrictId>(['ocean-drive']);
  const ownedKeycards = new Set<string>();
  const openDoorIds = new Set<string>();
  // Palmetto Estates burglary: duffle of stolen loot + working house doors
  const duffle = createDuffleState();
  const openEstateDoorIds = new Set<string>();
  // Mansion security: residents, armed alarms, entry delays, code notes
  const estateSecurity = createEstateSecurity();
  const estateKnownCodes = new Set<number>();
  const estateResidents = new EstateResidents(scene, blueprint.colliders);
  let playerFlightTicket: PlayerFlightTicket | null = null;
  let securityAlertCooldown = 0;
  let player: PlayerState = createInitialPlayerState(vehicles[0]);

  const saved = loadWorld();
  let restoredSave = false;
  if (saved) {
    restoredSave = true;
    cash = saved.cash;
    lockpickTier = saved.lockpickTier ?? 0;
    timeOfDayHours = saved.timeOfDayHours;
    for (const sv of saved.vehicles) {
      const target = vehicles.find((v) => v.id === sv.id);
      if (target) {
        if (!isDeepWater(sv.x, sv.z)) {
          target.x = sv.x;
          target.z = sv.z;
          target.y = getGroundHeight(sv.x, sv.z);
          target.yaw = sv.yaw;
        }
        target.paintIndex =
          ((Math.trunc(sv.paintIndex) % PAINT_FINISHES.length) + PAINT_FINISHES.length) %
          PAINT_FINISHES.length;
        target.odometerMeters = sv.odometerMeters;
        if (sv.hp !== undefined) {
          target.hp = clamp(sv.hp, 0, target.maxHp);
          target.wrecked = target.hp <= 0;
          if (target.wrecked) {
            target.headlightsOn = false;
          }
        }
        if (sv.junker === true) {
          target.junker = true;
        }
        target.inJunkyard = isInJunkYard(target.x, target.z);
        if (target.config.customColorHex === undefined || target.paintIndex !== target.config.defaultPaintIndex) {
          vehicleMeshes.get(target.id)?.applyPaint(target.paintIndex);
        }
      }
    }
    if (!isDeepWater(saved.player.x, saved.player.z)) {
      const groundY = getGroundHeight(saved.player.x, saved.player.z);
      player.x = saved.player.x;
      player.y = Math.max(groundY, saved.player.y);
      player.z = saved.player.z;
      player.yaw = saved.player.yaw;
    }
    if (saved.player.hp !== undefined) {
      player.hp = clamp(saved.player.hp, 25, player.maxHp);
    }
    player.vehicleId =
      saved.player.vehicleId &&
      vehicles.some((v) => v.id === saved.player.vehicleId && !v.wrecked)
        ? saved.player.vehicleId
        : null;
    player.walkedMeters = saved.player.walkedMeters;
    saved.completedMissions.forEach((id) => missions.completedIds.add(id));
    for (const [missionId, bestSec] of Object.entries(saved.bestTimes)) {
      missions.setBestTime(missionId, bestSec);
    }
    saved.discoveredDistricts.forEach((d) => discoveredDistricts.add(d));
    saved.hotelKeycards?.forEach((k) => ownedKeycards.add(k));
    saved.collectedStashes?.forEach((s) => worldActivities.collectedStashes.add(s));
    saved.completedRamps?.forEach((r) => worldActivities.completedRamps.add(r));
  }

  const playerMesh = createPlayerMesh(scene);
  if (saved) {
    restoreEstateAlarmStates(estateSecurity, saved.estateAlarms);
    (saved.estateKnownCodes ?? []).forEach((known, i) => {
      if (known) estateKnownCodes.add(i);
    });
    restoreDuffleState(duffle, saved.stolenEstateLoot ?? [], saved.duffleLoot ?? []);
    for (const id of duffle.takenIds) cityHandles.setEstateLootVisible(id, false);
    playerMesh.setDuffleVisible(duffle.carriedIds.length > 0);
  }
  for (const sec of estateSecurity) {
    cityHandles.setEstateAlarmState(sec.lotIndex, sec.alarm);
  }

  const toggleEstateDoor = (door: EstateDoorSpec): boolean => {
    const open = !openEstateDoorIds.has(door.id);
    if (open) openEstateDoorIds.add(door.id);
    else openEstateDoorIds.delete(door.id);
    setEstateDoorColliderOpen(door, open);
    cityHandles.setEstateDoorOpen(door.id, open);
    sound.playDoorLatch('room');
    return open;
  };

  const applyEstateSecurityEvents = (events: readonly EstateSecurityEvent[]) => {
    for (const ev of events) {
      const sec = estateSecurity[ev.lotIndex];
      const addr = ESTATE_HOUSES[ev.lotIndex].address;
      if (ev.type === 'entry-started') {
        sound.playChime('fail');
        hud.showToast(`ALARM ARMED at ${addr} — foyer keypad, ${20}s to disarm!`, 'warn');
      } else if (ev.type === 'entry-warning') {
        sound.playChime('fail');
        hud.showToast('ALARM: 5 seconds left!', 'warn');
      } else if (ev.type === 'alarm-tripped') {
        estateResidents.setMode(ev.lotIndex, 'hiding');
        pursuit.reportOffense('heist-alarm', blueprint.trafficNodes, player.x, player.z, blueprint.colliders);
        cityHandles.setEstateAlarmState(ev.lotIndex, 'tripped');
        sound.playChime('fail');
        hud.showToast(`ALARM TRIPPED at ${addr} — SCPD Priority 1 responding!`, 'warn');
        persistNow(false);
      } else if (ev.type === 'resident-alerting') {
        estateResidents.setMode(ev.lotIndex, 'toPanel');
        hud.showToast(`The resident at ${addr} spotted you — stop them before they hit the alarm panel!`, 'warn');
      } else if (ev.type === 'resident-calmed') {
        estateResidents.setMode(ev.lotIndex, 'wander');
        hud.showToast(`Resident at ${addr} lost sight of you… for now.`, 'info');
      } else if (ev.type === 'resident-woke') {
        estateResidents.setMode(ev.lotIndex, 'wander');
        hud.showToast(`The resident at ${addr} is waking up!`, 'warn');
      }
      void sec;
    }
  };

  const resetEstateAlarmsAfterDowned = () => {
    clearEstateEntryDelays(estateSecurity);
    const hadTripped = estateSecurity.some((sec) => sec.alarm === 'tripped');
    resetTrippedEstateAlarms(estateSecurity);
    for (const sec of estateSecurity) cityHandles.setEstateAlarmState(sec.lotIndex, sec.alarm);
    if (hadTripped) persistNow(false);
  };

  const stealEstateItem = (item: EstateLootItem) => {
    const stolen = stealEstateLoot(duffle, item);
    if (!stolen) return;
    cityHandles.setEstateLootVisible(item.id, false);
    playerMesh.setDuffleVisible(true);
    sound.playChime('complete');
    const sec = estateSecurity[item.lotIndex];
    let heatNote = '';
    // Seen by the resident? They sprint for the panel — or panic-trip it.
    const witnessed =
      sec.occupied &&
      (sec.resident === 'home' || sec.resident === 'suspicious') &&
      estateResidents.seesPlayer(item.lotIndex, player.x, player.z);
    if (witnessed) {
      applyEstateSecurityEvents(witnessEstateSteal(sec));
      heatNote = ' — THE RESIDENT SAW YOU!';
    } else if (sec.alarm === 'tripped') {
      const report = pursuit.reportOffense('heist-alarm', blueprint.trafficNodes, player.x, player.z, blueprint.colliders);
      if (report) heatNote = ' — alarm already tripped, SCPD is coming!';
    }
    // Clean steal (alarm disabled/off, unseen): no heat at all. Preparation pays.
    hud.showToast(
      `Stole ${item.label} ($${item.value.toLocaleString()} at Marlowe's) — duffle now $${duffleFaceValue(duffle).toLocaleString()}${heatNote}`,
      'success',
    );
    persistNow(false);
  };

  /** Drops the duffle on knock-out; returns face value lost (0 when empty). */
  const loseDuffleOnDowned = (): number => {
    if (duffle.carriedIds.length === 0) return 0;
    const lostValue = duffleFaceValue(duffle);
    const returned = dropDuffleOnDowned(duffle);
    for (const id of returned) cityHandles.setEstateLootVisible(id, true);
    playerMesh.setDuffleVisible(false);
    return lostValue;
  };
  const missionNpcRenderer = createMissionNpcRenderer(scene);

  // Ambient AI traffic cars & varied locals (leaner clone pools on iPhone to stay well under iOS JetSam RAM!).
  // Sized so the High preset (0.75 density) runs ~60 cars / ~90 locals: busy streets without every
  // sidewalk packed with skinned avatars that each cost several draw calls.
  const trafficPoolSize = isIPhoneHost ? 48 : 80;
  const pedPoolSize = isIPhoneHost ? 64 : 120;
  const trafficCars = createTrafficCars(blueprint.trafficNodes, trafficPoolSize);
  const trafficMeshes = createTrafficMeshes(trafficCars, scene);

  // City tow service + Everglade Junkyard: settled wrecks get winched to the yard,
  // where traffic wrecks become stealable junkers and fleet wrecks await reclaim.
  const towSystem = new TowSystem(laneGraph);
  const towTruckMesh = createTowTruckMesh(scene);
  let junkerCounter = 0;
  let resprayPending: { bayId: string; vehicleId: string } | null = null;

  const spawnJunkerFromTraffic = (tc: (typeof trafficCars)[number]): VehicleState => {
    const newId = `junker-${++junkerCounter}`;
    const cfg = createVehicleConfigForModel(
      newId,
      tc.modelKind,
      tc.x,
      tc.z,
      tc.yaw,
      `${getModelDisplayName(tc.modelKind)} (Junker)`,
      tc.color,
    );
    const junker = createVehicleState(cfg);
    junker.y = tc.y;
    junker.hp = Math.max(10, Math.round(junker.maxHp * 0.22));
    junker.wrecked = false;
    junker.headlightsOn = false;
    junker.junker = true;
    junker.inJunkyard = true;
    const meshHandle = createVehicleMesh(junker, scene);
    const curDrawProf = DRAW_DISTANCE_PROFILES[graphicsSettings.drawDistance];
    meshHandle.applyGraphicsOptions({
      renderDist: curDrawProf.vehicleRenderDist,
      shadows: graphicsSettings.shadows,
      reflections: graphicsSettings.reflections,
      particlesAndSkids: graphicsSettings.particlesAndSkids,
    });
    // Bound the junk pile: evict the farthest parked junker beyond 10 live ones.
    const liveJunkers = vehicles.filter((v) => v.junker);
    if (liveJunkers.length >= 10) {
      let evict: VehicleState | null = null;
      let evictD = 60;
      for (const v of liveJunkers) {
        if (v.id === player.vehicleId) continue;
        const d = distXZ(v.x, v.z, player.x, player.z);
        if (d > evictD) {
          evictD = d;
          evict = v;
        }
      }
      if (evict) {
        const idx = vehicles.indexOf(evict);
        if (idx >= 0) vehicles.splice(idx, 1);
        vehicleMeshes.get(evict.id)?.dispose();
        vehicleMeshes.delete(evict.id);
      }
    }
    vehicles.push(junker);
    vehicleMeshes.set(junker.id, meshHandle);
    return junker;
  };

  const handleTowEvents = (events: TowEvent[]): void => {
    for (const ev of events) {
      if (ev.type === 'dispatched') {
        if (ev.isPlayerVehicle) {
          hud.showToast(`City Tow is hauling your wrecked ${ev.vehicleName} to the Everglade Junkyard…`, 'warn');
        } else if (distXZ(ev.x, ev.z, player.x, player.z) < 90) {
          hud.showToast('Tow truck dispatched to a wreck nearby.', 'info');
        }
      } else if (ev.type === 'loaded') {
        if (ev.isPlayerVehicle) {
          hud.showToast(`Tow truck winched your ${ev.vehicleName} — Everglade Junkyard bound.`, 'info');
        }
      } else if (ev.type === 'deliveredTraffic') {
        const tc = ev.car;
        const wasNear = distXZ(tc.x, tc.z, player.x, player.z) < 120;
        spawnJunkerFromTraffic(tc);
        relocateTrafficCarAway(tc, blueprint.trafficNodes, player.x, player.z);
        if (wasNear) {
          hud.showToast('A wreck was towed into Everglade Junkyard — a fresh junker joins the pile. Steal one, limp it to a garage!', 'info');
        }
      } else if (ev.type === 'deliveredVehicle') {
        hud.showToast(
          `Your ${ev.vehicle.name} was towed to Everglade Junkyard — reclaim it at the lot ($150), then limp to a garage.`,
          'warn',
        );
      }
    }
  };

  const runTowStep = (dt: number, activeId: string | null, focusX: number, focusZ: number): void => {
    const events = towSystem.step(dt, {
      trafficCars,
      activeTrafficCount,
      vehicles,
      activeVehicleId: activeId,
      elapsed,
    });
    if (events.length > 0) handleTowEvents(events);
    towTruckMesh.sync(towSystem.truck, elapsed, dt, focusX, focusZ);
  };
  const pedestrians = createPedestrians(pedPoolSize, sidewalkGraph);
  const pedestrianMeshes = createPedestrianMeshes(pedestrians, scene);
  const coastalBoats = createCoastalBoatFleet();
  const boatMeshes = createCoastalBoatMeshes(coastalBoats, scene);
  advanceLoading('Populating streets & venues…', 10);
  await yieldFrame();

  // Rapier3D lives in its own ~4.3 MB lazy chunk, fetched only when a ragdoll
  // is actually needed (first player/pedestrian impact), not on the critical
  // loading path. Pending impacts are not cleared until this world exists, so
  // a hit that lands while it is still loading simply spawns a beat later.
  let ragdollWorld: RagdollPhysicsWorld | null = null;
  let ragdollLoad: Promise<RagdollPhysicsWorld | null> | null = null;
  const ensureRagdollWorld = (): Promise<RagdollPhysicsWorld | null> => {
    if (ragdollWorld) return Promise.resolve(ragdollWorld);
    ragdollLoad ??= import('./systems/ragdollWorld')
      .then(({ RagdollPhysicsWorld: LazyRagdollPhysicsWorld }) =>
        LazyRagdollPhysicsWorld.create(blueprint),
      )
      .then((rw) => {
        ragdollWorld = rw;
        return rw;
      })
      .catch((err) => {
        console.warn('[SolCoast] Rapier3D physics init failed, keeping kinematic fallback.', err);
        ragdollLoad = null; // allow a later impact to retry
        return null;
      });
    return ragdollLoad;
  };

  advanceLoading('Entering Sol Coast…', 5);
  await yieldFrame();

  const input = new InputManager(canvas);
  const cameraCtrl = new CameraController();
  cameraCtrl.yaw = player.yaw;
  const hud = new HudController();
  const minimap = new MinimapRenderer(minimapCanvas);
  const npcDialogue = new NpcDialogueController();
  const questJournal = new QuestJournalController();
  const sound = new SoundEngine();
  const crashEffects = new CrashEffectsSystem(scene);
  const propRegistry = createDestructibleProps(blueprint);
  let activeTargetInfo: CombatTargetInfo | null = null;

  const handleCombatEvents = (events: CombatEvent[], indoorDef: InteriorDef | null): void => {
    const floor = indoorDef ? getFloorFromPlayerY(player.y, indoorDef) : 0;
    for (const ev of events) {
      if (ev.targetLabel !== undefined) {
        activeTargetInfo = {
          label: ev.targetLabel,
          hp: ev.targetHp ?? 0,
          maxHp: ev.targetMaxHp ?? 100,
          kind: ev.targetKind ?? 'person',
          dead: ev.targetHp !== undefined ? ev.targetHp <= 0 : false,
          timer: 3.6,
        };
      }
      const worldPt = indoorDef
        ? interiorLocalToWorld(indoorDef, ev.x, ev.y, ev.z, floor)
        : null;
      const ex = worldPt ? worldPt.x : ev.x;
      const ey = worldPt ? worldPt.y : ev.y;
      const ez = worldPt ? worldPt.z : ev.z;

      switch (ev.kind) {
        case 'swing':
          sound.playPunchSwing(Boolean(ev.heavy));
          break;
        case 'hit':
        case 'ko': {
          const mat = ev.hitMaterial ?? 'flesh';
          sound.playPunchHit(mat, Boolean(ev.heavy || ev.kind === 'ko'));
          if (graphicsSettings.particlesAndSkids) {
            crashEffects.spawnHitBurst(ex, ey, ez, ev.nx ?? 0, ev.nz ?? 1, mat);
          }
          if (ev.kind === 'hit' && ev.intensity >= 0.7) {
            cameraCtrl.addImpactShake(0.14);
          } else if (ev.kind === 'ko') {
            cameraCtrl.addImpactShake(0.24);
          }
          if (indoorDef && ev.targetNpcId) {
            const officer = indoorDef.npcs.find((n) => n.id === ev.targetNpcId)?.uniform === 'police';
            if (officer) reportLawOffense('assault-officer');
            if (indoorDef.id === ARENA_ID) handleArenaEvents(arenaLaw.struck(indoorDef.npcs.find((n) => n.id === ev.targetNpcId)?.uniform === 'security'));
            if (indoorDef.id === PRECINCT_ID) handleLawEvents(precinctLaw.struck(officer ? null : 'Assault Inside a Police Station'));
          }
          if (!indoorDef && ev.targetKind === 'person') {
            reportLawOffense('assault');
            if (ev.kind === 'ko') {
              hud.showCombatCombo(ev.heavy ? 'POWER KICK KNOCKOUT!' : 'KNOCKOUT!');
            } else if (ev.heavy) {
              hud.showCombatCombo('HEAVY STRIKE!');
            } else if (player.attackKind === 'jab') {
              hud.showCombatCombo('LEFT JAB!');
            } else if (player.attackKind === 'cross') {
              hud.showCombatCombo('RIGHT CROSS ×2!');
            } else if (player.attackKind === 'hook') {
              hud.showCombatCombo('POWER HOOK ×3!');
            }
          }
          if (ev.cashReward) {
            cash += ev.cashReward;
          }
          break;
        }
        case 'explosion':
          sound.playExplosion();
          if (graphicsSettings.particlesAndSkids) {
            crashEffects.spawnExplosion(ex, ey, ez);
          }
          cameraCtrl.addImpactShake(0.62);
          hud.showToast('Vehicle destroyed!', 'warn');
          if (!indoorDef) {
            reportLawOffense('reckless-driving');
          }
          break;
        case 'prop-damage':
          sound.playPunchHit(ev.hitMaterial ?? 'wood', Boolean(ev.heavy));
          if (graphicsSettings.particlesAndSkids) {
            crashEffects.spawnHitBurst(ex, ey, ez, ev.nx ?? 0, ev.nz ?? 1, ev.hitMaterial ?? 'wood');
          }
          break;
        case 'prop-break':
          sound.playPunchHit(ev.hitMaterial ?? 'wood', true);
          if (graphicsSettings.particlesAndSkids) {
            crashEffects.spawnHitBurst(ex, ey, ez, ev.nx ?? 0, ev.nz ?? 1, ev.hitMaterial ?? 'wood');
          }
          cameraCtrl.addImpactShake(0.18);
          if (ev.propKind !== undefined && ev.propIndex !== undefined) {
            cityHandles.markPropBroken(
              ev.propKind,
              ev.propIndex,
              ev.propX ?? ev.x,
              ev.propY ?? ev.y,
              ev.propZ ?? ev.z,
              ev.propYaw ?? 0,
              ev.nx,
              ev.nz,
            );
          }
          if (ev.cashReward) {
            cash += ev.cashReward;
          }
          break;
        case 'hydrant-burst':
          sound.playHydrantSpray();
          sound.playPunchHit('metal', true);
          cameraCtrl.addImpactShake(0.24);
          if (graphicsSettings.particlesAndSkids) {
            crashEffects.spawnHydrantGeyser(ex, (ev.propY ?? ev.y) + 0.35, ez);
          }
          if (ev.propKind !== undefined && ev.propIndex !== undefined) {
            cityHandles.markPropBroken(
              ev.propKind,
              ev.propIndex,
              ev.propX ?? ev.x,
              ev.propY ?? ev.y,
              ev.propZ ?? ev.z,
              ev.propYaw ?? 0,
              ev.nx,
              ev.nz,
            );
          }
          break;
        case 'player-hurt':
          sound.playPunchHit(ev.hitMaterial ?? 'flesh', ev.intensity > 0.7);
          cameraCtrl.addImpactShake(
            ev.hitMaterial === 'block' ? 0.08 : clamp(ev.intensity * 0.28, 0.1, 0.34),
          );
          break;
        case 'player-ko': {
          sound.playPunchHit('flesh', true);
          cameraCtrl.addImpactShake(0.45);
          if (indoorDef?.id === PRECINCT_ID) {
            hud.showToast('Officers have you on the floor. You are under arrest.', 'warn');
            break;
          }
          missions.cancelMission();
          const hadHeat = pursuit.heatLevel > 0;
          pursuit.onPlayerDowned();
          sound.updatePoliceSiren(false, elapsed, 0, 0, 0);
          sound.updateHelicopterRotor(false, 0, 0);
          hud.showToast(
            hadHeat
              ? 'Knocked out! EMS en route to Biscayne Medical — police pursuit called off.'
              : 'Knocked out! EMS en route to Biscayne Medical...',
            'warn',
          );
          break;
        }
      }
    }
  };

  let paused = false;
  let pausedRenderedOnce = false;
  let bustedModalOpen = false;
  let elapsed = 0;
  let autoSaveTimer = 0;
  let inspectOverride: { cx: number; cy: number; cz: number; tx: number; ty: number; tz: number } | null = null;
  let lastDistrictId: DistrictId = getDistrictAt(player.x, player.z).id;
  let activeInterior: InteriorDef | null = null;
  let interiorTransitionCooldown = 0;
  const precinctLaw = new PrecinctLaw();
  /** Keycards in the player's pocket plus whatever the police station has issued for this visit. */
  const heldPasses = (): ReadonlySet<string> =>
    activeInterior?.id === PRECINCT_ID
      ? new Set([...ownedKeycards, ...precinctLaw.passes])
      : activeInterior?.id === ARENA_ID && arenaCrew()
        ? new Set([...ownedKeycards, CREW_PASS])
        : ownedKeycards;

  // ─── The arena: what is on, who may go where, and the trade in the locker rooms ───
  const arenaShow = new ArenaShow();
  const arenaLaw = new ArenaLaw();
  arenaShow.day = saved?.arenaDay ?? 0;
  /** The day a crew pass was bought for, the day Skeet last sold a bag, and whether that bag is in hand. */
  let crewPassDay = -1;
  let bagDay = -1;
  let hasBag = false;
  const arenaJob = (): string | null => (missions.active?.def.id.startsWith('arena-') ? missions.active.def.id : null);
  // People who hire the player for a job in the arena lend them a pass.
  const arenaCrew = (): boolean => crewPassDay === arenaShow.day || arenaJob() !== null;
  const jobBag = (): boolean => (arenaJob() === 'arena-locker-connect' || arenaJob() === 'arena-shake-the-tree') && missions.active!.stepIndex === 2;
  let arenaNight = '';
  /** Fills or empties the car parks and changes the screens outside, when nobody is there to see cars appear. */
  const syncArenaNight = () => {
    const full = arenaShow.phase() !== 'closed', next = nextEvent(arenaShow.day, timeOfDayHours), key = `${arenaShow.day}${full}${next.inDays}`;
    if (key === arenaNight || (arenaNight !== '' && !activeInterior && distXZ(player.x, player.z, ARENA_CENTRE.x, ARENA_CENTRE.z) < 330)) return;
    arenaNight = key;
    setEventParking(full, (x, y, z) => vehicles.some((v) => Math.abs(v.y - y) < 2 && distXZ(v.x, v.z, x, z) < 4.6));
    cityHandles.setArenaNight(full, { title: next.event.title, small: next.inDays === 0 ? next.event.small : next.inDays === 1 ? 'TOMORROW 19:30' : `IN ${next.inDays} DAYS`, color: next.event.color });
  };
  /** Puts the player back on the street, by the front door or the side door. */
  const leaveVenue = (def: InteriorDef, side: boolean) => {
    const door = side && def.sideDoor ? { x: def.sideDoor.outX, z: def.sideDoor.outZ, yaw: def.sideDoor.outYaw } : { x: def.entranceX, z: def.entranceZ, yaw: def.outdoorExitYaw };
    if (def.id === ARENA_ID) arenaLaw.reset();
    interiorTransitionCooldown = 0.4;
    activeInterior = null;
    openDoorIds.clear();
    interiorSystem.setActiveInterior(null);
    cityHandles.setActiveInteriorBuilding(null);
    setOutdoorVisible(true);
    sky.setIndoors(false);
    player.x = door.x;
    player.y = getGroundHeight(door.x, door.z);
    player.z = door.z;
    player.yaw = door.yaw;
    player.vx = 0;
    player.vy = 0;
    player.vz = 0;
    player.speed = 0;
    player.grounded = true;
    cameraCtrl.yaw = door.yaw;
    cameraCtrl.snap();
    camera.far = DRAW_DISTANCE_PROFILES[graphicsSettings.drawDistance].cameraFar;
    camera.updateProjectionMatrix();
    sound.playDoorLatch('room');
  };
  const handleArenaEvents = (events: ArenaLawEvent[]) => {
    for (const ev of events) {
      if (ev.type === 'say') { hud.showToast(ev.text, ev.tone); if (ev.voice && sound.hasNpcVoice(ev.voice)) sound.playNpcVoice(ev.voice); }
      else if (ev.type === 'door') sound.playDoorLatch('room');
      else if (ev.type === 'police') pursuit.setHeat(Math.max(ev.stars, pursuit.heatLevel), blueprint.trafficNodes, activeInterior?.entranceX ?? player.x, activeInterior?.entranceZ ?? player.z);
      else if (activeInterior?.id === ARENA_ID) {
        const job = arenaJob() ? missions.active!.def.title : null;
        hasBag = false;
        crewPassDay = -1;
        npcDialogue.close();
        if (job) missions.cancelMission();
        leaveVenue(activeInterior, false);
        if (ev.stars > 0) pursuit.setHeat(Math.max(ev.stars, pursuit.heatLevel), blueprint.trafficNodes, player.x, player.z);
        sound.playChime('fail');
        hud.showToast(job ? `${ev.text} "${job}" is off.` : ev.text, 'warn');
        persistNow(false);
      }
    }
  };
  const npcTalkCounts = new Map<string, number>();

  // Footstep, jump/land & spatialized nearby-walker audio tracking
  let lastPlayerStepIdx = Math.floor(player.walkPhase / Math.PI);
  let wasPlayerGrounded = player.grounded;
  let prevPlayerVy = 0;
  const pedStepIndices = new Map<number, number>();
  const indoorNpcStepAccum = new Map<string, { x: number; z: number; dist: number }>();

  const computeOceanProximity = (wx: number, wz: number): number => {
    const eastBeach = clamp((wx - 115) / 62, 0, 1);
    const southMarina = clamp((wz - 135) / 65, 0, 1);
    const keySol = wx > 230 ? 0.85 : 0;
    return clamp(Math.max(eastBeach, southMarina, keySol), 0, 1);
  };

  let activeTrafficCount = Math.round(trafficCars.length * graphicsSettings.trafficDensity);
  let activePedCount = Math.round(pedestrians.length * graphicsSettings.pedestrianDensity);

  const applyGraphicsSettings = (next: GraphicsSettings, persist = true) => {
    graphicsSettings = { ...next };
    if (persist) saveGraphicsSettings(graphicsSettings);

    activeTrafficCount = Math.round(trafficCars.length * graphicsSettings.trafficDensity);
    activePedCount = Math.round(pedestrians.length * graphicsSettings.pedestrianDensity);
    const drawProf = DRAW_DISTANCE_PROFILES[graphicsSettings.drawDistance];

    effectivePixelRatio = computeTargetPixelRatio(graphicsSettings.resolutionScale);
    renderer.setPixelRatio(effectivePixelRatio);
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    if (graphicsSettings.postProcessing !== 'off') {
      ensureComposer();
    }
    if (composer) {
      composer.setPixelRatio(effectivePixelRatio);
      composer.setSize(window.innerWidth, window.innerHeight);
      syncCinematicTexelSize(window.innerWidth, window.innerHeight);
    }

    camera.far = drawProf.cameraFar;
    camera.updateProjectionMatrix();

    const wantShadowEnabled = graphicsSettings.shadows !== 'off';
    const wantShadowType =
      graphicsSettings.shadows === 'high' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    const shadowModeChanged =
      renderer.shadowMap.enabled !== wantShadowEnabled || renderer.shadowMap.type !== wantShadowType;
    renderer.shadowMap.enabled = wantShadowEnabled;
    renderer.shadowMap.type = wantShadowType;
    renderer.shadowMap.needsUpdate = true;
    if (shadowModeChanged) {
      scene.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (m) m.needsUpdate = true;
        }
      });
    }

    sky.applyGraphicsOptions({
      shadows: graphicsSettings.shadows,
      reflections: graphicsSettings.reflections,
      fogScale: drawProf.fogScale,
    });
    cityHandles.applyGraphicsOptions({
      oceanQuality: graphicsSettings.oceanQuality,
      shadows: graphicsSettings.shadows,
      reflections: graphicsSettings.reflections,
      buildingScale: drawProf.buildingScale,
      buildingDetailDist: drawProf.buildingDetailDist,
      propScale: drawProf.propScale,
      palmTrees: graphicsSettings.palmTrees,
      streetProps: graphicsSettings.streetProps,
      fountainsAndBirds: graphicsSettings.fountainsAndBirds,
    });
    interiorSystem.applyGraphicsOptions({ lightBudget: graphicsSettings.interiorLightBudget });
    trafficMeshes.applyGraphicsOptions({
      renderDist: drawProf.trafficRenderDist,
      activeCount: activeTrafficCount,
      reflections: graphicsSettings.reflections,
    });
    pedestrianMeshes.applyGraphicsOptions({
      renderDist: drawProf.pedRenderDist,
      activeCount: activePedCount,
    });
    boatMeshes.applyGraphicsOptions({
      enabled: graphicsSettings.boats,
      renderDist: drawProf.boatRenderDist,
    });
    for (const vm of vehicleMeshes.values()) {
      vm.applyGraphicsOptions({
        renderDist: drawProf.vehicleRenderDist,
        shadows: graphicsSettings.shadows,
        reflections: graphicsSettings.reflections,
        particlesAndSkids: graphicsSettings.particlesAndSkids,
      });
    }
    minimap.setMode(graphicsSettings.minimap);
    if (paused) pausedRenderedOnce = false;
  };

  hud.initGraphicsControls(hwProfile, graphicsSettings, activeWebGLAntialias, (next) => {
    applyGraphicsSettings(next, true);
  });
  applyGraphicsSettings(graphicsSettings, false);

  const findNearestPassingTrafficAudio = (lx: number, lz: number, lYaw: number) => {
    let best: { gain: number; pan: number; speedMps: number } | null = null;
    for (let i = 0; i < activeTrafficCount; i++) {
      const tc = trafficCars[i];
      if (tc.speed < 1.8) continue;
      const sample = computeSpatialPanGain(lx, lz, lYaw, tc.x, tc.z, 38);
      if (sample.gain > 0.005 && (!best || sample.gain > best.gain)) {
        best = { gain: sample.gain, pan: sample.pan, speedMps: tc.speed };
      }
    }
    return best;
  };

  const setOutdoorVisible = (visible: boolean) => {
    cityHandles.root.visible = visible;
    trafficMeshes.root.visible = visible;
    pedestrianMeshes.root.visible = visible;
    boatMeshes.root.visible = visible;
    beaconRenderer.root.visible = visible;
    worldActivityVisuals.root.visible = visible;
    pursuitRenderer.root.visible = visible;
    for (const vm of vehicleMeshes.values()) {
      vm.root.visible = visible;
    }
  };

  const getSaveSafePlayer = (): PlayerState => {
    if (!activeInterior) return player;
    return {
      ...player,
      x: activeInterior.entranceX,
      y: getGroundHeight(activeInterior.entranceX, activeInterior.entranceZ),
      z: activeInterior.entranceZ,
      yaw: activeInterior.outdoorExitYaw,
      vehicleId: null,
    };
  };

  const persistNow = (showBadge = true) => {
    const payload = serializeWorldState({
      cash,
      timeOfDayHours,
      player: getSaveSafePlayer(),
      vehicles,
      missions,
      discoveredDistricts,
      hotelKeycards: ownedKeycards,
      collectedStashes: worldActivities.collectedStashes,
      completedRamps: worldActivities.completedRamps,
      lockpickTier,
      stolenEstateLoot: Array.from(duffle.takenIds),
      duffleLoot: duffle.carriedIds,
      estateAlarms: estateSecurity.map((sec) => sec.alarm),
      estateKnownCodes: ESTATE_LOTS.map((_, i) => estateKnownCodes.has(i)),
      arenaDay: arenaShow.day,
    });
    if (saveWorld(payload) && showBadge) {
      hud.flashSaved();
    }
  };

  let deferredSavePending = false;
  const persistDeferred = (showBadge = true) => {
    if (deferredSavePending) return;
    deferredSavePending = true;
    const run = () => {
      deferredSavePending = false;
      persistNow(showBadge);
    };
    const ric = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number })
      .requestIdleCallback;
    if (typeof ric === 'function') {
      ric(run, { timeout: 1500 });
    } else {
      setTimeout(run, 0);
    }
  };

  const getActiveVehicle = (): VehicleState | null => {
    if (!player.vehicleId) return null;
    return vehicles.find((v) => v.id === player.vehicleId) ?? null;
  };

  const unlockAudioOnce = () => {
    sound.unlock();
    window.removeEventListener('keydown', unlockAudioOnce);
    window.removeEventListener('mousedown', unlockAudioOnce);
    window.removeEventListener('touchstart', unlockAudioOnce);
  };
  window.addEventListener('keydown', unlockAudioOnce);
  window.addEventListener('mousedown', unlockAudioOnce);
  window.addEventListener('touchstart', unlockAudioOnce, { passive: true });

  const touchControls = new TouchControlsController(input, {
    onAudioUnlock: () => sound.unlock(),
  });
  const selTouchControls = document.getElementById('gfx-touch-controls') as HTMLSelectElement | null;
  if (selTouchControls) {
    selTouchControls.value = touchControls.getMode();
    selTouchControls.addEventListener('change', () => {
      const val = selTouchControls.value;
      if (val === 'auto' || val === 'on' || val === 'off') {
        touchControls.setMode(val as TouchControlsMode);
      }
    });
  }

  const setPaused = (next: boolean) => {
    paused = next;
    pausedRenderedOnce = false;
    hud.setPauseMenu(paused, missions, (missionId) => {
      missions.trackedMissionId = missionId;
      setPaused(false);
      hud.showToast('GPS locked onto selected mission beacon!', 'info');
    });
    input.clearAll();
    if (paused) {
      input.releasePointerLock();
      sound.silenceContinuous();
    } else if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  };

  hud.btnHudMenu.addEventListener('click', () => {
    hud.setPauseTab('perf');
    setPaused(true);
  });
  hud.btnResume.addEventListener('click', () => setPaused(false));
  hud.btnSave.addEventListener('click', () => {
    persistNow(true);
    hud.showToast('World state saved!', 'success');
  });
  hud.btnExport.addEventListener('click', () => {
    const payload = serializeWorldState({
      cash,
      timeOfDayHours,
      player: getSaveSafePlayer(),
      vehicles,
      missions,
      discoveredDistricts,
      hotelKeycards: ownedKeycards,
      lockpickTier,
      stolenEstateLoot: Array.from(duffle.takenIds),
      duffleLoot: duffle.carriedIds,
      estateAlarms: estateSecurity.map((sec) => sec.alarm),
      estateKnownCodes: ESTATE_LOTS.map((_, i) => estateKnownCodes.has(i)),
      arenaDay: arenaShow.day,
    });
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'solcoast-save.json';
    a.rel = 'noopener noreferrer';
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    hud.showToast('Exported solcoast-save.json', 'info');
  });
  hud.btnAudio.addEventListener('click', () => {
    sound.unlock();
    const on = sound.toggle();
    hud.setAudioButton(on);
  });
  hud.btnReset.addEventListener('click', () => {
    clearWorldSave();
    window.location.reload();
  });

  const dismissBustedSlip = () => {
    if (!bustedModalOpen) return;
    bustedModalOpen = false;
    hud.hideBustedSlip();
    input.clearAll();
    hud.showDistrictBanner('CELL 2 — SOL COAST METRO PRECINCT');
    hud.showToast(`You are in custody. Guard Reyes lets you out in ${Math.ceil(precinctLaw.heldFor)} seconds.`, 'info');
  };
  hud.btnBustedContinue?.addEventListener('click', dismissBustedSlip);

  /** Shows a venue at once, for the frame in which the player is put inside it. */
  const drawVenueNow = (venue: InteriorDef, dt: number) => {
    interiorSystem.update(elapsed, dt, venue.id, player.x, player.z, player.y, openDoorIds, heldPasses());
    const at = interiorLocalToWorld(venue, player.x, player.y, player.z, 0);
    playerMesh.syncFromState(player, elapsed, dt, null, null, false);
    playerMesh.root.position.set(at.x, at.y, at.z);
    playerMesh.root.rotation.y = at.rotY - player.yaw;
    cameraCtrl.update(camera, dt, player, null, venue, openDoorIds);
    minimap.render(blueprint, player, vehicles, trafficCars, missions, venue, openDoorIds, heldPasses(), worldActivities.collectedStashes, pursuit.cruisers, pursuit.patrolCruisers, pursuit.officers, activeTrafficCount);
    renderFrame(lastNightFactor, 0);
    lastDrawCalls = renderer.info.render.calls;
    lastTriangles = renderer.info.render.triangles;
  };

  /** Every arrest ends here: the fine is taken, the booking slip comes up, and the player is in cell 2. */
  const bookIntoCell = (booking: { fineCash: number; charges: string[]; stars: number }) => {
    const venue = INTERIORS.find((d) => d.id === PRECINCT_ID)!;
    const paid = Math.min(cash, booking.fineCash);
    cash -= paid;
    missions.cancelMission();
    npcDialogue.close();
    respawnKnockedOutPlayer(player, venue.entranceX, venue.entranceZ, JAIL_CELL.yaw);
    activeInterior = venue;
    openDoorIds.clear();
    precinctLaw.hold(booking.stars);
    interiorTransitionCooldown = 0.4;
    setOutdoorVisible(true);
    sky.setIndoors(true);
    cityHandles.setActiveInteriorBuilding(venue.id);
    interiorSystem.setActiveInterior(venue.id);
    player.x = JAIL_CELL.x;
    player.y = INTERIOR_ORIGIN_Y;
    player.z = JAIL_CELL.z;
    player.grounded = true;
    player.ragdollMode = 'normal';
    player.ragdollTimer = 0;
    player.fallPitch = 0;
    player.fallRoll = 0;
    cameraCtrl.yaw = JAIL_CELL.yaw;
    cameraCtrl.snap();
    activeTargetInfo = null;
    bustedModalOpen = true;
    input.clearAll();
    input.releasePointerLock();
    sound.silenceContinuous();
    sound.playChime('fail');
    sound.playPoliceVoice('dispatch_busted', true);
    hud.showBustedSlip(booking.charges, paid, cash);
    drawVenueNow(venue, 0.016);
    persistNow(true);
  };

  const handleLawEvents = (events: LawEvent[]) => {
    for (const ev of events) {
      if (ev.type === 'say') {
        hud.showToast(ev.text, ev.tone);
        if (ev.voice && sound.hasNpcVoice(ev.voice)) sound.playNpcVoice(ev.voice);
      } else if (ev.type === 'door') {
        sound.playDoorLatch('room');
      } else if (ev.type === 'alarm') {
        npcDialogue.close();
        sound.playPoliceVoice('officer_halt', true);
        hud.showToast('The station is locked down and officers are coming for you. Stand still to surrender.', 'warn');
      } else {
        bookIntoCell(pursuit.takeIntoCustody(ev.charge));
      }
    }
  };

  let wasBeingArrested = false;
  let wasActiveVehicleWrecked = false;
  let officerShoutToggle = false;

  const reportLawOffense = (kind: LawOffenseKind) => {
    // Indoors the player's position is relative to the venue, so the street door stands in for it.
    const res = pursuit.reportOffense(
      kind,
      blueprint.trafficNodes,
      activeInterior ? activeInterior.entranceX : player.x,
      activeInterior ? activeInterior.entranceZ : player.z,
      blueprint.colliders,
    );
    if (!res) return;
    sound.playPoliceDispatch();
    if (!res.witnessedOnScene) {
      sound.playPoliceVoice(
        res.dispatchEtaSec >= 50 ? 'dispatch_en_route_slow' : 'dispatch_en_route_fast',
      );
    } else {
      const voiceByKind: Record<LawOffenseKind, Parameters<typeof sound.playPoliceVoice>[0]> = {
        'car-theft': 'dispatch_car_theft',
        assault: 'dispatch_assault',
        'vehicular-assault': 'dispatch_hit_run',
        'reckless-driving': 'dispatch_en_route_fast',
        'ram-cruiser': 'dispatch_ram_cruiser',
        'excessive-speeding': 'dispatch_speeding',
        'assault-officer': 'dispatch_officer_down',
        'resisting-arrest': 'dispatch_resisting',
        'heist-alarm': 'dispatch_heist',
      };
      sound.playPoliceVoice(voiceByKind[kind], kind === 'assault-officer' || kind === 'heist-alarm');
    }
    hud.showToast(
      `WANTED ${'★'.repeat(res.heatLevel)} — ${res.chargeLabel}! ${res.dispatchLine}`,
      'warn',
    );
  };

  window.addEventListener('beforeunload', () => persistNow(false));

  window.addEventListener('resize', () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    effectivePixelRatio = computeTargetPixelRatio(graphicsSettings.resolutionScale);
    renderer.setPixelRatio(effectivePixelRatio);
    renderer.setSize(w, h);
    if (composer) {
      composer.setPixelRatio(effectivePixelRatio);
      composer.setSize(w, h);
      syncCinematicTexelSize(w, h);
    }
    if (paused) pausedRenderedOnce = false;
  });

  if (restoredSave) {
    hud.showToast('Welcome back to Sol Coast — persistent world restored.', 'success');
  } else {
    hud.showToast(
      `Welcome to Sol Coast (${graphicsSettings.preset.toUpperCase()} graphics) — [E] talk, [J] Journal, ⚙ Settings anytime!`,
      'info',
    );
  }

  // ─── UNIFIED RPG NPC CONVERSATION & QUEST BRIEFING BUILDERS ──────────────────
  const getBestTimeFor = (missionId: string): number | undefined => {
    const raw = Object.prototype.hasOwnProperty.call(missions.bestTimes, missionId)
      ? missions.bestTimes[missionId]
      : undefined;
    return typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : undefined;
  };

  const openQuestJournal = () => {
    input.clearAll();
    input.releasePointerLock();
    sound.silenceContinuous();
    questJournal.open(missions, {
      onTrackMission: (missionId) => {
        missions.trackedMissionId = missionId;
        const found = missions.getCurrentTarget(activeInterior?.id ?? null);
        sound.playChime('checkpoint');
        hud.showToast(found ? `GPS locked: ${found.label}` : 'GPS waypoint set!', 'info');
      },
      onAbandonMission: () => {
        const cancelled = missions.cancelMission();
        if (cancelled) {
          pursuit.clearHeat();
          hud.showToast(`Abandoned ${cancelled.title}`, 'warn');
        }
      },
      onClose: () => {
        input.clearAll();
      },
    });
  };

  const openOutdoorGiverDialogue = (mission: MissionDef) => {
    input.clearAll();
    input.releasePointerLock();
    sound.silenceContinuous();
    sound.playChime('checkpoint');

    const g = mission.giver;
    const isActiveThis = missions.active?.def.id === mission.id;
    const isActiveOther = missions.active !== null && !isActiveThis;
    const isDone = missions.completedIds.has(mission.id);
    const status = isActiveThis ? 'active' : isDone ? 'replayable' : 'available';

    let lastVoiceStem = `${g.npcId}_greet`;
    let keepVoiceOnClose = false;
    const speakStem = (stem: string) => {
      if (!sound.hasNpcVoice(stem)) return;
      lastVoiceStem = stem;
      npcDialogue.setHasVoice(true);
      sound.playNpcVoice(stem, {
        onStart: () => npcDialogue.setSpeaking(true),
        onEnd: () => npcDialogue.setSpeaking(false),
      });
    };

    const options: DialogueOption[] = [];
    if (isActiveThis) {
      options.push({
        id: 'abandon',
        label: `Abandon "${mission.title}"`,
        sublabel: 'Cancel active contract and clear Heat',
        tone: 'danger',
        onSelect: () => {
          missions.cancelMission();
          pursuit.clearHeat();
          npcDialogue.close();
          hud.showToast(`Abandoned ${mission.title}`, 'warn');
        },
      });
    } else if (!isActiveOther) {
      options.push({
        id: 'accept',
        label: isDone ? `Replay Mission: ${mission.title}` : `Accept Mission: ${mission.title}`,
        sublabel: `Reward +$${mission.rewardCash.toLocaleString()} · ${mission.timeLimitSec > 0 ? `${mission.timeLimitSec}s timer` : 'Untimed'}`,
        tone: 'quest',
        onSelect: () => {
          const started = missions.startMission(mission.id);
          keepVoiceOnClose = Boolean(started);
          npcDialogue.close();
          if (started) {
            sound.playChime('complete');
            sound.playNpcVoice(`${g.npcId}_accept`);
            hud.showToast(`${g.name}: "${g.acceptLine}"`, 'success');
          }
        },
      });
    } else {
      options.push({
        id: 'busy',
        label: `Finish "${missions.active!.def.title}" first`,
        sublabel: 'Only one active contract can run at a time (or cancel with [X])',
        tone: 'neutral',
        disabled: true,
        onSelect: () => {},
      });
    }

    options.push({
      id: 'intel',
      label: g.intelPrompt,
      sublabel: 'Ask for local tips & route intel',
      tone: 'intel',
      onSelect: () => {
        sound.playChime('checkpoint');
        npcDialogue.setSpeech(g.intelResponse);
        speakStem(`${g.npcId}_intel`);
      },
    });

    options.push({
      id: 'leave',
      label: 'Catch you later',
      tone: 'neutral',
      onSelect: () => npcDialogue.close(),
    });

    npcDialogue.open(
      {
        npcName: g.name,
        npcRole: g.role,
        locationLabel: g.locationLabel,
        accentColor: g.accentColor,
        speechText: isActiveThis ? g.inProgressLine : isDone ? g.replayGreeting : g.greeting,
        questCard: {
          mission,
          status,
          bestTimeSec: getBestTimeFor(mission.id),
          currentStepIndex: isActiveThis ? missions.active!.stepIndex : undefined,
        },
        options,
        voiceControls: {
          hasVoice: sound.hasNpcVoice(lastVoiceStem),
          voiceEnabled: sound.npcVoicesEnabled,
          onReplay: () => speakStem(lastVoiceStem),
          onToggleVoice: () => {
            const on = sound.toggleNpcVoices();
            if (on) speakStem(lastVoiceStem);
            return on;
          },
        },
      },
      () => {
        if (!keepVoiceOnClose) {
          sound.stopNpcVoice();
        }
        input.clearAll();
      },
    );
    speakStem(lastVoiceStem);
  };

  const openFenceDialogue = () => {
    input.clearAll();
    input.releasePointerLock();
    sound.silenceContinuous();
    sound.playChime('checkpoint');

    const count = npcTalkCounts.get(FENCE_SPEC.id) ?? 0;
    npcTalkCounts.set(FENCE_SPEC.id, count + 1);
    const face = duffleFaceValue(duffle);
    const payout = dufflePayout(duffle);
    const speechText =
      duffle.carriedIds.length > 0
        ? count % 2 === 0
          ? `Sixty cents on the dollar is for honest folk, friend. You? I pay fifty-five — $${payout.toLocaleString()} for that duffle. Deal?`
          : `Let me unload that bag for you — ${duffle.carriedIds.length} item${duffle.carriedIds.length === 1 ? '' : 's'}, $${face.toLocaleString()} face. $${payout.toLocaleString()} cash, no questions.`
        : count % 3 === 0
          ? `Empty duffle, empty pockets. Palmetto Estates has safes full of gold waiting at the end of the expressway — if you're the type. I buy, no names taken.`
          : count % 3 === 1
            ? `The grandest houses up north wear it richest — pianos, wine cellars, safes. Watch for the gold bars on the study desk.`
            : `Don't get caught wearing that bag. SCPD recovers a duffle, the loot goes right back to the houses. Sell fast, drive home slow.`;

    const options: DialogueOption[] = [
      {
        id: 'sell-duffle',
        label:
          duffle.carriedIds.length > 0
            ? `Sell the duffle — $${payout.toLocaleString()}`
            : 'Sell the duffle',
        sublabel:
          duffle.carriedIds.length > 0
            ? `${duffle.carriedIds.length} item${duffle.carriedIds.length === 1 ? '' : 's'} · $${face.toLocaleString()} face value · ${Math.round(FENCE_PAYOUT_RATE * 100)}% paid`
            : 'Your duffle is empty — bring me something shiny',
        tone: 'service',
        disabled: duffle.carriedIds.length === 0,
        onSelect: () => {
          const paid = sellDuffleToFence(duffle);
          cash += paid;
          playerMesh.setDuffleVisible(false);
          resetTrippedEstateAlarms(estateSecurity);
          for (const sec of estateSecurity) cityHandles.setEstateAlarmState(sec.lotIndex, sec.alarm);
          npcDialogue.close();
          sound.playChime('complete');
          hud.showToast(`Marlowe paid $${paid.toLocaleString()} for the duffle — clean hands!`, 'success');
          persistNow(false);
        },
      },
      {
        id: 'fence-intel',
        label: 'Where is the real money?',
        sublabel: 'Ask Marlowe which houses are worth hitting',
        tone: 'intel',
        onSelect: () => {
          sound.playChime('checkpoint');
          npcDialogue.setSpeech(
            'Hit the places with safes and pianos — gold bars, diamonds, oil paintings. Modest homes hold watches and laptop money. Either way, my table by the office takes it all.',
          );
        },
      },
      {
        id: 'leave',
        label: 'Catch you later',
        tone: 'neutral',
        onSelect: () => npcDialogue.close(),
      },
    ];

    npcDialogue.open(
      {
        npcName: FENCE_SPEC.name,
        npcRole: FENCE_SPEC.role,
        locationLabel: 'Sunset Village Trailer Park · Park Office',
        accentColor: '#46f7b4',
        speechText,
        options,
      },
      () => {
        input.clearAll();
      },
    );
  };

  const openIndoorNpcDialogue = (
    venue: InteriorDef,
    npc: InteriorNpcDef,
    onProgressMissionStep: () => void,
  ) => {
    input.clearAll();
    input.releasePointerLock();
    sound.silenceContinuous();
    sound.playChime('checkpoint');

    const offeredMission = missions.findMissionByIndoorNpc(npc.id);
    const activeStep = missions.active ? missions.active.def.steps[missions.active.stepIndex] : null;
    const isTurnInTarget = Boolean(activeStep && activeStep.targetNpcId === npc.id);
    const isActiveThis = Boolean(offeredMission && missions.active?.def.id === offeredMission.id);
    const isActiveOther = missions.active !== null && !isActiveThis;
    const isDoneOffered = Boolean(offeredMission && missions.completedIds.has(offeredMission.id));

    const count = npcTalkCounts.get(npc.id) ?? 0;
    npcTalkCounts.set(npc.id, count + 1);

    let lastVoiceStem = offeredMission ? `${offeredMission.giver.npcId}_greet` : `${npc.id}_greet`;
    let keepVoiceOnClose = false;
    const speakStem = (stem: string) => {
      if (!sound.hasNpcVoice(stem)) return;
      lastVoiceStem = stem;
      npcDialogue.setHasVoice(true);
      sound.playNpcVoice(stem, {
        onStart: () => npcDialogue.setSpeaking(true),
        onEnd: () => npcDialogue.setSpeaking(false),
      });
    };

    const accentColor = offeredMission?.giver.accentColor ?? (isTurnInTarget ? '#ffcf5c' : '#2cf3ff');
    const speechText = isTurnInTarget
      ? (activeStep?.interactPrompt ?? npc.lines[0] ?? `Ready to proceed, ${npc.name} here.`)
      : offeredMission
        ? isActiveThis
          ? offeredMission.giver.inProgressLine
          : isDoneOffered
            ? offeredMission.giver.replayGreeting
            : offeredMission.giver.greeting
        : npc.lines[count % Math.max(1, npc.lines.length)] ?? `Welcome to ${venue.name}.`;

    const buildOptions = (): DialogueOption[] => {
      const opts: DialogueOption[] = [];

      // 1. Active Mission Objective / Turn-In button (top priority!)
      if (isTurnInTarget && activeStep) {
        opts.push({
          id: 'mission-step',
          label: activeStep.interactPrompt ?? activeStep.label,
          sublabel: `Advance active mission: ${missions.active!.def.title}`,
          tone: 'quest',
          onSelect: () => {
            npcDialogue.close();
            onProgressMissionStep();
          },
        });
      }

      // 2. Offered Mission from this indoor contact (e.g. Valeria, Rico, Captain Vega, Elena, Nova, Ace, Morales, Darius, Camila, André)
      if (offeredMission && !isTurnInTarget) {
        if (isActiveThis) {
          opts.push({
            id: 'abandon-indoor',
            label: `Abandon "${offeredMission.title}"`,
            sublabel: 'Cancel active contract and clear City Heat',
            tone: 'danger',
            onSelect: () => {
              missions.cancelMission();
              pursuit.clearHeat();
              npcDialogue.close();
              hud.showToast(`Abandoned ${offeredMission.title}`, 'warn');
            },
          });
        } else if (!isActiveOther) {
          opts.push({
            id: 'accept-indoor',
            label: isDoneOffered
              ? `Replay Mission: ${offeredMission.title}`
              : `Accept Mission: ${offeredMission.title}`,
            sublabel: `Reward +$${offeredMission.rewardCash.toLocaleString()} · ${offeredMission.timeLimitSec > 0 ? `${offeredMission.timeLimitSec}s limit` : 'Untimed'}`,
            tone: 'quest',
            onSelect: () => {
              const started = missions.startMission(offeredMission.id, {
                acceptedFromNpcId: npc.id,
              });
              keepVoiceOnClose = Boolean(started);
              npcDialogue.close();
              if (started) {
                sound.playChime('complete');
                sound.playNpcVoice(`${offeredMission.giver.npcId}_accept`);
                hud.showToast(`${offeredMission.giver.name}: "${offeredMission.giver.acceptLine}"`, 'success');
              }
            },
          });
        }
      }

      // 3. Venue-Specific Interactive Services (Roulette, Check-In, Gym Turbo, Medical Boost, Heat Wipe, Safehouse, Drinks!)
      if (npc.id === 'safehouse-mina') {
        opts.push({
          id: 'svc-safehouse',
          label: pursuit.heatLevel > 0 ? 'Lay Low, Clear City Heat & Save World' : 'Rest & Save World State',
          sublabel: pursuit.heatLevel > 0 ? 'Instantly drops City Heat to 0' : 'Saves all progress, cash & fleet',
          tone: 'service',
          onSelect: () => {
            const healed = healHealth(player, player.maxHp);
            const healNote = healed > 0 ? ` (+${Math.round(healed)} HP)` : '';
            if (pursuit.heatLevel > 0) {
              pursuit.clearHeat();
              sound.playChime('complete');
              speakStem('venue_safehouse_save');
              npcDialogue.setSpeech(`You are off the grid now — City Heat cleared, full rest${healNote}, and progress saved.`);
              hud.showToast(`Laid low at Key Sol Villa — Heat cleared${healNote}!`, 'success');
            } else {
              sound.playChime('checkpoint');
              speakStem('venue_safehouse_save');
              npcDialogue.setSpeech(`Everything is rested and secured on the villa ops table${healNote}.`);
              if (healed > 0) hud.showToast(`Rested at Key Sol Villa${healNote}`, 'success');
            }
            persistNow(true);
          },
        });
      } else if (npc.id === 'arena-boxoffice') {
        const { event, inDays } = nextEvent(arenaShow.day, timeOfDayHours), tonight = inDays === 0;
        if (tonight && !arenaLaw.hasTicket(arenaShow.day)) {
          opts.push({
            id: 'svc-ticket',
            label: `One ticket for tonight: ${event.title} ($${event.ticket})`,
            sublabel: `Doors ${DOORS_OPEN}:00, starts 19:30`,
            tone: 'service',
            onSelect: () => {
              if (cash < event.ticket) { sound.playChime('fail'); npcDialogue.setSpeech(`It is $${event.ticket}, sweetheart, and I count what I am given.`); return; }
              cash -= event.ticket;
              arenaLaw.ticketDay = arenaShow.day;
              sound.playChime('paint');
              npcDialogue.setSpeech('There you go. Through the turnstiles, and any seat you can find.');
              hud.showToast(`Ticket for ${event.title} (-$${event.ticket})`, 'success');
              persistNow(false);
            },
          });
        }
        const until = !tonight ? null : timeOfDayHours < DOORS_OPEN ? DOORS_OPEN : timeOfDayHours < SHOW_START ? SHOW_START : null;
        if (until !== null) {
          opts.push({
            id: 'svc-wait',
            label: until === DOORS_OPEN ? 'Wait here until the doors open' : 'Wait here until it starts',
            sublabel: until === DOORS_OPEN ? `Moves the clock to ${DOORS_OPEN}:00` : 'Moves the clock to 19:30',
            tone: 'service',
            onSelect: () => { timeOfDayHours = until + 0.02; arenaShow.tell(timeOfDayHours); sound.playChime('checkpoint'); npcDialogue.close(); hud.showToast(until === DOORS_OPEN ? 'The doors are open' : `${event.title} is about to start`, 'info'); },
          });
        }
        if (!tonight) {
          opts.push({
            id: 'svc-programme',
            label: 'What is on next?',
            sublabel: 'The arena is dark tonight',
            tone: 'intel',
            onSelect: () => npcDialogue.setSpeech(`${event.title}, ${inDays === 1 ? 'tomorrow' : `in ${inDays} days`}. Doors at six, and it starts at half past seven.`),
          });
        }
      } else if (npc.id === 'arena-rico' && !arenaCrew()) {
        opts.push({
          id: 'svc-pass',
          label: 'Borrow a crew pass for the day ($250)',
          sublabel: 'Opens every staff door, and the guards leave you be',
          tone: 'service',
          onSelect: () => {
            if (cash < 250) { sound.playChime('fail'); npcDialogue.setSpeech('Two fifty. I have a mortgage and a drummer to feed.'); return; }
            cash -= 250;
            crewPassDay = arenaShow.day;
            sound.playChime('paint');
            npcDialogue.setSpeech('Wear it on the outside, look tired, and carry something. You will fit right in.');
            hud.showToast('Crew pass for today (-$250)', 'success');
            persistNow(false);
          },
        });
      } else if (npc.id === 'arena-skeet' && arenaShow.phase() !== 'closed' && bagDay !== arenaShow.day && !arenaJob()) {
        opts.push({
          id: 'svc-bag',
          label: 'Buy the gym bag ($300)',
          sublabel: 'Dash Carter pays $700 for it. Guards will want to look inside',
          tone: 'danger',
          onSelect: () => {
            if (cash < 300) { sound.playChime('fail'); npcDialogue.setSpeech('Three hundred. This is not a charity shower.'); return; }
            cash -= 300;
            bagDay = arenaShow.day;
            hasBag = true;
            sound.playChime('checkpoint');
            npcDialogue.close();
            hud.showToast('Bought the bag (-$300). Take it to Dash in the Breakers locker room, and keep away from the guards.', 'info');
          },
        });
      } else if (npc.id === 'arena-dash' && hasBag) {
        opts.push({
          id: 'svc-sell-bag',
          label: 'Hand over the gym bag (+$700)',
          sublabel: 'He does not want to talk about it',
          tone: 'service',
          onSelect: () => {
            hasBag = false;
            cash += 700;
            sound.playChime('complete');
            npcDialogue.close();
            hud.showToast('Dash took the bag (+$700)', 'success');
            persistNow(false);
          },
        });
      } else if (npc.id === 'casino-camila') {
        opts.push({
          id: 'svc-roulette',
          label: 'Spin Emerald Royale Roulette ($100 Wager)',
          sublabel: 'Win $220 on color or $500 on Emerald Zero Jackpot',
          tone: 'service',
          onSelect: () => {
            if (cash < 100) {
              sound.playChime('fail');
              npcDialogue.setSpeech('Minimum Emerald Royale table wager is $100 — hit a cash stash or mission first!');
            } else {
              cash -= 100;
              const roll = Math.random();
              if (roll < 0.14) {
                cash += 500;
                sound.playChime('complete');
                speakStem('venue_casino_jackpot');
                npcDialogue.setSpeech('EMERALD ZERO JACKPOT! I just slid $500 across the felt! (+$400 net)');
                hud.showToast('EMERALD ZERO JACKPOT! +$500!', 'success');
              } else if (roll < 0.52) {
                cash += 220;
                sound.playChime('checkpoint');
                npcDialogue.setSpeech('Winner on your color — $220 paid to your stack! (+$120 net)');
                hud.showToast('Roulette Winner! +$220!', 'success');
              } else {
                sound.playChime('fail');
                npcDialogue.setSpeech('House takes that spin (-$100). Ready to let the wheel roll again?');
              }
              persistNow(false);
            }
          },
        });
      } else if (npc.id === 'gym-darius') {
        opts.push({
          id: 'svc-gym',
          label: 'Coastal Sprint Turbo Session ($20)',
          sublabel: 'Grants 40-second high-speed Sprint Turbo on foot',
          tone: 'service',
          onSelect: () => {
            if (cash >= 20) {
              cash -= 20;
              sprintBoostTimer = Math.max(sprintBoostTimer, 40);
              sound.playChime('complete');
              speakStem('venue_gym_boost');
              npcDialogue.setSpeech('Solid set! 40-second Coastal Sprint Turbo is active — go crush the boardwalk!');
              hud.showToast('40s Coastal Sprint Turbo active (-$20)!', 'success');
              persistNow(false);
            } else {
              sound.playChime('fail');
              npcDialogue.setSpeech('Day pass is $20 — come back when you are loaded!');
            }
          },
        });
      } else if (npc.id === 'med-drlin') {
        opts.push({
          id: 'svc-med',
          label: 'Electrolyte Wellness Treatment ($35)',
          sublabel: 'Grants 30-second Athletic Sprint Boost',
          tone: 'service',
          onSelect: () => {
            if (cash >= 35) {
              cash -= 35;
              const healed = healHealth(player, 45);
              sprintBoostTimer = Math.max(sprintBoostTimer, 30);
              sound.playChime('complete');
              speakStem('venue_medical_heal');
              const healNote = healed > 0 ? ` (+${Math.round(healed)} HP)` : '';
              npcDialogue.setSpeech(`Electrolyte wellness boost complete${healNote} — 30-second Sprint Boost active!`);
              hud.showToast(`30s Electrolyte Boost${healNote} (-$35)!`, 'success');
              persistNow(false);
            } else {
              sound.playChime('fail');
              npcDialogue.setSpeech('Coastal wellness treatment is $35.');
            }
          },
        });
      } else if (npc.id === 'precinct-vance' && pursuit.heatLevel <= 0 && !precinctLaw.passes.has(VISITOR_PASS)) {
        opts.push({
          id: 'svc-visitor-pass',
          label: 'Sign in to see a detective or dispatch',
          sublabel: 'Opens the staff door. Custody and evidence stay off limits',
          tone: 'service',
          onSelect: () => {
            precinctLaw.signIn();
            sound.playChime('checkpoint');
            npcDialogue.setSpeech('Signed in. Squad room and dispatch only. The door on your right is open for you.');
            hud.showToast('Visitor pass issued. The staff door will open for you.', 'success');
          },
        });
      } else if (npc.id === 'precinct-vance' && pursuit.heatLevel > 0) {
        const fine = pursuit.getFineForCurrentLevel();
        opts.push({
          id: 'svc-bail',
          label: `Pay Bail & Clear Wanted Record ($${fine.toLocaleString()})`,
          sublabel: 'Clears all Sol Coast Metro Police stars peacefully',
          tone: 'service',
          onSelect: () => {
            if (cash >= fine) {
              cash -= fine;
              pursuit.clearHeat();
              sound.playChime('complete');
              speakStem('venue_bail_cleared');
              npcDialogue.setSpeech('Bail posted and warrant cleared. Keep it clean on the streets.');
              hud.showToast(`Posted $${fine.toLocaleString()} bail at Metro Precinct — Wanted Level cleared!`, 'success');
              persistNow(false);
            } else {
              sound.playChime('fail');
              npcDialogue.setSpeech(`Bail for your current Wanted Level is $${fine.toLocaleString()}.`);
            }
          },
        });
        opts.push({
          id: 'svc-surrender',
          label: 'Turn yourself in',
          sublabel: 'You are fined, booked and put in a cell until they release you',
          tone: 'danger',
          onSelect: () => {
            npcDialogue.close();
            bookIntoCell(pursuit.takeIntoCustody());
          },
        });
      } else if (npc.id === 'customs-rico') {
        opts.push({
          id: 'svc-rico',
          label: 'Wipe City Alert Profile & Tune Specs ($100)',
          sublabel: 'Instantly clears all City Heat',
          tone: 'service',
          onSelect: () => {
            if (cash >= 100) {
              cash -= 100;
              pursuit.clearHeat();
              sound.playChime('paint');
              speakStem('venue_customs_wipe');
              npcDialogue.setSpeech('Profile wiped clean and ECU tuned! Drive into the orange garage bay outside anytime for fresh paint.');
              hud.showToast('Rico cleared City Heat (-$100)!', 'success');
              persistNow(false);
            } else {
              sound.playChime('fail');
              npcDialogue.setSpeech('Need $100 to scrub the metro alert grid.');
            }
          },
        });
      } else if (npc.id === 'kslc-checkin-1' || npc.id === 'kslc-checkin-2' || npc.id === 'kslc-checkin-3') {
        const liveSim = evaluateAirportSimulation(elapsed);
        for (const fl of BOOKABLE_FLIGHTS) {
          const liveRow = liveSim.departuresBoard.find(
            (r) => r.city === fl.destination || r.flightCode === fl.flightCode,
          );
          const statusNote = liveRow ? `${liveRow.time} · ${liveRow.status}` : 'ON TIME';
          const owned = playerFlightTicket?.flightId === fl.id;
          opts.push({
            id: `flight-${fl.id}`,
            label: owned
              ? `✓ Boarding Pass Active: ${fl.flightCode} → ${fl.destination}`
              : `Buy Ticket: ${fl.destination} — ${fl.flightCode} ($${fl.price})`,
            sublabel: `Gate ${fl.gate} · ${fl.concourse} · ${fl.flightTimeLabel} · ${statusNote}`,
            tone: 'service',
            onSelect: () => {
              if (playerFlightTicket?.flightId === fl.id) {
                hud.showToast(
                  `Boarding pass ready for ${fl.flightCode} to ${fl.destination} (Gate ${fl.gate})! Take the elevator up to Level 2 TSA.`,
                  'info',
                );
                npcDialogue.close();
                return;
              }
              if (cash >= fl.price) {
                cash -= fl.price;
                const seats = ['12A', '14C', '16F', '9D', '21A', '7B', '18C', '4A'];
                const seat = seats[BOOKABLE_FLIGHTS.indexOf(fl) % seats.length];
                playerFlightTicket = {
                  flightId: fl.id,
                  flightCode: fl.flightCode,
                  destination: fl.destination,
                  airportCode: fl.airportCode,
                  gate: fl.gate,
                  concourse: fl.concourse,
                  isInternational: fl.isInternational,
                  seat,
                  boardingGroup: fl.isInternational ? 'Group 1 · Int\'l' : 'Group 2 · Main',
                  tsaVerified: false,
                  passportVerified: false,
                };
                sound.playChime('complete');
                hud.showToast(
                  `Boarding Pass Issued (-$${fl.price}): ${fl.flightCode} → ${fl.destination} · Gate ${fl.gate} · Seat ${seat}! Head up to Level 2 TSA Security.`,
                  'success',
                );
                persistNow(false);
                npcDialogue.close();
              } else {
                sound.playChime('fail');
                npcDialogue.setSpeech(`That ticket to ${fl.destination} is $${fl.price} — looks like you need a bit more cash!`);
              }
            },
          });
        }
      } else if (npc.id === 'solaire-concierge') {
        if (!ownedKeycards.has('hotel-suite-201')) {
          opts.push({
            id: 'svc-suite',
            label: 'Check In — Suite 201 Keycard ($150)',
            sublabel: 'Unlocks Floor 2 Suite 201 via the brass elevator',
            tone: 'service',
            onSelect: () => {
              if (cash >= 150) {
                cash -= 150;
                ownedKeycards.add('hotel-suite-201');
                sound.playChime('paint');
                keepVoiceOnClose = true;
                sound.playNpcVoice('venue_hotel_checkin');
                hud.showToast('Suite 201 Keycard issued (-$150)!', 'success');
                persistNow(false);
                npcDialogue.close();
              } else {
                sound.playChime('fail');
                npcDialogue.setSpeech('Suite 201 is $150 per stay — looks like you need a bit more cash.');
              }
            },
          });
        } else if (!ownedKeycards.has('hotel-penthouse')) {
          opts.push({
            id: 'svc-penthouse',
            label: 'VIP Upgrade — 3F Ocean Penthouse ($500)',
            sublabel: 'Unlocks Floor 3 Ocean Penthouse in the brass elevator',
            tone: 'service',
            onSelect: () => {
              if (cash >= 500) {
                cash -= 500;
                ownedKeycards.add('hotel-penthouse');
                sound.playChime('complete');
                hud.showToast('3F Ocean Penthouse Keycard issued (-$500)!', 'success');
                persistNow(false);
                npcDialogue.close();
              } else {
                sound.playChime('fail');
                npcDialogue.setSpeech('The 3rd-Floor Ocean Penthouse is $500 — come back when you are ready!');
              }
            },
          });
        }
      } else if (npc.id === 'solaire-clerk' && ownedKeycards.size > 0) {
        opts.push({
          id: 'svc-checkout',
          label: 'Express Check-Out (Return Keycards)',
          sublabel: 'Clears Hotel Solaire room access cards',
          tone: 'service',
          onSelect: () => {
            ownedKeycards.clear();
            openDoorIds.clear();
            sound.playChime('checkpoint');
            hud.showToast('Express Check-Out complete! Keycards returned.', 'info');
            persistNow(false);
            npcDialogue.close();
          },
        });
      } else if (npc.actionCost && npc.actionToast) {
        opts.push({
          id: 'svc-generic',
          label: `Order / Service ($${npc.actionCost})`,
          sublabel: `${venue.name} specialty`,
          tone: 'service',
          onSelect: () => {
            if (cash >= npc.actionCost!) {
              cash -= npc.actionCost!;
              const healed = healHealth(player, npc.actionCost! >= 30 ? 45 : 25);
              const healNote = healed > 0 ? ` (+${Math.round(healed)} HP)` : '';
              sound.playChime('paint');
              npcDialogue.setSpeech(`${npc.actionToast!}${healNote}`);
              hud.showToast(`${npc.actionToast!}${healNote}`, 'success');
              persistNow(false);
            } else {
              sound.playChime('fail');
              npcDialogue.setSpeech(`Looks like you're short on cash ($${npc.actionCost}).`);
            }
          },
        });
      }

      // 4. Local Intel / Conversation option
      if (offeredMission) {
        opts.push({
          id: 'intel-indoor',
          label: offeredMission.giver.intelPrompt,
          sublabel: 'Ask for tips & district intel',
          tone: 'intel',
          onSelect: () => {
            sound.playChime('checkpoint');
            npcDialogue.setSpeech(offeredMission.giver.intelResponse);
            speakStem(`${offeredMission.giver.npcId}_intel`);
          },
        });
      } else if (npc.lines.length > 1) {
        opts.push({
          id: 'chat-indoor',
          label: `Ask ${npc.name} what's happening around ${venue.districtLabel}`,
          tone: 'intel',
          onSelect: () => {
            const c = (npcTalkCounts.get(npc.id) ?? 0) + 1;
            npcTalkCounts.set(npc.id, c);
            sound.playChime('checkpoint');
            npcDialogue.setSpeech(npc.lines[c % npc.lines.length]);
          },
        });
      }

      opts.push({
        id: 'leave-indoor',
        label: 'Leave conversation',
        tone: 'neutral',
        onSelect: () => npcDialogue.close(),
      });

      return opts;
    };

    const questCard = isTurnInTarget && missions.active
      ? {
          mission: missions.active.def,
          status: 'turn_in' as const,
          bestTimeSec: getBestTimeFor(missions.active.def.id),
          currentStepIndex: missions.active.stepIndex,
        }
      : offeredMission
        ? {
            mission: offeredMission,
            status: (isActiveThis ? 'active' : isDoneOffered ? 'replayable' : 'available') as
              | 'active'
              | 'replayable'
              | 'available',
            bestTimeSec: getBestTimeFor(offeredMission.id),
            currentStepIndex: isActiveThis ? missions.active!.stepIndex : undefined,
          }
        : null;

    npcDialogue.open(
      {
        npcName: npc.name,
        npcRole: npc.role,
        locationLabel: `${venue.name} · ${venue.districtLabel}`,
        accentColor,
        speechText,
        questCard,
        options: buildOptions(),
        voiceControls: {
          hasVoice: sound.hasNpcVoice(lastVoiceStem),
          voiceEnabled: sound.npcVoicesEnabled,
          onReplay: () => speakStem(lastVoiceStem),
          onToggleVoice: () => {
            const on = sound.toggleNpcVoices();
            if (on) speakStem(lastVoiceStem);
            return on;
          },
        },
      },
      () => {
        if (!keepVoiceOnClose) {
          sound.stopNpcVoice();
        }
        input.clearAll();
      },
    );
    if (!isTurnInTarget) {
      speakStem(lastVoiceStem);
    }
  };

  let lastTime = performance.now();
  let lastRenderTime = lastTime;
  let fpsFrames = 0;
  let fpsTimer = 0;
  let currentFps = 60;
  let currentFrameMs = 16.6;
  let lastDrawCalls = 0;
  let lastTriangles = 0;
  let dynResTimer = 0;
  const focusVec = new THREE.Vector3();

  const tick = (now: number) => {
    requestAnimationFrame(tick);
    if (webglContextLost) return;
    renderer.info.reset();

    // Optional FPS cap (e.g. 30 or 60 FPS) to keep tablets cool and frame-paced without stutter
    if (!paused && graphicsSettings.fpsLimit > 0) {
      const minIntervalMs = 1000 / graphicsSettings.fpsLimit - 1.25;
      if (now - lastRenderTime < minIntervalMs) {
        return;
      }
    }
    lastRenderTime = now;

    const rawDt = (now - lastTime) / 1000;
    const dt = clamp(rawDt, 0.001, 0.05);
    lastTime = now;

    fpsFrames += 1;
    fpsTimer += rawDt;
    if (fpsTimer >= 0.5) {
      currentFps = Math.round(fpsFrames / fpsTimer);
      currentFrameMs = (fpsTimer / fpsFrames) * 1000;
      fpsFrames = 0;
      fpsTimer = 0;

      // Optional dynamic resolution scaling: gently drops pixel ratio if FPS dips, restores when smooth.
      // Disabled on iOS/mobile hosts where frequent WebGL framebuffer reallocations can spike memory.
      if (!paused && graphicsSettings.dynamicResolution && !hwProfile.isMobileOrTablet) {
        dynResTimer += 0.5;
        if (dynResTimer >= 1.5) {
          dynResTimer = 0;
          const maxScale = computeTargetPixelRatio(graphicsSettings.resolutionScale);
          const lowThreshold = graphicsSettings.fpsLimit === 30 ? 24 : 30;
          const highThreshold = graphicsSettings.fpsLimit === 30 ? 29 : 48;
          let nextScale = effectivePixelRatio;
          if (currentFps < lowThreshold && effectivePixelRatio > 0.5) {
            nextScale = Math.max(0.5, Number((effectivePixelRatio - 0.1).toFixed(2)));
          } else if (currentFps >= highThreshold && effectivePixelRatio < maxScale) {
            nextScale = Math.min(maxScale, Number((effectivePixelRatio + 0.05).toFixed(2)));
          }
          if (Math.abs(nextScale - effectivePixelRatio) >= 0.02) {
            effectivePixelRatio = nextScale;
            renderer.setPixelRatio(effectivePixelRatio);
            renderer.setSize(window.innerWidth, window.innerHeight, false);
            if (composer) {
              composer.setPixelRatio(effectivePixelRatio);
              composer.setSize(window.innerWidth, window.innerHeight);
            }
          }
        }
      } else {
        dynResTimer = 0;
      }
    }

    const snap = input.poll();

    if (bustedModalOpen) {
      touchControls.syncState({
        driving: false,
        indoors: Boolean(activeInterior),
        modalOpen: true,
        interactPrompt: null,
        hasActiveMission: Boolean(missions.active),
        elevatorFloors: [],
      });
      if (snap.interactPressed || snap.pausePressed) {
        dismissBustedSlip();
      }
      updateVisibleWorldMatrices(scene);
      renderer.render(scene, camera);
      lastDrawCalls = renderer.info.render.calls;
      return;
    }

    if (snap.pausePressed) {
      if (npcDialogue.isOpen) {
        npcDialogue.close();
      } else if (questJournal.isOpen) {
        questJournal.close();
      } else {
        setPaused(!paused);
      }
    }

    if (snap.journalPressed && !paused) {
      if (npcDialogue.isOpen) {
        npcDialogue.close();
      }
      if (questJournal.isOpen) {
        questJournal.close();
      } else {
        openQuestJournal();
      }
    }

    if (npcDialogue.isOpen && snap.floorDigitPressed > 0) {
      npcDialogue.triggerOptionIndex(snap.floorDigitPressed - 1);
    }

    if (snap.audioTogglePressed) {
      sound.unlock();
      const on = sound.toggle();
      hud.setAudioButton(on);
      hud.showToast(`Audio ${on ? 'ON' : 'OFF'}`);
    }

    if (paused) {
      touchControls.syncState({
        driving: Boolean(getActiveVehicle()),
        indoors: Boolean(activeInterior),
        modalOpen: true,
        interactPrompt: null,
        hasActiveMission: Boolean(missions.active),
        elevatorFloors: [],
      });
      // Avoid burning GPU/battery at 60-120 FPS while frozen on the pause menu;
      // re-render a single preview frame whenever a graphics setting is toggled!
      if (!pausedRenderedOnce) {
        renderFrame(lastNightFactor, 0);
        lastDrawCalls = renderer.info.render.calls;
        lastTriangles = renderer.info.render.triangles;
        hud.updatePerfMetrics(
          `${currentFps} FPS · ${currentFrameMs.toFixed(1)}ms · ${lastDrawCalls} draws · ${Math.round(lastTriangles / 1000)}k tris · ${renderer.domElement.width}×${renderer.domElement.height} (${effectivePixelRatio.toFixed(2)}×)`,
        );
        pausedRenderedOnce = true;
      }
      return;
    }

    // While conversing with an NPC or browsing the Quest Journal, keep the live 3D world gently rendered
    // behind the modal while freezing player locomotion and combat inputs!
    if (npcDialogue.isOpen || questJournal.isOpen) {
      touchControls.syncState({
        driving: Boolean(getActiveVehicle()),
        indoors: Boolean(activeInterior),
        modalOpen: true,
        interactPrompt: null,
        hasActiveMission: Boolean(missions.active),
        elevatorFloors: [],
      });
      elapsed += dt;
      missionNpcRenderer.update(
        dt,
        elapsed,
        camera,
        activeInterior
          ? interiorLocalToWorld(
              activeInterior,
              player.x,
              player.y,
              player.z,
              getFloorFromPlayerY(player.y, activeInterior),
            ).x
          : player.x,
        activeInterior
          ? interiorLocalToWorld(
              activeInterior,
              player.x,
              player.y,
              player.z,
              getFloorFromPlayerY(player.y, activeInterior),
            ).z
          : player.z,
        missions,
        activeInterior,
        true,
        activeInterior ? getFloorFromPlayerY(player.y, activeInterior) : 0,
      );
      renderFrame(lastNightFactor, 0);
      lastDrawCalls = renderer.info.render.calls;
      return;
    }

    elapsed += dt;
    timeOfDayHours = (timeOfDayHours + dt * (1 / 150)) % 24;
    arenaShow.tell(timeOfDayHours);
    syncArenaNight();

    if (snap.timeCyclePressed) {
      timePresetIdx = (timePresetIdx + 1) % TIME_PRESETS.length;
      timeOfDayHours = TIME_PRESETS[timePresetIdx].hour;
      hud.showToast(`Time set to ${TIME_PRESETS[timePresetIdx].label}`);
    }

    if (snap.cameraCyclePressed) {
      const mode = cameraCtrl.cycleMode();
      hud.showToast(`Camera: ${mode.toUpperCase()}`);
    }

    if (snap.quickSavePressed) {
      persistNow(true);
      hud.showToast('World saved!', 'success');
    }

    if (snap.trackMissionPressed) {
      const tracked = missions.trackNearestMission(player.x, player.z);
      if (tracked) {
        hud.showToast(`GPS set to ${tracked.title} (${tracked.district})`, 'info');
      }
    }

    if (snap.cancelMissionPressed && missions.active) {
      const cancelled = missions.cancelMission();
      if (cancelled) {
        pursuit.clearHeat();
        hud.showToast(`Cancelled ${cancelled.title} — back to free roam.`, 'warn');
      }
    }

    if (sprintBoostTimer > 0) {
      sprintBoostTimer = Math.max(0, sprintBoostTimer - dt);
    }

    const handleMissionEvent = (
      missionEvent: ReturnType<MissionManager['update']>,
      wx: number,
      wz: number,
    ) => {
      if (!missionEvent) return;
      if (missionEvent.setHeatLevel !== undefined) {
        pursuit.setHeat(missionEvent.setHeatLevel, blueprint.trafficNodes, wx, wz);
      }
      if (missionEvent.type === 'complete') {
        // A pass lent for a job is good until midnight, so nobody is thrown out for finishing backstage.
        if (activeInterior?.id === ARENA_ID) crewPassDay = arenaShow.day;
        cash += missionEvent.rewardCash ?? 0;
        sound.playChime('complete');
        sound.playNpcVoice(missions.completedIds.size % 2 === 0 ? 'mission_complete_2' : 'mission_complete_1');
        hud.showToast(missionEvent.message, 'success');
        persistNow(true);
      } else if (missionEvent.type === 'step') {
        sound.playChime('checkpoint');
        hud.showToast(missionEvent.message, 'info');
      } else if (missionEvent.type === 'fail') {
        sound.playChime('fail');
        sound.playNpcVoice('mission_failed');
        hud.showToast(missionEvent.message, 'warn');
      }
    };

    cameraCtrl.applyLookInput(snap.mouseDX, snap.mouseDY, snap.wheelDelta);
    if (interiorTransitionCooldown > 0) {
      interiorTransitionCooldown = Math.max(0, interiorTransitionCooldown - dt);
    }
    if (activeTargetInfo) {
      activeTargetInfo.timer -= dt;
      if (activeTargetInfo.timer <= 0) {
        activeTargetInfo = null;
      }
    }

    let interactConsumed = false;

    // ─── INDOOR BUILDING INTERIOR LOOP ───────────────────────────────────────────
    if (activeInterior) {
      if (player.koTimer > 0) {
        const prevKo = player.koTimer;
        player.koTimer = Math.max(0, player.koTimer - dt);
        if (activeInterior.id === PRECINCT_ID && prevKo > 0 && player.koTimer === 0) {
          bookIntoCell(pursuit.takeIntoCustody('Assaulting a Police Officer'));
          return;
        }
        if (prevKo > 0 && player.koTimer === 0) {
          const fee = cash >= 100 ? 100 : cash;
          cash -= fee;
          missions.cancelMission();
          pursuit.onHospitalRelease(HOSPITAL_RELEASE.x, HOSPITAL_RELEASE.z);
          sound.updatePoliceSiren(false, elapsed, 0, 0, 0);
          arenaLaw.reset();
          hasBag = false;
          activeInterior = null;
          openDoorIds.clear();
          interiorSystem.setActiveInterior(null);
          cityHandles.setActiveInteriorBuilding(null);
          setOutdoorVisible(true);
          sky.setIndoors(false);
          respawnKnockedOutPlayer(player, HOSPITAL_RELEASE.x, HOSPITAL_RELEASE.z, HOSPITAL_RELEASE.yaw);
          const lostDuffleValue = loseDuffleOnDowned();
          resetEstateAlarmsAfterDowned();
          cameraCtrl.yaw = HOSPITAL_RELEASE.yaw;
          cameraCtrl.snap();
          camera.far = DRAW_DISTANCE_PROFILES[graphicsSettings.drawDistance].cameraFar;
          camera.updateProjectionMatrix();
          sound.playChime('checkpoint');
          hud.showDistrictBanner('BISCAYNE COASTAL MEDICAL CENTER');
          hud.showToast(
            (fee > 0
              ? `Discharged from Biscayne Coastal Medical (-$${fee}) — Wanted Level cleared!`
              : 'Discharged from Biscayne Coastal Medical — Wanted Level cleared!') +
              (lostDuffleValue > 0 ? ` SCPD recovered your duffle ($${lostDuffleValue.toLocaleString()} in loot returned to the houses).` : ''),
            'info',
          );
          persistNow(false);
        }
      }
    }
    if (activeInterior) {
      const def = activeInterior;
      const currentFloor = getFloorFromPlayerY(player.y, def);
      const nearSideDoor = currentFloor === 0 && def.sideDoor !== undefined && distXZ(player.x, player.z, def.sideDoor.x, def.sideDoor.z) <= 2.2;
      const nearExit = nearSideDoor || (currentFloor === 0 && distXZ(player.x, player.z, def.exitX, def.exitZ) <= 2.4);
      const nearbyElevator = nearExit ? null : findNearbyInteriorElevator(def, currentFloor, player.x, player.z);
      const closestDoor =
        nearExit || nearbyElevator ? null : findNearbyInteriorDoor(def, currentFloor, player.x, player.z);
      // A door an officer is holding open is not the player's to use.
      const heldOpen =
        closestDoor?.lockedPrompt !== undefined &&
        openDoorIds.has(closestDoor.id) &&
        !heldPasses().has(closestDoor.requiredKeycard ?? '');
      const nearbyDoor = heldOpen ? null : closestDoor;
      const nearbyNpc =
        nearExit || nearbyElevator || nearbyDoor
          ? null
          : findNearbyInteriorNpc(def, player.x, player.z, 4.2, currentFloor);

      const accessibleElevators = (def.elevators ?? []).filter(
        (e) => !e.requiredKeycard || ownedKeycards.has(e.requiredKeycard),
      );

      const indoorMissionPrompt = missions.getInteractPrompt(
        player.x,
        player.z,
        null,
        def.id,
        pursuit.heatLevel,
        0,
        currentFloor,
      );

      let promptText: string | null = null;
      if (indoorMissionPrompt) {
        promptText = indoorMissionPrompt;
      } else if (nearExit) {
        promptText = def.id === PRECINCT_ID && precinctLaw.exitLocked ? 'Locked down. Nobody leaves' : nearSideDoor ? 'Leave by the stage door' : `Exit to ${def.districtLabel}`;
      } else if (nearbyElevator && def.elevators && def.elevators.length > 1) {
        const curIdx = accessibleElevators.findIndex((e) => e.floor === currentFloor);
        const nextFloor =
          accessibleElevators[(Math.max(0, curIdx) + 1) % Math.max(1, accessibleElevators.length)] ??
          def.elevators[0];
        const hasPh = ownedKeycards.has('hotel-penthouse');
        promptText = hasPh
          ? `Ride Elevator to ${nextFloor.floorLabel} (or press 1 / 2 / 3)`
          : `Ride Elevator to ${nextFloor.floorLabel} (1 / 2 · 3 Locked: VIP Keycard)`;
      } else if (nearbyDoor) {
        if (nearbyDoor.occupied) {
          promptText = `Knock on ${nearbyDoor.label}`;
        } else if (nearbyDoor.requiredKeycard && !heldPasses().has(nearbyDoor.requiredKeycard)) {
          promptText = nearbyDoor.lockedPrompt ?? `Locked — ${nearbyDoor.label} (Keycard Required at 1F Front Desk)`;
        } else {
          const verb = openDoorIds.has(nearbyDoor.id) ? 'Close' : 'Open';
          const badge = nearbyDoor.requiredKeycard && !nearbyDoor.lockedPrompt ? ' (Keycard)' : '';
          promptText = `${verb} ${nearbyDoor.label}${badge}`;
        }
      } else if (nearbyNpc) {
        const offered = missions.findMissionByIndoorNpc(nearbyNpc.id);
        const marker = missions.getNpcQuestMarkerState(nearbyNpc.id);
        if (marker === 'turn_in' && missions.active) {
          promptText = `Talk to ${nearbyNpc.name} — [?] ${missions.active.def.title}`;
        } else if (offered && marker === 'available') {
          promptText = `Talk to ${nearbyNpc.name} — [!] ${offered.title} ($${offered.rewardCash.toLocaleString()})`;
        } else if (offered && marker === 'replayable') {
          promptText = `Talk to ${nearbyNpc.name} — ${nearbyNpc.role} (Replay / Services)`;
        } else {
          promptText = `Talk to ${nearbyNpc.name} (${nearbyNpc.role})`;
        }
      }

      const rideElevatorTo = (dest: NonNullable<InteriorDef['elevators']>[number]) => {
        if (dest.requiredKeycard && !ownedKeycards.has(dest.requiredKeycard)) {
          sound.playChime('fail');
          hud.showToast(
            dest.lockedToast ?? `${dest.floorLabel} requires a keycard — inquire at the 1F Front Desk!`,
            'warn',
          );
          return;
        }
        if (dest.floor === currentFloor) return;
        interiorTransitionCooldown = 0.35;
        player.x = dest.spawnX;
        player.y = INTERIOR_ORIGIN_Y + dest.floor * FLOOR_STRIDE_Y;
        player.z = dest.spawnZ;
        player.yaw = dest.spawnYaw;
        player.vx = 0;
        player.vy = 0;
        player.vz = 0;
        player.speed = 0;
        player.grounded = true;
        cameraCtrl.yaw = dest.spawnYaw;
        cameraCtrl.snap();
        sound.playDoorLatch('elevator');
        hud.showDistrictBanner(`${def.name} — ${dest.floorLabel}`);
        hud.showToast(`Elevator arrived at ${dest.floorLabel}`, 'success');
      };

      // Direct floor selection [1] / [2] / [3] when standing at an elevator (enforces VIP Keycard on Floor 3!)
      if (
        nearbyElevator &&
        def.elevators &&
        snap.floorDigitPressed > 0 &&
        interiorTransitionCooldown <= 0
      ) {
        const dest = def.elevators.find((e) => e.floor === snap.floorDigitPressed - 1);
        if (dest) {
          rideElevatorTo(dest);
        }
      }

      if (snap.interactPressed && interiorTransitionCooldown <= 0 && player.koTimer <= 0) {
        if (indoorMissionPrompt) {
          interactConsumed = true;
          const mEv = missions.update(0, player.x, player.z, null, {
            activeInteriorId: def.id,
            interactPressed: true,
            heatLevel: pursuit.heatLevel,
            floor: currentFloor,
          });
          handleMissionEvent(mEv, def.entranceX, def.entranceZ);
        } else if (nearExit && def.id === PRECINCT_ID && precinctLaw.exitLocked) {
          interactConsumed = true;
          sound.playChime('fail');
          hud.showToast('The front doors are locked. Stand still to surrender.', 'warn');
        } else if (nearExit) {
          if (def.id === PRECINCT_ID) precinctLaw.reset();
          // Step back outside onto the city sidewalk — consume interact so we NEVER re-enter on the same frame!
          interactConsumed = true;
          leaveVenue(def, nearSideDoor);
          hud.showToast(`Stepped back out onto ${def.districtLabel}`, 'info');
          persistNow(false);
        } else if (nearbyElevator && accessibleElevators.length > 1) {
          interactConsumed = true;
          const curIdx = accessibleElevators.findIndex((e) => e.floor === currentFloor);
          const dest = accessibleElevators[(Math.max(0, curIdx) + 1) % accessibleElevators.length];
          rideElevatorTo(dest);
        } else if (nearbyDoor) {
          interactConsumed = true;
          if (nearbyDoor.occupied) {
            const count = npcTalkCounts.get(nearbyDoor.id) ?? 0;
            npcTalkCounts.set(nearbyDoor.id, count + 1);
            sound.playChime('fail');
            const lines = nearbyDoor.knockLines ?? [`${nearbyDoor.label} is occupied.`];
            hud.showToast(lines[count % lines.length], 'info');
          } else if (nearbyDoor.requiredKeycard && !heldPasses().has(nearbyDoor.requiredKeycard)) {
            sound.playChime('fail');
            hud.showToast(
              nearbyDoor.lockedToast ?? `${nearbyDoor.label} is locked — keycard required!`,
              'warn',
            );
          } else {
            const wasOpen = openDoorIds.has(nearbyDoor.id);
            if (wasOpen) {
              openDoorIds.delete(nearbyDoor.id);
              sound.playDoorLatch('room');
            } else {
              openDoorIds.add(nearbyDoor.id);
              sound.playDoorLatch('room');
              if (nearbyDoor.requiredKeycard && !nearbyDoor.lockedPrompt) {
                hud.showToast(`Keycard accepted — unlocked ${nearbyDoor.label}`, 'success');
              }
            }
          }
        } else if (nearbyNpc) {
          interactConsumed = true;
          openIndoorNpcDialogue(def, nearbyNpc, () => {
            const mEv = missions.update(0, player.x, player.z, null, {
              activeInteriorId: def.id,
              interactPressed: true,
              heatLevel: pursuit.heatLevel,
            });
            handleMissionEvent(mEv, def.entranceX, def.entranceZ);
          });
        }
      }

      if (activeInterior) {
        if (securityAlertCooldown > 0) securityAlertCooldown = Math.max(0, securityAlertCooldown - dt);
        const preStepFloor = getFloorFromPlayerY(player.y, activeInterior);
        const dynCircles = interiorSystem.getDynamicSolidCircles(activeInterior.id, preStepFloor);
        const interiorStepEvent = stepPlayerInInterior(
          player,
          activeInterior,
          {
            forward: snap.forward,
            right: snap.right,
            sprint: snap.sprint,
            jump: snap.handbrakeOrJump,
            cameraYaw: cameraCtrl.yaw,
          },
          dt,
          openDoorIds,
          {
            dynamicSolidCircles: dynCircles,
            flightTicket: playerFlightTicket,
          },
        );
        if (interiorStepEvent === 'tsa_blocked_no_ticket' && securityAlertCooldown <= 0) {
          securityAlertCooldown = 3.2;
          sound.playChime('fail');
          hud.showToast(
            'AIRPORT POLICE: Hold it! You need a valid boarding pass to clear TSA Security. Buy a ticket downstairs at Level 1 Ticketing!',
            'warn',
          );
        } else if (interiorStepEvent === 'passport_blocked_domestic' && securityAlertCooldown <= 0) {
          securityAlertCooldown = 3.2;
          sound.playChime('fail');
          hud.showToast(
            'PASSPORT CONTROL: Your US flight departs Concourse A (North Pier). Buy an International ticket (Tokyo/London) at 1F Ticketing to enter International Concourse B!',
            'warn',
          );
        } else if (interiorStepEvent === 'tsa_verified' && playerFlightTicket) {
          playerFlightTicket.tsaVerified = true;
          sound.playChime('checkpoint');
          hud.showToast(
            `TSA VERIFIED: ${playerFlightTicket.flightCode} → ${playerFlightTicket.destination} (Gate ${playerFlightTicket.gate}) — proceed through the scanner!`,
            'success',
          );
        } else if (interiorStepEvent === 'passport_verified' && playerFlightTicket) {
          playerFlightTicket.passportVerified = true;
          sound.playChime('complete');
          hud.showToast(
            `PASSPORT CLEARED: Welcome to International Terminal Concourse B — proceed to Gate ${playerFlightTicket.gate}!`,
            'success',
          );
        }

        const indoorFloor = getFloorFromPlayerY(player.y, activeInterior);
        const indoorEvents: CombatEvent[] = [];
        if ((snap.punchPressed || snap.heavyAttackPressed) && player.koTimer <= 0) {
          startPlayerAttack(
            player,
            snap.heavyAttackPressed,
            {
              interior: activeInterior,
              currentFloor: indoorFloor,
              cameraYaw: cameraCtrl.yaw,
            },
            indoorEvents,
          );
        }
        const combatEvents = stepCombatSystem(dt, {
          player,
          blockHeld: snap.blockHeld,
          vehicles,
          activeVehicle: null,
          trafficCars,
          activeTrafficCount: 0,
          pedestrians,
          activePedCount: 0,
          activeInterior,
          openDoorIds,
        });
        if (indoorEvents.length > 0 || combatEvents.length > 0) {
          handleCombatEvents([...indoorEvents, ...combatEvents], activeInterior);
        }
        if (activeInterior.id === ARENA_ID) {
          const spot = getInteriorRoomAt(activeInterior, player.x, player.z, getFloorFromPlayerY(player.y, activeInterior)), loud = spot.open || spot.bowl || spot.id === 'court' ? 1 : 0.35;
          for (const ev of arenaShow.update(dt, new Set(arenaJob() === 'arena-encore' ? ['arena-luna'] : []))) if (ev.sound) sound.playArena(ev.sound, loud);
          arenaLaw.carrying = hasBag || jobBag();
          handleArenaEvents(arenaLaw.update(dt, { player, floor: getFloorFromPlayerY(player.y, activeInterior), phase: arenaShow.phase(), day: arenaShow.day, crew: arenaCrew(), openDoors: openDoorIds }));
          if (!activeInterior) return;
        }
        if (activeInterior.id === PRECINCT_ID) {
          const visiting = missions.active?.def.id === JAIL_VISIT_ID ? missions.active.stepIndex : -1;
          handleLawEvents(
            precinctLaw.update(dt, {
              player,
              heatLevel: pursuit.heatLevel,
              openDoors: openDoorIds,
              visit: visiting < 2 ? null : visiting === 2 ? 'search' : visiting === 3 ? 'cell' : 'leave',
            }),
          );
          if (bustedModalOpen) return;
        }

        const updatedFloor = getFloorFromPlayerY(player.y, activeInterior);
        const pWorld = interiorLocalToWorld(activeInterior, player.x, player.y, player.z, updatedFloor);

        // Keep the live outdoor world (sky, sun, ocean waves, traffic cars, pedestrians & cruising boats)
        // stepping and visible right outside every hotel suite, penthouse, café & gallery window!
        if (activeTrafficCount > 0) {
          stepTraffic(
            trafficCars,
            blueprint.trafficNodes,
            vehicles,
            dt,
            blueprint.colliders,
            blueprint.propObbs,
            pWorld.x,
            pWorld.z,
            pedestrians,
            {
              elapsed,
              signals: trafficSignals,
              laneGraph,
              activeCount: activeTrafficCount,
              activePedCount,
            },
          );
        }
        runTowStep(dt, null, pWorld.x, pWorld.z);
        if (activePedCount > 0) {
          stepPedestrians(
            pedestrians,
            vehicles,
            dt,
            trafficCars,
            blueprint.colliders,
            pWorld.x,
            pWorld.z,
            blueprint.propObbs,
            {
              elapsed,
              signals: trafficSignals,
              sidewalkGraph,
              activeCount: activePedCount,
              activeTrafficCount,
            },
          );
        }
        focusVec.set(pWorld.x, pWorld.y, pWorld.z);
        const skyRes = sky.update(timeOfDayHours, elapsed, focusVec);
        lightLamps(skyRes.nightFactor);
        cityHandles.update(elapsed, pWorld.x, pWorld.z);
        for (const v of vehicles) {
          vehicleMeshes.get(v.id)?.syncFromState(v, skyRes.nightFactor, dt, false, pWorld.x, pWorld.z);
        }
        activeHeadlights.sync(null, skyRes.nightFactor);
        trafficMeshes.syncFromState(trafficCars, skyRes.nightFactor, pWorld.x, pWorld.z, elapsed);
        pedestrianMeshes.syncFromState(pedestrians, dt, pWorld.x, pWorld.z, ragdollWorld);
        boatMeshes.update(elapsed, dt, pWorld.x, pWorld.z);
        beaconRenderer.update(elapsed, missions, activeInterior.id, player);
        const indoorAutoEv = missions.update(dt, player.x, player.z, null, {
          activeInteriorId: activeInterior.id,
          interactPressed: false,
          heatLevel: pursuit.heatLevel,
          floor: updatedFloor,
        });
        handleMissionEvent(indoorAutoEv, activeInterior.entranceX, activeInterior.entranceZ);
        // The police do not lose track of somebody standing in their own station.
        const wantedInStation = activeInterior.id === PRECINCT_ID && pursuit.heatLevel > 0;
        const indoorPursuitEv = wantedInStation
          ? null
          : pursuit.update(
              dt,
              activeInterior.entranceX,
              activeInterior.entranceZ,
              blueprint.trafficNodes,
              blueprint.colliders,
              true,
              { playerDowned: player.koTimer > 0 || player.hp <= 0 },
            );
        if (indoorPursuitEv) {
          if (indoorPursuitEv.type === 'evaded' && indoorPursuitEv.message) {
            sound.playChime('complete');
            sound.playPoliceVoice('dispatch_escaped', true);
            hud.showToast(indoorPursuitEv.message, 'success');
          } else if (indoorPursuitEv.type === 'lost-sight' && indoorPursuitEv.message) {
            sound.playChime('checkpoint');
            sound.playPoliceVoice('dispatch_lost_sight');
            hud.showToast(indoorPursuitEv.message, 'info');
          }
        }
        pursuitRenderer.sync(pursuit, elapsed, dt, skyRes.nightFactor, pWorld.x, pWorld.z);
        sound.updatePoliceSiren(false, elapsed, 0, 0, pursuit.heatLevel);
        sound.updateHelicopterRotor(false, 0, 0);
        crashEffects.update(dt);

        interiorSystem.update(
          elapsed,
          dt,
          activeInterior.id,
          player.x,
          player.z,
          player.y,
          openDoorIds,
          heldPasses(),
          playerFlightTicket,
        );
        playerMesh.syncFromState(player, elapsed, dt, null, null, false);
        playerMesh.root.position.set(pWorld.x, pWorld.y, pWorld.z);
        playerMesh.root.rotation.y = pWorld.rotY - player.yaw;
        cameraCtrl.update(camera, dt, player, null, activeInterior, openDoorIds);
        missionNpcRenderer.update(dt, elapsed, camera, pWorld.x, pWorld.z, missions, activeInterior, false, updatedFloor);
        sound.updateDriving(false, 0, 0, 0, false);

        const outdoorDistrict = getDistrictAt(activeInterior.entranceX, activeInterior.entranceZ);
        const currentRoom = getInteriorRoomAt(activeInterior, player.x, player.z, updatedFloor);
        const indoorSurface = detectInteriorFootstepSurface(currentRoom.floorPbr);

        // Player footsteps & jump/land inside buildings (surface-aware: marble tile, plush carpet, timber!)
        const curStepIdx = Math.floor(player.walkPhase / Math.PI);
        if (player.grounded && player.speed > 0.35 && curStepIdx !== lastPlayerStepIdx) {
          sound.playFootstep(indoorSurface, 0.92, 0, player.sprinting, false);
        }
        lastPlayerStepIdx = curStepIdx;
        if (wasPlayerGrounded && !player.grounded && player.vy > 2.0) {
          sound.playJump(indoorSurface);
        } else if (!wasPlayerGrounded && player.grounded) {
          sound.playLand(indoorSurface, clamp(-prevPlayerVy / 10, 0.3, 1.0));
        }
        wasPlayerGrounded = player.grounded;
        prevPlayerVy = player.vy;

        // Spatialized stereo-panned footsteps for patrolling hotel staff / indoor NPCs on your floor!
        for (const npc of activeInterior.npcs) {
          if ((npc.floor ?? 0) !== updatedFloor || npc.away || (!npc.onDuty && (!npc.patrol || npc.patrol.length < 2))) continue;
          const prev = indoorNpcStepAccum.get(npc.id);
          if (!prev) {
            indoorNpcStepAccum.set(npc.id, { x: npc.x, z: npc.z, dist: 0 });
            continue;
          }
          const moved = Math.hypot(npc.x - prev.x, npc.z - prev.z);
          prev.x = npc.x;
          prev.z = npc.z;
          prev.dist += moved;
          if (prev.dist >= 0.72) {
            prev.dist -= 0.72;
            const sp = computeSpatialPanGain(player.x, player.z, cameraCtrl.yaw, npc.x, npc.z, 14);
            if (sp.gain > 0.03) {
              sound.playFootstep(indoorSurface, sp.gain * 0.58, sp.pan, false, true);
            }
          }
        }

        sound.updateWorldAmbience({
          elapsed,
          inCar: false,
          inInteriorId: activeInterior.id,
          oceanProximity: 0,
          clubProximity: activeInterior.id === 'club-neon' ? 1.0 : activeInterior.id === ARENA_ID && arenaShow.phase() === 'show' && arenaShow.event?.kind === 'concert' ? (currentRoom.open || currentRoom.bowl ? 1 : 0.45) : 0,
          crowd: activeInterior.id === ARENA_ID ? Math.max(arenaStage.fill, arenaStage.fillLow) * (currentRoom.open || currentRoom.bowl ? 1 : 0.35) : 0,
          crowdKeen: activeInterior.id === ARENA_ID ? arenaStage.cheer : 0,
          nearestTraffic: findNearestPassingTrafficAudio(pWorld.x, pWorld.z, cameraCtrl.yaw),
        });

        autoSaveTimer += dt;
        if (autoSaveTimer >= 30) {
          autoSaveTimer = 0;
          persistDeferred(true);
        }
        const keyBadges: string[] = [];
        if (ownedKeycards.has('hotel-suite-201')) keyBadges.push('201');
        if (ownedKeycards.has('hotel-penthouse')) keyBadges.push('3F PH');
        const hotelKeyTag =
          activeInterior.id === 'hotel-solaire'
            ? keyBadges.length > 0
              ? `${activeInterior.districtLabel} · KEYCARDS: ${keyBadges.join(' · ')}`
              : `${activeInterior.districtLabel} · CHECK IN AT 1F FRONT DESK`
            : activeInterior.id === 'airport-terminal'
              ? playerFlightTicket
                ? `✈ BOARDING PASS: ${playerFlightTicket.flightCode} → ${playerFlightTicket.destination} · GATE ${playerFlightTicket.gate} · SEAT ${playerFlightTicket.seat}`
                : `${activeInterior.districtLabel} · BUY A FLIGHT TICKET AT 1F TICKETING TO CLEAR TSA`
              : activeInterior.districtLabel;
        hud.update({
          timeLabel: formatTimeLabel(timeOfDayHours),
          district: {
            ...outdoorDistrict,
            name: `${activeInterior.name} — ${currentRoom.name}`,
            tagline: hotelKeyTag,
          },
          cash,
          discoveredCount: discoveredDistricts.size,
          player,
          activeVehicle: null,
          vehicles,
          missions,
          promptText,
          heatLevel: pursuit.heatLevel,
          wantedCharge: pursuit.lastChargeLabel,
          wantedPhase: pursuit.phase,
          wantedEvading: pursuit.isEvading,
          wantedEvadePct: pursuit.getEvadeProgressNormalized(),
          wantedDispatchEtaSec: pursuit.dispatchEtaSec,
          wantedDispatchPct: pursuit.getDispatchProgressNormalized(),
          wantedHelicopterActive: pursuit.helicopter.active,
          wantedIndoorStakedOut: pursuit.indoorStakedOut,
          arrestProgress: activeInterior.id === PRECINCT_ID ? precinctLaw.arrest : activeInterior.id === ARENA_ID ? arenaLaw.grip : 0,
          collectedStashCount: worldActivities.collectedStashes.size,
          activeInteriorId: activeInterior.id,
          lawStatus: activeInterior.id === PRECINCT_ID ? precinctLaw.status : activeInterior.id === ARENA_ID ? arenaLaw.status({ phase: arenaShow.phase(), day: arenaShow.day, crew: arenaCrew() }) : null,
          fps: currentFps,
          frameMs: currentFrameMs,
          drawCalls: lastDrawCalls,
          triangles: lastTriangles,
          renderWidth: renderer.domElement.width,
          renderHeight: renderer.domElement.height,
          effectiveScale: effectivePixelRatio,
          showPerfOverlay: graphicsSettings.showPerfOverlay,
          targetInfo: activeTargetInfo,
          duffleCount: duffle.carriedIds.length,
          dufflePayout: dufflePayout(duffle),
          alarmCountdownSec:
            estateSecurity.find((sec) => sec.entryDelayLeftSec !== null)?.entryDelayLeftSec ?? null,
        });
        touchControls.syncState({
          driving: false,
          indoors: true,
          modalOpen: false,
          interactPrompt: promptText,
          hasActiveMission: Boolean(missions.active),
          elevatorFloors:
            nearbyElevator && def.elevators
              ? def.elevators
                  .filter((e) => e.floor >= 0 && e.floor <= 3)
                  .map((e) => ({
                    floorNumber: (e.floor + 1) as 1 | 2 | 3 | 4,
                    label: e.floorLabel,
                    locked: Boolean(e.requiredKeycard && !ownedKeycards.has(e.requiredKeycard)),
                    current: e.floor === currentFloor,
                  }))
              : [],
        });
        minimap.render(
          blueprint,
          player,
          vehicles,
          trafficCars,
          missions,
          activeInterior,
          openDoorIds,
          heldPasses(),
          worldActivities.collectedStashes,
          pursuit.cruisers,
          pursuit.patrolCruisers,
          pursuit.officers,
          activeTrafficCount,
        );

        renderFrame(skyRes.nightFactor, 0);
        lastDrawCalls = renderer.info.render.calls;
        lastTriangles = renderer.info.render.triangles;
        return;
      }
    }

    if (player.koTimer > 0) {
      const prevKo = player.koTimer;
      player.koTimer = Math.max(0, player.koTimer - dt);
      if (prevKo > 0 && player.koTimer === 0) {
        const fee = cash >= 100 ? 100 : cash;
        cash -= fee;
        missions.cancelMission();
        pursuit.onHospitalRelease(HOSPITAL_RELEASE.x, HOSPITAL_RELEASE.z);
        sound.updatePoliceSiren(false, elapsed, 0, 0, 0);
        respawnKnockedOutPlayer(player, HOSPITAL_RELEASE.x, HOSPITAL_RELEASE.z, HOSPITAL_RELEASE.yaw);
        const lostDuffleValue = loseDuffleOnDowned();
        resetEstateAlarmsAfterDowned();
        cameraCtrl.yaw = HOSPITAL_RELEASE.yaw;
        cameraCtrl.snap();
        sound.playChime('checkpoint');
        hud.showDistrictBanner('BISCAYNE COASTAL MEDICAL CENTER');
        hud.showToast(
          (fee > 0
            ? `Discharged from Biscayne Coastal Medical (-$${fee}) — Wanted Level cleared!`
            : 'Discharged from Biscayne Coastal Medical — Wanted Level cleared!') +
            (lostDuffleValue > 0 ? ` SCPD recovered your duffle ($${lostDuffleValue.toLocaleString()} in loot returned to the houses).` : ''),
          'info',
        );
        persistNow(false);
      }
    }

    let activeVehicle = getActiveVehicle();
    if (activeVehicle?.wrecked && !wasActiveVehicleWrecked) {
      hud.showToast('Your vehicle is disabled! SCPD is moving in — get out or get pulled out!', 'warn');
      sound.playImpact('car', 0.8);
    }
    wasActiveVehicleWrecked = Boolean(activeVehicle?.wrecked);
    if (activeVehicle && activeVehicle.wrecked) {
      // Disabled car: the driver stays seated while police close in so the officer
      // can pull them out at the window (pursuit 'pulled-out'). Only auto-eject once
      // rolled to a stop when no police are handling the stop nearby.
      const rolledToStop = Math.abs(activeVehicle.speed) < 1.2;
      const policeHandling = pursuit.heatLevel > 0 && pursuit.nearestPoliceDist < 30;
      if (rolledToStop && !policeHandling) {
        player.vehicleId = null;
        activeVehicle = null;
        wasActiveVehicleWrecked = false;
      }
    }

    // Respray garage doors: open on approach, close once fully inside, service, reopen.
    {
      const completedBay = worldActivities.updateResprayDoors(dt, activeVehicle);
      for (const bay of RESPRAY_BAYS) {
        const rt = worldActivities.getResprayRuntime(bay.id);
        setResprayDoorColliderOpen(bay.id, (rt?.doorT ?? 0) > 0.35);
      }
      if (completedBay && resprayPending && resprayPending.bayId === completedBay) {
        const serviced = vehicles.find((v) => v.id === resprayPending!.vehicleId);
        resprayPending = null;
        if (serviced) {
          // Full body-shop renewal: damage healed, junker status washed off, fresh paint.
          healHealth(serviced, serviced.maxHp);
          serviced.wrecked = false;
          serviced.junker = false;
          serviced.inJunkyard = false;
          serviced.paintIndex = (serviced.paintIndex + 1) % PAINT_FINISHES.length;
          vehicleMeshes.get(serviced.id)?.applyPaint(serviced.paintIndex);
          pursuit.clearHeat();
          wasActiveVehicleWrecked = false;
          sound.playChime('complete');
          hud.showToast(
            `${serviced.name}: fresh coat, full repair & City Heat cleared! Door opening…`,
            'success',
          );
          persistNow(false);
        }
      }
    }
    // Junkyard impound flag follows physical presence inside the fence.
    for (const v of vehicles) {
      v.inJunkyard = isInJunkYard(v.x, v.z);
    }

    if (activeVehicle) {
      if (snap.paintCyclePressed) {
        activeVehicle.paintIndex = (activeVehicle.paintIndex + 1) % PAINT_FINISHES.length;
        vehicleMeshes.get(activeVehicle.id)?.applyPaint(activeVehicle.paintIndex);
        sound.playChime('paint');
        hud.showToast(`Painted ${activeVehicle.name}: ${PAINT_FINISHES[activeVehicle.paintIndex].name}`, 'info');
        persistNow(false);
      }
      if (snap.headlightsPressed) {
        activeVehicle.headlightsOn = !activeVehicle.headlightsOn;
        hud.showToast(`Headlights ${activeVehicle.headlightsOn ? 'ON' : 'OFF'}`);
      }
    }

    const outdoorMissionPrompt =
      player.koTimer > 0
        ? null
        : missions.getInteractPrompt(
            player.x,
            player.z,
            player.vehicleId,
            null,
            pursuit.heatLevel,
            player.y,
          );
    const nearbyOutdoorGiver =
      !activeVehicle && !player.rapierControlled && player.koTimer <= 0
        ? missions.findNearbyOutdoorGiver(player.x, player.z)
        : null;
    const nearbyResprayBay =
      activeVehicle && player.koTimer <= 0
        ? worldActivities.findNearbyResprayBay(activeVehicle.x, activeVehicle.z)
        : null;
    const nearbyStation =
      !activeVehicle && !player.rapierControlled && player.koTimer <= 0
        ? worldActivities.findNearbyStation(player.x, player.z)
        : null;
    const nearbyEntrance =
      !activeVehicle && !player.rapierControlled && player.koTimer <= 0
        ? findNearbyBuildingEntrance(player.x, player.z) ?? INTERIORS.find((d) => d.sideDoor && distXZ(player.x, player.z, d.sideDoor.outX, d.sideDoor.outZ) < 3) ?? null
        : null;
    const byStageDoor = nearbyEntrance?.sideDoor && distXZ(player.x, player.z, nearbyEntrance.entranceX, nearbyEntrance.entranceZ) > 3.8 ? nearbyEntrance.sideDoor : null;
    const arenaBarred = nearbyEntrance?.id === ARENA_ID && arenaLaw.barred(arenaShow.day);
    // Palmetto Estates burglary contacts (north plains only; cheap reject elsewhere)
    const inEstateArea = player.z < -900 && player.z > -1420 && player.x > -560 && player.x < 160;
    const nearbyFence =
      !activeVehicle && !player.rapierControlled && player.koTimer <= 0 &&
      distXZ(player.x, player.z, FENCE_SPEC.x, FENCE_SPEC.z) <= 4.2
        ? FENCE_SPEC
        : null;
    let nearbyEstateLoot: EstateLootItem | null = null;
    if (!activeVehicle && !player.rapierControlled && player.koTimer <= 0 && inEstateArea) {
      let bestD = 2.0;
      for (const item of ESTATE_LOOT) {
        if (duffle.takenIds.has(item.id)) continue;
        const d = distXZ(player.x, player.z, item.x, item.z);
        if (d <= bestD) {
          bestD = d;
          nearbyEstateLoot = item;
        }
      }
    }
    // Mansion security contacts: resident takedown / code note / alarm panel
    let nearbyTakedownLot = -1;
    let nearbyAlarmNoteLot = -1;
    let nearbyAlarmPanelLot = -1;
    if (!activeVehicle && !player.rapierControlled && player.koTimer <= 0 && inEstateArea) {
      for (const sec of estateSecurity) {
        const lot = ESTATE_LOTS[sec.lotIndex];
        if (distXZ(player.x, player.z, lot.x, lot.z) > 42) continue;
        const house = ESTATE_HOUSES[sec.lotIndex];
        if (
          sec.occupied &&
          (sec.resident === 'home' || sec.resident === 'suspicious' || sec.resident === 'alerting')
        ) {
          const rpos = estateResidents.getPos(sec.lotIndex);
          if (rpos && distXZ(player.x, player.z, rpos.x, rpos.z) <= 2.1) {
            nearbyTakedownLot = sec.lotIndex;
          }
        }
        const noteW = estateLocalToWorld(lot, house.alarmNote.x, house.alarmNote.z);
        if (distXZ(player.x, player.z, noteW.x, noteW.z) <= 1.7) {
          nearbyAlarmNoteLot = sec.lotIndex;
        }
        if (sec.alarm === 'armed') {
          const panelW = estateLocalToWorld(lot, house.alarmPanel.x, house.alarmPanel.z);
          if (distXZ(player.x, player.z, panelW.x, panelW.z) <= 2.4) {
            nearbyAlarmPanelLot = sec.lotIndex;
          }
        }
        if (nearbyTakedownLot >= 0 && nearbyAlarmNoteLot >= 0 && nearbyAlarmPanelLot >= 0) break;
      }
    }
    let nearbyEstateDoor: EstateDoorSpec | null = null;
    if (!player.rapierControlled && player.koTimer <= 0 && inEstateArea) {
      let bestD = Infinity;
      for (const door of ESTATE_DOORS) {
        const range = door.kind === 'garage' ? (activeVehicle ? 8.0 : 3.4) : activeVehicle ? 0 : 3.0;
        if (range === 0) continue;
        const d = distXZ(player.x, player.z, door.triggerX, door.triggerZ);
        if (d <= range && d < bestD) {
          bestD = d;
          nearbyEstateDoor = door;
        }
      }
    }
    const nearbyCar = activeVehicle || player.koTimer > 0 ? null : findNearestVehicle(player.x, player.z, vehicles, undefined, player.y);
    const nearbyTraffic =
      activeVehicle || activeTrafficCount === 0 || player.koTimer > 0
        ? null
        : findNearestTrafficCar(player.x, player.z, trafficCars, 5.8, activeTrafficCount);
    const usableTraffic = nearbyTraffic && !nearbyTraffic.car.wrecked ? nearbyTraffic : null;
    const preferTraffic =
      usableTraffic !== null && (nearbyCar === null || usableTraffic.dist < nearbyCar.dist);
    // Driverless SCPD cruiser (officer downed or lured away) can be commandeered.
    const nearbyCruiser =
      activeVehicle || player.koTimer > 0 ? null : pursuit.findStealableCruiser(player.x, player.z);
    const preferCruiser =
      nearbyCruiser !== null &&
      nearbyCar === null &&
      (usableTraffic === null || nearbyCruiser.dist < usableTraffic.dist);

    // Bike theft channel: lockpicking a rack-locked bicycle while staying close.
    const theftBike = bikeTheft ? (vehicles.find((v) => v.id === bikeTheft!.vehicleId) ?? null) : null;
    if (bikeTheft && !theftBike) bikeTheft = null;
    if (bikeTheft && theftBike) {
      if (activeVehicle || !theftBike.locked) {
        bikeTheft = null;
      } else {
        const dx = theftBike.x - player.x;
        const dz = theftBike.z - player.z;
        player.yaw = Math.atan2(-dx, -dz);
        const outcome = stepTheft(bikeTheft, dt, Math.hypot(dx, dz));
        if (outcome === 'complete') {
          theftBike.locked = false;
          player.vehicleId = theftBike.id;
          player.x = theftBike.x;
          player.y = theftBike.y;
          player.z = theftBike.z;
          player.yaw = theftBike.yaw;
          bikeTheft = null;
          sound.playDoorLatch('car');
          hud.showToast(`Stolen ${theftBike.name}!`, 'success');
          persistNow(false);
        } else if (outcome === 'cancelled') {
          bikeTheft = null;
          hud.showToast('Lockpicking interrupted — stay close to the bike.', 'warn');
        }
      }
    }

    // Nearest-wins: a known-code note or the keypad must not shadow loot
    // sitting right next to it (e.g. foyer console / living side table).
    if (nearbyEstateLoot && (nearbyAlarmNoteLot >= 0 || nearbyAlarmPanelLot >= 0)) {
      const lootDist = distXZ(player.x, player.z, nearbyEstateLoot.x, nearbyEstateLoot.z);
      if (nearbyAlarmNoteLot >= 0) {
        const lot = ESTATE_LOTS[nearbyAlarmNoteLot];
        const noteW = estateLocalToWorld(lot, ESTATE_HOUSES[nearbyAlarmNoteLot].alarmNote.x, ESTATE_HOUSES[nearbyAlarmNoteLot].alarmNote.z);
        if (lootDist <= distXZ(player.x, player.z, noteW.x, noteW.z)) nearbyAlarmNoteLot = -1;
      }
      if (nearbyAlarmPanelLot >= 0) {
        const lot = ESTATE_LOTS[nearbyAlarmPanelLot];
        const panelW = estateLocalToWorld(lot, ESTATE_HOUSES[nearbyAlarmPanelLot].alarmPanel.x, ESTATE_HOUSES[nearbyAlarmPanelLot].alarmPanel.z);
        if (lootDist <= distXZ(player.x, player.z, panelW.x, panelW.z)) nearbyAlarmPanelLot = -1;
      }
    }
    // Nearest LOCKED bike found directly (not via nearbyCar): a parked car
    // or cruiser nearer than the bike must not shadow stealing, and at arm's
    // reach the bike outranks every other prompt (racks sit beside
    // shopfronts, officers and mission givers).
    let lockedBikeNear: { vehicle: (typeof vehicles)[number]; dist: number } | null = null;
    if (!activeVehicle && player.koTimer <= 0) {
      let bestD = 4.2;
      for (const v of vehicles) {
        if (!v.locked || v.style !== 'bicycle') continue;
        const d = distXZ(player.x, player.z, v.x, v.z);
        if (d <= bestD) {
          bestD = d;
          lockedBikeNear = { vehicle: v, dist: d };
        }
      }
    }

    let promptText: string | null = null;
    if (bikeTheft && theftBike) {
      promptText = `Picking lock on ${theftBike.name}… ${Math.round(theftProgress01(bikeTheft) * 100)}% — stay close`;
    } else if (lockedBikeNear) {
      promptText = `Steal ${lockedBikeNear.vehicle.name} (locked) — pick lock (${stealDurationSec(lockpickTier)}s)`;
    } else if (outdoorMissionPrompt) {
      promptText = outdoorMissionPrompt;
    } else if (nearbyOutdoorGiver) {
      const doneTag = missions.completedIds.has(nearbyOutdoorGiver.id) ? ' (Replay)' : '';
      const activeTag = missions.active?.def.id === nearbyOutdoorGiver.id ? ' [In Progress]' : '';
      promptText = `Talk to ${nearbyOutdoorGiver.giver.name} (${nearbyOutdoorGiver.giver.role}) — ${nearbyOutdoorGiver.title}${doneTag}${activeTag}`;
    } else if (nearbyResprayBay) {
      if (worldActivities.isResprayServiceActive(nearbyResprayBay.id)) {
        promptText = `${nearbyResprayBay.name} — Respray in progress, door sealed…`;
      } else if (
        activeVehicle &&
        worldActivities.isVehicleFullyInsideResprayBay(nearbyResprayBay, activeVehicle.x, activeVehicle.z)
      ) {
        promptText = `${nearbyResprayBay.name} — Respray, Repair & Clear Heat ($${nearbyResprayBay.cost})`;
      } else {
        promptText = `${nearbyResprayBay.name} — drive fully into the bay (door closes behind you)`;
      }
    } else if (nearbyStation) {
      if (nearbyStation.kind === 'tools') {
        const next = nextLockpickTier(lockpickTier);
        promptText = next
          ? `Buy ${next.name} ($${next.price}) — ${lockpickTierAt(lockpickTier).name} → steal in ${next.stealSec}s`
          : `${lockpickTierAt(lockpickTier).name} — top-tier lockpicks owned`;
      } else {
        promptText = nearbyStation.prompt;
      }
    } else if (nearbyEntrance) {
      const indoorQuest = missions.active
        ? null
        : nearbyEntrance.npcs
            .map((n) => missions.findMissionByIndoorNpc(n.id))
            .find((m): m is MissionDef => m !== null && !missions.completedIds.has(m.id));
      promptText = arenaBarred
        ? `Barred for the day. Pay the door $${GO_IN_AGAIN} to look the other way`
        : indoorQuest
        ? `Enter ${nearbyEntrance.name} — [!] ${indoorQuest.giver.name} (${indoorQuest.title})`
        : byStageDoor ? `Enter ${nearbyEntrance.name} by the stage door` : `Enter ${nearbyEntrance.name}`;
    } else if (nearbyTakedownLot >= 0) {
      promptText = estateSecurity[nearbyTakedownLot].resident === 'alerting'
        ? 'Take down the resident — NOW, before the panel!'
        : 'Take down the resident (silent)';
    } else if (nearbyAlarmNoteLot >= 0) {
      promptText = estateKnownCodes.has(nearbyAlarmNoteLot)
        ? 'Re-read the scribbled note'
        : 'Read the scribbled note';
    } else if (nearbyAlarmPanelLot >= 0) {
      const sec = estateSecurity[nearbyAlarmPanelLot];
      const countdown = sec.entryDelayLeftSec !== null ? ` (${Math.ceil(sec.entryDelayLeftSec)}s!)` : '';
      promptText = estateKnownCodes.has(nearbyAlarmPanelLot)
        ? `Disarm the alarm — enter the code${countdown}`
        : 'Alarm keypad — you need the code (find it written down in here!)';
    } else if (nearbyFence) {
      promptText = `Talk to ${nearbyFence.name} (${nearbyFence.role})`;
    } else if (nearbyEstateLoot) {
      promptText = `Steal ${nearbyEstateLoot.label} — $${nearbyEstateLoot.value.toLocaleString()} at Marlowe's`;
    } else if (nearbyEstateDoor) {
      const doorOpen = openEstateDoorIds.has(nearbyEstateDoor.id);
      const kindLabel = nearbyEstateDoor.kind === 'front' ? 'Front Door' : nearbyEstateDoor.kind === 'back' ? 'Back Door' : 'Garage Door';
      promptText = `${doorOpen ? 'Close' : 'Open'} ${kindLabel} — ${ESTATE_HOUSES[nearbyEstateDoor.lotIndex].address}`;
    } else if (!activeVehicle && preferCruiser && nearbyCruiser) {
      promptText = `Take SCPD Cruiser`;
    } else if (!activeVehicle && preferTraffic && usableTraffic) {
      promptText = `Take ${getModelDisplayName(usableTraffic.car.modelKind)}`;
    } else if (!activeVehicle && nearbyCar) {
      promptText = nearbyCar.vehicle.wrecked
        ? nearbyCar.vehicle.inJunkyard
          ? `Reclaim ${nearbyCar.vehicle.name} (${cash >= 150 ? '$150' : 'Free'}) — rig it running, then limp to a garage`
          : nearbyCar.vehicle.junker
            ? `${nearbyCar.vehicle.name} is a junker — no roadside fix (tow truck will haul it to Everglade Junkyard)`
            : `Repair ${nearbyCar.vehicle.name} (${cash >= 100 ? '$100' : 'Free'})`
        : nearbyCar.vehicle.locked
          ? `Steal ${nearbyCar.vehicle.name} (locked) — pick lock (${stealDurationSec(lockpickTier)}s)`
          : nearbyCar.vehicle.style === 'bicycle'
            ? `Ride ${nearbyCar.vehicle.name}`
            : `Enter ${nearbyCar.vehicle.name}`;
    } else if (
      activeVehicle &&
      Math.abs(activeVehicle.speed) < (activeVehicle.style === 'bicycle' ? 1.2 : 3.5)
    ) {
      promptText =
        activeVehicle.style === 'bicycle'
          ? `Dismount ${activeVehicle.name}`
          : `Exit ${activeVehicle.name} (On Foot)`;
    }

    if (snap.interactPressed && !interactConsumed && player.koTimer <= 0) {
      if (lockedBikeNear && !bikeTheft) {
        interactConsumed = true;
        bikeTheft = startTheft(lockedBikeNear.vehicle.id, lockpickTier);
      } else if (outdoorMissionPrompt) {
        interactConsumed = true;
        const speedMph = activeVehicle ? speedToMph(activeVehicle.speed) : 0;
        const mEv = missions.update(0, player.x, player.z, player.vehicleId, {
          activeInteriorId: null,
          interactPressed: true,
          speedMph,
          heatLevel: pursuit.heatLevel,
          playerY: player.y,
        });
        handleMissionEvent(mEv, player.x, player.z);
      } else if (nearbyOutdoorGiver) {
        interactConsumed = true;
        openOutdoorGiverDialogue(nearbyOutdoorGiver);
      } else if (nearbyResprayBay && activeVehicle) {
        interactConsumed = true;
        if (worldActivities.isResprayServiceActive(nearbyResprayBay.id)) {
          // Service already running behind the sealed door; wait for the reopen.
        } else if (!worldActivities.isVehicleFullyInsideResprayBay(nearbyResprayBay, activeVehicle.x, activeVehicle.z)) {
          hud.showToast('Pull fully into the bay — the door seals shut, then press E for the respray.', 'info');
        } else if (cash < nearbyResprayBay.cost) {
          sound.playChime('fail');
          hud.showToast(`${nearbyResprayBay.name} requires $${nearbyResprayBay.cost} for Respray & Heat Clear.`, 'warn');
          worldActivities.holdResprayDoorOpen(nearbyResprayBay.id);
        } else {
          cash -= nearbyResprayBay.cost;
          resprayPending = { bayId: nearbyResprayBay.id, vehicleId: activeVehicle.id };
          worldActivities.startResprayService(nearbyResprayBay.id);
          sound.playChime('paint');
          hud.showToast(`${nearbyResprayBay.name}: door sealing — respray & repair underway…`, 'info');
          persistNow(false);
        }
      } else if (nearbyStation) {
        interactConsumed = true;
        if (nearbyStation.kind === 'tools') {
          const buy = purchaseLockpick(cash, lockpickTier);
          if (buy.ok) {
            cash -= buy.cost;
            lockpickTier = buy.tier;
            sound.playChime('complete');
            persistNow(false);
          } else {
            sound.playChime('fail');
          }
          hud.showToast(buy.message, buy.ok ? 'success' : 'warn');
        } else {
        const ev = worldActivities.interactStation(nearbyStation, cash);
        if (ev.costCash) cash -= ev.costCash;
        if (ev.rewardCash) cash += ev.rewardCash;
        if (ev.sprintBoostSec) sprintBoostTimer = Math.max(sprintBoostTimer, ev.sprintBoostSec);
        if (ev.teleportTo) {
          player.x = ev.teleportTo.x;
          player.z = ev.teleportTo.z;
          player.y = getGroundHeight(ev.teleportTo.x, ev.teleportTo.z);
          player.yaw = ev.teleportTo.yaw;
          cameraCtrl.yaw = ev.teleportTo.yaw;
          cameraCtrl.snap();
        }
        sound.playChime(ev.rewardCash || ev.costCash ? 'complete' : 'checkpoint');
        hud.showToast(ev.message, ev.rewardCash || ev.costCash ? 'success' : 'info');
        persistNow(false);
        }
      } else if (nearbyTakedownLot >= 0) {
        interactConsumed = true;
        const sec = estateSecurity[nearbyTakedownLot];
        if (tryEstateTakedown(sec)) {
          estateResidents.setMode(nearbyTakedownLot, 'downed');
          sound.playImpact('body', 0.35);
          hud.showToast(
            `Resident down at ${ESTATE_HOUSES[nearbyTakedownLot].address} — quiet… but they'll wake in about two minutes.`,
            'success',
          );
        }
      } else if (nearbyAlarmNoteLot >= 0) {
        interactConsumed = true;
        const firstFind = !estateKnownCodes.has(nearbyAlarmNoteLot);
        estateKnownCodes.add(nearbyAlarmNoteLot);
        sound.playChime('checkpoint');
        hud.showToast(
          estateAlarmNoteText(nearbyAlarmNoteLot) +
            (firstFind ? ' Code memorized — the foyer keypad will take it.' : ''),
          'success',
        );
        persistNow(false);
      } else if (nearbyAlarmPanelLot >= 0) {
        interactConsumed = true;
        const sec = estateSecurity[nearbyAlarmPanelLot];
        if (!estateKnownCodes.has(nearbyAlarmPanelLot)) {
          sound.playChime('fail');
          const gags = [
            'The keypad beeps angrily: ENTER CODE. You do not know it. The owners wrote it down SOMEWHERE in this house…',
            'KEYPAD: "INVALID". The code is written down in here somewhere — go exploring, quietly.',
            'The keypad flashes CODE REQUIRED. Somewhere in this house, a sticky note is living its best life.',
          ];
          hud.showToast(gags[nearbyAlarmPanelLot % gags.length], 'warn');
        } else if (tryEstateDisarm(sec, true)) {
          cityHandles.setEstateAlarmState(nearbyAlarmPanelLot, 'disabled');
          sound.playChime('complete');
          hud.showToast(
            `*beep-beep* Alarm disarmed at ${ESTATE_HOUSES[nearbyAlarmPanelLot].address}. Sleep tight, Palmetto.`,
            'success',
          );
          persistNow(false);
        }
      } else if (nearbyFence) {
        interactConsumed = true;
        openFenceDialogue();
      } else if (nearbyEstateLoot) {
        interactConsumed = true;
        stealEstateItem(nearbyEstateLoot);
      } else if (nearbyEstateDoor) {
        interactConsumed = true;
        const open = toggleEstateDoor(nearbyEstateDoor);
        hud.showToast(`${nearbyEstateDoor.label} ${open ? 'opened' : 'closed'}`, 'info');
      } else if (nearbyEntrance && arenaBarred && cash < GO_IN_AGAIN) {
        interactConsumed = true;
        sound.playChime('fail');
        hud.showToast('Security: "Not today. Come back tomorrow."', 'warn');
      } else if (nearbyEntrance && interiorTransitionCooldown <= 0) {
        if (arenaBarred) { cash -= GO_IN_AGAIN; arenaLaw.barredDay = null; }
        // Stepping inside Key Sol Villa Safehouse or Biscayne Coastal Medical drops active City Heat!
        if (nearbyEntrance.id === PRECINCT_ID) {
          // No hiding in a police station; the front desk deals with warrants.
        } else if (nearbyEntrance.id === 'keysol-safehouse' && pursuit.heatLevel > 0) {
          pursuit.clearHeat();
          hud.showToast('Laid low inside Key Sol Villa Safehouse — City Heat cleared!', 'success');
        } else if (nearbyEntrance.id === 'biscayne-med' && pursuit.heatLevel > 0) {
          pursuit.onHospitalRelease(nearbyEntrance.entranceX, nearbyEntrance.entranceZ);
          hud.showToast('Entered Biscayne Coastal Medical — Police pursuit called off!', 'success');
        } else if (pursuit.heatLevel > 0) {
          if (pursuit.phase === 'searching') {
            hud.showToast('Slipped indoors unseen — staying hidden while police search!', 'info');
          } else {
            hud.showToast('SCPD saw you enter — stay hidden inside until they lose the trail!', 'warn');
          }
        }
        // Step inside the building interior (keep the live outdoor 3D world visible outside the windows!)
        interiorTransitionCooldown = 0.4;
        activeInterior = nearbyEntrance;
        setOutdoorVisible(true);
        sky.setIndoors(true);
        cityHandles.setActiveInteriorBuilding(nearbyEntrance.id);
        interiorSystem.setActiveInterior(nearbyEntrance.id);
        player.vehicleId = null;
        const inside = byStageDoor ? { x: byStageDoor.x, z: byStageDoor.z, yaw: byStageDoor.yaw } : { x: nearbyEntrance.spawnX, z: nearbyEntrance.spawnZ, yaw: nearbyEntrance.spawnYaw };
        player.x = inside.x;
        player.y = INTERIOR_ORIGIN_Y;
        player.z = inside.z;
        player.yaw = inside.yaw;
        player.vx = 0;
        player.vy = 0;
        player.vz = 0;
        player.speed = 0;
        player.grounded = true;
        player.ragdollMode = 'normal';
        player.ragdollTimer = 0;
        player.fallPitch = 0;
        player.fallRoll = 0;
        cameraCtrl.yaw = inside.yaw;
        cameraCtrl.snap();
        camera.far = DRAW_DISTANCE_PROFILES[graphicsSettings.drawDistance].cameraFar;
        camera.updateProjectionMatrix();
        sound.playDoorLatch('room');
        hud.showDistrictBanner(nearbyEntrance.name);
        const elevHint =
          nearbyEntrance.elevators && nearbyEntrance.elevators.length > 1
            ? ` — ${nearbyEntrance.elevators.length} floors connected by brass elevator!`
            : ` — explore all ${nearbyEntrance.rooms.length} rooms & talk to locals with [E]!`;
        hud.showToast(`Entered ${nearbyEntrance.name}${elevHint}`, 'success');

        // Render the newly entered interior immediately and return so outdoor stepPlayerOnFoot
        // NEVER runs on this frame and pulls player.y upward from INTERIOR_ORIGIN_Y!
        if (nearbyEntrance.id === ARENA_ID) { arenaLaw.reset(); arenaShow.update(0); if (arenaShow.phase() !== 'closed') hud.showToast(`Tonight at the arena: ${arenaShow.event!.title}. ${arenaCrew() || arenaLaw.hasTicket(arenaShow.day) ? 'You are on the list.' : 'Tickets at the box office on the left.'}`, 'info'); }
        if (nearbyEntrance.id === PRECINCT_ID) handleLawEvents(precinctLaw.enter(pursuit.heatLevel));
        drawVenueNow(nearbyEntrance, dt);
        return;
      } else if (activeVehicle) {
        const exitSpeedLimit = activeVehicle.style === 'bicycle' ? 1.2 : 10;
        if (Math.abs(activeVehicle.speed) < exitSpeedLimit) {
          const exitPos = computeSafeExitPosition(activeVehicle, blueprint.colliders);
          player.vehicleId = null;
          player.x = exitPos.x;
          player.y = exitPos.y;
          player.z = exitPos.z;
          player.yaw = activeVehicle.yaw;
          player.vx = 0;
          player.vy = 0;
          player.vz = 0;
          player.speed = 0;
          player.ragdollMode = 'normal';
          player.ragdollTimer = 0;
          player.fallPitch = 0;
          player.fallRoll = 0;
          activeVehicle.vx *= 0.2;
          activeVehicle.vz *= 0.2;
          activeVehicle = null;
          sound.playDoorLatch('car');
          persistNow(false);
        } else {
          hud.showToast('Slow down to exit the vehicle!', 'warn');
        }
      } else if (preferCruiser && nearbyCruiser && !player.rapierControlled) {
        // Commandeer the driverless SCPD cruiser into a full drivable VehicleState!
        const sc = nearbyCruiser.cruiser;
        const cruiserId = `stolen-cruiser-${++commandeeredCounter}`;
        const cfg = createVehicleConfigForModel(
          cruiserId,
          sc.modelKind,
          sc.x,
          sc.z,
          sc.yaw,
          'SCPD Cruiser',
        );
        const promoted = createVehicleState(cfg);
        promoted.y = sc.y;
        promoted.speed = 0;
        const meshHandle = createVehicleMesh(promoted, scene, sc.modelKind === 'suv' ? 'suv' : 'interceptor');
        const curDrawProf = DRAW_DISTANCE_PROFILES[graphicsSettings.drawDistance];
        meshHandle.applyGraphicsOptions({
          renderDist: curDrawProf.vehicleRenderDist,
          shadows: graphicsSettings.shadows,
          reflections: graphicsSettings.reflections,
          particlesAndSkids: graphicsSettings.particlesAndSkids,
        });
        pursuit.takeCruiser(sc);
        vehicles.push(promoted);
        vehicleMeshes.set(promoted.id, meshHandle);
        player.vehicleId = promoted.id;
        player.x = promoted.x;
        player.y = promoted.y;
        player.z = promoted.z;
        player.yaw = promoted.yaw;
        activeVehicle = promoted;
        sound.playDoorLatch('car');
        hud.showToast('You commandeered an SCPD cruiser — drive!', 'info');
        reportLawOffense('car-theft');
        persistNow(false);
      } else if (preferTraffic && usableTraffic && !player.rapierControlled) {
        // Commandeer any roaming AI traffic car seamlessly into a full drivable VehicleState!
        const tc = usableTraffic.car;
        const newId = `street-car-${++commandeeredCounter}`;
        const cfg = createVehicleConfigForModel(
          newId,
          tc.modelKind,
          tc.x,
          tc.z,
          tc.yaw,
          undefined,
          tc.color,
        );
        const promoted = createVehicleState(cfg);
        promoted.y = tc.y;
        promoted.vx = tc.vx * 0.35;
        promoted.vz = tc.vz * 0.35;
        promoted.speed = tc.speed * 0.35;
        promoted.pitchTilt = tc.pitchTilt;
        promoted.rollTilt = tc.rollTilt;
        if (tc.maxHp > 0 && tc.hp < tc.maxHp) {
          promoted.hp = Math.max(25, (tc.hp / tc.maxHp) * promoted.maxHp);
        }

        const meshHandle = createVehicleMesh(promoted, scene);
        const curDrawProf = DRAW_DISTANCE_PROFILES[graphicsSettings.drawDistance];
        meshHandle.applyGraphicsOptions({
          renderDist: curDrawProf.vehicleRenderDist,
          shadows: graphicsSettings.shadows,
          reflections: graphicsSettings.reflections,
          particlesAndSkids: graphicsSettings.particlesAndSkids,
        });
        vehicles.push(promoted);
        vehicleMeshes.set(promoted.id, meshHandle);

        // Relocate the AI traffic slot to a distant road so street traffic stays lively
        relocateTrafficCarAway(tc, blueprint.trafficNodes, player.x, player.z);

        // Keep at most 12 dynamically commandeered street cars alive so memory/draws stay bounded
        const baseFleetCount =
          DEFAULT_VEHICLES.length + vipLotConfigs.length + tractorConfigs.length + bikeConfigs.length;
        if (vehicles.length > baseFleetCount + 12) {
          const evictIdx = vehicles.findIndex(
            (v, idx) => idx >= baseFleetCount && v.id !== promoted.id && distXZ(v.x, v.z, player.x, player.z) > 60,
          );
          if (evictIdx >= 0) {
            const [oldV] = vehicles.splice(evictIdx, 1);
            vehicleMeshes.get(oldV.id)?.dispose();
            vehicleMeshes.delete(oldV.id);
          }
        }

        player.vehicleId = promoted.id;
        player.x = promoted.x;
        player.y = promoted.y;
        player.z = promoted.z;
        player.yaw = promoted.yaw;
        activeVehicle = promoted;
        sound.playDoorLatch('car');
        hud.showToast(`Took ${promoted.name}!`, 'info');
        reportLawOffense('car-theft');
        persistNow(false);
      } else if (nearbyCar && nearbyCar.vehicle.wrecked) {
        interactConsumed = true;
        if (nearbyCar.vehicle.inJunkyard) {
          // Junkyard reclaim: rigged running at 22% HP — full renewal only at a respray garage.
          const reclaimFee = cash >= 150 ? 150 : 0;
          cash -= reclaimFee;
          nearbyCar.vehicle.hp = Math.max(10, Math.round(nearbyCar.vehicle.maxHp * 0.22));
          nearbyCar.vehicle.wrecked = false;
          nearbyCar.vehicle.junker = true;
          nearbyCar.vehicle.vx = 0;
          nearbyCar.vehicle.vz = 0;
          nearbyCar.vehicle.speed = 0;
          sound.playChime('paint');
          hud.showToast(
            `Reclaimed ${nearbyCar.vehicle.name} — it runs rough. Limp it to any orange respray garage for a full repair & fresh paint.`,
            'success',
          );
          persistNow(false);
        } else if (nearbyCar.vehicle.junker) {
          hud.showToast(
            `No roadside fix for a junker — the Everglade tow truck will haul ${nearbyCar.vehicle.name} back to the yard.`,
            'warn',
          );
        } else {
          const repairCost = cash >= 100 ? 100 : 0;
          cash -= repairCost;
          nearbyCar.vehicle.hp = nearbyCar.vehicle.maxHp;
          nearbyCar.vehicle.wrecked = false;
          nearbyCar.vehicle.vx = 0;
          nearbyCar.vehicle.vz = 0;
          nearbyCar.vehicle.speed = 0;
          sound.playChime('paint');
          hud.showToast(
            repairCost > 0
              ? `Repaired ${nearbyCar.vehicle.name} (-$${repairCost})`
              : `Repaired ${nearbyCar.vehicle.name}`,
            'success',
          );
          persistNow(false);
        }
      } else if (nearbyCar && !player.rapierControlled) {
        if (nearbyCar.vehicle.locked) {
          // Rack-locked bike: start the lockpick channel instead of mounting.
          bikeTheft = startTheft(nearbyCar.vehicle.id, lockpickTier);
          interactConsumed = true;
        } else {
          player.vehicleId = nearbyCar.vehicle.id;
          player.x = nearbyCar.vehicle.x;
          player.y = nearbyCar.vehicle.y;
          player.z = nearbyCar.vehicle.z;
          player.yaw = nearbyCar.vehicle.yaw;
          activeVehicle = nearbyCar.vehicle;
          sound.playDoorLatch('car');
          if (nearbyCar.vehicle.junker && nearbyCar.vehicle.hp < nearbyCar.vehicle.maxHp * 0.6) {
            hud.showToast(
              `Junker ${nearbyCar.vehicle.name} — baby it to an orange respray garage for a full repair & fresh paint.`,
              'info',
            );
          }
          persistNow(false);
        }
      }
    }

    // 1. Step all player vehicles (active driven car + any rammed/coasting/spinning parked cars!)
    for (const v of vehicles) {
      if (activeVehicle && v.id === activeVehicle.id) {
        stepVehiclePhysics(
          v,
          {
            // Sprint key = stand on the pedals: harder effort on a bicycle.
            throttle:
              v.style === 'bicycle' && snap.sprint ? snap.forward * 1.4 : snap.forward,
            steer: snap.right,
            handbrake: snap.handbrakeOrJump,
          },
          dt,
          blueprint.colliders,
          blueprint.propObbs,
        );
      } else if (towSystem.isCarryingVehicle(v.id)) {
        // Riding the tow flatbed: the tow system owns this transform until unload.
        v.lastCollisionImpact = 0;
      } else if (
        Math.abs(v.vx) > 0.05 ||
        Math.abs(v.vz) > 0.05 ||
        Math.abs(v.yawRate) > 0.04 ||
        !v.grounded ||
        Math.abs(v.suspOffset) > 0.004 ||
        Math.abs(v.suspVel) > 0.01 ||
        Math.abs(v.pitchVel) > 0.01 ||
        Math.abs(v.rollVel) > 0.01
      ) {
        // Unoccupied rammed car skids & coasts naturally to a stop instead of freezing rigidly
        stepVehiclePhysics(
          v,
          { throttle: 0, steer: 0, handbrake: false },
          dt,
          blueprint.colliders,
          blueprint.propObbs,
        );
      } else {
        v.lastCollisionImpact = 0;
      }
    }

    // 2. Resolve exact SAT rigid-body collisions between ALL fleet vehicles & active AI traffic cars FIRST!
    resolveVehiclePairCollisions(vehicles);
    if (activeTrafficCount > 0) {
      stepTraffic(
        trafficCars,
        blueprint.trafficNodes,
        vehicles,
        dt,
        blueprint.colliders,
        blueprint.propObbs,
        player.x,
        player.z,
        pedestrians,
        {
          elapsed,
          signals: trafficSignals,
          laneGraph,
          playerPos: activeVehicle ? null : { x: player.x, z: player.z, onFoot: true },
          activeCount: activeTrafficCount,
          activePedCount,
        },
      );
    }
    // City tow truck steps after traffic so carried wrecks land on the flatbed last.
    runTowStep(dt, player.vehicleId, player.x, player.z);

    // 3. Now step player (using up-to-date car positions so traffic can NEVER move onto/through the player!)
    const outdoorSwingEvents: CombatEvent[] = [];
    const activePoliceCruisers = pursuit.fillActiveCruisers([]);

    if (activeVehicle) {
      player.x = activeVehicle.x;
      player.y = activeVehicle.y;
      player.z = activeVehicle.z;
      player.yaw = activeVehicle.yaw;
      player.speed = Math.abs(activeVehicle.speed);
    } else {
      stepPlayerOnFoot(
        player,
        {
          forward: snap.forward,
          right: snap.right,
          sprint: snap.sprint || sprintBoostTimer > 0,
          jump: snap.handbrakeOrJump,
          cameraYaw: cameraCtrl.yaw,
        },
        dt,
        blueprint.colliders,
        vehicles,
        trafficCars,
        pedestrians,
        blueprint.propObbs,
        activeTrafficCount,
        activePedCount,
        activePoliceCruisers,
      );
      if ((snap.punchPressed || snap.heavyAttackPressed) && player.koTimer <= 0) {
        const attacked = startPlayerAttack(
          player,
          snap.heavyAttackPressed,
          {
            pedestrians,
            activePedCount,
            cameraYaw: cameraCtrl.yaw,
          },
          outdoorSwingEvents,
        );
        if (attacked) {
          const heavyHit = snap.heavyAttackPressed || player.attackKind === 'hook';
          const offHit = pursuit.strikePoliceOfficer(
            player.x,
            player.z,
            player.yaw,
            heavyHit ? 2.6 : 2.3,
            heavyHit,
          );
          if (offHit) {
            sound.playMeleeHit(offHit.knockout);
            cameraCtrl.addImpactShake(offHit.knockout ? 0.28 : 0.14);
            hud.showCombatCombo(offHit.knockout ? 'OFFICER KNOCKED DOWN!' : 'OFFICER STRUCK!');
            reportLawOffense('assault-officer');
          }
        }
      }
    }

    // Collect live panic/flee danger pulses (crashes, honking car horn, explosions, struck pedestrians) for nearby crowd reactions!
    const dangerPulses: Array<{ x: number; z: number; radius: number }> = [];
    if (activeVehicle && snap.horn) {
      dangerPulses.push({ x: activeVehicle.x, z: activeVehicle.z, radius: 14 });
    }
    for (let vIdx = 0; vIdx < vehicles.length; vIdx++) {
      if (vehicles[vIdx].lastCollisionImpact > 4.0) {
        dangerPulses.push({ x: vehicles[vIdx].x, z: vehicles[vIdx].z, radius: 22 });
      }
    }
    for (let tIdx = 0; tIdx < activeTrafficCount; tIdx++) {
      if (trafficCars[tIdx].lastImpactSpeed > 4.2) {
        dangerPulses.push({ x: trafficCars[tIdx].x, z: trafficCars[tIdx].z, radius: 20 });
      }
    }

    const combatEvents = stepCombatSystem(dt, {
      player,
      blockHeld: snap.blockHeld,
      vehicles,
      activeVehicle,
      trafficCars,
      activeTrafficCount,
      pedestrians,
      activePedCount,
      boats: coastalBoats,
      propRegistry,
      dangerPulses,
    });
    if (outdoorSwingEvents.length > 0 || combatEvents.length > 0) {
      handleCombatEvents([...outdoorSwingEvents, ...combatEvents], null);
    }
    if (activeVehicle && activeVehicle.wrecked) {
      const exitPos = computeSafeExitPosition(activeVehicle, blueprint.colliders);
      const wreckedBike = activeVehicle.style === 'bicycle';
      const fallSpeed = Math.abs(activeVehicle.speed);
      player.vehicleId = null;
      player.x = exitPos.x;
      player.y = exitPos.y;
      player.z = exitPos.z;
      player.yaw = activeVehicle.yaw;
      if (wreckedBike) {
        // Rider goes over with the frame: thrown to the fall side with the
        // bike's momentum, tumbling briefly before getting up.
        const rightX = Math.cos(activeVehicle.yaw);
        const rightZ = Math.sin(activeVehicle.yaw);
        const fwdX = Math.sin(activeVehicle.yaw);
        const fwdZ = -Math.cos(activeVehicle.yaw);
        const side = activeVehicle.bikeStandSide >= 0 ? 1 : -1;
        const throwSpeed = 2.2 + fallSpeed * 0.35;
        player.vx = rightX * side * throwSpeed + fwdX * activeVehicle.speed * 0.3;
        player.vz = rightZ * side * throwSpeed + fwdZ * activeVehicle.speed * 0.3;
        player.vy = Math.max(player.vy, 1.6);
        player.koTimer = Math.max(player.koTimer, 1.1);
      } else {
        player.vx = 0;
        player.vz = 0;
      }
      activeVehicle = null;
    }

    if (activePedCount > 0) {
      for (let pIdx = 0; pIdx < activePedCount; pIdx++) {
        const ped = pedestrians[pIdx];
        if (ped.ragdollMode === 'airborne' && ped.vy > 1.5) {
          dangerPulses.push({ x: ped.x, z: ped.z, radius: 16 });
        }
      }

      stepPedestrians(
        pedestrians,
        vehicles,
        dt,
        trafficCars,
        blueprint.colliders,
        player.x,
        player.z,
        blueprint.propObbs,
        {
          elapsed,
          signals: trafficSignals,
          sidewalkGraph,
          dangerPulses,
          activeCount: activePedCount,
          activeTrafficCount,
          policeCruisers: activePoliceCruisers,
          playerTarget: {
            x: player.x,
            z: player.z,
            onFoot: activeVehicle === null,
            alive: player.hp > 0 && player.koTimer <= 0,
          },
        },
      );
    }

    // Fetch & step Rapier3D articulated ragdolls ONLY when enabled AND active/pending (zero idle WASM overhead!)
    let needsRagdollWorld = player.pendingRagdollImpact !== null;
    if (!needsRagdollWorld && activePedCount > 0) {
      for (let i = 0; i < activePedCount; i++) {
        if (pedestrians[i].pendingRagdollImpact !== null) {
          needsRagdollWorld = true;
          break;
        }
      }
    }
    if (!graphicsSettings.rapierRagdolls) {
      // Lightweight kinematic fallback mode: clear pending Rapier triggers so built-in kinematic tumble runs directly
      player.pendingRagdollImpact = null;
      for (let i = 0; i < activePedCount; i++) {
        pedestrians[i].pendingRagdollImpact = null;
      }
    } else if (!ragdollWorld && needsRagdollWorld) {
      void ensureRagdollWorld();
    }

    // Step real Rapier3D WASM 11-limb articulated ragdolls & 3-stage physical get-ups only when needed!
    if (ragdollWorld && (ragdollWorld.hasActiveRagdolls() || (graphicsSettings.rapierRagdolls && needsRagdollWorld))) {
      ragdollWorld.syncVehicles(vehicles, trafficCars, player.x, player.z, activePoliceCruisers);

      // Spawn player Rapier3D ragdoll if knocked by oncoming traffic while on foot
      if (graphicsSettings.rapierRagdolls && player.vehicleId === null && player.pendingRagdollImpact) {
        const pImpact = player.pendingRagdollImpact;
        player.pendingRagdollImpact = null;
        const pAvatar = playerMesh.getAvatarRoot();
        if (pAvatar) {
          playerMesh.root.visible = true;
          playerMesh.root.position.set(player.x, player.y, player.z);
          playerMesh.root.rotation.set(0, -player.yaw, 0);
          playerMesh.root.updateMatrixWorld(true);
          if (
            ragdollWorld.spawnRagdoll(
              'player',
              playerMesh.root,
              pAvatar,
              pImpact,
              true,
              player.koTimer > 0 || player.hp <= 0,
            )
          ) {
            player.rapierControlled = true;
            player.fallPitch = 0;
            player.fallRoll = 0;
          }
        }
      }

      if (graphicsSettings.rapierRagdolls) {
        pedestrianMeshes.spawnPendingRagdolls(pedestrians, ragdollWorld, player.x, player.z);
      }
      if (player.rapierControlled) {
        ragdollWorld.setStayDown('player', player.koTimer > 0 || player.hp <= 0);
      }
      ragdollWorld.step(dt);

      if (player.rapierControlled) {
        const pStatus = ragdollWorld.getStatus('player');
        if (pStatus) {
          player.x = pStatus.x;
          player.y = pStatus.y;
          player.z = pStatus.z;
          player.yaw = pStatus.yaw;
          player.ragdollMode =
            pStatus.phase === 'ragdoll' ? 'airborne' : pStatus.phase === 'downed' ? 'downed' : 'recovering';
          player.grounded = pStatus.phase !== 'ragdoll';
        } else {
          player.rapierControlled = false;
          player.ragdollMode = 'normal';
          player.fallPitch = 0;
          player.fallRoll = 0;
          player.vx = 0;
          player.vz = 0;
          player.grounded = true;
        }
      }
    }

    // Trigger realistic crash audio, metallic impact sparks, and camera shake!
    if (graphicsSettings.particlesAndSkids) {
      for (const v of vehicles) {
        if (v.lastCollisionImpact > 3.8) {
          crashEffects.spawnSparks(
            v.lastImpactX,
            v.y,
            v.lastImpactZ,
            v.lastImpactNx,
            v.lastImpactNz,
            v.lastCollisionImpact,
          );
        }
      }
      for (let i = 0; i < activeTrafficCount; i++) {
        const tc = trafficCars[i];
        if (tc.lastImpactSpeed > 4.2) {
          crashEffects.spawnSparks(
            tc.lastImpactX,
            tc.y,
            tc.lastImpactZ,
            tc.lastImpactNx,
            tc.lastImpactNz,
            tc.lastImpactSpeed,
          );
        }
        if (
          (tc.wrecked || tc.hp <= tc.maxHp * 0.6) &&
          distXZ(tc.x, tc.z, player.x, player.z) < 70 &&
          Math.random() < dt * (tc.wrecked ? 8.5 : 3.5)
        ) {
          const fwd = forwardFromYaw(tc.yaw);
          crashEffects.spawnTrafficSmoke(
            tc.x + fwd.x * 1.65,
            tc.y + 0.9,
            tc.z + fwd.z * 1.65,
            tc.wrecked || tc.hp <= tc.maxHp * 0.28,
          );
        }
      }
    }
    crashEffects.update(dt);

    if (activeVehicle && activeVehicle.lastCollisionImpact > 2.2) {
      const norm = clamp(activeVehicle.lastCollisionImpact / 18, 0.22, 1.0);
      sound.playImpact('car', norm);
      cameraCtrl.addImpactShake(clamp(activeVehicle.lastCollisionImpact * 0.022, 0.06, 0.48));
    } else if (player.lastImpactKind !== 'none' && player.lastImpactSpeed > 1.5) {
      sound.playImpact(player.lastImpactKind, clamp(player.lastImpactSpeed / 14, 0.2, 1.0));
      if (player.lastImpactKind === 'body') {
        cameraCtrl.addImpactShake(0.28);
      }
    } else {
      for (const ped of pedestrians) {
        if (ped.lastImpactKind !== 'none' && ped.lastImpactSpeed > 2.0) {
          const dSq = (ped.x - player.x) * (ped.x - player.x) + (ped.z - player.z) * (ped.z - player.z);
          if (dSq < 35 * 35) {
            sound.playImpact(ped.lastImpactKind, clamp(ped.lastImpactSpeed / 16, 0.2, 1.0));
            break;
          }
        }
      }
    }

    const speedMph = activeVehicle ? speedToMph(activeVehicle.speed) : 0;
    const missionEvent = missions.update(dt, player.x, player.z, player.vehicleId, {
      activeInteriorId: null,
      interactPressed: false,
      speedMph,
      heatLevel: pursuit.heatLevel,
      playerY: player.y,
    });
    handleMissionEvent(missionEvent, player.x, player.z);

    // Update interactive world activities (Cash Stashes, Stunt Jump Ramps, Speed Traps)
    const activityEvent = worldActivities.update(dt, player.x, player.y, player.z, activeVehicle);
    if (activityEvent) {
      if (activityEvent.rewardCash) cash += activityEvent.rewardCash;
      sound.playChime(activityEvent.type === 'stash' || activityEvent.type === 'stunt' ? 'complete' : 'checkpoint');
      hud.showToast(activityEvent.message, 'success');
      persistNow(false);
    }

    // Resolve physical vehicle-vs-police-cruiser collisions & law-breaking traffic checks!
    if (activeVehicle) {
      const cruiserHit = pursuit.resolveVehicleCruiserCollision(activeVehicle);
      if (cruiserHit.hit && cruiserHit.impactSpeed > 3.2) {
        sound.playImpact('car', clamp(cruiserHit.impactSpeed / 16, 0.28, 1.0));
        cameraCtrl.addImpactShake(clamp(cruiserHit.impactSpeed * 0.022, 0.1, 0.42));
        // Only charge "ramming a cruiser" when the PLAYER drove into the cruiser
        // faster than it was moving — a police PIT/disable hit is their tactic, not
        // the suspect's offense.
        const cruiserSpeed = Math.abs(cruiserHit.cruiser?.speed ?? 0);
        if (Math.abs(activeVehicle.speed) > cruiserSpeed + 4) {
          reportLawOffense('ram-cruiser');
        }
      }
      if (activeVehicle.lastCollisionImpact > 11.5) {
        const reckless = pursuit.noteCivilianTrafficCrash(
          activeVehicle.lastCollisionImpact,
          blueprint.trafficNodes,
          player.x,
          player.z,
          blueprint.colliders,
        );
        if (reckless) {
          sound.playPoliceDispatch();
          sound.playPoliceVoice(
            reckless.dispatchEtaSec >= 50 ? 'dispatch_en_route_slow' : 'dispatch_en_route_fast',
          );
          hud.showToast(`WANTED ${'★'.repeat(reckless.heatLevel)} — ${reckless.chargeLabel}! ${reckless.dispatchLine}`, 'warn');
        }
      }
      // Felony Hit-and-Run detection if the driven vehicle just struck a pedestrian!
      if (Math.abs(activeVehicle.speed) > 4.5) {
        for (const ped of pedestrians) {
          if (ped.lastImpactKind === 'body' && ped.lastImpactSpeed > 4.5) {
            const dSq =
              (ped.x - activeVehicle.x) * (ped.x - activeVehicle.x) +
              (ped.z - activeVehicle.z) * (ped.z - activeVehicle.z);
            if (dSq < 5.5 * 5.5) {
              reportLawOffense('vehicular-assault');
              break;
            }
          }
        }
      }
    }

    // Update Sol Coast Metro Police patrols, foot officers, pursuit interceptors & arrest countdown!
    const pursuitEvent = pursuit.update(
      dt,
      player.x,
      player.z,
      blueprint.trafficNodes,
      blueprint.colliders,
      // Police on the street cannot see or grab somebody on an upper deck of the arena garage.
      inGarage(player.x, player.z) && garageLevel(player.y) > 0,
      {
        playerSpeedMps: activeVehicle ? Math.abs(activeVehicle.speed) : player.speed,
        inVehicle: activeVehicle !== null,
        playerSpeedMph: speedMph,
        playerDowned: player.koTimer > 0 || player.hp <= 0,
        playerVx: activeVehicle ? activeVehicle.vx : player.vx,
        playerVz: activeVehicle ? activeVehicle.vz : player.vz,
      },
    );

    // Metro Precinct yard gate: slides open for dispatching cruisers rolling out of the
    // secure lot (and courteously for the player's own vehicle approaching the gate).
    {
      const gateX = PRECINCT_YARD.gate.centerX;
      const gateZ = PRECINCT_YARD.gate.z;
      let gateOpen = false;
      for (const c of pursuit.cruisers) {
        if (!c.active) continue;
        const dx = c.x - gateX;
        const dz = c.z - gateZ;
        if (dx * dx + dz * dz < 55 * 55) {
          gateOpen = true;
          break;
        }
      }
      if (!gateOpen && activeVehicle) {
        const dx = activeVehicle.x - gateX;
        const dz = activeVehicle.z - gateZ;
        gateOpen = dx * dx + dz * dz < 20 * 20;
      }
      cityHandles.setPrecinctGateOpen(gateOpen);
    }

    // Post-pursuit solid hull pass: prevent moving police cruisers from overlapping a stationary
    // or running player, and keep cruisers from phasing through parked fleet vehicles!
    pursuit.fillActiveCruisers(activePoliceCruisers);
    if (!activeVehicle) {
      const hitCruiserPost = resolvePlayerAgainstCruisers(
        player,
        activePoliceCruisers,
        blueprint.colliders,
        blueprint.propObbs,
      );
      if (hitCruiserPost && player.lastImpactSpeed > 3.5) {
        sound.playImpact('body', clamp(player.lastImpactSpeed / 12, 0.35, 1.0));
        cameraCtrl.addImpactShake(clamp(player.lastImpactSpeed * 0.024, 0.12, 0.4));
      }
    } else {
      pursuit.resolveVehicleCruiserCollision(activeVehicle, false);
      player.x = activeVehicle.x;
      player.z = activeVehicle.z;
    }
    for (let vi = 0; vi < vehicles.length; vi++) {
      const v = vehicles[vi];
      if (activeVehicle && v.id === activeVehicle.id) continue;
      pursuit.resolveVehicleCruiserCollision(v, true);
    }
    if (pursuitEvent) {
      if (pursuitEvent.type === 'busted') {
        // The car is impounded outside the station and the player goes to a cell.
        const rx = pursuitEvent.releaseX ?? METRO_PRECINCT_RELEASE.x;
        const rz = pursuitEvent.releaseZ ?? METRO_PRECINCT_RELEASE.z;
        if (activeVehicle) {
          activeVehicle.x = rx + 10.5;
          activeVehicle.z = rz;
          activeVehicle.y = getGroundHeight(activeVehicle.x, activeVehicle.z);
          activeVehicle.vx = 0;
          activeVehicle.vz = 0;
          activeVehicle.speed = 0;
          activeVehicle = null;
        }
        player.vehicleId = null;
        bookIntoCell({
          fineCash: pursuitEvent.fineCash ?? 250,
          charges: pursuitEvent.charges ?? ['Breaking Sol Coast Law'],
          stars: pursuitEvent.stars ?? 1,
        });
        return;
      } else if (pursuitEvent.type === 'speeding-spotted' && pursuitEvent.message) {
        sound.playPoliceDispatch();
        sound.playPoliceVoice('dispatch_speeding');
        hud.showToast(pursuitEvent.message, 'warn');
      } else if (pursuitEvent.type === 'helicopter-deployed' && pursuitEvent.message) {
        sound.playPoliceDispatch();
        sound.playPoliceVoice('dispatch_heli_deploy', true);
        hud.showToast(pursuitEvent.message, 'warn');
      } else if (pursuitEvent.type === 'units-arrived' && pursuitEvent.message) {
        sound.playPoliceDispatch();
        sound.playPoliceVoice('dispatch_units_arrived');
        hud.showToast(pursuitEvent.message, 'warn');
      } else if (pursuitEvent.type === 'pulled-out') {
        // Officer at the window hauled the driver out: eject onto the street beside
        // the car (safe side), then the on-foot arrest takes over from here.
        if (activeVehicle) {
          const exitPos = computeSafeExitPosition(activeVehicle, blueprint.colliders);
          const carYaw = activeVehicle.yaw;
          activeVehicle.vx *= 0.15;
          activeVehicle.vz *= 0.15;
          activeVehicle.speed *= 0.15;
          player.vehicleId = null;
          player.x = exitPos.x;
          player.z = exitPos.z;
          player.y = exitPos.y;
          player.yaw = carYaw;
          player.vx = 0;
          player.vy = 0;
          player.vz = 0;
          player.speed = 0;
          player.ragdollMode = 'normal';
          player.ragdollTimer = 0;
          activeVehicle = null;
          wasActiveVehicleWrecked = false;
        }
        sound.playDoorLatch('car');
        hud.showToast(pursuitEvent.message ?? 'An officer pulled you out of your car!', 'warn');
      } else if ((pursuitEvent.type === 'evaded' || pursuitEvent.type === 'heat-dropped') && pursuitEvent.message) {
        sound.playChime('complete');
        sound.playPoliceVoice('dispatch_escaped', true);
        hud.showToast(pursuitEvent.message, 'success');
      } else if (pursuitEvent.type === 'lost-sight' && pursuitEvent.message) {
        sound.playChime('checkpoint');
        sound.playPoliceVoice('dispatch_lost_sight');
        hud.showToast(pursuitEvent.message, 'info');
      } else if (pursuitEvent.type === 'spotted' && pursuitEvent.message) {
        sound.playPoliceDispatch();
        sound.playPoliceVoice('dispatch_spotted');
        hud.showToast(pursuitEvent.message, 'warn');
      } else if (pursuitEvent.type === 'contact' && pursuitEvent.message) {
        sound.playImpact('car', 0.65);
        cameraCtrl.addImpactShake(0.24);
        hud.showToast(pursuitEvent.message, 'warn');
      }
    }

    // Street-officer verbal arrest shout when police first close in to detain the suspect!
    if (pursuit.isBeingArrested && !wasBeingArrested) {
      officerShoutToggle = !officerShoutToggle;
      sound.playPoliceVoice(officerShoutToggle ? 'officer_halt' : 'officer_stop', true);
    }
    wasBeingArrested = pursuit.isBeingArrested;

    const district = getDistrictAt(player.x, player.z);
    if (district.id !== lastDistrictId) {
      lastDistrictId = district.id;
      if (!discoveredDistricts.has(district.id)) {
        discoveredDistricts.add(district.id);
        cash += 250;
        sound.playChime('checkpoint');
        hud.showDistrictBanner(`DISCOVERED: ${district.name} (+$250)`);
        persistNow(false);
      } else {
        hud.showDistrictBanner(district.name);
      }
    }

    focusVec.set(player.x, player.y, player.z);
    const skyRes = sky.update(timeOfDayHours, elapsed, focusVec);
    lightLamps(skyRes.nightFactor);
    cityHandles.update(elapsed, player.x, player.z, player.y);

    for (const v of vehicles) {
      const occupied = activeVehicle !== null && activeVehicle.id === v.id;
      vehicleMeshes.get(v.id)?.syncFromState(v, skyRes.nightFactor, dt, occupied, player.x, player.z);
    }
    activeHeadlights.sync(activeVehicle, skyRes.nightFactor);
    const activeBodyGroup = activeVehicle ? (vehicleMeshes.get(activeVehicle.id)?.bodyGroup ?? null) : null;
    playerMesh.syncFromState(
      player,
      elapsed,
      dt,
      activeVehicle,
      activeBodyGroup,
      cameraCtrl.mode === 'hood' && activeVehicle?.style !== 'bicycle',
    );
    trafficMeshes.syncFromState(trafficCars, skyRes.nightFactor, player.x, player.z, elapsed);
    pedestrianMeshes.syncFromState(pedestrians, dt, player.x, player.z, ragdollWorld);
    boatMeshes.update(elapsed, dt, player.x, player.z);
    beaconRenderer.update(elapsed, missions, null);
    worldActivityVisuals.update(elapsed, worldActivities, player.x, player.z);
    pursuitRenderer.sync(pursuit, elapsed, dt, skyRes.nightFactor, player.x, player.z);
    if (pursuit.heatLevel > 0 && pursuit.phase !== 'dispatched' && pursuit.nearestChasingCruiser) {
      const nc = pursuit.nearestChasingCruiser;
      const sirenSp = computeSpatialPanGain(player.x, player.z, cameraCtrl.yaw, nc.x, nc.z, 135);
      const searchAtten = pursuit.phase === 'searching' ? 0.55 : 1.0;
      sound.updatePoliceSiren(true, elapsed, sirenSp.gain * searchAtten, sirenSp.pan, pursuit.heatLevel);
    } else {
      sound.updatePoliceSiren(false, elapsed, 0, 0, 0);
    }
    if (pursuit.helicopter.active) {
      const heli = pursuit.helicopter;
      const heliSp = computeSpatialPanGain(player.x, player.z, cameraCtrl.yaw, heli.x, heli.z, 220);
      sound.updateHelicopterRotor(true, Math.max(0.18, heliSp.gain), heliSp.pan);
    } else {
      sound.updateHelicopterRotor(false, 0, 0);
    }
    interiorSystem.update(elapsed, dt, null, player.x, player.z, player.y);

    cameraCtrl.update(camera, dt, player, activeVehicle);
    missionNpcRenderer.update(dt, elapsed, camera, player.x, player.z, missions, null, false);
    estateResidents.update(dt, elapsed, player.x, player.z, estateSecurity, null);
    if (player.z < -900 && player.z > -1420 && player.x > -560 && player.x < 160) {
      for (const sec of estateSecurity) {
        const lot = ESTATE_LOTS[sec.lotIndex];
        if (distXZ(player.x, player.z, lot.x, lot.z) > 48) continue;
        const lx = (player.x - lot.x) * lot.facing;
        const lz = (player.z - lot.z) * lot.facing;
        const main = ESTATE_VARIANT_BLOCKS[lot.variant][0];
        const playerInside =
          Math.abs(lx - main.x) <= main.w / 2 && Math.abs(lz - main.z) <= main.d / 2;
        const sees =
          sec.occupied &&
          (sec.resident === 'home' || sec.resident === 'suspicious' || sec.resident === 'alerting') &&
          estateResidents.seesPlayer(sec.lotIndex, player.x, player.z);
        const events = tickEstateSecurity(sec, dt, {
          playerInside: Boolean(playerInside),
          residentSeesPlayer: sees,
        });
        if (events.length > 0) applyEstateSecurityEvents(events);
        if (sec.resident === 'alerting' && estateResidents.consumePanelReached(sec.lotIndex)) {
          applyEstateSecurityEvents(residentReachedPanel(sec));
        }
      }
    }

    if (inspectOverride) {
      camera.position.set(inspectOverride.cx, inspectOverride.cy, inspectOverride.cz);
      camera.lookAt(inspectOverride.tx, inspectOverride.ty, inspectOverride.tz);
    }
    camera.updateMatrixWorld();
    if (inspectOverride || (activeVehicle && cameraCtrl.mode === 'hood')) peek.value.setScalar(0);
    else peek.value.set(player.x, player.y + 1.1, player.z).applyMatrix4(camera.matrixWorldInverse);

    if (activeVehicle && activeVehicle.style === 'bicycle') {
      // Bicycles have no engine: silence the drivetrain (cadence lives on the HUD).
      sound.updateDriving(false, 0, 0, 0, false);
      lastPlayerStepIdx = Math.floor(player.walkPhase / Math.PI);
      wasPlayerGrounded = true;
      prevPlayerVy = 0;
    } else if (activeVehicle) {
      const driftAmt = activeVehicle.drifting ? clamp(Math.abs(activeVehicle.lateralSpeed) / 10, 0.25, 1) : 0;
      if (activeVehicle.lastShiftKind !== 'none') {
        sound.playGearShift(activeVehicle.config.engineSound, activeVehicle.lastShiftKind);
      }
      sound.updateDriving(
        true,
        activeVehicle.rpm,
        snap.forward,
        driftAmt,
        snap.horn,
        activeVehicle.config.engineSound,
        activeVehicle.shiftTimer > 0,
        clamp(Math.abs(activeVehicle.speed) / activeVehicle.config.maxSpeed, 0, 1),
      );
      lastPlayerStepIdx = Math.floor(player.walkPhase / Math.PI);
      wasPlayerGrounded = true;
      prevPlayerVy = 0;
    } else {
      sound.updateDriving(false, 0, 0, 0, false);

      // Player outdoor footsteps & jump/land thuds (surface-aware: concrete, boardwalk wood, beach sand!)
      const surface = detectOutdoorFootstepSurface(player.x, player.z);
      const curStepIdx = Math.floor(player.walkPhase / Math.PI);
      if (player.grounded && !player.rapierControlled && player.speed > 0.35 && curStepIdx !== lastPlayerStepIdx) {
        sound.playFootstep(surface, 1.0, 0, player.sprinting, false);
      }
      lastPlayerStepIdx = curStepIdx;
      if (!player.rapierControlled) {
        if (wasPlayerGrounded && !player.grounded && player.vy > 2.0) {
          sound.playJump(surface);
        } else if (!wasPlayerGrounded && player.grounded) {
          sound.playLand(surface, clamp(-prevPlayerVy / 10, 0.3, 1.0));
        }
      }
      wasPlayerGrounded = player.grounded;
      prevPlayerVy = player.vy;

      // Spatialized stereo-panned footsteps for nearby strolling pedestrians (louder as they pass, fading away!)
      for (let i = 0; i < activePedCount; i++) {
        const ped = pedestrians[i];
        const pStep = Math.floor(ped.walkPhase / Math.PI);
        const prevStep = pedStepIndices.get(ped.id);
        pedStepIndices.set(ped.id, pStep);
        if (prevStep === undefined || prevStep === pStep || ped.ragdollMode !== 'normal' || ped.actualSpeed < 0.3) {
          continue;
        }
        const sp = computeSpatialPanGain(player.x, player.z, cameraCtrl.yaw, ped.x, ped.z, 15);
        if (sp.gain > 0.025) {
          const pedSurface = detectOutdoorFootstepSurface(ped.x, ped.z);
          sound.playFootstep(pedSurface, sp.gain * 0.56, sp.pan, false, true);
        }
      }
    }

    // Subtle continuous spatial ambience: passing AI traffic hum, coastal ocean surf & Club Neon entrance bass
    const clubDist = distXZ(player.x, player.z, -3.8, -62.0);
    const clubProx = clubDist < 26 ? clamp((26 - clubDist) / 22, 0, 1) * 0.32 : 0;
    sound.updateWorldAmbience({
      elapsed,
      inCar: activeVehicle !== null,
      inInteriorId: null,
      oceanProximity: computeOceanProximity(player.x, player.z),
      clubProximity: clubProx,
      nearestTraffic: findNearestPassingTrafficAudio(player.x, player.z, cameraCtrl.yaw),
    });

    autoSaveTimer += dt;
    if (autoSaveTimer >= 30) {
      autoSaveTimer = 0;
      persistDeferred(true);
    }

    hud.update({
      timeLabel: skyRes.timeLabel,
      district,
      cash,
      discoveredCount: discoveredDistricts.size,
      player,
      activeVehicle,
      vehicles,
      missions,
      promptText,
      heatLevel: pursuit.heatLevel,
      wantedCharge: pursuit.lastChargeLabel,
      wantedPhase: pursuit.phase,
      wantedEvading: pursuit.isEvading,
      wantedEvadePct: pursuit.getEvadeProgressNormalized(),
      wantedDispatchEtaSec: pursuit.dispatchEtaSec,
      wantedDispatchPct: pursuit.getDispatchProgressNormalized(),
      wantedHelicopterActive: pursuit.helicopter.active,
      wantedIndoorStakedOut: pursuit.indoorStakedOut,
      arrestProgress: pursuit.arrestProgress,
      collectedStashCount: worldActivities.collectedStashes.size,
      activeInteriorId: null,
      fps: currentFps,
      frameMs: currentFrameMs,
      drawCalls: lastDrawCalls,
      triangles: lastTriangles,
      renderWidth: renderer.domElement.width,
      renderHeight: renderer.domElement.height,
      effectiveScale: effectivePixelRatio,
      showPerfOverlay: graphicsSettings.showPerfOverlay,
      targetInfo: activeTargetInfo,
      duffleCount: duffle.carriedIds.length,
      dufflePayout: dufflePayout(duffle),
      alarmCountdownSec:
        estateSecurity.find((sec) => sec.entryDelayLeftSec !== null)?.entryDelayLeftSec ?? null,
    });
    touchControls.syncState({
      driving: Boolean(activeVehicle),
      indoors: false,
      modalOpen: false,
      interactPrompt: promptText,
      hasActiveMission: Boolean(missions.active),
      elevatorFloors: [],
    });
    minimap.render(
      blueprint,
      player,
      vehicles,
      trafficCars,
      missions,
      null,
      openDoorIds,
      ownedKeycards,
      worldActivities.collectedStashes,
      pursuit.cruisers,
      pursuit.patrolCruisers,
      pursuit.officers,
      activeTrafficCount,
      {
        heatLevel: pursuit.heatLevel,
        phase: pursuit.phase,
        hasLastKnown: pursuit.hasLastKnown,
        lastKnownX: pursuit.lastKnownX,
        lastKnownZ: pursuit.lastKnownZ,
        helicopter: pursuit.helicopter,
      },
      { x: towSystem.truck.x, z: towSystem.truck.z, active: towSystem.truck.mode !== 'idle' },
    );

    const speedNorm = activeVehicle
      ? clamp(Math.abs(activeVehicle.speed) / Math.max(1, activeVehicle.config.maxSpeed), 0, 1)
      : 0;
    renderFrame(skyRes.nightFactor, speedNorm);
    lastDrawCalls = renderer.info.render.calls;
    lastTriangles = renderer.info.render.triangles;
  };

  // Render the initial fully-loaded HD frame behind the loading screen so GPU shaders compile & textures upload
  // before the curtain lifts (zero black screen, zero procedural fallback pop-in!)
  advanceLoading('Compiling shaders & preparing first frame…', 0);
  const initVehicle = getActiveVehicle();
  focusVec.set(player.x, player.y, player.z);
  const initSky = sky.update(timeOfDayHours, 0, focusVec);
  lightLamps(initSky.nightFactor);
  cityHandles.update(0, player.x, player.z);
  for (const v of vehicles) {
    vehicleMeshes
      .get(v.id)
      ?.syncFromState(v, initSky.nightFactor, 0.016, initVehicle !== null && initVehicle.id === v.id, player.x, player.z);
  }
  activeHeadlights.sync(initVehicle, initSky.nightFactor);
  const initBodyGroup = initVehicle ? (vehicleMeshes.get(initVehicle.id)?.bodyGroup ?? null) : null;
  playerMesh.syncFromState(player, 0, 0.016, initVehicle, initBodyGroup, false);
  trafficMeshes.syncFromState(trafficCars, initSky.nightFactor, player.x, player.z);
  pedestrianMeshes.syncFromState(pedestrians, 0.016, player.x, player.z, ragdollWorld);
  boatMeshes.update(0, 0.016, player.x, player.z);
  beaconRenderer.update(0, missions);
  interiorSystem.update(0, 0.016, null, player.x, player.z);
  cameraCtrl.snap();
  cameraCtrl.update(camera, 0.016, player, initVehicle);
  // Rooms and streets after dark use more lights; preparing for them now avoids a stall at the first door and at dusk.
  // A thumbnail is enough: only the kind of picture matters, not its size.
  const thumbnail = graphicsSettings.postProcessing === 'off' ? null : new THREE.WebGLRenderTarget(64, 36, { type: THREE.HalfFloatType, samples: activeWebGLAntialias ? 2 : 0 });
  updateVisibleWorldMatrices(scene);
  interiorSystem.rehearse(() => {
    renderer.setRenderTarget(thumbnail);
    renderer.render(scene, camera);
  });
  renderer.setRenderTarget(null);
  thumbnail?.dispose();
  minimap.render(
    blueprint,
    player,
    vehicles,
    trafficCars,
    missions,
    null,
    openDoorIds,
    ownedKeycards,
    worldActivities.collectedStashes,
    pursuit.cruisers,
    pursuit.patrolCruisers,
    pursuit.officers,
    activeTrafficCount,
  );
  renderFrame(initSky.nightFactor, 0);
  lastDrawCalls = renderer.info.render.calls;
  lastTriangles = renderer.info.render.triangles;

  advanceLoading('Welcome to Sol Coast!', totalSteps - completedSteps);
  if (hudEl) hudEl.classList.remove('hud-loading');
  if (loadingScreen) {
    loadingScreen.classList.add('fade-out');
    window.setTimeout(() => loadingScreen.classList.add('hidden'), 520);
  }

  // Optional visual-inspection camera hook (active ONLY when `?inspect=1` is passed in the URL!)
  if (new URLSearchParams(window.location.search).get('inspect') === '1') {
    if (hudEl) hudEl.style.display = 'none';
    if (loadingScreen) loadingScreen.style.display = 'none';
    const w = window as unknown as Record<string, unknown>;
    w.__solcoastReady = true;
    const inspectApi = {
      scene,
      camera,
      setPreset: (id: GraphicsPresetId) => applyGraphicsSettings(createPresetSettings(id), false),
      setView(
        cx: number,
        cy: number,
        cz: number,
        tx: number,
        ty: number,
        tz: number,
        todHours = 16.6,
        interiorId: InteriorDef['id'] | null = null,
        interiorFloor = 0,
        standX = 0,
        standZ = 0,
      ) {
        paused = true;
        timeOfDayHours = todHours;
        inspectOverride = { cx, cy, cz, tx, ty, tz };
        focusVec.set(tx, ty, tz);
        renderer.info.reset();
        sky.setIndoors(interiorId !== null);
        const s = sky.update(timeOfDayHours, 0, focusVec);
        lightLamps(s.nightFactor);
        cityHandles.setActiveInteriorBuilding(interiorId);
        cityHandles.update(0, cx, cz);
        worldActivityVisuals.update(0, worldActivities, cx, cz);
        interiorSystem.update(
          0,
          0.016,
          interiorId,
          interiorId ? standX : cx,
          interiorId ? standZ : cz,
          INTERIOR_ORIGIN_Y + interiorFloor * FLOOR_STRIDE_Y,
        );
        camera.position.set(cx, cy, cz);
        camera.lookAt(tx, ty, tz);
        camera.updateMatrixWorld(true);
        renderFrame(s.nightFactor, 0);
        return {
          drawCalls: renderer.info.render.calls,
          triangles: renderer.info.render.triangles,
        };
      },
      /** Looks around inside a venue, in its own coordinates (the entrance wall faces +Z). */
      setRoomView(id: InteriorDef['id'], floor: number, lx: number, eye: number, lz: number, tx: number, ty: number, tz: number, todHours = 14) {
        const def = INTERIORS.find((d) => d.id === id);
        if (!def) return null;
        const base = INTERIOR_ORIGIN_Y + floor * FLOOR_STRIDE_Y, a = interiorLocalToWorld(def, lx, base + eye, lz, floor), b = interiorLocalToWorld(def, tx, base + ty, tz, floor);
        return inspectApi.setView(a.x, a.y, a.z, b.x, b.y, b.z, todHours, id, floor, tx, tz);
      },
      // Stage the player pedalling a bicycle so rider animation can be screenshot-audited.
      setBikeView(kind: string, todHours = 16.6) {
        const bike =
          vehicles.find((v) => v.config.modelKind === kind) ?? vehicles.find((v) => v.style === 'bicycle');
        if (!bike) return inspectApi.setView(0, 10, 40, 0, 1, 0, todHours);
        bike.x = -320;
        bike.z = TOWN.boulevardZ;
        bike.yaw = -Math.PI / 2;
        bike.vx = 0;
        bike.vz = 0;
        bike.yawRate = 0;
        bike.speed = 0;
        bike.wrecked = false;
        bike.steerAngle = 0;
        bike.crankAngle = 0.6;
        bike.crankOmega = 0;
        player.vehicleId = bike.id;
        player.x = bike.x;
        player.z = bike.z;
        const dt = 1 / 60;
        for (let i = 0; i < 150; i++) {
          stepVehiclePhysics(
            bike,
            { throttle: 0.85, steer: 0.12, handbrake: false },
            dt,
            blueprint.colliders,
            blueprint.propObbs,
          );
          const mesh = vehicleMeshes.get(bike.id);
          mesh?.syncFromState(bike, 0, dt, true, bike.x, bike.z);
          playerMesh.syncFromState(player, i * dt, dt, bike, mesh?.bodyGroup ?? null, false);
        }
        const fx = -Math.sin(bike.yaw);
        const fz = -Math.cos(bike.yaw);
        const sx = -fz;
        const sz = fx;
        const groundY = bike.y;
        return inspectApi.setView(
          bike.x + sx * 3.4 + fx * 1.2,
          groundY + 1.5,
          bike.z + sz * 3.4 + fz * 1.2,
          bike.x,
          groundY + 0.85,
          bike.z,
          todHours,
        );
      },
      // Stage a mid-lockpick theft (player beside a rack-locked bike) for screenshots.
      setBikeTheftView(todHours = 16.6) {
        const bike =
          vehicles.find((v) => v.style === 'bicycle' && v.locked) ?? vehicles.find((v) => v.style === 'bicycle');
        if (!bike) return inspectApi.setView(0, 10, 40, 0, 1, 0, todHours);
        bike.locked = true;
        bike.x = -320;
        bike.z = TOWN.boulevardZ;
        bike.yaw = -Math.PI / 2;
        bike.vx = 0;
        bike.vz = 0;
        bike.yawRate = 0;
        bike.speed = 0;
        player.vehicleId = null;
        player.x = bike.x;
        player.z = bike.z + 1.15;
        player.y = getGroundHeight(player.x, player.z);
        player.yaw = 0;
        bikeTheft = startTheft(bike.id, lockpickTier);
        for (let i = 0; i < 30; i++) stepTheft(bikeTheft, 0.1, 1.15); // ~half-way through the channel
        vehicleMeshes.get(bike.id)?.syncFromState(bike, 0, 1 / 60, false, bike.x, bike.z);
        playerMesh.syncFromState(player, 0, 1 / 60, null, null, false);
        const stats = inspectApi.setView(bike.x + 3.4, bike.y + 1.5, bike.z + 0.9, bike.x, bike.y + 0.75, bike.z, todHours);
        // setView hides the HUD; put the prompt back for this staging shot.
        if (hudEl) hudEl.style.display = '';
        document.getElementById('interact-prompt')?.classList.remove('hidden');
        const it = document.getElementById('interact-text');
        if (it) it.textContent = `Picking lock on ${bike.name}… ${Math.round(theftProgress01(bikeTheft) * 100)}% — stay close`;
        renderFrame(0);
        return stats;
      },
      // Like setBikeTheftView but resumes the LIVE loop (chase cam, real
      // prompts/interact) so theft can be driven end-to-end by automation.
      setBikeTheftLive() {
        const bike =
          vehicles.find((v) => v.style === 'bicycle' && v.locked) ?? vehicles.find((v) => v.style === 'bicycle');
        if (!bike) return { ok: false };
        bike.locked = true;
        bike.x = -320;
        bike.z = TOWN.boulevardZ;
        bike.yaw = -Math.PI / 2;
        bike.vx = 0;
        bike.vz = 0;
        bike.yawRate = 0;
        bike.speed = 0;
        bikeTheft = null;
        player.vehicleId = null;
        player.x = bike.x;
        player.z = bike.z + 1.15;
        player.y = getGroundHeight(player.x, player.z);
        player.yaw = 0;
        if (hudEl) hudEl.style.display = '';
        inspectOverride = null;
        paused = false;
        return { ok: true, bikeName: bike.name, bikeId: bike.id };
      },
      /** Drops the player somewhere in the running game, on foot or at the wheel of a car. */
      play(x: number, z: number, yaw = 0, todHours = 15, vehicleId: string | null = null) {
        timeOfDayHours = todHours;
        const car = vehicleId === null ? null : vehicles.find((v) => v.id === vehicleId);
        if (car) Object.assign(car, { x, z, yaw, y: getGroundHeight(x, z), vx: 0, vz: 0, speed: 0 });
        Object.assign(player, { x, z, yaw, y: getGroundHeight(x, z), vehicleId: car ? car.id : null });
        if (hudEl) hudEl.style.display = '';
        inspectOverride = null;
        paused = false;
      },
      /** Moves the player about inside the venue they are in, in its own coordinates, with the game running. */
      stand(x: number, z: number, yaw = 0, floor = 0) {
        if (!activeInterior) return false;
        Object.assign(player, { x, z, yaw, y: INTERIOR_ORIGIN_Y + floor * 12 + (activeInterior.rise?.(floor, x, z) ?? 0), vx: 0, vy: 0, vz: 0, speed: 0 });
        cameraCtrl.yaw = yaw;
        cameraCtrl.snap();
        return true;
      },
      state: () => ({ x: player.x, y: player.y, z: player.z, vehicle: player.vehicleId, venue: activeInterior?.id ?? null, draws: lastDrawCalls, triangles: lastTriangles, cars: vehicles.map((v) => v.id) }),
      // Stage the player beside the locked bike nearest (x,z) in the LIVE
      // loop and report every vehicle within 7m (prompt-shadowing diagnosis).
      diagnoseBikeAt(x: number, z: number, dist = 1.15) {
        let bike: (typeof vehicles)[number] | null = null;
        let best = Infinity;
        for (const v of vehicles) {
          if (v.style !== 'bicycle' || !v.locked) continue;
          const d = Math.hypot(v.x - x, v.z - z);
          if (d < best) {
            best = d;
            bike = v;
          }
        }
        if (!bike) return { ok: false };
        bikeTheft = null;
        player.vehicleId = null;
        player.x = bike.x;
        player.z = bike.z + dist;
        player.y = getGroundHeight(player.x, player.z);
        player.yaw = 0;
        if (hudEl) hudEl.style.display = '';
        inspectOverride = null;
        paused = false;
        const near = vehicles
          .map((v) => ({
            id: v.id,
            name: v.name,
            style: v.style,
            locked: v.locked,
            dist: Math.round(Math.hypot(v.x - bike!.x, v.z - bike!.z) * 100) / 100,
          }))
          .filter((e) => e.dist <= 7)
          .sort((a, b) => a.dist - b.dist);
        return { ok: true, bikeName: bike.name, bikeId: bike.id, bikeX: bike.x, bikeZ: bike.z, near };
      },
    };
    w.__solcoastInspect = inspectApi;
  }

  // Warm the Rapier3D chunk in idle time ONLY when Rapier3D ragdolls are enabled (saves 4.3 MB WASM on tablets!)
  if (graphicsSettings.rapierRagdolls) {
    const idleWindow = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    };
    if (idleWindow.requestIdleCallback) {
      idleWindow.requestIdleCallback(() => void ensureRagdollWorld(), { timeout: 3000 });
    } else {
      window.setTimeout(() => void ensureRagdollWorld(), 3000);
    }
  }

  // From here on only visible subtrees get world-matrix updates each frame (see sceneMatrices.ts).
  enableVisibleOnlyMatrixUpdates(scene);
  lastTime = performance.now();
  requestAnimationFrame(tick);
}

void bootstrap();
