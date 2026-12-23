/**
 * Pip's body and face: the 3D rig, with no behaviour of its own.
 *
 * Hierarchy: `root` holds world position and heading, `bob` adds the idle
 * wobble, and everything else hangs off `bob`. Eyes, mouth and fins are pinned
 * to the body surface and re-placed every frame so they ride the puff.
 */
import * as THREE from 'three';
import { TAU, clamp, smoothstep } from '../core/math';
import { createRandom } from '../core/random';
import { patchSurface, type SurfacePatch, type Water } from '../render/water';
import type { Theme } from '../theme';
import { paintFin, paintIris, paintSkin } from './skin';

/** Seed for Pip's markings. Change it for a different-looking fish. */
const SEED = 380235687;

/** Body scale at rest... */
export const BASE_S: Readonly<THREE.Vector3> = new THREE.Vector3(1, 0.93, 1.08);
/** ...and fully puffed. */
export const PUFF_S: Readonly<THREE.Vector3> = new THREE.Vector3(1.5, 1.48, 1.5);

/** Eyelid rotations (radians about x). */
export const LID_OPEN = -0.78;
export const LID_CLOSED = 1.66;
/** Eyelid when puffed: wide open. */
export const LID_WIDE = -1.15;
/** Eyelid when happily squinting after a snack. */
export const LID_HAPPY = -0.12;

const ER = 0.27; // eye radius
const LID_R = ER * 1.075; // clears the bulge of the iris
const UP = new THREE.Vector3(0, 1, 0);

/** Surface normal of an ellipsoid with scale `s`, at unit direction `d`. */
const normalAt = (d: THREE.Vector3, s: Readonly<THREE.Vector3>): THREE.Vector3 =>
  new THREE.Vector3(d.x / s.x, d.y / s.y, d.z / s.z).normalize();

/** Soft ripples running out along each fin, which glows with light from behind. */
const finPatch: SurfacePatch = {
  key: 'fin',
  vertexPars: /* glsl */ `
    float finWave(float r, float a) { return r * 13.0 - uTime * 7.0 + sin(a * 2.0) * 1.6; }`,
  normal: /* glsl */ `
    float finR = length(position.xy), finA = atan(position.y, position.x);
    vec3 objectNormal = normalize(vec3(-position.xy / max(finR, 0.01) * cos(finWave(finR, finA)) * finR * 0.9, 1.0));`,
  position: /* glsl */ `
    float r = length(position.xy), a = atan(position.y, position.x);
    vec3 transformed = position;
    transformed.z += (sin(finWave(r, a)) * 0.07 + 0.03 * cos(a * 18.0)) * r;`,
  color: 'diffuseColor.rgb *= mix(vec3(1.0, 0.86, 0.74), vec3(1.05, 1.12, 1.25), smoothstep(0.1, 0.9, length(vMapUv - 0.5) * 2.0));',
  glow: 'totalEmissiveRadiance += diffuseColor.rgb * uSunColor * 0.3;',
};

interface Feature {
  obj: THREE.Object3D;
  dir: THREE.Vector3;
  /** 1 = on the surface, less = sunk into the body */
  inset: number;
}

interface Eye {
  group: THREE.Group;
  /** iris, pupil and shines; rotates to look around */
  pivot: THREE.Group;
  lid: THREE.Mesh;
  dir: THREE.Vector3;
}

interface Fin {
  /** orientation on the body */
  pivot: THREE.Group;
  /** beats about its local y axis */
  flap: THREE.Group;
  dir: THREE.Vector3;
}

interface Spike {
  dir: THREE.Vector3;
  q: THREE.Quaternion;
  /** per-spike length variation */
  k: number;
}

export interface PipModel {
  readonly root: THREE.Group;
  readonly bob: THREE.Group;
  readonly mouth: THREE.Group;
  /** Live body scale. Change it, then call `applyShape`. */
  readonly scale: THREE.Vector3;
  /** Resize the body to `scale`, re-pin the features and set spike length (0.14 = nubs, 1 = full). */
  applyShape(spikeLength: number): void;
  /** Beat the fins. `puff01` widens the pectoral stroke. */
  flapFins(finPhase: number, tailPhase: number, puff01: number, speed: number): void;
  /** Turn the irises toward a world-space point. Needs an up-to-date world matrix. */
  aimEyes(target: THREE.Vector3): void;
  setLids(angle: number): void;
  /** `gape` 0..1 opens the mouth; `smile` scales the smile; `happy` 0..1 lifts it. */
  setMouth(gape: number, smile: number, happy: number): void;
  applyTheme(theme: Theme): void;
  /** Does the ray hit Pip (a generous sphere round the body)? */
  hitTest(ray: THREE.Ray): boolean;
}

export interface PipSurroundings {
  water: Water;
  /** Blurred surroundings for glossy reflections. */
  reflections: THREE.Texture;
  anisotropy: number;
}

/** Half a sphere bulging toward +z, with a flat picture mapped straight onto it. */
function dome(): THREE.BufferGeometry {
  const geometry = new THREE.SphereGeometry(1, 40, 14, 0, TAU, 0, Math.PI / 2).rotateX(Math.PI / 2);
  const pos = geometry.getAttribute('position'), uv = geometry.getAttribute('uv');
  for (let i = 0; i < pos.count; i++) uv.setXY(i, 0.5 + 0.5 * pos.getX(i), 0.5 + 0.5 * pos.getY(i));
  return geometry;
}

export function createPipModel({ water, reflections, anisotropy }: PipSurroundings): PipModel {
  const random = createRandom(SEED);
  const root = new THREE.Group();
  root.rotation.order = 'YXZ';
  const bob = new THREE.Group();
  root.add(bob);

  const S = BASE_S.clone();
  const features: Feature[] = [];
  const pin = (obj: THREE.Object3D, dir: THREE.Vector3, inset = 1): void => {
    features.push({ obj, dir: dir.clone().normalize(), inset });
    bob.add(obj);
  };

  /** Materials that reflect the water around Pip. */
  const glossy: THREE.MeshStandardMaterial[] = [];
  const reflective = <T extends THREE.MeshStandardMaterial>(material: T): T => {
    material.envMap = reflections;
    glossy.push(material);
    return material;
  };

  // ── body
  const skin = paintSkin(random, anisotropy);
  // light catching the edge of the skin, as if shining through it
  const softRim = 'totalEmissiveRadiance += diffuseColor.rgb * uSunColor * 0.4 * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);';
  const bodyMaterial = patchSurface(reflective(new THREE.MeshPhysicalMaterial({
    map: skin.map, normalMap: skin.relief, emissiveMap: skin.glow, emissive: 0x46f0ff,
    roughness: 0.5, clearcoat: 0.5, clearcoatRoughness: 0.26,
  })), water, { key: 'skin', glow: `totalEmissiveRadiance *= uGlow;\n${softRim}` });
  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), bodyMaterial);
  bob.add(body);

  // ── eyes: white ball; painted iris + shines on a pivot that aims; and a
  // hemispherical lid that rotates down to blink.
  const unitSphere = new THREE.SphereGeometry(1, 32, 20);
  const irisDome = dome();
  const scleraMat = patchSurface(
    reflective(new THREE.MeshStandardMaterial({ color: '#f6f4ee', roughness: 0.16 })), water, { key: 'sclera' },
  );
  const irisMat = reflective(new THREE.MeshStandardMaterial({ map: paintIris(), roughness: 0.12 }));
  const shineMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  const lidMat = patchSurface(
    new THREE.MeshStandardMaterial({ color: '#efbb48', roughness: 0.5, side: THREE.DoubleSide }), water,
    { key: 'lid', glow: softRim },
  );
  const lidGeometry = new THREE.SphereGeometry(LID_R, 48, 20, 0, TAU, 0, Math.PI / 2);
  const lidEdgeGeometry = new THREE.TorusGeometry(LID_R, 0.007, 8, 56).rotateX(Math.PI / 2);
  const lidEdgeMat = new THREE.MeshStandardMaterial({ color: '#a9671f', roughness: 0.5 });
  const eyes: Eye[] = [];
  for (const sx of [-1, 1]) {
    const dir = new THREE.Vector3(0.5 * sx, 0.36, 0.8).normalize();
    const group = new THREE.Group();
    group.lookAt(normalAt(dir, BASE_S).add(new THREE.Vector3(0, 0.05, 0.55)).normalize());
    const sclera = new THREE.Mesh(new THREE.SphereGeometry(ER, 40, 28), scleraMat);
    sclera.position.z = -0.07;
    group.add(sclera);
    const pivot = new THREE.Group();
    pivot.position.z = -0.07;
    group.add(pivot);
    const iris = new THREE.Mesh(irisDome, irisMat);
    iris.scale.set(0.16, 0.16, 0.07);
    iris.position.z = 0.212;
    const shine1 = new THREE.Mesh(unitSphere, shineMat);
    shine1.scale.setScalar(0.042);
    shine1.position.set(-0.048, 0.052, 0.282);
    const shine2 = new THREE.Mesh(unitSphere, shineMat);
    shine2.scale.setScalar(0.02);
    shine2.position.set(0.05, -0.042, 0.276);
    pivot.add(iris, shine1, shine2);
    const lid = new THREE.Mesh(lidGeometry, lidMat);
    lid.add(new THREE.Mesh(lidEdgeGeometry, lidEdgeMat));
    lid.position.z = -0.07;
    lid.rotation.x = LID_OPEN;
    group.add(lid);
    pin(group, dir, 1);
    eyes.push({ group, pivot, lid, dir });
  }

  // ── mouth: a little smile, plus an "open" shape used when chomping food.
  const mouthMat = new THREE.MeshStandardMaterial({ color: '#4a2412', roughness: 0.5 });
  const gapeMat = new THREE.MeshStandardMaterial({ color: '#7a2b2b', roughness: 0.6 });
  const mouthDir = new THREE.Vector3(0, -0.15, 1).normalize();
  const mouth = new THREE.Group();
  mouth.lookAt(normalAt(mouthDir, BASE_S));
  const smile = new THREE.Group();
  const arc = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.021, 10, 28, Math.PI), mouthMat);
  arc.rotation.z = Math.PI;
  smile.add(arc);
  for (const sx of [-1, 1]) {
    const cap = new THREE.Mesh(unitSphere, mouthMat);
    cap.scale.setScalar(0.021);
    cap.position.set(0.11 * sx, 0, 0);
    smile.add(cap);
  }
  smile.position.set(0, 0.04, 0.006);
  mouth.add(smile);
  const gape = new THREE.Mesh(new THREE.CircleGeometry(0.1, 28), gapeMat);
  gape.position.set(0, -0.02, 0.014);
  gape.scale.set(0.001, 0.001, 1);
  mouth.add(gape);
  pin(mouth, mouthDir, 1);

  // ── fins: fan-shaped sectors. pivot = orientation on the body, flap = beat.
  const finMat = patchSurface(new THREE.MeshStandardMaterial({
    color: '#f79f36', map: paintFin(anisotropy), transparent: true, side: THREE.DoubleSide,
    roughness: 0.45, depthWrite: false,
  }), water, finPatch);
  function makeFin(
    radius: number, spread: number,
    pointDir: THREE.Vector3, hingeDir: THREE.Vector3, surfDir: THREE.Vector3, inset: number,
  ): Fin {
    const mesh = new THREE.Mesh(new THREE.RingGeometry(0.01, radius, 48, 10, -spread / 2, spread), finMat);
    const flap = new THREE.Group();
    flap.add(mesh);
    const pivot = new THREE.Group();
    pivot.add(flap);
    const x = pointDir.clone().normalize();
    const z = new THREE.Vector3().crossVectors(x, hingeDir).normalize();
    const y = new THREE.Vector3().crossVectors(z, x).normalize();
    pivot.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
    pin(pivot, surfDir, inset);
    return { pivot, flap, dir: surfDir.clone().normalize() };
  }
  const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
  const fins = {
    pecL: makeFin(0.4, 1.75, V(-1, 0.05, -0.8), UP, V(-0.97, -0.1, 0.12), 0.97),
    pecR: makeFin(0.4, 1.75, V(1, 0.05, -0.8), UP, V(0.97, -0.1, 0.12), 0.97),
    tail: makeFin(0.58, 1.9, V(0, 0.08, -1), UP, V(0, 0.06, -1), 0.93),
    dorsal: makeFin(0.34, 1.35, V(0, 0.8, -0.65), V(0, 0.65, 0.8), V(0, 0.62, -0.78), 0.95),
    anal: makeFin(0.3, 1.3, V(0, -0.75, -0.7), V(0, -0.7, 0.75), V(0, -0.55, -0.83), 0.95),
  };

  // ── spikes: tiny nubs normally, full spines when puffed (one InstancedMesh).
  // Spread evenly with a Fibonacci sphere, skipping the face, fins and cheeks.
  const avoid = [
    ...eyes.map((e) => ({ d: e.dir, r: 0.46 })),
    { d: mouthDir, r: 0.3 },
    { d: fins.pecL.dir, r: 0.3 }, { d: fins.pecR.dir, r: 0.3 },
    { d: fins.tail.dir, r: 0.42 }, { d: fins.dorsal.dir, r: 0.3 }, { d: fins.anal.dir, r: 0.28 },
    { d: V(0.6, -0.12, 0.79).normalize(), r: 0.22 }, { d: V(-0.6, -0.12, 0.79).normalize(), r: 0.22 },
  ];
  const spikeDirs: THREE.Vector3[] = [];
  const NSP = 300;
  for (let i = 0; i < NSP; i++) {
    const y = 1 - ((i + 0.5) / NSP) * 2, r = Math.sqrt(1 - y * y), phi = i * Math.PI * (3 - Math.sqrt(5));
    const d = V(Math.cos(phi) * r, y, Math.sin(phi) * r);
    if (!avoid.some((a) => d.angleTo(a.d) < a.r)) spikeDirs.push(d);
  }
  const spikeGeo = new THREE.ConeGeometry(0.045, 0.25, 9, 1);
  spikeGeo.translate(0, 0.125, 0);
  const spikeMesh = new THREE.InstancedMesh(
    spikeGeo, patchSurface(new THREE.MeshStandardMaterial({ roughness: 0.4 }), water, { key: 'spike' }), spikeDirs.length,
  );
  spikeMesh.frustumCulled = false;
  const spikeLow = new THREE.Color('#fff4dc'), spikeHigh = new THREE.Color('#d99b35'), spikeCol = new THREE.Color();
  const spikes: Spike[] = spikeDirs.map((dir, i) => {
    spikeMesh.setColorAt(i, spikeCol.copy(spikeLow).lerp(spikeHigh, smoothstep(-0.25, 0.6, dir.y)));
    return { dir, q: new THREE.Quaternion().setFromUnitVectors(UP, normalAt(dir, BASE_S)), k: random.rr(0.85, 1.15) };
  });
  if (spikeMesh.instanceColor) spikeMesh.instanceColor.needsUpdate = true;
  bob.add(spikeMesh);

  for (const mesh of [body, spikeMesh, ...eyes.map((e) => e.lid)]) mesh.castShadow = true;
  body.receiveShadow = true;

  // ── pose controls
  const tmp = new THREE.Vector3(), spikeScale = new THREE.Vector3(), m4 = new THREE.Matrix4();
  const hitSphere = new THREE.Sphere();

  function applyShape(spikeLength: number): void {
    body.scale.copy(S);
    for (const f of features) f.obj.position.copy(f.dir).multiply(S).multiplyScalar(f.inset);
    for (let i = 0; i < spikes.length; i++) {
      const s = spikes[i], kk = spikeLength * s.k;
      tmp.copy(s.dir).multiply(S).multiplyScalar(0.985);
      spikeScale.set(0.45 + 0.55 * kk, kk, 0.45 + 0.55 * kk);
      spikeMesh.setMatrixAt(i, m4.compose(tmp, s.q, spikeScale));
    }
    spikeMesh.instanceMatrix.needsUpdate = true;
  }

  function flapFins(finPhase: number, tailPhase: number, puff01: number, speed: number): void {
    const pa = 0.42 + 0.18 * puff01;
    fins.pecR.flap.rotation.y = Math.sin(finPhase) * pa;
    fins.pecL.flap.rotation.y = -Math.sin(finPhase + 0.8) * pa;
    fins.tail.flap.rotation.y = Math.sin(tailPhase) * (0.2 + Math.min(speed, 1.5) * 0.22);
    fins.dorsal.flap.rotation.y = Math.sin(finPhase * 0.6 + 1) * 0.32;
    fins.anal.flap.rotation.y = Math.sin(finPhase * 0.6 + 2.4) * 0.32;
  }

  function aimEyes(target: THREE.Vector3): void {
    for (const e of eyes) {
      tmp.copy(target);
      e.group.worldToLocal(tmp);
      tmp.sub(e.pivot.position);
      const yaw = clamp(Math.atan2(tmp.x, tmp.z), -0.62, 0.62);
      const pitch = clamp(Math.atan2(tmp.y, Math.hypot(tmp.x, tmp.z)), -0.5, 0.42);
      e.pivot.rotation.set(-pitch, yaw, 0);
    }
  }

  function setLids(angle: number): void {
    for (const e of eyes) e.lid.rotation.x = angle;
  }

  function setMouth(gp: number, sk: number, happy: number): void {
    gape.scale.set(0.001 + gp * 1.15, 0.001 + gp * 0.75, 1);
    smile.scale.set(sk, sk * (1 + 0.3 * happy), sk);
  }

  function applyTheme(theme: Theme): void {
    for (const material of glossy) material.envMapIntensity = theme.number('reflectI');
  }

  function hitTest(ray: THREE.Ray): boolean {
    body.getWorldPosition(hitSphere.center);
    hitSphere.radius = Math.max(S.x, S.y, S.z) * 1.1 + 0.15;
    return ray.intersectsSphere(hitSphere);
  }

  return {
    root, bob, mouth, scale: S,
    applyShape, flapFins, aimEyes, setLids, setMouth, applyTheme, hitTest,
  };
}
