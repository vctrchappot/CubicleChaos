import * as THREE from 'three';
import type { FigureId, GadgetId } from '../../shared/content.ts';
import { clamp } from '../../shared/math.ts';
import { EFFECTS } from '../../shared/powerups.ts';
import type { EffectId } from '../../shared/powerups.ts';
import type { CollisionWorld } from '../../shared/world.ts';
import { modelGeometry, tintedGeometry } from './assets.ts';
import { bake, disposeTree, painted, textTexture } from './build.ts';
import { gadgetModel } from './models.ts';

/*
 * Office worker built around a handful of joints. Standing, the joints are
 * animated procedurally; ragdolled, they become a verlet puppet hanging from the
 * authoritative physics body, which gives the floppy slapstick look. The body is
 * six rigid parts of an imported figure that follow those joints.
 */

const J = { Pelvis: 0, Chest: 1, Head: 2, HandL: 3, HandR: 4, FootL: 5, FootR: 6, Count: 7 } as const;
type J = number;
const LOOSE: readonly J[] = [J.Head, J.HandL, J.HandR, J.FootL, J.FootR];

export interface CharacterPose {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  yaw: number; pitch: number;
  crouch: boolean;
  slide: boolean;
  ground: boolean;
  ragdoll: boolean;
  quaternion: [number, number, number, number];
  gadget: GadgetId;
  carrying: boolean;
  firing: boolean;
  immune: boolean;
  protected: boolean;
  /** Active mystery box effect. */
  effect?: EffectId;
  /** Won the round and celebrates. */
  cheer?: boolean;
  /** Running emote: 0 dance, 1 wave, 2 laugh. */
  emote?: number;
  bigHead?: boolean;
}

type PartName = 'torso' | 'head' | 'armL' | 'armR' | 'legL' | 'legR';

/** How the imported parts are blown up to the size of a player. */
const TORSO_SCALE = new THREE.Vector3(2, 3.5, 2);
const HEAD_SCALE = 1.5;
/** The head joint sits in the middle of the head, the mesh starts at the neck. */
export const NECK_DROP = 0.23;
/** Length from the pivot to the tip in the source model. */
const ARM_LENGTH = 0.284;
const LEG_LENGTH = 0.176;
const ARM_THICK = 1.7;
const LEG_THICK = 2.1;
/** Height of a foot joint above the sole. */
const SOLE = 0.07;

/** One part of a figure, scaled and ready to be placed at its pivot. */
export function figurePart(figure: FigureId, part: PartName, color: string): THREE.Mesh {
  const name = `fig-${figure}-${part}`;
  const tinted = part === 'torso' || part === 'armL' || part === 'armR';
  const mesh = new THREE.Mesh(tinted ? tintedGeometry(name, color) : modelGeometry(name), painted);
  if (part === 'torso') mesh.geometry.scale(TORSO_SCALE.x, TORSO_SCALE.y, TORSO_SCALE.z);
  else if (part === 'head') mesh.geometry.scale(HEAD_SCALE, HEAD_SCALE, HEAD_SCALE);
  mesh.castShadow = true;
  return mesh;
}

interface Limb {
  mesh: THREE.Mesh;
  from: () => THREE.Vector3;
  to: J;
  /** Source length, thickness and how far the tip reaches beyond the joint. */
  length: number;
  thick: number;
  beyond: number;
}

const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);

export class Character {
  readonly root = new THREE.Group();
  private readonly joints = Array.from({ length: J.Count }, () => new THREE.Vector3());
  private readonly last = Array.from({ length: J.Count }, () => new THREE.Vector3());
  private readonly limbs: Limb[] = [];
  private readonly torso: THREE.Group;
  private readonly head: THREE.Group;
  /** Middle of the upper body, where shield and effects centre. */
  private readonly middle = new THREE.Vector3();
  private readonly shield: THREE.Mesh;
  private readonly ring: THREE.Mesh;
  private readonly gem: THREE.Mesh;
  private readonly tag: THREE.Sprite;
  private readonly gadgetHolder = new THREE.Group();
  private gadget: GadgetId | null = null;
  private walk = 0;
  private wasRagdoll = false;
  private blend = 0;
  private readonly previousCenter = new THREE.Vector3();

  constructor(color: string, name: string, figure: FigureId, tagColor = '#ffffff') {
    this.torso = new THREE.Group();
    this.torso.add(figurePart(figure, 'torso', color));
    const face = figurePart(figure, 'head', color);
    face.position.y = -NECK_DROP;
    this.head = new THREE.Group();
    this.head.add(face);

    const j = this.joints;
    const offset = new THREE.Vector3();
    // Shoulders and hips are derived from the torso orientation.
    const attach = (base: J, x: number, y: number) => {
      const out = new THREE.Vector3();
      return () => out.copy(offset.set(x, y, 0).applyQuaternion(this.torso.quaternion)).add(j[base]!);
    };
    const limb = (part: PartName, from: () => THREE.Vector3, to: J, length: number, thick: number, beyond: number) => {
      const mesh = figurePart(figure, part, color);
      this.limbs.push({ mesh, from, to, length, thick, beyond });
      this.root.add(mesh);
    };
    limb('armL', attach(J.Chest, -0.27, 0.07), J.HandL, ARM_LENGTH, ARM_THICK, 0.06);
    limb('armR', attach(J.Chest, 0.27, 0.07), J.HandR, ARM_LENGTH, ARM_THICK, 0.06);
    limb('legL', attach(J.Pelvis, -0.15, 0), J.FootL, LEG_LENGTH, LEG_THICK, SOLE);
    limb('legR', attach(J.Pelvis, 0.15, 0), J.FootR, LEG_LENGTH, LEG_THICK, SOLE);

    // Mystery box effect: a ring at the feet and a gem above the head.
    const glow = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.8 });
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.04, 6, 24), glow);
    this.ring.rotation.x = Math.PI / 2;
    this.gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.12), glow);
    this.ring.visible = this.gem.visible = false;

    this.shield = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1.05, 1),
      new THREE.MeshBasicMaterial({ color: '#ffffff', wireframe: true, transparent: true, opacity: 0.35 }),
    );

    const label = textTexture(name, { size: 48, color: tagColor, stroke: '#16181d' });
    this.tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: label.texture, depthTest: true, transparent: true }));
    this.tag.scale.set(0.24 * label.aspect, 0.24, 1);

    this.root.add(this.torso, this.head, this.shield, this.ring, this.gem, this.tag, this.gadgetHolder);
  }

  setNameVisible(visible: boolean): void {
    this.tag.visible = visible;
  }

  get chest(): THREE.Vector3 {
    return this.joints[J.Chest]!;
  }

  private animate(pose: CharacterPose, dt: number, time: number, out: THREE.Vector3[]): void {
    const speed = Math.hypot(pose.vx, pose.vz);
    this.walk += dt * Math.min(speed, 9) * 1.55;
    const swing = pose.ground ? Math.min(1, speed / 6) : 0.25;
    const s = Math.sin(this.walk);
    const c = Math.cos(this.walk);
    const crouch = pose.crouch ? 0.42 : 0;
    const forward = new THREE.Vector3(-Math.sin(pose.yaw), 0, -Math.cos(pose.yaw));
    const right = new THREE.Vector3(Math.cos(pose.yaw), 0, -Math.sin(pose.yaw));
    const base = new THREE.Vector3(pose.x, pose.y, pose.z);
    const set = (joint: J, r: number, up: number, f: number) => out[joint]!.copy(base).addScaledVector(right, r).addScaledVector(UP, up).addScaledVector(forward, f);

    const bob = pose.ground ? Math.abs(c) * 0.05 * swing : 0;
    if (pose.cheer && pose.ground && speed < 3) {
      // Hop with both arms in the air; everyone slightly out of step.
      const beat = time * 7 + pose.x;
      const hop = Math.abs(Math.sin(beat)) * 0.28;
      const wave = Math.sin(beat * 2) * 0.1;
      set(J.Pelvis, 0, 0.82 + hop, 0);
      set(J.Chest, 0, 1.24 + hop, 0);
      set(J.Head, 0, 1.66 + hop, -0.03);
      set(J.FootL, -0.19, SOLE + hop * 0.8, 0);
      set(J.FootR, 0.19, SOLE + hop * 0.8, 0);
      set(J.HandL, -0.55 + wave, 1.84 + hop, 0.05);
      set(J.HandR, 0.55 + wave, 1.84 + hop, 0.05);
      return;
    }
    if (pose.emote === 0) {
      // Disco: hips to the beat, arms taking turns.
      const beat = time * 8;
      const sway = Math.sin(beat / 2) * 0.16;
      const dip = Math.abs(Math.sin(beat)) * 0.12;
      const up = Math.sin(beat / 2) > 0;
      set(J.Pelvis, sway, 0.76 + dip, 0);
      set(J.Chest, sway * 0.4, 1.18 + dip, 0);
      set(J.Head, -sway * 0.3, 1.6 + dip, 0);
      set(J.FootL, -0.24, SOLE + (up ? 0 : dip), 0);
      set(J.FootR, 0.24, SOLE + (up ? dip : 0), 0);
      set(J.HandL, up ? -0.55 : -0.2, up ? 1.95 : 0.95, 0.15);
      set(J.HandR, up ? 0.2 : 0.55, up ? 0.95 : 1.95, 0.15);
      return;
    }
    if (pose.emote === 1) {
      set(J.Pelvis, 0, 0.82, 0);
      set(J.Chest, 0.03, 1.24, 0);
      set(J.Head, 0.06, 1.66, 0);
      set(J.FootL, -0.15, SOLE, 0);
      set(J.FootR, 0.15, SOLE, 0);
      set(J.HandL, -0.34, 0.86, 0);
      set(J.HandR, 0.5 + Math.sin(time * 11) * 0.22, 1.82, 0.08);
      return;
    }
    if (pose.emote === 2) {
      // Pointing and shaking with laughter.
      const shake = Math.sin(time * 18) * 0.04;
      set(J.Pelvis, 0, 0.78 + shake * 0.5, -0.06);
      set(J.Chest, 0, 1.15 + shake, 0.08);
      set(J.Head, 0, 1.55 + shake, 0.18);
      set(J.FootL, -0.2, SOLE, 0);
      set(J.FootR, 0.2, SOLE, 0);
      set(J.HandL, -0.12, 0.98 + shake, 0.22);
      set(J.HandR, 0.2, 1.25 + shake, 0.68);
      return;
    }
    if (pose.slide) {
      set(J.Pelvis, 0, 0.35, -0.05);
      set(J.Chest, 0, 0.66, -0.35);
      set(J.Head, 0, 0.99, -0.42);
      set(J.FootL, -0.16, 0.1, 0.75);
      set(J.FootR, 0.2, 0.2, 0.55);
      set(J.HandL, -0.48, 0.45, -0.4);
      set(J.HandR, 0.4, 0.75, 0.2);
      return;
    }
    set(J.Pelvis, 0, 0.82 - crouch + bob, 0);
    set(J.Chest, 0, 1.24 - crouch + bob, pose.crouch ? 0.12 : speed > 7 ? 0.08 : 0);
    set(J.Head, 0, 1.66 - crouch + bob, pose.crouch ? 0.2 : speed > 7 ? 0.12 : 0);
    if (pose.ground) {
      set(J.FootL, -0.15, 0.07 + Math.max(0, c) * 0.2 * swing, s * 0.42 * swing);
      set(J.FootR, 0.15, 0.07 + Math.max(0, -c) * 0.2 * swing, -s * 0.42 * swing);
    } else {
      set(J.FootL, -0.17, 0.32 - crouch * 0.5, 0.2);
      set(J.FootR, 0.17, 0.18 - crouch * 0.5, -0.18);
    }
    const aimY = Math.sin(pose.pitch) * 0.5;
    if (pose.carrying) {
      set(J.HandL, -0.24, 1.18 - crouch + aimY, 0.55);
      set(J.HandR, 0.24, 1.18 - crouch + aimY, 0.55);
    } else {
      set(J.HandR, 0.24, 1.17 - crouch + aimY, 0.46 * Math.cos(pose.pitch) + 0.05);
      if (!pose.ground && pose.vy < -6) set(J.HandL, -0.55, 1.55 - crouch + Math.sin(this.walk * 3) * 0.2, 0);
      else set(J.HandL, -0.36, 0.86 - crouch + bob, -s * 0.3 * swing);
    }
  }

  private simulate(pose: CharacterPose, dt: number, world: CollisionWorld): void {
    const q = new THREE.Quaternion(...pose.quaternion);
    const axis = UP.clone().applyQuaternion(q);
    const center = new THREE.Vector3(pose.x, pose.y, pose.z);
    const j = this.joints;
    if (!this.wasRagdoll) {
      // Hand the current pose and momentum over to the puppet.
      const velocity = new THREE.Vector3(pose.vx, pose.vy, pose.vz).multiplyScalar(1 / 60);
      for (let i = 0; i < J.Count; i++) {
        this.last[i]!.copy(j[i]!).sub(velocity);
        if (i === J.HandL || i === J.HandR || i === J.FootL || i === J.FootR) {
          this.last[i]!.x += (Math.random() - 0.5) * 0.14;
          this.last[i]!.y += (Math.random() - 0.5) * 0.14;
          this.last[i]!.z += (Math.random() - 0.5) * 0.14;
        }
      }
      this.previousCenter.copy(center);
    }
    // A teleport (respawn) moves the puppet along instead of stretching it.
    if (this.previousCenter.distanceTo(center) > 3) {
      const shift = center.clone().sub(this.previousCenter);
      for (let i = 0; i < J.Count; i++) {
        j[i]!.add(shift);
        this.last[i]!.add(shift);
      }
    }
    this.previousCenter.copy(center);

    const steps = clamp(Math.round(dt * 60), 1, 3);
    const velocity = new THREE.Vector3();
    for (let step = 0; step < steps; step++) {
      for (const i of LOOSE) {
        velocity.copy(j[i]!).sub(this.last[i]!).multiplyScalar(0.975);
        if (velocity.length() > 0.5) velocity.setLength(0.5);
        this.last[i]!.copy(j[i]!);
        j[i]!.add(velocity);
        j[i]!.y -= 14 / 3600;
      }
      j[J.Chest]!.copy(center).addScaledVector(axis, 0.22);
      j[J.Pelvis]!.copy(center).addScaledVector(axis, -0.22);
      for (let iteration = 0; iteration < 4; iteration++) {
        const hold = (i: J, anchor: THREE.Vector3, min: number, max: number) => {
          const d = j[i]!.clone().sub(anchor);
          const length = d.length() || 1e-3;
          const target = clamp(length, min, max);
          if (target !== length) j[i]!.copy(anchor).addScaledVector(d, target / length);
        };
        hold(J.Head, j[J.Chest]!.clone().addScaledVector(axis, 0.4), 0, 0.14);
        hold(J.HandL, j[J.Chest]!, 0.35, 0.68);
        hold(J.HandR, j[J.Chest]!, 0.35, 0.68);
        hold(J.FootL, j[J.Pelvis]!, 0.5, 0.82);
        hold(J.FootR, j[J.Pelvis]!, 0.5, 0.82);
        hold(J.FootL, j[J.FootR]!, 0.2, 2);
      }
      for (const i of LOOSE) this.collide(i, world, i === J.Head ? 0.2 : 0.08);
    }
  }

  private collide(i: J, world: CollisionWorld, radius: number): void {
    const p = this.joints[i]!;
    for (const b of world.overlaps(p.x - radius, p.y - radius, p.z - radius, p.x + radius, p.y + radius, p.z + radius)) {
      const push = [
        { axis: 'x' as const, d: b.x0 - radius - p.x }, { axis: 'x' as const, d: b.x1 + radius - p.x },
        { axis: 'y' as const, d: b.y0 - radius - p.y }, { axis: 'y' as const, d: b.y1 + radius - p.y },
        { axis: 'z' as const, d: b.z0 - radius - p.z }, { axis: 'z' as const, d: b.z1 + radius - p.z },
      ].reduce((a, c) => (Math.abs(c.d) < Math.abs(a.d) ? c : a));
      p[push.axis] += push.d;
      // Friction against the surface.
      this.last[i]!.lerp(p, 0.3);
    }
  }

  update(pose: CharacterPose, dt: number, time: number, world: CollisionWorld): void {
    const target = Array.from({ length: J.Count }, () => new THREE.Vector3());
    if (pose.ragdoll) {
      this.simulate(pose, dt, world);
      this.blend = 1;
    } else {
      this.animate(pose, dt, time, target);
      // Blend back out of the ragdoll instead of snapping upright.
      this.blend = this.wasRagdoll ? 1 : Math.max(0, this.blend - dt * 4);
      const keep = this.blend * this.blend;
      for (let i = 0; i < J.Count; i++) {
        if (keep > 0.001 && this.joints[i]!.distanceTo(target[i]!) < 2.5) this.joints[i]!.lerp(target[i]!, 1 - keep * 0.85);
        else this.joints[i]!.copy(target[i]!);
      }
    }
    this.wasRagdoll = pose.ragdoll;

    const j = this.joints;
    this.torso.position.copy(j[J.Pelvis]!);
    const spine = j[J.Chest]!.clone().sub(j[J.Pelvis]!).normalize();
    const facing = new THREE.Quaternion().setFromAxisAngle(UP, pose.yaw);
    if (pose.ragdoll) {
      this.torso.quaternion.set(...pose.quaternion);
    } else {
      this.torso.quaternion.setFromUnitVectors(UP, spine).multiply(facing);
    }
    this.head.position.copy(j[J.Head]!);
    this.head.scale.setScalar(pose.bigHead ? 2.1 : 1);
    if (pose.bigHead) this.head.position.y += 0.22;
    if (pose.ragdoll) {
      this.head.quaternion.copy(this.torso.quaternion);
    } else {
      this.head.quaternion.setFromEuler(new THREE.Euler(pose.pitch * 0.7, pose.yaw, 0, 'YXZ'));
    }

    this.middle.copy(j[J.Pelvis]!).lerp(j[J.Chest]!, 0.6);
    const local = new THREE.Vector3();
    const inverse = this.torso.quaternion.clone().invert();
    for (const limb of this.limbs) {
      const a = limb.from();
      local.copy(j[limb.to]!).sub(a);
      const length = local.length();
      limb.mesh.position.copy(a);
      limb.mesh.scale.set(limb.thick, (length + limb.beyond) / limb.length, limb.thick);
      // The twist follows the torso, only the direction follows the joint.
      if (length > 1e-4) limb.mesh.quaternion.setFromUnitVectors(DOWN, local.divideScalar(length).applyQuaternion(inverse)).premultiply(this.torso.quaternion);
    }

    if (this.gadget !== pose.gadget) {
      this.gadget = pose.gadget;
      for (const child of [...this.gadgetHolder.children]) disposeTree(child);
      this.gadgetHolder.add(bake(gadgetModel(pose.gadget)));
    }
    this.gadgetHolder.visible = !pose.carrying && !pose.ragdoll && !pose.cheer && pose.emote === undefined;
    this.gadgetHolder.position.copy(j[J.HandR]!);
    this.gadgetHolder.rotation.set(pose.pitch, pose.yaw, 0, 'YXZ');
    if (pose.firing) this.gadgetHolder.position.y += (Math.random() - 0.5) * 0.04;

    const effect = pose.effect ? EFFECTS[pose.effect] : null;
    this.ring.visible = this.gem.visible = !!effect;
    if (effect) {
      (this.ring.material as THREE.MeshBasicMaterial).color.set(effect.color);
      this.ring.position.set(this.middle.x, pose.y + 0.08, this.middle.z);
      this.ring.scale.setScalar(1 + Math.sin(time * 6) * 0.1);
      this.gem.position.set(j[J.Head]!.x, j[J.Head]!.y + 0.92 + Math.sin(time * 3) * 0.05, j[J.Head]!.z);
      this.gem.rotation.y = time * 3;
    }
    const invincible = pose.effect === 'invincible';

    this.shield.visible = (pose.immune || pose.protected || invincible) && !pose.ragdoll;
    if (this.shield.visible) {
      this.shield.position.copy(this.middle);
      this.shield.rotation.y = time * 2;
      const material = this.shield.material as THREE.MeshBasicMaterial;
      material.color.set(invincible ? EFFECTS.invincible.color : pose.protected ? '#7cf2e0' : '#ffffff');
      material.opacity = 0.2 + Math.sin(time * 14) * 0.1;
    }
    this.tag.position.set(j[J.Head]!.x, j[J.Head]!.y + (pose.bigHead ? 1.15 : 0.68), j[J.Head]!.z);
  }

  dispose(): void {
    disposeTree(this.root);
  }
}
