import * as THREE from 'three';

/** Sky, fog and the two lights every arena shares. Returns the sun, which casts the shadows. */
export function lightScene(scene: THREE.Scene): THREE.DirectionalLight {
  scene.background = new THREE.Color('#cfe6f1');
  scene.fog = new THREE.Fog('#cfe6f1', 70, 280);
  scene.add(new THREE.HemisphereLight('#ffffff', '#c4c0ba', 1.95));
  const sun = new THREE.DirectionalLight('#fff0d6', 1.55);
  sun.position.set(14, 30, 10);
  const shadow = sun.shadow;
  shadow.mapSize.set(2048, 2048);
  Object.assign(shadow.camera, { left: -30, right: 30, top: 26, bottom: -26, near: 5, far: 70 });
  shadow.bias = -0.0008;
  shadow.normalBias = 0.03;
  scene.add(sun);
  return sun;
}
