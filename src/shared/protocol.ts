import type { Balance } from './balance.ts';
import type { FigureId, GadgetId } from './content.ts';
import type { EventId } from './events.ts';
import type { V3 } from './math.ts';
import type { MoveState } from './movement.ts';
import type { EffectId } from './powerups.ts';

export const PROTOCOL_VERSION = 9;
export const TICK_RATE = 60;
export const TICK = 1 / TICK_RATE;
/** Snapshots are sent every n-th simulation tick. */
export const SNAPSHOT_EVERY = 2;
export const MAX_PLAYERS = 12;
/** Longest chat message, in characters. */
export const CHAT_LENGTH = 140;

export const MODE_IDS = ['ffa', 'lms', 'teams', 'mug', 'chair', 'deadline', 'ball', 'ladder', 'shuffle'] as const;
export type ModeId = (typeof MODE_IDS)[number];
export const MODE_NAMES: Record<ModeId, string> = {
  ffa: 'Free for All', lms: 'Last Man Standing', teams: 'Abteilungskampf', mug: 'Goldene Tasse', chair: 'Chefsessel', deadline: 'Deadline', ball: 'Büroball', ladder: 'Karriereleiter', shuffle: 'Werkzeugwechsel',
};
/** Each mode has its own sensible round length. */
export const ROUND_TIME: Record<ModeId, number> = { ffa: 80, lms: 60, teams: 90, mug: 90, chair: 100, deadline: 90, ball: 120, ladder: 180, shuffle: 90 };
/** 0 or 1 in team mode, -1 for none (or "surprise me" as a choice). */
export type Team = -1 | 0 | 1;
export type Phase = 'lobby' | 'countdown' | 'playing' | 'roundEnd' | 'matchEnd';
export type Loadout = [GadgetId, GadgetId];

export interface MatchSettings {
  /** 'party' picks modes and arenas by itself; 'custom' uses the settings below. */
  kind: 'party' | 'custom';
  /** Party only: how many rounds the playlist has. */
  partyRounds: number;
  mode: ModeId;
  /** An arena id, 'rotate' (changes every round) or 'random'. */
  mapId: string;
  /** Random round events. */
  events: 'on' | 'off';
  /** Mystery boxes with random effects. */
  powerups: 'on' | 'off';
  /** FFA: number of rounds. */
  rounds: number;
  /** LMS: round wins needed. */
  winsNeeded: number;
  roundTime: number;
  bots: number;
  botSkill: 'easy' | 'normal' | 'hard';
}

export interface InputCmd {
  seq: number;
  buttons: number;
  yaw: number;
  pitch: number;
  slot: number;
  /** Server time of the world the player was looking at (lag compensation). */
  viewTime: number;
}

export type ClientMessage =
  | { t: 'hello'; v: number; name: string; token: string; loadout: Loadout; figure?: FigureId }
  | { t: 'figure'; figure: FigureId }
  | { t: 'team'; team: Team }
  | { t: 'in'; c: InputCmd }
  | { t: 'loadout'; loadout: Loadout }
  /** Strike a pose: dance, wave or laugh. */
  | { t: 'emote'; e: number }
  /** Party only: which of the three suggestions comes next. */
  | { t: 'vote'; i: number }
  /** Poltergeist: drop a banana next to this player. */
  | { t: 'haunt'; target: number }
  | { t: 'settings'; settings: Partial<MatchSettings> }
  | { t: 'start' }
  | { t: 'abort' }
  /** Host only: remove, knock out, lock out or let back in. */
  | { t: 'kick'; id: number }
  | { t: 'kill'; id: number }
  | { t: 'ban'; id: number }
  | { t: 'unban'; ban: number }
  | { t: 'ping'; ts: number; rtt?: number }
  | { t: 'chat'; text: string };

export interface LobbyPlayer {
  id: number;
  name: string;
  color: string;
  figure: FigureId;
  /** Assigned side during a team match, otherwise the wish for the next one. */
  team: Team;
  bot: boolean;
  host: boolean;
  connected: boolean;
  loadout: Loadout;
  score: number;
  kos: number;
  deaths: number;
  wins: number;
  ping: number;
  /** Whether the host can lock this player's device out. */
  bannable: boolean;
}

export interface GadgetSlotState {
  id: GadgetId;
  /** Seconds until usable again. */
  cd: number;
  charges: number;
  /** 0..1, only used by gadgets that overheat. */
  heat: number;
  locked: boolean;
}

export interface SelfState {
  move: MoveState;
  speedMul: number;
  nerves: number;
  alive: boolean;
  ragdoll: boolean;
  slot: number;
  gadgets: GadgetSlotState[];
  carry: number;
  charge: number;
  respawnIn: number;
  protected: boolean;
  /** Mystery box effect; the id stays null while the box is still rolling. */
  power: { id: EffectId | null; left: number; total: number } | null;
  /** Poltergeist: seconds until the next banana, -1 while not one. */
  haunt: number;
}

export const PlayerFlag = {
  Alive: 1,
  Ragdoll: 2,
  Crouch: 4,
  Slide: 8,
  Ground: 16,
  Immune: 32,
  Firing: 64,
  Protected: 128,
  /** Eliminated but the body is still tumbling around. */
  Body: 256,
} as const;

export interface PlayerSnap {
  id: number;
  p: [number, number, number];
  v: [number, number, number];
  yaw: number;
  pitch: number;
  f: number;
  n: number;
  g: GadgetId;
  carry: number;
  /** Active mystery box effect. */
  fx?: EffectId;
  /** Running emote, see EMOTES. */
  e?: number;
  /** Ragdoll body orientation. */
  q?: [number, number, number, number];
}

/** id, x, y, z, qx, qy, qz, qw */
export type PropSnap = [number, number, number, number, number, number, number, number];

export type ItemKind = 'fist' | 'plunger' | 'banana' | 'pad' | 'puddle' | 'stamp' | 'glueshot' | 'glue' | 'cake' | 'chicken';

export interface ItemSnap {
  id: number;
  k: ItemKind;
  p: [number, number, number];
  v: [number, number, number];
  owner: number;
}

export interface MatchSnap {
  phase: Phase;
  mode: ModeId;
  timeLeft: number;
  round: number;
  totalRounds: number;
  suddenDeath: boolean;
  winners: number[];
  /** Twist of the current round. */
  event: EventId | null;
  /** Team mode: points of this round and rounds won. */
  teams?: { score: [number, number]; wins: [number, number] };
  /** Karriereleiter: steps climbed this round, per player id. */
  ladder?: [number, number][];
  /** Werkzeugwechsel: seconds until everybody gets the next tool. */
  toolChange?: number;
  /** Playing the party playlist. */
  party?: boolean;
  /** Party only, after the scoreboard: choose what comes next. */
  vote?: { options: RoundChoice[]; counts: number[]; left: number };
}

/** One entry of the party playlist. */
export interface RoundChoice {
  mode: ModeId;
  mapId: string;
}

/** Golden mug mode: who carries it, or where it stands. */
export interface MugSnap {
  carrier: number;
  p: [number, number, number];
}

/** Chefsessel mode: where the seat stands, who holds it and when it moves on. */
export interface ZoneSnap {
  p: [number, number, number];
  radius: number;
  /** Player scoring right now, 0 if empty or contested. */
  holder: number;
  contested: boolean;
  left: number;
}

/** Deadline mode: who carries it and how long is left. `holder` is 0 between two. */
export interface BombSnap {
  holder: number;
  left: number;
}

/** An airlock that is about to open or is open. */
export interface AirlockSnap {
  i: number;
  open: boolean;
  left: number;
}

export type StreakKind = 'first' | 'double' | 'triple' | 'spree' | 'unstoppable' | 'boss' | 'revenge' | 'shutdown';

export const EMOTES = ['Tanzen', 'Winken', 'Auslachen'] as const;

export interface Snapshot {
  t: 's';
  time: number;
  ack: number;
  self: SelfState | null;
  players: PlayerSnap[];
  props: PropSnap[];
  items: ItemSnap[];
  /** Indices of coffee pickups that are currently available. */
  coffee: number[];
  /** Indices of mystery boxes that are currently available. */
  boxes: number[];
  mug: MugSnap | null;
  zone: ZoneSnap | null;
  bomb: BombSnap | null;
  airlock: AirlockSnap | null;
  /** Büroball: prop id of the ball, 0 without one. */
  ball: number;
  match: MatchSnap;
  events: GameEvent[];
}

export type HitSource = GadgetId | 'shove' | 'prop' | 'explosion' | 'bowling' | 'fall' | 'impact' | 'drain' | 'slide' | 'bounds' | 'host' | 'deadline' | 'airlock' | 'crane';

export type GameEvent =
  | { k: 'ladder'; id: number; step: number; up: boolean }
  | { k: 'tool'; tool: GadgetId }
  /** A cake burst; `faces` are the players who got cream in theirs. */
  | { k: 'splat'; pos: V3; faces: number[]; time: number }
  /** A rubber chicken bounced off something. */
  | { k: 'cluck'; pos: V3 }
  | { k: 'hit'; target: number; attacker: number; source: HitSource; damage: number; pos: V3; ragdoll: boolean }
  | { k: 'ko'; victim: number; killer: number; source: HitSource; ringout: boolean }
  | { k: 'use'; id: number; gadget: GadgetId | 'shove' | 'throw' | 'grab'; pos: V3; dir: V3; end?: V3 }
  | { k: 'glass'; id: number; dir: V3 }
  | { k: 'bonk'; pos: V3; power: number; ceiling: boolean; id: number }
  | { k: 'boom'; pos: V3; radius: number }
  | { k: 'splash'; pos: V3 }
  | { k: 'slip'; id: number; pos: V3 }
  | { k: 'bounce'; pos: V3 }
  | { k: 'deflect'; pos: V3 }
  | { k: 'coffee'; id: number; pos: V3 }
  /** `id` stamped `target`; a and b are the places they now stand. */
  | { k: 'swap'; id: number; target: number; a: V3; b: V3 }
  | { k: 'mug'; id: number; state: 'taken' | 'dropped' | 'home'; pos: V3 }
  /** The Chefsessel moved on, or somebody new sits on it. */
  | { k: 'zone'; state: 'moved' | 'taken'; id: number; pos: V3 }
  /** The deadline changed hands (from 0: freshly handed out). */
  | { k: 'bomb'; id: number; from: number; pos: V3 }
  /** A knock-out worth announcing. */
  | { k: 'streak'; id: number; victim: number; kind: StreakKind }
  | { k: 'door'; id: number; open: boolean }
  /** Büroball: `team` scored; `id` is who did it, 0 if nobody on that side. */
  | { k: 'goal'; team: 0 | 1; id: number; pos: V3 }
  /** A Poltergeist dropped something. */
  | { k: 'haunt'; id: number; pos: V3 }
  | { k: 'powerup'; id: number; pos: V3 }
  | { k: 'effect'; id: number; effect: EffectId }
  | { k: 'spawn'; id: number; pos: V3 }
  | { k: 'countdown'; n: number }
  | { k: 'round'; type: 'start' | 'end' | 'sudden' };

export type ServerMessage =
  | { t: 'welcome'; id: number; token: string; host: boolean; balance: Balance; urls: string[]; time: number }
  | { t: 'lobby'; players: LobbyPlayer[]; settings: MatchSettings; hostId: number; phase: Phase; bans: { id: number; name: string }[] }
  /** Complete world state, sent on join and whenever a round resets. */
  | { t: 'world'; mapId: string; props: { id: number; type: string; s: PropSnap }[]; broken: number[] }
  | Snapshot
  | { t: 'pong'; ts: number; time: number }
  /** `old`: said before this player arrived. */
  | { t: 'chat'; id: number; name: string; color: string; text: string; old?: boolean }
  /** `replaced`: another tab of the same browser took over the seat. */
  | { t: 'error'; message: string; fatal: boolean; replaced?: boolean };
