import { PROP_SHAPES } from '../../../shared/content.ts';
import { insideMap } from '../../../shared/maps/index.ts';
import type { Goal } from '../../../shared/maps/types.ts';
import { dist, scale, v3 } from '../../../shared/math.ts';
import type { V3 } from '../../../shared/math.ts';
import { roundPos } from '../combat.ts';
import type { Game } from '../game.ts';
import { resetProp } from '../props.ts';
import type { Prop } from '../types.ts';
import { teams } from './teams.ts';
import type { GameMode } from './types.ts';

export interface BallState {
  /** The ball is an ordinary prop; this is its id. */
  prop: number;
  /** Seconds until the next kick-off after a goal, 0 while in play. */
  pause: number;
  /** Seconds it has not really moved. */
  stuck: number;
  from: V3;
}

const radius = (PROP_SHAPES.bigball as { r: number }).r;

/** Whether the ball has crossed the line between the posts. */
export function inGoal(goal: Goal, at: V3): boolean {
  const depth = (at.x - goal.x) * goal.nx + (at.z - goal.z) * goal.nz;
  const aside = Math.abs((at.x - goal.x) * goal.nz - (at.z - goal.z) * goal.nx);
  return depth < 0 && depth > -2.5 && aside < goal.w / 2 && at.y - goal.y < goal.h;
}

function kickOff(game: Game, state: BallState, ball: Prop): void {
  resetProp(game, ball);
  ball.owner = 0;
  state.pause = 0;
  state.stuck = 0;
  state.from = { ...ball.spawn };
}

function score(game: Game, state: BallState, ball: Prop, team: 0 | 1): void {
  const points = game.balance.ball.goalPoints;
  game.teamScore[team]++;
  game.teamTotal[team]++;
  // The last one to touch it gets the points, unless it was an own goal.
  const last = game.players.get(ball.owner);
  const scorer = last?.team === team ? last : undefined;
  if (scorer) {
    scorer.stats.score += points;
    scorer.stats.roundScore += points;
  }
  state.pause = game.balance.ball.kickoffPause;
  const v = ball.body.linvel();
  ball.body.setLinvel(scale(v, 0.25), true);
  game.emit({ k: 'goal', team, id: scorer?.id ?? 0, pos: roundPos(ball.body.translation()) });
}

/** Büroball: two sides, one very big ball, two goals. Everything that pushes counts. */
export const ball: GameMode = {
  ...teams,
  id: 'ball',
  // Knock-outs are a means here, not the point.
  onKnockOut() {},
  reset(game) {
    const spot = game.map.ball.spawn;
    const prop = game.addProp('bigball', v3(spot.x, spot.y + radius + 0.4, spot.z));
    game.ball = { prop: prop.id, pause: 0, stuck: 0, from: { ...prop.spawn } };
  },
  update(game, dt) {
    const state = game.ball!;
    const item = game.props.get(state.prop)!;
    if (state.pause > 0) {
      state.pause -= dt;
      if (state.pause <= 0) kickOff(game, state, item);
      return;
    }
    const at = item.body.translation();
    // Down a shaft, out of an airlock or over the railing: back to the middle.
    if (item.gone > 0 || !insideMap(game.map, at.x, Math.max(0, at.y - radius), at.z)) {
      kickOff(game, state, item);
      return;
    }
    for (const side of [0, 1] as const) {
      if (!inGoal(game.map.ball.goals[side], at)) continue;
      score(game, state, item, side === 0 ? 1 : 0);
      return;
    }
    if (dist(at, state.from) > 0.6) {
      state.from = { ...at };
      state.stuck = 0;
      return;
    }
    state.stuck += dt;
    if (state.stuck > game.balance.ball.stuckTime && dist(at, item.spawn) > 1.5) kickOff(game, state, item);
  },
};
