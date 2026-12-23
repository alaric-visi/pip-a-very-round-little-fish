# Graphics upgrade plan

**Goal:** far more visual detail, while still running smoothly on a computer with 8 GB of memory.

**Approach:** first make the existing effects cheaper, then spend the savings on detail. Nothing is
downloaded: every texture and model is still generated in code.

## Budgets

Measured on one 8 GB Apple M1 at 2560 × 1440 unless noted, in headless Chrome.

| | Before | Budget | After | Met? |
| --- | --- | --- | --- | --- |
| Frame time | 8.0–9.0 ms | under 12 ms (60 fps needs 16.7 ms) | 9.3–9.5 ms | Yes |
| Frame time, 5K window | 24–27 ms (about 40 fps) | under 16.7 ms | 10 ms | Yes |
| Draw calls | 65–69 | no more than 69 | 49 | Yes |
| Triangles | 121 k | under 600 k, including the shadow pass | 726 k | **No** |
| Textures | 6 MB | under 40 MB | 31 MB | Yes |
| Canvas pixels | unlimited (14.7 M at 5K) | capped at 5 M | 5 M | Yes |

**The triangle budget was missed.** Corals, sponges and shells (229 k) and boulders (192 k) make up
more than half, because each is drawn again for the shadows. The frame time budget still held, so the
detail stayed. They are the first place to trim if a slower machine struggles. Low quality draws 464 k.

**Start-up** (scripts loaded to first frame) went from about 0.1 s to 0.5 s, mostly spent baking textures.

**Not tested:** any other 8 GB machine. Older integrated graphics will be slower than an M1; the
governor is there for them, and was checked by simulating slow frames, not on real hardware.

The canvas cap matters most for memory. The browser stores several samples per pixel for smooth
edges, so an uncapped 5K canvas needs hundreds of megabytes; all the textures together need far less.

## 1. Make room

| Problem | Change |
| --- | --- |
| Two layers of caustics worked out for every sand pixel | Draw them once per frame into a small repeating texture that every surface can share |
| Kelp and plankton rebuilt on the CPU every frame | Move the motion to the GPU and draw each group in one call |
| Nine fish drawn as eighteen objects | One instanced mesh |
| No limit on canvas size | Pixel cap, plus a governor that lowers quality if frames run slow |

## 2. Simplify the code

| Smell | Change |
| --- | --- |
| Long method: `update` in `pip.ts` (about 190 lines) | One named function per behaviour |
| Hidden coupling: everything shares one random stream, so build order changes the look | A separate seeded stream for each system |
| `aquarium.ts` edits the internals of every system | Shared water uniforms, and a small `update` / `applyTheme` interface |
| Repeated canvas pixel loops | One shared helper |
| Seam-hiding workaround on the rocks | Seamless geometry, so the workaround can go |

## 3. Spend it on detail

1. **Light:** moving caustics on every surface, real shadows, softer highlights, shimmering sun shafts, and a rippling water surface.
2. **Pip:** skin texture, richer spots, detailed irises, glossy reflections, and translucent fins that ripple.
3. **Seabed:** sand ripples, grain and glints, pebbles, shells, starfish, and soft shading where rocks meet sand.
4. **Reef:** chipped, mossy boulders, several kinds of coral, sponges, sea fans, anemones, denser kelp and seagrass.
5. **Life:** larger schools of properly shaped fish, more plankton, and reef glow at night.

## Left out on purpose

- **Bloom, depth of field and ambient occlusion passes.** Each needs extra full-screen buffers, which is the wrong place to spend memory on this hardware.
- **Downloaded models and textures.** They would break the "zero external assets" promise and use more memory.
