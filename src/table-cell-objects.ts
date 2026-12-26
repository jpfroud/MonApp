import type { AreaScene, AreaUnit } from './frame-layout';
import { placedMembers } from './frame-layout.ts';
import type { BoardObject, Point } from './model';
import { rotateShapePoint, shapeRotationDegrees } from '../server/shape-rotation.mjs';
import { centerOf, tableContents, tablePoint } from './table-contents.ts';
import { previewTable, settleTable, tableSizes, type SettledTable, type TableMeasure } from './table-size.ts';
import type { TableAxis, TableContentChange } from './table-structure';
import { layoutTable, writeTableStyle, type TableOrder, type TableRange } from './table-style.ts';

/** Marge entre un objet et le bord de sa cellule. */
export const cellObjectMargin = 8;
const besideTable = 16;

type Seat = { unit: AreaUnit; row: number; column: number };
const layoutOf = (table: BoardObject) => layoutTable(table, { x: 0, y: 0, width: table.w, height: table.h });
/** Rang affiché où tombe cette distance ; un rang masqué, sans épaisseur, n’en reçoit aucune. */
function rankAt(edges: readonly number[], value: number) {
  let found: number | undefined;
  for (let index = 0; index + 1 < edges.length; index++) if (edges[index + 1] > edges[index] && (found === undefined || edges[index] <= value)) found = index;
  return found ?? 0;
}

/** Cellule de chaque objet posé sur le tableau, d’après son centre. */
export function cellSeats(table: BoardObject, units: readonly AreaUnit[]): Seat[] {
  const { xs, ys } = layoutOf(table);
  return units.map(unit => {
    const center = tablePoint(table, centerOf(unit.box!));
    return { unit, row: rankAt(ys, center.y - table.y), column: rankAt(xs, center.x - table.x) };
  });
}

/** Encombrement d’un bloc dans le repère du tableau, qui peut être tourné. */
function extent(table: BoardObject, { w, h }: { w: number; h: number }) {
  const angle = shapeRotationDegrees(table) * Math.PI / 180, cos = Math.abs(Math.cos(angle)), sin = Math.abs(Math.sin(angle));
  return { w: w * cos + h * sin, h: w * sin + h * cos };
}

const cellAround = (cells: readonly TableRange[], row: number, column: number) => cells.find(cell => cell.row <= row && row < cell.row + cell.rows
  && cell.column <= column && column < cell.column + cell.columns);
const rankAfter = (order: TableOrder | undefined, axis: 'rows' | 'columns', rank: number) => order ? order[axis].indexOf(rank) : rank;
const settledTable = (table: BoardObject, settled: SettledTable) => previewTable(table, settled, writeTableStyle);

/**
 * Un rang ne se resserre pas sous les objets qu’il porte, et s’agrandit pour ceux qu’on vient d’y poser. Rien ne bouge quand la taille
 * automatique du tableau est arrêtée.
 */
export function settleAround(table: BoardObject, change: TableContentChange, units: readonly AreaUnit[], entering: ReadonlySet<AreaUnit> = new Set(), measure?: TableMeasure): SettledTable {
  const settled = settleTable(table, change, measure);
  if (!units.length || (settled.style ?? layoutOf(table).style).fixed) return settled;
  const after = settledTable(table, settled);
  const before = tableSizes(table), sizes = tableSizes(after);
  const raised = { columns: [...sizes.columns], rows: [...sizes.rows] };
  const { all, hidden } = layoutOf(after);
  let grows = false;
  for (const { unit, ...seat } of cellSeats(table, units)) {
    const row = rankAfter(settled.order, 'rows', seat.row), column = rankAfter(settled.order, 'columns', seat.column);
    const cell = cellAround(all, row, column);
    if (!cell) continue;
    const { w, h } = extent(table, unit.box!);
    for (const [axis, start, count, from, need] of [['columns', cell.column, cell.columns, seat.column, w], ['rows', cell.row, cell.rows, seat.row, h]] as const) {
      const shown = Array.from({ length: count }, (_, index) => start + index).filter(rank => !hidden[axis].has(rank));
      const last = shown[shown.length - 1];
      if (last === undefined) continue;
      const room = shown.reduce((sum, rank) => sum + raised[axis][rank], 0);
      const kept = entering.has(unit) ? Infinity : count === 1 ? before[axis][from] : room;
      const wanted = Math.min(Math.ceil(need + cellObjectMargin * 2), kept);
      if (room >= wanted - 0.5) continue;
      raised[axis][last] += wanted - room;
      grows = true;
    }
  }
  if (!grows) return settled;
  const { fit: _, ...asked } = change;
  return settleTable(table, { ...asked, sizes: raised }, measure);
}

/** Nouvelle place des objets quand les rangs du tableau changent, et objets dont la ligne ou la colonne disparaît. */
export function followCells(table: BoardObject, settled: SettledTable, units: readonly AreaUnit[], entering: ReadonlySet<AreaUnit> = new Set()) {
  const after = settledTable(table, settled);
  const old = layoutOf(table), next = layoutOf(after);
  const places = new Map<string, Point>();
  const removed: AreaUnit[] = [];
  const seats = cellSeats(table, units);
  const gone = { rows: Infinity, columns: Infinity };
  for (const { row, column } of seats) {
    if (rankAfter(settled.order, 'rows', row) < 0) gone.rows = Math.min(gone.rows, old.ys[row]);
    if (rankAfter(settled.order, 'columns', column) < 0) gone.columns = Math.min(gone.columns, old.xs[column]);
  }
  for (const { unit, row, column } of seats) {
    const toRow = rankAfter(settled.order, 'rows', row), toColumn = rankAfter(settled.order, 'columns', column);
    const center = centerOf(unit.box!), local = tablePoint(table, center);
    const { w, h } = extent(table, unit.box!);
    if (toRow < 0 || toColumn < 0) removed.push(unit);
    const was = cellAround(old.all, row, column), is = toRow < 0 || toColumn < 0 ? undefined : cellAround(next.all, toRow, toColumn);
    const along = (axis: 'rows' | 'columns', from: number, rank: number, value: number, size: number) => {
      const edges = axis === 'rows' ? old.ys : old.xs, ends = axis === 'rows' ? next.ys : next.xs;
      // Sa ligne partie, un objet gardé se pose sous le tableau ; sa colonne partie, à droite.
      if (rank < 0) return ends[ends.length - 1] + besideTable + value - gone[axis];
      const moved = value + ends[rank] - edges[from];
      if (!was || !is) return moved;
      const start = axis === 'rows' ? 'row' : 'column';
      const low = ends[is[start]], high = ends[is[start] + is[axis]];
      if (!entering.has(unit) && high - low >= edges[was[start] + was[axis]] - edges[was[start]] - 0.5) return moved;
      // Trop grand pour la cellule, il garde au moins son centre dedans.
      const margin = size + cellObjectMargin * 2 <= high - low + 0.5 ? size / 2 + cellObjectMargin : 1;
      return Math.min(Math.max(moved, low + margin), high - margin);
    };
    const target = {
      x: after.x + along('columns', column, toColumn, local.x - table.x, w),
      y: after.y + along('rows', row, toRow, local.y - table.y, h),
    };
    const moved = rotateShapePoint(after, target);
    const dx = moved.x - center.x, dy = moved.y - center.y;
    if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) continue;
    for (const object of unit.objects) places.set(object.id, { x: object.x + dx, y: object.y + dy });
  }
  const masked = seats.some(({ row, column }) => next.hidden.rows.has(rankAfter(settled.order, 'rows', row)) || next.hidden.columns.has(rankAfter(settled.order, 'columns', column)));
  return { places, removed, masked };
}

/** Zone des objets une fois à leur nouvelle place ; un objet verrouillé garde la sienne. */
export const followedParents = (scene: AreaScene, places: ReadonlyMap<string, Point>) => placedMembers(scene, places).parents;

/** Axe des rangs qu’un changement retire, pour le dire à la personne. */
export function removedAxis(order: TableOrder | undefined, rows: number): { axis: TableAxis; count: number } | undefined {
  if (!order) return;
  const lost = (axis: readonly (number | null)[], total: number) => total - axis.filter(from => from !== null).length;
  const count = lost(order.rows, rows);
  return { axis: count > 0 ? 'row' : 'column', count };
}

const drawn = new Set(['pen', 'line', 'connector']);
/** Un trait dessiné par-dessus, ou une forme qui entoure d’autres cellules, n’agrandit rien : c’est une annotation. */
function growsCell(table: BoardObject, { unit, row, column }: Seat) {
  if (unit.members.some(({ type }) => drawn.has(type))) return false;
  if (!unit.members.some(({ type }) => type === 'rect' || type === 'ellipse')) return true;
  const { x, y, w, h } = unit.box!;
  return !layoutOf(table).cells.some(cell => {
    if (cell.row <= row && row < cell.row + cell.rows && cell.column <= column && column < cell.column + cell.columns) return false;
    const middle = rotateShapePoint(table, { x: table.x + cell.x + cell.width / 2, y: table.y + cell.y + cell.height / 2 });
    return middle.x > x && middle.x < x + w && middle.y > y && middle.y < y + h;
  });
}

/** Cellule de chacun de ces objets, sous la forme « tableau:ligne:colonne ». */
export function seatsOf(scene: AreaScene, ids: ReadonlySet<string>): ReadonlyMap<string, { table: string; cell: string }> {
  const seats = new Map<string, { table: string; cell: string }>();
  for (const [id, units] of tableContents(scene)) {
    const table = scene.objects.get(id)!;
    for (const seat of cellSeats(table, units.filter(unit => unit.objects.some(object => ids.has(object.id))))) {
      if (growsCell(table, seat)) for (const object of seat.unit.objects) seats.set(object.id, { table: id, cell: `${id}:${seat.row}:${seat.column}` });
    }
  }
  return seats;
}

/** Objets arrivés dans une cellule, ou agrandis dedans, rangés par tableau : leur cellule s’ajuste alors à eux. */
export function enteringCells(before: AreaScene, after: AreaScene, placed: ReadonlySet<string>, grown: ReadonlySet<string>, still: ReadonlySet<string>) {
  const entering = new Map<string, Set<string>>();
  const seats = seatsOf(after, placed);
  if (!seats.size) return entering;
  const old = seatsOf(before, placed);
  for (const [id, { table, cell }] of seats) {
    if (still.has(table) || !grown.has(id) && old.get(id)?.cell === cell) continue;
    entering.set(table, (entering.get(table) ?? new Set()).add(id));
  }
  return entering;
}
