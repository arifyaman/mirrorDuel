# mirrorDuel Improvements

Living checklist for cosmetic, performance, feel and code-quality work.
Mechanics, balance numbers, controls and the wire protocol are off limits (see AGENTS.md).
One item is implemented per iteration, and new ideas are appended as they come up.

## Done

- [x] Scene: share one material across the 34 minor grid lines, the 4 boundary walls and all obstacle cubes instead of cloning one per entity (fewer materials and shader variants, and no more leaked obstacle materials on every reconnect).
- [x] Server: first test suite, covering `config/map.go` (PNG luminance/alpha thresholding, load errors, shipped default map keeps spawns clear, tile-center formula, LSB-first bitmask packing, `Default()` empty arena).
- [x] `ui.js` health bars: fill colour is only written (and `material.update()` only called) when the green/yellow/red band changes instead of every snapshot, band thresholds and colours are named constants, and the per-bar materials are now destroyed with the bar instead of leaking.
- [x] `game.js` hot path: no more per-frame camera-position objects, per-snapshot `players.map(...)` position array or per-player `_prevCooldowns` records (now mutated in place); removed the `[CLIENT HIT]` / `[DEATH]` console logging from the snapshot path and fixed the mis-indented constructor line.
- [x] `game.js` snapshot tracking: remembered health and cooldowns are now cleared on every join and disconnect (`resetSnapshotTracking()`), so values from a previous room can no longer cause a false hit flash, death explosion, skill sound or a stuck "dead" input lock; a player seen for the first time is seeded from its current cooldowns instead of zero, so joining mid-cooldown plays no phantom skill sound.
- [x] Server: `network/protocol_test.go` pins the wire layout byte-for-byte (message/event type values, 37-byte player and 32-byte projectile records and their field order, embedded events, `ROOM_CREATED` with multi-byte names and the obstacle bitmask, PING/PONG incl. the optional ping extension, `PLAYER_INPUT` and `JOIN_ROOM` decoding with short/overrunning payloads).
- [x] HUD: each skill icon pops and glows once in its skill colour the moment its cooldown reaches zero (Web Animations API, no scale under `prefers-reduced-motion`), and a ready icon is no longer rewritten to the DOM on every snapshot.
- [x] Camera shake on hits: a short (0.24s) quadratically decaying wobble, full strength when the local player is hit, 40% when the opponent is hit, double on a death; skipped under `prefers-reduced-motion`. The offset is added only for the rendered frame and removed at `frameend`, so the follow lerp and the mouse aim raycast never see it.
- [x] Shield and fireball shaders: dropped the custom `uCameraPos` uniform in favour of the engine's built-in per-camera `view_position`, removing one uniform, the camera-position plumbing through `game.js`/`physics/index.js`, and a fresh array per shield and per projectile every frame; `uPlayerPos` now reuses one array per shield, the per-snapshot `playerPos` object is mutated in place, and a destroyed shield frees its material.
- [x] Shield shader: the four never-changing uniforms (`uHexScale`, `uLineWidth`, `uFresnelPower`, `uPulseSpeed`) are GLSL constants, the dead hit-ripple branch (`uHitTime` was never driven, so it always evaluated to zero) is gone, the per-fragment `cos()` of the cone angle moved to the CPU (`uConeCos`), two redundant `normalize()` calls were dropped, and both players' shields share one `uniqueName` so the program is compiled once instead of twice. Shader sources are module constants instead of being rebuilt per shield.
- [x] Server: `room/game_session_test.go` covers the duel rules through `TickStep()` (same-skill-only mirror halving, fire/dash/shield heal with no overheal and no heal on slash, projectile damage + knockback split and max-reach expiry, shield front cone vs behind, one perfect-block free shot per activation, dash evasion, dash distance and floor clamp, no skills mid-dash, shield active duration, slash range/cone/shield/dodge table, obstacle blocking for projectiles and movement, strafe speed, dead players ignoring input, `Reset()`); room package statement coverage is 66.7%, the rest being `room_manager.go`.
- [x] Low-health vignette: a red edge glow on the local player's screen once their health enters the red health-bar band (under 30%), deepening as health falls and breathing slowly (no breathing under `prefers-reduced-motion`); the centre stays clear, it is hidden when dead or healed back up, the DOM is only written when the quantised strength changes, and it is removed with the HUD on disconnect.
- [x] Slash crescent: every slash now reuses one cached crescent mesh and one shared material, with `uTime`/`uSweep`/`uAlpha` and the two colours set per mesh instance, so a slash no longer builds and destroys a vertex buffer, an index buffer and a material (previously up to 4 per second with both players slashing). The shader sources are module constants, the two integer `pow()` calls (rim `v^4`, streak `s^6`) are plain multiplies folded into one colour add, and `onSlashEvent` reuses a scratch `Vec3`.
- [x] Server: `config/config_test.go` pins every balance number in `Default()` (movement, knockback, health, heal, and the projectile/dash/shield/slash tables), the default ports, and that each `Default()` call returns independent data, so an accidental balance edit fails the test run. It pins the values in code (`MaxReach` 13, `PerfectBlockWindow` 0.35), which differ from AGENTS.md; the doc fix stays open below.
- [x] Particle effects are frame-rate independent: explosion, dash ghost, fire trail, fire spark and fire impact updates now take the real frame `dt` instead of assuming a fixed `0.016` step, and their per-frame drag (`0.96`/`0.94`/`0.9`) and spark gravity are scaled by the number of 60Hz reference frames elapsed. At 60Hz the motion is unchanged; at 120Hz+ particles no longer fly twice as far and at 30Hz they no longer stall. `dt` is capped at 50ms so a hitch cannot fling particles away.
- [x] Fireball timing: the client's server-time estimate lives in a small pure module (`client/src/sim-clock.js`) that unwraps the u16 snapshot tick, so fireballs no longer freeze at their spawn point for about 1.5s each time the server tick wraps (every 65536 ticks, about 18 minutes of room life), and the first snapshot of a room adopts the server time at once instead of easing toward it from zero (which hid fireballs for the first 1.5s after joining a long-lived room). A stall of more than 0.25s snaps instead of crawling. The duplicated `DT` constants are gone, and the client has its first unit tests (`npm test`, plain `node --test`, 8 cases incl. the wrap). Client only, no wire change.
- [x] Ping readout: formatting and colour bands live in a small pure module (`client/src/ping-display.js`, unit tested), the two DOM elements are looked up once, and text/colour are written only when the rounded value changes instead of every frame; the colour band is now decided on the rounded number so it always agrees with the text. `onSnap()` also stopped allocating a `names` object, two cooldown arrays and a `find` closure per snapshot.

## Shaders / VFX

- [x] Deduplicate the per-player colour tables into one shared palette module (`client/src/palette.js`: body, glow, light, shield, slash and DOM hex colours; used by `players.js`, `game.js`, `ui.js`). Also stops `applyPlayersLogic` allocating six `Color` objects per snapshot. Covered by `client/test/palette.test.js`.
- [ ] Move the fireball colours (`FIRE_CORE_PALETTE` in `projectiles.js`) into `palette.js` too, keeping the `Color` objects for aura and light built once at module load.
- [x] Skill accent colours (fire, dash, shield, slash hexes) live in one frozen table (`client/src/skill-colors.js`), used by the HUD rings/icons/ready pulse in `ui.js` and the four skill sections of `help-modal.js`; same colours as before. Covered by `client/test/skill-colors.test.js`.
- [ ] The world-space slash cooldown bar in `ui.js` (`_createSlashCooldownBar`) uses its own colour; check whether it matches `SKILL_COLORS.slash` (`#44ffee`) and derive it from the shared table if so.
- [ ] The HUD key labels and `SKILL_NAMES` in `ui.js` and the key/name pairs in `help-modal.js` are two copies of the same skill list; fold key, name and colour into one skill descriptor table in `skill-colors.js` (renamed to `skills.js`).
- [ ] The win/lose banner hexes in `ui.js` (`#ff2244` / `#00ff88`, each repeated three times in one template string) should be two named constants.
- [ ] `createExplosion` takes a hex string and parses it per death; pass the palette RGB triple instead and drop the hex parsing.
- [x] `applyPlayersLogic` no longer does per-snapshot busywork: the body material is rewritten and `update()`d only when the flash state changes (pure `flashState()` in `client/src/physics/player-flash.js`, unit tested), the edge overlay and forward indicator materials are no longer re-set to their creation values every snapshot (no `children.find` closure, no `new Color`, two fewer `update()` calls per player), `_prevPlayerPos` reuses one object per player, and the stale-entity sweep no longer builds a `Set` and an id array. Flash timings and intensities are named constants.
- [ ] Verify in a browser that the hit flash (250ms), the perfect block flash (400ms, teal) and the return to the body colour still show on the player box now that the material is only updated on a state change.
- [x] `players.js`: a hit flash that follows a perfect block flash no longer keeps the teal emissive colour. Every flash state now names both its colour and its intensity through the pure `flashEmissive()` / `flashIntensity()` in `player-flash.js` (unit tested), so the hit flash is always the player's own colour.
- [ ] Verify in a browser that a hit landing within 250ms after a perfect block flash ends shows in the player's own colour (red or blue), not teal.
- [ ] Hit flash: the body emissive is the dark body colour (`PLAYER_PALETTE.body`) at intensity 5; try flashing toward white (lerp body to white by about 50%) so a hit reads more clearly on the blue player, whose body colour is darker.
- [ ] Flash transitions are hard steps (on, then off); ease the intensity back to idle over the last 80ms, quantised to a few steps so the material is still not updated every snapshot.
- [x] `players.js`: the player point light is no longer repositioned every snapshot. It is a child of the player entity, placed once at a local offset that gives the same +0.8 world height (the player box is scaled 0.5, so the local offset is 1.6; checked with a `GraphNode` in node). The `playerLights` map is gone, the light height, range, default intensity and player scale are named constants, and the player position is set once per snapshot instead of twice during a hurt bounce. One visible difference: the light now rises with the hurt bounce instead of staying at the server height.
- [ ] Verify in a browser that the player light pool on the floor looks the same as before (same size and brightness under each player) and that it rising with the hurt bounce reads as natural.
- [ ] `players.js`: `createGlowingPlayer` still has unnamed look constants for the glow (3.0 intensity, 0.6 opacity, 0.65 scale), the edge overlay (2.0, 0.52) and the indicator (colours, 1.5, scale and offset); name them.
- [ ] `players.js`: `indicatorEntities` is only used to set `indicator.enabled = true` every snapshot, while AGENTS.md says the forward indicator is for the opponent only; decide which is intended, then enable it once at creation and drop the map.
- [ ] `players.js`: the dash ghost threshold `0.28` (units moved per snapshot) is frame-rate dependent in spirit (snapshot-rate); name it and derive it from dash speed vs. walk speed.
- [ ] Improve red/blue contrast for colour-blind readability (shift blue toward cyan, red toward orange in emissive only).
- [ ] Replace the 36 grid-line box entities with a single floor material that draws the grid procedurally.
- [ ] Give the boundary walls an animated energy shimmer.
- [x] Shield shader: `uPlayerPos` equals the shield entity's world position; derive it from `matrix_model[3].xyz` in the vertex shader and drop the uniform.
- [ ] Verify in a browser that the shield cone still opens toward the facing direction and follows the player while moving and dashing, now that the cone centre comes from the model matrix instead of `uPlayerPos`.
- [x] Shield shader: `uPlayerAngle` was only used for `sin`/`cos` per fragment; the facing is now uploaded as a `vec2 uFacing` computed once per frame on the CPU into a reused `Float32Array` (as done for `uConeCos`).
- [ ] Verify in a browser that the shield cone still points along the facing direction with `uFacing` (same orientation as before for all four quadrants of the angle).
- [ ] Shield shader: `normalize(vOffsetXZ)` and `normalize(vNormalObj)` run per fragment on a unit sphere; check whether the interpolation error is small enough to drop one of them or fold the cone test into the vertex shader as a varying dot product.
- [ ] Shield: the sphere is a root entity repositioned every frame from `sd.playerPos`; parent it to the player entity (as done for the player light) and drop `playerPos` and the per-frame `setPosition`, checking that the hurt bounce offset is acceptable.
- [x] Shield open/close timing in `updateAllShields` hard-codes the 7s cooldown and 1s duration; name them in one client constants table next to the HUD maxima.
- [ ] Verify in a browser that the shield fresnel and fireball hotspot look identical with `view_position` (also during camera shake).
- [ ] Shield block ripple: drive a real hit ripple from `EVENT_SHIELD_BLOCK` (bright ring expanding from the impact direction across the cone), replacing the dead `uHitTime` branch that was removed.
- [ ] Shield shader: the cell hash (`fract(sin(dot(...)))`) is only used for brightness and edge jitter; try a cheaper hash without `sin` and compare the look.
- [x] Shield: `uTime` kept growing for the whole session (even while the shield was down), so the scrolling hex UV would lose float precision over long sessions; the pattern clock now restarts each time the shield is hidden, so it never exceeds one activation (a wrap was rejected: the cell hash is not periodic, so the cell brightness would pop at the wrap).
- [ ] Verify in a browser that the shield pattern looks right now that every activation starts at `uTime = 0` (same hex layout and a pulse that rises from 0.92 to 1.0 over the second); if it reads as too uniform, seed the start time per activation.
- [ ] Fireball and slash materials: check whether they also use per-id `uniqueName`s or rebuild shader strings per spawn, and share one program the same way.
- [x] Shield: the sphere is now disabled (`entity.enabled = false`) whenever the cone fraction is 0 (first frame of opening, end of the close) instead of drawing it and discarding every fragment.
- [x] Shield cut short by the mirror mechanic: checked the server, which derives the active window from the same remaining cooldown, so the opponent raising a shield really does end mine (client and server agree; now pinned by `TestMirrorShieldEndsOpponentsActiveShield`). The visual used to vanish in one frame; it now collapses from its current opening over 0.1s (`SHIELD_COLLAPSE_DURATION`, `nextShieldConeFraction`), also on death, and keeps following the player while it does.
- [ ] Verify the shield collapse in a browser: when the opponent raises a shield while mine is up, mine should snap shut in about 0.1s (clearly faster than the normal 0.3s close) and a shield that ends normally should look exactly as before.
- [ ] Shield cut short: add a cue that tells the player why the shield ended (short downward-pitched blip, or a brief flash of the shield HUD ring), detected as an active shield whose cooldown dropped by more than one snapshot's worth.
- [ ] AGENTS.md says the shield lasts 1 second but does not mention that the mirror halving ends it early; add one sentence to the Shield Skill section.
- [ ] `players.js`: the shield colour lookup (`playerPalette(p.id).shield`) runs every snapshot for every player but is only needed when the shield entity is created; move it inside the creation branch.
- [x] HUD: while the shield is up, its ring becomes a countdown of the active second (thicker, pale blue, draining from full, icon kept bright) and returns to the cooldown display when the shield drops or is cut short (`shieldActiveRemaining()` in `game-constants.js`, unit tested).
- [ ] Verify the shield-up HUD ring in a browser: full pale ring at activation, empty after 1s, then the normal blue cooldown ring at 1/7 with a dimmed icon; it must end at once when the opponent raises their shield.
- [ ] HUD shield ring: the switch from the drained active ring to the cooldown ring is a hard style step; add a short stroke/stroke-width CSS transition on the ring so it eases.
- [ ] HUD shield label shows the cooldown number during the active second; consider showing the active time left (e.g. `0.6`) or "UP" instead.
- [ ] HUD dash ring: mirror the same idea for the dash (0.333s) with a brief bright ring while the dash is in progress, derived from `DASH_COOLDOWN - dashCooldown`.
- [ ] `_updateCooldowns` writes `stroke-dashoffset` every snapshot for each cooling skill; quantise the offset to about half a pixel of arc and skip unchanged writes.
- [ ] Shield: `shieldConeFraction` steps at the snapshot rate; on displays above 60Hz advance the elapsed time locally between snapshots so the open/close animation is smooth.
- [ ] Verify the shared slash mesh/material in a browser: two overlapping slashes (one per player) must keep their own colour, sweep and fade.
- [ ] Slash crescent: AGENTS.md calls it an additive shader but the material uses `BLEND_NORMAL`; compare both in a browser and either switch the blend or correct the doc.
- [x] Slash crescent: the edge colour was always the default dark blue, even for the red player; each player now has a core/edge pair in `SLASH_COLORS_BY_PLAYER` (`game.js`), so the red slash fades into dark ember red instead of blue (blue is unchanged), and no colour arrays are allocated per slash.
- [ ] Verify the red slash edge colour in a browser (inner edge should read as dark ember red, not brown or muddy against the floor) and tune `SLASH_COLORS_BY_PLAYER[1].edge` if needed.
- [ ] Slash crescent: `spawnCrescentSlash` still carries default `coreColor`/`edgeColor`/`radius`/`arcAngle`/`duration` options that its only caller never overrides (apart from the colours); turn the unused ones into named constants.
- [ ] Slash crescent: `createCrescentMesh` builds JS arrays with `push`; the `thickness`/`segments`/`taperPower` options are never passed, so turn them into named constants.
- [ ] Dash ghosts, explosion, fire trail/spark/impact particles each create a `StandardMaterial` per particle and call `mat.update()` every frame to fade; move the fade to per-mesh-instance parameters on one shared material per colour, as done for the slash.
- [x] Dash ghosts and particles (explosion, fire trail, spark, impact) were destroyed without their per-particle materials; one `destroyParticle()` helper in `effects.js` now frees the entity and its material together at all eight teardown sites, so materials no longer accumulate over a long session (roughly 24 per death, 9 per fireball impact, plus every trail segment, spark and dash ghost).
- [x] Explosions, dash ghosts and slash crescents were not cleared on disconnect (only the fire particles were); `clearAllEffects()` in `effects.js` now empties all six effect arrays and is called from `Physics.cleanupPlayerEntities()`, so nothing from the previous room keeps fading over the empty arena.
- [ ] Verify in a browser that a disconnect in the middle of an explosion, a dash and a slash leaves the arena empty at once, and that the next slash after reconnecting still draws (the shared crescent mesh and material must survive the cleanup).
- [ ] `Physics.cleanupPlayerEntities()` now clears players, shields, projectiles and every effect; rename it to something like `clearWorld()` and drop the now-redundant `clearFireParticles` call inside `cleanupProjectiles`.
- [ ] `updateSlashes` calls `parent.removeChild` before `entity.destroy()` (destroy already detaches); remove the extra call there and in `destroyProjectile`.
- [ ] Verify in a browser that freeing particle materials leaves no visual glitch (no particle flashing default-white on its last frame) and that the material count stays flat after many deaths and fireballs.
- [ ] Verify the frame-rate independent particles in a browser at 60Hz and 120Hz+ (explosion spread, spark arc height, dash ghost drift should match the old 60Hz look).
- [ ] Explosion direction jitter uses `Math.random()` three times plus four trig calls per particle per change; precompute a small table of unit vectors and index it.
- [x] Effect arrays (explosions, dash ghosts, slashes, fire trails, sparks, impacts) are trimmed with an O(1) `swapRemove()` (`client/src/swap-remove.js`, unit tested incl. every removal pattern in a backward loop) instead of `splice(i, 1)`, so an expiring particle no longer shifts the rest of the array.
- [ ] Verify in a browser that swap-remove changed nothing visible: a long fireball trail and a dash ghost trail must fade in the same order as before (oldest first), with no particle skipped or frozen.
- [ ] `ui.js` and `players.js`: check the remaining per-snapshot loops for `splice`/`filter`/`indexOf` on live lists and use `swapRemove()` or in-place compaction where order does not matter.
- [ ] Fire trail: segments expire strictly oldest-first, so a ring buffer with a head index would avoid any removal work at all; measure whether the trail length makes it worthwhile.
- [ ] `effects.js`: the five particle update functions repeat the same `now`/`frames`/`step` preamble and expire-then-remove block; share one `forEachLive(list, dt, update)` helper.
- [ ] `effects.js`: `performance.now()` is read once per update function (six times per frame); read it once in `Physics.update` and pass it down.
- [ ] Pool the particle entities (dash ghosts, fire trail segments, sparks) instead of creating and destroying an entity per particle.

## Performance / Smoothness

- [ ] Audit `effects.js` for per-spawn material/mesh creation that is never destroyed (explosions, dash trails, slashes, sparks).
- [ ] Cap the number of simultaneously active dynamic point lights (players + projectiles).
- [ ] `ui.js` `_updateHealthBars` / name labels: stop allocating an `activeIds` `Set` per snapshot (mark-and-sweep with a generation counter instead).
- [ ] `ui.js`: slash bar and other HUD world entities likely leak their materials on `destroy()` the same way health bars did; audit and free them.
- [x] `physics` module: `cleanupPlayerEntities()` (run on disconnect) now goes through the same teardown as a single player leaving and also destroys shields and forgets hurt bounces, hit flashes, perfect-block flashes and last known positions. Before, a shield that was up at disconnect stayed frozen in the arena, and the stale last position spawned a stray dash ghost across the map on the next join. Player body/glow/edge/indicator materials and the projectile aura material are now freed with their entities.
- [ ] Health bars: share one background material across both players' bars.

## Feel / Juice

- [x] Soft audio tick when a skill comes off cooldown. (Fire, dash and shield each get a quiet sine blip at their own pitch, fired together with the HUD ready pulse through `UI.onSkillReady`; slash has none because of its 0.5s cooldown. Follows the mute button and master volume.)
- [ ] Verify the ready tick in a browser: it must be audible but clearly quieter than the combat sounds, and the three pitches must be easy to tell apart; tune `READY_TICK_*` in `audio.js` if needed.
- [x] Ready tick: skills that become ready in the same snapshot no longer play as one chord. (`AudioEngine.playSkillReady` keeps the audio-context time of the next free slot and delays a tick so two starts are at least `READY_TICK_STAGGER` = 40ms apart, in the order fire, dash, shield. A lone tick is never delayed. In practice this mostly happens on a room reset, since the mirror mechanic only halves the same skill.)
- [ ] Verify the staggered ready ticks in a browser on a room reset mid-cooldown: three ticks 40ms apart should read as a short arpeggio (1175, 880, 1319 Hz), not as noise; reorder the pitches to ascend if it sounds jumbled.
- [ ] HUD ready pulse: stagger the icon pulse by the same 40ms per skill (Web Animations `delay`) so the visual cue stays in sync with the staggered ticks.
- [x] `audio.js`: no sound is scheduled while muted. (`_tone`, `_noiseBurst` and `playSkillReady` return early through one `_silent()` check, so a muted session creates no oscillator, filter, gain or noise source at all, and a ready tick skipped while muted no longer reserves a stagger slot. Trade-off: a sound that started while muted is not heard if the player unmutes during it; the longest is the 0.7s death sound.)
- [x] `audio.js`: unit tests for node cleanup. (`onended` disconnects oscillator + gain for a tone and source + filter + gain for a noise burst; every sound is also checked to schedule something while unmuted and nothing while muted.)
- [ ] Verify in a browser that muting and unmuting mid-fight behaves as expected: silence at once on mute, the unmute click is heard, and the next combat sound plays normally.
- [ ] `audio.js`: the `play*` methods still each start with their own `if (!this.ctx) return;`, which is now redundant with the `_silent()` check in the building blocks; remove them (keep the one in `playSkillReady`, which reads the clock).
- [ ] `audio.js`: the mute state is only read from `localStorage` at construction; if two tabs are open, the second tab's mute button can show a stale state. Listen for the `storage` event or accept it and document it.
- [x] `audio.js`: the 1s noise buffer is built in the `AudioEngine` constructor (at game start-up) instead of on the first whoosh or impact in a fight. (`_createNoiseBuffer()` runs once when an audio context exists; `_noiseSource()` just reads the field. Covered by a unit test.)
- [ ] `audio-button.js`: check that the button's icon and `aria-pressed`/title reflect the muted state on load, and add a keyboard shortcut hint if one exists.
- [x] `audio.js`: `setVolume`/`setMuted` jumped `masterGain.gain.value` instantly, which can click; they now glide it with `setTargetAtTime` (`MASTER_GAIN_SMOOTHING`, settles in about 20ms), covered by 2 unit tests.
- [ ] Verify in a browser that muting in the middle of a long sound (death, perfect block) fades without a click, and that the unmute click sound is still clearly heard through the 20ms glide.
- [ ] `audio-button.js`: if a volume slider is ever added, `setVolume` writes `localStorage` on every input event; debounce the write.
- [x] `audio.js`: the stored volume is clamped to 0..1 on load, and the fallback is a named `DEFAULT_VOLUME` (0.6, unchanged). Covered by a unit test.
- [ ] Verify in a browser that the first dash and the first fireball impact of a session sound the same as later ones, now that the noise buffer exists before the first sound.
- [ ] `audio.js`: the noise loop always starts at sample 0, so every whoosh and impact uses the same noise; start each source at a random offset (`src.start(t0, Math.random())`) for a little variation.
- [ ] `audio.js`: the stored mute flag is read as `=== '1'` and the volume with `parseFloat`; wrap both `localStorage` reads and writes in a try/catch so a browser with storage blocked (private mode, strict cookie settings) still gets sound instead of an exception at start-up.
- [ ] `audio.js`: an `AudioContext` can still be `suspended` when the first sound is requested (no user gesture yet); check `ctx.state` and skip or resume instead of scheduling into a stalled clock.
- [ ] `test/audio.test.js`: the fake Web Audio context is useful beyond this file; move it to `test/helpers/fake-audio.js` once a second test file needs it.
- [ ] Ready tick: a room reset zeroes all cooldowns and currently plays up to three ticks at once; decide whether to suppress the cue on reset or replace it with one "round start" chime.
- [ ] `ui.js`: unit test `_updateCooldowns` edge detection (first draw never counts as ready, ready fires once per cooldown) with a small DOM stub.
- [ ] `audio.js`: `_tone` and `_noiseBurst` duplicate the gain envelope and cleanup code; share one envelope helper.
- [ ] Floating damage numbers on hit.
- [ ] Verify the low-health vignette in a browser (strength at 29% vs 5% health, breathing rate, stacking with the hit flash and the death label) and tune `LOW_HEALTH_*` in `ui.js` if it obscures the arena edges.
- [ ] Low-health heartbeat: a quiet low thump in `audio.js` synced to the vignette breathing, muted with the audio button.
- [ ] Tint the low-health vignette toward the local player's colour band instead of always red, or confirm red reads fine for player 1 (who is red).
- [x] `ui.js` `MAX_HEALTH = 100` duplicates the server `MaxHealth`; move it to the shared client constants table with the cooldown maxima.
- [ ] `showDeathLabel` uses a fixed 72px font; clamp it with `min(72px, 12vw)` so it fits narrow screens.
- [ ] Health bar: brief white "damage chunk" trail that shrinks toward the new value after a hit.
- [ ] Health bars: billboard toward the camera so they keep a constant apparent thickness when zoomed out.
- [ ] Check HUD and modals for readability at narrow widths (under 480px).
- [x] Dim the HUD skill icon (lower opacity / desaturate) while it is on cooldown so ready and not-ready read at a glance, not only via the ring. (Icon fades to 35% opacity while cooling and back to 100% when ready; ring, key label and text stay bright.)
- [x] HUD cooldown label: only write `textContent` when the displayed string changes (it is currently rewritten every snapshot while on cooldown).
- [ ] Verify the dimmed HUD icon in a browser (35% must still be recognisable on the dark ring background, and the ready pulse must read clearly on top of the opacity fade); tune `ICON_OPACITY_COOLING` in `ui.js` if needed.
- [ ] HUD ring: `stroke-dashoffset` is still set every snapshot while cooling; quantise it to about 1/200 of the circumference and skip unchanged writes.
- [x] HUD: `_updateCooldowns` no longer falls back to `this.max`; the `max` constructor argument of `UI` is gone (every caller passes the per-skill maxima).
- [ ] HUD: `_updateCooldowns` still reads `label` only for a null check; drop the unused local.
- [ ] Give the in-world slash/fire/shield/dash cooldown bars the same ready cue (brief emissive flash) as the HUD icons.
- [x] Aim point went stale when the camera followed without the mouse moving (`input.js` only re-raycast on `mousemove`); `Input.refreshAim()` now re-projects the last cursor position at the start of every frame (unshaken camera), covered by `client/test/input.test.js`. Pure client input fix: the server still receives the same world-space aim point format.
- [ ] Hit flash overlay: use a radial edge vignette instead of a flat full-screen red so the centre of the arena stays readable when hit.
- [x] Hit camera shake now scales with the damage seen in the snapshot (health delta): a slash gives about half the shake of a fireball, which stays at the old full strength; hits dealt stay at 40% of hits taken and a death keeps strength 2. The curve lives in `src/camera-shake.js` with unit tests.
- [ ] Add a small directional camera kick away from the hit source (attacker position for a slash, projectile direction for a fireball) on top of the damage-scaled shake.
- [ ] Verify the damage-scaled shake in a browser: a slash (strength about 0.49) must still be felt, and rapid slashes every 0.5s must not read as a constant rumble; tune `SHAKE_MIN_TAKEN` in `camera-shake.js` if needed.
- [ ] Scale the hit flash overlay opacity and the hit sound volume by the same damage fraction, so slash and fireball hits differ in every feedback channel.
- [ ] `game.js`: two hits in the same snapshot interval (slash plus fireball) are seen as one health drop; that is fine for the shake, but note it if damage numbers are added.
- [ ] `scene.js`: `SHAKE_MAX_STRENGTH` duplicates `SHAKE_DEATH` from `camera-shake.js`; move the remaining shake constants into that module and unit test the decay envelope.
- [ ] Tiny camera shake / FOV punch on perfect block.
- [ ] `scene.js` and `ui.js` each define their own `REDUCED_MOTION` media query; move it to one shared module and use it for the title jump and hurt bounce too.
- [ ] Verify camera shake together with TAA in a browser (jittered history may ghost on fast wobble); lower `SHAKE_AMPLITUDE` or frequency if it smears.

## Code Quality

- [x] Replace magic event type numbers (1, 2, 3) and input flags (0x01..0x08) in `game.js` with named constants from `protocol.js`.
- [ ] `input.js` / `help-modal.js`: check for other places that restate key bindings or flag meanings and point them at one table.
- [x] `game.js` passed hard-coded `[3, 7, 7]` cooldown maxima and a dead `COOLDOWN_MAX`; the client's display mirrors of the server numbers (max health, the four cooldowns, shield active duration) now live in `src/game-constants.js`, used by the HUD rings, the in-world cooldown bars and the shield visual. `test/game-constants.test.js` reads `server/internal/config/config.go` and fails if they drift.
- [ ] `help-modal.js` restates cooldown seconds in its text; build those strings from `game-constants.js`.
- [ ] `game-constants.test.js` parses `config.go` with regexes; if the config layout changes, switch to a tiny `go run` dump or a generated JSON instead.
- [ ] Move the remaining client mirrors of server numbers (projectile speed/max reach fallbacks, dash ghost threshold, arena size 20 in `scene.js`) into `game-constants.js` and pin them the same way.
- [ ] Add a client-side unit test (vitest) that unpacks an obstacle bitmask the same way `scene.js` does, to pin the client/server bit order.
- [ ] Extract the snapshot diffing in `game.js` `onSnap()` (skill-activation and hit detection) into a small pure module so it can be unit tested without PlayCanvas.
- [ ] AGENTS.md says a snapshot projectile is 31 bytes, but both server and client use 32 (trailing `ownerId: u8`); the optional `lastPing`/`opponentPingMs` f32 on PING/PONG is undocumented too.
- [x] `EncodeRoomCreated` writes `uint8(len(opponentName))` but copies the whole name, so a name over 255 bytes would corrupt the frame. Names are clamped to 12 runes (at most 48 bytes) by `sanitizeNickname` at the join boundary; `room_manager_test.go` now pins that and that the frame parses back. The test also found that clamping could leave a trailing space, which is fixed.
- [ ] Client `nickname-modal.js` cleans a name with `.trim().slice(0, MAX_LENGTH)`, which can also leave a trailing space and cuts by UTF-16 unit (can split an emoji); trim after slicing and slice by code point so it matches the server.
- [x] `room_manager.go`: add tests for matchmaking with a fake `SessionIface` (first free player id from {1, 2}, rejoin after either player leaves, empty rooms deleted, third player gets a new room, one snapshot per tick).
- [x] Bug: `HandleDisconnect` matched the leaving player by player ID, which repeats in every room, so with two or more rooms a disconnect removed a player from the wrong room (the victim stopped receiving snapshots and the real leaver stayed behind as a ghost). It now matches by session; `SetPlayerID` moved onto `SessionIface` so `join` no longer type-asserts `*network.Session`.
- [ ] `handleJoinRoom` logs "Invalid join room payload" and silently drops a join whose name sanitizes to empty; check what the client shows in that case and whether the modal can ever send one.
- [x] Room tests print every `[HIT]`/`[SLASH]` log line; silence the logger in the test package (`log.SetOutput(io.Discard)` in `TestMain`) so failures are readable.
- [ ] `RoomManager` has no lock of its own: check in `cmd/server/main.go` whether `HandleMessage`/`HandleDisconnect` (session goroutines) and `Update` (game loop) can touch `m.Rooms` and `room.Players` concurrently, and add a test under `-race` if they can.
- [ ] `join` reads `len(r.Players)` and `handlePing`/`findPlayerBySession`/`broadcast` iterate `room.Players` without taking `room.mu`, while `AddPlayer` and `HandleDisconnect` do lock it; make the locking consistent.
- [ ] A session that sends JOIN_ROOM twice is added as a second player (possibly its own opponent); ignore or re-use the existing slot, and pin it with a test.
- [ ] When a player leaves mid-duel the stayer keeps their damaged health and cooldowns until a replacement joins; confirm that is intended per AGENTS.md (Reset only on 2nd join) and pin it with a test.
- [ ] Add a `handlePing` test: the PONG echoes the timestamp and carries the opponent's last reported RTT (-1 when alone or unknown).
- [ ] The `SessionIface` comment still mentions a `room.Session` type that does not exist; reword it.
- [ ] `DecodeJoinRoom` returns "" for a truncated payload; add a fuzz test (`go test -fuzz`) over join and input decoding to prove no input can panic the read loop.
- [ ] Add a test for the length-prefixed frame parsing in `network/session.go` (coalesced and partial reads), extracting the parser from the stream read loop if needed.
- [ ] Add a client-side vitest that decodes a snapshot fixture produced with the server's byte layout, so the two codecs are pinned against each other.
- [ ] AGENTS.md mentions `src/physics.js` but the code lives in `src/physics/`; also `EVENT_SHIELD_BLOCK` (type 3) and opponent ping are undocumented.
- [ ] `config.Default()` has a `Projectile.Damage` of 20 that AGENTS.md only mentions indirectly (in the knockback section); list it in the config section when the docs are corrected.
- [ ] Add a test for the env overrides in `cmd/server/main.go` (`QUIC_PORT`, `HTTP_PORT`, `MAP_FILE` fallback to an empty arena), extracting the env parsing into a small function if needed.
- [ ] Add `room_manager.go` tests with a fake `SessionIface` (slot reuse for ids 1/2, room kept open after one player leaves, empty room deleted, PING echoed as PONG, snapshot broadcast carrying embedded events).
- [ ] Cooldowns only decay on ticks where the player sent an input (`ProcessInputs` returns early on an empty buffer); a stalled or backgrounded client keeps its cooldowns and shield frozen. Decide with the user whether this is intended before touching it, since it is mechanics.
- [ ] AGENTS.md lists projectile `MaxReach` 8 and `PerfectBlockWindow` 0.3, but `config.Default()` has 13 and 0.35; the docs need correcting (config defaults must not change).
- [ ] `TickStep()` hard-codes `0.01667` in four places and `processAngleAndAim` again; name one `tickDt` constant (same value, no behaviour change).
- [ ] `TickStep()` duplicates the projectile construction for the perfect-block free shot instead of reusing `spawnProjectile()`; fold them together (needs the alive-list append to stay inside the collision loop).
- [ ] `TickStep()` allocates two maps and a projectile slice every tick per room; reuse session-owned scratch buffers.
- [ ] Server logs a line per hit/block/dodge from inside the room lock; move behind a debug flag or out of the locked section.

## New Cosmetic Features

- [ ] Ambient floating dust motes above the arena.
- [ ] Shockwave ring on projectile impact.
- [ ] Footstep dust puffs while moving.
- [ ] Victory / defeat screen effect.
- [ ] Animated background behind the arena instead of a flat clear colour.
- [ ] Effects quality toggle (low / high) for heavier cosmetics.
- [ ] Verify in a browser that disconnecting with a shield up (or mid-dash) leaves no shield, ghost or light behind, and that the next join starts clean.
- [ ] `applyPlayersLogic` rebuilds the `colors` table (8 `Color` objects) and allocates a `_prevPlayerPos` object, an `activeIds` `Set` and an indicator `Color` on every snapshot; hoist the table to module scope and mutate in place.
- [ ] `applyPlayersLogic` looks up the edge overlay with `entity.children.find(...)` and calls `material.update()` on three materials per player per snapshot even when nothing changed; cache the references and only update on a flash state change.
- [ ] The perfect-block flash overwrites `mat.emissive` on the body and resets it from a hard-coded `[1, 0.2, 0.2]`/`[0.2, 0.2, 1]`, which is the diffuse colour, not the original emissive; restore the real emissive from the palette.
- [ ] Explosions, dash ghosts and slashes still in flight at disconnect are left to expire on their own; add a `clearEffects()` that also frees them, and call it from `cleanupPlayerEntities()`.
- [ ] `physics.indicatorEntities` / `physics.playerLights` only mirror children of the player entity; store them on one per-player record instead of three parallel maps.
- [ ] Verify the fireball clock in a browser: fire right after joining and confirm the fireball leaves the player at once; the wrap itself is only covered by `client/test/sim-clock.test.js`.
- [ ] `applyProjectilesLogic` resets every fireball entity to its start position on each snapshot and `updateProjectiles` moves it back the same frame; drop the redundant `setPosition`/`enabled` writes for already-known projectiles.
- [ ] `applyProjectilesLogic` allocates a `Set`, a mapped array and a `toRemove` array per snapshot (60 times a second); use a generation stamp on the projectile record instead.
- [ ] Projectile ids are a u8 on the wire; check what the client does when the server reuses an id while the old fireball entity still exists (stale spawn data would be kept), and re-create the record when `spawnTick` differs.
- [ ] Add `client/test` cases for `protocol.js` (`decodeStateSnapshot`, `encodePlayerInput`) using the byte layouts pinned by the server's `protocol_test.go`, so both ends are tested against the same bytes.
- [ ] Document `npm test` (client unit tests) in AGENTS.md next to the server test command.
- [ ] Local cooldown countdown in `game.js` (`myCooldown -= dt`) and `SimClock` both extrapolate server time; check whether the HUD could read cooldowns from one place.
- [ ] Verify the ping readout in a browser (shows `--` in grey before the first PONG and after a disconnect, opponent line empty until the opponent's ping arrives).
- [ ] `ui.js` `_updateNameLabels`: writes `left`/`top`/`color`/`textContent`/`display` every snapshot and allocates two `Vec3` plus a `Set`; hoist the scratch vectors, use `transform: translate3d` and skip unchanged text/colour writes.
- [ ] `game.js` `onStatus()`: builds a labels object per call and hard-codes colours; move to a constant table shared with the ping colours.
- [ ] `game.js`: `COOLDOWN_MAX`/`COOLDOWN_CIRCUMFERENCE` are passed to `UI` in two places (constructor and a second `new UI(...)`); check whether the second construction leaks the first UI's DOM/entities.
- [ ] `HUD_COOLDOWN_MAX` in `game.js` and the slash maximum in `ui.js` should live in one client constants table.
- [ ] Verify the per-frame aim refresh in a browser: hold the mouse still while strafing far enough to move the camera, and confirm the player keeps facing the cursor (also during a hit shake, where the aim must not wobble).
- [ ] `input.js`: the cursor position is only learned on `mousemove` over the canvas; also seed it on `mousedown`/`pointerenter` so the first slash after a page load aims at the cursor.
- [ ] `input.js`: keys stay "held" if the window loses focus mid-press (no `keyup` arrives); clear `keys` and the skill flags on `blur`/`visibilitychange`.
- [ ] `input.js`: `e.key.toLowerCase()` is computed up to three times per key event and movement keys are looked up by string each frame; normalise once and consider `e.code` so non-QWERTY layouts keep the WASD positions (confirm this does not count as a controls change first).
- [ ] `input.js`: the unused `network` constructor parameter can be dropped.
