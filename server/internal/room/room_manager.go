package room

import (
	"log"
	"strings"
	"sync"
	"unicode"

	"mirror-duel-server-go/internal/config"
	"mirror-duel-server-go/internal/network"
)

// maxNicknameLength bounds player display names (matches the client's
// <input maxlength="12">).
const maxNicknameLength = 12

// SessionIface is the interface that both room.Session and network sessions implement.
type SessionIface interface {
	ID() string
	PlayerID() int
	SetPlayerID(id int)
	SendSnapshot(data []byte)
	SendRoomCreated(data []byte)
	SendPong(data []byte)
	SendDisconnect()
}

// RoomManager handles matchmaking, input routing, tick loop, and state broadcast.
//
// It is called from several goroutines at once: one per connected session
// (HandleMessage, HandleDisconnect), the tick loop (Update) and the HTTP
// health handler (PlayerCount). mu makes those entry points take turns, so
// the room list, each room's player map and each player's input buffer are
// only ever touched by one goroutine at a time. The unexported helpers and
// CleanupEmptyRooms expect the caller to hold mu. Nothing blocks while it is
// held: session sends only enqueue. A room's own lock is always taken after
// mu, never before.
type RoomManager struct {
	mu              sync.Mutex
	Config          *config.Config
	Rooms           []*GameSession
	NextRoomID      int
	TickAccumulator float32
	TickCounter     int
}

// NewRoomManager creates a new RoomManager.
func NewRoomManager(cfg *config.Config) *RoomManager {
	return &RoomManager{
		Config:          cfg,
		Rooms:           make([]*GameSession, 0),
		NextRoomID:      1,
		TickAccumulator: 0,
		TickCounter:     0,
	}
}

// HandleMessage routes incoming messages to the appropriate handler.
func (m *RoomManager) HandleMessage(session SessionIface, msg *network.SessionMessage) {
	m.mu.Lock()
	defer m.mu.Unlock()
	switch msg.Type {
	case network.MSGJoinRoom:
		m.handleJoinRoom(session, msg.Payload)
	case network.MSGPlayerInput:
		m.handlePlayerInput(session, msg.Payload)
	case network.MSGPing:
		m.handlePing(session, msg.Payload)
	}
}

// handlePing stores the sender's self-reported RTT (if provided) and replies
// with a PONG that echoes the original timestamp (for the client's own RTT
// measurement, unchanged) plus the sender's opponent's last known RTT
// (-1 if unknown), piggybacked on the same round trip - deliberately not a
// separate push message or embedded in STATE_SNAPSHOT, since ping only
// updates ~once/sec (the PING cadence) while snapshots go out at 60Hz.
func (m *RoomManager) handlePing(session SessionIface, payload []byte) {
	pingData := network.DecodePing(payload)
	if pingData == nil {
		// Malformed/too-short payload - nothing meaningful to embed, but
		// keep the lenient prior behavior of echoing it back unchanged.
		session.SendPong(payload)
		return
	}

	opponentPing := float32(-1)
	if room, self := m.findPlayerBySession(session); self != nil {
		if pingData.LastPing >= 0 {
			self.Ping = pingData.LastPing
		}
		for _, player := range room.Players {
			if player.ID != self.ID {
				opponentPing = player.Ping
			}
		}
	}

	session.SendPong(network.EncodeOpponentPingPong(pingData.Timestamp, opponentPing))
}

// findPlayerBySession locates the room and Player entry owned by the given
// session, or (nil, nil) if the session isn't in any room.
func (m *RoomManager) findPlayerBySession(session SessionIface) (*GameSession, *Player) {
	for _, room := range m.Rooms {
		for _, player := range room.Players {
			if player.Session == session {
				return room, player
			}
		}
	}
	return nil, nil
}

// sanitizeNickname trims whitespace, strips control characters, and clamps
// to maxNicknameLength runes (rune-safe, not a raw byte slice) as
// defense-in-depth. The client already enforces this via <input
// maxlength="12">, but a modified/malicious client could otherwise send an
// arbitrary string up to 255 bytes (the wire format's length-prefix limit).
func sanitizeNickname(name string) string {
	name = strings.TrimSpace(name)

	var b strings.Builder
	for _, r := range name {
		if unicode.IsControl(r) {
			continue
		}
		b.WriteRune(r)
	}
	name = strings.TrimSpace(b.String())

	runes := []rune(name)
	if len(runes) > maxNicknameLength {
		runes = runes[:maxNicknameLength]
	}
	// Clamping can cut right after an inner space; trim again so the name
	// never ends in whitespace.
	return strings.TrimSpace(string(runes))
}

func (m *RoomManager) handleJoinRoom(session SessionIface, payload []byte) {
	name := sanitizeNickname(network.DecodeJoinRoom(payload))
	if name == "" {
		log.Printf("[Room] Invalid join room payload from %s", session.ID())
		return
	}

	result := m.join(session, name)
	if result == nil {
		return
	}

	roomCreated := network.EncodeRoomCreated(
		result.RoomID,
		uint8(result.PlayerID),
		result.OpponentName,
		uint8(m.Config.ObstacleGridWidth),
		uint8(m.Config.ObstacleGridHeight),
		m.Config.ObstacleBitmask,
	)
	session.SendRoomCreated(roomCreated)

	// Notify any already-connected player(s) in the room of the new
	// opponent's name and send the initial snapshot to all players.
	for _, room := range m.Rooms {
		if room.RoomID != int(result.RoomID) {
			continue
		}
		for _, p := range room.Players {
			if p.ID != result.PlayerID && p.Session != nil {
				otherRoomCreated := network.EncodeRoomCreated(
					uint16(room.RoomID),
					uint8(p.ID),
					name,
					uint8(m.Config.ObstacleGridWidth),
					uint8(m.Config.ObstacleGridHeight),
					m.Config.ObstacleBitmask,
				)
				p.Session.SendRoomCreated(otherRoomCreated)
			}
		}
		tick, players, projectiles := room.GetSnapshot()
		data := network.EncodeStateSnapshot(tick, players, projectiles, nil)
		for _, p := range room.Players {
			if p.Session != nil {
				p.Session.SendSnapshot(data)
			}
		}
		break
	}
}

type JoinResult struct {
	RoomID       uint16
	PlayerID     int
	OpponentName string
}

func (m *RoomManager) join(session SessionIface, playerName string) *JoinResult {
	// Priority 1: Find a room with exactly 1 player waiting for a duel
	var room *GameSession
	for _, r := range m.Rooms {
		if len(r.Players) == 1 {
			room = r
			break
		}
	}

	// Priority 2: Find any room with < 2 players
	if room == nil {
		for _, r := range m.Rooms {
			if len(r.Players) < 2 {
				room = r
				break
			}
		}
	}

	// Create new room if none available
	if room == nil {
		roomID := m.NextRoomID
		m.NextRoomID++
		room = NewGameSession(roomID, m.Config)
		m.Rooms = append(m.Rooms, room)
		log.Printf("[Room] Created room %d", roomID)
	}

	var playerID int
	for _, id := range []int{1, 2} {
		if _, taken := room.Players[id]; !taken {
			playerID = id
			break
		}
	}
	if playerID == 0 {
		log.Printf("[Room] %s tried to join full room %d", playerName, room.RoomID)
		return nil
	}
	_ = room.AddPlayer(playerID, playerName, session)
	session.SetPlayerID(playerID)

	// Find opponent
	var opponentName string
	for _, id := range []int{1, 2} {
		if id != playerID {
			if other, ok := room.Players[id]; ok {
				opponentName = other.Name
			}
		}
	}

	log.Printf("[Room] Player %d (%s) joined room %d", playerID, playerName, room.RoomID)

	return &JoinResult{
		RoomID:       uint16(room.RoomID),
		PlayerID:     playerID,
		OpponentName: opponentName,
	}
}

func (m *RoomManager) handlePlayerInput(session SessionIface, payload []byte) {
	input := network.DecodePlayerInput(payload)
	if input == nil {
		return
	}

	// Find the player for this session
	if _, player := m.findPlayerBySession(session); player != nil {
		player.QueueInput(*input)
	}
}

// Update is called every frame by the game loop.
func (m *RoomManager) Update(dt float32) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.TickAccumulator += dt * 1000 // convert seconds to ms
	for m.TickAccumulator >= 16.67 {
		m.TickAccumulator -= 16.67
		m.tickStep()
	}
}

func (m *RoomManager) tickStep() {
	m.TickCounter++
	for _, room := range m.Rooms {
		room.TickStep()
	}
	// Cleanup empty rooms every 30 ticks (~0.5 seconds)
	if m.TickCounter%30 == 0 {
		m.CleanupEmptyRooms()
	}
	m.broadcast()
}

func (m *RoomManager) broadcast() {
	for _, room := range m.Rooms {
		if len(room.Players) == 0 {
			continue
		}
		tick, players, projectiles := room.GetSnapshot()
		events := room.GetPendingEvents()
		data := network.EncodeStateSnapshot(tick, players, projectiles, events)
		for _, player := range room.Players {
			if player.Session != nil {
				player.Session.SendSnapshot(data)
			}
		}
	}
}

// HandleDisconnect is called when a session closes.
//
// The player is looked up by session identity, not by player ID: IDs are
// only unique within a room (every room has a player 1), so matching on the
// ID alone would remove a player from the wrong room once more than one
// room exists.
func (m *RoomManager) HandleDisconnect(session SessionIface) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for i, room := range m.Rooms {
		room.mu.Lock()
		playerID := 0
		for id, player := range room.Players {
			if player.Session == session {
				playerID = id
				break
			}
		}
		if playerID == 0 {
			room.mu.Unlock()
			continue
		}

		delete(room.Players, playerID)
		remaining := len(room.Players)
		room.mu.Unlock()

		if remaining == 0 {
			m.Rooms = append(m.Rooms[:i], m.Rooms[i+1:]...)
			log.Printf("[Room] Player %d disconnected, empty room %d removed", playerID, room.RoomID)
		} else {
			log.Printf("[Room] Player %d disconnected, room %d now has %d player(s) waiting", playerID, room.RoomID, remaining)
		}
		return
	}
}

// CleanupEmptyRooms removes rooms with no players connected.
// Called periodically during the tick step to prevent room accumulation.
// The caller must hold m.mu (the tick step does).
func (m *RoomManager) CleanupEmptyRooms() {
	for i := len(m.Rooms) - 1; i >= 0; i-- {
		room := m.Rooms[i]
		room.mu.Lock()
		if len(room.Players) == 0 {
			room.mu.Unlock()
			log.Printf("[Room] Removed empty room %d", room.RoomID)
			m.Rooms = append(m.Rooms[:i], m.Rooms[i+1:]...)
		} else {
			room.mu.Unlock()
		}
	}
}

// Cleanup removes all rooms.
func (m *RoomManager) Cleanup() {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.Rooms = nil
}

// PlayerCount returns the total number of connected players.
func (m *RoomManager) PlayerCount() int {
	m.mu.Lock()
	defer m.mu.Unlock()
	count := 0
	for _, room := range m.Rooms {
		count += len(room.Players)
	}
	return count
}
