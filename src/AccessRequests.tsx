import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { getApiError, type Role } from './model';
import './access-requests.css';
import { t } from './i18n/text.ts';
import { rich } from './i18n/rich';

const assignableRoles = ['viewer', 'commenter', 'editor'] as const;
type AssignableRole = typeof assignableRoles[number];
const roleLabels: Record<Role, string> = { viewer: t('Lecteur'), commenter: t('Commentateur'), editor: t('Éditeur'), owner: t('Propriétaire') };
const levels: Record<Role, number> = { viewer: 1, commenter: 2, editor: 3, owner: 4 };
type Decision = { action: 'approve'; role: AssignableRole } | { action: 'dismiss' };
type PendingRequest = {
  id: string;
  requestedRole: AssignableRole;
  currentRole: Role | null;
  requester: { userId: string; name: string; email: string };
  createdAt: string;
};

function endpoint(boardId: string) {
  return `/api/boards/${encodeURIComponent(boardId)}/access-requests`;
}

function level(role?: Role | null) {
  return role ? levels[role] : 0;
}

function useLifetime() {
  const lifetime = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    return () => { controller.abort(); lifetime.current = null; };
  }, []);
  return lifetime;
}

async function accessRequest(path: string, accountId: string, signal: AbortSignal, method: 'POST' | 'PATCH' | 'GET', body?: object) {
  return fetch(path, {
    method, credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]),
    headers: { 'X-Canevif-Account': accountId, ...(body !== undefined && { 'Content-Type': 'application/json' }) },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
}

function RequestForm({ boardId, accountId, currentRole, options }: { boardId: string; accountId: string; currentRole?: Role | null; options: AssignableRole[] }) {
  const title = useId();
  const Heading = currentRole ? 'h3' : 'h2';
  const lifetime = useLifetime();
  const sending = useRef(false);
  const [role, setRole] = useState(options[0]);
  const [sent, setSent] = useState<AssignableRole | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const signal = lifetime.current?.signal;
    if (!signal || sending.current || !options.includes(role) || sent === role) return;
    sending.current = true;
    setBusy(true);
    setError(false);
    try {
      const response = await accessRequest(endpoint(boardId), accountId, signal, 'POST', { role });
      if (signal.aborted) return;
      if (response.status !== 202) throw new Error();
      setSent(role);
    } catch {
      if (!signal.aborted) setError(true);
    } finally {
      sending.current = false;
      if (!signal.aborted) setBusy(false);
    }
  }

  return <section className="access-request-form" aria-labelledby={title}>
    <Heading id={title}>{currentRole ? t('Demander des droits supplémentaires') : t('Demander un accès')}</Heading>
    <form className="access-request-fields" onSubmit={submit}>
      <label>{t('Rôle souhaité')}<select value={role} disabled={busy} onChange={event => {
        setRole(event.target.value as AssignableRole);
        setError(false);
      }}>
        {options.map(option => <option key={option} value={option}>{roleLabels[option]}</option>)}
      </select></label>
      <button className="button button-primary access-request-button" type="submit" disabled={busy || sent === role}>{busy ? t('Envoi…') : t('Envoyer la demande')}</button>
    </form>
    <p className="access-request-notice" role="status">{sent === role ? t('Si la demande peut être traitée, le propriétaire pourra l’examiner.') : ''}</p>
    {error && <p className="access-request-error" role="alert">{t('Envoi indisponible. Réessayez dans un instant.')}</p>}
  </section>;
}

export function RequestBoardAccess({ boardId, accountId, currentRole }: { boardId: string; accountId: string; currentRole?: Role | null }) {
  const options = assignableRoles.filter(role => level(role) > level(currentRole));
  return options.length ? <RequestForm key={`${accountId}:${boardId}:${currentRole ?? ''}`} boardId={boardId} accountId={accountId} currentRole={currentRole} options={options}/> : null;
}

type RequestSession = { controller: AbortController; read: AbortController | null; writing: boolean; refresh: () => void };

function useOwnerRequests(boardId: string, accountId: string, revision: number) {
  const path = endpoint(boardId);
  const session = useRef<RequestSession | null>(null);
  const [pending, setPending] = useState<PendingRequest[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [decisionError, setDecisionError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const current: RequestSession = { controller: new AbortController(), read: null, writing: false, refresh };
    session.current = current;

    function refresh() {
      if (current.controller.signal.aborted || current.writing) return;
      current.read?.abort();
      const read = new AbortController();
      current.read = read;
      void accessRequest(path, accountId, read.signal, 'GET').then(async response => {
        if (!response.ok) throw new Error();
        const result: { requests?: PendingRequest[] } = await response.json();
        if (!Array.isArray(result.requests)) throw new Error();
        if (read.signal.aborted) return;
        setPending(result.requests);
        setLoadError(false);
      }).catch(() => {
        if (read.signal.aborted) return;
        setPending(null);
        setLoadError(true);
      });
    }

    function refreshWhenVisible() {
      if (!document.hidden) refresh();
    }

    window.addEventListener('online', refresh);
    window.addEventListener('focus', refreshWhenVisible);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      current.controller.abort();
      current.read?.abort();
      session.current = null;
      window.removeEventListener('online', refresh);
      window.removeEventListener('focus', refreshWhenVisible);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [path, accountId]);

  useEffect(() => { session.current?.refresh(); }, [path, accountId, revision]);

  async function decide(requestId: string, decision: Decision): Promise<boolean> {
    const current = session.current;
    if (!current || current.writing) return false;
    current.writing = true;
    current.read?.abort();
    setBusy(true);
    setDecisionError('');
    setNotice('');
    try {
      const response = await accessRequest(`${path}/${encodeURIComponent(requestId)}`, accountId, current.controller.signal, 'PATCH', decision);
      if (current.controller.signal.aborted) return false;
      if (!response.ok) {
        const data: unknown = await response.json().catch(() => null);
        if (current.controller.signal.aborted) return false;
        if (response.status === 403 || response.status === 404) setPending(null);
        setDecisionError(response.status < 500 ? getApiError(data, t('Cette décision est indisponible.')) : t('Réponse du serveur indisponible.'));
        return false;
      }
      setPending(previous => previous?.filter(item => item.id !== requestId) ?? null);
      setNotice(decision.action === 'approve' ? t('Décision enregistrée.') : t('Demande écartée.'));
      return true;
    } catch {
      if (!current.controller.signal.aborted) setDecisionError(t('Réponse du serveur indisponible.'));
      return false;
    } finally {
      current.writing = false;
      if (!current.controller.signal.aborted) {
        setBusy(false);
        current.refresh();
      }
    }
  }

  return { pending, busy, loadError, decisionError, notice, decide, refresh: () => session.current?.refresh() };
}

function RequestRow({ item, busy, decide }: { item: PendingRequest; busy: boolean; decide: (id: string, decision: Decision) => Promise<void> }) {
  const nameId = useId();
  const promptId = useId();
  const firstButton = useRef<HTMLButtonElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const [selected, setSelected] = useState<AssignableRole | ''>('');
  const [confirming, setConfirming] = useState<AssignableRole | null>(null);
  const options = assignableRoles.filter(role => level(role) > level(item.currentRole) && level(role) <= level(item.requestedRole));
  const role = options.find(option => option === selected) ?? '';
  const approval = options.find(option => option === confirming);

  useEffect(() => { if (approval) cancelButton.current?.focus(); }, [approval]);

  function cancel() {
    setConfirming(null);
    firstButton.current?.focus();
  }

  return <li className="access-request-item" aria-labelledby={nameId}>
    <div className="access-request-person">
      <strong id={nameId}>{item.requester.name}</strong>
      <span>{item.requester.email}</span>
      <span>{t('Rôle demandé · {role}', { role: roleLabels[item.requestedRole] })}{item.currentRole && t(' · Rôle actuel · {role}', { role: roleLabels[item.currentRole] })}</span>
    </div>
    {options.length > 0 && <div className="access-request-fields">
      <label>{t('Rôle à accorder')}<select value={role} disabled={busy || Boolean(approval)} onChange={event => setSelected(event.target.value as AssignableRole | '')}>
        <option value="" disabled>{t('Choisir un rôle')}</option>
        {options.map(option => <option key={option} value={option}>{roleLabels[option]}</option>)}
      </select></label>
      <button ref={firstButton} className="button button-secondary access-request-button" type="button" disabled={busy || !role} aria-expanded={Boolean(approval)} onClick={() => { if (role) setConfirming(role); }}>{t('Examiner l’approbation')}</button>
    </div>}
    {approval ? <div className="access-request-confirmation" role="group" aria-labelledby={promptId}>
      <p id={promptId}>{t('Accorder le rôle « {role} » à {name} ({email}) ?', { role: roleLabels[approval], name: item.requester.name, email: item.requester.email })}</p>
      <div className="access-request-actions">
        <button ref={cancelButton} className="button button-secondary access-request-button" type="button" disabled={busy} onClick={cancel}>{t('Annuler')}</button>
        <button className="button button-primary access-request-button" type="button" disabled={busy} onClick={() => {
          cancel();
          void decide(item.id, { action: 'approve', role: approval });
        }}>{t('Confirmer l’accès')}</button>
      </div>
    </div> : <button className="text-button access-request-dismiss" type="button" disabled={busy} onClick={() => void decide(item.id, { action: 'dismiss' })}>{t('Écarter la demande')}</button>}
  </li>;
}

interface OwnerRequestsProps { boardId: string; accountId: string; revision: number; /** Nombre de demandes en attente, pour l’annoncer ailleurs. */ onPending?: (count: number) => void }

function OwnerRequestsPanel({ boardId, accountId, revision, onPending }: OwnerRequestsProps) {
  const title = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const { pending, busy, loadError, decisionError, notice, decide, refresh } = useOwnerRequests(boardId, accountId, revision);
  const count = pending?.length ?? 0;
  useEffect(() => { onPending?.(count); }, [count, onPending]);
  async function decideAndFocus(id: string, decision: Decision) {
    if (await decide(id, decision)) heading.current?.focus({ preventScroll: true });
  }
  if (!pending?.length && !loadError && !decisionError && !notice) return null;
  return <section className="owner-access-requests" aria-labelledby={title}>
    <h3 id={title} ref={heading} tabIndex={-1}>{t('Demandes d’accès')}</h3>
    {loadError && <p className="access-request-error" role="alert">{rich('Demandes indisponibles. <link>Réessayer</link>', { link: text => <button className="text-button" type="button" onClick={refresh}>{text}</button> })}</p>}
    {decisionError && <p className="access-request-error" role="alert">{decisionError}</p>}
    <p className="access-request-notice" role="status">{notice}</p>
    {!!pending?.length && <ul className="access-request-list" aria-label={t('Demandes en attente')}>
      {pending.map(item => <RequestRow key={item.id} item={item} busy={busy} decide={decideAndFocus}/>)}
    </ul>}
  </section>;
}

/** Dans la fenêtre Partager, la zone n’apparaît que s’il y a une demande, un retour ou un échec à montrer. */
export function OwnerAccessRequests(props: OwnerRequestsProps) {
  return <OwnerRequestsPanel key={`${props.accountId}:${props.boardId}`} {...props}/>;
}
