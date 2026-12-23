import type { BoardObject, Point } from './model';

type Step = { kind: string; objectId?: string; patch?: object };

/**
 * Vrai si un tableau n’a plus l’aspect que ce geste lui avait laissé. Fonds, tailles et mises en forme s’écrivent d’un bloc :
 * annuler effacerait ce que quelqu’un d’autre a changé depuis, sans que le texte le montre.
 */
export function restyledSince(left: readonly Step[], objectOf: (id: string) => BoardObject | undefined): boolean {
  const looks = new Map<string, readonly Point[]>();
  for (const { kind, objectId, patch } of left) {
    const points = (patch as { points?: Point[] | null } | undefined)?.points;
    if (kind === 'update' && objectId && points !== undefined) looks.set(objectId, points ?? []);
  }
  return [...looks].some(([id, points]) => {
    const table = objectOf(id);
    return table?.type === 'table' && JSON.stringify((table.points ?? []).map(({ x, y }) => [x, y])) !== JSON.stringify(points.map(({ x, y }) => [x, y]));
  });
}
