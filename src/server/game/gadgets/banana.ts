import { add, scale, v3 } from '../../../shared/math.ts';
import { roundPos } from '../combat.ts';
import { limitItems, spawnItem } from '../items.ts';
import type { GadgetBehaviour } from './types.ts';

export const banana: GadgetBehaviour = {
  use({ game, player, state, pressed, eye, dir }) {
    const cfg = game.balance.gadgets.banana;
    if (!pressed || state.cd > 0) return;
    state.cd = cfg.cooldown;
    const vel = add(scale(dir, cfg.throwSpeed), v3(player.move.vx * 0.6, 2, player.move.vz * 0.6));
    const from = game.world.raycast(eye, dir, 0.6) ? eye : add(eye, scale(dir, 0.5));
    spawnItem(game, 'banana', player.id, from, vel, cfg.lifetime);
    limitItems(game, 'banana', player.id, cfg.maxActive);
    game.emit({ k: 'use', id: player.id, gadget: 'banana', pos: roundPos(from), dir });
  },
};
