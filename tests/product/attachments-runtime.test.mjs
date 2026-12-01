import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { constants } from 'node:fs';
import { copyFile } from 'node:fs/promises';
import { request as streamRequest } from 'node:http';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { backupMonApp } from '../../scripts/backup.mjs';
import { createMonAppServer } from '../../server/index.mjs';
import { account, connectBoard, request, temporaryDatabase } from './support.mjs';

async function launch(dbPath) {
  const app = createMonAppServer({ dbPath, authRateLimit: false });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  return { ...app, url: `http://127.0.0.1:${app.server.address().port}` };
}

const attachHeaders = user => ({ Cookie: user.cookie, 'X-MonApp-Account': user.id });
const uploadHeaders = (user, scope, name, bytes) => ({
  ...attachHeaders(user), 'X-MonApp-Draft-Scope': scope, 'X-MonApp-File-Name': encodeURIComponent(name),
  'Content-Type': 'application/octet-stream', 'Content-Length': String(bytes.length),
});

async function fixture(t, roles) {
  const database = await temporaryDatabase();
  let app;
  t.after(async () => {
    try { await app?.close(); } finally { await database.close(); }
  });
  app = await launch(database.path);
  const users = Object.fromEntries(await Promise.all(['owner', ...roles].map(async role => [role, await account(app.url, role)])));
  const { owner } = users;
  const call = (user, path, method = 'GET', body) => request(app.url, path, { cookie: user.cookie, method, body });
  const created = await call(owner, '/api/boards', 'POST', { name: 'Fichiers de recette' });
  assert.equal(created.status, 201);
  const boardId = created.data.board.id;
  const board = `/api/boards/${boardId}`;
  const attachments = `${board}/attachments`;
  const share = (user, role) => call(owner, `${board}/share`, 'POST', { email: user.email, role });
  const revoke = user => call(owner, `${board}/share?email=${encodeURIComponent(user.email)}`, 'DELETE');
  const fetchFile = (user, path, options = {}) => fetch(`${app.url}${path}`, {
    ...options, headers: { ...(user ? attachHeaders(user) : {}), ...options.headers },
  });
  return {
    database, users, boardId, board, attachments, call, share, revoke, fetchFile,
    server: () => app,
    async restoreFromBackup() {
      const archivePath = join(dirname(database.path), 'attachments-backup.sqlite');
      const restoredPath = join(dirname(database.path), 'attachments-restored.sqlite');
      await backupMonApp(database.path, archivePath);
      await app.close();
      await copyFile(archivePath, restoredPath, constants.COPYFILE_EXCL);
      app = await launch(restoredPath);
    },
  };
}

async function expectJson(response, status, code) {
  assert.equal(response.status, status);
  const result = await response.json();
  if (code) assert.equal(result.code, code);
  return result;
}

test('real HTTP attachments preserve ACL, versions and bytes through copy, archive and SQLite backup', { timeout: 25_000 }, async t => {
  const f = await fixture(t, ['editor', 'reader', 'outsider']);
  const { owner, editor, reader, outsider } = f.users;
  assert.equal((await f.share(editor, 'editor')).status, 200);
  assert.equal((await f.share(reader, 'viewer')).status, 200);
  const writerSnapshot = (await f.call(editor, f.board)).data;
  const scope = writerSnapshot.draftScope;
  assert.ok(scope);
  assert.equal('attachments' in writerSnapshot, false);
  const live = connectBoard(f.server().url, f.boardId, reader.cookie);
  t.after(() => live.close());
  await live.open;
  await live.next(({ type }) => type === 'snapshot');

  const id = randomUUID();
  const path = `${f.attachments}/${id}`;
  const name = 'Résumé d’été (version).txt';
  const bytes = Buffer.from('Trois lignes\r\nÀ conserver\nAprès restauration.');
  const upload = user => f.fetchFile(user, path, { method: 'PUT', headers: uploadHeaders(user, scope, name, bytes), body: bytes });
  const hinted = live.next(({ type }) => type === 'attachments-changed');
  const created = await expectJson(await upload(editor), 201);
  assert.deepEqual(await hinted, { type: 'attachments-changed' });
  assert.equal(created.changed, true);
  assert.equal(created.file.id, id);
  assert.equal(created.file.name, name);
  assert.deepEqual(await expectJson(await upload(editor), 200), { file: created.file, changed: false });
  await expectJson(await upload(reader), 403, 'forbidden');
  await expectJson(await f.fetchFile(null, path, { headers: { 'X-MonApp-Account': reader.id } }), 401, 'unauthorized');
  await expectJson(await f.fetchFile(reader, path, { headers: { 'X-MonApp-Account': owner.id } }), 403, 'attachment_account_changed');
  await expectJson(await f.fetchFile(outsider, path), 404, 'board_not_found');
  assert.deepEqual((await expectJson(await f.fetchFile(reader, f.attachments), 200)).files, [created.file]);

  const checkHeaders = response => {
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Content-Type'), 'application/octet-stream');
    assert.equal(response.headers.get('Content-Length'), String(bytes.length));
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff');
    assert.equal(response.headers.get('Cross-Origin-Resource-Policy'), 'same-origin');
    assert.match(response.headers.get('Content-Security-Policy'), /\bsandbox\b/u);
    const disposition = response.headers.get('Content-Disposition');
    assert.match(disposition, /^attachment; filename="Resume d_ete _version_\.txt"; filename\*=UTF-8''[^;]+$/u);
    assert.equal(decodeURIComponent(disposition.split("UTF-8''")[1]), name);
  };
  const download = await f.fetchFile(reader, path);
  checkHeaders(download);
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), bytes);
  const head = await f.fetchFile(reader, path, { method: 'HEAD' });
  checkHeaders(head);
  assert.equal((await head.arrayBuffer()).byteLength, 0);

  const mutate = (method, version) => f.fetchFile(editor, path, {
    method,
    headers: { 'If-Match': `"${version}"`, 'X-MonApp-Draft-Scope': scope, ...(method === 'PATCH' ? { 'Content-Type': 'application/json' } : {}) },
    ...(method === 'PATCH' ? { body: JSON.stringify({ action: 'restore' }) } : {}),
  });
  await expectJson(await mutate('DELETE', 2), 409, 'attachment_changed');
  const removed = await expectJson(await mutate('DELETE', 1), 200);
  assert.equal(removed.file.version, 2);
  await expectJson(await f.fetchFile(reader, path), 404, 'attachment_not_found');
  assert.deepEqual((await expectJson(await f.fetchFile(reader, f.attachments), 200)).deleted, []);
  assert.deepEqual((await expectJson(await f.fetchFile(editor, f.attachments), 200)).deleted, [removed.file]);
  await expectJson(await mutate('PATCH', 1), 409, 'attachment_changed');
  const restored = await expectJson(await mutate('PATCH', 2), 200);
  assert.equal(restored.file.version, 3);
  assert.deepEqual(await expectJson(await mutate('PATCH', 2), 200), { file: restored.file, changed: false });
  await expectJson(await mutate('DELETE', 1), 409, 'attachment_changed');

  const db = new DatabaseSync(f.database.path);
  try {
    const before = await f.call(owner, '/api/boards');
    db.exec(`CREATE TRIGGER test_fail_attachment_copy BEFORE INSERT ON board_attachments
      BEGIN SELECT RAISE(ABORT, 'synthetic copy failure'); END;`);
    assert.equal((await f.call(owner, `${f.board}/duplicate`, 'POST', { name: 'Copie annulée' })).status, 500);
    assert.deepEqual(await f.call(owner, '/api/boards'), before);
    db.exec('DROP TRIGGER test_fail_attachment_copy');
  } finally { db.close(); }
  const duplicated = await f.call(owner, `${f.board}/duplicate`, 'POST', { name: 'Copie de recette' });
  assert.equal(duplicated.status, 201);
  const copyFolder = `/api/boards/${duplicated.data.board.id}/attachments`;
  const { files: [copy] } = await expectJson(await f.fetchFile(owner, copyFolder), 200);
  assert.notEqual(copy.id, id);
  assert.equal(copy.name, name);
  const copyPath = `${copyFolder}/${copy.id}`;
  await expectJson(await f.fetchFile(owner, `${copyFolder}/${id}`), 404, 'attachment_not_found');
  await expectJson(await f.fetchFile(reader, copyPath), 404, 'board_not_found');

  await live.close();
  assert.equal((await f.call(owner, f.board, 'DELETE')).status, 200);
  await expectJson(await f.fetchFile(owner, path), 404, 'board_not_found');
  assert.deepEqual(Buffer.from(await (await f.fetchFile(owner, copyPath)).arrayBuffer()), bytes);
  assert.equal((await f.call(owner, `${f.board}/restore`, 'POST')).status, 200);
  await expectJson(await f.fetchFile(editor, path), 404, 'board_not_found');
  const recovered = await f.fetchFile(owner, path);
  checkHeaders(recovered);
  assert.deepEqual(Buffer.from(await recovered.arrayBuffer()), bytes);

  await f.restoreFromBackup();
  for (const storedPath of [path, copyPath]) {
    const response = await f.fetchFile(owner, storedPath);
    checkHeaders(response);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
  }
  assert.deepEqual((await expectJson(await f.fetchFile(owner, f.attachments), 200)).files, [restored.file]);
});

function observePartialUpload(server, path, onChunk) {
  function observe(request) {
    if (request.method !== 'PUT' || request.url !== path) return;
    server.off('request', observe);
    const iterator = request.iterator.bind(request);
    request.iterator = async function* (options) {
      for await (const chunk of iterator(options)) {
        onChunk(chunk.byteLength);
        yield chunk;
      }
    };
  }
  server.prependListener('request', observe);
  return () => server.off('request', observe);
}

test('a real partial upload cannot commit after its admitted write permission is revoked or replaced', { timeout: 20_000 }, async t => {
  const f = await fixture(t, ['editor']);
  const { owner, editor } = f.users;
  for (const regrant of [false, true]) {
    assert.equal((await f.share(editor, 'editor')).status, 200);
    const scope = (await f.call(editor, f.board)).data.draftScope;
    assert.ok(scope);
    const bytes = Buffer.from('Première partie du fichier. Dernière partie.');
    const path = `${f.attachments}/${randomUUID()}`;
    const consumed = Promise.withResolvers();
    const finished = Promise.withResolvers();
    const app = f.server();
    const dispose = observePartialUpload(app.server, path, consumed.resolve);
    const pending = streamRequest(new URL(path, app.url), {
      agent: false, method: 'PUT', headers: uploadHeaders(editor, scope, 'Course.txt', bytes),
    }, response => {
      response.setEncoding('utf8');
      let body = '';
      response.on('data', chunk => { body += chunk; });
      response.on('error', finished.reject);
      response.on('end', () => {
        try { finished.resolve({ status: response.statusCode, body: JSON.parse(body) }); }
        catch (error) { finished.reject(error); }
      });
    });
    pending.on('error', finished.reject);
    pending.setTimeout(5_000, () => pending.destroy(new Error('Partial upload timed out')));
    try {
      const first = 5;
      pending.write(bytes.subarray(0, first));
      const read = await Promise.race([consumed.promise, finished.promise.then(() => { throw new Error('Upload answered before body preflight'); })]);
      assert.ok(read > 0 && read <= first);
      assert.equal((await f.revoke(editor)).status, 200);
      if (regrant) {
        assert.equal((await f.share(editor, 'editor')).status, 200);
        const freshScope = (await f.call(editor, f.board)).data.draftScope;
        assert.ok(freshScope && freshScope !== scope);
      }
      pending.end(bytes.subarray(first));
      const response = await finished.promise;
      assert.equal(response.status, regrant ? 403 : 404);
      assert.equal(response.body.code, regrant ? 'write_scope_changed' : 'board_not_found');
      assert.deepEqual((await expectJson(await f.fetchFile(owner, f.attachments), 200)).files, []);
      await expectJson(await f.fetchFile(owner, path), 404, 'attachment_not_found');
    } finally { dispose(); pending.destroy(); }
  }
  const db = new DatabaseSync(f.database.path, { readOnly: true });
  try {
    for (const table of ['board_attachment_blobs', 'board_attachments']) {
      assert.equal(db.prepare(`SELECT count(*) AS count FROM ${table}`).get().count, 0);
    }
  } finally { db.close(); }
});
