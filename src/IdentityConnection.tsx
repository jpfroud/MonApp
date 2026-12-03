import { useEffect, useRef, useState, type FormEvent } from 'react';
import { getApiError } from './model';
import { identityVerificationLifetime, isVerificationBoardId, readIdentityInvitationIntent, readIdentityVerificationIntent,
  type IdentityInvitationIntent, type IdentityVerificationIntent } from './identity-verification-intent';
import './identity-connection.css';

const requestBudget = 8_000;
const retryFallback = 5_000;
const loopbackHosts = new Set(['127.0.0.1', '[::1]']);
const loopbackHttp = /^http:\/\/(?:127\.0\.0\.1|\[::1\])(?::[0-9]+)?(?:[/?]|$)/i;
const verificationIntentKey = 'monapp-oidc-verification';
const invitationIntentKey = 'monapp-oidc-invitation';
type BeforeRedirect = () => (() => void) | undefined;

export function forgetIdentityVerification() {
  try { window.sessionStorage.removeItem(verificationIntentKey); } catch {}
}

function rememberIdentityVerification(accountId: string, boardId?: string) {
  if (boardId !== undefined && !isVerificationBoardId(boardId)) throw new Error('Tableau invalide.');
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

  useEffect(() => {
    function resume(event: PageTransitionEvent) {
      if (event.persisted && redirecting.current) window.location.reload();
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

  async function begin(action: 'start' | 'link' | 'verify', body: string, beforeRedirect?: BeforeRedirect, accountId?: string) {
    if (request.current || cooldown.current || redirecting.current) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(requestBudget)]);
    request.current = controller;
    setBusy(true);
    setError('');
    reportBusy.current?.(true);
    try {
      // The default fetch mode preserves Origin with the document's no-referrer policy.
      const endpoint = new URL(`/api/auth/oidc/${action}`, window.location.origin);
      const responsePending = fetch(endpoint, {
        method: 'POST', credentials: 'same-origin', redirect: 'error', cache: 'no-store',
        headers: { 'Content-Type': 'application/json', ...(accountId && { 'X-MonApp-Account': accountId }) }, signal, body,
      });
      body = '';
      const response = await responsePending;
      const data: unknown = await response.json().catch(() => null);
      if (controller.signal.aborted) return;
      if (signal.aborted) throw signal.reason;
      if (!response.ok) {
        const fallback = response.status === 429 ? 'Trop de tentatives. Réessayez dans un instant.'
          : 'La connexion avec votre organisation est indisponible.';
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
        setError('L’adresse de connexion est indisponible.');
        return;
      }
      const undoPreparation = beforeRedirect?.();
      try { window.location.assign(target); }
      catch (error) { undoPreparation?.(); throw error; }
      redirecting.current = true;
      setNavigating(true);
    } catch {
      if (!controller.signal.aborted) setError(signal.aborted ? 'Le délai de connexion est dépassé. Réessayez.' : 'La connexion avec votre organisation est indisponible.');
    } finally {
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

  return { begin, cancel, busy, throttled, navigating, error };
}

export function IdentitySignIn({ disabled = false, onBusyChange, beforeRedirect }: {
  disabled?: boolean;
  onBusyChange?: (working: boolean) => void;
  beforeRedirect?: BeforeRedirect;
}) {
  const flow = useIdentityFlow(onBusyChange);
  return <div className="identity-sign-in" aria-busy={flow.busy}>
    <button type="button" className="button button-secondary" disabled={disabled || flow.busy || flow.throttled}
      onClick={() => void flow.begin('start', '{}', beforeRedirect)}>
      {flow.busy ? 'Redirection en cours…' : 'Se connecter avec mon organisation'}
    </button>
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
    <p className="dialog-subtitle">Confirmez votre mot de passe Canevif pour continuer vers votre organisation.</p>
    <label>Mot de passe actuel<input ref={password} autoComplete="current-password" type="password" required maxLength={256} disabled={flow.busy}/></label>
    {flow.error && <p className="form-error" role="alert">{flow.error}</p>}
    <div className="dialog-actions">
      <button type="button" className="button button-secondary" disabled={flow.navigating} onClick={() => {
        if (password.current) password.current.value = '';
        if (flow.cancel()) onCancel();
      }}>Annuler</button>
      <button className="button button-primary" type="submit" disabled={flow.busy || flow.throttled}>{flow.busy ? 'Redirection en cours…' : 'Associer mon identité'}</button>
    </div>
  </form>;
}

export function IdentityVerificationForm({ accountId, boardId, canRedirect, onCancel, beforeRedirect }: {
  accountId: string; boardId?: string; canRedirect: () => boolean; onCancel: () => void; beforeRedirect?: BeforeRedirect;
}) {
  const flow = useIdentityFlow();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canRedirect()) return;
    void flow.begin('verify', '{}', () => {
      if (!canRedirect()) throw new Error('Navigation annulée.');
      return beforeRedirect ? beforeRedirect() : rememberIdentityVerification(accountId, boardId);
    }, accountId);
  }

  return <form className="stack-form identity-link-form" aria-busy={flow.busy} onSubmit={submit}>
    <p className="dialog-subtitle">Confirmez auprès de votre organisation l’identité associée à ce compte Canevif.</p>
    {flow.error && <p className="form-error" role="alert">{flow.error}</p>}
    <div className="dialog-actions">
      <button type="button" className="button button-secondary" disabled={flow.navigating}
        onClick={() => { if (flow.cancel()) onCancel(); }}>{boardId ? 'Mes tableaux' : 'Annuler'}</button>
      <button type="submit" className="button button-primary" disabled={flow.busy || flow.throttled}>
        {flow.busy ? 'Redirection en cours…' : 'Continuer vers mon organisation'}
      </button>
    </div>
  </form>;
}
