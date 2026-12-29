import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent, type Ref } from 'react';
import { ChevronsLeftRight, ChevronsUpDown, GripHorizontal, GripVertical, Plus } from 'lucide-react';
import { shapeRotationDegrees } from '../../server/shape-rotation.mjs';
import type { BoardObject } from '../model';
import { previewTable, settleTable } from '../table-size';
import { insertTableLine, moveTableLine, tableAxisFull, type TableAxis, type TableContentChange } from '../table-structure';
import { layoutTable, writeTableStyle, type TableCell } from '../table-style';
import { hiddenRuns, showTableLines } from '../table-view';
import type { TableCellsControl } from './table-cells-model';
import './table-tools.css';
import { t } from '../i18n/text.ts';

export interface HoveredCell extends TableCell { id: string }
export interface TableToolsHandle { hover: (cell: HoveredCell | null) => void }

const letter = (column: number) => String.fromCharCode(65 + column);
const place = (style: Record<string, string | number>) => style as CSSProperties;
/** Trait tiré : `line` le trait intérieur qui suit ce rang, ou un bord du tableau entier. */
type Pull = { axis: TableAxis; line: number } | { axis: TableAxis; edge: 'start' | 'end' };
type Drag = ({ kind: 'size'; pull: Pull } | { kind: 'move'; axis: TableAxis; index: number; to?: number }) & {
  pointer: number; x: number; y: number; moved: boolean; table: BoardObject; change?: TableContentChange;
};

/** Traits à tirer, « + » et poignées d’un tableau, posés sur le tableau peint au survol ou quand il est choisi. */
export default function TableTools({ handle, layer, objects, selectedIds, control, zoom, writable, preview, select, menu, context, open, placed }: {
  handle: Ref<TableToolsHandle>;
  layer: Ref<HTMLDivElement>;
  objects: readonly BoardObject[];
  selectedIds: readonly string[];
  control: TableCellsControl;
  zoom: () => number;
  writable: (table: BoardObject) => boolean;
  preview: (table: BoardObject | null, held?: BoardObject | null) => void;
  /** Avec `add`, le tableau s’ajoute à la sélection ou la quitte, comme au clic sur l’objet. */
  select: (id: string, add?: boolean) => void;
  /** Ouvre le menu du tableau sous une poignée, sa ligne ou sa colonne déjà choisie. */
  menu?: (id: string, button: HTMLElement) => void;
  /** Clic droit sur un trait, un bord ou un bouton : le menu que le tableau ouvre à cet endroit. */
  context?: (id: string, clientX: number, clientY: number) => void;
  /** Ouvre cette cellule à la saisie. */
  open: (id: string, cell: TableCell) => void;
  /** Le calque vient de changer de tableau ou de taille : le canevas le replace. */
  placed: () => void;
}) {
  const [hovered, setHovered] = useState<HoveredCell | null>(null);
  const [drag, showDrag] = useState<Drag | null>(null);
  // Deux mouvements peuvent arriver avant le rendu suivant : le geste se lit ici, l’état ne sert qu’à peindre.
  const live = useRef<Drag | null>(null);
  const setDrag = (next: Drag | null) => { live.current = next; showDrag(next); };
  const painted = useRef<BoardObject | null>(null);
  useImperativeHandle(handle, () => ({
    hover: next => setHovered(before => before?.id === next?.id && before?.row === next?.row && before?.column === next?.column ? before : next),
  }), []);
  const selection = control.selection;
  /** Ligne ou colonne demandée par « + », pas encore dans le tableau : la frappe attend ici, au lieu de choisir un outil. */
  const [born, setBorn] = useState<{ id: string; axis: TableAxis; index: number; /** Vrai dès que la ligne est calculée sur le tableau du moment. */ placed: { count?: number } } | null>(null);
  const latestBorn = useRef(born);
  latestBorn.current = born;
  const ahead = useRef<HTMLTextAreaElement>(null);
  /** La personne a fini d’écrire avant l’arrivée de la ligne : le texte s’y enregistrera sans la rouvrir. */
  const written = useRef(false);
  /** La ligne n’est pas venue : ce qui était tapé revient à la personne. */
  const abandonAhead = () => {
    const text = ahead.current?.value.trim();
    if (ahead.current) ahead.current.value = '';
    if (text) control.giveBack?.(text);
  };
  const leaveAhead = () => { if (ahead.current?.value.trim()) written.current = true; else setBorn(null); };
  const bornTable = born ? objects.find(object => object.id === born.id) : undefined;
  useLayoutEffect(() => {
    written.current = false;
    if (!ahead.current) return;
    ahead.current.value = '';
    ahead.current.focus({ preventScroll: true });
  }, [born]);
  useLayoutEffect(() => {
    if (!born) return;
    if (!bornTable) { abandonAhead(); return setBorn(null); }
    const { rows, hidden } = layoutTable(bornTable, { x: 0, y: 0, width: bornTable.w, height: bornTable.h });
    // Une ligne ajoutée au même instant par quelqu’un d’autre n’est pas celle-ci : la nôtre est calculée, et encore vide.
    const line = born.axis === 'row' ? rows[born.index] : rows.map(cells => cells[born.index]);
    if (born.placed.count === undefined || (born.axis === 'row' ? rows.length : rows[0].length) <= born.placed.count || !line || line.some(Boolean)) return;
    const typed = ahead.current?.value;
    setBorn(null);
    const shown = (count: number, masked: ReadonlySet<number>) => Math.max(0, Array.from({ length: count }, (_, rank) => rank).findIndex(rank => !masked.has(rank)));
    const cell = born.axis === 'row' ? { row: born.index, column: shown(rows[0].length, hidden.columns) } : { row: shown(rows.length, hidden.rows), column: born.index };
    if (written.current) { if (typed) void control.write(born.id, [{ ...cell, before: '', text: typed }]); return; }
    if (document.activeElement !== ahead.current && document.activeElement !== document.body) return;
    control.change({ id: born.id, anchor: cell, focus: cell, ...(typed ? { typed } : { chosen: true }) });
  }, [born, bornTable]);
  const id = drag?.table.id ?? hovered?.id ?? selection?.id ?? (selectedIds.length === 1 ? selectedIds[0] : undefined);
  const source = id === undefined ? undefined : objects.find(object => object.id === id);
  const table = source && writable(source) ? source : undefined;

  const release = () => {
    const held = painted.current;
    painted.current = null;
    if (held) preview(null, held);
  };
  const latest = useRef(release);
  latest.current = release;
  useEffect(() => {
    if (!drag) return;
    const stop = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      latest.current();
      setDrag(null);
    };
    window.addEventListener('keydown', stop, true);
    return () => window.removeEventListener('keydown', stop, true);
  }, [Boolean(drag)]);
  // Le tableau a changé de main ou disparu pendant le geste : rien ne reste affiché à sa place.
  useEffect(() => { if (drag && !table) { latest.current(); setDrag(null); } }, [!table]);
  useEffect(() => () => latest.current(), []);
  useLayoutEffect(() => { if (table) placed(); }, [table]);
  const waiting = born && <textarea key="ahead" ref={ahead} className="sr-only" tabIndex={-1} aria-label={t('Nom à venir')} inputMode="none" data-testid="table-typed-ahead"
    onBlur={leaveAhead} onKeyDown={event => {
      event.stopPropagation();
      if (event.nativeEvent.isComposing || !['Escape', 'Tab', 'Enter'].includes(event.key)) return;
      event.preventDefault();
      leaveAhead();
      select(born.id);
    }}/>;
  if (!table) return <>{waiting}</>;

  const shown = drag?.kind === 'size' && drag.change ? previewTable(table, settleTable(table, drag.change), writeTableStyle) : table;
  const { rows, style, columns, xs, ys, hidden } = layoutTable(shown, { x: 0, y: 0, width: shown.w, height: shown.h });
  const scale = zoom();
  const cell = hovered?.id === table.id ? hovered : selection?.id === table.id ? selection.anchor : undefined;
  const large = Math.min(shown.w / (columns - hidden.columns.size), shown.h / (rows.length - hidden.rows.size)) * scale;

  function start(event: PointerEvent<HTMLElement>, next: { kind: 'size'; pull: Pull } | { kind: 'move'; axis: TableAxis; index: number }) {
    event.stopPropagation();
    if (event.button !== 0 || !event.isPrimary) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({ ...next, pointer: event.pointerId, x: event.clientX, y: event.clientY, moved: false, table: table! });
  }

  function resized(pull: Pull, dx: number, dy: number, before: BoardObject): TableContentChange {
    const { widths, heights, hidden } = layoutTable(before, { x: 0, y: 0, width: before.w, height: before.h });
    const row = pull.axis === 'row';
    const list = row ? heights : widths, by = row ? dy : dx;
    const total = list.reduce((sum, size, index) => (row ? hidden.rows : hidden.columns).has(index) ? sum : sum + size, 0);
    const least = row ? 20 : 24;
    const next = 'line' in pull ? list.map((size, index) => index === pull.line ? Math.max(least, size + by) : size)
      : list.map(size => Math.max(least, size * Math.max(0, total + (pull.edge === 'end' ? by : -by)) / total));
    return { sizes: row ? { columns: widths, rows: next } : { columns: next, rows: heights },
      ...('edge' in pull && pull.edge === 'start' && { hold: row ? { bottom: true } : { right: true } }) };
  }

  function move(event: PointerEvent<HTMLElement>) {
    event.stopPropagation();
    const drag = live.current;
    if (!drag || event.pointerId !== drag.pointer) return;
    const screenX = event.clientX - drag.x, screenY = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(screenX, screenY) <= 3) return;
    const angle = -shapeRotationDegrees(table!) * Math.PI / 180;
    const scale = zoom();
    const dx = (screenX * Math.cos(angle) - screenY * Math.sin(angle)) / scale, dy = (screenX * Math.sin(angle) + screenY * Math.cos(angle)) / scale;
    if (drag.kind === 'size') {
      const change = resized(drag.pull, dx, dy, drag.table);
      // Quelqu’un d’autre peut écrire pendant le geste : on part toujours de son tableau, avec les tailles tirées.
      const next = previewTable(table!, settleTable(table!, change), writeTableStyle);
      painted.current = next;
      preview(next);
      setDrag({ ...drag, moved: true, change });
      return;
    }
    const lines = drag.axis === 'row' ? ys : xs;
    const at = (lines[drag.index] + lines[drag.index + 1]) / 2 + (drag.axis === 'row' ? dy : dx);
    // Amenée sur une voisine, la ligne prend sa place, d’un côté ou de l’autre.
    const over = Math.max(0, Math.min(lines.length - 2, lines.filter(line => line <= at).length - 1));
    const to = over > drag.index ? over + 1 : over;
    setDrag({ ...drag, moved: true, to });
  }

  function finish(event: PointerEvent<HTMLElement>) {
    if (event.type === 'pointerup') move(event);
    event.stopPropagation();
    const drag = live.current;
    if (!drag || event.pointerId !== drag.pointer) return;
    setDrag(null);
    const { id: tableId } = table!;
    if (event.type !== 'pointerup') return release();
    const add = event.shiftKey || event.ctrlKey || event.metaKey;
    if (drag.kind === 'move') {
      const { axis, index, to } = drag;
      if (!drag.moved && add && selectedIds.some(id => id !== tableId)) {
        select(tableId, true);
        control.change(null);
      } else if (!drag.moved) {
        const again = selection?.id === tableId && selection.axis === axis && (axis === 'row' ? selection.anchor.row : selection.anchor.column) === index;
        choose(axis, index);
        if (again) menu?.(tableId, event.currentTarget);
      } else if (to !== undefined && moveTableLine(table!, axis, index, to)) {
        control.change(null);
        const count = [rows.length, columns];
        void control.edit(tableId, (current, now) => now.length === count[0] && now[0].length === count[1] && moveTableLine(current, axis, index, to)
          || t('Le tableau vient de changer. Réessayez.'));
      }
      return;
    }
    if (!drag.moved || !drag.change) {
      release();
      select(tableId, add);
      control.change(null);
      return;
    }
    const { change } = drag;
    const held = painted.current;
    painted.current = null;
    void Promise.resolve(control.edit(tableId, (_, now) => now.length === change.sizes!.rows.length && now[0].length === change.sizes!.columns.length
      ? change : t('Le tableau vient de changer. Réessayez.'))).finally(() => preview(null, held));
  }

  /** Un clic choisit la ligne ou la colonne ; un second, ou le clic droit, ouvre ses commandes. */
  function choose(axis: TableAxis, index: number) {
    const line = axis === 'row' ? { anchor: { row: index, column: 0 }, focus: { row: index, column: columns - 1 } }
      : { anchor: { row: 0, column: index }, focus: { row: rows.length - 1, column: index } };
    select(table!.id);
    control.change({ id: table!.id, axis, ...line });
  }

  const gestures = { onPointerMove: move, onPointerUp: finish, onPointerCancel: finish, onLostPointerCapture: finish };
  function insert(axis: TableAxis, index: number) {
    select(table!.id);
    control.change(null);
    abandonAhead();
    const asked: NonNullable<typeof born> = { id: table!.id, axis, index, placed: {} };
    setBorn(asked);
    let refused = false;
    void Promise.resolve(control.edit(table!.id, (current, now) => {
      asked.placed.count = axis === 'row' ? now.length : now[0].length;
      refused = tableAxisFull(current, axis);
      return refused ? t('Ce tableau a atteint sa taille maximale.') : insertTableLine(current, axis, index);
    })).finally(() => {
      // Refusée, la ligne n’arrivera pas : le clavier revient au tableau.
      window.setTimeout(() => { if (latestBorn.current !== asked) return; abandonAhead(); setBorn(null); }, refused || asked.placed.count === undefined ? 0 : 3000);
    });
  }
  /** Deux clics sur un trait visaient la cellule d’à côté : elle s’ouvre. `at` : place du trait ; `from` : son début. */
  function openBeside(event: MouseEvent<HTMLElement>, axis: TableAxis, at: number, from: number) {
    event.stopPropagation();
    const { offsetX, offsetY } = event.nativeEvent, { offsetWidth, offsetHeight } = event.currentTarget;
    const [across, along] = axis === 'column' ? [offsetX - offsetWidth / 2, offsetY] : [offsetY - offsetHeight / 2, offsetX];
    const rank = (lines: readonly number[], place: number) => Math.max(0, Math.min(lines.length - 2, lines.filter(line => line <= place).length - 1));
    const column = rank(xs, axis === 'column' ? at + across : from + along), row = rank(ys, axis === 'column' ? from + along : at + across);
    const merge = style.merges.find(merge => merge.row <= row && row < merge.row + merge.rows && merge.column <= column && column < merge.column + merge.columns);
    open(table!.id, merge ? { row: merge.row, column: merge.column } : { row, column });
  }
  /** Parties d’un trait intérieur que n’interrompt aucune fusion. */
  function runs(axis: TableAxis, line: number) {
    const count = axis === 'column' ? rows.length : columns;
    const found: [number, number][] = [];
    for (let index = 0; index < count; index++) {
      const inside = style.merges.some(merge => axis === 'column'
        ? merge.column < line && line < merge.column + merge.columns && merge.row <= index && index < merge.row + merge.rows
        : merge.row < line && line < merge.row + merge.rows && merge.column <= index && index < merge.column + merge.columns);
      if (inside) continue;
      const last = found[found.length - 1];
      if (last?.[1] === index) last[1]++;
      else found.push([index, index + 1]);
    }
    return found;
  }

  const lines = (['column', 'row'] as const).flatMap(axis => Array.from({ length: (axis === 'column' ? columns : rows.length) - 1 }, (_, index) => {
    // Le trait d’un rang masqué se confond avec le précédent, ou avec le bord.
    const at = axis === 'column' ? xs : ys, masked = axis === 'column' ? hidden.columns : hidden.rows;
    return masked.has(index) || at[index + 1] >= at[at.length - 1] ? [] : runs(axis, index + 1).map(([from, to]) => <div key={`${axis}${index}:${from}`} className="table-tools__line" data-axis={axis} data-testid={`table-line-${axis}-${index}`}
      data-active={drag?.kind === 'size' && 'line' in drag.pull && drag.pull.axis === axis && drag.pull.line === index || undefined}
      style={place(axis === 'column' ? { '--at': xs[index + 1], '--from': ys[from], '--size': ys[to] - ys[from] } : { '--at': ys[index + 1], '--from': xs[from], '--size': xs[to] - xs[from] })}
      onPointerDown={event => start(event, { kind: 'size', pull: { axis, line: index } })} onDoubleClick={event => openBeside(event, axis, at[index + 1], (axis === 'column' ? ys : xs)[from])} {...gestures}/>);
  }));
  const borders = ([['column', 'start'], ['column', 'end'], ['row', 'start'], ['row', 'end']] as const).map(([axis, edge]) =>
    <div key={`${axis}-${edge}`} className="table-tools__line" data-axis={axis} data-edge data-testid={`table-edge-${axis}-${edge}`}
      style={place({ '--at': edge === 'start' ? 0 : axis === 'column' ? shown.w : shown.h, '--from': 0, '--size': axis === 'column' ? shown.h : shown.w })}
      onPointerDown={event => start(event, { kind: 'size', pull: { axis, edge } })} onDoubleClick={event => openBeside(event, axis, edge === 'start' ? 0 : axis === 'column' ? shown.w : shown.h, 12 / scale)} {...gestures}/>);

  // Le milieu d’un côté appartient au point de départ des connecteurs : un bouton qui y tomberait se décale.
  const beside = (at: number, axis: TableAxis) => selectedIds.includes(table.id)
    && Math.abs(at - (axis === 'column' ? shown.w : shown.h) / 2) * scale < 20 ? at + 20 / scale : at;
  const masks = (['column', 'row'] as const).flatMap(axis => hiddenRuns(axis === 'column' ? hidden.columns : hidden.rows).map(ranks => ({ axis, ranks })));
  const reveals = !control.views ? [] : masks.map(({ axis, ranks }) => {
    const Icon = axis === 'column' ? ChevronsLeftRight : ChevronsUpDown;
    const name = (rank: number) => axis === 'column' ? letter(rank) : String(rank + 1), [first] = ranks, last = ranks[ranks.length - 1];
    const label = axis === 'column' ? ranks.length > 1 ? t('Afficher les colonnes {first} à {last}', { first: name(first), last: name(last) }) : t('Afficher la colonne {name}', { name: name(first) })
      : ranks.length > 1 ? t('Afficher les lignes {first} à {last}', { first: name(first), last: name(last) }) : t('Afficher la ligne {name}', { name: name(first) });
    return <button type="button" key={`mask-${axis}${first}`} className="table-tools__add" data-axis={axis} data-hidden tabIndex={-1} style={place({ '--at': (axis === 'column' ? xs : ys)[first] })}
      title={label} aria-label={label} onClick={() => {
        select(table.id);
        control.change(null);
        const { points } = table;
        void control.edit(table.id, current => JSON.stringify(current.points) === JSON.stringify(points) ? showTableLines(current, axis, ranks) : t('Le tableau vient de changer. Réessayez.'));
      }}><Icon aria-hidden="true"/></button>;
  });
  const adders = (['column', 'row'] as const).filter(axis => !tableAxisFull(table, axis)).flatMap(axis => {
    const count = axis === 'column' ? columns : rows.length, at = axis === 'column' ? xs : ys;
    const near = cell && (axis === 'column' ? cell.column : cell.row);
    return [
      ...(near === undefined || large < 24 ? [] : [near, near + 1].filter(line => line > 0 && line < count && !masks.some(mask => mask.axis === axis && Math.abs(at[mask.ranks[0]] - at[line]) * scale < 20)).map(line =>
        <button type="button" key={`${axis}${line}`} className="table-tools__add" data-axis={axis} tabIndex={-1} style={place({ '--at': beside(at[line], axis) })}
          aria-label={axis === 'column' ? t('Insérer une colonne entre {before} et {after}', { before: letter(line - 1), after: letter(line) })
            : t('Insérer une ligne entre {before} et {after}', { before: line, after: line + 1 })} onClick={() => insert(axis, line)}><Plus aria-hidden="true"/></button>)),
      <button type="button" key={`${axis}-end`} className="table-tools__add" data-axis={axis} data-end tabIndex={-1} style={place({ '--w': shown.w, '--h': shown.h })}
        aria-label={axis === 'column' ? t('Ajouter une colonne à droite') : t('Ajouter une ligne en bas')} onClick={() => insert(axis, count)}><Plus aria-hidden="true"/></button>,
    ];
  });
  const grips = !cell || large < 24 ? [] : (['column', 'row'] as const).map(axis => {
    const index = drag?.kind === 'move' && drag.axis === axis ? drag.index : axis === 'column' ? cell.column : cell.row;
    const at = axis === 'column' ? xs : ys;
    if (at[index + 1] === undefined) return null;
    const Icon = axis === 'column' ? GripHorizontal : GripVertical;
    return <button type="button" key={axis} className="table-tools__grip" data-axis={axis} tabIndex={-1} style={place({ '--at': beside((at[index] + at[index + 1]) / 2, axis) })}
      aria-pressed={selection?.id === table.id && selection.axis === axis && (axis === 'column' ? selection.anchor.column : selection.anchor.row) === index}
      aria-label={axis === 'column' ? t('Colonne {letter}', { letter: letter(index) }) : t('Ligne {number}', { number: index + 1 })} onPointerDown={event => start(event, { kind: 'move', axis, index })} {...gestures}
      onContextMenu={event => { event.preventDefault(); event.stopPropagation(); if (!drag) { choose(axis, index); menu?.(table.id, event.currentTarget); } }}><Icon aria-hidden="true"/></button>;
  });
  const pulled = drag?.kind === 'size' && drag.change ? drag.pull : undefined;
  const value = pulled && Math.round('line' in pulled ? (pulled.axis === 'column' ? xs : ys)[pulled.line + 1] - (pulled.axis === 'column' ? xs : ys)[pulled.line]
    : pulled.axis === 'column' ? shown.w : shown.h);
  const drop = drag?.kind === 'move' && drag.to !== undefined ? { axis: drag.axis, at: (drag.axis === 'column' ? xs : ys)[drag.to] } : undefined;

  // Caché jusqu’à ce que le canevas l’ait posé : au coin de l’écran, ses traits prendraient le second clic d’un double-clic.
  return <>{waiting}<div key={table.id} className="table-tools" data-yields-pinch="" ref={layer} data-table={table.id} data-testid="table-tools" data-dragging={drag ? drag.kind : undefined} style={{ width: shown.w, height: shown.h, visibility: 'hidden' }}
    onContextMenu={context && (event => { event.preventDefault(); if (!live.current) context(table.id, event.clientX, event.clientY); })}
    onPointerLeave={event => { if (!drag && event.relatedTarget instanceof Element && !(event.relatedTarget instanceof HTMLCanvasElement)) setHovered(null); }}>
    {large >= 12 && lines}{borders}
    {drag?.kind !== 'size' && <>{adders}{reveals}{grips}</>}
    {drop && <div className="table-tools__drop" data-axis={drop.axis} style={place({ '--at': drop.at })}/>}
    {pulled && <output className="table-tools__value" style={place('line' in pulled
      ? pulled.axis === 'column' ? { '--x': xs[pulled.line + 1], '--y': 0 } : { '--x': 0, '--y': ys[pulled.line + 1] }
      : { '--x': pulled.edge === 'end' && pulled.axis === 'column' ? shown.w : 0, '--y': pulled.edge === 'end' && pulled.axis === 'row' ? shown.h : 0 })}>{value} px</output>}
  </div></>;
}
