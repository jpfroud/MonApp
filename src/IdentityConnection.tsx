import { useEffect, useEffectEvent, useRef, useState, type FormEvent } from 'react';
import { getApiError, type User } from './model';
import { identityVerificationLifetime, isVerificationBoardId, readIdentityInvitationIntent, readIdentityVerificationIntent,
  type IdentityInvitationIntent, type IdentityVerificationIntent } from './identity-verification-intent';
import './identity-connection.css';
import { t } from './i18n/text.ts';
import { rich } from './i18n/rich';

const requestBudget = 8_000;
const retryFallback = 5_000;
const loopbackHosts = new Set(['127.0.0.1', '[::1]']);
const loopbackHttp = /^http:\/\/(?:127\.0\.0\.1|\[::1\])(?::[0-9]+)?(?:[/?]|$)/i;
const verificationIntentKey = 'canevif-oidc-verification';
const invitationIntentKey = 'canevif-oidc-invitation';
type BeforeRedirect = () => (() => void) | undefined;

const proofChannel = 'canevif-identity-proof';
/** Un onglet vient de prouver l’identité de ce compte. Le message ne prouve rien : qui l’entend redemande le tableau au serveur. */
export function announceIdentityProof(accountId: string) {
  try {
    const channel = new BroadcastChannel(proofChannel);
    channel.postMessage(accountId);
    channel.close();
  } catch { /* L’autre onglet garde son bouton. */ }
}
export function watchIdentityProof(proven: (accountId: unknown) => void) {
  try {
    const channel = new BroadcastChannel(proofChannel);
    channel.onmessage = event => proven(event.data);
    return () => channel.close();
  } catch { return () => {}; }
}

export function forgetIdentityVerification() {
  try { window.sessionStorage.removeItem(verificationIntentKey); } catch {}
}

function rememberIdentityVerification(accountId: string, boardId?: string) {
  if (boardId !== undefined && !isVerificationBoardId(boardId)) throw new Error(t('Tableau invalide.'));
  try {
    window.sessionStorage.setItem(verificationIntentKey, JSON.stringify({ accountId, boardId, expiresAt: Date.now() + identityVerificationLifetime }));
    return forgetIdentityVerification;
  } catch {
    // The server still validates its flow cookie against the live session.
  }
}

export function takeIdentityVerification(): IdentityVerificationIntent | null | undefined {
  let stored: string | null;
  try { stored = window.sessionStorage.getItem(verificationIntentKey); }
  catch { return undefined; }
  if (stored === null) return undefined;
  // Keep automatic resumption one-shot, including when storage refuses removal.
  try { window.sessionStorage.removeItem(verificationIntentKey); }
  catch { return null; }
  return readIdentityVerificationIntent(stored, Date.now());
}

export function forgetIdentityInvitation() {
  try { window.sessionStorage.removeItem(invitationIntentKey); } catch {}
}

export function rememberIdentityInvitation(intent: IdentityInvitationIntent) {
  window.sessionStorage.setItem(invitationIntentKey, JSON.stringify({ ...intent, expiresAt: Date.now() + identityVerificationLifetime }));
  forgetIdentityVerification();
  return forgetIdentityInvitation;
}

export function takeIdentityInvitation(): IdentityInvitationIntent | null | undefined {
  let stored: string | null;
  try { stored = window.sessionStorage.getItem(invitationIntentKey); }
  catch { return undefined; }
  if (stored === null) return undefined;
  try { window.sessionStorage.removeItem(invitationIntentKey); }
  catch { return null; }
  return readIdentityInvitationIntent(stored, Date.now());
}

function authorizationTarget(input: unknown) {
  if (typeof input !== 'string' || /[\u0000-\u0020\u007f\\#]/u.test(input)) return;
  const authority = /^https?:\/\/([^/?#]+)/i.exec(input)?.[1];
  if (!authority || authority.includes('@')) return;
  let target: URL;
  try { target = new URL(input); } catch { return; }
  if (!target.hostname || target.username || target.password) return;
  if (target.protocol === 'https:') return target.href;
  // A local fixture can use HTTP only when the page and provider are literal loopback addresses.
  if (target.protocol === 'http:' && window.location.protocol === 'http:' && loopbackHosts.has(window.location.hostname) && loopbackHttp.test(input)) {
    return target.href;
  }
}

function retryDelay(response: Response) {
  const header = response.headers.get('Retry-After')?.trim();
  if (!header) return retryFallback;
  const delay = /^\d+$/.test(header) ? Number(header) * 1_000 : Date.parse(header) - Date.now();
  return Number.isFinite(delay) ? Math.min(2_147_483_647, Math.max(0, delay)) : retryFallback;
}

// Suppress retries on this history entry only. A new visit can still use SSO.
export function keepLocalLogin(url = new URL(window.location.href)) {
  window.history.replaceState({ ...window.history.state, canevifManualLogin: true }, '', url);
}

export function canStartAutomaticLogin() {
  const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
  return window.location.href === new URL('/', window.location.origin).href &&
    !window.history.state?.canevifManualLogin && navigation?.type !== 'back_forward';
}

type IdentityAction = 'start' | 'link' | 'verify' | 'complete-login' | 'associate' | 'cancel';

function postIdentity(action: IdentityAction, body: string, signal: AbortSignal, accountId?: string) {
  // The default fetch mode preserves Origin with the document's no-referrer policy.
  const endpoint = new URL(`/api/auth/oidc/${action}`, window.location.origin);
  return fetch(endpoint, {
    method: 'POST', credentials: 'same-origin', redirect: 'error', cache: 'no-store',
    headers: { 'Content-Type': 'application/json', ...(accountId && { 'X-Canevif-Account': accountId }) }, signal, body,
  });
}

function isAccount(value: unknown): value is User {
  return !!value && typeof value === 'object' && 'id' in value && typeof value.id === 'string' && !!value.id &&
    'email' in value && typeof value.email === 'string' && 'name' in value && typeof value.name === 'string';
}

export type Association = { associationId: string; provider: string; displayName: string; address: string };

export async function completeIdentityLogin(signal: AbortSignal) {
  const response = await postIdentity('complete-login', '{}', AbortSignal.any([signal, AbortSignal.timeout(requestBudget)]));
  if (!response.ok) return;
  const data: unknown = await response.json();
  if (!data || typeof data !== 'object') return;
  if ('authorizationUrl' in data) {
    const target = authorizationTarget(data.authorizationUrl);
    if (target) return { target };
  }
  if ('associationRequired' in data && data.associationRequired === true &&
    'associationId' in data && typeof data.associationId === 'string' && data.associationId &&
    'displayName' in data && typeof data.displayName === 'string' &&
    'provider' in data && typeof data.provider === 'string' && 'address' in data && typeof data.address === 'string') {
    return { association: { associationId: data.associationId, displayName: data.displayName, provider: data.provider, address: data.address } };
  }
  if ('user' in data && isAccount(data.user)) return { user: data.user };
}

function useIdentityFlow(onBusyChange?: (working: boolean) => void) {
  const request = useRef<AbortController | null>(null);
  const cooldown = useRef(0);
  const redirecting = useRef(false);
  const reportBusy = useRef(onBusyChange);
  reportBusy.current = onBusyChange;
  const [busy, setBusy] = useState(false);
  const [throttled, setThrottled] = useState(false);
  const [navigating, setNavigating] = useState(false);
  const [error, setError] = useState('');
  const [inTab, setInTab] = useState(false);

  useEffect(() => {
    function resume(event: PageTransitionEvent) {
      if (event.persisted && (redirecting.current || request.current)) window.location.reload();
    }
    window.addEventListener('pageshow', resume);
    return () => window.removeEventListener('pageshow', resume);
  }, []);

  useEffect(() => () => {
    window.clearTimeout(cooldown.current);
    cooldown.current = 0;
    const current = request.current;
    request.current = null;
    if (current) {
      current.abort();
      if (!redirecting.current) reportBusy.current?.(false);
    }
  }, []);

  /** `tab` : onglet déjà ouvert par le geste, où continuer sans quitter cette page. Il se referme si la demande n’aboutit pas. */
  async function begin(action: 'start' | 'link' | 'verify', body: string, beforeRedirect?: BeforeRedirect, accountId?: string, tab?: Window) {
    if (request.current || cooldown.current || redirecting.current) { tab?.close(); return; }
    let sent = false;
    setInTab(false);
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(requestBudget)]);
    request.current = controller;
    setBusy(true);
    setError('');
    reportBusy.current?.(true);
    try {
      if (action === 'start') keepLocalLogin();
      const responsePending = postIdentity(action, body, signal, accountId);
      body = '';
      const response = await responsePending;
      const data: unknown = await response.json().catch(() => null);
      if (controller.signal.aborted) return;
      if (signal.aborted) throw signal.reason;
      if (!response.ok) {
        const fallback = response.status === 429 ? t('Trop de tentatives. Réessayez dans un instant.')
          : t('La connexion avec votre organisation est indisponible.');
        setError(action !== 'verify' && response.status < 500 ? getApiError(data, fallback) : fallback);
        if (response.status === 429) {
          const delay = retryDelay(response);
          if (delay) {
            setThrottled(true);
            cooldown.current = window.setTimeout(() => { cooldown.current = 0; setThrottled(false); }, delay);
          }
        }
        return;
      }
      const target = authorizationTarget(data && typeof data === 'object' && 'authorizationUrl' in data ? data.authorizationUrl : undefined);
      if (!target) {
        setError(t('L’adresse de connexion est indisponible.'));
        return;
      }
      const undoPreparation = beforeRedirect?.();
      if (tab) {
        if (tab.closed) return;
        // Le fournisseur ne doit pas pouvoir déplacer cette page.
        tab.opener = null;
        tab.location.replace(target);
        sent = true;
        setInTab(true);
        return;
      }
      try { window.location.assign(target); }
      catch (error) { undoPreparation?.(); throw error; }
      redirecting.current = true;
      setNavigating(true);
    } catch {
      if (!controller.signal.aborted) setError(signal.aborted ? t('Le délai de connexion est dépassé. Réessayez.') : t('La connexion avec votre organisation est indisponible.'));
    } finally {
      if (!sent) tab?.close();
      if (request.current === controller && !redirecting.current) {
        request.current = null;
        setBusy(false);
        reportBusy.current?.(false);
      }
    }
  }

  function cancel() {
    if (redirecting.current) return false;
    const current = request.current;
    request.current = null;
    if (current) {
      current.abort();
      setBusy(false);
      reportBusy.current?.(false);
    }
    return true;
  }

  return { begin, cancel, busy, throttled, navigating, error, inTab };
}

export function AutomaticIdentitySignIn({ onReturn }: { onReturn: (failed: boolean) => void }) {
  const flow = useIdentityFlow();
  const start = useEffectEvent(() => {
    if (!canStartAutomaticLogin()) return onReturn(false);
    void flow.begin('start', '{}', () => {
      if (window.location.href !== new URL('/', window.location.origin).href) throw new Error(t('Navigation annulée.'));
      return undefined;
    });
  });
  useEffect(() => {
    // Strict Mode can unmount and immediately remount effects before the first request.
    let active = true;
    queueMicrotask(() => { if (active) start(); });
    return () => { active = false; };
  }, []);
  useEffect(() => { if (flow.error) onReturn(true); }, [flow.error, onReturn]);

  return <>
    <p role="status">{t('Connexion avec votre organisation…')}</p>
    <button type="button" className="button button-secondary" disabled={flow.navigating}
      onClick={() => { if (flow.cancel()) onReturn(false); }}>{t('Utiliser mon mot de passe')}</button>
  </>;
}

export function IdentityAssociation({ association, onUser, onReturn }: {
  association: Association; onUser: (user: User) => void; onReturn: (failed: boolean) => void;
}) {
  const { associationId, displayName, provider, address } = association;
  const email = useRef<HTMLInputElement>(null);
  const password = useRef<HTMLInputElement>(null);
  const operation = useRef<AbortController | null>(null);
  const [pending, setPending] = useState<'associate' | 'cancel'>();
  const [retry, setRetry] = useState(false);

  useEffect(() => {
    const input = password.current;
    function leave() {
      if (input) input.value = '';
      operation.current?.abort();
    }
    function resume(event: PageTransitionEvent) {
      if (event.persisted) window.location.reload();
    }
    window.addEventListener('pagehide', leave);
    window.addEventListener('pageshow', resume);
    return () => {
      leave();
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('pageshow', resume);
    };
  }, []);
  useEffect(() => { if (retry) password.current?.focus(); }, [retry]);

  async function finish(action: 'associate' | 'cancel') {
    const input = password.current;
    if (operation.current || !input || !email.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setPending(action);
    setRetry(false);
    try {
      const result = postIdentity(action, JSON.stringify(action === 'cancel' ? { associationId } :
        { associationId, email: email.current.value.trim(), password: input.value }),
        AbortSignal.any([controller.signal, AbortSignal.timeout(requestBudget)]));
      input.value = '';
      const response = await result;
      if (controller.signal.aborted) return;
      if (action === 'cancel') return onReturn(!response.ok);
      if (response.status === 401) {
        operation.current = null;
        setPending(undefined);
        setRetry(true);
        return;
      }
      const data = response.ok ? await response.json() : null;
      if (controller.signal.aborted) return;
      if (isAccount(data?.user)) return onUser(data.user);
    } catch {
      if (controller.signal.aborted) return;
    }
    onReturn(true);
  }

  return <>
    <h1 id="auth-title">{t('Associer mon compte')}</h1>
    <p style={{ overflowWrap: 'anywhere' }}>{rich('Vous êtes connecté chez {provider} en tant que {displayName} ({address}).', { provider: <bdi>{provider}</bdi>, displayName: <strong><bdi>{displayName}</bdi></strong>, address: <bdi>{address}</bdi> })}</p>
    <p>{t('Cette adresse correspond à un compte Canevif. Pour retrouver ses tableaux, confirmez l’association avec ses identifiants. Si cette identité d’organisation n’est pas la vôtre, annulez.')}</p>
    <form className="stack-form" method="post" aria-busy={!!pending}
      onSubmit={event => { event.preventDefault(); void finish('associate'); }}>
      <label>{t('Adresse e-mail')}<input ref={email} type="email" autoComplete="username" required maxLength={254} disabled={!!pending}/></label>
      <label>{t('Mot de passe')}<input ref={password} type="password" autoComplete="current-password" required maxLength={256} disabled={!!pending}/></label>
      {retry && <p className="form-error" role="alert">{t('Adresse e-mail ou mot de passe incorrect.')}</p>}
      <button className="button button-primary" type="submit" disabled={!!pending}>{pending === 'associate' ? t('Association en cours…') : t('Associer et se connecter')}</button>
      <button className="button button-secondary" type="button" disabled={!!pending} onClick={() => void finish('cancel')}>{pending === 'cancel' ? t('Annulation en cours…') : t('Annuler')}</button>
    </form>
  </>;
}

export function IdentitySignIn({ disabled = false, invitationPending, onBusyChange, beforeRedirect }: {
  disabled?: boolean;
  invitationPending: boolean;
  onBusyChange?: (working: boolean) => void;
  beforeRedirect?: BeforeRedirect;
}) {
  const flow = useIdentityFlow(onBusyChange);
  return <div className="identity-sign-in" aria-busy={flow.busy}>
    <button type="button" className="button button-secondary" disabled={disabled || flow.busy || flow.throttled}
      aria-describedby={invitationPending ? 'invitation-sign-in-hint' : undefined}
      onClick={() => void flow.begin('start', '{}', beforeRedirect)}>
      {flow.busy ? t('Redirection en cours…') : t('Se connecter avec mon organisation')}
    </button>
    {invitationPending && <p className="field-hint" id="invitation-sign-in-hint">{t('Après la connexion, vous reviendrez à cette invitation pour la confirmer.')}</p>}
    {flow.error && <p className="form-error" role="alert">{flow.error}</p>}
  </div>;
}

export function IdentityLinkForm({ onCancel, beforeRedirect, accountId }: { onCancel: () => void; beforeRedirect?: BeforeRedirect; accountId?: string }) {
  const password = useRef<HTMLInputElement>(null);
  const flow = useIdentityFlow();
  useEffect(() => {
    const input = password.current;
    return () => { if (input) input.value = ''; };
  }, []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = password.current;
    if (!input?.value || flow.busy || flow.throttled) return;
    const body = JSON.stringify({ password: input.value });
    input.value = '';
    void flow.begin('link', body, beforeRedirect, accountId);
  }

  return <form className="stack-form identity-link-form" aria-busy={flow.busy} onSubmit={submit}>
    <p className="dialog-subtitle">{t('Confirmez votre mot de passe Canevif pour continuer vers votre organisation.')}</p>
    <label>{t('Mot de passe actuel')}<input ref={password} autoComplete="current-password" type="password" required maxLength={256} disabled={flow.busy}/></label>
    {flow.error && <p className="form-error" role="alert">{flow.error}</p>}
    <div className="dialog-actions">
      <button type="button" className="button button-secondary" disabled={flow.navigating} onClick={() => {
        if (password.current) password.current.value = '';
        if (flow.cancel()) onCancel();
      }}>{t('Annuler')}</button>
      <button className="button button-primary" type="submit" disabled={flow.busy || flow.throttled}>{flow.busy ? t('Redirection en cours…') : t('Associer mon identité')}</button>
    </div>
  </form>;
}

export function IdentityVerificationForm({ accountId, boardId, canRedirect, onCancel, beforeRedirect, waitingText }: {
  accountId: string; boardId?: string; canRedirect: () => boolean; onCancel: () => void; beforeRedirect?: BeforeRedirect;
  /** Un texte attend dans cette page, que la redirection viderait : la vérification se fait dans un autre onglet. */
  waitingText?: { again: () => void; drop: () => void };
}) {
  const flow = useIdentityFlow();
  const [blocked, setBlocked] = useState(false);

  function here() {
    if (!canRedirect()) return;
    void flow.begin('verify', '{}', () => {
      if (!canRedirect()) throw new Error(t('Navigation annulée.'));
      const undo = beforeRedirect ? beforeRedirect() : rememberIdentityVerification(accountId, boardId);
      waitingText?.drop();
      return undo;
    }, accountId);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!waitingText) return here();
    if (!canRedirect()) return;
    // L’onglet s’ouvre pendant le geste, sinon le navigateur le refuse. Il emporte une copie de la destination.
    const forget = rememberIdentityVerification(accountId, boardId);
    const tab = window.open('', '_blank');
    forget?.();
    setBlocked(!tab);
    if (!tab) return;
    void flow.begin('verify', '{}', () => {
      if (!canRedirect()) throw new Error(t('Navigation annulée.'));
      return undefined;
    }, accountId, tab);
  }

  return <form className="stack-form identity-link-form" aria-busy={flow.busy} onSubmit={submit}>
    <p className="dialog-subtitle">{t('Confirmez auprès de votre organisation l’identité associée à ce compte Canevif.')}</p>
    {flow.error && <p className="form-error" role="alert">{flow.error}</p>}
    {waitingText && blocked && <p className="form-error" role="alert">{t('Le navigateur a refusé d’ouvrir un onglet. Autorisez-le pour ce site, ou continuez ici sans garder votre texte.')}</p>}
    {waitingText && flow.inTab && <p role="status">{t('Terminez la vérification dans l’onglet ouvert, puis revenez ici : votre texte vous attend.')}</p>}
    <div className="dialog-actions">
      {waitingText && blocked && <button type="button" className="button button-secondary" disabled={flow.busy || flow.throttled} onClick={here}>{t('Continuer sans mon texte')}</button>}
      {waitingText && flow.inTab && <button type="button" className="button button-secondary" onClick={waitingText.again}>{t('J’ai terminé')}</button>}
      <button type="button" className="button button-secondary" disabled={flow.navigating}
        onClick={() => { if (flow.cancel()) onCancel(); }}>{boardId ? t('Mes tableaux') : t('Annuler')}</button>
      <button type="submit" className="button button-primary" disabled={flow.busy || flow.throttled}>
        {flow.busy ? t('Redirection en cours…') : t('Continuer vers mon organisation')}
      </button>
    </div>
  </form>;
}
