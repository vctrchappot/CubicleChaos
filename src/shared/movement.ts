import type { Balance } from './balance.ts';
import { clamp } from './math.ts';
import type { Box, CollisionWorld } from './world.ts';

/*
 * Deterministic first-person movement. The server runs this authoritatively and
 * the client runs the exact same code to predict its own player.
 */

export const Button = {
  Forward: 1,
  Back: 2,
  Left: 4,
  Right: 8,
  Jump: 16,
  Sprint: 32,
  Crouch: 64,
  Fire: 128,
  Shove: 256,
  Use: 512,
} as const;

export const PLAYER_RADIUS = 0.35;
export const STAND_HEIGHT = 1.78;
export const CROUCH_HEIGHT = 1.15;
export const STAND_EYE = 1.6;
export const CROUCH_EYE = 0.98;

export interface MoveState {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  ground: boolean;
  crouch: boolean;
  /** Remaining slide time, 0 when not sliding. */
  slide: number;
  slideCd: number;
  coyote: number;
  jumpBuf: number;
  /** While > 0 friction and control are reduced so knockback can carry. */
  stun: number;
  padCd: number;
  prev: number;
}

export interface PadZone {
  x: number; y: number; z: number;
  radius: number;
  speed: number;
}

/** Soft cylinder obstacle (other players, heavy furniture). */
export interface SoftObstacle {
  x: number; y: number; z: number;
  radius: number;
  height: number;
}

/** Glue and the like: slows down and holds the feet. */
export interface StickyZone {
  x: number; y: number; z: number;
  radius: number;
  speedMul: number;
}

export interface MoveEnv {
  world: CollisionWorld;
  pads: readonly PadZone[];
  obstacles: readonly SoftObstacle[];
  speedMul: number;
  jumpMul?: number;
  /** Movement keys are inverted. */
  mirror?: boolean;
  sticky?: readonly StickyZone[];
}

export interface MoveResult {
  jumped: boolean;
  /** Downward speed on the tick the player landed, otherwise 0. */
  landed: number;
  slideStarted: boolean;
  bounced: boolean;
  /** Glass panes hit hard enough to shatter. */
  glass: number[];
}

export function createMoveState(x = 0, y = 0, z = 0): MoveState {
  return {
    x, y, z, vx: 0, vy: 0, vz: 0,
    ground: false, crouch: false, slide: 0, slideCd: 0, coyote: 0, jumpBuf: 0, stun: 0, padCd: 0, prev: 0,
  };
}

export const heightOf = (s: { crouch: boolean }): number => (s.crouch ? CROUCH_HEIGHT : STAND_HEIGHT);
export const eyeOf = (s: { crouch: boolean }): number => (s.crouch ? CROUCH_EYE : STAND_EYE);

export function isSpaceFree(world: CollisionWorld, x: number, y: number, z: number, height: number): boolean {
  return world.isFree(x - PLAYER_RADIUS, y, z - PLAYER_RADIUS, x + PLAYER_RADIUS, y + height, z + PLAYER_RADIUS);
}

const hits: Box[] = [];

/** Moves along one axis and clamps against geometry. Returns true when blocked. */
function moveAxis(s: MoveState, env: MoveEnv, axis: 'x' | 'y' | 'z', delta: number, breakSpeed: number, glass: number[]): boolean {
  if (delta === 0) return false;
  const h = heightOf(s);
  s[axis] += delta;
  env.world.overlaps(
    s.x - PLAYER_RADIUS, s.y, s.z - PLAYER_RADIUS,
    s.x + PLAYER_RADIUS, s.y + h, s.z + PLAYER_RADIUS,
    hits,
  );
  if (hits.length === 0) return false;
  const speed = Math.abs(axis === 'x' ? s.vx : axis === 'y' ? s.vy : s.vz);
  let blocked = false;
  for (const b of hits) {
    if (b.glass !== undefined && !b.armored && speed >= breakSpeed) {
      if (!glass.includes(b.glass)) glass.push(b.glass);
      continue;
    }
    blocked = true;
    if (axis === 'y') s.y = delta > 0 ? Math.min(s.y, b.y0 - h) : Math.max(s.y, b.y1);
    else if (axis === 'x') s.x = delta > 0 ? Math.min(s.x, b.x0 - PLAYER_RADIUS) : Math.max(s.x, b.x1 + PLAYER_RADIUS);
    else s.z = delta > 0 ? Math.min(s.z, b.z0 - PLAYER_RADIUS) : Math.max(s.z, b.z1 + PLAYER_RADIUS);
  }
  return blocked;
}

function accelerate(s: MoveState, wx: number, wz: number, wishSpeed: number, accel: number, dt: number, cap = wishSpeed): void {
  const current = s.vx * wx + s.vz * wz;
  const add = Math.min(wishSpeed, cap) - current;
  if (add <= 0) return;
  const amount = Math.min(add, accel * wishSpeed * dt);
  s.vx += wx * amount;
  s.vz += wz * amount;
}

function applyFriction(s: MoveState, friction: number, dt: number): void {
  const speed = Math.hypot(s.vx, s.vz);
  if (speed < 1e-4) { s.vx = 0; s.vz = 0; return; }
  const drop = Math.max(speed, 2) * friction * dt;
  const factor = Math.max(0, speed - drop) / speed;
  s.vx *= factor;
  s.vz *= factor;
}

/**
 * Shoes on the floor: eats the momentum nobody is asking for any more, i.e. all of
 * it after letting go and the old direction's after turning. Being thrown (stun, or
 * faster than anyone can run) stays slippery, so knock-backs carry as before.
 */
function applyGrip(s: MoveState, wx: number, wz: number, grip: number, dt: number): void {
  const along = Math.max(0, s.vx * wx + s.vz * wz);
  const x = s.vx - wx * along;
  const z = s.vz - wz * along;
  const rest = Math.hypot(x, z);
  if (rest < 1e-4) return;
  const lost = Math.min(1, (Math.max(rest, 2) * grip * dt) / rest);
  s.vx -= x * lost;
  s.vz -= z * lost;
}

export function stepMovement(
  s: MoveState,
  buttons: number,
  yaw: number,
  dt: number,
  env: MoveEnv,
  cfg: Balance['movement'],
): MoveResult {
  const result: MoveResult = { jumped: false, landed: 0, slideStarted: false, bounced: false, glass: [] };
  const pressed = buttons & ~s.prev;
  s.prev = buttons;
  s.slideCd = Math.max(0, s.slideCd - dt);
  s.stun = Math.max(0, s.stun - dt);
  s.padCd = Math.max(0, s.padCd - dt);
  s.coyote = s.ground ? cfg.coyoteTime : Math.max(0, s.coyote - dt);
  s.jumpBuf = pressed & Button.Jump ? cfg.jumpBuffer : Math.max(0, s.jumpBuf - dt);

  const flip = env.mirror ? -1 : 1;
  const forward = flip * ((buttons & Button.Forward ? 1 : 0) - (buttons & Button.Back ? 1 : 0));
  const side = flip * ((buttons & Button.Right ? 1 : 0) - (buttons & Button.Left ? 1 : 0));
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  let wx = -sin * forward + cos * side;
  let wz = -cos * forward - sin * side;
  const wl = Math.hypot(wx, wz);
  if (wl > 0) { wx /= wl; wz /= wl; }

  const stuck = s.ground
    ? env.sticky?.find((z) => Math.hypot(s.x - z.x, s.z - z.z) < z.radius && Math.abs(s.y - z.y) < 0.4)
    : undefined;
  if (stuck) {
    s.slide = 0;
    s.jumpBuf = 0;
  }

  const horizontal = Math.hypot(s.vx, s.vz);
  const crouchHeld = (buttons & Button.Crouch) !== 0;

  if (pressed & Button.Crouch && s.ground && s.slide <= 0 && s.slideCd <= 0 && horizontal >= cfg.slideMinSpeed && s.stun <= 0 && !stuck) {
    s.slide = cfg.slideTime;
    result.slideStarted = true;
    const boost = Math.max(horizontal, cfg.slideSpeed * env.speedMul) / horizontal;
    s.vx *= boost;
    s.vz *= boost;
  }
  if (s.slide > 0) {
    s.slide -= dt;
    if (!crouchHeld || s.slide <= 0 || Math.hypot(s.vx, s.vz) < 4) {
      s.slide = 0;
      s.slideCd = cfg.slideCooldown;
    }
  }

  if (crouchHeld || s.slide > 0) s.crouch = true;
  else if (s.crouch && isSpaceFree(env.world, s.x, s.y, s.z, STAND_HEIGHT)) s.crouch = false;

  let wishSpeed = s.crouch
    ? cfg.crouchSpeed
    : buttons & Button.Sprint && forward > 0 ? cfg.sprintSpeed : cfg.walkSpeed;
  wishSpeed *= env.speedMul * (stuck?.speedMul ?? 1);
  if (wl === 0) wishSpeed = 0;

  const jumping = s.jumpBuf > 0 && s.coyote > 0;

  if (s.ground && !jumping) {
    if (s.slide > 0) {
      applyFriction(s, cfg.slideFriction, dt);
      accelerate(s, wx, wz, wishSpeed, 1.5, dt);
    } else {
      const stunned = s.stun > 0;
      if (!stunned && horizontal <= cfg.sprintSpeed * env.speedMul + 0.5) applyGrip(s, wx, wz, cfg.grip, dt);
      applyFriction(s, stunned ? cfg.stunFriction : cfg.friction, dt);
      accelerate(s, wx, wz, wishSpeed, stunned ? cfg.groundAccel * 0.25 : cfg.groundAccel, dt);
    }
  } else {
    accelerate(s, wx, wz, wishSpeed, s.stun > 0 ? cfg.airAccel * 0.3 : cfg.airAccel, dt, cfg.airSpeedCap);
  }

  if (jumping) {
    s.vy = cfg.jumpSpeed * (env.jumpMul ?? 1);
    s.ground = false;
    s.coyote = 0;
    s.jumpBuf = 0;
    if (s.slide > 0) { s.slide = 0; s.slideCd = cfg.slideCooldown; }
    result.jumped = true;
  }

  s.vy = Math.max(-cfg.maxFallSpeed, s.vy - cfg.gravity * dt);

  if (s.padCd <= 0 && s.vy <= 0.5) {
    for (const pad of env.pads) {
      if (Math.hypot(s.x - pad.x, s.z - pad.z) < pad.radius && s.y - pad.y > -0.3 && s.y - pad.y < 0.35) {
        s.vy = pad.speed;
        s.ground = false;
        s.coyote = 0;
        s.slide = 0;
        s.padCd = 0.3;
        result.bounced = true;
        break;
      }
    }
  }

  const speed = Math.hypot(s.vx, s.vy, s.vz);
  const substeps = Math.max(1, Math.ceil((speed * dt) / 0.25));
  const sdt = dt / substeps;
  const wasGround = s.ground;
  const breakSpeed = cfg.glassBreakSpeed;
  s.ground = false;

  for (let i = 0; i < substeps; i++) {
    const fall = s.vy;
    if (moveAxis(s, env, 'y', s.vy * sdt, breakSpeed, result.glass)) {
      if (fall < 0) {
        s.ground = true;
        if (!wasGround) result.landed = -fall;
      }
      s.vy = 0;
    }
    for (const axis of ['x', 'z'] as const) {
      const key = axis === 'x' ? 'vx' : 'vz';
      const delta = s[key] * sdt;
      if (delta === 0) continue;
      const before = { x: s.x, y: s.y, z: s.z };
      if (!moveAxis(s, env, axis, delta, breakSpeed, result.glass)) continue;
      // Try to climb a small ledge (stairs, sills) before giving up.
      if ((wasGround || s.ground) && s.vy <= 0.01) {
        const blockedAt = { x: s.x, y: s.y, z: s.z };
        s.x = before.x; s.y = before.y + cfg.stepHeight; s.z = before.z;
        if (isSpaceFree(env.world, s.x, s.y, s.z, heightOf(s)) && !moveAxis(s, env, axis, delta, breakSpeed, result.glass)) {
          moveAxis(s, env, 'y', -cfg.stepHeight, breakSpeed, result.glass);
          s.ground = true;
          continue;
        }
        s.x = blockedAt.x; s.y = blockedAt.y; s.z = blockedAt.z;
      }
      s[key] = 0;
    }
  }

  // Stick to the ground when walking down stairs.
  if (!s.ground && wasGround && !result.jumped && !result.bounced && s.vy <= 0) {
    const y = s.y;
    if (moveAxis(s, env, 'y', -cfg.stepHeight, breakSpeed, result.glass)) {
      s.ground = true;
      s.vy = 0;
    } else {
      s.y = y;
    }
  }

  for (const o of env.obstacles) {
    if (s.y > o.y + o.height || s.y + heightOf(s) < o.y) continue;
    const dx = s.x - o.x;
    const dz = s.z - o.z;
    const d = Math.hypot(dx, dz);
    const min = PLAYER_RADIUS + o.radius;
    if (d >= min || d < 1e-4) continue;
    const push = clamp(min - d, 0, 3.5 * dt);
    moveAxis(s, env, 'x', (dx / d) * push, Infinity, result.glass);
    moveAxis(s, env, 'z', (dz / d) * push, Infinity, result.glass);
  }

  return result;
}
