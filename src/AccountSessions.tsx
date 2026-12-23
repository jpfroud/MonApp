import { useCallback, useEffect, useRef, useState } from 'react';
import type { ApiRequest } from './model';

type AuthMethod = 'password' | 'oidc' | 'legacy';
type Session = { id: string; createdAt: string | null; expiresAt: string; current: boolean; authMethod?: AuthMethod };
type SessionPage = { sessions: Session[]; nextCursor: string | null };
type Confirmation = { sessionId: string | null; from: HTMLButtonElement };

const sessionsPath = '/auth/sessions';
const authMethodLabels: Record<AuthMethod, string> = {
  password: 'Mot de passe',
  oidc: 'Identité d’organisation',
  legacy: 'Méthode de connexion non enregistrée',
};
const dateTime = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
const sessionLabel = (id: string) => id.slice(-8).toUpperCase();
const errorText = (failure: unknown) => failure instanceof Error ? failure.message : 'Le service des sessions est indisponible.';

function formatted(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? 'indisponible' : dateTime.format(date);
}

export default function AccountSessions({ request, accountId }: { request: ApiRequest; accountId: string }) {
  const [page, setPage] = useState<SessionPage | null>(null);
  const [loading, setLoading] = useState(false);
  const [trail, setTrail] = useState<string[]>([]);
  const [confirming, setConfirming] = useState<Confirmation | null>(null);
  const [ending, setEnding] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const reading = useRef<AbortController | null>(null);
  const mutation = useRef<AbortController | null>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const refreshButton = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<HTMLButtonElement | null>(null);

  const load = useCallback(async (nextTrail: string[]) => {
    reading.current?.abort();
    const read = new AbortController();
    reading.current = read;
    setLoading(true);
    setError('');
    const params = new URLSearchParams({ limit: '20' });
    const cursor = nextTrail.at(-1);
    if (cursor) params.set('cursor', cursor);
    try {
      const result = await request<SessionPage>(`${sessionsPath}?${params}`, 'GET', undefined, read.signal);
      if (!read.signal.aborted) { setPage(result); setTrail(nextTrail); }
    } catch (failure) {
      if (read.signal.aborted) return;
      if (failure instanceof Error && 'status' in failure && (failure.status === 401 || failure.status === 403)) setPage(null);
      setError(errorText(failure));
    } finally {
      if (!read.signal.aborted) setLoading(false);
    }
  }, [request]);

  useEffect(() => {
    void load([]);
    return () => { reading.current?.abort(); mutation.current?.abort(); };
  }, [load]);

  useEffect(() => { if (confirming) cancelButton.current?.focus(); }, [confirming]);
  useEffect(() => {
    if (confirming || ending || loading || !returnFocus.current) return;
    const target = returnFocus.current.isConnected ? returnFocus.current : refreshButton.current;
    returnFocus.current = null;
    target?.focus({ preventScroll: true });
  }, [confirming, ending, loading]);

  function cancel() {
    if (ending) return;
    returnFocus.current = confirming?.from ?? null;
    setConfirming(null);
  }

  async function endSessions() {
    if (!confirming || mutation.current) return;
    const operation = new AbortController();
    mutation.current = operation;
    setEnding(true);
    setError('');
    setStatus('');
    try {
      const path = confirming.sessionId ? `${sessionsPath}/${encodeURIComponent(confirming.sessionId)}` : sessionsPath;
      const { endedCount } = await request<{ endedCount: number }>(path, 'DELETE', undefined, operation.signal, { 'X-MonApp-Account': accountId });
      if (operation.signal.aborted) return;
      setStatus(endedCount === 0 ? 'Aucune autre session active.' : endedCount === 1 ? 'Une session fermée.' : `${endedCount} sessions fermées.`);
      setConfirming(null);
      returnFocus.current = refreshButton.current;
      await load([]);
    } catch (failure) {
      if (!operation.signal.aborted) setError(errorText(failure));
    } finally {
      if (mutation.current === operation) mutation.current = null;
      if (!operation.signal.aborted) setEnding(false);
    }
  }

  const otherSessions = page?.sessions.some(session => !session.current) ?? false;
  const working = loading || ending;
  return <div className="account-sessions">
    <p className="dialog-subtitle">Vérifiez où votre compte est encore connecté et fermez les sessions que vous n’utilisez plus.</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    <p className="account-session-status" role="status">{status || (loading ? 'Chargement des sessions…' : '')}</p>
    {!!page?.sessions.length && <ul className="account-session-list" aria-label="Sessions du compte">
      {page.sessions.map(session => <li key={session.id}>
        <div className="account-session-meta">
          <strong>{session.current ? 'Session actuelle' : `Session ${sessionLabel(session.id)}`}</strong>
          <span>{authMethodLabels[session.authMethod ?? 'legacy']}</span>
          {session.createdAt && <span>Ouverte le <time dateTime={session.createdAt}>{formatted(session.createdAt)}</time></span>}
          <span>Expire le <time dateTime={session.expiresAt}>{formatted(session.expiresAt)}</time></span>
        </div>
        {!session.current && <button type="button" className="text-button" aria-label={`Fermer la session ${sessionLabel(session.id)}`} disabled={working || confirming !== null}
          onClick={event => setConfirming({ sessionId: session.id, from: event.currentTarget })}>Fermer</button>}
      </li>)}
    </ul>}
    <div className="account-session-actions">
      <button ref={refreshButton} type="button" className="button button-secondary" disabled={working || confirming !== null} onClick={() => { setStatus(''); void load([]); }}>Actualiser</button>
      {trail.length > 0 && <button type="button" className="button button-secondary" disabled={working || confirming !== null} onClick={() => void load(trail.slice(0, -1))}>Page précédente</button>}
      {page?.nextCursor && <button type="button" className="button button-secondary" disabled={working || confirming !== null}
        onClick={() => page.nextCursor && void load([...trail, page.nextCursor])}>Page suivante</button>}
      {otherSessions && <button type="button" className="button button-secondary" disabled={working || confirming !== null}
        onClick={event => setConfirming({ sessionId: null, from: event.currentTarget })}>Fermer les autres sessions</button>}
    </div>
    {confirming && <div className="account-session-confirmation" role="group" aria-labelledby="session-confirmation-title">
      <p id="session-confirmation-title">{confirming.sessionId ? `Fermer la session ${sessionLabel(confirming.sessionId)} ?` : 'Fermer toutes les autres sessions ?'}</p>
      <div className="account-session-actions">
        <button ref={cancelButton} type="button" className="button button-secondary" disabled={ending} onClick={cancel}>Annuler</button>
        <button type="button" className="button button-danger" disabled={ending} onClick={() => void endSessions()}>{ending ? 'Fermeture…' : 'Confirmer la fermeture'}</button>
      </div>
    </div>}
  </div>;
}
