import { add, dist, normalize, scale, sub, v3 } from '../../shared/math.ts';
import type { V3 } from '../../shared/math.ts';
import { rollEffect, tuningOf } from '../../shared/powerups.ts';
import type { EffectId, EffectTuning } from '../../shared/powerups.ts';
import { roundPos } from './combat.ts';
import type { Game } from './game.ts';
import { allied, hasLineOfSight, playerSegment, playerVelocity, targetable } from './queries.ts';
import type { Player } from './types.ts';

/** The effect that currently works on a player; none while the box is still rolling. */
export function activeEffect(p: Player): EffectId | null {
  return p.power && p.power.rolling <= 0 ? p.power.id : null;
}

export function effectTuning(game: Game, p: Player): EffectTuning | null {
  const id = activeEffect(p);
  return id ? tuningOf(game.balance, id) : null;
}

/** Starts the roll. A new box replaces whatever effect the player had. */
export function openBox(game: Game, p: Player): void {
  const id = rollEffect(game.balance, game.random());
  const duration = tuningOf(game.balance, id).duration;
  p.power = { id, rolling: game.balance.powerups.rollTime, left: duration, total: duration };
}

export function updatePower(game: Game, p: Player, dt: number): void {
  const power = p.power;
  if (!power) return;
  if (power.rolling > 0) {
    power.rolling -= dt;
    if (power.rolling <= 0) game.emit({ k: 'effect', id: p.id, effect: power.id });
    return;
  }
  power.left -= dt;
  if (power.left <= 0) p.power = null;
}

export function updateBoxes(game: Game, dt: number): void {
  if (game.settings.powerups !== 'on') return;
  game.map.mystery.forEach((spot, i) => {
    if (game.boxes[i]! > 0) {
      game.boxes[i] = Math.max(0, game.boxes[i]! - dt);
      return;
    }
    if (game.phase !== 'playing') return;
    for (const p of game.players.values()) {
      if (!targetable(p) || p.ragdoll || (p.power && p.power.rolling > 0)) continue;
      if (Math.hypot(p.move.x - spot.x, p.move.z - spot.z) > 0.9 || Math.abs(p.move.y - spot.y) > 1.1) continue;
      openBox(game, p);
      game.boxes[i] = game.balance.powerups.respawn;
      game.emit({ k: 'powerup', id: p.id, pos: roundPos(v3(spot.x, spot.y, spot.z)) });
      break;
    }
  });
}

/**
 * Bends the aim of a player with aim assist towards the enemy closest to the
 * crosshair. `projectileSpeed` leads moving targets.
 */
export function assistAim(game: Game, p: Player, eye: V3, dir: V3, viewTime: number, projectileSpeed = 0): V3 {
  if (activeEffect(p) !== 'aim') return dir;
  const cfg = game.balance.powerups;
  let best: V3 | null = null;
  let bestDot = Math.cos((cfg.aimAngleDeg * Math.PI) / 180);
  for (const other of game.players.values()) {
    if (other === p || !targetable(other) || other.protection > 0 || allied(game, p.id, other.id)) continue;
    // Aim at what the player saw, just like the hit detection does.
    const seg = playerSegment(other, viewTime);
    let point = scale(add(seg.a, seg.b), 0.5);
    const distance = dist(eye, point);
    if (distance > cfg.aimRange) continue;
    const towards = normalize(sub(point, eye));
    const dot = towards.x * dir.x + towards.y * dir.y + towards.z * dir.z;
    if (dot <= bestDot || !hasLineOfSight(game, eye, point)) continue;
    if (projectileSpeed > 0) {
      const v = playerVelocity(other);
      const time = distance / projectileSpeed;
      point = add(point, v3(v.x * time, 0, v.z * time));
    }
    bestDot = dot;
    best = normalize(sub(point, eye));
  }
  return best ?? dir;
}
