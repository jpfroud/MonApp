import type { AccessNotices } from '../model';

/** Réponses déjà vues dans la cloche, par compte et dans ce navigateur : le serveur ne garde pas cette lecture. */
const key = (accountId: string) => `canevif:seen-access-answers:${accountId}`;
function seen(accountId: string): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key(accountId)) ?? '[]');
    return Array.isArray(value) ? value.filter(item => typeof item === 'string') : [];
  } catch { return []; }
}

/** Nombre à ajouter au repère de la cloche. */
export function waitingNotices(accountId: string, notices: AccessNotices | undefined) {
  if (!notices) return 0;
  const known = new Set(seen(accountId));
  return notices.received.length + notices.accepted.filter(item => !known.has(item.id)).length;
}

export function markAnswersSeen(accountId: string, notices: AccessNotices | undefined) {
  if (!notices?.accepted.length) return;
  try { localStorage.setItem(key(accountId), JSON.stringify(notices.accepted.map(item => item.id))); } catch { /* Le repère reste, rien n’est perdu. */ }
}
