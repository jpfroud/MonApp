import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { getApiError, type Point } from './model';
import './private-workshop.css';

interface Props {
  boardId: string;
  accountId: string;
  revision: number;
  getCenter: () => Point;
}

type RoundOptions = { anonymous: boolean; allowOthersToClose: boolean; allowSelfReveal: boolean };
type Round = RoundOptions & { id: string; initiatorId: string; startedAt: string };
type PrivateNote = Point & { id: string; text: string };
type Permissions = { canStart: boolean; canSubmit: boolean; canConfigure: boolean; canRevealOwn: boolean; canClose: boolean };
type Snapshot = { round: Round | null; notes: PrivateNote[]; permissions: Permissions };
type PublishAction = 'reveal-own' | 'close';
type Action =
  | ({ action: 'start' } & RoundOptions)
  | { action: 'settings'; roundId: string; allowSelfReveal: boolean }
  | ({ action: 'save-note'; roundId: string; noteId: string; text: string } & Point)
  | { action: 'delete-note'; roundId: string; noteId: string }
  | { action: PublishAction; roundId: string };
type Perform = (action: Action) => Promise<boolean>;
type Session = { abort: AbortController; read: AbortController | null; writing: boolean; verifying: boolean; refresh: () => void };

const noteTextLimit = 1_000;

class RequestError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

async function request(path: string, accountId: string, signal: AbortSignal, action?: Action): Promise<Snapshot> {
  const response = await fetch(path, {
    credentials: 'same-origin',
    cache: 'no-store',
    signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]),
    headers: { 'X-MonApp-Account': accountId, ...(action && { 'Content-Type': 'application/json' }) },
    ...(action && { method: 'POST', body: JSON.stringify(action) }),
  });
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new RequestError(response.status, getApiError(data, 'L’action n’a pas pu être effectuée.'));
  if (!data || typeof data !== 'object' || !('round' in data) || !('permissions' in data) || !data.permissions || !('notes' in data) || !Array.isArray(data.notes)) {
    throw new Error('Réponse d’atelier privé indisponible.');
  }
  return data as Snapshot;
}

function usePrivateWorkshop(boardId: string, accountId: string, revision: number) {
  const path = `/api/boards/${encodeURIComponent(boardId)}/private-workshop`;
  const session = useRef<Session | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [syncError, setSyncError] = useState(false);
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);
  const [verifying, setVerifying] = useState(false);

  useEffect(() => {
    const current: Session = { abort: new AbortController(), read: null, writing: false, verifying: false, refresh };
    session.current = current;

    function refresh() {
      if (current.abort.signal.aborted || current.writing) return;
      current.read?.abort();
      const read = new AbortController();
      current.read = read;
      void request(path, accountId, read.signal).then(result => {
        if (read.signal.aborted) return;
        current.verifying = false;
        setVerifying(false);
        setSnapshot(result);
        setSyncError(false);
      }).catch(error => {
        if (read.signal.aborted) return;
        if (error instanceof RequestError && [401, 403, 404].includes(error.status)) setSnapshot(null);
        setSyncError(true);
      });
    }

    function refreshWhenVisible() {
      if (!document.hidden) refresh();
    }

    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      current.abort.abort();
      current.read?.abort();
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
      session.current = null;
    };
  }, [path, accountId]);

  useEffect(() => { session.current?.refresh(); }, [path, accountId, revision]);

  async function perform(action: Action) {
    const current = session.current;
    if (!current || current.writing) return false;
    if (current.verifying && action.action !== 'save-note' && action.action !== 'delete-note') return false;
    current.writing = true;
    current.read?.abort();
    setBusy(true);
    setActionError('');
    try {
      const result = await request(path, accountId, current.abort.signal, action);
      if (current.abort.signal.aborted) return false;
      setSnapshot(result);
      setSyncError(false);
      return true;
    } catch (error) {
      if (current.abort.signal.aborted) return false;
      const uncertain = !(error instanceof RequestError) || error.status >= 500 || error.status === 408;
      if (uncertain) {
        current.verifying = true;
        setVerifying(true);
      }
      if (error instanceof RequestError) {
        if ([401, 403, 404].includes(error.status)) setSnapshot(null);
        setActionError(error.message);
      } else {
        setActionError(action.action === 'save-note'
          ? 'Réponse d’enregistrement indisponible. Votre texte est conservé dans le formulaire.'
          : 'Réponse du serveur indisponible.');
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

  return { snapshot, syncError, actionError, busy, verifying, perform, refresh: () => session.current?.refresh() };
}

function StartRound({ busy, perform }: { busy: boolean; perform: Perform }) {
  const [options, setOptions] = useState<RoundOptions>({ anonymous: true, allowOthersToClose: false, allowSelfReveal: false });
  const flags = [
    { key: 'anonymous', label: 'Publier sans nom d’auteur' },
    { key: 'allowOthersToClose', label: 'Autoriser les autres éditeurs à clore le tour' },
    { key: 'allowSelfReveal', label: 'Autoriser les participants à publier leurs notes' },
  ] as const;
  return <form className="private-workshop-form" onSubmit={event => {
    event.preventDefault();
    void perform({ action: 'start', ...options });
  }}>
    <fieldset className="private-workshop-options" disabled={busy}>
      <legend>Réglages du tour privé</legend>
      {flags.map(({ key, label }) => <label className="private-workshop-check" key={key}>
        <input type="checkbox" checked={options[key]} onChange={event => setOptions({ ...options, [key]: event.target.checked })}/>
        <span>{label}</span>
      </label>)}
    </fieldset>
    <button className="button button-primary private-workshop-button" type="submit" disabled={busy}>Ouvrir le tour privé</button>
  </form>;
}

function ActiveRound({ round, notes, permissions, busy, controlsUnavailable, perform, getCenter }: {
  round: Round;
  notes: PrivateNote[];
  permissions: Permissions;
  busy: boolean;
  controlsUnavailable: boolean;
  perform: Perform;
  getCenter: () => Point;
}) {
  const [draft, setDraft] = useState<{ text: string; note?: Omit<PrivateNote, 'text'> }>({ text: '' });
  const [confirmation, setConfirmation] = useState<PublishAction | null>(null);
  const [saved, setSaved] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const saving = useRef(false);
  const cancel = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const prompt = useId();
  const hasDraft = Boolean(draft.note || draft.text);
  const blocked = busy || confirmation !== null;
  const canPublish = confirmation === 'close' ? permissions.canClose : permissions.canRevealOwn && notes.length > 0;

  useEffect(() => {
    if (confirmation) cancel.current?.focus();
  }, [confirmation]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draft.text.trim();
    if (blocked || saving.current || !text) return;
    const note = draft.note ?? { ...getCenter(), id: crypto.randomUUID() };
    saving.current = true;
    setDraft({ text: draft.text, note });
    setSaved(false);
    try {
      if (await perform({ action: 'save-note', roundId: round.id, noteId: note.id, text, x: note.x, y: note.y })) {
        setDraft({ text: '' });
        setSaved(true);
        field.current?.focus();
      }
    } finally {
      saving.current = false;
    }
  }

  function confirm(action: PublishAction, trigger: HTMLButtonElement) {
    opener.current = trigger;
    setConfirmation(action);
  }

  function closeConfirmation() {
    setConfirmation(null);
    opener.current?.focus();
  }

  return <>
    <p className="private-workshop-detail">Les notes restent visibles par leur auteur jusqu’à leur publication. {round.anonymous ? 'La publication est anonyme.' : 'L’historique indiquera leur auteur.'}</p>
    {round.allowOthersToClose && <p className="private-workshop-detail">Les éditeurs peuvent clore ce tour.</p>}
    {permissions.canSubmit && <>
      <form className="private-workshop-form" onSubmit={save}>
        <label className="private-workshop-field">
          <span>Votre note privée</span>
          <textarea ref={field} value={draft.text} maxLength={noteTextLimit} rows={3} required readOnly={blocked} onChange={event => {
            setDraft({ ...draft, text: event.target.value });
            setSaved(false);
          }}/>
        </label>
        <div className="private-workshop-actions">
          <button className="button button-primary private-workshop-button" type="submit" disabled={blocked || !draft.text.trim()}>Enregistrer la note privée</button>
          {hasDraft && <button className="workshop-text-button" type="button" disabled={blocked} onClick={() => { setDraft({ text: '' }); field.current?.focus(); }}>Annuler la saisie</button>}
        </div>
      </form>
      <p className="sr-only" role="status">{saved ? 'Note privée enregistrée.' : ''}</p>
      {notes.length > 0 ? <ul className="private-workshop-notes" aria-label="Vos notes privées">
        {notes.map((note, i) => <li key={note.id}>
          <p>{note.text}</p>
          <div className="private-workshop-actions">
            <button className="workshop-text-button" type="button" disabled={blocked || hasDraft} aria-label={`Modifier la note ${i + 1}`} onClick={() => {
              setDraft({ text: note.text, note: { id: note.id, x: note.x, y: note.y } });
              setSaved(false);
              field.current?.focus();
            }}>Modifier</button>
            <button className="workshop-text-button" type="button" disabled={blocked || draft.note?.id === note.id} aria-label={`Retirer la note ${i + 1}`} onClick={() => void perform({ action: 'delete-note', roundId: round.id, noteId: note.id })}>Retirer</button>
          </div>
        </li>)}
      </ul> : <p className="private-workshop-detail">Vous n’avez aucune note privée enregistrée.</p>}
    </>}
    {permissions.canConfigure && <label className="private-workshop-check">
      <input type="checkbox" disabled={blocked || controlsUnavailable} checked={round.allowSelfReveal} onChange={event => void perform({ action: 'settings', roundId: round.id, allowSelfReveal: event.target.checked })}/>
      <span>Autoriser les participants à publier leurs notes</span>
    </label>}
    {(permissions.canRevealOwn && notes.length > 0 || permissions.canClose) && <div className="private-workshop-actions">
      {permissions.canRevealOwn && notes.length > 0 && <button className="button button-secondary private-workshop-button" type="button" disabled={busy || controlsUnavailable || hasDraft} aria-expanded={confirmation === 'reveal-own'} onClick={event => confirm('reveal-own', event.currentTarget)}>Publier mes notes</button>}
      {permissions.canClose && <button className="button button-secondary private-workshop-button" type="button" disabled={busy || controlsUnavailable || hasDraft} aria-expanded={confirmation === 'close'} onClick={event => confirm('close', event.currentTarget)}>Clore le tour</button>}
    </div>}
    {confirmation && <div className="private-workshop-confirm" role="group" aria-labelledby={prompt}>
      <p id={prompt}>{confirmation === 'close' ? 'Clore le tour et publier toutes les notes déjà enregistrées sur le tableau ?' : 'Publier vos notes privées sur le tableau ?'}</p>
      <div className="private-workshop-actions">
        <button ref={cancel} className="button button-secondary private-workshop-button" type="button" onClick={closeConfirmation}>Annuler</button>
        <button className="button button-primary private-workshop-button" type="button" disabled={busy || controlsUnavailable || !canPublish} onClick={() => {
          closeConfirmation();
          void perform({ action: confirmation, roundId: round.id });
        }}>Confirmer la publication</button>
      </div>
    </div>}
  </>;
}

function PrivateWorkshopPanel({ boardId, accountId, revision, getCenter }: Props) {
  const title = useId();
  const { snapshot, syncError, actionError, busy, verifying, perform, refresh } = usePrivateWorkshop(boardId, accountId, revision);
  const round = snapshot?.round;
  const controlsUnavailable = syncError || verifying;
  return <section className="workshop-card private-workshop-card" aria-labelledby={title} aria-busy={busy}>
    <header className="workshop-card-heading">
      <span className="workshop-icon private-workshop-icon" aria-hidden="true"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4m-4 4v2"/></svg></span>
      <h3 id={title}>Contributions privées</h3>
      <span className={`workshop-state${round ? ' is-running' : ''}`} role="status">{round ? 'En cours' : snapshot ? 'Fermé' : syncError ? 'Indisponible' : 'Connexion'}</span>
    </header>
    {syncError && <div className="private-workshop-feedback" role="status">
      <p>{snapshot ? 'La synchronisation du tour est interrompue.' : 'Le tour privé est indisponible.'}</p>
      <button className="workshop-text-button" type="button" onClick={refresh}>Réessayer</button>
    </div>}
    {verifying && !syncError && <p className="private-workshop-detail" role="status">Vérification de l’état du tour…</p>}
    {actionError && <p className="private-workshop-feedback" role="alert">{actionError}</p>}
    {snapshot && (round
      ? <ActiveRound key={`${round.id}:${snapshot.permissions.canSubmit}`} round={round} notes={snapshot.notes} permissions={snapshot.permissions} busy={busy} controlsUnavailable={controlsUnavailable} perform={perform} getCenter={getCenter}/>
      : <><p className="private-workshop-detail">Aucun tour privé n’est ouvert.</p>
        {snapshot.permissions.canStart && <StartRound busy={busy || controlsUnavailable} perform={perform}/>}</>)}
  </section>;
}

export default function PrivateWorkshop(props: Props) {
  return <PrivateWorkshopPanel key={props.boardId} {...props}/>;
}
