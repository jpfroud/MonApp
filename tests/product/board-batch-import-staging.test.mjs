import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCanevifServer } from '../../server/index.mjs';
import { createStore } from '../../server/store.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const host = '127.0.0.1';
const batchPath = '/api/boards/import-batch';
const boardPath = id => `/api/boards/${id}`;
const serverOptions = { staticDir: null, secureCookies: false, authRateLimit: false };
const note = (id, text = `Témoin ${id}`) => ({ id, type: 'sticky', x: -23.25, y: 150, w: 92, h: 57, text });
const scenes = [
  { name: 'Première scène réservée', objects: Array.from({ length: 258 }, (_, index) => note(`a-${index}`)) },
  { name: 'Seconde scène réservée', objects: [note('b-1')] },
];

function actorRequest(app, actor, path, method = 'GET', body) {
  return request(app.url, path, { cookie: actor.cookie, method, body,
    headers: { Origin: app.url, 'X-Canevif-Account': actor.id } });
}

function result(response, status, code) {
  assert.equal(response.status, status, response.data?.code);
  if (code) assert.equal(response.data.code, code);
  return response.data;
}

function inspect(file, query) {
  const db = new DatabaseSync(file, { readOnly: true });
  try { return query(db); } finally { db.close(); }
}

function stagedBoards(file, requestId) {
  return inspect(file, db => db.prepare(`SELECT s.board_id AS id, s.object_count AS total, s.written, b.archived,
    (SELECT count(*) FROM board_objects o WHERE o.board_id = s.board_id) AS objectRows,
    (SELECT count(*) FROM board_members m WHERE m.board_id = s.board_id) AS members,
    (SELECT count(*) FROM library_search_documents d WHERE d.board_id = s.board_id AND d.kind = 'board') AS docs
    FROM board_batch_import_stage_boards s JOIN board_batch_import_stages h ON h.id = s.stage_id
    JOIN boards b ON b.id = s.board_id WHERE h.request_id = ? ORDER BY s.ordinal`).all(requestId));
}

async function fixture(t, batchImportStageOptions) {
  const db = await temporaryDatabase();
  let app;
  async function close() {
    const current = app;
    app = null;
    if (current) await current.close();
  }
  t.after(async () => {
    try { await close(); } finally { await db.close(); }
  });
  app = await startServer(db.path, { ...serverOptions, batchImportStageOptions });
  const actor = await account(app.url, 'Responsable synthétique');
  return {
    get url() { return app.url; },
    actor,
    file: db.path,
    close,
    async restart() {
      await close();
      app = await startServer(db.path, serverOptions);
    },
    call: (path, method, body) => actorRequest(app, actor, path, method, body),
  };
}

async function createSpace(app, admin, name) {
  const { organization } = result(await actorRequest(app, admin, '/api/organizations', 'POST', { name }), 201);
  const path = `/api/organizations/${organization.id}`;
  const { space } = result(await actorRequest(app, admin, `${path}/spaces`, 'POST', { name: 'Espace privé' }), 201);
  return { organization, space, path };
}

async function grantSpaceRole(app, admin, member, { path, space }, role) {
  const { token } = result(await actorRequest(app, admin, `${path}/invites`, 'POST'), 201);
  result(await actorRequest(app, member, '/api/organization-invites/redeem', 'POST', { token }), 200);
  result(await actorRequest(app, admin, `/api/spaces/${space.id}/members/${member.id}`, 'PUT', { role }), 200);
}

async function resumeOrAbort(signal, gate) {
  signal.throwIfAborted();
  const aborted = Promise.withResolvers();
  const onAbort = () => aborted.reject(signal.reason);
  signal.addEventListener('abort', onAbort, { once: true });
  try { await Promise.race(gate ? [gate, aborted.promise] : [aborted.promise]); }
  finally { signal.removeEventListener('abort', onAbort); }
}

async function runCrashChild(dbPath) {
  const app = createCanevifServer({ ...serverOptions, dbPath, batchImportStageOptions: {
    async afterChunk({ boardId, written, total, signal }) {
      process.send({ type: 'chunk', boardId, written, total });
      await resumeOrAbort(signal);
    },
  } });
  app.server.listen(0, host);
  await once(app.server, 'listening');
  process.send({ type: 'listening', port: app.server.address().port });
}

function crashChild(file) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !/^(CANEVIF_|NODE_(?:OPTIONS|PATH|USE_ENV_PROXY)$|HTTPS?_PROXY$|ALL_PROXY$)/iu.test(key)));
  const child = fork(import.meta.filename, ['--staged-import-child', file], {
    env, execArgv: [], stdio: ['ignore', 'ignore', 'ignore', 'ipc'], windowsHide: true,
  });
  const exited = new Promise(resolve => {
    child.once('exit', (code, signal) => resolve({ code, signal }));
    child.once('error', error => resolve({ code: error.code }));
  });
  async function kill() {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    return exited;
  }
  async function wait(type) {
    const signal = AbortSignal.timeout(12_000);
    const [message] = await Promise.race([
      once(child, 'message', { signal }),
      exited.then(({ code, signal }) => assert.fail(`Le serveur s'est arrêté avant ${type} (${code ?? signal})`)),
    ]);
    assert.equal(message.type, type, message.code);
    return message;
  }
  return { kill, wait };
}

async function verifyInvisible(app, owner, reader, reservedIds, activeId, archivedId, marker) {
  const call = (actor, path, method, body) => actorRequest(app, actor, path, method, body);
  assert.deepEqual(result(await call(owner, '/api/boards'), 200).boards.map(({ id }) => id), [activeId]);
  assert.deepEqual(result(await call(reader, '/api/boards'), 200).boards, []);
  assert.deepEqual(result(await call(owner, '/api/boards/archived'), 200).boards.map(({ id }) => id), [archivedId]);
  for (const actor of [owner, reader]) {
    assert.deepEqual(result(await call(actor, '/api/search', 'POST', { query: marker }), 200).results, []);
    for (const id of reservedIds) result(await call(actor, boardPath(id)), 404, 'board_not_found');
  }
  for (const id of reservedIds) result(await call(owner, `${boardPath(id)}/restore`, 'POST', {}), 404, 'board_not_found');
  const live = connectBoard(app.url, reservedIds[0], owner.cookie);
  try { await assert.rejects(live.open, /Unexpected server response: 404/u); }
  finally { await live.close(); }
}

async function crashRecovery(t) {
  const database = await temporaryDatabase();
  let app;
  let child;
  t.after(async () => {
    try {
      await child?.kill();
      await app?.close?.();
    } finally { await database.close(); }
  });
  child = crashChild(database.path);
  const { port } = await child.wait('listening');
  app = { url: `http://${host}:${port}` };
  const [admin, owner, reader] = await Promise.all([
    account(app.url, 'Responsable de l’espace'), account(app.url, 'Importateur'), account(app.url, 'Lecteur'),
  ]);
  const placement = await createSpace(app, admin, 'Organisation de reprise');
  await grantSpaceRole(app, admin, owner, placement, 'editor');
  await grantSpaceRole(app, admin, reader, placement, 'viewer');
  const call = (actor, path, method, body) => actorRequest(app, actor, path, method, body);
  const { board: active } = result(await call(owner, '/api/boards', 'POST', { name: 'Tableau témoin actif' }), 201);
  const { board: archived } = result(await call(owner, '/api/boards', 'POST', { name: 'Corbeille témoin' }), 201);
  result(await call(owner, `${boardPath(archived.id)}/archive`, 'POST'), 200);
  const marker = 'lazulitemesure';
  const inputs = [{ name: 'Tableau à reprendre', objects: Array.from({ length: 340 }, (_, index) =>
    note(`reserved-${index}`, `Trace ${marker} rang ${index + 1}`)) }, scenes[1]];
  const body = { spaceId: placement.space.id, importId: randomUUID(), boards: inputs };
  const submit = () => call(owner, batchPath, 'POST', body);
  const pending = submit().then(response => ({ response }), error => ({ error }));
  const first = await Promise.race([child.wait('chunk'), pending.then(({ response, error }) =>
    assert.fail(`L’import s’est arrêté avant la première tranche (${response?.status ?? error?.name})`))]);
  const partial = stagedBoards(database.path, body.importId);
  assert.deepEqual(partial.map(row => [row.total, row.written, row.archived, row.objectRows, row.members, row.docs]),
    [[340, 256, 2, 256, 0, 0], [1, 0, 2, 0, 0, 0]]);
  const ids = partial.map(row => row.id);
  assert.equal(first.boardId, ids[0]);
  assert.equal(first.written, 256);
  await verifyInvisible(app, owner, reader, ids, active.id, archived.id, marker);
  assert.equal((await child.kill()).signal, 'SIGKILL');
  assert.equal((await pending).error?.name, 'TypeError');
  assert.deepEqual(stagedBoards(database.path, body.importId), partial);

  app = await startServer(database.path, serverOptions);
  await verifyInvisible(app, owner, reader, ids, active.id, archived.id, marker);
  const otherBody = { importId: randomUUID(), boards: scenes };
  result(await call(owner, batchPath, 'POST', otherBody), 503, 'board_import_staging_busy');
  result(await call(owner, batchPath, 'POST', { ...body, boards: scenes }), 409, 'board_import_request_changed');
  result(await call(admin, batchPath, 'POST', otherBody), 201);
  const receipt = result(await submit(), 201);
  assert.deepEqual(receipt.boards.map(({ id, name }) => [id, name]), ids.map((id, index) => [id, inputs[index].name]));
  assert.deepEqual(result(await submit(), 201), receipt);
  assert.deepEqual(stagedBoards(database.path, body.importId), []);
  const readerBoards = result(await call(reader, '/api/boards'), 200).boards;
  assert.deepEqual(readerBoards.map(({ id }) => id).sort(), ids.toSorted());
  for (const [index, id] of ids.entries()) {
    const scene = result(await call(reader, boardPath(id)), 200);
    assert.equal(scene.board.role, 'viewer');
    assert.equal(scene.revision, 0);
    assert.deepEqual(scene.objects, inputs[index].objects);
  }
  const found = result(await call(reader, '/api/search', 'POST', { query: marker }), 200).results;
  assert.ok(found.some(entry => entry.boardId === ids[0] && entry.kind === 'object'));
  const live = connectBoard(app.url, ids[0], reader.cookie);
  try {
    await live.open;
    const snapshot = await live.next(message => message.type === 'snapshot');
    assert.equal(snapshot.board.role, 'viewer');
    assert.equal(snapshot.revision, 0);
    assert.deepEqual(snapshot.objects, inputs[0].objects);
  } finally { await live.close(); }
  inspect(database.path, db => {
    const receipts = db.prepare('SELECT board_ids FROM board_batch_import_requests WHERE user_id = ? AND request_id = ?')
      .all(owner.id, body.importId);
    assert.deepEqual(receipts.map(row => JSON.parse(row.board_ids)), [ids]);
    const audits = db.prepare("SELECT board_id FROM organization_audit WHERE space_id = ? AND type = 'board.created'")
      .all(placement.space.id);
    assert.deepEqual(audits.map(row => row.board_id).sort(), ids.toSorted());
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  });
  await app.close();
  app = await startServer(database.path, serverOptions);
  assert.deepEqual(result(await submit(), 201), receipt);
}

async function rollbackOnQuota(t) {
  const f = await fixture(t);
  const { organization, space } = await createSpace(f, f.actor, 'Organisation de quota');
  const store = createStore(f.file);
  let lastId;
  try {
    for (let index = 0; index < 99; index++) lastId = store.createBoard(f.actor.id, `Occupant ${index}`, space.id).id;
  } finally { store.close(); }
  const auditCount = () => inspect(f.file, db => db.prepare('SELECT count(*) AS total FROM organization_audit WHERE organization_id = ?')
    .get(organization.id).total);
  const before = auditCount();
  const body = { importId: randomUUID(), spaceId: space.id, boards: scenes };
  result(await f.call(batchPath, 'POST', body), 409, 'organization_limit');
  assert.equal(auditCount(), before);
  assert.equal(result(await f.call('/api/boards'), 200).boards.length, 99);
  const reserved = stagedBoards(f.file, body.importId);
  assert.deepEqual(reserved.map(row => [row.written, row.archived, row.members, row.docs]), [[258, 2, 0, 0], [1, 2, 0, 0]]);
  result(await f.call(boardPath(reserved[0].id)), 404, 'board_not_found');
  result(await f.call(`${boardPath(lastId)}/archive`, 'POST'), 200);
  const imported = result(await f.call(batchPath, 'POST', body), 201);
  assert.deepEqual(imported.boards.map(board => board.id), reserved.map(board => board.id));
  for (const [index, board] of imported.boards.entries()) {
    const state = result(await f.call(boardPath(board.id)), 200);
    assert.equal(state.revision, 0);
    assert.deepEqual(state.objects, scenes[index].objects);
  }
  assert.equal(auditCount(), before + 3);
  assert.deepEqual(stagedBoards(f.file, body.importId), []);
  assert.deepEqual(inspect(f.file, db => db.prepare('PRAGMA foreign_key_check').all()), []);
}

async function pruneAbandoned(t) {
  let now = Date.now();
  const hold = Promise.withResolvers();
  const f = await fixture(t, { now: () => now, afterChunk({ boardId, signal }) {
    hold.resolve(boardId);
    return resumeOrAbort(signal);
  } });
  const { board } = result(await f.call('/api/boards', 'POST', { name: 'Tableau préexistant' }), 201);
  const body = { importId: randomUUID(), boards: scenes };
  const cancelled = new AbortController();
  const response = fetch(`${f.url}${batchPath}`, { method: 'POST', signal: cancelled.signal,
    headers: { Origin: f.url, 'X-Canevif-Account': f.actor.id, Cookie: f.actor.cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify(body) });
  const aborted = assert.rejects(response, { name: 'AbortError' });
  const first = await hold.promise;
  cancelled.abort();
  await aborted;
  await f.close();
  assert.equal(stagedBoards(f.file, body.importId)[0].id, first);
  now += 31 * 60 * 1000;
  const store = createStore(f.file, undefined, undefined, undefined, { batchImportStageOptions: { now: () => now } });
  try {
    let steps = 0;
    while (store.pruneExpiredBoardBatchImports()) assert.ok(++steps <= 5);
    assert.ok(steps >= 2);
  } finally { store.close(); }
  inspect(f.file, db => {
    assert.deepEqual(db.prepare('SELECT id, archived FROM boards').all().map(row => [row.id, row.archived]), [[board.id, 0]]);
    for (const table of ['board_objects', 'board_batch_import_stages', 'board_batch_import_requests']) {
      assert.equal(db.prepare(`SELECT count(*) AS total FROM ${table}`).get().total, 0, table);
    }
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  });
}

async function recheckRole(t) {
  const started = Promise.withResolvers();
  const resume = Promise.withResolvers();
  let paused = false;
  const f = await fixture(t, { afterChunk({ signal }) {
    if (paused) return;
    paused = true;
    started.resolve();
    return resumeOrAbort(signal, resume.promise);
  } });
  const editor = await account(f.url, 'Rôle révocable');
  const placement = await createSpace(f, f.actor, 'Organisation de révocation');
  await grantSpaceRole(f, f.actor, editor, placement, 'editor');
  const memberPath = `/api/spaces/${placement.space.id}/members/${editor.id}`;
  const body = { importId: randomUUID(), spaceId: placement.space.id, boards: scenes };
  const submit = () => actorRequest(f, editor, batchPath, 'POST', body);
  const pending = submit();
  await started.promise;
  const before = stagedBoards(f.file, body.importId);
  assert.deepEqual(before.map(row => row.written), [256, 0]);
  result(await f.call(memberPath, 'PUT', { role: 'viewer' }), 200);
  resume.resolve();
  result(await pending, 403, 'forbidden');
  assert.deepEqual(stagedBoards(f.file, body.importId), before);
  assert.deepEqual(result(await actorRequest(f, editor, '/api/boards'), 200).boards, []);
  result(await f.call(memberPath, 'PUT', { role: 'editor' }), 200);
  assert.deepEqual(result(await submit(), 201).boards.map(board => board.id), before.map(board => board.id));
}

async function stageByEncodedBytes(t) {
  const firstChunk = Promise.withResolvers();
  const resume = Promise.withResolvers();
  let paused = false;
  const f = await fixture(t, { afterChunk({ boardId, written, total, signal }) {
    if (paused) return;
    paused = true;
    firstChunk.resolve({ boardId, written, total });
    return resumeOrAbort(signal, resume.promise);
  } });
  const title = 'Import volumineux';
  const objects = Array.from({ length: 34 }, (_, index) => note(`volume-${index}`, `Bloc ${index} · ${'texte '.repeat(1150)}${'é'.repeat(1000)}`));
  const body = { importId: randomUUID(), boards: [{ name: title, objects }] };
  assert.ok(Buffer.byteLength(JSON.stringify(objects)) > 256 * 1024);
  const postRaw = async raw => {
    const response = await fetch(`${f.url}${batchPath}`, { method: 'POST', body: raw, headers: {
      Origin: f.url, 'X-Canevif-Account': f.actor.id, Cookie: f.actor.cookie, 'Content-Type': 'application/json',
    } });
    return { status: response.status, data: await response.json() };
  };
  const pending = f.call(batchPath, 'POST', body);
  const { boardId, written, total } = await Promise.race([firstChunk.promise, pending.then(response =>
    assert.fail(`L’import volumineux n’a pas fourni de tranche (HTTP ${response.status}, ${response.data?.code ?? 'sans code'})`))]);
  assert.equal(total, objects.length);
  assert.ok(written > 0 && written < total);
  const bytes = inspect(f.file, db => db.prepare('SELECT SUM(length(CAST(payload AS BLOB))) AS bytes FROM board_objects WHERE board_id = ?')
    .get(boardId).bytes);
  assert.ok(bytes > 0 && bytes <= 256 * 1024);

  const small = { importId: randomUUID(), boards: [{ name: 'Petit import', objects: [note('small')] }] };
  result(await postRaw(`${' '.repeat(256 * 1024)}${JSON.stringify(small)}`), 201);
  const equivalent = JSON.stringify({ boards: [{ objects, name: ` ${title} ` }], importId: body.importId }, null, 2);
  result(await postRaw(equivalent), 503, 'board_import_staging_busy');
  resume.resolve();
  const receipt = result(await pending, 201);
  assert.equal(receipt.boards[0].id, boardId);
  assert.deepEqual(result(await postRaw(equivalent), 201), receipt);
  await f.restart();
  assert.deepEqual(result(await postRaw(equivalent), 201), receipt);
  assert.deepEqual(result(await f.call(boardPath(boardId)), 200).objects, objects);
}

async function abandonImport(t) {
  const firstChunk = Promise.withResolvers();
  const resume = Promise.withResolvers();
  const abandonedDraft = { importId: randomUUID(), boards: scenes };
  let paused = false;
  const f = await fixture(t, { afterChunk({ signal }) {
    if (paused) return;
    paused = true;
    firstChunk.resolve();
    return resumeOrAbort(signal, resume.promise);
  } });
  const otherAccount = await account(f.url, 'Autre compte');
  const pending = f.call(batchPath, 'POST', abandonedDraft);
  await firstChunk.promise;
  const reserved = stagedBoards(f.file, abandonedDraft.importId).map(row => row.id);
  assert.equal(reserved.length, 2);

  const reference = { importId: abandonedDraft.importId };
  assert.deepEqual(result(await actorRequest(f, otherAccount, batchPath, 'DELETE', reference), 200), { abandoned: false });
  const mismatched = await request(f.url, batchPath, { cookie: otherAccount.cookie, method: 'DELETE', body: reference,
    headers: { Origin: f.url, 'X-Canevif-Account': f.actor.id } });
  result(mismatched, 403, 'board_import_account_changed');
  assert.deepEqual(result(await f.call(batchPath, 'DELETE', reference), 200), { abandoned: true });
  assert.deepEqual(result(await f.call(batchPath, 'DELETE', reference), 200), { abandoned: false });
  resume.resolve();
  result(await pending, 409, 'board_import_staging_expired');

  const replacement = { ...abandonedDraft, importId: randomUUID() };
  const receipt = result(await f.call(batchPath, 'POST', replacement), 201);
  assert.ok(receipt.boards.every(board => !reserved.includes(board.id)));
  assert.deepEqual(result(await f.call(batchPath, 'DELETE', { importId: replacement.importId }), 200), { abandoned: false });
  assert.deepEqual(result(await f.call(batchPath, 'POST', replacement), 201), receipt);
  for (const id of reserved) result(await f.call(boardPath(id)), 404, 'board_not_found');
}

if (process.argv[2] === '--staged-import-child') {
  try { await runCrashChild(process.argv[3]); }
  catch (error) {
    process.send({ type: 'startup-error', code: error.code ?? error.name });
    process.exitCode = 1;
    process.disconnect();
  }
} else {
  test('interrupted staged import stays hidden across restart and resumes once with the same IDs', { timeout: 40_000 }, crashRecovery);
  test('staged publication rechecks quota and rolls back all visible metadata', { timeout: 20_000 }, rollbackOnQuota);
  test('expired import cleanup removes only the reserved boards and payloads', { timeout: 20_000 }, pruneAbandoned);
  test('a space downgrade stops a staged import before the next tranche', { timeout: 20_000 }, recheckRole);
  test('canonical UTF-8 bytes trigger staging and equivalent retries share one receipt', { timeout: 20_000 }, stageByEncodedBytes);
  test('abandoning an unpublished import releases that account and preserves published receipts', { timeout: 20_000 }, abandonImport);
}
