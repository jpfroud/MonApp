import { Columns3, Copy, Eraser, Rows3, TableCellsMerge, TableCellsSplit, Trash2 } from 'lucide-react';
import type { BoardContextAction } from '../BoardContextMenu';
import type { BoardObject } from '../model';
import { duplicateTableLine, insertTableLine, removeTableLines, tableAxisFull, type TableContentChange } from '../table-structure';
import { layoutTable, mergeCells, mergedRows, rangesMeet, splitCells } from '../table-style';
import { selectedRanges, type TableCellsControl } from './table-cells-model';

/** Commandes du clic droit dans une cellule : elles visent les cellules choisies, ou leurs lignes et leurs colonnes. */
export function tableCellActions(table: BoardObject | undefined, control: TableCellsControl | undefined): BoardContextAction[] {
  const { selection } = control ?? {};
  if (!control || !selection || table?.id !== selection.id || table.type !== 'table' || table.locked) return [];
  const { rows, style, cells } = layoutTable(table, { x: 0, y: 0, width: table.w, height: table.h });
  const ranges = selectedRanges(style, selection);
  const [range] = ranges;
  const { row, column } = range;
  if (row + range.rows > rows.length || column + range.columns > rows[0].length) return [];
  const chosen = cells.filter(cell => ranges.some(other => rangesMeet(cell, other)));
  // Le tableau a pu changer pendant que le menu était ouvert : la commande ne vise jamais une autre ligne.
  const edit = (next: (current: BoardObject) => TableContentChange) => () => {
    control.change(null);
    void control.edit(table.id, current => current.text === table.text && JSON.stringify(current.points) === JSON.stringify(table.points) ? next(current) : 'Le tableau vient de changer. Réessayez.');
  };
  const full = tableAxisFull(table, 'row'), wide = tableAxisFull(table, 'column');
  const several = (count: number, one: string, many: string) => count > 1 ? many : one;
  return [
    { group: 'Lignes', label: 'Insérer une ligne au-dessus', icon: <Rows3 size={16}/>, disabled: full, run: edit(current => insertTableLine(current, 'row', row)) },
    { group: 'Lignes', label: 'Insérer une ligne au-dessous', icon: <Rows3 size={16}/>, disabled: full, run: edit(current => insertTableLine(current, 'row', row + range.rows)) },
    { group: 'Lignes', label: 'Dupliquer la ligne', icon: <Copy size={16}/>, disabled: full, run: edit(current => duplicateTableLine(current, 'row', row + range.rows - 1)) },
    { group: 'Lignes', label: several(range.rows, 'Supprimer la ligne', 'Supprimer les lignes'), icon: <Trash2 size={16}/>, danger: true, disabled: range.rows >= rows.length,
      run: edit(current => removeTableLines(current, 'row', row, range.rows)) },
    { group: 'Colonnes', label: 'Insérer une colonne à gauche', icon: <Columns3 size={16}/>, disabled: wide, run: edit(current => insertTableLine(current, 'column', column)) },
    { group: 'Colonnes', label: 'Insérer une colonne à droite', icon: <Columns3 size={16}/>, disabled: wide, run: edit(current => insertTableLine(current, 'column', column + range.columns)) },
    { group: 'Colonnes', label: 'Dupliquer la colonne', icon: <Copy size={16}/>, disabled: wide, run: edit(current => duplicateTableLine(current, 'column', column + range.columns - 1)) },
    { group: 'Colonnes', label: several(range.columns, 'Supprimer la colonne', 'Supprimer les colonnes'), icon: <Trash2 size={16}/>, danger: true, disabled: range.columns >= rows[0].length,
      run: edit(current => removeTableLines(current, 'column', column, range.columns)) },
    { group: 'Cellules', label: several(chosen.length, 'Vider la cellule', 'Vider les cellules'), icon: <Eraser size={16}/>, disabled: !chosen.some(({ text }) => text),
      run: () => void control.write(table.id, chosen.filter(({ text }) => text).map(cell => ({ row: cell.row, column: cell.column, before: cell.text, text: '' }))) },
    ...(ranges.length === 1 && chosen.length > 1 ? [{ group: 'Cellules', label: 'Fusionner les cellules', icon: <TableCellsMerge size={16}/>,
      run: edit(() => ({ style: mergeCells(style, range), rows: mergedRows(rows, range) })) }] : []),
    ...(style.merges.some(merge => ranges.some(other => rangesMeet(merge, other))) ? [{ group: 'Cellules', label: 'Défusionner les cellules', icon: <TableCellsSplit size={16}/>,
      run: edit(() => ({ style: ranges.reduce(splitCells, style) })) }] : []),
  ];
}
