import { CollisionWorld } from '../world.ts';
import { office } from './office.ts';
import type { GameMap } from './types.ts';

/** Register new arenas here. */
export const MAPS: Record<string, GameMap> = { office };

export const getMap = (id: string): GameMap => MAPS[id] ?? office;

export const createCollisionWorld = (map: GameMap): CollisionWorld => new CollisionWorld([...map.boxes, ...map.glass]);
