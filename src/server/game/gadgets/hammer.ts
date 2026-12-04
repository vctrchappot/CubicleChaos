import { add, clamp, normalize, scale, v3 } from '../../../shared/math.ts';
import { applyHit, roundPos } from '../combat.ts';
import { breakGlass, disturbProp } from '../props.ts';
import { playersInCone, propsInCone } from '../queries.ts';
import type { GadgetBehaviour, GadgetContext } from './types.ts';

function strike({ game, player, eye, dir }: GadgetContext): void {
  const cfg = game.balance.gadgets.hammer;
  const halfAngle = (cfg.halfAngleDeg * Math.PI) / 180;
  const flat = normalize(v3(dir.x, 0, dir.z));
  for (const hit of playersInCone(game, eye, dir, cfg.range, halfAngle, player.id)) {
    applyHit(game, hit.target, {
      attacker: player.id, source: 'hammer', damage: cfg.damage, ragdoll: cfg.ragdoll,
      impulse: add(scale(flat, cfg.knockback), v3(0, cfg.lift, 0)),
    });
  }
  for (const hit of propsInCone(game, eye, dir, cfg.range, halfAngle)) {
    const light = clamp(Math.sqrt(8 / hit.target.mass), 0.35, 1.4);
    const v = scale(normalize(add(hit.dir, v3(0, 0.5, 0))), cfg.propSpeed * light);
    hit.target.body.setLinvel(v, true);
    hit.target.prevVel = v;
    hit.target.owner = player.id;
    hit.target.ownerTime = game.time;
    disturbProp(game, hit.target, 10);
  }
  const wall = game.world.raycast(eye, dir, cfg.range);
  if (wall?.box.glass !== undefined) breakGlass(game, wall.box.glass, dir);
  game.emit({ k: 'use', id: player.id, gadget: 'hammer', pos: roundPos(add(eye, scale(dir, 1.2))), dir });
}

/** Short wind-up, then everything in front gets squeaked off its feet. */
export const hammer: GadgetBehaviour = {
  assisted: true,
  use(ctx) {
    const { game, state, pressed, dt } = ctx;
    const cfg = game.balance.gadgets.hammer;
    if (state.windup > 0) {
      state.windup -= dt;
      if (state.windup <= 0) strike(ctx);
      return;
    }
    if (!pressed || state.cd > 0) return;
    state.cd = cfg.cooldown;
    state.windup = cfg.windup;
  },
};
