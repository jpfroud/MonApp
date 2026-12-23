import { followCopies } from '../history-copies.ts';

const mentions = (value: unknown, ids: ReadonlySet<string>): boolean => typeof value === 'string' ? ids.has(value)
  : value !== null && typeof value === 'object' && Object.values(value).some(item => mentions(item, ids));

/** Le même geste, comme s’il avait vu ses objets à cette révision. */
function seenAt(value: unknown, revision: number): unknown {
  if (Array.isArray(value)) return value.map(item => seenAt(item, revision));
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, key === 'observedRevision' ? revision : seenAt(item, revision)]));
}

/**
 * Les gestes qu’il reste à rétablir visent un contenu qui vient de revenir : sous ses nouveaux identifiants s’il en a reçu, et depuis
 * la révision de son retour. Sans cela, le serveur croirait une rotation ou une mise en forme destinée au contenu retiré.
 */
export function followPlacement<Step extends object>(steps: Step[], objects: readonly { id: string }[], revision: number, copies: ReadonlyMap<string, string> = new Map()): Step[] {
  const placed = new Set(objects.map(({ id }) => id));
  // Une autre pose ne garde aucune révision, et son contenu peut peser plusieurs mégaoctets.
  return followCopies(steps, copies).map(step => !('scenePlacement' in step) && mentions(step, placed) ? seenAt(step, revision) as Step : step);
}
