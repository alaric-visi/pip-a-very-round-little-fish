/** The hard parts of the reef: corals, sponges, starfish and shells, merged into one mesh. */
import * as THREE from 'three';
import { TAU, lerp, smoothstep } from '../core/math';
import { noise3 } from '../core/noise';
import { createRandom } from '../core/random';
import { merge, wrapSurface } from '../render/geometry';
import { TRIPLANAR_GLSL } from '../render/surfaces';
import { patchSurface, type Water } from '../render/water';
import type { Rocks } from './rocks';

type Kind = 'staghorn' | 'brain' | 'sponge' | 'starfish' | 'shell';

/** kind, x, z, size, body colour, tip colour */
type ReefSpec = readonly [Kind, number, number, number, string, string];

const REEF: readonly ReefSpec[] = [
  // round the left-hand rock
  ['staghorn', -3.05, -2.3, 0.95, '#d8506f', '#ffd9d0'], ['brain', -5.55, -1.55, 0.42, '#5f8a3f', '#c9d977'],
  ['sponge', -5.75, -2.6, 0.75, '#7a4fb0', '#d9a8ff'], ['staghorn', -4.9, -3.2, 0.7, '#e08a3c', '#fff0c2'],
  ['brain', -2.7, -3.0, 0.3, '#b0607a', '#f3b9c0'],
  // round the right-hand rock
  ['sponge', 3.15, -2.5, 0.7, '#e2912f', '#ffe08a'], ['staghorn', 5.45, -3.4, 1.05, '#4f79c9', '#d6ecff'],
  ['brain', 4.75, -1.75, 0.36, '#3f8f86', '#a9ecd2'], ['staghorn', 3.75, -3.35, 0.6, '#c95a9b', '#ffd6ee'],
  // further back
  ['staghorn', 0.2, -6.7, 0.9, '#e0703f', '#ffe3b8'], ['brain', -2.1, -7.1, 0.5, '#7d9a45', '#dbe58c'],
  ['sponge', -0.2, -8.3, 0.95, '#c44f6a', '#ffb7a8'], ['staghorn', 2.0, -7.7, 0.8, '#8a5fc4', '#ecd6ff'],
  ['brain', 4.2, -7.5, 0.5, '#c98a3f', '#ffe1a0'], ['staghorn', -7.0, -4.9, 1.1, '#d95f58', '#ffe0cf'],
  ['sponge', 7.9, -5.1, 1.0, '#8a55b8', '#e3bcff'], ['staghorn', 6.6, -5.5, 0.9, '#e39a45', '#fff1c4'],
  // on the open sand
  ['starfish', 1.55, -0.9, 0.27, '#d9562f', '#ffc98f'], ['starfish', -2.0, -1.2, 0.2, '#7d4fb8', '#e8c4ff'],
  ['starfish', 4.05, 0.1, 0.22, '#e58a2c', '#ffe6a8'], ['starfish', -4.1, -1.75, 0.2, '#c93f5a', '#ffb9a8'],
  ['shell', 0.35, 0.5, 0.15, '#e9b7a0', '#fff3e4'], ['shell', -1.3, -0.1, 0.12, '#d6a679', '#fff1d8'],
  ['shell', 2.75, -1.3, 0.14, '#c98fa0', '#ffeef0'], ['shell', -0.6, -2.7, 0.15, '#dcae7e', '#fff4e0'],
];

export function createReef(scene: THREE.Scene, water: Water, relief: THREE.Texture, rocks: Rocks): void {
  const random = createRandom(701);
  const { rand, rr } = random;
  const noise = noise3(random);

  /** A tapering branch from `from` along `dir`, forking until `depth` runs out. */
  function branch(
    from: THREE.Vector3, dir: THREE.Vector3, radius: number, length: number, depth: number,
    body: THREE.Color, tip: THREE.Color, out: THREE.BufferGeometry[],
  ): void {
    const drift = new THREE.Vector3(rr(-0.3, 0.3), rr(0.05, 0.4), rr(-0.3, 0.3));
    const axis = new THREE.Vector3(), side = new THREE.Vector3(), up = new THREE.Vector3();
    const at = (t: number, p: THREE.Vector3): THREE.Vector3 =>
      p.copy(from).addScaledVector(dir, length * t).addScaledVector(drift, length * t * t);
    axis.copy(dir).addScaledVector(drift, 0.8).normalize();
    side.set(axis.z, 0.1, -axis.x).cross(axis).normalize();
    up.crossVectors(axis, side);
    const last = depth === 0;
    out.push(wrapSurface(last ? 5 : 3, 6, (t, angle, o) => {
      const cap = last ? Math.sqrt(Math.max(1 - Math.pow(t, 6), 0)) : 1;
      const r = radius * lerp(1, 0.68, t) * cap;
      at(t, o.p).addScaledVector(side, Math.cos(angle) * r).addScaledVector(up, Math.sin(angle) * r);
      const pale = last ? smoothstep(0.35, 1, t) : 0;
      o.color.copy(body).lerp(tip, pale).multiplyScalar(0.75 + 0.25 * t + rr(-0.05, 0.05));
      o.glow = pale;
    }));
    if (last) return;
    const forks = depth > 1 && rand() < 0.45 ? 3 : 2;
    for (let i = 0; i < forks; i++) {
      const start = at(i === 0 ? 0.97 : rr(0.55, 0.95), new THREE.Vector3());
      const heading = dir.clone().add(new THREE.Vector3(rr(-0.8, 0.8), rr(0, 0.55), rr(-0.8, 0.8))).normalize();
      branch(start, heading, radius * 0.72, length * rr(0.68, 0.9), depth - 1, body, tip, out);
    }
  }

  const builders: Record<Kind, (body: THREE.Color, tip: THREE.Color) => THREE.BufferGeometry> = {
    staghorn(body, tip) {
      const parts: THREE.BufferGeometry[] = [];
      for (let i = 0; i < 6; i++) {
        const a = ((i + rand() * 0.6) / 6) * TAU;
        const dir = new THREE.Vector3(Math.cos(a) * 0.75, rr(0.7, 1.3), Math.sin(a) * 0.75).normalize();
        branch(new THREE.Vector3(Math.cos(a) * 0.07, -0.08, Math.sin(a) * 0.07), dir, 0.062, 0.34, 3, body, tip, parts);
      }
      return merge(parts);
    },
    /** A dome with a maze of ridges. */
    brain(body, tip) {
      const seed = rr(0, 90);
      return wrapSurface(40, 90, (t, angle, o) => {
        const polar = (1 - t) * 1.75, s = Math.sin(polar);
        o.p.set(Math.cos(angle) * s, Math.cos(polar) * 0.86, Math.sin(angle) * s);
        const warp = noise(o.p.x * 2.6 + seed, o.p.y * 2.6, o.p.z * 2.6);
        const ridge = Math.abs(Math.sin(warp * 9 + noise(o.p.x * 5, o.p.y * 5, o.p.z * 5 + seed) * 2.4));
        const lump = 1 + 0.08 * noise(o.p.x * 1.3, o.p.y * 1.3 + seed, o.p.z * 1.3);
        o.p.multiplyScalar(lump + 0.055 * Math.sqrt(ridge));
        o.color.copy(body).multiplyScalar(0.6).lerp(tip, smoothstep(0.15, 0.95, ridge));
        o.glow = 0.4 * (1 - smoothstep(0, 0.3, ridge));
      });
    },
    /** A cluster of open-ended tubes. */
    sponge(body, tip) {
      return merge(Array.from({ length: 8 }, (_, i) => {
        const a = i * 2.4, spread = 0.11 * Math.sqrt(i), height = rr(0.55, 1.15) * (1 - spread);
        const x = Math.cos(a) * spread, z = Math.sin(a) * spread, r = rr(0.085, 0.13), seed = rr(0, 60);
        // up the outside, over the lip, then down the inside
        return wrapSurface(16, 14, (t, angle, o) => {
          const inside = t > 0.72;
          const y = inside ? lerp(1, 0.55, (t - 0.72) / 0.28) : t / 0.72;
          const bulge = 1 + 0.2 * Math.sin(y * 5 + seed) + 0.12 * noise(Math.cos(angle) * 1.5 + seed, y * 4, Math.sin(angle) * 1.5);
          const radius = r * (inside ? lerp(0.86, 0.45, (t - 0.72) / 0.28) : bulge * lerp(0.75, 1.1, y));
          o.p.set(x * (1 + y * 1.3) + Math.cos(angle) * radius, y * height - 0.05, z * (1 + y * 1.3) + Math.sin(angle) * radius);
          o.color.copy(body).lerp(tip, smoothstep(0.55, 1, y) * 0.85).multiplyScalar(inside ? 0.45 : 0.72 + 0.3 * y);
          o.glow = smoothstep(0.8, 1, y) * (inside ? 0.3 : 0.9);
        });
      }));
    },
    starfish(body, tip) {
      return wrapSurface(16, 60, (t, angle, o) => {
        const arm = Math.pow(0.5 + 0.5 * Math.cos(angle * 5), 1.6), out = 1 - t;
        const r = out * (0.34 + 0.66 * arm);
        const crest = Math.pow(0.5 + 0.5 * Math.cos(angle * 5), 7);
        const bump = Math.max(Math.sin(out * 34) * crest, 0) * smoothstep(0, 0.2, t);
        o.p.set(Math.cos(angle) * r, 0.2 * Math.sqrt(t) * (0.55 + 0.45 * crest + 0.4 * t) + 0.035 * bump, Math.sin(angle) * r);
        o.color.copy(body).multiplyScalar(0.7 + 0.4 * t).lerp(tip, Math.min(bump + 0.2 * crest, 1) * 0.8);
        o.glow = bump * 0.5;
      });
    },
    /** A ribbed scallop, lying on the sand. */
    shell(body, tip) {
      return wrapSurface(8, 68, (t, angle, o) => {
        const fan = Math.max(Math.cos(angle * 0.5), 0), out = 1 - t; // hinge at the back
        const rib = 0.5 + 0.5 * Math.cos(angle * 17);
        const r = out * (0.35 + 0.75 * Math.pow(fan, 0.5)) * (1 + 0.05 * rib);
        o.p.set(Math.cos(angle) * r, 0.36 * Math.sqrt(1 - out * out * 0.98) + 0.05 * rib * out * fan, Math.sin(angle) * r);
        o.color.copy(tip).lerp(body, 0.3 + 0.4 * (0.5 + 0.5 * Math.sin(out * 21)) + 0.25 * (1 - rib));
        o.glow = 0;
      });
    },
  };

  const place = new THREE.Matrix4(), turn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const pieces = REEF.map(([kind, x, z, size, body, tip]) => {
    const geometry = builders[kind](new THREE.Color(body), new THREE.Color(tip));
    turn.setFromAxisAngle(up, rr(0, TAU));
    return geometry.applyMatrix4(place.compose(
      new THREE.Vector3(x, rocks.heightAt(x, z) - 0.02, z), turn, new THREE.Vector3(size, size, size),
    ));
  });

  const reef = new THREE.Mesh(merge(pieces), patchSurface(
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide }), water, {
      key: 'reef',
      uniforms: { uRelief: { value: relief } },
      vertexPars: 'attribute float glow;\nvarying float vGlow;',
      normal: '#include <beginnormal_vertex>\nvGlow = glow;',
      fragmentPars: `uniform sampler2D uRelief;\nvarying float vGlow;\n${TRIPLANAR_GLSL}`,
      relief: /* glsl */ `
        vec3 wn = toWorld(normal);
        vec4 polyps = triplanar(uRelief, vWaterPos * 2.6, wn, 0.9);
        diffuseColor.rgb *= 0.72 + 0.55 * polyps.b;
        normal = toView(wn);`,
      glow: 'totalEmissiveRadiance += vColor.rgb * (vGlow * uGlow * 1.1 + 0.05);',
    },
  ));
  reef.castShadow = reef.receiveShadow = true;
  scene.add(reef);
}
