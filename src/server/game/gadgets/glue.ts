import { add, scale, v3 } from '../../../shared/math.ts';
import { roundPos } from '../combat.ts';
import { spawnItem } from '../items.ts';
import type { GadgetBehaviour } from './types.ts';

/** Throws a blob that turns into a sticky patch where it lands. */
export const glue: GadgetBehaviour = {
  use({ game, player, state, pressed, eye, dir }) {
    const cfg = game.balance.gadgets.glue;
    if (!pressed || state.cd > 0) return;
    state.cd = cfg.cooldown;
    const vel = add(scale(dir, cfg.throwSpeed), v3(player.move.vx * 0.6, 2, player.move.vz * 0.6));
    const from = game.world.raycast(eye, dir, 0.6) ? eye : add(eye, scale(dir, 0.5));
    // The oldest patch (landed or still flying) makes room for the new one.
    const mine = [...game.items.values()].filter((i) => i.owner === player.id && (i.kind === 'glue' || i.kind === 'glueshot'));
    while (mine.length >= cfg.maxActive) game.items.delete(mine.shift()!.id);
    spawnItem(game, 'glueshot', player.id, from, vel, 10);
    game.emit({ k: 'use', id: player.id, gadget: 'glue', pos: roundPos(from), dir });
  },
};
