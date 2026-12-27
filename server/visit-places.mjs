import { RequestError } from './validation.mjs';

/** Une visite se relit au plus une fois dans ce temps, même quand elle attend le pod de son tableau. */
const remembered = 1000;
/** Témoins sans visite en cours, par adresse et par minute : autant que les lectures permises. */
const unknownLimit = 1200;
const most = 5000;

/**
 * Le tableau d’une visite, à plusieurs pods. Le chercher fait attendre la base au fil principal : une visite connue se garde un instant, et les témoins
 * inventés ou finis se comptent par adresse. Cela ne dit que quel pod répond : ce pod relit tous les droits.
 */
export function createVisitPlaces(read, { now = () => performance.now() } = {}) {
  const found = new Map();
  const unknown = new Map();
  const keep = (map, key, value) => { map.delete(key); map.set(key, value); if (map.size > most) map.delete(map.keys().next().value); };
  return {
    /** `address` absente : un autre pod a déjà compté cette demande. */
    find(guest, address) {
      const time = now();
      const known = found.get(guest);
      if (known?.until > time) return known.board;
      let count = address === undefined ? undefined : unknown.get(address);
      // Une visite déjà connue ici ne paie pas les témoins inventés par d’autres derrière la même adresse.
      if (!known && count?.until > time && count.left < 1) {
        throw Object.assign(new RequestError(429, 'rate_limited', 'Trop de requêtes. Réessayez dans une minute.'), { retryAfter: Math.ceil((count.until - time) / 1000) });
      }
      const board = read(guest);
      if (board !== undefined) keep(found, guest, { board, until: time + remembered });
      else {
        found.delete(guest);
        if (address === undefined) return undefined;
        if (!(count?.until > time)) keep(unknown, address, count = { left: unknownLimit, until: time + 60_000 });
        count.left--;
      }
      return board;
    },
  };
}
