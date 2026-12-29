/**
 * Ce qu’une page ouverte par un lien ou un code perdrait en se rechargeant, ou en laissant la place à la connexion. L’adresse ne le porte
 * jamais : si le rechargement échoue, il y resterait à la vue de tous. L’état de l’historique appartient à cet onglet et revient avec la
 * page, qui l’efface en le lisant. Sur un poste partagé, il ne sert ni après quelques minutes, ni après une déconnexion.
 */
const lifetime = 10 * 60_000;
/** Pour tout le navigateur : une déconnexion faite dans un autre onglet compte aussi. */
const closedAt = 'canevif:liens-oublies';

export function keepForReload(fragment: Record<string, string>) {
  window.history.replaceState({ ...window.history.state, canevifReload: new URLSearchParams(fragment).toString(), canevifReloadAt: Date.now() }, '');
}

/** L’état de cette étape sans le lien gardé. */
export function withoutKept(): Record<string, unknown> {
  const { canevifReload: _kept, canevifReloadAt: _at, ...state } = window.history.state ?? {};
  return state;
}

function closedOnce() {
  try { return window.localStorage.getItem(closedAt) !== null; } catch { return true; }
}

/** Vrai si un lien montré depuis `since` ne doit plus servir au retour sur sa page. */
export function linkForgotten(since: number) {
  let closed = 0;
  try { closed = Number(window.localStorage.getItem(closedAt)); } catch { /* Sans stockage, la durée seule compte. */ }
  const age = Date.now() - since;
  return !(age >= 0 && age <= lifetime && since > closed);
}

/** Le lien gardé ; '' s’il l’a été mais ne doit plus servir ; `null` si cette étape n’en a pas. */
export function takeKept() {
  const { canevifReload: kept, canevifReloadAt: at } = window.history.state ?? {};
  if (typeof kept !== 'string') return null;
  window.history.replaceState(withoutKept(), '');
  // Gardé sans date par une page d’une version d’avant, pendant la mise à jour : il sert une fois, sauf si une déconnexion est passée depuis.
  return (typeof at === 'number' ? linkForgotten(at) : closedOnce()) ? '' : kept;
}

/** Une déconnexion rend inutilisables les liens gardés dans l’historique de chaque onglet. */
export function forgetKeptLinks() {
  try { window.localStorage.setItem(closedAt, String(Date.now())); } catch { /* La durée seule compte. */ }
}
