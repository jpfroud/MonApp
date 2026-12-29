import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import type { ApiRequest } from './model';
import './board-read-grants.css';
import { locale, t } from './i18n/text.ts';
import { rich } from './i18n/rich';

type Props = { boardId: string; accountId: string; request: ApiRequest; scope?: 'notes' };
type Lifetime = '1h' | '24h';
type NoteScope = 'create' | 'manage-created';
type Grant = { id: string; label: string; createdAt: string; expiresAt: string; scope?: 'manage-created' };
type Secret = { grant: Grant; token: string };
type Action = { kind: 'list' } | { kind: 'create'; label: string; lifetime: Lifetime; scope?: 'manage-created' } | { kind: 'revoke'; id: string };

const dates = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });

function statusOf(error: unknown) {
  return error instanceof Error && 'status' in error && typeof error.status === 'number' ? error.status : undefined;
}

/** Le serveur dit ce qui manque à l’installation : sa phrase remplace la nôtre. */
function needsHttps(error: unknown): error is Error {
  return error instanceof Error && 'details' in error && typeof error.details === 'object' && error.details !== null
    && 'code' in error.details && error.details.code === 'read_grants_need_https';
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
    const headers = { 'X-Canevif-Account': accountId };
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
        if (typeof result.token !== 'string' || !result.token) throw new Error('missing_token');
        setGrants(previous => [result.grant, ...(previous ?? [])]);
        setSecret(result);
        setLabel('');
        setNotice(t('Jeton créé.'));
      } else {
        const result = await request<{ revoked: boolean }>(
          path + '/' + encodeURIComponent(action.id), 'DELETE', undefined, signal, headers,
        );
        if (!current()) return;
        if (typeof result.revoked !== 'boolean') throw new Error('invalid_revocation');
        setGrants(previous => previous?.filter(grant => grant.id !== action.id) ?? []);
        setSecret(previous => previous?.grant.id === action.id ? null : previous);
        setConfirmation(null);
        revokeOpener.current = null;
        setNotice(result.revoked ? t('Jeton révoqué.') : t('Ce jeton n’est plus actif.'));
        listTitle.current?.focus({ preventScroll: true });
      }
    } catch (failure) {
      if (!current()) return;
      const status = statusOf(failure);
      if (action.kind === 'create' && delegationRestricted(failure)) {
        setGrants([]);
        setSecret(null);
        setError(t('La classification du tableau bloque la délégation de lecture.'));
      } else if (needsHttps(failure)) {
        setGrants(null);
        setError(failure.message);
      } else if (status === 401 || status === 403 || status === 404) {
        setGrants(null);
        setSecret(null);
        setConfirmation(null);
        setError(t('Les jetons ne sont plus accessibles pour ce tableau.'));
      } else if (action.kind === 'list') {
        setError(t('Impossible de charger les jetons. Actualisez la liste pour réessayer.'));
      } else if (action.kind === 'create') {
        const uncertain = status === undefined || status >= 500;
        if (uncertain) setNeedsRefresh(true);
        setError(uncertain ? t('La création n’a pas été confirmée. Actualisez la liste avant de créer un autre jeton.')
          : status === 429 ? t('Trop de demandes. Réessayez dans un instant.')
            : status === 409 ? t('Ce tableau a atteint sa limite de jetons actifs.')
              : t('Vérifiez le nom et la durée du jeton, puis réessayez.'));
      } else {
        setError(t('La révocation n’a pas été confirmée. Réessayez ou actualisez la liste.'));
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
      if (stillShown()) setNotice(t('Jeton copié.'));
    } catch {
      if (!stillShown()) return;
      field.focus({ preventScroll: true });
      field.select();
      setNotice(t('Jeton sélectionné. Utilisez le raccourci de copie.'));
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
    <p className="dialog-subtitle">{notes ? t('Autorisez un script à ajouter des post-it à ce tableau pendant une heure.')
      : t('Autorisez un script à lire les objets de ce tableau pendant une durée limitée, y compris ceux des étapes masquées du plan.')}</p>
    <p className="field-hint"><code>{notes ? 'POST' : 'GET'} {itemEndpoint}</code><br/>
      {rich('Envoyez le jeton dans l’en-tête <code>Authorization: Bearer …</code>.', { code: text => <code>{text}</code> })}{notes && <>{' '}{rich('Indiquez une clé unique dans <code>Idempotency-Key</code>.', { code: text => <code>{text}</code> })}</>}</p>
    <form className="stack-form" onSubmit={create}>
      <label>{t('Nom du jeton')}<input ref={labelInput} value={label} onChange={event => setLabel(event.currentTarget.value)}
        disabled={disabled} maxLength={80} required/></label>
      {notes && <label>{t('Autorisation')}<select value={noteScope} disabled={disabled}
        onChange={event => setNoteScope(event.currentTarget.value === 'manage-created' ? 'manage-created' : 'create')}>
        <option value="create">{t('Ajouter des post-it')}</option>
        <option value="manage-created">{t('Ajouter et gérer les post-it du jeton')}</option>
      </select></label>}
      {!notes && <label>{t('Durée de validité')}<select value={lifetime} disabled={disabled}
        onChange={event => setLifetime(event.currentTarget.value === '24h' ? '24h' : '1h')}>
        <option value="1h">{t('1 heure')}</option>
        <option value="24h">{t('24 heures')}</option>
      </select></label>}
      <button className="button button-primary" type="submit" disabled={disabled || !label.trim()}>{t('Créer le jeton')}</button>
    </form>
    {secret && <section className="board-read-secret stack-form" aria-labelledby={secretId}>
      <h3 id={secretId}>{t('Nouveau jeton')}</h3>
      <p className="field-hint">{t('Copiez ce jeton maintenant. Il ne sera plus affiché après fermeture.')}</p>
      <label>{notes ? t('Jeton de création de post-it') : t('Jeton de lecture')}<textarea ref={output} rows={3} readOnly spellCheck={false} autoComplete="off" value={secret.token}/></label>
      <div className="button-row">
        <button type="button" className="button button-secondary" onClick={() => void copyToken()}>{t('Copier le jeton')}</button>
        <button type="button" className="text-button" onClick={() => {
          setSecret(null);
          setNotice('');
          labelInput.current?.focus({ preventScroll: true });
        }}>{t('Masquer le jeton')}</button>
      </div>
    </section>}
    <section aria-labelledby={listId}>
      <div className="board-read-grants-header">
        <h3 id={listId} ref={listTitle} tabIndex={-1}>{t('Jetons actifs')}</h3>
        <button type="button" className="text-button" disabled={Boolean(pending)}
          onClick={() => void run({ kind: 'list' })}>{t('Actualiser les jetons')}</button>
      </div>
      {grants?.length === 0 && <p className="field-hint">{t('Aucun jeton actif.')}</p>}
      {grants && grants.length > 0 && <ul role="list" aria-label={t('Jetons actifs')} className="board-read-grants-list">
        {grants.map(grant => <li key={grant.id}>
          <div>
            <strong>{grant.label}</strong>
            {notes && <p className="field-hint">{grant.scope === 'manage-created' ? t('Création et gestion des post-it du jeton') : t('Création de post-it')}</p>}
            <p className="field-hint">{rich('Expire le {date}', { date: <time dateTime={grant.expiresAt}>{dates.format(new Date(grant.expiresAt))}</time> })}</p>
          </div>
          <button className="button button-secondary" type="button" aria-label={t('Révoquer {name}', { name: grant.label })}
            disabled={Boolean(pending) || (confirmation !== null && confirmation.id !== grant.id)}
            aria-expanded={confirmation?.id === grant.id} onClick={event => {
              if (confirmation?.id === grant.id) { cancelRevocation(); return; }
              revokeOpener.current = event.currentTarget;
              setConfirmation(grant);
              setNotice('');
              setError('');
            }}>{t('Révoquer')}</button>
        </li>)}
      </ul>}
    </section>
    {confirmation && <section className="board-read-revoke stack-form" aria-labelledby={confirmId}>
      <h3 id={confirmId}>{t('Révoquer « {label} »', { label: confirmation.label })}</h3>
      <p>{t('Les scripts qui utilisent ce jeton perdront immédiatement l’accès au tableau.')}</p>
      <div className="button-row">
        <button ref={cancelRevoke} type="button" className="button button-secondary" disabled={Boolean(pending)}
          onClick={cancelRevocation}>{t('Annuler la révocation')}</button>
        <button type="button" className="button button-danger" disabled={Boolean(pending)}
          onClick={() => void run({ kind: 'revoke', id: confirmation.id })}>{t('Confirmer la révocation')}</button>
      </div>
    </section>}
    {pending && <p className="field-hint" role="status">{pending === 'list' ? t('Chargement des jetons…')
      : pending === 'create' ? t('Création du jeton…') : t('Révocation du jeton…')}</p>}
    {notice && <p className="field-hint" role="status">{notice}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </div>;
}

export default function BoardReadGrants(props: Props) {
  return <BoardApiGrantPanel key={JSON.stringify([props.accountId, props.boardId, props.scope])} {...props}/>;
}
