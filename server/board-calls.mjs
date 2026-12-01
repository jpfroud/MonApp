import { randomUUID } from 'node:crypto';

const callLimit = 32;
const participantLimit = 4;
const recentAccountsLimit = 12;
const accountRetention = 10_000;
const leaseInterval = 5_000;
const controlLimit = 256;
const signalLimit = 64 * 1024;
const descriptionLimit = 48 * 1024;
const candidateLimit = 2_048;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const roles = new Set(['owner', 'editor', 'commenter', 'viewer']);
const controlTypes = new Set(['call-start', 'call-join', 'call-leave', 'call-screen']);
const messages = {
  call_invalid_request: 'La commande d’appel est invalide.',
  call_unavailable: 'Les appels sont indisponibles sur ce tableau.',
  call_forbidden: 'L’accès au tableau est requis pour rejoindre l’appel.',
  call_host_required: 'Un propriétaire ou un éditeur doit ouvrir l’appel.',
  call_active: 'Un appel est déjà ouvert sur ce tableau.',
  call_not_active: 'Cet appel est terminé ou indisponible.',
  call_account_joined: 'Ce compte participe déjà à l’appel dans un autre onglet.',
  call_full: 'L’appel a atteint le nombre maximum de participants.',
  call_capacity: 'Le service a atteint sa capacité d’appels simultanés.',
  call_rate_limited: 'Trop de demandes d’appel. Réessayez dans un instant.',
  call_screen_invalid: 'La commande de partage d’écran est invalide.',
  call_screen_unavailable: 'Rejoignez un appel actif pour partager votre écran.',
  call_screen_busy: 'Un autre participant partage déjà son écran.',
  call_screen_rate_limited: 'Patientez avant de modifier le partage d’écran.',
  call_signal_invalid: 'Le message de signalisation est invalide.',
  call_signal_unavailable: 'L’appel a changé. Rejoignez-le de nouveau.',
  call_signal_peer_unavailable: 'Ce participant ne peut plus recevoir la signalisation.',
  call_signal_rate_limited: 'Trop de messages de signalisation. Patientez avant de réessayer.',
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

export function createBoardCalls({ send, broadcast, eligible, issueTurnCredentials, turnDeadline, now = Date.now, stamp = () => Math.round(performance.now()) }) {
  const calls = new Map();
  const controls = new WeakMap();
  const published = new WeakMap();
  const pendingStatus = new Set();
  let broadcasting = false;
  let closed = false;

  function roleOf(client) {
    if (client.closed) return null;
    const role = eligible(client);
    return roles.has(role) ? role : null;
  }

  function status(room) {
    return { type: 'call-status', active: calls.has(room), available: !closed && !room.privateRoundActive };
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
        if (next.active === previous?.active && next.available === previous?.available) continue;
        published.set(nextRoom, next);
        broadcast(nextRoom, next);
      }
    } finally { broadcasting = false; }
  }

  function error(client, code) {
    send(client, { type: 'call-error', code, message: messages[code] });
  }

  function current(call) {
    return calls.get(call.room) === call;
  }

  function end(call) {
    if (!current(call)) return;
    calls.delete(call.room);
    const peers = [...call.peers.values()];
    call.peers.clear();
    call.accounts.clear();
    for (const peer of peers) send(peer.client, { type: 'call-ended', callId: call.id });
    publishStatus(call.room);
  }

  function remove(call, peer) {
    if (!current(call) || call.peers.get(peer.accountId) !== peer) return;
    if (peer === call.host) return end(call);
    call.peers.delete(peer.accountId);
    peer.rate.lastUsed = now();
    if (call.screenPeerId === peer.peerId) call.screenPeerId = null;
    send(peer.client, { type: 'call-ended', callId: call.id });
  }

  function keepHost(call) {
    if (!current(call)) return false;
    if (closed || call.room.privateRoundActive || !canHost(roleOf(call.host.client))) {
      end(call);
      return false;
    }
    return true;
  }

  function pruneMembers(call) {
    let changed = false;
    for (const peer of call.peers.values()) {
      if (peer === call.host || roleOf(peer.client)) continue;
      remove(call, peer);
      changed = true;
    }
    return changed;
  }

  function peerFor(call, client) {
    const peer = call?.peers.get(client.session.user.id);
    return peer?.client === client ? peer : null;
  }

  function turnParameters(call, peer, time, includeCurrent) {
    if (!issueTurnCredentials) return undefined;
    const session = peer.client.session;
    const validUntil = turnDeadline ? turnDeadline(peer.client)
      : Math.min(session.expiresAt, peer.client.ssoLease?.validUntil ?? Infinity);
    if (!Number.isSafeInteger(validUntil) || validUntil <= time) return undefined;
    const renew = !peer.turn || time >= peer.turn.renewAt || time >= peer.turn.expiresAt || peer.turn.expiresAt > validUntil;
    if (renew) {
      const participantScope = JSON.stringify([call.id, peer.accountId, session.hash, peer.peerId]);
      peer.turn = issueTurnCredentials(participantScope, time, validUntil);
    }
    return renew || includeCurrent ? peer.turn?.parameters : undefined;
  }

  function roster(call, only = null) {
    if (!keepHost(call)) return;
    if (pruneMembers(call)) only = null;
    while (current(call)) {
      const participants = [...call.peers.values()];
      const peers = participants.map(peer => ({ peerId: peer.peerId, name: peer.client.session.user.name }));
      const leaseStamp = stamp();
      const time = now();
      const dropped = (only ? [only] : participants).find(peer => !send(peer.client, {
        type: 'call-roster', callId: call.id, selfPeerId: peer.peerId, hostPeerId: call.host.peerId, peers, screenPeerId: call.screenPeerId, leaseStamp,
        ...(issueTurnCredentials && { turn: turnParameters(call, peer, time, true) }),
      }));
      if (!dropped) return;
      remove(call, dropped);
      only = null;
    }
  }

  function useControl(room, time) {
    let rate = controls.get(room);
    if (!rate) {
      rate = bucket(12, 4, time);
      controls.set(room, rate);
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

  function open(client, starts) {
    const { room } = client;
    const role = roleOf(client);
    if (!role) return error(client, 'call_forbidden');
    if (starts && !canHost(role)) return error(client, 'call_host_required');
    const time = now();
    let call = calls.get(room);
    if (call && !keepHost(call)) call = undefined;
    if (call) {
      const removed = pruneMembers(call);
      if (removed) roster(call);
      if (!current(call)) call = undefined;
    }
    if (call) {
      const existing = call.peers.get(client.session.user.id);
      if (existing?.client === client && (!starts || existing === call.host)) {
        if (!useControl(room, time)) return error(client, 'call_rate_limited');
        return roster(call, existing);
      }
      if (existing) return error(client, 'call_account_joined');
      if (starts) return error(client, 'call_active');
      if (call.peers.size >= participantLimit) return error(client, 'call_full');
      if (!useControl(room, time) || !addPeer(call, client, time)) return error(client, 'call_rate_limited');
      return roster(call);
    }
    if (!starts) return error(client, 'call_not_active');
    if (calls.size >= callLimit) return error(client, 'call_capacity');
    if (!useControl(room, time)) return error(client, 'call_rate_limited');
    call = { id: randomUUID(), room, peers: new Map(), accounts: new Map(), screenPeerId: null, nextLease: time + leaseInterval,
      messageBudget: bucket(216, 96, time), byteBudget: bucket(1024 * 1024, 512 * 1024, time), host: null };
    call.host = addPeer(call, client, time);
    calls.set(room, call);
    roster(call);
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
    if (active && !useControl(call.room, now())) return error(peer.client, 'call_screen_rate_limited');
    if (pruneMembers(call)) roster(call);
    if (!current(call) || peerFor(call, peer.client) !== peer) return;
    if (active && call.screenPeerId && call.screenPeerId !== peer.peerId) return error(peer.client, 'call_screen_busy');
    const next = active ? peer.peerId : null;
    if (next === call.screenPeerId) return roster(call, peer);
    call.screenPeerId = next;
    roster(call);
  }

  function handle(client, input, byteLength) {
    const type = input?.type;
    if (!controlTypes.has(type) && type !== 'call-signal') return;
    const signal = type === 'call-signal';
    const sharing = type === 'call-screen';
    const opening = type === 'call-start' || type === 'call-join';
    const invalid = signal ? 'call_signal_invalid' : sharing ? 'call_screen_invalid' : 'call_invalid_request';
    const unavailable = signal ? 'call_signal_unavailable' : sharing ? 'call_screen_unavailable' : 'call_unavailable';
    if (client.closed) return;
    if (!Number.isSafeInteger(byteLength) || byteLength < 1 || byteLength > (signal ? signalLimit : controlLimit)) return error(client, invalid);
    const keys = opening ? ['type'] : sharing ? ['type', 'callId', 'active'] : ['type', 'callId'];
    const value = signal ? signalValue(input) : null;
    if (signal ? !value || !id(input.to) : !exactKeys(input, keys) || (sharing && typeof input.active !== 'boolean')) return error(client, invalid);
    if (!opening && !id(input.callId)) return error(client, invalid);

    const call = calls.get(client.room);
    if (closed || client.room.privateRoundActive) {
      if (call) end(call);
      return error(client, unavailable);
    }
    if (opening) return open(client, type === 'call-start');
    if (!call || call.id !== input.callId || !keepHost(call)) return error(client, signal || sharing ? unavailable : 'call_not_active');
    const peer = peerFor(call, client);
    if (!peer) return error(client, signal || sharing ? unavailable : 'call_not_active');
    if (type === 'call-leave' || !roleOf(client)) {
      remove(call, peer);
      roster(call);
      return;
    }
    if (sharing) return screen(call, peer, input.active);
    return relay(call, peer, input.to, value, byteLength);
  }

  return {
    attach(client) {
      if (!roleOf(client)) return;
      const message = status(client.room);
      if (!published.has(client.room)) published.set(client.room, message);
      send(client, message);
    },
    handle,
    detach(client) {
      const call = calls.get(client.room);
      const peer = peerFor(call, client);
      if (!peer) return;
      remove(call, peer);
      roster(call);
    },
    pause(room) {
      const call = calls.get(room);
      if (call && room.privateRoundActive) end(call);
      publishStatus(room);
    },
    revalidate(client) {
      const call = calls.get(client.room);
      if (!call || !keepHost(call)) return;
      if (pruneMembers(call)) roster(call);
    },
    tick() {
      const time = now();
      for (const call of calls.values()) {
        if (!call.room.privateRoundActive && time < call.nextLease) continue;
        if (!keepHost(call)) continue;
        let changed = pruneMembers(call);
        call.nextLease = time + leaseInterval;
        const leaseStamp = stamp();
        for (const peer of call.peers.values()) {
          const turn = turnParameters(call, peer, time, false);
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
      for (const call of calls.values()) end(call);
    },
  };
}
