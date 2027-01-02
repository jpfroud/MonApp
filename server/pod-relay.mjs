/**
 * Relais entre pods (ADR-0007). Un tableau ouvert appartient à un seul pod (pods.mjs) ; une page peut arriver sur un autre,
 * qui transporte alors sa demande ou sa liaison en direct jusqu’au pod du tableau, par le port interne CANEVIF_POD_PORT.
 *
 * — Ce port n’écoute que sur l’adresse du pod et ne parle qu’en TLS 1.2 à clé partagée (ECDHE-PSK) : sans la clé commune aux pods, la poignée
 *   de main échoue avant la première demande. Chaque connexion a ses propres clés : rien d’enregistré ne se rejoue, rien ne se lit en chemin.
 * — Celui qui reçoit revérifie qu’il tient le tableau, puis session et droits, comme pour une demande directe. Il ne relaie jamais à son tour :
 *   aucune boucle n’est possible. S’il ne tient pas le tableau, il le dit avant d’avoir lu le corps de la demande, et rien n’a commencé.
 * — Il ne sert ici que les demandes d’un tableau, jamais le reste de Canevif.
 *
 * Sans CANEVIF_POD_PORT, ce module n’est pas appelé et aucun port ne s’ouvre.
 */
import { constants, createHash } from 'node:crypto';
import https from 'node:https';
import { isIP } from 'node:net';
import { setTimeout as pause } from 'node:timers/promises';
import { relayedFrom } from './public-ingress.mjs';
import { identifier, RequestError } from './validation.mjs';

const mark = 'x-canevif-relay';
const channel = { ciphers: 'ECDHE-PSK-CHACHA20-POLY1305', minVersion: 'TLSv1.2', maxVersion: 'TLSv1.2', secureOptions: constants.SSL_OP_NO_TICKET };

export const relayLimits = {
  /** Joindre la machine de l’autre pod : son système répond, même si le pod est occupé. */
  connect: 2000,
  /**
   * Poignée de main, comptée à part. Quand un tableau change de pod, toutes ses pages reviennent au même instant : sur une machine chargée, elles
   * dépassaient ensemble deux secondes, recommençaient ensemble, et attendaient jusqu’à vingt secondes. Un pod mort ou figé se voit autrement (`watch`).
   */
  handshake: 15_000,
  /** Trouver un pod pour cette demande : plus long que la fin d’un bail (5 s), un pod tué compris. */
  settle: 9000,
  /** Un pod muet plus de ce temps : PostgreSQL dit s’il tient encore ses tableaux. */
  silence: 2000,
  /** Muet plus de ce temps, on le quitte même s’il les tient : le chemin est coupé. Un fil principal attend parfois sa base 30 s. */
  lost: 35_000,
  /** Muet plus de ce temps alors qu’il renouvelle toujours son bail : le journal le dit. Plus long qu’un bail, pour ne pas accuser le réseau d’un pod mort. */
  unreachable: 10_000,
  probe: 1000,
  /** Avant de refuser de démarrer pour une clé différente : plus long qu’un bail. */
  stranger: 6000,
  /** Savoir si tous les autres pods ont la même clé : plus long que le plus long silence permis à un pod en service (45 s). */
  agree: 60_000,
  /** Le propriétaire connu d’un tableau, avant de le redemander. */
  owner: 3000,
  /** Liaisons en direct transportées par ce pod, et reçues par ce pod. */
  tunnels: 4096,
  received: 8192,
  /** Demandes en cours vers un même pod. */
  requests: 512,
  /** Parmi elles, celles d’une même personne : une seule ne prend pas toutes les places. */
  person: 64,
  /** Visiteurs : leur part de toutes ces places, attente du pod comprise ; celle d’un tableau, puis d’une visite. Un lien ouvert à tous ne prive ni les membres, ni les autres liens. */
  guests: 192,
  guestBoard: 48,
  guest: 16,
  /** Parmi elles, les envois : il reste toujours de quoi lire. */
  guestBoardWrites: 32,
  guestWrites: 8,
  /** Attendre une place partagée avant de refuser. */
  guestTurn: 3000,
  /** Leurs liaisons : ouvertes, et en train de s’ouvrir pour une même visite. */
  guestTunnels: 1024,
  guestOpening: 4,
  /** Essais d’une même visite, par minute. */
  guestTries: 60,
  /** Temps total pour que le corps d’une visite arrive, puis pour toute sa demande, réponse lue comprise. */
  guestBody: 120_000,
  guestWhole: 300_000,
  /** Fin des demandes en cours avant de céder leur tableau. */
  drain: 5000,
  /** Céder tous ses tableaux avant de s’arrêter : passé ce temps, les demandes en cours ne se font plus attendre. */
  leave: 8000,
  /** Une page qui n’avance plus : liaison qui ne lit plus, corps qui n’arrive pas, réponse qui n’est pas lue. */
  stalled: 30_000,
  /** Écart de pages à partir duquel un pod chargé cède un tableau, et temps entre deux cessions. */
  gap: 100,
  balance: 10_000,
};

const boardPath = /^\/api\/boards\/([^/]+)(?:\/([^/]+).*)?$/u;
const notePath = /^\/api\/v1\/boards\/([^/]+)\/sticky-notes(?:\/[^/]+)?$/u;
/** Les noms qui ne sont pas des tableaux sous /api/boards/. */
const collections = new Set(['archived', 'import', 'import-batch', 'native-archive-batch']);
/** Lue comme la lit la suite du serveur (index.mjs, `segment`) : une adresse écrite autrement ne contourne pas l’aiguillage. */
const boardIn = raw => { try { const name = identifier(decodeURIComponent(raw)); return collections.has(name) ? undefined : name; } catch { return undefined; } };
const pathOf = url => { try { return new URL(url, 'http://canevif.local').pathname; } catch { return ''; } };
/** Ce que demande aussi une personne qui n’est pas encore du tableau, et ce qui vise un tableau archivé, que personne ne lit : la route décide. */
const joining = new Set(['access-requests', 'general-access', 'membership', 'restore']);

/**
 * Le tableau d’une demande, ou undefined : elle se sert alors sur place. `open` : le droit de lire ne se vérifie pas avant de chercher le pod.
 * L’aperçu et le favori ne dépendent que de la base : la page d’accueil en demande des dizaines, sans ouvrir ces tableaux.
 */
export function podBoard({ url, method }) {
  const path = pathOf(url);
  const note = method !== 'GET' && notePath.exec(path);
  if (note) { const board = boardIn(note[1]); return board && { board, open: false, note: true }; }
  const found = boardPath.exec(path);
  const board = found && boardIn(found[1]);
  if (!board || found[2] === 'preview' && method === 'GET' || found[2] === 'favorite') return undefined;
  return { board, open: joining.has(found[2]) };
}

const hop = new Set(['connection', 'keep-alive', 'proxy-connection', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade', 'expect', 'date']);
/** Les en-têtes de bout en bout, dans leur ordre et doublons compris : plusieurs contrôles comptent les doublons. */
function carried(raw, bodiless = false) {
  const kept = [];
  for (let at = 0; at < raw.length; at += 2) {
    const name = raw[at].toLowerCase();
    if (!hop.has(name) && !(bodiless && name === 'content-length') && name !== mark) kept.push(raw[at], raw[at + 1]);
  }
  return kept;
}

/**
 * Suit les trames WebSocket qui vont du serveur vers la page, sans les lire : `clean()` dit qu’aucune n’est commencée. Ce pod peut alors dire
 * lui-même à la page de se reconnecter, au lieu de couper net.
 */
export function followFrames() {
  const head = [];
  let left = 0;
  let closed = false;
  return {
    clean: () => left === 0 && head.length === 0 && !closed,
    pass(chunk) {
      for (let at = 0; at < chunk.length;) {
        if (left) { const part = Math.min(left, chunk.length - at); left -= part; at += part; continue; }
        head.push(chunk[at++]);
        if (head.length < 2) continue;
        const length = head[1] & 127;
        if (head.length < (length === 126 ? 4 : length === 127 ? 10 : 2)) continue;
        if ((head[0] & 15) === 8) closed = true;
        left = length < 126 ? length : head.slice(2).reduce((total, byte) => total * 256 + byte, 0);
        head.length = 0;
      }
    },
  };
}
const goodbye = (() => {
  const reason = Buffer.from('Board moved');
  return Buffer.concat([Buffer.from([0x88, reason.length + 2, 1012 >> 8, 1012 & 255]), reason]);
})();

/** Le tableau change de pod, ou celui-ci ne répond plus : ce qui a été demandé a pu se faire. La page redemande avec le même identifiant. */
const moving = () => Object.assign(new RequestError(503, 'board_moving', 'Une erreur est survenue.'), { retryAfter: 1 });

/**
 * `keys` : une ou deux clés de 32 octets, communes aux pods ; la première sert à appeler, toutes à répondre.
 * `serve(request, response)`, `upgrade(request, socket, head)` : l’entrée ordinaire du serveur, pour une demande dont le tableau est ici.
 * `place(request)` : `{ board, open, shown, guest }`, le tableau d’une demande, avec `true` si un autre pod la porte ; `guest` désigne une visite en cours, `shown` le tableau nommé quand un autre reçoit l’écriture. Par défaut, `podBoard`.
 * `rooms` : `release(board)` ferme la salle une fois ses écritures finies ; `people(board?)` compte les pages ; `movable(board)` : rien n’y vit qu’en mémoire.
 */
export function createPodRelay({ pods, address, port, keys, clientAddress, serve, upgrade, place = podBoard, rooms, limits: given, report = (what, error) => console.error(`Canevif pod relay ${what}:`, error.code ?? error.name) }) {
  const limits = { ...relayLimits, ...given };
  if (!keys?.length || keys.some(key => !(key?.length >= 32))) throw Object.assign(new Error('The relay between pods requires a shared key of at least 32 bytes.'), { code: 'pods_refused' });
  const named = new Map(keys.map(key => [createHash('sha256').update('canevif:relais:v1\0').update(key).digest('hex').slice(0, 16), key]));
  const [[first, calling]] = named;
  const pskCallback = () => ({ psk: calling, identity: `${first}.${pods.name}` });
  // La clé tient lieu de certificat. Donné à chaque demande plutôt qu’ici, ce réglage empêcherait Node de garder les connexions.
  const secured = { ...channel, pskCallback, checkServerIdentity: () => undefined };
  const agent = new https.Agent({ ...secured, keepAlive: true, maxFreeSockets: 32, maxCachedSessions: 0, timeout: 10_000 });

  const owners = new Map(); // Tableau → { name, address, port, until }.
  const cutOff = new Set(); // Pods vivants dont le port interne ne répond plus : déjà dit au journal.
  const peers = new Map(); // Pod joint → { owner, tunnels, requests, heardAt, watching }.
  const callers = new Map(); // Pod qui appelle → { at, people, leaving }.
  const received = new Map(); // Tableau → pod qui relaie → nombre de pages.
  const cleared = new Map(); // Personne et tableau → droit de lire vérifié, jusqu’à quand.
  const working = new Map(); // Tableau → demandes en cours ici.
  const moves = new Map(); // Tableau → cession en cours.
  const lines = new Set(); // Liaisons reçues d’autres pods.
  let transported = 0;
  let guestsTransported = 0;
  const visits = new Map(); // Places prises par des visites : par visite, par tableau et en tout.
  const openings = new Map(); // Visite → liaisons demandées à d’autres pods dans la minute.
  let leaving = false;
  let closed = false;
  let told = 0;
  const complain = (what, error) => { if (performance.now() - told > 5000) { told = performance.now(); report(what, error); } };

  // ——— Qui tient ce tableau ———
  function remember(board, owner) {
    owners.delete(board);
    owners.set(board, { ...owner, until: performance.now() + limits.owner });
    if (owners.size > 5000) owners.delete(owners.keys().next().value);
  }
  function known(board) {
    const owner = owners.get(board);
    if (owner && owner.until > performance.now()) return owner;
    owners.delete(board);
  }
  /**
   * Prend la place d’une visite dès qu’elle dépend d’un autre pod, qu’elle attende ou soit déjà portée ; rend de quoi la rendre. Une salle entière qui
   * relit le tableau attend un instant son tour ; une visite qui insiste est refusée aussitôt.
   */
  async function admit(board, guest, { opening, writes, gone }) {
    const mine = `${opening ? 'liaison' : writes ? 'envoi' : 'lecture'} ${guest}`;
    if ((visits.get(mine) ?? 0) >= (opening ? limits.guestOpening : writes ? limits.guestWrites : limits.guest)) throw moving();
    if (opening) {
      const time = performance.now();
      if (openings.get(guest)?.until <= time) openings.delete(guest);
      const tries = openings.get(guest) ?? { count: 0, until: time + 60_000 };
      if (tries.count >= limits.guestTries) throw moving();
      tries.count++;
      openings.set(guest, tries);
      if (openings.size > 5000) openings.delete(openings.keys().next().value);
    }
    const taken = [];
    const take = key => { visits.set(key, (visits.get(key) ?? 0) + 1); taken.push(key); };
    const free = () => { for (const key of taken.splice(0)) { const left = visits.get(key) - 1; if (left) visits.set(key, left); else visits.delete(key); } };
    const has = (key, most) => (visits.get(key) ?? 0) < most;
    take(mine);
    const shared = opening ? [['liaisons', () => limits.guestTunnels - guestsTransported]]
      : [['demandes', () => limits.guests], [`demandes ${board}`, () => limits.guestBoard], ...writes ? [[`envois ${board}`, () => limits.guestBoardWrites]] : []];
    for (const until = performance.now() + limits.guestTurn; !shared.every(([key, most]) => has(key, most()));) {
      if (gone() || performance.now() > until) { free(); throw moving(); }
      await pause(50);
    }
    for (const [key] of shared) take(key);
    return free;
  }
  /** Un travail de plus sur un tableau tenu ici ; rend de quoi le finir. */
  function begin(board) {
    working.set(board, (working.get(board) ?? 0) + 1);
    return () => {
      const left = working.get(board) - 1;
      if (left) return void working.set(board, left);
      working.delete(board);
      // Ce pod s’arrête : un tableau repris pour une dernière réponse ne doit pas attendre avant d’être libre.
      if (leaving) void move(board);
    };
  }
  /** Le droit de lire, vérifié à nouveau toutes les 3 s au plus ; le pod du tableau revérifie tout à chaque demande. */
  async function entitled(board, person, open, allowed) {
    if (open) return true;
    const key = `${person} ${board}`;
    if (cleared.get(key) > performance.now()) return true;
    if (!await allowed()) return false;
    cleared.delete(key);
    cleared.set(key, performance.now() + limits.owner);
    if (cleared.size > 5000) cleared.delete(cleared.keys().next().value);
    return true;
  }
  /**
   * Vrai si la demande a été portée ailleurs, ou n’attend plus. Fait `here(done)` si le tableau est à ce pod, ou `there(owner, person)` sinon ; `there` rend faux si rien n’a commencé là-bas : on cherche encore.
   * `person()` : qui demande, undefined pour personne de connu. `open` : la route décide seule. `allowed()` : cette personne peut lire ce tableau. Sinon `stranger()`, avant toute attente : rien ne doit dire que ce tableau existe.
   */
  async function find(board, { shown = board, person, open, allowed, gone, here, there, stranger, guest, opening, writes }) {
    const limit = performance.now() + limits.settle;
    let who;
    let place;
    const free = () => { place?.(); place = undefined; };
    try {
      for (let wait = 25; ; wait = Math.min(wait * 2, 250)) {
        if (pods.lease(board) !== undefined && !moves.has(board)) { free(); return await here(pods.hold(board)); }
        if (guest && !place) {
          place = await admit(board, guest, { opening, writes, gone });
          continue; // Le tableau a pu arriver ici pendant l’attente.
        }
        // Une visite a pu se fermer entre deux essais : elle reçoit aussitôt son refus, au lieu d’attendre un pod qui ne la reconnaît plus.
        if (who === undefined || guest) {
          who = person();
          if (who === undefined || !await entitled(shown, who, open, allowed)) { free(); return await stranger(); }
        }
        await moves.get(board);
        let owner = known(board);
        if (pods.lease(board) !== undefined) continue;
        if (!owner) {
          if (gone()) return true;
          const entered = await pods.enter(board);
          if (entered.held) {
            if (moves.has(board)) { entered.leave(); continue; }
            free();
            return await here(entered.leave);
          }
          if (entered.unknown) { free(); return await stranger(); }
          if (entered.owner) remember(board, owner = entered.owner);
        }
        if (gone() || owner && await there(owner, who) || gone()) return true;
        owners.delete(board);
        if (performance.now() + wait > limit) throw moving();
        await pause(wait);
      }
    } finally { free(); }
  }

  // ——— Vers le pod du tableau ———
  function peerOf(owner) {
    const id = `${owner.name} ${owner.address} ${owner.port}`;
    let peer = peers.get(id);
    if (!peer) peers.set(id, peer = { id, owner, tunnels: new Set(), requests: new Set(), heardAt: performance.now(), watching: false });
    return peer;
  }
  function call(owner, options) {
    const outgoing = https.request({ host: owner.address, port: owner.port, ...!options.agent && secured, ...options });
    outgoing.once('socket', socket => {
      if (!socket.connecting) return;
      const giveUp = () => socket.destroy(Object.assign(new Error('Pod injoignable'), { code: 'ETIMEDOUT' }));
      let late = setTimeout(giveUp, limits.connect);
      socket.once('connect', () => { clearTimeout(late); late = setTimeout(giveUp, limits.handshake); });
      socket.once('secureConnect', () => { clearTimeout(late); socket.setNoDelay(true); });
      socket.once('close', () => clearTimeout(late));
    });
    return outgoing;
  }
  /** Tant que ce pod attend quelque chose de l’autre : est-il encore là ? Sinon, à qui sont ses tableaux ? */
  async function watch(peer) {
    if (peer.watching) return;
    peer.watching = true;
    peer.heardAt = performance.now();
    while (!closed && (peer.tunnels.size || peer.requests.size)) {
      const heard = await probe(peer.owner);
      if (heard) peer.heardAt = performance.now();
      const silence = performance.now() - peer.heardAt;
      if (heard && cutOff.delete(peer.owner.name)) console.error(`Canevif pod relay: ${peer.owner.name} answers again.`);
      if (silence > limits.lost) drop(peer);
      else if (silence > limits.silence) await doubt(peer);
      await pause(limits.probe);
    }
    peer.watching = false;
    peers.delete(peer.id);
  }
  function probe(owner) {
    return new Promise(resolve => {
      const outgoing = call(owner, { method: 'GET', path: '/alive', agent, headers: { [mark]: JSON.stringify({ people: rooms.people(), leaving }) } });
      const late = setTimeout(() => outgoing.destroy(), limits.probe);
      outgoing.on('response', response => { response.resume(); response.on('end', () => resolve(response.statusCode === 204)); });
      outgoing.on('error', () => resolve(false));
      outgoing.on('close', () => { clearTimeout(late); resolve(false); });
      outgoing.end();
    });
  }
  /** Ce pod et cet autre ont-ils une clé commune, dans les deux sens ? Rend undefined s’il ne répond pas, ou si un autre répond à son adresse : soi-même, parfois. */
  function agrees(owner) {
    return new Promise(resolve => {
      const outgoing = call(owner, { method: 'GET', path: '/alive', agent: false, headers: { [mark]: JSON.stringify({ people: 0, leaving: true }) } });
      const late = setTimeout(() => outgoing.destroy(), 2 * limits.connect);
      outgoing.on('response', response => { response.resume(); const [key, name] = String(response.headers[mark]).split(' '); resolve(name === owner.name ? named.has(key) : undefined); });
      outgoing.on('error', error => resolve(/^(?:EPROTO$|ERR_SSL_)/u.test(error.code) ? false : undefined));
      outgoing.on('close', () => { clearTimeout(late); resolve(undefined); });
      outgoing.end();
    });
  }
  /**
   * Un pod dont la clé diffère ne relirait rien de ce que signent les autres, et ne pourrait rien leur porter : il ne démarre pas. Un pod muet se
   * redemande tant qu’il est inscrit : il attend peut-être sa base, ou n’écoute pas encore.
   */
  async function agree() {
    const strangers = new Map(); // Pod → depuis quand sa clé diffère.
    const known = new Set();
    let silent = [];
    for (const limit = performance.now() + limits.agree; performance.now() < limit; await pause(500)) {
      const others = await pods.others();
      if (!others) continue;
      const listed = others.map(owner => ({ owner, id: `${owner.name} ${owner.address} ${owner.port}` })).filter(({ id }) => !known.has(id));
      const answers = await Promise.all(listed.map(({ owner }) => agrees(owner)));
      silent = [];
      for (const [index, { id, owner: { name } }] of listed.entries()) {
        if (answers[index] !== false) strangers.delete(id);
        if (answers[index]) known.add(id);
        else if (answers[index] === undefined) silent.push(name);
        else if (!strangers.has(id)) strangers.set(id, performance.now());
        // Un pod mort garde son adresse quelques secondes, et une autre machine a pu la reprendre : on n’en est sûr qu’après la fin de son bail.
        else if (performance.now() - strangers.get(id) > limits.stranger) throw Object.assign(new Error(`CANEVIF_KEYS: this pod does not have the same key as ${name}. Give the same Secret to every pod, or follow the key change: docs/operations/postgresql.md.`), { code: 'shared_keys_differ' });
      }
      if (listed.every((_, index) => answers[index])) return;
    }
    throw Object.assign(new Error(`CANEVIF_KEYS: cannot check that the other pods have the same key${silent.length ? `; no answer on the internal port: ${silent.join(', ')}` : ''}.`), { code: 'shared_keys_unchecked' });
  }

  /** Un pod muet garde ses tableaux tant que son bail court. Un seul encore à lui suffit : les autres le sont aussi. */
  async function doubt(peer) {
    for (const board of new Set([...peer.tunnels, ...peer.requests].map(item => item.board))) {
      const { held, owner, leave } = await pods.enter(board);
      leave?.();
      if (!held && (!owner || owner.name === peer.owner.name && owner.address === peer.owner.address)) {
        // Il renouvelle encore son bail alors que son port ne répond plus depuis plus d’un bail : il vit, c’est le réseau entre pods qui manque.
        if (owner && performance.now() - peer.heardAt > limits.unreachable && !cutOff.has(peer.owner.name)) {
          cutOff.add(peer.owner.name);
          console.error(`Canevif pod relay: ${peer.owner.name} is alive but does not answer on the internal port. The people whose connection arrives here cannot open its boards. If this lasts, check the network between the pods and their NetworkPolicy.`);
        }
        return;
      }
      drop(peer, board);
    }
  }
  function drop(peer, board) {
    for (const item of [...peer.tunnels, ...peer.requests]) if (board === undefined || item.board === board) item.stop();
  }

  // — Ce que ce pod porte pour un autre, jusqu’au dernier octet remis à la page —
  const loads = new Set();
  function carry(stream, load) {
    if (stream.destroyed) return () => {};
    const landed = () => { loads.delete(load); stream.off('close', landed); };
    loads.add(load);
    stream.on('close', landed);
    return landed;
  }

  const envelope = request => JSON.stringify({ client: clientAddress(request), encrypted: Boolean(request.socket.encrypted) });
  /** Porte une demande. Vrai : la réponse est partie. Faux : rien n’a commencé, à refaire ailleurs. Lève `moving` si son sort est inconnu. */
  function forward(owner, person, board, request, response, guest = false, right = undefined) {
    const peer = peerOf(owner);
    const pending = [...peer.requests];
    if (pending.length >= limits.requests || !guest && pending.filter(item => item.person === person).length >= limits.person) throw moving();
    const { promise, resolve, reject } = Promise.withResolvers();
    const reads = request.method === 'GET' || request.method === 'HEAD';
    const chunked = request.headers['transfer-encoding'] !== undefined;
    const length = request.headers['content-length'];
    // Une lecture part sans corps, même si la page en a joint un : l’annoncer ferait prendre la demande suivante, celle d’une autre personne, pour ce corps.
    const headers = carried(request.rawHeaders, reads || chunked);
    headers.push(mark, envelope(request));
    // Sans corps à attendre, l’autre pod agit dès qu’il a lu la demande : une fois partie, elle ne se refait pas.
    const bare = !reads && !chunked && !Number(length ?? 0);
    let sent = false;
    if (!reads) {
      // Le corps ne part qu’une fois le tableau reconnu là-bas : jusque-là, la demande peut encore aller ailleurs.
      headers.push('Expect', '100-continue');
      if (chunked) headers.push('Transfer-Encoding', 'chunked');
      else if (length === undefined) headers.push('Content-Length', '0');
    }
    let begun = false;
    const outgoing = call(owner, { method: request.method, path: request.url, headers, agent, setHost: false });
    outgoing.once('socket', socket => { if (socket.connecting) socket.once('secureConnect', () => { sent = true; }); else sent = true; });
    const item = { board, person, stop: () => outgoing.destroy() };
    let late;
    const advancing = () => { clearTimeout(late); late = undefined; };
    const waiting = () => { advancing(); late = setTimeout(() => { if (outgoing.writableNeedDrain) waiting(); else outgoing.destroy(); }, limits.stalled).unref(); }; // L’autre pod peut attendre sa base : la surveillance s’en charge.
    peer.requests.add(item);
    void watch(peer);
    const landed = carry(response, {
      right,
      waits: () => response.writableLength > 0,
      // Une écriture sans réponse encore : c’est peut-être elle qui retire ce droit, et l’autre pod relit avant de répondre.
      // Une lecture qui n’a rien montré se refait, droits relus.
      cut() { if (response.headersSent) response.destroy(); if (reads || response.headersSent) outgoing.destroy(); },
    });
    const abandoned = () => outgoing.destroy();
    response.once('close', abandoned);
    const whole = guest ? setTimeout(() => outgoing.destroy(), limits.guestWhole).unref() : undefined;
    const slow = guest && !reads ? setTimeout(() => { if (!outgoing.writableEnded) outgoing.destroy(); }, limits.guestBody).unref() : undefined;
    const finish = (settle, value) => {
      if (!peer.requests.delete(item)) return;
      if (!response.headersSent) landed();
      response.off('close', abandoned);
      clearTimeout(slow);
      clearTimeout(whole);
      advancing();
      settle(value);
    };
    const failed = () => {
      if (!peer.requests.has(item)) return; // La réponse est complète : elle finit de partir.
      if (begun) {
        // Ce qui reste du corps se lit quand même : la connexion de la page sert peut-être ensuite à une autre demande.
        request.unpipe(outgoing);
        request.off('data', waiting);
        request.resume();
      }
      if (response.headersSent) response.destroy();
      if (response.destroyed) finish(resolve, true);
      else if (begun || bare && sent) finish(reject, moving());
      else finish(resolve, false);
    };
    outgoing.on('error', failed);
    outgoing.on('close', failed);
    outgoing.on('continue', () => {
      if (reads || begun) return;
      begun = true;
      if (bare) return void outgoing.end();
      request.on('data', waiting);
      request.on('end', advancing);
      waiting();
      request.pipe(outgoing);
    });
    outgoing.on('response', answer => {
      if (answer.statusCode === 421 && answer.headers[mark]) {
        finish(resolve, false);
        // Le corps annoncé n’est jamais parti : cette connexion ne peut plus servir.
        return reads ? answer.resume() : outgoing.destroy();
      }
      const kept = new Map();
      const raw = carried(answer.rawHeaders);
      for (let at = 0; at < raw.length; at += 2) kept.set(raw[at].toLowerCase(), [...kept.get(raw[at].toLowerCase()) ?? [], raw[at + 1]]);
      // Ce que ce pod avait déjà posé, l’autre l’a revu : il a pu le retirer.
      for (const name of response.getHeaderNames()) if (name !== 'connection' && !kept.has(name)) response.removeHeader(name);
      for (const [name, values] of kept) response.setHeader(name, values.length === 1 ? values[0] : values);
      response.writeHead(answer.statusCode);
      answer.on('error', failed);
      answer.on('end', () => {
        if (!outgoing.writableFinished) { request.unpipe(outgoing); request.resume(); outgoing.destroy(); }
        finish(resolve, true);
      });
      answer.on('data', () => {
        if (pods.alive()) return;
        answer.unpipe(response);
        response.destroy();
        outgoing.destroy();
      });
      answer.pipe(response);
      answer.on('data', () => { if (response.writableNeedDrain) waiting(); });
      response.on('drain', advancing);
    });
    if (reads) outgoing.end();
    else outgoing.flushHeaders();
    return promise;
  }

  /** Porte une liaison en direct, sans en lire le contenu. Mêmes réponses que `forward`. */
  function tunnel(owner, board, request, socket, head, guest = false, right = undefined) {
    if (transported >= limits.tunnels || guest && guestsTransported >= limits.guestTunnels) throw moving();
    const peer = peerOf(owner);
    const { promise, resolve } = Promise.withResolvers();
    const headers = [...carried(request.rawHeaders), 'Connection', 'Upgrade', 'Upgrade', 'websocket', mark, envelope(request)];
    const outgoing = call(owner, { method: 'GET', path: request.url, headers, agent: false, setHost: false });
    const item = { board, stop: () => outgoing.destroy() };
    transported++;
    if (guest) guestsTransported++;
    peer.tunnels.add(item);
    void watch(peer);
    const transport = { right, waits: () => socket.writableLength > 0, cut() { outgoing.destroy(); socket.destroy(); } };
    const landed = carry(socket, transport);
    const abandoned = () => outgoing.destroy();
    socket.once('close', abandoned);
    const release = () => { if (!peer.tunnels.delete(item)) return; transported--; if (guest) guestsTransported--; };
    let opened = false;
    const finish = done => {
      release();
      socket.off('close', abandoned);
      resolve(done);
    };
    const failed = () => { if (!opened) { landed(); finish(socket.destroyed); } };
    outgoing.on('error', failed);
    outgoing.on('response', answer => {
      answer.resume();
      if (answer.statusCode === 421 && answer.headers[mark]) { landed(); return finish(false); }
      const again = answer.headers['retry-after'];
      socket.end(`HTTP/1.1 ${answer.statusCode} ${answer.statusMessage}\r\nConnection: close\r\nContent-Length: 0\r\n${/^\d{1,4}$/u.test(again) ? `Retry-After: ${again}\r\n` : ''}\r\n`, () => socket.destroy());
      setTimeout(() => socket.destroy(), 2000).unref();
      finish(true);
    });
    outgoing.on('upgrade', (answer, far, first) => {
      opened = true;
      socket.off('close', abandoned);
      resolve(true);
      const frames = followFrames();
      const lines = carried(answer.rawHeaders);
      let opening = 'HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n';
      for (let at = 0; at < lines.length; at += 2) opening += `${lines[at]}: ${lines[at + 1]}\r\n`;
      socket.setNoDelay(true);
      socket.setTimeout(0);
      far.setTimeout(0);
      socket.write(`${opening}\r\n`);
      let over = false;
      let stalled;
      /** L’autre côté est parti : la page l’apprend proprement si aucune trame n’est coupée. */
      const end = () => {
        if (over) return;
        over = true;
        clearTimeout(stalled);
        release();
        far.destroy();
        if (socket.destroyed) return;
        if (frames.clean()) socket.write(goodbye);
        socket.end();
        setTimeout(() => socket.destroy(), 2000).unref();
      };
      item.stop = end;
      // Ce qui attend ne part pas ; sinon la page l’apprend proprement, et revient voir ce qu’elle peut encore ouvrir.
      transport.waits = () => socket.writableLength > 0 || far.isPaused();
      transport.cut = () => { if (over || transport.waits()) { end(); socket.destroy(); } else end(); };
      const back = chunk => {
        if (over) return;
        // Un pod figé lit à son réveil ce que l’autre envoyait avant un retrait qu’il n’a pas appris.
        if (!pods.alive()) { end(); return socket.destroy(); }
        frames.pass(chunk);
        if (socket.write(chunk)) return;
        far.pause();
        // En pause, le départ de l’autre pod ne se voit pas : sans limite, cette liaison resterait prise.
        stalled ??= setTimeout(end, limits.stalled).unref();
      };
      socket.on('drain', () => { clearTimeout(stalled); stalled = undefined; if (!over) far.resume(); });
      far.on('data', back);
      far.on('end', end);
      far.on('error', end);
      far.on('close', end);
      socket.on('close', end);
      socket.on('error', end);
      if (first.length) back(first);
      if (head.length) far.write(head);
      socket.pipe(far);
    });
    outgoing.end();
    return promise;
  }

  // ——— Depuis un autre pod ———
  const callerOf = request => request.socket.canevifPod;
  function said(request) {
    try {
      const values = request.headersDistinct[mark];
      const value = values?.length === 1 && JSON.parse(values[0]);
      return value && typeof value === 'object' ? value : undefined;
    } catch { return undefined; }
  }
  /** Le tableau d’une demande se relit ici, en base s’il le faut : jamais d’après l’autre pod. Une base muette vaut « ailleurs » : l’autre cherche encore. */
  function placed(request) { try { return place(request, true); } catch (error) { complain('place', error); return undefined; } }
  /** La demande d’un tableau tenu ici, ou undefined. Sa provenance vient du pod qui l’a reçue ; aucune page ne peut la fixer. */
  function accept(request) {
    const { client, encrypted } = said(request) ?? {};
    const target = placed(request);
    if (!target || !callerOf(request) || client !== 'unknown' && !isIP(client ?? '') || leaving || closed || moves.has(target.board) || pods.lease(target.board) === undefined) return undefined;
    request[relayedFrom] = { client, encrypted: encrypted === true };
    return target;
  }
  const elsewhere = response => { response.writeHead(421, { [mark]: 'elsewhere', 'Content-Length': 0 }); response.end(); };
  function take(request, response) {
    // Aucun pod n’envoie de lecture avec un corps : ce qui suivrait serait pris pour une autre demande.
    if (Number(request.headers['content-length'] ?? 0) || request.headers['transfer-encoding']) return void request.socket.destroy();
    if (request.url === '/alive' && request.method === 'GET') {
      const { people, leaving: going } = said(request) ?? {};
      callers.set(callerOf(request), { at: performance.now(), people: Number.isSafeInteger(people) && people >= 0 ? people : 0, leaving: going === true });
      response.writeHead(204, { [mark]: `${first} ${pods.name}` });
      return response.end();
    }
    if (!accept(request)) return elsewhere(response);
    serve(request, response);
  }
  const server = https.createServer({
    ...channel, maxHeaderSize: 24 * 1024, handshakeTimeout: relayLimits.handshake, keepAliveTimeout: 30_000, headersTimeout: 10_000, requestTimeout: 0,
    pskCallback(socket, identity) {
      const [, id, name] = /^([a-f0-9]{16})\.([a-z0-9.-]{1,253})$/u.exec(identity) ?? [];
      const key = named.get(id);
      if (!key) return null;
      socket.canevifPod = name;
      return key;
    },
  }, take);
  server.maxConnections = limits.received;
  server.on('checkContinue', (request, response) => {
    if (request.method === 'GET' || request.method === 'HEAD') return void request.socket.destroy();
    if (!accept(request)) return elsewhere(response);
    response.writeContinue();
    serve(request, response);
  });
  server.on('tlsClientError', (error, socket) => { complain('refused', error); socket.destroy(); });
  server.on('upgrade', (request, socket, head) => {
    socket.on('error', () => socket.destroy());
    const target = accept(request);
    if (!target) return socket.end(`HTTP/1.1 421 Misdirected Request\r\n${mark}: elsewhere\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    socket.setNoDelay(true);
    lines.add(socket);
    const { board } = target;
    const from = received.get(board) ?? new Map();
    const caller = callerOf(request);
    received.set(board, from);
    from.set(caller, (from.get(caller) ?? 0) + 1);
    socket.once('close', () => {
      lines.delete(socket);
      const left = from.get(caller) - 1;
      if (left) from.set(caller, left); else from.delete(caller);
      if (!from.size && received.get(board) === from) received.delete(board);
    });
    upgrade(request, socket, head);
  });

  // ——— Céder ———
  const present = name => { const caller = callers.get(name); return caller && !caller.leaving && performance.now() - caller.at < 3 * limits.probe ? caller : undefined; };
  /** Le pod qui a déjà le plus de pages de ce tableau, sinon le moins chargé de ceux qui appellent. Personne : le tableau devient libre. */
  function heirOf(board) {
    const [most] = [...received.get(board) ?? []].filter(([name]) => present(name)).sort(([, a], [, b]) => b - a);
    if (most) return most[0];
    return [...callers.keys()].filter(present).sort((a, b) => callers.get(a).people - callers.get(b).people)[0];
  }
  /** Cède un tableau : ses écritures finissent, ses pages apprennent qu’il faut se reconnecter, puis l’autre pod le reçoit. */
  function move(board, heir = rooms.people(board) ? heirOf(board) : undefined, until = Infinity) {
    if (moves.has(board)) return moves.get(board);
    if (pods.lease(board) === undefined) return Promise.resolve(false);
    const work = (async () => {
      await rooms.release(board, until);
      for (const limit = Math.min(until, performance.now() + limits.drain); working.has(board) && performance.now() < limit;) await pause(20);
      return pods.cede(board, heir);
    })().catch(error => { report('cession', error); return false; }).finally(() => moves.delete(board));
    moves.set(board, work);
    return work;
  }
  /** Un pod nettement plus chargé qu’un autre lui cède un tableau à la fois, celui qui rapproche le plus leurs charges sans l’inverser. */
  function lighten() {
    for (const [name, { at }] of callers) if (performance.now() - at > 60_000) callers.delete(name);
    if (leaving || moves.size) return;
    const mine = rooms.people();
    const target = [...callers.keys()].filter(present).sort((a, b) => callers.get(a).people - callers.get(b).people)[0];
    const gap = target && mine - callers.get(target).people;
    if (!target || gap < Math.max(limits.gap, mine / 4)) return;
    const [best] = pods.boards().filter(rooms.movable).map(board => ({ board, size: rooms.people(board) })).filter(({ size }) => size && size <= gap / 2).sort((a, b) => b.size - a.size);
    if (best) void move(best.board, target);
  }
  const balance = setInterval(lighten, limits.balance).unref();

  return {
    /** À appeler une fois le port interne ouvert : deux pods qui arrivent ensemble se voient ainsi forcément. */
    agree,
    /** Ouvre le port interne. Une panne d’écoute arrête le démarrage. */
    listen: () => new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, address, () => { server.off('error', reject); server.on('error', error => report('listen', error)); resolve(); }); }),
    /** `answer()` : la réponse ordinaire, ici. Toute écriture y exige que le tableau soit à ce pod. */
    request({ board, shown, open, guest }, request, response, { person, right, allowed, answer }) {
      const guarded = () => pods.guard(board, answer);
      return find(board, {
        shown, person, open, allowed, guest, writes: request.method !== 'GET' && request.method !== 'HEAD', gone: () => response.destroyed, stranger: guarded,
        async here(leave) {
          const end = begin(board);
          try { return await guarded(); } finally { leave(); end(); }
        },
        there: (owner, who) => request[relayedFrom] ? Promise.reject(moving()) : forward(owner, who, board, request, response, guest !== undefined, right?.()),
      });
    },
    /** `here(leave)` : ouvre la liaison dans ce pod ; `stranger()` : la refuse comme si le tableau n’existait pas. */
    connect(board, request, socket, head, { person, right, allowed, here, stranger, guest }) {
      return find(board, {
        person, allowed, guest, opening: true, gone: () => socket.destroyed, stranger,
        here(leave) {
          if (!leaving) return here(leave);
          // Ce pod s’arrête : la page entre ailleurs, et le tableau peut-être repris à l’instant redevient libre.
          leave();
          begin(board)();
          throw moving();
        },
        there: owner => request[relayedFrom] ? Promise.reject(moving()) : tunnel(owner, board, request, socket, head, guest !== undefined, right?.()),
      });
    },
    /**
     * Ce que ce pod porte : `right`, au nom de qui, tel que `standing` l’attend (store.mjs), `{ guest }` pour une visite, ou undefined s’il ne se vérifie pas ; `waits()`, des
     * octets y attendent la page ; `cut()`, l’arrêter net. Le pod du tableau ne voit plus ces octets : c’est à celui-ci d’en répondre (pod-rights.mjs).
     */
    carried: () => [...loads],
    move,
    /** Une cession est en cours : plus aucune page ne doit entrer ici sur ce tableau. */
    leaves: board => moves.has(board),
    /** Avant l’arrêt : tous les tableaux passent à d’autres, et les pages que ce pod transporte repartent. */
    async handOver() {
      leaving = true;
      const until = performance.now() + limits.leave;
      const waiting = pods.boards();
      const moved = Promise.all(Array.from({ length: 8 }, async () => { while (waiting.length) await move(waiting.pop(), undefined, until); }));
      // Les pages transportées partent vite, sans attendre qu’un tableau tarde à finir.
      await Promise.race([moved, pause(1000, undefined, { ref: false })]);
      for (const peer of peers.values()) for (const item of [...peer.tunnels]) item.stop();
      // Un tableau que PostgreSQL tarde à céder se rend avec le bail de ce pod, à sa fermeture.
      await Promise.race([moved, pause(limits.leave + 2000, undefined, { ref: false })]);
    },
    state: () => ({ transported, received: lines.size }),
    async close() {
      closed = true;
      clearInterval(balance);
      for (const peer of peers.values()) drop(peer);
      agent.destroy();
      const done = new Promise(resolve => server.close(resolve));
      server.closeAllConnections();
      for (const socket of lines) socket.destroy();
      await done;
    },
  };
}
