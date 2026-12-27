import { getHeapStatistics } from 'node:v8';

const mebibyte = 1024 * 1024;
const part = 64 * 1024;

/**
 * Suit chaque réponse jusqu’à son dernier octet, fichiers et petites réponses compris. Une connexion où plus rien ne part pendant `idle` ms, alors
 * que des octets attendent, se ferme ; une liaison lente mais vivante garde tout son temps. `room` : octets en attente, au plus, pour tout le
 * serveur. Une session en prend le quart, et elle seule patiente alors. Quand tout est plein, la réponse qui avance le moins laisse sa place :
 * personne ne peut fermer le service aux autres. `owner` rend la session, ou rien.
 */
export function createResponseProgress({ idle = 60_000, room = Math.max(128 * mebibyte, Math.floor(getHeapStatistics().heap_size_limit / 4)), queue = 32, settled = 10_000, owner }) {
  const held = new Map(), heavy = new Set(), open = new Set(), queued = new WeakMap();
  let total = 0, timer;
  const add = (key, bytes) => {
    total += bytes;
    if (!key) return;
    const next = (held.get(key) ?? 0) + bytes;
    if (next > 0) held.set(key, next); else held.delete(key);
  };
  /** Ferme les réponses les plus lentes, déjà anciennes, jusqu’à retrouver de la place. */
  function makeRoom() {
    const now = performance.now();
    const slow = [...heavy].filter(({ since }) => now - since >= settled).sort((a, b) => a.sent / (now - a.since) - b.sent / (now - b.since));
    for (const answer of slow) { if (total <= room) return; answer.drop(); }
  }
  /** Octets déjà remis au réseau par cette connexion. */
  const left = socket => socket.bytesWritten - socket.writableLength;
  function sweep() {
    const now = performance.now();
    for (const answer of open) {
      const { response } = answer, { socket } = response;
      // En file derrière une autre réponse de la même connexion : c’est la première qui se juge.
      if (!socket) continue;
      const moved = left(socket);
      if (moved !== answer.moved || !socket.writableLength && !response.writableLength) Object.assign(answer, { moved, at: now });
      else if (now - answer.at >= idle) socket.destroy();
    }
    if (!open.size) { clearInterval(timer); timer = undefined; }
  }

  return {
    /** Octets écrits par le serveur et pas encore partis. */
    waiting: () => total,
    open: () => open.size,
    /** Faux si cette session laisse déjà trop de réponses en attente. */
    admits(request) { const key = owner(request); return !key || (held.get(key) ?? 0) <= room / 4; },
    follow(request, response) {
      const { socket } = request;
      const waiting = (queued.get(socket) ?? 0) + 1;
      queued.set(socket, waiting);
      // Aucun navigateur ni routeur n’enchaîne autant de demandes sans lire.
      if (waiting > queue) { socket.destroy(); return; }
      const answer = { response, moved: -1, at: performance.now() };
      open.add(answer);
      timer ??= setInterval(sweep, Math.max(20, idle / 4)).unref();
      let ended = false;
      const over = () => { if (ended) return; ended = true; open.delete(answer); queued.set(socket, queued.get(socket) - 1); };
      response.once('finish', over);
      response.once('close', over);

      const finish = response.end.bind(response);
      response.end = (chunk, ...rest) => {
        // Partie pendant la préparation : « close » est déjà passé, plus rien ne rendrait la place prise.
        if (response.destroyed || ended || request.method === 'HEAD' || typeof chunk !== 'string' && !(chunk instanceof Uint8Array)) return finish(chunk, ...rest);
        const body = typeof chunk === 'string' ? Buffer.from(chunk, typeof rest[0] === 'string' ? rest[0] : 'utf8') : chunk;
        if (body.length <= part / 4) return finish(chunk, ...rest);
        response.end = finish;
        const key = owner(request), entry = { sent: 0, since: performance.now(), drop: () => { response.destroy(); settle(); } };
        let kept = true;
        const settle = () => { if (!kept) return; kept = false; heavy.delete(entry); add(key, -body.length); };
        heavy.add(entry);
        add(key, body.length);
        response.once('finish', settle);
        response.once('close', settle);
        if (total > room) makeRoom();
        // Des demandes simultanées ont pu passer l’entrée ensemble.
        if (total > room * 1.5 || key && held.get(key) > room * 3 / 8 + body.length) { entry.drop(); return response; }
        const send = () => {
          while (entry.sent < body.length && !response.destroyed) {
            const next = Math.min(body.length, entry.sent + part);
            const flowing = response.write(body.subarray(entry.sent, next));
            entry.sent = next;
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
