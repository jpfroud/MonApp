import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { atomicUpdateOperations, boardObjectInput, operationInput } from '../../server/validation.mjs';
import { copyObjects, readSelection, writeSelection } from '../../src/clipboard.ts';
import { stickyTagKey, stickyTagLabel, stickyTagLength, stickyTagLimit } from '../../src/sticky-tags.ts';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const blank = { id: 'blank', type: 'sticky', x: 10, y: 20, w: 138, h: 138 };
const labelled = { ...blank, id: 'labelled', text: '', tags: ['Équinoxe'] };
const shape = { ...blank, id: 'shape', type: 'rect' };
const change = (patch, expectedTags, objectId = blank.id) => ({ id: randomUUID(), kind: 'update', objectId, patch,
  ...(expectedTags === undefined ? {} : { expectedTags }),
});

test('sticky labels normalize, deduplicate and travel through independent clipboard copies', () => {
  const raw = { ...blank, tags: ['  Re\u0301union  ', 'RÉUNION', 'Reunion', 'Équipe'] };
  const canonical = { ...blank, tags: ['Réunion', 'Reunion', 'Équipe'] };
  assert.equal(stickyTagLabel('  Re\u0301union  '), 'Réunion');
  assert.equal(stickyTagKey('RÉUNION'), stickyTagKey('Re\u0301union'));
  assert.notEqual(stickyTagKey('Reunion'), stickyTagKey('Réunion'));
  assert.equal(stickyTagLabel('a'.repeat(stickyTagLength)), 'a'.repeat(stickyTagLength));
  for (const label of ['🚀 Projet', '42 🚀', '水', '٢']) assert.equal(stickyTagLabel(label), label);
  assert.deepEqual(boardObjectInput(raw), canonical);
  assert.deepEqual(boardObjectInput({ ...blank, tags: [] }), { ...blank, tags: [] });
  for (const tags of [null, 'Réunion', [''], ['🚀'], ['##'], ['\u200b'], ['deux\nlignes'], ['coupe\u2028ici'], ['nul\0interne'], ['a'.repeat(stickyTagLength + 1)],
    Array.from({ length: stickyTagLimit + 1 }, (_, index) => `tag ${index}`)]) {
    assert.throws(() => boardObjectInput({ ...blank, tags }), { code: 'invalid_request' });
  }
  assert.throws(() => boardObjectInput({ ...shape, tags: [] }), { code: 'invalid_request' });
  const move = change({ x: 100 });
  assert.deepEqual(operationInput(move), move);
  assert.deepEqual(atomicUpdateOperations([move]), [move]);
  assert.throws(() => operationInput(change({ tags: ['Équipe'] })), { code: 'invalid_request' });
  assert.throws(() => operationInput(change({ tags: ['🚀'] }, [])), { code: 'invalid_request' });
  assert.deepEqual(operationInput(change({ tags: [] }, ['🚀'])).expectedTags, ['🚀']);
  assert.throws(() => operationInput(change({ x: 100 }, [])), { code: 'invalid_request' });
  assert.throws(() => operationInput({ id: 'guarded-delete', kind: 'delete', objectId: blank.id, expectedTags: [] }), { code: 'invalid_request' });
  assert.throws(() => atomicUpdateOperations([change({ tags: ['Équipe'] }, [])]), { code: 'invalid_request' });
  assert.throws(() => atomicUpdateOperations([change({ tags: ['Équipe'] })]), { code: 'invalid_request' });

  const transfer = new Map();
  const data = { setData: (type, value) => transfer.set(type, value), getData: (type) => transfer.get(type) ?? '' };
  writeSelection(data, [raw]);
  const [pasted] = readSelection(data, '');
  const [copied] = copyObjects([canonical]);
  assert.deepEqual(pasted, canonical);
  assert.deepEqual(copied.tags, canonical.tags);
  assert.notEqual(copied.tags, canonical.tags);
  copied.tags.push('Nouveau');
  assert.deepEqual(canonical.tags, ['Réunion', 'Reunion', 'Équipe']);
});

test('sticky tags are searchable and guarded against concurrent edits, revoked access, and stale replay', { timeout: 15000 }, async (t) => {
  const database = await temporaryDatabase();
  let app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, editor, reader, outsider] = await Promise.all(['Lina', 'Rania', 'Ousmane', 'Camille'].map(name => account(app.url, name)));
  const call = (user, path, method = 'GET', body) => request(app.url, path, { cookie: user.cookie, method, body });
  const imported = await call(owner, '/api/boards/import', 'POST', {
    name: 'Atelier', objects: [blank, { ...labelled, tags: [' E\u0301quinoxe ', 'ÉQUINOXE'] }, shape],
  });
  assert.equal(imported.status, 201);
  const { id } = imported.data.board;
  const path = `/api/boards/${id}`;
  const snapshot = async (user = owner) => (await call(user, path)).data;
  const search = async (user, query) => (await call(user, '/api/search', 'POST', { query })).data.results;
  assert.deepEqual((await snapshot()).objects, [blank, labelled, shape]);
  assert.deepEqual(await search(outsider, 'equinoxe'), []);
  for (const [user, role] of [[editor, 'editor'], [reader, 'viewer']]) {
    assert.equal((await call(owner, `${path}/share`, 'POST', { email: user.email, role })).status, 200);
  }
  assert.deepEqual(await search(reader, 'eqUIn'), [{ kind: 'object', boardId: id, boardName: 'Atelier', sourceId: labelled.id, excerpt: 'Équinoxe' }]);

  const sockets = [];
  t.after(() => Promise.all(sockets.map(socket => socket.close())));
  async function open(user) {
    const socket = connectBoard(app.url, id, user.cookie);
    sockets.push(socket);
    await socket.open;
    const { draftScope } = await socket.next(({ type }) => type === 'snapshot');
    return {
      socket,
      send: (op) => socket.send({ type: 'op', op, draftScope }),
      observe: (id) => socket.next(({ type, op }) => type === 'op' && op.id === id),
      refusal: (id) => socket.next(({ type, opId }) => type === 'error' && id === opId),
      async commit(op) { this.send(op); return this.observe(op.id); },
    };
  }
  let lead = await open(owner);
  let peer = await open(editor);
  const viewer = await open(reader);
  const newNote = { ...blank, id: 'fresh', tags: ['Chrysalide'] };
  await lead.commit({ id: randomUUID(), kind: 'create', object: newNote });
  assert.equal((await search(reader, 'chrys'))[0].sourceId, newNote.id);
  const readOnly = change({ tags: ['Invalide'] }, []);
  viewer.send(readOnly);
  assert.equal((await viewer.refusal(readOnly.id)).code, 'forbidden');

  const accepted = change({ tags: [' Équipe ', 'ÉQUIPE'] }, []);
  const stale = change({ tags: ['Coordination'] }, []);
  const first = await lead.commit(accepted);
  assert.equal(first.revision, 2);
  const observed = await viewer.observe(accepted.id);
  assert.deepEqual(observed.op, { id: accepted.id, kind: 'update', objectId: blank.id, patch: { tags: ['Équipe'] } });
  const withoutGuard = change({ tags: ['Coordination'] });
  peer.send(withoutGuard);
  assert.equal((await peer.refusal(withoutGuard.id)).code, 'invalid_request');
  peer.send(stale);
  assert.equal((await peer.refusal(stale.id)).code, 'tags_changed');
  assert.equal((await snapshot()).revision, 2);
  assert.deepEqual((await snapshot()).objects.find(object => object.id === blank.id).tags, ['Équipe']);
  assert.deepEqual(await search(reader, 'coordination'), []);

  const clear = change({ tags: [] }, ['Équipe']);
  const cleared = await lead.commit(clear);
  assert.equal(cleared.revision, 3);
  assert.deepEqual(await search(reader, 'equipe'), []);
  const db = new DatabaseSync(database.path, { readOnly: true });
  try {
    const metadata = db.prepare('SELECT payload FROM board_operations WHERE board_id = ? AND revision = ?').get(id, cleared.revision);
    const payload = JSON.parse(metadata.payload);
    assert.match(payload.expectedTagsHash, /^[a-f0-9]{64}$/);
    assert.equal(payload.expectedTags, undefined);
    assert.ok(!metadata.payload.includes('Équipe'));
    const index = () => db.prepare('SELECT CAST(id AS TEXT) AS row_id, hex(block) AS content FROM library_search_fts_data ORDER BY id').all();
    const beforeMove = index();
    await lead.commit(change({ x: 200 }, undefined, labelled.id));
    assert.deepEqual(index(), beforeMove);
  } finally { db.close(); }

  await app.close();
  app = await startServer(database.path);
  assert.deepEqual((await snapshot()).objects.find(object => object.id === blank.id).tags, []);
  assert.equal((await search(reader, 'equinoxe'))[0].sourceId, labelled.id);
  lead = await open(owner);
  peer = await open(editor);
  peer.send(stale);
  assert.equal((await peer.refusal(stale.id)).code, 'tags_changed');
  const next = await peer.commit(change({ tags: ['Coordination'] }, []));
  assert.equal(next.revision, 5);
  assert.equal((await search(reader, 'coordination'))[0].sourceId, blank.id);

  await lead.commit(change({ locked: true }));
  const locked = change({ tags: [] }, ['Coordination']);
  peer.send(locked);
  assert.equal((await peer.refusal(locked.id)).code, 'object_locked');
  const wrongType = change({ tags: ['Essai'] }, [], shape.id);
  lead.send(wrongType);
  assert.equal((await lead.refusal(wrongType.id)).code, 'invalid_request');
  assert.equal((await snapshot()).revision, 6);

  const version = (await call(owner, `${path}/versions`, 'POST', { name: 'Étiquettes enregistrées' })).data.version;
  const copy = (await call(owner, `${path}/versions/${version.id}`, 'POST', { name: 'Copie privée' })).data.board;
  assert.equal((await call(reader, `/api/boards/${copy.id}`)).status, 404);
  assert.equal((await search(owner, 'coordination')).length, 2);
  assert.deepEqual((await search(reader, 'coordination')).map(hit => hit.boardId), [id]);
  assert.equal((await call(owner, `${path}/share?email=${encodeURIComponent(reader.email)}`, 'DELETE')).status, 200);
  assert.deepEqual(await search(reader, 'coordination'), []);
});

test('search rebuild repairs a stale v1 projection for tagged notes and line labels while preserving effective access', { timeout: 15000 }, async (t) => {
  const database = await temporaryDatabase();
  let app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, reader, outsider] = await Promise.all(['Lina', 'Ousmane', 'Camille'].map(name => account(app.url, name)));
  const call = (user, path, method = 'GET', body) => request(app.url, path, { cookie: user.cookie, method, body });
  const search = async (user, query) => (await call(user, '/api/search', 'POST', { query })).data.results;
  const tags = { ...blank, text: 'Répartition de la semaine', tags: ['🚀 Orion'] };
  const links = [['line', 'Solstice'], ['arrow', 'Périgée'], ['connector', 'Horizon']].map(([type, text]) => ({ ...shape, id: type, type, text }));
  const imported = await call(owner, '/api/boards/import', 'POST', { name: 'Atelier', objects: [tags, ...links] });
  assert.equal(imported.status, 201);
  const { id } = imported.data.board;
  assert.equal((await call(owner, `/api/boards/${id}/share`, 'POST', { email: reader.email, role: 'viewer' })).status, 200);
  assert.equal((await search(reader, 'orion'))[0].sourceId, tags.id);
  await app.close();

  const db = new DatabaseSync(database.path);
  try {
    assert.ok(db.prepare('SELECT version FROM library_search_state WHERE id = 1').get().version > 1);
    const documents = db.prepare("SELECT document_id, source_id FROM library_search_documents WHERE board_id = ? AND kind = 'object'").all(id);
    assert.equal(documents.length, 4);
    const previousVersion = db.prepare('INSERT OR REPLACE INTO library_search_fts (rowid, body) VALUES (?, ?)');
    const removeIndex = db.prepare('DELETE FROM library_search_fts WHERE rowid = ?');
    const removeDocument = db.prepare('DELETE FROM library_search_documents WHERE document_id = ?');
    const noteDocument = documents.find(document => document.source_id === tags.id);
    previousVersion.run(noteDocument.document_id, tags.text);
    for (const document of documents.filter(item => item.source_id !== tags.id)) {
      removeIndex.run(document.document_id);
      removeDocument.run(document.document_id);
    }
    db.prepare('UPDATE board_objects SET payload = ? WHERE board_id = ? AND id = ?')
      .run(JSON.stringify({ ...tags, tags: [...tags.tags, '🚀'] }), id, tags.id);
    db.exec('UPDATE library_search_state SET version = 1 WHERE id = 1');
    assert.equal(db.prepare('SELECT count(*) AS count FROM library_search_fts WHERE library_search_fts MATCH ?').get('orion').count, 0);
  } finally { db.close(); }

  app = await startServer(database.path);
  for (const [query, found] of [['orion', tags.id], ...links.map(({ text, id: sourceId }) => [text, sourceId])]) {
    const results = await search(reader, query);
    assert.deepEqual(results.map(({ boardId, sourceId }) => [boardId, sourceId]), [[id, found]]);
    assert.deepEqual(await search(outsider, query), []);
  }
  const socket = connectBoard(app.url, id, owner.cookie);
  try {
    await socket.open;
    const { draftScope } = await socket.next(({ type }) => type === 'snapshot');
    const original = [...tags.tags, '🚀'];
    for (const [expected, next] of [[original, [...original, 'Phase 2']], [[...original, 'Phase 2'], [...tags.tags, 'Phase 2']]]) {
      const op = change({ tags: next }, expected, tags.id);
      socket.send({ type: 'op', op, draftScope });
      await socket.next(message => message.type === 'op' && message.op.id === op.id);
    }
    const restored = (await call(owner, `/api/boards/${id}`)).data.objects.find(object => object.id === tags.id);
    assert.deepEqual(restored.tags, [...tags.tags, 'Phase 2']);
  } finally { await socket.close(); }
});
