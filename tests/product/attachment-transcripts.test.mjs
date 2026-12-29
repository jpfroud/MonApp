import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { createCanevifServer } from '../../server/index.mjs';
import { account, request, temporaryDatabase } from './support.mjs';

const videoBytes = Buffer.from('1a45dfa39f4286810142f7810142f2810442f381084282847765626d42878104428581021853806701ffffffffffffff1549a96680', 'hex');
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/iu;
const cues = [
  { startMs: 0, endMs: 1050, text: 'Bonjour.' },
  { startMs: 1120, endMs: 3400, text: 'Le tableau est prêt.' },
];

async function start(dbPath) {
  const previous = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.startsWith('CANEVIF_')));
  let app;
  try {
    for (const key of Object.keys(previous)) delete process.env[key];
    app = createCanevifServer({ dbPath, staticDir: null, secureCookies: false, authRateLimit: false });
  } finally { Object.assign(process.env, previous); }
  const listening = once(app.server, 'listening');
  app.server.listen(0, '127.0.0.1');
  await listening;
  return { ...app, url: `http://127.0.0.1:${app.server.address().port}` };
}

async function fixture(t, memberNames = []) {
  const database = await temporaryDatabase();
  let app;
  t.after(async () => { try { await app?.close(); } finally { await database.close(); } });
  app = await start(database.path);
  const [owner, ...members] = await Promise.all(['Propriétaire', ...memberNames].map(name => account(app.url, name)));
  const call = (path, method = 'GET', body, actor = owner) => request(app.url, path, { method, body, cookie: actor.cookie });
  const created = await call('/api/boards', 'POST', { name: 'Sous-titres du tableau' });
  assert.equal(created.status, 201);
  const board = `/api/boards/${created.data.board.id}`;
  const share = (actor, role) => call(`${board}/share`, 'POST', { email: actor.email, role });
  async function scope(actor) {
    const response = await call(board, 'GET', undefined, actor);
    assert.equal(response.status, 200);
    return response.data.draftScope;
  }
  const ownerScope = await scope(owner);
  function send(path, { actor = owner, pin = actor?.id, method = 'GET', headers = {}, body } = {}) {
    return fetch(`${app.url}${path}`, {
      method, body, headers: { ...(actor && { Cookie: actor.cookie }), ...(pin && { 'X-Canevif-Account': pin }), ...headers },
      signal: AbortSignal.timeout(5_000),
    });
  }
  const transcriptPath = (file, target = board) => `${target}/attachment-transcripts/${file.id}`;
  function captions(file, { actor = owner, draftScope = ownerScope, pin = actor?.id, method = 'GET', body,
    match = `"${file.version}"`, target = board } = {}) {
    return send(transcriptPath(file, target), { actor, pin, method, headers: method === 'GET' ? {} : {
      ...(draftScope && { 'X-Canevif-Draft-Scope': draftScope }), ...(match && { 'If-Match': match }), 'Content-Type': 'application/json',
    }, body: body === undefined ? undefined : JSON.stringify(body) });
  }
  async function upload(name, bytes = videoBytes) {
    const { data } = await response(send(`${board}/attachments/${randomUUID()}`, { method: 'PUT', body: bytes, headers: {
      'X-Canevif-Draft-Scope': ownerScope, 'X-Canevif-File-Name': encodeURIComponent(name),
      'Content-Type': 'application/octet-stream', 'Content-Length': String(bytes.length),
    } }), 201);
    return data.file;
  }
  async function changeFile(file, restore = false) {
    const { data } = await response(send(`${board}/attachments/${file.id}`, { method: restore ? 'PATCH' : 'DELETE', headers: {
      'X-Canevif-Draft-Scope': ownerScope, 'If-Match': `"${file.version}"`, ...(restore && { 'Content-Type': 'application/json' }),
    }, body: restore ? JSON.stringify({ action: 'restore' }) : undefined }), 200);
    return data.file;
  }
  async function duplicate() {
    const copy = await call(`${board}/duplicate`, 'POST', { name: 'Copie avec sous-titres' });
    assert.equal(copy.status, 201);
    return `/api/boards/${copy.data.board.id}`;
  }
  function loseReceipt(file) {
    const observed = Promise.withResolvers();
    const server = app.server;
    function intercept(request, reply) {
      if (request.method !== 'PUT' || request.url !== transcriptPath(file)) return;
      server.off('request', intercept);
      // The route reaches end only after the real SQLite write has returned.
      reply.end = function () {
        observed.resolve(this.statusCode);
        this.destroy();
        return this;
      };
    }
    server.prependListener('request', intercept);
    return { status: observed.promise, close: () => server.off('request', intercept) };
  }
  return { owner, members, board, call, share, scope, send, captions, upload, changeFile, duplicate, loseReceipt,
    async restart() { await app.close(); app = undefined; app = await start(database.path); },
  };
}

async function response(pending, expected, code) {
  const result = await pending;
  const data = await result.json();
  assert.equal(result.headers.get('Cache-Control'), 'no-store');
  if (expected !== undefined) assert.equal(result.status, expected);
  if (code) {
    assert.equal(data.code, code);
    assert.deepEqual(Object.keys(data).sort(), ['code', 'message']);
  }
  return { status: result.status, data };
}

test('saved French cues require the current file and editor scope and replay the last acknowledged publication', { timeout: 14_000 }, async t => {
  const f = await fixture(t, ['Éditeur A', 'Éditrice B', 'Lectrice', 'Compte extérieur']);
  const [author, editor, reader, outsider] = f.members;
  for (const [actor, role] of [[author, 'editor'], [editor, 'editor'], [reader, 'viewer']]) assert.equal((await f.share(actor, role)).status, 200);
  const writer = { actor: author, draftScope: await f.scope(author) };
  const otherWriter = { actor: editor, draftScope: await f.scope(editor) };
  const video = await f.upload('Vidéo et sous-titres.webm');
  const text = await f.upload('Autre type.txt', Buffer.from('Un autre support.'));
  const send = (options = writer, body = { expectedVersion: null, cues }) =>
    f.captions(video, { ...options, method: 'PUT', body });
  assert.deepEqual((await response(f.captions(video, { actor: reader }), 200)).data, { transcript: null });
  await response(f.captions(video, { actor: null }), 401, 'unauthorized');
  await response(f.captions(video, { actor: outsider }), 404, 'board_not_found');
  await response(send({ actor: outsider }), 404, 'board_not_found');
  await response(send({ actor: reader }), 403, 'forbidden');
  await response(f.captions(video, { actor: reader, pin: null }), 403, 'attachment_account_changed');
  await response(send({ ...writer, pin: f.owner.id }), 403, 'attachment_account_changed');
  await response(send({ ...writer, draftScope: randomUUID() }), 403, 'write_scope_changed');
  await response(send({ ...writer, match: null }), 400, 'invalid_request');
  await response(send({ ...writer, match: '"2"' }), 409, 'attachment_changed');
  await response(send(writer, { expectedVersion: null, cues: [{ startMs: 0, endMs: 180001, text: 'Hors délai.' }] }), 400, 'invalid_request');
  await response(f.captions(text, { actor: reader }), 415, 'transcription_media_type');

  const dropped = f.loseReceipt(video);
  try {
    await assert.rejects(send(), { name: 'TypeError' });
    assert.equal(await dropped.status, 200);
  } finally { dropped.close(); }
  const { data: { transcript: initial } } = await response(f.captions(video, { actor: reader }), 200);
  assert.match(initial.version, uuid);
  assert.deepEqual(initial, { version: initial.version, language: 'fr', cues });
  assert.deepEqual((await response(send(), 200)).data, { transcript: initial, changed: false });
  await response(send(otherWriter), 409, 'transcript_changed');

  const alternatives = [
    { access: writer, updated: [{ ...cues[0], text: 'Bienvenue à la revue.' }] },
    { access: otherWriter, updated: [{ ...cues[0], text: 'La présentation commence.' }] },
  ];
  const attempts = await Promise.all(alternatives.map(({ access, updated }) =>
    response(send(access, { expectedVersion: initial.version, cues: updated }))));
  assert.deepEqual(attempts.map(result => result.status).sort(), [200, 409]);
  const winner = attempts.findIndex(result => result.status === 200);
  assert.equal(attempts[1 - winner].data.code, 'transcript_changed');
  const { transcript: current, changed } = attempts[winner].data;
  assert.equal(changed, true);
  assert.notEqual(current.version, initial.version);
  assert.deepEqual(current.cues, alternatives[winner].updated);
  assert.deepEqual((await response(send(alternatives[winner].access, { expectedVersion: initial.version, cues: current.cues }), 200)).data,
    { transcript: current, changed: false });
  await response(send(), 409, 'transcript_changed');
  assert.deepEqual((await response(f.captions(video, { actor: reader }), 200)).data, { transcript: current });
});

test('video withdrawal suspends captions and active copies get independent versions that survive restart', { timeout: 15_000 }, async t => {
  const f = await fixture(t, ['Éditrice', 'Lecteur']);
  const [editor, reader] = f.members;
  assert.equal((await f.share(editor, 'editor')).status, 200);
  assert.equal((await f.share(reader, 'viewer')).status, 200);
  const editorScope = await f.scope(editor);
  const file = await f.upload('Vidéo de restitution.webm');
  const initial = (await f.call(f.board)).data;
  const saved = (await response(f.captions(file, { method: 'PUT', body: { expectedVersion: null, cues } }), 200)).data.transcript;
  const retired = await f.changeFile(file);
  await response(f.captions(file, { actor: reader }), 404, 'attachment_not_found');
  await response(f.captions(retired, { method: 'PUT', body: { expectedVersion: saved.version, cues } }), 404, 'attachment_not_found');
  const inactiveCopy = await f.duplicate();
  assert.deepEqual((await response(f.send(`${inactiveCopy}/attachments`), 200)).data.files, []);
  await response(f.captions(file, { target: inactiveCopy }), 404, 'attachment_not_found');

  const restored = await f.changeFile(retired, true);
  assert.equal(restored.id, file.id);
  assert.equal(restored.version, file.version + 2);
  assert.deepEqual((await response(f.captions(restored, { actor: reader }), 200)).data, { transcript: saved });
  await response(f.captions(file, { method: 'PUT', body: { expectedVersion: saved.version, cues } }), 409, 'attachment_changed');
  const activeCopy = await f.duplicate();
  const copiedFiles = (await response(f.send(`${activeCopy}/attachments`), 200)).data.files;
  assert.equal(copiedFiles.length, 1);
  const [copiedFile] = copiedFiles;
  assert.notEqual(copiedFile.id, file.id);
  const copyCaption = (await response(f.captions(copiedFile, { target: activeCopy }), 200)).data.transcript;
  assert.match(copyCaption.version, uuid);
  assert.notEqual(copyCaption.version, saved.version);
  assert.deepEqual(copyCaption, { version: copyCaption.version, language: 'fr', cues });
  await response(f.captions(copiedFile, { target: activeCopy, actor: reader }), 404, 'board_not_found');
  await f.restart();
  assert.deepEqual((await response(f.captions(restored, { actor: reader }), 200)).data, { transcript: saved });
  assert.deepEqual((await response(f.captions(copiedFile, { target: activeCopy }), 200)).data, { transcript: copyCaption });

  const remove = (options = {}, expectedVersion = saved.version) =>
    f.captions(restored, { ...options, method: 'DELETE', body: { expectedVersion } });
  await response(remove({ actor: reader }), 403, 'forbidden');
  await response(remove({}, randomUUID()), 409, 'transcript_changed');
  assert.deepEqual((await response(remove(), 200)).data, { transcript: null, changed: true });
  assert.deepEqual((await response(remove(), 200)).data, { transcript: null, changed: false });
  await response(remove({ actor: editor, draftScope: editorScope }), 409, 'transcript_changed');
  const tombstoneCopy = await f.duplicate();
  const { data: { files: [videoWithoutCaptions] } } = await response(f.send(`${tombstoneCopy}/attachments`), 200);
  assert.notEqual(videoWithoutCaptions.id, file.id);
  assert.deepEqual((await response(f.captions(videoWithoutCaptions, { target: tombstoneCopy }), 200)).data, { transcript: null });

  await f.restart();
  assert.deepEqual((await response(f.captions(restored, { actor: reader }), 200)).data, { transcript: null });
  assert.deepEqual((await response(remove(), 200)).data, { transcript: null, changed: false });
  assert.deepEqual((await response(f.captions(copiedFile, { target: activeCopy }), 200)).data, { transcript: copyCaption });
  const final = (await f.call(f.board)).data;
  assert.equal(final.revision, initial.revision);
  assert.deepEqual(final.objects, initial.objects);
});

test('un tableau gelé garde sa transcription : ni retrait, ni remplacement', { timeout: 20_000 }, async t => {
  const database = await temporaryDatabase();
  const app = await start(database.path);
  t.after(async () => { try { await app.close(); } finally { await database.close(); } });
  const owner = await account(app.url, 'Propriétaire');
  const call = async (path, method = 'GET', body, headers = {}) => {
    const { status, data } = await request(app.url, path, { method, body, cookie: owner.cookie, headers: { 'X-Canevif-Account': owner.id, ...headers } });
    return { status, data };
  };
  const org = `/api/organizations/${(await call('/api/organizations', 'POST', { name: 'Espace gelé' })).data.organization.id}`;
  const { board: { id: boardId } } = (await call('/api/boards', 'POST', { name: 'Vidéo gelée', organizationId: org.split('/').at(-1) })).data;
  const board = `/api/boards/${boardId}`;
  let { draftScope } = (await call(board)).data;
  const upload = async name => {
    const sent = await fetch(`${app.url}${board}/attachments/${randomUUID()}`, { method: 'PUT', body: videoBytes, headers: { Cookie: owner.cookie, 'X-Canevif-Account': owner.id,
      'X-Canevif-Draft-Scope': draftScope, 'X-Canevif-File-Name': name, 'Content-Type': 'application/octet-stream' } });
    assert.equal(sent.status, 201);
    return (await sent.json()).file;
  };
  const [file, silent] = [await upload('avant.webm'), await upload('muette.webm')];
  const captions = (method, body, target = file) => call(`${board}/attachment-transcripts/${target.id}`, method, body, { 'X-Canevif-Draft-Scope': draftScope, 'If-Match': `"${target.version}"` });
  const { transcript } = (await captions('PUT', { expectedVersion: null, cues })).data;
  const expectedVersion = transcript.version;

  // Seul un tableau archivé se gèle ; restauré, il s’écrit de nouveau et reste gelé.
  const hold = async (held, version) => call(`${org}/retention/${boardId}`, 'PUT', { held, expectedVersion: version });
  assert.equal((await call(board, 'DELETE')).status, 200);
  const { version } = (await call(`${org}/retention`)).data.boards[0];
  assert.equal((await hold(true, version)).status, 200);
  assert.equal((await call(`${board}/restore`, 'POST', {})).status, 200);
  ({ draftScope } = (await call(board)).data);
  const other = [{ ...cues[0], text: 'Autre chose.' }];
  for (const [method, body] of [['DELETE', { expectedVersion }], ['PUT', { expectedVersion, cues: other }]]) {
    const refused = await captions(method, body);
    assert.equal(refused.status, 409, method);
    assert.equal(refused.data.code, 'board_retention_hold', method);
  }
  assert.deepEqual((await captions('GET')).data.transcript, transcript);
  // Rejouer la même transcription ne change rien, et une première s’ajoute.
  assert.equal((await captions('PUT', { expectedVersion, cues })).data.changed, false);
  assert.equal((await captions('PUT', { expectedVersion: null, cues }, silent)).data.changed, true);

  const released = (await call(`${org}/retention`)).data.boards[0];
  assert.equal((await hold(false, released.version)).status, 200);
  assert.equal((await captions('DELETE', { expectedVersion })).data.changed, true);
});
