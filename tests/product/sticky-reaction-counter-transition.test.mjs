import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { createStore, inspectStickyReactionCounterMigration, installStickyReactionCounterMigration,
  inspectFacilitatorV3Migration, inspectVisitorHistoryV13Migration, installFacilitatorV3Migration,
  installVisitorHistoryV13Migration } from '../../server/store.mjs';
import { stickyReactionCounterObjects, stickyReactionCounterSchema, stickyReactionCounterSchemaIncrement,
  stickyReactionCounterTable } from '../../server/sticky-reaction-counter-schema.mjs';
import { stickyClearBatchInput } from '../../server/sticky-clear.mjs';
import { objectConversionInput } from '../../server/board-object-conversion.mjs';
import { organizationSsoPolicySchema } from '../../server/organization-sso-policy.mjs';
import { backupMonApp } from '../../scripts/backup.mjs';
import { temporaryDatabase } from './support.mjs';

const incompatible = { code: 'rolling_schema_incompatible' };
const generation = db => db.prepare('PRAGMA schema_version').get().schema_version;
const schema = db => db.prepare('SELECT type, name, tbl_name, sql FROM main.sqlite_schema WHERE sql IS NOT NULL ORDER BY type, name').all();
const counterRows = db => db.prepare(`SELECT * FROM ${stickyReactionCounterTable} ORDER BY board_id, object_id, created_revision`).all();

async function fixture(t, { ranking = false, sso = false } = {}) {
  const database = await temporaryDatabase(), resources = [];
  t.after(async () => {
    try { for (const resource of resources.reverse()) resource.close(); }
    finally { await database.close(); }
  });
  const options = { audienceQuizRankingEnabled: ranking };
  createStore(database.path, {}, {}, undefined, options).close();
  const db = new DatabaseSync(database.path);
  resources.push(db);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 2500;');
  if (sso) db.exec(organizationSsoPolicySchema);
  const open = (factory = createStore, rolling = true) => {
    const store = factory(database.path, {}, {}, undefined, { ...options, rolling });
    resources.push(store);
    return store;
  };
  const first = open(), second = open();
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
  const scene = (store = first) => store.snapshot(board.id, owner.user.id);
  const react = (store, actor, kind, present, incarnation = createdRevision) => store.stickyReactions.write(
    board.id, actor.user.id, actor.principal, note.id, { kind, present, createdRevision: incarnation });
  const counter = (incarnation = createdRevision) => db.prepare(`SELECT counter FROM ${stickyReactionCounterTable}
    WHERE board_id = ? AND object_id = ? AND created_revision = ?`).get(board.id, note.id, incarnation)?.counter ?? 0;
  return { path: database.path, db, first, second, open, options, board, scope, note, owner, commenter, createdRevision, apply, scene, react, counter };
}

test('the bridge activates no counters itself; the synthetic additive transition tracks real v1 mutations across connections', async t => {
  const f = await fixture(t);
  const { db, first, second, owner, commenter, note, createdRevision, board } = f;
  const before = generation(db);
  assert.equal(first.isDatabaseReady(), true);
  assert.equal(second.isDatabaseReady(), true);
  assert.equal(inspectStickyReactionCounterMigration(db).hasReactionCounters, false);
  assert.equal(db.prepare('SELECT name FROM sqlite_schema WHERE name = ?').get(stickyReactionCounterTable), undefined);
  assert.equal(f.react(first, owner, 'approve', true).changed, true);
  assert.equal(generation(db), before);
  const oldRevision = f.scene().revision;
  assert.equal(installStickyReactionCounterMigration(db), true);
  assert.equal(generation(db), before + stickyReactionCounterSchemaIncrement);
  assert.equal(inspectStickyReactionCounterMigration(db).hasReactionCounters, true);
  assert.equal(first.isDatabaseReady(), true);
  // The second process sees the exact transition in its first ordinary write.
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
  assert.equal(installStickyReactionCounterMigration(db), false);
  assert.equal(generation(db), before + stickyReactionCounterSchemaIncrement);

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

test('all additive schema orders preserve exact recognition, V3 availability and the same final physical schema', async t => {
  const transitions = [
    ['counters', installStickyReactionCounterMigration, stickyReactionCounterSchemaIncrement],
    ['facilitator', installFacilitatorV3Migration, 2],
    ['visitor', installVisitorHistoryV13Migration, 2],
  ];
  const orders = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
  let finalSchema;
  for (const order of orders) await t.test(order.map(index => transitions[index][0]).join(' → '), async child => {
    const f = await fixture(child, { ranking: true, sso: true });
    const installed = new Set();
    let expected = generation(f.db);
    for (const index of order) {
      const [name, migrate, increment] = transitions[index];
      assert.equal(migrate(f.db), true);
      installed.add(name);
      expected += increment;
      assert.equal(generation(f.db), expected);
      assert.equal(f.first.isDatabaseReady(), true);
      assert.equal(f.second.isDatabaseReady(), true);
      assert.equal(f.second.facilitatorLockV3PlacementSupported(), installed.has('facilitator'));
      assert.equal(inspectStickyReactionCounterMigration(f.db).hasReactionCounters, installed.has('counters'));
      assert.equal(inspectFacilitatorV3Migration(f.db).hasV3, installed.has('facilitator'));
      assert.equal(inspectVisitorHistoryV13Migration(f.db).hasV13, installed.has('visitor'));
      assert.equal(f.react(f.first, f.owner, 'approve', true).state.reactions[0].count, 1);
    }
    const physical = schema(f.db);
    if (finalSchema) assert.deepEqual(physical, finalSchema);
    else finalSchema = physical;
    for (const [, migrate] of transitions) assert.equal(migrate(f.db), false);
    const classic = f.open(createStore, false);
    assert.equal(classic.isDatabaseReady(), true);
    assert.equal(classic.facilitatorLockV3PlacementSupported(), true);
    assert.deepEqual(schema(f.db), physical);
  });
});

test('backup before and after the counter transition restores the corresponding schema and exact monotone values', async t => {
  const f = await fixture(t);
  const before = await temporaryDatabase(), after = await temporaryDatabase();
  t.after(async () => { await before.close(); await after.close(); });
  f.react(f.first, f.owner, 'approve', true);
  await backupMonApp(f.path, before.path);
  installStickyReactionCounterMigration(f.db);
  assert.equal(f.first.isDatabaseReady(), true);
  f.react(f.first, f.owner, 'approve', false);
  f.react(f.second, f.commenter, 'love', true);
  assert.equal(f.counter(), 2);
  await backupMonApp(f.path, after.path);
  const oldArchive = new DatabaseSync(before.path, { readOnly: true });
  const newArchive = new DatabaseSync(after.path, { readOnly: true });
  try {
    assert.equal(inspectStickyReactionCounterMigration(oldArchive, { requireWal: false }).hasReactionCounters, false);
    assert.equal(inspectStickyReactionCounterMigration(newArchive, { requireWal: false }).hasReactionCounters, true);
    assert.deepEqual(counterRows(newArchive), counterRows(f.db));
    assert.equal(newArchive.prepare('PRAGMA foreign_key_check').get(), undefined);
  } finally { oldArchive.close(); newArchive.close(); }
  const restored = createStore(after.path);
  try {
    assert.equal(restored.isDatabaseReady(), true);
    assert.deepEqual(restored.snapshot(f.board.id, f.owner.user.id).objects, f.scene().objects);
    assert.equal(f.react(restored, f.owner, 'approve', true).changed, true);
  } finally { restored.close(); }
  const restoredDb = new DatabaseSync(after.path, { readOnly: true });
  try { assert.equal(counterRows(restoredDb)[0].counter, 3); }
  finally { restoredDb.close(); }
});

test('partial, forged and skipped schema transitions fail closed; an invalid old reaction cannot activate the counters', async t => {
  for (const [label, change, restart] of [
    ['missing palette', db => db.exec('DROP TABLE account_color_palettes'), false],
    ['imitation', db => db.exec(`CREATE TABLE ${stickyReactionCounterTable} (counter INTEGER)`), false],
    ['extra DDL', db => db.exec(stickyReactionCounterSchema + 'CREATE TABLE reaction_future (id INTEGER)'), false],
    ['missing trigger', db => db.exec(stickyReactionCounterSchema + `DROP TRIGGER ${stickyReactionCounterObjects[1]}`), false],
    ['skipped generation', db => db.exec('CREATE TABLE reaction_future (id INTEGER); DROP TABLE reaction_future;' + stickyReactionCounterSchema), true],
  ]) await t.test(label, async child => {
    const f = await fixture(child);
    change(f.db);
    const version = generation(f.db);
    assert.equal(f.first.isDatabaseReady(), false);
    assert.throws(() => f.apply(f.second, { kind: 'update', objectId: f.note.id, patch: { x: 99 } }), incompatible);
    if (restart) assert.equal(f.open().isDatabaseReady(), true);
    else if (label === 'missing palette') assert.throws(() => installStickyReactionCounterMigration(f.db), incompatible);
    else {
      assert.throws(() => f.open(), incompatible);
      assert.throws(() => f.open(createStore, false), incompatible);
    }
    assert.equal(generation(f.db), version);
  });
  const f = await fixture(t);
  f.db.prepare('INSERT INTO board_sticky_reactions VALUES (?, ?, ?, ?, ?)').run(
    f.board.id, f.note.id, f.createdRevision + 1, f.owner.user.id, 'approve');
  const before = generation(f.db);
  assert.throws(() => installStickyReactionCounterMigration(f.db), { code: 'sqlite_integrity_failed' });
  assert.equal(generation(f.db), before);
  assert.equal(f.db.prepare('SELECT name FROM sqlite_schema WHERE name = ?').get(stickyReactionCounterTable), undefined);
});

test('a removed trigger makes active rolling and classic bridges unavailable before any uncounted mutation', async t => {
  const f = await fixture(t);
  installStickyReactionCounterMigration(f.db);
  assert.equal(f.first.isDatabaseReady(), true);
  const classic = f.open(createStore, false);
  assert.equal(f.react(classic, f.owner, 'approve', true).changed, true);
  const saved = counterRows(f.db);
  f.db.exec(`DROP TRIGGER ${stickyReactionCounterObjects[2]}`);
  assert.equal(f.first.isDatabaseReady(), false);
  assert.equal(classic.isDatabaseReady(), false);
  assert.throws(() => f.react(classic, f.owner, 'approve', false), incompatible);
  assert.throws(() => f.react(f.first, f.owner, 'approve', false), incompatible);
  assert.deepEqual(counterRows(f.db), saved);
  assert.equal(f.db.prepare('SELECT count(*) AS count FROM board_sticky_reactions').get().count, 1);
});

test('exhausting the safe integer range rejects the reaction mutation atomically instead of wrapping a counter', async t => {
  const f = await fixture(t);
  installStickyReactionCounterMigration(f.db);
  f.react(f.first, f.owner, 'approve', true);
  f.db.prepare(`UPDATE ${stickyReactionCounterTable} SET counter = ?`).run(Number.MAX_SAFE_INTEGER);
  const before = counterRows(f.db);
  assert.throws(() => f.react(f.second, f.owner, 'approve', false), /CHECK constraint failed/u);
  assert.deepEqual(counterRows(f.db), before);
  assert.equal(f.db.prepare('SELECT count(*) AS count FROM board_sticky_reactions').get().count, 1);
});

const previous = process.env.MONAPP_STICKY_REACTION_COUNTER_PREVIOUS_STORE;
test('the exact historical binary works before transition; its v1 SQL remains counted even through an old classic connection', { skip: !previous }, async t => {
  const { createStore: previousStore } = await import(pathToFileURL(previous).href);
  const f = await fixture(t);
  const oldRolling = f.open(previousStore), oldClassic = f.open(previousStore, false);
  assert.equal(f.react(oldRolling, f.owner, 'approve', true).changed, true);
  assert.equal(oldRolling.isDatabaseReady(), true);
  installStickyReactionCounterMigration(f.db);
  assert.equal(f.first.isDatabaseReady(), true);
  assert.equal(oldRolling.isDatabaseReady(), false);
  assert.throws(() => f.react(oldRolling, f.owner, 'approve', false), incompatible);
  assert.throws(() => f.open(previousStore), incompatible);
  // Deliberately test the old SQL in a synthetic classic connection. Deployment
  // still requires every incompatible process to have been drained.
  assert.equal(f.react(oldClassic, f.owner, 'approve', false).changed, true);
  assert.equal(f.counter(), 1);
  assert.equal(f.react(oldClassic, f.owner, 'approve', true).changed, true);
  assert.equal(f.counter(), 2);
  assert.equal(f.react(oldClassic, f.owner, 'approve', true).changed, false);
  assert.equal(f.counter(), 2);
  assert.equal(f.scene().revision, f.createdRevision);
});

test('imported note incarnations remain valid before and after the counter transition and on author cascade', async t => {
  const { db, first, second, owner, note } = await fixture(t);
  const before = first.importBoard(owner.user.id, 'Import avant transition', [note]);
  const importedGeneration = boardId => db.prepare('SELECT created_revision FROM board_objects WHERE board_id = ? AND id = ?')
    .get(boardId, note.id).created_revision;
  const counters = boardId => db.prepare(`SELECT counter FROM ${stickyReactionCounterTable} WHERE board_id = ? AND object_id = ? AND created_revision = ?`)
    .get(boardId, note.id, importedGeneration(boardId))?.counter ?? 0;
  const mutate = (store, boardId, present) => store.stickyReactions.write(boardId, owner.user.id, owner.principal, note.id,
    { kind: 'approve', present, createdRevision: importedGeneration(boardId) });
  assert.ok(importedGeneration(before.id) < 0);
  assert.equal(mutate(first, before.id, true).changed, true);
  assert.equal(installStickyReactionCounterMigration(db), true);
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
