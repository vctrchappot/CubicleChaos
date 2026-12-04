import { propRadius } from '../../shared/content.ts';
import { add, clamp, dist, dot, length, normalize, scale, segmentDistance, sub, v3 } from '../../shared/math.ts';
import type { V3 } from '../../shared/math.ts';
import { eyeOf, heightOf } from '../../shared/movement.ts';
import type { Game } from './game.ts';
import type { Player, Prop } from './types.ts';

export const PLAYER_HIT_RADIUS = 0.4;

export function playerCenter(p: Player): V3 {
  if (p.ragdoll) return p.ragdoll.body.translation();
  return v3(p.move.x, p.move.y + heightOf(p.move) / 2, p.move.z);
}

export function playerEye(p: Player): V3 {
  return v3(p.move.x, p.move.y + eyeOf(p.move), p.move.z);
}

export function playerVelocity(p: Player): V3 {
  if (p.ragdoll) return p.ragdoll.body.linvel();
  return v3(p.move.vx, p.move.vy, p.move.vz);
}

/** The vertical segment of a player's hit capsule, optionally rewound in time. */
export function playerSegment(p: Player, time?: number): { a: V3; b: V3 } {
  if (p.ragdoll) {
    const c = p.ragdoll.body.translation();
    return { a: v3(c.x, c.y - 0.35, c.z), b: v3(c.x, c.y + 0.35, c.z) };
  }
  let x = p.move.x;
  let y = p.move.y;
  let z = p.move.z;
  let h = heightOf(p.move);
  if (time !== undefined) {
    for (let i = p.history.length - 1; i >= 0; i--) {
      const s = p.history[i]!;
      if (s.time <= time + 1e-6) {
        ({ x, y, z, h } = s);
        break;
      }
    }
  }
  return { a: v3(x, y + 0.35, z), b: v3(x, y + h - 0.35, z) };
}

export function distanceToPlayer(p: Player, from: V3, to: V3, time?: number): { distance: number; s: number } {
  const seg = playerSegment(p, time);
  return segmentDistance(from, to, seg.a, seg.b);
}

export function targetable(p: Player): boolean {
  return p.alive && p.active;
}

/** Team mates: nothing one of them does can hurt or push the other. */
export function allied(game: Game, a: number, b: number): boolean {
  if (a === b) return false;
  const team = game.players.get(a)?.team ?? -1;
  return team >= 0 && game.players.get(b)?.team === team;
}

export function hasLineOfSight(game: Game, from: V3, to: V3): boolean {
  const d = dist(from, to);
  if (d < 0.01) return true;
  return !game.world.raycast(from, normalize(sub(to, from)), d - 0.05);
}

export function raycastPlayers(
  game: Game, origin: V3, dir: V3, range: number, radius: number, exclude: number, time?: number,
): { player: Player; t: number } | null {
  const end = add(origin, scale(dir, range));
  let best: { player: Player; t: number } | null = null;
  for (const p of game.players.values()) {
    // Shots and cones pass through team mates.
    if (p.id === exclude || !targetable(p) || allied(game, exclude, p.id)) continue;
    const r = distanceToPlayer(p, origin, end, time);
    if (r.distance > PLAYER_HIT_RADIUS + radius) continue;
    const t = r.s * range;
    if (!best || t < best.t) best = { player: p, t };
  }
  return best;
}

export function raycastProps(game: Game, origin: V3, dir: V3, range: number, radius: number): { prop: Prop; t: number } | null {
  let best: { prop: Prop; t: number; score: number } | null = null;
  for (const prop of game.props.values()) {
    if (prop.gone > 0 || prop.held) continue;
    const to = sub(prop.body.translation(), origin);
    const t = clamp(dot(to, dir), 0, range);
    const off = length(sub(to, scale(dir, t)));
    if (off > propRadius(prop.type) + radius) continue;
    const score = t + off * 3;
    if (!best || score < best.score) best = { prop, t, score };
  }
  return best;
}

export interface ConeHit<T> {
  target: T;
  distance: number;
  /** Direction from the cone origin to the target. */
  dir: V3;
}

function inCone(game: Game, origin: V3, dir: V3, range: number, halfAngle: number, point: V3, radius: number): { distance: number; dir: V3 } | null {
  const to = sub(point, origin);
  const distance = length(to);
  if (distance > range + radius) return null;
  const n = distance > 1e-4 ? scale(to, 1 / distance) : dir;
  const angle = Math.acos(clamp(dot(n, dir), -1, 1));
  if (angle > halfAngle + Math.atan2(radius, Math.max(distance, 0.1))) return null;
  if (!hasLineOfSight(game, origin, point)) return null;
  return { distance, dir: n };
}

export function playersInCone(game: Game, origin: V3, dir: V3, range: number, halfAngle: number, exclude: number): ConeHit<Player>[] {
  const result: ConeHit<Player>[] = [];
  for (const p of game.players.values()) {
    if (p.id === exclude || !targetable(p) || allied(game, exclude, p.id)) continue;
    const seg = playerSegment(p);
    for (const point of [playerCenter(p), seg.a, seg.b]) {
      const hit = inCone(game, origin, dir, range, halfAngle, point, PLAYER_HIT_RADIUS);
      if (hit) {
        result.push({ target: p, ...hit });
        break;
      }
    }
  }
  return result;
}

export function propsInCone(game: Game, origin: V3, dir: V3, range: number, halfAngle: number): ConeHit<Prop>[] {
  const result: ConeHit<Prop>[] = [];
  for (const prop of game.props.values()) {
    if (prop.gone > 0 || prop.held) continue;
    const hit = inCone(game, origin, dir, range, halfAngle, prop.body.translation(), propRadius(prop.type));
    if (hit) result.push({ target: prop, ...hit });
  }
  return result;
}
