/**
 * Ce qu’une page ouverte par un lien ou un code perdrait en se rechargeant. L’adresse ne le porte jamais : si le rechargement échoue,
 * il y resterait à la vue de tous. L’état de l’historique appartient à cet onglet et revient avec la page, qui l’efface en le lisant.
 */
export function keepForReload(fragment: Record<string, string>) {
  window.history.replaceState({ ...window.history.state, canevifReload: new URLSearchParams(fragment).toString() }, '');
}

export function takeKept() {
  const { canevifReload: kept, ...state } = window.history.state ?? {};
  if (typeof kept !== 'string') return null;
  window.history.replaceState(state, '');
  return kept;
}
