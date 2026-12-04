import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { DEFAULT_BALANCE } from '../src/shared/balance.ts';
import { Button } from '../src/shared/movement.ts';
import type { EffectId } from '../src/shared/powerups.ts';
import type { InputCmd, Snapshot } from '../src/shared/protocol.ts';
import { Replica } from '../src/client/replica.ts';
import { initPhysics } from '../src/server/game/physics.ts';
import { goLive, join, newGame, place } from './helpers.ts';

before(() => initPhysics());

/** Drives client prediction and server over a simulated connection. */
function simulate(latencyTicks: number, bunching: number, effect: EffectId | null = null, glue = false) {
  const game = newGame();
  const player = join(game, 1);
  goLive(game);
  place(player, 1.7, 0, 2);
  if (effect) player.power = { id: effect, rolling: 0.5, left: 20, total: 20 };
  // A patch right in the path of the first leg.
  if (glue) game.items.set(1, { id: 1, kind: 'glue', owner: 9, pos: { x: 1.7, y: 0, z: -0.6 }, vel: { x: 0, y: 0, z: 0 }, age: 0, life: 6, traveled: 0, stuck: true, lag: 0 });
  const client = new Replica(DEFAULT_BALANCE);
  client.applyWorld({ t: 'world', ...game.worldState() });

  const up: { at: number; cmd: InputCmd }[] = [];
  const down: { at: number; snap: Snapshot }[] = [];
  let worst = 0;
  let corrections = 0;

  const script = (i: number): number => {
    if (i < 150) return Button.Forward | Button.Sprint | (i > 20 && i < 25 ? Button.Jump : 0); // up the stairs
    if (i < 200) return Button.Left;
    if (i < 260) return Button.Back | Button.Right | (i % 30 === 0 ? Button.Jump : 0);
    if (i < 330) return Button.Back | Button.Sprint;
    if (i < 420) return Button.Forward | Button.Sprint | (i > 370 ? Button.Crouch : 0); // slide
    return 0;
  };

  for (let tick = 0; tick < 480; tick++) {
    const cmd: InputCmd = { seq: tick + 1, buttons: script(tick), yaw: tick > 260 && tick < 330 ? 1.2 : 0, pitch: 0, slot: 0, viewTime: game.time };
    client.predict(cmd, 1);
    // Packets can be held back and arrive in bursts.
    up.push({ at: Math.ceil((tick + latencyTicks) / bunching) * bunching, cmd });
    while (up.length && up[0]!.at <= tick) game.queueInput(1, up.shift()!.cmd);
    game.tick();
    if (game.shouldSnapshot()) {
      const shared = game.collectSnapshot();
      const snap: Snapshot = { t: 's', time: game.time, ack: player.ack, self: game.selfState(player), ...shared };
      down.push({ at: tick + latencyTicks, snap: JSON.parse(JSON.stringify(snap)) as Snapshot });
    }
    while (down.length && down[0]!.at <= tick) {
      client.error = { x: 0, y: 0, z: 0 };
      client.push(down.shift()!.snap, 1);
      const error = Math.hypot(client.error.x, client.error.y, client.error.z);
      if (error > 0.01) corrections++;
      worst = Math.max(worst, error);
    }
  }
  const drift = Math.hypot(client.predicted.x - player.move.x, client.predicted.y - player.move.y, client.predicted.z - player.move.z);
  game.dispose();
  return { worst, corrections, drift, moved: Math.hypot(player.move.x - 1.7, player.move.z - 2) };
}

for (const [name, latency, bunching] of [['LAN', 1, 1], ['100 ms round trip', 3, 1], ['jittery Wi-Fi', 4, 4]] as const) {
  test(`prediction matches the server: ${name}`, () => {
    const r = simulate(latency, bunching);
    assert.ok(r.moved > 1, 'player actually moved');
    assert.ok(r.worst < 0.05, `worst correction ${r.worst.toFixed(3)} m (${r.corrections} corrections)`);
    assert.ok(r.drift < 0.05, `final drift ${r.drift.toFixed(3)} m`);
  });
}

// The effect starts mid-run and the client hears of it one round trip later, so a
// correction at the switch is expected. Reversed controls make it the largest.
for (const effect of ['speed', 'jump', 'slow', 'confused'] as const) {
  test(`prediction follows the ${effect} effect`, () => {
    const r = simulate(3, 1, effect);
    assert.ok(r.worst < (effect === 'confused' ? 1.2 : 0.4), `worst correction ${r.worst.toFixed(3)} m`);
    assert.ok(r.corrections <= 3, `${r.corrections} corrections`);
    assert.ok(r.drift < 0.05, `final drift ${r.drift.toFixed(3)} m`);
  });
}

test('prediction walks through glue like the server', () => {
  const free = simulate(3, 1);
  const r = simulate(3, 1, null, true);
  assert.ok(Math.abs(r.moved - free.moved) > 0.3, 'the patch changed the walk');
  assert.ok(r.worst < 0.4, `worst correction ${r.worst.toFixed(3)} m`);
  assert.ok(r.drift < 0.05, `final drift ${r.drift.toFixed(3)} m`);
});
