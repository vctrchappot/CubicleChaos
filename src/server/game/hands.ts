import { add, clamp, normalize, scale, sub, v3, viewDir } from '../../shared/math.ts';
import type { V3 } from '../../shared/math.ts';
import { Button } from '../../shared/movement.ts';
import { applyHit, roundPos } from './combat.ts';
import type { Game } from './game.ts';
import { BodyType } from './physics.ts';
import { assistAim } from './powerups.ts';
import { breakGlass } from './props.ts';
import { hasLineOfSight, playerEye, playerVelocity, playersInCone, propsInCone, raycastProps } from './queries.ts';
import type { Player, Prop } from './types.ts';

/** Where a carried prop floats, pulled back if a wall is in the way. */
function holdPoint(game: Game, p: Player): V3 {
  const eye = playerEye(p);
  const dir = viewDir(p.yaw, p.pitch);
  let distance = 1.25;
  const wall = game.world.raycast(eye, dir, distance + 0.35);
  if (wall) distance = Math.max(0.3, wall.t - 0.35);
  return add(add(eye, scale(dir, distance)), v3(0, -0.28, 0));
}

export function grabProp(game: Game, p: Player, prop: Prop, mode: 'hands' | 'gravity'): void {
  // Nobody picks up the Büroball.
  if (prop.type === 'bigball') return;
  prop.held = p.id;
  prop.owner = p.id;
  prop.ownerTime = game.time;
  prop.collider.setEnabled(false);
  prop.body.setBodyType(BodyType.kinematic, true);
  p.carry = prop.id;
  p.carryMode = mode;
  p.carryTime = 0;
  p.charge = 0;
  p.charging = false;
  game.emit({ k: 'use', id: p.id, gadget: 'grab', pos: roundPos(prop.body.translation()), dir: viewDir(p.yaw, p.pitch) });
}

export function releaseCarried(game: Game, p: Player, velocity: V3, spin = 4): Prop | null {
  const prop = p.carry ? game.props.get(p.carry) : undefined;
  p.carry = 0;
  p.charge = 0;
  p.charging = false;
  if (!prop || prop.held !== p.id) return null;
  prop.held = 0;
  prop.body.setBodyType(BodyType.dynamic, true);
  prop.collider.setEnabled(true);
  prop.body.setLinvel(velocity, true);
  const r = game.random;
  prop.body.setAngvel({ x: (r() - 0.5) * spin, y: (r() - 0.5) * spin, z: (r() - 0.5) * spin }, true);
  prop.owner = p.id;
  prop.ownerTime = game.time;
  prop.prevVel = { ...velocity };
  prop.hitTimes.clear();
  return prop;
}

export function dropCarried(game: Game, p: Player): void {
  if (p.carry) releaseCarried(game, p, scale(playerVelocity(p), 0.5), 1);
}

export function updateCarried(game: Game, p: Player, dt: number): void {
  if (!p.carry) return;
  const prop = game.props.get(p.carry);
  if (!prop || prop.held !== p.id || prop.gone > 0) {
    p.carry = 0;
    return;
  }
  p.carryTime += dt;
  prop.body.setTranslation(holdPoint(game, p), true);
  prop.body.setRotation({ x: 0, y: Math.sin(p.yaw / 2), z: 0, w: Math.cos(p.yaw / 2) }, true);
  if (p.carryMode === 'gravity' && p.carryTime > game.balance.gadgets.gravity.holdTime) dropCarried(game, p);
}

export function launchCarried(game: Game, p: Player, baseSpeed: number): void {
  const prop = p.carry ? game.props.get(p.carry) : undefined;
  if (!prop) return;
  const dir = assistAim(game, p, playerEye(p), viewDir(p.yaw, p.pitch), game.time);
  const speed = p.carryMode === 'gravity'
    ? baseSpeed * clamp(Math.sqrt(18 / prop.mass), 0.65, 1)
    : baseSpeed * clamp(Math.sqrt(game.balance.hands.throwReferenceMass / prop.mass), 0.55, 1.2);
  // Aim at the crosshair even though the prop is held slightly below it.
  const eye = playerEye(p);
  const wall = game.world.raycast(eye, dir, 30, true);
  const aimAt = add(eye, scale(dir, Math.max(3, wall?.t ?? 30)));
  const from = prop.body.translation();
  const velocity = add(scale(normalize(sub(aimAt, from)), speed), scale(playerVelocity(p), 0.35));
  releaseCarried(game, p, velocity, 9);
  game.emit({ k: 'use', id: p.id, gadget: 'throw', pos: roundPos(from), dir });
}

function shove(game: Game, p: Player): void {
  const h = game.balance.hands;
  p.shoveCd = h.shoveCooldown;
  const eye = playerEye(p);
  const dir = viewDir(p.yaw, p.pitch);
  const flat = normalize(v3(dir.x, 0, dir.z));
  game.emit({ k: 'use', id: p.id, gadget: 'shove', pos: roundPos(eye), dir });
  for (const hit of playersInCone(game, eye, dir, h.shoveRange, 0.65, p.id)) {
    applyHit(game, hit.target, {
      attacker: p.id, source: 'shove', damage: h.shoveDamage, ragdoll: 0, stun: 0.3,
      impulse: add(scale(flat, h.shoveSpeed), v3(0, h.shoveLift, 0)),
    });
  }
  for (const hit of propsInCone(game, eye, dir, h.shoveRange, 0.6)) {
    const speed = h.shovePropSpeed * clamp(Math.sqrt(8 / hit.target.mass), 0.35, 1.5);
    const v = add(scale(dir, speed), v3(0, 2, 0));
    hit.target.body.setLinvel(v, true);
    hit.target.prevVel = v;
    hit.target.owner = p.id;
    hit.target.ownerTime = game.time;
  }
  const wall = game.world.raycast(eye, dir, h.shoveRange);
  if (wall?.box.glass !== undefined) breakGlass(game, wall.box.glass, dir);
}

/**
 * Grab, carry, throw and shove. Returns true when the player's hands are busy so
 * that the selected gadget must not react to this input.
 */
export function updateHands(game: Game, p: Player, buttons: number, pressed: number, dt: number): boolean {
  const h = game.balance.hands;
  if (pressed & Button.Use) {
    if (p.carry) {
      dropCarried(game, p);
    } else {
      const eye = playerEye(p);
      const found = raycastProps(game, eye, viewDir(p.yaw, p.pitch), h.grabRange, 0.25);
      if (found && hasLineOfSight(game, eye, found.prop.body.translation())) grabProp(game, p, found.prop, 'hands');
    }
    return true;
  }

  if (p.carry && p.carryMode === 'hands') {
    if (pressed & Button.Fire) {
      p.charging = true;
      p.charge = 0;
    }
    if (p.charging) {
      if (buttons & Button.Fire) {
        p.charge = Math.min(1, p.charge + dt / h.throwChargeTime);
      } else {
        launchCarried(game, p, h.throwMinSpeed + (h.throwMaxSpeed - h.throwMinSpeed) * p.charge);
      }
    }
    return true;
  }

  if (!p.carry && pressed & Button.Shove && p.shoveCd <= 0) shove(game, p);
  return false;
}
