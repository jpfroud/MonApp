import { beforeReplay } from './transaction-state.mjs';
import { RequestError } from './validation.mjs';

/**
 * Fenêtre fixe par personne, en mémoire : elle arrête une rafale sans écrire en base. `db` : la connexion dont les transactions débitent ce
 * compteur ; un travail qu’elle rejoue ne se débite qu’une fois.
 */
export function createMutationRate({ limit, window, maxUsers, message, db }) {
  const counts = new Map();
  let refreshAt = 0;
  return (userId, consume = true) => {
    const now = Date.now();
    if (now >= refreshAt) {
      counts.clear();
      refreshAt = now + window;
    }
    const count = counts.get(userId) ?? 0;
    if (count >= limit || (!count && counts.size >= maxUsers)) throw new RequestError(429, 'rate_limited', message);
    if (!consume) return;
    counts.set(userId, count + 1);
    if (db) beforeReplay(db, () => { const current = counts.get(userId); if (current > 1) counts.set(userId, current - 1); else counts.delete(userId); });
  };
}
