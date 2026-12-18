/** Pointer, touch, button and keyboard input. */
import * as THREE from 'three';

export interface Pointer {
  /** Last pointer position in normalised device coordinates. */
  ndc: THREE.Vector2;
  /** Whether the pointer is over the canvas. */
  inside: boolean;
  /** Seconds of "attention" left since the pointer last moved. */
  active: number;
  /** Smoothed ndc, used for camera parallax. */
  sx: number;
  sy: number;
}

export const createPointer = (): Pointer => ({ ndc: new THREE.Vector2(), inside: false, active: 0, sx: 0, sy: 0 });

/** Taps longer or further than this count as drags and are ignored. */
const TAP_MAX_MOVE_PX = 12;
const TAP_MAX_MS = 700;

export interface InputOptions {
  canvas: HTMLCanvasElement;
  camera: THREE.Camera;
  pointer: Pointer;
  hint: HTMLElement;
  puffButton: HTMLButtonElement;
  feedButton: HTMLButtonElement;
  /** Does this ray hit Pip? */
  hitsPip(ray: THREE.Ray): boolean;
  puff(): void;
  /** Drop food where the water was tapped. */
  dropFood(at: THREE.Vector3): void;
  /** Drop food somewhere above Pip. */
  feed(): void;
}

export function bindInput(o: InputOptions): void {
  const { canvas, camera, pointer, hint } = o;
  const raycaster = new THREE.Raycaster();
  const foodPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  const hit = new THREE.Vector3();

  const coarse = window.matchMedia?.('(pointer: coarse)').matches;
  hint.textContent = coarse
    ? 'Tap Pip to puff up, or tap the water to drop food.'
    : 'Click Pip to puff up, or click the water to drop food.';
  let hintGone = false;
  const dismissHint = (): void => {
    if (!hintGone) {
      hintGone = true;
      hint.classList.add('gone');
    }
  };

  function setNDC(e: PointerEvent): void {
    const r = canvas.getBoundingClientRect();
    pointer.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  }
  function overPip(): boolean {
    raycaster.setFromCamera(pointer.ndc, camera);
    return o.hitsPip(raycaster.ray);
  }

  let down: { x: number; y: number; t: number } | null = null;
  canvas.addEventListener('pointermove', (e) => {
    setNDC(e);
    pointer.inside = true;
    pointer.active = 2.5;
    if (e.pointerType === 'mouse') canvas.style.cursor = overPip() ? 'pointer' : 'default';
  });
  canvas.addEventListener('pointerleave', () => {
    pointer.inside = false;
  });
  canvas.addEventListener('pointerdown', (e) => {
    setNDC(e);
    pointer.inside = true;
    pointer.active = 2.5;
    down = { x: e.clientX, y: e.clientY, t: performance.now() };
  });
  canvas.addEventListener('pointerup', (e) => {
    if (!down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y), held = performance.now() - down.t;
    down = null;
    if (moved > TAP_MAX_MOVE_PX || held > TAP_MAX_MS) return;
    setNDC(e);
    dismissHint();
    if (overPip()) {
      o.puff();
      return;
    }
    raycaster.setFromCamera(pointer.ndc, camera);
    if (raycaster.ray.intersectPlane(foodPlane, hit)) o.dropFood(hit);
  });
  canvas.addEventListener('pointercancel', () => {
    down = null;
  });

  o.puffButton.addEventListener('click', () => {
    dismissHint();
    o.puff();
  });
  o.feedButton.addEventListener('click', () => {
    dismissHint();
    o.feed();
  });
  window.addEventListener('keydown', (e) => {
    const tag = e.target instanceof HTMLElement ? e.target.tagName : '';
    if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (e.key === ' ' || e.key === 'p' || e.key === 'P') {
      e.preventDefault();
      dismissHint();
      o.puff();
    } else if (e.key === 'f' || e.key === 'F') {
      o.feedButton.click();
    }
  });
}
