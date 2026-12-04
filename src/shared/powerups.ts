import type { Balance } from './balance.ts';

/*
 * Mystery boxes: whoever picks one up gets a random short effect, good or bad.
 * Durations, odds and strengths live in config/balance.json.
 */

export const EFFECTS = {
  steady: { name: 'Standfest', hint: 'Fast kein Rückstoss, kein Umfallen.', color: '#8da4ef', good: true },
  rapid: { name: 'Schnellfeuer', hint: 'Gadgets laden rasend schnell.', color: '#ff8b3d', good: true },
  aim: { name: 'Zielhilfe', hint: 'Deine Gadgets finden ihr Ziel.', color: '#e93d82', good: true },
  invincible: { name: 'Unantastbar', hint: 'Treffer prallen an dir ab. Abstürzen geht trotzdem.', color: '#ffd53d', good: true },
  speed: { name: 'Turbo', hint: 'Viel schneller unterwegs.', color: '#3ddc97', good: true },
  jump: { name: 'Sprungfedern', hint: 'Du springst viel höher.', color: '#5ac8fa', good: true },
  slow: { name: 'Gummibeine', hint: 'Alles geht nur noch zäh voran.', color: '#a18072', good: false },
  light: { name: 'Federleicht', hint: 'Jeder Treffer schleudert dich weit weg.', color: '#e8e8f0', good: false },
  jam: { name: 'Ladehemmung', hint: 'Gadgets laden quälend langsam.', color: '#8b8d98', good: false },
  confused: { name: 'Verdreht', hint: 'Vorne ist hinten, links ist rechts.', color: '#8e4ec6', good: false },
} as const;

export type EffectId = keyof typeof EFFECTS;
export const EFFECT_IDS = Object.keys(EFFECTS) as EffectId[];

export interface EffectTuning {
  duration: number;
  /** Relative odds of rolling this effect, 0 removes it. */
  weight: number;
  speedMul?: number;
  jumpMul?: number;
  knockbackMul?: number;
  /** How fast cooldowns and recharges tick. */
  cooldownRate?: number;
  /** Factor on the leaf blower's heat. */
  heatMul?: number;
}

export const tuningOf = (balance: Balance, effect: EffectId): EffectTuning => balance.powerups.effects[effect];

/** The parts of an effect that change movement; server and prediction both use this. */
export function effectMovement(balance: Balance, effect: EffectId | null): { speedMul: number; jumpMul: number; mirror: boolean } {
  const t = effect ? tuningOf(balance, effect) : null;
  return { speedMul: t?.speedMul ?? 1, jumpMul: t?.jumpMul ?? 1, mirror: effect === 'confused' };
}

/** Picks an effect according to the configured odds. `roll` is in [0, 1). */
export function rollEffect(balance: Balance, roll: number): EffectId {
  const total = EFFECT_IDS.reduce((sum, id) => sum + Math.max(0, tuningOf(balance, id).weight), 0);
  let left = roll * total;
  for (const id of EFFECT_IDS) {
    left -= Math.max(0, tuningOf(balance, id).weight);
    if (left < 0) return id;
  }
  return 'speed';
}
