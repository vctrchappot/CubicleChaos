import type { Airlock } from '../../shared/maps/types.ts';
import { add, normalize, scale, v3 } from '../../shared/math.ts';
import type { V3 } from '../../shared/math.ts';
import { PLAYER_RADIUS } from '../../shared/movement.ts';
import type { AirlockSnap } from '../../shared/protocol.ts';
import { knockOut, removeRagdoll, roundPos } from './combat.ts';
import type { Game } from './game.ts';
import { activeEffect } from './powerups.ts';
import { playerCenter, targetable } from './queries.ts';

/*
 * Airlocks: every so often one door of the arena warns, opens and drags
 * everything nearby into space. Walls give cover, sprinting away just wins.
 */

export interface AirlockState {
  stage: 'idle' | 'warn' | 'open';
  /** Which door is next or running. */
  i: number;
  /** Seconds left in this stage. */
  left: number;
}

export function createAirlock(game: Game): AirlockState | null {
  return game.map.airlocks?.length ? { stage: 'idle', i: -1, left: game.balance.airlock.firstDelay } : null;
}

export function airlockSnap(game: Game): AirlockSnap | null {
  const a = game.airlock;
  return a && a.stage !== 'idle' ? { i: a.i, open: a.stage === 'open', left: Math.ceil(a.left * 10) / 10 } : null;
}

/** The point in the middle of a doorway, at chest height. */
export const doorway = (door: Airlock): V3 => v3(door.x, door.y + 1, door.z);

/** How far `pos` is past the door, seen from inside. Negative means indoors. */
const beyond = (door: Airlock, pos: { x: number; z: number }): number => (pos.x - door.x) * door.dx + (pos.z - door.z) * door.dz;

const inFrame = (door: Airlock, pos: { x: number; z: number }): boolean =>
  Math.abs((pos.x - door.x) * door.dz - (pos.z - door.z) * door.dx) < door.w / 2 + PLAYER_RADIUS;

function setDoor(game: Game, i: number, open: boolean): void {
  const pane = game.map.airlocks![i]!.pane;
  if (open) game.world.broken.add(pane);
  else game.world.broken.delete(pane);
  game.physics.setGlass(pane, !open);
  game.emit({ k: 'door', id: i, open });
  for (const prop of game.props.values()) if (prop.gone <= 0) prop.body.wakeUp();
}

/** Anybody standing in a closing door ends up on one side of it. */
function close(game: Game, i: number): void {
  const door = game.map.airlocks![i]!;
  for (const p of game.players.values()) {
    if (!targetable(p) || p.ragdoll || !inFrame(door, p.move)) continue;
    const d = beyond(door, p.move);
    if (d < -PLAYER_RADIUS - 0.1) continue;
    if (d > 0) {
      spaced(game, p.id);
      continue;
    }
    p.move.x -= door.dx * (d + PLAYER_RADIUS + 0.1);
    p.move.z -= door.dz * (d + PLAYER_RADIUS + 0.1);
  }
  setDoor(game, i, false);
}

function spaced(game: Game, id: number): void {
  const p = game.players.get(id)!;
  const where = roundPos(playerCenter(p));
  if (game.phase === 'playing') knockOut(game, p, 0, 'airlock', true);
  else p.alive = false;
  game.emit({ k: 'bounce', pos: where });
  removeRagdoll(game, p);
  p.bodyTimer = 0;
}

/** Direction and strength of the draught at `pos`, or null where it cannot be felt. */
function draught(game: Game, door: Airlock, pos: V3): { dir: V3; strength: number } | null {
  const cfg = game.balance.airlock;
  const flat = Math.hypot(pos.x - door.x, pos.z - door.z);
  if (flat > cfg.reach) return null;
  const out = beyond(door, pos);
  if (out <= 0) {
    // Walls give cover: there has to be a free line to the opening.
    const mouth = v3(door.x - door.dx * 0.3, door.y + 1, door.z - door.dz * 0.3);
    const to = v3(mouth.x - pos.x, mouth.y - pos.y, mouth.z - pos.z);
    const length = Math.hypot(to.x, to.y, to.z);
    if (length > 0.5 && game.world.raycast(pos, normalize(to), length - 0.2, true)) return null;
  }
  const target = v3(door.x + door.dx * 1.5, door.y + 1, door.z + door.dz * 1.5);
  const dir = normalize(v3(target.x - pos.x, (target.y - pos.y) * 0.35, target.z - pos.z));
  return { dir, strength: 1 - 0.5 * (flat / cfg.reach) };
}

function suck(game: Game, door: Airlock, dt: number): void {
  const cfg = game.balance.airlock;
  for (const p of game.players.values()) {
    if (!p.ragdoll && !targetable(p)) continue;
    const pos = playerCenter(p);
    if (targetable(p) && beyond(door, pos) > 0.7) {
      spaced(game, p.id);
      continue;
    }
    if (p.protection > 0 || activeEffect(p) === 'invincible') continue;
    const wind = draught(game, door, pos);
    if (!wind) continue;
    const gain = cfg.pull * wind.strength * dt;
    if (p.ragdoll) {
      const body = p.ragdoll.body;
      const next = add(body.linvel(), scale(wind.dir, gain));
      body.setLinvel(next, true);
      p.ragdoll.prevVel = next;
    } else {
      const m = p.move;
      m.vx += wind.dir.x * gain;
      m.vz += wind.dir.z * gain;
      m.stun = Math.max(m.stun, 0.12);
      m.slide = 0;
    }
  }
  for (const prop of game.props.values()) {
    if (prop.gone > 0 || prop.held) continue;
    const wind = draught(game, door, prop.body.translation());
    if (!wind) continue;
    const v = prop.body.linvel();
    const gain = cfg.propPull * wind.strength * dt;
    const next = { x: v.x + wind.dir.x * gain, y: v.y + 6 * dt, z: v.z + wind.dir.z * gain };
    prop.body.setLinvel(next, true);
    prop.prevVel = next;
  }
}

/** Preferably where something is going on, but never the same door twice in a row. */
function nextDoor(game: Game, last: number): number {
  const weights = game.map.airlocks!.map((door, i) => {
    if (i === last) return 0;
    const near = [...game.players.values()].filter((p) => targetable(p) && Math.hypot(p.move.x - door.x, p.move.z - door.z) < game.balance.airlock.reach).length;
    return 0.4 + near * near;
  });
  let pick = game.random() * weights.reduce((a, b) => a + b, 0);
  return Math.max(0, weights.findIndex((w) => w > 0 && (pick -= w) <= 0));
}

export function updateAirlock(game: Game, dt: number): void {
  const a = game.airlock;
  if (!a) return;
  const cfg = game.balance.airlock;
  if (game.phase !== 'playing') {
    // Round over: shut whatever is open.
    if (a.stage === 'open') setDoor(game, a.i, false);
    a.stage = 'idle';
    return;
  }
  a.left -= dt;
  if (a.stage === 'open') suck(game, game.map.airlocks![a.i]!, dt);
  if (a.left > 0) return;
  if (a.stage === 'idle') {
    a.i = nextDoor(game, a.i);
    a.stage = 'warn';
    a.left = cfg.warn;
  } else if (a.stage === 'warn') {
    a.stage = 'open';
    a.left = cfg.open;
    setDoor(game, a.i, true);
  } else {
    a.stage = 'idle';
    a.left = cfg.interval;
    close(game, a.i);
  }
}
