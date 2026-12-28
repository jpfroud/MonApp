import { frameHierarchyLimits } from '../../server/frame-hierarchy.mjs';
import type { BoardObject } from '../model';
import { sketchLimit } from './sketch.ts';

type Body = { kind: 'create'; object: BoardObject } | { kind: 'update'; objectId: string; patch: object } | { kind: 'delete'; objectId: string };

/** Refus qui peuvent cesser : un outil ou un droit revient, un envoi trop rapide passe plus tard. Après tout autre refus, l’étape ne passera plus. */
const lastingRefusals = new Set(['stroke_cut_changed', 'object_locked', 'object_replaced', 'object_not_found', 'object_exists', 'invalid_request', 'frame_parent_unavailable', 'frame_hierarchy_limit']);
export const strokeCutLost = (code?: string) => code !== undefined && lastingRefusals.has(code);

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Le dessin est encore tel que le passage de gomme l’a laissé : l’annuler n’emporte le travail de personne. */
export function cutIntact(left: readonly Body[], find: (id: string) => BoardObject | undefined) {
  return left.every(body => {
    const object = find(body.kind === 'create' ? body.object.id : body.objectId);
    if (body.kind === 'delete') return !object;
    if (!object || object.locked) return false;
    return Object.entries(body.kind === 'create' ? body.object : body.patch).every(([field, value]) =>
      field === 'locked' || same(value, object[field as keyof BoardObject]));
  });
}

/** Une zone verrouillée ou pleine n’accueille pas de nouveau morceau : ses traits restent entiers. */
export function closedAreas(objects: readonly BoardObject[]) {
  const children = new Map<string, BoardObject[]>();
  for (const object of objects) if (object.frameParentId) {
    const known = children.get(object.frameParentId);
    if (known) known.push(object);
    else children.set(object.frameParentId, [object]);
  }
  const byId = new Map(objects.map(object => [object.id, object]));
  const sizes = new Map<string, number>();
  const size = (rootId: string) => {
    const seen = new Set([rootId]);
    for (const id of seen) for (const child of children.get(id) ?? []) seen.add(child.id);
    sizes.set(rootId, seen.size);
    return seen.size;
  };
  /** `adding` compte les morceaux que ce passage pose déjà dans la même zone racine. */
  const adding = new Map<string, number>();
  return (parentId: string | null | undefined, pieces: number) => {
    // Un trait retiré en entier n’ajoute rien à sa zone.
    if (!parentId || pieces <= 0) return false;
    if (byId.get(parentId)?.locked) return true;
    let root = parentId;
    const path = new Set([root]);
    for (let next = byId.get(root)?.frameParentId; next && !path.has(next); next = byId.get(root)?.frameParentId) path.add(root = next);
    const total = (adding.get(root) ?? 0) + pieces;
    if ((sizes.get(root) ?? size(root)) + total > frameHierarchyLimits.members) return true;
    adding.set(root, total);
    return false;
  };
}

/** Un groupe se manipule jusqu’à 200 objets : les morceaux en trop forment un second dessin. `others` : ce qui reste déjà en place. */
export function capGroups(pieces: readonly BoardObject[], others: Iterable<BoardObject>): BoardObject[] {
  const sizes = new Map<string, number>();
  const grow = (groupId: string) => { const size = (sizes.get(groupId) ?? 0) + 1; sizes.set(groupId, size); return size; };
  for (const { groupId } of others) if (groupId) grow(groupId);
  const overflow = new Map<string, string>();
  return pieces.map(piece => {
    if (!piece.groupId || grow(piece.groupId) <= sketchLimit) return piece;
    const next = overflow.get(piece.groupId) ?? crypto.randomUUID();
    overflow.set(piece.groupId, next);
    return { ...piece, groupId: next };
  });
}
