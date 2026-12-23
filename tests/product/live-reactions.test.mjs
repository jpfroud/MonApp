import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { WebSocket } from 'ws';
import { firstReactions, liveReactionInput, liveReactionLimits, paceReaction } from '../../server/live-reactions.mjs';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

registerHooks({ resolve: (specifier, context, next) => {
  try { return next(specifier, context); } catch (error) {
    if (!specifier.startsWith('.')) throw error;
    return next(`${specifier}.ts`, context);
  }
} });
const { admitReactions } = await import('../../src/reaction-flight.ts');
const { createReactionSender } = await import('../../src/live-reactions.ts');

test('a live reaction carries a bounded number of clicks and confetti fall one rain at a time', () => {
  assert.deepEqual(liveReactionInput({ kind: 'applaud' }), { kind: 'applaud' });
  assert.deepEqual(liveReactionInput({ kind: 'sad', count: 8 }), { kind: 'sad', count: 8 });
  for (const input of [{ kind: 'inconnu' }, { kind: 'love', count: 0 }, { kind: 'love', count: 9 }, { kind: 'love', count: 1.5 }, { kind: 'love', count: '3' }, { kind: 'confetti', count: 2 }]) {
    assert.throws(() => liveReactionInput(input));
  }
  const first = paceReaction(undefined, 'confetti', 1_000);
  assert.equal(paceReaction(first, 'love', 1_000 + liveReactionLimits.interval - 1), null);
  const second = paceReaction(first, 'love', 1_000 + liveReactionLimits.interval);
  assert.equal(paceReaction(second, 'confetti', 1_000 + liveReactionLimits.confetti - 1), null, 'another emoji does not shorten the wait');
  assert.ok(paceReaction(second, 'confetti', 1_000 + liveReactionLimits.confetti));
});

test('an older page receives only what it can draw', () => {
  const reactions = [{ id: 'a', kind: 'love', count: 4 }, { id: 'b', kind: 'sad' }, { id: 'c', kind: 'confetti' }];
  assert.deepEqual(firstReactions(reactions), [{ id: 'a', kind: 'love' }, { id: 'c', kind: 'celebrate' }]);
});

test('an emoji in flight finishes its rise when fifty people click fast, each of them shown', () => {
  const admitted = new Map();
  const wave = round => Array.from({ length: 50 }, (_, index) => ({ id: `${round}-${index}`, userId: `u${index}`, name: `P${index}`, kind: 'applaud', count: 2 }));
  const first = structuredClone([...admitReactions(wave(1), admitted)]);
  assert.ok(first.every(([, { shown, named }]) => shown > 0 && named));
  const second = [...admitReactions([...wave(1), ...wave(2)], admitted)];
  assert.deepEqual(second.slice(0, 50), first);
  assert.ok(second.slice(50).every(([, { named }]) => !named));
  assert.ok(second.reduce((sum, [, { shown }]) => sum + shown, 0) <= 121);
  assert.equal(admitReactions(wave(2), admitted).size, 50);
});

test('fast clicks leave together at the pace of the server, none lost', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let now = 10_000;
  t.mock.method(performance, 'now', () => now);
  const pass = delay => { now += delay; t.mock.timers.tick(delay); };
  const sent = [];
  const sender = createReactionSender(message => sent.push(message), true);
  for (let click = 0; click < 5; click += 1) assert.equal(sender.press('applaud'), true);
  sender.press('love');
  assert.deepEqual(sent, [{ kind: 'applaud' }], 'the first click leaves at once');
  pass(250);
  pass(250);
  assert.deepEqual(sent.slice(1), [{ kind: 'applaud', count: 4 }, { kind: 'love' }]);
  pass(1_000);
  assert.equal(sent.length, 3);

  const older = [];
  const plain = createReactionSender(message => older.push(message), false);
  assert.equal(plain.press('love'), true);
  assert.equal(plain.press('love'), false);
  pass(800);
  assert.equal(plain.press('confetti'), true);
  assert.deepEqual(older, [{ kind: 'love' }, { kind: 'celebrate' }]);
});

test('fifty people who react fast reach everyone in grouped messages, and a reader is refused', { timeout: 60_000 }, async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  const db = new DatabaseSync(database.path);
  const sockets = [];
  t.after(async () => { sockets.forEach(socket => socket.terminate()); db.close(); await app.close(); await database.close(); });
  const owner = await account(app.url, 'Nour');
  const { data } = await request(app.url, '/api/boards', { cookie: owner.cookie, method: 'POST', body: { name: 'Salle pleine' } });
  const boardId = data.board.id;
  const enter = async (cookie, query = '?reactionBursts=1') => {
    const socket = new WebSocket(`${app.url.replace('http', 'ws')}/api/boards/${boardId}/live${query}`, { headers: { Cookie: cookie, Origin: app.url } });
    sockets.push(socket);
    const received = [];
    socket.on('message', message => received.push(JSON.parse(String(message))));
    await once(socket, 'message');
    return { socket, received };
  };
  const person = (index, role) => {
    const id = randomUUID();
    const token = randomBytes(32).toString('base64url');
    db.prepare('INSERT INTO users (id, name, email, password_hash) SELECT ?, ?, ?, password_hash FROM users WHERE id = ?').run(id, `Personne ${index}`, `personne-${index}@reactions.example.test`, owner.id);
    db.prepare('INSERT INTO board_members (board_id, user_id, role) VALUES (?, ?, ?)').run(boardId, id, role);
    db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(createHash('sha256').update(token).digest('hex'), id, Date.now() + 3_600_000);
    return `${owner.cookie.split('=')[0]}=${token}`;
  };
  const watcher = await enter(owner.cookie);
  const crowd = await Promise.all(Array.from({ length: 50 }, (_, index) => enter(person(index, 'editor'))));
  const reader = await enter(person('lectrice', 'viewer'));
  const rounds = 4;
  for (let round = 0; round < rounds; round += 1) {
    for (const { socket } of crowd) socket.send(JSON.stringify({ type: 'reaction', kind: 'applaud', count: 5 }));
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  const messages = () => watcher.received.filter(({ type }) => type === 'reactions');
  const total = () => messages().flatMap(({ reactions }) => reactions).reduce((sum, { count = 1 }) => sum + count, 0);
  while (total() < 50 * rounds * 5) await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(total(), 50 * rounds * 5);
  assert.ok(messages().length <= rounds * 5, `${messages().length} messages`);
  reader.socket.send(JSON.stringify({ type: 'reaction', kind: 'applaud' }));
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.equal(total(), 50 * rounds * 5, 'reading a board does not allow reacting');
});
