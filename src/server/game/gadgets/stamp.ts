import { add, scale } from '../../../shared/math.ts';
import { roundPos, stopReel } from '../combat.ts';
import type { Game } from '../game.ts';
import { spawnItem } from '../items.ts';
import { activeEffect } from '../powerups.ts';
import { targetable } from '../queries.ts';
import type { Player } from '../types.ts';
import type { GadgetBehaviour } from './types.ts';

/** Trades places, momentum included. Fails on bodies and on anyone who is protected. */
export function swapPlayers(game: Game, owner: Player, target: Player): boolean {
  if (!targetable(owner) || owner.ragdoll || target.ragdoll || owner === target) return false;
  if (target.protection > 0 || activeEffect(target) === 'invincible') return false;
  const mine = owner.move;
  const theirs = target.move;
  // Held keys stay with their owner, everything physical changes hands.
  owner.move = { ...theirs, prev: mine.prev };
  target.move = { ...mine, prev: theirs.prev };
  for (const p of [owner, target]) {
    stopReel(game, p);
    p.history.length = 0;
    p.outside = 0;
  }
  // Whatever happens to the victim now is the stamp's doing.
  target.lastHit = { id: owner.id, time: game.time, source: 'stamp' };
  game.emit({ k: 'swap', id: owner.id, target: target.id, a: roundPos(owner.move), b: roundPos(target.move) });
  return true;
}

export const stamp: GadgetBehaviour = {
  assisted: true,
  use({ game, player, state, pressed, eye, dir, viewTime }) {
    const cfg = game.balance.gadgets.stamp;
    if (!pressed || state.cd > 0) return;
    state.cd = cfg.cooldown;
    const item = spawnItem(game, 'stamp', player.id, eye, scale(dir, cfg.projectileSpeed), 2);
    item.lag = Math.max(0, game.time - viewTime);
    game.emit({ k: 'use', id: player.id, gadget: 'stamp', pos: roundPos(add(eye, dir)), dir });
  },
};
