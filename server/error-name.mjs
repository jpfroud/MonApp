const causes = { 53100: 'disque plein', 53200: 'mémoire épuisée', 53300: 'trop de connexions', 57014: 'délai dépassé', 28: 'accès refusé', 42501: 'droit manquant' };

/** Nom d’une panne dans le journal : jamais son message, qui peut citer une ligne ou une requête. PostgreSQL y ajoute son code, et la cause que l’exploitation peut lever. */
export function errorName(error) {
  const name = error?.code ?? error?.name ?? 'Error';
  if (!/^[0-9A-Z]{5}$/u.test(error?.postgres ?? '')) return name;
  const cause = causes[error.postgres] ?? causes[error.postgres.slice(0, 2)];
  return `${name} PostgreSQL ${error.postgres}${cause ? ` (${cause})` : ''}`;
}
