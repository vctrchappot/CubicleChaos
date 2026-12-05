import type RAPIER from '@dimforge/rapier3d-compat';
import type { GadgetId, PropType } from '../../shared/content.ts';
import type { PropSpawn } from '../../shared/maps/types.ts';
import type { V3 } from '../../shared/math.ts';
import type { MoveState } from '../../shared/movement.ts';
import type { EffectId } from '../../shared/powerups.ts';
import type { HitSource, InputCmd, ItemKind, Loadout, Team } from '../../shared/protocol.ts';
import type { BotBrain } from './bots.ts';

export interface Ragdoll {
  body: RAPIER.RigidBody;
  time: number;
  duration: number;
  /** When the last struggle counted, in seconds since going down. */
  wriggled: number;
  prevVel: V3;
  lastBonk: number;
  /** How long the body has been (almost) motionless. */
  still: number;
}

export interface GadgetRuntime {
  id: GadgetId;
  cd: number;
  charges: number;
  recharge: number;
  heat: number;
  /** Overheat lock-out. */
  locked: number;
  windup: number;
  lastFired: number;
}

export interface PlayerStats {
  score: number;
  roundScore: number;
  kos: number;
  deaths: number;
  wins: number;
}

export interface Player {
  id: number;
  name: string;
  bot: BotBrain | null;
  /** False while a human player is disconnected. */
  active: boolean;
  loadout: Loadout;
  pendingLoadout: Loadout;
  /** Side in team mode, otherwise -1. */
  team: Team;
  /** Side asked for in the lobby, -1 for any. */
  wish: Team;
  /** Poltergeist: seconds until the next banana. */
  hauntCd: number;
  move: MoveState;
  yaw: number;
  pitch: number;
  slot: number;
  nerves: number;
  alive: boolean;
  ragdoll: Ragdoll | null;
  /** Get-up immunity against further ragdolls. */
  immunity: number;
  /** Spawn protection. */
  protection: number;
  lastHit: { id: number; time: number; source: HitSource } | null;
  lastDamage: number;
  gadgets: GadgetRuntime[];
  carry: number;
  carryMode: 'hands' | 'gravity';
  carryTime: number;
  charge: number;
  charging: boolean;
  shoveCd: number;
  respawnTimer: number;
  /** Mystery box effect; `rolling` counts down before it starts. */
  power: { id: EffectId; rolling: number; left: number; total: number } | null;
  /** Seconds spent outside the arena. */
  outside: number;
  /** Knock-outs without being knocked out, and in quick succession. */
  streak: number;
  multi: number;
  lastKoTime: number;
  /** Who got this player last, for revenge. */
  nemesis: number;
  emote: { id: number; left: number } | null;
  emoteTime: number;
  /** Remaining time the eliminated body stays in the world. */
  bodyTimer: number;
  reel: { point: V3; time: number; item: number } | null;
  inputs: InputCmd[];
  inputCredit: number;
  /** The usual delay between what this player sees and the server. */
  viewLag: number;
  starve: number;
  prevButtons: number;
  firing: boolean;
  ack: number;
  history: { time: number; x: number; y: number; z: number; h: number }[];
  /** Pairwise cooldowns for body contact (bowling, slide tackle). */
  contact: Map<number, number>;
  stats: PlayerStats;
}

export interface Prop {
  id: number;
  type: PropType;
  spawn: PropSpawn;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  mass: number;
  /** Player currently carrying the prop, 0 if free. */
  held: number;
  /** Last player who threw or pushed it. */
  owner: number;
  ownerTime: number;
  hitTimes: Map<number, number>;
  prevVel: V3;
  /** > 0: removed from the world, counts down to the respawn. */
  gone: number;
  /** One-shot effects (water cooler) already used. */
  spent: boolean;
  /** > 0: about to explode. */
  fuse: number;
}

export interface Item {
  id: number;
  kind: ItemKind;
  owner: number;
  pos: V3;
  vel: V3;
  age: number;
  life: number;
  traveled: number;
  /** Resting on a surface. */
  stuck: boolean;
  /** Lag compensation offset of the shooter in seconds. */
  lag: number;
  /** Walls a rubber chicken has hit so far. */
  bounces?: number;
}

export interface HitParams {
  attacker: number;
  source: HitSource;
  /** Velocity change applied to the target. */
  impulse: V3;
  damage: number;
  /** Ragdoll duration in seconds, 0 for a stumble. */
  ragdoll: number;
  stun?: number;
}
