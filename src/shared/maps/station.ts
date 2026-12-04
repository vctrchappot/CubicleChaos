import { MapBuilder } from './builder.ts';
import type { GameMap } from './types.ts';

/*
 * "Raumstation": the branch office in orbit.
 * Interior x -22..22, z -14..14, ceiling at 6, catwalk around the reactor at 3.
 * North is -Z. The airlocks in the north, south and east wall open every now and then.
 */
function build(): GameMap {
  const m = new MapBuilder('station', 'Raumstation', -14);
  const CEIL = 6;
  const UP = 3;
  const DOOR = 3.2;
  Object.assign(m.map.colors, {
    floor: '#5f6b8c', wall: '#cdd8ea', ceiling: '#9aa6c0', court: '#35d0f0', hazard: '#ffc53d', trim: '#33405e', metal: '#a9b3c6', carpet: '#4c5f8f',
    partition: '#8fa6c9', stair: '#929db3', accent: '#ff8a3d', counter: '#e8edf4', wood: '#b88a5c', mat: '#7a5336', sofa: '#6f63c9', desk: '#d7deea',
  });

  m.box('floor', -22.3, 22.3, -0.5, 0, -14.3, 14.3);
  m.box('ceiling', -22.3, 22.3, CEIL, CEIL + 0.4, -14.3, 14.3);
  m.zone(-22.1, 22.1, -1, CEIL, -14.1, 14.1);

  // Hull. North and south: two windows and an airlock each.
  for (const side of [-1, 1]) {
    const z0 = side < 0 ? -14.3 : 14;
    const z1 = z0 + 0.3;
    const at = side * 14.15;
    for (const [a, b] of [[-22.3, -14], [-8, -2.5], [2.5, 8], [14, 22.3]] as const) m.box('wall', a, b, 0, CEIL, z0, z1);
    for (const [a, b] of [[-14, -8], [8, 14]] as const) {
      m.box('wall', a, b, 0, 1.1, z0, z1);
      m.box('wall', a, b, 3.6, CEIL, z0, z1);
      m.window('x', a, b, at, 1.1, 3.6, 2);
    }
    m.box('wall', -2.5, 2.5, DOOR, CEIL, z0, z1);
    m.airlock(side < 0 ? 'Nord' : 'Süd', 'x', -2.5, 2.5, at, DOOR, side);
    m.box('hazard', -2.8, 2.8, 0, 0.02, side < 0 ? -13.9 : 13.3, side < 0 ? -13.3 : 13.9);
  }
  // East: the third airlock.
  m.box('wall', 22, 22.3, 0, CEIL, -14, -2.5);
  m.box('wall', 22, 22.3, 0, CEIL, 2.5, 14);
  m.box('wall', 22, 22.3, DOOR, CEIL, -2.5, 2.5);
  m.airlock('Ost', 'z', -2.5, 2.5, 22.15, DOOR, 1);
  m.box('hazard', 21.3, 21.9, 0, 0.02, -2.8, 2.8);
  // West: the big window.
  m.box('wall', -22.3, -22, 0, CEIL, -14, -8);
  m.box('wall', -22.3, -22, 0, CEIL, 8, 14);
  m.box('wall', -22.3, -22, 0, 0.9, -8, 8);
  m.box('wall', -22.3, -22, 4.4, CEIL, -8, 8);
  m.window('z', -8, 8, -22.15, 0.9, 4.4, 3.2);

  // Pillars near the doors: whoever gets behind one feels no draught.
  for (const [x, z] of [[-3.2, -11.2], [3.2, -11.2], [-3.2, 11.2], [3.2, 11.2], [17.8, -2.1], [17.8, 2.1]] as const) {
    m.box('trim', x - 0.2, x + 0.2, 0, CEIL, z - 0.2, z + 0.2);
    m.box('accent', x - 0.24, x + 0.24, 1, 1.25, z - 0.24, z + 0.24);
  }

  // Light strips along the hull and markings on the floor.
  for (const y of [0.55, 4.9]) {
    for (const [a, b] of [[-22, -2.9], [2.9, 22]] as const) {
      m.box('court', a, b, y, y + 0.09, -14, -13.97);
      m.box('court', a, b, y, y + 0.09, 13.97, 14);
    }
    for (const [a, b] of [[-14, -2.9], [2.9, 14]] as const) m.box('court', 21.97, 22, y, y + 0.09, a, b);
  }
  for (const [a, b] of [[-3, -2.8], [2.8, 3]] as const) {
    m.box('court', -3, 3, 0, 0.012, a, b);
    m.box('court', a, b, 0, 0.012, -2.8, 2.8);
  }
  // A coloured floor tells the four modules apart.
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) m.box('carpet', sx < 0 ? -22 : 12.1, sx < 0 ? -12.1 : 22, 0, 0.008, sz < 0 ? -14 : 5.1, sz < 0 ? -5.1 : 14);
  }

  // The reactor in the middle.
  m.box('metal', -1.8, 1.8, 0, 0.4, -1.8, 1.8);
  m.box('trim', -1, 1, 0.4, CEIL, -1, 1).hidden = true;
  m.map.decorations.push({ kind: 'reactor', x: 0, y: 0, z: 0, w: 2, h: CEIL });

  // Catwalk around it, with stairs from east and west.
  m.box('metal', -7, 7, UP - 0.3, UP, -4.5, -2.5);
  m.box('metal', -7, 7, UP - 0.3, UP, 2.5, 4.5);
  m.box('metal', -7, -5, UP - 0.3, UP, -2.5, 2.5);
  m.box('metal', 5, 7, UP - 0.3, UP, -2.5, 2.5);
  for (const x of [-7, 6.6]) {
    for (const z of [-4.5, 4.1]) m.box('trim', x, x + 0.4, 0, UP - 0.3, z, z + 0.4);
  }
  m.stairs(-12.4, -7, -1.2, 1.2, UP, '+x');
  m.stairs(7, 12.4, -1.2, 1.2, UP, '-x');
  for (const z of [-4.44, 4.44]) {
    m.glassRow('x', -7, -2, z, UP, UP + 1, 2.5, 0.12);
    m.glassRow('x', 2, 7, z, UP, UP + 1, 2.5, 0.12);
  }
  for (const x of [-6.94, 6.94]) {
    m.glassRow('z', -4.4, -1.4, x, UP, UP + 1, 3, 0.12);
    m.glassRow('z', 1.4, 4.4, x, UP, UP + 1, 3, 0.12);
  }

  // Four modules, one in each corner.
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const span = (a: number, b: number, s: number) => (s < 0 ? [-b, -a] : [a, b]) as [number, number];
      const wx = span(11.9, 12.1, sx);
      m.box('wall', ...wx, 0, DOOR, ...span(11, 14, sz));
      m.box('wall', ...wx, 0, DOOR, ...span(5, 8, sz));
      const wz = span(4.9, 5.1, sz);
      m.box('wall', ...span(12.1, 16, sx), 0, DOOR, ...wz);
      m.box('wall', ...span(19, 22, sx), 0, DOOR, ...wz);
    }
  }

  // Crew quarters (north west): bunks and a table.
  for (const x of [-20.8, -16.4]) {
    m.box('sofa', x - 1, x + 1, 0, 0.55, -13.9, -12.8);
    m.box('counter', x - 0.95, x - 0.45, 0.55, 0.7, -13.8, -12.9);
  }
  m.furniture('table', 'wood', -18.6, -16.6, 0, 0.8, -9.4, -8.2);
  m.prop('chair', -19.4, 0, -8.8, -Math.PI / 2);
  m.prop('chair', -15.8, 0, -8.8, Math.PI / 2);
  m.prop('coffeemaker', -17.6, 0.8, -8.8);
  m.stand('radio', -17, 0.8, -8.9, 0.4);
  m.prop('plant', -21.4, 0, -5.6);
  m.furniture('cabinet', 'metal', -13.2, -12.4, 0, 1.4, -13.9, -13.3);
  m.furniture('terminal', 'metal', -14.6, -13.9, 0, 1.1, -13.9, -13.2, Math.PI);

  // Lab (north east): desks and server racks.
  for (const x of [14.4, 17.6]) {
    m.desk(x, -13.2, 0, Math.PI);
    m.prop('monitor', x, 0.8, -13.2, Math.PI);
    m.prop('chair', x, 0, -12);
    m.stand('pens', x + 0.6, 0.8, -13.1);
  }
  for (const z of [-11.4, -8.6]) m.furniture('serverbank', 'rack', 20.6, 21.7, 0, 2.4, z - 0.9, z + 0.9, Math.PI / 2);
  m.furniture('holotable', 'metal', 15, 16.3, 0, 1, -8.8, -7.5);
  m.prop('printer', 15, 0, -6);
  m.prop('gascan', 21.4, 0, -6);
  m.stand('succulent', 18.2, 0.8, -13.1);

  // Cargo bay (south west): crates and fuel.
  m.furniture('cargo', 'wood', -21.9, -20.3, 0, 1.2, 12, 13.9);
  m.furniture('cargo', 'wood', -17.4, -16, 0, 1, 10.8, 12.2);
  m.furniture('cargo', 'wood', -20.9, -19.9, 0, 0.8, 6, 7);
  m.furniture('cargotall', 'wood', -21.9, -21.2, 0, 1.3, 10, 10.7);
  m.prop('box', -18.8, 0, 13.2, 0.3);
  m.prop('box', -18.8, 0.5, 13.2, -0.2);
  m.prop('box', -17.9, 0, 13.3, 0.7);
  m.prop('box', -16.7, 1, 11.5, 0.2);
  m.prop('gascan', -13, 0, 13.3);
  m.prop('gascan', -21.4, 0, 9);
  m.prop('bin', -12.8, 0, 6);
  m.prop('ball', -15, 0, 8);

  // Greenhouse (south east).
  for (const z of [8.4, 11.4]) {
    m.box('mat', 14.2, 19.8, 0, 0.5, z - 0.4, z + 0.4);
    for (let x = 14.8, i = 0; x < 19.6; x += 1.1, i++) m.stand((i + (z < 10 ? 0 : 1)) % 2 ? 'fern' : 'pottedplant', x, 0.5, z, i);
  }
  m.prop('plant', 21.3, 0, 13.3);
  m.prop('plant', 12.8, 0, 13.3);
  m.prop('plant', 21.3, 0, 6);
  m.prop('cooler', 17, 0, 13.4);

  // Observation lounge at the big window.
  m.box('sofa', -19.4, -18.3, 0, 0.5, -2, 2).hidden = true;
  m.box('sofa', -18.65, -18.3, 0.5, 1.1, -2, 2).hidden = true;
  m.map.decorations.push({ kind: 'model', model: 'couch', yaw: -Math.PI / 2, x: -18.85, y: 0.55, z: 0, w: 1.1, h: 1.1, d: 4 });
  m.prop('plant', -21.3, 0, -6.5);
  m.prop('plant', -21.3, 0, 6.5);

  // Consoles beside the big window, screens along the hull.
  for (const z of [-4.6, 4.6]) m.furniture('console', 'metal', -21.9, -21.1, 0, 0.9, z - 0.7, z + 0.7, -Math.PI / 2);
  for (const [x, z] of [[-18.5, -13.9], [16, -13.9], [-18.5, 13.9], [16, 13.9]] as const) {
    m.map.decorations.push({ kind: 'model', model: 'walldisplay', x, y: 2.5, z, yaw: z < 0 ? Math.PI : 0, w: 2, h: 1.2, d: 0.18 });
  }

  // Hub clutter, out of the lanes.
  m.prop('chair', -9.5, 0, -12.5, 0.5);
  m.prop('box', 10.8, 0, 12.8, 0.4);
  m.prop('ball', 5, 0, -11);
  m.prop('cooler', -10.8, 0, 12.8);
  m.prop('bin', 10.8, 0, -12.8);

  for (const [x, z] of [[-17, -9.5], [17, -9.5], [-17, 9.5], [17, 9.5], [-9, 0], [9, 0], [0, -9], [0, 9], [-18, 0], [18, 0]] as const) {
    m.map.decorations.push({ kind: 'lamp', x, y: CEIL - 0.04, z });
  }
  m.map.decorations.push({ kind: 'sign', x: 0, y: 3.9, z: -13.96, yaw: 0, text: 'SCHLEUSE NORD' });
  m.map.decorations.push({ kind: 'sign', x: 0, y: 3.9, z: 13.96, yaw: Math.PI, text: 'SCHLEUSE SÜD' });
  m.map.decorations.push({ kind: 'sign', x: 21.96, y: 3.9, z: 0, yaw: -Math.PI / 2, text: 'SCHLEUSE OST' });
  m.poster(-5.2, 2.2, -13.98, 0, 'BITTE TÜR\nSCHLIESSEN', '#e5484d', 1.2, 1.4);
  m.poster(5.2, 2.2, 13.98, Math.PI, 'HOMEOFFICE\nWAR GESTERN', '#4a7fb5', 1.2, 1.4);
  m.poster(21.98, 2.2, 5.8, -Math.PI / 2, 'IM ALL HÖRT\nDICH KEINER\nKÜNDIGEN', '#8e4ec6', 1.2, 1.4);
  m.poster(-21.98, 2.2, -11, Math.PI / 2, 'RUHEZEIT\n(theoretisch)', '#30a46c', 1.2, 1.4);
  m.logo(21.98, 1.5, 8, -Math.PI / 2);
  m.logo(-21.98, 2.4, 9.3, Math.PI / 2);
  for (const x of [-16, -8, 8, 16]) m.map.decorations.push({ kind: 'beam', x, y: CEIL - 0.11, z: 0, w: 0.2, h: 0.22, d: 28 });
  m.map.decorations.push({ kind: 'space', x: 0, y: 0, z: 0 });

  m.map.pads.push({ x: 0, y: 0, z: -8, radius: 0.8, speed: 12.4 });
  m.map.pads.push({ x: 0, y: 0, z: 8, radius: 0.8, speed: 12.4 });

  m.map.coffee.push({ x: -19.4, y: 0, z: -10.8 }, { x: 0, y: UP, z: -3.5 }, { x: 19.5, y: 0, z: 12.8 }, { x: 15, y: 0, z: 0 });
  m.map.goal = { x: 0, y: 0, z: -6 };
  // Büroball is played through the north hall, past the airlock.
  m.ballField(0, -6, -10.4, 10.4, -7.4, 4);
  m.map.mystery.push({ x: 0, y: 0, z: 6 }, { x: -15, y: 0, z: 0 }, { x: 18.5, y: 0, z: 0 }, { x: -6, y: UP, z: 3.5 }, { x: 6, y: UP, z: -3.5 });

  for (const [x, y, z] of [
    [-20, 0, -6.8], [-14, 0, -11], [-20, 0, 8.5], [-14, 0, 12], [19, 0, -6.5], [13.5, 0, -9], [20, 0, 7], [13.5, 0, 10],
    [-7, 0, -11], [7, 0, -11], [-7, 0, 11], [7, 0, 11], [-16, 0, -3], [16, 0, 3], [-4, UP, -3.5], [4, UP, 3.5],
  ] as const) m.spawn(x, y, z);

  const ground: [number, number][] = [
    [-9, -9], [-4.5, -9], [0, -10.5], [4.5, -9], [9, -9], [-9, 9], [-4.5, 9], [0, 10.5], [4.5, 9], [9, 9],
    [-9, -4], [9, -4], [-9, 4], [9, 4], [-4, -6.5], [4, -6.5], [-4, 6.5], [4, 6.5], [0, -6], [0, 6],
    [-4, 0], [4, 0], [-3.5, -3.3], [3.5, -3.3], [-3.5, 3.3], [3.5, 3.3], [0, -3.2], [0, 3.2],
    [-13.5, -3], [-13.5, 3], [-16, 0], [-16, -3.2], [-16, 3.2], [-20.5, -3.5], [-20.5, 3.5], [-20.5, 0],
    [13.5, -3], [13.5, 3], [16, 0], [16, -3.2], [16, 3.2], [19.5, 0], [19.5, -3.2], [19.5, 3.2],
  ];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      ground.push([sx * 10.5, sz * 9.5], [sx * 13.8, sz * 9.7], [sx * 17.5, sz * 3.5], [sx * 17.5, sz * 6.8], [sx * 16.8, sz * 9.8]);
    }
  }
  for (const [x, z] of ground) m.waypoint(x, 0, z);

  // Round the catwalk, clockwise from the north west corner.
  const first = m.map.waypoints.length;
  for (const [x, z] of [[-6, -3.5], [0, -3.5], [6, -3.5], [6, 0], [6, 3.5], [0, 3.5], [-6, 3.5], [-6, 0]] as const) m.waypoint(x, UP, z);
  const west = m.waypoint(-13.4, 0, 0);
  m.waypoint(-6.6, UP, 0, [west, first + 7]);
  const east = m.waypoint(13.4, 0, 0);
  m.waypoint(6.6, UP, 0, [east, first + 3]);

  return m.map;
}

export const station: GameMap = build();
