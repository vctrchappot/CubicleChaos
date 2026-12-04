import type { Balance } from './balance.ts';

/* Random twists that apply to one round. Numbers live in config/balance.json. */

export const EVENTS = {
  lowgravity: { name: 'Mondschwerkraft', hint: 'Alles fliegt weiter und fällt langsamer.' },
  bananas: { name: 'Bananenregen', hint: 'Augen auf den Boden!' },
  slippery: { name: 'Frisch gebohnert', hint: 'Bremsen ist Glückssache.' },
  turbo: { name: 'Espresso für alle', hint: 'Alle sind viel schneller.' },
  bouncy: { name: 'Gummiball-Büro', hint: 'Jeder Treffer schleudert viel weiter.' },
  bigheads: { name: 'Dicke Köpfe', hint: 'Zu viel Lob von oben.' },
  blackout: { name: 'Stromausfall', hint: 'Taschenlampen an!' },
} as const;

export type EventId = keyof typeof EVENTS;
export const EVENT_IDS = Object.keys(EVENTS) as EventId[];

/** Movement values for a round; used by the server and by client prediction. */
export function movementFor(balance: Balance, event: EventId | null): Balance['movement'] {
  const m = balance.movement;
  const e = balance.events;
  if (event === 'lowgravity') return { ...m, gravity: m.gravity * e.lowGravityScale };
  if (event === 'turbo') {
    return { ...m, walkSpeed: m.walkSpeed * e.turboSpeed, sprintSpeed: m.sprintSpeed * e.turboSpeed, crouchSpeed: m.crouchSpeed * e.turboSpeed, slideSpeed: m.slideSpeed * e.turboSpeed };
  }
  if (event === 'slippery') return { ...m, grip: 0, friction: m.friction * e.slipperyFriction, groundAccel: m.groundAccel * e.slipperyAccel };
  return m;
}
