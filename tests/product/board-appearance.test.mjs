import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { boardAppearanceInput, boardBackgroundInput } from '../../server/board-appearance.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const pathOf = id => `/api/boards/${id}`;

async function fixture(t, names = []) {
  const database = await temporaryDatabase();
  let app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, ...members] = await Promise.all(['Sonia', ...names].map(name => account(app.url, name)));
  const call = (user, path, method = 'GET', body) => request(app.url, path, { cookie: user?.cookie, method, body });
  const create = async () => (await call(owner, '/api/boards', 'POST', { name: 'Tableau graphique' })).data.board;
  const share = (id, user, role) => call(owner, `${pathOf(id)}/share`, 'POST', { email: user.email, role });
  const snapshot = async (id, user = owner) => (await call(user, pathOf(id))).data;
  const read = (id, user = owner) => call(user, `${pathOf(id)}/appearance`);
  const update = (id, background, draftScope, user = owner) => call(user, `${pathOf(id)}/appearance`, 'PATCH', { background, draftScope });
  const open = async (id, user = owner) => {
    const socket = connectBoard(app.url, id, user.cookie);
    await socket.open;
    await socket.next(event => event.type === 'snapshot');
    return socket;
  };
  return { database, owner, members, call, create, share, snapshot, read, update, open,
    async restart() { await app.close(); app = await startServer(database.path); },
  };
}

test('board backgrounds accept precisely the portable palette IDs and require a current write-scope field', () => {
  for (const background of ['mist', 'white', 'sand', 'mint', 'sky', 'lilac', 'rose', 'fog', 'slate', 'graphite', 'night']) {
    assert.equal(boardBackgroundInput(background), background);
    assert.deepEqual(boardAppearanceInput({ background, draftScope: 'current-scope' }), { background, draftScope: 'current-scope' });
  }
  for (const background of ['white ', 'MINT', '#fcf', null, { name: 'white' }]) {
    assert.throws(() => boardBackgroundInput(background), { status: 400 });
  }
  for (const input of [{ background: 'sky' }, { background: 'sky', draftScope: null },
    { background: 'sky', draftScope: 'current-scope', revision: 0 }]) {
    assert.throws(() => boardAppearanceInput(input), { status: 400 });
  }
});

test('a board editor changes appearance for current members without canvas history or repeated events', async t => {
  const f = await fixture(t, ['Lars', 'Clara', 'Sylvie', 'Mina']);
  const [editor, reader, commenter, outsider] = f.members;
  const { id } = await f.create();
  const other = await f.create();
  assert.equal((await f.share(id, editor, 'editor')).status, 200);
  assert.equal((await f.share(id, reader, 'viewer')).status, 200);
  assert.equal((await f.share(id, commenter, 'commenter')).status, 200);
  const before = await f.snapshot(id, editor);
  assert.equal(Object.hasOwn(before.board, 'background'), false);
  assert.deepEqual((await f.read(id, reader)).data, { background: 'mist' });
  assert.deepEqual((await f.read(id, commenter)).data, { background: 'mist' });
  assert.equal((await f.read(id, null)).status, 401);
  assert.equal((await f.read(id, outsider)).status, 404);
  assert.equal((await f.update(id, 'sky', before.draftScope, outsider)).status, 404);
  for (const user of [reader, commenter]) assert.equal((await f.update(id, 'sand', before.draftScope, user)).status, 403);
  assert.equal((await f.update(id, 'lilac', 'stale-scope', editor)).data.code, 'write_scope_changed');

  const writer = await f.open(id, editor);
  const observer = await f.open(id, reader);
  const unrelated = await f.open(other.id);
  const mainEvents = [];
  const foreignEvents = [];
  for (const [connection, messages] of [[observer, mainEvents], [unrelated, foreignEvents]]) {
    connection.socket.on('message', raw => {
      const event = JSON.parse(raw);
      if (event.type === 'board-background') messages.push(event);
    });
  }
  assert.deepEqual((await f.update(id, 'blue', before.draftScope, editor)).data.code, 'invalid_request');
  assert.deepEqual((await f.update(id, 'night', before.draftScope, editor)).data, { background: 'night' });
  assert.deepEqual(await observer.next(event => event.type === 'board-background' && event.background === 'night'), {
    type: 'board-background', background: 'night',
  });
  assert.deepEqual((await f.update(id, 'night', before.draftScope, editor)).data, { background: 'night' });
  const after = await f.snapshot(id, editor);
  assert.deepEqual(after, { ...before, board: { ...before.board, background: 'night' } });
  assert.deepEqual((await f.call(reader, `${pathOf(id)}/history`)).data, { history: [] });
  const metadata = (await f.call(reader, `${pathOf(id)}?metadata=1`)).data;
  assert.equal(metadata.board.background, 'night');
  const library = (await f.call(reader, '/api/boards')).data.boards;
  assert.equal(library[0].background, 'night');
  const fresh = await f.open(id, commenter);
  assert.equal((await fresh.next(event => event.type === 'snapshot')).board.background, 'night');
  assert.deepEqual((await f.update(id, 'mist', before.draftScope, editor)).data, { background: 'mist' });
  await observer.next(event => event.type === 'board-background' && event.background === 'mist');
  assert.deepEqual((await f.update(id, 'mist', before.draftScope, editor)).data, { background: 'mist' });
  assert.deepEqual(await f.snapshot(id, editor), before);
  for (const connection of [writer, unrelated]) connection.send({ type: 'presence', x: 61, y: 78, active: true });
  await Promise.all([observer, unrelated].map(connection => connection.next(event =>
    event.type === 'presence' && event.peers.some(peer => peer.x === 61))));
  assert.deepEqual(mainEvents, [{ type: 'board-background', background: 'night' }, { type: 'board-background', background: 'mist' }]);
  assert.deepEqual(foreignEvents, []);

  const revoked = once(observer.socket, 'close');
  assert.equal((await f.call(f.owner, `${pathOf(id)}/share?email=${encodeURIComponent(reader.email)}`, 'DELETE')).status, 200);
  assert.equal((await revoked)[0], 1008);
  assert.equal((await f.read(id, reader)).status, 404);
  await f.share(id, editor, 'viewer');
  assert.equal((await f.update(id, 'lilac', before.draftScope, editor)).status, 403);
  await f.share(id, editor, 'editor');
  assert.equal((await f.update(id, 'lilac', before.draftScope, editor)).data.code, 'write_scope_changed');
});

test('appearance stays independent of details and persists through portable import, duplicate, restart and archive recovery', async t => {
  const f = await fixture(t);
  const sticky = { id: randomUUID(), type: 'sticky', x: 7, y: 9, w: 110, h: 110, text: 'Contenu visible' };
  const imported = await f.call(f.owner, '/api/boards/import', 'POST', {
    name: 'Graphisme portable', background: 'sand', objects: [sticky],
  });
  assert.equal(imported.status, 201);
  const { id } = imported.data.board;
  const path = pathOf(id);
  assert.equal(imported.data.board.background, 'sand');
  assert.equal(imported.data.board.description, null);
  const badImport = await f.call(f.owner, '/api/boards/import', 'POST', { name: 'Fond inconnu', background: '#333', objects: [] });
  assert.equal(badImport.status, 400);
  const before = await f.snapshot(id);
  const details = await f.call(f.owner, path, 'PATCH', { description: 'Description indépendante', status: 'draft' });
  assert.equal(details.data.board.background, 'sand');
  assert.deepEqual((await f.update(id, 'mint', before.draftScope)).data, { background: 'mint' });
  assert.equal((await f.snapshot(id)).board.description, 'Description indépendante');
  await f.restart();
  assert.deepEqual((await f.read(id)).data, { background: 'mint' });
  const copy = (await f.call(f.owner, `${path}/duplicate`, 'POST')).data.board;
  assert.equal(copy.background, 'mint');
  assert.deepEqual((await f.read(copy.id)).data, { background: 'mint' });

  const { version } = (await f.call(f.owner, `${path}/versions`, 'POST', { name: 'Contenu historique' })).data;
  const preview = (await f.call(f.owner, `${path}/versions/${version.id}`)).data;
  assert.deepEqual(preview.objects, [sticky]);
  assert.equal(Object.hasOwn(preview, 'background'), false);
  const historical = (await f.call(f.owner, `${path}/versions/${version.id}`, 'POST')).data.board;
  // La copie d’une version reprend le fond qu’avait le tableau (1.0.5) ; l’aperçu ne l’annonce qu’à une page qui le demande.
  assert.equal(historical.background, 'mint');
  assert.deepEqual((await f.read(historical.id)).data, { background: 'mint' });

  assert.equal((await f.call(f.owner, path, 'DELETE')).status, 200);
  assert.equal((await f.read(id)).status, 404);
  const restored = await f.call(f.owner, `${path}/restore`, 'POST');
  assert.equal(restored.status, 200);
  assert.equal(restored.data.board.background, 'mint');
  assert.deepEqual((await f.read(id)).data, { background: 'mint' });
  assert.equal((await f.update(id, 'slate', before.draftScope)).data.code, 'write_scope_changed');
  const active = await f.snapshot(id);
  assert.deepEqual((await f.update(id, 'mist', active.draftScope)).data, { background: 'mist' });
  const sql = new DatabaseSync(f.database.path);
  try {
    assert.equal(sql.prepare('SELECT background FROM board_appearance WHERE board_id = ?').get(id), undefined);
    assert.equal(sql.prepare('SELECT description FROM board_details WHERE board_id = ?').get(id).description, 'Description indépendante');
  } finally {
    sql.close();
  }
});
