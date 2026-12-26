import type { BoardObject, Point } from './model';
import { rotateShapePoint, shapeRotationDegrees } from '../server/shape-rotation.mjs';
import { layoutTable, type TableCell, type TableOrder } from './table-style.ts';

// Une liaison garde ses deux bouts, puis ses deux côtés, puis la cellule visée de chaque côté : colonne et ligne, comptées à partir de 1.
// (0, 0) vise l’objet entier. Une version antérieure ignore ces six points : elle relie le bord du tableau et choisit les côtés elle-même.

export type ConnectorCells = readonly [TableCell | undefined, TableCell | undefined];
type Link = Pick<BoardObject, 'points' | 'fromId' | 'toId'>;

const cellOf = (point: Point | undefined): TableCell | undefined => point && Number.isInteger(point.x) && Number.isInteger(point.y) && point.x > 0 && point.y > 0
  ? { row: point.y - 1, column: point.x - 1 } : undefined;
const pointOf = (cell: TableCell | undefined): Point => cell ? { x: cell.column + 1, y: cell.row + 1 } : { x: 0, y: 0 };

/** Cellules visées par les deux bouts. Une liaison d’un tableau à lui-même n’en a pas. */
export function connectorCells({ points, fromId, toId }: Link): ConnectorCells {
  if (points?.length !== 6 || fromId === toId) return [undefined, undefined];
  return [fromId ? cellOf(points[4]) : undefined, toId ? cellOf(points[5]) : undefined];
}

/** Points d’attache qui suivent les deux bouts : les côtés seuls, ou les côtés et les cellules. */
export function attachmentPoints(sides: readonly Point[], [from, to]: ConnectorCells): Point[] {
  return from || to ? [...(sides.length ? sides : [{ x: 0, y: 0 }, { x: 0, y: 0 }]), pointOf(from), pointOf(to)] : [...sides];
}

const nodes = new WeakMap<BoardObject, Map<string, BoardObject | undefined>>();
/** Cellule vue comme une forme à relier, à sa place et tournée avec son tableau ; rien si elle n’existe plus. */
export function connectedCell(table: BoardObject, cell: TableCell): BoardObject | undefined {
  if (table.type !== 'table') return undefined;
  const known = nodes.get(table) ?? new Map<string, BoardObject | undefined>();
  nodes.set(table, known);
  const key = `${cell.row}:${cell.column}`;
  if (!known.has(key)) known.set(key, cellNode(table, cell));
  return known.get(key);
}

function cellNode(table: BoardObject, { row, column }: TableCell): BoardObject | undefined {
  const { all } = layoutTable(table, { x: table.x, y: table.y, width: table.w, height: table.h });
  // Une cellule recouverte par une fusion s’attache à la cellule fusionnée.
  const found = all.find(cell => cell.row <= row && row < cell.row + cell.rows && cell.column <= column && column < cell.column + cell.columns);
  if (!found) return undefined;
  const { width: w, height: h } = found, angle = shapeRotationDegrees(table);
  const middle = rotateShapePoint(table, { x: found.x + w / 2, y: found.y + h / 2 });
  return { id: table.id, type: 'rect', x: middle.x - w / 2, y: middle.y - h / 2, w, h, ...(angle && { rotation: angle, rotationActive: true }) };
}

/** Nouveaux points d’une liaison quand les rangs de ce tableau changent ; rien si elle ne vise pas l’une de ses cellules déplacées. */
export function followedCells(link: BoardObject, tableId: string, order: TableOrder | undefined): Point[] | undefined {
  if (!order || link.fromId !== tableId && link.toId !== tableId) return undefined;
  const cells = connectorCells(link);
  const next = cells.map((cell, end) => {
    if (!cell || (end ? link.toId : link.fromId) !== tableId) return cell;
    const row = order.rows.indexOf(cell.row), column = order.columns.indexOf(cell.column);
    // Sa ligne ou sa colonne partie, la liaison garde le tableau entier.
    return row < 0 || column < 0 ? undefined : { row, column };
  }) as unknown as ConnectorCells;
  if (next.every((cell, end) => cell?.row === cells[end]?.row && cell?.column === cells[end]?.column)) return undefined;
  const sides = link.points!.slice(2, 4);
  return [...link.points!.slice(0, 2), ...attachmentPoints(sides.some(({ x, y }) => x || y) ? sides : [], next)];
}
