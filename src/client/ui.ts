import type { Balance } from '../shared/balance.ts';
import { FIGURES, FIGURE_IDS, GADGETS, GADGET_IDS, TEAMS } from '../shared/content.ts';
import { MODE_NAMES } from '../shared/protocol.ts';
import { EVENTS } from '../shared/events.ts';
import { EFFECTS, EFFECT_IDS } from '../shared/powerups.ts';
import type { FigureId, GadgetId } from '../shared/content.ts';
import { portrait } from './render/portraits.ts';
import type { LobbyPlayer, Loadout, MatchSettings, MatchSnap, MugSnap, SelfState, ServerMessage, Team } from '../shared/protocol.ts';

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

const LIMITS = { rounds: [1, 10], winsNeeded: [1, 10], roundTime: [30, 300], bots: [0, 11] } as const;

const MODE_HELP = {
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
  /** Golden mug state from the latest snapshot. */
  mug: MugSnap | null = null;
  /** Position of the slot machine while a mystery box is rolling. */
  private reel = 0;
  private reelTimer = 0;
  private readonly actions: UiActions;

  constructor(actions: UiActions, name: string, loadout: Loadout) {
    this.actions = actions;
    this.loadout = loadout;
    $<HTMLInputElement>('name').value = name;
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
        const dot = el('i', 'dot');
        dot.style.background = GADGETS[id].color;
        button.append(dot, el('span', '', GADGETS[id].name), el('span', 'slot'));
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
    $('team-field').hidden = msg.settings.mode !== 'teams';
    const wish = this.player(this.myId)?.team ?? -1;
    for (const button of $('team-pick').querySelectorAll('button')) button.classList.toggle('active', Number(button.dataset.team) === wish);

    const s = msg.settings;
    for (const control of document.querySelectorAll<HTMLElement>('.segmented')) {
      const value = s[control.dataset.setting as 'mode' | 'botSkill' | 'mapId' | 'events' | 'powerups'];
      for (const button of control.querySelectorAll('button')) {
        button.classList.toggle('active', button.dataset.value === value);
        button.disabled = !host;
      }
    }
    for (const stepper of document.querySelectorAll<HTMLElement>('.stepper')) {
      setText(stepper.querySelector('output')!, String(s[stepper.dataset.setting as keyof typeof LIMITS]));
      for (const button of stepper.querySelectorAll('button')) button.disabled = !host;
    }
    for (const node of document.querySelectorAll<HTMLElement>('[data-only]')) node.hidden = !node.dataset.only!.split(' ').includes(s.mode);
    setText($('time-label'), s.mode === 'lms' ? 'Sekunden bis Feueralarm' : 'Rundenzeit (s)');
    setText($('mode-help'), MODE_HELP[s.mode]);
    $('start').hidden = !host;
    $('host-hint').hidden = host;
  }

  /** Player lists in the lobby and, for the host, in the pause menu. */
  private renderPeople(msg: LobbyMessage, host: boolean): void {
    $('moderation').hidden = !host;
    // Messages arrive every second during a match; rebuilding would swallow clicks.
    const key = JSON.stringify([host, msg.phase, msg.bans, msg.players.map((p) => [p.id, p.name, p.color, p.connected, p.host, p.bannable])]);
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
      const item = el('li', p.connected ? '' : 'offline');
      const dot = el('i', 'dot');
      dot.style.background = p.color;
      item.append(dot, el('span', 'name', p.name));
      if (p.host) item.append(el('span', 'tag', 'Host'));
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

    $('player-list').replaceChildren(...msg.players.map((p) => row(p, false)));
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
    setText($('round-label'), match.mode !== 'lms' ? `Runde ${match.round}/${match.totalRounds}` : `Runde ${match.round} · bis ${match.totalRounds} ${match.totalRounds === 1 ? 'Sieg' : 'Siege'}`);

    const me = this.player(this.myId);
    if (match.teams && me && me.team >= 0) {
      const [red, blue] = match.teams.score;
      setText($('standing'), `Du bist Team ${TEAMS[me.team as 0 | 1].name} · Rot ${red} : ${blue} Blau · Du: ${me.score}`);
    } else if (match.mode !== 'lms') {
      const leader = [...players].sort((a, b) => b.score - a.score)[0];
      setText($('standing'), me && leader ? `Du: ${me.score} · Führung: ${leader.name} ${leader.score}` : '');
    } else {
      setText($('standing'), me ? `Deine Rundensiege: ${me.wins}` : '');
    }

    $('nerves').hidden = !self?.alive;
    $('gadgets').hidden = !self?.alive;
    if (self?.alive) {
      const ratio = self.nerves / balance.combat.maxNerves;
      setText($('nerves-value'), String(self.nerves));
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
    else if (self?.alive && self.carry) hint = 'Linksklick werfen (halten = fester) · E ablegen';
    else if (self?.protected) hint = 'Spawnschutz, bis du angreifst';
    else if (spectating) hint = `Zuschauen: ${spectating} · Klick für den nächsten`;
    if (match.phase === 'playing') {
      if (self && !self.alive) sub = self.respawnIn >= 0 ? `Zurück am Arbeitsplatz in ${Math.ceil(self.respawnIn)}` : match.mode === 'lms' ? 'Raus für diese Runde' : '';
    }
    setText($('hint'), hint);

    this.bannerTimer -= dt;
    if (this.bannerTimer <= 0) setText($('banner'), '');
    setText($('subbanner'), warning || sub);
    $('subbanner').classList.toggle('warning', !!warning);
    this.toastTimer -= dt;
    $('toast').classList.toggle('show', this.toastTimer > 0);
    this.vignette = Math.max(0, this.vignette - dt * 1.6);
    $('vignette').style.opacity = String(this.vignette);
    return this.powerHud(self?.alive ? self.power : null, dt);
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
    while (container.children.length < self.gadgets.length) {
      const card = el('div', 'gadget');
      card.append(el('div', 'key'), el('div', 'name'), el('div', 'state'), el('i', 'cool'));
      container.append(card);
    }
    self.gadgets.forEach((g, i) => {
      const card = container.children[i] as HTMLElement;
      const [key, name, state, cool] = card.children as unknown as HTMLElement[];
      card.classList.toggle('active', self.slot === i);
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

  banner(text: string, seconds = 1.6): void {
    setText($('banner'), text);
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
    const list = $('feed');
    list.append(item);
    while (list.children.length > 5) list.firstElementChild!.remove();
    window.setTimeout(() => item.remove(), 6000);
  }

  clearFeed(): void {
    $('feed').replaceChildren();
  }

  scoreboard(show: boolean, match: MatchSnap): void {
    const board = $('scoreboard');
    board.hidden = !show;
    if (!show || !this.lobby) return;
    const key = JSON.stringify([this.lobby.players, match.phase, match.round, match.winners, Math.ceil(match.timeLeft)]);
    if (key === this.scoreKey) return;
    this.scoreKey = key;

    // A team wins as one; listing everybody would be too long.
    const side = match.teams ? this.player(match.winners[0] ?? 0)?.team ?? -1 : -1;
    const team = side >= 0 ? `Team ${TEAMS[side as 0 | 1].name}` : '';
    const names = team || match.winners.map((id) => this.player(id)?.name ?? '?').join(' & ');
    let title = 'Punktestand';
    let sub = '';
    if (match.phase === 'roundEnd') {
      title = names ? `Runde an ${names}` : 'Niemand gewinnt diese Runde';
      sub = `Weiter in ${Math.ceil(match.timeLeft)} …`;
    } else if (match.phase === 'matchEnd') {
      title = names ? `${names} ${!team && match.winners.length > 1 ? 'gewinnen' : 'gewinnt'} das Match!` : 'Unentschieden';
      sub = `Zurück in die Lobby in ${Math.ceil(match.timeLeft)} …`;
    }
    if (match.teams) {
      const { score, wins } = match.teams;
      sub = [`Runde: Rot ${score[0]} : ${score[1]} Blau · Rundensiege ${wins[0]} : ${wins[1]}`, sub].filter(Boolean).join(' · ');
    }
    setText($('score-title'), title);
    setText($('score-sub'), sub);

    const order = [...this.lobby.players].sort((a, b) =>
      match.mode === 'lms' ? b.wins - a.wins || b.score - a.score : (match.teams ? a.team - b.team : 0) || b.score - a.score || b.kos - a.kos);
    $('score-body').replaceChildren(
      ...order.map((p) => {
        const row = el('tr', [p.id === this.myId ? 'me' : '', match.winners.includes(p.id) && match.phase !== 'playing' ? 'winner' : ''].join(' ').trim());
        const dotCell = el('td');
        const dot = el('i', 'dot');
        dot.style.background = p.color;
        dotCell.append(dot);
        row.append(
          dotCell,
          el('td', '', p.connected ? p.name : `${p.name} (weg)`),
          ...[p.score, p.kos, p.deaths, p.wins, p.bot ? 'Bot' : `${p.ping} ms`].map((v) => el('td', '', String(v))),
        );
        return row;
      }),
    );
  }
}
