const boardIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const intentKey = 'canevif-activity-sign-in';
const intentLifetime = 5 * 60_000;

export function participationBoard(url = new URL(window.location.href)): string | null | undefined {
  if (!url.searchParams.has('atelier')) return undefined;
  const id = url.searchParams.get('atelier');
  if (url.pathname !== '/' || url.searchParams.size !== 1 || url.hash || !id || !boardIdPattern.test(id)) return null;
  return id.toLowerCase();
}

export function participationLink(boardId: string): URL {
  const url = new URL('/', window.location.origin);
  url.searchParams.set('atelier', boardId);
  return url;
}

export function forgetParticipationIntent() {
  try { window.sessionStorage.removeItem(intentKey); } catch {
    // Participation still works when storage is unavailable.
  }
}

export function rememberParticipationIntent(boardId: string) {
  if (participationBoard() !== boardId) return;
  try {
    window.sessionStorage.setItem(intentKey, JSON.stringify({ boardId, expiresAt: Date.now() + intentLifetime }));
    return forgetParticipationIntent;
  } catch {
    // The member can reopen their original link after signing in.
  }
}

export function takeParticipationIntent(): string | undefined {
  try {
    const raw = window.sessionStorage.getItem(intentKey);
    window.sessionStorage.removeItem(intentKey);
    if (!raw) return;
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || !('boardId' in value) || !('expiresAt' in value)) return;
    const { boardId, expiresAt } = value;
    const now = Date.now();
    if (typeof boardId === 'string' && boardIdPattern.test(boardId) && typeof expiresAt === 'number' &&
      Number.isSafeInteger(expiresAt) && expiresAt > now && expiresAt <= now + intentLifetime) return boardId.toLowerCase();
  } catch {
    // Ignore an unavailable store or an invalid saved intention.
  }
}
