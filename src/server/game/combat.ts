import { add, clamp, length, scale, v3 } from '../../shared/math.ts';
import type { V3 } from '../../shared/math.ts';
import { Button, CROUCH_HEIGHT, STAND_HEIGHT, createMoveState, heightOf, isSpaceFree } from '../../shared/movement.ts';
import type { HitSource, StreakKind } from '../../shared/protocol.ts';
import { WRIGGLE_GAP } from '../anticheat.ts';
import type { Game } from './game.ts';
import { activeEffect, effectTuning } from './powerups.ts';
import { dropCarried } from './hands.ts';
import { RAGDOLL_HALF, RAGDOLL_RADIUS } from './physics.ts';
import { allied, playerCenter, playerVelocity, targetable } from './queries.ts';
import type { HitParams, Player } from './types.ts';

export const roundPos = (p: V3): V3 => v3(Math.round(p.x * 100) / 100, Math.round(p.y * 100) / 100, Math.round(p.z * 100) / 100);

/**
 * Central entry point for everything that hurts or shoves a player. Anti-stunlock
 * rules (get-up immunity, reduced follow-up knockback) are enforced here so no
 * single gadget has to care about them.
 */
export function applyHit(game: Game, target: Player, hit: HitParams): boolean {
  if (!target.alive || !target.active) return false;
  const self = hit.attacker === target.id;
  if (target.protection > 0 && !self) return false;
  if (allied(game, hit.attacker, target.id)) return false;
  if (activeEffect(target) === 'invincible') return false;
  const c = game.balance.combat;

  let knockback = 1 + (1 - target.nerves / c.maxNerves) * c.lowNervesKnockbackBonus + game.knockbackBonus;
  let damage = game.phase === 'playing' ? hit.damage * (game.mode.damageMul?.(game) ?? 1) : 0;
  let ragdoll = hit.ragdoll;
  const effect = activeEffect(target);
  knockback *= effectTuning(game, target)?.knockbackMul ?? 1;
  if (game.event === 'bouncy') knockback *= game.balance.events.bouncyKnockback;
  if (effect === 'steady') ragdoll = 0;
  // Clinging to the prize: harder to push around while carrying it.
  if (game.mug?.carrier === target.id) knockback *= game.balance.mug.carrierKnockbackMul;
  if (target.immunity > 0) {
    knockback *= c.immunityKnockbackMul;
    damage *= c.immunityDamageMul;
    ragdoll = 0;
  } else if (target.ragdoll) {
    knockback *= c.ragdollKnockbackMul;
    damage *= c.ragdollDamageMul;
    ragdoll = 0;
  }

  const dv = scale(hit.impulse, knockback);
  const strength = length(dv);
  if (ragdoll > 0 || strength > 6) dropCarried(game, target);
  if (ragdoll > 0 || strength > game.balance.mug.dropStrength) game.mode.disrupt?.(game, target);
  stopReel(game, target);
  target.emote = null;
  for (const g of target.gadgets) g.windup = 0;

  if (target.ragdoll) {
    const body = target.ragdoll.body;
    const next = add(body.linvel(), dv);
    body.setLinvel(next, true);
    target.ragdoll.prevVel = next;
  } else if (ragdoll > 0) {
    startRagdoll(game, target, add(playerVelocity(target), dv), ragdoll);
  } else {
    const m = target.move;
    m.vx += dv.x;
    m.vy += dv.y;
    m.vz += dv.z;
    m.slide = 0;
    m.stun = Math.max(m.stun, hit.stun ?? Math.min(0.5, strength * 0.035));
    if (dv.y > 1) m.ground = false;
  }

  if (!self && hit.attacker) target.lastHit = { id: hit.attacker, time: game.time, source: hit.source };
  if (damage > 0) {
    target.nerves -= damage;
    target.lastDamage = game.time;
  }
  game.emit({
    k: 'hit', target: target.id, attacker: hit.attacker, source: hit.source,
    damage: Math.round(damage), pos: roundPos(playerCenter(target)), ragdoll: ragdoll > 0,
  });
  const attacker = self ? undefined : game.players.get(hit.attacker);
  if (attacker) game.mode.onHit?.(game, target, attacker);
  if (target.nerves <= 0) knockOut(game, target, hit.attacker, hit.source, false);
  return true;
}

export function stopReel(game: Game, p: Player): void {
  if (!p.reel) return;
  game.items.delete(p.reel.item);
  p.reel = null;
}

export function startRagdoll(game: Game, p: Player, velocity: V3, duration: number): void {
  if (p.ragdoll) return;
  const m = p.move;
  const half = RAGDOLL_HALF + RAGDOLL_RADIUS;
  const center = v3(m.x, m.y + Math.max(heightOf(m) / 2, half) + 0.02, m.z);
  const speed = Math.hypot(velocity.x, velocity.z);
  const spinScale = clamp(speed * 0.35, 1.5, 7);
  const r = game.random;
  // Tumble in the direction of travel, with a bit of chaos.
  const spin = speed > 0.5
    ? v3((velocity.z / speed) * spinScale + (r() - 0.5) * 3, (r() - 0.5) * 4, (-velocity.x / speed) * spinScale + (r() - 0.5) * 3)
    : v3((r() - 0.5) * 6, (r() - 0.5) * 4, (r() - 0.5) * 6);
  const body = game.physics.createRagdoll(center, velocity, spin);
  p.ragdoll = { body, time: 0, duration: Math.min(duration, game.balance.combat.maxRagdoll), wriggled: -1, prevVel: { ...velocity }, lastBonk: 0, still: 0 };
  m.slide = 0;
}

export function removeRagdoll(game: Game, p: Player): void {
  if (!p.ragdoll) return;
  game.physics.remove(p.ragdoll.body);
  p.ragdoll = null;
}

/** Puts a ragdolled player back on their feet, if there is room. */
function standUp(game: Game, p: Player): boolean {
  const body = p.ragdoll!.body;
  const c = body.translation();
  const v = body.linvel();
  const offsets = [[0, 0], [0.45, 0], [-0.45, 0], [0, 0.45], [0, -0.45], [0.9, 0], [-0.9, 0], [0, 0.9], [0, -0.9]] as const;
  for (const dy of [-0.3, 0, 0.3, 0.6, 1, -0.7]) {
    for (const [dx, dz] of offsets) {
      const x = c.x + dx;
      const z = c.z + dz;
      const y = c.y - 0.35 + dy;
      if (!isSpaceFree(game.world, x, y, z, CROUCH_HEIGHT)) continue;
      removeRagdoll(game, p);
      const m = createMoveState(x, y, z);
      m.vx = v.x * 0.4;
      m.vz = v.z * 0.4;
      m.vy = Math.min(0, v.y);
      m.crouch = !isSpaceFree(game.world, x, y, z, STAND_HEIGHT);
      m.prev = p.prevButtons;
      p.move = m;
      p.immunity = game.balance.combat.immunityTime;
      return true;
    }
  }
  return false;
}

export function updateRagdoll(game: Game, p: Player, dt: number): void {
  const rag = p.ragdoll!;
  const c = game.balance.combat;
  const pos = rag.body.translation();
  const vel = rag.body.linvel();
  rag.time += dt;
  // Keep the move state in sync so cameras, bots and recovery have a position.
  p.move.x = pos.x;
  p.move.y = pos.y - 0.8;
  p.move.z = pos.z;
  p.move.vx = vel.x;
  p.move.vy = vel.y;
  p.move.vz = vel.z;

  // A sudden velocity change (beyond gravity) is an impact.
  const dvx = vel.x - rag.prevVel.x;
  const dvy = vel.y - rag.prevVel.y + game.movement.gravity * dt;
  const dvz = vel.z - rag.prevVel.z;
  const impact = Math.hypot(dvx, dvy, dvz);
  if (impact > c.impactMinDeltaV && game.time - rag.lastBonk > 0.2) {
    rag.lastBonk = game.time;
    const ceiling = dvy < -5 && rag.prevVel.y > 3;
    game.emit({ k: 'bonk', pos: roundPos(pos), power: Math.round(impact * 10) / 10, ceiling, id: p.id });
    if (p.alive && game.phase === 'playing') {
      p.nerves -= Math.min(c.impactMaxDamage, (impact - c.impactMinDeltaV) * c.impactDamagePerDeltaV);
      p.lastDamage = game.time;
    }
  }
  rag.prevVel = vel;

  if (pos.y < game.map.killY) {
    if (p.alive) knockOut(game, p, 0, 'fall', true);
    removeRagdoll(game, p);
    p.bodyTimer = 0;
    return;
  }
  if (!p.alive) return;
  if (p.nerves <= 0) {
    knockOut(game, p, 0, 'impact', false);
    return;
  }

  const speed = length(vel);
  const done = rag.time >= rag.duration;
  const grounded = !!game.world.raycast(pos, v3(0, -1, 0), 1.25);
  // Bodies resting on furniture have no static ground below, so stillness counts too.
  rag.still = speed < 1.2 ? rag.still + dt : 0;
  const settled = (grounded && speed < 5) || rag.still > 0.25;
  if ((done && settled) || (rag.time > c.maxRagdoll + 1.5 && grounded) || rag.time > c.maxRagdoll + 3) {
    if (!standUp(game, p) && rag.time > c.maxRagdoll + 4) {
      removeRagdoll(game, p);
      game.placeAtSpawn(p);
    }
  }
}

/** Mashing jump shortens the ragdoll a little. A macro gets no further than a quick thumb. */
export function wriggle(game: Game, p: Player, pressed: number): void {
  if (p.ragdoll && pressed & Button.Jump && p.ragdoll.time - p.ragdoll.wriggled >= WRIGGLE_GAP) {
    p.ragdoll.wriggled = p.ragdoll.time;
    p.ragdoll.duration = Math.max(game.balance.combat.minRagdoll, p.ragdoll.duration - game.balance.combat.wriggleStep);
  }
}

export function knockOut(game: Game, victim: Player, killerId: number, source: HitSource, ringout: boolean): void {
  if (!victim.alive) return;
  const c = game.balance.combat;
  // Being removed by the host is not part of the game: no points either way.
  const byHost = source === 'host';
  let killer = killerId !== victim.id ? game.players.get(killerId) : undefined;
  if (!killer && !byHost && victim.lastHit && game.time - victim.lastHit.time <= c.killCreditWindow) {
    killer = game.players.get(victim.lastHit.id);
    if (killer) source = victim.lastHit.source;
  }
  dropCarried(game, victim);
  stopReel(game, victim);
  if (!victim.ragdoll && !ringout) startRagdoll(game, victim, add(playerVelocity(victim), v3(0, 5, 0)), c.maxRagdoll);
  victim.alive = false;
  victim.power = null;
  victim.nerves = 0;
  victim.bodyTimer = 2.6;
  victim.respawnTimer = c.respawnTime;
  victim.immunity = 0;
  if (game.phase === 'playing' && !byHost) {
    victim.stats.deaths++;
    if (killer) killer.stats.kos++;
    game.mode.onKnockOut(game, victim, killer ?? null, ringout);
  }
  game.emit({ k: 'ko', victim: victim.id, killer: killer?.id ?? 0, source, ringout });
  if (game.phase === 'playing' && !byHost) trackStreaks(game, victim, killer ?? null);
}

/** Knock-outs in a row, in quick succession, revenge: whatever is worth shouting about. */
function trackStreaks(game: Game, victim: Player, killer: Player | null): void {
  const ended = victim.streak;
  victim.streak = 0;
  victim.multi = 0;
  if (!killer) return;
  killer.streak++;
  killer.multi = game.time - killer.lastKoTime < 4 ? killer.multi + 1 : 1;
  killer.lastKoTime = game.time;
  const revenge = killer.nemesis === victim.id;
  if (revenge) killer.nemesis = 0;
  victim.nemesis = killer.id;
  const first = !game.firstBlood;
  game.firstBlood = true;
  const n = killer.streak;
  // Only the biggest news gets shouted.
  const kind: StreakKind | null = n === 3 ? 'spree' : n === 5 ? 'unstoppable' : n >= 7 && n % 2 === 1 ? 'boss'
    : killer.multi === 2 ? 'double' : killer.multi >= 3 ? 'triple'
    : ended >= 3 ? 'shutdown' : revenge ? 'revenge' : first ? 'first' : null;
  if (kind) game.emit({ k: 'streak', id: killer.id, victim: victim.id, kind });
  // Bots like to rub it in, when nobody is close enough to punish it.
  const busy = [...game.players.values()].some((p) => p !== killer && targetable(p) && Math.hypot(p.move.x - killer.move.x, p.move.z - killer.move.z) < 7);
  if (killer.bot && !busy && game.random() < 0.3) game.emote(killer.id, game.random() < 0.5 ? 0 : 2);
}
