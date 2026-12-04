import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import WebSocket from 'ws';
import { DEFAULT_BALANCE } from '../src/shared/balance.ts';
import { Button } from '../src/shared/movement.ts';
import { PROTOCOL_VERSION } from '../src/shared/protocol.ts';
import type { ClientMessage, ServerMessage, Snapshot } from '../src/shared/protocol.ts';
import { startServer } from '../src/server/server.ts';
import type { RunningServer } from '../src/server/server.ts';

let server: RunningServer;
let dir: string;

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'cubicle-'));
  writeFileSync(join(dir, 'index.html'), '<title>test</title>');
  // All test clients share one machine, which the one-per-device rule would forbid.
  server = await startServer({ port: 0, clientDir: dir, balance: DEFAULT_BALANCE, allowDuplicates: true });
});

after(async () => {
  await server.close();
  rmSync(dir, { recursive: true, force: true });
});

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function until<T>(read: () => T | undefined, what: string, timeout = 8000): Promise<T> {
  const end = Date.now() + timeout;
  for (;;) {
    const value = read();
    if (value !== undefined && value !== false) return value;
    assert.ok(Date.now() < end, `timed out waiting for ${what}`);
    await sleep(15);
  }
}

class Client {
  readonly messages: ServerMessage[] = [];
  socket: WebSocket;
  constructor(name: string, token = '', port = server.port) {
    this.socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    this.socket.on('open', () => this.send({ t: 'hello', v: PROTOCOL_VERSION, name, token, loadout: ['boxer', 'taser'] }));
    this.socket.on('message', (data) => this.messages.push(JSON.parse(data.toString()) as ServerMessage));
  }
  send(msg: ClientMessage): void {
    this.socket.send(JSON.stringify(msg));
  }
  last<K extends ServerMessage['t']>(type: K): Extract<ServerMessage, { t: K }> | undefined {
    return this.messages.findLast((m) => m.t === type) as Extract<ServerMessage, { t: K }> | undefined;
  }
  welcome = () => until(() => this.last('welcome'), 'welcome');
  lobby = () => this.last('lobby');
  snapshot = () => this.last('s') as Snapshot | undefined;
}

const status = (path: string): Promise<number> =>
  new Promise((resolve, reject) => {
    request({ host: '127.0.0.1', port: server.port, path }, (response) => {
      response.resume();
      resolve(response.statusCode ?? 0);
    }).on('error', reject).end();
  });

test('serves the client and nothing outside of it', async () => {
  assert.equal(await status('/'), 200);
  assert.equal(await status('/missing.js'), 404);
  assert.equal(await status('/../package.json'), 404);
  assert.equal(await status('/%2e%2e/%2e%2e/package.json'), 404);
});

test('rejects browser connections from foreign pages', async () => {
  const socket = new WebSocket(`ws://127.0.0.1:${server.port}/ws`, { origin: 'http://evil.example' });
  const opened = await new Promise((resolve) => {
    socket.on('open', () => resolve(true));
    socket.on('error', () => resolve(false));
  });
  assert.equal(opened, false);
});

test('by default one device can only join once', async () => {
  const strict = await startServer({ port: 0, clientDir: dir, balance: DEFAULT_BALANCE });
  const first = new Client('Erste', '', strict.port);
  await first.welcome();
  const second = new Client('Zweite', '', strict.port);
  const error = await until(() => second.last('error'), 'rejection');
  assert.equal(error.fatal, true);
  assert.equal(strict.room.members.size, 1);
  first.socket.close();
  second.socket.close();
  await strict.close();
});

test('lobby, match, inputs, reconnect and abort', async () => {
  const host = new Client('Host');
  const first = await host.welcome();
  assert.equal(first.host, true);
  const friend = new Client('Host'); // duplicate names are made unique
  const second = await friend.welcome();
  const lobby = await until(() => (host.lobby()?.players.length === 2 ? host.lobby() : undefined), 'two players');
  assert.deepEqual(lobby.players.map((p) => p.name), ['Host', 'Host 2']);
  assert.equal(lobby.hostId, first.id);

  // Only the host may configure and start.
  friend.send({ t: 'settings', settings: { bots: 5 } });
  friend.send({ t: 'start' });
  await sleep(200);
  assert.equal(host.lobby()!.phase, 'lobby');
  assert.equal(host.lobby()!.settings.bots, 0);

  host.send({ t: 'settings', settings: { mode: 'lms' } });
  await until(() => host.lobby()?.settings.roundTime === 60 || undefined, 'mode default round time');
  host.send({ t: 'settings', settings: { mode: 'ffa' } });
  host.send({ t: 'settings', settings: { bots: 2, roundTime: 99999 } });
  await until(() => host.lobby()?.settings.bots === 2 || undefined, 'bot setting');
  assert.equal(host.lobby()!.settings.roundTime, 300, 'values are clamped');
  host.send({ t: 'start' });
  await until(() => friend.last('world'), 'world state');
  assert.match(friend.socket.extensions, /permessage-deflate/, 'snapshots travel compressed');
  await until(() => (friend.snapshot()?.match.phase === 'playing' ? true : undefined), 'live round');
  assert.equal(friend.snapshot()!.players.length, 4);
  // The shared part is written once and completed for each player.
  const mine = await until(() => (host.snapshot()?.time === friend.snapshot()?.time ? host.snapshot() : undefined), 'same tick');
  const theirs = friend.snapshot()!;
  assert.deepEqual(mine.players, theirs.players);
  assert.notEqual(mine.self!.move.x + mine.self!.move.z, theirs.self!.move.x + theirs.self!.move.z, 'each their own state');

  const before = friend.snapshot()!.self!.move;
  let seq = 0;
  const pump = setInterval(() => friend.send({ t: 'in', c: { seq: ++seq, buttons: Button.Back, yaw: 0.3, pitch: 0, slot: 0, viewTime: 0 } }), 16);
  await sleep(700);
  clearInterval(pump);
  await sleep(150);
  const snap = friend.snapshot()!;
  assert.ok(snap.ack > 20, `inputs acknowledged (${snap.ack})`);
  assert.ok(Math.hypot(snap.self!.move.x - before.x, snap.self!.move.z - before.z) > 0.5, 'server moved the player');

  // Garbage must not take the server down.
  friend.socket.send('not json');
  friend.socket.send(JSON.stringify({ t: 'in', c: { seq: 'x' } }));
  friend.socket.send(JSON.stringify(null));

  friend.socket.terminate();
  await until(() => (host.lobby()?.players.find((p) => p.id === second.id)?.connected === false ? true : undefined), 'disconnect noticed');
  const again = new Client('Someone else', second.token);
  const back = await again.welcome();
  assert.equal(back.id, second.id, 'same seat after reconnect');
  await until(() => again.last('world'), 'world after reconnect');
  await until(() => (again.snapshot()?.self ? true : undefined), 'self after reconnect');

  host.send({ t: 'abort' });
  await until(() => (again.lobby()?.phase === 'lobby' ? true : undefined), 'back in lobby');
  assert.equal(again.lobby()!.players.filter((p) => p.bot).length, 0);

  host.socket.close();
  await until(() => (again.lobby()?.hostId === second.id ? true : undefined), 'host passes on');
  again.socket.close();
});
