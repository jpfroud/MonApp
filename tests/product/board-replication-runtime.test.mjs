import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { account, connectBoard, startServer, temporaryDatabase } from './support.mjs';

const openLabel = { id: 'open', name: 'Diffusion libre', description: '', color: 'blue', guidelineUrl: null };
const teamLabel = { id: 'team', name: 'Diffusion interne', description: '', color: 'teal', guidelineUrl: null };
const restrictedLabel = { ...teamLabel, restrictReplication: true };
const catalog = label => ({ labels: [openLabel, label], defaultId: label.id });
const videoFixture = new URL('../support/short-board-clip.webm', import.meta.url);

async function expectJson(pending, status, errorCode) {
  const response = await pending;
  const data = await response.json();
  assert.equal(response.status, status, data.code);
  if (errorCode) assert.equal(data.code, errorCode);
  return data;
}

async function fixture(t, transcriptionTest) {
  const database = await temporaryDatabase();
  const sockets = [];
  let app;
  t.after(async () => {
    try { await Promise.all(sockets.map(connection => connection.close())); }
    finally {
      try { await app?.close(); }
      finally { await database.close(); }
    }
  });
  app = await startServer(database.path, { secureCookies: true, staticDir: null, transcriptionTest });
  const [owner, editor, reader, outsider] = await Promise.all([
    'Propriétaire de recette', 'Éditeur de recette', 'Lecteur de recette', 'Compte extérieur',
  ].map(name => account(app.url, name)));

  function raw(actor, path, options = {}) {
    return fetch(`${app.url}${path}`, {
      signal: AbortSignal.timeout(6_000), ...options, headers: {
        Cookie: actor.cookie, 'X-Canevif-Account': actor.id, ...options.headers,
      },
    });
  }
  const call = (actor, path, method = 'GET', body) => raw(actor, path, {
    method, ...(body !== undefined && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  const { organization } = await expectJson(call(owner, '/api/organizations', 'POST', { name: 'Organisation de recette' }), 201);
  const org = `/api/organizations/${organization.id}`;
  const { space } = await expectJson(call(owner, `${org}/spaces`, 'POST', { name: 'Espace de recette' }), 201);
  for (const [actor, role] of [[editor, 'editor'], [reader, 'viewer']]) {
    const { token } = await expectJson(call(owner, `${org}/invites`, 'POST'), 201);
    await expectJson(call(actor, '/api/organization-invites/redeem', 'POST', { token }), 200);
    await expectJson(call(owner, `/api/spaces/${space.id}/members/${actor.id}`, 'PUT', { role }), 200);
  }

  const catalogPath = `${org}/classification`;
  async function save(label, expectedVersion) {
    const { state } = await expectJson(call(owner, catalogPath, 'PUT', { expectedVersion, catalog: catalog(label) }), 200);
    return state;
  }
  async function publish(expectedVersion) {
    const { state } = await expectJson(call(owner, `${catalogPath}/publish`, 'POST', { expectedVersion }), 200);
    return state;
  }
  const initial = await publish((await save(teamLabel, 0)).version);
  const { board } = await expectJson(call(owner, '/api/boards', 'POST', { name: 'Tableau de recette', spaceId: space.id }), 201);
  const path = `/api/boards/${board.id}`;
  const attachments = `${path}/attachments`;
  const filePath = `${attachments}/${randomUUID()}`;
  const audit = `${org}/audit?type=board.classification.changed&affected=${board.id}`;
  const classification = `${path}/classification`;
  async function observe(actor) {
    const live = connectBoard(app.url, board.id, actor.cookie);
    sockets.push(live);
    const policy = [];
    live.socket.on('message', raw => {
      const event = JSON.parse(raw.toString());
      if (event.type.startsWith('board-classification-')) policy.push(event);
    });
    await live.open;
    const snapshot = await live.next(event => event.type === 'snapshot');
    return { live, snapshot, policy };
  }
  return { owner, editor, reader, outsider, initial, catalogPath, path, attachments, filePath, classification,
    audit, raw, call, observe, save, publish };
}

async function drain(...views) {
  await Promise.all(views.map(async ({ live }) => {
    const pong = once(live.socket, 'pong', { signal: AbortSignal.timeout(4000) });
    live.socket.ping();
    await pong;
  }));
}

async function upload(f, actor, scope, path, name, bytes) {
  const { file } = await expectJson(f.raw(actor, path, { method: 'PUT', headers: {
    'X-Canevif-Draft-Scope': scope, 'X-Canevif-File-Name': encodeURIComponent(name),
    'Content-Type': 'application/octet-stream', 'Content-Length': String(bytes.length),
  }, body: bytes }), 201);
  return file;
}

test('published replication limits protect attachment bytes and follow live board ownership without removing edit access', { timeout: 20_000 }, async t => {
  const f = await fixture(t);
  const { owner, editor, reader, outsider } = f;
  const [ownerView, editorView, readerView] = await Promise.all([owner, editor, reader].map(f.observe));
  const { draftScope: scope, revision } = editorView.snapshot;
  assert.ok(scope && ownerView.snapshot.draftScope && scope !== ownerView.snapshot.draftScope);
  assert.equal(readerView.snapshot.board.role, 'viewer');
  assert.equal(readerView.snapshot.draftScope, undefined);
  assert.deepEqual(editorView.snapshot.board.classification, teamLabel);

  const bytes = Buffer.from('Octets synthétiques d’une pièce jointe.\n');
  const name = 'Pièce de recette.txt';
  const file = await upload(f, editor, scope, f.filePath, name, bytes);
  assert.equal(file.name, name);
  const videoBytes = await readFile(videoFixture);
  const video = await upload(f, editor, scope, `${f.attachments}/${randomUUID()}`, 'Vidéo de recette.webm', videoBytes);
  assert.equal(video.mediaType, 'video/webm');
  const captionsPath = `${f.path}/attachment-transcripts/${video.id}`;
  const cues = [{ startMs: 0, endMs: 350, text: 'Sous-titres synthétiques de la vidéo.' }];
  const mutateCaptions = (method, body) => f.raw(editor, captionsPath, { method, headers: {
    'X-Canevif-Draft-Scope': scope, 'If-Match': `"${video.version}"`, 'Content-Type': 'application/json',
  }, body: JSON.stringify(body) });
  const saved = await expectJson(mutateCaptions('PUT', { expectedVersion: null, cues }), 200);
  assert.equal(saved.changed, true);
  assert.deepEqual(saved.transcript.cues, cues);
  async function captions(actor) {
    assert.deepEqual(await expectJson(f.raw(actor, captionsPath), 200), { transcript: saved.transcript });
  }
  async function captionsDenied(actor, status = 403, code = 'board_replication_restricted') {
    const error = await expectJson(f.raw(actor, captionsPath), status, code);
    assert.deepEqual(Object.keys(error).sort(), ['code', 'message']);
    assert.equal(error.message.includes(cues[0].text), false);
  }
  async function readable(actor) {
    const response = await f.raw(actor, f.filePath);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('content-length'), String(bytes.length));
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
    const head = await f.raw(actor, f.filePath, { method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.equal(head.headers.get('content-length'), String(bytes.length));
    assert.equal((await head.arrayBuffer()).byteLength, 0);
  }
  async function denied(actor, status, code) {
    await expectJson(f.raw(actor, f.filePath), status, code);
    const head = await f.raw(actor, f.filePath, { method: 'HEAD' });
    assert.equal(head.status, status);
    assert.equal(head.headers.get('content-disposition'), null);
    assert.equal((await head.arrayBuffer()).byteLength, 0);
  }

  await Promise.all([readable(editor), captions(editor), captions(reader)]);
  const initial = (await expectJson(f.call(editor, f.classification), 200)).classification;
  const draft = await f.save(restrictedLabel, f.initial.version);
  assert.deepEqual(draft.draft, catalog(restrictedLabel));
  assert.deepEqual(draft.published, catalog(teamLabel));
  await expectJson(f.call(editor, f.catalogPath), 403);
  assert.deepEqual((await expectJson(f.call(editor, f.classification), 200)).classification, initial);
  assert.deepEqual((await expectJson(f.call(reader, f.path), 200)).board.classification, teamLabel);
  await Promise.all([readable(editor), readable(reader), captions(editor), captions(reader)]);
  await drain(ownerView, editorView, readerView);
  assert.ok([ownerView, editorView, readerView].every(view => view.policy.length === 0));

  const published = await f.publish(draft.version);
  assert.equal(published.publishedVersion, f.initial.publishedVersion + 1);
  const update = { type: 'board-classification-invalidated', label: restrictedLabel };
  for (const view of [ownerView, editorView, readerView]) {
    assert.deepEqual(await view.live.next(event => event.type === update.type), update);
  }
  await readable(owner);
  await denied(editor, 403, 'board_replication_restricted');
  await denied(reader, 403, 'board_replication_restricted');
  await denied(outsider, 404, 'board_not_found');
  await Promise.all([captions(owner), captionsDenied(editor), captionsDenied(reader), captionsDenied(outsider, 404, 'board_not_found')]);
  await expectJson(mutateCaptions('PUT', { expectedVersion: null, cues }), 403, 'board_replication_restricted');
  await expectJson(mutateCaptions('DELETE', { expectedVersion: saved.transcript.version }), 403, 'board_replication_restricted');
  await expectJson(f.raw(editor, f.filePath, { headers: { 'X-Canevif-Account': owner.id } }), 403, 'attachment_account_changed');
  for (const actor of [editor, reader]) {
    assert.deepEqual(new Set((await expectJson(f.raw(actor, f.attachments), 200)).files), new Set([file, video]));
  }

  const object = { id: randomUUID(), type: 'sticky', text: 'Modification autorisée', x: 14, y: 12, w: 120, h: 80 };
  const op = { id: randomUUID(), kind: 'create', object };
  editorView.live.send({ type: 'op', op, draftScope: scope });
  const committed = await readerView.live.next(event => event.type === 'op' && event.op?.id === op.id);
  assert.equal(committed.revision, revision + 1);
  assert.equal(committed.userId, editor.id);
  assert.deepEqual((await expectJson(f.call(reader, f.path), 200)).objects, [object]);

  const before = (await expectJson(f.call(editor, f.classification), 200)).classification;
  assert.deepEqual(before, { ...initial, catalogVersion: published.publishedVersion, labels: [openLabel, restrictedLabel] });
  const auditBefore = await expectJson(f.call(owner, f.audit), 200);
  const assign = (actor, labelId, draftScope, reason) => f.call(actor, f.classification, 'PUT', {
    expectedVersion: before.version, catalogVersion: before.catalogVersion, labelId, draftScope, reason,
  });
  for (const target of [openLabel.id, null]) {
    await expectJson(assign(editor, target, scope, 'Justification synthétique de la demande.'), 403, 'classification_replication_protected');
  }
  assert.deepEqual(await expectJson(f.call(owner, f.classification), 200), { classification: before, canAnalyzeDiscovery: true });
  assert.deepEqual(await expectJson(f.call(owner, f.audit), 200), auditBefore);
  await drain(ownerView, editorView, readerView);
  assert.ok([ownerView, editorView, readerView].every(view => view.policy.length === 1));

  const transferred = await expectJson(f.call(owner, `${f.path}/ownership`, 'POST', { userId: editor.id }), 200);
  assert.equal(transferred.board.ownerId, editor.id);
  const formerOwner = await ownerView.live.next(event => event.type === 'snapshot' && event.board.role === 'editor');
  const newOwner = await editorView.live.next(event => event.type === 'snapshot' && event.board.role === 'owner');
  assert.equal(newOwner.revision, revision + 1);
  assert.equal(formerOwner.draftScope, ownerView.snapshot.draftScope);
  assert.equal(newOwner.draftScope, scope);
  assert.deepEqual(newOwner.board.classification, restrictedLabel);
  await denied(owner, 403, 'board_replication_restricted');
  await denied(reader, 403, 'board_replication_restricted');
  await readable(editor);
  await Promise.all([captions(editor), captionsDenied(owner), captionsDenied(reader)]);
  await expectJson(assign(owner, openLabel.id, formerOwner.draftScope, 'Demande de l’ancien propriétaire.'), 403, 'classification_replication_protected');

  const reason = 'Le nouveau propriétaire autorise la lecture des fichiers.';
  const lowered = (await expectJson(assign(editor, openLabel.id, newOwner.draftScope, reason), 200)).classification;
  assert.deepEqual(lowered, { ...before, version: before.version + 1, labelId: openLabel.id });
  const changed = { type: 'board-classification-changed', label: openLabel };
  assert.deepEqual(await readerView.live.next(event => event.type === changed.type), changed);
  await Promise.all([readable(owner), readable(editor), readable(reader), captions(owner), captions(editor), captions(reader)]);
  await denied(outsider, 404, 'board_not_found');
  await captionsDenied(outsider, 404, 'board_not_found');
  const { events } = await expectJson(f.call(owner, f.audit), 200);
  assert.equal(events.length, auditBefore.events.length + 1);
  assert.equal(events[0].actorId, editor.id);
  assert.equal(events[0].classification.reason, reason);
  assert.equal((await expectJson(f.call(reader, f.path), 200)).revision, revision + 1);
});

test('publication revokes a transcription already admitted for an editor and withholds its result', { timeout: 14_000 }, async t => {
  const results = { language: 'fr', cues: [{ startMs: 0, endMs: 350, text: 'Résultat synthétique en cours de génération.' }] };
  const jobs = new EventEmitter();
  const active = new Set();
  let starts = 0;
  const worker = {
    enabled: true,
    transcribe(loadBytes, mediaType, signal) {
      starts++;
      if (starts > 1) return results;
      const completion = Promise.withResolvers();
      const finish = () => completion.resolve(results);
      // The worker can finish despite cancellation. The HTTP boundary still withholds the cues.
      active.add(finish);
      signal.addEventListener('abort', finish, { once: true });
      jobs.emit('started', { loadBytes, mediaType, signal });
      return completion.promise.finally(() => {
        signal.removeEventListener('abort', finish);
        active.delete(finish);
      });
    },
    stop() { for (const finish of active) finish(); },
  };
  const f = await fixture(t, worker);
  const { owner, editor } = f;
  const editorScope = (await expectJson(f.call(editor, f.path), 200)).draftScope;
  const ownerScope = (await expectJson(f.call(owner, f.path), 200)).draftScope;
  const video = await readFile(videoFixture);
  const { version } = await upload(f, owner, ownerScope, f.filePath, 'Vidéo à transcrire.webm', video);
  const transcribe = (actor, scope) => f.raw(actor, f.filePath, { method: 'POST', headers: {
    'X-Canevif-Draft-Scope': scope, 'If-Match': `"${version}"`, 'Content-Type': 'application/json',
  }, body: '{}' });
  const started = once(jobs, 'started', { signal: AbortSignal.timeout(4000) });
  const pending = transcribe(editor, editorScope);
  void pending.catch(() => {});
  const [job] = await started;
  assert.equal(job.mediaType, 'video/webm');
  assert.equal(job.signal.aborted, false);
  assert.deepEqual(Buffer.from(job.loadBytes()), video);
  const draft = await f.save(restrictedLabel, f.initial.version);
  await f.publish(draft.version);
  assert.throws(job.loadBytes, { code: 'board_replication_restricted' });
  const error = await expectJson(pending, 403, 'board_replication_restricted');
  assert.deepEqual(Object.keys(error).sort(), ['code', 'message']);
  assert.equal(job.signal.aborted, true);
  assert.equal(job.signal.reason.code, 'board_replication_restricted');
  await expectJson(transcribe(editor, editorScope), 403, 'board_replication_restricted');
  assert.equal(starts, 1);
  assert.deepEqual(await expectJson(transcribe(owner, ownerScope), 200), results);
  assert.equal(starts, 2);
});
