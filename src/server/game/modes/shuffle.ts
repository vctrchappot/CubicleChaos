import { SHUFFLE_TOOLS } from '../../../shared/content.ts';
import type { GadgetId } from '../../../shared/content.ts';
import type { Game } from '../game.ts';
import { ffa } from './ffa.ts';
import type { GameMode } from './types.ts';

/* Werkzeugwechsel: Free for All, but everybody holds the same tool and it changes for all at once. */

export interface ShuffleState {
  tool: GadgetId;
  /** Seconds until the next one. */
  left: number;
}

function draw(game: Game, not?: GadgetId): GadgetId {
  const choices = SHUFFLE_TOOLS.filter((id) => id !== not);
  return choices[Math.floor(game.random() * choices.length)]!;
}

export const shuffle: GameMode = {
  ...ffa,
  id: 'shuffle',
  arsenal: (game) => game.shuffle?.tool ?? null,
  reset(game) {
    game.shuffle = { tool: draw(game), left: game.balance.shuffle.every };
  },
  update(game, dt) {
    const state = game.shuffle!;
    state.left -= dt;
    if (state.left <= 0) {
      state.tool = draw(game, state.tool);
      state.left = game.balance.shuffle.every;
      game.emit({ k: 'tool', tool: state.tool });
    }
    for (const p of game.players.values()) game.rearm(p);
  },
};
