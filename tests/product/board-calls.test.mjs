import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createBoardCallAdmissions } from '../../server/board-call-admissions.mjs';
import { createBoardCallRelayLifecycle } from '../../server/board-call-relay-lifecycle.mjs';
import { createBoardCalls } from '../../server/board-calls.mjs';
import { callTurnCredentials } from '../../server/call-turn.mjs';

const last = (client, type) => client.received.findLast(message => message.type === type);
const count = (client, type) => client.received.filter(message => message.type === type).length;
const offer = { type: 'offer', sdp: 'v=0\r\ns=Fixture sans média\r\n' };
const candidate = { candidate: 'candidate:1 1 udp 1 fixture.invalid 9 typ host', sdpMid: '0', sdpMLineIndex: 0, usernameFragment: 'fixture' };

function fixture(issueTurnCredentials, { createGroupAdmissions, confirmGroupCutoff, groupRelay, groupScreens,
  onGroupAdmissionClosed, onGroupAdmissionActive } = {}) {
  let time = 1_000;
  const statuses = [];
  let duringBroadcast = null;
  const send = (client, message) => {
    if (client.closed || client.congested) return false;
    client.received.push(structuredClone(message));
    return true;
  };
  const api = createBoardCalls({
    send, eligible: client => client.access, issueTurnCredentials, createGroupAdmissions, confirmGroupCutoff, groupRelay,
    groupScreens, onGroupAdmissionClosed, onGroupAdmissionActive,
    now: () => time, stamp: () => time - 1_000,
    broadcast(room, message) {
      statuses.push({ room, message });
      duringBroadcast?.(room, message);
      for (const client of room.clients) send(client, message);
    },
  });
  const room = (boardId = randomUUID()) => ({ boardId, clients: new Set(), privateRoundActive: false });

  function client(room, account, access = 'viewer') {
    const peer = { room, access, role: access, closed: false, congested: false, received: [], session: { user: { id: account, name: `Compte ${account}` } } };
    if (createGroupAdmissions) {
      peer.boardId = room.boardId;
      peer.session.hash = randomUUID();
      peer.session.expiresAt = 60_000;
    }
    room.clients.add(peer);
    api.attach(peer);
    return peer;
  }
  function sendInput(peer, input, size = Buffer.byteLength(JSON.stringify(input))) {
    api.handle(peer, input, size);
  }
  return { api, room, client, sendInput, statuses, advance: milliseconds => { time += milliseconds; },
    onBroadcast: callback => { duringBroadcast = callback; } };
}

test('the privately injected group admits 25 distinct accounts with 25 arrivals at the same tick', async () => {
  const f = fixture(() => { throw new Error('The group mode must not issue direct TURN credentials.'); },
    { createGroupAdmissions: createBoardCallAdmissions });
  const room = f.room();
  const host = f.client(room, 'host', 'editor');
  const participants = Array.from({ length: 25 }, (_, index) => f.client(room, `reader-${index}`));
  const outsider = f.client(room, 'outsider', null);
  f.sendInput(participants[0], { type: 'call-start' });
  assert.equal(last(participants[0], 'call-error').code, 'call_host_required');
  f.sendInput(host, { type: 'call-start' });
  f.sendInput(outsider, { type: 'call-join' });
  assert.equal(last(outsider, 'call-error').code, 'call_forbidden');

  await Promise.all(participants.map(peer => Promise.resolve().then(() => f.sendInput(peer, { type: 'call-join' }))));
  const members = [host, ...participants.slice(0, 24)];
  const full = participants[24];
  const roster = last(host, 'call-group-roster');
  assert.equal(roster.leaseStamp, 0);
  assert.equal(roster.peers.length, 25);
  assert.equal(new Set(roster.peers.map(peer => peer.peerId)).size, 25);
  assert.equal(last(full, 'call-error').code, 'call_full');
  for (const peer of members) {
    const snapshot = last(peer, 'call-group-roster');
    assert.ok(snapshot.peers.some(member => member.peerId === snapshot.selfPeerId));
    assert.deepEqual(snapshot.peers, roster.peers);
    assert.deepEqual(Object.keys(snapshot).sort(),
      ['callId', 'hostPeerId', 'leaseStamp', 'peers', 'screenPeerId', 'selfPeerId', 'type'].sort());
    assert.equal(count(peer, 'call-roster'), 0);
  }
  assert.equal(count(full, 'call-group-roster'), 0);
  assert.equal(count(outsider, 'call-group-roster'), 0);

  const reader = participants[0];
  const secondTab = f.client(room, reader.session.user.id);
  secondTab.session.hash = reader.session.hash;
  f.sendInput(secondTab, { type: 'call-join' });
  assert.equal(last(secondTab, 'call-error').code, 'call_account_joined');
  assert.equal(count(secondTab, 'call-group-roster'), 0);
  const previous = last(reader, 'call-group-roster');
  f.sendInput(reader, { type: 'call-join' });
  assert.deepEqual(last(reader, 'call-group-roster'), previous);
  f.sendInput(reader, { type: 'call-signal', callId: roster.callId, to: roster.hostPeerId, description: offer });
  assert.equal(last(reader, 'call-error').code, 'call_signal_unavailable');
  assert.equal(count(host, 'call-signal'), 0);

  reader.access = null;
  f.api.revalidate(reader);
  assert.equal(last(reader, 'call-ended').callId, roster.callId);
  assert.equal(last(host, 'call-group-roster').peers.length, 24);
  f.sendInput(full, { type: 'call-join' });
  assert.equal(last(full, 'call-group-roster').peers.length, 25);
});

test('the injected group command bucket is bounded and a rate-limited join can retry after refill', () => {
  const f = fixture(undefined, { createGroupAdmissions: createBoardCallAdmissions });
  const room = f.room();
  const host = f.client(room, 'host', 'owner');
  const reader = f.client(room, 'reader');
  f.sendInput(host, { type: 'call-start' });
  for (let index = 0; index < 31; index++) f.sendInput(host, { type: 'call-join' });
  f.sendInput(reader, { type: 'call-join' });
  assert.equal(last(reader, 'call-error').code, 'call_rate_limited');
  assert.equal(count(reader, 'call-group-roster'), 0);
  f.advance(125);
  f.sendInput(reader, { type: 'call-join' });
  assert.equal(last(reader, 'call-group-roster').peers.length, 2);

  reader.session.hash = randomUUID();
  f.api.revalidate(reader);
  assert.equal(last(host, 'call-group-roster').peers.length, 1);
  room.privateRoundActive = true;
  f.api.pause(room);
  assert.equal(count(host, 'call-ended'), 1);
  f.sendInput(host, { type: 'call-start' });
  assert.equal(last(host, 'call-error').code, 'call_unavailable');
});

function simulatedCutoff() {
  const pending = [];
  const f = fixture(undefined, { createGroupAdmissions: createBoardCallAdmissions, confirmGroupCutoff(target) {
    const { promise, resolve, reject } = Promise.withResolvers();
    pending.push({ target, resolve, reject });
    return promise;
  } });
  return { ...f, pending };
}

const afterRelayCallbacks = () => new Promise(resolve => setImmediate(resolve));

function withRelay(operations, mapOpen = open => open, options = {}) {
  const instance = Object.freeze({ id: 'relay-fixture' });
  const lifecycle = createBoardCallRelayLifecycle({ deleteRoom: () => 'deleted', inspectRoom: () => 'absent', ...operations });
  const requests = [];
  const admissions = new Map();
  const groupRelay = {
    open: mapOpen(target => {
      const handle = lifecycle.open({ ...target, relayInstance: instance });
      requests.push({ target, handle });
      return handle;
    }),
    isOpen: lifecycle.isOpen,
    cutoff: lifecycle.cutoff,
    reconcile: lifecycle.reconcile,
    ...(operations.verifyRelayStopped && { verifyStop: lifecycle.verifyStop }),
  };
  function createGroupAdmissions(generation) {
    const registry = createBoardCallAdmissions(generation);
    return { ...registry, reserve(input) {
      const result = registry.reserve(input);
      if (result.admission) admissions.set(input.socket, result.admission);
      return result;
    } };
  }
  return { ...fixture(undefined, { createGroupAdmissions, groupRelay, ...options }), requests, admissions };
}

function scopeFor(fixture, client, requestIndex = 0) {
  const { mediaIdentity, accountId, sessionId } = fixture.admissions.get(client);
  return { roomName: fixture.requests[requestIndex].handle.roomName, mediaIdentity, accountId, sessionId };
}

function withdrawalClock(t) {
  const start = 10_000;
  let time = start;
  t.mock.method(performance, 'now', () => time);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  return { start, advance(milliseconds) { time += milliseconds; t.mock.timers.tick(milliseconds); },
    advanceBeforeTimers(milliseconds) { time += milliseconds; } };
}

async function participantWithdrawalFixture(t, relay, options) {
  const f = withRelay({ createRoom: () => true, ...relay }, undefined, options);
  t.after(() => f.api.close());
  const room = f.room();
  const host = f.client(room, 'host', 'editor');
  const guest = f.client(room, 'guest');
  const listener = f.client(room, 'listener');
  const candidate = f.client(room, 'candidate');
  f.sendInput(host, { type: 'call-start' });
  await afterRelayCallbacks();
  f.sendInput(guest, { type: 'call-join' });
  f.sendInput(listener, { type: 'call-join' });
  const { callId } = last(host, 'call-group-roster');
  return { ...f, room, host, guest, listener, candidate, callId };
}

test('individual media withdrawal gates new admissions until the exact participant is confirmed absent', async t => {
  const removed = Promise.withResolvers();
  const targets = [];
  const stops = [];
  const f = await participantWithdrawalFixture(t, { verifyRelayStopped(target) { stops.push(target); return false; } }, {
    confirmGroupCutoff(target) { targets.push(target); return removed.promise; },
  });
  const withdrawing = scopeFor(f, f.guest);
  const listener = scopeFor(f, f.listener);
  f.sendInput(f.guest, { type: 'call-leave', callId: f.callId });
  assert.equal(f.api.resolveGroupAdmission(withdrawing), null);
  f.sendInput(f.candidate, { type: 'call-join' });
  assert.equal(last(f.candidate, 'call-error')?.code, 'call_unavailable');
  assert.equal(f.api.resolveGroupAdmission(listener), f.admissions.get(f.listener));
  await afterRelayCallbacks();
  assert.deepEqual(targets, [{ boardId: f.room.boardId, generation: f.callId, mediaIdentity: withdrawing.mediaIdentity }]);

  removed.resolve(true);
  await afterRelayCallbacks();
  f.sendInput(f.guest, { type: 'call-join' });
  assert.notEqual(scopeFor(f, f.guest).mediaIdentity, withdrawing.mediaIdentity);
  assert.equal(f.api.resolveGroupAdmission(withdrawing), null);
  assert.equal(f.api.resolveGroupAdmission(listener), f.admissions.get(f.listener));
  assert.equal(stops.length, 0);
});

test('individual media withdrawal failure escalates the whole generation and requires the exact relay stop', async t => {
  const clock = withdrawalClock(t);
  const stopped = Promise.withResolvers();
  const stops = [];
  const f = await participantWithdrawalFixture(t, {
    verifyRelayStopped(target, deadline) { stops.push({ target, deadline }); return stopped.promise; },
  }, { confirmGroupCutoff() { return Promise.reject(new Error('Synthetic control failure')); } });
  const hostScope = scopeFor(f, f.host);
  const listenerScope = scopeFor(f, f.listener);
  f.guest.access = null;
  f.api.revalidate(f.guest);
  await afterRelayCallbacks();
  assert.deepEqual(stops, [{ target: { relayInstanceId: f.requests[0].handle.relayInstanceId, roomName: hostScope.roomName }, deadline: clock.start + 5_000 }]);
  assert.equal(last(f.host, 'call-ended')?.callId, f.callId);
  assert.equal(last(f.listener, 'call-ended')?.callId, f.callId);
  assert.equal(f.api.resolveGroupAdmission(hostScope), null);
  assert.equal(f.api.resolveGroupAdmission(listenerScope), null);
  f.sendInput(f.host, { type: 'call-start' });
  assert.equal(last(f.host, 'call-error')?.code, 'call_unavailable');
  const transition = f.api.beginPrivateTransition(f.room.boardId);
  assert.equal(f.api.commitPrivateTransition(transition, () => true), false);

  stopped.resolve(true);
  assert.equal(await transition.ready, true);
  assert.equal(f.api.commitPrivateTransition(transition, () => true), true);
});

for (const lateProof of [false, true]) test(lateProof
  ? 'individual media withdrawal at the reserve boundary ignores a late proof even before the timer runs'
  : 'individual media withdrawal still pending at the reserve boundary starts the supervisor', async t => {
  const clock = withdrawalClock(t);
  const removed = Promise.withResolvers();
  const stopped = Promise.withResolvers();
  const stops = [];
  const f = await participantWithdrawalFixture(t, {
    verifyRelayStopped(target, deadline) { stops.push({ target, deadline, time: performance.now() }); return stopped.promise; },
  }, { confirmGroupCutoff: () => removed.promise });
  const { roomName, relayInstanceId } = f.requests[0].handle;
  f.sendInput(f.guest, { type: 'call-leave', callId: f.callId });
  await afterRelayCallbacks();
  if (lateProof) {
    clock.advanceBeforeTimers(1_500);
    removed.resolve(true);
  } else {
    clock.advance(1_499);
    assert.deepEqual(stops, []);
    clock.advance(1);
  }
  await afterRelayCallbacks();
  assert.deepEqual(stops, [{ target: { roomName, relayInstanceId }, deadline: clock.start + 5_000, time: clock.start + 1_500 }]);
  const transition = f.api.beginPrivateTransition(f.room.boardId);
  assert.equal(f.api.commitPrivateTransition(transition, () => true), false);
  stopped.resolve(true);
  assert.equal(await transition.ready, true);
  assert.equal(f.api.abortPrivateTransition(transition), true);
});

test('individual media withdrawal, screen transition and private round preserve the oldest shutdown deadline', async t => {
  const clock = withdrawalClock(t);
  const deleteRoom = Promise.withResolvers();
  const stopped = Promise.withResolvers();
  const removals = [];
  const stops = [];
  const f = await groupScreenFixture({ confirmGroupCutoff(target) {
    const pending = Promise.withResolvers();
    removals.push({ target, ...pending });
    return pending.promise;
  }, relay: { deleteRoom: () => deleteRoom.promise,
    verifyRelayStopped(target, deadline) { stops.push({ target, deadline, time: performance.now() }); return stopped.promise; } } });
  t.after(() => f.api.close());
  const ordinaryGuest = f.client(f.room, 'ordinary');
  f.sendInput(ordinaryGuest, { type: 'call-join' });
  f.api.detach(ordinaryGuest);
  await afterRelayCallbacks();
  clock.advance(400);
  f.command(f.guest, randomUUID(), true);
  await afterRelayCallbacks();
  clock.advance(400);
  f.api.detach(f.guest);
  await afterRelayCallbacks();
  const transition = f.api.beginPrivateTransition(f.room.boardId);
  await afterRelayCallbacks();
  clock.advance(699);
  await afterRelayCallbacks();
  assert.deepEqual(stops, []);
  clock.advance(1);
  await afterRelayCallbacks();
  const { relayInstanceId, roomName } = f.requests[0].handle;
  assert.deepEqual(stops, [{ target: { relayInstanceId, roomName }, deadline: clock.start + 5_000, time: clock.start + 1_500 }]);

  f.updates[0].finish(true);
  for (const removal of removals) removal.resolve(true);
  deleteRoom.resolve('deleted');
  await afterRelayCallbacks();
  assert.equal(f.api.commitPrivateTransition(transition, () => true), false);
  clock.advance(3_500);
  assert.equal(await transition.ready, false);
  stopped.resolve(true);
  await afterRelayCallbacks();
  assert.equal(f.api.abortPrivateTransition(transition), true);
  f.sendInput(f.host, { type: 'call-start' });
  assert.equal(last(f.host, 'call-error')?.code, 'call_unavailable');
});

async function groupScreenFixture(options = {}) {
  const transports = new Map();
  const updates = [];
  const f = withRelay({ createRoom: () => true, ...options.relay }, undefined, {
    confirmGroupCutoff: options.confirmGroupCutoff,
    groupScreens: { establishedTransportFor: admission => transports.get(admission) ?? null,
      async setSources(target, sharing) {
        const result = Promise.withResolvers();
        updates.push({ target, sharing, finish: result.resolve });
        return result.promise;
      } },
  });
  const room = f.room();
  const host = f.client(room, 'host', 'editor');
  const guest = f.client(room, 'guest');
  f.sendInput(host, { type: 'call-start' });
  await afterRelayCallbacks();
  f.sendInput(guest, { type: 'call-join' });
  const attachMedia = peer => {
    const admission = f.admissions.get(peer);
    transports.set(admission, Object.freeze({}));
    return admission;
  };
  const hostAdmission = attachMedia(host);
  const guestAdmission = attachMedia(guest);
  const { callId } = last(host, 'call-group-roster');
  const command = (peer, requestId, active) => f.sendInput(peer, { type: 'call-group-screen', callId, requestId, active });
  return { ...f, room, host, guest, callId, hostAdmission, guestAdmission, attachMedia, command, transports, updates };
}

test('a group screen reservation survives cancellation until the exact grant has been restored', async t => {
  const f = await groupScreenFixture();
  t.after(() => f.api.close());
  const requestId = randomUUID();
  const competing = randomUUID();
  f.command(f.guest, requestId, true);
  await afterRelayCallbacks();
  assert.equal(f.api.allowNewScreenTransport(f.guestAdmission), false);
  assert.equal(f.api.allowNewScreenTransport(f.hostAdmission), true);
  assert.equal(f.updates.length, 1);
  assert.deepEqual(f.updates[0].target, { relayHandle: f.requests[0].handle, admission: f.guestAdmission });
  assert.equal(f.updates[0].sharing, true);
  assert.equal(last(f.host, 'call-group-roster').screenPeerId, null);
  f.command(f.host, competing, true);
  assert.equal(last(f.host, 'call-error').code, 'call_screen_busy');
  assert.equal(last(f.host, 'call-error').requestId, competing);
  f.command(f.guest, randomUUID(), false);
  f.command(f.guest, requestId, false);
  assert.equal(f.updates.length, 1);

  f.updates[0].finish(true);
  await afterRelayCallbacks();
  assert.deepEqual(f.updates.map(update => update.sharing), [true, false]);
  assert.equal(last(f.guest, 'call-group-screen-state')?.active, undefined);
  assert.equal(f.api.allowNewScreenTransport(f.guestAdmission), false);
  f.command(f.host, competing, true);
  assert.equal(last(f.host, 'call-error').code, 'call_screen_busy');

  f.updates[1].finish(true);
  await afterRelayCallbacks();
  assert.equal(f.api.allowNewScreenTransport(f.guestAdmission), true);
  f.command(f.host, competing, true);
  await afterRelayCallbacks();
  assert.equal(f.updates.length, 3);
  f.updates[2].finish(true);
  await afterRelayCallbacks();
  assert.deepEqual(last(f.host, 'call-group-screen-state'), { type: 'call-group-screen-state', callId: f.callId, requestId: competing, active: true });
  assert.equal(last(f.guest, 'call-group-screen-state')?.active, false);
  assert.equal(last(f.guest, 'call-group-roster').screenPeerId, f.hostAdmission.mediaIdentity);
});

test('only loss of the holder’s exact transport withdraws its screen and waits for cutoff', async t => {
  const cutoff = Promise.withResolvers();
  const withdrawals = [];
  const f = await groupScreenFixture({ confirmGroupCutoff(target) { withdrawals.push(target); return cutoff.promise; } });
  t.after(() => f.api.close());
  const share = randomUUID();
  const competing = randomUUID();
  f.command(f.guest, share, true);
  await afterRelayCallbacks();
  f.updates[0].finish(true);
  await afterRelayCallbacks();
  const exact = f.transports.get(f.guestAdmission);
  f.api.screenTransportLost(f.guestAdmission, Object.freeze({}));
  assert.equal(count(f.guest, 'call-ended'), 0);
  f.transports.delete(f.guestAdmission);
  f.api.screenTransportLost(f.guestAdmission, exact);
  await afterRelayCallbacks();
  assert.equal(last(f.guest, 'call-ended').callId, f.callId);
  assert.equal(last(f.host, 'call-group-roster').screenPeerId, null);
  assert.deepEqual(withdrawals, [{ boardId: f.room.boardId, generation: f.callId, mediaIdentity: f.guestAdmission.mediaIdentity }]);
  f.command(f.host, competing, true);
  assert.equal(last(f.host, 'call-error').code, 'call_screen_busy');

  cutoff.resolve(true);
  await afterRelayCallbacks();
  f.command(f.host, competing, true);
  await afterRelayCallbacks();
  assert.equal(f.updates.length, 2);
  assert.equal(f.updates[1].target.admission, f.hostAdmission);
  f.updates[1].finish(true);
});

test('an uncertain screen grant ends the call and a late grant cannot cross an atelier transition', async t => {
  const f = await groupScreenFixture();
  t.after(() => f.api.close());
  f.command(f.guest, randomUUID(), true);
  await afterRelayCallbacks();
  f.updates[0].finish(false);
  await afterRelayCallbacks();
  assert.equal(last(f.host, 'call-ended').callId, f.callId);
  assert.equal(count(f.guest, 'call-group-screen-state'), 0);

  const confirmation = Promise.withResolvers();
  const next = await groupScreenFixture({ relay: { deleteRoom: () => confirmation.promise } });
  t.after(() => next.api.close());
  next.command(next.host, randomUUID(), true);
  await afterRelayCallbacks();
  const transition = next.api.beginPrivateTransition(next.room.boardId);
  next.updates[0].finish(true);
  await afterRelayCallbacks();
  assert.equal(count(next.host, 'call-group-screen-state'), 0);
  assert.equal(last(next.host, 'call-ended').callId, next.callId);
  assert.equal(next.api.commitPrivateTransition(transition, () => true), false);
  confirmation.resolve('deleted');
  assert.equal(await transition.ready, true);
  assert.equal(next.api.commitPrivateTransition(transition, () => { next.room.privateRoundActive = true; return true; }), true);
});

test('screen permission remains unpublished if checking the current rights throws after the relay reply', async t => {
  const f = await groupScreenFixture();
  t.after(() => f.api.close());
  f.command(f.guest, randomUUID(), true);
  await afterRelayCallbacks();
  Object.defineProperty(f.guest, 'access', { get() { throw new Error('Synthetic rights read failure'); } });
  f.updates[0].finish(true);
  await afterRelayCallbacks();
  assert.equal(last(f.host, 'call-ended').callId, f.callId);
  assert.equal(count(f.guest, 'call-group-screen-state'), 0);
});

test('a failed room control during screen sharing waits for exact independent relay shutdown before a private round', async t => {
  const stop = Promise.withResolvers();
  const stops = [];
  const f = await groupScreenFixture({ relay: {
    deleteRoom: () => undefined,
    verifyRelayStopped(target, deadline) { stops.push({ target, deadline }); return stop.promise; },
  } });
  t.after(() => f.api.close());
  f.command(f.guest, randomUUID(), true);
  await afterRelayCallbacks();
  f.updates[0].finish(true);
  await afterRelayCallbacks();
  const startedAt = performance.now();
  const isolated = f.api.beginPrivateTransition(f.room.boardId);
  await afterRelayCallbacks();
  assert.equal(last(f.host, 'call-ended').callId, f.callId);
  assert.equal(stops.length, 1);
  const { relayInstanceId, roomName } = f.requests[0].handle;
  assert.deepEqual(stops[0].target, { relayInstanceId, roomName });
  assert(stops[0].deadline > startedAt && stops[0].deadline <= performance.now() + 5_000);
  assert.equal(f.api.commitPrivateTransition(isolated, () => true), false);
  f.sendInput(f.host, { type: 'call-start' });
  assert.equal(last(f.host, 'call-error').code, 'call_unavailable');

  stop.resolve(true);
  assert.equal(await isolated.ready, true);
  assert.equal(f.api.commitPrivateTransition(isolated, () => { f.room.privateRoundActive = true; return true; }), true);
  assert.equal(stops.length, 1);
});

test('a late room response cannot release the generation after independent shutdown was requested', { timeout: 7_000 }, async t => {
  const started = Promise.withResolvers();
  const normal = Promise.withResolvers();
  const stopped = Promise.withResolvers();
  const f = await groupScreenFixture({ relay: {
    deleteRoom: () => normal.promise,
    verifyRelayStopped(target, deadline) { started.resolve({ target, deadline }); return stopped.promise; },
  } });
  t.after(() => f.api.close());
  const claim = f.api.beginPrivateTransition(f.room.boardId);
  const shutdown = await started.promise;
  assert.equal(shutdown.target.roomName, f.requests[0].handle.roomName);
  assert(performance.now() < shutdown.deadline);
  normal.resolve('deleted');
  await afterRelayCallbacks();
  assert.equal(f.api.commitPrivateTransition(claim, () => true), false);
  stopped.resolve(true);
  assert.equal(await claim.ready, true);
  assert.equal(f.api.abortPrivateTransition(claim), true);
});

test('a relay reserves the board until a current host can open the generation and joiners retry', async () => {
  const created = Promise.withResolvers();
  const f = withRelay({ createRoom: () => created.promise });
  const room = f.room();
  const host = f.client(room, 'host', 'editor');
  const otherHost = f.client(room, 'other-editor', 'editor');
  const reader = f.client(room, 'reader');

  f.sendInput(reader, { type: 'call-start' });
  assert.equal(last(reader, 'call-error').code, 'call_host_required');
  assert.equal(f.requests.length, 0);
  f.sendInput(host, { type: 'call-start' });
  f.sendInput(host, { type: 'call-start' });
  f.sendInput(otherHost, { type: 'call-start' });
  f.sendInput(reader, { type: 'call-join' });
  assert.equal(last(otherHost, 'call-error').code, 'call_unavailable');
  assert.equal(last(reader, 'call-error').code, 'call_not_active');
  assert.deepEqual(last(host, 'call-status'), { type: 'call-status', active: false, available: false, pending: true });
  f.advance(10_000);
  f.api.tick();
  assert.equal(count(host, 'call-lease'), 0);
  assert.equal(count(host, 'call-group-roster'), 0);
  await afterRelayCallbacks();
  assert.equal(f.requests.length, 1);

  created.resolve(true);
  await afterRelayCallbacks();
  const { target, handle } = f.requests[0];
  assert.deepEqual(last(host, 'call-status'), { type: 'call-status', active: true, available: true });
  assert.equal(last(host, 'call-group-roster').callId, target.generation);
  assert.equal(count(reader, 'call-group-roster'), 0);
  f.sendInput(reader, { type: 'call-join' });
  assert.equal(last(reader, 'call-group-roster').peers.length, 2);
  const sent = JSON.stringify([host.received, reader.received]);
  assert.ok(!sent.includes(handle.roomName));
  assert.ok(!sent.includes('mediaIdentity'));
});

test('media resolution returns only the exact active admission, live rights and current deadlines', async () => {
  const created = Promise.withResolvers();
  const activated = [];
  const f = withRelay({ createRoom: () => created.promise }, undefined, {
    onGroupAdmissionActive(admission, roomName) {
      const { mediaIdentity, accountId, sessionId } = admission;
      activated.push({ admission, roomName,
        alreadyActive: f.api.resolveGroupAdmission({ roomName, mediaIdentity, accountId, sessionId }) === admission });
    },
  });
  const room = f.room();
  const host = f.client(room, 'host', 'editor');
  const member = f.client(room, 'member');
  const otherTab = f.client(room, 'member');
  f.sendInput(host, { type: 'call-start' });
  await afterRelayCallbacks();
  const hostScope = scopeFor(f, host);
  assert.equal(f.api.resolveGroupAdmission(hostScope), null);
  assert.equal(activated.length, 0);
  created.resolve(true);
  await afterRelayCallbacks();
  assert.equal(f.api.resolveGroupAdmission(hostScope), f.admissions.get(host));
  f.sendInput(host, { type: 'call-start' });

  f.sendInput(member, { type: 'call-join' });
  const memberScope = scopeFor(f, member);
  assert.equal(f.api.resolveGroupAdmission(memberScope), f.admissions.get(member));
  f.sendInput(member, { type: 'call-join' });
  assert.equal(activated.length, 2);
  assert.equal(activated[0].admission, f.admissions.get(host));
  assert.equal(activated[1].admission, f.admissions.get(member));
  assert.ok(activated.every(notice => notice.alreadyActive && notice.roomName === memberScope.roomName));
  const publicFrames = JSON.stringify([host.received, member.received]);
  assert.ok(!publicFrames.includes(memberScope.roomName));
  assert.equal(last(member, 'call-group-roster').selfPeerId, memberScope.mediaIdentity);
  assert.ok(last(host, 'call-group-roster').peers.some(peer => peer.peerId === memberScope.mediaIdentity));
  assert.ok(!JSON.stringify(otherTab.received).includes(memberScope.mediaIdentity));
  assert.ok(!JSON.stringify([host.received, member.received].flat().filter(message => message.type !== 'call-group-roster')).includes(memberScope.mediaIdentity));
  for (const change of [{ roomName: randomUUID() }, { mediaIdentity: hostScope.mediaIdentity }, { accountId: 'host' },
    { sessionId: otherTab.session.hash }]) {
    assert.equal(f.api.resolveGroupAdmission({ ...memberScope, ...change }), null);
  }
  member.access = null;
  assert.equal(f.api.resolveGroupAdmission(memberScope), null);
  member.access = 'viewer';
  host.access = 'viewer';
  assert.equal(f.api.resolveGroupAdmission(memberScope), null);
  host.access = 'editor';
  member.session.expiresAt = 3_000;
  member.ssoLease = { validUntil: 2_000 };
  f.advance(999);
  assert.equal(f.api.resolveGroupAdmission(memberScope), f.admissions.get(member));
  f.advance(1);
  assert.equal(f.api.resolveGroupAdmission(memberScope), null);
  member.ssoLease = undefined;
  assert.equal(f.api.resolveGroupAdmission(memberScope), f.admissions.get(member));
  f.advance(1_000);
  assert.equal(f.api.resolveGroupAdmission(memberScope), null);
  assert.equal(typeof fixture().api.resolveGroupAdmission, 'undefined');
});

test('a media withdrawal invalidates before relay control and a rejoin or rotation cannot reuse the old scope', async () => {
  const checks = [];
  const closures = [];
  const removal = Promise.withResolvers();
  const f = withRelay({ createRoom: () => true }, undefined, {
    confirmGroupCutoff(target) { checks.push(target); return removal.promise; },
    onGroupAdmissionClosed(admission) {
      const { mediaIdentity, accountId, sessionId } = admission;
      const roomName = f.requests[0].handle.roomName;
      closures.push({ admission, current: f.api.resolveGroupAdmission({ roomName, mediaIdentity, accountId, sessionId }), checks: checks.length });
    },
  });
  const room = f.room();
  const host = f.client(room, 'host', 'editor');
  const member = f.client(room, 'member');
  f.sendInput(host, { type: 'call-start' });
  await afterRelayCallbacks();
  f.sendInput(member, { type: 'call-join' });
  const first = scopeFor(f, member);
  const firstAdmission = f.api.resolveGroupAdmission(first);
  f.sendInput(member, { type: 'call-leave', callId: firstAdmission.generation });
  assert.deepEqual(closures, [{ admission: firstAdmission, current: null, checks: 0 }]);
  assert.equal(f.api.resolveGroupAdmission(first), null);
  f.sendInput(member, { type: 'call-join' });
  assert.equal(last(member, 'call-error').code, 'call_unavailable');
  removal.resolve(true);
  await afterRelayCallbacks();
  assert.equal(checks[0].mediaIdentity, first.mediaIdentity);

  f.sendInput(member, { type: 'call-join' });
  const second = scopeFor(f, member);
  const secondAdmission = f.api.resolveGroupAdmission(second);
  assert.notEqual(first.mediaIdentity, second.mediaIdentity);
  assert.equal(secondAdmission, f.admissions.get(member));
  assert.equal(f.api.resolveGroupAdmission(first), null);
  member.session.hash = randomUUID();
  assert.equal(f.api.resolveGroupAdmission(second), null);
  assert.equal(f.api.resolveGroupAdmission({ ...second, sessionId: member.session.hash }), null);
  f.api.revalidate(member);
  assert.equal(closures[1].admission, secondAdmission);
  assert.equal(closures[1].current, null);
});

test('starting the private workshop invalidates all active media scopes before the relay responds', async () => {
  const deleted = Promise.withResolvers();
  const recorded = [];
  const notices = [];
  const f = withRelay({ createRoom: () => true, deleteRoom(target) { recorded.push(target); return deleted.promise; } }, undefined, {
    onGroupAdmissionClosed(admission) {
      notices.push(admission);
      if (admission.accountId === 'host') throw new Error('Synthetic close notification failure');
    },
  });
  const room = f.room();
  const host = f.client(room, 'host', 'editor');
  const member = f.client(room, 'member');
  f.sendInput(host, { type: 'call-start' });
  await afterRelayCallbacks();
  f.sendInput(member, { type: 'call-join' });
  const transition = f.api.beginPrivateTransition(room.boardId);
  assert.deepEqual(notices, [f.admissions.get(host), f.admissions.get(member)]);
  assert.equal(f.api.resolveGroupAdmission(scopeFor(f, host)), null);
  assert.equal(f.api.resolveGroupAdmission(scopeFor(f, member)), null);
  assert.deepEqual(recorded, []);
  await afterRelayCallbacks();
  assert.equal(recorded.length, 1);
  deleted.resolve('deleted');
  assert.equal(await transition.ready, true);
  assert.equal(f.api.abortPrivateTransition(transition), true);
  f.api.close();
  assert.equal(notices.length, 2);
});

test('a lost host cannot activate a late creation or reopen a board before exact cutoff proof', async () => {
  for (const loseHost of [
    (f, host) => { host.closed = true; f.api.detach(host); },
    (_, host) => { host.access = 'viewer'; },
    (_, host) => { host.session.hash = randomUUID(); },
  ]) {
    const created = Promise.withResolvers();
    const deleting = Promise.withResolvers();
    const observed = Promise.withResolvers();
    let creates = 0;
    const f = withRelay({
      createRoom() { return ++creates === 1 ? created.promise : true; },
      deleteRoom(target) { observed.resolve(target); return deleting.promise; },
    });
    const room = f.room();
    const host = f.client(room, 'old-host', 'owner');
    const replacement = f.client(room, 'new-host', 'owner');
    f.sendInput(host, { type: 'call-start' });
    await afterRelayCallbacks();
    loseHost(f, host);
    created.resolve(true);
    const deletedTarget = await observed.promise;
    const first = f.requests[0];
    assert.deepEqual(deletedTarget, { relayInstanceId: first.handle.relayInstanceId, roomName: first.handle.roomName });
    assert.equal(count(host, 'call-group-roster'), 0);
    assert.equal(count(host, 'call-ended'), 0);
    f.sendInput(replacement, { type: 'call-start' });
    assert.equal(last(replacement, 'call-error').code, 'call_unavailable');
    assert.equal(creates, 1);

    deleting.resolve('deleted');
    await afterRelayCallbacks();
    f.sendInput(replacement, { type: 'call-start' });
    await afterRelayCallbacks();
    assert.equal(creates, 2);
    assert.equal(last(replacement, 'call-group-roster').callId, f.requests[1].target.generation);
    assert.notEqual(f.requests[1].target.generation, first.target.generation);
  }
});

test('a private transition taken inside relay reservation waits through creation and verified removal', async () => {
  const created = Promise.withResolvers();
  const inspection = Promise.withResolvers();
  const inspectionStarted = Promise.withResolvers();
  let transition;
  const f = withRelay({
    createRoom: () => created.promise,
    inspectRoom(target) { inspectionStarted.resolve(target); return inspection.promise; },
  }, open => target => {
    const handle = open(target);
    transition = f.api.beginPrivateTransition(target.boardId);
    return handle;
  });
  const room = f.room();
  const host = f.client(room, 'host', 'editor');
  f.sendInput(host, { type: 'call-start' });
  await afterRelayCallbacks();
  assert.ok(transition);
  assert.equal(f.api.commitPrivateTransition(transition, () => assert.fail('Coupure non confirmée')), false);
  const outcomes = [];
  transition.ready.then(ready => outcomes.push(ready));
  created.resolve(true);
  assert.equal((await inspectionStarted.promise).roomName, f.requests[0].handle.roomName);
  assert.deepEqual(outcomes, []);
  f.sendInput(host, { type: 'call-start' });
  assert.equal(last(host, 'call-error').code, 'call_unavailable');
  assert.equal(count(host, 'call-group-roster'), 0);
  inspection.resolve('absent');
  assert.equal(await transition.ready, true);
  assert.equal(f.api.commitPrivateTransition(transition, () => (room.privateRoundActive = true)), true);
  f.sendInput(host, { type: 'call-start' });
  assert.equal(last(host, 'call-error').code, 'call_unavailable');
  assert.equal(f.requests.length, 1);
});

test('only an explicit null reservation permits retry without cutoff proof', async () => {
  for (const [fail, recover] of [
    [() => null, true],
    [() => { throw new Error('Résultat de réservation inconnu'); }, false],
    [() => Promise.reject(new Error('Réservation asynchrone hors contrat')), false],
    [() => ({ boardId: 'wrong-board', ready: Promise.reject(new Error('Handle invalide')) }), false],
  ]) {
    let attempts = 0;
    const f = withRelay({ createRoom: () => true }, open => target => ++attempts === 1 ? fail() : open(target));
    const room = f.room();
    const host = f.client(room, 'host', 'editor');
    f.sendInput(host, { type: 'call-start' });
    await afterRelayCallbacks();
    assert.equal(count(host, 'call-group-roster'), 0);
    const transition = f.api.beginPrivateTransition(room.boardId);
    assert.equal(await transition.ready, recover);
    assert.equal(f.api.abortPrivateTransition(transition), true);
    f.sendInput(host, { type: 'call-start' });
    await afterRelayCallbacks();
    assert.equal(attempts, recover ? 2 : 1);
    assert.equal(count(host, 'call-group-roster'), recover ? 1 : 0);
  }
});

test('ambiguous relay creation keeps the generation closed after the private transition is abandoned', async () => {
  const created = Promise.withResolvers();
  const control = [];
  const f = withRelay({
    createRoom: () => created.promise,
    deleteRoom(target) { control.push(target); return 'not_found'; },
  });
  const room = f.room();
  const host = f.client(room, 'host', 'editor');
  f.sendInput(host, { type: 'call-start' });
  await afterRelayCallbacks();
  const transition = f.api.beginPrivateTransition(room.boardId);
  created.reject(new Error('Synthetic CreateRoom timeout'));
  assert.equal(await transition.ready, false);
  assert.equal(f.api.commitPrivateTransition(transition, () => assert.fail('Coupure indéterminée')), false);
  assert.equal(f.api.abortPrivateTransition(transition), true);
  f.sendInput(host, { type: 'call-start' });
  assert.equal(last(host, 'call-error').code, 'call_unavailable');
  assert.equal(f.requests.length, 1);
  assert.deepEqual(control, []);
});

test('a reservation readiness rejection is handled when withdrawal starts inside the adapter', async () => {
  const ready = Promise.withResolvers();
  let transition;
  const withdrawals = [];
  const groupRelay = {
    open(target) {
      transition = f.api.beginPrivateTransition(target.boardId);
      return Object.freeze({ ...target, ready: ready.promise });
    },
    isOpen: () => false,
    cutoff(handle) { withdrawals.push(handle); return false; },
  };
  const f = fixture(undefined, { createGroupAdmissions: createBoardCallAdmissions, groupRelay });
  const room = f.room();
  const host = f.client(room, 'host', 'editor');
  f.sendInput(host, { type: 'call-start' });
  await afterRelayCallbacks();
  ready.reject(new Error('Synthetic rejected reservation readiness'));
  await afterRelayCallbacks();
  assert.equal(await transition.ready, false);
  assert.equal(withdrawals.length, 1);
  assert.equal(withdrawals[0].ready, ready.promise);
  assert.equal(count(host, 'call-group-roster'), 0);
});

test('a private transition fences the entire board through confirmation and the commit recheck', async () => {
  const f = simulatedCutoff();
  const room = f.room();
  const host = f.client(room, 'host', 'owner');
  const reader = f.client(room, 'reader');
  f.sendInput(host, { type: 'call-start' });
  f.sendInput(reader, { type: 'call-join' });
  const generation = last(host, 'call-group-roster').callId;
  const transition = f.api.beginPrivateTransition(room.boardId);
  assert.ok(transition);
  assert.equal(last(reader, 'call-ended').callId, generation);
  assert.equal(f.api.beginPrivateTransition(room.boardId), null);
  assert.equal(f.api.abortPrivateTransition({ ...transition }), false);
  assert.equal(f.api.commitPrivateTransition(transition, () => assert.fail('Coupure non confirmée')), false);

  const reopenedRoom = f.room(room.boardId);
  const otherHost = f.client(reopenedRoom, 'other-owner', 'owner');
  assert.equal(last(otherHost, 'call-status').available, false);
  f.sendInput(otherHost, { type: 'call-start' });
  f.sendInput(reader, { type: 'call-join' });
  assert.equal(last(otherHost, 'call-error').code, 'call_unavailable');
  assert.equal(last(reader, 'call-error').code, 'call_unavailable');
  const independentHost = f.client(f.room(), 'independent-owner', 'owner');
  f.sendInput(independentHost, { type: 'call-start' });
  assert.ok(last(independentHost, 'call-group-roster'));

  await Promise.resolve();
  const [cutoff] = f.pending;
  assert.deepEqual(cutoff.target, { boardId: room.boardId, generation });
  cutoff.resolve(true);
  assert.equal(await transition.ready, true);
  host.access = 'viewer';
  assert.equal(f.api.commitPrivateTransition(transition, () => host.access === 'owner'), false);
  f.sendInput(otherHost, { type: 'call-start' });
  assert.equal(last(otherHost, 'call-error').code, 'call_unavailable');

  host.access = 'owner';
  assert.equal(f.api.commitPrivateTransition(transition, () => {
    assert.equal(f.api.abortPrivateTransition(transition), false);
    f.sendInput(otherHost, { type: 'call-start' });
    assert.equal(last(otherHost, 'call-error').code, 'call_unavailable');
    room.privateRoundActive = reopenedRoom.privateRoundActive = true;
    return true;
  }), true);
  f.sendInput(otherHost, { type: 'call-start' });
  assert.equal(last(otherHost, 'call-error').code, 'call_unavailable');
});

test('a late generation confirmation cannot release a newer private transition', async () => {
  const f = simulatedCutoff();
  const room = f.room();
  const host = f.client(room, 'host', 'owner');
  f.sendInput(host, { type: 'call-start' });
  const generation = last(host, 'call-group-roster').callId;
  const first = f.api.beginPrivateTransition(room.boardId);
  assert.equal(f.api.abortPrivateTransition(first), true);
  f.sendInput(host, { type: 'call-start' });
  assert.equal(last(host, 'call-error').code, 'call_unavailable');
  const second = f.api.beginPrivateTransition(room.boardId);
  await Promise.resolve();
  assert.equal(f.pending.length, 1);
  f.pending[0].resolve(true);
  assert.equal(await first.ready, false);
  assert.equal(await second.ready, true);
  assert.equal(f.api.abortPrivateTransition(first), false);
  assert.equal(f.api.commitPrivateTransition(first, () => assert.fail('Transition remplacée')), false);
  f.sendInput(host, { type: 'call-start' });
  assert.equal(last(host, 'call-error').code, 'call_unavailable');
  assert.equal(f.api.abortPrivateTransition(second), true);
  f.sendInput(host, { type: 'call-start' });
  assert.notEqual(last(host, 'call-group-roster').callId, generation);
});

test('abandoning repeated private transitions settles each waiter while one cutoff remains pending', async () => {
  const f = simulatedCutoff();
  const room = f.room();
  const host = f.client(room, 'host', 'editor');
  f.sendInput(host, { type: 'call-start' });
  const abandoned = Array.from({ length: 128 }, () => {
    const transition = f.api.beginPrivateTransition(room.boardId);
    assert.equal(f.api.abortPrivateTransition(transition), true);
    return transition;
  });
  const observed = [];
  Promise.all(abandoned.map(transition => transition.ready)).then(results => observed.push(results));
  await afterRelayCallbacks();
  assert.deepEqual(observed, [Array(abandoned.length).fill(false)]);
  assert.equal(f.pending.length, 1);
  const current = f.api.beginPrivateTransition(room.boardId);
  f.pending[0].resolve(true);
  assert.equal(await current.ready, true);
  assert.equal(f.api.abortPrivateTransition(abandoned.at(-1)), false);
  assert.equal(f.api.commitPrivateTransition(abandoned[0], () => assert.fail('Demande abandonnée')), false);
  assert.equal(f.api.commitPrivateTransition(current, () => (room.privateRoundActive = true)), true);
});

test('only explicit reconciliation can release an unconfirmed relay cutoff and only its current waiter', async () => {
  const deletion = Promise.withResolvers();
  const targets = [];
  const f = withRelay({
    createRoom: () => true,
    deleteRoom(target) {
      targets.push(target);
      if (targets.length === 1) return 'not_found';
      if (targets.length === 2) throw new Error('Synthetic retry failure');
      return deletion.promise;
    },
    inspectRoom: () => targets.length === 1 ? 'present' : 'absent',
  });
  const room = f.room();
  const host = f.client(room, 'host', 'editor');
  f.sendInput(host, { type: 'call-start' });
  await afterRelayCallbacks();
  const { target, handle } = f.requests[0];
  const failed = f.api.beginPrivateTransition(room.boardId);
  assert.equal(await f.api.reconcileGroupCutoff(target), false);
  assert.equal(await failed.ready, false);
  f.sendInput(host, { type: 'call-start' });
  assert.equal(last(host, 'call-error').code, 'call_unavailable');
  assert.equal(await f.api.reconcileGroupCutoff({ ...target, generation: randomUUID() }), false);
  assert.equal(targets.length, 1);

  assert.equal(await f.api.reconcileGroupCutoff(target), false);
  assert.equal(targets.length, 2);
  const retry = f.api.reconcileGroupCutoff(target);
  assert.equal(f.api.reconcileGroupCutoff(target), retry);
  assert.equal(f.api.commitPrivateTransition(failed, () => assert.fail('Demande initiale refusée')), false);
  assert.equal(f.api.abortPrivateTransition(failed), true);
  const abandoned = f.api.beginPrivateTransition(room.boardId);
  assert.equal(f.api.abortPrivateTransition(abandoned), true);
  assert.equal(await abandoned.ready, false);
  const current = f.api.beginPrivateTransition(room.boardId);
  await afterRelayCallbacks();
  assert.equal(targets.length, 3);
  const expected = { roomName: handle.roomName, relayInstanceId: handle.relayInstanceId };
  assert.deepEqual(targets, Array(3).fill(expected));
  deletion.resolve('deleted');
  assert.equal(await retry, true);
  assert.equal(await current.ready, true);
  assert.equal(await failed.ready, false);
  assert.equal(f.api.commitPrivateTransition(failed, () => assert.fail('Demande initiale refusée')), false);
  assert.equal(f.api.commitPrivateTransition(abandoned, () => assert.fail('Demande abandonnée')), false);
  assert.equal(f.api.abortPrivateTransition(current), true);
  f.sendInput(host, { type: 'call-start' });
  await afterRelayCallbacks();
  assert.notEqual(last(host, 'call-group-roster').callId, target.generation);
  assert.equal(await f.api.reconcileGroupCutoff(target), false);
  assert.equal(targets.length, 3);
});

test('a supervised reconciliation has its own deadline and never releases the guard on a late proof', async t => {
  const clock = withdrawalClock(t);
  const stopped = Promise.withResolvers();
  const stops = [];
  const f = await participantWithdrawalFixture(t, {
    verifyRelayStopped(target, deadline) {
      stops.push({ target, deadline });
      return stops.length === 1 ? false : stopped.promise;
    },
  }, { confirmGroupCutoff: () => false });
  f.sendInput(f.guest, { type: 'call-leave', callId: f.callId });
  await afterRelayCallbacks();
  const { target, handle } = f.requests[0];
  const exactRelay = { roomName: handle.roomName, relayInstanceId: handle.relayInstanceId };
  assert.deepEqual(stops, [{ target: exactRelay, deadline: clock.start + 5_000 }]);

  clock.advance(250);
  const recovery = f.api.reconcileGroupCutoff(target);
  assert.equal(f.api.reconcileGroupCutoff(target), recovery);
  await afterRelayCallbacks();
  assert.deepEqual(stops[1], { target: exactRelay, deadline: clock.start + 5_250 });
  clock.advance(5_000);
  assert.equal(await recovery, false);

  stopped.resolve(true);
  await afterRelayCallbacks();
  f.sendInput(f.host, { type: 'call-start' });
  assert.equal(last(f.host, 'call-error').code, 'call_unavailable');
  assert.equal(f.requests.length, 1);
  assert.equal(await f.api.reconcileGroupCutoff(target), true);
  assert.equal(await f.api.reconcileGroupCutoff(target), false);
});

test('an unconfirmed generation cutoff blocks the board after abandoning a private transition', async () => {
  for (const failCutoff of [
    ({ reject }) => reject(new Error('Contrôle indisponible dans la fixture')),
    ({ resolve }) => resolve({ status: 404 }),
  ]) {
    const f = simulatedCutoff();
    const room = f.room();
    const host = f.client(room, 'host', 'owner');
    f.sendInput(host, { type: 'call-start' });
    const transition = f.api.beginPrivateTransition(room.boardId);
    await Promise.resolve();
    failCutoff(f.pending[0]);
    assert.equal(await transition.ready, false);
    assert.equal(f.api.commitPrivateTransition(transition, () => assert.fail('Coupure indéterminée')), false);
    assert.equal(f.api.abortPrivateTransition(transition), true);
    f.sendInput(host, { type: 'call-start' });
    assert.equal(last(host, 'call-error').code, 'call_unavailable');
  }
});

test('a private transition on a board without a room blocks the first call until abandonment', async () => {
  const f = simulatedCutoff();
  const boardId = randomUUID();
  const transition = f.api.beginPrivateTransition(boardId);
  assert.equal(await transition.ready, true);
  const host = f.client(f.room(boardId), 'host', 'owner');
  f.sendInput(host, { type: 'call-start' });
  assert.equal(last(host, 'call-error').code, 'call_unavailable');
  assert.equal(f.pending.length, 0);
  assert.equal(f.api.abortPrivateTransition(transition), true);
  assert.equal(last(host, 'call-status').available, true);
  f.sendInput(host, { type: 'call-start' });
  assert.ok(last(host, 'call-group-roster'));
});

test('a withdrawing group participant keeps the place until the exact cutoff is confirmed', async () => {
  const f = simulatedCutoff();
  const room = f.room();
  const host = f.client(room, 'host', 'owner');
  const readers = Array.from({ length: 25 }, (_, index) => f.client(room, `reader-${index}`));
  f.sendInput(host, { type: 'call-start' });
  for (const reader of readers.slice(0, 24)) f.sendInput(reader, { type: 'call-join' });
  const generation = last(host, 'call-group-roster').callId;
  const withdrawing = readers[0];
  const waiting = readers[24];

  f.sendInput(withdrawing, { type: 'call-leave', callId: generation });
  assert.equal(last(withdrawing, 'call-ended').callId, generation);
  assert.equal(last(host, 'call-group-roster').peers.length, 24);
  f.sendInput(withdrawing, { type: 'call-join' });
  assert.equal(last(withdrawing, 'call-error').code, 'call_unavailable');
  f.sendInput(waiting, { type: 'call-join' });
  assert.equal(last(waiting, 'call-error').code, 'call_full');

  await Promise.resolve();
  const [cutoff] = f.pending;
  assert.equal(cutoff.target.boardId, room.boardId);
  assert.equal(cutoff.target.generation, generation);
  assert.equal(typeof cutoff.target.mediaIdentity, 'string');
  cutoff.resolve(true);
  await new Promise(resolve => setImmediate(resolve));
  f.sendInput(waiting, { type: 'call-join' });
  assert.equal(last(waiting, 'call-group-roster').peers.length, 25);
});

function start(f, host) {
  f.sendInput(host, { type: 'call-start' });
  return last(host, 'call-roster');
}

function join(f, peer) {
  f.sendInput(peer, { type: 'call-join' });
  return last(peer, 'call-roster');
}

test('only owner or editor opens a waiting call and at most four distinct opted-in accounts see the roster', () => {
  const f = fixture();
  const room = f.room();
  const host = f.client(room, 'host', 'editor');
  const reader = f.client(room, 'reader');
  const duplicate = f.client(room, 'reader');
  const commenter = f.client(room, 'commenter', 'commenter');
  const fourth = f.client(room, 'fourth', 'owner');
  const fifth = f.client(room, 'fifth');
  const outsider = f.client(room, 'outsider', null);
  assert.deepEqual(last(reader, 'call-status'), { type: 'call-status', active: false, available: true });
  assert.equal(last(outsider, 'call-status'), undefined);
  assert.equal(start(f, reader), undefined);
  assert.equal(last(reader, 'call-error').code, 'call_host_required');
  assert.equal(join(f, reader), undefined);
  assert.equal(last(reader, 'call-error').code, 'call_not_active');
  const waiting = start(f, host);
  assert.equal(waiting.leaseStamp, 0);
  assert.equal(waiting.selfPeerId, waiting.hostPeerId);
  assert.deepEqual(waiting.peers, [{ peerId: waiting.selfPeerId, name: 'Compte host' }]);
  assert.deepEqual(last(reader, 'call-status'), { type: 'call-status', active: true, available: true });
  assert.equal(last(reader, 'call-roster'), undefined);

  const joined = join(f, reader);
  assert.equal(joined.callId, waiting.callId);
  assert.notEqual(joined.selfPeerId, reader.session.user.id);
  assert.equal(join(f, reader).selfPeerId, joined.selfPeerId);
  assert.equal(join(f, duplicate), undefined);
  assert.equal(last(duplicate, 'call-error').code, 'call_account_joined');
  assert.equal(join(f, outsider), undefined);
  assert.equal(last(outsider, 'call-error').code, 'call_forbidden');
  assert.ok(join(f, commenter));
  assert.ok(join(f, fourth));
  assert.equal(join(f, fifth), undefined);
  assert.equal(last(fifth, 'call-error').code, 'call_full');
  assert.equal(last(host, 'call-roster').peers.length, 4);
  assert.equal(last(host, 'call-roster').screenPeerId, null);
  assert.ok(f.statuses.every(({ message }) => Object.keys(message).sort().join(',') === 'active,available,type'));
});

test('only the exact opted-in sockets on one board exchange bounded SDP and ICE', () => {
  const f = fixture();
  const room = f.room();
  const host = f.client(room, 'host', 'owner');
  const listener = f.client(room, 'listener');
  const otherTab = f.client(room, 'listener');
  const otherBoard = f.client(f.room(), 'other', 'owner');
  const local = start(f, host);
  const joined = join(f, listener);
  const foreign = start(f, otherBoard);
  const base = { type: 'call-signal', callId: local.callId, to: joined.selfPeerId };
  const input = { ...base, description: offer };

  f.sendInput(host, input);
  assert.deepEqual(last(listener, 'call-signal'), { type: 'call-signal', callId: local.callId, from: local.selfPeerId, description: offer });
  f.sendInput(listener, { ...base, to: local.selfPeerId, candidate });
  assert.deepEqual(last(host, 'call-signal'), { type: 'call-signal', callId: local.callId, from: joined.selfPeerId, candidate });
  for (const invalid of [
    { ...input, candidate }, { ...input, room: 'ignored' }, { ...input, description: { ...offer, type: 'rollback' } },
    { ...input, description: { ...offer, sdp: `v=0\r\n${'x'.repeat(49 * 1024)}` } },
    { ...base, candidate: { ...candidate, sdpMid: null, sdpMLineIndex: null } },
    { ...base, candidate: { ...candidate, usernameFragment: undefined } },
    { ...base, candidate: { ...candidate, candidate: 'candidate:noise\r\nnext' } },
  ]) {
    f.sendInput(host, invalid);
    assert.equal(last(host, 'call-error').code, 'call_signal_invalid');
  }
  f.sendInput(host, input, 64 * 1024 + 1);
  assert.equal(last(host, 'call-error').code, 'call_signal_invalid');
  f.sendInput(host, { ...input, to: foreign.selfPeerId });
  assert.equal(last(host, 'call-error').code, 'call_signal_peer_unavailable');
  f.sendInput(otherTab, { ...input, to: local.selfPeerId });
  assert.equal(last(otherTab, 'call-error').code, 'call_signal_unavailable');
  assert.equal(count(listener, 'call-signal'), 1);
  assert.equal(count(otherTab, 'call-signal'), 0);
  assert.equal(count(otherBoard, 'call-signal'), 0);

  listener.access = null;
  f.sendInput(host, input);
  assert.equal(count(listener, 'call-signal'), 1);
  assert.equal(last(listener, 'call-ended').callId, local.callId);
  assert.equal(last(host, 'call-roster').peers.length, 1);
});

test('screen sharing has one holder, valid peers get leases and private workshop or host downgrade ends the call', () => {
  const f = fixture();
  const room = f.room();
  const host = f.client(room, 'host', 'owner');
  const guest = f.client(room, 'guest');
  const lobby = f.client(room, 'lobby');
  const { callId } = start(f, host);
  const roster = join(f, guest);
  const screen = active => ({ type: 'call-screen', callId, active });
  f.sendInput(guest, screen(true));
  assert.equal(last(host, 'call-roster').screenPeerId, roster.selfPeerId);
  f.sendInput(host, screen(true));
  assert.equal(last(host, 'call-error').code, 'call_screen_busy');
  f.sendInput(host, screen(false));
  assert.equal(last(host, 'call-roster').screenPeerId, roster.selfPeerId);
  f.sendInput(lobby, screen(true));
  assert.equal(last(lobby, 'call-error').code, 'call_screen_unavailable');
  assert.equal(last(lobby, 'call-roster'), undefined);

  f.advance(4_999);
  f.api.tick();
  assert.equal(count(host, 'call-lease'), 0);
  f.advance(1);
  f.api.tick();
  assert.deepEqual(last(guest, 'call-lease'), { type: 'call-lease', callId, leaseStamp: 5_000 });
  assert.equal(count(host, 'call-lease'), 1);
  assert.equal(count(lobby, 'call-lease'), 0);
  f.api.tick();
  assert.equal(count(host, 'call-lease'), 1);

  guest.access = 'commenter';
  f.api.revalidate(guest);
  assert.equal(count(guest, 'call-ended'), 0);
  f.sendInput(guest, { type: 'call-leave', callId });
  assert.equal(last(host, 'call-roster').screenPeerId, null);
  assert.equal(last(guest, 'call-ended').callId, callId);
  const again = join(f, guest);
  assert.notEqual(again.selfPeerId, roster.selfPeerId);
  room.privateRoundActive = true;
  f.api.pause(room);
  assert.deepEqual(last(lobby, 'call-status'), { type: 'call-status', active: false, available: false });
  assert.equal(last(host, 'call-ended').callId, callId);
  f.sendInput(host, { type: 'call-start' });
  assert.equal(last(host, 'call-error').code, 'call_unavailable');
  room.privateRoundActive = false;
  f.api.pause(room);
  assert.deepEqual(last(lobby, 'call-status'), { type: 'call-status', active: false, available: true });

  const replacement = start(f, host);
  assert.notEqual(replacement.callId, callId);
  join(f, guest);
  host.access = 'viewer';
  f.api.revalidate(host);
  assert.equal(last(guest, 'call-ended').callId, replacement.callId);
  assert.equal(last(lobby, 'call-status').active, false);
});

test('a failed private delivery evicts the congested peer and reentrant status broadcasts finish in order', () => {
  const f = fixture();
  const room = f.room();
  const host = f.client(room, 'host', 'editor');
  const lost = f.client(room, 'loss');
  const { callId } = start(f, host);
  const target = join(f, lost);
  lost.congested = true;
  f.sendInput(host, { type: 'call-signal', callId, to: target.selfPeerId, description: offer });
  assert.equal(count(lost, 'call-signal'), 0);
  assert.deepEqual(last(host, 'call-roster').peers.map(peer => peer.name), ['Compte host']);
  assert.equal(last(host, 'call-error').code, 'call_signal_peer_unavailable');

  const race = f.room();
  const departing = f.client(race, 'departing', 'editor');
  const lobby = f.client(race, 'lobby');
  f.onBroadcast((room, message) => {
    if (room === race && message.active) {
      departing.closed = true;
      f.api.detach(departing);
    }
  });
  start(f, departing);
  assert.deepEqual(lobby.received.filter(message => message.type === 'call-status').map(message => message.active), [false, true, false]);
});

test('the screen holder can always release the grant and repeated off messages do not republish a roster', () => {
  const f = fixture();
  const room = f.room();
  const host = f.client(room, 'host', 'editor');
  const sharer = f.client(room, 'sharer');
  const { callId } = start(f, host);
  const { selfPeerId } = join(f, sharer);
  const capture = (client, active) => f.sendInput(client, { type: 'call-screen', callId, active });
  capture(sharer, true);
  assert.equal(last(host, 'call-roster').screenPeerId, selfPeerId);
  for (let index = 0; index < 12; index++) capture(sharer, true);
  assert.equal(last(sharer, 'call-error').code, 'call_screen_rate_limited');
  const rosters = count(host, 'call-roster');
  capture(sharer, false);
  assert.equal(last(host, 'call-roster').screenPeerId, null);
  assert.equal(count(host, 'call-roster'), rosters + 1);
  for (let index = 0; index < 12; index++) capture(sharer, false);
  assert.equal(count(host, 'call-roster'), rosters + 1);
  const refused = count(sharer, 'call-error');
  capture(sharer, true);
  assert.equal(count(sharer, 'call-error'), refused + 1, 'rendre l’écran ne rend pas de débit');
  assert.equal(last(sharer, 'call-error').code, 'call_screen_rate_limited');
  capture(host, true);
  assert.equal(last(host, 'call-roster').screenPeerId, last(host, 'call-roster').selfPeerId, 'le débit épuisé d’une personne n’arrête pas l’animation');
});

test('signal budgets survive an account rejoin and process capacity is released on the host leaving', () => {
  const f = fixture();
  const room = f.room();
  const host = f.client(room, 'host', 'owner');
  const peer = f.client(room, 'peer');
  const waiting = start(f, host);
  const first = join(f, peer);
  const send = () => f.sendInput(peer, { type: 'call-signal', callId: waiting.callId, to: waiting.selfPeerId, candidate });
  for (let index = 0; index < 72; index++) send();
  send();
  assert.equal(count(host, 'call-signal'), 72);
  assert.equal(last(peer, 'call-error').code, 'call_signal_rate_limited');
  f.sendInput(peer, { type: 'call-leave', callId: waiting.callId });
  assert.notEqual(join(f, peer).selfPeerId, first.selfPeerId);
  send();
  assert.equal(count(host, 'call-signal'), 72);
  f.advance(1_000);
  send();
  assert.equal(count(host, 'call-signal'), 73);

  const hosts = Array.from({ length: 31 }, () => f.client(f.room(), randomUUID(), 'editor'));
  for (const starter of hosts) assert.ok(start(f, starter));
  const overflow = f.client(f.room(), 'overflow', 'editor');
  assert.equal(start(f, overflow), undefined);
  assert.equal(last(overflow, 'call-error').code, 'call_capacity');
  f.sendInput(host, { type: 'call-leave', callId: waiting.callId });
  assert.ok(start(f, overflow));
  f.api.close();
  assert.equal(last(overflow, 'call-status').available, false);
});


test('relay settings require explicit valid URLs and a shared secret', () => {
  const valid = { CANEVIF_CALL_TURN_URLS: 'turn:[::1]:3478?transport=udp,turns:relay.example.test:5349?transport=tcp',
    CANEVIF_CALL_TURN_SECRET: 'synthetic-turn-shared-secret-for-this-test' };
  assert.equal(callTurnCredentials({}), undefined);
  assert.throws(() => callTurnCredentials({ CANEVIF_CALL_TURN_URLS: valid.CANEVIF_CALL_TURN_URLS }), /TURN configuration/u);
  for (const url of ['turn:someone@localhost', 'https://relay.example.test', 'turn:localhost:65536',
    'turns:localhost?transport=udp', 'turn:[aaaa]::', 'turn:localhost?anonymous=1', 'turn:localhost,turn:localhost']) {
    assert.throws(() => callTurnCredentials({ ...valid, CANEVIF_CALL_TURN_URLS: url }), /TURN configuration/u);
  }
  assert.throws(() => callTurnCredentials({ ...valid, CANEVIF_CALL_TURN_SECRET: 'weak' }), /TURN configuration/u);
  const credentials = callTurnCredentials(valid);
  assert.equal(credentials('account', 60_000, 60_998), undefined);
  assert.deepEqual(credentials('account', 60_000, Infinity).parameters.urls, valid.CANEVIF_CALL_TURN_URLS.split(','));
});

test('a person keeps one relay name from one board to another, so that relay quotas follow them', () => {
  const issue = callTurnCredentials({ CANEVIF_CALL_TURN_URLS: 'turns:relay.example.test:5349?transport=tcp', CANEVIF_CALL_TURN_SECRET: 'synthetic-turn-shared-secret-for-this-test' });
  // Deux appels distincts, sans rien de commun que la personne.
  const nameOf = account => {
    const f = fixture(issue);
    const peer = f.client(f.room(), account, 'editor');
    peer.session.expiresAt = 2_000_000;
    return start(f, peer).turn.username;
  };
  assert.equal(nameOf('host'), nameOf('host'));
  assert.notEqual(nameOf('host'), nameOf('other'));
});

test('call credentials are private to the admitted peer, expire with proof and refresh on call lease', () => {
  const secret = 'synthetic-turn-shared-secret-for-this-test';
  const issue = callTurnCredentials({ CANEVIF_CALL_TURN_URLS: 'turns:relay.example.test:5349?transport=tcp', CANEVIF_CALL_TURN_SECRET: secret });
  const f = fixture(issue);
  const room = f.room();
  const host = f.client(room, 'host', 'editor');
  const viewer = f.client(room, 'viewer');
  const observer = f.client(room, 'observer');
  const outsider = f.client(room, 'outsider', null);
  host.session.expiresAt = viewer.session.expiresAt = 2_000_000;
  viewer.ssoLease = { validUntil: 800_500 };
  const hostCredential = start(f, host).turn;
  const viewerCredential = join(f, viewer).turn;
  assert.match(hostCredential.username, /^901:[0-9a-f]{32}$/u);
  assert.match(viewerCredential.username, /^800:[0-9a-f]{32}$/u);
  assert.notEqual(hostCredential.credential, viewerCredential.credential);
  for (const credential of [hostCredential, viewerCredential]) {
    assert.equal(credential.credential, createHmac('sha1', secret).update(credential.username).digest('base64'));
    assert.equal(JSON.stringify(credential).includes(secret), false);
  }
  f.sendInput(outsider, { type: 'call-join' });
  assert.equal(last(outsider, 'call-error').code, 'call_forbidden');
  assert.equal(observer.received.some(message => message.turn), false);
  assert.equal(outsider.received.some(message => message.turn), false);
  assert.equal(f.statuses.some(entry => entry.message.turn), false);
  f.advance(5_000);
  f.api.tick();
  assert.equal(last(host, 'call-lease').turn, undefined);
  assert.equal(last(viewer, 'call-lease').turn, undefined);
  viewer.ssoLease = { validUntil: 320_000 };
  f.advance(5_000);
  f.api.tick();
  assert.match(last(viewer, 'call-lease').turn.username, /^320:/u);
  assert.notEqual(last(viewer, 'call-lease').turn.username, viewerCredential.username);
  viewer.access = null;
  const priorViewerRenewals = count(viewer, 'call-lease');
  f.advance(710_000);
  f.api.tick();
  assert.match(last(host, 'call-lease').turn.username, /^1621:/u);
  assert.equal(count(viewer, 'call-lease'), priorViewerRenewals);
  assert.equal(last(viewer, 'call-ended').callId, last(host, 'call-lease').callId);
  assert.equal(observer.received.some(message => message.turn), false);
});

test('one account cannot take every call of the service', () => {
  const f = fixture();
  const tabs = Array.from({ length: 4 }, () => f.client(f.room(), 'greedy', 'owner'));
  const calls = tabs.slice(0, 3).map(tab => start(f, tab));
  assert.ok(calls.every(Boolean));
  assert.equal(start(f, tabs[3]), undefined);
  assert.equal(last(tabs[3], 'call-error').code, 'call_host_limit');
  assert.ok(start(f, f.client(f.room(), 'other', 'editor')), 'une autre personne lance le sien');
  f.sendInput(tabs[0], { type: 'call-leave', callId: calls[0].callId });
  assert.ok(start(f, tabs[3]));
  f.api.close();
});

test('a reader who repeats a command does not keep the others out of the call', () => {
  for (const options of [{}, { createGroupAdmissions: createBoardCallAdmissions }]) {
    const f = fixture(undefined, options);
    const room = f.room();
    const host = f.client(room, 'host', 'owner');
    const [noisy, second, other] = [f.client(room, 'noisy'), f.client(room, 'noisy'), f.client(room, 'other')];
    f.sendInput(host, { type: 'call-start' });
    for (let index = 0; index < 60; index++) f.sendInput(noisy, { type: 'call-join' });
    assert.equal(last(noisy, 'call-error').code, 'call_rate_limited');
    for (let index = 0; index < 60; index++) f.sendInput(second, { type: 'call-join' });
    f.sendInput(other, { type: 'call-join' });
    assert.equal(last(other, options.createGroupAdmissions ? 'call-group-roster' : 'call-roster')?.peers.length, 3);
    f.api.close();
  }
});

test('a call whose end the relay has not confirmed still counts for the person who held it', async () => {
  const f = withRelay({ createRoom: () => true, deleteRoom: () => new Promise(() => {}) });
  const tabs = Array.from({ length: 4 }, () => f.client(f.room(), 'greedy', 'owner'));
  for (const tab of tabs.slice(0, 3)) {
    f.sendInput(tab, { type: 'call-start' });
    await afterRelayCallbacks();
    f.sendInput(tab, { type: 'call-leave', callId: last(tab, 'call-group-roster').callId });
  }
  f.sendInput(tabs[3], { type: 'call-start' });
  assert.equal(last(tabs[3], 'call-error').code, 'call_host_limit');
  const other = f.client(f.room(), 'other', 'owner');
  f.sendInput(other, { type: 'call-start' });
  await afterRelayCallbacks();
  assert.ok(last(other, 'call-group-roster'));
});
