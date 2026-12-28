import { ClipboardPaste, Columns3, Copy, Download, Eraser, Eye, EyeOff, PanelTop, Rows3, StickyNote, Table2, TableCellsMerge, TableCellsSplit, Trash2 } from 'lucide-react';
import type { BoardContextAction } from '../BoardContextMenu';
import type { BoardObject } from '../model';
import { duplicateTableLine, insertTableLine, removeTableLines, tableAxisFull, type TableContentChange } from '../table-structure';
import { layoutTable, mergeCells, mergedRows, rangesMeet, splitCells, type TableCell } from '../table-style';
import { freezeTable, hideTableLines, showTableLines } from '../table-view';
import { copiedCells, copiedCellsHtml } from './cell-clipboard';
import { selectedRanges, type TableCellsControl } from './table-cells-model';
import { plural, t, tc } from '../i18n/text.ts';

/** Commandes du clic droit dans une cellule : elles visent les cellules choisies, ou leurs lignes et leurs colonnes. */
export function tableCellActions(table: BoardObject | undefined, control: TableCellsControl | undefined, { exportCsv, copy, paste, whole = [] }: {
  exportCsv?: (table: BoardObject) => void;
  /** Absents quand le contenu ne peut pas être copié, ou rien collé. */
  copy?: (text: string, html?: string) => void;
  paste?: (table: BoardObject, cell: TableCell) => void;
  /** Commandes du tableau entier, rangées sous « Tableau ». */
  whole?: BoardContextAction[];
}): BoardContextAction[] {
  // Un tableau dynamique s’exporte aussi sans cellule choisie, depuis son bouton ⋮.
  const csv: BoardContextAction[] = [...(exportCsv && table?.type === 'table' ? [{ group: tc('à cases', 'Tableau'), label: t('Exporter en CSV'), icon: <Download size={16}/>, run: () => exportCsv(table) }] : []), ...whole];
  const { selection, views } = control ?? {};
  if (!control || !selection || table?.id !== selection.id || table.type !== 'table' || table.locked) return csv;
  const { rows, style, cells, hidden, frozen, columns } = layoutTable(table, { x: 0, y: 0, width: table.w, height: table.h });
  const ranges = selectedRanges(style, selection);
  const [range] = ranges;
  const { row, column } = range;
  if (row + range.rows > rows.length || column + range.columns > rows[0].length) return csv;
  const chosen = cells.filter(cell => ranges.some(other => rangesMeet(cell, other)));
  // Le tableau a pu changer pendant que le menu était ouvert : la commande ne vise jamais une autre ligne.
  const edit = (next: (current: BoardObject) => TableContentChange | string) => () => {
    control.change(null);
    void control.edit(table.id, current => current.text === table.text && JSON.stringify(current.points) === JSON.stringify(table.points) ? next(current) : t('Le tableau vient de changer. Réessayez.'));
  };
  const full = tableAxisFull(table, 'row'), wide = tableAxisFull(table, 'column');
  const several = (count: number, one: string, many: string) => count > 1 ? many : one;
  const firstShown = (count: number, masked: ReadonlySet<number>) => Array.from({ length: count }, (_, rank) => rank).findIndex(rank => !masked.has(rank)) + 1;
  const shownIn = (start: number, count: number, masked: ReadonlySet<number>) => Array.from({ length: count }, (_, offset) => start + offset).filter(rank => !masked.has(rank)).length;
  const topRow = firstShown(rows.length, hidden.rows), leftColumn = firstShown(columns, hidden.columns);
  const toCell = { rows: row + range.rows, columns: column + range.columns };
  const hide = { row: shownIn(row, range.rows, hidden.rows), column: shownIn(column, range.columns, hidden.columns) };
  // Un rang masqué pris dans le choix part avec lui : le menu le dit.
  const removedRows = (count: number, masked: number) => masked > 0
    ? plural(masked, 'Supprimer {count} lignes, dont {masked} masquée', 'Supprimer {count} lignes, dont {masked} masquées', { count, masked })
    : plural(count, 'Supprimer la ligne', 'Supprimer les lignes');
  const removedColumns = (count: number, masked: number) => masked > 0
    ? plural(masked, 'Supprimer {count} colonnes, dont {masked} masquée', 'Supprimer {count} colonnes, dont {masked} masquées', { count, masked })
    : plural(count, 'Supprimer la colonne', 'Supprimer les colonnes');
  const line: BoardContextAction[] = [
    { group: t('Lignes'), label: t('Insérer une ligne au-dessus'), icon: <Rows3 size={16}/>, disabled: full, run: edit(current => insertTableLine(current, 'row', row)) },
    { group: t('Lignes'), label: t('Insérer une ligne au-dessous'), icon: <Rows3 size={16}/>, disabled: full, run: edit(current => insertTableLine(current, 'row', row + range.rows)) },
    { group: t('Lignes'), label: t('Dupliquer la ligne'), icon: <Copy size={16}/>, disabled: full, run: edit(current => duplicateTableLine(current, 'row', row + range.rows - 1)) },
    { group: t('Lignes'), label: removedRows(range.rows, range.rows - hide.row), icon: <Trash2 size={16}/>, danger: true, disabled: range.rows >= rows.length,
      run: edit(current => removeTableLines(current, 'row', row, range.rows)) },
    ...(views ? [{ group: t('Lignes'), label: several(hide.row, t('Masquer la ligne'), t('Masquer les lignes')), icon: <EyeOff size={16}/>, disabled: hide.row >= rows.length - hidden.rows.size,
      run: edit(current => hideTableLines(current, 'row', row, range.rows)) }] : []),
    ...(views && hidden.rows.size ? [{ group: t('Lignes'), label: several(hidden.rows.size, t('Afficher la ligne masquée'), t('Afficher les lignes masquées')), icon: <Eye size={16}/>,
      run: edit(current => showTableLines(current, 'row')) }] : []),
    ...(views ? [{ group: t('Figer'), label: t('Figer la première ligne'), icon: <PanelTop size={16}/>, disabled: rows.length < 2 || frozen.rows === topRow, run: edit(current => freezeTable(current, { rows: topRow })) }] : []),
  ];
  const rank: BoardContextAction[] = [
    { group: t('Colonnes'), label: t('Insérer une colonne à gauche'), icon: <Columns3 size={16}/>, disabled: wide, run: edit(current => insertTableLine(current, 'column', column)) },
    { group: t('Colonnes'), label: t('Insérer une colonne à droite'), icon: <Columns3 size={16}/>, disabled: wide, run: edit(current => insertTableLine(current, 'column', column + range.columns)) },
    { group: t('Colonnes'), label: t('Dupliquer la colonne'), icon: <Copy size={16}/>, disabled: wide, run: edit(current => duplicateTableLine(current, 'column', column + range.columns - 1)) },
    { group: t('Colonnes'), label: removedColumns(range.columns, range.columns - hide.column), icon: <Trash2 size={16}/>, danger: true, disabled: range.columns >= rows[0].length,
      run: edit(current => removeTableLines(current, 'column', column, range.columns)) },
    ...(views ? [{ group: t('Colonnes'), label: several(hide.column, t('Masquer la colonne'), t('Masquer les colonnes')), icon: <EyeOff size={16}/>, disabled: hide.column >= columns - hidden.columns.size,
      run: edit(current => hideTableLines(current, 'column', column, range.columns)) }] : []),
    ...(views && hidden.columns.size ? [{ group: t('Colonnes'), label: several(hidden.columns.size, t('Afficher la colonne masquée'), t('Afficher les colonnes masquées')), icon: <Eye size={16}/>,
      run: edit(current => showTableLines(current, 'column')) }] : []),
    ...(views ? [{ group: t('Figer'), label: t('Figer la première colonne'), icon: <PanelTop size={16} style={{ rotate: '-90deg' }}/>, disabled: columns < 2 || frozen.columns === leftColumn,
      run: edit(current => freezeTable(current, { columns: leftColumn })) }] : []),
  ];
  const entire: BoardContextAction[] = [
    ...(views ? [
      { group: t('Figer'), label: t('Figer jusqu’à cette cellule'), icon: <PanelTop size={16}/>, disabled: toCell.rows === rows.length && toCell.columns === columns
        || toCell.rows === frozen.rows && toCell.columns === frozen.columns, run: edit(current => freezeTable(current, toCell)) },
      ...(frozen.rows || frozen.columns ? [{ group: t('Figer'), label: t('Ne plus figer'), icon: <PanelTop size={16}/>, run: edit(current => freezeTable(current, { rows: 0, columns: 0 })) }] : []),
    ] : []),
    ...csv,
  ];
  const folder = (label: string, icon: BoardContextAction['icon'], submenu: BoardContextAction[]): BoardContextAction[] => submenu.length ? [{ group: tc('à cases', 'Tableau'), label, icon, submenu }] : [];
  const { axis } = selection;
  return [
    // Une ligne ou une colonne choisie par sa poignée montre d’abord ses propres commandes.
    ...(axis === 'row' ? line : axis === 'column' ? rank : []),
    ...(control.addNote && !axis && !style.dynamic ? [{ group: t('Contenu'), label: t('Ajouter un post-it dans la cellule'), icon: <StickyNote size={16}/>, run: () => control.addNote!(table.id, selection.focus) }] : []),
    ...(copy ? [{ group: t('Cellules'), label: several(chosen.length, t('Copier la cellule'), t('Copier les cellules')), icon: <Copy size={16}/>, disabled: ranges.length > 1, run: () => copy(copiedCells(table, selection), copiedCellsHtml(table, selection)) }] : []),
    ...(paste ? [{ group: t('Cellules'), label: t('Coller'), icon: <ClipboardPaste size={16}/>, run: () => paste(table, { row, column }) }] : []),
    { group: t('Cellules'), label: several(chosen.length, t('Vider la cellule'), t('Vider les cellules')), icon: <Eraser size={16}/>, disabled: !chosen.some(({ text }) => text),
      run: () => void control.write(table.id, chosen.filter(({ text }) => text).map(cell => ({ row: cell.row, column: cell.column, before: cell.text, text: '' }))) },
    ...(ranges.length === 1 && chosen.length > 1 ? [{ group: t('Cellules'), label: t('Fusionner les cellules'), icon: <TableCellsMerge size={16}/>,
      run: edit(() => ({ style: mergeCells(style, range), rows: mergedRows(rows, range) })) }] : []),
    ...(style.merges.some(merge => ranges.some(other => rangesMeet(merge, other))) ? [{ group: t('Cellules'), label: t('Défusionner les cellules'), icon: <TableCellsSplit size={16}/>,
      run: edit(() => ({ style: ranges.reduce(splitCells, style) })) }] : []),
    ...(axis === 'row' ? [] : folder(tc('de tableau', 'Ligne'), <Rows3 size={16}/>, line)),
    ...(axis === 'column' ? [] : folder(t('Colonne'), <Columns3 size={16}/>, rank)),
    ...folder(tc('à cases', 'Tableau'), <Table2 size={16}/>, entire),
  ];
}
