import { Columns3, Copy, Download, Eraser, Eye, EyeOff, PanelTop, Rows3, StickyNote, TableCellsMerge, TableCellsSplit, Trash2 } from 'lucide-react';
import type { BoardContextAction } from '../BoardContextMenu';
import type { BoardObject } from '../model';
import { duplicateTableLine, insertTableLine, removeTableLines, tableAxisFull, type TableContentChange } from '../table-structure';
import { layoutTable, mergeCells, mergedRows, rangesMeet, splitCells } from '../table-style';
import { freezeTable, hideTableLines, showTableLines } from '../table-view';
import { selectedRanges, type TableCellsControl } from './table-cells-model';

/** Commandes du clic droit dans une cellule : elles visent les cellules choisies, ou leurs lignes et leurs colonnes. */
export function tableCellActions(table: BoardObject | undefined, control: TableCellsControl | undefined, exportCsv?: (table: BoardObject) => void): BoardContextAction[] {
  // Un tableau dynamique s’exporte aussi sans cellule choisie, depuis son bouton ⋮.
  const csv: BoardContextAction[] = exportCsv && table?.type === 'table' ? [{ group: 'Tableau', label: 'Exporter en CSV', icon: <Download size={16}/>, run: () => exportCsv(table) }] : [];
  const { selection, views } = control ?? {};
  if (!control || !selection || table?.id !== selection.id || table.type !== 'table' || table.locked) return csv;
  const { rows, style, cells, hidden, frozen, columns } = layoutTable(table, { x: 0, y: 0, width: table.w, height: table.h });
  const ranges = selectedRanges(style, selection);
  const [range] = ranges;
  const { row, column } = range;
  if (row + range.rows > rows.length || column + range.columns > rows[0].length) return csv;
  const chosen = cells.filter(cell => ranges.some(other => rangesMeet(cell, other)));
  // Le tableau a pu changer pendant que le menu était ouvert : la commande ne vise jamais une autre ligne.
  const edit = (next: (current: BoardObject) => TableContentChange) => () => {
    control.change(null);
    void control.edit(table.id, current => current.text === table.text && JSON.stringify(current.points) === JSON.stringify(table.points) ? next(current) : 'Le tableau vient de changer. Réessayez.');
  };
  const full = tableAxisFull(table, 'row'), wide = tableAxisFull(table, 'column');
  const several = (count: number, one: string, many: string) => count > 1 ? many : one;
  const firstShown = (count: number, masked: ReadonlySet<number>) => Array.from({ length: count }, (_, rank) => rank).findIndex(rank => !masked.has(rank)) + 1;
  const shownIn = (start: number, count: number, masked: ReadonlySet<number>) => Array.from({ length: count }, (_, offset) => start + offset).filter(rank => !masked.has(rank)).length;
  const topRow = firstShown(rows.length, hidden.rows), leftColumn = firstShown(columns, hidden.columns);
  const toCell = { rows: row + range.rows, columns: column + range.columns };
  const hide = { row: shownIn(row, range.rows, hidden.rows), column: shownIn(column, range.columns, hidden.columns) };
  // Un rang masqué pris dans le choix part avec lui : le menu le dit.
  const removed = (count: number, masked: number, name: string) => masked > 0 ? `Supprimer ${count} ${name}s, dont ${masked} masquée${masked > 1 ? 's' : ''}` : count > 1 ? `Supprimer les ${name}s` : `Supprimer la ${name}`;
  return [
    ...(control.addNote && !style.dynamic ? [{ group: 'Contenu', label: 'Ajouter un post-it dans la cellule', icon: <StickyNote size={16}/>, run: () => control.addNote!(table.id, selection.focus) }] : []),
    { group: 'Lignes', label: 'Insérer une ligne au-dessus', icon: <Rows3 size={16}/>, disabled: full, run: edit(current => insertTableLine(current, 'row', row)) },
    { group: 'Lignes', label: 'Insérer une ligne au-dessous', icon: <Rows3 size={16}/>, disabled: full, run: edit(current => insertTableLine(current, 'row', row + range.rows)) },
    { group: 'Lignes', label: 'Dupliquer la ligne', icon: <Copy size={16}/>, disabled: full, run: edit(current => duplicateTableLine(current, 'row', row + range.rows - 1)) },
    { group: 'Lignes', label: removed(range.rows, range.rows - hide.row, 'ligne'), icon: <Trash2 size={16}/>, danger: true, disabled: range.rows >= rows.length,
      run: edit(current => removeTableLines(current, 'row', row, range.rows)) },
    ...(views ? [{ group: 'Lignes', label: several(hide.row, 'Masquer la ligne', 'Masquer les lignes'), icon: <EyeOff size={16}/>, disabled: hide.row >= rows.length - hidden.rows.size,
      run: edit(current => hideTableLines(current, 'row', row, range.rows)) }] : []),
    ...(views && hidden.rows.size ? [{ group: 'Lignes', label: several(hidden.rows.size, 'Afficher la ligne masquée', 'Afficher les lignes masquées'), icon: <Eye size={16}/>,
      run: edit(current => showTableLines(current, 'row')) }] : []),
    { group: 'Colonnes', label: 'Insérer une colonne à gauche', icon: <Columns3 size={16}/>, disabled: wide, run: edit(current => insertTableLine(current, 'column', column)) },
    { group: 'Colonnes', label: 'Insérer une colonne à droite', icon: <Columns3 size={16}/>, disabled: wide, run: edit(current => insertTableLine(current, 'column', column + range.columns)) },
    { group: 'Colonnes', label: 'Dupliquer la colonne', icon: <Copy size={16}/>, disabled: wide, run: edit(current => duplicateTableLine(current, 'column', column + range.columns - 1)) },
    { group: 'Colonnes', label: removed(range.columns, range.columns - hide.column, 'colonne'), icon: <Trash2 size={16}/>, danger: true, disabled: range.columns >= rows[0].length,
      run: edit(current => removeTableLines(current, 'column', column, range.columns)) },
    ...(views ? [{ group: 'Colonnes', label: several(hide.column, 'Masquer la colonne', 'Masquer les colonnes'), icon: <EyeOff size={16}/>, disabled: hide.column >= columns - hidden.columns.size,
      run: edit(current => hideTableLines(current, 'column', column, range.columns)) }] : []),
    ...(views && hidden.columns.size ? [{ group: 'Colonnes', label: several(hidden.columns.size, 'Afficher la colonne masquée', 'Afficher les colonnes masquées'), icon: <Eye size={16}/>,
      run: edit(current => showTableLines(current, 'column')) }] : []),
    ...(views ? [
      { group: 'Figer', label: 'Figer la première ligne', icon: <PanelTop size={16}/>, disabled: rows.length < 2 || frozen.rows === topRow, run: edit(current => freezeTable(current, { rows: topRow })) },
      { group: 'Figer', label: 'Figer la première colonne', icon: <PanelTop size={16} style={{ rotate: '-90deg' }}/>, disabled: columns < 2 || frozen.columns === leftColumn,
        run: edit(current => freezeTable(current, { columns: leftColumn })) },
      { group: 'Figer', label: 'Figer jusqu’à cette cellule', icon: <PanelTop size={16}/>, disabled: toCell.rows === rows.length && toCell.columns === columns
        || toCell.rows === frozen.rows && toCell.columns === frozen.columns, run: edit(current => freezeTable(current, toCell)) },
      ...(frozen.rows || frozen.columns ? [{ group: 'Figer', label: 'Ne plus figer', icon: <PanelTop size={16}/>, run: edit(current => freezeTable(current, { rows: 0, columns: 0 })) }] : []),
    ] : []),
    { group: 'Cellules', label: several(chosen.length, 'Vider la cellule', 'Vider les cellules'), icon: <Eraser size={16}/>, disabled: !chosen.some(({ text }) => text),
      run: () => void control.write(table.id, chosen.filter(({ text }) => text).map(cell => ({ row: cell.row, column: cell.column, before: cell.text, text: '' }))) },
    ...(ranges.length === 1 && chosen.length > 1 ? [{ group: 'Cellules', label: 'Fusionner les cellules', icon: <TableCellsMerge size={16}/>,
      run: edit(() => ({ style: mergeCells(style, range), rows: mergedRows(rows, range) })) }] : []),
    ...(style.merges.some(merge => ranges.some(other => rangesMeet(merge, other))) ? [{ group: 'Cellules', label: 'Défusionner les cellules', icon: <TableCellsSplit size={16}/>,
      run: edit(() => ({ style: ranges.reduce(splitCells, style) })) }] : []),
    ...csv,
  ];
}
