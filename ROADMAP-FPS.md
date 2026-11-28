# mirrorDuel client FPS roadmap

Goal: raise client rendering FPS without changing gameplay, the server, the wire protocol or the look.
Budget: 50 iterations (1-3 measurement, 4-45 optimisations, 45-50 review and summary).
Rule: one checklist item per iteration, each one buildable and verified with `cd client && npm test && npm run build`.
Rule: no FPS number is written here unless it was measured in a browser by a person.

## How to measure

Open the client with `?perf=1` to get the overlay in the top-left corner.
It shows average FPS, frame time p50 and p95 over the last 120 frames, and the peak draw calls, triangles and lights per frame over the last half second, plus the render resolution and the pixel ratio cap.
Combine it with `?quality=low|medium|high` once the quality module exists (deliverable 2).
The overlay is a separate chunk (`dist/assets/perf-overlay-*.js`, under 1 kB) loaded with a dynamic import, so a session without `?perf=1` runs none of its code.

Notes on the numbers:

- Draw calls come from `app.stats.drawCalls.total`, which the production engine build keeps up to date.
- Lights come from `app.stats.scene.lights` (the sun plus every enabled omni light).
- The production engine build does not count primitives (`app.stats.frame.triangles` stays 0), so the overlay tallies triangles itself by wrapping `graphicsDevice.draw` while it is attached.
- Draw calls and triangles include the shadow pass and the post-processing quads.

## Baseline (iteration 1, by code inspection, not measured)

Scene content of an idle 1v1 on the shipped map (`server/assets/map.png` has 12 blocking tiles, not the 32-tile ring AGENTS.md describes):

| What | Entities | Forward draws | Shadow draws | Triangles (forward) |
|------|----------|---------------|--------------|---------------------|
| Floor | 1 | 1 | 1 | 12 |
| Grid lines (2 major + 34 minor) | 36 | 36 | 0 | 432 |
| Boundary walls | 4 | 4 | 0 | 48 |
| Obstacle cubes | 12 | 12 | 12 | 144 |
| Players (body, glow, edges, indicator) x2 | 8 | 8 | 2 | 96 |
| Health bars (bg + fill) x2 | 4 | 4 | 0 | 48 |
| Cooldown bars (local player, while cooling) | 0-4 | 0-4 | 0 | 0-48 |
| Total idle | 65-69 | 65-69 | 15 | about 800 |

Transient content:

- Fireball: core sphere + aura sphere (2 draws, 1024 triangles) and one omni light, plus a trail puff every 28ms (each a 512-triangle sphere with its own material, living 320-440ms, so about 12-15 live puffs) and an ember every 70ms (about 3-5 live).
  One fireball in flight therefore adds roughly 20 draw calls and 10000 triangles.
- Impact burst: 9 spheres for 420ms.
- Death explosion: 24 spheres (one shared material) for 1.2s.
- Dash: one ghost box per snapshot of the dash, about 20 boxes alive at once, each with its own blended material.
- Shield: 1 sphere with the hex shader, double sided, blended.
- Slash: 1 crescent mesh, blended.

Lights: 1 directional (shadow casting, 2048 map, shadowDistance 30, default PCF3 filtering, 1 cascade) + 2 player omni lights (range 6, no shadows) + 1 omni per fireball (range 1.2, no shadows).
The engine uses clustered lighting by default, so omni lights cost a cluster lookup per pixel, not a shader variant each.

Full-screen cost:

- Pixel ratio is uncapped: `RESOLUTION_AUTO` sets `maxPixelRatio = window.devicePixelRatio`, so a 2x display shades 4x the pixels and a 3x phone 9x.
- `CameraFrame` with TAA (jitter 1) and bloom (intensity 0.1, default `blurLevel` 16): HDR scene pass, TAA resolve with a history buffer, a bloom down/up-sample chain and the compose pass, all at full resolution.
- Canvas antialiasing is off (`antialias: false`), `CameraFrame` samples is 1.

## Checklist

### Deliverables

- [x] (1) `?perf=1` overlay: avg FPS, frame ms p50/p95, draw calls, triangles, lights, resolution (`client/src/perf-stats.js`, `client/src/perf-overlay.js`, iteration 1).
- [ ] (2) `client/src/quality.js` with `?quality=low|medium|high` presets: max pixel ratio, TAA, bloom, shadow resolution and distance, shadow filtering type, per-projectile omni lights. Pure preset parsing with tests first, then wire each setting into `scene.js` / `game.js` / `projectiles.js`.

### Optimisations, in priority order

- [ ] (a) Cap the device pixel ratio at about 1.5 by default (`graphicsDevice.maxPixelRatio`), keep it capped across resizes.
- [ ] (b) Shadow map 2048 -> 1024 and a tighter `shadowDistance` (currently 30; work out the real camera-to-far-arena-corner distance, including the zoom-out when players are far apart).
- [ ] (c) TAA and bloom cost: read the engine's `CameraFrame` passes, count the bloom mip passes for `blurLevel` 16, reduce the levels or drop bloom if 0.1 intensity is not visible; check whether TAA forces extra passes (depth prepass, history copy).
- [ ] (d) Omni lights: confirm no shadow casting, tighten the player light range (6) if the falloff allows, consider `quality` switch for the projectile light.
- [ ] (e) Obstacle cubes: one merged mesh (or batch group) for all cubes instead of one draw per cube in both the forward and the shadow pass.
- [ ] (e2) Grid lines: 36 forward draws for static, identical-material boxes; merge into one mesh per material (2 draws) or a floor shader/texture.
- [ ] (e3) Boundary walls: 4 draws with one material; merge into one mesh (check blended sort order still looks the same).
- [ ] (f) Per-frame allocation audit of `game.js`, `physics/*.js`, `ui.js` and the VFX code. Already found: `_updateHealthBars` builds a `Set` per snapshot, `_updateNameLabels` builds a closure per label per snapshot, `scene.createCamera` is fine (one-off).
- [ ] (f2) Particle materials: every trail puff, ember and dash ghost owns a material and calls `material.update()` every frame while it fades (about 20-40 updates per frame during a fireball or dash). Move the fade to per-mesh-instance parameters on a shared material, which also lets the engine keep one shader/material bind.
- [ ] (f3) Particle geometry: trail puffs (0.09-0.14 units) and embers (0.025-0.07 units) use the default 16x16 sphere (512 triangles). A shared low-segment sphere mesh (for example 6x8) would cut about 90% of the triangles of a fireball in flight.
- [ ] (g) Shader review: `shield-shader.js` (hex grid with 2 `mod`, 1 `sin`, 1 `pow`, 3 `normalize`, 3 `smoothstep` per pixel, drawn double sided), `slash-shader.js`, `fireball-shader.js` (already moved to the vertex stage).
- [ ] (h) DOM writes in `ui.js`: ring `stroke-dashoffset` is set on every snapshot while a skill cools down (unavoidable while animating, but can be quantised), name label transforms are already diffed.
- [ ] (i) Hidden entities and shared resources: the shield creates a `ShaderMaterial` per player per room (shared program, separate material), player materials are per player; check nothing is recreated per spawn and that hidden things are disabled, not just transparent.
- [ ] (j) Player glow and edge layers: two extra boxes per player (one blended); check whether the indicator of the local player is meant to be drawn (AGENTS.md says opponent only, the code enables it for both).
- [ ] (k) Snapshot-rate work that could be skipped: `ui.update()` re-positions health bars and labels on every snapshot even when nothing moved.

### Final

- [ ] Review all changes for regressions (shadows, obstacles, lights, overlay off by default).
- [ ] Final summary section: what changed, expected impact, what to profile by hand with `?perf=1` and `?quality=low` vs `high`.

## Results log

| Iteration | Item | Proxy numbers |
|-----------|------|---------------|
| 1 | Perf overlay | No render change. Overlay chunk 0.92 kB (0.61 kB gzip), loaded only with `?perf=1`. Tests 370 -> 384. |

## Ideas rejected

- Using the engine's `MiniStats` for the overlay: it pulls in its own render pass, textures and a graph per stat, so it changes the draw call count it reports, and it does not show p50/p95.
- Reading `app.stats.frame.triangles` for the triangle count: always 0 in the production engine build, which is the one that ships.
