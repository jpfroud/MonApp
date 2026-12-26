import { textStyle } from './canvas-object-style.ts';
import { maximumTextSize, minimumTextSize } from '../server/text-size.mjs';
import { tableFontSize } from './table-cell-format.ts';
import { isMindMapNode } from './mind-map.ts';
import { shapeRotationDegrees } from '../server/shape-rotation.mjs';
import type { BoardObject, Point } from './model';

type Box = { x: number; y: number; w: number; h: number };
export type SelectionHandle = 'nw' | 'ne' | 'se' | 'sw';
export type SelectionSide = 'n' | 'e' | 's' | 'w';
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

/** Lettre qui suit l’échelle : un texte, et les objets sans taille « Auto », dont une sélection réduite couperait les mots. */
function scaledLetter(object: BoardObject) {
  if (object.type === 'table') return object.fontSize ?? tableFontSize;
  return object.type === 'text' || object.type === 'card' || isMindMapNode(object) ? textStyle(object).fontSize : undefined;
}

/** Un trait n’a pas de taille minimale : son épaisseur ne change pas. Une lettre à l’échelle s’arrête à la plus petite et à la plus grande. */
function scaleRange(object: BoardObject) {
  const { type, w, h } = object;
  const largest = largestSide / Math.max(w, h);
  if (isStroke(object)) return { smallest: 0, largest };
  const letter = scaledLetter(object);
  const smallest = type === 'text' ? 0 : smallestSide / Math.min(w, h);
  return letter === undefined ? { smallest, largest }
    : { smallest: Math.max(smallest, minimumTextSize / letter), largest: Math.min(largest, maximumTextSize / letter) };
}

/** Un tracé façonné garde ses parts de chemin ; ses écarts, eux, sont des longueurs. Un bout tenu par un objet resté en place le laisse tel quel. */
/** Chaque écart d’un tracé façonné suit l’échelle de son axe : ils alternent, à partir de celui du départ. */
function scaledRoute({ handRoute, fromId, toId }: BoardObject, scale: Point, together: ReadonlySet<string>) {
  if (!handRoute?.turns?.some(([, offset]) => offset) || [fromId, toId].some(id => id && !together.has(id))) return undefined;
  return { ...handRoute, turns: handRoute.turns.map(([share, offset], index): [number, number] =>
    [share, offset * ((handRoute.axis === 'x') === (index % 2 === 0) ? scale.x : scale.y)]) };
}

function scaledPlace(object: BoardObject, anchor: Point, scale: number, together: ReadonlySet<string>): ScaledPlace {
  const { type, x, y, w, h, points } = object;
  const letter = scaledLetter(object);
  const handRoute = points && isStroke(object) ? scaledRoute(object, { x: scale, y: scale }, together) : undefined;
  // Après ses deux bouts, une liaison garde la direction de ses côtés d’attache : ce ne sont pas des positions.
  const drawn = type === 'pen' ? Infinity : 2;
  return { x: anchor.x + (x - anchor.x) * scale, y: anchor.y + (y - anchor.y) * scale, w: w * scale, h: h * scale,
    ...(letter !== undefined && { fontSize: letter * scale }),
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

/** Un post-it garde ses proportions, et la sélection qui le contient aussi. Une image ou un objet tourné garde les siennes, sans retenir les autres. */
const keepsShape = (object: BoardObject) => object.type === 'image' || shapeRotationDegrees(object) !== 0;
export function stretchesFreely(objects: readonly BoardObject[]) {
  return objects.length > 1 && !objects.some(({ type }) => type === 'sticky') && !objects.every(keepsShape);
}

/** Place du coin tiré quand Maj garde les proportions : le pointeur ramené sur la diagonale. */
export function diagonalEnd({ x, y, w, h }: Box, handle: SelectionHandle | SelectionSide, end: Point): Point {
  if (handle.length === 1) return end;
  const anchor = { x: handle.includes('w') ? x + w : x, y: handle.includes('n') ? y + h : y };
  const [across, down] = [handle.includes('w') ? -w : w, handle.includes('n') ? -h : h];
  const scale = ((end.x - anchor.x) * across + (end.y - anchor.y) * down) / (w * w + h * h);
  return { x: anchor.x + across * scale, y: anchor.y + down * scale };
}

/**
 * Étire une sélection sans post-it par un coin ou un côté : chaque objet suit la largeur et la hauteur de l’ensemble, sa lettre la plus
 * faible des deux. Par un côté, un texte garde sa lettre et refait ses lignes. `settle` ajuste un objet à son texte.
 */
export function stretchedSelection(objects: readonly BoardObject[], handle: SelectionHandle | SelectionSide, end: Point, whole: Box = selectionBounds(objects),
  settle?: (object: BoardObject, place: ScaledPlace) => ScaledPlace): Map<string, ScaledPlace> {
  const { x, y, w, h } = whole;
  const [west, north] = [handle.includes('w'), handle.includes('n')];
  const anchor = { x: west ? x + w : x, y: north ? y + h : y };
  const [wide, tall] = [w > 0 && /[we]/u.test(handle), h > 0 && /[ns]/u.test(handle)];
  const corner = handle.length === 2;
  const share = (pulled: boolean, wanted: number, size: 'w' | 'h', from: number, start: number) => {
    if (!pulled) return 1;
    const room = (edge: number) => edge === from ? Infinity : (coordinateLimit - Math.sign(edge - from) * from) / Math.abs(edge - from);
    let [smallest, largest] = [smallestSide / whole[size], Math.min(room(start), room(start + whole[size]))];
    for (const object of objects) {
      const range = scaleRange(object);
      const free = !keepsShape(object) && !isStroke(object);
      const letter = object.type === 'text' && !corner ? undefined : scaledLetter(object);
      smallest = Math.max(smallest, free ? Math.max(smallestSide / object[size], letter === undefined ? 0 : minimumTextSize / letter) : range.smallest);
      largest = Math.min(largest, free ? Math.min(largestSide / object[size], letter === undefined ? Infinity : maximumTextSize / letter) : range.largest);
    }
    return Math.max(Math.min(1, smallest), Math.min(Math.max(1, largest), wanted));
  };
  const wanted = { x: (end.x - anchor.x) * (west ? -1 : 1) / w, y: (end.y - anchor.y) * (north ? -1 : 1) / h };
  // Sur la diagonale, comme avec Maj, une seule échelle : ses limites arrêtent la largeur et la hauteur ensemble. Le direct arrondit au dixième.
  if (wide && tall && Math.abs(wanted.x - wanted.y) * Math.min(w, h) < .3) return scaledAround(objects, whole, anchor, (wanted.x + wanted.y) / 2);
  const across = share(wide, wanted.x, 'w', anchor.x, x);
  const down = share(tall, wanted.y, 'h', anchor.y, y);
  const together = new Set(objects.map(object => object.id));
  const least = Math.min(across, down);
  return new Map(objects.map(object => {
    const box = { x: anchor.x + (object.x - anchor.x) * across, y: anchor.y + (object.y - anchor.y) * down, w: object.w * across, h: object.h * down };
    if (keepsShape(object)) {
      const size = { w: object.w * least, h: object.h * least };
      return [object.id, { ...box, x: box.x + (box.w - size.w) / 2, y: box.y + (box.h - size.h) / 2, ...size,
        ...(object.type === 'text' && { fontSize: textStyle(object).fontSize * least }) }];
    }
    const { points } = object;
    const letter = scaledLetter(object);
    const drawn = object.type === 'pen' ? Infinity : 2;
    const handRoute = points && isStroke(object) ? scaledRoute(object, { x: across, y: down }, together) : undefined;
    const place: ScaledPlace = { ...box, ...(letter !== undefined && (corner || object.type !== 'text') && { fontSize: letter * least }),
      ...(points && isStroke(object) && { points: points.map((point, index) => index < drawn ? { x: point.x * across, y: point.y * down } : point) }),
      ...(handRoute && { handRoute }) };
    return [object.id, settle?.(object, place) ?? place];
  }));
}
