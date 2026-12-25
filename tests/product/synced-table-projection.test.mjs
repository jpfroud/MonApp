import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { serializeTableText } from '../../server/table-text.mjs';
import { account, connectBoard, request, startServer } from './support.mjs';

test('a selected linked table reads the same-generation fields only with both board grants', async t => {
  const app = await startServer(':memory:', { secureCookies: false });
  let writer;
  t.after(async () => {
    try { await writer?.close(); }
    finally { await app.close(); }
  });
  const [owner, participant, destinationOnly] = await Promise.all([
    account(app.url, 'Mila'), account(app.url, 'Aksel'), account(app.url, 'Sara'),
  ]);
  function call(actor, path, options = {}) {
    return request(app.url, path, { cookie: actor.cookie, ...options, headers: {
      'X-Canevif-Account': actor.id, ...options.headers,
    } });
  }
  const tableText = serializeTableText([['Mesure', 'Valeur'], ['Moyenne', '12,5']]);
  const object = { id: randomUUID(), type: 'table', x: 25, y: 40, w: 480, h: 220, text: tableText };
  const fields = ['text', 'decimal'].map(kind => ({ id: randomUUID(), kind }));
  const imported = await call(owner, '/api/boards/import', { method: 'POST', body: {
    name: 'Grille originale', objects: [object], tableFields: [{ objectId: object.id, fields }],
  } });
  assert.equal(imported.status, 201);
  const created = await call(owner, '/api/boards', { method: 'POST', body: { name: 'Destination liée' } });
  assert.equal(created.status, 201);
  const source = imported.data.board;
  const destination = created.data.board;
  const sourcePath = `/api/boards/${source.id}`;
  const targetPath = `/api/boards/${destination.id}`;
  const grants = (actor, path, role) => call(owner, `${path}/share`, { method: 'POST', body: { email: actor.email, role } });
  assert.equal((await grants(participant, sourcePath, 'editor')).status, 200);
  assert.equal((await grants(participant, targetPath, 'editor')).status, 200);
  assert.equal((await grants(destinationOnly, targetPath, 'editor')).status, 200);
  const before = await call(owner, targetPath);
  assert.equal(before.status, 200);
  const markerId = randomUUID();
  assert.equal((await call(owner, `${targetPath}/synced-copies`, { method: 'POST', body: {
    id: markerId, sourceBoardId: source.id, sourceObjectId: object.id, draftScope: before.data.draftScope, x: 20, y: 30,
  } })).status, 201);
  const copyPath = `${targetPath}/synced-copies/${markerId}`;
  const tablePath = `${copyPath}?view=table`;
  const [original, placement] = await Promise.all([
    call(owner, `${sourcePath}/table-fields/${object.id}`), call(owner, targetPath),
  ]);
  const expected = { text: tableText, columnFields: original.data, adjustable: true };
  assert.deepEqual((await call(participant, tablePath)).data, { table: expected });
  assert.equal((await call(destinationOnly, tablePath)).status, 404);
  assert.equal((await call(participant, tablePath, { headers: { 'X-Canevif-Account': owner.id } })).status, 403);
  assert.equal((await call(participant, `${tablePath}&view=table`)).status, 400);
  assert.equal((await call(owner, `${sourcePath}/synced-copies/${object.id}?view=table`)).status, 404);
  assert.equal((await call(owner, copyPath)).status, 200);

  assert.equal((await grants(participant, sourcePath, 'viewer')).status, 200);
  assert.deepEqual((await call(participant, tablePath)).data.table, { ...expected, adjustable: false });
  assert.equal((await grants(participant, sourcePath, 'editor')).status, 200);
  assert.equal((await grants(participant, targetPath, 'viewer')).status, 200);
  assert.deepEqual((await call(participant, tablePath)).data.table, { ...expected, adjustable: false });

  writer = connectBoard(app.url, source.id, owner.cookie);
  await writer.open;
  const { draftScope } = await writer.next(message => message.type === 'snapshot');
  const modifiedFields = [fields[0], { ...fields[1], kind: 'text' }];
  const operation = { id: randomUUID(), kind: 'update', objectId: object.id, expectedText: tableText,
    expectedTableFields: original.data, patch: { text: tableText, tableFields: modifiedFields } };
  writer.send({ type: 'op', draftScope, op: operation });
  const delivered = await writer.next(message => message.op?.id === operation.id || message.opId === operation.id);
  assert.equal(delivered.type, 'op', delivered.code);
  assert.deepEqual((await call(participant, tablePath)).data.table, {
    text: tableText, columnFields: { generation: original.data.generation, fields: modifiedFields }, adjustable: false,
  });
  const persisted = await call(owner, `${targetPath}/native-archive`);
  assert.equal(persisted.status, 200);
  assert.deepEqual(persisted.data, { revision: placement.data.revision, objects: placement.data.objects });
  assert.equal(persisted.data.objects[0].type, 'rect');
  assert.equal(persisted.data.objects[0].text, 'Copie liée');

  assert.equal((await call(owner, `${sourcePath}/share?email=${encodeURIComponent(participant.email)}`, { method: 'DELETE' })).status, 200);
  assert.equal((await call(participant, tablePath)).status, 404);
  assert.equal((await call(owner, `${targetPath}/share?email=${encodeURIComponent(destinationOnly.email)}`, { method: 'DELETE' })).status, 200);
  assert.equal((await call(destinationOnly, tablePath)).status, 404);
});
