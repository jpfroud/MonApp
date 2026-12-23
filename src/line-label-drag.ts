import { connectionGeometry, connectionLabelArea, connectionPositionAt } from './connection-line';
import type { BoardObject, Point } from './model';

/** Autour du milieu, le libellé y revient de lui-même. */
const middlePull = 9;

export interface LineLabelDrag {
  /** Ligne choisie, ou liaison de carte mentale. */
  id: string;
  /** `null` rend le libellé au milieu du trait. */
  place: (position: number | null) => void;
}

/** Étendue du libellé tel qu’on le voit ; rien quand il est vide ou trop petit pour être lu. */
export function lineLabelArea(line: BoardObject, objects: ReadonlyMap<string, BoardObject>, zoom: number) {
  const { start, end, loopRight, labelCenter } = connectionGeometry(line, objects);
  return connectionLabelArea(line, start, end, zoom, loopRight, labelCenter);
}

/** Place du libellé quand son centre est amené à ce point : une fraction du trait, ou `null` pour son milieu. */
export function draggedLabelPosition(line: BoardObject, objects: ReadonlyMap<string, BoardObject>, center: Point, zoom: number): number | null {
  const middle = lineLabelArea({ ...line, labelPosition: undefined }, objects, zoom)?.center;
  if (middle && Math.hypot(center.x - middle.x, center.y - middle.y) * zoom <= middlePull) return null;
  return Math.round(connectionPositionAt(connectionGeometry(line, objects), center) * 1000) / 1000;
}
