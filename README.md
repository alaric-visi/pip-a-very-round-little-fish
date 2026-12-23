# Pip the Pufferfish

An interactive 3D WebGL aquarium built with **Three.js** and **TypeScript**, featuring **Pip** — a procedurally textured, spring-animated pufferfish swimming over a coral reef lit by moving caustics.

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
  main.ts                  WebGLRenderer setup, ResizeObserver, frame loop
  aquarium.ts              Scene assembly, lighting, theme application, one-frame update and draw
  view.ts                  Aspect-aware camera framing and responsive swim bounds
  theme.ts                 Dual-palette CSS token reader and smooth theme interpolator
  input.ts                 Raycasting, tap/drag filtering, buttons, and keyboard bindings
  style.css                Viewport stage, glassmorphic HUD, light/dark CSS custom properties
  core/
    math.ts                TAU, clamp, lerp, exponential damp, dampAngle, smoothstep, wrapAngle
    motion.ts              Respects prefers-reduced-motion (halves ambient motion scale)
    noise.ts               Seeded 3D gradient noise, fractal noise, and repeating 2D noise
    random.ts              Seeded Park–Miller generators, one independent stream per system
  render/
    quality.ts             Canvas pixel cap and the governor that steps quality down if frames run slow
    water.ts               Shared uniforms; adds caustics, soft highlights and GPU motion to materials
    caustics.ts            Draws moving caustics into one small repeating texture per frame
    surfaces.ts            Sand and rock relief textures, plus triplanar mapping
    reflections.ts         Blurred underwater surroundings reflected by Pip
    geometry.ts            Wrapped surfaces, seamless spheres, merging and instancing helpers
    canvas.ts              Canvas and pixel-painting helpers, relief-to-normal-map baking
    legacy.ts              r128 -> r187 linear color and π-scaled legacy lighting compatibility
  pip/
    model.ts               3D rig, surface-pinned features, instanced spikes
    skin.ts                Painted skin, iris and fin textures
    pip.ts                 Wander AI, food pursuit, puff spring physics, gaze, blinking, burps
  world/
    seabed.ts              Rippled sand with caustics, glints, shadows and contact shading
    rocks.ts               Chipped boulders with moss and coralline crust
    reef.ts                Staghorn and brain corals, tube sponges, starfish and shells
    softCorals.ts          Swaying sea fans and anemones
    plants.ts              Instanced kelp and seagrass, bent by the current on the GPU
    pebbles.ts             420 instanced pebbles
    sunlight.ts            Shafts of sunlight and the rippling water surface
    plankton.ts            1,100-particle marine snow, moved on the GPU
    bubbles.ts             220-slot pooled point-sprite bubble system
    vents.ts               Two seafloor bubble vents emitting periodic bursts
    school.ts              Three schools (56 fish) in one instanced mesh
    food.ts                Sinking, fluttering, settling food flakes
```

---

## Technical Deep Dive

### 1. Entry, Frame Loop & Responsive Framing (`src/main.ts`, `src/view.ts`)

- **Renderer:** `THREE.WebGLRenderer` with `antialias: true`, `alpha: true`, `powerPreference: 'high-performance'`, PCF shadow maps, and transparent clear color so the CSS radial/linear water backdrop shows behind distant fog.
- **Frame Loop:** Uses `renderer.setAnimationLoop`. The simulation step is clamped to `1 / 20 s` (first frame uses `0`) to prevent physics spikes after background tab throttling.
- **Responsive Camera Framing (`frameView`):** Uses a `38°` vertical FOV camera and pulls `camDist` back on narrow/portrait viewports via `max(2.5, 2.1 / aspect) / tan(fov / 2)`. From that distance, it updates:
  - `view.bounds` so Pip stays comfortably inside the visible frustum.
  - Linear distance fog (`near = camDist + 1.5`, `far = camDist + 27`).
  - Seabed fade range (`uFade`) and point-sprite pixel scale (`uPixelsPerUnit = canvas.height / (2 * tanHalf)`).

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

### 4. Lighting & Materials (`src/render/`)

- **One shared look (`water.ts`):** `patchSurface` extends standard Three.js materials with moving caustics, highlights that roll off instead of clipping, and optional GPU motion. All of them read one set of `water.uniforms`, so time, theme and glow are set once per frame.
- **Caustics (`caustics.ts`):** A grid of light is bent by 14 travelling waves and drawn into a `512 × 512` repeating texture; where the grid bunches up, the light is brighter. It is drawn once per frame, then sampled by every surface.
- **Shadows:** The sun casts a `1024 × 1024` shadow map covering the middle of the scene. Moving plants use a matching depth material so their shadows sway too. Soft shading where rocks meet sand is baked once.
- **Relief (`surfaces.ts`, `canvas.ts`):** Sand ripples and pitted rock are baked into `512 × 512` textures. Rock is mapped from three sides (triplanar), so it never stretches.
- **Pip's textures (`skin.ts`):** A `2048 × 1024` colour map with freckles, irregular two-tone spots and rosy cheeks; a half-size glow map of just the spots for dark mode; a `1024 × 512` leathery normal map; irises with radial fibres; and translucent fins with branching rays.
- **Reflections (`reflections.ts`):** A blurred underwater environment, built once and used only by Pip's glossy materials.

### 5. World Systems (`src/world/`)

- **Seabed (`seabed.ts`):** A `90 × 90` plane at `SAND_Y = -2.3` displaced in the vertex shader by dunes. `sandAt(x, z)` repeats the same formula on the CPU, to sit things on the sand and set Pip's minimum altitude.
- **Rocks (`rocks.ts`):** Seamless spheres with flat faces sliced off, then roughened. `heightAt(x, z)` lets corals and plants grow on top of them.
- **Plants and soft corals:** Kelp, seagrass, sea fans and anemone tentacles are instanced and sway in the vertex shader, so they cost no CPU time per frame.
- **Bubbles (`bubbles.ts`) & Vents (`vents.ts`):** A 220-particle pooled `THREE.Points` buffer fed by two seafloor vents, food drops, idle burps, and post-puff deflation.

### 6. Performance on Modest Hardware (`src/render/quality.ts`)

- **Pixel cap:** The canvas is the largest user of graphics memory, so it never exceeds 5 million pixels (or a pixel ratio of `2`), whatever the screen size.
- **Governor:** If frames average slower than `21 ms`, the canvas steps down to 3.2, 2.0 and finally 1.2 million pixels; the last step also turns off cast shadows. If a step makes no difference, it is undone and quality stays put.
- **Manual control:** Add `?quality=high` or `?quality=low` to the address to pin either end.

Budgets and measurements are in [docs/graphics-plan.md](docs/graphics-plan.md).

### 7. Deterministic Seeding, Theming & Accessibility

- **Seeded Determinism (`src/core/random.ts`):** The scene looks the same on every load. Each system draws from its own seeded Park–Miller stream, so changing one never reshuffles another. A separate stream drives behaviour while running.
- **Dual Light/Dark Theme (`src/theme.ts`, `src/style.css`):** CSS custom properties (`--mode`, `--fog`) on `:root` follow `prefers-color-scheme: dark` or explicit `data-theme="light" | "dark"` attributes. A `MutationObserver` and `matchMedia` listener trigger smooth exponential transitions across lighting, fog, seabed colors, caustics, sunlight, fish, twinkling marine snow, the glowing tips of corals and anemones, and Pip's pulsing cyan bioluminescent spots.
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
