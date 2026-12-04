import type { Player } from '../types.ts';
import type { GameMode } from './types.ts';

export const FFA_POINTS = { knockOut: 1, ringOut: 2, selfOut: -1 };

export const best = (players: Player[], value: (p: Player) => number): Player[] => {
  if (players.length === 0) return [];
  const top = Math.max(...players.map(value));
  return players.filter((p) => value(p) === top);
};

/** Free for All: points for knock-outs over a fixed number of timed rounds. */
export const ffa: GameMode = {
  id: 'ffa',
  respawns: true,
  suddenDeathOnTimeout: false,
  totalRounds: (settings) => settings.rounds,
  onKnockOut(_game, victim, killer, ringout) {
    const give = (p: Player, points: number) => {
      p.stats.score += points;
      p.stats.roundScore += points;
    };
    if (killer) give(killer, ringout ? FFA_POINTS.ringOut : FFA_POINTS.knockOut);
    else give(victim, FFA_POINTS.selfOut);
  },
  checkRoundEnd(game) {
    if (game.timeLeft > 0) return null;
    const winners = best([...game.players.values()], (p) => p.stats.roundScore);
    for (const p of winners) p.stats.wins++;
    return winners;
  },
  isMatchOver: (game) => game.round >= game.settings.rounds,
  matchWinners: (game) => best([...game.players.values()], (p) => p.stats.score),
};
