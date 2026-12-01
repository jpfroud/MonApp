import { useEffect, useId, useLayoutEffect, useRef, useState, type Dispatch, type FormEvent, type RefObject, type SetStateAction } from 'react';
import type { TableRowLayout } from '../server/table-row-layout.mjs';
import { buildTimeline, calendarDate, formatTimelineDate, parseCalendarDay, timelineCardRange, timelineWindow, type TimelineRange, type TimelineScale } from './timeline';
import { drawTimelineConnections } from './timeline-connections';
import TableRowRelations, { type TableRelationChange } from './TableRowRelations';

type Column = { id: number; label: string; kind: 'text' | 'decimal' | 'date' };
type Props = {
  rows: string[][]; visibleRows: number[]; columns: Column[]; rowLayout?: TableRowLayout; editDates?: EditDates;
  editRelations?: { generation: number; ready: boolean; change: TableRelationChange };
  settings: TableTimelineSettings; setSettings: Dispatch<SetStateAction<TableTimelineSettings>>;
};
type Row = { id: string | number; title: string; order: number; index: number; type: 'card'; cardStartDate: string | null; cardDueDate: string | null };
type VisibleLink = { from: { row: Row; index: number }; to: { row: Row; index: number } };

const pageSize = 24;
const scales: Record<TimelineScale, string> = { week: 'Semaine', month: 'Mois', quarter: 'Trimestre' };

export type TableTimelineSettings = {
  titleId: number | null; startId: number | null; endId?: number | null; scale: TimelineScale; anchor: number | null;
};
export const defaultTableTimelineSettings: TableTimelineSettings = {
  titleId: null, startId: null, scale: 'month', anchor: null,
};

export function tableTimelineColumns(columns: Column[], { titleId, startId, endId }: TableTimelineSettings) {
  const dates = columns.filter(column => column.kind === 'date');
  const title = columns.find(column => column.id === titleId) ?? columns.find(column => column.kind !== 'date') ?? columns[0];
  const start = dates.find(column => column.id === startId) ?? dates[0];
  const ends = dates.filter(column => column.id !== start?.id);
  const end = endId === undefined ? ends[0] : ends.find(column => column.id === endId);
  return { dates, title, start, ends, end };
}

function rangeLabel(range: TimelineRange) {
  const beginning = formatTimelineDate(range.startDay);
  return range.startDay === range.endDay ? beginning : beginning + ' – ' + formatTimelineDate(range.endDay);
}

export type TableTimelineDateEdit = {
  index: number;
  rowId: Row['id'];
  before: string[];
  startId: number;
  endId: number | null;
  start: string;
  end: string;
};
type EditDates = { ready: boolean; change: (edit: TableTimelineDateEdit) => boolean };

export function tableTimelineDatesAreValid(start: string, end: string) {
  return !start && !end || timelineCardRange({ cardStartDate: start || null, cardDueDate: end || null }) !== null;
}

function TableTimelineDateForm({ rows, entries, start, end, editDates }: {
  rows: string[][];
  entries: Row[];
  start: { id: number; column: number };
  end: { id: number; column: number } | null;
  editDates: EditDates;
}) {
  type DateDraft = TableTimelineDateEdit & { initialStart: string; initialEnd: string };
  const [draft, setDraft] = useState<DateDraft>();
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const openButton = useRef<HTMLButtonElement>(null);
  const rowChoice = useRef<HTMLSelectElement>(null);
  const reload = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const editorId = useId();
  const editing = !!draft;
  const found = draft && entries.find(row => row.id === draft.rowId);
  const target = found && (typeof found.id === 'string' || rows[found.index] === draft?.before) ? found : undefined;
  const stale = !!draft && (target?.index !== draft.index || rows[draft.index] !== draft.before
    || draft.startId !== start.id || draft.endId !== (end?.id ?? null));
  const controlsDisabled = !editDates.ready || stale;
  const changed = !!draft && (draft.start !== draft.initialStart || draft.end !== draft.initialEnd);

  useLayoutEffect(() => {
    if (editing) rowChoice.current?.focus();
    else if (restoreFocus.current) {
      restoreFocus.current = false;
      openButton.current?.focus();
    }
  }, [editing]);

  useLayoutEffect(() => {
    if (stale) (reload.current?.disabled ? rowChoice.current : reload.current)?.focus();
  }, [stale]);

  function choose({ index, id }: Row) {
    const before = rows[index];
    const startValue = before[start.column].trim();
    const endValue = end ? before[end.column].trim() : '';
    const initialStart = parseCalendarDay(startValue) === null ? '' : startValue;
    const initialEnd = parseCalendarDay(endValue) === null ? '' : endValue;
    setDraft({ index, rowId: id, before, startId: start.id, endId: end?.id ?? null, start: initialStart, end: initialEnd, initialStart, initialEnd });
    setError('');
    setNotice('');
  }

  function close() {
    restoreFocus.current = true;
    setDraft(undefined);
    setError('');
  }

  function update(patch: Partial<Pick<DateDraft, 'start' | 'end'>>) {
    setDraft(current => current && { ...current, ...patch });
    setError('');
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || controlsDisabled || !changed) return;
    if (!tableTimelineDatesAreValid(draft.start, draft.end)) {
      setError('La date de début doit précéder ou égaler la date de fin. Vérifiez les deux dates.');
      return;
    }
    const startValue = draft.start === draft.initialStart ? draft.before[start.column] : draft.start;
    const endValue = end && draft.end === draft.initialEnd ? draft.before[end.column] : draft.end;
    const { index, rowId, before, startId, endId } = draft;
    if (!editDates.change({ index, rowId, before, startId, endId, start: startValue, end: endValue })) {
      setError('Les dates ont changé. Actualisez la ligne avant de réessayer.');
      return;
    }
    close();
    setNotice('Dates appliquées au brouillon.');
  }

  return <div className="table-timeline-date-edit">
    <button ref={openButton} className="button button-secondary" type="button" aria-expanded={editing}
      aria-controls={editing ? editorId : undefined} disabled={!editDates.ready || entries.length === 0 || editing}
      onClick={() => choose(entries[0])}>Modifier les dates</button>
    {notice && <p className="field-hint" role="status">{notice}</p>}
    {draft && <form id={editorId} className="table-timeline-date-form" aria-label="Modifier les dates d’une ligne" onSubmit={submit}
      onKeyDown={event => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          close();
        }
      }}>
      <div className="table-editor-view table-timeline-date-fields">
        <label>Ligne à planifier<select ref={rowChoice} value={target?.index ?? ''} disabled={!editDates.ready}
          onChange={event => {
            const index = Number(event.currentTarget.value);
            const row = entries.find(entry => entry.index === index);
            if (row) choose(row);
          }}>
          {!target && <option value="" disabled>Choisir une ligne</option>}
          {entries.map(row => <option key={row.id} value={row.index}>{row.title} · ligne {row.index + 1}</option>)}
        </select></label>
        <label>Début de la période<input type="date" min="0001-01-01" max="9999-12-31" value={draft.start}
          disabled={controlsDisabled} onChange={event => update({ start: event.currentTarget.value })}/></label>
        {end && <label>Fin de la période<input type="date" min="0001-01-01" max="9999-12-31" value={draft.end}
          disabled={controlsDisabled} onChange={event => update({ end: event.currentTarget.value })}/></label>}
      </div>
      {stale && <div className="table-timeline-date-stale" role="status">
        <p>La ligne ou les champs ont changé depuis l’ouverture de ce formulaire.</p>
        <button ref={reload} className="button button-secondary" type="button" disabled={!target || !editDates.ready}
          onClick={() => target && choose(target)}>Actualiser les dates de la ligne</button>
      </div>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="table-editor-actions">
        <button className="button button-primary" type="submit" disabled={!changed || controlsDisabled}>Appliquer au brouillon</button>
        <button className="text-button" type="button" disabled={controlsDisabled || !draft.start && !draft.end}
          onClick={() => update({ start: '', end: '' })}>Effacer les dates</button>
        <button className="text-button" type="button" onClick={close}>Annuler</button>
      </div>
    </form>}
  </div>;
}

function TableTimelineConnections({ list, links }: { list: RefObject<HTMLUListElement | null>; links: readonly VisibleLink[] }) {
  const surface = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const canvas = surface.current;
    const items = list.current;
    if (!canvas || !items) return;
    const bars = [...items.querySelectorAll('.table-timeline-bar')];
    const draw = () => {
      const bounds = canvas.getBoundingClientRect();
      const positions = bars.map(bar => bar.getBoundingClientRect());
      drawTimelineConnections(canvas, links.map(({ from, to }) => {
        const source = positions[from.index];
        const target = positions[to.index];
        return {
          from: { x: source.right - bounds.left, y: source.top + source.height / 2 - bounds.top },
          to: { x: target.left - bounds.left, y: target.top + target.height / 2 - bounds.top },
        };
      }));
    };
    draw();
    const resize = new ResizeObserver(draw);
    resize.observe(canvas);
    for (const item of items.children) resize.observe(item);
    return () => resize.disconnect();
  }, [links, list]);
  return <canvas className="table-timeline-connections" ref={surface} aria-hidden="true"/>;
}

export default function TableTimeline({ rows, visibleRows, columns, rowLayout, editDates, editRelations, settings, setSettings }: Props) {
  const { scale, anchor } = settings;
  const [page, setPage] = useState(1);
  const [unscheduledLimit, setUnscheduledLimit] = useState(pageSize);
  const list = useRef<HTMLUListElement>(null);

  const { dates, title, start, ends, end } = tableTimelineColumns(columns, settings);

  const labelColumn = title ? columns.indexOf(title) : -1;
  const startColumn = start ? columns.indexOf(start) : -1;
  const endColumn = end ? columns.indexOf(end) : -1;
  const entries = labelColumn < 0 || startColumn < 0 ? [] : visibleRows.map((index, order): Row => ({
    id: rowLayout?.ids[index - 1] ?? index, title: rows[index][labelColumn].trim() || 'Ligne ' + (index + 1), order, index, type: 'card',
    cardStartDate: rows[index][startColumn].trim() || null, cardDueDate: endColumn < 0 ? null : rows[index][endColumn].trim() || null,
  }));
  const firstRange = entries.map(timelineCardRange).find(range => range !== null);
  const initialDay = firstRange?.startDay ?? parseCalendarDay(new Date().toISOString().slice(0, 10)) ?? 0;
  useEffect(() => {
    if (startColumn >= 0 && anchor === null) {
      setSettings(current => current.anchor === null ? { ...current, anchor: initialDay } : current);
    }
  }, [startColumn, anchor, initialDay, setSettings]);

  useLayoutEffect(() => {
    setPage(1);
  }, [settings]);

  if (!start || !title) return <p className="panel-empty">Choisissez le type Date pour une colonne de la grille.</p>;
  const date = anchor ?? initialDay;
  const window = timelineWindow(date, scale);
  if (!window) return null;
  const { columns: ticks, rows: displayed, unscheduled, outsideCount } = buildTimeline(entries, window, scale);
  displayed.sort((left, right) => left.card.order - right.card.order);
  const pageCount = Math.max(1, Math.ceil(displayed.length / pageSize));
  const activePage = Math.min(page, pageCount);
  const from = (activePage - 1) * pageSize;
  const pageRows = displayed.slice(from, from + pageSize);
  const positions = new Map(pageRows.map(({ card: row }, index) => [row.id, { row, index }]));
  const links = rowLayout?.edges.flatMap(([source, target]) => {
    const from = positions.get(source);
    const to = positions.get(target);
    return from && to ? [{ from, to }] : [];
  }) ?? [];
  const previous = timelineWindow(date, scale, -1);
  const next = timelineWindow(date, scale, 1);
  function showDay(value: number | null) {
    setSettings(current => ({ ...current, anchor: value }));
  }

  return <section className="table-timeline" aria-label="Chronologie des lignes">
    <div className="table-editor-view" role="group" aria-label="Champs de la chronologie">
      <label>Titre des lignes<select value={title.id} onChange={event => setSettings({ ...settings, titleId: Number(event.currentTarget.value) })}>
        {columns.map(column => <option key={column.id} value={column.id}>{column.label}</option>)}
      </select></label>
      <label>Date de début<select value={start.id} onChange={event => setSettings({ ...settings, startId: Number(event.currentTarget.value), anchor: null })}>
        {dates.map(column => <option key={column.id} value={column.id}>{column.label}</option>)}
      </select></label>
      <label>Date de fin<select value={end?.id ?? ''} onChange={event => setSettings({ ...settings,
        endId: event.currentTarget.value === '' ? null : Number(event.currentTarget.value), anchor: null,
      })}>
        <option value="">Date unique</option>
        {ends.map(column => <option key={column.id} value={column.id}>{column.label}</option>)}
      </select></label>
    </div>
    <div className="table-timeline-controls">
      <label>Échelle<select value={scale} onChange={event => setSettings({ ...settings, scale: event.currentTarget.value as TimelineScale })}>
        {Object.entries(scales).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select></label>
      <label>Aller à la date<input type="date" min="0001-01-01" max="9999-12-31" value={calendarDate(date) ?? ''}
        onChange={event => { const day = parseCalendarDay(event.currentTarget.value); if (day !== null) showDay(day); }}/></label>
      <div className="button-row" aria-label="Période affichée">
        <button type="button" className="button button-secondary" disabled={!previous} onClick={() => showDay(previous?.startDay ?? null)}>Précédente</button>
        <button type="button" className="button button-secondary" disabled={!next} onClick={() => showDay(next?.startDay ?? null)}>Suivante</button>
      </div>
    </div>
    <p className="table-timeline-period" aria-live="polite">{rangeLabel(window)}</p>
    {editDates && <TableTimelineDateForm rows={rows} entries={entries} start={{ id: start.id, column: startColumn }}
      end={end ? { id: end.id, column: endColumn } : null} editDates={editDates}/>}
    {editRelations && pageRows.length > 1 && <TableRowRelations key={editRelations.generation} rows={rows} layout={rowLayout} editable={editRelations.ready}
      candidates={pageRows.map(({ card }) => ({ index: card.index - 1, label: `Ligne ${card.index} · ${card.title}` }))}
      onChange={editRelations.change}/>}
    {displayed.length > 0 ? <div className="table-timeline-scroll" tabIndex={0} role="region" aria-label="Périodes des lignes">
      <div className="table-timeline-axis">
        <div className="table-timeline-row table-timeline-ruler" aria-hidden="true">
          <span>Ligne</span>
          <div className="table-timeline-track">
            {ticks.map(tick => <span key={tick.startDay} style={{ insetInlineStart: tick.leftPercent + '%', width: tick.widthPercent + '%' }}>
              {tick.label}
            </span>)}
          </div>
        </div>
        <div className="table-timeline-body">
          <ul className="table-timeline-list" ref={list} aria-label="Lignes dans cette période">
            {pageRows.map(row => <li className="table-timeline-row" key={row.card.id}>
              <div className="table-timeline-name"><strong>{row.card.title}</strong><span className="table-timeline-dates">{rangeLabel(row)}</span></div>
              <div className="table-timeline-track" aria-hidden="true">
                {ticks.map(tick => <span key={tick.startDay} className="table-timeline-tick" style={{ insetInlineStart: tick.leftPercent + '%' }}/>)}
                <span className="table-timeline-bar" data-clipped-start={row.clippedStart || undefined} data-clipped-end={row.clippedEnd || undefined}
                  style={{ insetInlineStart: row.leftPercent + '%', width: row.widthPercent + '%' }}/>
              </div>
            </li>)}
          </ul>
          {!!links.length && <TableTimelineConnections list={list} links={links}/>}
        </div>
      </div>
    </div> : <p className="panel-empty">Aucune ligne dans cette période.</p>}
    {pageCount > 1 && <nav className="button-row" aria-label="Pages de la chronologie">
      <button type="button" className="button button-secondary" disabled={activePage <= 1} onClick={() => setPage(activePage - 1)}>Page précédente</button>
      <span>Page {activePage} / {pageCount}</span>
      <button type="button" className="button button-secondary" disabled={activePage >= pageCount} onClick={() => setPage(activePage + 1)}>Page suivante</button>
    </nav>}
    {!!links.length && <details className="table-timeline-dependencies">
      <summary>Dépendances visibles ({links.length})</summary>
      <ul aria-label="Dépendances visibles">
        {links.map(({ from, to }) => <li key={from.row.id + ':' + to.row.id}>
          <bdi>{from.row.title}</bdi> précède <bdi>{to.row.title}</bdi>
        </li>)}
      </ul>
    </details>}
    {outsideCount > 0 && <p className="field-hint">Hors période · {outsideCount}</p>}
    {unscheduled.length > 0 && <details className="table-timeline-unscheduled">
      <summary>Sans période valide · {unscheduled.length}</summary>
      <ul>{unscheduled.slice(0, unscheduledLimit).map(row => <li key={row.id}>{row.title}</li>)}</ul>
      {unscheduled.length > unscheduledLimit && <button className="button button-secondary" type="button"
        onClick={() => setUnscheduledLimit(current => current + pageSize)}>Afficher les lignes suivantes</button>}
    </details>}
  </section>;
}
