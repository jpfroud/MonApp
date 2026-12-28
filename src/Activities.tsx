import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import ActivityHistory from './ActivityHistory';
import ActivityResultActions, { type ActivityResultAttemptCache } from './ActivityResultActions';
import { isAudienceScope } from './activity-audience';
import { participationLink } from './activity-participation';
import { getApiError, type Point, type Role } from './model';
import './activities.css';
import { locale, plural, t } from './i18n/text.ts';
import { isOrganizationSsoDenial, organizationProofMissing } from './identity-verification-intent';
import { lostWriting, type ProtectedPlace, useUnsavedWriting } from './unsaved-writing';

type Kind = 'scale' | 'text' | 'words' | 'rank' | 'matrix' | 'quiz' | 'poll';
type MatrixValue = { row: number; column: number };
type PollValue = { choices: number[] };
type MatrixSettings = { rows: string[]; columns: string[] };
type Value = number | string | number[] | string[] | MatrixValue | PollValue;
type ScaleSettings = { minLabel: string; maxLabel: string; steps: number };
type EmptySettings = Record<string, never>;
type Settings = { kind: 'scale'; settings: ScaleSettings } | { kind: 'rank'; settings: { options: string[] } }
  | { kind: 'matrix'; settings: MatrixSettings } | { kind: 'quiz'; settings: { options: string[] } }
  | { kind: 'poll'; settings: { options: string[]; maxSelections: number } }
  | { kind: 'text' | 'words'; settings: EmptySettings };
type StartSettings = Exclude<Settings, { kind: 'quiz' }> | { kind: 'quiz'; settings: { options: string[]; correctOption: number } };
interface Results {
  responseCount: number;
  entries: { label: string; count: number }[];
  average?: number | null;
  matrix?: number[][];
  correctOption?: number;
  correctCount?: number;
  selectionCount?: number;
  omittedEntryCount?: number;
}
export type Activity = Settings & {
  id: string; prompt: string; active: boolean; myResponse: { version: number; value: Value } | null; results: Results | null;
  timing?: { endsAt: number; serverNow: number };
  speedBonus?: boolean;
  responseDeadline?: number;
};
export type StartActivityCommand = { action: 'start'; id: string; prompt: string } & StartSettings;
export type QuizRoundOptions = { durationSeconds: number; speedBonus?: boolean };
export type ActivityCommand = StartActivityCommand
  | { action: 'answer'; id: string; expectedResponseVersion: number; value: Value }
  | { action: 'close'; id: string };
interface Snapshot { activity: Activity | null; expiresInMs?: number; quizRankingEnabled?: true }
interface ActivityClock { monotonic: number; wall: number }
type ObservedSnapshot = Snapshot & { audienceDeadline?: ActivityClock };
type AudienceRankingSlot = (props: { contextKey: string; deadline: ActivityClock; collecting: boolean }) => ReactNode;
interface ActivityIdentity {
  boardId: string;
  accountId: string;
}
interface ActivitiesProps extends ActivityIdentity {
  role: Role;
  audienceControls?: (activeActivityId: string | null) => ReactNode;
  draftScope?: string;
  attemptCache: ActivityResultAttemptCache;
  getCenter: () => Point;
  onInserted: (ids: string[]) => void;
}
type ActivityPanelProps = (ActivitiesProps & { mode: 'board' }) | (ActivityIdentity & { mode: 'participant'; onProof?: (proven: boolean) => void })
  | { mode: 'audience'; scope: string; ranking?: AudienceRankingSlot };
interface Actions { busy: boolean; write: (command: ActivityCommand) => Promise<boolean> }

const kinds: Record<Kind, string> = { scale: t('Échelle'), text: t('Texte libre'), words: t('Nuage de mots'), rank: t('Classement'), matrix: t('Matrice'), quiz: t('Quiz'), poll: t('Sondage') };
const defaultScale = { minLabel: t('Pas du tout'), maxLabel: t('Tout à fait'), steps: 5 };
const tidy = (value: string) => value.replace(/\r\n?/gu, '\n').trim().normalize('NFC');
const fold = (value: string) => value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/gu, ' ').trim();
const numberFormat = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
const percentFormat = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 });
const maxAudienceLifetimeMs = 60 * 60 * 1000;
const quizPoints = (speedBonus: boolean) => speedBonus
  ? t('De 500 à 1\u202f000 points par bonne réponse selon le temps restant.')
  : t('1\u202f000 points par bonne réponse.');
const activityClock = (): ActivityClock => ({ monotonic: performance.now(), wall: Date.now() });

class ActivityRequestError extends Error {
  constructor(readonly status: number, message: string, readonly proofMissing = false, readonly accountChanged = false) { super(message); }
}

async function requestActivities(path: string, headers: Record<string, string>, signal: AbortSignal, command?: ActivityCommand): Promise<Snapshot | null> {
  const response = await fetch(path, {
    cache: 'no-store', credentials: 'same-origin', redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]),
    ...(command ? { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(command) } : { headers }),
  });
  if (!command && headers['If-None-Match'] && response.status === 304) return null;
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok || !data) throw new ActivityRequestError(response.status, getApiError(data, t('Les activités sont indisponibles.')), isOrganizationSsoDenial(response.status, data),
    !!data && typeof data === 'object' && 'code' in data && data.code === 'activity_account_changed');
  return data as Snapshot;
}

function accessLost(error: unknown) {
  return error instanceof ActivityRequestError && [401, 403, 404].includes(error.status);
}

export function observeActivityDeadline(activity: Activity, receivedAt: number, previous?: Activity | null): Activity {
  if (!activity.active || activity.kind !== 'quiz' || activity.timing === undefined) return activity;
  const { endsAt, serverNow } = activity.timing ?? {};
  const remaining = Number.isSafeInteger(endsAt) && Number.isSafeInteger(serverNow)
    ? Math.max(0, Math.min(120_000, endsAt - serverNow)) : 0;
  const previousDeadline = previous?.id === activity.id && previous.timing?.endsAt === endsAt ? previous.responseDeadline : undefined;
  return { ...activity, responseDeadline: Math.min(previousDeadline ?? Infinity, receivedAt + remaining) };
}

export function activityResponseExpired(activity: Activity) {
  return activity.responseDeadline !== undefined && performance.now() >= activity.responseDeadline;
}

function secondsUntil(deadline: number) {
  return Math.max(0, Math.ceil((deadline - performance.now()) / 1000));
}

function useResponseSeconds(deadline?: number) {
  const [seconds, setSeconds] = useState<number>();
  useEffect(() => {
    if (deadline === undefined) return;
    const end = deadline;
    let timer = 0;
    function tick() {
      window.clearTimeout(timer);
      const remaining = end - performance.now();
      const count = Math.max(0, Math.ceil(remaining / 1000));
      setSeconds(count);
      if (count) timer = window.setTimeout(tick, Math.max(1, Math.ceil(remaining - (count - 1) * 1000)));
    }
    tick();
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('pageshow', tick);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', tick);
      window.removeEventListener('pageshow', tick);
    };
  }, [deadline]);
  return deadline === undefined ? undefined : Math.min(seconds ?? Infinity, secondsUntil(deadline));
}

function useActivities(path: string, header: string, scope: string, audience: boolean, place?: ProtectedPlace, onProof?: (proven: boolean) => void) {
  const protection = useRef({ place, onProof });
  protection.current = { place, onProof };
  const session = useRef<{
    signal: AbortSignal; writing: boolean; refresh: () => void; cancelRead: () => void;
    checkExpiry: () => boolean; accessRevoked: (error?: unknown) => void; accept: (result: Snapshot, startedAt: ActivityClock) => boolean;
  } | null>(null);
  const [snapshot, setSnapshot] = useState<ObservedSnapshot | null>(null);
  const [syncError, setSyncError] = useState(false);
  const [accessDenied, setAccessDenied] = useState(false);
  const [expired, setExpired] = useState(false);
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const lifecycle = new AbortController();
    const current = { signal: lifecycle.signal, writing: false, refresh, cancelRead, accept, checkExpiry, accessRevoked };
    session.current = current;
    let reading: AbortController | null = null;
    let scheduled = 0;
    let expiryTimer = 0;
    let deadline: ActivityClock | null = null;
    let closedTag: string | null = null;
    let failures = 0;
    let active = false;

    function cancelRead() {
      window.clearTimeout(scheduled);
      reading?.abort();
      reading = null;
    }

    function accessRevoked(error?: unknown) {
      const { place, onProof } = protection.current;
      if (place && error instanceof ActivityRequestError && (error.proofMissing || error.accountChanged || error.status === 401)) {
        // Preuve expirée, session finie ou autre compte : rien ne dit plus qui regarde. La réponse commencée attend sans se montrer.
        if (onProof) {
          lostWriting.hide(place);
          onProof(false);
          if (error.accountChanged) lostWriting.erase(place);
        } else if (error.proofMissing) window.dispatchEvent(new CustomEvent(organizationProofMissing, { detail: place.boardId }));
      }
      closedTag = null;
      setSnapshot(null);
      setAccessDenied(true);
    }

    function timeRemaining(limit: ActivityClock) {
      const now = activityClock();
      // The wall clock also covers sleep on browsers that pause the monotonic clock.
      return Math.min(limit.monotonic - now.monotonic, limit.wall - now.wall);
    }

    function checkExpiry() {
      if (!deadline || timeRemaining(deadline) > 0) return false;
      if (lifecycle.signal.aborted) return true;
      lifecycle.abort();
      cancelRead();
      window.clearTimeout(expiryTimer);
      accessRevoked();
      setExpired(true);
      setSyncError(false);
      setActionError('');
      setBusy(false);
      return true;
    }

    function scheduleExpiry() {
      window.clearTimeout(expiryTimer);
      if (checkExpiry()) return false;
      if (deadline) expiryTimer = window.setTimeout(scheduleExpiry, Math.max(1, Math.ceil(timeRemaining(deadline))));
      return true;
    }

    function synced() {
      protection.current.onProof?.(true);
      failures = 0;
      setSyncError(false);
      setAccessDenied(false);
    }

    function accept(result: Snapshot, startedAt: ActivityClock) {
      const receivedAt = performance.now();
      if (audience) {
        if (checkExpiry()) return false;
        const duration = result.expiresInMs;
        if (typeof duration !== 'number' || !Number.isSafeInteger(duration) || duration < 0) {
          throw new Error(t('Échéance de participation indisponible.'));
        }
        // The request start is a conservative bound for when the server measured the lifetime.
        const remaining = Math.min(duration, maxAudienceLifetimeMs);
        deadline = {
          monotonic: Math.min(deadline?.monotonic ?? Infinity, startedAt.monotonic + remaining),
          wall: Math.min(deadline?.wall ?? Infinity, startedAt.wall + remaining),
        };
        if (!scheduleExpiry()) return false;
        const activity = result.activity;
        closedTag = activity && !activity.active && isAudienceScope(activity.id) ? `"${scope}.${activity.id}"` : null;
      }
      active = Boolean(result.activity?.active);
      const observed = audience && deadline ? { ...result, audienceDeadline: deadline } : result;
      setSnapshot(previous => result.activity ? {
        ...observed, activity: observeActivityDeadline(result.activity, receivedAt, previous?.activity),
      } : observed);
      synced();
      return true;
    }

    function refresh() {
      window.clearTimeout(scheduled);
      if (checkExpiry()) return;
      if (document.hidden) { cancelRead(); return; }
      if (current.signal.aborted || current.writing || reading) return;
      const reader = new AbortController();
      reading = reader;
      const headers: Record<string, string> = { [header]: scope };
      if (closedTag) headers['If-None-Match'] = closedTag;
      const startedAt = activityClock();
      void requestActivities(path, headers, reader.signal).then(result => {
        if (reading !== reader || checkExpiry()) return;
        if (result) accept(result, startedAt);
        else synced();
      }).catch(error => {
        if (reading !== reader || checkExpiry()) return;
        failures += 1;
        if (accessLost(error)) accessRevoked(error);
        setSyncError(true);
      }).finally(() => {
        if (reading !== reader) return;
        reading = null;
        const delay = failures ? Math.min(15_000, 2_000 * 2 ** Math.min(failures, 3)) : active ? 2_000 : 4_000;
        scheduled = window.setTimeout(refresh, audience ? delay * (0.85 + Math.random() * 0.3) : delay);
      });
    }

    refresh();
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    if (audience) window.addEventListener('pageshow', refresh);
    return () => {
      lifecycle.abort();
      cancelRead();
      window.clearTimeout(expiryTimer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
      if (audience) window.removeEventListener('pageshow', refresh);
      if (session.current === current) session.current = null;
    };
  }, [path, header, scope, audience]);

  async function write(command: ActivityCommand) {
    const current = session.current;
    if (!current || current.signal.aborted || current.checkExpiry() || current.writing) return false;
    current.writing = true;
    current.cancelRead();
    setBusy(true);
    setActionError('');
    try {
      const startedAt = activityClock();
      const result = await requestActivities(path, { [header]: scope }, current.signal, command);
      if (!result || current.signal.aborted || current.checkExpiry()) return false;
      return current.accept(result, startedAt);
    } catch (error) {
      if (!current.signal.aborted && !current.checkExpiry()) {
        if (accessLost(error)) current.accessRevoked(error);
        setActionError(error instanceof ActivityRequestError ? error.message : t('L’action a été interrompue. Réessayez.'));
      }
      return false;
    } finally {
      current.writing = false;
      if (!current.signal.aborted) {
        setBusy(false);
        current.refresh();
      }
    }
  }

  return { snapshot, syncError, accessDenied, expired, actionError, busy, write, refresh: () => session.current?.refresh() };
}

function distinct(labels: string[]) {
  const keys = labels.map(fold);
  return !keys.includes('') && new Set(keys).size === labels.length;
}

function ActivityLabels({ legend, name, removeName, add, labels, limit, change, remove }: {
  legend: string; name: (number: number) => string; removeName: (number: number) => string; add: string; labels: string[]; limit: number;
  change: (labels: string[]) => void; remove?: (index: number) => void;
}) {
  return <fieldset className="activity-options">
    <legend>{legend}</legend>
    {labels.map((label, index) => <div className="activity-option" key={index}>
      <label>{name(index + 1)}<input required maxLength={80} value={label} onChange={event => {
        const value = event.currentTarget.value;
        change(labels.map((entry, position) => position === index ? value : entry));
      }}/></label>
      {labels.length > 2 && <button className="workshop-text-button" type="button" aria-label={removeName(index + 1)}
        onClick={() => { remove?.(index); change(labels.filter((_, position) => index !== position)); }}>{t('Retirer')}</button>}
    </div>)}
    <button className="workshop-text-button" type="button" disabled={labels.length >= limit} onClick={() => change([...labels, ''])}>{add}</button>
  </fieldset>;
}

export function StartActivity({ busy, write, cancel, finish, quizOnly = false }: {
  busy: boolean;
  write: (command: StartActivityCommand, quizOptions?: QuizRoundOptions) => Promise<boolean>;
  cancel: () => void; finish: () => void; quizOnly?: boolean;
}) {
  const [kind, setKind] = useState<Kind>(quizOnly ? 'quiz' : 'scale');
  const [prompt, setPrompt] = useState('');
  const [scale, setScale] = useState(defaultScale);
  const [options, setOptions] = useState(['', '']);
  const [pollOptions, setPollOptions] = useState(['', '']);
  const [maxSelections, setMaxSelections] = useState(1);
  const [rows, setRows] = useState(['', '']);
  const [columns, setColumns] = useState(['', '']);
  const [correctOption, setCorrectOption] = useState(0);
  const [timed, setTimed] = useState(false);
  const [duration, setDuration] = useState('30');
  const [speedBonus, setSpeedBonus] = useState(false);
  const scoringDescription = useId();
  const [error, setError] = useState('');
  const attempt = useRef<{ signature: string; id: string } | null>(null);
  // Le volet fermé ou une activité ouverte par quelqu’un d’autre n’emporte pas ce qui est écrit.
  const written = [prompt, ...(kind === 'scale' ? [scale.minLabel, scale.maxLabel].filter(text => text !== defaultScale.minLabel && text !== defaultScale.maxLabel) : kind === 'poll' ? pollOptions : kind === 'matrix' ? [...rows, ...columns] : options)];
  const writing = useUnsavedWriting(written.filter(text => text.trim()).join('\n'));

  async function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    const question = tidy(prompt);
    if (!question) { setError(t('Renseignez la question de l’activité.')); return; }
    const minLabel = tidy(scale.minLabel);
    const maxLabel = tidy(scale.maxLabel);
    const choices = options.map(tidy);
    const pollChoices = pollOptions.map(tidy);
    const matrix = { rows: rows.map(tidy), columns: columns.map(tidy) };
    if (kind === 'scale' && (!minLabel || !maxLabel)) { setError(t('Renseignez les deux libellés de l’échelle.')); return; }
    if ((kind === 'rank' || kind === 'quiz') && !distinct(choices)) {
      setError(t('Renseignez des options distinctes.')); return;
    }
    if (kind === 'poll' && !distinct(pollChoices)) {
      setError(t('Renseignez des choix distincts.')); return;
    }
    if (kind === 'quiz' && (!correctOption || correctOption > choices.length)) {
      setError(t('Choisissez la réponse correcte.')); return;
    }
    const durationSeconds = quizOnly && timed ? Number(duration) : undefined;
    if (durationSeconds !== undefined && (!Number.isInteger(durationSeconds) || durationSeconds < 15 || durationSeconds > 120)) {
      setError(t('Saisissez une durée entière de 15 à 120 secondes.')); return;
    }
    if (kind === 'matrix' && (!distinct(matrix.rows) || !distinct(matrix.columns))) {
      setError(t('Renseignez des libellés distincts sur chaque axe.')); return;
    }
    let details: StartSettings;
    switch (kind) {
      case 'scale': details = { kind, settings: { minLabel, maxLabel, steps: scale.steps } }; break;
      case 'rank': details = { kind, settings: { options: choices } }; break;
      case 'quiz': details = { kind, settings: { options: choices, correctOption } }; break;
      case 'poll': details = { kind, settings: { options: pollChoices, maxSelections } }; break;
      case 'matrix': details = { kind, settings: matrix }; break;
      default: details = { kind, settings: {} };
    }
    const quizOptions = durationSeconds === undefined ? undefined : { durationSeconds, ...(speedBonus && { speedBonus }) };
    const signature = JSON.stringify([question, details, quizOptions]);
    const id = attempt.current?.signature === signature ? attempt.current.id : crypto.randomUUID();
    attempt.current = { signature, id };
    writing.done();
    if (await write({ action: 'start', id, prompt: question, ...details }, quizOptions)) finish();
    else writing.again();
  }

  return <form className="activity-form" onSubmit={start}>
    <fieldset disabled={busy}>
      {!quizOnly && <label>{t('Type d’activité')}<select autoFocus value={kind} onChange={event => { setKind(event.currentTarget.value as Kind); setError(''); }}>
        {Object.entries(kinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>}
      <label>{t('Question de l’activité')}<textarea autoFocus={quizOnly} required rows={2} maxLength={180} value={prompt} onChange={event => setPrompt(event.currentTarget.value)}/></label>
      {kind === 'scale' && <>
        <label>{t('Libellé minimum')}<input required maxLength={64} value={scale.minLabel} onChange={event => setScale({ ...scale, minLabel: event.currentTarget.value })}/></label>
        <label>{t('Libellé maximum')}<input required maxLength={64} value={scale.maxLabel} onChange={event => setScale({ ...scale, maxLabel: event.currentTarget.value })}/></label>
        <label>{t('Nombre de niveaux')}<select value={scale.steps} onChange={event => setScale({ ...scale, steps: Number(event.currentTarget.value) })}>
          {Array.from({ length: 9 }, (_, index) => <option key={index + 2}>{index + 2}</option>)}
        </select></label>
      </>}
      {(kind === 'rank' || kind === 'quiz') && <ActivityLabels legend={kind === 'rank' ? t('Options du classement') : t('Réponses proposées')}
        name={number => t('Option {number}', { number })} removeName={number => t('Retirer option {number}', { number })} add={t('Ajouter une option')} labels={options} limit={8} change={setOptions} remove={index => {
          setCorrectOption(current => current === index + 1 ? 0 : current > index + 1 ? current - 1 : current);
        }}/>}
      {kind === 'quiz' && <label>{t('Réponse correcte')}<select required value={correctOption || ''} onChange={event => setCorrectOption(Number(event.currentTarget.value))}>
        <option value="">{t('Choisir une option')}</option>
        {options.map((option, index) => <option key={index} value={index + 1}>{tidy(option) || t('Option {number}', { number: index + 1 })}</option>)}
      </select></label>}
      {quizOnly && <>
        <label>{t('Temps de réponse')}<select value={timed ? 'timed' : 'unlimited'} onChange={event => {
          const nextTimed = event.currentTarget.value === 'timed';
          setTimed(nextTimed);
          if (!nextTimed) setSpeedBonus(false);
          setDuration('30');
          setError('');
        }}>
          <option value="unlimited">{t('Sans limite')}</option>
          <option value="timed">{t('Chronométrée')}</option>
        </select></label>
        {timed ? <>
          <label>{t('Durée en secondes')}<input type="number" required min={15} max={120} step={1} value={duration}
            onChange={event => setDuration(event.currentTarget.value)}/></label>
          <fieldset className="activity-quiz" aria-describedby={scoringDescription}>
            <legend>{t('Barème du quiz')}</legend>
            <label><input type="radio" name={scoringDescription} checked={!speedBonus} onChange={() => setSpeedBonus(false)}/>{t('Barème fixe')}</label>
            <label><input type="radio" name={scoringDescription} checked={speedBonus} onChange={() => setSpeedBonus(true)}/>{t('Bonus de vitesse')}</label>
          </fieldset>
          <p id={scoringDescription} className="workshop-muted">{quizPoints(speedBonus)}</p>
        </> : <p className="workshop-muted">{t('Barème fixe · {quizPoints}', { quizPoints: quizPoints(false) })}</p>}
      </>}
      {kind === 'poll' && <>
        <ActivityLabels legend={t('Options du sondage')} name={number => t('Choix {number}', { number })} removeName={number => t('Retirer choix {number}', { number })} add={t('Ajouter un choix')} labels={pollOptions} limit={20}
          change={next => { setPollOptions(next); setMaxSelections(current => Math.min(current, next.length)); }}/>
        <label>{t('Choix maximum par réponse')}<select value={maxSelections} onChange={event => setMaxSelections(Number(event.currentTarget.value))}>
          {pollOptions.map((_, index) => <option key={index} value={index + 1}>{index + 1}</option>)}
        </select></label>
      </>}
      {kind === 'matrix' && <>
        <ActivityLabels legend={t('Lignes de la matrice')} name={number => t('Ligne {number}', { number })} removeName={number => t('Retirer ligne {number}', { number })} add={t('Ajouter une ligne')} labels={rows} limit={6} change={setRows}/>
        <ActivityLabels legend={t('Colonnes de la matrice')} name={number => t('Colonne {number}', { number })} removeName={number => t('Retirer colonne {number}', { number })} add={t('Ajouter une colonne')} labels={columns} limit={6} change={setColumns}/>
      </>}
      {error && <p className="workshop-error" role="alert">{error}</p>}
      <div className="activity-actions">
        <button className="button button-secondary" type="button" onClick={() => { writing.done(); cancel(); }}>{t('Annuler')}</button>
        <button className="button button-primary" type="submit">{t('Démarrer l’activité')}</button>
      </div>
    </fieldset>
  </form>;
}

function matrixValue(value: Value | null): value is MatrixValue {
  return value !== null && typeof value === 'object' && 'row' in value && 'column' in value;
}

function pollValue(value: Value | null): value is PollValue {
  return value !== null && typeof value === 'object' && 'choices' in value;
}

function MatrixGrid({ settings, label, cell }: { settings: MatrixSettings; label: string; cell: (row: number, column: number) => ReactNode }) {
  return <div className="activity-matrix-scroll" tabIndex={0} role="region" aria-label={label}>
    <table className="activity-matrix">
      <caption className="sr-only">{label}</caption>
      <thead><tr><td />{settings.columns.map(column => <th key={column} scope="col">{column}</th>)}</tr></thead>
      <tbody>{settings.rows.map((row, rowIndex) => <tr key={row}>
        <th scope="row">{row}</th>
        {settings.columns.map((column, columnIndex) => <td key={column}>{cell(rowIndex, columnIndex)}</td>)}
      </tr>)}</tbody>
    </table>
  </div>;
}

function answerValue(activity: Activity, draft: Value | null): Value | null {
  if (activity.kind === 'scale' || activity.kind === 'quiz') return typeof draft === 'number' ? draft : null;
  if (activity.kind === 'matrix') return matrixValue(draft) ? draft : null;
  if (activity.kind === 'poll') return pollValue(draft) && draft.choices.length ? draft : null;
  if (activity.kind === 'text') return typeof draft === 'string' ? tidy(draft) || null : null;
  if (!Array.isArray(draft)) return null;
  if (activity.kind === 'rank') return draft;
  const words = new Map<string, string>();
  for (const entry of draft) {
    if (typeof entry !== 'string') return null;
    const label = tidy(entry);
    if (!label) continue;
    const key = fold(label);
    if (!key) return null;
    if (!words.has(key)) words.set(key, label);
  }
  return words.size ? [...words.values()] : null;
}

function AnswerFields({ activity, value, change }: { activity: Activity; value: Value | null; change: (value: Value) => void }) {
  const radioName = useId();
  if (activity.kind === 'matrix') {
    const { settings } = activity;
    const choice = matrixValue(value) ? value : null;
    return <fieldset><legend>{t('Votre case')}</legend>
      <MatrixGrid settings={settings} label={t('Choix de la matrice')} cell={(row, column) => <input type="radio" name={radioName}
        aria-label={`${settings.rows[row]} – ${settings.columns[column]}`} checked={choice?.row === row && choice.column === column}
        onChange={() => change({ row, column })}/>}/>
    </fieldset>;
  }
  if (activity.kind === 'quiz') return <fieldset className="activity-quiz">
    <legend>{t('Votre choix')}</legend>
    {activity.settings.options.map((option, index) => <label key={option}>
      <input type="radio" name={radioName} checked={value === index + 1} onChange={() => change(index + 1)}/>{option}
    </label>)}
  </fieldset>;
  if (activity.kind === 'poll') {
    const { options, maxSelections } = activity.settings;
    const selected = pollValue(value) ? value.choices : [];
    const multiple = maxSelections > 1;
    return <fieldset className="activity-quiz">
      <legend>{multiple ? t('Vos choix · {maxSelections} au maximum', { maxSelections }) : t('Votre choix')}</legend>
      {options.map((option, index) => {
        const choice = index + 1;
        const checked = selected.includes(choice);
        return <label key={option}>
          <input type={multiple ? 'checkbox' : 'radio'} name={radioName} checked={checked}
            disabled={multiple && !checked && selected.length >= maxSelections}
            onChange={() => {
              if (!multiple) { change({ choices: [choice] }); return; }
              const choices = checked ? selected.filter(value => value !== choice) : [...selected, choice];
              change({ choices: choices.sort((left, right) => left - right) });
            }}/>{option}
        </label>;
      })}
    </fieldset>;
  }
  if (activity.kind === 'scale') {
    const { minLabel, maxLabel, steps } = activity.settings;
    return <fieldset>
      <legend>{t('Votre note')}</legend>
      <div className="activity-scale-labels"><span>1 · {minLabel}</span><span>{steps} · {maxLabel}</span></div>
      <div className="activity-scale">{Array.from({ length: steps }, (_, index) => {
        const step = index + 1;
        return <label key={step}><input type="radio" name={radioName} checked={value === step} onChange={() => change(step)}/>{step}</label>;
      })}</div>
    </fieldset>;
  }
  if (activity.kind === 'text') return <label>{t('Votre réponse')}<textarea rows={3} maxLength={500} value={typeof value === 'string' ? value : ''}
    onChange={event => change(event.currentTarget.value)}/></label>;
  if (activity.kind === 'words') {
    const words = Array.isArray(value) ? value : [];
    return <fieldset><legend>{t('Vos mots')}</legend>
      {Array.from({ length: 3 }, (_, index) => <label key={index}>{t('Mot {number}', { number: index + 1 })}<input maxLength={32} value={words[index] ?? ''}
        onChange={event => { const next = event.currentTarget.value; change(Array.from({ length: 3 }, (_, position) => position === index ? next : String(words[position] ?? ''))); }}/></label>)}
    </fieldset>;
  }
  if (activity.kind !== 'rank') return null;
  const { options } = activity.settings;
  const ordering = Array.isArray(value) ? value.map(Number) : options.map((_, index) => index);
  function move(index: number, offset: number) {
    const destination = index + offset;
    if (destination < 0 || destination >= ordering.length) return;
    const next = [...ordering];
    [next[index], next[destination]] = [next[destination], next[index]];
    change(next);
  }
  return <fieldset><legend>{t('Votre classement')}</legend><ol className="activity-rank">
    {ordering.map((entry, index) => <li key={entry}>
      <span>{options[entry]}</span>
      <button className="button button-secondary" type="button" aria-label={t('Monter {options}', { options: options[entry] })} aria-disabled={index === 0} onClick={() => move(index, -1)}>↑</button>
      <button className="button button-secondary" type="button" aria-label={t('Descendre {options}', { options: options[entry] })} aria-disabled={index === ordering.length - 1} onClick={() => move(index, 1)}>↓</button>
    </li>)}
  </ol></fieldset>;
}

export function OpenActivity({ activity, facilitator, busy, write, renderBeforeAnswer }: Actions & {
  activity: Activity; facilitator: boolean; renderBeforeAnswer?: (expired: boolean) => ReactNode;
}) {
  const [draft, setDraft] = useState<{ value: Value; version: number } | null>(null);
  const seconds = useResponseSeconds(activity.responseDeadline);
  const expired = seconds === 0;
  const version = activity.myResponse?.version ?? 0;
  const value = draft?.value ?? activity.myResponse?.value ?? (activity.kind === 'rank' ? activity.settings.options.map((_, index) => index) : null);
  const response = answerValue(activity, value);
  const saved = !!activity.myResponse && JSON.stringify(response) === JSON.stringify(activity.myResponse.value);
  const conflict = draft !== null && draft.version !== version && !saved;

  const typed = typeof draft?.value === 'string' ? [draft.value] : Array.isArray(draft?.value) ? draft.value.filter(item => typeof item === 'string') : [];
  const writing = useUnsavedWriting(saved ? '' : typed.filter(text => text.trim()).join('\n'));

  async function answer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (response === null || conflict || saved || busy || activityResponseExpired(activity)) return;
    writing.done();
    if (await write({ action: 'answer', id: activity.id, expectedResponseVersion: draft?.version ?? version, value: response })) setDraft(null);
    else writing.again();
  }

  return <>
    {renderBeforeAnswer?.(expired)}
    <h4 className="activity-question">{activity.prompt}</h4>
    {activity.kind === 'quiz' && typeof activity.speedBonus === 'boolean' && <p className="workshop-muted">
      {activity.speedBonus ? t('Bonus de vitesse') : t('Barème fixe')} · {quizPoints(activity.speedBonus)}
    </p>}
    {seconds !== undefined && <div className="activity-response-timer" data-expired={expired}>
      <span>{t('Temps restant')}</span>
      <time dateTime={`PT${seconds}S`} role="timer" aria-live="off" aria-label={t('Temps restant pour répondre')}>
        {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
      </time>
      <span role="status">{expired ? t('Temps écoulé. Les réponses sont arrêtées.') : ''}</span>
    </div>}
    {(activity.kind === 'text' || activity.kind === 'words') && <p className="workshop-muted">{t('Les résultats sont publiés sans nom. Évitez les informations qui vous identifient.')}</p>}
    <form className="activity-form" onSubmit={answer}>
      <fieldset disabled={busy} aria-disabled={expired || undefined} onClickCapture={event => {
        if (activityResponseExpired(activity)) { event.preventDefault(); event.stopPropagation(); }
      }}>
        <AnswerFields activity={activity} value={value} change={next => {
          if (!activityResponseExpired(activity)) setDraft({ value: next, version: draft && !saved ? draft.version : version });
        }}/>
        {conflict && <div className="activity-conflict" role="alert">
          <p>{t('Votre réponse enregistrée a changé.')}</p>
          <button className="workshop-text-button" type="button" onClick={() => setDraft(null)}>{t('Reprendre la réponse enregistrée')}</button>
          <button className="workshop-text-button" type="button" onClick={() => { if (draft) setDraft({ ...draft, version }); }}>{t('Garder ma réponse')}</button>
        </div>}
        {saved && <p className="workshop-vote-saved" role="status">{t('Votre réponse a été enregistrée.')}</p>}
        <button className="button button-primary workshop-button" type="submit" disabled={response === null || conflict || saved}>{t('Envoyer ma réponse')}</button>
      </fieldset>
    </form>
    {facilitator && <button className="button button-secondary workshop-button" type="button" disabled={busy}
      onClick={() => void write({ action: 'close', id: activity.id })}>{t('Clore l’activité')}</button>}
  </>;
}

export function ActivityResults({ activity, results }: { activity: Activity; results: Results }) {
  const title = useId();
  const { kind } = activity;
  const max = kind === 'poll' ? Math.max(1, results.responseCount) : Math.max(1, ...results.entries.map(entry => entry.count));
  const bars = kind === 'scale' || kind === 'rank' || kind === 'quiz' || kind === 'poll';
  return <section className="activity-results" aria-labelledby={title}>
    <h4 id={title}>{t('Résultats de l’activité')}</h4>
    <p className="activity-question">{activity.prompt}</p>
    <p className="workshop-muted">{(results.responseCount ? plural(results.responseCount, '1 réponse', '{count} réponses', { count: results.responseCount }) : t('0 réponse'))}</p>
    {kind === 'poll' && <p className="workshop-muted">{t('Total des sélections · {value}. Les pourcentages portent sur les répondants.', { value: numberFormat.format(results.selectionCount ?? 0) })}</p>}
    {results.omittedEntryCount !== undefined && <p className="workshop-muted">{plural(results.omittedEntryCount, 'La synthèse conserve 100 libellés. {omittedEntryCount} autres libellés ont été écartés.', 'La synthèse conserve 100 libellés. {omittedEntryCount} autres libellés ont été écartés.', { omittedEntryCount: results.omittedEntryCount })}</p>}
    {kind === 'scale' && typeof results.average === 'number' && <p className="activity-average">{t('Moyenne · {average} / {steps}', { average: numberFormat.format(results.average), steps: activity.settings.steps })}</p>}
    {kind === 'matrix' && results.matrix && <MatrixGrid settings={activity.settings} label={t('Comptage des réponses')} cell={(row, column) => results.matrix?.[row]?.[column] ?? 0}/>}
    {kind === 'quiz' && typeof results.correctOption === 'number' && <p className="activity-average">
      {t('Bonne réponse · {answer} ({correct}/{total})', { answer: activity.settings.options[results.correctOption - 1], correct: results.correctCount ?? 0, total: results.responseCount })}
    </p>}
    {!!results.entries.length && <ul className={kind === 'words' ? 'activity-cloud' : 'activity-results-list'}>
      {results.entries.map(({ label, count }) => {
        const countLabel = kind === 'poll' ? `${count} · ${percentFormat.format(count / max)}` : kind === 'rank' ? plural(count, '{count} point', '{count} points', { count })
          : kind === 'scale' ? plural(count, '{count} note', '{count} notes', { count })
            : kind === 'quiz' ? (count ? plural(count, '1 réponse', '{count} réponses', { count: count }) : t('0 réponse'))
              : plural(count, '{count} occurrence', '{count} occurrences', { count });
        return <li key={label}>
          <div className="activity-result-value"><span style={kind === 'words' ? { fontSize: `${0.8 + count / max * 0.45}rem` } : undefined}>{label}</span>
            <strong>{countLabel}</strong></div>
          {bars && <div className="workshop-result-track" aria-hidden="true"><span style={{ transform: `scaleX(${count / max})` }}/></div>}
        </li>;
      })}
    </ul>}
  </section>;
}

function ParticipationLink({ boardId }: { boardId: string }) {
  const [copyStatus, setCopyStatus] = useState<'copied' | 'manual' | null>(null);
  const url = participationLink(boardId).href;

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopyStatus('copied');
    } catch {
      setCopyStatus('manual');
    }
  }

  return <div className="activity-participation-link">
    <button className="button button-secondary workshop-button" type="button" onClick={() => void copy()}>{t('Copier le lien de participation')}</button>
    {copyStatus === 'copied' && <p className="workshop-muted" role="status">{t('Lien de participation copié.')}</p>}
    {copyStatus === 'manual' && <label className="activity-form">{t('Lien de participation')}
      <input readOnly value={url} onFocus={event => event.currentTarget.select()}/>
    </label>}
  </div>;
}

function ActivityPanel(props: ActivityPanelProps) {
  const audience = props.mode === 'audience';
  const path = audience ? '/api/audience/round' : `/api/boards/${encodeURIComponent(props.boardId)}/activities`;
  const scope = audience ? props.scope : props.accountId;
  const title = useId();
  const createButton = useRef<HTMLButtonElement>(null);
  const [creatingFor, setCreatingFor] = useState<string | null>();
  const { snapshot, syncError, accessDenied, expired, actionError, busy, write, refresh } = useActivities(
    path, audience ? 'X-Canevif-Activity-Session' : 'X-Canevif-Account', scope, audience,
    audience ? undefined : { accountId: props.accountId, boardId: props.boardId }, props.mode === 'participant' ? props.onProof : undefined,
  );
  const facilitator = props.mode === 'board' && (props.role === 'owner' || props.role === 'editor');
  const denied = props.mode !== 'board' && accessDenied;
  const Heading = props.mode === 'board' ? 'h3' : 'h2';
  const activity = snapshot?.activity;
  const previousActivity = activity?.id ?? null;
  const creating = creatingFor === previousActivity;
  const actions = { busy, write };
  return <><section className="workshop-card activities" aria-labelledby={title}>
    <header className="workshop-card-heading">
      <span className="workshop-icon activities-icon" aria-hidden="true">▥</span>
      <Heading id={title}>{t('Activités')}</Heading>
      {activity && <span className={`workshop-state${activity.active ? ' is-running' : ''}`} role="status">{activity.active ? t('En cours') : t('Clôturée')}</span>}
    </header>
    {props.mode === 'board' && props.role === 'owner' && <>
      <ParticipationLink boardId={props.boardId}/>
      {props.audienceControls?.(activity?.active ? activity.id : null)}
    </>}
    {props.mode !== 'audience' && snapshot && !accessDenied && <ActivityHistory boardId={props.boardId} accountId={props.accountId}
      renderActivity={past => past.results && <>
        <ActivityResults activity={past} results={past.results}/>
        {props.mode === 'board' && facilitator && past.id !== activity?.id && <ActivityResultActions
          boardId={props.boardId} accountId={props.accountId} activityId={past.id} draftScope={props.draftScope}
          attemptCache={props.attemptCache} getCenter={props.getCenter} onInserted={props.onInserted}/>}
      </>}/>}
    {!snapshot && !syncError && !actionError && !denied && <p className="workshop-muted" role="status">{t('Chargement des activités…')}</p>}
    {denied && <div className="workshop-sync-error">
      <p role="alert">{audience ? t('Cette participation a expiré ou a été fermée.') : t('Cet atelier n’est plus accessible avec ce compte.')}</p>
      {!expired && <button className="workshop-text-button" type="button" onClick={refresh}>{t('Réessayer')}</button>}
    </div>}
    {syncError && !denied && <div className="workshop-sync-error" role="status">
      <span>{t('Les activités sont momentanément indisponibles.')}</span>
      <button className="workshop-text-button" type="button" onClick={refresh}>{t('Réessayer')}</button>
    </div>}
    {actionError && !denied && <p className="workshop-error" role="alert">{actionError}</p>}
    {activity?.active ? <OpenActivity key={activity.id} activity={activity} facilitator={facilitator} {...actions}/> : <>
      {activity?.results && <ActivityResults activity={activity} results={activity.results}/>}
      {activity?.results && props.mode === 'board' && facilitator && <ActivityResultActions boardId={props.boardId} accountId={props.accountId} activityId={activity.id}
        draftScope={props.draftScope} attemptCache={props.attemptCache} getCenter={props.getCenter} onInserted={props.onInserted}/>}
      {snapshot && !activity && !creating && <p className="workshop-muted">{t('Aucune activité ouverte.')}</p>}
      {snapshot && facilitator && (creating ? <StartActivity {...actions} finish={() => setCreatingFor(undefined)} cancel={() => {
        setCreatingFor(undefined);
        requestAnimationFrame(() => createButton.current?.focus());
      }}/> : <button ref={createButton} className="button button-secondary workshop-button" type="button" disabled={busy}
        onClick={() => setCreatingFor(previousActivity)}>{t('Créer une activité')}</button>)}
    </>}
  </section>
    {props.mode === 'audience' && !denied && snapshot?.quizRankingEnabled === true && snapshot.audienceDeadline &&
      props.ranking?.({
        contextKey: `${activity?.id ?? ''}:${Boolean(activity?.active)}:${Boolean(activity?.myResponse)}`,
        deadline: snapshot.audienceDeadline,
        collecting: activity?.active === true,
      })}
  </>;
}

export default function Activities(props: ActivitiesProps) {
  return <ActivityPanel key={`${props.boardId}:${props.accountId}`} mode="board" {...props}/>;
}

export function ParticipantActivities(props: ActivityIdentity & { /** Le serveur refuse faute de preuve d’identité, ou vient de répondre. */ onProof?: (proven: boolean) => void }) {
  return <ActivityPanel key={`${props.boardId}:${props.accountId}`} mode="participant" {...props}/>;
}

export function AudienceActivities({ scope, ranking }: { scope: string; ranking?: AudienceRankingSlot }) {
  return <ActivityPanel key={scope} mode="audience" scope={scope} ranking={ranking}/>;
}
