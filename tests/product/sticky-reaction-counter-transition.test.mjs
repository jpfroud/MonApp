import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createStore } from '../../server/store.mjs';
import { stickyReactionCounterTable } from '../../server/sticky-reaction-counter-schema.mjs';
import { stickyClearBatchInput } from '../../server/sticky-clear.mjs';
import { objectConversionInput } from '../../server/board-object-conversion.mjs';
import { installContracts } from '../support/contracts.mjs';
import { temporaryDatabase } from './support.mjs';

const counterRows = db => db.prepare(`SELECT * FROM ${stickyReactionCounterTable} ORDER BY board_id, object_id, created_revision`).all();

/** `activate` pose les compteurs comme l’exploitation : les deux services s’arrêtent, puis reprennent. */
async function fixture(t) {
  const database = await temporaryDatabase(), resources = [];
  t.after(async () => {
    try { for (const resource of resources.reverse()) resource.close(); }
    finally { await database.close(); }
  });
  createStore(database.path).close();
  const db = new DatabaseSync(database.path);
  resources.push(db);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 2500;');
  const services = [];
  const open = () => { for (let count = 0; count < 2; count++) services.push(createStore(database.path)); };
  const stop = () => { for (const store of services.splice(0)) store.close(); };
  resources.push({ close: stop });
  open();
  const [first] = services;
  const activate = () => { stop(); assert.equal(installContracts(db, 'sticky-reaction-counters'), true); open(); };
  function member(name) {
    const user = first.createUser(name, randomUUID() + '@example.test', 'fixture-unused');
    const sessionHash = randomUUID(), now = Date.now();
    first.replaceSession(null, sessionHash, user.id, now, now + 60_000);
    return { user, principal: { kind: 'member', accountId: user.id, sessionHash, accountPins: [user.id] } };
  }
  const owner = member('Lou Réactions'), commenter = member('Jo Réactions');
  const board = first.createBoard(owner.user.id, 'Transition réactions');
  first.grant(board.id, owner.user.id, commenter.user.email, 'commenter');
  const scope = first.snapshot(board.id, owner.user.id).draftScope;
  const note = { id: randomUUID(), type: 'sticky', text: 'Contenu', x: 40, y: 80, w: 140, h: 130 };
  const apply = (store, body) => store.applyOperation(board.id, owner.user.id, { id: randomUUID(), ...body }, scope);
  const createdRevision = apply(first, { kind: 'create', object: note }).revision;
  const scene = (store = services[0]) => store.snapshot(board.id, owner.user.id);
  const react = (store, actor, kind, present, incarnation = createdRevision) => store.stickyReactions.write(
    board.id, actor.user.id, actor.principal, note.id, { kind, present, createdRevision: incarnation });
  const counter = (incarnation = createdRevision) => db.prepare(`SELECT counter FROM ${stickyReactionCounterTable}
    WHERE board_id = ? AND object_id = ? AND created_revision = ?`).get(board.id, note.id, incarnation)?.counter ?? 0;
  return { path: database.path, db, get first() { return services[0]; }, get second() { return services[1]; }, activate, board, scope, note, owner, commenter, createdRevision, apply, scene, react, counter };
}

test('a start activates no counters itself; once installed they track every mutation, whichever service writes', async t => {
  const f = await fixture(t);
  const { db, owner, commenter, note, createdRevision, board } = f;
  assert.equal(db.prepare('SELECT name FROM sqlite_schema WHERE name = ?').get(stickyReactionCounterTable), undefined);
  assert.equal(f.react(f.first, owner, 'approve', true).changed, true);
  const oldRevision = f.scene().revision;
  f.activate();
  const { first, second } = f;
  assert.equal(f.counter(), 0);
  assert.equal(f.react(second, owner, 'approve', false).changed, true);
  assert.equal(f.counter(), 1);
  assert.equal(f.react(first, owner, 'approve', true).changed, true);
  assert.equal(f.counter(), 2);
  assert.equal(f.react(second, owner, 'approve', true).changed, false);
  assert.equal(f.react(first, owner, 'love', false).changed, false);
  assert.equal(f.counter(), 2);
  assert.equal(f.react(first, commenter, 'love', true).changed, true);
  assert.equal(f.counter(), 3);
  assert.deepEqual(first.stickyReactions.read(board.id, owner.user.id, owner.principal, note.id, oldRevision),
    { createdRevision, writable: true, reactions: [{ kind: 'approve', count: 1, mine: true }, { kind: 'love', count: 1, mine: false }] });
  assert.equal(f.scene().revision, oldRevision);

  // The plain v1 content command retains existing reactions and their counter.
  const id = randomUUID();
  const clear = {
    type: 'op-batch-sticky-clear', id, draftScope: f.scope,
    stickyClear: { direction: 'clear', observedRevision: oldRevision,
      items: [{ objectId: note.id, text: note.text, tags: [], linkUrl: null, textFormat: null }] },
    operations: [{ id: randomUUID(), kind: 'update', objectId: note.id, patch: { text: '', tags: [], linkUrl: null } }],
  };
  first.applyStickyClearBatch(board.id, owner.user.id, stickyClearBatchInput(clear), id, f.scope, owner.principal.sessionHash, owner.principal, false);
  assert.equal(f.scene().objects[0].text, '');
  assert.equal(f.counter(), 3);
  const archive = first.nativeArchiveScene(board.id, owner.user.id, owner.principal);
  assert.equal(JSON.stringify(archive).includes(stickyReactionCounterTable), false);
  assert.equal(JSON.stringify(archive).includes(commenter.user.id), false);

  // Isolate the reaction FK cascade from the application's other account
  // deletion constraints (membership audit, sessions and board ownership).
  const retiring = first.createUser('Compte synthétique', randomUUID() + '@example.test', 'fixture-unused');
  db.prepare('INSERT INTO board_sticky_reactions VALUES (?, ?, ?, ?, ?)').run(board.id, note.id, createdRevision, retiring.id, 'laugh');
  assert.equal(f.counter(), 4);
  db.prepare('DELETE FROM users WHERE id = ?').run(retiring.id);
  assert.equal(f.counter(), 5);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM board_sticky_reactions WHERE board_id = ?').get(board.id).count, 2);
  assert.throws(() => db.prepare('UPDATE board_sticky_reactions SET kind = ? WHERE board_id = ?').run('laugh', board.id),
    /sticky_reaction_update_forbidden/u);
  assert.equal(f.counter(), 5);
  assert.throws(() => db.prepare('INSERT INTO board_sticky_reactions VALUES (?, ?, ?, ?, ?)').run(board.id, note.id, createdRevision + 1, owner.user.id, 'laugh'),
    /sticky_reaction_incarnation_required/u);
  assert.equal(f.counter(), 5);
  assert.equal(installContracts(db, 'sticky-reaction-counters'), false);

  // An ordinary object edit leaves the same incarnation and counter.
  f.apply(second, { kind: 'update', objectId: note.id, patch: { x: 100 } });
  assert.equal(f.counter(), 5);
  f.apply(first, { kind: 'delete', objectId: note.id });
  assert.deepEqual(counterRows(db), []);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM board_sticky_reactions').get().count, 0);
  const reborn = f.apply(second, { kind: 'create', object: note }).revision;
  assert.ok(reborn > createdRevision);
  assert.throws(() => f.react(first, owner, 'approve', true), { code: 'object_replaced' });
  assert.equal(f.counter(reborn), 0);
  assert.equal(f.react(first, owner, 'approve', true, reborn).changed, true);
  assert.equal(f.counter(reborn), 1);
  assert.equal(f.counter(), 0);
  assert.equal(f.react(first, owner, 'approve', false, reborn).changed, true);
  assert.equal(f.counter(reborn), 2);
  const scene = f.scene();
  first.convertBoardObject(board.id, owner.user.id, note.id, objectConversionInput({
    requestId: randomUUID(), draftScope: f.scope, observedRevision: scene.revision,
    currentObject: scene.objects[0], currentFormat: null, target: 'text',
  }), owner.principal);
  assert.equal(f.scene().objects[0].type, 'text');
  assert.deepEqual(counterRows(db), []);
});

test('exhausting the safe integer range rejects the reaction mutation atomically instead of wrapping a counter', async t => {
  const f = await fixture(t);
  f.activate();
  f.react(f.first, f.owner, 'approve', true);
  f.db.prepare(`UPDATE ${stickyReactionCounterTable} SET counter = ?`).run(Number.MAX_SAFE_INTEGER);
  const before = counterRows(f.db);
  assert.throws(() => f.react(f.second, f.owner, 'approve', false), /CHECK constraint failed/u);
  assert.deepEqual(counterRows(f.db), before);
  assert.equal(f.db.prepare('SELECT count(*) AS count FROM board_sticky_reactions').get().count, 1);
});

test('imported note incarnations remain valid before and after the counter transition and on author cascade', async t => {
  const f = await fixture(t);
  const { db, owner, note } = f;
  const before = f.first.importBoard(owner.user.id, 'Import avant transition', [note]);
  const importedGeneration = boardId => db.prepare('SELECT created_revision FROM board_objects WHERE board_id = ? AND id = ?')
    .get(boardId, note.id).created_revision;
  const counters = boardId => db.prepare(`SELECT counter FROM ${stickyReactionCounterTable} WHERE board_id = ? AND object_id = ? AND created_revision = ?`)
    .get(boardId, note.id, importedGeneration(boardId))?.counter ?? 0;
  const mutate = (store, boardId, present) => store.stickyReactions.write(boardId, owner.user.id, owner.principal, note.id,
    { kind: 'approve', present, createdRevision: importedGeneration(boardId) });
  assert.ok(importedGeneration(before.id) < 0);
  assert.equal(mutate(f.first, before.id, true).changed, true);
  f.activate();
  const { first, second } = f;
  assert.equal(counters(before.id), 0);
  assert.equal(mutate(second, before.id, false).changed, true);
  assert.equal(counters(before.id), 1);
  assert.equal(mutate(first, before.id, true).changed, true);
  assert.equal(counters(before.id), 2);
  const after = second.importBoard(owner.user.id, 'Import après transition', [note]);
  assert.ok(importedGeneration(after.id) < 0);
  assert.equal(mutate(first, after.id, true).changed, true);
  assert.equal(counters(after.id), 1);
  const retiring = first.createUser('Compte synthétique', randomUUID() + '@example.test', 'fixture-unused');
  db.prepare('INSERT INTO board_sticky_reactions VALUES (?, ?, ?, ?, ?)').run(after.id, note.id, importedGeneration(after.id), retiring.id, 'laugh');
  assert.equal(counters(after.id), 2);
  db.prepare('DELETE FROM users WHERE id = ?').run(retiring.id);
  assert.equal(counters(after.id), 3);
  assert.equal(first.isDatabaseReady(), true);
  assert.equal(second.isDatabaseReady(), true);
});
