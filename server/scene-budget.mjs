import { RequestError } from './validation.mjs';

const busy = () => new RequestError(429, 'rate_limited', 'Plusieurs contenus sont déjà en route. Réessayez dans une minute.');

/**
 * Un contenu pèse jusqu’à 6 Mo et se vérifie sur le fil principal. Un compte n’en envoie que quelques-uns à la fois, dans un
 * volume borné par minute où la plus petite demande compte pour `least`. Un envoi muet est coupé : il ne garde pas sa place.
 * Une demande légère qui fait relire un contenu lourd le déclare par `charge`, dans le même volume.
 */
export function createSceneBudget({ now = Date.now, window = 60_000, bytes = 64 * 1024 * 1024, least = 256 * 1024, open = 4, silence = 15_000 } = {}) {
  const accounts = new Map();
  return async function withinBudget(accountId, request, maximum, work) {
    const time = now();
    for (const [id, entry] of accounts) if (!entry.open && entry.until <= time) accounts.delete(id);
    const entry = accounts.get(accountId) ?? { until: time + window, bytes: 0, open: 0 };
    if (entry.until <= time) Object.assign(entry, { until: time + window, bytes: 0 });
    // Sans taille annoncée, une demande compte pour le maximum admis.
    const size = Math.max(least, Math.min(maximum, Number(request.headers['content-length'] ?? maximum)));
    const charge = more => {
      if (entry.bytes + more > bytes) throw busy();
      entry.bytes += more;
    };
    if (entry.open >= open) throw busy();
    charge(size);
    accounts.set(accountId, entry);
    entry.open += 1;
    request.setTimeout(silence);
    try { return await work(charge); }
    finally {
      request.setTimeout(0);
      entry.open -= 1;
    }
  };
}
