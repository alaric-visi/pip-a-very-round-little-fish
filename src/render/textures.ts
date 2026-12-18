/** Textures painted on 2D canvases at start-up: nothing is downloaded. */
import * as THREE from 'three';
import { TAU, clamp, smoothstep } from '../core/math';
import { rand, rr } from '../core/random';

const makeCanvas = (w: number, h: number): HTMLCanvasElement => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
};

const context2d = (c: HTMLCanvasElement): CanvasRenderingContext2D => {
  const g = c.getContext('2d');
  if (!g) throw new Error('2D canvas is not available');
  return g;
};

/** Equirectangular mapping used by THREE.SphereGeometry (u = 0.25 is the +z "front"). */
export const uvToDir = (u: number, v: number): THREE.Vector3 => {
  const th = v * Math.PI, ph = u * TAU;
  return new THREE.Vector3(-Math.cos(ph) * Math.sin(th), Math.cos(th), Math.sin(ph) * Math.sin(th));
};

export const dirToUV = (d: THREE.Vector3): { u: number; v: number } => ({
  u: (((Math.atan2(d.z, -d.x) / TAU) % 1) + 1) % 1,
  v: Math.acos(clamp(d.y, -1, 1)) / Math.PI,
});

export interface SkinTextures {
  /** Colour map: golden back, creamy belly, freckles, spots and rosy cheeks. */
  map: THREE.CanvasTexture;
  /** Emissive map: just the spots, which glow in dark mode. */
  glow: THREE.CanvasTexture;
}

interface Spot {
  u: number;
  v: number;
  a: number;
  d: THREE.Vector3;
}

export function paintSkin(anisotropy: number): SkinTextures {
  const W = 1024, H = 512;
  const cMap = makeCanvas(W, H), cGlow = makeCanvas(W, H);
  const g = context2d(cMap), gg = context2d(cGlow);

  // golden back fading to a creamy belly
  const grad = g.createLinearGradient(0, 0, 0, H);
  const stops: ReadonlyArray<readonly [number, string]> = [
    [0, '#c8892a'], [0.2, '#e0a53c'], [0.4, '#f4cb5a'], [0.52, '#f8dd90'], [0.62, '#fff1d4'], [1, '#fffaf0'],
  ];
  for (const [o, c] of stops) grad.addColorStop(o, c);
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H);
  gg.fillStyle = '#000';
  gg.fillRect(0, 0, W, H);

  // fine freckles on the back
  for (let i = 0; i < 2400; i++) {
    const u = rand(), v = Math.pow(rand(), 1.25) * 0.6;
    const s = Math.max(Math.sin(v * Math.PI), 0.12), r = rr(0.8, 2.2);
    g.fillStyle = `rgba(150,95,32,${rr(0.05, 0.14).toFixed(3)})`;
    g.beginPath();
    g.ellipse(u * W, v * H, r / s, r, 0, 0, TAU);
    g.fill();
  }

  // round spots (kept off the face); also painted into the glow map for night mode
  const spots: Spot[] = [];
  for (let tries = 0; spots.length < 80 && tries < 6000; tries++) {
    const u = rand(), v = rr(0.05, 0.5);
    const du = Math.min(Math.abs(u - 0.25), 1 - Math.abs(u - 0.25));
    if (du < 0.14 && v > 0.27) continue;
    const a = rr(0.032, 0.07), d = uvToDir(u, v);
    if (spots.some((s) => d.angleTo(s.d) < a + s.a + 0.05)) continue;
    spots.push({ u, v, a, d });
  }
  for (const s of spots) {
    const ry = (s.a * H) / Math.PI;
    const rx = ry / Math.max(Math.sin(s.v * Math.PI), 0.12); // undo equirect squash
    for (const off of [-W, 0, W]) {
      const x = s.u * W + off, y = s.v * H;
      if (x + rx < 0 || x - rx > W) continue;
      g.fillStyle = 'rgba(110,62,22,0.88)';
      g.beginPath();
      g.ellipse(x, y, rx, ry, 0, 0, TAU);
      g.fill();
      gg.fillStyle = '#ffffff';
      gg.beginPath();
      gg.ellipse(x, y, rx * 0.85, ry * 0.85, 0, 0, TAU);
      gg.fill();
    }
  }

  // rosy cheeks
  for (const sx of [-1, 1]) {
    const { u, v } = dirToUV(new THREE.Vector3(0.6 * sx, -0.12, 0.79).normalize());
    const ry = (0.2 * H) / Math.PI;
    g.save();
    g.translate(u * W, v * H);
    g.scale(1 / Math.sin(v * Math.PI), 1);
    const rg = g.createRadialGradient(0, 0, 0, 0, 0, ry);
    rg.addColorStop(0, 'rgba(255,118,140,0.62)');
    rg.addColorStop(0.6, 'rgba(255,128,150,0.26)');
    rg.addColorStop(1, 'rgba(255,140,160,0)');
    g.fillStyle = rg;
    g.beginPath();
    g.arc(0, 0, ry, 0, TAU);
    g.fill();
    g.restore();
  }

  const map = new THREE.CanvasTexture(cMap);
  const glow = new THREE.CanvasTexture(cGlow);
  map.anisotropy = glow.anisotropy = anisotropy;
  return { map, glow };
}

/** Fan-shaped fin membrane with ribs and a scalloped edge (alpha in the texture). */
export function paintFin(anisotropy: number): THREE.CanvasTexture {
  const N = 256;
  const c = makeCanvas(N, N), g = context2d(c);
  const img = g.createImageData(N, N), d = img.data;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const px = ((x + 0.5) / N) * 2 - 1, py = 1 - ((y + 0.5) / N) * 2;
      const r = Math.hypot(px, py), ang = Math.atan2(py, px);
      const ribC = Math.abs(Math.cos(ang * 9));
      const rib = Math.pow(ribC, 10);
      const edge = 0.84 + 0.12 * Math.pow(ribC, 3);
      let a = 1 - smoothstep(edge - 0.05, edge, r);
      a *= 0.5 + 0.35 * (1 - r) + 0.35 * rib;
      const shade = 1 - 0.32 * rib * smoothstep(0.1, 0.5, r);
      const i = (y * N + x) * 4;
      d[i] = d[i + 1] = d[i + 2] = Math.round(255 * shade);
      d[i + 3] = Math.round(255 * clamp(a, 0, 1));
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = anisotropy;
  return t;
}

/** Soft vertical beam for the sun rays. */
export function paintRay(): THREE.CanvasTexture {
  const W = 64, H = 256;
  const c = makeCanvas(W, H), g = context2d(c);
  const img = g.createImageData(W, H), d = img.data;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const u = ((x + 0.5) / W) * 2 - 1, v = (y + 0.5) / H;
      const prof = Math.exp(-u * u * 4.5) * (1 - smoothstep(0.85, 1, Math.abs(u)));
      const fall = Math.pow(1 - v, 1.6) * smoothstep(0, 0.08, v);
      const i = (y * W + x) * 4;
      d[i] = d[i + 1] = d[i + 2] = 255;
      d[i + 3] = Math.round(255 * prof * fall);
    }
  }
  g.putImageData(img, 0, 0);
  return new THREE.CanvasTexture(c);
}
