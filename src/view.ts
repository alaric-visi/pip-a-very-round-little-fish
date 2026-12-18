/** Camera framing: keeps Pip's swimming area on screen for any window shape. */
import * as THREE from 'three';
import { SAND_Y } from './world/seabed';

/** The box Pip wanders in (world units). */
export interface Bounds {
  x: number;
  yMin: number;
  yMax: number;
  zMin: number;
  zMax: number;
}

export interface View {
  /** Point the camera looks at. */
  readonly camLook: THREE.Vector3;
  /** tan(fov / 2) */
  readonly tanHalf: number;
  /** Camera distance from `camLook` along z. */
  camDist: number;
  /** Half the visible width at the z = 0 plane. */
  halfW: number;
  /** World y of the top edge of the screen at z = 0. */
  top: number;
  /** Updated in place, so it is safe to hold on to. */
  readonly bounds: Bounds;
}

export function createView(camera: THREE.PerspectiveCamera): View {
  return {
    camLook: new THREE.Vector3(0, -0.15, 0),
    tanHalf: Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)),
    camDist: 7.3,
    halfW: 4,
    top: 2.5,
    bounds: { x: 2.6, yMin: SAND_Y + 1.35, yMax: 2.0, zMin: -2.4, zMax: 1.1 },
  };
}

/** Pull the camera back on narrow screens, then fit the wander box to what is visible. */
export function frameView(view: View, camera: THREE.PerspectiveCamera, aspect: number): void {
  camera.aspect = aspect;
  view.camDist = Math.max(2.5, 2.1 / aspect) / view.tanHalf;
  camera.updateProjectionMatrix();
  const halfH = view.camDist * view.tanHalf;
  view.halfW = halfH * aspect;
  view.top = view.camLook.y + halfH;
  view.bounds.x = Math.max(0.3, view.halfW - 1.55);
  view.bounds.yMax = Math.max(0.6, Math.min(2.2, view.top - 1.5));
}
