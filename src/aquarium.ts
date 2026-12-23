/** Builds the whole scene and advances it one frame at a time. */
import * as THREE from 'three';
import { clamp, damp, lerp } from './core/math';
import { MOTION } from './core/motion';
import { rr } from './core/random';
import { createPointer, type Pointer } from './input';
import { createPip, type Pip } from './pip/pip';
import { createCaustics } from './render/caustics';
import { LEGACY_LIGHT_SCALE } from './render/legacy';
import { createQuality } from './render/quality';
import { createReflections } from './render/reflections';
import { bakeRock, bakeSand } from './render/surfaces';
import { SUN, createWater } from './render/water';
import { createTheme, type Theme } from './theme';
import { createView, frameView } from './view';
import { createBubbles } from './world/bubbles';
import { createFood, type Food } from './world/food';
import { createPebbles } from './world/pebbles';
import { createPlankton } from './world/plankton';
import { createPlants } from './world/plants';
import { createReef } from './world/reef';
import { createRocks } from './world/rocks';
import { createSchool } from './world/school';
import { createSeabed } from './world/seabed';
import { createSoftCorals } from './world/softCorals';
import { createSunlight } from './world/sunlight';
import { createVents } from './world/vents';

export interface Aquarium {
  readonly camera: THREE.PerspectiveCamera;
  readonly pointer: Pointer;
  readonly pip: Pip;
  readonly food: Food;
  /** Match the renderer and camera to the stage's current size. */
  layout(): void;
  /** Drop food somewhere above Pip. */
  feedNearPip(): void;
  /** Draw a frame, `elapsed` seconds after the last one. */
  frame(elapsed: number): void;
}

/** Longest step the simulation takes, so a hidden tab doesn't cause a jump. */
const MAX_STEP = 1 / 20;

/** A part of the scene that follows the light / dark theme. */
interface Themed {
  applyTheme(theme: Theme, t: number): void;
}

/** Sun, sky and rim light. Colours and strengths come from the theme. */
function createLights(scene: THREE.Scene) {
  const hemi = new THREE.HemisphereLight();
  const key = new THREE.DirectionalLight();
  key.target.position.set(0, -2, -3.5);
  key.position.copy(SUN).multiplyScalar(20).add(key.target.position);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.bias = -0.0006;
  key.shadow.normalBias = 0.035;
  key.shadow.radius = 2.5;
  Object.assign(key.shadow.camera, { left: -10.5, right: 10.5, top: 8, bottom: -7, near: 8, far: 34 });
  const rim = new THREE.DirectionalLight();
  rim.position.set(5, 2.5, -6);
  scene.add(hemi, key, key.target, rim);

  return {
    key,
    applyTheme(theme: Theme): void {
      theme.color(hemi.color, 'sky');
      theme.color(hemi.groundColor, 'ground');
      theme.color(key.color, 'key');
      theme.color(rim.color, 'rim');
      hemi.intensity = theme.number('hemiI') * LEGACY_LIGHT_SCALE;
      key.intensity = theme.number('keyI') * LEGACY_LIGHT_SCALE;
      rim.intensity = theme.number('rimI') * LEGACY_LIGHT_SCALE;
    },
  };
}

export function createAquarium(stage: HTMLElement, renderer: THREE.WebGLRenderer): Aquarium {
  const scene = new THREE.Scene();
  const fog = new THREE.Fog(0x55b8cf, 9, 34);
  scene.fog = fog;
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 120);
  const view = createView(camera);
  const quality = createQuality();
  const anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 8);

  const caustics = createCaustics(renderer);
  const water = createWater(caustics.texture);
  const lights = createLights(scene);
  const stone = bakeRock(anisotropy);
  const rocks = createRocks(scene, water, stone);
  const seabed = createSeabed(scene, water, bakeSand(anisotropy), rocks.footprints);
  createReef(scene, water, stone, rocks);
  createSoftCorals(scene, water, rocks);
  createPebbles(scene, water);
  createPlants(scene, water, rocks);
  const sunlight = createSunlight(scene, water);
  const plankton = createPlankton(scene, water);
  const school = createSchool(scene, water);
  const bubbles = createBubbles(scene, water);
  const vents = createVents(bubbles);
  const food = createFood(scene, bubbles, view);
  const pointer = createPointer();

  function layout(): void {
    const w = Math.max(1, stage.clientWidth), h = Math.max(1, stage.clientHeight);
    lights.key.castShadow = quality.shadows;
    renderer.setDrawingBufferSize(w, h, quality.pixelRatio(w, h));
    frameView(view, camera, w / h);
    fog.near = view.camDist + 1.5;
    fog.far = view.camDist + 27;
    seabed.layout(view);
    water.uniforms.uPixelsPerUnit.value = renderer.domElement.height / (2 * view.tanHalf);
  }
  layout(); // Pip's starting spot depends on the framing

  const pip = createPip({
    scene, camera, view, pointer, food, bubbles, water, anisotropy,
    reflections: createReflections(renderer),
  });

  const theme = createTheme();
  const themed: readonly Themed[] = [lights, water, seabed, sunlight, plankton, bubbles, school, pip.model];
  theme.read();
  theme.watch();

  let time = 0;

  /** Gentle parallax toward the pointer. */
  function moveCamera(dt: number): void {
    pointer.active = Math.max(0, pointer.active - dt);
    pointer.sx = damp(pointer.sx, pointer.inside ? pointer.ndc.x : 0, 1.8, dt);
    pointer.sy = damp(pointer.sy, pointer.inside ? pointer.ndc.y : 0, 1.8, dt);
    camera.position.set(pointer.sx * 0.5 * MOTION, 0.55 + pointer.sy * 0.28 * MOTION, view.camDist);
    camera.lookAt(view.camLook);
    camera.updateMatrixWorld();
  }

  function update(dt: number): void {
    time += dt;
    water.uniforms.uTime.value = time;
    theme.update(dt);
    fog.color.copy(theme.fog);
    for (const part of themed) part.applyTheme(theme, time);

    moveCamera(dt);
    pip.update(dt, time);
    food.update(dt, pip.mouth, !pip.puffed, pip.eat);
    // The cast shadow does most of the work; without it, the soft pool of shade has to.
    pip.shadow(seabed.shadow, lerp(1, 0.55, theme.m) * (quality.shadows ? 0.6 : 1.7));
    vents.update(dt);
    bubbles.update(dt);
    school.update(time);
  }

  function frame(elapsed: number): void {
    if (quality.sample(elapsed * 1000)) layout();
    update(Math.min(elapsed, MAX_STEP));
    caustics.render(time * MOTION);
    renderer.render(scene, camera);
  }

  function feedNearPip(): void {
    const p = pip.position;
    food.drop(new THREE.Vector3(
      p.x + rr(-1.4, 1.4),
      Math.min(view.top - 0.7, p.y + 1.8),
      clamp(p.z + rr(-0.2, 0.4), -0.5, 0.6),
    ));
  }

  return { camera, pointer, pip, food, layout, feedNearPip, frame };
}
