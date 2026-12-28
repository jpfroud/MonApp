import { areaContentSelection } from './frame-layout.ts';
import type { BoardObject, Point } from './model';

/** Une zone rangée à une autre place emmène ce qu’elle contient, zones intérieures et grilles comprises, comme à la souris. */
export function withZoneContents(objects: ReadonlyMap<string, BoardObject>, places: ReadonlyMap<string, Partial<Point>>): ReadonlyMap<string, Partial<Point>> {
  const carried = new Map(places);
  const scene = [...objects.values()];
  for (const [id, place] of places) {
    const zone = objects.get(id);
    if (zone?.type !== 'frame') continue;
    const dx = (place.x ?? zone.x) - zone.x, dy = (place.y ?? zone.y) - zone.y;
    if (!dx && !dy) continue;
    for (const object of areaContentSelection(scene, [id])) if (!carried.has(object.id)) carried.set(object.id, { x: object.x + dx, y: object.y + dy });
  }
  return carried.size === places.size ? places : carried;
}
