import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { createBot } from '../src/server/game/bots.ts';
import { initPhysics } from '../src/server/game/physics.ts';
import { DEFAULT_BALANCE } from '../src/shared/balance.ts';
import { LADDER } from '../src/shared/content.ts';
import type { GadgetId } from '../src/shared/content.ts';
import type { GameEvent } from '../src/shared/protocol.ts';
import { fire, goLive, join, newGame, place, run } from './helpers.ts';

before(initPhysics);

/** Two players facing each other in the open part of the office. */
function duel(weapon: GadgetId, apart: number) {
  const game = newGame();
  const a = join(game, 1, [weapon, 'boxer']);
  const b = join(game, 2);
  goLive(game);
  place(a, 0, 0, 0);
  place(b, 0, 0, -apart);
  run(game, 0.3);
  a.protection = b.protection = 0;
  return { game, a, b };
}

const health = DEFAULT_BALANCE.combat.maxNerves;

describe('neue Waffen', () => {
  test('Konfettikanone: hurts up close, not from afar, and kicks the shooter back', () => {
    const near = duel('confetti', 2.5);
    fire(near.game, near.a, 0);
    assert.ok(near.b.nerves < health);
    // Facing -Z, so the kick goes towards +Z.
    assert.ok(near.a.move.vz > 7, `recoil ${near.a.move.vz}`);
    const far = duel('confetti', 7.5);
    fire(far.game, far.a, 0);
    assert.equal(far.b.nerves, health);
  });

  test('Tortenwerfer: bursts on the target and puts cream in their face', () => {
    const { game, a, b } = duel('cake', 5);
    fire(game, a, 0);
    const events: GameEvent[] = run(game, 1);
    const splat = events.find((e) => e.k === 'splat');
    assert.ok(splat, 'no splat');
    assert.deepEqual(splat.faces, [b.id]);
    assert.ok(b.nerves < health);
    assert.equal(a.nerves, health);
    assert.equal([...game.items.values()].filter((i) => i.kind === 'cake').length, 0);
  });

  test('Hühnerschleuder: the chicken hits, and otherwise bounces off walls until it gives up', () => {
    const hit = duel('chicken', 5);
    fire(hit.game, hit.a, 0);
    run(hit.game, 0.6);
    assert.ok(hit.b.nerves < health);
    const miss = duel('chicken', 5);
    miss.b.protection = 100;
    miss.a.pitch = -0.7;
    fire(miss.game, miss.a, 0);
    const events = run(miss.game, 4);
    assert.ok(events.filter((e) => e.k === 'cluck').length >= 2, 'never bounced');
    assert.equal([...miss.game.items.values()].filter((i) => i.kind === 'chicken').length, 0);
  });

  test('bots get through a ladder round with the new steps well inside the time limit', () => {
    for (const seed of [1, 5, 9]) {
      const game = newGame({ mode: 'ladder', rounds: 1, roundTime: 300 }, undefined, seed);
      for (let id = 1; id <= 8; id++) {
        const bot = createBot(game, 'normal');
        game.addPlayer(id, `Bot ${id}`, bot.loadout, bot.brain);
      }
      game.start();
      let ticks = 0;
      while (ticks < 60 * 310 && (game.phase === 'countdown' || game.phase === 'playing')) {
        game.tick();
        ticks++;
      }
      console.log(`ladder seed ${seed}: ${Math.round(ticks / 60)} s`);
      assert.ok([...game.players.values()].some((p) => p.stats.roundScore >= LADDER.length), 'nobody got to the top');
    }
  });
});
