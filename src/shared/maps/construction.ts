import { MapBuilder } from './builder.ts';
import type { GameMap } from './types.ts';

/*
 * "Baustelle": an open building site. Scaffolding along the north and south,
 * containers in two corners, a pit, and a crane whose load swings across the middle.
 * Inside the hoarding x -22..22, z -15..15. North is -Z.
 */
function build(): GameMap {
  const m = new MapBuilder('construction', 'Baustelle', -14);
  const UP = 3;
  const TOP = 6;
  Object.assign(m.map.colors, {
    carpet: '#b39670', mat: '#a38762', wood: '#c98f55', metal: '#8e96a8', trim: '#4c5366', stair: '#b9bec9', hazard: '#ffc53d',
    accent: '#e5603f', court: '#3f86d8', counter: '#d9d7d0', sofa: '#c4604a', line: '#ffffff',
  });

  // Ground, with the excavation in the south west.
  // The seams are off the round numbers that walking routes use.
  // Trodden earth.
  m.box('carpet', -26, -11.05, -0.5, 0, -19, 19);
  m.box('carpet', -4.05, 26, -0.5, 0, -19, 19);
  m.box('carpet', -11.05, -4.05, -0.5, 0, -19, 6.05);
  m.box('carpet', -11.05, -4.05, -0.5, 0, 10.05, 19);
  // Tyre tracks and patches of mud.
  for (const z of [-3.4, -2, 2, 3.4]) {
    m.box('mat', -21, -1.5, 0, 0.004, z - 0.22, z + 0.22);
    m.box('mat', 1.5, 21, 0, 0.004, z - 0.22, z + 0.22);
  }
  for (const [x0, x1, z0, z1] of [[-19, -16, 8, 10.5], [14, 18.5, -9, -8], [4, 7, 7, 9], [-8, -4.5, -10, -8.5], [17, 20, 5, 7]] as const) m.box('mat', x0, x1, 0, 0.006, z0, z1);
  m.box('wood', -8, -7, -0.12, 0.001, 6, 10);
  m.box('hazard', -11.3, -11, 0, 0.02, 5.7, 10.3);
  m.box('hazard', -4, -3.7, 0, 0.02, 5.7, 10.3);
  m.pit(-11.05, -4.05, 6.05, 10.05, '#8a6a4a');

  // Hoarding around the site. Whoever flies over it is out.
  m.box('wood', -22.3, 22.3, 0, 2.2, -15.3, -15);
  m.box('wood', -22.3, 22.3, 0, 2.2, 15, 15.3);
  m.box('wood', -22.3, -22, 0, 2.2, -15, 15);
  m.box('wood', 22, 22.3, 0, 2.2, -15, 15);
  m.zone(-22.15, 22.15, -1, 14, -15.15, 15.15);

  // Scaffolding. The south one is the north one turned around.
  for (const s of [-1, 1] as const) {
    // `s` is -1 in the north; x and z are given as for the north and mirrored for the south.
    const xs = (a: number, b: number): [number, number] => (s < 0 ? [a, b] : [-b, -a]);
    const zs = (a: number, b: number): [number, number] => (s < 0 ? [a, b] : [-b, -a]);
    const post = (x: number, z: number, top: number) => {
      m.box('metal', ...xs(x - 0.08, x + 0.08), 0, top, ...zs(z - 0.08, z + 0.08));
    };

    // Lower deck with stairs from the side.
    m.box('wood', ...xs(-14, 2), UP - 0.25, UP, ...zs(-14.6, -10.6));
    m.stairs(...xs(-18.5, -14), ...zs(-12.4, -10.6), UP, s < 0 ? '+x' : '-x');
    for (const x of [-10, -6, -2, 1.9]) post(x, -10.7, UP - 0.25);
    for (const x of [-13.9, -10, -6, -2, 1.9]) post(x, -14.52, UP + 1.1);
    m.box('hazard', ...xs(-14, 2), UP + 0.95, UP + 1.05, ...zs(-14.6, -14.5));
    m.box('hazard', ...xs(1.9, 2), UP + 0.95, UP + 1.05, ...zs(-14.5, -10.6));

    // Upper deck, reached from the lower one.
    m.box('wood', ...xs(-10, -2), TOP - 0.25, TOP, ...zs(-14.6, -11.6));
    for (let i = 0; i < 10; i++) {
      const top = UP + 0.3 * (i + 1);
      m.box('stair', ...xs(-13 + 0.3 * i, -12.7 + 0.3 * i), top - 0.3, top, ...zs(-14.5, -13));
    }
    for (const x of [-9.9, -6, -2.1]) {
      m.box('metal', ...xs(x - 0.07, x + 0.07), UP, TOP - 0.25, ...zs(-11.9, -11.76));
      m.box('metal', ...xs(x - 0.07, x + 0.07), UP, TOP + 1.1, ...zs(-14.59, -14.45));
    }
    m.box('hazard', ...xs(-10, -2), TOP + 0.95, TOP + 1.05, ...zs(-14.6, -14.5));

    // Two containers in the other corner, the upper one a step higher.
    m.box(s < 0 ? 'accent' : 'court', ...xs(7, 13), 0, 2.6, ...zs(-14.8, -12));
    m.box(s < 0 ? 'court' : 'accent', ...xs(10.5, 16.5), 2.6, 4.2, ...zs(-14.8, -12.4));
    m.box('trim', ...xs(16.2, 16.5), 0, 2.6, ...zs(-12.7, -12.4));
    // Corrugated sides and the frame around each container.
    for (let x = 7.5; x < 12.8; x += 0.55) m.box('trim', ...xs(x, x + 0.08), 0.12, 2.48, ...zs(-12, -11.97));
    for (let x = 11; x < 16.3; x += 0.55) m.box('trim', ...xs(x, x + 0.08), 2.72, 4.08, ...zs(-12.4, -12.37));
    for (const y of [0, 2.48]) m.box('trim', ...xs(7, 13), y, y + 0.12, ...zs(-12, -11.95));
    for (const y of [2.6, 4.08]) m.box('trim', ...xs(10.5, 16.5), y, y + 0.12, ...zs(-12.4, -12.35));
    m.stairs(...xs(3.4, 7), ...zs(-14.8, -13.2), 2.6, s < 0 ? '+x' : '-x', 0.29);

    // Cover on the ground, clear of the crane and the middle lane.
    m.box('sofa', ...xs(-9.6, -6), 0, 1.3, ...zs(-6.6, -6.2));
    m.furniture('cementbags', 'counter', ...xs(7.6, 9.4), 0, 1, ...zs(-6.4, -5.2));
    m.furniture('cementbags', 'counter', ...xs(8, 9), 1, 1.6, ...zs(-6.2, -5.4));
    m.box('trim', ...xs(13.5, 17), 0, 0.5, ...zs(-7.6, -6.6));
    m.box('trim', ...xs(14, 16.6), 0.5, 0.9, ...zs(-7.4, -6.8));
    // A toilet cabin, the door towards the site.
    m.furniture('toiletcabin', 'court', ...xs(-21.8, -20.3), 0, 2.5, ...zs(-9.4, -7.9), s < 0 ? 0 : Math.PI);
    // A skip behind the stairs, barrels in the corner, a mixer and a cable drum as cover.
    m.furniture('skip', 'metal', ...xs(-18.9, -16.2), 0, 1.2, ...zs(-14.85, -13.5));
    m.furniture('barrel', 'metal', ...xs(20.5, 21.3), 0, 0.95, ...zs(-14.8, -14));
    m.furniture('barrel', 'metal', ...xs(21.2, 21.95), 0, 0.95, ...zs(-14, -13.25));
    m.furniture('mixer', 'metal', ...xs(-21.8, -20.9), 0, 1.3, ...zs(-5.8, -4.6));
    m.furniture('spool', 'wood', ...xs(11.4, 12.8), 0, 0.85, ...zs(-4.4, -3));

    const px = (x: number) => (s < 0 ? x : -x);
    const pz = (z: number) => (s < 0 ? z : -z);
    m.prop('box', px(-4), 0, pz(-8.4), 0.3);
    m.prop('box', px(-4), 0.5, pz(-8.4), -0.2);
    m.prop('box', px(-3.3), 0, pz(-8.5), 0.7);
    m.prop('box', px(12), UP - 3, pz(-9), 0.4);
    m.prop('gascan', px(18), 0, pz(-13.8));
    m.prop('gascan', px(18.7), 0, pz(-13.6));
    m.prop('gascan', px(-21.3), 0, pz(-13.8));
    m.prop('bin', px(-20.5), 0, pz(-6.8));
    m.prop('box', px(-12), UP, pz(-11.4), 0.2);
    m.prop('cooler', px(0.8), UP, pz(-13.6));
    m.prop('bin', px(-3), TOP, pz(-12.2));
    m.prop('box', px(16), 0, pz(-9.2), -0.5);

    m.stand('radio', px(8.5), 1.6, pz(-5.8), 0.4);
    m.stand('openbox', px(-17), 0, pz(-8), 0.8);
    // Odds and ends one can walk through.
    const turn = s < 0 ? 0 : Math.PI;
    m.stand('wheelbarrow', px(15), 0, pz(-13), turn + 1.2);
    m.stand('pallet', px(17.5), 0, pz(-12.4), 0.2);
    m.stand('pallet', px(-8), 0, pz(-5), -0.3);
    m.stand('worklight', px(-21.3), 0, pz(-2.9), turn - Math.PI / 2);
    m.stand('barrier', px(-21.7), 0, pz(-12), 0);
    m.stand('toolbox', px(13.75), 0.5, pz(-7.1), turn + 0.5);
    m.stand('helmet', px(15), 0.9, pz(-7.1), turn + 0.9);
    m.stand('helmet', px(-1), UP, pz(-14.1), turn - 0.4);
    for (const z of [-8.9, 8.9]) m.stand('cone', px(-1.7), 0, z);
    m.map.pads.push({ x: px(-6), y: 0, z: pz(-9), radius: 0.8, speed: 14 });
    m.map.coffee.push({ x: px(-6), y: TOP, z: pz(-12.6) }, { x: px(20.5), y: 0, z: pz(-10) });
  }

  for (const [x, z] of [[-11.6, 5.6], [-3.5, 5.6], [-11.6, 10.5], [-3.5, 10.5]] as const) m.stand('cone', x, 0, z);

  m.map.swing = { x: 0, y: 12.2, z: 0, length: 11.2, amplitude: 0.9, period: 5.6, radius: 1 };
  // The load sweeps across here: a warning on the floor.
  for (let z = -8.5; z < 8.5; z += 1.7) m.box('hazard', -1.25, -1.05, 0, 0.015, z, z + 0.9);
  for (let z = -8.5; z < 8.5; z += 1.7) m.box('hazard', 1.05, 1.25, 0, 0.015, z, z + 0.9);

  m.map.goal = { x: 3.5, y: 0, z: 0 };
  m.ballField(0, 0, -19.6, 19.6, 0, 5, 2.6);
  m.map.mystery.push({ x: -15, y: 0, z: 0 }, { x: 15, y: 0, z: 0 }, { x: -4, y: UP, z: -11.3 }, { x: 4, y: UP, z: 11.3 }, { x: 0, y: 0, z: -12.5 });

  for (const [x, y, z] of [
    [-19.5, 0, -11], [-19.5, 0, -3.5], [-19.5, 0, 4.5], [-18, 0, 11], [19.5, 0, 11], [19.5, 0, 3.5], [19.5, 0, -4.5], [18, 0, -11],
    [-9, 0, -3], [9, 0, 3], [-8, UP, -11.6], [8, UP, 11.6], [-14.5, 0, 9.2], [14.5, 0, -9.2], [-2, 0, 12.5], [2, 0, -12.5],
  ] as const) m.spawn(x, y, z);

  const ground: [number, number][] = [
    [-20, -11], [-20, -5], [-20, 0], [-20, 5], [-20, 11], [20, -11], [20, -5], [20, 0], [20, 5], [20, 11],
    [-15, -9.5], [-15, -4], [-15, 0], [-15, 4], [-15, 9.5], [15, -9.5], [15, -4], [15, 0], [15, 4], [15, 9.5],
    [-10.5, -9], [-10.5, -3.5], [-10.5, 0], [-10.5, 3.5], [10.5, -9], [10.5, -3.5], [10.5, 0], [10.5, 3.5], [10.5, 9],
    [-5, -9], [-5, -4], [-5, 0], [-5, 4], [5, -9], [5, -4], [5, 0], [5, 4], [5, 9],
    [-2.5, -5], [-2.5, 0], [-2.5, 5], [2.5, -5], [2.5, 0], [2.5, 5], [-2.5, -9.5], [2.5, -9.5], [2.5, 9.5], [-2.5, 9.5],
    [-6.8, 5], [-7.5, 11], [-12.5, 8], [-2.5, 8], [0, -12.5], [0, 12.5], [-2.5, 12.5], [2.5, -12.5],
    // Under the decks.
    [-8, -12.2], [-12, -12], [-4, -12.2], [8, 12.2], [12, 12], [4, 12.2],
    // Gaps between containers and scaffolding.
    [5.5, -11], [15, -11], [-5.5, 11], [-15, 11],
  ];
  for (const [x, z] of ground) m.waypoint(x, 0, z);

  // Stairs and decks: the foot of each flight is linked to its head.
  for (const s of [-1, 1] as const) {
    const px = (x: number) => (s < 0 ? x : -x);
    const pz = (z: number) => (s < 0 ? z : -z);
    const lower = [[-12.6, -11.4], [-8, -11.15], [-3.5, -11.15], [0.5, -11.2]].map(([x, z]) => m.waypoint(px(x!), UP, pz(z!)));
    const foot = m.waypoint(px(-19.6), 0, pz(-11.5));
    const head = m.waypoint(px(-13.4), UP, pz(-11.5), [foot, lower[0]!]);
    // Up to the top deck.
    const upperHead = m.waypoint(px(-9.4), TOP, pz(-13.7));
    m.waypoint(px(-13.5), UP, pz(-13.7), [head, upperHead]);
    m.waypoint(px(-6), TOP, pz(-12.8), [upperHead]);
    m.waypoint(px(-3), TOP, pz(-12.8));
    // Onto the containers.
    const box = m.waypoint(px(8), 2.6, pz(-13.4));
    const stairFoot = m.waypoint(px(3), 0, pz(-14));
    m.waypoint(px(2.8), 0, pz(-11.5), [stairFoot]);
    m.waypoint(px(7.4), 2.6, pz(-14), [stairFoot, box]);
  }

  m.poster(-17, 1.25, -14.98, 0, 'BETRETEN\nVERBOTEN', '#e5484d', 1.6, 1.4);
  m.poster(19, 1.25, -14.98, 0, 'HELM TRAGEN\n(wenn gewünscht)', '#4a7fb5', 1.8, 1.3);
  m.poster(17, 1.25, 14.98, Math.PI, 'FERTIG BIS\n2019', '#8e4ec6', 1.6, 1.4);
  m.poster(-19, 1.25, 14.98, Math.PI, 'ELTERN HAFTEN\nFÜR PRAKTIKANTEN', '#30a46c', 1.9, 1.3);
  m.poster(-21.98, 1.25, 3, Math.PI / 2, 'ACHTUNG\nSCHWEBENDE\nLAST', '#e0795a', 1.5, 1.5);
  m.poster(21.98, 1.25, -3, -Math.PI / 2, 'ACHTUNG\nSCHWEBENDE\nLAST', '#e0795a', 1.5, 1.5);
  m.logo(1, 1.5, -14.98, 0, 1.6);
  m.logo(-3, 1.5, 14.98, Math.PI, 1.6);
  m.map.decorations.push({ kind: 'site', x: 0, y: 0, z: 0, w: 44, d: 30 });

  return m.map;
}

export const construction: GameMap = build();
