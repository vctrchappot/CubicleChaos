import * as THREE from 'three';
import type { V3 } from '../../shared/math.ts';
import { textTexture } from './build.ts';

interface Particle {
  p: THREE.Vector3;
  v: THREE.Vector3;
  spin: THREE.Vector3;
  size: number;
  life: number;
  max: number;
  gravity: number;
  drag: number;
  grow: number;
}

interface Pool {
  mesh: THREE.InstancedMesh;
  particles: Particle[];
  next: number;
}

const MAX_PARTICLES = 900;

export interface Burst {
  count: number;
  colors: string[];
  speed: number;
  size: number;
  life: number;
  gravity?: number;
  drag?: number;
  grow?: number;
  dir?: V3;
  spread?: number;
  /** Round and translucent instead of confetti cubes. */
  soft?: boolean;
}

function createPool(scene: THREE.Scene, geometry: THREE.BufferGeometry, material: THREE.Material): Pool {
  const mesh = new THREE.InstancedMesh(geometry, material, MAX_PARTICLES);
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  const white = new THREE.Color('#ffffff');
  const particles: Particle[] = [];
  for (let i = 0; i < MAX_PARTICLES; i++) {
    mesh.setMatrixAt(i, hidden);
    mesh.setColorAt(i, white);
    particles.push({ p: new THREE.Vector3(), v: new THREE.Vector3(), spin: new THREE.Vector3(), size: 0, life: 0, max: 1, gravity: 0, drag: 0, grow: 0 });
  }
  scene.add(mesh);
  return { mesh, particles, next: 0 };
}

/** Particles, comic words, beams and flashes. Everything is pooled or short lived. */
export class Effects {
  private readonly solid: Pool;
  private readonly soft: Pool;
  private readonly words: { sprite: THREE.Sprite; age: number; life: number; scale: number; aspect: number }[] = [];
  private readonly beams: { line: THREE.Object3D; age: number; life: number }[] = [];
  private readonly flashes: { mesh: THREE.Mesh; age: number; radius: number }[] = [];
  private readonly textures = new Map<string, { texture: THREE.CanvasTexture; aspect: number }>();
  private readonly scene: THREE.Scene;
  trauma = 0;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.solid = createPool(scene, new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ flatShading: true }));
    this.soft = createPool(
      scene,
      new THREE.IcosahedronGeometry(0.75, 1),
      new THREE.MeshLambertMaterial({ transparent: true, opacity: 0.75, depthWrite: false, emissive: '#555555' }),
    );
  }

  burst(at: V3, burst: Burst): void {
    const color = new THREE.Color();
    const pool = burst.soft ? this.soft : this.solid;
    for (let i = 0; i < burst.count; i++) {
      const index = pool.next;
      pool.next = (pool.next + 1) % MAX_PARTICLES;
      const q = pool.particles[index]!;
      q.p.set(at.x, at.y, at.z);
      q.v.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      if (burst.dir) {
        q.v.multiplyScalar(burst.spread ?? 0.35).add(new THREE.Vector3(burst.dir.x, burst.dir.y, burst.dir.z)).normalize();
      }
      q.v.multiplyScalar(burst.speed * (0.4 + Math.random() * 0.8));
      q.spin.set(Math.random() * 9, Math.random() * 9, Math.random() * 9);
      q.size = burst.size * (0.6 + Math.random() * 0.8);
      q.max = q.life = burst.life * (0.7 + Math.random() * 0.6);
      q.gravity = burst.gravity ?? 14;
      q.drag = burst.drag ?? 0.8;
      q.grow = burst.grow ?? 0;
      pool.mesh.setColorAt(index, color.set(burst.colors[Math.floor(Math.random() * burst.colors.length)]!));
    }
    if (pool.mesh.instanceColor) pool.mesh.instanceColor.needsUpdate = true;
  }

  word(text: string, at: V3, color = '#ffd53d', scale = 1): void {
    const key = `${text}/${color}`;
    let label = this.textures.get(key);
    if (!label) this.textures.set(key, (label = textTexture(text, { size: 96, color, stroke: '#16181d', weight: 900 })));
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: label.texture, depthTest: false, transparent: true }));
    sprite.position.set(at.x + (Math.random() - 0.5) * 0.4, at.y + 0.6, at.z + (Math.random() - 0.5) * 0.4);
    sprite.material.rotation = (Math.random() - 0.5) * 0.45;
    sprite.renderOrder = 10;
    this.scene.add(sprite);
    this.words.push({ sprite, age: 0, life: 0.9, scale, aspect: label.aspect });
  }

  /** Jagged lightning bolt. */
  zap(from: V3, to: V3): void {
    const group = new THREE.Group();
    const a = new THREE.Vector3(from.x, from.y, from.z);
    const b = new THREE.Vector3(to.x, to.y, to.z);
    for (let strand = 0; strand < 3; strand++) {
      const points: THREE.Vector3[] = [];
      for (let i = 0; i <= 14; i++) {
        const point = a.clone().lerp(b, i / 14);
        if (i > 0 && i < 14) point.add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(0.28));
        points.push(point);
      }
      const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0), 28, strand ? 0.012 : 0.028, 4);
      group.add(new THREE.Mesh(tube, new THREE.MeshBasicMaterial({ color: strand ? '#ffffff' : '#ffe94a' })));
    }
    this.scene.add(group);
    this.beams.push({ line: group, age: 0, life: 0.18 });
    this.burst(to, { count: 18, colors: ['#ffe94a', '#ffffff'], speed: 6, size: 0.05, life: 0.3, gravity: 6 });
  }

  explosion(at: V3, radius: number): void {
    const sphere = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), new THREE.MeshBasicMaterial({ color: '#ffd36b', transparent: true, opacity: 0.9, depthWrite: false }));
    sphere.position.set(at.x, at.y, at.z);
    this.scene.add(sphere);
    this.flashes.push({ mesh: sphere, age: 0, radius: radius * 0.65 });
    this.burst(at, { count: 90, colors: ['#ff8b3d', '#ffd53d', '#e5484d', '#ffffff'], speed: 13, size: 0.16, life: 0.9, gravity: 9 });
    this.burst(at, { count: 45, colors: ['#6b707b', '#9aa0ab'], speed: 3.5, size: 0.45, life: 1.2, gravity: -1.5, drag: 2.5, soft: true });
  }

  shake(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  private updatePool(pool: Pool, dt: number): void {
    const matrix = new THREE.Matrix4();
    const quaternion = new THREE.Quaternion();
    const euler = new THREE.Euler();
    const scale = new THREE.Vector3();
    let dirty = false;
    pool.particles.forEach((q, i) => {
      if (q.life <= 0) return;
      dirty = true;
      q.life -= dt;
      q.v.y -= q.gravity * dt;
      q.v.multiplyScalar(Math.exp(-q.drag * dt));
      q.p.addScaledVector(q.v, dt);
      const age = 1 - Math.max(0, q.life) / q.max;
      const size = q.life <= 0 ? 0 : q.size * (1 + q.grow * age) * Math.min(1, (q.life / q.max) * 2.5);
      euler.set(q.spin.x * age, q.spin.y * age, q.spin.z * age);
      matrix.compose(q.p, quaternion.setFromEuler(euler), scale.setScalar(size));
      pool.mesh.setMatrixAt(i, matrix);
    });
    if (dirty) pool.mesh.instanceMatrix.needsUpdate = true;
  }

  update(dt: number): void {
    this.trauma = Math.max(0, this.trauma - dt * 1.8);
    this.updatePool(this.solid, dt);
    this.updatePool(this.soft, dt);

    for (let i = this.words.length - 1; i >= 0; i--) {
      const w = this.words[i]!;
      w.age += dt;
      const pop = Math.min(1, w.age * 9);
      const size = 0.5 * w.scale * (0.4 + pop * 0.6 + Math.sin(Math.min(1, w.age * 4) * Math.PI) * 0.2);
      w.sprite.scale.set(size * w.aspect, size, 1);
      w.sprite.position.y += dt * 0.7;
      w.sprite.material.opacity = Math.min(1, (w.life - w.age) * 3);
      if (w.age >= w.life) {
        w.sprite.removeFromParent();
        w.sprite.material.dispose();
        this.words.splice(i, 1);
      }
    }
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const beam = this.beams[i]!;
      beam.age += dt;
      beam.line.visible = Math.random() > 0.2;
      if (beam.age >= beam.life) {
        beam.line.traverse((o) => {
          if (o instanceof THREE.Mesh) {
            o.geometry.dispose();
            (o.material as THREE.Material).dispose();
          }
        });
        beam.line.removeFromParent();
        this.beams.splice(i, 1);
      }
    }
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const flash = this.flashes[i]!;
      flash.age += dt;
      const t = flash.age / 0.35;
      flash.mesh.scale.setScalar(0.3 + flash.radius * Math.sqrt(Math.min(1, t)));
      (flash.mesh.material as THREE.MeshBasicMaterial).opacity = 0.9 * Math.max(0, 1 - t);
      if (t >= 1) {
        flash.mesh.removeFromParent();
        flash.mesh.geometry.dispose();
        (flash.mesh.material as THREE.Material).dispose();
        this.flashes.splice(i, 1);
      }
    }
  }
}
