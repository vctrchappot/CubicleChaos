import * as THREE from 'three';
import { makeRandom } from '../../shared/math.ts';
import type { Material } from '../../shared/maps/types.ts';

/*
 * Floor, wall and ceiling patterns, drawn at runtime so no image assets are needed.
 * They are close to white and only modulate the colour of the material.
 */

interface Surface {
  /** Edge length of one repetition in metres. */
  size: number;
  draw: (c: CanvasRenderingContext2D, n: number, random: () => number) => void;
}

const shade = (value: number): string => `rgb(${value},${value},${value})`;

function speckle(c: CanvasRenderingContext2D, n: number, random: () => number, count: number, strength: number): void {
  for (let i = 0; i < count; i++) {
    c.fillStyle = `rgba(${random() < 0.5 ? '0,0,0' : '255,255,255'},${random() * strength})`;
    c.fillRect(Math.floor(random() * n), Math.floor(random() * n), 2, 2);
  }
}

/** Square tiles with thin joints and a hint of variation between them. */
const tiles = (per: number, joint: number, vary: number, grain: number): Surface['draw'] => (c, n, random) => {
  const step = n / per;
  for (let x = 0; x < per; x++) {
    for (let y = 0; y < per; y++) {
      c.fillStyle = shade(Math.round(250 - random() * vary));
      c.fillRect(x * step, y * step, step, step);
      c.fillStyle = shade(joint);
      c.fillRect(x * step, y * step, step, 2);
      c.fillRect(x * step, y * step, 2, step);
    }
  }
  speckle(c, n, random, grain, 0.07);
};

const planks: Surface['draw'] = (c, n, random) => {
  const rows = 8;
  const height = n / rows;
  for (let row = 0; row < rows; row++) {
    const offset = random() * n;
    for (let part = 0; part < 2; part++) {
      c.fillStyle = shade(Math.round(252 - random() * 30));
      const x = (offset + (part * n) / 2) % n;
      c.fillRect(x, row * height, n / 2, height);
      // The plank that leaves on the right comes back on the left.
      c.fillRect(x - n, row * height, n / 2, height);
      c.fillStyle = shade(190);
      c.fillRect(x, row * height, 2, height);
    }
    c.fillStyle = shade(200);
    c.fillRect(0, row * height, n, 1.5);
  }
  speckle(c, n, random, 900, 0.06);
};

const SURFACES: Partial<Record<Material, Surface>> = {
  floor: { size: 2.4, draw: tiles(2, 214, 7, 500) },
  carpet: { size: 1.2, draw: tiles(2, 236, 10, 5000) },
  terrace: { size: 1.8, draw: tiles(3, 188, 22, 1200) },
  court: { size: 2.4, draw: planks },
  wood: { size: 1.6, draw: planks },
  ceiling: { size: 2.4, draw: tiles(2, 205, 2, 1500) },
  wall: { size: 3, draw: (c, n, random) => { c.fillStyle = '#fff'; c.fillRect(0, 0, n, n); speckle(c, n, random, 1400, 0.035); } },
};

export function surface(material: Material): { texture: THREE.CanvasTexture; size: number } | null {
  const found = SURFACES[material];
  if (!found) return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  found.draw(canvas.getContext('2d')!, 256, makeRandom(4));
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  // Keeps the joints sharp when looking along the floor.
  texture.anisotropy = 8;
  return { texture, size: found.size };
}
