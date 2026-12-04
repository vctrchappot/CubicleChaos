import { add, scale, v3 } from '../../../shared/math.ts';
import { roundPos } from '../combat.ts';
import { grabProp, launchCarried } from '../hands.ts';
import { hasLineOfSight, raycastProps } from '../queries.ts';
import type { GadgetBehaviour } from './types.ts';

/** Grabs furniture from a distance (also mid-air) and fires it. */
export const gravity: GadgetBehaviour = {
  use({ game, player, state, pressed, eye, dir }) {
    const cfg = game.balance.gadgets.gravity;
    if (!pressed || state.cd > 0) return;
    if (player.carry) {
      state.cd = cfg.cooldown;
      launchCarried(game, player, cfg.launchSpeed);
      game.emit({ k: 'use', id: player.id, gadget: 'gravity', pos: roundPos(eye), dir });
      return;
    }
    const found = raycastProps(game, eye, dir, cfg.range, cfg.assistRadius);
    const reachable = found && found.prop.mass <= cfg.maxMass && hasLineOfSight(game, eye, found.prop.body.translation());
    if (reachable && found.prop.type === 'bigball') {
      // Too big to hold: it gets punted instead.
      state.cd = cfg.cooldown;
      const v = add(scale(dir, game.balance.ball.punt), v3(0, 3, 0));
      found.prop.body.setLinvel(v, true);
      found.prop.prevVel = v;
      found.prop.owner = player.id;
      found.prop.ownerTime = game.time;
    } else if (reachable) {
      state.cd = 0.25;
      grabProp(game, player, found.prop, 'gravity');
    } else {
      state.cd = cfg.dryCooldown;
    }
    game.emit({ k: 'use', id: player.id, gadget: 'gravity', pos: roundPos(eye), dir });
  },
};
