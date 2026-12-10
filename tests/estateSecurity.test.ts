import { describe, expect, it } from 'vitest';
import {
  ESTATE_ALARM_CODES,
  ESTATE_HOUSES,
} from '../src/world/cityData';
import {
  ESTATE_ENTRY_DELAY_SEC,
  buildResidentGraph,
  createEstateSecurity,
  estateAlarmNoteText,
  findResidentPath,
  resetTrippedEstateAlarms,
  residentReachedPanel,
  restoreEstateAlarmStates,
  tickEstateSecurity,
  tryEstateDisarm,
  tryEstateTakedown,
  witnessEstateSteal,
  type EstateHouseSecurity,
} from '../src/systems/estateSecurity';
import { MissionManager } from '../src/systems/missions';
import { createInitialPlayerState } from '../src/entities/player';
import { parseAndValidateSaveData, serializeWorldState } from '../src/systems/persistence';

function freshSec(lotIndex: number): EstateHouseSecurity {
  return createEstateSecurity()[lotIndex];
}

const OUT = { playerInside: false, residentSeesPlayer: false };
const IN_SEEN = { playerInside: true, residentSeesPlayer: true };
const IN_UNSEEN = { playerInside: true, residentSeesPlayer: false };

describe('Estate occupancy and alarm codes', () => {
  it('makes every tier-2 house occupied and armed, with a mix elsewhere', () => {
    const list = createEstateSecurity();
    for (const sec of list) {
      if (sec.tier === 2) {
        expect(sec.occupied).toBe(true);
        expect(sec.alarm).toBe('armed');
      }
    }
    expect(list.some((s) => !s.occupied && s.alarm === 'armed')).toBe(true);
    expect(list.some((s) => s.occupied && s.alarm === 'off')).toBe(true);
    expect(list.filter((s) => s.occupied).length).toBeGreaterThanOrEqual(10);
  });

  it('hides the code note in a different place in every house, with a unique silly PIN', () => {
    const kinds = ESTATE_HOUSES.map((h) => h.alarmNote.kind);
    expect(new Set(kinds).size).toBe(18);
    for (let i = 1; i < kinds.length; i++) {
      expect(kinds[i], `lots ${i - 1}/${i} share a hiding spot`).not.toBe(kinds[i - 1]);
    }
    expect(new Set(ESTATE_ALARM_CODES).size).toBe(18);
    for (const code of ESTATE_ALARM_CODES) expect(code).toMatch(/^\d{4}$/);
    // Every note text contains that lot's code and no two notes are identical
    const texts = ESTATE_HOUSES.map((_, i) => estateAlarmNoteText(i));
    expect(new Set(texts).size).toBe(18);
    texts.forEach((text, i) => {
      expect(text).toContain(ESTATE_ALARM_CODES[i]);
    });
  });
});

describe('Alarm entry delay and disarm', () => {
  it('starts the countdown on entry and trips when it expires', () => {
    const sec = freshSec(0); // tier 2: occupied + armed
    expect(sec.alarm).toBe('armed');
    const started = tickEstateSecurity(sec, 0.016, IN_UNSEEN);
    expect(started.some((e) => e.type === 'entry-started')).toBe(true);
    expect(sec.entryDelayLeftSec).toBe(ESTATE_ENTRY_DELAY_SEC);
    let tripped = false;
    for (let t = 0; t < ESTATE_ENTRY_DELAY_SEC + 1 && !tripped; t += 1) {
      const evs = tickEstateSecurity(sec, 1, IN_UNSEEN);
      if (evs.some((e) => e.type === 'alarm-tripped' && e.cause === 'entry')) tripped = true;
    }
    expect(tripped).toBe(true);
    expect(sec.alarm).toBe('tripped');
    expect(sec.entryDelayLeftSec).toBeNull();
  });

  it('resets the countdown when the player slips back out in time', () => {
    const sec = freshSec(4); // away + armed
    expect(sec.occupied).toBe(false);
    tickEstateSecurity(sec, 0.016, IN_UNSEEN);
    expect(sec.entryDelayLeftSec).not.toBeNull();
    tickEstateSecurity(sec, 1, OUT);
    expect(sec.entryDelayLeftSec).toBeNull();
    expect(sec.alarm).toBe('armed');
    // Re-entry restarts a full delay
    tickEstateSecurity(sec, 0.016, IN_UNSEEN);
    expect(sec.entryDelayLeftSec).toBe(ESTATE_ENTRY_DELAY_SEC);
  });

  it('refuses disarm without the code, accepts it with the code found', () => {
    const sec = freshSec(0);
    tickEstateSecurity(sec, 0.016, IN_UNSEEN);
    expect(tryEstateDisarm(sec, false)).toBe(false);
    expect(sec.alarm).toBe('armed');
    expect(sec.entryDelayLeftSec).not.toBeNull();
    expect(tryEstateDisarm(sec, true)).toBe(true);
    expect(sec.alarm).toBe('disabled');
    expect(sec.entryDelayLeftSec).toBeNull();
    // Disabled alarms never start a countdown again
    const evs = tickEstateSecurity(sec, 1, IN_UNSEEN);
    expect(evs.some((e) => e.type === 'entry-started')).toBe(false);
    expect(sec.alarm).toBe('disabled');
  });

  it('re-arms tripped houses only via reset, and never un-disables', () => {
    const list = createEstateSecurity();
    const armed = list.find((s) => s.alarm === 'armed')!;
    const off = list.find((s) => s.alarm === 'off')!;
    armed.alarm = 'tripped';
    off.alarm = 'tripped';
    const disarmed = list.find((s) => s.alarm === 'armed')!;
    tryEstateDisarm(disarmed, true);
    resetTrippedEstateAlarms(list);
    expect(armed.alarm).toBe('armed');
    expect(off.alarm).toBe('off');
    expect(disarmed.alarm).toBe('disabled');
  });
});

describe('Resident suspicion, panic and takedown', () => {
  it('fills suspicion while seen and alerts at full', () => {
    const sec = freshSec(1); // tier 0 occupied, alarm off
    expect(sec.occupied).toBe(true);
    let alerted = false;
    for (let t = 0; t < 4 && !alerted; t += 0.25) {
      const evs = tickEstateSecurity(sec, 0.25, { playerInside: true, residentSeesPlayer: true });
      if (evs.some((e) => e.type === 'resident-alerting')) alerted = true;
    }
    expect(alerted).toBe(true);
    expect(sec.resident).toBe('alerting');
  });

  it('calms down when sight of the intruder is lost for 4 seconds', () => {
    const sec = freshSec(1);
    witnessEstateSteal(sec);
    expect(sec.resident).toBe('alerting');
    let calmed = false;
    for (let t = 0; t < 6 && !calmed; t += 0.5) {
      const evs = tickEstateSecurity(sec, 0.5, OUT);
      if (evs.some((e) => e.type === 'resident-calmed')) calmed = true;
    }
    expect(calmed).toBe(true);
    expect(sec.resident).toBe('home');
    expect(sec.alarm).toBe('off');
  });

  it('trips the alarm when the alert timer expires or the panel is reached', () => {
    const sec = freshSec(1);
    witnessEstateSteal(sec);
    let tripped = false;
    for (let t = 0; t < 9 && !tripped; t += 0.5) {
      const evs = tickEstateSecurity(sec, 0.5, IN_SEEN);
      if (evs.some((e) => e.type === 'alarm-tripped')) tripped = true;
    }
    expect(tripped).toBe(true);
    expect(sec.alarm).toBe('tripped');
    expect(sec.resident).toBe('hiding');

    const sec2 = freshSec(1);
    witnessEstateSteal(sec2);
    const evs = residentReachedPanel(sec2);
    expect(evs.some((e) => e.type === 'alarm-tripped' && e.cause === 'panel')).toBe(true);
    expect(sec2.alarm).toBe('tripped');
  });

  it('witnessed steals alert instantly; unseen steals do not', () => {
    const sec = freshSec(1);
    const evs = witnessEstateSteal(sec);
    expect(evs.some((e) => e.type === 'resident-alerting')).toBe(true);
    const away = freshSec(4);
    expect(witnessEstateSteal(away)).toEqual([]);
  });

  it('silently downs the resident, who wakes groggy after the timer', () => {
    const sec = freshSec(1);
    expect(tryEstateTakedown(sec)).toBe(true);
    expect(sec.resident).toBe('disabled');
    // While down, no suspicion can build and no second takedown lands
    expect(tryEstateTakedown(sec)).toBe(false);
    const duringDown = tickEstateSecurity(sec, 5, IN_SEEN);
    expect(duringDown.some((e) => e.type === 'resident-alerting')).toBe(false);
    let woke = false;
    for (let t = 0; t < 180 && !woke; t += 5) {
      const evs = tickEstateSecurity(sec, 5, OUT);
      if (evs.some((e) => e.type === 'resident-woke')) woke = true;
    }
    expect(woke).toBe(true);
    expect(sec.resident).toBe('home');
    expect(sec.suspicion01).toBeGreaterThan(0.4);
    // Away houses have nobody to take down
    expect(tryEstateTakedown(freshSec(4))).toBe(false);
  });

  it('can take down an alerting resident sprinting for the panel', () => {
    const sec = freshSec(0);
    witnessEstateSteal(sec);
    expect(sec.resident).toBe('alerting');
    expect(tryEstateTakedown(sec)).toBe(true);
    expect(sec.resident).toBe('disabled');
    // Alarm never trips from this resident now
    const evs = tickEstateSecurity(sec, 10, IN_SEEN);
    expect(evs.some((e) => e.type === 'alarm-tripped')).toBe(false);
  });
});

describe('Resident waypoint graph', () => {
  it('connects every room to the foyer panel and the wing on all variants', () => {
    for (let i = 0; i < 18; i++) {
      const graph = buildResidentGraph(i);
      for (const node of graph.nodes) {
        const path = findResidentPath(graph, node.id, graph.foyerId);
        expect(path.length, `lot ${i}: ${node.id} cannot reach foyer`).toBeGreaterThan(0);
        expect(path[path.length - 1]).toBe(graph.foyerId);
      }
      if (graph.wingId) {
        expect(findResidentPath(graph, graph.startId, graph.wingId).length).toBeGreaterThan(1);
      }
    }
  });
});

describe('Estate security persistence', () => {
  it('round-trips alarm states and known codes, filtering poisoned values', () => {
    const player = createInitialPlayerState(null);
    player.x = -200;
    player.z = -1150;
    const alarms: (string | null)[] = Array.from({ length: 18 }, (_, i) =>
      i === 3 ? 'disabled' : i === 5 ? 'tripped' : null,
    );
    const known: boolean[] = Array.from({ length: 18 }, (_, i) => i % 4 === 0);
    const payload = serializeWorldState({
      cash: 100,
      timeOfDayHours: 12,
      player,
      vehicles: [],
      missions: new MissionManager(),
      discoveredDistricts: new Set(['palmetto-estates']),
      estateAlarms: alarms,
      estateKnownCodes: known,
    });
    const parsed = parseAndValidateSaveData(JSON.stringify(payload));
    expect(parsed).not.toBeNull();
    expect(parsed!.estateAlarms?.[3]).toBe('disabled');
    expect(parsed!.estateAlarms?.[5]).toBe('tripped');
    expect(parsed!.estateKnownCodes?.[0]).toBe(true);
    expect(parsed!.estateKnownCodes?.[1]).toBe(false);

    const list = createEstateSecurity();
    restoreEstateAlarmStates(list, parsed!.estateAlarms);
    expect(list[3].alarm).toBe('disabled');
    expect(list[5].alarm).toBe('tripped');

    const poisoned = parseAndValidateSaveData(
      JSON.stringify({
        ...payload,
        estateAlarms: ['armed', 'launch-missiles', 42, null],
        estateKnownCodes: [true, 'yes', 1],
      }),
    );
    expect(poisoned).not.toBeNull();
    expect(poisoned!.estateAlarms).toEqual(['armed', null, null, null]);
    expect(poisoned!.estateKnownCodes).toEqual([true, false, false]);
  });
});
