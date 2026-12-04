import * as THREE from 'three';
import { DEFAULT_BALANCE } from '../shared/balance.ts';
import { EVENTS } from '../shared/events.ts';
import { insideMap } from '../shared/maps/index.ts';
import { EFFECTS } from '../shared/powerups.ts';
import { GADGETS, LADDER, TEAMS } from '../shared/content.ts';
import type { GadgetId, PropType } from '../shared/content.ts';
import { clamp, viewDir } from '../shared/math.ts';
import type { V3 } from '../shared/math.ts';
import { CROUCH_EYE, STAND_EYE } from '../shared/movement.ts';
import type { MoveResult } from '../shared/movement.ts';
import { PlayerFlag, TICK } from '../shared/protocol.ts';
import type { GameEvent, ItemSnap, ServerMessage, Snapshot, StreakKind } from '../shared/protocol.ts';
import type { Audio } from './audio.ts';
import type { Input } from './input.ts';
import type { Net } from './net.ts';
import type { Prefs } from './prefs.ts';
import { Character } from './render/character.ts';
import type { CharacterPose } from './render/character.ts';
import { bake, disposeTree } from './render/build.ts';
import { Effects } from './render/effects.ts';
import { Level } from './render/level.ts';
import { lightScene } from './render/lighting.ts';
import { deadlineModel, goldMugModel, itemModel, propModel, zoneModel } from './render/models.ts';
import { ViewModel } from './render/viewmodel.ts';
import { Replica } from './replica.ts';
import type { Ui } from './ui.ts';

const KO_VERBS: Record<string, string> = {
  boxer: 'hat ausgeboxt:', taser: 'hat gebrutzelt:', blower: 'hat weggepustet:', extinguisher: 'hat eingeschäumt:',
  banana: 'hat ausrutschen lassen:', pad: 'hat katapultiert:', plunger: 'hat abgepümpelt:', gravity: 'hat möbliert:',
  shove: 'hat weggeschubst:', prop: 'hat mit Büromaterial erledigt:', explosion: 'hat gesprengt:', bowling: 'hat umgekegelt:',
  fall: 'hat fliegen lassen:', impact: 'hat plattgemacht:', drain: 'hat ausgesessen:', slide: 'hat umgegrätscht:',
  bounds: 'hat rausbefördert:', stamp: 'hat strafversetzt:', hammer: 'hat plattgequietscht:', airlock: 'hat ins All befördert:', crane: 'hat vor den Kran befördert:',
  confetti: 'hat weggefeiert:', cake: 'hat eingetortet:', chicken: 'hat begackert:',
};
const SELF_VERBS: Record<string, string> = {
  fall: 'ist abgestürzt', bounds: 'hat sich aus dem Staub gemacht', impact: 'hat sich selbst erledigt', explosion: 'hat sich gesprengt', drain: 'hat den Feueralarm verschlafen', host: 'wurde vom Host erledigt', deadline: 'hat die Deadline verpasst', airlock: 'wurde ins All gesaugt', crane: 'stand im Weg des Krans',
};
const HIT_WORDS: Record<string, [string, string]> = {
  boxer: ['POW!', '#ff6b6f'], prop: ['KLONK!', '#ffd53d'], shove: ['KLATSCH!', '#ffffff'], bowling: ['STRIKE!', '#7cf2e0'],
  extinguisher: ['PFFFT!', '#ffffff'], plunger: ['PLOPP!', '#6cc4ff'], slide: ['GRÄTSCH!', '#ffffff'], taser: ['ZAPP!', '#ffe94a'], hammer: ['QUIETSCH!', '#ff9ad5'], crane: ['WUMMS!', '#ffc53d'], confetti: ['TADAA!', '#ff7ac6'], cake: ['MATSCH!', '#fff3d6'], chicken: ['GACK!', '#ffe066'],
};

/** Banner, spoken words and small print of an announcement. */
const STREAKS: Record<StreakKind, (name: string, victim: string) => [string, string, string]> = {
  first: (n) => ['ERSTER KAFFEE!', 'Erster Kaffee!', `${n} eröffnet die Runde`],
  double: (n) => ['DOPPELSCHLAG!', 'Doppelschlag!', n],
  triple: (n) => ['DREIERPACK!', 'Dreierpack!', n],
  spree: (n) => ['LÄUFT BEI DIR!', `Läuft bei ${n}!`, `${n} · 3 in Folge`],
  unstoppable: (n) => ['UNAUFHALTBAR!', `${n} ist unaufhaltbar!`, `${n} · 5 in Folge`],
  boss: (n) => ['CHEFETAGE!', `${n} gehört in die Chefetage!`, `${n} ist nicht zu bremsen`],
  revenge: (n, v) => ['RACHE!', 'Rache!', `${n} zahlt es ${v} heim`],
  shutdown: (n, v) => ['SPIELVERDERBER!', 'Spielverderber!', `${n} stoppt die Serie von ${v}`],
};

/** Everything that happens once connected: rendering, prediction and feedback. */
/** The ground underfoot, per arena. */
const FLOORS: Record<string, 'carpet' | 'wood' | 'concrete' | 'grass'> = { office: 'carpet', school: 'wood', station: 'concrete', construction: 'grass' };

export class Session {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(68, 1, 0.05, 700);
  private readonly sun: THREE.DirectionalLight;
  private readonly fill: THREE.HemisphereLight;
  private readonly flashlight = new THREE.SpotLight('#fff3d0', 0, 28, 0.6, 0.6, 0.8);
  private dark = false;
  private lastSecond = 0;
  private airlockStage = '';
  private swingPass = 0;
  private readonly effects: Effects;
  private readonly viewModel = new ViewModel();
  private level: Level;
  private replica = new Replica(DEFAULT_BALANCE);
  private readonly characters = new Map<number, { model: Character; key: string; laugh?: number }>();
  private readonly props = new Map<number, THREE.Group>();
  private readonly items = new Map<number, { model: THREE.Group; kind: string; line?: THREE.Line }>();

  private readonly mug = goldMugModel();
  private readonly zone = zoneModel();
  private readonly bomb = deadlineModel();
  private bombTick = 0;
  private myId = 0;
  private seq = 0;
  private accumulator = 0;
  private last = performance.now();
  private time = 0;
  private inGame = false;
  private eyeHeight = STAND_EYE;
  private stepOffset = 0;
  private lastFeetY = 0;
  private stepTimer = 0;
  private fovKick = 0;
  private thirdPerson = 0;
  private spectate = 0;
  private lastPhase = '';
  /** Seconds the camera has stayed on someone who is already out. */
  private watchedOut = 0;
  /** Seconds the local player has been outside the arena. */
  private outside = 0;
  private lastFlags = new Map<number, number>();
  private readonly prefs: Prefs;
  private readonly input: Input;
  private readonly audio: Audio;
  private readonly ui: Ui;
  private readonly net: () => Net | null;

  constructor(canvas: HTMLCanvasElement, prefs: Prefs, input: Input, audio: Audio, ui: Ui, net: () => Net | null) {
    this.prefs = prefs;
    this.input = input;
    this.audio = audio;
    this.ui = ui;
    this.net = net;

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.autoClear = false;

    ({ sun: this.sun, fill: this.fill } = lightScene(this.scene));
    // The flashlight of the power cut hangs on the camera.
    this.flashlight.position.set(0.15, -0.1, 0);
    this.flashlight.target.position.set(0, 0, -1);
    this.camera.add(this.flashlight, this.flashlight.target);
    this.scene.add(this.camera);
    this.setShadows(prefs.shadows);

    this.effects = new Effects(this.scene);
    this.level = new Level(this.scene, this.replica.map);
    this.mug.visible = this.zone.visible = this.bomb.visible = false;
    this.scene.add(this.mug, this.zone, this.bomb);

    window.addEventListener('resize', () => this.resize());
    this.resize();

    input.onClick = () => this.cycleSpectator();
    input.onEmote = (e) => this.net()?.send({ t: 'emote', e });
    input.onShove = () => {
      if (this.replica.latest?.self?.haunt !== 0) return;
      // Nothing to drop on someone who is already out: look at the next one first.
      if (this.watching(this.spectate)) this.net()?.send({ t: 'haunt', target: this.spectate });
      else this.cycleSpectator();
    };
    input.onNumber = (i) => this.vote(i);
    input.onUnlock = () => {
      if (this.inGame && this.replica.latest?.match.phase !== 'matchEnd') this.ui.menu(true);
    };
    input.onFirstLock = () => this.ui.menu(false);

    requestAnimationFrame(() => this.frame());
  }

  setShadows(enabled: boolean): void {
    this.renderer.shadowMap.enabled = enabled;
    this.sun.castShadow = enabled;
    this.scene.traverse((o) => {
      if (o instanceof THREE.Mesh) (o.material as THREE.Material).needsUpdate = true;
    });
  }

  private resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = this.viewModel.camera.aspect = w / Math.max(1, h);
    this.viewModel.camera.updateProjectionMatrix();
  }

  reset(): void {
    this.audio.music('lobby');
    this.inGame = false;
    this.clearEntities();
  }

  private clearEntities(): void {
    for (const c of this.characters.values()) c.model.dispose();
    this.characters.clear();
    for (const p of this.props.values()) disposeTree(p);
    this.props.clear();
    for (const id of [...this.items.keys()]) this.removeItem(id);
    this.lastFlags.clear();
    this.mug.visible = this.zone.visible = this.bomb.visible = false;
    this.ui.mug = null;
    this.ui.zone = null;
    this.ui.bomb = null;
    this.ui.airlock = '';
    this.ui.marker(null);
  }

  // ---------------------------------------------------------------- messages

  handle(msg: ServerMessage): void {
    switch (msg.t) {
      case 'welcome':
        this.myId = this.ui.myId = msg.id;
        this.replica = new Replica(msg.balance);
        this.seq = 0;
        this.clearEntities();
        this.ui.setShareUrls(msg.urls);
        break;
      case 'lobby': {
        this.ui.updateLobby(msg);
        const playing = msg.phase !== 'lobby';
        if (playing && !this.inGame) this.enterGame();
        else if (!playing) this.enterLobby();
        break;
      }
      case 'world': {
        this.audio.floor = FLOORS[msg.mapId] ?? 'carpet';
        if (this.replica.map.id !== msg.mapId) {
          // A new level starts with the lights on.
          this.setDark(false);
          this.level.dispose();
          this.replica.applyWorld(msg);
          this.level = new Level(this.scene, this.replica.map);
          this.applySky();
        } else {
          this.replica.applyWorld(msg);
        }
        this.clearEntities();
        this.level.setBroken(this.replica.world.broken);
        for (const p of msg.props) {
          const model = bake(propModel(p.type as PropType));
          this.scene.add(model);
          this.props.set(p.id, model);
        }
        break;
      }
      case 's':
        this.replica.push(msg, this.myId);
        this.events(msg);
        break;
    }
  }

  private enterGame(): void {
    this.inGame = true;
    this.input.enabled = true;
    this.ui.clearFeed();
    this.ui.screen('game');
  }

  private enterLobby(): void {
    if (this.inGame) {
      this.clearEntities();
      this.replica.latest = null;
    }
    this.inGame = false;
    this.input.enabled = false;
    this.input.unlock();
    this.audio.music('lobby');
    this.ui.screen('lobby');
  }

  // ---------------------------------------------------------------- events

  private events(snap: Snapshot): void {
    for (const e of snap.events) this.event(e, snap);
  }

  private playerPosition(id: number): V3 | null {
    const s = this.replica.latest?.players.find((p) => p.id === id);
    return s ? { x: s.p[0], y: s.p[1], z: s.p[2] } : null;
  }

  private event(e: GameEvent, snap: Snapshot): void {
    const mine = (id: number) => id === this.myId;
    // A hidden tab renders nothing; only keep events that change state.
    if (document.hidden && e.k !== 'glass' && e.k !== 'spawn' && e.k !== 'ko') return;
    switch (e.k) {
      case 'hit': {
        const word = HIT_WORDS[e.source];
        if (word && !(mine(e.target) && !snap.self?.ragdoll)) this.effects.word(word[0], e.pos, word[1], e.source === 'shove' ? 0.7 : 1);
        this.effects.burst(e.pos, { count: Math.min(24, 5 + e.damage), colors: ['#ffffff', '#ffd53d'], speed: 6, size: 0.08, life: 0.45 });
        if (e.source === 'hammer') this.audio.play('squeak', e.pos);
        else if (e.source === 'boxer' || e.source === 'prop' || e.source === 'bowling' || e.source === 'explosion') this.audio.play('punch', e.pos, e.damage / 22);
        else if (e.source === 'shove' || e.source === 'slide') this.audio.play('bonk', e.pos, 0.6);
        else if (e.source === 'crane') this.audio.play('clang', e.pos);
        if (mine(e.target)) {
          this.ui.hurt(e.damage);
          this.effects.shake(0.15 + e.damage / 80);
          this.audio.play('hurt');
        } else if (mine(e.attacker)) {
          this.ui.hitMarker();
          this.audio.play('hitmarker');
        }
        break;
      }
      case 'ko': {
        const self = !e.killer;
        this.ui.feed(e.killer, e.victim, self ? (SELF_VERBS[e.source] ?? 'ist ausgeschieden') : `${KO_VERBS[e.source] ?? 'hat erwischt:'}`);
        const pos = this.playerPosition(e.victim);
        if (pos && !e.ringout) {
          this.effects.word('K.O.!', pos, '#ff6b6f', 1.5);
          this.effects.burst(pos, { count: 60, colors: ['#e5484d', '#0090ff', '#30a46c', '#ffc53d', '#8e4ec6', '#ffffff'], speed: 8, size: 0.1, life: 1.4, gravity: 8, drag: 1.4 });
        }
        if (mine(e.victim)) {
          const by = this.ui.player(e.killer)?.name;
          this.ui.banner(e.ringout ? 'Abflug!' : 'Feierabend!', 1.8);
          if (by) this.ui.toast(`Erwischt von ${by}`);
          else if (e.source === 'host') this.ui.toast('Der Host hat dich erledigt');
          this.audio.play('koed');
        } else if (mine(e.killer)) {
          this.ui.toast(`${e.ringout ? 'RING-OUT!' : 'K.O.!'} ${this.ui.player(e.victim)?.name ?? ''}`);
          this.audio.play('ko');
        }
        break;
      }
      case 'use': {
        const own = mine(e.id);
        const sounds: Partial<Record<string, string>> = {
          boxer: 'boxer', extinguisher: 'extinguisher', banana: 'banana', pad: 'pad', plunger: 'plunger', gravity: 'gravity', stamp: 'stamp', hammer: 'shove', glue: 'glue', confetti: 'confetti', cake: 'cake', chicken: 'chicken', shove: 'shove', throw: 'throw', grab: 'grab',
        };
        const sound = e.gadget === 'taser' ? (e.end ? 'zap' : undefined) : sounds[e.gadget];
        if (sound) this.audio.play(sound, own ? undefined : e.pos);
        if (own) {
          if (e.gadget === 'shove') this.viewModel.shove();
          else if (e.gadget !== 'grab') this.viewModel.fire(e.gadget === 'banana' || e.gadget === 'pad' || e.gadget === 'glue' ? 0.6 : 1);
          if (e.gadget === 'boxer' || e.gadget === 'extinguisher') this.effects.shake(0.12);
          if (e.gadget === 'confetti') this.effects.shake(0.28);
        }
        if (e.gadget === 'taser' && e.end) {
          // Our own bolt starts at the gadget on screen rather than between the eyes.
          const from = own ? this.camera.localToWorld(new THREE.Vector3(0.22, -0.2, -0.8)) : e.pos;
          this.effects.zap(from, e.end);
        } else if (e.gadget === 'extinguisher') {
          this.effects.burst(e.pos, { count: 80, colors: ['#ffffff', '#e8f6ff'], speed: 11, size: 0.07, life: 0.75, gravity: -0.6, drag: 3.2, grow: 2.6, dir: e.dir, spread: 0.42, soft: true });
        } else if (e.gadget === 'confetti') {
          const colors = ['#ff5fa2', '#ffd23f', '#35c4ff', '#5fdd6a', '#7c4dff', '#ffffff'];
          this.effects.burst(e.pos, { count: 130, colors, speed: 15, size: 0.09, life: 1.2, gravity: 9, drag: 3, dir: e.dir, spread: 0.45 });
          this.effects.burst(e.pos, { count: 20, colors: ['#ffffff'], speed: 5, size: 0.08, life: 0.35, grow: 2.5, dir: e.dir, spread: 0.3, soft: true });
        } else if (e.gadget === 'shove' && !own) {
          this.effects.burst({ x: e.pos.x + e.dir.x, y: e.pos.y + e.dir.y, z: e.pos.z + e.dir.z }, { count: 6, colors: ['#ffffff'], speed: 2, size: 0.07, life: 0.25 });
        }
        break;
      }
      case 'glass': {
        this.level.setBroken(this.replica.world.broken);
        const center = this.level.paneCenter(e.id);
        if (center) {
          this.effects.burst(center, { count: 55, colors: ['#bfe9ff', '#ffffff', '#8fd4f5'], speed: 7, size: 0.1, life: 1.3, gravity: 18, dir: e.dir, spread: 0.9 });
          this.audio.play('glass', center);
        }
        break;
      }
      case 'bonk':
        this.audio.play('bonk', e.pos, e.power / 12);
        this.effects.burst({ x: e.pos.x, y: e.pos.y + (e.ceiling ? 0.8 : 0), z: e.pos.z }, { count: 10, colors: ['#ffd53d', '#ffffff'], speed: 4, size: 0.09, life: 0.5 });
        if (e.ceiling || e.power > 12) this.effects.word(e.ceiling ? 'BONK!' : 'RUMMS!', e.pos, '#ffd53d', Math.min(1.5, e.power / 11));
        if (mine(e.id)) this.effects.shake(Math.min(0.6, e.power / 30));
        break;
      case 'boom': {
        this.effects.explosion(e.pos, e.radius);
        this.effects.word('KA-WUMM!', e.pos, '#ff8b3d', 2);
        this.audio.play('boom', e.pos);
        const d = this.camera.position.distanceTo(new THREE.Vector3(e.pos.x, e.pos.y, e.pos.z));
        this.effects.shake(clamp(1 - d / 18, 0, 0.8));
        break;
      }
      case 'splash':
        this.effects.burst(e.pos, { count: 60, colors: ['#7fd0f5', '#bfe9ff', '#ffffff'], speed: 6, size: 0.06, life: 0.8, soft: true });
        this.audio.play('splash', e.pos);
        break;
      case 'slip':
        this.effects.word('AUSGERUTSCHT!', e.pos, '#ffd53d', 0.9);
        this.audio.play('slip', mine(e.id) ? undefined : e.pos);
        break;
      case 'bounce':
        this.audio.play('bounce', e.pos);
        break;
      case 'deflect':
        this.audio.play('deflect', e.pos);
        this.effects.burst(e.pos, { count: 8, colors: ['#ffffff'], speed: 4, size: 0.05, life: 0.25 });
        break;
      case 'mug': {
        const name = this.ui.player(e.id)?.name ?? '';
        if (e.state === 'taken') {
          this.audio.play(mine(e.id) ? 'win' : 'coffee', mine(e.id) ? undefined : e.pos);
          this.ui.toast(mine(e.id) ? 'Du hast die goldene Tasse!' : `${name} hat die goldene Tasse`);
        } else if (e.state === 'dropped') {
          this.audio.play('bonk', e.pos, 0.8);
          this.ui.toast(mine(e.id) ? 'Tasse verloren!' : 'Die Tasse liegt am Boden!');
        } else {
          this.ui.toast('Die Tasse steht wieder in der Mitte');
        }
        break;
      }
      case 'zone':
        if (e.state === 'moved') {
          this.audio.play('zone');
          this.ui.toast('🪑 Der Chefsessel ist umgezogen!');
        } else {
          this.audio.play(mine(e.id) ? 'win' : 'coffee', mine(e.id) ? undefined : e.pos);
          if (mine(e.id)) this.ui.toast('Du sitzt am Drücker!');
        }
        break;
      case 'bomb':
        this.audio.play(mine(e.id) ? 'koed' : 'pad', mine(e.id) ? undefined : e.pos);
        if (mine(e.id)) {
          this.ui.banner('DEADLINE!', 1.2);
          this.ui.toast(e.from ? `${this.ui.player(e.from)?.name ?? ''} hat sie dir angehängt!` : 'Du hast sie! Weitergeben!');
          this.effects.shake(0.35);
        } else if (mine(e.from)) {
          this.ui.toast(`Weitergegeben an ${this.ui.player(e.id)?.name ?? ''}`);
          this.audio.play('ko');
        } else if (!e.from) {
          this.ui.toast(`💣 ${this.ui.player(e.id)?.name ?? ''} hat die Deadline`);
        }
        break;
      case 'streak': {
        const name = this.ui.player(e.id)?.name ?? '';
        const [title, spoken, detail] = STREAKS[e.kind](name, this.ui.player(e.victim)?.name ?? '');
        this.ui.announce(title, detail, mine(e.id));
        this.audio.play('announce', undefined, mine(e.id) ? 1.2 : 0.8);
        if (this.prefs.voice) this.audio.say(spoken);
        break;
      }
      case 'door': {
        this.level.setBroken(this.replica.world.broken);
        const door = this.replica.map.airlocks?.[e.id];
        if (door) this.audio.play('door', door);
        break;
      }
      case 'swap': {
        for (const at of [e.a, e.b]) {
          this.effects.burst({ x: at.x, y: at.y + 1, z: at.z }, { count: 34, colors: ['#e93d82', '#ffffff', '#d6b3f2'], speed: 4, size: 0.1, life: 0.6, gravity: -2 });
        }
        this.effects.word('VERSETZT!', { x: e.b.x, y: e.b.y + 0.9, z: e.b.z }, '#e93d82', 1.1);
        const own = mine(e.id) || mine(e.target);
        this.audio.play('swap', own ? undefined : e.a);
        if (own) this.ui.toast(mine(e.id) ? `Platz getauscht mit ${this.ui.player(e.target)?.name ?? ''}` : `${this.ui.player(e.id)?.name ?? ''} hat dich versetzt!`);
        break;
      }
      case 'coffee':
        this.audio.play('coffee', e.pos);
        if (mine(e.id)) this.ui.toast('☕ Nerven gestärkt');
        break;
      case 'powerup':
        this.audio.play('box', mine(e.id) ? undefined : e.pos);
        this.effects.burst({ x: e.pos.x, y: e.pos.y + 0.75, z: e.pos.z }, { count: 28, colors: ['#ffc53d', '#ffffff', '#ff8b3d'], speed: 5, size: 0.09, life: 0.7 });
        break;
      case 'effect': {
        const effect = EFFECTS[e.effect];
        const pos = this.playerPosition(e.id);
        if (mine(e.id)) {
          this.audio.play(effect.good ? 'win' : 'lose');
        } else if (pos) {
          this.effects.word(`${effect.name.toUpperCase()}!`, { x: pos.x, y: pos.y + 0.8, z: pos.z }, effect.color, 0.8);
        }
        break;
      }
      case 'spawn':
        this.effects.burst({ x: e.pos.x, y: e.pos.y + 0.9, z: e.pos.z }, { count: 18, colors: ['#ffffff', '#7cf2e0'], speed: 3, size: 0.09, life: 0.5, gravity: -2 });
        if (mine(e.id)) {
          // Face into the room.
          this.input.yaw = Math.atan2(e.pos.x, e.pos.z);
          this.input.pitch = 0;
          this.audio.play('spawn');
        }
        break;
      case 'goal': {
        const team = TEAMS[e.team];
        const scorer = this.ui.player(e.id)?.name;
        const own = this.ui.player(this.myId)?.team;
        this.ui.announce('TOOOR!', scorer ? `${scorer} trifft für Team ${team.name}` : `Punkt für Team ${team.name}`, own === e.team);
        this.effects.word('TOR!', e.pos, team.color, 1.8);
        this.effects.burst(e.pos, { count: 90, colors: [team.color, '#ffffff', '#ffd23f'], speed: 10, size: 0.12, life: 1.5, gravity: 9, drag: 1.2 });
        this.audio.play('goal');
        if (this.prefs.voice) this.audio.say('Tor!');
        this.audio.play(own === e.team ? 'win' : 'lose');
        break;
      }
      case 'ladder': {
        // The step past the last one wins the round; that has its own fanfare.
        if (e.step >= LADDER.length) break;
        const tool = GADGETS[LADDER[e.step]!].name;
        if (mine(e.id)) {
          this.ui.toast(`${e.up ? '⬆️ Befördert' : '⬇️ Zurückgestuft'}: ${tool} (${e.step + 1}/${LADDER.length})`, 2.4);
          this.audio.play(e.up ? 'win' : 'lose');
        }
        if (e.up && e.step === LADDER.length - 1) {
          this.ui.announce('LETZTE STUFE!', `${this.ui.player(e.id)?.name ?? ''} braucht noch ein K.O.`, mine(e.id));
          this.audio.play('announce');
        }
        break;
      }
      case 'tool':
        this.ui.announce('WERKZEUGWECHSEL!', `Jetzt für alle: ${GADGETS[e.tool].name}`, false);
        this.audio.play('swap');
        break;
      case 'splat':
        this.effects.burst(e.pos, { count: 70, colors: ['#fff7e3', '#ffffff', '#ffd9e6', '#ff6b8f'], speed: 8, size: 0.13, life: 0.8, gravity: 14, drag: 1.5 });
        this.effects.word('MATSCH!', e.pos, '#fff3d6', 1.1);
        this.audio.play('splat', e.pos);
        if (e.faces.includes(this.myId)) this.ui.cream(e.time);
        break;
      case 'cluck':
        this.effects.burst(e.pos, { count: 10, colors: ['#ffffff', '#ffe066'], speed: 3, size: 0.09, life: 0.5, gravity: 4 });
        this.audio.play('cluck', e.pos);
        break;
      case 'haunt':
        this.effects.burst(e.pos, { count: 22, colors: ['#d6b3f2', '#ffffff'], speed: 3, size: 0.12, life: 0.7, gravity: -2, soft: true });
        this.effects.word('BUH!', e.pos, '#d6b3f2', 0.8);
        this.audio.play('poof', e.pos);
        if (mine(e.id)) this.ui.toast('👻 Banane abgeworfen');
        break;
      case 'countdown':
        this.ui.banner(String(e.n), 0.95);
        this.audio.play('beep');
        break;
      case 'round':
        if (e.type === 'start') {
          this.ui.banner('LOS!', 0.8);
          this.audio.play('go');
          if (snap.match.event) this.ui.toast(`${EVENTS[snap.match.event].name}: ${EVENTS[snap.match.event].hint}`, 4);
        } else if (e.type === 'sudden') {
          this.ui.banner('FEUERALARM!', 2.5);
          this.audio.play('alarm');
        } else {
          this.audio.play('roundend');
        }
        break;
    }
  }

  /** The server decides; this only counts down along with it. */
  private boundsWarning(snap: Snapshot, dt: number): string {
    const m = this.replica.predicted;
    const away = snap.match.phase === 'playing' && !!snap.self?.alive && !insideMap(this.replica.map, m.x, m.y, m.z);
    this.outside = away ? this.outside + dt : 0;
    if (this.outside < 0.2) return '';
    return `Zurück in die Arena! ${Math.max(0, this.replica.balance.match.outOfBoundsGrace - this.outside).toFixed(1)}`;
  }

  // ---------------------------------------------------------------- simulation

  /** One fixed 60 Hz client tick: sample input, send it and predict. */
  private tick(): void {
    const net = this.net();
    if (!net || !this.inGame || !this.replica.latest) return;
    const locked = this.input.locked;
    const cmd = {
      seq: ++this.seq,
      buttons: locked ? this.input.take() : 0,
      yaw: Math.round(this.input.yaw * 10000) / 10000,
      pitch: Math.round(this.input.pitch * 10000) / 10000,
      slot: this.input.slot,
      viewTime: Math.round(this.replica.renderTime * 1000) / 1000,
    };
    net.send({ t: 'in', c: cmd });
    const result = this.replica.predict(cmd, this.myId);
    if (result) this.movementSounds(result);
  }

  private movementSounds(result: MoveResult): void {
    const m = this.replica.predicted;
    if (result.jumped) this.audio.play('jump');
    if (result.landed > 5) {
      this.audio.play('land', undefined, result.landed / 12);
      this.effects.shake(Math.min(0.25, result.landed / 60));
    }
    if (result.slideStarted) this.audio.play('slide');
    const speed = Math.hypot(m.vx, m.vz);
    if (m.ground && m.slide <= 0 && !m.crouch && speed > 3) {
      this.stepTimer += TICK * speed;
      if (this.stepTimer > 2.6) {
        this.stepTimer = 0;
        this.audio.play('step');
      }
    }
  }

  /** Returns true while a vote is open, so the number keys count as votes. */
  vote(option: number): boolean {
    const vote = this.replica.latest?.match.vote;
    if (!this.inGame || !vote || !vote.options[option]) return false;
    this.net()?.send({ t: 'vote', i: option });
    this.ui.voted(option);
    return true;
  }

  /** Whether this player is still in the round. */
  private watching(id: number): boolean {
    return (this.replica.latest?.players ?? []).some((p) => p.id === id && (p.f & PlayerFlag.Alive) !== 0);
  }

  private cycleSpectator(): void {
    const self = this.replica.latest?.self;
    if (self?.alive) return;
    const alive = (this.replica.latest?.players ?? []).filter((p) => p.f & PlayerFlag.Alive && p.id !== this.myId).map((p) => p.id);
    if (alive.length) this.spectate = alive[(alive.indexOf(this.spectate) + 1) % alive.length]!;
  }

  // ---------------------------------------------------------------- rendering

  private frame(): void {
    requestAnimationFrame(() => this.frame());
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.time += dt;

    this.accumulator = Math.min(0.2, this.accumulator + dt);
    while (this.accumulator >= TICK) {
      this.accumulator -= TICK;
      this.tick();
    }

    this.effects.update(dt);
    const snap = this.replica.latest;
    let firstPerson = false;
    if (this.inGame && snap) {
      this.updateProps();
      this.updateItems(snap);
      firstPerson = this.updateCamera(snap, dt);
      this.updateCharacters(snap, dt, firstPerson);
      this.updateMug(snap, firstPerson);
      this.updateZone(snap);
      this.updateBomb(snap, dt, firstPerson);
      this.updateMarker(snap);
      this.level.setGoals(snap.match.mode === 'ball');
      this.updateSwing(this.replica.serverTime, true);
      this.level.update(this.time, snap.coffee, snap.boxes);
      this.setDark(snap.match.event === 'blackout');
      this.countDown(snap);
      this.updateAirlock(snap);
    } else {
      this.setDark(false);
      this.level.setGoals(false);
      this.updateSwing(this.time, false);
      this.orbitCamera();
      this.level.update(this.time, [0, 1, 2, 3], []);
    }

    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    const self = snap?.self;
    if (firstPerson && self) {
      const m = this.replica.predicted;
      const slot = self.gadgets[this.input.slot] ?? self.gadgets[0]!;
      this.viewModel.update(
        {
          gadget: slot.id,
          carrying: self.carry > 0,
          charge: self.charge,
          speed: Math.hypot(m.vx, m.vz),
          ground: m.ground,
          slide: m.slide > 0,
          firing: (slot.id === 'blower' || slot.id === 'hammer') && !!(this.myFlags(snap!) & PlayerFlag.Firing),
          overheated: slot.locked,
          ready: slot.cd <= 0.1 && slot.charges > 0,
        },
        dt, this.time, this.input.swayX, this.input.swayY,
      );
      this.viewModel.render(this.renderer);
    }
    this.input.swayX = this.input.swayY = 0;

    if (this.inGame && snap) {
      const spectated = !self?.alive && !self?.ragdoll ? (this.ui.player(this.spectate)?.name ?? '') : '';
      const ticked = this.ui.hud(self ?? null, snap.match, this.replica.balance, this.input.locked, snap.match.mode === 'lms' ? spectated : '', this.boundsWarning(snap, dt), dt);
      if (ticked) this.audio.play('tick');
      this.ui.brief(snap.match, this.replica.map.name);
      this.ui.vote(snap.match);
      // The vote takes the place of the scoreboard.
      this.ui.scoreboard(!snap.match.vote && (this.input.scoreboard || snap.match.phase === 'roundEnd' || snap.match.phase === 'matchEnd'), snap.match);
      if (snap.match.phase === 'matchEnd' && this.input.locked) this.input.unlock();
      const { phase, mode, round } = snap.match;
      if (phase === 'matchEnd' && this.lastPhase !== phase) this.audio.play('champion');
      this.lastPhase = phase;
      const track = mode === 'ball' ? 'ball' : round % 2 ? 'round1' : 'round2';
      // Quieter than in the lobby, and out of the way of the jingles.
      this.audio.music(track, phase === 'roundEnd' || phase === 'matchEnd' ? 0.3 : 0.6);
    }
    this.audio.endFrame();
  }

  private myFlags(snap: Snapshot): number {
    return snap.players.find((p) => p.id === this.myId)?.f ?? 0;
  }

  private setFov(extra: number): void {
    // The preference is the horizontal field of view on a 16:9 screen.
    const vertical = (2 * Math.atan(Math.tan((this.prefs.fov * Math.PI) / 360) * (9 / 16)) * 180) / Math.PI;
    const fov = vertical + extra;
    if (Math.abs(this.camera.fov - fov) > 0.01 || this.camera.userData.aspect !== this.camera.aspect) {
      this.camera.fov = fov;
      this.camera.userData.aspect = this.camera.aspect;
      this.camera.updateProjectionMatrix();
    }
  }

  private orbitCamera(): void {
    const angle = this.time * 0.05;
    this.setFov(0);
    this.camera.position.set(Math.sin(angle) * 38, 20, Math.cos(angle) * 38);
    this.camera.lookAt(0, 1, 0);
  }

  private setDark(dark: boolean): void {
    if (dark === this.dark) return;
    this.dark = dark;
    this.fill.intensity = dark ? 0.32 : 1.95;
    this.sun.intensity = dark ? 0.08 : 1.55;
    this.flashlight.intensity = dark ? 14 : 0;
    this.applySky();
    this.level.setDark(dark);
  }

  private applySky(): void {
    const sky = this.dark ? (this.level.sky === '#cfe6f1' ? '#141c34' : '#04060f') : this.level.sky;
    (this.scene.background as THREE.Color).set(sky);
    this.scene.fog!.color.set(sky);
  }

  /** The crane load follows the clock; it can be heard coming past. */
  private updateSwing(time: number, audible: boolean): void {
    const swing = this.replica.map.swing;
    this.level.setSwing(time);
    if (!swing) return;
    // Which half swing this is: it passes the middle at every change.
    const pass = Math.floor(time / (swing.period / 2));
    if (audible && pass !== this.swingPass) this.audio.play('whoosh', { x: swing.x, y: swing.y - swing.length, z: swing.z });
    this.swingPass = pass;
  }

  /** Siren, flashing lamp and warning text of a door about to open. */
  private updateAirlock(snap: Snapshot): void {
    const lock = snap.airlock;
    const stage = lock ? `${lock.i} ${lock.open}` : '';
    this.level.setAlarm(lock?.i ?? -1);
    if (lock && stage !== this.airlockStage) {
      this.audio.play(lock.open ? 'suck' : 'siren');
    }
    const name = lock ? this.replica.map.airlocks?.[lock.i]?.name.toUpperCase() ?? '' : '';
    this.ui.airlock = !lock ? '' : lock.open ? 'FESTHALTEN!' : `⚠ SCHLEUSE ${name} ⚠`;
    this.airlockStage = stage;
  }

  /** The last five seconds of a round tick audibly. */
  private countDown(snap: Snapshot): void {
    const second = snap.match.phase === 'playing' && !snap.match.suddenDeath ? Math.ceil(snap.match.timeLeft) : 0;
    if (second !== this.lastSecond && second > 0 && second <= 5) this.audio.play('beep');
    this.lastSecond = second;
  }

  /** Returns true when the view is first person. */
  private updateCamera(snap: Snapshot, dt: number): boolean {
    const self = snap.self;
    const replica = this.replica;
    const emoting = !!self?.alive && !self.ragdoll && replica.viewPlayer(this.myId)?.snap.e !== undefined;
    const first = !!self?.alive && !self.ragdoll && !emoting;
    const dir = viewDir(this.input.yaw, this.input.pitch);

    if (first) {
      const alpha = this.accumulator / TICK;
      const feet = replica.localPosition(alpha, dt);
      const m = replica.predicted;
      // Smooth the camera over stair steps.
      const rise = feet.y - this.lastFeetY;
      if (m.ground && this.thirdPerson === 0 && Math.abs(rise) > 0.08 && Math.abs(rise) < 0.6) this.stepOffset = clamp(this.stepOffset - rise, -0.6, 0.6);
      this.lastFeetY = feet.y;
      this.stepOffset *= Math.exp(-dt * 12);
      const eye = m.slide > 0 ? 0.78 : m.crouch ? CROUCH_EYE : STAND_EYE;
      this.eyeHeight += (eye - this.eyeHeight) * Math.min(1, dt * 14);
      this.camera.position.set(feet.x, feet.y + this.eyeHeight + this.stepOffset, feet.z);
      this.camera.rotation.set(this.input.pitch, this.input.yaw, m.slide > 0 ? 0.045 : 0, 'YXZ');
      const speed = Math.hypot(m.vx, m.vz);
      this.fovKick += (clamp((speed - 6.5) * 1.5, 0, 10) - this.fovKick) * Math.min(1, dt * 8);
      this.thirdPerson = 0;
      this.setFov(this.fovKick);
    } else {
      // Watch the own body tumble, or follow someone else.
      let focus = replica.viewPlayer(this.myId);
      if (!focus) {
        let view = replica.viewPlayer(this.spectate);
        if (!view) {
          for (const id of replica.playerIds()) {
            this.spectate = id;
            view = replica.viewPlayer(id);
            break;
          }
        }
        focus = view;
        // Long enough to see them tumble, then on to someone still standing.
        this.watchedOut = this.watching(this.spectate) ? 0 : this.watchedOut + dt;
        if (this.watchedOut > 1.5) {
          this.watchedOut = 0;
          this.cycleSpectator();
        }
      }
      this.thirdPerson = Math.min(1, this.thirdPerson + dt * 4);
      this.fovKick = 0;
      this.setFov(0);
      if (focus) {
        const ragdoll = focus.snap.f & PlayerFlag.Ragdoll;
        const target = new THREE.Vector3(focus.x, focus.y + (ragdoll ? 0.4 : 1.5), focus.z);
        // Posing is best seen from the front.
        const back = emoting ? { x: -Math.sin(this.input.yaw), y: 0.2, z: -Math.cos(this.input.yaw) } : { x: -dir.x, y: -dir.y + 0.25, z: -dir.z };
        const length = Math.hypot(back.x, back.y, back.z);
        const unit = { x: back.x / length, y: back.y / length, z: back.z / length };
        const wall = replica.world.raycast(target, unit, 3.8, true);
        const distance = Math.max(0.2, wall ? wall.t - 0.25 : 3.8);
        const wanted = target.clone().add(new THREE.Vector3(unit.x, unit.y, unit.z).multiplyScalar(distance));
        if (distance < 1.6) {
          // Cornered: look down from above instead of ending up inside the body.
          const up = replica.world.raycast(wanted, { x: 0, y: 1, z: 0 }, 1.6 - distance, true);
          wanted.y += up ? Math.max(0, up.t - 0.2) : 1.6 - distance;
        }
        this.camera.position.lerp(wanted, Math.min(1, dt * 12));
        this.camera.lookAt(target);
      } else if (self) {
        // Fell out of the building: keep looking down after the departed.
        this.camera.rotation.set(Math.max(-1.2, this.camera.rotation.x - dt), this.camera.rotation.y, 0, 'YXZ');
      } else {
        this.orbitCamera();
      }
    }

    if (this.effects.trauma > 0) {
      const t = this.effects.trauma ** 2;
      this.camera.rotateZ((Math.random() - 0.5) * 0.09 * t);
      this.camera.rotateX((Math.random() - 0.5) * 0.06 * t);
      this.camera.rotateY((Math.random() - 0.5) * 0.06 * t);
    }
    this.camera.updateMatrixWorld();
    this.audio.setListener(this.camera.position, this.input.yaw);
    return first;
  }

  private updateProps(): void {
    const self = this.replica.latest?.self;
    for (const [id, model] of this.props) {
      const view = this.replica.viewProp(id);
      if (!view) continue;
      model.visible = view.p[1] > -100;
      model.position.set(...view.p);
      model.quaternion.set(...view.q);
      if (self?.alive && !self.ragdoll && self.carry === id) {
        // The own carried object follows the camera without network delay.
        const m = this.replica.predicted;
        const eye = { x: m.x, y: m.y + (m.crouch ? CROUCH_EYE : STAND_EYE), z: m.z };
        const dir = viewDir(this.input.yaw, this.input.pitch);
        const wall = this.replica.world.raycast(eye, dir, 1.6);
        const distance = wall ? Math.max(0.3, wall.t - 0.35) : 1.25;
        model.position.set(eye.x + dir.x * distance, eye.y + dir.y * distance - 0.28 - self.charge * 0.05, eye.z + dir.z * distance);
        model.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.input.yaw);
      }
    }
  }

  private removeItem(id: number): void {
    const entry = this.items.get(id);
    if (!entry) return;
    disposeTree(entry.model);
    if (entry.line) {
      entry.line.geometry.dispose();
      (entry.line.material as THREE.Material).dispose();
      entry.line.removeFromParent();
    }
    this.items.delete(id);
  }

  private updateItems(snap: Snapshot): void {
    const offset = clamp(this.replica.renderTime - snap.time, -0.1, 0.05);
    const seen = new Set<number>();
    for (const item of snap.items) {
      seen.add(item.id);
      let entry = this.items.get(item.id);
      // A landed glue blob becomes a patch and needs another model.
      if (entry && entry.kind !== item.k) {
        this.removeItem(item.id);
        entry = undefined;
      }
      if (!entry) {
        entry = { model: itemModel(item.k), kind: item.k };
        this.scene.add(entry.model);
        this.items.set(item.id, entry);
      }
      this.placeItem(item, entry, offset);
    }
    for (const id of [...this.items.keys()]) if (!seen.has(id)) this.removeItem(id);
  }

  private placeItem(item: ItemSnap, entry: { model: THREE.Group; line?: THREE.Line }, offset: number): void {
    const model = entry.model;
    model.position.set(item.p[0] + item.v[0] * offset, item.p[1] + item.v[1] * offset, item.p[2] + item.v[2] * offset);
    const speed = Math.hypot(...item.v);
    if (item.k === 'stamp' && speed > 0.1) {
      model.lookAt(model.position.x - item.v[0], model.position.y - item.v[1], model.position.z - item.v[2]);
      model.rotateZ(this.time * 12);
    } else if (item.k === 'fist' && speed > 0.1) {
      model.lookAt(model.position.x - item.v[0], model.position.y - item.v[1], model.position.z - item.v[2]);
    } else if (item.k === 'chicken' && speed > 0.1) {
      model.lookAt(model.position.x - item.v[0], model.position.y - item.v[1], model.position.z - item.v[2]);
      model.rotateZ(Math.sin(this.time * 18 + item.id) * 0.35);
    } else if (item.k === 'cake') {
      model.rotation.set(this.time * 5, item.id, this.time * 3);
    } else if (item.k === 'banana') {
      if (speed > 0.5) model.rotation.y += 0.25;
    } else if (item.k === 'pad') {
      model.getObjectByName('top')!.position.y = 0.06 + Math.abs(Math.sin(this.time * 3)) * 0.025;
    } else if (item.k === 'puddle') {
      const s = 1 + Math.sin(this.time * 2 + item.id) * 0.03;
      model.scale.set(s, 1, s);
    } else if (item.k === 'plunger') {
      const owner = item.owner === this.myId && this.replica.latest?.self?.alive && !this.replica.latest.self.ragdoll
        ? this.camera.localToWorld(new THREE.Vector3(0.22, -0.2, -0.7))
        : this.characters.get(item.owner)?.model.chest.clone();
      if (speed > 0.1) model.lookAt(model.position.x - item.v[0], model.position.y - item.v[1], model.position.z - item.v[2]);
      else if (owner) model.lookAt(owner);
      if (!entry.line) {
        entry.line = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#22252c' }));
        entry.line.frustumCulled = false;
        this.scene.add(entry.line);
      }
      entry.line.visible = !!owner;
      if (owner) entry.line.geometry.setFromPoints([owner, model.position]);
    }
  }

  private updateCharacters(snap: Snapshot, dt: number, firstPerson: boolean): void {
    const seen = new Set<number>();
    for (const s of snap.players) {
      const view = this.replica.viewPlayer(s.id);
      const info = this.ui.player(s.id);
      if (!view || !info) continue;
      seen.add(s.id);
      let entry = this.characters.get(s.id);
      // Rebuilt when the looks change.
      const key = `${info.figure} ${info.color} ${info.team} ${info.name}`;
      if (entry && entry.key !== key) {
        entry.model.dispose();
        entry = undefined;
      }
      if (!entry) {
        entry = { model: new Character(info.color, info.name, info.figure, info.team < 0 ? undefined : TEAMS[info.team as 0 | 1].tag), key };
        this.scene.add(entry.model.root);
        this.characters.set(s.id, entry);
      }
      const own = s.id === this.myId;
      const f = view.snap.f;
      const pose: CharacterPose = {
        x: view.x, y: view.y, z: view.z, vx: view.vx, vy: view.vy, vz: view.vz,
        yaw: own ? this.input.yaw : view.yaw,
        pitch: own ? this.input.pitch : view.pitch,
        crouch: !!(f & PlayerFlag.Crouch), slide: !!(f & PlayerFlag.Slide), ground: !!(f & PlayerFlag.Ground),
        ragdoll: !!(f & PlayerFlag.Ragdoll), quaternion: view.q, gadget: view.snap.g as GadgetId,
        carrying: view.snap.carry > 0, firing: !!(f & PlayerFlag.Firing),
        immune: !!(f & PlayerFlag.Immune), protected: !!(f & PlayerFlag.Protected), effect: view.snap.fx,
        cheer: (snap.match.phase === 'roundEnd' || snap.match.phase === 'matchEnd') && snap.match.winners.includes(s.id),
        emote: view.snap.e, bigHead: snap.match.event === 'bigheads',
      };
      entry.model.update(pose, dt, this.time, this.replica.world);
      // Laughing at somebody is only fun if they can read it.
      const laugh = pose.emote === 2 ? Math.floor(this.time / 0.65) : 0;
      if (laugh && laugh !== entry.laugh) this.effects.word('HAHA!', { x: view.x + (laugh % 2 ? 0.45 : -0.45), y: view.y + 2.1, z: view.z }, '#ff7ac6', 0.8);
      entry.laugh = laugh;
      // Right in front of the camera a name tag would fill the screen.
      const eye = this.camera.position;
      entry.model.setNameVisible(!own && Math.hypot(view.x - eye.x, view.y + 1 - eye.y, view.z - eye.z) > 2.6);
      entry.model.root.visible = !(own && firstPerson);
      this.playerFeedback(s.id, view.snap.f, view.snap.g, pose, own && firstPerson);
    }
    for (const [id, entry] of this.characters) {
      if (!seen.has(id)) {
        entry.model.dispose();
        this.characters.delete(id);
      }
    }
  }

  /** The golden mug stands on the floor or floats above whoever carries it. */
  private updateMug(snap: Snapshot, firstPerson: boolean): void {
    const mug = (this.ui.mug = snap.mug);
    // The own mug would only block the view.
    this.mug.visible = !!mug && !(mug.carrier === this.myId && firstPerson);
    if (!mug) return;
    const holder = mug.carrier ? this.replica.viewPlayer(mug.carrier) : null;
    if (holder) this.mug.position.set(holder.x, holder.y + 2.65, holder.z);
    else this.mug.position.set(mug.p[0], mug.p[1] + 0.55 + Math.sin(this.time * 2.5) * 0.08, mug.p[2]);
    this.mug.getObjectByName('cup')!.rotation.y = this.time * 1.8;
    const beam = this.mug.getObjectByName('beam')!;
    beam.position.y = holder ? 2.9 : 2.5;
  }

  /** The golden chair and the circle around it. */
  private updateZone(snap: Snapshot): void {
    const zone = (this.ui.zone = snap.zone);
    this.zone.visible = !!zone;
    if (!zone) return;
    this.zone.position.set(...zone.p);
    const color = zone.contested ? '#ff4d5e' : zone.holder === this.myId ? '#5fdd6a' : zone.holder ? '#35c4ff' : '#ffe27a';
    for (const name of ['rim', 'wall', 'beam']) {
      const mesh = this.zone.getObjectByName(name) as THREE.Mesh;
      (mesh.material as THREE.MeshBasicMaterial).color.set(color);
      if (name !== 'beam') mesh.scale.set(zone.radius, name === 'rim' ? zone.radius : 1, name === 'rim' ? 1 : zone.radius);
    }
    this.zone.getObjectByName('seat')!.rotation.y = this.time * 1.2;
  }

  /** The bomb floats over its holder and ticks faster towards the end. */
  private updateBomb(snap: Snapshot, dt: number, firstPerson: boolean): void {
    const bomb = (this.ui.bomb = snap.bomb);
    const holder = bomb?.holder ? this.replica.viewPlayer(bomb.holder) : null;
    const own = bomb?.holder === this.myId;
    this.bomb.visible = !!holder && !(own && firstPerson);
    if (!bomb || !bomb.holder || snap.match.phase !== 'playing') {
      this.bombTick = 0;
      return;
    }
    const fuse = this.replica.balance.deadline.fuse;
    const urgency = 1 - clamp(bomb.left / fuse, 0, 1);
    if (holder) {
      this.bomb.position.set(holder.x, holder.y + 2.55, holder.z);
      this.bomb.scale.setScalar(1 + Math.abs(Math.sin(this.time * (4 + urgency * 14))) * (0.12 + urgency * 0.25));
      this.bomb.rotation.y = this.time * 2;
      this.bomb.getObjectByName('spark')!.scale.setScalar(0.6 + Math.random());
    }
    this.bombTick -= dt;
    if (this.bombTick <= 0) {
      this.bombTick = Math.max(0.12, (bomb.left / fuse) * 0.9);
      this.audio.play('fuse', own || !holder ? undefined : { x: holder.x, y: holder.y + 2, z: holder.z }, own ? 1.4 : 1);
    }
  }

  /** Points at whatever matters in modes with an objective, also off screen. */
  private updateMarker(snap: Snapshot): void {
    let at: { x: number; y: number; z: number } | null = null;
    let icon = '';
    const carried = (id: number, height: number) => {
      const view = this.replica.viewPlayer(id);
      return view ? { x: view.x, y: view.y + height, z: view.z } : null;
    };
    if (snap.mug && snap.mug.carrier !== this.myId) {
      at = snap.mug.carrier ? carried(snap.mug.carrier, 2.6) : { x: snap.mug.p[0], y: snap.mug.p[1] + 1, z: snap.mug.p[2] };
      icon = '☕';
    } else if (snap.zone && snap.zone.holder !== this.myId) {
      at = { x: snap.zone.p[0], y: snap.zone.p[1] + 1.6, z: snap.zone.p[2] };
      icon = '🪑';
    } else if (snap.bomb?.holder && snap.bomb.holder !== this.myId) {
      at = carried(snap.bomb.holder, 2.8);
      icon = '💣';
    } else if (snap.ball) {
      const view = this.replica.viewProp(snap.ball);
      if (view) at = { x: view.p[0], y: view.p[1] + 1.4, z: view.p[2] };
      icon = '⚽';
    }
    if (!at || snap.match.phase !== 'playing') {
      this.ui.marker(null);
      return;
    }
    const point = new THREE.Vector3(at.x, at.y, at.z);
    const distance = this.camera.position.distanceTo(point);
    // Camera space: -Z is ahead.
    const local = point.clone().applyMatrix4(this.camera.matrixWorldInverse);
    const screen = point.project(this.camera);
    let x = screen.x;
    let y = screen.y;
    if (local.z > 0 || Math.abs(x) > 0.9 || Math.abs(y) > 0.8) {
      // Off screen: slide it along the edge towards the right side.
      const angle = Math.atan2(local.y, local.x);
      const stretch = 1 / Math.max(Math.abs(Math.cos(angle)) / 0.9, Math.abs(Math.sin(angle)) / 0.72);
      x = Math.cos(angle) * stretch;
      y = Math.sin(angle) * stretch;
    }
    this.ui.marker({ x: (x + 1) / 2, y: (1 - y) / 2, icon, distance: Math.round(distance) });
  }

  /** Continuous effects derived from player state: blower wind and taser wind-up. */
  private playerFeedback(id: number, flags: number, gadget: GadgetId, pose: CharacterPose, ownView: boolean): void {
    const before = this.lastFlags.get(id) ?? 0;
    this.lastFlags.set(id, flags);
    if (!(flags & PlayerFlag.Firing)) return;
    const position = ownView ? undefined : { x: pose.x, y: pose.y + 1.2, z: pose.z };
    if (gadget === 'taser' && !(before & PlayerFlag.Firing)) this.audio.play('charge', position);
    if (gadget !== 'blower') return;
    this.audio.blower(id, position);
    const dir = viewDir(pose.yaw, pose.pitch);
    const muzzle = ownView
      ? this.camera.localToWorld(new THREE.Vector3(0.2, -0.22, -0.9))
      : new THREE.Vector3(pose.x + dir.x * 0.8, pose.y + 1.2 + dir.y * 0.8, pose.z + dir.z * 0.8);
    if (Math.random() < 0.7) {
      this.effects.burst(muzzle, { count: 1, colors: ['#ffffff', '#dff6e8'], speed: 17, size: 0.025, life: 0.4, gravity: 0, drag: 1.6, grow: 2, dir, spread: 0.28, soft: true });
    }
  }
}
