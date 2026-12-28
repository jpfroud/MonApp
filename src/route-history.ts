import type { BoardObject, HandRoute, Point } from './model';

type Step = { kind: string; objectId?: string; patch?: object };

const shapeOf = (route: HandRoute | null | undefined) => JSON.stringify([route?.from, route?.to, route?.axis, route?.turns, route?.quarters]);
/** Sans points, un trait va d’un coin de sa boîte à l’autre : c’est ce qu’« Annuler » écrit en clair. */
const pointsOf = ({ points, w, h }: BoardObject) => points ?? [{ x: 0, y: 0 }, { x: w, y: h }];
const placesOf = (points: Point[]) => JSON.stringify(points.map(({ x, y }) => [x, y]));

/**
 * Vrai si un connecteur n’a plus le tracé que ce geste lui avait laissé : annuler effacerait celui qu’une autre personne lui a donné depuis.
 * Rattacher un bout ou fixer son côté récrit `points` sans toujours toucher à `handRoute`.
 */
export function reshapedSince(left: readonly Step[], objectOf: (id: string) => BoardObject | undefined): boolean {
  return left.some(({ kind, objectId, patch }) => {
    const { handRoute, points } = (patch ?? {}) as { handRoute?: HandRoute | null; points?: Point[] };
    const line = kind === 'update' && objectId && handRoute !== undefined ? objectOf(objectId) : undefined;
    // Un bout sans son objet reste où on le voyait : ses deux premiers points ont changé, pas le tracé ni les côtés choisis.
    const loose = [line?.fromId, line?.toId].some(id => id && !objectOf(id));
    const kept = (all: Point[]) => placesOf(loose ? all.slice(2) : all);
    return Boolean(line) && (shapeOf(line!.handRoute) !== shapeOf(handRoute) || points !== undefined && kept(pointsOf(line!)) !== kept(points));
  });
}
