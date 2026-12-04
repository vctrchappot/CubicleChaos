import * as THREE from 'three';
import { PROP_SHAPES } from '../../shared/content.ts';
import type { GadgetId, PropType } from '../../shared/content.ts';
import type { ItemKind } from '../../shared/protocol.ts';
import { frontPoint, model } from './assets.ts';
import { box, cylinder, group, lathe, mat, ring, sphere, tube } from './build.ts';

/*
 * Props are centred on their physics body, matching PROP_SHAPES. Most come from the
 * asset packs (tools/import-assets.mjs); the rest is built from primitives.
 */
export function propModel(type: PropType): THREE.Group {
  switch (type) {
    case 'chair':
    case 'monitor':
    case 'printer':
    case 'box':
    case 'plant':
    case 'cooler':
    case 'bin':
      return group(model(type));
    case 'coffeemaker': {
      const handle = ring(0.06, 0.014, '#22252c', 0.12, -0.03, -0.07);
      handle.rotation.set(0, 0, 0);
      return group(
        // Base with drip grille, back column, brewing head and water tank.
        box(0.44, 0.1, 0.4, '#22252c', 0, -0.23, 0),
        ...[-0.13, -0.08, -0.03].map((z) => box(0.2, 0.008, 0.016, '#8b8f99', 0, -0.178, z - 0.01)),
        box(0.44, 0.4, 0.16, '#a5333a', 0, 0.02, 0.12),
        box(0.44, 0.13, 0.38, '#a5333a', 0, 0.2, 0.01),
        box(0.36, 0.03, 0.3, '#c93338', 0, 0.275, 0.02),
        box(0.14, 0.3, 0.03, '#7fd0f5', -0.12, 0.02, 0.205),
        cylinder(0.05, 0.035, 0.07, '#22252c', 0, 0.11, -0.07),
        // Buttons and a little display.
        box(0.13, 0.06, 0.012, '#9be8ff', -0.1, 0.2, -0.182),
        cylinder(0.022, 0.022, 0.02, '#ffc53d', 0.07, 0.2, -0.18).rotateX(Math.PI / 2),
        cylinder(0.022, 0.022, 0.02, '#c9ccd4', 0.14, 0.2, -0.18).rotateX(Math.PI / 2),
        // The pot.
        lathe([[0, -0.1], [0.085, -0.1], [0.11, -0.04], [0.105, 0.02], [0.075, 0.06], [0.085, 0.075], [0, 0.075]], '#6b4a33', 0, -0.075, -0.07),
        ring(0.082, 0.012, '#c9ccd4', 0, 0, -0.07),
        handle,
      );
    }
    case 'ball': {
      const r = (PROP_SHAPES.ball as { r: number }).r;
      const band = new THREE.Mesh(new THREE.TorusGeometry(r * 0.99, 0.03, 8, 48), mat('#ffffff'));
      const band2 = band.clone();
      band2.rotation.y = Math.PI / 2;
      const band3 = band.clone();
      band3.rotation.x = Math.PI / 2;
      return group(sphere(r, '#e93d82', 0, 0, 0, 3), band, band2, band3, cylinder(0.045, 0.045, 0.02, '#22252c', 0, r, 0));
    }
    case 'bigball': {
      // A stress ball the size of a car wheel, with a face so one can see it roll.
      const r = (PROP_SHAPES.bigball as { r: number }).r;
      const band = (rx: number, ry: number) => {
        const m = new THREE.Mesh(new THREE.TorusGeometry(r * 0.995, 0.045, 8, 56), mat('#221a3a'));
        m.rotation.set(rx, ry, 0);
        return m;
      };
      const eye = (x: number) => group(sphere(0.13, '#ffffff', x, 0.2, -r * 0.92, 2), sphere(0.062, '#221a3a', x, 0.2, -r * 0.92 - 0.1, 2));
      const mouth = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.045, 8, 24, Math.PI), mat('#221a3a'));
      mouth.position.set(0, -0.1, -r * 0.95);
      mouth.rotation.z = Math.PI;
      return group(sphere(r, '#ffd23f', 0, 0, 0, 3), band(Math.PI / 2, 0), band(0, Math.PI / 2), eye(-0.28), eye(0.28), mouth);
    }
    case 'gascan':
      return group(
        // A bottle with domed shoulders, welded rings, a warning label and a valve with guard.
        lathe([[0, -0.45], [0.17, -0.45], [0.2, -0.41], [0.2, 0.27], [0.18, 0.34], [0.12, 0.39], [0.06, 0.41], [0, 0.41]], '#d93036'),
        ring(0.19, 0.016, '#8b1f23', 0, -0.4, 0),
        ring(0.2, 0.012, '#8b1f23', 0, 0.24, 0),
        cylinder(0.204, 0.204, 0.16, '#ffc53d', 0, -0.04, 0),
        box(0.09, 0.09, 0.012, '#22252c', 0, -0.04, -0.204),
        cylinder(0.05, 0.05, 0.06, '#8b8f99', 0, 0.43, 0),
        ring(0.075, 0.012, '#22252c', 0, 0.48, 0),
        box(0.15, 0.012, 0.012, '#22252c', 0, 0.48, 0),
        box(0.012, 0.012, 0.15, '#22252c', 0, 0.48, 0),
      );
  }
}

/** Hand-held gadget, pointing towards -Z, grip near the origin. */
export function gadgetModel(id: GadgetId): THREE.Group {
  const along = (m: THREE.Mesh): THREE.Mesh => {
    m.rotation.x = Math.PI / 2;
    return m;
  };
  switch (id) {
    case 'boxer': {
      const { body, mouth } = toyBody('gun-boxer');
      const fist = group(
        box(0.18, 0.16, 0.13, '#e5484d'),
        ...[-0.063, -0.021, 0.021, 0.063].map((x) => box(0.04, 0.06, 0.07, '#c93338', x, 0.055, -0.055)),
        box(0.07, 0.09, 0.09, '#c93338', -0.11, -0.02, -0.01),
        box(0.15, 0.13, 0.05, '#ffffff', 0, 0, 0.085),
      );
      fist.position.copy(mouth).z -= 0.07;
      fist.name = 'tip';
      return group(body, fist);
    }
    case 'taser': {
      const { body, mouth } = toyBody('gun-taser');
      const prong = (x: number) => box(0.016, 0.016, 0.08, '#c9ccd4', x, mouth.y, mouth.z - 0.03);
      const spark = (x: number) => {
        const s = sphere(0.018, '#9be8ff', x, mouth.y, mouth.z - 0.075, 0);
        s.material = mat('#9be8ff', '#2a7fa8');
        return s;
      };
      return group(body, prong(-0.03), prong(0.03), spark(-0.03), spark(0.03));
    }
    case 'blower': {
      const { body, mouth } = toyBody('gun-blower');
      return group(
        body,
        along(cylinder(0.095, 0.055, 0.16, '#4d515b', 0, mouth.y, mouth.z - 0.05)),
        along(cylinder(0.1, 0.1, 0.1, '#30a46c', 0, mouth.y, 0.08)),
        along(cylinder(0.07, 0.07, 0.03, '#22252c', 0, mouth.y, 0.145)),
      );
    }
    case 'extinguisher': {
      // Held sideways with the valve pointing forward.
      const can = model('extinguisher', 0, 0, -0.07);
      can.rotation.x = -Math.PI / 2;
      return group(can, along(cylinder(0.045, 0.02, 0.12, '#22252c', 0, 0, -0.32)));
    }
    case 'banana':
      return bananaModel(0.9);
    case 'pad':
      return group(
        cylinder(0.17, 0.19, 0.07, '#8e4ec6', 0, 0, -0.06, 28),
        ring(0.165, 0.018, '#d6b3f2', 0, 0.037, -0.06),
        cylinder(0.11, 0.11, 0.03, '#d6b3f2', 0, 0.045, -0.06, 28),
        ring(0.075, 0.008, '#8e4ec6', 0, 0.062, -0.06),
        ...[0, 1, 2, 3].map((i) => cylinder(0.022, 0.028, 0.04, '#22252c', Math.sin(i * 1.571 + 0.785) * 0.15, -0.05, -0.06 + Math.cos(i * 1.571 + 0.785) * 0.15)),
      );
    case 'confetti': {
      const { body, mouth } = toyBody('gun-confetti');
      // A striped party horn as barrel, with a few snippets already falling out.
      const horn = along(cylinder(0.05, 0.13, 0.17, '#ff5fa2', 0, mouth.y, mouth.z - 0.07));
      const rim = (z: number, r: number, color: string) => {
        const hoop = new THREE.Mesh(new THREE.TorusGeometry(r, 0.014, 8, 24), mat(color));
        hoop.position.set(0, mouth.y, mouth.z - z);
        return hoop;
      };
      const bits = ([['#ffd23f', -0.05, 0.05], ['#35c4ff', 0.06, 0.02], ['#5fdd6a', 0.01, -0.06], ['#ffffff', -0.02, 0]] as const)
        .map(([color, x, y], i) => {
          const bit = box(0.035, 0.035, 0.008, color, x, mouth.y + y, mouth.z - 0.17 - i * 0.012);
          bit.rotation.set(i, i * 2, i * 0.7);
          return bit;
        });
      return group(body, horn, rim(0.155, 0.128, '#ffd23f'), rim(0.07, 0.09, '#35c4ff'), ...bits);
    }
    case 'cake': {
      const { body, mouth } = toyBody('gun-cake');
      const pie = cakeModel(0.42);
      pie.position.set(0, mouth.y - 0.02, mouth.z - 0.09);
      pie.name = 'tip';
      return group(body, pie);
    }
    case 'chicken': {
      const { body, mouth } = toyBody('gun-chicken');
      const bird = chickenModel(0.46);
      bird.position.set(0, mouth.y + 0.02, mouth.z - 0.1);
      bird.name = 'tip';
      return group(body, bird);
    }
    case 'plunger': {
      const { body, mouth } = toyBody('gun-plunger');
      const cup = along(cylinder(0.04, 0.11, 0.09, '#e5484d', 0, mouth.y, mouth.z - 0.13));
      cup.name = 'tip';
      return group(body, along(cylinder(0.022, 0.022, 0.12, '#c89a63', 0, mouth.y, mouth.z - 0.04)), cup);
    }
    case 'stamp': return group(stampModel());
    case 'hammer': {
      const head = along(cylinder(0.1, 0.1, 0.26, '#e5484d', 0, 0.3, -0.12));
      head.rotation.set(0, 0, Math.PI / 2);
      const caps = [-1, 1].map((side) => {
        const cap = cylinder(0.115, 0.115, 0.04, '#ffc53d', side * 0.15, 0.3, -0.12);
        cap.rotation.z = Math.PI / 2;
        return cap;
      });
      const handle = cylinder(0.03, 0.035, 0.36, '#ffc53d', 0, 0.12, -0.06);
      handle.rotation.x = -0.35;
      const bellows = [-0.08, -0.04, 0, 0.04, 0.08].map((x) => {
        const fold = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.014, 8, 28), mat('#c93338'));
        fold.rotation.y = Math.PI / 2;
        fold.position.set(x, 0.3, -0.12);
        return fold;
      });
      const grip = [-0.1, -0.06, -0.02].map((y) => {
        const wrap = ring(0.038, 0.01, '#22252c', 0, y + 0.06, -0.06 - (y - 0.06) * 0.36);
        wrap.rotation.x = Math.PI / 2 - 0.35;
        return wrap;
      });
      return group(handle, head, ...caps, ...bellows, ...grip);
    }
    case 'glue':
      return group(
        along(cylinder(0.08, 0.1, 0.28, '#fbfaf7', 0, 0, -0.08)),
        along(cylinder(0.103, 0.103, 0.11, '#ad7f58', 0, 0, -0.06)),
        ...[-0.12, 0, 0.055].map((z) => new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.008, 8, 28), mat('#d9d4c8')).translateZ(z)),
        along(cylinder(0.03, 0.06, 0.07, '#f76b15', 0, 0, -0.26)),
        ...[-0.24, -0.265, -0.29].map((z) => new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.007, 6, 20), mat('#c4540c')).translateZ(z)),
        along(cylinder(0.012, 0.025, 0.05, '#f76b15', 0, 0, -0.32)),
      );
    case 'gravity': {
      const { body, mouth } = toyBody('gun-gravity');
      const core = sphere(0.062, '#7cf2e0', 0, mouth.y, mouth.z - 0.08, 1);
      core.material = mat('#7cf2e0', '#0f7a6c');
      core.name = 'tip';
      const claw = (x: number, y: number) => box(0.022, 0.022, 0.15, '#d6b3f2', x, mouth.y + y, mouth.z - 0.04);
      return group(body, claw(-0.085, 0.03), claw(0.085, 0.03), claw(0, -0.085), core);
    }
  }
}

/** A repainted blaster from the gun pack that serves as the body of a gadget. */
function toyBody(name: string): { body: THREE.Mesh; mouth: THREE.Vector3 } {
  const body = model(name);
  return { body, mouth: frontPoint(body.geometry) };
}

export function bananaModel(scale = 1): THREE.Group {
  // The empty end stands up in a curve, four strips of peel flop onto the floor.
  const g = group(
    tube([[0, 0.015, 0], [0.004, 0.07, -0.004], [-0.012, 0.12, -0.012]], 0.052, 0.024, '#ffd53d'),
    sphere(0.026, '#7a5a35', -0.013, 0.126, -0.013, 0),
  );
  for (let i = 0; i < 4; i++) {
    const reach = 0.27 + (i % 2) * 0.04;
    const outside = tube([[0, 0.045, 0.02], [0, 0.03, 0.1], [0.012, 0.014, reach * 0.7], [0.03, 0.02, reach]], 0.05, 0.012, '#ffd53d', 0.34);
    const inside = tube([[0, 0.056, 0.02], [0, 0.04, 0.1], [0.012, 0.022, reach * 0.65]], 0.03, 0.006, '#fff0b3', 0.2);
    const arm = group(outside, inside, sphere(0.013, '#7a5a35', 0.03, 0.02, reach, 0));
    arm.rotation.y = (i * Math.PI) / 2 + 0.3;
    g.add(arm);
  }
  g.scale.setScalar(scale);
  return g;
}

/** A cream pie with a cherry on top. */
function cakeModel(scale = 1): THREE.Group {
  const g = group(
    cylinder(0.24, 0.2, 0.09, '#e0a458', 0, -0.05, 0, 24),
    cylinder(0.22, 0.23, 0.08, '#fff7e3', 0, 0.03, 0, 24),
    ...Array.from({ length: 8 }, (_, i) => sphere(0.052, '#ffffff', Math.sin(i * 0.785) * 0.17, 0.08, Math.cos(i * 0.785) * 0.17, 0)),
    sphere(0.075, '#ffffff', 0, 0.1, 0, 1),
    sphere(0.045, '#e5484d', 0, 0.18, 0, 1),
  );
  g.scale.setScalar(scale);
  return g;
}

/** The rubber chicken, beak towards -Z: long, yellow and surprised. */
function chickenModel(scale = 1): THREE.Group {
  const eye = (side: number) => group(sphere(0.036, '#ffffff', side * 0.055, 0.22, -0.2, 1), sphere(0.017, '#22252c', side * 0.078, 0.22, -0.222, 0));
  const leg = (side: number) => group(
    tube([[side * 0.06, -0.06, 0.1], [side * 0.08, -0.14, 0.2], [side * 0.08, -0.17, 0.3]], 0.022, 0.016, '#ff8a3d'),
    box(0.07, 0.015, 0.07, '#ff8a3d', side * 0.08, -0.17, 0.32),
  );
  const g = group(
    sphere(0.14, '#ffe066', 0, 0, 0.06, 1),
    tube([[0, 0.02, 0], [0, 0.09, -0.1], [0, 0.19, -0.14]], 0.085, 0.05, '#ffe066'),
    sphere(0.085, '#ffe066', 0, 0.21, -0.16, 1),
    box(0.06, 0.035, 0.1, '#ff8a3d', 0, 0.2, -0.27),
    box(0.025, 0.08, 0.09, '#e5484d', 0, 0.31, -0.14),
    sphere(0.028, '#e5484d', 0, 0.12, -0.23, 0),
    eye(-1), eye(1), leg(-1), leg(1),
    box(0.02, 0.09, 0.14, '#ffe066', -0.14, 0.02, 0.07),
    box(0.02, 0.09, 0.14, '#ffe066', 0.14, 0.02, 0.07),
  );
  g.scale.setScalar(scale);
  return g;
}

/** Rubber stamp, face towards -Z. */
function stampModel(): THREE.Group {
  const neck = lathe([[0.062, -0.06], [0.04, -0.035], [0.032, 0.02], [0.045, 0.05], [0.058, 0.058]], '#c89a63', 0, 0, -0.04);
  neck.rotation.x = Math.PI / 2;
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.058, 0.012, 8, 28), mat('#c9ccd4'));
  collar.position.z = -0.1;
  return group(
    box(0.2, 0.15, 0.05, '#22252c', 0, 0, -0.2),
    box(0.22, 0.17, 0.07, '#e93d82', 0, 0, -0.14),
    box(0.13, 0.09, 0.012, '#ffffff', 0, 0.082, -0.14),
    neck,
    collar,
    sphere(0.075, '#c89a63', 0, 0, 0.055, 1),
  );
}

export function itemModel(kind: ItemKind): THREE.Group {
  switch (kind) {
    case 'cake':
      return group(cakeModel(1.3));
    case 'chicken':
      return group(chickenModel(1.5));
    case 'stamp': {
      const g = stampModel();
      g.scale.setScalar(1.7);
      return group(g);
    }
    case 'glueshot':
      return group(
        sphere(0.13, '#f1d9a0', 0, 0, 0, 1),
        sphere(0.07, '#f1d9a0', 0.09, 0.05, 0.08, 0),
        sphere(0.055, '#f1d9a0', -0.1, -0.04, 0.09, 0),
        tube([[0, 0, 0.08], [0.01, -0.02, 0.2], [-0.01, -0.05, 0.3]], 0.07, 0.008, '#f1d9a0'),
      );
    case 'glue': {
      const material = new THREE.MeshLambertMaterial({ color: '#d9a441', transparent: true, opacity: 0.8, depthWrite: false });
      const g = new THREE.Group();
      // A few overlapping discs make a splat instead of a perfect circle.
      for (const [x, z, r] of [[0, 0, 1.12], [0.75, 0.35, 0.5], [-0.65, 0.6, 0.42], [-0.5, -0.78, 0.45], [0.55, -0.7, 0.38]] as const) {
        const disc = new THREE.Mesh(new THREE.CircleGeometry(r, 32), material);
        disc.rotation.x = -Math.PI / 2;
        disc.position.set(x, 0.018 + g.children.length * 0.002, z);
        g.add(disc);
      }
      return g;
    }
    case 'fist': {
      const g = group(
        box(0.56, 0.5, 0.4, '#e5484d'),
        ...[-0.2, -0.067, 0.067, 0.2].map((x) => box(0.13, 0.2, 0.22, '#c93338', x, 0.18, -0.17)),
        box(0.2, 0.28, 0.28, '#c93338', -0.36, -0.06, -0.02),
        box(0.4, 0.38, 0.14, '#ffffff', 0, 0, 0.27),
        box(0.43, 0.41, 0.04, '#c9ccd4', 0, 0, 0.33),
      );
      for (let i = 0; i < 6; i++) {
        const coil = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.025, 8, 24), mat('#c9ccd4'));
        coil.position.z = 0.42 + i * 0.09;
        g.add(coil);
      }
      return g;
    }
    case 'plunger': {
      const cup = lathe([[0.2, -0.09], [0.19, -0.05], [0.15, 0.03], [0.09, 0.075], [0.04, 0.09]], '#e5484d', 0, 0, -0.08);
      (cup.material as THREE.Material).side = THREE.DoubleSide;
      const stick = cylinder(0.035, 0.035, 0.34, '#c89a63', 0, 0, 0.15);
      cup.rotation.x = Math.PI / 2;
      stick.rotation.x = Math.PI / 2;
      const lip = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.016, 8, 28), mat('#c93338'));
      lip.position.z = -0.165;
      return group(cup, lip, stick, sphere(0.045, '#c89a63', 0, 0, 0.32, 0));
    }
    case 'banana':
      return bananaModel(1.15);
    case 'pad': {
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.07, 10, 48), mat('#d6b3f2', '#3c1d5a'));
      rim.rotation.x = Math.PI / 2;
      rim.position.y = 0.08;
      const top = cylinder(0.62, 0.66, 0.12, '#8e4ec6', 0, 0.06, 0, 40);
      top.name = 'top';
      // Springs around the cloth, like on a real trampoline.
      const springs = Array.from({ length: 12 }, (_, i) => {
        const spring = box(0.04, 0.03, 0.13, '#c9ccd4', 0, 0.1, 0);
        spring.rotation.y = (i / 12) * Math.PI * 2;
        spring.position.x = Math.sin(spring.rotation.y) * 0.65;
        spring.position.z = Math.cos(spring.rotation.y) * 0.65;
        return spring;
      });
      return group(top, rim, ...springs);
    }
    case 'puddle': {
      const water = new THREE.Mesh(
        new THREE.CircleGeometry(1.5, 40),
        new THREE.MeshLambertMaterial({ color: '#7fd0f5', transparent: true, opacity: 0.55, depthWrite: false }),
      );
      water.rotation.x = -Math.PI / 2;
      water.position.y = 0.015;
      const splashes = [[1.35, 0.7, 0.26], [-1.5, 0.15, 0.2], [-0.5, -1.45, 0.3], [0.6, 1.55, 0.16], [1.2, -1.15, 0.13]].map(([x, z, r]) => {
        const drop = new THREE.Mesh(new THREE.CircleGeometry(r, 24), water.material);
        drop.rotation.x = -Math.PI / 2;
        drop.position.set(x!, 0.017, z!);
        return drop;
      });
      return group(water, ...splashes);
    }
  }
}

/** The prize of the golden mug mode, with a beam of light so it can be found. */
export function goldMugModel(): THREE.Group {
  const gold = new THREE.MeshLambertMaterial({ color: '#ffc21a', emissive: '#7a5200', flatShading: true });
  const cup = model('mug');
  cup.material = gold;
  cup.scale.setScalar(1.8);
  cup.name = 'cup';
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.34, 5, 12, 1, true),
    new THREE.MeshBasicMaterial({ color: '#ffe27a', transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide }),
  );
  beam.position.y = 2.5;
  beam.name = 'beam';
  return group(cup, beam);
}

/** Chefsessel: a golden office chair in a glowing circle. The circle is scaled to the zone. */
export function zoneModel(): THREE.Group {
  const gold = new THREE.MeshLambertMaterial({ color: '#ffc21a', emissive: '#6e4a00', flatShading: true });
  const seat = model('chair');
  seat.material = gold;
  seat.position.y = 0.5;
  seat.name = 'seat';
  const glow = (name: string, geometry: THREE.BufferGeometry, opacity: number) => {
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: '#ffe27a', transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide }));
    mesh.name = name;
    return mesh;
  };
  const ring = glow('rim', new THREE.TorusGeometry(1, 0.025, 6, 48), 0.95);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.05;
  const wall = glow('wall', new THREE.CylinderGeometry(1, 1, 0.7, 48, 1, true), 0.2);
  wall.position.y = 0.35;
  const beam = glow('beam', new THREE.CylinderGeometry(0.16, 0.3, 5, 12, 1, true), 0.2);
  beam.position.y = 3.9;
  return group(seat, ring, wall, beam);
}

/** The deadline: a cartoon bomb with a burning fuse. */
export function deadlineModel(): THREE.Group {
  const body = new THREE.Mesh(new THREE.IcosahedronGeometry(0.27, 2), new THREE.MeshLambertMaterial({ color: '#2a2f3d', flatShading: true }));
  body.name = 'body';
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.268, 0.035, 6, 28), new THREE.MeshLambertMaterial({ color: '#ff4d5e', emissive: '#7a0d18' }));
  band.rotation.x = Math.PI / 2;
  band.name = 'band';
  const spark = new THREE.Mesh(new THREE.OctahedronGeometry(0.08), new THREE.MeshBasicMaterial({ color: '#ffd23f' }));
  spark.position.set(0.12, 0.47, 0);
  spark.name = 'spark';
  return group(
    body, band, spark,
    cylinder(0.075, 0.09, 0.09, '#9aa0ab', 0, 0.28, 0),
    tube([[0, 0.3, 0], [0.02, 0.4, 0], [0.12, 0.46, 0]], 0.018, 0.012, '#c7a46a'),
  );
}

/** The coffee pickup. */
export function coffeeModel(): THREE.Group {
  return group(model('mug'), cylinder(0.12, 0.12, 0.02, '#5b3a22', 0, 0.12, -0.065));
}
