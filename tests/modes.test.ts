import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { createBot } from '../src/server/game/bots.ts';
import { applyHit, knockOut } from '../src/server/game/combat.ts';
import { initPhysics } from '../src/server/game/physics.ts';
import { Room } from '../src/server/room.ts';
import { DEFAULT_BALANCE } from '../src/shared/balance.ts';
import { TEAMS } from '../src/shared/content.ts';
import { v3 } from '../src/shared/math.ts';
import { connect, tell } from './fake.ts';
import { fire, goLive, join, newGame, place, run } from './helpers.ts';

before(initPhysics);

const hit = (attacker: number) => ({ attacker, source: 'boxer' as const, damage: 20, ragdoll: 1, impulse: v3(10, 5, 0) });

describe('Abteilungskampf', () => {
  function four() {
    const game = newGame({ mode: 'teams', rounds: 2, roundTime: 30 });
    const players = [1, 2, 3, 4].map((id) => join(game, id));
    goLive(game);
    return { game, players };
  }

  test('the sides are even', () => {
    const { game, players } = four();
    assert.deepEqual([0, 1].map((t) => players.filter((p) => p.team === t).length), [2, 2]);
    game.dispose();
  });

  test('no friendly fire, but enemies still hit', () => {
    const { game, players } = four();
    const [a] = players;
    const mate = players.find((p) => p !== a && p.team === a!.team)!;
    const enemy = players.find((p) => p.team !== a!.team)!;
    for (const p of players) p.protection = 0;
    assert.equal(applyHit(game, mate, hit(a!.id)), false);
    assert.equal(mate.nerves, 100);
    assert.equal(applyHit(game, enemy, hit(a!.id)), true);
    game.dispose();
  });

  test('a shot passes through a team mate and hits the enemy behind', () => {
    const { game, players } = four();
    const [a] = players;
    const mate = players.find((p) => p !== a && p.team === a!.team)!;
    const [enemy, other] = players.filter((p) => p.team !== a!.team);
    place(a!, 0, 0, 7);
    place(mate, 0, 0, 5);
    place(enemy!, 0, 0, 3);
    place(other!, 15, 0, 0);
    fire(game, a!);
    run(game, 0.5);
    assert.equal(mate.nerves, 100);
    assert.ok(enemy!.nerves < 100);
    game.dispose();
  });

  test('points count for the side and decide round and match', () => {
    const { game, players } = four();
    const [a] = players;
    const enemy = players.find((p) => p.team !== a!.team)!;
    knockOut(game, enemy, a!.id, 'boxer', true);
    assert.equal(game.teamScore[a!.team as 0 | 1], 2);
    run(game, 31);
    assert.equal(game.phase, 'roundEnd');
    assert.deepEqual(game.winners.slice().sort(), players.filter((p) => p.team === a!.team).map((p) => p.id).sort());
    assert.equal(game.matchState().teams!.wins[a!.team as 0 | 1], 1);
    run(game, 50);
    assert.equal(game.phase, 'matchEnd');
    assert.ok(game.winners.includes(a!.id) && !game.winners.includes(enemy.id));
    game.dispose();
  });

  test('wishes are respected, but never leave one side empty', () => {
    const room = new Room(DEFAULT_BALANCE);
    const host = connect(room, '10.0.0.1', 'Host');
    const ada = connect(room, '10.0.0.2', 'Ada');
    tell(room, host, { t: 'settings', settings: { mode: 'teams' } });
    tell(room, host, { t: 'team', team: 1 });
    assert.equal(host.find('lobby')!.players[0]!.color, TEAMS[1].color);
    tell(room, ada, { t: 'team', team: 1 });
    room.startMatch(1);
    const teams = host.find('lobby')!.players.map((p) => p.team);
    assert.deepEqual(teams.slice().sort(), [0, 1]);
    room.endMatch();
  });
});

describe('Goldene Tasse', () => {
  function two() {
    const game = newGame({ mode: 'mug', roundTime: 40 });
    const a = join(game, 1);
    const b = join(game, 2);
    goLive(game);
    place(a, 15, 0, 0);
    place(b, 17, 0, 6);
    return { game, a, b, home: game.map.goal };
  }

  test('touching picks it up and holding scores once a second', () => {
    const { game, a, home } = two();
    place(a, home.x, home.y, home.z);
    run(game, 3.1);
    assert.equal(game.mug!.carrier, a.id);
    assert.equal(a.stats.score, 3);
    assert.ok(game.selfState(a).speedMul < 1, 'the carrier is slower');
    game.dispose();
  });

  test('a hard hit knocks it loose, and it returns home later', () => {
    const { game, a, b, home } = two();
    place(a, home.x, home.y, home.z);
    run(game, 0.1);
    place(a, 0, 0, 7);
    run(game, 0.1);
    applyHit(game, a, hit(b.id));
    assert.equal(game.mug!.carrier, 0);
    assert.ok(Math.hypot(game.mug!.pos.x, game.mug!.pos.z - 7) < 1, 'dropped where they stood');
    place(a, 15, 0, 0);
    a.ragdoll = null;
    run(game, 8.5);
    assert.deepEqual(game.mug!.pos, home);
    game.dispose();
  });

  test('falling out of the building sends it straight home', () => {
    const { game, a, home } = two();
    place(a, home.x, home.y, home.z);
    run(game, 0.1);
    place(a, 0, -20, 40);
    run(game, 2);
    assert.equal(game.mug!.carrier, 0);
    assert.deepEqual(game.mug!.pos, home);
    game.dispose();
  });

  test('a round without a carrier has no winner', () => {
    const { game } = two();
    run(game, 41);
    assert.equal(game.phase, 'roundEnd');
    assert.deepEqual(game.winners, []);
    game.dispose();
  });
});

describe('bots in the new modes', () => {
  for (const mapId of ['office', 'school']) {
    for (const mode of ['teams', 'mug'] as const) {
      test(`${mode} on ${mapId}: bots play a whole match`, () => {
        const game = newGame({ mode, mapId, rounds: 2, roundTime: 45 }, undefined, 5);
        for (let id = 1; id <= 8; id++) {
          const bot = createBot(game, 'hard');
          game.addPlayer(id, `Bot ${id}`, bot.loadout, bot.brain);
        }
        game.start();
        let kos = 0;
        let taken = 0;
        for (let i = 0; i < 60 * 60 * 5 && (game.phase as string) !== 'lobby'; i++) {
          game.tick();
          if (!game.shouldSnapshot()) continue;
          for (const e of game.collectSnapshot().events) {
            if (e.k === 'ko') kos++;
            if (e.k === 'mug' && e.state === 'taken') taken++;
          }
        }
        const total = [...game.players.values()].reduce((sum, p) => sum + p.stats.score, 0);
        console.log(mapId, mode, { kos, taken, total, wins: game.teamWins });
        assert.equal(game.phase, 'lobby');
        assert.ok(kos > 0);
        if (mode === 'mug') {
          assert.ok(taken > 0, 'bots go for the mug');
          assert.ok(total >= 20, `points: ${total} after two rounds`);
        }
        game.dispose();
      });
    }
  }
});
