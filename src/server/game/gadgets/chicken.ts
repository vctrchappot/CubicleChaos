import { add, scale } from '../../../shared/math.ts';
import { roundPos } from '../combat.ts';
import { spawnItem } from '../items.ts';
import type { GadgetBehaviour } from './types.ts';

/** A rubber chicken off a catapult. It bounces off walls, so corners are no cover. */
export const chicken: GadgetBehaviour = {
  assisted: true,
  use({ game, player, state, pressed, eye, dir, viewTime }) {
    const cfg = game.balance.gadgets.chicken;
    if (!pressed || state.cd > 0) return;
    state.cd = cfg.cooldown;
    const item = spawnItem(game, 'chicken', player.id, eye, scale(dir, cfg.projectileSpeed), cfg.lifetime);
    item.lag = Math.max(0, game.time - viewTime);
    game.emit({ k: 'use', id: player.id, gadget: 'chicken', pos: roundPos(add(eye, dir)), dir });
  },
};
