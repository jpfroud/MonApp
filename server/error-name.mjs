import { databaseLinkLost } from './postgres/codes.mjs';

const causes = { 53100: 'disque plein', 53200: 'mémoire épuisée', 53300: 'trop de connexions', 57014: 'délai dépassé', 28: 'accès refusé', 42501: 'droit manquant' };

/** Nom d’une panne dans le journal : jamais son message, qui peut citer une ligne ou une requête. PostgreSQL y ajoute son code, et la cause que l’exploitation peut lever. */
export function errorName(error) {
  const name = error?.code ?? error?.name ?? 'Error';
  if (!/^[0-9A-Z]{5}$/u.test(error?.postgres ?? '')) return name;
  const cause = causes[error.postgres] ?? causes[error.postgres.slice(0, 2)];
  return `${name} PostgreSQL ${error.postgres}${cause ? ` (${cause})` : ''}`;
}

/** PostgreSQL n’a plus de place, ou vient de tomber après l’avoir dit : il ne redémarre alors pas, et seule la liaison perdue se voit. */
const lasting = 10 * 60 * 1000;
let fullAt = -Infinity;
export function placeLost(error, now = Date.now()) {
  const full = error?.postgres === '53100' || error?.code === databaseLinkLost && now - fullAt < lasting;
  if (full) fullAt = now;
  return full;
}
