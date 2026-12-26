import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const dropped = (response) => response.status === 403 || response.status === 404;

test('edits converge, retry is idempotent, access is revoked and restart preserves state', { timeout: 25_000 }, async (t) => {
  const database = await temporaryDatabase();
  let app = await startServer(database.path);
  const sockets = [];
  t.after(async () => {
    await Promise.all(sockets.map((connection) => connection.close()));
    await app?.close();
    await database.close();
  });
  const [owner, editor, reader, outsider] = await Promise.all([
    account(app.url, 'Amélie'), account(app.url, 'Youssef'), account(app.url, 'Lou'), account(app.url, 'Lina'),
  ]);
  const created = await request(app.url, '/api/boards', {
    cookie: owner.cookie, method: 'POST', body: { name: 'Atelier partagé' },
  });
  const path = `/api/boards/${created.data.board.id}`;

  assert.equal((await request(app.url, path)).status, 401);
  assert.ok(dropped(await request(app.url, path, { cookie: outsider.cookie })));
  await assert.rejects(connectBoard(app.url, created.data.board.id, outsider.cookie).open);

  for (const [user, role] of [[editor, 'editor'], [reader, 'viewer']]) {
    const shared = await request(app.url, `${path}/share`, {
      cookie: owner.cookie, method: 'POST', body: { email: user.email, role },
    });
    assert.equal(shared.status, 200);
    assert.ok(shared.data.members.some((member) => member.userId === user.id && member.role === role));
  }

  const ownerSocket = connectBoard(app.url, created.data.board.id, owner.cookie);
  const editorSocket = connectBoard(app.url, created.data.board.id, editor.cookie);
  const readerSocket = connectBoard(app.url, created.data.board.id, reader.cookie);
  sockets.push(ownerSocket, editorSocket, readerSocket);
  await Promise.all(sockets.map((connection) => connection.open));
  await Promise.all(sockets.map((connection) => connection.next((m) => m.type === 'snapshot')));

  editorSocket.send({ type: 'presence', x: 10, y: 20, active: true });
  const presence = await ownerSocket.next((m) => m.type === 'presence' && m.peers.some((p) => p.userId === editor.id && p.x === 10));
  assert.equal(presence.peers.find((p) => p.userId === editor.id).y, 20);

  const object = { id: randomUUID(), type: 'sticky', x: 0, y: 0, w: 160, h: 140, text: 'Commencer', color: '#fff3ad' };
  const create = { id: randomUUID(), kind: 'create', object };
  ownerSocket.send({ type: 'op', op: create });
  await editorSocket.next((m) => m.type === 'op' && m.op.id === create.id);

  const illegal = { id: randomUUID(), kind: 'delete', objectId: object.id };
  readerSocket.send({ type: 'op', op: illegal });
  await readerSocket.next((m) => m.type === 'error');

  const move = { id: randomUUID(), kind: 'update', objectId: object.id, patch: { x: 80, y: 32 } };
  const text = { id: randomUUID(), kind: 'update', objectId: object.id, patch: { text: 'Prêt' } };
  ownerSocket.send({ type: 'op', op: move });
  editorSocket.send({ type: 'op', op: text });
  const accepted = await ownerSocket.next((m) => m.type === 'op' && m.op.id === text.id);
  await editorSocket.next((m) => m.type === 'op' && m.op.id === move.id);
  await editorSocket.close();
  const reconnected = connectBoard(app.url, created.data.board.id, editor.cookie);
  sockets.push(reconnected);
  await reconnected.open;
  const snapshot = await reconnected.next((m) => m.type === 'snapshot');
  assert.deepEqual(snapshot.objects.map(({ id, x, y, text: value }) => [id, x, y, value]), [[object.id, 80, 32, 'Prêt']]);
  reconnected.send({ type: 'op', op: text });
  const ack = await reconnected.next((m) => m.type === 'ack' && m.opId === text.id);
  assert.ok(ack.revision >= accepted.revision);
  const beforeRevoke = await request(app.url, path, { cookie: owner.cookie });
  assert.equal(beforeRevoke.data.revision, snapshot.revision);

  const revokedSocket = once(reconnected.socket, 'close');
  const revoked = await request(app.url, `${path}/share?email=${encodeURIComponent(editor.email)}`, {
    cookie: owner.cookie, method: 'DELETE',
  });
  assert.ok(revoked.status >= 200 && revoked.status < 300);
  await revokedSocket;
  assert.ok(dropped(await request(app.url, path, { cookie: editor.cookie })));
  await Promise.all(sockets.map((connection) => connection.close()));

  await app.close();
  app = await startServer(database.path);
  const restored = await request(app.url, path, { cookie: owner.cookie });
  assert.equal(restored.data.revision, snapshot.revision);
  assert.deepEqual(restored.data.objects, snapshot.objects);
});

test('a commenter can write and resolve a discussion while a reader cannot post', { timeout: 15_000 }, async (t) => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, commenter, viewer] = await Promise.all([
    account(app.url, 'Tess'), account(app.url, 'Ali'), account(app.url, 'Camille'),
  ]);
  const { data } = await request(app.url, '/api/boards', {
    cookie: owner.cookie, method: 'POST', body: { name: 'Revue asynchrone' },
  });
  const path = `/api/boards/${data.board.id}`;
  for (const [user, role] of [[commenter, 'commenter'], [viewer, 'viewer']]) {
    await request(app.url, `${path}/share`, { cookie: owner.cookie, method: 'POST', body: { email: user.email, role } });
  }
  const rejected = await request(app.url, `${path}/comments`, {
    cookie: viewer.cookie, method: 'POST', body: { text: 'Accès lecteur' },
  });
  assert.ok(dropped(rejected));
  const discussion = await request(app.url, `${path}/comments`, {
    cookie: commenter.cookie, method: 'POST', body: { text: 'Le retour est prêt.' },
  });
  assert.equal(discussion.data.comment.text, 'Le retour est prêt.');
  const resolved = await request(app.url, `${path}/comments/${discussion.data.comment.id}`, {
    cookie: owner.cookie, method: 'PATCH', body: { resolved: true },
  });
  assert.equal(resolved.data.comment.resolved, true);
});

test('busy rooms preserve revision order and scope idempotency to the author', { timeout: 20_000 }, async (t) => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  const sockets = [];
  t.after(async () => {
    await Promise.all(sockets.map((connection) => connection.close()));
    await app.close();
    await database.close();
  });
  const owner = await account(app.url, 'Auteur');
  const { data } = await request(app.url, '/api/boards', { cookie: owner.cookie, method: 'POST', body: { name: 'Rafales' } });
  const path = `/api/boards/${data.board.id}`;
  const actors = [owner];
  for (let offset = 1; offset < 24; offset += 5) {
    const reviewers = await Promise.all(Array.from({ length: Math.min(5, 24 - offset) }, (_, index) => account(app.url, `Participant ${offset + index}`)));
    for (const reviewer of reviewers) {
      const role = actors.length === 23 ? 'viewer' : 'editor';
      await request(app.url, `${path}/share`, { cookie: owner.cookie, method: 'POST', body: { email: reviewer.email, role } });
      actors.push(reviewer);
    }
  }
  sockets.push(...actors.map(({ cookie }) => connectBoard(app.url, data.board.id, cookie)));
  const snapshots = await Promise.all(sockets.map((connection) => connection.next((message) => message.type === 'snapshot')));
  const reader = sockets.at(-1);
  assert.equal(snapshots.at(-1).board.role, 'viewer');
  const received = [sockets[0], reader].map(({ socket }) => {
    const frames = [];
    socket.on('message', (raw, binary) => {
      const message = JSON.parse(raw.toString());
      if (message.type === 'op' || message.type === 'ops') frames.push({ raw, message, binary });
    });
    return frames;
  });
  const sameId = randomUUID();
  const text = (index) => `Été 🎨 — Київ « ${index} »`;
  const object = (index) => ({
    id: randomUUID(), type: 'rect', x: index * 100, y: 0, w: 70, h: 70, text: text(index),
  });
  for (let index = 0; index < 10; index += 1) {
    const id = index === 0 ? sameId : randomUUID();
    sockets[0].send({ type: 'op', op: { id, kind: 'create', object: object(index) } });
  }
  sockets[1].send({ type: 'op', op: { id: sameId, kind: 'create', object: object(10) } });
  await Promise.all([sockets[0], reader].map(socket => socket.next(message => message.type === 'op' && message.revision === 11)));
  assert.deepEqual(received[1], received[0]);
  assert.ok(received[0].some(({ message }) => message.type === 'ops' && message.operations.length > 1));
  const commits = received[0].flatMap(({ message }) => message.type === 'ops' ? message.operations : [message]);
  assert.deepEqual(commits.map(({ revision }) => revision), Array.from({ length: 11 }, (_, index) => index + 1));
  assert.equal(commits.filter(({ op }) => op.id === sameId).length, 2);
  assert.deepEqual(commits.map(({ op }) => op.object.text).sort(), Array.from({ length: 11 }, (_, index) => text(index)).sort());

  const singleId = randomUUID();
  const single = object(11);
  sockets[0].send({ type: 'op', op: { id: singleId, kind: 'create', object: single } });
  await Promise.all([sockets[0], reader].map(socket => socket.next(message => message.type === 'op' && message.op.id === singleId)));
  assert.deepEqual(received[1], received[0]);
  assert.ok(received[0].every(({ binary }) => binary === false));
  const frame = received[0].at(-1).message;
  assert.equal(frame.type, 'op');
  assert.equal(frame.op.object.text, single.text);
  assert.equal(frame.revision, 12);
  const metadata = await request(app.url, `${path}?metadata=1`, { cookie: owner.cookie });
  assert.equal(metadata.data.revision, 12);
  assert.deepEqual(metadata.data.objects, []);
  const full = await request(app.url, path, { cookie: owner.cookie });
  assert.equal(full.data.objects.length, 12);
});

test('opening metadata omits the roster without changing account and board access', async (t) => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, reader, outsider] = await Promise.all([
    account(app.url, 'Propriétaire'), account(app.url, 'Lecteur'), account(app.url, 'Compte externe'),
  ]);
  const { data: { board } } = await request(app.url, '/api/boards', {
    cookie: owner.cookie, method: 'POST', body: { name: 'Métadonnées d’ouverture' },
  });
  const path = `/api/boards/${board.id}`;
  const openingPath = `${path}?metadata=1&members=0`;
  assert.equal((await request(app.url, `${path}/share`, {
    method: 'POST', cookie: owner.cookie, body: { email: reader.email, role: 'viewer' },
  })).status, 200);

  for (const actor of [owner, reader]) {
    const options = { cookie: actor.cookie, headers: { 'X-Canevif-Account': actor.id } };
    const standard = await request(app.url, `${path}?metadata=1`, options);
    const { members, ...metadata } = standard.data;
    assert.equal(members.length, 2);
    assert.equal(members.find(member => member.userId === owner.id).email, actor === owner ? owner.email : '');
    assert.deepEqual(await request(app.url, openingPath, options), { ...standard, data: metadata });
    const { data: full } = await request(app.url, `${path}?members=0`, options);
    assert.deepEqual(full.members, members);
    const connection = connectBoard(app.url, board.id, actor.cookie, [['account', actor.id]]);
    try { assert.deepEqual((await connection.next(message => message.type === 'snapshot')).members, members); }
    finally { await connection.close(); }
  }
  assert.ok(dropped(await request(app.url, openingPath, { cookie: outsider.cookie })));
  const wrongAccount = await request(app.url, openingPath, { cookie: reader.cookie, headers: { 'X-Canevif-Account': owner.id } });
  assert.equal(wrongAccount.status, 403);
  assert.equal(wrongAccount.data.code, 'board_account_changed');
});
