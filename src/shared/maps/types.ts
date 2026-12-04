import type { PropType } from '../content.ts';
import type { V3 } from '../math.ts';
import type { Box } from '../world.ts';

export type Material =
  | 'floor' | 'carpet' | 'wall' | 'trim' | 'desk' | 'partition' | 'stair' | 'ceiling'
  | 'counter' | 'rack' | 'metal' | 'hazard' | 'terrace' | 'wood' | 'sofa' | 'accent' | 'court' | 'mat' | 'line';

export interface MapBox extends Box {
  mat: Material;
  /** Collides but is not drawn, because a furniture model stands in its place. */
  hidden?: boolean;
}

export interface GlassPane extends Box {
  glass: number;
}

/** A door to the outside that opens now and then. */
export interface Airlock extends V3 {
  name: string;
  /** The pane that is the door. */
  pane: number;
  /** Which way is out. */
  dx: number;
  dz: number;
  w: number;
  h: number;
}

export interface PropSpawn {
  type: PropType;
  /** Position of the prop's centre. */
  x: number; y: number; z: number;
  yaw: number;
}

export interface SpawnPoint extends V3 {
  yaw: number;
}

export interface LaunchPad extends V3 {
  radius: number;
  speed: number;
}

export interface Waypoint extends V3 {
  /** Explicit links (stairs, jumps) in addition to automatic ones. */
  links?: number[];
}

export interface Decoration {
  kind: 'lamp' | 'sign' | 'whiteboard' | 'model' | 'hoop' | 'city' | 'poster' | 'beam' | 'duct' | 'pit' | 'reactor' | 'space' | 'site' | 'logo';
  x: number; y: number; z: number;
  w?: number; h?: number; d?: number;
  /** Facing. For signs 0 faces +Z; for models 0 keeps the imported orientation. */
  yaw?: number;
  text?: string;
  /** Name inside assets/models.bin. With w, h and d it is stretched to that volume. */
  model?: string;
  /** Models only: y is the surface the model stands on, not its centre. */
  stand?: boolean;
  /** Models only: tilt around X before turning, e.g. to lay a panel flat. */
  pitch?: number;
  /** Paper colour of a poster. */
  color?: string;
}

/** A Büroball goal: the middle of its mouth on the floor and the way into the field. */
export interface Goal extends V3 {
  nx: number;
  nz: number;
  w: number;
  h: number;
}

/** Where Büroball is played on this arena. Team 0 defends the first goal. */
export interface BallField {
  spawn: V3;
  goals: [Goal, Goal];
}

/** A load on a rope that swings along Z and sweeps away whoever is in the path. */
export interface Swing {
  /** The pivot at the top. */
  x: number; y: number; z: number;
  length: number;
  /** Largest angle from vertical, in radians. */
  amplitude: number;
  /** Seconds for one full swing there and back. */
  period: number;
  radius: number;
}

/** Everything that makes up an arena. New maps only need to provide this. */
export interface GameMap {
  id: string;
  name: string;
  /** Falling below this height eliminates a player. */
  killY: number;
  /** Where players are allowed to be (feet position). Staying outside eliminates. */
  playable: Box[];
  /** Per-map tint of the box materials. */
  colors: Partial<Record<Material, string>>;
  boxes: MapBox[];
  glass: GlassPane[];
  airlocks?: Airlock[];
  props: PropSpawn[];
  spawns: SpawnPoint[];
  pads: LaunchPad[];
  coffee: V3[];
  /** Home of the golden mug. */
  goal: V3;
  /** Places where mystery boxes appear. */
  mystery: V3[];
  ball: BallField;
  swing?: Swing;
  waypoints: Waypoint[];
  decorations: Decoration[];
}
