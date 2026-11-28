// Geometry of the floor grid lines as merged meshes. Pure maths (no engine),
// so the layout can be unit tested; scene.js turns each set of lines into one
// engine mesh, which makes the grid 2 draw calls per pass (one per material)
// instead of one per line.
//
// A line is an axis-aligned box given by its centre `pos` and its full size
// `scale`, the same numbers the separate box entities used as position and
// local scale.

export const GRID_HALF_LINES = 8;   // minor lines on each side of the centre line
const GRID_LENGTH = 20;             // the arena is 20x20
const GRID_Y = -0.47;               // centre height of the lines
const GRID_HEIGHT = 0.01;
const MAJOR_WIDTH = 0.015;
const MINOR_WIDTH = 0.008;

// The two bright centre lines (along x and along z through the origin).
export function majorGridBoxes() {
  return [
    { pos: [0, GRID_Y, 0], scale: [GRID_LENGTH, GRID_HEIGHT, MAJOR_WIDTH] },
    { pos: [0, GRID_Y, 0], scale: [MAJOR_WIDTH, GRID_HEIGHT, GRID_LENGTH] },
  ];
}

// The dim lines at every other integer coordinate from -8 to 8.
export function minorGridBoxes() {
  const boxes = [];
  for (let i = -GRID_HALF_LINES; i <= GRID_HALF_LINES; i++) {
    if (i === 0) continue;
    boxes.push({ pos: [0, GRID_Y, i], scale: [GRID_LENGTH, GRID_HEIGHT, MINOR_WIDTH] });
    boxes.push({ pos: [i, GRID_Y, 0], scale: [MINOR_WIDTH, GRID_HEIGHT, GRID_LENGTH] });
  }
  return boxes;
}

// One entry per box face: the outward normal n and two in-plane axes u and v
// with u x v = n, which makes the triangles counter-clockwise seen from
// outside (same convention as obstacle-mesh.js).
const FACES = [
  { n: [1, 0, 0], u: [0, 1, 0], v: [0, 0, 1] },
  { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
  { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] },
  { n: [0, 0, -1], u: [0, 1, 0], v: [1, 0, 0] },
  { n: [0, 1, 0], u: [0, 0, 1], v: [1, 0, 0] },
  { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] },
];

const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]];

// Builds one merged geometry for a list of boxes, in world space.
// With `skipBottom` the downward face of every box is left out: the grid
// lines lie on the floor, so that face is back-face culled from any camera
// above the floor and never drawn.
// Returns { positions, normals, indices, boxes, faces } with flat arrays
// (3 numbers per vertex, 4 vertices and 6 indices per face), or null for an
// empty list.
export function buildBoxGeometry(boxes, { skipBottom = false } = {}) {
  if (!boxes || boxes.length === 0) return null;

  const positions = [];
  const normals = [];
  const indices = [];
  let faces = 0;

  for (const { pos, scale } of boxes) {
    const half = [scale[0] / 2, scale[1] / 2, scale[2] / 2];
    for (const { n, u, v } of FACES) {
      if (skipBottom && n[1] === -1) continue;
      const base = positions.length / 3;
      for (const [su, sv] of CORNERS) {
        for (let axis = 0; axis < 3; axis++) {
          positions.push(pos[axis] + (n[axis] + su * u[axis] + sv * v[axis]) * half[axis]);
        }
        normals.push(n[0], n[1], n[2]);
      }
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
      faces++;
    }
  }

  return { positions, normals, indices, boxes: boxes.length, faces };
}
