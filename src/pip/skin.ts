/** Pip's painted textures: skin, irises and fins. */
import * as THREE from 'three';
import { TAU, clamp, smoothstep } from '../core/math';
import { noise3 } from '../core/noise';
import { createRandom, type Random } from '../core/random';
import { bakeRelief, canvasTexture, makeCanvas, paintPixels } from '../render/canvas';

/** Equirectangular mapping used by THREE.SphereGeometry (u = 0.25 is the +z "front"). */
const uvToDir = (u: number, v: number): THREE.Vector3 => {
  const th = v * Math.PI, ph = u * TAU;
  return new THREE.Vector3(-Math.cos(ph) * Math.sin(th), Math.cos(th), Math.sin(ph) * Math.sin(th));
};

const dirToUV = (d: THREE.Vector3): { u: number; v: number } => ({
  u: (((Math.atan2(d.z, -d.x) / TAU) % 1) + 1) % 1,
  v: Math.acos(clamp(d.y, -1, 1)) / Math.PI,
});

export interface SkinTextures {
  /** Colour map: golden back, creamy belly, freckles, spots and rosy cheeks. */
  map: THREE.Texture;
  /** Emissive map: just the spots, which glow in dark mode. */
  glow: THREE.Texture;
  /** Normal map: fine leathery grain. */
  relief: THREE.Texture;
}

interface Spot {
  u: number;
  v: number;
  /** angular radius */
  a: number;
  d: THREE.Vector3;
}

const W = 2048, H = 1024;
/** The glow map can be coarser: it only holds soft-edged spots. */
const GLOW_SCALE = 0.5;

/** How far the equirectangular map is stretched sideways at row `v`. */
const stretch = (v: number): number => 1 / Math.max(Math.sin(v * Math.PI), 0.12);

function paintBase(g: CanvasRenderingContext2D): void {
  const grad = g.createLinearGradient(0, 0, 0, H);
  const stops: ReadonlyArray<readonly [number, string]> = [
    [0, '#bd7a20'], [0.2, '#dc9c33'], [0.4, '#f3c650'], [0.52, '#f8dd90'], [0.62, '#fff1d4'], [1, '#fffaf0'],
  ];
  for (const [o, c] of stops) grad.addColorStop(o, c);
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H);
}

function paintFreckles(g: CanvasRenderingContext2D, { rand, rr }: Random): void {
  for (let i = 0; i < 2400; i++) {
    const u = rand(), v = Math.pow(rand(), 1.25) * 0.6, r = rr(1.6, 4.4);
    g.fillStyle = `rgba(150,95,32,${rr(0.05, 0.14).toFixed(3)})`;
    g.beginPath();
    g.ellipse(u * W, v * H, r * stretch(v), r, 0, 0, TAU);
    g.fill();
  }
}

/** Scatter spots over the back, keeping them apart and off the face. */
function scatterSpots({ rand, rr }: Random): Spot[] {
  const spots: Spot[] = [];
  for (let tries = 0; spots.length < 80 && tries < 6000; tries++) {
    const u = rand(), v = rr(0.05, 0.5);
    const du = Math.min(Math.abs(u - 0.25), 1 - Math.abs(u - 0.25));
    if (du < 0.14 && v > 0.27) continue;
    const a = rr(0.032, 0.07), d = uvToDir(u, v);
    if (spots.some((s) => d.angleTo(s.d) < a + s.a + 0.05)) continue;
    spots.push({ u, v, a, d });
  }
  return spots;
}

/** A slightly uneven blob, drawn again across the seam where needed. */
function fillSpot(g: CanvasRenderingContext2D, s: Spot, wobble: number, size: number, style: string): void {
  const ry = (s.a * H * size) / Math.PI, rx = ry * stretch(s.v);
  g.fillStyle = style;
  for (const offset of [-W, 0, W]) {
    const x = s.u * W + offset, y = s.v * H;
    if (x + rx * 1.3 < 0 || x - rx * 1.3 > W) continue;
    g.beginPath();
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * TAU;
      const r = 1 + 0.08 * Math.sin(a * 3 + wobble) + 0.05 * Math.sin(a * 5 + wobble * 2.3) + 0.03 * Math.sin(a * 9 - wobble);
      g.lineTo(x + Math.cos(a) * rx * r, y + Math.sin(a) * ry * r);
    }
    g.fill();
  }
}

function paintSpots(g: CanvasRenderingContext2D, glow: CanvasRenderingContext2D, spots: Spot[], { rr }: Random): void {
  for (const s of spots) {
    const wobble = rr(0, TAU);
    for (const [size, style] of [
      [1.42, 'rgba(255,232,150,0.16)'], [1.26, 'rgba(255,228,140,0.22)'], // pale halo
      [1.05, 'rgba(138,82,30,0.55)'], [0.96, 'rgba(104,57,20,0.88)'],
      [0.72, 'rgba(72,36,12,0.34)'], [0.45, 'rgba(56,26,8,0.3)'], // darker heart
    ] as const) fillSpot(g, s, wobble, size, style);
    fillSpot(glow, s, wobble, 0.86, '#ffffff');
  }
}

function paintCheeks(g: CanvasRenderingContext2D): void {
  for (const sx of [-1, 1]) {
    const { u, v } = dirToUV(new THREE.Vector3(0.6 * sx, -0.12, 0.79).normalize());
    const r = (0.2 * H) / Math.PI;
    g.save();
    g.translate(u * W, v * H);
    g.scale(stretch(v), 1);
    const blush = g.createRadialGradient(0, 0, 0, 0, 0, r);
    blush.addColorStop(0, 'rgba(255,118,140,0.62)');
    blush.addColorStop(0.6, 'rgba(255,128,150,0.26)');
    blush.addColorStop(1, 'rgba(255,140,160,0)');
    g.fillStyle = blush;
    g.fillRect(-r, -r, 2 * r, 2 * r);
    g.restore();
  }
}

/** `random` places the markings; finer touches use their own stream so the markings stay put. */
export function paintSkin(random: Random, anisotropy: number): SkinTextures {
  const touches = createRandom(1101);
  const { canvas, g } = makeCanvas(W, H);
  const { canvas: glowCanvas, g: glow } = makeCanvas(W * GLOW_SCALE, H * GLOW_SCALE);
  glow.fillStyle = '#000';
  glow.fillRect(0, 0, W, H);
  glow.scale(GLOW_SCALE, GLOW_SCALE);

  paintBase(g);
  paintFreckles(g, random);
  paintSpots(g, glow, scatterSpots(random), touches);
  paintCheeks(g);

  const noise = noise3(touches);
  const relief = bakeRelief({
    width: 1024, height: 512, tile: false, blue: 'normal', anisotropy,
    relief: (u, v) => {
      const d = uvToDir(u, 1 - v);
      const cells = Math.abs(noise(d.x * 30, d.y * 30, d.z * 30)) + 0.5 * Math.abs(noise(d.x * 58, d.y * 58, d.z * 58));
      return Math.min(cells, 1);
    },
    slope: (v) => [0.16 * stretch(v), 0.16],
  });
  return { map: canvasTexture(canvas, anisotropy), glow: canvasTexture(glowCanvas, anisotropy), relief };
}

/** Amber iris with radial fibres round a big dark pupil. */
export function paintIris(): THREE.Texture {
  const N = 256, C = N / 2, PUPIL = 0.64;
  const { rand, rr } = createRandom(1102);
  const { canvas, g } = makeCanvas(N, N);
  const base = g.createRadialGradient(C, C * 1.12, C * 0.4, C, C, C);
  base.addColorStop(0, '#c9782c');
  base.addColorStop(0.55, '#8a4a1c');
  base.addColorStop(1, '#2c1408');
  g.fillStyle = base;
  g.fillRect(0, 0, N, N);
  for (let i = 0; i < 260; i++) {
    const a = rand() * TAU, from = PUPIL * C, to = rr(0.76, 0.97) * C, bend = rr(-0.05, 0.05);
    g.strokeStyle = rand() < 0.62 ? `rgba(255,196,104,${rr(0.1, 0.42).toFixed(2)})` : `rgba(48,20,6,${rr(0.15, 0.45).toFixed(2)})`;
    g.lineWidth = rr(0.6, 2);
    g.beginPath();
    g.moveTo(C + Math.cos(a) * from, C + Math.sin(a) * from);
    g.lineTo(C + Math.cos(a + bend) * to, C + Math.sin(a + bend) * to);
    g.stroke();
  }
  const pupil = g.createRadialGradient(C, C, C * (PUPIL - 0.05), C, C, C * (PUPIL + 0.05));
  pupil.addColorStop(0, 'rgba(8,4,3,1)');
  pupil.addColorStop(1, 'rgba(8,4,3,0)');
  g.fillStyle = pupil;
  g.fillRect(0, 0, N, N);
  const limbus = g.createRadialGradient(C, C, C * 0.84, C, C, C);
  limbus.addColorStop(0, 'rgba(22,9,4,0)');
  limbus.addColorStop(1, 'rgba(22,9,4,0.95)');
  g.fillStyle = limbus;
  g.fillRect(0, 0, N, N);
  return canvasTexture(canvas, 4);
}

/** Fan-shaped fin membrane with branching rays and a scalloped edge (alpha in the texture). */
export function paintFin(anisotropy: number): THREE.Texture {
  const texture = paintPixels(512, 512, (u, v) => {
    const x = u * 2 - 1, y = 1 - v * 2;
    const r = Math.hypot(x, y), angle = Math.atan2(y, x);
    const main = Math.pow(Math.abs(Math.cos(angle * 9)), 16);
    const fork = Math.pow(Math.abs(Math.cos(angle * 18 + 0.35 * Math.sin(r * 9))), 22) * smoothstep(0.42, 0.62, r);
    const ray = Math.max(main, 0.7 * fork);
    const bands = 0.5 + 0.5 * Math.sin(r * 58); // joints along the rays
    const edge = 0.86 + 0.1 * Math.pow(Math.abs(Math.cos(angle * 9)), 2);
    const alpha = (1 - smoothstep(edge - 0.025, edge, r)) * (0.5 + 0.3 * (1 - r) + 0.42 * ray);
    const grey = 1 - ray * smoothstep(0.08, 0.4, r) * (0.3 + 0.1 * bands) - 0.16 * smoothstep(edge - 0.12, edge, r);
    return [grey, alpha];
  });
  texture.anisotropy = anisotropy;
  return texture;
}
