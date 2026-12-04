import type { Balance } from '../shared/balance.ts';
import { movementFor } from '../shared/events.ts';
import { createCollisionWorld, getMap } from '../shared/maps/index.ts';
import type { GameMap } from '../shared/maps/types.ts';
import { clamp, lerp, lerpAngle } from '../shared/math.ts';
import { CROUCH_HEIGHT, STAND_HEIGHT, createMoveState, stepMovement } from '../shared/movement.ts';
import { effectMovement } from '../shared/powerups.ts';
import type { EffectId } from '../shared/powerups.ts';
import type { MoveEnv, MoveResult, MoveState, PadZone, SoftObstacle, StickyZone } from '../shared/movement.ts';
import { PlayerFlag, TICK } from '../shared/protocol.ts';
import type { InputCmd, PlayerSnap, PropSnap, ServerMessage, Snapshot } from '../shared/protocol.ts';
import type { CollisionWorld } from '../shared/world.ts';

/*
 * The client's copy of the world: remote entities are interpolated slightly in
 * the past, the local player is predicted with the same movement code the server
 * runs and corrected whenever a snapshot disagrees.
 */

const INTERPOLATION_DELAY = 0.085;

interface PlayerSample { time: number; s: PlayerSnap }
interface PropSample { time: number; s: PropSnap }

export interface PlayerView {
  snap: PlayerSnap;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  yaw: number; pitch: number;
  q: [number, number, number, number];
}

export class Replica {
  map: GameMap = getMap('office');
  world: CollisionWorld = createCollisionWorld(this.map);
  readonly balance: Balance;
  latest: Snapshot | null = null;
  readonly propTypes = new Map<number, string>();

  private readonly players = new Map<number, PlayerSample[]>();
  private readonly props = new Map<number, PropSample[]>();
  private offset: number | null = null;

  // Prediction.
  predicted: MoveState = createMoveState();
  previous: MoveState = createMoveState();
  private pending: InputCmd[] = [];
  /** Visual error that is smoothed out after a correction. */
  error = { x: 0, y: 0, z: 0 };
  private predicting = false;
  speedMul = 1;
  private effect: EffectId | null = null;

  constructor(balance: Balance) {
    this.balance = balance;
  }

  applyWorld(msg: Extract<ServerMessage, { t: 'world' }>): void {
    this.map = getMap(msg.mapId);
    this.world = createCollisionWorld(this.map);
    for (const id of msg.broken) this.world.broken.add(id);
    this.props.clear();
    this.propTypes.clear();
    this.players.clear();
    this.pending.length = 0;
    this.predicting = false;
    for (const p of msg.props) {
      this.propTypes.set(p.id, p.type);
      this.props.set(p.id, [{ time: 0, s: p.s }]);
    }
  }

  push(snap: Snapshot, myId: number): void {
    this.latest = snap;
    const sample = snap.time - performance.now() / 1000;
    if (this.offset === null || Math.abs(sample - this.offset) > 0.5) this.offset = sample;
    else this.offset += (sample - this.offset) * (sample > this.offset ? 0.15 : 0.02);

    const seen = new Set<number>();
    for (const s of snap.players) {
      seen.add(s.id);
      let list = this.players.get(s.id);
      if (!list) this.players.set(s.id, (list = []));
      list.push({ time: snap.time, s });
      while (list.length > 24) list.shift();
    }
    for (const id of this.players.keys()) if (!seen.has(id)) this.players.delete(id);

    for (const s of snap.props) {
      let list = this.props.get(s[0]);
      if (!list) this.props.set(s[0], (list = []));
      const last = list[list.length - 1];
      // A prop that was resting must not drift towards its new position early.
      if (last && snap.time - last.time > 0.1) list.push({ time: snap.time - TICK * 2, s: last.s });
      list.push({ time: snap.time, s });
      while (list.length > 8) list.shift();
    }
    for (const event of snap.events) {
      if (event.k === 'glass') this.world.broken.add(event.id);
      else if (event.k === 'door') {
        const pane = this.map.airlocks![event.id]!.pane;
        if (event.open) this.world.broken.add(pane);
        else this.world.broken.delete(pane);
      }
    }

    this.reconcile(snap, myId);
  }

  /** Best guess of the server's clock right now, for things that move by time alone. */
  get serverTime(): number {
    return this.renderTime + INTERPOLATION_DELAY;
  }

  get renderTime(): number {
    return performance.now() / 1000 + (this.offset ?? 0) - INTERPOLATION_DELAY;
  }

  viewPlayer(id: number, time = this.renderTime): PlayerView | null {
    const list = this.players.get(id);
    if (!list?.length) return null;
    let i = list.length - 1;
    while (i > 0 && list[i - 1]!.time > time) i--;
    const b = list[i]!;
    const a = list[i - 1] ?? b;
    let t = b.time === a.time ? 1 : clamp((time - a.time) / (b.time - a.time), 0, 1);
    const pa = a.s.p;
    const pb = b.s.p;
    // Teleports (respawns, standing up) are not interpolated.
    if (Math.hypot(pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]) > 3 || (a.s.f ^ b.s.f) & PlayerFlag.Ragdoll) t = t < 0.5 ? 0 : 1;
    const s = t < 0.5 ? a.s : b.s;
    const qa = a.s.q ?? [0, 0, 0, 1];
    const qb = b.s.q ?? qa;
    const sign = qa[0] * qb[0] + qa[1] * qb[1] + qa[2] * qb[2] + qa[3] * qb[3] < 0 ? -1 : 1;
    const q: [number, number, number, number] = [
      lerp(qa[0], qb[0] * sign, t), lerp(qa[1], qb[1] * sign, t), lerp(qa[2], qb[2] * sign, t), lerp(qa[3], qb[3] * sign, t),
    ];
    const ql = Math.hypot(...q) || 1;
    return {
      snap: s,
      x: lerp(pa[0], pb[0], t), y: lerp(pa[1], pb[1], t), z: lerp(pa[2], pb[2], t),
      vx: s.v[0], vy: s.v[1], vz: s.v[2],
      yaw: lerpAngle(a.s.yaw, b.s.yaw, t), pitch: lerp(a.s.pitch, b.s.pitch, t),
      q: [q[0] / ql, q[1] / ql, q[2] / ql, q[3] / ql],
    };
  }

  playerIds(): IterableIterator<number> {
    return this.players.keys();
  }

  viewProp(id: number, time = this.renderTime): { p: [number, number, number]; q: [number, number, number, number] } | null {
    const list = this.props.get(id);
    if (!list?.length) return null;
    let i = list.length - 1;
    while (i > 0 && list[i - 1]!.time > time) i--;
    const b = list[i]!;
    const a = list[i - 1] ?? b;
    let t = b.time === a.time ? 1 : clamp((time - a.time) / (b.time - a.time), 0, 1);
    if (Math.hypot(b.s[1] - a.s[1], b.s[2] - a.s[2], b.s[3] - a.s[3]) > 5) t = 1;
    const sign = a.s[4] * b.s[4] + a.s[5] * b.s[5] + a.s[6] * b.s[6] + a.s[7] * b.s[7] < 0 ? -1 : 1;
    const q: [number, number, number, number] = [
      lerp(a.s[4], b.s[4] * sign, t), lerp(a.s[5], b.s[5] * sign, t), lerp(a.s[6], b.s[6] * sign, t), lerp(a.s[7], b.s[7] * sign, t),
    ];
    const l = Math.hypot(...q) || 1;
    return {
      p: [lerp(a.s[1], b.s[1], t), lerp(a.s[2], b.s[2], t), lerp(a.s[3], b.s[3], t)],
      q: [q[0] / l, q[1] / l, q[2] / l, q[3] / l],
    };
  }

  pads(): PadZone[] {
    const cfg = this.balance.gadgets.pad;
    const pads: PadZone[] = [...this.map.pads];
    for (const item of this.latest?.items ?? []) {
      if (item.k === 'pad') pads.push({ x: item.p[0], y: item.p[1], z: item.p[2], radius: cfg.radius, speed: cfg.launchSpeed });
    }
    return pads;
  }

  private sticky(): StickyZone[] {
    const cfg = this.balance.gadgets.glue;
    return (this.latest?.items ?? [])
      .filter((i) => i.k === 'glue')
      .map((i) => ({ x: i.p[0], y: i.p[1], z: i.p[2], radius: cfg.radius, speedMul: cfg.speedMul }));
  }

  private environment(myId: number): MoveEnv {
    const obstacles: SoftObstacle[] = [];
    for (const s of this.latest?.players ?? []) {
      if (s.id === myId || !(s.f & PlayerFlag.Alive) || s.f & PlayerFlag.Ragdoll) continue;
      obstacles.push({ x: s.p[0], y: s.p[1], z: s.p[2], radius: 0.35, height: s.f & PlayerFlag.Crouch ? CROUCH_HEIGHT : STAND_HEIGHT });
    }
    const carried = this.latest?.self?.carry ?? 0;
    for (const [id, list] of this.props) {
      const type = this.propTypes.get(id) as keyof Balance['props'];
      if (id === carried || !type || this.balance.props[type].mass < 10) continue;
      const s = list[list.length - 1]!.s;
      obstacles.push({ x: s[1], y: s[2] - 0.45, z: s[3], radius: 0.28, height: 0.9 });
    }
    const { jumpMul, mirror } = effectMovement(this.balance, this.effect);
    return { world: this.world, pads: this.pads(), obstacles, sticky: this.sticky(), speedMul: this.speedMul, jumpMul, mirror };
  }

  private simulate(state: MoveState, cmd: InputCmd, env: MoveEnv): MoveResult {
    const frozen = this.latest?.match.phase === 'countdown';
    const movement = movementFor(this.balance, this.latest?.match.event ?? null);
    const result = stepMovement(state, frozen ? 0 : cmd.buttons, cmd.yaw, TICK, env, movement);
    for (const id of result.glass) this.world.broken.add(id);
    return result;
  }

  /** Runs one local input immediately, without waiting for the server. */
  predict(cmd: InputCmd, myId: number): MoveResult | null {
    this.previous = { ...this.predicted };
    // Remember inputs even while not predicting: those still in flight count after a respawn.
    this.pending.push(cmd);
    if (this.pending.length > 120) this.pending.shift();
    if (!this.predicting) return null;
    return this.simulate(this.predicted, cmd, this.environment(myId));
  }

  private reconcile(snap: Snapshot, myId: number): void {
    const self = snap.self;
    this.pending = this.pending.filter((c) => c.seq > snap.ack);
    if (!self || !self.alive || self.ragdoll) {
      this.predicting = false;
      if (self) {
        this.predicted = { ...self.move };
        this.previous = { ...self.move };
      }
      this.error = { x: 0, y: 0, z: 0 };
      return;
    }
    this.speedMul = self.speedMul;
    this.effect = self.power?.id ?? null;
    const before = this.predicted;
    const state = { ...self.move };
    const env = this.environment(myId);
    for (const cmd of this.pending) this.simulate(state, cmd, env);
    if (this.predicting) {
      const dx = before.x - state.x;
      const dy = before.y - state.y;
      const dz = before.z - state.z;
      if (Math.hypot(dx, dy, dz) < 2) {
        this.error.x += dx;
        this.error.y += dy;
        this.error.z += dz;
        // Keep the interpolation step consistent with the corrected state.
        this.previous.x -= dx;
        this.previous.y -= dy;
        this.previous.z -= dz;
      } else {
        this.error = { x: 0, y: 0, z: 0 };
        this.previous = { ...state };
      }
    } else {
      this.predicting = true;
      this.previous = { ...state };
      this.error = { x: 0, y: 0, z: 0 };
    }
    this.predicted = state;
  }

  /** Smoothed feet position of the local player for rendering. */
  localPosition(alpha: number, dt: number): { x: number; y: number; z: number } {
    const decay = Math.exp(-dt * 14);
    this.error.x *= decay;
    this.error.y *= decay;
    this.error.z *= decay;
    return {
      x: lerp(this.previous.x, this.predicted.x, alpha) + this.error.x,
      y: lerp(this.previous.y, this.predicted.y, alpha) + this.error.y,
      z: lerp(this.previous.z, this.predicted.z, alpha) + this.error.z,
    };
  }
}
