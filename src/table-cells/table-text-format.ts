import type { BoardRichTextSelectionPatch } from '../board-rich-text-selection';
import { loadBoardRichTextFont } from '../board-rich-text-fonts';
import type { BoardObject } from '../model';
import type { CellFormatPatch, CellLook } from '../table-cell-format';
import type { TableContentChange } from '../table-structure';
import { cellLooks, formatCells, layoutTable, withFormats, type TableRange } from '../table-style';
import { selectedRanges, type TableCellSelection } from './table-cells-model';

export type TableTextPatch = Omit<CellFormatPatch, 'family'> & { family?: 'sans' | 'serif' | 'mono' | null };
type TableLook = NonNullable<TableContentChange['look']>;

const contentOf = (table: BoardObject) => layoutTable(table, { x: 0, y: 0, width: table.w, height: table.h });

/** Cellules visées : celles qui sont choisies, ou toutes. */
export function formattedRanges(table: BoardObject, selection: TableCellSelection | null): TableRange[] {
  const { rows, style, columns } = contentOf(table);
  return selection ? selectedRanges(style, selection) : [{ row: 0, column: 0, rows: rows.length, columns }];
}

/** La police ordinaire du tableau est « Sans sérif » : la choisir retire celle de la cellule. */
const cellPatch = ({ family, ...patch }: TableTextPatch): CellFormatPatch => ({ ...patch, ...(family !== undefined && { family: family === 'sans' ? null : family }) });

export function formatChosenCells(table: BoardObject, selection: TableCellSelection | null, patch: TableTextPatch | ((look: CellLook) => TableTextPatch)): TableContentChange {
  return { style: formatCells(table, contentOf(table).style, formattedRanges(table, selection), typeof patch === 'function' ? look => cellPatch(patch(look)) : cellPatch(patch)) };
}

/** Réglage du tableau entier : il l’emporte sur celui que des cellules portaient. */
export function formatWholeTable(table: BoardObject, patch: Pick<TableTextPatch, 'bold' | 'italic' | 'size' | 'color' | 'align'>, look: TableLook): TableContentChange | undefined {
  const { style } = contentOf(table);
  const keys = Object.keys(patch) as (keyof CellLook & keyof CellFormatPatch)[];
  if (![...style.formats?.values() ?? []].some(format => keys.some(key => format[key as keyof typeof format] !== undefined))) return;
  const formats = new Map([...style.formats!].flatMap(([key, format]) => {
    const rest = Object.fromEntries(Object.entries(format).filter(([field]) => !(keys as string[]).includes(field)));
    return Object.keys(rest).length ? [[key, rest] as const] : [];
  }));
  return { look, style: withFormats(style, formats) };
}

/** Valeur commune d’un réglage, ou `mixed`. */
export function commonLook<Key extends keyof CellLook>(looks: readonly CellLook[], key: Key): CellLook[Key] | 'mixed' {
  return looks.every(look => look[key] === looks[0][key]) ? looks[0][key] : 'mixed';
}

export const looksOf = (table: BoardObject, selection: TableCellSelection | null) => cellLooks(table, contentOf(table).style, formattedRanges(table, selection));

/** Raccourci dans une cellule : gras, italique ou souligné des cellules choisies. */
export function toggleCellMark(table: BoardObject, selection: TableCellSelection, mark: 'bold' | 'italic' | 'underline'): TableContentChange {
  return formatChosenCells(table, selection, { [mark]: commonLook(looksOf(table, selection), mark) !== true });
}

/** « Code » : la police à chasse fixe, ou retour à celle du tableau. */
export function toggleCellCode(table: BoardObject, selection: TableCellSelection): TableContentChange {
  return formatChosenCells(table, selection, { family: commonLook(looksOf(table, selection), 'family') === 'mono' ? 'sans' : 'mono' });
}

/** La police doit être là avant de mesurer le texte qu’elle change. */
export function withCellFont(patch: BoardRichTextSelectionPatch, run: () => void) {
  if (patch.family !== 'serif' && patch.family !== 'mono') return run();
  void loadBoardRichTextFont(patch.family).finally(run);
}
