type OperationBody = { kind: 'create'; object: { id: string } } | { kind: 'update'; objectId: string; patch: object } | { kind: 'delete'; objectId: string };

type Step = { order: number; follows?: number; sequel?: true; undo: readonly OperationBody[] };

/** Ce qu’une étape touche : un champ d’un objet, ou l’objet entier s’il est créé ou retiré. */
function touched(step: Step): Map<string, ReadonlySet<string> | undefined> {
  const parts = new Map<string, ReadonlySet<string> | undefined>();
  for (const body of step.undo) {
    const id = body.kind === 'create' ? body.object.id : body.objectId;
    const known = parts.get(id);
    parts.set(id, body.kind !== 'update' || parts.has(id) && !known ? undefined : new Set([...known ?? [], ...Object.keys(body.patch)]));
  }
  return parts;
}

/**
 * Une suite automatique se range derrière le geste qu’elle complète. Si un autre geste a changé entre-temps ce qu’elle change aussi,
 * elle reste à sa date : annulée avant lui dans le mauvais ordre, elle rendrait une place ou une taille qui n’a plus cours.
 */
export function filedSequel<T extends Step>(history: readonly T[], step: T): T {
  if (step.follows === undefined) return step;
  const { follows } = step, own = touched(step);
  const crossed = history.some(other => (other.follows ?? other.order) > follows && [...touched(other)].some(([id, fields]) => {
    if (!own.has(id)) return false;
    const mine = own.get(id);
    return !mine || !fields || [...fields].some(field => mine.has(field));
  }));
  if (!crossed) return step;
  const { follows: _late, ...dated } = step;
  return { ...dated, sequel: true } as T;
}
