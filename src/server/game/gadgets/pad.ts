import { add, scale, v3 } from '../../../shared/math.ts';
import { roundPos } from '../combat.ts';
import { limitItems, spawnItem } from '../items.ts';
import type { GadgetBehaviour } from './types.ts';

/** Places a bounce pad on the floor you are looking at. */
export const pad: GadgetBehaviour = {
  use({ game, player, state, pressed, eye, dir }) {
    const cfg = game.balance.gadgets.pad;
    if (!pressed || state.cd > 0) return;
    const hit = game.world.raycast(eye, dir, cfg.range);
    let point = null;
    if (hit && hit.normal.y > 0.7) {
      point = add(eye, scale(dir, hit.t));
    } else {
      // Aiming at a wall or into the air: drop it onto the floor below that spot.
      const probe = add(eye, scale(dir, Math.max(0, (hit?.t ?? cfg.range * 0.6) - 0.6)));
      const floor = game.world.raycast(probe, v3(0, -1, 0), 4);
      if (floor && floor.normal.y > 0.7) point = v3(probe.x, probe.y - floor.t, probe.z);
    }
    if (!point) return;
    state.cd = cfg.cooldown;
    const item = spawnItem(game, 'pad', player.id, v3(point.x, point.y + 0.01, point.z), v3(), cfg.lifetime);
    item.stuck = true;
    limitItems(game, 'pad', player.id, cfg.maxActive);
    game.emit({ k: 'use', id: player.id, gadget: 'pad', pos: roundPos(point), dir });
  },
};
