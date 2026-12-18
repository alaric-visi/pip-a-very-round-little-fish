/**
 * Seeded Park–Miller generator.
 *
 * Everything scattered at start-up (rock angles, kelp phases, light rays,
 * plankton, Pip's freckles and spots, spike lengths...) draws from this one
 * stream, so the aquarium looks the same on every load. That only holds while
 * things are built in the same order: see `createAquarium` in aquarium.ts.
 */
let seed = 4021;

/** Uniform number in (0, 1). */
export const rand = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;

/** Uniform number between `a` and `b`. */
export const rr = (a: number, b: number): number => a + (b - a) * rand();
