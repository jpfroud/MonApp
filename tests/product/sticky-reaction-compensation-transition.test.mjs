import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { createStore, inspectStickyReactionCompensationMigration, installStickyReactionCompensationMigration,
  installStickyReactionCounterMigration, installFacilitatorV3Migration, installVisitorHistoryV13Migration,
  inspectStickyReactionCounterMigration, inspectFacilitatorV3Migration, inspectVisitorHistoryV13Migration } from '../../server/store.mjs';
import { stickyReactionCompensationReceipts as receipts, stickyReactionCompensationNotes as notes,
  stickyReactionCompensationEntries as entries, stickyReactionCompensationSchema, stickyReactionCompensationObjects,
  stickyReactionCompensationContract, stickyReactionCompensationSchemaIncrement, inspectStickyReactionCompensationObjects,
  endedStickyReactionReceipts, stickyReactionCompensationConsistent } from '../../server/sticky-reaction-compensation-schema.mjs';
import { stickyReactionCounterSchema, stickyReactionCounterSchemaIncrement, stickyReactionCounterTable, stickyReactionCounterObjects, inspectStickyReactionCounterObjects } from '../../server/sticky-reaction-counter-schema.mjs';
import { organizationSsoPolicySchema } from '../../server/organization-sso-policy.mjs';
import { backupMonApp } from '../../scripts/backup.mjs';
import { temporaryDatabase } from './support.mjs';

const incompatible = { code: 'rolling_schema_incompatible' };
const generation = db => db.prepare('PRAGMA schema_version').get().schema_version;
const rows = db => [receipts, notes, entries].map(table => db.prepare(`SELECT * FROM ${table} ORDER BY 1, 2, 3`).all());
const schema = db => db.prepare('SELECT type, name, tbl_name, sql FROM main.sqlite_schema WHERE sql IS NOT NULL ORDER BY type, name').all();
const empty = [[], [], []];

async function fixture(t, { extended = false } = {}) {
  const database = await temporaryDatabase(), resources = [];
  t.after(async () => {
    try { for (const resource of resources.reverse()) resource.close(); }
    finally { await database.close(); }
  });
  const options = { audienceQuizRankingEnabled: extended };
  createStore(database.path, {}, {}, undefined, options).close();
  const db = new DatabaseSync(database.path);
  resources.push(db);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 2500;');
  if (extended) db.exec(organizationSsoPolicySchema);
  const open = (factory = createStore, rolling = true) => {
    const store = factory(database.path, {}, {}, undefined, { ...options, rolling });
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
  const activate = () => {
    assert.equal(installStickyReactionCounterMigration(db), true);
    assert.equal(first.isDatabaseReady(), true);
    assert.equal(second.isDatabaseReady(), true);
    assert.equal(installStickyReactionCompensationMigration(db), true);
    assert.equal(first.isDatabaseReady(), true);
    assert.equal(second.isDatabaseReady(), true);
  };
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
  return { path: database.path, db, first, second, open, board, scope, owner, reactor, principal, note, other, noteGeneration, otherGeneration, apply, react, counter, activate, capture, now };
}

test('a bridge serves both historical shapes without startup activation and recognizes only the next migration after the counter', async t => {
  const f = await fixture(t), { db } = f;
  const before = generation(db);
  assert.equal(inspectStickyReactionCompensationObjects(db), 'absent');
  assert.throws(() => installStickyReactionCompensationMigration(db), incompatible);
  assert.equal(generation(db), before);
  f.activate();
  assert.equal(generation(db), before + stickyReactionCounterSchemaIncrement + stickyReactionCompensationSchemaIncrement);
  assert.equal(inspectStickyReactionCompensationObjects(db), stickyReactionCompensationContract);
  assert.equal(inspectStickyReactionCompensationMigration(db).hasReactionCompensation, true);
  assert.equal(inspectStickyReactionCounterMigration(db).hasReactionCounters, true);
  assert.equal(installStickyReactionCounterMigration(db), false);
  assert.equal(installStickyReactionCompensationMigration(db), false);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 0);
  assert.deepEqual(rows(db), empty);
  assert.equal(f.react(f.first, true).changed, true);
  assert.equal(f.react(f.second, false).changed, true);
  assert.equal(f.counter(), 2);
  assert.equal(f.open(createStore, false).isDatabaseReady(), true);
});

test('a classic historical process rejects a reaction contract appearing after startup and remains incompatible', async t => {
  const f = await fixture(t);
  const classic = f.open(createStore, false);
  assert.equal(classic.isDatabaseReady(), true);
  assert.equal(f.react(classic, true).changed, true);
  assert.equal(installStickyReactionCounterMigration(f.db), true);
  assert.equal(f.first.isDatabaseReady(), true);
  assert.equal(f.second.isDatabaseReady(), true);
  assert.equal(classic.isDatabaseReady(), false);
  assert.throws(() => f.react(classic, false), incompatible);
  assert.equal(installStickyReactionCompensationMigration(f.db), true);
  assert.equal(f.first.isDatabaseReady(), true);
  assert.equal(f.second.isDatabaseReady(), true);
  assert.equal(classic.isDatabaseReady(), false);
  assert.throws(() => f.react(classic, false), incompatible);
  const migrated = f.open(createStore, false);
  assert.equal(migrated.isDatabaseReady(), true);
  assert.equal(f.react(migrated, false).changed, true);
  // Synthetic removal of the new contracts must never resume the old process.
  // An operator may not downgrade the schema this way on a live volume.
  for (const name of [...stickyReactionCompensationObjects].reverse()) {
    const object = f.db.prepare('SELECT type FROM sqlite_schema WHERE name = ?').get(name);
    if (object) f.db.exec(`DROP ${object.type} ${name}`);
  }
  for (const name of [...stickyReactionCounterObjects].reverse()) {
    const object = f.db.prepare('SELECT type FROM sqlite_schema WHERE name = ?').get(name);
    if (object) f.db.exec(`DROP ${object.type} ${name}`);
  }
  assert.equal(inspectStickyReactionCompensationObjects(f.db), 'absent');
  assert.equal(inspectStickyReactionCounterObjects(f.db), 'absent');
  assert.equal(classic.isDatabaseReady(), false);
  assert.throws(() => f.react(classic, true), incompatible);
  assert.equal(migrated.isDatabaseReady(), false);
  assert.throws(() => f.react(migrated, true), incompatible);
  const restarted = f.open(createStore, false);
  assert.equal(restarted.isDatabaseReady(), true);
  assert.equal(f.react(restarted, true).changed, true);
});

test('a classic historical process preserves unrelated fixture DDL before a reaction contract is installed', async t => {
  const f = await fixture(t);
  const classic = f.open(createStore, false);
  f.db.exec('CREATE TABLE unrelated_fixture (id INTEGER PRIMARY KEY)');
  assert.equal(classic.isDatabaseReady(), true);
  assert.equal(f.react(classic, true).changed, true);
  f.db.exec('DROP TABLE unrelated_fixture');
  assert.equal(classic.isDatabaseReady(), true);
  assert.equal(f.react(classic, false).changed, true);
});

test('ending an incarnation targets only the indexed cohorts and purges every matched receipt', async t => {
  const f = await fixture(t);
  f.activate();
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
  f.activate();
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
    f.activate();
    const key = f.capture();
    remove(f, key);
    assert.deepEqual(rows(f.db), empty);
    assert.equal(stickyReactionCompensationConsistent(f.db), true);
    assert.equal(f.db.prepare('PRAGMA foreign_key_check').get(), undefined);
    if (label !== 'receipt') assert.equal(f.db.prepare('SELECT count(*) AS count FROM board_operations WHERE board_id = ? AND user_id = ? AND operation_id = ?').get(...key).count, 1);
  });
});

test('backup with private compensation is exact, can restart the bridge and preserves historic witnesses', async t => {
  const f = await fixture(t);
  f.activate();
  f.capture();
  const archive = await temporaryDatabase();
  t.after(() => archive.close());
  await backupMonApp(f.path, archive.path);
  using copy = new DatabaseSync(archive.path, { readOnly: true });
  assert.deepEqual(rows(copy), rows(f.db));
  assert.equal(inspectStickyReactionCompensationMigration(copy, { requireWal: false }).hasReactionCompensation, true);
  const restored = createStore(archive.path);
  try { assert.equal(restored.isDatabaseReady(), true); }
  finally { restored.close(); }
});

test('all orders with counter before compensation converge with V3, V13, SSO and ranking variants', async t => {
  const transitions = [installStickyReactionCounterMigration, installStickyReactionCompensationMigration, installFacilitatorV3Migration, installVisitorHistoryV13Migration];
  const increments = [stickyReactionCounterSchemaIncrement, stickyReactionCompensationSchemaIncrement, 2, 2];
  const orders = [
    [0, 1, 2, 3], [0, 1, 3, 2], [0, 2, 1, 3], [0, 2, 3, 1], [0, 3, 1, 2], [0, 3, 2, 1],
    [2, 0, 1, 3], [2, 0, 3, 1], [2, 3, 0, 1], [3, 0, 1, 2], [3, 0, 2, 1], [3, 2, 0, 1],
  ];
  let reference;
  for (const order of orders) await t.test(order.join(' → '), async child => {
    const f = await fixture(child, { extended: true });
    let version = generation(f.db);
    for (const index of order) {
      transitions[index](f.db);
      version += increments[index];
      assert.equal(generation(f.db), version);
      assert.equal(f.first.isDatabaseReady(), true);
      assert.equal(f.second.isDatabaseReady(), true);
      assert.equal(f.react(f.first, true).state.reactions[0].count, 1);
    }
    assert.equal(inspectFacilitatorV3Migration(f.db).hasV3, true);
    assert.equal(inspectVisitorHistoryV13Migration(f.db).hasV13, true);
    assert.equal(inspectStickyReactionCompensationMigration(f.db).hasReactionCompensation, true);
    assert.equal(f.open(createStore, false).isDatabaseReady(), true);
    if (reference) assert.deepEqual(schema(f.db), reference);
    else reference = schema(f.db);
  });
});

test('forged, partial and unobserved combined transitions fail closed; an incomplete private cohort is refused on startup', async t => {
  for (const [label, alter, counterFirst] of [
    ['missing counter dependency', db => db.exec(stickyReactionCompensationSchema), false],
    ['combined jump', db => db.exec(stickyReactionCounterSchema + stickyReactionCompensationSchema), false],
    ['imitation', db => db.exec(`CREATE TABLE ${receipts} (id INTEGER)`), true],
    ['extra DDL', db => db.exec(stickyReactionCompensationSchema + 'CREATE TABLE unexpected_sticky_compensation (id INTEGER)'), true],
    ['missing trigger', db => db.exec(stickyReactionCompensationSchema + `DROP TRIGGER ${stickyReactionCompensationObjects.at(-1)}`), true],
  ]) await t.test(label, async child => {
    const f = await fixture(child);
    if (counterFirst) { installStickyReactionCounterMigration(f.db); assert.equal(f.first.isDatabaseReady(), true); assert.equal(f.second.isDatabaseReady(), true); }
    alter(f.db);
    assert.equal(f.first.isDatabaseReady(), false);
    assert.throws(() => f.react(f.second, true), incompatible);
    if (label === 'combined jump') assert.equal(f.open().isDatabaseReady(), true);
    else {
      assert.throws(() => f.open(), incompatible);
      assert.throws(() => f.open(createStore, false), incompatible);
    }
  });
  const f = await fixture(t);
  f.activate();
  const operationId = f.apply({ kind: 'update', objectId: f.note.id, patch: { x: 80 } }).id;
  f.db.prepare(`INSERT INTO ${receipts} VALUES (?, ?, ?, ?, ?, 'cleared', 2, 1, ?, ?)`).run(f.board.id, f.owner.id, operationId, operationId, f.scope, f.now, f.now + 1_800_000);
  assert.equal(stickyReactionCompensationConsistent(f.db), false);
  assert.throws(() => inspectStickyReactionCompensationMigration(f.db), { code: 'sqlite_integrity_failed' });
  assert.throws(() => f.open(), { code: 'sqlite_integrity_failed' });
  assert.throws(() => f.open(createStore, false), { code: 'sqlite_integrity_failed' });
});

test('a receipt bound to a replaced note is told apart and removed at startup, and its database stays served', async t => {
  for (const rolling of [true, false]) await t.test(rolling ? 'rolling' : 'classic', async child => {
    const f = await fixture(child);
    f.activate();
    f.capture();
    assert.equal(endedStickyReactionReceipts(f.db), 0);
    f.open(createStore, rolling);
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
    assert.equal(f.open(createStore, rolling).isDatabaseReady(), true);
    assert.deepEqual(rows(f.db), empty);
    assert.equal(endedStickyReactionReceipts(f.db), 0);
    assert.deepEqual(schema(f.db), before);
    assert.deepEqual(f.db.prepare('SELECT * FROM board_objects ORDER BY id').all(), objects);
  });
});

const previous = process.env.MONAPP_STICKY_REACTION_COMPENSATION_PREVIOUS_STORE;
test('the exact predecessor accepts the counter contract before compensation and refuses writes after the new additive migration', { skip: !previous }, async t => {
  const { createStore: previousStore } = await import(pathToFileURL(previous).href);
  const f = await fixture(t);
  const historical = f.open(previousStore);
  const classicBeforeCounter = f.open(previousStore, false);
  assert.equal(f.react(historical, true).changed, true);
  installStickyReactionCounterMigration(f.db);
  assert.equal(historical.isDatabaseReady(), true);
  assert.equal(f.first.isDatabaseReady(), true);
  assert.equal(f.second.isDatabaseReady(), true);
  assert.equal(f.react(historical, false).changed, true);
  const oldClassic = f.open(previousStore, false);
  installStickyReactionCompensationMigration(f.db);
  assert.equal(f.first.isDatabaseReady(), true);
  assert.equal(f.second.isDatabaseReady(), true);
  assert.equal(historical.isDatabaseReady(), false);
  assert.equal(oldClassic.isDatabaseReady(), false);
  assert.throws(() => f.react(historical, true), incompatible);
  assert.throws(() => f.react(oldClassic, true), incompatible);
  // The predecessor classic process opened before either contract is incompatible
  // according to its probe but retains the historical write path. Drain it first.
  assert.equal(classicBeforeCounter.isDatabaseReady(), false);
  assert.equal(f.react(classicBeforeCounter, true).changed, true);
  assert.equal(f.react(f.first, false).changed, true);
  assert.throws(() => f.open(previousStore), incompatible);
  assert.throws(() => f.open(previousStore, false), incompatible);
  f.capture();
  assert.equal(f.react(f.second, true).changed, true);
  assert.equal(stickyReactionCompensationConsistent(f.db), true);
});
