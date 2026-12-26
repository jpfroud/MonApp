import { useEffect, useId, useLayoutEffect, useRef, useState, useCallback, type Dispatch, type FormEvent, type PointerEvent, type RefObject, type SetStateAction } from 'react';
import type { TableRowLayout } from '../server/table-row-layout.mjs';
import { buildTimeline, calendarDate, formatTimelineDate, parseCalendarDay, resizeTimelineRange, timelineCardRange, timelineWindow, type TimelineRange, type TimelineRow, type TimelineScale } from './timeline';
import { drawTimelineConnections } from './timeline-connections';
import TableRowRelations, { type TableRelationChange } from './TableRowRelations';
import { t, tc } from './i18n/text.ts';
import { rich } from './i18n/rich';

type Column = { id: number; label: string; kind: 'text' | 'decimal' | 'date'; fieldId?: string };
type Props = {
  rows: string[][]; visibleRows: number[]; columns: Column[]; rowLayout?: TableRowLayout; editDates?: EditDates;
  editRelations?: { generation: number; ready: boolean; change: TableRelationChange };
  settings: TableTimelineSettings; setSettings: Dispatch<SetStateAction<TableTimelineSettings>>;
};
type Row = { id: string | number; title: string; order: number; index: number; type: 'card'; cardStartDate: string | null; cardDueDate: string | null };
type VisibleLink = { from: { row: Row; index: number }; to: { row: Row; index: number } };

const pageSize = 24;
const scales: Record<TimelineScale, string> = { week: t('Semaine'), month: t('Mois'), quarter: t('Trimestre') };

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
export type TableTimelineResizeAnchor = { watch: object; revision: number; connection: WebSocket; scope: string };
type ResizeEdge = 'start' | 'end';
type EditDates = {
  ready: boolean;
  change: (edit: TableTimelineDateEdit) => boolean;
  resize?: {
    fields: readonly { id: string; kind: Column['kind'] }[];
    rowIds?: readonly string[];
    readAnchor: () => TableTimelineResizeAnchor | undefined;
  };
};
type ResizeGesture = {
  edge: ResizeEdge;
  target: TableTimelineDateEdit;
  dateFields: [string, string];
  anchor: TableTimelineResizeAnchor;
  range: TimelineRange;
  window: TimelineRange;
  pointerId: number;
  x: number;
  direction: number;
  track: HTMLElement;
  trackBounds: DOMRect;
  handle: HTMLElement;
};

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
      setError(t('La date de début doit précéder ou égaler la date de fin. Vérifiez les deux dates.'));
      return;
    }
    const startValue = draft.start === draft.initialStart ? draft.before[start.column] : draft.start;
    const endValue = end && draft.end === draft.initialEnd ? draft.before[end.column] : draft.end;
    const { index, rowId, before, startId, endId } = draft;
    if (!editDates.change({ index, rowId, before, startId, endId, start: startValue, end: endValue })) {
      setError(t('Les dates ont changé. Actualisez la ligne avant de réessayer.'));
      return;
    }
    close();
    setNotice(t('Dates appliquées au brouillon.'));
  }

  return <div className="table-timeline-date-edit">
    <button ref={openButton} className="button button-secondary" type="button" aria-expanded={editing}
      aria-controls={editing ? editorId : undefined} disabled={!editDates.ready || entries.length === 0 || editing}
      onClick={() => choose(entries[0])}>{t('Modifier les dates')}</button>
    {notice && <p className="field-hint" role="status">{notice}</p>}
    {draft && <form id={editorId} className="table-timeline-date-form" aria-label={t('Modifier les dates d’une ligne')} onSubmit={submit}
      onKeyDown={event => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          close();
        }
      }}>
      <div className="table-editor-view table-timeline-date-fields">
        <label>{t('Ligne à planifier')}<select ref={rowChoice} value={target?.index ?? ''} disabled={!editDates.ready}
          onChange={event => {
            const index = Number(event.currentTarget.value);
            const row = entries.find(entry => entry.index === index);
            if (row) choose(row);
          }}>
          {!target && <option value="" disabled>{t('Choisir une ligne')}</option>}
          {entries.map(row => <option key={row.id} value={row.index}>{t('{title} · ligne {number}', { title: row.title, number: row.index + 1 })}</option>)}
        </select></label>
        <label>{t('Début de la période')}<input type="date" min="0001-01-01" max="9999-12-31" value={draft.start}
          disabled={controlsDisabled} onChange={event => update({ start: event.currentTarget.value })}/></label>
        {end && <label>{t('Fin de la période')}<input type="date" min="0001-01-01" max="9999-12-31" value={draft.end}
          disabled={controlsDisabled} onChange={event => update({ end: event.currentTarget.value })}/></label>}
      </div>
      {stale && <div className="table-timeline-date-stale" role="status">
        <p>{t('La ligne ou les champs ont changé depuis l’ouverture de ce formulaire.')}</p>
        <button ref={reload} className="button button-secondary" type="button" disabled={!target || !editDates.ready}
          onClick={() => target && choose(target)}>{t('Actualiser les dates de la ligne')}</button>
      </div>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="table-editor-actions">
        <button className="button button-primary" type="submit" disabled={!changed || controlsDisabled}>{t('Appliquer au brouillon')}</button>
        <button className="text-button" type="button" disabled={controlsDisabled || !draft.start && !draft.end}
          onClick={() => update({ start: '', end: '' })}>{t('Effacer les dates')}</button>
        <button className="text-button" type="button" onClick={close}>{t('Annuler')}</button>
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
  const resizeGesture = useRef<ResizeGesture | null>(null);
  const [resizePreview, setResizePreview] = useState<{ rowId: Row['id']; range: TimelineRange } | null>(null);
  const [resizeNotice, setResizeNotice] = useState('');

  const { dates, title, start, ends, end } = tableTimelineColumns(columns, settings);

  const labelColumn = title ? columns.indexOf(title) : -1;
  const startColumn = start ? columns.indexOf(start) : -1;
  const endColumn = end ? columns.indexOf(end) : -1;
  const entries = labelColumn < 0 || startColumn < 0 ? [] : visibleRows.map((index, order): Row => ({
    id: rowLayout?.ids[index - 1] ?? index, title: rows[index][labelColumn].trim() || t('Ligne {number}', { number: index + 1 }), order, index, type: 'card',
    cardStartDate: rows[index][startColumn].trim() || null, cardDueDate: endColumn < 0 ? null : rows[index][endColumn].trim() || null,
  }));
  const firstRange = entries.map(timelineCardRange).find(range => range !== null);
  const initialDay = firstRange?.startDay ?? parseCalendarDay(new Date().toISOString().slice(0, 10)) ?? 0;
  // Chaque nouveau réglage sans date reprend la date proposée : deux réglages d’affilée la laissaient sinon vide, et la vue ne s’enregistrait plus.
  useEffect(() => {
    if (startColumn >= 0 && anchor === null) {
      setSettings(current => current.anchor === null ? { ...current, anchor: initialDay } : current);
    }
  }, [startColumn, anchor, initialDay, settings, setSettings]);

  useLayoutEffect(() => {
    setPage(1);
  }, [settings]);

  const date = anchor ?? initialDay;
  const period = timelineWindow(date, scale);
  const projection = period && buildTimeline(entries, period, scale);
  const { columns: ticks, rows: displayed, unscheduled, outsideCount } =
    projection ?? { columns: [], rows: [], unscheduled: [], outsideCount: 0 };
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

  const resize = editDates?.resize;
  const startField = start?.fieldId;
  const endField = end?.fieldId;
  const confirmedDates = resize && startField && endField && startField !== endField
    && resize.fields.some(field => field.id === startField && field.kind === 'date')
    && resize.fields.some(field => field.id === endField && field.kind === 'date');
  const resizeAnchor = editDates?.ready && confirmedDates ? resize.readAnchor() : undefined;

  function canResize(row: TimelineRow<Row>, edge: ResizeEdge) {
    return !!(resizeAnchor && row.card.cardStartDate && row.card.cardDueDate
      && (typeof row.card.id === 'string' ? resize?.rowIds?.includes(row.card.id) : !resize?.rowIds)
      && !(edge === 'start' ? row.clippedStart : row.clippedEnd));
  }

  const clearResize = useCallback((message = '') => {
    const active = resizeGesture.current;
    if (!active) return;
    resizeGesture.current = null;
    if (active.handle.hasPointerCapture(active.pointerId)) active.handle.releasePointerCapture(active.pointerId);
    setResizePreview(null);
    setResizeNotice(message);
  }, []);

  function trackHasSameGeometry(active: ResizeGesture) {
    const bounds = active.track.getBoundingClientRect();
    // Scroll anchoring can round the vertical compensation to a whole CSS pixel.
    const verticalShift = Math.abs(bounds.top - active.trackBounds.top);
    return bounds.width === active.trackBounds.width && bounds.left === active.trackBounds.left && verticalShift <= 0.5;
  }

  function resizeIsCurrent(active: ResizeGesture) {
    const current = resize?.readAnchor();
    const row = pageRows.find(({ card }) => card.id === active.target.rowId && card.index === active.target.index);
    return !!(row && canResize(row, active.edge) && current?.watch === active.anchor.watch
      && current.connection === active.anchor.connection && current.revision === active.anchor.revision && current.scope === active.anchor.scope
      && rows[active.target.index] === active.target.before && start?.id === active.target.startId
      && end?.id === active.target.endId && startField === active.dateFields[0] && endField === active.dateFields[1]
      && period?.startDay === active.window.startDay && period.endDay === active.window.endDay
      && trackHasSameGeometry(active));
  }

  const staleNotice = t('La grille ou la période a changé. Reprenez le geste ou utilisez le formulaire de dates.');
  useLayoutEffect(() => {
    const active = resizeGesture.current;
    if (active && !resizeIsCurrent(active)) clearResize(staleNotice);
  });

  const resizing = resizePreview !== null;
  useEffect(() => {
    if (!resizing) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !resizeGesture.current) return;
      event.preventDefault();
      event.stopPropagation();
      clearResize(t('Ajustement des dates annulé.'));
    };
    const scroll = () => {
      const active = resizeGesture.current;
      if (active && !trackHasSameGeometry(active)) clearResize(t('Ajustement des dates annulé.'));
    };
    const resizeWindow = () => clearResize(t('Ajustement des dates annulé.'));
    window.addEventListener('keydown', escape, true);
    window.addEventListener('scroll', scroll, true);
    window.addEventListener('resize', resizeWindow);
    return () => {
      window.removeEventListener('keydown', escape, true);
      window.removeEventListener('scroll', scroll, true);
      window.removeEventListener('resize', resizeWindow);
    };
  }, [clearResize, resizing]);

  if (!start || !title) return <p className="panel-empty">{t('Choisissez le type Date pour une colonne de la grille.')}</p>;
  if (!period) return null;
  const visibleDays = period.endDay - period.startDay + 1;

  function beginResize(event: PointerEvent<HTMLElement>, row: TimelineRow<Row>, edge: ResizeEdge) {
    if (resizeGesture.current || !event.isPrimary || event.button !== 0 || !canResize(row, edge)
      || !period || !start || !end || !startField || !endField) return;
    const current = resize?.readAnchor();
    const handle = event.currentTarget;
    const track = handle.closest<HTMLElement>('.table-timeline-track');
    const trackBounds = track?.getBoundingClientRect();
    if (!current || !track || !trackBounds?.width) return;
    event.preventDefault();
    handle.setPointerCapture(event.pointerId);
    const before = rows[row.card.index];
    resizeGesture.current = {
      edge, dateFields: [startField, endField], anchor: current, range: row, window: period,
      pointerId: event.pointerId, x: event.clientX, direction: getComputedStyle(track).direction === 'rtl' ? -1 : 1,
      track, trackBounds, handle,
      target: { index: row.card.index, rowId: row.card.id, before, startId: start.id, endId: end.id,
        start: before[startColumn], end: before[endColumn] },
    };
    setResizePreview({ rowId: row.card.id, range: row });
  }

  function adjustResize(event: PointerEvent<HTMLElement>, release: boolean) {
    const active = resizeGesture.current;
    if (!active || active.pointerId !== event.pointerId) return;
    if (!resizeIsCurrent(active)) { clearResize(staleNotice); return; }
    const delta = Math.round(active.direction * (event.clientX - active.x) * visibleDays / active.trackBounds.width);
    const resized = resizeTimelineRange(active.range, active.edge, delta);
    const bound = active.edge === 'start' ? resized?.startDay : resized?.endDay;
    const range = bound !== undefined && bound >= active.window.startDay && bound <= active.window.endDay ? resized : null;
    if (!release) {
      setResizePreview({ rowId: active.target.rowId, range: range ?? active.range });
      return;
    }
    if (!range) { clearResize(t('La période est invalide. Les dates restent en place.')); return; }
    clearResize();
    if (!delta) return;
    const date = calendarDate(active.edge === 'start' ? range.startDay : range.endDay);
    if (!date || !editDates?.change({ ...active.target, [active.edge]: date })) setResizeNotice(staleNotice);
  }

  function interruptResize(event: PointerEvent<HTMLElement>) {
    if (resizeGesture.current?.pointerId === event.pointerId) clearResize(t('Ajustement des dates annulé.'));
  }

  function resizeGrip(row: TimelineRow<Row>, edge: ResizeEdge) {
    return canResize(row, edge) && <span className="table-timeline-resize" data-edge={edge}
      onPointerDown={event => beginResize(event, row, edge)}
      onPointerMove={event => adjustResize(event, false)} onPointerUp={event => adjustResize(event, true)}
      onPointerCancel={interruptResize} onLostPointerCapture={interruptResize}/>;
  }

  return <section className="table-timeline" aria-label={t('Chronologie des lignes')}>
    <div className="table-editor-view" role="group" aria-label={t('Champs de la chronologie')}>
      <label>{t('Titre des lignes')}<select value={title.id} onChange={event => setSettings({ ...settings, titleId: Number(event.currentTarget.value) })}>
        {columns.map(column => <option key={column.id} value={column.id}>{column.label}</option>)}
      </select></label>
      <label>{t('Date de début')}<select value={start.id} onChange={event => setSettings({ ...settings, startId: Number(event.currentTarget.value), anchor: null })}>
        {dates.map(column => <option key={column.id} value={column.id}>{column.label}</option>)}
      </select></label>
      <label>{t('Date de fin')}<select value={end?.id ?? ''} onChange={event => setSettings({ ...settings,
        endId: event.currentTarget.value === '' ? null : Number(event.currentTarget.value), anchor: null,
      })}>
        <option value="">{t('Date unique')}</option>
        {ends.map(column => <option key={column.id} value={column.id}>{column.label}</option>)}
      </select></label>
    </div>
    <div className="table-timeline-controls">
      <label>{t('Échelle')}<select value={scale} onChange={event => setSettings({ ...settings, scale: event.currentTarget.value as TimelineScale })}>
        {Object.entries(scales).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select></label>
      <label>{t('Aller à la date')}<input type="date" min="0001-01-01" max="9999-12-31" value={calendarDate(date) ?? ''}
        onChange={event => { const day = parseCalendarDay(event.currentTarget.value); if (day !== null) showDay(day); }}/></label>
      <div className="button-row" aria-label={t('Période affichée')}>
        <button type="button" className="button button-secondary" disabled={!previous} onClick={() => showDay(previous?.startDay ?? null)}>{t('Précédente')}</button>
        <button type="button" className="button button-secondary" disabled={!next} onClick={() => showDay(next?.startDay ?? null)}>{t('Suivante')}</button>
      </div>
    </div>
    <p className="table-timeline-period" aria-live="polite">{rangeLabel(period)}</p>
    {editDates && <TableTimelineDateForm rows={rows} entries={entries} start={{ id: start.id, column: startColumn }}
      end={end ? { id: end.id, column: endColumn } : null} editDates={editDates}/>}
    {editRelations && pageRows.length > 1 && <TableRowRelations key={editRelations.generation} rows={rows} layout={rowLayout} editable={editRelations.ready}
      candidates={pageRows.map(({ card }) => ({ index: card.index - 1, label: t('Ligne {number} · {title}', { number: card.index, title: card.title }) }))}
      onChange={editRelations.change}/>}
    {displayed.length > 0 ? <div className="table-timeline-scroll" tabIndex={0} role="region" aria-label={t('Périodes des lignes')}>
      <div className="table-timeline-axis">
        <div className="table-timeline-row table-timeline-ruler" aria-hidden="true">
          <span>{tc('de tableau', 'Ligne')}</span>
          <div className="table-timeline-track">
            {ticks.map(tick => <span key={tick.startDay} style={{ insetInlineStart: tick.leftPercent + '%', width: tick.widthPercent + '%' }}>
              {tick.label}
            </span>)}
          </div>
        </div>
        <div className="table-timeline-body">
          <ul className="table-timeline-list" ref={list} aria-label={t('Lignes dans cette période')}>
            {pageRows.map(row => {
              const preview = resizePreview?.rowId === row.card.id ? resizePreview.range : null;
              const clipStart = preview ? preview.startDay < period.startDay : row.clippedStart;
              const clipEnd = preview ? preview.endDay > period.endDay : row.clippedEnd;
              const left = preview ? (Math.max(preview.startDay, period.startDay) - period.startDay) * 100 / visibleDays : row.leftPercent;
              const width = preview ? (Math.min(preview.endDay, period.endDay) - Math.max(preview.startDay, period.startDay) + 1)
                * 100 / visibleDays : row.widthPercent;
              return <li className="table-timeline-row" key={row.card.id}>
                <div className="table-timeline-name"><strong>{row.card.title}</strong><span className="table-timeline-dates">{rangeLabel(preview ?? row)}</span></div>
                <div className="table-timeline-track" aria-hidden="true">
                  {ticks.map(tick => <span key={tick.startDay} className="table-timeline-tick" style={{ insetInlineStart: tick.leftPercent + '%' }}/>)}
                  <span className="table-timeline-bar" data-clipped-start={clipStart || undefined} data-clipped-end={clipEnd || undefined}
                    data-resizing={!!preview || undefined} style={{ insetInlineStart: left + '%', width: width + '%' }}>
                    {resizeGrip(row, 'start')}{resizeGrip(row, 'end')}
                  </span>
                </div>
              </li>;
            })}
          </ul>
          {!!links.length && <TableTimelineConnections list={list} links={links}/>}
        </div>
      </div>
    </div> : <p className="panel-empty">{t('Aucune ligne dans cette période.')}</p>}
    {pageCount > 1 && <nav className="button-row" aria-label={t('Pages de la chronologie')}>
      <button type="button" className="button button-secondary" disabled={activePage <= 1} onClick={() => setPage(activePage - 1)}>{t('Page précédente')}</button>
      <span>{t('Page {page} / {pageCount}', { page: activePage, pageCount })}</span>
      <button type="button" className="button button-secondary" disabled={activePage >= pageCount} onClick={() => setPage(activePage + 1)}>{t('Page suivante')}</button>
    </nav>}
    {!!links.length && <details className="table-timeline-dependencies">
      <summary>{t('Dépendances visibles ({count})', { count: links.length })}</summary>
      <ul aria-label={t('Dépendances visibles')}>
        {links.map(({ from, to }) => <li key={from.row.id + ':' + to.row.id}>
          {rich('{first} précède {second}', { first: <bdi>{from.row.title}</bdi>, second: <bdi>{to.row.title}</bdi> })}
        </li>)}
      </ul>
    </details>}
    {outsideCount > 0 && <p className="field-hint">{t('Hors période · {count}', { count: outsideCount })}</p>}
    {unscheduled.length > 0 && <details className="table-timeline-unscheduled">
      <summary>{t('Sans période valide · {count}', { count: unscheduled.length })}</summary>
      <ul>{unscheduled.slice(0, unscheduledLimit).map(row => <li key={row.id}>{row.title}</li>)}</ul>
      {unscheduled.length > unscheduledLimit && <button className="button button-secondary" type="button"
        onClick={() => setUnscheduledLimit(current => current + pageSize)}>{t('Afficher les lignes suivantes')}</button>}
    </details>}
    {resizeNotice && <p className="field-hint" role="status" style={{ visibility: resizing ? 'hidden' : undefined }}>{resizeNotice}</p>}
  </section>;
}
