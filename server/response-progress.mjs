import { getHeapStatistics } from 'node:v8';

const mebibyte = 1024 * 1024;
const part = 64 * 1024;

/**
 * Suit chaque réponse jusqu’à son dernier octet. Une réponse dont plus rien ne part pendant `idle` ms se ferme ; une liaison lente mais vivante
 * garde tout son temps. `room` : octets en attente de lecture, au plus, pour tout le serveur. Une adresse en prend les trois quarts, car toute une
 * entreprise peut la partager ; un compte ou une visite, le quart.
 */
export function createResponseProgress({ idle = 60_000, room = Math.max(128 * mebibyte, Math.floor(getHeapStatistics().heap_size_limit / 4)), owners }) {
  const held = new Map();
  let total = 0;
  const shares = { address: room * 3 / 4, person: room / 4, link: room * 3 / 4 };
  const keysOf = request => Object.entries(owners(request)).filter(([, value]) => value).map(([kind, value]) => [`${kind} ${value}`, shares[kind]]);
  const crowded = (keys, factor = 1) => total > room * factor || keys.some(([key, share]) => (held.get(key) ?? 0) > share * factor);
  function hold(keys, bytes) {
    total += bytes;
    for (const [key] of keys) {
      const next = (held.get(key) ?? 0) + bytes;
      if (next > 0) held.set(key, next); else held.delete(key);
    }
  }

  return {
    /** Octets écrits par le serveur et pas encore partis. */
    waiting: () => total,
    /** Faux si cette personne, ce lien ou cette adresse laisse déjà trop de réponses en attente. */
    admits: request => !crowded(keysOf(request)),
    follow(request, response) {
      const finish = response.end.bind(response);
      response.end = (chunk, ...rest) => {
        if (request.method === 'HEAD' || typeof chunk !== 'string' && !(chunk instanceof Uint8Array)) return finish(chunk, ...rest);
        const body = typeof chunk === 'string' ? Buffer.from(chunk, typeof rest[0] === 'string' ? rest[0] : 'utf8') : chunk;
        if (body.length <= part / 4) return finish(chunk, ...rest);
        response.end = finish;
        const keys = keysOf(request);
        // Des demandes simultanées ont pu passer l’entrée ensemble.
        if (crowded(keys, 1.5)) { response.destroy(); return response; }
        hold(keys, body.length);
        const timer = setTimeout(() => response.destroy(), idle).unref();
        let kept = body.length;
        const settle = () => { clearTimeout(timer); if (kept) hold(keys, -kept); kept = 0; };
        response.once('finish', settle);
        response.once('close', settle);
        let sent = 0;
        const send = () => {
          timer.refresh();
          while (sent < body.length && !response.destroyed) {
            const next = Math.min(body.length, sent + part);
            const flowing = response.write(body.subarray(sent, next));
            sent = next;
            if (!flowing) { response.once('drain', send); return; }
          }
          if (!response.destroyed) finish(...rest.filter(value => typeof value === 'function'));
        };
        send();
        return response;
      };
    },
  };
}
