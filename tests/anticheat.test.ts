import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { believedDelay, Guard, honestInput } from '../src/server/anticheat.ts';
import { wriggle } from '../src/server/game/combat.ts';
import { initPhysics } from '../src/server/game/physics.ts';
import { Room } from '../src/server/room.ts';
import { DEFAULT_BALANCE } from '../src/shared/balance.ts';
import { Button } from '../src/shared/movement.ts';
import { TICK } from '../src/shared/protocol.ts';
import { connect, device, tell } from './fake.ts';
import type { Fake } from './fake.ts';
import { goLive, join, newGame, place, run } from './helpers.ts';

before(initPhysics);

const input = { seq: 1, buttons: Button.Forward | Button.Fire, yaw: 40, pitch: -1.53, slot: 1, viewTime: 12.345 };

/** Everything the guard says while inputs arrive at a steady rate. */
function feed(guard: Guard, perSecond: number, seconds: number, from = 0): (string | null)[] {
  return Array.from({ length: perSecond * seconds }, (_, i) => guard.input(from + i / perSecond));
}

describe('Anti-Cheat: what the real game can never trigger', () => {
  test('normal inputs pass, impossible ones do not', () => {
    assert.ok(honestInput(input));
    for (const broken of [{ pitch: 3 }, { pitch: NaN }, { slot: 5 }, { buttons: 1 << 20 }, { buttons: 1.5 }, { seq: -1 }, { yaw: '1' }, { viewTime: null }]) {
      assert.ok(!honestInput({ ...input, ...broken }), JSON.stringify(broken));
    }
  });

  test('two minutes of play and a stalled connection that catches up are fine', () => {
    const guard = new Guard();
    assert.ok(feed(guard, 60, 120).every((r) => r === null));
    // Eight seconds of nothing, then everything at once.
    for (let i = 0; i < 480; i++) assert.equal(guard.input(128), null);
    assert.ok(feed(guard, 60, 60, 128).every((r) => r === null));
  });

  test('a faster clock is noticed', () => {
    assert.ok(feed(new Guard(), 120, 40).some((r) => r?.includes('Speedhack')));
  });

  test('a rare broken message is forgiven, many are not', () => {
    const rare = new Guard();
    for (let t = 0; t < 600; t += 10) assert.equal(rare.strike(t), null);
    const many = new Guard();
    assert.ok(Array.from({ length: 12 }, (_, i) => many.strike(i * 0.1)).some(Boolean));
  });

  test('one shot cannot suddenly reach far into the past', () => {
    const shooter = { viewLag: 0.1 };
    for (let i = 0; i < 60; i++) assert.ok(Math.abs(believedDelay(shooter, 0.1) - 0.1) < 1e-9);
    assert.ok(believedDelay(shooter, 0.3) < 0.17);
    // Somebody whose connection really is slow gets there within a few seconds.
    for (let i = 0; i < 240; i++) believedDelay(shooter, 0.25);
    assert.ok(Math.abs(believedDelay(shooter, 0.25) - 0.25) < 1e-9);
  });
});

describe('Anti-Cheat in the room', () => {
  function two() {
    const logged: string[] = [];
    const room = new Room(DEFAULT_BALANCE, [], true, (line) => logged.push(line));
    const host = connect(room, 'server', 'Chefin', '', true);
    const other = connect(room, '10.0.0.2', 'Schummler');
    return { room, host, other, logged };
  }
  const send = (room: Room, from: Fake, raw: string, local = false) => room.receive(from, from.id, raw, device('unused', local));

  test('manipulated data removes the player and tells the host', () => {
    const { room, host, other, logged } = two();
    for (let i = 0; i < 10; i++) send(room, other, '{"t":"in","c":{"seq":1,"buttons":0,"yaw":0,"pitch":9,"slot":0,"viewTime":0}}');
    assert.ok(!room.members.has(other.id));
    assert.ok(other.closed);
    assert.match(other.find('error')!.message, /Anti-Cheat/);
    assert.match(host.find('chat')!.text, /Schummler entfernt/);
    assert.ok(logged.some((line) => line.includes('Anti-Cheat')));
  });

  test('the server machine is only noted, never removed', () => {
    const { room, host, logged } = two();
    for (let i = 0; i < 40; i++) send(room, host, 'kein JSON', true);
    assert.ok(room.members.has(host.id));
    assert.ok(logged.some((line) => line.includes('nur vermerkt')));
  });

  test('flooding three seconds in a row ends the connection', () => {
    const { room, other } = two();
    for (let i = 0; i < 3; i++) room.flooded(other, other.id);
    assert.ok(!room.members.has(other.id));
  });

  test('endlessly flipping the figure is stopped, a few clicks are not', () => {
    const { room, other } = two();
    for (let i = 0; i < 8; i++) tell(room, other, { t: 'team', team: i % 2 ? 0 : 1 });
    assert.ok(room.members.has(other.id));
    for (let i = 0; i < 60; i++) tell(room, other, { t: 'team', team: i % 2 ? 0 : 1 });
    assert.ok(!room.members.has(other.id));
  });
});

describe('Anti-Cheat in the match', () => {
  function two() {
    const game = newGame();
    const a = join(game, 1);
    const b = join(game, 2);
    goLive(game);
    place(a, 15, 0, 0);
    place(b, 17, 0, 0);
    return { game, a, b };
  }

  test('a jump macro struggles no faster than a quick thumb', () => {
    const { game, a } = two();
    a.ragdoll = { time: 0, duration: 3 } as NonNullable<typeof a.ragdoll>;
    a.ragdoll.wriggled = -1;
    // A press every second tick for half a second.
    for (let i = 0; i < 30; i += 2) {
      a.ragdoll.time = i * TICK;
      wriggle(game, a, Button.Jump);
    }
    const counted = Math.round((3 - a.ragdoll.duration) / game.balance.combat.wriggleStep);
    assert.ok(counted <= 5, `${counted} presses counted`);
    a.ragdoll = null;
    game.dispose();
  });

  test('leaving right after a hit still counts as knocked out', () => {
    const { game, a, b } = two();
    b.lastHit = { id: a.id, source: 'boxer', time: game.time };
    game.setActive(b.id, false);
    assert.equal(b.stats.deaths, 1);
    assert.equal(a.stats.kos, 1);
    game.dispose();
  });

  test('leaving in peace costs nothing', () => {
    const { game, a, b } = two();
    run(game, 1);
    game.setActive(b.id, false);
    assert.equal(b.stats.deaths, 0);
    assert.equal(a.stats.kos, 0);
    game.dispose();
  });
});
