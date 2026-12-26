const key = (accountId: string, boardId: string) => `canevif:mind-map-folds:${accountId}:${boardId}`;

/** Branches repliées par cette personne dans ce navigateur. Seuls les identifiants des nœuds sont gardés. */
export function readFoldedBranches(accountId: string, boardId: string): ReadonlySet<string> {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(key(accountId, boardId)) ?? '[]');
    return new Set(Array.isArray(value) ? value.filter(id => typeof id === 'string') : []);
  } catch { return new Set(); }
}

export function rememberFoldedBranches(accountId: string, boardId: string, folded: ReadonlySet<string>) {
  try {
    if (folded.size) window.localStorage.setItem(key(accountId, boardId), JSON.stringify([...folded]));
    else window.localStorage.removeItem(key(accountId, boardId));
  } catch { /* Sans stockage, les branches se déplient au prochain chargement. */ }
}
