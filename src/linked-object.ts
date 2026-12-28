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

/** Une zone contient, un trait passe dessous : aucun des deux n’occupe la place. */
const passable = new Set<BoardObject['type']>(['frame', 'pen', 'line', 'arrow', 'connector']);
/** Places essayées, d’un côté puis de l’autre, avant de se poser sur un objet. */
const besideTries = 24;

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
 * Le même objet, vide, de ce côté et aligné sur l’original, ou juste à côté quand un objet occupe déjà la place. Près du bord du tableau blanc il se rapproche,
 * jusqu’à l’écart d’une copie ; rien s’il ne tient pas.
 */
export function linkedCopy(source: BoardObject, side: ConnectionSide, { grid, bounds, others = [] }: { grid?: BoardObject; bounds?: BoardCanvasBounds | null; others?: readonly BoardObject[] } = {}): BoardObject | undefined {
  const [step] = connectorSidePoints(side);
  const copy = blankCopy(source);
  const middle = { x: source.x + source.w / 2, y: source.y + source.h / 2 };
  const crossed = (step.x ? source.w : source.h) + gridDepth(source, side, grid);
  const place = (gap: number, aside = 0): BoardObject => {
    const center = rotateShapePoint(source, { x: middle.x + step.x * (crossed + gap) + (step.x ? 0 : aside), y: middle.y + step.y * (crossed + gap) + (step.x ? aside : 0) });
    return { ...copy, x: center.x - source.w / 2, y: center.y - source.h / 2 };
  };
  const [own] = shownPlaces([source]);
  // Un fond, sous l’objet de départ, porte aussi la suite.
  const occupied = others.filter(object => {
    if (object.id === source.id || passable.has(object.type)) return false;
    const [box] = shownPlaces([object]);
    return !(box.x <= own.x && box.y <= own.y && box.x + box.w >= own.x + own.w && box.y + box.h >= own.y + own.h);
  });
  const covers = (object: BoardObject) => {
    const [box] = shownPlaces([object]);
    return occupied.some(other => {
      const [taken] = shownPlaces([other]);
      return box.x < taken.x + taken.w && taken.x < box.x + box.w && box.y < taken.y + taken.h && taken.y < box.y + box.h;
    });
  };
  /** Une branche de plus se range sous la précédente, ou à sa droite, puis de l’autre côté. */
  const beside = (gap: number, fits: (object: BoardObject) => boolean) => {
    const pitch = (step.x ? source.h : source.w) + copyGap;
    for (let index = 0; index <= besideTries; index += 1) {
      const object = place(gap, pitch * (index % 2 ? 1 : -1) * Math.ceil(index / 2));
      if (fits(object) && !covers(object)) return object;
    }
    return undefined;
  };
  const placed = place(linkedGap);
  if (!bounds) return beside(linkedGap, () => true) ?? placed;
  const area = canvasArea(bounds);
  const past = (object: BoardObject) => {
    const [box] = shownPlaces([object]);
    return Math.max(0, area.x - box.x, area.y - box.y, box.x + box.w - area.x - area.w, box.y + box.h - area.y - area.h);
  };
  const beyond = past(placed);
  if (!beyond) return beside(linkedGap, object => !past(object)) ?? placed;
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
