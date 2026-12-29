import { sealedName } from '../../server/former-name.mjs';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { request as httpRequest } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { WebSocket } from 'ws';
import { createVisitorRateLimits, visitorEntryCookies, visitorLinkOrigin, visitorSessionHash } from '../../server/visitor-links.mjs';
import { memoryLimits } from '../support/shared-state.mjs';
import { startServer, temporaryDatabase } from './support.mjs';

const origin = 'https://boards.example.test:8443';
const host = new URL(origin).host;
const environment = ['CANEVIF_PUBLIC_ORIGIN', 'CANEVIF_TRUSTED_PROXY_IPS', 'CANEVIF_VISITOR_LINKS',
  'CANEVIF_VISITOR_CONTRIBUTION',
  'CANEVIF_OIDC_ISSUER', 'CANEVIF_OIDC_CLIENT_ID', 'CANEVIF_OIDC_CLIENT_SECRET'];
const hour = 60 * 60 * 1000;
const visitorBoard = '/api/visitors/board';
const previousPenServer = process.env.CANEVIF_VISITOR_PEN_PREVIOUS_SERVER;

function read(app, path, { cookie, account, method = 'GET', body, visit, scope, linkCapacity, pen, headers: extra, requestOrigin = origin, requestHost = host } = {}) {
  const json = body === undefined ? undefined : JSON.stringify(body);
  const headers = { Host: requestHost, ...extra };
  if (requestOrigin !== null) headers.Origin = requestOrigin;
  if (cookie) headers.Cookie = cookie;
  if (account) headers['X-Canevif-Account'] = account;
  if (visit !== undefined) headers['X-Canevif-Visit'] = visit;
  if (scope !== undefined) headers['X-Canevif-Visit-Scope'] = scope;
  if (linkCapacity !== undefined) headers['X-Canevif-Visitor-Link-Capacity'] = linkCapacity;
  if (pen !== undefined) headers['X-Canevif-Visitor-Pen'] = pen;
  if (json !== undefined) Object.assign(headers, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(json) });
  return new Promise((resolve, reject) => {
    const request = httpRequest(`${app.url}${path}`, { method, headers, timeout: 5000 }, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('error', reject);
      response.on('end', () => {
        try {
          const cookies = response.headers['set-cookie'] ?? [];
          const setCookie = cookies[0];
          const raw = Buffer.concat(chunks).toString('utf8');
          resolve({ status: response.statusCode, data: raw ? JSON.parse(raw) : undefined, setCookie, cookies,
            cookie: setCookie?.split(';')[0], cache: response.headers['cache-control'] });
        } catch (error) { reject(error); }
      });
    });
    request.on('error', reject);
    request.on('timeout', () => request.destroy(new Error(`Fixture HTTP timeout ${method} ${path}`)));
    request.end(json);
  });
}

function upgrade(app, boardId, cookie, readSnapshot) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${app.url.replace(/^http/u, 'ws')}/api/boards/${boardId}/live`, {
      headers: { Host: host, Origin: origin, Cookie: cookie }, handshakeTimeout: 4000,
    });
    ws.on('error', reject);
    if (readSnapshot) {
      ws.once('message', raw => {
        try { resolve(JSON.parse(raw.toString())); } catch (error) { reject(error); }
        finally { ws.close(); }
      });
    } else ws.once('open', () => { ws.close(); resolve(101); });
    ws.once('unexpected-response', (request, response) => {
      resolve(response.statusCode);
      response.resume();
      request.destroy();
    });
  });
}

function contributionScope(app, cookie, linkId) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(app.url.replace(/^http/u, 'ws') + '/api/visitors/live', {
      headers: { Host: host, Origin: origin, Cookie: cookie }, handshakeTimeout: 4000,
    });
    const deadline = setTimeout(() => {
      ws.terminate();
      reject(new Error('Visitor scope was not received'));
    }, 5000).unref();
    ws.once('error', reject);
    ws.once('close', () => clearTimeout(deadline));
    ws.once('open', () => ws.send(JSON.stringify({ type: 'join', linkId })));
    ws.once('message', raw => {
      try {
        const { type, scope } = JSON.parse(raw.toString());
        assert.equal(type, 'ready');
        assert.match(scope, /^[a-f0-9]{64}$/u);
        resolve(scope);
      } catch (error) { reject(error); }
      finally { ws.close(); }
    });
  });
}

async function fixture(t, enabled = true, contribution = false) {
  const database = await temporaryDatabase();
  let app;
  t.after(async () => { await app?.close(); await database.close(); });

  function start(allowContribution, factory = startServer) {
    const previous = new Map(environment.map(name => [name, process.env[name]]));
    try {
      for (const name of environment) delete process.env[name];
      process.env.CANEVIF_PUBLIC_ORIGIN = origin;
      if (enabled) process.env.CANEVIF_VISITOR_LINKS = '1';
      if (allowContribution) process.env.CANEVIF_VISITOR_CONTRIBUTION = '1';
      return factory(database.path, { secureCookies: true });
    } finally {
      for (const [name, value] of previous) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }
  }

  app = await start(contribution);
  const call = (...args) => read(app, ...args);
  return {
    call, database: () => new DatabaseSync(database.path),
    upgrade: (boardId, cookie, readSnapshot = false) => upgrade(app, boardId, cookie, readSnapshot),
    contributionScope: (cookie, linkId) => contributionScope(app, cookie, linkId),
    async restart(allowContribution = contribution, factory = startServer) {
      await app.close();
      app = undefined;
      app = await start(allowContribution, factory);
    },
    async account(name) {
      const response = await call('/api/auth/register', { method: 'POST', body: { name, email: `${randomUUID()}@visitors.example.test`, password: randomUUID() } });
      assert.equal(response.status, 201);
      return { ...response.data.user, cookie: response.cookie };
    },
    async board(owner, name, options = {}) {
      const response = await call('/api/boards', { cookie: owner.cookie, method: 'POST', body: { name, ...options } });
      assert.equal(response.status, 201);
      return response.data.board;
    },
  };
}

const linkPath = boardId => `/api/boards/${boardId}/visitor-link`;
const issue = ({ call }, boardId, owner, durationHours = 1, passphrase) =>
  call(linkPath(boardId), { cookie: owner.cookie, method: 'POST', body: { durationHours, passphrase } });
const redeem = ({ call }, token, cookie, passphrase) =>
  call('/api/visitors/redeem', { method: 'POST', body: { token, passphrase }, cookie });
const guestCookieToken = cookie => cookie.split('=')[1];

async function member({ call }, owner, boardId, invitee) {
  const invited = await call(`/api/boards/${boardId}/invite`, { cookie: owner.cookie, method: 'POST', body: { role: 'viewer' } });
  assert.equal(invited.status, 201);
  const joined = await call('/api/invites/redeem', { cookie: invitee.cookie, method: 'POST', body: { token: invited.data.token } });
  assert.equal(joined.data.board.role, 'viewer');
}

test('a visitor learns nothing of a picture or a table kept private during a round, not even an outline', async t => {
  const f = await fixture(t, true, true);
  const owner = await f.account('Animatrice de recette');
  const identity = { account: owner.id, cookie: owner.cookie };
  const board = await f.board(owner, 'Atelier privé');
  const issued = await f.call(linkPath(board.id), { ...identity, method: 'POST', body: { durationHours: 1, role: 'contribute' } });
  assert.equal(issued.status, 201);
  const { cookie } = await redeem(f, issued.data.token);
  const workshop = body => f.call(`/api/boards/${board.id}/private-workshop`, { ...identity, method: 'POST', body });
  const started = await workshop({ action: 'start', anonymous: false, allowOthersToClose: false });
  assert.equal(started.status, 200);
  const roundId = started.data.round.id;
  const before = await f.call(visitorBoard, { cookie });
  assert.equal(before.status, 200);
  const url = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  for (const [noteId, object] of [['photo', { type: 'image', w: 90, h: 60, url, imageAlt: 'Quartz' }], ['grille', { type: 'table', w: 90, h: 60, text: 'canevif/table\n[["Quartz","1"],["2","3"]]' }]]) {
    assert.equal((await workshop({ action: 'save-note', roundId, noteId, text: '', x: 0, y: 0, object })).status, 200);
  }
  const { status, data } = await f.call(visitorBoard, { cookie });
  assert.equal(status, 200);
  // Seules les durées restantes peuvent changer entre deux lectures.
  assert.deepEqual(data.objects, before.data.objects);
  assert.equal(data.revision, before.data.revision);
  assert.deepEqual(Object.keys(data), Object.keys(before.data));
  assert.doesNotMatch(JSON.stringify(data), /Quartz|iVBOR|[:~]private:|outline/iu);
  for (const path of ['', '/photo']) assert.notEqual((await f.call(`/api/boards/${board.id}/private-workshop${path}`, { cookie })).status, 200);
});

test('a guest pen checks bounds and workshop policy while retaining an independent author history', async t => {
  const f = await fixture(t, true, true);
  const owner = await f.account('Membre de recette du stylo');
  const identity = { account: owner.id, cookie: owner.cookie };
  const board = await f.board(owner, 'Planche de traits visiteurs');
  const readBoard = `/api/boards/${board.id}`;
  const { draftScope } = (await f.call(readBoard, identity)).data;
  const fixed = await f.call(`${readBoard}/appearance/canvas-bounds`, { ...identity, method: 'PATCH',
    body: { expectedVersion: 0, draftScope, bounds: { width: 400, height: 400 } } });
  assert.equal(fixed.status, 200);
  const issued = await f.call(linkPath(board.id), { ...identity, method: 'POST', body: { durationHours: 1, role: 'contribute' } });
  assert.equal(issued.status, 201);
  async function openGuest() {
    const admission = await redeem(f, issued.data.token);
    assert.equal(admission.status, 200);
    return { cookie: admission.cookie, visit: issued.data.link.id, scope: await f.contributionScope(admission.cookie, issued.data.link.id), pen: '1' };
  }
  const [writer, peer] = await Promise.all([openGuest(), openGuest()]);
  for (const method of ['GET', 'PUT']) {
    const response = await f.call('/api/account/color-palette', { cookie: writer.cookie, account: owner.id, method,
      ...(method === 'PUT' && { body: { colors: ['#123456'], revision: 0 } }) });
    assert.equal(response.status, 401);
  }
  const initial = (await f.call(visitorBoard, writer)).data;
  assert.deepEqual(initial.contribution.pen, { writable: true, history: { undo: false, redo: false } });
  const stroke = { id: randomUUID(), type: 'pen', x: 79, y: 30, w: 80, h: 25, strokeWidth: 2.5, color: '#8065e9',
    points: [{ x: 0, y: 0 }, { x: 36, y: 18 }, { x: 80, y: 25 }] };
  const command = { id: randomUUID(), kind: 'create', object: stroke };
  const post = (body, actor = writer) => f.call('/api/visitors/notes', { ...actor, method: 'POST', body });
  assert.equal((await post(command, { ...writer, pen: undefined })).status, 400);
  for (const invalid of [{ points: [] }, { points: Array(1801).fill({ x: 0, y: 0 }) }, { w: 1 }, { points: [{ x: -1, y: 0 }] },
    { strokeWidth: 16 }, { url: 'https://links.example.test/piece' }]) {
    assert.equal((await post({ ...command, object: { ...stroke, ...invalid } })).status, 400);
  }
  for (const outside of [{ x: 180 }, { x: 119 }, { x: -199 }, { y: 174 }, { y: -199 },
    { x: 198.7, y: 30, w: 0, h: 0, points: [{ x: 0, y: 0 }] }]) {
    assert.equal((await post({ ...command, object: { ...stroke, ...outside } })).data.code, 'visitor_pen_bounds');
  }
  assert.equal((await f.call(visitorBoard, writer)).data.revision, initial.revision);

  const created = await post(command);
  assert.equal(created.status, 200);
  assert.equal(created.data.revision, initial.revision + 1);
  assert.deepEqual((await post(command)).data, { ...created.data, duplicate: true });
  const legacy = (await f.call(visitorBoard, { ...writer, pen: undefined })).data;
  assert.equal(Object.hasOwn(legacy.contribution, 'pen'), false);
  assert.equal(legacy.contribution.history.undo, null);
  assert.deepEqual(legacy.objects, [stroke]);
  assert.deepEqual((await f.call(readBoard, identity)).data.objects, [stroke]);
  const undo = { id: randomUUID(), kind: 'undo', objectType: 'pen', targetOperationId: command.id };
  const redo = { ...undo, id: randomUUID(), kind: 'redo' };
  assert.equal((await post(undo, peer)).status, 409);
  assert.deepEqual((await f.call(visitorBoard, writer)).data.contribution.pen.history, { undo: true, redo: false });

  const workshopPath = `${readBoard}/workshop/tools`;
  const policy = { active: true, images: true, drawing: false, expectedVersion: 0, draftScope };
  const changed = await f.call(workshopPath, { ...identity, method: 'PATCH', body: policy });
  assert.equal(changed.status, 200);
  assert.equal((await f.call(visitorBoard, writer)).data.contribution.pen.writable, false);
  assert.equal((await post({ ...command, id: randomUUID(), object: { ...stroke, id: randomUUID() } })).data.code, 'visitor_pen_unavailable');
  assert.equal((await f.call(workshopPath, { ...identity, method: 'PATCH', body: { ...policy, drawing: true, expectedVersion: 1 } })).status, 200);
  const round = await f.call(`${readBoard}/private-workshop`, { ...identity, method: 'POST',
    body: { action: 'start', anonymous: true, allowOthersToClose: false } });
  assert.equal(round.status, 200);
  assert.equal((await post(undo)).data.code, 'visitor_private_workshop');
  assert.equal((await f.call(`${readBoard}/private-workshop`, { ...identity, method: 'POST', body: { action: 'close', roundId: round.data.round.id } })).status, 200);

  assert.equal((await post(undo)).status, 200);
  assert.deepEqual((await f.call(visitorBoard, writer)).data.objects, []);
  const resizeBounds = (expectedVersion, width) => f.call(`${readBoard}/appearance/canvas-bounds`, {
    ...identity, method: 'PATCH', body: { expectedVersion, draftScope, bounds: { width, height: 400 } },
  });
  assert.equal((await resizeBounds(1, 320)).status, 200);
  assert.equal((await post(redo)).data.code, 'visitor_pen_bounds');
  assert.deepEqual((await f.call(visitorBoard, writer)).data.objects, []);
  assert.equal((await resizeBounds(2, 400)).status, 200);
  const restored = await post(redo);
  assert.equal(restored.status, 200);
  assert.ok(restored.data.createdRevision > created.data.createdRevision);
  assert.deepEqual((await f.call(visitorBoard, peer)).data.objects, [stroke]);
  assert.equal((await f.call(`${linkPath(board.id)}/${issued.data.link.id}`, { ...identity, method: 'DELETE' })).status, 200);
  assert.equal((await post(command)).status, 401);

  const readerGrant = await issue(f, board.id, owner);
  assert.equal(readerGrant.status, 201);
  const reader = await redeem(f, readerGrant.data.token);
  const readerSession = { cookie: reader.cookie, visit: readerGrant.data.link.id, pen: '1' };
  const readOnly = (await f.call(visitorBoard, readerSession)).data;
  assert.equal(Object.hasOwn(readOnly, 'contribution'), false);
  assert.deepEqual(readOnly.objects, [stroke]);
  assert.equal((await post(command, readerSession)).data.code, 'visitor_read_only');
});

test('the previous binary reads guest pen changes and the current binary resumes the original history', {
  skip: previousPenServer ? false : 'Set CANEVIF_VISITOR_PEN_PREVIOUS_SERVER to the historical server/index.mjs.',
}, async t => {
  const { createCanevifServer } = await import(pathToFileURL(previousPenServer).href);
  async function startPrevious(dbPath, options) {
    const app = createCanevifServer({ dbPath, authRateLimit: false, ...options });
    app.server.listen(0, '127.0.0.1');
    await once(app.server, 'listening');
    return { url: `http://127.0.0.1:${app.server.address().port}`, close: app.close };
  }
  const f = await fixture(t, true, true);
  const owner = await f.account('Membre de reprise du stylo');
  const board = await f.board(owner, 'Planche de reprise des traits');
  const granted = await f.call(linkPath(board.id), { account: owner.id, cookie: owner.cookie, method: 'POST',
    body: { durationHours: 1, role: 'contribute' } });
  assert.equal(granted.status, 201);
  const { link, token } = granted.data;
  async function admit() {
    const opened = await redeem(f, token);
    assert.equal(opened.status, 200);
    return { cookie: opened.cookie, visit: link.id, scope: await f.contributionScope(opened.cookie, link.id) };
  }
  const writer = { ...await admit(), pen: '1' };
  const peer = await admit();
  const readBoard = actor => f.call(visitorBoard, actor);
  const post = (actor, body) => f.call('/api/visitors/notes', { ...actor, method: 'POST', body });
  const stroke = { id: randomUUID(), type: 'pen', x: 100_000, y: -30, w: 40, h: 16,
    points: [{ x: 0, y: 0 }, { x: 40, y: 16 }], color: '#8065e9', strokeWidth: 2.5 };
  const create = { id: randomUUID(), kind: 'create', object: stroke };
  const undo = { id: randomUUID(), kind: 'undo', objectType: 'pen', targetOperationId: create.id };
  const redo = { ...undo, id: randomUUID(), kind: 'redo' };
  const created = await post(writer, create);
  assert.equal(created.status, 200);

  await f.restart(true, startPrevious);
  const visible = await readBoard(writer);
  assert.equal(visible.status, 200);
  assert.deepEqual(visible.data.objects, [stroke]);
  assert.equal(Object.hasOwn(visible.data.contribution, 'pen'), false);
  assert.deepEqual(visible.data.contribution.history, { undo: null, redo: null });
  assert.equal((await post(writer, undo)).status, 400);
  assert.equal((await readBoard(writer)).data.revision, visible.data.revision);

  await f.restart();
  assert.deepEqual((await post(writer, create)).data, { ...created.data, duplicate: true });
  const undone = await post(writer, undo);
  assert.equal(undone.status, 200);
  assert.deepEqual((await readBoard(writer)).data.objects, []);

  await f.restart(true, startPrevious);
  const absent = await readBoard(writer);
  assert.equal(absent.status, 200);
  assert.deepEqual(absent.data.objects, []);
  assert.equal(Object.hasOwn(absent.data.contribution, 'pen'), false);
  assert.deepEqual(absent.data.contribution.history, { undo: null, redo: null });
  assert.equal((await post(writer, redo)).status, 400);
  const note = { id: randomUUID(), type: 'sticky', text: 'Post-it de la version précédente', x: 0, y: 0, w: 170, h: 140 };
  const createNote = { id: randomUUID(), kind: 'create', object: note };
  assert.equal((await post(peer, createNote)).status, 200);
  assert.equal((await readBoard(peer)).data.contribution.history.undo, createNote.id);
  assert.equal((await post(peer, { id: randomUUID(), kind: 'undo', targetOperationId: createNote.id })).status, 200);
  assert.equal((await post(peer, { id: randomUUID(), kind: 'redo', targetOperationId: createNote.id })).status, 200);
  assert.deepEqual((await readBoard(writer)).data.objects, [note]);

  await f.restart();
  const resumed = await readBoard(writer);
  assert.deepEqual(resumed.data.contribution.pen.history, { undo: false, redo: true });
  assert.equal(resumed.data.contribution.history.redo, create.id);
  assert.deepEqual((await post(writer, undo)).data, { ...undone.data, duplicate: true });
  const restored = await post(writer, redo);
  assert.equal(restored.status, 200);
  assert.equal(restored.data.revision, resumed.data.revision + 1);
  assert.deepEqual((await readBoard(peer)).data.objects, [note, stroke]);
  assert.equal((await readBoard(peer)).data.contribution.history.undo, createNote.id);
  assert.deepEqual((await post(writer, redo)).data, { ...restored.data, duplicate: true });
});

test('concurrent identical visitor comment requests publish one comment and one receipt', async t => {
  const f = await fixture(t, true, true);
  const owner = await f.account('Membre de recette commentaires');
  const identity = { account: owner.id, cookie: owner.cookie };
  const note = { id: randomUUID(), type: 'sticky', text: 'Post-it de recette', x: 0, y: 0, w: 200, h: 140 };
  const imported = await f.call('/api/boards/import', {
    ...identity, method: 'POST', body: { name: 'Publication concurrente', objects: [note] },
  });
  assert.equal(imported.status, 201);
  const boardId = imported.data.board.id;
  const issued = await f.call(linkPath(boardId), {
    ...identity, method: 'POST', body: { durationHours: 1, role: 'contribute', noteComments: true },
  });
  assert.equal(issued.status, 201);
  const { link, token } = issued.data;
  const admission = await redeem(f, token);
  assert.equal(admission.status, 200);
  const visitor = { cookie: admission.cookie, visit: link.id, scope: await f.contributionScope(admission.cookie, link.id) };
  const initial = await f.call(visitorBoard, visitor);
  const { createdRevision } = initial.data.contribution.notes.find(item => item.id === note.id);
  const body = { id: randomUUID(), objectId: note.id, expectedCreatedRevision: createdRevision, text: 'Commentaire concurrent' };
  const comments = '/api/visitors/comments';
  const post = data => f.call(comments, { ...visitor, method: 'POST', body: data });

  const replies = await Promise.all([post(body), post(body)]);
  assert.deepEqual(replies.map(response => response.status).sort(), [200, 201]);
  const published = replies.find(response => response.status === 201).data;
  assert.equal(published.duplicate, false);
  assert.deepEqual(replies.find(response => response.status === 200).data, { comment: published.comment, duplicate: true });
  assert.equal((await post({ ...body, text: 'Autre contenu' })).status, 409);

  const query = new URLSearchParams({ objectId: note.id, createdRevision: String(createdRevision) });
  const page = await f.call(`${comments}?${query}`, visitor);
  assert.equal(page.status, 200);
  assert.deepEqual(page.data, { comments: [published.comment], createdRevision, nextCursor: null });
  const after = await f.call(visitorBoard, visitor);
  assert.equal(after.data.revision, initial.data.revision);
  assert.equal(after.data.version, initial.data.version);
  const memberPath = '/api/boards/' + boardId;
  const memberScene = (await f.call(memberPath, identity)).data;
  const conversion = await f.call(memberPath + '/object-conversion/' + note.id, {
    ...identity, method: 'POST', body: { requestId: randomUUID(), draftScope: memberScene.draftScope,
      observedRevision: memberScene.revision, currentObject: memberScene.objects[0], currentFormat: null, target: 'text' },
  });
  assert.equal(conversion.data.code, 'object_conversion_note_dependencies');
  assert.deepEqual((await f.call(`${comments}?${query}`, visitor)).data, page.data);
  assert.deepEqual((await f.call(memberPath, identity)).data.objects, memberScene.objects);
  const db = f.database();
  try {
    assert.equal(db.prepare('SELECT count(*) AS total FROM board_visitor_comments WHERE board_id = ?').get(boardId).total, 1);
    assert.equal(db.prepare('SELECT count(*) AS total FROM board_visitor_comment_receipts WHERE board_id = ?').get(boardId).total, 1);
  } finally { db.close(); }
});

test('visitor links require explicit secure ingress and enforce a separate bounded rate window', async () => {
  assert.equal(visitorLinkOrigin({ CANEVIF_PUBLIC_ORIGIN: origin }, true), null);
  assert.equal(visitorLinkOrigin({ CANEVIF_VISITOR_LINKS: '1', CANEVIF_PUBLIC_ORIGIN: `${origin}/` }, true), origin);
  for (const value of [undefined, origin.replace('https:', 'http:'), `${origin}/a`, `${origin}#`]) {
    assert.throws(() => visitorLinkOrigin({ CANEVIF_VISITOR_LINKS: '1', CANEVIF_PUBLIC_ORIGIN: value }, true), /canonical HTTPS public origin/u);
  }
  assert.throws(() => visitorLinkOrigin({ CANEVIF_VISITOR_LINKS: '1', CANEVIF_PUBLIC_ORIGIN: origin }, false), /secure cookies/u);
  let time = 1000;
  const rate = createVisitorRateLimits(memoryLimits(() => time), 'essai');
  for (let attempt = 0; attempt < 12; attempt++) await rate('issue', 'owner-a');
  for (let attempt = 0; attempt < 150; attempt++) await assert.rejects(rate('issue', 'owner-a'), { status: 429 });
  await rate('redeem', 'owner-a');
  await rate('issue', 'owner-b');
  time += 60_000;
  await rate('issue', 'owner-a');
});

test('disabled visitor routes do not change registered readers or board metadata', { timeout: 15_000 }, async t => {
  const fixtureData = await fixture(t, false);
  const { call } = fixtureData;
  const owner = await fixtureData.account('Lou');
  const board = await fixtureData.board(owner, 'Tableau fermé');
  const snapshot = await call(`/api/boards/${board.id}?metadata=1`, { cookie: owner.cookie });
  assert.equal(snapshot.status, 200);
  assert.equal(Object.hasOwn(snapshot.data, 'visitorLinks'), false);
  assert.equal((await issue(fixtureData, board.id, owner)).status, 404);
  assert.equal((await call(visitorBoard)).status, 404);
});

test('only an opted-in owner can issue a separately scoped contributor credential', { timeout: 15_000 }, async t => {
  const data = await fixture(t);
  const { call } = data;
  const owner = await data.account('Propriétaire');
  const reader = await data.account('Lecteur');
  const board = await data.board(owner, 'Atelier personnel');
  const endpoint = linkPath(board.id);
  const phrase = 'Phrase synthétique de recette';
  const create = (user, role) => call(endpoint, { cookie: user.cookie, method: 'POST',
    body: { durationHours: 1, passphrase: phrase, role } });
  assert.equal((await create(owner, 'contribute')).status, 404);
  await data.restart(true);
  await member(data, owner, board.id, reader);
  assert.equal((await create(reader, 'contribute')).status, 403);
  assert.equal((await create(owner, 'owner')).status, 400);
  const issued = await create(owner, 'contribute');
  assert.equal(issued.status, 201);
  const { link, token } = issued.data;
  assert.equal(link.role, 'contribute');
  assert.equal((await call(endpoint, { cookie: owner.cookie })).data.link.role, 'contribute');
  assert.equal((await redeem(data, token)).status, 401);
  const admitted = await redeem(data, token, undefined, phrase);
  assert.equal(admitted.status, 200);
  assert.equal(admitted.data.role, 'contribute');
  assert.match(guestCookieToken(admitted.cookie), /^c1\.[A-Za-z0-9_-]{43}$/u);
  assert.equal((await call(visitorBoard, { cookie: admitted.cookie, visit: link.id })).data.role, 'contribute');
  assert.equal((await call(visitorBoard, { cookie: admitted.cookie, visit: randomUUID() })).status, 401);
  assert.deepEqual((await call('/api/auth/me', { cookie: admitted.cookie })).data, { user: null });
  assert.equal(await data.upgrade(board.id, admitted.cookie), 401);

  const db = data.database();
  try {
    const stored = db.prepare('SELECT token_hash FROM board_visitor_links WHERE id = ?').get(link.id).token_hash;
    for (const domain of ['link', 'protected-link', 'contribution-link']) {
      assert.notEqual(stored, createHash('sha256').update(`${sealedName}:visitor:${domain}:${token}`).digest('hex'));
    }
  } finally { db.close(); }

  await data.restart(false);
  assert.equal((await redeem(data, token, undefined, phrase)).status, 404);
  assert.equal((await call(visitorBoard, { cookie: admitted.cookie, visit: link.id })).status, 401);
  await data.restart(true);
  const damaged = data.database();
  try {
    damaged.prepare('DELETE FROM board_visitor_link_secrets WHERE link_id = ?').run(link.id);
    assert.equal((await redeem(data, token)).status, 404);
    damaged.prepare('DELETE FROM board_visitor_contribution_links WHERE link_id = ?').run(link.id);
  }
  finally { damaged.close(); }
  assert.equal((await redeem(data, token)).status, 404);
  assert.equal((await call(visitorBoard, { cookie: admitted.cookie, visit: link.id })).status, 401);
  await data.restart(false);
  assert.equal((await call(`${endpoint}/${link.id}`, { cookie: owner.cookie, method: 'DELETE' })).status, 200);
  await data.restart(true);
  assert.equal((await redeem(data, token, undefined, phrase)).status, 404);
  const ordinary = await issue(data, board.id, owner);
  assert.equal(ordinary.status, 201);
  assert.equal(ordinary.data.link.role, undefined);
  const visit = await redeem(data, ordinary.data.token);
  assert.equal(visit.status, 200);
  assert.equal(visit.data.role, undefined);
});

test('an owner can share one projected reader board without exposing a member identity or broadening normal rights', { timeout: 20_000 }, async t => {
  const fixtureData = await fixture(t);
  const { call } = fixtureData;
  const [owner, reader] = await Promise.all([fixtureData.account('Lou'), fixtureData.account('Nour')]);
  const card = { id: 'card-one', type: 'card', x: 0, y: 0, w: 180, h: 100, text: 'Titre partagé',
    linkUrl: 'https://notes.example.test/#private-link' };
  const image = { id: 'opaque-image', type: 'image', x: 0, y: 0, w: 30, h: 40 };
  const imported = await call('/api/boards/import', { method: 'POST', cookie: owner.cookie, body: { name: 'Travail partagé', objects: [card, image] } });
  assert.equal(imported.status, 201);
  const { id } = imported.data.board;
  const path = `/api/boards/${id}`;
  await member(fixtureData, owner, id, reader);
  const db = fixtureData.database();
  try {
    db.prepare('INSERT INTO board_card_assignees (board_id, object_id, assignee_id) VALUES (?, ?, ?)').run(id, card.id, reader.id);
    db.prepare('UPDATE board_objects SET payload = ? WHERE board_id = ? AND id = ?')
      .run(JSON.stringify({ ...image, url: 'https://images.example.test/legacy?signature=fixture' }), id, image.id);
  }
  finally { db.close(); }
  const memberView = await call(path, { cookie: owner.cookie });
  assert.equal(memberView.data.visitorLinks, true);
  assert.equal(memberView.data.objects[0].cardAssigneeId, reader.id);
  assert.equal(Object.hasOwn((await call(path, { cookie: reader.cookie })).data, 'visitorLinks'), false);
  assert.equal((await fixtureData.upgrade(id, owner.cookie, true)).visitorLinks, true);
  assert.equal(Object.hasOwn(await fixtureData.upgrade(id, reader.cookie, true), 'visitorLinks'), false);
  assert.equal((await call(`${path}/comments`, { method: 'POST', cookie: owner.cookie, body: { objectId: card.id, text: 'Commentaire réservé' } })).status, 201);
  assert.equal((await issue(fixtureData, id, reader)).status, 403);
  assert.equal((await issue(fixtureData, id, owner, 1.5)).status, 400);
  assert.equal((await call(linkPath(id), { method: 'POST', cookie: owner.cookie, body: { durationHours: 1 }, requestOrigin: null })).status, 403);
  const issued = await issue(fixtureData, id, owner, 24);
  assert.equal(issued.status, 201);
  assert.equal(issued.cache, 'no-store');
  const { link, token } = issued.data;
  assert.match(token, /^[A-Za-z0-9_-]{43}$/u);
  assert.equal(Date.parse(link.expiresAt) - Date.parse(link.createdAt), 24 * hour);
  assert.deepEqual((await call(linkPath(id), { cookie: owner.cookie })).data, { link, token });
  assert.equal((await issue(fixtureData, id, owner)).data.code, 'visitor_link_exists');
  assert.equal((await call('/api/visitors/redeem', { method: 'POST', body: { token }, requestOrigin: null })).status, 403);
  assert.equal((await call('/api/visitors/redeem', { method: 'POST', body: { token }, requestOrigin: 'https://other.example.test' })).status, 403);
  assert.equal((await redeem(fixtureData, 'A'.repeat(43))).data.code, 'visitor_link_unavailable');

  const acquired = await redeem(fixtureData, token, owner.cookie);
  assert.equal(acquired.status, 200);
  assert.deepEqual(acquired.data, { linkId: link.id, expiresAt: link.expiresAt });
  assert.match(acquired.setCookie, /^__Host-canevif_visitor=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Strict; Secure; Max-Age=\d+$/u);
  assert.equal((await redeem(fixtureData, token, acquired.cookie)).setCookie, undefined);
  const guest = { cookie: acquired.cookie };
  const visible = await call(visitorBoard, guest);
  assert.equal(visible.cache, 'no-store');
  assert.equal(visible.status, 200);
  assert.deepEqual(visible.data.board, { id, name: 'Travail partagé', background: 'mist' });
  assert.equal(visible.data.startView, null);
  assert.deepEqual(visible.data.objects, [{ id: card.id, type: 'card', x: 0, y: 0, w: 180, h: 100, text: card.text }, image]);
  assert.deepEqual(Object.keys(visible.data).sort(), ['board', 'expiresAt', 'linkId', 'objects', 'revision', 'startView', 'version']);
  assert.equal(visible.data.linkId, link.id);
  assert.equal((await call('/api/auth/me', guest)).data.user, null);
  assert.equal((await call('/api/auth/me', { cookie: `${owner.cookie}; ${acquired.cookie}` })).data.user.id, owner.id);
  for (const protectedPath of [path, '/api/boards', '/api/organizations', '/api/notifications', `${path}/versions`, `${path}/private-workshop`,
    `${path}/preview`, `/api/organizations/${randomUUID()}/overview`]) {
    assert.equal((await call(protectedPath, guest)).status, 401);
  }
  assert.equal((await call(`${visitorBoard}?board=other`, guest)).status, 400);
  assert.equal((await call(visitorBoard, { cookie: `${acquired.cookie}; ${acquired.cookie}` })).status, 401);
  assert.equal(await fixtureData.upgrade(id, acquired.cookie), 401);
  assert.deepEqual((await call(`${visitorBoard}?version=${visible.data.version}`, { ...guest, visit: link.id })).data,
    { unchanged: true, linkId: link.id, version: visible.data.version, expiresAt: link.expiresAt });

  const startView = { x: 20, y: 5, zoom: 1.2 };
  assert.equal((await call(`${path}/start-view`, { cookie: owner.cookie, method: 'PUT', body: startView })).status, 200);
  const updated = (await call(`${visitorBoard}?version=${visible.data.version}`, guest)).data;
  assert.notEqual(updated.version, visible.data.version);
  assert.equal(updated.revision, visible.data.revision);
  assert.deepEqual(updated.startView, startView);
  await fixtureData.restart();
  assert.equal((await call(visitorBoard, guest)).data.version, updated.version);

  const persisted = fixtureData.database();
  try {
    const rawSession = guestCookieToken(acquired.cookie);
    const digest = (domain, raw) => createHash('sha256').update(`${sealedName}:visitor:${domain}:`).update(raw).digest('hex');
    assert.equal(persisted.prepare('SELECT token_hash FROM board_visitor_links WHERE id = ?').get(link.id).token_hash, digest('link', token));
    assert.equal(persisted.prepare('SELECT token_hash FROM board_visitor_sessions WHERE link_id = ?').get(link.id).token_hash, digest('session', rawSession));
    assert.equal(persisted.prepare('SELECT count(*) AS count FROM users').get().count, 2);
    assert.equal(persisted.prepare('SELECT count(*) AS count FROM board_members WHERE board_id = ?').get(id).count, 2);
  } finally { persisted.close(); }

  const removed = await call(`${linkPath(id)}/${link.id}`, { method: 'DELETE', cookie: owner.cookie });
  assert.equal(removed.status, 200);
  assert.equal((await call(`${visitorBoard}?version=${updated.version}`, guest)).data.code, 'visitor_access_unavailable');
  assert.equal((await redeem(fixtureData, token)).data.code, 'visitor_link_unavailable');
  assert.equal((await call(path, { cookie: reader.cookie })).status, 200);
  const replacement = await issue(fixtureData, id, owner);
  assert.equal(replacement.status, 201);
  assert.equal((await call(`${linkPath(id)}/${link.id}`, { method: 'DELETE', cookie: owner.cookie })).status, 200);
  assert.deepEqual((await call(linkPath(id), { cookie: owner.cookie })).data, replacement.data);
  const next = await redeem(fixtureData, replacement.data.token);
  const leaving = await call('/api/visitors/session', { method: 'DELETE', cookie: `${owner.cookie}; ${next.cookie}` });
  assert.match(leaving.setCookie, /^__Host-canevif_visitor=; .*Max-Age=0$/u);
  assert.equal((await call(visitorBoard, { cookie: next.cookie })).status, 401);
  assert.equal((await call(path, { cookie: owner.cookie })).status, 200);
});

test('a reader link never sends the content of a hidden step, and sends it again once the step is revealed', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const owner = await f.account('Lou');
  const own = { cookie: owner.cookie, account: owner.id, headers: { 'X-Canevif-Outline-Paragraphs': '1', 'X-Canevif-Outline-Frames': '1' } };
  const area = { id: randomUUID(), type: 'frame', x: 0, y: 0, w: 600, h: 400, text: 'Budget réservé' };
  const stickyTags = [{ label: 'Chiffre réservé', color: '#d9413b' }];
  const note = { id: randomUUID(), type: 'sticky', x: 40, y: 80, w: 160, h: 120, text: 'Montant réservé', frameParentId: area.id, tags: [stickyTags[0].label] };
  const open = { id: randomUUID(), type: 'sticky', x: 800, y: 0, w: 160, h: 120, text: 'Contexte' };
  // Posée sur la zone sans y être rangée, et reliée au contenu visible : ni l’une ni l’autre ne doit sortir.
  const caption = { id: randomUUID(), type: 'text', x: 240, y: 320, w: 200, h: 40, text: 'Légende réservée' };
  const link = { id: randomUUID(), type: 'connector', x: 200, y: 60, w: 600, h: 60, fromId: note.id, toId: open.id, text: 'Barème réservé' };
  const textFormats = [{ objectId: note.id, format: { version: 1, label: { basis: note.text, runs: [{ start: 0, end: 7, bold: true }] } } }];
  const imported = await f.call('/api/boards/import', { ...own, method: 'POST',
    body: { format: 'canevif-board', version: 2, name: 'Revue', scene: { objects: [area, note, open, caption, link], textFormats, stickyTags } } });
  assert.equal(imported.status, 201, imported.data.error);
  const path = `/api/boards/${imported.data.board.id}`;
  const scene = (await f.call(path, own)).data;
  const outline = `${path}/presentation-outline`;
  const pinned = await f.call(outline, { ...own, method: 'PATCH', body: { action: 'add', kind: 'frame', objectId: area.id, observedRevision: scene.revision,
    expectedVersion: (await f.call(outline, own)).data.outline.version, draftScope: scene.draftScope } });
  assert.equal(pinned.status, 200);
  const [{ generation }] = pinned.data.outline.steps;

  const { token } = (await issue(f, imported.data.board.id, owner)).data;
  const guest = { cookie: (await redeem(f, token)).cookie };
  const before = (await f.call(visitorBoard, guest)).data;
  assert.equal(JSON.stringify(before).includes('Montant réservé'), true);
  assert.deepEqual(before.tagColors, stickyTags);
  assert.deepEqual(before.textFormats.map(({ objectId }) => objectId), [note.id]);
  const cover = action => f.call(`${outline}/covers`, { ...own, method: 'PATCH', body: { action, objectId: area.id, generation, draftScope: scene.draftScope } });
  assert.equal((await cover('hide')).status, 200);
  // La copie déjà lue n’est plus dite à jour : la page du lecteur se vide de ce qui vient d’être masqué.
  const hidden = (await f.call(`${visitorBoard}?version=${before.version}`, guest)).data;
  assert.equal(JSON.stringify(hidden).includes('réservé'), false);
  assert.deepEqual(hidden.objects.map(({ id, type, text }) => [id, type, text]), [['_step-1', 'frame', 'Étape masquée'], [open.id, 'sticky', 'Contexte']]);
  for (const field of ['outlineCovers', 'tagColors', 'textFormats']) assert.equal(Object.hasOwn(hidden, field), false, field);
  assert.equal(JSON.stringify(hidden).includes(area.id), false);
  assert.equal((await cover('reveal')).status, 200);
  assert.deepEqual((await f.call(visitorBoard, guest)).data.objects, before.objects);
});

test('protected links keep previous access on failed proof and persist only domain-separated credentials', { timeout: 25_000 }, async t => {
  const fixtureData = await fixture(t);
  const { call } = fixtureData;
  const [owner, outsider] = await Promise.all([fixtureData.account('Lou'), fixtureData.account('Nour')]);
  const openBoard = await fixtureData.board(owner, 'Premier tableau');
  const protectedBoard = await fixtureData.board(owner, 'Tableau avec phrase secrète');
  const openLink = (await issue(fixtureData, openBoard.id, owner)).data;
  const previous = await redeem(fixtureData, openLink.token);
  assert.equal(previous.status, 200);
  const previousCookies = `${outsider.cookie}; ${previous.cookie}`;
  const ownerRequest = { cookie: owner.cookie };
  const protectedLinkPath = linkPath(protectedBoard.id);
  assert.equal((await issue(fixtureData, protectedBoard.id, owner, 24, '  onze  ')).status, 400);
  assert.deepEqual((await call(protectedLinkPath, ownerRequest)).data, { link: null });

  const passphrase = `  Cle\u0301 de recette ${randomUUID()}  `;
  const issued = await issue(fixtureData, protectedBoard.id, owner, 24, passphrase);
  assert.equal(issued.status, 201);
  assert.equal(issued.cache, 'no-store');
  const { link, token } = issued.data;
  assert.deepEqual(Object.keys(issued.data).sort(), ['link', 'token']);
  assert.deepEqual(Object.keys(link).sort(), ['createdAt', 'expiresAt', 'id', 'protected']);
  assert.equal(link.protected, true);
  assert.match(token, /^[A-Za-z0-9_-]{43}$/u);
  assert.deepEqual((await call(protectedLinkPath, ownerRequest)).data, { link, token });

  const missing = await redeem(fixtureData, token, previousCookies);
  const incorrect = await redeem(fixtureData, token, previousCookies, passphrase.trim());
  for (const refused of [missing, incorrect]) {
    assert.equal(refused.status, 401);
    assert.equal(refused.data.code, 'visitor_passphrase_required');
    assert.equal(refused.setCookie, undefined);
    assert.equal(refused.cache, 'no-store');
    assert.ok(!JSON.stringify(refused.data).includes(passphrase.trim()));
  }
  assert.deepEqual(incorrect.data, missing.data);
  const previousBoard = await call(visitorBoard, { cookie: previousCookies, visit: openLink.link.id });
  assert.equal(previousBoard.status, 200);
  assert.equal(previousBoard.data.board.id, openBoard.id);

  const accepted = await redeem(fixtureData, token, previousCookies, passphrase);
  assert.equal(accepted.status, 200);
  assert.deepEqual(accepted.data, { linkId: link.id, expiresAt: link.expiresAt });
  assert.match(accepted.setCookie, /^__Host-canevif_visitor=p1\.[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Strict; Secure; Max-Age=\d+$/u);
  const authenticated = { cookie: `${outsider.cookie}; ${accepted.cookie}`, visit: link.id };
  const boardPath = `/api/boards/${protectedBoard.id}`;
  const viewed = await call(visitorBoard, authenticated);
  assert.equal(viewed.status, 200);
  assert.equal(viewed.data.linkId, link.id);
  assert.equal(viewed.data.board.id, protectedBoard.id);
  // La visite par un autre lien continue.
  assert.equal((await call(visitorBoard, { cookie: previous.cookie })).status, 200);
  assert.equal((await call('/api/auth/me', authenticated)).data.user.id, outsider.id);
  assert.equal((await call(boardPath, authenticated)).status, 404);
  assert.equal((await call(boardPath, { cookie: accepted.cookie })).status, 401);
  assert.equal(await fixtureData.upgrade(protectedBoard.id, authenticated.cookie), 404);
  assert.equal((await redeem(fixtureData, token, authenticated.cookie)).setCookie, undefined);

  const rawCookie = guestCookieToken(accepted.cookie);
  const rawSession = rawCookie.slice('p1.'.length);
  const rawLegacyCookie = accepted.cookie.replace('p1.', '');
  assert.equal((await call(visitorBoard, { cookie: rawLegacyCookie })).status, 401);
  const digest = (domain, value) => createHash('sha256').update(`${sealedName}:visitor:${domain}:`).update(value).digest('hex');
  const db = fixtureData.database();
  try {
    const persistedLink = db.prepare('SELECT * FROM board_visitor_links WHERE id = ?').get(link.id);
    const persistedSecret = db.prepare('SELECT * FROM board_visitor_link_secrets WHERE link_id = ?').get(link.id);
    const persistedSessions = db.prepare('SELECT * FROM board_visitor_sessions WHERE link_id = ?').all(link.id);
    assert.equal(persistedLink.token_hash, digest('protected-link', token));
    assert.notEqual(persistedLink.token_hash, digest('link', token));
    assert.match(persistedSecret.salt, /^[0-9a-f]{32}$/u);
    assert.match(persistedSecret.digest, /^[0-9a-f]{64}$/u);
    assert.equal(persistedSessions.length, 1);
    assert.equal(persistedSessions[0].token_hash, digest('protected-session', rawSession));
    assert.notEqual(persistedSessions[0].token_hash, digest('session', rawSession));
    const persisted = JSON.stringify({ persistedLink, persistedSecret, persistedSessions });
    for (const cleartext of [passphrase, passphrase.trim(), token, rawCookie, rawSession]) assert.ok(!persisted.includes(cleartext));
    assert.equal(db.prepare('SELECT count(*) AS count FROM board_members WHERE board_id = ?').get(protectedBoard.id).count, 1);
  } finally { db.close(); }

  await fixtureData.restart();
  assert.deepEqual((await call(protectedLinkPath, ownerRequest)).data, { link, token });
  assert.equal((await call(visitorBoard, authenticated)).data.version, viewed.data.version);
  const independent = await redeem(fixtureData, token, undefined, passphrase);
  assert.equal(independent.status, 200);
  assert.match(independent.cookie, /^__Host-canevif_visitor=p1\.[A-Za-z0-9_-]{43}$/u);
  assert.equal((await call(`${protectedLinkPath}/${link.id}`, { ...ownerRequest, method: 'DELETE' })).status, 200);
  const deleted = await redeem(fixtureData, token, authenticated.cookie, passphrase);
  assert.equal(deleted.status, 404);
  assert.equal(deleted.data.code, 'visitor_link_unavailable');
  assert.equal(deleted.setCookie, undefined);
  for (const cookie of [accepted.cookie, independent.cookie]) {
    const revoked = await call(visitorBoard, { cookie, visit: link.id });
    assert.equal(revoked.status, 401);
    assert.equal(revoked.data.code, 'visitor_access_unavailable');
  }
  const removed = fixtureData.database();
  try {
    assert.equal(removed.prepare('SELECT count(*) AS count FROM board_visitor_link_secrets WHERE link_id = ?').get(link.id).count, 0);
  } finally { removed.close(); }
});

test('expiry, archive and transfer close outstanding visitor grants, with atomic rollback', { timeout: 20_000 }, async t => {
  const fixtureData = await fixture(t);
  const { call } = fixtureData;
  const [oldOwner, newOwner] = await Promise.all([fixtureData.account('Lou'), fixtureData.account('Nour')]);
  const { id } = await fixtureData.board(oldOwner, 'Lifecycle');
  const path = `/api/boards/${id}`;
  await member(fixtureData, oldOwner, id, newOwner);
  const first = await issue(fixtureData, id, oldOwner);
  const guest = (await redeem(fixtureData, first.data.token)).cookie;
  const db = fixtureData.database();
  try {
    const time = Date.now();
    db.prepare('UPDATE board_visitor_links SET created_at = ?, expires_at = ? WHERE id = ?').run(time - hour - 1000, time - 1000, first.data.link.id);
    assert.equal((await call(visitorBoard, { cookie: guest })).status, 401);
    assert.equal((await redeem(fixtureData, first.data.token)).status, 404);
    const renewed = await issue(fixtureData, id, oldOwner);
    assert.equal(renewed.status, 201);
    assert.equal(db.prepare('SELECT count(*) AS count FROM board_visitor_sessions WHERE link_id = ?').get(first.data.link.id).count, 0);
    const renewedGuest = (await redeem(fixtureData, renewed.data.token)).cookie;

    const transfer = () => call(`${path}/ownership`, { method: 'POST', cookie: oldOwner.cookie, body: { userId: newOwner.id } });
    db.exec(`CREATE TRIGGER test_visitor_transfer_failure BEFORE INSERT ON board_ownership_transfers
      BEGIN SELECT RAISE(ABORT, 'synthetic ownership audit failure'); END;`);
    assert.equal((await transfer()).status, 500);
    assert.equal((await call(visitorBoard, { cookie: renewedGuest })).status, 200);
    assert.equal((await call(linkPath(id), { cookie: oldOwner.cookie })).data.link.id, renewed.data.link.id);
    db.exec('DROP TRIGGER test_visitor_transfer_failure;');
    assert.equal((await transfer()).status, 200);
    assert.equal((await call(visitorBoard, { cookie: renewedGuest })).status, 401);
    assert.equal((await redeem(fixtureData, renewed.data.token)).status, 404);
    assert.equal((await issue(fixtureData, id, oldOwner)).status, 403);
    assert.deepEqual((await call(linkPath(id), { cookie: newOwner.cookie })).data, { link: null });

    const afterTransfer = await issue(fixtureData, id, newOwner);
    const afterTransferGuest = (await redeem(fixtureData, afterTransfer.data.token)).cookie;
    assert.equal((await call(path, { method: 'DELETE', cookie: newOwner.cookie })).status, 200);
    assert.equal((await call(visitorBoard, { cookie: afterTransferGuest })).status, 401);
    assert.equal((await call(`${path}/restore`, { method: 'POST', cookie: newOwner.cookie })).status, 200);
    assert.equal((await redeem(fixtureData, afterTransfer.data.token)).status, 404);
    assert.deepEqual((await call(linkPath(id), { cookie: newOwner.cookie })).data, { link: null });

    const org = await call('/api/organizations', { method: 'POST', cookie: newOwner.cookie, body: { name: 'Organisation de test' } });
    const space = await call(`/api/organizations/${org.data.organization.id}/spaces`, { method: 'POST', cookie: newOwner.cookie, body: { name: 'Privé' } });
    const scoped = await fixtureData.board(newOwner, 'Tableau privé', { spaceId: space.data.space.id });
    assert.equal((await issue(fixtureData, scoped.id, newOwner)).status, 404);
    assert.equal(Object.hasOwn((await call(`/api/boards/${scoped.id}`, { cookie: newOwner.cookie })).data, 'visitorLinks'), false);
  } finally { db.close(); }
});

/** Ce que garde un navigateur après chaque réponse, dans l’ordre où il a reçu ses témoins. */
function browserCookies() {
  const jar = new Map();
  return { take(cookies) {
    for (const [pair, ...attributes] of cookies.map(value => value.split('; '))) {
      const [name, value] = pair.split('=');
      if (attributes.includes('Max-Age=0')) jar.delete(name); else jar.set(name, value);
    }
  }, jar, header: () => [...jar].map(([name, value]) => `${name}=${value}`).join('; ') };
}

test('un navigateur garde une visite par lien, huit au plus, et chacune ne montre que son tableau', { timeout: 20_000 }, async t => {
  const fixtureData = await fixture(t);
  const { call } = fixtureData;
  const owner = await fixtureData.account('Lou');
  const boards = [];
  for (let index = 0; index < 9; index++) {
    const { id } = await fixtureData.board(owner, `Tableau ${index}`);
    boards.push({ id, ...(await issue(fixtureData, id, owner)).data });
  }
  const browser = browserCookies();
  const open = async ({ token }) => {
    const answer = await redeem(fixtureData, token, browser.header());
    assert.equal(answer.status, 200);
    browser.take(answer.cookies);
    return answer;
  };
  const shown = async ({ link }) => (await call(visitorBoard, { cookie: browser.header(), visit: link.id })).data.board?.id;
  // Une visite d’avant, connue du seul témoin sans lien : elle reçoit le sien.
  await open(boards[0]);
  browser.jar.delete(`__Host-canevif_visitor_${boards[0].link.id}`);
  await open(boards[1]);
  assert.equal(await shown(boards[0]), boards[0].id);
  assert.equal(await shown(boards[1]), boards[1].id);
  // Sans lien nommé, la dernière ouverte.
  assert.equal((await call(visitorBoard, { cookie: browser.header() })).data.board.id, boards[1].id);
  // Le témoin d’un lien n’ouvre pas celui d’un autre.
  const swapped = `__Host-canevif_visitor_${boards[1].link.id}=${browser.jar.get(`__Host-canevif_visitor_${boards[0].link.id}`)}`;
  assert.equal((await call(visitorBoard, { cookie: swapped, visit: boards[1].link.id })).status, 401);
  // La même visite se reprend sans nouveau témoin.
  assert.deepEqual((await redeem(fixtureData, boards[0].token, browser.header())).cookies, []);

  // Une visite fermée ailleurs s’efface à l’ouverture suivante.
  assert.equal((await call(`${linkPath(boards[1].id)}/${boards[1].link.id}`, { cookie: owner.cookie, method: 'DELETE' })).status, 200);
  for (const board of boards.slice(2)) await open(board);
  assert.equal(browser.jar.has(`__Host-canevif_visitor_${boards[1].link.id}`), false);
  assert.equal(await shown(boards[0]), boards[0].id);
  assert.equal(browser.jar.size, 9);
  // Une neuvième : la plus ancienne part, et rend sa place.
  const { id } = await fixtureData.board(owner, 'De trop');
  await open({ id, ...(await issue(fixtureData, id, owner)).data });
  assert.equal(await shown(boards[0]), undefined);
  assert.equal(await shown(boards[2]), boards[2].id);
  assert.equal(browser.jar.size, 9);
  const db = fixtureData.database();
  try { assert.equal(db.prepare('SELECT count(*) AS total FROM board_visitor_sessions WHERE link_id = ?').get(boards[0].link.id).total, 0); }
  finally { db.close(); }

  const left = await call('/api/visitors/session', { cookie: browser.header(), visit: boards[2].link.id, method: 'DELETE' });
  browser.take(left.cookies);
  assert.equal(browser.jar.has(`__Host-canevif_visitor_${boards[2].link.id}`), false);
  assert.equal(await shown(boards[3]), boards[3].id);
});

test('la part d’une visite tient à son témoin, sans celui de la dernière visite ou avec un inventé', () => {
  const link = randomUUID();
  const token = 'a'.repeat(43);
  const own = `__Host-canevif_visitor_${link}=${token}`;
  const share = (cookie, headers = { 'x-canevif-visit': link }) => visitorSessionHash({ headers: { cookie, ...headers } });
  const expected = share(own);
  assert.ok(expected);
  for (const other of ['b', 'c', 'd']) assert.equal(share(`__Host-canevif_visitor=${other.repeat(43)}; ${own}`), expected);
  assert.equal(share(own, { 'sec-websocket-protocol': `canevif-visit.${link}` }), expected);
  assert.equal(share(own, {}), null);
  assert.equal(share(`${own}; ${own}`), null, 'un témoin en double ne vaut rien');
});

test('une demande chargée de témoins inventés n’en fait lire qu’un nombre borné', () => {
  const cookie = Array.from({ length: 150 }, () => `__Host-canevif_visitor_${randomUUID()}=${'a'.repeat(43)}`).join('; ');
  let reads = 0;
  const { answers, left } = visitorEntryCookies({ headers: { cookie } }, randomUUID(), 'b'.repeat(43), 60, () => { reads++; });
  assert.ok(reads <= 17, String(reads));
  assert.ok(answers.length <= 18, String(answers.length));
  assert.deepEqual(left, []);
});

test('une visite suspendue garde son témoin et sa place quand un autre lien s’ouvre', { timeout: 15_000 }, async t => {
  const fixtureData = await fixture(t, true, true);
  const { call } = fixtureData;
  const owner = await fixtureData.account('Lou');
  const [first, second] = [await fixtureData.board(owner, 'Premier'), await fixtureData.board(owner, 'Second')];
  const issued = await call(linkPath(first.id), { cookie: owner.cookie, method: 'POST', body: { durationHours: 1, role: 'contribute' } });
  const browser = browserCookies();
  browser.take((await redeem(fixtureData, issued.data.token)).cookies);
  // La contribution se ferme pour toute l’installation, puis revient.
  await fixtureData.restart(false);
  const { token } = (await issue(fixtureData, second.id, owner)).data;
  browser.take((await redeem(fixtureData, token, browser.header())).cookies);
  assert.ok(browser.jar.has(`__Host-canevif_visitor_${issued.data.link.id}`));
  assert.equal((await call(visitorBoard, { cookie: browser.header(), visit: issued.data.link.id })).status, 401);
  await fixtureData.restart(true);
  assert.equal((await call(visitorBoard, { cookie: browser.header(), visit: issued.data.link.id })).data.board.id, first.id);
});

test('une visite ouverte par un serveur antérieur, à côté d’un témoin de lien mort, rend sa place à l’entrée suivante', { timeout: 15_000 }, async t => {
  const fixtureData = await fixture(t);
  const owner = await fixtureData.account('Lou');
  const { id } = await fixtureData.board(owner, 'Tableau');
  const { link, token } = (await issue(fixtureData, id, owner)).data;
  const former = (await redeem(fixtureData, token)).cookie;
  const cookie = `${former}; __Host-canevif_visitor_${link.id}=${'a'.repeat(43)}`;
  const entered = await redeem(fixtureData, token, cookie);
  assert.equal(entered.cookies.length, 2);
  assert.equal((await fixtureData.call(visitorBoard, { cookie: former, visit: link.id })).status, 401);
  const db = fixtureData.database();
  try { assert.equal(db.prepare('SELECT count(*) AS total FROM board_visitor_sessions WHERE link_id = ?').get(link.id).total, 1); } finally { db.close(); }
});

test('demander ce qu’exige un lien n’ouvre aucune visite', { timeout: 15_000 }, async t => {
  const fixtureData = await fixture(t);
  const owner = await fixtureData.account('Lou');
  const { id } = await fixtureData.board(owner, 'Tableau');
  const { link, token } = (await issue(fixtureData, id, owner)).data;
  const check = () => fixtureData.call('/api/visitors/redeem', { method: 'POST', body: { token }, headers: { 'X-Canevif-Visit-Check': '1' } });
  const open = await check();
  assert.deepEqual([open.status, open.data, open.cookies], [200, { linkId: link.id }, []]);
  const db = fixtureData.database();
  try { assert.equal(db.prepare('SELECT count(*) AS total FROM board_visitor_sessions').get().total, 0); } finally { db.close(); }
  assert.equal((await fixtureData.call(`${linkPath(id)}/${link.id}`, { cookie: owner.cookie, method: 'PATCH', body: { passphrase: `phrase ${randomUUID()}` } })).status, 200);
  const closed = await check();
  assert.deepEqual([closed.status, closed.data.code, closed.cookies], [401, 'visitor_passphrase_required', []]);
});

test('a full visitor link preserves existing sessions and freeing one does not change another board', { timeout: 15_000 }, async t => {
  const fixtureData = await fixture(t);
  const owner = await fixtureData.account('Lou');
  const first = await fixtureData.board(owner, 'Premier tableau');
  const second = await fixtureData.board(owner, 'Deuxième tableau');
  const firstLink = (await issue(fixtureData, first.id, owner)).data;
  const secondLink = (await issue(fixtureData, second.id, owner)).data;
  const existing = (await redeem(fixtureData, firstLink.token)).cookie;
  const db = fixtureData.database();
  try {
    const insert = db.prepare('INSERT INTO board_visitor_sessions (token_hash, link_id, expires_at) VALUES (?, ?, ?)');
    db.exec('BEGIN');
    for (let index = 0; index < 49; index++) {
      const tokenHash = createHash('sha256').update(`synthetic-capped-visitor-${index}`).digest('hex');
      insert.run(tokenHash, firstLink.link.id, Date.parse(firstLink.link.expiresAt));
    }
    db.exec('COMMIT');
  } finally { db.close(); }

  const full = await redeem(fixtureData, firstLink.token);
  assert.equal(full.status, 429);
  assert.equal(full.data.code, 'visitor_session_limit');
  assert.equal((await redeem(fixtureData, firstLink.token, existing)).status, 200);
  assert.equal((await fixtureData.call(visitorBoard, { cookie: existing })).data.board.id, first.id);

  const switched = await redeem(fixtureData, secondLink.token, existing);
  assert.equal(switched.status, 200);
  assert.equal(switched.data.linkId, secondLink.link.id);
  // Ouvrir un autre lien garde la première visite, et sa place ; la fermer rend cette place.
  assert.equal((await fixtureData.call(visitorBoard, { cookie: existing })).data.board.id, first.id);
  assert.equal((await redeem(fixtureData, firstLink.token)).status, 429);
  assert.equal((await fixtureData.call('/api/visitors/session', { cookie: existing, visit: firstLink.link.id, method: 'DELETE' })).status, 200);
  assert.equal((await fixtureData.call(visitorBoard, { cookie: existing })).status, 401);
  const currentBrowser = { cookie: switched.cookie };
  assert.equal((await fixtureData.call(visitorBoard, currentBrowser)).data.board.id, second.id);
  for (const visit of [firstLink.link.id, [secondLink.link.id, secondLink.link.id], 'malformed']) {
    const staleView = await fixtureData.call(visitorBoard, { ...currentBrowser, visit });
    assert.equal(staleView.status, 401);
    assert.equal(staleView.data.code, 'visitor_access_unavailable');
    const staleExit = await fixtureData.call('/api/visitors/session', { ...currentBrowser, visit, method: 'DELETE' });
    assert.equal(staleExit.status, 401);
    assert.equal(staleExit.data.code, 'visitor_access_unavailable');
    assert.equal(staleExit.setCookie, undefined);
  }
  const currentView = await fixtureData.call(visitorBoard, { ...currentBrowser, visit: secondLink.link.id });
  assert.equal(currentView.data.board.id, second.id);
  assert.equal(currentView.data.linkId, secondLink.link.id);
  const refill = await redeem(fixtureData, firstLink.token);
  assert.equal(refill.status, 200);
  assert.equal((await fixtureData.call(visitorBoard, { cookie: refill.cookie })).data.board.id, first.id);
  assert.equal((await fixtureData.call(visitorBoard, { cookie: switched.cookie })).data.board.id, second.id);
  const pinnedExit = await fixtureData.call('/api/visitors/session', { ...currentBrowser, visit: secondLink.link.id, method: 'DELETE' });
  assert.equal(pinnedExit.status, 200);
  // Seul le témoin de ce lien s’efface : celui de la dernière visite a pu changer depuis.
  assert.deepEqual(pinnedExit.cookies.map(value => value.split(';')[0]), [`__Host-canevif_visitor_${secondLink.link.id}=`]);
  assert.equal((await fixtureData.call(visitorBoard, currentBrowser)).status, 401);
  assert.equal((await fixtureData.call(visitorBoard, { cookie: refill.cookie })).data.board.id, first.id);
});

test('a visitor, even one allowed to contribute, neither reads a content library nor places content', async t => {
  const f = await fixture(t, true, true);
  const owner = await f.account('Propriétaire de la bibliothèque');
  const workshop = await f.board(owner, 'Atelier aux contenus');
  const id = randomUUID();
  const item = `/api/content-library/${id}`;
  const scene = { objects: [{ id: randomUUID(), type: 'sticky', x: 0, y: 0, w: 160, h: 160, text: 'À garder' }] };
  assert.equal((await f.call(item, { cookie: owner.cookie, account: owner.id, method: 'PUT', body: { name: 'Fiche', boardId: workshop.id, scene } })).status, 201);
  const issued = await f.call(linkPath(workshop.id), { cookie: owner.cookie, account: owner.id, method: 'POST', body: { durationHours: 1, role: 'contribute' } });
  assert.equal(issued.status, 201);
  const { cookie } = await redeem(f, issued.data.token);
  assert.equal((await f.call(visitorBoard, { cookie, visit: issued.data.link.id })).status, 200);

  const place = { action: 'place', id: randomUUID(), draftScope: randomUUID(), scene };
  for (const account of [undefined, owner.id]) {
    for (const [method, path, body] of [['GET', '/api/content-library'], ['GET', item], ['PUT', `/api/content-library/${randomUUID()}`, { name: 'Autre', boardId: workshop.id, scene }],
      ['PATCH', item, { name: 'Autre' }], ['DELETE', item], ['POST', `/api/boards/${workshop.id}/scene-placements`, place]]) {
      const answer = await f.call(path, { cookie, account, method, body, visit: issued.data.link.id });
      assert.equal(answer.status, 401, `${method} ${path}`);
      assert.equal(JSON.stringify(answer.data).includes('garder'), false);
    }
  }
  const { items } = (await f.call('/api/content-library', { cookie: owner.cookie, account: owner.id })).data;
  assert.deepEqual(items.map(({ name }) => name), ['Fiche']);
  assert.deepEqual((await f.call(`/api/boards/${workshop.id}`, { cookie: owner.cookie, account: owner.id })).data.objects, []);
});

test('visitor workshop capacity is an opt-in setting confirmed to the owner', async t => {
  const f = await fixture(t);
  const owner = await f.account('Propriétaire de recette');
  const reader = await f.account('Lecteur de recette');
  const workshop = await f.board(owner, 'Atelier de lecture');
  const ordinary = await f.board(owner, 'Atelier de capacité historique');
  const identity = { cookie: owner.cookie, account: owner.id };
  await member(f, owner, workshop.id, reader);
  const path = linkPath(workshop.id);
  const offered = await f.call(path, { ...identity, linkCapacity: '1' });
  assert.equal(offered.status, 200);
  assert.deepEqual(offered.data, { link: null, largeWorkshopAvailable: true, maxHours: 8_760 });

  const body = { durationHours: 1, maxSessions: 120 };
  const create = (options = {}) => f.call(path, { ...identity, method: 'POST', body, ...options });
  assert.equal((await create({ cookie: reader.cookie, account: reader.id })).status, 403);
  assert.equal((await create({ requestOrigin: null })).status, 403);
  for (const maxSessions of [null, 49, 121, '120']) {
    assert.equal((await create({ body: { ...body, maxSessions } })).status, 400);
  }
  const issued = await create();
  assert.equal(issued.status, 201);
  const { link, token } = issued.data;
  assert.equal(link.maxSessions, 120);
  assert.deepEqual((await f.call(path, identity)).data, { link, token });
  assert.deepEqual((await f.call(path, { ...identity, linkCapacity: '1' })).data, { link, token, largeWorkshopAvailable: true, maxHours: 8_760 });
  const opened = await redeem(f, token);
  assert.equal(opened.status, 200);
  assert.deepEqual(opened.data, { linkId: link.id, expiresAt: link.expiresAt });
  const view = await f.call(visitorBoard, { cookie: opened.cookie, visit: link.id });
  assert.equal(view.status, 200);
  assert.equal(view.data.contribution, undefined);
  assert.equal(Object.hasOwn(view.data, 'maxSessions'), false);

  const defaultIssue = await issue(f, ordinary.id, owner);
  assert.equal(defaultIssue.status, 201);
  assert.equal(Object.hasOwn(defaultIssue.data.link, 'maxSessions'), false);
  const ordinaryPath = linkPath(ordinary.id);
  assert.equal((await f.call(`${ordinaryPath}/${defaultIssue.data.link.id}`, { ...identity, method: 'DELETE' })).status, 200);
  const explicitDefault = await f.call(ordinaryPath, { ...identity, method: 'POST', body: { durationHours: 1, maxSessions: 50 } });
  assert.equal(explicitDefault.status, 201);
  assert.equal(Object.hasOwn(explicitDefault.data.link, 'maxSessions'), false);
  assert.deepEqual((await f.call(ordinaryPath, identity)).data, explicitDefault.data);
});

test('a protected 120-seat workshop admits only one last visitor and retains existing sessions', { timeout: 15_000 }, async t => {
  const f = await fixture(t, true, true);
  const owner = await f.account('Propriétaire du grand atelier');
  const workshop = await f.board(owner, 'Grand atelier protégé');
  const other = await f.board(owner, 'Autre tableau');
  const identity = { cookie: owner.cookie, account: owner.id };
  const path = linkPath(workshop.id);
  const passphrase = 'Phrase de recette du grand atelier';
  const issued = await f.call(path, { ...identity, method: 'POST',
    body: { durationHours: 1, role: 'contribute', passphrase, maxSessions: 120 } });
  assert.equal(issued.status, 201);
  const { link, token } = issued.data;
  assert.equal(link.maxSessions, 120);
  assert.equal(link.protected, true);
  const { data: otherLink } = await issue(f, other.id, owner);
  const reader = await redeem(f, otherLink.token);
  assert.equal(reader.status, 200);
  const existing = await redeem(f, token, undefined, passphrase);
  assert.equal(existing.status, 200);
  assert.deepEqual(existing.data, { linkId: link.id, expiresAt: link.expiresAt, role: 'contribute' });

  const db = f.database();
  try {
    const storedCapacity = db.prepare('SELECT max_sessions AS capacity FROM board_visitor_link_capacities WHERE link_id = ?');
    const countSessions = db.prepare('SELECT count(*) AS total FROM board_visitor_sessions WHERE link_id = ?');
    assert.equal(storedCapacity.get(link.id).capacity, 120);
    assert.equal(storedCapacity.get(otherLink.link.id), undefined);
    const insert = db.prepare('INSERT INTO board_visitor_sessions (token_hash, link_id, expires_at) VALUES (?, ?, ?)');
    db.exec('BEGIN');
    for (let index = 0; index < 118; index++) {
      const hash = createHash('sha256').update(`workshop-test-visitor-${index}`).digest('hex');
      insert.run(`c1.${hash}`, link.id, Date.parse(link.expiresAt));
    }
    db.exec('COMMIT');
    assert.equal(countSessions.get(link.id).total, 119);
    const attempts = await Promise.all([redeem(f, token, undefined, passphrase), redeem(f, token, undefined, passphrase)]);
    assert.deepEqual(attempts.map(result => result.status).sort(), [200, 429]);
    const admitted = attempts.find(result => result.status === 200);
    const denied = attempts.find(result => result.status === 429);
    assert.ok(admitted.setCookie);
    assert.equal(denied.data.code, 'visitor_session_limit');
    assert.equal(denied.setCookie, undefined);
    assert.equal(countSessions.get(link.id).total, 120);

    for (const phrase of [undefined, 'Phrase incorrecte de recette']) {
      const challenge = await redeem(f, token, undefined, phrase);
      assert.equal(challenge.status, 401);
      assert.equal(challenge.data.code, 'visitor_passphrase_required');
      assert.equal(challenge.setCookie, undefined);
    }
    const refusedSwitch = await redeem(f, token, reader.cookie, passphrase);
    assert.equal(refusedSwitch.status, 429);
    assert.equal(refusedSwitch.data.code, 'visitor_session_limit');
    assert.equal(refusedSwitch.setCookie, undefined);
    const otherVisit = await f.call(visitorBoard, { cookie: reader.cookie, visit: otherLink.link.id });
    assert.equal(otherVisit.data.board.id, other.id);
    const readOnlyWrite = await f.call('/api/visitors/notes', { cookie: reader.cookie, visit: otherLink.link.id, method: 'POST',
      body: { id: randomUUID(), kind: 'create', object: { id: randomUUID(), type: 'sticky', text: '', x: 0, y: 0, w: 200, h: 140 } } });
    assert.equal(readOnlyWrite.status, 403);
    assert.equal(readOnlyWrite.data.code, 'visitor_read_only');

    await f.restart();
    assert.equal((await f.call(path, identity)).data.link.maxSessions, 120);
    const resumed = await redeem(f, token, existing.cookie);
    assert.equal(resumed.status, 200);
    assert.equal(resumed.setCookie, undefined);
    const view = await f.call(visitorBoard, { cookie: admitted.cookie, visit: link.id });
    assert.equal(view.status, 200);
    assert.equal(view.data.contribution.writable, true);
    assert.equal(Object.hasOwn(view.data, 'maxSessions'), false);
    assert.equal(countSessions.get(link.id).total, 120);
    const released = await f.call('/api/visitors/session', { cookie: admitted.cookie, visit: link.id, method: 'DELETE' });
    assert.equal(released.status, 200);
    assert.equal(countSessions.get(link.id).total, 119);
    const refill = await redeem(f, token, undefined, passphrase);
    assert.equal(refill.status, 200);
    assert.equal(countSessions.get(link.id).total, 120);

    assert.equal((await f.call(`${path}/${link.id}`, { ...identity, method: 'DELETE' })).status, 200);
    assert.equal(storedCapacity.get(link.id), undefined);
    assert.equal(countSessions.get(link.id).total, 0);
    assert.equal((await f.call(visitorBoard, { cookie: refill.cookie, visit: link.id })).status, 401);
    assert.equal((await redeem(f, token, undefined, passphrase)).status, 404);
  } finally { db.close(); }
});

test('a guest keeps every note command inside an area, and a note moved out of it no longer belongs to it', async t => {
  const f = await fixture(t, true, true);
  const owner = await f.account('Membre de recette des zones');
  const [zone, note] = [{ id: randomUUID(), type: 'frame', x: 0, y: 0, w: 640, h: 400, text: 'Idées' },
    { id: randomUUID(), type: 'sticky', x: 40, y: 60, w: 160, h: 160, text: 'Note de zone' }];
  note.frameParentId = zone.id;
  const imported = await f.call('/api/boards/import', { cookie: owner.cookie, method: 'POST', body: { name: 'Zone partagée', objects: [zone, note] } });
  assert.equal(imported.status, 201);
  const boardId = imported.data.board.id;
  const issued = await f.call(linkPath(boardId), { cookie: owner.cookie, method: 'POST', body: { durationHours: 1, role: 'contribute' } });
  assert.equal(issued.status, 201);
  const { cookie } = await redeem(f, issued.data.token);
  const guest = { cookie, visit: issued.data.link.id, scope: await f.contributionScope(cookie, issued.data.link.id) };
  const read = async () => (await f.call(`/api/boards/${boardId}`, { cookie: owner.cookie })).data;
  const current = async () => (await read()).objects.find(object => object.id === note.id);
  const { createdRevision } = (await f.call(visitorBoard, guest)).data.contribution.notes.find(item => item.id === note.id);
  const submit = async body => {
    const id = randomUUID();
    const response = await f.call('/api/visitors/notes', { ...guest, method: 'POST', body: { id, ...body } });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    return id;
  };
  const move = (from, to) => submit({ kind: 'update', objectId: note.id, expectedCreatedRevision: createdRevision,
    expected: { x: from.x, y: from.y }, patch: { x: to.x, y: to.y } });

  await move(note, { x: 300, y: 200 });
  assert.deepEqual(await current(), { ...note, x: 300, y: 200 });
  const targetOperationId = await move({ x: 300, y: 200 }, { x: 560, y: 200 });
  assert.deepEqual(await current(), { ...note, x: 560, y: 200, frameParentId: null });
  await submit({ kind: 'undo', targetOperationId });
  assert.deepEqual(await current(), { ...note, x: 300, y: 200, frameParentId: null });
  await submit({ kind: 'redo', targetOperationId });
  assert.deepEqual(await current(), { ...note, x: 560, y: 200, frameParentId: null });
});

test('a guest can neither take a note out from under a curtain nor delete a hidden step', async t => {
  const f = await fixture(t, true, true);
  const owner = await f.account('Membre de recette du rideau');
  const own = { cookie: owner.cookie, account: owner.id, headers: { 'X-Canevif-Outline-Paragraphs': '1', 'X-Canevif-Outline-Frames': '1' } };
  const zone = { id: randomUUID(), type: 'frame', x: 0, y: 0, w: 640, h: 400, text: 'Corrigé' };
  const [answer, dropped, step] = [[40, 60, { frameParentId: zone.id }], [900, 60], [900, 500]]
    .map(([x, y, fields], index) => ({ id: randomUUID(), type: 'sticky', x, y, w: 160, h: 160, text: `Réponse ${index}`, ...fields }));
  const imported = await f.call('/api/boards/import', { ...own, method: 'POST', body: { name: 'Corrigé commun', objects: [zone, answer, dropped, step] } });
  const path = `/api/boards/${imported.data.board.id}`;
  const issued = await f.call(linkPath(imported.data.board.id), { ...own, method: 'POST', body: { durationHours: 1, role: 'contribute' } });
  assert.equal(issued.status, 201);
  const { cookie } = await redeem(f, issued.data.token);
  const guest = { cookie, visit: issued.data.link.id, scope: await f.contributionScope(cookie, issued.data.link.id), headers: { 'X-Canevif-Visitor-Note-Removal': '1' } };
  const submit = async (body, code) => {
    const id = randomUUID();
    const response = await f.call('/api/visitors/notes', { ...guest, method: 'POST', body: { id, ...body } });
    assert.deepEqual([response.status, response.data.code], code ? [409, code] : [200, undefined]);
    return id;
  };
  const { contribution: { notes } } = (await f.call(visitorBoard, guest)).data;
  const generation = ({ id }) => notes.find(item => item.id === id).createdRevision;
  const move = (note, from, to) => ({ kind: 'update', objectId: note.id, expectedCreatedRevision: generation(note), expected: from, patch: to });
  // Déposée par l’invité avant que la zone ne soit masquée.
  const targetOperationId = await submit(move(dropped, { x: 900, y: 60 }, { x: 300, y: 60 }));

  const outline = `${path}/presentation-outline`;
  for (const source of [zone, step]) {
    const [{ data: scene }, { data: plan }] = await Promise.all([f.call(path, own), f.call(outline, own)]);
    const pinned = await f.call(outline, { ...own, method: 'PATCH', body: { action: 'add', kind: source.type, objectId: source.id, observedRevision: scene.revision,
      expectedVersion: plan.outline.version, draftScope: scene.draftScope } });
    const { generation: pin } = pinned.data.outline.steps.find(({ id }) => id === source.id);
    const hidden = await f.call(`${outline}/covers`, { ...own, method: 'PATCH', body: { action: 'hide', objectId: source.id, generation: pin, draftScope: scene.draftScope } });
    assert.equal(hidden.status, 200);
  }
  const read = async () => (await f.call(path, own)).data;
  const before = await read();
  await submit(move(answer, { x: 40, y: 60 }, { x: 900, y: 60 }), 'presentation_outline_step_hidden');
  await submit({ kind: 'undo', targetOperationId }, 'presentation_outline_step_hidden');
  await submit({ kind: 'delete', objectId: step.id, observedRevision: before.revision, expectedCreatedRevision: generation(step) }, 'presentation_outline_step_hidden');
  // Même sans quitter le rideau : ce qu’un visiteur ne voit pas, il ne le change pas.
  await submit(move(answer, { x: 40, y: 60 }, { x: 60, y: 200 }), 'presentation_outline_step_hidden');
  assert.deepEqual((await read()).objects, before.objects);
});

test('a contributor commits and replays bounded notes without acquiring a member identity', { timeout: 25_000 }, async t => {
  const data = await fixture(t, true, true);
  const { call } = data;
  const owner = await data.account('Propriétaire de recette');
  const locked = { id: randomUUID(), type: 'sticky', x: 0, y: 0, w: 188, h: 160, text: 'Note verrouillée', locked: true };
  const foreign = { ...locked, id: randomUUID(), locked: false, text: 'Autre tableau' };
  async function importBoard(name, object) {
    const response = await call('/api/boards/import', { cookie: owner.cookie, method: 'POST', body: { name, objects: [object] } });
    assert.equal(response.status, 201);
    return response.data.board.id;
  }
  const boardId = await importBoard('Contributions de recette', locked);
  const otherId = await importBoard('Tableau de lecture', foreign);
  const issued = await call(linkPath(boardId), { cookie: owner.cookie, method: 'POST', body: { durationHours: 1, role: 'contribute' } });
  assert.equal(issued.status, 201);
  const pin = issued.data.link.id;
  const guest = await redeem(data, issued.data.token);
  assert.equal(guest.status, 200);
  assert.equal(guest.data.role, 'contribute');
  const ordinary = await issue(data, otherId, owner);
  assert.equal(ordinary.status, 201);
  const reader = await redeem(data, ordinary.data.token);
  assert.equal(reader.status, 200);
  const readerPin = ordinary.data.link.id;
  const scope = await data.contributionScope(guest.cookie, pin);
  const submit = (body, options) => call('/api/visitors/notes', { cookie: guest.cookie, visit: pin, scope, method: 'POST', body, ...options });
  async function scene(path, options) {
    const response = await call(path, options);
    assert.equal(response.status, 200);
    const { revision, objects } = response.data;
    return { revision, objects };
  }
  const memberScene = (id = boardId) => scene(`/api/boards/${id}`, { cookie: owner.cookie });
  const guestScene = () => scene(visitorBoard, { cookie: guest.cookie, visit: pin });
  const identities = () => {
    const db = data.database();
    try { return {
      users: db.prepare('SELECT id FROM users ORDER BY id').all(),
      members: db.prepare('SELECT user_id, role FROM board_members WHERE board_id = ? ORDER BY user_id').all(boardId),
      memberOperations: db.prepare('SELECT user_id, operation_id FROM board_operations WHERE board_id = ? ORDER BY revision').all(boardId),
    }; } finally { db.close(); }
  };
  const before = await memberScene();
  const otherBefore = await memberScene(otherId);
  const identityBefore = identities();
  const note = { id: randomUUID(), type: 'sticky', x: 10, y: 20, w: 188, h: 160, text: 'Premier texte', color: '#ffdd88' };
  const create = { id: randomUUID(), kind: 'create', object: note };
  const wrongScope = (scope[0] === 'a' ? 'b' : 'a') + scope.slice(1);
  for (const options of [{ visit: undefined }, { visit: randomUUID() }, { visit: [pin, pin] },
    { scope: undefined }, { scope: wrongScope }, { scope: [scope, scope] }, { cookie: owner.cookie },
    { cookie: reader.cookie }, { visit: readerPin }]) assert.equal((await submit(create, options)).status, 401);
  assert.equal((await submit(create, { cookie: reader.cookie, visit: readerPin, scope: undefined })).status, 403);
  for (const requestOrigin of [null, 'https://other.example.test']) assert.equal((await submit(create, { requestOrigin })).status, 403);
  for (const invalid of [{ ...create, draftScope: randomUUID() },
    ...[{ locked: false }, { type: 'rect' }, { linkUrl: 'https://example.test/fiche' }].map(patch => ({ ...create, object: { ...note, ...patch } }))]) {
    assert.equal((await submit(invalid)).status, 400);
  }
  assert.deepEqual(await memberScene(), before);

  const created = await submit(create);
  assert.equal(created.status, 200);
  assert.equal(created.cache, 'no-store');
  const generation = before.revision + 1;
  const receipt = (op, revision, duplicate = false) => ({ operationId: op.id, objectId: note.id, createdRevision: generation, revision, duplicate });
  assert.deepEqual(created.data, receipt(create, generation));
  const reordered = { object: Object.fromEntries(Object.entries(note).reverse()), kind: 'create', id: create.id };
  const replay = await submit(reordered);
  assert.equal(replay.status, 200);
  assert.deepEqual(replay.data, receipt(create, generation, true));
  assert.equal((await submit({ ...create, object: { ...note, text: 'Autre demande' } })).status, 409);
  assert.equal((await guestScene()).revision, generation);

  const change = { id: randomUUID(), kind: 'update', objectId: note.id, expectedCreatedRevision: generation,
    expected: { text: note.text }, patch: { text: 'Texte mis à jour' } };
  const moved = { ...change, id: randomUUID(), expected: { x: note.x, y: note.y }, patch: { x: 35, y: 55 } };
  for (const [index, op] of [change, moved].entries()) {
    const updated = await submit(op);
    assert.equal(updated.status, 200);
    assert.deepEqual(updated.data, receipt(op, generation + index + 1));
  }
  const expectedBoard = { revision: generation + 2, objects: [locked, { ...note, ...change.patch, ...moved.patch }] };
  assert.deepEqual(await memberScene(), expectedBoard);
  assert.deepEqual(await guestScene(), expectedBoard);

  const workshop = body => call(`/api/boards/${boardId}/private-workshop`, { cookie: owner.cookie, method: 'POST', body });
  const started = await workshop({ action: 'start', anonymous: true, allowOthersToClose: false });
  assert.equal(started.status, 200);
  assert.equal((await submit(moved)).data.code, 'visitor_private_workshop');
  const freshMove = { ...moved, id: randomUUID(), expected: moved.patch, patch: { x: 90, y: 120 } };
  assert.equal((await submit(freshMove)).data.code, 'visitor_private_workshop');
  assert.equal((await workshop({ action: 'close', roundId: started.data.round.id })).status, 200);

  const ledger = data.database();
  try {
    const records = ledger.prepare('SELECT revision, author_id, payload FROM board_visitor_operations WHERE board_id = ? ORDER BY revision').all(boardId);
    assert.deepEqual(records.map(row => row.revision), [generation, generation + 1, generation + 2]);
    assert.equal(new Set(records.map(row => row.author_id)).size, 1);
    assert.notEqual(records[0].author_id, owner.id);
    assert.deepEqual(JSON.parse(records[2].payload), { id: moved.id, kind: 'update', objectId: note.id, patch: moved.patch });
    ledger.exec(`CREATE TRIGGER reject_visitor_receipt BEFORE INSERT ON board_visitor_operations
      BEGIN SELECT RAISE(ABORT, 'fixture receipt failure'); END`);
    assert.equal((await submit(freshMove)).status, 500);
    assert.deepEqual(await memberScene(), expectedBoard);
  } finally {
    ledger.exec('DROP TRIGGER IF EXISTS reject_visitor_receipt');
    ledger.close();
  }

  const mutation = fields => ({ ...change, id: randomUUID(), ...fields });
  assert.equal((await submit(mutation({ expectedCreatedRevision: generation + 1 }))).status, 409);
  assert.equal((await submit(mutation({}))).status, 409);
  for (const patch of [{ text: 'Autre texte', x: 0 }, { locked: false }]) assert.equal((await submit(mutation({ patch }))).status, 400);
  assert.equal((await submit(mutation({ expected: { x: 35, y: 55 } }))).status, 400);
  const db = data.database();
  let lockedGeneration;
  try { lockedGeneration = db.prepare('SELECT created_revision FROM board_objects WHERE board_id = ? AND id = ?').get(boardId, locked.id).created_revision; }
  finally { db.close(); }
  const blocked = await submit(mutation({ objectId: locked.id, expectedCreatedRevision: lockedGeneration, expected: { text: locked.text } }));
  assert.ok([403, 409].includes(blocked.status), `locked note returned ${blocked.status}`);
  const hidden = await submit(mutation({ objectId: foreign.id, expected: { text: foreign.text } }));
  assert.ok([403, 404].includes(hidden.status), `other board note returned ${hidden.status}`);
  assert.deepEqual(await memberScene(), expectedBoard);
  assert.deepEqual(await memberScene(otherId), otherBefore);
  assert.deepEqual(identities(), identityBefore);
  assert.deepEqual((await call('/api/auth/me', { cookie: guest.cookie })).data, { user: null });

  await data.restart();
  assert.equal(await data.contributionScope(guest.cookie, pin), scope);
  assert.deepEqual(await guestScene(), expectedBoard);
  const durable = await submit(moved);
  assert.equal(durable.status, 200);
  assert.deepEqual(durable.data, receipt(moved, generation + 2, true));
  assert.equal((await call(`${linkPath(boardId)}/${pin}`, { cookie: owner.cookie, method: 'DELETE' })).status, 200);
  assert.equal((await submit(create)).status, 401);
  assert.equal((await submit(mutation({ expected: { text: change.patch.text } }))).status, 401);
  assert.equal((await call(visitorBoard, { cookie: guest.cookie, visit: pin })).status, 401);
  assert.deepEqual(await memberScene(), expectedBoard);
  assert.deepEqual(identities(), identityBefore);
});

test('the owner changes the duration or the passphrase without a new address', { timeout: 20_000 }, async t => {
  const f = await fixture(t);
  const [owner, editor] = [await f.account('Nour'), await f.account('Camille')];
  const board = await f.board(owner, 'Atelier');
  const { link, token } = (await issue(f, board.id, owner, 1)).data;
  const change = (body, user = owner, id = link.id, options = {}) => f.call(`${linkPath(board.id)}/${id}`, { cookie: user.cookie, account: user.id, method: 'PATCH', body, ...options });
  const guest = await redeem(f, token);
  const visit = cookie => f.call(visitorBoard, { cookie, visit: link.id });
  assert.equal((await visit(guest.cookie)).status, 200);

  for (const body of [{}, { durationHours: 0 }, { durationHours: 8_761 }, { durationHours: 24, expiresAt: null }, { durationHours: 24, passphrase: null }, { passphrase: 'court' }, { role: 'owner' }, { role: 'read', durationHours: 24 }, { role: 'read', passphrase: null }, { role: 'read', noteComments: true },
    { role: 'read', maxSessions: 120 }, { noteComments: true }]) assert.equal((await change(body)).status, 400);
  assert.equal((await change({ durationHours: 24 }, editor)).status, 404);
  assert.equal((await change({ durationHours: 24 }, owner, randomUUID())).status, 409);
  assert.equal((await change({ durationHours: 24 }, owner, link.id, { requestOrigin: 'https://ailleurs.example.test' })).status, 403);

  assert.equal((await change({ role: 'contribute' })).status, 404, 'la contribution est éteinte sur cette installation');

  const longer = await change({ durationHours: 168 });
  assert.equal(longer.status, 200);
  assert.equal(longer.data.link.id, link.id);
  assert.ok(Date.parse(longer.data.link.expiresAt) - Date.now() > 167 * 3_600_000);
  const prolonged = await visit(guest.cookie);
  assert.equal(prolonged.status, 200, 'prolonger ne coupe personne');
  assert.ok(Date.parse(prolonged.data.expiresAt) - Date.now() > 160 * 3_600_000, 'une visite ouverte dure avec son lien');

  // Une phrase ajoutée vaut aussi pour les visites déjà ouvertes et pour l’adresse déjà diffusée.
  const [first, second] = ['Une première phrase secrète', 'Une deuxième phrase secrète'];
  assert.equal((await change({ passphrase: first })).data.link.protected, true);
  assert.equal((await visit(guest.cookie)).status, 401);
  assert.equal((await redeem(f, token, guest.cookie)).status, 401);
  const entered = await redeem(f, token, undefined, first);
  assert.equal(entered.status, 200);
  assert.equal((await change({ passphrase: second })).status, 200);
  assert.equal((await visit(entered.cookie)).status, 401);
  assert.equal((await redeem(f, token, undefined, first)).status, 401);
  assert.equal((await redeem(f, token, undefined, second)).status, 200);
  assert.equal((await change({ passphrase: null })).data.code, 'visitor_link_replacement_required');
  assert.equal((await redeem(f, token)).status, 401, 'la phrase n’est pas retirée à moitié');
});

test('visits that ended with the first duration leave their place on a prolonged link', { timeout: 20_000 }, async t => {
  const f = await fixture(t);
  const owner = await f.account('Nour');
  const board = await f.board(owner, 'Atelier');
  const { link, token } = (await issue(f, board.id, owner, 1)).data;
  const fill = (name, expiresAt) => {
    const db = f.database();
    try {
      const insert = db.prepare('INSERT INTO board_visitor_sessions (token_hash, link_id, expires_at) VALUES (?, ?, ?)');
      for (let index = 0; index < 50; index++) insert.run(createHash('sha256').update(`${name}-${index}`).digest('hex'), link.id, expiresAt);
    } finally { db.close(); }
  };
  assert.equal((await f.call(`${linkPath(board.id)}/${link.id}`, { cookie: owner.cookie, account: owner.id, method: 'PATCH', body: { durationHours: 168 } })).status, 200);
  fill('ended', Date.now() - 1000);
  assert.equal((await redeem(f, token)).status, 200);
  fill('open', Date.now() + 3_600_000);
  assert.equal((await redeem(f, token)).data.code, 'visitor_session_limit', 'le plafond vaut toujours pour les visites ouvertes');
});

test('only a contribution link learns the avatar theme, and no link may change it', async t => {
  const f = await fixture(t, true, true);
  const owner = await f.account('Lou Réglages');
  const identity = { account: owner.id, cookie: owner.cookie };
  const board = await f.board(owner, 'Avatars en musique');
  const path = `/api/boards/${board.id}`;
  const { draftScope } = (await f.call(path, identity)).data;
  const visitWith = async role => {
    const issued = await f.call(linkPath(board.id), { ...identity, method: 'POST', body: { durationHours: 1, ...(role && { role }) } });
    assert.equal(issued.status, 201);
    return { cookie: (await redeem(f, issued.data.token)).cookie, id: issued.data.link.id };
  };
  const seen = async ({ cookie }) => (await f.call(visitorBoard, { cookie })).data.board;
  const contributor = await visitWith('contribute');
  assert.equal(Object.hasOwn(await seen(contributor), 'avatars'), false);
  const change = { method: 'PATCH', body: { draftScope, expectedVersion: 0, avatars: 'music' } };
  assert.equal((await f.call(`${path}/appearance/settings`, { ...change, cookie: contributor.cookie, account: owner.id })).status, 401);
  assert.equal((await f.call(`${path}/appearance/settings`, { ...change, ...identity })).status, 200);
  assert.equal((await seen(contributor)).avatars, 'music');
  // Un tableau n’a qu’un lien à la fois.
  assert.equal((await f.call(`${linkPath(board.id)}/${contributor.id}`, { ...identity, method: 'DELETE' })).status, 200);
  const reader = await visitWith();
  assert.equal(Object.hasOwn(await seen(reader), 'avatars'), false);
});

test('une salle entière entre avec la bonne phrase depuis la même adresse', { timeout: 60_000 }, async t => {
  const f = await fixture(t);
  const owner = await f.account('Animatrice de la salle');
  const board = await f.board(owner, 'Salle de recette');
  const passphrase = randomUUID();
  const { data: { token } } = await issue(f, board.id, owner, 1, passphrase);
  for (let person = 0; person < 25; person++) assert.equal((await redeem(f, token, undefined, passphrase)).status, 200, `personne ${person + 1}`);
  for (let index = 0; index < 20; index++) assert.equal((await redeem(f, token, undefined, randomUUID())).status, 401);
  assert.equal((await redeem(f, token, undefined, randomUUID())).status, 429);
});

test('prolonger un lien plusieurs fois ne porte jamais une visite au-delà de sept jours', { timeout: 20_000 }, async t => {
  const f = await fixture(t);
  const owner = await f.account('Nour');
  const board = await f.board(owner, 'Atelier');
  const { link, token } = (await issue(f, board.id, owner, 100)).data;
  const guest = await redeem(f, token);
  for (const durationHours of [150, 200, 300]) {
    assert.equal((await f.call(`${linkPath(board.id)}/${link.id}`, { cookie: owner.cookie, account: owner.id, method: 'PATCH', body: { durationHours } })).status, 200);
    const { data } = await f.call(visitorBoard, { cookie: guest.cookie, visit: link.id });
    const left = Date.parse(data.expiresAt) - Date.now();
    assert.ok(left > 99 * 3_600_000 && left <= 168 * 3_600_000, `${durationHours} h : ${left / 3_600_000}`);
  }
});
