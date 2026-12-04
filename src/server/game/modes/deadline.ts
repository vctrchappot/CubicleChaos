import { add, dist, normalize, scale, sub, v3 } from '../../../shared/math.ts';
import type { V3 } from '../../../shared/math.ts';
import { applyHit, knockOut, roundPos } from '../combat.ts';
import type { Game } from '../game.ts';
import { activeEffect } from '../powerups.ts';
import { playerCenter, targetable } from '../queries.ts';
import type { Player } from '../types.ts';
import { ffa } from './ffa.ts';
import type { GameMode } from './types.ts';

export interface Deadline {
  /** Player id, 0 while nobody has it. */
  holder: number;
  /** Seconds until it goes off. */
  left: number;
  /** Seconds until the next one is handed out. */
  pause: number;
  /** Who just passed it on and cannot get it back yet. */
  blocked: number;
  blockedFor: number;
  /** Where the holder was last seen. */
  at: V3;
}

function give(game: Game, state: Deadline, to: Player, from: number): void {
  state.holder = to.id;
  state.blocked = from;
  state.blockedFor = game.balance.deadline.passCooldown;
  // No hiding behind the spawn protection with this in hand.
  to.protection = 0;
  game.emit({ k: 'bomb', id: to.id, from, pos: roundPos(playerCenter(to)) });
}

function handOut(game: Game, state: Deadline): void {
  const choices = [...game.players.values()].filter((p) => targetable(p) && p.protection <= 0);
  // Alone there is nobody to pass it to.
  if (choices.length < 2) return;
  state.left = game.balance.deadline.fuse;
  give(game, state, choices[Math.floor(game.random() * choices.length)]!, 0);
}

const canTake = (state: Deadline, p: Player): boolean =>
  targetable(p) && p.protection <= 0 && p.id !== state.holder && p.id !== state.blocked && activeEffect(p) !== 'invincible';

function explode(game: Game, state: Deadline, holder: Player): void {
  const cfg = game.balance.deadline;
  const center = { ...playerCenter(holder) };
  state.holder = 0;
  state.blocked = 0;
  state.pause = cfg.pause;
  game.emit({ k: 'boom', pos: roundPos(center), radius: cfg.blastRadius });
  knockOut(game, holder, 0, 'deadline', false);
  for (const p of game.players.values()) {
    if (!targetable(p)) continue;
    // Everybody who got away scores.
    p.stats.score++;
    p.stats.roundScore++;
    const c = playerCenter(p);
    const d = dist(c, center);
    if (d > cfg.blastRadius) continue;
    const falloff = 1 - (d / cfg.blastRadius) * 0.6;
    applyHit(game, p, {
      attacker: 0, source: 'explosion', damage: cfg.blastDamage * falloff, ragdoll: 1.4,
      impulse: scale(normalize(add(sub(c, center), v3(0, 0.8, 0))), cfg.blastKnockback * falloff),
    });
  }
}

/** Deadline: it ticks, hit or touch somebody to pass it on. Whoever holds it at zero is out. */
export const deadline: GameMode = {
  id: 'deadline',
  respawns: true,
  suddenDeathOnTimeout: false,
  totalRounds: ffa.totalRounds,
  onKnockOut() {},
  checkRoundEnd(game) {
    if (game.timeLeft > 0) return null;
    const top = Math.max(0, ...[...game.players.values()].map((p) => p.stats.roundScore));
    return top > 0 ? ffa.checkRoundEnd(game) : [];
  },
  isMatchOver: ffa.isMatchOver,
  matchWinners: ffa.matchWinners,
  reset(game) {
    game.deadline = { holder: 0, left: 0, pause: game.balance.deadline.pause, blocked: 0, blockedFor: 0, at: v3(0, 0, 0) };
  },
  onHit(game, target, attacker) {
    const state = game.deadline!;
    if (game.phase === 'playing' && attacker.id === state.holder && canTake(state, target)) give(game, state, target, attacker.id);
  },
  update(game, dt) {
    const state = game.deadline!;
    state.blockedFor -= dt;
    if (state.blockedFor <= 0) state.blocked = 0;
    if (!state.holder) {
      state.pause -= dt;
      if (state.pause <= 0) handOut(game, state);
      return;
    }
    const holder = game.players.get(state.holder);
    // Getting knocked out is no way to get rid of it: it jumps to whoever is closest, still ticking.
    if (!holder || !targetable(holder)) {
      state.holder = 0;
      state.blocked = 0;
      const next = [...game.players.values()].filter((p) => canTake(state, p)).sort((a, b) => dist(playerCenter(a), state.at) - dist(playerCenter(b), state.at))[0];
      if (next) {
        state.left = Math.max(state.left, 4);
        give(game, state, next, 0);
      } else state.pause = game.balance.deadline.pause;
      return;
    }
    state.left -= dt;
    if (state.left <= 0) {
      explode(game, state, holder);
      return;
    }
    const from = playerCenter(holder);
    state.at = { ...from };
    for (const p of game.players.values()) {
      if (!canTake(state, p)) continue;
      const to = playerCenter(p);
      if (Math.hypot(to.x - from.x, to.z - from.z) > game.balance.deadline.reach || Math.abs(to.y - from.y) > 1.3) continue;
      give(game, state, p, holder.id);
      break;
    }
  },
  speedMul: (game, player) => (game.deadline?.holder === player.id ? game.balance.deadline.holderSpeed : 1),
};
