import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { atomicUpdateOperations, boardObjectInput, operationInput } from '../../server/validation.mjs';
import { copyObjects, readSelection, writeSelection } from '../../src/clipboard.ts';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const image = { id: 'image-ancienne', type: 'image', x: 50, y: 60, w: 100, h: 100,
  url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAScARwcAAAAASUVORK5CYII=' };
const decorative = { ...image, id: 'image-decorative', x: 180, imageAlt: '' };
const shape = { id: 'forme', type: 'rect', x: 310, y: 60, w: 100, h: 100 };
const change = (patch, expectedImageAlt, objectId = image.id) => ({ id: randomUUID(), kind: 'update', objectId, patch,
  ...(expectedImageAlt === undefined ? {} : { expectedImageAlt }) });

test('image alternatives keep three states and the structured clipboard preserves their meaning', () => {
  assert.equal(Object.hasOwn(boardObjectInput(image), 'imageAlt'), false);
  for (const imageAlt of [null, '', '  Écho des volumes  ', '水 · Lecture du graphique', '🚀'.repeat(120)]) {
    assert.equal(boardObjectInput({ ...image, imageAlt }).imageAlt, imageAlt);
  }
  assert.equal(boardObjectInput({ ...image, imageAlt: 'E\u0301cho' }).imageAlt, 'Écho');
  for (const imageAlt of ['  ', '\u200b', 'deux\nlignes', 'tab\tulation', 'coupe\u2028ici', '\ud800', '🚀'.repeat(121), 17]) {
    assert.throws(() => boardObjectInput({ ...image, imageAlt }), { code: 'invalid_request' });
  }
  assert.throws(() => boardObjectInput({ ...shape, imageAlt: null }), { code: 'invalid_request' });
  assert.throws(() => operationInput(change({ imageAlt: '' })), { code: 'invalid_request' });
  assert.throws(() => operationInput(change({ x: 1 }, null)), { code: 'invalid_request' });
  assert.throws(() => atomicUpdateOperations([change({ imageAlt: '' }, null)]), { code: 'invalid_request' });
  assert.deepEqual(operationInput(change({ imageAlt: 'E\u0301cho' }, 'Différé')).patch, { imageAlt: 'Écho' });
  const transfer = new Map();
  const clipboard = { setData: (type, value) => transfer.set(type, value), getData: (type) => transfer.get(type) ?? '' };
  const described = { ...image, id: 'image-decrite', imageAlt: 'Perspective du projet' };
  writeSelection(clipboard, [image, decorative, described]);
  assert.deepEqual(readSelection(clipboard, '').map(value => value.imageAlt), [undefined, '', described.imageAlt]);
  assert.deepEqual(copyObjects([image, decorative, described]).map(value => value.imageAlt), [undefined, '', described.imageAlt]);
});

test('image alternatives enforce roles and compare-and-set, remain private, and rebuild the search index', { timeout: 20000 }, async t => {
  const database = await temporaryDatabase();
  let app = await startServer(database.path);
  const sockets = [];
  const stop = async () => {
    await Promise.all(sockets.splice(0).map(socket => socket.close()));
    await app?.close();
    app = undefined;
  };
  t.after(async () => { try { await stop(); } finally { await database.close(); } });
  const [owner, editor, viewer, outsider] = await Promise.all(['Maëlle', 'Lina', 'Amin', 'Camille'].map(name => account(app.url, name)));
  const call = (user, path, method = 'GET', body) => request(app.url, path, { cookie: user.cookie, method, body });
  const imported = await call(owner, '/api/boards/import', 'POST', { name: 'Accessibilité des images', objects: [image, decorative, shape] });
  assert.equal(imported.status, 201);
  const { id } = imported.data.board;
  const path = `/api/boards/${id}`;
  const snapshot = async (user = owner) => (await call(user, path)).data;
  const search = async (user, query) => (await call(user, '/api/search', 'POST', { query })).data.results;
  for (const [user, role] of [[editor, 'editor'], [viewer, 'viewer']]) {
    assert.equal((await call(owner, `${path}/share`, 'POST', { email: user.email, role })).status, 200);
  }
  async function open(user) {
    const socket = connectBoard(app.url, id, user.cookie);
    sockets.push(socket);
    await socket.open;
    const { draftScope } = await socket.next(message => message.type === 'snapshot');
    return {
      send(operation) { socket.send({ type: 'op', op: operation, draftScope }); },
      observe(operation) { return socket.next(message => message.type === 'op' && message.op.id === operation.id); },
      async commit(operation) { this.send(operation); return this.observe(operation); },
      async reject(operation, code) {
        this.send(operation);
        assert.equal((await socket.next(message => message.type === 'error' && message.opId === operation.id)).code, code);
      },
    };
  }
  let lead = await open(owner);
  const peer = await open(editor);
  const reader = await open(viewer);
  const phrase = 'Éclairage du marché dans la cour';
  const describe = change({ imageAlt: 'E\u0301clairage du marché dans la cour' }, null);
  const updated = await lead.commit(describe);
  const publicUpdate = await reader.observe(describe);
  assert.deepEqual(publicUpdate.op, { id: describe.id, kind: 'update', objectId: image.id, patch: { imageAlt: phrase } });
  const stale = change({ imageAlt: 'Version concurrente' }, null);
  await peer.reject(stale, 'image_alt_changed');
  await reader.reject(change({ imageAlt: '' }, phrase), 'forbidden');
  await lead.reject(change({ imageAlt: 'Mauvais type' }, null, shape.id), 'invalid_request');
  assert.equal((await snapshot()).revision, updated.revision);
  assert.deepEqual((await search(viewer, 'eclairage')).map(result => [result.sourceId, result.excerpt]), [[image.id, phrase]]);
  assert.deepEqual(await search(outsider, 'eclairage'), []);

  const asDecoration = change({ imageAlt: '' }, phrase);
  const removed = await lead.commit(asDecoration);
  assert.equal((await snapshot(viewer)).objects.find(object => object.id === image.id).imageAlt, '');
  assert.deepEqual(await search(viewer, 'eclairage'), []);
  const db = new DatabaseSync(database.path, { readOnly: true });
  try {
    const { payload } = db.prepare('SELECT payload FROM board_operations WHERE board_id = ? AND revision = ?').get(id, removed.revision);
    assert.match(JSON.parse(payload).expectedImageAltHash, /^[a-f0-9]{64}$/);
    assert.ok(!payload.includes(phrase));
  } finally { db.close(); }

  await lead.commit(change({ imageAlt: null }, ''));
  await peer.reject(stale, 'image_alt_changed');
  await lead.commit(change({ imageAlt: phrase }, null));
  await lead.commit(change({ locked: true }));
  await peer.reject(change({ imageAlt: '' }, phrase), 'object_locked');
  const version = (await call(owner, `${path}/versions`, 'POST', { name: 'Descriptions enregistrées' })).data.version;
  const copied = await call(owner, `${path}/versions/${version.id}`, 'POST', { name: 'Copie privée du canevas' });
  assert.equal(copied.status, 201);
  const copiedPath = `/api/boards/${copied.data.board.id}`;
  const copy = (await call(owner, copiedPath)).data.objects;
  assert.deepEqual(copy.filter(object => object.type === 'image').map(object => [object.imageAlt, object.url]), [[phrase, image.url], ['', image.url]]);
  assert.equal((await call(viewer, copiedPath)).status, 404);

  await stop();
  const legacyIndex = new DatabaseSync(database.path);
  try {
    legacyIndex.exec(`DELETE FROM library_search_fts WHERE rowid IN (SELECT document_id FROM library_search_documents WHERE kind = 'object');
      DELETE FROM library_search_documents WHERE kind = 'object'; UPDATE library_search_state SET version = 6;`);
  } finally { legacyIndex.close(); }
  app = await startServer(database.path);
  assert.equal((await snapshot(viewer)).objects.find(object => object.id === image.id).imageAlt, phrase);
  assert.deepEqual((await search(viewer, 'eclairage')).map(result => result.boardId), [id]);
  assert.equal((await search(owner, 'eclairage')).length, 2);
  lead = await open(owner);
  const loaded = await lead.commit(change({ locked: false }));
  assert.equal(loaded.revision, version.revision + 1);
});
