import * as THREE from 'three';
import type { Box } from '../../shared/world.ts';

/*
 * Baked ambient occlusion: corners, edges and the floor under furniture get darker.
 * Every face of a map box is split into a grid, and each grid point looks around
 * for solid boxes. This happens once when an arena is built.
 */

const CELL = 2;
const STEP = 0.4;
const STRENGTH = 0.42;

export type Solid = (x: number, y: number, z: number) => boolean;

/** Fast "is this point inside any box" lookup. */
export function solidLookup(boxes: readonly Box[]): Solid {
  const cells = new Map<number, Box[]>();
  const key = (x: number, z: number) => (x + 512) * 1024 + (z + 512);
  for (const box of boxes) {
    for (let x = Math.floor(box.x0 / CELL); x <= Math.floor(box.x1 / CELL); x++) {
      for (let z = Math.floor(box.z0 / CELL); z <= Math.floor(box.z1 / CELL); z++) {
        let list = cells.get(key(x, z));
        if (!list) cells.set(key(x, z), (list = []));
        list.push(box);
      }
    }
  }
  return (x, y, z) => cells.get(key(Math.floor(x / CELL), Math.floor(z / CELL)))
    ?.some((b) => x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1 && z > b.z0 && z < b.z1) ?? false;
}

/** Directions around the normal, as [along normal, along tangent 1, along tangent 2]. */
const RAYS: [number, number, number][] = [[1, 0, 0]];
for (let i = 0; i < 8; i++) {
  const angle = (i / 8) * Math.PI * 2;
  RAYS.push([0.5, Math.cos(angle) * 0.866, Math.sin(angle) * 0.866]);
}
const REACH = [0.18, 0.55];

function occlusion(solid: Solid, point: number[], axis: number, sign: number): number {
  const u = (axis + 1) % 3;
  const v = (axis + 2) % 3;
  const p = [0, 0, 0];
  let hits = 0;
  for (const reach of REACH) {
    for (const [n, a, b] of RAYS) {
      p[axis] = point[axis]! + sign * (0.02 + n * reach);
      p[u] = point[u]! + a * reach;
      p[v] = point[v]! + b * reach;
      if (solid(p[0]!, p[1]!, p[2]!)) hits++;
    }
  }
  // Half of the directions blocked already looks like a tight corner.
  return Math.min(1, (hits / (RAYS.length * REACH.length)) * 2);
}

/**
 * A box as a vertex-coloured grid. `tile` is the size of one texture repetition;
 * texture coordinates follow the world, so patterns run across neighbouring boxes.
 */
export function shadedBox(box: Box, solid: Solid, tile: number, bevel = 0): THREE.BufferGeometry {
  const min = [box.x0, box.y0, box.z0];
  const max = [box.x1, box.y1, box.z1];
  const radius = Math.min(bevel, ...max.map((v, a) => (v - min[a]!) * 0.4));
  /** Grid lines along one axis, with an extra line where each bevel starts. */
  const lines = (axis: number): number[] => {
    const from = min[axis]! + radius;
    const to = max[axis]! - radius;
    const count = Math.max(1, Math.ceil((to - from) / STEP));
    const inner = Array.from({ length: count + 1 }, (_, i) => from + ((to - from) * i) / count);
    return radius > 0 ? [min[axis]!, ...inner, max[axis]!] : inner;
  };
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  for (let axis = 0; axis < 3; axis++) {
    const u = (axis + 1) % 3;
    const v = (axis + 2) % 3;
    const us = lines(u);
    const vs = lines(v);
    const nu = us.length - 1;
    const nv = vs.length - 1;
    for (const sign of [-1, 1]) {
      // The underside of whatever stands on the ground floor is never seen.
      if (axis === 1 && sign < 0 && box.y0 <= 0) continue;
      const first = positions.length / 3;
      for (let j = 0; j <= nv; j++) {
        for (let i = 0; i <= nu; i++) {
          const point = [0, 0, 0];
          point[axis] = sign < 0 ? min[axis]! : max[axis]!;
          point[u] = us[i]!;
          point[v] = vs[j]!;
          if (radius > 0) {
            // Pull edges and corners onto a rounded surface.
            const core = point.map((p, a) => Math.min(max[a]! - radius, Math.max(min[a]! + radius, p)));
            const out = point.map((p, a) => p - core[a]!);
            const length = Math.hypot(...out) || 1;
            positions.push(...core.map((c, a) => c + (out[a]! / length) * radius));
          } else positions.push(...point);
          normals.push(axis === 0 ? sign : 0, axis === 1 ? sign : 0, axis === 2 ? sign : 0);
          // Walls run the pattern horizontally, floors follow X and Z.
          uvs.push((axis === 0 ? point[2]! : point[0]!) / tile, (axis === 1 ? point[2]! : point[1]!) / tile);
          const light = 1 - STRENGTH * occlusion(solid, point, axis, sign);
          colors.push(light, light, light);
        }
      }
      for (let j = 0; j < nv; j++) {
        for (let i = 0; i < nu; i++) {
          const a = first + j * (nu + 1) + i;
          const b = a + 1;
          const c = a + nu + 1;
          const d = c + 1;
          if (sign > 0) indices.push(a, b, d, a, d, c);
          else indices.push(a, d, b, a, c, d);
        }
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  return geometry;
}
