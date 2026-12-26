import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const note = { id: 'note', type: 'sticky', text: 'C’est quand même pas mal', x: 0, y: 0, w: 188, h: 160, fontSize: 24, textAlign: 'right' };
const shape = { id: 'forme', type: 'frame', text: 'Une zone', x: 260, y: 0, w: 188, h: 160, fontSize: 20 };
const update = (objectId, patch) => ({ id: randomUUID(), kind: 'update', objectId, patch });

test('a sticky note can return to automatic size without storing a null style', { timeout: 15_000 }, async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { staticDir: null, secureCookies: false });
  t.after(async () => { try { await app.close(); } finally { await database.close(); } });
  const [owner, viewer] = await Promise.all(['Autrice de note', 'Lectrice de note'].map(name => account(app.url, name)));
  const call = (actor, path, method = 'GET', body) => request(app.url, path, {
    method, body, cookie: actor.cookie, headers: { 'X-Canevif-Account': actor.id },
  });
  const imported = await call(owner, '/api/boards/import', 'POST', { name: 'Recette post-it', objects: [note, shape] });
  assert.equal(imported.status, 201);
  const { id } = imported.data.board;
  const path = `/api/boards/${id}`;
  assert.equal((await call(owner, path + '/share', 'POST', { email: viewer.email, role: 'viewer' })).status, 200);
  async function open(actor) {
    const live = connectBoard(app.url, id, actor.cookie, [['account', actor.id]]);
    await live.open;
    const snapshot = await live.next(event => event.type === 'snapshot');
    return { live, snapshot };
  }
  const [host, reader] = await Promise.all([open(owner), open(viewer)]);
  const op = (client, change) => {
    client.live.send({ type: 'op', op: change, draftScope: client.snapshot.draftScope });
    return client.live.next(event => event.opId === change.id || event.op?.id === change.id);
  };
  async function scene() {
    const result = await call(owner, path);
    assert.equal(result.status, 200);
    return { revision: result.data.revision, objects: result.data.objects };
  }
  const automatic = { ...note };
  delete automatic.fontSize;
  const reset = update(note.id, { fontSize: null });
  assert.equal((await op(reader, update(note.id, { fontSize: null }))).code, 'forbidden');
  const accepted = await op(host, reset);
  assert.equal(accepted.type, 'op', accepted.message);
  assert.deepEqual((await reader.live.next(event => event.op?.id === reset.id)).op, reset);
  assert.deepEqual(await scene(), { revision: accepted.revision, objects: [automatic, shape] });

  const archived = await call(owner, path + '/native-archive');
  assert.equal(archived.status, 200);
  assert.deepEqual(archived.data.objects, [automatic, shape]);
  const restored = await call(owner, '/api/boards/import', 'POST', { name: 'Note archivée', objects: archived.data.objects });
  assert.equal(restored.status, 201);
  const invalidArchive = await call(owner, '/api/boards/import', 'POST', {
    name: 'Note mal formée', objects: [{ ...note, fontSize: null }],
  });
  assert.equal(invalidArchive.status, 400);

  assert.equal((await op(host, update(shape.id, { fontSize: null }))).code, 'invalid_request');
  assert.equal((await op(host, update(note.id, { fontSize: 'auto' }))).code, 'invalid_request');
  const batchId = randomUUID();
  host.live.send({ type: 'op-batch', id: batchId, draftScope: host.snapshot.draftScope,
    operations: [update(shape.id, { fontSize: 48 }), update(note.id, { fontSize: null })] });
  assert.equal((await host.live.next(event => event.type === 'batch-error' && event.id === batchId)).code, 'invalid_request');
  assert.deepEqual(await scene(), { revision: accepted.revision, objects: [automatic, shape] });

  const manual = await op(host, update(note.id, { fontSize: 32, locked: true }));
  assert.equal(manual.type, 'op');
  assert.equal((await op(host, update(note.id, { fontSize: null }))).code, 'object_locked');
  assert.equal((await op(host, update(note.id, { fontSize: 36 }))).code, 'object_locked');
  assert.deepEqual(await scene(), { revision: manual.revision, objects: [{ ...note, fontSize: 32, locked: true }, shape] });
});

test('une forme retrouve la taille qui montre tout son texte', { timeout: 15_000 }, async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { staticDir: null, secureCookies: false });
  t.after(async () => { try { await app.close(); } finally { await database.close(); } });
  const owner = await account(app.url, 'Autrice de forme');
  const call = (path, method = 'GET', body) => request(app.url, path, { method, body, cookie: owner.cookie, headers: { 'X-Canevif-Account': owner.id } });
  const forms = ['rect', 'ellipse'].map(type => ({ id: type, type, text: 'Une forme', x: 0, y: 0, w: 184, h: 104, fontSize: 40 }));
  const imported = await call('/api/boards/import', 'POST', { name: 'Taille des formes', objects: forms });
  assert.equal(imported.status, 201);
  const { id } = imported.data.board;
  const live = connectBoard(app.url, id, owner.cookie, [['account', owner.id]]);
  await live.open;
  const { draftScope } = await live.next(event => event.type === 'snapshot');
  const newer = connectBoard(app.url, id, owner.cookie, [['account', owner.id], ['shapeSizeResets', '1']]);
  await newer.open;
  await newer.next(event => event.type === 'snapshot');
  for (const form of forms) {
    const change = update(form.id, { fontSize: null });
    // Une page qui sait rendre la taille reçoit l’opération ; une page plus ancienne relit le tableau.
    const [received, reread] = [newer.fresh(event => event.op?.id === change.id || event.type === 'snapshot'),
      live.fresh(event => ['op', 'snapshot', 'error'].includes(event.type))];
    live.send({ type: 'op', op: change, draftScope });
    assert.deepEqual((await received).op, change);
    const answer = await reread;
    assert.equal(answer.type, 'snapshot', answer.message);
    assert.equal(answer.objects.find(object => object.id === form.id).fontSize, undefined);
  }
  const { data } = await call(`/api/boards/${id}`);
  assert.deepEqual(data.objects, forms.map(({ fontSize: _, ...form }) => form));
});
