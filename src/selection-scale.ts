import type { BoardObject, Point } from './model';

type Box = { x: number; y: number; w: number; h: number };
export type SelectionHandle = 'nw' | 'ne' | 'se' | 'sw';

const smallestSide = 16;
const largestSide = 1e6;
const coordinateLimit = 1e8;

export function selectionBounds(objects: readonly Box[]): Box {
  const x = Math.min(...objects.map(object => object.x));
  const y = Math.min(...objects.map(object => object.y));
  return { x, y, w: Math.max(...objects.map(object => object.x + object.w)) - x, h: Math.max(...objects.map(object => object.y + object.h)) - y };
}

export function boxCorner({ x, y, w, h }: Box, handle: SelectionHandle): Point {
  return { x: handle.includes('w') ? x : x + w, y: handle.includes('n') ? y : y + h };
}

/**
 * Agrandit une sélection comme un seul dessin : le coin opposé reste en place, notes et intervalles gardent leurs proportions.
 * `end` est la place voulue pour le coin tiré.
 */
export function scaledSelection(objects: readonly BoardObject[], handle: SelectionHandle, end: Point): Map<string, Box> {
  const { x, y, w, h } = selectionBounds(objects);
  const west = handle.includes('w');
  const north = handle.includes('n');
  const anchor = { x: west ? x + w : x, y: north ? y + h : y };
  const dx = (end.x - anchor.x) * (west ? -1 : 1);
  const dy = (end.y - anchor.y) * (north ? -1 : 1);
  // Le pointeur est projeté sur la diagonale : il commande une seule échelle, même s’il s’en écarte.
  return scaledAround(objects, anchor, (dx * w + dy * h) / (w * w + h * h));
}

/** Même changement d’échelle depuis le milieu de la sélection, pour le clavier. */
export function scaledFromMiddle(objects: readonly BoardObject[], scale: number): Map<string, Box> {
  const { x, y, w, h } = selectionBounds(objects);
  return scaledAround(objects, { x: x + w / 2, y: y + h / 2 }, scale);
}

/** L’échelle s’arrête avant qu’une note ne passe sous la taille minimale ou que la sélection ne sorte des limites du tableau. */
function scaledAround(objects: readonly BoardObject[], anchor: Point, wanted: number): Map<string, Box> {
  const whole = selectionBounds(objects);
  const room = (edge: number, from: number) => edge === from ? Infinity : (coordinateLimit - Math.sign(edge - from) * from) / Math.abs(edge - from);
  const smallest = Math.min(1, Math.max(...objects.map(({ w, h }) => smallestSide / Math.min(w, h))));
  const largest = Math.max(1, Math.min(...objects.map(({ w, h }) => largestSide / Math.max(w, h)),
    room(whole.x, anchor.x), room(whole.x + whole.w, anchor.x), room(whole.y, anchor.y), room(whole.y + whole.h, anchor.y)));
  const scale = Math.max(smallest, Math.min(largest, wanted));
  return new Map(objects.map(({ id, x, y, w, h }) => [id,
    { x: anchor.x + (x - anchor.x) * scale, y: anchor.y + (y - anchor.y) * scale, w: w * scale, h: h * scale }]));
}
