import type { GameMode } from './types.ts';

/** Hard cap so a match stays short even when many players share the round wins. */
export const maxRounds = (winsNeeded: number): number => winsNeeded * 2;

/** Last Man Standing: one life per round, first to N round wins. */
export const lms: GameMode = {
  id: 'lms',
  respawns: false,
  suddenDeathOnTimeout: true,
  totalRounds: (settings) => settings.winsNeeded,
  onKnockOut(_game, _victim, killer) {
    if (killer) {
      killer.stats.score += 1;
      killer.stats.roundScore += 1;
    }
  },
  checkRoundEnd(game) {
    const participants = [...game.players.values()].filter((p) => p.active);
    const alive = participants.filter((p) => p.alive);
    // A solo player can still run around and test things.
    if (alive.length > (participants.length > 1 ? 1 : 0)) return null;
    for (const p of alive) {
      p.stats.wins++;
      p.stats.score += 3;
    }
    return alive;
  },
  isMatchOver(game) {
    const players = [...game.players.values()];
    return players.some((p) => p.stats.wins >= game.settings.winsNeeded) || game.round >= maxRounds(game.settings.winsNeeded);
  },
  matchWinners(game) {
    // At the round cap, equal round wins are decided by points (knock-outs).
    const rank = (p: { stats: { wins: number; score: number } }) => p.stats.wins * 1000 + p.stats.score;
    const players = [...game.players.values()].filter((p) => p.stats.wins > 0);
    const top = Math.max(0, ...players.map(rank));
    return players.filter((p) => rank(p) === top);
  },
};
