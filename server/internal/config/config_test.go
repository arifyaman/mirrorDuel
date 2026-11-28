package config

import (
	"math"
	"testing"
)

// TestDefaultBalanceNumbers pins every gameplay number in Default().
// These values are the duel's balance and must not drift by accident: a
// failure here means a balance number was edited, which needs an explicit
// decision (and an AGENTS.md update), not a silent change.
func TestDefaultBalanceNumbers(t *testing.T) {
	cfg := Default()

	scalars := []struct {
		name string
		got  float32
		want float32
	}{
		{"FloorSize", cfg.FloorSize, 20},
		{"PlayerSpeed", cfg.PlayerSpeed, 5},
		{"LerpFactor", cfg.LerpFactor, 8},
		{"TurnSpeed", cfg.TurnSpeed, float32(math.Pi * 5.5)},
		{"KnockbackScale", cfg.KnockbackScale, 0.08},
		{"MaxHealth", cfg.MaxHealth, 100},
		{"SkillHealAmount", cfg.SkillHealAmount, 2},
	}
	for _, s := range scalars {
		if s.got != s.want {
			t.Errorf("%s = %v, want %v", s.name, s.got, s.want)
		}
	}

	if want := (ProjectileConfig{Cooldown: 3, Speed: 13.5, MaxReach: 13, Damage: 20}); cfg.Projectile != want {
		t.Errorf("Projectile = %+v, want %+v", cfg.Projectile, want)
	}
	if want := (DashConfig{Cooldown: 7, Distance: 4, Duration: 20.0 / 60.0, EaseOutStart: 0.2}); cfg.Dash != want {
		t.Errorf("Dash = %+v, want %+v", cfg.Dash, want)
	}
	if want := (ShieldConfig{Cooldown: 7, ActiveDuration: 1, PerfectBlockWindow: 0.35}); cfg.Shield != want {
		t.Errorf("Shield = %+v, want %+v", cfg.Shield, want)
	}
	if want := (SlashConfig{Cooldown: 0.5, Damage: 4.2, HitRadius: 0.95, ConeAngle: 85}); cfg.Slash != want {
		t.Errorf("Slash = %+v, want %+v", cfg.Slash, want)
	}
}

// TestDefaultPorts pins the listen ports the client and deploy scripts
// assume when no environment override is given.
func TestDefaultPorts(t *testing.T) {
	cfg := Default()
	if cfg.QUICPort != 4433 {
		t.Errorf("QUICPort = %d, want 4433", cfg.QUICPort)
	}
	if cfg.HTTPPort != 8081 {
		t.Errorf("HTTPPort = %d, want 8081", cfg.HTTPPort)
	}
}

// TestDefaultIsFreshPerCall makes sure callers cannot corrupt each other
// through shared slices: main.go overwrites the obstacle fields in place.
func TestDefaultIsFreshPerCall(t *testing.T) {
	a, b := Default(), Default()
	if a == b {
		t.Fatal("Default() returned the same pointer twice")
	}
	if len(a.ObstacleBitmask) == 0 {
		t.Fatal("ObstacleBitmask is empty, want a packed 20x20 grid")
	}
	a.ObstacleBitmask[0] = 0xFF
	a.Projectile.Damage = 999
	if b.ObstacleBitmask[0] != 0 {
		t.Error("ObstacleBitmask is shared between Default() results")
	}
	if b.Projectile.Damage != 20 {
		t.Error("Projectile config is shared between Default() results")
	}
}
