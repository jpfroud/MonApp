import { parseTableText, tableColumnLimit, tableRowLimit, type TableRows } from '../server/table-text.mjs';
import type { BoardObject, Point } from './model';

// Le fond et la fusion des cellules sont rangés dans `points`, que les images plus anciennes relisent sans changement de schéma.
// Fond : x = adresse × 256 + opacité, y = couleur RVB. Fusion : x = adresse, y = −(lignes × 100 + colonnes).
// L’adresse d’une cellule est ligne × 100 + colonne. Une entrée hors de la grille est ignorée.

export interface TableCell { row: number; column: number }
export interface TableRange { row: number; column: number; rows: number; columns: number }
export interface TableStyle { fills: ReadonlyMap<string, string>; merges: readonly TableRange[] }

export const emptyTableStyle: TableStyle = { fills: new Map(), merges: [] };
export const cellKey = (row: number, column: number) => `${row}:${column}`;

function cellOf(address: number): TableCell | undefined {
  const row = Math.floor(address / 100), column = address % 100;
  if (Number.isInteger(address) && row >= 0 && row < tableRowLimit && column < tableColumnLimit) return { row, column };
}

export function readTableStyle(points: readonly Point[] | undefined): TableStyle {
  if (!points?.length) return emptyTableStyle;
  const fills = new Map<string, string>();
  const merges: TableRange[] = [];
  for (const { x, y } of points) {
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0) continue;
    if (y < 0) {
      const cell = cellOf(x);
      const rows = Math.floor(-y / 100), columns = -y % 100;
      if (!cell || rows < 1 || columns < 1 || rows * columns < 2) continue;
      const range = { ...cell, rows, columns };
      if (!merges.some(other => rangesMeet(other, range))) merges.push(range);
    } else if (y <= 0xffffff) {
      const cell = cellOf(Math.floor(x / 256));
      const alpha = x % 256;
      if (!cell || !alpha) continue;
      const hex = (value: number, size: number) => value.toString(16).padStart(size, '0');
      fills.set(cellKey(cell.row, cell.column), `#${hex(y, 6)}${alpha < 255 ? hex(alpha, 2) : ''}`);
    }
  }
  return { fills, merges };
}

export function writeTableStyle({ fills, merges }: TableStyle): Point[] {
  const points: Point[] = merges.map(({ row, column, rows, columns }) => ({ x: row * 100 + column, y: -(rows * 100 + columns) }));
  for (const [key, color] of fills) {
    const match = /^#([0-9a-f]{6})([0-9a-f]{2})?$/iu.exec(color);
    if (!match) continue;
    const [row, column] = key.split(':').map(Number);
    const alpha = match[2] ? parseInt(match[2], 16) : 255;
    if (alpha) points.push({ x: (row * 100 + column) * 256 + alpha, y: parseInt(match[1], 16) });
  }
  return points;
}

export function rangesMeet(first: TableRange, second: TableRange) {
  return first.row < second.row + second.rows && second.row < first.row + first.rows
    && first.column < second.column + second.columns && second.column < first.column + first.columns;
}

/** Rectangle de cellules entre deux cellules, élargi aux fusions qu’il touche et borné à la grille. */
export function tableRange(style: TableStyle, first: TableCell, last: TableCell = first): TableRange {
  let top = Math.min(first.row, last.row), left = Math.min(first.column, last.column);
  let bottom = Math.max(first.row, last.row), right = Math.max(first.column, last.column);
  for (let grown = true; grown;) {
    grown = false;
    for (const merge of style.merges) {
      if (!rangesMeet(merge, { row: top, column: left, rows: bottom - top + 1, columns: right - left + 1 })) continue;
      const next = [Math.min(top, merge.row), Math.min(left, merge.column),
        Math.max(bottom, merge.row + merge.rows - 1), Math.max(right, merge.column + merge.columns - 1)];
      if (next[0] !== top || next[1] !== left || next[2] !== bottom || next[3] !== right) {
        [top, left, bottom, right] = next;
        grown = true;
      }
    }
  }
  return { row: top, column: left, rows: bottom - top + 1, columns: right - left + 1 };
}

export function rangeCells({ row, column, rows, columns }: TableRange): TableCell[] {
  return Array.from({ length: rows * columns }, (_, index) => ({ row: row + Math.floor(index / columns), column: column + index % columns }));
}

/** Couleur commune d’un groupe de cellules ; vide sans fond, nulle si elles diffèrent. */
export function commonFill(style: TableStyle, range: TableRange): string | null {
  const colors = new Set(visibleCells(style, range).map(({ row, column }) => style.fills.get(cellKey(row, column)) ?? ''));
  return colors.size === 1 ? [...colors][0] : null;
}

function visibleCells(style: TableStyle, range: TableRange) {
  return rangeCells(range).filter(({ row, column }) => !style.merges.some(merge => merge.row <= row && row < merge.row + merge.rows
    && merge.column <= column && column < merge.column + merge.columns && (merge.row !== row || merge.column !== column)));
}

export function fillCells(style: TableStyle, range: TableRange, color: string | null): TableStyle {
  const fills = new Map(style.fills);
  for (const { row, column } of rangeCells(range)) {
    if (color) fills.set(cellKey(row, column), color);
    else fills.delete(cellKey(row, column));
  }
  return { ...style, fills };
}

export function mergeCells(style: TableStyle, range: TableRange): TableStyle {
  const kept = style.merges.filter(merge => !rangesMeet(merge, range));
  const first = style.fills.get(cellKey(range.row, range.column)) ?? null;
  return fillCells({ ...style, merges: [...kept, range] }, range, first);
}

export function splitCells(style: TableStyle, range: TableRange): TableStyle {
  return { ...style, merges: style.merges.filter(merge => !rangesMeet(merge, range)) };
}

/** Le texte des cellules fusionnées se rejoint dans la première : rien ne disparaît. */
export function mergedRows(rows: TableRows, range: TableRange): TableRows {
  const text = rangeCells(range).map(({ row, column }) => rows[row]?.[column] ?? '').filter(value => value.trim()).join('\n');
  return rows.map((cells, row) => cells.map((value, column) => {
    if (row < range.row || row >= range.row + range.rows || column < range.column || column >= range.column + range.columns) return value;
    return row === range.row && column === range.column ? text : '';
  }));
}

/** Pour chaque ligne et colonne d’arrivée, son rang d’origine ou null si elle vient d’être ajoutée. */
export interface TableOrder { rows: readonly (number | null)[]; columns: readonly (number | null)[] }

/** Replace les fonds et les fusions après un ajout, un retrait ou un déplacement de lignes ou de colonnes. */
export function reorderTableStyle(style: TableStyle, order: TableOrder): TableStyle {
  const fills = new Map<string, string>();
  order.rows.forEach((from, row) => order.columns.forEach((source, column) => {
    const color = from !== null && source !== null && style.fills.get(cellKey(from, source));
    if (color) fills.set(cellKey(row, column), color);
  }));
  // Un axe reste fusionné tant que ses rangs se suivent ; un rang inséré au milieu entre dans la fusion.
  const span = (axis: readonly (number | null)[], start: number, size: number) => {
    const found = axis.flatMap((from, index) => from !== null && from >= start && from < start + size ? [index] : []);
    if (!found.length) return;
    const [first] = found, last = found[found.length - 1];
    if (axis.slice(first, last + 1).some(from => from !== null && (from < start || from >= start + size))) return;
    return { start: first, size: last - first + 1 };
  };
  const merges = style.merges.flatMap(merge => {
    const rows = span(order.rows, merge.row, merge.rows), columns = span(order.columns, merge.column, merge.columns);
    if (!rows || !columns || rows.size * columns.size < 2) return [];
    return [{ row: rows.start, column: columns.start, rows: rows.size, columns: columns.size }];
  });
  return { fills, merges };
}

/** Déduit l’ordre d’un axe : par identifiant quand il est connu, sinon par le contenu qui n’a pas bougé au début et à la fin. */
export function axisOrder(before: readonly string[], after: readonly string[], identified = false): (number | null)[] {
  if (identified) return after.map(value => { const index = before.indexOf(value); return index < 0 ? null : index; });
  if (before.length === after.length) {
    const moved = after.some((value, index) => value !== before[index]) && new Set(before).size === before.length
      && after.every(value => before.includes(value));
    return after.map((value, index) => moved ? before.indexOf(value) : index);
  }
  let start = 0;
  while (start < Math.min(before.length, after.length) && before[start] === after[start]) start++;
  return after.map((_, index) => {
    if (index < start) return index;
    const fromEnd = after.length - index;
    const source = before.length - fromEnd;
    if (after.length > before.length) return source >= start ? source : null;
    return source;
  });
}

/** Place actuelle d’une cellule repérée dans une version antérieure du tableau ; indéfinie si elle a disparu ou reste ambiguë. */
export function followCell(before: TableRows, after: TableRows, { row, column }: TableCell): TableCell | undefined {
  const sameRows = before.length === after.length, sameColumns = before[0].length === after[0].length;
  if (!sameRows && !sameColumns) return;
  const rowLines = (rows: TableRows) => rows.map(cells => JSON.stringify(cells));
  const columnLines = (rows: TableRows) => rows[0].map((_, index) => JSON.stringify(rows.map(cells => cells[index])));
  if (sameRows && sameColumns) {
    const next = { row: followLine(rowLines(before), rowLines(after), row), column: followLine(columnLines(before), columnLines(after), column) };
    return next.row < 0 || next.column < 0 ? undefined : next;
  }
  const lines = sameColumns ? rowLines : columnLines;
  const next = axisOrder(lines(before), lines(after)).indexOf(sameColumns ? row : column);
  return next < 0 ? undefined : sameColumns ? { row: next, column } : { row, column: next };
}

/** Autant de lignes qu’avant : celle-ci a pu être déplacée ; −1 si une autre a pris sa place. Une ligne en double ne prouve rien. */
function followLine(before: readonly string[], after: readonly string[], index: number) {
  const line = before[index], there = after[index];
  if (line === there) return index;
  const only = (lines: readonly string[], value: string) => lines.includes(value) && lines.indexOf(value) === lines.lastIndexOf(value);
  if (only(before, line) && only(after, line)) return after.indexOf(line);
  return only(before, there) && only(after, there) ? -1 : index;
}

/** Une ligne ou une colonne retirée laisse le texte et le fond d’une fusion à sa première cellule restante. */
export function keepMergedContent(rows: TableRows, style: TableStyle, order: TableOrder): { rows: TableRows; style: TableStyle } {
  const next = rows.map(cells => [...cells]);
  const fills = new Map(style.fills);
  for (const { row, column, rows: height, columns: width } of style.merges) {
    const first = (axis: readonly (number | null)[], start: number, size: number) => axis.find(from => from !== null && from >= start && from < start + size);
    const toRow = first(order.rows, row, height), toColumn = first(order.columns, column, width);
    if (toRow == null || toColumn == null || toRow === row && toColumn === column) continue;
    next[toRow][toColumn] = rows[row][column];
    const fill = style.fills.get(cellKey(row, column));
    if (fill) fills.set(cellKey(toRow, toColumn), fill);
  }
  return { rows: next, style: { ...style, fills } };
}

export function removeIndex(length: number, index: number): (number | null)[] {
  return Array.from({ length }, (_, position) => position).filter(position => position !== index);
}

export function insertIndex(length: number, index: number): (number | null)[] {
  const order: (number | null)[] = Array.from({ length }, (_, position) => position);
  order.splice(index, 0, null);
  return order;
}

export interface TableCellBox extends TableRange { x: number; y: number; width: number; height: number; text: string; fill?: string }
type TableBox = { x: number; y: number; width: number; height: number };

const layouts = new WeakMap<BoardObject, { rows: TableRows; style: TableStyle }>();

/** Cellules visibles d’un tableau et traits à tracer entre elles, communs au canevas et aux exports. */
export function layoutTable(object: BoardObject, box: TableBox) {
  let content = layouts.get(object);
  if (!content) {
    const rows = parseTableText(object.text);
    const style = readTableStyle(object.points);
    const inside = (range: TableRange) => range.row + range.rows <= rows.length && range.column + range.columns <= rows[0].length;
    content = { rows, style: { ...style, merges: style.merges.filter(inside) } };
    layouts.set(object, content);
  }
  const { rows, style } = content;
  const columns = rows[0].length;
  const cellWidth = box.width / columns, cellHeight = box.height / rows.length;
  const padding = Math.min(8, cellHeight * 0.17, cellWidth * 0.1);
  const maxFont = Math.min(object.fontSize ?? 15, cellHeight - padding * 2);
  const grid = { row: 0, column: 0, rows: rows.length, columns };
  const cells: TableCellBox[] = visibleCells(style, grid).map(({ row, column }) => {
    const range = style.merges.find(merge => merge.row === row && merge.column === column) ?? { row, column, rows: 1, columns: 1 };
    return { ...range, x: box.x + cellWidth * column, y: box.y + cellHeight * row, width: cellWidth * range.columns, height: cellHeight * range.rows,
      text: rows[row][column], fill: style.fills.get(cellKey(row, column)) };
  });
  const lines: [Point, Point][] = [];
  if (style.merges.length) for (const { x, y, width, height, row, column } of cells) {
    if (column) lines.push([{ x, y }, { x, y: y + height }]);
    if (row) lines.push([{ x, y }, { x: x + width, y }]);
  } else {
    for (let column = 1; column < columns; column++) lines.push([{ x: box.x + cellWidth * column, y: box.y }, { x: box.x + cellWidth * column, y: box.y + box.height }]);
    for (let row = 1; row < rows.length; row++) lines.push([{ x: box.x, y: box.y + cellHeight * row }, { x: box.x + box.width, y: box.y + cellHeight * row }]);
  }
  return { rows, style, columns, cellWidth, cellHeight, padding, maxFont, cells, lines,
    inner: (cell: TableBox) => ({ x: cell.x + padding, y: cell.y + padding, width: cell.width - padding * 2, height: cell.height - padding * 2 }) };
}

/** Rang de la cellule suivante ou précédente dans l’ordre de lecture ; indéfini au bout du tableau. */
export function nextCell(cells: readonly TableRange[], from: TableCell, step: 1 | -1): TableCell | undefined {
  const next = cells[cells.findIndex(({ row, column }) => row === from.row && column === from.column) + step];
  return next && { row: next.row, column: next.column };
}

/** Cellule voisine dans une direction, en sautant l’étendue d’une fusion. */
export function neighbourCell(cells: readonly TableRange[], from: TableRange, dx: number, dy: number): TableCell | undefined {
  const row = dy > 0 ? from.row + from.rows : from.row + dy;
  const column = dx > 0 ? from.column + from.columns : from.column + dx;
  const next = cells.find(cell => rangesMeet(cell, { row, column, rows: 1, columns: 1 }));
  return next && { row: next.row, column: next.column };
}
