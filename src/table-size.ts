import { createTextMeasure } from './text-measure.ts';
import { rotateShapePoint } from '../server/shape-rotation.mjs';
import type { BoardObject, Point } from './model';
import { plainCanvasLines } from './plain-text-lines.ts';
import type { TableContentChange } from './table-structure';
import { t } from './i18n/text.ts';
import { followStyledWords, setCellWords, wordsLabel } from './table-cells/table-words.ts';
import { cellFont, cellLook, formatMetrics } from './table-cell-format.ts';
import { fullOfWords, roomForWords, cellKey, followSizes, layoutTable, tableCellPadding, writeTableStyle, type TableRange, type TableSizes, type TableStyle } from './table-style.ts';
import { hiddenRanks } from './table-view.ts';
import { serializeTableText, type TableRows } from '../server/table-text.mjs';

export type TableMeasure = (font: string, text: string) => number;
export type TableBounds = { x: number; y: number; w: number; h: number };
export type SettledTable = Pick<TableContentChange, 'rows' | 'order' | 'copied' | 'style' | 'look'> & { box?: Partial<TableBounds> };

export const smallestColumn = 24, smallestRow = 20;
/** Taille d’une ligne et d’une colonne neuves : le contenu retiré y ramène, jamais en dessous des voisines. */
export const usualColumn = 150, usualRow = 80;
// Une adresse web entière ferait une colonne démesurée : au-delà, le mot se coupe.
const widestWord = 480;
const same = (first: number, second: number, slack = 0.01) => Math.abs(first - second) <= slack;

const textMeasure = createTextMeasure();
const measureOnCanvas: TableMeasure = (font, text) => {
  const context = textMeasure();
  if (!context) return Array.from(text).length * 9;
  if (context.font !== font) context.font = font;
  return context.measureText(text.replaceAll('\t', '    ')).width;
};

/** Taille réelle de chaque colonne et de chaque ligne, en unités du canevas. */
export function tableSizes(table: BoardObject): TableSizes {
  const { widths, heights } = layoutTable(table, { x: 0, y: 0, width: table.w, height: table.h });
  return { columns: widths, rows: heights };
}

const hiddenAxes = (rows: TableRows, { hidden }: TableStyle) =>
  ({ rows: hiddenRanks(hidden?.rows, rows.length), columns: hiddenRanks(hidden?.columns, rows[0].length) });
const sameRanks = (first: ReadonlySet<number>, second: ReadonlySet<number>) => first.size === second.size && [...first].every(rank => second.has(rank));

/** Ce que demande le contenu : le mot le plus long d’une colonne, la cellule la plus haute d’une ligne. */
function needs(table: BoardObject, rows: TableRows, style: TableStyle, measure: TableMeasure) {
  const hidden = hiddenAxes(rows, style);
  const textOf = (row: number, column: number) => {
    const plain = cellLook(table, row, style.formats?.get(cellKey(row, column))), runs = style.words?.get(cellKey(row, column))?.runs;
    // Un mot en gras ou en code prend plus de place : toute la cellule se mesure comme lui, et aucune ligne ne se cache.
    const look = { ...plain, ...(runs?.some(({ bold }) => bold) && { weight: 700 }), ...(runs?.some(({ family }) => family === 'mono') && { family: 'mono' as const }) };
    return { font: cellFont(look), leading: look.size * 1.35 };
  };
  const mergeOf = (row: number, column: number) => style.merges.find(merge => merge.row <= row && row < merge.row + merge.rows
    && merge.column <= column && column < merge.column + merge.columns);
  const sum = (sizes: readonly number[], start: number, count: number, masked: ReadonlySet<number>) =>
    sizes.slice(start, start + count).reduce((all, value, index) => masked.has(start + index) ? all : all + value, 0);
  // Une fusion compte pour son dernier rang affiché, une fois la place des autres déduite.
  const last = (start: number, count: number, masked: ReadonlySet<number>) => {
    let end = start + count - 1;
    while (end > start && masked.has(end)) end--;
    return end;
  };
  function largest(axis: 'row' | 'column', index: number, sizes: readonly number[], ask: (cell: TableRange) => number) {
    let most = 0;
    for (let other = 0; other < (axis === 'row' ? rows[0].length : rows.length); other++) {
      const [row, column] = axis === 'row' ? [index, other] : [other, index];
      const cell = mergeOf(row, column) ?? { row, column, rows: 1, columns: 1 };
      if (!rows[cell.row][cell.column] || (axis === 'row' ? cell.column !== column || last(cell.row, cell.rows, hidden.rows) !== row
        : cell.row !== row || last(cell.column, cell.columns, hidden.columns) !== column)) continue;
      most = Math.max(most, ask(cell) - (axis === 'row' ? sum(sizes, cell.row, row - cell.row, hidden.rows) : sum(sizes, cell.column, column - cell.column, hidden.columns)));
    }
    return most;
  }
  return {
    column: (index: number, sizes: TableSizes) => Math.max(smallestColumn, Math.ceil(largest('column', index, sizes.columns, ({ row, column }) =>
      Math.min(widestWord, Math.max(...rows[row][column].split(/\s+/u).map(word => measure(textOf(row, column).font, word)))) + tableCellPadding * 2 + 1))),
    row: (index: number, sizes: TableSizes) => Math.max(smallestRow, Math.ceil(largest('row', index, sizes.rows, cell => {
      const width = sum(sizes.columns, cell.column, cell.columns, cell.columns > 1 ? hidden.columns : new Set());
      const inner = width - 2 * Math.min(tableCellPadding, sizes.columns[cell.column] * 0.1);
      const { font, leading } = textOf(cell.row, cell.column);
      return plainCanvasLines(rows[cell.row][cell.column], { width: inner, height: 1e6 }, leading, text => measure(font, text)).length * leading + tableCellPadding * 2;
    }))),
  };
}

/** Nouveau cadre d’un tableau dont le côté opposé au geste ne bouge pas, même tourné. */
export function heldBox(table: BoardObject, w: number, h: number, hold: { right?: boolean; bottom?: boolean } = {}): TableBounds {
  const fixed = rotateShapePoint(table, { x: table.x + (hold.right ? table.w : 0), y: table.y + (hold.bottom ? table.h : 0) });
  const place = { x: hold.right ? table.x + table.w - w : table.x, y: hold.bottom ? table.y + table.h - h : table.y };
  const moved = rotateShapePoint({ ...table, ...place, w, h }, { x: place.x + (hold.right ? w : 0), y: place.y + (hold.bottom ? h : 0) });
  return { x: place.x + fixed.x - moved.x, y: place.y + fixed.y - moved.y, w, h };
}

/**
 * Donne à un changement de contenu ses tailles et son cadre : une ligne ajoutée agrandit le tableau, un texte plus long
 * agrandit sa cellule. Seuls les rangs touchés changent : un tableau ancien garde son aspect partout ailleurs.
 */
export function settleTable(table: BoardObject, asked: TableContentChange, measure: TableMeasure = measureOnCanvas): SettledTable {
  const before = layoutTable(table, { x: 0, y: 0, width: table.w, height: table.h });
  return settle(table, withWords(asked, before), before, measure);
}

/** Met en forme des mots d’une cellule ; rend la raison d’un refus. */
export function tableWithWords(table: BoardObject, { row, column, change }: NonNullable<TableContentChange['words']>): TableContentChange | string {
  const { rows, style } = layoutTable(table, { x: 0, y: 0, width: table.w, height: table.h }), place = cellKey(row, column), text = rows[row][column];
  const format = change(wordsLabel(text, style.words?.get(place)) ?? null, text);
  if (typeof format === 'string') return format;
  if (style.later) return t('Rechargez la page : ce tableau a été réglé avec une version plus récente.');
  const { words: _, ...plain } = style, words = setCellWords(style.words, place, text, format);
  if (!roomForWords(style, words)) return fullOfWords();
  return { style: { ...plain, ...(words && { words }) } };
}

/** Les mots mis en forme suivent le texte qu’on corrige autour d’eux. */
function withWords(change: TableContentChange, before: ReturnType<typeof layoutTable>): TableContentChange {
  const style = change.style ?? before.style, { order, rows, steps, copied } = change;
  if (!style.words || !rows || copied) return change;
  const words = followStyledWords(style.words, rows, (row, column) => {
    const from = order ? order.rows[row] : row, source = order ? order.columns[column] : column;
    return from === null || source === null ? undefined : before.rows[from]?.[source];
  }, (row, column) => steps?.find(cell => cell.row === row && cell.column === column)?.steps);
  if (words === style.words) return change;
  const { words: _, ...rest } = style;
  return { ...change, style: { ...rest, ...(words && { words }) } };
}

function settle(table: BoardObject, change: TableContentChange, before: ReturnType<typeof layoutTable>, measure: TableMeasure): SettledTable {
  const rows = change.rows ?? before.rows;
  const style = change.style ?? before.style;
  const { order, sizes: asked } = change;
  const look = change.look, reshaped = look && (['fontSize', 'fontWeight', 'fontStyle'] as const).some(field => look[field] !== undefined);
  const origin = (axis: 'rows' | 'columns', index: number) => order ? order[axis][index] ?? null : index;
  const old: TableSizes = { columns: before.widths, rows: before.heights };
  const start: TableSizes = order ? { columns: followSizes(old.columns, order.columns), rows: followSizes(old.rows, order.rows) } : old;
  const hidden = hiddenAxes(rows, style);
  const columns = [...asked?.columns ?? start.columns], heights = [...asked?.rows ?? start.rows];

  if (!style.fixed) {
    const movedColumns = columns.some((size, index) => !same(size, start.columns[index]));
    const rewritten = rows.map((cells, row) => cells.map((text, column) => {
      const from = origin('rows', row), source = origin('columns', column);
      return from === null || source === null ? Boolean(text) : before.rows[from][source] !== text
        || before.style.words?.get(cellKey(from, source)) !== style.words?.get(cellKey(row, column))
        || formatMetrics(before.style.formats?.get(cellKey(from, source))) !== formatMetrics(style.formats?.get(cellKey(row, column)));
    }));
    const now = needs({ ...table, ...look }, rows, style, measure), then = needs(table, before.rows, before.style, measure);
    // Un rang ajusté à son contenu se resserre avec lui ; un rang choisi à la main garde sa taille.
    const fitted = (size: number, need: number, tight: boolean, usual: number, others: readonly number[]) =>
      size < need ? need : tight ? Math.max(need, Math.min(size, usual, ...others)) : size;
    for (const [index, size] of columns.entries()) {
      const resized = !same(size, start.columns[index]);
      if (!change.fit && !reshaped && !resized && !rewritten.some(cells => cells[index])) continue;
      const from = origin('columns', index);
      columns[index] = fitted(size, now.column(index, { columns, rows: heights }), !resized && from !== null && same(old.columns[from], then.column(from, old), 1.5),
        usualColumn, columns.filter((_, other) => other !== index));
    }
    const reflowed = movedColumns || columns.some((size, index) => !same(size, start.columns[index]));
    for (const [index, size] of heights.entries()) {
      const resized = !same(size, start.rows[index]);
      if (!change.fit && !reshaped && !reflowed && !resized && !rewritten[index].some(Boolean)) continue;
      const from = origin('rows', index);
      heights[index] = fitted(size, now.row(index, { columns, rows: heights }), !resized && from !== null && same(old.rows[from], then.row(from, old), 1.5),
        usualRow, heights.filter((_, other) => other !== index));
    }
  }

  const kept = { ...(change.rows && { rows }), ...(order && { order }), ...(change.copied && { copied: change.copied }), ...(look && { look }) };
  if (!order && sameRanks(hidden.rows, before.hidden.rows) && sameRanks(hidden.columns, before.hidden.columns) && columns.every((size, index) => same(size, old.columns[index])) && heights.every((size, index) => same(size, old.rows[index]))) {
    return { ...kept, ...(change.style && { style }) };
  }
  // Un rang masqué garde sa taille pour son retour, mais ne compte plus dans le cadre.
  const edge = (sizes: readonly number[], end: number, masked: ReadonlySet<number>) => sizes.slice(0, end).reduce((sum, size, index) => masked.has(index) ? sum : sum + size, 0);
  // Des rangs tous égaux n’ont rien à retenir : le tableau reste celui d’une version plus ancienne.
  const written = (sizes: readonly number[], masked: ReadonlySet<number>) => sizes.every(size => same(size, sizes[0])) ? []
    : sizes.map((size, index) => masked.has(index) ? Math.max(1, Math.round(size)) : Math.round(edge(sizes, index + 1, masked)) - Math.round(edge(sizes, index, masked)));
  const total = (list: readonly number[], sizes: readonly number[], masked: ReadonlySet<number>) => edge(list.length ? list : sizes, sizes.length, masked);
  const sizes = { columns: written(columns, hidden.columns), rows: written(heights, hidden.rows) };
  const w = total(sizes.columns, columns, hidden.columns), h = total(sizes.rows, heights, hidden.rows);
  const { sizes: _, ...rest } = style;
  const next = { ...rest, ...((sizes.columns.length || sizes.rows.length) && { sizes }) };
  const place = heldBox(table, w, h, change.hold);
  // Seul ce qui change part : quelqu’un d’autre peut déplacer le tableau en même temps.
  const box: Partial<TableBounds> = Object.fromEntries((['x', 'y', 'w', 'h'] as const).filter(key => !same(place[key], table[key])).map(key => [key, place[key]]));
  return { ...kept, ...((change.style || before.style.sizes || next.sizes) && { style: next }),
    ...(Object.keys(box).length > 0 && { box }) };
}

/** Un tableau qui vient de se créer avec son texte : chaque cellule le montre en entier. `room` : place offerte ; trop petite, il garde sa taille. */
export function fittedTable(table: BoardObject, room?: { w: number; h: number }): BoardObject {
  const { box, style } = settleTable(table, { fit: true });
  if (!box || room && ((box.w ?? table.w) > room.w || (box.h ?? table.h) > room.h)) return table;
  const w = box.w ?? table.w, h = box.h ?? table.h;
  return { ...table, x: table.x + (table.w - w) / 2, y: table.y + (table.h - h) / 2, w, h, ...(style && { points: writeTableStyle(style) }) };
}

/** Le tableau tel qu’il sera après un changement, pour le montrer avant de l’écrire. */
export function previewTable(table: BoardObject, settled: SettledTable, points: (style: TableStyle) => Point[]): BoardObject {
  const shown = { ...table, ...settled.look, ...settled.box };
  // Un aperçu ne fait jamais tomber la page : ce qui ne tiendrait pas se refuse à l’écriture, avec la raison.
  try { return { ...shown, ...(settled.rows && { text: serializeTableText(settled.rows) }), ...(settled.style && { points: points(settled.style) }) }; }
  catch { return shown; }
}

/** Un tableau mis à cette taille : chaque rang en garde sa part. */
export function scaledTable(table: BoardObject, { w, h }: Pick<TableBounds, 'w' | 'h'>, hold?: TableContentChange['hold']): TableContentChange {
  const { columns, rows } = tableSizes(table);
  return { sizes: { columns: columns.map(size => size * w / table.w), rows: rows.map(size => size * h / table.h) }, ...(hold && { hold }) };
}

/**
 * Cadre d’un tableau tiré par un coin : chaque rang suit, sans descendre sous ce que demande son texte.
 * Indéfini quand tout tient : le cadre demandé convient alors tel quel, sans toucher aux proportions.
 */
export function squeezedTable(table: BoardObject, { w, h }: Pick<TableBounds, 'w' | 'h'>, hold?: TableContentChange['hold'], measure?: TableMeasure): TableContentChange | undefined {
  const change = scaledTable(table, { w, h }, hold);
  if (layoutTable(table, { x: 0, y: 0, width: table.w, height: table.h }).style.fixed) return;
  const box = settleTable(table, change, measure).box ?? {};
  return (box.w ?? table.w) > w + 1 || (box.h ?? table.h) > h + 1 ? change : undefined;
}

/** Une version plus récente a réglé ce tableau par colonne : les changer de rang ici perdrait ses réglages. */
export const losesLater = (table: BoardObject, { style, order }: TableContentChange) => Boolean(order && layoutTable(table, { x: 0, y: 0, width: table.w, height: table.h }).style.later && !style?.later);
