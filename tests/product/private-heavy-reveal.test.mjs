import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { heldPrefix } from '../../server/private-held-content.mjs';
import { identifier } from '../../server/validation.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const picture = letter => ({ type: 'image', w: 300, h: 200, url: `data:image/png;base64,${letter.repeat(500_000)}` });

async function fixture(t, anonymous) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, author, other] = await Promise.all(['Nour', 'Zélie', 'Camille'].map(name => account(app.url, name)));
  const send = (user, path, method = 'GET', body) => request(app.url, path, { cookie: user.cookie, method, body, headers: { 'X-MonApp-Account': user.id } });
  const { board } = (await send(owner, '/api/boards', 'POST', { name: 'Atelier' })).data;
  const path = `/api/boards/${board.id}`;
  for (const user of [author, other]) assert.equal((await send(owner, `${path}/share`, 'POST', { email: user.email, role: 'editor' })).status, 200);
  const round = (user, body) => send(user, `${path}/private-workshop`, body ? 'POST' : 'GET', body);
  const roundId = (await round(owner, { action: 'start', anonymous, allowOthersToClose: false })).data.round.id;
  // Écrites du bas vers le haut, par deux personnes : l’ordre de publication ne doit rien en redire.
  for (let n = 7; n >= 0; n--) {
    const { status, data } = await round(n % 2 ? author : other, { action: 'save-note', roundId, noteId: `n${n}`, text: '', x: 0, y: n * 400, object: picture('ABCDEFGH'[n]) });
    assert.equal(status, 200, JSON.stringify(data));
  }
  const live = connectBoard(app.url, board.id, other.cookie);
  t.after(() => live.close());
  const frames = [];
  live.socket.on('message', raw => frames.push(JSON.parse(raw)));
  await live.open;
  await live.next(({ type }) => type === 'snapshot');
  const sql = work => { const db = new DatabaseSync(database.path, { timeout: 5000 }); try { return work(db); } finally { db.close(); } };
  /** La révélation s’arrête à l’image placée à 1 600 : les parts d’avant sont parues, la manche reste ouverte. */
  const breakdown = () => sql(db => db.exec(`CREATE TRIGGER panne BEFORE INSERT ON board_operations WHEN json_extract(NEW.payload, '$.object.y') = 1600 BEGIN SELECT RAISE(ABORT, 'panne'); END`));
  return { sql, breakdown, repair: () => sql(db => db.exec('DROP TRIGGER panne')), owner, author, other, board, path, send, round, roundId, live, frames, database };
}
const shown = frames => frames.filter(({ type }) => type === 'ops').map(({ operations }) => operations);

test('a heavy round is revealed in several parts, in the order of the places, and closes at the end', { timeout: 30_000 }, async t => {
  const f = await fixture(t, true);
  assert.equal((await f.round(f.author, { action: 'close', roundId: f.roundId })).status, 403, 'une part ne contourne pas le droit de terminer');
  assert.equal((await f.round(f.owner, { action: 'close', roundId: 'autre' })).status, 409);
  assert.equal(shown(f.frames).length, 0);

  const { status, data } = await f.round(f.owner, { action: 'close', roundId: f.roundId });
  assert.equal(status, 200);
  assert.equal(data.round, null);
  await f.live.next(({ type, active }) => type === 'private-workshop-changed' && !active);
  const parts = shown(f.frames);
  assert.ok(parts.length >= 4, `${parts.length} parts`);
  assert.ok(parts.every(part => JSON.stringify(part).length < 1_300_000));
  const operations = parts.flat();
  assert.deepEqual(operations.map(({ op }) => op.object.y), [0, 400, 800, 1200, 1600, 2000, 2400, 2800]);
  assert.deepEqual(operations.map(({ op }) => op.object.url.at(-1)).join(''), 'ABCDEFGH');
  operations.forEach(({ revision, userId }, index) => {
    assert.equal(revision, operations[0].revision + index);
    assert.equal(userId, 'private-workshop');
  });
  assert.ok(f.frames.findLastIndex(({ type }) => type === 'ops') < f.frames.findIndex(({ type, active }) => type === 'private-workshop-changed' && !active));
});

test('a heavy reveal that stops midway keeps the rest private, and goes on when asked again', { timeout: 30_000 }, async t => {
  const f = await fixture(t, false);
  f.breakdown();
  assert.equal((await f.round(f.owner, { action: 'close', roundId: f.roundId })).status, 500);
  await f.live.next(({ type, active }) => type === 'private-workshop-changed' && active);
  const first = shown(f.frames).flat().map(({ op }) => op.object.y);
  assert.ok(first.length > 0 && first.length < 8 && !first.includes(1600));
  const mine = (await f.round(f.other)).data;
  assert.ok(mine.round, 'la manche reste ouverte');

  f.repair();
  assert.equal((await f.round(f.owner, { action: 'close', roundId: f.roundId })).status, 200);
  await f.live.next(({ type, active }) => type === 'private-workshop-changed' && !active);
  const all = shown(f.frames).flat();
  assert.deepEqual(all.map(({ op }) => op.object.y).sort((a, b) => a - b), [0, 400, 800, 1200, 1600, 2000, 2400, 2800], 'aucune image perdue ni doublée');
  assert.ok(all.every(({ op, userId }) => userId === (op.object.y / 400 % 2 ? f.author.id : f.other.id)));
  assert.equal(f.sql(db => db.prepare("SELECT count(*) AS n FROM board_objects WHERE id LIKE '~private:%'").get().n), 0);
});

test('a note keeps the place it would have in a single block, whatever the parts', { timeout: 30_000 }, async t => {
  const f = await fixture(t, true);
  for (const y of [0, 2800]) assert.equal((await f.round(f.owner, { action: 'save-note', roundId: f.roundId, noteId: `mot${y}`, text: `Mot ${y}`, x: 0, y })).status, 200);
  assert.equal((await f.round(f.owner, { action: 'close', roundId: f.roundId })).status, 200);
  const { objects } = (await f.send(f.owner, f.path)).data;
  assert.deepEqual(objects.filter(({ type }) => type === 'sticky').map(({ x, y }) => [x, y]).sort((a, b) => a[1] - b[1]), [[0, 0], [0, 2800]]);
});

test('between two parts, each author learns which notes have left, and a late change is refused as already shown', { timeout: 30_000 }, async t => {
  const f = await fixture(t, true);
  f.breakdown();
  assert.equal((await f.round(f.owner, { action: 'close', roundId: f.roundId })).status, 500);
  await f.live.next(({ type, active }) => type === 'private-workshop-changed' && active);
  const state = (await f.round(f.other)).data;
  assert.ok(state.round && state.notes.length < 4, 'la manche dure encore');
  const gone = ['n0', 'n2', 'n4', 'n6'].find(id => !state.notes.some(note => note.id === id));
  for (const action of [{ action: 'save-note', noteId: gone, text: '', x: 5, y: 5, object: picture('Z') }, { action: 'delete-note', noteId: gone }]) {
    const { status, data } = await f.round(f.other, { roundId: f.roundId, ...action });
    assert.deepEqual([status, data.code], [409, 'private_note_closed']);
  }
  f.repair();
  assert.equal((await f.round(f.owner, { action: 'close', roundId: f.roundId })).status, 200);
  assert.equal((await f.send(f.owner, f.path)).data.objects.length, 8);
});

test('kept contents lie after every object, out of reach of any identifier', () => {
  assert.throws(() => identifier(`${heldPrefix}manche:personne:note`));
  for (const id of ['zzzz', 'ZZZZ', '9', ':hold:zzz', ':highlight:zzz']) assert.ok(Buffer.compare(Buffer.from(heldPrefix), Buffer.from(id)) > 0);
});
