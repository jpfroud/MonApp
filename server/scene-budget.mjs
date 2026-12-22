import { RequestError } from './validation.mjs';

const busy = () => new RequestError(429, 'rate_limited', 'Plusieurs contenus sont déjà en route. Réessayez dans une minute.');

/**
 * Un contenu pèse jusqu’à 6 Mo et se vérifie sur le fil principal. Un compte les envoie donc l’un après l’autre, dans un volume
 * borné par minute ; l’envoi suivant attend son tour sans être lu.
 */
export function createSceneBudget({ now = Date.now, window = 60_000, bytes = 64 * 1024 * 1024, waiting = 4 } = {}) {
  const accounts = new Map();
  return async function inTurn(accountId, size, work) {
    const time = now();
    for (const [id, entry] of accounts) if (!entry.waiting && entry.until <= time) accounts.delete(id);
    const entry = accounts.get(accountId) ?? { until: time + window, bytes: 0, waiting: 0, last: Promise.resolve() };
    if (entry.until <= time) Object.assign(entry, { until: time + window, bytes: 0 });
    if (entry.waiting >= waiting || entry.bytes + size > bytes) throw busy();
    accounts.set(accountId, entry);
    entry.bytes += size;
    entry.waiting += 1;
    const previous = entry.last;
    const { promise, resolve } = Promise.withResolvers();
    entry.last = promise;
    try {
      await previous;
      return await work();
    } finally {
      entry.waiting -= 1;
      resolve();
    }
  };
}

/** Taille annoncée d’une demande ; sans annonce, elle compte pour le maximum admis. */
export const announcedBytes = (request, maximum) => Math.min(maximum, Number(request.headers['content-length'] ?? maximum));
