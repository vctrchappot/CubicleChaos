import * as THREE from 'three';
import { painted } from './build.ts';

/*
 * Meshes imported from the asset packs by tools/import-assets.mjs. The file holds
 * a JSON header followed by quantised positions and one colour per vertex.
 */

interface Entry {
  offset: number;
  /** Number of vertices; every three form a triangle. */
  count: number;
  min: [number, number, number];
  size: [number, number, number];
}

const geometries = new Map<string, THREE.BufferGeometry>();
/** Vertex ranges of a geometry that take the player's colour. */
const tintable = new Map<string, number[]>();

function decode(name: string, data: ArrayBuffer, base: number, entry: Entry): THREE.BufferGeometry {
  const quantised = new Uint16Array(data, base + entry.offset, entry.count * 3);
  const bytes = new Uint8Array(data, base + entry.offset + quantised.byteLength, entry.count * 3);
  const positions = new Float32Array(entry.count * 3);
  const colors = new Float32Array(entry.count * 3);
  const color = new THREE.Color();
  for (let i = 0; i < positions.length; i++) {
    positions[i] = entry.min[i % 3]! + (quantised[i]! / 65535) * entry.size[i % 3]!;
  }
  const tint: number[] = [];
  for (let i = 0; i < colors.length; i += 3) {
    // Marker colour written by the importer.
    if (bytes[i] === 255 && bytes[i + 1] === 0 && bytes[i + 2] === 254) tint.push(i / 3);
    color.setRGB(bytes[i]! / 255, bytes[i + 1]! / 255, bytes[i + 2]! / 255, THREE.SRGBColorSpace);
    colors.set([color.r, color.g, color.b], i);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  if (tint.length) tintable.set(name, tint);
  return geometry;
}

/** Must have finished before any model is built. */
export async function loadModels(url = 'models.bin'): Promise<void> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Modelle konnten nicht geladen werden (${response.status}).`);
  const data = await response.arrayBuffer();
  const headerLength = new DataView(data).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, headerLength))) as { models: Record<string, Entry> };
  for (const [name, entry] of Object.entries(header.models)) geometries.set(name, decode(name, data, 4 + headerLength, entry));
}

/** A private copy of an imported geometry, safe to transform or dispose. */
export function modelGeometry(name: string): THREE.BufferGeometry {
  const geometry = geometries.get(name);
  if (!geometry) throw new Error(`unknown model: ${name}`);
  return geometry.clone();
}

/** Like modelGeometry, with the marked areas painted in the given colour. */
export function tintedGeometry(name: string, tint: string): THREE.BufferGeometry {
  const geometry = modelGeometry(name);
  const colors = geometry.getAttribute('color');
  const color = new THREE.Color(tint);
  for (const i of tintable.get(name) ?? []) colors.setXYZ(i, color.r, color.g, color.b);
  return geometry;
}

/** Front-most point of a model that points towards -Z, e.g. a barrel's mouth. */
export function frontPoint(geometry: THREE.BufferGeometry): THREE.Vector3 {
  const position = geometry.getAttribute('position');
  geometry.computeBoundingBox();
  const front = geometry.boundingBox!.min.z;
  const sum = new THREE.Vector3();
  const point = new THREE.Vector3();
  let count = 0;
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i);
    if (point.z > front + 0.015) continue;
    sum.add(point);
    count++;
  }
  return sum.divideScalar(count).setZ(front);
}

export function model(name: string, x = 0, y = 0, z = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(modelGeometry(name), painted);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
