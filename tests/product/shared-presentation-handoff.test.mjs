import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

async function fixture(t, options) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, options);
  const sockets = [];
  t.after(async () => {
    try {
      await Promise.all(sockets.map(socket => socket.close()));
      await app.close();
    } finally {
      await database.close();
    }
  });

  const [owner, luc, robin, reader] = await Promise.all(
    ['Alix', 'Luc', 'Robin', 'Camille'].map(name => account(app.url, name)),
  );
  const [first, second, third] = ['Premier', 'Deuxième', 'Troisième'].map((text, index) => ({
    id: randomUUID(), type: 'frame', text, x: index * 550, y: 30, w: 440, h: 280,
  }));
  function call(user, path, method = 'GET', body) {
    return request(app.url, path, { cookie: user.cookie, method, body });
  }
  const imported = await call(owner, '/api/boards/import', 'POST', {
    name: 'Passage de relais', objects: [first, second, third],
  });
  assert.equal(imported.status, 201);
  const path = `/api/boards/${imported.data.board.id}`;
  async function grant(user, role) {
    const update = await call(owner, `${path}/share`, 'POST', { email: user.email, role });
    assert.equal(update.status, 200);
  }
  await Promise.all([grant(luc, 'editor'), grant(robin, 'editor'), grant(reader, 'viewer')]);

  async function open(user) {
    const client = connectBoard(app.url, imported.data.board.id, user.cookie);
    sockets.push(client);
    const received = [];
    client.socket.on('message', raw => received.push(JSON.parse(raw.toString())));
    function expect(label, match, after = 0) {
      const existing = received.slice(after).find(match);
      if (existing) return Promise.resolve(existing);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          client.socket.off('message', receive);
          reject(new Error(`WebSocket event timed out: ${label}`));
        }, 3_000);
        function receive() {
          const message = received.at(-1);
          if (received.length <= after || !match(message)) return;
          clearTimeout(timer);
          client.socket.off('message', receive);
          resolve(message);
        }
        client.socket.on('message', receive);
      });
    }
    await client.open;
    const snapshot = await expect('snapshot', message => message.type === 'snapshot');
    return { ...client, expect, received, snapshot, user };
  }

  return { owner, luc, robin, reader, first, second, third, open, grant, read: () => call(owner, path) };
}

const draftScope = randomUUID();

function send(client, type, input = {}, scope = client.snapshot.draftScope ?? draftScope) {
  client.send({ type: `shared-presentation-${type}`, ...input, draftScope: scope });
}

function presentation(client, match, after = 0) {
  return client.expect('shared presentation', event => event.type === 'shared-presentation' && match(event.presentation), after)
    .then(event => event.presentation);
}

async function error(client, code, action) {
  const after = client.received.length;
  action();
  await client.expect(code, event => event.type === 'error' && event.code === code, after);
}

async function presence(client, marker) {
  client.send({ type: 'presence', x: marker, y: 85, active: true });
  await client.expect('presence fence', event => event.type === 'presence' && event.peers.some(peer =>
    peer.userId === client.user.id && peer.x === marker && peer.active));
}

function pendingOffer(client, match, after = 0) {
  return client.expect('private offer', event => event.type === 'shared-presentation-offer' && match(event.offer), after)
    .then(event => event.offer);
}

function invite(host, state, target) {
  send(host, 'handoff', { id: state.id, step: state.step, targetUserId: target.id });
}

function answer(client, type, offer, scope) {
  send(client, type, { id: offer.sessionId, offerId: offer.id }, scope);
}

function publicState(state) {
  const { frameIds, canControl, ...projection } = state;
  return projection;
}

test('the private handoff gives control of the same presentation to exactly one accepting socket', { timeout: 14_000 }, async t => {
  const f = await fixture(t);
  const [host, lucA, robin, reader] = await Promise.all([
    f.open(f.owner), f.open(f.luc), f.open(f.robin), f.open(f.reader),
  ]);
  send(host, 'start');
  const started = await presentation(host, state => state?.step === 0);
  assert.equal(started.canControl, true);
  send(host, 'frame', { id: started.id, step: started.step, frameId: f.second.id });
  const middle = await presentation(reader, state => state?.frameId === f.second.id);
  assert.equal(middle.step, 1);
  await error(host, 'shared_presentation_target_unavailable', () => invite(host, middle, f.reader));
  await error(robin, 'shared_presentation_host_required', () => invite(robin, middle, f.luc));
  invite(host, middle, f.luc);
  const offer = await pendingOffer(lucA, Boolean);
  assert.deepEqual(offer, {
    id: offer.id, sessionId: started.id, host: { id: f.owner.id, name: f.owner.name }, expiresInMs: offer.expiresInMs,
  });
  assert.ok(offer.id);
  assert.ok(offer.expiresInMs > 0 && offer.expiresInMs <= 30_000);
  const lucB = await f.open(f.luc);
  const secondOffer = await pendingOffer(lucB, item => item?.id === offer.id);
  assert.ok(secondOffer.expiresInMs > 0 && secondOffer.expiresInMs <= 30_000);
  assert.deepEqual(secondOffer, { ...offer, expiresInMs: secondOffer.expiresInMs });
  await Promise.all([presence(host, 501), presence(robin, 502), presence(reader, 503)]);
  for (const socket of [host, robin, reader]) {
    assert.deepEqual(socket.received.filter(event => event.type === 'shared-presentation-offer'), []);
  }

  await error(reader, 'forbidden', () => answer(reader, 'accept', offer));
  await error(robin, 'shared_presentation_offer_changed', () => answer(robin, 'accept', offer));
  await error(lucA, 'write_scope_changed', () => answer(lucA, 'accept', offer, robin.snapshot.draftScope));
  assert.equal(lucA.snapshot.draftScope, lucB.snapshot.draftScope);
  send(host, 'frame', { id: started.id, step: middle.step, frameId: f.third.id });
  const atAcceptance = await presentation(reader, state => state?.frameId === f.third.id);
  assert.equal(atAcceptance.step, middle.step + 1);
  answer(lucB, 'accept', offer);
  const granted = await presentation(lucB, state => state?.host.id === f.luc.id);
  const transferred = { ...atAcceptance, step: atAcceptance.step + 1, host: { id: f.luc.id, name: f.luc.name } };
  assert.deepEqual(granted, { ...transferred, canControl: true, frameIds: [f.first.id, f.second.id, f.third.id] });
  for (const socket of [host, lucA, robin, reader]) {
    assert.deepEqual(await presentation(socket, state => state?.host.id === f.luc.id), transferred);
  }
  await Promise.all([pendingOffer(lucA, item => item === null), pendingOffer(lucB, item => item === null)]);
  await error(host, 'shared_presentation_host_required', () => send(host, 'stop', { id: started.id }));
  await error(lucA, 'shared_presentation_host_required', () => send(lucA, 'frame', {
    id: started.id, step: transferred.step, frameId: f.first.id,
  }));
  await error(lucB, 'shared_presentation_changed', () => send(lucB, 'frame', {
    id: started.id, step: atAcceptance.step, frameId: f.first.id,
  }));
  send(lucB, 'frame', { id: started.id, step: transferred.step, frameId: f.first.id });
  const nextStep = transferred.step + 1;
  const next = await presentation(reader, state => state?.step === nextStep);
  assert.deepEqual(next, { ...transferred, step: nextStep, index: 0, frameId: f.first.id });
  const echo = await presentation(lucB, state => state?.step === nextStep);
  assert.deepEqual(echo, { ...next, canControl: true });

  invite(lucB, next, f.robin);
  const decline = await pendingOffer(robin, Boolean);
  const beforeDecline = robin.received.length;
  answer(robin, 'decline', decline);
  await pendingOffer(robin, item => item === null, beforeDecline);
  await error(robin, 'shared_presentation_offer_changed', () => answer(robin, 'accept', decline));
  invite(lucB, next, f.robin);
  const cancelled = await pendingOffer(robin, item => item && item.id !== decline.id);
  const beforeCancel = robin.received.length;
  send(lucB, 'cancel', { id: started.id });
  await pendingOffer(robin, item => item === null, beforeCancel);
  await error(robin, 'shared_presentation_offer_changed', () => answer(robin, 'accept', cancelled));
  send(lucB, 'stop', { id: started.id });
  assert.equal(await presentation(reader, item => item === null), null);
  assert.equal((await f.read()).data.revision, host.snapshot.revision);
});

test('expired and access-revoked invitations never transfer control after reapproval', { timeout: 14_000 }, async t => {
  let now = 10_000;
  const f = await fixture(t, { sharedPresentationOptions: { now: () => now } });
  const [host, target, reader] = await Promise.all([f.open(f.owner), f.open(f.luc), f.open(f.reader)]);
  send(host, 'start');
  const started = await presentation(host, state => state?.step === 0);
  const initial = publicState(started);

  invite(host, started, f.luc);
  const expired = await pendingOffer(target, Boolean);
  const beforeExpiry = target.received.length;
  assert.equal(expired.expiresInMs, 30_000);
  now += expired.expiresInMs + 1;
  await error(target, 'shared_presentation_offer_changed', () => answer(target, 'accept', expired));
  await pendingOffer(target, item => item === null, beforeExpiry);

  invite(host, started, f.luc);
  const revoked = await pendingOffer(target, item => item && item.id !== expired.id);
  const beforeRevoke = target.received.length;
  await f.grant(f.luc, 'viewer');
  await target.expect('viewer snapshot', event => event.type === 'snapshot' && event.board.role === 'viewer', beforeRevoke);
  await pendingOffer(target, item => item === null, beforeRevoke);
  await error(target, 'forbidden', () => answer(target, 'accept', revoked));

  const beforeApproval = target.received.length;
  await f.grant(f.luc, 'editor');
  const approved = await target.expect('editor snapshot with renewed scope', event =>
    event.type === 'snapshot' && event.board.role === 'editor' && event.draftScope !== target.snapshot.draftScope, beforeApproval);
  await error(target, 'write_scope_changed', () => answer(target, 'accept', revoked));
  await error(target, 'shared_presentation_offer_changed', () => answer(target, 'accept', revoked, approved.draftScope));
  const late = await f.open(f.reader);
  assert.deepEqual(await presentation(late, state => state?.id === started.id), initial);

  invite(host, started, f.luc);
  const renewed = await pendingOffer(target, item => item && item.id !== expired.id && item.id !== revoked.id);
  answer(target, 'accept', renewed, approved.draftScope);
  const transferred = await presentation(reader, state => state?.host.id === f.luc.id);
  assert.deepEqual(transferred, { ...initial, step: initial.step + 1, host: { id: f.luc.id, name: f.luc.name } });
});
