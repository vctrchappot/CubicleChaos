import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { initPhysics } from '../src/server/game/physics.ts';
import { activeEffect } from '../src/server/game/powerups.ts';
import { DEFAULT_BALANCE } from '../src/shared/balance.ts';
import { Button } from '../src/shared/movement.ts';
import { EFFECT_IDS, EFFECTS, rollEffect } from '../src/shared/powerups.ts';
import type { EffectId } from '../src/shared/powerups.ts';
import { fire, goLive, join, newGame, place, run, step } from './helpers.ts';

before(() => initPhysics());

type Player = ReturnType<typeof join>;

/** Gives a player an effect that is already running. */
function grant(p: Player, id: EffectId, left = 20): void {
  p.power = { id, rolling: 0, left, total: left };
}

/** Two players on open floor, looking at each other along x. */
function duel() {
  const game = newGame();
  const a = join(game, 1);
  const b = join(game, 2);
  goLive(game);
  place(a, -2, 0, 4, -Math.PI / 2);
  place(b, 4, 0, 4, Math.PI / 2);
  return { game, a, b };
}

describe('mystery boxes', () => {
  test('picking one up rolls, applies and expires', () => {
    const game = newGame({ powerups: 'on' });
    const p = join(game, 1);
    join(game, 2);
    goLive(game);
    const spot = game.map.mystery[0]!;
    place(p, spot.x, spot.y, spot.z);
    step(game);
    assert.ok(p.power && p.power.rolling > 0, 'rolling');
    assert.equal(game.selfState(p).power?.id, null, 'result stays secret while rolling');
    const first = game.collectSnapshot();
    assert.ok(first.events.some((e) => e.k === 'powerup' && e.id === 1));
    assert.ok(!first.boxes.includes(0), 'box is gone');

    const events = run(game, DEFAULT_BALANCE.powerups.rollTime + 0.1);
    const revealed = events.find((e) => e.k === 'effect');
    assert.ok(revealed && revealed.k === 'effect');
    assert.equal(activeEffect(p), revealed.effect);
    run(game, p.power!.total + 0.2);
    assert.equal(p.power, null);
    game.dispose();
  });

  test('no boxes when switched off', () => {
    const game = newGame({ powerups: 'off' });
    const p = join(game, 1);
    join(game, 2);
    goLive(game);
    const spot = game.map.mystery[0]!;
    place(p, spot.x, spot.y, spot.z);
    run(game, 0.5);
    assert.equal(p.power, null);
    assert.deepEqual(game.collectSnapshot().boxes, []);
    game.dispose();
  });

  test('the odds favour good effects but include nasty ones', () => {
    const counts = new Map<EffectId, number>();
    for (let i = 0; i < 1000; i++) {
      const id = rollEffect(DEFAULT_BALANCE, i / 1000);
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    assert.equal(counts.size, EFFECT_IDS.length);
    const good = [...counts].reduce((sum, [id, n]) => sum + (EFFECTS[id].good ? n : 0), 0);
    assert.ok(good > 550 && good < 750, `${good} of 1000 good`);
  });

  test('losing the round life drops the effect', () => {
    const { game, a } = duel();
    grant(a, 'speed');
    a.nerves = 0.1;
    place(a, 0, 40, 4);
    a.move.y = game.map.killY - 1;
    step(game);
    assert.ok(!a.alive);
    assert.equal(a.power, null);
    game.dispose();
  });
});

describe('effects', () => {
  const punch = (effect: EffectId | null) => {
    const { game, a, b } = duel();
    if (effect) grant(b, effect);
    fire(game, a);
    let ragdoll = false;
    let top = 0;
    for (let i = 0; i < 50; i++) {
      step(game);
      ragdoll ||= !!b.ragdoll;
      top = Math.max(top, Math.hypot(b.move.vx, b.move.vz));
    }
    const result = { ragdoll, top, damage: DEFAULT_BALANCE.combat.maxNerves - b.nerves };
    game.dispose();
    return result;
  };

  test('steady: no ragdoll and little knockback', () => {
    const normal = punch(null);
    const steady = punch('steady');
    assert.ok(normal.ragdoll);
    assert.ok(!steady.ragdoll);
    assert.ok(steady.damage > 0 && steady.top < normal.top * 0.6, `${steady.top} vs ${normal.top}`);
  });

  test('light: flies further', () => {
    assert.ok(punch('light').top > punch(null).top * 1.3);
  });

  test('invincible: hits bounce off', () => {
    const r = punch('invincible');
    assert.equal(r.damage, 0);
    assert.ok(!r.ragdoll && r.top < 0.5);
  });

  const walk = (effect: EffectId | null, buttons: number) => {
    const { game, a } = duel();
    if (effect) grant(a, effect);
    place(a, -2, 0, 4, -Math.PI / 2);
    let apex = 0;
    for (let i = 0; i < 40; i++) {
      step(game, [[a, buttons]]);
      apex = Math.max(apex, a.move.y);
    }
    const result = { dx: a.move.x + 2, apex };
    game.dispose();
    return result;
  };

  test('speed and slow change how far you get', () => {
    const normal = walk(null, Button.Forward).dx;
    assert.ok(walk('speed', Button.Forward).dx > normal * 1.2);
    assert.ok(walk('slow', Button.Forward).dx < normal * 0.8);
  });

  test('jump: much higher', () => {
    assert.ok(walk('jump', Button.Jump).apex > walk(null, Button.Jump).apex * 1.6);
  });

  test('confused: forward is backward', () => {
    assert.ok(walk('confused', Button.Forward).dx < -1);
  });

  const cooldownAfter = (effect: EffectId | null) => {
    const { game, a } = duel();
    place(a, -2, 0, 4, Math.PI / 2);
    if (effect) grant(a, effect);
    fire(game, a);
    run(game, 0.8);
    const cd = a.gadgets[0]!.cd;
    game.dispose();
    return cd;
  };

  test('rapid and jam change how fast gadgets recharge', () => {
    const normal = cooldownAfter(null);
    assert.ok(cooldownAfter('rapid') < normal - 0.8);
    assert.ok(cooldownAfter('jam') > normal + 0.3);
  });

  test('aim: a slightly missed shot still lands', () => {
    const shoot = (effect: EffectId | null) => {
      const { game, a, b } = duel();
      if (effect) grant(a, effect);
      // About nine degrees next to the target.
      a.yaw += 0.16;
      fire(game, a);
      run(game, 0.6);
      const damage = DEFAULT_BALANCE.combat.maxNerves - b.nerves;
      game.dispose();
      return damage;
    };
    assert.equal(shoot(null), 0);
    assert.ok(shoot('aim') > 0);
  });
});
