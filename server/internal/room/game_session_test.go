package room

import (
	"encoding/binary"
	"math"
	"testing"

	"mirror-duel-server-go/internal/config"
	"mirror-duel-server-go/internal/network"
)

// These tests pin the duel rules described in AGENTS.md (mirror cooldowns,
// skill heal, knockback, shield, dash evasion, obstacles) against the room
// simulation. They read every balance number from config.Default() so they
// describe the rules, not one particular set of numbers.

const (
	flagFire   = 0x01
	flagDash   = 0x02
	flagShield = 0x04
	flagSlash  = 0x08

	tickDt = 0.01667
)

func approx(a, b, eps float32) bool {
	return float32(math.Abs(float64(a-b))) <= eps
}

// newDuel returns a session with both players at their spawn positions:
// P1 at x=-2 facing +X, P2 at x=2 facing -X.
func newDuel(t *testing.T) (*GameSession, *Player, *Player) {
	t.Helper()
	s := NewGameSession(1, config.Default())
	p1 := s.AddPlayer(1, "one", nil)
	p2 := s.AddPlayer(2, "two", nil)
	return s, p1, p2
}

// press queues one input for p with the mouse placed far ahead along the
// player's current facing, so the input does not rotate the player.
func press(p *Player, flags uint8) {
	dirX, dirZ := angleToDir(p.Angle)
	p.QueueInput(network.PlayerInput{
		MouseX: p.X + dirX*1000,
		MouseY: p.Z + dirZ*1000,
		Flags:  flags,
	})
}

func eventTypes(s *GameSession) []uint8 {
	var types []uint8
	for _, e := range s.GetPendingEvents() {
		types = append(types, uint8(e.Type))
	}
	return types
}

func hasEvent(types []uint8, want uint8) bool {
	for _, got := range types {
		if got == want {
			return true
		}
	}
	return false
}

func TestResetPlacesPlayersAtSpawn(t *testing.T) {
	s, p1, p2 := newDuel(t)

	if p1.X != -2 || p1.Z != -0.2 || p2.X != 2 || p2.Z != -0.2 {
		t.Fatalf("spawn positions = (%v,%v) (%v,%v), want (-2,-0.2) (2,-0.2)", p1.X, p1.Z, p2.X, p2.Z)
	}
	if !approx(p1.Angle, math.Pi/2, 1e-6) || !approx(p2.Angle, -math.Pi/2, 1e-6) {
		t.Fatalf("spawn angles = %v, %v, want pi/2, -pi/2", p1.Angle, p2.Angle)
	}

	p1.Health = 1
	p1.Cooldown, p1.DashCooldown, p1.ShieldCooldown, p1.SlashCooldown = 1, 2, 3, 4
	p1.IsDashing, p1.ShieldActive = true, true
	p1.X, p1.TargetX = 5, 6
	s.Projectiles = []Projectile{{ID: 1}}

	s.Reset()

	if p1.Health != s.Config.MaxHealth {
		t.Errorf("health after reset = %v, want %v", p1.Health, s.Config.MaxHealth)
	}
	if p1.Cooldown != 0 || p1.DashCooldown != 0 || p1.ShieldCooldown != 0 || p1.SlashCooldown != 0 {
		t.Errorf("cooldowns not cleared by reset: %v %v %v %v", p1.Cooldown, p1.DashCooldown, p1.ShieldCooldown, p1.SlashCooldown)
	}
	if p1.IsDashing || p1.ShieldActive {
		t.Errorf("dash/shield state not cleared by reset")
	}
	if p1.X != -2 || p1.TargetX != -2 {
		t.Errorf("position after reset = %v (target %v), want -2", p1.X, p1.TargetX)
	}
	if len(s.Projectiles) != 0 {
		t.Errorf("projectiles not cleared by reset")
	}
}

func TestFireSpawnsProjectileAndStartsCooldown(t *testing.T) {
	s, p1, _ := newDuel(t)
	p1.Health = 50

	press(p1, flagFire)
	s.TickStep()

	if len(s.Projectiles) != 1 {
		t.Fatalf("projectiles = %d, want 1", len(s.Projectiles))
	}
	proj := s.Projectiles[0]
	if proj.PlayerOwner != 1 || !approx(proj.DirX, 1, 1e-5) || !approx(proj.DirZ, 0, 1e-5) {
		t.Errorf("projectile owner/dir = %d (%v,%v), want 1 (1,0)", proj.PlayerOwner, proj.DirX, proj.DirZ)
	}
	if proj.Speed != s.Config.Projectile.Speed || proj.MaxReach != s.Config.Projectile.MaxReach {
		t.Errorf("projectile speed/reach = %v/%v, want config values", proj.Speed, proj.MaxReach)
	}
	if p1.Cooldown != s.Config.Projectile.Cooldown {
		t.Errorf("fire cooldown = %v, want %v", p1.Cooldown, s.Config.Projectile.Cooldown)
	}
	if want := 50 + s.Config.SkillHealAmount; p1.Health != want {
		t.Errorf("health after fire = %v, want %v", p1.Health, want)
	}

	// Holding fire while on cooldown must not spawn a second projectile.
	press(p1, flagFire)
	s.TickStep()
	if len(s.Projectiles) != 1 {
		t.Errorf("projectiles after firing on cooldown = %d, want 1", len(s.Projectiles))
	}
}

func TestSkillHealRules(t *testing.T) {
	cases := []struct {
		name  string
		flag  uint8
		heals bool
	}{
		{"fire", flagFire, true},
		{"dash", flagDash, true},
		{"shield", flagShield, true},
		{"slash", flagSlash, false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			s, p1, _ := newDuel(t)
			p1.Health = 50
			press(p1, tc.flag)
			s.TickStep()

			want := float32(50)
			if tc.heals {
				want += s.Config.SkillHealAmount
			}
			if p1.Health != want {
				t.Errorf("health = %v, want %v", p1.Health, want)
			}
		})
	}

	t.Run("no overheal", func(t *testing.T) {
		s, p1, _ := newDuel(t)
		press(p1, flagShield)
		s.TickStep()
		if p1.Health != s.Config.MaxHealth {
			t.Errorf("health = %v, want clamp to %v", p1.Health, s.Config.MaxHealth)
		}
	})
}

func TestMirrorCooldownHalvesOnlySameSkill(t *testing.T) {
	cases := []struct {
		name string
		flag uint8
		// want is the opponent's expected (fire, dash, shield, slash)
		// cooldowns, all of which start at 4.
		want [4]float32
	}{
		{"fire", flagFire, [4]float32{2, 4, 4, 4}},
		{"dash", flagDash, [4]float32{4, 2, 4, 4}},
		{"shield", flagShield, [4]float32{4, 4, 2, 4}},
		{"slash", flagSlash, [4]float32{4, 4, 4, 2}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			s, p1, p2 := newDuel(t)
			// P2 sends no input this tick, so its cooldowns do not decay
			// and the halving can be checked exactly.
			p2.Cooldown, p2.DashCooldown, p2.ShieldCooldown, p2.SlashCooldown = 4, 4, 4, 4

			press(p1, tc.flag)
			s.TickStep()

			got := [4]float32{p2.Cooldown, p2.DashCooldown, p2.ShieldCooldown, p2.SlashCooldown}
			if got != tc.want {
				t.Errorf("opponent cooldowns = %v, want %v", got, tc.want)
			}
		})
	}
}

func TestProjectileHitDealsDamageAndKnockback(t *testing.T) {
	s, p1, p2 := newDuel(t)
	startX := p2.X

	press(p1, flagFire)
	for i := 0; i < 60; i++ {
		s.TickStep()
	}

	if len(s.Projectiles) != 0 {
		t.Fatalf("projectile still alive after hit")
	}
	if want := s.Config.MaxHealth - s.Config.Projectile.Damage; p2.Health != want {
		t.Fatalf("victim health = %v, want %v", p2.Health, want)
	}
	// Knockback pushes away from the projectile (+X here): the full
	// magnitude on the target and half of it instantly on the position.
	mag := s.Config.Projectile.Damage * s.Config.KnockbackScale
	if !approx(p2.TargetX, startX+mag, 1e-4) || !approx(p2.X, startX+mag*0.5, 1e-4) {
		t.Errorf("after knockback x=%v target=%v, want %v / %v", p2.X, p2.TargetX, startX+mag*0.5, startX+mag)
	}
	if !approx(p2.Z, -0.2, 1e-4) {
		t.Errorf("knockback moved z to %v, want -0.2", p2.Z)
	}
}

func TestProjectileExpiresAtMaxReach(t *testing.T) {
	s, p1, p2 := newDuel(t)
	p2.X, p2.Z = 2, 8 // out of the projectile's path

	press(p1, flagFire)
	s.TickStep()

	cfg := s.Config.Projectile
	ticks := int(cfg.MaxReach/(cfg.Speed*tickDt)) + 2
	for i := 0; i < ticks; i++ {
		s.TickStep()
	}
	if len(s.Projectiles) != 0 {
		t.Errorf("projectile still alive after travelling max reach")
	}
	if p2.Health != s.Config.MaxHealth {
		t.Errorf("out-of-path player took damage: health %v", p2.Health)
	}
}

func TestShieldBlocksProjectileInFrontCone(t *testing.T) {
	s, p1, p2 := newDuel(t)
	p2.ShieldActive = true
	p2.ShieldActivatedTick = -1000 // long past the perfect-block window

	press(p1, flagFire)
	var events []uint8
	for i := 0; i < 60; i++ {
		s.TickStep()
		events = append(events, eventTypes(s)...)
	}

	if p2.Health != s.Config.MaxHealth {
		t.Errorf("shielded player took damage: health %v", p2.Health)
	}
	if len(s.Projectiles) != 0 {
		t.Errorf("blocked projectile was not destroyed (and no free projectile expected)")
	}
	if !hasEvent(events, uint8(network.EventShieldBlock)) {
		t.Errorf("no shield block event emitted, got %v", events)
	}
	if hasEvent(events, uint8(network.EventPerfectBlock)) {
		t.Errorf("perfect block event emitted outside the window")
	}
}

func TestShieldDoesNotBlockFromBehind(t *testing.T) {
	s, p1, p2 := newDuel(t)
	p2.ShieldActive = true
	p2.Angle = float32(math.Pi / 2) // facing +X, away from the projectile

	press(p1, flagFire)
	for i := 0; i < 60; i++ {
		s.TickStep()
	}

	if want := s.Config.MaxHealth - s.Config.Projectile.Damage; p2.Health != want {
		t.Errorf("health = %v, want %v (shield faces away)", p2.Health, want)
	}
}

func TestPerfectBlockFiresOneFreeProjectile(t *testing.T) {
	s, p1, p2 := newDuel(t)
	// Two incoming projectiles, one tick apart, both landing inside the
	// perfect-block window: only the first may trigger the free shot.
	p1.X, p1.TargetX = 0.5, 0.5
	p2.ShieldActive = true
	p2.ShieldActivatedTick = 0

	press(p1, flagFire)
	s.TickStep()
	p1.Cooldown = 0
	press(p1, flagFire)

	perfect := 0
	blocks := 0
	freeIDs := map[int]bool{}
	for i := 0; i < 12; i++ {
		s.TickStep()
		for _, p := range s.Projectiles {
			if p.PlayerOwner == 2 {
				freeIDs[p.ID] = true
				if !approx(p.DirX, -1, 1e-5) {
					t.Errorf("free projectile dirX = %v, want -1 (blocker's facing)", p.DirX)
				}
			}
		}
		for _, e := range eventTypes(s) {
			switch e {
			case uint8(network.EventPerfectBlock):
				perfect++
			case uint8(network.EventShieldBlock):
				blocks++
			}
		}
	}

	if blocks != 2 {
		t.Fatalf("shield block events = %d, want 2", blocks)
	}
	if perfect != 1 {
		t.Fatalf("perfect block events = %d, want exactly 1 per activation", perfect)
	}
	if p2.Health != s.Config.MaxHealth {
		t.Errorf("blocking player took damage: health %v", p2.Health)
	}
	freeShots := len(freeIDs)
	if freeShots != 1 {
		t.Errorf("free projectiles spawned for blocker = %d, want 1", freeShots)
	}
	if p2.Cooldown != 0 {
		t.Errorf("perfect block consumed fire cooldown: %v", p2.Cooldown)
	}
}

func TestDashingPlayerDodgesProjectile(t *testing.T) {
	s, p1, p2 := newDuel(t)
	p2.IsDashing = true // no input queued, so the dash state is frozen

	press(p1, flagFire)
	for i := 0; i < 60; i++ {
		s.TickStep()
	}

	if p2.Health != s.Config.MaxHealth {
		t.Errorf("dashing player took damage: health %v", p2.Health)
	}
	if len(s.Projectiles) != 0 {
		t.Errorf("dodged projectile was not destroyed")
	}
}

func TestObstacleDestroysProjectile(t *testing.T) {
	s, p1, p2 := newDuel(t)
	cfg := *s.Config
	cfg.Obstacles = []config.Obstacle{{X: 0, Z: -0.2, HalfWidth: 0.5, HalfDepth: 0.5}}
	s.Config = &cfg

	press(p1, flagFire)
	for i := 0; i < 60; i++ {
		s.TickStep()
	}

	if len(s.Projectiles) != 0 {
		t.Errorf("projectile passed through an obstacle")
	}
	if p2.Health != s.Config.MaxHealth {
		t.Errorf("player behind obstacle took damage: health %v", p2.Health)
	}
}

func TestDashTravelsConfiguredDistance(t *testing.T) {
	s, p1, _ := newDuel(t)
	startX := p1.X

	press(p1, flagDash)
	s.TickStep()
	if !p1.IsDashing || p1.DashCooldown != s.Config.Dash.Cooldown {
		t.Fatalf("dash not started: dashing=%v cooldown=%v", p1.IsDashing, p1.DashCooldown)
	}

	ticks := int(s.Config.Dash.Duration/tickDt) + 2
	prevX := p1.X
	for i := 0; i < ticks; i++ {
		press(p1, 0)
		s.TickStep()
		if p1.X < prevX-1e-5 {
			t.Fatalf("dash moved backwards at tick %d: %v -> %v", i, prevX, p1.X)
		}
		prevX = p1.X
	}

	if p1.IsDashing {
		t.Fatalf("dash still active after its duration")
	}
	if want := startX + s.Config.Dash.Distance; !approx(p1.X, want, 1e-3) {
		t.Errorf("x after dash = %v, want %v", p1.X, want)
	}
	if !approx(p1.TargetX, p1.X, 1e-5) {
		t.Errorf("target not synced at dash end: x=%v target=%v", p1.X, p1.TargetX)
	}
}

func TestDashTargetClampedToFloor(t *testing.T) {
	s, p1, _ := newDuel(t)
	p1.X, p1.TargetX = 9, 9

	press(p1, flagDash)
	s.TickStep()

	if half := s.Config.FloorSize / 2; p1.DashTargetX != half {
		t.Errorf("dash target x = %v, want clamp to %v", p1.DashTargetX, half)
	}
}

func TestSkillsCannotStartWhileDashing(t *testing.T) {
	s, p1, _ := newDuel(t)
	press(p1, flagDash)
	s.TickStep()

	press(p1, flagFire|flagShield|flagSlash)
	s.TickStep()

	if len(s.Projectiles) != 0 || p1.ShieldActive || p1.SlashCooldown != 0 {
		t.Errorf("skill started mid-dash: projectiles=%d shield=%v slashCd=%v",
			len(s.Projectiles), p1.ShieldActive, p1.SlashCooldown)
	}
}

func TestShieldActiveForConfiguredDuration(t *testing.T) {
	s, p1, _ := newDuel(t)
	press(p1, flagShield)
	s.TickStep()
	if !p1.ShieldActive || p1.ShieldCooldown != s.Config.Shield.Cooldown {
		t.Fatalf("shield not started: active=%v cooldown=%v", p1.ShieldActive, p1.ShieldCooldown)
	}

	activeTicks := int(s.Config.Shield.ActiveDuration / tickDt)
	for i := 0; i < activeTicks-2; i++ {
		press(p1, 0)
		s.TickStep()
	}
	if !p1.ShieldActive {
		t.Fatalf("shield dropped before its active duration elapsed")
	}
	for i := 0; i < 4; i++ {
		press(p1, 0)
		s.TickStep()
	}
	if p1.ShieldActive {
		t.Errorf("shield still active after its duration")
	}
}

func TestSlash(t *testing.T) {
	type setup func(s *GameSession, p1, p2 *Player)
	cases := []struct {
		name  string
		setup setup
		hit   bool
	}{
		{"in range and cone", func(s *GameSession, p1, p2 *Player) {}, true},
		{"out of range", func(s *GameSession, p1, p2 *Player) {
			p2.X = p1.X + s.Config.Slash.HitRadius + 0.05
		}, false},
		{"behind attacker", func(s *GameSession, p1, p2 *Player) {
			p2.X = p1.X - 0.5
		}, false},
		{"blocked by facing shield", func(s *GameSession, p1, p2 *Player) {
			p2.ShieldActive = true
		}, false},
		{"shield facing away does not block", func(s *GameSession, p1, p2 *Player) {
			p2.ShieldActive = true
			p2.Angle = float32(math.Pi / 2)
		}, true},
		{"dodged by dash", func(s *GameSession, p1, p2 *Player) {
			p2.IsDashing = true
		}, false},
		{"dead attacker", func(s *GameSession, p1, p2 *Player) {
			p1.Health = 0
		}, false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			s, p1, p2 := newDuel(t)
			p2.X, p2.TargetX = p1.X+0.7, p1.X+0.7
			tc.setup(s, p1, p2)
			startX, startTarget := p2.X, p2.TargetX

			press(p1, flagSlash)
			s.TickStep()

			cfg := s.Config.Slash
			if !tc.hit {
				if p2.Health != s.Config.MaxHealth || p2.X != startX {
					t.Errorf("unexpected hit: health=%v x=%v", p2.Health, p2.X)
				}
				return
			}
			if want := s.Config.MaxHealth - cfg.Damage; !approx(p2.Health, want, 1e-4) {
				t.Errorf("victim health = %v, want %v", p2.Health, want)
			}
			mag := cfg.Damage * s.Config.KnockbackScale
			if !approx(p2.X, startX+mag*0.5, 1e-4) || !approx(p2.TargetX, startTarget+mag, 1e-4) {
				t.Errorf("after knockback x=%v target=%v, want %v / %v", p2.X, p2.TargetX, startX+mag*0.5, startTarget+mag)
			}
		})
	}
}

func TestSlashEmitsEventAndStartsCooldownEvenOnMiss(t *testing.T) {
	s, p1, _ := newDuel(t)

	press(p1, flagSlash)
	s.TickStep()

	if p1.SlashCooldown != s.Config.Slash.Cooldown {
		t.Errorf("slash cooldown = %v, want %v", p1.SlashCooldown, s.Config.Slash.Cooldown)
	}
	events := s.GetPendingEvents()
	if len(events) != 1 || events[0].Type != network.EventSlash {
		t.Fatalf("events = %+v, want one slash event", events)
	}
	if got := s.GetPendingEvents(); len(got) != 0 {
		t.Errorf("pending events not cleared after read: %d left", len(got))
	}
}

func TestKnockbackClampedToFloor(t *testing.T) {
	_, p1, _ := newDuel(t)
	p1.X, p1.TargetX = 9.9, 9.9

	p1.applyKnockback(1, 0, 1.6)

	half := p1.Config.FloorSize / 2
	if p1.X != half || p1.TargetX != half {
		t.Errorf("after knockback x=%v target=%v, want both clamped to %v", p1.X, p1.TargetX, half)
	}
}

func TestKnockbackSkippedWithoutDirection(t *testing.T) {
	_, p1, _ := newDuel(t)
	x, z := p1.X, p1.Z

	knockbackAwayFrom(p1, p1.X, p1.Z, 0, 20, 0.08)

	if p1.X != x || p1.Z != z || p1.TargetX != x {
		t.Errorf("zero-distance knockback moved the player to (%v,%v)", p1.X, p1.Z)
	}
}

func TestResolveObstacles(t *testing.T) {
	const r = playerCollisionRadius
	obstacles := []config.Obstacle{{X: 0.5, Z: 0.5, HalfWidth: 0.5, HalfDepth: 0.5}}
	// Inflated box spans [-r, 1+r] on both axes.
	cases := []struct {
		name         string
		x, z         float32
		wantX, wantZ float32
	}{
		{"outside is untouched", 3, 3, 3, 3},
		{"on the inflated edge is untouched", -r, 0.5, -r, 0.5},
		{"pushed out left", 0, 0.5, -r, 0.5},
		{"pushed out right", 1, 0.5, 1 + r, 0.5},
		{"pushed out bottom", 0.5, 0, 0.5, -r},
		{"pushed out top", 0.5, 1, 0.5, 1 + r},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			x, z := resolveObstacles(tc.x, tc.z, r, obstacles)
			if !approx(x, tc.wantX, 1e-6) || !approx(z, tc.wantZ, 1e-6) {
				t.Errorf("resolveObstacles(%v,%v) = (%v,%v), want (%v,%v)", tc.x, tc.z, x, z, tc.wantX, tc.wantZ)
			}
		})
	}

	if x, z := resolveObstacles(0.5, 0.5, r, nil); x != 0.5 || z != 0.5 {
		t.Errorf("no obstacles should leave the point untouched, got (%v,%v)", x, z)
	}
}

func TestMovementBlockedByObstacleAndFloor(t *testing.T) {
	s, p1, _ := newDuel(t)
	cfg := *s.Config
	cfg.Obstacles = []config.Obstacle{{X: -0.5, Z: -0.2, HalfWidth: 0.5, HalfDepth: 0.5}}
	s.Config = &cfg
	p1.Config = &cfg

	// Walk +X (D key) into the obstacle for two seconds.
	for i := 0; i < 120; i++ {
		p1.QueueInput(network.PlayerInput{MoveX: 1, MouseX: 1000, MouseY: p1.Z})
		s.TickStep()
	}
	if limit := float32(-1) - playerCollisionRadius; p1.TargetX > limit+1e-4 {
		t.Errorf("walked into obstacle: target x = %v, want <= %v", p1.TargetX, limit)
	}

	// Walk -X (A key) into the arena edge.
	for i := 0; i < 600; i++ {
		p1.QueueInput(network.PlayerInput{MoveX: -1, MouseX: -1000, MouseY: p1.Z})
		s.TickStep()
	}
	if half := s.Config.FloorSize / 2; p1.TargetX != -half || p1.X < -half {
		t.Errorf("left the floor: x=%v target=%v, want target %v", p1.X, p1.TargetX, -half)
	}
}

func TestStrafeIsSlowerThanForward(t *testing.T) {
	_, p1, _ := newDuel(t)
	// Facing +X: D (+X) is forward, W/S (along Z) is a strafe.
	forward := network.PlayerInput{MoveX: 1, MouseX: 1000, MouseY: p1.Z}
	startX := p1.TargetX
	p1.processMovementTarget(&forward, 1)
	forwardDist := p1.TargetX - startX

	strafe := network.PlayerInput{MoveZ: 1, MouseX: 1000, MouseY: p1.Z}
	startZ := p1.TargetZ
	p1.processMovementTarget(&strafe, 1)
	strafeDist := float32(math.Abs(float64(p1.TargetZ - startZ)))

	speed := p1.Config.PlayerSpeed
	if !approx(forwardDist, speed, 1e-3) {
		t.Errorf("forward distance in 1s = %v, want %v", forwardDist, speed)
	}
	if !approx(strafeDist, speed*0.75, 1e-3) {
		t.Errorf("strafe distance in 1s = %v, want %v", strafeDist, speed*0.75)
	}
}

func TestDeadPlayerIgnoresInput(t *testing.T) {
	s, p1, _ := newDuel(t)
	p1.Health = 0

	press(p1, flagFire|flagDash|flagShield|flagSlash)
	s.TickStep()

	if len(s.Projectiles) != 0 || p1.IsDashing || p1.ShieldActive || p1.Health != 0 {
		t.Errorf("dead player acted: projectiles=%d dashing=%v shield=%v health=%v",
			len(s.Projectiles), p1.IsDashing, p1.ShieldActive, p1.Health)
	}
	if len(p1.BufferedInputs) != 0 {
		t.Errorf("dead player's input buffer not drained")
	}
}

// The shield's active window is derived from its remaining cooldown, so the
// mirror halving ends an opponent's raised shield early. The client relies on
// this (it derives the shield visual from the same cooldown), so pin it.
func TestMirrorShieldEndsOpponentsActiveShield(t *testing.T) {
	s, p1, p2 := newDuel(t)

	press(p2, flagShield)
	s.TickStep()
	if !p2.ShieldActive {
		t.Fatalf("P2 shield not active after activation")
	}

	press(p1, flagShield)
	s.TickStep()
	if want := s.Config.Shield.Cooldown * 0.5; p2.ShieldCooldown > want {
		t.Fatalf("P2 shield cooldown = %v, want at most %v after mirror", p2.ShieldCooldown, want)
	}

	// P2's next processed input re-evaluates the active window.
	press(p2, 0)
	s.TickStep()
	if p2.ShieldActive {
		t.Errorf("P2 shield still active after its cooldown was halved")
	}
	if !p1.ShieldActive {
		t.Errorf("P1 shield should stay active")
	}
}

func finite32(v float32) bool {
	return !math.IsNaN(float64(v)) && !math.IsInf(float64(v), 0)
}

// assertSnapshotFinite fails if any float the server would put into a
// STATE_SNAPSHOT (players, projectiles, events) is NaN or infinite. The
// client drops such a snapshot, so one bad float would freeze the duel.
func assertSnapshotFinite(t *testing.T, s *GameSession, label string, tick int) {
	t.Helper()
	_, players, projectiles := s.GetSnapshot()
	for _, p := range players {
		for _, v := range []float32{p.X, p.Y, p.Z, p.Angle, p.Cooldown, p.Health, p.DashCooldown, p.ShieldCooldown, p.SlashCooldown} {
			if !finite32(v) {
				t.Fatalf("%s: tick %d: player %d has a non-finite float: %+v", label, tick, p.ID, p)
			}
		}
	}
	for _, p := range projectiles {
		for _, v := range []float32{p.StartX, p.Y, p.StartZ, p.DirX, p.DirZ, p.Speed, p.MaxReach} {
			if !finite32(v) {
				t.Fatalf("%s: tick %d: projectile %d has a non-finite float: %+v", label, tick, p.ID, p)
			}
		}
	}
	for _, e := range s.GetPendingEvents() {
		// Both event types carry [playerId: u8][x: f32][z: f32][angle: f32].
		for off := 1; off+4 <= len(e.Payload); off += 4 {
			v := math.Float32frombits(binary.LittleEndian.Uint32(e.Payload[off : off+4]))
			if !finite32(v) {
				t.Fatalf("%s: tick %d: event type %d has a non-finite float at byte %d", label, tick, e.Type, off)
			}
		}
	}
}

// The mouse position is the only float a client sends, and the server does
// not range-check it. Whatever it holds (NaN, infinity, a value whose square
// overflows float32), every float in the snapshots must stay finite for
// both players, while the hostile player moves and uses every skill.
func TestHostileMouseInputNeverProducesNonFiniteSnapshot(t *testing.T) {
	nan := float32(math.NaN())
	posInf := float32(math.Inf(1))
	negInf := float32(math.Inf(-1))
	const huge = math.MaxFloat32

	cases := []struct {
		name           string
		mouseX, mouseY float32
	}{
		{"nan-nan", nan, nan},
		{"nan-finite", nan, 3},
		{"finite-nan", 3, nan},
		{"inf-inf", posInf, posInf},
		{"inf-neginf", posInf, negInf},
		{"neginf-finite", negInf, 0},
		{"huge-huge", huge, huge},
		{"neghuge-huge", -huge, huge},
	}
	allSkills := uint8(flagFire | flagDash | flagShield | flagSlash)
	// Movement bytes are an int8 on the wire; -128 is the one value whose
	// negation overflows.
	moves := [][2]int8{{1, 0}, {0, 1}, {-1, -1}, {-128, -128}, {127, -128}, {0, 0}}

	for _, tc := range cases {
		s, p1, p2 := newDuel(t)
		// Ten seconds: long enough for every cooldown to cycle.
		for tick := 0; tick < 600; tick++ {
			move := moves[(tick/20)%len(moves)]
			p1.QueueInput(network.PlayerInput{
				MoveX:  move[0],
				MoveZ:  move[1],
				MouseX: tc.mouseX,
				MouseY: tc.mouseY,
				Flags:  allSkills,
			})
			// The opponent walks toward the hostile player and fights
			// back, so hits, blocks and knockback all run.
			p2.QueueInput(network.PlayerInput{
				MoveX:  -1,
				MouseX: p1.X,
				MouseY: p1.Z,
				Flags:  allSkills,
			})
			s.TickStep()
			assertSnapshotFinite(t, s, tc.name, tick)
		}
	}
}

// Two players on exactly the same spot make every "direction to the other
// player" a 0/0. Slash, projectile hit, shield cone and knockback must all
// survive that without writing a NaN into a player.
func TestOverlappingPlayersNeverProduceNonFiniteSnapshot(t *testing.T) {
	s, p1, p2 := newDuel(t)
	allSkills := uint8(flagFire | flagDash | flagShield | flagSlash)

	for tick := 0; tick < 600; tick++ {
		if tick%30 == 0 {
			p2.X, p2.Z = p1.X, p1.Z
			p2.TargetX, p2.TargetZ = p1.TargetX, p1.TargetZ
		}
		press(p1, allSkills)
		press(p2, allSkills)
		s.TickStep()
		assertSnapshotFinite(t, s, "overlap", tick)
	}
}
