/** Builds the whole scene and advances it one frame at a time. */
import * as THREE from 'three';
import { clamp, damp, lerp } from './core/math';
import { MOTION } from './core/motion';
import { rr } from './core/random';
import { createPointer, type Pointer } from './input';
import { createPip, type Pip } from './pip/pip';
import { LEGACY_LIGHT_SCALE } from './render/legacy';
import { createTheme, type Theme } from './theme';
import { createView, frameView, type View } from './view';
import { createBubbles } from './world/bubbles';
import { createFood, type Food } from './world/food';
import { createKelp } from './world/kelp';
import { createPlankton } from './world/plankton';
import { createRocks } from './world/rocks';
import { createSchool } from './world/school';
import { createSeabed } from './world/seabed';
import { createSunRays } from './world/sunRays';
import { createVents } from './world/vents';

export interface Aquarium {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly view: View;
  readonly pointer: Pointer;
  readonly theme: Theme;
  readonly pip: Pip;
  readonly food: Food;
  /** Match the renderer and camera to the stage's current size. */
  layout(): void;
  /** Drop food somewhere above Pip. */
  feedNearPip(): void;
  /** Advance by `dt` seconds. */
  update(dt: number): void;
  render(): void;
}

export function createAquarium(stage: HTMLElement, renderer: THREE.WebGLRenderer): Aquarium {
  const scene = new THREE.Scene();
  const fog = new THREE.Fog(0x55b8cf, 9, 34);
  scene.fog = fog;
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 120);
  const view = createView(camera);

  // Intensities are re-set from the theme palette every frame.
  const hemi = new THREE.HemisphereLight(0xc8f5ff, 0xe6cc98, 0.72 * LEGACY_LIGHT_SCALE);
  const key = new THREE.DirectionalLight(0xfff0cf, 0.85 * LEGACY_LIGHT_SCALE);
  key.position.set(-3, 8, 6); // sun from the upper left, matching the light rays
  const rim = new THREE.DirectionalLight(0xa9f2ff, 0.5 * LEGACY_LIGHT_SCALE);
  rim.position.set(5, 2.5, -6);
  scene.add(hemi, key, rim);

  // Build order matters: these draw from the seeded random stream in turn
  // (see core/random.ts), so reordering them changes how the scene looks.
  const seabed = createSeabed();
  scene.add(seabed.mesh);
  createRocks(scene);
  const kelp = createKelp(scene);
  const rays = createSunRays(scene);
  const plankton = createPlankton(scene);
  const bubbles = createBubbles(scene);
  const vents = createVents(bubbles);
  const school = createSchool(scene);
  const food = createFood(scene, bubbles, view);
  const pointer = createPointer();

  function layout(): void {
    const w = Math.max(1, stage.clientWidth), h = Math.max(1, stage.clientHeight);
    renderer.setSize(w, h, false);
    frameView(view, camera, w / h);
    fog.near = view.camDist + 1.5;
    fog.far = view.camDist + 27;
    seabed.uniforms.uFade.value.set(view.camDist + 7, view.camDist + 32);
    seabed.uniforms.uDetail.value.set(view.camDist + 4, view.camDist + 19);
    const pixelsPerUnit = renderer.domElement.height / (2 * view.tanHalf);
    bubbles.uniforms.uScale.value = pixelsPerUnit;
    plankton.uniforms.uScale.value = pixelsPerUnit;
  }
  layout(); // Pip's starting spot depends on the framing

  const pip = createPip({
    scene, camera, view, pointer, food, bubbles,
    anisotropy: renderer.capabilities.getMaxAnisotropy(),
  });
  const theme = createTheme();
  const tint = new THREE.Color();

  function applyTheme(t: number): void {
    theme.color(hemi.color, 'sky');
    theme.color(hemi.groundColor, 'ground');
    hemi.intensity = theme.number('hemiI') * LEGACY_LIGHT_SCALE;
    theme.color(key.color, 'key');
    key.intensity = theme.number('keyI') * LEGACY_LIGHT_SCALE;
    theme.color(rim.color, 'rim');
    rim.intensity = theme.number('rimI') * LEGACY_LIGHT_SCALE;
    fog.color.copy(theme.fog);
    const u = seabed.uniforms;
    theme.color(u.uSand.value, 'sand');
    theme.color(u.uSandDark.value, 'sandDark');
    theme.color(u.uCaustic.value, 'caustic');
    u.uCausticStrength.value = theme.number('causticI');
    rays.update(t, theme.color(tint, 'ray'), theme.number('rayI'));
    theme.color(plankton.uniforms.uColor.value, 'snow');
    plankton.uniforms.uOpacity.value = theme.number('snowI');
    plankton.uniforms.uTwinkle.value = theme.number('twinkle');
    theme.color(bubbles.uniforms.uColor.value, 'bubble');
    pip.model.bodyMaterial.emissiveIntensity = theme.number('glow') * (0.7 + 0.3 * Math.sin(t * 1.8));
    school.setColor(theme.color(tint, 'small'));
  }

  theme.read();
  theme.watch();
  applyTheme(0);

  let time = 0;

  function update(dt: number): void {
    time += dt;
    const t = time;

    theme.update(dt);
    applyTheme(t);

    // gentle parallax toward the pointer
    pointer.active = Math.max(0, pointer.active - dt);
    pointer.sx = damp(pointer.sx, pointer.inside ? pointer.ndc.x : 0, 1.8, dt);
    pointer.sy = damp(pointer.sy, pointer.inside ? pointer.ndc.y : 0, 1.8, dt);
    camera.position.set(pointer.sx * 0.5 * MOTION, 0.55 + pointer.sy * 0.28 * MOTION, view.camDist);
    camera.lookAt(view.camLook);
    camera.updateMatrixWorld();

    pip.update(dt, t);
    food.update(dt, pip.mouth, !pip.puffed, pip.eat);
    pip.shadow(seabed.uniforms.uShadow.value, lerp(1, 0.55, theme.m));
    seabed.uniforms.uTime.value = t * MOTION;

    kelp.update(t);
    plankton.update(dt, t);
    vents.update(dt);
    bubbles.update(dt);
    school.update(t);
  }

  function feedNearPip(): void {
    const p = pip.position;
    food.drop(new THREE.Vector3(
      p.x + rr(-1.4, 1.4),
      Math.min(view.top - 0.7, p.y + 1.8),
      clamp(p.z + rr(-0.2, 0.4), -0.5, 0.6),
    ));
  }

  return {
    scene, camera, view, pointer, theme, pip, food,
    layout,
    feedNearPip,
    update,
    render: () => renderer.render(scene, camera),
  };
}
