// Package style holds source-level guards for the server tree. It has no
// runtime code; the tests read the Go sources as text.
package style

import (
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// serverRoot is the server module root, relative to this package directory.
const serverRoot = "../.."

// emDash is spelled as an escape so this file passes its own check.
const emDash = "\u2014"

// TestNoEmDashInGoSources mirrors client/test/source-style.test.js: comments
// and log messages use the plain dash "-".
func TestNoEmDashInGoSources(t *testing.T) {
	checked := 0
	err := filepath.WalkDir(serverRoot, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() || !strings.HasSuffix(path, ".go") {
			return nil
		}
		data, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		checked++
		for i, line := range strings.Split(string(data), "\n") {
			if strings.Contains(line, emDash) {
				t.Errorf("%s:%d contains an em dash; use a plain dash", path, i+1)
			}
		}
		return nil
	})
	if err != nil {
		t.Fatalf("walking %s: %v", serverRoot, err)
	}
	// Guards against the walk silently finding nothing (wrong root).
	if checked < 5 {
		t.Fatalf("only %d Go files checked under %s; expected the whole server tree", checked, serverRoot)
	}
}
