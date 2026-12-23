import { acceptsVote, votableKind, type VotingScope } from '../../server/voting-objects.mjs';
import type { BoardObject, Point } from '../model';

type Area = Point & { w: number; h: number };

/** Objets mis en valeur pendant le vote, ou `undefined` quand rien n’est exclu. Lignes et zones qui portent un choix restent nettes. */
export function votingFocus(objects: readonly BoardObject[], scope: VotingScope): ReadonlySet<string> | undefined {
  const accepted = objects.filter(object => acceptsVote(scope, object));
  const focus = new Set(accepted.map(({ id }) => id));
  const parents = new Map(objects.map(object => [object.id, object.frameParentId ?? null]));
  for (const { id } of accepted) {
    const visited = new Set<string>();
    for (let parent = parents.get(id); parent && !visited.has(parent); parent = parents.get(parent)) {
      visited.add(parent);
      focus.add(parent);
    }
  }
  if (scope.objectIds === null) for (const object of objects) if (votableKind(object) === null || object.type === 'frame') focus.add(object.id);
  return focus.size < objects.length ? focus : undefined;
}

/** Objets d’une partie tracée : ceux dont le milieu s’y trouve, et les zones qui y tiennent entières. */
export function objectsInArea(objects: readonly BoardObject[], { x, y, w, h }: Area) {
  const inside = (point: Point) => point.x >= x && point.x <= x + w && point.y >= y && point.y <= y + h;
  return objects.filter(object => {
    const [left, right] = [Math.min(object.x, object.x + object.w), Math.max(object.x, object.x + object.w)];
    const [top, bottom] = [Math.min(object.y, object.y + object.h), Math.max(object.y, object.y + object.h)];
    return object.type === 'frame' ? inside({ x: left, y: top }) && inside({ x: right, y: bottom })
      : inside({ x: (left + right) / 2, y: (top + bottom) / 2 });
  }).map(({ id }) => id);
}
