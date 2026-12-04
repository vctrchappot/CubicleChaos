import { dist, v3 } from '../../../shared/math.ts';
import type { V3 } from '../../../shared/math.ts';
import { roundPos } from '../combat.ts';
import type { Game } from '../game.ts';
import { targetable } from '../queries.ts';
import type { Player } from '../types.ts';
import { ffa } from './ffa.ts';
import type { GameMode } from './types.ts';

export interface Chair {
  pos: V3;
  /** Which of the spots it stands on. */
  spot: number;
  /** Seconds until it moves on. */
  left: number;
  /** Player scoring right now, 0 if empty or contested. */
  holder: number;
  contested: boolean;
  /** Whose seconds are being counted; a short scuffle does not wipe them. */
  last: number;
  /** Seconds of sitting that have not been turned into a point yet. */
  held: number;
}

/** Places that are known to have floor and room: the mug's home and the mystery boxes. */
const spots = (game: Game): V3[] => [game.map.goal, ...game.map.mystery];

function move(game: Game, chair: Chair): void {
  const all = spots(game);
  // Somewhere else, and preferably a real walk away.
  const choices = all.map((_, i) => i).filter((i) => i !== chair.spot && dist(all[i]!, chair.pos) > 9);
  const pool = choices.length ? choices : all.map((_, i) => i).filter((i) => i !== chair.spot);
  chair.spot = pool[Math.floor(game.random() * pool.length)]!;
  chair.pos = { ...all[chair.spot]! };
  chair.left = game.balance.chair.moveTime;
  chair.holder = 0;
  chair.contested = false;
  chair.last = 0;
  chair.held = 0;
  game.emit({ k: 'zone', state: 'moved', id: 0, pos: roundPos(chair.pos) });
}

const sitting = (game: Game, chair: Chair, p: Player): boolean =>
  targetable(p) && !p.ragdoll && Math.hypot(p.move.x - chair.pos.x, p.move.z - chair.pos.z) <= game.balance.chair.radius && Math.abs(p.move.y - chair.pos.y) < 1.6;

/** Chefsessel: stand alone next to the golden seat to collect points. It keeps moving. */
export const chair: GameMode = {
  id: 'chair',
  respawns: true,
  suddenDeathOnTimeout: false,
  totalRounds: ffa.totalRounds,
  onKnockOut() {},
  checkRoundEnd(game) {
    if (game.timeLeft > 0) return null;
    const top = Math.max(0, ...[...game.players.values()].map((p) => p.stats.roundScore));
    return top > 0 ? ffa.checkRoundEnd(game) : [];
  },
  isMatchOver: ffa.isMatchOver,
  matchWinners: ffa.matchWinners,
  reset(game) {
    game.chair = { pos: v3(game.map.goal.x, game.map.goal.y, game.map.goal.z), spot: 0, left: game.balance.chair.moveTime, holder: 0, contested: false, last: 0, held: 0 };
  },
  update(game, dt) {
    const item = game.chair!;
    item.left -= dt;
    if (item.left <= 0) move(game, item);
    const inside = [...game.players.values()].filter((p) => sitting(game, item, p));
    item.contested = inside.length > 1;
    const holder = inside.length === 1 ? inside[0]! : null;
    if ((holder?.id ?? 0) !== item.holder) {
      item.holder = holder?.id ?? 0;
      if (holder) {
        holder.protection = 0;
        if (holder.id !== item.last) {
          item.last = holder.id;
          item.held = 0;
          game.emit({ k: 'zone', state: 'taken', id: holder.id, pos: roundPos(item.pos) });
        }
      }
    }
    if (!holder) return;
    item.held += dt;
    if (item.held >= game.balance.chair.pointInterval - 1e-6) {
      item.held -= game.balance.chair.pointInterval;
      holder.stats.score++;
      holder.stats.roundScore++;
    }
  },
};
