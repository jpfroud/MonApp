import { randomUUID } from 'node:crypto';
import { returnDelay } from './live-workshops.mjs';
import { identifier, isRecord, RequestError } from './validation.mjs';

const fields = new Map([
  ['breakout-start', ['type', 'draftScope', 'rooms', 'assignments']],
  ['breakout-join', ['type', 'draftScope', 'id', 'frameId']],
  ['breakout-leave', ['type', 'draftScope', 'id']],
  ['breakout-assign', ['type', 'draftScope', 'id', 'userId', 'frameId']],
  ['breakout-stop', ['type', 'draftScope', 'id']],
]);
export const breakoutTypes = new Set(fields.keys());

const minimumRooms = 2;
const maximumRooms = 100;
const maximumAssignments = 300;
const maximumNameLength = 80;
const maximumBytes = 96 * 1024;
const maximumActionsPerSecond = 12;
const publicationDelay = 28;
const inactive = JSON.stringify({ type: 'breakout-state', session: null });
const canEdit = role => role === 'owner' || role === 'editor';

function breakoutError(status, code, message) {
  return new RequestError(status, `breakout_${code}`, message);
}

const malformed = () => breakoutError(400, 'invalid', 'La commande de sous-groupes est invalide.');
const closedSession = () => breakoutError(409, 'changed', 'Cet atelier en sous-groupes a changé ou est terminé.');
const unavailableFrame = () => breakoutError(409, 'frame_unavailable', 'Cette zone ne figure plus dans les sous-groupes.');
const unavailableEditor = () => breakoutError(409, 'editor_unavailable', 'Cette personne doit être connectée et pouvoir modifier le tableau.');

function exactKeys(input, keys) {
  return keys !== undefined && isRecord(input) && Object.keys(input).length === keys.length
    && keys.every(key => Object.hasOwn(input, key));
}

function id(value) {
  try { return identifier(value); }
  catch { throw malformed(); }
}

function roomName(value) {
  if (typeof value !== 'string' || value.length > maximumNameLength) throw malformed();
  const name = value.trim();
  if (!name || /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(name)) throw malformed();
  return name;
}

function affectedId(operation) {
  if (operation.kind === 'delete' || (operation.kind === 'update' && Object.hasOwn(operation.patch, 'frameParentId'))) return operation.objectId;
  if (operation.kind === 'create' && operation.object.type === 'frame') return operation.object.id;
  return undefined;
}

function scheduleTimeout(callback, delay) {
  const timer = setTimeout(callback, delay).unref();
  return () => clearTimeout(timer);
}

export function createBreakoutFrames({ send, flushOperations, editorRole, editorScope, canFacilitate, readDeck, isLiveRootFrame,
  keep = (_room, _kept, then) => then?.(), whenKept = (_room, then) => then() },
  { schedule = scheduleTimeout, graceMs = returnDelay } = {}) {
  const delivered = new WeakMap();
  const limits = new WeakMap();

  function sendIfChanged(client, payload) {
    if (client.closed || delivered.get(client) === payload) return;
    delivered.set(client, payload);
    if (send(client, payload) === false) delivered.delete(client);
  }

  function clearRecipient(client) {
    if (!delivered.has(client)) return;
    delivered.delete(client);
    if (!client.closed) send(client, inactive);
  }

  function cancelPublication(state) {
    const pending = state.pendingPublication;
    state.pendingPublication = undefined;
    pending?.cancel?.();
  }

  /** `commanded` : effacés d’abord, des groupes terminés ne reviennent pas après une panne. */
  function stop(room, commanded = false) {
    const state = room.breakoutSession;
    if (!state) return;
    room.breakoutSession = undefined;
    cancelPublication(state);
    state.waiting?.();
    const clear = () => { for (const client of room.clients) clearRecipient(client); };
    if (commanded) return keep(room, null, clear);
    keep(room, null);
    clear();
  }

  /** Les groupes, leurs noms et qui s’y trouve : jamais ce qui s’y écrit. */
  const keptState = ({ id, host, hostScope, rooms, assignments, lockNavigation }) => ({ hostId: host.id, id, scope: hostScope, lockNavigation,
    rooms: [...rooms.values()].map(({ frameId, name, generation }) => [frameId, name, generation]),
    assignments: [...assignments].map(([userId, { frameId, scope }]) => [userId, frameId, scope]) });

  /** Les groupes attendent que la page de l’animateur revienne d’elle-même ; au-delà, ils se terminent comme après un départ. */
  function awaitHost(room, state) {
    state.waiting?.();
    const timer = setTimeout(() => {
      state.waiting = undefined;
      if (room.breakoutSession === state && !hasHost(room, state)) stop(room);
    }, graceMs).unref();
    state.waiting = () => { clearTimeout(timer); state.waiting = undefined; };
  }

  // Relu à chaque fois, propriétaire compris : une personne qui perd son rôle perd aussi la conduite de la séance.
  function facilitates(client) {
    return canFacilitate(client.boardId, client.session.user.id);
  }

  function isHost(client, state) {
    return client.session.user.id === state.host.id && client.draftScope === state.hostScope && facilitates(client);
  }

  function publish(room, onlyClient) {
    const state = room.breakoutSession;
    if (!state) return;
    if (onlyClient) return whenKept(room, () => { if (room.breakoutSession === state) deliver(room, onlyClient); });
    cancelPublication(state);
    // S’enregistre, puis se montre : les changements arrivés pendant l’écriture partent avec elle.
    if (state.publishing) return keep(room, keptState(state));
    state.publishing = true;
    keep(room, keptState(state), () => {
      state.publishing = false;
      if (room.breakoutSession === state) deliver(room);
    });
  }

  function deliver(room, onlyClient) {
    const state = room.breakoutSession;
    const counts = new Map();
    for (const { frameId } of state.assignments.values()) counts.set(frameId, (counts.get(frameId) ?? 0) + 1);
    const rooms = [...state.rooms.values()].map(({ frameId, name }) => ({ frameId, name, count: counts.get(frameId) ?? 0 }));
    const common = { id: state.id, rooms, host: state.host, ...(state.lockNavigation && { lockNavigation: true }) };
    const projections = new Map();
    let ownerProjection;
    for (const client of onlyClient ? [onlyClient] : room.clients) {
      if (room.breakoutSession !== state) return;
      if (client.closed) continue;
      if (!canEdit(client.role)) { clearRecipient(client); continue; }
      const { id: userId } = client.session.user;
      const assignment = state.assignments.get(userId);
      const frameId = assignment && assignment.scope === client.draftScope ? assignment.frameId : null;
      if (isHost(client, state)) {
        ownerProjection ??= JSON.stringify({ type: 'breakout-state', session: {
          ...common, frameId, canControl: true,
          assignments: [...state.assignments].map(([id, value]) => ({ userId: id, frameId: value.frameId })),
        } });
        sendIfChanged(client, ownerProjection);
      } else {
        if (!projections.has(frameId)) {
          projections.set(frameId, JSON.stringify({ type: 'breakout-state', session: { ...common, frameId } }));
        }
        sendIfChanged(client, projections.get(frameId));
      }
    }
  }

  function queuePublication(room, state) {
    if (state.pendingPublication) return;
    const pending = {};
    state.pendingPublication = pending;
    pending.cancel = schedule(() => {
      if (room.breakoutSession !== state || state.pendingPublication !== pending) return;
      state.pendingPublication = undefined;
      if (room.privateRoundActive) stop(room);
      else publish(room);
    }, publicationDelay);
  }

  function useBudget(client, time) {
    let limit = limits.get(client);
    if (!limit || time < limit.start || time - limit.start >= 1_000) {
      limit = { start: time, used: 0 };
      limits.set(client, limit);
    }
    if (limit.used >= maximumActionsPerSecond) {
      throw breakoutError(429, 'rate_limited', 'Patientez avant de changer de sous-groupe.');
    }
    limit.used++;
  }

  function onlineScope(room, boardId, userId) {
    const scope = editorScope(boardId, userId);
    if (scope) {
      for (const tab of room.clientsByUser.get(userId) ?? []) {
        if (!tab.closed && canEdit(tab.role) && tab.draftScope === scope) return scope;
      }
    }
    throw unavailableEditor();
  }

  function start(client, input, scope) {
    const { room, boardId } = client;
    const { rooms: requested, assignments: proposed } = input;
    if (room.breakoutSession) throw breakoutError(409, 'active', 'Un atelier en sous-groupes est déjà ouvert.');
    if (room.sharedPresentation) throw breakoutError(409, 'presentation_active', 'Terminez la présentation en cours avant d’ouvrir les sous-groupes.');
    if (!Array.isArray(requested) || requested.length < minimumRooms || requested.length > maximumRooms
      || !Array.isArray(proposed) || proposed.length > maximumAssignments) throw malformed();
    const deck = new Map(readDeck(boardId).map(frame => [frame.id, frame.generation]));
    const rooms = new Map();
    for (const entry of requested) {
      if (!exactKeys(entry, ['frameId', 'name'])) throw malformed();
      const frameId = id(entry.frameId);
      const name = roomName(entry.name);
      if (rooms.has(frameId)) throw malformed();
      if (!deck.has(frameId)) throw unavailableFrame();
      rooms.set(frameId, { frameId, name, generation: deck.get(frameId) });
    }
    const assignments = new Map();
    for (const entry of proposed) {
      if (!exactKeys(entry, ['userId', 'frameId'])) throw malformed();
      const userId = id(entry.userId);
      const frameId = id(entry.frameId);
      if (assignments.has(userId)) throw malformed();
      if (!rooms.has(frameId)) throw unavailableFrame();
      assignments.set(userId, { frameId, scope: onlineScope(room, boardId, userId) });
    }
    const { user } = client.session;
    room.breakoutSession = {
      id: randomUUID(), boardId, host: { id: user.id, name: user.name }, hostScope: scope,
      rooms, assignments, lockNavigation: input.lockNavigation === true,
    };
    publish(room);
  }

  function assign(room, state, userId, frameId, scope) {
    const previous = state.assignments.get(userId);
    if (frameId === null) {
      if (state.assignments.delete(userId)) queuePublication(room, state);
      return;
    }
    if (!state.rooms.has(frameId)) throw unavailableFrame();
    if (previous?.frameId === frameId && previous.scope === scope) return;
    if (!previous && state.assignments.size >= maximumAssignments) {
      throw breakoutError(409, 'full', 'L’atelier a atteint sa capacité de participants.');
    }
    state.assignments.set(userId, { frameId, scope });
    queuePublication(room, state);
  }

  function hasHost(room, state) {
    for (const client of room.clientsByUser.get(state.host.id) ?? []) {
      if (!client.closed && isHost(client, state)) return true;
    }
    return false;
  }

  return {
    /** Ce qui se refuse sans rien attendre : la forme du message et le droit de l’envoyer. */
    admit(client, input, rawLength) {
      const type = input?.type;
      let expected = fields.get(type);
      if (type === 'breakout-start' && Object.hasOwn(input, 'lockNavigation')) {
        if (typeof input.lockNavigation !== 'boolean') throw malformed();
        expected = [...expected, 'lockNavigation'];
      }
      if (!Number.isSafeInteger(rawLength) || rawLength < 0 || rawLength > maximumBytes || !exactKeys(input, expected)) throw malformed();
      const scope = id(input.draftScope);
      const role = editorRole(client, scope);
      if (client.closed) return undefined;
      if (!canEdit(role)) throw breakoutError(403, 'editor_required', 'Vous devez pouvoir modifier le tableau pour participer.');
      const ownerCommand = type === 'breakout-start' || type === 'breakout-assign' || type === 'breakout-stop';
      if (ownerCommand && !facilitates(client)) {
        throw breakoutError(403, 'owner_required', 'Les personnes qui animent le tableau gèrent les sous-groupes.');
      }
      return { type, scope, role, ownerCommand };
    },
    handle(client, input, rawLength, time = Date.now()) {
      const admitted = this.admit(client, input, rawLength);
      if (!admitted) return;
      const { type, scope, role, ownerCommand } = admitted;
      const { room, boardId } = client;
      if (room.privateRoundActive) {
        stop(room);
        throw breakoutError(409, 'private', 'Les sous-groupes sont suspendus pendant la réflexion privée.');
      }
      if (type === 'breakout-start') {
        useBudget(client, time);
        flushOperations(room);
        if (!client.closed) start(client, input, scope);
        return;
      }
      const sessionId = id(input.id);
      const state = room.breakoutSession;
      if (!state || state.id !== sessionId) throw closedSession();
      const userId = client.session.user.id;
      const closesForOwner = type === 'breakout-stop' && role === 'owner';
      if (ownerCommand && !closesForOwner && (state.host.id !== userId || state.hostScope !== scope)) {
        throw breakoutError(403, 'owner_required', 'La personne qui a ouvert l’atelier gère ces sous-groupes.');
      }
      if (type === 'breakout-leave' && !state.assignments.has(userId)) return;
      if (type !== 'breakout-stop' && type !== 'breakout-leave') useBudget(client, time);
      flushOperations(room);
      if (client.closed) return;
      if (room.breakoutSession !== state) throw closedSession();
      if (type === 'breakout-stop') return stop(room, true);
      if (type === 'breakout-leave') return assign(room, state, userId, null);
      if (type === 'breakout-join') return assign(room, state, userId, id(input.frameId), scope);
      const target = id(input.userId);
      if (input.frameId === null) return assign(room, state, target, null);
      const frameId = id(input.frameId);
      if (!state.rooms.has(frameId)) throw unavailableFrame();
      return assign(room, state, target, frameId, onlineScope(room, boardId, target));
    },
    attach(client) {
      const { room } = client;
      const state = room.breakoutSession;
      if (!state) return;
      if (room.privateRoundActive) return stop(room);
      if (!canEdit(client.role)) return;
      const { id: userId } = client.session.user;
      if (state.waiting && isHost(client, state)) state.waiting();
      const assignment = state.assignments.get(userId);
      if (assignment && assignment.scope !== editorScope(state.boardId, userId)) {
        state.assignments.delete(userId);
        publish(room);
      } else publish(room, client);
    },
    /** `returns` : la connexion est tombée sans que la page l’ait voulu, elle se reconnecte. */
    detach(client, returns = false) {
      delivered.delete(client);
      const { room } = client;
      const state = room.breakoutSession;
      if (state?.host.id !== client.session.user.id || hasHost(room, state)) return;
      if (returns) awaitHost(room, state); else stop(room);
    },
    /** La personne qui anime a changé de nom. */
    renamed(room, userId, name) {
      const state = room.breakoutSession;
      if (state?.host.id !== userId || state.host.name === name) return;
      state.host = { ...state.host, name };
      deliver(room);
    },
    /** La salle se vide ou change de pod : ses délais s’arrêtent, ce qui est en base y reste. */
    abandon(room) {
      const state = room.breakoutSession;
      if (!state) return;
      room.breakoutSession = undefined;
      cancelPublication(state);
      state.waiting?.();
    },
    /** Reprend des sous-groupes enregistrés. Les zones et les droits se relisent ; ce qui ne tient plus est retiré. */
    resume(room, saved) {
      const { boardId } = room;
      const live = (saved.rooms ?? []).filter(([frameId, , generation]) => isLiveRootFrame(boardId, frameId, generation));
      if (room.privateRoundActive || room.sharedPresentation || !saved.hostName || live.length < minimumRooms
        || editorScope(boardId, saved.hostId) !== saved.scope || !canFacilitate(boardId, saved.hostId)) return keep(room, null);
      const rooms = new Map(live.map(([frameId, name, generation]) => [frameId, { frameId, name, generation }]));
      const assignments = new Map(saved.assignments.filter(([, frameId]) => rooms.has(frameId)).map(([userId, frameId, scope]) => [userId, { frameId, scope }]));
      const state = { id: saved.id, boardId, host: { id: saved.hostId, name: saved.hostName }, hostScope: saved.scope, rooms, assignments, lockNavigation: saved.lockNavigation === true };
      room.breakoutSession = state;
      awaitHost(room, state);
    },
    revalidate(room) {
      const state = room.breakoutSession;
      if (!state) return;
      if (room.privateRoundActive || (!state.waiting && !hasHost(room, state)) || editorScope(state.boardId, state.host.id) !== state.hostScope) return stop(room);
      for (const [userId, assignment] of state.assignments) {
        if (editorScope(state.boardId, userId) !== assignment.scope) state.assignments.delete(userId);
      }
      publish(room);
    },
    affects(room, operation) { return room.breakoutSession?.rooms.has(affectedId(operation)) ?? false; },
    sceneChanged(room, commits) {
      const state = room.breakoutSession;
      if (!state) return;
      const invalid = new Set();
      for (const { op } of commits) {
        const frameId = affectedId(op);
        const frame = state.rooms.get(frameId);
        if (frame && !invalid.has(frameId) && !isLiveRootFrame(state.boardId, frameId, frame.generation)) invalid.add(frameId);
      }
      if (!invalid.size) return;
      if (state.rooms.size - invalid.size < minimumRooms) return stop(room);
      for (const frameId of invalid) state.rooms.delete(frameId);
      for (const [userId, value] of state.assignments) if (invalid.has(value.frameId)) state.assignments.delete(userId);
      publish(room);
    },
    stop,
  };
}
