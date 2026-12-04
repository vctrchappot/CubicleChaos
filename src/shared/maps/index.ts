import { CollisionWorld } from '../world.ts';
import { construction } from './construction.ts';
import { office } from './office.ts';
import { school } from './school.ts';
import { station } from './station.ts';
import type { GameMap } from './types.ts';

/** Register new arenas here. */
export const MAPS: Record<string, GameMap> = { office, school, station, construction };

/** Lobby choices that are not a single arena. */
export const MAP_ROTATE = 'rotate';
export const MAP_RANDOM = 'random';

export const getMap = (id: string): GameMap => MAPS[id] ?? office;

export const createCollisionWorld = (map: GameMap): CollisionWorld => new CollisionWorld([...map.boxes, ...map.glass]);

/** Whether a player standing at these feet coordinates is within the arena. */
export const insideMap = (map: GameMap, x: number, y: number, z: number): boolean =>
  map.playable.some((b) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1 && z >= b.z0 && z <= b.z1);
