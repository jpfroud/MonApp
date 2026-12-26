/** Les compteurs de server/postgres/shared.mjs en mémoire, à l’heure de l’essai. Plusieurs pods d’essai se partagent le même objet. */
import { createSharedLimits } from '../../server/shared-limits.mjs';

export function memoryLedger(now) {
  const rows = new Map();
  const ledger = { trips: 0, keys: () => [...rows.keys()] };
  function row(key, window) {
    const name = key.toString('hex');
    const found = rows.get(name);
    if (found && found.until > now()) return found;
    const fresh = { used: 0, until: now() + window };
    rows.set(name, fresh);
    return fresh;
  }
  ledger.take = async (key, { want, least, most, window }) => {
    ledger.trips++;
    const found = row(key, window);
    const granted = found.used + want <= most ? want : found.used + least <= most ? most - found.used : 0;
    found.used += granted;
    return { granted, used: found.used, remaining: found.until - now() };
  };
  ledger.charge = async (key, { count, window }) => {
    ledger.trips++;
    const found = row(key, window);
    found.used += count;
    return { used: found.used, remaining: found.until - now() };
  };
  ledger.sweepLimits = async () => { for (const [name, { until }] of rows) if (until <= now()) rows.delete(name); };
  return ledger;
}
export const memoryLimits = (now, ledger = memoryLedger(now)) => createSharedLimits({ state: ledger, secret: 'essai', now });
