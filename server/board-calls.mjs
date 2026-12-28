import { randomUUID } from 'node:crypto';
import { phrase } from './phrase.mjs';

const callLimit = 32;
/** Appels qu’une même personne tient ouverts : un seul compte ne prend pas toutes les places du service. */
const hostedLimit = 3;
const participantLimit = 4;
const recentAccountsLimit = 12;
const accountRetention = 10_000;
const groupControlBurst = 32;
const groupControlPerSecond = 8;
const screenTransitionMs = 3_500;
const groupCutoffDeadlineMs = 5_000;
const relayStopLeadMs = 3_500;
const leaseInterval = 5_000;
const controlLimit = 256;
const signalLimit = 64 * 1024;
const descriptionLimit = 48 * 1024;
const candidateLimit = 2_048;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const roles = new Set(['owner', 'editor', 'commenter', 'viewer']);
const controlTypes = new Set(['call-start', 'call-join', 'call-leave', 'call-screen', 'call-group-screen']);
const messages = {
  call_invalid_request: phrase('La commande d’appel est invalide.'),
  call_unavailable: phrase('Les appels sont indisponibles sur ce tableau.'),
  call_forbidden: phrase('L’accès au tableau est requis pour rejoindre l’appel.'),
  call_host_required: phrase('Un propriétaire ou un éditeur doit ouvrir l’appel.'),
  call_active: phrase('Un appel est déjà ouvert sur ce tableau.'),
  call_not_active: phrase('Cet appel est terminé ou indisponible.'),
  call_account_joined: phrase('Ce compte participe déjà à l’appel dans un autre onglet.'),
  call_full: phrase('L’appel a atteint le nombre maximum de participants.'),
  call_capacity: phrase('Le service a atteint sa capacité d’appels simultanés.'),
  call_host_limit: phrase('Vous tenez déjà trois appels ouverts. Terminez-en un pour en lancer un autre.'),
  call_rate_limited: phrase('Trop de demandes d’appel. Réessayez dans un instant.'),
  call_screen_invalid: phrase('La commande de partage d’écran est invalide.'),
  call_screen_unavailable: phrase('Rejoignez un appel actif pour partager votre écran.'),
  call_screen_busy: phrase('Un autre participant partage déjà son écran.'),
  call_screen_rate_limited: phrase('Patientez avant de modifier le partage d’écran.'),
  call_signal_invalid: phrase('Le message de signalisation est invalide.'),
  call_signal_unavailable: phrase('L’appel a changé. Rejoignez-le de nouveau.'),
  call_signal_peer_unavailable: phrase('Ce participant ne peut plus recevoir la signalisation.'),
  call_signal_rate_limited: phrase('Trop de messages de signalisation. Patientez avant de réessayer.'),
};

function exactKeys(value, keys) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function id(value) {
  return typeof value === 'string' && uuid.test(value);
}

function optionalToken(value, limit) {
  return value === null || (typeof value === 'string' && value.length <= limit && /^[\x21-\x7e]+$/u.test(value));
}

function signalValue(input) {
  if (exactKeys(input, ['type', 'callId', 'to', 'description'])) {
    const description = input.description;
    if (!exactKeys(description, ['type', 'sdp']) || !['offer', 'answer'].includes(description.type)) return null;
    const { type, sdp } = description;
    if (typeof sdp !== 'string' || Buffer.byteLength(sdp) > descriptionLimit || !/^v=0\r?\n/u.test(sdp)
      || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u.test(sdp)) return null;
    return { description: { type, sdp } };
  }
  if (!exactKeys(input, ['type', 'callId', 'to', 'candidate'])) return null;
  const value = input.candidate;
  if (!exactKeys(value, ['candidate', 'sdpMid', 'sdpMLineIndex', 'usernameFragment'])) return null;
  const { candidate, sdpMid, sdpMLineIndex, usernameFragment } = value;
  if (typeof candidate !== 'string' || candidate.length > candidateLimit || !/^candidate:[\x20-\x7e]+$/u.test(candidate)
    || !optionalToken(sdpMid, 64) || !optionalToken(usernameFragment, 256)
    || (sdpMLineIndex !== null && (!Number.isInteger(sdpMLineIndex) || sdpMLineIndex < 0 || sdpMLineIndex > 65535))
    || (sdpMid === null && sdpMLineIndex === null)) return null;
  return { candidate: { candidate, sdpMid, sdpMLineIndex, usernameFragment } };
}

function bucket(capacity, perSecond, time) {
  return { capacity, perSecond, time, available: capacity };
}

function useBucket(state, time, amount) {
  const elapsed = Math.max(0, time - state.time);
  state.available = Math.min(state.capacity, state.available + elapsed * state.perSecond / 1000);
  state.time = Math.max(state.time, time);
  if (state.available < amount) return false;
  state.available -= amount;
  return true;
}

const canHost = role => role === 'owner' || role === 'editor';

/** An injected groupRelay.open returns an immutable generation handle synchronously, or null if no RPC was started.
 * Its cutoff returns true only after definitive withdrawal of that exact handle.
 * onGroupAdmissionActive observes only a current, newly activated media admission. It must not await I/O.
 * onGroupAdmissionClosed invalidates local transports synchronously after an active admission has been fenced.
 */
export function createBoardCalls({ send, broadcast, eligible, issueTurnCredentials, turnDeadline, createGroupAdmissions, confirmGroupCutoff, groupRelay,
  groupScreens, onGroupAdmissionActive, onGroupAdmissionClosed, now = Date.now, stamp = () => Math.round(performance.now()) }) {
  if (groupRelay && (!createGroupAdmissions || [groupRelay.open, groupRelay.isOpen, groupRelay.cutoff].some(method => typeof method !== 'function'))) {
    throw new TypeError('Group relay needs an admission registry and a generation lifecycle.');
  }
  if (groupScreens && (!groupRelay || typeof groupScreens.establishedTransportFor !== 'function' || typeof groupScreens.setSources !== 'function')) {
    throw new TypeError('Group screen sharing needs the live signal and relay permission controls.');
  }
  const calls = new Map();
  const roomBoards = new WeakMap();
  const privateTransitions = new Map();
  const generationCutoffs = new Map();
  const controls = new WeakMap();
  const published = new WeakMap();
  const pendingStatus = new Set();
  let broadcasting = false;
  let closed = false;

  function roleOf(client) {
    if (client.closed) return null;
    if (groupRelay) {
      const expiry = Math.min(client.session.expiresAt, client.ssoLease?.validUntil ?? Infinity);
      if (!Number.isSafeInteger(expiry) || expiry <= now()) return null;
    }
    const role = eligible(client);
    return roles.has(role) ? role : null;
  }

  function callKey(room) {
    return createGroupAdmissions ? roomBoards.get(room) : room;
  }

  function bindBoard(client) {
    if (!createGroupAdmissions) return true;
    const boardId = roomBoards.get(client.room);
    if (typeof client.boardId !== 'string' || !client.boardId || (boardId && boardId !== client.boardId)) return false;
    roomBoards.set(client.room, client.boardId);
    const transition = privateTransitions.get(client.boardId);
    if (transition) transition.room = client.room;
    const cutoff = generationCutoffs.get(client.boardId);
    if (cutoff) cutoff.room = client.room;
    return true;
  }

  function groupBlocked(key) {
    return privateTransitions.has(key) || generationCutoffs.has(key);
  }

  function status(room) {
    const key = callKey(room);
    const call = calls.get(key);
    return { type: 'call-status', active: Boolean(call && !call.pendingRelay),
      available: !closed && !room.privateRoundActive && !groupBlocked(key) && !call?.pendingRelay
        && groupRelay?.available?.() !== false,
      ...(call?.pendingRelay && { pending: true }) };
  }

  function publishStatus(room) {
    pendingStatus.add(room);
    if (broadcasting) return;
    broadcasting = true;
    try {
      for (const nextRoom of pendingStatus) {
        pendingStatus.delete(nextRoom);
        const next = status(nextRoom);
        const previous = published.get(nextRoom);
        if (next.active === previous?.active && next.available === previous?.available && next.pending === previous?.pending) continue;
        published.set(nextRoom, next);
        broadcast(nextRoom, next);
      }
    } finally { broadcasting = false; }
  }

  function error(client, code, requestId) {
    send(client, { type: 'call-error', code, message: messages[code], ...(requestId && { requestId }) });
  }

  function current(call) {
    return calls.get(call.key) === call;
  }

  function requestCutoff(target) {
    // The test adapter confirms the exact target. A pending creation or a raw 404 cannot establish absence.
    return Promise.resolve().then(() => confirmGroupCutoff(target)).then(result => result === true, () => false);
  }

  function supervisedRoomCutoff(handle, cutoff, mediaWithdrawal) {
    const deadline = cutoff.stopDeadline;
    const canSupervise = typeof groupRelay.verifyStop === 'function';
    if (!canSupervise && !cutoff.forceStop && !mediaWithdrawal) return groupRelay.cutoff(handle);
    const reserveAt = deadline - relayStopLeadMs;
    const ready = Promise.withResolvers();
    let settled = false;
    let ordinaryFailed = false;
    let stopFailed = false;
    const deadlineTimer = setTimeout(() => finish(false), Math.max(0, deadline - performance.now()));
    const fallbackTimer = canSupervise ? setTimeout(stop, Math.max(0, reserveAt - performance.now())) : undefined;

    function finish(confirmed) {
      if (settled) return;
      settled = true;
      clearTimeout(deadlineTimer);
      clearTimeout(fallbackTimer);
      ready.resolve(confirmed === true && performance.now() < deadline);
    }

    function stop() {
      if (settled || cutoff.stopStarted) return;
      cutoff.stopStarted = true;
      void Promise.resolve().then(() => groupRelay.verifyStop(handle, deadline)).then(result => result === true, () => false).then(confirmed => {
        if (confirmed) finish(true);
        else {
          stopFailed = true;
          if (ordinaryFailed) finish(false);
        }
      });
    }

    if (canSupervise && (cutoff.forceStop || performance.now() >= reserveAt)) {
      ordinaryFailed = true;
      stop();
    } else {
      void Promise.resolve().then(() => groupRelay.cutoff(handle)).then(result => result === true, () => false).then(confirmed => {
        if (confirmed) {
          // Once the relay may be stopping, only its exact shutdown proof can release the generation.
          if (!cutoff.stopStarted && (!canSupervise || performance.now() < reserveAt)) finish(true);
          else if (!cutoff.stopStarted) stop();
        } else {
          ordinaryFailed = true;
          if (!canSupervise || stopFailed) finish(false);
          else stop();
        }
      });
    }
    return ready.promise;
  }

  function cutoffGeneration(call, cutoff, mediaWithdrawal) {
    if (!call.relayReservation) return requestCutoff({ boardId: call.key, generation: call.id });
    return call.relayReservation.then(handle => {
      cutoff.relayHandle = handle;
      return handle === null || supervisedRoomCutoff(handle, cutoff, mediaWithdrawal);
    });
  }

  function trackGenerationCutoff(cutoff, operation, reconciliation = false) {
    const attempt = { reconciliation, ready: null };
    const { boardId } = cutoff;
    cutoff.attempt = attempt;
    attempt.ready = operation.then(result => result === true, () => false).then(confirmed => {
      if (generationCutoffs.get(boardId) !== cutoff || cutoff.attempt !== attempt) return false;
      cutoff.attempt = null;
      if (confirmed) generationCutoffs.delete(boardId);
      // Only the current transition is subscribed to this record. An aborted or answered request is already settled.
      const transition = privateTransitions.get(boardId);
      if (transition?.cutoff === cutoff) settlePrivateTransition(transition, confirmed && !closed);
      if (confirmed) publishStatus(cutoff.room);
      return confirmed;
    });
    return attempt.ready;
  }

  function reconcileGroupCutoff(target) {
    const cutoff = generationCutoffs.get(target?.boardId);
    if (closed || !cutoff?.relayHandle || cutoff.generation !== target.generation) return Promise.resolve(false);
    if (cutoff.attempt) return cutoff.attempt.reconciliation ? cutoff.attempt.ready : Promise.resolve(false);
    const deadline = performance.now() + groupCutoffDeadlineMs;
    const expired = Promise.withResolvers();
    const timer = setTimeout(expired.resolve, groupCutoffDeadlineMs, false);
    const proof = Promise.resolve().then(() => cutoff.stopStarted
      ? groupRelay.verifyStop(cutoff.relayHandle, deadline) : groupRelay.reconcile(cutoff.relayHandle, deadline));
    const operation = Promise.race([proof, expired.promise])
      .then(confirmed => confirmed === true && performance.now() < deadline)
      .finally(() => clearTimeout(timer));
    return trackGenerationCutoff(cutoff, operation, true);
  }

  function end(call, forceStop = false) {
    if (!current(call)) return;
    clearTimeout(call.screen?.timer);
    if (call.admissions) {
      call.admissions.close();
      if (call.relayReservation || confirmGroupCutoff) {
        let stopDeadline = performance.now() + groupCutoffDeadlineMs;
        const screenTransition = call.screen && call.screen.phase !== 'sharing';
        const mediaWithdrawal = Boolean(screenTransition || call.withdrawals?.size);
        if (screenTransition) stopDeadline = Math.min(stopDeadline, call.screen.stopDeadline);
        for (const withdrawal of call.withdrawals?.values() ?? []) {
          clearTimeout(withdrawal.timer);
          stopDeadline = Math.min(stopDeadline, withdrawal.stopDeadline);
        }
        call.withdrawals?.clear();
        const cutoff = { boardId: call.key, generation: call.id, room: call.room, hostId: call.host?.accountId, relayHandle: null, attempt: null,
          stopDeadline, forceStop, stopStarted: false };
        generationCutoffs.set(call.key, cutoff);
        trackGenerationCutoff(cutoff, cutoffGeneration(call, cutoff, mediaWithdrawal));
      }
    }
    calls.delete(call.key);
    const peers = [...call.peers.values()];
    call.peers.clear();
    call.accounts?.clear();
    if (call.admissions && !call.pendingRelay) {
      for (const peer of peers) notifyAdmissionClosed(peer.admission);
    }
    for (const peer of peers) {
      if (call.pendingRelay) error(peer.client, 'call_unavailable');
      else send(peer.client, { type: 'call-ended', callId: call.id });
    }
    publishStatus(call.room);
  }

  function superviseParticipantWithdrawal(call, admission, withdrawal, screen) {
    const isCurrent = () => current(call) && call.withdrawals.get(admission) === withdrawal;
    const fallback = () => { if (isCurrent()) end(call, true); };
    const remaining = withdrawal.reserveAt - performance.now();
    if (!confirmGroupCutoff || remaining <= 0) return fallback();
    withdrawal.timer = setTimeout(fallback, remaining).unref();
    const target = Object.freeze({ boardId: call.key, generation: call.id, mediaIdentity: admission.mediaIdentity });
    void requestCutoff(target).then(confirmed => {
      if (!isCurrent()) return;
      if (!confirmed || performance.now() >= withdrawal.reserveAt || !call.admissions.confirmRemoval(admission)) return fallback();
      clearTimeout(withdrawal.timer);
      call.withdrawals.delete(admission);
      if (screen && call.screen === screen) finishScreenReservation(call, screen);
    });
  }

  function remove(call, peer) {
    if (!current(call) || call.peers.get(peer.accountId) !== peer) return;
    if (peer === call.host) return end(call);
    const decisionAt = performance.now();
    const { admission } = peer;
    const fenced = call.admissions?.fence(admission);
    const withdrawingScreen = call.screen?.peer === peer ? call.screen : null;
    let stopDeadline = decisionAt + groupCutoffDeadlineMs;
    if (withdrawingScreen) {
      if (withdrawingScreen.phase !== 'sharing') stopDeadline = Math.min(stopDeadline, withdrawingScreen.stopDeadline);
      clearTimeout(withdrawingScreen.timer);
      withdrawingScreen.phase = 'withdrawing';
      withdrawingScreen.stopDeadline = stopDeadline;
    }
    const withdrawal = fenced && call.withdrawals ? { stopDeadline, reserveAt: stopDeadline - relayStopLeadMs, timer: null } : null;
    if (withdrawal) call.withdrawals.set(admission, withdrawal);
    call.peers.delete(peer.accountId);
    if (!call.admissions) peer.rate.lastUsed = now();
    if (call.screenPeerId === peer.peerId) call.screenPeerId = null;
    if (fenced) {
      notifyAdmissionClosed(admission);
      if (current(call)) {
        if (withdrawal) superviseParticipantWithdrawal(call, admission, withdrawal, withdrawingScreen);
        else if (confirmGroupCutoff) {
          void requestCutoff({ boardId: call.key, generation: call.id, mediaIdentity: admission.mediaIdentity })
            .then(confirmed => { if (confirmed && current(call)) call.admissions.confirmRemoval(admission); });
        } else if (!call.relayReservation) call.admissions.confirmRemoval(admission);
      }
    }
    send(peer.client, { type: 'call-ended', callId: call.id });
    if (withdrawingScreen && (!fenced || !confirmGroupCutoff)) end(call);
  }

  function notifyAdmissionClosed(admission) {
    try { onGroupAdmissionClosed?.(admission); } catch {
      // The registry is already closed. Continue withdrawing the relay and any other admissions.
    }
  }

  function beginPrivateTransition(boardId) {
    if (closed || typeof boardId !== 'string' || !boardId || privateTransitions.has(boardId)) return null;
    const call = calls.get(boardId);
    const { promise, resolve } = Promise.withResolvers();
    const handle = Object.freeze({ boardId, ready: promise });
    const transition = { ready: false, committing: false, handle, resolve, cutoff: null,
      room: call?.room ?? generationCutoffs.get(boardId)?.room };
    privateTransitions.set(boardId, transition);
    if (call) end(call);
    const cutoff = generationCutoffs.get(boardId);
    if (cutoff?.stopStarted && !cutoff.attempt) void reconcileGroupCutoff(cutoff);
    if (cutoff?.attempt) transition.cutoff = cutoff;
    else if (cutoff) settlePrivateTransition(transition, false);
    else queueMicrotask(() => settlePrivateTransition(transition, !closed));
    return handle;
  }

  function settlePrivateTransition(transition, confirmed) {
    if (!transition.resolve) return;
    const resolve = transition.resolve;
    transition.resolve = null;
    transition.cutoff = null;
    transition.ready = confirmed;
    resolve(confirmed);
  }

  function finishPrivateTransition(handle, apply) {
    const transition = privateTransitions.get(handle?.boardId);
    if (!transition || transition.handle !== handle || transition.committing) return false;
    if (apply) {
      if (closed || !transition.ready) return false;
      transition.committing = true;
      try {
        // The caller revalidates the request and switches the private state synchronously.
        if (apply() !== true) return false;
      } finally { transition.committing = false; }
    }
    privateTransitions.delete(handle.boardId);
    settlePrivateTransition(transition, false);
    if (transition.room) publishStatus(transition.room);
    return true;
  }

  function keepHost(call) {
    if (!current(call)) return false;
    const { host } = call;
    const admitted = call.pendingRelay ? isReservedHost(call) : hasCurrentAdmission(call, host);
    if (closed || call.room.privateRoundActive || !canHost(roleOf(host.client)) || !admitted
      || (call.relayHandle && !call.pendingRelay && !relayIsOpen(call))) {
      end(call);
      return false;
    }
    return true;
  }

  function isReservedHost(call) {
    const { admission, accountId, client } = call.host;
    return admission.generation === call.id && admission.socket === client
      && admission.accountId === accountId && accountId === client.session.user.id && admission.sessionId === client.session.hash;
  }

  function relayIsOpen(call) {
    try { return groupRelay.isOpen(call.relayHandle) === true; } catch { return false; }
  }

  function pruneMembers(call) {
    let changed = false;
    for (const peer of call.peers.values()) {
      if (peer === call.host || roleOf(peer.client) && hasCurrentAdmission(call, peer)) continue;
      remove(call, peer);
      changed = true;
    }
    return changed;
  }

  function peerFor(call, client) {
    const peer = call?.peers.get(client.session.user.id);
    return peer?.client === client ? peer : null;
  }

  function hasCurrentAdmission(call, peer) {
    return !call.admissions || call.admissions.isActive({
      generation: call.id, accountId: peer.client.session.user.id, sessionId: peer.client.session.hash,
      socket: peer.client, mediaIdentity: peer.admission.mediaIdentity,
    });
  }

  function resolveGroupAdmission(scope) {
    if (closed || !scope) return null;
    const { roomName, mediaIdentity, accountId, sessionId } = scope;
    if (![roomName, mediaIdentity, accountId, sessionId].every(value => typeof value === 'string' && value)) return null;

    let call;
    for (const candidate of calls.values()) {
      if (candidate.pendingRelay || candidate.relayHandle?.roomName !== roomName) continue;
      if (call) return null;
      call = candidate;
    }
    if (!call || call.room.privateRoundActive || groupBlocked(call.key)) return null;
    const peer = call.peers.get(accountId);
    if (!peer || peer.admission.sessionId !== sessionId || peer.admission.mediaIdentity !== mediaIdentity
      || peer.client.room !== call.room || peer.client.boardId !== call.key) return null;

    const { host } = call;
    if (!canHost(roleOf(host.client)) || (host !== peer && !roleOf(peer.client))) return null;
    if (!current(call) || call.room.privateRoundActive || groupBlocked(call.key) || !relayIsOpen(call)
      || !hasCurrentAdmission(call, host) || !hasCurrentAdmission(call, peer)) return null;
    return peer.admission;
  }

  function notifyAdmissionActive(call, peer) {
    if (!onGroupAdmissionActive || !call.relayHandle) return;
    const { roomName } = call.relayHandle;
    const { admission } = peer;
    const { mediaIdentity, accountId, sessionId } = admission;
    if (resolveGroupAdmission({ roomName, mediaIdentity, accountId, sessionId }) !== admission) return;
    try { onGroupAdmissionActive(admission, roomName); } catch {
      // Ticket emission is owned by the caller. It cannot change which admission was activated.
    }
  }

  function turnParameters(call, peer, time, includeCurrent) {
    if (!issueTurnCredentials) return undefined;
    const session = peer.client.session;
    const validUntil = turnDeadline ? turnDeadline(peer.client)
      : Math.min(session.expiresAt, peer.client.ssoLease?.validUntil ?? Infinity);
    if (!Number.isSafeInteger(validUntil) || validUntil <= time) return undefined;
    const renew = !peer.turn || time >= peer.turn.renewAt || time >= peer.turn.expiresAt || peer.turn.expiresAt > validUntil;
    if (renew) {
      // Un seul nom par personne, quel que soit l’appel : les quotas du relais la suivent d’un tableau à l’autre.
      const participantScope = JSON.stringify([peer.accountId]);
      peer.turn = issueTurnCredentials(participantScope, time, validUntil);
    }
    return renew || includeCurrent ? peer.turn?.parameters : undefined;
  }

  function roster(call, only = null) {
    if (call.pendingRelay || !keepHost(call)) return;
    if (pruneMembers(call)) only = null;
    while (current(call)) {
      const participants = [...call.peers.values()];
      const peers = participants.map(peer => ({ peerId: peer.peerId, name: peer.client.session.user.name }));
      const leaseStamp = stamp();
      const time = now();
      const dropped = (only ? [only] : participants).find(peer => !send(peer.client, {
        type: call.admissions ? 'call-group-roster' : 'call-roster',
        callId: call.id, selfPeerId: peer.peerId, hostPeerId: call.host.peerId, peers, screenPeerId: call.screenPeerId, leaseStamp,
        ...(groupScreens && { screenSharingAvailable: true, screenReserved: Boolean(call.screen) }),
        ...(!call.admissions && issueTurnCredentials && { turn: turnParameters(call, peer, time, true) }),
      }));
      if (!dropped) return;
      remove(call, dropped);
      only = null;
    }
  }

  /** Débit du tableau. Une personne qui n’anime pas l’appel n’en prend qu’une part : ses commandes répétées n’arrêtent pas celles des autres. */
  function useControl(room, time, accountId) {
    let rate = controls.get(room);
    if (!rate) {
      rate = { ...(createGroupAdmissions ? bucket(groupControlBurst, groupControlPerSecond, time) : bucket(12, 4, time)), shares: new Map() };
      controls.set(room, rate);
    }
    if (accountId !== calls.get(callKey(room))?.host?.accountId) {
      for (const [account, share] of rate.shares) if (time - share.time >= accountRetention) rate.shares.delete(account);
      let share = rate.shares.get(accountId);
      if (!share) rate.shares.set(accountId, share = bucket(rate.capacity / 2, rate.perSecond / 4, time));
      if (!useBucket(share, time, 1)) return false;
    }
    return useBucket(rate, time, 1);
  }

  function addPeer(call, client, time) {
    const { id: accountId } = client.session.user;
    for (const [account, rate] of call.accounts) {
      if (!call.peers.has(account) && time - rate.lastUsed >= accountRetention) call.accounts.delete(account);
    }
    let rate = call.accounts.get(accountId);
    if (!rate) {
      if (call.accounts.size >= recentAccountsLimit) return null;
      rate = { lastUsed: time, messages: bucket(72, 24, time), bytes: bucket(384 * 1024, 128 * 1024, time) };
      call.accounts.set(accountId, rate);
    }
    rate.lastUsed = time;
    const peer = { client, accountId, peerId: randomUUID(), rate };
    call.peers.set(accountId, peer);
    return peer;
  }

  function addGroupPeer(call, client, time) {
    const accountId = client.session.user.id;
    const reserved = call.admissions.reserve({ accountId, sessionId: client.session.hash, socket: client });
    if (reserved.status !== 'reserved') return error(client, reserved.status);
    const { admission } = reserved;
    if (!useControl(call.room, time, accountId)) {
      call.admissions.fence(admission);
      call.admissions.confirmRemoval(admission);
      return error(client, 'call_rate_limited');
    }
    if (!call.pendingRelay && !call.admissions.activate(admission)) return error(client, 'call_unavailable');
    const peer = { client, accountId, peerId: admission.mediaIdentity, admission };
    call.peers.set(accountId, peer);
    if (!call.pendingRelay) notifyAdmissionActive(call, peer);
    return peer;
  }

  function reserveRelay(call) {
    const target = Object.freeze({ boardId: call.key, generation: call.id });
    if (!keepHost(call)) return null;
    const handle = groupRelay.open(target);
    if (handle === null) return null;
    if (typeof handle?.then === 'function') {
      void Promise.resolve(handle).catch(() => {});
      throw new TypeError('Group relay reservation must be synchronous.');
    }
    const ready = handle?.ready;
    if (typeof ready?.then === 'function') void Promise.resolve(ready).catch(() => {});
    if (!handle || !Object.isFrozen(handle) || handle.boardId !== target.boardId || handle.generation !== target.generation
      || typeof ready?.then !== 'function') {
      throw new TypeError('Invalid group relay reservation.');
    }
    call.relayHandle = handle;
    return handle;
  }

  function beginRelay(call) {
    // The local call and its withdrawal path exist before the adapter can start a resource or reenter the controller.
    call.relayReservation = Promise.resolve().then(() => reserveRelay(call));
    void call.relayReservation.then(async handle => {
      if (!current(call)) return;
      if (!handle || (await handle.ready)?.status !== 'open') return end(call);
      if (!keepHost(call)) return;
      if (groupBlocked(call.key) || !relayIsOpen(call) || !call.admissions.activate(call.host.admission)) return end(call);
      call.pendingRelay = false;
      call.nextLease = now() + leaseInterval;
      notifyAdmissionActive(call, call.host);
      roster(call);
      publishStatus(call.room);
    }).catch(() => end(call));
  }

  function open(client, starts) {
    const { room } = client;
    const key = callKey(room);
    const role = roleOf(client);
    if (!role) return error(client, 'call_forbidden');
    if (starts && !canHost(role)) return error(client, 'call_host_required');
    const time = now();
    let call = calls.get(key);
    if (call && !keepHost(call)) call = undefined;
    if (call) {
      const removed = pruneMembers(call);
      if (removed) roster(call);
      if (!current(call)) call = undefined;
    }
    if (call) {
      const existing = call.peers.get(client.session.user.id);
      if (call.pendingRelay) {
        if (starts && existing?.client === client && existing === call.host) return;
        return error(client, starts ? 'call_unavailable' : 'call_not_active');
      }
      if (existing?.client === client && (!starts || existing === call.host)) {
        if (!useControl(room, time, client.session.user.id)) return error(client, 'call_rate_limited');
        return roster(call, existing);
      }
      if (existing) return error(client, 'call_account_joined');
      if (starts) return error(client, 'call_active');
      if (call.admissions) {
        if (call.withdrawals?.size) return error(client, 'call_unavailable');
        if (addGroupPeer(call, client, time)) roster(call);
        return;
      }
      if (call.peers.size >= participantLimit) return error(client, 'call_full');
      if (!useControl(room, time, client.session.user.id) || !addPeer(call, client, time)) return error(client, 'call_rate_limited');
      return roster(call);
    }
    if (!starts) return error(client, 'call_not_active');
    if (calls.size + generationCutoffs.size >= callLimit) return error(client, 'call_capacity');
    // Un appel dont l’arrêt n’est pas confirmé par le relais tient encore sa place : il compte pour qui l’animait.
    const held = [...[...calls.values()].map(({ host }) => host?.accountId), ...[...generationCutoffs.values()].map(({ hostId }) => hostId)];
    if (held.filter(id => id === client.session.user.id).length >= hostedLimit) return error(client, 'call_host_limit');
    if (!createGroupAdmissions && !useControl(room, time, client.session.user.id)) return error(client, 'call_rate_limited');
    const callId = randomUUID();
    call = { id: callId, key, room, peers: new Map(), screenPeerId: null, nextLease: time + leaseInterval, host: null };
    if (createGroupAdmissions) {
      call.admissions = createGroupAdmissions(callId);
      call.pendingRelay = Boolean(groupRelay);
      if (groupRelay) call.withdrawals = new Map();
      call.host = addGroupPeer(call, client, time);
      if (!call.host) return;
    } else {
      call.accounts = new Map();
      call.messageBudget = bucket(216, 96, time);
      call.byteBudget = bucket(1024 * 1024, 512 * 1024, time);
      call.host = addPeer(call, client, time);
    }
    calls.set(key, call);
    if (call.pendingRelay) beginRelay(call);
    else roster(call);
    publishStatus(room);
  }

  function relay(call, peer, targetId, value, length) {
    const target = [...call.peers.values()].find(other => other.peerId === targetId && other !== peer);
    if (!target) return error(peer.client, 'call_signal_peer_unavailable');
    if (!roleOf(target.client)) {
      remove(call, target);
      roster(call);
      return error(peer.client, 'call_signal_peer_unavailable');
    }
    const time = now();
    peer.rate.lastUsed = time;
    if (!useBucket(peer.rate.messages, time, 1) || !useBucket(peer.rate.bytes, time, length)
      || !useBucket(call.messageBudget, time, 1) || !useBucket(call.byteBudget, time, length)) return error(peer.client, 'call_signal_rate_limited');
    if (send(target.client, { type: 'call-signal', callId: call.id, from: peer.peerId, ...value })) return;
    remove(call, target);
    roster(call);
    error(peer.client, 'call_signal_peer_unavailable');
  }

  function screen(call, peer, active) {
    if (!active && call.screenPeerId !== peer.peerId) return;
    if (active && !useControl(call.room, now(), peer.accountId)) return error(peer.client, 'call_screen_rate_limited');
    if (pruneMembers(call)) roster(call);
    if (!current(call) || peerFor(call, peer.client) !== peer) return;
    if (active && call.screenPeerId && call.screenPeerId !== peer.peerId) return error(peer.client, 'call_screen_busy');
    const next = active ? peer.peerId : null;
    if (next === call.screenPeerId) return roster(call, peer);
    call.screenPeerId = next;
    roster(call);
  }

  function boundScreenTransition(call, reservation) {
    clearTimeout(reservation.timer);
    const time = performance.now();
    const delay = typeof groupRelay.verifyStop === 'function' ? groupCutoffDeadlineMs - relayStopLeadMs : screenTransitionMs;
    reservation.deadline = time + delay;
    reservation.stopDeadline = time + groupCutoffDeadlineMs;
    reservation.timer = setTimeout(() => {
      if (current(call) && call.screen === reservation) end(call);
    }, delay).unref();
  }

  function finishScreenReservation(call, reservation) {
    clearTimeout(reservation.timer);
    call.screen = null;
    call.screenPeerId = null;
    roster(call);
  }

  function notifyScreen(call, reservation, active) {
    const { peer, requestId } = reservation;
    if (!send(peer.client, { type: 'call-group-screen-state', callId: call.id, requestId, active })) remove(call, peer);
  }

  async function changeScreenSources(call, reservation, sharing) {
    const { peer, transport } = reservation;
    const stillTransitioning = () => current(call) && call.screen === reservation && reservation.phase !== 'withdrawing';
    try {
      const target = Object.freeze({ relayHandle: call.relayHandle, admission: peer.admission });
      const confirmed = await groupScreens.setSources(target, sharing);
      if (!stillTransitioning() || !keepHost(call)) return;
      if (confirmed !== true || performance.now() >= reservation.deadline) return end(call);
      if (!roleOf(peer.client) || !hasCurrentAdmission(call, peer) || groupScreens.establishedTransportFor(peer.admission) !== transport) {
        remove(call, peer);
        return roster(call);
      }
      if (!sharing) {
        finishScreenReservation(call, reservation);
        if (current(call) && peerFor(call, peer.client) === peer) notifyScreen(call, reservation, false);
        return;
      }
      if (reservation.phase === 'stopping') return changeScreenSources(call, reservation, false);
      clearTimeout(reservation.timer);
      reservation.phase = 'sharing';
      call.screenPeerId = peer.peerId;
      notifyScreen(call, reservation, true);
      roster(call);
    } catch {
      if (stillTransitioning()) end(call);
    }
  }

  function groupScreen(call, peer, { active, requestId }) {
    if (!groupScreens) return error(peer.client, 'call_screen_unavailable', requestId);
    const reservation = call.screen;
    const matches = reservation?.peer === peer && reservation.requestId === requestId;
    if (!active) {
      if (!matches || (reservation.phase !== 'sharing' && reservation.phase !== 'starting')) return;
      const restoreNow = reservation.phase === 'sharing';
      reservation.phase = 'stopping';
      boundScreenTransition(call, reservation);
      if (restoreNow) {
        call.screenPeerId = null;
        roster(call);
        if (current(call) && call.screen === reservation && reservation.phase === 'stopping') void changeScreenSources(call, reservation, false);
      }
      return;
    }
    if (!useControl(call.room, now(), peer.accountId)) return error(peer.client, 'call_screen_rate_limited', requestId);
    if (reservation) {
      if (!matches) return error(peer.client, 'call_screen_busy', requestId);
      if (reservation.phase === 'sharing') notifyScreen(call, reservation, true);
      return;
    }
    const transport = groupScreens.establishedTransportFor(peer.admission);
    if (!transport) return error(peer.client, 'call_screen_unavailable', requestId);
    const requested = { peer, transport, requestId, phase: 'starting', deadline: 0, stopDeadline: 0, timer: undefined };
    call.screen = requested;
    boundScreenTransition(call, requested);
    void changeScreenSources(call, requested, true);
    roster(call);
  }

  function handle(client, input, byteLength) {
    const type = input?.type;
    if (!controlTypes.has(type) && type !== 'call-signal') return;
    const signal = type === 'call-signal';
    const groupSharing = type === 'call-group-screen';
    const requestId = groupSharing && id(input.requestId) ? input.requestId : undefined;
    const sharing = type === 'call-screen' || groupSharing;
    const opening = type === 'call-start' || type === 'call-join';
    const invalid = signal ? 'call_signal_invalid' : sharing ? 'call_screen_invalid' : 'call_invalid_request';
    const unavailable = signal ? 'call_signal_unavailable' : sharing ? 'call_screen_unavailable' : 'call_unavailable';
    if (client.closed) return;
    if (!Number.isSafeInteger(byteLength) || byteLength < 1 || byteLength > (signal ? signalLimit : controlLimit)) return error(client, invalid, requestId);
    if (signal && createGroupAdmissions) return error(client, unavailable);
    const keys = opening ? ['type'] : groupSharing ? ['type', 'callId', 'requestId', 'active'] : sharing ? ['type', 'callId', 'active'] : ['type', 'callId'];
    const value = signal ? signalValue(input) : null;
    if (signal ? !value || !id(input.to) : !exactKeys(input, keys) || (sharing && typeof input.active !== 'boolean')) return error(client, invalid, requestId);
    if (groupSharing && !requestId) return error(client, invalid);
    if (!opening && !id(input.callId)) return error(client, invalid, requestId);

    if (!bindBoard(client)) return error(client, unavailable, requestId);
    const key = callKey(client.room);
    const call = calls.get(key);
    if (closed || client.room.privateRoundActive || groupRelay?.available?.() === false) {
      if (call) end(call);
      return error(client, unavailable, requestId);
    }
    if (groupBlocked(key)) return error(client, unavailable, requestId);
    if (opening) return open(client, type === 'call-start');
    if (!call || call.id !== input.callId || !keepHost(call)) return error(client, signal || sharing ? unavailable : 'call_not_active', requestId);
    const peer = peerFor(call, client);
    if (!peer) return error(client, signal || sharing ? unavailable : 'call_not_active', requestId);
    if (type === 'call-leave' || !roleOf(client) || !hasCurrentAdmission(call, peer)) {
      remove(call, peer);
      roster(call);
      return;
    }
    if (sharing) {
      if (Boolean(call.admissions) !== groupSharing) return error(client, unavailable, requestId);
      return groupSharing ? groupScreen(call, peer, input) : screen(call, peer, input.active);
    }
    return relay(call, peer, input.to, value, byteLength);
  }

  return {
    attach(client) {
      if (!roleOf(client) || !bindBoard(client)) return;
      const message = status(client.room);
      if (!published.has(client.room)) published.set(client.room, message);
      send(client, message);
    },
    handle,
    detach(client) {
      const call = calls.get(callKey(client.room));
      const peer = peerFor(call, client);
      if (!peer) return;
      remove(call, peer);
      roster(call);
    },
    relayUnavailable() {
      if (!groupRelay) return;
      for (const call of calls.values()) end(call, true);
    },
    relayAvailable() {
      for (const cutoff of generationCutoffs.values()) {
        if (cutoff.stopStarted && !cutoff.attempt) void reconcileGroupCutoff(cutoff);
      }
    },
    pause(room) {
      const call = calls.get(callKey(room));
      if (call && room.privateRoundActive) end(call);
      publishStatus(room);
    },
    revalidate(client) {
      const call = calls.get(callKey(client.room));
      if (!call || !keepHost(call)) return;
      if (pruneMembers(call)) roster(call);
    },
    tick() {
      const time = now();
      for (const call of calls.values()) {
        if (call.pendingRelay) {
          keepHost(call);
          continue;
        }
        if (!call.room.privateRoundActive && time < call.nextLease) continue;
        if (!keepHost(call)) continue;
        let changed = pruneMembers(call);
        call.nextLease = time + leaseInterval;
        const leaseStamp = stamp();
        for (const peer of call.peers.values()) {
          const turn = call.admissions ? undefined : turnParameters(call, peer, time, false);
          if (send(peer.client, { type: 'call-lease', callId: call.id, leaseStamp, ...(turn && { turn }) })) continue;
          remove(call, peer);
          changed = true;
          if (!current(call)) break;
        }
        if (changed) roster(call);
      }
    },
    close() {
      if (closed) return;
      closed = true;
      for (const transition of privateTransitions.values()) settlePrivateTransition(transition, false);
      privateTransitions.clear();
      for (const call of calls.values()) end(call);
    },
    /** Un appel est en cours dans cette salle : il ne survit pas à un changement de pod (pod-relay.mjs). */
    holds: room => calls.has(callKey(room)),
    ...(createGroupAdmissions && {
      beginPrivateTransition,
      commitPrivateTransition(handle, revalidateAndCommit) {
        if (typeof revalidateAndCommit !== 'function') return false;
        return finishPrivateTransition(handle, revalidateAndCommit);
      },
      abortPrivateTransition: handle => finishPrivateTransition(handle),
    }),
    ...(typeof groupRelay?.reconcile === 'function' && { reconcileGroupCutoff }),
    ...(groupRelay && { resolveGroupAdmission }),
    ...(groupScreens && {
      allowNewScreenTransport(admission) {
        return calls.get(admission.socket.boardId)?.screen?.peer.admission !== admission;
      },
      screenTransportLost(admission, transport) {
        const call = calls.get(admission.socket.boardId);
        const reservation = call?.screen;
        if (reservation?.peer.admission !== admission || reservation.transport !== transport) return;
        remove(call, reservation.peer);
        roster(call);
      },
    }),
  };
}
