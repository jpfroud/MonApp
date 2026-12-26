const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;
const intentKey = 'canevif-replay-sign-in';
const lifetime = 5 * 60_000;

export function replayFromUrl(url = new URL(window.location.href)): string | null {
  const fragment = new URLSearchParams(url.hash.slice(1));
  const replayId = fragment.get('replay');
  return url.pathname === '/' && fragment.size === 1 && replayId && uuid.test(replayId) ? replayId : null;
}

export function replayLink(boardId: string, replayId: string): URL {
  const url = new URL('/', window.location.origin);
  url.searchParams.set('board', boardId);
  url.hash = new URLSearchParams({ replay: replayId }).toString();
  return url;
}

export function forgetReplayIntent() {
  try { window.sessionStorage.removeItem(intentKey); } catch {
    // Storage can be unavailable in a private browser session.
  }
}

export function rememberReplayIntent(boardId: string, replayId: string) {
  const url = new URL(window.location.href);
  if (!uuid.test(boardId) || url.searchParams.size !== 1 || url.searchParams.get('board') !== boardId || replayFromUrl(url) !== replayId) return;
  try {
    window.sessionStorage.setItem(intentKey, JSON.stringify({ boardId, replayId, expiresAt: Date.now() + lifetime }));
    return forgetReplayIntent;
  } catch {
    // The member can reopen the original link after signing in.
  }
}

export function takeReplayIntent(): { boardId: string; replayId: string } | undefined {
  try {
    const saved = window.sessionStorage.getItem(intentKey);
    window.sessionStorage.removeItem(intentKey);
    if (!saved) return;
    const value: unknown = JSON.parse(saved);
    if (!value || typeof value !== 'object' || !('boardId' in value) || !('replayId' in value) || !('expiresAt' in value)) return;
    const { boardId, replayId, expiresAt } = value;
    const now = Date.now();
    if (typeof boardId === 'string' && uuid.test(boardId) && typeof replayId === 'string' && uuid.test(replayId) &&
      typeof expiresAt === 'number' && Number.isSafeInteger(expiresAt) && expiresAt > now && expiresAt <= now + lifetime) {
      return { boardId, replayId };
    }
  } catch {
    // Ignore an invalid or inaccessible destination.
  }
}
