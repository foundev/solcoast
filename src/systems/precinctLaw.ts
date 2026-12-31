import { clamp, distXZ, lerpAngle, yawFromDir } from '../core/math';
import { INTERIORS, type InteriorDef, type InteriorNpcDef, ensureNpcHealth, getInteriorRoomAt } from '../world/interiors';
import { type NavField, VenueNav, armsReachClear, doorDistance } from '../world/venueNav';

export const PRECINCT_ID = 'sol-precinct';
/** The mission that takes the player to see a prisoner. */
export const JAIL_VISIT_ID = 'precinct-jail-visit';
/** Issued at the front desk; opens the staff door until the visitor leaves. */
export const VISITOR_PASS = 'precinct-visitor';
/** Where an arrested player wakes up: cell 2, facing the bars. */
export const JAIL_CELL = { x: 9.7, z: -9.2, yaw: Math.PI, door: 'precinct-cell-2' };

export type LawPhase = 'open' | 'held' | 'release' | 'visit' | 'alert';
/** What the visitor is here for next: a search, the talk at the cell, or the way out. */
export type VisitStage = 'search' | 'cell' | 'leave';
export type LawEvent =
  | { type: 'say'; text: string; tone: 'info' | 'warn' | 'success'; voice?: string }
  | { type: 'door' }
  | { type: 'alarm' }
  /** The player is in handcuffs and goes to a cell. */
  | { type: 'booked'; charge: string | null };

export interface LawContext {
  player: { x: number; z: number; attackTimer: number; koTimer: number; hp: number };
  heatLevel: number;
  /** Doors standing open; officers open and close them on their way. */
  openDoors: Set<string>;
  visit: VisitStage | null;
}

const WALK = 2, HURRY = 4.2, REACH = 1.7, CUFF_SECONDS = 1.8, WARRANT_SECONDS = 20, CALM_SECONDS = 5;
const COUNTER = { x: 11.6, z: 0.1 }, LOBBY = { x: 1.2, z: 8 }, CELL_FRONT = { x: 8.6, z: -5.9 }, CELL_DOOR = { x: 9.1, z: -6.4 }, VISIT_END = { x: 3.4, z: 4.6 }, BARS = { x: 7.2, z: -8 };
const VISITOR_ROOMS = new Set(['public-lobby', 'squad-room', 'dispatch']);

/** Runs the police station: who may pass which door, what officers do about trouble, and how prisoners and visitors are led about. */
export class PrecinctLaw {
  public phase: LawPhase = 'open';
  public readonly passes = new Set<string>();
  /** 0 to 1 while officers are putting the handcuffs on. */
  public arrest = 0;
  public heldFor = 0;
  private readonly def: InteriorDef;
  private readonly nav: VenueNav;
  private readonly fields = new Map<string, NavField>();
  private chase: { x: number; z: number; field: NavField } | null = null;
  private charge: string | null = null;
  private calm = 0;
  private warrant = 0;
  private astray = 0;
  private trespass = 0;
  private pause = 0;
  private stop = 0;
  private stage: VisitStage | null = null;

  constructor(def = INTERIORS.find((d) => d.id === PRECINCT_ID)!) {
    this.def = def;
    this.nav = new VenueNav(def);
    for (const n of def.npcs) ensureNpcHealth(n);
  }

  /** Nobody walks out during an arrest. */
  public get exitLocked(): boolean { return this.phase === 'alert' || this.phase === 'held'; }

  /** One line on where the player stands with the law, or null when there is nothing to say. */
  public get status(): string | null {
    switch (this.phase) {
      case 'held': return `In custody in Cell 2. Release in ${Math.ceil(this.heldFor)}s`;
      case 'release': return 'In custody. Follow Guard Reyes to the exit';
      case 'visit': return 'Visitor. Stay with Officer Tate';
      case 'alert': return 'Station locked down. Stand still to surrender';
      default: return this.warrant > 0 ? 'Warrant out. See Officer Vance at the front desk' : this.passes.has(VISITOR_PASS) ? 'Visitor pass. Squad room and dispatch only' : null;
    }
  }

  /** Puts everybody back where they work. Call when the player comes in or leaves. */
  public reset(): void {
    this.phase = 'open';
    this.passes.clear();
    this.arrest = this.heldFor = this.calm = this.warrant = this.astray = this.trespass = this.pause = this.stop = 0;
    this.charge = this.chase = this.stage = null;
    for (const n of this.def.npcs) {
      n.x = n.homeX!; n.z = n.homeZ!; n.yaw = n.homeYaw!;
      n.hp = n.maxHp;
      n.onDuty = n.hostile = n.knockedOut = false;
      n.koTimer = n.attackTimer = 0;
      n.attackKind = 'none';
      if (n.patrol) { n.patrolIndex = 1; n.patrolPause = 0; }
    }
  }

  /** The player comes in off the street. */
  public enter(heatLevel: number): LawEvent[] {
    this.reset();
    if (heatLevel <= 0) return [];
    this.warrant = WARRANT_SECONDS;
    return [{ type: 'say', tone: 'warn', voice: 'custody_warrant', text: 'Officer Vance: "There is a warrant out for you. Come to the desk and settle it, or we settle it for you."' }];
  }

  /** The player has been arrested and wakes up in cell 2. */
  public hold(stars: number): void {
    this.reset();
    this.phase = 'held';
    this.heldFor = Math.min(30, 10 + 4 * Math.max(0, stars));
  }

  public signIn(): void { this.passes.add(VISITOR_PASS); }

  /** The player hit somebody in the station. */
  public struck(charge: string | null = null): LawEvent[] {
    if (this.phase === 'held') return [];
    this.calm = CALM_SECONDS;
    return this.raise(charge);
  }

  private raise(charge: string | null): LawEvent[] {
    this.charge = this.charge ?? charge;
    if (this.phase === 'alert') return [];
    this.phase = 'alert';
    this.passes.clear();
    this.arrest = 0;
    return [{ type: 'alarm' }];
  }

  private person(id: string): InteriorNpcDef { return this.def.npcs.find((n) => n.id === id)!; }

  /** Officers who leave their post for trouble. Dispatchers stay on the phones. */
  private get officers(): InteriorNpcDef[] { return this.def.npcs.filter((n) => n.uniform === 'police' && n.role !== '911 Operator'); }

  private fieldTo(p: { x: number; z: number }): NavField {
    const key = `${p.x},${p.z}`;
    let f = this.fields.get(key);
    if (!f) this.fields.set(key, (f = this.nav.field(p.x, p.z)));
    return f;
  }

  /** Walks somebody along a field, and returns true once there. */
  private walk(n: InteriorNpcDef, f: NavField, speed: number, dt: number, within = 0.35): boolean {
    n.onDuty = true;
    if (f.at(n.x, n.z) <= within) return true;
    const to = f.next(n.x, n.z);
    if (!to) return true;
    this.step(n, to, speed, dt);
    return false;
  }

  private step(n: InteriorNpcDef, to: { x: number; z: number }, speed: number, dt: number): void {
    const dx = to.x - n.x, dz = to.z - n.z, d = Math.hypot(dx, dz);
    if (d < 0.01) return;
    const go = Math.min(d, speed * dt);
    n.x += (dx / d) * go;
    n.z += (dz / d) * go;
    n.yaw = lerpAngle(n.yaw, yawFromDir(dx, dz), clamp(dt * 9, 0, 1));
  }

  /** Sends people who are off their post back to it. */
  private goHome(n: InteriorNpcDef, dt: number): void {
    if (!n.onDuty) return;
    const home = { x: n.homeX!, z: n.homeZ! };
    if (distXZ(n.x, n.z, home.x, home.z) > 0.6 && !this.walk(n, this.fieldTo(home), WALK, dt)) return;
    if (distXZ(n.x, n.z, home.x, home.z) > 0.04) { this.step(n, home, WALK, dt); return; }
    n.x = home.x; n.z = home.z; n.yaw = n.homeYaw!;
    n.onDuty = false;
    if (n.patrol) { n.patrolIndex = 1; n.patrolPause = 1; }
  }

  /** Walks ahead of the player and waits when they fall behind. Returns true when both have arrived. */
  private lead(n: InteriorNpcDef, goal: { x: number; z: number }, ctx: LawContext, dt: number, out: LawEvent[]): boolean {
    const { player } = ctx, f = this.fieldTo(goal), gap = distXZ(n.x, n.z, player.x, player.z), ahead = f.at(player.x, player.z) < f.at(n.x, n.z);
    n.onDuty = true;
    const arrived = gap < 3.4 || ahead ? this.walk(n, f, WALK, dt) : f.at(n.x, n.z) <= 0.35;
    if (gap >= 3.4 || arrived) n.yaw = lerpAngle(n.yaw, yawFromDir(player.x - n.x, player.z - n.z), clamp(dt * 6, 0, 1));
    const room = getInteriorRoomAt(this.def, player.x, player.z).id, inCell = room === 'cell-block' && player.z < -7.4, before = this.astray;
    this.astray = gap > 4.2 && !inCell && room !== 'public-lobby' ? this.astray + dt : 0;
    if (before < 1.5 && this.astray >= 1.5) out.push({ type: 'say', tone: 'warn', voice: 'custody_stay', text: `${n.name}: "Stay with me. You do not wander around in here."` });
    if (this.astray > 12) { this.astray = 0; out.push(...this.raise('Leaving a Police Escort')); }
    return arrived && f.at(player.x, player.z) < 3;
  }

  private keepDoors(ctx: LawContext, leader: NavField | null, out: LawEvent[]): void {
    const { player, openDoors } = ctx, walkers = this.def.npcs.filter((n) => n.onDuty && !n.knockedOut);
    for (const d of this.def.doors ?? []) {
      const near = walkers.some((n) => doorDistance(d, n.x, n.z) < 0.85);
      if (near && !d.barred && !openDoors.has(d.id)) { openDoors.add(d.id); out.push({ type: 'door' }); }
      if (!openDoors.has(d.id) || near || doorDistance(d, player.x, player.z) < 1.3) continue;
      // An escort leaves the door open until the player is through it.
      const mid = (d.min + d.max) / 2;
      if (leader && leader.at(player.x, player.z) > leader.at(d.axis === 'x' ? d.coord : mid, d.axis === 'x' ? mid : d.coord)) continue;
      openDoors.delete(d.id);
      out.push({ type: 'door' });
    }
  }

  private respond(ctx: LawContext, dt: number, out: LawEvent[]): void {
    const { player } = ctx, down = player.koTimer > 0 || player.hp <= 0;
    if (!this.chase || distXZ(this.chase.x, this.chase.z, player.x, player.z) > 0.3) this.chase = { x: player.x, z: player.z, field: this.nav.field(player.x, player.z) };
    this.calm = Math.max(0, this.calm - dt);
    const fight = this.calm > 0 && !down, team = this.officers.filter((n) => !n.knockedOut);
    let hands = 0;
    for (const n of team) {
      n.onDuty = true;
      n.hostile = fight;
      const d = distXZ(n.x, n.z, player.x, player.z), clear = d < 3 && armsReachClear(this.def, 0, ctx.openDoors, n.x, n.z, player.x, player.z);
      if (d < REACH && clear) hands++;
      if (d > 1.15 || !clear) {
        if (d < 2.2 && clear) this.step(n, player, HURRY * 0.6, dt);
        else this.walk(n, this.chase.field, HURRY, dt, 0.2);
      } else n.yaw = lerpAngle(n.yaw, yawFromDir(player.x - n.x, player.z - n.z), clamp(dt * 10, 0, 1));
    }
    // Keep them from standing inside one another.
    for (const a of team) for (const b of team) {
      if (a === b) continue;
      const dx = a.x - b.x, dz = a.z - b.z, d = Math.hypot(dx, dz);
      if (d > 0.62 || d < 0.001) continue;
      const x = a.x + (dx / d) * dt * 1.6, z = a.z + (dz / d) * dt * 1.6;
      if (armsReachClear(this.def, 0, ctx.openDoors, a.x, a.z, x + (dx / d) * 0.3, z + (dz / d) * 0.3)) { a.x = x; a.z = z; }
    }
    if (down) return;
    const swinging = player.attackTimer > 0 || this.calm > CALM_SECONDS - 1.2;
    this.arrest = clamp(this.arrest + (hands > 0 && !swinging ? (dt / CUFF_SECONDS) * (1 + 0.3 * (hands - 1)) : -dt * 0.8), 0, 1);
    if (this.arrest >= 1) out.push({ type: 'booked', charge: this.charge });
  }

  /** Call every frame while the player is in the station. */
  public update(dt: number, ctx: LawContext): LawEvent[] {
    const out: LawEvent[] = [], { player } = ctx, tate = this.person('precinct-tate'), reyes = this.person('precinct-reyes'), eddie = this.person('precinct-cell-one');
    let leader: NavField | null = null, busy: InteriorNpcDef | null = null;
    dt = clamp(dt, 0, 0.05);

    if (this.warrant > 0 && this.phase === 'open') {
      this.warrant = ctx.heatLevel > 0 ? Math.max(0, this.warrant - dt) : 0;
      if (this.warrant === 0 && ctx.heatLevel > 0) out.push(...this.raise(null));
    }
    if (this.phase === 'open' && (ctx.visit === 'search' || ctx.visit === 'cell')) {
      this.phase = 'visit';
      this.stage = null;
    }

    if (this.phase === 'held') {
      this.heldFor = Math.max(0, this.heldFor - dt);
      if (this.heldFor === 0) {
        busy = reyes;
        if (this.walk(reyes, this.fieldTo(CELL_DOOR), WALK, dt)) {
          ctx.openDoors.add(JAIL_CELL.door);
          this.phase = 'release';
          leader = this.fieldTo(COUNTER);
          this.stop = this.pause = this.astray = 0;
          out.push({ type: 'door' }, { type: 'say', tone: 'info', voice: 'custody_follow', text: 'Guard Reyes: "You are processed. On your feet and follow me."' });
        }
      }
    } else if (this.phase === 'release') {
      const goal = this.stop === 0 ? COUNTER : LOBBY;
      busy = reyes;
      leader = this.fieldTo(goal);
      if (this.pause > 0) {
        this.pause -= dt;
        if (this.pause <= 0) this.stop = 1;
      } else if (this.lead(reyes, goal, ctx, dt, out)) {
        if (this.stop === 0) {
          this.pause = 2.6;
          out.push({ type: 'say', tone: 'info', voice: 'custody_property', text: 'Officer Ortiz: "Wallet, keys, phone. All there. Sign here and you can go."' });
        } else if (this.phase === 'release') {
          this.phase = 'open';
          out.push({ type: 'say', tone: 'success', voice: 'custody_goodbye', text: 'Guard Reyes: "Door is right behind you. I do not want to see you back here."' });
        }
      }
    } else if (this.phase === 'visit') {
      const stage = ctx.visit ?? 'leave', goal = stage === 'search' ? COUNTER : stage === 'cell' ? CELL_FRONT : VISIT_END;
      busy = tate;
      leader = this.fieldTo(goal);
      if (stage !== this.stage) {
        const from = this.stage;
        this.stage = stage;
        if (stage === 'search') out.push({ type: 'say', tone: 'info', voice: 'custody_visit', text: 'Officer Tate: "Here for a prisoner? You get searched first. Walk with me."' });
        else if (stage === 'cell' && from) out.push({ type: 'say', tone: 'info', text: 'Officer Tate: "You are clean. Cell 1. Keep your hands off the bars."' });
        else if (stage === 'leave') out.push({ type: 'say', tone: 'info', text: 'Officer Tate: "Time is up. I will walk you out."' });
      }
      if (this.lead(tate, goal, ctx, dt, out) && stage === 'leave' && this.phase === 'visit') this.phase = 'open';
      if (stage === 'cell') { eddie.onDuty = true; this.step(eddie, BARS, 1.1, dt); if (distXZ(eddie.x, eddie.z, BARS.x, BARS.z) < 0.1) eddie.yaw = lerpAngle(eddie.yaw, yawFromDir(player.x - eddie.x, player.z - eddie.z), clamp(dt * 5, 0, 1)); }
    } else if (this.phase === 'open') {
      const room = getInteriorRoomAt(this.def, player.x, player.z).id, allowed = room === 'public-lobby' || (this.passes.has(VISITOR_PASS) && VISITOR_ROOMS.has(room)), before = this.trespass;
      this.trespass = allowed ? 0 : this.trespass + dt;
      if (before < 0.6 && this.trespass >= 0.6) out.push({ type: 'say', tone: 'warn', voice: 'custody_trespass', text: 'Officer Tate: "Hey! You cannot be back here. Out, now."' });
      if (this.trespass > 7) out.push(...this.raise('Trespassing in a Police Facility'));
    }

    if (this.phase === 'alert') { leader = null; this.respond(ctx, dt, out); }
    else {
      for (const n of this.officers) if (n !== busy && !n.knockedOut) { n.hostile = false; this.goHome(n, dt); }
      if (eddie.onDuty && !(this.phase === 'visit' && this.stage === 'cell')) {
        // The way back to the bunk is inside the cell, so no path is needed.
        this.step(eddie, { x: eddie.homeX!, z: eddie.homeZ! }, 1.1, dt);
        if (distXZ(eddie.x, eddie.z, eddie.homeX!, eddie.homeZ!) < 0.03) { eddie.onDuty = false; eddie.yaw = eddie.homeYaw!; }
      }
    }
    this.keepDoors(ctx, leader, out);
    return out;
  }
}
