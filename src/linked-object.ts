import type { BoardCanvasBounds } from '../server/board-canvas-bounds.mjs';
import { canvasArea } from '../server/canvas-area.mjs';
import { copyGap } from '../server/copy-place.mjs';
import { rotateShapePoint } from '../server/shape-rotation.mjs';
import { parseTableText, serializeTableText } from '../server/table-text.mjs';
import { blankBoardDocument, encodeBoardDocument } from '../server/board-document.mjs';
import { shownPlaces } from './copy-place.ts';
import { isGridArea } from './grid-area.ts';
import { connectorSidePoints, sideMiddle, type ConnectionSide } from './connector-route.ts';
import type { BoardObject, Point } from './model';

/** Espace que traverse la flèche entre un objet et le suivant, d’après Mural. */
export const linkedGap = 135;

/** Ce qui donne à un objet son aspect et sa taille, sans rien de ce qu’on y a écrit ou accroché. */
const looks = ['type', 'w', 'h', 'shape', 'figure', 'color', 'fill', 'stroke', 'strokeWidth', 'linePattern', 'opacity',
  'fontSize', 'textColor', 'fontWeight', 'fontStyle', 'textAlign', 'rotation', 'rotationActive', 'turned'] as const;

/** Une image, une vidéo ou un graphique vide n’existe pas : la suite reprend alors le contenu. */
const contents = ['text', 'url', 'imageAlt', 'points'] as const;
const full = new Set(['image', 'video', 'chart']);

function blankText({ type, text = '' }: BoardObject) {
  if (type === 'table') return serializeTableText(parseTableText(text).map(row => row.map(() => '')));
  if (type === 'document') return encodeBoardDocument(blankBoardDocument());
  return '';
}

const kept = (source: BoardObject, fields: readonly (keyof BoardObject)[]) =>
  Object.fromEntries(fields.flatMap(field => source[field] == null ? [] : [[field, source[field]]]));

/** Le même objet, vide : format, couleur, taille et angle. */
export function blankCopy(source: BoardObject, id: string = crypto.randomUUID()): BoardObject {
  return { ...kept(source, looks), ...(full.has(source.type) ? kept(source, contents)
    : { ...(source.type === 'table' && kept(source, ['points'])), text: blankText(source) }), id, x: source.x, y: source.y } as BoardObject;
}

/** Ce qu’il faut franchir pour sortir de la grille d’un post-it : posée plus près, la suite cacherait un voisin. */
function gridDepth(source: BoardObject, side: ConnectionSide, grid?: BoardObject) {
  if (!isGridArea(grid)) return 0;
  return Math.max(0, side === 'e' ? grid.x + grid.w - source.x - source.w : side === 'w' ? source.x - grid.x
    : side === 's' ? grid.y + grid.h - source.y - source.h : source.y - grid.y);
}

/**
 * Le même objet, vide, de ce côté et aligné sur l’original, place libre ou non. Près du bord du tableau blanc il se rapproche,
 * jusqu’à l’écart d’une copie ; rien s’il ne tient pas.
 */
export function linkedCopy(source: BoardObject, side: ConnectionSide, { grid, bounds }: { grid?: BoardObject; bounds?: BoardCanvasBounds | null } = {}): BoardObject | undefined {
  const [step] = connectorSidePoints(side);
  const copy = blankCopy(source);
  const middle = { x: source.x + source.w / 2, y: source.y + source.h / 2 };
  const crossed = (step.x ? source.w : source.h) + gridDepth(source, side, grid);
  const place = (gap: number): BoardObject => {
    const center = rotateShapePoint(source, { x: middle.x + step.x * (crossed + gap), y: middle.y + step.y * (crossed + gap) });
    return { ...copy, x: center.x - source.w / 2, y: center.y - source.h / 2 };
  };
  const placed = place(linkedGap);
  if (!bounds) return placed;
  const area = canvasArea(bounds);
  const past = (object: BoardObject) => {
    const [box] = shownPlaces([object]);
    return Math.max(0, area.x - box.x, area.y - box.y, box.x + box.w - area.x - area.w, box.y + box.h - area.y - area.h);
  };
  const beyond = past(placed);
  if (!beyond) return placed;
  const closer = place(Math.max(copyGap, linkedGap - beyond));
  return past(closer) > 1e-6 ? undefined : closer;
}

/** Un objet neuf au bout d’une flèche lâchée dans le vide : le bord qui fait face au départ se pose à ce point. */
export function droppedObject(source: BoardObject, side: ConnectionSide | undefined, object: BoardObject, point: Point): BoardObject {
  const start = side ? rotateShapePoint(source, sideMiddle(source, side)) : { x: source.x + source.w / 2, y: source.y + source.h / 2 };
  const dx = point.x - start.x, dy = point.y - start.y;
  // Tourné, l’objet se pose par le bord qu’on voit.
  const [box] = shownPlaces([object]);
  const [left, top] = Math.abs(dx) >= Math.abs(dy) ? [dx < 0 ? box.w : 0, box.h / 2] : [box.w / 2, dy < 0 ? box.h : 0];
  return { ...object, x: object.x + point.x - box.x - left, y: object.y + point.y - box.y - top };
}
