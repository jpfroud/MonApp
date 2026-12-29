/**
 * Ce qu’une page ouverte par un lien ou un code perdrait en se rechargeant, ou en laissant la place à la connexion. L’adresse ne le porte
 * jamais : si le rechargement échoue, il y resterait à la vue de tous. L’état de l’historique appartient à cet onglet et revient avec la
 * page, qui l’efface en le lisant. Sur un poste partagé, il ne sert ni après quelques minutes, ni après une déconnexion.
 */
const lifetime = 10 * 60_000;
const closedAt = 'canevif:liens-oublies';

export function keepForReload(fragment: Record<string, string>) {
  window.history.replaceState({ ...window.history.state, canevifReload: new URLSearchParams(fragment).toString(), canevifReloadAt: Date.now() }, '');
}

/** L’état de cette étape sans le lien gardé. */
export function withoutKept(): Record<string, unknown> {
  const { canevifReload: _kept, canevifReloadAt: _at, ...state } = window.history.state ?? {};
  return state;
}

export function takeKept() {
  const { canevifReload: kept, canevifReloadAt: at } = window.history.state ?? {};
  if (typeof kept !== 'string') return null;
  window.history.replaceState(withoutKept(), '');
  let closed = 0;
  try { closed = Number(window.sessionStorage.getItem(closedAt)); } catch { /* Sans stockage, la durée seule compte. */ }
  const age = Date.now() - at;
  return age >= 0 && age <= lifetime && at > closed ? kept : null;
}

/** Une déconnexion rend inutilisables les liens gardés dans les étapes précédentes de cet onglet. */
export function forgetKeptLinks() {
  try { window.sessionStorage.setItem(closedAt, String(Date.now())); } catch { /* La durée seule compte. */ }
}
