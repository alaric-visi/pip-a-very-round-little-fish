/** Ambient motion scale: halved for people who ask their OS for reduced motion. */
export const MOTION = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 0.5 : 1;
