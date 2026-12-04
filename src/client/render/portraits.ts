import * as THREE from 'three';
import type { FigureId } from '../../shared/content.ts';
import { NECK_DROP, figurePart } from './character.ts';

/* Little pictures of the figures for the lobby, rendered once per colour. */

const cache = new Map<string, string>();
let stage: { renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.OrthographicCamera } | null = null;

function setUp() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setSize(144, 168, false);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight('#ffffff', '#9a8f7e', 2));
  const sun = new THREE.DirectionalLight('#fff0d6', 1.6);
  sun.position.set(-2, 4, -5);
  scene.add(sun);
  const camera = new THREE.OrthographicCamera(-0.54, 0.54, 0.63, -0.63, 0.1, 10);
  // Figures face -Z.
  camera.position.set(-0.5, 1.75, -4);
  camera.lookAt(0, 1.6, 0);
  return { renderer, scene, camera };
}

/** Head and shoulders as a data URL; empty when WebGL is not available. */
export function portrait(figure: FigureId, color: string): string {
  const key = `${figure} ${color}`;
  let url = cache.get(key);
  if (url !== undefined) return url;
  try {
    stage ??= setUp();
  } catch {
    return '';
  }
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
  stage.scene.add(model);
  stage.renderer.render(stage.scene, stage.camera);
  url = stage.renderer.domElement.toDataURL();
  stage.scene.remove(model);
  model.traverse((o) => o instanceof THREE.Mesh && o.geometry.dispose());
  cache.set(key, url);
  return url;
}
