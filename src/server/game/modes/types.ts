import type { GadgetId } from '../../../shared/content.ts';
import type { MatchSettings, ModeId } from '../../../shared/protocol.ts';
import type { Game } from '../game.ts';
import type { Player } from '../types.ts';

/** Rules of a game mode. Everything else (physics, gadgets) is shared. */
export interface GameMode {
  id: ModeId;
  /** Two sides without friendly fire. */
  teams?: boolean;
  /** A new round begins. */
  reset?(game: Game): void;
  /** Called every tick of live play. */
  update?(game: Game, dt: number): void;
  /** A player was knocked off their feet or hit hard. */
  disrupt?(game: Game, player: Player): void;
  /** Somebody else's hit or shove landed. */
  onHit?(game: Game, target: Player, attacker: Player): void;
  speedMul?(game: Game, player: Player): number;
  /** The mode deals the tool: this one instead of the player's own two. */
  arsenal?(game: Game, player: Player): GadgetId | null;
  damageMul?(game: Game): number;
  /** Whether eliminated players come back during the round. */
  respawns: boolean;
  totalRounds(settings: MatchSettings): number;
  onKnockOut(game: Game, victim: Player, killer: Player | null, ringout: boolean): void;
  /** Return the round winners (possibly none) once the round is over, otherwise null. */
  checkRoundEnd(game: Game): Player[] | null;
  isMatchOver(game: Game): boolean;
  matchWinners(game: Game): Player[];
  /** Called when the round timer runs out; return true to enter sudden death. */
  suddenDeathOnTimeout: boolean;
}
