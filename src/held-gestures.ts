import type { BoardObject } from './model';

/** Champs qu’un geste donne à chaque objet. */
export type PlacedFields = ReadonlyMap<string, Partial<BoardObject>>;

/** Geste terminé qui attend son tour : ce qu’il change aux objets du tableau, et ce qu’il dessine en plus. */
export type HeldGesture = { changes: PlacedFields; ghosts: readonly BoardObject[] };

/** Ce qu’un geste change, champ par champ : le reste de l’objet peut encore évoluer pendant l’attente. */
export function gestureChanges(before: ReadonlyMap<string, BoardObject>, after: ReadonlyMap<string, BoardObject>): PlacedFields {
  const changes = new Map<string, Partial<BoardObject>>();
  if (before === after) return changes;
  for (const [id, object] of after) {
    const source = before.get(id);
    if (!source || source === object) continue;
    const fields = new Set([...Object.keys(source), ...Object.keys(object)] as (keyof BoardObject)[]);
    const changed = [...fields].filter(field => source[field] !== object[field]);
    if (changed.length) changes.set(id, Object.fromEntries(changed.map(field => [field, object[field]])));
  }
  return changes;
}

/** Objets que ces gestes déplacent ou redimensionnent. */
export function movedObjects(gestures: readonly HeldGesture[]) {
  return new Set(gestures.flatMap(({ changes }) => [...changes].flatMap(([id, fields]) => ['x', 'y', 'w', 'h'].some(field => Object.hasOwn(fields, field)) ? [id] : [])));
}

/**
 * Donne à chaque objet reçu sa place affichée ; la dernière couche l’emporte. Un même objet reçu rend toujours la même copie : les gestes
 * reconnaissent leurs objets par identité.
 */
export function placeObjects(layers: readonly PlacedFields[]) {
  const copies = new WeakMap<BoardObject, BoardObject>();
  return (object: BoardObject): BoardObject => {
    const copy = copies.get(object);
    if (copy) return copy;
    const fields = layers.flatMap(layer => layer.get(object.id) ?? []);
    if (!fields.length) return object;
    const placed = Object.assign({}, object, ...fields) as BoardObject;
    copies.set(object, placed);
    return placed;
  };
}
