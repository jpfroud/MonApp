import type { BoardLabelTextFormat } from '../server/board-rich-text.mjs';
import type { TableRows } from '../server/table-text.mjs';
import { tableCapacity } from './table-capacity.ts';
import type { BoardObject } from './model';
import { fullOfWords, roomForWords, cellKey, insertIndex, keepMergedContent, layoutTable, rangesMeet, removeIndex, reorderTableStyle, withFormats, type TableOrder, type TableSizes, type TableStyle } from './table-style.ts';
import type { CellTextStep } from './table-cells/cell-word-formats';
import { t } from './i18n/text.ts';

export type TableAxis = 'row' | 'column';

export interface TableContentChange {
  rows?: TableRows;
  style?: TableStyle;
  order?: TableOrder;
  /** Corrections faites à la main dans des cellules : les mots mis en forme autour gardent leur style. */
  steps?: readonly { row: number; column: number; steps: readonly CellTextStep[] }[];
  /** Cellules dont un collage remplace le texte : les mots mis en forme de l’ancien ne passent pas au nouveau. */
  replaced?: readonly { row: number; column: number }[];
  /** Met en forme des mots d’une cellule ; reçoit la mise en forme actuelle, rend la suivante ou la raison d’un refus. */
  words?: { row: number; column: number; change: (format: BoardLabelTextFormat | null, text: string) => BoardLabelTextFormat | null | string };
  /** Rang ajouté comme copie d’un autre : une colonne garde alors son type. */
  copied?: { axis: TableAxis; source: number; index: number };
  /** Tailles voulues, en unités du canevas. */
  sizes?: TableSizes;
  /** Côté qui ne bouge pas quand le tableau change de taille ; à défaut, le haut et la gauche. */
  hold?: { right?: boolean; bottom?: boolean };
  /** Apparence du texte changée en même temps : les cellules suivent sa nouvelle taille. */
  look?: Partial<Pick<BoardObject, 'fontSize' | 'fontWeight' | 'fontStyle' | 'textColor' | 'textAlign'>>;
  /** Ajuste toutes les lignes et toutes les colonnes à leur contenu. */
  fit?: true;
}

const identity = (length: number) => Array.from({ length }, (_, index) => index);
const content = (table: BoardObject) => layoutTable(table, { x: 0, y: 0, width: table.w, height: table.h });

function reorder(table: BoardObject, axis: TableAxis, order: readonly (number | null)[]): TableContentChange {
  const { rows, style } = content(table);
  const both: TableOrder = axis === 'row' ? { rows: order, columns: identity(rows[0].length) } : { rows: identity(rows.length), columns: order };
  const kept = keepMergedContent(rows, style, both);
  return { order: both, style: reorderTableStyle(kept.style, both),
    rows: both.rows.map(from => both.columns.map(source => from === null || source === null ? '' : kept.rows[from][source])) };
}

const lengthOf = (table: BoardObject, axis: TableAxis) => { const { rows } = content(table); return axis === 'row' ? rows.length : rows[0].length; };

export function tableAxisFull(table: BoardObject, axis: TableAxis, more = 1) {
  return lengthOf(table, axis) + more > (axis === 'row' ? tableCapacity.rows : tableCapacity.columns);
}

export const insertTableLine = (table: BoardObject, axis: TableAxis, index: number) => reorder(table, axis, insertIndex(lengthOf(table, axis), index));

export function removeTableLines(table: BoardObject, axis: TableAxis, index: number, count = 1) {
  return reorder(table, axis, count === 1 ? removeIndex(lengthOf(table, axis), index)
    : identity(lengthOf(table, axis)).filter(position => position < index || position >= index + count));
}

/** Rangs que remplit une plage collée : les rangs masqués restent intacts, elle passe par-dessus. */
export function pastedRanks(table: BoardObject, row: number, column: number, block: TableRows) {
  const { hidden } = content(table);
  const from = (start: number, count: number, masked: ReadonlySet<number>) => {
    const ranks: number[] = [];
    for (let rank = start; ranks.length < count; rank++) if (!masked.has(rank)) ranks.push(rank);
    return ranks;
  };
  return { rows: from(row, block.length, hidden.rows), columns: from(column, block[0].length, hidden.columns) };
}

/**
 * Répartit une plage de tableur à partir d’une cellule, en ajoutant les lignes et les colonnes qui manquent.
 * Renvoie la raison du refus quand la plage ne tient pas.
 */
export function pasteTableRange(table: BoardObject, row: number, column: number, block: TableRows): TableContentChange | string {
  const { rows, style } = content(table);
  const { rows: toRows, columns: toColumns } = pastedRanks(table, row, column, block);
  const height = Math.max(rows.length, toRows[toRows.length - 1] + 1), width = Math.max(rows[0].length, toColumns[toColumns.length - 1] + 1);
  if (height > tableCapacity.rows || width > tableCapacity.columns) return t('La plage ne tient pas : un tableau compte au plus {rows} lignes et {columns} colonnes.', { rows: tableCapacity.rows, columns: tableCapacity.columns });
  if (style.merges.some(merge => toRows.some(line => toColumns.some(rank => rangesMeet(merge, { row: line, column: rank, rows: 1, columns: 1 }))))) {
    return t('La plage recouvre des cellules fusionnées. Défusionnez-les, puis collez de nouveau.');
  }
  const next = Array.from({ length: height }, (_, line) => Array.from({ length: width }, (_, rank) =>
    block[toRows.indexOf(line)]?.[toColumns.indexOf(rank)]?.replace(/\r\n?/gu, '\n') ?? rows[line]?.[rank] ?? ''));
  if (height === rows.length && width === rows[0].length) return { rows: next };
  const extend = (length: number, total: number) => Array.from({ length: total }, (_, index) => index < length ? index : null);
  const order = { rows: extend(rows.length, height), columns: extend(rows[0].length, width) };
  return { rows: next, order, style: reorderTableStyle(style, order) };
}

/** `to` est le trait où la ligne ou la colonne arrive, compté avant le départ. */
export function moveTableLine(table: BoardObject, axis: TableAxis, index: number, to: number): TableContentChange | undefined {
  if (to === index || to === index + 1) return;
  const order = identity(lengthOf(table, axis));
  order.splice(index, 1);
  order.splice(to > index ? to - 1 : to, 0, index);
  return reorder(table, axis, order);
}

/** Copie une ligne juste dessous, ou une colonne juste à droite, avec ses fonds et ses fusions. */
export function duplicateTableLine(table: BoardObject, axis: TableAxis, source: number): TableContentChange | string {
  const { style } = content(table);
  const index = source + 1;
  const change = insertTableLine(table, axis, index);
  const row = axis === 'row';
  const at = (line: number, other: number) => row ? [line, other] as const : [other, line] as const;
  const inside = change.style!.merges.some(merge => row ? merge.row < index && merge.row + merge.rows > index : merge.column < index && merge.column + merge.columns > index);
  const rows = change.rows!.map(cells => [...cells]);
  const fills = new Map(change.style!.fills), formats = new Map(change.style!.formats), words = new Map(change.style!.words);
  for (let other = 0; other < (row ? rows[0].length : rows.length); other++) {
    const [toRow, toColumn] = at(index, other), [fromRow, fromColumn] = at(source, other);
    // Une cellule déjà couverte par une fusion plus haute n’a pas de texte à elle.
    const covered = inside && change.style!.merges.some(merge => merge.row <= toRow && toRow < merge.row + merge.rows && merge.column <= toColumn && toColumn < merge.column + merge.columns);
    if (!covered) rows[toRow][toColumn] = rows[fromRow][fromColumn];
    const fill = change.style!.fills.get(cellKey(fromRow, fromColumn));
    if (fill) fills.set(cellKey(toRow, toColumn), fill);
    const format = change.style!.formats?.get(cellKey(fromRow, fromColumn));
    if (format) formats.set(cellKey(toRow, toColumn), format);
    const word = change.style!.words?.get(cellKey(fromRow, fromColumn));
    if (word && !covered) words.set(cellKey(toRow, toColumn), word);
  }
  // La copie sans ses mots en forme perdrait quelque chose sans le dire.
  if (words.size > (change.style!.words?.size ?? 0) && !roomForWords(change.style!, words)) return fullOfWords();
  const merges = [...change.style!.merges, ...style.merges.flatMap(merge => (row ? merge.row === source && merge.rows === 1 : merge.column === source && merge.columns === 1)
    ? [{ ...merge, ...(row ? { row: index } : { column: index }) }] : [])];
  return { ...change, rows, style: withFormats({ ...change.style!, fills, merges, ...(words.size && { words }) }, formats), copied: { axis, source, index } };
}
