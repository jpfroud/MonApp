import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createStore } from '../../server/store.mjs';
import { visitorCookie, visitorSessionHash } from '../../server/visitor-links.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const route = id => `/api/boards/${id}`;
const formats = (basis, fields) => ({ version: 1, label: { basis, ...fields } });
const one = 'https://links.example.test/premiere';
const two = 'https://links.example.test/deuxieme';
const objectLink = 'https://links.example.test/objet';
const styleQuery = [['richText', '1']];
const listFlag = ['richTextLists', '1'];
const linkFlag = ['richTextLinks', '1'];
const capability = { version: 1, labelTypes: ['sticky', 'text'] };

async function fixture(t) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { staticDir: null, secureCookies: false });
  const sockets = new Set();
  t.after(async () => {
    try { await Promise.all([...sockets].map(socket => socket.close())); }
    finally { try { await app.close(); } finally { await database.close(); } }
  });
  const [owner, viewer] = await Promise.all(['Alex', 'Nora'].map(name => account(app.url, name)));
  const call = (path, method = 'GET', body, headers, actor = owner) =>
    request(app.url, path, { cookie: actor.cookie, method, body, headers });

  async function create(type, text) {
    const object = { id: randomUUID(), type, text, x: 0, y: 0, w: 188, h: 160, linkUrl: objectLink };
    const result = await call('/api/boards/import', 'POST', { name: 'Liens de recette', objects: [object] });
    assert.equal(result.status, 201);
    return { board: result.data.board, object };
  }
  async function open(board, query, actor = owner, pinned = true) {
    const live = connectBoard(app.url, board.id, actor.cookie, [...(pinned ? [['account', actor.id]] : []), ...query]);
    sockets.add(live);
    await live.open;
    return { live, snapshot: await live.next(event => event.type === 'snapshot') };
  }
  return { database, owner, viewer, call, create, open };
}

function edit(object, observedRevision, expectedTextFormat, textFormat) {
  return { id: randomUUID(), kind: 'update', objectId: object.id, observedRevision,
    expectedText: object.text, expectedTextFormat, patch: {}, textFormat };
}
function send(client, op, type = 'op-rich-text') {
  client.live.send({ type, draftScope: client.snapshot.draftScope, op });
}
function operationResult(client, op) {
  return client.live.next(event => (event.type === 'op' && event.op.id === op.id)
    || (event.type === 'error' && event.opId === op.id));
}
async function refused(client, op, code, type = 'op-rich-text') {
  send(client, op, type);
  const result = await operationResult(client, op);
  assert.equal(result.type, 'error');
  assert.equal(result.code, code);
}

test('pinned link clients keep two links, lists and the object link independent while partial clients and visitors get no unsupported URLs', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const { board, object } = await f.create('sticky', 'AB\nC');
  assert.equal((await f.call(`${route(board.id)}/share`, 'POST', { email: f.viewer.email, role: 'viewer' })).status, 200);
  const author = await f.open(board, [...styleQuery, listFlag, linkFlag]);
  const viewer = await f.open(board, [...styleQuery, linkFlag], f.viewer);
  const listOnly = await f.open(board, [...styleQuery, listFlag]);
  const styleOnly = await f.open(board, [...styleQuery, linkFlag, linkFlag]);
  const legacy = await f.open(board, [...styleQuery, linkFlag], f.owner, false);
  assert.deepEqual(author.snapshot.richText, { ...capability, lists: true, links: true });
  assert.deepEqual(viewer.snapshot.richText, { ...capability, links: true });
  assert.deepEqual(listOnly.snapshot.richText, { ...capability, lists: true });
  assert.deepEqual(styleOnly.snapshot.richText, capability);
  assert.equal(legacy.snapshot.richText, undefined);
  const list = [{ start: 0, kind: 'ordered', depth: 1 }, { start: 3, kind: 'ordered', depth: 1 }];
  const runs = [{ start: 0, end: 1, bold: true, link: one }, { start: 1, end: 2, bold: true, link: two }];
  const flattened = [{ start: 0, end: 2, bold: true }];
  const full = formats(object.text, { runs, list });
  const listView = formats(object.text, { runs: flattened, list });
  const first = edit(object, 0, null, full);
  await refused(viewer, { ...first, id: randomUUID() }, 'forbidden');
  await refused(listOnly, edit(object, 0, null, full), 'invalid_request');
  send(author, first);
  const commit = await operationResult(author, first);
  assert.equal(commit.type, 'op', commit.message);
  assert.deepEqual(commit.textFormat, full);
  assert.deepEqual(commit.op, { id: first.id, kind: 'update', objectId: object.id, patch: {} });
  assert.deepEqual((await operationResult(viewer, first)).textFormat, formats(object.text, { runs }));
  assert.deepEqual((await operationResult(listOnly, first)).textFormat, listView);
  assert.deepEqual((await operationResult(styleOnly, first)).textFormat, formats(object.text, { runs: flattened }));
  assert.equal(Object.hasOwn(await operationResult(legacy, first), 'textFormat'), false);

  const incompatible = edit(object, commit.revision, listView, null);
  await refused(listOnly, incompatible, 'rich_text_link_required');
  await refused(author, edit(object, commit.revision, listView, null), 'rich_text_changed');
  const listProjection = (await f.open(board, [...styleQuery, listFlag])).snapshot;
  assert.deepEqual(listProjection.textFormats, [{ objectId: object.id, format: listView }]);
  assert.equal(listProjection.objects[0].linkUrl, objectLink);
  assert.equal(JSON.stringify(listProjection).includes(one), false);

  const path = `${route(board.id)}/native-archive`;
  const pinned = { 'X-Canevif-Account': f.owner.id };
  const version = { 'X-Canevif-Native-Archive-Version': '2' };
  const withLinks = { 'X-Canevif-Native-Archive-Links': '1' };
  const old = await f.call(path);
  assert.equal(old.status, 200);
  assert.equal(Object.hasOwn(old.data, 'textFormats'), false);
  assert.equal((await f.call(path, 'GET', undefined, { ...version, ...withLinks })).status, 403);
  assert.equal((await f.call(path, 'GET', undefined, { ...pinned, ...withLinks })).status, 400);
  const noLinks = await f.call(path, 'GET', undefined, { ...pinned, ...version });
  assert.equal(noLinks.status, 409);
  assert.equal(noLinks.data.code, 'native_archive_links_required');
  const archive = await f.call(path, 'GET', undefined, { ...pinned, ...version, ...withLinks });
  assert.equal(archive.status, 200);
  const { archiveVersion, ...scene } = archive.data;
  assert.equal(archiveVersion, 2);
  assert.deepEqual(scene.textFormats, [{ objectId: object.id, format: full }]);
  const input = { format: 'canevif-board', version: 2, name: 'Liens réimportés', scene };
  assert.equal((await f.call('/api/boards/import', 'POST', input)).status, 403);
  const imported = await f.call('/api/boards/import', 'POST', input, pinned);
  assert.equal(imported.status, 201);
  const copy = await f.open(imported.data.board, [...styleQuery, listFlag, linkFlag]);
  assert.deepEqual(copy.snapshot.textFormats, [{ objectId: object.id, format: full }]);
  assert.equal(copy.snapshot.objects[0].linkUrl, objectLink);

  const publicStore = createStore(f.database.path, {}, {}, undefined, { visitorLinksEnabled: true });
  try {
    const issued = publicStore.visitorLinks.create(board.id, f.owner.id, 60_000);
    const guest = publicStore.visitorLinks.redeem(issued.token, null);
    const cookie = visitorCookie(guest.token, guest.maxAgeSeconds);
    const projection = publicStore.visitorLinks.snapshot(visitorSessionHash({ headers: { cookie } }), null, guest.linkId);
    assert.equal(projection.objects[0].text, object.text);
    assert.deepEqual(projection.textFormats, [{ objectId: object.id, format: listView }]);
    for (const url of [one, two, objectLink]) assert.equal(JSON.stringify(projection).includes(url), false);
  } finally { publicStore.close(); }

  const clearFirst = edit(object, commit.revision, full, formats(object.text, {
    runs: [{ start: 0, end: 1, bold: true }, runs[1]], list,
  }));
  send(author, clearFirst);
  const edited = await operationResult(author, clearFirst);
  assert.equal(edited.type, 'op', edited.message);
  assert.deepEqual(edited.textFormat.label.runs.map(run => run.link ?? null), [null, two]);
  const reopened = (await f.open(board, [...styleQuery, listFlag, linkFlag])).snapshot;
  assert.equal(reopened.objects[0].linkUrl, objectLink);
  assert.equal(reopened.revision, commit.revision + 1);
  const clearLast = edit(object, edited.revision, edited.textFormat, listView);
  send(author, clearLast);
  const cleared = await operationResult(author, clearLast);
  assert.equal(cleared.type, 'op', cleared.message);
  assert.deepEqual(cleared.textFormat, listView);
  await refused(listOnly, incompatible, 'rich_text_link_required');
});

test('invalid range URLs fail atomically in rich edits and native imports, leaving existing links intact', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const { board, object } = await f.create('text', 'AB');
  const author = await f.open(board, [...styleQuery, linkFlag]);
  const previous = await f.open(board, styleQuery);
  const approved = formats(object.text, { runs: [{ start: 0, end: 1, link: one }] });
  const initial = edit(object, 0, null, approved);
  send(author, initial);
  const accepted = await operationResult(author, initial);
  assert.equal(accepted.type, 'op', accepted.message);
  assert.equal((await operationResult(previous, initial)).textFormat, null);
  for (const link of ['javascript:alert(1)', 'https://user@example.test/', 'https://example.test/a%z', '//example.test/a']) {
    const rejected = formats(object.text, { runs: [{ start: 0, end: 1, link }] });
    await refused(author, edit(object, accepted.revision, approved, rejected), 'invalid_request');
    const result = await f.call('/api/boards/import', 'POST', { format: 'canevif-board', version: 2, name: 'Lien invalide',
      scene: { objects: [object], textFormats: [{ objectId: object.id, format: rejected }] } }, { 'X-Canevif-Account': f.owner.id });
    assert.equal(result.status, 400);
  }
  const library = await f.call('/api/boards');
  assert.deepEqual(library.data.boards.map(item => item.id), [board.id]);
  const { snapshot } = await f.open(board, [...styleQuery, linkFlag]);
  assert.equal(snapshot.revision, accepted.revision);
  assert.deepEqual(snapshot.textFormats, [{ objectId: object.id, format: approved }]);
  assert.equal(snapshot.objects[0].linkUrl, objectLink);
});
