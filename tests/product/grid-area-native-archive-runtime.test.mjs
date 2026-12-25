import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const boardPath = id => `/api/boards/${id}`;
const importPath = '/api/boards/import';
const byId = (objects, id) => objects.find(object => object.id === id);
const grid = { x: 300, y: 100, w: 320, text: 'Notes classées', noteIds: ['a', 'b'] };
const blank = { x: 0, y: 400, w: 128, text: 'Zone vide', noteIds: [] };
const a = { id: 'a', type: 'sticky', text: 'Plan A', x: 10, y: 20, w: 90, h: 65, color: '#bde9e1' };
const b = { id: 'b', type: 'sticky', text: 'Plan B', x: 120, y: 20, w: 100, h: 82 };
const richFormat = { version: 1, label: { basis: a.text, runs: [{ start: 0, end: 4, bold: true, link: 'https://archive.example.test/plan' }] } };

async function fixture(t) {
  const database = await temporaryDatabase();
  let app = await startServer(database.path, { staticDir: null });
  t.after(async () => { try { await app.close(); } finally { await database.close(); } });
  const [owner, reader] = await Promise.all(['Lou Archive de grille', 'Camille Lecture'].map(name => account(app.url, name)));
  const call = (path, { actor = owner, method = 'GET', body, pin = actor?.id, version, links } = {}) => request(app.url, path, {
    cookie: actor?.cookie, method, body, headers: { ...(pin && { 'X-Canevif-Account': pin }),
      ...(version && { 'X-Canevif-Native-Archive-Version': version }), ...(links && { 'X-Canevif-Native-Archive-Links': links }) },
  });
  const archive = (id, opts) => call(boardPath(id) + '/native-archive', opts);
  const apply = (id, plan) => call(boardPath(id) + '/grid-areas', { method: 'POST', body: { id: randomUUID(), ...plan } });
  const submit = (body, opts) => call(importPath, { method: 'POST', body, ...opts });
  const snapshot = async id => (await call(boardPath(id))).data;
  const library = async () => (await call('/api/boards')).data.boards.map(({ id }) => id).sort();
  async function open(id, actor = owner) {
    const live = connectBoard(app.url, id, actor.cookie, [['account', actor.id], ['richText', '1'], ['richTextLinks', '1']]);
    await live.open;
    return { live, snapshot: await live.next(event => event.type === 'snapshot') };
  }
  return { owner, reader, call, archive, apply, submit, snapshot, library, open,
    async restart() { await app.close(); app = await startServer(database.path, { staticDir: null }); } };
}

async function writeLive(client, operation, type = 'op') {
  const op = { id: randomUUID(), ...operation };
  client.live.send({ type, draftScope: client.snapshot.draftScope, op });
  const result = await client.live.next(message => message.op?.id === op.id || message.opId === op.id);
  assert.equal(result.type, 'op', JSON.stringify(result));
  return result;
}

test('native archive v3 round trips two editable grids and their rich label into an independent board', { timeout: 20_000 }, async t => {
  const f = await fixture(t);
  const legacySource = await f.submit({ name: 'Source de grille', objects: [a, b] });
  assert.equal(legacySource.status, 201);
  const sourceId = legacySource.data.board.id;
  const initial = await f.snapshot(sourceId);
  const created = await f.apply(sourceId, { draftScope: initial.draftScope, observedRevision: initial.revision,
    areas: [{ id: 'occupied', expected: null, next: grid }, { id: 'empty', expected: null, next: blank }],
    notes: [a, b].map(({ id, x, y, w, h }) => ({ id, expected: { x, y, w, h, parentId: null } })),
  });
  assert.equal(created.status, 200);
  const live = await f.open(sourceId);
  assert.equal(live.snapshot.nativeGridAreaArchive, true);
  await writeLive(live, { kind: 'update', objectId: a.id, observedRevision: live.snapshot.revision,
    expectedText: a.text, expectedTextFormat: null, patch: {}, textFormat: richFormat }, 'op-rich-text');
  await writeLive(live, { kind: 'update', objectId: 'empty', patch: { locked: true } });
  const confirmed = await f.snapshot(sourceId);
  const archived = (await f.archive(sourceId, { version: '3', links: '1' }));
  assert.equal(archived.status, 200, JSON.stringify(archived.data));
  const { archiveVersion, ...scene } = archived.data;
  assert.equal(archiveVersion, 3);
  assert.equal(scene.revision, confirmed.revision);
  assert.deepEqual(scene.gridAreas, [{ objectId: 'empty', noteIds: [] }, { objectId: 'occupied', noteIds: [a.id, b.id] }]);
  assert.deepEqual(scene.textFormats, [{ objectId: a.id, format: richFormat }]);
  assert.deepEqual(scene.objects, confirmed.objects.map(({ gridArea, ...object }) => object));
  for (const field of ['draftScope', 'members', 'organizationId', 'classification']) assert.equal(Object.hasOwn(scene, field), false);

  const v1 = await f.archive(sourceId, { version: '1', pin: null });
  const v2 = await f.archive(sourceId, { version: '2', links: '1' });
  assert.deepEqual(v1.data, { revision: scene.revision, objects: scene.objects });
  assert.deepEqual(v2.data, { ...v1.data, archiveVersion: 2, textFormats: scene.textFormats });
  assert.equal((await f.archive(sourceId, { version: '3' })).data.code, 'native_archive_links_required');
  assert.equal((await f.archive(sourceId, { version: '3', links: '1', pin: null })).data.code, 'native_archive_account_changed');
  assert.equal((await f.archive(sourceId, { version: '3', links: '1', pin: f.reader.id })).data.code, 'native_archive_account_changed');
  assert.equal((await f.archive(sourceId, { version: '3, 3', links: '1' })).status, 400);
  assert.equal((await f.archive(sourceId, { version: '4' })).status, 400);
  assert.equal((await f.archive(sourceId, { version: '3', links: '1', actor: null })).status, 401);

  const before = await f.library();
  const input = { format: 'canevif-board', version: 3, name: 'Archive des deux grilles', importId: randomUUID(), scene: {
    ...scene, description: 'Disposition ordonnée', presentationSequence: [{ id: 'occupied', omitted: false }, { id: 'empty', omitted: true }],
  } };
  const { gridAreas, ...withoutGrids } = input.scene;
  for (const invalid of [
    { ...input, version: 2 },
    { ...input, version: 1, objects: scene.objects, gridAreas },
    { ...input, scene: withoutGrids },
    { ...input, scene: { ...input.scene, gridAreas: [{ objectId: 'occupied', noteIds: [a.id] }] } },
    { ...input, scene: { ...input.scene, gridAreas: [{ objectId: 'occupied', noteIds: [b.id, a.id] }] } },
    { ...input, scene: { ...input.scene, objects: confirmed.objects } },
  ]) assert.equal((await f.submit(invalid)).status, 400);
  assert.equal((await f.submit(input, { pin: null })).data.code, 'board_import_account_changed');
  assert.deepEqual(await f.library(), before);

  const imported = await f.submit(input);
  assert.equal(imported.status, 201, JSON.stringify(imported.data));
  const { id: copiedId, description } = imported.data.board;
  assert.notEqual(copiedId, sourceId);
  assert.equal(description, input.scene.description);
  const importedBoard = await f.snapshot(copiedId);
  assert.equal(importedBoard.revision, 0);
  assert.deepEqual(importedBoard.objects, confirmed.objects);
  assert.deepEqual((await f.archive(copiedId, { version: '3', links: '1' })).data.textFormats, scene.textFormats);

  await f.restart();
  const retry = await f.submit({ ...input, scene: { ...input.scene, gridAreas: [...gridAreas].reverse() } });
  assert.equal(retry.status, 201);
  assert.equal(retry.data.board.id, copiedId);
  const different = await f.submit({ ...input, scene: { ...input.scene, gridAreas: gridAreas.slice(1) } });
  assert.equal(different.status, 409);
  assert.equal(different.data.code, 'board_import_request_changed');
  assert.deepEqual(await f.library(), [...before, copiedId].sort());

  const copied = await f.call(`${boardPath(copiedId)}/duplicate`, { method: 'POST', body: { name: 'Duplicat natif' } });
  assert.equal(copied.status, 201, JSON.stringify(copied.data));
  const duplicateId = copied.data.board.id;
  assert.notEqual(duplicateId, copiedId);
  const duplicate = await f.snapshot(duplicateId);
  assert.deepEqual(duplicate.objects, confirmed.objects);
  assert.deepEqual((await f.archive(duplicateId, { version: '3', links: '1' })).data,
    { ...scene, archiveVersion: 3, revision: 0 });
  const sequence = id => f.call(`${boardPath(id)}/presentation-sequence`);
  assert.deepEqual((await sequence(duplicateId)).data.sequence.frames, (await sequence(copiedId)).data.sequence.frames);

  const prior = { ...grid, h: 122 };
  const resized = await f.apply(duplicateId, { draftScope: duplicate.draftScope, observedRevision: duplicate.revision,
    areas: [{ id: 'occupied', expected: prior, next: { ...grid, w: 180 } }],
    notes: [a, b].map(({ id }) => {
      const { x, y, w, h, frameParentId } = byId(duplicate.objects, id);
      return { id, expected: { x, y, w, h, parentId: frameParentId } };
    }),
  });
  assert.equal(resized.status, 200, JSON.stringify(resized.data));
  assert.equal(byId((await f.snapshot(duplicateId)).objects, b.id).y, 209);
  assert.deepEqual((await f.snapshot(copiedId)).objects, confirmed.objects);
  assert.deepEqual((await f.snapshot(sourceId)).objects, confirmed.objects);
});

test('native grid export and duplication preserve organization replication rights', { timeout: 20_000 }, async t => {
  const f = await fixture(t);
  const call = (path, method, body, actor) => f.call(path, { method, body, ...(actor && { actor }) });
  const { organization } = (await call('/api/organizations', 'POST', { name: 'Organisation des archives' })).data;
  const org = `/api/organizations/${organization.id}`;
  const { space } = (await call(org + '/spaces', 'POST', { name: 'Espace de recette' })).data;
  const { token } = (await call(org + '/invites', 'POST')).data;
  assert.equal((await call('/api/organization-invites/redeem', 'POST', { token }, f.reader)).status, 200);
  const catalog = `${org}/classification`;
  const category = { id: 'interne', name: 'Diffusion interne', description: '', color: 'teal', guidelineUrl: null, restrictReplication: true };
  const { state } = (await call(catalog, 'PUT', { expectedVersion: 0, catalog: { labels: [category], defaultId: category.id } })).data;
  assert.equal((await call(catalog + '/publish', 'POST', { expectedVersion: state.version })).status, 200);
  const { board } = (await call('/api/boards', 'POST', { name: 'Grille classifiée', spaceId: space.id })).data;
  const path = boardPath(board.id);
  assert.equal((await call(path + '/share', 'POST', { email: f.reader.email, role: 'viewer' })).status, 200);
  const snapshot = await f.snapshot(board.id);
  assert.equal((await f.apply(board.id, { observedRevision: snapshot.revision, draftScope: snapshot.draftScope,
    areas: [{ id: 'restricted-grid', expected: null, next: blank }], notes: [] })).status, 200);

  const rejected = await f.archive(board.id, { actor: f.reader, version: '3' });
  assert.equal(rejected.status, 403);
  assert.equal(rejected.data.code, 'board_replication_restricted');
  assert.equal(Object.hasOwn(rejected.data, 'gridAreas'), false);
  assert.equal((await call(path + '/duplicate', 'POST', { name: 'Refus pour un lecteur' }, f.reader)).status, 403);

  const authorized = await f.archive(board.id, { version: '3' });
  assert.equal(authorized.status, 200);
  assert.deepEqual(authorized.data.gridAreas, [{ objectId: 'restricted-grid', noteIds: [] }]);
  const duplicate = await call(path + '/duplicate', 'POST', { name: 'Copie classifiée' });
  assert.equal(duplicate.status, 201);
  assert.equal(duplicate.data.board.organizationId, organization.id);
  assert.equal(duplicate.data.board.classification.id, category.id);
  assert.deepEqual((await f.snapshot(duplicate.data.board.id)).objects, (await f.snapshot(board.id)).objects);
});
