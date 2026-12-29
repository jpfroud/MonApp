import { watchPresence } from './live-health.mjs';
import { randomBytes } from 'node:crypto';
import { WebSocket, WebSocketServer } from 'ws';
import { databaseLinkLost } from './database.mjs';
import { requireCanonicalOrigin } from './public-ingress.mjs';
import { createStandstill } from './standstill.mjs';
import { invalid, RequestError } from './validation.mjs';
import { isVisitorCommentWatch } from './visitor-comment-live.mjs';
import { visitorSessionHash } from './visitor-links.mjs';
import { isAnimatorsMessage } from './visitor-animators.mjs';
import { isVisitorPresence } from './visitor-presence.mjs';

const linkIdPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;
const projectionTokenPattern = /^[a-f0-9]{64}$/u;
// Les lectures en direct laissent toujours de la place aux invités qui contribuent.
const maximumConnections = { contributing: 512, reading: 384 };
const maximumSessionConnections = 2;
const maximumBufferedBytes = 16 * 1024;
/** Une mise à jour étendue remplace une relecture de plusieurs mégaoctets : une salle active en remplit plus que le plafond ordinaire. */
const maximumWideBufferedBytes = 64 * 1024;
/** Le reste laisse passer les petits messages pendant qu’elle part. */
const maximumWideDeltaBytes = 56 * 1024;
const joinDeadlineMs = 5_000;
const coalesceIntervalMs = 35;
const reviewIntervalMs = 250;
/** Le temps qu’une page se relie après un changement de droit. */
const renewalMs = 15_000;
const keepaliveIntervalMs = 20_000;
const projectionDeadlineMs = 8_000;
/** Rien n’a bougé : la pile d’une visite se relit seulement à ce rythme, pour ce que le temps seul y périme ; `stir` prévient du reste. */
const calmIntervalMs = 5_000;
/** Au-delà, les autres visiteurs attendent que le serveur ait répondu à ce qui est arrivé entre-temps. */
const longestPassMs = 40;
/** Visites dont la suite se lit ensemble. */
const deltaBatch = 16;
/** Visites dont l’accès se relit à chaque reprise d’un passage. */
const resumedClients = 32;
/** Une salle où tout le monde écrit relancerait les passages sans fin : après chacun, le service reprend la main aussi longtemps, dans cette limite. */
const longestRestMs = reviewIntervalMs;
const joinedMessageLimit = 120;
const maximumProjectionBudget = 16 * 1024 * 1024;

const projectionToken = () => randomBytes(32).toString('hex');
const channelUnavailable = () => new RequestError(409, 'visitor_projection_channel_unavailable', 'Reconnectez le flux de ce tableau.');

export function visitorProjectionChannel(request) {
  const values = request.headersDistinct['x-canevif-visit-projection-channel'];
  if (!values) return null;
  if (values.length !== 1 || !projectionTokenPattern.test(values[0])) throw invalid('Canal de projection invalide.');
  return values[0];
}

function reject(socket, status, reason) {
  socket.end(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

function readMessage(raw, binary) {
  if (binary) return null;
  try {
    const message = JSON.parse(raw.toString());
    return message && typeof message === 'object' && !Array.isArray(message) ? message : null;
  } catch { return null; }
}

function readJoin(message) {
  return message?.type === 'join' && Object.keys(message).length === 2
    && typeof message.linkId === 'string' && linkIdPattern.test(message.linkId) ? message.linkId : null;
}

export function createVisitorLive({ origin, allowsHost, limit, readStates, projectionSnapshot, projectionDeltas,
  visitorComments, canWatchComments, presence, animators, audience, places = maximumConnections, alive }) {
  const living = () => !alive || alive();
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024, perMessageDeflate: false });
  const clients = new Set();
  const connectionCounts = new Map();
  const projectionChannels = new Map();
  /** Liaisons fermées ici pour un changement de droit : leur retour ne compte pas dans la limite de l’adresse. */
  const renewals = new Map();
  /** Tableaux arrivés d’un autre pod à l’instant : { until, back }, avec le nombre de pages déjà revenues de chaque visite. */
  const arrivals = new Map(); // Tableau → jusqu’à quand ses visites reviennent.
  const returned = new Map(); // Visite → retours déjà accordés dans la minute.
  const offersProjection = typeof projectionSnapshot === 'function' && typeof projectionDeltas === 'function';
  let closed = false;
  const standstill = createStandstill(joinedMessageLimit);
  const pulse = setInterval(standstill.beat, 100).unref();
  let timer;
  let immediate = false;
  /** Visiteurs que le passage en cours n’a pas encore servis : { clients, boards, delay }. `again` : il faudra repasser chez tous. */
  let rest;
  let again = false;
  /** Moment avant lequel le passage suivant ne part pas. */
  let restedAt = 0;
  /** Dernière relecture de l’accès de toutes les visites. */
  let reviewedAt = -Infinity;

  function schedule(soon = false, delay = reviewIntervalMs) {
    if (rest && soon) again = true;
    if (closed || !clients.size || (timer && (!soon || immediate))) return;
    clearTimeout(timer);
    immediate = soon;
    timer = setTimeout(refresh, soon ? Math.max(coalesceIntervalMs, restedAt - performance.now()) : delay).unref();
  }

  function forget(client) {
    if (!clients.delete(client)) return;
    clearTimeout(client.joinTimer);
    client.leaveBoard?.();
    visitorComments?.forget(client);
    presence?.detach(client);
    animators?.detach(client);
    audience?.detach(client);
    if (client.projection) {
      projectionChannels.delete(client.projection.channel);
      client.projection = null;
    }
    const remaining = connectionCounts.get(client.sessionHash) - 1;
    if (remaining > 0) connectionCounts.set(client.sessionHash, remaining);
    else connectionCounts.delete(client.sessionHash);
    if (client.linkId) schedule(true);
  }

  function fits(socket, message, limit = maximumBufferedBytes) {
    const bytes = Buffer.byteLength(message);
    const frameHeader = bytes < 126 ? 2 : 4;
    return socket.bufferedAmount + bytes + (bytes < 65_536 ? frameHeader : 10) <= limit;
  }

  function send(client, message) {
    const { socket } = client;
    const limit = client.wide ? maximumWideBufferedBytes : maximumBufferedBytes;
    if (socket.readyState !== WebSocket.OPEN || !living() || !fits(socket, message, limit)) {
      socket.terminate();
      forget(client);
      return false;
    }
    socket.send(message);
    return true;
  }

  /**
   * Un curseur ou une liste de présents peut attendre : rien ne part tant que l’envoi précédent n’est pas fini. Un envoi groupé part
   * d’un seul tenant : sous TLS, son premier message attend encore quand le suivant se présente.
   */
  function offer(client, message) {
    const { socket } = client;
    if (socket.readyState !== WebSocket.OPEN || !living() || socket.bufferedAmount && !client.sending || !fits(socket, message)) return false;
    if (!client.sending) {
      client.sending = true;
      queueMicrotask(() => { client.sending = false; });
    }
    socket.send(message);
    return true;
  }

  /** Une page qui ne répond pas à la fermeture perd sa liaison après une seconde. */
  function leave({ socket }, code, reason, backlog = socket.bufferedAmount > 0) {
    // À plusieurs pods, la réponse d’un retrait n’attend pas ce qui reste en file : rien n’en part (pod-rights.mjs). Une page qui a elle-même
    // demandé la fin lirait encore la sienne pendant 30 s.
    if (alive && backlog) return socket.terminate();
    if (socket.readyState === WebSocket.OPEN) socket.close(code, reason);
    else if (alive) return;
    const deadline = setTimeout(() => socket.terminate(), 1_000).unref();
    socket.once('close', () => clearTimeout(deadline));
  }

  function end(client) {
    forget(client);
    const backlog = client.socket.bufferedAmount > 0;
    if (client.socket.readyState === WebSocket.OPEN && !(alive && backlog)) send(client, '{"type":"ended"}');
    leave(client, 1008, 'Visitor access ended', backlog);
  }

  /** Rien ne dit que le droit soit fini : lien muet, lecture en échec, débit dépassé. La page se relie, et l’admission en juge de nouveau. */
  function drop(client) {
    forget(client);
    leave(client, 1013, 'Try again later');
  }

  /** Le retour de cette page ne comptera pas dans la limite de son adresse : c’est le serveur qui l’a fermée. */
  function awaitReturn({ sessionHash }) {
    const time = Date.now();
    for (const [other, { until }] of renewals) if (until <= time) renewals.delete(other);
    renewals.set(sessionHash, { count: (renewals.get(sessionHash)?.count ?? 0) + 1, until: time + renewalMs });
  }

  /** Le droit du lien a changé : la page se relie aussitôt, avec la continuité et la présence qui vont avec le nouveau. */
  function renew(client) {
    forget(client);
    if (client.socket.readyState !== WebSocket.OPEN) return leave(client);
    awaitReturn(client);
    leave(client, 1012, 'Visitor access changed');
  }

  /**
   * Une salle entière se relie d’un coup, souvent d’une même adresse, quand son tableau change de pod : ces retours ne comptent pas. Trois changements par
   * minute au plus : rouvrir sans cesse un tableau inoccupé, qui « arrive » à chaque fois, ne contourne donc pas la limite.
   */
  function follows(sessionHash, boardId) {
    const time = Date.now();
    if (!(arrivals.get(boardId) > time)) return false;
    for (const [id, { until }] of returned) { if (until > time) break; returned.delete(id); }
    let back = returned.get(sessionHash);
    if (!back) returned.set(sessionHash, back = { count: 0, until: time + 60_000 });
    if (back.count >= 3 * maximumSessionConnections) return false;
    back.count++;
    return true;
  }

  function returns(sessionHash) {
    const renewal = renewals.get(sessionHash);
    if (!renewal || renewal.until <= Date.now()) return false;
    if (--renewal.count < 1) renewals.delete(sessionHash);
    return true;
  }

  function resetProjection(client, notify = false) {
    const projection = client.projection;
    projection.offeredBasis = null;
    projection.active = null;
    projection.outgoing = null;
    if (notify) send(client, '{"type":"projection-refresh"}');
  }

  function matchesBasis(projection, basis) {
    return basis?.boardId === projection.boardId && basis.scope === projection.scope
      && Number.isSafeInteger(basis.revision) && basis.revision >= 0
      && typeof basis.version === 'string' && projectionTokenPattern.test(basis.version)
      && typeof basis.metadataVersion === 'string' && basis.metadataVersion.length > 0
      && Number.isSafeInteger(basis.budget) && basis.budget >= 0 && basis.budget <= maximumProjectionBudget
      && typeof basis.writable === 'boolean';
  }

  function currentProjectionAccess(client) {
    const [state] = readStates([client]);
    return state && state.expiresAt > Date.now() && state.boardId === client.projection.boardId ? state : null;
  }

  function receiveProjection(client, message) {
    const projection = client.projection;
    if (!projection || !message) return end(client);
    const time = Date.now();

    const fields = Object.keys(message).length;
    if (message.type === 'projection-refresh' && fields === 1) {
      // The GET may already have replaced the base on the other transport.
      if (!projection.offeredBasis) resetProjection(client);
      return;
    }
    if (message.type === 'projection-base' && fields === 2
      && typeof message.basis === 'string' && projectionTokenPattern.test(message.basis)) {
      const offer = projection.offeredBasis;
      if (!offer || offer.token !== message.basis) return;
      if (offer.deadline <= time) return resetProjection(client, true);
      let state;
      try { state = currentProjectionAccess(client); }
      catch { return drop(client); }
      if (!state) return end(client);
      if (state.scope !== projection.scope) return renew(client);
      if (state.writable !== offer.basis.writable || state.revision < offer.basis.revision) return resetProjection(client, true);
      projection.offeredBasis = null;
      projection.active = { basis: offer.basis, caps: offer.caps };
      schedule(true);
      return;
    }
    if (message.type === 'projection-applied' && fields === 2
      && typeof message.ack === 'string' && projectionTokenPattern.test(message.ack)) {
      const outgoing = projection.outgoing;
      // A late ACK from a superseded basis cannot advance the new one.
      if (!outgoing) return;
      if (outgoing.ack !== message.ack || outgoing.deadline <= time) return resetProjection(client, true);
      projection.active.basis = outgoing.basis;
      projection.outgoing = null;
      schedule(true);
      return;
    }
    end(client);
  }

  function tooMany(client) {
    const time = Date.now();
    if (time - client.messageWindow >= 1_000) {
      client.messageWindow = time;
      client.messages = 0;
    }
    return ++client.messages > joinedMessageLimit && !standstill.forgives(client.standstill);
  }
  function receiveJoined(client, message, bytes) {
    if (tooMany(client)) return drop(client);
    // Un lien en lecture n’a que ces deux messages ; un contributeur suit par sa présence.
    if (client.watcher && isAnimatorsMessage(message)) {
      try { animators.receive(client, message); } catch { drop(client); }
      return;
    }
    if (presence && isVisitorPresence(message)) {
      try { presence.receive(client, message, bytes); } catch { drop(client); }
      return;
    }
    if (!visitorComments || !isVisitorCommentWatch(message)) return receiveProjection(client, message);

    function resolveTopic(anchor) {
      if (!clients.has(client) || client.socket.readyState !== WebSocket.OPEN || !client.commentIdentity) return null;
      const { boardId, scope } = client.commentIdentity;
      const topic = canWatchComments?.(client.sessionHash, client.linkId, scope, anchor);
      return topic?.boardId === boardId && topic.linkId === client.linkId ? topic : null;
    }
    try {
      visitorComments.receive(client, message, bytes, resolveTopic,
        (type, watchId) => send(client, JSON.stringify({ type, watchId })));
    } catch { drop(client); }
  }

  const held = new Map();
  const seenBy = state => JSON.stringify([state.revision, state.contribution, state.comments, state.writable, state.scope, state.expiresAt, state.settings]);
  /** Cette visite attend-elle une suite ? Rien n’est changé ici ; `flushProjection` en juge de nouveau. */
  function awaitsDelta({ projection }, state, now) {
    if (!projection?.active || projection.offeredBasis || projection.outgoing || held.has(state.boardId)
      || state.boardId !== projection.boardId || state.scope !== projection.scope || projection.active.basis.writable !== state.writable) return false;
    const { basis, calm } = projection.active;
    return !(calm?.basis === basis && calm.until > now && calm.seen === seenBy(state));
  }
  const askOf = ({ sessionHash, linkId, projection: { active } }) => ({ sessionHash, linkId, capabilities: active.caps, basis: active.basis });
  /** `ahead` : les suites déjà lues pendant ce passage, avec la base qu’elles prolongent ; `next()` : qui d’autre en attend une. */
  function deltaOf(client, ahead, next) {
    if (ahead.get(client)?.basis !== client.projection.active.basis) {
      let clients = [client, ...next()];
      let results;
      try { results = projectionDeltas(clients.map(askOf)); }
      catch (error) {
        if (clients.length === 1) throw error;
        // La lecture d’une autre visite a pu faire échouer l’ensemble : celle-ci se relit seule.
        results = projectionDeltas([askOf(client)]);
        clients = [client];
      }
      for (const [index, one] of clients.entries()) ahead.set(one, { basis: one.projection.active.basis, result: results[index] });
    }
    const { result } = ahead.get(client);
    ahead.delete(client);
    if (result?.error) throw result.error;
    return result;
  }

  function flushProjection(client, state, ahead, next) {
    const projection = client.projection;
    if (!projection) return null;
    if (state.boardId !== projection.boardId || state.scope !== projection.scope) {
      end(client);
      return null;
    }
    const now = Date.now();
    const waiting = projection.offeredBasis ?? projection.outgoing;
    if (waiting?.deadline <= now || (projection.active && projection.active.basis.writable !== state.writable)) {
      resetProjection(client, true);
      return null;
    }
    if (waiting) return waiting.deadline;
    if (!projection.active) return null;

    if (held.has(state.boardId)) return now + reviewIntervalMs;
    const { basis, caps } = projection.active;
    // Droit, révision et réglages déjà comparés à cette même base : rien de neuf à lire. L’accès, lui, vient d’être relu.
    const { calm } = projection.active;
    const seen = seenBy(state);
    if (calm?.basis === basis && calm.seen === seen && calm.until > now) return null;
    let result;
    try { result = deltaOf(client, ahead, next); }
    catch (error) {
      if ([401, 403, 404].includes(error?.status)) end(client);
      else resetProjection(client, true);
      return null;
    }
    if (result?.kind === 'ended' || Date.now() >= state.expiresAt) {
      end(client);
      return null;
    }
    if (result?.kind === 'unchanged') {
      if (state.settings !== undefined && state.revision === basis.revision) projection.active.calm = { basis, seen, until: now + calmIntervalMs };
      return null;
    }
    if (result?.kind !== 'delta' || !matchesBasis(projection, result.basis) || result.basis.revision <= basis.revision
      || result.basis.writable !== state.writable || !Array.isArray(result.projection?.objects) || !result.projection.history) {
      resetProjection(client, true);
      return null;
    }
    const { objects, history, freeTextHistory, freeTextStyleHistory, basicShapesHistory, shapeColorsHistory, connectorsHistory, connectorStylesHistory,
      noteRemovalHistory, penHistory, stickyTagsHistory, stickyStrokeHistory, stickyStrokeWidthHistory, stickyShapeHistory, editsHistory, wide, created, removed, textFormats, textHighlights, notes, editable, linkedTexts } = result.projection;
    const ack = projectionToken();
    const message = JSON.stringify({ type: 'projection-delta', fromRevision: basis.revision, revision: result.basis.revision,
      version: result.basis.version, objects, history, ...(caps.freeText && { freeTextHistory }),
      ...(caps.freeText && caps.freeTextStyle && { freeTextStyleHistory }),
      ...(caps.basicShapes && { basicShapesHistory }), ...(caps.basicShapes && caps.shapeColors && { shapeColorsHistory }),
      ...(caps.connectors && { connectorsHistory }), ...(caps.connectors && caps.connectorStyles && { connectorStylesHistory }),
      ...(caps.noteRemoval && { noteRemovalHistory }), ...(caps.pen && { penHistory }),
      ...(caps.stickyTagsHistory && { stickyTagsHistory }), ...(caps.stickyStrokeHistory && { stickyStrokeHistory }),
      ...(caps.stickyStrokeWidthHistory && { stickyStrokeWidthHistory }), ...(caps.stickyShapeHistory && { stickyShapeHistory }),
      ...(caps.edits && { editsHistory }), ...(wide && { wide, created, removed, textFormats, textHighlights, notes, editable, linkedTexts }), ack });
    const limit = wide ? maximumWideDeltaBytes : maximumBufferedBytes;
    // Un envoi étendu attend que le précédent soit parti ; le tableau entier ne serait pas plus rapide.
    if (wide && client.socket.bufferedAmount && !fits(client.socket, message, limit)) return now + reviewIntervalMs;
    if (!fits(client.socket, message, limit)) {
      resetProjection(client, true);
      return null;
    }
    if (wide) client.wide = true;
    if (!send(client, message)) return null;
    const deadline = now + projectionDeadlineMs;
    projection.outgoing = { ack, basis: result.basis, deadline };
    return deadline;
  }

  function refresh() {
    timer = undefined;
    immediate = false;
    const pass = rest;
    rest = undefined;
    const began = performance.now();
    if (!pass) again = false;
    const waiting = pass ? pass.clients.filter(client => clients.has(client)) : [];
    const later = waiting.splice(resumedClients);
    const joined = pass ? waiting : [...clients].filter(client => client.linkId);
    if (!joined.length) {
      if (again) { again = false; schedule(true); } else if (pass && clients.size) schedule(false, Math.max(1, pass.delay));
      return;
    }
    // Un long passage n’en retient aucune : l’accès de toutes, déjà servies ou non, se relit quatre fois par seconde.
    const full = !pass || began - reviewedAt >= reviewIntervalMs;
    const others = pass && full ? [...clients].filter(client => client.linkId && !joined.includes(client)) : [];
    if (full) reviewedAt = began;
    let states;
    try { states = readStates([...joined, ...others]); }
    catch {
      for (const client of new Set([...joined, ...later, ...others])) {
        awaitReturn(client);
        drop(client);
      }
      return;
    }

    const boards = pass?.boards ?? new Map();
    const admitted = [];
    const time = Date.now();
    for (const [index, client] of others.entries()) {
      const state = states[joined.length + index];
      if (!state || state.expiresAt <= time) end(client);
      else if (client.scope !== undefined && client.scope !== state.scope) renew(client);
    }
    let delay = pass?.delay ?? reviewIntervalMs;
    for (const [index, client] of joined.entries()) {
      const state = states[index];
      if (!state || state.expiresAt <= time) {
        end(client);
        continue;
      }
      if (client.socket.readyState !== WebSocket.OPEN || client.health.silentFor() >= 2 * keepaliveIntervalMs) {
        client.socket.terminate();
        forget(client);
        continue;
      }
      if (client.scope !== undefined && client.scope !== state.scope) {
        renew(client);
        continue;
      }
      if (time - client.lastPing >= keepaliveIntervalMs) {
        client.lastPing = time;
        client.health.beat();
      }
      let sessions = boards.get(state.boardId);
      if (!sessions) boards.set(state.boardId, sessions = new Set());
      sessions.add(client.sessionHash);
      admitted.push({ client, state });
      delay = Math.min(delay, state.expiresAt - time);
    }
    const ahead = new Map();
    /** La suite reprendra après ce qui attend, sur des droits relus. */
    const pause = clients => {
      const lasted = performance.now() - began;
      rest = { clients, boards, delay };
      if (timer) again = true; // Un départ, pendant ce passage, change le nombre de présents.
      clearTimeout(timer);
      immediate = true;
      timer = setTimeout(refresh, Math.min(lasted, longestPassMs)).unref();
    };
    for (const [index, { client, state }] of admitted.entries()) {
      // Une suite déjà lue part tout de suite : la relire coûterait plus que l’envoyer.
      if (index && !ahead.has(client) && performance.now() - began > longestPassMs) return pause([...admitted.slice(index).map(next => next.client), ...later]);
      const { revision, writable, scope, contribution } = state;
      const participants = boards.get(state.boardId).size;
      const previous = client.lastNotice;
      const ready = previous === undefined;
      if (ready) Object.assign(client, { scope, contribution });
      if (ready && visitorComments) client.commentIdentity = { boardId: state.boardId, scope };
      // Un lien en lecture ne montre ni ne voit personne : qui l’a ouvert ne l’a pas dit aux membres présents. Il ne reçoit que la séance.
      const sends = message => offer(client, message);
      if (ready && contribution) presence?.attach(client, { boardId: state.boardId, sessionHash: client.sessionHash,
        writes: () => Boolean(client.lastNotice?.writable), offer: sends, tell: message => send(client, JSON.stringify(message)) });
      else if (ready) {
        audience?.attach(client, { boardId: state.boardId, offer: sends });
        animators?.attach(client, { boardId: state.boardId, offer: sends, tell: message => send(client, JSON.stringify(message)) });
      }
      if (ready && offersProjection) {
        const channel = projectionToken();
        client.projection = { channel, boardId: state.boardId, scope, offeredBasis: null, active: null, outgoing: null };
        projectionChannels.set(channel, client);
      }
      const deadline = flushProjection(client, state, ahead, () => admitted.slice(index + 1)
        .filter(other => clients.has(other.client) && awaitsDelta(other.client, other.state, time)).slice(0, deltaBatch - 1).map(other => other.client));
      if (deadline !== null) delay = Math.min(delay, deadline - Date.now());
      if (!clients.has(client)) continue;
      const changed = !previous || previous.writable !== writable || previous.participants !== participants
        || (!client.projection?.active && previous.revision !== revision);
      if (changed) {
        client.lastNotice = { revision, writable, participants };
        const type = ready ? 'ready' : 'board-changed';
        send(client, JSON.stringify({ type, ...client.lastNotice, ...(ready && { scope }),
          ...(ready && client.projection && { projection: 1, projectionChannel: client.projection.channel }), ...(ready && client.presence && { presence: 1 }), ...(ready && client.watcher && { animators: 1 }) }));
      }
    }
    if (later.length) return pause(later);
    // Le repos vaut la dernière part : les précédentes ont déjà eu le leur.
    restedAt = performance.now() + Math.min(performance.now() - began, longestRestMs);
    if (again) { again = false; schedule(true); } else if (admitted.length || pass) schedule(false, Math.max(1, delay));
  }

  return {
    /**
     * `place`, à plusieurs pods : le tableau de cette visite, tenu ici. `current()` : il l’est toujours, et personne ne le cède ; `hold()` le garde
     * tant que la page est là, et rend de quoi le quitter.
     */
    async upgrade(request, socket, head, url, place) {
      socket.on('error', () => socket.destroy());
      if (closed || request.method !== 'GET' || url.search) return reject(socket, 404, 'Not Found');
      let sessionHash;
      try {
        requireCanonicalOrigin(request, origin);
        if (!allowsHost(request)) return reject(socket, 403, 'Forbidden');
        sessionHash = visitorSessionHash(request);
        if (!returns(sessionHash) && !(place && follows(sessionHash, place.board))) await limit(request);
      } catch (error) {
        if (error.code === databaseLinkLost) return reject(socket, 503, 'Service Unavailable');
        return error.status === 429 ? reject(socket, 429, 'Too Many Requests') : reject(socket, 403, 'Forbidden');
      }
      if (closed || socket.destroyed) return reject(socket, 503, 'Service Unavailable');
      if (!sessionHash) return reject(socket, 401, 'Unauthorized');
      const full = () => reject(socket, 429, 'Too Many Requests');
      if (wss.clients.size >= places.contributing || (connectionCounts.get(sessionHash) ?? 0) >= maximumSessionConnections) return full();
      const [admission] = readStates([{ sessionHash, linkId: null }]);
      if (!admission || admission.expiresAt <= Date.now()) return reject(socket, 401, 'Unauthorized');
      if (!admission.contribution && wss.clients.size >= places.reading) return full();
      // Le tableau a pu passer à un autre pod pendant l’attente : la page se relie, et y sera portée.
      if (place && (admission.boardId !== place.board || !place.current())) return reject(socket, 503, 'Service Unavailable');
      wss.handleUpgrade(request, socket, head, websocket => {
        const time = Date.now();
        const client = { sessionHash, boardId: admission.boardId, socket: websocket, lastPing: time, messages: 0, messageWindow: time, standstill: standstill.account(), leaveBoard: place?.hold() };
        clients.add(client);
        connectionCounts.set(sessionHash, (connectionCounts.get(sessionHash) ?? 0) + 1);
        client.joinTimer = setTimeout(() => drop(client), joinDeadlineMs).unref();
        websocket.once('close', () => forget(client));
        websocket.on('error', () => { websocket.terminate(); forget(client); });
        client.health = watchPresence(websocket);
        // Le serveur répond à chaque « ping » : ils comptent comme des messages.
        const control = () => { if (clients.has(client) && tooMany(client)) drop(client); };
        websocket.on('ping', control);
        websocket.on('pong', control);
        websocket.on('message', (raw, binary) => {
          if (!clients.has(client)) return;
          const message = readMessage(raw, binary);
          if (client.linkId) return receiveJoined(client, message, raw.length);
          const linkId = readJoin(message);
          if (!linkId) return end(client);
          clearTimeout(client.joinTimer);
          client.linkId = linkId;
          schedule(true);
        });
      });
    },
    snapshotForProjection(channel, sessionHash, linkId, caps) {
      const client = projectionChannels.get(channel);
      if (!client || !linkId || client.linkId !== linkId || client.sessionHash !== sessionHash
        || client.socket.readyState !== WebSocket.OPEN) throw channelUnavailable();

      let offered;
      try { offered = projectionSnapshot(sessionHash, linkId, caps); }
      catch (error) {
        if ([401, 403, 404].includes(error?.status)) end(client);
        throw error;
      }
      const { snapshot, basis } = offered;
      const projection = client.projection;
      if (!matchesBasis(projection, basis) || snapshot?.linkId !== linkId
        || (snapshot.role === 'contribute') !== client.contribution
        || snapshot.board?.id !== basis.boardId || snapshot.version !== basis.version || snapshot.revision !== basis.revision) {
        resetProjection(client, true);
        throw channelUnavailable();
      }

      resetProjection(client);
      const token = projectionToken();
      projection.offeredBasis = { token, caps, basis, deadline: Date.now() + projectionDeadlineMs };
      return { ...snapshot, projectionBasis: token };
    },
    invalidate() { schedule(true); },
    /** La pile de cette visite a changé sans que le tableau change. */
    stir(sessionHash) {
      for (const client of clients) if (client.sessionHash === sessionHash && client.projection?.active) client.projection.active.calm = undefined;
      schedule(true);
    },
    /** Relit aussitôt ce que valent ces visites, et ferme les autres avant de revenir (pod-rights.mjs). */
    review() {
      if (closed) return;
      clearTimeout(timer);
      rest = undefined; // Tous, pas seulement ceux qui attendaient.
      refresh();
    },
    /** Une révélation par parts : les visiteurs relisent le tableau une fois à la fin, et non à chaque part. Rend de quoi reprendre. */
    hold(boardId) {
      held.set(boardId, (held.get(boardId) ?? 0) + 1);
      return () => {
        if (held.get(boardId) > 1) held.set(boardId, held.get(boardId) - 1);
        else held.delete(boardId);
        schedule(true);
      };
    },
    /** Pages de visite ouvertes ici, d’un tableau ou de tous. */
    people: boardId => boardId === undefined ? clients.size : [...clients].filter(client => client.boardId === boardId).length,
    /** Ce tableau vient d’arriver ici : ses visites se relient bientôt. */
    boardArrived(boardId) {
      const time = Date.now();
      for (const [id, until] of arrivals) if (until <= time) arrivals.delete(id);
      arrivals.set(boardId, time + renewalMs);
    },
    /** Ce tableau passe à un autre pod : ses visites se relient, et rien de plus ne leur part d’ici. */
    moveBoard(boardId) {
      for (const client of [...clients]) {
        if (client.boardId !== boardId) continue;
        forget(client);
        leave(client, 1012, 'Board moved');
      }
    },
    restartConnections() {
      for (const client of [...clients]) {
        forget(client);
        leave(client, 1012, 'Service restart');
      }
    },
    close() {
      closed = true;
      clearInterval(pulse);
      clearTimeout(timer);
      for (const client of clients) forget(client);
      for (const socket of wss.clients) socket.terminate();
      wss.close();
    },
  };
}
