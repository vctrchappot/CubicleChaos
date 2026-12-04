import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { createBot } from '../src/server/game/bots.ts';
import { navGraph } from '../src/server/game/nav.ts';
import { initPhysics } from '../src/server/game/physics.ts';
import { MAPS, createCollisionWorld, insideMap } from '../src/shared/maps/index.ts';
import { Button, isSpaceFree } from '../src/shared/movement.ts';
import type { GameEvent } from '../src/shared/protocol.ts';
import { goLive, join, newGame, place, step } from './helpers.ts';

before(initPhysics);

type Game = ReturnType<typeof newGame>;

/** Advances the game and collects what happened. */
function run(game: Game, seconds: number): GameEvent[] {
  const events: GameEvent[] = [];
  for (let i = 0; i < seconds * 60; i++) {
    step(game);
    if (game.shouldSnapshot()) events.push(...game.collectSnapshot().events);
  }
  return events;
}

describe('out of bounds', () => {
  for (const [name, x, y, z] of [['roof', 0, 7.9, 0], ['outer ledge', 0, 3.9, -15.7]] as const) {
    test(`staying on the ${name} eliminates after the grace time`, () => {
      const game = newGame();
      const p = join(game, 1);
      join(game, 2);
      goLive(game);
      // Held in place: the point is the rule, not the geometry underneath.
      const events: GameEvent[] = [];
      let died = -1;
      for (let i = 0; i < 180 && died < 0; i++) {
        place(p, x, y, z);
        step(game);
        if (game.shouldSnapshot()) events.push(...game.collectSnapshot().events);
        if (!p.alive) died = i / 60;
      }
      assert.ok(died > 1.3 && died < 1.8, `died after ${died} s`);
      assert.ok(events.some((e) => e.k === 'ko' && e.victim === 1 && e.ringout) || run(game, 0.1).some((e) => e.k === 'ko'));
      game.dispose();
    });
  }

  test('a short trip outside is forgiven', () => {
    const game = newGame();
    const p = join(game, 1);
    join(game, 2);
    goLive(game);
    for (let i = 0; i < 60; i++) {
      place(p, 0, 7.9, 0);
      step(game);
    }
    place(p, 0, 0, 7);
    run(game, 2);
    assert.ok(p.alive);
    assert.equal(p.outside, 0);
    game.dispose();
  });
});

describe('arenas', () => {
  for (const map of Object.values(MAPS)) {
    test(`${map.name}: spawns, coffee and waypoints are inside and usable`, () => {
      const world = createCollisionWorld(map);
      for (const s of map.spawns) {
        assert.ok(insideMap(map, s.x, s.y, s.z), `spawn ${s.x}/${s.y}/${s.z} inside`);
        assert.ok(isSpaceFree(world, s.x, s.y, s.z, 1.78), `spawn ${s.x}/${s.y}/${s.z} free`);
      }
      for (const c of [...map.coffee, ...map.mystery, ...map.waypoints]) assert.ok(insideMap(map, c.x, c.y, c.z), `point ${c.x}/${c.y}/${c.z} inside`);
      assert.ok(insideMap(map, map.goal.x, map.goal.y, map.goal.z), 'mug home inside');
      assert.ok(isSpaceFree(world, map.goal.x, map.goal.y, map.goal.z, 1.78), 'mug home free');
      assert.ok(world.raycast({ x: map.goal.x, y: map.goal.y + 0.5, z: map.goal.z }, { x: 0, y: -1, z: 0 }, 0.6), 'mug home on a floor');
      // A mystery box must be reachable: room to stand and a floor right below.
      assert.ok(map.mystery.length >= 4);
      for (const b of map.mystery) {
        assert.ok(isSpaceFree(world, b.x, b.y, b.z, 1.78), `box ${b.x}/${b.y}/${b.z} free`);
        assert.ok(world.raycast({ x: b.x, y: b.y + 0.5, z: b.z }, { x: 0, y: -1, z: 0 }, 0.6), `box ${b.x}/${b.y}/${b.z} on a floor`);
      }
    });

    test(`${map.name}: bots can reach every waypoint`, () => {
      const graph = navGraph(map, createCollisionWorld(map));
      const seen = new Set([0]);
      const open = [0];
      while (open.length) {
        for (const next of graph.links[open.pop()!]!) {
          if (seen.has(next)) continue;
          seen.add(next);
          open.push(next);
        }
      }
      const lost = graph.points.filter((_, i) => !seen.has(i)).map((p) => `${p.x}/${p.y}/${p.z}`);
      assert.deepEqual(lost, []);
    });

    test(`${map.name}: furniture settles without falling or leaving`, () => {
      const game = newGame({ mapId: map.id });
      join(game, 1);
      goLive(game);
      run(game, 3);
      for (const prop of game.props.values()) {
        const c = prop.body.translation();
        assert.ok(Math.hypot(c.x - prop.spawn.x, c.y - prop.spawn.y, c.z - prop.spawn.z) < 0.35, `${prop.type} moved from ${prop.spawn.x}/${prop.spawn.y}/${prop.spawn.z} to ${c.x.toFixed(2)}/${c.y.toFixed(2)}/${c.z.toFixed(2)}`);
      }
      game.dispose();
    });

    test(`${map.name}: bots play a match with events`, () => {
      const game = newGame({ mapId: map.id, events: 'on', powerups: 'on', rounds: 3, roundTime: 40 }, undefined, 11);
      for (let id = 1; id <= 8; id++) {
        const bot = createBot(game, 'hard');
        game.addPlayer(id, `Bot ${id}`, bot.loadout, bot.brain);
      }
      game.start();
      const events: string[] = [];
      const ko = new Map<string, number>();
      const rolled = new Map<string, number>();
      let ticks = 0;
      while ((game.phase as string) !== 'lobby' && ticks < 60 * 60 * 8) {
        game.tick();
        ticks++;
        if (game.event && events.length < game.round) events.push(game.event);
        if (!game.shouldSnapshot()) continue;
        for (const e of game.collectSnapshot().events) {
          if (e.k === 'ko') ko.set(e.source, (ko.get(e.source) ?? 0) + 1);
          if (e.k === 'effect') rolled.set(e.effect, (rolled.get(e.effect) ?? 0) + 1);
        }
      }
      console.log(map.id, 'events', events, 'ko', Object.fromEntries(ko), 'boxes', Object.fromEntries(rolled));
      assert.ok(rolled.size > 0, 'bots stumble into mystery boxes');
      assert.equal(game.phase, 'lobby');
      assert.equal(events.length, 3);
      assert.ok(events.every((e, i) => e !== events[i + 1]), 'no event twice in a row');
      assert.ok([...ko.values()].reduce((a, b) => a + b, 0) >= 5);
      // Normal play must not be punished by the bounds rule.
      assert.ok((ko.get('bounds') ?? 0) <= 2, `bounds knock-outs: ${ko.get('bounds')}`);
      game.dispose();
    });
  }

  for (const [name, x, z, yaw] of [['gym', -20.3, 13.8, 0], ['hall', 21.5, -3.5, Math.PI / 2]] as const) {
    test(`school: the ${name} stairs lead up`, () => {
      const game = newGame({ mapId: 'school' });
      const p = join(game, 1);
      goLive(game);
      place(p, x, 0, z, yaw);
      for (let i = 0; i < 75; i++) step(game, [[p, Button.Forward]]);
      assert.ok(p.move.y > 3.5, `reached height ${p.move.y.toFixed(2)} at ${p.move.x.toFixed(1)}/${p.move.z.toFixed(1)}`);
      game.dispose();
    });
  }

  test('rotation changes the arena every round', () => {
    const game = newGame({ mapId: 'rotate', rounds: 3, roundTime: 30 });
    join(game, 1);
    join(game, 2);
    game.start();
    const maps: string[] = [game.map.id];
    for (let i = 0; i < 60 * 150 && (game.phase as string) !== 'lobby'; i++) {
      game.tick();
      if (game.map.id !== maps.at(-1)) maps.push(game.map.id);
    }
    assert.equal(maps.length, 3, maps.join(' → '));
    assert.equal(new Set(maps).size, 3, maps.join(' → '));
    game.dispose();
  });
});
