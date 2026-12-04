import type { Player } from '../types.ts';
import { FFA_POINTS } from './ffa.ts';
import type { GameMode } from './types.ts';

/** Which side is ahead, or -1 for a tie. */
const leader = (a: number, b: number): -1 | 0 | 1 => (a === b ? -1 : a > b ? 0 : 1);

/** Abteilungskampf: free-for-all scoring, but added up per side. */
export const teams: GameMode = {
  id: 'teams',
  teams: true,
  respawns: true,
  suddenDeathOnTimeout: false,
  totalRounds: (settings) => settings.rounds,
  onKnockOut(game, victim, killer, ringout) {
    // Somebody who flies out on their own costs their side a point.
    const player = killer ?? victim;
    const points = killer ? (ringout ? FFA_POINTS.ringOut : FFA_POINTS.knockOut) : FFA_POINTS.selfOut;
    player.stats.score += points;
    player.stats.roundScore += points;
    if (player.team < 0) return;
    game.teamScore[player.team as 0 | 1] += points;
    game.teamTotal[player.team as 0 | 1] += points;
  },
  checkRoundEnd(game) {
    if (game.timeLeft > 0) return null;
    const side = leader(...game.teamScore);
    if (side < 0) return [];
    game.teamWins[side as 0 | 1]++;
    const winners = [...game.players.values()].filter((p: Player) => p.team === side);
    for (const p of winners) p.stats.wins++;
    return winners;
  },
  isMatchOver: (game) => game.round >= game.settings.rounds,
  matchWinners(game) {
    // Rounds count first, points break the tie.
    let side = leader(...game.teamWins);
    if (side < 0) side = leader(...game.teamTotal);
    return side < 0 ? [] : [...game.players.values()].filter((p) => p.team === side);
  },
};
