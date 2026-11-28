package room

import (
	"math"

	"mirror-duel-server-go/internal/config"
	"mirror-duel-server-go/internal/network"
)

// playerCollisionRadius approximates the player's half-extent for
// obstacle collision (player render box is 0.5 scale).
const playerCollisionRadius = 0.3

// tickDt is the simulated length of one server tick in seconds. It is the
// one step size for everything the session derives from a tick count or
// advances per tick (player input, turn rate, projectile travel, the
// perfect block window), so those can not drift apart. The value is the
// rounded 1/60 the simulation has always used; changing it changes timings.
const tickDt = 0.01667

// decayCooldown reduces *cd by dt, clamping to 0.
func decayCooldown(cd *float32, dt float32) {
	if *cd > 0 {
		*cd -= dt
		if *cd < 0 {
			*cd = 0
		}
	}
}

// angleToDir converts an angle (radians, Y-up) to a unit direction vector.
func angleToDir(angle float32) (dirX, dirZ float32) {
	a := float64(angle)
	return float32(math.Sin(a)), float32(math.Cos(a))
}

// cooldownFor returns a pointer to the player's cooldown field for the given skill.
func (p *Player) cooldownFor(skill skillType) *float32 {
	switch skill {
	case skillFire:
		return &p.Cooldown
	case skillDash:
		return &p.DashCooldown
	case skillShield:
		return &p.ShieldCooldown
	case skillSlash:
		return &p.SlashCooldown
	}
	return nil
}

// clampToFloor constrains (x, z) to lie within the arena bounds.
func clampToFloor(x, z, halfFloor float32) (float32, float32) {
	if x < -halfFloor {
		x = -halfFloor
	} else if x > halfFloor {
		x = halfFloor
	}
	if z < -halfFloor {
		z = -halfFloor
	} else if z > halfFloor {
		z = halfFloor
	}
	return x, z
}

// resolveObstacles pushes a point (x, z) out of any obstacle AABB it
// penetrates (inflated by radius), moving it out along the axis of
// least penetration. Returns the corrected x, z.
func resolveObstacles(x, z, radius float32, obstacles []config.Obstacle) (float32, float32) {
	for _, o := range obstacles {
		minX := o.X - o.HalfWidth - radius
		maxX := o.X + o.HalfWidth + radius
		minZ := o.Z - o.HalfDepth - radius
		maxZ := o.Z + o.HalfDepth + radius

		if x <= minX || x >= maxX || z <= minZ || z >= maxZ {
			continue
		}

		penLeft := x - minX
		penRight := maxX - x
		penBottom := z - minZ
		penTop := maxZ - z

		minPen := penLeft
		axis := 0 // 0=left, 1=right, 2=bottom, 3=top
		if penRight < minPen {
			minPen = penRight
			axis = 1
		}
		if penBottom < minPen {
			minPen = penBottom
			axis = 2
		}
		if penTop < minPen {
			minPen = penTop
			axis = 3
		}

		switch axis {
		case 0:
			x = minX
		case 1:
			x = maxX
		case 2:
			z = minZ
		case 3:
			z = maxZ
		}
	}
	return x, z
}

// Projectile holds spawn data for a projectile.
type Projectile struct {
	ID          int
	StartX      float32
	Y           float32
	StartZ      float32
	DirX        float32
	DirZ        float32
	Speed       float32
	MaxReach    float32
	SpawnTick   int
	PlayerOwner int
}

// Player mirrors the TypeScript Player class.
type Player struct {
	ID     int
	Name   string
	X      float32
	Y      float32
	Z      float32
	Health float32

	TargetX float32
	TargetZ float32

	Angle        float32
	Cooldown     float32
	DashCooldown float32

	JustFired      bool
	JustDashed     bool
	JustShielded   bool
	BufferedInputs []network.PlayerInput
	GameSession    *GameSession
	Session        SessionIface
	Config         *config.Config

	IsDashing   bool
	DashElapsed float32
	DashStartX  float32
	DashStartZ  float32
	DashTargetX float32
	DashTargetZ float32

	ShieldCooldown      float32
	ShieldActive        bool
	ShieldActivatedTick int
	PerfectBlockUsed    bool

	SlashCooldown float32
	JustSlashed   bool

	// Ping is this player's last self-reported RTT in ms (from their own
	// PING payload), -1 if unknown. Relayed to the opponent for display,
	// not part of the STATE_SNAPSHOT wire format.
	Ping float32
}

// NewPlayer creates a new Player.
func NewPlayer(id int, name string, x, y, z float32, cfg *config.Config) *Player {
	return &Player{
		ID:      id,
		Name:    name,
		X:       x,
		Y:       y,
		Z:       z,
		Health:  cfg.MaxHealth,
		TargetX: x,
		TargetZ: z,
		Config:  cfg,
		Ping:    -1,
	}
}

// QueueInput appends to the player's input buffer.
func (p *Player) QueueInput(input network.PlayerInput) {
	p.BufferedInputs = append(p.BufferedInputs, input)
}

// ProcessInputs processes buffered inputs for one tick.
// Takes only the last input (intermediate inputs are discarded).
func (p *Player) ProcessInputs(dt float32) {
	if len(p.BufferedInputs) == 0 || p.Health <= 0 {
		p.BufferedInputs = nil
		return
	}

	last := &p.BufferedInputs[len(p.BufferedInputs)-1]

	if p.IsDashing {
		p.processDash(dt)
		p.processAngleAndAim(last)
		p.processMovementTarget(last, dt)
	} else {
		p.processNormal(last, dt)
	}

	// Cooldown decay
	decayCooldown(&p.Cooldown, dt)
	decayCooldown(&p.DashCooldown, dt)
	decayCooldown(&p.ShieldCooldown, dt)
	p.processShield()
	decayCooldown(&p.SlashCooldown, dt)

	// Check for projectile activation (flags & 0x01)
	if last.Flags&0x01 != 0 && p.Cooldown <= 0 && !p.IsDashing {
		p.JustFired = true
	}

	// Check for dash activation (flags & 0x02)
	if last.Flags&0x02 != 0 && p.DashCooldown <= 0 && !p.IsDashing {
		p.startDash()
	}

	// Check for shield activation (flags & 0x04)
	if last.Flags&0x04 != 0 && p.ShieldCooldown <= 0 && !p.IsDashing {
		p.startShield()
	}

	// Check for slash activation (flags & 0x08)
	if last.Flags&0x08 != 0 && p.SlashCooldown <= 0 && !p.IsDashing {
		p.JustSlashed = true
		p.SlashCooldown = p.Config.Slash.Cooldown
	}

	// Clear buffer
	p.BufferedInputs = nil
}

func (p *Player) processNormal(last *network.PlayerInput, dt float32) {
	p.processMovementTarget(last, dt)
	p.applyLerp(dt)
	p.processAngleAndAim(last)
}

func (p *Player) processMovementTarget(last *network.PlayerInput, dt float32) {
	moveX := last.MoveX
	moveZ := last.MoveZ

	halfFloor := p.Config.FloorSize / 2
	speed := p.Config.PlayerSpeed

	if moveX != 0 || moveZ != 0 {
		moveDirX := float32(moveX)
		moveDirZ := float32(-moveZ)

		playerForwardX, playerForwardZ := angleToDir(p.Angle)

		moveLen := float32(math.Sqrt(float64(moveDirX*moveDirX + moveDirZ*moveDirZ)))
		normMoveX := moveDirX / moveLen
		normMoveZ := moveDirZ / moveLen

		alignment := normMoveX*float32(playerForwardX) + normMoveZ*float32(playerForwardZ)
		speedMult := 0.75 + 0.25*alignment

		p.TargetX += normMoveX * speed * speedMult * dt
		p.TargetZ += normMoveZ * speed * speedMult * dt
	}

	p.TargetX, p.TargetZ = clampToFloor(p.TargetX, p.TargetZ, halfFloor)
	p.TargetX, p.TargetZ = resolveObstacles(p.TargetX, p.TargetZ, playerCollisionRadius, p.Config.Obstacles)
}

func (p *Player) applyLerp(dt float32) {
	lerpFactor := p.Config.LerpFactor
	if lerpFactor == 0 {
		lerpFactor = 8
	}
	alpha := float32(1.0 - math.Exp(-float64(lerpFactor)*float64(dt)))
	p.X += (p.TargetX - p.X) * alpha
	p.Z += (p.TargetZ - p.Z) * alpha
}

// knockbackAwayFrom applies knockback to victim, pushing it away from
// (sourceX, sourceZ) proportional to damage. dist must be the precomputed
// distance between victim and source; no-op if dist is too small to
// produce a stable direction.
func knockbackAwayFrom(victim *Player, sourceX, sourceZ, dist, damage, knockbackScale float32) {
	if dist <= 0.01 {
		return
	}
	knx := (victim.X - sourceX) / dist
	knz := (victim.Z - sourceZ) / dist
	victim.applyKnockback(knx, knz, damage*knockbackScale)
}

// inCone reports whether a normalized direction vector (dirX, dirZ) falls
// within cosThreshold of a facing vector (facingX, facingZ).
func inCone(dirX, dirZ, facingX, facingZ, cosThreshold float32) bool {
	dot := dirX*facingX + dirZ*facingZ
	return dot >= cosThreshold
}

func (p *Player) applyKnockback(dirX, dirZ float32, magnitude float32) {
	p.TargetX += dirX * magnitude
	p.TargetZ += dirZ * magnitude
	p.X += dirX * magnitude * 0.5
	p.Z += dirZ * magnitude * 0.5

	halfFloor := p.Config.FloorSize / 2
	p.TargetX, p.TargetZ = clampToFloor(p.TargetX, p.TargetZ, halfFloor)
	p.X, p.Z = clampToFloor(p.X, p.Z, halfFloor)

	p.TargetX, p.TargetZ = resolveObstacles(p.TargetX, p.TargetZ, playerCollisionRadius, p.Config.Obstacles)
	p.X, p.Z = resolveObstacles(p.X, p.Z, playerCollisionRadius, p.Config.Obstacles)
}

func (p *Player) healSkill(amount float32) {
	p.Health += amount
	if p.Health > p.Config.MaxHealth {
		p.Health = p.Config.MaxHealth
	}
}

func (p *Player) processAngleAndAim(last *network.PlayerInput) {
	mdx := last.MouseX - p.X
	mdz := last.MouseY - p.Z
	dist := float32(math.Sqrt(float64(mdx*mdx + mdz*mdz)))
	if dist > 0.01 {
		desiredAngle := math.Atan2(float64(mdx), float64(mdz))
		angleDiff := math.Atan2(math.Sin(desiredAngle-float64(p.Angle)), math.Cos(desiredAngle-float64(p.Angle)))
		maxDelta := float64(p.Config.TurnSpeed) * tickDt
		if angleDiff > maxDelta {
			angleDiff = maxDelta
		} else if angleDiff < -maxDelta {
			angleDiff = -maxDelta
		}
		p.Angle += float32(angleDiff)
	}

}

func (p *Player) startDash() {
	p.JustDashed = true
	p.IsDashing = true
	p.DashCooldown = p.Config.Dash.Cooldown
	p.DashElapsed = 0
	p.DashStartX = p.X
	p.DashStartZ = p.Z

	dirX, dirZ := angleToDir(p.Angle)
	dist := p.Config.Dash.Distance

	p.DashTargetX = p.X + dirX*dist
	p.DashTargetZ = p.Z + dirZ*dist

	halfFloor := p.Config.FloorSize / 2
	p.DashTargetX, p.DashTargetZ = clampToFloor(p.DashTargetX, p.DashTargetZ, halfFloor)

	p.DashTargetX, p.DashTargetZ = resolveObstacles(p.DashTargetX, p.DashTargetZ, playerCollisionRadius, p.Config.Obstacles)
}

func (p *Player) processDash(dt float32) {
	p.DashElapsed += dt
	duration := p.Config.Dash.Duration
	if duration <= 0 {
		duration = 1
	}
	t := float64(p.DashElapsed / duration)
	if t >= 1 {
		t = 1
	}

	s := float64(p.Config.Dash.EaseOutStart)
	if s < 0 {
		s = 0
	} else if s > 1 {
		s = 1
	}
	a := 2 / (1 + s)

	var eased float64
	if t < s {
		eased = a * t
	} else {
		u := (t - s) / (1 - s)
		eased = a*s + (1-a*s)*(1-(1-u)*(1-u))
	}

	p.X = p.DashStartX + (p.DashTargetX-p.DashStartX)*float32(eased)
	p.Z = p.DashStartZ + (p.DashTargetZ-p.DashStartZ)*float32(eased)

	if t >= 1 {
		p.IsDashing = false
		p.TargetX = p.X
		p.TargetZ = p.Z
	}
}

func (p *Player) startShield() {
	p.JustShielded = true
	p.ShieldCooldown = p.Config.Shield.Cooldown
	p.ShieldActive = true
}

func (p *Player) processShield() {
	if !p.ShieldActive {
		return
	}
	elapsed := p.Config.Shield.Cooldown - p.ShieldCooldown
	if elapsed >= p.Config.Shield.ActiveDuration {
		p.ShieldActive = false
	}
}
