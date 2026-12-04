import type { Balance } from '../shared/balance.ts';
import { FIGURES, FIGURE_IDS, GADGETS, GADGET_IDS, LADDER, PLAYER_COLORS, TEAMS } from '../shared/content.ts';
import { MAPS } from '../shared/maps/index.ts';
import { MODE_NAMES } from '../shared/protocol.ts';
import { EVENTS } from '../shared/events.ts';
import { EFFECTS, EFFECT_IDS } from '../shared/powerups.ts';
import type { FigureId, GadgetId } from '../shared/content.ts';
import { gadgetIcon, portrait } from './render/portraits.ts';
import type { LobbyPlayer, Loadout, MatchSettings, MatchSnap, MugSnap, SelfState, ServerMessage, Team, ZoneSnap, BombSnap } from '../shared/protocol.ts';

type LobbyMessage = Extract<ServerMessage, { t: 'lobby' }>;

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

/** DOM helper; text is always set via textContent, so nicknames cannot inject markup. */
function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function setText(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

/** Round picture of a player: their figure in their colour. */
function face(p: LobbyPlayer): HTMLElement {
  const node = el('span', 'face');
  node.style.setProperty('--c', p.color);
  const img = el('img');
  img.src = portrait(p.figure, p.color);
  img.alt = '';
  node.append(img);
  return node;
}

const NICKNAMES = [
  'Praktikant Pepe', 'Kaffee-Karin', 'Drucker-Dani', 'Chaos-Chris', 'Büro-Beni', 'Meeting-Mike', 'Excel-Eva',
  'Pausen-Päde', 'Locher-Lea', 'Hauswart Hans', 'Bananen-Beat', 'Toner-Toni', 'Stempel-Steffi', 'Mensa-Micha',
];

const FREE_SPOTS = [[3, 5], [83, 4], [89, 42], [4, 44], [11, 74], [80, 72], [27, 3], [66, 86]] as const;

const LIMITS = { rounds: [1, 10], winsNeeded: [1, 10], roundTime: [30, 300], bots: [0, 11], partyRounds: [2, 12] } as const;

const MODE_ICONS = { ffa: '🥊', lms: '🧍', teams: '⚔️', mug: '☕', chair: '🪑', deadline: '💣', ball: '⚽', ladder: '🪜', shuffle: '🔀' } as const;

/** One sentence that says what to do, shown before every round and on the vote cards. */
const MODE_BRIEF = {
  ffa: 'Alle gegen alle: Wirf die anderen um und sammle K.O.s.',
  lms: 'Nur ein Leben: Sei am Ende noch auf den Beinen.',
  teams: 'Rot gegen Blau: Dein Team sammelt gemeinsam K.O.s.',
  mug: 'Schnapp dir die goldene Tasse und halte sie so lange wie möglich.',
  chair: 'Bleib allein beim goldenen Sessel und sammle Punkte.',
  deadline: 'Du hast die Bombe? Berühre oder triff jemanden, bevor sie hochgeht.',
  ball: 'Befördert den Riesenball mit allem, was ihr habt, ins gegnerische Tor.',
  ladder: 'Jedes K.O. befördert dich zum nächsten Werkzeug. Wer die Leiter zuerst durchhat, gewinnt.',
  shuffle: 'Alle haben dasselbe Werkzeug, und es wechselt regelmässig. Sammelt K.O.s!',
} as const;

const MODE_HELP = {
  ladder: `Alle starten gleich. Jedes K.O. befördert dich eine Stufe (${LADDER.length} Werkzeuge). Wirst du mit blossen Händen erledigt, geht es eine zurück.`,
  shuffle: 'Wie Free for All, aber alle haben dasselbe Werkzeug. Es wird regelmässig für alle gleichzeitig getauscht.',
  ball: 'Rot gegen Blau, ein riesiger Ball, zwei Tore. Schubsen, Faustwerfer, Laubbläser, Hammer: alles, was drückt, zählt.',
  chair: 'Bleib allein beim goldenen Sessel: Du sammelst laufend Punkte. Sind zwei im Kreis, zählt nichts. Er zieht alle 22 s um.',
  deadline: 'Die Bombe tickt. Berühre oder triff jemanden, um sie loszuwerden. Wer sie bei null hat, fliegt raus; alle anderen bekommen 1 Punkt.',
  teams: 'Rot gegen Blau ohne Eigenbeschuss. Punkte wie im Free for All, aber pro Team gezählt.',
  mug: 'Schnapp dir die goldene Tasse: 1 Punkt pro Sekunde. Wer hart getroffen wird, lässt sie fallen.',
  ffa: 'Jeder gegen jeden. KO = 1 Punkt, Ring-Out = 2, selbst rausfliegen = −1.',
  lms: 'Ein Leben pro Runde. Nach Ablauf der Zeit Feueralarm: Nerven schwinden, alles fliegt weiter. Höchstens doppelt so viele Runden wie Siege.',
};

export interface UiActions {
  join(name: string): void;
  settings(patch: Partial<MatchSettings>): void;
  start(): void;
  abort(): void;
  kick(id: number): void;
  kill(id: number): void;
  ban(id: number): void;
  unban(ban: number): void;
  loadout(loadout: Loadout): void;
  figure(figure: FigureId): void;
  team(team: Team): void;
  vote(option: number): void;
  resume(): void;
  leave(): void;
}

export class Ui {
  myId = 0;
  lobby: LobbyMessage | null = null;
  private loadout: Loadout;
  private shareUrl = '';
  private toastTimer = 0;
  private bannerTimer = 0;
  private vignette = 0;
  private scoreKey = '';
  private peopleKey = '';
  private figureKey = '';
  private avatarKey = '';
  private standingKey = '';
  private ceremonyKey = '';
  /** Round whose confetti has already been thrown. */
  private celebrated = '';
  /** Players already in the list, so only newcomers drop in. */
  private seen = new Set<number>();
  /** Golden mug state from the latest snapshot. */
  mug: MugSnap | null = null;
  zone: ZoneSnap | null = null;
  bomb: BombSnap | null = null;
  /** Warning text of an airlock, empty while all doors are quiet. */
  airlock = '';
  private voteKey = '';
  /** What this player picked in the open vote, -1 for nothing yet. */
  private myVote = -1;
  /** Position of the slot machine while a mystery box is rolling. */
  private reel = 0;
  private reelTimer = 0;
  private readonly actions: UiActions;

  constructor(actions: UiActions, name: string, loadout: Loadout) {
    this.actions = actions;
    this.loadout = loadout;
    $<HTMLInputElement>('name').value = name;
    $('dice').addEventListener('click', () => {
      const input = $<HTMLInputElement>('name');
      const others = NICKNAMES.filter((n) => n !== input.value);
      input.value = others[Math.floor(Math.random() * others.length)]!;
    });
    $('join-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const value = $<HTMLInputElement>('name').value.trim();
      if (value) actions.join(value);
    });
    $('start').addEventListener('click', () => actions.start());
    $('resume').addEventListener('click', () => actions.resume());
    $('abort').addEventListener('click', () => actions.abort());
    $('leave').addEventListener('click', () => actions.leave());
    $('share-url').addEventListener('click', () => this.copyUrl());

    for (const control of document.querySelectorAll<HTMLElement>('.segmented')) {
      control.addEventListener('click', (e) => {
        const button = (e.target as HTMLElement).closest('button');
        if (button) actions.settings({ [control.dataset.setting!]: button.dataset.value });
      });
    }
    for (const stepper of document.querySelectorAll<HTMLElement>('.stepper')) {
      const key = stepper.dataset.setting as keyof typeof LIMITS;
      const step = Number(stepper.dataset.step);
      const change = (direction: number) => {
        if (!this.lobby) return;
        const [min, max] = LIMITS[key];
        actions.settings({ [key]: Math.min(max, Math.max(min, this.lobby.settings[key] + direction * step)) });
      };
      const minus = el('button', '', '−');
      const plus = el('button', '', '+');
      minus.type = plus.type = 'button';
      minus.onclick = () => change(-1);
      plus.onclick = () => change(1);
      stepper.append(minus, el('output'), plus);
    }
    this.buildLoadouts();
    for (const button of $('team-pick').querySelectorAll('button')) button.onclick = () => actions.team(Number(button.dataset.team) as Team);
    for (const id of FIGURE_IDS) {
      const button = el('button');
      button.type = 'button';
      button.dataset.figure = id;
      button.append(el('img'), el('span', '', FIGURES[id]));
      button.onclick = () => actions.figure(id);
      $('figures').append(button);
    }
  }

  /** Pictures need the models, which arrive after the interface is built. */
  assetsReady(): void {
    for (const img of document.querySelectorAll<HTMLImageElement>('[data-gadget] img')) {
      img.src = gadgetIcon(img.parentElement!.dataset.gadget as GadgetId);
    }
    for (const layer of document.querySelectorAll('.floaties')) {
      layer.replaceChildren(
        ...FREE_SPOTS.map(([x, y], i) => {
          const img = el('img');
          img.src = gadgetIcon(GADGET_IDS[(i * 4) % GADGET_IDS.length]!);
          img.alt = '';
          img.style.left = `${x}%`;
          img.style.top = `${y}%`;
          img.style.setProperty('--time', `${3.5 + (i % 4) * 0.8}s`);
          img.style.setProperty('--delay', `${-i * 0.9}s`);
          img.style.setProperty('--from', `${i % 2 ? -22 : 14}deg`);
          img.style.setProperty('--to', `${i % 2 ? 8 : -18}deg`);
          return img;
        }),
      );
    }
    $('parade').replaceChildren(
      ...FIGURE_IDS.map((id, i) => {
        const img = el('img');
        img.src = portrait(id, PLAYER_COLORS[i % PLAYER_COLORS.length]!);
        img.alt = '';
        img.style.setProperty('--i', String(i));
        return img;
      }),
    );
  }

  /** Portraits wear the own colour, so they follow it. */
  private renderFigures(): void {
    const me = this.player(this.myId);
    if (!me) return;
    for (const button of $('figures').querySelectorAll('button')) button.classList.toggle('active', button.dataset.figure === me.figure);
    if (me.color === this.figureKey) return;
    this.figureKey = me.color;
    for (const button of $('figures').querySelectorAll('button')) {
      button.querySelector('img')!.src = portrait(button.dataset.figure as FigureId, me.color);
    }
  }

  private buildLoadouts(): void {
    for (const container of document.querySelectorAll<HTMLElement>('[data-loadout]')) {
      for (const id of GADGET_IDS) {
        const button = el('button');
        button.type = 'button';
        button.dataset.gadget = id;
        button.title = GADGETS[id].tagline;
        button.style.setProperty('--c', GADGETS[id].color);
        const icon = el('img', 'icon');
        icon.alt = '';
        button.append(icon, el('span', 'label', GADGETS[id].name), el('span', 'slot'));
        button.onclick = () => this.pick(id);
        button.onmouseenter = () => this.describe(id);
        container.append(button);
      }
    }
    this.renderLoadout();
    this.describe(this.loadout[0]);
  }

  private describe(id: GadgetId): void {
    const g = GADGETS[id];
    for (const help of document.querySelectorAll<HTMLElement>('[data-loadout-help]')) help.textContent = `${g.tagline} Konter: ${g.counter}`;
  }

  /** Picking a gadget replaces the older of the two selections. */
  private pick(id: GadgetId): void {
    if (this.loadout.includes(id)) {
      this.loadout = [this.loadout[1], this.loadout[0]];
    } else {
      this.loadout = [this.loadout[1], id];
    }
    this.describe(id);
    this.renderLoadout();
    this.actions.loadout(this.loadout);
  }

  private renderLoadout(): void {
    for (const button of document.querySelectorAll<HTMLElement>('[data-gadget]')) {
      const index = this.loadout.indexOf(button.dataset.gadget as GadgetId);
      button.classList.toggle('active', index >= 0);
      setText(button.querySelector<HTMLElement>('.slot')!, index >= 0 ? String(index + 1) : '');
      button.querySelector<HTMLElement>('.slot')!.hidden = index < 0;
    }
  }

  private copyUrl(): void {
    const button = $('share-url');
    const done = () => {
      button.textContent = 'Kopiert!';
      window.setTimeout(() => (button.textContent = this.shareUrl), 1200);
    };
    // The clipboard API needs https; on a plain LAN address select the text instead.
    if (navigator.clipboard) void navigator.clipboard.writeText(this.shareUrl).then(done, () => {});
    else getSelection()?.selectAllChildren(button);
  }

  setShareUrls(urls: string[]): void {
    this.shareUrl = urls[0] ?? location.origin;
    $('share-url').textContent = this.shareUrl;
  }

  screen(which: 'join' | 'lobby' | 'game'): void {
    $('join').hidden = which !== 'join';
    $('lobby').hidden = which !== 'lobby';
    $('hud').hidden = which !== 'game';
    if (which !== 'game') {
      $('menu').hidden = true;
      $('scoreboard').hidden = true;
      $('vote').hidden = true;
      $('brief').hidden = true;
      this.endCeremony();
    }
  }

  joinError(message: string): void {
    const node = $('join-error');
    node.textContent = message;
    node.hidden = !message;
  }

  connection(ok: boolean): void {
    $('connection').hidden = ok;
  }

  menu(open: boolean): void {
    $('menu').hidden = !open;
    $('abort').hidden = this.lobby?.hostId !== this.myId;
  }

  get menuOpen(): boolean {
    return !$('menu').hidden;
  }

  updateLobby(msg: LobbyMessage): void {
    this.lobby = msg;
    const host = msg.hostId === this.myId;
    setText($('player-count'), `${msg.players.length}/12`);
    this.renderPeople(msg, host);
    if (msg.phase === 'lobby') this.renderFigures();
    const custom = msg.settings.kind === 'custom';
    $('team-field').hidden = !custom || (msg.settings.mode !== 'teams' && msg.settings.mode !== 'ball');
    const wish = this.player(this.myId)?.team ?? -1;
    for (const button of $('team-pick').querySelectorAll('button')) button.classList.toggle('active', Number(button.dataset.team) === wish);

    const s = msg.settings;
    for (const control of document.querySelectorAll<HTMLElement>('.segmented')) {
      const value = s[control.dataset.setting as 'kind' | 'mode' | 'botSkill' | 'mapId' | 'events' | 'powerups'];
      for (const button of control.querySelectorAll('button')) {
        button.classList.toggle('active', button.dataset.value === value);
        button.disabled = !host;
      }
    }
    for (const stepper of document.querySelectorAll<HTMLElement>('.stepper')) {
      setText(stepper.querySelector('output')!, String(s[stepper.dataset.setting as keyof typeof LIMITS]));
      for (const button of stepper.querySelectorAll('button')) button.disabled = !host;
    }
    for (const node of document.querySelectorAll<HTMLElement>('[data-kind]')) node.hidden = node.dataset.kind !== s.kind;
    for (const node of document.querySelectorAll<HTMLElement>('[data-only]')) node.hidden = !node.dataset.only!.split(' ').includes(s.mode);
    setText($('time-label'), s.mode === 'lms' ? '🚨 Sekunden bis Feueralarm' : '⏱️ Rundenzeit (s)');
    setText($('mode-help'), MODE_HELP[s.mode]);
    // Here the mode hands out the tools; the own choice waits for the next match.
    const dealt = s.kind === 'custom' && (s.mode === 'ladder' || s.mode === 'shuffle');
    $('loadout-card').classList.toggle('dealt', dealt);
    setText($('loadout-badge'), dealt ? 'gibt der Modus vor' : '2 wählen');
    $('start').hidden = !host;
    $('host-hint').hidden = host;
  }

  /** Player lists in the lobby and, for the host, in the pause menu. */
  private renderPeople(msg: LobbyMessage, host: boolean): void {
    $('moderation').hidden = !host;
    // Messages arrive every second during a match; rebuilding would swallow clicks.
    const key = JSON.stringify([host, msg.phase, msg.bans, msg.players.map((p) => [p.id, p.name, p.color, p.figure, p.team, p.connected, p.host, p.bannable])]);
    if (key === this.peopleKey) return;
    this.peopleKey = key;

    const action = (label: string, title: string, run: () => void, enabled = true) => {
      const button = el('button', '', label);
      button.type = 'button';
      button.title = title;
      button.disabled = !enabled;
      button.onclick = run;
      return button;
    };
    const row = (p: LobbyPlayer, canKill: boolean) => {
      const item = el('li', [p.connected ? '' : 'offline', p.id === this.myId ? 'me' : ''].join(' ').trim());
      item.append(face(p), el('span', 'name', p.name));
      if (p.team >= 0) {
        const tag = el('span', 'tag', TEAMS[p.team as 0 | 1].name);
        tag.style.background = TEAMS[p.team as 0 | 1].tag;
        item.append(tag);
      }
      if (p.host) item.append(el('span', 'tag crown', '👑 Host'));
      if (p.id === this.myId) item.append(el('span', 'tag', 'Du'));
      else if (host) {
        if (canKill) item.append(action('Killen', `${p.name} sofort ausschalten`, () => this.actions.kill(p.id), msg.phase === 'playing' && p.connected));
        item.append(action('Kicken', `${p.name} entfernen, darf wiederkommen`, () => this.actions.kick(p.id)));
        if (p.bannable) item.append(action('Bannen', `${p.name} aussperren`, () => this.actions.ban(p.id)));
      }
      return item;
    };
    const banned = () =>
      (host ? msg.bans : []).map((b) => {
        const item = el('li');
        item.append(el('span', 'name', b.name), el('span', 'tag', 'gebannt'), action('Entsperren', `${b.name} wieder zulassen`, () => this.actions.unban(b.id)));
        return item;
      });

    $('player-list').replaceChildren(
      ...msg.players.map((p) => {
        const item = row(p, false);
        if (!this.seen.has(p.id)) item.classList.add('new');
        return item;
      }),
    );
    this.seen = new Set(msg.players.map((p) => p.id));
    const free = 12 - msg.players.length;
    setText($('free-seats'), free > 0 ? `Noch ${free} ${free === 1 ? 'Platz' : 'Plätze'} frei. Schick den Link oben herum!` : 'Das Büro ist voll! 🎉');
    $('ban-list').replaceChildren(...banned());
    $('mod-list').replaceChildren(...(host ? msg.players.filter((p) => p.id !== this.myId).map((p) => row(p, true)) : []));
    $('mod-bans').replaceChildren(...banned());
  }

  player(id: number): LobbyPlayer | undefined {
    return this.lobby?.players.find((p) => p.id === id);
  }

  // ---------------------------------------------------------------- HUD

  /** Returns true when the slot machine advanced, so it can click audibly. */
  hud(self: SelfState | null, match: MatchSnap, balance: Balance, locked: boolean, spectating: string, warning: string, dt: number): boolean {
    const players = this.lobby?.players ?? [];
    const timer = $('timer');
    const seconds = Math.ceil(match.timeLeft);
    setText(timer, match.suddenDeath ? '🔥' : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`);
    timer.classList.toggle('urgent', match.phase === 'playing' && seconds <= 10 && !match.suddenDeath);
    const mode = MODE_NAMES[match.mode];
    setText($('mode-name'), match.event ? `${mode} · ${EVENTS[match.event].name}` : mode);
    setText($('round-label'), match.party || match.mode !== 'lms' ? `Runde ${match.round}/${match.totalRounds}` : `Runde ${match.round} · bis ${match.totalRounds} ${match.totalRounds === 1 ? 'Sieg' : 'Siege'}`);

    const me = this.player(this.myId);
    this.standing(match, players, me);

    $('nerves').hidden = !self?.alive;
    $('gadgets').hidden = !self?.alive;
    if (self?.alive) {
      const ratio = self.nerves / balance.combat.maxNerves;
      setText($('nerves-value'), String(self.nerves));
      setText($('nerves-face'), ratio > 0.75 ? '😎' : ratio > 0.5 ? '🙂' : ratio > 0.25 ? '😰' : '🥵');
      if (me && `${me.figure} ${me.color}` !== this.avatarKey) {
        this.avatarKey = `${me.figure} ${me.color}`;
        const img = $<HTMLImageElement>('avatar');
        img.src = portrait(me.figure, me.color);
        img.parentElement!.style.setProperty('--c', me.color);
      }
      $('nerves-fill').style.width = `${Math.max(0, Math.min(1, ratio)) * 100}%`;
      $('nerves').classList.toggle('low', ratio < 0.35);
      this.gadgetHud(self, balance);
    }
    $('throw-charge').hidden = !self?.charge;
    if (self?.charge) ($('throw-charge').firstElementChild as HTMLElement).style.width = `${self.charge * 100}%`;
    $('crosshair').hidden = !self?.alive || self.ragdoll;

    let hint = '';
    let sub = '';
    if (!locked && !this.menuOpen && match.phase !== 'matchEnd') hint = 'Klicken, um zu spielen';
    else if (self?.ragdoll && self.alive) hint = 'Leertaste hämmern, um schneller aufzustehen';
    else if (self?.alive && this.mug?.carrier === this.myId) hint = 'Du hast die goldene Tasse: durchhalten!';
    else if (self?.alive && this.bomb?.holder === this.myId) hint = 'Berühre oder triff jemanden!';
    else if (self?.alive && this.zone?.holder === this.myId) hint = 'Bleib beim Sessel!';
    else if (self?.alive && self.carry) hint = 'Linksklick werfen (halten = fester) · E ablegen';
    else if (self?.protected) hint = 'Spawnschutz, bis du angreifst';
    else if (self && self.haunt >= 0 && spectating) {
      hint = self.haunt > 0
        ? `👻 Poltergeist · nächste Banane in ${Math.ceil(self.haunt)} s · Klick: nächste Person`
        : `👻 Rechtsklick: Banane für ${spectating} · Klick: nächste Person`;
    } else if (spectating) hint = `Zuschauen: ${spectating} · Klick für den nächsten`;
    if (match.phase === 'playing') {
      if (self?.alive && this.bomb?.holder === this.myId) warning ||= `DEADLINE! ${Math.ceil(this.bomb.left)}`;
      if (self && !self.alive) sub = self.respawnIn >= 0 ? `Zurück am Arbeitsplatz in ${Math.ceil(self.respawnIn)}` : match.mode === 'lms' ? 'Raus für diese Runde' : '';
    }
    setText($('hint'), hint);

    this.bannerTimer -= dt;
    if (this.bannerTimer <= 0) setText($('banner'), '');
    if (match.phase === 'playing') warning ||= this.airlock;
    setText($('subbanner'), warning || sub);
    $('subbanner').classList.toggle('warning', !!warning);
    this.toastTimer -= dt;
    $('toast').classList.toggle('show', this.toastTimer > 0);
    this.vignette = Math.max(0, this.vignette - dt * 1.6);
    $('vignette').style.opacity = String(this.vignette);
    return this.powerHud(self?.alive ? self.power : null, dt);
  }

  /** Arrow to the objective, in screen fractions. */
  marker(at: { x: number; y: number; icon: string; distance: number } | null): void {
    const node = $('marker');
    node.hidden = !at;
    if (!at) return;
    node.style.left = `${at.x * 100}%`;
    node.style.top = `${at.y * 100}%`;
    const [pin, label] = node.children as unknown as HTMLElement[];
    if (pin!.dataset.icon !== at.icon) {
      pin!.dataset.icon = at.icon;
      pin!.replaceChildren(el('i', '', at.icon));
    }
    setText(label!, `${at.distance} m`);
  }

  /** Score chips below the clock. */
  private standing(match: MatchSnap, players: LobbyPlayer[], me: LobbyPlayer | undefined): void {
    type Chip = { className: string; label: string; value: number | string; color?: string; face?: LobbyPlayer };
    const chips: Chip[] = [];
    // In the playlist round wins are what counts in the end.
    if (match.party && me) chips.push({ className: 'text', label: '🏆 Deine Siege', value: me.wins });
    if (match.teams && me && me.team >= 0) {
      for (const side of [0, 1] as const) chips.push({ className: 'team', label: TEAMS[side].name, value: match.teams.score[side], color: TEAMS[side].color });
      chips.push({ className: 'me', label: `Du (Team ${TEAMS[me.team as 0 | 1].name})`, value: me.score, face: me });
    } else if (match.ladder) {
      // Steps count here, not points.
      const steps = new Map(match.ladder);
      const step = (id: number) => `${Math.min(steps.get(id) ?? 0, LADDER.length - 1) + 1}/${LADDER.length}`;
      const leader = [...players].sort((a, b) => (steps.get(b.id) ?? 0) - (steps.get(a.id) ?? 0))[0];
      if (me && leader) {
        chips.push({ className: 'me', label: '🪜 Deine Stufe', value: step(me.id), face: me });
        chips.push({ className: '', label: `👑 ${leader.name}`, value: step(leader.id), face: leader });
      }
    } else if (match.mode !== 'lms') {
      const leader = [...players].sort((a, b) => b.score - a.score)[0];
      if (me && leader) {
        chips.push({ className: 'me', label: 'Du', value: me.score, face: me });
        chips.push({ className: '', label: `👑 ${leader.name}`, value: leader.score, face: leader });
      }
    } else if (me && !match.party) {
      chips.push({ className: 'text', label: 'Deine Rundensiege', value: me.wins });
    }
    if (this.zone && match.phase === 'playing') {
      const holder = this.player(this.zone.holder);
      const state = this.zone.contested ? 'umkämpft' : holder ? holder.name : 'frei';
      chips.push({ className: 'text', label: `🪑 ${state} · Umzug`, value: this.zone.left });
    }
    if (match.toolChange !== undefined && match.phase === 'playing') {
      chips.push({ className: match.toolChange <= 3 ? 'text hot' : 'text', label: '🔀 Wechsel in', value: match.toolChange });
    }
    const bomb = this.bomb;
    if (bomb && match.phase === 'playing') {
      const holder = this.player(bomb.holder);
      chips.push(holder
        ? { className: 'text hot', label: `💣 ${holder.id === this.myId ? 'DU' : holder.name}`, value: Math.ceil(bomb.left) }
        : { className: 'text', label: '💣 Nächste Deadline in', value: Math.ceil(bomb.left) });
    }
    const key = JSON.stringify(chips.map((c) => [c.className, c.label, c.value, c.face?.color, c.face?.figure]));
    if (key === this.standingKey) return;
    this.standingKey = key;
    $('standing').replaceChildren(
      ...chips.map((chip) => {
        const node = el('span', `chip ${chip.className}`);
        if (chip.color) node.style.setProperty('--c', chip.color);
        if (chip.face) node.append(face(chip.face));
        node.append(el('span', '', chip.label), ' ', el('b', '', String(chip.value)), ' ');
        return node;
      }),
    );
  }

  /** Slot machine while the box rolls, then the result with its remaining time. */
  private powerHud(power: SelfState['power'], dt: number): boolean {
    const card = $('power');
    card.hidden = !power;
    if (!power) {
      this.reelTimer = 0;
      return false;
    }
    let ticked = false;
    if (!power.id) {
      this.reelTimer -= dt;
      if (this.reelTimer <= 0) {
        this.reelTimer = 0.09;
        this.reel = (this.reel + 1 + Math.floor(Math.random() * (EFFECT_IDS.length - 1))) % EFFECT_IDS.length;
        ticked = true;
      }
    }
    const effect = EFFECTS[power.id ?? EFFECT_IDS[this.reel]!];
    card.className = power.id ? (effect.good ? 'good' : 'bad') : 'rolling';
    card.style.setProperty('--effect', effect.color);
    setText($('power-name'), effect.name);
    setText($('power-hint'), power.id ? effect.hint : 'Glückskiste rattert …');
    $('power-fill').style.width = `${power.id ? Math.max(0, Math.min(1, power.left / power.total)) * 100 : 100}%`;
    return ticked;
  }

  private gadgetHud(self: SelfState, balance: Balance): void {
    const container = $('gadgets');
    while (container.children.length > self.gadgets.length) container.lastElementChild!.remove();
    while (container.children.length < self.gadgets.length) {
      const card = el('div', 'gadget');
      const icon = el('img');
      icon.alt = '';
      card.append(el('div', 'key'), icon, el('div', 'name'), el('div', 'state'), el('i', 'cool'));
      container.append(card);
    }
    self.gadgets.forEach((g, i) => {
      const card = container.children[i] as HTMLElement;
      const [key, icon, name, state, cool] = card.children as unknown as HTMLElement[];
      card.classList.toggle('active', self.slot === i);
      if (card.dataset.icon !== g.id) {
        card.dataset.icon = g.id;
        (icon as HTMLImageElement).src = gadgetIcon(g.id);
      }
      setText(key!, String(i + 1));
      setText(name!, GADGETS[g.id].name);
      const max = 'cooldown' in balance.gadgets[g.id] ? (balance.gadgets[g.id] as { cooldown: number }).cooldown : 1;
      let fill = max > 0 ? 1 - g.cd / max : 1;
      let label = g.cd > 0.15 ? `${g.cd.toFixed(1)} s` : 'Bereit';
      if (g.id === 'extinguisher') {
        label = `${'●'.repeat(g.charges)}${'○'.repeat(Math.max(0, balance.gadgets.extinguisher.charges - g.charges))}`;
        fill = g.charges / balance.gadgets.extinguisher.charges;
      } else if (g.id === 'blower') {
        label = g.locked ? 'Überhitzt!' : `Hitze ${Math.round(g.heat * 100)}%`;
        fill = 1 - g.heat;
      } else if (g.id === 'gravity' && self.carry) {
        label = 'Klick: abfeuern';
      }
      setText(state!, label);
      cool!.style.width = `${Math.max(0, Math.min(1, fill)) * 100}%`;
      cool!.style.background = GADGETS[g.id].color;
    });
  }

  /** Before each round: what to do, in one sentence. */
  brief(match: MatchSnap, mapName: string): void {
    const card = $('brief');
    card.hidden = match.phase !== 'countdown';
    if (card.hidden) return;
    const team = this.player(this.myId)?.team ?? -1;
    let text: string = MODE_BRIEF[match.mode];
    // Team 0 defends the first goal, so each side shoots at the other colour.
    if (match.mode === 'ball' && team >= 0) text = `Du bist Team ${TEAMS[team as 0 | 1].name}: Befördert den Riesenball ins ${team === 0 ? 'blaue' : 'rote'} Tor!`;
    else if (match.teams && team >= 0) text = `Du bist Team ${TEAMS[team as 0 | 1].name}: Sammelt gemeinsam K.O.s.`;
    setText($('brief-icon'), MODE_ICONS[match.mode]);
    setText($('brief-title'), MODE_NAMES[match.mode]);
    setText($('brief-text'), text);
    setText($('brief-where'), [mapName, match.event ? `${EVENTS[match.event].name}: ${EVENTS[match.event].hint}` : ''].filter(Boolean).join(' · '));
    card.style.setProperty('--c', match.teams && team >= 0 ? TEAMS[team as 0 | 1].tag : '#ffd23f');
  }

  /** The three suggestions between two party rounds. */
  vote(match: MatchSnap): void {
    const vote = match.vote;
    $('vote').hidden = !vote;
    if (!vote) {
      this.voteKey = '';
      this.myVote = -1;
      return;
    }
    setText($('vote-sub'), `Taste 1, 2 oder 3 · noch ${Math.ceil(vote.left)} s`);
    const list = $('vote-options');
    const key = JSON.stringify(vote.options);
    if (key !== this.voteKey) {
      this.voteKey = key;
      list.replaceChildren(
        ...vote.options.map((option, i) => {
          const card = el('button');
          card.type = 'button';
          card.onclick = () => this.actions.vote(i);
          card.append(
            el('span', 'number', String(i + 1)), el('i', '', MODE_ICONS[option.mode]), el('strong', '', MODE_NAMES[option.mode]),
            el('span', 'where', MAPS[option.mapId]?.name ?? ''), el('p', '', MODE_BRIEF[option.mode]), el('b', 'votes'),
          );
          return card;
        }),
      );
    }
    const top = Math.max(1, ...vote.counts);
    [...list.children].forEach((card, i) => {
      const count = vote.counts[i] ?? 0;
      card.classList.toggle('mine', this.myVote === i);
      card.classList.toggle('leading', count === top && count > 0);
      setText(card.querySelector<HTMLElement>('.votes')!, count ? '🙋'.repeat(Math.min(count, 12)) : '');
    });
  }

  /** Marks the own choice. */
  voted(option: number): void {
    this.myVote = option;
  }

  /** A cake in the face: blobs of cream that slide away. */
  cream(seconds: number): void {
    const node = $('cream');
    node.replaceChildren(
      ...Array.from({ length: 14 }, (_, i) => {
        const blob = el('i');
        // Mostly around the middle, where it is in the way.
        blob.style.left = `${12 + Math.random() * 62}%`;
        blob.style.top = `${6 + Math.random() * 58}%`;
        blob.style.setProperty('--size', `${10 + Math.random() * (i < 4 ? 26 : 14)}vmin`);
        blob.style.rotate = `${Math.random() * 360}deg`;
        return blob;
      }),
    );
    node.style.setProperty('--time', `${seconds}s`);
    // Restarts the fade when a second cake arrives.
    node.classList.remove('show');
    void node.offsetWidth;
    node.classList.add('show');
  }

  /** Big news about somebody's knock-outs. */
  announce(title: string, detail: string, mine: boolean): void {
    const node = $('announce');
    const [head, sub] = node.children as unknown as HTMLElement[];
    head!.textContent = title;
    sub!.textContent = detail;
    node.classList.toggle('mine', mine);
    node.classList.remove('show');
    void node.offsetWidth;
    node.classList.add('show');
  }

  banner(text: string, seconds = 1.6): void {
    const node = $('banner');
    node.textContent = text;
    node.classList.toggle('count', /^\d+$/.test(text));
    // Restart the slam animation, also for the same text twice.
    node.classList.remove('pop');
    void node.offsetWidth;
    node.classList.add('pop');
    this.bannerTimer = seconds;
  }

  toast(text: string, seconds = 1.8): void {
    setText($('toast'), text);
    this.toastTimer = seconds;
  }

  hurt(amount: number): void {
    this.vignette = Math.min(0.85, this.vignette + 0.2 + amount / 60);
  }

  hitMarker(): void {
    const marker = $('hitmarker');
    marker.classList.remove('show');
    void marker.offsetWidth;
    marker.classList.add('show');
  }

  feed(killer: number, victim: number, verb: string): void {
    const item = el('li', killer === this.myId || victim === this.myId ? 'mine' : '');
    const name = (id: number) => el('b', '', this.player(id)?.name ?? '?');
    if (killer) item.append(name(killer), ` ${verb} `, name(victim));
    else item.append(name(victim), ` ${verb}`);
    item.style.setProperty('--tilt', `${(Math.random() * 4 - 2).toFixed(1)}deg`);
    const list = $('feed');
    list.append(item);
    while (list.children.length > 5) list.firstElementChild!.remove();
    window.setTimeout(() => item.remove(), 6000);
  }

  clearFeed(): void {
    $('announce').classList.remove('show');
    $('feed').replaceChildren();
  }

  scoreboard(show: boolean, match: MatchSnap): void {
    const board = $('scoreboard');
    board.hidden = !show;
    this.confetti(match);
    if (!show || !this.lobby) return;
    const key = JSON.stringify([this.lobby.players, match.phase, match.round, match.winners, Math.ceil(match.timeLeft)]);
    if (key === this.scoreKey) return;
    this.scoreKey = key;

    // A team wins as one; listing everybody would be too long.
    const champion = !!match.party && match.phase === 'matchEnd';
    const side = match.teams && !champion ? this.player(match.winners[0] ?? 0)?.team ?? -1 : -1;
    const team = side >= 0 ? `Team ${TEAMS[side as 0 | 1].name}` : '';
    const names = team || match.winners.map((id) => this.player(id)?.name ?? '?').join(' & ');
    let title = 'Punktestand';
    let sub = '';
    if (match.phase === 'roundEnd') {
      title = names ? `Runde an ${names}` : 'Niemand gewinnt diese Runde';
      sub = match.party && match.round < match.totalRounds ? 'Gleich wird abgestimmt …' : `Weiter in ${Math.ceil(match.timeLeft)} …`;
    } else if (match.phase === 'matchEnd') {
      const verb = !team && match.winners.length > 1;
      if (champion) title = names ? `${names} ${verb ? 'sind' : 'ist'} Büro-Champion!` : 'Kein Champion heute';
      else title = names ? `${names} ${verb ? 'gewinnen' : 'gewinnt'} das Match!` : 'Unentschieden';
      sub = `Zurück in die Lobby in ${Math.ceil(match.timeLeft)} …`;
    }
    if (match.teams && !champion) {
      const { score, wins } = match.teams;
      const result = `${match.mode === 'ball' ? 'Tore' : 'Runde'}: Rot ${score[0]} : ${score[1]} Blau`;
      sub = [match.party ? result : `${result} · Rundensiege ${wins[0]} : ${wins[1]}`, sub].filter(Boolean).join(' · ');
    }
    setText($('score-title'), title);
    setText($('score-sub'), sub);

    const order = [...this.lobby.players].sort((a, b) =>
      match.mode === 'lms' || champion ? b.wins - a.wins || b.score - a.score : (match.teams ? a.team - b.team : 0) || b.score - a.score || b.kos - a.kos);
    this.ceremony(match, order);
    board.classList.toggle('crowded', match.phase === 'matchEnd' && order.length > 7);
    $('score-body').replaceChildren(
      ...order.map((p) => {
        const row = el('tr', [p.id === this.myId ? 'me' : '', match.winners.includes(p.id) && match.phase !== 'playing' ? 'winner' : ''].join(' ').trim());
        const faceCell = el('td');
        faceCell.append(face(p));
        row.append(
          faceCell,
          el('td', '', p.connected ? p.name : `${p.name} (weg)`),
          ...[p.score, p.kos, p.deaths, p.wins, p.bot ? 'Bot' : `${p.ping} ms`].map((v) => el('td', '', String(v))),
        );
        return row;
      }),
    );
  }

  /** Podium and silly awards once the match is over. */
  private ceremony(match: MatchSnap, order: LobbyPlayer[]): void {
    const podium = $('podium');
    const awards = $('awards');
    // The logo only crowns the final ceremony, not the quick look with Tab.
    $('score-logo').hidden = match.phase !== 'matchEnd';
    if (match.phase !== 'matchEnd') {
      podium.hidden = awards.hidden = true;
      this.ceremonyKey = '';
      return;
    }
    podium.hidden = awards.hidden = false;
    // Rebuilding would restart the animations, so only do it when something changed.
    const key = JSON.stringify([match.winners, order.map((p) => [p.id, p.score, p.kos, p.deaths, p.wins])]);
    if (key === this.ceremonyKey) return;
    this.ceremonyKey = key;

    const won = (p: LobbyPlayer) => (match.winners.includes(p.id) ? 1 : 0);
    const ranked = [...order].sort((a, b) => won(b) - won(a) || (match.mode === 'lms' || match.party ? b.wins - a.wins : 0) || b.score - a.score || b.kos - a.kos);
    const places = [
      { rank: '1', height: 52, tone: '#ffd23f', wait: 0.45 },
      { rank: '2', height: 40, tone: '#d9d4e6', wait: 0.2 },
      { rank: '3', height: 31, tone: '#ff8a3d', wait: 0 },
    ];
    // Second, first, third: the winner stands in the middle.
    podium.replaceChildren(
      ...[1, 0, 2].filter((i) => ranked[i]).map((i) => {
        const p = ranked[i]!;
        const place = places[i]!;
        const node = el('div', 'place');
        node.style.setProperty('--height', `${place.height}px`);
        node.style.setProperty('--tone', place.tone);
        node.style.setProperty('--wait', `${place.wait}s`);
        const img = el('img');
        img.src = portrait(p.figure, p.color);
        img.alt = '';
        node.append(img, el('span', 'name', p.name), el('div', 'step', place.rank));
        return node;
      }),
    );

    const list: HTMLElement[] = [];
    const award = (title: string, p: LobbyPlayer, detail: string) => {
      const item = el('li');
      item.append(el('b', '', title), `${p.name} · ${detail}`);
      list.push(item);
    };
    if (order.length > 1) {
      const rambo = [...order].sort((a, b) => b.kos - a.kos)[0]!;
      const flyer = [...order].sort((a, b) => b.deaths - a.deaths)[0]!;
      const tough = [...order].sort((a, b) => a.deaths - b.deaths || b.score - a.score)[0]!;
      const peaceful = order.filter((p) => p.kos === 0).sort((a, b) => b.deaths - a.deaths)[0];
      if (rambo.kos > 0) award('🥊 Büro-Rambo', rambo, `${rambo.kos} K.O.`);
      if (flyer.deaths > 0) award('✈️ Vielflieger', flyer, `${flyer.deaths}× ausgeschieden`);
      if (tough.deaths < flyer.deaths) award('🛡️ Unkaputtbar', tough, tough.deaths ? `nur ${tough.deaths}× ausgeschieden` : 'nie ausgeschieden');
      if (peaceful) award('🕊️ Friedenspreis', peaceful, 'kein einziges K.O.');
    }
    awards.replaceChildren(...list);
  }

  /** Paper rain, thrown once when a round or the match ends. */
  private confetti(match: MatchSnap): void {
    if (match.phase !== 'roundEnd' && match.phase !== 'matchEnd') {
      this.endCeremony();
      return;
    }
    const key = `${match.phase} ${match.round}`;
    if (key === this.celebrated) return;
    this.celebrated = key;
    const colors = ['#ffd23f', '#ff5fa2', '#35c4ff', '#5fdd6a', '#7c4dff', '#ff8a3d'];
    $('confetti').replaceChildren(
      ...Array.from({ length: match.phase === 'matchEnd' ? 140 : 50 }, (_, i) => {
        const piece = el('i');
        piece.style.left = `${Math.random() * 100}%`;
        piece.style.background = colors[i % colors.length]!;
        piece.style.setProperty('--time', `${2.2 + Math.random() * 2.2}s`);
        piece.style.setProperty('--delay', `${Math.random() * (match.phase === 'matchEnd' ? 2.5 : 0.6)}s`);
        piece.style.setProperty('--drift', `${Math.round(Math.random() * 240 - 120)}px`);
        piece.style.setProperty('--spin', `${Math.round(Math.random() * 1440 - 720)}deg`);
        return piece;
      }),
    );
  }

  private endCeremony(): void {
    if (!this.celebrated) return;
    this.celebrated = '';
    $('confetti').replaceChildren();
  }
}
