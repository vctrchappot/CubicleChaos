import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { applyHit, knockOut } from '../src/server/game/combat.ts';
import { initPhysics } from '../src/server/game/physics.ts';
import { DEFAULT_BALANCE } from '../src/shared/balance.ts';
import { movementFor } from '../src/shared/events.ts';
import { v3 } from '../src/shared/math.ts';
import { Button } from '../src/shared/movement.ts';
import type { GameEvent, StreakKind } from '../src/shared/protocol.ts';
import { goLive, join, newGame, run, step } from './helpers.ts';

before(initPhysics);

describe('Serien-Ansagen', () => {
  function arena(count = 4) {
    const game = newGame({ mode: 'ffa', rounds: 1, roundTime: 120 });
    const players = Array.from({ length: count }, (_, i) => join(game, i + 1));
    goLive(game);
    const heard: StreakKind[] = [];
    const emit = game.emit.bind(game);
    game.emit = (event: GameEvent) => {
      if (event.k === 'streak') heard.push(event.kind);
      emit(event);
    };
    /** `a` knocks `b` out; `b` is back at once. */
    const ko = (a: number, b: number) => {
      const victim = players[b - 1]!;
      knockOut(game, victim, a, 'boxer', true);
      run(game, DEFAULT_BALANCE.combat.respawnTime + 0.5);
      assert.ok(victim.alive);
    };
    return { game, players, heard, ko };
  }

  test('first knock-out, three in a row, and ending that run', () => {
    const { game, heard, ko } = arena();
    ko(1, 2);
    // Longer apart than a double.
    run(game, 3);
    ko(1, 3);
    run(game, 3);
    ko(1, 4);
    assert.deepEqual(heard, ['first', 'spree']);
    ko(3, 1);
    assert.equal(heard.at(-1), 'shutdown');
    game.dispose();
  });

  test('two in quick succession and revenge', () => {
    const { game, players, heard } = arena();
    const [, b, c] = players;
    knockOut(game, b!, 1, 'boxer', true);
    knockOut(game, c!, 1, 'boxer', true);
    assert.deepEqual(heard, ['first', 'double']);
    run(game, 6);
    knockOut(game, players[0]!, 2, 'boxer', true);
    assert.equal(heard.at(-1), 'revenge');
    game.dispose();
  });

  test('the host removing somebody is no news', () => {
    const { game, players, heard } = arena();
    knockOut(game, players[1]!, 1, 'host', false);
    assert.deepEqual(heard, []);
    game.dispose();
  });
});

describe('Emotes', () => {
  function pair() {
    const game = newGame({ mode: 'ffa', rounds: 1, roundTime: 60 });
    const a = join(game, 1);
    join(game, 2);
    goLive(game);
    run(game, 1);
    return { game, a };
  }

  test('a pose shows in the snapshot and ends on its own', () => {
    const { game, a } = pair();
    game.emote(a.id, 1);
    assert.equal(game.collectSnapshot().players.find((p) => p.id === a.id)!.e, 1);
    run(game, 3);
    assert.equal(game.collectSnapshot().players.find((p) => p.id === a.id)!.e, undefined);
    game.dispose();
  });

  test('walking or being hit ends it, nonsense is ignored', () => {
    const { game, a } = pair();
    game.emote(a.id, 99);
    assert.equal(a.emote, null);
    game.emote(a.id, 0);
    step(game, [[a, Button.Forward]]);
    assert.equal(a.emote, null);
    run(game, 1);
    game.emote(a.id, 2);
    a.protection = 0;
    applyHit(game, a, { attacker: 2, source: 'boxer', damage: 5, ragdoll: 0, impulse: v3(1, 0, 0) });
    assert.equal(a.emote, null);
    game.dispose();
  });
});

describe('Neue Ereignisse', () => {
  test('espresso speeds up everybody, prediction included', () => {
    const base = DEFAULT_BALANCE.movement;
    assert.ok(movementFor(DEFAULT_BALANCE, 'turbo').sprintSpeed > base.sprintSpeed * 1.2);
    assert.equal(movementFor(DEFAULT_BALANCE, 'bigheads'), base);
  });

  test('the rubber ball office throws people further', () => {
    const speed = (event: 'bouncy' | null) => {
      const game = newGame({ mode: 'ffa', rounds: 1, roundTime: 60 });
      join(game, 1);
      const b = join(game, 2);
      goLive(game);
      game.setEvent(event);
      b.protection = 0;
      applyHit(game, b, { attacker: 1, source: 'boxer', damage: 5, ragdoll: 0, impulse: v3(5, 0, 0) });
      const v = Math.hypot(b.move.vx, b.move.vz);
      game.dispose();
      return v;
    };
    assert.ok(speed('bouncy') > speed(null) * 1.4);
  });
});
