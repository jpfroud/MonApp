import { areaContentSelection, prepareAreaDrag, type AreaScene } from './frame-layout.ts';
import type { BoardObject, Point } from './model';

type Places = ReadonlyMap<string, Partial<Point>>;

/** Une zone choisie avec son contenu se range d’un bloc : ce qu’elle contient la suit, sans s’aligner à part. */
export function withoutZoneContents(objects: readonly BoardObject[], selection: readonly BoardObject[]): BoardObject[] {
  const held = new Set(selection.filter(({ type }) => type === 'frame')
    .flatMap(({ id }) => areaContentSelection(objects, [id]).flatMap(object => object.id === id ? [] : [object.id])));
  const units = selection.filter(({ id }) => !held.has(id));
  return units.length > 1 ? units : [...selection];
}

/**
 * Une zone rangée à une autre place emmène exactement ce que la souris emmènerait. `carried` : ce qui suit une zone sans avoir été placé ;
 * il garde sa zone, même si une autre vient la recouvrir. `error` : le refus que la souris aurait donné.
 */
export function withZoneContents(scene: AreaScene, places: Places): { places: Places; carried: ReadonlySet<string>; error?: string } {
  const moved = new Map(places);
  const carried = new Set<string>();
  for (const [id, place] of places) {
    const zone = scene.objects.get(id);
    if (zone?.type !== 'frame') continue;
    const dx = (place.x ?? zone.x) - zone.x, dy = (place.y ?? zone.y) - zone.y;
    if (!dx && !dy) continue;
    const prepared = prepareAreaDrag(scene, [id]);
    if (!prepared.ok) return { places, carried: new Set(), error: prepared.error.message };
    for (const object of prepared.drag.objects) {
      if (moved.has(object.id)) continue;
      moved.set(object.id, { x: object.x + dx, y: object.y + dy });
      carried.add(object.id);
    }
  }
  return { places: moved, carried };
}
