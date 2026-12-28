// Le fond d’un texte suit son tableau dupliqué, sa version enregistrée et son archive JSON.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { openDatabase } from '../../server/database.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const color = '#bde9e1';

async function painted(t) {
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
  return { call, database, board, text, expected };
}

test('dupliquer un tableau garde le fond de ses textes', async t => {
  const { board, call, expected } = await painted(t);
  await expected((await call(`/api/boards/${board.id}/duplicate`, 'POST', { name: 'Copie' })).board.id);
});

test('une version garde le fond de ses textes, même retiré depuis, et le rend à sa copie', async t => {
  const { board, call, database, expected, text } = await painted(t);
  const versions = `/api/boards/${board.id}/versions`;
  const { version } = await call(versions, 'POST', { name: 'Avec fond' });
  const announced = { 'X-Canevif-Version-Text-Formats': '1', 'X-Canevif-Version-Text-Backgrounds': '1' };
  assert.deepEqual((await call(`${versions}/${version.id}`, 'GET', undefined, announced)).textBackgrounds, [{ objectId: text.id, color }]);
  assert.equal((await call(`${versions}/${version.id}`)).textBackgrounds, undefined, 'une page d’avant n’en reçoit pas');
  // L’objet enregistré et la version elle-même gardent la forme que le service d’avant sait lire.
  const db = openDatabase(database.path);
  t.after(() => db.close());
  assert.ok(!db.prepare('SELECT snapshot FROM board_versions').get().snapshot.includes(color));
  const rows = () => db.prepare("SELECT count(*) AS n FROM board_objects WHERE id LIKE ':version-extras:%'").get().n;
  assert.equal(rows(), 1);
  db.prepare('DELETE FROM board_text_backgrounds WHERE board_id = ?').run(board.id);
  await expected((await call(`${versions}/${version.id}`, 'POST', { name: 'Reprise' })).board.id);
  await call(`${versions}/${version.id}`, 'DELETE');
  assert.equal(rows(), 0, 'le fond part avec sa version');
});

test('l’archive JSON garde le fond des textes, seule et en lot', async t => {
  const { board, call, expected, text } = await painted(t);
  const scene = await call(`/api/boards/${board.id}/native-archive`, 'GET', undefined, { 'X-Canevif-Native-Archive-Version': '2' });
  assert.deepEqual(scene.textBackgrounds, [{ objectId: text.id, color }]);
  const { archiveVersion, ...contents } = scene;
  const archive = { format: 'canevif-board', version: archiveVersion, name: 'Archive', scene: contents };
  await expected((await call('/api/boards/import', 'POST', archive)).board.id);
  const refused = async textBackgrounds => assert.rejects(call('/api/boards/import', 'POST', { ...archive, scene: { ...contents, textBackgrounds } }), /fonds de texte/u);
  await refused([{ objectId: text.id, color: 'red' }]);
  await refused([{ objectId: text.id, color }, { objectId: text.id, color }]);
  await refused([{ objectId: randomUUID(), color }]);
});
