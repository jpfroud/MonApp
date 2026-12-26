const boardIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const intentKey = 'canevif-board-sign-in';
const intentLifetime = 5 * 60_000;

export function forgetBoardIntent() {
  try { window.sessionStorage.removeItem(intentKey); } catch {
    // Le lien d’origine peut toujours être rouvert.
  }
}

/** Garde le tableau demandé le temps de la connexion d’entreprise, comme une participation à un atelier. */
export function rememberBoardIntent(boardId: string) {
  if (!boardIdPattern.test(boardId)) return;
  try {
    window.sessionStorage.setItem(intentKey, JSON.stringify({ boardId, expiresAt: Date.now() + intentLifetime }));
    return forgetBoardIntent;
  } catch {
    // Le lien d’origine peut toujours être rouvert.
  }
}

export function takeBoardIntent(): string | undefined {
  try {
    const saved = window.sessionStorage.getItem(intentKey);
    window.sessionStorage.removeItem(intentKey);
    if (!saved) return;
    const value: unknown = JSON.parse(saved);
    if (!value || typeof value !== 'object' || !('boardId' in value) || !('expiresAt' in value)) return;
    const { boardId, expiresAt } = value;
    const now = Date.now();
    if (typeof boardId === 'string' && boardIdPattern.test(boardId) && typeof expiresAt === 'number' &&
      Number.isSafeInteger(expiresAt) && expiresAt > now && expiresAt <= now + intentLifetime) return boardId.toLowerCase();
  } catch {
    // Une destination illisible est ignorée.
  }
}
