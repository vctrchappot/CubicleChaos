import type { GadgetId } from '../../shared/content.ts';
import { GADGET_IDS } from '../../shared/content.ts';
import { clamp, dist, lerpAngle, v3, yawTowards } from '../../shared/math.ts';
import { swingAt } from '../../shared/swing.ts';
import type { V3 } from '../../shared/math.ts';
import { Button } from '../../shared/movement.ts';
import type { InputCmd, Loadout, MatchSettings } from '../../shared/protocol.ts';
import type { Game } from './game.ts';
import { findPath, hasFloor, navGraph, walkable } from './nav.ts';
import { allied, hasLineOfSight, playerCenter, playerEye, playerVelocity, targetable } from './queries.ts';
import type { Player } from './types.ts';

interface Skill {
  /** Seconds before reacting to a newly seen target. */
  reaction: number;
  aimError: number;
  turnRate: number;
  aggression: number;
}

const SKILLS: Record<MatchSettings['botSkill'], Skill> = {
  easy: { reaction: 0.7, aimError: 0.14, turnRate: 4, aggression: 0.35 },
  normal: { reaction: 0.4, aimError: 0.07, turnRate: 7, aggression: 0.6 },
  hard: { reaction: 0.22, aimError: 0.03, turnRate: 11, aggression: 0.9 },
};

export const BOT_NAMES = [
  'Praktikant Pesche', 'HR-Heidi', 'Chef Chregu', 'IT-Ivo', 'Buchhalter Beni', 'Marketing-Mia',
  'Scrum-Sven', 'Empfang-Elif', 'Controller Köbi', 'Design-Dana', 'Support-Sämi',
];

export interface BotBrain {
  skill: Skill;
  yaw: number;
  pitch: number;
  target: number;
  seenFor: number;
  path: V3[];
  repath: number;
  slot: number;
  noise: V3;
  noiseTimer: number;
  strafe: number;
  strafeTimer: number;
  fireHeld: number;
  triggerCooldown: number;
  stuck: number;
  last: V3;
  seq: number;
  /** Where to run while holding the golden mug. */
  refuge: V3 | null;
  refugeTime: number;
}

export function createBot(game: { random: () => number }, skill: MatchSettings['botSkill']): { brain: BotBrain; loadout: Loadout } {
  const r = game.random;
  const first = GADGET_IDS[Math.floor(r() * GADGET_IDS.length)]!;
  // Every bot gets at least one direct attack.
  const attacks: GadgetId[] = ['boxer', 'taser', 'extinguisher', 'plunger', 'hammer', 'confetti', 'cake', 'chicken'];
  const others = attacks.filter((g) => g !== first);
  const second = others[Math.floor(r() * others.length)]!;
  return {
    loadout: [first, second],
    brain: {
      skill: SKILLS[skill], yaw: 0, pitch: 0, target: 0, seenFor: 0, path: [], repath: 0, slot: 0,
      noise: v3(), noiseTimer: 0, strafe: 1, strafeTimer: 0, fireHeld: 0, triggerCooldown: 0, stuck: 0, last: v3(), seq: 0, refuge: null, refugeTime: 0,
    },
  };
}

const RANGES: Record<GadgetId, [number, number]> = {
  boxer: [0, 11], taser: [0, 7.5], blower: [0, 7], extinguisher: [0, 5], banana: [2.5, 9], pad: [0, 5], plunger: [4, 15], gravity: [3, 14], stamp: [6, 16], hammer: [0, 2.4], glue: [2.5, 9], confetti: [0, 4.2], cake: [3, 14], chicken: [0, 14],
};

function chooseTarget(game: Game, p: Player): Player | null {
  let best: Player | null = null;
  let bestScore = Infinity;
  const eye = playerEye(p);
  for (const o of game.players.values()) {
    if (o === p || !targetable(o) || allied(game, p.id, o.id)) continue;
    const c = playerCenter(o);
    const score = dist(eye, c) + (hasLineOfSight(game, eye, c) ? 0 : 14) + (o.protection > 0 ? 10 : 0) - (o.id === p.bot!.target ? 3 : 0)
      - (game.mug?.carrier === o.id ? 20 : 0)
      // The deadline goes to whoever has not just had it.
      + (game.deadline?.holder === p.id && game.deadline.blocked === o.id ? 30 : 0)
      - (game.chair?.holder === o.id ? 12 : 0);
    if (score < bestScore) {
      best = o;
      bestScore = score;
    }
  }
  return best;
}

function nearbyProp(game: Game, p: Player, range: number): V3 | null {
  const eye = playerEye(p);
  let best: V3 | null = null;
  let bestD = range;
  for (const prop of game.props.values()) {
    if (prop.gone > 0 || prop.held || prop.mass > game.balance.gadgets.gravity.maxMass) continue;
    const c = prop.body.translation();
    const d = dist(eye, c);
    if (d < bestD && d > 1 && hasLineOfSight(game, eye, c)) {
      best = { ...c };
      bestD = d;
    }
  }
  return best;
}

function nearbyBox(game: Game, pos: V3): V3 | undefined {
  if (game.settings.powerups !== 'on' || game.phase !== 'playing') return undefined;
  return game.map.mystery.find(
    (b, i) => game.boxes[i]! <= 0 && Math.abs(b.y - pos.y) < 0.6 && Math.hypot(b.x - pos.x, b.z - pos.z) < 7 && walkable(game.world, pos, b),
  );
}

/** The waypoint furthest from every opponent. */
function refuge(game: Game, p: Player): V3 {
  const others = [...game.players.values()].filter((o) => o !== p && targetable(o));
  let best = game.map.waypoints[0]!;
  let bestScore = -Infinity;
  for (const spot of game.map.waypoints) {
    const near = others.reduce((min, o) => Math.min(min, dist(spot, o.move)), 40);
    // Far from them, but not at the other end of the building.
    const score = near - dist(spot, p.move) * 0.3 + game.random() * 3;
    if (score > bestScore) {
      best = spot;
      bestScore = score;
    }
  }
  return v3(best.x, best.y, best.z);
}

/** A spot to run to, renewed every few seconds. */
function flee(game: Game, p: Player, bot: BotBrain, dt: number): V3 {
  bot.refugeTime -= dt;
  if (!bot.refuge || bot.refugeTime <= 0 || dist(bot.refuge, p.move) < 1.5) {
    bot.refuge = refuge(game, p);
    bot.refugeTime = 4;
  }
  return bot.refuge;
}

/** Somewhere out of the draught while an airlock near this bot is about to open or open. */
function shelter(game: Game, p: Player, bot: BotBrain): V3 | null {
  const lock = game.airlock;
  // Bots are slow to take the siren seriously, so they can be caught too.
  if (!lock || lock.stage === 'idle' || (lock.stage === 'warn' && lock.left > (bot.skill.aggression > 0.8 ? 0.8 : 0.15))) return null;
  const door = game.map.airlocks![lock.i]!;
  const safe = game.balance.airlock.reach + 1;
  if (Math.hypot(p.move.x - door.x, p.move.z - door.z) > safe) return null;
  let best: V3 | null = null;
  let bestD = Infinity;
  for (const w of game.map.waypoints) {
    if (Math.abs(w.y - p.move.y) > 1 || Math.hypot(w.x - door.x, w.z - door.z) <= safe) continue;
    const d = Math.hypot(w.x - p.move.x, w.z - p.move.z);
    if (d < bestD) {
      bestD = d;
      best = v3(w.x, w.y, w.z);
    }
  }
  return best;
}

/** A step out of the path while the crane load is on its way here. */
function dodge(game: Game, p: Player, bot: BotBrain): V3 | null {
  const swing = game.map.swing;
  if (!swing || p.move.y > 2.5 || Math.abs(p.move.x - swing.x) > swing.radius + 1.2) return null;
  // Careless bots look up late, if at all.
  const lookAhead = bot.skill.aggression > 0.8 ? 0.7 : bot.skill.aggression > 0.5 ? 0.45 : 0.2;
  for (let t = 0; t <= lookAhead; t += 0.1) {
    const load = swingAt(swing, game.time + t).pos;
    if (load.y < 3.2 && Math.abs(load.z - p.move.z) < swing.radius + 0.8) {
      const side = p.move.x < swing.x ? -1 : 1;
      return v3(swing.x + side * (swing.radius + 2), p.move.y, p.move.z);
    }
  }
  return null;
}

/** Büroball: where to stand to push the ball towards the other goal. */
function onTheBall(game: Game, p: Player): { ball: V3; goal: V3; behind: boolean; spot: V3 } | null {
  const state = game.ball;
  const prop = state && state.pause <= 0 ? game.props.get(state.prop) : undefined;
  // Two out of three go for the ball, the rest keep the others busy.
  if (!prop || p.team < 0 || p.id % 3 === 0) return null;
  const ball = { ...prop.body.translation() };
  const goal = game.map.ball.goals[p.team === 0 ? 1 : 0];
  const dx = goal.x - ball.x;
  const dz = goal.z - ball.z;
  const length = Math.hypot(dx, dz) || 1;
  const along = ((ball.x - p.move.x) * dx + (ball.z - p.move.z) * dz) / length;
  const behind = along > 0.5;
  // From the wrong side: walk around, not into it.
  const aside = (ball.x - p.move.x) * dz - (ball.z - p.move.z) * dx > 0 ? -1 : 1;
  const spot = behind
    ? v3(ball.x + (dx / length) * 0.5, p.move.y, ball.z + (dz / length) * 0.5)
    : v3(ball.x - (dx / length) * 2 + (dz / length) * 1.6 * aside, p.move.y, ball.z - (dz / length) * 2 - (dx / length) * 1.6 * aside);
  return { ball, goal: v3(goal.x, goal.y, goal.z), behind, spot };
}

/** Where the mode wants this bot, if that matters more than the nearest opponent. */
function objectiveOf(game: Game, p: Player, bot: BotBrain, dt: number): V3 | null {
  if (game.phase !== 'playing') return null;
  const away = shelter(game, p, bot) ?? dodge(game, p, bot);
  if (away) return away;
  if (game.chair) return v3(game.chair.pos.x, game.chair.pos.y, game.chair.pos.z);
  const deadline = game.deadline;
  if (deadline) {
    const holder = game.players.get(deadline.holder);
    if (!holder) return null;
    // Whoever has it runs somebody down; the others keep away.
    if (holder === p) {
      const victim = game.players.get(bot.target);
      return victim && targetable(victim) ? v3(victim.move.x, victim.move.y, victim.move.z) : null;
    }
    return dist(holder.move, p.move) < 11 ? flee(game, p, bot, dt) : null;
  }
  const mug = game.mug;
  if (!mug) return null;
  if (mug.carrier === p.id) return flee(game, p, bot, dt);
  // Fetch a free mug; a carried one is chased as the preferred target.
  return mug.carrier ? null : v3(mug.pos.x, mug.pos.y, mug.pos.z);
}

/** Produces one input per tick, exactly like a human client would. */
export function think(game: Game, p: Player, bot: BotBrain, dt: number): InputCmd {
  const r = game.random;
  let buttons = 0;
  bot.seq++;
  bot.triggerCooldown -= dt;
  bot.strafeTimer -= dt;
  bot.noiseTimer -= dt;
  bot.repath -= dt;
  const command = (): InputCmd => ({ seq: bot.seq, buttons, yaw: bot.yaw, pitch: bot.pitch, slot: bot.slot, viewTime: game.time - 0.05 });

  if (!p.alive) {
    // Poltergeists pick somebody to annoy.
    if (game.isPoltergeist(p) && p.hauntCd <= 0 && r() < 0.01) {
      const alive = [...game.players.values()].filter(targetable);
      const victim = alive[Math.floor(r() * alive.length)];
      if (victim) game.haunt(p.id, victim.id);
    }
    return command();
  }
  // Showing off: stand still and enjoy it.
  if (p.emote && !p.ragdoll) return command();
  if (p.ragdoll) {
    if (r() < 0.05) buttons |= Button.Jump;
    return command();
  }

  const target = chooseTarget(game, p);
  const eye = playerEye(p);
  const pos = v3(p.move.x, p.move.y, p.move.z);
  if (!target) return command();
  if (target.id !== bot.target) {
    bot.target = target.id;
    bot.seenFor = 0;
    bot.repath = 0;
  }
  const targetPoint = playerCenter(target);
  const distance = dist(eye, targetPoint);
  const visible = hasLineOfSight(game, eye, targetPoint);
  bot.seenFor = visible ? bot.seenFor + dt : 0;

  if (bot.noiseTimer <= 0) {
    bot.noiseTimer = 0.35 + r() * 0.4;
    bot.noise = v3((r() - 0.5) * 2, (r() - 0.5) * 2, (r() - 0.5) * 2);
  }
  if (bot.strafeTimer <= 0) {
    bot.strafeTimer = 0.4 + r() * 1.1;
    bot.strafe = r() < 0.5 ? -1 : 1;
  }

  // Pick the gadget that suits the distance and is ready.
  // Some modes hand out a single tool.
  if (bot.slot >= p.gadgets.length) bot.slot = 0;
  const usable = (slot: number): boolean => {
    const g = p.gadgets[slot];
    if (!g) return false;
    const [min, max] = RANGES[g.id];
    return g.cd <= 0 && g.charges > 0 && g.locked <= 0 && distance >= min && distance <= max;
  };
  if (p.carry === 0 && bot.fireHeld <= 0 && !usable(bot.slot) && usable(1 - bot.slot)) bot.slot = 1 - bot.slot;
  const gadget = p.gadgets[bot.slot]!.id;

  // Aim, with lead for projectiles and some human error.
  const play = game.phase === 'playing' ? onTheBall(game, p) : null;
  let aim = targetPoint;
  let fetching = false;
  if (gadget === 'gravity' && !p.carry && p.gadgets[bot.slot]!.cd <= 0) {
    const prop = nearbyProp(game, p, 12);
    if (prop) {
      aim = prop;
      fetching = true;
    }
  }
  if (!fetching) {
    const speed = gadget === 'boxer' ? game.balance.gadgets.boxer.projectileSpeed
      : gadget === 'plunger' ? game.balance.gadgets.plunger.projectileSpeed
      : gadget === 'stamp' ? game.balance.gadgets.stamp.projectileSpeed
      : gadget === 'cake' || gadget === 'chicken' ? game.balance.gadgets[gadget].projectileSpeed : p.carry ? 22 : 0;
    const v = playerVelocity(target);
    const lead = speed ? distance / speed : 0;
    aim = v3(targetPoint.x + v.x * lead, targetPoint.y + (target.ragdoll ? v.y * lead * 0.5 : 0), targetPoint.z + v.z * lead);
    if (gadget === 'banana' || gadget === 'pad' || gadget === 'glue') aim = v3(aim.x, target.move.y + (gadget === 'pad' ? 0 : 0.8), aim.z);
    if (gadget === 'gravity' && p.carry) aim.y += distance * 0.03;
    // Lobbed things drop on the way; aim that much higher (the cake is already thrown a little upwards).
    if (gadget === 'cake' || gadget === 'chicken') {
      const g = game.balance.gadgets[gadget];
      aim.y += 0.5 * g.gravity * lead * lead - ('loft' in g ? g.loft * lead : 0);
    }
  }
  // Shots at the ball only make sense with something that pushes it forward.
  const ballRange = play ? dist(eye, play.ball) : Infinity;
  const pushes = gadget === 'confetti' || gadget === 'cake' || gadget === 'chicken' || gadget === 'boxer' || gadget === 'hammer' || gadget === 'blower' || gadget === 'extinguisher' || gadget === 'gravity';
  const strikes = !!play && play.behind && ballRange < 7 && hasLineOfSight(game, eye, play.ball);
  if (strikes) {
    aim = play!.ball;
    fetching = false;
  }
  const error = bot.skill.aimError * (fetching ? 0.2 : 1);
  const wantYaw = yawTowards(eye, aim) + bot.noise.x * error;
  const wantPitch = clamp(Math.atan2(aim.y - eye.y, Math.hypot(aim.x - eye.x, aim.z - eye.z)) + bot.noise.y * error, -1.5, 1.5);

  // Navigate: straight when the way is clear, otherwise along waypoints.
  const objective = objectiveOf(game, p, bot, dt) ?? play?.spot ?? null;
  let goal = objective ?? v3(target.move.x, target.move.y, target.move.z);
  const direct = (objective !== null || visible) && walkable(game.world, pos, goal);
  if (!direct) {
    if (bot.repath <= 0) {
      bot.repath = 1 + r() * 0.5;
      bot.path = findPath(navGraph(game.map, game.world), pos, goal);
    }
    while (bot.path.length > 1 && Math.hypot(bot.path[0]!.x - pos.x, bot.path[0]!.z - pos.z) < 0.8 && Math.abs(bot.path[0]!.y - pos.y) < 1.3) bot.path.shift();
    goal = bot.path[0] ?? goal;
  } else {
    bot.path = [];
  }

  const engaging = visible && distance < 16 && bot.seenFor > bot.skill.reaction;
  const lookYaw = strikes || (!play && visible && distance < 18) ? wantYaw : yawTowards(pos, goal);
  const turn = clamp(bot.skill.turnRate * dt, 0, 1);
  bot.yaw = lerpAngle(bot.yaw, lookYaw, turn);
  bot.pitch += ((visible || strikes ? wantPitch : 0) - bot.pitch) * turn;

  // A mystery box around the corner is too tempting to ignore.
  const box = p.power || objective ? undefined : nearbyBox(game, pos);
  if (box) goal = box;

  // Movement relative to the world, converted to keys relative to the view.
  const toGoal = { x: goal.x - pos.x, z: goal.z - pos.z };
  const gl = Math.hypot(toGoal.x, toGoal.z) || 1;
  let mx = toGoal.x / gl;
  let mz = toGoal.z / gl;
  const preferred = gadget === 'hammer' ? 1.2 : gadget === 'blower' || gadget === 'extinguisher' ? 2.5 : gadget === 'taser' ? 4 : 5.5;
  if (!box && !objective && direct && distance < preferred + 1) {
    const back = distance < preferred - 1.5 ? -0.6 : 0.15;
    const side = bot.strafe * 0.9;
    const nx = mx * back - mz * side;
    const nz = mz * back + mx * side;
    mx = nx;
    mz = nz;
  }
  // Do not walk off ledges or into the shaft.
  const ahead = 1.1;
  if (p.move.ground && !hasFloor(game.world, pos.x + mx * ahead, pos.y, pos.z + mz * ahead)) {
    bot.strafe *= -1;
    const ok = [[-mz, mx], [mz, -mx], [-mx, -mz]].find(([x, z]) => hasFloor(game.world, pos.x + x! * ahead, pos.y, pos.z + z! * ahead));
    mx = ok?.[0] ?? 0;
    mz = ok?.[1] ?? 0;
  }
  const sin = Math.sin(bot.yaw);
  const cos = Math.cos(bot.yaw);
  const forward = -sin * mx - cos * mz;
  const side = cos * mx - sin * mz;
  if (forward > 0.35) buttons |= Button.Forward;
  if (forward < -0.35) buttons |= Button.Back;
  if (side > 0.35) buttons |= Button.Right;
  if (side < -0.35) buttons |= Button.Left;
  if ((play ? ballRange > 5 : distance > 9) && bot.skill.aggression > 0.5) buttons |= Button.Sprint;

  // Unstick: jump and recompute.
  const moved = Math.hypot(pos.x - bot.last.x, pos.z - bot.last.z);
  bot.last = pos;
  bot.stuck = buttons & 15 && moved < 0.02 ? bot.stuck + dt : 0;
  if (bot.stuck > 0.4) {
    buttons |= Button.Jump;
    if (bot.stuck > 1.4) {
      bot.stuck = 0;
      bot.repath = 0;
      bot.strafe *= -1;
    }
  }
  if (engaging && r() < 0.008) buttons |= Button.Jump;

  // Attack.
  if (strikes && !p.carry) {
    const facing = Math.abs(Math.sin((bot.yaw - wantYaw) / 2)) < 0.12;
    if (facing && ballRange < game.balance.hands.shoveRange && p.shoveCd <= 0) buttons |= Button.Shove;
    const [min, max] = RANGES[gadget];
    const state = p.gadgets[bot.slot]!;
    if (facing && pushes && state.cd <= 0 && state.charges > 0 && state.locked <= 0 && ballRange >= min && ballRange <= max && bot.triggerCooldown <= 0) {
      buttons |= Button.Fire;
      bot.triggerCooldown = 0.5 + (1 - bot.skill.aggression);
    }
    return command();
  }
  const aimed = Math.abs(lerpAngle(bot.yaw, wantYaw, 1) - bot.yaw) < 0.16 && Math.abs(bot.pitch - wantPitch) < 0.2;
  const onTarget = aimed || Math.abs(Math.sin((bot.yaw - wantYaw) / 2)) < 0.09;
  if (p.carry && p.carryMode === 'hands') {
    // Hands: charge a bit, then release.
    if (bot.fireHeld > 0) {
      bot.fireHeld -= dt;
      if (bot.fireHeld > 0) buttons |= Button.Fire;
    } else if (engaging && onTarget && bot.triggerCooldown <= 0) {
      bot.fireHeld = 0.25 + r() * 0.35;
      bot.triggerCooldown = 1;
      buttons |= Button.Fire;
    }
    return command();
  }
  if (bot.fireHeld > 0) {
    bot.fireHeld -= dt;
    buttons |= Button.Fire;
    return command();
  }
  if (engaging && distance < game.balance.hands.shoveRange && p.shoveCd <= 0 && r() < 0.08) buttons |= Button.Shove;
  if (fetching) {
    if (onTarget && bot.triggerCooldown <= 0) {
      buttons |= Button.Fire;
      bot.triggerCooldown = 0.7;
    }
  } else if (engaging && onTarget && bot.triggerCooldown <= 0 && usable(bot.slot) && target.protection <= 0) {
    if (gadget !== 'gravity' || p.carry) {
      buttons |= Button.Fire;
      bot.triggerCooldown = 0.25 + (1 - bot.skill.aggression) * 1.2 + r() * 0.4;
      if (gadget === 'blower') bot.fireHeld = 0.6 + r() * 0.8;
    }
  } else if (!p.carry && visible && distance < 8 && r() < 0.01) {
    buttons |= Button.Use;
  }
  return command();
}
