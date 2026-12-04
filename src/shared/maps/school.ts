import { MapBuilder } from './builder.ts';
import type { GameMap } from './types.ts';

/*
 * "Schulhaus": gym with trampolines and an unfinished pool on the west side,
 * classroom and canteen on the east side, joined by a corridor with a gallery.
 * Interior x -22..22, z -16..16, ceiling 7.4. North is -Z.
 */
function build(): GameMap {
  const m = new MapBuilder('school', 'Schulhaus', -14);
  const CEIL = 7.4;
  const UP = 3.6;

  m.map.colors = {
    floor: '#cfd8c0', carpet: '#a9b4d0', wall: '#f6e7c8', trim: '#5b6478', stair: '#c2b8a6',
    counter: '#e6e2d6', court: '#d9a566', mat: '#3f7fd1', accent: '#e5484d', wood: '#b9845a', line: '#ffffff',
  };

  // Floor. The gym has a hole where the swimming pool was never finished.
  m.box('court', -22.2, -15, -0.5, 0, -16.2, 16.2);
  m.box('court', -9, -4, -0.5, 0, -16.2, 16.2);
  m.box('court', -15, -9, -0.5, 0, -16.2, -3);
  m.box('court', -15, -9, -0.5, 0, 3, 16.2);
  m.box('floor', -4, 22.2, -0.5, 0, -16.2, 16.2);
  m.box('hazard', -15.3, -15, 0, 0.02, -3.3, 3.3);
  m.box('hazard', -9, -8.7, 0, 0.02, -3.3, 3.3);
  // Balance beam across the pit.
  m.box('wood', -15, -9, -0.15, 0.001, -0.35, 0.35);
  // Court markings.
  m.box('line', -20, -5, 0, 0.006, -9.05, -8.95);
  m.box('line', -20, -5, 0, 0.006, 8.95, 9.05);

  m.box('ceiling', -22.2, 22.2, CEIL, CEIL + 0.4, -16.2, 16.2);
  m.facade('x', -22.15, 22.15, -16.15, CEIL);
  m.facade('x', -22.15, 22.15, 16.15, CEIL);
  m.facade('z', -16, 16, -22.15, CEIL);
  m.facade('z', -16, -3.5, 22.15, CEIL);
  m.facade('z', 3.5, 16, 22.15, CEIL);
  m.box('wall', 22, 22.3, 3.3, CEIL, -3.5, 3.5);

  m.zone(-22.3, 22.3, -1, CEIL, -16.3, 16.3);
  m.zone(22, 27.1, -1, 12, -4.55, 4.55);

  // Break balcony with a low railing.
  m.box('terrace', 22.2, 27, -0.5, 0, -4.5, 4.5);
  m.box('metal', 26.85, 27, 0, 0.75, -4.5, 4.5);
  m.box('metal', 22.3, 27, 0, 0.75, -4.5, -4.35);
  m.box('metal', 22.3, 27, 0, 0.75, 4.35, 4.5);

  // Wall between gym and school with three doorways; open above.
  for (const [z0, z1] of [[-16, -11], [-7.5, -3], [3, 7.5], [11, 16]] as const) m.box('wall', -4.15, -3.85, 0, 3.4, z0, z1);

  // Spectator gallery in the gym.
  m.box('carpet', -22, -18, UP - 0.3, UP, -12, 8);
  m.stairs(-21.6, -19, 8, 12.8, UP, '-z');
  m.glassRow('z', -12, -6, -18.06, UP, UP + 1, 2, 0.12);
  m.glassRow('z', -2, 8, -18.06, UP, UP + 1, 2.5, 0.12);
  for (const z of [-11.8, -4, 4]) m.box('trim', -18.4, -18, 0, UP - 0.3, z - 0.2, z + 0.2);

  // Vaulting boxes and gym mats.
  for (const [x, z] of [[-7, -11], [-16, 11]] as const) {
    m.box('wood', x - 1, x + 1, 0, 0.9, z - 0.5, z + 0.5);
    m.box('mat', x - 1, x + 1, 0.9, 1.1, z - 0.5, z + 0.5);
  }
  m.box('mat', -19.5, -16.5, 0, 0.18, -14.5, -12.5);
  m.box('wood', -17, -15, 0, 0.45, -7.2, -6.8);
  m.furniture('bench', 'wood', -12, -10, 0, 0.5, -15.9, -15.4, Math.PI);
  m.furniture('bench', 'wood', -9, -7, 0, 0.5, -15.9, -15.4, Math.PI);
  m.furniture('bench', 'wood', -12, -10, 0, 0.5, 15.4, 15.9);
  m.model('speaker', -4.5, 0.45, -15.4);
  m.map.decorations.push({ kind: 'hoop', x: -12, y: 3.4, z: -15.95, yaw: 0 });
  m.map.decorations.push({ kind: 'hoop', x: -12, y: 3.4, z: 15.95, yaw: Math.PI });
  for (const [x, z] of [[-18, -9], [-7, -5], [-6, 6], [-12, 8], [-17, 2], [-12, -10]] as const) m.prop('ball', x, 0, z);
  m.prop('box', -5, 0, 14.5, 0.4);
  m.prop('box', -5, 0.5, 14.5);
  m.prop('box', -5.7, 0, 14.6, -0.3);

  // Classroom in the north east.
  for (const [x0, x1] of [[-4, 1], [4.5, 13], [16.5, 22]] as const) m.box('wall', x0, x1, 0, 3.4, -5.15, -4.85);
  for (const x of [1, 5.5, 10]) {
    for (const z of [-13, -8.8]) {
      m.furniture('pupildesk', 'desk', x - 0.65, x + 0.65, 0, 0.75, z - 0.4, z + 0.4);
      m.prop('chair', x - 1.25, 0, z, -Math.PI / 2);
    }
    m.model('books', x, 0.87, -13);
    m.stand('paperstack', x - 0.2, 0.75, -8.9, 0.3);
    m.stand('pens', x + 0.4, 0.75, -13.1, 0.8);
    m.model('laptop', x, 0.89, -8.8, Math.PI / 2);
  }
  m.furniture('teacherdesk', 'wood', 16.5, 17.5, 0, 0.8, -12, -9.8, Math.PI / 2);
  m.prop('monitor', 17, 0.8, -10.5, Math.PI / 2);
  m.stand('tablelamp', 17, 0.8, -11.7);
  m.stand('bookstack', 17, 0.8, -10);
  for (const [x, yaw] of [[12.5, 0], [13.2, 0.2], [13.9, -0.2]] as const) m.stand('trophy', x, 2, -15.75, yaw + Math.PI / 2);
  m.prop('chair', 18.3, 0, -10.9, Math.PI / 2);
  m.furniture('bigshelf', 'wood', 12, 14.4, 0, 2, -16, -15.5, Math.PI);
  m.map.decorations.push({ kind: 'whiteboard', x: 21.9, y: 1.8, z: -10.5, w: 0.05, h: 1.7, d: 3.4, text: 'HAUSAUFGABEN: KEINE' });
  m.model('clock', 21.9, 3, -7.2, Math.PI / 2);
  m.prop('gascan', 20.8, 0, -15);
  m.prop('gascan', 19.9, 0, -15);
  m.prop('bin', 15, 0, -6);
  m.prop('plant', 21, 0, -6);

  // Canteen in the south east.
  for (const [x0, x1] of [[-4, 1], [4.5, 13], [16.5, 22]] as const) m.box('wall', x0, x1, 0, 3.4, 4.85, 5.15);
  for (const x of [3, 10.5]) {
    for (const z of [8.5, 12]) {
      m.furniture('longtable', 'wood', x - 1.8, x + 1.8, 0, 0.78, z - 0.6, z + 0.6);
      m.prop('chair', x - 1, 0, z - 1.15, Math.PI);
      m.prop('chair', x + 1, 0, z + 1.15);
      m.model('soda', x + 0.4, 0.865, z);
    }
  }
  m.furniture('counterbar', 'counter', 16, 21, 0, 1, 13.4, 14.2, Math.PI);
  m.furniture('fridge', 'metal', 20.9, 21.8, 0, 1.9, 15, 15.8);
  m.furniture('vending', 'counter', -3.8, -2.6, 0, 2.2, 14.4, 15.8);
  m.prop('coffeemaker', 17, 1, 13.8);
  m.stand('blender', 18.4, 1, 13.8, Math.PI);
  m.stand('espresso', 19.2, 1, 13.8, Math.PI);
  m.stand('microwave', 20.2, 1, 13.8, Math.PI);
  m.prop('cooler', 15, 0, 15);
  m.prop('plant', 21, 0, 6);
  m.prop('bin', 14.5, 0, 6);

  // Corridor: lockers, cloakroom and the gallery above its north side.
  for (const x of [-2.8, -1.9, -1, 8, 8.9, 9.8, 10.7]) m.furniture('locker', 'metal', x, x + 0.9, 0, 1.9, 4.35, 4.85);
  m.model('coatrack', 20.8, 0.85, 3.8);
  m.box('sofa', 7, 9.6, 0, 0.5, -0.2, 0.8).hidden = true;
  m.box('sofa', 7, 9.6, 0.5, 1, -0.2, 0.1).hidden = true;
  m.map.decorations.push({ kind: 'model', model: 'staffsofa', yaw: Math.PI, x: 8.3, y: 0.5, z: 0.3, w: 2.6, h: 1, d: 1 });
  m.map.decorations.push({ kind: 'model', model: 'rug-soft', x: 8.3, y: 0.008, z: 1.2, w: 4.4, h: 0.016, d: 3.2 });
  m.box('carpet', 0, 17, UP - 0.3, UP, -4.85, -1.8);
  m.stairs(17, 21, -4.85, -2.2, UP, '-x');
  m.glassRow('x', 0, 5, -1.86, UP, UP + 1, 2.5, 0.12);
  m.glassRow('x', 8, 17, -1.86, UP, UP + 1, 2.5, 0.12);
  for (const x of [0.2, 6, 12, 16.8]) m.box('trim', x - 0.2, x + 0.2, 0, UP - 0.3, -2.2, -1.8);
  m.prop('box', 1.5, UP, -3.6);
  m.prop('plant', 4, UP, -4.2);
  m.prop('bin', 12, UP, -4.2);
  m.prop('ball', 9, UP, -3.2);
  m.prop('box', 4.5, 0, -1, 0.2);
  m.prop('plant', 13.5, 0, -3.8);

  // Upper level furniture in the gym.
  m.furniture('bench', 'wood', -21.9, -21.4, UP, UP + 0.5, -6, -4, -Math.PI / 2);
  m.furniture('bench', 'wood', -21.9, -21.4, UP, UP + 0.5, 1, 3, -Math.PI / 2);
  m.prop('cooler', -21.4, UP, -11);
  m.prop('ball', -20, UP, -2);

  // Walls: posters on both sides of the gym wall and along the rooms.
  m.poster(-4.17, 2.1, -13.5, -Math.PI / 2, 'SPORTTAG\nFREITAG', '#e5484d', 1.4, 1.5);
  m.poster(-4.17, 2.1, 5.2, -Math.PI / 2, 'ERST\nAUFWÄRMEN', '#30a46c');
  m.poster(-4.17, 2.1, -5.2, -Math.PI / 2, 'FAIR\nPLAY?', '#4a7fb5');
  m.poster(-3.83, 2.1, 13.5, Math.PI / 2, 'MENÜ HEUTE:\nÜBERRASCHUNG', '#e0795a', 1.4, 1.2);
  m.poster(-3.83, 2.1, -13.5, Math.PI / 2, 'E = mc²\n(ungefähr)', '#8e4ec6', 1.4, 1.2);
  m.poster(-1.5, 2.1, -5.17, Math.PI, 'LESEN\nBILDET', '#4a7fb5');
  m.poster(18.5, 2.1, -5.17, Math.PI, 'KAUGUMMI\nVERBOTEN', '#e5484d');
  m.poster(-1.5, 2.1, -4.83, 0, 'HAUSORDNUNG\n§1 Nicht rennen\n§2 Siehe §1', '#2f3542', 1.4, 1.5);
  m.poster(10, 2.1, -4.83, 0, 'THEATER-AG\nsucht Bäume', '#30a46c', 1.4, 1.2);
  m.poster(19, 2.1, 4.83, Math.PI, 'FUNDSACHEN\n1 Turnschuh', '#e0795a', 1.3, 1.2);
  m.poster(14.5, 2.1, 4.83, Math.PI, 'SCHULCHOR\nleider laut', '#8e4ec6', 1.3, 1.2);
  m.poster(19, 2.1, 5.17, 0, 'TELLER\nZURÜCKBRINGEN', '#4a7fb5', 1.6, 1);
  m.logo(-20.1, 1.5, 7.98, Math.PI);
  m.logo(16.98, 1.5, -3.35, -Math.PI / 2);
  m.map.decorations.push({ kind: 'model', model: 'television', x: 8.5, y: 2.25, z: 5.34, yaw: Math.PI });
  for (const [x, z] of [[21.55, -15.55], [21.55, 15.5], [-3.5, -15.55]] as const) m.stand('pottedplant', x, 0, z);
  m.stand('openbox', -4.55, 0, 14.4, 0.4);
  for (const [x, z, yaw] of [[-21.82, -15.82, 0], [21.82, 15.82, Math.PI], [21.82, -15.82, 0]] as const) m.model('cctv', x, 6.5, z, yaw);
  for (const x of [-16, -8]) m.stand('officefan', x, CEIL - 0.7, 0);
  for (const [x, z] of [[-12, -3], [4, -9], [14, 11], [8, 1]] as const) m.map.decorations.push({ kind: 'model', model: 'airvent', x, y: CEIL - 0.03, z, pitch: Math.PI / 2 });

  m.roof(22, CEIL, [-12.8, -2.6, 3.4, 13], -15.45);
  m.pit(-15, -9, -3, 3, '#7fc4e0');

  // Trampolines.
  m.map.pads.push({ x: -17.5, y: 0, z: -2, radius: 0.9, speed: 15 });
  m.map.pads.push({ x: -6.5, y: 0, z: 0, radius: 0.9, speed: 15 });
  m.map.pads.push({ x: -12, y: 0, z: 12.5, radius: 0.9, speed: 15 });

  m.map.coffee.push({ x: -12, y: 0, z: 0 }, { x: 25.5, y: 0, z: 0 }, { x: -20, y: UP, z: -8 }, { x: 8, y: UP, z: -3.4 });
  m.map.goal = { x: 1, y: 0, z: -1 };
  // Büroball runs down the corridor, from the gym doors to the balcony.
  m.ballField(9, 2.6, -2.4, 20.4, 1.2, 4.2);
  m.map.mystery.push({ x: -12, y: 0, z: -8 }, { x: -9.5, y: 0, z: 10.5 }, { x: 3, y: 0, z: 0.5 }, { x: 14, y: 0, z: 11.5 }, { x: 7.8, y: 0, z: -10.9 });

  for (const [x, y, z] of [
    [-19.5, 0, -10], [-7, 0, -14], [-7, 0, 10], [-18, 0, 5], [-6, 0, -7], [-2, 0, -14], [8, 0, -11], [14, 0, -14],
    [20, 0, -8], [-1.5, 0, 7], [7, 0, 14.5], [14, 0, 10], [19, 0, 9], [15, 0, 1], [-1, 0, -1], [-20, UP, 5],
  ] as const) m.spawn(x, y, z);

  const ground: [number, number][] = [
    // Gym.
    [-20.5, -14], [-14.8, -13], [-10, -13.5], [-5.5, -13], [-20, -9], [-12, -8], [-5.5, -9.2], [-17, -3.5], [-12, -4.6], [-7, -3.5],
    [-17, 3.5], [-12, 5], [-7, 3.5], [-20, 0], [-5.5, 0], [-18, 7.5], [-12, 9], [-5.5, 9.2], [-17, 14], [-12, 14.5], [-7, 14],
    // Beam over the pit.
    [-15.8, 0], [-8.2, 0],
    // Doorways and corridor.
    [-3.9, -9.2], [-3.9, 9.2], [-3.9, 0], [-2, 0], [3, 0.5], [3, 3], [6, 2.5], [11.5, 1], [15, 0], [20, 0], [24, 0],
    [-1.5, -3.5], [2.75, -3.5], [9, -3.5], [14.75, -3.5], [2.75, -5], [14.75, -5], [2.75, 3.5], [2.75, 5], [14.75, 2], [14.75, 5],
    // Classroom.
    [-2, -9.2], [-2, -14.5], [3, -14.5], [7.8, -14.5], [3, -10.9], [7.8, -10.9], [13, -10.9], [3, -6.8], [7.8, -6.8], [14, -7], [14.5, -13.5], [20, -13], [19.5, -7],
    // Canteen.
    [-2, 9.2], [-0.5, 12.5], [-0.5, 6.4], [6.7, 6.4], [6.7, 10.2], [6.7, 14], [0.5, 14.5], [14, 7], [14, 11.5], [12, 14.5], [19, 7], [19, 11], [15, 12.5],
  ];
  for (const [x, z] of ground) m.waypoint(x, 0, z);

  const first = m.map.waypoints.length;
  const upper: [number, number][] = [[-20, -10], [-20, -4], [-20, 2], [-20, 6.5], [15.5, -3.4], [11, -3.4], [6, -3.4], [1.5, -3.4]];
  for (const [x, z] of upper) m.waypoint(x, UP, z);
  const gymFoot = m.waypoint(-20.3, 0, 13.6);
  m.waypoint(-20.3, UP, 7.4, [gymFoot, first + 3]);
  const hallFoot = m.waypoint(21.5, 0, -1.2);
  const stairFoot = m.waypoint(21.5, 0, -3.5, [hallFoot]);
  m.waypoint(16.5, UP, -3.5, [stairFoot, first + 4]);

  for (const [x, z] of [[-13, -9], [-13, 9], [4, -10.5], [14, -10.5], [4, 10.5], [14, 10.5], [4, 1], [15, 1], [-13, 0]] as const) {
    m.map.decorations.push({ kind: 'lamp', x, y: CEIL - 0.04, z });
  }
  m.map.decorations.push({ kind: 'sign', x: -3.83, y: 2.9, z: -5, yaw: Math.PI / 2, text: 'TURNHALLE' });
  m.map.decorations.push({ kind: 'sign', x: 8.5, y: 2.9, z: 4.83, yaw: Math.PI, text: 'MENSA' });
  m.map.decorations.push({ kind: 'sign', x: 8.5, y: 2.9, z: -5.17, yaw: Math.PI, text: 'ZIMMER 4B' });
  m.map.decorations.push({ kind: 'sign', x: 21.97, y: 3.6, z: 0, yaw: -Math.PI / 2, text: 'PAUSENBALKON' });
  m.map.decorations.push({ kind: 'sign', x: -12, y: 2.4, z: -3.4, text: 'BAUSTELLE' });
  m.map.decorations.push({ kind: 'city', x: 0, y: -60, z: 0, w: 43, d: 31 });

  return m.map;
}

export const school: GameMap = build();
