import { canvasInk, inkOnFill, objectBodyFill, overlaidColor } from './canvas-object-style.ts';
import { parseTableText, tableColumnLimit, tableRowLimit, type TableRows } from '../server/table-text.mjs';
import type { BoardObject, Point } from './model';
import type { BoardLabelTextFormat } from '../server/board-rich-text.mjs';
import { t } from './i18n/text.ts';
import { readTableExtras, writeTableExtras, type TableExtras } from '../server/table-extras.mjs';
import { mergedCellWords, placeStyledWords, readStyledWords, withWrittenLinks, wordsLabel, writeStyledWords, type CellWords, type StyledWords } from './table-cells/table-words.ts';
import { frozenRanks, hiddenRanks, readTableView, reorderTableView, writeTableView, type TableViewStyle } from './table-view.ts';
import { extrasFit, extrasOf, readDynamicStyle, reorderDynamicStyle, writeDynamicStyle, uncheckedMark, type DynamicStyle } from './dynamic-table/dynamic-table-style.ts';
import { shownDate } from './dynamic-table/shown-date.ts';
import { cellLook, patchCellFormat, readFormatPoint, writeFormatPoints, type CellFormat, type CellFormatPatch, type CellFormats, type CellLook, type TableText } from './table-cell-format.ts';

// Le fond et la fusion des cellules sont rangés dans `points`, que les images plus anciennes relisent sans changement de schéma.
// Fond : x = adresse × 256 + opacité, y = couleur RVB. Fusion : x = adresse, y = −(lignes × 100 + colonnes).
// L’adresse d’une cellule est ligne × 100 + colonne, plus 30000 pour un fond à partir de la ligne 90, dont l’adresse serait sinon celle d’une taille. Une entrée hors de la grille est ignorée.
// Taille : x = (9000 + colonne) × 256 + 1 ou (9100 + ligne) × 256 + 1, y = largeur ou hauteur. Adresse 9200 : taille automatique arrêtée.
// Mise en forme du texte d’une cellule : voir table-cell-format.ts. Rangs figés ou masqués : voir table-view.ts.
// Tableau dynamique : voir dynamic-table/dynamic-table-style.ts.
// Ces tailles sont des proportions du cadre : agrandir le tableau entier agrandit chaque ligne et chaque colonne.

/** Ce que la cellule montre, sans toucher à ce qu’elle contient : une case vide se voit, une date se lit dans la langue de la personne. */
const shownText = (text: string, kind?: string) => kind === 'date' ? shownDate(text) : text || (kind === 'check' ? uncheckedMark : '');

export interface TableCell { row: number; column: number }
export interface TableRange { row: number; column: number; rows: number; columns: number }
export interface TableSizes { columns: readonly number[]; rows: readonly number[] }
export interface TableStyle extends TableViewStyle {
  fills: ReadonlyMap<string, string>;
  merges: readonly TableRange[];
  /** Texte mis en forme cellule par cellule ; absent quand toutes suivent le tableau. */
  formats?: CellFormats;
  /** Absent quand toutes les lignes et toutes les colonnes sont égales. */
  sizes?: { columns: readonly (number | undefined)[]; rows: readonly (number | undefined)[] };
  /** Vrai quand la taille ne suit plus le contenu. */
  fixed?: true;
  /** Nom, types des colonnes et vues d’un tableau dynamique ; absent d’un tableau simple. */
  dynamic?: DynamicStyle;
  /** Mots mis en forme dans des cellules. */
  words?: StyledWords;
  /** Bloc écrit par une version plus récente (server/table-extras.mjs) : gardé sans être lu. */
  later?: readonly Point[];
}

const columnAddress = 9000, rowAddress = 9100, fixedAddress = 9200, lowFillAddress = 30_000;
const fillAddress = (row: number, column: number) => row * 100 + column + (row >= 90 ? lowFillAddress : 0);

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
  const formats = new Map<string, CellFormat>();
  const columns: (number | undefined)[] = [], heights: (number | undefined)[] = [];
  let fixed = false;
  for (const { x, y } of points) {
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0) continue;
    if (y < 0) {
      const cell = cellOf(x);
      const rows = Math.floor(-y / 100), columns = -y % 100;
      if (!cell || rows < 1 || columns < 1 || rows * columns < 2) continue;
      const range = { ...cell, rows, columns };
      if (!merges.some(other => rangesMeet(other, range))) merges.push(range);
    } else if (y <= 0xffffff && !readFormatPoint({ x, y }, formats)) {
      const place = Math.floor(x / 256), low = place >= lowFillAddress;
      const found = cellOf(low ? place - lowFillAddress : place), cell = found && found.row >= 90 === low ? found : undefined;
      const alpha = x % 256;
      if (alpha === 1) {
        const address = Math.floor(x / 256);
        if (address === fixedAddress) fixed = true;
        else if (y && address >= columnAddress && address < columnAddress + tableColumnLimit) columns[address - columnAddress] = y;
        else if (y && address >= rowAddress && address < rowAddress + tableRowLimit) heights[address - rowAddress] = y;
      }
      if (!cell || !alpha) continue;
      const hex = (value: number, size: number) => value.toString(16).padStart(size, '0');
      fills.set(cellKey(cell.row, cell.column), `#${hex(y, 6)}${alpha < 255 ? hex(alpha, 2) : ''}`);
    }
  }
  const dynamic = readDynamicStyle(points);
  const { extras, newer: later } = readTableExtras(points), words = readStyledWords(extras?.w);
  return { fills, merges, ...(later && { later }), ...(words && { words }), ...(dynamic && { dynamic }), ...(formats.size && { formats }), ...((columns.length || heights.length) && { sizes: { columns, rows: heights } }), ...(fixed && { fixed }), ...readTableView(points) };
}

export const fullOfWords = () => t('Ce tableau n’a plus de place pour des mots mis en forme. Retirez-en avant d’en ajouter.');
/** Vrai si ces mots tiennent, quoi qu’on tape ou déplace ensuite, ou s’ils prennent moins de place que ceux du style. */
export function roomForWords({ dynamic, words: before }: TableStyle, words: StyledWords | undefined) {
  const settings = dynamic ? extrasOf(dynamic) : {};
  return extrasFit({ ...settings, w: writeStyledWords(words) }, { ...settings, w: writeStyledWords(before) });
}

/** Rien ne se retire en silence : un tableau importé déjà trop plein refuse l’écriture, avec la raison. */
function extrasBlock(settings: TableExtras) {
  try { return writeTableExtras(settings); }
  catch (cause) { throw cause instanceof RangeError ? new Error(fullOfWords()) : cause; }
}

export function writeTableStyle({ fills, merges, formats, sizes, fixed, frozen, hidden, dynamic, words, later }: TableStyle): Point[] {
  const points: Point[] = merges.map(({ row, column, rows, columns }) => ({ x: row * 100 + column, y: -(rows * 100 + columns) }));
  for (const [list, first] of [[sizes?.columns, columnAddress], [sizes?.rows, rowAddress]] as const) {
    list?.forEach((size, index) => { if (size) points.push({ x: (first + index) * 256 + 1, y: Math.max(1, Math.round(size)) }); });
  }
  if (fixed) points.push({ x: fixedAddress * 256 + 1, y: 0 });
  points.push(...writeTableView({ frozen, hidden }), ...writeDynamicStyle(dynamic));
  for (const [key, color] of fills) {
    const match = /^#([0-9a-f]{6})([0-9a-f]{2})?$/iu.exec(color);
    if (!match) continue;
    const [row, column] = key.split(':').map(Number);
    const alpha = match[2] ? parseInt(match[2], 16) : 255;
    if (alpha) points.push({ x: fillAddress(row, column) * 256 + alpha, y: parseInt(match[1], 16) });
  }
  return [...points, ...writeFormatPoints(formats), ...later ?? extrasBlock({ ...(dynamic && extrasOf(dynamic)), w: writeStyledWords(words) })];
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

/** Le même style avec ces mises en forme ; vide, le champ disparaît. */
export function withFormats({ formats: _, ...style }: TableStyle, formats: CellFormats): TableStyle {
  return { ...style, ...(formats.size && { formats }) };
}

/** Met en forme les cellules choisies ; `patch` peut dépendre de l’aspect de chacune. */
export function formatCells(table: TableText, style: TableStyle, ranges: readonly TableRange[], patch: CellFormatPatch | ((look: CellLook) => CellFormatPatch)): TableStyle {
  const formats = new Map(style.formats);
  for (const range of ranges) for (const { row, column } of rangeCells(range)) {
    const key = cellKey(row, column);
    const merge = style.merges.find(merge => rangesMeet(merge, { row, column, rows: 1, columns: 1 }));
    const shown = merge ? style.formats?.get(cellKey(merge.row, merge.column)) : formats.get(key);
    const next = patchCellFormat(table, row, formats.get(key), typeof patch === 'function' ? patch(cellLook(table, merge?.row ?? row, shown)) : patch);
    if (next) formats.set(key, next);
    else formats.delete(key);
  }
  return withFormats(style, formats);
}

/** Aspect du texte de chaque cellule visible de ces rectangles. */
export function cellLooks(table: TableText, style: TableStyle, ranges: readonly TableRange[]): CellLook[] {
  return ranges.flatMap(range => visibleCells(style, range).map(({ row, column }) => cellLook(table, row, style.formats?.get(cellKey(row, column)))));
}

export function mergeCells(style: TableStyle, range: TableRange): TableStyle {
  const kept = style.merges.filter(merge => !rangesMeet(merge, range));
  const key = cellKey(range.row, range.column);
  const formats = new Map(style.formats), format = formats.get(key);
  for (const { row, column } of rangeCells(range)) {
    if (format) formats.set(cellKey(row, column), format);
    else formats.delete(cellKey(row, column));
  }
  return withFormats(fillCells({ ...style, merges: [...kept, range] }, range, style.fills.get(key) ?? null), formats);
}

export function splitCells(style: TableStyle, range: TableRange): TableStyle {
  return { ...style, merges: style.merges.filter(merge => !rangesMeet(merge, range)) };
}

/** Fusionne ces cellules avec leur texte et leurs mots mis en forme ; rend la raison d’un refus. */
export function mergedTable(style: TableStyle, rows: TableRows, range: TableRange): { rows: TableRows; style: TableStyle } | string {
  const words = mergedCellWords(style.words, rangeCells(range).map(({ row, column }) => ({ place: cellKey(row, column), text: rows[row]?.[column] ?? '' })));
  if (words === null) return t('Ces cellules ont trop de mots mis en forme pour n’en faire qu’une.');
  if (words !== style.words && !roomForWords(style, words)) return fullOfWords();
  const { words: _, ...merged } = mergeCells(style, range);
  return { rows: mergedRows(rows, range), style: { ...merged, ...(words && { words }) } };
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
  function follow<T>(values: ReadonlyMap<string, T> | undefined) {
    const next = new Map<string, T>();
    if (values?.size) order.rows.forEach((from, row) => order.columns.forEach((source, column) => {
      const value = from !== null && source !== null ? values.get(cellKey(from, source)) : undefined;
      if (value !== undefined) next.set(cellKey(row, column), value);
    }));
    return next;
  }
  const fills = follow(style.fills), formats = follow(style.formats), words = follow(style.words);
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
  const dynamic = reorderDynamicStyle(style.dynamic, order.columns);
  // Rangés par colonne, ils s’appliqueraient à une autre : ils ne restent que si chacune garde son rang.
  const settled = order.columns.every((from, index) => from === index || from === null && order.columns.slice(index).every(next => next === null));
  return { fills, merges, ...(settled && style.later && { later: style.later }), ...(words.size && { words }), ...(dynamic && { dynamic }), ...(formats.size && { formats }), ...(style.sizes && { sizes: { columns: followSizes(style.sizes.columns, order.columns), rows: followSizes(style.sizes.rows, order.rows) } }),
    ...(style.fixed && { fixed: true }), ...reorderTableView(style, order) };
}

/** Une taille suit sa ligne ou sa colonne ; celle qui arrive prend la taille de la précédente, ou de la suivante en tête. */
export function followSizes<T extends number | undefined>(sizes: readonly T[], order: readonly (number | null)[]): T[] {
  return order.map((from, index) => {
    for (let near = index; near >= 0; near--) if (order[near] !== null) return sizes[order[near]!];
    return sizes[order.find(value => value !== null) ?? 0];
  });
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
  const fills = new Map(style.fills), formats = new Map(style.formats), words = new Map(style.words);
  for (const { row, column, rows: height, columns: width } of style.merges) {
    const first = (axis: readonly (number | null)[], start: number, size: number) => axis.find(from => from !== null && from >= start && from < start + size);
    const toRow = first(order.rows, row, height), toColumn = first(order.columns, column, width);
    if (toRow == null || toColumn == null || toRow === row && toColumn === column) continue;
    next[toRow][toColumn] = rows[row][column];
    const fill = style.fills.get(cellKey(row, column));
    if (fill) fills.set(cellKey(toRow, toColumn), fill);
    const format = style.formats?.get(cellKey(row, column));
    if (format) formats.set(cellKey(toRow, toColumn), format);
    else formats.delete(cellKey(toRow, toColumn));
    const word = style.words?.get(cellKey(row, column));
    if (word) words.set(cellKey(toRow, toColumn), word);
  }
  return { rows: next, style: withFormats({ ...style, fills, ...(words.size && { words }) }, formats) };
}

export function removeIndex(length: number, index: number): (number | null)[] {
  return Array.from({ length }, (_, position) => position).filter(position => position !== index);
}

export function insertIndex(length: number, index: number): (number | null)[] {
  const order: (number | null)[] = Array.from({ length }, (_, position) => position);
  order.splice(index, 0, null);
  return order;
}

export interface TableCellBox extends TableRange { x: number; y: number; width: number; height: number; text: string; /** Texte à peindre : une case vide se voit. */ shown: string; /** Mots mis en forme et adresses écrites. */ words?: BoardLabelTextFormat; fill?: string; /** Couleur pleine sous le texte. */ paper: string; font: number; look: CellLook; padding: number }
export const tableCellPadding = 8;
type TableBox = { x: number; y: number; width: number; height: number };

/** Taille de chaque rang d’un axe, en proportion du cadre ; un rang sans taille connue prend la moyenne des autres. Un rang masqué garde la sienne, hors du cadre. */
function shares(sizes: readonly (number | undefined)[] | undefined, count: number, total: number, hidden: ReadonlySet<number>): number[] {
  const known = Array.from({ length: count }, (_, index) => sizes?.[index]);
  const given = known.filter(size => size !== undefined);
  if (!given.length) return known.map(() => total / (count - hidden.size));
  const mean = given.reduce((sum, size) => sum + size, 0) / given.length;
  const sum = known.reduce<number>((all, size, index) => hidden.has(index) ? all : all + (size ?? mean), 0);
  return known.map(size => total * (size ?? mean) / sum);
}

/** Position de chaque trait d’un axe ; des rangs égaux gardent le calcul d’origine, au dixième de pixel près. */
function edges(sizes: readonly number[], start: number, total: number, equal: boolean, hidden: ReadonlySet<number>) {
  if (equal && !hidden.size) return Array.from({ length: sizes.length + 1 }, (_, index) => start + total / sizes.length * index);
  const found = [start];
  sizes.forEach((size, index) => found.push(found[found.length - 1] + (hidden.has(index) ? 0 : size)));
  return found;
}

const layouts = new WeakMap<BoardObject, { rows: TableRows; style: TableStyle; placed: Map<string, ReturnType<typeof placeTable>> }>();

/** Cellules visibles d’un tableau et traits à tracer entre elles, communs au canevas et aux exports. */
export function layoutTable(object: BoardObject, box: TableBox, surface = '#ffffff') {
  let content = layouts.get(object);
  if (!content) {
    const rows = parseTableText(object.text);
    const style = readTableStyle(object.points);
    const inside = (range: TableRange) => range.row + range.rows <= rows.length && range.column + range.columns <= rows[0].length;
    const { words: noted, ...plain } = style, words = placeStyledWords(rows, noted);
    content = { rows, style: { ...plain, ...(words && { words }), merges: style.merges.filter(inside) }, placed: new Map() };
    layouts.set(object, content);
  }
  // Un grand tableau a 2 600 cellules, demandées plusieurs fois par image et à chaque mouvement du pointeur.
  const key = `${box.x} ${box.y} ${box.width} ${box.height} ${surface}`;
  let layout = content.placed.get(key);
  if (!layout) {
    if (content.placed.size >= 4) content.placed.clear();
    content.placed.set(key, layout = placeTable(object, content.rows, content.style, box, surface));
  }
  return layout;
}

/** Couleur du choix écrit dans la cellule ; un fond posé à la main l’emporte. */
function optionFill({ dynamic }: TableStyle, row: number, column: number, text: string) {
  const options = row ? dynamic?.columns[column]?.options : undefined, name = options && text.trim().normalize('NFC');
  return options?.find(option => option.name === name)?.color || undefined;
}

function placeTable(object: BoardObject, rows: TableRows, style: TableStyle, box: TableBox, surface: string) {
  const columns = rows[0].length;
  const hidden = { rows: hiddenRanks(style.hidden?.rows, rows.length), columns: hiddenRanks(style.hidden?.columns, columns) };
  const frozen = { rows: frozenRanks(style.frozen?.rows, rows.length, style.merges.map(({ row, rows }) => ({ start: row, size: rows }))),
    columns: frozenRanks(style.frozen?.columns, columns, style.merges.map(({ column, columns }) => ({ start: column, size: columns }))) };
  const widths = shares(style.sizes?.columns, columns, box.width, hidden.columns), heights = shares(style.sizes?.rows, rows.length, box.height, hidden.rows);
  const xs = edges(widths, box.x, box.width, !style.sizes?.columns.length, hidden.columns), ys = edges(heights, box.y, box.height, !style.sizes?.rows.length, hidden.rows);
  const paddingOf = (row: number, column: number) => Math.min(tableCellPadding, heights[row] * 0.17, widths[column] * 0.1);
  const grid = { row: 0, column: 0, rows: rows.length, columns };
  const body = overlaidColor(objectBodyFill(object), surface) ?? '#ffffff';
  // `all` compte aussi les cellules masquées : on peut encore y écrire, sans les voir.
  const all: TableCellBox[] = visibleCells(style, grid).map(({ row, column }) => {
    const range = style.merges.find(merge => merge.row === row && merge.column === column) ?? { row, column, rows: 1, columns: 1 };
    const padding = paddingOf(row, column);
    const written = cellLook(object, row, style.formats?.get(cellKey(row, column)));
    const fill = style.fills.get(cellKey(row, column)) ?? optionFill(style, row, column, rows[row][column]);
    const paper = fill && overlaidColor(fill, body) || body;
    const ink = written.color ?? inkOnFill(paper);
    const look = ink === canvasInk ? written : { ...written, color: ink };
    const words = rows[row][column] ? wordsLabel(rows[row][column], style.words?.get(cellKey(row, column))) : undefined;
    return { ...range, ...(words && { words: withWrittenLinks(rows[row][column], words) }), x: xs[column], y: ys[row], width: xs[column + range.columns] - xs[column], height: ys[row + range.rows] - ys[row],
      text: rows[row][column], shown: shownText(rows[row][column], row ? style.dynamic?.columns[column]?.kind : undefined), fill, paper, padding, look, font: Math.min(look.size, heights[row] - padding * 2) };
  });
  const cells = hidden.rows.size || hidden.columns.size ? all.filter(({ row, column, rows, columns }) => ys[row + rows] > ys[row] && xs[column + columns] > xs[column]) : all;
  const maxFont = Math.max(...cells.map(({ font }) => font));
  const lines: [Point, Point][] = [];
  if (style.merges.length) for (const { x, y, width, height, row, column } of cells) {
    if (column && x > box.x) lines.push([{ x, y }, { x, y: y + height }]);
    if (row && y > box.y) lines.push([{ x, y }, { x: x + width, y }]);
  } else {
    for (let column = 1; column < columns; column++) if (!hidden.columns.has(column) && xs[column] > box.x) lines.push([{ x: xs[column], y: box.y }, { x: xs[column], y: box.y + box.height }]);
    for (let row = 1; row < rows.length; row++) if (!hidden.rows.has(row) && ys[row] > box.y) lines.push([{ x: box.x, y: ys[row] }, { x: box.x + box.width, y: ys[row] }]);
  }
  return { rows, style, columns, widths, heights, xs, ys, maxFont, cells, all, lines, hidden, frozen,
    inner: ({ x, y, width, height, padding }: TableCellBox) => ({ x: x + padding, y: y + padding, width: width - padding * 2, height: height - padding * 2 }) };
}

/** Rang de la cellule suivante ou précédente dans l’ordre de lecture ; indéfini au bout du tableau. */
export function nextCell(cells: readonly TableRange[], from: TableCell, step: 1 | -1): TableCell | undefined {
  const next = cells[cells.findIndex(({ row, column }) => row === from.row && column === from.column) + step];
  return next && { row: next.row, column: next.column };
}

/** Cellule voisine dans une direction, en sautant l’étendue d’une fusion. */
export function neighbourCell(cells: readonly TableRange[], from: TableRange, dx: number, dy: number): TableCell | undefined {
  let row = dy > 0 ? from.row + from.rows : from.row + dy;
  let column = dx > 0 ? from.column + from.columns : from.column + dx;
  // Un rang masqué n’a pas de cellule : la flèche passe par-dessus.
  for (; row >= 0 && row < tableRowLimit && column >= 0 && column < tableColumnLimit; row += dy, column += dx) {
    const next = cells.find(cell => rangesMeet(cell, { row, column, rows: 1, columns: 1 }));
    if (next) return { row: next.row, column: next.column };
    if (!dx && !dy) return;
  }
}

/** Mots mis en forme des cellules qu’un collage remplace : ceux qu’il apporte, ou aucun. L’adresse de l’ancien texte ne passe pas sous le nouveau. */
export function replaceWords(style: TableStyle, cells: readonly { row: number; column: number; text: string; before: string; words?: CellWords }[]): TableStyle | string {
  const next = new Map(style.words);
  for (const { row, column, text, before, words } of cells) {
    if (words) next.set(cellKey(row, column), words);
    else if (text !== before) next.delete(cellKey(row, column));
  }
  const words = next.size ? next : undefined, { words: _, ...plain } = style;
  return roomForWords(style, words) ? { ...plain, ...(words && { words }) } : fullOfWords();
}
