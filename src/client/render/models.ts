import * as THREE from 'three';
import { PROP_SHAPES } from '../../shared/content.ts';
import type { GadgetId, PropType } from '../../shared/content.ts';
import type { ItemKind } from '../../shared/protocol.ts';
import { frontPoint, model } from './assets.ts';
import { box, cylinder, group, mat, sphere } from './build.ts';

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
    case 'coffeemaker':
      return group(
        box(0.44, 0.14, 0.4, '#22252c', 0, -0.21, 0),
        box(0.44, 0.4, 0.16, '#a5333a', 0, 0.06, 0.12),
        box(0.44, 0.12, 0.4, '#a5333a', 0, 0.22, 0),
        cylinder(0.11, 0.09, 0.2, '#6b4a33', 0, -0.04, -0.07),
      );
    case 'ball': {
      const r = (PROP_SHAPES.ball as { r: number }).r;
      const band = new THREE.Mesh(new THREE.TorusGeometry(r * 0.99, 0.035, 6, 24), mat('#ffffff'));
      const band2 = band.clone();
      band2.rotation.y = Math.PI / 2;
      return group(sphere(r, '#e93d82', 0, 0, 0, 2), band, band2);
    }
    case 'gascan':
      return group(
        cylinder(0.2, 0.2, 0.78, '#d93036', 0, -0.05, 0),
        cylinder(0.08, 0.2, 0.1, '#d93036', 0, 0.39, 0),
        cylinder(0.06, 0.06, 0.08, '#8b8f99', 0, 0.45, 0),
        cylinder(0.203, 0.203, 0.14, '#ffc53d', 0, -0.02, 0),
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
      const fist = group(box(0.18, 0.16, 0.15, '#e5484d'), box(0.18, 0.06, 0.07, '#c93338', 0, 0.09, -0.03), box(0.07, 0.09, 0.09, '#c93338', -0.12, -0.02, 0));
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
      return group(cylinder(0.17, 0.19, 0.07, '#8e4ec6', 0, 0, -0.06, 14), cylinder(0.11, 0.11, 0.03, '#d6b3f2', 0, 0.045, -0.06, 14));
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
      return group(handle, head, ...caps);
    }
    case 'glue':
      return group(
        along(cylinder(0.08, 0.1, 0.28, '#fbfaf7', 0, 0, -0.08)),
        along(cylinder(0.103, 0.103, 0.11, '#ad7f58', 0, 0, -0.06)),
        along(cylinder(0.03, 0.06, 0.07, '#f76b15', 0, 0, -0.26)),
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
  const g = group(
    box(0.11, 0.05, 0.12, '#ffd53d', 0, 0.025, 0),
    sphere(0.045, '#7a5a35', 0, 0.09, 0, 0),
    box(0.05, 0.08, 0.05, '#ffd53d', 0, 0.06, 0),
  );
  for (let i = 0; i < 4; i++) {
    const peel = box(0.075, 0.022, 0.24, '#ffd53d', 0, 0.016, 0.15);
    const tip = box(0.05, 0.018, 0.07, '#e0b020', 0, 0.026, 0.29);
    const arm = group(peel, tip);
    arm.rotation.y = (i * Math.PI) / 2 + 0.3;
    g.add(arm);
  }
  g.scale.setScalar(scale);
  return g;
}

/** Rubber stamp, face towards -Z. */
function stampModel(): THREE.Group {
  const parts = [
    box(0.2, 0.15, 0.05, '#22252c', 0, 0, -0.2),
    box(0.22, 0.17, 0.07, '#e93d82', 0, 0, -0.14),
    cylinder(0.035, 0.05, 0.12, '#c89a63', 0, 0, -0.05),
    sphere(0.075, '#c89a63', 0, 0, 0.04, 1),
  ];
  parts[2]!.rotation.x = Math.PI / 2;
  return group(...parts);
}

export function itemModel(kind: ItemKind): THREE.Group {
  switch (kind) {
    case 'stamp': {
      const g = stampModel();
      g.scale.setScalar(1.7);
      return group(g);
    }
    case 'glueshot':
      return group(sphere(0.13, '#f1d9a0', 0, 0, 0, 1), sphere(0.07, '#f1d9a0', 0.09, 0.05, 0.08, 0));
    case 'glue': {
      const material = new THREE.MeshLambertMaterial({ color: '#d9a441', transparent: true, opacity: 0.8, depthWrite: false });
      const g = new THREE.Group();
      // A few overlapping discs make a splat instead of a perfect circle.
      for (const [x, z, r] of [[0, 0, 1.12], [0.75, 0.35, 0.5], [-0.65, 0.6, 0.42], [-0.5, -0.78, 0.45], [0.55, -0.7, 0.38]] as const) {
        const disc = new THREE.Mesh(new THREE.CircleGeometry(r, 18), material);
        disc.rotation.x = -Math.PI / 2;
        disc.position.set(x, 0.018 + g.children.length * 0.002, z);
        g.add(disc);
      }
      return g;
    }
    case 'fist': {
      const g = group(box(0.56, 0.5, 0.46, '#e5484d'), box(0.56, 0.18, 0.22, '#c93338', 0, 0.27, -0.1), box(0.2, 0.28, 0.28, '#c93338', -0.36, -0.06, 0), box(0.4, 0.38, 0.14, '#ffffff', 0, 0, 0.3));
      for (let i = 0; i < 4; i++) {
        const coil = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.025, 6, 14), mat('#c9ccd4'));
        coil.position.z = 0.45 + i * 0.12;
        g.add(coil);
      }
      return g;
    }
    case 'plunger': {
      const cup = cylinder(0.08, 0.2, 0.17, '#e5484d', 0, 0, -0.08);
      const stick = cylinder(0.035, 0.035, 0.34, '#c89a63', 0, 0, 0.15);
      cup.rotation.x = Math.PI / 2;
      stick.rotation.x = Math.PI / 2;
      return group(cup, stick);
    }
    case 'banana':
      return bananaModel(1.15);
    case 'pad': {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.07, 8, 28), mat('#d6b3f2', '#3c1d5a'));
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.08;
      const top = cylinder(0.62, 0.66, 0.12, '#8e4ec6', 0, 0.06, 0, 24);
      top.name = 'top';
      return group(top, ring);
    }
    case 'puddle': {
      const water = new THREE.Mesh(
        new THREE.CircleGeometry(1.5, 22),
        new THREE.MeshLambertMaterial({ color: '#7fd0f5', transparent: true, opacity: 0.55, depthWrite: false }),
      );
      water.rotation.x = -Math.PI / 2;
      water.position.y = 0.015;
      return group(water);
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

/** The coffee pickup. */
export function coffeeModel(): THREE.Group {
  return group(model('mug'), cylinder(0.12, 0.12, 0.02, '#5b3a22', 0, 0.12, -0.065));
}
