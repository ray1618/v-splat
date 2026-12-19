// Pure camera-animatie logica (zonder PlayCanvas) — unit-testbaar.
// "Terug naar startpositie" tweened de camera in `duration` seconden
// met ease-in-out (smoothstep: slow in / slow out).

export type Vec3Tuple = [number, number, number];

export interface CameraPose {
  position: Vec3Tuple;
  target: Vec3Tuple;
}

export interface CameraAnimation {
  from: CameraPose;
  to: CameraPose;
  duration: number;
  elapsed: number;
}

export const DEFAULT_CAMERA_ANIM_DURATION = 2;

/** Smoothstep ease-in-out: 0→0, 1→1, 0.5→0.5, symmetrisch (slow in / slow out). */
export function easeInOut(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerp3(a: Vec3Tuple, b: Vec3Tuple, t: number): Vec3Tuple {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

export function startCameraAnimation(
  from: CameraPose,
  to: CameraPose,
  duration: number = DEFAULT_CAMERA_ANIM_DURATION,
): CameraAnimation {
  return { from, to, duration: Math.max(0.001, duration), elapsed: 0 };
}

export interface CameraAnimSample {
  pose: CameraPose;
  done: boolean;
}

/**
 * Verwerk één frame (dt seconden). Geeft de tussenpose terug;
 * `done` is true zodra de animatie af is (caller snapt dan naar het eind).
 */
export function sampleCameraAnimation(
  anim: CameraAnimation,
  dt: number,
): CameraAnimSample {
  anim.elapsed += Math.max(0, dt);
  const t = Math.min(1, anim.elapsed / anim.duration);
  const e = easeInOut(t);
  return {
    pose: {
      position: lerp3(anim.from.position, anim.to.position, e),
      target: lerp3(anim.from.target, anim.to.target, e),
    },
    done: t >= 1,
  };
}
