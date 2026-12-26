import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { serializeTableText } from '../../server/table-text.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

test('board duplication preserves active table fields with an independent generation and access', { timeout: 15_000 }, async t => {
  const database = await temporaryDatabase();
  let app, live, sql;
  t.after(async () => {
    try {
      sql?.close();
      await live?.close();
    } finally {
      try { await app?.close(); }
      finally { await database.close(); }
    }
  });
  app = await startServer(database.path, { staticDir: null, secureCookies: false });
  const [owner, reader] = await Promise.all([
    account(app.url, 'Propriétaire des grilles'), account(app.url, 'Lecteur des grilles'),
  ]);
  async function call(actor, path, status, method = 'GET', body) {
    const response = await request(app.url, path, {
      cookie: actor.cookie, method, body, headers: { Origin: app.url, 'X-Canevif-Account': actor.id },
    });
    assert.equal(response.status, status, response.data?.code);
    return response.data;
  }
  const { board: source } = await call(owner, '/api/boards', 201, 'POST', { name: 'Grilles à dupliquer' });
  const sourcePath = '/api/boards/' + source.id;
  const grantViewer = path => call(owner, path + '/share', 200, 'POST', { email: reader.email, role: 'viewer' });
  await grantViewer(sourcePath);

  live = connectBoard(app.url, source.id, owner.cookie);
  await live.open;
  const { draftScope } = await live.next(event => event.type === 'snapshot');
  async function submit(operation) {
    const op = { id: randomUUID(), ...operation };
    live.send({ type: 'op', op, draftScope });
    return live.next(event => event.type === 'op' && event.op.id === op.id);
  }
  const text = serializeTableText([['Projet', 'Montant', 'Échéance'], ['Îlot', '1,25', '2024-02-29']]);
  const dormantText = serializeTableText([['Projet', 'Montant', 'Échéance'], ['Rivage', '2,50', '2026-11-30']]);
  const active = { id: 'grille-active', type: 'table', x: 10, y: 20, w: 450, h: 220, text };
  const dormant = { ...active, id: 'grille-dormante', x: 480, text: dormantText };
  const layout = () => ['text', 'decimal', 'date'].map(kind => ({ id: randomUUID(), kind }));
  const fields = layout();
  async function setFields(object, expectedTableFields, nextFields) {
    const commit = await submit({ kind: 'update', objectId: object.id, expectedText: object.text, expectedTableFields,
      patch: { text: object.text, tableFields: nextFields } });
    const state = { generation: expectedTableFields.generation, fields: nextFields };
    assert.deepEqual(commit.tableFields, state);
    return state;
  }
  const primaryCreated = await submit({ kind: 'create', object: active });
  assert.ok(primaryCreated.revision > 0);
  const sourceState = await setFields(active, { generation: primaryCreated.revision, fields: null }, fields);
  const dormantCreated = await submit({ kind: 'create', object: dormant });
  await setFields(dormant, { generation: dormantCreated.revision, fields: null }, layout());

  // Simulate a sidecar whose recorded text no longer matches after a legacy edit.
  sql = new DatabaseSync(database.path);
  const invalidate = sql.prepare('UPDATE board_table_fields SET text_digest = ? WHERE board_id = ? AND object_id = ?');
  assert.equal(invalidate.run('0'.repeat(64), source.id, dormant.id).changes, 1);

  const fieldPath = (path, id) => path + '/table-fields/' + id;
  assert.deepEqual(await call(reader, fieldPath(sourcePath, active.id), 200), sourceState);
  assert.deepEqual(await call(reader, fieldPath(sourcePath, dormant.id), 200), { generation: dormantCreated.revision, fields: null });
  const denied = await call(reader, sourcePath + '/duplicate', 403, 'POST', {});
  assert.equal(denied.code, 'forbidden');

  const { board: copy } = await call(owner, sourcePath + '/duplicate', 201, 'POST', { name: 'Grilles indépendantes' });
  assert.notEqual(copy.id, source.id);
  const copyPath = '/api/boards/' + copy.id;
  const { revision, objects } = await call(owner, copyPath, 200);
  assert.equal(revision, 0);
  assert.deepEqual(objects.map(({ id, type, text }) => ({ id, type, text })),
    [active, dormant].map(({ id, type, text }) => ({ id, type, text })));
  const copiedFields = fieldPath(copyPath, active.id);
  const copyState = { generation: -2, fields };
  assert.deepEqual(await call(owner, copiedFields, 200), copyState);
  assert.deepEqual(await call(owner, fieldPath(copyPath, dormant.id), 200), { generation: -1, fields: null });
  const storedCopyLayouts = sql.prepare('SELECT object_id FROM board_table_fields WHERE board_id = ? ORDER BY object_id').all(copy.id);
  assert.deepEqual(storedCopyLayouts.map(row => row.object_id), [active.id]);

  await call(reader, copiedFields, 404);
  await grantViewer(copyPath);
  assert.deepEqual(await call(reader, copiedFields, 200), copyState);
  await call(owner, copyPath + '/share?email=' + encodeURIComponent(reader.email), 200, 'DELETE');
  await call(reader, copiedFields, 404);

  const changedFields = [fields[0], { ...fields[1], kind: 'text' }, fields[2]];
  const changedSourceState = await setFields(active, sourceState, changedFields);
  assert.deepEqual(await call(reader, fieldPath(sourcePath, active.id), 200), changedSourceState);
  assert.deepEqual(await call(owner, copiedFields, 200), copyState);
});
