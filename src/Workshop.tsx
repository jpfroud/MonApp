import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { getApiError, type Role } from './model';
import { workshopTitles } from './workshop-sections';
import './workshop.css';

interface TimerState {
  endsAt: number | null;
  durationSeconds: number;
  serverNow?: number;
  deadline?: number;
  timerToken?: string;
  pausedRemainingMs?: number;
  pauseToken?: string;
}

interface VoteState {
  id: string;
  title: string;
  options: ReadonlyArray<{ id: string; label: string; count: number }>;
  active: boolean;
  myOptionId: string | null;
}

interface WorkshopState {
  timer: TimerState;
  timerPauseSupported?: true;
  vote: VoteState | null;
}

type WorkshopAction =
  | { action: 'timer-start'; durationSeconds: number }
  | { action: 'timer-extend'; expectedEndsAt: number; expectedTimerToken?: string }
  | { action: 'timer-pause'; expectedEndsAt: number; expectedTimerToken: string }
  | { action: 'timer-resume'; expectedPauseToken: string }
  | { action: 'timer-stop' }
  | { action: 'vote-start'; title: string; options: string[] }
  | { action: 'vote-cast'; optionId: string }
  | { action: 'vote-close' };

interface WorkshopSession {
  abort: AbortController;
  mutation: number;
  writing: boolean;
  refresh: () => void;
  timerClock?: { endsAt: number; timerToken?: string; deadline: number };
}

function observeWorkshopTimer(session: WorkshopSession, result: WorkshopState): WorkshopState {
  const { timer } = result;
  if (timer.endsAt === null) {
    session.timerClock = undefined;
    return result;
  }
  const sample = performance.now() + Math.min(timer.endsAt - (timer.serverNow ?? Date.now()), timer.durationSeconds * 1_000);
  const previous = session.timerClock;
  const deadline = previous?.endsAt === timer.endsAt && previous.timerToken === timer.timerToken
    ? Math.min(sample, previous.deadline) : sample;
  session.timerClock = { endsAt: timer.endsAt, timerToken: timer.timerToken, deadline };
  return { ...result, timer: { ...timer, deadline } };
}

const icons = {
  check: <path d="m5 12 4 4 10-10"/>,
  play: <path d="m8 5 11 7-11 7V5Z"/>,
  plus: <path d="M12 5v14M5 12h14"/>,
  pause: <path d="M9 5v14m6-14v14"/>,
  stop: <rect x="6" y="6" width="12" height="12" rx="1.3"/>,
  timer: <><circle cx="12" cy="13" r="8"/><path d="M9 2h6m-3 7v4l3 2m2.5-9 1.5-1.5"/></>,
  vote: <path d="m3 7 2 2 3-4m-5 9 2 2 3-4m3-5h9m-9 7h9m-9 6h9"/>,
  remove: <path d="m6 6 12 12M18 6 6 18"/>,
};

function Icon({ name, size }: { name: keyof typeof icons; size: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{icons[name]}</svg>;
}

class RequestError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

async function requestWorkshop(path: string, accountId: string, signal: AbortSignal, action?: WorkshopAction): Promise<WorkshopState> {
  const response = await fetch(path, {
    cache: 'no-store',
    credentials: 'same-origin',
    signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]),
    headers: { 'X-MonApp-Account': accountId, ...(action && { 'Content-Type': 'application/json' }) },
    ...(action && { method: 'POST', body: JSON.stringify(action) }),
  });
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok || !data) throw new RequestError(response.status, getApiError(data, 'Le service d’atelier est indisponible.'));
  return data as WorkshopState;
}

function useWorkshop(boardId: string, accountId: string) {
  const path = `/api/boards/${encodeURIComponent(boardId)}/workshop?timerPause=1`;
  const session = useRef<WorkshopSession | null>(null);
  const [snapshot, setSnapshot] = useState<WorkshopState | null>(null);
  const [syncError, setSyncError] = useState(false);
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const current: WorkshopSession = { abort: new AbortController(), mutation: 0, writing: false, refresh };
    session.current = current;
    setSnapshot(null);
    setSyncError(false);
    setActionError('');
    setBusy(false);
    let schedule = 0;
    let reading = false;
    let failures = 0;
    let active = false;

    function refresh() {
      window.clearTimeout(schedule);
      if (current.abort.signal.aborted || current.writing || reading) return;
      void poll();
    }

    async function poll() {
      reading = true;
      const mutation = current.mutation;
      try {
        const result = await requestWorkshop(path, accountId, current.abort.signal);
        if (current.abort.signal.aborted || mutation !== current.mutation) return;
        active = Boolean(result.timer.endsAt || result.timer.pausedRemainingMs || result.vote?.active);
        failures = 0;
        setSnapshot(observeWorkshopTimer(current, result));
        setSyncError(false);
      } catch (error) {
        if (current.abort.signal.aborted || mutation !== current.mutation) return;
        failures += 1;
        if (error instanceof RequestError && [401, 403, 404].includes(error.status)) setSnapshot(null);
        setSyncError(true);
      } finally {
        reading = false;
        if (!current.abort.signal.aborted && !current.writing) {
          const regularDelay = document.hidden ? 5_000 : active ? 1_500 : 3_000;
          const delay = failures ? Math.min(15_000, 2_000 * 2 ** (failures - 1)) : regularDelay;
          schedule = window.setTimeout(refresh, delay);
        }
      }
    }

    refresh();
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('online', refresh);
    return () => {
      current.abort.abort();
      window.clearTimeout(schedule);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('online', refresh);
      if (session.current === current) session.current = null;
    };
  }, [path, accountId]);

  async function perform(action: WorkshopAction) {
    const current = session.current;
    if (!current || current.writing) return false;
    current.writing = true;
    current.mutation += 1;
    setBusy(true);
    setActionError('');
    try {
      const result = await requestWorkshop(path, accountId, current.abort.signal, action);
      if (current.abort.signal.aborted) return false;
      setSnapshot(observeWorkshopTimer(current, result));
      setSyncError(false);
      return true;
    } catch (error) {
      if (!current.abort.signal.aborted) {
        if (error instanceof RequestError && [401, 403, 404].includes(error.status)) setSnapshot(null);
        setActionError(error instanceof RequestError ? error.message : 'Action interrompue. Réessayez.');
      }
      return false;
    } finally {
      current.writing = false;
      if (!current.abort.signal.aborted) {
        setBusy(false);
        current.refresh();
      }
    }
  }

  return { snapshot, syncError, actionError, busy, perform, refresh: () => session.current?.refresh() };
}

function clockLabel(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const secondsLabel = String(seconds % 60).padStart(2, '0');
  if (minutes >= 60) return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}:${secondsLabel}`;
  return `${String(minutes).padStart(2, '0')}:${secondsLabel}`;
}

interface Controls {
  owner: boolean;
  busy: boolean;
  perform: (action: WorkshopAction) => Promise<boolean>;
}

function TimerSection({ timer, canPause, owner, busy, perform }: Controls & { timer: TimerState; canPause: boolean }) {
  const maximumDuration = 7200;
  const extension = 60;
  const titleId = useId();
  const [now, setNow] = useState(() => performance.now());
  const [draft, setDraft] = useState<string | null>(null);
  const [finished, setFinished] = useState(false);
  const previousEnd = useRef<number | null>(null);
  const paused = timer.endsAt === null && Boolean(timer.pausedRemainingMs);
  const deadline = timer.deadline ?? null;

  useLayoutEffect(() => {
    const current = performance.now();
    setNow(current);
    if (deadline === null) {
      if (paused) setFinished(false);
      else if (previousEnd.current !== null) setFinished(current >= previousEnd.current);
      previousEnd.current = null;
      return;
    }
    setFinished(false);
    previousEnd.current = deadline;
    const update = () => {
      const current = performance.now();
      const counted = (value: number) => Math.max(0, Math.ceil((deadline - value) / 1_000));
      setNow(previous => counted(previous) === counted(current) ? previous : current);
    };
    const ticker = window.setInterval(update, 250);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearInterval(ticker);
      document.removeEventListener('visibilitychange', update);
    };
  }, [deadline, paused]);

  const duration = draft ?? String(timer.durationSeconds || 180);
  const remaining = Math.ceil(Math.max(0, paused ? timer.pausedRemainingMs ?? 0 : deadline === null ? 0 : deadline - now) / 1_000);
  const running = deadline !== null && remaining > 0;
  const done = !paused && (finished || (deadline !== null && !running));
  const planned = owner ? Math.min(maximumDuration, Math.max(0, Math.trunc(Number(duration) || 0))) : timer.durationSeconds;
  const showingRemaining = running || paused || done;
  const shown = showingRemaining ? remaining : planned;
  const progress = running || paused ? Math.min(1, remaining / Math.max(1, timer.durationSeconds)) : 0;
  const canExtend = timer.durationSeconds + extension <= maximumDuration;

  function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const seconds = Number(duration);
    if (!Number.isInteger(seconds) || seconds < 1 || seconds > maximumDuration) return;
    void perform({ action: 'timer-start', durationSeconds: seconds });
  }

  function changeDuration(next: string) {
    setDraft(next);
    setFinished(false);
  }

  return (
    <section className="workshop-card workshop-timer" aria-labelledby={titleId}>
      <header className="workshop-card-heading">
        <span className="workshop-icon"><Icon name="timer" size={17}/></span>
        <h3 id={titleId}>Minuteur</h3>
        <span className={`workshop-state${running ? ' is-running' : ''}`} role="status">{paused ? 'En pause' : running ? 'En cours' : done ? 'Terminé' : 'À l’arrêt'}</span>
      </header>
      <div className="workshop-clock">
        <time dateTime={`PT${shown}S`} role="timer" aria-live="off" aria-label={showingRemaining ? 'Temps restant' : 'Durée du minuteur'}>{clockLabel(shown)}</time>
        <div className="workshop-clock-track" aria-hidden="true"><span style={{ transform: `scaleX(${progress})` }}/></div>
      </div>
      {owner && (running || paused ? (
        <>
          <div className="workshop-actions">
            {running && <button className="button button-secondary" type="button" disabled={busy || !canExtend} onClick={() => {
              if (timer.endsAt !== null) {
                void perform({ action: 'timer-extend', expectedEndsAt: timer.endsAt, expectedTimerToken: timer.timerToken });
              }
            }}><Icon name="plus" size={13}/> Ajouter 1 minute</button>}
            {running && canPause && timer.timerToken && <button className="button button-secondary" type="button" disabled={busy} onClick={() => {
              if (timer.endsAt !== null && timer.timerToken) {
                void perform({ action: 'timer-pause', expectedEndsAt: timer.endsAt, expectedTimerToken: timer.timerToken });
              }
            }}><Icon name="pause" size={13}/> Mettre le minuteur en pause</button>}
            {paused && timer.pauseToken && <button className="button button-secondary" type="button" disabled={busy} onClick={() => {
              if (timer.pauseToken) void perform({ action: 'timer-resume', expectedPauseToken: timer.pauseToken });
            }}><Icon name="play" size={13}/> Reprendre le minuteur</button>}
            <button className="button button-secondary" type="button" disabled={busy} onClick={() => void perform({ action: 'timer-stop' })}>
              <Icon name="stop" size={13}/> Arrêter le minuteur
            </button>
          </div>
          {running && !canExtend && <small className="workshop-muted">L’ajout d’une minute dépasserait la durée maximale de deux heures.</small>}
        </>
      ) : (
        <form className="workshop-form" onSubmit={start}>
          <div className="workshop-timer-settings">
            <div className="workshop-presets" aria-label="Durées prédéfinies" role="group">
              {[60, 180, 300].map(seconds => (
                <button className="workshop-preset" type="button" key={seconds} disabled={busy} aria-pressed={Number(duration) === seconds} onClick={() => changeDuration(String(seconds))}>{seconds / 60} min</button>
              ))}
            </div>
            <label className="workshop-duration">
              <input aria-label="Durée (en secondes)" value={duration} type="number" min={1} max={maximumDuration} step={1} required disabled={busy} onChange={event => changeDuration(event.target.value)}/>
              <span aria-hidden="true">s</span>
            </label>
          </div>
          <button className="button button-primary workshop-button" type="submit" disabled={busy}>
            <Icon name="play" size={13}/> Démarrer le minuteur
          </button>
        </form>
      ))}
    </section>
  );
}

function NewVoteForm({ busy, finish, perform }: Pick<Controls, 'busy' | 'perform'> & { finish: () => void }) {
  const nextId = useRef(2);
  const [options, setOptions] = useState([{ id: 0, value: '' }, { id: 1, value: '' }]);
  const [title, setTitle] = useState('');
  const [error, setError] = useState('');

  async function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = options.map(option => option.value.trim());
    if (!title.trim() || values.some(value => !value)) {
      setError('Saisissez une question et complétez chaque option.');
      return;
    }
    if (new Set(values.map(value => value.toLocaleLowerCase('fr'))).size !== values.length) {
      setError('Chaque option doit être différente.');
      return;
    }
    setError('');
    if (await perform({ action: 'vote-start', title: title.trim(), options: values })) finish();
  }

  return (
    <form className="workshop-form workshop-vote-form" onSubmit={start}>
      <label>Question<input maxLength={140} required autoFocus value={title} disabled={busy} placeholder="Quel sujet prioriser ?" onChange={event => setTitle(event.target.value)}/></label>
      <fieldset>
        <legend>Options</legend>
        <div className="workshop-options">
          {options.map((option, index) => (
            <div className="workshop-option-input" key={option.id}>
              <input aria-label={`Option ${index + 1}`} maxLength={100} required value={option.value} placeholder={`Option ${index + 1}`} disabled={busy} onChange={event => setOptions(current => current.map(item => item.id === option.id ? { ...item, value: event.target.value } : item))}/>
              {options.length > 2 && <button className="workshop-icon-button" aria-label={`Retirer l’option ${index + 1}`} type="button" disabled={busy} onClick={() => setOptions(current => current.filter(item => item.id !== option.id))}><Icon name="remove" size={15}/></button>}
            </div>
          ))}
        </div>
      </fieldset>
      {options.length < 10 && <button className="workshop-text-button" type="button" disabled={busy} onClick={() => {
        const id = nextId.current++;
        setOptions(current => [...current, { id, value: '' }]);
      }}><Icon name="plus" size={15}/> Ajouter une option</button>}
      {error && <p className="workshop-error" role="alert">{error}</p>}
      <div className="workshop-actions">
        <button className="button button-secondary" type="button" disabled={busy} onClick={finish}>Annuler</button>
        <button className="button button-primary" type="submit" disabled={busy}>Ouvrir le vote</button>
      </div>
    </form>
  );
}

function OpenVote({ vote, owner, busy, perform }: Controls & { vote: VoteState }) {
  const name = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const chosen = draft ?? vote.myOptionId;
  const saved = Boolean(vote.myOptionId) && (draft === null || draft === vote.myOptionId);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (chosen && await perform({ action: 'vote-cast', optionId: chosen })) setDraft(null);
  }

  return (
    <>
      <form className="workshop-form" onSubmit={submit}>
        <fieldset className="workshop-choices">
          <legend>{vote.title}</legend>
          {vote.options.map(option => (
            <label className="workshop-choice" key={option.id}>
              <input type="radio" name={name} value={option.id} checked={chosen === option.id} disabled={busy} onChange={() => setDraft(option.id)}/>
              <span>{option.label}</span>
            </label>
          ))}
        </fieldset>
        {saved && <p className="workshop-vote-saved" role="status"><Icon name="check" size={15}/> Votre vote a été enregistré.</p>}
        {!saved && <button className="button button-primary workshop-button" type="submit" disabled={busy || !chosen}>{vote.myOptionId ? 'Modifier mon vote' : 'Voter'}</button>}
      </form>
      {owner && <button className="button button-secondary workshop-button" type="button" disabled={busy} onClick={() => void perform({ action: 'vote-close' })}>Clore le vote</button>}
    </>
  );
}

function VoteResults({ vote }: { vote: VoteState }) {
  const total = vote.options.reduce((sum, option) => sum + option.count, 0);
  return (
    <div className="workshop-results">
      <h4>{vote.title}</h4>
      <p className="workshop-muted">{total === 0 ? 'Aucune voix' : `${total} ${total === 1 ? 'voix exprimée' : 'voix exprimées'}`}</p>
      <ul>
        {vote.options.map(option => (
          <li key={option.id}>
            <div><span>{option.label}</span><strong aria-label={`${option.count} voix`}>{option.count}</strong></div>
            <div className="workshop-result-track" aria-hidden="true"><span style={{ transform: `scaleX(${total ? option.count / total : 0})` }}/></div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function VoteSection({ vote, owner, busy, perform }: Controls & { vote: VoteState | null }) {
  const titleId = useId();
  const [creating, setCreating] = useState(false);
  return (
    <section className="workshop-card" aria-labelledby={titleId}>
      <header className="workshop-card-heading">
        <span className="workshop-icon workshop-vote-icon"><Icon name="vote" size={17}/></span>
        <h3 id={titleId}>Vote</h3>
        {vote && <span className={`workshop-state${vote.active ? ' is-running' : ''}`} role="status">{vote.active ? 'Ouvert' : 'Clos'}</span>}
      </header>
      {vote?.active ? <OpenVote key={vote.id} vote={vote} owner={owner} busy={busy} perform={perform}/> : (
        <>
          {vote && <VoteResults vote={vote}/>}
          {!vote && !creating && <p className="workshop-muted">Aucun vote ouvert.</p>}
          {owner && (creating ? <NewVoteForm busy={busy} perform={perform} finish={() => setCreating(false)}/> : (
            <button className="button button-secondary workshop-button" type="button" disabled={busy} onClick={() => setCreating(true)}><Icon name="plus" size={15}/> Créer un vote</button>
          ))}
        </>
      )}
    </section>
  );
}

export default function Workshop({ section, boardId, accountId, role }: { section: 'timer' | 'vote'; boardId: string; accountId: string; role: Role }) {
  const { snapshot, syncError, actionError, busy, perform, refresh } = useWorkshop(boardId, accountId);
  const controls = { owner: role === 'owner', busy, perform };
  return (
    <div className="workshop" role="group" aria-label={workshopTitles[section]}>
      {!snapshot && !syncError && <p className="workshop-muted" role="status">Connexion aux outils d’atelier…</p>}
      {syncError && (
        <div className="workshop-sync-error" role="status">
          <span>{snapshot ? 'La synchronisation est interrompue.' : 'L’atelier est indisponible.'}</span>
          <button className="workshop-text-button" type="button" onClick={refresh}>Réessayer</button>
        </div>
      )}
      {actionError && <p className="workshop-error" role="alert">{actionError}</p>}
      {snapshot && (section === 'timer' ? <TimerSection timer={snapshot.timer} canPause={snapshot.timerPauseSupported === true} {...controls}/>
        : <VoteSection vote={snapshot.vote} {...controls}/>)}
    </div>
  );
}
