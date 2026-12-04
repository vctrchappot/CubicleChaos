import { MapBuilder } from './builder.ts';
import type { GameMap } from './types.ts';

/*
 * "Etage 42": an office floor high above the city.
 * Interior x -20..20, z -15..15, ceiling at 7.4, galleries at 3.6.
 * North is -Z.
 */
function build(): GameMap {
  const m = new MapBuilder('office', 'Etage 42', -14);
  const CEIL = 7.4;
  const UP = 3.6;

  // Floor, leaving a hole for the broken elevator shaft (x 9..13, z -5..1).
  m.box('floor', -20.2, 9, -0.5, 0, -15.2, 15.2);
  m.box('floor', 13, 20.2, -0.5, 0, -15.2, 15.2);
  m.box('floor', 9, 13, -0.5, 0, -15.2, -5);
  m.box('floor', 9, 13, -0.5, 0, 1, 15.2);
  // Plank across the shaft and warning stripes around it.
  m.box('wood', 10.5, 11.5, -0.12, 0.001, -5, 1);
  m.box('hazard', 8.7, 9, 0, 0.02, -5.3, 1.3);
  m.box('hazard', 13, 13.3, 0, 0.02, -5.3, 1.3);

  // Ceiling.
  m.box('ceiling', -20.2, 20.2, CEIL, CEIL + 0.4, -15.2, 15.2);

  m.facade('x', -20.15, 20.15, -15.15, CEIL);
  m.facade('x', -20.15, 20.15, 15.15, CEIL);
  m.facade('z', -15, 15, -20.15, CEIL);
  m.facade('z', -15, -3, 20.15, CEIL);
  m.facade('z', 3, 15, 20.15, CEIL);

  // Inside the building and above the terrace; ledges and the roof are off limits.
  m.zone(-20.3, 20.3, -1, CEIL, -15.3, 15.3);
  m.zone(20, 26.1, -1, 12, -7.05, 7.05);
  // Open door to the terrace.
  m.box('wall', 20, 20.3, 3.3, CEIL, -3, 3);

  // Roof terrace with a low railing that anyone can be launched over.
  m.box('terrace', 20.2, 26, -0.5, 0, -7, 7);
  m.box('metal', 25.85, 26, 0, 0.75, -7, -2.5);
  m.box('metal', 25.85, 26, 0, 0.75, 2.5, 7);
  m.box('metal', 20.3, 26, 0, 0.75, -7, -6.85);
  m.box('metal', 20.3, 26, 0, 0.75, 6.85, 7);
  m.box('accent', 22.2, 23.4, 0, 0.55, -4.6, -3.4);

  // North gallery.
  m.box('carpet', -20, 6, UP - 0.3, UP, -15, -9);
  // West gallery.
  m.box('carpet', -20, -14, UP - 0.3, UP, -9, 8);
  // Breakable glass balustrades, with gaps.
  m.glassRow('x', -14, -8.5, -9.06, UP, UP + 1, 2.75, 0.12);
  m.glassRow('x', -4.5, -0.2, -9.06, UP, UP + 1, 2.2, 0.12);
  m.glassRow('x', 3.2, 6, -9.06, UP, UP + 1, 2.8, 0.12);
  m.glassRow('z', -9, -3.5, -14.06, UP, UP + 1, 2.75, 0.12);
  m.glassRow('z', 1, 8, -14.06, UP, UP + 1, 2.33, 0.12);
  // Pillars holding the galleries.
  for (const x of [-14.3, -7, 0.1, 5.6]) m.box('trim', x - 0.2, x + 0.2, 0, UP - 0.3, -9.4, -9);
  for (const z of [-2, 4]) m.box('trim', -14.4, -14, 0, UP - 0.3, z - 0.2, z + 0.2);

  // Stairs to both galleries.
  m.stairs(0.4, 3, -9, -4.2, UP, '-z');
  m.stairs(-18.4, -15.8, 8, 12.8, UP, '-z');

  // Open plan cubicles.
  for (const z of [-4.2, 1.8]) {
    for (const x of [-10, -6.2]) {
      m.desk(x, z - 0.55);
      m.desk(x, z + 0.55, 0, Math.PI);
      m.model('keyboard', x - 0.35, 0.815, z - 0.78);
      m.model('keyboard', x + 0.35, 0.815, z + 0.78, Math.PI);
      m.box('partition', x - 0.95, x + 0.95, 0, 1.4, z - 0.07, z + 0.07);
      m.prop('monitor', x - 0.35, 0.8, z - 0.4);
      m.prop('monitor', x + 0.35, 0.8, z + 0.4, Math.PI);
      m.prop('chair', x - 0.2, 0, z - 1.55, Math.PI);
      m.prop('chair', x + 0.2, 0, z + 1.55);
      // Desk clutter, mirrored between the two seats.
      m.stand('mouse', x - 0.02, 0.8, z - 0.78);
      m.stand('mouse', x + 0.02, 0.8, z + 0.78, Math.PI);
      m.stand(x < -8 ? 'paperstack' : 'papers', x + 0.55, 0.8, z - 0.55, x < -8 ? 0.2 : Math.PI / 2);
      m.stand(z < 0 ? 'succulent' : 'bookstack', x - 0.62, 0.8, z + 0.4);
      m.stand(x < -8 ? 'pens' : 'stapler', x - 0.76, 0.8, z - 0.62, 0.5);
      m.stand(x < -8 ? 'binder' : 'paperstack', x + 0.62, 0.8, z + 0.55, -0.15);
    }
    m.box('partition', -8.17, -8.03, 0, 1.4, z - 1.2, z + 1.2);
  }
  m.prop('box', -12.4, 0, -6.5, 0.3);
  m.prop('box', -12.4, 0.5, -6.5, -0.2);
  m.prop('box', -11.7, 0, -6.6, 0.6);
  m.prop('bin', -4.4, 0, -3.5);
  m.prop('bin', -11.8, 0, 1.2);
  m.prop('ball', -2, 0, 2.5);

  // Central lounge: sofa, low table, printer island.
  m.box('sofa', -2.8, 0.2, 0, 0.5, -1.4, -0.5).hidden = true;
  m.box('sofa', -2.8, 0.2, 0.5, 1.15, -1.4, -1.15).hidden = true;
  m.map.decorations.push({ kind: 'model', model: 'couch', x: -1.3, y: 0.575, z: -0.95, w: 3, h: 1.15, d: 0.9 });
  m.furniture('coffeetable', 'wood', -2, -0.6, 0, 0.42, 0.4, 1.2);
  m.model('soda', -1.75, 0.505, 0.6);
  m.prop('coffeemaker', -1.3, 0.42, 0.8);
  m.box('counter', 4, 6, 0, 0.9, -1.8, -0.4);
  m.prop('printer', 4.5, 0.9, -1.1);
  m.prop('printer', 5.5, 0.9, -1.1);
  m.prop('plant', 4, 0, 1.2);
  m.prop('plant', 6.6, 0, -4.4);

  // Glass meeting room in the south east.
  m.glassRow('z', 6, 9.6, 3, 0, 3, 1.8, 0.14);
  m.glassRow('z', 11.8, 15, 3, 0, 3, 1.6, 0.14);
  m.glassRow('x', 3, 8.4, 6, 0, 3, 1.8, 0.14);
  m.glassRow('x', 10.8, 14, 6, 0, 3, 1.6, 0.14);
  m.glassRow('z', 6, 15, 14, 0, 3, 2.25, 0.14);
  m.box('trim', 2.93, 14.07, 3, 3.2, 5.93, 6.07);
  m.box('trim', 2.93, 3.07, 3, 3.2, 6, 15);
  m.box('trim', 13.93, 14.07, 3, 3.2, 6, 15);
  m.furniture('table', 'wood', 5.6, 11.4, 0, 0.82, 9.4, 11.6);
  m.model('phone', 7, 0.92, 10.4);
  m.stand('papers', 9.4, 0.82, 10.2, 0.3);
  m.stand('briefcase', 6.2, 0.82, 10.8, 0.9);
  m.stand('paperstack', 7.6, 0.82, 11.2, -0.2);
  m.stand('succulent', 11, 0.82, 10.5);
  m.stand('pens', 8, 0.82, 9.9, 1.2);
  m.model('soda', 10.1, 0.905, 11.1);
  for (const x of [6.4, 8.5, 10.6]) {
    m.prop('chair', x, 0, 8.7, Math.PI);
    m.prop('chair', x, 0, 12.3);
  }
  m.prop('monitor', 8.5, 0.82, 10.5, Math.PI / 2);
  m.prop('plant', 13.3, 0, 14.3);

  // Kitchen in the south west.
  m.cabinets('kitchendoor', -12.6, -6.4, 1, 13.9, 15);
  m.stand('microwave', -10.2, 1, 14.5);
  m.stand('blender', -9.2, 1, 14.5);
  m.stand('espresso', -8.4, 1, 14.5);
  m.stand('fern', -6.7, 1, 14.5);
  m.stand('succulent', -9.2, 0.78, 10);
  m.stand('paperstack', -8.9, 0.78, 10.4, 0.4);
  m.furniture('vending', 'counter', -5, -3.8, 0, 2.2, 13.6, 15);
  m.furniture('table', 'wood', -10, -8, 0, 0.78, 9.6, 10.8);
  m.model('soda', -8.4, 0.865, 10.5);
  m.prop('coffeemaker', -11.4, 1, 14.4);
  m.prop('coffeemaker', -7.4, 1, 14.4);
  m.prop('cooler', -13.2, 0, 13.4);
  m.prop('cooler', -2.9, 0, 14.4);
  m.prop('chair', -10.7, 0, 10.2, -Math.PI / 2);
  m.prop('chair', -7.3, 0, 10.2, Math.PI / 2);
  m.prop('bin', -4.2, 0, 12.8);

  // Server room in the north east.
  m.box('wall', 12, 12.2, 0, 3.4, -15, -10.4);
  m.box('wall', 15.6, 20, 0, 3.4, -7.2, -7);
  for (const x of [14.2, 16.6, 19]) m.box('rack', x - 0.5, x + 0.5, 0, 2.4, -13.8, -11);
  m.prop('gascan', 13, 0, -14.3);
  m.prop('gascan', 17.8, 0, -14.3);
  m.prop('gascan', 19.4, 0, -8);
  m.prop('box', 15.3, 0, -8.2, 0.4);
  m.prop('box', 15.3, 0.5, -8.2);
  m.furniture('bookshelf', 'wall', 11.55, 12, 0, 2.2, -14.4, -11.8, Math.PI / 2);
  m.furniture('cabinet', 'metal', 17.9, 18.6, 0, 1.4, -7, -6.35, Math.PI);
  m.furniture('cabinet', 'metal', 18.6, 19.3, 0, 1.4, -7, -6.35, Math.PI);
  m.model('clock', 16.5, 2.1, -6.94, Math.PI);
  m.model('exitsign', 19.96, 4.35, 0);

  // Reception / south east corridor.
  m.box('counter', 15.6, 19, 0, 1.1, 8.6, 9.6);
  m.prop('monitor', 17.3, 1.1, 9.1, Math.PI);
  m.model('phone', 16.4, 1.2, 9.1);
  m.stand('fern', 15.9, 1.1, 9.1);
  m.stand('paperstack', 18.1, 1.1, 9.1, 0.3);
  m.stand('tablelamp', 18.7, 1.1, 9.1);
  m.prop('chair', 17.3, 0, 10.6);
  m.prop('plant', 19.3, 0, 4);
  m.prop('plant', 19.3, 0, -4);
  m.prop('ball', 16, 0, 2);
  m.prop('box', 18.8, 0, 13.8);
  m.prop('gascan', 14.8, 0, 14.4);

  // Galleries furniture.
  for (const x of [-17, -11, 0]) {
    m.desk(x, -13, UP, Math.PI);
    m.model('keyboard', x, UP + 0.815, -12.72, Math.PI);
    m.model('phone', x + 0.68, UP + 0.9, -12.9, Math.PI);
  }
  m.prop('monitor', -17, UP + 0.8, -13, Math.PI);
  m.prop('monitor', -11, UP + 0.8, -13, Math.PI);
  m.prop('printer', 0, UP + 0.8, -13);
  m.prop('chair', -17, UP, -11.9);
  m.prop('chair', -11, UP, -11.9);
  m.prop('chair', 0, UP, -11.9);
  m.prop('plant', 5.3, UP, -14.2);
  m.prop('ball', -6, UP, -12);
  m.prop('cooler', -19.2, UP, -9);
  m.box('sofa', -19.8, -18.7, UP, UP + 0.5, -2, 2).hidden = true;
  m.box('sofa', -19.8, -19.45, UP + 0.5, UP + 1.1, -2, 2).hidden = true;
  m.map.decorations.push({ kind: 'model', model: 'couch', yaw: Math.PI / 2, x: -19.25, y: UP + 0.55, z: 0, w: 1.1, h: 1.1, d: 4 });
  m.prop('plant', -19.2, UP, 4);
  m.prop('box', -19.2, UP, 7.2);
  m.prop('bin', -15, UP, -7.5);

  // Walls and corners. Free-standing things stay out of the walking lanes.
  m.poster(18.7, 2.35, -6.98, 0, 'NUR DIE IT\nDARF REIN\n(und du)', '#4a7fb5', 1, 1.2);
  m.stand('radio', 18.25, 1.4, -6.65, Math.PI);
  m.stand('binder', 19.1, 1.4, -6.65, Math.PI / 2);
  m.poster(18, 2.2, -7.22, Math.PI, 'BITTE\nNICHTS\nANFASSEN', '#e0795a');
  m.poster(11.98, 2.1, -12.7, -Math.PI / 2, 'TEAMWORK\nmacht den\nDreck weg', '#30a46c');
  m.poster(15.9, 4.9, -14.97, 0, 'QUARTALSZIEL:\nÜBERLEBEN', '#8e4ec6', 1.8, 1);
  m.logo(1.9, 1.5, -9.02, Math.PI);
  m.logo(-16.9, 1.5, 7.98, Math.PI);
  for (const [x, z] of [[-19.55, -14.55], [-19.55, 14.5], [19.55, 14.5], [19.55, -14.55]] as const) m.stand('pottedplant', x, 0, z);
  m.stand('floorlamp', -19.6, UP, -14.55);
  m.stand('floorlamp', -19.6, UP, 7.7);
  m.stand('openbox', -12.9, 0, -6.2, 0.7);
  for (const [x, z, yaw] of [[-19.82, -14.82, 0], [19.82, 14.82, Math.PI], [19.82, -14.82, 0], [-19.82, 14.82, Math.PI]] as const) m.model('cctv', x, 6.5, z, yaw);
  for (const x of [-12, 8]) {
    m.stand('officefan', x, CEIL - 0.7, -2);
  }
  for (const [x, z] of [[-16, 9.5], [-2, -4.5], [4, 3], [16, -2]] as const) m.map.decorations.push({ kind: 'model', model: 'airvent', x, y: CEIL - 0.03, z, pitch: Math.PI / 2 });

  m.roof(20, CEIL, [-12.5, -7.5, 8, 13], -14.45);
  m.pit(9, 13, -5, 1, '#7d838f');

  // Static launch pads.
  m.map.pads.push({ x: -6.5, y: 0, z: -7.6, radius: 0.8, speed: 14.8 });
  m.map.pads.push({ x: 7.2, y: 0, z: 3.4, radius: 0.8, speed: 14 });

  m.map.coffee.push({ x: -9, y: 0.78, z: 10.2 }, { x: 24.6, y: 0, z: 0 }, { x: -6, y: UP, z: -13.8 }, { x: 11, y: 0, z: -2 });
  m.map.goal = { x: -1, y: 0, z: -5 };
  // Büroball runs along the long aisle under the north gallery.
  m.ballField(-4, -12.2, -18.4, 10.2, -12.2, 4);
  m.map.mystery.push({ x: 0, y: 0, z: 4 }, { x: -12.2, y: 0, z: -1.2 }, { x: 15, y: 0, z: 2 }, { x: -2.5, y: UP, z: -11 }, { x: 22, y: 0, z: 0 });

  for (const [x, y, z] of [
    [-18, 0, -7], [-12, 0, 6.5], [-3, 0, 6], [-1, 0, -6.5], [7, 0, -10], [17, 0, -5], [18, 0, 6], [17, 0, 13],
    [8.5, 0, 13.6], [-8, 0, 12], [-17, UP, -11], [3, UP, -11.5], [-17.5, UP, 0], [23, 0, 4], [-18, 0, 3], [9, 0, 3.4],
  ] as const) m.spawn(x, y, z);

  // Bot navigation graph.
  const grid: [number, number, number][] = [
    [-17.5, 0, -12], [-12, 0, -12], [-6, 0, -12], [0, 0, -11.5], [7, 0, -12], [10.5, 0, -9], [14.8, 0, -9.5],
    [-17.5, 0, -6], [-12.2, 0, -7.4], [-8, 0, -7], [-3.5, 0, -7], [-1.2, 0, -3.5], [5, 0, -5.5], [7.8, 0, -7],
    [-17.5, 0, 0], [-12.2, 0, -1.2], [-8.1, 0, -1.2], [-4, 0, -1.8], [1.8, 0, 0], [7.6, 0, -2], [14.5, 0, -2],
    [-17.5, 0, 6], [-12.2, 0, 5], [-6, 0, 5.4], [0, 0, 4], [5.5, 0, 3.6], [11, 0, 3.8], [15, 0, 2], [18.5, 0, 0], [15, 0, -5.8], [18, 0, -5],
    [-12.5, 0, 8.6], [-6, 0, 9], [-5.5, 0, 12], [-11.5, 0, 12], [0, 0, 9], [0, 0, 13], [-14.5, 0, 13.8],
    [1.2, 0, 10.7], [4.4, 0, 10.7], [4.4, 0, 7.4], [9.6, 0, 7.4], [12.6, 0, 7.8], [9.6, 0, 4.6], [12.6, 0, 13.4], [8, 0, 13.4],
    [16, 0, 6], [18, 0, 12.5], [15.2, 0, 11], [14.7, 0, 8.2], [22, 0, 0], [23.5, 0, 4.5], [23.5, 0, -2],
    [11, 0, -6.2], [11, 0, 2.2],
  ];
  for (const [x, y, z] of grid) m.waypoint(x, y, z);

  const upper: [number, number][] = [[-17, -11.4], [-13, -11], [-8, -11], [-2.5, -11], [1.7, -10], [4.5, -11.5], [-17, -7], [-17, -2.8], [-15.3, 0], [-17, 3.5], [-17.1, 7.4]];
  const first = m.map.waypoints.length;
  for (const [x, z] of upper) m.waypoint(x, UP, z);
  const north = m.waypoint(1.7, 0, -3.5);
  m.waypoint(1.7, UP, -9.6, [north, first + 4]);
  const west = m.waypoint(-17.1, 0, 13.6);
  m.waypoint(-17.1, UP, 7.6, [west, first + 10]);

  for (const [x, z] of [[-8, -3], [-8, 3], [0, 0], [8, 6], [-16, -4], [-6, 11], [8.5, 10.5], [17, -10], [16, 11], [23, 0]] as const) {
    m.map.decorations.push({ kind: 'lamp', x, y: x > 20 ? -50 : CEIL - 0.04, z });
  }
  m.map.decorations.push({ kind: 'whiteboard', x: 13.85, y: 1.7, z: 10.5, w: 0.05, h: 1.4, d: 3.4, text: 'SYNERGIE Q4 ↗' });
  m.map.decorations.push({ kind: 'sign', x: -8.9, y: 2.8, z: 14.9, yaw: Math.PI, text: 'KAFFEEKÜCHE' });
  m.map.decorations.push({ kind: 'sign', x: 17.2, y: 2.9, z: -6.96, yaw: 0, text: 'SERVERRAUM' });
  m.map.decorations.push({ kind: 'sign', x: 19.97, y: 3.6, z: 0, yaw: -Math.PI / 2, text: 'DACHTERRASSE' });
  m.map.decorations.push({ kind: 'sign', x: 11, y: 2.6, z: -5.2, text: 'LIFT DEFEKT' });
  m.map.decorations.push({ kind: 'model', model: 'rug-soft', x: -1.3, y: 0.008, z: 0.2, w: 4.8, h: 0.016, d: 3.6 });
  m.map.decorations.push({ kind: 'city', x: 0, y: -60, z: 0, w: 39, d: 29, text: 'antenna' });

  return m.map;
}

export const office: GameMap = build();
