import type { BoardObject, BoardOperation } from './model';
import { changedObject } from './overtaken-step';

/** Ce que la page montrait quand l’écriture a été faite (server/seen-writes.mjs). */
export interface SeenWrite {
  /** Dernière révision où l’objet était tel que l’auteur l’a vu. */
  revision: number;
  /** Écritures précédentes de la même file sur cet objet. */
  after?: readonly string[];
  /** Empreinte de ce que l’écriture remplace : une page rouverte la compare à l’objet du moment. */
  was?: string;
}
export interface HeldWrite extends SeenWrite {
  /** Heure du geste ; absente si l’écriture vient d’une page fermée. */
  at?: number;
}

/** Au-delà, l’écriture a attendu : elle dit ce que son auteur voyait. */
const promptly = 1500;

/** Empreinte de 53 bits (cyrb53) : elle compare, elle ne protège rien. */
function digest(text: string) {
  let high = 0xdeadbeef, low = 0x41c6ce57;
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    high = Math.imul(high ^ code, 2654435761);
    low = Math.imul(low ^ code, 1597334677);
  }
  high = Math.imul(high ^ high >>> 16, 2246822507) ^ Math.imul(low ^ low >>> 13, 3266489909);
  low = Math.imul(low ^ low >>> 16, 2246822507) ^ Math.imul(high ^ high >>> 13, 3266489909);
  return (4294967296 * (2097151 & low) + (high >>> 0)).toString(36);
}
const plain = (value: unknown) => value === undefined || value === null || value === false || value === '' ? null : value;
const canonical = (value: unknown): unknown => Array.isArray(value) ? value.map(canonical)
  : value !== null && typeof value === 'object' ? Object.fromEntries((Object.entries(value) as [string, unknown][]).sort(([left], [right]) => left < right ? -1 : 1).map(([key, item]) => [key, canonical(item)])) : value;

/** `look` : mise en forme, colonnes et fond, qui vivent à côté de l’objet. */
export function replacedState(object: BoardObject | undefined, operation: BoardOperation, look: readonly unknown[]) {
  if (!object || operation.kind === 'create') return undefined;
  const values = object as unknown as Record<string, unknown>;
  // Le rang se redonne ; un verrou posé depuis doit se voir. Un texte aussi, même si le serveur le compare : l’écriture suivante s’y fie.
  const fields = operation.kind === 'delete' ? Object.keys(values).filter(key => key !== 'layer')
    : [...new Set([...Object.keys(operation.patch), 'locked'])];
  const kept = fields.sort().flatMap(key => plain(values[key]) === null ? [] : [[key, canonical(values[key])]]);
  return digest(JSON.stringify([kept, operation.kind === 'delete' ? look.map(item => canonical(plain(item))) : []]));
}

/** L’objet reçu après une coupure est encore celui que la page montrait. */
export const stillSeen = (before: BoardObject | undefined, now: BoardObject | undefined, sameLook: boolean) => Boolean(before && now && sameLook
  && Boolean(before.locked) === Boolean(now.locked) && !changedObject(before, now));

/** Ce que ces écritures annoncent au serveur, ou rien. Une suppression le dit toujours ; un changement, seulement s’il a attendu. */
export function seenMessage(operations: readonly BoardOperation[], held: ReadonlyMap<string, HeldWrite>, connectedAt: number, now: number) {
  let own = false;
  const writes = operations.flatMap(operation => {
    const seen = operation.kind !== 'create' && held.get(operation.id);
    if (!seen) return [];
    if (operation.kind === 'update' && seen.at !== undefined && seen.at >= connectedAt && now - seen.at < promptly) return [];
    if (seen.at === undefined) own = true;
    return [seen.after && seen.at === undefined ? [operation.id, seen.revision, seen.after] : [operation.id, seen.revision]];
  });
  return writes.length ? { writes, own: own || undefined } : undefined;
}
/** Le message d’une écriture, avec ce que voyait son auteur en tête. */
export const withSeen = (message: string, seen: ReturnType<typeof seenMessage>) => seen ? `{"seen":${JSON.stringify(seen)},${message.slice(1)}` : message;

/** Écritures sans suite qu’un serveur récent accepte en liste ; les autres partent une à une, à leur place. */
const listed = new Set(['x', 'y', 'w', 'h', 'fill', 'color', 'stroke', 'strokeWidth', 'textColor', 'opacity', 'locked']);
export const goesInList = (operation: BoardOperation) => operation.kind === 'update' && Object.keys(operation).length === 4 && Object.keys(operation.patch).every(key => listed.has(key));
/** Le serveur en écrit 400 par seconde et par personne. Une liste à la fois : entre deux, il répond aux autres. */
export const listLength = 96;
export const listEvery = 270;
