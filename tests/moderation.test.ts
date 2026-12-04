import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { initPhysics } from '../src/server/game/physics.ts';
import { Room } from '../src/server/room.ts';
import { DEFAULT_BALANCE } from '../src/shared/balance.ts';
import type { MatchSettings } from '../src/shared/protocol.ts';
import { connect, tell } from './fake.ts';

before(() => initPhysics());

function lobby() {
  const room = new Room(DEFAULT_BALANCE);
  const host = connect(room, '10.0.0.1', 'Chefin');
  const ada = connect(room, '10.0.0.2', 'Ada');
  const bo = connect(room, '10.0.0.3', 'Bo');
  return { room, host, ada, bo };
}

/** Starts a match and runs it until the round is live. */
function play(room: Room, settings: Partial<MatchSettings> = {}) {
  room.updateSettings({ kind: 'custom', events: 'off', powerups: 'off', ...settings });
  room.startMatch(1);
  while (room.game!.phase === 'countdown') room.tick();
  return room.game!;
}

describe('host moderation', () => {
  test('only the host may kick, kill or ban', () => {
    const { room, ada, bo } = lobby();
    const game = play(room);
    tell(room, ada, { t: 'kill', id: bo.id });
    tell(room, ada, { t: 'kick', id: bo.id });
    tell(room, ada, { t: 'ban', id: bo.id });
    assert.ok(room.members.has(bo.id));
    assert.ok(game.players.get(bo.id)!.alive);
    assert.ok(!bo.closed);
    room.endMatch();
  });

  test('kick removes a player who may come back', () => {
    const { room, host, ada } = lobby();
    tell(room, host, { t: 'kick', id: ada.id });
    assert.ok(!room.members.has(ada.id));
    assert.ok(ada.closed);
    assert.equal(ada.find('error')?.fatal, true);
    assert.ok(connect(room, '10.0.0.2', 'Ada').id);
  });

  test('ban locks the device out until it is lifted', () => {
    const { room, host, ada } = lobby();
    tell(room, host, { t: 'ban', id: ada.id });
    assert.ok(!room.members.has(ada.id));
    const bans = host.find('lobby')!.bans;
    assert.deepEqual(bans.map((b) => b.name), ['Ada']);
    // Neither a new name nor the old token helps.
    assert.equal(connect(room, '10.0.0.2', 'Verkleidet').id, 0);
    assert.equal(connect(room, '10.0.0.2', 'Ada', ada.token).id, 0);

    tell(room, host, { t: 'unban', ban: bans[0]!.id });
    assert.deepEqual(host.find('lobby')!.bans, []);
    assert.ok(connect(room, '10.0.0.2', 'Ada').id);
  });

  test('the server machine and the host cannot be banned', () => {
    const room = new Room(DEFAULT_BALANCE);
    const host = connect(room, 'server', 'Chefin', '', true);
    const guest = connect(room, '10.0.0.2', 'Ada');
    tell(room, host, { t: 'ban', id: host.id });
    assert.ok(room.members.has(host.id));
    assert.deepEqual(host.find('lobby')!.players.map((p) => p.bannable), [false, true]);
    // A remote host cannot ban the player at the server either.
    room.disconnect(host, host.id);
    assert.equal(room.hostId(), guest.id);
    const back = connect(room, 'server', 'Chefin', host.token, true);
    assert.equal(room.hostId(), back.id);
  });

  test('kill takes a player out without touching the score', () => {
    const { room, host, ada } = lobby();
    tell(room, host, { t: 'kill', id: ada.id });
    const game = play(room);
    const victim = game.players.get(ada.id)!;
    // Even a fresh hit must not earn somebody a point.
    victim.lastHit = { id: host.id, time: game.time, source: 'boxer' };
    tell(room, host, { t: 'kill', id: ada.id });
    assert.ok(!victim.alive);
    assert.deepEqual([victim.stats.score, victim.stats.deaths, game.players.get(host.id)!.stats.kos], [0, 0, 0]);
    const ko = game.collectSnapshot().events.find((e) => e.k === 'ko');
    assert.ok(ko && ko.k === 'ko' && ko.source === 'host' && ko.killer === 0);
    for (let i = 0; i < 60 * 5; i++) room.tick();
    assert.ok(victim.alive, 'back after the respawn time');
    room.endMatch();
  });

  test('kill ends a Last Man Standing round', () => {
    const { room, host, ada, bo } = lobby();
    const game = play(room, { mode: 'lms' });
    tell(room, host, { t: 'kill', id: ada.id });
    tell(room, host, { t: 'kill', id: bo.id });
    room.tick();
    assert.equal(game.phase, 'roundEnd');
    assert.deepEqual(game.winners, [host.id]);
    room.endMatch();
  });

  test('players and bots can be kicked in the middle of a match', () => {
    const { room, host, ada } = lobby();
    const game = play(room, { bots: 2 });
    const bot = [...room.members.values()].find((m) => m.bot)!;
    tell(room, host, { t: 'ban', id: bot.id });
    assert.ok(room.members.has(bot.id), 'bots have no device to ban');
    tell(room, host, { t: 'kick', id: bot.id });
    tell(room, host, { t: 'kick', id: ada.id });
    for (let i = 0; i < 120; i++) room.tick();
    assert.ok(!game.players.has(bot.id) && !game.players.has(ada.id));
    assert.equal(game.players.size, 3);
    room.endMatch();
  });
});
