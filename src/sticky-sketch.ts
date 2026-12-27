import { stickySketchLimits, type SketchPoint, type StickySketch } from '../server/sticky-sketch.mjs';
import { rotateShapePoint } from '../server/shape-rotation.mjs';
import { inkOnFill, objectBodyFill } from './canvas-object-style.ts';
import type { BoardObject, Point } from './model';
import { roundedSticky } from './sticky-appearance.ts';

export const stickySketchInk = '#23475a';
/** Trait du croquis, qui se voit sur ce papier. */
export const sketchInk = (note: BoardObject, surface?: string) => inkOnFill(objectBodyFill(note), surface, stickySketchInk);

export function stickySketchStrokeWidth(w: number, h: number) {
  return Math.min(w, h) * 0.018;
}

export function projectStickySketch(object: Pick<BoardObject, 'x' | 'y' | 'w' | 'h' | 'stickySketch'>): Point[][] {
  const { coordinate } = stickySketchLimits;
  return object.stickySketch?.map(stroke => stroke.map(([x, y]) => ({
    x: object.x + x / coordinate * object.w, y: object.y + y / coordinate * object.h,
  }))) ?? [];
}

/** Traits ajoutés à `before`, devenus des dessins à part, là où ils se voyaient sur le post-it. */
export function strokesAsDrawings(note: BoardObject, before: StickySketch, strokes: StickySketch): BoardObject[] {
  const known = new Set(before.map(stroke => JSON.stringify(stroke)));
  const added = strokes.filter(stroke => stroke.length && !known.has(JSON.stringify(stroke)));
  return projectStickySketch({ ...note, stickySketch: added }).map(line => {
    const drawn = line.map(point => rotateShapePoint(note, point));
    // Un simple point garde deux extrémités, à peine écartées : un dessin attend un tracé.
    if (drawn.length === 1) drawn.push({ x: drawn[0].x + 0.1, y: drawn[0].y });
    const x = Math.min(...drawn.map(point => point.x)), y = Math.min(...drawn.map(point => point.y));
    return { id: crypto.randomUUID(), type: 'pen', text: '', x, y,
      w: Math.max(1, ...drawn.map(point => point.x - x)), h: Math.max(1, ...drawn.map(point => point.y - y)),
      points: drawn.map(point => ({ x: point.x - x, y: point.y - y })),
      color: sketchInk(note), strokeWidth: Math.max(1, Math.round(stickySketchStrokeWidth(note.w, note.h))) };
  });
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

export function pointOnStickySketch(object: BoardObject, point: Point): SketchPoint | undefined {
  const { w, h } = object;
  if (w <= 0 || h <= 0) return;
  const local = rotateShapePoint(object, point, true);
  const x = local.x - object.x;
  const y = local.y - object.y;
  if (x < 0 || y < 0 || x > w || y > h) return;
  const round = roundedSticky(object);
  if (round && Math.hypot(x / w * 2 - 1, y / h * 2 - 1) > 1) return;
  if (!round) {
    const radius = Math.min(7, w / 2, h / 2);
    if (Math.hypot(Math.max(0, radius - x, x - w + radius), Math.max(0, radius - y, y - h + radius)) > radius) return;
  }
  const { coordinate } = stickySketchLimits;
  return boundSketchPoint(x / w * coordinate, y / h * coordinate, round);
}

export function appendStickySketchPoint(sketch: StickySketch, stroke: SketchPoint[], point: SketchPoint): SketchPoint[] | null {
  const previous = stroke.at(-1);
  if (previous && Math.hypot(previous[0] - point[0], previous[1] - point[1]) < 8) return stroke;
  const limits = stickySketchLimits;
  if (sketch.length >= limits.strokes || stroke.length >= limits.pointsPerStroke || sketchPoints(sketch) + stroke.length >= limits.points) return null;
  return [...stroke, point];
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
