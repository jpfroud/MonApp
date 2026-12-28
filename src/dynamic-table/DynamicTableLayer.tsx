import { ArrowDown, ArrowDownUp, ArrowUp, CalendarDays, CircleDot, Columns3, CopyCheck, Ellipsis, Hash, Link, ListFilter, Maximize2, Pilcrow, Plus, SquareCheck, Table2, Type, UserRound, X, type LucideIcon } from 'lucide-react';
import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type RefObject } from 'react';
import type { BoardObject, CanvasProps } from '../model';
import { duplicateTableLine, insertTableLine, moveTableLine, removeTableLines, tableAxisFull, type TableContentChange } from '../table-structure';
import { hideTableLines } from '../table-view';
import { layoutTable, type TableCell } from '../table-style';
import type { TableCellSelection, TableCellsControl } from '../table-cells/table-cells-model';
import { shownWords } from '../table-cells/table-words';
import { ChoiceMenu, walkChoices } from './Choices';
import { ColumnOptions, ViewSettings } from './TablePanels';
import TableGrid, { OptionBoxes } from './TableGrid';
import { addLanes, addTextRows, addView, changeOptions, changeView, choiceOf, chooseValue, columnChoices, columnOptions, dynamicStyleOf, groupColumn, kindLabels, misfits, moveView, overlayView, removeLanes, removeView, renameTable, separated, setColumnKind, shownTableName, shownViewName, sortDirection, tableViews, viewGroup, sortRows, startDynamicTable, type TableStart, type ViewChange } from './dynamic-table';
import { columnKinds, firstLanes, gridView, tableNameLimit, viewNameLimit, type ColumnKind, type DynamicStyle } from './dynamic-table-style';
import TableLanes from './TableLanes';
import { wholeDay } from '../typed-day.ts';
import './dynamic-table.css';
import { plural, t, tc } from '../i18n/text.ts';

const kindIcons: Record<ColumnKind, LucideIcon> = { text: Type, choice: CircleDot, check: SquareCheck, date: CalendarDays, person: UserRound, paragraph: Pilcrow, number: Hash, multi: CopyCheck, url: Link };
const starts: { start: TableStart; title: string; text: string }[] = [
  { start: 'tasks', title: t('Suivre des tâches'), text: t('Qui fait quoi, et pour quand') },
  { start: 'decisions', title: t('Noter des décisions'), text: t('Ce qui est tranché, ce qui reste ouvert') },
  { start: 'ideas', title: t('Classer des idées'), text: t('Les garder et choisir la suite') },
  { start: 'blank', title: t('Partir de zéro'), text: t('Trois colonnes à nommer') },
];

/** `people` : personnes proposées dans une colonne « Personne ». */
type DynamicTablesProps = Omit<NonNullable<CanvasProps['dynamicTables']>, 'covered'> & Pick<CanvasProps, 'tableWords'>;

export default function DynamicTableLayer({ layer, tables, control, writable, zoom, selectedIds, laneViews, showView, select, menu, context, people, extended, tableWords, expand, placed, leave, voting }: DynamicTablesProps & {
  layer: RefObject<HTMLDivElement | null>;
  tables: readonly BoardObject[];
  control?: TableCellsControl;
  writable: (table: BoardObject) => boolean;
  zoom: () => number;
  selectedIds: readonly string[];
  laneViews: ReadonlyMap<string, string>;
  showView: (id: string, view: string) => void;
  select: (id: string) => void;
  menu?: (id: string, button: HTMLElement) => void;
  context?: (id: string, clientX: number, clientY: number) => void;
  placed: () => void;
  leave: () => void;
  voting: boolean;
}) {
  useEffect(placed, [tables, laneViews]);
  return <div ref={layer} className="dynamic-tables" data-voting={voting || undefined}>
    {tables.map(table => <DynamicTable key={table.id} {...{ table, zoom, showView, select, menu, context, people, extended, tableWords, expand, leave }} control={control && writable(table) ? control : undefined}
      chosen={selectedIds.length === 1 && selectedIds[0] === table.id} dynamic={dynamicStyleOf(table)!} shownId={laneViews.get(table.id)}/>)}
  </div>;
}

function DynamicTable({ table, dynamic, control, chosen, shownId, zoom, showView, select, menu, context, people, extended, tableWords, expand, leave }: DynamicTablesProps & {
  table: BoardObject;
  dynamic: DynamicStyle;
  control?: TableCellsControl;
  chosen: boolean;
  shownId?: string;
  zoom: () => number;
  showView: (id: string, view: string) => void;
  select: (id: string) => void;
  menu?: (id: string, button: HTMLElement) => void;
  context?: (id: string, clientX: number, clientY: number) => void;
  leave: () => void;
}) {
  const [name, setName] = useState<string | null>(null);
  const [kinds, setKinds] = useState<number | null>(null);
  const abandoned = useRef(false), lastControl = useRef(control);
  if (control) lastControl.current = control;
  /** Réglage ouvert : les choix d’une colonne, la vue affichée, ou le menu de ses commandes. */
  const [panel, setPanel] = useState<{ options: number } | 'view' | 'views' | 'add' | null>(null);
  const [viewDraft, setViewDraft] = useState<{ id: string; name: string } | null>(null);
  // Lire le tableau et ses tris coûte : une fois par changement, pas à chaque rendu.
  const { rows, style, cells, xs, ys, hidden, frozen } = useMemo(() => layoutTable(table, { x: 0, y: 0, width: table.w, height: table.h }), [table]);
  const wordsIn = useMemo(() => new Map(cells.flatMap(cell => { const words = shownWords(tableWords?.get(table.id), cell); return words ? [[`${cell.row}:${cell.column}`, words] as const] : []; })), [cells, tableWords, table.id]);
  const directions = useMemo(() => rows[0].map((_, column) => sortDirection(table, column)), [table, rows]);
  const shown = overlayView(dynamic, shownId, rows[0].length), lanes = Boolean(shown), group = shown && viewGroup(dynamic, shown, rows[0].length);
  const views = tableViews(dynamic).filter(view => view.type === 'table' || viewGroup(dynamic, view, rows[0].length) !== undefined);
  const active = views.find(({ id }) => id === (shown?.id ?? gridView))!, activeName = shownViewName(active), at = views.indexOf(active);
  const open = (id: string) => { if (id !== gridView) { select(table.id); control?.change(null); } setPanel(null); showView(table.id, id); };
  const tab = chosen ? 0 : -1;
  const edit = (next: Parameters<TableCellsControl['edit']>[1]) => { void control?.edit(table.id, next); };
  // Un rang visé ne se rejoue pas si les colonnes ont changé entre-temps.
  const same = (next: (table: BoardObject) => TableContentChange | string) => edit((current, now) =>
    JSON.stringify(now[0]) === JSON.stringify(rows[0]) ? next(current) : t('Le tableau vient de changer. Réessayez.'));
  /** Un rang réglé ne se rejoue pas non plus si les colonnes ont bougé. */
  const setView = (next: ViewChange) => same(current => changeView(current, active.id, next));
  function create(type: 'table' | 'lanes', from?: string) {
    select(table.id);
    control?.change(null);
    // La première vue en colonnes est celle que montre aussi une page 1.0.5.
    if (type === 'lanes' && !from && !(dynamic.lanes && groupColumn(dynamic, rows[0].length) !== undefined)) { edit(addLanes); showView(table.id, firstLanes); return; }
    const id = Math.random().toString(36).slice(2, 10);
    edit(current => addView(current, id, type, from));
    showView(table.id, id);
  }
  function renameView() {
    const next = viewDraft;
    setViewDraft(null);
    if (!abandoned.current && next?.name.trim() && next.name.trim() !== activeName) edit(current => changeView(current, next.id, () => ({ name: next.name })));
    abandoned.current = false;
  }
  const addRow = (column: number | undefined, value: string) => {
    select(table.id);
    edit((current, now) => {
      const newRow = t('Nouvelle ligne');
      const change = JSON.stringify(now[0]) === JSON.stringify(rows[0]) ? addTextRows(current, now, [newRow]) : t('Le tableau vient de changer. Réessayez.');
      if (typeof change === 'string') return change;
      const row = change.rows!.findIndex((cells, index) => index && cells.includes(newRow) && !now[index]?.some(cell => cell.trim()));
      return { ...change, rows: change.rows!.map((cells, index) => index === row ? cells.map((cell, rank) => rank === column ? value : cell) : cells) };
    });
  };
  // La frappe qui suit le choix va dans le tableau : première tâche à écrire, ou première colonne à nommer.
  async function begin(start: TableStart) {
    select(table.id);
    await control?.edit(table.id, (current, now) => startDynamicTable(current, now, start));
    const cell = { row: start === 'skip' || start === 'blank' ? 0 : 1, column: 0 };
    control?.change({ id: table.id, anchor: cell, focus: cell, chosen: true });
  }
  const stuck = (column: number) => ({ transform: `translate(${column < frozen.columns ? 'var(--stuck-x, 0px)' : '0px'}, ${frozen.rows ? 'var(--stuck-y, 0px)' : '0px'})` });
  const title = shownTableName(dynamic);
  const selection = control?.selection?.id === table.id && !lanes ? control.selection : undefined;

  function rename() {
    const next = name;
    setName(null);
    if (!abandoned.current && next !== null && next.trim() && next.trim() !== title) edit(current => renameTable(current, next));
    abandoned.current = false;
  }

  // Dans un champ, le menu du navigateur sert à coller.
  const openContext = context && ((event: MouseEvent<HTMLElement>) => {
    if (event.target instanceof HTMLInputElement) return;
    event.preventDefault();
    context(table.id, event.clientX, event.clientY);
  });
  return <div className="dynamic-table" data-table={table.id} data-testid="dynamic-table" role="group" aria-label={t('Tableau dynamique {title}', { title })} style={{ width: table.w, height: table.h }}>
    <div className="dynamic-table__bar" onContextMenu={openContext} onKeyDown={event => event.stopPropagation()}>
      {name === null ? <button type="button" className="dynamic-table__name" tabIndex={tab} title={control ? t('Renommer') : undefined} aria-label={control ? t('Renommer le tableau {title}', { title }) : title}
        onClick={() => { select(table.id); if (control) { control.change(null); setName(title); } }}>{title}</button>
        : <input className="dynamic-table__name" autoFocus aria-label={t('Nom du tableau')} maxLength={tableNameLimit} value={name} onChange={event => setName(event.currentTarget.value)}
          onFocus={event => event.currentTarget.select()} onBlur={rename} onKeyDown={event => {
            if (event.nativeEvent.isComposing || event.key !== 'Enter' && event.key !== 'Escape') return;
            abandoned.current = event.key === 'Escape';
            event.currentTarget.blur();
            leave();
          }}/>}
      {!dynamic.asking && <div className="dynamic-table__tabs">
        <div role="tablist" aria-label={t('Vues du tableau')} onKeyDown={event => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' || event.target instanceof HTMLInputElement) return;
          event.preventDefault();
          const tabs = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')], step = event.key === 'ArrowRight' ? 1 : -1;
          const other = tabs[(tabs.findIndex(one => one.getAttribute('aria-selected') === 'true') + step + tabs.length) % tabs.length];
          other?.focus({ preventScroll: true });
          other?.click();
        }}>{views.map(view => {
          const selected = view === active, label = shownViewName(view), Icon = view.type === 'lanes' ? Columns3 : Table2;
          return selected && viewDraft?.id === view.id ? <input key={view.id} className="dynamic-table__name" autoFocus aria-label={t('Nom de la vue')} maxLength={viewNameLimit} value={viewDraft.name} onChange={event => setViewDraft({ id: view.id, name: event.currentTarget.value })}
            onFocus={event => event.currentTarget.select()} onBlur={renameView} onKeyDown={event => {
              if (event.nativeEvent.isComposing || event.key !== 'Enter' && event.key !== 'Escape') return;
              abandoned.current = event.key === 'Escape';
              event.currentTarget.blur();
              leave();
            }}/> : <button key={view.id} type="button" role="tab" tabIndex={selected ? tab : -1} aria-selected={selected} onClick={() => open(view.id)}><Icon aria-hidden="true"/>{label}</button>;
        })}</div>
        {control && extended && <>
          <button type="button" className="dynamic-table__icon" tabIndex={tab} aria-haspopup="menu" aria-expanded={panel === 'views'} data-panel="views" aria-label={t('Actions de la vue {name}', { name: activeName })} title={t('Actions de la vue')} onClick={() => { select(table.id); control.change(null); setPanel(panel === 'views' ? null : 'views'); }}><Ellipsis aria-hidden="true"/></button>
          {shown && <button type="button" className="dynamic-table__icon" tabIndex={tab} aria-haspopup="dialog" aria-expanded={panel === 'view'} data-panel="view" aria-label={t('Régler la vue {name}', { name: activeName })} title={t('Regrouper, filtrer, trier, masquer')} onClick={() => setPanel(panel === 'view' ? null : 'view')}><ListFilter aria-hidden="true"/></button>}
          <button type="button" className="dynamic-table__icon" tabIndex={tab} aria-haspopup="menu" aria-expanded={panel === 'add'} data-panel="add" aria-label={t('Ajouter une vue')} title={t('Ajouter une vue')} onClick={() => { select(table.id); control.change(null); setPanel(panel === 'add' ? null : 'add'); }}><Plus aria-hidden="true"/></button>
          {(panel === 'views' || panel === 'add') && <ChoiceMenu key={panel} label={panel === 'add' ? t('Ajouter une vue') : t('Actions de la vue {name}', { name: activeName })} close={() => setPanel(null)} leave={() => document.querySelector<HTMLElement>(`[data-table="${table.id}"] [data-panel="${panel}"]`)?.focus({ preventScroll: true })}
            choices={panel === 'add' ? [{ id: 'table', label: tc('à cases', 'Tableau'), run: () => create('table') }, { id: 'lanes', label: t('Colonnes'), run: () => create('lanes') }] : [
              { id: 'rename', label: t('Renommer'), run: () => setViewDraft({ id: active.id, name: activeName }) },
              { id: 'copy', label: t('Dupliquer'), run: () => create(active.type, active.id) },
              { id: 'before', label: t('Déplacer à gauche'), refused: at ? undefined : t('Déjà la première'), run: () => edit(current => moveView(current, active.id, -1)) },
              { id: 'after', label: t('Déplacer à droite'), refused: at < views.length - 1 ? undefined : t('Déjà la dernière'), run: () => edit(current => moveView(current, active.id, 1)) },
              { id: 'remove', label: t('Supprimer la vue'), danger: true, refused: shown ? undefined : t('Cette vue montre tout le tableau : elle reste.'), run: () => { showView(table.id, gridView); edit(current => removeView(current, active.id)); } },
            ]}/>}
        </>}
        {control && !extended && !(dynamic.lanes && groupColumn(dynamic, rows[0].length) !== undefined) && <button type="button" className="dynamic-table__icon" tabIndex={tab} aria-label={t('Ajouter la vue Colonnes')} title={t('Ajouter la vue Colonnes')}
          onClick={() => create('lanes')}><Plus aria-hidden="true"/></button>}
        {control && !extended && shown?.id === firstLanes && <button type="button" className="dynamic-table__icon" tabIndex={tab} aria-label={t('Retirer la vue Colonnes')} title={t('Retirer la vue Colonnes')}
          onClick={() => { showView(table.id, gridView); edit(removeLanes); }}><X aria-hidden="true"/></button>}
      </div>}
      {expand && <button type="button" className="dynamic-table__icon" tabIndex={tab} aria-label={t('Agrandir {title}', { title })} title={t('Agrandir')} onClick={() => { select(table.id); expand(table.id); }}><Maximize2 aria-hidden="true"/></button>}
      {menu && <button type="button" className="dynamic-table__icon" tabIndex={tab} aria-label={t('Plus d’actions pour {title}', { title })} title={t('Plus d’actions')} aria-haspopup="menu"
        onClick={event => { control?.change(null); menu(table.id, event.currentTarget); }}><Ellipsis aria-hidden="true"/></button>}
    </div>

    {dynamic.asking && control ? <StartQuestion choose={start => { void begin(start); }}/>
      : shown?.type === 'table' ? <TableGrid name={activeName} words={wordsIn} {...{ rows, style, people, tab }} view={shown} editable={Boolean(control)} add={addRow}
        text={table.text} write={(row, column, value, { base, before, typed }) => {
          select(table.id);
          // Verrouillé pendant la saisie, le tableau refuse par le même chemin, qui rend le texte.
          void lastControl.current?.edit(table.id, (_, now, fields) => chooseValue(now, base, { row, column }, value, before, fields), typed);
        }}/>
      : shown && group !== undefined ? <TableLanes text={table.text} rows={rows} style={style} group={group} view={shown} editable={Boolean(control)} scale={zoom} tab={tab}
        move={(row, value, seen) => { select(table.id); edit((_, now, fields) => chooseValue(now, seen, { row, column: group }, value, undefined, fields)); }}
        add={value => addRow(group, value)}/>
      : <>
        <div className="dynamic-table__numbers" aria-hidden="true">{rows.map((_, row) => row && !hidden.rows.has(row)
          ? <span key={row} style={{ top: ys[row], height: ys[row + 1] - ys[row] }}>{row}</span> : null)}</div>
        {!dynamic.asking && rows[0].map((head, column) => {
          if (hidden.columns.has(column)) return null;
          const kind = dynamic.columns[column]?.kind ?? 'text', Icon = kindIcons[kind], label = head.trim() || t('colonne {number}', { number: column + 1 });
          const direction = directions[column], Arrow = direction === 1 ? ArrowUp : direction === -1 ? ArrowDown : ArrowDownUp;
          return <Fragment key={column}><div className="dynamic-table__head" onContextMenu={openContext} style={{ left: xs[column + 1], top: ys[0], height: ys[1] - ys[0], ...stuck(column) }}>
            {control ? <>
              <button type="button" tabIndex={tab} data-kind-of={column} aria-haspopup="menu" aria-expanded={kinds === column} title={t('Type : {kind}', { kind: kindLabels[kind] })} aria-label={t('Type de {label} : {kind}', { label, kind: kindLabels[kind] })}
                onClick={() => { select(table.id); control.change(null); setKinds(kinds === column ? null : column); }}><Icon aria-hidden="true"/></button>
              <button type="button" tabIndex={tab} data-sorted={direction || undefined} title={direction === 1 ? t('Trier en ordre inverse') : t('Trier')}
                aria-label={direction === 1 ? t('Trier par {label}, ordre inverse', { label }) : t('Trier par {label}', { label })}
                onClick={() => { select(table.id); control.change(null); same(current => sortRows(current, column, direction === 1 ? -1 : 1)); }}><Arrow aria-hidden="true"/></button>
              {kinds === column && <ChoiceMenu label={t('Type de {label}', { label })} close={() => setKinds(null)} leave={() => document.querySelector<HTMLElement>(`[data-table="${table.id}"] [data-kind-of="${column}"]`)?.focus({ preventScroll: true })} choices={[...columnKinds.filter(value => extended || value === kind || legacyKinds.has(value) && legacyKinds.has(kind)).map(value => ({ id: value, label: kindLabels[value], current: value === kind, refused: value === kind ? undefined : misfitNotice(misfits(rows, column, value) || separated(table, rows, column, value)),
                run: () => { leave(); if (value !== kind) same(current => setColumnKind(current, column, value)); } })),
                ...(extended && (kind === 'choice' || kind === 'multi') ? [{ id: 'options', label: t('Régler les choix…'), run: () => setPanel({ options: column }) }] : [])]}/>}
            </> : <span title={t('Type : {kind}', { kind: kindLabels[kind] })}><Icon aria-hidden="true"/></span>}
          </div></Fragment>;
        })}
        {selection && control && !dynamic.asking && <ColumnMenu key={`colonne-${selection.anchor.column}`} {...{ table, selection, control, leave, same }}
          options={extended ? column => { control.change(null); setPanel({ options: column }); } : undefined} kinds={column => { control.change(null); setKinds(column); }}/>}
        {selection && control && <CellPicker key={`${selection.anchor.row}:${selection.anchor.column}`} {...{ table, dynamic, selection, control, people, leave }}/>}
      </>}
    {control && typeof panel === 'object' && panel && panel.options < rows[0].length && <ColumnOptions key={rows[0][panel.options]} {...{ rows, dynamic }} column={panel.options} close={() => setPanel(null)}
      change={change => edit((current, now, fields) => JSON.stringify(now[0]) === JSON.stringify(rows[0]) ? changeOptions(current, now, panel.options, change, fields) : t('Le tableau vient de changer. Réessayez.'))}/>}
    {control && panel === 'view' && shown && <ViewSettings name={activeName} {...{ rows, dynamic }} view={shown} change={setView} close={() => setPanel(null)}/>}
  </div>;
}

const legacyKinds: ReadonlySet<ColumnKind> = new Set(['text', 'choice', 'check', 'date', 'person']);
const misfitNotice = (count: number) => count ? plural(count, '{count} valeur ne se lirait plus', '{count} valeurs ne se liraient plus', { count }) : undefined;

/** Commandes d’une colonne, sous son nom choisi d’un clic. Le clavier reste au nom : taper le remplace, Alt+↓ entre dans le menu. */
function ColumnMenu({ table, selection, control, leave, same, kinds, options }: { options?: (column: number) => void; table: BoardObject; selection: TableCellSelection; control: TableCellsControl; leave: () => void;
  same: (next: (table: BoardObject) => TableContentChange | string) => void; kinds: (column: number) => void }) {
  const { anchor, focus, more, axis, chosen } = selection, { column } = anchor;
  if (!chosen || axis || more?.length || anchor.row || focus.row || focus.column !== column) return null;
  const { rows, cells, xs, hidden } = layoutTable(table, { x: 0, y: 0, width: table.w, height: table.h });
  const box = cells.find(cell => cell.row === 0 && cell.column === column);
  if (!box) return null;
  const count = rows[0].length, shown = xs.length - 1 - hidden.columns.size;
  // Un déplacement passe par-dessus les colonnes masquées.
  const beside = (step: 1 | -1) => { let to = column + step; while (hidden.columns.has(to)) to += step; return to >= 0 && to < count ? to : undefined; };
  const left = beside(-1), right = beside(1), full = tableAxisFull(table, 'column');
  const act = (next: (current: BoardObject) => TableContentChange | string | undefined) => { control.change(null); leave(); same(current => next(current) ?? {}); };
  const items = [
    { label: t('Changer le type'), run: () => kinds(column) },
    ...(options && ['choice', 'multi'].includes(dynamicStyleOf(table)?.columns[column]?.kind ?? '') ? [{ label: t('Régler les choix…'), run: () => options(column) }] : []),
    { label: t('Insérer une colonne à gauche'), off: full, run: () => act(current => insertTableLine(current, 'column', column)) },
    { label: t('Insérer une colonne à droite'), off: full, run: () => act(current => insertTableLine(current, 'column', column + 1)) },
    { label: t('Déplacer à gauche'), off: left === undefined, run: () => act(current => moveTableLine(current, 'column', column, left!)) },
    { label: t('Déplacer à droite'), off: right === undefined, run: () => act(current => moveTableLine(current, 'column', column, right! + 1)) },
    { label: t('Dupliquer la colonne'), off: full, run: () => act(current => duplicateTableLine(current, 'column', column)) },
    ...(control.views ? [{ label: t('Masquer la colonne'), off: shown < 2, run: () => act(current => hideTableLines(current, 'column', column)) }] : []),
    { label: t('Supprimer la colonne'), off: count < 2, run: () => act(current => removeTableLines(current, 'column', column)) },
  ];
  return <div className="dynamic-table__picker" data-testid="table-column-menu" role="group" aria-label={t('Colonne {label}', { label: rows[0][column].trim() || String(column + 1) })}
    // Dans la moitié droite, le menu s’étend vers la gauche : sur un téléphone, il sortirait de l’écran.
    style={{ top: box.y + box.height, ...(box.x + box.width / 2 > table.w / 2 ? { right: table.w - box.x - box.width, transformOrigin: '100% 0' } : { left: box.x }) }}
    onPointerDown={event => { event.stopPropagation(); event.preventDefault(); }} onKeyDown={event => walkChoices(event, () => { control.change(null); leave(); })}>
    {items.map(({ label, off, run }) => <button type="button" key={label} disabled={off} onClick={run}>{label}</button>)}
  </div>;
}

function StartQuestion({ choose }: { choose: (start: TableStart) => void }) {
  const [sent, setSent] = useState(false);
  const pick = (start: TableStart) => { setSent(true); choose(start); window.setTimeout(() => setSent(false), 4000); };
  return <div className="dynamic-table__start"><div role="group" aria-label={t('Commencer le tableau')} onPointerDown={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
    <h3>{t('Que voulez-vous suivre ici ?')}</h3>
    <div className="dynamic-table__starts">{starts.map(({ start, title, text }) => <button type="button" key={start} disabled={sent} onClick={() => pick(start)}><strong>{title}</strong><span>{text}</span></button>)}</div>
    <button type="button" className="dynamic-table__skip" disabled={sent} onClick={() => pick('skip')}>{t('Passer')}</button>
  </div></div>;
}

/** Cellule choisie seule, dont la colonne propose des valeurs. */
export function pickedCell(table: BoardObject, dynamic: DynamicStyle, selection: TableCellSelection): (TableCell & { kind: ColumnKind; text: string }) | undefined {
  const { anchor, focus, more, axis } = selection;
  const kind = dynamic.columns[anchor.column]?.kind;
  if (!kind || kind === 'text' || kind === 'paragraph' || kind === 'number' || kind === 'url' || !anchor.row || axis || more?.length || anchor.row !== focus.row || anchor.column !== focus.column) return;
  const text = layoutTable(table, { x: 0, y: 0, width: table.w, height: table.h }).rows[anchor.row]?.[anchor.column];
  return text === undefined ? undefined : { ...anchor, kind, text };
}

/** Valeurs proposées sous la cellule. Écrire dans la cellule reste possible : c’est ainsi qu’on ajoute un choix. */
function CellPicker({ table, dynamic, selection, control, people, leave }: { table: BoardObject; dynamic: DynamicStyle; selection: TableCellSelection; control: TableCellsControl; people: readonly string[]; leave: () => void }) {
  const abandoned = useRef(false);
  const cell = pickedCell(table, dynamic, selection);
  if (!cell || cell.kind === 'check') return null;
  const { row, column, kind, text } = cell;
  const { rows, cells } = layoutTable(table, { x: 0, y: 0, width: table.w, height: table.h });
  const box = cells.find(entry => entry.row === row && entry.column === column);
  if (!box) return null;
  const save = (value: string) => { void control.edit(table.id, (_, now, fields) => chooseValue(now, table.text, { row, column }, value, undefined, fields)); };
  const write = (value: string) => {
    if (value !== text) save(value);
    control.change({ id: table.id, anchor: { row, column }, focus: { row, column }, chosen: true });
  };
  /** Seule une date effacée exprès vide la cellule : un champ laissé vide, ou à moitié tapé, garde ce qu’elle contient. */
  const enterDay = ({ value, defaultValue, validity }: HTMLInputElement) => {
    const day = value ? wholeDay(value) : defaultValue && !validity.badInput ? '' : text;
    if (day !== undefined) write(day);
  };
  const label = rows[0][column].trim() || kindLabels[kind];
  const values = kind === 'choice' || kind === 'multi' ? columnChoices(rows, column, dynamic.columns[column]) : [...new Set([...people, ...columnChoices(rows, column)])];
  return <div className="dynamic-table__picker" data-testid="table-picker" role="group" aria-label={t('Valeurs de {label}', { label })} style={{ left: box.x, top: box.y + box.height }}
    onPointerDown={event => { event.stopPropagation(); if (!(event.target instanceof HTMLInputElement) && !(event.target instanceof HTMLLabelElement)) event.preventDefault(); }}
    onKeyDown={event => walkChoices(event, () => { control.change(null); leave(); })}>
    {kind === 'date' ? <input type="date" aria-label={label} defaultValue={/^\d{4}-\d{2}-\d{2}$/u.test(text) ? text : ''} max="9999-12-31"
      onKeyDown={event => { abandoned.current = event.key === 'Escape'; if (event.key === 'Enter') { event.preventDefault(); enterDay(event.currentTarget); } }}
      onBlur={event => { if (abandoned.current) return; const { value, validity } = event.currentTarget, day = value && validity.valid ? wholeDay(value) : undefined; if (day && day !== text) save(day); }}/>
      : kind === 'multi' ? <><OptionBoxes text={text} label={label} options={columnOptions(rows, column, dynamic.columns[column])} write={write}/><small>{t('Ou écrivez d’autres choix, séparés par une virgule.')}</small></>
      : <>{values.map(value => <button type="button" key={value} aria-pressed={value === choiceOf(text)} onClick={() => write(value)}>{value}</button>)}
        <small>{values.length ? t('Ou écrivez une autre valeur.') : t('Écrivez une première valeur.')}</small></>}
    {text && <button type="button" onClick={() => write('')}>{t('Effacer')}</button>}
  </div>;
}
