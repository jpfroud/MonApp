import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const pathOf = board => `/api/boards/${board.id}`;
const videoBytes = Buffer.from('1a45dfa39f4286810142f7810142f2810442f381084282847765626d42878104428581021853806701ffffffffffffff1549a96680', 'hex');
const origin = 'https://board-video-fixture.example.test:8443';
const video = attachmentId => ({ id: randomUUID(), type: 'video', text: 'Vidéo de recette', x: 20, y: 40, w: 300, h: 180,
  ...(attachmentId === undefined ? {} : { attachmentId }) });
const operation = fields => ({ id: randomUUID(), ...fields });
const creation = object => operation({ kind: 'create', object });

async function fixture(t, memberNames) {
  const database = await temporaryDatabase();
  const sockets = [];
  let app;
  const close = async () => {
    await Promise.all(sockets.splice(0).map(socket => socket.close()));
    await app?.close();
    app = undefined;
  };
  t.after(async () => { try { await close(); } finally { await database.close(); } });
  function start(visitors = false) {
    const settings = visitors ? { CANEVIF_PUBLIC_ORIGIN: origin, CANEVIF_VISITOR_LINKS: '1' } : {};
    const previous = Object.fromEntries(Object.keys(settings).map(name => [name, process.env[name]]));
    Object.assign(process.env, settings);
    try { return startServer(database.path, { staticDir: null, secureCookies: visitors }); }
    finally {
      for (const [name, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }
  }
  app = await start();
  const [owner, ...members] = await Promise.all(['Propriétaire', ...memberNames].map(name => account(app.url, name)));
  const call = (path, method = 'GET', body, actor = owner) => request(app.url, path, { method, body, cookie: actor.cookie });
  async function board(objects = []) {
    const imported = await call('/api/boards/import', 'POST', { name: 'Vidéos sur le tableau', objects });
    assert.equal(imported.status, 201);
    return imported.data.board;
  }
  async function share(target, actor, role) {
    assert.equal((await call(`${pathOf(target)}/share`, 'POST', { email: actor.email, role })).status, 200);
  }
  async function snapshot(target, actor = owner) {
    const result = await call(pathOf(target), 'GET', undefined, actor);
    assert.equal(result.status, 200);
    return result.data;
  }
  async function open(target, actor = owner) {
    const live = connectBoard(app.url, target.id, actor.cookie);
    sockets.push(live);
    await live.open;
    const initial = await live.next(message => message.type === 'snapshot');
    return { live, draftScope: initial.draftScope };
  }
  const filePath = (target, id) => `${pathOf(target)}/attachments${id ? `/${id}` : ''}`;
  function pinned(path, { method = 'GET', headers = {}, body, actor = owner } = {}) {
    return fetch(`${app.url}${path}`, {
      method, body, headers: { Cookie: actor.cookie, 'X-Canevif-Account': actor.id, ...headers }, signal: AbortSignal.timeout(5_000),
    });
  }
  const files = (target, id, options) => pinned(filePath(target, id), options);
  async function upload(target, name, bytes = videoBytes) {
    const id = randomUUID();
    const { draftScope } = await snapshot(target);
    const response = await files(target, id, { method: 'PUT', body: bytes, headers: {
      'X-Canevif-Draft-Scope': draftScope, 'X-Canevif-File-Name': encodeURIComponent(name),
      'Content-Type': 'application/octet-stream', 'Content-Length': String(bytes.length),
    } });
    assert.equal(response.status, 201);
    return (await response.json()).file;
  }
  async function changeFile(target, id, restore = false) {
    const { draftScope } = await snapshot(target);
    const response = await files(target, id, { method: restore ? 'PATCH' : 'DELETE', headers: {
      'X-Canevif-Draft-Scope': draftScope, 'If-Match': restore ? '"2"' : '"1"',
      ...(restore && { 'Content-Type': 'application/json' }),
    }, body: restore ? JSON.stringify({ action: 'restore' }) : undefined });
    assert.equal(response.status, 200);
  }
  async function duplicate(target) {
    const copy = await call(`${pathOf(target)}/duplicate`, 'POST', { name: 'Copie vidéo' });
    assert.equal(copy.status, 201);
    return copy.data.board;
  }
  function canonical(path, { method = 'GET', body, cookie, visit } = {}) {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const headers = { Host: new URL(origin).host, Origin: origin, ...(cookie && { Cookie: cookie }),
      ...(visit && { 'X-Canevif-Visit': visit }), ...(payload !== undefined && {
        'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload),
      }) };
    return new Promise((resolve, reject) => {
      const outgoing = httpRequest(`${app.url}${path}`, { method, headers, agent: false, timeout: 5000 }, response => {
        const chunks = [];
        response.on('data', chunk => chunks.push(chunk));
        response.on('error', reject);
        response.on('end', () => {
          try { resolve({ status: response.statusCode, data: JSON.parse(Buffer.concat(chunks).toString('utf8')),
            cookie: response.headers['set-cookie']?.[0]?.split(';', 1)[0] }); }
          catch { reject(new Error('Invalid JSON in the visitor fixture')); }
        });
      });
      outgoing.on('error', reject);
      outgoing.on('timeout', () => outgoing.destroy(new Error('Visitor fixture request timed out')));
      outgoing.end(payload);
    });
  }
  return { owner, members, call, board, share, snapshot, open, pinned, files, upload, changeFile, duplicate, canonical,
    async restart(visitors = false) { await close(); app = await start(visitors); },
  };
}

function submit(client, op) {
  client.live.send({ type: 'op', draftScope: client.draftScope, op });
  return client.live.next(event => event.type === 'error' && event.opId === op.id || event.type === 'op' && event.op.id === op.id);
}

async function commit(client, op) {
  const applied = await submit(client, op);
  assert.equal(applied.type, 'op', applied.message);
  return applied;
}

test('video links are immutable and only bind active videos on the same board', { timeout: 15_000 }, async t => {
  const f = await fixture(t, ['Éditrice', 'Lecteur']);
  const [editor, reader] = f.members;
  const target = await f.board();
  const other = await f.board();
  await f.share(target, editor, 'editor');
  await f.share(target, reader, 'viewer');
  const active = await f.upload(target, 'Vidéo active.webm');
  const retired = await f.upload(target, 'Vidéo retirée.webm');
  const foreign = await f.upload(other, 'Vidéo étrangère.webm');
  const note = await f.upload(target, 'Annotation.txt', Buffer.from('Texte valide.'));
  await f.changeFile(target, retired.id);

  const client = await f.open(target, editor);
  const viewer = await f.open(target, reader);
  const unavailable = creation(video(retired.id));
  const rejected = await submit(client, unavailable);
  assert.equal(rejected.type, 'error');
  assert.equal(rejected.code, 'video_attachment_unavailable');
  for (const id of [foreign.id, randomUUID()]) {
    assert.equal((await submit(client, creation(video(id)))).code, 'video_attachment_unavailable');
  }
  assert.equal((await submit(viewer, creation(video(active.id)))).code, 'forbidden');
  assert.equal((await submit(client, creation(video('not-a-uuid')))).code, 'invalid_request');
  assert.equal((await submit(client, creation({ ...video(active.id), type: 'rect' }))).code, 'invalid_request');
  assert.equal((await f.snapshot(target)).revision, 0);

  const attached = video(active.id);
  const placed = await commit(client, creation(attached));
  const observed = await viewer.live.next(event => event.type === 'op' && event.op.id === placed.op.id);
  assert.equal(observed.op.object.attachmentId, active.id);
  const detached = video();
  const explicitlyDetached = video(null);
  await commit(client, creation(detached));
  await commit(client, creation(explicitlyDetached));
  for (const attachmentId of [active.id, retired.id, null]) {
    const rejectedPatch = await submit(client, operation({ kind: 'update', objectId: attached.id, patch: { x: 100, attachmentId } }));
    assert.equal(rejectedPatch.code, 'invalid_request');
  }
  await commit(client, operation({ kind: 'update', objectId: attached.id, patch: { x: 130 } }));
  const settled = await f.snapshot(target, reader);
  assert.equal(settled.revision, 4);
  assert.deepEqual(settled.objects, [{ ...attached, x: 130 }, detached, explicitlyDetached]);

  await f.changeFile(target, retired.id, true);
  await f.restart();
  const reconnected = await f.open(target, editor);
  assert.equal(reconnected.draftScope, client.draftScope);
  assert.deepEqual(await submit(reconnected, unavailable), rejected);
  assert.equal((await f.snapshot(target)).revision, 4);
  await commit(reconnected, creation(unavailable.object));
  assert.equal((await f.snapshot(target)).revision, 5);
  // Tout fichier du tableau peut avoir sa tuile, pas seulement une vidéo.
  assert.equal((await commit(reconnected, creation(video(note.id)))).op.object.attachmentId, note.id);
});

test('video tiles survive withdrawal and archive while copies and historical or visitor projections keep their own boundary', { timeout: 16_000 }, async t => {
  const f = await fixture(t, ['Lectrice']);
  const [reader] = f.members;
  const frame = { id: randomUUID(), type: 'frame', text: 'Présentation', x: 0, y: 0, w: 400, h: 300 };
  const board = await f.board([frame]);
  await f.share(board, reader, 'viewer');
  const file = await f.upload(board, 'Enregistrement de recette.webm');
  const client = await f.open(board);
  const tile = video(file.id);
  await commit(client, creation(tile));
  const getTile = async target => (await f.snapshot(target)).objects.find(object => object.id === tile.id);
  const detached = { ...tile, attachmentId: null };

  const saved = await f.call(`${pathOf(board)}/versions`, 'POST', { name: 'Version du parcours vidéo' });
  assert.equal(saved.status, 201);
  const { version } = saved.data;
  const versionPath = `${pathOf(board)}/versions/${version.id}`;
  const historical = await f.call(versionPath);
  assert.equal(historical.status, 200);
  assert.deepEqual(historical.data.objects, [frame, detached]);
  const restore = await f.call(versionPath, 'POST');
  assert.equal(restore.status, 201);
  assert.deepEqual(await getTile(restore.data.board), detached);
  const imported = await f.board((await f.snapshot(board)).objects);
  assert.deepEqual(await getTile(imported), detached);

  const published = await f.pinned(`${pathOf(board)}/replays`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ versionId: version.id }),
  });
  assert.equal(published.status, 201);
  const { replay } = await published.json();
  const servedReplay = await f.pinned(`${pathOf(board)}/replays/${replay.id}`, { actor: reader });
  assert.equal(servedReplay.status, 200);
  assert.deepEqual((await servedReplay.json()).objects, [frame, detached]);

  const activeCopy = await f.duplicate(board);
  const copiedFiles = await (await f.files(activeCopy)).json();
  assert.equal(copiedFiles.files.length, 1);
  const [copyFile] = copiedFiles.files;
  assert.notEqual(copyFile.id, file.id);
  assert.deepEqual(await getTile(activeCopy), { ...tile, attachmentId: copyFile.id });
  const copyBytes = await f.files(activeCopy, copyFile.id);
  assert.equal(copyBytes.status, 200);
  assert.deepEqual(Buffer.from(await copyBytes.arrayBuffer()), videoBytes);

  await f.changeFile(board, file.id);
  const inaccessible = await f.files(board, file.id, { actor: reader });
  assert.equal(inaccessible.status, 404);
  await inaccessible.text();
  assert.deepEqual(await getTile(board), tile);
  assert.deepEqual(await getTile(await f.duplicate(board)), detached);

  const deleted = await commit(client, operation({ kind: 'delete', objectId: tile.id }));
  const recovered = await f.call(`${pathOf(board)}/history/${deleted.revision}`, 'POST', {
    draftScope: client.draftScope, operationId: randomUUID(),
  });
  assert.equal(recovered.status, 200);
  assert.deepEqual(recovered.data.op.object, tile);
  assert.deepEqual(await getTile(board), tile);
  await f.changeFile(board, file.id, true);
  const download = await f.files(board, file.id, { actor: reader });
  assert.equal(download.status, 200);
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), videoBytes);

  assert.equal((await f.call(pathOf(board), 'DELETE')).status, 200);
  assert.equal((await f.call(pathOf(board))).status, 404);
  assert.equal((await f.call(`${pathOf(board)}/restore`, 'POST')).status, 200);
  assert.deepEqual(await getTile(board), tile);
  const archivedFile = await f.files(board, file.id);
  assert.equal(archivedFile.status, 200);
  assert.deepEqual(Buffer.from(await archivedFile.arrayBuffer()), videoBytes);
  await f.restart(true);
  f.owner.cookie = f.owner.cookie.replace('canevif_session', '__Host-canevif_session'); // La même session, maintenant en HTTPS.
  const issued = await f.canonical(`${pathOf(board)}/visitor-link`, { method: 'POST', cookie: f.owner.cookie, body: { durationHours: 1 } });
  assert.equal(issued.status, 201);
  const redeemed = await f.canonical('/api/visitors/redeem', { method: 'POST', body: { token: issued.data.token } });
  assert.equal(redeemed.status, 200);
  const projected = await f.canonical('/api/visitors/board', { cookie: redeemed.cookie, visit: redeemed.data.linkId });
  assert.equal(projected.status, 200);
  assert.deepEqual(projected.data.objects.find(object => object.id === tile.id), detached);
  const deniedFile = await f.canonical(`${pathOf(board)}/attachments/${file.id}`, { cookie: redeemed.cookie });
  assert.equal(deniedFile.status, 401);
  const privateBoard = await f.canonical(pathOf(board), { cookie: f.owner.cookie });
  assert.equal(privateBoard.status, 200);
  assert.deepEqual(privateBoard.data.objects.find(object => object.id === tile.id), tile);
});
