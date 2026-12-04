import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { swapPlayers } from '../src/server/game/gadgets/stamp.ts';
import { initPhysics } from '../src/server/game/physics.ts';
import { v3 } from '../src/shared/math.ts';
import { Button } from '../src/shared/movement.ts';
import type { Loadout, MatchSettings } from '../src/shared/protocol.ts';
import { fire, goLive, join, newGame, place, run, step } from './helpers.ts';

before(initPhysics);

/** Two players facing each other along -Z. */
function duel(loadout: Loadout, distance: number, settings: Partial<MatchSettings> = {}) {
  const game = newGame(settings);
  const a = join(game, 1, loadout);
  const b = join(game, 2);
  goLive(game);
  place(a, 0, 0, 7);
  place(b, 0, 0, 7 - distance);
  run(game, 0.2);
  return { game, a, b };
}

describe('Versetzungsstempel', () => {
  test('swaps the places without any damage', () => {
    const { game, a, b } = duel(['stamp', 'taser'], 5);
    fire(game, a);
    const events = run(game, 0.4);
    assert.ok(events.some((e) => e.k === 'swap' && e.id === a.id && e.target === b.id));
    assert.ok(Math.abs(a.move.z - 2) < 0.3 && Math.abs(b.move.z - 7) < 0.3, `a ${a.move.z.toFixed(2)}, b ${b.move.z.toFixed(2)}`);
    assert.equal(b.nerves, 100);
    assert.equal(b.lastHit?.id, a.id);
    game.dispose();
  });

  test('a protected player stays put', () => {
    const { game, a, b } = duel(['stamp', 'taser'], 5);
    fire(game, a);
    b.protection = 5;
    run(game, 0.4);
    assert.ok(Math.abs(a.move.z - 7) < 0.3);
    game.dispose();
  });

  test('whoever is falling hands the fall to the victim, and gets the credit', () => {
    const { game, a, b } = duel(['stamp', 'taser'], 5);
    // Below the floor outside the south facade.
    place(a, 0, -2, 17);
    a.move.ground = false;
    a.move.vy = -12;
    assert.ok(swapPlayers(game, a, b));
    assert.equal(b.move.vy, -12);
    run(game, 2.5);
    assert.ok(a.alive, 'the shooter is back inside');
    assert.equal(b.stats.deaths, 1);
    assert.equal(a.stats.kos, 1);
    game.dispose();
  });
});

describe('Quietschhammer', () => {
  test('knocks over whoever stands close, after the wind-up', () => {
    const { game, a, b } = duel(['hammer', 'taser'], 1.6);
    step(game, [[a, Button.Fire, 0]]);
    assert.equal(b.nerves, 100, 'not before the swing');
    for (let i = 0; i < 24; i++) step(game, [[a, 0, 0]]);
    assert.ok(b.nerves < 100);
    assert.ok(b.ragdoll);
    game.dispose();
  });

  test('misses at a distance', () => {
    const { game, a, b } = duel(['hammer', 'taser'], 4.5);
    fire(game, a);
    for (let i = 0; i < 30; i++) step(game, [[a, 0, 0]]);
    assert.equal(b.nerves, 100);
    game.dispose();
  });
});

describe('Leimtube', () => {
  function glued() {
    const ctx = duel(['glue', 'taser'], 9);
    ctx.a.pitch = -0.5;
    fire(ctx.game, ctx.a);
    run(ctx.game, 1.5);
    const patch = [...ctx.game.items.values()].find((i) => i.kind === 'glue')!;
    return { ...ctx, patch };
  }

  test('the blob lands and holds the feet', () => {
    const { game, b, patch } = glued();
    assert.ok(patch, 'a patch on the floor');
    place(b, patch.pos.x, patch.pos.y, patch.pos.z);
    // Running and jumping barely get anywhere.
    for (let i = 0; i < 40; i++) step(game, [[b, Button.Forward | Button.Sprint | (i === 5 ? Button.Jump : 0), 0]]);
    assert.ok(Math.hypot(b.move.x - patch.pos.x, b.move.z - patch.pos.z) < 1.5);
    assert.ok(b.move.y < patch.pos.y + 0.05, 'no jump');
    game.dispose();
  });

  test('only two patches per player, and they dry up', () => {
    const { game, a } = glued();
    for (let i = 0; i < 3; i++) {
      a.gadgets[0]!.cd = 0;
      fire(game, a);
      run(game, 1);
    }
    assert.equal([...game.items.values()].filter((i) => i.kind === 'glue' || i.kind === 'glueshot').length, 2);
    run(game, 16);
    assert.equal([...game.items.values()].filter((i) => i.kind === 'glue').length, 0);
    game.dispose();
  });

  test('works for team mates too, it is only glue', () => {
    const { game, a, b } = duel(['glue', 'taser'], 4, { mode: 'teams' });
    b.team = a.team;
    game.items.set(1, { id: 1, kind: 'glue', owner: a.id, pos: v3(0, 0, 3), vel: v3(), age: 0, life: 10, traveled: 0, stuck: true, lag: 0 });
    for (let i = 0; i < 30; i++) step(game, [[b, Button.Right, 0]]);
    assert.ok(Math.abs(b.move.x) < 1.2);
    game.dispose();
  });
});
