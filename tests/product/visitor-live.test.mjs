import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import { request as httpRequest } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { WebSocket } from 'ws';
import { connectBoard, startServer, temporaryDatabase } from './support.mjs';

const origin = 'https://boards.example.test:8443';
const host = new URL(origin).host;
const livePath = '/api/visitors/live';
const snapshots = '/api/visitors/board';
const headers = { Host: host, Origin: origin };
const destination = 'https://private.example.test/target';

async function fixture(t) {
  const database = await temporaryDatabase();
  const sockets = new Set();
  let app;
  t.after(async () => {
    try { for (const socket of sockets) socket.terminate(); await app?.close(); }
    finally { await database.close(); }
  });
  const env = { MONAPP_PUBLIC_ORIGIN: origin, MONAPP_VISITOR_LINKS: '1', MONAPP_VISITOR_CONTRIBUTION: '1',
    MONAPP_OIDC_ISSUER: undefined, MONAPP_OIDC_CLIENT_ID: undefined, MONAPP_OIDC_CLIENT_SECRET: undefined };
  const previous = new Map(Object.keys(env).map(key => [key, process.env[key]]));
  let starting;
  try {
    for (const [key, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    starting = startServer(database.path, { staticDir: null, secureCookies: true });
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
  app = await starting;
  function call(path, { method = 'GET', body, cookie, extraHeaders } = {}) {
    const data = body === undefined ? undefined : JSON.stringify(body);
    return new Promise((resolve, reject) => {
      const request = httpRequest(app.url + path, { method, headers: { ...headers,
        ...(cookie && { Cookie: cookie }),
        ...(data !== undefined && { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) }),
        ...extraHeaders,
      } }, async response => {
        try {
          const chunks = [];
          for await (const chunk of response) chunks.push(chunk);
          resolve({ status: response.statusCode, data: JSON.parse(Buffer.concat(chunks).toString()),
            cookie: response.headers['set-cookie']?.[0]?.split(';')[0] });
        } catch (error) { reject(error); }
      });
      request.once('error', reject);
      request.end(data);
    });
  }
  async function account(name) {
    const result = await call('/api/auth/register', { method: 'POST', body: { name, email: randomUUID() + '@example.test', password: 'Recette-' + randomUUID() } });
    assert.equal(result.status, 201);
    return { ...result.data.user, cookie: result.cookie };
  }
  const liveAddress = app.url.replace(/^http/u, 'ws') + livePath;
  function visitor(cookie) {
    const socket = new WebSocket(liveAddress, { headers: { ...headers, Cookie: cookie } });
    sockets.add(socket);
    const inbox = [];
    const queue = new EventEmitter();
    socket.on('error', () => {});
    socket.on('message', raw => {
      const message = JSON.parse(raw.toString());
      inbox.push(message);
      queue.emit('message', message);
    });
    return { socket, opened: once(socket, 'open'), closed: once(socket, 'close'),
      next(predicate) {
        const found = inbox.find(predicate);
        if (found) return Promise.resolve(found);
        return new Promise((resolve, reject) => {
          const timeout = setTimeout(() => {
            queue.off('message', read);
            reject(new Error('Visitor websocket notice timed out'));
          }, 3000);
          function read(message) {
            if (!predicate(message)) return;
            clearTimeout(timeout);
            queue.off('message', read);
            resolve(message);
          }
          queue.on('message', read);
        });
      },
    };
  }
  function deniedUpgrade(cookie, requestOrigin, query = '') {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(liveAddress + query, {
        headers: { ...headers, Origin: requestOrigin, Cookie: cookie }, handshakeTimeout: 2000,
      });
      sockets.add(socket);
      socket.once('error', reject);
      socket.once('open', () => reject(new Error('Unexpected visitor websocket admission')));
      socket.once('unexpected-response', (request, response) => {
        response.resume();
        resolve(response.statusCode);
        request.destroy();
      });
    });
  }
  return { app, dbPath: database.path, sockets, call, account, visitor, deniedUpgrade };
}

const pin = (linkId, scope) => ({ 'X-MonApp-Visit': linkId, ...(scope && { 'X-MonApp-Visit-Scope': scope }) });
const note = (id, fields = {}) => ({ id, type: 'sticky', text: 'Note', x: 0, y: 0, w: 188, h: 160, ...fields });
const notice = type => message => message.type === type;

test('visitor channel follows both ledgers with opaque scope, guarded note metadata and revocation', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const owner = await f.account('Lou');
  const boardObjects = [note('plain-import', { linkUrl: destination }), note('rich-import'), note('locked-import', { locked: true }),
    note('group-a', { groupId: 'made-by-owner' }), note('group-b', { groupId: 'made-by-owner' })];
  const imported = await f.call('/api/boards/import', { cookie: owner.cookie, method: 'POST', extraHeaders: { 'X-MonApp-Account': owner.id },
    body: { format: 'canevif-board', version: 2, name: 'Recette direct visiteur',
      scene: { objects: boardObjects, textFormats: [{ objectId: 'rich-import', format: { version: 1,
        label: { basis: 'Note', runs: [{ start: 0, end: 4, link: destination }] } } }] } } });
  assert.equal(imported.status, 201);
  const { id } = imported.data.board;
  const path = `/api/boards/${id}`;
  const member = connectBoard(f.app.url, id, owner.cookie, [['account', owner.id]], headers);
  f.sockets.add(member.socket);
  await member.open;
  const ownerState = await member.next(notice('snapshot'));
  assert.equal(ownerState.visitorContribution, true);
  const delegated = await f.call(path + '/read-grants', { cookie: owner.cookie, method: 'POST',
    extraHeaders: { 'X-MonApp-Account': owner.id }, body: { label: 'Flux témoin', lifetime: '1h' } });
  assert.equal(delegated.status, 201);

  const issued = await f.call(path + '/visitor-link', { cookie: owner.cookie, method: 'POST', body: { role: 'contribute', durationHours: 1 } });
  assert.equal(issued.status, 201);
  const { link, token } = issued.data;
  const redeem = () => f.call('/api/visitors/redeem', { method: 'POST', body: { token } });
  const [a, b] = await Promise.all([redeem(), redeem()]);
  assert.equal(a.status, 200);
  assert.equal(b.status, 200);
  assert.equal(await f.deniedUpgrade(a.cookie, 'https://other.example.test'), 403);
  assert.equal(await f.deniedUpgrade(a.cookie, origin, '?linkId=' + link.id), 404);
  assert.equal(await f.deniedUpgrade(owner.cookie, origin), 401);
  let first = f.visitor(a.cookie);
  await first.opened;
  first.socket.send(JSON.stringify({ type: 'join', linkId: link.id }));
  const ready = await first.next(notice('ready'));
  assert.deepEqual(ready, { type: 'ready', revision: 0, writable: true, participants: 1, scope: ready.scope });
  assert.match(ready.scope, /^[a-f0-9]{64}$/u);
  const second = f.visitor(b.cookie);
  await second.opened;
  second.socket.send(JSON.stringify({ type: 'join', linkId: link.id }));
  const other = await second.next(notice('ready'));
  assert.notEqual(other.scope, ready.scope);
  assert.equal(other.participants, 2);
  assert.deepEqual(await first.next(message => message.type === 'board-changed' && message.participants === 2),
    { type: 'board-changed', revision: 0, writable: true, participants: 2 });
  first.socket.close();
  await first.closed;
  first = f.visitor(a.cookie);
  await first.opened;
  first.socket.send(JSON.stringify({ type: 'join', linkId: link.id }));
  assert.equal((await first.next(notice('ready'))).scope, ready.scope);
  const mismatched = f.visitor(a.cookie);
  await mismatched.opened;
  mismatched.socket.send(JSON.stringify({ type: 'join', linkId: randomUUID() }));
  assert.deepEqual(await mismatched.next(notice('ended')), { type: 'ended' });
  await mismatched.closed;

  const pull = (suffix = '') => f.call(snapshots + suffix, { cookie: a.cookie, extraHeaders: pin(link.id) });
  const before = await pull();
  assert.equal(before.status, 200);
  assert.deepEqual(before.data.contribution, { writable: true, notes: [
    { id: 'plain-import', createdRevision: -5, textEditable: true },
    { id: 'rich-import', createdRevision: -4, textEditable: false },
  ] });
  assert.equal(JSON.stringify(before.data).includes(destination), false);

  const submit = (body, scope = ready.scope) =>
    f.call('/api/visitors/notes', { cookie: a.cookie, method: 'POST', extraHeaders: pin(link.id, scope), body });
  const edit = (objectId, expectedCreatedRevision, patch, expected) =>
    ({ id: randomUUID(), kind: 'update', objectId, expectedCreatedRevision, expected, patch });
  const write = (target, observed, patch, expected, scope) => submit(edit(target, observed, patch, expected), scope);
  const memberWrite = async body => {
    const op = { id: randomUUID(), ...body };
    member.send({ type: 'op', op, draftScope: ownerState.draftScope });
    const result = await member.next(message => (message.type === 'op' && message.op.id === op.id)
      || (message.type === 'error' && message.opId === op.id));
    assert.equal(result.type, 'op', result.message);
    return result;
  };
  assert.equal((await write('plain-import', -5, { text: 'mauvaise portée' }, { text: 'Note' }, other.scope)).status, 401);
  assert.equal((await write('group-a', -2, { x: 42, y: 12 }, { x: 0, y: 0 })).data.code, 'visitor_note_grouped');
  assert.equal((await write('rich-import', -4, { text: 'format perdu' }, { text: 'Note' })).data.code, 'rich_text_edit_required');
  const move = edit('rich-import', -4, { x: 70, y: 20 }, { x: 0, y: 0 });
  const moved = await submit(move);
  assert.equal(moved.status, 200);
  const visitorCommit = await member.next(message => message.type === 'op' && message.revision === moved.data.revision);
  assert.deepEqual(visitorCommit.op.patch, { x: 70, y: 20 });
  assert.deepEqual(await second.next(message => message.type === 'board-changed' && message.revision === moved.data.revision),
    { type: 'board-changed', revision: moved.data.revision, writable: true, participants: 2 });

  const memberCommit = await memberWrite({ kind: 'update', objectId: 'plain-import', patch: { text: 'Côté membre' } });
  await first.next(message => message.type === 'board-changed' && message.revision === memberCommit.revision);
  const after = await pull();
  assert.equal(after.data.objects.find(object => object.id === 'plain-import').text, 'Côté membre');
  assert.equal(after.data.objects.find(object => object.id === 'rich-import').x, 70);
  const feed = await f.call(`/api/v1/boards/${id}/changes`, { extraHeaders: { Authorization: 'Bearer ' + delegated.data.token } });
  assert.equal(feed.status, 200);
  assert.deepEqual(feed.data, { afterRevision: 0, throughRevision: memberCommit.revision, nextCursor: null, changes: [
    { revision: moved.data.revision, kind: 'update', objectId: 'rich-import' },
    { revision: memberCommit.revision, kind: 'update', objectId: 'plain-import' },
  ] });

  const workshop = body => f.call(path + '/private-workshop', { cookie: owner.cookie, method: 'POST', body });
  const started = await workshop({ action: 'start', anonymous: false, allowOthersToClose: false });
  assert.equal(started.status, 200);
  await first.next(message => message.type === 'board-changed' && message.writable === false);
  const paused = await pull('?version=' + after.data.version);
  assert.equal(paused.data.revision, after.data.revision);
  assert.equal(paused.data.contribution.writable, false);
  assert.equal((await write('plain-import', -5, { text: 'pause' }, { text: 'Côté membre' })).data.code, 'visitor_private_workshop');
  assert.equal((await workshop({ action: 'close', roundId: started.data.round.id })).status, 200);
  await first.next(message => message.type === 'board-changed' && message.writable === true && message.revision === paused.data.revision);

  const sameMove = await submit(move);
  assert.deepEqual(sameMove.data, { ...moved.data, duplicate: true });
  await memberWrite({ kind: 'update', objectId: 'rich-import', patch: { locked: true } });
  assert.equal((await submit(move)).data.code, 'object_locked');
  await memberWrite({ kind: 'update', objectId: 'rich-import', patch: { locked: false, groupId: 'made-by-owner' } });
  assert.equal((await submit(move)).data.code, 'visitor_note_grouped');

  const plainEdit = edit('plain-import', -5, { text: 'Côté visiteur' }, { text: 'Côté membre' });
  assert.equal((await submit(plainEdit)).status, 200);
  await memberWrite({ kind: 'delete', objectId: 'plain-import' });
  assert.equal((await submit(plainEdit)).status, 404);
  await memberWrite({ kind: 'create', object: note('plain-import', { linkUrl: destination, text: 'Côté visiteur' }) });
  assert.equal((await submit(plainEdit)).data.code, 'object_replaced');

  const revoked = await f.call(path + '/visitor-link/' + link.id, { cookie: owner.cookie, method: 'DELETE' });
  assert.equal(revoked.status, 200);
  for (const socket of [first, second]) {
    assert.deepEqual(await socket.next(notice('ended')), { type: 'ended' });
    await socket.closed;
  }
  assert.equal((await pull()).status, 401);
  assert.equal(await f.deniedUpgrade(a.cookie, origin), 401);
});

test('a session leave ends only that live visitor and expiry ends the remaining live visitor', { timeout: 12_000 }, async t => {
  const f = await fixture(t);
  const owner = await f.account('Nour');
  const created = await f.call('/api/boards', { cookie: owner.cookie, method: 'POST', body: { name: 'Session visiteur éphémère' } });
  assert.equal(created.status, 201);
  const issued = await f.call(`/api/boards/${created.data.board.id}/visitor-link`, {
    cookie: owner.cookie, method: 'POST', body: { durationHours: 1, role: 'contribute' },
  });
  assert.equal(issued.status, 201);
  const { link, token } = issued.data;
  async function admitted() {
    const redeemed = await f.call('/api/visitors/redeem', { method: 'POST', body: { token } });
    assert.equal(redeemed.status, 200);
    const live = f.visitor(redeemed.cookie);
    await live.opened;
    live.socket.send(JSON.stringify({ type: 'join', linkId: link.id }));
    await live.next(notice('ready'));
    return { live, cookie: redeemed.cookie };
  }
  const leaving = await admitted();
  const remaining = await admitted();
  const result = await f.call('/api/visitors/session', { cookie: leaving.cookie, method: 'DELETE', extraHeaders: pin(link.id) });
  assert.equal(result.status, 200);
  assert.deepEqual(await leaving.live.next(notice('ended')), { type: 'ended' });
  await leaving.live.closed;
  assert.equal((await remaining.live.next(message => message.type === 'board-changed' && message.participants === 1)).revision, 0);

  const database = new DatabaseSync(f.dbPath);
  try {
    assert.equal(database.prepare('UPDATE board_visitor_links SET expires_at = ? WHERE id = ?').run(Date.now() - 1, link.id).changes, 1);
  } finally { database.close(); }
  assert.deepEqual(await remaining.live.next(notice('ended')), { type: 'ended' });
  await remaining.live.closed;
  assert.equal((await f.call(snapshots, { cookie: remaining.cookie, extraHeaders: pin(link.id) })).status, 401);
});

test('an organization placement permanently revokes a personal contribution link and preserves confirmed notes', { timeout: 12_000 }, async t => {
  const f = await fixture(t);
  const owner = await f.account('Lina');
  const created = await f.call('/api/boards', { cookie: owner.cookie, method: 'POST', body: { name: 'Tableau personnel de recette' } });
  assert.equal(created.status, 201);
  const boardId = created.data.board.id;
  const organization = await f.call('/api/organizations', { cookie: owner.cookie, method: 'POST', body: { name: 'Organisation de recette' } });
  assert.equal(organization.status, 201);
  const organizationId = organization.data.organization.id;
  const linkPath = `/api/boards/${boardId}/visitor-link`;
  const issueLink = () => f.call(linkPath, { cookie: owner.cookie, method: 'POST', body: { durationHours: 1, role: 'contribute' } });
  const issued = await issueLink();
  assert.equal(issued.status, 201);
  const { link, token } = issued.data;
  const redeem = () => f.call('/api/visitors/redeem', { method: 'POST', body: { token } });
  const guest = await redeem();
  assert.equal(guest.status, 200);
  const live = f.visitor(guest.cookie);
  await live.opened;
  live.socket.send(JSON.stringify({ type: 'join', linkId: link.id }));
  const ready = await live.next(notice('ready'));
  const guestHeaders = pin(link.id, ready.scope);
  const snapshot = () => f.call(snapshots, { cookie: guest.cookie, extraHeaders: guestHeaders });
  const submit = body => f.call('/api/visitors/notes', { cookie: guest.cookie, method: 'POST', extraHeaders: guestHeaders, body });
  const confirmedNote = note(randomUUID(), { text: 'Contribution acquittée' });
  const create = { id: randomUUID(), kind: 'create', object: confirmedNote };
  const confirmed = await submit(create);
  assert.equal(confirmed.status, 200);
  assert.equal((await snapshot()).data.revision, confirmed.data.revision);
  const pending = { id: randomUUID(), kind: 'create', object: note(randomUUID(), { text: 'Contribution hors portée' }) };

  const database = new DatabaseSync(f.dbPath);
  try {
    database.exec('PRAGMA foreign_keys = ON');
    // The product has no personal-to-organization move. Exercise a persisted migration on the real schema.
    const placed = database.prepare('INSERT INTO organization_boards (board_id, organization_id, space_id) VALUES (?, ?, NULL)').run(boardId, organizationId);
    assert.equal(placed.changes, 1);
    assert.deepEqual(await live.next(notice('ended')), { type: 'ended' });
    await live.closed;
    assert.equal((await snapshot()).status, 401);
    assert.equal((await submit(pending)).status, 401);
    assert.equal((await submit(create)).status, 401);
    const unplaced = database.prepare('DELETE FROM organization_boards WHERE board_id = ? AND organization_id = ?').run(boardId, organizationId);
    assert.equal(unplaced.changes, 1);
  } finally { database.close(); }

  assert.equal((await snapshot()).status, 401);
  assert.equal((await submit(pending)).status, 401);
  assert.equal((await submit(create)).status, 401);
  assert.equal(await f.deniedUpgrade(guest.cookie, origin), 401);
  assert.equal((await redeem()).status, 404);
  const owned = await f.call(`/api/boards/${boardId}`, { cookie: owner.cookie });
  assert.equal(owned.status, 200);
  assert.equal(owned.data.visitorContribution, true);
  assert.equal(owned.data.revision, confirmed.data.revision);
  assert.deepEqual(owned.data.objects, [confirmedNote]);
  const replacement = await issueLink();
  assert.equal(replacement.status, 201);
  assert.notEqual(replacement.data.link.id, link.id);
});
