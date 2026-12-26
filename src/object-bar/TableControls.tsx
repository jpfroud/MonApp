import { useState } from 'react';
import { Columns3, Scaling, StickyNote, TableCellsMerge, TableCellsSplit } from 'lucide-react';
import { canonicalFillColor } from '../canvas-object-style';
import type { BoardObject } from '../model';
import { selectedRanges, type TableCellSelection } from '../table-cells/table-cells-model';
import { insertTableLine, removeTableLines, tableAxisFull, type TableAxis, type TableContentChange } from '../table-structure';
import { commonFill, fillCells, layoutTable, mergeCells, mergedRows, rangesMeet, splitCells, tableRange, type TableRange } from '../table-style';
import ColorControl from './ColorControl';
import { transparentColor } from './ColorPanel';
import { WidthControl } from './LineControls';
import { BarAction, BarGroup, BarMenu, type BarChoice } from './ObjectBar';
import { t, tc } from '../i18n/text.ts';

const scopes = [['cells', t('Cellules')], ['row', tc('de tableau', 'Ligne')], ['column', t('Colonne')], ['table', tc('à cases', 'Tableau')]] as const;
type Scope = typeof scopes[number][0];

/** Première commande d’une cellule choisie. */
export function AddCellNote({ table, selection, busy, add }: { table: BoardObject; selection: TableCellSelection; busy: boolean; add: (cell: { row: number; column: number }) => void }) {
  const { row, column } = tableRange(layoutTable(table, { x: 0, y: 0, width: table.w, height: table.h }).style, selection.anchor, selection.focus);
  return <BarGroup><BarAction label={t('Ajouter un post-it dans la cellule')} busy={busy} icon={<StickyNote size={17} aria-hidden="true"/>} run={() => add({ row, column })}/></BarGroup>;
}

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
  // « Cellules » vise aussi celles qu’un Ctrl+clic a ajoutées.
  const targets = (chosen: Scope) => selection && range && chosen === 'cells' ? selectedRanges(style, selection) : [reach(chosen)];
  const fills = new Set(targets(scope).map(target => commonFill(style, target)));
  const shared = fills.size === 1 ? [...fills][0] : null;
  const fill = shared === '' ? tableFill : shared;
  const merged = range && style.merges.some(merge => rangesMeet(merge, range));
  const single = range && cells.some(cell => cell.row === range.row && cell.column === range.column && cell.rows === range.rows && cell.columns === range.columns);

  function chooseFill(color: string, chosen = scope) {
    const next = targets(chosen).reduce((current, target) => fillCells(current, target, color === transparentColor ? null : color), style);
    if (chosen === 'table') {
      update({ fill: color });
      if (style.fills.size) change({ style: { ...style, fills: new Map() } });
    } else change({ style: next });
  }

  const insert = (axis: TableAxis, index: number) => change(insertTableLine(table, axis, index));
  const remove = (axis: TableAxis, index: number) => change(removeTableLines(table, axis, index));
  const last = range ?? { row: whole.rows - 1, column: whole.columns - 1, rows: 1, columns: 1 };
  const full = tableAxisFull(table, 'row'), wide = tableAxisFull(table, 'column');
  const structure: BarChoice[] = [
    ...(range ? [{ label: t('Insérer une ligne au-dessus'), group: t('Lignes'), disabled: full, run: () => insert('row', last.row) }] : []),
    { label: range ? t('Insérer une ligne au-dessous') : t('Ajouter une ligne'), group: t('Lignes'), disabled: full, run: () => insert('row', last.row + last.rows) },
    ...(range ? [{ label: t('Supprimer la ligne'), group: t('Lignes'), disabled: whole.rows <= last.rows || last.rows > 1,
      run: () => remove('row', last.row) }] : []),
    ...(range ? [{ label: t('Insérer une colonne à gauche'), group: t('Colonnes'), disabled: wide, run: () => insert('column', last.column) }] : []),
    { label: range ? t('Insérer une colonne à droite') : t('Ajouter une colonne'), group: t('Colonnes'), disabled: wide,
      run: () => insert('column', last.column + last.columns) },
    ...(range ? [{ label: t('Supprimer la colonne'), group: t('Colonnes'), disabled: whole.columns <= last.columns || last.columns > 1,
      run: () => remove('column', last.column) }] : []),
  ];

  return <>
    <BarGroup>
      <ColorControl id="stroke" label={t('Couleur des bordures')} kind="stroke" transparent value={canonicalFillColor(table.stroke ?? '#d7d9e9')} busy={busy}
        choose={stroke => update({ stroke })}/>
      <WidthControl label={t('Épaisseur des bordures')} none value={table.strokeWidth ?? 1.8} busy={busy} change={strokeWidth => update({ strokeWidth })}/>
      <ColorControl id="fill" label={t('Couleur de fond')} kind="fill" transparent value={fill} aim={scope} busy={busy} choose={chooseFill}>
        {range && <div className="table-fill-scope" role="radiogroup" aria-label={t('Appliquer le fond à')}>
          {scopes.map(([id, label]) => <button type="button" key={id} role="radio" aria-checked={scope === id} onClick={() => setScope(id)}>{label}</button>)}
        </div>}
      </ColorControl>
    </BarGroup>
    <BarGroup>
      {range && !single && <BarAction label={t('Fusionner les cellules')} busy={busy} icon={<TableCellsMerge size={17} aria-hidden="true"/>}
        run={() => change({ style: mergeCells(style, range), rows: mergedRows(rows, range) })}/>}
      {range && merged && <BarAction label={t('Défusionner les cellules')} busy={busy} icon={<TableCellsSplit size={17} aria-hidden="true"/>}
        run={() => change({ style: splitCells(style, range) })}/>}
      <BarMenu id="table-structure" label={t('Lignes et colonnes')} icon={<Columns3 size={17} aria-hidden="true"/>} chevron busy={busy} choices={structure}/>
      <BarAction label={t('Taille automatique')} pressed={!style.fixed} busy={busy} icon={<Scaling size={17} aria-hidden="true"/>}
        run={() => { const { fixed, ...free } = style; change(fixed ? { style: free, fit: true } : { style: { ...style, fixed: true } }); }}/>
    </BarGroup>
  </>;
}
