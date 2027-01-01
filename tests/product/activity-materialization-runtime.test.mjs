import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { parseTableText } from '../../server/table-text.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

async function fixture(t) {
  const database = await temporaryDatabase();
  const options = { secureCookies: false };
  let app;
  const connections = [];
  const close = async () => {
    await Promise.all(connections.splice(0).map(live => live.close()));
    await app?.close();
    app = undefined;
  };
  t.after(async () => {
    try { await close(); } finally { await database.close(); }
  });
  app = await startServer(database.path, options);
  const [owner, editor, reader] = await Promise.all([
    account(app.url, 'Propriétaire de recette'), account(app.url, 'Éditeur de recette'), account(app.url, 'Lecteur de recette'),
  ]);
  const created = await request(app.url, '/api/boards', { cookie: owner.cookie, method: 'POST', body: { name: 'Recette des activités' } });
  assert.equal(created.status, 201);
  const { id } = created.data.board;
  const path = `/api/boards/${id}`;
  async function grant(user, role) {
    const response = await request(app.url, `${path}/share`, { cookie: owner.cookie, method: 'POST', body: { email: user.email, role } });
    assert.equal(response.status, 200);
  }
  await grant(editor, 'editor');
  await grant(reader, 'viewer');

  async function snapshot(user = owner) {
    const response = await request(app.url, path, { cookie: user.cookie });
    assert.equal(response.status, 200);
    return response.data;
  }

  async function activity(user, body, { activityId, pin = user?.id } = {}) {
    const headers = new Headers({ 'X-Canevif-Language': 'fr' });
    if (user) headers.set('Cookie', user.cookie);
    if (pin) headers.set('X-Canevif-Account', pin);
    if (body) headers.set('Content-Type', 'application/json');
    const response = await fetch(`${app.url}${path}/activities${activityId ? `/${activityId}` : ''}`, {
      method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(5000),
    });
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    return { status: response.status, data: await response.json() };
  }

  async function openObserver(user) {
    const live = connectBoard(app.url, id, user.cookie);
    connections.push(live);
    const frames = [];
    live.socket.on('message', raw => {
      const frame = JSON.parse(raw.toString());
      if (frame.type === 'op' || frame.type === 'ops') frames.push(frame);
    });
    await live.open;
    const initial = await live.next(frame => frame.type === 'snapshot');
    async function barrier() {
      const marker = Buffer.from(randomUUID());
      const reply = once(live.socket, 'pong', { signal: AbortSignal.timeout(4000) });
      live.socket.ping(marker);
      assert.deepEqual((await reply)[0], marker);
    }
    return { initial, frames, barrier };
  }

  return {
    id, owner, editor, reader, database, activity, grant, snapshot, openObserver,
    async restart() { await close(); app = await startServer(database.path, options); },
  };
}

function checkBatch(frame, receipt, userId, type) {
  assert.equal(frame.type, 'ops');
  assert.equal(frame.operations.length, receipt.objectIds.length);
  assert.equal(receipt.lastRevision, receipt.firstRevision + receipt.objectIds.length - 1);
  assert.deepEqual(frame.operations.map(commit => commit.op.object.id), receipt.objectIds);
  assert.deepEqual(frame.operations.map(commit => commit.revision),
    receipt.objectIds.map((_, index) => receipt.firstRevision + index));
  assert.ok(frame.operations.every(commit => commit.userId === userId && commit.op.kind === 'create' && commit.op.object.type === type));
  return frame.operations.map(commit => commit.op.object);
}

test('closed activity insertion requires current editor access and commits complete grid and notes once', { timeout: 20_000 }, async t => {
  const f = await fixture(t);
  const { owner, editor, reader, activity } = f;
  const id = randomUUID();
  const prompt = 'Quelle planète choisir ?';
  const options = ['Mars', 'Vénus', 'Saturne'];
  const write = (user, body, pin) => activity(user, body, { activityId: id, pin });
  const scope = randomUUID().replaceAll('-', '');
  const legacy = new DatabaseSync(f.database.path);
  try {
    // Older database migrations generated editable scopes as 32 hexadecimal characters.
    assert.equal(legacy.prepare('UPDATE board_draft_scopes SET draft_scope = ? WHERE board_id = ? AND user_id = ?')
      .run(scope, f.id, editor.id).changes, 1);
  } finally { legacy.close(); }
  assert.equal((await f.snapshot(editor)).draftScope, scope);
  const notes = { format: 'notes', requestId: randomUUID(), draftScope: scope, x: 20, y: 30 };
  assert.equal((await activity(editor, { action: 'start', id, kind: 'quiz', prompt, settings: { options, correctOption: 2 } })).status, 200);
  const visible = (await activity(reader)).data.activity;
  assert.deepEqual(visible.settings, { options });
  assert.equal(visible.results, null);
  assert.equal(visible.myResponse, null);
  assert.deepEqual(await write(editor, notes, null).then(({ status, data }) => [status, data.code]), [403, 'activity_account_changed']);
  assert.deepEqual(await write(editor, notes, owner.id).then(({ status, data }) => [status, data.code]), [403, 'activity_account_changed']);
  assert.deepEqual(await write(reader, notes).then(({ status, data }) => [status, data.code]), [403, 'forbidden']);
  const early = await write(editor, notes);
  assert.equal(early.status, 409);
  assert.equal(early.data.code, 'activity_open');
  assert.deepEqual(Object.keys(early.data).sort(), ['code', 'message']);
  assert.ok(!JSON.stringify(early.data).includes('correctOption'));
  assert.equal((await f.snapshot()).revision, 0);
  assert.equal((await activity(reader, { action: 'answer', id, value: 2, expectedResponseVersion: 0 })).status, 200);
  assert.equal((await activity(owner, { action: 'answer', id, value: 1, expectedResponseVersion: 0 })).status, 200);
  const closed = await activity(editor, { action: 'close', id });
  assert.equal(closed.status, 200);
  assert.deepEqual(closed.data.activity.results, {
    responseCount: 2, entries: [{ label: 'Mars', count: 1 }, { label: 'Vénus', count: 1 }, { label: 'Saturne', count: 0 }],
    correctOption: 2, correctCount: 1,
  });

  const watcher = await f.openObserver(reader);
  assert.equal(watcher.initial.revision, 0);
  const sql = new DatabaseSync(f.database.path);
  try {
    sql.exec(`CREATE TRIGGER test_fail_activity_insertion BEFORE INSERT ON board_operations
      WHEN NEW.revision = 2 BEGIN SELECT RAISE(ABORT, 'Activity insertion failpoint'); END;`);
    assert.equal((await write(editor, notes)).status, 500);
    await watcher.barrier();
    assert.deepEqual(watcher.frames, []);
    const unchanged = await f.snapshot(reader);
    assert.equal(unchanged.revision, 0);
    assert.deepEqual(unchanged.objects, []);
    assert.equal(sql.prepare('SELECT count(*) AS count FROM board_objects WHERE board_id = ?').get(f.id).count, 0);
    assert.equal(sql.prepare('SELECT count(*) AS count FROM board_operations WHERE board_id = ?').get(f.id).count, 0);
    sql.exec(`DROP TRIGGER test_fail_activity_insertion;
      CREATE TRIGGER test_fail_activity_receipt BEFORE INSERT ON board_activity_materializations
      BEGIN SELECT RAISE(ABORT, 'Activity receipt failpoint'); END;`);
    assert.equal((await write(editor, notes)).status, 500);
    await watcher.barrier();
    assert.deepEqual(watcher.frames, []);
    assert.deepEqual(await f.snapshot(reader), unchanged);
    assert.equal(sql.prepare('SELECT count(*) AS count FROM board_activity_materializations WHERE board_id = ?').get(f.id).count, 0);
  } finally {
    sql.exec('DROP TRIGGER IF EXISTS test_fail_activity_insertion; DROP TRIGGER IF EXISTS test_fail_activity_receipt;');
    sql.close();
  }

  const notesOutcomes = await Promise.all([write(editor, notes), write(editor, notes)]);
  assert.deepEqual(notesOutcomes.map(reply => reply.status).sort(), [200, 201]);
  const noteReceipt = notesOutcomes[0].data;
  assert.deepEqual(notesOutcomes[1].data, noteReceipt);
  assert.deepEqual(Object.keys(noteReceipt).sort(), ['firstRevision', 'lastRevision', 'objectIds']);
  assert.equal(noteReceipt.firstRevision, 1);
  assert.equal(noteReceipt.lastRevision, 4);
  await watcher.barrier();
  assert.equal(watcher.frames.length, 1);
  const stickyObjects = checkBatch(watcher.frames[0], noteReceipt, editor.id, 'sticky');
  assert.deepEqual(stickyObjects.map(object => object.text), [
    `${prompt}\nRéponses · 2\nBonnes réponses · 1`,
    'Mars\nRéponses · 1', 'Vénus\nRéponses · 1\nBonne réponse', 'Saturne\nRéponses · 0',
  ]);

  const table = { ...notes, format: 'table', requestId: randomUUID(), x: 100_000_000, y: 500 };
  const grid = await write(editor, table);
  assert.equal(grid.status, 201);
  assert.equal(grid.data.firstRevision, 5);
  assert.equal(grid.data.lastRevision, 5);
  await watcher.barrier();
  assert.equal(watcher.frames.length, 2);
  const [tableObject] = checkBatch(watcher.frames[1], grid.data, editor.id, 'table');
  assert.equal(tableObject.x + tableObject.w, 100_000_000);
  assert.deepEqual(parseTableText(tableObject.text), [
    ['Question', prompt, ''], ['Réponses', '2', ''], ['Bonnes réponses', '1', ''],
    ['Choix', 'Réponses', 'Solution'],
    ['Mars', '1', ''], ['Vénus', '1', 'Bonne réponse'], ['Saturne', '0', ''],
  ]);
  const stable = await f.snapshot(reader);
  assert.equal(stable.revision, 5);
  assert.deepEqual(stable.objects, [...stickyObjects, tableObject]);
  for (const member of [owner, reader]) {
    for (const privateValue of [member.id, member.name, member.email]) assert.ok(!JSON.stringify(stable.objects).includes(privateValue));
  }

  await f.restart();
  const resumed = await f.openObserver(reader);
  assert.equal(resumed.initial.revision, 5);
  assert.deepEqual(await write(editor, notes), { status: 200, data: noteReceipt });
  assert.deepEqual(await write(editor, table), { status: 200, data: grid.data });
  for (const changed of [{ ...notes, x: notes.x + 1 }, { ...table, x: table.x - 1 }]) {
    const conflict = await write(editor, changed);
    assert.equal(conflict.status, 409);
    assert.equal(conflict.data.code, 'activity_export_request_changed');
  }
  await resumed.barrier();
  assert.deepEqual(resumed.frames, []);
  assert.deepEqual((await f.snapshot(reader)).objects, stable.objects);

  await f.grant(editor, 'viewer');
  const denied = await write(editor, notes);
  assert.equal(denied.status, 403);
  assert.equal(denied.data.code, 'forbidden');
  await f.grant(editor, 'editor');
  assert.notEqual((await f.snapshot(editor)).draftScope, scope);
  for (const staleRequest of [notes, { ...notes, requestId: randomUUID() }]) {
    const stale = await write(editor, staleRequest);
    assert.equal(stale.status, 403);
    assert.equal(stale.data.code, 'write_scope_changed');
  }
  assert.equal((await f.snapshot(reader)).revision, 5);
});
