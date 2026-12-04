import type { GadgetId } from '../../../shared/content.ts';
import { banana } from './banana.ts';
import { blower } from './blower.ts';
import { boxer } from './boxer.ts';
import { extinguisher } from './extinguisher.ts';
import { gravity } from './gravity.ts';
import { pad } from './pad.ts';
import { plunger } from './plunger.ts';
import { taser } from './taser.ts';
import type { GadgetBehaviour } from './types.ts';

/** Register new gadgets here, in shared/content.ts and in config/balance.json. */
export const GADGET_BEHAVIOURS: Record<GadgetId, GadgetBehaviour> = {
  boxer, taser, blower, extinguisher, banana, pad, plunger, gravity,
};
