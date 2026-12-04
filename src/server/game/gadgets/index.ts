import type { GadgetId } from '../../../shared/content.ts';
import { banana } from './banana.ts';
import { blower } from './blower.ts';
import { boxer } from './boxer.ts';
import { cake } from './cake.ts';
import { chicken } from './chicken.ts';
import { confetti } from './confetti.ts';
import { extinguisher } from './extinguisher.ts';
import { glue } from './glue.ts';
import { gravity } from './gravity.ts';
import { hammer } from './hammer.ts';
import { pad } from './pad.ts';
import { plunger } from './plunger.ts';
import { stamp } from './stamp.ts';
import { taser } from './taser.ts';
import type { GadgetBehaviour } from './types.ts';

/** Register new gadgets here, in shared/content.ts and in config/balance.json. */
export const GADGET_BEHAVIOURS: Record<GadgetId, GadgetBehaviour> = {
  boxer, taser, blower, extinguisher, banana, pad, plunger, gravity, stamp, hammer, glue, confetti, cake, chicken,
};
