import { MAPS } from '../../shared/maps/index.ts';
import { MODE_IDS } from '../../shared/protocol.ts';
import type { ModeId, RoundChoice } from '../../shared/protocol.ts';

/*
 * The party playlist: what could come next, and which of it the vote picked.
 */

export const VOTE_OPTIONS = 3;

function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
}

/**
 * Three different modes on three different arenas. Never the ones just played,
 * and modes that have not been on yet come first.
 */
export function suggest(random: () => number, played: readonly ModeId[], currentMap: string): RoundChoice[] {
  const last = played.at(-1);
  const modes = shuffle(MODE_IDS.filter((id) => id !== last), random)
    .sort((a, b) => played.filter((m) => m === a).length - played.filter((m) => m === b).length);
  const maps = shuffle(Object.keys(MAPS).filter((id) => id !== currentMap), random);
  return Array.from({ length: VOTE_OPTIONS }, (_, i) => ({ mode: modes[i]!, mapId: maps[i % maps.length]! }));
}

/** The option with the most votes; ties and silence are settled by luck. */
export function tally(random: () => number, counts: readonly number[]): number {
  const top = Math.max(...counts);
  const best = counts.flatMap((n, i) => (n === top ? [i] : []));
  return best[Math.floor(random() * best.length)]!;
}
