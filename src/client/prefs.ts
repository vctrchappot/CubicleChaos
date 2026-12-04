import type { FigureId } from '../shared/content.ts';
import type { Loadout } from '../shared/protocol.ts';

/* Per-browser conveniences. Storage may be unavailable, so every access is guarded. */

export interface Prefs {
  name: string;
  loadout: Loadout;
  /** Unset until chosen once; the server then hands one out. */
  figure?: FigureId;
  sensitivity: number;
  fov: number;
  volume: number;
  music: number;
  shadows: boolean;
  /** Spoken announcements. */
  voice: boolean;
}

const KEY = 'cubicle-chaos:prefs';
const TOKEN = 'cubicle-chaos:token';

const defaults: Prefs = { name: '', loadout: ['boxer', 'taser'], sensitivity: 1, fov: 100, volume: 0.6, music: 0.5, shadows: true, voice: true };

export function loadPrefs(): Prefs {
  try {
    return { ...defaults, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Prefs>) };
  } catch {
    return { ...defaults };
  }
}

export function savePrefs(prefs: Prefs): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    // Not persisting preferences is fine.
  }
}

/** The tab keeps its own seat; a reopened browser falls back to the last one. */
export function loadToken(): string {
  try {
    return sessionStorage.getItem(TOKEN) ?? localStorage.getItem(TOKEN) ?? '';
  } catch {
    return '';
  }
}

export function saveToken(token: string): void {
  try {
    sessionStorage.setItem(TOKEN, token);
    localStorage.setItem(TOKEN, token);
  } catch {
    // Reconnecting then only works while the page stays open.
  }
}

export function inSession(): boolean {
  try {
    return sessionStorage.getItem(TOKEN) !== null;
  } catch {
    return false;
  }
}

/** Only this tab lets go; the browser keeps the seat for the tab that took over. */
export function leaveTab(): void {
  try {
    sessionStorage.removeItem(TOKEN);
  } catch {
    // Nothing to clean up.
  }
}

export function leaveSession(): void {
  try {
    sessionStorage.removeItem(TOKEN);
    localStorage.removeItem(TOKEN);
  } catch {
    // Nothing to clean up.
  }
}
