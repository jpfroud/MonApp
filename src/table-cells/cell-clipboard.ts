import type { BoardObject } from '../model';
import { csvFileByteLimit, tableCellLimit, type TableRows } from '../table.ts';
import { readCopiedRows } from './copied-rows.ts';
import { pasteTableRange, pastedRanks, type TableContentChange } from '../table-structure.ts';
import { secretLink } from '../links/link-card.ts';
import { cellKey, layoutTable, replaceWords, type TableCell } from '../table-style.ts';
import { readStyledWords, textHash, writeStyledWords, type StyledWords } from './table-words.ts';
import { selectedRanges, type TableCellSelection } from './table-cells-model.ts';
import { t } from '../i18n/text.ts';

const tooLarge = t('La plage à coller est trop grande ou mal formée.');

/** Une plage de tableur donne ses lignes, et une cellule seule son texte sans le saut de ligne du tableur ; un simple texte ne donne rien et reste entier. */
export function pastedRows(text: string, html: string): { rows: TableRows } | { text: string } | { refused: string } | undefined {
  if (!text.includes('\t') && (!/[\r\n]/u.test(text) || !/<table(?:\s|>)/iu.test(html))) return;
  const block = text.length > csvFileByteLimit ? null : readCopiedRows(text.replace(/^\uFEFF/u, ''));
  if (block?.length === 1 && block[0].length === 1) return { text: block[0][0] };
  if (block?.length && block.every(cells => cells.length === block[0].length)) return { rows: block };
  // Aucun tableur ne copie des lignes inégales : un texte indenté par des tabulations reste un texte.
  return block?.length && !/<table(?:\s|>)/iu.test(html) ? undefined : { refused: tooLarge };
}

/** Écrit une plage à partir d’une cellule, sauf sur une colonne calculée. */
export function pasteRows(table: BoardObject, { row, column }: TableCell, rows: TableRows, fields?: readonly { formula?: unknown }[] | null, words?: PastedWords): TableContentChange | string {
  if (row + rows.length > 1 && pastedRanks(table, row, column, rows).columns.some(rank => fields?.[rank]?.formula)) {
    return t('La plage recouvre une colonne calculée. Collez-la dans des colonnes à saisir.');
  }
  const change = pasteTableRange(table, row, column, rows);
  if (typeof change === 'string' || !change.rows) return change;
  const { style: plain, rows: old } = layoutTable(table, { x: 0, y: 0, width: table.w, height: table.h }), { style = plain } = change;
  const { rows: lines, columns } = pastedRanks(table, row, column, rows);
  const written = { ...change, replaced: rows.flatMap((cells, down) => cells.map((_, right) => ({ row: lines[down], column: columns[right] }))) };
  if (!style.words && !words?.size) return written;
  const replaced = replaceWords(style, rows.flatMap((cells, down) => cells.map((_, right) => {
    const place = { row: lines[down], column: columns[right] }, text = change.rows![place.row][place.column], given = words?.get(cellKey(down, right));
    return { ...place, text, before: old[place.row]?.[place.column] ?? '', ...(given && textHash(text) === given.hash && place.row > 0 && { words: given }) };
  })));
  return typeof replaced === 'string' ? replaced : { ...written, style: replaced };
}

/** Mots mis en forme d’une plage copiée, rangés d’après sa première cellule. */
export type PastedWords = StyledWords;
const wordsMark = 'data-canevif-mots';

/** Ceux que notre copie a joints à son HTML. Un lien qui donne un accès n’entre pas plus par ce chemin que par la barre. */
export function pastedWords(html: string): PastedWords | undefined {
  const found = new RegExp(`${wordsMark}="([^"]{1,60000})"`, 'u').exec(html)?.[1];
  if (!found) return;
  try {
    const words = readStyledWords(JSON.parse(decodeURIComponent(found)));
    return words && new Map([...words].map(([place, { hash, runs }]) => [place, { hash, runs: runs.map(({ link, ...run }) => ({ ...run, ...(link && !secretLink(link) && { link }) })) }]));
  } catch { return; }
}

/** « Coller » au menu : une plage se répartit, un texte remplace celui de la cellule. */
export function pasteInCell(table: BoardObject, cell: TableCell, text: string, html: string, fields?: readonly { formula?: unknown }[] | null): TableContentChange | string {
  const found = pastedRows(text, html);
  if (found && 'refused' in found) return found.refused;
  if (found && 'rows' in found) return pasteRows(table, cell, found.rows, fields, pastedWords(html));
  const plain = (found?.text ?? text).replace(/\r\n?/gu, '\n');
  if (plain.length > tableCellLimit) return t('Une cellule contient {tableCellLimit} caractères au plus.', { tableCellLimit });
  const { row, column } = cell;
  if (row && fields?.[column]?.formula) return t('Cette cellule est dans une colonne calculée. Collez dans une colonne à saisir.');
  // Une cellule fusionnée reçoit un texte simple comme une autre.
  const { rows, style } = layoutTable(table, { x: 0, y: 0, width: table.w, height: table.h });
  if (!style.merges.some(merge => merge.row === row && merge.column === column)) return pasteRows(table, cell, [[plain]], fields);
  const next = { rows: rows.map((cells, index) => index === row ? cells.map((value, rank) => rank === column ? plain : value) : cells) };
  const bare = style.words && replaceWords(style, [{ row, column, text: plain, before: rows[row][column] }]);
  return typeof bare === 'string' ? bare : { ...next, replaced: [cell], ...(bare && { style: bare }) };
}

const quoted = (text: string) => /[\t\n\r"]/u.test(text) ? `"${text.replace(/"/gu, '""')}"` : text;

type Chosen = Pick<TableCellSelection, 'anchor' | 'focus' | 'more'>;

/** Cellules choisies ; une cellule seule ou fusionnée rend son texte. Un rang masqué ne part pas sans se voir. */
function pickedCells(table: BoardObject, selection: Chosen): string | { rows: TableRows; words: PastedWords } {
  const { rows, style, hidden } = layoutTable(table, { x: 0, y: 0, width: table.w, height: table.h });
  const [{ row, column, rows: height, columns: width }] = selectedRanges(style, selection);
  const shown = (from: number, count: number, masked: ReadonlySet<number>) => Array.from({ length: count }, (_, index) => from + index).filter(rank => !masked.has(rank));
  const lines = shown(row, height, hidden.rows).filter(rank => rows[rank]), ranks = shown(column, width, hidden.columns);
  if (style.merges.some(merge => merge.row === row && merge.column === column && merge.rows === height && merge.columns === width)) return rows[row][column];
  if (lines.length === 1 && ranks.length === 1) return rows[lines[0]][ranks[0]];
  return { rows: lines.map(line => ranks.map(rank => rows[line][rank])), words: new Map(lines.flatMap((line, down) => ranks.flatMap((rank, right) => {
    const words = style.words?.get(cellKey(line, rank));
    return words ? [[cellKey(down, right), words] as const] : [];
  }))) };
}

/** Texte des cellules choisies, prêt pour un tableur ou un autre tableau. */
export function copiedCells(table: BoardObject, selection: Chosen): string {
  const picked = pickedCells(table, selection);
  return typeof picked === 'string' ? picked : picked.rows.map(cells => cells.map(quoted).join('\t')).join('\n');
}

const escaped = (text: string) => text.replace(/[&<>"]/gu, sign => `&#${sign.charCodeAt(0)};`).replace(/\n/gu, '<br>');
/** La même plage en HTML : sans elle, une seule colonne copiée ne se distinguerait pas d’un texte de plusieurs lignes. */
export function copiedCellsHtml(table: BoardObject, selection: Chosen): string | undefined {
  const picked = pickedCells(table, selection);
  return typeof picked === 'string' ? undefined : `<table${picked.words.size ? ` ${wordsMark}="${encodeURIComponent(JSON.stringify(writeStyledWords(picked.words)))}"` : ''}><tbody>${picked.rows.map(cells => `<tr>${cells.map(cell => `<td>${escaped(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}
