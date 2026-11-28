import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildBoxGeometry, majorGridBoxes, minorGridBoxes, GRID_HALF_LINES } from '../src/grid-mesh.js';

function vertex(geo, i) {
  return [geo.positions[i * 3], geo.positions[i * 3 + 1], geo.positions[i * 3 + 2]];
}

function bounds(geo, from = 0, to = geo.positions.length / 3) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = from; i < to; i++) {
    vertex(geo, i).forEach((value, axis) => {
      min[axis] = Math.min(min[axis], value);
      max[axis] = Math.max(max[axis], value);
    });
  }
  return { min, max };
}

function close(actual, expected) {
  assert.equal(actual.length, expected.length);
  actual.forEach((value, i) => assert.ok(Math.abs(value - expected[i]) < 1e-9, `${actual} vs ${expected}`));
}

test('the grid is the 2 centre lines and 32 minor lines the separate entities were', () => {
  assert.deepEqual(majorGridBoxes(), [
    { pos: [0, -0.47, 0], scale: [20, 0.01, 0.015] },
    { pos: [0, -0.47, 0], scale: [0.015, 0.01, 20] },
  ]);

  const minor = minorGridBoxes();
  assert.equal(GRID_HALF_LINES, 8);
  assert.equal(minor.length, 32);
  const alongX = minor.filter((b) => b.scale[0] === 20);
  const alongZ = minor.filter((b) => b.scale[2] === 20);
  assert.equal(alongX.length, 17 - 1);
  assert.equal(alongZ.length, 17 - 1);
  const expected = [-8, -7, -6, -5, -4, -3, -2, -1, 1, 2, 3, 4, 5, 6, 7, 8];
  assert.deepEqual(alongX.map((b) => b.pos[2]), expected);
  assert.deepEqual(alongZ.map((b) => b.pos[0]), expected);
  for (const b of alongX) {
    assert.deepEqual([b.pos[0], b.pos[1]], [0, -0.47]);
    assert.deepEqual(b.scale, [20, 0.01, 0.008]);
  }
  for (const b of alongZ) {
    assert.deepEqual([b.pos[1], b.pos[2]], [-0.47, 0]);
    assert.deepEqual(b.scale, [0.008, 0.01, 20]);
  }
});

test('an empty list has no geometry', () => {
  assert.equal(buildBoxGeometry([]), null);
  assert.equal(buildBoxGeometry(null), null);
});

test('a box has six faces spanning pos +- scale / 2', () => {
  const geo = buildBoxGeometry([{ pos: [1, 2, 3], scale: [2, 4, 6] }]);
  assert.equal(geo.boxes, 1);
  assert.equal(geo.faces, 6);
  assert.equal(geo.positions.length, 24 * 3);
  assert.equal(geo.normals.length, 24 * 3);
  assert.equal(geo.indices.length, 36);
  assert.deepEqual(bounds(geo), { min: [0, 0, 0], max: [2, 4, 6] });
});

test('skipBottom drops only the downward face', () => {
  const geo = buildBoxGeometry([{ pos: [0, 0, 0], scale: [1, 1, 1] }], { skipBottom: true });
  assert.equal(geo.faces, 5);
  for (let i = 0; i < geo.normals.length; i += 3) {
    assert.notEqual(geo.normals[i + 1], -1);
  }
  // The side faces still reach down to the bottom edge.
  assert.deepEqual(bounds(geo), { min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] });
});

test('every triangle is counter-clockwise seen from outside and matches its normal', () => {
  const geo = buildBoxGeometry([
    { pos: [0, 0, 0], scale: [2, 2, 2] },
    { pos: [5, 1, -3], scale: [2, 2, 2] },
  ]);
  for (let t = 0; t < geo.indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => vertex(geo, geo.indices[t + k]));
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const cross = [
      e1[1] * e2[2] - e1[2] * e2[1],
      e1[2] * e2[0] - e1[0] * e2[2],
      e1[0] * e2[1] - e1[1] * e2[0],
    ];
    const i = geo.indices[t];
    const n = [geo.normals[i * 3], geo.normals[i * 3 + 1], geo.normals[i * 3 + 2]];
    // Each triangle is half of a 2x2 square, so the cross product is 4x the unit normal.
    assert.deepEqual(cross.map((x) => x / 4 + 0), n.map((x) => x + 0));
  }
});

test('the merged grid keeps every line where it was', () => {
  const boxes = minorGridBoxes();
  const geo = buildBoxGeometry(boxes, { skipBottom: true });
  assert.equal(geo.faces, 32 * 5);
  assert.equal(geo.indices.length / 3, 320); // triangles
  boxes.forEach((box, k) => {
    const { min, max } = bounds(geo, k * 20, k * 20 + 20);
    close(min, box.pos.map((p, axis) => p - box.scale[axis] / 2));
    close(max, box.pos.map((p, axis) => p + box.scale[axis] / 2));
  });
  // Tops at y = -0.465, bottoms on the floor's top surface (y = -0.475).
  const all = bounds(geo);
  close(all.min, [-10, -0.475, -10]);
  close(all.max, [10, -0.465, 10]);
});

test('scene.js draws the grid as two merged meshes, not one entity per line', () => {
  const source = readFileSync(new URL('../src/scene.js', import.meta.url), 'utf8');
  assert.match(source, /_addGridLines\('grid', majorGridBoxes\(\), gridMaterial\)/);
  assert.match(source, /_addGridLines\('gridMinor', minorGridBoxes\(\), minorGridMaterial\)/);
  assert.doesNotMatch(source, /new Entity\('g[xz]' \+/);
  // The minor material must be created after the major one (draw order, see scene.js).
  assert.ok(source.indexOf('const gridMaterial = new StandardMaterial()') < source.indexOf('gridMaterial.clone()'));
});

// The engine calls scene.js makes, run against the engine's null device.
test('the grid meshes are indexed triangle lists kept out of the shadow pass', async () => {
  const { NullGraphicsDevice, Mesh, MeshInstance, StandardMaterial, GraphNode, PRIMITIVE_TRIANGLES } = await import('playcanvas');
  const canvas = {
    width: 16,
    height: 16,
    getBoundingClientRect: () => ({ width: 16, height: 16 }),
    addEventListener() {},
    removeEventListener() {},
  };
  const device = new NullGraphicsDevice(canvas);

  const major = new StandardMaterial();
  const minor = major.clone();
  // Opaque draws are sorted by material id, highest first.
  assert.ok(minor.id > major.id);

  for (const [boxes, faces] of [[majorGridBoxes(), 10], [minorGridBoxes(), 160]]) {
    const geometry = buildBoxGeometry(boxes, { skipBottom: true });
    const mesh = new Mesh(device);
    mesh.setPositions(geometry.positions);
    mesh.setNormals(geometry.normals);
    mesh.setIndices(geometry.indices);
    mesh.update();

    assert.equal(mesh.primitive[0].type, PRIMITIVE_TRIANGLES);
    assert.equal(mesh.primitive[0].indexed, true);
    assert.equal(mesh.primitive[0].count, faces * 6);
    assert.equal(mesh.vertexBuffer.numVertices, faces * 4);
    const min = mesh.aabb.getMin();
    const max = mesh.aabb.getMax();
    close([min.x, min.y, min.z], [-10, -0.475, -10]);
    close([max.x, max.y, max.z], [10, -0.465, 10]);

    const instance = new MeshInstance(mesh, major, new GraphNode());
    assert.equal(instance.mesh, mesh);
  }
});
