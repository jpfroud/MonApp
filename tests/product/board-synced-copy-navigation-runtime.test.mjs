import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { account, connectBoard, startServer, temporaryDatabase } from './support.mjs';

const pathOf = board => `/api/boards/${board.id}`;
const copiesOf = board => `${pathOf(board)}/synced-copies`;
const destination = (board, objectId) => ({ boardId: board.id, boardName: board.name, objectId });
const inOrder = (left, right) => left.boardId.localeCompare(right.boardId) || left.objectId.localeCompare(right.objectId);

async function fixture(t) {
  const database = await temporaryDatabase();
  let server;
  const sockets = [];
  t.after(async () => {
    try { await Promise.all(sockets.map(socket => socket.close())); }
    finally { try { await server?.close(); } finally { await database.close(); } }
  });
  server = await startServer(database.path, { secureCookies: false, staticDir: null });

  async function call(actor, path, { method = 'GET', body, pin = actor.id, status = 200, code } = {}) {
    const response = await fetch(server.url + path, {
      method, signal: AbortSignal.timeout(5_000), headers: {
        Cookie: actor.cookie, ...(pin && { 'X-Canevif-Account': pin }),
        ...(method !== 'GET' && { Origin: server.url }), ...(body !== undefined && { 'Content-Type': 'application/json' }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    const data = await response.json();
    assert.equal(response.status, status, `${method} ${path} ${data.code ?? ''}`);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    if (code) assert.equal(data.code, code);
    return data;
  }

  async function board(owner, name) {
    const { board } = await call(owner, '/api/boards', { method: 'POST', body: { name }, status: 201 });
    return board;
  }

  function share(owner, member, target) {
    return call(owner, `${pathOf(target)}/share`, { method: 'POST', body: { email: member.email, role: 'viewer' } });
  }

  async function writer(owner, board) {
    const live = connectBoard(server.url, board.id, owner.cookie);
    sockets.push(live);
    await live.open;
    const { draftScope } = await live.next(event => event.type === 'snapshot');
    assert.ok(draftScope);
    return async operation => {
      const op = { ...operation, id: randomUUID() };
      live.send({ type: 'op', op, draftScope });
      const accepted = await live.next(event => event.op?.id === op.id || event.opId === op.id);
      assert.equal(accepted.type, 'op', accepted.code);
      return accepted.revision;
    };
  }

  async function inserter(owner, target, source, object) {
    const { draftScope } = await call(owner, pathOf(target));
    assert.ok(draftScope);
    return async (id = randomUUID()) => {
      const created = await call(owner, copiesOf(target), { method: 'POST', status: 201, body: {
        id, sourceBoardId: source.id, sourceObjectId: object.id, draftScope, x: 80, y: 70,
      } });
      assert.equal(created.copyId, id);
      return destination(target, id);
    };
  }

  const nav = (actor, board, objectId, options = {}, query = '') =>
    call(actor, `${copiesOf(board)}/${objectId}${query}`, options);
  return { actor: name => account(server.url, name), call, board, share, writer, inserter, nav };
}

function sticky(text, id = randomUUID()) {
  return { id, type: 'sticky', x: 0, y: 0, w: 180, h: 100, text };
}

test('navigation resolves original and copy anchors, filters inaccessible boards and binds both generations', { timeout: 20_000 }, async t => {
  const f = await fixture(t);
  const [owner, reader, targetOnly, sourceOnly] = await Promise.all([
    'Propriétaire de navigation', 'Lectrice des deux tableaux', 'Lecteur de la cible', 'Lectrice de l’original',
  ].map(f.actor));
  const source = await f.board(owner, 'Original de recette');
  const visible = await f.board(owner, 'Copie accessible');
  const hidden = await f.board(owner, 'Destination confidentielle de recette');
  const original = sticky('Texte synthétique absent du parcours de navigation.');
  const writeSource = await f.writer(owner, source);
  await writeSource({ kind: 'create', object: original });
  const createVisible = await f.inserter(owner, visible, source, original);
  const createHidden = await f.inserter(owner, hidden, source, original);
  const first = await createVisible();
  const second = await createVisible();
  const secret = await createHidden();
  await f.share(owner, reader, source);
  await f.share(owner, reader, visible);
  await f.share(owner, targetOnly, visible);
  await f.share(owner, sourceOnly, source);

  const anchor = destination(source, original.id);
  const expected = copies => ({ navigation: { original: anchor, copies: copies.toSorted(inOrder), nextCursor: null } });
  const visibleRevision = (await f.call(owner, pathOf(visible))).revision;
  assert.deepEqual(await f.nav(owner, source, original.id), expected([first, second, secret]));
  assert.deepEqual(await f.nav(owner, hidden, secret.objectId), expected([first, second, secret]));
  assert.deepEqual(await f.nav(reader, source, original.id), expected([first, second]));
  assert.deepEqual(await f.nav(reader, visible, second.objectId), expected([first, second]));
  assert.deepEqual(await f.nav(sourceOnly, source, original.id), expected([]));
  assert.equal((await f.call(owner, pathOf(visible))).revision, visibleRevision);

  const unreadable = { status: 404, code: 'board_not_found' };
  const unavailable = { status: 404, code: 'synced_copy_source_unavailable' };
  const badPin = { status: 403, code: 'synced_copy_account_changed' };
  const denied = await f.nav(targetOnly, visible, first.objectId, unavailable);
  assert.deepEqual(Object.keys(denied).sort(), ['code', 'message']);
  for (const confidential of [source.id, source.name, original.id, original.text]) {
    assert.ok(!JSON.stringify(denied).includes(confidential));
  }
  await f.nav(targetOnly, source, original.id, unreadable);
  await f.nav(sourceOnly, visible, first.objectId, unreadable);
  await f.nav(reader, hidden, secret.objectId, unreadable);
  await f.nav(owner, source, original.id, { ...badPin, pin: null });
  await f.nav(owner, source, original.id, { ...badPin, pin: reader.id });
  await f.nav(owner, source, original.id, { status: 400, code: 'invalid_request' }, '?cursor=!');

  const writeVisible = await f.writer(owner, visible);
  await writeVisible({ kind: 'delete', objectId: second.objectId });
  assert.deepEqual(await f.nav(reader, visible, first.objectId), expected([first]));
  await f.nav(reader, visible, second.objectId, unavailable);
  await writeVisible({ kind: 'create', object: sticky('Une nouvelle génération dans la cible.', second.objectId) });
  assert.deepEqual(await f.nav(reader, source, original.id), expected([first]));
  assert.deepEqual(await f.nav(reader, visible, second.objectId), {
    navigation: { original: second, copies: [], nextCursor: null },
  });

  await writeSource({ kind: 'delete', objectId: original.id });
  await f.nav(reader, visible, first.objectId, unavailable);
  await writeSource({ kind: 'create', object: sticky('Nouvelle génération de l’original.', original.id) });
  await f.nav(reader, visible, first.objectId, unavailable);
  await f.nav(owner, hidden, secret.objectId, unavailable);
  assert.deepEqual(await f.nav(reader, source, original.id), expected([]));
  assert.deepEqual((await f.call(reader, copiesOf(visible))).copies, [{ id: first.objectId }]);
});

test('navigation paginates after filtering hidden destinations', { timeout: 30_000 }, async t => {
  const f = await fixture(t);
  const owner = await f.actor('Propriétaire de pagination');
  const reader = await f.actor('Lecteur de la liste paginée');
  const source = await f.board(owner, 'Source paginée');
  const targets = [
    await f.board(owner, 'Première destination de pagination'),
    await f.board(owner, 'Deuxième destination de pagination'),
  ].sort((left, right) => left.id.localeCompare(right.id));
  const [hidden, visible] = targets;
  const original = sticky('Source pour la pagination des copies.');
  const write = await f.writer(owner, source);
  await write({ kind: 'create', object: original });
  await f.share(owner, reader, source);
  await f.share(owner, reader, visible);
  const createHidden = await f.inserter(owner, hidden, source, original);
  for (let index = 0; index < 3; index++) await createHidden();
  const createVisible = await f.inserter(owner, visible, source, original);
  const allVisible = [];
  for (let index = 0; index < 51; index++) allVisible.push(await createVisible());
  allVisible.sort(inOrder);

  const { navigation: first } = await f.nav(reader, source, original.id);
  assert.deepEqual(first.original, destination(source, original.id));
  assert.deepEqual(first.copies, allVisible.slice(0, 50));
  assert.equal(typeof first.nextCursor, 'string');
  assert.ok(first.nextCursor.length > 0);
  const cursor = encodeURIComponent(first.nextCursor);
  const { navigation: relative } = await f.nav(reader, visible, allVisible[0].objectId);
  assert.deepEqual(relative.original, first.original);
  assert.deepEqual(relative.copies, first.copies);
  assert.equal(typeof relative.nextCursor, 'string');
  const { navigation: second } = await f.nav(reader, source, original.id, {}, `?cursor=${cursor}`);
  assert.deepEqual(second, { original: first.original, copies: allVisible.slice(50), nextCursor: null });
  await f.nav(reader, source, original.id, { status: 400, code: 'invalid_request' }, `?cursor=${cursor}&cursor=${cursor}`);
});
