// Le fond d’un texte suit son tableau : copie, archive, puis archive relue. Une archive d’avant, sans fond, s’importe toujours.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const color = '#bde9e1';

test('dupliquer un tableau, ou l’exporter puis l’importer, garde le fond de ses textes', async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { staticDir: null, secureCookies: false, authRateLimit: false });
  const sockets = [];
  t.after(async () => { await Promise.all(sockets.map(socket => socket.close())); await app.close(); await database.close(); });
  const owner = await account(app.url, 'Anne Fond');
  const call = async (path, method, body, headers = {}) => {
    const response = await request(app.url, path, { cookie: owner.cookie, headers: { 'X-Canevif-Account': owner.id, ...headers }, method, body });
    assert.ok(response.status < 300, JSON.stringify(response.data));
    return response.data;
  };
  const text = { id: randomUUID(), type: 'text', x: -40, y: 30, w: 240, h: 90, text: 'Titre sur fond' };
  const plain = { ...text, id: randomUUID(), x: 300, text: 'Sans fond' };
  const { board } = await call('/api/boards/import', 'POST', { name: 'Fonds', objects: [text, plain] });
  const read = async id => {
    const client = connectBoard(app.url, id, owner.cookie, [['account', owner.id], ['textBackgrounds', '1']]);
    sockets.push(client);
    await client.open;
    return { client, snapshot: await client.next(({ type }) => type === 'snapshot') };
  };
  const { client, snapshot } = await read(board.id);
  client.send({ type: 'op-text-background', draftScope: snapshot.draftScope, op: { id: randomUUID(), kind: 'update', objectId: text.id, patch: {},
    expectedTextBackground: { observedRevision: snapshot.revision, expectedColor: null, color } } });
  await client.next(({ type }) => type === 'op');
  const expected = async id => {
    const { snapshot: { objects, textBackgrounds } } = await read(id);
    const { id: target } = objects.find(object => object.text === text.text);
    assert.deepEqual(textBackgrounds, [{ objectId: target, color }]);
  };
  await expected(board.id);

  await expected((await call(`/api/boards/${board.id}/duplicate`, 'POST', { name: 'Copie' })).board.id);

  const { archiveVersion, ...scene } = await call(`/api/boards/${board.id}/native-archive`, 'GET', undefined, { 'X-Canevif-Native-Archive-Version': '2' });
  assert.equal(archiveVersion, 2);
  assert.deepEqual(scene.textBackgrounds, [{ objectId: text.id, color }]);
  const archive = { format: 'canevif-board', version: 2, name: 'Relu', scene };
  await expected((await call('/api/boards/import', 'POST', archive)).board.id);

  const { textBackgrounds: _none, ...before } = scene;
  const older = (await call('/api/boards/import', 'POST', { ...archive, scene: before })).board;
  assert.deepEqual((await read(older.id)).snapshot.textBackgrounds, []);
  for (const wrong of [[{ objectId: randomUUID(), color }], [{ objectId: text.id, color: 'rouge' }], [{ objectId: text.id, color }, { objectId: text.id, color }], {}]) {
    const refused = await request(app.url, '/api/boards/import', { cookie: owner.cookie, headers: { 'X-Canevif-Account': owner.id }, method: 'POST', body: { ...archive, scene: { ...scene, textBackgrounds: wrong } } });
    assert.equal(refused.status, 400, JSON.stringify(wrong));
  }
});
