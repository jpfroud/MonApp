import { stickySketchLimits, type SketchPoint, type StickySketch } from '../server/sticky-sketch.mjs';
import type { BoardObject, Point } from './model';

export const stickySketchInk = '#23475a';

export function stickySketchStrokeWidth(w: number, h: number) {
  return Math.min(w, h) * 0.018;
}

export function projectStickySketch(object: Pick<BoardObject, 'x' | 'y' | 'w' | 'h' | 'stickySketch'>): Point[][] {
  const { coordinate } = stickySketchLimits;
  return object.stickySketch?.map(stroke => stroke.map(([x, y]) => ({
    x: object.x + x / coordinate * object.w, y: object.y + y / coordinate * object.h,
  }))) ?? [];
}

export function boundSketchPoint(x: number, y: number, round = false): SketchPoint {
  const { coordinate } = stickySketchLimits;
  if (round) {
    const center = coordinate / 2;
    const radius = coordinate * 0.475;
    const distance = Math.hypot(x - center, y - center);
    if (distance > radius) {
      x = center + (x - center) * radius / distance;
      y = center + (y - center) * radius / distance;
    }
  }
  return [Math.max(0, Math.min(coordinate, Math.round(x))), Math.max(0, Math.min(coordinate, Math.round(y)))];
}

export function sketchPoints(sketch: StickySketch) {
  return sketch.reduce((count, stroke) => count + stroke.length, 0);
}

function closeToSegment([x, y]: SketchPoint, [ax, ay]: SketchPoint, [bx, by]: SketchPoint, tolerance: number) {
  const dx = bx - ax;
  const dy = by - ay;
  const squared = dx * dx + dy * dy;
  const fraction = squared > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / squared)) : 0;
  return Math.hypot(x - ax - fraction * dx, y - ay - fraction * dy) <= tolerance;
}

export function eraseStickySketchStroke(sketch: StickySketch, point: SketchPoint) {
  for (let index = sketch.length - 1; index >= 0; index--) {
    const stroke = sketch[index];
    if (stroke.some((sample, index) => closeToSegment(point, stroke[Math.max(0, index - 1)], sample, 34))) {
      return sketch.filter((_, candidate) => candidate !== index);
    }
  }
  return sketch;
}
