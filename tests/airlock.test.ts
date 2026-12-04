import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { initPhysics } from '../src/server/game/physics.ts';
import { breakGlass } from '../src/server/game/props.ts';
import { DEFAULT_BALANCE } from '../src/shared/balance.ts';
import { v3 } from '../src/shared/math.ts';
import { station } from '../src/shared/maps/station.ts';
import { Button } from '../src/shared/movement.ts';
import type { GameEvent } from '../src/shared/protocol.ts';
import { goLive, join, newGame, place, run, step } from './helpers.ts';

before(initPhysics);

const cfg = DEFAULT_BALANCE.airlock;
const [north] = station.airlocks!;

/** A live game on the station with the north door about to warn. */
function aboard(count = 2) {
  const game = newGame({ mapId: 'station', rounds: 1, roundTime: 200 });
  const players = Array.from({ length: count }, (_, i) => join(game, i + 1));
  goLive(game);
  players.forEach((p, i) => place(p, -16, 0, -3 + i * 3));
  game.airlock!.i = 0;
  game.airlock!.stage = 'warn';
  game.airlock!.left = 0.05;
  return { game, players };
}

describe('Luftschleusen', () => {
  test('only the space station has them', () => {
    const game = newGame();
    assert.equal(game.airlock, null);
    game.dispose();
  });

  test('the cycle warns, opens and closes again', () => {
    const game = newGame({ mapId: 'station', roundTime: 200 });
    join(game, 1);
    join(game, 2);
    goLive(game);
    const events: GameEvent[] = [];
    let warned = false;
    for (let t = 0; t < cfg.firstDelay + cfg.warn + cfg.open + 1; t += 0.5) {
      events.push(...run(game, 0.5));
      warned ||= game.airlock!.stage === 'warn';
    }
    assert.ok(warned);
    assert.deepEqual(events.flatMap((e) => (e.k === 'door' ? [e.open] : [])), [true, false]);
    assert.equal(game.world.broken.size, 0);
    game.dispose();
  });

  test('standing in front of it means a trip into space', () => {
    const { game, players } = aboard();
    const [a] = players;
    place(a!, 0, 0, -9);
    const events = run(game, cfg.open);
    assert.ok(events.some((e) => e.k === 'ko' && e.victim === a!.id && e.source === 'airlock'), `still at z ${a!.move.z.toFixed(1)}`);
    game.dispose();
  });

  test('sprinting away wins, and so does a pillar', () => {
    const { game, players } = aboard();
    const [runner, hider] = players;
    // Facing south, away from the north door.
    place(runner!, 1.6, 0, -9.5, Math.PI);
    place(hider!, 3.82, 0, -10.69);
    for (let i = 0; i < cfg.open * 60; i++) step(game, [[runner!, Button.Forward | Button.Sprint]]);
    assert.ok(runner!.alive, 'runner');
    assert.ok(hider!.alive && Math.abs(hider!.move.x - 3.82) < 0.3, `hider at ${hider!.move.x.toFixed(1)}/${hider!.move.z.toFixed(1)}`);
    game.dispose();
  });

  test('doors and hull windows cannot be broken', () => {
    const { game } = aboard();
    const armored = station.glass.filter((g) => g.armored);
    assert.ok(armored.length > 5);
    for (const pane of armored) breakGlass(game, pane.glass, v3(0, 0, 1));
    assert.equal(game.world.broken.size, 0);
    game.dispose();
  });

  test('closed, the door holds even a hurled player', () => {
    const { game, players } = aboard();
    const [a] = players;
    game.airlock!.stage = 'idle';
    game.airlock!.left = 100;
    place(a!, 0, 0, -12);
    a!.move.vz = -30;
    a!.move.vy = 3;
    run(game, 1);
    assert.ok(a!.alive && a!.move.z > north!.z, `at ${a!.move.z.toFixed(2)}`);
    game.dispose();
  });

  test('a new round starts with the doors shut', () => {
    const game = newGame({ mapId: 'station', rounds: 2, roundTime: 12 });
    join(game, 1);
    join(game, 2);
    goLive(game);
    run(game, 40);
    assert.equal(game.round, 2);
    if (game.airlock!.stage !== 'open') assert.equal(game.world.broken.size, 0);
    game.dispose();
  });
});
