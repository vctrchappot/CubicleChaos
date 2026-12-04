import type { Swing } from './maps/types.ts';
import type { V3 } from './math.ts';

/*
 * The load of the crane. Its position depends on nothing but the time, so server
 * and clients agree on it without sending anything.
 */

export interface SwingState {
  /** Centre of the load. */
  pos: V3;
  vel: V3;
  /** Angle of the rope from vertical, positive towards +Z. */
  angle: number;
}

export function swingAt(swing: Swing, time: number): SwingState {
  const w = (Math.PI * 2) / swing.period;
  const angle = swing.amplitude * Math.sin(w * time);
  const rate = swing.amplitude * w * Math.cos(w * time);
  return {
    pos: { x: swing.x, y: swing.y - Math.cos(angle) * swing.length, z: swing.z + Math.sin(angle) * swing.length },
    vel: { x: 0, y: Math.sin(angle) * swing.length * rate, z: Math.cos(angle) * swing.length * rate },
    angle,
  };
}
