import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { roomChatTextLimit } from '../../server/room-chat.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const boardPath = id => `/api/boards/${id}`;
const roomPath = id => `${boardPath(id)}/room-chat`;
const message = (text, id = randomUUID()) => ({ id, text });

async function fixture(t, names = []) {
  const database = await temporaryDatabase();
  let app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, ...members] = await Promise.all(['Andrée', ...names].map(name => account(app.url, name)));
  const call = (user, path, method = 'GET', body) => request(app.url, path, { cookie: user?.cookie, method, body });
  const room = async (id, user = owner, { query = '', body, expectedAccount = user?.id } = {}) => {
    const headers = new Headers();
    if (user) headers.set('Cookie', user.cookie);
    if (expectedAccount != null) headers.set('X-Canevif-Account', expectedAccount);
    if (body !== undefined) headers.set('Content-Type', 'application/json');
    const response = await fetch(`${app.url}${roomPath(id)}${query}`, {
      method: body === undefined ? 'GET' : 'POST', headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, data: await response.json(), cacheControl: response.headers.get('cache-control') };
  };
  const create = async () => (await call(owner, '/api/boards', 'POST', { name: 'Tableau libre' })).data.board;
  const grant = (id, member, role) => call(owner, `${boardPath(id)}/share`, 'POST', { email: member.email, role });
  const open = async (id, user = owner) => {
    const socket = connectBoard(app.url, id, user.cookie);
    await socket.open;
    await socket.next(event => event.type === 'snapshot');
    return socket;
  };
  return { database, owner, members, call, room, create, grant, open,
    async restart() { await app.close(); app = await startServer(database.path); },
  };
}

test('room chat applies effective roles and account binding, keeps workshop drafts private and hints only its board', async t => {
  const f = await fixture(t, ['Marin', 'Nour', 'Aliénor']);
  const [reader, commenter, outsider] = f.members;
  const { id } = await f.create();
  const otherBoard = await f.create();
  const path = boardPath(id);
  assert.equal((await f.grant(id, reader, 'viewer')).status, 200);
  assert.equal((await f.grant(id, commenter, 'commenter')).status, 200);
  assert.equal((await f.room(id, null)).status, 401);
  assert.equal((await f.room(id, outsider)).status, 404);
  assert.equal((await f.room(id, outsider, { body: message('Extérieur') })).status, 404);
  assert.equal((await f.room(id, reader)).data.canWrite, false);
  assert.equal((await f.room(id, reader, { body: message('Lecture seule') })).status, 403);
  assert.equal((await f.room(id, commenter)).data.canWrite, true);

  const oldTab = message('Saisie sous le compte précédent');
  for (const expectedAccount of [reader.id, null, `${commenter.id}, ${commenter.id}`]) {
    for (const body of [undefined, oldTab]) {
      const denied = await f.room(id, commenter, { expectedAccount, body });
      assert.equal(denied.status, 403);
      assert.equal(denied.data.code, 'room_chat_account_changed');
    }
  }
  assert.deepEqual((await f.room(id)).data.messages, []);

  const observer = await f.open(id, reader);
  const other = await f.open(otherBoard.id);
  const events = [];
  const unrelated = [];
  observer.socket.on('message', raw => events.push(JSON.parse(raw)));
  other.socket.on('message', raw => unrelated.push(JSON.parse(raw)));
  const workshop = `${path}/private-workshop`;
  const { round } = (await f.call(f.owner, workshop, 'POST', { action: 'start', anonymous: true, allowOthersToClose: false })).data;
  const secret = 'Avant-première secrète anonyme';
  assert.equal((await f.call(f.owner, workshop, 'POST', {
    action: 'save-note', roundId: round.id, noteId: randomUUID(), text: secret, x: 2, y: 3,
  })).status, 200);
  const before = (await f.call(f.owner, path)).data;
  const post = message('  <atelier>\r\nTexte partagé  ');
  const first = await f.room(id, commenter, { body: post });
  assert.equal(first.status, 201);
  assert.equal(first.cacheControl, 'no-store');
  assert.equal(first.data.message.text, '<atelier>\nTexte partagé');
  assert.deepEqual({ ...first.data.message, createdAt: null }, {
    id: post.id, cursor: 1, text: '<atelier>\nTexte partagé', authorName: commenter.name, userId: commenter.id, createdAt: null,
  });
  const sameIdOtherActor = await f.room(id, f.owner, { body: message('Autre auteur, même clé', post.id) });
  assert.equal(sameIdOtherActor.status, 201);
  assert.equal(sameIdOtherActor.data.message.cursor, 2);
  assert.deepEqual(await observer.next(event => event.type === 'room-chat-changed'), { type: 'room-chat-changed' });
  const replay = await f.room(id, commenter, { body: { id: post.id.toUpperCase(), text: '<atelier>\nTexte partagé' } });
  assert.equal(replay.status, 200);
  assert.deepEqual(replay.data, first.data);
  assert.equal((await f.room(id, commenter, { body: message('Changement de texte', post.id) })).data.code, 'room_chat_id_conflict');
  const page = await f.room(id, reader);
  assert.deepEqual(page.data.messages.map(entry => entry.cursor), [1, 2]);
  assert.equal(page.data.oldestCursor, 1);
  assert.equal(JSON.stringify(page.data).includes(secret), false);
  assert.deepEqual((await f.call(f.owner, path)).data, before);
  assert.deepEqual((await f.call(f.owner, `${path}/history`)).data.history, []);
  assert.deepEqual((await f.call(reader, '/api/search', 'POST', { query: 'partagé' })).data.results, []);
  await delay(120);
  assert.equal(events.some(event => JSON.stringify(event).includes('Texte partagé') || JSON.stringify(event).includes(secret)), false);
  assert.equal(unrelated.some(event => event.type === 'room-chat-changed'), false);

  const revoked = once(observer.socket, 'close');
  assert.equal((await f.call(f.owner, `${path}/share?email=${encodeURIComponent(reader.email)}`, 'DELETE')).status, 200);
  assert.equal((await revoked)[0], 1008);
  assert.equal((await f.room(id, reader)).status, 404);
  assert.equal((await f.grant(id, commenter, 'viewer')).status, 200);
  assert.equal((await f.room(id, commenter)).data.canWrite, false);
  assert.equal((await f.room(id, commenter, { body: post })).status, 403);
});

test('room chat pages advance deterministically and retirement keeps bounded message bodies and receipts', async t => {
  const f = await fixture(t);
  const { id } = await f.create();
  assert.equal((await f.room(id, f.owner, { body: message('Premier contact') })).status, 201);
  const retired = message('Message évincé peu après');
  const sql = new DatabaseSync(f.database.path);
  try {
    sql.exec('BEGIN IMMEDIATE');
    const add = sql.prepare(`INSERT INTO board_room_chat_messages
      (board_id,cursor,id,user_id,author_name,text,sent_at) VALUES (?,?,?,?,?,?,?)`);
    const then = Date.now() - 60_000;
    for (let cursor = 2; cursor <= 4100; cursor++) {
      const visible = cursor > 3600;
      add.run(id, cursor, cursor === 3601 ? retired.id : randomUUID(), f.owner.id,
        visible ? f.owner.name : null, visible ? 'Un message en mémoire' : null, then);
    }
    sql.prepare('UPDATE board_room_chat_positions SET cursor = 4100 WHERE board_id = ?').run(id);
    sql.exec('COMMIT');
    const latest = await f.room(id, f.owner, { body: message('Message récent') });
    assert.equal(latest.data.message.cursor, 4101);
    const count = sql.prepare('SELECT COUNT(*) AS receipts, COUNT(text) AS texts FROM board_room_chat_messages WHERE board_id = ?').get(id);
    assert.deepEqual({ ...count }, { receipts: 4096, texts: 500 });
  } finally {
    sql.close();
  }
  const page = async query => (await f.room(id, f.owner, { query })).data;
  const latest = await page('?limit=2');
  assert.deepEqual(latest.messages.map(entry => entry.cursor), [4100, 4101]);
  assert.equal(latest.oldestCursor, 3602);
  assert.equal(latest.nextBefore, 4100);
  assert.equal(latest.nextAfter, null);
  assert.equal(latest.latestCursor, 4101);
  assert.equal((await page('')).messages.length, 30);
  assert.deepEqual((await page('?before=4100&limit=2')).messages.map(entry => entry.cursor), [4098, 4099]);
  const oldest = await page('?before=3603&limit=2');
  assert.deepEqual(oldest.messages.map(entry => entry.cursor), [3602]);
  assert.equal(oldest.nextBefore, null);
  assert.deepEqual((await page('?before=3602')).messages, []);
  const tail = await page('?after=3601&limit=2');
  assert.deepEqual(tail.messages.map(entry => entry.cursor), [3602, 3603]);
  assert.equal(tail.nextAfter, 3603);
  assert.equal(tail.nextBefore, null);
  assert.equal((await page('?after=4100')).nextAfter, null);
  assert.deepEqual((await page('?after=4101')).messages, []);
  for (const query of ['?after=3600', '?after=4102']) {
    assert.equal((await f.room(id, f.owner, { query })).data.code, 'room_chat_cursor_expired');
  }
  for (const query of ['?before=0', '?limit=101', '?limit=1&limit=2', '?before=2&after=1', '?after=9007199254740992', '?after=NaN']) {
    assert.equal((await f.room(id, f.owner, { query })).status, 400);
  }
  const expired = await f.room(id, f.owner, { body: retired });
  assert.equal(expired.status, 410);
  assert.equal(expired.data.code, 'room_chat_message_expired');
});

test('message retries survive a restart without consuming the durable account flood budget', async t => {
  const f = await fixture(t, ['Meryem']);
  const { id } = await f.create();
  const other = await f.create();
  const [otherAuthor] = f.members;
  assert.equal((await f.grant(id, otherAuthor, 'editor')).status, 200);
  for (const invalid of ['   ', '\u0000', '\ud800', 'a'.repeat(roomChatTextLimit + 1)]) {
    assert.equal((await f.room(id, f.owner, { body: message(invalid) })).status, 400);
  }
  assert.equal((await f.room(id, f.owner, { body: message('a'.repeat(8192)) })).status, 413);
  const first = message('é'.repeat(roomChatTextLimit));
  const admitted = await Promise.all([first, ...Array.from({ length: 11 }, (_, n) => message(`Message ${n + 1}`))]
    .map(body => f.room(id, f.owner, { body })));
  assert.equal(admitted.filter(result => result.status === 201).length, 12);
  assert.deepEqual(admitted.map(result => result.data.message.cursor).sort((a, b) => a - b), Array.from({ length: 12 }, (_, n) => n + 1));
  assert.equal((await f.room(id, f.owner, { body: message('Bloqué') })).status, 429);
  const deniedAcrossBoards = await f.room(other.id, f.owner, { body: message('Également bloqué') });
  assert.equal(deniedAcrossBoards.data.code, 'rate_limited');
  await f.restart();
  const replay = await f.room(id, f.owner, { body: first });
  assert.equal(replay.status, 200);
  assert.deepEqual(replay.data, admitted[0].data);
  assert.equal((await f.room(id, f.owner, { body: message('Toujours bloqué') })).status, 429);
  assert.equal((await f.room(id, otherAuthor, { body: message('Autre compte autorisé') })).data.message.cursor, 13);
});

test('archiving removes conversation bodies, while copies start with no conversation and old retries cannot republish', async t => {
  const f = await fixture(t);
  const { id } = await f.create();
  const path = boardPath(id);
  const archivedMessage = message('Le contenu de la conversation disparaît');
  const original = await f.room(id, f.owner, { body: archivedMessage });
  assert.equal(original.data.message.cursor, 1);
  const copy = (await f.call(f.owner, `${path}/duplicate`, 'POST')).data.board;
  assert.deepEqual((await f.room(copy.id)).data, {
    messages: [], nextBefore: null, nextAfter: null, oldestCursor: null, latestCursor: 0, canWrite: true,
  });
  assert.equal((await f.room(copy.id, f.owner, { body: archivedMessage })).status, 201);

  assert.equal((await f.call(f.owner, path, 'DELETE')).status, 200);
  assert.equal((await f.room(id)).status, 404);
  assert.equal((await f.call(f.owner, `${path}/restore`, 'POST')).status, 200);
  assert.deepEqual((await f.room(id)).data, {
    messages: [], nextBefore: null, nextAfter: null, oldestCursor: null, latestCursor: 1, canWrite: true,
  });
  assert.equal((await f.room(id, f.owner, { body: archivedMessage })).status, 410);
  assert.equal((await f.room(id, f.owner, { query: '?after=0' })).data.code, 'room_chat_cursor_expired');
  assert.deepEqual((await f.room(id, f.owner, { query: '?after=1' })).data.messages, []);
  assert.equal((await f.room(id, f.owner, { body: message('Un message après la restauration') })).data.message.cursor, 2);
  const sql = new DatabaseSync(f.database.path);
  try {
    const tombstone = sql.prepare('SELECT text, author_name FROM board_room_chat_messages WHERE board_id = ? AND cursor = 1').get(id);
    assert.deepEqual({ ...tombstone }, { text: null, author_name: null });
  } finally {
    sql.close();
  }
});
