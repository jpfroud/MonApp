export type StickyContentKind = 'sketch' | 'text';

const storageKey = (accountId: string, kind: StickyContentKind) => `canevif.sticky-content-notice.v1:${JSON.stringify([accountId, kind])}`;
// Le message ne revient pas dans la même page si le navigateur refuse de le garder.
const known = new Set<string>();

/** Vrai une fois la personne prévenue que passer à ce contenu efface l’autre. */
export function knowsStickyContentLoss(accountId: string, kind: StickyContentKind) {
  const key = storageKey(accountId, kind);
  if (known.has(key)) return true;
  try { return window.localStorage.getItem(key) === '1'; } catch { return false; }
}

export function rememberStickyContentLoss(accountId: string, kind: StickyContentKind) {
  const key = storageKey(accountId, kind);
  known.add(key);
  try { window.localStorage.setItem(key, '1'); } catch { /* Gardé pour cette page. */ }
}
