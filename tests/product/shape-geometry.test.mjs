import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shapeTextAreas, shapeVertices } from '../../src/shape-geometry.ts';

const newShapes = ['parallelogram', 'trapezoid', 'pentagon', 'chevron', 'octagon', 'block-arrow'];

function polygonEdges(points) {
  return points.map((point, index) => [point, points[(index + 1) % points.length]]);
}

function turn([ax, ay], [bx, by], [cx, cy]) {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}

function crossing([a, b], [c, d]) {
  return turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0;
}

function inside([x, y], edges) {
  return edges.reduce((contains, [[ax, ay], [bx, by]]) => {
    if ((ay > y) === (by > y) || x >= ax + (bx - ax) * (y - ay) / (by - ay)) return contains;
    return !contains;
  }, false);
}

function rectangleCorners([x, y, width, height]) {
  return [[x, y], [x + width, y], [x + width, y + height], [x, y + height]];
}

test('shared geometry preserves the preceding Canvas and SVG polygon outlines and label areas', () => {
  assert.deepEqual(shapeVertices.triangle, [[0.5, 0], [1, 1], [0, 1]]);
  assert.deepEqual(shapeVertices.diamond, [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]]);
  assert.deepEqual(shapeVertices.hexagon, [[0.25, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0.25, 1], [0, 0.5]]);
  assert.deepEqual(shapeVertices.star,
    [[0.5, 0], [0.62, 0.34], [1, 0.38], [0.72, 0.62], [0.82, 1], [0.5, 0.79], [0.18, 1], [0.28, 0.62], [0, 0.38], [0.38, 0.34]]);
  assert.deepEqual(shapeTextAreas.ellipse, [0.16, 0.16, 0.68, 0.68]);
  assert.deepEqual(shapeTextAreas.triangle, [0.29, 0.45, 0.42, 0.49]);
  assert.deepEqual(shapeTextAreas.diamond, [0.2, 0.3, 0.6, 0.4]);
  assert.deepEqual(shapeTextAreas.hexagon, [0.2, 0.12, 0.6, 0.76]);
  assert.deepEqual(shapeTextAreas.star, [0.29, 0.34, 0.42, 0.33]);
  for (const shape of ['rectangle', 'rounded-rectangle', 'ellipse']) assert.equal(shapeVertices[shape], undefined);
  for (const point of rectangleCorners(shapeTextAreas.ellipse)) {
    assert.ok(Math.hypot((point[0] - 0.5) * 2, (point[1] - 0.5) * 2) < 1);
  }
});

test('diagram silhouettes are normalized simple polygons with fully contained label rectangles', () => {
  assert.deepEqual(newShapes.map(shape => shapeVertices[shape].length), [4, 4, 5, 6, 8, 7]);
  for (const shape of newShapes) {
    const points = shapeVertices[shape];
    assert.equal(new Set(points.map(point => point.join(','))).size, points.length, shape);
    for (const axis of [0, 1]) {
      const coordinates = points.map(point => point[axis]);
      assert.ok(coordinates.every(Number.isFinite), shape);
      assert.equal(Math.min(...coordinates), 0, shape);
      assert.equal(Math.max(...coordinates), 1, shape);
    }
    const edges = polygonEdges(points);
    assert.ok(edges.reduce((area, [[ax, ay], [bx, by]]) => area + ax * by - ay * bx, 0) > 0, shape);
    assert.equal(edges.some(edge => edges.some(other => crossing(edge, other))), false, shape);

    const [x, y, width, height] = shapeTextAreas[shape];
    assert.ok([x, y, width, height].every(Number.isFinite), shape);
    assert.ok(x >= 0 && y >= 0 && width > 0 && height > 0 && x + width <= 1 && y + height <= 1, shape);
    const corners = rectangleCorners(shapeTextAreas[shape]);
    assert.ok(corners.every(point => inside(point, edges)), shape);
    assert.equal(polygonEdges(corners).some(edge => edges.some(other => crossing(edge, other))), false, shape);
    assert.equal(points.some(([px, py]) => px > x && px < x + width && py > y && py < y + height), false, shape);
  }
  assert.equal(inside([0.05, 0.5], polygonEdges(shapeVertices.chevron)), false);
  assert.equal(inside([0.35, 0.12], polygonEdges(shapeVertices['block-arrow'])), false);
});
