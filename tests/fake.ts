import type { Connection, Peer, Room } from '../src/server/room.ts';
import { PROTOCOL_VERSION } from '../src/shared/protocol.ts';
import type { ClientMessage, ServerMessage } from '../src/shared/protocol.ts';

/* Talks to a Room directly, so tests can pretend to sit on different devices. */

/** A connection that just remembers what the room told it. */
export class Fake implements Connection {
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
    return this.messages.findLast((m) => m.t === type) as Extract<ServerMessage, { t: K }> | undefined;
  }
  get token(): string {
    return this.find('welcome')!.token;
  }
}

export const device = (name: string, local = false): Peer => ({ local, device: name });

export function connect(room: Room, from: string, name: string, token = '', local = false): Fake {
  const c = new Fake();
  const hello: ClientMessage = { t: 'hello', v: PROTOCOL_VERSION, name, token, loadout: ['boxer', 'taser'] };
  c.id = room.receive(c, 0, JSON.stringify(hello), device(from, local));
  return c;
}

/** Sends a message on an existing connection. */
export function tell(room: Room, c: Fake, message: ClientMessage): void {
  room.receive(c, c.id, JSON.stringify(message), device('unused'));
}
