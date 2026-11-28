package network

import (
	"encoding/binary"
	"math"
	"testing"
)

// The tests below pin the wire layout byte-for-byte. The JavaScript client
// (client/src/network/protocol.js) decodes with the same hard-coded offsets,
// so any change that makes these fail is a protocol break.

func f32At(t *testing.T, buf []byte, off int) float32 {
	t.Helper()
	if off+4 > len(buf) {
		t.Fatalf("f32 read at %d overruns buffer of %d bytes", off, len(buf))
	}
	return math.Float32frombits(binary.LittleEndian.Uint32(buf[off : off+4]))
}

func TestMessageTypeConstants(t *testing.T) {
	cases := []struct {
		name string
		got  int
		want int
	}{
		{"MSGJoinRoom", MSGJoinRoom, 1},
		{"MSGPlayerInput", MSGPlayerInput, 2},
		{"MSGPing", MSGPing, 3},
		{"MSGStateSnapshot", MSGStateSnapshot, 16},
		{"MSGRoomCreated", MSGRoomCreated, 17},
		{"MSGPong", MSGPong, 18},
		{"MSGDisconnect", MSGDisconnect, 255},
		{"InputSize", InputSize, 13},
		{"EventSlash", EventSlash, 1},
		{"EventPerfectBlock", EventPerfectBlock, 2},
		{"EventShieldBlock", EventShieldBlock, 3},
		{"SnapshotPlayerSize", SnapshotPlayerSize, 37},
		{"SnapshotProjectileSize", SnapshotProjectileSize, 32},
	}
	for _, c := range cases {
		if c.got != c.want {
			t.Errorf("%s = %d, want %d", c.name, c.got, c.want)
		}
	}
}

func TestEncodeStateSnapshotEmpty(t *testing.T) {
	buf := EncodeStateSnapshot(0x1234, nil, nil, nil)
	want := []byte{0x34, 0x12, 0, 0, 0}
	if string(buf) != string(want) {
		t.Fatalf("empty snapshot = %v, want %v", buf, want)
	}
}

func TestEncodeStateSnapshotLayout(t *testing.T) {
	players := []PlayerSnapshot{
		{ID: 1, X: -2, Y: -0.2, Z: 0.5, Angle: 1.5, Cooldown: 3, Health: 100, DashCooldown: 7, ShieldCooldown: 6.5, SlashCooldown: 0.5},
		{ID: 2, X: 2, Y: -0.2, Z: -0.5, Angle: -1.5, Cooldown: 0, Health: 42.5, DashCooldown: 1, ShieldCooldown: 2, SlashCooldown: 0.25},
	}
	projectiles := []ProjectileSnapshot{
		{ID: 9, SpawnTick: 0xBEEF, StartX: 1, Y: -0.2, StartZ: 3, DirX: 0.6, DirZ: -0.8, Speed: 13.5, MaxReach: 8, OwnerID: 2},
	}
	slash := EncodePositionalEventPayload(1, 4, 5, 6)
	events := []GameEvent{
		{Type: EventSlash, Payload: slash},
		{Type: EventPerfectBlock, Payload: EncodePositionalEventPayload(2, 7, 8, 9)},
	}

	buf := EncodeStateSnapshot(65535, players, projectiles, events)

	wantLen := 2 + 1 + 2*SnapshotPlayerSize + 1 + SnapshotProjectileSize + 1 + 2*(1+13)
	if len(buf) != wantLen {
		t.Fatalf("len = %d, want %d", len(buf), wantLen)
	}
	if tick := binary.LittleEndian.Uint16(buf[0:2]); tick != 65535 {
		t.Errorf("tick = %d, want 65535", tick)
	}
	if buf[2] != 2 {
		t.Errorf("playerCount = %d, want 2", buf[2])
	}

	b := 3
	for i, p := range players {
		if buf[b] != p.ID {
			t.Errorf("player %d id = %d, want %d", i, buf[b], p.ID)
		}
		// Field order is part of the protocol: x, y, z, angle, cooldown,
		// health, dashCooldown, shieldCooldown, slashCooldown.
		want := []float32{p.X, p.Y, p.Z, p.Angle, p.Cooldown, p.Health, p.DashCooldown, p.ShieldCooldown, p.SlashCooldown}
		for j, w := range want {
			if got := f32At(t, buf, b+1+j*4); got != w {
				t.Errorf("player %d float %d = %v, want %v", i, j, got, w)
			}
		}
		b += SnapshotPlayerSize
	}

	if buf[b] != 1 {
		t.Fatalf("projCount = %d, want 1", buf[b])
	}
	b++
	pr := projectiles[0]
	if buf[b] != pr.ID {
		t.Errorf("projectile id = %d, want %d", buf[b], pr.ID)
	}
	if st := binary.LittleEndian.Uint16(buf[b+1 : b+3]); st != pr.SpawnTick {
		t.Errorf("spawnTick = %#x, want %#x", st, pr.SpawnTick)
	}
	wantProj := []float32{pr.StartX, pr.Y, pr.StartZ, pr.DirX, pr.DirZ, pr.Speed, pr.MaxReach}
	for j, w := range wantProj {
		if got := f32At(t, buf, b+3+j*4); got != w {
			t.Errorf("projectile float %d = %v, want %v", j, got, w)
		}
	}
	if owner := buf[b+SnapshotProjectileSize-1]; owner != pr.OwnerID {
		t.Errorf("ownerId = %d, want %d", owner, pr.OwnerID)
	}
	b += SnapshotProjectileSize

	if buf[b] != 2 {
		t.Fatalf("eventCount = %d, want 2", buf[b])
	}
	b++
	for i, e := range events {
		if buf[b] != e.Type {
			t.Errorf("event %d type = %d, want %d", i, buf[b], e.Type)
		}
		if got := buf[b+1 : b+1+len(e.Payload)]; string(got) != string(e.Payload) {
			t.Errorf("event %d payload = %v, want %v", i, got, e.Payload)
		}
		b += 1 + len(e.Payload)
	}
	if b != len(buf) {
		t.Errorf("consumed %d bytes, buffer has %d", b, len(buf))
	}
}

func TestEncodePositionalEventPayload(t *testing.T) {
	buf := EncodePositionalEventPayload(2, 1.25, -3.5, 0.75)
	if len(buf) != 13 {
		t.Fatalf("len = %d, want 13", len(buf))
	}
	if buf[0] != 2 {
		t.Errorf("playerId = %d, want 2", buf[0])
	}
	for i, w := range []float32{1.25, -3.5, 0.75} {
		if got := f32At(t, buf, 1+i*4); got != w {
			t.Errorf("float %d = %v, want %v", i, got, w)
		}
	}
}

func TestEncodeRoomCreated(t *testing.T) {
	bitmask := []byte{0xAA, 0x55, 0x01}
	buf := EncodeRoomCreated(0x0102, 2, "Ayşe", 20, 20, bitmask)

	name := "Ayşe" // multi-byte: nameLen must count bytes, not runes
	if len(buf) != 4+len(name)+2+len(bitmask) {
		t.Fatalf("len = %d, want %d", len(buf), 4+len(name)+2+len(bitmask))
	}
	if id := binary.LittleEndian.Uint16(buf[0:2]); id != 0x0102 {
		t.Errorf("roomId = %#x, want 0x0102", id)
	}
	if buf[2] != 2 {
		t.Errorf("myPlayerId = %d, want 2", buf[2])
	}
	if int(buf[3]) != len(name) {
		t.Errorf("nameLen = %d, want %d", buf[3], len(name))
	}
	if got := string(buf[4 : 4+len(name)]); got != name {
		t.Errorf("name = %q, want %q", got, name)
	}
	b := 4 + len(name)
	if buf[b] != 20 || buf[b+1] != 20 {
		t.Errorf("grid = %dx%d, want 20x20", buf[b], buf[b+1])
	}
	if got := buf[b+2:]; string(got) != string(bitmask) {
		t.Errorf("bitmask = %v, want %v", got, bitmask)
	}
}

func TestEncodeRoomCreatedNoOpponent(t *testing.T) {
	buf := EncodeRoomCreated(7, 1, "", 20, 20, nil)
	want := []byte{7, 0, 1, 0, 20, 20}
	if string(buf) != string(want) {
		t.Fatalf("got %v, want %v", buf, want)
	}
}

func TestEncodeOpponentPingPong(t *testing.T) {
	buf := EncodeOpponentPingPong(123456.789, 42.5)
	if len(buf) != 12 {
		t.Fatalf("len = %d, want 12", len(buf))
	}
	if ts := math.Float64frombits(binary.LittleEndian.Uint64(buf[0:8])); ts != 123456.789 {
		t.Errorf("timestamp = %v, want 123456.789", ts)
	}
	if got := f32At(t, buf, 8); got != 42.5 {
		t.Errorf("opponentPingMs = %v, want 42.5", got)
	}
}

func TestDecodePing(t *testing.T) {
	if DecodePing(make([]byte, 7)) != nil {
		t.Error("7-byte payload should be rejected")
	}

	legacy := make([]byte, 8)
	binary.LittleEndian.PutUint64(legacy, math.Float64bits(1500.25))
	p := DecodePing(legacy)
	if p == nil {
		t.Fatal("8-byte payload rejected")
	}
	if p.Timestamp != 1500.25 || p.LastPing != -1 {
		t.Errorf("legacy ping = %+v, want timestamp 1500.25 and LastPing -1", *p)
	}

	// A PONG-shaped buffer has the same [f64][f32] layout as an extended PING.
	p = DecodePing(EncodeOpponentPingPong(99.5, 37))
	if p == nil {
		t.Fatal("12-byte payload rejected")
	}
	if p.Timestamp != 99.5 || p.LastPing != 37 {
		t.Errorf("extended ping = %+v, want timestamp 99.5 and LastPing 37", *p)
	}

	// 9..11 bytes: the trailing partial float is ignored, not read.
	if p = DecodePing(append(legacy, 1, 2, 3)); p == nil || p.LastPing != -1 {
		t.Errorf("11-byte ping = %+v, want LastPing -1", p)
	}
}

func TestDecodePlayerInput(t *testing.T) {
	if DecodePlayerInput(make([]byte, InputSize-1)) != nil {
		t.Error("short input should be rejected")
	}

	buf := make([]byte, InputSize)
	binary.LittleEndian.PutUint16(buf[0:2], 0xFFFE)
	buf[2] = 0xFF // -1
	buf[3] = 1
	binary.LittleEndian.PutUint32(buf[4:8], math.Float32bits(-7.25))
	binary.LittleEndian.PutUint32(buf[8:12], math.Float32bits(3.5))
	buf[12] = 0x0F

	// Trailing bytes after the 13-byte record must be ignored.
	in := DecodePlayerInput(append(buf, 0xEE))
	if in == nil {
		t.Fatal("valid input rejected")
	}
	want := PlayerInput{Tick: 0xFFFE, MoveX: -1, MoveZ: 1, MouseX: -7.25, MouseY: 3.5, Flags: 0x0F}
	if *in != want {
		t.Errorf("input = %+v, want %+v", *in, want)
	}
}

// The movement bytes are reduced to their sign, so an out-of-range byte can
// not steer off the 8 key directions and -128 (whose int8 negation is itself)
// can not move the player the wrong way.
func TestDecodePlayerInputClampsMovementToSign(t *testing.T) {
	cases := []struct {
		wire byte
		want int8
	}{
		{0x00, 0}, {0x01, 1}, {0xFF, -1},
		{0x02, 1}, {0x7F, 1}, {0xFE, -1}, {0x81, -1}, {0x80, -1},
	}
	for _, c := range cases {
		buf := make([]byte, InputSize)
		buf[2] = c.wire
		buf[3] = c.wire
		in := DecodePlayerInput(buf)
		if in == nil {
			t.Fatalf("byte 0x%02X: valid input rejected", c.wire)
		}
		if in.MoveX != c.want || in.MoveZ != c.want {
			t.Errorf("byte 0x%02X: move = (%d, %d), want (%d, %d)", c.wire, in.MoveX, in.MoveZ, c.want, c.want)
		}
	}
}

func TestDecodeJoinRoom(t *testing.T) {
	cases := []struct {
		name string
		data []byte
		want string
	}{
		{"empty payload", nil, ""},
		{"zero length name", []byte{0}, ""},
		{"ascii", []byte{3, 'B', 'o', 'b'}, "Bob"},
		{"trailing bytes ignored", []byte{2, 'A', 'l', 'x'}, "Al"},
		{"declared length overruns payload", []byte{5, 'A', 'l'}, ""},
		{"multi-byte utf8", append([]byte{byte(len("Ayşe"))}, "Ayşe"...), "Ayşe"},
	}
	for _, c := range cases {
		if got := DecodeJoinRoom(c.data); got != c.want {
			t.Errorf("%s: got %q, want %q", c.name, got, c.want)
		}
	}
}
