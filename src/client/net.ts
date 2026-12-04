import { PROTOCOL_VERSION } from '../shared/protocol.ts';
import type { FigureId } from '../shared/content.ts';
import type { ClientMessage, Loadout, ServerMessage } from '../shared/protocol.ts';
import { loadToken, saveToken } from './prefs.ts';

export interface NetHandlers {
  message(msg: ServerMessage): void;
  /** `false` while trying to get the connection back. */
  status(connected: boolean): void;
}

export interface Identity {
  name: string;
  loadout: Loadout;
  figure?: FigureId;
}

/** WebSocket with automatic reconnect into the same seat. */
export class Net {
  rtt = 0;
  private socket: WebSocket | null = null;
  private stopped = false;
  private retry = 400;
  private token = loadToken();
  private pingTimer = 0;
  private readonly handlers: NetHandlers;
  private readonly identity: () => Identity;

  constructor(handlers: NetHandlers, identity: () => Identity) {
    this.handlers = handlers;
    this.identity = identity;
    this.open();
  }

  private open(): void {
    const socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    this.socket = socket;
    socket.onopen = () => {
      this.retry = 400;
      this.send({ t: 'hello', v: PROTOCOL_VERSION, token: this.token, ...this.identity() });
      this.pingTimer = window.setInterval(() => this.send({ t: 'ping', ts: performance.now(), rtt: Math.round(this.rtt) }), 1000);
    };
    socket.onmessage = (event) => {
      let msg: ServerMessage;
      try {
        msg = JSON.parse(event.data as string) as ServerMessage;
      } catch {
        return;
      }
      if (msg.t === 'welcome') {
        this.token = msg.token;
        saveToken(msg.token);
        this.handlers.status(true);
      } else if (msg.t === 'pong') {
        const sample = performance.now() - msg.ts;
        this.rtt = this.rtt ? this.rtt * 0.8 + sample * 0.2 : sample;
      } else if (msg.t === 'error' && msg.fatal) {
        this.stopped = true;
      }
      this.handlers.message(msg);
    };
    socket.onclose = () => {
      window.clearInterval(this.pingTimer);
      if (this.stopped) return;
      this.handlers.status(false);
      window.setTimeout(() => !this.stopped && this.open(), this.retry);
      this.retry = Math.min(3000, this.retry * 1.7);
    };
  }

  send(message: ClientMessage): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  close(): void {
    this.stopped = true;
    window.clearInterval(this.pingTimer);
    this.socket?.close();
  }
}
