import type { Balance } from '../shared/balance.ts';
import { MAPS, createCollisionWorld } from '../shared/maps/index.ts';
import { navGraph } from './game/nav.ts';
import { Room } from './room.ts';

/*
 * Done once before anyone can connect: the physics engine compiles itself on first use
 * and the bots' routes are worked out on demand. Without this, the first moments of the
 * first match stutter.
 */
export function warmUp(balance: Balance): void {
  for (const [mapId, map] of Object.entries(MAPS)) {
    navGraph(map, createCollisionWorld(map));
    const room = new Room(balance, [], false);
    room.updateSettings({ kind: 'custom', mode: 'ffa', mapId, bots: 6 });
    room.startMatch(1);
    for (let tick = 0; tick < 30; tick++) room.tick();
    room.endMatch();
  }
}
