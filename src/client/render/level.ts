import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Decoration, GameMap, Goal, MapBox, Material, Swing } from '../../shared/maps/types.ts';
import { makeRandom } from '../../shared/math.ts';
import { swingAt } from '../../shared/swing.ts';
import { TEAMS } from '../../shared/content.ts';
import { model, modelGeometry } from './assets.ts';
import { bake, box, cylinder, disposeTree, group, mat, sphere, painted, textTexture } from './build.ts';
import { coffeeModel, itemModel } from './models.ts';
import { shadedBox, solidLookup } from './shading.ts';
import { skyline } from './skyline.ts';
import { surface } from './surfaces.ts';

const COLORS: Record<Material, string> = {
  floor: '#ddd6c9', carpet: '#8fa6b8', wall: '#f4f0e8', trim: '#4d5566', desk: '#e8d2ac', partition: '#6f9fb0',
  stair: '#c7b49a', ceiling: '#f6f3ec', counter: '#dfe3e6', rack: '#2f3542', metal: '#9aa0ab', hazard: '#ffc53d',
  terrace: '#b7bcc4', wood: '#b9845a', sofa: '#e0795a', accent: '#30a46c', court: '#d9a566', mat: '#3f7fd1', line: '#ffffff',
};

/** How round the edges are. Floors and ceilings are made of slabs that must stay seamless. */
const BEVEL: Partial<Record<Material, number>> = {
  wall: 0.02, trim: 0.035, partition: 0.04, wood: 0.035, mat: 0.08, counter: 0.03, sofa: 0.1, accent: 0.07, rack: 0.03, metal: 0.03,
};

/** Visual trim: skirting boards, window sills, worktops and rails. None of it collides. */
function trims(boxes: readonly MapBox[]): MapBox[] {
  const extra: MapBox[] = [];
  const around = (b: MapBox, mat: Material, y0: number, y1: number, out: number) =>
    extra.push({ mat, x0: b.x0 - out, x1: b.x1 + out, y0, y1, z0: b.z0 - out, z1: b.z1 + out });
  for (const b of boxes) {
    if (b.hidden) continue;
    const height = b.y1 - b.y0;
    if (b.mat === 'wall') {
      // Facade sills are low walls; everything tall that stands on a floor gets a skirting.
      if (b.y0 === 0 && height < 0.5) around(b, 'ceiling', b.y1 - 0.05, b.y1 + 0.004, 0.05);
      else if (b.y0 === 0) around(b, 'trim', 0, 0.13, 0.025);
      // Room dividers get door frames and a capping.
      if (b.y0 === 0 && b.y1 > 3 && b.y1 < 3.5) {
        const alongX = b.x1 - b.x0 > b.z1 - b.z0;
        for (const end of alongX ? [b.x0, b.x1] : [b.z0, b.z1]) {
          extra.push(alongX
            ? { mat: 'metal', x0: end - 0.045, x1: end + 0.045, y0: 0, y1: b.y1, z0: b.z0 - 0.025, z1: b.z1 + 0.025 }
            : { mat: 'metal', x0: b.x0 - 0.025, x1: b.x1 + 0.025, y0: 0, y1: b.y1, z0: end - 0.045, z1: end + 0.045 });
        }
        around(b, 'metal', b.y1 - 0.06, b.y1 + 0.006, 0.022);
      }
    } else if (b.mat === 'counter') around(b, 'trim', b.y1 - 0.07, b.y1 + 0.004, 0.04);
    else if (b.mat === 'partition') {
      around(b, 'metal', b.y1 - 0.05, b.y1 + 0.004, 0.015);
      around(b, 'metal', 0, 0.07, 0.015);
    } else if (b.mat === 'trim' && b.y0 === 0 && height > 2.5 && b.x1 - b.x0 < 0.5 && b.z1 - b.z0 < 0.5) {
      // Foot and head of the pillars.
      around(b, 'metal', 0, 0.14, 0.06);
      around(b, 'metal', b.y1 - 0.16, b.y1, 0.06);
    } else if (b.mat === 'metal' && b.y0 === 0 && height < 1) around(b, 'trim', b.y1 - 0.02, b.y1 + 0.05, 0.035);
    else if (b.mat === 'rack') {
      for (const x of [b.x0, b.x1]) {
        for (const z of [b.z0, b.z1]) extra.push({ mat: 'metal', x0: x - 0.035, x1: x + 0.035, y0: b.y0, y1: b.y1 + 0.02, z0: z - 0.035, z1: z + 0.035 });
      }
    } else if (b.mat === 'wood' && b.y0 === 0 && b.y1 === 0.9) {
      // Grooves of a vaulting box.
      for (const y of [0.3, 0.6]) around(b, 'trim', y - 0.012, y + 0.012, 0.004);
    }
    else if (b.mat === 'stair') around(b, 'trim', b.y1 - 0.04, b.y1 + 0.003, 0.004);
  }
  return extra;
}

/** Frame around one pane, relative to its centre. Balustrades get a handrail. */
function paneFrame(pane: { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number }): THREE.BufferGeometry {
  const alongX = pane.x1 - pane.x0 > pane.z1 - pane.z0;
  const width = alongX ? pane.x1 - pane.x0 : pane.z1 - pane.z0;
  const height = pane.y1 - pane.y0;
  const depth = (alongX ? pane.z1 - pane.z0 : pane.x1 - pane.x0) + 0.035;
  const bar = (w: number, h: number, x: number, y: number, d = depth) => new THREE.BoxGeometry(w, h, d).translate(x, y, 0);
  const parts = [
    bar(width, 0.045, 0, height / 2 - 0.022), bar(width, 0.045, 0, -height / 2 + 0.022),
    bar(0.045, height, -width / 2 + 0.022, 0), bar(0.045, height, width / 2 - 0.022, 0),
  ];
  if (height > 2.5) parts.push(bar(width, 0.035, 0, height * 0.22));
  else if (height <= 1.1) parts.push(bar(width, 0.045, 0, height / 2 + 0.012, 0.095));
  const merged = mergeGeometries(parts);
  if (!alongX) merged.rotateY(Math.PI / 2);
  for (const part of parts) part.dispose();
  return merged;
}

/** Walls of a bottomless hole, fading into the dark. */
function pit(d: Decoration): THREE.Mesh {
  const tiled = surface('terrace')!;
  const geometry = new THREE.BoxGeometry(d.w!, d.h!, d.d!, 4, 8, 4);
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const uv = geometry.getAttribute('uv');
  const colors = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    const side = Math.abs(normal.getX(i)) > 0.5;
    uv.setXY(i, (side ? position.getZ(i) : position.getX(i)) / tiled.size, (Math.abs(normal.getY(i)) > 0.5 ? position.getZ(i) : position.getY(i)) / tiled.size);
    colors.fill(0.12 + 0.88 * Math.max(0, position.getY(i) / d.h! + 0.5) ** 2, i * 3, i * 3 + 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  // Seen from inside only.
  const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ color: d.color ?? '#9aa0ab', map: tiled.texture, vertexColors: true, side: THREE.BackSide }));
  // The upper edge sits right under the floor slabs.
  mesh.position.set(d.x, -0.5 - d.h! / 2, d.z);
  return mesh;
}

/** A round ventilation duct with flanges, hanging under the ceiling. */
function duct(d: Decoration): THREE.Group {
  const length = d.w!;
  const pipe = cylinder(0.24, 0.24, length, '#c3c8cf');
  pipe.rotation.z = Math.PI / 2;
  const parts: THREE.Object3D[] = [pipe];
  for (let x = -length / 2 + 0.6; x < length / 2; x += 2.4) {
    const flange = cylinder(0.275, 0.275, 0.09, '#9aa0ab', x, 0, 0);
    flange.rotation.z = Math.PI / 2;
    parts.push(flange, box(0.05, 0.5, 0.05, '#9aa0ab', x + 0.8, 0.35, 0));
  }
  const g = bake(group(...parts));
  g.position.set(d.x, d.y, d.z);
  g.rotation.y = d.yaw ?? 0;
  return g;
}

/** A framed poster with a few lines of text. */
function poster(d: Decoration): THREE.Mesh {
  const width = 256;
  const height = Math.round((width * d.h!) / d.w!);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#2b2f38';
  c.fillRect(0, 0, width, height);
  c.fillStyle = '#fbf8f0';
  c.fillRect(9, 9, width - 18, height - 18);
  c.fillStyle = d.color ?? '#4a7fb5';
  c.fillRect(20, 20, width - 40, height - 40);
  c.fillStyle = 'rgba(255,255,255,0.18)';
  c.beginPath();
  c.arc(width * 0.72, height * 0.26, width * 0.2, 0, Math.PI * 2);
  c.fill();
  const lines = (d.text ?? '').split('\n');
  let size = 44;
  const font = () => `400 ${size}px 'Lilita One', system-ui, sans-serif`;
  c.font = font();
  while (size > 12 && Math.max(...lines.map((l) => c.measureText(l).width)) > width - 60) {
    size -= 2;
    c.font = font();
  }
  c.fillStyle = '#ffffff';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  lines.forEach((line, i) => c.fillText(line, width / 2, height * 0.58 + (i - (lines.length - 1) / 2) * size * 1.2));
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(d.w!, d.h!), new THREE.MeshLambertMaterial({ map: texture, emissive: '#262626' }));
  mesh.position.set(d.x, d.y, d.z);
  mesh.rotation.y = d.yaw ?? 0;
  mesh.receiveShadow = true;
  return mesh;
}

/** The game's logo, framed. The picture arrives a moment after the level. */
function logoPoster(d: Decoration): THREE.Mesh {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 480;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#221a3a';
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.fillStyle = '#fff7e3';
  c.fillRect(12, 12, canvas.width - 24, canvas.height - 24);
  c.fillStyle = '#7c4dff';
  c.fillRect(26, 26, canvas.width - 52, canvas.height - 52);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const image = new Image();
  image.onload = () => {
    const width = canvas.width - 56;
    const height = width * (image.height / image.width);
    c.drawImage(image, 28, (canvas.height - height) / 2, width, height);
    texture.needsUpdate = true;
  };
  image.src = '/logo.svg';
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(d.w!, (d.w! * canvas.height) / canvas.width), new THREE.MeshLambertMaterial({ map: texture, emissive: '#262626' }));
  mesh.position.set(d.x, d.y, d.z);
  mesh.rotation.y = d.yaw ?? 0;
  mesh.receiveShadow = true;
  return mesh;
}

/** Status lights on the server racks. */
function rackLights(boxes: readonly MapBox[]): THREE.InstancedMesh {
  const random = makeRandom(23);
  const racks = boxes.filter((b) => b.mat === 'rack');
  const rows = 8;
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), racks.length * rows * 2 * 3);
  const matrix = new THREE.Matrix4();
  const color = new THREE.Color();
  let i = 0;
  for (const r of racks) {
    const width = r.x1 - r.x0;
    for (const z of [r.z0 - 0.005, r.z1 + 0.005]) {
      for (let row = 0; row < rows; row++) {
        const y = r.y0 + ((row + 0.6) / rows) * (r.y1 - r.y0);
        // A dark slot with two small lamps.
        matrix.makeScale(width * 0.8, 0.06, 0.012);
        matrix.setPosition(r.x0 + width / 2, y, z);
        mesh.setMatrixAt(i, matrix);
        mesh.setColorAt(i++, color.set('#161a22'));
        for (let lamp = 0; lamp < 2; lamp++) {
          matrix.makeScale(0.035, 0.03, 0.02);
          matrix.setPosition(r.x0 + width * (0.18 + lamp * 0.07), y, z);
          mesh.setMatrixAt(i, matrix);
          mesh.setColorAt(i++, color.set(random() < 0.7 ? '#4dff9a' : random() < 0.5 ? '#ffb02e' : '#4cc3ff'));
        }
      }
    }
  }
  return mesh;
}

/** The glowing column in the middle of the space station. */
function reactor(d: Decoration): THREE.Group {
  const h = d.h!;
  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, h - 1.2, 20), new THREE.MeshBasicMaterial({ color: '#7ff5ff' }));
  core.position.y = h / 2;
  const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.88, 0.88, h - 1.2, 20, 1, true), new THREE.MeshLambertMaterial({ color: '#aeefff', transparent: true, opacity: 0.22, depthWrite: false }));
  glass.position.y = h / 2;
  const parts: THREE.Object3D[] = [cylinder(1.25, 1.35, 0.6, '#59678a', 0, 0.7, 0), cylinder(1.3, 1.2, 0.6, '#59678a', 0, h - 0.3, 0)];
  for (let y = 1.6; y < h - 0.8; y += 1.1) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.93, 0.07, 8, 24), mat('#33405e'));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = y;
    parts.push(ring);
  }
  for (let i = 0; i < 4; i++) {
    const angle = (i * Math.PI) / 2 + Math.PI / 4;
    parts.push(box(0.14, h - 1, 0.14, '#33405e', Math.cos(angle) * 0.95, h / 2, Math.sin(angle) * 0.95));
  }
  const g = group(core, glass, bake(group(...parts)));
  g.position.set(d.x, d.y, d.z);
  return g;
}

/** Stars all around and a planet beyond the big window. */
function space(): THREE.Group {
  const random = makeRandom(71);
  const stars = (count: number, size: number, color: string) => {
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const y = random() * 2 - 1;
      const angle = random() * Math.PI * 2;
      const flat = Math.sqrt(1 - y * y);
      positions.set([Math.cos(angle) * flat * 190, y * 190, Math.sin(angle) * flat * 190], i * 3);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return new THREE.Points(geometry, new THREE.PointsMaterial({ color, size, sizeAttenuation: false, fog: false }));
  };
  const planet = new THREE.Mesh(new THREE.IcosahedronGeometry(46, 4), new THREE.MeshLambertMaterial({ color: '#3f86d8', emissive: '#0d2246', fog: false }));
  planet.position.set(-130, -38, 24);
  // A few continents as lumps that just poke through.
  for (let i = 0; i < 14; i++) {
    const land = new THREE.Mesh(new THREE.IcosahedronGeometry(7 + random() * 9, 1), new THREE.MeshLambertMaterial({ color: '#4fae63', emissive: '#12301a', fog: false, flatShading: true }));
    const direction = new THREE.Vector3(0.3 + random(), random() * 1.6 - 0.8, random() * 1.8 - 0.9).normalize();
    land.position.copy(direction).multiplyScalar(46 - land.geometry.parameters.radius * 0.82);
    planet.add(land);
  }
  const moon = new THREE.Mesh(new THREE.IcosahedronGeometry(9, 2), new THREE.MeshLambertMaterial({ color: '#c9c6bd', emissive: '#222018', fog: false, flatShading: true }));
  moon.position.set(60, 55, -130);
  // Outer hull plating, seen through the windows and doors.
  const hull = [box(52, 0.8, 34, '#6d7a99', 0, -1.2, 0), box(0.5, 0.5, 40, '#8b96b0', 25, 5, 0), box(60, 0.5, 0.5, '#8b96b0', 0, 5, -18)];
  return group(stars(1400, 1.6, '#cfd8ff'), stars(220, 3, '#ffffff'), planet, moon, bake(group(...hull)));
}

/** Posts, crossbar and net of a Büroball goal in the colour of its defenders. */
function goalFrame(goal: Goal, color: string): THREE.Group {
  const depth = 1.1;
  const half = goal.w / 2;
  // Local -Z points into the field.
  const parts: THREE.Object3D[] = [];
  for (const side of [-1, 1]) {
    parts.push(cylinder(0.09, 0.09, goal.h, color, side * half, goal.h / 2, 0), cylinder(0.05, 0.05, goal.h, color, side * half, goal.h / 2, depth));
    parts.push(box(0.1, 0.1, depth, color, side * half, goal.h, depth / 2), box(0.1, 0.1, depth, color, side * half, 0.05, depth / 2));
  }
  parts.push(box(goal.w + 0.18, 0.16, 0.16, color, 0, goal.h, 0), box(goal.w, 0.08, 0.08, color, 0, goal.h, depth), box(goal.w, 0.012, 0.16, color, 0, 0.006, 0));
  const cord = '#f4f2ff';
  for (let x = -half; x <= half + 0.01; x += goal.w / 10) parts.push(box(0.02, goal.h, 0.02, cord, x, goal.h / 2, depth), box(0.02, 0.02, depth, cord, x, goal.h, depth / 2));
  for (let y = 0.3; y < goal.h; y += 0.3) parts.push(box(goal.w, 0.02, 0.02, cord, 0, y, depth), box(0.02, 0.02, depth, cord, -half, y, depth / 2), box(0.02, 0.02, depth, cord, half, y, depth / 2));
  const g = bake(group(...parts));
  g.position.set(goal.x, goal.y, goal.z);
  g.rotation.y = Math.atan2(-goal.nx, -goal.nz);
  return g;
}

/** The rope and the load of the crane, plus the shadow that gives it away. */
function craneLoad(swing: Swing): { arm: THREE.Group; shadow: THREE.Mesh } {
  const r = swing.radius;
  const load = group(sphere(r, '#4c5366', 0, 0, 0, 3), cylinder(0.2, 0.26, 0.3, '#2f3542', 0, r, 0));
  for (const [rx, ry] of [[Math.PI / 2, 0], [0, 0], [0, Math.PI / 2]] as const) {
    const stripe = new THREE.Mesh(new THREE.TorusGeometry(r * 0.99, 0.07, 8, 40), mat('#ffc53d'));
    stripe.rotation.set(rx, ry, 0);
    load.add(stripe);
  }
  const baked = bake(load);
  baked.position.y = -swing.length;
  const rope = cylinder(0.05, 0.05, swing.length - r, '#2f3542', 0, -(swing.length - r) / 2, 0);
  const arm = group(rope, baked);
  arm.position.set(swing.x, swing.y, swing.z);
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(r * 1.05, 28), new THREE.MeshBasicMaterial({ color: '#221a3a', transparent: true, opacity: 0.35, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(swing.x, 0.03, swing.z);
  return { arm, shadow };
}

/** Everything around the building site: ground, half finished houses and the crane itself. */
function site(d: Decoration, swing: Swing | undefined): THREE.Group {
  const random = makeRandom(53);
  const parts: THREE.Object3D[] = [box(260, 0.4, 260, '#b79f7d', 0, -6.8, 0)];
  // The excavation around the slab on which the site stands.
  parts.push(box(52, 6, 0.4, '#8a6a4a', 0, -3.6, -19.2), box(52, 6, 0.4, '#8a6a4a', 0, -3.6, 19.2), box(0.4, 6, 38, '#8a6a4a', -26.2, -3.6, 0), box(0.4, 6, 38, '#8a6a4a', 26.2, -3.6, 0));
  const tints = ['#c9cdd6', '#e0a589', '#9fc3d8', '#d8cf9a', '#b9b0d4'];
  for (let i = 0; i < 26; i++) {
    const angle = (i / 26) * Math.PI * 2 + random() * 0.15;
    const distance = 48 + random() * 38;
    const x = Math.cos(angle) * distance;
    const z = Math.sin(angle) * distance;
    const w = 7 + random() * 7;
    const floors = 2 + Math.floor(random() * 6);
    const tint = tints[i % tints.length]!;
    if (i % 4 === 0) {
      // Still a skeleton.
      for (let f = 0; f <= floors; f++) parts.push(box(w, 0.35, w, '#c3c6cc', x, -6.6 + f * 3, z));
      for (const sx of [-1, 0, 1]) for (const sz of [-1, 1]) parts.push(box(0.4, floors * 3, 0.4, '#8e96a8', x + sx * w * 0.45, -6.6 + floors * 1.5, z + sz * w * 0.45));
      continue;
    }
    parts.push(box(w, floors * 3, w, tint, x, -6.6 + floors * 1.5, z), box(w + 0.5, 0.4, w + 0.5, '#6e7488', x, -6.4 + floors * 3, z));
    for (let f = 0; f < floors; f++) parts.push(box(w + 0.1, 1.2, w + 0.1, '#5b6a8c', x, -5 + f * 3, z));
  }
  // The crane: a lattice mast outside the hoarding and a jib reaching over the middle.
  if (swing) {
    const top = swing.y + 0.5;
    const mastZ = -d.d! / 2 - 3.5;
    const yellow = '#ffc53d';
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push(box(0.22, top + 7.5, 0.22, yellow, swing.x + sx * 0.8, (top + 1.5 - 6) / 2, mastZ + sz * 0.8));
    for (let y = -5; y < top; y += 1.8) {
      for (const sz of [-1, 1]) {
        parts.push(box(1.6, 0.1, 0.1, yellow, swing.x, y, mastZ + sz * 0.8), box(0.1, 0.1, 1.6, yellow, swing.x + sz * 0.8, y, mastZ));
        const brace = box(0.09, 2.4, 0.09, yellow, swing.x, y + 0.9, mastZ + sz * 0.8);
        brace.rotation.z = 0.73;
        parts.push(brace);
      }
    }
    const end = swing.z + 3;
    const reach = end - mastZ + 5;
    for (const sx of [-1, 1]) parts.push(box(0.16, 0.16, reach, yellow, swing.x + sx * 0.45, top, end - reach / 2));
    parts.push(box(0.16, 0.16, end - mastZ, yellow, swing.x, top + 1, (end + mastZ) / 2));
    for (let z = mastZ; z < end; z += 1.5) parts.push(box(1, 0.09, 0.09, yellow, swing.x, top, z), box(0.08, 1.15, 0.08, yellow, swing.x, top + 0.5, z));
    parts.push(box(1.8, 1.6, 2, '#8e96a8', swing.x, top, mastZ - 4), box(1.7, 1.5, 1.7, '#e5603f', swing.x, top + 0.9, mastZ), box(0.5, 0.35, 0.8, '#2f3542', swing.x, top - 0.2, swing.z));
  }
  return bake(group(...parts));
}

interface Pane {
  id: number;
  armored: boolean;
  center: THREE.Vector3;
  glass: THREE.BufferGeometry;
  frame: THREE.BufferGeometry;
}

interface Door {
  pane: number;
  leaves: THREE.Object3D[];
  lamp: THREE.MeshBasicMaterial;
  width: number;
  /** 0 closed, 1 fully slid open. */
  open: number;
  wantOpen: boolean;
}

export class Level {
  readonly root = new THREE.Group();
  /** Colour behind everything. */
  readonly sky: string;
  private readonly doors: Door[] = [];
  private alarm = -1;
  private lastTime = 0;
  private readonly panes: Pane[] = [];
  /** All windows in three meshes: plain glass, hull glass and frames. */
  private readonly windows: THREE.Mesh[];
  private shownPanes: string | null = null;
  /** Parts of the building that never move, merged once everything is placed. */
  private readonly still: THREE.Mesh[] = [];
  private readonly lamps: THREE.BufferGeometry[] = [];
  private readonly coffee: THREE.Group[] = [];
  private readonly mystery: THREE.Group[] = [];
  private readonly pads: THREE.Object3D[] = [];
  private readonly goals = new THREE.Group();
  private readonly swing: Swing | undefined;
  private readonly crane: ReturnType<typeof craneLoad> | null;

  constructor(scene: THREE.Scene, map: GameMap) {
    scene.add(this.root);
    for (const side of [0, 1] as const) this.goals.add(goalFrame(map.ball.goals[side], TEAMS[side].color));
    this.goals.visible = false;
    this.root.add(this.goals);
    this.swing = map.swing;
    this.crane = map.swing ? craneLoad(map.swing) : null;
    if (this.crane) this.root.add(this.crane.arm, this.crane.shadow);
    this.sky = map.decorations.some((d) => d.kind === 'space') ? '#0a0e22' : '#cfe6f1';
    const solid = solidLookup(map.boxes);
    const surfaces = new Map<Material, ReturnType<typeof surface>>();
    const byMaterial = new Map<Material, THREE.BufferGeometry[]>();
    for (const b of [...map.boxes, ...trims(map.boxes)]) {
      if (b.hidden) continue;
      if (!surfaces.has(b.mat)) surfaces.set(b.mat, surface(b.mat));
      let list = byMaterial.get(b.mat);
      if (!list) byMaterial.set(b.mat, (list = []));
      list.push(shadedBox(b, solid, surfaces.get(b.mat)?.size ?? 1, BEVEL[b.mat] ?? 0));
    }
    for (const [name, geometries] of byMaterial) {
      const material = new THREE.MeshLambertMaterial({
        color: map.colors[name] ?? COLORS[name], map: surfaces.get(name)?.texture ?? null, vertexColors: true,
        // The ceiling is lit from below only, give it a base brightness.
        emissive: name === 'ceiling' ? '#4a4a48' : name === 'wall' ? '#1c1b19' : name === 'carpet' ? '#1c242c' : '#000000',
      });
      const merged = new THREE.Mesh(mergeGeometries(geometries), material);
      // The ceiling must not block the sun, or the whole office would be dark.
      merged.castShadow = !['ceiling', 'wall', 'floor', 'court', 'terrace', 'line', 'hazard'].includes(name);
      merged.receiveShadow = true;
      this.root.add(merged);
      for (const g of geometries) g.dispose();
    }
    this.root.add(rackLights(map.boxes));

    const glass = new THREE.MeshLambertMaterial({ color: '#bfe9ff', transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide });
    const hullGlass = new THREE.MeshLambertMaterial({ color: '#5fd8ff', transparent: true, opacity: 0.05, depthWrite: false, side: THREE.DoubleSide });
    const frame = new THREE.MeshLambertMaterial({ color: '#b4bcc9', flatShading: true });
    this.windows = [glass, hullGlass, frame].map((material) => new THREE.Mesh(new THREE.BufferGeometry(), material));
    this.root.add(...this.windows);
    const doorPanes = new Set(map.airlocks?.map((a) => a.pane));
    for (const airlock of map.airlocks ?? []) this.addDoor(airlock);
    for (const pane of map.glass) {
      if (doorPanes.has(pane.glass)) continue;
      const center = new THREE.Vector3((pane.x0 + pane.x1) / 2, (pane.y0 + pane.y1) / 2, (pane.z0 + pane.z1) / 2);
      this.panes.push({
        id: pane.glass,
        // Hull windows are clearer, so that space does not turn grey.
        armored: !!pane.armored,
        center,
        glass: new THREE.BoxGeometry(pane.x1 - pane.x0, pane.y1 - pane.y0, pane.z1 - pane.z0).translate(center.x, center.y, center.z),
        frame: paneFrame(pane).translate(center.x, center.y, center.z),
      });
    }
    this.glaze(new Set());

    for (const d of map.decorations) {
      if (d.kind === 'site') this.root.add(site(d, map.swing));
      else this.decorate(d);
    }
    this.furnish(map.decorations);
    this.mergeStill();
    for (const spot of map.coffee) {
      const cup = bake(coffeeModel());
      cup.position.set(spot.x, spot.y + 0.35, spot.z);
      cup.userData.baseY = spot.y + 0.35;
      this.root.add(cup);
      this.coffee.push(cup);
    }
    const mark = textTexture('?', { size: 96, color: '#ffffff', stroke: '#7a4b00' });
    // The question mark floats in front of every side.
    const questionMarks = mergeGeometries([0, 1, 2, 3].map((side) => {
      const yaw = (side * Math.PI) / 2;
      return new THREE.PlaneGeometry(0.4 * mark.aspect, 0.4).rotateY(yaw).translate(Math.sin(yaw) * 0.285, 0, Math.cos(yaw) * 0.285);
    }));
    const markMaterial = new THREE.MeshBasicMaterial({ map: mark.texture, transparent: true });
    for (const spot of map.mystery) {
      const cube = box(0.55, 0.55, 0.55, '#ffc53d');
      cube.material = mat('#ffc53d', '#6b4a00');
      const corners = Array.from({ length: 8 }, (_, i) => box(0.11, 0.11, 0.11, '#fff3c4', i & 1 ? 0.23 : -0.23, i & 2 ? 0.23 : -0.23, i & 4 ? 0.23 : -0.23));
      cube.add(bake(group(...corners)), new THREE.Mesh(questionMarks.clone(), markMaterial));
      const holder = group(cube);
      holder.position.set(spot.x, spot.y + 0.75, spot.z);
      holder.userData.baseY = spot.y + 0.75;
      this.root.add(holder);
      this.mystery.push(holder);
    }
    for (const pad of map.pads) {
      const model = itemModel('pad');
      model.position.set(pad.x, pad.y, pad.z);
      this.root.add(model);
      this.pads.push(model.getObjectByName('top')!);
    }
  }

  /** Two leaves that slide apart and a warning lamp above. */
  private addDoor(airlock: NonNullable<GameMap['airlocks']>[number]): void {
    const holder = new THREE.Group();
    holder.position.set(airlock.x, airlock.y, airlock.z);
    // Local X runs along the wall.
    if (airlock.dz === 0) holder.rotation.y = Math.PI / 2;
    const half = airlock.w / 2;
    const leaves = [-1, 1].map((side) => {
      const parts = [box(half, airlock.h, 0.14, '#8f9bb8'), box(half - 0.5, 0.7, 0.17, '#243050', 0, airlock.h * 0.18, 0), box(0.16, airlock.h, 0.18, '#ffc53d', -side * (half / 2 - 0.08), 0, 0)];
      for (let i = 0; i < 4; i++) {
        const stripe = box(0.2, 0.55, 0.17, '#ffc53d', -half / 2 + 0.45 + i * (half / 4), -airlock.h / 2 + 0.45, 0);
        stripe.rotation.z = -0.6;
        parts.push(stripe);
      }
      const leaf = bake(group(...parts));
      leaf.position.set((side * half) / 2, airlock.h / 2, 0);
      leaf.userData.home = leaf.position.x;
      holder.add(leaf);
      return leaf;
    });
    const lamp = new THREE.MeshBasicMaterial({ color: '#5a1d22' });
    const bulb = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.22, 0.5), lamp);
    bulb.position.set(0, airlock.h + 0.2, 0);
    holder.add(bulb, box(airlock.w + 0.5, 0.18, 0.42, '#33405e', 0, airlock.h + 0.02, 0));
    this.root.add(holder);
    this.doors.push({ pane: airlock.pane, leaves, lamp, width: half, open: 0, wantOpen: false });
  }

  /** Büroball only. */
  setGoals(visible: boolean): void {
    this.goals.visible = visible;
  }

  /** Moves the crane load to where it is at this server time. */
  setSwing(time: number): void {
    if (!this.crane) return;
    const { pos, angle } = swingAt(this.swing!, time);
    this.crane.arm.rotation.x = -angle;
    this.crane.shadow.position.z = pos.z;
    (this.crane.shadow.material as THREE.MeshBasicMaterial).opacity = Math.max(0.08, 0.5 - pos.y * 0.07);
  }

  /** Which door's lamp flashes, -1 for none. */
  setAlarm(door: number): void {
    this.alarm = door;
  }

  /** All imported furniture never moves, so it is merged into a single mesh. */
  private furnish(decorations: Decoration[]): void {
    const parts = decorations.filter((d) => d.kind === 'model').map((d) => {
      const geometry = modelGeometry(d.model!);
      geometry.rotateX(d.pitch ?? 0);
      geometry.rotateY(d.yaw ?? 0);
      if (d.stand) {
        geometry.computeBoundingBox();
        geometry.translate(0, -geometry.boundingBox!.min.y, 0);
      }
      if (d.w !== undefined) {
        geometry.computeBoundingBox();
        const size = geometry.boundingBox!.getSize(new THREE.Vector3());
        geometry.scale(d.w / size.x, d.h! / size.y, d.d! / size.z);
      }
      geometry.translate(d.x, d.y, d.z);
      return geometry;
    });
    if (!parts.length) return;
    const mesh = new THREE.Mesh(mergeGeometries(parts), painted);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.root.add(mesh);
    for (const g of parts) g.dispose();
  }

  private decorate(d: Decoration): void {
    if (d.kind === 'lamp') {
      const frame = box(2.32, 0.07, 0.62, '#c9ccd2', d.x, d.y + 0.01, d.z);
      this.still.push(frame);
      this.lamps.push(new THREE.BoxGeometry(2.2, 0.04, 0.5).translate(d.x, d.y - 0.03, d.z));
    } else if (d.kind === 'beam') {
      this.still.push(box(d.w!, d.h!, d.d!, '#d9d4ca', d.x, d.y, d.z));
    } else if (d.kind === 'duct') {
      this.root.add(duct(d));
    } else if (d.kind === 'reactor') {
      this.root.add(reactor(d));
    } else if (d.kind === 'space') {
      this.root.add(space());
    } else if (d.kind === 'pit') {
      this.root.add(pit(d));
    } else if (d.kind === 'poster') {
      this.root.add(poster(d));
    } else if (d.kind === 'logo') {
      this.root.add(logoPoster(d));
    } else if (d.kind === 'whiteboard') {
      const board = model('whiteboard', d.x, d.y, d.z);
      board.rotation.y = Math.PI / 2;
      this.root.add(board);
      // The meeting room is glass, so the back of the board is visible too.
      this.root.add(box(0.03, d.h! + 0.3, d.d!, '#e6e8ec', d.x + 0.06, d.y, d.z));
      const label = textTexture(d.text!, { size: 72, color: '#1f4fd8' });
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.6 / label.aspect), new THREE.MeshBasicMaterial({ map: label.texture, transparent: true }));
      plane.position.set(d.x - 0.06, d.y + 0.15, d.z);
      plane.rotation.y = -Math.PI / 2;
      this.root.add(plane);
    } else if (d.kind === 'sign') {
      const label = textTexture(d.text!, { size: 64, background: '#16181d' });
      const geometry = new THREE.PlaneGeometry(0.42 * label.aspect, 0.42);
      const material = new THREE.MeshBasicMaterial({ map: label.texture, transparent: true });
      // Hanging signs without a facing are readable from both sides.
      for (const yaw of d.yaw === undefined ? [0, Math.PI] : [d.yaw]) {
        const sign = new THREE.Mesh(geometry, material);
        sign.position.set(d.x, d.y, d.z);
        sign.rotation.y = yaw;
        this.root.add(sign);
      }
    } else if (d.kind === 'hoop') {
      // Basketball backboard; the ring points along the facing direction.
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.035, 6, 20), mat('#f76b15'));
      rim.rotation.x = Math.PI / 2;
      rim.position.set(0, -0.3, 0.38);
      const net = new THREE.Mesh(new THREE.CylinderGeometry(0.29, 0.17, 0.38, 14, 4, true), new THREE.MeshBasicMaterial({ color: '#f2f2f2', wireframe: true }));
      net.position.set(0, -0.5, 0.38);
      const hoop = group(box(1.5, 1, 0.08, '#ffffff'), box(0.55, 0.4, 0.09, '#e5484d'), box(0.45, 0.3, 0.095, '#ffffff'), box(0.12, 0.06, 0.12, '#f76b15', 0, -0.3, 0.07), rim, net);
      hoop.position.set(d.x, d.y, d.z);
      hoop.rotation.y = d.yaw ?? 0;
      this.root.add(bake(hoop));
    } else if (d.kind === 'city') {
      this.root.add(skyline(d.y));
      this.tower(d);
    }
  }

  /** Our own tower underneath the arena. */
  private tower(d: Decoration): void {
    const width = d.w!;
    const depth = d.d!;
    this.still.push(box(width, 58, depth, '#6c7d96', 0, -30, 0));
    for (let i = 1; i < 14; i++) this.still.push(box(width + 0.3, 0.5, depth + 0.3, '#d9dee6', 0, -i * 4, 0));
    if (d.text === 'antenna') this.still.push(cylinder(0.12, 0.12, 4, '#e5484d', -17, 9.8, -12));
  }

  /** Ceiling lamps, beams and the tower below: one mesh each instead of dozens. */
  private mergeStill(): void {
    if (this.still.length) {
      const merged = bake(group(...this.still));
      // None of this should keep the sun out.
      for (const part of merged.children) part.castShadow = false;
      this.root.add(merged);
    }
    if (!this.lamps.length) return;
    const lamps = new THREE.Mesh(mergeGeometries(this.lamps), new THREE.MeshBasicMaterial({ color: '#fffdf2' }));
    lamps.name = 'lamp';
    this.root.add(lamps);
    for (const g of this.lamps) g.dispose();
  }

  /** Puts the windows together again, leaving out the broken ones. */
  private glaze(broken: ReadonlySet<number>): void {
    const standing = this.panes.filter((p) => !broken.has(p.id));
    const key = standing.map((p) => p.id).join();
    if (key === this.shownPanes) return;
    this.shownPanes = key;
    const parts = [standing.filter((p) => !p.armored).map((p) => p.glass), standing.filter((p) => p.armored).map((p) => p.glass), standing.map((p) => p.frame)];
    this.windows.forEach((mesh, i) => {
      mesh.geometry.dispose();
      mesh.visible = parts[i]!.length > 0;
      mesh.geometry = mesh.visible ? mergeGeometries(parts[i]!) : new THREE.BufferGeometry();
    });
  }

  /** Power cut: the ceiling lamps go out and night falls outside. */
  setDark(dark: boolean): void {
    this.root.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || (o.name !== 'lamp' && o.name !== 'sky')) return;
      (o.material as THREE.MeshBasicMaterial).color.set(dark ? (o.name === 'sky' ? '#1a2442' : '#2a2c33') : o.name === 'sky' ? '#ffffff' : '#fffdf2');
    });
  }

  setBroken(broken: ReadonlySet<number>): void {
    this.glaze(broken);
    for (const door of this.doors) door.wantOpen = broken.has(door.pane);
  }

  paneCenter(id: number): THREE.Vector3 | null {
    return this.panes.find((p) => p.id === id)?.center ?? null;
  }

  update(time: number, availableCoffee: number[], availableBoxes: number[]): void {
    this.mystery.forEach((cube, i) => {
      cube.visible = availableBoxes.includes(i);
      cube.rotation.set(Math.sin(time * 1.3 + i) * 0.15, time * 1.8 + i, 0);
      cube.position.y = cube.userData.baseY + Math.sin(time * 2.4 + i) * 0.09;
    });
    this.coffee.forEach((cup, i) => {
      cup.visible = availableCoffee.includes(i);
      cup.rotation.y = time * 1.5;
      cup.position.y = cup.userData.baseY + Math.sin(time * 2 + i) * 0.07;
    });
    const dt = Math.min(0.1, Math.max(0, time - this.lastTime));
    this.lastTime = time;
    this.doors.forEach((door, i) => {
      door.open = Math.min(1, Math.max(0, door.open + (door.wantOpen ? dt : -dt) * 4));
      for (const leaf of door.leaves) leaf.position.x = leaf.userData.home + Math.sign(leaf.userData.home) * door.open * (door.width - 0.12);
      door.lamp.color.set(i === this.alarm && Math.sin(time * 14) > -0.2 ? '#ff3b45' : '#5a1d22');
    });
    for (const top of this.pads) top.position.y = 0.06 + Math.abs(Math.sin(time * 3)) * 0.025;
  }

  dispose(): void {
    // Arenas can change every round, so textures must not pile up.
    this.root.traverse((o) => {
      if (o instanceof THREE.Points) {
        o.geometry.dispose();
        (o.material as THREE.PointsMaterial).dispose();
      }
      if (o instanceof THREE.InstancedMesh) o.dispose();
      if (!(o instanceof THREE.Mesh)) return;
      for (const material of [o.material].flat() as THREE.MeshBasicMaterial[]) {
        material.map?.dispose();
        material.dispose();
      }
    });
    disposeTree(this.root);
  }
}
