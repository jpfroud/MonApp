type Level = 'member' | 'facilitator';

const storageKey = (accountId: string) => `canevif.lock-level.v1:${JSON.stringify(accountId)}`;
// Le réglage tient au moins le temps de la page si le navigateur refuse de le garder.
const known = new Map<string, Level>();

/** Dernier niveau choisi par cette personne pour un verrou : le cadenas le reprend. */
export function lastLockLevel(accountId: string): Level {
  const current = known.get(accountId);
  if (current) return current;
  try {
    return window.localStorage.getItem(storageKey(accountId)) === 'facilitator' ? 'facilitator' : 'member';
  } catch { return 'member'; }
}

export function rememberLockLevel(accountId: string, level: Level) {
  known.set(accountId, level);
  try { window.localStorage.setItem(storageKey(accountId), level); } catch { /* Gardé pour cette page. */ }
}
