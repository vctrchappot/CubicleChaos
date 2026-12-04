import { add, scale } from '../../../shared/math.ts';
import { roundPos } from '../combat.ts';
import { spawnItem } from '../items.ts';
import type { GadgetBehaviour } from './types.ts';

/** Spring-loaded giant fist: a visible, dodgeable projectile with huge knockback. */
export const boxer: GadgetBehaviour = {
  assisted: true,
  use({ game, player, state, pressed, eye, dir, viewTime }) {
    if (!pressed || state.cd > 0) return;
    const cfg = game.balance.gadgets.boxer;
    state.cd = cfg.cooldown;
    const item = spawnItem(game, 'fist', player.id, eye, scale(dir, cfg.projectileSpeed), 2);
    item.lag = Math.max(0, game.time - viewTime);
    // The recoil nudges the shooter backwards, handy mid-air.
    const m = player.move;
    const recoil = scale(dir, -cfg.selfRecoil);
    m.vx += recoil.x;
    m.vz += recoil.z;
    if (!m.ground) m.vy += recoil.y;
    m.stun = Math.max(m.stun, 0.12);
    game.emit({ k: 'use', id: player.id, gadget: 'boxer', pos: roundPos(add(eye, dir)), dir });
  },
};
