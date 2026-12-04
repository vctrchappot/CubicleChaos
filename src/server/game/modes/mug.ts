import { insideMap } from '../../../shared/maps/index.ts';
import { v3 } from '../../../shared/math.ts';
import type { V3 } from '../../../shared/math.ts';
import { roundPos } from '../combat.ts';
import type { Game } from '../game.ts';
import { targetable } from '../queries.ts';
import type { Player } from '../types.ts';
import { ffa } from './ffa.ts';
import type { GameMode } from './types.ts';

export interface Mug {
  pos: V3;
  /** Player id, 0 while it stands somewhere. */
  carrier: number;
  /** Seconds of carrying that have not been turned into a point yet. */
  held: number;
  /** Seconds it has been lying away from its home spot. */
  away: number;
  home: boolean;
  /** Who may not pick it up again yet, and until when. */
  blocked: Map<number, number>;
}

export const createMug = (at: V3): Mug => ({ pos: { ...at }, carrier: 0, held: 0, away: 0, home: true, blocked: new Map() });

function sendHome(game: Game, mug: Mug): void {
  Object.assign(mug, { pos: { ...game.map.goal }, carrier: 0, held: 0, away: 0, home: true });
  game.emit({ k: 'mug', id: 0, state: 'home', pos: roundPos(mug.pos) });
}

/** The carrier loses the mug; it lands on the floor below. */
function drop(game: Game, mug: Mug): void {
  const id = mug.carrier;
  mug.carrier = 0;
  mug.away = 0;
  mug.blocked.set(id, game.time + game.balance.mug.dropCooldown);
  const { x, y, z } = mug.pos;
  const floor = game.world.raycast(v3(x, y + 1, z), v3(0, -1, 0), 10);
  const ground = floor ? y + 1 - floor.t : null;
  // Out of reach (shaft, out of a window): back to the middle.
  if (ground === null || !insideMap(game.map, x, ground, z)) {
    sendHome(game, mug);
    return;
  }
  mug.pos = v3(x, ground, z);
  game.emit({ k: 'mug', id, state: 'dropped', pos: roundPos(mug.pos) });
}

/** Goldene Tasse: whoever carries it collects a point per second. */
export const mug: GameMode = {
  id: 'mug',
  respawns: true,
  suddenDeathOnTimeout: false,
  totalRounds: ffa.totalRounds,
  onKnockOut() {},
  checkRoundEnd(game) {
    if (game.timeLeft > 0) return null;
    // Nobody wins a round in which the mug was never held.
    const top = Math.max(0, ...[...game.players.values()].map((p) => p.stats.roundScore));
    return top > 0 ? ffa.checkRoundEnd(game) : [];
  },
  isMatchOver: ffa.isMatchOver,
  matchWinners: ffa.matchWinners,
  reset(game) {
    game.mug = createMug(game.map.goal);
  },
  update(game, dt) {
    const item = game.mug!;
    const cfg = game.balance.mug;
    if (item.carrier) {
      const p = game.players.get(item.carrier);
      if (!p || !targetable(p) || p.ragdoll) {
        drop(game, item);
        return;
      }
      item.pos = v3(p.move.x, p.move.y, p.move.z);
      item.held += dt;
      if (item.held >= 1 - 1e-6) {
        item.held -= 1;
        p.stats.score++;
        p.stats.roundScore++;
      }
      return;
    }
    if (!item.home) {
      item.away += dt;
      if (item.away > cfg.returnTime) {
        sendHome(game, item);
        return;
      }
    }
    for (const p of game.players.values()) {
      if (!targetable(p) || p.ragdoll || (item.blocked.get(p.id) ?? 0) > game.time) continue;
      if (Math.hypot(p.move.x - item.pos.x, p.move.z - item.pos.z) > 0.9 || Math.abs(p.move.y - item.pos.y) > 1.2) continue;
      item.carrier = p.id;
      item.home = false;
      // No hiding behind the spawn protection with the prize in hand.
      p.protection = 0;
      game.emit({ k: 'mug', id: p.id, state: 'taken', pos: roundPos(item.pos) });
      break;
    }
  },
  disrupt(game: Game, player: Player) {
    if (game.mug?.carrier === player.id) drop(game, game.mug);
  },
  speedMul: (game, player) => (game.mug?.carrier === player.id ? game.balance.mug.carrierSpeed : 1),
};
