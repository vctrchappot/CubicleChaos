import { add, clamp, normalize, scale, v3 } from '../../../shared/math.ts';
import { applyHit, roundPos } from '../combat.ts';
import { deflectItem } from '../items.ts';
import { breakGlass, disturbProp } from '../props.ts';
import { playersInCone, propsInCone } from '../queries.ts';
import type { GadgetBehaviour } from './types.ts';

/** Burst of foam: shoves everything away and propels the user the other way. */
export const extinguisher: GadgetBehaviour = {
  assisted: true,
  maxCharges: (game) => game.balance.gadgets.extinguisher.charges,
  rechargeTime: (game) => game.balance.gadgets.extinguisher.rechargeTime,
  use({ game, player, state, pressed, eye, dir }) {
    const cfg = game.balance.gadgets.extinguisher;
    if (!pressed || state.cd > 0 || state.charges <= 0) return;
    state.cd = cfg.cooldown;
    state.charges--;
    const halfAngle = (cfg.halfAngleDeg * Math.PI) / 180;
    const push = add(scale(dir, cfg.knockback), v3(0, cfg.lift, 0));

    for (const hit of playersInCone(game, eye, dir, cfg.range, halfAngle, player.id)) {
      const falloff = 1 - (hit.distance / cfg.range) * 0.45;
      applyHit(game, hit.target, {
        attacker: player.id, source: 'extinguisher', damage: cfg.damage * falloff, ragdoll: 0, stun: 0.45,
        impulse: scale(push, falloff),
      });
    }
    for (const hit of propsInCone(game, eye, dir, cfg.range, halfAngle)) {
      const light = clamp(Math.sqrt(8 / hit.target.mass), 0.35, 1.4);
      const v = scale(normalize(add(hit.dir, v3(0, 0.25, 0))), cfg.propSpeed * light);
      hit.target.body.setLinvel(v, true);
      hit.target.prevVel = v;
      hit.target.owner = player.id;
      hit.target.ownerTime = game.time;
      disturbProp(game, hit.target, 8);
    }
    for (const item of game.items.values()) {
      if (item.kind !== 'fist' && item.kind !== 'plunger') continue;
      const d = Math.hypot(item.pos.x - eye.x, item.pos.y - eye.y, item.pos.z - eye.z);
      if (d < cfg.range) deflectItem(game, item, player, dir, 1);
    }
    const wall = game.world.raycast(eye, dir, 2.5);
    if (wall?.box.glass !== undefined) breakGlass(game, wall.box.glass, dir);

    // Rocket jump: aim down and jump to fly.
    const m = player.move;
    const recoil = scale(dir, -cfg.selfRecoil);
    m.vx += recoil.x;
    m.vz += recoil.z;
    if (recoil.y > 0) {
      m.vy = Math.max(m.vy, 0) + recoil.y;
      m.ground = false;
    } else if (!m.ground) {
      m.vy += recoil.y;
    }
    m.stun = Math.max(m.stun, 0.3);
    m.slide = 0;
    game.emit({ k: 'use', id: player.id, gadget: 'extinguisher', pos: roundPos(add(eye, scale(dir, 0.7))), dir });
  },
};
