import type { BoardCanvasBounds } from '../server/board-canvas-bounds.mjs';
import { canvasArea } from '../server/canvas-area.mjs';
import { rotatedShapeBounds } from '../server/shape-rotation.mjs';
import { connectionLineBounds, isConnectionLine } from './connection-line.ts';
import type { BoardObject, CameraCommand, Point } from './model';

type Rectangle = NonNullable<CameraCommand['bounds']>;

export const boardCanvasRectangle: (bounds: BoardCanvasBounds) => Rectangle = canvasArea;

export function canvasBoundsContainPoint(bounds: Rectangle, point: Point): boolean {
  return point.x >= bounds.x && point.x <= bounds.x + bounds.w && point.y >= bounds.y && point.y <= bounds.y + bounds.h;
}

/** Partie d’un rectangle que les limites du canevas laissent voir ; rien s’il reste dehors. */
export function partWithin(limits: Rectangle, { x, y, w, h }: Rectangle): Rectangle | undefined {
  const [left, top] = [Math.max(x, limits.x), Math.max(y, limits.y)];
  const [right, bottom] = [Math.min(x + w, limits.x + limits.w), Math.min(y + h, limits.y + limits.h)];
  return right > left && bottom > top ? { x: left, y: top, w: right - left, h: bottom - top } : undefined;
}

const middle = ({ x, y, w, h }: Rectangle): Point => ({ x: x + w / 2, y: y + h / 2 });

/** Un objet est dans une zone, ou sur le canevas limité, quand son centre y est. */
export function canvasBoundsContainCenter(bounds: Rectangle, target: Rectangle): boolean {
  return canvasBoundsContainPoint(bounds, middle(target));
}

/** Place de chaque objet telle qu’on la voit : une ligne attachée suit les objets qu’elle relie. */
export function places(objects: readonly BoardObject[]): Rectangle[] {
  const indexed = new Map(objects.map(object => [object.id, object]));
  return objects.map(object => isConnectionLine(object) ? connectionLineBounds(object, indexed) : rotatedShapeBounds(object));
}

/** Objets qui resteraient hors d’un canevas de cette taille, à cette place. */
export function objectsOutsideCanvas(objects: readonly BoardObject[], bounds: BoardCanvasBounds): number {
  const canvas = boardCanvasRectangle(bounds);
  return places(objects).filter(place => !canvasBoundsContainCenter(canvas, place)).length;
}

const maxTriedPlaces = 200;

/**
 * Cadre de cette taille, centré sur le contenu visible. Un contenu trop grand pour lui garde le plus d’objets possible :
 * centrer sur l’ensemble pourrait ne montrer que le vide entre deux groupes.
 */
export function canvasAroundContent(objects: readonly BoardObject[], { width, height }: BoardCanvasBounds): BoardCanvasBounds {
  const shown = places(objects.filter(object => object.opacity !== 0));
  if (!shown.length) return { width, height };
  const around = (items: readonly Rectangle[]) => {
    let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const { x, y, w, h } of items) {
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x + w);
      bottom = Math.max(bottom, y + h);
    }
    return { x: left, y: top, w: right - left, h: bottom - top };
  };
  const centered = (at: Point): BoardCanvasBounds => {
    // Même limite que `server/board-canvas-bounds.mjs` : le centre d’un objet posé tout au bord peut la dépasser.
    const [x, y] = [at.x, at.y].map(value => Math.min(1e8, Math.max(-1e8, Math.round(value))) || 0);
    return x || y ? { width, height, x, y } : { width, height };
  };
  // Les bords peuvent dépasser quand les milieux tiennent : aucun objet n’est alors dehors, on centre sur les milieux.
  const tight = (items: readonly Rectangle[]) => [around(items), around(items.map(place => ({ ...middle(place), w: 0, h: 0 })))]
    .find(area => area.w <= width && area.h <= height);
  const whole = tight(shown);
  if (whole) return centered(middle(whole));
  const step = Math.max(1, Math.ceil(shown.length / maxTriedPlaces));
  let kept: Rectangle[] = [];
  for (let index = 0; index < shown.length; index += step) {
    const canvas = boardCanvasRectangle(centered(middle(shown[index])));
    const inside = shown.filter(place => canvasBoundsContainCenter(canvas, place));
    if (inside.length > kept.length) kept = inside;
  }
  return centered(middle(tight(kept) ?? kept[0]));
}

/** Ramène dans le canevas ce que les arrondis de calcul en font sortir, d’un écart invisible ; un vrai dépassement reste. */
export function settleInCanvas<Item extends Rectangle>(items: readonly Item[], bounds: Rectangle): Item[] {
  const hair = 1e-6;
  const settle = (value: number, from: number, to: number) => value < from && value > from - hair ? from : value > to - hair && value < to + hair ? to - hair : value;
  return items.map(item => ({ ...item, x: settle(item.x, bounds.x, bounds.x + bounds.w - item.w), y: settle(item.y, bounds.y, bounds.y + bounds.h - item.h) }));
}

export function canvasBoundsContainTarget(bounds: Rectangle, target: Rectangle): boolean {
  return canvasBoundsContainPoint(bounds, target) && canvasBoundsContainPoint(bounds, { x: target.x + target.w, y: target.y + target.h });
}
