import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { createBot } from '../src/server/game/bots.ts';
import { applyHit, knockOut } from '../src/server/game/combat.ts';
import { MODES } from '../src/server/game/modes/index.ts';
import { initPhysics } from '../src/server/game/physics.ts';
import { DEFAULT_BALANCE } from '../src/shared/balance.ts';
import { LADDER } from '../src/shared/content.ts';
import { v3 } from '../src/shared/math.ts';
import { goLive, join, newGame, run, step } from './helpers.ts';

before(initPhysics);

type Game = ReturnType<typeof newGame>;
type Player = ReturnType<typeof join>;

const held = (p: Player) => p.gadgets.map((g) => g.id);

/** Knocks `victim` out for `killer` and waits until both can go again. */
function beat(game: Game, killer: Player, victim: Player, source: 'boxer' | 'shove' | 'slide' = 'boxer') {
  victim.protection = 0;
  applyHit(game, victim, { attacker: killer.id, source, damage: 0, impulse: v3(0, 0, 0), ragdoll: 0 });
  knockOut(game, victim, killer.id, source, false);
  const events = game.collectSnapshot().events;
  game.tick();
  // Ready to be hit again, even right after respawning.
  killer.protection = victim.protection = 0;
  return events;
}

const revive = (game: Game) => run(game, DEFAULT_BALANCE.combat.respawnTime + 0.5);

describe('Karriereleiter', () => {
  function two() {
    const game = newGame({ mode: 'ladder', rounds: 2, roundTime: 300 });
    const a = join(game, 1, ['gravity', 'pad']);
    const b = join(game, 2, ['hammer', 'banana']);
    goLive(game);
    return { game, a, b };
  }

  test('everybody starts with the first tool only, and the second slot is gone', () => {
    const { game, a, b } = two();
    assert.deepEqual(held(a), [LADDER[0]]);
    assert.deepEqual(held(b), [LADDER[0]]);
    step(game, [[a, 0, 1]]);
    assert.equal(a.slot, 0);
    // The choice made in the lobby is kept for later.
    assert.deepEqual(a.pendingLoadout, ['gravity', 'pad']);
  });

  test('a knock-out promotes at once; bare hands send the victim a step down', () => {
    const { game, a, b } = two();
    beat(game, a, b);
    assert.equal(a.stats.roundScore, 1);
    assert.deepEqual(held(a), [LADDER[1]]);
    revive(game);
    beat(game, b, a);
    revive(game);
    assert.deepEqual(held(b), [LADDER[1]]);
    const events = beat(game, b, a, 'shove');
    assert.equal(b.stats.roundScore, 2);
    assert.equal(a.stats.roundScore, 0);
    assert.ok(events.some((e) => e.k === 'ko'));
    revive(game);
    assert.deepEqual(held(a), [LADDER[0]]);
    assert.equal(game.matchState().ladder?.find(([id]) => id === b.id)?.[1], 2);
  });

  test('falling by yourself changes nothing', () => {
    const { game, a } = two();
    a.stats.roundScore = 3;
    knockOut(game, a, 0, 'boxer', true);
    assert.equal(a.stats.roundScore, 3);
  });

  test('clearing the last step wins the round, and the next one starts at the bottom', () => {
    const { game, a, b } = two();
    for (let i = 0; i < LADDER.length; i++) {
      assert.equal(game.phase, 'playing');
      assert.deepEqual(held(a), [LADDER[i]]);
      beat(game, a, b);
      if (i < LADDER.length - 1) revive(game);
    }
    assert.equal(game.phase, 'roundEnd');
    assert.equal(a.stats.wins, 1);
    run(game, 30);
    assert.equal(game.round, 2);
    assert.equal(a.stats.roundScore, 0);
    assert.deepEqual(held(a), [LADDER[0]]);
  });

  test('when the clock runs out the highest step wins', () => {
    const { game, a, b } = two();
    beat(game, b, a);
    game.timeLeft = 0.01;
    game.tick();
    assert.equal(b.stats.wins, 1);
    assert.equal(a.stats.wins, 0);
  });

  test('bots climb the whole ladder', () => {
    const game = newGame({ mode: 'ladder', rounds: 1, roundTime: 300 }, undefined, 2);
    for (let id = 1; id <= 8; id++) {
      const bot = createBot(game, 'normal');
      game.addPlayer(id, `Bot ${id}`, bot.loadout, bot.brain);
    }
    game.start();
    for (let i = 0; i < 60 * 310 && (game.phase === 'countdown' || game.phase === 'playing'); i++) game.tick();
    assert.ok([...game.players.values()].some((p) => p.stats.roundScore >= LADDER.length), 'nobody got to the top');
  });
});

describe('Werkzeugwechsel', () => {
  test('everybody holds the same tool and it changes for all at once', () => {
    const game = newGame({ mode: 'shuffle', roundTime: 120 });
    const a = join(game, 1, ['gravity', 'pad']);
    const b = join(game, 2, ['hammer', 'banana']);
    goLive(game);
    const first = game.shuffle!.tool;
    assert.deepEqual(held(a), [first]);
    assert.deepEqual(held(b), [first]);
    const events = run(game, DEFAULT_BALANCE.shuffle.every + 0.2);
    const change = events.find((e) => e.k === 'tool');
    assert.ok(change && change.tool !== first);
    assert.deepEqual(held(a), [change.tool]);
    assert.deepEqual(held(b), [change.tool]);
    assert.ok(game.matchState().toolChange! > DEFAULT_BALANCE.shuffle.every - 2);
  });

  test('the own two tools come back in the next mode', () => {
    const game = newGame({ mode: 'shuffle' });
    const a = join(game, 1, ['hammer', 'banana']);
    join(game, 2);
    goLive(game);
    assert.equal(a.gadgets.length, 1);
    // As the party playlist does it between two rounds.
    (game as unknown as { mode: unknown }).mode = MODES.ffa;
    goLive(game);
    assert.deepEqual(held(a), ['hammer', 'banana']);
    assert.equal(game.shuffle, null);
  });
});
