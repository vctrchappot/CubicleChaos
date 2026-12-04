import type { V3 } from '../../../shared/math.ts';
import type { Game } from '../game.ts';
import type { GadgetRuntime, Player } from '../types.ts';

export interface GadgetContext {
  game: Game;
  player: Player;
  state: GadgetRuntime;
  /** Fire button is down. */
  held: boolean;
  /** Fire button went down with this input. */
  pressed: boolean;
  dt: number;
  eye: V3;
  dir: V3;
  /** Server time of the world the player was seeing. */
  viewTime: number;
}

/**
 * One gadget. `use` is called once per input while the gadget is selected;
 * cooldowns, charges and heat are ticked down by the game.
 */
export interface GadgetBehaviour {
  maxCharges?: (game: Game) => number;
  rechargeTime?: (game: Game) => number;
  /** The aim assist effect may bend the direction. */
  assisted?: boolean;
  use(ctx: GadgetContext): void;
}
