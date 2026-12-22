import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type PointerEvent } from 'react';
import CardDependencyEditor from './CardDependencyEditor';
import { isCardDependency, type CardDependency, type ChangeDependency } from './card-dependencies';
import { cardDates, cardFields, cardStatuses, cardStatusLabels, type CardDates, type CardStatus } from './card-fields';
import { isPlanningCard } from './card-mirrors';
import { workshopToolUnavailable } from './facilitation/participant-limits';
import type { BoardObject } from './model';
import TimelineMilestones, { TimelineMilestoneRail, useTimelineMilestoneState } from './TimelineMilestones';
import { buildTimeline, calendarDate, formatTimelineDate, parseCalendarDay, shiftTimelineRange, timelineCardRange, timelineWindow, type TimelineRange, type TimelineRow, type TimelineScale } from './timeline';
import { drawTimelineConnections } from './timeline-connections';
import type { TimelineMilestoneAccess } from './timeline-milestone';
import './timeline.css';

interface DateDraft {
  id: string;
  dates: CardDates;
  expected: CardDates;
}

interface BarDrag {
  id: string;
  pointer: number;
  x: number;
  viewportDays: number;
  width: number;
  initial: TimelineRange;
  expected: CardDates;
  edge: 'start' | 'end' | 'move';
  result: TimelineRange;
}

interface TimelineProps {
  objects: BoardObject[];
  canEdit: boolean;
  /** Absent quand l’animation a retiré les cartes. */
  addCard?: (name: string) => string | null;
  openCard: (id: string) => void;
  update: (id: string, dates: CardDates, expected: CardDates, completion: { accept: () => void; reject: () => void }) => boolean;
  changeDependency: ChangeDependency;
  milestoneAccess?: TimelineMilestoneAccess;
}

const pageSize = 24;
const scales: Record<TimelineScale, string> = { week: 'Semaine', month: 'Mois', quarter: 'Trimestre' };
const minimumDate = '0001-01-01';
const maximumDate = '9999-12-31';

function today() {
  const now = new Date();
  const localDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return parseCalendarDay(localDate) ?? 0;
}

function sameDates(left: CardDates, right: CardDates) {
  return left.cardStartDate === right.cardStartDate && left.cardDueDate === right.cardDueDate;
}

function title(card: BoardObject) {
  return card.text?.trim() || 'Carte';
}

function dateLabel(range: TimelineRange) {
  const first = formatTimelineDate(range.startDay);
  return range.startDay === range.endDay ? first : `${first} – ${formatTimelineDate(range.endDay)}`;
}

function position(leftPercent: number, widthPercent: number): CSSProperties {
  return { insetInlineStart: `${leftPercent}%`, width: `${widthPercent}%` };
}

function TimelineConnections({ rows, dependencies }: { rows: TimelineRow<BoardObject>[]; dependencies: CardDependency[] }) {
  const surface = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const canvas = surface.current;
    if (!canvas) return;
    const positions = new Map(rows.map((row, index) => [row.card.id, { row, index }]));
    const links = dependencies.flatMap(edge => {
      const from = positions.get(edge.fromId);
      const to = positions.get(edge.toId);
      return from && to ? [{ from, to }] : [];
    });
    const draw = () => {
      const { clientWidth: width, clientHeight: height } = canvas;
      const rowHeight = height / rows.length;
      drawTimelineConnections(canvas, links.map(({ from, to }) => ({
        from: { x: (from.row.leftPercent + from.row.widthPercent) * width / 100, y: (from.index + .5) * rowHeight },
        to: { x: to.row.leftPercent * width / 100, y: (to.index + .5) * rowHeight },
      })));
    };
    draw();
    const resize = new ResizeObserver(draw);
    resize.observe(canvas);
    return () => resize.disconnect();
  }, [dependencies, rows]);
  return <canvas className="timeline-connections" ref={surface} aria-hidden="true"/>;
}

export default function BoardTimeline({ objects, canEdit, addCard, openCard, update, changeDependency, milestoneAccess }: TimelineProps) {
  const [scale, setScale] = useState<TimelineScale>('month');
  const [anchor, setAnchor] = useState(today);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<CardStatus | ''>('');
  const [page, setPage] = useState(1);
  const [undatedLimit, setUndatedLimit] = useState(pageSize);
  const [draft, setDraft] = useState<DateDraft | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [failure, setFailure] = useState('');
  const [newCard, setNewCard] = useState<string | null>(null);
  const [showDependencies, setShowDependencies] = useState(true);
  const milestones = useTimelineMilestoneState(milestoneAccess);
  const drag = useRef<BarDrag | null>(null);
  const editHeading = useRef<HTMLHeadingElement>(null);
  const periodInput = useRef<HTMLInputElement>(null);
  const [dragPreview, setDragPreview] = useState<{ id: string; range: TimelineRange }>();
  const suppressClick = useRef(false);
  const windowRange = timelineWindow(anchor, scale) ?? { startDay: anchor, endDay: anchor };
  const viewportDays = windowRange.endDay - windowRange.startDay + 1;
  const cards = useMemo(() => new Map(objects.filter(isPlanningCard).map(card => [card.id, card])), [objects]);
  const dependencies = useMemo(() => objects.filter(isCardDependency), [objects]);
  const matches = useMemo(() => {
    const term = query.trim().toLocaleLowerCase('fr');
    return Array.from(cards.values()).filter(card => (!term || title(card).toLocaleLowerCase('fr').includes(term))
      && (!status || cardFields(card).cardStatus === status));
  }, [cards, query, status]);
  const layout = useMemo(() => buildTimeline(matches, { startDay: windowRange.startDay, endDay: windowRange.endDay }, scale),
    [matches, scale, windowRange.endDay, windowRange.startDay]);
  const pages = Math.max(1, Math.ceil(layout.rows.length / pageSize));
  const visiblePage = Math.min(page, pages);
  const visibleRows = useMemo(() => layout.rows.slice((visiblePage - 1) * pageSize, visiblePage * pageSize), [layout.rows, visiblePage]);
  const selected = draft ? cards.get(draft.id) : undefined;
  const currentDates = selected ? cardDates(selected) : null;
  const conflict = Boolean(draft && currentDates && pending !== draft.id && !sameDates(draft.expected, currentDates));
  const canChange = !!selected && canEdit && !selected.locked;
  const dirty = !!draft && !sameDates(draft.dates, draft.expected);
  useLayoutEffect(() => { if (draft?.id) editHeading.current?.focus(); }, [draft?.id]);

  function navigate(day: number) {
    setAnchor(day);
    setPage(1);
  }

  function changeFilter(input: string, filter: CardStatus | '') {
    setQuery(input);
    setStatus(filter);
    setPage(1);
    setUndatedLimit(pageSize);
  }

  function editCard(card: BoardObject) {
    if (pending || suppressClick.current || draft?.id === card.id) return;
    if (dirty) { setFailure('Enregistrez ou fermez les dates en cours avant de choisir une autre carte.'); return; }
    const dates = cardDates(card);
    setDraft({ id: card.id, dates, expected: dates });
    setFailure('');
    setNotice('');
  }

  function save(candidate: DateDraft) {
    if (pending || sameDates(candidate.dates, candidate.expected)) return;
    const { cardStartDate, cardDueDate } = candidate.dates;
    if (cardStartDate && cardDueDate && cardStartDate > cardDueDate) {
      setFailure('Le début doit précéder ou égaler l’échéance.');
      return;
    }
    setDraft(candidate);
    setPending(candidate.id);
    setFailure('');
    setNotice('');
    const queued = update(candidate.id, candidate.dates, candidate.expected, {
      accept: () => {
        setPending(null);
        setDraft(current => current?.id === candidate.id ? null : current);
        setNotice('Dates enregistrées.');
      },
      reject: () => {
        setPending(null);
        setFailure('La modification a été refusée. Vérifiez les dates et les droits de la carte.');
      },
    });
    if (!queued) {
      setPending(null);
      setFailure('La carte est indisponible ou attend la fin d’une synchronisation.');
    }
  }

  function beginDrag(event: PointerEvent<HTMLButtonElement>, card: BoardObject) {
    if (!canEdit || card.locked || pending || dirty || !event.isPrimary || event.button !== 0) return;
    const range = timelineCardRange(card);
    const track = event.currentTarget.parentElement;
    if (!range || !track || !track.clientWidth) return;
    const bar = event.currentTarget.getBoundingClientRect();
    const grip = Math.min(bar.width / 4, 9);
    const start = event.clientX - bar.left < grip && range.startDay >= windowRange.startDay;
    const end = bar.right - event.clientX < grip && range.endDay <= windowRange.endDay;
    drag.current = { id: card.id, pointer: event.pointerId, x: event.clientX, viewportDays, width: track.clientWidth,
      initial: range, expected: cardDates(card), edge: start ? 'start' : end ? 'end' : 'move', result: range };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveDrag(event: PointerEvent<HTMLButtonElement>) {
    const active = drag.current;
    if (!active || active.pointer !== event.pointerId) return;
    const days = Math.round((event.clientX - active.x) * active.viewportDays / active.width);
    const { startDay, endDay } = active.initial;
    const result = active.edge === 'move' ? shiftTimelineRange(active.initial, days)
      : active.edge === 'start' ? { startDay: Math.min(startDay + days, endDay), endDay }
        : { startDay, endDay: Math.max(endDay + days, startDay) };
    if (!result || calendarDate(result.startDay) === null || calendarDate(result.endDay) === null) return;
    active.result = result;
    setDragPreview({ id: active.id, range: result });
  }

  function finishDrag(event: PointerEvent<HTMLButtonElement>, commit: boolean) {
    const active = drag.current;
    if (!active || active.pointer !== event.pointerId) return;
    drag.current = null;
    setDragPreview(undefined);
    if (!commit || (active.initial.startDay === active.result.startDay && active.initial.endDay === active.result.endDay)) return;
    suppressClick.current = true;
    window.setTimeout(() => { suppressClick.current = false; }, 0);
    const { expected, edge, result } = active;
    save({ id: active.id, expected, dates: {
      cardStartDate: edge !== 'move' || expected.cardStartDate ? calendarDate(result.startDay) : null,
      cardDueDate: edge !== 'move' || expected.cardDueDate ? calendarDate(result.endDay) : null,
    } });
  }

  function create(event: FormEvent) {
    event.preventDefault();
    const name = newCard?.trim();
    if (!name || !canEdit || !addCard) return;
    const id = addCard(name);
    if (!id) { setFailure('La carte n’a pas pu être ajoutée.'); return; }
    const dates = cardDates({});
    setNewCard(null);
    changeFilter('', '');
    setDraft({ id, dates, expected: dates });
    setFailure('');
    setNotice('Carte ajoutée.');
  }

  const previous = timelineWindow(anchor, scale, -1);
  const next = timelineWindow(anchor, scale, 1);

  return <div className="timeline">
    <div className="timeline-tools">
      <label>Échelle<select value={scale} onChange={event => { setScale(event.currentTarget.value as TimelineScale); setPage(1); }}>
        {Object.entries(scales).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      <label>Aller à une date<input ref={periodInput} type="date" min={minimumDate} max={maximumDate} value={calendarDate(anchor) ?? ''} onChange={event => {
        const day = parseCalendarDay(event.currentTarget.value);
        if (day !== null) navigate(day);
      }}/></label>
      <div className="timeline-nav" role="group" aria-label="Période affichée">
        <button type="button" className="button button-secondary" aria-label="Période précédente" disabled={!previous} onClick={() => { if (previous) navigate(previous.startDay); }}>‹</button>
        <button type="button" className="button button-secondary" onClick={() => navigate(today())}>Aujourd’hui</button>
        <button type="button" className="button button-secondary" aria-label="Période suivante" disabled={!next} onClick={() => { if (next) navigate(next.startDay); }}>›</button>
      </div>
    </div>
    <div className="timeline-filters">
      <label>Rechercher une carte<input type="search" value={query} maxLength={120} onChange={event => changeFilter(event.currentTarget.value, status)}/></label>
      <label>État<select value={status} onChange={event => changeFilter(query, event.currentTarget.value as CardStatus | '')}>
        <option value="">Tous les états</option>{cardStatuses.map(value => <option key={value} value={value}>{cardStatusLabels[value]}</option>)}
      </select></label>
      {canEdit && addCard && newCard === null && <button type="button" className="button button-secondary" disabled={dirty || pending !== null} onClick={() => { setFailure(''); setNewCard(''); }}>Ajouter une carte</button>}
    </div>
    {newCard !== null && canEdit && <form className="timeline-filters timeline-create" onSubmit={create}>
      <label>Titre de la carte<input autoFocus value={newCard} maxLength={200} onChange={event => setNewCard(event.currentTarget.value)}/></label>
      <button type="button" className="button button-secondary" onClick={() => setNewCard(null)}>Annuler</button>
      <button type="submit" className="button button-primary" disabled={!newCard.trim() || !addCard}>Créer la carte</button>
      {!addCard && <p className="field-hint" role="status">{workshopToolUnavailable}</p>}
    </form>}
    <div className="timeline-summary">
      <p className="timeline-period" aria-live="polite">{dateLabel(windowRange)}{layout.outsideCount ? ` · ${layout.outsideCount} ${layout.outsideCount === 1 ? 'carte hors période' : 'cartes hors période'}` : ''}</p>
      {!!dependencies.length && !!visibleRows.length && <label className="timeline-dependency-toggle"><input type="checkbox" checked={showDependencies} onChange={event => setShowDependencies(event.currentTarget.checked)}/> Afficher les dépendances</label>}
    </div>
    {(!!layout.rows.length || milestoneAccess) && <div className="timeline-scroll">
      <div className="timeline-chart">
        <div className="timeline-axis"><strong>Cartes planifiées</strong><div className="timeline-columns" aria-hidden="true">{layout.columns.map(column =>
          <span key={column.startDay} style={position(column.leftPercent, column.widthPercent)}>{column.label}</span>)}</div></div>
        {milestoneAccess && <TimelineMilestoneRail milestones={milestones.snapshot?.milestones ?? []} columns={layout.columns} range={windowRange}/>}
        {!!visibleRows.length && <div className="timeline-chart-body"><ul className="timeline-rows">{visibleRows.map(row => {
          const preview = dragPreview?.id === row.card.id ? dragPreview.range : null;
          const visible = preview ?? row;
          const first = Math.min(windowRange.endDay, Math.max(visible.startDay, windowRange.startDay));
          const last = Math.max(windowRange.startDay, Math.min(visible.endDay, windowRange.endDay));
          const label = dateLabel(visible);
          const rowStatus = cardFields(row.card).cardStatus;
          return <li className="timeline-row" key={row.card.id}>
            <button type="button" className="timeline-card-title" onClick={() => editCard(row.card)} title={title(row.card)}>{title(row.card)}</button>
            <div className="timeline-track">
              {layout.columns.map(column => <i key={column.startDay} aria-hidden="true" style={position(column.leftPercent, column.widthPercent)}/>)}
              <button type="button" className="timeline-bar" data-status={rowStatus} data-movable={canEdit && !row.card.locked && !dirty} data-dragging={!!preview}
                data-clipped-start={visible.startDay < windowRange.startDay} data-clipped-end={visible.endDay > windowRange.endDay}
                style={position((first - windowRange.startDay) * 100 / viewportDays, (last - first + 1) * 100 / viewportDays)}
                aria-label={`Dates de ${title(row.card)} · ${label}`} title={`${title(row.card)} · ${label}`}
                onPointerDown={event => beginDrag(event, row.card)} onPointerMove={moveDrag}
                onPointerUp={event => finishDrag(event, true)} onPointerCancel={event => finishDrag(event, false)}
                onLostPointerCapture={event => finishDrag(event, false)} onClick={() => editCard(row.card)}><span>{label}</span></button>
            </div>
          </li>;
        })}</ul>{showDependencies && !!dependencies.length && <TimelineConnections rows={visibleRows} dependencies={dependencies}/>}</div>}
      </div>
    </div>}
    {!layout.rows.length && <div className="timeline-empty"><p>Aucune carte planifiée sur cette période.</p>
      {layout.outsideCount > 0 && layout.extent && <button type="button" className="text-button" onClick={() => { if (layout.extent) navigate(layout.extent.startDay); }}>Aller à la première carte planifiée</button>}
    </div>}
    {milestoneAccess && <TimelineMilestones access={milestoneAccess} state={milestones} anchor={anchor} range={windowRange} navigate={day => {
      navigate(day);
      periodInput.current?.focus();
    }}/>}
    {pages > 1 && <nav className="timeline-nav" aria-label="Pages des cartes">
      <button type="button" className="text-button" disabled={visiblePage === 1} onClick={() => setPage(visiblePage - 1)}>Page précédente</button>
      <span>Page {visiblePage} / {pages}</span>
      <button type="button" className="text-button" disabled={visiblePage === pages} onClick={() => setPage(visiblePage + 1)}>Page suivante</button>
    </nav>}
    {!!layout.unscheduled.length && <section className="timeline-unscheduled" aria-label="Cartes sans date">
      <h3>Cartes sans date</h3><ul>{layout.unscheduled.slice(0, undatedLimit).map(card => <li key={card.id}>
        <button type="button" className="text-button" onClick={() => editCard(card)}>{title(card)}</button>
      </li>)}</ul>
      {layout.unscheduled.length > undatedLimit && <button type="button" className="text-button" onClick={() => setUndatedLimit(undatedLimit + pageSize)}>Plus de cartes sans date</button>}
    </section>}
    {draft && <form className="timeline-edit" onSubmit={event => { event.preventDefault(); if (!conflict) save(draft); }}>
      <div className="timeline-edit-heading"><h3 tabIndex={-1} ref={editHeading}>{selected ? title(selected) : 'Carte indisponible'}</h3>
        <button type="button" className="text-button" disabled={pending !== null} onClick={() => { setDraft(null); setFailure(''); }}>Fermer les dates</button>
      </div>
      {selected && <><div className="timeline-edit-dates">
        <label>Début<input type="date" min={minimumDate} max={draft.dates.cardDueDate ?? maximumDate} value={draft.dates.cardStartDate ?? ''}
          readOnly={!canChange || !!pending} onChange={event => setDraft({ ...draft, dates: { ...draft.dates, cardStartDate: event.currentTarget.value || null } })}/></label>
        <label>Échéance<input type="date" min={draft.dates.cardStartDate ?? minimumDate} max={maximumDate} value={draft.dates.cardDueDate ?? ''}
          readOnly={!canChange || !!pending} onChange={event => setDraft({ ...draft, dates: { ...draft.dates, cardDueDate: event.currentTarget.value || null } })}/></label>
      </div>
      {conflict && currentDates && <div className="timeline-conflict" role="alert"><p>Les dates enregistrées ont changé pendant votre saisie.</p>
        <div className="timeline-nav"><button type="button" className="text-button" onClick={() => setDraft({ ...draft, expected: currentDates, dates: currentDates })}>Reprendre les dates enregistrées</button>
          {canChange && <button type="button" className="text-button" onClick={() => setDraft({ ...draft, expected: currentDates, dates: {
            cardStartDate: draft.dates.cardStartDate === draft.expected.cardStartDate ? currentDates.cardStartDate : draft.dates.cardStartDate,
            cardDueDate: draft.dates.cardDueDate === draft.expected.cardDueDate ? currentDates.cardDueDate : draft.dates.cardDueDate,
          } })}>Garder mon brouillon</button>}</div>
      </div>}
      <div className="timeline-nav"><button type="button" className="text-button" onClick={() => openCard(selected.id)}>Afficher sur le canevas</button>
        {canChange && <button type="submit" className="button button-primary" disabled={!!pending || conflict || sameDates(draft.dates, draft.expected)}>{pending ? 'Synchronisation…' : 'Enregistrer les dates'}</button>}
      </div></>}
    </form>}
    {selected && <CardDependencyEditor key={selected.id} card={selected} cards={cards} dependencies={dependencies} canEdit={canEdit} openObject={openCard} change={changeDependency}/>}
    {failure && <p className="form-error" role="alert">{failure}</p>}
    {notice && <p className="sr-only" role="status">{notice}</p>}
  </div>;
}
