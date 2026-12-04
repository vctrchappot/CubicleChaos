import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { initPhysics } from '../src/server/game/physics.ts';
import { Room } from '../src/server/room.ts';
import type { Connection, Peer } from '../src/server/room.ts';
import { DEFAULT_BALANCE } from '../src/shared/balance.ts';
import { PROTOCOL_VERSION } from '../src/shared/protocol.ts';
import type { ServerMessage } from '../src/shared/protocol.ts';

before(() => initPhysics());

/** A connection that just remembers what the room told it. */
class Fake implements Connection {
  readonly messages: ServerMessage[] = [];
  readonly bufferedAmount = 0;
  closed = false;
  id = 0;
  send(data: string): void {
    this.messages.push(JSON.parse(data) as ServerMessage);
  }
  close(): void {
    this.closed = true;
  }
  find<K extends ServerMessage['t']>(type: K): Extract<ServerMessage, { t: K }> | undefined {
    return this.messages.find((m) => m.t === type) as Extract<ServerMessage, { t: K }> | undefined;
  }
  get token(): string {
    return this.find('welcome')!.token;
  }
}

const device = (name: string): Peer => ({ local: false, device: name });

function connect(room: Room, from: string, name: string, token = ''): Fake {
  const c = new Fake();
  c.id = room.receive(c, 0, JSON.stringify({ t: 'hello', v: PROTOCOL_VERSION, name, token, loadout: ['boxer', 'taser'] }), device(from));
  return c;
}

describe('one player per device', () => {
  test('a second browser on the same device is turned away', () => {
    const room = new Room(DEFAULT_BALANCE);
    connect(room, '10.0.0.5', 'Ada');
    const extra = connect(room, '10.0.0.5', 'Ada zwei');
    assert.equal(extra.id, 0);
    assert.ok(extra.closed);
    assert.equal(extra.find('error')?.fatal, true);
    assert.equal(room.members.size, 1);
    assert.ok(connect(room, '10.0.0.6', 'Bo').id, 'other devices are welcome');
  });

  test('the same browser takes its seat over, also before the old socket is gone', () => {
    const room = new Room(DEFAULT_BALANCE);
    const first = connect(room, '10.0.0.5', 'Ada');
    const again = connect(room, '10.0.0.5', 'Ada', first.token);
    assert.equal(again.id, first.id);
    assert.ok(first.closed);
    assert.equal(first.find('error')?.replaced, true);
    // The late close of the old socket must not unseat the new one.
    room.disconnect(first, first.id);
    assert.ok(room.members.get(again.id)!.connection === again);
    assert.equal(room.members.size, 1);
  });

  test('rejoining mid-match without the token gets the old seat and score', () => {
    const room = new Room(DEFAULT_BALANCE);
    connect(room, '10.0.0.4', 'Host');
    const ada = connect(room, '10.0.0.5', 'Ada');
    room.startMatch(1);
    room.game!.players.get(ada.id)!.stats.score = 7;
    room.disconnect(ada, ada.id);
    const back = connect(room, '10.0.0.5', 'Neu');
    assert.equal(back.id, ada.id);
    assert.equal(room.game!.players.get(back.id)!.stats.score, 7);
    assert.equal(room.members.size, 2);
    room.endMatch();
  });

  test('in the lobby a rejoin replaces the empty seat and may change the name', () => {
    const room = new Room(DEFAULT_BALANCE);
    const ada = connect(room, '10.0.0.5', 'Ada');
    room.disconnect(ada, ada.id);
    const back = connect(room, '10.0.0.5', 'Neu');
    assert.deepEqual([...room.members.values()].map((m) => m.name), ['Neu']);
    assert.ok(back.id);
  });

  test('the rule can be switched off for testing', () => {
    const room = new Room(DEFAULT_BALANCE, [], false);
    connect(room, '10.0.0.5', 'Ada');
    assert.ok(connect(room, '10.0.0.5', 'Bo').id);
    assert.equal(room.members.size, 2);
  });
});
