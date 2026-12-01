import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { createCursorChat, cursorChatLifetime, cursorChatStreamLimit, cursorChatTextLimit } from '../../server/cursor-chat.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

async function fixture(t, persistent = false) {
  const database = persistent ? await temporaryDatabase() : null;
  const path = database?.path ?? ':memory:';
  let app = await startServer(path, { secureCookies: false });
  let sockets = [];
  async function close() {
    await Promise.all(sockets.map(socket => socket.close()));
    sockets = [];
    await app.close();
  }
  t.after(async () => {
    await close();
    await database?.close();
  });
  const [owner, editor, viewer, commenter, outsider] = await Promise.all(
    ['Aline', 'Iman', 'Maud', 'Léo', 'Samia'].map(name => account(app.url, name)),
  );
  const call = (user, route, method = 'GET', body) => request(app.url, route, { cookie: user.cookie, method, body });
  const { status, data } = await call(owner, '/api/boards', 'POST', { name: 'Conversation de recette' });
  assert.equal(status, 201);
  const boardId = data.board.id;
  const boardPath = `/api/boards/${boardId}`;
  const grant = (user, role) => call(owner, `${boardPath}/share`, 'POST', { email: user.email, role });
  const revoke = user => call(owner, `${boardPath}/share?email=${encodeURIComponent(user.email)}`, 'DELETE');
  for (const [user, role] of [[editor, 'editor'], [viewer, 'viewer'], [commenter, 'commenter']]) {
    assert.equal((await grant(user, role)).status, 200);
  }
  return {
    owner, editor, viewer, commenter, outsider, boardPath, call, grant, revoke,
    workshop: action => call(owner, `${boardPath}/private-workshop`, 'POST', action),
    async open(user, id = boardId) {
      const socket = connectBoard(app.url, id, user.cookie);
      sockets.push(socket);
      await socket.open;
      socket.snapshot = await socket.next(() => true);
      assert.equal(socket.snapshot.type, 'snapshot');
      socket.epoch = (await socket.next(message => message.type === 'cursor-chat-policy')).epoch;
      return socket;
    },
    async restart() {
      assert.ok(database);
      await close();
      app = await startServer(path, { secureCookies: false });
    },
  };
}

function write(socket, text, fields = {}) {
  socket.send({ type: 'cursor-chat', epoch: socket.epoch, text, x: 11, y: -23, ...fields });
}

async function bubble(socket, text, position) {
  const matches = update => update.text === text && (position === undefined || update.x === position);
  const frame = await socket.next(message => message.type === 'cursor-chat' && message.updates.some(matches));
  return frame.updates.find(matches);
}

const silence = (socket, text) => assert.rejects(socket.next(
  message => message.type === 'cursor-chat' && message.updates.some(update => text === undefined || update.text === text), 240,
), /timed out/);

const removed = (socket, id) => socket.next(message => message.type === 'cursor-chat' && message.removed.includes(id));
const refusal = (socket, code) => socket.next(message => message.type === 'error' && message.code === code);
const policy = (socket, accepts) => socket.next(message => message.type === 'cursor-chat-policy' && accepts(message.epoch));

test('cursor chat publishes editor text only to live readers of the same board and never persists or replays it', { timeout: 15_000 }, async t => {
  const { owner, editor, viewer, commenter, outsider, boardPath, call, open, restart } = await fixture(t, true);
  const { data } = await call(owner, '/api/boards', 'POST', { name: 'Autre tableau' });
  await assert.rejects(open(outsider), /404/);
  const [host, writer, observer, reviewer, other] = await Promise.all([open(owner), open(editor), open(viewer), open(commenter), open(owner, data.board.id)]);
  assert.match(writer.epoch, /^[0-9a-f-]{36}$/u);
  assert.equal(observer.epoch, null);
  assert.equal(reviewer.epoch, null);
  for (const reader of [observer, reviewer]) {
    write(reader, 'Texte sans droit', { epoch: writer.epoch });
    await refusal(reader, 'forbidden');
  }
  const unauthorized = silence(host, 'Texte sans droit');
  const isolated = silence(other);
  const content = 'BoussoleLarimar <em>ici</em> 🧭';
  writer.send({ type: 'presence', x: 11, y: -23 });
  const peers = await observer.next(message => message.type === 'presence' && message.peers.some(peer => peer.userId === editor.id && peer.active));
  const color = peers.peers.find(peer => peer.userId === editor.id).color;
  write(writer, content, { id: 'faux', userId: owner.id, name: owner.name, color: '#ffffff', ttlMs: 900_000 });
  const first = await bubble(host, content);
  assert.match(first.id, /^[0-9a-f-]{36}$/u);
  assert.ok(first.ttlMs > 0 && first.ttlMs <= cursorChatLifetime);
  assert.deepEqual(first, { id: first.id, userId: editor.id, name: editor.name, color, text: content, x: 11, y: -23, ttlMs: first.ttlMs });
  for (const subscriber of [writer, observer, reviewer]) assert.deepEqual(await bubble(subscriber, content), first);
  await Promise.all([unauthorized, isolated]);

  const late = await open(viewer);
  assert.equal(late.snapshot.revision, 0);
  assert.deepEqual(late.snapshot.objects, []);
  assert.ok(!JSON.stringify(late.snapshot).includes(content));
  await silence(late);
  writer.send({ type: 'presence', x: 88, y: 47 });
  const moved = await bubble(observer, content, 88);
  assert.equal(moved.id, first.id);
  assert.ok(moved.ttlMs < first.ttlMs);

  assert.equal((await call(viewer, boardPath)).data.revision, 0);
  assert.deepEqual((await call(owner, `${boardPath}/history`)).data.history, []);
  assert.deepEqual((await call(viewer, '/api/search', 'POST', { query: 'BoussoleLarimar' })).data.results, []);
  await restart();
  const reopened = await open(editor);
  assert.equal(reopened.snapshot.revision, 0);
  assert.notEqual(reopened.epoch, writer.epoch);
  assert.ok(!JSON.stringify(reopened.snapshot).includes(content));
  await silence(reopened);
});

test('cursor chat validates text, isolates composing tabs and enforces role and session transitions', { timeout: 15_000 }, async t => {
  const { owner, editor, viewer, boardPath, call, open, grant, revoke } = await fixture(t);
  const [host, writer, tab, observer] = await Promise.all([open(owner), open(editor), open(editor), open(viewer)]);
  assert.notEqual(writer.epoch, tab.epoch);
  const invalid = [];
  writer.socket.on('message', raw => {
    const message = JSON.parse(raw);
    if (message.type === 'error' && message.code === 'invalid_request') invalid.push(message);
  });
  write(writer, 'x'.repeat(cursorChatTextLimit + 1));
  write(writer, 'ligne\nseconde');
  write(writer, 'sens\u202einterdit');
  write(writer, '\ud800');
  write(writer, 'hors-limites', { x: 1e8 + 1 });
  write(writer, 'trop-pesant', { padding: 'x'.repeat(1024) });
  const border = 'é'.repeat(cursorChatTextLimit);
  write(writer, border);
  const first = await bubble(observer, border);
  assert.equal(invalid.length, 6);
  write(tab, 'Époché incorrect', { epoch: writer.epoch });
  await refusal(tab, 'cursor_chat_policy_changed');
  let busyNotices = 0;
  tab.socket.on('message', raw => {
    if (JSON.parse(raw).code === 'cursor_chat_busy') busyNotices++;
  });
  for (let attempt = 0; attempt < 6; attempt++) write(tab, 'Prise de contrôle');
  write(tab, '');
  const protectedTab = silence(observer, 'Prise de contrôle');
  write(writer, 'Original protégé');
  assert.deepEqual(await refusal(tab, 'cursor_chat_busy'), {
    type: 'error', code: 'cursor_chat_busy', message: 'Le chat du curseur est ouvert dans un autre onglet.',
  });
  assert.equal((await bubble(observer, 'Original protégé')).id, first.id);
  await protectedTab;
  assert.equal(busyNotices, 1);

  writer.send({ type: 'cursor-chat', epoch: writer.epoch, text: '' });
  assert.deepEqual(await removed(observer, first.id), { type: 'cursor-chat', updates: [], removed: [first.id] });
  write(tab, 'Autre onglet autorisé');
  const second = await bubble(host, 'Autre onglet autorisé');
  assert.notEqual(second.id, first.id);

  assert.equal((await grant(editor, 'viewer')).status, 200);
  await tab.next(message => message.type === 'snapshot' && message.board.role === 'viewer');
  await policy(tab, epoch => epoch === null);
  await removed(host, second.id);
  write(tab, 'Ancien auteur');
  await refusal(tab, 'forbidden');
  const oldEpoch = tab.epoch;
  assert.equal((await grant(editor, 'editor')).status, 200);
  await tab.next(message => message.type === 'snapshot' && message.board.role === 'editor' && message.draftScope !== tab.snapshot.draftScope);
  tab.epoch = (await policy(tab, epoch => epoch !== oldEpoch && typeof epoch === 'string')).epoch;
  const policyErrors = [];
  tab.socket.on('message', raw => {
    const message = JSON.parse(raw);
    if (message.type === 'error' && message.code === 'cursor_chat_policy_changed') policyErrors.push(message);
  });
  write(tab, 'Avant nouvelle autorisation', { epoch: oldEpoch });
  write(tab, 'Auteur rétabli');
  const third = await bubble(host, 'Auteur rétabli');
  assert.notEqual(third.id, second.id);
  assert.equal(policyErrors.length, 1);

  const revoked = once(observer.socket, 'close');
  assert.equal((await revoke(viewer)).status, 200);
  assert.deepEqual((await revoked).slice(0, 1), [1008]);
  write(host, 'Lecteur révoqué');
  await bubble(host, 'Lecteur révoqué');
  await silence(observer, 'Lecteur révoqué');
  assert.equal((await call(viewer, boardPath)).status, 404);

  const closed = once(tab.socket, 'close');
  assert.equal((await call(editor, '/api/auth/logout', 'POST')).status, 200);
  assert.deepEqual((await closed).slice(0, 1), [1008]);
  await removed(host, third.id);
});

for (const anonymous of [false, true]) {
  test(`cursor chat pauses during ${anonymous ? 'an anonymous' : 'a named'} private workshop and rotates policy on both boundaries`, { timeout: 15_000 }, async t => {
    const { owner, editor, viewer, open, workshop } = await fixture(t);
    const [host, writer, observer] = await Promise.all([open(owner), open(editor), open(viewer)]);
    write(writer, 'Avant réflexion');
    const first = await bubble(observer, 'Avant réflexion');
    const paused = await workshop({ action: 'start', anonymous, allowOthersToClose: false });
    assert.equal(paused.status, 200);
    const { round } = paused.data;
    await policy(writer, epoch => epoch === null);
    await observer.next(message => message.type === 'private-workshop-changed' && message.active);
    await removed(observer, first.id);
    write(writer, 'Confidentiel non émis');
    await refusal(writer, 'cursor_chat_paused');
    await silence(observer, 'Confidentiel non émis');

    const late = await open(editor);
    assert.equal(late.snapshot.privateRoundActive, true);
    assert.equal(late.epoch, null);
    await silence(late);
    const resumed = await workshop({ action: 'close', roundId: round.id });
    assert.equal(resumed.status, 200);
    await observer.next(message => message.type === 'private-workshop-changed' && !message.active);
    const originalEpoch = writer.epoch;
    writer.epoch = (await policy(writer, epoch => typeof epoch === 'string' && epoch !== originalEpoch)).epoch;
    write(writer, 'Ancienne règle', { epoch: originalEpoch });
    await refusal(writer, 'cursor_chat_policy_changed');
    const stale = silence(observer, 'Ancienne règle');
    write(writer, 'Après réflexion');
    assert.notEqual((await bubble(host, 'Après réflexion')).id, first.id);
    await stale;
  });
}

test('cursor chat coalesces updates within a bounded set of actors and applies input budgets and expiry', () => {
  const chat = createCursorChat();
  const actor = (id) => ({ session: { user: { id, name: `Recette ${id}` } }, presence: { color: '#006e6c' } });
  const clients = Array.from({ length: cursorChatStreamLimit + 1 }, (_, index) => actor(`id-${index}`));
  const update = (text) => ({ text, x: 42, y: 58 });
  for (const client of clients) chat.update(client, update('initial'), 0);
  const [first] = clients;
  for (let edit = 1; edit < 12; edit++) chat.update(first, update(`essai ${edit}`), 0);
  const frame = chat.flush(50);
  assert.equal(frame.updates.length, cursorChatStreamLimit);
  assert.equal(new Set(frame.updates.map(entry => entry.userId)).size, cursorChatStreamLimit);
  const original = frame.updates[0];
  assert.equal(original.text, 'essai 5');
  assert.equal(original.ttlMs, cursorChatLifetime - 50);
  assert.equal(chat.flush(50), null);

  chat.clear(first);
  const otherTab = actor(first.session.user.id);
  chat.update(otherTab, update('budget partagé'), 50);
  assert.deepEqual(chat.flush(50), { type: 'cursor-chat', updates: [], removed: [original.id] });
  chat.update(otherTab, update('nouveau flux'), 100);
  const [fresh] = chat.flush(100).updates;
  assert.equal(fresh.userId, original.userId);
  assert.notEqual(fresh.id, original.id);

  chat.move(otherTab, -42, 8);
  const almostExpired = chat.flush(cursorChatLifetime);
  assert.equal(almostExpired.updates[0].ttlMs, 100);
  assert.equal(almostExpired.removed.length, cursorChatStreamLimit - 1);
  assert.deepEqual(chat.flush(cursorChatLifetime + 100), { type: 'cursor-chat', updates: [], removed: [fresh.id] });
  assert.equal(chat.flush(cursorChatLifetime + 101), null);
  assert.equal(chat.idle, true);
});
