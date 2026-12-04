import type { ModeId } from '../../../shared/protocol.ts';
import { ffa } from './ffa.ts';
import { lms } from './lms.ts';
import { mug } from './mug.ts';
import { teams } from './teams.ts';
import type { GameMode } from './types.ts';

/** Register new game modes here. */
export const MODES: Record<ModeId, GameMode> = { ffa, lms, teams, mug };
export type { GameMode };
