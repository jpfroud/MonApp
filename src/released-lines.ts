import { connectionGeometry, isConnectionLine } from './connection-line.ts';
import type { BoardObject, Point } from './model';

type LinePlace = Pick<BoardObject, 'x' | 'y' | 'w' | 'h'> & { points: Point[] };
/** Une liaison dont un bout perd son objet : ses points enregistrés, puis ceux qui la gardent où on la voit. */
export type SettledLine = { id: string; before: LinePlace; after: LinePlace };

const placeOf = ({ x, y, w, h, points }: BoardObject): LinePlace | undefined => points && { x, y, w, h, points };
export const samePlace = (line: BoardObject, place: LinePlace) => JSON.stringify(placeOf(line)) === JSON.stringify(place);

/**
 * Liaisons qui restent quand ces objets partent. Leurs points enregistrés datent d’avant les déplacements de l’objet : ils prennent la place où on
 * les voit. Le lien vers l’objet reste écrit : un refus ne détache rien, et l’objet qui revient retrouve ses liaisons. Les verrouillées ne changent pas.
 */
export function settledLines(removed: readonly string[], scene: readonly BoardObject[]): SettledLine[] {
  const gone = new Set(removed);
  const loose = scene.filter(object => isConnectionLine(object) && !object.locked && !object.cardDependency && !gone.has(object.id)
    && (gone.has(object.fromId ?? '') || gone.has(object.toId ?? '')));
  if (!loose.length) return [];
  const objects = new Map(scene.map(object => [object.id, object]));
  return loose.flatMap(line => {
    const before = placeOf(line);
    if (!before) return [];
    const { start, end } = connectionGeometry(line, objects);
    const x = Math.min(start.x, end.x), y = Math.min(start.y, end.y);
    const after = { x, y, w: Math.abs(end.x - start.x), h: Math.abs(end.y - start.y),
      points: [{ x: start.x - x, y: start.y - y }, { x: end.x - x, y: end.y - y }, ...before.points.slice(2)] };
    return samePlace(line, after) ? [] : [{ id: line.id, before, after }];
  });
}
