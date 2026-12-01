import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createBoardCalls } from '../../server/board-calls.mjs';
import { callTurnCredentials } from '../../server/call-turn.mjs';

const last = (client, type) => client.received.findLast(message => message.type === type);
const count = (client, type) => client.received.filter(message => message.type === type).length;
const offer = { type: 'offer', sdp: 'v=0\r\ns=Fixture sans média\r\n' };
const candidate = { candidate: 'candidate:1 1 udp 1 fixture.invalid 9 typ host', sdpMid: '0', sdpMLineIndex: 0, usernameFragment: 'fixture' };

function fixture(issueTurnCredentials) {
  let time = 1_000;
  const statuses = [];
  let duringBroadcast = null;
  const send = (client, message) => {
    if (client.closed || client.congested) return false;
    client.received.push(structuredClone(message));
    return true;
  };
  const api = createBoardCalls({
    send, eligible: client => client.access, issueTurnCredentials, now: () => time, stamp: () => time - 1_000,
    broadcast(room, message) {
      statuses.push({ room, message });
      duringBroadcast?.(room, message);
      for (const client of room.clients) send(client, message);
    },
  });
  const room = () => ({ clients: new Set(), privateRoundActive: false });

  function client(room, account, access = 'viewer') {
    const peer = { room, access, role: access, closed: false, congested: false, received: [], session: { user: { id: account, name: `Compte ${account}` } } };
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
  capture(host, true);
  assert.equal(last(host, 'call-error').code, 'call_screen_rate_limited');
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
  const valid = { MONAPP_CALL_TURN_URLS: 'turn:[::1]:3478?transport=udp,turns:relay.example.test:5349?transport=tcp',
    MONAPP_CALL_TURN_SECRET: 'synthetic-turn-shared-secret-for-this-test' };
  assert.equal(callTurnCredentials({}), undefined);
  assert.throws(() => callTurnCredentials({ MONAPP_CALL_TURN_URLS: valid.MONAPP_CALL_TURN_URLS }), /configuration TURN/u);
  for (const url of ['turn:someone@localhost', 'https://relay.example.test', 'turn:localhost:65536',
    'turns:localhost?transport=udp', 'turn:[aaaa]::', 'turn:localhost?anonymous=1', 'turn:localhost,turn:localhost']) {
    assert.throws(() => callTurnCredentials({ ...valid, MONAPP_CALL_TURN_URLS: url }), /configuration TURN/u);
  }
  assert.throws(() => callTurnCredentials({ ...valid, MONAPP_CALL_TURN_SECRET: 'weak' }), /configuration TURN/u);
  const credentials = callTurnCredentials(valid);
  assert.equal(credentials('account', 60_000, 60_998), undefined);
  assert.deepEqual(credentials('account', 60_000, Infinity).parameters.urls, valid.MONAPP_CALL_TURN_URLS.split(','));
});

test('call credentials are private to the admitted peer, expire with proof and refresh on call lease', () => {
  const secret = 'synthetic-turn-shared-secret-for-this-test';
  const issue = callTurnCredentials({ MONAPP_CALL_TURN_URLS: 'turns:relay.example.test:5349?transport=tcp', MONAPP_CALL_TURN_SECRET: secret });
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
