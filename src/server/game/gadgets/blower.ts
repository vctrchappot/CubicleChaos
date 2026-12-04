import { add, clamp, scale, v3 } from '../../../shared/math.ts';
import { deflectItem, isProjectile } from '../items.ts';
import { activeEffect, effectTuning } from '../powerups.ts';
import { playersInCone, propsInCone } from '../queries.ts';
import type { GadgetBehaviour } from './types.ts';

/** Continuous air stream. No damage, but great for edges, projectiles and hovering. */
export const blower: GadgetBehaviour = {
  assisted: true,
  use({ game, player, state, held, dt, eye, dir }) {
    const cfg = game.balance.gadgets.blower;
    if (!held || state.locked > 0) return;
    state.heat += cfg.heatPerSecond * dt * (effectTuning(game, player)?.heatMul ?? 1);
    state.lastFired = game.time;
    if (state.heat >= 1) {
      state.heat = 1;
      state.locked = cfg.overheatLock;
      return;
    }
    player.firing = true;
    const halfAngle = (cfg.halfAngleDeg * Math.PI) / 180;

    for (const hit of playersInCone(game, eye, dir, cfg.range, halfAngle, player.id)) {
      const target = hit.target;
      const strength = 1 - (hit.distance / cfg.range) * 0.6;
      const push = v3(hit.dir.x, Math.max(hit.dir.y, 0.12), hit.dir.z);
      const resist = effectTuning(game, target)?.knockbackMul ?? 1;
      const gain = cfg.playerAccel * strength * dt * (target.immunity > 0 ? 0.5 : 1) * resist;
      if (target.protection > 0 || activeEffect(target) === 'invincible') continue;
      if (target.ragdoll) {
        const body = target.ragdoll.body;
        const next = add(body.linvel(), scale(push, gain));
        body.setLinvel(next, true);
        target.ragdoll.prevVel = next;
      } else {
        const m = target.move;
        const along = m.vx * push.x + m.vz * push.z;
        const add2 = clamp(cfg.maxPushSpeed - along, 0, gain);
        m.vx += push.x * add2;
        m.vz += push.z * add2;
        if (!m.ground) m.vy += push.y * gain * 0.5;
        m.stun = Math.max(m.stun, 0.12);
        m.slide = 0;
      }
      target.lastHit = { id: player.id, time: game.time, source: 'blower' };
    }

    for (const hit of propsInCone(game, eye, dir, cfg.range, halfAngle)) {
      const prop = hit.target;
      const v = prop.body.linvel();
      const along = v.x * hit.dir.x + v.y * hit.dir.y + v.z * hit.dir.z;
      const light = clamp(Math.sqrt(6 / prop.mass), 0.25, 1.5);
      const gain = clamp(cfg.maxPushSpeed * light - along, 0, cfg.propAccel * light * dt);
      const next = { x: v.x + hit.dir.x * gain, y: v.y + hit.dir.y * gain + 8 * light * dt, z: v.z + hit.dir.z * gain };
      prop.body.setLinvel(next, true);
      prop.prevVel = next;
      prop.owner = player.id;
      prop.ownerTime = game.time;
    }

    for (const item of game.items.values()) {
      const dx = item.pos.x - eye.x;
      const dy = item.pos.y - eye.y;
      const dz = item.pos.z - eye.z;
      const d = Math.hypot(dx, dy, dz);
      if (d > cfg.range || d < 0.05 || (dx * dir.x + dy * dir.y + dz * dir.z) / d < Math.cos(halfAngle)) continue;
      if (isProjectile(item.kind)) {
        deflectItem(game, item, player, dir, cfg.deflectSpeedMul);
      } else if (item.kind === 'banana' || item.kind === 'glueshot') {
        item.stuck = false;
        item.vel = v3((dx / d) * 7, 3, (dz / d) * 7);
        item.pos.y += 0.05;
        item.owner = player.id;
      }
    }

    // Blowing at the floor while airborne keeps you aloft for a moment.
    const m = player.move;
    if (!m.ground && dir.y < -0.8 && m.vy < cfg.hoverMaxRise) m.vy = Math.min(cfg.hoverMaxRise, m.vy + cfg.hoverAccel * dt);
  },
};
