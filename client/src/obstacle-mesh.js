// Geometry of all obstacle cubes as one mesh. Pure maths (no engine), so the
// tile placement and the triangle winding can be unit tested; scene.js turns
// the arrays into a single engine mesh, which makes the whole map one draw
// call in the forward, shadow and depth pre-pass instead of one per cube.
//
// Each `true` cell of the row-major grid is a 1x1 cube centred on the same
// half-integer tile centre the server uses (BuildObstaclesFromGrid() in
// server/internal/config/map.go):
//   x = col - width/2 + 0.5, z = row - height/2 + 0.5
//
// A side face shared by two neighbouring cubes is left out: it sits inside
// the solid, can never be seen and can never catch or cast a shadow. The
// outer faces are exactly those of the separate cubes, with the same flat
// normals, so the picture is the same.

// One entry per cube face: the outward normal n, two in-plane axes u and v
// with u x v = n (which makes the triangles below counter-clockwise seen from
// outside), and the grid neighbour (dCol, dRow) that would hide the face.
// The top and bottom have no neighbour: the map is a single layer.
const FACES = [
  { n: [1, 0, 0], u: [0, 1, 0], v: [0, 0, 1], dCol: 1, dRow: 0 },
  { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0], dCol: -1, dRow: 0 },
  { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0], dCol: 0, dRow: 1 },
  { n: [0, 0, -1], u: [0, 1, 0], v: [1, 0, 0], dCol: 0, dRow: -1 },
  { n: [0, 1, 0], u: [0, 0, 1], v: [1, 0, 0], dCol: 0, dRow: 0 },
  { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1], dCol: 0, dRow: 0 },
];

// Corner signs along (u, v) of the four vertices of a face, in order.
const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]];

function isBlocking(grid, width, height, col, row) {
  return col >= 0 && col < width && row >= 0 && row < height && !!grid[row * width + col];
}

// Builds the merged geometry for a map. `centreY` is the height of the cube
// centres and `size` the edge length of a cube.
// Returns { positions, normals, indices, cubes, faces } with flat arrays
// (3 numbers per vertex, 4 vertices and 6 indices per face), or null when the
// map has no blocking tile at all.
export function buildObstacleGeometry(grid, width, height, centreY = 0, size = 1) {
  if (!grid || !width || !height) return null;

  const half = size / 2;
  const positions = [];
  const normals = [];
  const indices = [];
  let cubes = 0;
  let faces = 0;

  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      if (!grid[row * width + col]) continue;
      cubes++;

      const cx = (col - width / 2 + 0.5) * size;
      const cz = (row - height / 2 + 0.5) * size;

      for (const face of FACES) {
        const hasNeighbour = face.dCol !== 0 || face.dRow !== 0;
        if (hasNeighbour && isBlocking(grid, width, height, col + face.dCol, row + face.dRow)) continue;

        const base = positions.length / 3;
        const { n, u, v } = face;
        for (const [su, sv] of CORNERS) {
          positions.push(
            cx + (n[0] + su * u[0] + sv * v[0]) * half,
            centreY + (n[1] + su * u[1] + sv * v[1]) * half,
            cz + (n[2] + su * u[2] + sv * v[2]) * half
          );
          normals.push(n[0], n[1], n[2]);
        }
        indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
        faces++;
      }
    }
  }

  if (cubes === 0) return null;
  return { positions, normals, indices, cubes, faces };
}
