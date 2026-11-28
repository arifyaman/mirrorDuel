# mirrorDuel client FPS roadmap

Goal: raise client rendering FPS without changing gameplay, the server, the wire protocol or the look.
Budget: 50 iterations (1-3 measurement, 4-45 optimisations, 45-50 review and summary).
Rule: one checklist item per iteration, each one buildable and verified with `cd client && npm test && npm run build`.
Rule: no FPS number is written here unless it was measured in a browser by a person.

## How to measure

Open the client with `?perf=1` to get the overlay in the top-left corner.
It shows average FPS, frame time p50 and p95 over the last 120 frames, and the peak draw calls, triangles and lights per frame over the last half second, plus the render resolution and the pixel ratio cap.
Once a frame has taken more than 1.5 times the median frame, a last line `slow N  max M` appears: the number of such frames since the page loaded and the longest of them in milliseconds (iteration 24).
That line is the one to watch for the changes that are about single long frames and not the average: the shader warm-up (o), the reused fireballs and slashes (i, i2) and the garbage removed in (f), (f2) and (f4).
A session with no hitch never shows it.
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
| Grid lines (2 major + 32 minor; 2 entities, 2 draws and 340 triangles since iteration 6) | 34 | 34 | 0 | 408 |
| Boundary walls | 4 | 4 | 0 | 48 |
| Obstacle cubes (1 entity, 1 + 1 draws and 120 triangles since iteration 5) | 12 | 12 | 12 | 144 |
| Players (body, glow, edges, indicator) x2 (4 entities, 4 draws and 48 triangles since iteration 9) | 8 | 8 | 2 | 96 |
| Health bars (bg + fill) x2 | 4 | 4 | 0 | 48 |
| Cooldown bars (local player, while cooling) | 0-4 | 0-4 | 0 | 0-48 |
| Total idle (as it was before iteration 5) | 63-67 | 63-67 | 15 | about 780 |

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

- Pixel ratio is already capped at 1, not uncapped (corrected in iteration 2).
  The engine's `GraphicsDevice` starts with `maxPixelRatio = min(1, devicePixelRatio)` and only `app.configure()` with `useDevicePixelRatio` raises it, which this client never calls.
  `RESOLUTION_AUTO` just sizes the canvas to its CSS size times `min(maxPixelRatio, devicePixelRatio)`.
  So a 2x display already renders at CSS resolution (1x).
  Until iteration 3 `input.js` relied on that by passing `canvas.width/height` with CSS-pixel mouse coordinates to `screenToWorld`; it now passes the CSS size.
- `CameraFrame` with TAA (jitter 1) and bloom (intensity 0.1, default `blurLevel` 16): HDR scene pass, TAA resolve with a history buffer, a bloom down/up-sample chain and the compose pass, all at full resolution.
- Canvas antialiasing is off (`antialias: false`), `CameraFrame` samples is 1.

## Checklist

### Deliverables

- [x] (1) `?perf=1` overlay: avg FPS, frame ms p50/p95, draw calls, triangles, lights, resolution (`client/src/perf-stats.js`, `client/src/perf-overlay.js`, iteration 1).
- [x] (2) `client/src/quality.js` with `?quality=low|medium|high` presets: max pixel ratio, TAA, bloom, shadow resolution and distance, shadow filtering type, per-projectile omni lights.
  - [x] Presets and URL parsing with tests (`client/src/quality.js`, `client/test/quality.test.js`, iteration 2).
  - [x] Wired into `scene.js`: shadow resolution, distance and filter type, TAA, bloom (iteration 2).
  - [x] Wire `maxPixelRatio` (only `low` differs from 1): set on the graphics device in `game.js` before the canvas is sized (iteration 3).
    Aiming (`input.js`) and the name labels (`ui.js`) now project against the CSS size of the canvas (`client/src/css-size.js`) instead of its render size, so they are independent of the pixel ratio.
  - [x] Wire `projectileLights` into `physics/projectiles.js`: the omni light entity is not created at all when the preset turns it off (iteration 3).

### Optimisations, in priority order

- [x] (a) Cap the device pixel ratio at about 1.5 by default: not needed, the effective ratio is already 1 (see the baseline). Raising the cap to 1.5 would cost up to 2.25x the pixels on HiDPI displays, so the default stays at 1 (iteration 2, no code change).
- [x] (b) Shadow map 2048 -> 1024 on the default preset (iteration 4). `shadowDistance` stays at 30: it cannot be tightened, see "Shadow reach" below.
- [x] (c) TAA and bloom cost: analysed in iteration 5, no code change, see "Post-processing cost" below. Bloom levels cannot be reduced without changing the overall brightness, and TAA is the only anti-aliasing the client has.
- [x] (d) Omni lights: confirm no shadow casting, tighten the player light range (6) if the falloff allows, consider `quality` switch for the projectile light.
  - [x] No omni light casts a shadow: pinned by tests for the player lights (iteration 9) and the fireball light (iteration 10). The `quality` switch for the projectile light exists since iteration 3.
  - [x] The player light range (6) stays (iteration 11, no code change): the lights use the engine's default linear falloff, `(range - d) / range`, so the range is not a cut-off of an otherwise fixed curve, it is the slope of the curve. See "Ideas rejected".
- [x] (m) Clustered lighting settings (`client/src/light-clusters.js`, iteration 10), found while reading the engine for (d). The engine clears and uploads a cluster texture of cells x light slots bytes on every frame; its default of 255 slots per cell is now 16. The clustered shadow atlas support (for omni and spot light shadows, which this game has none of) is switched off, which removes that code and one sampler from every lit fragment shader. The sun's shadow is not part of it and is unchanged.
- [x] (e) Obstacle cubes: one merged mesh on one entity (`client/src/obstacle-mesh.js`, iteration 5), so the map is 1 draw call per pass instead of 1 per cube. Faces between neighbouring cubes are left out.
- [x] (e2) Grid lines: one merged mesh per material (`client/src/grid-mesh.js`, iteration 6), so the grid is 2 draw calls per pass instead of 34. The never-visible bottom faces are left out.
- [x] (e3) Boundary walls: 4 draws with one material. Not merged (iteration 11, no code change): it would change how the walls sort against every other see-through thing, see "Ideas rejected".
- [x] (n) Canvas context options (`client/src/device-options.js`, iteration 11): the canvas is created opaque and without a depth or stencil buffer. The scene is drawn into `CameraFrame`'s own targets on every preset and only the compose quad is written to the canvas, so those buffers were allocated and cleared for nothing.
- [x] (f) Per-frame allocation audit of `game.js`, `physics/*.js`, `ui.js` and the VFX code (iteration 14).
  Searched those files for `new`, array and object literals, closures, spreads and array helpers; everything left runs once per entity, per room or per spawn, not per frame or per snapshot, except the two in `ui.js` that are now gone: the `Set` of ids in `_updateHealthBars` and the closure per label in `_updateNameLabels` (both replaced by a plain scan of the at most two players).
  Not changed then: the decoded snapshot itself (one array and one object per player, built by the protocol decoder); the copies around it went in iteration 23, item (f4).
- [x] (f4) Network path garbage (`client/src/network/frame-reader.js`, iteration 23), the part of (f) that was left as "the decoded snapshot itself". The read loop copied the stream three times per snapshot (append to the pending bytes, cut out the payload, cut off the rest), the finite checks of the decoder built an argument array per player, projectile and event, and every rendered frame pushed a new input object onto a queue of which only the last entry was ever sent. Frames are now read in place, the checks are written out, and one reused record holds the newest input. The decoded players, projectiles and events are still new objects per snapshot, because the game keeps some of them between snapshots. See the results log.
- [x] (f2) Particle materials: every trail puff, ember, impact spark and dash ghost used to own a material and call `material.update()` every frame while it faded. They now share one material per kind (one for all fire particles, one for all dash ghosts) and carry colour, opacity and glow strength as mesh instance parameters (`client/src/particle-params.js`, iteration 8). The death explosion keeps its own material (one per explosion, one update per frame).
- [x] (f3) Particle geometry: trail puffs, embers, impact sparks and explosion particles share one 8x10 band sphere mesh of 160 triangles (`client/src/particle-sphere.js`, iteration 7) instead of the engine's 16x16 primitive of 512. The fireball core and aura keep the primitive, their shader animates per vertex.
- [x] (g) Shader review (iteration 13).
  - [x] Shield: the shader discards every pixel outside the cone around the facing, but only after working out the hex pattern for it, and the full double-sided sphere was rasterised to get there. The shield is now drawn with a wedge of the sphere that holds only what the cone can show (`client/src/shield-mesh.js`), turned with the player. The fragment shader lost one varying and one `normalize` (the pattern now reads the world normal it already had). See the results log.
  - [x] Slash and fireball: read, no change. The crescent is a small mesh with 1 `sin`, 1 `pow` and 4 `smoothstep` per pixel and its integer powers are already plain multiplies; the fireball's animated terms are already in the vertex stage.
- [x] (h) DOM writes in `ui.js` (iteration 14, no code change, now pinned by `client/test/ui-writes.test.js`): a snapshot in which nothing changed writes nothing to the DOM, and a cooling skill writes its ring's `stroke-dashoffset` once per snapshot plus the label when its text changes. Quantising the ring was rejected, see "Ideas rejected".
- [x] (h2) Title block (`client/src/game-title.js`, iteration 12), found while looking for per-frame DOM writes outside `ui.js`: `GameTitle.update()` built two template strings and assigned both `style.transform` values on every rendered frame, and read `window.innerWidth/innerHeight` on every frame, whether or not anything had changed. It now writes only when the mouse, the window size or the skill-use hop has changed, and reads the window size on `resize`.
- [x] (h3) Layout reads (`client/src/css-size.js`, iteration 18), found while looking for per-frame DOM reads: the aim refresh read `canvas.clientWidth/clientHeight` on every frame, the name labels read them on every snapshot, and every mouse move called `canvas.getBoundingClientRect()`. Each of those makes the browser bring its layout up to date before it answers, and the HUD writes text and styles in between during a fight. The game canvas is now measured once and again only after a window resize or a `ResizeObserver` callback. See the results log.
- [x] (i) Hidden entities and shared resources (iteration 15). Read in iterations 12 to 14: materials and meshes are shared per kind, a closed shield is disabled, not just transparent, and dead players' bars are disabled.
  The last thing that was rebuilt per spawn was the fireball: its 2 or 3 entities (core, aura, light) are now kept in a small pool (`physics._fireballPool`, at most 4 idle) and reused, parked disabled between shots and freed when the room is left.
- [x] (i2) Slash crescents reused (`client/src/physics/slash-rigs.js`, iteration 22). The slash is the most frequent spawn of a fight (0.5 second cooldown, halved again by the mirror mechanic, 0.6 seconds on screen) and it was the last effect besides the death explosion that built an entity, a render component and a mesh instance per use and destroyed them again. A finished crescent is now parked disabled (at most 6 idle) and the next slash takes it over; leaving the room frees them. See the results log.
- [x] (j) Player glow and edge layers: removed (iteration 9). Both were children of the body, so their local scales (0.65 and 0.52) were multiplied by the body's 0.5: they were 0.325 and 0.26 unit boxes centred inside the opaque 0.5 unit body and no pixel of them ever passed the depth test. A player is now 2 boxes (body and indicator) instead of 4.
  - [ ] Left for a person to decide: the glow shell was probably meant to be larger than the body (a visible halo). Making it visible would change the look, so it was not done. Also still open: AGENTS.md says the forward indicator is opponent only, the code shows it for both players.
- [x] (o) Shader warm-up (`client/src/physics/warm-up.js`, iteration 16). This is about single long frames, not the average: the engine builds a shader when something that needs it is first drawn, and its forward pass compiles and links it synchronously (`device.setShader(shader, false)` in the forward renderer), so the frame waits. The first fireball, the first shield and the first slash of a session each did that in the middle of a fight. One of every effect is now drawn for a single frame at app start (while the nickname dialog is up), 4.5 units under the floor, through the same spawn code as the real ones. See the results log.
- [x] (p) Frame budget measured and pinned (iteration 17): `npm run bench` in `client/` runs the real scene, post-processing and effects on the engine's null device and prints the draw calls per frame and the JavaScript time per frame for every preset, idle and in a fight. `client/test/frame-budget.test.js` pins the idle draw calls of every preset pass by pass, so a change that adds a draw to every frame fails a test. See "Frame budget" below.
- [x] (q) Presets without bloom keep the brightness of the default (`client/src/bloom-brightness.js`, iteration 19). Not an FPS gain on the default path: it makes `?quality=medium` and `low` usable as the cheaper modes they are meant to be. Bloom carries about 47% of the floor's brightness (see "Post-processing cost"), so both presets used to show a much darker game. Their compose pass now multiplies the scene by the factor the default preset's bloom gives a large even area in the same window (1.9 at 1080p). See the results log for what matches and what does not.
- [x] (r) Pixel budget of the cheaper presets (`client/src/pixel-budget.js`, iteration 20). Not a change of the default path: `high` has no budget and renders what it did. A preset's pixel ratio scales with the window, so on a large display even `low` shaded a lot: 0.75 of a 3840x2160 window is 2880x1620, 2.25 times a 1080p picture. `low` now renders at most 1920x1080 pixels and `medium` at most 2560x1440; the ratio is lowered to fit, before the canvas is sized and on every window resize. Windows up to 2560x1440 are not affected on any preset. See the results log.
  - [ ] Left for a person to decide: whether the default preset should get a budget too. On a 3840x2160 display at 100% scaling it shades 4 times the pixels of 1080p in every pass. A budget there would soften the picture on exactly those displays, which is a change of the default look, so it was not done.
- [x] (s) Hitches made visible in the overlay (`client/src/perf-stats.js`, iteration 24). Not an optimisation: a way to check several of them. p50 and p95 over 120 frames cannot show one long frame (it is 1 of 120, and gone after two seconds), and items (o), (i), (i2), (f2) and (f4) are all about exactly such frames. The overlay now counts frames over 1.5 times the median and keeps the longest, for the whole session. See "How to measure".
- [ ] (l) Found in iteration 4, a look issue rather than an FPS one, left alone for now: sun shadows switch off (hard cut) when the camera zooms out, see "Shadow reach" below. Needs a decision by a person looking at it in a browser.
- [x] (k) Snapshot-rate work that could be skipped (iteration 14): a health bar is now moved only when its player moved and resized only when the health changed, instead of 3 transform writes per player on every snapshot. The name labels were already diffed; the cooldown bars change on every snapshot while they are shown.

### Final

- [ ] Review all changes for regressions (shadows, obstacles, lights, overlay off by default).
  - [x] First pass (iteration 21), see "Regression review" below. To be repeated at the end of the run, after whatever the remaining iterations change.
- [ ] Final summary section: what changed, expected impact, what to profile by hand with `?perf=1` and `?quality=low` vs `high`.

## Regression review (iteration 21, first pass, by tests and code reading, not seen in a browser)

What was checked, and what backs each point:

| Risk | Result | Backed by |
|------|--------|-----------|
| Lost shadows | The sun casts, 1024 map, PCF3, distance 30, both biases 0.05, 1 cascade. The casters are exactly the floor, the obstacles and the two player bodies, and all 12 idle meshes receive. | `client/test/default-look.test.js` (new), shadow pass of 4 draws in `frame-budget.test.js` |
| Broken obstacle rendering | One entity, one mesh, in the forward, shadow and pre-pass; rebuilt only when the server's map changes; a room without a map clears it. | `obstacle-mesh.test.js`, `obstacle-grid.test.js`, `frame-budget.test.js`; `game.js` passes every `ROOM_CREATED` grid to `createObstacles` |
| Missing lights | Sun plus one omni per player (range 6, linear falloff, no shadow), one more per fireball in flight on `medium` and `high`. | `default-look.test.js`, `frame-budget.test.js` (3 idle, 5 in the fight, 3 on `low`) |
| Overlay leaking into default mode | `perf-overlay.js` is imported only dynamically behind `perfEnabled()`. In the build of this iteration it is its own 0.92 kB chunk and the main chunk holds only the path to it. | `perf-stats.test.js`, `npm run build` output |
| Default look drifting | Sun colour, intensity and angles, ambient light, clear colour, camera, ACES, TAA jitter 1, bloom 0.1 with `blurLevel` 16, no grading, and the floor, grid, wall and obstacle colours are now pinned in one place. | `default-look.test.js` (new) |
| Presets leaking into the default | `high` has no pixel budget, no grading and no resize listener. | `pixel-budget.test.js`, `bloom-brightness.test.js` |
| Em dash in a file | None in `client/src`, `client/test`, `client/test-helpers`, `client/scripts`, `client/index.html` or this file. | `grep` in this iteration, `source-style.test.js` |

Limits of this review:

- `default-look.test.js` pins the values that are in the tree now. They were read from the code, not compared with the commit before the run, so it guards against drift from here on and does not prove that iterations 1 to 20 changed nothing else.
- `game.js` itself (the wiring of the canvas, the pixel ratio, the resize handler and the dynamic import) runs in no test, because it needs a real DOM and WebGL. It was read line by line in this iteration and nothing was found, but it is the part most worth a look in a browser.
- Nothing in this file has been seen on a screen. The list for a person is the three open "left for a person to decide" items above plus: shadow edge softness at 1024, the shield rim, `medium` against `high` side by side, and aiming at a browser zoom other than 100%.

Also read in this iteration while looking for anything left on the default path, no change made:

- The HDR scene target is already the cheapest float format the engine offers (`CameraFrame` asks for 11-11-10 float first, then RGBA16F).
- No scene material compiles specular lighting: none sets `useMetalness`, a specular colour or a specular map, so the engine's shader options leave specular out. The `roughness` assignments in `scene.js` are not properties of the engine's standard material and do nothing.
- The WebGL context already asks for the high-performance GPU (the engine's default `powerPreference`).
- The two modals use `backdrop-filter: blur(3px)` over the whole window, which makes the browser blur the canvas on every frame while one is open. A closed modal is `display: none`, so it costs nothing during play. Left alone: removing the blur would change the look of the dialogs, and the frame rate behind a dialog is not what the player feels.
- The main bundle is 2.09 MB (535 kB gzip) because `Application` pulls in every engine component system. That is download and start-up time, not frame rate, so it is outside this pass.

## Shadow reach (iteration 4, computed with `client/src/shadow-reach.js`, not seen in a browser)

The engine cuts directional shadows off where the view depth (distance along the camera's forward axis) exceeds `shadowDistance`, with a hard cut and no fade.
It fits the shadow map to a sphere around the camera frustum from the near plane to `shadowDistance`, so the texel size depends on `shadowDistance`, the window aspect ratio and the resolution, not on the size of the arena.
The camera is aimed once and only translated afterwards, so its forward axis is fixed and the depth of a floor point does not depend on x.

| Camera | View depth of the far floor edge (z = -10) |
|--------|--------------------------------------------|
| Rest (0, 10, 16) | 27.61 |
| Following the players fully towards the near edge (z = 20) | 31.00 |
| Following the players fully towards the far edge (z = 12) | 24.22 |
| Zoomed out, players 17.2 apart (zoom 1.58) | 38.47 |
| Zoomed out, players in opposite corners (zoom 2.46) | 55.19 |

Consequences:

- 30 is already about the minimum: the rest camera needs 27.6, and the far row loses its shadows once the camera has followed the players more than 2.8 units towards the near edge (midpoint z above 7).
  Any tighter static value would drop shadows at the far side in normal play, so the distance is unchanged.
- A per-frame distance that tracks the camera was rejected: the shadow map is snapped to whole texels only while the fitted radius is constant, so a changing distance would make the shadow edges crawl whenever the camera moves in z.
- Already the case before this run: the zoom-out starts when the players are 10 apart, the far floor edge passes depth 30 when they are about 11.6 apart, and the arena centre passes it at about 17.2 apart, so from there on the players' own shadows are gone.

Shadow texel size at `shadowDistance` 30 (world units per texel):

| Resolution | 16:9 window | 21:9 window | Texels across a 0.5 unit player |
|------------|-------------|-------------|---------------------------------|
| 2048 (old default) | 0.0287 | 0.0341 | 17 |
| 1024 (default and `medium`) | 0.0575 | 0.0682 | 8.7 |
| 512 (`low`) | 0.1149 | 0.1364 | 4.4 |

## Frame budget (iteration 17, measured on the engine's null device, not in a browser)

Measured with `cd client && npm run bench` (`client/scripts/frame-bench.js`, harness in `client/test-helpers/headless-game.js`).
The null device runs the whole engine frame (culling, sorting, light clustering, every render pass) and stops only at the GPU calls.
So the draw calls are the ones a browser makes, and the time is the engine and game JavaScript alone: no WebGL call, no GPU work.
It is a lower bound of the main-thread cost of a frame and it is not an FPS number.
The canvas is 1920x1080, the map has 12 blocking tiles, and the health and cooldown bars of `ui.js` are not in the scene (up to 8 more forward draws and 4 more pre-pass draws).

Idle 1v1, draw calls per frame by render pass (exact, pinned by the test):

| Pass | low | medium | high |
|------|-----|--------|------|
| TAA depth pre-pass | 0 | 8 | 8 |
| Sun shadow | 4 | 4 | 4 |
| Forward | 12 | 12 | 12 |
| TAA resolve | 0 | 1 | 1 |
| Bloom (scene half, 9 down, 8 up) | 0 | 0 | 18 |
| Compose | 1 | 1 | 1 |
| Total | 17 | 26 | 44 |

For comparison, the same idle frame on `high` before iteration 5 was about 59 forward, 53 pre-pass and 15 shadow draws plus the same 21 post-processing draws, so about 148 (worked out from the baseline table, not measured).

The fight scenario is busier than the cooldowns allow, as an upper bound: each player always has a fireball in the air and one player dashes without a pause (about 24 trail puffs, 35 dash ghosts and 8 embers alive at once, plus impact bursts).

| Preset | Scenario | Draws per frame, average | Peak | Lights | JavaScript ms per frame |
|--------|----------|--------------------------|------|--------|-------------------------|
| low | idle | 17 | 17 | 3 | 0.02-0.03 |
| low | fight | 100 | 111 | 3 | 0.09 |
| medium | idle | 26 | 26 | 3 | 0.03 |
| medium | fight | 109 | 120 | 5 | 0.09-0.10 |
| high | idle | 44 | 44 | 3 | 0.03 |
| high | fight | 127 | 139 | 5 | 0.10 |

What this says:

- The JavaScript side of a frame is about 0.03 ms idle and 0.1 ms in the busiest fight, on the machine this ran on (two runs, same numbers within 10%). That is 0.2% and 0.6% of a 16.7 ms frame. Even if the WebGL calls a browser adds cost ten times that, the main thread is not what limits the frame rate.
- A fight adds draws to the forward pass only: no effect is in the shadow pass or the TAA pre-pass, and the post-processing does not grow with the scene (pinned by the test).
- After a fight the frame goes back to exactly the idle budget (pinned by the test), so nothing leaks into the draw lists.
- A CPU profile of the fight scenario is flat: the largest single function is the engine's forward draw loop at under 5% of the time, and nothing of the game's own code is above 2%.
- So what is left to gain is on the GPU: the pixels shaded by the full-screen passes (pre-pass, forward, TAA, bloom, compose), which is what the presets and the pixel ratio control. That can only be measured in a browser with `?perf=1`.

## Post-processing cost (iteration 5, read from the engine source, not measured)

What `CameraFrame` runs per frame on the default preset (TAA on, bloom 0.1), for a 1920x1080 canvas:

| Pass | Size | Notes |
|------|------|-------|
| Depth pre-pass | full | Forced by TAA. Every mesh instance whose material writes depth is drawn a second time into a depth + linear depth target. So TAA roughly doubles the draw calls of the opaque scene. |
| Scene (forward) | full | HDR target. |
| TAA resolve | full | 1 full-screen quad, reads the scene, the history and the depth texture. |
| Scene half | 960x540 | 1 quad, 1 fetch per pixel. Only exists because bloom is on. |
| Bloom downsample x9 | 480x270 down to 1x1 | 13 fetches per pixel each. |
| Bloom upsample x8 | 3x2 up to 480x270 | 9 fetches per pixel each, additive. |
| Compose | full | Tone mapping, adds bloom. Always present. |

Bloom alone is 18 render passes (18 render target switches, 18 draw calls) that shade 0.42x the pixels of one full-screen pass, or about 2.1 full-screen passes worth of texture fetches.
The level count is `floor(log2(min(width, height) / 2))` capped by `blurLevel` 16, so 9 at 1080p, 8 at 720p and 10 at 2160p.

Why the bloom levels stay as they are:

- Each downsample and upsample filter is normalised and the upsample passes add, so the bloom texture is the sum of all levels.
  With intensity 0.1 and 9 levels a large evenly lit area (the floor) gets `1 + 0.1 * 9 = 1.9x` its own colour before tone mapping, not a faint glow.
  Every level removed darkens such areas by 0.1x of their colour, so going from 9 to 5 levels would make the floor about 21% darker.
  That is a visible change of the look, which the objective rules out.
- The same maths means the picture already gets slightly brighter with the window size (one more level per doubling of the height).
  Left alone: fixing it would also change the look.
- Dropping bloom on the default path is ruled out for the same reason (it carries about 47% of the floor's brightness).
  `?quality=medium` and `low` do drop it.
  Until iteration 19 they were that much darker; since then their compose pass multiplies the scene by `1 + 0.1 * levels` instead (item q), which matches large even areas and not the rest.
  A person comparing `high` and `medium` in a browser should look at exactly that.

Why TAA stays on by default: the canvas has no MSAA (`antialias: false`, `samples` 1), so TAA is the only anti-aliasing, and turning it off (as `low` does) gives visibly jagged edges.
Its cost is the pre-pass (which is why merging static geometry pays off twice, plus once more in the shadow pass) and one full-screen resolve.

## Results log

| Iteration | Item | Proxy numbers |
|-----------|------|---------------|
| 1 | Perf overlay | No render change. Overlay chunk 0.92 kB (0.61 kB gzip), loaded only with `?perf=1`. Tests 370 -> 384. |
| 2 | Quality presets + scene wiring | Default (`high`) is unchanged: 2048 shadow map, distance 30, PCF3, TAA on, bloom 0.10. `medium`: 1024 shadow map (1/4 of the texels), bloom pass off. `low`: 512 shadow map (1/16 of the texels), PCF1 filtering (a single shadow lookup instead of the 3x3 PCF kernel), TAA and bloom off. Pixel ratio and projectile light fields exist but are not applied yet. Tests 384 -> 395. Not seen in a browser. |
| 3 | Pixel ratio cap + projectile light switch | Default (`high`) and `medium` are unchanged: ratio 1, one omni light per fireball. `low`: ratio 0.75, so 0.5625x the pixels in every full-screen pass and every fragment shader (1920x1080 -> 1440x810), and 0 omni lights per fireball (lights with both players firing: 5 -> 3). Side effect on the default path: at a browser zoom below 100% (devicePixelRatio < 1) the canvas render size was already smaller than its CSS size, and aiming and name labels were projected with the render size; they now use the CSS size. Tests 395 -> 401. Not seen in a browser. |
| 4 | (b) Shadow map 2048 -> 1024 | Default (`high`) shadow map: 4.19M -> 1.05M texels rendered and cleared per frame (1/4), 15 shadow draws unchanged. Texel size at 16:9 doubles from 0.029 to 0.058 world units, filtered by the same 3x3 PCF, so shadow edges are about 0.06 units softer. `high` and `medium` now differ only by bloom. `shadowDistance` unchanged at 30 (see "Shadow reach"). Tests 401 -> 407. Not seen in a browser. |
| 5 | (c) TAA and bloom review | No code change. Counted from the engine source at 1080p: bloom is 18 passes shading 0.42x of a full-screen pass in pixels; TAA adds a depth pre-pass that redraws every depth-writing mesh plus 1 full-screen resolve. See "Post-processing cost". |
| 5 | (e) Obstacles as one mesh | Shipped map (12 blocking tiles): obstacle draw calls 12 -> 1 in each of the forward, shadow and depth pre-pass, so 36 -> 3 per frame on the default preset. Entities 12 -> 1. Obstacle triangles 144 -> 120 per pass (12 of 72 faces sit between neighbouring cubes and are left out), vertices 288 -> 240. A full 20x20 map would be 400 -> 1 draws per pass and 880 faces (3520 vertices, 16-bit indices). Checked against the engine's null device in a test: one indexed triangle list, bounding box equal to the union of the cubes, buffers freed when the entity's mesh instance is destroyed. Tests 407 -> 418. Not seen in a browser. |
| 6 | (e2) Grid lines as two meshes | Grid draw calls 34 -> 2 in each of the forward pass and the TAA depth pre-pass (the lines cast no shadow), so 68 -> 4 per frame on the default preset. Entities 34 -> 2. Grid triangles 408 -> 340 per pass (the 34 bottom faces lie on the floor's top surface facing down, so they were always back-face culled). Idle forward draws by the table above: 63 -> 20 after iterations 5 and 6. Correction: the baseline said 34 minor lines and 36 grid draws, the code had 32 and 34. Draw order kept: opaque draws sort by material id, highest first, and the same two materials are created in the same order, so the centre lines still win where they cross minor lines. The whole grid is now culled as two arena-sized boxes instead of per line, which only matters when the arena is off screen. Tests 418 -> 426. Not seen in a browser. |
| 7 | (f3) Low-polygon particle sphere | Triangles per particle 512 -> 160 (-69%), vertices 289 -> 99, vertex size 40 -> 24 bytes (no UV sets). By the baseline's particle counts: one fireball in flight about 10000 -> about 3900 triangles (15-20 particles at 160 plus the unchanged 1024 of core and aura), impact burst 4608 -> 1440, death explosion 12288 -> 3840. Draw calls unchanged. Look: the radius is 0.5082 instead of 0.5 so the area covered on screen from the rest camera matches the primitive within 0.2% (computed in the test; it would be 3.2% less uncorrected), and the outline is within 5% of the radius of a true circle, under half a pixel for the largest particle (about 14 pixels wide at 1080p). Checked on a headless engine app in a test: `render.material`, enable/disable and the shared mesh's reference count behave as with the primitive. Tests 426 -> 433. Not seen in a browser. |
| 8 | (f2) Shared particle materials | `material.update()` calls per frame from pooled particles: about 20-40 during a fireball or a dash -> 0. Each of those made the engine rebuild the whole uniform set of the material on the next render (about 15 parameter writes plus a closure per material). Materials alive with all three pools full: 120 -> 2. Engine detail found on the way: assigning a different colour to `diffuse` or `emissive`, or moving `opacity` between exactly 1 and anything else, marks the material's shader dirty, so every reused puff (new random tone) and every spark (opacity 1 -> below 1 on its first fade step) also threw away its shader variants and went through the shader lookup again; that is gone too. Consecutive particles now share a material, so the renderer skips the material bind between them. Draw calls and triangles unchanged. Look: the shader is the same (the standard material's shader options do not read any of the four values) and the uniforms are bit for bit the ones a material of its own uploads, checked against the engine in a test. Tests 433 -> 442. Not seen in a browser. |
| 9 | (j) Hidden player layers removed | Per player: forward draws 4 -> 2, TAA depth pre-pass draws 3 -> 2 (the blended glow shell was not in the pre-pass, the opaque edge box was), shadow draws unchanged at 1. With two players that is 6 fewer draw calls per frame on the default preset, 48 fewer triangles in the forward pass, and 4 fewer materials and entities. Idle forward draws by the baseline table: 20 -> 16. No pixel changes: measured on the engine's null device, the body's world box has half extents 0.25 while a 0.65 scale child (the glow shell) has 0.1625, and the 0.52 scale edge box works out to 0.13 the same way, same centre and rotation, and the body is opaque and writes depth. A new test fails if a child box that does not reach outside the body is ever added again. The same test file pins the player light: one omni per player, range 6, no shadow casting (part of item d). Tests 442 -> 448. Not seen in a browser. |
| 10 | (m) Clustered lighting settings | Measured on the engine's null device with both player lights: cluster data cleared and uploaded per frame 76500 -> 4800 bytes (texture 510x150 -> 80x60, cells unchanged at 10x3x10). Fragment shader the engine generates for a lit box under the sun and one omni light: 26318 -> 23374 characters, 765 -> 711 non-empty lines, sampler uniforms 4 -> 3 (the shadow atlas is gone, so one texture bind less per material), and one branch less per omni light per pixel. The sun's shadow lookup is still in the shader, checked in a test. Limit: more than 16 omni lights overlapping one cell would lose the extra ones there; a test puts both players and 12 fireballs on one spot (14 lights in a cell) and all are kept. Lights, draw calls and triangles unchanged. Tests 448 -> 455. Not seen in a browser. |
| 11 | (n) Canvas without depth, stencil and alpha | Canvas memory by the context options: 8 -> 4 bytes per pixel (a packed depth + stencil buffer less), so 16.6 MB -> 8.3 MB at 1920x1080, and one buffer less for the browser to clear after every presented frame. The canvas is declared opaque, so the browser does not have to blend it over the page. Checked on the engine's null device with the real scene, a map, both players and a fireball, on all three presets: the only passes that write to the canvas are the compose quad and the engine's pass for the UI layer, which holds 0 mesh instances, and the scene's forward pass goes to a target with its own depth buffer. Draw calls, triangles and lights unchanged. Look: none expected, the page behind the canvas is black (pinned by a test) and premultiplied alpha over black is the colour itself. Not checked: how much a real browser gains from an opaque canvas, that depends on its compositor. Also in this iteration, closed (d) and (e3) and rejected the floor as a non-caster by analysis, see "Ideas rejected". Tests 455 -> 464. Not seen in a browser. |
| 12 | (h2) Title transforms written on change only | Counted in a test on a fake DOM: `style.transform` writes by the title over 100 frames with a still mouse 200 -> 0 (after the first frame, which writes both once). A frame with a mouse move writes 1 (the container) instead of 2, a frame of the 0.5s skill-use hop still writes 2. `window.innerWidth/innerHeight` reads per frame 2 -> 0. The strings written are built by the same expressions as before, so the title's pose is unchanged. Not measured: what a write costs in a real browser. The title has `will-change: transform`, so each write was a style recalculation plus a compositor update, not a repaint; the gain is main-thread time on frames where the mouse rests, and none while the player is aiming. Also read in this iteration with no change needed: the three custom shaders and the slash, fireball and aura materials are already shared per kind with per-draw parameters, and the per-snapshot garbage that is left (decoded player objects, one `Set` in the health bars) is a few hundred bytes. Tests 464 -> 468. Not seen in a browser. |
| 13 | (g) Shield drawn as a wedge | Share of the sphere surface that is rasterised and shaded while a shield is up: 100% -> 36.7% (a wedge of 132 of 360 degrees, pole to pole), so about 63% fewer shield fragments, each of which ran the hex grid (2 `mod`, 1 `sin`), the fresnel `pow` and 3 `smoothstep` before being discarded. This does not depend on how a driver handles `discard`, the triangles are simply not there. Triangles per shield 512 -> 240, vertices 289 -> 153, vertex size 40 -> 24 bytes (no UV sets), one mesh shared by both shields. Fragment shader: varyings 5 -> 4, `normalize` calls 4 -> 3. Why nothing visible is lost: the shader keeps a pixel only if the cosine of its angle from the facing is above `uConeCos + cellJitter - lineJitter - 0.06`, which is at least `cos(50 deg) - 0.075 - 0.06 - 0.06 = 0.448`, so nothing further than 63.4 degrees from the facing is ever drawn; the wedge reaches 66 degrees. A test replays that formula over the whole open/close animation. The three numbers are now named constants shared by the shader and the mesh, so changing one moves the bound with it. Look: the pattern and the cone test read world-space directions, so they do not turn with the mesh. What does change: the outline is a polygon that now turns with the player and has a finer longitude step (16.5 instead of 22.5 degrees), so the rim can move by up to about 0.014 world units (2% of the 0.7 radius), around one pixel at 1080p. The blend order is unchanged: the mesh keeps the bounding box of the whole sphere, so it sorts from the player's position as before (checked on the engine's null device, together with the turn of the mesh for several facings). Draw calls and lights unchanged. Tests 468 -> 479. Not seen in a browser. |
| 14 | (k), (f), (h) Per-snapshot UI work | Counted in a test on the engine's null device and a counting fake DOM: health bar transform writes over 100 snapshots with both players standing still 600 -> 0; a snapshot in which one player moved writes 2 (that player's background and fill) instead of 6; a health change writes 2 (fill size and fill position). Read from the engine: every `setPosition` or `setLocalScale`, even with the value the entity already has, marks the entity dirty, so its world matrix and the mesh instance's bounding box were rebuilt for all 4 bar boxes after every snapshot. Allocations per snapshot in `ui.js`: 1 `Set` and 2 closures -> 0. DOM writes per idle snapshot: 0 (already the case, now pinned). The bars end up at the same positions and sizes as before, checked over a sequence with movement, damage, death and respawn. Draw calls, triangles and lights unchanged. The saving is small: main-thread time only, and only while players stand still. Tests 479 -> 485. Not seen in a browser. |
| 15 | (i) Fireball rigs reused | Built and destroyed per shot once the pool is warm: 3 entities, 2 render components with a mesh instance each and 1 light component -> 0. Each of those destroys also took the mesh instances out of the layer's draw lists and the light out of the scene's light list, and each build put them back; a parked rig is disabled, which does the same list work but allocates nothing. Checked on the engine's null device: a parked rig has no mesh instance in the frame's visible list and its light is not counted in `app.stats.scene.lights` (so idle draw calls and lights are what they were), a reused rig carries the new owner's four core uniforms, aura material and light colour and a fresh flicker seed, two fireballs in flight never share a rig, and leaving the room leaves no rig and no light behind. Draw calls, triangles and lights while a fireball flies are unchanged. The saving is small: a fireball spawns at most about once every 1.5 seconds per player, so this removes a short burst of allocation and component set-up on the frame a shot appears, not steady per-frame cost. Tests 485 -> 491. Not seen in a browser. |
| 16 | (o) Shader warm-up | Counted on the engine's null device with the real scene and post-processing (the engine reports every program it has to build): shaders first built during a fight, after both players are on screen, 4 -> 0 on all three presets. The four are the shield, the fireball core, the slash crescent and the unlit additive material shared by the fireball aura and the fire particles; the dash ghost and the death explosion already got the program of the boundary walls. They are now built in the first frame of the app instead, so the cost is moved to the start, not removed. Not measured: how long each compile takes, that depends on the browser and the driver, so no stall time is claimed here. What the warm-up draws: 30 meshes for one frame (fireball core and aura, a trail puff, a dash ghost, 24 explosion particles, a slash, a closed shield) at (0, -5, -4), inside the view and behind the floor from the rest camera and from anywhere the camera follow can take it (computed in the test). After that frame the explosion, slash and shield are freed and the fireball rig, the puff and the ghost sit in their pools, so the first real shot and dash build no entity either. Lights: the fireball light is on for that one frame, 4.5 units under the floor with a range of 1.2. Steady-state draw calls, triangles and lights unchanged. Tests 491 -> 498. Not seen in a browser. |
| 17 | (p) Frame budget bench and test | No render change. First measured numbers of the run (null device, see "Frame budget"): idle draws per frame 17 / 26 / 44 on low / medium / high, busiest fight 100 / 109 / 127 on average with peaks of 111 / 120 / 139, lights 3 idle and 5 in the fight (3 on low). JavaScript time per frame 0.03 ms idle and 0.10 ms in the fight on `high`. The idle numbers are pinned pass by pass in `client/test/frame-budget.test.js`. Tests 498 -> 505. Not seen in a browser. |
| 18 | (h3) Canvas layout measured on resize only | Counted in a test on a canvas that counts its layout reads: over 200 mouse moves and 200 aim refreshes, reads of `clientWidth`, `clientHeight` and `getBoundingClientRect` 1000 -> 0 (after the first 3). In the game that was 2 reads per rendered frame, 2 per snapshot and 1 per mouse event (a gaming mouse sends up to 1000 a second). The values returned are the same ones, so aiming and the labels are unchanged; a resize, a browser zoom or a change of the canvas box drops the cached values, and a canvas that has no layout yet is not cached. Not covered: a canvas that moves without changing size and without a window resize, which the page cannot do today (the canvas fills the window and everything else is `position: fixed`). Not measured: what a read costs in a real browser. It is free when the layout is clean and a forced style and layout pass when something was written since the last one, which is the case on frames where the HUD text or a name label changed; the page is small, so expect a small main-thread saving, not a visible FPS change. Draw calls, triangles and lights unchanged. Tests 505 -> 514. Not seen in a browser. |
| 19 | (q) Brightness of the presets without bloom | No change on the default preset (`high`): pinned by a test, its compose pass has no grading and its bloom is as before. `medium` and `low`: the compose shader gets the engine's grading block with contrast 1, saturation 1 and a white tint, which is one multiply of the scene colour by the brightness before tone mapping; draw calls and passes unchanged (17 and 26 idle, the frame budget test still passes). The factor is `1 + 0.1 * levels`, with the level count the default preset's bloom chain has in the same window: 1.8 at 720p, 1.9 at 1080p, 2.0 at 2160p. The level formula is checked against the chain the engine really builds at 7 canvas sizes on the null device. `low` renders at 0.75 of the size, where a chain would be one level shorter, and is given the count of the full-size window. The factor is recomputed on a canvas resize and written only when it changed. By the maths, not by eye: before, an evenly lit area on `medium` had 1/1.9 = 53% of its pre-tone-mapping value on `high` at 1080p; now it has 100%. What does not match: bloom adds the blurred surroundings, a multiply scales the pixel itself. So anything brighter than its surroundings (player bodies, grid lines, fireballs) comes out brighter than on `high` and anything darker (the background beyond the arena, shadows) comes out darker, which is more contrast than `high` has and no glow around bright things. A rough estimate for a body with a pre-tone-mapping value of 1.0 on a floor of 0.1: about 1.2 on `high`, 1.9 on `medium` now, 1.0 before; the tone mapping curve flattens that to roughly 0.84, 0.91 and 0.80 on screen. Tests 514 -> 524. Not seen in a browser. |
| 20 | (r) Pixel budget for `low` and `medium` | Default (`high`): unchanged in every window, pinned by a test. Pixels rendered per frame in a 3840x2160 window (display ratio 1): `low` 2880x1620 = 4.67M -> 1920x1080 = 2.07M (0.44x), `medium` 3840x2160 = 8.29M -> 2560x1440 = 3.69M (0.44x). In a 3440x1440 window: `low` 2580x1080 = 2.79M -> about 2226x932 = 2.07M, `medium` 4.95M -> about 2968x1242 = 3.69M. Every full-screen pass and every fragment shader scales with that number. Windows of 2560x1440 CSS pixels or less render exactly what they did on every preset (checked for 7 window sizes). Checked on the engine's null device: the canvas the engine makes from the lowered ratio is within the budget for 12 window sizes, loses under 1% of it to rounding and keeps the window's shape. Aiming and name labels do not depend on the ratio (iteration 3). The brightness that stands in for bloom (item q) is worked out from the lowered ratio, so it still matches what `high` shows in the same window (2.0 in a 3840x2160 window, checked). The `?perf=1` overlay shows the lowered ratio after the `@`. Look: on those large windows the picture of `low` and `medium` is upscaled more than before, so it is softer; that is what the presets are for. Also checked in this iteration, no change needed: the health and cooldown bars of `ui.js`, the obstacles and the players ask the engine for no new shader when they first appear (counted on the null device with the real scene on all three presets: 0 after the first frame), so the warm-up of item (o) has no gap there. Tests 524 -> 534. Not seen in a browser. |
| 21 | Regression review, first pass | No render change. New `client/test/default-look.test.js` pins the default preset's sun, ambient light, camera, post-processing, shadow casters and receivers, static colours and player lights on the engine's null device (9 tests). `npm run bench` re-run: idle 17 / 26 / 44 draws and fight peaks of 111 / 119 / 137 on low / medium / high, JavaScript 0.04 ms idle and 0.10 ms in the fight on `high`, the same as iteration 17. Build: overlay chunk 0.92 kB, separate. Tests 534 -> 543. Not seen in a browser. |
| 22 | (i2) Slash crescents reused | Built and destroyed per slash once the pool is warm: 1 entity, 1 render component and 1 mesh instance -> 0. Counted in a test on the engine's null device: both players slashing every 0.25 seconds for 10 seconds (80 slashes) build 6 crescents in total instead of 80, and none after the first second. A parked crescent is disabled and is in no layer's visible list (checked), so idle draw calls are what they were; `npm run bench` gives the same 17 / 26 / 44 idle draws. Look: a reused crescent that was the other player's and mid-fade is compared field by field with one built new for the same slash (position, scale, facing, both colours, the three animated uniforms) and is identical, at spawn and after the next frame. A crescent is still disabled while its uniforms and pose are written and is switched on last. The saving is small: it removes a short burst of allocation and scene-graph and draw-list set-up up to about 8 times a second in the busiest fight, and the garbage of the destroyed ones, not steady per-frame cost. Limit: the warm-up's own crescent is freed, not parked, because an existing test pins that the warm-up leaves no slash entity behind, so the first real slash still builds one entity (no shader, that is warmed). Tests 543 -> 550. Not seen in a browser. |
| 23 | (f4) Network path without copies | Counted by reading the code and pinned in a test on a fake stream. Per received snapshot (60 a second), typed arrays allocated by the framing: 3, each with a copy of the bytes (about 80 to 150 bytes for a 1v1 snapshot) -> 1 view and no copy, when the chunk holds whole frames, which is what a snapshot per tick gives; a chunk that ends inside a frame costs one copy of the tail and one join with the next chunk, as before. Arrays built for the decoder's finite checks: 2 per snapshot plus 1 per projectile and event -> 0. Per rendered frame: 1 input object -> 0, and per send (every 16 ms) 1 queue array -> 0. Together about 6 short-lived objects less per 60 Hz tick. The frames delivered are the same for every way of splitting the stream into chunks (a test feeds one stream in chunks of 1 to 13 bytes and whole). Two edge cases behave differently, both only on a broken or closing connection: a length prefix with the top bit set is read as unsigned (it used to become a negative length), and a handler that drops the connection stops the delivery of the frames behind it in the same chunk. The bytes sent and the protocol are unchanged. The saving is small: less work for the garbage collector, no change to draw calls, triangles or lights. Not measured: garbage collector pauses in a browser. Tests 550 -> 561. Not seen in a browser. |
| 24 | (s) Slow frame count in the overlay | No render change and nothing on the default path: the code is in the `?perf=1` chunk (0.92 -> 0.96 kB) and the pure sampler. Per frame the sampler does one more comparison and allocates nothing. Checked in tests: a 250 ms frame among 119 steady ones leaves p95 at 16.7 ms and is counted; a frame of exactly 1.5 medians is not slow and one of 2 medians (one missed refresh) is; the count is relative to the display rate (a 16.7 ms frame is slow at 144 Hz); frames before the first half-second summary (page start, including the warm-up frame) and pauses over a second are not judged; with no slow frame the overlay text is what it was. Limit: on a display without vsync or under a load that makes frame times swing by more than 1.5 times, the count climbs steadily and says little. Tests 561 -> 570. Not seen in a browser. |

## Ideas rejected

- Using the engine's `MiniStats` for the overlay: it pulls in its own render pass, textures and a graph per stat, so it changes the draw call count it reports, and it does not show p50/p95.
- Reading `app.stats.frame.triangles` for the triangle count: always 0 in the production engine build, which is the one that ships.
- Setting `maxPixelRatio` to 1.5 by default (candidate a): the client never raised the engine default of 1, so 1.5 would increase the pixel count on HiDPI displays instead of capping it, and it would break mouse aiming until `input.js` is changed.
- Tightening `shadowDistance` below 30, statically or per frame (candidate b): the far arena edge is 27.6 deep at rest and 31 with the camera following, and a per-frame value makes shadow edges crawl (see "Shadow reach").
- Fewer bloom blur levels, or no bloom on the default preset (candidate c): the bloom texture is the sum of all levels, so each level carries about 0.1x of the local average colour and removing any of them darkens the picture visibly (see "Post-processing cost").
- Turning TAA off by default, or swapping it for MSAA (candidate c): TAA is the only anti-aliasing in use, and MSAA would look different (no temporal smoothing of the thin grid lines) at an unknown cost.
- Engine batch groups for the obstacles (candidate e): the batcher builds the same kind of merged mesh at runtime but keeps the hidden faces and needs a batch group registered on the app; a mesh built by the client is simpler and is rebuilt only when the server's map changes.
- A shorter player light range (candidate d): the omni lights use linear falloff, brightness `(range - d) / range`, so a range of 5 instead of 6 makes the floor 2 units from a player 10% darker (0.60 instead of 0.67), not just the outer rim. Any tighter range is a visible change of the look.
- Merging the four boundary walls into one mesh (e3): the walls are blended and still write depth, and the engine sorts blended draws back to front by the centre of each mesh. Four walls sort as four objects (the far wall first, the near wall close to last); one merged mesh would sort as a single object at the arena centre, so everything see-through on the far half of the arena (fireball particles, dash ghosts, shields, slashes, health bars) would be drawn before the far wall instead of after it. The shield and the slash do not write depth, so the far wall would then be blended over them. Keeping the order needs two or three meshes and a custom sort, for a saving of 3 draw calls.
- Taking the floor out of the sun's shadow pass (found in iteration 11): nothing is below the floor, so its shadow is never seen, and it is the largest thing in the shadow map. But the engine fits the shadow camera's depth range to the bounding box of the casters (plus 0.1), and the shadow lookup does not clamp the depth of a receiver outside that range. With the floor as a caster the range always covers the whole floor. Without it the range would only cover the players and obstacles, and floor pixels past the far end of it would compare against the cleared depth and could turn fully shadowed. That cannot be ruled out without looking at it in a browser, and the saving is 1 depth-only draw.
- Non-clustered (forward) lights instead of clustered lighting: the light data would come from uniforms instead of texture fetches, but the engine then compiles a new shader variant for every number of lights on screen, so the first fireball, the second fireball and so on would each cause a compile hitch in the middle of a fight.
- Drawing the fire particles and dash ghosts with hardware instancing (iteration 17): it would take the busiest fight from about 105 forward draws to about 20. But the measured JavaScript cost of that whole frame is 0.1 ms (see "Frame budget"), so the most it could save is a few hundredths of a millisecond of engine time plus the WebGL calls of about 85 small draws. Against that, the standard material has no per-instance colour, opacity or glow, so it needs a custom shader that has to match the lit dash ghost exactly, and the engine sorts an instanced mesh as one object, which changes how the blended ghosts sort against the walls, shields and slashes. Too much risk to the look for a saving that cannot be seen.
- Quantising the HUD ring's `stroke-dashoffset` (candidate h): the ring is 201 SVG units long and drawn at 52/80 scale, so about 131 CSS pixels. A 3 second cooldown at 60 snapshots per second moves it 0.73 pixels per snapshot and a 7 second one 0.31 pixels. A step small enough not to show (a quarter of a pixel) would skip no write at all; a half pixel step would skip none for fire and 38% for dash and shield, and a whole pixel would make the 7 second rings advance in visible steps about 19 times a second.
