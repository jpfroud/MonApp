import type { BoardObject, BoardOperation, Point } from './model';
import { followedCells } from './connector-cells.ts';
import type { TableOrder } from './table-style.ts';

/** Rangs qu’un geste a changés dans un tableau, dans les deux sens. */
export interface RankChange { id: string; redo: TableOrder; undo: TableOrder }

const reversed = (ranks: TableOrder['rows'], count: number) => Array.from({ length: count }, (_, index) => { const from = ranks.indexOf(index); return from < 0 ? null : from; });

export function rankChange(id: string, order: TableOrder, rows: readonly (readonly string[])[]): RankChange {
  return { id, redo: order, undo: { rows: reversed(order.rows, rows.length), columns: reversed(order.columns, rows[0].length) } };
}

type Body = BoardOperation extends infer Operation ? Operation extends BoardOperation ? Omit<Operation, 'id'> : never : never;
type Update = Extract<Body, { kind: 'update' }>;
const isRelink = (body: Body): body is Update => body.kind === 'update' && body.patch.points !== undefined && Boolean(body.expectedFrameLayout);
const onlyRelinks = ({ patch }: Update) => Object.keys(patch).every(field => field === 'x' || field === 'y' || field === 'points');
const same = (first: readonly Point[] | null | undefined, second: readonly Point[] | null | undefined) =>
  JSON.stringify((first ?? []).map(({ x, y }) => [x, y])) === JSON.stringify((second ?? []).map(({ x, y }) => [x, y]));

/**
 * Annule ou rétablit un changement de rangs avec les liaisons telles qu’elles sont : une liaison supprimée ou retouchée depuis ne retient pas
 * la ligne, et une liaison arrivée depuis suit sa cellule. `left` : ce que l’étape avait laissé.
 */
export function relinkedStep(bodies: readonly Body[], left: readonly Body[], ranks: RankChange, direction: 'undo' | 'redo', objects: ReadonlyMap<string, BoardObject>): Body[] {
  const order = ranks[direction], seen = new Set<string>();
  const place = ({ x, y, frameParentId }: BoardObject) => ({ patch: { x, y }, expectedFrameLayout: { x, y, parentId: frameParentId ?? null } });
  const kept = bodies.flatMap((body): Body[] => {
    if (body.kind !== 'create') seen.add(body.objectId);
    if (!isRelink(body)) return [body];
    const line = objects.get(body.objectId), before = left.find((item): item is Update => item.kind === 'update' && item.objectId === body.objectId)?.patch;
    if (!line) return onlyRelinks(body) ? [] : [body];
    const points = same(line.points, before?.points) ? body.patch.points : followedCells(line, ranks.id, order);
    if (!onlyRelinks(body)) {
      const { points: _, ...patch } = body.patch;
      return [{ ...body, patch: points ? { ...patch, points } : patch }];
    }
    const { patch, expectedFrameLayout } = place(line);
    return points ? [{ ...body, patch: { ...patch, points }, expectedFrameLayout }] : [];
  });
  const arrived = [...objects.values()].flatMap((line): Body[] => {
    const points = seen.has(line.id) ? undefined : followedCells(line, ranks.id, order);
    if (!points) return [];
    const { patch, expectedFrameLayout } = place(line);
    return [{ kind: 'update', objectId: line.id, patch: { ...patch, points }, expectedFrameLayout }];
  });
  return [...kept, ...arrived];
}
