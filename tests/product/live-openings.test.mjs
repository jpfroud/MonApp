/** Des arrivées simultanées (server/live-opening.mjs) : un seul travail, chacun ses droits, un refus pour lui seul. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { deskWork } from '../../server/desk-work.mjs';
import { createOpenings } from '../../server/live-opening.mjs';
import { createStore } from '../../server/store.mjs';
import { temporaryDatabase } from './support.mjs';

test('des arrivées ensemble lisent le contenu une fois, et chacune ses droits', async t => {
  const db = await temporaryDatabase();
  const store = createStore(db.path);
  t.after(async () => { store.close(); await db.close(); });
  const people = ['Nour', 'Ana'].map(name => {
    const user = store.createUser(name, `${randomUUID()}@example.test`, 'x');
    const sessionHash = randomUUID();
    store.replaceSession(null, sessionHash, user.id, Date.now(), Date.now() + 60_000, 'password', null, 'x');
    return { userId: user.id, sessionHash };
  });
  const [owner, stranger] = people;
  const { id } = store.createBoard(owner.userId, 'Arrivées');
  // Des postes occupés : les travaux partent plus tard, un par un.
  const jobs = [];
  const open = createOpenings({ run: (boardId, name, args, done, kind) => jobs.push({ boardId, name, args, done, kind }) });
  const play = ({ boardId, name, args, done }) => {
    let input;
    try { input = args(); } catch (error) { return done(error); }
    done(undefined, deskWork[name](store, boardId, ...input));
    return input[0].length;
  };
  const answers = [];
  const request = { boardSettings: true, richTextFeatures: {} };
  let settings = 0;
  const read = store.boardSettings.read;
  store.boardSettings.read = (...args) => { settings++; return read(...args); };
  const asks = [owner, stranger, { userId: owner.userId, sessionHash: randomUUID() }, undefined, owner];
  for (const [index, who] of asks.entries()) {
    open(id, () => { if (!who) throw new URIError('closed'); return { ...who, request, known: undefined }; }, (error, opened) => { answers[index] = error ?? opened; });
  }
  assert.deepEqual(jobs.map(({ kind }) => kind), Array(5).fill('read'));
  assert.deepEqual(jobs.map(play), [4, undefined, undefined, undefined, undefined], 'le premier travail prend tout le monde');
  const [first, refused, ended, gone, last] = answers;
  assert.equal(first.snapshot.board.role, 'owner');
  assert.ok(refused instanceof Error && refused.status === 404, 'qui n’a pas accès ne reçoit rien');
  assert.deepEqual([ended.ended, ended.snapshot], [true, undefined], 'une session fermée ne reçoit rien');
  assert.ok(gone instanceof URIError);
  assert.equal(last.scene, first.scene);
  assert.ok(Buffer.isBuffer(last.scene), 'déjà encodée, pour toutes les pages');
  assert.equal(settings, 1, 'ce qui vaut pour tous se lit une fois');
});

test('une arrivée qui échoue en entrant n’empêche pas les suivantes d’avoir leur réponse', () => {
  const jobs = [];
  const open = createOpenings({ run: (boardId, name, args, done) => jobs.push({ args, done }) });
  const answered = [];
  for (const name of ['un', 'deux', 'trois']) {
    open('tableau', () => name, (error, opened) => {
      answered.push(opened.name);
      if (name === 'un') throw new Error('base perdue');
    });
  }
  const [asks] = jobs[0].args();
  assert.throws(() => jobs[0].done(undefined, asks.map(name => ({ ok: true, value: { name } }))), /base perdue/);
  assert.deepEqual(answered, ['un', 'deux', 'trois']);
});
