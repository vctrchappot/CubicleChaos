import { Audio } from './audio.ts';
import { Chat } from './chat.ts';
import { Input } from './input.ts';
import { Net } from './net.ts';
import { loadModels } from './render/assets.ts';
import { inSession, leaveSession, leaveTab, loadPrefs, savePrefs } from './prefs.ts';
import { Session } from './session.ts';
import { Ui } from './ui.ts';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const prefs = loadPrefs();
const input = new Input(canvas);
const audio = new Audio();
input.sensitivity = prefs.sensitivity;
audio.setVolume(prefs.volume);
audio.setMusicVolume(prefs.music);
audio.music('lobby');

let net: Net | null = null;
const chat = new Chat(input, (text) => net?.send({ t: 'chat', text }));
input.onChat = () => chat.open();
let session: Session | null = null;
/** Players seen in the lobby, to greet newcomers with a sound. */
let crowd = 0;

const ui = new Ui(
  {
    join(name) {
      prefs.name = name;
      savePrefs(prefs);
      audio.unlock();
      connect();
    },
    settings: (settings) => net?.send({ t: 'settings', settings }),
    start: () => {
      audio.unlock();
      net?.send({ t: 'start' });
      // Grab the mouse right away so the host is in the game when it starts.
      input.lock();
    },
    abort: () => net?.send({ t: 'abort' }),
    kick: (id) => net?.send({ t: 'kick', id }),
    kill: (id) => net?.send({ t: 'kill', id }),
    ban: (id) => net?.send({ t: 'ban', id }),
    unban: (ban) => net?.send({ t: 'unban', ban }),
    loadout(loadout) {
      prefs.loadout = loadout;
      savePrefs(prefs);
      net?.send({ t: 'loadout', loadout });
    },
    team: (team) => net?.send({ t: 'team', team }),
    figure(figure) {
      prefs.figure = figure;
      savePrefs(prefs);
      net?.send({ t: 'figure', figure });
    },
    vote: (option) => session?.vote(option),
    resume: () => {
      ui.menu(false);
      input.lock();
    },
    leave() {
      leaveSession();
      net?.close();
      location.reload();
    },
  },
  prefs.name,
  prefs.loadout,
);

function connect(): void {
  if (net) return;
  ui.joinError('');
  net = new Net(
    {
      message(msg) {
        if (msg.t === 'error') {
          ui.joinError(msg.message);
          if (msg.fatal) {
            if (msg.replaced) leaveTab();
            else leaveSession();
            net = null;
            session?.reset();
            input.enabled = false;
            input.unlock();
            ui.connection(true);
            chat.clear();
            ui.screen('join');
          }
          return;
        }
        // The server repeats what was said after every (re)connect.
        if (msg.t === 'welcome') chat.clear();
        if (msg.t === 'chat') {
          chat.add(msg);
          if (!msg.old) audio.play('tick');
          return;
        }
        session?.handle(msg);
        if (msg.t === 'lobby') {
          if (msg.phase === 'lobby' && crowd && msg.players.length > crowd) audio.play('join');
          crowd = msg.players.length;
        }
      },
      status: (connected) => ui.connection(connected),
    },
    () => ({ name: prefs.name, loadout: prefs.loadout, figure: prefs.figure }),
  );
}

async function boot(): Promise<void> {
  // Text drawn into 3D textures needs the font to be ready.
  await Promise.race([
    Promise.all([document.fonts.load("400 32px 'Lilita One'"), document.fonts.load('900 32px Nunito')]),
    new Promise((resolve) => setTimeout(resolve, 1500)),
  ]).catch(() => {});

  try {
    await loadModels();
  } catch (error) {
    ui.joinError('Die Spieldaten konnten nicht geladen werden. Bitte die Seite neu laden.');
    ui.screen('join');
    console.error(error);
    return;
  }

  try {
    session = new Session(canvas, prefs, input, audio, ui, () => net);
  } catch (error) {
    ui.joinError('Dein Browser unterstützt WebGL nicht (oder die Grafikbeschleunigung ist deaktiviert).');
    ui.screen('join');
    console.error(error);
    return;
  }
  ui.assetsReady();
  bindSettings();
  // A reload during a session returns straight to the seat.
  if (inSession() && prefs.name) connect();
}

function bindSettings(): void {
  const slider = (id: 'sensitivity' | 'fov' | 'volume' | 'music', format: (v: number) => string, apply: (v: number) => void) => {
    const node = document.getElementById(id) as HTMLInputElement;
    const output = node.parentElement!.querySelector('output')!;
    node.value = String(prefs[id]);
    output.textContent = format(prefs[id]);
    node.addEventListener('input', () => {
      prefs[id] = Number(node.value);
      output.textContent = format(prefs[id]);
      apply(prefs[id]);
      savePrefs(prefs);
    });
  };
  slider('sensitivity', (v) => v.toFixed(2), (v) => (input.sensitivity = v));
  slider('fov', (v) => `${v}°`, () => {});
  slider('volume', (v) => `${Math.round(v * 100)}%`, (v) => audio.setVolume(v));
  const percent = (v: number) => (v ? `${Math.round(v * 100)}%` : 'aus');
  const toggle = document.getElementById('music-toggle') as HTMLButtonElement;
  const music = (v: number) => {
    audio.setMusicVolume(v);
    toggle.textContent = v ? '🎵' : '🔇';
    toggle.setAttribute('aria-pressed', String(v > 0));
  };
  slider('music', percent, music);
  music(prefs.music);
  // The lobby has no menu, so one button there switches the music off and on.
  let before = prefs.music || 0.5;
  toggle.addEventListener('click', () => {
    if (prefs.music) before = prefs.music;
    prefs.music = prefs.music ? 0 : before;
    const node = document.getElementById('music') as HTMLInputElement;
    node.value = String(prefs.music);
    node.parentElement!.querySelector('output')!.textContent = percent(prefs.music);
    music(prefs.music);
    savePrefs(prefs);
  });
  const voice = document.getElementById('voice') as HTMLInputElement;
  voice.checked = prefs.voice;
  voice.addEventListener('change', () => {
    prefs.voice = voice.checked;
    savePrefs(prefs);
  });
  const shadows = document.getElementById('shadows') as HTMLInputElement;
  shadows.checked = prefs.shadows;
  shadows.addEventListener('change', () => {
    prefs.shadows = shadows.checked;
    savePrefs(prefs);
    session?.setShadows(prefs.shadows);
  });
}

window.addEventListener('pointerdown', () => audio.unlock());
// Every button in the menus clicks and ticks.
const button = (target: EventTarget | null) => (target instanceof Element ? target.closest<HTMLButtonElement>('button:not(:disabled)') : null);
document.addEventListener('click', (e) => button(e.target) && audio.play('uiclick'), true);
document.addEventListener('pointerover', (e) => {
  const entered = button(e.target);
  if (entered && !entered.contains(e.relatedTarget as Node | null)) audio.play('uihover');
});
void boot();
