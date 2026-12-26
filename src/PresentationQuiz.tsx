import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ActivityResults, OpenActivity, StartActivity, activityResponseExpired, observeActivityDeadline,
  type Activity, type ActivityCommand, type QuizRoundOptions, type StartActivityCommand } from './Activities';
import { getApiError, type BoardObject } from './model';
import ActivityAudienceControls from './ActivityAudienceControls';
import './workshop.css';
import { locale, plural, t } from './i18n/text.ts';
import { pseudonymText } from './audience-pseudonym.ts';

interface Score { rank: number; pseudonym: string; points: number }
interface ScorePage { entries: Score[]; nextAfter: number | null; mine: Score | null }
interface Run { id: string; status: 'draft' | 'published'; total?: number; closed?: number }
type Round = { kind: 'round'; status: 'pending' | 'unavailable'; activity: null }
  | { kind: 'round'; status: 'open' | 'closed'; activity: Activity; consent: 'joined' | 'available' | 'locked' };
interface Snapshot { run: Run | null; frame: Round | { kind: 'results'; results: ScorePage | null } | null }
type Command = { action: 'create'; id: string; frames: string[]; finalFrame: string }
  | ({ action: 'open'; id: string; activity: StartActivityCommand } & Partial<QuizRoundOptions>)
  | { action: 'join' | 'publish' | 'abandon'; id: string };
type AudienceRankingCommand = { action: 'bind'; id: string; invitationId: string } | { action: 'publish'; id: string };
interface AudienceRanking {
  state: 'unbound' | 'bound' | 'published' | 'unavailable';
  invitationId?: string;
  canBind: boolean;
  canPublish: boolean;
  reason?: string;
}
export interface PresentationQuizProps {
  boardId: string;
  accountId: string;
  presentationId: string;
  frameId: string;
  step: number;
  moderator: boolean;
  audienceRankingEnabled?: boolean;
  canPublishAudienceRanking?: boolean;
  audienceOrganization?: boolean;
  frames: BoardObject[];
  /** Titres montrés dans la barre : une étape masquée n’y dit pas le sien. */
  titles?: ReadonlyMap<string, string>;
  /** Le menu de la barre demande le panneau. */
  asked?: boolean;
  onAsked?: () => void;
  /** Le menu de la barre rouvre le panneau : son propre bouton ne sert qu’à le fermer, et le clavier revient au menu. */
  onClose?: () => void;
}

class QuizRequestError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

async function request(path: string, accountId: string, signal: AbortSignal, body?: Command | ActivityCommand | AudienceRankingCommand) {
  const headers: Record<string, string> = { 'X-Canevif-Account': accountId };
  if (body) headers['Content-Type'] = 'application/json';
  const response = await fetch(path, { headers, signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]),
    cache: 'no-store', credentials: 'same-origin', redirect: 'error',
    ...(body && { method: 'POST', body: JSON.stringify(body) }) });
  const value: unknown = await response.json().catch(() => null);
  if (!response.ok || !value) throw new QuizRequestError(response.status, getApiError(value, t('Le classement est indisponible.')));
  return value;
}

const denied = (error: unknown) => error instanceof QuizRequestError && [401, 403, 404].includes(error.status);
const numberFormat = new Intl.NumberFormat(locale);

function audienceRankingSnapshot(value: unknown): AudienceRanking {
  if (typeof value !== 'object' || value === null) throw new Error(t('Le classement des invités est indisponible.'));
  const { state, invitationId, canBind, canPublish, reason } = value as Partial<AudienceRanking>;
  if ((state !== 'unbound' && state !== 'bound' && state !== 'published' && state !== 'unavailable')
    || typeof canBind !== 'boolean' || typeof canPublish !== 'boolean') {
    throw new Error(t('Le classement des invités est indisponible.'));
  }
  return {
    state, canBind, canPublish,
    invitationId: typeof invitationId === 'string' ? invitationId : undefined,
    reason: typeof reason === 'string' ? reason : undefined,
  };
}

function audienceRankingMessage(ranking: AudienceRanking) {
  if (ranking.state === 'published') return t('Le classement des invités est publié.');
  switch (ranking.reason) {
    case 'invitation_unavailable': return t('Aucune invitation valide pour ce classement.');
    case 'cohort_closed': return t('L’invitation liée est fermée.');
    case 'round_unavailable': return t('Le classement des invités est indisponible pour cette zone.');
    case 'rounds_open': return t('Fermez toutes les manches avant de publier le classement des invités.');
    case 'fixed_only': return t('Le classement des invités est disponible pour les manches au barème fixe.');
    default: return ranking.state === 'bound' ? t('L’invitation est liée à ce classement.')
      : ranking.state === 'unavailable' ? t('Le classement des invités est indisponible.') : '';
  }
}

function AudienceRankingControls({ path, accountId, runId, atFinal, accepting, memberBusy }: {
  path: string; accountId: string; runId: string; atFinal: boolean; accepting: boolean; memberBusy: boolean;
}) {
  const titleId = useId();
  const title = useRef<HTMLHeadingElement>(null);
  const actionButton = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const session = useRef<{ abort: AbortController; reading: AbortController | null; writing: boolean; refresh: () => void } | null>(null);
  const [ranking, setRanking] = useState<AudienceRanking>();
  const [readFailed, setReadFailed] = useState(false);
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);

  function applyRanking(next: AudienceRanking | undefined) {
    if (actionButton.current && document.activeElement === actionButton.current) restoreFocus.current = true;
    setRanking(next);
  }

  useLayoutEffect(() => {
    if (!restoreFocus.current) return;
    restoreFocus.current = false;
    if (!actionButton.current && document.activeElement === document.body) title.current?.focus({ preventScroll: true });
  }, [ranking]);

  useEffect(() => {
    const current = { abort: new AbortController(), reading: null as AbortController | null, writing: false, refresh };
    const readPath = `${path}&run=${encodeURIComponent(runId)}`;
    session.current = current;
    function refresh() {
      if (current.abort.signal.aborted || current.writing || current.reading || document.hidden) return;
      const reader = new AbortController();
      current.reading = reader;
      const signal = AbortSignal.any([reader.signal, current.abort.signal]);
      void request(readPath, accountId, signal).then(value => {
        if (signal.aborted) return;
        const next = audienceRankingSnapshot(value);
        applyRanking(next);
        setReadFailed(false);
      }).catch(() => {
        if (signal.aborted) return;
        applyRanking(undefined);
        setReadFailed(true);
      }).finally(() => {
        if (current.reading === reader) current.reading = null;
      });
    }
    let timer = 0;
    function poll() {
      refresh();
      timer = window.setTimeout(poll, 3500 + Math.random() * 1000);
    }
    poll();
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('online', refresh);
    return () => {
      current.abort.abort();
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('online', refresh);
      if (session.current === current) session.current = null;
    };
  }, [path, accountId, runId]);

  let command: AudienceRankingCommand | undefined;
  if (accepting && ranking?.state === 'unbound' && ranking.canBind && ranking.invitationId) {
    command = { action: 'bind', id: runId, invitationId: ranking.invitationId };
  }
  if (atFinal && ranking?.state === 'bound' && ranking.canPublish) command = { action: 'publish', id: runId };

  async function submit(command: AudienceRankingCommand) {
    const current = session.current;
    if (!current || current.writing || memberBusy) return;
    current.writing = true;
    current.reading?.abort();
    current.reading = null;
    setBusy(true);
    setActionError('');
    try {
      const value = await request(path, accountId, current.abort.signal, command);
      if (current.abort.signal.aborted) return;
      applyRanking(audienceRankingSnapshot(value));
      setReadFailed(false);
    } catch (failure) {
      if (current.abort.signal.aborted) return;
      if (denied(failure)) applyRanking(undefined);
      setActionError(failure instanceof Error ? failure.message : t('Le classement des invités est indisponible.'));
    } finally {
      current.writing = false;
      if (!current.abort.signal.aborted) {
        setBusy(false);
        current.refresh();
      }
    }
  }

  const status = ranking ? audienceRankingMessage(ranking)
    : readFailed ? t('Le classement des invités est indisponible.') : t('Chargement du classement des invités…');
  return <section className="presentation-quiz-audience" aria-labelledby={titleId}>
    <h3 id={titleId} ref={title} tabIndex={-1}>{t('Classement des invités')}</h3>
    {status && <p className="workshop-muted" role="status">{status}</p>}
    {actionError && <p className="workshop-error" role="alert">{actionError}</p>}
    {command && <button type="button" ref={actionButton} className="button button-secondary"
      aria-disabled={busy || memberBusy} onClick={() => void submit(command)}>
      {command.action === 'bind' ? t('Lier l’invitation en cours') : t('Publier le classement des invités')}
    </button>}
  </section>;
}

function observeRound(next: Snapshot, receivedAt: number, previous?: Snapshot): Snapshot {
  const { frame } = next;
  if (frame?.kind !== 'round' || !frame.activity) return next;
  const previousActivity = previous?.frame?.kind === 'round' ? previous.frame.activity : null;
  return { ...next, frame: { ...frame, activity: observeActivityDeadline(frame.activity, receivedAt, previousActivity) } };
}

function QuizEnrollment({ available, expired, busy, join }: {
  available: boolean; expired: boolean; busy: boolean; join: (control: HTMLButtonElement) => void;
}) {
  const [focused, setFocused] = useState(false);
  useLayoutEffect(() => {
    if (!available && !expired) setFocused(false);
  }, [available, expired]);
  if (!available && !(expired && focused)) return null;
  return <div className="presentation-quiz-consent">
    {!expired && <p>{t('Pour figurer au classement sous un pseudonyme, inscrivez-vous avant votre première réponse. Vous pouvez aussi répondre sans vous inscrire.')}</p>}
    <button type="button" className="button button-secondary" aria-disabled={busy || expired || !available}
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      onClick={event => { if (available && !busy && !expired) join(event.currentTarget); }}>{t('Participer au classement')}</button>
  </div>;
}

function Configure({ frames, titles, busy, save, cancel }: { frames: BoardObject[]; titles?: ReadonlyMap<string, string>; busy: boolean;
  save: (command: Command) => Promise<boolean>; cancel: () => void;
}) {
  const [picked, setPicked] = useState<string[]>([]);
  const [finalFrame, setFinal] = useState('');
  const [choice, setChoice] = useState('');
  const [filter, setFilter] = useState('');
  const attempt = useRef<{ id: string; key: string } | null>(null);
  const { named, labels } = useMemo(() => {
    const named = frames.map((frame, position) => {
      const label = titles?.get(frame.id) ?? (frame.text?.trim().replace(/\s+/gu, ' ') || t('Zone {number}', { number: position + 1 }));
      return { id: frame.id, label, search: label.toLocaleLowerCase(locale) };
    });
    return { named, labels: new Map(named.map(frame => [frame.id, frame.label])) };
  }, [frames, titles]);
  const term = filter.trim().toLocaleLowerCase(locale);
  const matched = named.filter(frame => frame.search.includes(term));
  const visible = matched.slice(0, 100);
  const candidates = visible.filter(frame => !picked.includes(frame.id) && frame.id !== finalFrame);
  const proposed = candidates.some(frame => frame.id === choice) ? choice : '';
  const finalChoices = visible.filter(frame => !picked.includes(frame.id));
  const valid = picked.length >= 2 && picked.every(id => labels.has(id)) && labels.has(finalFrame);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!valid) return;
    const key = JSON.stringify([picked, finalFrame]);
    const id = attempt.current?.key === key ? attempt.current.id : crypto.randomUUID();
    attempt.current = { id, key };
    await save({ action: 'create', id, frames: picked, finalFrame });
  }
  return <form className="activity-form presentation-quiz-form" onSubmit={submit}>
    <fieldset disabled={busy}>
      <p className="workshop-muted">{t('Choisissez de 2 à 20 zones pour les quiz et une zone distincte pour les résultats.')}</p>
      <label>{t('Rechercher une zone')}<input type="search" value={filter} onChange={event => setFilter(event.currentTarget.value)}/></label>
      {matched.length > visible.length && <p className="workshop-muted">{t('Affinez la recherche pour trouver les autres zones.')}</p>}
      <label>{t('Zone à ajouter')}<select value={proposed} onChange={event => setChoice(event.currentTarget.value)}>
        <option value="">{t('Sélectionner une zone de quiz')}</option>
        {candidates.map(frame => <option value={frame.id} key={frame.id}>{frame.label}</option>)}
      </select></label>
      <button className="button button-secondary" type="button" disabled={!proposed || picked.length >= 20}
        onClick={() => { setPicked(current => [...current, proposed]); setChoice(''); }}>{t('Ajouter la zone de quiz')}</button>
      {picked.length > 0 && <ul className="presentation-quiz-picked">{picked.map(id => <li key={id}>
        <span>{labels.get(id) ?? t('Zone indisponible')}</span>
        <button className="workshop-text-button" type="button" aria-label={t('Retirer {name}', { name: labels.get(id) ?? t('cette zone') })}
          onClick={() => setPicked(current => current.filter(value => value !== id))}>{t('Retirer')}</button>
      </li>)}</ul>}
      <label>{t('Zone des résultats')}<select value={finalFrame} onChange={event => setFinal(event.currentTarget.value)}>
        <option value="">{t('Sélectionner la zone finale')}</option>
        {finalFrame && !finalChoices.some(frame => frame.id === finalFrame) && <option value={finalFrame}>{labels.get(finalFrame) ?? t('Zone indisponible')}</option>}
        {finalChoices.map(frame => <option value={frame.id} key={frame.id}>{frame.label}</option>)}
      </select></label>
      <div className="activity-actions">
        <button className="button button-secondary" type="button" onClick={cancel}>{t('Annuler')}</button>
        <button className="button button-primary" type="submit" disabled={!valid}>{t('Préparer le classement')}</button>
      </div>
    </fieldset>
  </form>;
}

export default function PresentationQuiz({ boardId, accountId, presentationId, frameId, step, frames, titles, moderator, asked, onAsked, onClose,
  audienceRankingEnabled, canPublishAudienceRanking, audienceOrganization = false }: PresentationQuizProps) {
  const query = new URLSearchParams({ presentation: presentationId, frame: frameId, step: String(step) });
  const api = `/api/boards/${encodeURIComponent(boardId)}`;
  const path = `${api}/presentation-quiz?${query}`;
  const audiencePath = `${api}/presentation-quiz/audience?${query}`;
  const panelId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const wantsFocus = useRef(false);
  const joiningControl = useRef<HTMLButtonElement | null>(null);
  const session = useRef<{ abort: AbortController; reading: AbortController | null; writing: boolean; refresh: () => void } | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [expanded, setExpanded] = useState<boolean>();
  const [configuring, setConfiguring] = useState(false);
  const [opening, setOpening] = useState(false);
  const [abandoning, setAbandoning] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [savedPage, setSavedPage] = useState<{ run: string; page: ScorePage; cursors: number[] }>();
  const frame = snapshot?.frame;
  const run = snapshot?.run;
  const canShowAudienceRanking = audienceRankingEnabled && canPublishAudienceRanking && moderator && run
    && (frame?.kind === 'results' || (frame?.kind === 'round' && (frame.status === 'open' || frame.status === 'closed')));
  const show = expanded ?? Boolean(frame);
  const consent = frame?.kind === 'round' && frame.status === 'open' ? frame.consent : null;
  const recentlyPublished = frame?.kind === 'results' && frame.results ? frame.results : null;
  const selectedPage = savedPage?.run === run?.id ? savedPage : undefined;
  const scores = selectedPage?.page ?? recentlyPublished;

  useEffect(() => {
    const current = { abort: new AbortController(), reading: null as AbortController | null, writing: false, refresh };
    let timer = 0;
    session.current = current;
    function refresh() {
      if (current.abort.signal.aborted || current.writing || current.reading || document.hidden) return;
      const reader = new AbortController();
      current.reading = reader;
      void request(path, accountId, AbortSignal.any([reader.signal, current.abort.signal])).then(value => {
        if (reader.signal.aborted || current.abort.signal.aborted) return;
        const receivedAt = performance.now();
        setSnapshot(previous => observeRound(value as Snapshot, receivedAt, previous));
      }).catch(failure => {
        if (reader.signal.aborted || current.abort.signal.aborted) return;
        if (denied(failure) || (failure instanceof QuizRequestError && failure.status === 409)) {
          setSnapshot(undefined);
          setSavedPage(undefined);
        }
      }).finally(() => {
        if (current.reading === reader) current.reading = null;
      });
    }
    function poll() {
      refresh();
      timer = window.setTimeout(poll, 3500 + Math.random() * 1000);
    }
    poll();
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('online', refresh);
    return () => {
      current.abort.abort();
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('online', refresh);
      if (session.current === current) session.current = null;
    };
  }, [path, accountId]);

  // Aussitôt affiché, le panneau a le clavier : une frappe rapide ne tombe pas à côté.
  useLayoutEffect(() => {
    if (!asked) return;
    if (show) panel.current?.focus({ preventScroll: true });
    else wantsFocus.current = true;
    setExpanded(true);
    onAsked?.();
  }, [asked, onAsked, show]);

  useLayoutEffect(() => {
    if (show && wantsFocus.current) {
      wantsFocus.current = false;
      panel.current?.focus({ preventScroll: true });
    }
  }, [show]);

  useLayoutEffect(() => {
    const control = joiningControl.current;
    if (consent !== 'joined' || !control) return;
    joiningControl.current = null;
    if (!control.isConnected && document.activeElement === document.body) panel.current?.focus({ preventScroll: true });
  }, [consent]);

  function close() {
    joiningControl.current = null;
    setExpanded(false);
    setConfiguring(false);
    setOpening(false);
    setAbandoning(false);
    if (onClose) onClose();
    else trigger.current?.focus({ preventScroll: true });
  }

  function finishOpening() {
    setOpening(false);
    panel.current?.focus({ preventScroll: true });
  }

  async function mutate(command: Command | ActivityCommand, activity = false) {
    const current = session.current;
    if (!current || current.writing) return false;
    current.writing = true;
    current.reading?.abort();
    setBusy(true);
    setError('');
    try {
      const value = await request(activity ? `${api}/activities` : path, accountId, current.abort.signal, command);
      if (current.abort.signal.aborted) return false;
      if (!activity) {
        const receivedAt = performance.now();
        setSnapshot(previous => observeRound(value as Snapshot, receivedAt, previous));
      }
      return true;
    } catch (failure) {
      if (current.abort.signal.aborted) return false;
      if (denied(failure)) { setSnapshot(undefined); setSavedPage(undefined); }
      setError(failure instanceof Error ? failure.message : t('Le classement est indisponible.'));
      return false;
    } finally {
      current.writing = false;
      if (!current.abort.signal.aborted) { setBusy(false); current.refresh(); }
    }
  }

  async function join(id: string, control: HTMLButtonElement) {
    const current = session.current;
    if (!current || current.writing) return;
    if (document.activeElement === control) joiningControl.current = control;
    function preserveNewFocus(event: FocusEvent) {
      if (event.target !== control && event.target !== document.body) joiningControl.current = null;
    }
    document.addEventListener('focusin', preserveNewFocus, { signal: current.abort.signal });
    const joined = await mutate({ action: 'join', id });
    document.removeEventListener('focusin', preserveNewFocus);
    if (!joined && joiningControl.current === control) joiningControl.current = null;
  }

  async function movePage(direction: 'previous' | 'next') {
    const current = session.current;
    if (!current || current.writing || !run) return;
    const cursors = selectedPage?.cursors ?? [];
    const next = direction === 'next' ? scores?.nextAfter : cursors.at(-2) ?? 0;
    if (next == null) return;
    if (next === 0) { setSavedPage(undefined); return; }
    const history = direction === 'next' ? [...cursors, next] : cursors.slice(0, -1);
    current.writing = true;
    current.reading?.abort();
    setBusy(true);
    setError('');
    try {
      const value = await request(`${path}&run=${encodeURIComponent(run.id)}&after=${next}`, accountId, current.abort.signal) as Snapshot;
      if (current.abort.signal.aborted) return;
      if (value.run?.id !== run.id || value.frame?.kind !== 'results' || !value.frame.results) throw new Error(t('Ce classement a changé.'));
      setSavedPage({ run: run.id, page: value.frame.results, cursors: history });
    } catch (failure) {
      if (current.abort.signal.aborted) return;
      if (denied(failure)) { setSnapshot(undefined); setSavedPage(undefined); }
      setError(failure instanceof Error ? failure.message : t('Le classement est indisponible.'));
    } finally {
      current.writing = false;
      if (!current.abort.signal.aborted) { setBusy(false); current.refresh(); }
    }
  }

  const rootFrames = useMemo(() => frames.filter(item => item.type === 'frame' && item.frameParentId == null), [frames]);
  if (!moderator && !frame) return null;
  const canConfigure = moderator && run?.status !== 'draft' && rootFrames.length >= 3;
  return <div className="presentation-quiz" onKeyDown={event => { if (event.key === 'Escape' && show) { event.preventDefault(); event.stopPropagation(); close(); } }}>
    {show && <section className="presentation-quiz-panel" id={panelId} ref={panel} tabIndex={-1} aria-label={t('Quiz de la présentation')}>
      <header className="presentation-quiz-header"><h2>{recentlyPublished ? t('Classement des quiz') : t('Quiz de la présentation')}</h2>
        <button type="button" className="workshop-text-button" onClick={close}>{t('Fermer')}</button></header>
      {error && <p role="alert" className="workshop-error">{error}</p>}
      {!snapshot && !error && <p role="status" className="workshop-muted">{t('Chargement du classement…')}</p>}
      {moderator && run?.status === 'draft' && <p className="workshop-muted" role="status">{plural(run.closed ?? 0, '1 manche clôturée sur {total}.', '{closed} manches clôturées sur {total}.', { closed: run.closed ?? 0, total: run.total ?? 0 })}</p>}
      {canConfigure && snapshot && (configuring ? <Configure frames={rootFrames} titles={titles} busy={busy} cancel={() => { setConfiguring(false); panel.current?.focus({ preventScroll: true }); }}
        save={async command => { const changed = await mutate(command); if (changed) { setConfiguring(false); panel.current?.focus({ preventScroll: true }); } return changed; }}/>
        : <button type="button" className="button button-secondary" disabled={busy} onClick={() => setConfiguring(true)}>{t('Nouveau classement de quiz')}</button>)}
      {moderator && snapshot && !run && !canConfigure && <p className="workshop-muted">{t('La présentation doit inclure au moins trois zones racines.')}</p>}
      {run?.status === 'draft' && frame?.kind === 'round' && frame.status === 'pending'
        && (moderator ? opening ? <StartActivity quizOnly busy={busy} cancel={finishOpening} finish={finishOpening}
          write={(activity, quizOptions) => mutate({ action: 'open', id: run.id, activity, ...quizOptions })}/>
          : <button type="button" className="button button-primary" disabled={busy} onClick={() => setOpening(true)}>{t('Ouvrir le quiz de cette zone')}</button>
          : <p className="workshop-muted">{t('En attente de l’ouverture du quiz.')}</p>)}
      {frame?.kind === 'round' && frame.status === 'unavailable' && <p className="workshop-muted">{t('La manche de cette zone est indisponible.')}</p>}
      {frame?.kind === 'round' && frame.status === 'open' && run &&
        <OpenActivity key={frame.activity.id} activity={frame.activity} facilitator={moderator} busy={busy} write={command => mutate(command, true)}
          renderBeforeAnswer={expired => frame.consent === 'joined'
            ? <p className="workshop-muted">{t('Vous participez au classement sous un pseudonyme.')}</p>
            : <QuizEnrollment available={frame.consent === 'available'} expired={expired} busy={busy} join={control => {
              if (!activityResponseExpired(frame.activity)) void join(run.id, control);
            }}/>}/>}
      {frame?.kind === 'round' && frame.status === 'closed' && frame.activity.results && <ActivityResults activity={frame.activity} results={frame.activity.results}/>}
      {frame?.kind === 'results' && !frame.results && run && <>
        <p className="workshop-muted">{t('Le classement sera visible après sa publication.')}</p>
        {moderator && <button type="button" className="button button-primary" disabled={busy || run.closed !== run.total}
          onClick={() => void mutate({ action: 'publish', id: run.id })}>{t('Publier le classement')}</button>}
      </>}
      {canShowAudienceRanking && <>
        <ActivityAudienceControls boardId={boardId} accountId={accountId} organization={audienceOrganization}
          activeActivityId={frame.kind === 'round' && frame.status === 'open' ? frame.activity.id : null}/>
        <AudienceRankingControls key={JSON.stringify([accountId, audiencePath, run.id])}
          path={audiencePath} accountId={accountId} runId={run.id}
          accepting={frame.kind === 'round' && frame.status === 'open'} atFinal={frame.kind === 'results'} memberBusy={busy}/>
      </>}
      {scores && <section aria-label={t('Résultats affichés')}>
        {scores.mine && <p className="presentation-quiz-own"><strong>{t('Votre résultat')}</strong> {plural(scores.mine.points, '{pseudonym}, rang {rank}, {points} points.', '{pseudonym}, rang {rank}, {points} points.', { pseudonym: pseudonymText(scores.mine.pseudonym), rank: scores.mine.rank, points: numberFormat.format(scores.mine.points) })}</p>}
        {scores.entries.length ? <table className="presentation-quiz-results">
          <thead><tr><th scope="col">{t('Rang')}</th><th scope="col">{t('Pseudonyme')}</th><th scope="col">{t('Points')}</th></tr></thead>
          <tbody>{scores.entries.map(entry => <tr key={entry.pseudonym}>
            <td>{entry.rank}</td><td>{pseudonymText(entry.pseudonym)}</td><td>{numberFormat.format(entry.points)}</td></tr>)}</tbody>
        </table> : <p className="workshop-muted">{t('Aucun participant au classement.')}</p>}
        <div className="activity-actions">
          {selectedPage && <button type="button" className="button button-secondary" disabled={busy} onClick={() => void movePage('previous')}>{t('Page précédente')}</button>}
          {scores.nextAfter != null && <button type="button" className="button button-secondary" disabled={busy} onClick={() => void movePage('next')}>{t('Page suivante')}</button>}
        </div>
      </section>}
      {moderator && run?.status === 'draft' && (abandoning ? <div className="activity-actions">
        <button type="button" className="button button-secondary" onClick={() => setAbandoning(false)}>{t('Annuler')}</button>
        <button type="button" className="button button-secondary" disabled={busy}
          onClick={async () => { if (await mutate({ action: 'abandon', id: run.id })) setAbandoning(false); }}>{t('Abandonner le classement')}</button>
      </div> : <button className="workshop-text-button" type="button" disabled={busy} onClick={() => setAbandoning(true)}>{t('Abandonner ce classement')}</button>)}
    </section>}
    {(show || !onClose) && <button ref={trigger} type="button" className="presentation-quiz-toggle" aria-expanded={show} aria-controls={show ? panelId : undefined}
      onClick={() => { if (show) close(); else { wantsFocus.current = true; setExpanded(true); } }}>{t('Quiz de la présentation')}</button>}
  </div>;
}
