import { RequestError } from './validation.mjs';

/** Fenêtre fixe par personne, en mémoire : elle arrête une rafale sans écrire en base. */
export function createMutationRate({ limit, window, maxUsers, message }) {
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
    if (consume) counts.set(userId, count + 1);
  };
}
