import { add, scale } from '../../../shared/math.ts';
import { roundPos, stopReel } from '../combat.ts';
import { spawnItem } from '../items.ts';
import type { GadgetBehaviour } from './types.ts';

/** Plunger harpoon: reels you to walls, or yanks players and furniture to you. */
export const plunger: GadgetBehaviour = {
  assisted: true,
  use({ game, player, state, pressed, eye, dir, viewTime }) {
    const cfg = game.balance.gadgets.plunger;
    if (!pressed || state.cd > 0) return;
    state.cd = cfg.cooldown;
    stopReel(game, player);
    const item = spawnItem(game, 'plunger', player.id, eye, scale(dir, cfg.projectileSpeed), 1.5);
    item.lag = Math.max(0, game.time - viewTime);
    game.emit({ k: 'use', id: player.id, gadget: 'plunger', pos: roundPos(add(eye, dir)), dir });
  },
};
