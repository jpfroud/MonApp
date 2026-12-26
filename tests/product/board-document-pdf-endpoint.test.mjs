import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { encodeBoardDocument } from '../../server/board-document.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const pathForBoard = id => '/api/boards/' + id;
const text = title => encodeBoardDocument({ title, blocks: [{ id: 'public', kind: 'paragraph', text: 'Contenu publié' }] });
const document = title => ({ id: randomUUID(), type: 'document', text: text(title), x: 16, y: 25, w: 340, h: 220 });
const endpointFor = (id, object) => pathForBoard(id) + '/document-export/' + object.id;

async function fixture(t) {
  const database = await temporaryDatabase();
  const sockets = [];
  let server;
  t.after(async () => {
    try { await Promise.all(sockets.map(socket => socket.close())); }
    finally { try { await server?.close(); } finally { await database.close(); } }
  });
  server = await startServer(database.path, { staticDir: null, secureCookies: false });
  const [owner, reader, outsider] = await Promise.all(['Lou', 'Yaël', 'Nora'].map(name => account(server.url, name)));
  const call = (user, path, method = 'GET', body) => request(server.url, path,
    { method, body, cookie: user?.cookie, headers: user ? { 'X-Canevif-Account': user.id } : undefined });
  async function read(user, path, match, pin = user?.id) {
    const headers = {};
    if (user) headers.Cookie = user.cookie;
    if (pin !== null && pin !== undefined) headers['X-Canevif-Account'] = pin;
    if (match !== undefined) headers['If-Match'] = match;
    const response = await fetch(server.url + path, { headers });
    return { status: response.status, etag: response.headers.get('etag'), cache: response.headers.get('cache-control'),
      verifiedRevision: response.headers.get('X-Canevif-Board-Revision'), body: await response.text() };
  }
  async function open(id, user = owner) {
    const socket = connectBoard(server.url, id, user.cookie, [['account', user.id]]);
    sockets.push(socket);
    await socket.open;
    const { draftScope } = await socket.next(event => event.type === 'snapshot');
    return async input => {
      const op = { id: randomUUID(), ...input };
      socket.send({ type: 'op', op, draftScope });
      const confirmed = await socket.next(event => event.opId === op.id || event.op?.id === op.id);
      assert.equal(confirmed.type, 'op', confirmed.code);
    };
  }
  return { owner, reader, outsider, call, read, open };
}

test('published document export is authorized, canonical and conditionally rechecked after edits and replacement', { timeout: 12_000 }, async t => {
  const f = await fixture(t);
  const object = document('Version initiale');
  const unrelated = { id: randomUUID(), type: 'sticky', text: 'Objet à exclure', x: 50, y: 80, w: 140, h: 100 };
  const imported = await f.call(f.owner, '/api/boards/import', 'POST', { name: 'Document de recette', objects: [object, unrelated] });
  assert.equal(imported.status, 201);
  const { id } = imported.data.board;
  const board = pathForBoard(id);
  const endpoint = endpointFor(id, object);
  assert.equal((await f.call(f.owner, board + '/share', 'POST', { email: f.reader.email, role: 'viewer' })).status, 200);

  const first = await f.read(f.reader, endpoint);
  assert.equal(first.status, 200);
  assert.equal(first.cache, 'no-store');
  assert.match(first.etag, /^"document-[a-f0-9]{64}"$/u);
  assert.deepEqual(JSON.parse(first.body), { text: object.text });
  assert.equal(first.verifiedRevision, null);
  const initialRevision = (await f.call(f.reader, board)).data.revision;
  assert.deepEqual(await f.read(f.reader, endpoint, first.etag), {
    status: 204, cache: 'no-store', etag: null, verifiedRevision: String(initialRevision), body: '',
  });
  assert.equal((await f.read(f.owner, endpoint, first.etag)).status, 412, 'Bound to the authenticated session');
  assert.equal((await f.read(undefined, endpoint)).status, 401);
  assert.equal((await f.read(f.outsider, endpoint)).status, 404);
  assert.equal((await f.read(f.owner, endpointFor(id, unrelated))).status, 409);
  for (const pin of [null, f.owner.id, f.reader.id + ', ' + f.reader.id]) {
    const refused = await f.read(f.reader, endpoint, first.etag, pin);
    assert.equal(refused.status, 403);
    assert.equal(JSON.parse(refused.body).code, 'document_export_account_changed');
    assert.equal(refused.etag, null);
  }
  for (const condition of ['*', 'W/' + first.etag, first.etag + ', ' + first.etag]) {
    assert.equal((await f.read(f.reader, endpoint, condition)).status, 400);
  }

  const write = await f.open(id);
  await write({ kind: 'update', objectId: unrelated.id, patch: { x: 110 } });
  const unrelatedRevision = (await f.call(f.reader, board)).data.revision;
  assert.ok(unrelatedRevision > initialRevision);
  assert.deepEqual(await f.read(f.reader, endpoint, first.etag), {
    status: 204, cache: 'no-store', etag: null, verifiedRevision: String(unrelatedRevision), body: '',
  });
  const changedText = text('Version suivante');
  await write({ kind: 'update', objectId: object.id, patch: { text: changedText }, expectedText: object.text });
  const changed = await f.read(f.reader, endpoint, first.etag);
  assert.equal(changed.status, 412);
  assert.equal(changed.etag, null);
  assert.equal(changed.verifiedRevision, null);
  assert.deepEqual(Object.keys(JSON.parse(changed.body)).sort(), ['code', 'message']);
  const confirmed = await f.read(f.reader, endpoint);
  assert.deepEqual(JSON.parse(confirmed.body), { text: changedText });
  await write({ kind: 'delete', objectId: object.id });
  assert.equal((await f.read(f.reader, endpoint, confirmed.etag)).status, 409);
  await write({ kind: 'create', object: { ...object, text: changedText } });
  assert.equal((await f.read(f.reader, endpoint, confirmed.etag)).status, 412);
  const replaced = await f.read(f.reader, endpoint);
  assert.notEqual(replaced.etag, confirmed.etag);
  assert.equal((await f.read(f.reader, endpoint, replaced.etag)).status, 204);

  const round = await f.call(f.owner, board + '/private-workshop', 'POST',
    { action: 'start', anonymous: true, allowOthersToClose: false });
  assert.equal(round.status, 200);
  assert.equal((await f.read(f.reader, endpoint, replaced.etag)).status, 409);
  assert.equal((await f.call(f.owner, board + '/private-workshop', 'POST', { action: 'close', roundId: round.data.round.id })).status, 200);
  assert.equal((await f.call(f.owner, board + '/share?email=' + encodeURIComponent(f.reader.email), 'DELETE')).status, 200);
  const revoked = await f.read(f.reader, endpoint, replaced.etag);
  assert.equal(revoked.status, 404);
  assert.equal(revoked.etag, null);
  assert.doesNotMatch(revoked.body, /Contenu publié/u);
});

test('a classification can leave the document readable and reserve its export to the owner', { timeout: 12_000 }, async t => {
  const f = await fixture(t);
  const org = await f.call(f.owner, '/api/organizations', 'POST', { name: 'Organisation documentaire' });
  assert.equal(org.status, 201);
  const orgPath = '/api/organizations/' + org.data.organization.id;
  const space = await f.call(f.owner, orgPath + '/spaces', 'POST', { name: 'Espace documentaire' });
  assert.equal(space.status, 201);
  const invite = await f.call(f.owner, orgPath + '/invites', 'POST');
  assert.equal(invite.status, 201);
  assert.equal((await f.call(f.reader, '/api/organization-invites/redeem', 'POST', { token: invite.data.token })).status, 200);
  const spaceId = space.data.space.id;
  assert.equal((await f.call(f.owner, '/api/spaces/' + spaceId + '/members/' + f.reader.id, 'PUT', { role: 'viewer' })).status, 200);
  const label = { id: 'restricted', name: 'Réplication restreinte', color: 'red', description: '', guidelineUrl: null, restrictReplication: true };
  const catalog = await f.call(f.owner, orgPath + '/classification', 'PUT', { expectedVersion: 0, catalog: { defaultId: label.id, labels: [label] } });
  assert.equal(catalog.status, 200, catalog.data?.code);
  assert.equal((await f.call(f.owner, orgPath + '/classification/publish', 'POST', { expectedVersion: catalog.data.state.version })).status, 200);
  const board = await f.call(f.owner, '/api/boards', 'POST', { name: 'Document classifié', spaceId });
  assert.equal(board.status, 201);
  const { id } = board.data.board;
  const object = document('Publication classifiée');
  await (await f.open(id))({ kind: 'create', object });
  const readable = await f.call(f.reader, pathForBoard(id));
  assert.equal(readable.status, 200);
  assert.equal(readable.data.board.classification.restrictReplication, true);
  assert.equal(readable.data.objects[0].text, object.text);

  const endpoint = endpointFor(id, object);
  const allowed = await f.read(f.owner, endpoint);
  assert.equal(allowed.status, 200);
  assert.deepEqual(JSON.parse(allowed.body), { text: object.text });
  assert.equal((await f.read(f.owner, endpoint, allowed.etag)).status, 204);
  for (const match of [undefined, allowed.etag]) {
    const blocked = await f.read(f.reader, endpoint, match);
    assert.equal(blocked.status, 403);
    assert.equal(JSON.parse(blocked.body).code, 'board_replication_restricted');
    assert.equal(blocked.etag, null);
  }
});
