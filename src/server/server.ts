import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize, sep } from 'node:path';
import { pipeline } from 'node:stream';
import { WebSocketServer } from 'ws';
import type { Balance } from '../shared/balance.ts';
import { TICK } from '../shared/protocol.ts';
import { initPhysics } from './game/physics.ts';
import { cleanHost, describeClient, describeClose, entry } from './log.ts';
import type { Log } from './log.ts';
import { Room } from './room.ts';
import type { Peer } from './room.ts';
import { warmUp } from './warmup.ts';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.ogg': 'audio/ogg',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json',
};

/** LAN addresses, real network adapters first. */
export function lanAddresses(): string[] {
  const virtual = /vethernet|virtual|vmware|vbox|docker|wsl|hyper-v|loopback|tailscale|zerotier|wireguard|vpn|tun|tap/i;
  const found: { address: string; rank: number }[] = [];
  for (const [name, list] of Object.entries(networkInterfaces())) {
    for (const iface of list ?? []) {
      if (iface.family !== 'IPv4' || iface.internal || iface.address.startsWith('169.254.')) continue;
      const rank = (virtual.test(name) ? 10 : 0) + (iface.address.startsWith('192.168.') ? 0 : iface.address.startsWith('10.') ? 1 : 2);
      found.push({ address: iface.address, rank });
    }
  }
  return found.sort((a, b) => a.rank - b.rank).map((f) => f.address);
}

const plainAddress = (address = ''): string => address.replace(/^::ffff:/, '');

/** Name of our network adapter with that address, e.g. "WLAN" or "Ethernet". */
function adapterOf(address: string): string {
  const found = Object.entries(networkInterfaces()).find(([, list]) => list?.some((i) => i.address === address));
  return found?.[0] ?? '';
}

/** All addresses of the server machine count as one device. */
function peerOf(request: IncomingMessage): Peer & { description: string } {
  const plain = plainAddress(request.socket.remoteAddress);
  const local = plain === '::1' || plain.startsWith('127.') || lanAddresses().includes(plain);
  const adapter = local ? '' : adapterOf(plainAddress(request.socket.localAddress));
  const host = cleanHost(request.headers.host);
  const description = [
    local ? 'dieser PC' : plain,
    describeClient(request.headers['user-agent']),
    host && `über ${host}${adapter ? ` (${adapter})` : ''}`,
  ].filter(Boolean).join(' · ');
  return { local, device: local ? 'server' : plain, description };
}

function serveStatic(root: string, request: IncomingMessage, response: ServerResponse): void {
  let path: string;
  try {
    path = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname);
  } catch {
    response.writeHead(400).end();
    return;
  }
  const file = normalize(join(root, path === '/' ? 'index.html' : path));
  let found = false;
  try {
    found = file.startsWith(root + sep) && statSync(file).isFile();
  } catch {
    // Missing, or just being replaced by a new build.
  }
  if (!found) {
    response.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
    return;
  }
  response.writeHead(200, {
    'content-type': MIME[extname(file)] ?? 'application/octet-stream',
    // Sounds never change within a version; a dozen players should not fetch the music on every reload.
    'cache-control': extname(file) === '.ogg' ? 'max-age=86400' : 'no-cache',
    'x-content-type-options': 'nosniff',
  });
  // A read error or a visitor leaving halfway closes both ends instead of crashing the server.
  pipeline(createReadStream(file), response, () => {});
}

export interface RunningServer {
  port: number;
  room: Room;
  urls: string[];
  close(): Promise<void>;
}

function listen(server: Server, port: number, attempts: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const onError = (error: NodeJS.ErrnoException) => {
      if ((error.code === 'EADDRINUSE' || error.code === 'EACCES') && attempts > 0) resolve(listen(server, port + 1, attempts - 1));
      else reject(error);
    };
    server.once('error', onError);
    server.listen(port, '0.0.0.0', () => {
      server.removeListener('error', onError);
      const address = server.address();
      resolve(typeof address === 'object' && address ? address.port : port);
    });
  });
}

export async function startServer(
  options: { port: number; clientDir: string; balance: Balance; allowDuplicates?: boolean; log?: Log },
): Promise<RunningServer> {
  const log = options.log ?? (() => {});
  await initPhysics();
  warmUp(options.balance);
  const clientDir = normalize(options.clientDir);
  const http = createServer((request, response) => {
    // Only the page itself: shows who found the server, even without joining.
    if (request.method === 'GET' && /^\/(index\.html)?(\?|$)/.test(request.url ?? '')) log(entry(' ', 'Seite aufgerufen', peerOf(request).description));
    serveStatic(clientDir, request, response);
  });
  const port = await listen(http, options.port, options.port === 0 ? 0 : 20);
  const urls = lanAddresses().map((ip) => `http://${ip}:${port}`);
  const room = new Room(options.balance, urls, !options.allowDuplicates, log);

  const wss = new WebSocketServer({
    server: http,
    path: '/ws',
    maxPayload: 4096,
    // Snapshots repeat themselves from one to the next, so they shrink to a fraction.
    // The compressor keeps its window between messages; level 1 costs little CPU.
    perMessageDeflate: {
      threshold: 256,
      zlibDeflateOptions: { level: 1, memLevel: 7 },
      concurrencyLimit: 16,
    },
    // Only pages served by this server may connect from a browser.
    verifyClient: ({ origin, req }: { origin: string; req: IncomingMessage }) => {
      if (!origin) return true;
      let same = false;
      try {
        same = new URL(origin).host === req.headers.host;
      } catch {
        // Not an address at all.
      }
      if (!same) log(entry('!', 'Abgewiesen', `fremde Webseite wollte verbinden · ${peerOf(req).description}`));
      return same;
    },
  });

  wss.on('error', (error) => console.error('Netzwerkfehler:', error));

  wss.on('connection', (socket, request) => {
    const peer = peerOf(request);
    request.socket.setNoDelay(true);
    let memberId = 0;
    let budget = 400;
    let alive = true;
    let timedOut = false;
    const refill = setInterval(() => {
      budget = 400;
    }, 1000);
    const heartbeat = setInterval(() => {
      if (!alive) {
        timedOut = true;
        return socket.terminate();
      }
      alive = false;
      socket.ping();
    }, 4000);
    socket.on('pong', () => {
      alive = true;
    });
    socket.on('message', (data) => {
      alive = true;
      if (--budget < 0) {
        // Once per second is enough to count it.
        if (budget === -1) room.flooded(socket, memberId);
        return;
      }
      try {
        memberId = room.receive(socket, memberId, data.toString(), peer);
      } catch (error) {
        console.error('Fehler bei Client-Nachricht:', error);
      }
    });
    socket.on('error', () => socket.terminate());
    socket.on('close', (code) => {
      clearInterval(refill);
      clearInterval(heartbeat);
      try {
        room.disconnect(socket, memberId, describeClose(code, timedOut));
      } catch (error) {
        console.error('Fehler beim Trennen eines Clients:', error);
      }
    });
  });

  // Fixed-step loop. Timers are coarse on some systems, so catch up in whole ticks.
  let last = performance.now();
  let accumulator = 0;
  const loop = setInterval(() => {
    const now = performance.now();
    accumulator += Math.min(0.25, (now - last) / 1000);
    last = now;
    while (accumulator >= TICK) {
      accumulator -= TICK;
      try {
        room.tick();
      } catch (error) {
        console.error('Fehler in der Spielsimulation, Match wird beendet:', error);
        try {
          room.endMatch();
        } catch {
          room.game = null;
        }
      }
    }
  }, 4);

  return {
    port,
    room,
    urls,
    close: () =>
      new Promise((resolve) => {
        clearInterval(loop);
        for (const client of wss.clients) client.terminate();
        wss.close();
        http.closeAllConnections();
        http.close(() => resolve());
      }),
  };
}
