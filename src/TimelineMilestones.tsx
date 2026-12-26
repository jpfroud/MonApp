import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { calendarDate, formatTimelineDate, parseCalendarDay, type TimelineColumn, type TimelineRange } from './timeline';
import { timelineMilestoneColorLabels, timelineMilestoneColors, timelineMilestoneLimit, timelineMilestoneTitleLimit,
  type TimelineMilestone, type TimelineMilestoneAccess, type TimelineMilestoneColor, type TimelineMilestoneState } from './timeline-milestone';
import { t } from './i18n/text.ts';

type Draft = { kind: 'create'; value: TimelineMilestone }
  | { kind: 'edit'; value: TimelineMilestone; original: TimelineMilestone }
  | { kind: 'remove'; original: TimelineMilestone };

function errorStatus(cause: unknown) {
  return cause && typeof cause === 'object' && 'status' in cause ? cause.status : null;
}

function isConflict(cause: unknown) {
  return errorStatus(cause) === 409
    || (cause && typeof cause === 'object' && 'code' in cause && cause.code === 'timeline_milestones_changed');
}

function errorMessage(cause: unknown, fallback: string) {
  return cause instanceof Error && !(cause instanceof TypeError) && cause.message ? cause.message : fallback;
}

export function useTimelineMilestoneState(access?: TimelineMilestoneAccess) {
  const [snapshot, setSnapshot] = useState<TimelineMilestoneState>();
  const [readError, setReadError] = useState('');
  const [request, setRequest] = useState(0);
  const read = access?.read;
  const version = access?.revision;
  const accept = useCallback((value: TimelineMilestoneState) => {
    setSnapshot(current => !current || value.version >= current.version ? value : current);
  }, []);
  const refresh = useCallback(() => setRequest(value => value + 1), []);

  useEffect(() => {
    if (!read) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]);
    setReadError('');
    void read(signal).then(value => {
      if (!signal.aborted) accept(value);
    }).catch(cause => {
      if (controller.signal.aborted) return;
      if ([401, 403, 404].some(status => status === errorStatus(cause))) setSnapshot(undefined);
      setReadError(errorMessage(cause, t('Les jalons sont indisponibles. Réessayez.')));
    });
    return () => controller.abort();
  }, [accept, read, request, version]);

  return { snapshot, readError, accept, refresh };
}

type MilestoneState = ReturnType<typeof useTimelineMilestoneState>;

export function TimelineMilestoneRail({ milestones, columns, range }: {
  milestones: readonly TimelineMilestone[]; columns: readonly TimelineColumn[]; range: TimelineRange;
}) {
  const { startDay, endDay } = range;
  const days = endDay - startDay + 1;
  const visible = new Map<number, TimelineMilestone[]>();
  for (const milestone of milestones) {
    const day = parseCalendarDay(milestone.date);
    if (day === null || day < startDay || day > endDay) continue;
    const sameDay = visible.get(day);
    if (sameDay) sameDay.push(milestone);
    else visible.set(day, [milestone]);
  }
  return <div className="timeline-milestone-rail" aria-hidden="true">
    <strong>{t('Jalons')}</strong>
    <div className="timeline-milestone-track">
      {columns.map(column => <i key={column.startDay} style={{ insetInlineStart: `${column.leftPercent}%` }}/>)}
      {Array.from(visible, ([day, entries]) => <span key={day} className="timeline-milestone-mark"
        data-color={entries[0].color} style={{ insetInlineStart: `${(day - startDay + 0.5) * 100 / days}%` }}
        title={entries.map(entry => entry.title).join('\n')}>
        <i/>{entries.length > 1 && <small>{entries.length}</small>}
      </span>)}
    </div>
  </div>;
}

function sameMilestone(left: TimelineMilestone | undefined, right: TimelineMilestone) {
  return left?.id === right.id && left.date === right.date && left.title === right.title && left.color === right.color;
}

function normalizedTitle(title: string) {
  if (/[\p{Cs}\p{Cc}\p{Zl}\p{Zp}]/u.test(title)) return '';
  const value = title.normalize('NFC').trim();
  return value.length <= timelineMilestoneTitleLimit && !/^[\s\p{Default_Ignorable_Code_Point}]*$/u.test(value) ? value : '';
}

export default function TimelineMilestones({ access, state, anchor, range, navigate }: {
  access: TimelineMilestoneAccess; state: MilestoneState; anchor: number; range: TimelineRange; navigate: (day: number) => void;
}) {
  const { snapshot, readError, accept, refresh } = state;
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const editorHeading = useRef<HTMLHeadingElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const active = useRef<AbortController>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [waitingVersion, setWaitingVersion] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState('');
  const [notice, setNotice] = useState('');
  const milestones = useMemo(() => (snapshot?.milestones ?? []).flatMap(milestone => {
    const day = parseCalendarDay(milestone.date);
    return day === null ? [] : [{ milestone, day }];
  }), [snapshot]);
  const editable = draft && draft.kind !== 'remove' ? draft.value : undefined;
  const original = draft && draft.kind !== 'create' ? draft.original : undefined;
  const draftId = original?.id ?? editable?.id;
  const registered = snapshot?.milestones.find(milestone => milestone.id === draftId);
  const conflict = Boolean((original && snapshot && !sameMilestone(registered, original))
    || (draft?.kind === 'create' && registered && !sameMilestone(registered, { ...draft.value, title: normalizedTitle(draft.value.title) })));
  const awaitingRefresh = waitingVersion !== null && (!snapshot || snapshot.version <= waitingVersion);
  const writable = access.canEdit && !!snapshot && !saving;
  const hasCapacity = milestones.length < timelineMilestoneLimit;
  const focusKey = draft && `${draft.kind}:${draftId}`;

  useLayoutEffect(() => {
    if (focusKey) editorHeading.current?.focus({ preventScroll: true });
    else if (trigger.current) {
      (trigger.current.isConnected && !trigger.current.disabled ? trigger.current : heading.current)?.focus({ preventScroll: true });
      trigger.current = null;
    }
  }, [focusKey]);

  useLayoutEffect(() => () => { active.current?.abort(); active.current = null; }, []);
  useLayoutEffect(() => { if (!access.canEdit) active.current?.abort(); }, [access.canEdit]);

  function open(candidate: Draft, from: HTMLButtonElement) {
    trigger.current = from;
    setDraft(candidate);
    setFailure('');
    setNotice('');
  }

  function close() {
    setDraft(null);
    setFailure('');
  }

  function change(fields: Partial<TimelineMilestone>) {
    setDraft(current => current && current.kind !== 'remove' ? { ...current, value: { ...current.value, ...fields } } : current);
    setFailure('');
  }

  function keepDraft() {
    if (draft?.kind !== 'edit' || !registered) return;
    const { value, original } = draft;
    setDraft({ kind: 'edit', original: registered, value: { ...registered,
      date: value.date === original.date ? registered.date : value.date,
      title: normalizedTitle(value.title) === original.title ? registered.title : value.title,
      color: value.color === original.color ? registered.color : value.color,
    } });
    setFailure('');
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!access.canEdit || !snapshot || !draft || active.current || conflict || awaitingRefresh) return;
    let next = snapshot.milestones.filter(milestone => milestone.id !== draftId);
    if (draft.kind !== 'remove') {
      const title = normalizedTitle(draft.value.title);
      if (parseCalendarDay(draft.value.date) === null || !title || !timelineMilestoneColors.includes(draft.value.color)) {
        setFailure(t('Saisissez une date valide et un titre de 1 à 120 caractères sur une ligne.'));
        return;
      }
      if (next.length >= timelineMilestoneLimit) {
        setFailure(t('La chronologie accepte jusqu’à {count} jalons.', { count: timelineMilestoneLimit }));
        return;
      }
      next = [...next, { ...draft.value, title }];
    }
    const controller = new AbortController();
    active.current = controller;
    setSaving(true);
    setFailure('');
    setNotice('');
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]);
    try {
      const result = await access.save(snapshot.version, next, signal);
      signal.throwIfAborted();
      accept(result);
      setWaitingVersion(null);
      close();
      setNotice(draft.kind === 'remove' ? t('Jalon supprimé.') : t('Jalon enregistré.'));
    } catch (cause) {
      if (controller.signal.aborted) return;
      if (isConflict(cause)) {
        setWaitingVersion(snapshot.version);
        setFailure(t('Les jalons ont changé. Votre brouillon est conservé.'));
        refresh();
      } else setFailure(errorMessage(cause, t('Le jalon n’a pas pu être enregistré. Réessayez.')));
    } finally {
      if (active.current === controller) {
        active.current = null;
        setSaving(false);
      }
    }
  }

  return <section className="timeline-milestones" aria-labelledby={headingId}>
    <div className="timeline-edit-heading">
      <h3 id={headingId} ref={heading} tabIndex={-1}>{t('Jalons')}</h3>
      {access.canEdit && <button type="button" className="button button-secondary" disabled={!writable || !!draft || !hasCapacity}
        onClick={event => open({ kind: 'create', value: { id: crypto.randomUUID(), date: calendarDate(anchor) ?? '', title: '', color: 'teal' } }, event.currentTarget)}>{t('Ajouter un jalon')}</button>}
    </div>
    {readError && <div className="timeline-milestone-feedback"><p className="form-error" role="alert">{readError}</p>
      <button type="button" className="text-button" onClick={refresh}>{t('Actualiser les jalons')}</button></div>}
    {!snapshot && !readError && <p className="timeline-milestone-hint" role="status">{t('Chargement des jalons…')}</p>}
    {snapshot && !milestones.length && <p className="timeline-milestone-hint">{t('Aucun jalon.')}</p>}
    {snapshot && access.canEdit && !hasCapacity && <p className="timeline-milestone-hint">{t('Limite de {count} jalons atteinte.', { count: timelineMilestoneLimit })}</p>}
    {!!milestones.length && <ul className="timeline-milestone-list">
      {milestones.map(({ milestone, day }) => <li key={milestone.id}>
        <div className="timeline-milestone-name">
          <span className="timeline-milestone-color" data-color={milestone.color} aria-hidden="true"/>
          <div><strong>{milestone.title}</strong><p><time dateTime={milestone.date}>{formatTimelineDate(day)}</time>
            {(day < range.startDay || day > range.endDay) && t(' · Hors période')}</p></div>
        </div>
        <div className="timeline-nav">
          <button type="button" className="text-button" aria-label={t('Aller à ce jalon · {title}', { title: milestone.title })} onClick={() => navigate(day)}>{t('Aller à ce jalon')}</button>
          {access.canEdit && <>
            <button type="button" className="text-button" aria-label={t('Modifier le jalon · {title}', { title: milestone.title })} disabled={!writable || !!draft}
              onClick={event => open({ kind: 'edit', value: milestone, original: milestone }, event.currentTarget)}>{t('Modifier')}</button>
            <button type="button" className="text-button" aria-label={t('Supprimer le jalon · {title}', { title: milestone.title })} disabled={!writable || !!draft}
              onClick={event => open({ kind: 'remove', original: milestone }, event.currentTarget)}>{t('Supprimer')}</button>
          </>}
        </div>
      </li>)}
    </ul>}
    {draft && <form className="timeline-edit timeline-milestone-edit" onSubmit={event => void submit(event)}>
      <h4 ref={editorHeading} tabIndex={-1}>{draft.kind === 'remove' ? t('Supprimer « {title} »', { title: draft.original.title }) : draft.kind === 'edit' ? t('Modifier le jalon') : t('Nouveau jalon')}</h4>
      {editable && <div className="timeline-milestone-fields">
        <label>{t('Titre du jalon')}<input value={editable.title} required maxLength={timelineMilestoneTitleLimit} readOnly={!writable}
          onChange={event => change({ title: event.currentTarget.value })}/></label>
        <label>{t('Date du jalon')}<input type="date" value={editable.date} required min="0001-01-01" max="9999-12-31" readOnly={!writable}
          onChange={event => change({ date: event.currentTarget.value })}/></label>
        <label>{t('Couleur du jalon')}<select value={editable.color} disabled={!writable}
          onChange={event => change({ color: event.currentTarget.value as TimelineMilestoneColor })}>
          {timelineMilestoneColors.map(color => <option key={color} value={color}>{timelineMilestoneColorLabels[color]}</option>)}
        </select></label>
      </div>}
      {conflict && <div className="timeline-conflict" role="alert">
        <p>{registered ? t('Ce jalon a changé pendant votre saisie.') : t('Ce jalon a été supprimé.')}</p>
        {draft.kind === 'edit' && registered && <div className="timeline-nav">
          <button type="button" className="text-button" disabled={saving} onClick={() => {
            setDraft({ kind: 'edit', original: registered, value: registered }); setFailure('');
          }}>{t('Reprendre le jalon enregistré')}</button>
          <button type="button" className="text-button" disabled={!writable} onClick={keepDraft}>{t('Garder mon brouillon')}</button>
        </div>}
        {draft.kind !== 'remove' && (!registered || draft.kind === 'create') && writable && hasCapacity && <button type="button" className="text-button" onClick={() => {
          setDraft({ kind: 'create', value: { ...draft.value, id: crypto.randomUUID() } }); setFailure('');
        }}>{t('Créer un nouveau jalon avec ce brouillon')}</button>}
      </div>}
      <div className="timeline-nav">
        <button type="button" className="text-button" disabled={saving} onClick={close}>{t('Annuler')}</button>
        {awaitingRefresh && !readError && <button type="button" className="text-button" disabled={saving} onClick={refresh}>{t('Actualiser les jalons')}</button>}
        {access.canEdit && <button type="submit" className="button button-primary" disabled={!writable || conflict || awaitingRefresh
          || (draft.kind === 'create' && !hasCapacity && !registered) || Boolean(editable && (!normalizedTitle(editable.title) || !editable.date))}>
          {saving ? t('Enregistrement…') : draft.kind === 'remove' ? t('Confirmer la suppression') : t('Enregistrer le jalon')}
        </button>}
      </div>
    </form>}
    {failure && <p className="form-error" role="alert">{failure}</p>}
    {notice && <p className="sr-only" role="status">{notice}</p>}
  </section>;
}
