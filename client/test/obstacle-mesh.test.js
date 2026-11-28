import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildObstacleGeometry } from '../src/obstacle-mesh.js';

function vertex(geo, i) {
  return [geo.positions[i * 3], geo.positions[i * 3 + 1], geo.positions[i * 3 + 2]];
}

function bounds(geo) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < geo.positions.length / 3; i++) {
    vertex(geo, i).forEach((value, axis) => {
      min[axis] = Math.min(min[axis], value);
      max[axis] = Math.max(max[axis], value);
    });
  }
  return { min, max };
}

test('a map without blocking tiles has no geometry', () => {
  assert.equal(buildObstacleGeometry(null, 0, 0), null);
  assert.equal(buildObstacleGeometry([true], 0, 1), null);
  assert.equal(buildObstacleGeometry([false, false, false, false], 2, 2), null);
});

test('a lone cube has all six faces: 24 vertices, 12 triangles', () => {
  const geo = buildObstacleGeometry([true], 1, 1);
  assert.equal(geo.cubes, 1);
  assert.equal(geo.faces, 6);
  assert.equal(geo.positions.length, 24 * 3);
  assert.equal(geo.normals.length, 24 * 3);
  assert.equal(geo.indices.length, 36);
  assert.deepEqual(bounds(geo), { min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] });
});

test('cubes sit on the tile centres the server uses', () => {
  // 20x20 map: the tile at col 0, row 0 is centred on (-9.5, -9.5) and the
  // one at col 13, row 5 on (3.5, -4.5), as in BuildObstaclesFromGrid().
  const grid = new Array(400).fill(false);
  grid[0] = true;
  const corner = buildObstacleGeometry(grid, 20, 20, 0);
  assert.deepEqual(bounds(corner), { min: [-10, -0.5, -10], max: [-9, 0.5, -9] });

  grid[0] = false;
  grid[5 * 20 + 13] = true;
  const inner = buildObstacleGeometry(grid, 20, 20, 0);
  assert.deepEqual(bounds(inner), { min: [3, -0.5, -5], max: [4, 0.5, -4] });
});

test('centreY lifts the cubes', () => {
  const geo = buildObstacleGeometry([true], 1, 1, 0.25);
  const { min, max } = bounds(geo);
  assert.equal(min[1], -0.25);
  assert.equal(max[1], 0.75);
});

test('every triangle is counter-clockwise seen from outside and matches its normal', () => {
  const grid = [true, true, false, false, true, true, true, false, true];
  const geo = buildObstacleGeometry(grid, 3, 3);
  for (let t = 0; t < geo.indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => vertex(geo, geo.indices[t + k]));
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const cross = [
      e1[1] * e2[2] - e1[2] * e2[1],
      e1[2] * e2[0] - e1[0] * e2[2],
      e1[0] * e2[1] - e1[1] * e2[0],
    ];
    for (let k = 0; k < 3; k++) {
      const i = geo.indices[t + k];
      const n = [geo.normals[i * 3], geo.normals[i * 3 + 1], geo.normals[i * 3 + 2]];
      assert.equal(Math.hypot(...n), 1);
      // Each triangle is half of a unit square, so the cross product is the unit normal.
      assert.deepEqual(cross.map((x) => x + 0), n.map((x) => x + 0));
    }
  }
});

test('the face between two neighbouring cubes is left out, on both sides', () => {
  const row = buildObstacleGeometry([true, true], 2, 1);
  assert.equal(row.cubes, 2);
  assert.equal(row.faces, 10);
  // No vertex pair of a face lies on the shared plane x = 0 with an x normal.
  for (let i = 0; i < row.normals.length / 3; i++) {
    if (row.normals[i * 3] !== 0) assert.notEqual(row.positions[i * 3], 0);
  }

  const column = buildObstacleGeometry([true, true], 1, 2);
  assert.equal(column.faces, 10);

  // Diagonal neighbours share only an edge: nothing is hidden.
  const diagonal = buildObstacleGeometry([true, false, false, true], 2, 2);
  assert.equal(diagonal.faces, 12);
});

test('tiles on the edge of the map keep their outer faces', () => {
  // A full 2x2 block: 4 cubes, the 4 inner face pairs are gone, 16 remain.
  const geo = buildObstacleGeometry([true, true, true, true], 2, 2);
  assert.equal(geo.faces, 16);
  assert.deepEqual(bounds(geo), { min: [-1, -0.5, -1], max: [1, 0.5, 1] });
});

test('a full 20x20 map still fits 16-bit indices', () => {
  const geo = buildObstacleGeometry(new Array(400).fill(true), 20, 20);
  assert.equal(geo.cubes, 400);
  // 400 tops + 400 bottoms + 80 outer sides.
  assert.equal(geo.faces, 880);
  assert.ok(geo.positions.length / 3 <= 65536);
  assert.equal(Math.max(...geo.indices), geo.positions.length / 3 - 1);
});

test('cells are read by truthiness, like sameObstacleMap', () => {
  const a = buildObstacleGeometry([1, 0, 0, 1], 2, 2);
  const b = buildObstacleGeometry([true, false, false, true], 2, 2);
  assert.deepEqual(a, b);
});

test('scene.js draws the map as one merged mesh, not one entity per cube', () => {
  const source = readFileSync(new URL('../src/scene.js', import.meta.url), 'utf8');
  assert.match(source, /buildObstacleGeometry\(/);
  assert.doesNotMatch(source, /new Entity\('obstacle' \+/);
});

// The engine calls scene.js makes, run against the engine's null device.
test('the geometry becomes one engine mesh that its mesh instance owns', async () => {
  const { NullGraphicsDevice, Mesh, MeshInstance, StandardMaterial, GraphNode, PRIMITIVE_TRIANGLES, INDEXFORMAT_UINT16 } = await import('playcanvas');
  const canvas = {
    width: 16,
    height: 16,
    getBoundingClientRect: () => ({ width: 16, height: 16 }),
    addEventListener() {},
    removeEventListener() {},
  };
  const device = new NullGraphicsDevice(canvas);

  const grid = new Array(400).fill(false);
  grid[0] = true;
  grid[1] = true;
  grid[5 * 20 + 13] = true;
  const geometry = buildObstacleGeometry(grid, 20, 20, 0, 1);

  const mesh = new Mesh(device);
  mesh.setPositions(geometry.positions);
  mesh.setNormals(geometry.normals);
  mesh.setIndices(geometry.indices);
  mesh.update();

  assert.equal(mesh.primitive[0].type, PRIMITIVE_TRIANGLES);
  assert.equal(mesh.primitive[0].indexed, true);
  assert.equal(mesh.primitive[0].count, geometry.faces * 6);
  assert.equal(mesh.vertexBuffer.numVertices, geometry.faces * 4);
  assert.equal(mesh.indexBuffer[0].format, INDEXFORMAT_UINT16);
  const min = mesh.aabb.getMin();
  const max = mesh.aabb.getMax();
  assert.deepEqual([min.x, min.y, min.z], [-10, -0.5, -10]);
  assert.deepEqual([max.x, max.y, max.z], [4, 0.5, -4]);

  // Destroying the only mesh instance (what entity.destroy() does) frees the buffers.
  const instance = new MeshInstance(mesh, new StandardMaterial(), new GraphNode());
  instance.destroy();
  assert.equal(mesh.vertexBuffer, null);
});
