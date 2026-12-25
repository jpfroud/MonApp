import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import { test } from 'node:test';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

const videoBytes = Buffer.from('1a45dfa39f4286810142f7810142f2810442f381084282847765626d42878104428581021853806701ffffffffffffff1549a96680', 'hex');
const transcript = { language: 'fr', cues: [
  { startMs: 0, endMs: 950, text: 'Bonjour.' },
  { startMs: 1100, endMs: 2900, text: 'Le tableau est prêt.' },
] };

function startFixture(dbPath, worker) {
  const previous = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.startsWith('CANEVIF_')));
  try {
    for (const key of Object.keys(previous)) delete process.env[key];
    return startServer(dbPath, { staticDir: null, secureCookies: false, transcriptionTest: worker });
  } finally { Object.assign(process.env, previous); }
}

async function fixture(t, worker, people = []) {
  const database = await temporaryDatabase();
  let app;
  t.after(async () => {
    try {
      const closed = app?.close();
      // Comme à l’arrêt réel. Après une demande abandonnée, le client de Node 24.22 et 24.23 ouvre une connexion de rechange
      // où rien ne passe : Node ne la compte pas comme inactive, et la fermeture l’attendait cinq minutes.
      app?.server.closeAllConnections();
      await closed;
    } finally { await database.close(); }
  });
  app = await startFixture(database.path, worker);
  const [owner, ...members] = await Promise.all(['Propriétaire', ...people].map(name => account(app.url, name)));
  const call = (path, actor = owner, method = 'GET', body) => request(app.url, path, { cookie: actor.cookie, method, body });
  const created = await call('/api/boards', owner, 'POST', { name: 'Vidéo à transcrire' });
  assert.equal(created.status, 201);
  const board = `/api/boards/${created.data.board.id}`;
  const attachments = `${board}/attachments`;
  const share = (actor, role) => call(`${board}/share`, owner, 'POST', { email: actor.email, role });
  async function scope(actor) {
    const response = await call(board, actor);
    assert.equal(response.status, 200);
    return response.data.draftScope;
  }
  const ownerScope = await scope(owner);
  function send(path, { actor = owner, pin = actor?.id, headers = {}, method = 'GET', body, signal } = {}) {
    const deadline = AbortSignal.timeout(5_000);
    return fetch(`${app.url}${path}`, { method, body,
      signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
      headers: { ...(actor && { Cookie: actor.cookie }), ...(pin && { 'X-Canevif-Account': pin }), ...headers },
    });
  }
  async function upload(name, bytes = videoBytes) {
    const id = randomUUID();
    const response = await send(`${attachments}/${id}`, { method: 'PUT', body: bytes, headers: {
      'X-Canevif-Draft-Scope': ownerScope, 'X-Canevif-File-Name': encodeURIComponent(name),
      'Content-Type': 'application/octet-stream', 'Content-Length': String(bytes.length),
    } });
    assert.equal(response.status, 201);
    return (await response.json()).file;
  }
  function change(file, restore = false) {
    return send(`${attachments}/${file.id}`, { method: restore ? 'PATCH' : 'DELETE', headers: {
      'X-Canevif-Draft-Scope': ownerScope, 'If-Match': restore ? '"2"' : `"${file.version}"`,
      ...(restore && { 'Content-Type': 'application/json' }),
    }, body: restore ? JSON.stringify({ action: 'restore' }) : undefined });
  }
  function transcribe(file, { actor = owner, pin = actor?.id, draftScope = ownerScope, match = `"${file.version}"`, body = {}, signal } = {}) {
    return send(`${attachments}/${file.id}`, { method: 'POST', actor, pin, headers: {
      'Content-Type': 'application/json', ...(draftScope && { 'X-Canevif-Draft-Scope': draftScope }), ...(match && { 'If-Match': match }),
    }, body: JSON.stringify(body), signal });
  }
  return { owner, members, board, attachments, call, share, scope, send, upload, change, transcribe };
}

async function json(pending, status, code) {
  const response = await pending;
  assert.equal(response.status, status);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  const data = await response.json();
  if (code) {
    assert.equal(data.code, code);
    assert.deepEqual(Object.keys(data).sort(), ['code', 'message']);
    assert.equal(data.message.includes(transcript.cues[1].text), false);
  }
  return data;
}

test('transcription is off by default while the video remains a normal attachment', { timeout: 8_000 }, async t => {
  const f = await fixture(t);
  const video = await f.upload('Vidéo locale.webm');
  const list = await json(f.send(f.attachments), 200);
  assert.equal(Object.hasOwn(list, 'transcriptionAvailable'), false);
  assert.deepEqual(list.files, [video]);
  await json(f.transcribe(video), 404, 'not_found');
  const original = await f.send(`${f.attachments}/${video.id}`);
  assert.equal(original.status, 200);
  assert.deepEqual(Buffer.from(await original.arrayBuffer()), videoBytes);
});

test('transcription checks account, write scope, file version and media type before loading bytes', { timeout: 12_000 }, async t => {
  const jobs = [];
  const worker = {
    enabled: true,
    async transcribe(loadBytes, mediaType, signal) {
      signal.throwIfAborted();
      jobs.push({ bytes: Buffer.from(loadBytes()), mediaType });
      return transcript;
    },
    stop() {},
  };
  const f = await fixture(t, worker, ['Éditrice', 'Lecteur', 'Compte extérieur']);
  const [editor, reader, outsider] = f.members;
  assert.equal((await f.share(editor, 'editor')).status, 200);
  assert.equal((await f.share(reader, 'viewer')).status, 200);
  const video = await f.upload('Vidéo locale.webm');
  const text = await f.upload('Note.txt', Buffer.from('Une pièce jointe textuelle.'));
  const scope = await f.scope(editor);
  const editorAccess = { actor: editor, draftScope: scope };
  const list = await json(f.send(f.attachments, { actor: reader }), 200);
  assert.equal(list.transcriptionAvailable, true);
  assert.equal(list.files.length, 2);
  await json(f.transcribe(video, { actor: null }), 401, 'unauthorized');
  await json(f.transcribe(video, { actor: outsider }), 404, 'board_not_found');
  await json(f.transcribe(video, { actor: reader }), 403, 'forbidden');
  for (const pin of [null, f.owner.id]) await json(f.transcribe(video, { ...editorAccess, pin }), 403, 'attachment_account_changed');
  for (const draftScope of [null, randomUUID()]) await json(f.transcribe(video, { ...editorAccess, draftScope }), 403, 'write_scope_changed');
  for (const match of [null, '1']) await json(f.transcribe(video, { ...editorAccess, match }), 400, 'invalid_request');
  await json(f.transcribe(video, { ...editorAccess, match: '"2"' }), 409, 'attachment_changed');
  await json(f.transcribe(video, { ...editorAccess, body: { language: 'en' } }), 400, 'invalid_request');
  await json(f.transcribe(text, editorAccess), 415, 'transcription_media_type');
  await json(f.transcribe({ ...video, id: randomUUID() }, editorAccess), 404, 'attachment_not_found');
  assert.deepEqual(jobs, []);

  const initial = (await f.call(f.board)).data;
  assert.deepEqual(await json(f.transcribe(video, editorAccess), 200), transcript);
  assert.deepEqual(jobs, [{ bytes: videoBytes, mediaType: 'video/webm' }]);
  assert.deepEqual(await json(f.send(f.attachments, { actor: reader }), 200), list);
  assert.equal((await f.call(f.board)).data.revision, initial.revision);
});

function heldTranscriber() {
  const events = new EventEmitter();
  const active = new Set();
  const worker = {
    enabled: true,
    transcribe(loadBytes, mediaType, signal) {
      const completion = Promise.withResolvers();
      // Deliberately return text even when cancelled, so the HTTP boundary must suppress it.
      const finish = () => completion.resolve(transcript);
      active.add(finish);
      signal.addEventListener('abort', finish, { once: true });
      events.emit('started', { loadBytes, mediaType, signal });
      return completion.promise.finally(() => {
        signal.removeEventListener('abort', finish);
        active.delete(finish);
      });
    },
    stop() { for (const finish of active) finish(); },
  };
  return { worker, async next() { return (await once(events, 'started', { signal: AbortSignal.timeout(5_000) }))[0]; } };
}

test('withdrawal, lost editing rights and a closed connection cancel admitted transcriptions', { timeout: 14_000 }, async t => {
  const { worker, next } = heldTranscriber();
  const f = await fixture(t, worker, ['Éditrice']);
  const [editor] = f.members;
  assert.equal((await f.share(editor, 'editor')).status, 200);
  const video = await f.upload('Vidéo locale.webm');
  const editorAccess = { actor: editor, draftScope: await f.scope(editor) };

  const firstStarted = next();
  const removing = f.transcribe(video, editorAccess);
  const first = await firstStarted;
  assert.equal(first.mediaType, 'video/webm');
  assert.deepEqual(Buffer.from(first.loadBytes()), videoBytes);
  await json(f.change(video), 200);
  assert.throws(first.loadBytes, { code: 'attachment_not_found' });
  await json(removing, 404, 'attachment_not_found');
  assert.equal(first.signal.aborted, true);
  assert.equal(first.signal.reason.code, 'attachment_not_found');

  const { file: restored } = await json(f.change(video, true), 200);
  assert.equal(restored.version, 3);
  const secondStarted = next();
  const demoting = f.transcribe(restored, editorAccess);
  const second = await secondStarted;
  assert.equal((await f.share(editor, 'viewer')).status, 200);
  assert.throws(second.loadBytes, { code: 'forbidden' });
  await json(demoting, 403, 'forbidden');
  assert.equal(second.signal.aborted, true);
  assert.equal(second.signal.reason.code, 'forbidden');

  const controller = new AbortController();
  const lastStarted = next();
  const disconnected = f.transcribe(restored, { signal: controller.signal });
  const outcome = assert.rejects(disconnected, { name: 'AbortError' });
  const last = await lastStarted;
  const aborted = once(last.signal, 'abort', { signal: AbortSignal.timeout(5_000) });
  controller.abort();
  await Promise.all([outcome, aborted]);
  assert.equal(last.signal.reason.name, 'AbortError');
});
