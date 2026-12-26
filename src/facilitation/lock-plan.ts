import { stickyLockBatchLimit } from '../../server/sticky-lock-batch.mjs';
import type { BoardObject } from '../model';
import { countKinds, objectKind, objectKindLabels, type ObjectKind } from '../object-kinds';
import { plural } from '../i18n/text.ts';

export type LockScope = 'all' | ReadonlySet<ObjectKind> | { selected: ReadonlySet<string> };

export const inLockScope = (object: BoardObject, scope: LockScope) => scope === 'all'
  || ('selected' in scope ? scope.selected.has(object.id) : scope.has(objectKind(object)));

/** Objets que la commande change : ceux qui sont déjà dans l’état demandé gardent leur verrou actuel. */
export function lockTargets(objects: readonly BoardObject[], scope: LockScope, locked: boolean) {
  return objects.filter(object => Boolean(object.locked) !== locked && inLockScope(object, scope));
}

/** Lots acceptés par le verrou d’animation : 32 objets au plus et jamais un objet seul à côté d’un lot. */
export function protectionChunks<T>(items: readonly T[], limit = stickyLockBatchLimit): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length;) {
    const left = items.length - index;
    const size = left === limit + 1 ? limit - 1 : Math.min(limit, left);
    chunks.push(items.slice(index, index += size));
  }
  return chunks;
}

export function lockQuantity(count: number) {
  return plural(count, '{count} objet', '{count} objets', { count });
}

/** « 2 Zones, 1 Images et icônes » : familles qui empêchent de réserver le verrou aux animateurs. */
export function kindSummary(objects: readonly BoardObject[]) {
  return [...countKinds(objects)].map(([kind, count]) => `${objectKindLabels[kind]} (${count})`).join(', ');
}
