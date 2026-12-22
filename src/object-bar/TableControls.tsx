import { useState } from 'react';
import { Columns3, TableCellsMerge, TableCellsSplit } from 'lucide-react';
import { canonicalFillColor } from '../canvas-object-style';
import type { BoardObject } from '../model';
import { tableColumnLimit, tableRowLimit } from '../table';
import type { TableCellSelection } from '../table-cells/table-cells-model';
import { commonFill, fillCells, insertIndex, layoutTable, mergeCells, keepMergedContent, mergedRows, rangesMeet, removeIndex, reorderTableStyle, splitCells, tableRange,
  type TableOrder, type TableRange, type TableStyle } from '../table-style';
import type { TableRows } from '../table';
import ColorControl from './ColorControl';
import { transparentColor } from './ColorPanel';
import { WidthControl } from './LineControls';
import { BarAction, BarGroup, BarMenu, type BarChoice } from './ObjectBar';

export interface TableContentChange { rows?: TableRows; style?: TableStyle; order?: TableOrder }

const scopes = [['cells', 'Cellules'], ['row', 'Ligne'], ['column', 'Colonne'], ['table', 'Tableau']] as const;
type Scope = typeof scopes[number][0];
const identity = (length: number) => Array.from({ length }, (_, index) => index);

/** Bordures, fonds, fusion, lignes et colonnes d’un tableau. */
export default function TableControls({ table, selection, busy, update, change }: {
  table: BoardObject;
  selection: TableCellSelection | null;
  busy: boolean;
  update: (patch: Pick<BoardObject, 'fill' | 'stroke' | 'strokeWidth'>) => void;
  change: (next: TableContentChange) => void;
}) {
  const [preferred, setScope] = useState<Scope>('cells');
  const { rows, style, cells } = layoutTable(table, { x: 0, y: 0, width: table.w, height: table.h });
  const range = selection && tableRange(style, selection.anchor, selection.focus);
  const scope = range ? preferred : 'table';
  const whole: TableRange = { row: 0, column: 0, rows: rows.length, columns: rows[0].length };
  const reach = (chosen: Scope): TableRange => !range || chosen === 'table' ? whole
    : chosen === 'row' ? { ...range, column: 0, columns: whole.columns } : chosen === 'column' ? { ...range, row: 0, rows: whole.rows } : range;
  const tableFill = canonicalFillColor(table.fill ?? '#ffffff');
  const shared = commonFill(style, reach(scope));
  const fill = shared === '' ? tableFill : shared;
  const merged = range && style.merges.some(merge => rangesMeet(merge, range));
  const single = range && cells.some(cell => cell.row === range.row && cell.column === range.column && cell.rows === range.rows && cell.columns === range.columns);

  function chooseFill(color: string, chosen = scope) {
    const next = fillCells(style, reach(chosen), color === transparentColor ? null : color);
    if (chosen === 'table') {
      update({ fill: color });
      if (style.fills.size) change({ style: { ...style, fills: new Map() } });
    } else change({ style: next });
  }

  function reorder(order: TableOrder) {
    const kept = keepMergedContent(rows, style, order);
    change({ order, style: reorderTableStyle(kept.style, order),
      rows: order.rows.map(from => order.columns.map(source => from === null || source === null ? '' : kept.rows[from][source])) });
  }
  const changeRows = (order: (number | null)[]) => reorder({ rows: order, columns: identity(whole.columns) });
  const changeColumns = (order: (number | null)[]) => reorder({ rows: identity(whole.rows), columns: order });
  const last = range ?? { row: whole.rows - 1, column: whole.columns - 1, rows: 1, columns: 1 };
  const full = whole.rows >= tableRowLimit, wide = whole.columns >= tableColumnLimit;
  const structure: BarChoice[] = [
    ...(range ? [{ label: 'Insérer une ligne au-dessus', group: 'Lignes', disabled: full, run: () => changeRows(insertIndex(whole.rows, last.row)) }] : []),
    { label: range ? 'Insérer une ligne au-dessous' : 'Ajouter une ligne', group: 'Lignes', disabled: full, run: () => changeRows(insertIndex(whole.rows, last.row + last.rows)) },
    ...(range ? [{ label: 'Supprimer la ligne', group: 'Lignes', disabled: whole.rows <= last.rows || last.rows > 1,
      run: () => changeRows(removeIndex(whole.rows, last.row)) }] : []),
    ...(range ? [{ label: 'Insérer une colonne à gauche', group: 'Colonnes', disabled: wide, run: () => changeColumns(insertIndex(whole.columns, last.column)) }] : []),
    { label: range ? 'Insérer une colonne à droite' : 'Ajouter une colonne', group: 'Colonnes', disabled: wide,
      run: () => changeColumns(insertIndex(whole.columns, last.column + last.columns)) },
    ...(range ? [{ label: 'Supprimer la colonne', group: 'Colonnes', disabled: whole.columns <= last.columns || last.columns > 1,
      run: () => changeColumns(removeIndex(whole.columns, last.column)) }] : []),
  ];

  return <>
    <BarGroup>
      <ColorControl id="stroke" label="Couleur des bordures" kind="stroke" transparent value={canonicalFillColor(table.stroke ?? '#d7d9e9')} busy={busy}
        choose={stroke => update({ stroke })}/>
      <WidthControl label="Épaisseur des bordures" none value={table.strokeWidth ?? 1.8} busy={busy} change={strokeWidth => update({ strokeWidth })}/>
      <ColorControl id="fill" label="Couleur de fond" kind="fill" transparent value={fill} aim={scope} busy={busy} choose={chooseFill}>
        {range && <div className="table-fill-scope" role="radiogroup" aria-label="Appliquer le fond à">
          {scopes.map(([id, label]) => <button type="button" key={id} role="radio" aria-checked={scope === id} onClick={() => setScope(id)}>{label}</button>)}
        </div>}
      </ColorControl>
    </BarGroup>
    <BarGroup>
      {range && !single && <BarAction label="Fusionner les cellules" busy={busy} icon={<TableCellsMerge size={17} aria-hidden="true"/>}
        run={() => change({ style: mergeCells(style, range), rows: mergedRows(rows, range) })}/>}
      {range && merged && <BarAction label="Défusionner les cellules" busy={busy} icon={<TableCellsSplit size={17} aria-hidden="true"/>}
        run={() => change({ style: splitCells(style, range) })}/>}
      <BarMenu id="table-structure" label="Lignes et colonnes" icon={<Columns3 size={17} aria-hidden="true"/>} chevron busy={busy} choices={structure}/>
    </BarGroup>
  </>;
}
