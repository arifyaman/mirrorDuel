# mirrorDuel - Game Mechanics & Technical Documentation

## Overview
A 3D arena-style 1v1 multiplayer game built with PlayCanvas (client) and Go WebTransport/QUIC server. Players move around a 20x20 arena with camera-relative movement and skill-based projectile attacks.

## Game Mechanics

### Player Movement
- **Controls**: WASD keys for movement, mouse for aiming
- **Movement Direction**: Camera-relative
  - W = forward (toward camera), S = backward
  - A = left strafe, D = right strafe
- **Player Orientation**: Player entity looks toward mouse cursor position on ground plane
- **Speed Modulation**: Speed varies based on alignment between movement direction and facing direction
  - Moving forward (aligned): 100% speed
  - Moving sideways/strafing: 75% speed
  - Formula: `speedMultiplier = 0.75 + 0.25 * alignment` where alignment is dot product of moveDir and playerForward

### Projectile Skill
- **Activation**: R key (flag 0x01) (flag 0x01)
- **Cooldown**: 3 seconds
- **Projectile Properties**:
  - Travel distance: 8 units
  - Speed: 13.5 units/sec
  - Travel time: ~0.59 seconds
- **Direction**: Towards mouse cursor position on ground plane (y=-0.5)

### Dash Skill
- **Activation**: Spacebar (flag 0x02)
- **Cooldown**: 7 seconds (separate from fire cooldown)
- **Distance**: 4 units in facing direction
- **Duration**: ~0.333 seconds (20/60) with ease-out curve
- **Curve**: Piecewise ease-out — constant speed until `EaseOutStart` (configurable, default 0.2), then ease-out quad deceleration
- **Movement**: Player can still aim/rotate and queue WASD movement while dashing (updates angle + TargetX/Z for post-dash continuation)
- **Trail Visual**: Ghostly after-images — player-colored semi-transparent boxes at each position along path, drifting upward+outward with velocity decay, shrinking and fading over 600ms
- **Evasion**: Player dodges all projectiles while dashing (checked before damage in collision loop, after shield block)
- **Server authoritative**: Dash start, interpolation, and end all computed on server; client receives snapshots

### Shield Skill
- **Activation**: F key (flag 0x04)
- **Cooldown**: 7 seconds
- **Active Duration**: 1 second (shield visual is present)
- **Effect**: Blocks incoming projectiles within 100° front-facing cone while active (server-authoritative, projectile destroyed on contact)
- **Visual**: Voronoi crack-pattern sphere with 100° front-facing cone, opening animation (0.3s ease-out), fully open, then closing animation (0.3s ease-in)
- **Shield blocks projectiles**: Server checks `ShieldActive` and dot product (facing vs direction to projectile) ≥ cos(50°) before dealing damage; blocked projectiles are destroyed with no damage dealt
- **Perfect Block**: When a projectile is blocked within `PerfectBlockWindow` seconds (config, default 0.3s) after shield activation, fires a free projectile in the player's facing direction (no cooldown consumed). Triggers once per shield activation. Server sends `EventPerfectBlock` (type 2) to client for visual feedback (bright gold/cyan flash)

### Slash Skill
- **Activation**: Mousedown (flag 0x08)
- **Cooldown**: 0.5 seconds
- **Damage**: 4.2 (instant)
- **Hit Range**: 0.95 units radius
- **Cone Angle**: 85° front-facing
- **VFX**: Crescent arc mesh with additive shader (glow, streaks, sweep reveal, fade), spawns 0.3 units forward of player
- **Server-authoritative**: Hit detection, cooldown, dash dodge, shield block all on server
- **VFX notification**: Server embeds `EVENT_SLASH` in STATE_SNAPSHOT events section (type 1, payload: attacker ID, position, angle) — client spawns VFX directly from embedded event, never misses an animation
- **Mirror mechanic**: Slash activation reduces opponent's slash cooldown by 50%

### Knockback & Hurt Bounce
- **Knockback**: Server applies positional displacement on damage (both projectile and slash hits)
  - Direction: away from damage source (projectile hit = away from projectile; slash hit = away from attacker)
  - Magnitude: `damage * 0.08` — projectile (20 dmg) = 1.6u total, slash (4.2 dmg) = 0.34u total
  - Implementation: `applyKnockback(dirX, dirZ, magnitude)` pushes both `TargetX/Z` (50% via lerp) and `X/Z` (50% instant)
  - Floor clamped to ±10 units
- **Hurt Bounce**: Client-side vertical bounce visual on health drop
  - Triggers when client detects health decrease in snapshot
  - Physics: initial upward velocity 4.0, gravity 15.0 - peak ~0.53u at ~0.27s, lands after ~0.53s (closed-form arc in `client/src/hurt-bounce.js`, frame-rate independent)
  - Applied as Y offset in `applyPlayers()`, independent of server position

### Health-on-Skill-Use Regen
- **Activation**: Fire, Dash, and Shield heal `SkillHealAmount` HP (config, default 2) when used
- **Slash does NOT heal** — pure damage skill, no healing reward
- **Max HP**: Clamped to `MaxHealth` (config, default 100), no overheal
- Creates tension with mirror mechanic: healing yourself vs giving opponent cooldown reduction
- Balance: Fire (3s cd) → 0.67 HP/sec, Dash/Shield (7s cd) → 0.29 HP/sec each

### Mirror Cooldown Mechanic
- When ANY skill activates (fire, dash, shield, OR slash), ALL cooldowns on the opponent are reduced by 50%
- Fire activation reduces opponent's fire cooldown by 50%
- Dash activation reduces opponent's dash cooldown by 50%
- Shield activation reduces opponent's shield cooldown by 50%
- Slash activation reduces opponent's slash cooldown by 50%
- Each skill only mirrors the same skill on the opponent (not cross-skill)

### HUD
- **3 Skill Indicators**: Triangle layout (bottom-right), each with custom SVG icon and cooldown ring
  - Fire (Skill 1): Crosshair icon, red ring, 3s cooldown, **R** key
  - Dash (Skill 2): Lightning bolt icon, gold ring, 7s cooldown, **Space** key
  - Shield (Skill 3): Shield icon with cross, blue ring, 7s cooldown, **F** key
  - Slash has no HUD ring: its 0.5s cooldown (**Mousedown**) is shown only by the cyan world-space bar above the local player
- **Cooldown Display**: Animated ring (per-skill max values [3, 7, 7]), text shows time remaining or skill name when available
- **Key Labels**: R/Space/F shown above each skill icon
- **World-Space Cooldown Bars**: Four thin bars above the local player (fire, dash, shield, slash) in the skill colours, each visible only while that skill is on cooldown
- **Health Bars**: 3D world-space bars above each player, hidden when dead
- **Ping Indicator**: Top-right corner text showing round-trip latency (`"{ms}ms"`), color-coded green (≤60ms) / yellow (61-120ms) / red (>120ms), `"--"` while disconnected

### Scene Elements
- **Floor**: Gray box (20x0.05x20) at y=-0.5, diffuse color (0.12, 0.12, 0.18)
- **Grid**: Green grid lines at each integer position within bounds
- **Player**: Red/Blue box (0.5 scale) at y=-0.20
- **Forward Indicator**: Green strip on player showing forward direction
- **Boundary Walls**: Semi-transparent red walls at arena edges
- **Obstacles**: Solid gray 1x1x1 blocking cubes, server-driven from a 20x20 PNG map file (see Map System below); block both player movement and projectiles
- **Lighting**:
  - Directional light (sun): white (0.9, 0.9, 1.0), intensity 2.5, 1024 shadow resolution, 30 unit distance
  - Point lights per player and projectile for glow effects
  - Ambient fill + TAA with bloom (intensity 0.1)
- **Camera**: Follows player midpoint (2+ players) or single player with 0.4 lerp factor
  - Dynamic zoom: pulls back when players are >10 units apart
  - LookAt fixed at origin, camera offset `{x:0, y:10, z:16}` with scaled distance

### Map System
- **Source of truth**: Server loads a 20x20 PNG file at startup (`MAP_FILE` env var, default `assets/map.png`, relative to the server's working directory) — white pixels are empty floor tiles, black (or any pixel with luminance < 50%) are blocking tiles. Fully transparent pixels are always treated as empty.
- **Tile grid**: Each pixel is a 1x1 world-unit tile; the 20x20 grid is centered on the origin, so tile centers land on half-integer coordinates (`x = col - 9.5`, `z = row - 9.5`).
- **Server collision**: Blocking tiles become `config.Obstacle{X, Z, HalfWidth: 0.5, HalfDepth: 0.5}` entries, resolved against player movement/knockback/dash targets (`resolveObstacles()` in `types.go`) and destroy projectiles on contact (`game_session.go`). Slash attacks do not currently check obstacles.
- **Client sync**: The server never assumes the client has its own copy of the map — it packs the boolean grid into a bitmask and sends it once per player, appended to the `ROOM_CREATED` message. The client unpacks it and renders the blocking cubes as one merged mesh on one entity (`Scene.createObstacles()` in `scene.js`, geometry from `obstacle-mesh.js`), using the identical tile-center formula.
- **Fallback**: If the map file is missing, unreadable, or not exactly 20x20, the server logs a warning and starts with an empty arena instead of crashing.
- **Default map**: `server/assets/map.png` ships a large "0"-shaped ring (rows 5–14, cols 6–13 outline) enclosing both spawn points, comfortably clear of both spawn positions (x=-2 and x=2).

## Project Structure

```
mirrorDuel/
├── .gitignore
├── client/                         # PlayCanvas game client
│   ├── index.html                  # Entry point: scene setup, game loop, network
│   ├── package.json                # playcanvas 2.20.3, vite 8.1.1
│   ├── vite.config.js              # Vite config with WebTransport proxy
│   └── src/
│       ├── network/
│       │   ├── webtransport.js     # WebTransport client, input queue, length-prefixed framing
│       │   └── protocol.js         # Binary encode/decode for client↔server
│       ├── scene.js                # Floor, camera, lights, walls, post-processing
│       ├── physics.js              # Player/projectile entity creation and rendering
│       ├── input.js                # WASD keys, mouse tracking, raycasting
│       ├── game.js                 # Main game loop, network callbacks, camera follow logic
│       ├── network.js              # Network session tracking
│       ├── ui.js                   # 3D health bars, 4-skill cooldown HUD with SVG icons and screen flash
│       └── game-title.js           # Title screen animation
└── server/
    ├── cmd/server/             # Entry: WebTransport server, HTTP health check, game loop
    ├── internal/
    │   ├── room/               # GameSession, Player, projectile logic, matchmaking
    │   ├── network/            # Session, length-prefixed binary protocol encode/decode
    │   └── config/             # Server configuration (FloorSize:20, Speed:13.5, MaxReach:8)
    ├── assets/                 # map.png — 20x20 obstacle map (source of truth for the arena layout)
    └── tls/                    # 13-day localhost cert (mkcert-CA-signed) + renew.sh — see TLS & Certificate Pinning
```

## Client Architecture

### `index.html`
- **Scene**: Floor with grid, camera, directional light, TAA with bloom
- **Render Pipeline**: TAA (jitter=1), ACES tone mapping, bloom (0.1)
- **Input**: Key tracking (WASD, R for fire, Space for dash, F for shield), mousedown for slash, mouse raycasting to ground plane
- **Game Loop**: Sends inputs to server, receives snapshots, updates HUD
- **Rendering**: Receives server snapshots, creates/updates player and projectile entities

### `src/network/webtransport.js`
- **WebTransport Client**: Connects via QUIC, sends JOIN_ROOM on connect
- **Length-Prefixed Framing**: `[length: u32 LE][msgType: u8][payload]`
- **Read Buffer**: Accumulates data across reads, parses complete messages (handles coalesced/partial reads)
- **Input Queue**: Batches frames, sends every 16ms
- **Ping/Latency**: Sends a PING (client's own `performance.now()` timestamp) immediately on connect and every ~1s thereafter; RTT computed from the echoed PONG using only the client's own clock (no clock sync needed), exposed as `this.ping`; reset to `null` on disconnect/reconnecting
- **Auto-reconnect**: 2-second retry on disconnect

### `src/input.js`
- **Slash Input**: mousedown/mouseup sets `inputSlash` flag (0x08) for slash skill activation

### `src/game.js`
- **Slash VFX**: `onSlashEvent()` processes slash events embedded in STATE_SNAPSHOT snapshots and spawns crescent VFX at the reported position/angle

### `src/network/protocol.js`
- **Binary Encoding**: `encodePlayerInput()` - 13 bytes (tick:2, moveX:1, moveZ:1, mouseX:4, mouseY:4, flags:1)
  - flags: `0x01` = fire, `0x02` = dash, `0x04` = shield, `0x08` = slash
- **Binary Decoding**: `decodeStateSnapshot()` - variable length, players + projectiles + events
  - Player: 37 bytes (1 u8 + 9 f32) — includes shieldCooldown, slashCooldown
  - Events: `[eventCount: u8][events...]` — each event: `[eventType: u8][payload: varies]`
- **Message Types**: JOIN_ROOM(1), PLAYER_INPUT(2), PING(3), STATE_SNAPSHOT(16), ROOM_CREATED(17), PONG(18), DISCONNECT(255)
- **Event Types**: EVENT_SLASH(1) — `[playerId: u8][x: f32][z: f32][angle: f32]` (13 bytes)

### Entity System
- **Player Entities**: Created dynamically from server state
- **Red/Blue**: Player 1 = red, Player 2 = blue
- **Indicator**: Green strip showing forward direction (opponent only)
- **Projectile Entities**: Spawn at start position, compute position from tick delta
- **Slash VFX**: Crescent mesh with additive shader, sweep reveal animation, fade out — triggered by server events embedded in STATE_SNAPSHOT, never misses an animation
- **Entity Cleanup**: `applyPlayers()` destroys entities for player IDs absent from snapshot (mirrors `applyProjectiles()` pattern); disconnecting opponents disappear naturally

## Server Architecture

### `cmd/server/main.go`
- **WebTransport Server**: Port 4433 (QUIC), path `/wt`
- **HTTP Server**: Port 8081, health check `{"status":"ok","players":N}`
- **Game Loop**: 60Hz (16.67ms), processes inputs + updates rooms
- **TLS**: 13-day localhost cert signed by the local mkcert CA, loaded from `tls/localhost.pem` + `tls/localhost-key.pem` (see TLS & Certificate Pinning)
- **Cert endpoints**: `/cert-pem` (full cert PEM, CORS-enabled) on the 8081 HTTP endpoint - used by the client to pin the live cert at runtime; `/cert-hash` (hex SHA-256) on the QUIC endpoint

### `internal/room/game_session.go`
- **GameSession**: Manages 1v1 room, tick loop, projectile state
- **Player**: Buffered inputs, movement (camera-relative + speed modulation), angle (from mouse), cooldown, dash state
- **Movement**: `targetX/Z` with smooth lerp: `alpha = 1 - exp(-8 * dt)`
- **Speed Modulation**: `speedMult = 0.75 + 0.25 * alignment` (dot product of moveDir and playerForward)
- **Projectile**: Created on R key, tracked by traveled distance, removed when reaching maxReach
- **Slash**: Instant hit detection (85° cone, 0.95 radius), mirror cooldown reduction
- **Mirror Cooldowns**: Each skill activation reduces only the same skill on opponent by 50% (fire→fire, dash→dash, shield→shield, slash→slash)
- **Room Reset**: When 2nd player joins, `Reset()` places both players at spawn positions (P1: -2/-0.2, P2: 2/-0.2) with MaxHealth, zero cooldowns, cleared projectiles; P1 faces +X (π/2), P2 faces -X (-π/2)

### `internal/room/room_manager.go`
- **Matchmaking**: Joins existing room (<2 players) or creates new one
- **Player ID**: Picks first free slot from {1, 2} (not `len+1`), so either player leaving and rejoining works correctly
- **Input Processing**: Queues inputs, triggers skill activation
- **Ping**: `MSGPing` is handled directly in `HandleMessage` — the payload is echoed straight back via `session.SendPong()`, no room/session state involved
- **Broadcast**: Sends STATE_SNAPSHOT every tick to all players in room; events (slash VFX, etc.) are embedded in the snapshot
- **Disconnect**: Removes player from room, keeps room open for replacement (only deletes empty rooms)

### `internal/network/protocol.go`
- **Length-Prefixed Framing**: `encodeFrame(msgType, data)` → `[length: u32 LE][msgType: u8][payload]`
- **Encoding**: `encodeStateSnapshot()` - 37 bytes per player, 32 bytes per projectile; events embedded in snapshot tail
- **Decoding**: `decodePlayerInput()` - validates 13-byte input
- **Read Loop**: Handles multiple coalesced messages per read

### `internal/network/session.go`
- **Session**: Wraps WebTransport stream, manages connection state
- **SendMsg**: Length-prefixed write to QUIC stream
- **Read Loop**: Accumulates data, parses messages in loop

### `internal/config/config.go`
- **Config**: FloorSize(20), PlayerSpeed(5), LerpFactor(8), SpeedStrafe(0.75), TurnSpeed(π*5.5), KnockbackScale(0.08), MaxHealth(100), SkillHealAmount(2)
- **Projectile**: Cooldown(3), Speed(13.5), MaxReach(8), MaxParticles(18), BurstSpeed(8), BurstDuration(1.5)
- **Dash**: Cooldown(7), Distance(4), Duration(0.333), EaseOutStart(0.2)
- **Shield**: Cooldown(7), ActiveDuration(1), PerfectBlockWindow(0.3)
- **Slash**: Cooldown(0.5), Damage(4.2), HitRadius(0.95), ConeAngle(85)
- **Obstacles**: `Obstacles []Obstacle`, `ObstacleGridWidth/Height`, `ObstacleBitmask []byte` — populated at startup from the PNG map file (see `internal/config/map.go`); `Default()` itself stays file-I/O-free and starts with an empty grid
- **All durations in seconds** (no tick-based values)

### `internal/config/map.go`
- **LoadObstacleMap(path)**: Reads + decodes a PNG, validates it's exactly 20x20, converts to a row-major `[]bool` blocking-tile grid via luminance thresholding
- **BuildObstaclesFromGrid()**: Converts the grid to `[]Obstacle` cubes at half-integer tile centers
- **PackObstacleBitmask()**: Bit-packs the grid (LSB-first) for compact network transmission
- **EmptyObstacleGrid()**: Safety-net fallback when the map file is missing/invalid/wrong size

## Network Protocol

### Length-Prefixed Frame Format
```
[length: u32 LE][msgType: u8][payload: variable bytes]
```
- `length` covers msgType byte + payload (1 + payload size)
- Handles QUIC stream coalescing and partial reads

### Client → Server
| Type | Name | Size | Format |
|------|------|------|--------|
| 1 | JOIN_ROOM | variable | `[nameLen: 1][name: bytes]` |
| 2 | PLAYER_INPUT | 13 | `[tick: u16][moveX: i8][moveZ: i8][mouseX: f32][mouseY: f32][flags: u8]` |
| 3 | PING | 8 | `[timestamp: f64]` — client's own `performance.now()`, echoed back unchanged |

`flags`: `0x01` = fire, `0x02` = dash, `0x04` = shield, `0x08` = slash

### Server → Client
| Type | Name | Size | Format |
|------|------|------|--------|
| 16 | STATE_SNAPSHOT | variable | `[tick: u16][playerCount: u8][players...][projCount: u8][projectiles...][eventCount: u8][events...]` |
| 17 | ROOM_CREATED | variable | `[roomId: u16][myPlayerId: u8][opponentNameLen: u8][name: bytes][gridWidth: u8][gridHeight: u8][obstacleBitmask: bytes]` |
| 18 | PONG | 8 | `[timestamp: f64]` — same payload echoed back from PING, unchanged |
| 255 | DISCONNECT | 0 | (empty) |

### StateSnapshot Details
- **Player**: `[id: u8][x: f32][y: f32][z: f32][angle: f32][cooldown: f32][health: f32][dashCooldown: f32][shieldCooldown: f32][slashCooldown: f32]` (37 bytes, 9 floats)
- **Projectile**: `[id: u8][spawnTick: u16][startX: f32][y: f32][startZ: f32][dirX: f32][dirZ: f32][speed: f32][maxReach: f32][ownerId: u8]` (32 bytes) - `ownerId` is the firing player's ID, used by the client for per-player fireball colours
- **Event**: `[eventType: u8][payload: varies]` — event sub-types: EVENT_SLASH(1) = `[playerId: u8][x: f32][z: f32][angle: f32]` (13 bytes), EVENT_PERFECT_BLOCK(2) = `[playerId: u8][x: f32][z: f32][angle: f32]` (13 bytes)

## Git & Deployment

### Commit Policy
AI agents must **never** run `git commit` unless explicitly asked by the user. Never assume a commit is wanted just because a task or feature is complete — always wait for the user to request it (e.g. "commit", "commit this").

### Push Policy
AI agents must **never** `git push` after committing unless explicitly asked by the user. Commits are staged and committed locally; pushing requires user instruction.

### Running the Server
AI agents must **never** run/execute the server binary (e.g. `./main`) from the agent's shell/console — building is sufficient (`go build ./cmd/server/`) to verify compilation. Do not start a live server process, even temporarily for testing/smoke-checks. The user runs the server themselves.

### Pre-Push Hook (`.githooks/pre-push`)
On `git push`, the pre-push hook automatically runs `server/deploy.sh` which:
1. Builds the Go server binary (`go build`)
2. Stops the running service (so binary can be overwritten)
3. Copies binary + `.env.production` to VPS (`/home/debian/apps/mirrorDuel/server`)
4. Builds the client (`cd ../client && npm run build`)
5. Deploys client build to VPS (`/home/debian/apps/mirrorDuel/ui`)
6. Reloads nginx
7. Updates systemd service (logs to `server.log`, not journald)
8. Restarts `mirrorduel` service

No confirmation or interactivity checks — deploy runs on every push.

### Project Structure (additions)
```
mirrorDuel/
├── .githooks/
│   └── pre-push              # Auto-deploy hook (builds + deploys server & client)
├── server/
│   └── deploy.sh             # Deploy script (binary, client, systemd, nginx)
```

## Development Workflow

### Run Server (Go + WebTransport/QUIC)
```bash
cd server && go build -o main ./cmd/server/ && ./main
```
- WebTransport: `https://localhost:4433/wt`
- Health: `http://localhost:8081/health`

### Run Client
```bash
cd client && npm run dev
```
- Browser: `http://localhost:5174`

### Test Client
```bash
cd client && npm test && npm run build
```
- `npm test` runs `node --test` over `client/test/` (pure logic plus the real scene on the engine's null device, no browser needed).
- `npm run bench` prints draw calls and JavaScript time per frame for every quality preset on the null device.
- `npm run bench:alloc` prints the memory a frame allocates on the null device and how much of it is the game's own code.

### Test 1v1
1. Start server
2. Open two browser windows at `http://localhost:5174`
3. First player connects, second player joins automatically
4. Both players see each other move and fight

## Environment Configuration

Both client and server use `.env` files for configurable endpoints and ports.

### Client `.env` (VITE_* vars)
| File | Loaded when | Purpose |
|------|-------------|---------|
| `.env.development` | `npm run dev` | Local dev server URL |
| `.env.production` | `npm run build` | Production server URL |

- **VITE_SERVER_URL**: WebTransport server address (`host:port`), default `localhost:4433`
- **VITE_HTTP_PORT**: Plain-HTTP server port used to fetch the cert for pinning (see TLS & Certificate Pinning). Set to `8081` in `.env.development` only; leave it unset in production so no insecure cert-pem request is made from the HTTPS page

### Server `.env` (env vars)
Set these via environment variables or copy to `.env`:
| Variable | Default | Description |
|----------|---------|-------------|
| `QUIC_PORT` | `4433` | WebTransport/QUIC listen port |
| `HTTP_PORT` | `8081` | HTTP health check port |
| `CERT_FILE` | `tls/localhost.pem` | TLS certificate path |
| `KEY_FILE` | `tls/localhost-key.pem` | TLS private key path |
| `MAP_FILE` | `assets/map.png` | 20x20 obstacle map PNG (relative to server working directory) |

Run with custom config:
```bash
QUIC_PORT=4433 HTTP_PORT=8081 ./main
# or export vars from .env
export $(grep -v '^#' .env.development | xargs) && ./main
```

## Technical Notes

### Camera System
- Follows player midpoint when 2+ players, otherwise tracks single player
- Smooth lerp with `cameraFollowFactor = 0.4` (player moves 10 units → camera moves ~4 units)
- Dynamic zoom: camera height/distance scale by `1 + max(0, dist - 10) * 0.08` when players >10 units apart
- LookAt always fixed at origin (0, 0, 0)

### Movement System
- Server tracks `targetX/Z` (immediate) and `x/Z` (smooth lerp)
- Camera-relative: W = -Z, S = +Z, A = -X, D = +X (in world space)
- Speed modulation based on player facing angle
- Floor bounds clamping: ±10 units (FloorSize=20)

### Entity Management
- Player entities created dynamically from server state
- All entities added to `app.root` (not children)
- Materials must call `.update()` after property changes
- Shadow materials need `castShadows` and `receiveShadows` set

### Rendering Performance & Quality Presets
The full history, numbers and rejected ideas are in `ROADMAP-FPS.md` in the repo root.

- **Perf overlay**: add `?perf=1` to the URL, or tick "Show perf overlay" in the pre-join modal.
  It shows average FPS, frame ms (p50/p95), draw calls, triangles, lights, render resolution and a slow-frame count.
  Where the browser offers GPU timer queries it also shows `gpu A avg  M max`: the milliseconds the GPU spent on a frame.
  With vsync the FPS stops at the display rate, so compare presets by this line, not by FPS, on a machine that reaches the display rate.
  In a room it also shows `snap N/s  rep R%  skip S%`: snapshots applied per second, the share of frames that got no snapshot (players are placed by snapshots only, so nothing but effects moved in them) and the share of snapshots never shown.
  The overlay is a separate chunk loaded with a dynamic import, so a session without the param runs none of its code.
- **Quality presets**: the pre-join modal (before the room is joined) asks for the preset, `low`, `medium` or `high`; the `?quality=low|medium|high` URL switch (`client/src/quality.js`) is its starting value, default `high`.
  An unknown or missing value falls back to `high`.
  The app does not start or connect until the modal is confirmed, so the picked preset is the one actually built.

| Preset | Max pixel ratio | Pixel budget | TAA | Bloom | Shadow map | Shadow distance | Shadow filter | Fireball lights |
|--------|-----------------|--------------|-----|-------|------------|-----------------|---------------|-----------------|
| low | 0.75 | 1920x1080 | off | off | 512 | 30 | pcf1 | off |
| medium | 1 | 2560x1440 | on | off | 1024 | 30 | pcf3 | on |
| high | 1 | none | on | on | 1024 | 30 | pcf3 | on |

- **Pixel budget** (`pixel-budget.js`): `low` and `medium` lower their pixel ratio in windows that would otherwise render more pixels than the budget.
- **Bloom stand-in** (`bloom-brightness.js`): presets without bloom multiply the scene by the brightness bloom adds on `high`, so they are not darker.
- **Aiming and labels** use the CSS size of the canvas (`css-size.js`), never `canvas.width/height`, so they are independent of the pixel ratio.

Rules that keep the frame cheap (each one is pinned by a test under `client/test/`):

- **Static geometry is merged**: obstacles are 1 mesh, grid lines are 2 meshes (one per material).
  An idle 1v1 frame is 17 / 26 / 44 draw calls on low / medium / high, pinned pass by pass in `frame-budget.test.js`.
  That is the scene alone: the frame a player gets is 21 / 32 / 50 with the health bars, pinned in `frame-budget-ui.test.js`, and this is what `?perf=1` should show.
  A change that adds a draw to every frame fails that test on purpose: update the numbers only when the extra draw is intended.
- **Effects are pooled**: trail puffs, embers, impact sparks and dash ghosts come from `pool.js` pools, fireball rigs and slash crescents are parked disabled and reused.
  Never build an entity, mesh or material per spawn for a frequent effect.
- **Particles move by local position**: effect particles are direct children of `app.root` and are moved with `setLocalPosition` (`moveParticle()` in `physics/effects.js`), never `translate()`, which rebuilds the world matrix twice per frame.
- **Particles share materials**: one material per particle kind, with colour, opacity and glow set as mesh instance parameters (`particle-params.js`).
  Do not call `material.update()` per particle per frame.
- **No effect casts a shadow**: spread `NO_SHADOW` (`no-shadow.js`) into the render component of anything that is not the floor, an obstacle or a player body.
  No omni light casts shadows.
- **New effects join the warm-up**: add one instance to `physics/warm-up.js` so its shader is compiled at app start and not in the middle of a fight.
- **DOM is written on change only**: HUD, labels, title and ping compare with the last written value first, and nothing reads layout (`clientWidth`, `getBoundingClientRect`, `offsetHeight`) per frame or per snapshot.
- **Clustered lighting** runs with 16 light slots per cell and no shadow atlas (`light-clusters.js`); raise the slot count if a feature ever puts more lights on screen.
- **Canvas context** has no depth, stencil or alpha buffer (`device-options.js`), because every preset renders through `CameraFrame`.
  Rendering straight to the canvas would need the depth buffer back.

### Protocol Design
- Length-prefixed framing handles QUIC stream coalescing and partial reads
- Binary format for minimal bandwidth
- Server-authoritative: client sends inputs, not positions
- Latest input used (intermediate inputs discarded)
- State broadcast every tick (60Hz) to all players in room

### TLS & Certificate Pinning
- **Problem**: The dev server uses a locally-signed cert (`tls/localhost.pem`, signed by the local mkcert CA) that browsers do not trust by default, so WebTransport connections fail with `CERTIFICATE_VERIFY_FAILED`.
- **Solution**: The client pins the cert with the WebTransport `serverCertificateHashes` option instead of relying on the trust store. Pinning is opt-in: it only happens when `VITE_HTTP_PORT` is set (local dev).
  - `NetworkClient.buildWtOptions()` (in `client/src/network/webtransport.js`) fetches the live cert from `http://<host>:<VITE_HTTP_PORT>/cert-pem` (plain HTTP, CORS-enabled, served by the 8081 TCP endpoint), computes its SHA-256 hash with `crypto.subtle`, and passes `{ algorithm: 'sha-256', value: <32-byte Uint8Array> }` to the `WebTransport` constructor.
  - The browser then verifies the presented leaf cert against that hash and skips PKI validation entirely. If the fetch fails, it falls back to normal trust-store validation.
- **13-day cert requirement**: Chrome's fingerprint verifier (quiche `WebTransportFingerprintProofVerifier`) only accepts pinned certs whose validity period is under 14 days. The dev cert is therefore generated with `-days 13`. A longer-lived cert (e.g. the default 2-year mkcert cert) will fail the handshake with an expiry-limit error even when the hash matches.
- **Signing CA**: The dev cert is signed by the local mkcert root CA in `~/.local/share/mkcert/rootCA.pem` (valid ~2 years).
  - One-time setup on a machine: `mkcert -install` (creates the CA and adds it to the browser/system trust stores), then `server/tls/renew.sh`.
  - The CA is also installed into the browser's NSS trust store (`certutil -d sql:$HOME/.pki/nssdb -A -t "C,," -i <rootCA.pem>`) so the trust-store fallback path works too - pinning remains the primary mechanism.
- **Regenerating the cert**: `server/tls/renew.sh` creates a fresh 13-day P-256 cert signed by that CA (SANs `localhost` + `127.0.0.1`). Run it before the current cert expires, then restart the server. The client picks up the new cert automatically on its next connect (it re-fetches the hash each connection), so no client changes are needed on renewal.
- **Production**: The VPS runs Let's Encrypt certs (`CERT_FILE`/`KEY_FILE` point at `/etc/letsencrypt/...`), which browsers trust normally. `VITE_HTTP_PORT` is left unset in the production build, so the client makes no cert-pem request at all (a plain-HTTP fetch from the HTTPS page would be blocked as mixed content) and relies on standard PKI validation.
- **Quirks**:
  - `algorithm` must be lowercase `'sha-256'`. Chrome's quiche verifier compares it case-sensitively against `"sha-256"` in `HasKnownFingerprint`; `'SHA-256'` is accepted by `AddFingerprint` but never matches.
  - `value` must be the raw 32 digest bytes (Uint8Array), not a base64 string.
  - Only the leaf cert is checked; the presented chain must start with the pinned cert.
