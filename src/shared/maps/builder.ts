import { PROP_HALF_HEIGHT } from '../content.ts';
import type { PropType } from '../content.ts';
import type { Goal, GameMap, MapBox, Material, Waypoint } from './types.ts';

/** Tiny helper DSL for authoring box-based maps. */
export class MapBuilder {
  readonly map: GameMap;

  constructor(id: string, name: string, killY: number) {
    this.map = { id, name, killY, playable: [], colors: {}, boxes: [], glass: [], props: [], spawns: [], pads: [], coffee: [], goal: { x: 0, y: 0, z: 0 }, mystery: [], waypoints: [], decorations: [],
      ball: { spawn: { x: 0, y: 0, z: 0 }, goals: [{ x: -5, y: 0, z: 0, nx: 1, nz: 0, w: 4, h: 2.4 }, { x: 5, y: 0, z: 0, nx: -1, nz: 0, w: 4, h: 2.4 }] },
    };
  }

  /** Adds a box from its corner ranges. */
  box(mat: Material, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): MapBox {
    const box: MapBox = { mat, x0, x1, y0, y1, z0, z1 };
    this.map.boxes.push(box);
    return box;
  }

  /** A solid box that is shown as an imported furniture model of the same size. */
  furniture(model: string, mat: Material, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, yaw = 0): void {
    this.box(mat, x0, x1, y0, y1, z0, z1).hidden = true;
    this.map.decorations.push({
      kind: 'model', model, yaw,
      x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2,
      w: x1 - x0, h: y1 - y0, d: z1 - z0,
    });
  }

  /** Decoration without collision, centred on the given point. */
  model(model: string, x: number, y: number, z: number, yaw = 0): void {
    this.map.decorations.push({ kind: 'model', model, x, y, z, yaw });
  }

  /** Decoration without collision, standing on the surface at height `y`. */
  stand(model: string, x: number, y: number, z: number, yaw = 0): void {
    this.map.decorations.push({ kind: 'model', model, x, y, z, yaw, stand: true });
  }

  /** Beams under the ceiling and a duct along one side. All out of reach, so nothing collides. */
  roof(halfWidth: number, ceiling: number, beams: readonly number[], ductZ: number): void {
    for (const z of beams) this.map.decorations.push({ kind: 'beam', x: 0, y: ceiling - 0.11, z, w: halfWidth * 2, h: 0.22, d: 0.2 });
    this.map.decorations.push({ kind: 'duct', x: 0, y: ceiling - 0.55, z: ductZ, w: halfWidth * 2 - 0.4 });
  }

  /** The inside of a hole in the floor, given by its edges. */
  pit(x0: number, x1: number, z0: number, z1: number, color: string): void {
    this.map.decorations.push({ kind: 'pit', x: (x0 + x1) / 2, y: -3.5, z: (z0 + z1) / 2, w: x1 - x0, h: 6, d: z1 - z0, color });
  }

  /** Framed poster on a wall; yaw 0 faces +Z. */
  poster(x: number, y: number, z: number, yaw: number, text: string, color: string, w = 1, h = 1.3): void {
    this.map.decorations.push({ kind: 'poster', x, y, z, yaw, text, color, w, h });
  }

  /** The game's logo as a big poster on a wall; yaw 0 faces +Z. */
  logo(x: number, y: number, z: number, yaw: number, w = 2): void {
    this.map.decorations.push({ kind: 'logo', x, y, z, yaw, w });
  }

  /** A run of identical cabinets that fills one collision box, with a worktop on top. */
  cabinets(model: string, x0: number, x1: number, top: number, z0: number, z1: number, yaw = 0): void {
    this.box('counter', x0, x1, 0, top - 0.06, z0, z1).hidden = true;
    this.box('trim', x0 - 0.03, x1 + 0.03, top - 0.06, top, z0 - 0.03, z1 + 0.03);
    const count = Math.max(1, Math.round((x1 - x0) / 0.8));
    const width = (x1 - x0) / count;
    for (let i = 0; i < count; i++) {
      this.map.decorations.push({ kind: 'model', model, yaw, x: x0 + width * (i + 0.5), y: (top - 0.06) / 2, z: (z0 + z1) / 2, w: width, h: top - 0.06, d: z1 - z0 });
    }
  }

  glass(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): void {
    this.map.glass.push({ glass: this.map.glass.length, x0, x1, y0, y1, z0, z1 });
  }

  /** Row of unbreakable panes with posts, along X (`axis` = 'x') or Z. */
  window(axis: 'x' | 'z', from: number, to: number, at: number, y0: number, y1: number, paneWidth: number): void {
    const first = this.map.glass.length;
    this.glassRow(axis, from, to, at, y0, y1, paneWidth, 0.24, 0.12);
    for (const pane of this.map.glass.slice(first)) pane.armored = true;
  }

  /** A sliding door into the open; `out` is the direction (+1 or -1) across the wall. */
  airlock(name: string, axis: 'x' | 'z', from: number, to: number, at: number, height: number, out: number): void {
    const pane = this.map.glass.length;
    if (axis === 'x') this.glass(from, to, 0, height, at - 0.06, at + 0.06);
    else this.glass(at - 0.06, at + 0.06, 0, height, from, to);
    this.map.glass[pane]!.armored = true;
    const middle = (from + to) / 2;
    (this.map.airlocks ??= []).push({
      name, pane, w: to - from, h: height, y: 0,
      x: axis === 'x' ? middle : at, z: axis === 'x' ? at : middle,
      dx: axis === 'x' ? 0 : out, dz: axis === 'x' ? out : 0,
    });
  }

  /** Row of glass panes with posts, running along X (`axis` = 'x') or Z. */
  glassRow(axis: 'x' | 'z', from: number, to: number, at: number, y0: number, y1: number, paneWidth: number, post = 0.2, thick = 0.08): void {
    const count = Math.max(1, Math.round((to - from) / paneWidth));
    const step = (to - from) / count;
    for (let i = 0; i <= count; i++) {
      const p = from + step * i;
      const a = Math.max(from, p - post / 2);
      const b = Math.min(to, p + post / 2);
      if (axis === 'x') this.box('trim', a, b, y0, y1, at - post / 2, at + post / 2);
      else this.box('trim', at - post / 2, at + post / 2, y0, y1, a, b);
      if (i === count) break;
      const g0 = p + (i === 0 ? post : post / 2);
      const g1 = p + step - (i === count - 1 ? post : post / 2);
      if (axis === 'x') this.glass(g0, g1, y0, y1, at - thick / 2, at + thick / 2);
      else this.glass(at - thick / 2, at + thick / 2, y0, y1, g0, g1);
    }
  }

  /** The Büroball field: kick-off spot and two goals facing each other along X. */
  ballField(spawnX: number, spawnZ: number, westX: number, eastX: number, goalZ: number, width: number, height = 2.4): void {
    const goal = (x: number, nx: number): Goal => ({ x, y: 0, z: goalZ, nx, nz: 0, w: width, h: height });
    this.map.ball = { spawn: { x: spawnX, y: 0, z: spawnZ }, goals: [goal(westX, 1), goal(eastX, -1)] };
  }

  /** Marks a volume players may be in. */
  zone(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): void {
    this.map.playable.push({ x0, x1, y0, y1, z0, z1 });
  }

  /** Outer wall made of glass: sill, lower windows, beam, upper windows, top beam. */
  facade(axis: 'x' | 'z', from: number, to: number, at: number, ceiling: number): void {
    const band = (y0: number, y1: number) => {
      if (axis === 'x') this.box('wall', from, to, y0, y1, at - 0.15, at + 0.15);
      else this.box('wall', at - 0.15, at + 0.15, y0, y1, from, to);
    };
    band(0, 0.35);
    this.glassRow(axis, from, to, at, 0.35, 3.3, 3.4, 0.3);
    band(3.3, 3.9);
    this.glassRow(axis, from, to, at, 3.9, 6.8, 3.4, 0.3);
    band(6.8, ceiling);
  }

  /** Solid staircase. `dir` is the direction in which the stairs climb. */
  stairs(x0: number, x1: number, z0: number, z1: number, height: number, dir: '-z' | '+z' | '-x' | '+x', stepHeight = 0.3): void {
    const steps = Math.round(height / stepHeight);
    const along = dir.endsWith('z') ? z1 - z0 : x1 - x0;
    const depth = along / steps;
    for (let i = 0; i < steps; i++) {
      const top = (height / steps) * (i + 1);
      const a = depth * i;
      const b = depth * (i + 1);
      if (dir === '-z') this.box('stair', x0, x1, 0, top, z1 - b, z1 - a);
      else if (dir === '+z') this.box('stair', x0, x1, 0, top, z0 + a, z0 + b);
      else if (dir === '-x') this.box('stair', x1 - b, x1 - a, 0, top, z0, z1);
      else this.box('stair', x0 + a, x0 + b, 0, top, z0, z1);
    }
  }

  /** Places a prop standing on a surface at height `floor`. */
  prop(type: PropType, x: number, floor: number, z: number, yaw = 0): void {
    this.map.props.push({ type, x, y: floor + PROP_HALF_HEIGHT(type) + 0.01, z, yaw });
  }

  spawn(x: number, y: number, z: number): void {
    this.map.spawns.push({ x, y: y + 0.02, z, yaw: Math.atan2(x, z) });
  }

  waypoint(x: number, y: number, z: number, links?: number[]): number {
    const wp: Waypoint = { x, y, z };
    if (links) wp.links = links;
    return this.map.waypoints.push(wp) - 1;
  }

  /** A desk whose user sits on the -Z side (yaw 0) or the +Z side (yaw π). */
  desk(x: number, z: number, y = 0, yaw = 0, w = 1.8, d = 0.9): void {
    this.furniture('desk', 'desk', x - w / 2, x + w / 2, y, y + 0.8, z - d / 2, z + d / 2, yaw);
  }
}
