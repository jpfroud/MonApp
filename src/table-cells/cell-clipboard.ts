import type { BoardObject } from '../model';
import { csvFileByteLimit, readSheetRows, tableCellLimit, type TableRows } from '../table.ts';
import { pasteTableRange, pastedRanks, type TableContentChange } from '../table-structure.ts';
import { layoutTable, rangesMeet, type TableCell } from '../table-style.ts';
import { selectedRanges, type TableCellSelection } from './table-cells-model.ts';
import { t } from '../i18n/text.ts';

const tooLarge = t('La plage à coller est trop grande ou mal formée.');

/** Une plage de tableur donne ses lignes, et une cellule seule son texte ; un simple texte, même sur plusieurs lignes, ne donne rien et reste entier. */
export function pastedRows(text: string, html: string): { rows: TableRows } | { cell: string } | { refused: string } | undefined {
  if (!text.includes('\t') && (!/[\r\n]/u.test(text) || !/<table(?:\s|>)/iu.test(html))) return;
  const block = text.length > csvFileByteLimit ? null : readSheetRows(text.replace(/^\uFEFF/u, ''));
  if (block?.length === 1 && block[0].length === 1) return { cell: block[0][0] };
  return block?.length && block.every(cells => cells.length === block[0].length) ? { rows: block } : { refused: tooLarge };
}

/** Écrit une plage à partir d’une cellule, sauf sur une colonne calculée. */
export function pasteRows(table: BoardObject, { row, column }: TableCell, rows: TableRows, fields?: readonly { formula?: unknown }[] | null): TableContentChange | string {
  if (row + rows.length > 1 && pastedRanks(table, row, column, rows).columns.some(rank => fields?.[rank]?.formula)) {
    return t('La plage recouvre une colonne calculée. Collez-la dans des colonnes à saisir.');
  }
  return pasteTableRange(table, row, column, rows);
}

/** « Coller » au menu : une plage se répartit, un texte remplace celui de la cellule. */
export function pasteInCell(table: BoardObject, cell: TableCell, text: string, html: string, fields?: readonly { formula?: unknown }[] | null): TableContentChange | string {
  const found = pastedRows(text, html);
  if (found && !('cell' in found)) return 'refused' in found ? found.refused : pasteRows(table, cell, found.rows, fields);
  const plain = (found?.cell ?? text).replace(/\r\n?/gu, '\n');
  if (plain.length > tableCellLimit) return t('Une cellule contient {tableCellLimit} caractères au plus.', { tableCellLimit });
  const { row, column } = cell;
  if (row && fields?.[column]?.formula) return t('Cette cellule est dans une colonne calculée. Collez dans une colonne à saisir.');
  // Une cellule fusionnée reçoit un texte simple comme une autre.
  const { rows, style } = layoutTable(table, { x: 0, y: 0, width: table.w, height: table.h });
  return style.merges.some(merge => merge.row === row && merge.column === column)
    ? { rows: rows.map((cells, index) => index === row ? cells.map((value, rank) => rank === column ? plain : value) : cells) }
    : pasteRows(table, cell, [[plain]], fields);
}

/** Un même texte dans toutes les cellules choisies, comme dans un tableur ; une colonne calculée garde le sien. */
export function fillCells(table: BoardObject, selection: Chosen, text: string, fields?: readonly { formula?: unknown }[] | null): TableContentChange | string {
  const plain = text.replace(/\r\n?/gu, '\n');
  if (plain.length > tableCellLimit) return t('Une cellule contient {tableCellLimit} caractères au plus.', { tableCellLimit });
  const { rows, style, cells } = layoutTable(table, { x: 0, y: 0, width: table.w, height: table.h });
  const ranges = selectedRanges(style, selection), next = rows.map(line => [...line]);
  const chosen = cells.filter(cell => ranges.some(range => rangesMeet(range, cell)));
  const open = chosen.filter(({ row, column }) => !row || !fields?.[column]?.formula);
  if (!open.length) return t('Cette cellule est dans une colonne calculée. Collez dans une colonne à saisir.');
  for (const { row, column } of open) next[row][column] = plain;
  return { rows: next };
}

const quoted = (text: string) => /[\t\n\r"]/u.test(text) ? `"${text.replace(/"/gu, '""')}"` : text;

type Chosen = Pick<TableCellSelection, 'anchor' | 'focus' | 'more'>;

/** Cellules choisies ; une cellule seule ou fusionnée rend son texte. Un rang masqué ne part pas sans se voir. */
function pickedCells(table: BoardObject, selection: Chosen): string | TableRows {
  const { rows, style, hidden } = layoutTable(table, { x: 0, y: 0, width: table.w, height: table.h });
  const [{ row, column, rows: height, columns: width }] = selectedRanges(style, selection);
  const picked = rows.slice(row, row + height).filter((_, index) => !hidden.rows.has(row + index))
    .map(cells => cells.slice(column, column + width).filter((_, index) => !hidden.columns.has(column + index)));
  if (style.merges.some(merge => merge.row === row && merge.column === column && merge.rows === height && merge.columns === width)) return rows[row][column];
  return picked.length === 1 && picked[0].length === 1 ? picked[0][0] : picked;
}

/** Texte des cellules choisies, prêt pour un tableur ou un autre tableau. */
export function copiedCells(table: BoardObject, selection: Chosen): string {
  const picked = pickedCells(table, selection);
  return typeof picked === 'string' ? picked : picked.map(cells => cells.map(quoted).join('\t')).join('\n');
}

const escaped = (text: string) => text.replace(/[&<>"]/gu, sign => `&#${sign.charCodeAt(0)};`).replace(/\n/gu, '<br>');
/** La même plage en HTML : sans elle, une seule colonne copiée ne se distinguerait pas d’un texte de plusieurs lignes. */
export function copiedCellsHtml(table: BoardObject, selection: Chosen): string | undefined {
  const picked = pickedCells(table, selection);
  return typeof picked === 'string' ? undefined : `<table><tbody>${picked.map(cells => `<tr>${cells.map(cell => `<td>${escaped(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}
