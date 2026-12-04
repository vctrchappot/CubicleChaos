import RAPIER from '@dimforge/rapier3d-compat';
import type { Balance } from '../../shared/balance.ts';
import { PROP_SHAPES } from '../../shared/content.ts';
import type { PropType } from '../../shared/content.ts';
import type { GameMap } from '../../shared/maps/types.ts';
import type { V3 } from '../../shared/math.ts';
import { TICK } from '../../shared/protocol.ts';

let ready: Promise<void> | null = null;
export const initPhysics = (): Promise<void> => (ready ??= RAPIER.init());

export const RAGDOLL_HALF = 0.5;
export const RAGDOLL_RADIUS = 0.32;

export const BodyType = {
  dynamic: RAPIER.RigidBodyType?.Dynamic ?? 0,
  kinematic: RAPIER.RigidBodyType?.KinematicPositionBased ?? 2,
};

/** Thin wrapper around the Rapier world used for props and ragdolls. */
export class Physics {
  readonly world: RAPIER.World;
  private readonly glass = new Map<number, RAPIER.Collider>();

  constructor(map: GameMap, gravity: number) {
    this.world = new RAPIER.World({ x: 0, y: -gravity, z: 0 });
    this.world.timestep = TICK;
    for (const b of [...map.boxes, ...map.glass]) {
      const collider = this.world.createCollider(
        RAPIER.ColliderDesc.cuboid((b.x1 - b.x0) / 2, (b.y1 - b.y0) / 2, (b.z1 - b.z0) / 2)
          .setTranslation((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2)
          .setFriction(0.7),
      );
      if (b.glass !== undefined) this.glass.set(b.glass, collider);
    }
  }

  setGlass(id: number, solid: boolean): void {
    this.glass.get(id)?.setEnabled(solid);
  }

  createProp(type: PropType, params: Balance['props']['chair'], pos: V3, yaw: number): { body: RAPIER.RigidBody; collider: RAPIER.Collider } {
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(pos.x, pos.y, pos.z)
        .setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) })
        .setCcdEnabled(true)
        .setLinearDamping(0.1)
        .setAngularDamping(0.4),
    );
    const s = PROP_SHAPES[type];
    const desc = s.kind === 'box'
      ? RAPIER.ColliderDesc.cuboid(s.hx, s.hy, s.hz)
      : s.kind === 'cylinder' ? RAPIER.ColliderDesc.cylinder(s.hh, s.r) : RAPIER.ColliderDesc.ball(s.r);
    desc.setMass(params.mass).setRestitution(params.restitution).setFriction(params.friction);
    return { body, collider: this.world.createCollider(desc, body) };
  }

  createRagdoll(center: V3, velocity: V3, spin: V3): RAPIER.RigidBody {
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(center.x, center.y, center.z)
        .setLinvel(velocity.x, velocity.y, velocity.z)
        .setCcdEnabled(true)
        .setLinearDamping(0.05)
        .setAngularDamping(0.9),
    );
    body.setAngvel(spin, true);
    this.world.createCollider(
      RAPIER.ColliderDesc.capsule(RAGDOLL_HALF, RAGDOLL_RADIUS).setMass(30).setRestitution(0.28).setFriction(0.8),
      body,
    );
    return body;
  }

  remove(body: RAPIER.RigidBody): void {
    this.world.removeRigidBody(body);
  }

  step(): void {
    this.world.step();
  }

  free(): void {
    this.world.free();
  }
}
