import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import type { ApiRequest } from './model';
import './board-read-grants.css';

type Props = { boardId: string; accountId: string; request: ApiRequest; scope?: 'notes' };
type Lifetime = '1h' | '24h';
type NoteScope = 'create' | 'manage-created';
type Grant = { id: string; label: string; createdAt: string; expiresAt: string; scope?: 'manage-created' };
type Secret = { grant: Grant; token: string };
type Action = { kind: 'list' } | { kind: 'create'; label: string; lifetime: Lifetime; scope?: 'manage-created' } | { kind: 'revoke'; id: string };

const dates = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });

function statusOf(error: unknown) {
  return error instanceof Error && 'status' in error && typeof error.status === 'number' ? error.status : undefined;
}

function delegationRestricted(error: unknown): boolean {
  return error instanceof Error && 'details' in error && typeof error.details === 'object' && error.details !== null
    && 'code' in error.details && error.details.code === 'board_read_grant_restricted';
}

function BoardApiGrantPanel({ boardId, accountId, request, scope }: Props) {
  const notes = scope === 'notes';
  const [grants, setGrants] = useState<Grant[] | null>(null);
  const [label, setLabel] = useState('');
  const [lifetime, setLifetime] = useState<Lifetime>('1h');
  const [noteScope, setNoteScope] = useState<NoteScope>('create');
  const [secret, setSecret] = useState<Secret | null>(null);
  const [confirmation, setConfirmation] = useState<Grant | null>(null);
  const [pending, setPending] = useState<Action['kind'] | null>('list');
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const active = useRef<AbortController | null>(null);
  const labelInput = useRef<HTMLInputElement>(null);
  const output = useRef<HTMLTextAreaElement>(null);
  const listTitle = useRef<HTMLHeadingElement>(null);
  const cancelRevoke = useRef<HTMLButtonElement>(null);
  const revokeOpener = useRef<HTMLButtonElement | null>(null);
  const listId = useId();
  const secretId = useId();
  const confirmId = useId();
  const path = '/boards/' + encodeURIComponent(boardId) + (notes ? '/note-grants' : '/read-grants');
  const itemEndpoint = '/api/v1/boards/' + encodeURIComponent(boardId) + (notes ? '/sticky-notes' : '/items');

  const run = useCallback(async (action: Action) => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    const current = () => active.current === controller && !controller.signal.aborted;
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]);
    const headers = { 'X-MonApp-Account': accountId };
    setPending(action.kind);
    setError('');
    setNotice('');
    try {
      if (action.kind === 'list') {
        const result = await request<{ grants: Grant[] }>(path, 'GET', undefined, signal, headers);
        if (!current()) return;
        setGrants(result.grants);
        setSecret(previous => previous && result.grants.some(grant => grant.id === previous.grant.id) ? previous : null);
        setConfirmation(previous => previous && result.grants.some(grant => grant.id === previous.id) ? previous : null);
        setNeedsRefresh(false);
      } else if (action.kind === 'create') {
        const result = await request<Secret>(path, 'POST', { label: action.label, lifetime: action.lifetime,
          ...(action.scope && { scope: action.scope }) }, signal, headers);
        if (!current()) return;
        if (typeof result.token !== 'string' || !result.token) throw new Error('Missing token');
        setGrants(previous => [result.grant, ...(previous ?? [])]);
        setSecret(result);
        setLabel('');
        setNotice('Jeton créé.');
      } else {
        const result = await request<{ revoked: boolean }>(
          path + '/' + encodeURIComponent(action.id), 'DELETE', undefined, signal, headers,
        );
        if (!current()) return;
        if (typeof result.revoked !== 'boolean') throw new Error('Invalid revocation response');
        setGrants(previous => previous?.filter(grant => grant.id !== action.id) ?? []);
        setSecret(previous => previous?.grant.id === action.id ? null : previous);
        setConfirmation(null);
        revokeOpener.current = null;
        setNotice(result.revoked ? 'Jeton révoqué.' : 'Ce jeton n’est plus actif.');
        listTitle.current?.focus({ preventScroll: true });
      }
    } catch (failure) {
      if (!current()) return;
      const status = statusOf(failure);
      if (action.kind === 'create' && delegationRestricted(failure)) {
        setGrants([]);
        setSecret(null);
        setError('La classification du tableau bloque la délégation de lecture.');
      } else if (status === 401 || status === 403 || status === 404) {
        setGrants(null);
        setSecret(null);
        setConfirmation(null);
        setError('Les jetons ne sont plus accessibles pour ce tableau.');
      } else if (action.kind === 'list') {
        setError('Impossible de charger les jetons. Actualisez la liste pour réessayer.');
      } else if (action.kind === 'create') {
        const uncertain = status === undefined || status >= 500;
        if (uncertain) setNeedsRefresh(true);
        setError(uncertain ? 'La création n’a pas été confirmée. Actualisez la liste avant de créer un autre jeton.'
          : status === 429 ? 'Trop de demandes. Réessayez dans un instant.'
            : status === 409 ? 'Ce tableau a atteint sa limite de jetons actifs.'
              : 'Vérifiez le nom et la durée du jeton, puis réessayez.');
      } else {
        setError('La révocation n’a pas été confirmée. Réessayez ou actualisez la liste.');
      }
    } finally {
      if (current()) {
        active.current = null;
        setPending(null);
      }
    }
  }, [accountId, path, request]);

  useEffect(() => {
    void run({ kind: 'list' });
    return () => {
      active.current?.abort();
      active.current = null;
    };
  }, [run]);

  useEffect(() => {
    if (!grants?.length) return;
    const deadline = Math.min(...grants.map(grant => Date.parse(grant.expiresAt)));
    if (!Number.isFinite(deadline)) return;
    const timer = window.setTimeout(() => {
      const now = Date.now();
      setGrants(previous => previous?.filter(grant => Date.parse(grant.expiresAt) > now) ?? null);
      setSecret(previous => previous && Date.parse(previous.grant.expiresAt) <= now ? null : previous);
      setConfirmation(previous => previous && Date.parse(previous.expiresAt) <= now ? null : previous);
    }, Math.max(0, deadline - Date.now()));
    return () => window.clearTimeout(timer);
  }, [grants]);

  useLayoutEffect(() => { if (secret) output.current?.focus(); }, [secret]);
  useLayoutEffect(() => { if (confirmation) cancelRevoke.current?.focus(); }, [confirmation]);

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!label.trim() || pending || !grants || needsRefresh || confirmation) return;
    setSecret(null);
    void run({ kind: 'create', label: label.trim(), lifetime,
      ...(notes && noteScope === 'manage-created' && { scope: noteScope }) });
  }

  async function copyToken() {
    const field = output.current;
    if (!field) return;
    const value = field.value;
    const stillShown = () => output.current === field && field.value === value;
    try {
      await navigator.clipboard.writeText(value);
      if (stillShown()) setNotice('Jeton copié.');
    } catch {
      if (!stillShown()) return;
      field.focus({ preventScroll: true });
      field.select();
      setNotice('Jeton sélectionné. Utilisez le raccourci de copie.');
    }
  }

  function cancelRevocation() {
    setConfirmation(null);
    const button = revokeOpener.current;
    if (button?.isConnected) button.focus({ preventScroll: true });
    else listTitle.current?.focus({ preventScroll: true });
    revokeOpener.current = null;
  }

  const disabled = Boolean(pending) || grants === null || needsRefresh || confirmation !== null;

  return <div className="board-read-grants">
    <p className="dialog-subtitle">{notes ? 'Autorisez un script à ajouter des notes à ce tableau pendant une heure.'
      : 'Autorisez un script à lire les objets de ce tableau pendant une durée limitée, y compris ceux des étapes masquées du plan.'}</p>
    <p className="field-hint"><code>{notes ? 'POST' : 'GET'} {itemEndpoint}</code><br/>
      Envoyez le jeton dans l’en-tête <code>Authorization: Bearer …</code>.{notes && <> Indiquez une clé unique dans <code>Idempotency-Key</code>.</>}</p>
    <form className="stack-form" onSubmit={create}>
      <label>Nom du jeton<input ref={labelInput} value={label} onChange={event => setLabel(event.currentTarget.value)}
        disabled={disabled} maxLength={80} required/></label>
      {notes && <label>Autorisation<select value={noteScope} disabled={disabled}
        onChange={event => setNoteScope(event.currentTarget.value === 'manage-created' ? 'manage-created' : 'create')}>
        <option value="create">Ajouter des notes</option>
        <option value="manage-created">Ajouter et gérer les notes du jeton</option>
      </select></label>}
      {!notes && <label>Durée de validité<select value={lifetime} disabled={disabled}
        onChange={event => setLifetime(event.currentTarget.value === '24h' ? '24h' : '1h')}>
        <option value="1h">1 heure</option>
        <option value="24h">24 heures</option>
      </select></label>}
      <button className="button button-primary" type="submit" disabled={disabled || !label.trim()}>Créer le jeton</button>
    </form>
    {secret && <section className="board-read-secret stack-form" aria-labelledby={secretId}>
      <h3 id={secretId}>Nouveau jeton</h3>
      <p className="field-hint">Copiez ce jeton maintenant. Il ne sera plus affiché après fermeture.</p>
      <label>{notes ? 'Jeton de création de notes' : 'Jeton de lecture'}<textarea ref={output} rows={3} readOnly spellCheck={false} autoComplete="off" value={secret.token}/></label>
      <div className="button-row">
        <button type="button" className="button button-secondary" onClick={() => void copyToken()}>Copier le jeton</button>
        <button type="button" className="text-button" onClick={() => {
          setSecret(null);
          setNotice('');
          labelInput.current?.focus({ preventScroll: true });
        }}>Masquer le jeton</button>
      </div>
    </section>}
    <section aria-labelledby={listId}>
      <div className="board-read-grants-header">
        <h3 id={listId} ref={listTitle} tabIndex={-1}>Jetons actifs</h3>
        <button type="button" className="text-button" disabled={Boolean(pending)}
          onClick={() => void run({ kind: 'list' })}>Actualiser les jetons</button>
      </div>
      {grants?.length === 0 && <p className="field-hint">Aucun jeton actif.</p>}
      {grants && grants.length > 0 && <ul role="list" aria-label="Jetons actifs" className="board-read-grants-list">
        {grants.map(grant => <li key={grant.id}>
          <div>
            <strong>{grant.label}</strong>
            {notes && <p className="field-hint">{grant.scope === 'manage-created' ? 'Création et gestion des notes du jeton' : 'Création de notes'}</p>}
            <p className="field-hint">Expire le <time dateTime={grant.expiresAt}>{dates.format(new Date(grant.expiresAt))}</time></p>
          </div>
          <button className="button button-secondary" type="button" aria-label={'Révoquer ' + grant.label}
            disabled={Boolean(pending) || (confirmation !== null && confirmation.id !== grant.id)}
            aria-expanded={confirmation?.id === grant.id} onClick={event => {
              if (confirmation?.id === grant.id) { cancelRevocation(); return; }
              revokeOpener.current = event.currentTarget;
              setConfirmation(grant);
              setNotice('');
              setError('');
            }}>Révoquer</button>
        </li>)}
      </ul>}
    </section>
    {confirmation && <section className="board-read-revoke stack-form" aria-labelledby={confirmId}>
      <h3 id={confirmId}>Révoquer « {confirmation.label} »</h3>
      <p>Les scripts qui utilisent ce jeton perdront immédiatement l’accès au tableau.</p>
      <div className="button-row">
        <button ref={cancelRevoke} type="button" className="button button-secondary" disabled={Boolean(pending)}
          onClick={cancelRevocation}>Annuler la révocation</button>
        <button type="button" className="button button-danger" disabled={Boolean(pending)}
          onClick={() => void run({ kind: 'revoke', id: confirmation.id })}>Confirmer la révocation</button>
      </div>
    </section>}
    {pending && <p className="field-hint" role="status">{pending === 'list' ? 'Chargement des jetons…'
      : pending === 'create' ? 'Création du jeton…' : 'Révocation du jeton…'}</p>}
    {notice && <p className="field-hint" role="status">{notice}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </div>;
}

export default function BoardReadGrants(props: Props) {
  return <BoardApiGrantPanel key={JSON.stringify([props.accountId, props.boardId, props.scope])} {...props}/>;
}
