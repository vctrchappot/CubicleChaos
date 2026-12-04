import { DEFAULT_BALANCE } from '../src/shared/balance.ts';
import type { Balance } from '../src/shared/balance.ts';
import { Button, createMoveState } from '../src/shared/movement.ts';
import type { GameEvent, Loadout, MatchSettings } from '../src/shared/protocol.ts';
import { Game } from '../src/server/game/game.ts';
import type { Player } from '../src/server/game/types.ts';
import { DEFAULT_SETTINGS } from '../src/server/room.ts';

export function newGame(settings: Partial<MatchSettings> = {}, balance: Balance = DEFAULT_BALANCE, seed = 1): Game {
  // Tests aim at fixed spots, so they run on the office without round events unless they ask for more.
  return new Game(balance, { ...DEFAULT_SETTINGS, kind: 'custom', mapId: 'office', events: 'off', powerups: 'off', ...settings }, seed);
}

/** Puts the game into live play without waiting for the countdown. */
export function goLive(game: Game): void {
  game.start();
  while (game.phase === 'countdown') game.tick();
  for (const p of game.players.values()) p.protection = 0;
  game.collectSnapshot();
}

export function join(game: Game, id: number, loadout: Loadout = ['boxer', 'taser']): Player {
  return game.addPlayer(id, `Spieler ${id}`, loadout);
}

export function place(p: Player, x: number, y: number, z: number, yaw = 0, pitch = 0): void {
  p.move = createMoveState(x, y, z);
  p.move.ground = true;
  p.yaw = yaw;
  p.pitch = pitch;
  p.history.length = 0;
  p.protection = 0;
}

let seq = 0;
/** Queues one input and advances one tick. */
export function step(game: Game, inputs: [Player, number, number?][] = []): void {
  for (const [p, buttons, slot] of inputs) {
    game.queueInput(p.id, { seq: ++seq, buttons, yaw: p.yaw, pitch: p.pitch, slot: slot ?? p.slot, viewTime: game.time });
  }
  game.tick();
}

export function run(game: Game, seconds: number, each?: () => void): GameEvent[] {
  const events: GameEvent[] = [];
  for (let i = 0; i < Math.round(seconds * 60); i++) {
    each?.();
    game.tick();
    events.push(...game.collectSnapshot().events);
  }
  return events;
}

/** One press of the fire button by `p`. */
export function fire(game: Game, p: Player, slot = p.slot): void {
  step(game, [[p, Button.Fire, slot]]);
  step(game, [[p, 0, slot]]);
}
