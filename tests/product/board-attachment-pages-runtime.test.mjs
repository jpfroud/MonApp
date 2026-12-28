import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { request as streamRequest } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCanevifServer } from '../../server/index.mjs';
import { visioProgressiveColorScansFixture } from '../browser/fixtures/visio.mjs';
import { account, connectBoard, request, temporaryDatabase } from './support.mjs';

function pdfFixture() {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 2 /Kids [3 0 R 4 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 320 160] /Resources << >> >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 160 320] /Resources << >> >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = pdf.length;
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  return Buffer.from(`${pdf}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`, 'ascii');
}

function jpeg(w, h) {
  // Baseline grayscale, matching the independent cover fixtures. Each block is two zero bits.
  const section = (marker, values) => Buffer.from([0xff, marker, (values.length + 2) >> 8, (values.length + 2) & 255, ...values]);
  const codes = [1, ...Array(15).fill(0), 0];
  const bits = Math.ceil(w / 8) * Math.ceil(h / 8) * 2;
  const scan = Buffer.alloc(Math.ceil(bits / 8));
  if (bits % 8) scan[scan.length - 1] = (1 << (8 - bits % 8)) - 1;
  return `data:image/jpeg;base64,${Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    section(0xe0, [0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]),
    section(0xdb, [0, ...Array(64).fill(1)]),
    section(0xc0, [8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 0x11, 0]),
    section(0xc4, [0, ...codes, 0x10, ...codes]),
    section(0xda, [1, 1, 0, 0, 63, 0]), scan, Buffer.from([0xff, 0xd9]),
  ]).toString('base64')}`;
}

const pages = [{ number: 1, w: 720, h: 360, url: jpeg(320, 160) }, { number: 2, w: 360, h: 720, url: jpeg(160, 320) }];
const placement = () => ({ requestId: randomUUID(), x: -40, y: 125, pages });

function result(reply, status, code) {
  assert.equal(reply.status, status, reply.data?.code);
  if (code) assert.equal(reply.data.code, code);
  return reply.data;
}

async function fixture(t, names) {
  const db = await temporaryDatabase();
  const sockets = [];
  let app;
  async function start() {
    const runtime = createCanevifServer({ dbPath: db.path, secureCookies: false, authRateLimit: false });
    runtime.server.listen(0, '127.0.0.1');
    await once(runtime.server, 'listening');
    app = { ...runtime, url: `http://127.0.0.1:${runtime.server.address().port}` };
  }
  async function close() {
    try { await Promise.all(sockets.splice(0).map(socket => socket.close())); }
    finally { await app?.close(); app = undefined; }
  }
  t.after(async () => { try { await close(); } finally { await db.close(); } });
  await start();

  const users = Object.fromEntries(await Promise.all(['owner', ...names].map(async name => [name, await account(app.url, name)])));
  const { owner } = users;
  const call = (actor, endpoint, method = 'GET', body) => request(app.url, endpoint, { cookie: actor.cookie, method, body });
  const create = async (name) => result(await call(owner, '/api/boards', 'POST', { name }), 201).board.id;
  const id = await create('Recette PDF jointe');
  const board = `/api/boards/${id}`;
  const snapshot = async (actor = owner) => result(await call(actor, board), 200);
  const scope = async (actor = owner, path = board) => result(await call(actor, path), 200).draftScope;
  const share = (actor, role) => call(owner, `${board}/share`, 'POST', { email: actor.email, role });
  const remove = actor => call(owner, `${board}/share?email=${encodeURIComponent(actor.email)}`, 'DELETE');
  const logout = actor => call(actor, '/api/auth/logout', 'POST');
  const mediaPath = attachmentId => `${board}/attachments/${attachmentId}`;
  const insertionPath = attachmentId => `${board}/attachment-pages/${attachmentId}`;

  function writeHeaders(actor, draftScope, version, pin = actor?.id) {
    return { ...(actor && { Cookie: actor.cookie }), ...(pin && { 'X-Canevif-Account': pin }),
      ...(draftScope && { 'X-Canevif-Draft-Scope': draftScope }), ...(version != null && { 'If-Match': `"${version}"` }) };
  }

  async function fetchJson(endpoint, method, headers, body) {
    const response = await fetch(`${app.url}${endpoint}`, { method, headers, body, signal: AbortSignal.timeout(5000) });
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    return { status: response.status, data: await response.json() };
  }

  async function upload(name = 'Recette.pdf', bytes = pdfFixture(), path = board) {
    const attachmentId = randomUUID();
    const headers = { ...writeHeaders(owner, await scope(owner, path)), 'Content-Type': 'application/octet-stream',
      'Content-Length': String(bytes.byteLength), 'X-Canevif-File-Name': encodeURIComponent(name) };
    return result(await fetchJson(`${path}/attachments/${attachmentId}`, 'PUT', headers, bytes), 201).file;
  }

  function insert(actor, attachmentId, draftScope, version, body, pin) {
    return fetchJson(insertionPath(attachmentId), 'POST', { ...writeHeaders(actor, draftScope, version, pin),
      'Content-Type': 'application/json' }, JSON.stringify(body));
  }

  function changeAttachment(attachmentId, draftScope, version, method) {
    return fetchJson(mediaPath(attachmentId), method, { ...writeHeaders(owner, draftScope, version),
      ...(method === 'PATCH' && { 'Content-Type': 'application/json' }) }, method === 'PATCH' ? JSON.stringify({ action: 'restore' }) : undefined);
  }

  async function watch(actor) {
    const live = connectBoard(app.url, id, actor.cookie);
    sockets.push(live);
    const batches = [];
    live.socket.on('message', raw => {
      const event = JSON.parse(raw.toString());
      if (event.type === 'op' || event.type === 'ops') batches.push(event);
    });
    await live.open;
    const first = await live.next(event => event.type === 'snapshot');
    return { first, batches, async barrier() {
      const marker = Buffer.from(randomUUID());
      const received = once(live.socket, 'pong', { signal: AbortSignal.timeout(4000) });
      live.socket.ping(marker);
      assert.deepEqual((await received)[0], marker);
    } };
  }

  return { users, db, create, id, board, scope, share, remove, logout, snapshot, upload, insert, changeAttachment, watch,
    insertionPath, writeHeaders, runtime: () => app, async restart() { await close(); await start(); } };
}

function expectBatch(frame, receipt, actor, body, firstRevision) {
  const count = body.pages.length * 2;
  assert.deepEqual(Object.keys(receipt).sort(), ['firstRevision', 'lastRevision', 'objectIds']);
  assert.equal(receipt.objectIds.length, count);
  assert.equal(new Set(receipt.objectIds).size, count);
  assert.equal(receipt.firstRevision, firstRevision);
  assert.equal(receipt.lastRevision, firstRevision + count - 1);
  assert.equal(frame.type, 'ops');
  assert.deepEqual(frame.operations.map(item => item.revision), receipt.objectIds.map((_, index) => firstRevision + index));
  assert.deepEqual(frame.operations.map(item => item.op.object.id), receipt.objectIds);
  assert.ok(frame.operations.every(item => item.userId === actor.id && item.op.kind === 'create'));
  const committed = frame.operations.map(item => item.op.object);
  for (const [index, page] of body.pages.entries()) {
    const [parent, image] = committed.slice(index * 2, index * 2 + 2);
    const geometry = { x: body.x + index * 840, y: body.y, w: page.w, h: page.h };
    for (const object of [parent, image]) {
      assert.deepEqual({ x: object.x, y: object.y, w: object.w, h: object.h }, geometry);
      assert.equal(Object.hasOwn(object, 'attachmentId'), false);
    }
    assert.equal(parent.type, 'frame');
    assert.equal(parent.text, `Page ${page.number}`);
    assert.equal(image.type, 'image');
    assert.equal(image.frameParentId, parent.id);
    assert.equal(image.url, page.url);
  }
  return committed;
}

test('attached PDF pages commit one linked frame-and-image batch and replay under the current attachment version only', { timeout: 20_000 }, async t => {
  const f = await fixture(t, ['editor', 'reader']);
  const { owner, editor, reader } = f.users;
  result(await f.share(editor, 'editor'), 200);
  result(await f.share(reader, 'viewer'), 200);
  const editorScope = await f.scope(editor);
  const ownerScope = await f.scope(owner);
  const file = await f.upload();
  const text = await f.upload('Recette.txt', Buffer.from('Ce document est du texte.'));
  const foreign = await f.upload('Hors tableau.pdf', pdfFixture(), `/api/boards/${await f.create('Autre tableau')}`);
  const input = placement();
  const write = (body = input, version = file.version) => f.insert(editor, file.id, editorScope, version, body);
  const watcher = await f.watch(reader);
  assert.deepEqual(watcher.first.objects, []);

  result(await f.insert(reader, file.id, editorScope, file.version, input), 403, 'forbidden');
  result(await f.insert(editor, file.id, editorScope, file.version, input, null), 403, 'attachment_account_changed');
  result(await f.insert(editor, file.id, editorScope, file.version, input, owner.id), 403, 'attachment_account_changed');
  result(await f.insert(editor, file.id, ownerScope, file.version, input), 403, 'write_scope_changed');
  result(await f.insert(editor, file.id, editorScope, null, input), 400, 'invalid_request');
  result(await write(input, file.version + 1), 409, 'attachment_changed');
  result(await f.insert(editor, foreign.id, editorScope, foreign.version, input), 404, 'attachment_not_found');
  result(await f.insert(editor, text.id, editorScope, text.version, input), 415, 'attachment_pages_media_type');
  result(await write({ ...input, pages: [{ ...pages[0], url: jpeg(1608, 16) }] }), 400, 'invalid_request');
  result(await write({ ...input, pages: [{ ...pages[0], w: 721 }] }), 400, 'invalid_request');
  result(await write({ ...input, pages: [pages[1], pages[0]] }), 400, 'invalid_request');
  const origin = await f.snapshot();
  assert.equal(origin.revision, 0);

  const sql = new DatabaseSync(f.db.path);
  try {
    sql.exec(`CREATE TRIGGER fail_pdf_page_insert BEFORE INSERT ON board_operations
      WHEN NEW.revision = 2 BEGIN SELECT RAISE(ABORT, 'test page insertion failure'); END`);
    result(await write(), 500);
    await watcher.barrier();
    assert.deepEqual(watcher.batches, []);
    assert.deepEqual(await f.snapshot(), origin);
    assert.equal(sql.prepare('SELECT count(*) AS total FROM board_operations WHERE board_id = ?').get(f.id).total, 0);
    assert.equal(sql.prepare('SELECT count(*) AS total FROM board_objects WHERE board_id = ?').get(f.id).total, 0);
  } finally { sql.exec('DROP TRIGGER IF EXISTS fail_pdf_page_insert'); sql.close(); }

  const submissions = await Promise.all([write(), write()]);
  assert.deepEqual(submissions.map(item => item.status).sort(), [200, 201]);
  const receipt = submissions[0].data;
  assert.deepEqual(submissions[1].data, receipt);
  await watcher.barrier();
  assert.equal(watcher.batches.length, 1);
  const committed = expectBatch(watcher.batches[0], receipt, editor, input, 1);
  assert.deepEqual((await f.snapshot(reader)).objects, committed);
  result(await f.insert(owner, file.id, ownerScope, file.version, input), 409, 'attachment_pages_request_changed');
  result(await write({ ...input, x: input.x + 1 }), 409, 'attachment_pages_request_changed');

  const { file: removed } = result(await f.changeAttachment(file.id, ownerScope, file.version, 'DELETE'), 200);
  result(await write(), 404, 'attachment_not_found');
  const { file: restored } = result(await f.changeAttachment(file.id, ownerScope, removed.version, 'PATCH'), 200);
  result(await write(), 409, 'attachment_changed');
  result(await write(input, restored.version), 409, 'attachment_pages_request_changed');
  await watcher.barrier();
  assert.equal(watcher.batches.length, 1);
  assert.equal((await f.snapshot()).revision, receipt.lastRevision);

  const again = { ...placement(), x: 60 };
  const second = result(await write(again, restored.version), 201);
  await watcher.barrier();
  assert.equal(watcher.batches.length, 2);
  expectBatch(watcher.batches[1], second, editor, again, receipt.lastRevision + 1);
  await f.restart();
  const resumed = await f.watch(reader);
  assert.equal(resumed.first.revision, second.lastRevision);
  assert.deepEqual(result(await write(again, restored.version), 200), second);
  await resumed.barrier();
  assert.deepEqual(resumed.batches, []);
  assert.deepEqual((await f.snapshot(reader)).objects.map(object => object.id), [...receipt.objectIds, ...second.objectIds]);
});

test('PDF page receipts replay the previously accepted progressive JPEG after restart', async t => {
  const f = await fixture(t, []);
  const { owner } = f.users;
  const file = await f.upload();
  const scope = await f.scope();
  const bytes = visioProgressiveColorScansFixture({ firstComponentQuantizers: [2, 1] });
  const url = `data:image/jpeg;base64,${bytes.toString('base64')}`;
  const input = { ...placement(), pages: [{ number: 1, w: 720, h: 540, url }] };
  const submit = () => f.insert(owner, file.id, scope, file.version, input);
  const receipt = result(await submit(), 201);
  const snapshot = await f.snapshot();
  assert.equal(snapshot.revision, receipt.lastRevision);
  assert.deepEqual(snapshot.objects.filter(object => object.type === 'image').map(object => object.url), [url]);

  await f.restart();
  assert.deepEqual(result(await submit(), 200), receipt);
  assert.deepEqual(await f.snapshot(), snapshot);
});

async function pausedInsert(f, actor, file, draftScope, changeAccess) {
  const { server, url } = f.runtime();
  const path = f.insertionPath(file.id);
  const bytes = Buffer.from(JSON.stringify(placement()));
  const consumed = Promise.withResolvers();
  const finished = Promise.withResolvers();
  function observe(incoming) {
    if (incoming.method !== 'POST' || incoming.url !== path) return;
    server.off('request', observe);
    const iterator = incoming.iterator.bind(incoming);
    incoming.iterator = async function* (options) {
      for await (const part of iterator(options)) {
        consumed.resolve(part.byteLength);
        yield part;
      }
    };
  }
  server.prependListener('request', observe);
  const pending = streamRequest(new URL(path, url), { method: 'POST', agent: false, signal: AbortSignal.timeout(6000),
    headers: { ...f.writeHeaders(actor, draftScope, file.version), 'Content-Type': 'application/json', 'Content-Length': String(bytes.length) } }, response => {
    const chunks = [];
    response.on('data', part => chunks.push(part));
    response.on('error', finished.reject);
    response.on('end', () => {
      try { finished.resolve({ status: response.statusCode, data: JSON.parse(Buffer.concat(chunks).toString('utf8')) }); }
      catch (error) { finished.reject(error); }
    });
  });
  pending.on('error', finished.reject);
  try {
    const boundary = 30;
    pending.write(bytes.subarray(0, boundary));
    if (!changeAccess) return await Promise.race([finished.promise, consumed.promise.then(() => {
      throw new Error('Une requête refusée a commencé à lire le corps.');
    })]);
    const read = await Promise.race([consumed.promise, finished.promise.then(reply => {
      throw new Error(`La requête a répondu avant la lecture du corps (${reply.status}, ${reply.data?.code}).`);
    })]);
    assert.ok(read > 0 && read <= boundary);
    await changeAccess();
    pending.end(bytes.subarray(boundary));
    return await finished.promise;
  } finally { server.off('request', observe); pending.destroy(); }
}

test('a partially read PDF page insertion stops when the edit scope or session is revoked', { timeout: 20_000 }, async t => {
  const f = await fixture(t, ['editor', 'reader']);
  const { editor, reader } = f.users;
  result(await f.share(editor, 'editor'), 200);
  result(await f.share(reader, 'viewer'), 200);
  const file = await f.upload();
  const watcher = await f.watch(reader);
  const originalScope = await f.scope(editor);
  const revoked = await pausedInsert(f, editor, file, originalScope, async () => {
    result(await f.remove(editor), 200);
  });
  result(revoked, 404, 'board_not_found');

  result(await f.share(editor, 'editor'), 200);
  const intermediateScope = await f.scope(editor);
  assert.notEqual(intermediateScope, originalScope);
  const replaced = await pausedInsert(f, editor, file, intermediateScope, async () => {
    result(await f.remove(editor), 200);
    result(await f.share(editor, 'editor'), 200);
    assert.notEqual(await f.scope(editor), intermediateScope);
  });
  result(replaced, 403, 'write_scope_changed');

  const loggedOut = await pausedInsert(f, editor, file, await f.scope(editor), async () => {
    result(await f.logout(editor), 200);
  });
  result(loggedOut, 401, 'unauthorized');
  await watcher.barrier();
  assert.deepEqual(watcher.batches, []);
  const after = await f.snapshot(reader);
  assert.deepEqual(after.objects, []);
  assert.equal(after.revision, 0);
  const sql = new DatabaseSync(f.db.path, { readOnly: true });
  try {
    for (const table of ['board_operations', 'board_objects']) {
      assert.equal(sql.prepare(`SELECT count(*) AS total FROM ${table} WHERE board_id = ?`).get(f.id).total, 0);
    }
  } finally { sql.close(); }
});

test('PDF publication rejects stale sources and saturated transfers before consuming the body', { timeout: 20_000 }, async t => {
  const f = await fixture(t, ['editor', 'peer']);
  const { owner, editor, peer } = f.users;
  for (const actor of [editor, peer]) result(await f.share(actor, 'editor'), 200);
  const file = await f.upload();
  const [ownerScope, editorScope, peerScope] = await Promise.all([owner, editor, peer].map(actor => f.scope(actor)));
  result(await pausedInsert(f, owner, { ...file, version: file.version + 1 }, ownerScope), 409, 'attachment_changed');

  result(await pausedInsert(f, owner, file, ownerScope, async () => {
    result(await pausedInsert(f, owner, file, ownerScope, async () => {
      result(await pausedInsert(f, owner, file, ownerScope), 429, 'attachment_transfer_busy');
      result(await pausedInsert(f, editor, file, editorScope, async () => {
        result(await pausedInsert(f, peer, file, peerScope, async () => {
          // Quatre transferts d’autres personnes ne ferment pas le service.
          result(await pausedInsert(f, editor, file, editorScope, async () => {
            result(await pausedInsert(f, editor, file, editorScope), 429, 'attachment_transfer_busy');
          }), 201);
        }), 201);
      }), 201);
    }), 201);
  }), 201);
  assert.equal((await f.snapshot()).revision, 20);
  result(await f.insert(owner, file.id, ownerScope, file.version, placement()), 201);
});

test('PDF publication caps active scene bytes for new receipts and permits exact replay', { timeout: 20_000 }, async t => {
  const f = await fixture(t, []);
  const { owner } = f.users;
  const scope = await f.scope();
  const file = await f.upload();
  const first = placement();
  const next = placement();
  const submit = body => f.insert(owner, file.id, scope, file.version, body);
  const watcher = await f.watch(owner);
  const receipt = result(await submit(first), 201);
  await watcher.barrier();
  assert.equal(watcher.batches.length, 1);

  const database = new DatabaseSync(f.db.path);
  try {
    const activeBytes = database.prepare(`SELECT coalesce(sum(length(CAST(payload AS BLOB)) + 1), 0) AS bytes
      FROM board_objects WHERE board_id = ? AND deleted = 0`);
    const limit = 6 * 1024 * 1024;
    const insert = database.prepare('INSERT INTO board_objects (board_id, id, payload, created_revision) VALUES (?, ?, ?, ?)');
    const activeChars = database.prepare('SELECT sum(length(payload) + 1) AS chars FROM board_objects WHERE board_id = ? AND deleted = 0');
    let bytes = activeBytes.get(f.id).bytes;
    // Seed the existing scene to the boundary without producing hundreds of irrelevant live commits.
    database.exec('BEGIN IMMEDIATE');
    for (let index = 0; bytes < limit; index++) {
      const object = { id: `scene-padding-${index}`, type: 'text', x: 0, y: index, w: 200, h: 100, text: '' };
      const available = limit - bytes - Buffer.byteLength(JSON.stringify(object)) - 1;
      if (available < 0) break;
      const letters = Math.min(8000, Math.floor(available / 2));
      object.text = 'é'.repeat(letters) + (letters < 8000 && available % 2 ? 'x' : '');
      const payload = JSON.stringify(object);
      insert.run(f.id, object.id, payload, -index - 1);
      bytes += Buffer.byteLength(payload) + 1;
    }
    database.exec('COMMIT');
    assert.ok(activeBytes.get(f.id).bytes > limit - 512 && activeBytes.get(f.id).bytes <= limit);
    assert.ok(activeChars.get(f.id).chars < 4 * 1024 * 1024);

    assert.deepEqual(result(await submit(first), 200), receipt);
    result(await submit(next), 413, 'attachment_pages_scene_too_large');
    await watcher.barrier();
    assert.equal(watcher.batches.length, 1);
    assert.equal(database.prepare('SELECT revision FROM boards WHERE id = ?').get(f.id).revision, receipt.lastRevision);

    database.prepare('UPDATE board_objects SET deleted = 1 WHERE board_id = ? AND created_revision < 0').run(f.id);
    const accepted = result(await submit(next), 201);
    assert.equal(accepted.firstRevision, receipt.lastRevision + 1);
  } finally { database.close(); }
});

test('placing pages depends on the import tool alone', { timeout: 15_000 }, async t => {
  const f = await fixture(t, ['editor']);
  const { owner, editor } = f.users;
  assert.equal((await f.share(editor, 'editor')).status, 200);
  const { id: attachmentId, version } = await f.upload();
  const [ownerScope, editorScope] = [await f.scope(), await f.scope(editor)];
  let expectedVersion = 0;
  async function hide(hidden) {
    const response = await fetch(`${f.runtime().url}${f.board}/workshop/tools?participantTools=1`, { method: 'PATCH',
      headers: { ...f.writeHeaders(owner), 'Content-Type': 'application/json' }, body: JSON.stringify({ expectedVersion, draftScope: ownerScope, active: true, hidden }) });
    const { workshopTools } = result({ status: response.status, data: await response.json() }, 200);
    expectedVersion = workshopTools.version;
  }
  const submit = () => f.insert(editor, attachmentId, editorScope, version, placement());
  await hide(['tables', 'images', 'icons']);
  result(await submit(), 201);
  const { objects } = await f.snapshot();
  assert.deepEqual(objects.map(({ type }) => type).sort(), ['frame', 'frame', 'image', 'image'], 'ni « Images » ni « Tableaux et zones » ne bloquent un import');
  await hide(['import']);
  result(await submit(), 403, 'workshop_tool_restricted');
  assert.equal((await f.snapshot()).objects.length, 4, 'un refus ne pose aucune page');
});
