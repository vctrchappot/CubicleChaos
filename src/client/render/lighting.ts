import * as THREE from 'three';

export interface Lights {
  /** Casts the shadows. */
  sun: THREE.DirectionalLight;
  fill: THREE.HemisphereLight;
}

/** Sky, fog and the two lights every arena shares. */
export function lightScene(scene: THREE.Scene): Lights {
  scene.background = new THREE.Color('#cfe6f1');
  scene.fog = new THREE.Fog('#cfe6f1', 70, 280);
  const fill = new THREE.HemisphereLight('#ffffff', '#c4c0ba', 1.95);
  scene.add(fill);
  const sun = new THREE.DirectionalLight('#fff0d6', 1.55);
  sun.position.set(14, 30, 10);
  const shadow = sun.shadow;
  shadow.mapSize.set(2048, 2048);
  Object.assign(shadow.camera, { left: -30, right: 30, top: 26, bottom: -26, near: 5, far: 70 });
  shadow.bias = -0.0008;
  shadow.normalBias = 0.03;
  scene.add(sun);
  return { sun, fill };
}
