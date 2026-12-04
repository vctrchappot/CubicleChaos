import { propRadius } from '../../shared/content.ts';
import { add, dist, dot, length, normalize, scale, sub, v3 } from '../../shared/math.ts';
import { swingAt } from '../../shared/swing.ts';
import { applyHit } from './combat.ts';
import type { Game } from './game.ts';
import { PLAYER_HIT_RADIUS, distanceToPlayer, playerCenter, playerVelocity, targetable } from './queries.ts';

/** Whatever stands where the crane load comes through gets swept away. */
export function updateCrane(game: Game): void {
  const swing = game.map.swing;
  if (!swing || game.phase !== 'playing') return;
  const cfg = game.balance.crane;
  const { pos, vel } = swingAt(swing, game.time);
  // Near the turning points it only nudges.
  if (length(vel) < cfg.minSpeed) return;

  for (const p of game.players.values()) {
    if (!targetable(p) && !p.ragdoll) continue;
    if (game.time - (game.craneHits.get(p.id) ?? -10) < 1) continue;
    if (distanceToPlayer(p, pos, pos).distance > swing.radius + PLAYER_HIT_RADIUS) continue;
    const rel = sub(vel, playerVelocity(p));
    // Already moving away from it.
    if (dot(rel, sub(playerCenter(p), pos)) <= 0) continue;
    game.craneHits.set(p.id, game.time);
    // Nobody owns it: whoever pushed the victim in there gets the credit.
    applyHit(game, p, {
      attacker: 0, source: 'crane', damage: cfg.damage, ragdoll: cfg.ragdoll,
      impulse: add(scale(rel, cfg.knockback), v3(0, cfg.lift, 0)),
    });
  }

  for (const prop of game.props.values()) {
    if (prop.gone > 0 || prop.held) continue;
    const at = prop.body.translation();
    if (dist(at, pos) > swing.radius + propRadius(prop.type)) continue;
    const away = normalize(sub(at, pos));
    const v = prop.body.linvel();
    if (dot(sub(vel, v), away) <= 0) continue;
    const next = add(scale(vel, 1.1), add(scale(away, 3), v3(0, 3, 0)));
    prop.body.setLinvel(next, true);
    prop.prevVel = next;
    prop.owner = 0;
  }
}
