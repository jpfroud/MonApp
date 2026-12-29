import { getHeapStatistics } from 'node:v8';

const mebibyte = 1024 * 1024;
const part = 64 * 1024;

/**
 * Suit chaque réponse jusqu’à son dernier octet, fichiers et petites réponses compris. Une connexion où plus rien ne part pendant `idle` ms, alors
 * que des octets attendent, se ferme ; une liaison lente mais vivante garde tout son temps. `room` : octets en attente, au plus, pour tout le
 * serveur. Une session en prend le quart, et ses lectures seules patientent alors. Quand tout est plein, les réponses arrêtées depuis `settled` ms,
 * puis celles qui avancent de moins de `floor` octets par seconde, laissent leur place. `owner` rend la session, ou rien : une session inventée
 * compte à part, donc un très grand nombre de connexions reste l’affaire du routeur.
 */
export function createResponseProgress({ idle = 120_000, room = Math.max(128 * mebibyte, Math.floor(getHeapStatistics().heap_size_limit / 4)), queue = 8, settled = 20_000, floor = 8 * 1024, owner }) {
  const held = new Map(), heavy = new Set(), open = new Set(), queued = new WeakMap();
  let total = 0, timer;
  /** Contenu → réponses qui l’envoient : le même, envoyé à cent personnes, n’occupe la mémoire qu’une fois. */
  const bodies = new Map();
  const add = (key, body, sign) => {
    const bytes = sign * body.length, before = bodies.get(body) ?? 0, users = before + sign;
    if (users) bodies.set(body, users); else bodies.delete(body);
    if (!before || !users) total += bytes;
    if (!key) return;
    const next = (held.get(key) ?? 0) + bytes;
    if (next > 0) held.set(key, next); else held.delete(key);
  };
  /** Octets déjà remis au réseau par cette connexion. */
  const left = socket => socket.bytesWritten - socket.writableLength;
  /** Met à jour ce que cette réponse a réellement avancé. En file derrière une autre de la même connexion, elle suit l’avance de la connexion. */
  function measure(answer, now) {
    const moved = left(answer.socket);
    if (moved !== answer.moved || !answer.socket.writableLength && !(answer.response.socket && answer.response.writableLength)) Object.assign(answer, { moved, at: now });
  }
  /** Ferme les connexions arrêtées, puis les trop lentes, jusqu’à retrouver de la place. Une liaison lente mais régulière n’en fait pas partie. */
  function makeRoom() {
    const now = performance.now();
    const slow = [];
    for (const answer of heavy) {
      measure(answer, now);
      const age = now - answer.since, rate = (answer.moved - answer.first) / (age / 1000);
      if (now - answer.at >= settled) slow.push([-1, answer]);
      else if (age >= settled && rate < floor) slow.push([rate, answer]);
    }
    slow.sort(([a], [b]) => a - b);
    // Un contenu partagé ne rend sa mémoire qu’avec son dernier lecteur : sans pouvoir les fermer tous, n’en fermer aucun.
    const readers = Map.groupBy(slow.map(([, answer]) => answer), answer => answer.body);
    for (const [body, answers] of readers) {
      if (total <= room) return;
      if (answers.length === bodies.get(body)) for (const answer of answers) answer.close();
    }
  }
  function sweep() {
    const now = performance.now();
    for (const answer of open) {
      measure(answer, now);
      if (now - answer.at >= idle) answer.socket.destroy();
    }
    if (!open.size) { clearInterval(timer); timer = undefined; }
  }

  return {
    /** Octets écrits par le serveur et pas encore partis. */
    waiting: () => total,
    open: () => open.size,
    /** Faux si cette session laisse déjà trop de réponses en attente. */
    admits(request) { const key = owner(request); return !key || (held.get(key) ?? 0) <= room / 4; },
    /** Faux si la demande ne doit pas être servie : la connexion est déjà fermée. */
    follow(request, response) {
      const { socket } = request;
      const waiting = queued.get(socket) ?? new Set();
      // Aucun navigateur ni routeur n’enchaîne autant de demandes sans lire.
      if (socket.destroyed || waiting.size >= queue) { socket.destroy(); return false; }
      // Une réponse encore en file n’annonce pas toujours la mort de sa connexion : la connexion le dit pour elle.
      if (!queued.has(socket)) { queued.set(socket, waiting); socket.once('close', () => { for (const end of [...waiting]) end(); }); }
      const now = performance.now();
      const answer = { response, socket, moved: left(socket), first: left(socket), since: now, at: now, close: undefined };
      open.add(answer);
      timer ??= setInterval(sweep, Math.max(20, Math.min(idle, settled) / 4)).unref();
      let ended = false, settle = () => {};
      const over = () => { if (ended) return; ended = true; open.delete(answer); waiting.delete(over); settle(); };
      waiting.add(over);
      response.once('finish', over);
      response.once('close', over);

      const finish = response.end.bind(response);
      response.end = (chunk, ...rest) => {
        // Partie pendant la préparation : « close » est déjà passé, plus rien ne rendrait la place prise.
        if (response.destroyed || ended || request.method === 'HEAD' || typeof chunk !== 'string' && !(chunk instanceof Uint8Array)) return finish(chunk, ...rest);
        const body = typeof chunk === 'string' ? Buffer.from(chunk, typeof rest[0] === 'string' ? rest[0] : 'utf8') : chunk;
        if (body.length <= part / 4) return finish(chunk, ...rest);
        response.end = finish;
        const key = owner(request);
        let sent = 0;
        // Fermer la réponse seule garderait son contenu en mémoire tant qu’elle attend son tour.
        answer.close = () => { socket.destroy(); over(); };
        answer.since = performance.now();
        answer.first = left(socket);
        answer.body = body;
        settle = () => { heavy.delete(answer); add(key, body, -1); };
        heavy.add(answer);
        add(key, body, 1);
        if (total > room) makeRoom();
        // Des demandes simultanées ont pu passer l’entrée ensemble.
        if (heavy.size > 1 && total > room * 1.5 || key && held.get(key) > room * 3 / 8 + body.length) { answer.close(); return response; }
        const send = () => {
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
      return true;
    },
  };
}
