import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { initPhysics } from '../src/server/game/physics.ts';
import { Room } from '../src/server/room.ts';
import { DEFAULT_BALANCE } from '../src/shared/balance.ts';
import { PROTOCOL_VERSION } from '../src/shared/protocol.ts';
import { connect, device, Fake } from './fake.ts';

/* A modified or broken client must not take the others down with it. */

before(initPhysics);

/** Values that throw as soon as anything converts them to a string or a number. */
const POISON = '{"toString":null,"valueOf":null}';

test('hostile values are ignored instead of throwing', () => {
  const room = new Room(DEFAULT_BALANCE);
  const host = connect(room, 'a', 'Host', '', true);
  const send = (raw: string) => room.receive(host, host.id, raw, device('a', true));
  send(`{"t":"chat","text":${POISON}}`);
  const stranger = new Fake();
  assert.ok(room.receive(stranger, 0, `{"t":"hello","v":${PROTOCOL_VERSION},"name":${POISON},"loadout":${POISON}}`, device('b')) > 0);
  send(`{"t":"settings","settings":{"mapId":["office"],"mode":${POISON},"bots":${POISON}}}`);
  assert.equal(typeof room.settings.mapId, 'string');
  send('{"t":"start"}');
  send(`{"t":"in","c":{"seq":1,"buttons":0,"yaw":${POISON},"pitch":${POISON},"slot":${POISON},"viewTime":${POISON}}}`);
  room.tick();
});

test('an absurd view direction stays a number for everybody else', () => {
  const room = new Room(DEFAULT_BALANCE);
  const host = connect(room, 'a', 'Host', '', true);
  const watcher = connect(room, 'b', 'Zuschauer');
  room.startMatch(3);
  room.receive(host, host.id, '{"t":"in","c":{"seq":1e999,"buttons":0,"yaw":1e308,"pitch":1e999,"slot":0,"viewTime":0}}', device('a', true));
  for (let i = 0; i < 4; i++) room.tick();
  const seen = watcher.find('s')!.players.find((p) => p.id === host.id)!;
  assert.ok(Number.isFinite(seen.yaw), `yaw ${seen.yaw}`);
  assert.ok(Number.isFinite(seen.pitch), `pitch ${seen.pitch}`);
});
