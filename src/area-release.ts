import { fitsUnderGrid } from '../server/grid-area-layout.mjs';
import { isPlannerColumn } from '../server/planner.mjs';
import { rotatedShapeBounds } from '../server/shape-rotation.mjs';
import { canOrganizeGridNote, isGridArea } from './grid-area.ts';
import type { BoardObject, BoardOperation } from './model';

type Body<Operation> = Operation extends BoardOperation ? Omit<Operation, 'id'> : never;
type Change = Body<BoardOperation>;
type Attachment = Body<Extract<BoardOperation, { kind: 'update' }>> & {
  expectedFrameLayout: NonNullable<Extract<BoardOperation, { kind: 'update' }>['expectedFrameLayout']>;
};

/** Changement qui ne fait que passer un objet d’une zone à une autre. */
const isAttachment = (change: Change): change is Attachment => change.kind === 'update' && change.expectedFrameLayout !== undefined
  && Object.keys(change.patch).length === 1 && Object.hasOwn(change.patch, 'frameParentId');

/** « Zone seule » : des objets quittent leur zone, puis elle part. */
export function releasesAreas(changes: readonly Change[]) {
  return changes.some(isAttachment) && changes.some(change => change.kind === 'delete')
    && changes.every(change => change.kind === 'delete' || isAttachment(change));
}

const surrounds = (area: BoardObject, object: BoardObject) => {
  const { x, y, w, h } = rotatedShapeBounds(object);
  return x >= area.x && y >= area.y && x + w <= area.x + area.w && y + h <= area.y + area.h;
};

/** Une zone qui revient reprend l’objet s’il peut encore y entrer, et n’en est pas sorti depuis. Verrouillé, il doit tenir en entier dans une zone libre. */
function takesBack(area: BoardObject, object: BoardObject, { x, y }: { x: number; y: number }) {
  if (isPlannerColumn(area) && object.type === 'sticky' && canOrganizeGridNote(object)) return true;
  if (object.locked) return !area.locked && !isGridArea(area) && surrounds(area, object);
  if (isGridArea(area) && !(object.type === 'sticky' ? canOrganizeGridNote(object) && !Object.hasOwn(object, 'mindMapParentId') : fitsUnderGrid(object))) return false;
  return object.x === x && object.y === y || surrounds(area, object);
}

/**
 * « Zone seule », annulée ou refaite plus tard : les mêmes rattachements, sur le tableau tel qu’il est devenu. Un objet supprimé
 * ou rangé ailleurs depuis garde sa place, et un groupe reste entier ; les autres suivent leur zone.
 */
export function carryAttachments<T extends Change>(changes: readonly T[], read: (id: string) => BoardObject | undefined, withLocked = false): T[] {
  const returning = new Map(changes.flatMap(change => change.kind === 'create' ? [[change.object.id, change.object] as const] : []));
  /** Tenue par une colonne qui part ou revient avec elle : le serveur a lui-même déposé son contenu sous le planificateur. */
  const inReturningColumn = (area: BoardObject) => {
    let above = returning.get(area.frameParentId ?? '');
    for (let depth = 0; above && !isPlannerColumn(above) && depth < 12; depth += 1) above = returning.get(above.frameParentId ?? '');
    return Boolean(above);
  };
  const homes = new Set<T>();
  const followers = new Map<T, BoardObject>();
  const split = new Set<string>();
  for (const change of changes) {
    if (!isAttachment(change)) continue;
    const object = read(change.objectId);
    const guard = change.expectedFrameLayout;
    if (!object || (object.frameParentId ?? null) !== guard.parentId) continue;
    const area = change.patch.frameParentId ? returning.get(change.patch.frameParentId) : undefined;
    if (!area || (withLocked || !object.locked) && takesBack(area, object, guard)) followers.set(change, object);
    else if (!object.locked && !isGridArea(area) && inReturningColumn(area)) {
      followers.set(change, object);
      homes.add(change);
    }
    else if (object.groupId) split.add(object.groupId);
  }
  return changes.flatMap(change => {
    if (!isAttachment(change)) return [change];
    const object = followers.get(change);
    if (!object || object.groupId && split.has(object.groupId)) return [];
    const { x, y } = object;
    const guard = change.expectedFrameLayout;
    if (x === guard.x && y === guard.y) return [change];
    // Il retrouve sa place dans la zone, d’où il n’était pas sorti de lui-même.
    const patch = homes.has(change) ? { ...change.patch, x: guard.x, y: guard.y } : change.patch;
    return [{ ...change, patch, expectedFrameLayout: { ...guard, x, y } }];
  });
}
