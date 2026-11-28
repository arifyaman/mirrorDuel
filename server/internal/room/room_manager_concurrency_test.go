package room

import (
	"sync"
	"testing"

	"mirror-duel-server-go/internal/config"
	"mirror-duel-server-go/internal/network"
)

// The real server calls the RoomManager from several goroutines at once: one
// per connected session (HandleMessage, then HandleDisconnect), the 60Hz tick
// loop (Update) and the HTTP health handler (PlayerCount). This test does the
// same with fake sessions. Without the manager lock it fails under
// `go test -race`, and can crash outright with "concurrent map iteration and
// map write" because joins and disconnects edit the room's player map while
// the tick loop walks it.
func TestRoomManagerIsSafeForConcurrentUse(t *testing.T) {
	const (
		clients = 8
		rounds  = 200
	)
	m := NewRoomManager(config.Default())

	stop := make(chan struct{})
	var background sync.WaitGroup
	background.Add(2)
	go func() { // tick loop
		defer background.Done()
		for {
			select {
			case <-stop:
				return
			default:
				m.Update(0.016)
			}
		}
	}()
	go func() { // health check
		defer background.Done()
		for {
			select {
			case <-stop:
				return
			default:
				_ = m.PlayerCount()
			}
		}
	}()

	ping := make([]byte, 12) // timestamp 0, last ping 0
	input := make([]byte, 13)
	input[12] = 0x01 | 0x02 | 0x04 | 0x08 // every skill, so the tick has work to do

	var sessions sync.WaitGroup
	for c := 0; c < clients; c++ {
		sessions.Add(1)
		go func(c int) {
			defer sessions.Done()
			for r := 0; r < rounds; r++ {
				s := &fakeSession{id: "s"}
				m.HandleMessage(s, &network.SessionMessage{Type: network.MSGJoinRoom, Payload: joinPayload("p")})
				m.HandleMessage(s, &network.SessionMessage{Type: network.MSGPlayerInput, Payload: input})
				m.HandleMessage(s, &network.SessionMessage{Type: network.MSGPing, Payload: ping})
				m.HandleDisconnect(s)
			}
		}(c)
	}
	sessions.Wait()
	close(stop)
	background.Wait()

	if n := m.PlayerCount(); n != 0 {
		t.Fatalf("players=%d after every session disconnected, want 0", n)
	}
	m.Update(1) // 60 ticks: enough for the periodic empty-room cleanup
	if len(m.Rooms) != 0 {
		t.Fatalf("rooms=%d after every session disconnected, want 0", len(m.Rooms))
	}
}
