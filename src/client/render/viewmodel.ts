import * as THREE from 'three';
import type { GadgetId } from '../../shared/content.ts';
import { clamp } from '../../shared/math.ts';
import { box, cylinder, disposeTree, group, sphere } from './build.ts';
import { gadgetModel } from './models.ts';

export interface ViewState {
  gadget: GadgetId;
  carrying: boolean;
  charge: number;
  speed: number;
  ground: boolean;
  slide: boolean;
  firing: boolean;
  overheated: boolean;
  ready: boolean;
}

/** First-person hands and gadget, drawn on top of the world with their own camera. */
export class ViewModel {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(60, 1, 0.01, 10);
  private readonly rig = new THREE.Group();
  private readonly right = new THREE.Group();
  private readonly left = new THREE.Group();
  private model: THREE.Group | null = null;
  private current: GadgetId | null = null;
  private kick = 0;
  private shoveTime = 0;
  private equip = 0;
  private bob = 0;
  private readonly sway = new THREE.Vector2();

  constructor() {
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#8d8577', 2.3));
    const sun = new THREE.DirectionalLight('#fff4de', 1.4);
    sun.position.set(1, 2, 1);
    this.scene.add(sun, this.rig);
    const arm = (side: number) => {
      const sleeve = cylinder(0.05, 0.065, 0.34, '#eceae4', side * 0.04, -0.07, 0.24);
      sleeve.rotation.x = Math.PI / 2 - 0.28;
      sleeve.rotation.z = side * -0.12;
      return group(sleeve, sphere(0.062, '#f2c49b', 0, -0.045, 0.05, 1), box(0.045, 0.045, 0.07, '#f2c49b', -side * 0.05, -0.02, 0.02));
    };
    this.right.add(arm(1));
    this.left.add(arm(-1));
    this.rig.add(this.right, this.left);
  }

  fire(strength = 1): void {
    this.kick = Math.min(1.4, this.kick + strength);
  }

  shove(): void {
    this.shoveTime = 0.28;
  }

  update(state: ViewState, dt: number, time: number, swayX: number, swayY: number): void {
    if (this.current !== state.gadget) {
      this.current = state.gadget;
      if (this.model) disposeTree(this.model);
      this.model = gadgetModel(state.gadget);
      this.model.scale.setScalar(state.gadget === 'banana' ? 0.45 : state.gadget === 'pad' ? 0.72 : state.gadget === 'hammer' ? 0.62 : 0.6);
      this.right.add(this.model);
      this.equip = 1;
    }
    this.kick = Math.max(0, this.kick - dt * 5);
    this.equip = Math.max(0, this.equip - dt * 5);
    this.shoveTime = Math.max(0, this.shoveTime - dt);
    this.sway.x += (clamp(-swayX * 0.0006, -0.06, 0.06) - this.sway.x) * Math.min(1, dt * 9);
    this.sway.y += (clamp(swayY * 0.0006, -0.05, 0.05) - this.sway.y) * Math.min(1, dt * 9);
    if (state.ground && !state.slide) this.bob += dt * Math.min(state.speed, 9) * 1.5;
    const amount = state.ground && !state.slide ? Math.min(1, state.speed / 7) : 0;

    this.rig.position.set(
      this.sway.x + Math.sin(this.bob) * 0.012 * amount,
      this.sway.y + Math.abs(Math.cos(this.bob)) * 0.014 * amount - this.equip * 0.22 + Math.sin(time * 1.6) * 0.003,
      0,
    );
    this.rig.rotation.z = state.slide ? -0.18 : 0;

    const push = Math.sin((this.shoveTime / 0.28) * Math.PI);
    if (state.carrying) {
      const pull = state.charge * 0.12;
      this.right.position.set(0.25, -0.25, -0.5 + pull);
      this.left.position.set(-0.25, -0.25, -0.5 + pull);
      this.right.rotation.set(0.15, 0.25, 0);
      this.left.rotation.set(0.15, -0.25, 0);
      this.left.visible = true;
      if (this.model) this.model.visible = false;
    } else {
      const jitter = state.firing ? 0.008 : 0;
      this.right.position.set(
        0.31 + (Math.random() - 0.5) * jitter,
        -0.23 + (Math.random() - 0.5) * jitter - (state.ready ? 0 : 0.035),
        -0.56 + this.kick * 0.12,
      );
      // The hammer is raised while winding up and comes down on the strike.
      const swing = state.gadget !== 'hammer' ? this.kick * 0.28 : state.firing ? 0.7 : -this.kick * 1.1;
      this.right.rotation.set(swing + (state.overheated ? -0.25 : 0), 0.1, 0);
      this.left.position.set(-0.24 + push * 0.18, -0.27 + push * 0.13, -0.4 - push * 0.35);
      this.left.rotation.set(push * 0.5, -0.2, 0);
      this.left.visible = this.shoveTime > 0;
      if (this.model) {
        this.model.visible = true;
        const core = this.model.getObjectByName('tip');
        if (core && state.gadget === 'gravity') core.scale.setScalar(1 + Math.sin(time * 9) * 0.12);
        if (core && (state.gadget === 'boxer' || state.gadget === 'plunger' || state.gadget === 'cake' || state.gadget === 'chicken')) core.visible = state.ready;
      }
    }
  }

  render(renderer: THREE.WebGLRenderer): void {
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
  }
}
