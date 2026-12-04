import { LADDER } from '../../../shared/content.ts';
import type { Game } from '../game.ts';
import type { Player } from '../types.ts';
import { best, ffa } from './ffa.ts';
import type { GameMode } from './types.ts';

/*
 * Karriereleiter (gun game): everybody climbs the same row of tools, one step per
 * knock-out. `roundScore` is the number of steps climbed this round.
 */

const step = (game: Game, p: Player, by: 1 | -1) => {
  p.stats.roundScore += by;
  game.emit({ k: 'ladder', id: p.id, step: p.stats.roundScore, up: by > 0 });
};

export const ladder: GameMode = {
  ...ffa,
  id: 'ladder',
  arsenal: (_game, p) => LADDER[Math.min(p.stats.roundScore, LADDER.length - 1)]!,
  // Some tools on the ladder barely scratch; without this the last steps drag.
  damageMul: (game) => game.balance.ladder.damageMul,
  update(game) {
    for (const p of game.players.values()) game.rearm(p);
  },
  onKnockOut(game, victim, killer) {
    if (!killer) return;
    killer.stats.score++;
    step(game, killer, 1);
    // Beaten with bare hands: back down one step.
    const hit = victim.lastHit;
    if (hit?.id === killer.id && (hit.source === 'shove' || hit.source === 'slide') && victim.stats.roundScore > 0) step(game, victim, -1);
  },
  checkRoundEnd(game) {
    const players = [...game.players.values()];
    let winners = players.filter((p) => p.stats.roundScore >= LADDER.length);
    if (winners.length === 0) {
      if (game.timeLeft > 0) return null;
      winners = best(players, (p) => p.stats.roundScore);
    }
    for (const p of winners) p.stats.wins++;
    return winners;
  },
  matchWinners: (game) => best(best([...game.players.values()], (p) => p.stats.wins), (p) => p.stats.score),
};
