import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AABB } from '../src/core/math';
import {
  createInitialPlayerState,
  resolvePlayerAgainstCruisers,
  stepPlayerOnFoot,
} from '../src/entities/player';
import {
  HOSPITAL_RELEASE,
  PursuitManager,
  getDistrictPoliceProfile,
  hasLineOfSight,
} from '../src/systems/pursuit';
import {
  PRECINCT_DISPATCH_BAYS,
  PRECINCT_YARD,
  createCityBlueprint,
} from '../src/world/cityData';

describe('Sol Coast Metro Police — Realistic LOS, Escape & Hospital Clearance', () => {
  it('occludes police vision cleanly behind tall buildings while keeping open roads clear', () => {
    const wall: AABB = {
      minX: -5,
      maxX: 5,
      minZ: -5,
      maxZ: 5,
      minY: 0,
      maxY: 12,
    };
    const lowCurb: AABB = {
      minX: -5,
      maxX: 5,
      minZ: -5,
      maxZ: 5,
      minY: 0,
      maxY: 0.5,
    };

    expect(hasLineOfSight(-20, 0, 20, 0, [wall])).toBe(false);
    expect(hasLineOfSight(-20, 12, 20, 12, [wall])).toBe(true);
    expect(hasLineOfSight(-20, 0, 20, 0, [lowCurb])).toBe(true);
  });

  it('transitions from CHASE to SEARCHING when line of sight is broken and clears all stars without psychic tracking', () => {
    const bp = createCityBlueprint();
    const pursuit = new PursuitManager();

    // Commit a 3-star crime at (140, 20)
    pursuit.reportOffense('assault-officer', bp.trafficNodes, 140, 20);
    expect(pursuit.heatLevel).toBe(3);
    expect(pursuit.phase).toBe('chase');

    // Player flees far away behind city blocks to (-480, 180) out of sight of all units
    const hideX = -480;
    const hideZ = 180;
    let sawLostSight = false;
    let sawEvaded = false;

    for (let i = 0; i < 600; i++) {
      const ev = pursuit.update(
        0.1,
        hideX,
        hideZ,
        bp.trafficNodes,
        bp.colliders,
        false,
        { inVehicle: false, playerSpeedMps: 0, playerSpeedMph: 0 },
      );
      if (ev?.type === 'lost-sight') {
        sawLostSight = true;
        // LKP must stay at crime scene (140, 20), NOT teleport to the hidden player (-480, 180)!
        expect(Math.hypot(pursuit.lastKnownX - 140, pursuit.lastKnownZ - 20)).toBeLessThan(25);
      }
      if (pursuit.phase === 'searching') {
        // Cruisers must NEVER teleport onto the hidden player while searching!
        for (const c of pursuit.cruisers) {
          if (!c.active) continue;
          const dHidden = Math.hypot(c.x - hideX, c.z - hideZ);
          expect(dHidden).toBeGreaterThan(150);
        }
      }
      if (ev?.type === 'evaded') {
        sawEvaded = true;
        break;
      }
    }

    expect(sawLostSight).toBe(true);
    expect(sawEvaded).toBe(true);
    expect(pursuit.heatLevel).toBe(0);
    expect(pursuit.phase).toBe('clear');
    expect(pursuit.cruisers.every((c) => !c.active)).toBe(true);
  });

  it('re-acquires visual when player steps directly into a searching cruiser vision cone', () => {
    const pursuit = new PursuitManager();
    pursuit.setHeat(1, [], 0, 0);

    // Put cruiser 0 at (0, 0) facing North (-Z, yaw=0), and let chase decay to SEARCHING while player hides far south
    const c = pursuit.cruisers[0];
    c.x = 0;
    c.z = 0;
    c.yaw = 0;
    pursuit.cruisers[1].active = false;

    for (let i = 0; i < 40; i++) {
      pursuit.update(0.1, 0, 200, [], [], false, { inVehicle: false, playerSpeedMps: 0 });
    }
    expect(pursuit.phase).toBe('searching');

    // Now place player directly 20m in front of cruiser 0's forward vision cone with zero obstructions!
    const fx = Math.sin(c.yaw);
    const fz = -Math.cos(c.yaw);
    const px = c.x + fx * 20;
    const pz = c.z + fz * 20;

    const ev = pursuit.update(0.1, px, pz, [], [], false, { inVehicle: true, playerSpeedMps: 10 });
    expect(ev?.type).toBe('spotted');
    expect(pursuit.phase).toBe('chase');
    expect(pursuit.lastKnownX).toBeCloseTo(px, 1);
    expect(pursuit.lastKnownZ).toBeCloseTo(pz, 1);
  });

  it('prevents arrest through solid building walls', () => {
    const wall: AABB = {
      minX: -1,
      maxX: 1,
      minZ: -50,
      maxZ: 50,
      minY: 0,
      maxY: 12,
    };
    const pursuit = new PursuitManager();
    pursuit.setHeat(2, [], 0, 0);

    // Officer right on the other side of a solid wall (distance 2.4m, completely blocked by wall)
    const off = pursuit.officers[0];
    off.x = -1.2;
    off.z = 0;
    off.yaw = Math.PI * 0.5;
    // Deactivate cruisers and move other officers away so only the wall-blocked officer is near
    for (const c of pursuit.cruisers) c.active = false;
    for (let i = 1; i < pursuit.officers.length; i++) {
      pursuit.officers[i].x = 500;
      pursuit.officers[i].z = 500;
    }

    for (let i = 0; i < 20; i++) {
      pursuit.update(0.1, 1.2, 0, [], [wall], false, { inVehicle: false, playerSpeedMps: 0 });
    }
    expect(pursuit.isBeingArrested).toBe(false);
    expect(pursuit.arrestProgress).toBe(0);
  });

  it('immediately drops police pursuit on player death/knockout and clears heat cleanly on hospital discharge', () => {
    const bp = createCityBlueprint();
    const pursuit = new PursuitManager();

    // Escalate to 4 stars and build arrest progress
    pursuit.setHeat(4, bp.trafficNodes, 100, 100);
    pursuit.arrestProgress = 0.85;
    expect(pursuit.heatLevel).toBe(4);
    expect(pursuit.cruisers.filter((c) => c.active).length).toBe(7);

    // Player gets knocked out (playerDowned: true) -> police immediately stand down!
    const ev = pursuit.update(
      0.05,
      100,
      100,
      bp.trafficNodes,
      bp.colliders,
      false,
      { inVehicle: false, playerSpeedMps: 0, playerDowned: true },
    );
    expect(ev).toBeNull();
    expect(pursuit.heatLevel).toBe(0);
    expect(pursuit.phase).toBe('clear');
    expect(pursuit.arrestProgress).toBe(0);
    expect(pursuit.isBeingArrested).toBe(false);
    expect(pursuit.cruisers.every((c) => !c.active)).toBe(true);

    // Park an ambient cruiser directly on top of the hospital doors, then discharge player from Biscayne Medical
    pursuit.patrolCruisers[0].x = HOSPITAL_RELEASE.x;
    pursuit.patrolCruisers[0].z = HOSPITAL_RELEASE.z;
    pursuit.onHospitalRelease(HOSPITAL_RELEASE.x, HOSPITAL_RELEASE.z);

    expect(pursuit.heatLevel).toBe(0);
    expect(
      Math.hypot(
        pursuit.patrolCruisers[0].x - HOSPITAL_RELEASE.x,
        pursuit.patrolCruisers[0].z - HOSPITAL_RELEASE.z,
      ),
    ).toBeGreaterThan(20);

    // Post-hospital grace period suppresses immediate passive traffic citations
    expect(pursuit.reportOffense('excessive-speeding', bp.trafficNodes, HOSPITAL_RELEASE.x, HOSPITAL_RELEASE.z)).toBeNull();
    expect(pursuit.heatLevel).toBe(0);
  });

  it('allows laying low indoors to clear heat both when entering unseen and after a short stakeout', () => {
    const bp = createCityBlueprint();
    const pursuit = new PursuitManager();

    // Case A: Saw player enter building -> short stakeout -> transitions to searching -> clears heat!
    pursuit.setHeat(1, bp.trafficNodes, 120, -40);
    pursuit.update(0.1, 120, -40, bp.trafficNodes, bp.colliders, true);
    expect(pursuit.indoorStakedOut).toBe(true);

    let evadedIndoors = false;
    for (let i = 0; i < 300; i++) {
      const ev = pursuit.update(0.1, 120, -40, bp.trafficNodes, bp.colliders, true);
      if (ev?.type === 'evaded') {
        evadedIndoors = true;
        break;
      }
    }
    expect(evadedIndoors).toBe(true);
    expect(pursuit.heatLevel).toBe(0);
    expect(pursuit.indoorStakedOut).toBe(false);
  });

  it('keeps cruiser top speeds realistically capped so player vehicles can genuinely outrun pursuit', () => {
    const pursuit = new PursuitManager();
    pursuit.setHeat(1, [], 0, 0);
    const star1Max = Math.max(...pursuit.cruisers.filter((c) => c.active).map((c) => c.maxSpeed));
    expect(star1Max).toBeLessThanOrEqual(31);

    pursuit.setHeat(5, [], 0, 0);
    const star5Max = Math.max(...pursuit.cruisers.filter((c) => c.active).map((c) => c.maxSpeed));
    // Even 5-star interceptors stay realistic (~98 MPH) well below sports/supercar top speeds (61–78 m/s)
    expect(star5Max).toBeLessThanOrEqual(45);
  });

  it('uses realistic neighborhood-tiered 911 dispatch ETAs when no patrol unit witnessed the crime', () => {
    const bp = createCityBlueprint();
    const pursuit = new PursuitManager();

    // Rich/civic neighborhood responds much faster than industrial docks / western outskirts
    expect(getDistrictPoliceProfile('midtown-medical').baseEtaSec).toBeLessThan(20);
    expect(getDistrictPoliceProfile('downtown-biscayne').baseEtaSec).toBeLessThan(25);
    expect(getDistrictPoliceProfile('port-sol').baseEtaSec).toBeGreaterThanOrEqual(80);
    expect(getDistrictPoliceProfile('everglade-edge').baseEtaSec).toBeGreaterThanOrEqual(90);

    // Unwitnessed car theft far out in Everglade Edge (-720, -40) enters 'dispatched' with ZERO instant cruiser spawns!
    const rep = pursuit.reportOffense('car-theft', bp.trafficNodes, -720, -40, bp.colliders);
    expect(rep).not.toBeNull();
    expect(rep?.witnessedOnScene).toBe(false);
    expect(pursuit.phase).toBe('dispatched');
    expect(pursuit.dispatchEtaSec).toBeGreaterThanOrEqual(60);
    expect(pursuit.cruisers.every((c) => !c.active)).toBe(true);

    // Player leaves the crime scene before units arrive -> when ETA expires, units arrive to an EMPTY scene in SEARCHING mode!
    let arrivedSearching = false;
    for (let i = 0; i < 1200; i++) {
      const ev = pursuit.update(
        0.1,
        -420,
        240,
        bp.trafficNodes,
        bp.colliders,
        false,
        { inVehicle: true, playerSpeedMps: 18 },
      );
      if (ev?.type === 'lost-sight') {
        arrivedSearching = true;
        break;
      }
    }
    expect(arrivedSearching).toBe(true);
    expect(pursuit.phase).toBe('searching');
    expect(pursuit.cruisers.some((c) => c.active)).toBe(true);
  });

  it('scrambles SCPD Air-1 Police Helicopter at 5 Stars with spinning rotors and searchlight, and clears cleanly', () => {
    const bp = createCityBlueprint();
    const pursuit = new PursuitManager();

    pursuit.setHeat(4, bp.trafficNodes, 120, 40);
    expect(pursuit.helicopter.active).toBe(false);

    pursuit.setHeat(5, bp.trafficNodes, 120, 40);
    expect(pursuit.helicopter.active).toBe(true);

    const startRotor = pursuit.helicopter.rotorAngle;
    const ev = pursuit.update(
      0.1,
      120,
      40,
      bp.trafficNodes,
      bp.colliders,
      false,
      { inVehicle: true, playerSpeedMps: 15 },
    );
    expect(ev?.type).toBe('helicopter-deployed');
    expect(pursuit.helicopter.rotorAngle).toBeGreaterThan(startRotor);
    // Air-1 spools up on the Metro Precinct helipad and climbs to patrol altitude
    for (let i = 0; i < 20; i++) {
      pursuit.update(0.1, 120, 40, bp.trafficNodes, bp.colliders, false, {
        inVehicle: true,
        playerSpeedMps: 15,
      });
    }
    expect(pursuit.helicopter.y).toBeGreaterThan(30);
    // Realistic tightly-bounded searchlight ground cone (no oversized 34m flat blob!)
    expect(pursuit.helicopter.spotRadius).toBeGreaterThanOrEqual(7);
    expect(pursuit.helicopter.spotRadius).toBeLessThanOrEqual(12);

    // Clearing heat (escape / hospital / busted) stands Air-1 down immediately
    pursuit.clearHeat();
    expect(pursuit.helicopter.active).toBe(false);
  });

  it('blocks on-foot player cleanly outside active police cruiser hulls and pushes out moving cruisers', () => {
    const pursuit = new PursuitManager();
    // Place an active stationary SUV cruiser at (100, 100) facing north (yaw = 0)
    const suv = pursuit.patrolCruisers[0];
    suv.active = true;
    suv.modelKind = 'suv';
    suv.x = 100;
    suv.y = 0;
    suv.z = 100;
    suv.yaw = 0;
    suv.speed = 0;
    suv.vx = 0;
    suv.vz = 0;

    const activeCruisers = pursuit.fillActiveCruisers([]);
    expect(activeCruisers.length).toBeGreaterThan(0);

    // Player starts 3.2m behind the cruiser and sprints straight north (forward = 1, cameraYaw = 0 -> -Z)
    const player = createInitialPlayerState(null);
    player.x = 100;
    player.z = 103.2;
    player.yaw = 0;
    for (let i = 0; i < 45; i++) {
      stepPlayerOnFoot(
        player,
        { forward: 1, right: 0, sprint: true, jump: false, cameraYaw: 0 },
        1 / 60,
        [],
        [],
        [],
        [],
        [],
        0,
        0,
        activeCruisers,
      );
    }
    // Player MUST be physically blocked outside the SUV's rear bumper (halfLength 2.42 + player radius 0.34 = 2.76m)!
    expect(player.z).toBeGreaterThanOrEqual(suv.z + 2.68);

    // Now test post-pursuit collision when a moving cruiser drives onto a stationary player
    const cruiser2 = pursuit.cruisers[0];
    cruiser2.active = true;
    cruiser2.modelKind = 'ev';
    cruiser2.x = 120;
    cruiser2.y = 0;
    cruiser2.z = 120;
    cruiser2.yaw = 0;
    cruiser2.speed = 10;
    cruiser2.vx = 0;
    cruiser2.vz = -10;
    pursuit.fillActiveCruisers(activeCruisers);

    const victim = createInitialPlayerState(null);
    victim.x = 120.2;
    victim.z = 119.5; // overlapping inside cruiser hood!
    const pushed = resolvePlayerAgainstCruisers(victim, activeCruisers, []);
    expect(pushed).toBe(true);
    // Victim must be pushed cleanly outside the cruiser's oriented hull!
    const dx = Math.abs(victim.x - cruiser2.x);
    const dz = Math.abs(victim.z - cruiser2.z);
    expect(dx >= 1.28 || dz >= 2.55).toBe(true);
  });

  it('includes all custom Blender police GLBs and neural TTS police voice/SFX MP3 assets on disk', () => {
    const root = path.resolve(__dirname, '..', 'public', 'assets');
    for (const glb of [
      'models/police_suv.glb',
      'models/police_interceptor.glb',
      'models/police_helicopter.glb',
      'models/staff_police_m.glb',
    ]) {
      const buf = fs.readFileSync(path.join(root, glb));
      expect(buf.byteLength).toBeGreaterThan(10_000);
    }
    for (const mp3 of [
      'audio/police/siren_wail.mp3',
      'audio/police/siren_yelp.mp3',
      'audio/police/heli_rotor.mp3',
      'audio/police/dispatch_heli_deploy.mp3',
      'audio/police/dispatch_lost_sight.mp3',
      'audio/police/dispatch_escaped.mp3',
      'audio/police/officer_halt.mp3',
    ]) {
      const buf = fs.readFileSync(path.join(root, mp3));
      expect(buf.byteLength).toBeGreaterThan(2_000);
    }
  });

  it('parks the cruiser when its officer deploys and lets the player steal it once the officer is down', () => {
    const bp = createCityBlueprint();
    const pursuit = new PursuitManager();
    pursuit.setHeat(2, bp.trafficNodes, 140, 20);

    const c = pursuit.cruisers[0];
    const off = pursuit.officers.find((o) => o.role === 'pursuit')!;
    for (const cc of pursuit.cruisers) cc.active = cc === c;
    c.x = 140; c.z = 8; c.yaw = Math.PI; c.speed = 0; c.vx = 0; c.vz = 0;
    c.officerDeployed = true;
    c.deployedOfficerId = off.id;
    off.active = true;
    off.x = 142; off.z = 10; off.downedTimer = 0;

    // Officer standing guard: cruiser is NOT stealable yet.
    expect(pursuit.findStealableCruiser(140, 10)).toBeNull();

    // Officer knocked down: cruiser becomes commandeerable.
    off.downedTimer = 5;
    expect(pursuit.findStealableCruiser(140, 10)?.cruiser).toBe(c);

    // While deployed the cruiser must stay parked — no ghost chase after the
    // player even as the player moves away.
    const parkX = c.x;
    const parkZ = c.z;
    for (let i = 0; i < 30; i++) {
      pursuit.update(0.1, 140 + i * 0.4, 20, bp.trafficNodes, bp.colliders, false, {
        inVehicle: false,
        playerSpeedMps: 4,
      });
    }
    expect(Math.abs(c.speed)).toBeLessThan(1.5);
    expect(Math.hypot(c.x - parkX, c.z - parkZ)).toBeLessThan(2.5);
    expect(c.active).toBe(true);

    // Stealing hands the cruiser over and frees the pursuit slot.
    expect(pursuit.takeCruiser(c)).toBe(true);
    expect(c.active).toBe(false);
    expect(pursuit.findStealableCruiser(140, 10)).toBeNull();
  });

  it('dispatches primary cruisers out of the precinct sally-port bays through the south gate', () => {
    const bp = createCityBlueprint();
    const pursuit = new PursuitManager();

    // Wynwood Blvd call site, well within the precinct dispatch radius (and clear of beat posts)
    pursuit.setHeat(1, bp.trafficNodes, -200, -110);
    const c0 = pursuit.cruisers[0];
    expect(c0.active).toBe(true);
    expect(c0.x).toBeCloseTo(PRECINCT_DISPATCH_BAYS[0].x, 1);
    expect(c0.z).toBeCloseTo(PRECINCT_DISPATCH_BAYS[0].z, 1);
    expect(c0.egressWaypoints.length).toBeGreaterThan(0);

    let crossedGate = false;
    let prevZ = c0.z;
    for (let i = 0; i < 250; i++) {
      pursuit.update(0.1, -200, -110, bp.trafficNodes, bp.colliders, false, {
        inVehicle: true,
        playerSpeedMps: 0,
      });
      if (prevZ > PRECINCT_YARD.gate.z && c0.z <= PRECINCT_YARD.gate.z) {
        crossedGate = true;
        expect(c0.x).toBeGreaterThanOrEqual(PRECINCT_YARD.gate.minX - 2);
        expect(c0.x).toBeLessThanOrEqual(PRECINCT_YARD.gate.maxX + 2);
      }
      prevZ = c0.z;
      // While still inside the yard (north of the gate line) the cruiser must
      // never pass through the west fence line. Once out on the street it may
      // of course travel west along Wynwood Blvd toward the -290 avenue.
      if (c0.z > PRECINCT_YARD.gate.z) {
        expect(c0.x).toBeGreaterThan(PRECINCT_YARD.fenceMinX - 1.5);
      }
    }
    expect(crossedGate).toBe(true);
    expect(c0.egressWaypoints.length).toBe(0);
  });

  it('launches Air-1 from the precinct helipad at 5 stars', () => {
    const bp = createCityBlueprint();
    const pursuit = new PursuitManager();
    pursuit.setHeat(5, bp.trafficNodes, -200, -110);
    expect(pursuit.helicopter.active).toBe(true);
    expect(pursuit.helicopter.x).toBeCloseTo(PRECINCT_YARD.helipad.x, 0);
    expect(pursuit.helicopter.z).toBeCloseTo(PRECINCT_YARD.helipad.z, 0);
    const startY = pursuit.helicopter.y;
    for (let i = 0; i < 50; i++) {
      pursuit.update(0.1, -200, -110, bp.trafficNodes, bp.colliders, false, {
        inVehicle: true,
        playerSpeedMps: 0,
      });
    }
    // Air-1 climbs off the pad and heads for the pursuit.
    expect(pursuit.helicopter.y).toBeGreaterThan(startY);
    expect(pursuit.helicopter.active).toBe(true);
  });

  it('damages and disables the suspect car on cruiser impacts, spinning it on a rear-quarter hit', () => {
    const makeScenario = (hp: number) => {
      const pursuit = new PursuitManager();
      const car = {
        x: 0,
        z: 0,
        vx: 0,
        vz: -16,
        speed: 16,
        yaw: 0,
        yawRate: 0,
        hp,
        maxHp: 60,
        mass: 1550,
        wrecked: false,
      };
      const c = pursuit.cruisers[0];
      for (const other of pursuit.cruisers) other.active = false;
      c.active = true;
      // Cruiser closing on the car's rear-right quarter (PIT geometry:
      // contact stops are axle centers, so sit the cruiser half a lane right
      // of the rear axle for a glancing, spin-inducing hit)
      c.x = 0.55;
      c.z = 3.4;
      c.yaw = 0;
      c.vx = 0;
      c.vz = -23;
      c.speed = 23;
      return { pursuit, car };
    };

    const first = makeScenario(60);
    const hit = first.pursuit.resolveVehicleCruiserCollision(first.car);
    expect(hit.hit).toBe(true);
    expect(first.car.hp).toBeLessThan(60);
    expect(first.car.wrecked).toBe(false);
    expect(Math.abs(first.car.yawRate)).toBeGreaterThan(0.15);

    // A low-HP car is disabled outright by one solid cruiser hit.
    const second = makeScenario(8);
    second.pursuit.resolveVehicleCruiserCollision(second.car);
    expect(second.car.hp).toBe(0);
    expect(second.car.wrecked).toBe(true);
  });

  it('contains a fleeing suspect on foot without any cruiser ramming through them', () => {
    const bp = createCityBlueprint();
    const pursuit = new PursuitManager();
    pursuit.setHeat(2, bp.trafficNodes, 140, 20);

    // Player sprints east on foot at 6 m/s for 30 simulated seconds.
    let px = 140;
    const pz = 20;
    let minCruiserDist = Infinity;
    for (let i = 0; i < 300; i++) {
      px += 6 * 0.1;
      const ev = pursuit.update(0.1, px, pz, bp.trafficNodes, bp.colliders, false, {
        inVehicle: false,
        playerSpeedMps: 6,
        playerVx: 6,
        playerVz: 0,
      });
      for (const c of pursuit.cruisers) {
        if (c.active) {
          minCruiserDist = Math.min(minCruiserDist, Math.hypot(c.x - px, c.z - pz));
        }
      }
      if (ev?.type === 'busted') break;
    }
    // Cruisers hold a standoff ring — hull contact would be ~3 m, so anything
    // under 7.5 m means a cruiser charged straight at the runner.
    expect(minCruiserDist).toBeGreaterThan(7.5);
  });

  it('pulls the driver out of a stopped car at the window, then arrests on foot', () => {
    const bp = createCityBlueprint();
    const pursuit = new PursuitManager();
    pursuit.setHeat(1, bp.trafficNodes, 140, 20);

    const off = pursuit.officers.find((o) => o.role === 'pursuit')!;
    off.active = true;
    off.downedTimer = 0;
    off.x = 142;
    off.z = 20;
    off.yaw = -Math.PI * 0.5; // facing the player car at (140, 20)

    let pulledOut = false;
    for (let i = 0; i < 60; i++) {
      const ev = pursuit.update(0.1, 140, 20, bp.trafficNodes, bp.colliders, false, {
        inVehicle: true,
        playerSpeedMps: 0,
      });
      if (ev?.type === 'pulled-out') {
        pulledOut = true;
        break;
      }
    }
    expect(pulledOut).toBe(true);

    // Simulate main ejecting the driver beside the car; the officer finishes the arrest on foot.
    off.x = 142.2;
    off.z = 20;
    off.yaw = -Math.PI * 0.5;
    let busted = false;
    for (let i = 0; i < 80; i++) {
      const ev = pursuit.update(0.1, 141.5, 20, bp.trafficNodes, bp.colliders, false, {
        inVehicle: false,
        playerSpeedMps: 0,
      });
      if (ev?.type === 'busted') {
        busted = true;
        break;
      }
    }
    expect(busted).toBe(true);
  });
});
