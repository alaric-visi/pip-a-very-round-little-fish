/**
 * Pip's behaviour: wandering, chasing food, puffing up, looking around,
 * blinking, smiling and blowing bubbles. Drives the rig in model.ts.
 */
import * as THREE from 'three';
import { clamp, damp, dampAngle, lerp, smoothstep, wrapAngle } from '../core/math';
import { MOTION } from '../core/motion';
import { rand, rr } from '../core/random';
import type { Pointer } from '../input';
import type { View } from '../view';
import type { Bubbles } from '../world/bubbles';
import type { Flake, Food } from '../world/food';
import { sandAt } from '../world/seabed';
import { BASE_S, LID_CLOSED, LID_HAPPY, LID_OPEN, LID_WIDE, PUFF_S, createPipModel, type PipModel, type PipSurroundings } from './model';

export interface PipDeps extends PipSurroundings {
  scene: THREE.Scene;
  camera: THREE.Camera;
  view: View;
  pointer: Pointer;
  food: Food;
  bubbles: Bubbles;
}

export interface Pip {
  readonly model: PipModel;
  /** World position (live). */
  readonly position: THREE.Vector3;
  /** World position of the mouth, as of the last update (live). */
  readonly mouth: THREE.Vector3;
  /** Puffed up (or about to be): no eating, no idle bubbles. Set at the start of each update. */
  readonly puffed: boolean;
  /** Puff up, or give an extra "boing" if already puffed. */
  puff(): void;
  /** Chomp, squint happily and burp a few bubbles. */
  eat(): void;
  update(dt: number, t: number): void;
  /** Write the soft shadow Pip casts on the sand (for the seabed's `uShadow`). */
  shadow(out: THREE.Vector4, strength: number): void;
}

export function createPip({ scene, camera, view, pointer, food, bubbles, ...surroundings }: PipDeps): Pip {
  const model = createPipModel(surroundings);
  const { root, bob } = model;
  const S = model.scale;
  const bounds = view.bounds;
  scene.add(root);

  const st = {
    // swimming: starts off-screen left and swims in
    pos: new THREE.Vector3(-(bounds.x + 3.5), 0.5, -0.6),
    vel: new THREE.Vector3(0.5, 0, 0),
    target: new THREE.Vector3(0, 0.2, 0.2),
    wanderT: 5, yaw: Math.PI / 2, pitch: 0, roll: 0, intro: true,
    // puffing: a spring toward puffTarget
    puff: 0, puffV: 0, puffTarget: 0, puffHold: 0, deflate: 0,
    // face
    blinkIn: 2.2, blinkT: -1, happy: 0, chomp: 0, gape: 0,
    gaze: new THREE.Vector3(0, 0, 10), sac: new THREE.Vector3(), sacT: 2,
    bubbleIn: 3, finPh: 0, tailPh: 0,
  };

  const tA = new THREE.Vector3(), tB = new THREE.Vector3(), tC = new THREE.Vector3();
  const mouthW = new THREE.Vector3(), fwd = new THREE.Vector3();
  const pointerWorld = new THREE.Vector3(0, 0, 5);
  const raycaster = new THREE.Raycaster();
  const gazePlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  let puffed = false;

  const watchingPointer = (): boolean => pointer.active > 0 && pointer.inside;

  function pickWander(): void {
    st.wanderT = rr(3.5, 7);
    st.target.set(
      rr(-bounds.x, bounds.x) * 0.9,
      rr(bounds.yMin + 0.2, Math.min(bounds.yMax, 1.3)),
      rr(bounds.zMin * 0.7, bounds.zMax * 0.8),
    );
  }

  function puff(): void {
    if (st.puffTarget === 1) {
      // boing
      st.puffV += 3.5;
      st.puffHold = Math.max(st.puffHold, 1.8);
      return;
    }
    st.puffTarget = 1;
    st.puffHold = 2.8;
    st.puffV += 1.5;
    st.blinkT = -1;
  }

  function eat(): void {
    st.chomp = 1;
    st.gape = 1;
    st.happy = 1.1;
    for (let k = 0; k < 4; k++) {
      tA.copy(mouthW).add(tC.set(rr(-0.08, 0.08), rr(0, 0.1), rr(-0.05, 0.05)));
      bubbles.spawn(tA, rr(0.03, 0.06), rr(-0.1, 0.1), 0.25, rr(-0.1, 0.1));
    }
  }

  /** Pick a destination and swim toward it, staying inside the visible water. */
  function swim(dt: number, flake: Flake | null): void {
    let maxSpeed = 0.65 * MOTION, resp = 1.5;
    if (st.intro) {
      maxSpeed = 1.1;
      if (st.pos.x > -bounds.x) st.intro = false;
    }
    if (flake) {
      st.target.copy(flake.mesh.position).sub(tA.subVectors(mouthW, st.pos)); // bring the mouth, not the middle
      maxSpeed = 1.8;
      resp = 3.2;
      if (st.intro) st.wanderT = 0; // the food may be off screen: swim on in once it's gone
    } else if (puffed) {
      st.target.set(
        clamp(st.pos.x, -bounds.x * 0.5, bounds.x * 0.5),
        clamp(st.pos.y + 0.1, bounds.yMin + 0.5, view.top - 2.1),
        clamp(st.pos.z, -0.8, 0.2),
      );
      maxSpeed = 0.35;
      resp = 1.2;
    } else {
      st.wanderT -= dt;
      if (st.wanderT <= 0 || st.pos.distanceTo(st.target) < 0.3) pickWander();
    }
    tA.subVectors(st.target, st.pos);
    const dist = tA.length();
    tA.multiplyScalar(dist > 1e-4 ? Math.min(maxSpeed, dist * 1.2) / dist : 0);
    st.vel.lerp(tA, 1 - Math.exp(-resp * dt));
    st.pos.addScaledVector(st.vel, dt);
    keepInView(flake !== null);
  }

  function keepInView(chasing: boolean): void {
    const floorY = sandAt(st.pos.x, st.pos.z) + (chasing ? 1.02 : 1.25) + Math.max(0, st.puff) * 0.55;
    const roomX = Math.max(view.halfW - Math.max(S.x, S.z) - 0.25, 0); // keep the whole body on screen
    const ceiling = Math.min(chasing ? view.top - 0.7 : bounds.yMax, view.top - S.y - 0.35);
    st.pos.x = clamp(st.pos.x, st.intro ? -bounds.x - 8 : -roomX, roomX);
    st.pos.y = clamp(st.pos.y, floorY, Math.max(floorY, ceiling));
    st.pos.z = clamp(st.pos.z, bounds.zMin, bounds.zMax);
  }

  /** Face the travel direction (biased toward the viewer when idle) or the food. */
  function turn(dt: number, flake: Flake | null): void {
    let hx: number, hz: number, pitch: number;
    if (flake) {
      const dx = flake.mesh.position.x - st.pos.x;
      const dy = flake.mesh.position.y - st.pos.y;
      const dz = flake.mesh.position.z - st.pos.z;
      const dist = Math.hypot(dx, dz);
      hx = dist > 1e-3 ? dx / dist : 0;
      hz = (dist > 1e-3 ? dz / dist : 1) + 0.12;
      pitch = clamp(-Math.atan2(dy, Math.max(dist, 0.35)) * 0.9, -0.8, 0.8);
    } else {
      hx = st.vel.x * 1.6;
      hz = st.vel.z * 1.6 + 0.55;
      if (watchingPointer()) hx += clamp(pointerWorld.x - st.pos.x, -2, 2) * 0.18;
      pitch = clamp(-st.vel.y * 0.55, -0.45, 0.45);
    }
    const prevYaw = st.yaw;
    st.yaw = dampAngle(st.yaw, Math.atan2(hx, hz), flake ? 5 : 2.4, dt);
    const yawRate = wrapAngle(st.yaw - prevYaw) / Math.max(dt, 1e-3);
    st.pitch = damp(st.pitch, pitch, 3.2, dt);
    st.roll = damp(st.roll, clamp(-yawRate * 0.2, -0.38, 0.38), 3, dt);
    root.position.copy(st.pos);
    root.rotation.set(st.pitch, st.yaw, st.roll);
  }

  /** Step the puff spring: bouncy going up, softer coming down. */
  function springPuff(dt: number): void {
    if (st.puffHold > 0) {
      st.puffHold -= dt;
      if (st.puffHold <= 0) {
        st.puffTarget = 0;
        st.deflate = 1.4;
      }
    }
    const inflating = st.puffTarget > 0.5;
    const K = inflating ? 78 : 30, C = inflating ? 7.5 : 8.8;
    st.puffV += (K * (st.puffTarget - st.puff) - C * st.puffV) * dt;
    st.puff += st.puffV * dt;
  }

  /** Size the body from the puff amount, breathing and chomping; beat the fins. */
  function poseBody(dt: number, t: number, puff01: number): void {
    const P = clamp(st.puff, -0.12, 1.3);
    S.set(lerp(BASE_S.x, PUFF_S.x, P), lerp(BASE_S.y, PUFF_S.y, P), lerp(BASE_S.z, PUFF_S.z, P));
    S.multiplyScalar(1 + 0.016 * Math.sin(t * 2.3) * (1 - puff01)); // breathing
    st.chomp = Math.max(0, st.chomp - dt * 3.5);
    const ch = Math.sin(st.chomp * Math.PI) * 0.1;
    S.x *= 1 + ch * 0.5;
    S.z *= 1 + ch * 0.4;
    S.y *= 1 - ch;
    model.applyShape(lerp(0.14, 1, smoothstep(0.08, 0.9, P)) + Math.max(0, P - 1) * 0.5);

    const speed = st.vel.length();
    st.finPh += dt * (puffed ? 19 : 9 + speed * 5);
    st.tailPh += dt * (3 + speed * 7 + (puffed ? 5 : 0));
    model.flapFins(st.finPh, st.tailPh, puff01, speed);

    bob.position.y = Math.sin(t * 1.7) * 0.055 * MOTION;
    bob.rotation.x = Math.sin(t * 1.3 + 1) * 0.03;
    bob.rotation.z = Math.sin(t * 1.1) * 0.035;
    root.updateMatrixWorld(true);
    model.mouth.getWorldPosition(mouthW);
    fwd.set(0, 0, 1).applyQuaternion(root.quaternion);
  }

  /** Look at the pointer, else food, else the viewer with little glances around. */
  function look(dt: number, flake: Flake | null): void {
    if (watchingPointer()) {
      raycaster.setFromCamera(pointer.ndc, camera);
      gazePlane.constant = -(st.pos.z + 1.4);
      if (raycaster.ray.intersectPlane(gazePlane, tB)) pointerWorld.copy(tB);
      else tB.copy(camera.position);
    } else if (flake) {
      tB.copy(flake.mesh.position);
    } else {
      st.sacT -= dt;
      if (st.sacT <= 0) {
        st.sacT = rr(1, 3.5);
        if (rand() < 0.6) st.sac.set(0, 0, 0);
        else st.sac.set(rr(-4, 4), rr(-2, 2.5), rr(-3, 0));
      }
      tB.copy(camera.position).add(st.sac);
    }
    st.gaze.lerp(tB, 1 - Math.exp(-14 * dt));
    model.aimEyes(st.gaze);
  }

  /** Advance the blink timer; returns how closed the lids are, 0..1. */
  function blink(dt: number): number {
    st.blinkIn -= dt;
    if (st.blinkIn <= 0 && st.blinkT < 0) {
      st.blinkT = 0;
      st.blinkIn = rand() < 0.2 ? 0.3 : rr(2.4, 5.6); // sometimes a double blink
    }
    if (st.blinkT < 0) return 0;
    st.blinkT += dt;
    const x = st.blinkT / 0.18;
    if (x >= 1) {
      st.blinkT = -1;
      return 0;
    }
    return clamp(x < 0.45 ? x / 0.45 : 1 - (x - 0.45) / 0.55, 0, 1);
  }

  /** Lids go wide when puffed and squint after a snack; the mouth smiles or gapes. */
  function poseFace(dt: number, puff01: number): void {
    const closed = blink(dt);
    st.happy = Math.max(0, st.happy - dt);
    const happy = smoothstep(0, 0.3, st.happy);
    const open = lerp(lerp(LID_OPEN, LID_WIDE, puff01), LID_HAPPY, happy);
    model.setLids(lerp(open, LID_CLOSED, closed));

    st.gape = Math.max(0, st.gape - dt * 4.5);
    const gape = Math.sin(st.gape * Math.PI);
    const smile = Math.max((1 - 0.5 * puff01) * (1 - gape) * (1 + 0.15 * happy), 0.001);
    model.setMouth(gape, smile, happy);
  }

  /** Idle burps, and a stream of bubbles while deflating. */
  function blowBubbles(dt: number): void {
    st.bubbleIn -= dt;
    if (st.bubbleIn <= 0 && !puffed) {
      st.bubbleIn = rr(2.5, 6.5);
      const n = 1 + Math.floor(rand() * 3);
      for (let i = 0; i < n; i++) {
        tA.copy(mouthW).addScaledVector(fwd, 0.05 + i * 0.05).add(tC.set(rr(-0.03, 0.03), i * 0.09, rr(-0.03, 0.03)));
        bubbles.spawn(tA, rr(0.04, 0.085), fwd.x * 0.3, 0.15, fwd.z * 0.3);
      }
    }
    if (st.deflate > 0) {
      st.deflate -= dt;
      if (rand() < 36 * smoothstep(0, 0.4, st.deflate) * dt) {
        tA.copy(mouthW).add(tC.set(rr(-0.04, 0.04), rr(-0.04, 0.04), rr(-0.04, 0.04)));
        bubbles.spawn(tA, rr(0.035, 0.1), fwd.x * 0.9, 0.2, fwd.z * 0.9);
      }
    }
  }

  function update(dt: number, t: number): void {
    puffed = st.puff > 0.35 || st.puffTarget > 0.5;
    const flake = puffed ? null : food.nearest(mouthW);
    swim(dt, flake);
    turn(dt, flake);
    springPuff(dt);
    const puff01 = clamp(st.puff, 0, 1);
    poseBody(dt, t, puff01);
    look(dt, flake);
    poseFace(dt, puff01);
    blowBubbles(dt);
  }

  function shadow(out: THREE.Vector4, strength: number): void {
    const hgt = Math.max(0, st.pos.y - sandAt(st.pos.x, st.pos.z));
    out.set(
      st.pos.x + hgt * 0.1,
      st.pos.z - hgt * 0.14,
      clamp(0.6 - hgt * 0.1, 0.18, 0.55) * strength,
      Math.max(S.x, S.z) * 1.1 + hgt * 0.2,
    );
  }

  return {
    model,
    position: st.pos,
    mouth: mouthW,
    get puffed() {
      return puffed;
    },
    puff,
    eat,
    update,
    shadow,
  };
}
