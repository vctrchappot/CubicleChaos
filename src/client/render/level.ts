import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Decoration, GameMap, Material } from '../../shared/maps/types.ts';
import { makeRandom } from '../../shared/math.ts';
import { model, modelGeometry } from './assets.ts';
import { bake, box, cylinder, disposeTree, group, mat, painted, textTexture } from './build.ts';
import { coffeeModel, itemModel } from './models.ts';

const COLORS: Record<Material, string> = {
  floor: '#d9cfc0', carpet: '#8fa6b8', wall: '#f1ece2', trim: '#4d5566', desk: '#e8d2ac', partition: '#6f9fb0',
  stair: '#c7b49a', ceiling: '#f6f3ec', counter: '#dfe3e6', rack: '#2f3542', metal: '#9aa0ab', hazard: '#ffc53d',
  terrace: '#b7bcc4', wood: '#b9845a', sofa: '#e0795a', accent: '#30a46c', court: '#d9a566', mat: '#3f7fd1', line: '#ffffff',
};

/** Office carpet tiles, generated so no image assets are needed. */
function tileTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const c = canvas.getContext('2d')!;
  const random = makeRandom(4);
  for (let x = 0; x < 2; x++) {
    for (let y = 0; y < 2; y++) {
      c.fillStyle = (x + y) % 2 ? '#f4f4f4' : '#ffffff';
      c.fillRect(x * 64, y * 64, 64, 64);
    }
  }
  for (let i = 0; i < 700; i++) {
    c.fillStyle = `rgba(0,0,0,${random() * 0.06})`;
    c.fillRect(random() * 128, random() * 128, 2, 2);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** World-space UVs so tiles keep their size on every box. */
function worldUv(geometry: THREE.BufferGeometry, tile: number): void {
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < position.count; i++) {
    const nx = Math.abs(normal.getX(i));
    const ny = Math.abs(normal.getY(i));
    const u = nx > 0.5 ? position.getZ(i) : position.getX(i);
    const v = ny > 0.5 ? position.getZ(i) : position.getY(i);
    uv.setXY(i, u / tile, v / tile);
  }
}

export class Level {
  readonly root = new THREE.Group();
  private readonly panes: THREE.Mesh[] = [];
  private readonly coffee: THREE.Group[] = [];
  private readonly mystery: THREE.Group[] = [];
  private readonly pads: THREE.Object3D[] = [];

  constructor(scene: THREE.Scene, map: GameMap) {
    scene.add(this.root);
    const tiles = tileTexture();
    const byMaterial = new Map<Material, THREE.BufferGeometry[]>();
    for (const b of map.boxes) {
      if (b.hidden) continue;
      const g = new THREE.BoxGeometry(b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0);
      g.translate((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2);
      worldUv(g, 2.4);
      let list = byMaterial.get(b.mat);
      if (!list) byMaterial.set(b.mat, (list = []));
      list.push(g);
    }
    for (const [name, geometries] of byMaterial) {
      const tiled = name === 'floor' || name === 'carpet' || name === 'terrace' || name === 'court';
      const material = new THREE.MeshLambertMaterial({
        color: map.colors[name] ?? COLORS[name], map: tiled ? tiles : null, flatShading: true,
        // The ceiling is lit from below only, give it a base brightness.
        emissive: name === 'ceiling' ? '#77746c' : name === 'carpet' ? '#34424c' : '#000000',
      });
      const merged = new THREE.Mesh(mergeGeometries(geometries), material);
      // The ceiling must not block the sun, or the whole office would be dark.
      merged.castShadow = name !== 'ceiling' && name !== 'wall';
      merged.receiveShadow = true;
      this.root.add(merged);
      for (const g of geometries) g.dispose();
    }

    const glass = new THREE.MeshLambertMaterial({ color: '#bfe9ff', transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide });
    const edge = new THREE.LineBasicMaterial({ color: '#e8f8ff', transparent: true, opacity: 0.7 });
    for (const pane of map.glass) {
      const g = new THREE.BoxGeometry(pane.x1 - pane.x0, pane.y1 - pane.y0, pane.z1 - pane.z0);
      const m = new THREE.Mesh(g, glass);
      m.position.set((pane.x0 + pane.x1) / 2, (pane.y0 + pane.y1) / 2, (pane.z0 + pane.z1) / 2);
      m.add(new THREE.LineSegments(new THREE.EdgesGeometry(g), edge));
      this.root.add(m);
      this.panes[pane.glass] = m;
    }

    for (const d of map.decorations) this.decorate(d);
    this.furnish(map.decorations);
    for (const spot of map.coffee) {
      const cup = bake(coffeeModel());
      cup.position.set(spot.x, spot.y + 0.35, spot.z);
      cup.userData.baseY = spot.y + 0.35;
      this.root.add(cup);
      this.coffee.push(cup);
    }
    const mark = textTexture('?', { size: 96, color: '#ffffff', stroke: '#7a4b00', weight: 900 });
    for (const spot of map.mystery) {
      const cube = box(0.55, 0.55, 0.55, '#ffc53d');
      cube.material = mat('#ffc53d', '#6b4a00');
      cube.add(new THREE.LineSegments(new THREE.EdgesGeometry(cube.geometry), new THREE.LineBasicMaterial({ color: '#fff3c4' })));
      // The question mark floats in front of every side.
      for (let side = 0; side < 4; side++) {
        const face = new THREE.Mesh(new THREE.PlaneGeometry(0.4 * mark.aspect, 0.4), new THREE.MeshBasicMaterial({ map: mark.texture, transparent: true }));
        face.rotation.y = (side * Math.PI) / 2;
        face.position.set(Math.sin(face.rotation.y) * 0.285, 0, Math.cos(face.rotation.y) * 0.285);
        cube.add(face);
      }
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

  /** All imported furniture never moves, so it is merged into a single mesh. */
  private furnish(decorations: Decoration[]): void {
    const parts = decorations.filter((d) => d.kind === 'model').map((d) => {
      const geometry = modelGeometry(d.model!);
      geometry.rotateY(d.yaw ?? 0);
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
      const lamp = box(2.2, 0.06, 0.5, '#ffffff', d.x, d.y, d.z);
      lamp.material = mat('#ffffff', '#fff2cf');
      lamp.castShadow = false;
      this.root.add(lamp);
    } else if (d.kind === 'rug') {
      const rug = box(d.w!, 0.012, d.d!, '#b8576a', d.x, d.y, d.z);
      rug.castShadow = false;
      this.root.add(rug);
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
      const hoop = group(box(1.5, 1, 0.08, '#ffffff'), box(0.55, 0.4, 0.09, '#e5484d'), box(0.45, 0.3, 0.095, '#ffffff'), rim);
      hoop.position.set(d.x, d.y, d.z);
      hoop.rotation.y = d.yaw ?? 0;
      this.root.add(hoop);
    } else if (d.kind === 'city') {
      this.city(d);
    }
  }

  /** A city far below makes the drop readable. */
  private city(d: Decoration): void {
    const random = makeRandom(11);
    const count = 420;
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    geometry.translate(0, 0.5, 0);
    const towers = new THREE.InstancedMesh(geometry, new THREE.MeshLambertMaterial(), count);
    const matrix = new THREE.Matrix4();
    const color = new THREE.Color();
    const palette = ['#8fa3bd', '#a9b8cc', '#c4b8a8', '#7e93ad', '#b9c6d4', '#d3c3b0'];
    for (let i = 0; i < count; i++) {
      const angle = random() * Math.PI * 2;
      const radius = 38 + random() * 180;
      // Distant towers may rise above our floor, which gives the windows a skyline.
      const height = 12 + random() * random() * (radius > 80 ? 105 : 40);
      matrix.makeScale(5 + random() * 9, height, 5 + random() * 9);
      matrix.setPosition(Math.cos(angle) * radius, d.y, Math.sin(angle) * radius);
      towers.setMatrixAt(i, matrix);
      towers.setColorAt(i, color.set(palette[i % palette.length]!));
    }
    this.root.add(towers);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), new THREE.MeshLambertMaterial({ color: '#7f8b76' }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = d.y;
    this.root.add(ground);
    // Our own tower underneath the office.
    const width = d.w!;
    const depth = d.d!;
    this.root.add(box(width, 58, depth, '#6c7d96', 0, -30, 0));
    for (let i = 1; i < 14; i++) this.root.add(box(width + 0.3, 0.5, depth + 0.3, '#d9dee6', 0, -i * 4, 0));
    if (d.text === 'antenna') this.root.add(cylinder(0.12, 0.12, 4, '#e5484d', -17, 9.8, -12));
  }

  setBroken(broken: ReadonlySet<number>): void {
    this.panes.forEach((pane, id) => (pane.visible = !broken.has(id)));
  }

  paneCenter(id: number): THREE.Vector3 | null {
    return this.panes[id]?.position ?? null;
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
    for (const top of this.pads) top.position.y = 0.06 + Math.abs(Math.sin(time * 3)) * 0.025;
  }

  dispose(): void {
    // Arenas can change every round, so textures must not pile up.
    this.root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      for (const material of [o.material].flat() as THREE.MeshBasicMaterial[]) {
        material.map?.dispose();
        material.dispose();
      }
    });
    disposeTree(this.root);
  }
}
