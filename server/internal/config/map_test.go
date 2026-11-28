package config

import (
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"testing"
)

// writePNG encodes img into a temp file and returns its path.
func writePNG(t *testing.T, img image.Image) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "map.png")
	f, err := os.Create(path)
	if err != nil {
		t.Fatalf("create temp png: %v", err)
	}
	defer f.Close()
	if err := png.Encode(f, img); err != nil {
		t.Fatalf("encode temp png: %v", err)
	}
	return path
}

// whiteMap returns a fully white (empty) image of the given size.
func whiteMap(w, h int) *image.NRGBA {
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	for i := range img.Pix {
		img.Pix[i] = 0xFF
	}
	return img
}

func TestLoadObstacleMapThresholdsPixels(t *testing.T) {
	img := whiteMap(DefaultMapWidth, DefaultMapHeight)
	img.SetNRGBA(0, 0, color.NRGBA{0, 0, 0, 255})        // black: blocking
	img.SetNRGBA(19, 0, color.NRGBA{100, 100, 100, 255}) // dark gray: blocking
	img.SetNRGBA(3, 7, color.NRGBA{200, 200, 200, 255})  // light gray: empty
	img.SetNRGBA(5, 5, color.NRGBA{0, 0, 0, 0})          // transparent black: empty
	img.SetNRGBA(6, 5, color.NRGBA{0, 0, 0, 128})        // half-transparent black: blocking
	img.SetNRGBA(19, 19, color.NRGBA{0, 0, 255, 255})    // pure blue (lum 0.114): blocking
	img.SetNRGBA(0, 19, color.NRGBA{0, 255, 0, 255})     // pure green (lum 0.587): empty

	grid, w, h, err := LoadObstacleMap(writePNG(t, img))
	if err != nil {
		t.Fatalf("LoadObstacleMap: %v", err)
	}
	if w != DefaultMapWidth || h != DefaultMapHeight {
		t.Fatalf("size = %dx%d, want %dx%d", w, h, DefaultMapWidth, DefaultMapHeight)
	}
	if len(grid) != w*h {
		t.Fatalf("len(grid) = %d, want %d", len(grid), w*h)
	}

	want := map[[2]int]bool{ // {col, row}
		{0, 0}: true, {19, 0}: true, {6, 5}: true, {19, 19}: true,
	}
	for row := 0; row < h; row++ {
		for col := 0; col < w; col++ {
			if got := grid[row*w+col]; got != want[[2]int{col, row}] {
				t.Errorf("tile col=%d row=%d blocking = %v, want %v", col, row, got, !got)
			}
		}
	}
}

func TestLoadObstacleMapErrors(t *testing.T) {
	t.Run("missing file", func(t *testing.T) {
		if _, _, _, err := LoadObstacleMap(filepath.Join(t.TempDir(), "nope.png")); err == nil {
			t.Fatal("expected an error for a missing file")
		}
	})
	t.Run("not a png", func(t *testing.T) {
		path := filepath.Join(t.TempDir(), "bad.png")
		if err := os.WriteFile(path, []byte("not a png"), 0o644); err != nil {
			t.Fatal(err)
		}
		if _, _, _, err := LoadObstacleMap(path); err == nil {
			t.Fatal("expected an error for invalid PNG data")
		}
	})
	t.Run("wrong size", func(t *testing.T) {
		if _, _, _, err := LoadObstacleMap(writePNG(t, whiteMap(10, 20))); err == nil {
			t.Fatal("expected an error for a 10x20 image")
		}
	})
}

// The shipped default map must load and keep both spawn tiles free.
func TestDefaultMapAssetLoads(t *testing.T) {
	grid, w, h, err := LoadObstacleMap(filepath.Join("..", "..", "assets", "map.png"))
	if err != nil {
		t.Fatalf("default map failed to load: %v", err)
	}
	blocked := 0
	for _, b := range grid {
		if b {
			blocked++
		}
	}
	if blocked == 0 {
		t.Error("default map has no blocking tiles")
	}
	// Spawns are at x=-2 and x=2, z=0; both sit on a tile corner, so check
	// the four tiles touching each spawn point.
	for _, spawnX := range []int{-2, 2} {
		for _, col := range []int{spawnX + w/2 - 1, spawnX + w/2} {
			for _, row := range []int{h/2 - 1, h / 2} {
				if grid[row*w+col] {
					t.Errorf("tile col=%d row=%d next to spawn x=%d is blocked", col, row, spawnX)
				}
			}
		}
	}
}

func TestEmptyObstacleGrid(t *testing.T) {
	grid := EmptyObstacleGrid(DefaultMapWidth, DefaultMapHeight)
	if len(grid) != DefaultMapWidth*DefaultMapHeight {
		t.Fatalf("len = %d, want %d", len(grid), DefaultMapWidth*DefaultMapHeight)
	}
	for i, b := range grid {
		if b {
			t.Fatalf("tile %d is blocked in an empty grid", i)
		}
	}
	if obs := BuildObstaclesFromGrid(grid, DefaultMapWidth, DefaultMapHeight); len(obs) != 0 {
		t.Errorf("empty grid produced %d obstacles", len(obs))
	}
}

func TestBuildObstaclesFromGridTileCenters(t *testing.T) {
	w, h := DefaultMapWidth, DefaultMapHeight
	grid := EmptyObstacleGrid(w, h)
	grid[0*w+0] = true   // top-left corner
	grid[9*w+10] = true  // just right of / above the origin
	grid[19*w+19] = true // bottom-right corner

	got := BuildObstaclesFromGrid(grid, w, h)
	want := []Obstacle{ // row-major order; x = col - 9.5, z = row - 9.5
		{X: -9.5, Z: -9.5, HalfWidth: 0.5, HalfDepth: 0.5},
		{X: 0.5, Z: -0.5, HalfWidth: 0.5, HalfDepth: 0.5},
		{X: 9.5, Z: 9.5, HalfWidth: 0.5, HalfDepth: 0.5},
	}
	if len(got) != len(want) {
		t.Fatalf("got %d obstacles, want %d", len(got), len(want))
	}
	for i := range want {
		if got[i] != want[i] {
			t.Errorf("obstacle %d = %+v, want %+v", i, got[i], want[i])
		}
	}
}

func TestPackObstacleBitmask(t *testing.T) {
	t.Run("LSB-first bit order", func(t *testing.T) {
		grid := make([]bool, 16)
		grid[0] = true // byte 0, bit 0
		grid[7] = true // byte 0, bit 7
		grid[9] = true // byte 1, bit 1
		got := PackObstacleBitmask(grid, 4, 4)
		want := []byte{0x81, 0x02}
		if len(got) != len(want) || got[0] != want[0] || got[1] != want[1] {
			t.Errorf("bitmask = %#v, want %#v", got, want)
		}
	})
	t.Run("rounds up to whole bytes", func(t *testing.T) {
		grid := make([]bool, 9)
		grid[8] = true
		got := PackObstacleBitmask(grid, 3, 3)
		if len(got) != 2 || got[0] != 0 || got[1] != 0x01 {
			t.Errorf("bitmask = %#v, want [0x00 0x01]", got)
		}
	})
	t.Run("default grid size round trips", func(t *testing.T) {
		w, h := DefaultMapWidth, DefaultMapHeight
		grid := EmptyObstacleGrid(w, h)
		for i := range grid {
			grid[i] = i%3 == 0 || i%7 == 0
		}
		mask := PackObstacleBitmask(grid, w, h)
		if len(mask) != 50 {
			t.Fatalf("len = %d, want 50", len(mask))
		}
		// Unpack the same way the client does.
		for i, wantBit := range grid {
			if gotBit := mask[i>>3]&(1<<uint(i&7)) != 0; gotBit != wantBit {
				t.Fatalf("bit %d = %v, want %v", i, gotBit, wantBit)
			}
		}
	})
}

func TestDefaultConfigStartsWithEmptyArena(t *testing.T) {
	cfg := Default()
	if len(cfg.Obstacles) != 0 {
		t.Errorf("Default() has %d obstacles, want 0", len(cfg.Obstacles))
	}
	if cfg.ObstacleGridWidth != DefaultMapWidth || cfg.ObstacleGridHeight != DefaultMapHeight {
		t.Errorf("grid size = %dx%d", cfg.ObstacleGridWidth, cfg.ObstacleGridHeight)
	}
	for i, b := range cfg.ObstacleBitmask {
		if b != 0 {
			t.Fatalf("bitmask byte %d = %#x, want 0", i, b)
		}
	}
}
