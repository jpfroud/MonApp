/** Un objet que l’annulation retire n’attend plus la frappe : la lettre suivante redevient un raccourci, même si la réponse tarde. */
export function withoutRemoved(ids: string[], operations: readonly { kind: string; objectId?: string }[]) {
  const removed = new Set(operations.flatMap(({ kind, objectId }) => kind === 'delete' && objectId ? [objectId] : []));
  return ids.some(id => removed.has(id)) ? ids.filter(id => !removed.has(id)) : ids;
}
