import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { account, startServer, temporaryDatabase } from './support.mjs';

const endpoint = '/api/boards/import-batch';
const boardPath = id => `/api/boards/${id}`;
const note = { id: 'same-note-id', type: 'sticky', x: -90, y: 60, w: 150, h: 94, text: 'Signal synthétique de recette' };
const frame = { id: 'frame', type: 'frame', x: 0, y: 0, w: 450, h: 280, text: 'Zone portable' };
const nested = { ...note, x: 30, y: 55, text: 'Note rattachée à la zone', frameParentId: frame.id };
const inputs = [
  { name: 'Première scène', objects: [note] },
  { name: 'Deuxième scène', objects: [frame, nested] },
];

async function expectStatus(pending, status, code) {
  const { status: actual, data } = await pending;
  assert.equal(actual, status, data?.code);
  if (code) assert.equal(data.code, code);
  return data;
}

async function fixture(t, names) {
  const database = await temporaryDatabase();
  const start = () => startServer(database.path, { staticDir: null, secureCookies: false });
  let app = await start();
  t.after(async () => { try { await app?.close(); } finally { await database.close(); } });
  const users = await Promise.all(names.map(name => account(app.url, name)));

  async function call(actor, path, { method = 'GET', body, pin = actor.id } = {}) {
    const response = await fetch(`${app.url}${path}`, {
      method, signal: AbortSignal.timeout(6_000), body: body === undefined ? undefined : JSON.stringify(body),
      headers: { Origin: app.url, Cookie: actor.cookie, ...(pin && { 'X-Canevif-Account': pin }),
        ...(body !== undefined && { 'Content-Type': 'application/json' }) },
    });
    assert.equal(response.headers.get('cache-control'), 'no-store');
    return { status: response.status, data: await response.json() };
  }

  function cutResponse(actor, body) {
    const bytes = JSON.stringify(body);
    return new Promise((resolve, reject) => {
      const req = httpRequest(`${app.url}${endpoint}`, { method: 'POST', signal: AbortSignal.timeout(6_000),
        headers: { Origin: app.url, Cookie: actor.cookie, 'X-Canevif-Account': actor.id, 'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(bytes) },
      }, response => {
        // The status headers are sent after commit. Discard the receipt body before consuming it.
        response.destroy();
        resolve(response.statusCode);
      });
      req.on('error', reject);
      req.end(bytes);
    });
  }

  return { users, call, cutResponse,
    post: (actor, body, pin = actor.id) => call(actor, endpoint, { method: 'POST', body, pin }),
    async listing(actor) { return (await expectStatus(call(actor, '/api/boards'), 200)).boards; },
    database(read) {
      const db = new DatabaseSync(database.path, { readOnly: true });
      try { return read(db); } finally { db.close(); }
    },
    async restart() { await app.close(); app = undefined; app = await start(); },
  };
}

test('private batch imports replay exactly after a lost response and fail if a member board is archived', { timeout: 18_000 }, async t => {
  const f = await fixture(t, ['Alix Propriétaire', 'Lou Sans accès']);
  const [owner, outsider] = f.users;
  const body = { importId: randomUUID(), boards: inputs };
  await expectStatus(f.post(owner, body, null), 403, 'board_import_account_changed');
  await expectStatus(f.post(owner, body, outsider.id), 403, 'board_import_account_changed');
  assert.deepEqual(await f.listing(owner), []);
  assert.equal(await f.cutResponse(owner, body), 201);
  const list = await f.listing(owner);
  assert.equal(list.length, 2);
  const committed = inputs.map(input => {
    const board = list.find(candidate => candidate.name === input.name);
    assert.ok(board);
    return board;
  });
  assert.notEqual(committed[0].id, committed[1].id);
  assert.deepEqual(await f.listing(outsider), []);
  const boardSummaries = [];
  for (const [index, board] of committed.entries()) {
    assert.equal(board.organizationId, undefined);
    assert.equal(board.spaceId, undefined);
    assert.equal(board.ownerId, owner.id);
    assert.equal(board.role, 'owner');
    const snapshot = await expectStatus(f.call(owner, boardPath(board.id)), 200);
    boardSummaries.push(snapshot.board);
    assert.equal(snapshot.revision, 0);
    assert.deepEqual(snapshot.objects, inputs[index].objects);
    assert.deepEqual(snapshot.members.map(member => member.userId), [owner.id]);
    await expectStatus(f.call(outsider, boardPath(board.id)), 404, 'board_not_found');
  }
  await expectStatus(f.post(owner, { ...body, boards: inputs.toReversed() }), 409, 'board_import_request_changed');
  await expectStatus(f.post(owner, { ...body, boards: [inputs[0], { ...inputs[1], name: 'Autre nom' }] }), 409, 'board_import_request_changed');
  await f.restart();
  assert.deepEqual(await expectStatus(f.post(owner, body), 201), { boards: boardSummaries });
  assert.deepEqual(await f.listing(owner), list);

  await expectStatus(f.call(owner, `${boardPath(committed[1].id)}/archive`, { method: 'POST' }), 200);
  await expectStatus(f.post(owner, body), 404, 'board_not_found');
  assert.deepEqual((await f.listing(owner)).map(({ id }) => id), [committed[0].id]);
  f.database(db => {
    assert.equal(db.prepare('SELECT count(*) AS n FROM boards').get().n, 2);
    assert.equal(db.prepare('SELECT archived FROM boards WHERE id = ?').get(committed[1].id).archived, 1);
    const receipt = db.prepare('SELECT board_ids FROM board_batch_import_requests WHERE user_id = ? AND request_id = ?').get(owner.id, body.importId);
    assert.deepEqual(JSON.parse(receipt.board_ids), committed.map(({ id }) => id));
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  });
});

test('space imports project inherited access and a failing last scene leaves no partial board or audit event', { timeout: 18_000 }, async t => {
  const f = await fixture(t, ['Lou Organisation', 'Ari Publication', 'Mina Lecture seule', 'Noé Autre espace']);
  const [admin, editor, reader, outsider] = f.users;
  const { organization } = await expectStatus(f.call(admin, '/api/organizations', { method: 'POST', body: { name: 'Recette organisée' } }), 201);
  const orgPath = `/api/organizations/${organization.id}`;
  const { space } = await expectStatus(f.call(admin, `${orgPath}/spaces`, { method: 'POST', body: { name: 'Destination des scènes' } }), 201);
  const { space: otherSpace } = await expectStatus(f.call(admin, `${orgPath}/spaces`, { method: 'POST', body: { name: 'Autre espace privé' } }), 201);
  for (const [member, spaceId, role] of [[editor, space.id, 'editor'], [reader, space.id, 'viewer'], [outsider, otherSpace.id, 'editor']]) {
    const { token } = await expectStatus(f.call(admin, `${orgPath}/invites`, { method: 'POST' }), 201);
    await expectStatus(f.call(member, '/api/organization-invites/redeem', { method: 'POST', body: { token } }), 200);
    await expectStatus(f.call(admin, `/api/spaces/${spaceId}/members/${member.id}`, { method: 'PUT', body: { role } }), 200);
  }

  function counts() {
    return f.database(db => ['boards', 'board_objects', 'board_members', 'organization_boards', 'organization_audit', 'board_batch_import_requests',
      'library_search_documents', 'library_search_fts', 'library_search_object_generations']
      .map(table => db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n));
  }
  const before = counts();
  const body = { importId: randomUUID(), spaceId: space.id, boards: inputs };
  await expectStatus(f.post(reader, body), 403, 'forbidden');
  await expectStatus(f.post(outsider, body), 404, 'space_not_found');
  await expectStatus(f.post(editor, { ...body, spaceId: otherSpace.id }), 404, 'space_not_found');
  const invalidLast = { ...body, boards: [inputs[0], { ...inputs[1], objects: [frame, { ...nested, frameParentId: 'absent' }] }] };
  await expectStatus(f.post(editor, invalidLast), 400, 'invalid_request');
  assert.deepEqual(await f.listing(editor), []);
  assert.deepEqual(await f.listing(reader), []);
  assert.deepEqual(counts(), before);
  const search = (actor, query) => expectStatus(f.call(actor, '/api/search', { method: 'POST', body: { query } }), 200);
  assert.deepEqual(await search(editor, 'Signal synthétique'), { results: [] });

  const { boards } = await expectStatus(f.post(editor, body), 201);
  assert.deepEqual(boards.map(board => board.name), inputs.map(input => input.name));
  assert.deepEqual((await f.listing(reader)).map(board => board.id).sort(), boards.map(board => board.id).sort());
  assert.deepEqual(await f.listing(outsider), []);
  for (const [index, board] of boards.entries()) {
    assert.equal(board.spaceId, space.id);
    assert.equal(board.organizationId, organization.id);
    assert.equal(board.ownerId, editor.id);
    assert.equal(board.role, 'owner');
    const viewer = await expectStatus(f.call(reader, boardPath(board.id)), 200);
    assert.equal(viewer.board.role, 'viewer');
    assert.equal(viewer.draftScope, undefined);
    assert.equal(viewer.revision, 0);
    assert.deepEqual(viewer.objects, inputs[index].objects);
    const owned = await expectStatus(f.call(editor, boardPath(board.id)), 200);
    const inherited = owned.members.find(member => member.userId === reader.id);
    assert.equal(inherited.inheritedRole, 'viewer');
    assert.equal(inherited.directRole, null);
    await expectStatus(f.call(outsider, boardPath(board.id)), 404, 'board_not_found');
  }
  assert.deepEqual(await expectStatus(f.post(editor, body), 201), { boards });
  await expectStatus(f.post(editor, { ...body, spaceId: undefined }), 409, 'board_import_request_changed');
  const { results } = await search(reader, 'Note rattachée');
  assert.deepEqual(results.map(({ kind, boardId, sourceId }) => ({ kind, boardId, sourceId })),
    [{ kind: 'object', boardId: boards[1].id, sourceId: nested.id }]);
  assert.deepEqual(await search(outsider, 'Note rattachée'), { results: [] });
  f.database(db => {
    const audit = db.prepare("SELECT board_id, space_id FROM organization_audit WHERE organization_id = ? AND type = 'board.created'").all(organization.id);
    assert.deepEqual(audit.map(row => row.board_id).sort(), boards.map(({ id }) => id).sort());
    assert.ok(audit.every(row => row.space_id === space.id));
    assert.equal(db.prepare('SELECT count(*) AS n FROM board_batch_import_requests').get().n, 1);
    for (const [index, { id }] of boards.entries()) {
      assert.equal(db.prepare('SELECT version FROM library_search_object_generations WHERE board_id = ?').get(id).version,
        inputs[index].objects.length);
      const documents = db.prepare("SELECT source_id FROM library_search_documents WHERE board_id = ? AND kind = 'object' ORDER BY document_id").all(id);
      assert.deepEqual(documents.map(({ source_id }) => source_id), inputs[index].objects.map(object => object.id));
    }
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  });
});
