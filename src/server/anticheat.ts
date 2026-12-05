import { Button } from '../shared/movement.ts';
import type { InputCmd } from '../shared/protocol.ts';

/*
 * Anti-cheat. The server works out movement, hits, cooldowns and speed itself, so a
 * modified client can only lie about what it sends. Everything checked here is
 * something the real game never does. Nothing is guessed from how well somebody
 * plays, which keeps good players and bad Wi-Fi out of trouble.
 */

const ALL_BUTTONS = Object.values(Button).reduce<number>((all, bit) => all | bit, 0);
/** The client stops at 1.53 rad. */
const MAX_PITCH = 1.56;

/** Impossible messages before somebody is removed; one is forgiven every few seconds. */
const STRIKES = 10;
const FORGIVEN_AFTER = 5;
/** The client sends 60 inputs a second; a quarter more over a whole window is too fast. */
const WINDOW = 10;
const WINDOW_INPUTS = 60 * WINDOW * 1.25;
/** One window can be full of inputs that a stalled connection delivers at once. */
const FAST_WINDOWS = 2;
/** Figure, team and tool changes in one second; no hand clicks that fast. */
const CHANGES = 20;
const FLOODS = 3;
const FLOOD_MEMORY = 30;

/** Mashing faster than this does not shorten a ragdoll any further. */
export const WRIGGLE_GAP = 0.099;
/** How far one shot may reach beyond the player's usual delay. */
const VIEW_JITTER = 0.06;

/** Whether the real client could have sent this input. */
export function honestInput(c: unknown): c is InputCmd {
  if (!c || typeof c !== 'object') return false;
  const { seq, buttons, yaw, pitch, slot, viewTime } = c as Record<string, unknown>;
  return Number.isInteger(seq) && (seq as number) >= 0
    && Number.isInteger(buttons) && ((buttons as number) & ALL_BUTTONS) === buttons
    && Number.isFinite(yaw) && Number.isFinite(viewTime)
    && Number.isFinite(pitch) && Math.abs(pitch as number) <= MAX_PITCH
    && (slot === 0 || slot === 1);
}

/**
 * Lag compensation rewinds targets to the moment the shooter claims to have seen.
 * A real delay changes slowly, so reaching far back for a single shot does not work.
 * Returns the delay that is believed, and keeps track of the usual one.
 */
export function believedDelay(shooter: { viewLag: number }, claimed: number): number {
  shooter.viewLag += Math.max(-0.01, Math.min(0.002, claimed - shooter.viewLag));
  return Math.min(claimed, shooter.viewLag + VIEW_JITTER);
}

/** Keeps the score of one connected player. Each check returns why they have to go, or null. */
export class Guard {
  private strikes = 0;
  private lastStrike = 0;
  private windowStart = -Infinity;
  private inputs = 0;
  private fastWindows = 0;
  private floods: number[] = [];
  private changes: number[] = [];

  /** A message the real client never sends. */
  strike(now: number): string | null {
    this.strikes = Math.max(0, this.strikes - (now - this.lastStrike) / FORGIVEN_AFTER) + 1;
    this.lastStrike = now;
    // A little of the previous strikes is already forgiven by the time the last one arrives.
    return this.strikes > STRIKES - 1 ? 'manipulierte Daten' : null;
  }

  /** Counts inputs. The simulation ignores the surplus anyway; this names the culprit. */
  input(now: number): string | null {
    if (now - this.windowStart >= WINDOW) {
      this.fastWindows = this.inputs > WINDOW_INPUTS ? this.fastWindows + 1 : 0;
      this.windowStart = now;
      this.inputs = 0;
    }
    this.inputs++;
    return this.fastWindows >= FAST_WINDOWS ? 'viel zu viele Eingaben (Speedhack)' : null;
  }

  /** A change in the lobby. `undefined` if it is fine, otherwise it is dropped and counts as a strike. */
  change(now: number): string | null | undefined {
    this.changes = this.changes.filter((t) => now - t < 1);
    if (this.changes.length >= CHANGES) return this.strike(now);
    this.changes.push(now);
    return undefined;
  }

  /** The connection went over its message limit for one second. */
  flood(now: number): string | null {
    this.floods = [...this.floods.filter((t) => now - t < FLOOD_MEMORY), now];
    return this.floods.length >= FLOODS ? 'Nachrichtenflut' : null;
  }
}
