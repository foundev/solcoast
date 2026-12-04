import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AVAILABLE_NPC_VOICE_STEMS, NPC_VOICE_CAST } from '../src/core/voiceManifest';
import { INTERIORS } from '../src/world/interiors';
import { createInitialPlayerState } from '../src/entities/player';
import { DEFAULT_VEHICLES, createVehicleState } from '../src/entities/vehicle';
import { MISSIONS, MissionManager } from '../src/systems/missions';
import {
  MAX_SAVE_LENGTH,
  SAVE_STORAGE_KEY,
  clearWorldSave,
  computePlayerRank,
  loadWorld,
  parseAndValidateSaveData,
  saveWorld,
  serializeWorldState,
  type StorageLike,
} from '../src/systems/persistence';
import { PursuitManager } from '../src/systems/pursuit';
import {
  CASH_STASHES,
  RESPRAY_BAYS,
  SPEED_TRAPS,
  WORLD_STATIONS,
  WorldActivityManager,
} from '../src/systems/worldActivities';
import { createCityBlueprint } from '../src/world/cityData';
import type { DistrictId } from '../src/world/types';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
}

describe('Mission System & World Persistence', () => {
  it('enforces on-foot and in-car requirements across hybrid missions (South Pier Drop)', () => {
    const mgr = new MissionManager();
    const def = mgr.startMission('south-pier-drop');
    expect(def).not.toBeNull();
    expect(mgr.active?.stepIndex).toBe(0);

    // Step 1 requires in car: walking into it should NOT complete step
    const s0 = def!.steps[0];
    expect(mgr.update(1, s0.x, s0.z, null)).toBeNull();
    expect(mgr.active?.stepIndex).toBe(0);

    // Driving into Step 1 advances to Step 2 (on foot at lighthouse)
    const ev1 = mgr.update(1, s0.x, s0.z, 'solstice-gt');
    expect(ev1?.type).toBe('step');
    expect(mgr.active?.stepIndex).toBe(1);

    // Step 2 requires on foot: staying in car does NOT trigger
    const s1 = def!.steps[1];
    expect(mgr.update(1, s1.x, s1.z, 'solstice-gt')).toBeNull();
    const ev2 = mgr.update(1, s1.x, s1.z, null);
    expect(ev2?.type).toBe('step');
    expect(mgr.active?.stepIndex).toBe(2);

    // Step 3: deliver downtown in car completes mission with cash reward
    const s2 = def!.steps[2];
    const done = mgr.update(1, s2.x, s2.z, 'solstice-gt');
    expect(done?.type).toBe('complete');
    expect(done?.rewardCash).toBe(def!.rewardCash);
    expect(mgr.completedIds.has('south-pier-drop')).toBe(true);
    expect(mgr.active).toBeNull();
  });

  it('enforces vehicle-specific delivery in Marina Valet Express', () => {
    const mgr = new MissionManager();
    const def = mgr.startMission('marina-valet-express')!;
    const step0 = def.steps[0];

    // Wrong vehicle does not progress
    expect(mgr.update(0.5, step0.x, step0.z, 'solstice-gt')).toBeNull();
    // Correct Key Sol Spyder progresses
    expect(mgr.update(0.5, step0.x, step0.z, 'keysol-spyder')?.type).toBe('step');
  });

  it('persists and restores player, parked vehicles, paint, cash, and missions accurately', () => {
    const store = createMemoryStorage();
    const vehicles = DEFAULT_VEHICLES.map(createVehicleState);
    vehicles[0].x = 270;
    vehicles[0].z = -210;
    vehicles[0].paintIndex = 4;
    vehicles[0].odometerMeters = 4200;

    const player = createInitialPlayerState(null);
    player.x = 188;
    player.z = 12;
    player.walkedMeters = 310;

    const missions = new MissionManager();
    missions.completedIds.add(MISSIONS[0].id);
    missions.bestTimes[MISSIONS[0].id] = 48.2;

    const discovered = new Set<DistrictId>(['ocean-drive', 'key-sol', 'south-pier']);

    const snapshot = serializeWorldState({
      cash: 6250,
      timeOfDayHours: 21.5,
      player,
      vehicles,
      missions,
      discoveredDistricts: discovered,
    });

    expect(saveWorld(snapshot, store)).toBe(true);
    const restored = loadWorld(store);
    expect(restored).not.toBeNull();
    expect(restored!.cash).toBe(6250);
    expect(restored!.player.vehicleId).toBeNull();
    expect(restored!.player.x).toBe(188);
    expect(restored!.vehicles[0].paintIndex).toBe(4);
    expect(restored!.vehicles[0].x).toBe(270);
    expect(restored!.completedMissions).toContain('ocean-drive-sprint');
    expect(restored!.discoveredDistricts).toContain('key-sol');
    expect(computePlayerRank(6250, 1)).toBe('MIAMI DRIVER');

    clearWorldSave(store);
    expect(loadWorld(store)).toBeNull();
  });

  it('rejects prototype pollution, XSS payloads, and malformed/out-of-bounds fields in untrusted save data', () => {
    const store = createMemoryStorage();

    // 1. Prototype pollution + string XSS payload in bestTimes + invalid district/mission IDs + negative paintIndex
    const maliciousRaw = JSON.stringify({
      version: 1,
      savedAt: '2026-01-01T00:00:00.000Z',
      cash: 5000,
      timeOfDayHours: 30.5,
      player: {
        x: 140,
        y: 0,
        z: 10,
        yaw: 0,
        vehicleId: 'solstice-gt',
        walkedMeters: -50,
      },
      vehicles: [
        {
          id: 'solstice-gt',
          x: 140,
          z: 10,
          yaw: 0,
          paintIndex: -3,
          odometerMeters: 100,
        },
        {
          id: '__proto__',
          x: 0,
          z: 0,
          yaw: 0,
          paintIndex: 0,
          odometerMeters: 0,
        },
      ],
      completedMissions: ['ocean-drive-sprint', '<script>alert(1)</script>', 'ocean-drive-sprint'],
      bestTimes: JSON.parse(
        '{"ocean-drive-sprint":"<img src=x onerror=alert(1)>","south-pier-drop":42.5,"__proto__":{"polluted":true},"constructor":99}',
      ),
      discoveredDistricts: ['ocean-drive', 'not-a-real-district', '__proto__'],
      hotelKeycards: ['hotel-suite-201', 'fake-admin-card', '../etc/passwd', '<svg onload=alert(1)>'],
    });

    store.setItem(SAVE_STORAGE_KEY, maliciousRaw);
    const restored = loadWorld(store);
    expect(restored).not.toBeNull();

    // Object.prototype must remain completely clean
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.getPrototypeOf(restored!.bestTimes)).toBeNull();

    // XSS string bestTime rejected; valid numeric bestTime preserved; forbidden keys stripped
    expect(restored!.bestTimes['ocean-drive-sprint']).toBeUndefined();
    expect(restored!.bestTimes['south-pier-drop']).toBe(42.5);
    expect('__proto__' in restored!.bestTimes).toBe(false);
    expect('constructor' in restored!.bestTimes).toBe(false);

    // Arrays strictly filtered & deduplicated; numeric bounds enforced
    expect(restored!.completedMissions).toEqual(['ocean-drive-sprint']);
    expect(restored!.discoveredDistricts).toEqual(['ocean-drive']);
    expect(restored!.hotelKeycards).toEqual(['hotel-suite-201']);
    expect(restored!.timeOfDayHours).toBeCloseTo(6.5, 5);
    expect(restored!.player.walkedMeters).toBe(0);
    expect(restored!.vehicles).toHaveLength(1);
    expect(restored!.vehicles[0].paintIndex).toBe(0);

    // 2. Rejects oversized save payloads (DoS guard) and NaN/non-numeric required fields
    expect(parseAndValidateSaveData('x'.repeat(MAX_SAVE_LENGTH + 1))).toBeNull();
    expect(
      parseAndValidateSaveData(
        JSON.stringify({
          version: 1,
          cash: 'not-a-number',
          timeOfDayHours: 12,
          player: { x: 0, y: 0, z: 0, yaw: 0, vehicleId: null, walkedMeters: 0 },
          vehicles: [],
        }),
      ),
    ).toBeNull();
    expect(
      parseAndValidateSaveData(
        JSON.stringify({
          version: 1,
          cash: 100,
          timeOfDayHours: 12,
          player: { x: null, y: 0, z: 0, yaw: 0, vehicleId: null, walkedMeters: 0 },
          vehicles: [],
        }),
      ),
    ).toBeNull();
  });

  it('completes multi-stage indoor/outdoor Heist missions with Heat triggers and zero-heat escape gates', () => {
    expect(MISSIONS.length).toBeGreaterThanOrEqual(23);
    const mgr = new MissionManager();
    const pursuit = new PursuitManager();
    const blueprint = createCityBlueprint();

    const heist = mgr.startMission('vault-job-biscayne')!;
    expect(heist.category).toBe('HEIST');
    expect(heist.steps.length).toBe(5);

    // Step 1: Meet Valeria inside Bayview Sky Lounge (requires interior + interact)
    const s0 = heist.steps[0];
    expect(mgr.update(0.5, s0.x, s0.z, null, { activeInteriorId: null, interactPressed: true })).toBeNull();
    const ev0 = mgr.update(0.5, s0.interiorX!, s0.interiorZ!, null, {
      activeInteriorId: 'bayview-penthouse',
      interactPressed: true,
    });
    expect(ev0?.type).toBe('step');

    // Step 2: Port Sol thermal kit
    const s1 = heist.steps[1];
    const ev1 = mgr.update(0.5, s1.x, s1.z, null, { activeInteriorId: null, interactPressed: true });
    expect(ev1?.type).toBe('step');

    // Step 3: Crack Biscayne Reserve Vault -> triggers Heat Level 3!
    const s2 = heist.steps[2];
    const ev2 = mgr.update(0.5, s2.interiorX!, s2.interiorZ!, null, {
      activeInteriorId: 'biscayne-vault',
      interactPressed: true,
    });
    expect(ev2?.type).toBe('step');
    expect(ev2?.setHeatLevel).toBe(3);
    pursuit.setHeat(ev2!.setHeatLevel!, blueprint.trafficNodes, s2.x, s2.z);
    expect(pursuit.heatLevel).toBe(3);
    expect(pursuit.cruisers.filter((c) => c.active).length).toBe(6);

    // Step 4: Requires zero heat at Sol Coast Customs Bay
    const s3 = heist.steps[3];
    expect(mgr.update(0.5, s3.x, s3.z, 'solstice-gt', { heatLevel: pursuit.heatLevel })).toBeNull();
    pursuit.clearHeat();
    expect(pursuit.heatLevel).toBe(0);
    const ev3 = mgr.update(0.5, s3.x, s3.z, 'solstice-gt', { heatLevel: pursuit.heatLevel });
    expect(ev3?.type).toBe('step');

    // Step 5: Deliver inside Key Sol Villa Safehouse -> complete with $12,000 payout!
    const s4 = heist.steps[4];
    const done = mgr.update(0.5, s4.interiorX!, s4.interiorZ!, null, {
      activeInteriorId: 'keysol-safehouse',
      interactPressed: true,
    });
    expect(done?.type).toBe('complete');
    expect(done?.rewardCash).toBe(12000);
  });

  it('tracks interactive Cash Stashes, Speed Traps, Respray Bays, and Street Stations cleanly', () => {
    const activities = new WorldActivityManager();
    expect(CASH_STASHES.length).toBeGreaterThanOrEqual(22);
    expect(RESPRAY_BAYS.length).toBeGreaterThanOrEqual(8);
    expect(SPEED_TRAPS.length).toBeGreaterThanOrEqual(12);
    expect(WORLD_STATIONS.length).toBeGreaterThanOrEqual(14);

    // Collect first Cash Stash on proximity
    const firstStash = CASH_STASHES[0];
    const stashEv = activities.update(0.016, firstStash.x, 1, firstStash.z, null);
    expect(stashEv?.type).toBe('stash');
    expect(stashEv?.rewardCash).toBe(firstStash.rewardCash);
    expect(activities.collectedStashes.has(firstStash.id)).toBe(true);
    // Cannot double-collect same stash
    expect(activities.update(0.016, firstStash.x, 1, firstStash.z, null)).toBeNull();

    // Trigger Speed Trap above target MPH
    const trap = SPEED_TRAPS[0];
    const car = createVehicleState(DEFAULT_VEHICLES[0]);
    car.x = trap.x;
    car.z = trap.z;
    car.speed = 60; // ~134 MPH
    const trapEv = activities.update(0.016, car.x, car.y, car.z, car);
    expect(trapEv?.type).toBe('speedtrap');
    expect(trapEv?.rewardCash).toBe(trap.rewardCash);

    // Interact with Respray Bay clears heat & cycles paint
    const bay = RESPRAY_BAYS[0];
    const bayEv = activities.interactResprayBay(bay, 500);
    expect(bayEv.clearHeat).toBe(true);
    expect(bayEv.cyclePaint).toBe(true);
    expect(bayEv.costCash).toBe(bay.cost);

    // Interact with Ferry Charter returns bay destination teleport
    const ferry = WORLD_STATIONS.find((s) => s.kind === 'ferry')!;
    const ferryEv = activities.interactStation(ferry, 500);
    expect(ferryEv.teleportTo).toBeDefined();
    expect(ferryEv.costCash).toBe(ferry.cost);
  });

  it('tracks RPG Mission Giver NPC quest markers (! / ? / replayable) and seamless indoor briefing acceptance', () => {
    expect(MISSIONS.length).toBe(66);
    const ids = new Set<string>();
    const npcIds = new Set<string>();
    const fleetIds = new Set(DEFAULT_VEHICLES.map((v) => v.id));

    const mgr = new MissionManager();
    for (const m of MISSIONS) {
      expect(ids.has(m.id), `duplicate mission id ${m.id}`).toBe(false);
      ids.add(m.id);
      expect(npcIds.has(m.giver.npcId), `duplicate mission giver npcId ${m.giver.npcId}`).toBe(false);
      npcIds.add(m.giver.npcId);
      expect(m.giver.name.length).toBeGreaterThan(2);
      expect(m.giver.briefing.length).toBeGreaterThan(20);
      expect(m.giver.intelPrompt.length).toBeGreaterThan(5);
      expect(m.giver.intelResponse.length).toBeGreaterThan(10);
      for (const s of m.steps) {
        if (s.requireVehicleId) {
          expect(fleetIds.has(s.requireVehicleId), `invalid requireVehicleId ${s.requireVehicleId} in ${m.id}`).toBe(true);
        }
      }
    }

    // Endgame 5-Star Airlift Heist exists with $25,000 payout and 5-Star police lockdown trigger
    const endgame = MISSIONS.find((m) => m.id === 'hangar-five-star-airlift')!;
    expect(endgame).toBeDefined();
    expect(endgame.rewardCash).toBe(25000);
    expect(endgame.steps.some((s) => s.triggerHeatLevel === 5)).toBe(true);

    // Valeria offers The Biscayne Vault Job inside Bayview Sky Lounge
    expect(mgr.getNpcQuestMarkerState('bayview-valeria')).toBe('available');
    const foundByNpc = mgr.findMissionByIndoorNpc('bayview-valeria');
    expect(foundByNpc?.id).toBe('vault-job-biscayne');

    // Accepting directly from Valeria skips redundant Step 0 ("talk to Valeria") cleanly
    mgr.startMission('vault-job-biscayne', { acceptedFromNpcId: 'bayview-valeria' });
    expect(mgr.active?.stepIndex).toBe(1);
    expect(mgr.getNpcQuestMarkerState('bayview-valeria')).toBe('in_progress');

    // Completing transitions her marker to replayable
    mgr.completedIds.add('vault-job-biscayne');
    mgr.cancelMission();
    expect(mgr.getNpcQuestMarkerState('bayview-valeria')).toBe('replayable');
  });

  it('enforces Sol Coast Metro Police patrols, law offenses, officer melee, speeding radar, and Detained arrest flow', () => {
    const pursuit = new PursuitManager();
    const bp = createCityBlueprint();

    // 1. Ambient beat patrols & 6 uniformed foot officers exist even at 0 Stars
    expect(pursuit.heatLevel).toBe(0);
    expect(pursuit.patrolCruisers.length).toBe(4);
    expect(pursuit.officers.filter((o) => o.role === 'beat' && o.active).length).toBe(6);

    // 2. Speeding past an ambient patrol cruiser at 105 MPH triggers Felony Speeding (★1)
    const beatCruiser = pursuit.patrolCruisers[0];
    const speedEv = pursuit.update(
      0.05,
      beatCruiser.x + 8,
      beatCruiser.z,
      bp.trafficNodes,
      bp.colliders,
      false,
      { inVehicle: true, playerSpeedMps: 47, playerSpeedMph: 105 },
    );
    expect(speedEv?.type).toBe('speeding-spotted');
    expect(pursuit.heatLevel).toBe(1);
    expect(pursuit.rapSheet).toContain('Felony Speeding (95+ MPH)');

    // 3. Commandeering a car, hitting a pedestrian, and assaulting an officer escalate Wanted Stars & Rap Sheet
    const theft = pursuit.reportOffense('car-theft', bp.trafficNodes, 140, 20);
    expect(theft?.heatLevel).toBe(2);
    const officerHit = pursuit.reportOffense('assault-officer', bp.trafficNodes, 140, 20);
    expect(officerHit?.heatLevel).toBe(3);
    expect(pursuit.cruisers.filter((c) => c.active).length).toBe(6);
    expect(pursuit.rapSheet).toContain('Grand Auto Theft');
    expect(pursuit.rapSheet).toContain('Assaulting a Police Officer');

    // 4. Striking a nearby foot officer staggers and disrupts arrest progress
    const beatOff = pursuit.officers[0];
    pursuit.arrestProgress = 0.6;
    const hitRes = pursuit.strikePoliceOfficer(beatOff.x, beatOff.z + 1.5, 0, 2.5, false);
    expect(hitRes).not.toBeNull();
    expect(hitRes?.knockout).toBe(false);
    expect(beatOff.pendingHitReact).toBe(true);
    expect(pursuit.arrestProgress).toBeLessThan(0.2);

    // 5. Standing pinned next to an active chasing officer fills arrest meter to 100% -> DETAINED at Metro Precinct
    beatOff.staggerTimer = 0;
    beatOff.downedTimer = 0;
    let bustedEv = null;
    for (let i = 0; i < 65; i++) {
      const ev = pursuit.update(
        0.05,
        beatOff.x,
        beatOff.z + 1.4,
        bp.trafficNodes,
        bp.colliders,
        false,
        { inVehicle: false, playerSpeedMps: 0, playerSpeedMph: 0 },
      );
      if (ev?.type === 'busted') {
        bustedEv = ev;
        break;
      }
    }
    expect(bustedEv).not.toBeNull();
    expect(bustedEv?.fineCash).toBe(1200);
    expect(bustedEv?.releaseX).toBe(-215.5);
    expect(bustedEv?.releaseZ).toBe(-155.0);
    expect(bustedEv?.charges?.length).toBeGreaterThanOrEqual(3);
    expect(pursuit.heatLevel).toBe(0);
    expect(pursuit.arrestProgress).toBe(0);
  });

  it('ships verified neural-TTS voice MP3s for all 66 mission givers and validates every indoor targetNpcId', () => {
    const voicesDir = path.resolve(__dirname, '../public/assets/audio/voices');
    expect(AVAILABLE_NPC_VOICE_STEMS.size).toBeGreaterThanOrEqual(208);

    // Every mission giver has greet, accept, and intel MP3s registered and present on disk
    for (const m of MISSIONS) {
      expect(NPC_VOICE_CAST[m.giver.npcId], `missing voice cast for ${m.giver.npcId}`).toBeTruthy();
      for (const suffix of ['greet', 'accept', 'intel']) {
        const stem = `${m.giver.npcId}_${suffix}`;
        expect(AVAILABLE_NPC_VOICE_STEMS.has(stem), `missing voice manifest entry ${stem}`).toBe(true);
        const mp3Path = path.resolve(voicesDir, `${stem}.mp3`);
        const mp3Buf = fs.readFileSync(mp3Path);
        expect(mp3Buf.byteLength, `MP3 too small: ${stem}`).toBeGreaterThan(2000);
      }

      // Every indoor mission step with targetNpcId must reference a real NPC inside that venue
      for (const step of m.steps) {
        if (step.requireInteriorId && step.targetNpcId) {
          const venue = INTERIORS.find((v) => v.id === step.requireInteriorId);
          expect(venue, `missing venue ${step.requireInteriorId} for ${m.id}`).toBeDefined();
          expect(
            venue!.npcs.some((n) => n.id === step.targetNpcId),
            `mission ${m.id} targetNpcId "${step.targetNpcId}" missing in venue ${step.requireInteriorId}`,
          ).toBe(true);
        }
      }
    }

    // All 10 system/venue callouts exist on disk
    for (const sysStem of [
      'mission_complete_1',
      'mission_complete_2',
      'mission_failed',
      'venue_casino_jackpot',
      'venue_customs_wipe',
      'venue_medical_heal',
      'venue_safehouse_save',
      'venue_hotel_checkin',
      'venue_bail_cleared',
      'venue_gym_boost',
    ]) {
      expect(AVAILABLE_NPC_VOICE_STEMS.has(sysStem)).toBe(true);
      expect(fs.readFileSync(path.resolve(voicesDir, `${sysStem}.mp3`)).byteLength).toBeGreaterThan(2000);
    }

    // Pelican Reef 5-Star Lighthouse Blackout endgame contract verified
    const blackout = MISSIONS.find((m) => m.id === 'pelican-beacon-blackout')!;
    expect(blackout).toBeDefined();
    expect(blackout.rewardCash).toBe(22000);
    expect(blackout.steps.some((s) => s.triggerHeatLevel === 5)).toBe(true);
  });
});
