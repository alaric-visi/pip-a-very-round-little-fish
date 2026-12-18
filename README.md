# Pip the Pufferfish

An interactive 3D WebGL aquarium built with **Three.js** and **TypeScript**, featuring **Pip** — a procedurally textured, spring-animated pufferfish swimming over a caustic-lit sandy seabed.

All geometry, textures, shaders, and animations are generated client-side at startup with **zero external asset downloads or runtime network requests**. Both **Three.js** and the **Fredoka** typeface are bundled directly via Vite.

![Pip the Pufferfish swimming in daylight mode](docs/screenshots/daylight-idle.png)

---

## Gallery

| Daylight Idle | Puffed Up (Spines Extended) |
| :---: | :---: |
| ![Daylight idle view](docs/screenshots/daylight-idle.png) | ![Puffed up view](docs/screenshots/puffed.png) |

| Chasing Food Flakes | Night Mode & Bioluminescence |
| :---: | :---: |
| ![Feeding view](docs/screenshots/feeding.png) | ![Night bioluminescence view](docs/screenshots/night-bioluminescence.png) |

---

## Interaction & Controls

| Input | Action |
| --- | --- |
| **Click / Tap Pip** | Inflates Pip (or adds an extra spring "boing" if already puffed) |
| **Click / Tap Water** | Drops 1–3 sinking food flakes at the `z = 0` plane with splash bubbles |
| **`Space` or `P`** | Puff up |
| **`F`** or **Drop food** button | Drops food flakes above Pip's current position |
| **Puff up** button | Triggers puff inflation |
| **Pointer Move** | Smoothly steers Pip's gaze and applies subtle camera parallax |

- Drag protection ignores pointer presses that move more than `12 px` or are held longer than `700 ms` (`src/input.ts`).
- Keyboard shortcuts ignore events originating from `BUTTON`, `INPUT`, or `TEXTAREA` elements.

---

## Architecture

### Directory Layout

```text
index.html                 Page shell, HUD overlay, and WebGL fallback host
vite.config.ts             Relative base ('./') and ES2022 build config
tsconfig.json              Strict TypeScript configuration
src/
  main.ts                  WebGLRenderer setup, ResizeObserver, frame loop (dt capped at 1/20 s)
  aquarium.ts              Scene assembly, 3-point lighting, theme application, update tick
  view.ts                  Aspect-aware camera framing and responsive swim bounds
  theme.ts                 Dual-palette CSS token reader and smooth theme interpolator
  input.ts                 Raycasting, tap/drag filtering, buttons, and keyboard bindings
  style.css                Viewport stage, glassmorphic HUD, light/dark CSS custom properties
  core/
    math.ts                TAU, clamp, lerp, exponential damp, dampAngle, smoothstep, wrapAngle
    motion.ts              Respects prefers-reduced-motion (halves ambient motion scale)
    random.ts              Seeded Park–Miller PRNG (seed = 4021) for deterministic generation
  render/
    legacy.ts              r128 -> r187 linear color and π-scaled legacy lighting compatibility
    textures.ts            Procedural 2D canvas generators (skin albedo/glow, fin membrane, sun rays)
  pip/
    model.ts               3D rig, surface-pinned features, 300-point Fibonacci InstancedMesh spikes
    pip.ts                 Wander AI, food pursuit, puff spring physics, gaze, blinking, burps
  world/
    seabed.ts              Custom GLSL dune displacement, Voronoi caustics, and soft shadow shader
    rocks.ts               Displaced mossy boulders with seam-welded normals and vertex colors
    kelp.ts                12 animated vertex-colored kelp ribbons with frame-updated geometry
    sunRays.ts             7 additive-blended breathing shafts of sunlight
    plankton.ts            360-particle additive marine snow shader with night-mode twinkle
    bubbles.ts             220-slot pooled point-sprite bubble system with procedural rim/highlight shader
    vents.ts               Two seafloor bubble vents emitting periodic bursts
    school.ts              9 distant schooling fish orbiting an elliptical path behind the rocks
    food.ts                Sinking, fluttering, settling dodecahedral food flakes
```

---

## Technical Deep Dive

### 1. Entry, Frame Loop & Responsive Framing (`src/main.ts`, `src/view.ts`)

- **Renderer:** `THREE.WebGLRenderer` with `antialias: true`, `alpha: true`, `powerPreference: 'high-performance'`, pixel ratio capped at `2`, and transparent clear color so the CSS radial/linear water backdrop shows behind distant fog.
- **Frame Loop:** Uses `renderer.setAnimationLoop` with `dt` clamped to `1 / 20 s` (first frame uses `dt = 0`) to prevent physics spikes after background tab throttling.
- **Responsive Camera Framing (`frameView`):** Uses a `38°` vertical FOV camera and pulls `camDist` back on narrow/portrait viewports via `max(2.5, 2.1 / aspect) / tan(fov / 2)`. From that distance, it updates:
  - `view.bounds` so Pip stays comfortably inside the visible frustum.
  - Exponential distance fog (`near = camDist + 1.5`, `far = camDist + 27`).
  - Seabed detail/fade ranges (`uDetail`, `uFade`) and point-sprite pixel scale (`uScale = canvas.height / (2 * tanHalf)`).

### 2. Three.js r128 → r187 Look Compatibility (`src/render/legacy.ts`)

Originally authored for Three.js `r128`, the project preserves its hand-tuned palette on `three` `^0.187.0` via `useLegacyColor()` and `LEGACY_LIGHT_SCALE = Math.PI`:
- Disables `THREE.ColorManagement.enabled` and sets `renderer.outputColorSpace = THREE.LinearSRGBColorSpace` to match `r128`'s direct linear color handling.
- Scales light intensities by $\pi$ (`LEGACY_LIGHT_SCALE`) to match `r128`'s legacy lighting units against modern physical lighting units.

### 3. Pip's 3D Rig & Spring Physics (`src/pip/model.ts`, `src/pip/pip.ts`)

- **Rig Hierarchy & Surface Pinning:** `root` (world position + `YXZ` heading) → `bob` (sinusoidal idle bob and roll). Eyes, mouth, and 5 fan-shaped fins (`pecL`, `pecR`, `tail`, `dorsal`, `anal`) are registered with unit surface directions and `inset` multipliers, then re-projected onto the scaled ellipsoid `(dir * scale * inset)` every frame so features ride body inflation seamlessly.
- **Procedural Spines (`InstancedMesh`):** Up to 300 points are distributed on a Fibonacci sphere, pruned against angular exclusion cones around the eyes, mouth, fins, and cheeks, and rendered in a single `THREE.InstancedMesh` (`ConeGeometry`). Per-instance colors blend from `#fff4dc` on the belly to `#d99b35` on the back.
- **Asymmetric Puff Spring:** Inflation uses a second-order damped spring interpolating scale from `BASE_S (1.0, 0.93, 1.08)` to `PUFF_S (1.5, 1.48, 1.5)`:
  - **Inflating:** stiffness $K = 78$, damping $C = 7.5$ (snappy, bouncy overshoot).
  - **Deflating:** stiffness $K = 30$, damping $C = 8.8$ (softer release, emitting a stream of bubbles from the mouth).
- **Expressive State Machine:**
  - **Gaze priority:** active pointer (projected onto a plane at `pos.z + 1.4`) > nearest food flake > camera with periodic random saccades (`1`–`3.5 s`).
  - **Eyelids:** smooth transitions between `LID_OPEN (-0.78 rad)`, `LID_WIDE (-1.15 rad)` when puffed, `LID_HAPPY (-0.12 rad)` squint after eating, and `LID_CLOSED (1.66 rad)` with occasional double-blinks.
  - **Feeding:** switches to higher pursuit speed (`1.8` vs `0.65` idle), aligns Pip's mouth (rather than body center) to the nearest flake, triggers a squash-and-stretch chomp animation within `BITE_RADIUS = 0.4`, and burps 4 bubbles.

### 4. Procedural Canvas Textures (`src/render/textures.ts`)

- **`paintSkin` (`1024 × 512`):** Paints an equirectangular diffuse map with a 6-stop golden-to-cream vertical gradient, 2,400 latitude-compensated freckles, up to 80 non-overlapping brown spots (kept clear of the face), and radial-gradient rosy cheeks — plus a paired `1024 × 512` emissive glow map containing just the spots for dark mode.
- **`paintFin` (`256 × 256`):** Synthesizes pixel-level `ImageData` for a translucent 9-rib fan membrane with scalloped edge alpha.
- **`paintRay` (`64 × 256`):** Generates a soft Gaussian-profile vertical beam texture used by the additive sun-ray planes.

### 5. Custom Shaders & World Systems (`src/world/`)

- **Seabed & Caustics (`seabed.ts`):** A `90 × 90` (`180 × 180` segment) plane at `SAND_Y = -2.3` displaced in the vertex shader by `duneH(vec2)` (mirrored identically on the CPU in `sandAt(x, z)` for grounding rocks, kelp, vents, food, and minimum swim altitude). The fragment shader computes finite-difference normals, domain-warped dual-layer Voronoi edge caustics, fine sand grain noise, an analytical soft circular shadow under Pip (`uShadow`), and depth-based detail/alpha fog fadeout.
- **Bubbles (`bubbles.ts`) & Vents (`vents.ts`):** A 220-particle pooled `THREE.Points` buffer (`aSize`, `aAlpha`) rendered with a custom fragment shader drawing crisp bubble rims and specular highlights. Fed by two seafloor vents, food drops, idle burps, and post-puff deflation.
- **Marine Snow (`plankton.ts`):** 360 additive-blended particles (`aSize`, `aPh`) drifting downward and wrapping vertically, with distance attenuation and night-mode twinkle modulation (`uTwinkle`).
- **Kelp (`kelp.ts`) & Rocks (`rocks.ts`):** 12 `28`-segment vertex-colored kelp ribbons with multi-frequency current sway and per-frame normal recomputation; 14 sinusoidally displaced boulders with welded seam normals and normal-driven mossy vertex shading.

### 6. Deterministic Seeding, Theming & Accessibility

- **Seeded Determinism (`src/core/random.ts`):** All startup placement and surface markings draw sequentially from a single Park–Miller LCG (`seed = 4021`). Because consumers pull from one shared stream, initialization order in `createAquarium` defines the exact visual layout.
- **Dual Light/Dark Theme (`src/theme.ts`, `src/style.css`):** CSS custom properties (`--mode`, `--fog`) on `:root` follow `prefers-color-scheme: dark` or explicit `data-theme="light" | "dark"` attributes. A `MutationObserver` and `matchMedia` listener trigger smooth exponential transitions across lighting, fog, seabed colors, caustic intensity, sun rays, distant fish, twinkling marine snow, and Pip's pulsing cyan bioluminescent spots.
- **Reduced Motion (`src/core/motion.ts`):** When `prefers-reduced-motion: reduce` is active, `MOTION` scales ambient sway, particle drift, and camera parallax to `0.5`, and CSS UI transitions are disabled.

---

## Development & Build

### Prerequisites

- **Node.js** (with `npm`)
- A browser with **WebGL 2** support (required by Three.js `r163+`)

### Scripts

```bash
npm install        # Install dependencies (three, @fontsource/fredoka, typescript, vite)
npm run dev        # Start Vite dev server with HMR (http://localhost:5173)
npm run typecheck  # Run TypeScript compiler checks (tsc --noEmit via tsconfig)
npm run build      # Type-check and emit production bundle to dist/
npm run preview    # Serve the production build from dist/
```

The production output in `dist/` uses relative asset paths (`base: './'` in `vite.config.ts`) and can be hosted from any static HTTP server or sub-path. (Opening `dist/index.html` directly via `file://` will not execute ES modules.)
