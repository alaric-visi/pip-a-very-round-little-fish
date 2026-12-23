/** Schools of small fish circling beyond the reef, drawn as one instanced mesh. */
import * as THREE from 'three';
import { TAU, smoothstep } from '../core/math';
import { MOTION } from '../core/motion';
import { createRandom } from '../core/random';
import { wrapSurface } from '../render/geometry';
import { patchSurface, type Water } from '../render/water';
import type { ColorKey, Theme } from '../theme';

interface SchoolSpec {
  count: number;
  color: ColorKey;
  /** Body length scale. */
  size: number;
  /** Centre of the loop, and its half-widths along x and z. */
  center: readonly [x: number, y: number, z: number];
  loop: readonly [x: number, z: number];
  /** Radians per second; negative swims the other way. */
  speed: number;
  /** Where on the loop the leader starts. */
  start: number;
  /** How far fish stray from the line. */
  spread: number;
}

const SCHOOLS: readonly SchoolSpec[] = [
  { count: 34, color: 'small', size: 1, center: [0, 1.7, -12], loop: [12.5, 3.5], speed: 0.11, start: 0, spread: 1 },
  { count: 12, color: 'reefFish', size: 0.62, center: [3.6, 0.0, -6.2], loop: [3.2, 1.1], speed: -0.2, start: 2, spread: 0.6 },
  { count: 10, color: 'reefFish', size: 0.62, center: [-4.6, 0.6, -5.2], loop: [2.4, 0.9], speed: 0.23, start: 4, spread: 0.6 },
];

interface SmallFish {
  school: SchoolSpec;
  /** offset from the school's path */
  off: THREE.Vector3;
  /** how far behind the leader it swims */
  lag: number;
  /** phase */
  ph: number;
  /** brightness variation */
  shade: number;
  scale: number;
}

/** Nose at +z. The body flattens into a forked tail. */
function fishGeometry(): THREE.BufferGeometry {
  return wrapSurface(22, 12, (t, angle, o) => {
    const x = Math.cos(angle), y = Math.sin(angle);
    const tail = smoothstep(0.7, 0.98, t);
    const body = Math.pow(Math.sin(Math.PI * Math.min(t / 0.82 + 0.015, 1)), 0.72);
    const dorsal = 1 + 0.5 * Math.pow(Math.max(y, 0), 6) * smoothstep(0.2, 0.32, t) * (1 - smoothstep(0.5, 0.68, t));
    const tall = 0.095 * Math.max(body, 0.2) * dorsal * (1 - tail) + 0.13 * tail;
    const wide = 0.055 * Math.max(body, 0.12) * (1 - tail) + 0.004 * tail;
    o.p.set(x * wide, y * tall, 0.26 - 0.56 * t - 0.07 * tail * Math.abs(y));
    // dark back, silver belly and a bright stripe along the side
    const stripe = (1 - smoothstep(0.12, 0.34, Math.abs(y - 0.12))) * (1 - tail);
    const eye = 1 - smoothstep(0.02, 0.05, Math.hypot(t - 0.13, (y - 0.25) * 0.12));
    const light = (0.78 + 0.6 * smoothstep(0.3, -0.7, y) + 0.7 * stripe) * (1 - 0.85 * eye);
    o.color.setRGB(light, light, light * 1.02);
  });
}

export function createSchool(scene: THREE.Scene, water: Water) {
  const { rr } = createRandom(801);
  const fish: SmallFish[] = SCHOOLS.flatMap((school) => Array.from({ length: school.count }, (_, i) => ({
    school,
    off: new THREE.Vector3(rr(-0.8, 0.8), rr(-0.65, 0.65), rr(-0.9, 0.9)).multiplyScalar(school.spread),
    lag: (i * 0.62 * school.size) / (school.loop[0] * Math.sqrt(school.count)) + rr(0, 0.03),
    ph: rr(0, TAU),
    shade: rr(0.85, 1.15),
    scale: school.size * rr(0.85, 1.15),
  })));

  const geometry = fishGeometry();
  geometry.setAttribute('aPhase', new THREE.InstancedBufferAttribute(Float32Array.from(fish, (f) => f.ph), 1));
  const material = patchSurface(
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.15, side: THREE.DoubleSide }),
    water, {
      key: 'fish',
      vertexPars: 'attribute float aPhase;',
      position: /* glsl */ `
        vec3 transformed = position;
        float back = 0.26 - position.z;
        transformed.x += sin(uTime * 11.0 + aPhase - back * 7.0) * back * back * 0.24;`,
    },
  );
  const mesh = new THREE.InstancedMesh(geometry, material, fish.length);
  mesh.frustumCulled = false;
  scene.add(mesh);

  const body = new THREE.Object3D(), color = new THREE.Color();

  function update(t: number): void {
    fish.forEach(({ school, off, lag, ph, scale }, i) => {
      const [cx, cy, cz] = school.center, [rx, rz] = school.loop;
      const way = Math.sign(school.speed);
      const a = school.start + t * school.speed * MOTION - lag * way;
      const x = cx + rx * Math.cos(a) + off.x;
      const y = cy + 0.5 * school.spread * Math.sin(a * 1.7) + off.y + Math.sin(t * 2 + ph) * 0.05;
      const z = cz + rz * Math.sin(a) + off.z;
      body.position.set(x, y, z);
      body.lookAt(x - rx * Math.sin(a) * way, y + 0.085 * Math.cos(a * 1.7) * way, z + rz * Math.cos(a) * way);
      body.scale.setScalar(scale);
      body.updateMatrix();
      mesh.setMatrixAt(i, body.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }

  let shown = -1;
  function applyTheme(theme: Theme): void {
    if (theme.m === shown) return;
    shown = theme.m;
    fish.forEach((f, i) => mesh.setColorAt(i, theme.color(color, f.school.color).multiplyScalar(f.shade)));
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  return { update, applyTheme };
}
