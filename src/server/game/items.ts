import { add, clamp, dist, length, normalize, scale, sub, v3 } from '../../shared/math.ts';
import type { V3 } from '../../shared/math.ts';
import { Button } from '../../shared/movement.ts';
import type { ItemKind } from '../../shared/protocol.ts';
import { applyHit, roundPos, stopReel } from './combat.ts';
import { swapPlayers } from './gadgets/stamp.ts';
import type { Game } from './game.ts';
import { breakGlass, disturbProp } from './props.ts';
import { hasLineOfSight, playerCenter, playerEye, raycastPlayers, raycastProps, targetable } from './queries.ts';
import type { Item, Player } from './types.ts';

export const PUDDLE_RADIUS = 1.5;

/** Flies straight and can be sent back. */
export const isProjectile = (kind: ItemKind): boolean => kind === 'fist' || kind === 'plunger' || kind === 'stamp' || kind === 'cake' || kind === 'chicken';

export function spawnItem(game: Game, kind: ItemKind, owner: number, pos: V3, vel: V3, life: number): Item {
  const item: Item = { id: game.nextId(), kind, owner, pos: { ...pos }, vel: { ...vel }, age: 0, life, traveled: 0, stuck: false, lag: 0 };
  game.items.set(item.id, item);
  return item;
}

/** Removes the oldest items of one kind beyond the per-player limit. */
export function limitItems(game: Game, kind: ItemKind, owner: number, max: number): void {
  const mine = [...game.items.values()].filter((i) => i.kind === kind && i.owner === owner);
  while (mine.length > max) game.items.delete(mine.shift()!.id);
}

export function addPuddle(game: Game, around: V3, owner: number): void {
  const ground = game.world.raycast(around, v3(0, -1, 0), 8);
  if (!ground) return;
  spawnItem(game, 'puddle', owner, v3(around.x, around.y - ground.t + 0.01, around.z), v3(), 22).stuck = true;
}

export function standsIn(p: Player, item: Item, radius: number): boolean {
  return (
    !p.ragdoll && p.move.ground &&
    Math.hypot(p.move.x - item.pos.x, p.move.z - item.pos.z) < radius &&
    Math.abs(p.move.y - item.pos.y) < 0.4
  );
}

/** Sends a flying fist or plunger back where the blower is pointing. */
export function deflectItem(game: Game, item: Item, by: Player, dir: V3, speedMul: number): void {
  if (item.owner === by.id || item.stuck) return;
  item.vel = scale(dir, length(item.vel) * speedMul);
  item.owner = by.id;
  item.traveled = 0;
  item.age = 0;
  item.lag = 0;
  game.emit({ k: 'deflect', pos: roundPos(item.pos) });
}

function slip(game: Game, item: Item, p: Player): boolean {
  const cfg = game.balance.gadgets.banana;
  const m = p.move;
  const speed = Math.hypot(m.vx, m.vz);
  const sneaking = m.crouch && m.slide <= 0;
  if (speed < cfg.slipMinSpeed || sneaking || p.immunity > 0 || p.protection > 0) return false;
  const hit = applyHit(game, p, {
    attacker: item.owner, source: 'banana', damage: item.kind === 'puddle' ? cfg.damage * 0.5 : cfg.damage,
    ragdoll: cfg.slipRagdoll,
    impulse: v3(m.vx * (cfg.slipSpeedMul - 1), cfg.slipLift, m.vz * (cfg.slipSpeedMul - 1)),
  });
  if (hit) game.emit({ k: 'slip', id: p.id, pos: roundPos(item.pos) });
  return hit;
}

function updateProjectile(game: Game, item: Item, dt: number): void {
  const g = game.balance.gadgets;
  const cfg = item.kind === 'fist' ? g.boxer : item.kind === 'stamp' ? g.stamp : g.plunger;
  const speed = length(item.vel);
  const dir = normalize(item.vel);
  const step = speed * dt;
  const wall = game.world.raycast(item.pos, dir, step);
  const reach = wall ? wall.t : step;
  const owner = game.players.get(item.owner);

  // Targets are rewound to what the shooter saw (lag compensation).
  const target = raycastPlayers(game, item.pos, dir, reach, cfg.radius, item.owner, game.time - item.lag);
  const found = raycastProps(game, item.pos, dir, reach, cfg.radius * 0.4);

  if (target && (!found || target.t <= found.t + 0.3)) {
    const flat = normalize(v3(dir.x, 0, dir.z));
    if (item.kind === 'fist') {
      applyHit(game, target.player, {
        attacker: item.owner, source: 'boxer', damage: g.boxer.damage, ragdoll: g.boxer.ragdoll,
        impulse: add(scale(flat, g.boxer.knockback), v3(0, g.boxer.lift + clamp(dir.y * 8, -3, 8), 0)),
      });
    } else if (item.kind === 'stamp') {
      if (owner) swapPlayers(game, owner, target.player);
    } else if (owner) {
      const toOwner = normalize(sub(playerCenter(owner), playerCenter(target.player)));
      applyHit(game, target.player, {
        attacker: item.owner, source: 'plunger', damage: g.plunger.damage, ragdoll: 0, stun: 0.55,
        impulse: add(scale(toOwner, g.plunger.yankSpeed), v3(0, g.plunger.yankLift, 0)),
      });
    }
    game.items.delete(item.id);
    return;
  }

  if (found) {
    const body = found.prop.body;
    let v: V3 | null = null;
    if (item.kind === 'fist') v = add(scale(dir, g.boxer.propSpeed), v3(0, 4, 0));
    else if (item.kind === 'plunger' && owner) v = add(scale(normalize(sub(playerEye(owner), body.translation())), g.plunger.propYankSpeed), v3(0, 4, 0));
    if (v) {
      body.setLinvel(v, true);
      found.prop.prevVel = v;
      found.prop.owner = item.owner;
      found.prop.ownerTime = game.time;
      disturbProp(game, found.prop, 20);
    }
    game.items.delete(item.id);
    return;
  }

  if (wall) {
    const point = add(item.pos, scale(dir, wall.t));
    if (wall.box.glass !== undefined && !wall.box.armored) {
      breakGlass(game, wall.box.glass, dir);
      item.pos = add(point, scale(dir, 0.1));
      return;
    }
    if (item.kind === 'plunger' && owner && targetable(owner) && !owner.ragdoll) {
      stopReel(game, owner);
      item.pos = sub(point, scale(dir, 0.1));
      item.vel = v3();
      item.stuck = true;
      item.life = item.age + g.plunger.reelTime + 0.2;
      owner.reel = { point, time: 0, item: item.id };
      game.emit({ k: 'bounce', pos: roundPos(point) });
      return;
    }
    game.emit({ k: 'deflect', pos: roundPos(point) });
    game.items.delete(item.id);
    return;
  }

  item.pos = add(item.pos, scale(dir, step));
  item.traveled += step;
  if (item.traveled > cfg.range) game.items.delete(item.id);
}

/** Throws a piece of furniture the way a projectile hit it. */
function flingProp(game: Game, prop: NonNullable<ReturnType<typeof raycastProps>>['prop'], v: V3, owner: number): void {
  prop.body.setLinvel(v, true);
  prop.prevVel = v;
  prop.owner = owner;
  prop.ownerTime = game.time;
  disturbProp(game, prop, 15);
}

/** Cream everywhere: everyone near the impact is pushed away and sees little for a moment. */
function splatter(game: Game, item: Item, point: V3): void {
  const cfg = game.balance.gadgets.cake;
  const faces: number[] = [];
  for (const p of game.players.values()) {
    if (p.id === item.owner || !targetable(p)) continue;
    const center = playerCenter(p);
    const d = dist(point, center);
    if (d > cfg.splashRadius || !hasLineOfSight(game, point, center)) continue;
    const falloff = 1 - (d / cfg.splashRadius) * 0.4;
    const away = normalize(v3(center.x - point.x, 0, center.z - point.z));
    if (applyHit(game, p, {
      attacker: item.owner, source: 'cake', damage: cfg.damage * falloff, ragdoll: 0, stun: 0.4,
      impulse: add(scale(away, cfg.knockback * falloff), v3(0, cfg.lift * falloff, 0)),
    })) faces.push(p.id);
  }
  for (const prop of game.props.values()) {
    if (prop.gone > 0 || prop.held) continue;
    const at = prop.body.translation();
    const d = dist(point, at);
    if (d > cfg.splashRadius) continue;
    const light = clamp(Math.sqrt(8 / prop.mass), 0.35, 1.4);
    flingProp(game, prop, scale(normalize(add(sub(at, point), v3(0, 0.5, 0))), cfg.propSpeed * light), item.owner);
  }
  game.emit({ k: 'splat', pos: roundPos(point), faces, time: cfg.creamTime });
}

/** Cake and chicken fly in arcs; one bursts, the other bounces. */
function updateLobbed(game: Game, item: Item, dt: number): void {
  const isCake = item.kind === 'cake';
  const cfg = isCake ? game.balance.gadgets.cake : game.balance.gadgets.chicken;
  item.vel.y -= cfg.gravity * dt;
  const speed = length(item.vel);
  if (speed < 1e-3) return;
  const dir = normalize(item.vel);
  const step = speed * dt;
  const wall = game.world.raycast(item.pos, dir, step);
  const reach = wall ? wall.t : step;
  const target = raycastPlayers(game, item.pos, dir, reach, cfg.radius, item.owner, game.time - item.lag);
  const found = raycastProps(game, item.pos, dir, reach, cfg.radius * 0.4);

  if (target && (!found || target.t <= found.t + 0.3)) {
    if (isCake) {
      splatter(game, item, add(item.pos, scale(dir, target.t)));
    } else {
      const c = game.balance.gadgets.chicken;
      const flat = normalize(v3(dir.x, 0, dir.z));
      applyHit(game, target.player, {
        attacker: item.owner, source: 'chicken', damage: c.damage, ragdoll: c.ragdoll,
        impulse: add(scale(flat, c.knockback), v3(0, c.lift, 0)),
      });
      game.emit({ k: 'cluck', pos: roundPos(item.pos) });
    }
    game.items.delete(item.id);
    return;
  }
  if (found) {
    if (isCake) splatter(game, item, add(item.pos, scale(dir, found.t)));
    else {
      flingProp(game, found.prop, add(scale(dir, cfg.propSpeed), v3(0, 3, 0)), item.owner);
      game.emit({ k: 'cluck', pos: roundPos(item.pos) });
    }
    game.items.delete(item.id);
    return;
  }
  if (!wall) {
    item.pos = add(item.pos, scale(dir, step));
    return;
  }
  const point = add(item.pos, scale(dir, wall.t));
  if (wall.box.glass !== undefined && !wall.box.armored) {
    breakGlass(game, wall.box.glass, dir);
    item.pos = add(point, scale(dir, 0.1));
    return;
  }
  // Just in front of the surface, so that it does not hide what stands there.
  item.pos = add(point, scale(wall.normal, 0.08));
  if (isCake) {
    splatter(game, item, item.pos);
    game.items.delete(item.id);
    return;
  }
  item.bounces = (item.bounces ?? 0) + 1;
  game.emit({ k: 'cluck', pos: roundPos(item.pos) });
  if (item.bounces > game.balance.gadgets.chicken.bounces) {
    game.items.delete(item.id);
    return;
  }
  const into = item.vel.x * wall.normal.x + item.vel.y * wall.normal.y + item.vel.z * wall.normal.z;
  item.vel = scale(sub(item.vel, scale(wall.normal, 2 * into)), 0.9);
  // Where the shooter saw people before no longer matters after a bounce.
  item.lag = 0;
}

/** Banana peels fly in an arc until they land. */
function updateFalling(game: Game, item: Item, dt: number): void {
  item.vel.y -= game.movement.gravity * dt;
  const speed = length(item.vel);
  if (speed < 1e-3) return;
  const dir = normalize(item.vel);
  const hit = game.world.raycast(item.pos, dir, speed * dt + 0.05);
  if (!hit) {
    item.pos = add(item.pos, scale(item.vel, dt));
    return;
  }
  const point = add(item.pos, scale(dir, hit.t));
  if (hit.normal.y > 0.5) {
    item.pos = v3(point.x, point.y + 0.01, point.z);
    item.vel = v3();
    item.stuck = true;
  } else {
    // Bounce off walls and ceilings.
    item.pos = add(point, scale(hit.normal, 0.05));
    const into = item.vel.x * hit.normal.x + item.vel.y * hit.normal.y + item.vel.z * hit.normal.z;
    item.vel = scale(sub(item.vel, scale(hit.normal, 2 * into)), 0.3);
  }
}

export function updateItems(game: Game, dt: number): void {
  const g = game.balance.gadgets;
  for (const item of [...game.items.values()]) {
    item.age += dt;
    if (item.age > item.life || item.pos.y < game.map.killY) {
      game.items.delete(item.id);
      continue;
    }
    if (item.kind === 'cake' || item.kind === 'chicken') {
      updateLobbed(game, item, dt);
      continue;
    }
    if (isProjectile(item.kind) && !item.stuck) {
      updateProjectile(game, item, dt);
      continue;
    }
    if (item.kind === 'plunger') continue;

    if (!item.stuck) {
      updateFalling(game, item, dt);
      // A landed blob spreads into a patch that lasts from now on.
      if (item.stuck && item.kind === 'glueshot') {
        item.kind = 'glue';
        item.age = 0;
        item.life = g.glue.lifetime;
      }
      continue;
    }
    // A shattered support lets the item fall again.
    if (item.kind !== 'puddle' && !game.world.raycast(add(item.pos, v3(0, 0.05, 0)), v3(0, -1, 0), 0.15)) {
      item.stuck = false;
      continue;
    }

    if (item.kind === 'banana') {
      if (item.age < g.banana.armTime) continue;
      for (const p of game.players.values()) {
        if (targetable(p) && standsIn(p, item, 0.55) && slip(game, item, p)) {
          game.items.delete(item.id);
          break;
        }
      }
    } else if (item.kind === 'puddle') {
      for (const p of game.players.values()) {
        if (targetable(p) && standsIn(p, item, PUDDLE_RADIUS)) slip(game, item, p);
      }
    }
  }

  // Walking players are bounced by the shared movement code; this covers bodies and furniture.
  const pads = game.activePads();
  for (const pad of pads) {
    for (const p of game.players.values()) {
      if (!p.ragdoll) continue;
      const body = p.ragdoll.body;
      const c = body.translation();
      const v = body.linvel();
      if (v.y > 1 || Math.hypot(c.x - pad.x, c.z - pad.z) > pad.radius || c.y - pad.y > 1 || c.y < pad.y) continue;
      const next = { x: v.x, y: pad.speed, z: v.z };
      body.setLinvel(next, true);
      p.ragdoll.prevVel = next;
      game.emit({ k: 'bounce', pos: roundPos(v3(pad.x, pad.y, pad.z)) });
    }
    for (const prop of game.props.values()) {
      if (prop.gone > 0 || prop.held || prop.body.isSleeping()) continue;
      const c = prop.body.translation();
      if (Math.hypot(c.x - pad.x, c.z - pad.z) > pad.radius || c.y - pad.y > 0.9 || c.y < pad.y) continue;
      const v = prop.body.linvel();
      if (v.y > 1) continue;
      const next = { x: v.x, y: pad.speed, z: v.z };
      prop.body.setLinvel(next, true);
      prop.prevVel = next;
      game.emit({ k: 'bounce', pos: roundPos(v3(pad.x, pad.y, pad.z)) });
    }
  }
}

/** Pulls players towards their stuck plunger. */
export function updateReel(game: Game, p: Player, pressed: number, dt: number): void {
  const reel = p.reel;
  if (!reel) return;
  const cfg = game.balance.gadgets.plunger;
  reel.time += dt;
  const eye = playerEye(p);
  if (p.ragdoll || reel.time > cfg.reelTime || dist(eye, reel.point) < 1.1 || pressed & Button.Jump) {
    // Jumping off keeps the momentum and adds a little hop.
    if (pressed & Button.Jump) p.move.vy = Math.max(p.move.vy, 5.5);
    stopReel(game, p);
    return;
  }
  const dir = normalize(sub(reel.point, eye));
  const m = p.move;
  const along = m.vx * dir.x + m.vy * dir.y + m.vz * dir.z;
  const gain = Math.max(0, Math.min(cfg.reelAccel * dt, cfg.reelMaxSpeed - along));
  m.vx += dir.x * gain;
  m.vz += dir.z * gain;
  // Counteract gravity so the line actually lifts.
  m.vy += dir.y * gain + game.movement.gravity * dt * 0.75;
  m.stun = Math.max(m.stun, 0.1);
  if (dir.y > 0.2) m.ground = false;
}
