import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createBoardVersionCaptureExecutor, createBoardVersionReader } from '../../server/board-version-capture.mjs';
import { createStore } from '../../server/store.mjs';
import { serializeTableText } from '../../server/table-text.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const grid = {
  id: 'grille-de-version', type: 'table', x: 24, y: 48, w: 440, h: 220,
  text: serializeTableText([['Projet', 'Montant', 'Échéance'], ['Équipe Îlot', '1,25', '2024-02-29']]),
};

function typedUpdate(generation, expected, fields) {
  return { id: randomUUID(), kind: 'update', objectId: grid.id, expectedText: grid.text,
    expectedTableFields: { generation, fields: expected }, patch: { text: grid.text, tableFields: fields } };
}

const layout = () => ['text', 'decimal', 'date'].map(kind => ({ id: randomUUID(), kind }));
const creation = () => ({ id: randomUUID(), kind: 'create', object: grid });
const archive = fields => [{ objectId: grid.id, fields }];
const isQuota = error => error.code === 'version_quota';

test('a named version pins typed layouts to its WAL snapshot and restores them on a fresh generation', { timeout: 17_000 }, async t => {
  const database = await temporaryDatabase();
  let store, executor;
  t.after(async () => {
    try { await executor?.close(); }
    finally { try { store?.close(); } finally { await database.close(); } }
  });
  store = createStore(database.path);
  const owner = store.createUser('Propriétaire de la version typée', randomUUID() + '@example.test', 'inutilisable-fixture');
  const sessionHash = randomUUID();
  const time = Date.now();
  store.replaceSession(null, sessionHash, owner.id, time, time + 60_000);
  const { id } = store.createBoard(owner.id, 'Grille à versionner');
  const prepare = () => store.versions.prepareNamedCapture(id, owner.id, sessionHash);
  const { anchor } = prepare();
  const apply = operation => store.applyOperation(id, owner.id, operation, anchor.draftScope);
  const save = (name, capture) => store.versions.saveNamedCapture(id, owner.id, sessionHash, name, anchor, capture);
  const preview = version => store.versions.preview(id, owner.id, version.id);
  const { revision: generation } = apply(creation());
  assert.ok(generation > 0);
  const automaticTime = Date.now() + 3_601_000;
  assert.equal(store.versions.nextAutomatic(automaticTime), id);
  assert.deepEqual([...store.versions.captureAutomatic(id, automaticTime)], [id]);
  const automatic = store.versions.list(id, owner.id).find(version => version.kind === 'automatic');
  assert.ok(automatic);
  assert.equal(automatic.revision, generation);
  const legacy = store.versions.save(id, owner.id, 'Avant les types');
  const fields = layout();
  const { revision: pinnedRevision } = apply(typedUpdate(generation, null, fields));
  const changedFields = [fields[0], { ...fields[1], kind: 'text' }, fields[2]];

  let pinned;
  const reader = new DatabaseSync(database.path, { readOnly: true });
  try {
    const read = createBoardVersionReader(reader);
    reader.exec('BEGIN DEFERRED');
    assert.equal(reader.prepare('SELECT revision FROM boards WHERE id = ?').get(id).revision, pinnedRevision);
    const updated = apply(typedUpdate(generation, fields, changedFields));
    assert.equal(updated.revision, pinnedRevision + 1);
    assert.deepEqual(updated.tableFields, { generation, fields: changedFields });
    pinned = read(id, anchor, prepare().byteBudget);
    reader.exec('COMMIT');
  } finally { reader.close(); }

  assert.equal(pinned.revision, pinnedRevision);
  assert.deepEqual(JSON.parse(pinned.snapshot), [grid]);
  assert.deepEqual(JSON.parse(pinned.tableFields), archive(fields));
  const named = save('Types historiques', pinned);
  assert.deepEqual(preview(named), { version: named, objects: [grid], tableFields: archive(fields), timelineMilestones: [] });

  assert.equal(store.versions.nextAutomatic(Date.now() + 3_601_000), id);
  for (const earlier of [legacy, automatic]) {
    const historical = preview(earlier);
    assert.deepEqual(historical.objects, [grid]);
    assert.equal(Object.hasOwn(historical, 'tableFields'), false);
    const copy = store.versions.restore(id, owner.id, earlier.id);
    assert.deepEqual(store.snapshot(copy.id, owner.id).objects, [grid]);
    assert.deepEqual(store.readTableFields(copy.id, owner.id, grid.id), { generation: -1, fields: null });
  }

  executor = createBoardVersionCaptureExecutor(database.path);
  const { byteBudget } = prepare();
  const latest = await executor.capture(id, anchor, { byteBudget });
  assert.equal(latest.revision, pinnedRevision + 1);
  assert.deepEqual(JSON.parse(latest.snapshot), [grid]);
  assert.deepEqual(JSON.parse(latest.tableFields), archive(changedFields));
  const withoutFields = latest.bytes + Buffer.byteLength(latest.milestones);
  await assert.rejects(() => executor.capture(id, anchor, { byteBudget: withoutFields }), isQuota);

  const beforeFailure = store.versions.list(id, owner.id);
  const failpoint = new DatabaseSync(database.path);
  try {
    failpoint.exec("CREATE TRIGGER fail_version_fields BEFORE INSERT ON board_version_table_fields BEGIN SELECT RAISE(ABORT, 'version table fields test failure'); END");
    assert.throws(() => save('Capture forcée à échouer', latest), /version table fields test failure/);
    assert.deepEqual(store.versions.list(id, owner.id), beforeFailure);
    assert.equal(prepare().byteBudget, byteBudget);
  } finally {
    try { failpoint.exec('DROP TRIGGER IF EXISTS fail_version_fields'); }
    finally { failpoint.close(); }
  }
  const latestNamed = save('Types courants', latest);
  assert.deepEqual(preview(latestNamed).tableFields, archive(changedFields));
  assert.equal(prepare().byteBudget, byteBudget - withoutFields - Buffer.byteLength(latest.tableFields));

  const restored = store.versions.restore(id, owner.id, named.id);
  assert.deepEqual(store.snapshot(restored.id, owner.id).objects, [grid]);
  assert.deepEqual(store.readTableFields(restored.id, owner.id, grid.id), { generation: -1, fields });
  assert.deepEqual(store.readTableFields(id, owner.id, grid.id), { generation, fields: changedFields });
});

test('the synchronous named-version HTTP fallback keeps typed fields in preview and restore', { timeout: 12_000 }, async t => {
  const app = await startServer(':memory:', { staticDir: null, secureCookies: false });
  let live;
  t.after(async () => { try { await live?.close(); } finally { await app.close(); } });
  const owner = await account(app.url, 'Propriétaire en mémoire');
  async function call(path, status, method = 'GET', body) {
    const response = await request(app.url, path, { cookie: owner.cookie, method, body, headers: {
      Origin: app.url, 'X-Canevif-Account': owner.id,
    } });
    assert.equal(response.status, status, response.data?.code);
    return response.data;
  }
  const { board } = await call('/api/boards', 201, 'POST', { name: 'Recette en mémoire' });
  const path = '/api/boards/' + board.id;
  live = connectBoard(app.url, board.id, owner.cookie);
  await live.open;
  const { draftScope } = await live.next(event => event.type === 'snapshot');
  function submit(op) {
    live.send({ type: 'op', op, draftScope });
    return live.next(event => event.type === 'op' && event.op.id === op.id);
  }
  const { revision: generation } = await submit(creation());
  const fields = layout();
  const updated = await submit(typedUpdate(generation, null, fields));
  const { version } = await call(path + '/versions', 201, 'POST', { name: 'Capture synchrone' });
  assert.equal(version.revision, updated.revision);
  const versionPath = path + '/versions/' + version.id;
  assert.deepEqual(await call(versionPath, 200), { version, objects: [grid], tableFields: archive(fields), timelineMilestones: [] });
  const { board: copy } = await call(versionPath, 201, 'POST', { name: 'Copie synchrone' });
  assert.deepEqual(await call('/api/boards/' + copy.id + '/table-fields/' + grid.id, 200), { generation: -1, fields });
});
