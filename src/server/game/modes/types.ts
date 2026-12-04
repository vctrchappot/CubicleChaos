import type { MatchSettings, ModeId } from '../../../shared/protocol.ts';
import type { Game } from '../game.ts';
import type { Player } from '../types.ts';

/** Rules of a game mode. Everything else (physics, gadgets) is shared. */
export interface GameMode {
  id: ModeId;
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
