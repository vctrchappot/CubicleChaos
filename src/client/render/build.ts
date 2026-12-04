import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/* Shared helpers for building the low-poly models out of primitives. */

const materials = new Map<string, THREE.MeshLambertMaterial>();

export function mat(color: string, emissive = '#000000'): THREE.MeshLambertMaterial {
  const key = `${color}/${emissive}`;
  let m = materials.get(key);
  if (!m) materials.set(key, (m = new THREE.MeshLambertMaterial({ color, emissive, flatShading: true })));
  return m;
}

function mesh(geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

export const box = (w: number, h: number, d: number, color: string, x = 0, y = 0, z = 0): THREE.Mesh =>
  mesh(new THREE.BoxGeometry(w, h, d), mat(color), x, y, z);

export const cylinder = (rTop: number, rBottom: number, h: number, color: string, x = 0, y = 0, z = 0, segments = 10): THREE.Mesh =>
  mesh(new THREE.CylinderGeometry(rTop, rBottom, h, segments), mat(color), x, y, z);

export const sphere = (r: number, color: string, x = 0, y = 0, z = 0, detail = 1): THREE.Mesh =>
  mesh(new THREE.IcosahedronGeometry(r, detail), mat(color), x, y, z);

export function group(...children: THREE.Object3D[]): THREE.Group {
  const g = new THREE.Group();
  if (children.length) g.add(...children);
  return g;
}

/** Text rendered into a texture, for signs, name tags and comic words. */
export function textTexture(
  text: string,
  options: { size?: number; color?: string; background?: string; stroke?: string; weight?: number } = {},
): { texture: THREE.CanvasTexture; aspect: number } {
  const size = options.size ?? 64;
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d')!;
  const font = `${options.weight ?? 800} ${size}px Inter, system-ui, sans-serif`;
  context.font = font;
  canvas.width = Math.ceil(context.measureText(text).width + size * 0.8);
  canvas.height = Math.ceil(size * 1.5);
  if (options.background) {
    context.fillStyle = options.background;
    context.beginPath();
    context.roundRect(0, 0, canvas.width, canvas.height, size * 0.35);
    context.fill();
  }
  context.font = font;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  if (options.stroke) {
    context.strokeStyle = options.stroke;
    context.lineWidth = size * 0.2;
    context.lineJoin = 'round';
    context.strokeText(text, canvas.width / 2, canvas.height / 2);
  }
  context.fillStyle = options.color ?? '#ffffff';
  context.fillText(text, canvas.width / 2, canvas.height / 2);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return { texture, aspect: canvas.width / canvas.height };
}

export const painted = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });

/**
 * Bakes the plain coloured parts of a model into one vertex-coloured mesh, which
 * keeps the draw call count low. Named, emissive and transparent parts stay separate.
 */
export function bake<T extends THREE.Object3D>(root: T): T {
  root.updateMatrixWorld(true);
  const inverse = root.matrixWorld.clone().invert();
  const parts: THREE.Mesh[] = [];
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || o.name || !(o.material instanceof THREE.MeshLambertMaterial)) return;
    if (!o.material.transparent && o.material.emissive.getHex() === 0) parts.push(o);
  });
  if (parts.length < 2) return root;
  const geometries = parts.map((mesh) => {
    const geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    geometry.deleteAttribute('uv');
    geometry.applyMatrix4(inverse.clone().multiply(mesh.matrixWorld));
    const material = mesh.material as THREE.MeshLambertMaterial;
    // Imported models already carry their colours per vertex.
    if (!material.vertexColors) {
      const { r, g, b } = material.color;
      const count = geometry.getAttribute('position').count;
      const colors = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) colors.set([r, g, b], i * 3);
      geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    }
    return geometry;
  });
  const merged = new THREE.Mesh(mergeGeometries(geometries), painted);
  merged.castShadow = true;
  merged.receiveShadow = true;
  for (const g of geometries) g.dispose();
  for (const mesh of parts) {
    mesh.geometry.dispose();
    mesh.removeFromParent();
  }
  root.add(merged);
  return root;
}

export function disposeTree(object: THREE.Object3D): void {
  object.traverse((child) => {
    if (child instanceof THREE.Mesh) child.geometry.dispose();
    if (child instanceof THREE.Sprite) {
      child.material.map?.dispose();
      child.material.dispose();
    }
  });
  object.removeFromParent();
}
