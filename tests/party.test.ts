import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { createBot } from '../src/server/game/bots.ts';
import { suggest, tally } from '../src/server/game/party.ts';
import { initPhysics } from '../src/server/game/physics.ts';
import { Room } from '../src/server/room.ts';
import { DEFAULT_BALANCE } from '../src/shared/balance.ts';
import { MAPS, createCollisionWorld, insideMap } from '../src/shared/maps/index.ts';
import { makeRandom } from '../src/shared/math.ts';
import { Button, isSpaceFree } from '../src/shared/movement.ts';
import type { GameEvent, ModeId } from '../src/shared/protocol.ts';
import { swingAt } from '../src/shared/swing.ts';
import { knockOut } from '../src/server/game/combat.ts';
import { goLive, join, newGame, place, run, step } from './helpers.ts';

before(initPhysics);

type Game = ReturnType<typeof newGame>;

function bots(game: Game, count: number): void {
  for (let id = 1; id <= count; id++) {
    const bot = createBot(game, 'hard');
    game.addPlayer(id, `Bot ${id}`, bot.loadout, bot.brain);
  }
}

/** Ticks until `done` or the time is up, collecting events. */
function until(game: Game, done: () => boolean, seconds: number, events: GameEvent[] = []): GameEvent[] {
  for (let i = 0; i < seconds * 60 && !done(); i++) {
    game.tick();
    if (game.shouldSnapshot()) events.push(...game.collectSnapshot().events);
  }
  assert.ok(done(), 'timed out');
  return events;
}

describe('Party-Playlist', () => {
  test('suggestions differ from each other and from what was just played', () => {
    const random = makeRandom(5);
    const played: ModeId[] = ['ffa', 'ball'];
    for (let i = 0; i < 50; i++) {
      const options = suggest(random, played, 'office');
      assert.equal(options.length, 3);
      assert.equal(new Set(options.map((o) => o.mode)).size, 3);
      assert.equal(new Set(options.map((o) => o.mapId)).size, 3);
      assert.ok(options.every((o) => o.mode !== 'ball' && o.mode !== 'ffa' && o.mapId !== 'office'));
    }
    assert.equal(tally(random, [0, 2, 1]), 1);
    assert.ok([0, 2].includes(tally(random, [1, 0, 1])));
  });

  test('a party of bots changes mode and arena and ends with a winner', () => {
    const game = newGame({ kind: 'party', partyRounds: 5, events: 'on', powerups: 'on' }, undefined, 3);
    bots(game, 8);
    game.start();
    const rounds: string[] = [];
    let votes = 0;
    let voting = false;
    for (let i = 0; i < 60 * 60 * 14 && (game.phase as string) !== 'matchEnd'; i++) {
      game.tick();
      if (game.phase === 'countdown' && rounds.length < game.round) {
        rounds.push(`${game.mode.id}@${game.map.id}`);
        if (game.mode.teams) assert.equal(new Set([...game.players.values()].map((p) => p.team)).size, 2, 'two sides');
        else assert.ok([...game.players.values()].every((p) => p.team === -1), 'no sides');
        assert.equal(game.totalRounds(), 5);
        assert.equal(game.ball !== null, game.mode.id === 'ball');
        assert.equal([...game.props.values()].filter((p) => p.type === 'bigball').length, game.mode.id === 'ball' ? 1 : 0);
      }
      if (!!game.vote !== voting) {
        voting = !!game.vote;
        if (voting) votes++;
      }
      if (game.shouldSnapshot()) game.collectSnapshot();
    }
    console.log('party', rounds);
    assert.equal(game.phase, 'matchEnd');
    assert.equal(rounds.length, 5);
    assert.equal(votes, 4, 'a vote between every two rounds');
    assert.ok(rounds.every((r, i) => i === 0 || r.split('@')[0] !== rounds[i - 1]!.split('@')[0]));
    assert.ok(game.winners.length > 0);
    game.dispose();
  });

  test('the vote of the humans decides, and the wait ends once all have chosen', () => {
    const game = newGame({ kind: 'party', partyRounds: 3, roundTime: 30 }, undefined, 4);
    const a = join(game, 1);
    const b = join(game, 2);
    game.start();
    // Not open yet.
    game.castVote(a.id, 1);
    until(game, () => !!game.vote, 200);
    const wanted = game.vote!.options[2]!;
    game.castVote(a.id, 2);
    game.castVote(a.id, 7);
    assert.deepEqual(game.matchState().vote!.counts, [0, 0, 1]);
    game.castVote(b.id, 2);
    until(game, () => game.phase === 'countdown', 2);
    assert.equal(game.mode.id, wanted.mode);
    assert.equal(game.map.id, wanted.mapId);
    assert.equal(game.vote, null);
    game.dispose();
  });

  test('the room starts a party by default, with surprises on', () => {
    const room = new Room(DEFAULT_BALANCE);
    room.updateSettings({ events: 'off', powerups: 'off', bots: 3 });
    room.startMatch(1);
    assert.equal(room.game!.party, true);
    assert.equal(room.game!.settings.events, 'on');
    assert.equal(room.settings.events, 'off', 'the custom settings are left alone');
    room.endMatch();
  });
});

describe('Büroball', () => {
  function pitch(mapId = 'office') {
    const game = newGame({ mode: 'ball', mapId, rounds: 1, roundTime: 60 });
    const a = join(game, 1);
    const b = join(game, 2);
    goLive(game);
    run(game, 1);
    const ball = game.props.get(game.ball!.prop)!;
    return { game, a, b, ball };
  }

  for (const map of Object.values(MAPS)) {
    test(`${map.name}: kick-off and goals have room`, () => {
      const world = createCollisionWorld(map);
      const { spawn, goals } = map.ball;
      for (const at of [spawn, ...goals.map((g) => ({ x: g.x, y: g.y, z: g.z }))]) {
        assert.ok(insideMap(map, at.x, at.y, at.z), `${at.x}/${at.z} inside`);
        assert.ok(world.isFree(at.x - 0.8, 0.1, at.z - 0.8, at.x + 0.8, 1.8, at.z + 0.8), `${at.x}/${at.z} free`);
      }
      const { game, ball } = pitch(map.id);
      run(game, 2);
      const at = ball.body.translation();
      assert.ok(at.y > 0.6 && at.y < 1.2, `rests on the floor, y ${at.y}`);
      game.dispose();
    });
  }

  test('a ball in a goal counts for the other side, then it is kick-off again', () => {
    const { game, a, b, ball } = pitch();
    assert.notEqual(a.team, b.team);
    const defender = a.team === 0 ? a : b;
    const attacker = a.team === 0 ? b : a;
    const goal = game.map.ball.goals[0];
    ball.body.setTranslation({ x: goal.x - goal.nx * 0.2, y: 0.85, z: goal.z }, true);
    ball.owner = attacker.id;
    const events = run(game, 0.2);
    assert.ok(events.some((e) => e.k === 'goal' && e.team === 1 && e.id === attacker.id));
    assert.deepEqual(game.teamScore, [0, 1]);
    assert.equal(attacker.stats.roundScore, DEFAULT_BALANCE.ball.goalPoints);
    assert.equal(defender.stats.roundScore, 0);
    // Not counted twice while it lies there.
    run(game, DEFAULT_BALANCE.ball.kickoffPause + 0.5);
    assert.deepEqual(game.teamScore, [0, 1]);
    assert.ok(Math.abs(ball.body.translation().x - game.map.ball.spawn.x) < 1);
    game.dispose();
  });

  test('a lost ball comes back, and nobody can pick it up', () => {
    const { game, a, ball } = pitch();
    ball.body.setTranslation({ x: 40, y: 1, z: 40 }, true);
    run(game, 0.1);
    assert.ok(Math.abs(ball.body.translation().x - game.map.ball.spawn.x) < 1);
    run(game, 1);
    const at = ball.body.translation();
    place(a, at.x - 1.8, 0, at.z, -Math.PI / 2, -0.2);
    step(game, [[a, Button.Use]]);
    assert.equal(a.carry, 0);
    game.dispose();
  });

  test('a shove sends it rolling', () => {
    const { game, a, ball } = pitch();
    const at = { ...ball.body.translation() };
    place(a, at.x - 1.6, 0, at.z, -Math.PI / 2, -0.35);
    step(game, [[a, Button.Shove]]);
    run(game, 0.5);
    assert.ok(ball.body.translation().x > at.x + 1, `moved to ${ball.body.translation().x} from ${at.x}`);
    assert.equal(ball.owner, a.id);
    game.dispose();
  });

  for (const map of Object.values(MAPS)) {
    test(`${map.name}: bots play ball and score`, () => {
      let goals = 0;
      for (const seed of [2, 3]) {
        const game = newGame({ mode: 'ball', mapId: map.id, rounds: 1, roundTime: 120 }, undefined, seed);
        bots(game, 8);
        game.start();
        const events = until(game, () => (game.phase as string) === 'matchEnd', 150);
        goals += events.filter((e) => e.k === 'goal').length;
        game.dispose();
      }
      console.log(map.id, 'goals in 2×120 s', goals);
      assert.ok(goals > 0);
    });
  }
});

describe('Baustelle: der Kran', () => {
  const swing = MAPS.construction!.swing!;

  test('the load swings along Z and nothing built is in its way', () => {
    const world = createCollisionWorld(MAPS.construction!);
    for (let t = 0; t < swing.period; t += 0.05) {
      const { pos } = swingAt(swing, t);
      const r = swing.radius;
      assert.ok(world.isFree(pos.x - r, Math.max(0.01, pos.y - r), pos.z - r, pos.x + r, pos.y + r, pos.z + r), `free at ${pos.y}/${pos.z}`);
    }
    assert.ok(Math.abs(swingAt(swing, 0).pos.z) < 1e-9);
    assert.ok(swingAt(swing, swing.period / 4).pos.z > 7);
  });

  /** Keeps `p` on the spot until just before the load arrives, then lets go. */
  function inTheWay(game: Game, x: number) {
    const p = [...game.players.values()][0]!;
    // The load passes the middle every half period.
    const half = swing.period / 2;
    const arrival = Math.ceil((game.time + 1) / half) * half;
    while (game.time < arrival - 0.5) game.tick();
    place(p, x, 0, 0);
    game.collectSnapshot();
    return { p, events: run(game, 1) };
  }

  test('it sweeps away whoever stands there, but not beside it', () => {
    const game = newGame({ mode: 'ffa', mapId: 'construction', roundTime: 60 });
    join(game, 1);
    join(game, 2);
    goLive(game);
    place(game.players.get(2)!, 18, 0, 9);
    const beside = inTheWay(game, 3);
    assert.ok(!beside.events.some((e) => e.k === 'hit' && e.source === 'crane'));
    const hit = inTheWay(game, 0);
    assert.ok(hit.events.some((e) => e.k === 'hit' && e.source === 'crane' && e.target === 1));
    assert.ok(hit.p.ragdoll);
    game.dispose();
  });

  test('bots mostly stay out of its way', () => {
    const game = newGame({ mode: 'ffa', mapId: 'construction', rounds: 1, roundTime: 120 }, undefined, 6);
    bots(game, 8);
    game.start();
    const events = until(game, () => (game.phase as string) === 'matchEnd', 150);
    const swept = events.filter((e) => e.k === 'hit' && e.source === 'crane').length;
    const kos = events.filter((e) => e.k === 'ko').length;
    console.log('crane hits', swept, 'of', kos, 'knock-outs');
    assert.ok(swept < 25, `${swept} hits`);
    game.dispose();
  });
});

describe('Poltergeist', () => {
  function haunted(mode: 'lms' | 'ffa') {
    const game = newGame({ mode, rounds: 1, winsNeeded: 3, roundTime: 60 });
    const a = join(game, 1);
    const b = join(game, 2);
    const c = join(game, 3);
    goLive(game);
    place(b, 0, 0, 7);
    knockOut(game, a, 0, 'fall', true);
    run(game, 0.1);
    return { game, a, b, c };
  }

  test('whoever is out can drop a banana, but only now and then', () => {
    const { game, a, b } = haunted('lms');
    const bananas = () => [...game.items.values()].filter((i) => i.kind === 'banana' && i.owner === a.id).length;
    game.haunt(a.id, b.id);
    assert.equal(bananas(), 0, 'not straight after dying');
    run(game, DEFAULT_BALANCE.haunt.delay);
    assert.equal(game.selfState(a).haunt, 0);
    game.haunt(a.id, b.id);
    game.haunt(a.id, b.id);
    assert.equal(bananas(), 1);
    assert.ok(game.selfState(a).haunt > 5);
    // It falls and lies at their feet.
    run(game, 1);
    const banana = [...game.items.values()].find((i) => i.owner === a.id);
    assert.ok(banana && banana.pos.y < 0.2 && Math.hypot(banana.pos.x - b.move.x, banana.pos.z - b.move.z) < 0.5);
    game.dispose();
  });

  test('the living and respawn modes get none', () => {
    const lms = haunted('lms');
    run(lms.game, 4);
    lms.game.haunt(lms.b.id, lms.c.id);
    lms.game.haunt(lms.a.id, lms.a.id);
    assert.equal(lms.game.items.size, 0);
    assert.equal(lms.game.selfState(lms.b).haunt, -1);
    lms.game.dispose();

    const ffa = haunted('ffa');
    assert.equal(ffa.game.selfState(ffa.a).haunt, -1);
    ffa.game.haunt(ffa.a.id, ffa.b.id);
    assert.equal(ffa.game.items.size, 0);
    ffa.game.dispose();
  });
});
