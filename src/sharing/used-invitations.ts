type Used = { mark: string; id: string };
const kept = 30;
const key = (accountId: string, kind: string) => `canevif:used-invites:${kind}:${accountId}`;
/** Le lien ne sert plus après sa première acceptation : sa fin suffit à le reconnaître. */
const markOf = (token: string) => token.slice(-16);

function read(accountId: string, kind: string): Used[] {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(key(accountId, kind)) ?? '[]');
    return Array.isArray(value) ? value.filter((item): item is Used => typeof item?.mark === 'string' && typeof item?.id === 'string') : [];
  } catch { return []; }
}

export function rememberInvitation(accountId: string, kind: string, token: string, id: string) {
  try { window.localStorage.setItem(key(accountId, kind), JSON.stringify([{ mark: markOf(token), id }, ...read(accountId, kind)].slice(0, kept))); }
  catch { /* Sans stockage, le lien rouvert dit qu’il a déjà servi. */ }
}

/** Ce que cette personne a déjà ouvert par ce lien, dans ce navigateur. Le serveur vérifie ses droits comme pour toute ouverture. */
export const openedByInvitation = (accountId: string, kind: string, token: string) => read(accountId, kind).find(({ mark }) => mark === markOf(token))?.id;
