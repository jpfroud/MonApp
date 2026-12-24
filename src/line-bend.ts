import { bendLimit, shownBend } from '../server/drawing-looks.mjs';
import { connectionGeometry } from './connection-line';
import { lineLabelArea } from './line-label-drag';
import type { BoardObject, Point } from './model';
import { t } from './i18n/text.ts';

/** Près de son tracé d’origine, la courbe y revient d’elle-même. */
const originPull = 7;
/** Sur une ligne plus courte à l’écran, la poignée toucherait les bouts. */
const shortest = 56;

export interface LineBend {
  /** Seule ligne choisie. */
  id: string;
  /** `null` rend son tracé d’origine à la courbe. */
  place: (bend: Point | null) => void;
}

const canBend = (line: BoardObject) => line.lineRoute === 'curve' && (!line.fromId || line.fromId !== line.toId);
const rounded = (value: number) => Math.round(Math.min(bendLimit, Math.max(-bendLimit, value)) * 1000) / 1000;

/** Point de la courbe que tient la poignée : son milieu, ou plus loin quand le libellé l’occupe. */
export function bendGrip(line: BoardObject, objects: ReadonlyMap<string, BoardObject>, zoom: number): { point: Point; share: number } | undefined {
  if (!canBend(line)) return;
  const { path, start, end } = connectionGeometry(line, objects);
  if (Math.hypot(end.x - start.x, end.y - start.y) * zoom < shortest) return;
  const at = (t: number): Point => {
    if (path.kind === 'polyline') return { x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t };
    const [a, b, c, d] = path.points, u = 1 - t;
    const mix = (axis: 'x' | 'y') => u ** 3 * a[axis] + 3 * u * u * t * b[axis] + 3 * u * t * t * c[axis] + t ** 3 * d[axis];
    return { x: mix('x'), y: mix('y') };
  };
  const label = lineLabelArea(line, objects, zoom);
  const covered = ({ x, y }: Point) => label && x > label.x - 9 / zoom && x < label.x + label.w + 9 / zoom && y > label.y - 9 / zoom && y < label.y + label.h + 9 / zoom;
  const share = [0.5, 0.25, 0.75].find(place => !covered(at(place))) ?? 0.25;
  return { point: at(share), share };
}

/** Courbure quand la poignée, prise à cette part de la courbe, s’est déplacée d’autant. */
export function draggedBend(line: BoardObject, objects: ReadonlyMap<string, BoardObject>, share: number, moved: Point, zoom: number): Point | null {
  const { path, start, end } = connectionGeometry(line, objects);
  const dx = end.x - start.x, dy = end.y - start.y, square = dx * dx + dy * dy;
  if (!square) return null;
  const middleOf = (points: readonly Point[]) => points.length === 4
    ? { x: (points[0].x + 3 * points[1].x + 3 * points[2].x + points[3].x) / 8, y: (points[0].y + 3 * points[1].y + 3 * points[2].y + points[3].y) / 8 }
    : { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  const middle = middleOf(path.points);
  // Les deux points de contrôle bougent ensemble : l’effet est entier au milieu, moindre vers les bouts.
  const effect = 4 * share * (1 - share);
  const target = { x: middle.x + moved.x / effect, y: middle.y + moved.y / effect };
  const origin = middleOf(connectionGeometry({ ...line, bend: undefined }, objects).path.points);
  if (Math.hypot(target.x - origin.x, target.y - origin.y) * zoom <= originPull) return null;
  const x = target.x - (start.x + end.x) / 2, y = target.y - (start.y + end.y) / 2;
  return { x: rounded((x * dx + y * dy) / square), y: rounded((y * dx - x * dy) / square) };
}

const steps = 0.35;
/** Même réglage que la poignée, sans glisser. */
export const bendChoices: readonly { label: string; bend: Point | null }[] = [
  { label: t('Tracé d’origine'), bend: null }, { label: t('Bombée d’un côté'), bend: { x: 0, y: -steps } }, { label: t('Bombée de l’autre côté'), bend: { x: 0, y: steps } },
];
export const canChooseBend = canBend;
export const bendOf = (line: BoardObject): Point | null => shownBend(line) ?? null;
