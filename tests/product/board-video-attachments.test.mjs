import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

function webm(docType = 'webm') {
  const type = Buffer.from(docType, 'ascii');
  const header = Buffer.concat([
    Buffer.from('4286810142f7810142f2810442f38108', 'hex'),
    Buffer.from([0x42, 0x82, 0x80 | type.length]), type,
    Buffer.from('4287810442858102', 'hex'),
  ]);
  return Buffer.concat([
    Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x80 | header.length]), header,
    Buffer.from('1853806701ffffffffffffff1549a96680', 'hex'),
  ]);
}

function mp4(major = 'isom', compatible = ['isom', 'mp42']) {
  const box = Buffer.alloc(16 + compatible.length * 4);
  box.writeUInt32BE(box.length);
  box.write('ftyp', 4, 'ascii');
  box.write(major, 8, 'ascii');
  box.writeUInt32BE(0x200, 12);
  compatible.forEach((brand, index) => box.write(brand, 16 + index * 4, 'ascii'));
  return Buffer.concat([box, Buffer.from('000000086d6f6f76000000086d646174', 'hex')]);
}

test('WebM and MP4 attachments retain upload guards and exact download bytes after copy and restart', { timeout: 14_000 }, async t => {
  const database = await temporaryDatabase();
  let app;
  t.after(async () => { try { await app?.close(); } finally { await database.close(); } });
  const start = () => startServer(database.path, { staticDir: null, secureCookies: false });
  app = await start();
  const [owner, editor, reader, outsider] = await Promise.all([
    account(app.url, 'Propriétaire des vidéos'), account(app.url, 'Éditrice des vidéos'),
    account(app.url, 'Lecteur des vidéos'), account(app.url, 'Compte extérieur'),
  ]);
  const call = (path, actor = owner, method = 'GET', body) => request(app.url, path, { cookie: actor.cookie, method, body });
  const created = await call('/api/boards', owner, 'POST', { name: 'Pièces jointes vidéo' });
  assert.equal(created.status, 201);
  const board = `/api/boards/${created.data.board.id}`;
  const attachments = `${board}/attachments`;
  const share = (actor, role) => call(`${board}/share`, owner, 'POST', { email: actor.email, role });
  assert.equal((await share(editor, 'editor')).status, 200);
  assert.equal((await share(reader, 'viewer')).status, 200);

  const previous = (await call(board, editor)).data.draftScope;
  assert.equal((await share(editor, 'viewer')).status, 200);
  assert.equal((await share(editor, 'editor')).status, 200);
  const current = (await call(board, editor)).data.draftScope;
  assert.ok(previous && current && previous !== current);

  function file(path, actor, { method = 'GET', headers = {}, body } = {}) {
    return fetch(`${app.url}${path}`, {
      method, body, headers: { Cookie: actor.cookie, 'X-Canevif-Account': actor.id, ...headers }, signal: AbortSignal.timeout(5_000),
    });
  }
  function upload(id, name, body, { actor = editor, scope = current, type = 'application/octet-stream', pin = actor.id } = {}) {
    return file(`${attachments}/${id}`, actor, {
      method: 'PUT', body, headers: {
        'X-Canevif-Account': pin, 'X-Canevif-Draft-Scope': scope, 'X-Canevif-File-Name': encodeURIComponent(name),
        'Content-Type': type, 'Content-Length': String(body.length),
      },
    });
  }
  async function json(pending, status, reason) {
    const response = await pending;
    assert.equal(response.status, status);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    const result = await response.json();
    if (reason) assert.equal(result.code, reason);
    return result;
  }

  const first = { id: randomUUID(), name: 'Réunion en WebM.webm', mediaType: 'video/webm', bytes: webm() };
  const second = { id: randomUUID(), name: 'Décisions en MP4.mp4', mediaType: 'video/mp4', bytes: mp4() };
  const badFtypSize = Buffer.from(second.bytes);
  badFtypSize.writeUInt32BE(badFtypSize.length + 1);
  for (const [name, bytes] of [
    ['WebM renommé.mp4', first.bytes], ['MP4 renommé.webm', second.bytes],
    ['Autre conteneur.webm', webm('matroska')], ['En-tête tronqué.webm', first.bytes.subarray(0, 15)],
    ['Fausse signature.webm', Buffer.from('Not an EBML container')],
    ['Boîte trop longue.mp4', badFtypSize], ['Marque inconnue.mp4', mp4('zzzz', ['zzzz'])],
  ]) {
    await json(upload(randomUUID(), name, bytes), 415, 'unsupported_attachment_type');
  }
  await json(upload(first.id, first.name, first.bytes, { type: 'video/webm' }), 415, 'unsupported_attachment_type');
  await json(upload(first.id, first.name, first.bytes, { actor: reader }), 403, 'forbidden');
  await json(upload(first.id, first.name, first.bytes, { pin: owner.id }), 403, 'attachment_account_changed');
  await json(upload(first.id, first.name, first.bytes, { scope: previous }), 403, 'write_scope_changed');
  const empty = await json(file(attachments, reader), 200);
  assert.deepEqual(empty.files, []);
  assert.deepEqual(empty.quota, { files: 0, bytes: 0, maxFiles: 50, maxBytes: 40 * 1024 * 1024, maxFileBytes: 8 * 1024 * 1024 });

  const recordings = [first, second];
  for (const sample of recordings) {
    const { id, name, mediaType, bytes } = sample;
    const saved = await json(upload(id, name, bytes), 201);
    assert.equal(saved.changed, true);
    assert.deepEqual({ id: saved.file.id, name: saved.file.name, mediaType: saved.file.mediaType, byteLength: saved.file.byteLength },
      { id, name, mediaType, byteLength: bytes.length });
    assert.deepEqual(await json(upload(id, name, bytes), 200), { file: saved.file, changed: false });
  }
  const populated = await json(file(attachments, reader), 200);
  assert.equal(populated.quota.files, 2);
  assert.equal(populated.quota.bytes, first.bytes.length + second.bytes.length);

  async function download(path, actor, sample) {
    const response = await file(path, actor);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Content-Type'), 'application/octet-stream');
    assert.equal(response.headers.get('Content-Length'), String(sample.bytes.length));
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff');
    const disposition = response.headers.get('Content-Disposition');
    assert.match(disposition, /^attachment; filename="[^"]+"; filename\*=UTF-8''/u);
    assert.equal(decodeURIComponent(disposition.split("UTF-8''")[1]), sample.name);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), sample.bytes);
  }
  for (const sample of recordings) await download(`${attachments}/${sample.id}`, reader, sample);
  await json(file(`${attachments}/${first.id}`, outsider), 404, 'board_not_found');

  const duplicated = await call(`${board}/duplicate`, owner, 'POST', { name: 'Copie avec les vidéos' });
  assert.equal(duplicated.status, 201);
  const copied = `/api/boards/${duplicated.data.board.id}/attachments`;
  const { files } = await json(file(copied, owner), 200);
  assert.equal(files.length, recordings.length);
  const copies = recordings.map(sample => {
    const match = files.find(entry => entry.name === sample.name);
    assert.ok(match);
    assert.notEqual(match.id, sample.id);
    assert.equal(match.mediaType, sample.mediaType);
    return { sample, path: `${copied}/${match.id}` };
  });
  await json(file(copies[0].path, reader), 404, 'board_not_found');

  await app.close();
  app = undefined;
  app = await start();
  for (const { sample, path } of copies) {
    await download(`${attachments}/${sample.id}`, reader, sample);
    await download(path, owner, sample);
  }
  assert.deepEqual(await json(file(attachments, reader), 200), populated);
  assert.deepEqual((await json(file(copied, owner), 200)).files, files);
});
