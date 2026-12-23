/**
 * Keeps the aquarium smooth and its memory use in check.
 *
 * The canvas is the biggest user of graphics memory, so its pixel count is
 * capped whatever the screen size. If frames still run slow, quality steps
 * down until they don't. Add `?quality=high` or `?quality=low` to the address
 * to pin either end.
 */
interface Level {
  /** Most pixels the canvas may have. */
  pixels: number;
  shadows: boolean;
}

const LEVELS: readonly Level[] = [
  { pixels: 5.0e6, shadows: true },
  { pixels: 3.2e6, shadows: true },
  { pixels: 2.0e6, shadows: true },
  { pixels: 1.2e6, shadows: false },
];

const MAX_PIXEL_RATIO = 2;
/** Step down when frames average slower than this (about 48 fps). */
const SLOW_MS = 21;
/** Frames averaged before each decision. */
const WINDOW = 90;
/** Skip the first frames, while shaders are still compiling. */
const WARM_UP = 60;
/** Longer gaps are a hidden tab, not a slow frame. */
const GAP_MS = 250;
/** A step must cut frame time by this much to be worth keeping. */
const WORTHWHILE = 0.93;

export interface Quality {
  readonly shadows: boolean;
  /** Device pixels per CSS pixel for a stage of this CSS size. */
  pixelRatio(width: number, height: number): number;
  /** Feed in the time since the last frame. Returns true when the level changed. */
  sample(frameMs: number): boolean;
}

export function createQuality(search = window.location.search): Quality {
  const pinned = new URLSearchParams(search).get('quality');
  let level = pinned === 'low' ? LEVELS.length - 1 : 0;
  let settled = pinned === 'low' || pinned === 'high';
  let skip = WARM_UP, frames = 0, total = 0;
  /** Average before the last step down, to check that it helped. */
  let before = Infinity;

  function moveTo(next: number): true {
    level = next;
    skip = WARM_UP;
    return true;
  }

  function sample(frameMs: number): boolean {
    if (settled || frameMs > GAP_MS) return false;
    if (skip > 0) {
      skip--;
      return false;
    }
    total += frameMs;
    if (++frames < WINDOW) return false;
    const average = total / frames;
    frames = total = 0;

    if (average > before * WORTHWHILE) {
      // Fewer pixels made no difference: something else sets the pace (a
      // 30 fps power-saving mode, say), so give the detail back and stop.
      settled = true;
      return moveTo(level - 1);
    }
    before = Infinity;
    if (average <= SLOW_MS || level === LEVELS.length - 1) return false;
    before = average;
    return moveTo(level + 1);
  }

  return {
    get shadows() {
      return LEVELS[level].shadows;
    },
    pixelRatio: (w, h) =>
      Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO, Math.sqrt(LEVELS[level].pixels / (w * h))),
    sample,
  };
}
