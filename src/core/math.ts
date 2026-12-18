/** Small numeric helpers shared by the whole scene. */

export const TAU = Math.PI * 2;

export const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Exponential approach of `a` toward `b` at rate `k`; the same at any frame rate. */
export const damp = (a: number, b: number, k: number, dt: number): number =>
  lerp(a, b, 1 - Math.exp(-k * dt));

export const smoothstep = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Wrap an angle into the range -π..π. */
export const wrapAngle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** Like `damp`, but takes the short way round the circle. */
export const dampAngle = (a: number, b: number, k: number, dt: number): number =>
  a + wrapAngle(b - a) * (1 - Math.exp(-k * dt));
