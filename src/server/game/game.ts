import type { Balance } from '../../shared/balance.ts';
import { GADGET_IDS } from '../../shared/content.ts';
import type { GadgetId, PropType } from '../../shared/content.ts';
import type { PropSpawn } from '../../shared/maps/types.ts';
import { EVENT_IDS, movementFor } from '../../shared/events.ts';
import type { EventId } from '../../shared/events.ts';
import { MAPS, MAP_RANDOM, MAP_ROTATE, createCollisionWorld, getMap, insideMap } from '../../shared/maps/index.ts';
import type { GameMap, LaunchPad } from '../../shared/maps/types.ts';
import { add, clamp, makeRandom, round, scale, v3, viewDir } from '../../shared/math.ts';
import { believedDelay } from '../anticheat.ts';
import { airlockSnap, createAirlock, updateAirlock } from './airlock.ts';
import type { AirlockState } from './airlock.ts';
import { Button, createMoveState, heightOf, stepMovement } from '../../shared/movement.ts';
import type { SoftObstacle, StickyZone } from '../../shared/movement.ts';
import { effectMovement } from '../../shared/powerups.ts';
import { EMOTES, PlayerFlag, ROUND_TIME, SNAPSHOT_EVERY, TICK } from '../../shared/protocol.ts';
import type {
  BombSnap, GameEvent, InputCmd, ItemSnap, Loadout, MatchSettings, MatchSnap, ModeId, MugSnap, Phase, PlayerSnap, PropSnap, RoundChoice, SelfState, Snapshot, Team, ZoneSnap,
} from '../../shared/protocol.ts';
import type { CollisionWorld } from '../../shared/world.ts';
import { think } from './bots.ts';
import type { BotBrain } from './bots.ts';
import { applyHit, knockOut, removeRagdoll, updateRagdoll, wriggle } from './combat.ts';
import { updateCrane } from './crane.ts';
import { GADGET_BEHAVIOURS } from './gadgets/index.ts';
import type { ShuffleState } from './modes/shuffle.ts';
import { dropCarried, updateCarried, updateHands } from './hands.ts';
import { limitItems, spawnItem, updateItems, updateReel } from './items.ts';
import { MODES } from './modes/index.ts';
import type { GameMode } from './modes/index.ts';
import type { BallState } from './modes/ball.ts';
import type { Chair } from './modes/chair.ts';
import type { Deadline } from './modes/deadline.ts';
import type { Mug } from './modes/mug.ts';
import { suggest, tally } from './party.ts';
import { Physics } from './physics.ts';
import { activeEffect, assistAim, effectTuning, updateBoxes, updatePower } from './powerups.ts';
import { breakGlass, breakGlassAhead, pushPropsWithPlayers, resetProp, updateProps } from './props.ts';
import { playerCenter, playerEye, playerVelocity, targetable } from './queries.ts';
import type { GadgetRuntime, Item, Player, Prop } from './types.ts';

const HISTORY_SECONDS = 0.6;
const MAX_LAG_COMPENSATION = 0.3;
const INPUT_BUFFER = 30;

export const DEFAULT_LOADOUT: Loadout = ['boxer', 'taser'];

export function sanitizeLoadout(value: unknown): Loadout {
  const ids = Array.isArray(value) ? value.filter((v) => (GADGET_IDS as readonly string[]).includes(v as string)) : [];
  const first = (ids[0] ?? DEFAULT_LOADOUT[0]) as Loadout[0];
  let second = (ids[1] ?? DEFAULT_LOADOUT[1]) as Loadout[1];
  if (second === first) second = GADGET_IDS.find((g) => g !== first)!;
  return [first, second];
}

/**
 * The authoritative simulation of one match. It knows nothing about sockets, so it
 * can be driven by the server, by tests or by bots alike.
 */
export class Game {
  readonly balance: Balance;
  readonly settings: MatchSettings;
  map!: GameMap;
  world!: CollisionWorld;
  physics!: Physics;
  /** Movement values including the current round event. */
  movement: Balance['movement'];
  event: EventId | null = null;
  private bananaTimer = 0;
  /** Fixed for a custom match, changes from round to round in the party playlist. */
  mode: GameMode;
  readonly random: () => number;

  time = 0;
  tickCount = 0;
  phase: Phase = 'lobby';
  phaseTimer = 0;
  timeLeft = 0;
  round = 0;
  suddenDeath = false;
  knockbackBonus = 0;
  winners: number[] = [];
  /** Team mode: points of this round, of the match, and rounds won. */
  teamScore: [number, number] = [0, 0];
  teamTotal: [number, number] = [0, 0];
  teamWins: [number, number] = [0, 0];
  /** Golden mug mode only. */
  mug: Mug | null = null;
  /** Chefsessel mode only. */
  chair: Chair | null = null;
  /** Deadline mode only. */
  deadline: Deadline | null = null;
  /** Büroball only. */
  ball: BallState | null = null;
  /** Werkzeugwechsel only. */
  shuffle: ShuffleState | null = null;
  /** When the crane load last caught somebody. */
  readonly craneHits = new Map<number, number>();
  /** Party only: the open vote for the next round and who picked what. */
  vote: { options: RoundChoice[]; picks: Map<number, number> } | null = null;
  /** Party only: what the next round will be. */
  private upcoming: RoundChoice | null = null;
  /** Party only: the modes already played. */
  private readonly played: ModeId[] = [];
  /** Only on arenas with doors to the outside. */
  airlock: AirlockState | null = null;
  /** Whether anybody was knocked out in this round yet. */
  firstBlood = false;
  /** Set when the world was reset and clients need the full state again. */
  worldDirty = true;

  readonly players = new Map<number, Player>();
  readonly props = new Map<number, Prop>();
  readonly items = new Map<number, Item>();
  readonly changedProps = new Set<number>();
  coffee: number[] = [];
  /** Respawn countdown of each mystery box, 0 = available. */
  boxes: number[] = [];
  private events: GameEvent[] = [];
  private idCounter = 1000;

  constructor(balance: Balance, settings: MatchSettings, seed = Date.now()) {
    this.balance = balance;
    this.settings = settings;
    this.movement = balance.movement;
    this.random = makeRandom(seed);
    if (this.party) {
      // The first round is a surprise, everything after it is voted on.
      this.upcoming = suggest(this.random, [], '')[0]!;
      this.mode = MODES[this.upcoming.mode];
      this.loadMap(getMap(this.upcoming.mapId));
      return;
    }
    this.mode = MODES[settings.mode];
    const ids = Object.keys(MAPS);
    const anyMap = settings.mapId === MAP_RANDOM || settings.mapId === MAP_ROTATE;
    this.loadMap(getMap(anyMap ? ids[Math.floor(this.random() * ids.length)]! : settings.mapId));
  }

  get party(): boolean {
    return this.settings.kind === 'party';
  }

  /** Builds the world for an arena, replacing the previous one. */
  private loadMap(map: GameMap): void {
    this.physics?.free();
    this.map = map;
    this.world = createCollisionWorld(map);
    this.physics = new Physics(map, this.movement.gravity);
    this.props.clear();
    this.changedProps.clear();
    this.items.clear();
    // Pane numbers belong to the old arena, and so do the bots' routes.
    this.events = this.events.filter((e) => e.k !== 'glass' && e.k !== 'door');
    for (const p of this.players.values()) {
      if (!p.bot) continue;
      p.bot.path = [];
      p.bot.repath = 0;
    }
    this.map.props.forEach((spawn, index) => this.createProp(index + 1, spawn));
    this.coffee = this.map.coffee.map(() => 0);
    this.boxes = this.map.mystery.map(() => 0);
  }

  private createProp(id: number, spawn: PropSpawn): Prop {
    const type = spawn.type as PropType;
    const params = this.balance.props[type];
    const { body, collider } = this.physics.createProp(type, params, spawn, spawn.yaw);
    const prop: Prop = {
      id, type, spawn, body, collider, mass: params.mass, held: 0, owner: 0, ownerTime: -100,
      hitTimes: new Map(), prevVel: v3(), gone: 0, spent: false, fuse: 0,
    };
    this.props.set(id, prop);
    return prop;
  }

  /** Something a mode brings along for one round, on top of the furniture. */
  addProp(type: PropType, at: { x: number; y: number; z: number }): Prop {
    return this.createProp(Math.max(this.map.props.length, ...this.props.keys()) + 1, { type, ...at, yaw: 0 });
  }

  private removeAddedProps(): void {
    for (const prop of [...this.props.values()]) {
      if (prop.id <= this.map.props.length) continue;
      this.physics.remove(prop.body);
      this.props.delete(prop.id);
      this.changedProps.delete(prop.id);
    }
  }

  dispose(): void {
    this.physics.free();
  }

  nextId(): number {
    return ++this.idCounter;
  }

  emit(event: GameEvent): void {
    this.events.push(event);
  }

  // ---------------------------------------------------------------- players

  /** The wish if one was made, otherwise the side that needs people. */
  private pickTeam(wish: Team): Team {
    if (!this.mode.teams) return -1;
    if (wish >= 0) return wish;
    return this.smallerTeam();
  }

  /** Wishes are seated first, so that everyone else can even out the sides. */
  private seatTeams(): void {
    const all = [...this.players.values()];
    for (const p of all) p.team = -1;
    if (!this.mode.teams) return;
    // A new mix every time for those who do not care.
    const order = all.map((p) => ({ p, key: (p.wish < 0 ? 1 : 0) + this.random() })).sort((a, b) => a.key - b.key);
    for (const { p } of order) p.team = this.pickTeam(p.wish);
    this.fillBothSides();
  }

  /** Everybody wanting the same side would leave nobody to play against. */
  private fillBothSides(): void {
    const all = [...this.players.values()];
    if (!this.mode.teams || all.length < 2 || !all.every((p) => p.team === all[0]!.team)) return;
    all.at(-1)!.team = all[0]!.team === 0 ? 1 : 0;
  }

  private smallerTeam(): Team {
    const size = (team: Team) => [...this.players.values()].filter((p) => p.team === team).length;
    const difference = size(0) - size(1);
    if (difference !== 0) return difference < 0 ? 0 : 1;
    return this.random() < 0.5 ? 0 : 1;
  }

  addPlayer(id: number, name: string, loadout: Loadout, bot: BotBrain | null = null, wish: Team = -1): Player {
    const player: Player = {
      team: this.pickTeam(wish), wish, hauntCd: 0,
      id, name, bot, active: true, loadout, pendingLoadout: loadout,
      move: createMoveState(0, 1, 0), yaw: 0, pitch: 0, slot: 0, nerves: this.balance.combat.maxNerves,
      alive: false, ragdoll: null, immunity: 0, protection: 0, lastHit: null, lastDamage: -100,
      gadgets: this.createGadgets(loadout), carry: 0, carryMode: 'hands', carryTime: 0, charge: 0, charging: false,
      shoveCd: 0, respawnTimer: 0, power: null, streak: 0, multi: 0, lastKoTime: -100, nemesis: 0, emote: null, emoteTime: -100, outside: 0, bodyTimer: 0, reel: null, inputs: [], inputCredit: 0, viewLag: 0.15, starve: 0,
      prevButtons: 0, firing: false, ack: 0, history: [], contact: new Map(),
      stats: { score: 0, roundScore: 0, kos: 0, deaths: 0, wins: 0 },
    };
    this.players.set(id, player);
    // Late joiners play immediately where the mode allows it.
    if (this.phase === 'countdown' || (this.phase === 'playing' && this.mode.respawns)) this.spawn(player);
    return player;
  }

  removePlayer(id: number): void {
    const p = this.players.get(id);
    if (!p) return;
    dropCarried(this, p);
    removeRagdoll(this, p);
    this.players.delete(id);
  }

  /** The host takes someone out of the running round. */
  hostKill(id: number): boolean {
    const p = this.players.get(id);
    if (!p || this.phase !== 'playing' || !targetable(p)) return false;
    knockOut(this, p, 0, 'host', false);
    return true;
  }

  /** Dance, wave or laugh. Anything else the player does ends it. */
  emote(id: number, emote: number): void {
    const p = this.players.get(id);
    if (!p || this.phase === 'lobby' || !targetable(p) || p.ragdoll || p.carry || this.time - p.emoteTime < 0.8) return;
    if (!Number.isInteger(emote) || emote < 0 || emote >= EMOTES.length) return;
    p.emote = { id: emote, left: 2.8 };
    p.emoteTime = this.time;
  }

  /** Disconnected players leave the field but keep their score. */
  setActive(id: number, active: boolean): void {
    const p = this.players.get(id);
    if (!p || p.active === active) return;
    p.inputs.length = 0;
    p.ack = 0;
    if (!active) {
      // Pulling the plug right after being hit does not save anybody.
      const hit = p.lastHit;
      if (this.phase === 'playing' && targetable(p) && hit && hit.id !== p.id && this.time - hit.time <= this.balance.combat.killCreditWindow) {
        knockOut(this, p, 0, hit.source, false);
      }
      dropCarried(this, p);
      removeRagdoll(this, p);
      p.reel = null;
      p.active = false;
      p.alive = false;
      p.power = null;
      p.bodyTimer = 0;
    } else {
      p.active = true;
      p.respawnTimer = 1;
      if (this.phase === 'countdown') this.spawn(p);
    }
  }

  setLoadout(id: number, loadout: Loadout): void {
    const p = this.players.get(id);
    if (!p) return;
    p.pendingLoadout = loadout;
    // Free to change before the round is live; otherwise on the next respawn.
    if (this.phase === 'countdown' && p.alive) this.equip(p);
  }

  queueInput(id: number, cmd: InputCmd): void {
    const p = this.players.get(id);
    if (!p || !p.active) return;
    p.inputs.push(cmd);
    if (p.inputs.length > INPUT_BUFFER) p.inputs.splice(0, p.inputs.length - INPUT_BUFFER);
  }

  private createGadgets(loadout: readonly GadgetId[]): GadgetRuntime[] {
    return loadout.map((id) => ({
      id, cd: 0, charges: GADGET_BEHAVIOURS[id].maxCharges?.(this) ?? 1, recharge: 0, heat: 0, locked: 0, windup: 0, lastFired: -10,
    }));
  }

  private equip(p: Player): void {
    // The player's own choice stays untouched for modes that let them pick.
    const dealt = this.mode.arsenal?.(this, p);
    if (dealt) {
      p.gadgets = this.createGadgets([dealt]);
      p.slot = 0;
      return;
    }
    p.loadout = p.pendingLoadout;
    p.gadgets = this.createGadgets(p.loadout);
  }

  /** Hands over a new tool as soon as the mode deals a different one. */
  rearm(p: Player): void {
    const dealt = this.mode.arsenal?.(this, p);
    if (!dealt || (p.gadgets.length === 1 && p.gadgets[0]!.id === dealt)) return;
    if (p.carry && p.carryMode === 'gravity') dropCarried(this, p);
    this.equip(p);
  }

  private bestSpawn(except: Player): { x: number; y: number; z: number; yaw: number } {
    const others = [...this.players.values()].filter((o) => o !== except && targetable(o));
    const scored = this.map.spawns
      .map((s) => ({
        s,
        d: others.reduce((min, o) => Math.min(min, Math.hypot(o.move.x - s.x, (o.move.y - s.y) * 2, o.move.z - s.z)), 60),
      }))
      .sort((a, b) => b.d - a.d);
    // Any of the safest few, so spawns stay unpredictable.
    return scored[Math.floor(this.random() * Math.min(4, scored.length))]!.s;
  }

  placeAtSpawn(p: Player): void {
    const s = this.bestSpawn(p);
    const prev = p.prevButtons;
    p.move = createMoveState(s.x, s.y, s.z);
    p.move.prev = prev;
    p.yaw = s.yaw;
    p.pitch = 0;
    p.history.length = 0;
  }

  spawn(p: Player): void {
    dropCarried(this, p);
    removeRagdoll(this, p);
    this.equip(p);
    this.placeAtSpawn(p);
    p.alive = true;
    p.nerves = this.balance.combat.maxNerves;
    p.immunity = 0;
    p.protection = this.balance.combat.spawnProtection;
    p.lastHit = null;
    p.reel = null;
    p.carry = 0;
    p.charging = false;
    p.shoveCd = 0;
    p.bodyTimer = 0;
    p.respawnTimer = 0;
    p.power = null;
    p.emote = null;
    p.outside = 0;
    p.slot = clamp(p.slot, 0, p.gadgets.length - 1);
    this.emit({ k: 'spawn', id: p.id, pos: v3(p.move.x, p.move.y, p.move.z) });
  }

  // ---------------------------------------------------------------- match flow

  start(): void {
    this.round = 0;
    for (const p of this.players.values()) p.stats = { score: 0, roundScore: 0, kos: 0, deaths: 0, wins: 0 };
    this.teamTotal = [0, 0];
    this.teamWins = [0, 0];
    this.fillBothSides();
    this.startRound();
  }

  /** Switches to the next entry of the playlist. */
  private applyChoice(choice: RoundChoice): void {
    this.removeAddedProps();
    if (this.map.id !== choice.mapId) this.loadMap(getMap(choice.mapId));
    this.mode = MODES[choice.mode];
    this.played.push(choice.mode);
    this.teamTotal = [0, 0];
    this.teamWins = [0, 0];
    this.seatTeams();
  }

  private roundTime(): number {
    return this.party ? ROUND_TIME[this.mode.id] : this.settings.roundTime;
  }

  totalRounds(): number {
    return this.party ? this.settings.partyRounds : this.mode.totalRounds(this.settings);
  }

  private startRound(): void {
    this.round++;
    this.phase = 'countdown';
    this.phaseTimer = this.balance.match.countdown;
    this.vote = null;
    this.suddenDeath = false;
    this.knockbackBonus = 0;
    this.winners = [];
    this.teamScore = [0, 0];
    this.firstBlood = false;
    this.items.clear();
    this.coffee.fill(0);
    this.boxes.fill(0);
    for (const p of this.players.values()) {
      dropCarried(this, p);
      removeRagdoll(this, p);
      p.alive = false;
    }
    const ids = Object.keys(MAPS);
    if (this.party) this.applyChoice(this.upcoming!);
    else {
      this.removeAddedProps();
      if (this.settings.mapId === MAP_ROTATE && this.round > 1) this.loadMap(getMap(ids[(ids.indexOf(this.map.id) + 1) % ids.length]!));
    }
    this.timeLeft = this.roundTime();
    this.chooseEvent();
    this.mug = this.chair = this.deadline = this.ball = null;
    this.shuffle = null;
    this.craneHits.clear();
    this.mode.reset?.(this);
    this.airlock = createAirlock(this);
    for (const id of this.world.broken) this.physics.setGlass(id, true);
    this.world.broken.clear();
    for (const prop of this.props.values()) resetProp(this, prop);
    for (const p of this.players.values()) {
      p.stats.roundScore = 0;
      p.streak = p.multi = p.nemesis = 0;
      p.lastKoTime = -100;
      if (p.active) this.spawn(p);
    }
    this.worldDirty = true;
    this.emit({ k: 'countdown', n: Math.ceil(this.phaseTimer) });
  }

  /** A different twist than last round, or none if events are switched off. */
  private chooseEvent(): void {
    const choices = EVENT_IDS.filter((id) => id !== this.event);
    this.setEvent(this.settings.events === 'on' ? choices[Math.floor(this.random() * choices.length)]! : null);
  }

  setEvent(event: EventId | null): void {
    this.event = event;
    this.movement = movementFor(this.balance, event);
    this.physics.world.gravity = { x: 0, y: -this.movement.gravity, z: 0 };
    this.bananaTimer = 0;
  }

  private rainBananas(dt: number): void {
    if (this.event !== 'bananas' || this.phase !== 'playing') return;
    const cfg = this.balance.events;
    this.bananaTimer -= dt;
    if (this.bananaTimer > 0) return;
    this.bananaTimer = cfg.bananaInterval;
    let rained = 0;
    for (const item of this.items.values()) if (item.kind === 'banana' && item.owner === 0) rained++;
    if (rained >= cfg.bananaMax) return;
    // Waypoints are known to have floor below and room above.
    const spot = this.map.waypoints[Math.floor(this.random() * this.map.waypoints.length)]!;
    const pos = v3(spot.x + (this.random() - 0.5), spot.y + 2.8, spot.z + (this.random() - 0.5));
    spawnItem(this, 'banana', 0, pos, v3(), cfg.bananaLife);
  }

  /** Nobody may camp on ledges, roofs or anywhere else beyond the arena. */
  private checkBounds(p: Player, dt: number): void {
    if (!targetable(p)) return;
    const m = p.move;
    if (insideMap(this.map, m.x, m.y, m.z)) {
      p.outside = 0;
      return;
    }
    p.outside += dt;
    if (p.outside < this.balance.match.outOfBoundsGrace) return;
    p.outside = 0;
    if (this.phase !== 'playing') {
      removeRagdoll(this, p);
      this.placeAtSpawn(p);
      return;
    }
    knockOut(this, p, 0, m.y < -1 ? 'fall' : 'bounds', true);
    removeRagdoll(this, p);
    p.bodyTimer = 0;
  }

  private endRound(winners: Player[]): void {
    this.phase = 'roundEnd';
    this.phaseTimer = this.balance.match.roundEndTime;
    this.winners = winners.map((p) => p.id);
    this.knockbackBonus = 0;
    this.emit({ k: 'round', type: 'end' });
  }

  private updatePhase(dt: number): void {
    if (this.phase === 'countdown') {
      const before = Math.ceil(this.phaseTimer);
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this.phase = 'playing';
        this.emit({ k: 'round', type: 'start' });
      } else if (Math.ceil(this.phaseTimer) !== before) {
        this.emit({ k: 'countdown', n: Math.ceil(this.phaseTimer) });
      }
      return;
    }
    if (this.phase === 'playing') {
      this.timeLeft -= dt;
      if (this.timeLeft <= 0 && this.mode.suddenDeathOnTimeout) {
        if (!this.suddenDeath) {
          this.suddenDeath = true;
          this.emit({ k: 'round', type: 'sudden' });
        }
        // Fire alarm: knockback keeps growing and nerves drain until someone is left.
        this.knockbackBonus = Math.min(2, -this.timeLeft * this.balance.match.suddenDeathKnockbackPerSecond);
        for (const p of this.players.values()) {
          if (!targetable(p)) continue;
          p.nerves -= this.balance.match.suddenDeathDrainPerSecond * dt;
          p.lastDamage = this.time;
          if (p.nerves <= 0) knockOut(this, p, 0, 'drain', false);
        }
      }
      return;
    }
    if (this.phase === 'roundEnd') {
      this.phaseTimer -= dt;
      if (this.vote) this.hurryVote();
      if (this.phaseTimer > 0) return;
      if (this.party ? this.round >= this.settings.partyRounds : this.mode.isMatchOver(this)) {
        this.phase = 'matchEnd';
        this.phaseTimer = this.balance.match.matchEndTime;
        this.winners = (this.party ? this.partyWinners() : this.mode.matchWinners(this)).map((p) => p.id);
      } else if (this.party && !this.vote) {
        // The scoreboard has had its time, now everybody picks what comes next.
        this.vote = { options: suggest(this.random, this.played, this.map.id), picks: new Map() };
        this.phaseTimer = this.balance.party.voteTime;
      } else {
        if (this.vote) this.upcoming = this.vote.options[tally(this.random, this.voteCounts())]!;
        this.startRound();
      }
      return;
    }
    if (this.phase === 'matchEnd') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) this.phase = 'lobby';
    }
  }

  // ---------------------------------------------------------------- party

  /** Round wins count first, points break the tie. */
  private partyWinners(): Player[] {
    const rank = (p: Player) => p.stats.wins * 100000 + p.stats.score;
    const players = [...this.players.values()].filter((p) => p.stats.wins > 0);
    const top = Math.max(0, ...players.map(rank));
    return players.filter((p) => rank(p) === top);
  }

  castVote(id: number, option: number): void {
    const p = this.players.get(id);
    if (!p || p.bot || !this.vote || !Number.isInteger(option) || !this.vote.options[option]) return;
    this.vote.picks.set(id, option);
  }

  private voteCounts(): number[] {
    const counts = this.vote!.options.map(() => 0);
    // Whoever has left in the meantime no longer has a say.
    for (const [id, option] of this.vote!.picks) if (this.players.get(id)?.active) counts[option]!++;
    return counts;
  }

  /** No need to wait once every human has decided. */
  private hurryVote(): void {
    const humans = [...this.players.values()].filter((p) => !p.bot && p.active);
    if (humans.length && humans.every((p) => this.vote!.picks.has(p.id))) this.phaseTimer = Math.min(this.phaseTimer, 1.2);
  }

  // ---------------------------------------------------------------- poltergeist

  /** Whoever is out for the rest of the round may still drop a banana now and then. */
  isPoltergeist(p: Player): boolean {
    return this.phase === 'playing' && !this.mode.respawns && p.active && !p.alive;
  }

  haunt(id: number, targetId: number): void {
    const p = this.players.get(id);
    const target = this.players.get(targetId);
    if (!p || !target || !this.isPoltergeist(p) || p.hauntCd > 0 || !targetable(target)) return;
    const cfg = this.balance.haunt;
    const head = playerCenter(target);
    const v = playerVelocity(target);
    // A little ahead of them, and below whatever hangs overhead.
    const above = this.world.raycast(head, v3(0, 1, 0), 2.8);
    const lift = above ? Math.max(0.2, above.t - 0.25) : 2.4;
    let pos = v3(head.x + v.x * 0.45, head.y + lift, head.z + v.z * 0.45);
    if (this.world.raycast(v3(head.x, pos.y, head.z), v3(v.x, 0, v.z), Math.hypot(v.x, v.z) * 0.45)) pos = v3(head.x, pos.y, head.z);
    spawnItem(this, 'banana', id, pos, v3(), cfg.life);
    limitItems(this, 'banana', id, 2);
    p.hauntCd = cfg.cooldown;
    this.emit({ k: 'haunt', id, pos: v3(round(pos.x, 2), round(pos.y, 2), round(pos.z, 2)) });
  }

  // ---------------------------------------------------------------- simulation

  activePads(): LaunchPad[] {
    const cfg = this.balance.gadgets.pad;
    const pads: LaunchPad[] = [...this.map.pads];
    for (const item of this.items.values()) {
      if (item.kind === 'pad' && item.stuck) pads.push({ x: item.pos.x, y: item.pos.y, z: item.pos.z, radius: cfg.radius, speed: cfg.launchSpeed });
    }
    return pads;
  }

  private stickyZones(): StickyZone[] {
    const cfg = this.balance.gadgets.glue;
    const zones: StickyZone[] = [];
    for (const item of this.items.values()) {
      if (item.kind === 'glue' && item.stuck) zones.push({ ...item.pos, radius: cfg.radius, speedMul: cfg.speedMul });
    }
    return zones;
  }

  private obstaclesFor(self: Player): SoftObstacle[] {
    const list: SoftObstacle[] = [];
    for (const o of this.players.values()) {
      if (o === self || !targetable(o) || o.ragdoll) continue;
      list.push({ x: o.move.x, y: o.move.y, z: o.move.z, radius: 0.35, height: heightOf(o.move) });
    }
    for (const prop of this.props.values()) {
      if (prop.mass < 10 || prop.held || prop.gone > 0) continue;
      const c = prop.body.translation();
      list.push({ x: c.x, y: c.y - 0.45, z: c.z, radius: 0.28, height: 0.9 });
    }
    return list;
  }

  private processInput(p: Player, cmd: InputCmd): void {
    const buttons = cmd.buttons | 0;
    const pressed = buttons & ~p.prevButtons;
    p.prevButtons = buttons;
    p.ack = cmd.seq;
    p.yaw = Number.isFinite(cmd.yaw) ? cmd.yaw : p.yaw;
    p.pitch = Number.isFinite(cmd.pitch) ? clamp(cmd.pitch, -1.55, 1.55) : p.pitch;
    // Moving or attacking ends the pose.
    if (p.emote && buttons & ~Button.Sprint) p.emote = null;
    const slot = cmd.slot === 1 && p.gadgets.length > 1 ? 1 : 0;
    if (slot !== p.slot) {
      p.gadgets[p.slot]!.windup = 0;
      if (p.carry && p.carryMode === 'gravity') dropCarried(this, p);
      p.slot = slot;
    }
    if (!p.alive) return;
    if (p.ragdoll) {
      wriggle(this, p, pressed);
      p.move.prev = buttons;
      return;
    }
    const frozen = this.phase === 'countdown';
    // Not a number means nothing is claimed, as for someone whose connection is stalling.
    const viewTime = Number.isFinite(cmd.viewTime) ? this.time - believedDelay(p, clamp(this.time - cmd.viewTime, 0, MAX_LAG_COMPENSATION)) : this.time;

    if (!frozen) {
      // Spawn protection ends with the first attack, whatever the weapon.
      if (pressed & (Button.Fire | Button.Shove)) p.protection = 0;
      const busy = updateHands(this, p, buttons, pressed, TICK);
      if (!busy) {
        const state = p.gadgets[p.slot]!;
        const behaviour = GADGET_BEHAVIOURS[state.id];
        const eye = playerEye(p);
        const look = viewDir(p.yaw, p.pitch);
        behaviour.use({
          game: this, player: p, state, held: (buttons & Button.Fire) !== 0, pressed: (pressed & Button.Fire) !== 0,
          dt: TICK, eye, dir: behaviour.assisted ? assistAim(this, p, eye, look, viewTime, this.projectileSpeed(state.id)) : look, viewTime,
        });
      }
      if (!p.alive || p.ragdoll) return;
      updateReel(this, p, pressed, TICK);
    }

    const fx = effectMovement(this.balance, activeEffect(p));
    const result = stepMovement(
      p.move, frozen ? 0 : buttons, p.yaw, TICK,
      { world: this.world, pads: this.activePads(), obstacles: this.obstaclesFor(p), sticky: this.stickyZones(), ...fx, speedMul: this.speedMulOf(p) },
      this.movement,
    );
    for (const id of result.glass) breakGlass(this, id, v3(p.move.vx, p.move.vy, p.move.vz));
    if (result.bounced) this.emit({ k: 'bounce', pos: v3(round(p.move.x, 2), round(p.move.y, 2), round(p.move.z, 2)) });
  }

  /** Carried weight and mystery box effects combined. */
  private speedMulOf(p: Player): number {
    const carried = p.carry ? this.props.get(p.carry) : undefined;
    const weight = carried && p.carryMode === 'hands'
      ? Math.max(0.55, 1 - carried.mass * this.balance.movement.carrySpeedPenaltyPerKg)
      : 1;
    return weight * effectMovement(this.balance, activeEffect(p)).speedMul * (this.mode.speedMul?.(this, p) ?? 1);
  }

  private projectileSpeed(id: GadgetRuntime['id']): number {
    const cfg: object = this.balance.gadgets[id];
    return 'projectileSpeed' in cfg ? (cfg.projectileSpeed as number) : 0;
  }

  private processPlayers(): void {
    for (const p of this.players.values()) {
      if (!p.active) continue;
      p.firing = false;
      if (p.bot) {
        const cmd = think(this, p, p.bot, TICK);
        this.processInput(p, cmd);
        continue;
      }
      // One input per tick, with a small catch-up budget that cannot be abused for speed.
      p.inputCredit = Math.min(12, p.inputCredit + 1);
      const wanted = p.inputs.length > 3 ? 2 : 1;
      let count = Math.min(wanted, p.inputs.length, Math.floor(p.inputCredit));
      if (p.inputs.length === 0) {
        // A stalled connection must not leave someone frozen in mid-air.
        if (++p.starve > 20) {
          this.processInput(p, { seq: p.ack, buttons: 0, yaw: p.yaw, pitch: p.pitch, slot: p.slot, viewTime: NaN });
        }
        continue;
      }
      p.starve = 0;
      while (count-- > 0) {
        p.inputCredit--;
        this.processInput(p, p.inputs.shift()!);
      }
    }
  }

  private updateTimers(p: Player, dt: number): void {
    const c = this.balance.combat;
    p.immunity = Math.max(0, p.immunity - dt);
    // The first banana takes a moment after being knocked out.
    p.hauntCd = p.alive ? this.balance.haunt.delay : Math.max(0, p.hauntCd - dt);
    if (p.emote && ((p.emote.left -= dt) <= 0 || !p.alive || p.ragdoll)) p.emote = null;
    p.protection = Math.max(0, p.protection - dt);
    updatePower(this, p, dt);
    const rate = effectTuning(this, p)?.cooldownRate ?? 1;
    p.shoveCd = Math.max(0, p.shoveCd - dt * rate);
    for (const g of p.gadgets) {
      g.cd = Math.max(0, g.cd - dt * rate);
      g.locked = Math.max(0, g.locked - dt * rate);
      if (this.time - g.lastFired > 0.1) g.heat = Math.max(0, g.heat - this.balance.gadgets.blower.coolPerSecond * dt);
      const behaviour = GADGET_BEHAVIOURS[g.id];
      const max = behaviour.maxCharges?.(this) ?? 1;
      if (g.charges < max) {
        g.recharge += dt * rate;
        if (g.recharge >= (behaviour.rechargeTime?.(this) ?? 1)) {
          g.charges++;
          g.recharge = 0;
        }
      } else {
        g.recharge = 0;
      }
    }
    if (p.alive && p.nerves < c.maxNerves && !this.suddenDeath && this.time - p.lastDamage > c.nerveRegenDelay) {
      p.nerves = Math.min(c.maxNerves, p.nerves + c.nerveRegen * dt);
    }
    if (!p.alive && p.active) {
      if (p.bodyTimer > 0) {
        p.bodyTimer -= dt;
        if (p.bodyTimer <= 0) removeRagdoll(this, p);
      }
      if (this.mode.respawns && this.phase === 'playing') {
        p.respawnTimer -= dt;
        if (p.respawnTimer <= 0) this.spawn(p);
      }
    }
  }

  /** Sliding into people trips them; flying people bowl others over. */
  private updateBodyContact(): void {
    const c = this.balance.combat;
    for (const mover of this.players.values()) {
      if (!targetable(mover)) continue;
      const sliding = !mover.ragdoll && mover.move.slide > 0;
      if (!mover.ragdoll && !sliding) continue;
      const vel = playerVelocity(mover);
      const speed = Math.hypot(vel.x, vel.y, vel.z);
      if (speed < (sliding ? this.balance.movement.slideMinSpeed + 1 : c.bowlingMinSpeed)) continue;
      const a = playerCenter(mover);
      for (const other of this.players.values()) {
        if (other === mover || !targetable(other) || other.ragdoll) continue;
        if (this.time - (mover.contact.get(other.id) ?? -10) < 1.2) continue;
        const b = playerCenter(other);
        if (Math.hypot(a.x - b.x, a.z - b.z) > 0.85 || Math.abs(a.y - b.y) > 1.2) continue;
        if (vel.x * (b.x - a.x) + vel.z * (b.z - a.z) <= 0) continue;
        mover.contact.set(other.id, this.time);
        other.contact.set(mover.id, this.time);
        const credit = sliding ? mover.id : (mover.lastHit?.id ?? mover.id);
        applyHit(this, other, {
          attacker: credit, source: sliding ? 'slide' : 'bowling',
          damage: sliding ? 6 : 11, ragdoll: sliding ? 0.9 : 1.2,
          impulse: add(scale(v3(vel.x, 0, vel.z), 0.5), v3(0, 4, 0)),
        });
        if (sliding) {
          mover.move.slide = 0;
          mover.move.vx *= 0.4;
          mover.move.vz *= 0.4;
        } else if (mover.ragdoll) {
          const next = scale(vel, 0.65);
          mover.ragdoll.body.setLinvel(next, true);
          mover.ragdoll.prevVel = next;
        }
      }
    }
  }

  private updateCoffee(dt: number): void {
    const c = this.balance.combat;
    this.map.coffee.forEach((spot, i) => {
      if (this.coffee[i]! > 0) {
        this.coffee[i] = Math.max(0, this.coffee[i]! - dt);
        return;
      }
      for (const p of this.players.values()) {
        if (!targetable(p) || p.ragdoll || p.nerves >= c.maxNerves - 1) continue;
        if (Math.hypot(p.move.x - spot.x, p.move.z - spot.z) > 0.9 || Math.abs(p.move.y - spot.y) > 1.1) continue;
        p.nerves = Math.min(c.maxNerves, p.nerves + c.coffeeHeal);
        this.coffee[i] = c.coffeeRespawn;
        this.emit({ k: 'coffee', id: p.id, pos: v3(spot.x, spot.y, spot.z) });
        break;
      }
    });
  }

  tick(): void {
    const dt = TICK;
    this.time += dt;
    this.tickCount++;
    if (this.phase === 'lobby') return;
    this.updatePhase(dt);
    if ((this.phase as Phase) === 'lobby') return;

    for (const p of this.players.values()) this.updateTimers(p, dt);
    this.processPlayers();
    for (const p of this.players.values()) updateCarried(this, p, dt);
    pushPropsWithPlayers(this);

    const glassSpeed = this.balance.movement.glassBreakSpeed * 0.65;
    for (const p of this.players.values()) {
      if (p.ragdoll) breakGlassAhead(this, p.ragdoll.body.translation(), p.ragdoll.body.linvel(), 0.4, dt, glassSpeed);
    }
    for (const prop of this.props.values()) {
      if (prop.gone > 0 || prop.held || prop.mass < 2.5 || prop.body.isSleeping()) continue;
      breakGlassAhead(this, prop.body.translation(), prop.body.linvel(), 0.3, dt, glassSpeed);
    }

    this.physics.step();

    for (const p of this.players.values()) {
      if (p.ragdoll) updateRagdoll(this, p, dt);
      else if (targetable(p) && p.move.y < this.map.killY) knockOut(this, p, 0, 'fall', true);
    }
    for (const p of this.players.values()) this.checkBounds(p, dt);
    updateProps(this, dt);
    this.rainBananas(dt);
    updateItems(this, dt);
    this.updateBodyContact();
    this.updateCoffee(dt);
    updateBoxes(this, dt);
    updateAirlock(this, dt);
    updateCrane(this);
    if (this.phase === 'playing') this.mode.update?.(this, dt);

    for (const p of this.players.values()) {
      p.history.push({ time: this.time, x: p.move.x, y: p.move.y, z: p.move.z, h: heightOf(p.move) });
      while (p.history.length && p.history[0]!.time < this.time - HISTORY_SECONDS) p.history.shift();
    }

    if (this.phase === 'playing') {
      const winners = this.mode.checkRoundEnd(this);
      if (winners) this.endRound(winners);
    }
  }

  // ---------------------------------------------------------------- snapshots

  propState(prop: Prop): PropSnap {
    const t = prop.body.translation();
    const q = prop.body.rotation();
    return [prop.id, round(t.x), round(t.y), round(t.z), round(q.x), round(q.y), round(q.z), round(q.w)];
  }

  worldState(): { mapId: string; props: { id: number; type: string; s: PropSnap }[]; broken: number[] } {
    return {
      mapId: this.map.id,
      props: [...this.props.values()].map((p) => ({ id: p.id, type: p.type, s: this.propState(p) })),
      broken: [...this.world.broken],
    };
  }

  matchState(): MatchSnap {
    const timeLeft = this.phase === 'playing' ? Math.max(0, this.timeLeft) : Math.max(0, this.phaseTimer);
    return {
      phase: this.phase, mode: this.mode.id, timeLeft: round(timeLeft, 1), round: this.round,
      totalRounds: this.totalRounds(), suddenDeath: this.suddenDeath, winners: this.winners, event: this.event,
      ...(this.mode.teams && { teams: { score: this.teamScore, wins: this.teamWins } }),
      ...(this.party && { party: true }),
      ...(this.mode.id === 'ladder' && { ladder: [...this.players.values()].map((p): [number, number] => [p.id, p.stats.roundScore]) }),
      ...(this.mode.id === 'shuffle' && this.shuffle && { toolChange: Math.ceil(this.shuffle.left) }),
      ...(this.vote && { vote: { options: this.vote.options, counts: this.voteCounts(), left: round(Math.max(0, this.phaseTimer), 1) } }),
    };
  }

  private playerSnap(p: Player): PlayerSnap {
    const pos = p.ragdoll ? p.ragdoll.body.translation() : p.move;
    const vel = playerVelocity(p);
    let flags = 0;
    if (p.alive) flags |= PlayerFlag.Alive;
    if (p.ragdoll) flags |= PlayerFlag.Ragdoll;
    if (p.move.crouch) flags |= PlayerFlag.Crouch;
    if (p.move.slide > 0) flags |= PlayerFlag.Slide;
    if (p.move.ground) flags |= PlayerFlag.Ground;
    if (p.immunity > 0) flags |= PlayerFlag.Immune;
    if (p.firing || p.gadgets[p.slot]!.windup > 0) flags |= PlayerFlag.Firing;
    if (p.protection > 0) flags |= PlayerFlag.Protected;
    if (!p.alive && p.ragdoll) flags |= PlayerFlag.Body;
    const snap: PlayerSnap = {
      id: p.id,
      p: [round(pos.x), round(pos.y), round(pos.z)],
      v: [round(vel.x, 2), round(vel.y, 2), round(vel.z, 2)],
      yaw: round(p.yaw), pitch: round(p.pitch), f: flags, n: Math.max(0, Math.ceil(p.nerves)),
      g: p.gadgets[p.slot]!.id, carry: p.carry,
    };
    const effect = p.alive ? activeEffect(p) : null;
    if (effect) snap.fx = effect;
    if (p.emote) snap.e = p.emote.id;
    if (p.ragdoll) {
      const q = p.ragdoll.body.rotation();
      snap.q = [round(q.x), round(q.y), round(q.z), round(q.w)];
    }
    return snap;
  }

  selfState(p: Player): SelfState {
    const power = p.power;
    return {
      move: p.move,
      speedMul: this.speedMulOf(p),
      nerves: Math.max(0, Math.ceil(p.nerves)),
      alive: p.alive,
      ragdoll: !!p.ragdoll,
      slot: p.slot,
      gadgets: p.gadgets.map((g) => ({
        id: g.id, cd: round(g.cd, 2), charges: g.charges, heat: round(g.heat, 2), locked: g.locked > 0,
      })),
      carry: p.carry,
      charge: round(p.charge, 2),
      respawnIn: !p.alive && this.mode.respawns && this.phase === 'playing' ? round(Math.max(0, p.respawnTimer), 1) : -1,
      protected: p.protection > 0,
      haunt: this.isPoltergeist(p) ? round(p.hauntCd, 1) : -1,
      power: power
        ? { id: activeEffect(p), left: round(Math.max(0, power.left), 1), total: power.total }
        : null,
    };
  }

  /** Shared part of a snapshot. Clears the pending events and prop changes. */
  collectSnapshot(): Omit<Snapshot, 't' | 'time' | 'ack' | 'self'> {
    const players = [...this.players.values()].filter((p) => p.active && (p.alive || p.ragdoll)).map((p) => this.playerSnap(p));
    const props: PropSnap[] = [];
    for (const id of this.changedProps) {
      const prop = this.props.get(id);
      if (prop) props.push(this.propState(prop));
    }
    this.changedProps.clear();
    const items: ItemSnap[] = [...this.items.values()].map((i) => ({
      id: i.id, k: i.kind, owner: i.owner,
      p: [round(i.pos.x), round(i.pos.y), round(i.pos.z)],
      v: [round(i.vel.x, 2), round(i.vel.y, 2), round(i.vel.z, 2)],
    }));
    const coffee = this.coffee.flatMap((cd, i) => (cd <= 0 ? [i] : []));
    const boxes = this.settings.powerups === 'on' ? this.boxes.flatMap((cd, i) => (cd <= 0 ? [i] : [])) : [];
    const events = this.events;
    this.events = [];
    const m = this.mug;
    const mug: MugSnap | null = m ? { carrier: m.carrier, p: [round(m.pos.x), round(m.pos.y), round(m.pos.z)] } : null;
    const c = this.chair;
    const zone: ZoneSnap | null = c
      ? { p: [round(c.pos.x), round(c.pos.y), round(c.pos.z)], radius: this.balance.chair.radius, holder: c.holder, contested: c.contested, left: Math.ceil(c.left) }
      : null;
    const d = this.deadline;
    const bomb: BombSnap | null = d ? { holder: d.holder, left: round(Math.max(0, d.holder ? d.left : d.pause), 1) } : null;
    return { players, props, items, coffee, boxes, mug, zone, bomb, airlock: airlockSnap(this), ball: this.ball?.prop ?? 0, match: this.matchState(), events };
  }

  shouldSnapshot(): boolean {
    return this.tickCount % SNAPSHOT_EVERY === 0;
  }
}
