/**
 * Seeded Park–Miller generators.
 *
 * Each part of the scene scatters itself from its own seeded stream, so the
 * aquarium looks the same on every load and changing one part never reshuffles
 * another. The exported `rand` / `rr` stream is for behaviour while running.
 */
export interface Random {
  /** Uniform number in (0, 1). */
  rand(): number;
  /** Uniform number between `a` and `b`. */
  rr(a: number, b: number): number;
}

export function createRandom(seed: number): Random {
  let state = seed;
  const rand = (): number => (state = (state * 16807) % 2147483647) / 2147483647;
  return { rand, rr: (a, b) => a + (b - a) * rand() };
}

export const { rand, rr } = createRandom(4021);
