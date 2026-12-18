import '@fontsource/fredoka/latin-400.css';
import '@fontsource/fredoka/latin-500.css';
import '@fontsource/fredoka/latin-600.css';
import './style.css';

import * as THREE from 'three';
import { createAquarium } from './aquarium';
import { bindInput } from './input';
import { useLegacyColor } from './render/legacy';

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id} in index.html`);
  return el as T;
}

function main(): void {
  const stage = byId<HTMLDivElement>('stage');
  const hint = byId<HTMLParagraphElement>('hint');
  const puffButton = byId<HTMLButtonElement>('puffBtn');
  const feedButton = byId<HTMLButtonElement>('feedBtn');

  function fail(msg: string): void {
    const d = document.createElement('div');
    d.className = 'fallback';
    d.textContent = msg;
    stage.appendChild(d);
    const bar = document.querySelector<HTMLElement>('.bar');
    if (bar) bar.style.display = 'none';
  }

  useLegacyColor(); // before any THREE.Color is made

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch {
    fail('This little aquarium needs WebGL, which isn’t available in this browser.');
    return;
  }
  useLegacyColor(renderer);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);
  const canvas = renderer.domElement;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Pip, a cartoon pufferfish, swimming above a sandy seabed');
  stage.insertBefore(canvas, stage.firstChild);

  const aquarium = createAquarium(stage, renderer);
  new ResizeObserver(() => aquarium.layout()).observe(stage);

  bindInput({
    canvas,
    camera: aquarium.camera,
    pointer: aquarium.pointer,
    hint,
    puffButton,
    feedButton,
    hitsPip: (ray) => aquarium.pip.model.hitTest(ray),
    puff: () => aquarium.pip.puff(),
    dropFood: (at) => aquarium.food.drop(at),
    feed: () => aquarium.feedNearPip(),
  });

  // The first frame has dt = 0; long gaps (a hidden tab) are capped at 1/20 s.
  let last: number | null = null;
  renderer.setAnimationLoop((now) => {
    const dt = last === null ? 0 : Math.min((now - last) / 1000, 1 / 20);
    last = now;
    aquarium.update(dt);
    aquarium.render();
  });
}

main();
