import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { request as httpRequest } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { WebSocket } from 'ws';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const hour = 60 * 60_000;
const boardRoute = id => '/api/boards/' + id;
const grantsRoute = id => boardRoute(id) + '/note-grants';
const notesRoute = id => '/api/v1/boards/' + id + '/sticky-notes';
const input = { text: 'Note automatisée — synthèse', x: -40, y: 120 };
const grantInput = { label: 'Script de suivi', lifetime: '1h' };

async function fixture(t) {
  const database = await temporaryDatabase();
  const sockets = [];
  let time = Date.now();
  let app;
  t.after(async () => {
    try { await Promise.all(sockets.map(socket => socket.close())); }
    finally { try { await app?.close(); } finally { await database.close(); } }
  });
  async function restart(enabled = true) {
    await Promise.all(sockets.splice(0).map(socket => socket.close()));
    await app?.close();
    const previous = process.env.CANEVIF_BOARD_NOTE_API;
    try {
      process.env.CANEVIF_BOARD_NOTE_API = enabled ? '1' : '';
      app = await startServer(database.path, { staticDir: null, secureCookies: false, boardNoteGrantNow: () => time });
    } finally {
      if (previous === undefined) delete process.env.CANEVIF_BOARD_NOTE_API;
      else process.env.CANEVIF_BOARD_NOTE_API = previous;
    }
  }
  await restart();
  const owner = await account(app.url, 'Propriétaire des notes');
  const viewer = await account(app.url, 'Lecteur des notes');
  const memberCall = (actor, path, options = {}) => request(app.url, path, {
    cookie: actor.cookie, ...options, headers: { 'X-Canevif-Account': actor.id, Origin: app.url, ...options.headers },
  });
  const create = async actor => {
    const result = await memberCall(actor, '/api/boards', { method: 'POST', body: { name: 'Tableau de recette' } });
    assert.equal(result.status, 201);
    return result.data.board.id;
  };
  const issue = (id, actor = owner, body = grantInput) => memberCall(actor, grantsRoute(id), { method: 'POST', body });
  async function post(id, token, key = randomUUID(), body = input, extras = {}) {
    const headers = { 'Content-Type': 'application/json',
      ...(token && { Authorization: 'Bearer ' + token }), ...(key && { 'Idempotency-Key': key }), ...extras.headers };
    const response = await fetch(app.url + (extras.path ?? notesRoute(id)), {
      method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(5000),
    });
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('set-cookie'), null);
    if (response.status === 401) assert.equal(response.headers.get('www-authenticate'), 'Bearer realm="Canevif"');
    return { status: response.status, data: await response.json() };
  }
  async function item(id, objectId, token, { method = 'GET', key, expected, body } = {}) {
    const response = await fetch(app.url + notesRoute(id) + '/' + objectId, {
      method, signal: AbortSignal.timeout(5000), headers: { Authorization: 'Bearer ' + token,
        ...(key && { 'Idempotency-Key': key }), ...(expected && { 'If-Match': expected }),
        ...(body !== undefined && { 'Content-Type': 'application/json' }) },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('set-cookie'), null);
    return { status: response.status, data: await response.json(), etag: response.headers.get('etag') };
  }
  async function open(id, actor = viewer) {
    const socket = connectBoard(app.url, id, actor.cookie);
    sockets.push(socket);
    await socket.open;
    return { socket, snapshot: await socket.next(event => event.type === 'snapshot') };
  }
  return { owner, viewer, database, memberCall, create, issue, post, item, open, restart, advance: delta => { time += delta; },
    get url() { return app.url; } };
}

test('note token availability follows the local transport on HTTP and WebSocket', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const id = await f.create(f.owner);
  const localBoard = await f.memberCall(f.owner, boardRoute(id));
  assert.equal(localBoard.status, 200);
  assert.equal(localBoard.data.boardNoteGrants, true);
  assert.equal((await f.memberCall(f.owner, grantsRoute(id))).status, 200);
  const localLive = await f.open(id, f.owner);
  assert.equal(localLive.snapshot.boardNoteGrants, true);

  const local = new URL(f.url);
  const host = 'tableau-lan.example.test:' + local.port;
  const headers = { Host: host, Origin: 'http://' + host, Cookie: f.owner.cookie, 'X-Canevif-Account': f.owner.id };
  async function getViaLanHost(path) {
    const response = await new Promise((resolve, reject) => {
      const outgoing = httpRequest(new URL(path, local), { headers, signal: AbortSignal.timeout(4_000) }, resolve);
      outgoing.once('error', reject);
      outgoing.end();
    });
    response.setEncoding('utf8');
    let body = '';
    for await (const chunk of response) body += chunk;
    return { status: response.statusCode, data: JSON.parse(body) };
  }

  const lanBoard = await getViaLanHost(boardRoute(id));
  assert.equal(lanBoard.status, 200);
  assert.equal(lanBoard.data.board.id, id);
  const lanGrants = await getViaLanHost(grantsRoute(id));
  assert.equal(lanGrants.status, 404);
  assert.equal(lanGrants.data.code, 'not_found');

  const endpoint = new URL(boardRoute(id) + '/live', local);
  endpoint.protocol = 'ws:';
  endpoint.searchParams.set('account', f.owner.id);
  const socket = new WebSocket(endpoint, { headers });
  try {
    const [frame] = await once(socket, 'message', { signal: AbortSignal.timeout(4_000) });
    const lanSnapshot = JSON.parse(frame.toString());
    assert.equal(lanSnapshot.type, 'snapshot');
    assert.equal(lanSnapshot.board.id, id);
    assert.deepEqual([lanBoard.data.boardNoteGrants, lanSnapshot.boardNoteGrants], [undefined, undefined]);
  } finally { socket.terminate(); }
});

test('the owner issues a creation-only bearer and a single canonical write reaches live readers', { timeout: 20_000 }, async t => {
  const f = await fixture(t);
  const id = await f.create(f.owner);
  const sibling = await f.create(f.owner);
  await f.memberCall(f.owner, boardRoute(id) + '/share', { method: 'POST', body: { email: f.viewer.email, role: 'viewer' } });
  assert.equal((await f.memberCall(f.owner, boardRoute(id))).data.boardNoteGrants, true);
  assert.equal((await f.memberCall(f.viewer, boardRoute(id))).data.boardNoteGrants, undefined);
  assert.equal((await f.issue(id, f.viewer)).status, 403);
  const badPin = await f.memberCall(f.owner, grantsRoute(id), { method: 'POST', body: grantInput, headers: { 'X-Canevif-Account': f.viewer.id } });
  assert.equal(badPin.data.code, 'note_grant_account_changed');
  assert.equal((await f.issue(id, f.owner, { ...grantInput, lifetime: '24h' })).status, 400);

  const created = await f.issue(id);
  assert.equal(created.status, 201);
  const { grant, token } = created.data;
  assert.ok(/^canevif_note_[a-zA-Z0-9_-]{43}$/u.test(token));
  assert.equal(Date.parse(grant.expiresAt) - Date.parse(grant.createdAt), hour);
  const listed = await f.memberCall(f.owner, grantsRoute(id));
  assert.deepEqual(listed.data, { grants: [grant] });

  const withCookie = await f.post(id, undefined, randomUUID(), input, { headers: { Cookie: f.owner.cookie } });
  assert.equal(withCookie.status, 401);
  const readerGrant = await f.memberCall(f.owner, boardRoute(id) + '/read-grants', { method: 'POST', body: grantInput });
  assert.equal(readerGrant.status, 201);
  assert.equal((await f.post(id, readerGrant.data.token)).status, 401);
  const deniedRead = await f.memberCall(f.owner, '/api/v1/boards/' + id, { headers: { Authorization: 'Bearer ' + token } });
  assert.equal(deniedRead.status, 401);
  assert.equal((await f.post(sibling, token)).status, 404);
  assert.equal((await f.post(id, token, null)).status, 400);
  assert.equal((await f.post(id, token, randomUUID(), { ...input, type: 'document' })).status, 400);
  assert.equal((await f.post(id, token, randomUUID(), { ...input, x: '10' })).status, 400);
  assert.equal((await f.post(id, token, randomUUID(), input, { headers: { Origin: 'https://other.invalid' } })).status, 403);

  const { socket, snapshot } = await f.open(id);
  assert.equal(snapshot.revision, 0);
  const key = randomUUID();
  const [first, retried] = await Promise.all([f.post(id, token, key), f.post(id, token, key.toUpperCase())]);
  assert.deepEqual([first.status, retried.status].sort(), [200, 201]);
  assert.deepEqual(first.data, retried.data);
  const event = await socket.next(event => event.type === 'op' && event.op?.object?.id === first.data.objectId);
  assert.equal(event.revision, 1);
  assert.equal(event.userId, f.owner.id);
  assert.deepEqual(event.op.object, { ...input, id: first.data.objectId, type: 'sticky', w: 160, h: 160, fill: '#ffe28a' });
  assert.equal((await f.post(id, token, key, { ...input, y: 300 })).data.code, 'note_grant_request_changed');
  const state = await f.memberCall(f.viewer, boardRoute(id));
  assert.equal(state.data.revision, 1);
  assert.deepEqual(state.data.objects, [event.op.object]);

  const sql = new DatabaseSync(f.database.path, { readOnly: true });
  try {
    assert.equal(sql.prepare('SELECT digest FROM board_note_grants WHERE id = ?').get(grant.id).digest,
      createHash('sha256').update(token).digest('hex'));
    assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM board_note_grant_receipts').get().n, 1);
  } finally { sql.close(); }

  await f.restart(false);
  assert.equal((await f.post(id, token, key)).status, 404);
  await f.restart();
  assert.deepEqual(await f.post(id, token, key), { status: 200, data: first.data });
  assert.equal((await f.memberCall(f.viewer, boardRoute(id))).data.revision, 1);
  const revoked = await f.memberCall(f.owner, grantsRoute(id) + '/' + grant.id, { method: 'DELETE' });
  assert.deepEqual(revoked.data, { revoked: true });
  assert.equal((await f.post(id, token, key)).status, 401);
});

test('moving out of an eligible lifecycle, expiry and a private workshop stop new delegated notes', { timeout: 20_000 }, async t => {
  const f = await fixture(t);
  const id = await f.create(f.owner);
  const { data: { token } } = await f.issue(id);
  const round = await f.memberCall(f.owner, boardRoute(id) + '/private-workshop', { method: 'POST', body: {
    action: 'start', anonymous: false, allowOthersToClose: false,
  } });
  assert.equal(round.status, 200);
  assert.equal((await f.post(id, token)).data.code, 'note_grant_private_round');
  await f.memberCall(f.owner, boardRoute(id) + '/archive', { method: 'POST' });
  await f.memberCall(f.owner, boardRoute(id) + '/restore', { method: 'POST' });
  assert.equal((await f.post(id, token)).status, 401);

  const pending = await f.issue(id);
  f.advance(hour);
  assert.equal((await f.post(id, pending.data.token)).status, 401);
  const listed = await f.memberCall(f.owner, grantsRoute(id));
  assert.deepEqual(listed.data, { grants: [] });
  assert.equal((await f.memberCall(f.owner, boardRoute(id))).data.revision, 0);
});

test('explicit management applies one guarded update and delete to a note from the same grant', { timeout: 20_000 }, async t => {
  const f = await fixture(t);
  const id = await f.create(f.owner);
  await f.memberCall(f.owner, boardRoute(id) + '/share', { method: 'POST', body: { email: f.viewer.email, role: 'viewer' } });
  const { data: { token: creationOnly } } = await f.issue(id);
  const managed = await f.issue(id, f.owner, { ...grantInput, label: 'Gestion des notes', scope: 'manage-created' });
  assert.equal(managed.status, 201);
  assert.equal(managed.data.grant.scope, 'manage-created');
  const { grant, token } = managed.data;
  assert.match(token, /^canevif_note_manage_[a-zA-Z0-9_-]{43}$/u);
  const ordinary = await f.post(id, creationOnly);
  assert.equal(ordinary.status, 201);
  assert.equal((await f.item(id, ordinary.data.objectId, creationOnly)).data.code, 'note_grant_scope');
  assert.equal((await f.item(id, ordinary.data.objectId, token)).status, 404);

  const created = await f.post(id, token);
  assert.equal(created.status, 201);
  const { objectId } = created.data;
  const initial = await f.item(id, objectId, token);
  assert.equal(initial.status, 200);
  assert.deepEqual(initial.data, { item: { objectId, text: input.text } });
  assert.match(initial.etag, /^"[0-9a-f]{64}"$/u);
  const attempt = { method: 'PATCH', key: randomUUID(), body: { text: 'Mise à jour du script' } };
  assert.equal((await f.item(id, objectId, token, attempt)).status, 428);

  const { socket, snapshot } = await f.open(id, f.owner);
  const { socket: recipient } = await f.open(id);
  const editorOp = { id: randomUUID(), kind: 'update', objectId, patch: { x: 140 } };
  socket.send({ type: 'op', op: editorOp, draftScope: snapshot.draftScope });
  const drag = await socket.next(event => event.op?.id === editorOp.id);
  assert.equal(drag.revision, created.data.revision + 1);
  assert.equal((await f.item(id, objectId, token, { ...attempt, expected: initial.etag })).status, 412);

  const latest = await f.item(id, objectId, token);
  assert.notEqual(latest.etag, initial.etag);
  const guarded = { ...attempt, expected: latest.etag };
  const duplicate = await Promise.all([f.item(id, objectId, token, guarded), f.item(id, objectId, token, guarded)]);
  assert.deepEqual(duplicate[0], duplicate[1]);
  const [written] = duplicate;
  assert.equal(written.status, 200);
  assert.notEqual(written.etag, latest.etag);
  assert.equal(written.data.revision, drag.revision + 1);
  const liveUpdate = await recipient.next(event => event.revision === written.data.revision);
  assert.equal(liveUpdate.op.patch.text, attempt.body.text);
  assert.equal(Object.hasOwn(liveUpdate.op, 'expectedText'), false);
  assert.equal((await f.item(id, objectId, token, { ...guarded, body: { text: 'Autre demande' } })).status, 409);

  const deletion = { method: 'DELETE', key: randomUUID(), expected: written.etag };
  const removed = await f.item(id, objectId, token, deletion);
  assert.equal(removed.status, 200);
  assert.equal(removed.data.revision, written.data.revision + 1);
  assert.deepEqual(await f.item(id, objectId, token, deletion), removed);
  const liveDelete = await recipient.next(event => event.revision === removed.data.revision);
  assert.equal(liveDelete.op.kind, 'delete');
  assert.equal(Object.hasOwn(liveDelete.op, 'expectedCreatedRevision'), false);
  const before = await f.memberCall(f.owner, boardRoute(id));
  assert.deepEqual(before.data.objects.map(item => item.id), [ordinary.data.objectId]);

  assert.deepEqual((await f.memberCall(f.owner, grantsRoute(id) + '/' + grant.id, { method: 'DELETE' })).data, { revoked: true });
  assert.equal((await f.item(id, objectId, token, deletion)).status, 401);
});

test('note management respects a lock, a private round and a new generation of the same item', { timeout: 20_000 }, async t => {
  const f = await fixture(t);
  const id = await f.create(f.owner);
  const { data: { token } } = await f.issue(id, f.owner, { ...grantInput, scope: 'manage-created' });
  const { data: { objectId } } = await f.post(id, token);
  const { socket, snapshot } = await f.open(id, f.owner);
  const object = snapshot.objects.find(candidate => candidate.id === objectId);
  assert.ok(object);
  async function send(operation) {
    const op = { id: randomUUID(), ...operation };
    socket.send({ type: 'op', op, draftScope: snapshot.draftScope });
    const commit = await socket.next(event => (event.op?.id ?? event.opId) === op.id);
    assert.equal(commit.type, 'op', commit.code);
  }
  await send({ kind: 'update', objectId, patch: { locked: true } });
  const locked = await f.item(id, objectId, token);
  const change = { method: 'PATCH', key: randomUUID(), body: { text: 'Tentative de mise à jour' } };
  assert.equal((await f.item(id, objectId, token, { ...change, expected: locked.etag })).data.code, 'object_locked');
  await send({ kind: 'update', objectId, patch: { locked: false } });
  const round = await f.memberCall(f.owner, boardRoute(id) + '/private-workshop', { method: 'POST', body: {
    action: 'start', anonymous: false, allowOthersToClose: false,
  } });
  assert.equal(round.status, 200);
  const unlocked = await f.item(id, objectId, token);
  assert.equal((await f.item(id, objectId, token, { ...change, expected: unlocked.etag })).data.code, 'note_grant_private_round');
  await send({ kind: 'delete', objectId });
  await send({ kind: 'create', object });
  assert.equal((await f.item(id, objectId, token)).status, 404);
  assert.equal((await f.memberCall(f.owner, boardRoute(id))).data.objects[0].id, objectId);
});

test('a script removes its note from a grid area, and the grid closes up in the same transaction', { timeout: 20_000 }, async t => {
  const f = await fixture(t);
  const id = await f.create(f.owner);
  const { data: { token } } = await f.issue(id, f.owner, { ...grantInput, scope: 'manage-created' });
  const [first, second] = [(await f.post(id, token)).data.objectId, (await f.post(id, token)).data.objectId];
  const scene = async () => (await f.memberCall(f.owner, boardRoute(id))).data;
  const { objects, draftScope, revision } = await scene();
  const organized = await f.memberCall(f.owner, boardRoute(id) + '/grid-areas', { method: 'POST', body: {
    id: randomUUID(), draftScope, observedRevision: revision, areas: [{ id: 'grille', expected: null, next: { x: 0, y: 0, w: 400, text: '', noteIds: [first, second] } }],
    notes: objects.map(({ id: noteId, x, y, w, h }) => ({ id: noteId, expected: { x, y, w, h, parentId: null } })) } });
  assert.equal(organized.status, 200, JSON.stringify(organized.data));
  const { socket } = await f.open(id, f.owner);
  const place = (await scene()).objects.find(object => object.id === first);
  const { etag } = await f.item(id, first, token);
  const removed = await f.item(id, first, token, { method: 'DELETE', key: randomUUID(), expected: etag });
  assert.equal(removed.status, 200, JSON.stringify(removed.data));
  const after = await scene();
  assert.deepEqual(after.objects.find(object => object.id === 'grille').gridArea.noteIds, [second]);
  const { x, y } = after.objects.find(object => object.id === second);
  assert.deepEqual({ x, y }, { x: place.x, y: place.y });
  await socket.next(event => event.revision === after.revision);
  assert.ok(after.revision > removed.data.revision, 'le rangement suit la suppression');
});
