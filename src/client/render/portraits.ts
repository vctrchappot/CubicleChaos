import * as THREE from 'three';
import { FIGURE_IDS } from '../../shared/content.ts';
import type { FigureId, GadgetId } from '../../shared/content.ts';
import { NECK_DROP, figurePart } from './character.ts';
import { gadgetModel } from './models.ts';

/* Little pictures of figures and gadgets for the menus and the HUD, rendered once each. */

const cache = new Map<string, string>();
let stage: { renderer: THREE.WebGLRenderer; scene: THREE.Scene } | null = null;

function setUp() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight('#ffffff', '#9a8f7e', 2.2));
  const sun = new THREE.DirectionalLight('#fff0d6', 1.7);
  sun.position.set(-3, 4, -4);
  scene.add(sun);
  return { renderer, scene };
}

/** Renders a model into a data URL; empty when WebGL is not available. */
function snapshot(key: string, width: number, height: number, build: () => { model: THREE.Object3D; camera: THREE.Camera }): string {
  const cached = cache.get(key);
  if (cached !== undefined) return cached;
  try {
    stage ??= setUp();
  } catch {
    return '';
  }
  const { model, camera } = build();
  stage.renderer.setSize(width, height, false);
  stage.scene.add(model);
  stage.renderer.render(stage.scene, camera);
  const url = stage.renderer.domElement.toDataURL();
  stage.scene.remove(model);
  model.traverse((o) => o instanceof THREE.Mesh && o.geometry.dispose());
  cache.set(key, url);
  return url;
}

/** Head and shoulders of a figure, wearing the player's colour. */
export function portrait(figure: FigureId, color: string): string {
  if (!FIGURE_IDS.includes(figure)) return '';
  return snapshot(`${figure} ${color}`, 144, 168, () => {
    const model = new THREE.Group();
    const torso = figurePart(figure, 'torso', color);
    torso.position.y = 0.82;
    const head = figurePart(figure, 'head', color);
    head.position.y = 1.66 - NECK_DROP;
    model.add(torso, head);
    for (const [part, x] of [['armL', -0.27], ['armR', 0.27]] as const) {
      const arm = figurePart(figure, part, color);
      arm.position.set(x, 1.31, 0);
      arm.scale.set(1.7, 1.7, 1.7);
      arm.rotation.z = Math.sign(x) * 0.25;
      model.add(arm);
    }
    const camera = new THREE.OrthographicCamera(-0.54, 0.54, 0.63, -0.63, 0.1, 10);
    // Figures face -Z.
    camera.position.set(-0.5, 1.75, -4);
    camera.lookAt(0, 1.6, 0);
    return { model, camera };
  });
}

const ICON_WIDTH = 200;
const ICON_HEIGHT = 140;

/** A gadget seen from the side and a little from above, filling the picture. */
export function gadgetIcon(id: GadgetId): string {
  return snapshot(`gadget ${id}`, ICON_WIDTH, ICON_HEIGHT, () => {
    const model = gadgetModel(id);
    model.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(model);
    const center = bounds.getCenter(new THREE.Vector3());
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 20);
    camera.position.set(-1, 0.55, -0.45).normalize().multiplyScalar(6).add(center);
    camera.lookAt(center);
    camera.updateMatrixWorld(true);

    // Frame the corners of the bounding box as the camera sees them.
    const seen = new THREE.Box3();
    for (const x of [bounds.min.x, bounds.max.x]) {
      for (const y of [bounds.min.y, bounds.max.y]) {
        for (const z of [bounds.min.z, bounds.max.z]) {
          seen.expandByPoint(new THREE.Vector3(x, y, z).applyMatrix4(camera.matrixWorldInverse));
        }
      }
    }
    const aspect = ICON_WIDTH / ICON_HEIGHT;
    const half = Math.max((seen.max.x - seen.min.x) / 2 / aspect, (seen.max.y - seen.min.y) / 2) * 0.96;
    const middle = seen.getCenter(new THREE.Vector3());
    camera.left = middle.x - half * aspect;
    camera.right = middle.x + half * aspect;
    camera.top = middle.y + half;
    camera.bottom = middle.y - half;
    camera.updateProjectionMatrix();
    return { model, camera };
  });
}
