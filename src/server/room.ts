import { randomBytes } from 'node:crypto';
import type { Balance } from '../shared/balance.ts';
import { FIGURE_IDS, PLAYER_COLORS, TEAMS, isFigure } from '../shared/content.ts';
import type { FigureId } from '../shared/content.ts';
import { MAPS, MAP_RANDOM, MAP_ROTATE } from '../shared/maps/index.ts';
import { CHAT_LENGTH, MAX_PLAYERS, MODE_IDS, MODE_NAMES, PROTOCOL_VERSION, ROUND_TIME } from '../shared/protocol.ts';
import type { ClientMessage, InputCmd, LobbyPlayer, Loadout, MatchSettings, Phase, ServerMessage, Snapshot, Team } from '../shared/protocol.ts';
import { BOT_NAMES, createBot } from './game/bots.ts';
import type { BotBrain } from './game/bots.ts';
import { Guard, honestInput } from './anticheat.ts';
import { Game, sanitizeLoadout } from './game/game.ts';
import { MODES } from './game/modes/index.ts';
import { duration, entry } from './log.ts';
import type { Log } from './log.ts';

/** Where a connection comes from. */
export interface Peer {
  /** The machine that runs the server. */
  local: boolean;
  /** Identifies the physical device: its address in the LAN. */
  device: string;
  /** For the log only: where from, with what, and which of our addresses was used. */
  description?: string;
}

/** The part of a WebSocket the room needs. */
export interface Connection {
  send(data: string): void;
  close(code?: number, reason?: string): void;
  readonly bufferedAmount: number;
}

interface Member {
  id: number;
  name: string;
  color: string;
  figure: FigureId;
  /** Wanted side for team matches, -1 for any. */
  team: Team;
  token: string;
  loadout: Loadout;
  bot: BotBrain | null;
  connection: Connection | null;
  /** Connected from the machine that runs the server. */
  local: boolean;
  device: string;
  disconnectedAt: number;
  connectedAt: number;
  joinedAt: number;
  ping: number;
  needsWorld: boolean;
  lastPingTs: number;
  /** When the last few chat messages were sent, against flooding. */
  chatTimes: number[];
  guard: Guard;
}

/** A device the host has locked out; lasts until the server stops. */
interface Ban {
  id: number;
  name: string;
  device: string;
}

const BACKPRESSURE_LIMIT = 512 * 1024;
/** At most this many chat messages per player within the window (seconds). */
const CHAT_BURST = 5;
const CHAT_WINDOW = 8;
const CHAT_HISTORY = 20;

/** No control or direction-changing characters, one line, not too long. The joiner of emoji stays. */
export function sanitizeChat(raw: unknown): string {
  // Only real strings: converting an arbitrary object can throw.
  const text = (typeof raw === 'string' ? raw : '').replace(/\s+/g, ' ').replace(/(?!\u200d)[\p{Cc}\p{Cf}]/gu, '').trim();
  return [...text].slice(0, CHAT_LENGTH).join('');
}

export const DEFAULT_SETTINGS: MatchSettings = {
  kind: 'party', partyRounds: 6, mode: 'ffa', mapId: MAP_ROTATE, events: 'on', powerups: 'on', rounds: 3, winsNeeded: 3, roundTime: 80, bots: 0, botSkill: 'normal',
};

const int = (value: unknown, min: number, max: number, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback;

export function sanitizeName(raw: unknown): string {
  // Strip control characters and invisible/bidirectional formatting characters.
  const name = (typeof raw === 'string' ? raw : '').replace(/[\p{Cc}\p{Cf}]/gu, '').replace(/\s+/g, ' ').trim();
  return name.slice(0, 18) || 'Mitarbeiter';
}

/**
 * Lobby, sessions and reconnects around the simulation. There is one room per
 * server: whoever opens the address is in it.
 */
export class Room {
  readonly members = new Map<number, Member>();
  settings: MatchSettings = { ...DEFAULT_SETTINGS };
  game: Game | null = null;
  private nextId = 1;
  private bans: Ban[] = [];
  private lobbyDirty = false;
  private lobbyTimer = 0;
  private lastHost = 0;
  private chatLog: Extract<ServerMessage, { t: 'chat' }>[] = [];
  private readonly balance: Balance;
  private readonly urls: string[];
  private readonly onePerDevice: boolean;
  private readonly log: Log;

  constructor(balance: Balance, urls: string[] = [], onePerDevice = true, log: Log = () => {}) {
    this.log = log;
    this.balance = balance;
    this.urls = urls;
    this.onePerDevice = onePerDevice;
  }

  private get phase(): Phase {
    return this.game?.phase ?? 'lobby';
  }

  private now(): number {
    return performance.now() / 1000;
  }

  hostId(): number {
    const connected = [...this.members.values()].filter((m) => m.connection).sort((a, b) => a.joinedAt - b.joinedAt);
    return (connected.find((m) => m.local) ?? connected[0])?.id ?? 0;
  }

  private send(member: Member, message: ServerMessage): void {
    member.connection?.send(JSON.stringify(message));
  }

  /** Handles one raw message. Returns the member id bound to this connection. */
  receive(connection: Connection, memberId: number, raw: string, peer: Peer): number {
    let msg: ClientMessage | null = null;
    try {
      msg = JSON.parse(raw) as ClientMessage;
    } catch {
      // Counted below.
    }
    if (msg && typeof msg === 'object' && msg.t === 'hello') return memberId || this.join(connection, msg, peer);

    const member = this.members.get(memberId);
    if (!member || member.connection !== connection) return memberId;
    if (!msg || typeof msg !== 'object') {
      this.judge(member, member.guard.strike(this.now()));
      return memberId;
    }
    const isHost = this.hostId() === member.id;
    // Each of these is passed on to everybody, so nobody gets to flip them endlessly.
    if (msg.t === 'figure' || msg.t === 'team' || msg.t === 'loadout') {
      const reason = member.guard.change(this.now());
      if (reason !== undefined) {
        this.judge(member, reason);
        return memberId;
      }
    }

    switch (msg.t) {
      case 'in': {
        const c: unknown = msg.c;
        if (!honestInput(c)) {
          this.judge(member, member.guard.strike(this.now()));
          break;
        }
        const reason = member.guard.input(this.now());
        if (reason) {
          this.judge(member, reason);
          break;
        }
        this.game?.queueInput(member.id, {
          // The view direction is wrapped: a huge angle would turn into "no number" for everybody else.
          seq: c.seq, buttons: c.buttons, yaw: c.yaw % (Math.PI * 2), pitch: c.pitch, slot: c.slot, viewTime: c.viewTime,
        });
        break;
      }
      case 'ping':
        connection.send(JSON.stringify({ t: 'pong', ts: msg.ts, time: this.game?.time ?? 0 } satisfies ServerMessage));
        // The client reports its measured round trip with the next ping.
        if (typeof msg.rtt === 'number') member.ping = int(msg.rtt, 0, 999, 0);
        break;
      case 'chat':
        this.chat(member, msg.text);
        break;
      case 'emote':
        this.game?.emote(member.id, msg.e);
        break;
      case 'vote':
        this.game?.castVote(member.id, msg.i);
        break;
      case 'haunt':
        this.game?.haunt(member.id, msg.target);
        break;
      case 'loadout':
        member.loadout = sanitizeLoadout(msg.loadout);
        this.game?.setLoadout(member.id, member.loadout);
        this.lobbyDirty = true;
        break;
      case 'figure':
        if (isFigure(msg.figure)) {
          member.figure = msg.figure;
          this.broadcastLobby();
        }
        break;
      case 'team':
        if (!this.game && (msg.team === -1 || msg.team === 0 || msg.team === 1)) {
          member.team = msg.team;
          this.broadcastLobby();
        }
        break;
      case 'settings':
        if (isHost && !this.game) this.updateSettings(msg.settings ?? {});
        break;
      case 'start':
        if (isHost && !this.game) this.startMatch();
        break;
      case 'abort':
        if (isHost && this.game) this.endMatch();
        break;
      case 'kick': {
        const other = this.members.get(msg.id);
        if (isHost && other && other.id !== member.id) {
          if (!other.bot) this.log(entry('!', other.name, `vom Host ${member.name} entfernt`));
          this.eject(other, 'Du wurdest vom Host entfernt.');
        }
        break;
      }
      case 'kill':
        if (isHost && msg.id !== member.id) this.game?.hostKill(msg.id);
        break;
      case 'ban': {
        const other = this.members.get(msg.id);
        if (isHost && other && this.bannable(other, member)) {
          this.log(entry('!', other.name, `vom Host ${member.name} gesperrt (Gerät ${other.device})`));
          this.ban(other);
        }
        break;
      }
      case 'unban':
        if (isHost) {
          const lifted = this.bans.find((b) => b.id === msg.ban);
          if (lifted) this.log(entry(' ', lifted.name, 'Sperre aufgehoben'));
          this.bans = this.bans.filter((b) => b.id !== msg.ban);
          this.broadcastLobby();
        }
        break;
      default:
        this.judge(member, member.guard.strike(this.now()));
    }
    return memberId;
  }

  /** A connection sent more in one second than it is allowed to. */
  flooded(connection: Connection, memberId: number): void {
    const member = this.members.get(memberId);
    if (member?.connection === connection) this.judge(member, member.guard.flood(this.now()));
  }

  /** Removes whoever the anti-cheat has caught and tells the host. */
  private judge(member: Member, reason: string | null): void {
    if (!reason) return;
    member.guard = new Guard();
    // Whoever sits at the server could change the server itself; only note it.
    const outcome = member.local ? 'nur vermerkt (Server-Rechner)' : 'entfernt';
    this.log(entry('!', member.name, `Anti-Cheat: ${reason} · ${outcome} · Gerät ${member.device}`));
    if (member.local) return;
    this.eject(member, `Vom Anti-Cheat entfernt: ${reason}.`);
    const host = this.members.get(this.hostId());
    if (host) this.send(host, { t: 'chat', id: 0, name: 'Anti-Cheat', color: '#ff4d5e', text: `${member.name} entfernt: ${reason}` });
  }

  private chat(member: Member, raw: unknown): void {
    const text = sanitizeChat(raw);
    const now = this.now();
    member.chatTimes = member.chatTimes.filter((t) => now - t < CHAT_WINDOW);
    if (!text || member.chatTimes.length >= CHAT_BURST) return;
    member.chatTimes.push(now);
    // In team matches the name wears the side's colour, like the shirt.
    const color = this.lobbyPlayers().find((p) => p.id === member.id)?.color ?? member.color;
    const line: Extract<ServerMessage, { t: 'chat' }> = { t: 'chat', id: member.id, name: member.name, color, text };
    this.chatLog.push(line);
    if (this.chatLog.length > CHAT_HISTORY) this.chatLog.shift();
    for (const m of this.members.values()) this.send(m, line);
  }

  /** Neither bots nor the server machine nor the host's own device can be locked out. */
  private bannable(target: Member, host: Member | undefined): boolean {
    return !target.bot && !target.local && target.id !== host?.id && target.device !== host?.device;
  }

  private eject(target: Member, message: string): void {
    target.connection?.send(JSON.stringify({ t: 'error', message, fatal: true } satisfies ServerMessage));
    target.connection?.close(4001, 'removed');
    this.remove(target.id);
  }

  private ban(target: Member): void {
    this.bans.push({ id: this.nextId++, name: target.name, device: target.device });
    // With duplicates allowed a device may hold several seats.
    for (const m of [...this.members.values()]) {
      if (!m.bot && m.device === target.device) this.eject(m, 'Du wurdest vom Host gesperrt.');
    }
    this.broadcastLobby();
  }

  private join(connection: Connection, msg: Extract<ClientMessage, { t: 'hello' }>, peer: Peer): number {
    const from = peer.description ?? peer.device;
    const fail = (message: string): number => {
      this.log(entry('!', sanitizeName(msg.name), `abgewiesen: ${message} · ${from}`));
      connection.send(JSON.stringify({ t: 'error', message, fatal: true } satisfies ServerMessage));
      connection.close(4000, 'rejected');
      return 0;
    };
    if (msg.v !== PROTOCOL_VERSION) return fail('Version passt nicht. Bitte Seite neu laden.');
    if (!peer.local && this.bans.some((b) => b.device === peer.device)) return fail('Du wurdest vom Host gesperrt.');

    const token = typeof msg.token === 'string' ? msg.token.slice(0, 64) : '';
    const humans = () => [...this.members.values()].filter((m) => !m.bot);
    let member = token ? humans().find((m) => m.token === token) : undefined;
    let how = 'wieder verbunden';

    if (this.onePerDevice) {
      const seated = humans().filter((m) => m.device === peer.device);
      // Another browser or private window on a device that is already playing.
      if (seated.some((m) => m.connection && m !== member)) {
        return fail('Von diesem Gerät ist schon jemand dabei. Pro Gerät kann nur einmal gespielt werden.');
      }
      // Same browser again (reload, dropped Wi-Fi, second tab): the newest connection wins.
      if (member?.connection) {
        member.connection.send(JSON.stringify({ t: 'error', message: 'Das Spiel läuft jetzt in einem anderen Tab.', fatal: true, replaced: true } satisfies ServerMessage));
        member.connection.close(4002, 'replaced');
        how = 'in neuem Tab übernommen';
        member.connection = null;
        this.game?.setActive(member.id, false);
      }
      // The browser forgot its seat: during a match the device gets it back, score and all.
      const previous = seated.find((m) => !m.connection);
      if (!member && previous) {
        if (this.game) {
          member = previous;
          how = 'wieder verbunden (am Gerät erkannt)';
        }
        else this.remove(previous.id);
      }
    } else if (member?.connection) {
      member = undefined;
    }

    if (member) {
      // Reconnect: same seat, same score.
      member.connection = connection;
      member.local = peer.local;
      member.device = peer.device;
      member.needsWorld = true;
      member.guard = new Guard();
      member.loadout = sanitizeLoadout(msg.loadout);
      if (isFigure(msg.figure)) member.figure = msg.figure;
      this.game?.setActive(member.id, true);
      this.game?.setLoadout(member.id, member.loadout);
    } else {
      if (humans().length >= MAX_PLAYERS) return fail('Das Büro ist voll (maximal 12 Spieler).');
      if (this.members.size >= MAX_PLAYERS) {
        const bot = [...this.members.values()].reverse().find((m) => m.bot);
        if (bot) this.remove(bot.id);
      }
      member = this.createMember(sanitizeName(msg.name), sanitizeLoadout(msg.loadout), null);
      if (isFigure(msg.figure)) member.figure = msg.figure;
      member.connection = connection;
      member.local = peer.local;
      member.device = peer.device;
      this.game?.addPlayer(member.id, member.name, member.loadout, null, member.team);
      how = this.game ? 'ins laufende Match eingestiegen' : 'beigetreten';
    }
    member.connectedAt = this.now();
    const seats = [...this.members.values()].filter((m) => !m.bot && m.connection).length;
    this.log(entry('+', member.name, `${how} · ${from} · ${seats}/${MAX_PLAYERS} Spieler`));

    this.send(member, {
      t: 'welcome', id: member.id, token: member.token, host: this.hostId() === member.id,
      balance: this.balance, urls: this.urls, time: this.game?.time ?? 0,
    });
    this.broadcastLobby();
    for (const line of this.chatLog) this.send(member, { ...line, old: true });
    return member.id;
  }

  private createMember(name: string, loadout: Loadout, bot: BotBrain | null): Member {
    const taken = new Set([...this.members.values()].map((m) => m.name.toLowerCase()));
    let unique = name;
    for (let i = 2; taken.has(unique.toLowerCase()); i++) unique = `${name.slice(0, 15)} ${i}`;
    const used = new Set([...this.members.values()].map((m) => m.color));
    // Newcomers without a choice get a figure nobody wears yet.
    const worn = new Set([...this.members.values()].map((m) => m.figure));
    const free = FIGURE_IDS.filter((f) => !worn.has(f));
    const pool = free.length ? free : FIGURE_IDS;
    const id = this.nextId++;
    const member: Member = {
      figure: pool[Math.floor(Math.random() * pool.length)]!, team: -1,
      id, name: unique, color: PLAYER_COLORS.find((c) => !used.has(c)) ?? PLAYER_COLORS[id % PLAYER_COLORS.length]!,
      token: randomBytes(16).toString('hex'), loadout, bot, connection: null, local: false, device: '',
      disconnectedAt: 0, connectedAt: 0, joinedAt: this.now() + id * 1e-6, ping: 0, needsWorld: true, lastPingTs: 0, chatTimes: [], guard: new Guard(),
    };
    this.members.set(id, member);
    return member;
  }

  disconnect(connection: Connection, memberId: number, why = 'Verbindung getrennt'): void {
    const member = this.members.get(memberId);
    if (!member || member.connection !== connection) return;
    member.connection = null;
    member.disconnectedAt = this.now();
    this.log(entry('-', member.name, `getrennt: ${why} · war ${duration(member.disconnectedAt - member.connectedAt)} verbunden`));
    this.game?.setActive(member.id, false);
    // In the lobby there is no score to protect, but keep the seat briefly for reloads.
    this.broadcastLobby();
  }

  private remove(id: number): void {
    this.game?.removePlayer(id);
    this.members.delete(id);
    this.lobbyDirty = true;
  }

  updateSettings(patch: Partial<MatchSettings>): void {
    const s = this.settings;
    const mode = patch.mode && MODE_IDS.includes(patch.mode) ? patch.mode : s.mode;
    // Each mode has its own sensible round length.
    const roundTime = mode !== s.mode ? ROUND_TIME[mode] : s.roundTime;
    this.settings = {
      kind: patch.kind === 'party' || patch.kind === 'custom' ? patch.kind : s.kind,
      partyRounds: int(patch.partyRounds, 2, 12, s.partyRounds),
      mode,
      mapId: typeof patch.mapId === 'string' && (Object.hasOwn(MAPS, patch.mapId) || patch.mapId === MAP_ROTATE || patch.mapId === MAP_RANDOM) ? patch.mapId : s.mapId,
      events: patch.events === 'on' || patch.events === 'off' ? patch.events : s.events,
      powerups: patch.powerups === 'on' || patch.powerups === 'off' ? patch.powerups : s.powerups,
      rounds: int(patch.rounds, 1, 10, s.rounds),
      winsNeeded: int(patch.winsNeeded, 1, 10, s.winsNeeded),
      roundTime: int(patch.roundTime, 30, 300, roundTime),
      bots: int(patch.bots, 0, MAX_PLAYERS - 1, s.bots),
      botSkill: patch.botSkill === 'easy' || patch.botSkill === 'normal' || patch.botSkill === 'hard' ? patch.botSkill : s.botSkill,
    };
    this.broadcastLobby();
  }

  startMatch(seed?: number): void {
    // Forget people who left long ago before seating everyone.
    for (const m of this.members.values()) if (!m.bot && !m.connection) this.members.delete(m.id);
    // A party always has the surprises switched on.
    const settings: MatchSettings = this.settings.kind === 'party' ? { ...this.settings, events: 'on', powerups: 'on' } : { ...this.settings };
    const game = new Game(this.balance, settings, seed);
    this.game = game;
    // Wishes are seated first, so that everyone else can even out the sides.
    const seats = [...this.members.values()].sort((a, b) => Number(a.team < 0) - Number(b.team < 0));
    for (const m of seats) game.addPlayer(m.id, m.name, m.loadout, null, m.team);

    const free = MAX_PLAYERS - this.members.size;
    for (let i = 0; i < Math.min(this.settings.bots, free); i++) {
      const { brain, loadout } = createBot(game, this.settings.botSkill);
      const member = this.createMember(BOT_NAMES[i % BOT_NAMES.length]!, loadout, brain);
      game.addPlayer(member.id, member.name, loadout, brain);
    }
    game.start();
    const bots = [...this.members.values()].filter((m) => m.bot).length;
    const what = game.party ? 'Party-Playlist' : `${MODE_NAMES[settings.mode]} · ${game.map.name}`;
    this.log(entry(' ', 'Match gestartet', `${what} · ${this.members.size - bots} Spieler, ${bots} Bots`));
    for (const m of this.members.values()) m.needsWorld = true;
    this.broadcastLobby();
  }

  endMatch(): void {
    if (this.game) this.log(entry(' ', 'Match beendet', 'zurück in der Lobby'));
    this.game?.dispose();
    this.game = null;
    for (const m of [...this.members.values()]) {
      if (m.bot || (!m.connection && this.now() - m.disconnectedAt > 5)) this.members.delete(m.id);
    }
    this.broadcastLobby();
  }

  private lobbyPlayers(): LobbyPlayer[] {
    const host = this.hostId();
    const hostMember = this.members.get(host);
    return [...this.members.values()].map((m) => {
      const stats = this.game?.players.get(m.id)?.stats;
      // In team modes the shirt shows the side.
      const teamPlay = this.game ? !!this.game.mode.teams : this.settings.kind === 'custom' && !!MODES[this.settings.mode].teams;
      const team: Team = !teamPlay ? -1 : this.game?.players.get(m.id)?.team ?? m.team;
      return {
        id: m.id, name: m.name, color: team < 0 ? m.color : TEAMS[team as 0 | 1].color, figure: m.figure, team, bot: !!m.bot, host: m.id === host, connected: !!m.bot || !!m.connection,
        loadout: m.loadout, score: stats?.score ?? 0, kos: stats?.kos ?? 0, deaths: stats?.deaths ?? 0,
        wins: stats?.wins ?? 0, ping: m.ping, bannable: this.bannable(m, hostMember),
      };
    });
  }

  broadcastLobby(): void {
    this.lobbyDirty = false;
    const host = this.hostId();
    if (host !== this.lastHost) {
      this.lastHost = host;
      const name = this.members.get(host)?.name;
      if (name) this.log(entry(' ', name, 'ist jetzt Host'));
    }
    const message = JSON.stringify({
      t: 'lobby', players: this.lobbyPlayers(), settings: this.settings, hostId: this.hostId(), phase: this.phase,
      bans: this.bans.map(({ id, name }) => ({ id, name })),
    } satisfies ServerMessage);
    for (const m of this.members.values()) m.connection?.send(message);
  }

  /** Advances the simulation by one tick and sends whatever is due. */
  tick(): void {
    const now = this.now();
    for (const m of this.members.values()) {
      if (!m.bot && !m.connection && now - m.disconnectedAt > (this.game ? this.balance.match.reconnectGrace : 10)) {
        this.log(entry(' ', m.name, 'Platz freigegeben (nicht zurückgekommen)'));
        this.remove(m.id);
      }
    }

    const game = this.game;
    if (game) {
      const phase = game.phase;
      game.tick();
      // Without any human left there is nobody to play for.
      if (![...this.members.values()].some((m) => !m.bot)) {
        this.endMatch();
        return;
      }
      if (game.phase === 'lobby') {
        this.endMatch();
        return;
      }
      if (game.phase !== phase) {
        this.lobbyDirty = true;
        if (game.phase === 'matchEnd') {
          const winners = game.matchState().winners.map((id) => this.members.get(id)?.name).filter(Boolean);
          this.log(entry(' ', 'Match entschieden', `gewonnen: ${winners.join(', ') || 'niemand'}`));
        }
      }
      if (game.worldDirty) {
        game.worldDirty = false;
        for (const m of this.members.values()) m.needsWorld = true;
      }
      if (game.shouldSnapshot()) this.sendSnapshot(game);
    }

    if (++this.lobbyTimer >= 60) {
      this.lobbyTimer = 0;
      if (game) this.lobbyDirty = true;
    }
    if (this.lobbyDirty) this.broadcastLobby();
  }

  private sendSnapshot(game: Game): void {
    const shared = game.collectSnapshot();
    if (shared.events.some((e) => e.k === 'ko')) this.lobbyDirty = true;
    // Everybody sees the same world: written once, then completed per player.
    const world = JSON.stringify(shared).slice(1);
    const time = Math.round(game.time * 1000) / 1000;
    for (const m of this.members.values()) {
      if (!m.connection) continue;
      // A client that cannot keep up skips frames and gets a full state afterwards.
      if (m.connection.bufferedAmount > BACKPRESSURE_LIMIT) {
        m.needsWorld = true;
        continue;
      }
      if (m.needsWorld) {
        m.needsWorld = false;
        this.send(m, { t: 'world', ...game.worldState() });
      }
      const player = game.players.get(m.id);
      const own: Pick<Snapshot, 't' | 'time' | 'ack' | 'self'> = { t: 's', time, ack: player?.ack ?? 0, self: player ? game.selfState(player) : null };
      m.connection.send(`${JSON.stringify(own).slice(0, -1)},${world}`);
    }
  }
}
