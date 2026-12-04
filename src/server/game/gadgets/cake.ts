import { add, scale, v3 } from '../../../shared/math.ts';
import { roundPos } from '../combat.ts';
import { spawnItem } from '../items.ts';
import type { GadgetBehaviour } from './types.ts';

/** Lobs a cream cake: it flies in an arc and splatters everyone near the impact. */
export const cake: GadgetBehaviour = {
  assisted: true,
  use({ game, player, state, pressed, eye, dir, viewTime }) {
    const cfg = game.balance.gadgets.cake;
    if (!pressed || state.cd > 0) return;
    state.cd = cfg.cooldown;
    const item = spawnItem(game, 'cake', player.id, eye, add(scale(dir, cfg.projectileSpeed), v3(0, cfg.loft, 0)), 4);
    item.lag = Math.max(0, game.time - viewTime);
    game.emit({ k: 'use', id: player.id, gadget: 'cake', pos: roundPos(add(eye, dir)), dir });
  },
};
