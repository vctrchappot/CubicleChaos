import type { ModeId } from '../../../shared/protocol.ts';
import { ball } from './ball.ts';
import { chair } from './chair.ts';
import { deadline } from './deadline.ts';
import { ffa } from './ffa.ts';
import { ladder } from './ladder.ts';
import { lms } from './lms.ts';
import { mug } from './mug.ts';
import { shuffle } from './shuffle.ts';
import { teams } from './teams.ts';
import type { GameMode } from './types.ts';

/** Register new game modes here. */
export const MODES: Record<ModeId, GameMode> = { ffa, lms, teams, mug, chair, deadline, ball, ladder, shuffle };
export type { GameMode };
