/*
 * Which recorded sounds and music tracks ship with the game (all CC0, see
 * CREDITS.md). tools/import-audio.mjs puts the files into assets/audio.
 */

export interface Sample {
  /** Variants: audio/sfx/<name>-0.ogg to -(n-1).ogg, one is picked at random. */
  n: number;
  gain: number;
  /** Plays on top of the synthesised effect instead of replacing it. */
  layer?: boolean;
  /** Jingles keep their pitch; everything else varies a little. */
  tuned?: boolean;
}

export const SAMPLES: Record<string, Sample> = {
  punch: { n: 4, gain: 0.8 },
  bonk: { n: 4, gain: 0.55 },
  land: { n: 2, gain: 0.35 },
  glass: { n: 3, gain: 0.6 },
  boom: { n: 2, gain: 0.55, layer: true },
  clang: { n: 2, gain: 0.9 },
  door: { n: 2, gain: 0.5, layer: true },
  deflect: { n: 3, gain: 0.35 },
  grab: { n: 1, gain: 0.35 },
  'step-carpet': { n: 4, gain: 0.2 },
  'step-wood': { n: 4, gain: 0.18 },
  'step-concrete': { n: 4, gain: 0.18 },
  'step-grass': { n: 4, gain: 0.22 },
  uiclick: { n: 2, gain: 0.4 },
  join: { n: 1, gain: 0.35 },
  box: { n: 1, gain: 0.35, layer: true },
  swap: { n: 2, gain: 0.35, layer: true },
  gravity: { n: 1, gain: 0.3, layer: true },
  spawn: { n: 1, gain: 0.22 },
  goal: { n: 1, gain: 0.55, layer: true, tuned: true },
  roundend: { n: 3, gain: 0.55, tuned: true },
  champion: { n: 1, gain: 0.65, tuned: true },
};

/** audio/music/<track>.ogg */
export const TRACKS = ['lobby', 'round1', 'round2', 'ball'] as const;
export type Track = (typeof TRACKS)[number];
