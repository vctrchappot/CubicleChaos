import type { V3 } from '../shared/math.ts';
import { SAMPLES } from './sounds.ts';
import type { Sample, Track } from './sounds.ts';

/*
 * Cartoon effects are synthesised; recorded impacts, steps, clicks, jingles and
 * the music come from audio/. Whatever fails to load stays synthesised (or silent).
 */

type Wave = OscillatorType;

export class Audio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;
  private volume = 0.6;
  private readonly loops = new Map<number, { gain: GainNode; pan: StereoPannerNode; source: AudioBufferSourceNode; seen: boolean }>();
  private listener: V3 = { x: 0, y: 0, z: 0 };
  private yaw = 0;
  private readonly buffers = new Map<string, AudioBuffer[]>();
  /** What the footsteps sound like on the current arena. */
  floor: 'carpet' | 'wood' | 'concrete' | 'grass' = 'carpet';
  private musicVolume = 0.5;
  private wanted: Track | null = null;
  private musicLevel = 1;
  private playing: { track: Track; gain: GainNode; source: AudioBufferSourceNode; started: boolean } | null = null;
  private readonly tracks = new Map<Track, Promise<AudioBuffer | null>>();

  /** Must be called from a user gesture. */
  unlock(): void {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      const limiter = this.ctx.createDynamicsCompressor();
      this.master.connect(limiter).connect(this.ctx.destination);
      this.noise = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      for (const [name, sample] of Object.entries(SAMPLES)) {
        for (let i = 0; i < sample.n; i++) {
          void this.load(`audio/sfx/${name}-${i}.ogg`).then((buffer) => {
            if (buffer) this.buffers.set(name, [...(this.buffers.get(name) ?? []), buffer]);
          });
        }
      }
      this.updateMusic();
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  private async load(url: string): Promise<AudioBuffer | null> {
    try {
      const response = await fetch(url);
      if (!response.ok) return null;
      return await this.ctx!.decodeAudioData(await response.arrayBuffer());
    } catch {
      // A browser without Ogg support keeps the synthesised sounds.
      return null;
    }
  }

  setMusicVolume(v: number): void {
    this.musicVolume = v;
    this.updateMusic();
  }

  /** Which track should run, and how loud compared to the lobby. Cheap to call every frame. */
  music(track: Track | null, level = 1): void {
    if (track === this.wanted && level === this.musicLevel) return;
    this.wanted = track;
    this.musicLevel = level;
    this.updateMusic();
  }

  private updateMusic(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const track = this.musicVolume > 0 ? this.wanted : null;
    const volume = this.musicVolume * 0.5 * this.musicLevel;
    const old = this.playing;
    if (old && old.track === track) {
      if (old.started) old.gain.gain.setTargetAtTime(volume, ctx.currentTime, 0.4);
      return;
    }
    if (old?.started) {
      old.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.25);
      old.source.stop(ctx.currentTime + 1.2);
    }
    this.playing = null;
    if (!track) return;

    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.connect(this.master);
    const source = ctx.createBufferSource();
    source.loop = true;
    source.connect(gain);
    const next = { track, gain, source, started: false };
    this.playing = next;
    let buffer = this.tracks.get(track);
    if (!buffer) this.tracks.set(track, (buffer = this.load(`audio/music/${track}.ogg`)));
    void buffer.then((decoded) => {
      // Something else may be wanted by now.
      if (this.playing !== next || !decoded) return;
      source.buffer = decoded;
      source.start();
      next.started = true;
      gain.gain.setTargetAtTime(this.musicVolume * 0.5 * this.musicLevel, ctx.currentTime, 0.6);
    });
  }

  setVolume(v: number): void {
    this.volume = v;
    if (this.ctx) this.master.gain.value = v;
  }

  setListener(pos: V3, yaw: number): void {
    this.listener = pos;
    this.yaw = yaw;
  }

  private spatial(pos?: V3): { gain: number; pan: number } {
    if (!pos) return { gain: 1, pan: 0 };
    const dx = pos.x - this.listener.x;
    const dz = pos.z - this.listener.z;
    const d = Math.hypot(dx, pos.y - this.listener.y, dz);
    const right = dx * Math.cos(this.yaw) - dz * Math.sin(this.yaw);
    return { gain: Math.min(1, 3.5 / (3.5 + Math.max(0, d - 1.5))), pan: d > 0.5 ? Math.max(-0.85, Math.min(0.85, right / d)) : 0 };
  }

  private output(pos?: V3): AudioNode | null {
    if (!this.ctx || this.ctx.state !== 'running') return null;
    const s = this.spatial(pos);
    if (s.gain < 0.05) return null;
    const gain = this.ctx.createGain();
    gain.gain.value = s.gain;
    const pan = this.ctx.createStereoPanner();
    pan.pan.value = s.pan;
    gain.connect(pan).connect(this.master);
    return gain;
  }

  private tone(out: AudioNode, wave: Wave, from: number, to: number, duration: number, volume: number, delay = 0): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = wave;
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + duration);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.exponentialRampToValueAtTime(volume, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
    osc.connect(gain).connect(out);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  private hiss(out: AudioNode, type: BiquadFilterType, from: number, to: number, duration: number, volume: number, delay = 0): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(from, t);
    filter.frequency.exponentialRampToValueAtTime(Math.max(30, to), t + duration);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
    source.connect(filter).connect(gain).connect(out);
    source.start(t, Math.random() * 0.5);
    source.stop(t + duration + 0.02);
  }

  play(name: string, pos?: V3, power = 1): void {
    const o = this.output(pos);
    if (!o) return;
    const p = Math.min(1.6, Math.max(0.4, power));
    const jitter = 0.92 + Math.random() * 0.16;
    const key = name === 'step' ? `step-${this.floor}` : name;
    const sample = SAMPLES[key];
    const recorded = this.buffers.get(key);
    if (sample && recorded) {
      this.sample(o, recorded, sample, Math.min(1.3, p), jitter);
      if (!sample.layer) return;
    }
    switch (name) {
      case 'boxer': this.tone(o, 'square', 190, 60, 0.18, 0.25); this.tone(o, 'sine', 300, 900, 0.22, 0.18, 0.03); break;
      case 'punch': this.tone(o, 'sine', 150 * jitter, 40, 0.22, 0.8 * p); this.hiss(o, 'lowpass', 1800, 200, 0.14, 0.5 * p); this.tone(o, 'triangle', 500, 180, 0.3, 0.2, 0.05); break;
      case 'charge': this.tone(o, 'sawtooth', 200, 1500, 0.22, 0.16); break;
      case 'zap': this.hiss(o, 'highpass', 2500, 4000, 0.3, 0.4); for (let i = 0; i < 6; i++) this.tone(o, 'square', 900 + Math.random() * 900, 200, 0.05, 0.22, i * 0.04); break;
      case 'extinguisher': this.hiss(o, 'bandpass', 2600, 700, 0.5, 0.7); break;
      case 'banana': this.hiss(o, 'bandpass', 500, 1600, 0.18, 0.3); break;
      case 'pad': this.tone(o, 'sine', 200, 420, 0.12, 0.3); break;
      case 'bounce': this.tone(o, 'sine', 160 * jitter, 620, 0.28, 0.45); this.tone(o, 'triangle', 320, 1000, 0.2, 0.15, 0.04); break;
      case 'plunger': this.tone(o, 'sine', 600, 120, 0.16, 0.35); this.hiss(o, 'bandpass', 900, 2400, 0.12, 0.2); break;
      case 'gravity': this.tone(o, 'sawtooth', 90, 360, 0.25, 0.14); this.tone(o, 'sine', 180, 720, 0.25, 0.25); break;
      case 'stamp': this.tone(o, 'sine', 220, 70, 0.14, 0.5); this.hiss(o, 'lowpass', 1500, 300, 0.1, 0.35); break;
      case 'swap': this.tone(o, 'sine', 300, 1400, 0.18, 0.3); this.tone(o, 'sine', 1400, 300, 0.18, 0.3, 0.17); break;
      case 'confetti': this.hiss(o, 'lowpass', 2800, 200, 0.28, 0.9); this.tone(o, 'sine', 120, 40, 0.25, 0.8); for (let i = 0; i < 6; i++) this.tone(o, 'triangle', 900 + Math.random() * 1600, 1800, 0.07, 0.1, 0.06 + i * 0.04); break;
      case 'cake': this.hiss(o, 'bandpass', 500, 1500, 0.18, 0.35); this.tone(o, 'sine', 260, 120, 0.16, 0.35); break;
      case 'splat': this.hiss(o, 'lowpass', 2200, 120, 0.35, 0.75 * p); this.tone(o, 'sine', 160, 60, 0.2, 0.5 * p); break;
      case 'chicken': this.tone(o, 'square', 520 * jitter, 980, 0.09, 0.2); this.tone(o, 'square', 940, 430, 0.22, 0.22, 0.09); this.hiss(o, 'bandpass', 600, 1700, 0.14, 0.25); break;
      case 'cluck': this.tone(o, 'square', 760 * jitter, 520, 0.06, 0.18); this.tone(o, 'square', 880 * jitter, 600, 0.07, 0.18, 0.09); break;
      case 'squeak': this.tone(o, 'square', 900 * jitter, 2100, 0.09, 0.2); this.tone(o, 'square', 1900, 700, 0.16, 0.18, 0.09); this.tone(o, 'sine', 140, 60, 0.16, 0.5); break;
      case 'glue': this.hiss(o, 'lowpass', 900, 150, 0.25, 0.5); this.tone(o, 'sine', 180, 90, 0.2, 0.25); break;
      case 'grab': this.tone(o, 'triangle', 340, 520, 0.08, 0.2); break;
      case 'throw': case 'shove': this.hiss(o, 'bandpass', 400, 1900, 0.16, 0.45); break;
      case 'slip': this.tone(o, 'sine', 400, 1600, 0.35, 0.35); this.tone(o, 'sine', 1600, 300, 0.3, 0.25, 0.35); break;
      case 'glass': this.hiss(o, 'highpass', 4000, 2000, 0.4, 0.5); for (let i = 0; i < 7; i++) this.tone(o, 'sine', 2000 + Math.random() * 3500, 1500, 0.12, 0.12, Math.random() * 0.18); break;
      case 'bonk': this.tone(o, 'triangle', 420 * jitter, 160, 0.14, 0.55 * p); this.tone(o, 'sine', 110, 55, 0.18, 0.5 * p); break;
      case 'boom': this.hiss(o, 'lowpass', 1400, 60, 0.9, 1); this.tone(o, 'sine', 90, 30, 0.7, 0.9); break;
      case 'splash': this.hiss(o, 'lowpass', 3000, 300, 0.5, 0.45); break;
      case 'deflect': this.tone(o, 'triangle', 1400, 900, 0.12, 0.2); break;
      case 'coffee': this.tone(o, 'sine', 660, 660, 0.1, 0.2); this.tone(o, 'sine', 990, 990, 0.18, 0.2, 0.09); break;
      case 'box': this.tone(o, 'square', 392, 784, 0.12, 0.18); this.hiss(o, 'bandpass', 1200, 3000, 0.15, 0.2); break;
      case 'tick': this.tone(o, 'square', 1000 * jitter, 900, 0.035, 0.08); break;
      case 'win': for (const [i, f] of [523, 659, 784, 1047].entries()) this.tone(o, 'square', f, f, 0.14, 0.16, i * 0.07); break;
      case 'lose': for (const [i, f] of [330, 277, 220].entries()) this.tone(o, 'sawtooth', f, f * 0.92, 0.22, 0.18, i * 0.16); break;
      case 'jump': this.tone(o, 'sine', 240, 380, 0.09, 0.08); break;
      case 'land': this.hiss(o, 'lowpass', 600, 100, 0.12, 0.3 * p); break;
      case 'step': this.hiss(o, 'lowpass', 500 * jitter, 120, 0.07, 0.14); break;
      case 'slide': this.hiss(o, 'bandpass', 900, 300, 0.55, 0.25); break;
      case 'hitmarker': this.tone(o, 'square', 1300, 1100, 0.05, 0.12); break;
      case 'hurt': this.tone(o, 'sawtooth', 220, 110, 0.18, 0.2); break;
      case 'ko': this.tone(o, 'square', 523, 523, 0.1, 0.18); this.tone(o, 'square', 659, 659, 0.1, 0.18, 0.09); this.tone(o, 'square', 1047, 1047, 0.22, 0.18, 0.18); break;
      case 'koed': this.tone(o, 'sawtooth', 330, 300, 0.22, 0.2); this.tone(o, 'sawtooth', 262, 160, 0.55, 0.22, 0.24); break;
      case 'spawn': this.tone(o, 'sine', 300, 900, 0.25, 0.15); break;
      case 'uihover': this.tone(o, 'sine', 720 * jitter, 880 * jitter, 0.04, 0.05); break;
      case 'uiclick': this.tone(o, 'sine', 320 * jitter, 760 * jitter, 0.09, 0.2); this.tone(o, 'triangle', 1500, 900, 0.04, 0.06); break;
      case 'join': this.tone(o, 'triangle', 523, 523, 0.1, 0.2); this.tone(o, 'triangle', 784, 880, 0.18, 0.2, 0.09); break;
      case 'announce': for (const [i, f] of [392, 587, 784].entries()) this.tone(o, 'sawtooth', f, f * 1.02, 0.2, 0.13 * p, i * 0.06); this.hiss(o, 'highpass', 5000, 8000, 0.3, 0.12 * p); break;
      case 'whoosh': this.hiss(o, 'bandpass', 220, 900, 0.7, 0.5 * p); this.tone(o, 'sine', 80, 55, 0.6, 0.18 * p); break;
      case 'goal': for (let i = 0; i < 3; i++) { this.tone(o, 'sawtooth', 330, 330, 0.22, 0.2, i * 0.26); this.tone(o, 'square', 247, 247, 0.22, 0.14, i * 0.26); } break;
      case 'poof': this.hiss(o, 'lowpass', 2400, 300, 0.3, 0.35); this.tone(o, 'sine', 700, 200, 0.35, 0.2); break;
      case 'siren': for (let i = 0; i < 4; i++) this.tone(o, 'sawtooth', 520, 880, 0.34, 0.16 * p, i * 0.36); break;
      case 'suck': this.hiss(o, 'bandpass', 300, 1800, 3.4, 0.5 * p); this.tone(o, 'sine', 70, 45, 3.2, 0.22 * p); break;
      case 'door': this.tone(o, 'square', 110, 60, 0.18, 0.3 * p); this.hiss(o, 'lowpass', 1600, 200, 0.35, 0.4 * p); break;
      case 'fuse': this.tone(o, 'square', 1500, 1300, 0.04, 0.16 * p); break;
      case 'zone': this.tone(o, 'triangle', 440, 660, 0.14, 0.2); this.tone(o, 'triangle', 660, 880, 0.2, 0.2, 0.12); break;
      case 'beep': this.tone(o, 'sine', 600, 600, 0.12, 0.3); break;
      case 'go': this.tone(o, 'sine', 1200, 1200, 0.35, 0.35); break;
      case 'roundend': for (const [i, f] of [392, 523, 659, 784].entries()) this.tone(o, 'triangle', f, f, 0.3, 0.25, i * 0.11); break;
      case 'alarm': for (let i = 0; i < 4; i++) { this.tone(o, 'square', 880, 880, 0.18, 0.18, i * 0.4); this.tone(o, 'square', 660, 660, 0.18, 0.18, i * 0.4 + 0.2); } break;
      case 'clang': this.tone(o, 'triangle', 220, 180, 0.8, 0.5); this.hiss(o, 'lowpass', 1400, 80, 0.5, 0.6); break;
      case 'champion': for (const [i, f] of [523, 523, 659, 784, 1047].entries()) this.tone(o, 'square', f, f, 0.22, 0.16, i * 0.14); break;
    }
  }

  private sample(out: AudioNode, buffers: AudioBuffer[], sample: Sample, power: number, jitter: number): void {
    const ctx = this.ctx!;
    const source = ctx.createBufferSource();
    source.buffer = buffers[Math.floor(Math.random() * buffers.length)]!;
    if (!sample.tuned) source.playbackRate.value = jitter;
    const gain = ctx.createGain();
    gain.gain.value = sample.gain * power;
    source.connect(gain).connect(out);
    source.start();
  }

  /** The announcer. Only voices that run on this device, so no names leave it. */
  say(text: string): void {
    if (!this.volume || !('speechSynthesis' in window)) return;
    const voices = speechSynthesis.getVoices().filter((v) => v.localService && v.lang.startsWith('de'));
    const voice = voices.find((v) => v.lang === 'de-CH') ?? voices[0];
    if (!voice) return;
    const line = new SpeechSynthesisUtterance(text);
    line.voice = voice;
    line.lang = voice.lang;
    line.volume = Math.min(1, this.volume * 1.4);
    line.rate = 1.15;
    line.pitch = 1.1;
    // Old news is not worth queueing.
    speechSynthesis.cancel();
    speechSynthesis.speak(line);
  }

  /** Continuous leaf blower noise per player; call every frame while active. */
  blower(id: number, pos: V3 | undefined): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    let loop = this.loops.get(id);
    if (!loop) {
      const source = this.ctx.createBufferSource();
      source.buffer = this.noise;
      source.loop = true;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 700;
      filter.Q.value = 0.7;
      const gain = this.ctx.createGain();
      gain.gain.value = 0;
      const pan = this.ctx.createStereoPanner();
      source.connect(filter).connect(gain).connect(pan).connect(this.master);
      source.start();
      loop = { gain, pan, source, seen: true };
      this.loops.set(id, loop);
    }
    const s = this.spatial(pos);
    loop.seen = true;
    loop.gain.gain.setTargetAtTime(s.gain * 0.5, this.ctx.currentTime, 0.04);
    loop.pan.pan.value = s.pan;
  }

  /** Stops loops that were not refreshed since the last call. */
  endFrame(): void {
    for (const [id, loop] of this.loops) {
      if (!loop.seen) {
        loop.gain.gain.setTargetAtTime(0, this.ctx!.currentTime, 0.05);
        loop.source.stop(this.ctx!.currentTime + 0.25);
        this.loops.delete(id);
      } else {
        loop.seen = false;
      }
    }
  }
}
