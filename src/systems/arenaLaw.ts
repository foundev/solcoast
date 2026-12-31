import { clamp, distXZ, forwardFromYaw, lerpAngle, yawFromDir } from '../core/math';
import { ARENA_ID, CREW_PASS, TURNSTILE_Z, arenaStage } from '../world/arenaInside';
import { INTERIORS, type InteriorDef, type InteriorNpcDef, ensureNpcHealth, getInteriorRoomAt } from '../world/interiors';
import { type NavField, VenueNav, armsReachClear, doorDistance } from '../world/venueNav';
import type { ArenaPhase } from './arenaShow';

export type ArenaLawEvent =
  | { type: 'say'; text: string; tone: 'info' | 'warn' | 'success'; voice?: string }
  | { type: 'door' }
  /** The player is put out of the front doors. `stars` is how much of it the police hear about. */
  | { type: 'thrown-out'; text: string; stars: number }
  /** Security gave up looking and rang the police. */
  | { type: 'police'; stars: number };

export interface ArenaLawContext {
  player: { x: number; z: number; koTimer: number; hp: number };
  floor: number;
  phase: ArenaPhase;
  day: number;
  /** Whether the player holds a crew pass, bought or lent for a job. */
  crew: boolean;
  openDoors: Set<string>;
}

/** Behind the scenes. The loading dock is not on the list: Rico lets people in at the stage door. */
const BACKSTAGE: ReadonlySet<string> = new Set(['security', 'staff-corridor', 'officials', 'service-hall', 'home-locker', 'home-showers', 'visitor-locker', 'visitor-showers', 'green-room', 'service-tunnel', 'players-tunnel']);
const RUN = 4.3, WALK = 1.8, SEES = 15, GRAB = 1.35, GRAB_SECONDS = 1.1, SEARCH_RANGE = 6.5;
export const GO_IN_AGAIN = 100;

/** Runs the arena's door staff and guards: tickets, staff areas, bag searches, and showing people out. */
export class ArenaLaw {
  /** The day the player's ticket is for. */
  ticketDay: number | null = null;
  /** The day the player was thrown out; they are not let back in until it is over. */
  barredDay: number | null = null;
  /** A bag of pills from the visitors' showers. */
  carrying = false;
  alert = false;
  /** 0 to 1: how close the guards are to acting on somebody out of place, and to asking about the bag. */
  notice = 0;
  search = 0;
  private hold = 0;
  private told = 0;
  private charge = '';
  private stars = 0;
  private lost = 0;
  private readonly def: InteriorDef;
  private nav: VenueNav | null = null;
  private navSet = '';
  private readonly homes = new Map<string, NavField>();
  private chase: { x: number; z: number; field: NavField; age: number } | null = null;

  constructor(def = INTERIORS.find((d) => d.id === ARENA_ID)!) {
    this.def = def;
    for (const n of def.npcs) ensureNpcHealth(n);
  }

  /** How firmly a guard has hold of the player, 0 to 1. */
  get grip(): number { return this.hold; }
  private get guards(): InteriorNpcDef[] { return this.def.npcs.filter((n) => n.uniform === 'security' && !n.knockedOut); }
  hasTicket(day: number): boolean { return this.ticketDay === day; }
  barred(day: number): boolean { return this.barredDay === day; }

  status(ctx: { phase: ArenaPhase; day: number; crew: boolean }): string | null {
    if (this.alert) return 'Security is after you. Get out or get thrown out';
    if (this.search > 0.05) return 'A guard is looking at your bag. Get out of sight';
    if (this.notice > 0.05) return 'You are not supposed to be back here';
    if (this.carrying) return 'Carrying a bag of pills. Keep away from the guards';
    if (ctx.crew) return 'Crew pass. Backstage is open to you';
    return ctx.phase === 'closed' ? null : this.hasTicket(ctx.day) ? 'Ticket checked. Stay off the floor' : 'No ticket. Box office on the left';
  }

  /** Puts everybody back at their posts. Call when the player comes in or leaves. */
  reset(): void {
    this.alert = false;
    this.notice = this.search = this.hold = this.told = this.stars = this.lost = 0;
    this.chase = null;
    this.charge = '';
    arenaStage.gateShut = false;
    for (const n of this.def.npcs) {
      if (n.uniform !== 'security') continue;
      n.x = n.homeX ?? n.x; n.z = n.homeZ ?? n.z; n.yaw = n.homeYaw ?? n.yaw;
      n.hp = n.maxHp; n.onDuty = n.hostile = n.knockedOut = false; n.koTimer = n.attackTimer = 0; n.attackKind = 'none';
      if (n.patrol) { n.patrolIndex = 1; n.patrolPause = 0; }
    }
  }

  /** The player hit somebody. */
  struck(security: boolean): ArenaLawEvent[] {
    this.stars = Math.max(this.stars, security ? 2 : 1);
    return this.raise('fighting');
  }

  private raise(charge: string): ArenaLawEvent[] {
    this.charge = this.charge || charge;
    if (this.alert) return [];
    this.alert = true;
    this.hold = this.lost = 0;
    return [{ type: 'say', voice: 'arena_chase', tone: 'warn', text: 'Arena security: "All units, we have one to walk out." Run for a door or stand still.' }];
  }

  private grid(): VenueNav {
    if (!this.nav || this.navSet !== arenaStage.set) { const shut = arenaStage.gateShut; arenaStage.gateShut = false; this.nav = new VenueNav(this.def, [], 0.5); arenaStage.gateShut = shut; this.navSet = arenaStage.set; this.homes.clear(); this.chase = null; }
    return this.nav;
  }

  private step(n: InteriorNpcDef, to: { x: number; z: number }, speed: number, dt: number): void {
    const dx = to.x - n.x, dz = to.z - n.z, d = Math.hypot(dx, dz);
    if (d < 0.01) return;
    const go = Math.min(d, speed * dt);
    n.x += (dx / d) * go; n.z += (dz / d) * go;
    n.yaw = lerpAngle(n.yaw, yawFromDir(dx, dz), clamp(dt * 9, 0, 1));
  }

  private goHome(n: InteriorNpcDef, dt: number): void {
    if (!n.onDuty) return;
    const x = n.homeX!, z = n.homeZ!, d = distXZ(n.x, n.z, x, z);
    if (d < 0.05) { n.x = x; n.z = z; n.yaw = n.homeYaw!; n.onDuty = false; if (n.patrol) { n.patrolIndex = 1; n.patrolPause = 1; } return; }
    if (d < 0.9) { this.step(n, { x, z }, WALK, dt); return; }
    let f = this.homes.get(n.id);
    if (!f) this.homes.set(n.id, (f = this.grid().field(x, z)));
    const to = f.next(n.x, n.z);
    if (to) this.step(n, to, WALK, dt); else { n.x = x; n.z = z; }
  }

  /** Whether a guard has the player in view. */
  private sees(n: InteriorNpcDef, ctx: ArenaLawContext, range: number): boolean {
    const { player } = ctx, d = distXZ(n.x, n.z, player.x, player.z);
    if ((n.floor ?? 0) !== ctx.floor || d > range) return false;
    const f = forwardFromYaw(n.yaw), ahead = d < 1.6 || (f.x * (player.x - n.x) + f.z * (player.z - n.z)) / d > 0.2;
    return ahead && armsReachClear(this.def, ctx.floor, ctx.openDoors, n.x, n.z, player.x, player.z);
  }

  /** Call every frame while the player is in the arena. */
  update(dt: number, ctx: ArenaLawContext): ArenaLawEvent[] {
    const out: ArenaLawEvent[] = [], { player } = ctx, down = player.koTimer > 0 || player.hp <= 0;
    dt = clamp(dt, 0, 0.05);
    this.told = Math.max(0, this.told - dt);
    const outside = ctx.floor === 0 && player.z > TURNSTILE_Z, needs = ctx.phase !== 'closed' && ctx.phase !== 'leaving' && !this.hasTicket(ctx.day) && !ctx.crew;
    arenaStage.gateShut = needs && outside;
    if (arenaStage.gateShut && player.z < TURNSTILE_Z + 1 && Math.abs(player.x) < 10 && this.told === 0) { this.told = 6; out.push({ type: 'say', voice: 'arena_ticket', tone: 'info', text: 'Omar Fields: "Ticket first, my friend. Box office is right behind you on the left."' }); }

    const room = getInteriorRoomAt(this.def, player.x, player.z, ctx.floor).id, showing = ctx.phase === 'doors' || ctx.phase === 'show', astray = !ctx.crew && (BACKSTAGE.has(room) || (showing && (room === 'court' || room === 'loading-dock')));
    if (!this.alert && !down) {
      const seen = astray && this.guards.some((n) => this.sees(n, ctx, SEES)), before = this.notice;
      // Cameras notice too, only more slowly.
      this.notice = clamp(this.notice + (astray ? dt / (seen ? 4 : 22) : -dt / 3), 0, 1);
      if (before < 0.25 && this.notice >= 0.25) out.push({ type: 'say', voice: room === 'court' ? 'arena_floor' : 'arena_pass', tone: 'warn', text: room === 'court' ? 'Guard Lucero: "Off the floor. Back behind the rail, please."' : 'A guard: "You there. Where is your crew pass?"' });
      if (this.notice >= 1) out.push(...this.raise('trespassing'));
      const eyed = this.carrying && this.guards.some((n) => this.sees(n, ctx, SEARCH_RANGE)), was = this.search;
      this.search = clamp(this.search + (eyed ? dt / 1.7 : -dt / 2), 0, 1);
      if (was < 0.3 && this.search >= 0.3) out.push({ type: 'say', voice: 'arena_bag', tone: 'warn', text: 'A guard: "Hold on. What is in the bag?"' });
      if (this.search >= 1) { this.stars = Math.max(this.stars, 2); out.push(...this.raise('carrying drugs')); }
    }

    if (this.alert) {
      const nav = this.grid(), near = ctx.floor === 0;
      let hands = false, close = false;
      if (near) {
        if (this.chase) this.chase.age += dt;
        if (!this.chase || (this.chase.age > 0.3 && distXZ(this.chase.x, this.chase.z, player.x, player.z) > 1)) this.chase = { x: player.x, z: player.z, field: nav.field(player.x, player.z), age: 0 };
      }
      for (const n of this.guards) {
        if (n.hostile) { if ((n.floor ?? 0) === ctx.floor && distXZ(n.x, n.z, player.x, player.z) < 12) close = true; n.onDuty = true; continue; }
        n.onDuty = true;
        const d = near ? distXZ(n.x, n.z, player.x, player.z) : Infinity, clear = d < 4 && armsReachClear(this.def, 0, ctx.openDoors, n.x, n.z, player.x, player.z);
        if (d < 26) close = true;
        if (d < GRAB && clear) { hands = true; n.yaw = lerpAngle(n.yaw, yawFromDir(player.x - n.x, player.z - n.z), clamp(dt * 10, 0, 1)); continue; }
        if (!near || !this.chase) continue;
        const to = d < 2.5 && clear ? player : this.chase.field.next(n.x, n.z);
        if (to) this.step(n, to, RUN, dt);
      }
      // Standing inside one another looks silly.
      const team = this.guards;
      for (const a of team) for (const b of team) { if (a === b) continue; const dx = a.x - b.x, dz = a.z - b.z, d = Math.hypot(dx, dz); if (d < 0.62 && d > 0.001) { a.x += (dx / d) * dt * 1.4; a.z += (dz / d) * dt * 1.4; } }
      this.hold = clamp(this.hold + (hands ? dt / GRAB_SECONDS : -dt), 0, 1);
      this.lost = close ? 0 : this.lost + dt;
      if (this.hold >= 1 && !down) {
        const why = this.charge, bag = this.carrying, stars = this.stars;
        this.reset();
        this.barredDay = ctx.day;
        this.ticketDay = null;
        this.carrying = false;
        out.push({ type: 'thrown-out', stars, text: `Thrown out of the arena for ${why}.${bag ? ' They kept the bag.' : ''} You are barred for the rest of the day.` });
        return out;
      }
      if (this.lost > 14) { if (this.stars > 0) out.push({ type: 'police', stars: this.stars }); this.alert = false; this.notice = this.search = 0; this.charge = ''; this.stars = 0; out.push({ type: 'say', tone: 'success', text: 'You lost them. Security goes back to its posts.' }); }
    } else for (const n of this.guards) if (!n.hostile) this.goHome(n, dt);

    // Guards open doors on their way and shut them behind them.
    for (const d of this.def.doors ?? []) {
      const by = this.guards.some((n) => n.onDuty && doorDistance(d, n.x, n.z) < 0.9);
      if (by && !ctx.openDoors.has(d.id)) { ctx.openDoors.add(d.id); this.opened.add(d.id); out.push({ type: 'door' }); }
      else if (!by && this.opened.has(d.id) && doorDistance(d, player.x, player.z) > 1.3) { this.opened.delete(d.id); if (ctx.openDoors.delete(d.id)) out.push({ type: 'door' }); }
    }
    return out;
  }
  private readonly opened = new Set<string>();
}
export { CREW_PASS };
