import { t } from '../i18n/text.ts';
import type { BoardObject, Point } from '../model';

export const createManyLimit = 100;
type Box = Pick<BoardObject, 'x' | 'y' | 'w' | 'h'>;
const gap = 24;

/** Pose les objets en grille autour d’un point, sans sortir de `room` : le canevas, ou la zone d’un groupe d’atelier. */
export function placeInGrid(objects: readonly BoardObject[], center: Point, room?: Box, frameParentId?: string) {
  const columns = Math.ceil(Math.sqrt(objects.length));
  const rows = Math.ceil(objects.length / columns);
  const cell = { w: Math.max(...objects.map(({ w }) => w)) + gap, h: Math.max(...objects.map(({ h }) => h)) + gap };
  const w = columns * cell.w - gap;
  const h = rows * cell.h - gap;
  if (room && (w > room.w || h > room.h)) throw new Error(t('Il n’y a pas assez de place ici pour autant d’objets. Demandez-en moins.'));
  let x = Math.round(center.x - w / 2);
  let y = Math.round(center.y - h / 2);
  if (room) {
    x = Math.max(room.x, Math.min(x, room.x + room.w - w));
    y = Math.max(room.y, Math.min(y, room.y + room.h - h));
  }
  return { bounds: { x, y, w, h }, objects: objects.map((object, index): BoardObject => ({ ...object,
    x: x + index % columns * cell.w, y: y + Math.floor(index / columns) * cell.h, ...(frameParentId && { frameParentId }) })) };
}
