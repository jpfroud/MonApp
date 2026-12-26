import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createStore } from '../../server/store.mjs';
import { serializeTableText } from '../../server/table-text.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const hour = 60 * 60 * 1000;
const lifetime = 90 * 24 * hour;
const initialTime = Date.UTC(2032, 2, 18, 10, 5);
const tableText = name => serializeTableText([['Projet', 'Prix', 'Échéance'], [name, '1,25', '2024-02-29']]);
const table = { id: 'grille-automatique', type: 'table', x: 18, y: 20, w: 440, h: 200, text: tableText('Équipe Îlot') };
const newFields = () => ['text', 'decimal', 'date'].map(kind => ({ id: randomUUID(), kind }));
const layouts = fields => [{ objectId: table.id, fields }];
const createTable = () => ({ id: randomUUID(), kind: 'create', object: table });
const updateTable = patch => ({ id: randomUUID(), kind: 'update', objectId: table.id, patch });
const typeTable = (generation, previous, next, text = table.text) => ({
  ...updateTable({ text, tableFields: next }), expectedText: table.text, expectedTableFields: { generation, fields: previous },
});
const boardPath = id => '/api/boards/' + id;
const fieldsPath = id => boardPath(id) + '/table-fields/' + table.id;

test('automatic history preserves the typed layout of its revision and removes expired layouts', { timeout: 17_000 }, async t => {
  const database = await temporaryDatabase();
  let app, live, tick, sql;
  let time = initialTime;
  t.after(async () => {
    try { sql?.close(); await live?.close(); }
    finally { try { await app?.close(); } finally { await database.close(); } }
  });
  app = await startServer(database.path, { secureCookies: false, staticDir: null, versionOptions: {
    now: () => time,
    schedule(run) { tick = run; return () => { tick = undefined; }; },
  } });
  const [owner, viewer] = await Promise.all([
    account(app.url, 'Propriétaire de l’historique auto'), account(app.url, 'Lecteur de l’historique auto'),
  ]);
  async function call(path, { actor = owner, method = 'GET', body, status = 200 } = {}) {
    const response = await request(app.url, path, { method, body, cookie: actor.cookie,
      headers: { Origin: app.url, 'X-Canevif-Account': actor.id } });
    assert.equal(response.status, status, response.data?.code);
    return response.data;
  }
  const { board } = await call('/api/boards', { method: 'POST', status: 201, body: { name: 'Historique des grilles' } });
  const versionsPath = boardPath(board.id) + '/versions';
  await call(boardPath(board.id) + '/share', { method: 'POST', body: { email: viewer.email, role: 'viewer' } });
  live = connectBoard(app.url, board.id, owner.cookie);
  await live.open;
  const { draftScope } = await live.next(event => event.type === 'snapshot');
  async function submit(op) {
    live.send({ type: 'op', op, draftScope });
    return live.next(event => event.type === 'op' && event.op.id === op.id);
  }
  const { revision: generation } = await submit(createTable());
  const fields = newFields();
  const { revision } = await submit(typeTable(generation, null, fields));
  time += hour;
  await tick();
  const { versions: [saved] } = await call(versionsPath);
  assert.equal(saved.kind, 'automatic');
  assert.equal(saved.revision, revision);
  const savedPath = versionsPath + '/' + saved.id;
  const expected = { version: saved, objects: [table], tableFields: layouts(fields) };
  assert.deepEqual(await call(savedPath), expected);
  await call(savedPath, { actor: viewer, status: 403 });
  await call(savedPath, { actor: viewer, method: 'POST', body: {}, status: 403 });

  sql = new DatabaseSync(database.path, { readOnly: true });
  const sidecar = sql.prepare('SELECT layouts, byte_count FROM board_auto_version_table_fields WHERE version_id = ?');
  const stored = sidecar.get(saved.id);
  assert.deepEqual(JSON.parse(stored.layouts), layouts(fields));
  assert.equal(stored.byte_count, Buffer.byteLength(stored.layouts));
  const changed = [fields[0], { ...fields[1], kind: 'text' }, fields[2]];
  assert.equal((await submit(typeTable(generation, fields, changed))).revision, revision + 1);
  assert.deepEqual(await call(fieldsPath(board.id)), { generation, fields: changed });
  assert.deepEqual(await call(savedPath), expected);

  const { board: copy } = await call(savedPath, { method: 'POST', status: 201, body: { name: 'Grille restaurée' } });
  assert.notEqual(copy.id, board.id);
  assert.ok(generation > 0);
  assert.deepEqual((await call(boardPath(copy.id))).objects, [table]);
  assert.deepEqual(await call(fieldsPath(copy.id)), { generation: -1, fields });

  time += lifetime - 1;
  assert.deepEqual(await call(savedPath), expected);
  time++;
  await tick();
  await call(savedPath, { status: 404 });
  assert.equal(sql.prepare('SELECT id FROM board_auto_versions WHERE id = ?').get(saved.id), undefined);
  assert.equal(sidecar.get(saved.id), undefined);
  assert.deepEqual(await call(fieldsPath(copy.id)), { generation: -1, fields });
});

for (const quota of ['perBoardBytes', 'totalBytes']) {
  test('automatic version quota accounts for layout bytes in ' + quota, { timeout: 12_000 }, async t => {
    const database = await temporaryDatabase();
    let store, sql;
    let time = initialTime;
    t.after(async () => {
      try { sql?.close(); store?.close(); }
      finally { await database.close(); }
    });
    const fields = newFields();
    const sceneBytes = Buffer.byteLength(JSON.stringify([table]));
    const metadataBytes = Buffer.byteLength(JSON.stringify(layouts(fields)));
    const budget = 2 * sceneBytes + metadataBytes;
    const limits = { perBoardCount: 10, totalCount: 20, perBoardBytes: budget * 10, totalBytes: budget * 10, [quota]: budget };
    store = createStore(database.path, { now: () => time, limits });
    sql = new DatabaseSync(database.path);
    const owner = store.createUser('Propriétaire du quota automatique', randomUUID() + '@example.test', 'inutilisable-fixture');
    const { id } = store.createBoard(owner.id, 'Grille et quota');
    const { draftScope } = store.snapshot(id, owner.id);
    const apply = operation => store.applyOperation(id, owner.id, operation, draftScope);
    const versions = () => store.versions.list(id, owner.id);
    const hasLayout = sql.prepare('SELECT 1 FROM board_auto_version_table_fields WHERE version_id = ?');
    const { revision: generation } = apply(createTable());
    apply(typeTable(generation, null, fields));
    time += hour;
    assert.deepEqual([...store.versions.captureAutomatic(id, time)], [id]);
    const [first] = versions();
    assert.ok(hasLayout.get(first.id));

    apply(updateTable({ x: 19 }));
    time += hour;
    if (quota === 'perBoardBytes') {
      sql.exec("CREATE TRIGGER fail_auto_layout BEFORE INSERT ON board_auto_version_table_fields BEGIN SELECT RAISE(ABORT, 'automatic layout test failure'); END");
      try {
        assert.throws(() => store.versions.captureAutomatic(id, time), /automatic layout test failure/);
        assert.deepEqual(versions(), [first]);
        assert.ok(hasLayout.get(first.id));
      } finally { sql.exec('DROP TRIGGER fail_auto_layout'); }
    }
    assert.deepEqual([...store.versions.captureAutomatic(id, time)], [id]);
    const latest = versions();
    assert.equal(latest.length, 1);
    assert.notEqual(latest[0].id, first.id);
    assert.equal(hasLayout.get(first.id), undefined);
    assert.ok(hasLayout.get(latest[0].id));

    const text = tableText('Équipe Îlot' + 'A'.repeat(sceneBytes + 1));
    const nextSceneBytes = Buffer.byteLength(JSON.stringify([{ ...table, x: 19, text }]));
    assert.ok(nextSceneBytes <= budget && nextSceneBytes + metadataBytes > budget);
    apply(typeTable(generation, fields, fields, text));
    time += hour;
    assert.deepEqual(store.versions.captureAutomatic(id, time), []);
    assert.deepEqual(versions(), latest);
    assert.ok(hasLayout.get(latest[0].id));
    assert.deepEqual(sql.prepare('PRAGMA foreign_key_check').all(), []);
  });
}
