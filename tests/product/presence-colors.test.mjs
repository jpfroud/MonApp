import assert from 'node:assert/strict';
import test from 'node:test';
import { freePresenceColor, presenceColor } from '../../server/presence-colors.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

test('people arriving with the same own colour each get another one until twelve are taken', () => {
  const taken = new Set();
  for (let index = 0; index < 12; index++) {
    const color = freePresenceColor('0000', taken);
    assert.match(color, /^#[0-9a-f]{6}$/u);
    assert.equal(taken.has(color), false);
    taken.add(color);
  }
  assert.equal(freePresenceColor('0000', taken), presenceColor('0000'));
  assert.equal(freePresenceColor('0000', new Set()), presenceColor('0000'));
});

test('six people on a board all wear different colours, and a second tab keeps its own', { timeout: 20_000 }, async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  const live = [];
  t.after(async () => { try { await Promise.all(live.map(connection => connection.close())); await app.close(); } finally { await database.close(); } });
  const people = await Promise.all(['Nour', 'Lou', 'Camille', 'Ana', 'Malo', 'Lina'].map(name => account(app.url, name)));
  const { data: { board } } = await request(app.url, '/api/boards', { cookie: people[0].cookie, method: 'POST', body: { name: 'Couleurs' } });
  for (const { cookie } of people.slice(1)) {
    const { data: { token } } = await request(app.url, `/api/boards/${board.id}/invite`, { cookie: people[0].cookie, method: 'POST', body: { role: 'editor' } });
    assert.equal((await request(app.url, '/api/invites/redeem', { cookie, method: 'POST', body: { token } })).status, 200);
  }
  for (const { cookie } of [...people, people[2]]) { const connection = connectBoard(app.url, board.id, cookie); live.push(connection); await connection.open; }
  const { peers } = await live[0].next(({ type, peers = [] }) => type === 'presence' && peers.length === 6);
  assert.equal(new Set(peers.map(({ color }) => color)).size, 6);
});
