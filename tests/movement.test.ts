import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { DEFAULT_BALANCE } from '../src/shared/balance.ts';
import { movementFor } from '../src/shared/events.ts';
import { Button, createMoveState, stepMovement } from '../src/shared/movement.ts';
import type { MoveState } from '../src/shared/movement.ts';
import type { Box, CollisionWorld } from '../src/shared/world.ts';
import { TICK } from '../src/shared/protocol.ts';

/** Nothing but an endless floor, so no furniture gets in the way. */
const floor = { x0: -1e4, y0: -1, z0: -1e4, x1: 1e4, y1: 0, z1: 1e4 } as Box;
const world = {
  broken: new Set<number>(),
  isFree: (_x0: number, y0: number) => y0 >= 0,
  overlaps: (_x0: number, y0: number, _z0: number, _x1: number, _y1: number, _z1: number, out: Box[] = []) => {
    out.length = 0;
    if (y0 < 0) out.push(floor);
    return out;
  },
} as unknown as CollisionWorld;
const env = { world, pads: [], obstacles: [], speedMul: 1 };
const cfg = DEFAULT_BALANCE.movement;

function walker(): MoveState {
  const s = createMoveState(0, 0, 0);
  s.ground = true;
  return s;
}

function move(s: MoveState, buttons: number, ticks: number, movement = cfg): void {
  for (let i = 0; i < ticks; i++) stepMovement(s, buttons, 0, TICK, env, movement);
}

const speed = (s: MoveState) => Math.hypot(s.vx, s.vz);

describe('Bodenhaftung', () => {
  test('walking still reaches full speed, letting go stops at once', () => {
    const s = walker();
    move(s, Button.Forward, 30);
    assert.ok(Math.abs(speed(s) - cfg.walkSpeed) < 0.05, `speed ${speed(s)}`);
    const from = { x: s.x, z: s.z };
    move(s, 0, 8);
    assert.equal(speed(s), 0);
    assert.ok(Math.hypot(s.x - from.x, s.z - from.z) < 0.25, 'no gliding');
  });

  test('turning leaves the old direction behind', () => {
    const s = walker();
    move(s, Button.Forward, 30);
    move(s, Button.Right, 8);
    assert.ok(Math.abs(s.vz) < 0.2, `still drifting ${s.vz}`);
    assert.ok(s.vx > cfg.walkSpeed - 0.3);
  });

  test('being thrown still carries, and the waxed floor stays slippery', () => {
    const thrown = walker();
    thrown.vx = 12;
    thrown.stun = 0.3;
    move(thrown, 0, 15);
    assert.ok(speed(thrown) > 9, `knock-back stopped: ${speed(thrown)}`);
    const waxed = walker();
    const wax = movementFor(DEFAULT_BALANCE, 'slippery');
    move(waxed, Button.Forward, 120, wax);
    move(waxed, 0, 15, wax);
    assert.ok(speed(waxed) > 2, `not slippery: ${speed(waxed)}`);
  });
});
