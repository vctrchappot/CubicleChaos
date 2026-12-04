import { clamp } from '../shared/math.ts';
import { Button } from '../shared/movement.ts';

const KEYS: Record<string, number> = {
  KeyW: Button.Forward,
  ArrowUp: Button.Forward,
  KeyS: Button.Back,
  ArrowDown: Button.Back,
  KeyA: Button.Left,
  ArrowLeft: Button.Left,
  KeyD: Button.Right,
  ArrowRight: Button.Right,
  Space: Button.Jump,
  ShiftLeft: Button.Sprint,
  ShiftRight: Button.Sprint,
  KeyC: Button.Crouch,
  ControlLeft: Button.Crouch,
  KeyF: Button.Shove,
  KeyE: Button.Use,
};

/** Keyboard and mouse state. Short taps are latched so no tick can miss them. */
export class Input {
  yaw = 0;
  pitch = 0;
  slot = 0;
  sensitivity = 1;
  /** Mouse movement since the last frame, for view model sway. */
  swayX = 0;
  swayY = 0;
  scoreboard = false;
  onFirstLock: () => void = () => {};
  onUnlock: () => void = () => {};
  onClick: () => void = () => {};
  onEmote: (index: number) => void = () => {};
  /** Right click or F, for whoever has nobody to shove any more. */
  onShove: () => void = () => {};
  /** Enter, to start writing a chat message. */
  onChat: () => void = () => {};
  private writing = false;
  /** Number keys 1 to 3. Returns true when they were used for something else, such as a vote. */
  onNumber: (index: number) => boolean = () => false;
  enabled = false;
  private held = 0;
  private latched = 0;
  private readonly canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;

    window.addEventListener('keydown', (e) => {
      // While writing, every key belongs to the text field.
      if (!this.enabled || this.writing) return;
      if ((e.code === 'Enter' || e.code === 'NumpadEnter') && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        this.onChat();
        return;
      }
      if (e.code === 'Tab') {
        e.preventDefault();
        this.scoreboard = true;
        return;
      }
      if (/^Digit[123]$/.test(e.code) && !e.repeat && this.onNumber(Number(e.code.slice(5)) - 1)) {
        e.preventDefault();
        return;
      }
      if (!this.locked) return;
      e.preventDefault();
      if (e.repeat) return;
      if (e.code === 'KeyF') this.onShove();
      if (e.code === 'Digit1') this.slot = 0;
      else if (e.code === 'Digit2') this.slot = 1;
      else if (e.code === 'KeyQ') this.slot = 1 - this.slot;
      else if (e.code === 'Digit3' || e.code === 'Digit4' || e.code === 'Digit5') this.onEmote(Number(e.code.slice(5)) - 3);
      const bit = KEYS[e.code];
      if (bit) {
        this.held |= bit;
        this.latched |= bit;
      }
    });
    window.addEventListener('keyup', (e) => {
      if (e.code === 'Tab') this.scoreboard = false;
      const bit = KEYS[e.code];
      if (bit) this.held &= ~bit;
    });
    window.addEventListener('mousedown', (e) => {
      if (!this.enabled) return;
      if (this.writing) {
        // Clicking must neither fire nor take the cursor out of the field.
        e.preventDefault();
        return;
      }
      if (!this.locked) {
        if (e.target === canvas) this.lock();
        return;
      }
      const bit = e.button === 0 ? Button.Fire : e.button === 2 ? Button.Shove : 0;
      this.held |= bit;
      this.latched |= bit;
      if (e.button === 0) this.onClick();
      else if (e.button === 2) this.onShove();
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.held &= ~Button.Fire;
      if (e.button === 2) this.held &= ~Button.Shove;
    });
    window.addEventListener('wheel', () => {
      if (this.enabled && this.locked && !this.writing) this.slot = 1 - this.slot;
    }, { passive: true });
    window.addEventListener('mousemove', (e) => {
      if (!this.enabled || !this.locked) return;
      const s = 0.0022 * this.sensitivity;
      this.yaw -= e.movementX * s;
      this.pitch = clamp(this.pitch - e.movementY * s, -1.53, 1.53);
      this.swayX += e.movementX;
      this.swayY += e.movementY;
    });
    window.addEventListener('contextmenu', (e) => {
      if (this.enabled) e.preventDefault();
    });
    window.addEventListener('blur', () => this.clear());
    document.addEventListener('pointerlockchange', () => {
      if (this.locked) {
        this.onFirstLock();
      } else {
        this.clear();
        this.onUnlock();
      }
    });
    // Ctrl+W while crouching would otherwise close the tab without warning.
    window.addEventListener('beforeunload', (e) => {
      if (this.enabled && this.locked) e.preventDefault();
    });
  }

  get locked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  lock(): void {
    // Some browsers reject re-locking shortly after Esc; the next click works.
    void Promise.resolve(this.canvas.requestPointerLock()).catch(() => {});
  }

  unlock(): void {
    if (this.locked) document.exitPointerLock();
  }

  /** Lets go of all keys, so nobody keeps running while typing. */
  typing(on: boolean): void {
    this.writing = on;
    if (on) this.clear();
  }

  clear(): void {
    this.held = 0;
    this.latched = 0;
    this.scoreboard = false;
  }

  /** Buttons for one simulation tick. */
  take(): number {
    const buttons = this.held | this.latched;
    this.latched = 0;
    return buttons;
  }
}
