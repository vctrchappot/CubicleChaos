import type { GameMap } from '../../shared/maps/types.ts';
import type { V3 } from '../../shared/math.ts';
import type { CollisionWorld } from '../../shared/world.ts';

/*
 * Waypoint navigation for bots. Maps only list points; links between points on the
 * same level are derived by checking that one can actually walk the straight line.
 */

export interface NavGraph {
  points: V3[];
  links: number[][];
}

const cache = new WeakMap<GameMap, NavGraph>();

/** Is there floor under the point, within `drop` metres? */
export function hasFloor(world: CollisionWorld, x: number, y: number, z: number, drop = 4.5): boolean {
  return world.boxes.some(
    (b) => world.isSolid(b) && x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1 && b.y1 <= y + 0.5 && b.y1 >= y - drop,
  );
}

export function walkable(world: CollisionWorld, a: V3, b: V3): boolean {
  if (Math.abs(a.y - b.y) > 0.2) return false;
  const d = Math.hypot(b.x - a.x, b.z - a.z);
  const steps = Math.ceil(d / 0.35);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = a.x + (b.x - a.x) * t;
    const z = a.z + (b.z - a.z) * t;
    if (!hasFloor(world, x, a.y, z, 0.6)) return false;
    // Small sideways margin so paths do not graze furniture.
    if (!world.isFree(x - 0.38, a.y + 0.5, z - 0.38, x + 0.38, a.y + 1.6, z + 0.38)) return false;
  }
  return true;
}

export function navGraph(map: GameMap, world: CollisionWorld): NavGraph {
  let graph = cache.get(map);
  if (graph) return graph;
  const points = map.waypoints.map((w) => ({ x: w.x, y: w.y, z: w.z }));
  const links: number[][] = points.map(() => []);
  const connect = (i: number, j: number) => {
    if (!links[i]!.includes(j)) links[i]!.push(j);
    if (!links[j]!.includes(i)) links[j]!.push(i);
  };
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      if (Math.hypot(points[i]!.x - points[j]!.x, points[i]!.z - points[j]!.z) < 8.5 && walkable(world, points[i]!, points[j]!)) connect(i, j);
    }
    for (const j of map.waypoints[i]!.links ?? []) connect(i, j);
  }
  graph = { points, links };
  cache.set(map, graph);
  return graph;
}

export function nearestPoint(graph: NavGraph, p: V3): number {
  let best = 0;
  let bestD = Infinity;
  graph.points.forEach((q, i) => {
    const d = Math.hypot(q.x - p.x, (q.y - p.y) * 3, q.z - p.z);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}

/** A* over the waypoint graph; returns the points to visit. */
export function findPath(graph: NavGraph, from: V3, to: V3): V3[] {
  const start = nearestPoint(graph, from);
  const goal = nearestPoint(graph, to);
  const h = (i: number) => Math.hypot(graph.points[i]!.x - graph.points[goal]!.x, graph.points[i]!.y - graph.points[goal]!.y, graph.points[i]!.z - graph.points[goal]!.z);
  const open = new Set([start]);
  const cost = new Map([[start, 0]]);
  const parent = new Map<number, number>();
  while (open.size) {
    let current = -1;
    let bestF = Infinity;
    for (const i of open) {
      const f = cost.get(i)! + h(i);
      if (f < bestF) {
        bestF = f;
        current = i;
      }
    }
    if (current === goal) {
      const path = [graph.points[current]!];
      while (parent.has(current)) {
        current = parent.get(current)!;
        path.unshift(graph.points[current]!);
      }
      path.push(to);
      return path;
    }
    open.delete(current);
    for (const next of graph.links[current]!) {
      const a = graph.points[current]!;
      const b = graph.points[next]!;
      const c = cost.get(current)! + Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
      if (c < (cost.get(next) ?? Infinity)) {
        cost.set(next, c);
        parent.set(next, current);
        open.add(next);
      }
    }
  }
  return [to];
}
