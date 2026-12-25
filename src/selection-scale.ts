import { textStyle } from './canvas-object-style.ts';
import { maximumTextSize, minimumTextSize } from '../server/text-size.mjs';
import { tableFontSize } from './table-cell-format.ts';
import type { BoardObject, Point } from './model';

type Box = { x: number; y: number; w: number; h: number };
export type SelectionHandle = 'nw' | 'ne' | 'se' | 'sw';
/** Ce qui suit l’échelle : la place, la lettre d’un texte, le tracé d’un trait et les écarts qu’une main lui a donnés. */
export type ScaledPlace = Box & Pick<BoardObject, 'fontSize' | 'points' | 'handRoute'>;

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
 * Agrandit une sélection comme un seul dessin : le coin opposé reste en place, objets et intervalles gardent leurs proportions.
 * `end` est la place voulue pour le coin tiré ; `whole`, le cadre montré à l’écran.
 */
export function scaledSelection(objects: readonly BoardObject[], handle: SelectionHandle, end: Point, whole: Box = selectionBounds(objects)): Map<string, ScaledPlace> {
  const { x, y, w, h } = whole;
  const west = handle.includes('w');
  const north = handle.includes('n');
  const anchor = { x: west ? x + w : x, y: north ? y + h : y };
  const dx = (end.x - anchor.x) * (west ? -1 : 1);
  const dy = (end.y - anchor.y) * (north ? -1 : 1);
  // Le pointeur est projeté sur la diagonale : il commande une seule échelle, même s’il s’en écarte.
  return scaledAround(objects, whole, anchor, (dx * w + dy * h) / (w * w + h * h));
}

/** Même changement d’échelle depuis le milieu de la sélection, pour le clavier. Elle ne grandit pas au-delà de `limit`. */
export function scaledFromMiddle(objects: readonly BoardObject[], scale: number, whole: Box = selectionBounds(objects), limit?: Box): Map<string, ScaledPlace> {
  const { w, h } = whole;
  const middle = { x: whole.x + w / 2, y: whole.y + h / 2 };
  const room = limit ? 2 * Math.min((middle.x - limit.x) / w, (limit.x + limit.w - middle.x) / w, (middle.y - limit.y) / h, (limit.y + limit.h - middle.y) / h) : scale;
  return scaledAround(objects, whole, middle, Math.min(scale, Math.max(1, room)));
}

/** Seuls ces objets rangent un tracé dans `points` : un tableau y met les fonds et les fusions de ses cellules. */
function isStroke({ type }: BoardObject) {
  return type === 'pen' || type === 'line' || type === 'arrow' || type === 'connector';
}

/** Un trait n’a pas de taille minimale : son épaisseur ne change pas. Un texte s’arrête à sa plus petite et à sa plus grande lettre. */
function scaleRange(object: BoardObject) {
  const { type, w, h } = object;
  const largest = largestSide / Math.max(w, h);
  if (isStroke(object)) return { smallest: 0, largest };
  if (type !== 'text') return { smallest: smallestSide / Math.min(w, h), largest };
  const { fontSize } = textStyle(object);
  return { smallest: minimumTextSize / fontSize, largest: Math.min(largest, maximumTextSize / fontSize) };
}

/** Un tracé façonné garde ses parts de chemin ; ses écarts, eux, sont des longueurs. Un bout tenu par un objet resté en place le laisse tel quel. */
function scaledRoute({ handRoute, fromId, toId }: BoardObject, scale: number, together: ReadonlySet<string>) {
  if (!handRoute?.turns?.some(([, offset]) => offset) || [fromId, toId].some(id => id && !together.has(id))) return undefined;
  return { ...handRoute, turns: handRoute.turns.map(([share, offset]): [number, number] => [share, offset * scale]) };
}

function scaledPlace(object: BoardObject, anchor: Point, scale: number, together: ReadonlySet<string>): ScaledPlace {
  const { type, x, y, w, h, points } = object;
  const handRoute = points && isStroke(object) ? scaledRoute(object, scale, together) : undefined;
  // Après ses deux bouts, une liaison garde la direction de ses côtés d’attache : ce ne sont pas des positions.
  const drawn = type === 'pen' ? Infinity : 2;
  return { x: anchor.x + (x - anchor.x) * scale, y: anchor.y + (y - anchor.y) * scale, w: w * scale, h: h * scale,
    // Cartes et tableaux n’ont pas de taille « Auto » : sans leur lettre, une sélection réduite couperait leurs mots.
    ...((type === 'card' || type === 'table') && { fontSize: Math.max(minimumTextSize, Math.min(maximumTextSize,
      (type === 'table' ? object.fontSize ?? tableFontSize : textStyle(object).fontSize) * scale)) }),
    ...(type === 'text' && { fontSize: textStyle(object).fontSize * scale }),
    ...(points && isStroke(object) && { points: points.map((point, index) => index < drawn ? { x: point.x * scale, y: point.y * scale } : point) }),
    ...(handRoute && { handRoute }) };
}

/** L’échelle s’arrête avant qu’un objet ne passe sous sa taille minimale ou que la sélection ne sorte des limites du tableau. */
function scaledAround(objects: readonly BoardObject[], whole: Box, anchor: Point, wanted: number): Map<string, ScaledPlace> {
  const room = (edge: number, from: number) => edge === from ? Infinity : (coordinateLimit - Math.sign(edge - from) * from) / Math.abs(edge - from);
  const ranges = objects.map(scaleRange);
  const smallest = Math.min(1, Math.max(smallestSide / Math.max(whole.w, whole.h), ...ranges.map(range => range.smallest)));
  const largest = Math.max(1, Math.min(...ranges.map(range => range.largest),
    room(whole.x, anchor.x), room(whole.x + whole.w, anchor.x), room(whole.y, anchor.y), room(whole.y + whole.h, anchor.y)));
  const scale = Math.max(smallest, Math.min(largest, wanted));
  const together = new Set(objects.map(object => object.id));
  return new Map(objects.map(object => [object.id, scaledPlace(object, anchor, scale, together)]));
}
