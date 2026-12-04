import { PROP_HALF_HEIGHT, propRadius } from '../../shared/content.ts';
import { add, clamp, dist, dot, length, normalize, scale, sub, v3 } from '../../shared/math.ts';
import type { V3 } from '../../shared/math.ts';
import { PLAYER_RADIUS, heightOf } from '../../shared/movement.ts';
import { applyHit, roundPos } from './combat.ts';
import type { Game } from './game.ts';
import { dropCarried } from './hands.ts';
import { addPuddle } from './items.ts';
import { BodyType } from './physics.ts';
import { PLAYER_HIT_RADIUS, distanceToPlayer, playerCenter, playerVelocity, targetable } from './queries.ts';
import type { Prop } from './types.ts';

export function breakGlass(game: Game, id: number, dir: V3): void {
  if (game.world.broken.has(id) || game.map.glass[id]!.armored) return;
  game.world.broken.add(id);
  game.physics.setGlass(id, false);
  game.emit({ k: 'glass', id, dir: roundPos(normalize(dir)) });
  // Anything resting against the pane must notice it is gone.
  for (const prop of game.props.values()) if (prop.gone <= 0) prop.body.wakeUp();
}

/** Shatters panes that a fast body is about to run into. */
export function breakGlassAhead(game: Game, pos: V3, vel: V3, radius: number, dt: number, minSpeed: number): void {
  const reach = dt * 1.8;
  for (const g of game.map.glass) {
    if (game.world.broken.has(g.glass)) continue;
    const thinX = g.x1 - g.x0 < g.z1 - g.z0;
    if (Math.abs(thinX ? vel.x : vel.z) < minSpeed) continue;
    const nx = pos.x + vel.x * reach;
    const ny = pos.y + vel.y * reach;
    const nz = pos.z + vel.z * reach;
    if (
      Math.min(pos.x, nx) - radius < g.x1 && Math.max(pos.x, nx) + radius > g.x0 &&
      Math.min(pos.y, ny) - radius < g.y1 && Math.max(pos.y, ny) + radius > g.y0 &&
      Math.min(pos.z, nz) - radius < g.z1 && Math.max(pos.z, nz) + radius > g.z0
    ) breakGlass(game, g.glass, vel);
  }
}

export function explode(game: Game, prop: Prop): void {
  if (prop.gone > 0) return;
  const cfg = game.balance.props.gascan;
  const center = { ...prop.body.translation() };
  if (prop.held) {
    const holder = game.players.get(prop.held);
    if (holder) dropCarried(game, holder);
  }
  const attacker = game.time - prop.ownerTime < 6 ? prop.owner : 0;
  removeProp(game, prop, 18);
  game.emit({ k: 'boom', pos: roundPos(center), radius: cfg.explodeRadius });

  for (const p of game.players.values()) {
    if (!targetable(p)) continue;
    const c = playerCenter(p);
    const d = dist(c, center);
    if (d > cfg.explodeRadius) continue;
    if (d > 0.6 && game.world.raycast(center, normalize(sub(c, center)), d - 0.3, true)) continue;
    const falloff = 1 - (d / cfg.explodeRadius) * 0.6;
    const out = normalize(add(sub(c, center), v3(0, 0.6, 0)));
    applyHit(game, p, {
      attacker, source: 'explosion', damage: cfg.explodeDamage * falloff, ragdoll: 1.8,
      impulse: scale(out, cfg.explodeKnockback * falloff),
    });
  }
  for (const other of game.props.values()) {
    if (other.gone > 0 || other.held) continue;
    const to = sub(other.body.translation(), center);
    const d = length(to);
    if (d > cfg.explodeRadius) continue;
    const falloff = 1 - (d / cfg.explodeRadius) * 0.6;
    const push = scale(normalize(add(to, v3(0, 0.8, 0))), cfg.explodeKnockback * falloff * clamp(Math.sqrt(8 / other.mass), 0.4, 1.4));
    other.body.setLinvel(push, true);
    other.prevVel = push;
    other.owner = attacker;
    other.ownerTime = game.time;
    if (other.type === 'gascan' && other.fuse <= 0) other.fuse = 0.18;
  }
  for (const g of game.map.glass) {
    const c = v3((g.x0 + g.x1) / 2, (g.y0 + g.y1) / 2, (g.z0 + g.z1) / 2);
    if (dist(c, center) < cfg.explodeRadius) breakGlass(game, g.glass, sub(c, center));
  }
}

export function removeProp(game: Game, prop: Prop, respawnIn: number): void {
  prop.gone = respawnIn;
  prop.held = 0;
  prop.fuse = 0;
  prop.collider.setEnabled(false);
  prop.body.setBodyType(BodyType.kinematic, false);
  // Park it far below the map; clients hide anything down there.
  prop.body.setTranslation({ x: prop.spawn.x, y: -200, z: prop.spawn.z }, false);
  game.changedProps.add(prop.id);
}

export function resetProp(game: Game, prop: Prop): void {
  const s = prop.spawn;
  prop.gone = 0;
  prop.held = 0;
  prop.owner = 0;
  prop.fuse = 0;
  prop.spent = false;
  prop.hitTimes.clear();
  prop.body.setBodyType(BodyType.dynamic, true);
  prop.collider.setEnabled(true);
  prop.body.setTranslation({ x: s.x, y: s.y, z: s.z }, true);
  prop.body.setRotation({ x: 0, y: Math.sin(s.yaw / 2), z: 0, w: Math.cos(s.yaw / 2) }, true);
  prop.body.setLinvel(v3(), true);
  prop.body.setAngvel(v3(), true);
  prop.prevVel = v3();
  game.changedProps.add(prop.id);
}

/** A hard impact or direct gadget hit triggers special props. */
export function disturbProp(game: Game, prop: Prop, strength: number): void {
  if (prop.gone > 0) return;
  if (prop.type === 'gascan' && strength >= game.balance.props.gascan.explodeSpeed) {
    if (prop.fuse <= 0) prop.fuse = 0.05;
  } else if (prop.type === 'cooler' && !prop.spent && strength >= 7) {
    prop.spent = true;
    const p = prop.body.translation();
    addPuddle(game, p, prop.owner);
    game.emit({ k: 'splash', pos: roundPos(p) });
  }
}

export function updateProps(game: Game, dt: number): void {
  const c = game.balance.combat;
  for (const prop of game.props.values()) {
    if (prop.gone > 0) {
      prop.gone -= dt;
      if (prop.gone <= 0) resetProp(game, prop);
      continue;
    }
    if (prop.fuse > 0) {
      prop.fuse -= dt;
      if (prop.fuse <= 0) {
        explode(game, prop);
        continue;
      }
    }
    if (prop.held) {
      game.changedProps.add(prop.id);
      continue;
    }
    if (prop.body.isSleeping()) continue;
    game.changedProps.add(prop.id);

    const pos = prop.body.translation();
    if (pos.y < game.map.killY) {
      removeProp(game, prop, 12);
      continue;
    }
    const vel = prop.body.linvel();
    const impact = Math.hypot(
      vel.x - prop.prevVel.x,
      vel.y - prop.prevVel.y + game.movement.gravity * dt,
      vel.z - prop.prevVel.z,
    );
    prop.prevVel = vel;
    if (impact > 6) disturbProp(game, prop, impact);

    const speed = length(vel);
    if (speed < c.propHitMinSpeed) continue;
    const radius = propRadius(prop.type);
    for (const p of game.players.values()) {
      if (!targetable(p)) continue;
      if (prop.owner === p.id && game.time - prop.ownerTime < 0.6) continue;
      if (game.time - (prop.hitTimes.get(p.id) ?? -10) < 0.7) continue;
      if (distanceToPlayer(p, pos, pos).distance > radius + PLAYER_HIT_RADIUS) continue;
      const rel = sub(vel, playerVelocity(p));
      const relSpeed = length(rel);
      if (relSpeed < c.propHitMinSpeed || dot(rel, sub(playerCenter(p), pos)) <= 0) continue;
      prop.hitTimes.set(p.id, game.time);
      const factor = (prop.mass / (prop.mass + 9)) * 1.25;
      const damage = Math.min(c.propMaxDamage, relSpeed * Math.sqrt(prop.mass) * c.propDamageMul);
      applyHit(game, p, {
        attacker: game.time - prop.ownerTime < 5 ? prop.owner : 0,
        source: 'prop', damage, ragdoll: damage > 13 ? clamp(damage * 0.06, 0.9, 1.8) : 0,
        impulse: add(scale(rel, factor), v3(0, 3 * factor, 0)),
      });
      const rebound = add(scale(vel, -0.25), v3(0, 2, 0));
      prop.body.setLinvel(rebound, true);
      prop.prevVel = rebound;
      disturbProp(game, prop, relSpeed);
      break;
    }
  }
}

/** Walking into furniture pushes it around. */
export function pushPropsWithPlayers(game: Game): void {
  for (const p of game.players.values()) {
    if (!targetable(p) || p.ragdoll) continue;
    const m = p.move;
    const h = heightOf(m);
    if (Math.hypot(m.vx, m.vz) < 0.5) continue;
    for (const prop of game.props.values()) {
      if (prop.gone > 0 || prop.held) continue;
      const c = prop.body.translation();
      const halfY = PROP_HALF_HEIGHT(prop.type);
      if (c.y + halfY < m.y + 0.05 || c.y - halfY > m.y + h) continue;
      const dx = c.x - m.x;
      const dz = c.z - m.z;
      const d = Math.hypot(dx, dz);
      if (d > PLAYER_RADIUS + propRadius(prop.type) + 0.08 || d < 1e-3) continue;
      const nx = dx / d;
      const nz = dz / d;
      const v = prop.body.linvel();
      const closing = (m.vx - v.x) * nx + (m.vz - v.z) * nz;
      if (closing <= 0) continue;
      const k = clamp(9 / prop.mass, 0.2, 1.1);
      const lift = prop.type === 'ball' ? 1.5 : prop.type === 'bigball' ? 0.5 : 0;
      const next = { x: v.x + nx * closing * k, y: v.y + lift * k, z: v.z + nz * closing * k };
      prop.body.setLinvel(next, true);
      prop.prevVel = next;
      prop.owner = p.id;
      prop.ownerTime = game.time;
    }
  }
}
