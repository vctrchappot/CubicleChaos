import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { initPhysics } from '../src/server/game/physics.ts';
import { cleanHost, describeClient, describeClose } from '../src/server/log.ts';
import { Room } from '../src/server/room.ts';
import { DEFAULT_BALANCE } from '../src/shared/balance.ts';
import { connect, tell } from './fake.ts';

before(() => initPhysics());

describe('Server-Protokoll', () => {
  test('joining, being turned away, kicking and leaving are all written down', () => {
    const lines: string[] = [];
    const room = new Room(DEFAULT_BALANCE, [], true, (line) => lines.push(line));
    const find = (...parts: string[]) => assert.ok(lines.some((l) => parts.every((p) => l.includes(p))), `${parts.join(' + ')} fehlt in:\n${lines.join('\n')}`);

    const host = connect(room, '10.0.0.4', 'Hanna', '', true);
    const ada = connect(room, '10.0.0.5', 'Ada');
    find('+ Hanna', 'beigetreten', '1/12');
    find('Hanna', 'ist jetzt Host');
    find('+ Ada', '10.0.0.5', '2/12');
    connect(room, '10.0.0.5', 'Zweit');
    find('! Zweit', 'abgewiesen', 'Pro Gerät');
    room.disconnect(ada, ada.id, 'selbst verlassen');
    find('- Ada', 'selbst verlassen');
    const again = connect(room, '10.0.0.5', 'Ada', ada.token);
    find('+ Ada', 'wieder verbunden');
    room.startMatch(1);
    find('Match gestartet', '2 Spieler');
    tell(room, host, { t: 'kick', id: again.id });
    find('! Ada', 'vom Host Hanna entfernt');
    room.endMatch();
    find('Match beendet');
    assert.ok(!lines.some((l) => l.includes(host.token)), 'session tokens stay secret');
  });

  test('browser strings become plain words and the typed address stays harmless', () => {
    assert.equal(describeClient('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0 Safari/537.36 Edg/142.0'), 'Edge 142 auf Windows');
    assert.equal(describeClient('Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1'), 'Safari 19 auf iPhone');
    assert.equal(describeClient('\u001b[2Jboese\nZeile'), 'unbekannter Browser');
    assert.equal(cleanHost('10.0.0.2:3000'), '10.0.0.2:3000');
    assert.equal(cleanHost('a\u001b[31m\r\n b'), 'a[31mb');
    assert.match(describeClose(1006, true), /keine Antwort/);
    assert.match(describeClose(1001, false), /neu geladen/);
  });
});

describe('Chat', () => {
  test('messages reach everybody, are cleaned, limited and repeated for newcomers', () => {
    const room = new Room(DEFAULT_BALANCE);
    const ada = connect(room, '10.0.0.5', 'Ada');
    const bo = connect(room, '10.0.0.6', 'Bo');
    const lines = (c: typeof ada) => c.messages.filter((m) => m.t === 'chat');
    tell(room, ada, { t: 'chat', text: '  hallo‮\u0007\n  zusammen  ' });
    tell(room, ada, { t: 'chat', text: '   ' });
    tell(room, ada, { t: 'chat', text: 'x'.repeat(500) });
    assert.deepEqual(lines(bo).map((m) => m.text), ['hallo zusammen', 'x'.repeat(140)]);
    assert.equal(lines(bo)[0]!.name, 'Ada');
    assert.equal(lines(ada).length, 2);
    for (let i = 0; i < 20; i++) tell(room, ada, { t: 'chat', text: `flut ${i}` });
    assert.equal(lines(bo).length, 5, 'flooding is cut off');
    const cleo = connect(room, '10.0.0.7', 'Cleo');
    assert.equal(lines(cleo).length, 5);
    assert.ok(lines(cleo).every((m) => m.old));
  });
});
