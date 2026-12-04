import type { V3 } from './math.ts';

/** Axis-aligned box. All static level geometry is built from these. */
export interface Box {
  x0: number;
  y0: number;
  z0: number;
  x1: number;
  y1: number;
  z1: number;
  /** Set for breakable glass panes. */
  glass?: number;
  /** A pane that never shatters: hull windows and airlock doors. */
  armored?: boolean;
}

export interface RayHit {
  t: number;
  normal: V3;
  box: Box;
}

const EPS = 1e-5;

/**
 * Static collision world shared by server and client, so that movement
 * prediction and authoritative simulation resolve collisions identically.
 */
export class CollisionWorld {
  readonly boxes: Box[];
  readonly broken = new Set<number>();

  constructor(boxes: Box[]) {
    this.boxes = boxes;
  }

  isSolid(box: Box): boolean {
    return box.glass === undefined || !this.broken.has(box.glass);
  }

  overlaps(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, out: Box[] = []): Box[] {
    out.length = 0;
    for (const b of this.boxes) {
      if (
        x0 < b.x1 - EPS && x1 > b.x0 + EPS &&
        y0 < b.y1 - EPS && y1 > b.y0 + EPS &&
        z0 < b.z1 - EPS && z1 > b.z0 + EPS &&
        this.isSolid(b)
      ) out.push(b);
    }
    return out;
  }

  isFree(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): boolean {
    for (const b of this.boxes) {
      if (
        x0 < b.x1 - EPS && x1 > b.x0 + EPS &&
        y0 < b.y1 - EPS && y1 > b.y0 + EPS &&
        z0 < b.z1 - EPS && z1 > b.z0 + EPS &&
        this.isSolid(b)
      ) return false;
    }
    return true;
  }

  /** `dir` must be normalised. */
  raycast(origin: V3, dir: V3, maxDist: number, ignoreGlass = false): RayHit | null {
    let best: RayHit | null = null;
    const o = [origin.x, origin.y, origin.z];
    const d = [dir.x, dir.y, dir.z];
    for (const b of this.boxes) {
      if (!this.isSolid(b) || (ignoreGlass && b.glass !== undefined)) continue;
      const min = [b.x0, b.y0, b.z0];
      const max = [b.x1, b.y1, b.z1];
      let tMin = 0;
      let tMax = best ? best.t : maxDist;
      let axis = -1;
      let sign = 0;
      let miss = false;
      for (let i = 0; i < 3; i++) {
        if (Math.abs(d[i]!) < 1e-8) {
          if (o[i]! < min[i]! || o[i]! > max[i]!) { miss = true; break; }
          continue;
        }
        let t0 = (min[i]! - o[i]!) / d[i]!;
        let t1 = (max[i]! - o[i]!) / d[i]!;
        let s = -1;
        if (t0 > t1) { const tmp = t0; t0 = t1; t1 = tmp; s = 1; }
        if (t0 > tMin) { tMin = t0; axis = i; sign = s; }
        if (t1 < tMax) tMax = t1;
        if (tMin > tMax) { miss = true; break; }
      }
      if (miss) continue;
      const normal = { x: 0, y: 0, z: 0 };
      if (axis === 0) normal.x = sign;
      else if (axis === 1) normal.y = sign;
      else if (axis === 2) normal.z = sign;
      else { normal.x = -dir.x; normal.y = -dir.y; normal.z = -dir.z; }
      if (!best || tMin < best.t) best = { t: tMin, normal, box: b };
    }
    return best;
  }
}
