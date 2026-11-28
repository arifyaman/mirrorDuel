package room

import (
	"strings"
	"testing"
	"unicode/utf8"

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
