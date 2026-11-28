package room

import (
	"io"
	"log"
	"os"
	"strings"
	"testing"
	"unicode/utf8"

	"mirror-duel-server-go/internal/config"
	"mirror-duel-server-go/internal/network"
)

// The ROOM_CREATED frame stores the opponent name behind a single length
// byte, so a name longer than 255 bytes would corrupt the frame. The only
// thing that keeps names short is sanitizeNickname at the join boundary;
// these tests pin that guarantee.

func TestSanitizeNickname(t *testing.T) {
	cases := []struct {
		name string
		in   string
		want string
	}{
		{"plain", "Arif", "Arif"},
		{"empty", "", ""},
		{"only whitespace", " \t\n ", ""},
		{"only control characters", "\x00\x01\x1f\x7f", ""},
		{"trims outer whitespace", "  duel  ", "duel"},
		{"keeps inner space", "red fox", "red fox"},
		{"strips control characters", "a\x00b\nc\x7fd", "abcd"},
		{"trims space exposed by stripping", "\x01 hi \x02", "hi"},
		{"exactly at the limit", "abcdefghijkl", "abcdefghijkl"},
		{"clamps ascii", "abcdefghijklmnop", "abcdefghijkl"},
		{"no trailing space after clamping", "abcdefghijk lmn", "abcdefghijk"},
		{"clamps by rune, not byte", strings.Repeat("ğ", 20), strings.Repeat("ğ", maxNicknameLength)},
		{"clamps 4-byte runes whole", strings.Repeat("😀", 13), strings.Repeat("😀", maxNicknameLength)},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := sanitizeNickname(tc.in)
			if got != tc.want {
				t.Fatalf("sanitizeNickname(%q) = %q, want %q", tc.in, got, tc.want)
			}
			if !utf8.ValidString(got) {
				t.Fatalf("sanitizeNickname(%q) = %q is not valid UTF-8", tc.in, got)
			}
		})
	}
}

func TestSanitizeNicknameIsIdempotent(t *testing.T) {
	for _, in := range []string{"  a\x00 b  ", strings.Repeat("x ", 20), "\xff\xfe bad bytes", "ok"} {
		once := sanitizeNickname(in)
		if twice := sanitizeNickname(once); twice != once {
			t.Errorf("sanitizeNickname not idempotent for %q: %q then %q", in, once, twice)
		}
	}
}

// Whatever a client sends in JOIN_ROOM (at most 255 payload bytes), the
// sanitized name must fit the single length byte of ROOM_CREATED, and the
// frame built from it must still parse back to the same name and grid.
func TestSanitizedNicknameFitsRoomCreatedFrame(t *testing.T) {
	inputs := []string{
		strings.Repeat("a", 255),
		strings.Repeat("😀", 63),         // 252 bytes of 4-byte runes
		strings.Repeat("\xff", 255),     // invalid UTF-8, each byte decodes to U+FFFD
		strings.Repeat("ğ", 127) + "\n", // 2-byte runes plus a control character
	}
	bitmask := []byte{0xA5, 0x5A, 0xFF}
	for _, in := range inputs {
		name := sanitizeNickname(in)
		if n := utf8.RuneCountInString(name); n > maxNicknameLength {
			t.Errorf("sanitized name has %d runes, want <= %d", n, maxNicknameLength)
		}
		if len(name) > maxNicknameLength*utf8.UTFMax {
			t.Errorf("sanitized name is %d bytes, want <= %d", len(name), maxNicknameLength*utf8.UTFMax)
		}

		frame := network.EncodeRoomCreated(7, 2, name, 20, 20, bitmask)
		nameLen := int(frame[3])
		if nameLen != len(name) {
			t.Fatalf("name length byte = %d, want %d (length byte overflowed)", nameLen, len(name))
		}
		if got := string(frame[4 : 4+nameLen]); got != name {
			t.Errorf("name in frame = %q, want %q", got, name)
		}
		rest := frame[4+nameLen:]
		if len(rest) != 2+len(bitmask) || rest[0] != 20 || rest[1] != 20 || string(rest[2:]) != string(bitmask) {
			t.Errorf("grid section after name = %v, want [20 20 %v]", rest, bitmask)
		}
	}
}

// TestMain silences the room logger so a failing test is not buried under
// per-hit and per-join log lines.
func TestMain(m *testing.M) {
	log.SetOutput(io.Discard)
	os.Exit(m.Run())
}

// fakeSession is an in-memory SessionIface that records what it was sent.
type fakeSession struct {
	id           string
	playerID     int
	roomCreated  [][]byte
	snapshots    int
	pongs        [][]byte
	disconnected bool
}

func (f *fakeSession) ID() string                  { return f.id }
func (f *fakeSession) PlayerID() int               { return f.playerID }
func (f *fakeSession) SetPlayerID(id int)          { f.playerID = id }
func (f *fakeSession) SendSnapshot(data []byte)    { f.snapshots++ }
func (f *fakeSession) SendRoomCreated(data []byte) { f.roomCreated = append(f.roomCreated, data) }
func (f *fakeSession) SendPong(data []byte)        { f.pongs = append(f.pongs, data) }
func (f *fakeSession) SendDisconnect()             { f.disconnected = true }

func joinPayload(name string) []byte {
	return append([]byte{byte(len(name))}, name...)
}

// joinAs sends a JOIN_ROOM for a fresh fake session through HandleMessage,
// the same entry point the real server uses.
func joinAs(m *RoomManager, name string) *fakeSession {
	s := &fakeSession{id: name}
	m.HandleMessage(s, &network.SessionMessage{Type: network.MSGJoinRoom, Payload: joinPayload(name)})
	return s
}

// roomOf returns the room holding the session, or nil.
func roomOf(m *RoomManager, s *fakeSession) *GameSession {
	room, _ := m.findPlayerBySession(s)
	return room
}

// lastRoomCreated decodes the header of the most recent ROOM_CREATED frame
// payload: [roomId: u16][myPlayerId: u8][nameLen: u8][name].
func lastRoomCreated(t *testing.T, s *fakeSession) (roomID int, playerID int, opponent string) {
	t.Helper()
	if len(s.roomCreated) == 0 {
		t.Fatalf("%s received no ROOM_CREATED", s.id)
	}
	d := s.roomCreated[len(s.roomCreated)-1]
	if len(d) < 4 || len(d) < 4+int(d[3]) {
		t.Fatalf("ROOM_CREATED too short: %d bytes", len(d))
	}
	return int(d[0]) | int(d[1])<<8, int(d[2]), string(d[4 : 4+int(d[3])])
}

func TestJoinPairsPlayersIntoOneRoom(t *testing.T) {
	m := NewRoomManager(config.Default())
	a := joinAs(m, "alice")
	b := joinAs(m, "bob")

	if len(m.Rooms) != 1 || m.PlayerCount() != 2 {
		t.Fatalf("rooms=%d players=%d, want 1 room with 2 players", len(m.Rooms), m.PlayerCount())
	}
	if a.PlayerID() != 1 || b.PlayerID() != 2 {
		t.Fatalf("player ids = %d, %d, want 1, 2", a.PlayerID(), b.PlayerID())
	}

	// The joiner learns the waiting player's name, and the waiting player
	// is told the joiner's name with its own (unchanged) player id.
	_, bID, bOpp := lastRoomCreated(t, b)
	if bID != 2 || bOpp != "alice" {
		t.Fatalf("bob got id=%d opponent=%q, want 2, alice", bID, bOpp)
	}
	if len(a.roomCreated) != 2 {
		t.Fatalf("alice got %d ROOM_CREATED, want 2 (own join + opponent joined)", len(a.roomCreated))
	}
	_, aID, aOpp := lastRoomCreated(t, a)
	if aID != 1 || aOpp != "bob" {
		t.Fatalf("alice got id=%d opponent=%q, want 1, bob", aID, aOpp)
	}
	if a.snapshots == 0 || b.snapshots == 0 {
		t.Fatalf("initial snapshot not sent to both players (%d, %d)", a.snapshots, b.snapshots)
	}
}

func TestJoinWithEmptyNameIsIgnored(t *testing.T) {
	m := NewRoomManager(config.Default())
	s := joinAs(m, "   ")
	if len(m.Rooms) != 0 || len(s.roomCreated) != 0 || s.PlayerID() != 0 {
		t.Fatalf("blank name must not join: rooms=%d roomCreated=%d id=%d", len(m.Rooms), len(s.roomCreated), s.PlayerID())
	}
}

func TestThirdPlayerGetsNewRoom(t *testing.T) {
	m := NewRoomManager(config.Default())
	a := joinAs(m, "alice")
	joinAs(m, "bob")
	c := joinAs(m, "carol")

	if len(m.Rooms) != 2 {
		t.Fatalf("rooms=%d, want 2", len(m.Rooms))
	}
	if roomOf(m, c) == roomOf(m, a) {
		t.Fatal("third player was placed in the full room")
	}
	if c.PlayerID() != 1 {
		t.Fatalf("carol id=%d, want 1", c.PlayerID())
	}
	if _, _, opp := lastRoomCreated(t, c); opp != "" {
		t.Fatalf("carol opponent=%q, want none", opp)
	}
}

// Either player leaving must free exactly that slot for the next joiner.
func TestRejoinTakesTheFreedSlot(t *testing.T) {
	for _, leaver := range []int{1, 2} {
		m := NewRoomManager(config.Default())
		sessions := map[int]*fakeSession{1: joinAs(m, "alice"), 2: joinAs(m, "bob")}
		room := roomOf(m, sessions[1])

		m.HandleDisconnect(sessions[leaver])
		if len(m.Rooms) != 1 || len(room.Players) != 1 {
			t.Fatalf("leaver %d: rooms=%d players=%d, want room kept open with 1 player", leaver, len(m.Rooms), len(room.Players))
		}

		c := joinAs(m, "carol")
		if c.PlayerID() != leaver {
			t.Fatalf("leaver %d: replacement got id %d", leaver, c.PlayerID())
		}
		if roomOf(m, c) != room || len(m.Rooms) != 1 {
			t.Fatalf("leaver %d: replacement did not rejoin the open room", leaver)
		}
		stayer := sessions[3-leaver]
		if _, id, opp := lastRoomCreated(t, stayer); id != 3-leaver || opp != "carol" {
			t.Fatalf("leaver %d: stayer told id=%d opponent=%q", leaver, id, opp)
		}
	}
}

func TestLastPlayerLeavingRemovesRoom(t *testing.T) {
	m := NewRoomManager(config.Default())
	a := joinAs(m, "alice")
	m.HandleDisconnect(a)
	if len(m.Rooms) != 0 || m.PlayerCount() != 0 {
		t.Fatalf("rooms=%d players=%d, want 0, 0", len(m.Rooms), m.PlayerCount())
	}
}

// Player IDs repeat across rooms, so a disconnect must be matched to its
// own session: leaving one duel must not touch a player in another room.
func TestDisconnectOnlyAffectsOwnRoom(t *testing.T) {
	m := NewRoomManager(config.Default())
	a := joinAs(m, "alice")
	b := joinAs(m, "bob")
	c := joinAs(m, "carol") // player 1 of a second room
	roomAB, roomC := roomOf(m, a), roomOf(m, c)

	m.HandleDisconnect(a)

	if roomOf(m, c) != roomC {
		t.Fatal("carol was removed from her room when alice left another room")
	}
	if roomOf(m, a) != nil {
		t.Fatal("alice is still in a room after disconnecting")
	}
	if roomOf(m, b) != roomAB || len(roomAB.Players) != 1 {
		t.Fatal("bob should be left waiting alone in his room")
	}
	if len(m.Rooms) != 2 {
		t.Fatalf("rooms=%d, want 2", len(m.Rooms))
	}
}

func TestDisconnectOfUnjoinedSessionIsNoOp(t *testing.T) {
	m := NewRoomManager(config.Default())
	joinAs(m, "alice")
	m.HandleDisconnect(&fakeSession{id: "stranger"})
	if len(m.Rooms) != 1 || m.PlayerCount() != 1 {
		t.Fatalf("rooms=%d players=%d, want 1, 1", len(m.Rooms), m.PlayerCount())
	}
}

func TestCleanupEmptyRoomsKeepsOccupiedRooms(t *testing.T) {
	m := NewRoomManager(config.Default())
	a := joinAs(m, "alice")
	m.Rooms = append(m.Rooms, NewGameSession(99, m.Config))

	m.CleanupEmptyRooms()

	if len(m.Rooms) != 1 || m.Rooms[0] != roomOf(m, a) {
		t.Fatalf("rooms=%d, want only alice's room", len(m.Rooms))
	}
}

func TestUpdateBroadcastsOneSnapshotPerTick(t *testing.T) {
	m := NewRoomManager(config.Default())
	a := joinAs(m, "alice")
	b := joinAs(m, "bob")
	a.snapshots, b.snapshots = 0, 0

	m.Update(0.05) // 50ms = two full 16.67ms ticks

	if a.snapshots != 2 || b.snapshots != 2 {
		t.Fatalf("snapshots = %d, %d, want 2 each", a.snapshots, b.snapshots)
	}
}
