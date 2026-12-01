import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { parse } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { account, connectBoard, temporaryDatabase } from './support.mjs';

const endpoint = '/api/boards/import-batch';
const candidate = new URL('../../server/', import.meta.url);
const marker = 'quartzdiagnostic';

function result(response, status, code) {
  assert.equal(response.status, status, response.data?.code);
  if (code) assert.equal(response.data.code, code);
  return response.data;
}

function read(dbPath, query) {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try { return query(db); }
  finally { db.close(); }
}

function heldExecutor(real) {
  let nextGate;
  return {
    ...real,
    async prepare(bytes, options) {
      const gate = nextGate;
      nextGate = undefined;
      const plan = await real.prepare(bytes, options);
      if (!gate) return plan;
      gate.ready.resolve(plan);
      await gate.release.promise;
      options?.signal?.throwIfAborted();
      return plan;
    },
    async meanwhile(submit, doWhileHeld) {
      assert.equal(nextGate, undefined);
      const gate = { ready: Promise.withResolvers(), release: Promise.withResolvers() };
      nextGate = gate;
      const pending = submit();
      try {
        const plan = await Promise.race([gate.ready.promise, pending.then(response =>
          assert.fail(`HTTP ${response.status} avant l’arrivée de la préparation`))]);
        await doWhileHeld(plan);
      } catch (error) {
        gate.release.resolve();
        await pending.catch(() => undefined);
        throw error;
      } finally {
        if (nextGate === gate) nextGate = undefined;
        gate.release.resolve();
      }
      return await pending;
    },
  };
}

const note = (id, text, x = 10) => ({ id, type: 'sticky', x, y: 20, w: 150, h: 100, text });

test('cooperative batch preparation rechecks destination and session before the atomic publish', { timeout: 20_000 }, async t => {
  assert.equal(parse(realpathSync(tmpdir())).root.toUpperCase(), 'C:\\');
  const { createMonAppServer } = await import(new URL('index.mjs', candidate));
  const { createBoardBatchImportExecutor } = await import(new URL('board-batch-import-executor.mjs', candidate));
  const database = await temporaryDatabase();
  const executor = heldExecutor(createBoardBatchImportExecutor());
  let app;
  const live = [];
  t.after(async () => {
    try {
      await Promise.all(live.map(client => client.close()));
    } finally {
      try {
        if (app) await app.close();
        else await executor.close();
      } finally { await database.close(); }
    }
  });
  app = createMonAppServer({ dbPath: database.path, batchImportExecutor: executor, staticDir: null, secureCookies: false, authRateLimit: false });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const url = `http://127.0.0.1:${app.server.address().port}`;

  const [admin, importer, editor] = await Promise.all([
    account(url, 'Lou Gère l’espace'), account(url, 'Ari Importe'), account(url, 'Noa Modifie ailleurs'),
  ]);
  async function call(actor, path, method = 'GET', body) {
    const response = await fetch(url + path, { method, signal: AbortSignal.timeout(6_000),
      headers: { Origin: url, Cookie: actor.cookie, 'X-MonApp-Account': actor.id,
        ...(body !== undefined && { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body) });
    assert.equal(response.headers.get('cache-control'), 'no-store');
    return { status: response.status, data: await response.json() };
  }
  const { organization } = result(await call(admin, '/api/organizations', 'POST', { name: 'Organisation de recette B5' }), 201);
  const orgPath = `/api/organizations/${organization.id}`;
  const { space } = result(await call(admin, `${orgPath}/spaces`, 'POST', { name: 'Destination des deux scènes' }), 201);
  const setRole = async (member, role) => result(await call(admin, `/api/spaces/${space.id}/members/${member.id}`, 'PUT', { role }), 200);
  for (const [member, role] of [[importer, 'editor'], [editor, 'viewer']]) {
    const { token } = result(await call(admin, `${orgPath}/invites`, 'POST'), 201);
    result(await call(member, '/api/organization-invites/redeem', 'POST', { token }), 200);
    await setRole(member, role);
  }

  const witness = note('witness-independent', 'Réponse sur un autre tableau');
  const { board: independent } = result(await call(admin, '/api/boards/import', 'POST', {
    name: 'Tableau témoin indépendant', objects: [witness],
  }), 201);
  const witnessPath = `/api/boards/${independent.id}`;
  result(await call(admin, witnessPath + '/share', 'POST', { email: editor.email, role: 'editor' }), 200);
  const writer = connectBoard(url, independent.id, editor.cookie);
  const observer = connectBoard(url, independent.id, admin.cookie);
  live.push(writer, observer);
  await Promise.all(live.map(client => client.open));
  const { draftScope } = await writer.next(event => event.type === 'snapshot');
  await observer.next(event => event.type === 'snapshot');
  assert.equal(typeof draftScope, 'string');
  async function moveWhileHeld(revision, x) {
    const op = { id: randomUUID(), kind: 'update', objectId: witness.id, patch: { x } };
    writer.send({ type: 'op', op, draftScope });
    const [committed, observed] = await Promise.all([
      writer.next(event => event.op?.id === op.id || event.opId === op.id),
      observer.next(event => event.op?.id === op.id),
    ]);
    assert.deepEqual(committed, { type: 'op', revision, userId: editor.id, op });
    assert.deepEqual(observed, committed);
    const scene = result(await call(admin, witnessPath), 200);
    assert.equal(scene.revision, revision);
    assert.deepEqual(scene.objects, [{ ...witness, x }]);
  }

  const inputs = ['Première scène du lot', 'Seconde scène du lot'].map((name, index) => ({
    name, objects: [note(`prepared-${index}`, `Balise ${marker} ${index + 1}`, 10 + index * 150)],
  }));
  const body = { spaceId: space.id, importId: randomUUID(), boards: inputs };
  const submit = input => call(importer, endpoint, 'POST', input);
  function durableCounts() {
    return read(database.path, db => {
      const counts = ['boards', 'board_objects', 'organization_boards', 'board_batch_import_requests',
        'library_search_documents', 'library_search_fts', 'library_search_object_generations'].map(table =>
        db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n);
      const { n: boardCreations } = db.prepare(`SELECT count(*) AS n FROM organization_audit
        WHERE space_id = ? AND type = 'board.created'`).get(space.id);
      return { counts, boardCreations };
    });
  }
  const search = async () => result(await call(editor, '/api/search', 'POST', { query: marker }), 200).results;
  function checkPlan(plan, requestId) {
    assert.equal(plan.requestId, requestId);
    assert.equal(plan.spaceId, space.id);
    assert.match(plan.digest, /^[a-f0-9]{64}$/iu);
    assert.deepEqual(plan.inputs, inputs);
  }
  const baseline = durableCounts();
  assert.deepEqual(await search(), []);
  const revoked = await executor.meanwhile(() => submit(body), async plan => {
    checkPlan(plan, body.importId);
    assert.deepEqual(durableCounts(), baseline);
    await moveWhileHeld(1, 47);
    await setRole(importer, 'viewer');
  });
  result(revoked, 403, 'forbidden');
  assert.deepEqual(durableCounts(), baseline);
  assert.deepEqual(await search(), []);

  await setRole(importer, 'editor');
  const accepted = result(await submit(body), 201);
  const afterPublish = durableCounts();
  assert.deepEqual(result(await submit(body), 201), accepted);
  result(await submit({ ...body, boards: inputs.toReversed() }), 409, 'board_import_request_changed');
  assert.deepEqual(durableCounts(), afterPublish);
  assert.deepEqual(accepted.boards.map(board => board.name), inputs.map(item => item.name));
  assert.equal(new Set(accepted.boards.map(board => board.id)).size, 2);
  for (const [index, board] of accepted.boards.entries()) {
    assert.equal(board.spaceId, space.id);
    const snapshot = result(await call(importer, `/api/boards/${board.id}`), 200);
    assert.equal(snapshot.revision, 0);
    assert.deepEqual(snapshot.objects, inputs[index].objects);
  }
  assert.equal(afterPublish.boardCreations, baseline.boardCreations + 2);
  assert.deepEqual((await search()).map(({ kind, boardId, sourceId }) => ({ kind, boardId, sourceId }))
    .sort((left, right) => left.sourceId.localeCompare(right.sourceId)), inputs.map((item, index) => ({
    kind: 'object', boardId: accepted.boards[index].id, sourceId: item.objects[0].id,
  })));
  read(database.path, db => {
    const receipts = db.prepare('SELECT board_ids FROM board_batch_import_requests WHERE user_id = ? AND request_id = ?')
      .all(importer.id, body.importId);
    assert.equal(receipts.length, 1);
    assert.deepEqual(JSON.parse(receipts[0].board_ids), accepted.boards.map(board => board.id));
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  });

  const logoutBody = { ...body, importId: randomUUID() };
  const disconnected = await executor.meanwhile(() => submit(logoutBody), async plan => {
    checkPlan(plan, logoutBody.importId);
    await moveWhileHeld(2, 87);
    result(await call(importer, '/api/auth/logout', 'POST'), 200);
  });
  result(disconnected, 401, 'unauthorized');
  assert.deepEqual(durableCounts(), afterPublish);
});
