import * as THREE from 'three';
import { makeRandom } from '../../shared/math.ts';
import { modelGeometry } from './assets.ts';

/* Everything outside the building: sky, clouds and a city far below. Nothing here collides. */

const HORIZON = '#cfe6f1';
const ZENITH = '#5a9fdc';
/** Distance from one street to the next. */
const BLOCK = 24;

const flat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });

function sky(): THREE.Group {
  const dome = new THREE.SphereGeometry(450, 24, 16);
  const position = dome.getAttribute('position');
  const colors = new Float32Array(position.count * 3);
  const low = new THREE.Color(HORIZON);
  const high = new THREE.Color(ZENITH);
  const color = new THREE.Color();
  for (let i = 0; i < position.count; i++) {
    color.lerpColors(low, high, Math.min(1, Math.max(0, position.getY(i) / 450) * 1.8));
    colors.set([color.r, color.g, color.b], i * 3);
  }
  dome.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const background = new THREE.Mesh(dome, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
  background.renderOrder = -1;
  background.name = 'sky';

  const random = makeRandom(7);
  const puffs = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshLambertMaterial({ color: '#ffffff', emissive: '#8c98a4', flatShading: true, fog: false }), 12 * 5);
  const matrix = new THREE.Matrix4();
  for (let cloud = 0; cloud < 12; cloud++) {
    const angle = (cloud / 12) * Math.PI * 2 + random() * 0.4;
    const radius = 230 + random() * 120;
    const height = 45 + random() * 90;
    for (let puff = 0; puff < 5; puff++) {
      const size = 7 + random() * 9 - Math.abs(puff - 2) * 1.5;
      matrix.makeScale(size * 1.5, size * 0.6, size);
      matrix.setPosition(Math.cos(angle) * radius + (puff - 2) * 9, height + random() * 3, Math.sin(angle) * radius + random() * 8);
      puffs.setMatrixAt(cloud * 5 + puff, matrix);
    }
  }
  const group = new THREE.Group();
  group.add(background, puffs);
  return group;
}

/** Streets, pavements and green plots seen from above. */
function streetTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const c = canvas.getContext('2d')!;
  const px = 256 / BLOCK;
  c.fillStyle = '#6c7078';
  c.fillRect(0, 0, 256, 256);
  // Dashed centre lines; the street runs along the edges of the repetition.
  c.fillStyle = '#e8e4d6';
  for (let i = 0; i < 256; i += 32) {
    c.fillRect(i, 0, 16, 2);
    c.fillRect(0, i, 2, 16);
  }
  c.fillStyle = '#c3c0b8';
  c.fillRect(3 * px, 3 * px, 256 - 6 * px, 256 - 6 * px);
  c.fillStyle = '#8fae7c';
  c.fillRect(4 * px, 4 * px, 256 - 8 * px, 256 - 8 * px);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

interface Placement {
  x: number; z: number;
  width: number; height: number;
  turn: number;
  tint: string;
}

/** One draw call per building type. */
function instances(name: string, list: Placement[], ground: number): THREE.InstancedMesh {
  const geometry = modelGeometry(name);
  geometry.computeBoundingBox();
  const size = geometry.boundingBox!.getSize(new THREE.Vector3());
  // Stand on the ground with a footprint of one by one and a height of one.
  geometry.translate(0, size.y / 2, 0);
  geometry.scale(1 / Math.max(size.x, size.z), 1 / size.y, 1 / Math.max(size.x, size.z));
  const mesh = new THREE.InstancedMesh(geometry, flat, list.length);
  const matrix = new THREE.Matrix4();
  const rotation = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const color = new THREE.Color();
  list.forEach((p, i) => {
    rotation.setFromAxisAngle(up, p.turn);
    matrix.compose(new THREE.Vector3(p.x, ground, p.z), rotation, new THREE.Vector3(p.width, p.height, p.width));
    mesh.setMatrixAt(i, matrix);
    mesh.setColorAt(i, color.set(p.tint));
  });
  return mesh;
}

const TOWERS = ['a', 'b', 'c', 'd', 'e'].map((k) => `city-tower-${k}`);
const BLOCKS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((k) => `city-block-${k}`);
const TINTS = ['#ffffff', '#fff0dc', '#e4efff', '#ffe2d6', '#e6f4e4'];

/** `ground` is the street level, far below the arena. */
export function skyline(ground: number): THREE.Group {
  const random = makeRandom(11);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
  const placed = new Map<string, Placement[]>();
  const place = (name: string, p: Placement) => {
    let list = placed.get(name);
    if (!list) placed.set(name, (list = []));
    list.push(p);
  };
  const tree = (x: number, z: number) => {
    const height = 5 + random() * 4;
    place(random() < 0.5 ? 'tree-large' : 'tree-small', { x, z, width: height * 0.42, height, turn: random() * 6, tint: '#ffffff' });
  };

  for (let i = -9; i < 9; i++) {
    for (let k = -9; k < 9; k++) {
      // Centre of the plot between four streets.
      const x = (i + 0.5) * BLOCK;
      const z = (k + 0.5) * BLOCK;
      const distance = Math.hypot(x, z);
      if (distance < 30 || distance > 215) continue;
      const near = distance < 78;
      if (random() < (near ? 0.15 : 0.1)) {
        for (let n = 0; n < 7; n++) tree(x + (random() - 0.5) * 13, z + (random() - 0.5) * 13);
        continue;
      }
      // Close towers stay below our floor; distant ones form the skyline.
      const height = near ? 18 + random() * 32 : 14 + random() * random() * 95;
      place(near ? pick(TOWERS) : pick(BLOCKS), {
        x, z, height, width: 10 + random() * 5, turn: Math.floor(random() * 4) * (Math.PI / 2), tint: pick(TINTS),
      });
      if (distance < 110) for (const side of [-1, 1]) tree(x + side * 8.5, z + (random() - 0.5) * 14);
    }
  }

  const group = new THREE.Group();
  group.add(sky());
  const streets = streetTexture();
  streets.repeat.set(900 / BLOCK, 900 / BLOCK);
  // Streets lie on multiples of BLOCK.
  streets.offset.set(-(450 / BLOCK) % 1, -(450 / BLOCK) % 1);
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), new THREE.MeshLambertMaterial({ map: streets }));
  plane.rotation.x = -Math.PI / 2;
  plane.position.y = ground;
  group.add(plane);
  for (const [name, list] of placed) group.add(instances(name, list, ground));
  return group;
}
