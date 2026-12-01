import type { Point } from './model';
import { shapeVertices, type NormalizedPoint } from './shape-geometry.ts';

type ClosedShape = 'rectangle' | 'ellipse' | 'triangle' | 'diamond';
type Recognition = { kind: 'line' | ClosedShape; start: Point; end: Point };

const rectangle: readonly NormalizedPoint[] = [[0, 0], [1, 0], [1, 1], [0, 1]];
const polygons = [
  ['rectangle', rectangle],
  ['triangle', shapeVertices.triangle],
  ['diamond', shapeVertices.diamond],
] as const;
const sampleCount = 48;

function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function segmentDistance(point: Point, start: Point, end: Point) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  if (!lengthSquared) return distance(point, start);
  const fraction = Math.min(1, Math.max(0, ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared));
  return Math.hypot(point.x - start.x - dx * fraction, point.y - start.y - dy * fraction);
}

function distancesAlong(points: readonly Point[]) {
  const distances = [0];
  for (let index = 1; index < points.length; index += 1) {
    distances.push(distances[index - 1] + distance(points[index - 1], points[index]));
  }
  return distances;
}

function sampleLoop(points: readonly Point[], distances: readonly number[], length: number) {
  const samples: Point[] = [];
  let endIndex = 1;
  for (let index = 0; index < sampleCount; index += 1) {
    const at = length * index / sampleCount;
    while (distances[endIndex] <= at) endIndex += 1;
    const startAt = distances[endIndex - 1];
    const fraction = (at - startAt) / (distances[endIndex] - startAt);
    const start = points[endIndex - 1];
    const end = points[endIndex];
    samples.push({ x: start.x + (end.x - start.x) * fraction, y: start.y + (end.y - start.y) * fraction });
  }
  return samples;
}

function meanOutlineError(samples: readonly Point[], errorAt: (point: Point) => number) {
  let total = 0;
  for (const sample of samples) {
    const error = errorAt(sample);
    if (error > 0.15) return Infinity;
    total += error;
  }
  return total / samples.length;
}

function closeToPerimeter(length: number, expected: number) {
  return length >= expected * 0.81 && length <= expected * 1.23;
}

export function recognizeSmartStroke(points: readonly Point[], zoom: number): Recognition | null {
  if (points.length < 2 || !Number.isFinite(zoom) || zoom <= 0
    || points.some(point => !Number.isFinite(point.x) || !Number.isFinite(point.y))) return null;

  const start = points[0];
  const end = points[points.length - 1];
  const direct = distance(start, end);
  const minimumSpan = 18 / zoom;
  if (!Number.isFinite(direct) || !Number.isFinite(minimumSpan)) return null;
  if (direct >= minimumSpan) {
    const length = distancesAlong(points)[points.length - 1];
    const margin = Math.min(direct * 0.085, minimumSpan * 0.40);
    if (length <= direct * 1.2 && points.every(point => segmentDistance(point, start, end) <= margin)) {
      return { kind: 'line', start, end };
    }
  }

  const topLeft = { ...start };
  const bottomRight = { ...start };
  for (const { x, y } of points) {
    topLeft.x = Math.min(topLeft.x, x);
    topLeft.y = Math.min(topLeft.y, y);
    bottomRight.x = Math.max(bottomRight.x, x);
    bottomRight.y = Math.max(bottomRight.y, y);
  }
  const width = bottomRight.x - topLeft.x;
  const height = bottomRight.y - topLeft.y;
  const shortSide = Math.min(width, height);
  if (!Number.isFinite(width) || !Number.isFinite(height)
    || shortSide < Math.max(8, minimumSpan) || Math.max(width, height) > shortSide * 6 || direct > shortSide * 0.25) return null;

  const normalized = points.map(({ x, y }) => ({ x: (x - topLeft.x) / width, y: (y - topLeft.y) / height }));
  normalized.push(normalized[0]);
  const distances = distancesAlong(normalized);
  const length = distances[distances.length - 1];
  const samples = sampleLoop(normalized, distances, length);
  let best: ClosedShape | undefined;
  let bestError = 0.062;

  for (const [shape, vertices] of polygons) {
    const outline = vertices.map(([x, y]) => ({ x, y }));
    outline.push(outline[0]);
    const perimeter = distancesAlong(outline)[outline.length - 1];
    if (!closeToPerimeter(length, perimeter) || !outline.every(corner => samples.some(point => distance(corner, point) < 0.19))) continue;
    const error = meanOutlineError(samples, point => {
      let nearest = Infinity;
      for (let index = 1; index < outline.length; index += 1) {
        nearest = Math.min(nearest, segmentDistance(point, outline[index - 1], outline[index]));
      }
      return nearest;
    });
    if (error < bestError) {
      best = shape;
      bestError = error;
    }
  }

  if (closeToPerimeter(length, Math.PI)) {
    const error = meanOutlineError(samples, point => Math.abs(Math.hypot(point.x - 0.5, point.y - 0.5) - 0.5));
    if (error < bestError) best = 'ellipse';
  }
  return best ? { kind: best, start: topLeft, end: bottomRight } : null;
}
