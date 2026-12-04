import { add, normalize, scale, v3 } from '../../../shared/math.ts';
import { applyHit, roundPos } from '../combat.ts';
import { PUDDLE_RADIUS, standsIn } from '../items.ts';
import { breakGlass, disturbProp } from '../props.ts';
import { playerCenter, raycastPlayers, raycastProps, targetable } from '../queries.ts';
import type { GadgetBehaviour, GadgetContext } from './types.ts';

function discharge({ game, player, eye, dir, viewTime }: GadgetContext): void {
  const cfg = game.balance.gadgets.taser;
  const wall = game.world.raycast(eye, dir, cfg.range);
  let reach = wall?.t ?? cfg.range;
  const target = raycastPlayers(game, eye, dir, reach, cfg.radius, player.id, viewTime);
  const flat = normalize(v3(dir.x, 0, dir.z));
  const impulse = add(scale(flat, cfg.push), v3(0, cfg.lift, 0));

  if (target) {
    reach = target.t;
    applyHit(game, target.player, { attacker: player.id, source: 'taser', damage: cfg.damage, ragdoll: cfg.ragdoll, impulse });
  } else {
    const found = raycastProps(game, eye, dir, reach, 0.15);
    if (found) {
      reach = found.t;
      const v = add(scale(dir, 3), v3(0, 11, 0));
      found.prop.body.setLinvel(v, true);
      found.prop.prevVel = v;
      found.prop.owner = player.id;
      found.prop.ownerTime = game.time;
      disturbProp(game, found.prop, 20);
    } else if (wall?.box.glass !== undefined) {
      breakGlass(game, wall.box.glass, dir);
    }
  }
  const end = add(eye, scale(dir, reach));

  // Water conducts: zapping a puddle or someone standing in it hits everyone inside.
  for (const item of game.items.values()) {
    if (item.kind !== 'puddle') continue;
    const touched =
      (target && standsIn(target.player, item, PUDDLE_RADIUS)) ||
      (Math.hypot(end.x - item.pos.x, end.z - item.pos.z) < PUDDLE_RADIUS && Math.abs(end.y - item.pos.y) < 0.5);
    if (!touched) continue;
    for (const p of game.players.values()) {
      if (!targetable(p) || p === target?.player || !standsIn(p, item, PUDDLE_RADIUS)) continue;
      applyHit(game, p, {
        attacker: player.id, source: 'taser', damage: cfg.puddleDamage, ragdoll: cfg.puddleRagdoll, impulse: v3(0, cfg.lift * 0.7, 0),
      });
      game.emit({ k: 'use', id: player.id, gadget: 'taser', pos: roundPos(end), dir, end: roundPos(playerCenter(p)) });
    }
  }
  game.emit({ k: 'use', id: player.id, gadget: 'taser', pos: roundPos(eye), dir, end: roundPos(end) });
}

/** Short-range zapper with an audible wind-up that sends the target to the ceiling. */
export const taser: GadgetBehaviour = {
  assisted: true,
  use(ctx) {
    const { game, state, pressed, dt } = ctx;
    const cfg = game.balance.gadgets.taser;
    if (state.windup > 0) {
      state.windup -= dt;
      if (state.windup <= 0) discharge(ctx);
      return;
    }
    if (!pressed || state.cd > 0) return;
    state.cd = cfg.cooldown;
    state.windup = cfg.windup;
  },
};
