import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import { request as httpRequest } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { WebSocket } from 'ws';
import { connectBoard, startServer, temporaryDatabase } from './support.mjs';

const origin = 'https://boards.example.test:8443';
const host = new URL(origin).host;
const livePath = '/api/visitors/live';
const snapshots = '/api/visitors/board';
const headers = { Host: host, Origin: origin };
const destination = 'https://private.example.test/target';

async function fixture(t, initialFactory) {
  const database = await temporaryDatabase();
  const sockets = new Set();
  let app;
  t.after(async () => {
    try { for (const socket of sockets) socket.terminate(); await app?.close(); }
    finally { await database.close(); }
  });
  const env = { CANEVIF_PUBLIC_ORIGIN: origin, CANEVIF_VISITOR_LINKS: '1', CANEVIF_VISITOR_CONTRIBUTION: '1',
    CANEVIF_OIDC_ISSUER: undefined, CANEVIF_OIDC_CLIENT_ID: undefined, CANEVIF_OIDC_CLIENT_SECRET: undefined };
  function start(factory) {
    const previous = new Map(Object.keys(env).map(key => [key, process.env[key]]));
    try {
      for (const [key, value] of Object.entries(env)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      const options = { staticDir: null, secureCookies: true };
      if (!factory) return startServer(database.path, options);
      const instance = factory({ dbPath: database.path, authRateLimit: false, ...options });
      instance.server.listen(0, '127.0.0.1');
      return once(instance.server, 'listening').then(() => ({
        url: `http://127.0.0.1:${instance.server.address().port}`, close: instance.close,
      }));
    } finally {
      for (const [key, value] of previous) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  }
  app = await start(initialFactory);
  async function restart(factory) {
    for (const socket of sockets) socket.terminate();
    sockets.clear();
    await app.close();
    app = undefined;
    app = await start(factory);
  }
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
  const liveAddress = () => app.url.replace(/^http/u, 'ws') + livePath;
  function visitor(cookie, protocols = []) {
    const socket = new WebSocket(liveAddress(), protocols, { headers: { ...headers, Cookie: cookie } });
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
      const socket = new WebSocket(liveAddress() + query, {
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
  return { get app() { return app; }, restart, dbPath: database.path, sockets, call, account, visitor, deniedUpgrade };
}

const pin = (linkId, scope) => ({ 'X-Canevif-Visit': linkId, ...(scope && { 'X-Canevif-Visit-Scope': scope }) });
const note = (id, fields = {}) => ({ id, type: 'sticky', text: 'Note', x: 0, y: 0, w: 188, h: 160, ...fields });

const freeTextHeader = { 'X-Canevif-Visitor-Free-Text': '1' };
const freeTextStyleHeader = { 'X-Canevif-Visitor-Free-Text-Style': '1' };

async function freeTextStyleFixture(t, previous) {
  const f = await fixture(t, previous);
  const owner = await f.account('Membre atelier style texte');
  const account = { cookie: owner.cookie, extraHeaders: { 'X-Canevif-Account': owner.id } };
  const text = note('paragraph-style', { type: 'text', text: 'Texte enrichi' });
  const locked = note('paragraph-locked', { type: 'text', locked: true });
  const grouped = note('paragraph-grouped', { type: 'text', groupId: 'mixed' });
  const other = note('sticky-style-control');
  const rooms = [note('breakout-style-a', { type: 'frame', text: 'Salle A', x: 500, w: 300, h: 250 }),
    note('breakout-style-b', { type: 'frame', text: 'Salle B', x: 900, w: 300, h: 250 })];
  const format = { version: 1, label: { basis: text.text, runs: [{ start: 0, end: 5, bold: true, link: destination }] } };
  const imported = await f.call('/api/boards/import', { ...account, method: 'POST', body: {
    format: 'canevif-board', version: 2, name: 'Style de texte visiteur', scene: {
      objects: [text, locked, grouped, other, ...rooms], textFormats: [{ objectId: text.id, format }],
    },
  } });
  assert.equal(imported.status, 201);
  const path = `/api/boards/${imported.data.board.id}`;
  const issued = await f.call(`${path}/visitor-link`, { ...account, method: 'POST', body: { role: 'contribute', durationHours: 1 } });
  assert.equal(issued.status, 201);
  const { link, token } = issued.data;
  async function guest() {
    const admitted = await f.call('/api/visitors/redeem', { method: 'POST', body: { token } });
    assert.equal(admitted.status, 200);
    const live = f.visitor(admitted.cookie);
    await live.opened;
    live.socket.send(JSON.stringify({ type: 'join', linkId: link.id }));
    const ready = await live.next(notice('ready'));
    return { cookie: admitted.cookie, extraHeaders: pin(link.id, ready.scope), live, ready };
  }
  const a = await guest();
  const b = await guest();
  const read = async (session = a, caps = { ...freeTextHeader, ...freeTextStyleHeader }, version) => {
    const response = await f.call(snapshots + (version ? `?version=${version}` : ''), {
      cookie: session.cookie, extraHeaders: { ...session.extraHeaders, ...caps },
    });
    assert.equal(response.status, 200);
    assert.equal(JSON.stringify(response.data).includes(destination), false);
    return response.data;
  };
  const submit = (body, session = a, caps = { ...freeTextHeader, ...freeTextStyleHeader }) => f.call('/api/visitors/notes', {
    method: 'POST', cookie: session.cookie, extraHeaders: { ...session.extraHeaders, ...caps }, body,
  });
  const initial = await read();
  const generation = initial.contribution.freeText.objects.find(object => object.id === text.id).createdRevision;
  const change = (field, before, after, id = text.id, incarnation = generation) => ({ id: randomUUID(), kind: 'update', objectType: 'text',
    freeTextStyle: true, objectId: id, expectedCreatedRevision: incarnation, expected: { [field]: before }, patch: { [field]: after } });
  const history = (original, kind = 'undo') => ({ id: randomUUID(), kind, objectType: 'text', freeTextStyle: true, targetOperationId: original.id });
  const confirm = async (body, session, caps) => {
    const result = await submit(body, session, caps);
    assert.equal(result.status, 200, result.data.code);
    return result.data;
  };
  return { f, owner, account, path, text, locked, grouped, other, rooms, format, link, generation, a, b, read, submit, confirm, change, history, initial };
}

test('la liaison en direct suit la visite du lien qu’elle nomme, jamais celle d’un autre', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const owner = await f.account('Animation');
  const account = { cookie: owner.cookie, extraHeaders: { 'X-Canevif-Account': owner.id } };
  const visits = [];
  for (const name of ['Premier', 'Second']) {
    const { data: { board } } = await f.call('/api/boards', { ...account, method: 'POST', body: { name } });
    const { data: { link, token } } = await f.call(`/api/boards/${board.id}/visitor-link`, { ...account, method: 'POST', body: { role: 'contribute', durationHours: 1 } });
    const admitted = await f.call('/api/visitors/redeem', { method: 'POST', body: { token } });
    visits.push({ id: link.id, last: admitted.cookie, own: admitted.cookie.replace('=', `_${link.id}=`) });
  }
  const [first, second] = visits;
  const cookies = `${second.last}; ${first.own}; ${second.own}`;
  const joins = async (cookie, protocols, linkId) => {
    const live = f.visitor(cookie, protocols);
    await live.opened;
    live.socket.send(JSON.stringify({ type: 'join', linkId }));
    const joined = await Promise.race([live.next(notice('ready')).then(() => true, () => false), live.closed.then(() => false)]);
    live.socket.close();
    await live.closed;
    return joined;
  };
  for (const { id } of visits) assert.equal(await joins(cookies, `canevif-visit.${id}`, id), true);
  assert.equal(await joins(cookies, [], second.id), true, 'une page d’avant suit la dernière visite');
  assert.equal(await joins(second.last, `canevif-visit.${first.id}`, first.id), false, 'le témoin d’un autre lien n’ouvre rien');
  assert.equal(await joins(cookies, `canevif-visit.${first.id}`, second.id), false);
});

test('guest free-text style capability fences individual edits, history, links and old clients', { timeout: 20_000 }, async t => {
  const { f, owner, account, path, text, locked, grouped, other, rooms, format, link, a, b, generation, read, submit, confirm, change, history, initial } = await freeTextStyleFixture(t);
  assert.deepEqual(initial.contribution.freeTextStyle.history, { undo: false, redo: false });
  assert.deepEqual(initial.contribution.freeText.objects.map(object => object.id), [text.id]);
  const legacy = await read(a, freeTextHeader, initial.version);
  assert.notEqual(legacy.version, initial.version);
  assert.equal(legacy.contribution.freeTextStyle, undefined);
  assert.equal((await read(a, freeTextStyleHeader)).contribution.freeTextStyle, undefined);
  assert.equal((await read(a, { ...freeTextHeader, 'X-Canevif-Visitor-Free-Text-Style': ['1', '1'] })).contribution.freeTextStyle, undefined);
  assert.equal((await read(a, undefined, initial.version)).unchanged, true);

  const color = change('textColor', null, '#345678');
  assert.equal((await submit(color, a, freeTextHeader)).status, 400);
  const { freeTextStyle, ...unmarked } = color;
  assert.equal((await submit(unmarked)).status, 400);
  assert.equal((await submit({ ...color, freeTextStyle: false })).status, 400);
  assert.equal((await submit({ ...color, expected: { x: 0, y: 0 }, patch: { x: 20, y: 20 } })).status, 400);
  assert.equal((await submit({ ...color, expectedCreatedRevision: generation + 1 })).data.code, 'object_replaced');
  assert.equal((await submit(change('textColor', null, '#abc'))).status, 400);
  assert.equal((await submit(change('fontSize', null, 2))).status, 400);
  assert.equal((await submit(change('fontWeight', null, 'heavy'))).status, 400);
  assert.equal((await submit(change('fontStyle', null, 'italic', other.id))).status, 404);
  const database = new DatabaseSync(f.dbPath, { readOnly: true });
  const generations = new Map(database.prepare('SELECT id, created_revision FROM board_objects WHERE board_id = ?').all(path.split('/').at(-1))
    .map(row => [row.id, row.created_revision]));
  database.close();
  assert.equal((await submit(change('fontStyle', null, 'italic', locked.id, generations.get(locked.id)))).data.code, 'object_locked');
  assert.equal((await submit(change('fontStyle', null, 'italic', grouped.id, generations.get(grouped.id)))).data.code, 'visitor_note_grouped');
  assert.equal((await read()).revision, initial.revision);

  const projection = await read(a, { ...freeTextHeader, ...freeTextStyleHeader,
    'X-Canevif-Visit-Projection-Channel': a.ready.projectionChannel });
  assert.match(projection.projectionBasis, /^[a-f0-9]{64}$/u);
  a.live.socket.send(JSON.stringify({ type: 'projection-base', basis: projection.projectionBasis }));
  const ordinaryMove = await confirm({ id: randomUUID(), kind: 'update', objectId: other.id, expectedCreatedRevision: generations.get(other.id),
    expected: { x: 0, y: 0 }, patch: { x: 20, y: 15 } }, b);
  const delta = await a.live.next(message => message.type === 'projection-delta' && message.revision === ordinaryMove.revision);
  assert.deepEqual(delta.freeTextStyleHistory, { undo: false, redo: false });
  a.live.socket.send(JSON.stringify({ type: 'projection-applied', ack: delta.ack }));

  const member = connectBoard(f.app.url, path.split('/').at(-1), owner.cookie, [['account', owner.id], ['noteTextStyleResets', '1']], headers);
  f.sockets.add(member.socket);
  await member.open;
  const memberInitial = await member.next(notice('snapshot'));
  const first = await confirm(color);
  await a.live.next(notice('projection-refresh'));
  assert.deepEqual((await confirm(color)), { ...first, duplicate: true });
  assert.equal((await read()).contribution.history.undo, color.id);
  assert.deepEqual((await read()).contribution.freeTextStyle.history, { undo: true, redo: false });
  assert.equal((await read(a, freeTextHeader)).contribution.history.undo, null);
  assert.equal((await submit(history(color), a, freeTextHeader)).status, 400);
  const { freeTextStyle: marker, ...oldUndo } = history(color);
  assert.equal((await submit(oldUndo, a, freeTextHeader)).data.code, 'visitor_history_unavailable');
  const move = { id: randomUUID(), kind: 'update', objectType: 'text', objectId: text.id, expectedCreatedRevision: generation,
    expected: { x: 0, y: 0 }, patch: { x: 31, y: -12 } };
  await confirm(move, b, freeTextHeader);
  await confirm(change('fontStyle', null, 'italic'), b);
  const undone = await confirm(history(color));
  const oldMemberSnapshot = await member.next(message => message.type === 'snapshot' && message.revision === undone.revision);
  assert.deepEqual(oldMemberSnapshot.objects.find(object => object.id === text.id), { ...text, ...move.patch, fontStyle: 'italic' });
  await confirm(history(color, 'redo'));
  for (const [field, before, after] of [['fontSize', null, 32], ['fontSize', 32, null], ['fontWeight', null, 'bold'], ['textAlign', null, 'right']]) {
    await confirm(change(field, before, after));
  }
  const changed = change('textColor', '#345678', '#456789');
  await confirm(changed);
  await confirm(change('textColor', '#456789', '#abcdef'), b);
  await confirm(change('textColor', '#abcdef', '#456789'), b);
  assert.equal((await submit(history(changed))).data.code, 'visitor_history_conflict');
  const scene = await f.call(path, account);
  assert.deepEqual(scene.data.objects.find(object => object.id === text.id), { ...text, ...move.patch,
    fontStyle: 'italic', fontWeight: 'bold', textAlign: 'right', textColor: '#456789' });
  const archive = await f.call(`${path}/native-archive`, { ...account, extraHeaders: { ...account.extraHeaders,
    'X-Canevif-Native-Archive-Version': '2', 'X-Canevif-Native-Archive-Links': '1' } });
  assert.deepEqual(archive.data.textFormats, [{ objectId: text.id, format }]);
  member.send({ type: 'breakout-start', draftScope: memberInitial.draftScope,
    rooms: rooms.map(room => ({ frameId: room.id, name: room.text })), assignments: [], lockNavigation: true });
  const breakout = await member.next(message => message.type === 'breakout-state' && message.session);
  const boxed = await read();
  assert.equal(boxed.contribution.freeTextStyle, undefined);
  assert.equal(boxed.contribution.freeText.objects.find(object => object.id === text.id).createdRevision, generation);
  assert.equal((await submit(change('textColor', '#456789', '#654321'))).data.code, 'visitor_free_text_style_unavailable');
  member.send({ type: 'breakout-stop', draftScope: memberInitial.draftScope, id: breakout.session.id });
  await member.next(message => message.type === 'breakout-state' && !message.session);
  assert.ok((await read()).contribution.freeTextStyle);
  const workshop = await f.call(`${path}/private-workshop`, { ...account, method: 'POST', body: { action: 'start', anonymous: true, allowOthersToClose: false } });
  assert.equal(workshop.status, 200);
  assert.equal((await read()).contribution.writable, false);
  assert.equal((await submit(change('textColor', '#456789', '#654321'))).data.code, 'visitor_private_workshop');
  assert.equal((await f.call(`${path}/private-workshop`, { ...account, method: 'POST', body: { action: 'close', roundId: workshop.data.round.id } })).status, 200);
  assert.equal((await f.call(`${path}/visitor-link/${link.id}`, { ...account, method: 'DELETE' })).status, 200);
  assert.equal((await submit(color)).status, 401);
});

for (const variable of ['CANEVIF_FREE_TEXT_STYLE_PREVIOUS_55', 'CANEVIF_FREE_TEXT_STYLE_PREVIOUS_B101']) {
  test(`guest free-text style survives rolling downgrade with ${variable}`, {
    timeout: 30_000, skip: process.env[variable] ? false : `Set ${variable} to the exact historical server/index.mjs`,
  }, async t => {
    const { createCanevifServer: previous } = await import(pathToFileURL(process.env[variable]).href);
    const { f, account, path, text, a, read, submit, confirm, change, history, initial } = await freeTextStyleFixture(t, previous);
    assert.equal(initial.contribution.freeTextStyle, undefined);
    await f.restart(undefined, true);
    const now = await read();
    assert.deepEqual(now.contribution.freeTextStyle.history, { undo: false, redo: false });
    const color = change('textColor', null, '#345678');
    const receipt = await confirm(color);
    await f.restart(previous, true);
    const old = await read();
    assert.equal(old.contribution.freeTextStyle, undefined);
    assert.equal(old.contribution.history.undo, null);
    assert.equal(old.objects.find(object => object.id === text.id).textColor, '#345678');
    assert.equal((await submit(history(color))).status, 400);
    const { freeTextStyle: marker, ...oldCommand } = history(color);
    assert.equal((await submit(oldCommand, a, freeTextHeader)).data.code, 'visitor_history_unavailable');
    assert.equal((await f.call(path, account)).data.revision, receipt.revision);
    await f.restart(undefined, true);
    assert.equal((await read()).contribution.history.undo, color.id);
    await confirm(history(color));
    assert.equal(Object.hasOwn((await read()).objects.find(object => object.id === text.id), 'textColor'), false);
    await confirm(history(color, 'redo'));
    assert.equal((await read()).objects.find(object => object.id === text.id).textColor, '#345678');
  });
}
const notice = type => message => message.type === type;

const connectorCapability = { 'X-Canevif-Visitor-Connectors': '1' };
const connectorSnapshotCapabilities = { ...connectorCapability, 'X-Canevif-Visitor-Basic-Shapes': '1' };

async function guestConnectorFixture(t, additionalScene = {}) {
  const f = await fixture(t);
  const owner = await f.account('Membre de recette des connecteurs');
  const ownerAccess = { cookie: owner.cookie, extraHeaders: { 'X-Canevif-Account': owner.id } };
  const from = note('ancre-post-it', { x: -180, y: 25 });
  const to = { id: 'ancre-rectangle', type: 'rect', x: 120, y: 80, w: 140, h: 90 };
  const spare = { id: 'ancre-ellipse', type: 'ellipse', x: 240, y: 210, w: 100, h: 80 };
  const grouped = note('ancre-groupee', { groupId: 'groupe-recette' });
  const locked = note('ancre-verrouillee', { locked: true });
  const frame = { id: 'zone-ancre', type: 'frame', x: -240, y: -230, w: 460, h: 310 };
  const nested = note('ancre-imbriquee', { frameParentId: frame.id, y: -100 });
  const control = { ...to, id: 'ancre-interactive', x: 350, text: 'Condition de recette', prototypeControl: 'checkbox' };
  async function importBoard(name, objects, textFormats) {
    const body = textFormats ? { format: 'canevif-board', version: 2, name, scene: { objects, textFormats } } : { name, objects };
    const response = await f.call('/api/boards/import', { ...ownerAccess, method: 'POST', body });
    assert.equal(response.status, 201, response.data?.code);
    return response.data.board;
  }
  const board = await importBoard('Extrémités de recette visiteur',
    [from, to, spare, grouped, locked, frame, nested, control, ...(additionalScene.objects ?? [])], additionalScene.textFormats);
  const path = '/api/boards/' + board.id;
  const ownerCall = (path, options) => f.call(path, { ...ownerAccess, ...options });
  const memberCall = (suffix = '', options) => ownerCall(path + suffix, options);
  async function member(boardId = board.id) {
    const live = connectBoard(f.app.url, boardId, owner.cookie, [['account', owner.id]], headers);
    f.sockets.add(live.socket);
    await live.open;
    const { draftScope } = await live.next(notice('snapshot'));
    return { live, draftScope, async write(operation) {
      const op = { id: randomUUID(), ...operation };
      live.send({ type: 'op', draftScope, op });
      const reply = await live.next(message => message.op?.id === op.id || message.opId === op.id);
      assert.equal(reply.type, 'op', reply.code);
      return reply.revision;
    } };
  }
  async function issue(role) {
    const issued = await memberCall('/visitor-link', { method: 'POST', body: { role, durationHours: 1 } });
    assert.equal(issued.status, 201, issued.data?.code);
    const { link, token } = issued.data;
    const redeemed = await f.call('/api/visitors/redeem', { method: 'POST', body: { token } });
    assert.equal(redeemed.status, 200);
    return { link, cookie: redeemed.cookie };
  }
  async function connect(actor) {
    const live = f.visitor(actor.cookie);
    await live.opened;
    const send = message => live.socket.send(JSON.stringify(message));
    send({ type: 'join', linkId: actor.link.id });
    return { ...live, send, ready: await live.next(notice('ready')) };
  }
  const get = (actor, extra = connectorSnapshotCapabilities, version) =>
    f.call(snapshots + (version ? '?version=' + encodeURIComponent(version) : ''), {
      cookie: actor.cookie, extraHeaders: { ...pin(actor.link.id), ...extra },
    });
  const post = (actor, scope, body, extra = connectorSnapshotCapabilities) => f.call('/api/visitors/notes', {
    method: 'POST', cookie: actor.cookie, body, extraHeaders: { ...pin(actor.link.id, scope), ...extra },
  });
  const anchor = (snapshot, object) => {
    const permission = [...snapshot.contribution.notes, ...snapshot.contribution.basicShapes.objects].find(item => item.id === object.id);
    assert.equal(permission?.connectorAnchor, true, 'Expected visible connector anchor ' + object.id);
    assert.ok(Number.isSafeInteger(permission.createdRevision));
    return { objectId: object.id, createdRevision: permission.createdRevision };
  };
  const command = (from, to) => ({ id: randomUUID(), kind: 'connect', connectorId: randomUUID(), from, to });
  return { restart: f.restart, dbPath: f.dbPath, from, to, spare, grouped, locked, nested, control, board,
    importBoard, ownerCall, memberCall, member, issue, connect, get, post, anchor, command };
}

test('guest round notes negotiate creation only and keep native history, projection and access checks', { timeout: 15_000 }, async t => {
  const f = await guestConnectorFixture(t);
  const guest = await f.issue('contribute');
  const active = await f.connect(guest);
  const caps = { 'X-Canevif-Visitor-Round-Notes': '1' };
  const submit = (body, extra = caps) => f.post(guest, active.ready.scope, body, extra);
  const snapshot = async (extra = caps, version) => (await f.get(guest, extra, version)).data;
  const legacy = await snapshot({});
  assert.equal(legacy.contribution.roundNotes, undefined);
  const current = await snapshot(caps, legacy.version);
  assert.equal(current.contribution.roundNotes, true);
  assert.notEqual(current.version, legacy.version);
  assert.equal((await snapshot({}, current.version)).version, legacy.version);
  const object = note(randomUUID(), { shape: 'ellipse', w: 160, color: '#cbdcfa' });
  const create = { id: randomUUID(), kind: 'create', object };
  assert.equal((await f.post(guest, '0'.repeat(64), create, caps)).status, 401);
  for (const value of [undefined, '0', ['1', '1']]) {
    assert.equal((await submit(create, value ? { 'X-Canevif-Visitor-Round-Notes': value } : {})).status, 400);
  }
  for (const fields of [{ shape: 'rectangle' }, { shape: null }, { locked: true }, { frameParentId: f.nested.frameParentId },
    { type: 'text', color: undefined }, { type: 'ellipse' }]) {
    assert.equal((await submit({ ...create, object: { ...object, ...fields } }, { ...caps, 'X-Canevif-Visitor-Free-Text': '1' })).status, 400);
  }
  assert.equal((await snapshot()).revision, current.revision);
  const created = await submit(create);
  assert.equal(created.status, 200, created.data.code);
  assert.deepEqual((await submit(create)).data, { ...created.data, duplicate: true });
  assert.equal((await submit({ ...create, object: { ...object, shape: undefined } })).status, 409);
  const projected = await snapshot({ ...caps, 'X-Canevif-Visit-Projection-Channel': active.ready.projectionChannel });
  assert.equal(projected.contribution.roundNotes, true);
  assert.equal(projected.contribution.history.undo, create.id);
  assert.deepEqual(projected.objects.find(item => item.id === object.id), object);
  active.send({ type: 'projection-base', basis: projected.projectionBasis });
  const update = { id: randomUUID(), kind: 'update', objectId: object.id, expectedCreatedRevision: created.data.createdRevision };
  assert.equal((await submit({ ...update, expected: { shape: 'ellipse' }, patch: { shape: 'rectangle' } })).status, 400);
  const expected = { x: 0, y: 0, w: 160, h: 160 };
  const patch = { ...expected, w: 224, h: 120 };
  const resized = await submit({ ...update, expected, patch });
  assert.equal(resized.status, 200);
  const delta = await active.next(message => message.type === 'projection-delta' && message.revision === resized.data.revision);
  assert.deepEqual(delta.objects, [{ ...object, ...patch }]);
  active.send({ type: 'projection-applied', ack: delta.ack });
  const step = async (kind, targetOperationId) => {
    const result = await submit({ id: randomUUID(), kind, targetOperationId }, {});
    assert.equal(result.status, 200, result.data.code);
  };
  await step('undo', update.id);
  await step('undo', create.id);
  assert.equal((await snapshot()).objects.some(item => item.id === object.id), false);
  await step('redo', create.id);
  await step('redo', update.id);
  const restored = await snapshot({});
  assert.deepEqual(restored.objects.find(item => item.id === object.id), { ...object, ...patch });
  const generation = restored.contribution.notes.find(item => item.id === object.id).createdRevision;
  const member = await f.member();
  await member.write({ kind: 'update', objectId: object.id, patch: { locked: true } });
  const locked = await submit({ ...update, id: randomUUID(), expectedCreatedRevision: generation, expected: patch, patch: expected });
  assert.equal(locked.data.code, 'object_locked');
  assert.equal((await snapshot()).contribution.notes.some(item => item.id === object.id), false);
  const before = (await f.memberCall()).data;
  assert.equal((await f.memberCall('/visitor-link/' + guest.link.id, { method: 'DELETE' })).status, 200);
  assert.equal((await submit(create)).status, 401);
  const reader = await f.issue('read');
  assert.equal((await f.get(reader, caps)).data.contribution, undefined);
  assert.equal((await f.post(reader, active.ready.scope, create, caps)).status, 403);
  assert.equal((await f.memberCall()).data.revision, before.revision);
});

const removalCapability = { 'X-Canevif-Visitor-Note-Removal': '1' };

test('guest note removal restores native rich text and fences stale commands and receipts', { timeout: 20_000 }, async t => {
  const richNote = note('post-it-enrichi-a-retirer', { text: 'Réserve', y: 170 });
  const mirroredNote = note('post-it-replique-externe', { text: 'Réplique', y: 310 });
  const discussedNote = note('post-it-discussion-membre', { text: 'Discussion', y: 450 });
  const format = { version: 1, label: { basis: richNote.text, runs: [{ start: 0, end: 7, bold: true }] } };
  const f = await guestConnectorFixture(t, { objects: [richNote, mirroredNote, discussedNote], textFormats: [{ objectId: richNote.id, format }] });
  const member = await f.member();
  const otherBoard = await f.importBoard('Tableau privé de la copie', []);
  const otherPath = `/api/boards/${otherBoard.id}`;
  const { draftScope } = await f.member(otherBoard.id);
  const replicaId = randomUUID();
  const copy = await f.ownerCall(otherPath + '/synced-copies', { method: 'POST', body: {
    id: replicaId, sourceBoardId: f.board.id, sourceObjectId: mirroredNote.id, draftScope, x: 25, y: 30,
  } });
  assert.equal(copy.status, 201, copy.data?.message);
  const comment = await f.memberCall('/comments', { method: 'POST', body: { objectId: discussedNote.id, text: 'Discussion conservée' } });
  assert.equal(comment.status, 201, comment.data?.message);
  const guest = await f.issue('contribute');
  const active = await f.connect(guest);
  const snapshot = () => f.get(guest, removalCapability).then(response => response.data);
  const submit = (body, caps = removalCapability) => f.post(guest, active.ready.scope, body, caps);
  const remove = (current, objectId) => ({ id: randomUUID(), kind: 'delete', objectId, observedRevision: current.revision,
    expectedCreatedRevision: current.contribution.notes.find(item => item.id === objectId).createdRevision });
  const history = (kind, targetOperationId) => ({ id: randomUUID(), kind, removeNote: true, targetOperationId });

  const first = await snapshot();
  assert.equal(first.contribution.notes.find(item => item.id === richNote.id).removable, true);
  assert.equal(first.contribution.notes.find(item => item.id === f.nested.id).removable, true);
  assert.deepEqual(first.contribution.noteRemoval, { history: { undo: false, redo: false } });
  assert.equal((await submit(remove(first, richNote.id), {})).status, 400);
  assert.equal((await submit(remove(first, mirroredNote.id))).data.code, 'visitor_note_removal_unavailable');
  assert.equal((await submit(remove(first, discussedNote.id))).data.code, 'visitor_note_removal_unavailable');
  assert.ok((await f.ownerCall(otherPath)).data.objects.some(item => item.id === replicaId));
  assert.ok((await snapshot()).objects.some(item => item.id === mirroredNote.id));
  const connector = { id: randomUUID(), type: 'connector', fromId: f.from.id, toId: f.to.id,
    x: -180, y: 25, w: 300, h: 55, points: [{ x: 0, y: 0 }, { x: 300, y: 55 }] };
  await member.write({ kind: 'create', object: connector });
  const referenced = await snapshot();
  assert.equal(referenced.contribution.notes.find(item => item.id === f.from.id).removable, undefined);
  const stillAttached = await submit(remove(referenced, f.from.id));
  assert.equal(stillAttached.data.code, 'visitor_note_removal_unavailable');
  assert.ok((await snapshot()).objects.some(item => item.id === connector.id));
  const stale = remove(first, richNote.id);
  await member.write({ kind: 'update', objectId: richNote.id, patch: { x: 25 } });
  assert.equal((await submit(stale)).data.code, 'visitor_note_changed');

  const command = remove(await snapshot(), richNote.id);
  await member.write({ kind: 'update', objectId: f.from.id, patch: { x: 35 } });
  const deleted = await submit(command);
  assert.equal(deleted.status, 200, deleted.data?.code);
  await member.live.next(message => message.op?.id === command.id && message.op.kind === 'delete');
  assert.deepEqual((await submit(command)).data, { ...deleted.data, duplicate: true });
  const latest = await snapshot();
  assert.equal(latest.objects.some(item => item.id === richNote.id), false);
  assert.deepEqual(latest.contribution.noteRemoval.history, { undo: true, redo: false });
  const legacy = (await f.get(guest, {})).data;
  assert.equal(legacy.contribution.noteRemoval, undefined);
  assert.deepEqual(legacy.contribution.history, { undo: null, redo: null });
  assert.equal((await submit({ id: randomUUID(), kind: 'undo', targetOperationId: command.id }, {})).data.code, 'visitor_history_unavailable');
  const memberHistory = (await f.memberCall('/history')).data.history;
  assert.equal(memberHistory.find(item => item.revision === deleted.data.revision)?.restorable, true);

  const projectionHeaders = { ...removalCapability, 'X-Canevif-Visit-Projection-Channel': active.ready.projectionChannel };
  const projected = await f.get(guest, projectionHeaders);
  assert.match(projected.data.projectionBasis, /^[a-f0-9]{64}$/u);
  active.send({ type: 'projection-base', basis: projected.data.projectionBasis });
  const movedAt = await member.write({ kind: 'update', objectId: f.from.id, patch: { x: 38, y: f.from.y } });
  const delta = await active.next(message => message.type === 'projection-delta' && message.revision === movedAt);
  assert.equal(delta.fromRevision, deleted.data.revision);
  assert.deepEqual(delta.noteRemovalHistory, { undo: true, redo: false });
  assert.equal(delta.history.undo, command.id);
  active.send({ type: 'projection-applied', ack: delta.ack });

  const restored = await submit(history('undo', command.id));
  assert.equal(restored.status, 200, restored.data?.code);
  assert.equal(restored.data.createdRevision, restored.data.revision);
  assert.notEqual(restored.data.createdRevision, command.expectedCreatedRevision);
  const returned = await snapshot();
  assert.deepEqual(returned.objects.find(item => item.id === richNote.id), { ...richNote, x: 25 });
  assert.deepEqual(returned.textFormats.find(item => item.objectId === richNote.id), { objectId: richNote.id, format });
  assert.notEqual((await submit(command)).status, 200);
  await member.write({ kind: 'update', objectId: richNote.id, patch: { x: 45 } });
  assert.equal((await submit(history('redo', command.id))).data.code, 'visitor_history_conflict');
  assert.equal((await snapshot()).objects.find(item => item.id === richNote.id).x, 45);

  const expiring = remove(await snapshot(), richNote.id);
  const expiringDelete = await submit(expiring);
  assert.equal(expiringDelete.status, 200, expiringDelete.data?.code);
  const database = new DatabaseSync(f.dbPath);
  try {
    const changed = database.prepare('UPDATE board_object_preimages SET expires_at = ? WHERE board_id = ? AND delete_revision = ?')
      .run(Date.now() - 1, f.board.id, expiringDelete.data.revision);
    assert.equal(changed.changes, 1);
  } finally { database.close(); }
  const expired = await submit(history('undo', expiring.id));
  assert.equal(expired.data.code, 'visitor_note_removal_unavailable');
  const afterExpiry = await snapshot();
  assert.equal(afterExpiry.objects.some(item => item.id === richNote.id), false);
  assert.equal(afterExpiry.contribution.noteRemoval.history.undo, false);

  // Une note supprimée dans une zone y revient.
  const nested = remove(afterExpiry, f.nested.id);
  assert.equal((await submit(nested)).status, 200);
  assert.equal((await submit(history('undo', nested.id))).status, 200);
  assert.deepEqual((await snapshot()).objects.find(item => item.id === f.nested.id), f.nested);
});

test('guest note removal rebinds earlier creation and movement through the same history stack', { timeout: 20_000 }, async t => {
  const f = await guestConnectorFixture(t);
  const guest = await f.issue('contribute');
  const active = await f.connect(guest);
  const snapshot = () => f.get(guest, removalCapability).then(response => response.data);
  const submit = body => f.post(guest, active.ready.scope, body, removalCapability);
  const created = { id: randomUUID(), kind: 'create', object: note(randomUUID()) };
  const creation = await submit(created);
  assert.equal(creation.status, 200, creation.data?.code);
  const move = { id: randomUUID(), kind: 'update', objectId: created.object.id,
    expectedCreatedRevision: creation.data.createdRevision, expected: { x: 0, y: 0 }, patch: { x: 20, y: 30 } };
  assert.equal((await submit(move)).status, 200);
  const current = await snapshot();
  const remove = { id: randomUUID(), kind: 'delete', objectId: created.object.id,
    expectedCreatedRevision: creation.data.createdRevision, observedRevision: current.revision };
  assert.equal((await submit(remove)).status, 200);

  async function step(kind, original) {
    const result = await submit({ id: randomUUID(), kind, targetOperationId: original.id,
      ...(original === remove && { removeNote: true }) });
    assert.equal(result.status, 200, result.data?.code);
    return result.data;
  }

  const restored = await step('undo', remove);
  const reversedMove = await step('undo', move);
  assert.equal(reversedMove.createdRevision, restored.createdRevision);
  assert.equal((await snapshot()).objects.find(item => item.id === created.object.id).x, 0);
  await step('undo', created);
  const recreated = await step('redo', created);
  assert.notEqual(recreated.createdRevision, restored.createdRevision);
  assert.equal((await step('redo', move)).createdRevision, recreated.createdRevision);
  assert.equal((await snapshot()).objects.find(item => item.id === created.object.id).x, 20);
  assert.equal((await step('redo', remove)).createdRevision, recreated.createdRevision);
  assert.equal((await snapshot()).objects.some(item => item.id === created.object.id), false);
});

test('guest connectors publish one native object and preserve v9 history through projections and restart', { timeout: 20_000 }, async t => {
  const f = await guestConnectorFixture(t);
  const member = await f.member();
  const guest = await f.issue('contribute');
  const active = await f.connect(guest);
  const legacy = await f.connect(guest);
  const send = body => f.post(guest, active.ready.scope, body);
  const initial = await f.get(guest);
  assert.equal(initial.status, 200);
  assert.deepEqual(initial.data.contribution.connectors?.history, { undo: false, redo: false });
  const from = f.anchor(initial.data, f.from);
  const to = f.anchor(initial.data, f.to);
  assert.ok(from.createdRevision < 0 && to.createdRevision < 0);
  const old = await f.get(guest, { 'X-Canevif-Visitor-Basic-Shapes': '1' }, initial.data.version);
  assert.equal(old.status, 200);
  assert.notEqual(old.data.version, initial.data.version);
  assert.equal(old.data.contribution.connectors, undefined);
  assert.equal(old.data.contribution.notes.find(item => item.id === from.objectId).connectorAnchor, undefined);
  assert.equal((await f.get(guest, { 'X-Canevif-Visitor-Connectors': ['1', '1'] })).data.contribution.connectors, undefined);

  const create = f.command(from, to);
  const created = await send(create);
  assert.equal(created.status, 200, created.data?.code);
  const createdAt = initial.data.revision + 1;
  assert.deepEqual(created.data, { operationId: create.id, objectId: create.connectorId, createdRevision: createdAt, revision: createdAt, duplicate: false });
  const confirmation = await member.live.next(message => message.type === 'op' && message.op.id === create.id);
  assert.equal(confirmation.revision, createdAt);
  assert.equal(confirmation.op.kind, 'create');
  const connector = confirmation.op.object;
  assert.equal(connector.id, create.connectorId);
  assert.equal(connector.type, 'connector');
  assert.equal(connector.fromId, from.objectId);
  assert.equal(connector.toId, to.objectId);
  assert.equal(connector.lineAnchors, 'outline');
  assert.equal(connector.points.length, 2);
  for (const point of connector.points) assert.ok(Number.isFinite(point.x) && Number.isFinite(point.y));
  for (const key of ['from', 'to', 'createdRevision', 'fromGeneration', 'toGeneration', 'visitorConnectorAnchors']) {
    assert.equal(Object.hasOwn(connector, key) || Object.hasOwn(confirmation.op, key), false);
  }
  const duplicate = await send(create);
  assert.equal(duplicate.status, 200);
  assert.deepEqual(duplicate.data, { ...created.data, duplicate: true });
  assert.equal((await send({ ...create, to: f.anchor(initial.data, f.spare) })).status, 409);
  const beforeConversion = (await f.memberCall('')).data;
  const attemptedConversion = await f.memberCall('/object-conversion/' + from.objectId, { method: 'POST', body: {
    requestId: randomUUID(), draftScope: beforeConversion.draftScope, observedRevision: beforeConversion.revision,
    currentObject: beforeConversion.objects.find(object => object.id === from.objectId), currentFormat: null, target: 'text',
  } });
  assert.equal(attemptedConversion.data.code, 'object_conversion_note_dependencies');
  assert.match(attemptedConversion.data.message, /connecteur/u);
  assert.deepEqual((await f.memberCall('')).data.objects, beforeConversion.objects);

  await legacy.next(message => message.type === 'board-changed' && message.revision === createdAt);
  const oldCurrent = await f.get(guest, {});
  assert.deepEqual(oldCurrent.data.objects.find(object => object.id === connector.id), connector);
  assert.equal(oldCurrent.data.contribution.history.undo, null);
  const archive = await f.memberCall('/native-archive');
  assert.equal(archive.status, 200);
  assert.deepEqual(archive.data.objects.find(object => object.id === connector.id), connector);

  assert.match(active.ready.projectionChannel, /^[a-f0-9]{64}$/u);
  const projectionHeaders = { ...connectorSnapshotCapabilities, 'X-Canevif-Visit-Projection-Channel': active.ready.projectionChannel };
  const projected = await f.get(guest, projectionHeaders);
  assert.equal(projected.status, 200);
  assert.equal(projected.data.revision, createdAt);
  assert.match(projected.data.projectionBasis, /^[a-f0-9]{64}$/u);
  assert.deepEqual(projected.data.contribution.connectors.history, { undo: true, redo: false });
  assert.equal(projected.data.contribution.history.undo, create.id);
  active.send({ type: 'projection-base', basis: projected.data.projectionBasis });
  const movedX = f.to.x + 25;
  const movedAt = await member.write({ kind: 'update', objectId: f.to.id, patch: { x: movedX, y: f.to.y } });
  const delta = await active.next(message => message.type === 'projection-delta' && message.revision === movedAt);
  assert.equal(delta.fromRevision, createdAt);
  assert.deepEqual(delta.objects.map(({ id, x }) => ({ id, x })), [{ id: f.to.id, x: movedX }]);
  assert.deepEqual(delta.connectorsHistory, { undo: true, redo: false });
  assert.equal(delta.history.undo, create.id);
  active.send({ type: 'projection-applied', ack: delta.ack });

  const action = kind => ({ id: randomUUID(), kind, targetOperationId: create.id, objectType: 'connector' });
  const undo = action('undo');
  assert.equal((await f.post(guest, active.ready.scope, undo, {})).status, 400);
  const deleted = await send(undo);
  assert.equal(deleted.status, 200, deleted.data?.code);
  assert.equal(deleted.data.revision, movedAt + 1);
  assert.equal(deleted.data.createdRevision, createdAt);
  await active.next(notice('projection-refresh'));
  const undone = await f.get(guest, projectionHeaders);
  assert.equal(undone.data.revision, deleted.data.revision);
  assert.equal(undone.data.objects.some(item => item.id === connector.id), false);
  assert.deepEqual(undone.data.contribution.connectors.history, { undo: false, redo: true });
  assert.equal(undone.data.contribution.history.redo, create.id);

  const file = new DatabaseSync(f.dbPath, { readOnly: true });
  try {
    const v9 = file.prepare('SELECT generation FROM board_visitor_note_history_v9 WHERE board_id = ? AND object_id = ?').get(f.board.id, connector.id);
    assert.equal(v9?.generation, createdAt);
    assert.equal(file.prepare('SELECT 1 FROM board_visitor_note_history_v8 WHERE board_id = ? AND object_id = ?').get(f.board.id, connector.id), undefined);
  } finally { file.close(); }
  await f.restart();
  const afterRestart = await f.connect(guest);
  assert.equal(afterRestart.ready.scope, active.ready.scope);
  const redo = action('redo');
  const restored = await send(redo);
  assert.equal(restored.status, 200, restored.data?.code);
  assert.equal(restored.data.createdRevision, deleted.data.revision + 1);
  assert.equal(restored.data.revision, restored.data.createdRevision);
  const replay = await send(redo);
  assert.equal(replay.status, 200);
  assert.deepEqual(replay.data, { ...restored.data, duplicate: true });
  const final = await f.get(guest);
  assert.equal(final.data.revision, restored.data.revision);
  const restoredObject = final.data.objects.find(item => item.id === connector.id);
  assert.equal(restoredObject.fromId, from.objectId);
  assert.equal(restoredObject.toId, to.objectId);
  assert.deepEqual(final.data.contribution.connectors.history, { undo: true, redo: false });
});

test('guest connectors recheck role, published anchors and incarnations before writing or revealing receipts', { timeout: 20_000 }, async t => {
  const f = await guestConnectorFixture(t);
  const member = await f.member();
  const guest = await f.issue('contribute');
  const { ready } = await f.connect(guest);
  const send = (body, extra, scope = ready.scope) => f.post(guest, scope, body, extra);
  const read = async () => {
    const response = await f.memberCall();
    assert.equal(response.status, 200);
    return { revision: response.data.revision, objects: response.data.objects };
  };
  const initial = (await f.get(guest)).data;
  const from = { objectId: f.from.id, createdRevision: initial.contribution.notes.find(item => item.id === f.from.id).createdRevision };
  const to = { objectId: f.to.id, createdRevision: initial.contribution.basicShapes.objects.find(item => item.id === f.to.id).createdRevision };
  const first = f.command(from, to);
  const created = await send(first);
  assert.equal(created.status, 200, created.data?.code);
  assert.deepEqual([f.anchor(initial, f.from), f.anchor(initial, f.to)], [from, to]);

  const connection = (kind, target = first.id) => ({ id: randomUUID(), kind, targetOperationId: target, objectType: 'connector' });
  const assertRejected = (response, statuses = [403, 404, 409]) => {
    assert.ok(statuses.includes(response.status), `Expected refusal, got HTTP ${response.status} (${response.data?.code})`);
    assert.equal(response.data.operationId, undefined);
  };
  const outside = note('ancre-autre-tableau');
  const otherBoard = await f.importBoard('Tableau étranger de recette', [outside]);
  const ownerSnapshot = (await f.memberCall()).data;
  const copy = await f.memberCall('/synced-copies', { method: 'POST', body: { id: randomUUID(), sourceBoardId: otherBoard.id,
    sourceObjectId: outside.id, draftScope: ownerSnapshot.draftScope, x: -40, y: 145 } });
  assert.equal(copy.status, 201, copy.data?.code);
  const generationOf = object => {
    const db = new DatabaseSync(f.dbPath, { readOnly: true });
    try { return db.prepare('SELECT created_revision FROM board_objects WHERE board_id = ? AND id = ?').get(f.board.id, object.id).created_revision; }
    finally { db.close(); }
  };
  const scopeBeforeDenials = await read();
  assert.equal(initial.contribution.notes.find(item => item.id === f.nested.id).connectorAnchor, true);
  for (const object of [f.grouped, f.locked, f.control]) {
    const permissions = [...initial.contribution.notes, ...initial.contribution.basicShapes.objects];
    assert.notEqual(permissions.find(item => item.id === object.id)?.connectorAnchor, true);
    assertRejected(await send(f.command(from, { objectId: object.id, createdRevision: generationOf(object) })));
  }
  assertRejected(await send(f.command(from, { objectId: copy.data.copyId, createdRevision: copy.data.revision })));
  assertRejected(await send(f.command(from, { objectId: outside.id, createdRevision: -1 })));
  assertRejected(await send(f.command(from, from)), [400, 409]);
  assertRejected(await send({ ...f.command(from, to), text: 'Champ absent du contrat' }), [400]);
  assertRejected(await send(f.command(from, to), {}), [400]);
  assertRejected(await send(f.command(from, to), { 'X-Canevif-Visitor-Connectors': ['1', '1'] }), [400]);
  assertRejected(await send(f.command(from, to), undefined, 'f'.repeat(64)), [401]);
  assert.deepEqual(await read(), scopeBeforeDenials);

  const starting = await f.memberCall('/private-workshop', { method: 'POST',
    body: { action: 'start', anonymous: true, allowOthersToClose: false } });
  assert.equal(starting.status, 200, starting.data?.code);
  assertRejected(await send(f.command(from, to)), [409]);
  assertRejected(await send(first), [409]);
  const closing = await f.memberCall('/private-workshop', { method: 'POST', body: { action: 'close', roundId: starting.data.round.id } });
  assert.equal(closing.status, 200, closing.data?.code);
  assert.deepEqual(await read(), scopeBeforeDenials);

  await member.write({ kind: 'delete', objectId: to.objectId });
  const replacement = await member.write({ kind: 'create', object: f.to });
  assert.notEqual(replacement, to.createdRevision);
  const newer = { objectId: to.objectId, createdRevision: replacement };
  const replaced = await read();
  const native = replaced.objects.find(object => object.id === first.connectorId);
  assert.equal(native.toId, to.objectId);
  assertRejected(await send(f.command(from, to)));
  assertRejected(await send(first));
  assert.deepEqual(await read(), replaced);

  const undone = await send(connection('undo'));
  assert.equal(undone.status, 200, undone.data?.code);
  const afterUndo = await read();
  assert.equal(afterUndo.revision, replaced.revision + 1);
  assert.equal(afterUndo.objects.some(object => object.id === first.connectorId), false);
  assertRejected(await send(connection('redo')));
  assert.deepEqual(await read(), afterUndo);

  const second = f.command(from, newer);
  assert.equal((await send(second)).status, 200);
  assert.equal((await send(connection('undo', second.id))).status, 200);
  const redo = connection('redo', second.id);
  const restored = await send(redo);
  assert.equal(restored.status, 200, restored.data?.code);
  const edit = await member.write({ kind: 'update', objectId: second.connectorId, patch: { text: 'Libellé membre' } });
  assert.equal(edit, restored.data.revision + 1);
  const edited = await read();
  assertRejected(await send(connection('undo', second.id)), [409]);
  assert.deepEqual(await read(), edited);
  await member.write({ kind: 'delete', objectId: from.objectId });
  await member.write({ kind: 'create', object: f.from });
  const final = await read();
  assertRejected(await send(redo));
  assert.deepEqual(await read(), final);

  const revoked = await f.memberCall('/visitor-link/' + guest.link.id, { method: 'DELETE' });
  assert.equal(revoked.status, 200);
  assertRejected(await send(redo), [401]);
  const reader = await f.issue('read');
  const publicScene = await f.get(reader);
  assert.equal(publicScene.status, 200);
  assert.equal(publicScene.data.contribution, undefined);
  assert.equal(publicScene.data.objects.find(object => object.id === second.connectorId).text, 'Libellé membre');
  assertRejected(await f.post(reader, ready.scope, f.command(from, newer)), [403]);
  assert.deepEqual(await read(), final);
});

const connectorStylesCapabilities = { ...connectorSnapshotCapabilities, 'X-Canevif-Visitor-Connector-Styles': '1' };

async function guestConnectorStyleFixture(t) {
  const f = await guestConnectorFixture(t);
  const member = await f.member();
  const connector = { id: randomUUID(), type: 'connector', fromId: f.from.id, toId: f.to.id, x: -40, y: 80, w: 230, h: 45 };
  const generation = await member.write({ kind: 'create', object: connector });
  const guest = await f.issue('contribute');
  const live = await f.connect(guest);
  const send = (body, caps = connectorStylesCapabilities, scope = live.ready.scope) => f.post(guest, scope, body, caps);
  const get = async (caps = connectorStylesCapabilities, actor = guest) => {
    const response = await f.get(actor, caps);
    assert.equal(response.status, 200);
    return response.data;
  };
  const initial = await get();
  const from = f.anchor(initial, f.from);
  const to = f.anchor(initial, f.to);
  const edit = (field, before, after, anchors = {}) => ({ id: randomUUID(), kind: 'update', objectType: 'connector',
    objectId: connector.id, expectedCreatedRevision: generation, from, to, ...anchors,
    connectorField: field, expected: { [field]: before }, patch: { [field]: after } });
  const history = (kind, target) => ({ id: randomUUID(), kind, targetOperationId: target.id,
    objectType: 'connector', connectorField: target.connectorField });
  async function commit(command) {
    const response = await send(command);
    assert.equal(response.status, 200, response.data?.code);
    assert.equal(response.data.duplicate, false);
    assert.equal(response.data.createdRevision, generation);
    return response.data;
  }
  async function memberScene() {
    const response = await f.memberCall();
    assert.equal(response.status, 200);
    return { revision: response.data.revision, object: response.data.objects.find(object => object.id === connector.id) };
  }
  return { ...f, connector, generation, member, guest, live, initial, from, to, targetObject: f.to, edit, history, send, get, commit, memberScene };
}

test('guest connector styles preserve exact optional fields and scoped v10 receipts through live convergence', { timeout: 20_000 }, async t => {
  const f = await guestConnectorStyleFixture(t);
  assert.deepEqual(f.initial.contribution.connectorStyles, { objects: [{ id: f.connector.id, createdRevision: f.generation }],
    history: { undo: null, redo: null } });
  const legacy = await f.connect(f.guest);
  const earlier = f.command(f.from, f.anchor(f.initial, { id: 'ancre-ellipse' }));
  const added = await f.send(earlier, connectorSnapshotCapabilities);
  assert.equal(added.status, 200, added.data?.code);
  assert.equal((await f.get(connectorSnapshotCapabilities)).contribution.history.undo, earlier.id);

  const projectionHeaders = { ...connectorStylesCapabilities, 'X-Canevif-Visit-Projection-Channel': f.live.ready.projectionChannel };
  async function attest() {
    const offered = await f.get(projectionHeaders);
    assert.match(offered.projectionBasis, /^[a-f0-9]{64}$/u);
    f.live.send({ type: 'projection-base', basis: offered.projectionBasis });
    return offered;
  }
  const basis = await attest();
  const label = f.edit('text', null, 'Contrôle qualité');
  const labeled = await f.commit(label);
  assert.equal(labeled.revision, basis.revision + 1);
  const memberLabel = await f.member.live.next(message => message.type === 'op' && message.op.id === label.id);
  assert.deepEqual(memberLabel.op, { id: label.id, kind: 'update', objectId: f.connector.id, patch: { text: 'Contrôle qualité' } });
  assert.equal(memberLabel.revision, labeled.revision);
  await f.live.next(notice('projection-refresh'));
  await legacy.next(message => message.type === 'board-changed' && message.revision === labeled.revision);
  const old = await f.get(connectorSnapshotCapabilities);
  assert.equal(old.contribution.connectorStyles, undefined);
  assert.equal(old.contribution.history.undo, null);
  assert.equal(old.objects.find(object => object.id === f.connector.id).text, 'Contrôle qualité');
  const current = await f.get();
  assert.equal(current.contribution.history.undo, label.id);
  assert.deepEqual(current.contribution.connectorStyles.history, { undo: 'text', redo: null });
  assert.equal((await f.send(label, connectorSnapshotCapabilities)).status, 400);
  assert.equal((await f.send(f.history('undo', label), connectorSnapshotCapabilities)).status, 400);
  assert.equal((await f.send({ ...label, patch: { text: 'Autre libellé' } })).status, 409);

  const moved = await f.member.write({ kind: 'update', objectId: f.connector.id, patch: { lineRoute: 'curve' } });
  const removed = await f.commit(f.history('undo', label));
  assert.equal(removed.revision, moved + 1);
  const memberReset = await f.member.live.next(message => message.type === 'snapshot' && message.revision === removed.revision);
  const reset = memberReset.objects.find(object => object.id === f.connector.id);
  assert.equal(Object.hasOwn(reset, 'text'), false);
  assert.equal(reset.lineRoute, 'curve');
  assert.deepEqual(await f.memberScene(), { revision: removed.revision, object: reset });
  const relabeled = f.history('redo', label);
  const redone = await f.commit(relabeled);

  const stroke = f.edit('stroke', null, '#123456');
  await f.commit(stroke);
  const uncolored = await f.commit(f.history('undo', stroke));
  const uncoloredScene = await f.memberScene();
  assert.equal(uncoloredScene.revision, uncolored.revision);
  assert.equal(Object.hasOwn(uncoloredScene.object, 'stroke'), false);
  assert.equal(uncoloredScene.object.text, label.patch.text);
  assert.equal(uncoloredScene.object.lineRoute, 'curve');
  const refreshed = await attest();
  assert.ok(refreshed.revision > redone.revision);
  assert.deepEqual(refreshed.contribution.connectorStyles.history, { undo: 'text', redo: 'stroke' });
  const geometryRevision = await f.member.write({ kind: 'update', objectId: f.to.objectId, patch: { x: 180, y: 75 } });
  const delta = await f.live.next(message => message.type === 'projection-delta' && message.revision === geometryRevision);
  assert.equal(delta.fromRevision, refreshed.revision);
  assert.deepEqual(delta.connectorStylesHistory, { undo: 'text', redo: 'stroke' });
  assert.deepEqual(delta.objects.map(object => [object.id, object.x, object.y]), [[f.to.objectId, 180, 75]]);
  f.live.send({ type: 'projection-applied', ack: delta.ack });

  const db = new DatabaseSync(f.dbPath, { readOnly: true });
  try {
    assert.ok(db.prepare('SELECT 1 FROM board_visitor_note_history_v10 WHERE board_id = ? AND original_revision = ?')
      .get(f.board.id, labeled.revision));
    assert.equal(db.prepare('SELECT 1 FROM board_visitor_note_history_v9 WHERE board_id = ? AND original_revision = ?')
      .get(f.board.id, labeled.revision), undefined);
  } finally { db.close(); }
  await f.restart();
  const replayed = await f.send(relabeled);
  assert.equal(replayed.status, 200, replayed.data?.code);
  assert.deepEqual(replayed.data, { ...redone, duplicate: true });
  assert.equal((await f.memberScene()).revision, geometryRevision);
});

test('guest connector styles reject stale fields, anchors and connector identity without rewriting receipts', { timeout: 20_000 }, async t => {
  const f = await guestConnectorStyleFixture(t);
  const width = f.edit('strokeWidth', null, 4.5);
  const widthReceipt = await f.commit(width);
  async function reject(command, status, caps, scope) {
    const response = await f.send(command, caps, scope);
    assert.ok([status].flat().includes(response.status), `Expected refusal, got HTTP ${response.status} (${response.data?.code})`);
    assert.equal(response.data.operationId, undefined);
  }
  const before = await f.memberScene();
  await reject(f.edit('strokeWidth', null, 9), 409);
  await reject(f.edit('lineRoute', null, 'invalid'), 400);
  await reject(f.edit('strokeWidth', 4.5, 33), 400);
  await reject(f.edit('stroke', null, 'transparent'), 400);
  await reject(f.edit('linePattern', null, 'dotted'), 400, { 'X-Canevif-Visitor-Connector-Styles': '1' });
  await reject(f.edit('linePattern', null, 'dotted'), 401, undefined, null);
  await reject(f.edit('linePattern', null, 'dotted'), 401, undefined, 'f'.repeat(64));
  await reject(f.edit('linePattern', null, 'dotted'), 403, { ...connectorStylesCapabilities, Origin: 'https://other.example.test' });
  assert.deepEqual(await f.memberScene(), before);

  await f.member.write({ kind: 'update', objectId: f.connector.id, patch: { strokeWidth: 6 } });
  await f.member.write({ kind: 'update', objectId: f.connector.id, patch: { strokeWidth: 4.5 } });
  const afterAba = await f.memberScene();
  assert.equal(afterAba.revision, widthReceipt.revision + 2);
  await reject(f.history('undo', width), 409);
  assert.deepEqual(await f.memberScene(), afterAba);

  await f.member.write({ kind: 'update', objectId: f.connector.id, patch: { lineEndArrow: 'arrow' } });
  const arrow = f.edit('lineEndArrow', 'arrow', 'none');
  await f.commit(arrow);
  await f.commit(f.history('undo', arrow));
  await f.member.write({ kind: 'update', objectId: f.connector.id, patch: { lineEndArrow: 'none' } });
  await f.member.write({ kind: 'update', objectId: f.connector.id, patch: { lineEndArrow: 'arrow' } });
  const afterRedoAba = await f.memberScene();
  await reject(f.history('redo', arrow), 409);
  assert.deepEqual(await f.memberScene(), afterRedoAba);

  const start = await f.memberCall('/private-workshop', { method: 'POST', body: { action: 'start', anonymous: true, allowOthersToClose: false } });
  assert.equal(start.status, 200, start.data?.code);
  await reject(width, 409);
  await reject(f.edit('linePattern', null, 'dashed'), 409);
  const close = await f.memberCall('/private-workshop', { method: 'POST', body: { action: 'close', roundId: start.data.round.id } });
  assert.equal(close.status, 200, close.data?.code);
  await f.member.write({ kind: 'update', objectId: f.to.objectId, patch: { locked: true } });
  const locked = await f.memberScene();
  await reject(width, [403, 404, 409]);
  assert.deepEqual(await f.memberScene(), locked);
  await f.member.write({ kind: 'delete', objectId: f.to.objectId });
  const newAnchor = await f.member.write({ kind: 'create', object: f.targetObject });
  assert.notEqual(newAnchor, f.to.createdRevision);
  const afterAnchor = await f.memberScene();
  await reject(width, [403, 404, 409]);
  await reject(f.edit('lineRoute', null, 'elbow'), [403, 404, 409]);
  assert.deepEqual(await f.memberScene(), afterAnchor);

  const currentAnchor = { to: { ...f.to, createdRevision: newAnchor } };
  const fresh = f.edit('lineRoute', null, 'elbow', currentAnchor);
  await f.commit(fresh);
  const latest = (await f.memberScene()).object;
  await f.member.write({ kind: 'delete', objectId: f.connector.id });
  await f.member.write({ kind: 'create', object: latest });
  const afterConnector = await f.memberScene();
  await reject(fresh, [403, 404, 409]);
  await reject(f.edit('linePattern', null, 'dashed', currentAnchor), [403, 404, 409]);

  const revoke = await f.memberCall('/visitor-link/' + f.guest.link.id, { method: 'DELETE' });
  assert.equal(revoke.status, 200);
  await reject(fresh, 401);
  const reader = await f.issue('read');
  const readerScene = await f.get(connectorStylesCapabilities, reader);
  assert.equal(readerScene.contribution, undefined);
  assert.equal(readerScene.objects.find(object => object.id === f.connector.id).lineRoute, 'elbow');
  assert.equal((await f.post(reader, f.live.ready.scope, fresh, connectorStylesCapabilities)).status, 403);
  assert.deepEqual(await f.memberScene(), afterConnector);
});

test('a guest connector supports anchors at opposite coordinate limits with a bounded fallback', async t => {
  const f = await guestConnectorFixture(t);
  const member = await f.member();
  await member.write({ kind: 'update', objectId: f.from.id, patch: { x: -100_000_000, y: -100_000_000 } });
  await member.write({ kind: 'update', objectId: f.to.id, patch: { x: 100_000_000, y: 100_000_000 } });
  const guest = await f.issue('contribute');
  const { ready } = await f.connect(guest);
  const { data: snapshot } = await f.get(guest);
  const command = f.command(f.anchor(snapshot, f.from), f.anchor(snapshot, f.to));
  const written = await f.post(guest, ready.scope, command);
  assert.equal(written.status, 200, written.data?.code);
  const { data: after } = await f.get(guest);
  const arrow = after.objects.find(object => object.id === command.connectorId);
  assert.equal(arrow.fromId, f.from.id);
  assert.equal(arrow.toId, f.to.id);
  assert.ok(arrow.w <= 1_000_000 && arrow.h <= 1_000_000);
  assert.deepEqual(arrow.points.map(point => [arrow.x + point.x, arrow.y + point.y]),
    [[-100_000_000 + f.from.w / 2, -100_000_000 + f.from.h / 2], [100_000_000, 100_000_000]]);
});

test('visitor and reader share the same link-free rich text projection across revisions', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const owner = await f.account('Lou');
  const accountPin = { 'X-Canevif-Account': owner.id };
  const sticky = note('styled-sticky', { text: 'Note lisible\nLigne suivante', linkUrl: destination });
  const label = note('styled-text', { type: 'text', text: 'Texte lisible' });
  const linkOnly = note('destination-only');
  const replaced = note('replaced-note', { text: 'Texte inchangé' });
  const secondLine = sticky.text.indexOf('\n') + 1;
  const rich = (object, fields) => ({ objectId: object.id, format: { version: 1, label: { basis: object.text, ...fields } } });
  const list = [{ start: 0, kind: 'bullet', depth: 1 }, { start: secondLine, kind: 'bullet', depth: 2 }];
  const defaults = { family: 'serif' };
  const bold = { start: 0, end: 4, bold: true };
  const stickyStored = rich(sticky, { defaults, runs: [{ ...bold, link: destination }], list });
  const stickyVisible = rich(sticky, { defaults, runs: [bold], list });
  const labelVisible = rich(label, { runs: [{ start: 0, end: 5, family: 'mono', italic: true }] });
  const onlyLink = rich(linkOnly, { runs: [{ start: 0, end: 4, link: destination }] });
  const created = await f.call('/api/boards/import', { cookie: owner.cookie, method: 'POST', extraHeaders: accountPin,
    body: { format: 'canevif-board', version: 2, name: 'Typographie partagée',
      scene: { objects: [sticky, label, linkOnly, replaced], textFormats: [stickyStored, labelVisible, onlyLink] } } });
  assert.equal(created.status, 201);
  const { id } = created.data.board;
  const database = new DatabaseSync(f.dbPath);
  try {
    const row = database.prepare('SELECT created_revision FROM board_objects WHERE board_id = ? AND id = ?').get(id, replaced.id);
    // A previous incarnation left the same note text, which alone cannot identify its formatting.
    database.prepare('INSERT INTO board_rich_text (board_id, object_id, created_revision, format) VALUES (?, ?, ?, ?)')
      .run(id, replaced.id, row.created_revision - 10, JSON.stringify(rich(replaced, { defaults }).format));
  } finally { database.close(); }
  const ownerPath = `/api/boards/${id}`;
  const linkPath = ownerPath + '/visitor-link';
  async function admit(role) {
    const issued = await f.call(linkPath, { cookie: owner.cookie, method: 'POST', body: { durationHours: 1, role } });
    assert.equal(issued.status, 201);
    const { link, token } = issued.data;
    const redeemed = await f.call('/api/visitors/redeem', { method: 'POST', body: { token } });
    assert.equal(redeemed.status, 200);
    return { link, cookie: redeemed.cookie };
  }
  async function read({ link, cookie }, version, expectedStatus = 200) {
    const result = await f.call(snapshots + (version ? '?version=' + encodeURIComponent(version) : ''), { cookie, extraHeaders: pin(link.id) });
    assert.equal(result.status, expectedStatus);
    assert.equal(JSON.stringify(result.data).includes(destination), false);
    return result.data;
  }
  function assertProjection(snapshot, format) {
    assert.deepEqual(snapshot.textFormats, [format, labelVisible]);
    assert.equal(snapshot.objects.find(object => object.id === sticky.id).linkUrl, undefined);
  }
  const reader = await admit('read');
  const snapshot = await read(reader);
  assertProjection(snapshot, stickyVisible);
  assert.equal(snapshot.contribution, undefined);
  const unchanged = await read(reader, snapshot.version);
  assert.equal(unchanged.unchanged, true);
  assert.equal(unchanged.textFormats, undefined);
  const revoked = await f.call(linkPath + '/' + reader.link.id, { cookie: owner.cookie, method: 'DELETE' });
  assert.equal(revoked.status, 200);
  await read(reader, snapshot.version, 401);

  const contributor = await admit('contribute');
  const active = f.visitor(contributor.cookie);
  await active.opened;
  active.socket.send(JSON.stringify({ type: 'join', linkId: contributor.link.id }));
  const ready = await active.next(notice('ready'));
  const editable = await read(contributor);
  assertProjection(editable, stickyVisible);
  assert.equal(editable.contribution.notes.find(object => object.id === sticky.id).textEditable, false);
  const hiddenFormat = editable.contribution.notes.find(object => object.id === linkOnly.id);
  assert.equal(hiddenFormat.textEditable, false);
  assert.equal(editable.contribution.notes.find(object => object.id === replaced.id).textEditable, true);
  const write = await f.call('/api/visitors/notes', { cookie: contributor.cookie, method: 'POST', extraHeaders: pin(contributor.link.id, ready.scope),
    body: { id: randomUUID(), kind: 'update', objectId: linkOnly.id, expectedCreatedRevision: hiddenFormat.createdRevision,
      expected: { text: linkOnly.text }, patch: { text: 'Texte de remplacement' } } });
  assert.equal(write.status, 409);
  assert.equal(write.data.code, 'rich_text_edit_required');

  const member = connectBoard(f.app.url, id, owner.cookie,
    [['account', owner.id], ['richText', '1'], ['richTextLists', '1'], ['richTextLinks', '1']], headers);
  f.sockets.add(member.socket);
  await member.open;
  const ownerSnapshot = await member.next(notice('snapshot'));
  assert.deepEqual(ownerSnapshot.textFormats.find(entry => entry.objectId === sticky.id), stickyStored);
  const italic = { ...bold, italic: true };
  const revised = rich(sticky, { defaults, runs: [{ ...italic, link: destination }], list });
  const op = { id: randomUUID(), kind: 'update', objectId: sticky.id, observedRevision: ownerSnapshot.revision,
    expectedText: sticky.text, expectedTextFormat: stickyStored.format, patch: {}, textFormat: revised.format };
  member.send({ type: 'op-rich-text', draftScope: ownerSnapshot.draftScope, op });
  const persisted = await member.next(message => message.op?.id === op.id || message.opId === op.id);
  assert.equal(persisted.type, 'op', persisted.code);
  await active.next(message => message.type === 'board-changed' && message.revision === persisted.revision);
  const refreshed = await read(contributor, editable.version);
  assert.notEqual(refreshed.version, editable.version);
  assert.equal(refreshed.objects.find(object => object.id === sticky.id).text, sticky.text);
  assertProjection(refreshed, rich(sticky, { defaults, runs: [italic], list }));
});

test('visitor snapshot includes projected text formats in its byte limit', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const owner = await f.account('Lou');
  const created = await f.call('/api/boards', { cookie: owner.cookie, method: 'POST', body: { name: 'Recette du volume des formats' } });
  assert.equal(created.status, 201);
  const { id } = created.data.board;
  const objectCount = 360;
  const text = '界'.repeat(8_000);
  const format = { version: 1, label: { basis: text, defaults: { family: 'serif' } } };
  const encoded = JSON.stringify(format);
  const database = new DatabaseSync(f.dbPath);
  let objectBytes = 0;
  let textFormatBytes = 0;
  try {
    database.exec('PRAGMA foreign_keys = ON; BEGIN IMMEDIATE;');
    const insertObject = database.prepare('INSERT INTO board_objects (board_id, id, created_revision, payload) VALUES (?, ?, ?, ?)');
    const insertFormat = database.prepare('INSERT INTO board_rich_text (board_id, object_id, created_revision, format) VALUES (?, ?, ?, ?)');
    for (let index = 0; index < objectCount; index++) {
      const object = note('note-' + index, { text });
      const payload = JSON.stringify(object);
      const generation = index - objectCount;
      insertObject.run(id, object.id, generation, payload);
      insertFormat.run(id, object.id, generation, encoded);
      objectBytes += Buffer.byteLength(payload);
      textFormatBytes += Buffer.byteLength(JSON.stringify({ objectId: object.id, format }));
    }
    database.exec('COMMIT;');
  } finally { database.close(); }
  assert.ok(objectBytes < 16 * 1024 * 1024);
  assert.ok(objectBytes + textFormatBytes > 16 * 1024 * 1024);

  const issued = await f.call(`/api/boards/${id}/visitor-link`, {
    cookie: owner.cookie, method: 'POST', body: { durationHours: 1, role: 'read' },
  });
  assert.equal(issued.status, 201);
  const { token, link } = issued.data;
  const redeemed = await f.call('/api/visitors/redeem', { method: 'POST', body: { token } });
  assert.equal(redeemed.status, 200);
  const result = await f.call(snapshots, { cookie: redeemed.cookie, extraHeaders: pin(link.id) });
  assert.equal(result.status, 413);
  assert.equal(result.data.code, 'visitor_board_too_large');
});

test('guest free-text permissions count toward the snapshot byte limit', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const owner = await f.account('Membre de recette texte volumineux');
  const created = await f.call('/api/boards', { cookie: owner.cookie, method: 'POST', body: { name: 'Budget des permissions du texte' } });
  assert.equal(created.status, 201);
  const { id } = created.data.board;
  const objectCount = 350;
  const limit = 16 * 1024 * 1024;
  const sample = (index, text) => note('zone-' + index, { type: 'text', text });
  const format = basis => ({ version: 1, label: { basis, defaults: { family: 'serif' } } });
  const emptyBytes = Array.from({ length: objectCount }, (_, index) => {
    const object = sample(index, '');
    return Buffer.byteLength(JSON.stringify(object))
      + Buffer.byteLength(JSON.stringify({ objectId: object.id, format: format('') })) + 1;
  }).reduce((total, size) => total + size, 0);
  const text = '界'.repeat(Math.floor((limit - 4_096 - emptyBytes) / (6 * objectCount)));
  const database = new DatabaseSync(f.dbPath);
  try {
    database.exec('PRAGMA foreign_keys = ON; BEGIN IMMEDIATE;');
    const insertObject = database.prepare('INSERT INTO board_objects (board_id, id, created_revision, payload) VALUES (?, ?, ?, ?)');
    const insertFormat = database.prepare('INSERT INTO board_rich_text (board_id, object_id, created_revision, format) VALUES (?, ?, ?, ?)');
    const encoded = JSON.stringify(format(text));
    for (let index = 0; index < objectCount; index++) {
      const object = sample(index, text);
      const generation = index - objectCount;
      insertObject.run(id, object.id, generation, JSON.stringify(object));
      insertFormat.run(id, object.id, generation, encoded);
    }
    database.exec('COMMIT;');
  } finally { database.close(); }
  const issued = await f.call('/api/boards/' + id + '/visitor-link', { cookie: owner.cookie, method: 'POST', body: { role: 'contribute', durationHours: 1 } });
  assert.equal(issued.status, 201);
  const { token, link } = issued.data;
  const admitted = await f.call('/api/visitors/redeem', { method: 'POST', body: { token } });
  assert.equal(admitted.status, 200);
  const ordinary = await f.call(snapshots, { cookie: admitted.cookie, extraHeaders: pin(link.id) });
  assert.equal(ordinary.status, 200);
  assert.equal(ordinary.data.objects.length, objectCount);
  const optIn = await f.call(snapshots, { cookie: admitted.cookie,
    extraHeaders: { ...pin(link.id), 'X-Canevif-Visitor-Free-Text': '1' } });
  assert.equal(optIn.status, 413);
  assert.equal(optIn.data.code, 'visitor_board_too_large');
});

test('visitor channel follows both ledgers with opaque scope, guarded note metadata and revocation', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const owner = await f.account('Lou');
  const boardObjects = [note('plain-import', { linkUrl: destination }), note('rich-import'), note('locked-import', { locked: true }),
    note('group-a', { groupId: 'made-by-owner' }), note('group-b', { groupId: 'made-by-owner' })];
  const imported = await f.call('/api/boards/import', { cookie: owner.cookie, method: 'POST', extraHeaders: { 'X-Canevif-Account': owner.id },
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
    extraHeaders: { 'X-Canevif-Account': owner.id }, body: { label: 'Flux témoin', lifetime: '1h' } });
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
  const { projection, projectionChannel, presence, ...legacyReady } = ready;
  assert.equal(presence, 1);
  assert.deepEqual(legacyReady, { type: 'ready', revision: 0, writable: true, participants: 1, scope: ready.scope });
  if (projection !== undefined) {
    assert.equal(projection, 1);
    assert.match(projectionChannel, /^[a-f0-9]{64}$/u);
  }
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
  assert.deepEqual(before.data.contribution, { writable: true, noteColor: true, noteResize: true, noteTextStyle: true, noteRichText: true,
    history: { undo: null, redo: null }, notes: [
    { id: 'plain-import', createdRevision: -5, textEditable: true, richTextWritable: true },
    { id: 'rich-import', createdRevision: -4, textEditable: false, richTextWritable: false },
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

test('a guest updates only the effective sticky color and keeps undo, replay and rich text intact', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const owner = await f.account('Couleurs de recette');
  const plain = note(randomUUID());
  const decorated = note(randomUUID(), { color: '#f9e1a9', fill: '#f5c8d3' });
  const format = { version: 1, label: { basis: decorated.text, runs: [{ start: 0, end: 4, underline: true }] } };
  const accountPin = { 'X-Canevif-Account': owner.id };
  const ownerAccess = { cookie: owner.cookie, extraHeaders: accountPin };
  const imported = await f.call('/api/boards/import', { ...ownerAccess, method: 'POST',
    body: { format: 'canevif-board', version: 2, name: 'Recette couleur', scene: {
      objects: [plain, decorated], textFormats: [{ objectId: decorated.id, format }],
    } },
  });
  assert.equal(imported.status, 201);
  const { id } = imported.data.board;
  const path = `/api/boards/${id}`;
  const member = connectBoard(f.app.url, id, owner.cookie, [['account', owner.id], ['noteStyleResets', '1']], headers);
  const legacy = connectBoard(f.app.url, id, owner.cookie, [['account', owner.id]], headers);
  const legacyOperationRevisions = [];
  legacy.socket.on('message', raw => {
    const packet = JSON.parse(raw.toString());
    if (packet.type === 'op') legacyOperationRevisions.push(packet.revision);
    if (packet.type === 'ops') legacyOperationRevisions.push(...packet.operations.map(commit => commit.revision));
  });
  for (const client of [member, legacy]) f.sockets.add(client.socket);
  await Promise.all([member.open, legacy.open]);
  const { draftScope, revision: initialRevision } = await member.next(notice('snapshot'));
  assert.equal((await legacy.next(notice('snapshot'))).revision, initialRevision);
  let revision = initialRevision;
  async function writeMember(body) {
    const op = { id: randomUUID(), ...body };
    member.send({ type: 'op', op, draftScope });
    const result = await member.next(message => message.type === 'op' && message.op.id === op.id
      || message.type === 'error' && message.opId === op.id);
    assert.equal(result.type, 'op', result.code);
    assert.equal(result.revision, ++revision);
  }
  async function admit(role) {
    const issued = await f.call(path + '/visitor-link', { ...ownerAccess, method: 'POST', body: { durationHours: 1, role } });
    assert.equal(issued.status, 201);
    const { link, token } = issued.data;
    const redeemed = await f.call('/api/visitors/redeem', { method: 'POST', body: { token } });
    assert.equal(redeemed.status, 200);
    let scope;
    if (role === 'contribute') {
      const live = f.visitor(redeemed.cookie);
      await live.opened;
      live.socket.send(JSON.stringify({ type: 'join', linkId: link.id }));
      ({ scope } = await live.next(notice('ready')));
    }
    return { link, cookie: redeemed.cookie, extraHeaders: pin(link.id, scope) };
  }
  const reload = async (actor, route = snapshots) => {
    const response = await f.call(route, actor);
    assert.equal(response.status, 200);
    assert.equal(response.data.revision, revision);
    return response.data;
  };
  const submit = (actor, body) => f.call('/api/visitors/notes', { ...actor, method: 'POST', body });
  const change = (objectId, generation, expected, patch) => ({
    id: randomUUID(), kind: 'update', objectId, expectedCreatedRevision: generation, expected, patch,
  });
  const mint = '#bde9e1';
  const lilac = '#d8d2fc';
  const defaults = { color: null, fill: null };
  const reader = await admit('read');
  assert.equal((await reload(reader)).contribution, undefined);
  const readOnly = await submit(reader, change(plain.id, -2, defaults, { color: mint }));
  assert.equal(readOnly.status, 403);
  assert.equal(readOnly.data.code, 'visitor_read_only');
  await reload(ownerAccess, path);
  assert.equal((await f.call(`${path}/visitor-link/${reader.link.id}`, { ...ownerAccess, method: 'DELETE' })).status, 200);

  const guest = await admit('contribute');
  const before = await reload(guest);
  assert.equal(before.contribution.noteColor, true);
  const generation = id => before.contribution.notes.find(note => note.id === id).createdRevision;
  const oldStyle = { color: decorated.color, fill: decorated.fill };
  const richColor = change(decorated.id, generation(decorated.id), oldStyle, { fill: mint });
  for (const expected of [{ ...oldStyle, fill: lilac }, { ...oldStyle, color: lilac }]) {
    const stale = await submit(guest, change(decorated.id, richColor.expectedCreatedRevision, expected, richColor.patch));
    assert.equal(stale.status, 409);
    assert.equal(stale.data.code, 'visitor_note_changed');
  }
  assert.equal((await submit(guest, change(decorated.id, richColor.expectedCreatedRevision, oldStyle, { color: mint }))).status, 400);
  await reload(guest);

  async function accept(body, objectId, createdRevision, patch) {
    const response = await submit(guest, body);
    assert.equal(response.status, 200, response.data?.code);
    assert.deepEqual(response.data, { operationId: body.id, objectId, createdRevision, revision: ++revision, duplicate: false });
    const commit = await member.next(message => message.type === 'op' && message.revision === revision);
    assert.deepEqual(commit.op.patch, patch);
    return response.data;
  }
  const fillReceipt = await accept(richColor, decorated.id, richColor.expectedCreatedRevision, { fill: mint });
  const legacyOperation = receipt => legacy.next(message => message.type === 'op' && message.revision === receipt.revision);
  assert.deepEqual((await legacyOperation(fillReceipt)).op.patch, { fill: mint });
  const changedDecorated = { ...decorated, fill: mint };
  assert.deepEqual((await reload(guest)).objects.find(object => object.id === decorated.id), changedDecorated);
  const archive = await f.call(path + '/native-archive', { ...ownerAccess,
    extraHeaders: { ...accountPin, 'X-Canevif-Native-Archive-Version': '2' } });
  assert.equal(archive.status, 200);
  assert.deepEqual(archive.data.textFormats, [{ objectId: decorated.id, format }]);

  const plainColor = change(plain.id, generation(plain.id), defaults, { color: mint });
  const receipt = await accept(plainColor, plain.id, plainColor.expectedCreatedRevision, { color: mint });
  assert.deepEqual((await legacyOperation(receipt)).op.patch, { color: mint });
  async function duplicate(body, receipt) {
    const response = await submit(guest, body);
    assert.equal(response.status, 200);
    assert.deepEqual(response.data, { ...receipt, duplicate: true });
    await reload(guest);
  }
  await duplicate(richColor, fillReceipt);
  await duplicate(plainColor, receipt);
  const command = kind => ({ id: randomUUID(), kind, targetOperationId: plainColor.id });
  const undo = command('undo');
  const undone = await accept(undo, plain.id, receipt.createdRevision, { color: null });
  const legacyUndo = await legacy.next(message => message.revision === undone.revision && ['op', 'snapshot'].includes(message.type));
  assert.equal(legacyUndo.type, 'snapshot');
  const legacyRestored = legacyUndo.objects.find(object => object.id === plain.id);
  assert.deepEqual(legacyRestored, plain);
  assert.equal(Object.hasOwn(legacyRestored, 'color'), false);
  await duplicate(undo, undone);
  for (const scene of [await reload(guest), await reload(ownerAccess, path)]) {
    const restored = scene.objects.find(object => object.id === plain.id);
    assert.deepEqual(restored, plain);
    assert.equal(Object.hasOwn(restored, 'color'), false);
  }
  const redo = command('redo');
  const redone = await accept(redo, plain.id, receipt.createdRevision, { color: mint });
  assert.deepEqual((await legacyOperation(redone)).op.patch, { color: mint });
  assert.ok(!legacyOperationRevisions.includes(undone.revision));
  await duplicate(redo, redone);
  assert.deepEqual((await reload(guest)).objects.find(object => object.id === plain.id), { ...plain, color: mint });

  await writeMember({ kind: 'update', objectId: plain.id, patch: { color: lilac } });
  await writeMember({ kind: 'update', objectId: plain.id, patch: { color: mint } });
  const aba = await submit(guest, command('undo'));
  assert.equal(aba.status, 409);
  assert.equal(aba.data.code, 'visitor_history_conflict');
  assert.deepEqual((await reload(guest)).objects.find(object => object.id === plain.id), { ...plain, color: mint });

  await writeMember({ kind: 'update', objectId: plain.id, patch: { locked: true } });
  const locked = await submit(guest, change(plain.id, receipt.createdRevision, { color: mint, fill: null }, { color: lilac }));
  assert.equal(locked.status, 409);
  assert.equal(locked.data.code, 'object_locked');
  await writeMember({ kind: 'delete', objectId: decorated.id });
  const restored = await f.call(`${path}/history/${revision}`, { ...ownerAccess, method: 'POST',
    body: { operationId: randomUUID(), draftScope } });
  assert.equal(restored.status, 200);
  assert.equal(restored.data.revision, ++revision);
  assert.deepEqual(restored.data.op.object, changedDecorated);
  for (const request of [richColor, change(decorated.id, richColor.expectedCreatedRevision, { ...oldStyle, fill: mint }, { fill: lilac })]) {
    const replaced = await submit(guest, request);
    assert.equal(replaced.status, 409);
    assert.equal(replaced.data.code, 'object_replaced');
  }
  assert.deepEqual((await reload(ownerAccess, path)).objects, [{ ...plain, color: mint, locked: true }, changedDecorated]);
  const fresh = note(randomUUID(), { text: 'Création reçue sans capacité de remise à zéro' });
  const create = { id: randomUUID(), kind: 'create', object: fresh };
  const created = await accept(create, fresh.id, revision + 1, undefined);
  assert.deepEqual((await legacyOperation(created)).op, create);
});

test('a guest resizes one sticky with an exact geometry guard, durable history and scoped receipts', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const owner = await f.account('Dimensions de recette');
  const target = note(randomUUID(), { text: 'Post-it de recette', color: '#bde9e1' });
  const ownerAccess = { cookie: owner.cookie, extraHeaders: { 'X-Canevif-Account': owner.id } };
  const created = await f.call('/api/boards/import', { ...ownerAccess, method: 'POST', body: { name: 'Recette dimensions', objects: [target] } });
  assert.equal(created.status, 201);
  const boardId = created.data.board.id;
  const path = `/api/boards/${boardId}`;
  const socket = connectBoard(f.app.url, boardId, owner.cookie, [['account', owner.id]], headers);
  f.sockets.add(socket.socket);
  await socket.open;
  const { draftScope, revision: firstRevision } = await socket.next(notice('snapshot'));
  let revision = firstRevision;
  async function writeMember(body) {
    const op = { id: randomUUID(), ...body };
    socket.send({ type: 'op', op, draftScope });
    const commit = await socket.next(message => message.type === 'op' && message.op.id === op.id
      || message.type === 'error' && message.opId === op.id);
    assert.equal(commit.type, 'op', commit.code);
    assert.equal(commit.revision, ++revision);
  }
  async function admit(role) {
    const issued = await f.call(path + '/visitor-link', { ...ownerAccess, method: 'POST', body: { role, durationHours: 1 } });
    assert.equal(issued.status, 201);
    const { link, token } = issued.data;
    const redeemed = await f.call('/api/visitors/redeem', { method: 'POST', body: { token } });
    assert.equal(redeemed.status, 200);
    if (role === 'read') return { link, token, cookie: redeemed.cookie };
    const live = f.visitor(redeemed.cookie);
    await live.opened;
    live.socket.send(JSON.stringify({ type: 'join', linkId: link.id }));
    const ready = await live.next(notice('ready'));
    assert.equal(ready.revision, revision);
    return { link, token, cookie: redeemed.cookie, live, scope: ready.scope };
  }
  const revoke = actor => f.call(`${path}/visitor-link/${actor.link.id}`, { ...ownerAccess, method: 'DELETE' });
  const submit = (actor, body, scope = actor.scope) => f.call('/api/visitors/notes', {
    method: 'POST', cookie: actor.cookie, extraHeaders: pin(actor.link.id, scope), body,
  });
  async function guestScene(actor) {
    const response = await f.call(snapshots, { cookie: actor.cookie, extraHeaders: pin(actor.link.id) });
    assert.equal(response.status, 200);
    assert.equal(response.data.revision, revision);
    return response.data;
  }
  const { x, y, w, h } = target;
  const before = { x, y, w, h };
  const after = { x: x - 30, y: y - 24, w: w + 30, h: h + 24 };
  const resize = (generation, expected, patch) => ({ id: randomUUID(), kind: 'update', objectId: target.id,
    expectedCreatedRevision: generation, expected, patch });
  const reader = await admit('read');
  assert.equal((await guestScene(reader)).contribution, undefined);
  assert.equal((await submit(reader, resize(-1, before, after))).data.code, 'visitor_read_only');
  assert.equal((await revoke(reader)).status, 200);

  const guest = await admit('contribute');
  const initial = await guestScene(guest);
  assert.equal(initial.contribution.noteResize, true);
  const [{ createdRevision }] = initial.contribution.notes;
  const command = resize(createdRevision, before, after);
  assert.equal((await submit(guest, command, 'f'.repeat(64))).status, 401);
  assert.equal((await submit(reader, command, guest.scope)).status, 401);
  assert.equal((await submit(guest, resize(createdRevision, before, { x, y, w }))).status, 400);
  assert.equal((await submit(guest, resize(createdRevision, { x, y }, after))).status, 400);
  assert.equal((await submit(guest, resize(createdRevision, before, { ...after, h: 0 }))).status, 400);
  assert.deepEqual((await guestScene(guest)).objects, [target]);

  async function accept(body, expectedPatch) {
    const result = await submit(guest, body);
    assert.equal(result.status, 200, result.data?.code);
    assert.deepEqual(result.data, { operationId: body.id, objectId: target.id, createdRevision, revision: ++revision, duplicate: false });
    const commit = await socket.next(message => message.type === 'op' && message.revision === revision);
    assert.deepEqual(commit.op.patch, expectedPatch);
    return result.data;
  }
  async function duplicate(body, receipt) {
    const result = await submit(guest, body);
    assert.equal(result.status, 200);
    assert.deepEqual(result.data, { ...receipt, duplicate: true });
    await guestScene(guest);
  }
  const receipt = await accept(command, after);
  assert.deepEqual(await guest.live.next(message => message.type === 'board-changed' && message.revision === receipt.revision),
    { type: 'board-changed', revision: receipt.revision, writable: true, participants: 1 });
  await duplicate(command, receipt);
  assert.equal((await submit(guest, { ...command, patch: { ...after, w: after.w + 1 } })).data.code, 'visitor_operation_conflict');
  const staleWidth = await submit(guest, resize(createdRevision, { ...after, w }, before));
  assert.equal(staleWidth.status, 409);
  assert.equal(staleWidth.data.code, 'visitor_note_changed');

  const newLabel = { text: 'Texte membre', color: '#f5c8d3' };
  await writeMember({ kind: 'update', objectId: target.id, patch: { text: newLabel.text } });
  await writeMember({ kind: 'update', objectId: target.id, patch: { color: newLabel.color } });
  assert.deepEqual((await guestScene(guest)).contribution.history, { undo: command.id, redo: null });
  const history = kind => ({ id: randomUUID(), kind, targetOperationId: command.id });
  const undo = history('undo');
  const undone = await accept(undo, before);
  await duplicate(undo, undone);
  assert.deepEqual((await guestScene(guest)).objects, [{ ...target, ...newLabel }]);
  const redo = history('redo');
  const redone = await accept(redo, after);
  await duplicate(redo, redone);
  assert.deepEqual((await guestScene(guest)).objects, [{ ...target, ...after, ...newLabel }]);

  await writeMember({ kind: 'update', objectId: target.id, patch: { x: after.x + 10, y: after.y + 8 } });
  await writeMember({ kind: 'update', objectId: target.id, patch: { x: after.x, y: after.y } });
  const conflict = await submit(guest, history('undo'));
  assert.equal(conflict.status, 409);
  assert.equal(conflict.data.code, 'visitor_history_conflict');
  assert.deepEqual((await guestScene(guest)).objects, [{ ...target, ...after, ...newLabel }]);

  await writeMember({ kind: 'update', objectId: target.id, patch: { locked: true } });
  const locked = await submit(guest, resize(createdRevision, after, before));
  assert.equal(locked.status, 409);
  assert.equal(locked.data.code, 'object_locked');
  await writeMember({ kind: 'update', objectId: target.id, patch: { locked: false } });
  await writeMember({ kind: 'delete', objectId: target.id });
  const replacement = { ...target, ...after, ...newLabel };
  await writeMember({ kind: 'create', object: replacement });
  for (const old of [command, resize(createdRevision, after, before)]) {
    const outdated = await submit(guest, old);
    assert.equal(outdated.status, 409);
    assert.equal(outdated.data.code, 'object_replaced');
  }
  assert.deepEqual((await guestScene(guest)).objects, [replacement]);
  assert.equal((await revoke(guest)).status, 200);
  assert.deepEqual(await guest.live.next(notice('ended')), { type: 'ended' });
  await guest.live.closed;
  assert.equal((await submit(guest, command)).status, 401);
  const final = await f.call(path, ownerAccess);
  assert.equal(final.data.revision, revision);
  assert.deepEqual(final.data.objects, [replacement]);
});

test('a guest updates individual sticky text styles with reversible absent values and no link edits', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const owner = await f.account('Lou');
  const ownerAccess = { cookie: owner.cookie, extraHeaders: { 'X-Canevif-Account': owner.id } };
  const sticky = note('styled-sticky', { w: 221, h: 151, color: '#bde9e1' });
  const locked = note('locked-sticky', { locked: true });
  const label = note('separate-text', { type: 'text' });
  const format = { version: 1, label: { basis: sticky.text, runs: [{ start: 0, end: 4, link: destination }] } };
  const imported = await f.call('/api/boards/import', { ...ownerAccess, method: 'POST',
    body: { format: 'canevif-board', version: 2, name: 'Style de post-it invité', scene: { objects: [sticky, locked, label],
      textFormats: [{ objectId: sticky.id, format }] } } });
  assert.equal(imported.status, 201);
  const { id } = imported.data.board;
  const path = `/api/boards/${id}`;
  const issue = role => f.call(path + '/visitor-link', { ...ownerAccess, method: 'POST', body: { role, durationHours: 1 } });
  const issueResult = await issue('contribute');
  assert.equal(issueResult.status, 201);
  const { link, token } = issueResult.data;
  async function guest() {
    const admitted = await f.call('/api/visitors/redeem', { method: 'POST', body: { token } });
    assert.equal(admitted.status, 200);
    const live = f.visitor(admitted.cookie);
    await live.opened;
    live.socket.send(JSON.stringify({ type: 'join', linkId: link.id }));
    const ready = await live.next(notice('ready'));
    return { cookie: admitted.cookie, extraHeaders: pin(link.id, ready.scope) };
  }
  const a = await guest();
  const b = await guest();
  async function member(flags) {
    const live = connectBoard(f.app.url, id, owner.cookie, [['account', owner.id], ...flags.map(flag => [flag, '1'])], headers);
    f.sockets.add(live.socket);
    await live.open;
    return { live, snapshot: await live.next(notice('snapshot')) };
  }
  const { live: old } = await member(['noteStyleResets']);
  const { live: current, snapshot: currentOwner } = await member(['noteStyleResets', 'noteTextStyleResets']);
  const snapshot = async () => {
    const response = await f.call(snapshots, a);
    assert.equal(response.status, 200);
    assert.equal(JSON.stringify(response.data).includes(destination), false);
    return response.data;
  };
  const before = await snapshot();
  const generation = before.contribution.notes.find(item => item.id === sticky.id).createdRevision;
  const change = (field, expected, value, objectId = sticky.id, expectedCreatedRevision = generation) =>
    ({ id: randomUUID(), kind: 'update', objectId, expectedCreatedRevision, expected: { [field]: expected }, patch: { [field]: value } });
  const submit = (actor, body) => f.call('/api/visitors/notes', { ...actor, method: 'POST', body });
  const weight = change('fontWeight', null, 'bold');
  const confirmed = await submit(a, weight);
  assert.equal(confirmed.status, 200, confirmed.data.code);
  assert.equal((await snapshot()).contribution.noteTextStyle, true);
  assert.equal(before.contribution.notes.find(item => item.id === sticky.id).textEditable, false);
  assert.deepEqual((await submit(a, weight)).data, { ...confirmed.data, duplicate: true });
  const italic = await submit(b, change('fontStyle', null, 'italic'));
  assert.equal(italic.status, 200);
  assert.equal((await submit(b, change('fontWeight', null, 'normal'))).status, 409);

  const undo = (original, kind = 'undo') => ({ id: randomUUID(), kind, targetOperationId: original.id });
  const reset = undo(weight);
  const resetResult = await submit(a, reset);
  assert.equal(resetResult.status, 200, resetResult.data.code);
  const resetRevision = resetResult.data.revision;
  const legacyView = await old.next(message => message.type === 'snapshot' && message.revision === resetRevision);
  assert.equal(Object.hasOwn(legacyView.objects.find(item => item.id === sticky.id), 'fontWeight'), false);
  const delta = await current.next(message => message.type === 'op' && message.revision === resetRevision);
  assert.deepEqual(delta.op.patch, { fontWeight: null });
  assert.deepEqual((await submit(a, reset)).data, { ...resetResult.data, duplicate: true });
  assert.equal((await submit(a, undo(weight, 'redo'))).status, 200);
  for (const [field, value] of [['fontSize', 24], ['fontSize', null], ['textAlign', 'left'], ['textColor', '#222222']]) {
    const previous = field === 'fontSize' && value === null ? 24 : null;
    const result = await submit(a, change(field, previous, value));
    assert.equal(result.status, 200);
    if (field === 'fontSize' && value === null) {
      const auto = await old.next(message => message.type === 'op' && message.revision === result.data.revision);
      assert.deepEqual(auto.op.patch, { fontSize: null });
    }
  }
  const color = change('textColor', '#222222', '#333333');
  assert.equal((await submit(a, color)).status, 200);
  assert.equal((await submit(b, change('textColor', '#333333', '#444444'))).status, 200);
  assert.equal((await submit(b, change('textColor', '#444444', '#333333'))).status, 200);
  assert.equal((await submit(a, undo(color))).data.code, 'visitor_history_conflict');
  const last = await snapshot();
  for (const rejected of [change('fontSize', null, 2), change('textAlign', 'left', null), change('fontStyle', 'italic', true),
    { ...change('fontWeight', 'bold', 'normal'), patch: { fontWeight: 'normal', w: 300 } }]) {
    assert.equal((await submit(a, rejected)).status, 400);
  }
  assert.equal((await submit(a, change('fontWeight', null, 'bold', locked.id, generation + 1))).data.code, 'object_locked');
  assert.ok([403, 404].includes((await submit(a, change('fontWeight', null, 'bold', label.id, generation + 2))).status));
  assert.equal((await submit(a, change('fontWeight', 'bold', 'normal', sticky.id, generation + 1))).data.code, 'object_replaced');
  assert.equal((await submit({ ...a, extraHeaders: pin(link.id, 'f'.repeat(64)) }, change('fontWeight', 'bold', 'normal'))).status, 401);
  const memberOp = { id: randomUUID(), kind: 'update', objectId: sticky.id, patch: { fontWeight: null } };
  current.send({ type: 'op', op: memberOp, draftScope: currentOwner.draftScope });
  const rejectedReset = await current.next(message => message.op?.id === memberOp.id || message.opId === memberOp.id);
  assert.equal(rejectedReset.type, 'error');
  assert.equal(rejectedReset.code, 'invalid_request');
  assert.equal((await snapshot()).revision, last.revision);
  assert.deepEqual(last.objects.find(item => item.id === sticky.id), { ...sticky, fontWeight: 'bold', fontStyle: 'italic', textAlign: 'left', textColor: '#333333' });
  const native = await f.call(path + '/native-archive', { ...ownerAccess, extraHeaders: { ...ownerAccess.extraHeaders,
    'X-Canevif-Native-Archive-Version': '2', 'X-Canevif-Native-Archive-Links': '1' } });
  assert.equal(native.status, 200);
  assert.deepEqual(native.data.textFormats, [{ objectId: sticky.id, format }]);
  assert.equal((await f.call(path + '/visitor-link/' + link.id, { ...ownerAccess, method: 'DELETE' })).status, 200);
  assert.equal((await submit(a, weight)).status, 401);
});

test('a guest rich draft keeps canonical links while formatting a selection and retains no-link text editing', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const owner = await f.account('Lou');
  const ownerAccess = { cookie: owner.cookie, extraHeaders: { 'X-Canevif-Account': owner.id } };
  const linked = note('selection-linked', { text: 'Alpha Bravo' });
  const plain = note('selection-plain');
  delete plain.text;
  const second = 'https://other.example.test/second';
  const format = (basis, runs) => ({ version: 1, label: { basis, runs } });
  const initialFormat = format(linked.text, [{ start: 0, end: 5, link: destination }, { start: 6, end: 11, link: second }]);
  const created = await f.call('/api/boards/import', { ...ownerAccess, method: 'POST',
    body: { format: 'canevif-board', version: 2, name: 'Sélection invitée', scene: { objects: [linked, plain],
      textFormats: [{ objectId: linked.id, format: initialFormat }] } } });
  assert.equal(created.status, 201);
  const { id } = created.data.board;
  const path = `/api/boards/${id}`;
  const args = [['account', owner.id], ['richText', '1'], ['richTextLists', '1'], ['richTextLinks', '1']];
  const member = connectBoard(f.app.url, id, owner.cookie, args, headers);
  f.sockets.add(member.socket);
  await member.open;
  await member.next(notice('snapshot'));
  const issued = await f.call(path + '/visitor-link', { ...ownerAccess, method: 'POST', body: { role: 'contribute', durationHours: 1 } });
  assert.equal(issued.status, 201);
  const { token, link } = issued.data;
  const admitted = await f.call('/api/visitors/redeem', { method: 'POST', body: { token } });
  assert.equal(admitted.status, 200);
  const live = f.visitor(admitted.cookie);
  await live.opened;
  live.socket.send(JSON.stringify({ type: 'join', linkId: link.id }));
  const { scope } = await live.next(notice('ready'));
  const guest = { cookie: admitted.cookie, extraHeaders: pin(link.id, scope) };
  const read = async () => {
    const snapshot = await f.call(snapshots, guest);
    assert.equal(snapshot.status, 200);
    for (const hidden of [destination, second]) assert.equal(JSON.stringify(snapshot.data).includes(hidden), false);
    return snapshot.data;
  };
  const original = await read();
  const generation = id => original.contribution.notes.find(entry => entry.id === id).createdRevision;
  const edit = (object, expectedText, text, textFormat, observedRevision) => ({ id: randomUUID(), kind: 'rich-text',
    objectId: object.id, expectedCreatedRevision: generation(object.id), observedRevision, expectedText, text, textFormat });
  const submit = body => f.call('/api/visitors/notes', { ...guest, method: 'POST', body });
  const action = (kind, targetOperationId) => ({ id: randomUUID(), kind, targetOperationId });
  const shown = format(linked.text, [{ start: 0, end: 11, italic: true }]);
  const style = edit(linked, linked.text, linked.text, shown, original.revision);
  const moved = await submit({ id: randomUUID(), kind: 'update', objectId: linked.id, expectedCreatedRevision: generation(linked.id),
    expected: { x: 0, y: 0 }, patch: { x: 20, y: 10 } });
  assert.equal(moved.status, 200);
  const applied = await submit(style);
  assert.equal(applied.status, 200, applied.data.code);
  assert.equal(applied.data.revision, moved.data.revision + 1);
  const delta = await member.next(message => message.op?.id === style.id);
  assert.deepEqual(delta.textFormat, format(linked.text, [{ start: 0, end: 5, italic: true, link: destination },
    { start: 5, end: 6, italic: true }, { start: 6, end: 11, italic: true, link: second }]));
  const current = await read();
  assert.equal(current.contribution.noteRichText, true);
  assert.equal(current.contribution.notes.find(entry => entry.id === linked.id).richTextWritable, false);
  assert.equal(current.contribution.notes.find(entry => entry.id === plain.id).richTextWritable, true);
  assert.deepEqual(current.textFormats, [{ objectId: linked.id, format: shown }]);
  assert.deepEqual((await submit(style)).data, { ...applied.data, duplicate: true });
  const historyDatabase = new DatabaseSync(f.dbPath, { readOnly: true });
  try {
    const saved = historyDatabase.prepare('SELECT before FROM board_visitor_note_history_v5 WHERE board_id = ? AND original_revision = ?')
      .get(id, applied.data.revision);
    for (const hidden of [destination, second]) assert.equal(saved.before.includes(hidden), false);
  } finally { historyDatabase.close(); }

  const unlinkText = await submit(edit(linked, linked.text, 'Replaced', null, current.revision));
  assert.equal(unlinkText.status, 409);
  assert.equal((await submit(edit(linked, linked.text, linked.text, initialFormat, current.revision))).status, 400);
  const undoStyle = await submit(action('undo', style.id));
  assert.equal(undoStyle.status, 200);
  assert.equal((await read()).textFormats, undefined);
  assert.equal((await submit(action('redo', style.id))).status, 200);
  assert.equal((await submit(edit(linked, linked.text, linked.text, null, current.revision))).status, 409);

  const other = await f.call('/api/visitors/redeem', { method: 'POST', body: { token } });
  assert.equal(other.status, 200);
  const otherLive = f.visitor(other.cookie);
  await otherLive.opened;
  otherLive.socket.send(JSON.stringify({ type: 'join', linkId: link.id }));
  const { scope: otherScope } = await otherLive.next(notice('ready'));
  const otherAccess = { cookie: other.cookie, extraHeaders: pin(link.id, otherScope) };
  const during = await f.call('/api/visitors/notes', { ...otherAccess, method: 'POST',
    body: edit(linked, linked.text, linked.text, null, (await read()).revision) });
  assert.equal(during.status, 200);
  const after = await f.call('/api/visitors/notes', { ...otherAccess, method: 'POST',
    body: edit(linked, linked.text, linked.text, shown, during.data.revision) });
  assert.equal(after.status, 200);
  const conflict = await submit(action('undo', style.id));
  assert.equal(conflict.status, 409);
  assert.equal(conflict.data.code, 'visitor_history_conflict');
  assert.deepEqual((await read()).textFormats, [{ objectId: linked.id, format: shown }]);

  const text = 'Texte enrichi';
  const latest = await read();
  const createdText = edit(plain, null, text, format(text, [{ start: 0, end: 5, bold: true }]), latest.revision);
  assert.equal((await submit(createdText)).status, 200);
  assert.equal((await read()).contribution.notes.find(entry => entry.id === plain.id).richTextWritable, true);
  const removedText = await submit(action('undo', createdText.id));
  assert.equal(removedText.status, 200);
  const memberReload = await member.next(message => message.type === 'snapshot' && message.revision === removedText.data.revision);
  assert.equal(Object.hasOwn(memberReload.objects.find(item => item.id === plain.id), 'text'), false);
  assert.equal(Object.hasOwn((await read()).objects.find(item => item.id === plain.id), 'text'), false);
});

test('guest free-text capability gates typed writes, scoped receipts and both history heads', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const owner = await f.account('Membre de recette texte');
  const ownerAccess = { cookie: owner.cookie, extraHeaders: { 'X-Canevif-Account': owner.id } };
  const sticky = note('free-text-sticky');
  const linkedText = note('free-text-linked', { type: 'text', text: 'Alpha Bravo' });
  const locked = note('free-text-locked', { type: 'text', locked: true });
  const grouped = note('free-text-grouped', { type: 'text', groupId: 'mixed-group' });
  const hidden = 'https://other.example.test/second';
  const format = (basis, runs) => ({ version: 1, label: { basis, runs } });
  const canonical = format(linkedText.text, [{ start: 0, end: 5, link: destination }, { start: 6, end: 11, link: hidden }]);
  const imported = await f.call('/api/boards/import', { ...ownerAccess, method: 'POST',
    body: { format: 'canevif-board', version: 2, name: 'Texte libre invité',
      scene: { objects: [sticky, linkedText, locked, grouped], textFormats: [{ objectId: linkedText.id, format: canonical }] } } });
  assert.equal(imported.status, 201);
  const boardId = imported.data.board.id;
  const path = '/api/boards/' + boardId;
  const issued = await f.call(path + '/visitor-link', { ...ownerAccess, method: 'POST', body: { role: 'contribute', durationHours: 1 } });
  assert.equal(issued.status, 201);
  const { link, token } = issued.data;
  const admitted = await f.call('/api/visitors/redeem', { method: 'POST', body: { token } });
  assert.equal(admitted.status, 200);
  const cookie = admitted.cookie;
  async function connect() {
    const live = f.visitor(cookie);
    await live.opened;
    live.socket.send(JSON.stringify({ type: 'join', linkId: link.id }));
    return (await live.next(notice('ready'))).scope;
  }
  const scope = await connect();
  const freeTextHeader = { 'X-Canevif-Visitor-Free-Text': '1' };
  const read = async (enable = true, version, customHeaders) => {
    const response = await f.call(snapshots + (version ? '?version=' + encodeURIComponent(version) : ''), {
      cookie, extraHeaders: { ...pin(link.id), ...(enable && freeTextHeader), ...customHeaders },
    });
    assert.equal(response.status, 200);
    for (const url of [destination, hidden]) assert.equal(JSON.stringify(response.data).includes(url), false);
    return response.data;
  };
  const submit = (body, enable = true, options) => f.call('/api/visitors/notes', {
    cookie, method: 'POST', extraHeaders: { ...pin(link.id, scope), ...(enable && freeTextHeader), ...options }, body,
  });
  const confirm = async body => {
    const response = await submit(body);
    assert.equal(response.status, 200, response.data?.code);
    return response.data;
  };
  const initial = await read();
  const legacy = await read(false, initial.version);
  assert.notEqual(legacy.version, initial.version);
  assert.equal((await read(true, initial.version)).unchanged, true);
  assert.equal((await read(true, legacy.version)).unchanged, undefined);
  assert.deepEqual(initial.contribution.notes, legacy.contribution.notes);
  assert.equal(Object.hasOwn(legacy.contribution, 'freeText'), false);
  assert.equal(Object.hasOwn((await read(false, undefined, { 'X-Canevif-Visitor-Free-Text': ['1', '1'] })).contribution, 'freeText'), false);
  assert.deepEqual(initial.contribution.freeText.history, { undo: false, redo: false });
  const [permission] = initial.contribution.freeText.objects;
  assert.deepEqual(initial.contribution.freeText.objects.map(object => object.id), [linkedText.id]);
  assert.equal(permission.richTextWritable, false);
  assert.equal(permission.textEditable, false);

  const firstSticky = { id: randomUUID(), kind: 'create', object: note(randomUUID()) };
  await confirm(firstSticky);
  const object = note(randomUUID(), { type: 'text', text: 'Texte libre' });
  const create = { id: randomUUID(), kind: 'create', object };
  assert.equal((await submit(create, false)).status, 400);
  assert.equal((await submit(create, false, { 'X-Canevif-Visitor-Free-Text': ['1', '1'] })).status, 400);
  assert.equal((await submit({ ...create, object: { ...object, color: '#ffeeee' } })).status, 400);
  const creation = await confirm(create);
  assert.deepEqual((await read()).contribution.history, { undo: create.id, redo: null });
  assert.deepEqual((await read(false)).contribution.history, { undo: null, redo: null });
  assert.deepEqual((await read()).contribution.freeText.history, { undo: true, redo: false });
  assert.equal((await submit(create, false)).status, 400);
  assert.deepEqual((await confirm(create)), { ...creation, duplicate: true });
  assert.equal((await submit(create, true, { 'X-Canevif-Visit-Scope': 'f'.repeat(64) })).status, 401);

  const move = { id: randomUUID(), kind: 'update', objectType: 'text', objectId: object.id, expectedCreatedRevision: creation.createdRevision,
    expected: { x: 0, y: 0 }, patch: { x: 30, y: 50 } };
  assert.equal((await submit(move, false)).status, 400);
  const { objectType, ...untyped } = move;
  assert.equal((await submit(untyped)).status, 404);
  assert.equal((await submit({ ...move, objectId: firstSticky.object.id })).status, 404);
  assert.equal((await submit({ ...move, expectedCreatedRevision: creation.createdRevision + 1 })).data.code, 'object_replaced');
  assert.equal((await submit({ ...move, expected: { x: 0, y: 0, w: 188, h: 160 }, patch: { x: 0, y: 0, w: 300, h: 160 } })).status, 400);
  const guards = new DatabaseSync(f.dbPath, { readOnly: true });
  let lockedGeneration;
  let groupedGeneration;
  try {
    const generation = guards.prepare('SELECT created_revision FROM board_objects WHERE board_id = ? AND id = ?');
    lockedGeneration = generation.get(boardId, locked.id).created_revision;
    groupedGeneration = generation.get(boardId, grouped.id).created_revision;
  } finally { guards.close(); }
  assert.equal((await submit({ ...move, objectId: locked.id, expectedCreatedRevision: lockedGeneration })).data.code, 'object_locked');
  assert.equal((await submit({ ...move, objectId: grouped.id, expectedCreatedRevision: groupedGeneration })).data.code, 'visitor_note_grouped');
  const moved = await confirm(move);
  assert.equal(moved.revision, creation.revision + 1);
  assert.equal((await submit({ ...move, patch: { x: 31, y: 50 } })).data.code, 'visitor_operation_conflict');
  assert.equal((await submit({ ...move, id: randomUUID() })).data.code, 'visitor_note_changed');
  const revisedText = 'Texte confirmé';
  const text = { ...move, id: randomUUID(), expected: { text: object.text }, patch: { text: revisedText } };
  const written = await confirm(text);

  const styled = format(linkedText.text, [{ start: 0, end: 11, bold: true }]);
  const rich = { id: randomUUID(), kind: 'rich-text', objectType, objectId: linkedText.id,
    expectedCreatedRevision: permission.createdRevision, observedRevision: written.revision,
    expectedText: linkedText.text, text: linkedText.text, textFormat: styled };
  assert.equal((await submit(rich, false)).status, 400);
  assert.equal((await submit({ ...rich, text: 'Remplacement', textFormat: null })).data.code, 'visitor_rich_text_read_only');
  assert.equal((await submit({ ...rich, textFormat: canonical })).status, 400);
  const confirmed = await confirm(rich);
  assert.equal((await submit({ ...rich, id: randomUUID(), textFormat: null })).data.code, 'rich_text_changed');
  assert.deepEqual((await read()).textFormats, [{ objectId: linkedText.id, format: styled }]);
  const archive = await f.call(path + '/native-archive', { ...ownerAccess, extraHeaders: { ...ownerAccess.extraHeaders,
    'X-Canevif-Native-Archive-Version': '2', 'X-Canevif-Native-Archive-Links': '1' } });
  assert.equal(archive.status, 200);
  assert.deepEqual(archive.data.textFormats, [{ objectId: linkedText.id, format: format(linkedText.text, [
    { start: 0, end: 5, bold: true, link: destination }, { start: 5, end: 6, bold: true }, { start: 6, end: 11, bold: true, link: hidden },
  ]) }]);
  const action = (kind, targetOperationId) => ({ id: randomUUID(), kind, targetOperationId, objectType });
  const undoStyle = action('undo', rich.id);
  assert.equal((await submit(undoStyle, false)).status, 400);
  assert.equal((await submit({ id: randomUUID(), kind: 'undo', targetOperationId: rich.id }, false)).data.code, 'visitor_history_unavailable');
  assert.equal((await submit({ id: randomUUID(), kind: 'undo', targetOperationId: firstSticky.id }, false)).data.code, 'visitor_history_unavailable');
  assert.equal((await read()).revision, confirmed.revision);
  await confirm(undoStyle);
  await confirm(action('undo', text.id));
  await confirm(action('undo', move.id));
  const undoCreate = action('undo', create.id);
  const tombstone = await confirm(undoCreate);
  assert.equal((await read()).objects.some(item => item.id === object.id), false);
  assert.deepEqual((await read()).contribution.freeText.history, { undo: false, redo: true });
  assert.deepEqual((await read(false)).contribution.history, { undo: firstSticky.id, redo: null });

  await f.restart();
  assert.equal(await connect(), scope);
  assert.deepEqual((await confirm(undoCreate)), { ...tombstone, duplicate: true });
  const redo = action('redo', create.id);
  assert.equal((await submit(redo, false)).status, 400);
  assert.equal((await submit({ id: randomUUID(), kind: 'redo', targetOperationId: create.id })).data.code, 'visitor_history_unavailable');
  const recreated = await confirm(redo);
  assert.equal(recreated.createdRevision, recreated.revision);
  assert.ok(recreated.createdRevision > creation.createdRevision);
  assert.deepEqual((await read()).objects.find(item => item.id === object.id), object);
  assert.equal((await submit(move)).data.code, 'object_replaced');
  await confirm(action('redo', move.id));
  assert.deepEqual((await read()).objects.find(item => item.id === object.id), { ...object, ...move.patch });

  const source = await f.call('/api/boards/import', { ...ownerAccess, method: 'POST',
    body: { name: 'Source de texte liée', objects: [note('source-free-text', { type: 'text' })] } });
  assert.equal(source.status, 201);
  const targetBoard = await f.call(path, ownerAccess);
  assert.equal(targetBoard.status, 200);
  const copy = await f.call(path + '/synced-copies', { ...ownerAccess, method: 'POST',
    body: { id: randomUUID(), sourceBoardId: source.data.board.id, sourceObjectId: 'source-free-text',
      draftScope: targetBoard.data.draftScope, x: 25, y: 35 } });
  assert.equal(copy.status, 201);
  const copied = (await read()).objects.find(item => item.id === copy.data.copyId);
  // Linked text is stored in this board as a copy marker, not an editable text object.
  assert.equal(copied.type, 'rect');
  assert.equal((await read()).contribution.freeText.objects.some(item => item.id === copied.id), false);
  assert.equal((await submit({ ...move, id: randomUUID(), objectId: copied.id, expectedCreatedRevision: copy.data.revision,
    expected: { x: copied.x, y: copied.y } })).data.code, 'visitor_note_unavailable');

  const lockPath = path + '/object-lock/' + object.id;
  const open = await f.call(lockPath, ownerAccess);
  assert.equal(open.status, 200);
  const held = await f.call(lockPath, { ...ownerAccess, method: 'PUT',
    body: { operationId: randomUUID(), draftScope: targetBoard.data.draftScope, expectedGeneration: open.data.generation,
      expectedToken: open.data.token, mode: 'facilitator' } });
  assert.equal(held.status, 200);
  assert.equal((await read()).contribution.freeText.objects.some(item => item.id === object.id), false);
  const freshMove = { ...move, id: randomUUID(), expectedCreatedRevision: recreated.createdRevision, expected: move.patch, patch: { x: 60, y: 70 } };
  assert.equal((await submit(freshMove)).data.code, 'object_locked');
  assert.equal((await submit(redo)).data.code, 'object_locked');

  const workshop = body => f.call(path + '/private-workshop', { ...ownerAccess, method: 'POST', body });
  const started = await workshop({ action: 'start', anonymous: true, allowOthersToClose: false });
  assert.equal(started.status, 200);
  assert.equal((await read()).contribution.writable, false);
  assert.equal((await submit(redo)).data.code, 'visitor_private_workshop');
  assert.equal((await submit({ ...freshMove, objectId: linkedText.id, expectedCreatedRevision: permission.createdRevision })).data.code,
    'visitor_private_workshop');
  assert.equal((await workshop({ action: 'close', roundId: started.data.round.id })).status, 200);

  assert.equal((await f.call(path + '/visitor-link/' + link.id, { ...ownerAccess, method: 'DELETE' })).status, 200);
  assert.equal((await submit(redo)).status, 401);
});

test('guest basic shape permissions count toward the snapshot byte limit', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const owner = await f.account('Membre de recette formes volumineuses');
  const created = await f.call('/api/boards', { cookie: owner.cookie, method: 'POST', body: { name: 'Budget des formes' } });
  assert.equal(created.status, 201);
  const { id } = created.data.board;
  const objectCount = 705;
  const limit = 16 * 1024 * 1024;
  const sample = (index, text) => note('forme-' + index, { type: 'rect', text });
  const baseBytes = Array.from({ length: objectCount }, (_, index) => Buffer.byteLength(JSON.stringify(sample(index, ''))))
    .reduce((total, size) => total + size, 0);
  const text = '界'.repeat(Math.floor((limit - 4_096 - baseBytes) / (3 * objectCount)));
  const database = new DatabaseSync(f.dbPath);
  try {
    database.exec('PRAGMA foreign_keys = ON; BEGIN IMMEDIATE;');
    const insertObject = database.prepare('INSERT INTO board_objects (board_id, id, created_revision, payload) VALUES (?, ?, ?, ?)');
    for (let index = 0; index < objectCount; index++) {
      const object = sample(index, text);
      insertObject.run(id, object.id, index - objectCount, JSON.stringify(object));
    }
    database.exec('COMMIT;');
  } finally { database.close(); }
  const issued = await f.call('/api/boards/' + id + '/visitor-link', { cookie: owner.cookie, method: 'POST', body: { role: 'contribute', durationHours: 1 } });
  assert.equal(issued.status, 201);
  const { token, link } = issued.data;
  const redeemed = await f.call('/api/visitors/redeem', { method: 'POST', body: { token } });
  assert.equal(redeemed.status, 200);
  const ordinary = await f.call(snapshots, { cookie: redeemed.cookie, extraHeaders: pin(link.id) });
  assert.equal(ordinary.status, 200);
  assert.equal(ordinary.data.objects.length, objectCount);
  const optIn = await f.call(snapshots, { cookie: redeemed.cookie,
    extraHeaders: { ...pin(link.id), 'X-Canevif-Visitor-Basic-Shapes': '1' } });
  assert.equal(optIn.status, 413);
  assert.equal(optIn.data.code, 'visitor_board_too_large');
});

test('guest basic shape capability gates geometry, v7 history and durable scoped receipts', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const owner = await f.account('Membre de recette formes');
  const ownerAccess = { cookie: owner.cookie, extraHeaders: { 'X-Canevif-Account': owner.id } };
  const rect = note('basic-existing', { type: 'rect' });
  const ellipse = note('basic-legacy-ellipse', { type: 'ellipse', shape: 'rounded-rectangle' });
  const castEllipse = note('basic-rect-ellipse', { type: 'rect', shape: 'ellipse' });
  const nested = note('nested-shape', { type: 'rect', frameParentId: 'source-frame' });
  const denied = [
    note('advanced', { type: 'ellipse', shape: 'diamond' }),
    note('grouped-shape', { type: 'rect', groupId: 'mixed-group' }),
    note('locked-shape', { type: 'rect', locked: true }),
    note('mind-map-root', { type: 'rect', mindMapParentId: null }),
    note('linked-shape', { type: 'rect', linkUrl: destination }),
    note('prototype-shape', { type: 'rect', prototypeTargetId: 'source-frame' }),
    note('prototype-control', { type: 'rect', prototypeControl: 'checkbox' }),
  ];
  const frame = note('source-frame', { type: 'frame', w: 800, h: 500 });
  const imported = await f.call('/api/boards/import', { ...ownerAccess, method: 'POST',
    body: { name: 'Formes simples invitées', objects: [rect, ellipse, castEllipse, frame, nested, ...denied] } });
  assert.equal(imported.status, 201);
  const boardId = imported.data.board.id;
  const path = '/api/boards/' + boardId;
  async function guest(role) {
    const issued = await f.call(path + '/visitor-link', { ...ownerAccess, method: 'POST', body: { role, durationHours: 1 } });
    assert.equal(issued.status, 201);
    const { link, token } = issued.data;
    const redeemed = await f.call('/api/visitors/redeem', { method: 'POST', body: { token } });
    assert.equal(redeemed.status, 200);
    return { cookie: redeemed.cookie, link };
  }
  const actor = await guest('contribute');
  async function connect() {
    const live = f.visitor(actor.cookie);
    await live.opened;
    live.socket.send(JSON.stringify({ type: 'join', linkId: actor.link.id }));
    return { live, scope: (await live.next(notice('ready'))).scope };
  }
  let { live, scope } = await connect();
  const shapes = { 'X-Canevif-Visitor-Basic-Shapes': '1' };
  const text = { 'X-Canevif-Visitor-Free-Text': '1' };
  const both = { ...shapes, ...text };
  const read = async (capability = shapes, version, visitor = actor, status = 200) => {
    const response = await f.call(snapshots + (version ? '?version=' + encodeURIComponent(version) : ''), {
      cookie: visitor.cookie, extraHeaders: { ...pin(visitor.link.id), ...capability },
    });
    assert.equal(response.status, status);
    assert.equal(JSON.stringify(response.data).includes(destination), false);
    return response.data;
  };
  const write = (body, capability = shapes, visitor = actor, scopePin = scope) => f.call('/api/visitors/notes', {
    cookie: visitor.cookie, method: 'POST', extraHeaders: { ...pin(visitor.link.id, scopePin), ...capability }, body,
  });
  async function commit(body, capability) {
    const response = await write(body, capability);
    assert.equal(response.status, 200, response.data?.code);
    return response.data;
  }

  const initial = await read();
  const old = await read({}, initial.version);
  assert.notEqual(initial.version, old.version);
  assert.equal((await read(shapes, initial.version)).unchanged, true);
  assert.equal(Object.hasOwn(old.contribution, 'basicShapes'), false);
  assert.equal(Object.hasOwn((await read({ 'X-Canevif-Visitor-Basic-Shapes': ['1', '1'] })).contribution, 'basicShapes'), false);
  assert.equal(Object.hasOwn(initial.contribution, 'freeText'), false);
  assert.deepEqual(initial.contribution.notes, old.contribution.notes);
  assert.deepEqual(initial.contribution.basicShapes.history, { undo: null, redo: null });
  assert.deepEqual(initial.contribution.basicShapes.objects.map(({ id, type }) => [id, type]), [
    [rect.id, 'rect'], [ellipse.id, 'ellipse'], [castEllipse.id, 'rect'], [nested.id, 'rect'],
  ]);

  const label = { id: randomUUID(), kind: 'create', object: note(randomUUID(), { type: 'text' }) };
  assert.equal((await write(label)).status, 400);
  await commit(label, text);
  assert.deepEqual((await read()).contribution.history, { undo: null, redo: null });
  assert.equal((await read(both)).contribution.history.undo, label.id);
  const object = { id: randomUUID(), type: 'rect', x: 0, y: 0, w: 8, h: 14, stroke: '#123456', fill: '#16345688', shape: 'rounded-rectangle' };
  const create = { id: randomUUID(), kind: 'create', object };
  assert.equal((await write(create, text)).status, 400);
  assert.equal((await write(create, {}, actor)).status, 400);
  assert.equal((await write(create, shapes, actor, 'f'.repeat(64))).status, 401);
  for (const patch of [{ text: 'Interdit' }, { stroke: '#12345688' }, { fill: '#123456' }, { shape: 'ellipse' }, { w: 7 }, { h: 0 }]) {
    assert.equal((await write({ ...create, object: { ...object, ...patch } })).status, 400);
  }
  const created = await commit(create);
  assert.deepEqual((await read(both)).contribution.basicShapes.history, { undo: 'rect', redo: null });
  assert.deepEqual((await read(text)).contribution.history, { undo: null, redo: null });
  assert.deepEqual((await read(text)).contribution.freeText.history, { undo: false, redo: false });

  const movement = (target, generation, type = target.type, x = 25) => ({
    id: randomUUID(), kind: 'update', objectType: type, objectId: target.id, expectedCreatedRevision: generation,
    expected: { x: target.x, y: target.y }, patch: { x, y: 45 },
  });
  const bounds = ({ x, y, w, h }) => ({ x, y, w, h });
  const resize = { ...movement(object, created.createdRevision), expected: bounds(object), patch: { ...bounds(object), y: 6, w: 27 } };
  const { objectType, ...untyped } = resize;
  assert.equal((await write(untyped)).status, 404);
  assert.equal((await write({ ...resize, objectType: 'ellipse' })).status, 404);
  assert.equal((await write({ ...resize, expectedCreatedRevision: created.createdRevision + 1 })).data.code, 'object_replaced');
  assert.equal((await write({ ...resize, patch: { ...resize.patch, w: 15 } })).status, 400);
  assert.equal((await write({ ...resize, expected: { fill: '#16345688' }, patch: { fill: '#16345677' } })).status, 400);
  const generations = new DatabaseSync(f.dbPath, { readOnly: true });
  try {
    const current = generations.prepare('SELECT created_revision FROM board_objects WHERE board_id = ? AND id = ?');
    for (const item of denied) {
      const result = await write(movement(item, current.get(boardId, item.id).created_revision));
      assert.ok([403, 404, 409].includes(result.status), item.id + ': ' + result.status);
    }
  } finally { generations.close(); }

  const resized = await commit(resize);
  assert.equal(resized.revision, created.revision + 1);
  assert.deepEqual((await read()).objects.find(item => item.id === object.id), { ...object, ...resize.patch });
  const action = (kind, target, type = 'rect') => ({ id: randomUUID(), kind, targetOperationId: target.id, objectType: type });
  const undoneResize = await commit(action('undo', resize));
  assert.deepEqual((await read()).objects.find(item => item.id === object.id), object);
  assert.equal(undoneResize.revision, resized.revision + 1);
  assert.equal((await write(action('redo', resize, 'ellipse'))).data.code, 'visitor_history_unavailable');
  await commit(action('redo', resize));
  const move = movement({ ...object, ...resize.patch }, created.createdRevision);
  const moved = await commit(move);

  const member = connectBoard(f.app.url, boardId, owner.cookie, [['account', owner.id]], headers);
  f.sockets.add(member.socket);
  await member.open;
  const memberDraft = (await member.next(notice('snapshot'))).draftScope;
  const sourceBoard = await f.call('/api/boards/import', { ...ownerAccess, method: 'POST',
    body: { name: 'Source de forme liée', objects: [note('source-linked-form', { type: 'rect' })] } });
  assert.equal(sourceBoard.status, 201);
  const linked = await f.call(path + '/synced-copies', { ...ownerAccess, method: 'POST',
    body: { id: randomUUID(), sourceBoardId: sourceBoard.data.board.id, sourceObjectId: 'source-linked-form',
      draftScope: memberDraft, x: 25, y: 35 } });
  assert.equal(linked.status, 201);
  const linkedScene = await read();
  const marker = linkedScene.objects.find(item => item.id === linked.data.copyId);
  assert.equal(marker.type, 'rect');
  assert.equal(linkedScene.contribution.basicShapes.objects.some(item => item.id === marker.id), false);
  assert.equal((await write(movement(marker, linked.data.revision))).data.code, 'synced_copy_read_only');
  async function memberPatch(patch) {
    const op = { id: randomUUID(), kind: 'update', objectId: object.id, patch };
    member.send({ type: 'op', op, draftScope: memberDraft });
    return member.next(frame => frame.op?.id === op.id || frame.opId === op.id);
  }
  assert.equal((await memberPatch({ shape: 'triangle' })).type, 'op');
  assert.equal((await read()).contribution.basicShapes.objects.some(item => item.id === object.id), false);
  assert.ok([404, 409].includes((await write(move)).status));
  assert.ok([404, 409].includes((await write(action('undo', move))).status));
  assert.equal((await memberPatch({ shape: 'rounded-rectangle', x: 90 })).type, 'op');
  assert.equal((await write({ ...move, id: randomUUID() })).data.code, 'visitor_note_changed');
  assert.equal((await write(action('undo', move))).data.code, 'visitor_history_conflict');
  assert.deepEqual((await commit(move)), { ...moved, duplicate: true });
  assert.equal((await write({ ...move, patch: { x: 26, y: 45 } })).data.code, 'visitor_operation_conflict');

  const newEllipse = { id: randomUUID(), kind: 'create',
    object: { ...object, id: randomUUID(), type: 'ellipse', shape: 'ellipse' } };
  assert.equal((await write({ ...newEllipse, object: { ...newEllipse.object, shape: 'rectangle' } })).status, 400);
  const createdEllipse = await commit(newEllipse);
  const undoEllipse = action('undo', newEllipse, 'ellipse');
  const deletedEllipse = await commit(undoEllipse);
  assert.equal((await read()).objects.some(item => item.id === newEllipse.object.id), false);
  assert.equal((await read()).contribution.basicShapes.history.redo, 'ellipse');
  assert.equal((await read(text)).contribution.history.redo, null);
  const redoEllipse = action('redo', newEllipse, 'ellipse');
  assert.equal((await write(redoEllipse, text)).status, 400);
  const { objectType: omitted, ...oldRedo } = redoEllipse;
  assert.equal((await write(oldRedo, text)).data.code, 'visitor_history_unavailable');

  await f.restart();
  const reconnected = await connect();
  assert.equal(reconnected.scope, scope);
  live = reconnected.live;
  assert.deepEqual((await commit(undoEllipse)), { ...deletedEllipse, duplicate: true });
  const restored = await commit(redoEllipse);
  assert.ok(restored.createdRevision > createdEllipse.createdRevision);
  assert.equal(restored.createdRevision, restored.revision);
  assert.deepEqual((await read()).objects.find(item => item.id === newEllipse.object.id), newEllipse.object);
  assert.equal((await write(movement(newEllipse.object, createdEllipse.createdRevision))).data.code, 'object_replaced');
  const ownerScene = await f.call(path, ownerAccess);
  assert.equal(ownerScene.status, 200);
  const lockPath = path + '/object-lock/' + newEllipse.object.id;
  const unlocked = await f.call(lockPath, ownerAccess);
  assert.equal(unlocked.status, 200);
  const held = await f.call(lockPath, { ...ownerAccess, method: 'PUT',
    body: { operationId: randomUUID(), draftScope: ownerScene.data.draftScope, expectedGeneration: unlocked.data.generation,
      expectedToken: unlocked.data.token, mode: 'facilitator' } });
  assert.equal(held.status, 200);
  assert.equal((await read()).contribution.basicShapes.objects.some(item => item.id === newEllipse.object.id), false);
  assert.equal((await write(movement(newEllipse.object, restored.createdRevision))).data.code, 'object_locked');
  assert.equal((await write(redoEllipse)).data.code, 'object_locked');

  const workshop = body => f.call(path + '/private-workshop', { ...ownerAccess, method: 'POST', body });
  const started = await workshop({ action: 'start', anonymous: true, allowOthersToClose: false });
  assert.equal(started.status, 200);
  assert.equal((await read()).contribution.writable, false);
  assert.equal((await write(redoEllipse)).data.code, 'visitor_private_workshop');
  assert.equal((await workshop({ action: 'close', roundId: started.data.round.id })).status, 200);
  assert.equal((await f.call(path + '/visitor-link/' + actor.link.id, { ...ownerAccess, method: 'DELETE' })).status, 200);
  assert.deepEqual(await live.next(notice('ended')), { type: 'ended' });
  assert.equal((await write(redoEllipse)).status, 401);
  await read(shapes, undefined, actor, 401);

  const reader = await guest('read');
  const readerScene = await read(both, undefined, reader);
  assert.equal(Object.hasOwn(readerScene, 'contribution'), false);
  assert.deepEqual(readerScene.objects.find(item => item.id === newEllipse.object.id), { ...newEllipse.object, locked: true });
  assert.equal((await write(redoEllipse, shapes, reader)).status, 403);
});

test('guest shape colors isolate fields, remove absent values and keep v8 receipts scoped', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const owner = await f.account('Membre de recette couleurs des formes');
  const ownerAccess = { cookie: owner.cookie, extraHeaders: { 'X-Canevif-Account': owner.id } };
  const rect = note('shape-color-target', { type: 'rect', stroke: '#294c68a0' });
  const ellipse = note('named-color-ellipse', { type: 'ellipse', fill: 'seagreen' });
  const seeded = await f.call('/api/boards/import', { ...ownerAccess, method: 'POST',
    body: { name: 'Couleurs de formes', objects: [rect, ellipse] } });
  assert.equal(seeded.status, 201);
  const boardId = seeded.data.board.id;
  const path = '/api/boards/' + boardId;
  const issued = await f.call(path + '/visitor-link', { ...ownerAccess, method: 'POST', body: { role: 'contribute', durationHours: 1 } });
  assert.equal(issued.status, 201);
  const { link, token } = issued.data;
  async function connect(cookie) {
    const live = f.visitor(cookie);
    await live.opened;
    live.socket.send(JSON.stringify({ type: 'join', linkId: link.id }));
    return { cookie, live, scope: (await live.next(notice('ready'))).scope };
  }
  async function admit() {
    const redeemed = await f.call('/api/visitors/redeem', { method: 'POST', body: { token } });
    assert.equal(redeemed.status, 200);
    return connect(redeemed.cookie);
  }
  async function member(...capabilities) {
    const peer = connectBoard(f.app.url, boardId, owner.cookie, [['account', owner.id], ...capabilities], headers);
    f.sockets.add(peer.socket);
    await peer.open;
    return { peer, draftScope: (await peer.next(notice('snapshot'))).draftScope };
  }
  let a = await admit();
  const b = await admit();
  const oldMember = await member();
  const newerMember = await member(['noteStyleResets', '1'], ['noteTextStyleResets', '1']);
  const shapes = { 'X-Canevif-Visitor-Basic-Shapes': '1' };
  const colors = { 'X-Canevif-Visitor-Shape-Colors': '1' };
  const both = { ...shapes, ...colors };
  const read = async (capability = both, version) => {
    const response = await f.call(snapshots + (version ? '?version=' + encodeURIComponent(version) : ''), {
      cookie: a.cookie, extraHeaders: { ...pin(link.id), ...capability },
    });
    assert.equal(response.status, 200);
    return response.data;
  };
  const write = (actor, body, capability = both, scope = actor.scope) => f.call('/api/visitors/notes', {
    cookie: actor.cookie, method: 'POST', extraHeaders: { ...pin(link.id, scope), ...capability }, body,
  });
  async function commit(actor, body, capability) {
    const response = await write(actor, body, capability);
    assert.equal(response.status, 200, response.data?.code);
    return response.data;
  }
  const project = (scene, object) => scene.objects.find(candidate => candidate.id === object.id);
  const initial = await read();
  const initialShapes = await read(shapes, initial.version);
  assert.notEqual(initial.version, initialShapes.version);
  assert.deepEqual(initial.contribution.shapeColors.history, { undo: null, redo: null });
  assert.equal(Object.hasOwn(initialShapes.contribution, 'shapeColors'), false);
  assert.equal(Object.hasOwn((await read(colors)).contribution, 'shapeColors'), false);
  assert.equal(Object.hasOwn((await read({ ...shapes, 'X-Canevif-Visitor-Shape-Colors': ['1', '1'] })).contribution, 'shapeColors'), false);
  assert.equal((await read(both, initial.version)).unchanged, true);
  const generation = object => initial.contribution.basicShapes.objects.find(permission => permission.id === object.id).createdRevision;
  const change = (object, shapeColor, before, after) => ({ id: randomUUID(), kind: 'update', objectType: object.type, shapeColor,
    objectId: object.id, expectedCreatedRevision: generation(object), expected: { [shapeColor]: before }, patch: { [shapeColor]: after } });
  const move = (object, x, y) => ({ id: randomUUID(), kind: 'update', objectType: object.type,
    objectId: object.id, expectedCreatedRevision: generation(object), expected: { x: object.x, y: object.y }, patch: { x, y } });
  const action = (kind, command, field = command.shapeColor) => ({ id: randomUUID(), kind,
    objectType: command.objectType, targetOperationId: command.id, ...(field && { shapeColor: field }) });
  const priorMove = move(ellipse, 25, 30);
  await commit(a, priorMove, shapes);
  const fill = change(rect, 'fill', null, '#001122');
  assert.equal((await write(a, fill, colors)).status, 400);
  assert.equal((await write(a, fill, shapes)).status, 400);
  assert.equal((await write(a, fill, both, b.scope)).status, 401);
  assert.equal((await write(a, { ...fill, objectType: 'ellipse' })).status, 404);
  assert.equal((await write(a, { ...fill, expectedCreatedRevision: generation(rect) + 1 })).data.code, 'object_replaced');
  for (const invalid of [{ patch: { fill: '#11223344' } }, { patch: { fill: null } }, { patch: { stroke: '#112233' } },
    { patch: { fill: '#112233', x: 10 } }, { expected: { fill: '', stroke: null } }, { shapeColor: 'color' }]) {
    assert.equal((await write(a, { ...fill, ...invalid })).status, 400);
  }
  assert.equal((await write(a, change(rect, 'fill', '#abcdef', '#001122'))).data.code, 'visitor_note_changed');
  const stroke = change(rect, 'stroke', rect.stroke, '#335577');
  const filled = await commit(a, fill);
  await commit(b, stroke);
  const positioned = move(rect, 40, 50);
  await commit(b, positioned, shapes);
  const namedFill = change(ellipse, 'fill', ellipse.fill, '#00ff88');
  await commit(b, namedFill);
  await commit(b, action('undo', namedFill));
  const newStroke = change(ellipse, 'stroke', null, '#114477');
  await commit(b, newStroke);
  const clearedStroke = await commit(b, action('undo', newStroke));
  for (const { peer } of [oldMember, newerMember]) {
    const snapshot = await peer.next(message => message.type === 'snapshot' && message.revision === clearedStroke.revision);
    const copy = project(snapshot, ellipse);
    assert.equal(Object.hasOwn(copy, 'stroke'), false);
    assert.equal(copy.fill, ellipse.fill);
  }
  for (const { peer } of [oldMember, newerMember]) {
    const frame = await peer.next(message => message.type === 'op' && message.revision === filled.revision);
    assert.deepEqual(frame.op, { id: fill.id, objectId: rect.id, kind: 'update', patch: fill.patch });
  }
  const styled = await read();
  assert.deepEqual(styled.contribution.history, { undo: fill.id, redo: null });
  assert.deepEqual(styled.contribution.basicShapes.history, { undo: 'rect', redo: null });
  assert.deepEqual(styled.contribution.shapeColors.history, { undo: 'fill', redo: null });
  const hidden = await read(shapes, styled.version);
  assert.deepEqual(hidden.contribution.history, { undo: null, redo: null });
  assert.deepEqual(hidden.contribution.basicShapes.history, { undo: null, redo: null });
  assert.deepEqual(project(hidden, rect), { ...rect, ...fill.patch, ...stroke.patch, ...positioned.patch });
  const undo = action('undo', fill);
  assert.equal((await write(a, undo, shapes)).status, 400);
  const { shapeColor, ...oldUndo } = undo;
  assert.equal((await write(a, oldUndo, shapes)).data.code, 'visitor_history_unavailable');
  assert.equal((await write(a, action('undo', priorMove), shapes)).data.code, 'visitor_history_unavailable');
  assert.equal((await write(a, { ...undo, shapeColor: 'stroke' })).data.code, 'visitor_history_unavailable');
  assert.equal((await write(a, { ...fill, patch: { fill: '#112233' } })).data.code, 'visitor_operation_conflict');
  const undone = await commit(a, undo);
  expectAbsent((await read()).objects);
  function expectAbsent(objects) {
    const current = objects.find(item => item.id === rect.id);
    assert.equal(Object.hasOwn(current, 'fill'), false);
    assert.deepEqual(current, { ...rect, ...stroke.patch, ...positioned.patch });
  }
  for (const { peer } of [oldMember, newerMember]) {
    const frame = await peer.next(message => message.type === 'snapshot' && message.revision === undone.revision);
    expectAbsent(frame.objects);
  }
  assert.deepEqual((await read()).contribution.shapeColors.history, { undo: null, redo: 'fill' });
  assert.deepEqual((await read(shapes)).contribution.history, { undo: priorMove.id, redo: null });

  const previousScope = a.scope;
  await f.restart();
  a = await connect(a.cookie);
  assert.equal(a.scope, previousScope);
  assert.equal((await write(a, undo, shapes)).status, 400);
  assert.deepEqual(await commit(a, undo), { ...undone, duplicate: true });
  expectAbsent((await read()).objects);
  const redo = action('redo', fill);
  const redone = await commit(a, redo);
  assert.equal(project(await read(), rect).fill, fill.patch.fill);
  await commit(b, change(rect, 'fill', '#001122', '#112233'));
  const restoredByOther = await commit(b, change(rect, 'fill', '#112233', '#001122'));
  assert.equal((await write(a, action('undo', fill))).data.code, 'visitor_history_conflict');
  assert.deepEqual(await commit(a, redo), { ...redone, duplicate: true });
  const final = await read();
  assert.equal(final.revision, restoredByOther.revision);
  assert.deepEqual(project(final, rect), { ...rect, ...fill.patch, ...stroke.patch, ...positioned.patch });

  const memberAfterRestart = await member();
  async function memberPatch(patch) {
    const op = { id: randomUUID(), kind: 'update', objectId: ellipse.id, patch };
    memberAfterRestart.peer.send({ type: 'op', op, draftScope: memberAfterRestart.draftScope });
    const applied = await memberAfterRestart.peer.next(message => message.op?.id === op.id || message.opId === op.id);
    assert.equal(applied.type, 'op', applied.code);
    return applied.revision;
  }
  const guestStroke = change(ellipse, 'stroke', null, '#557799');
  await commit(a, guestStroke);
  await memberPatch({ stroke: '#665599' });
  const memberRestored = await memberPatch({ stroke: '#557799' });
  assert.equal((await write(a, action('undo', guestStroke))).data.code, 'visitor_history_conflict');
  assert.equal((await read()).revision, memberRestored);
  await memberPatch({ shape: 'diamond' });
  assert.equal((await write(a, guestStroke)).data.code, 'visitor_shape_unavailable');
  assert.equal((await f.call(path + '/visitor-link/' + link.id, { ...ownerAccess, method: 'DELETE' })).status, 200);
  assert.deepEqual(await a.live.next(notice('ended')), { type: 'ended' });
  assert.equal((await write(a, redo)).status, 401);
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

test('visitor history is private, durable and compensates only the visitor’s own current note operation', { timeout: 25_000 }, async t => {
  const f = await fixture(t);
  const owner = await f.account('Membre de recette');
  const created = await f.call('/api/boards', { cookie: owner.cookie, method: 'POST', body: { name: 'Historique des contributions' } });
  assert.equal(created.status, 201);
  const path = `/api/boards/${created.data.board.id}`;
  const issued = await f.call(path + '/visitor-link', { cookie: owner.cookie, method: 'POST', body: { role: 'contribute', durationHours: 1 } });
  assert.equal(issued.status, 201);
  const { link, token } = issued.data;
  async function connectVisitor(cookie) {
    const live = f.visitor(cookie);
    await live.opened;
    live.socket.send(JSON.stringify({ type: 'join', linkId: link.id }));
    return { cookie, live, scope: (await live.next(notice('ready'))).scope };
  }
  async function admit() {
    const redeemed = await f.call('/api/visitors/redeem', { method: 'POST', body: { token } });
    assert.equal(redeemed.status, 200);
    return connectVisitor(redeemed.cookie);
  }
  async function connectMember() {
    const live = connectBoard(f.app.url, created.data.board.id, owner.cookie, [['account', owner.id]], headers);
    f.sockets.add(live.socket);
    await live.open;
    return { live, draftScope: (await live.next(notice('snapshot'))).draftScope };
  }
  let a = await admit();
  const b = await admit();
  let member = await connectMember();
  assert.notEqual(a.scope, b.scope);

  let revision = 0;
  const command = (kind, targetOperationId) => ({ id: randomUUID(), kind, targetOperationId });
  const snapshot = async actor => {
    const response = await f.call(snapshots, { cookie: actor.cookie, extraHeaders: pin(link.id) });
    assert.equal(response.status, 200);
    assert.equal(response.data.revision, revision);
    return response.data;
  };
  const submit = (actor, body, scope = actor.scope) => f.call('/api/visitors/notes', {
    cookie: actor.cookie, method: 'POST', extraHeaders: pin(link.id, scope), body,
  });
  async function accepted(actor, body, objectId, createdRevision) {
    const response = await submit(actor, body);
    assert.equal(response.status, 200, response.data?.code);
    assert.deepEqual(response.data, { operationId: body.id, objectId, createdRevision, revision: ++revision, duplicate: false });
    await member.live.next(message => message.type === 'op' && message.revision === revision);
    return response.data;
  }
  async function duplicate(actor, body, receipt) {
    const response = await submit(actor, body);
    assert.equal(response.status, 200, response.data?.code);
    assert.deepEqual(response.data, { ...receipt, duplicate: true });
    await snapshot(actor);
  }
  async function writeMember(body) {
    const op = { id: randomUUID(), ...body };
    member.live.send({ type: 'op', op, draftScope: member.draftScope });
    const commit = await member.live.next(message => (message.type === 'op' && message.op.id === op.id)
      || (message.type === 'error' && message.opId === op.id));
    assert.equal(commit.type, 'op', commit.message);
    assert.equal(commit.revision, ++revision);
    return revision;
  }
  async function history(query = '') {
    const response = await f.call(path + '/history' + query, { cookie: owner.cookie });
    assert.equal(response.status, 200);
    return response.data.history;
  }
  const stack = async (actor, undo, redo) => assert.deepEqual((await snapshot(actor)).contribution.history, { undo, redo });
  const target = note(randomUUID(), { text: 'Original' });
  const generation = await writeMember({ kind: 'create', object: target });
  const edit = (patch, expected) => ({ id: randomUUID(), kind: 'update', objectId: target.id,
    expectedCreatedRevision: generation, patch, expected });
  const text = edit({ text: 'Contribution A' }, { text: 'Original' });
  const textReceipt = await accepted(a, text, target.id, generation);
  const otherNote = note(randomUUID(), { text: 'Contribution B' });
  const createB = { id: randomUUID(), kind: 'create', object: otherNote };
  const otherReceipt = await accepted(b, createB, otherNote.id, revision + 1);
  const recoverable = note(randomUUID(), { text: 'Note supprimée par le membre' });
  await writeMember({ kind: 'create', object: recoverable });
  const move = edit({ x: 90, y: 40 }, { x: 0, y: 0 });
  const moveReceipt = await accepted(a, move, target.id, generation);
  await stack(a, move.id, null);
  await stack(b, createB.id, null);

  const unchanged = await history();
  assert.deepEqual(unchanged.map(entry => entry.revision), [5, 4, 3, 2, 1]);
  assert.equal(unchanged.at(-1).userId, owner.id);
  assert.equal(unchanged.at(-1).authorName, owner.name);
  function visitorEntry(entries, expectedRevision, action) {
    const entry = entries.find(candidate => candidate.revision === expectedRevision);
    assert.ok(entry);
    assert.equal(entry.authorKind, 'visitor');
    assert.equal(entry.userId, null);
    assert.match(entry.authorName, /^Visiteur \S+$/u);
    assert.equal(entry.visitorHistoryAction, action);
    return entry;
  }
  const nameA = visitorEntry(unchanged, textReceipt.revision).authorName;
  const nameB = visitorEntry(unchanged, otherReceipt.revision).authorName;
  assert.notEqual(nameA, nameB);
  assert.equal(visitorEntry(unchanged, moveReceipt.revision).authorName, nameA);
  assert.ok([401, 403, 404].includes((await f.call(path + '/history', { cookie: a.cookie })).status));
  assert.ok([403, 404, 409].includes((await submit(b, command('undo', move.id))).status));
  assert.ok([404, 409].includes((await submit(a, command('undo', text.id))).status));
  assert.deepEqual(await history(), unchanged);
  await stack(a, move.id, null);
  await stack(b, createB.id, null);

  const undoMove = command('undo', move.id);
  const undoneMove = await accepted(a, undoMove, target.id, generation);
  await duplicate(a, undoMove, undoneMove);
  assert.equal((await submit(a, undoMove, b.scope)).status, 401);
  await stack(a, text.id, move.id);
  assert.deepEqual((await snapshot(a)).objects.find(object => object.id === target.id), { ...target, text: text.patch.text });
  const undoneText = await accepted(a, command('undo', text.id), target.id, generation);
  await stack(a, null, text.id);
  assert.deepEqual((await snapshot(a)).objects.find(object => object.id === target.id), target);

  const scope = a.scope;
  await f.restart();
  a = await connectVisitor(a.cookie);
  member = await connectMember();
  assert.equal(a.scope, scope);
  await stack(a, null, text.id);
  await stack(b, createB.id, null);
  assert.deepEqual((await snapshot(a)).objects.find(object => object.id === target.id), target);
  await duplicate(a, undoMove, undoneMove);
  const redoText = command('redo', text.id);
  const redoneText = await accepted(a, redoText, target.id, generation);
  await stack(a, text.id, move.id);
  await duplicate(a, redoText, redoneText);
  const redoneMove = await accepted(a, command('redo', move.id), target.id, generation);
  await stack(a, move.id, null);
  assert.deepEqual((await snapshot(a)).objects.find(object => object.id === target.id), { ...target, ...text.patch, ...move.patch });

  const aba = edit({ text: 'Texte avant concurrence' }, text.patch);
  await accepted(a, aba, target.id, generation);
  await writeMember({ kind: 'update', objectId: target.id, patch: { text: 'Entre les deux' } });
  await writeMember({ kind: 'update', objectId: target.id, patch: aba.patch });
  const beforeAba = await history();
  assert.equal((await submit(a, command('undo', aba.id))).status, 409);
  assert.deepEqual(await history(), beforeAba);
  assert.equal((await snapshot(a)).objects.find(object => object.id === target.id).text, aba.patch.text);
  await stack(a, move.id, null);
  assert.equal((await submit(a, command('undo', aba.id))).data.code, 'visitor_history_unavailable');
  await accepted(a, command('undo', move.id), target.id, generation);
  assert.deepEqual((await snapshot(a)).objects.find(object => object.id === target.id), { ...target, text: aba.patch.text });
  await accepted(a, command('redo', move.id), target.id, generation);

  const newNote = note(randomUUID(), { text: 'Création à annuler' });
  const createA = { id: randomUUID(), kind: 'create', object: newNote };
  const createdA = await accepted(a, createA, newNote.id, revision + 1);
  const undoCreate = command('undo', createA.id);
  const commentPath = path + '/comments';
  const commentResponse = await f.call(commentPath, { cookie: owner.cookie, method: 'POST',
    body: { objectId: newNote.id, text: 'Observation du membre' } });
  assert.equal(commentResponse.status, 201);
  const comment = commentResponse.data.comment;
  let blockedUndo = await submit(a, undoCreate);
  assert.equal(blockedUndo.status, 409);
  assert.equal(blockedUndo.data.code, 'visitor_history_conflict');
  assert.deepEqual((await snapshot(a)).objects.find(object => object.id === newNote.id), newNote);
  assert.equal((await f.call(`${commentPath}/${comment.id}?expectedVersion=0`, { cookie: owner.cookie, method: 'DELETE' })).status, 200);

  const connector = { id: randomUUID(), type: 'connector', x: 0, y: 0, w: 0, h: 0, fromId: newNote.id, toId: target.id };
  await writeMember({ kind: 'create', object: connector });
  blockedUndo = await submit(a, undoCreate);
  assert.equal(blockedUndo.status, 409);
  assert.equal(blockedUndo.data.code, 'visitor_history_conflict');
  assert.deepEqual((await snapshot(a)).objects.find(object => object.id === newNote.id), newNote);
  await writeMember({ kind: 'delete', objectId: connector.id });

  const undoneCreate = await accepted(a, undoCreate, newNote.id, createdA.createdRevision);
  await duplicate(a, undoCreate, undoneCreate);
  assert.equal((await snapshot(a)).objects.some(object => object.id === newNote.id), false);
  const deletions = await history('?kind=deleted');
  assert.deepEqual(deletions.map(entry => entry.revision), [undoneCreate.revision - 1]);
  const recoveryDb = new DatabaseSync(f.dbPath, { readOnly: true });
  try {
    assert.equal(recoveryDb.prepare('SELECT 1 FROM board_object_preimages WHERE board_id = ? AND object_id = ?')
      .get(created.data.board.id, newNote.id), undefined);
  } finally { recoveryDb.close(); }
  const redoCreate = command('redo', createA.id);
  const redoneCreate = await accepted(a, redoCreate, newNote.id, revision + 1);
  assert.ok(redoneCreate.createdRevision > createdA.createdRevision);
  await duplicate(a, redoCreate, redoneCreate);
  assert.deepEqual((await snapshot(a)).objects.find(object => object.id === newNote.id), newNote);
  assert.equal((await submit(a, { id: randomUUID(), kind: 'update', objectId: newNote.id,
    expectedCreatedRevision: createdA.createdRevision, expected: { text: newNote.text }, patch: { text: 'Ancienne incarnation' } })).status, 409);

  const deletedByMember = await writeMember({ kind: 'delete', objectId: recoverable.id });
  assert.deepEqual((await history('?kind=deleted')).map(entry => entry.revision), [deletedByMember, undoneCreate.revision - 1]);
  const finalHistory = await history();
  for (const result of [undoneMove, undoneText, undoneCreate]) {
    assert.equal(visitorEntry(finalHistory, result.revision, 'undo').authorName, nameA);
  }
  for (const result of [redoneText, redoneMove, redoneCreate]) {
    assert.equal(visitorEntry(finalHistory, result.revision, 'redo').authorName, nameA);
  }
  assert.equal(visitorEntry(finalHistory, otherReceipt.revision).authorName, nameB);
  assert.deepEqual(finalHistory.map(entry => entry.revision), Array.from({ length: revision }, (_, index) => revision - index));

  assert.equal((await f.call(path + '/visitor-link/' + link.id, { cookie: owner.cookie, method: 'DELETE' })).status, 200);
  await a.live.next(notice('ended'));
  await a.live.closed;
  assert.equal((await submit(a, redoCreate)).status, 401);
  assert.equal((await submit(a, command('undo', createA.id))).status, 401);
  assert.equal((await f.call(snapshots, { cookie: a.cookie, extraHeaders: pin(link.id) })).status, 401);
  assert.deepEqual(await history(), finalHistory);
});

test('a contributing visitor follows the tools kept for the participants', { timeout: 15_000 }, async t => {
  const f = await guestConnectorFixture(t);
  const guest = await f.issue('contribute');
  const { ready } = await f.connect(guest);
  const { draftScope } = await f.member();
  let expectedVersion = 0;
  async function hide(hidden) {
    const changed = await f.memberCall('/workshop/tools?participantTools=1', { method: 'PATCH', body: { expectedVersion, draftScope, active: true, hidden } });
    assert.equal(changed.status, 200, changed.data?.code);
    expectedVersion = changed.data.workshopTools.version;
  }
  const view = async () => (await f.get(guest)).data;
  const attempts = {
    sticky: { body: () => ({ id: randomUUID(), kind: 'create', object: note(randomUUID()) }), headers: {} },
    text: { body: () => ({ id: randomUUID(), kind: 'create', object: { id: randomUUID(), type: 'text', text: 'Titre', x: 10, y: 20, w: 200, h: 60 } }), headers: freeTextHeader },
    shapes: { body: () => ({ id: randomUUID(), kind: 'create', object: { id: randomUUID(), type: 'rect', x: 40, y: 260, w: 140, h: 90, stroke: '#243e52', fill: '#ffffffff' } }), headers: { 'X-Canevif-Visitor-Basic-Shapes': '1' } },
  };
  for (const tool of Object.keys(attempts)) {
    await hide([tool]);
    assert.deepEqual((await view()).contribution.hiddenTools, [tool], 'la page du visiteur sait quoi masquer');
    const before = (await view()).revision;
    for (const [name, { body, headers }] of Object.entries(attempts)) {
      const reply = await f.post(guest, ready.scope, body(), headers);
      if (name === tool) assert.equal(reply.data.code, 'workshop_tool_restricted', name);
      else assert.equal(reply.status, 200, `${name} : ${reply.data?.code}`);
    }
    assert.equal((await view()).revision, before + 2, 'seules les créations permises sont écrites');
  }
  // Relier deux objets se fait avec l’outil Formes.
  await hide(['shapes']);
  const seen = await view();
  const link = f.command(f.anchor(seen, f.from), f.anchor(seen, f.to));
  assert.equal((await f.post(guest, ready.scope, link)).data.code, 'workshop_tool_restricted');
  await hide([]);
  assert.equal((await view()).contribution.hiddenTools, undefined);
  assert.equal((await f.post(guest, ready.scope, link)).status, 200, 'le même geste passe dès que l’outil revient');
});

test('a guest is told that a grid note stays in place, and keeps contributing', { timeout: 15_000 }, async t => {
  const f = await guestConnectorFixture(t);
  const ownerScene = (await f.memberCall()).data;
  const target = ownerScene.objects.find(object => object.id === f.from.id);
  const { x, y, w, h } = target;
  const organized = await f.memberCall('/grid-areas', { method: 'POST', body: { id: randomUUID(), draftScope: ownerScene.draftScope,
    observedRevision: ownerScene.revision, areas: [{ id: 'grille-visiteur', expected: null, next: { x: 900, y: 0, w: 300, text: 'Idées', noteIds: [target.id] } }],
    notes: [{ id: target.id, expected: { x, y, w, h, parentId: null } }] } });
  assert.equal(organized.status, 200, JSON.stringify(organized.data));
  const guest = await f.issue('contribute');
  const active = await f.connect(guest);
  const capabilities = { ...removalCapability, 'X-Canevif-Visitor-Note-Resize': '1' };
  const snapshot = async () => (await f.get(guest, capabilities)).data;
  const before = await snapshot();
  const { createdRevision, removable } = before.contribution.notes.find(item => item.id === target.id);
  assert.equal(removable, undefined, 'la commande n’est pas proposée');
  const removal = await f.post(guest, active.ready.scope, { id: randomUUID(), kind: 'delete', objectId: target.id, observedRevision: before.revision,
    expectedCreatedRevision: createdRevision }, capabilities);
  assert.equal(removal.status, 409);
  assert.equal(removal.data.code, 'visitor_note_removal_unavailable');
  const { x: left, y: top } = before.objects.find(item => item.id === target.id);
  const moved = await f.post(guest, active.ready.scope, { id: randomUUID(), kind: 'update', objectId: target.id,
    expectedCreatedRevision: createdRevision, expected: { x: left, y: top }, patch: { x: 0, y: 0 } }, capabilities);
  assert.equal(moved.status, 409, JSON.stringify(moved.data));
  assert.equal(moved.data.code, 'grid_area_managed');
  const free = before.contribution.notes.find(item => item.removable);
  assert.ok(free, 'un post-it libre reste supprimable');
  const accepted = await f.post(guest, active.ready.scope, { id: randomUUID(), kind: 'delete', objectId: free.id, observedRevision: before.revision,
    expectedCreatedRevision: free.createdRevision }, capabilities);
  assert.equal(accepted.status, 200, JSON.stringify(accepted.data));
});

test('a shape at the end of a guest connector keeps a type the guest can link', { timeout: 20_000 }, async t => {
  const shape = { id: randomUUID(), type: 'rect', shape: 'rectangle', text: 'Étape', x: 600, y: 600, w: 160, h: 90 };
  const f = await guestConnectorFixture(t, { objects: [shape] });
  const guest = await f.issue('contribute');
  const { ready } = await f.connect(guest);
  const { data } = await f.get(guest);
  const made = await f.post(guest, ready.scope, f.command(f.anchor(data, shape), f.anchor(data, f.to)));
  assert.equal(made.status, 200, made.data?.code);
  const convert = async target => {
    const { objects, draftScope, revision } = (await f.memberCall()).data;
    return f.memberCall(`/object-conversion/${shape.id}`, { method: 'POST', body: { requestId: randomUUID(), draftScope, observedRevision: revision,
      currentObject: objects.find(({ id }) => id === shape.id), currentFormat: null, target, look: null } });
  };
  const refused = await convert('text');
  assert.deepEqual([refused.status, refused.data.code], [409, 'object_conversion_shape_dependencies']);
  const note = await convert('sticky');
  assert.equal(note.status, 201, JSON.stringify(note.data));
});
