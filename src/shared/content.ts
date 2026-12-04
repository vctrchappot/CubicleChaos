/* Static descriptions of gadgets and props. Numbers live in config/balance.json. */

export const GADGET_IDS = ['boxer', 'taser', 'blower', 'extinguisher', 'banana', 'pad', 'plunger', 'gravity', 'stamp', 'hammer', 'glue', 'confetti', 'cake', 'chicken'] as const;
export type GadgetId = (typeof GADGET_IDS)[number];

export interface GadgetInfo {
  name: string;
  tagline: string;
  counter: string;
  color: string;
}

export const GADGETS: Record<GadgetId, GadgetInfo> = {
  boxer: { name: 'Faust­werfer', tagline: 'Schleudert Kollegen durch den Raum.', counter: 'Sichtbares Projektil: ausweichen oder wegpusten.', color: '#e5484d' },
  taser: { name: 'Taser', tagline: 'Zapp! Ab an die Decke.', counter: 'Kurze Reichweite, hörbares Aufladen, lange Abklingzeit.', color: '#f5d90a' },
  blower: { name: 'Laubbläser', tagline: 'Pustet alles weg. Auch Projektile.', counter: 'Kein Schaden und überhitzt schnell.', color: '#30a46c' },
  extinguisher: { name: 'Feuerlöscher', tagline: 'Stösst weg. Der Rückstoss trägt dich.', counter: 'Nur 3 Ladungen, kurze Reichweite.', color: '#f76b15' },
  banana: { name: 'Bananen­schale', tagline: 'Der Klassiker. Immer lustig.', counter: 'Drüberspringen oder geduckt darüberschleichen.', color: '#ffc53d' },
  pad: { name: 'Sprungkissen', tagline: 'Abkürzung, Falle und Katapult.', counter: 'Gut sichtbar, nur eines gleichzeitig.', color: '#8e4ec6' },
  plunger: { name: 'Pümpel-Harpune', tagline: 'Zieht dich hin oder andere her.', counter: 'Muss genau treffen.', color: '#0090ff' },
  gravity: { name: 'Gravi-Sauger', tagline: 'Möbel greifen und abfeuern.', counter: 'Ohne Gegenstand wirkungslos.', color: '#12a594' },
  stamp: { name: 'Versetzungs­stempel', tagline: 'Tauscht den Platz mit dem Getroffenen. Auch im freien Fall.', counter: 'Sichtbares Projektil, macht keinen Schaden.', color: '#e93d82' },
  hammer: { name: 'Quietsch­hammer', tagline: 'Quietsch! Wer nah steht, liegt.', counter: 'Nur aus der Nähe, holt hörbar aus.', color: '#d6409f' },
  glue: { name: 'Leimtube', tagline: 'Klebrige Pfütze: kaum Tempo, kein Sprung.', counter: 'Gut sichtbar, klebt auch dich fest. Rauspusten lassen hilft.', color: '#ad7f58' },
  confetti: { name: 'Konfetti­kanone', tagline: 'Rumms! Der Rückstoss katapultiert auch dich.', counter: 'Nur aus der Nähe stark, lange Nachladezeit.', color: '#ff5fa2' },
  cake: { name: 'Torten­werfer', tagline: 'Klatsch! Sahne im Gesicht, Sicht weg.', counter: 'Fliegt im Bogen: ausweichen oder wegpusten.', color: '#ff9f7a' },
  chicken: { name: 'Hühner­schleuder', tagline: 'Gummihuhn mit Abpraller. Auch um die Ecke.', counter: 'Gut hör- und sichtbar: ausweichen oder wegpusten.', color: '#ffe066' },
};

/** Karriereleiter: the tool of each step, from the first to the last. */
export const LADDER: readonly GadgetId[] = ['boxer', 'confetti', 'taser', 'chicken', 'hammer', 'cake', 'plunger', 'gravity', 'banana'];
/** Werkzeugwechsel draws from these. */
export const SHUFFLE_TOOLS: readonly GadgetId[] = ['boxer', 'taser', 'hammer', 'extinguisher', 'blower', 'banana', 'plunger', 'gravity', 'confetti', 'cake', 'chicken'];

export const PROP_TYPES = ['chair', 'monitor', 'printer', 'box', 'plant', 'cooler', 'coffeemaker', 'bin', 'ball', 'gascan', 'bigball'] as const;
export type PropType = (typeof PROP_TYPES)[number];

export type PropShape =
  | { kind: 'box'; hx: number; hy: number; hz: number }
  | { kind: 'cylinder'; hh: number; r: number }
  | { kind: 'ball'; r: number };

export const PROP_SHAPES: Record<PropType, PropShape> = {
  chair: { kind: 'box', hx: 0.3, hy: 0.5, hz: 0.3 },
  monitor: { kind: 'box', hx: 0.38, hy: 0.27, hz: 0.1 },
  printer: { kind: 'box', hx: 0.45, hy: 0.3, hz: 0.35 },
  box: { kind: 'box', hx: 0.28, hy: 0.25, hz: 0.28 },
  plant: { kind: 'cylinder', hh: 0.45, r: 0.3 },
  cooler: { kind: 'cylinder', hh: 0.65, r: 0.28 },
  coffeemaker: { kind: 'box', hx: 0.22, hy: 0.28, hz: 0.2 },
  bin: { kind: 'cylinder', hh: 0.28, r: 0.2 },
  ball: { kind: 'ball', r: 0.4 },
  gascan: { kind: 'cylinder', hh: 0.45, r: 0.2 },
  /** Only in Büroball. */
  bigball: { kind: 'ball', r: 0.8 },
};

export const propRadius = (type: PropType): number => {
  const s = PROP_SHAPES[type];
  if (s.kind === 'ball') return s.r;
  if (s.kind === 'cylinder') return Math.max(s.r, s.hh * 0.75);
  return (s.hx + s.hy + s.hz) / 3 + 0.05;
};

export const PROP_HALF_HEIGHT = (type: PropType): number => {
  const s = PROP_SHAPES[type];
  return s.kind === 'ball' ? s.r : s.kind === 'cylinder' ? s.hh : s.hy;
};

/** Office and school types. The meshes are imported as `fig-<id>-<part>`. */
export const FIGURE_IDS = ['chefin', 'chef', 'it', 'praktikantin', 'lehrerin', 'hauswart', 'aufsicht', 'roboter'] as const;
export type FigureId = (typeof FIGURE_IDS)[number];
export const FIGURES: Record<FigureId, string> = {
  chefin: 'Chefin', chef: 'Abteilungs­leiter', it: 'IT-Nerd', praktikantin: 'Praktikantin',
  lehrerin: 'Lehrerin', hauswart: 'Hauswart', aufsicht: 'Pausen­aufsicht', roboter: 'Büroroboter',
};
export const isFigure = (value: unknown): value is FigureId => (FIGURE_IDS as readonly unknown[]).includes(value);

/** The two sides in team mode. */
export const TEAMS = [
  { name: 'Rot', color: '#e5484d', tag: '#ffb0b3' },
  { name: 'Blau', color: '#0090ff', tag: '#a8d8ff' },
] as const;

export const PLAYER_COLORS = [
  '#e5484d', '#0090ff', '#30a46c', '#ffc53d', '#8e4ec6', '#f76b15',
  '#00a2c7', '#e93d82', '#99d52a', '#d6409f', '#ad7f58', '#8b8d98',
];
