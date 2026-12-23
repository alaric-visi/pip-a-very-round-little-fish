/**
 * Light / dark theme. The page's CSS decides which mode is active (see the
 * `--mode` and `--fog` custom properties in style.css); the scene reads those
 * tokens and blends smoothly between the two palettes below.
 */
import * as THREE from 'three';
import { damp, lerp } from './core/math';

const PALETTE = {
  light: {
    sky: '#c8f5ff', ground: '#e6cc98', hemiI: 0.72, key: '#fff0cf', keyI: 0.85, rim: '#a9f2ff', rimI: 0.45,
    sand: '#e9d3a0', sandDark: '#c9ab72', caustic: '#fffbea', causticI: 0.72, ray: '#ffffff', rayI: 1,
    snow: '#ffffff', snowI: 0.34, twinkle: 0, glow: 0, bubble: '#ffffff', small: '#3f86b3', reefFish: '#f08a3c',
    reflectI: 0.5,
  },
  dark: {
    sky: '#5277b3', ground: '#0f1a30', hemiI: 0.85, key: '#a9c7ff', keyI: 0.62, rim: '#62f1ff', rimI: 0.9,
    sand: '#2f3f62', sandDark: '#1b2644', caustic: '#8ec6ff', causticI: 0.6, ray: '#7bafff', rayI: 0.5,
    snow: '#7ef9ff', snowI: 1, twinkle: 1, glow: 0.9, bubble: '#d4ecff', small: '#2a4f78', reefFish: '#8a5a5e',
    reflectI: 0.3,
  },
} as const;

type Entry = typeof PALETTE.light;
type Key = keyof Entry;
export type ColorKey = { [K in Key]: Entry[K] extends string ? K : never }[Key];
export type NumberKey = Exclude<Key, ColorKey>;
type Mode = keyof typeof PALETTE;

const MODES: readonly Mode[] = ['light', 'dark'];
const COLOR_KEYS = (Object.keys(PALETTE.light) as Key[]).filter(
  (k): k is ColorKey => typeof PALETTE.light[k] === 'string',
);

export interface Theme {
  /** 0 = light, 1 = dark; eases toward the active mode. */
  readonly m: number;
  /** Fog colour, easing toward the CSS `--fog` token. */
  readonly fog: THREE.Color;
  /** Read `--mode` and `--fog` from CSS. The first call snaps straight to them. */
  read(): void;
  /** Re-read whenever the OS scheme or the page's data-theme/class/style changes. */
  watch(): void;
  /** Ease toward the active mode. */
  update(dt: number): void;
  /** Write the blended palette colour into `target` and return it. */
  color(target: THREE.Color, key: ColorKey): THREE.Color;
  /** The blended palette number. */
  number(key: NumberKey): number;
}

export function createTheme(): Theme {
  const colors = {} as Record<Mode, Record<ColorKey, THREE.Color>>;
  for (const mode of MODES) {
    colors[mode] = {} as Record<ColorKey, THREE.Color>;
    for (const k of COLOR_KEYS) colors[mode][k] = new THREE.Color(PALETTE[mode][k]);
  }

  let m = 0, target = 0, ready = false;
  const fog = new THREE.Color('#55b8cf');
  const fogTarget = new THREE.Color('#55b8cf');

  function read(): void {
    const cs = getComputedStyle(document.documentElement);
    target = (parseFloat(cs.getPropertyValue('--mode')) || 0) > 0.5 ? 1 : 0;
    const f = cs.getPropertyValue('--fog').trim();
    if (f) fogTarget.set(f);
    if (!ready) {
      m = target;
      fog.copy(fogTarget);
      ready = true;
    }
  }

  function watch(): void {
    window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener('change', read);
    new MutationObserver(read).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'class', 'style'],
    });
  }

  function update(dt: number): void {
    m = damp(m, target, 5, dt);
    fog.lerp(fogTarget, 1 - Math.exp(-5 * dt));
  }

  return {
    get m() {
      return m;
    },
    fog,
    read,
    watch,
    update,
    color: (out, key) => out.copy(colors.light[key]).lerp(colors.dark[key], m),
    number: (key) => lerp(PALETTE.light[key], PALETTE.dark[key], m),
  };
}
