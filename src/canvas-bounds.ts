import type { BoardCanvasBounds } from '../server/board-canvas-bounds.mjs';
import { rotatedShapeBounds } from '../server/shape-rotation.mjs';
import type { BoardObject, CameraCommand, Point } from './model';

type Rectangle = NonNullable<CameraCommand['bounds']>;

export function boardCanvasRectangle(bounds: BoardCanvasBounds): Rectangle {
  return { x: -bounds.width / 2, y: -bounds.height / 2, w: bounds.width, h: bounds.height };
}

export function canvasBoundsContainPoint(bounds: Rectangle, point: Point): boolean {
  return point.x >= bounds.x && point.x <= bounds.x + bounds.w && point.y >= bounds.y && point.y <= bounds.y + bounds.h;
}

/** Un objet est dans une zone, ou sur le canevas limité, quand son centre y est. */
export function canvasBoundsContainCenter(bounds: Rectangle, target: Rectangle): boolean {
  return canvasBoundsContainPoint(bounds, { x: target.x + target.w / 2, y: target.y + target.h / 2 });
}

/** Objets qui resteraient hors d’un canevas de cette taille. */
export function objectsOutsideCanvas(objects: readonly BoardObject[], bounds: BoardCanvasBounds): number {
  const canvas = boardCanvasRectangle(bounds);
  return objects.filter(object => !canvasBoundsContainCenter(canvas, rotatedShapeBounds(object))).length;
}

export function canvasBoundsContainTarget(bounds: Rectangle, target: Rectangle): boolean {
  return canvasBoundsContainPoint(bounds, target) && canvasBoundsContainPoint(bounds, { x: target.x + target.w, y: target.y + target.h });
}
