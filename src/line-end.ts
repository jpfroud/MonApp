import type { BoardObject, Point } from './model';
import { attachmentPoints, connectorCells } from './connector-cells.ts';
import type { TableCell } from './table-style';
import { connectorSidePoints, connectorSides, type ConnectionSide } from './connector-route.ts';

export type LineEdge = 'from' | 'to';
export type LineEndPlacement = { edge: LineEdge; end: Point; fixed: Point; targetId?: string; targetSide?: ConnectionSide; targetCell?: TableCell };
export type LineEndPatch = Pick<BoardObject, 'x' | 'y' | 'w' | 'h'> & {
  points: Point[]; fromId?: string | null; toId?: string | null; lineAnchors?: 'outline';
};

/** Place une extrémité d’une ligne, sur un objet ou dans le vide. L’autre garde son attache, son côté et sa cellule. */
export function lineEndPatch(line: BoardObject, { edge, end, fixed, targetId, targetSide, targetCell }: LineEndPlacement): LineEndPatch {
  const [from, to] = edge === 'from' ? [end, fixed] : [fixed, end];
  const x = Math.min(from.x, to.x);
  const y = Math.min(from.y, to.y);
  const [fromSide, toSide] = connectorSides(line) ?? [];
  const [fromCell, toCell] = connectorCells(line);
  const side = targetId ? targetSide : undefined, cell = targetId ? targetCell : undefined;
  const attachment = targetId ?? null;
  const attached = edge === 'from' ? line.fromId : line.toId;
  return {
    x, y, w: Math.abs(to.x - from.x), h: Math.abs(to.y - from.y),
    points: [{ x: from.x - x, y: from.y - y }, { x: to.x - x, y: to.y - y },
      ...(edge === 'from' ? attachmentPoints(connectorSidePoints(side, toSide), [cell, toCell]) : attachmentPoints(connectorSidePoints(fromSide, side), [fromCell, cell]))],
    ...((attachment ?? attached) && (edge === 'from' ? { fromId: attachment } : { toId: attachment })),
    ...(targetId && { lineAnchors: 'outline' }),
  };
}
