import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { get as httpGet } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { createCanevifServer } from '../../server/index.mjs';
import { createObjectActivityRateLimit } from '../../server/object-activity.mjs';
import { account, connectBoard, request, temporaryDatabase } from './support.mjs';

const note = { id: 'target', type: 'sticky', text: 'Contenu confidentiel de recette', x: -100, y: -50, w: 200, h: 100 };
const other = { ...note, id: 'other', text: 'Autre note de recette', x: 300 };

async function startService(dbPath) {
  const app = createCanevifServer({ dbPath, authRateLimit: false, staticDir: null });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  return { ...app, url: `http://127.0.0.1:${app.server.address().port}` };
}

async function fixture(t) {
  const db = await temporaryDatabase();
  let app = await startService(db.path);
  const sockets = new Set();
  async function stop() {
    await Promise.all([...sockets].map(socket => socket.close()));
    sockets.clear();
    await app?.close();
    app = undefined;
  }
  t.after(async () => { try { await stop(); } finally { await db.close(); } });
  const [owner, editor, viewer, outsider] = await Promise.all(['Lou Origine', 'Camille Auteur', 'Sami Lecture', 'Alex Extérieur'].map(name => account(app.url, name)));
  const call = (actor, path, method = 'GET', body, headers = { 'X-Canevif-Account': actor?.id }) => request(app.url, path,
    { cookie: actor?.cookie, method, body, headers: actor ? headers : {} });
  const imported = await call(owner, '/api/boards/import', 'POST', { name: 'Activité ciblée', objects: [note, other] });
  assert.equal(imported.status, 201);
  const { id } = imported.data.board;
  const path = `/api/boards/${id}`;
  for (const [member, role] of [[editor, 'editor'], [viewer, 'viewer']]) {
    assert.equal((await call(owner, path + '/share', 'POST', { email: member.email, role })).status, 200);
  }
  async function open(actor, capable = true, features = []) {
    const socket = connectBoard(app.url, id, actor.cookie, [['account', actor.id], ...(capable ? [['objectActivity', '1']] : []), ...features]);
    sockets.add(socket);
    await socket.open;
    const snapshot = await socket.next(message => message.type === 'snapshot');
    return { socket, snapshot };
  }
  async function edit(writer, operation) {
    const op = { id: randomUUID(), ...operation };
    writer.socket.send({ type: 'op', draftScope: writer.snapshot.draftScope, op });
    const result = await writer.socket.next(message => message.op?.id === op.id || message.opId === op.id);
    assert.equal(result.type, 'op', result.message);
    return result.revision;
  }
  return { db, id, owner, editor, viewer, outsider, path, call, open, edit,
    read: (actor, objectId, revision, page = '') => call(actor, `${path}/object-history/${objectId}?observedRevision=${revision}${page}`),
    stop, restart: async () => { app = await startService(db.path); }, drain: () => app.drain(), url: () => app.url };
}

test('object history is negotiated, reader scoped, anonymous when required and limited to the current object incarnation', async t => {
  const f = await fixture(t);
  const [owner, editor, old] = await Promise.all([f.open(f.owner), f.open(f.editor), f.open(f.viewer, false)]);
  assert.equal(owner.snapshot.objectActivity, true);
  assert.equal(old.snapshot.objectActivity, undefined);
  const initial = await f.read(f.viewer, note.id, 0);
  assert.equal(initial.status, 200);
  assert.ok(initial.data.createdRevision < 0, 'imported notes keep their original negative generation');
  assert.deepEqual(initial.data.history, []);
  const first = await f.edit(editor, { kind: 'update', objectId: note.id, patch: { x: 20 } });
  const second = await f.edit(owner, { kind: 'update', objectId: other.id, patch: { text: 'Autre activité' } });
  const last = await f.edit(owner, { kind: 'update', objectId: note.id, patch: { text: 'Libellé modifié' } });
  const result = await f.read(f.viewer, note.id, last);
  assert.equal(result.status, 200, JSON.stringify(result.data));
  assert.deepEqual(result.data.history.map(({ revision, kind, authorName }) => [revision, kind, authorName]),
    [[last, 'update', f.owner.name], [first, 'update', f.editor.name]]);
  assert.equal(result.data.scope, 'object-activity-v1');
  assert.equal(result.data.objectId, note.id);
  assert.equal(result.data.nextBefore, null);
  assert.doesNotMatch(JSON.stringify(result.data), /Libellé modifié|Autre activité|userId|restorable|payload/);
  assert.deepEqual((await f.read(f.viewer, note.id, second)).data.history.map(entry => entry.revision), [first]);
  assert.equal((await f.read(f.outsider, note.id, last)).status, 404);
  assert.equal((await f.read(undefined, note.id, last)).status, 401);
  assert.equal((await f.call(f.viewer, `${f.path}/object-history/${note.id}?observedRevision=${last}`, 'GET', undefined,
    { 'X-Canevif-Account': f.owner.id })).status, 403);
  assert.equal((await f.read(f.viewer, note.id, last + 1)).status, 409);
  assert.equal((await f.read(f.viewer, note.id, last, '&before=1')).status, 400);
  assert.equal((await f.read(f.viewer, note.id, last, '&arbitrary=1')).status, 400);
  const hidden = await f.edit(owner, { kind: 'update', objectId: note.id, patch: { opacity: 0 } });
  assert.equal((await f.read(f.viewer, note.id, hidden)).status, 409);
  const restored = await f.edit(owner, { kind: 'update', objectId: note.id, patch: { opacity: 1 } });
  assert.equal((await f.read(f.viewer, note.id, restored)).status, 200);
  const deleted = await f.edit(owner, { kind: 'delete', objectId: note.id });
  assert.equal((await f.read(f.viewer, note.id, deleted)).status, 409);
  const replacement = await f.edit(owner, { kind: 'create', object: { ...note, text: 'Nouvelle incarnation' } });
  assert.equal((await f.read(f.viewer, note.id, restored)).status, 409);
  const fresh = await f.read(f.viewer, note.id, replacement);
  assert.equal(fresh.data.createdRevision, replacement);
  assert.deepEqual(fresh.data.history.map(entry => entry.revision), [replacement]);

  const target = await f.call(f.owner, '/api/boards/import', 'POST', { name: 'Source distincte', objects: [{ ...other, id: 'source' }] });
  const link = await f.call(f.owner, f.path + '/synced-copies', 'POST', {
    id: randomUUID(), sourceBoardId: target.data.board.id, sourceObjectId: 'source', draftScope: owner.snapshot.draftScope, x: 150, y: 120,
  });
  assert.equal(link.status, 201, JSON.stringify(link.data));
  const snapshot = (await f.call(f.owner, f.path)).data;
  assert.equal((await f.read(f.viewer, link.data.copyId, snapshot.revision)).status, 409);
  const card = { id: randomUUID(), type: 'card', text: 'Carte originale', x: 100, y: 200, w: 240, h: 140 };
  await f.edit(owner, { kind: 'create', object: card });
  const mirror = { id: randomUUID(), type: 'card', cardMirrorOf: card.id, x: -300, y: 200, w: 240, h: 140 };
  const mirrorRevision = await f.edit(owner, { kind: 'create', object: mirror });
  assert.equal((await f.read(f.viewer, mirror.id, mirrorRevision)).status, 409);
  assert.equal((await f.read(f.viewer, card.id, mirrorRevision)).status, 200);
  const bounds = f.path + '/appearance/canvas-bounds';
  assert.equal((await f.call(f.owner, bounds, 'PATCH', { draftScope: owner.snapshot.draftScope, expectedVersion: 0, bounds: { width: 320, height: 320 } })).status, 200);
  assert.equal((await f.read(f.viewer, other.id, mirrorRevision)).status, 409);
  assert.equal((await f.read(f.viewer, note.id, mirrorRevision)).status, 200);
  assert.equal((await f.call(f.owner, bounds, 'PATCH', { draftScope: owner.snapshot.draftScope, expectedVersion: 1, bounds: null })).status, 200);

  const workshop = f.path + '/private-workshop';
  const started = await f.call(f.owner, workshop, 'POST', { action: 'start', anonymous: true, allowOthersToClose: false });
  assert.equal(started.status, 200);
  const roundId = started.data.round.id;
  assert.equal((await f.read(f.viewer, note.id, snapshot.revision)).status, 409);
  assert.equal((await f.call(f.editor, workshop, 'POST', { action: 'save-note', roundId, noteId: 'private-note', text: 'Contribution anonyme', x: 0, y: 0 })).status, 200);
  assert.equal((await f.call(f.owner, workshop, 'POST', { action: 'close', roundId })).status, 200);
  const published = (await f.call(f.viewer, f.path)).data;
  const anonymous = published.objects.find(object => object.text === 'Contribution anonyme');
  const activity = await f.read(f.viewer, anonymous.id, published.revision);
  assert.equal(activity.status, 200);
  assert.equal(activity.data.history[0].authorName, 'Participant anonyme');
  assert.doesNotMatch(JSON.stringify(activity.data), new RegExp(`${f.editor.id}|${f.editor.name}|Contribution anonyme`));
  assert.equal((await f.call(f.owner, `${f.path}/share?email=${encodeURIComponent(f.viewer.email)}`, 'DELETE')).status, 200);
  assert.equal((await f.read(f.viewer, anonymous.id, published.revision)).status, 404);
});

test('activity paginates sparse ranges and full pages without gaps, exposing only visitor pseudonyms', async t => {
  const f = await fixture(t);
  const initial = await f.read(f.viewer, note.id, 0);
  await f.stop();
  const db = new DatabaseSync(f.db.path);
  try {
    db.exec('BEGIN IMMEDIATE');
    const member = db.prepare('INSERT INTO board_operations (board_id, revision, user_id, operation_id, payload, created_at) VALUES (?, ?, ?, ?, ?, ?)');
    const visitor = db.prepare(`INSERT INTO board_visitor_operations (board_id, revision, author_id, operation_id, request_digest,
      object_id, created_revision, payload, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (let revision = 1; revision <= 4106; revision++) {
      const objectId = revision <= 55 || revision === 4106 ? note.id : other.id;
      const op = { id: randomUUID(), kind: 'update', objectId, patch: { x: revision % 301 } };
      const time = new Date(1700000000000 + revision * 1000).toISOString();
      if (revision === 33) visitor.run(f.id, revision, 'guest-identity-private', op.id, 'digest', objectId, initial.data.createdRevision,
        JSON.stringify({ ...op, visitorHistoryAction: 'undo' }), time);
      else member.run(f.id, revision, f.owner.id, op.id, JSON.stringify(op), time);
    }
    db.prepare('UPDATE boards SET revision = 4106 WHERE id = ?').run(f.id);
    db.exec('COMMIT');
  } finally { db.close(); }
  await f.restart();
  let page = (await f.read(f.viewer, note.id, 4106)).data;
  assert.deepEqual(page.history.map(entry => entry.revision), [4106]);
  assert.equal(page.nextBefore, 2107);
  const next = async previous => {
    const response = await f.read(f.viewer, note.id, 4106, `&before=${previous.nextBefore}&createdRevision=${previous.createdRevision}`);
    assert.equal(response.status, 200, JSON.stringify(response.data));
    return response.data;
  };
  page = await next(page);
  assert.deepEqual(page.history, []);
  assert.equal(page.nextBefore, 107);
  page = await next(page);
  assert.deepEqual(page.history.map(entry => entry.revision), Array.from({ length: 50 }, (_, index) => 55 - index));
  assert.equal(page.nextBefore, 6);
  const visitor = page.history.find(entry => entry.revision === 33);
  assert.equal(visitor.authorKind, 'visitor');
  assert.equal(visitor.authorName, 'Visiteur GUEST-ID');
  assert.equal(visitor.visitorHistoryAction, 'undo');
  assert.doesNotMatch(JSON.stringify(page), /guest-identity-private|userId/);
  assert.equal((await f.read(f.viewer, note.id, 4106, `&before=6&createdRevision=${page.createdRevision - 1}`)).status, 409);
  page = await next(page);
  assert.deepEqual(page.history.map(entry => entry.revision), [5, 4, 3, 2, 1]);
  assert.equal(page.nextBefore, null);
});

test('object history has a dedicated per-account quota and a global burst limit', () => {
  let time = 0;
  const take = createObjectActivityRateLimit({ now: () => time });
  for (let index = 0; index < 24; index++) take(`account-${index}`);
  assert.throws(() => take('new-account'), { status: 429, code: 'rate_limited' });
  time += 250;
  take('new-account');
  assert.throws(() => take('another-account'), { status: 429, code: 'rate_limited' });
  for (let index = 0; index < 30; index++) {
    time += 1000;
    take('repeated-account');
  }
  assert.throws(() => take('repeated-account'), { status: 429, code: 'rate_limited' });
  take('independent-account');
  time += 60_000;
  take('repeated-account');
});

test('excessive HTTP reads return 429 without returning or disabling the global history', async t => {
  const f = await fixture(t);
  const results = await Promise.all(Array.from({ length: 40 }, () => f.read(f.viewer, note.id, 0)));
  const accepted = results.filter(result => result.status === 200);
  const denied = results.filter(result => result.status === 429);
  assert.ok(accepted.length > 0 && accepted.length <= 30);
  assert.ok(denied.length > 0);
  assert.equal(accepted.length + denied.length, results.length);
  for (const result of denied) {
    assert.equal(result.data.code, 'rate_limited');
    assert.equal(Object.hasOwn(result.data, 'history'), false);
  }
  assert.equal((await f.call(f.viewer, f.path + '/history')).status, 200);
});

test('live presentation and breakout restrictions end on the service drain, while private workshop data remains protected', async t => {
  const f = await fixture(t);
  const owner = await f.open(f.owner, true, [['presentationVeil', '1']]);
  const frames = [0, 1].map(index => ({ id: randomUUID(), type: 'frame', text: `Groupe ${index + 1}`, x: -300 + index * 700, y: -250, w: 600, h: 500 }));
  let revision;
  for (const object of frames) revision = await f.edit(owner, { kind: 'create', object });
  const draftScope = owner.snapshot.draftScope;
  owner.socket.send({ type: 'breakout-start', draftScope, rooms: frames.map(frame => ({ frameId: frame.id, name: frame.text })), assignments: [] });
  const { session } = await owner.socket.next(event => event.type === 'breakout-state' && event.session !== null);
  assert.equal((await f.read(f.viewer, note.id, revision)).status, 409);
  owner.socket.send({ type: 'breakout-stop', draftScope, id: session.id });
  await owner.socket.next(event => event.type === 'breakout-state' && event.session === null);
  assert.equal((await f.read(f.viewer, note.id, revision)).status, 200);
  owner.socket.send({ type: 'shared-presentation-start', draftScope });
  await owner.socket.next(event => event.type === 'shared-presentation' && event.presentation !== null);
  assert.equal((await f.read(f.viewer, note.id, revision)).status, 409);
  await f.drain();
  // Use a new TCP connection, as drain closes the fetch pool's idle keep-alive sockets.
  const freshRead = () => new Promise((resolve, reject) => {
    const url = `${f.url()}${f.path}/object-history/${note.id}?observedRevision=${revision}`;
    httpGet(url, { agent: false, headers: { Cookie: f.viewer.cookie, 'X-Canevif-Account': f.viewer.id } }, response => {
      response.resume();
      response.once('end', () => resolve(response.statusCode));
    }).once('error', reject);
  });
  assert.equal(await freshRead(), 503);
  await f.stop();
  await f.restart();
  // The host connection was ended by drain, so the presentation has ended too.
  assert.equal(await freshRead(), 200);
  const oldWorkshop = f.path + '/private-workshop';
  const started = await f.call(f.owner, oldWorkshop, 'POST', { action: 'start', anonymous: true, allowOthersToClose: false });
  assert.equal(started.status, 200);
  await f.drain();
  await f.stop();
  await f.restart();
  const protectedResult = await f.read(f.viewer, note.id, revision);
  assert.equal(protectedResult.status, 409);
  assert.equal(protectedResult.data.code, 'object_activity_unavailable');
  assert.equal((await f.call(f.owner, oldWorkshop, 'POST', { action: 'close', roundId: started.data.round.id })).status, 200);
  assert.equal((await f.read(f.viewer, note.id, revision)).status, 200);
});

test('the exact predecessor serves its global history and never a targeted response', { skip: !process.env.CANEVIF_OBJECT_ACTIVITY_PREVIOUS }, async t => {
  const f = await fixture(t);
  await f.stop();
  const { createCanevifServer } = await import(pathToFileURL(process.env.CANEVIF_OBJECT_ACTIVITY_PREVIOUS).href);
  const app = createCanevifServer({ dbPath: f.db.path, authRateLimit: false, staticDir: null });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const url = `http://127.0.0.1:${app.server.address().port}`;
  const socket = connectBoard(url, f.id, f.viewer.cookie, [['account', f.viewer.id], ['objectActivity', '1']]);
  try {
    await socket.open;
    assert.equal((await socket.next(message => message.type === 'snapshot')).objectActivity, undefined);
    const headers = { 'X-Canevif-Account': f.viewer.id };
    assert.equal((await request(url, `${f.path}/object-history/${note.id}?observedRevision=0`, { cookie: f.viewer.cookie, headers })).status, 404);
    assert.equal((await request(url, `${f.path}/history`, { cookie: f.viewer.cookie, headers })).status, 200);
  } finally { await socket.close(); await app.close(); }
});
