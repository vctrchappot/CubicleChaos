import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { Button } from '../src/shared/movement.ts';
import type { GameEvent } from '../src/shared/protocol.ts';
import { initPhysics } from '../src/server/game/physics.ts';
import { createBot } from '../src/server/game/bots.ts';
import { fire, goLive, join, newGame, place, run, step } from './helpers.ts';

before(() => initPhysics());

// Yaw 0 looks towards -Z. The lounge corridor around z=5.5 is free of furniture.
describe('gadgets', () => {
  const duel = (loadout: Parameters<typeof join>[2]) => {
    const game = newGame();
    const a = join(game, 1, loadout);
    const b = join(game, 2, loadout);
    goLive(game);
    place(a, 0, 0, 7.5);
    place(b, 0, 0, 3.5);
    run(game, 0.2);
    return { game, a, b };
  };

  test('boxer launches the target away and ragdolls it', () => {
    const { game, a, b } = duel(['boxer', 'taser']);
    fire(game, a);
    const events = run(game, 0.6);
    assert.ok(events.some((e) => e.k === 'hit' && e.source === 'boxer' && e.target === 2));
    assert.ok(b.move.z < 1, `target should fly north, z=${b.move.z}`);
    assert.ok(b.nerves < 80);
  });

  test('taser sends the target up and into the ceiling', () => {
    const { game, a, b } = duel(['taser', 'boxer']);
    a.pitch = -0.1;
    fire(game, a);
    let top = 0;
    const events = run(game, 1.5, () => (top = Math.max(top, b.move.y)));
    assert.ok(events.some((e) => e.k === 'hit' && e.source === 'taser'));
    assert.ok(top > 4.5, `should fly high, got ${top}`);
    assert.ok(events.some((e) => e.k === 'bonk' && e.ceiling), 'expected a ceiling bonk');
  });

  test('ragdoll ends, grants immunity and cannot be chained', () => {
    const { game, a, b } = duel(['taser', 'boxer']);
    fire(game, a);
    run(game, 0.6);
    assert.ok(b.ragdoll, 'ragdolled');
    run(game, 6);
    assert.equal(b.ragdoll, null);
    assert.ok(b.alive);
    place(a, b.move.x, b.move.y, b.move.z + 3);
    b.immunity = 1;
    a.gadgets[0]!.cd = 0;
    a.pitch = -0.15;
    fire(game, a);
    run(game, 0.5);
    assert.equal(b.ragdoll, null, 'immune players are not ragdolled again');
  });

  test('extinguisher recoil enables a rocket jump', () => {
    const { game, a } = duel(['extinguisher', 'boxer']);
    a.pitch = -1.5;
    step(game, [[a, Button.Jump]]);
    step(game, [[a, Button.Fire]]);
    let top = 0;
    run(game, 1, () => (top = Math.max(top, a.move.y)));
    assert.ok(top > 3, `rocket jump height ${top}`);
  });

  test('running over a banana slips, sneaking does not', () => {
    for (const sneaking of [false, true]) {
      const { game, a, b } = duel(['banana', 'boxer']);
      place(b, 0, 0, 3.5, Math.PI);
      game.items.set(5000, {
        id: 5000, kind: 'banana', owner: a.id, pos: { x: 0, y: 0.01, z: 5 }, vel: { x: 0, y: 0, z: 0 },
        age: 2, life: 30, traveled: 0, stuck: true, lag: 0,
      });
      place(a, 6, 0, 8);
      const events: GameEvent[] = [];
      for (let i = 0; i < 90; i++) {
        step(game, [[b, Button.Forward | (sneaking ? Button.Crouch : Button.Sprint)]]);
        events.push(...game.collectSnapshot().events);
      }
      assert.equal(events.some((e) => e.k === 'slip'), !sneaking, `sneaking=${sneaking}`);
    }
  });

  test('bounce pad launches players', () => {
    const { game, a } = duel(['pad', 'boxer']);
    a.pitch = -0.7;
    fire(game, a);
    let top = 0;
    for (let i = 0; i < 150; i++) {
      step(game, [[a, Button.Forward]]);
      top = Math.max(top, a.move.y);
    }
    assert.ok(top > 3, `pad height ${top}`);
  });

  test('blower pushes without hurting and overheats', () => {
    const { game, a, b } = duel(['blower', 'boxer']);
    const start = b.move.z;
    for (let i = 0; i < 90; i++) step(game, [[a, Button.Fire]]);
    assert.ok(b.move.z < start - 1.5, `pushed from ${start} to ${b.move.z}`);
    assert.equal(b.nerves, 100);
    for (let i = 0; i < 150; i++) step(game, [[a, Button.Fire]]);
    assert.ok(a.gadgets[0]!.locked > 0 || a.gadgets[0]!.heat > 0.5);
  });

  test('plunger yanks a target towards the shooter and reels to walls', () => {
    const { game, a, b } = duel(['plunger', 'boxer']);
    a.pitch = -0.12;
    fire(game, a);
    run(game, 0.3);
    assert.ok(b.move.z > 4, `yanked towards shooter, z=${b.move.z}`);
    run(game, 4);
    place(a, 0, 0, 7.5, 0, 0.9);
    place(b, 8, 0, 8);
    a.gadgets[0]!.cd = 0;
    fire(game, a);
    let top = 0;
    run(game, 0.8, () => (top = Math.max(top, a.move.y)));
    assert.ok(top > 1.5, `reeled upwards, ${top}`);
  });

  test('gravity gun grabs a prop and fires it at a player', () => {
    const { game, a, b } = duel(['gravity', 'boxer']);
    const chair = [...game.props.values()].find((p) => p.type === 'chair')!;
    chair.body.setTranslation({ x: 0, y: 0.52, z: 5.5 }, true);
    place(b, 0, 0, 1.5);
    a.pitch = -0.5;
    run(game, 0.05);
    fire(game, a);
    assert.equal(a.carry, chair.id);
    a.pitch = -0.1;
    run(game, 1.2);
    fire(game, a);
    const events = run(game, 0.8);
    assert.ok(events.some((e) => e.k === 'hit' && e.source === 'prop' && e.target === b.id), 'chair hits target');
  });

  test('attacking ends spawn protection', () => {
    for (const loadout of [['boxer', 'taser'], ['banana', 'pad']] as const) {
      const { game, a } = duel([...loadout]);
      a.protection = 1;
      fire(game, a);
      assert.equal(a.protection, 0, loadout[0]);
    }
  });

  test('hands: grab, charge and throw', () => {
    const { game, a } = duel(['boxer', 'taser']);
    const box = [...game.props.values()].find((p) => p.type === 'box')!;
    box.body.setTranslation({ x: 0, y: 0.26, z: 6 }, true);
    a.pitch = -0.7;
    run(game, 0.1);
    step(game, [[a, Button.Use]]);
    step(game, [[a, 0]]);
    assert.equal(a.carry, box.id);
    a.pitch = 0.1;
    for (let i = 0; i < 40; i++) step(game, [[a, Button.Fire]]);
    step(game, [[a, 0]]);
    assert.equal(a.carry, 0);
    assert.ok(Math.abs(box.body.linvel().z) > 10);
  });
});

describe('environment', () => {
  test('a punched player flies through a window and rings out, crediting the attacker', () => {
    const game = newGame();
    const a = join(game, 1);
    const b = join(game, 2);
    goLive(game);
    place(a, 1.7, 0, 10.5, Math.PI);
    place(b, 1.7, 0, 13.4);
    run(game, 0.2);
    fire(game, a);
    const events = run(game, 4);
    assert.ok(events.some((e) => e.k === 'glass'), 'window breaks');
    const ko = events.find((e) => e.k === 'ko');
    assert.ok(ko && ko.k === 'ko' && ko.ringout && ko.killer === 1 && ko.victim === 2, JSON.stringify(ko));
    assert.equal(a.stats.score, 2);
  });

  test('walking does not break glass', () => {
    const game = newGame();
    const a = join(game, 1);
    goLive(game);
    place(a, 0, 0, 13, Math.PI);
    for (let i = 0; i < 120; i++) step(game, [[a, Button.Forward]]);
    assert.equal(game.world.broken.size, 0);
    assert.ok(a.move.z < 15.2 && a.move.y > -0.1);
  });

  test('stairs lead up to the gallery', () => {
    const game = newGame();
    const a = join(game, 1);
    goLive(game);
    place(a, 1.7, 0, -3);
    for (let i = 0; i < 75; i++) step(game, [[a, Button.Forward]]);
    assert.ok(a.move.y > 3.5, `reached y=${a.move.y} z=${a.move.z}`);
  });

  test('furniture is at rest after settling and nothing falls through the floor', () => {
    const game = newGame();
    join(game, 1);
    goLive(game);
    run(game, 6);
    for (const prop of game.props.values()) {
      const t = prop.body.translation();
      assert.ok(t.y > -0.1, `${prop.type} #${prop.id} fell to ${t.y}`);
      const d = Math.hypot(t.x - prop.spawn.x, t.y - prop.spawn.y, t.z - prop.spawn.z);
      assert.ok(d < 0.7, `${prop.type} #${prop.id} moved ${d.toFixed(2)} from its spawn (${prop.spawn.x},${prop.spawn.z})`);
    }
    const awake = [...game.props.values()].filter((p) => !p.body.isSleeping());
    assert.equal(awake.length, 0, `still awake: ${awake.map((p) => p.type)}`);
  });
});

describe('bot matches', () => {
  for (const mode of ['ffa', 'lms'] as const) {
    test(`${mode}: eight bots play a whole match`, () => {
      const game = newGame({ mode, rounds: 2, winsNeeded: 2, roundTime: 45 }, undefined, 7);
      for (let id = 1; id <= 8; id++) {
        const bot = createBot(game, 'hard');
        game.addPlayer(id, `Bot ${id}`, bot.loadout, bot.brain);
      }
      game.start();
      const counts = new Map<string, number>();
      const sources = new Map<string, number>();
      let ticks = 0;
      let longestRagdoll = 0;
      const started = performance.now();
      while ((game.phase as string) !== 'lobby' && ticks < 60 * 60 * 15) {
        game.tick();
        ticks++;
        for (const p of game.players.values()) {
          if (p.alive && p.ragdoll) longestRagdoll = Math.max(longestRagdoll, p.ragdoll.time);
        }
        if (game.shouldSnapshot()) {
          const snap = game.collectSnapshot();
          for (const e of snap.events) {
            counts.set(e.k, (counts.get(e.k) ?? 0) + 1);
            if (e.k === 'ko') sources.set(e.source + (e.ringout ? '+ringout' : ''), (sources.get(e.source + (e.ringout ? '+ringout' : '')) ?? 0) + 1);
          }
          for (const p of snap.players) assert.ok(p.p.every(Number.isFinite), 'finite position');
        }
      }
      const perTick = (performance.now() - started) / ticks;
      console.log(mode, 'rounds', game.round, 'minutes', (ticks / 3600).toFixed(1), 'ms/tick', perTick.toFixed(2));
      console.log('  events', Object.fromEntries(counts));
      console.log('  ko sources', Object.fromEntries(sources));
      console.log('  stats', [...game.players.values()].map((p) => `${p.loadout.join('+')} s${p.stats.score} k${p.stats.kos} d${p.stats.deaths} w${p.stats.wins}`));
      assert.equal(game.phase, 'lobby', 'match finishes');
      assert.ok((counts.get('ko') ?? 0) >= 5, 'bots knock each other out');
      assert.ok(longestRagdoll <= game.balance.combat.maxRagdoll + 3.1, `ragdolls stay time limited (${longestRagdoll.toFixed(1)} s)`);
      assert.ok(perTick < 8, 'fast enough for 60 Hz');
      assert.ok(ticks / 3600 < 6.5, 'a match stays short');
      game.dispose();
    });
  }
});
