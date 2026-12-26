import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { boardCoverJpeg as jpeg, jpegSegment as segment } from '../support/board-cover-fixture.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const boardPath = id => `/api/boards/${id}`;
const coverPath = id => `${boardPath(id)}/cover`;
const note = () => ({ id: randomUUID(), type: 'sticky', x: 8, y: 9, w: 120, h: 120, text: 'Contenu indépendant de la couverture' });

function summary(bytes) {
  return { tag: createHash('sha256').update(bytes).digest('hex'), width: 480, height: 270, byteLength: bytes.length };
}

async function fixture(t) {
  const database = await temporaryDatabase();
  const sockets = [];
  const closeSockets = () => Promise.all(sockets.splice(0).map(socket => socket.close()));
  let app;
  t.after(async () => {
    try { await closeSockets(); await app?.close(); }
    finally { await database.close(); }
  });
  const start = () => startServer(database.path, { secureCookies: false });
  app = await start();
  const [owner, editor, reader, outsider] = await Promise.all(['Iris', 'Alix', 'Camille', 'Robin'].map(name => account(app.url, name)));
  const call = (actor, path, method = 'GET', body) => request(app.url, path, { cookie: actor?.cookie, method, body });
  const share = (id, user, role) => call(owner, `${boardPath(id)}/share`, 'POST', { email: user.email, role });

  async function importScene(objects) {
    const result = await call(owner, '/api/boards/import', 'POST', { name: 'Couverture de recette', objects });
    assert.equal(result.status, 201);
    return result.data.board.id;
  }

  async function snapshot(id, actor = owner) {
    const result = await call(actor, boardPath(id));
    assert.equal(result.status, 200);
    return result.data;
  }

  async function read(id, actor, method = 'GET', headers = {}) {
    const response = await fetch(`${app.url}${coverPath(id)}`, {
      method, headers: { ...(actor && { Cookie: actor.cookie }), ...headers }, signal: AbortSignal.timeout(4_000),
    });
    return { status: response.status, headers: response.headers, bytes: Buffer.from(await response.arrayBuffer()) };
  }

  async function write(id, actor, draftScope, image, expectedTag, { pin = actor.id, extra = {} } = {}) {
    const response = await fetch(`${app.url}${coverPath(id)}`, {
      method: 'PUT', headers: { Cookie: actor.cookie, 'Content-Type': 'application/json', ...(pin !== null && { 'X-Canevif-Account': pin }) },
      body: JSON.stringify({ image: Buffer.isBuffer(image) ? image.toString('base64') : image, expectedTag, draftScope, ...extra }),
      signal: AbortSignal.timeout(4_000),
    });
    return { status: response.status, data: await response.json() };
  }

  async function open(id, actor) {
    const live = connectBoard(app.url, id, actor.cookie);
    sockets.push(live);
    await live.open;
    await live.next(event => event.type === 'snapshot');
    return live;
  }

  return { owner, editor, reader, outsider, call, share, importScene, snapshot, read, write, open,
    async restart() { await closeSockets(); await app.close(); app = await start(); },
  };
}

function assertJpeg(result, expected, head = false) {
  assert.equal(result.status, 200);
  assert.equal(result.headers.get('content-type'), 'image/jpeg');
  assert.equal(result.headers.get('content-length'), String(expected.length));
  assert.equal(result.headers.get('cache-control'), 'private, no-store');
  assert.equal(result.headers.get('cross-origin-resource-policy'), 'same-origin');
  assert.equal(result.headers.has('set-cookie'), false);
  assert.deepEqual(result.bytes, head ? Buffer.alloc(0) : expected);
}

async function drain(live) {
  const pong = once(live.socket, 'pong', { signal: AbortSignal.timeout(4_000) });
  live.socket.ping();
  await pong;
}

test('covers keep private JPEG delivery and owner account guards with atomic compare-and-set and no-op writes', { timeout: 16_000 }, async t => {
  const f = await fixture(t);
  const id = await f.importScene([note()]);
  assert.equal((await f.share(id, f.editor, 'editor')).status, 200);
  assert.equal((await f.share(id, f.reader, 'viewer')).status, 200);
  const initial = await f.snapshot(id);
  const scope = initial.draftScope;
  const editorScope = (await f.snapshot(id, f.editor)).draftScope;
  assert.ok(scope && editorScope && scope !== editorScope);
  assert.equal(Object.hasOwn(initial.board, 'coverTag'), false);
  assert.equal((await f.read(id, f.reader)).status, 404);
  assert.equal((await f.read(id, null)).status, 401);
  assert.equal((await f.read(id, f.outsider, 'HEAD')).status, 404);

  const first = jpeg();
  const second = jpeg(2);
  for (const pin of [null, f.editor.id]) {
    const response = await f.write(id, f.owner, scope, first, null, { pin });
    assert.equal(response.status, 403);
    assert.equal(response.data.code, 'board_cover_account_changed');
  }
  const staleScope = await f.write(id, f.owner, editorScope, first, null);
  assert.equal(staleScope.status, 403);
  assert.equal(staleScope.data.code, 'write_scope_changed');
  assert.equal((await f.write(id, f.editor, editorScope, first, null)).status, 403);
  assert.equal((await f.write(id, f.reader, scope, first, null)).status, 403);
  assert.equal((await f.write(id, f.outsider, scope, first, null)).status, 404);

  const withExif = Buffer.concat([first.subarray(0, 2), segment(0xe1, [69, 120, 105, 102, 0, 0]), first.subarray(2)]);
  for (const result of [
    await f.write(id, f.owner, scope, withExif, null),
    await f.write(id, f.owner, scope, `data:image/jpeg;base64,${first.toString('base64')}`, null),
    await f.write(id, f.owner, scope, first, 'A'.repeat(64)),
    await f.write(id, f.owner, scope, first, undefined),
    await f.write(id, f.owner, scope, first, null, { extra: { width: 480 } }),
  ]) {
    assert.equal(result.status, 400);
    assert.equal(result.data.code, 'invalid_request');
  }
  assert.equal((await f.read(id, f.owner)).status, 404);

  const [observer, revokedReader] = await Promise.all([f.open(id, f.owner), f.open(id, f.reader)]);
  const coverEvents = [];
  observer.socket.on('message', raw => {
    const event = JSON.parse(raw.toString());
    if (event.type === 'board-cover-changed') coverEvents.push(event);
  });
  const competing = await Promise.all([first, second].map(bytes => f.write(id, f.owner, scope, bytes, null)));
  assert.deepEqual(competing.map(result => result.status).sort(), [200, 409]);
  const winner = competing.findIndex(result => result.status === 200);
  const acceptedBytes = [first, second][winner];
  const otherBytes = [second, first][winner];
  const accepted = summary(acceptedBytes);
  const alternative = summary(otherBytes);
  assert.deepEqual(competing[winner].data, { cover: accepted });
  assert.equal(competing[1 - winner].data.code, 'board_cover_changed');
  await observer.next(event => event.type === 'board-cover-changed' && event.tag === accepted.tag);
  assertJpeg(await f.read(id, f.owner), acceptedBytes);
  assertJpeg(await f.read(id, f.editor), acceptedBytes);
  assertJpeg(await f.read(id, f.reader), acceptedBytes);
  assertJpeg(await f.read(id, f.reader, 'HEAD'), acceptedBytes, true);
  assert.equal((await f.read(id, f.reader, 'GET', { Origin: 'https://foreign.example.test' })).status, 403);
  assert.equal((await f.read(id, f.outsider)).status, 404);
  assert.equal((await f.snapshot(id, f.reader)).board.coverTag, accepted.tag);
  const library = await f.call(f.reader, '/api/boards');
  assert.deepEqual(library.data.boards.find(board => board.id === id).coverTag, accepted.tag);

  assert.deepEqual(await f.write(id, f.owner, scope, acceptedBytes, accepted.tag), { status: 200, data: { cover: accepted } });
  const stale = await f.write(id, f.owner, scope, otherBytes, null);
  assert.equal(stale.status, 409);
  assert.equal(stale.data.code, 'board_cover_changed');
  assert.deepEqual(await f.write(id, f.owner, scope, otherBytes, accepted.tag), { status: 200, data: { cover: alternative } });
  await observer.next(event => event.type === 'board-cover-changed' && event.tag === alternative.tag);
  assert.equal((await f.write(id, f.owner, scope, null, accepted.tag)).status, 409);

  const closed = once(revokedReader.socket, 'close', { signal: AbortSignal.timeout(4_000) });
  assert.equal((await f.call(f.owner, `${boardPath(id)}/share?email=${encodeURIComponent(f.reader.email)}`, 'DELETE')).status, 200);
  assert.equal((await closed)[0], 1008);
  for (const method of ['GET', 'HEAD']) assert.equal((await f.read(id, f.reader, method)).status, 404);
  assertJpeg(await f.read(id, f.owner), otherBytes);

  assert.deepEqual(await f.write(id, f.owner, scope, null, alternative.tag), { status: 200, data: { cover: null } });
  await observer.next(event => event.type === 'board-cover-changed' && event.tag === null);
  assert.deepEqual(await f.write(id, f.owner, scope, null, null), { status: 200, data: { cover: null } });
  await drain(observer);
  assert.deepEqual(coverEvents, [accepted.tag, alternative.tag, null].map(tag => ({ type: 'board-cover-changed', tag })));
  const final = await f.snapshot(id);
  assert.equal(final.revision, initial.revision);
  assert.deepEqual(final.objects, initial.objects);
  assert.equal(Object.hasOwn(final.board, 'coverTag'), false);
  assert.deepEqual((await f.call(f.owner, `${boardPath(id)}/history`)).data, { history: [] });
});

test('a cover survives restart, ownership transfer and private archive recovery without scene revisions', { timeout: 16_000 }, async t => {
  const f = await fixture(t);
  const id = await f.importScene([note()]);
  const initial = await f.snapshot(id);
  const first = jpeg();
  assert.equal((await f.write(id, f.owner, initial.draftScope, first, null)).status, 200);
  const originalTag = summary(first).tag;
  assert.equal((await f.share(id, f.reader, 'viewer')).status, 200);

  await f.restart();
  assertJpeg(await f.read(id, f.reader), first);
  assert.equal((await f.snapshot(id)).board.coverTag, originalTag);
  const transferred = await f.call(f.owner, `${boardPath(id)}/ownership`, 'POST', { userId: f.reader.id });
  assert.equal(transferred.status, 200);
  assert.equal(transferred.data.board.ownerId, f.reader.id);
  assert.equal(transferred.data.board.coverTag, originalTag);
  assertJpeg(await f.read(id, f.owner), first);
  const formerScope = (await f.snapshot(id, f.owner)).draftScope;
  assert.equal((await f.write(id, f.owner, formerScope, null, originalTag)).status, 403);
  const promoted = await f.snapshot(id, f.reader);
  assert.equal(promoted.board.role, 'owner');
  const second = jpeg(2);
  const next = summary(second);
  assert.deepEqual(await f.write(id, f.reader, promoted.draftScope, second, originalTag), { status: 200, data: { cover: next } });

  assert.equal((await f.call(f.reader, boardPath(id), 'DELETE')).status, 200);
  assert.equal((await f.read(id, f.reader)).status, 404);
  await f.restart();
  assert.equal((await f.read(id, f.reader, 'HEAD')).status, 404);
  const restored = await f.call(f.reader, `${boardPath(id)}/restore`, 'POST');
  assert.equal(restored.status, 200);
  assert.equal(restored.data.board.id, id);
  assert.equal(restored.data.board.coverTag, next.tag);
  assertJpeg(await f.read(id, f.reader), second);
  assert.equal((await f.read(id, f.owner)).status, 404);
  const stale = await f.write(id, f.reader, promoted.draftScope, null, next.tag);
  assert.equal(stale.status, 403);
  assert.equal(stale.data.code, 'write_scope_changed');
  const final = await f.snapshot(id, f.reader);
  assert.notEqual(final.draftScope, promoted.draftScope);
  assert.equal(final.revision, initial.revision);
  assert.deepEqual(final.objects, initial.objects);
});

test('space membership grants effective cover reads and loses them when the inherited role is removed', { timeout: 16_000 }, async t => {
  const f = await fixture(t);
  const organization = await f.call(f.owner, '/api/organizations', 'POST', { name: 'Organisation de recette' });
  assert.equal(organization.status, 201);
  const orgPath = `/api/organizations/${organization.data.organization.id}`;
  const invite = await f.call(f.owner, `${orgPath}/invites`, 'POST');
  assert.equal(invite.status, 201);
  assert.equal((await f.call(f.reader, '/api/organization-invites/redeem', 'POST', { token: invite.data.token })).status, 200);
  const space = await f.call(f.owner, `${orgPath}/spaces`, 'POST', { name: 'Espace de recette' });
  assert.equal(space.status, 201);
  const spaceId = space.data.space.id;
  const memberPath = `/api/spaces/${spaceId}/members/${f.reader.id}`;
  assert.equal((await f.call(f.owner, memberPath, 'PUT', { role: 'viewer' })).status, 200);
  const board = await f.call(f.owner, '/api/boards', 'POST', { name: 'Couverture héritée', spaceId });
  assert.equal(board.status, 201);
  const { id } = board.data.board;
  const owner = await f.snapshot(id);
  assert.equal(owner.members.find(member => member.userId === f.reader.id)?.inheritedRole, 'viewer');
  const original = jpeg();
  assert.equal((await f.write(id, f.owner, owner.draftScope, original, null)).status, 200);
  assertJpeg(await f.read(id, f.reader, 'HEAD'), original, true);
  assert.equal((await f.read(id, f.outsider)).status, 404);

  assert.equal((await f.call(f.owner, memberPath, 'PUT', { role: 'editor' })).status, 200);
  const editor = await f.snapshot(id, f.reader);
  assert.equal(editor.board.role, 'editor');
  assertJpeg(await f.read(id, f.reader), original);
  assert.equal((await f.write(id, f.reader, editor.draftScope, null, summary(original).tag)).status, 403);
  assert.equal((await f.call(f.owner, memberPath, 'DELETE')).status, 200);
  for (const method of ['GET', 'HEAD']) assert.equal((await f.read(id, f.reader, method)).status, 404);
  assertJpeg(await f.read(id, f.owner), original);
  assert.equal((await f.snapshot(id)).revision, owner.revision);
});
