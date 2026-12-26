import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createStore } from '../../server/store.mjs';
import { stickyReactionCompensationReceipts as receipts, stickyReactionCompensationNotes as notes,
  stickyReactionCompensationEntries as entries, endedStickyReactionReceipts, stickyReactionCompensationConsistent } from '../../server/sticky-reaction-compensation-schema.mjs';
import { stickyReactionCounterTable } from '../../server/sticky-reaction-counter-schema.mjs';
import { installContracts } from '../support/contracts.mjs';
import { temporaryDatabase } from './support.mjs';

const rows = db => [receipts, notes, entries].map(table => db.prepare(`SELECT * FROM ${table} ORDER BY 1, 2, 3`).all());
const schema = db => db.prepare('SELECT type, name, tbl_name, sql FROM main.sqlite_schema WHERE sql IS NOT NULL ORDER BY type, name').all();
const empty = [[], [], []];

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
  installContracts(db, 'sticky-reaction-compensation');
  const open = () => {
    const store = createStore(database.path);
    resources.push(store);
    return store;
  };
  const first = open(), second = open();
  const owner = first.createUser('Auteur de recette', randomUUID() + '@example.test', 'fixture-unused');
  // Disposable account unreferenced outside the captured identities. The actual
  // account deletion workflow has independent membership/audit restrictions.
  const reactor = first.createUser('Réacteur de recette', randomUUID() + '@example.test', 'fixture-unused');
  const sessionHash = randomUUID(), now = Date.now();
  first.replaceSession(null, sessionHash, owner.id, now, now + 60_000);
  const principal = { kind: 'member', accountId: owner.id, sessionHash, accountPins: [owner.id] };
  const board = first.createBoard(owner.id, 'Compensation synthétique');
  const scope = first.snapshot(board.id, owner.id).draftScope;
  const apply = (body, store = first) => {
    const id = randomUUID();
    return { id, ...store.applyOperation(board.id, owner.id, { id, ...body }, scope) };
  };
  const note = { id: randomUUID(), type: 'sticky', text: 'Contenu', x: 40, y: 80, w: 140, h: 130 };
  const other = { ...note, id: randomUUID(), x: 300 };
  const noteGeneration = apply({ kind: 'create', object: note }).revision;
  const otherGeneration = apply({ kind: 'create', object: other }).revision;
  const react = (store, present) => store.stickyReactions.write(board.id, owner.id, principal, note.id,
    { kind: 'approve', present, createdRevision: noteGeneration });
  const counter = () => db.prepare(`SELECT counter FROM ${stickyReactionCounterTable} WHERE board_id = ? AND object_id = ?`).get(board.id, note.id)?.counter ?? 0;
  function capture() {
    // Synthetic rows only, deliberately independent of any future V2 service.
    // Anchor the private cohort to a real committed operation of the actor.
    const operationId = apply({ kind: 'update', objectId: note.id, patch: { x: 50 } }).id;
    const key = [board.id, owner.id, operationId];
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(`INSERT INTO ${receipts} VALUES (?, ?, ?, ?, ?, 'cleared', 2, 2, ?, ?)`).run(...key, operationId, scope, now, now + 1_800_000);
      db.prepare(`INSERT INTO ${notes} VALUES (?, ?, ?, ?, ?, ?)`).run(...key, note.id, noteGeneration, counter());
      db.prepare(`INSERT INTO ${notes} VALUES (?, ?, ?, ?, ?, 0)`).run(...key, other.id, otherGeneration);
      db.prepare(`INSERT INTO ${entries} VALUES (?, ?, ?, ?, ?, ?)`).run(...key, note.id, owner.id, 'approve');
      db.prepare(`INSERT INTO ${entries} VALUES (?, ?, ?, ?, ?, ?)`).run(...key, other.id, reactor.id, 'love');
      assert.equal(stickyReactionCompensationConsistent(db), true);
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
    return key;
  }
  return { path: database.path, db, first, second, open, board, scope, owner, reactor, principal, note, other, noteGeneration, otherGeneration, apply, react, counter, capture, now };
}

test('ending an incarnation targets only the indexed cohorts and purges every matched receipt', async t => {
  const f = await fixture(t);
  f.capture();
  f.capture();
  assert.equal(rows(f.db)[0].length, 2);
  const trigger = f.db.prepare("SELECT sql FROM sqlite_schema WHERE name = 'board_sticky_clear_reaction_end_incarnation'").get().sql;
  const deletion = trigger.match(/BEGIN (DELETE FROM [\s\S]+); END$/u)?.[1];
  assert.ok(deletion);
  const plan = f.db.prepare(`EXPLAIN QUERY PLAN ${deletion.replaceAll('OLD.board_id', '?').replaceAll('OLD.id', '?')}`)
    .all(f.board.id, f.note.id).map(row => row.detail);
  assert.ok(plan.some(detail => detail.includes(`SEARCH ${receipts} USING PRIMARY KEY`)), plan.join(' | '));
  assert.ok(plan.some(detail => detail.includes(`SEARCH ${notes} USING COVERING INDEX board_sticky_clear_reaction_object`)), plan.join(' | '));
  assert.ok(!plan.some(detail => detail.includes(`SCAN ${receipts}`)), plan.join(' | '));
  f.apply({ kind: 'delete', objectId: f.note.id });
  assert.deepEqual(rows(f.db), empty);
  assert.equal(stickyReactionCompensationConsistent(f.db), true);
});

test('compensation captures private identities and immutable receipt/scope with guarded witnesses and ordinary v1 mutations', async t => {
  const f = await fixture(t), { db, owner, reactor, board, note, scope } = f;
  const key = f.capture();
  const read = () => rows(db);
  const captured = read();
  const newOperationId = f.apply({ kind: 'update', objectId: note.id, patch: { x: 70 } }).id;
  assert.throws(() => db.prepare(`INSERT INTO ${receipts} VALUES (?, ?, ?, ?, ?, 'cleared', 1, 0, ?, ?)`)
    .run(board.id, owner.id, newOperationId, newOperationId, randomUUID(), f.now, f.now + 1_800_000), /receipt_required/u);
  assert.throws(() => db.prepare(`INSERT INTO ${receipts} VALUES (?, ?, ?, ?, ?, 'cleared', 1, 0, ?, ?)`)
    .run(board.id, owner.id, randomUUID(), randomUUID(), scope, f.now, f.now + 1_800_000), /receipt_required|FOREIGN KEY/u);
  assert.throws(() => db.prepare(`UPDATE ${receipts} SET expires_at = expires_at + 1`).run(), /step_required/u);
  assert.throws(() => db.prepare(`UPDATE ${notes} SET created_revision = created_revision + 1`).run(), /incarnation_required/u);
  assert.throws(() => db.prepare(`UPDATE ${notes} SET expected_counter = expected_counter + 1`).run(), /incarnation_required/u);
  assert.throws(() => db.prepare(`UPDATE ${entries} SET reactor_id = ?`).run(reactor.id), /entry_immutable/u);
  const foreignBoard = f.first.createBoard(owner.id, 'Autre tableau');
  db.prepare('INSERT INTO board_objects VALUES (?, ?, ?, ?, 0)').run(foreignBoard.id, randomUUID(), JSON.stringify(note), 1);
  const foreignObject = db.prepare('SELECT id FROM board_objects WHERE board_id = ?').get(foreignBoard.id).id;
  assert.throws(() => db.prepare(`INSERT INTO ${notes} VALUES (?, ?, ?, ?, 1, 0)`).run(...key, foreignObject), /incarnation_required/u);
  assert.throws(() => db.prepare(`INSERT INTO ${entries} VALUES (?, ?, ?, ?, ?, 'love')`).run(...key, note.id, randomUUID()), /FOREIGN KEY/u);
  assert.deepEqual(read(), captured);
  assert.equal(f.react(f.second, true).changed, true);
  assert.equal(f.react(f.first, false).changed, true);
  assert.equal(f.counter(), 2);
  // A stale captured witness is valid storage; future undo must refuse that CAS.
  assert.equal(stickyReactionCompensationConsistent(db), true);
  assert.deepEqual(read(), captured);
  const archive = f.first.nativeArchiveScene(board.id, owner.id, f.principal);
  assert.equal(JSON.stringify(archive).includes(reactor.id), false);
  assert.equal(JSON.stringify(archive).includes(receipts), false);
  assert.equal(JSON.stringify(f.first.snapshot(board.id, owner.id)).includes(reactor.id), false);
  // Simulate head advance with another durable operation, checking the physical
  // contract without proposing or implementing the V2 operation.
  db.prepare(`UPDATE ${notes} SET expected_counter = 2 WHERE object_id = ?`).run(note.id);
  db.prepare(`UPDATE ${receipts} SET state = 'restored', head_operation_id = ?`).run(newOperationId);
  assert.throws(() => db.prepare(`UPDATE ${receipts} SET state = 'cleared', head_operation_id = ?`).run(key[2]), /step_required/u);
  assert.equal(stickyReactionCompensationConsistent(db), true);
});

test('loss of any captured account, live incarnation, scope or durable receipt deletes the whole private cohort', async t => {
  for (const [label, remove] of [
    ['reactor', f => f.db.prepare('DELETE FROM users WHERE id = ?').run(f.reactor.id)],
    ['scope', f => f.db.prepare('DELETE FROM board_draft_scopes WHERE draft_scope = ?').run(f.scope)],
    ['receipt', (f, key) => f.db.prepare('DELETE FROM board_operations WHERE board_id = ? AND user_id = ? AND operation_id = ?').run(...key)],
    ['head receipt', f => {
      const head = f.apply({ kind: 'update', objectId: f.note.id, patch: { x: 95 } }).id;
      f.db.prepare(`UPDATE ${receipts} SET state = 'restored', head_operation_id = ?`).run(head);
      f.db.prepare('DELETE FROM board_operations WHERE board_id = ? AND user_id = ? AND operation_id = ?').run(f.board.id, f.owner.id, head);
    }],
    ['soft delete', f => f.apply({ kind: 'delete', objectId: f.note.id })],
    ['type change', f => f.db.prepare("UPDATE board_objects SET payload = json_set(payload, '$.type', 'text') WHERE id = ?").run(f.note.id)],
    ['new incarnation', f => f.db.prepare('UPDATE board_objects SET created_revision = created_revision + 100 WHERE id = ?').run(f.note.id)],
    ['physical object removal', f => f.db.prepare('DELETE FROM board_objects WHERE id = ?').run(f.other.id)],
    ['expiry purge', f => f.db.prepare(`DELETE FROM ${receipts} WHERE expires_at <= ?`).run(f.now + 1_800_000)],
  ]) await t.test(label, async child => {
    const f = await fixture(child);
      const key = f.capture();
    remove(f, key);
    assert.deepEqual(rows(f.db), empty);
    assert.equal(stickyReactionCompensationConsistent(f.db), true);
    assert.equal(f.db.prepare('PRAGMA foreign_key_check').get(), undefined);
    if (label !== 'receipt') assert.equal(f.db.prepare('SELECT count(*) AS count FROM board_operations WHERE board_id = ? AND user_id = ? AND operation_id = ?').get(...key).count, 1);
  });
});

test('an incomplete private cohort is refused on startup', async t => {
  const f = await fixture(t);
  const operationId = f.apply({ kind: 'update', objectId: f.note.id, patch: { x: 80 } }).id;
  f.db.prepare(`INSERT INTO ${receipts} VALUES (?, ?, ?, ?, ?, 'cleared', 2, 1, ?, ?)`).run(f.board.id, f.owner.id, operationId, operationId, f.scope, f.now, f.now + 1_800_000);
  assert.equal(stickyReactionCompensationConsistent(f.db), false);
  assert.throws(() => f.open(), { code: 'sqlite_integrity_failed' });
});

test('a receipt bound to a replaced note is told apart and removed at startup, and its database stays served', async t => {
  const f = await fixture(t);
    f.capture();
  assert.equal(endedStickyReactionReceipts(f.db), 0);
  f.open();
  assert.notDeepEqual(rows(f.db), empty, 'un reçu valable reste');
  // Un écart que les déclencheurs empêchent : écrit sans eux, comme par un outil extérieur, puis le schéma est remis tel quel.
  const trigger = f.db.prepare("SELECT sql FROM sqlite_schema WHERE name = 'board_sticky_clear_reaction_note_update'").get().sql;
  f.db.exec('DROP TRIGGER board_sticky_clear_reaction_note_update');
  f.db.prepare(`UPDATE ${notes} SET created_revision = created_revision - 1, expected_counter = 0 WHERE object_id = ?`).run(f.note.id);
  f.db.exec(trigger);
  const before = schema(f.db);
  assert.equal(stickyReactionCompensationConsistent(f.db), true, 'cette base était déjà acceptée');
  assert.equal(endedStickyReactionReceipts(f.db), 1);
  const objects = f.db.prepare('SELECT * FROM board_objects ORDER BY id').all();
  assert.equal(f.open().isDatabaseReady(), true);
  assert.deepEqual(rows(f.db), empty);
  assert.equal(endedStickyReactionReceipts(f.db), 0);
  assert.deepEqual(schema(f.db), before);
  assert.deepEqual(f.db.prepare('SELECT * FROM board_objects ORDER BY id').all(), objects);
});
