import { isOrganizationSsoDenial } from './identity-verification-intent';
import { t } from './i18n/text.ts';

type KeyRequest = { userId: string; boardId: string } & (
  { purpose: 'outbox'; draftScope: string } | { purpose: 'table-views' }
);

export type ProtectedBoardLocalDataKey = {
  mode: 'sso';
  keyId: string;
  key: CryptoKey;
  signal: AbortSignal;
  assertCurrent: () => void;
};

export type BoardLocalDataKey = { mode: 'account' } | ProtectedBoardLocalDataKey;

export class BoardLocalDataKeyError extends Error {
  constructor(readonly status: number, readonly verificationRequired: boolean) {
    super(t('Clé de stockage local du tableau indisponible.'));
  }
}

function keyLease(start: { wall: number; monotonic: number }, leaseMs: number, access: AbortSignal) {
  const expiry = new AbortController();
  const signal = AbortSignal.any([access, expiry.signal]);
  const remaining = () => Math.min(start.wall + leaseMs - Date.now(), start.monotonic + leaseMs - performance.now());
  let timer: ReturnType<typeof setTimeout>;
  const cancel = () => {
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', check);
    window.removeEventListener('pageshow', check);
  };
  function check() {
    clearTimeout(timer);
    if (!signal.aborted) {
      const duration = remaining();
      if (duration <= 0) expiry.abort(new DOMException(t('La preuve SSO a expiré.'), 'TimeoutError'));
      else timer = setTimeout(check, Math.min(1_000, Math.ceil(duration)));
    }
  }
  signal.addEventListener('abort', cancel, { once: true });
  document.addEventListener('visibilitychange', check);
  window.addEventListener('pageshow', check);
  check();
  return { signal, assertCurrent: () => { check(); signal.throwIfAborted(); } };
}

export async function requestBoardLocalDataKey(input: KeyRequest, access: AbortSignal): Promise<BoardLocalDataKey> {
  const { userId, boardId, purpose } = input;
  const start = { wall: Date.now(), monotonic: performance.now() };
  const draftScope = input.purpose === 'outbox' ? input.draftScope : undefined;
  access.throwIfAborted();
  const response = await fetch(`/api/boards/${encodeURIComponent(boardId)}/local-data-key`, {
    method: 'POST', credentials: 'same-origin', cache: 'no-store',
    headers: { 'Content-Type': 'application/json', 'X-Canevif-Account': userId },
    body: JSON.stringify({ purpose, draftScope }),
    signal: AbortSignal.any([access, AbortSignal.timeout(5_000)]),
  });
  const result = await response.json().catch(() => undefined);
  access.throwIfAborted();
  if (!response.ok) throw new BoardLocalDataKeyError(response.status, isOrganizationSsoDenial(response.status, result));
  if (result?.mode === 'account') return { mode: 'account' };
  if (result?.mode !== 'sso' || result.userId !== userId || result.boardId !== boardId || result.purpose !== purpose
    || result.draftScope !== draftScope || typeof result.organizationId !== 'string' || !result.organizationId
    || typeof result.keyId !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(result.keyId)
    || typeof result.key !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(result.key)
    || !Number.isSafeInteger(result.leaseMs) || result.leaseMs <= 0) throw new BoardLocalDataKeyError(0, false);
  const bytes = Uint8Array.from(atob(`${result.key.replaceAll('-', '+').replaceAll('_', '/')}=`), character => character.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
  access.throwIfAborted();
  const lease = keyLease(start, result.leaseMs, access);
  lease.assertCurrent();
  return { mode: 'sso', keyId: result.keyId, key, ...lease };
}
