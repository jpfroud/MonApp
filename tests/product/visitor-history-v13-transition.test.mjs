import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { createStore, inspectFacilitatorV3Migration, inspectVisitorHistoryV13Migration, installFacilitatorV3Migration, installVisitorHistoryV13Migration } from '../../server/store.mjs';
import { migrateVisitorHistoryV13 } from '../../scripts/migrate-visitor-history-v13.mjs';
import { migrateFacilitatorLockV3 } from '../../scripts/migrate-facilitator-lock-v3.mjs';
import { visitorNoteOperation } from '../../server/visitor-note-operations.mjs';
import { visitorSessionHash } from '../../server/visitor-links.mjs';
import { visitorHistoryV13Table, visitorHistoryV13Trigger } from '../../server/visitor-note-history.mjs';
import { organizationSsoPolicySchema } from '../../server/organization-sso-policy.mjs';
import { temporaryDatabase } from './support.mjs';

const attestation = { legacyDrained: true, rollbackReady: true };
const incompatible = { code: 'rolling_schema_incompatible' };
const options = { visitorLinksEnabled: true, visitorContributionEnabled: true };
const schemaVersion = db => db.prepare('PRAGMA schema_version').get().schema_version;
const schema = db => db.prepare(`SELECT type, name, tbl_name, sql FROM main.sqlite_schema WHERE sql IS NOT NULL ORDER BY type, name`).all();
const historyRows = (db, author) => db.prepare(`SELECT * FROM ${visitorHistoryV13Table} WHERE author_id = ? ORDER BY original_revision`).all(author);

async function fixture(t, { ranking = false, sso = false } = {}) {
  const database = await temporaryDatabase();
  const resources = [];
  t.after(async () => {
    try { for (const resource of resources.reverse()) resource.close(); }
    finally { await database.close(); }
  });
  const open = create => {
    const resource = create(database.path);
    resources.push(resource);
    return resource;
  };
  const configured = { ...options, audienceQuizRankingEnabled: ranking };
  const initial = createStore(database.path, {}, {}, undefined, configured);
  const owner = initial.createUser('Membre', 'visitor-v13@example.test', 'fixture-unused');
  const board = initial.createBoard(owner.id, 'Historique visiteur V13');
  const link = initial.visitorLinks.create(board.id, owner.id, 60 * 60 * 1000, null, 'contribute');
  const { token } = initial.visitorLinks.redeem(link.token, null);
  const actor = { sessionHash: visitorSessionHash({ headers: { cookie: '__Host-monapp_visitor=' + token } }), linkId: link.link.id };
  initial.close();
  const db = open(path => new DatabaseSync(path));
  if (sso) db.exec(organizationSsoPolicySchema);
  const openStore = (create = createStore, rolling = true) => open(path => create(path, {}, {}, undefined, { ...configured, rolling }));
  const first = openStore();
  const second = openStore();
  const snapshot = store => store.visitorLinks.snapshot(actor.sessionHash, null, actor.linkId);
  function write(store, input) {
    const request = visitorNoteOperation(input);
    const [state] = store.visitorLinks.liveStates([actor]);
    return store.visitorLinks.writeNote(actor.sessionHash, actor.linkId, request, state.scope).receipt;
  }
  const note = { id: randomUUID(), type: 'sticky', text: 'Départ', x: 0, y: 0, w: 188, h: 160 };
  const created = write(first, { id: randomUUID(), kind: 'create', object: note });
  const edited = write(second, { id: randomUUID(), kind: 'update', objectId: note.id,
    expectedCreatedRevision: created.createdRevision, expected: { text: note.text }, patch: { text: 'Suite' } });
  const author = db.prepare('SELECT author_id FROM board_visitor_operations WHERE board_id = ? ORDER BY revision DESC LIMIT 1').get(board.id).author_id;
  const state = store => store.snapshot(board.id, owner.id);
  function seedV13() {
    // Synthetic stand-in for a future V13 action. This bridge itself never offers one.
    db.prepare(`INSERT INTO ${visitorHistoryV13Table} SELECT * FROM board_visitor_note_history_v5 WHERE author_id = ?`).run(author);
    assert.equal(historyRows(db, author).length, 2);
  }
  return { path: database.path, db, openStore, first, second, owner, board, note, created, edited, author, actor, snapshot, write, state, seedV13,
    archive: name => join(dirname(database.path), name + '.sqlite') };
}

test('visitor V13 and facilitator V3 migrate in either order with exact final schema and live readiness', async t => {
  let combined;
  for (const visitorFirst of [true, false]) await t.test(visitorFirst ? 'visitor then facilitator' : 'facilitator then visitor', async child => {
    const f = await fixture(child, { ranking: true, sso: true });
    const { db, first, second, path, archive, state, write, snapshot } = f;
    const before = schemaVersion(db);
    const expectedScene = state(first);
    const visitor = () => migrateVisitorHistoryV13(path, archive('visitor-before'), attestation);
    const facilitator = () => migrateFacilitatorLockV3(path, archive('lock-before'), attestation);
    assert.equal(inspectVisitorHistoryV13Migration(db).hasV13, false);
    assert.equal(first.facilitatorLockV3ReleaseSupported(), false);
    assert.equal(second.isDatabaseReady(), true);
    await assert.rejects(migrateVisitorHistoryV13(path, archive('denied'), { legacyDrained: true }), /paquet de retour/);
    assert.equal(existsSync(archive('denied')), false);
    assert.deepEqual(await (visitorFirst ? visitor : facilitator)(), { migrated: true });
    assert.equal(schemaVersion(db), before + 2);
    assert.equal(first.isDatabaseReady(), true);
    assert.equal(second.isDatabaseReady(), true);
    assert.equal(first.facilitatorLockV3PlacementSupported(), !visitorFirst);
    assert.equal(snapshot(first).contribution.history.undo, f.edited.operationId);
    assert.deepEqual(state(second).objects, expectedScene.objects);
    const marker = db.prepare("SELECT json_extract(payload, '$.visitorHistoryVersion') AS marker FROM board_visitor_operations WHERE board_id = ? ORDER BY revision DESC LIMIT 1").get(f.board.id);
    assert.equal(marker.marker, null);
    assert.deepEqual(await (visitorFirst ? facilitator : visitor)(), { migrated: true });
    assert.equal(schemaVersion(db), before + 4);
    assert.equal(first.isDatabaseReady(), true);
    assert.equal(second.isDatabaseReady(), true);
    assert.equal(first.facilitatorLockV3PlacementSupported(), true);
    assert.equal(inspectFacilitatorV3Migration(db).hasV3, true);
    assert.equal(inspectVisitorHistoryV13Migration(db).hasV13, true);
    assert.equal(snapshot(second).contribution.history.undo, f.edited.operationId);
    assert.equal(historyRows(db, f.author).length, 0);
    const beforeCombined = schema(db);
    if (combined) assert.deepEqual(beforeCombined, combined);
    else combined = beforeCombined;
    assert.deepEqual(await visitor(), { migrated: false });
    assert.deepEqual(await facilitator(), { migrated: false });
    const classic = f.openStore(createStore, false);
    assert.equal(classic.isDatabaseReady(), true);
    assert.deepEqual(schema(db), combined);
    assert.equal(classic.facilitatorLockV3PlacementSupported(), true);
    const saved = new DatabaseSync(archive('visitor-before'), { readOnly: true });
    try {
      assert.equal(inspectVisitorHistoryV13Migration(saved, { requireWal: false }).hasV13, false);
      assert.equal(inspectFacilitatorV3Migration(saved, { requireWal: false }).hasV3, !visitorFirst);
      assert.equal(saved.prepare('SELECT count(*) AS count FROM board_visitor_operations').get().count, 2);
    } finally { saved.close(); }
    // The feature remains absent and all old operations continue on their original generation.
    assert.equal(snapshot(classic).contribution.stickyAppearance, undefined);
    assert.throws(() => visitorNoteOperation({ id: randomUUID(), kind: 'update', objectId: f.note.id,
      expectedCreatedRevision: f.created.createdRevision, expected: { tags: [] }, patch: { tags: ['Atelier'] } }));
    const moved = write(classic, { id: randomUUID(), kind: 'update', objectId: f.note.id,
      expectedCreatedRevision: f.created.createdRevision, expected: { x: 0, y: 0 }, patch: { x: 150, y: 0 } });
    assert.equal(snapshot(first).contribution.history.undo, moved.operationId);
    assert.equal(historyRows(db, f.author).length, 0);
  });
});

test('a live bridge lazily recognizes a seeded V13 stack and keeps old undo, redo and generations on that stack', async t => {
  const f = await fixture(t);
  const { db, first, second, author, snapshot, state, write, note, created, edited } = f;
  assert.equal(installVisitorHistoryV13Migration(db), true);
  f.seedV13();
  const move = { id: randomUUID(), kind: 'update', objectId: note.id,
    expectedCreatedRevision: created.createdRevision, expected: { x: 0, y: 0 }, patch: { x: 70, y: 10 } };
  const moved = write(first, move);
  assert.equal(write(second, move).duplicate, true);
  assert.equal(snapshot(second).contribution.history.undo, moved.operationId);
  assert.equal(installFacilitatorV3Migration(db), true);
  assert.equal(first.isDatabaseReady(), true);
  assert.equal(second.isDatabaseReady(), true);
  assert.equal(second.facilitatorLockV3PlacementSupported(), true);
  const reopened = f.openStore();
  const action = (store, kind, targetOperationId) => write(store, { id: randomUUID(), kind, targetOperationId });
  action(first, 'undo', moved.operationId);
  action(second, 'undo', edited.operationId);
  action(reopened, 'undo', created.operationId);
  assert.deepEqual(state(first).objects, []);
  const restored = action(second, 'redo', created.operationId);
  action(first, 'redo', edited.operationId);
  action(reopened, 'redo', moved.operationId);
  assert.deepEqual(state(first).objects, [{ ...note, text: 'Suite', x: 70, y: 10 }]);
  assert.equal(snapshot(second).contribution.history.undo, moved.operationId);
  const rows = historyRows(db, author);
  assert.equal(rows.length, 3);
  assert.ok(rows.every(row => row.generation === restored.createdRevision && row.undo_revision === null));
  const markers = db.prepare("SELECT json_extract(payload, '$.visitorHistoryVersion') AS marker FROM board_visitor_operations WHERE author_id = ? ORDER BY revision").all(author);
  assert.deepEqual(markers.map(row => row.marker), [null, null, 13, 13, 13, 13, 13, 13, 13]);
  assert.equal(db.prepare('SELECT count(*) AS count FROM board_visitor_note_history_v5 WHERE author_id = ?').get(author).count, 2);
});

test('V13 migration rejects unknown schemas and processes that skip a physical transition', async t => {
  const f = await fixture(t);
  const initial = schemaVersion(f.db);
  f.db.exec('CREATE TABLE unexpected (id INTEGER)');
  assert.throws(() => installVisitorHistoryV13Migration(f.db), incompatible);
  assert.equal(schemaVersion(f.db), initial + 1);
  assert.equal(f.first.isDatabaseReady(), false);
  const other = await fixture(t);
  installVisitorHistoryV13Migration(other.db);
  installFacilitatorV3Migration(other.db);
  assert.equal(other.first.isDatabaseReady(), false);
  assert.equal(other.openStore().isDatabaseReady(), true);
  other.db.exec(`DROP TRIGGER ${visitorHistoryV13Trigger}`);
  assert.throws(() => other.openStore(), incompatible);
  assert.throws(() => other.openStore(createStore, false), incompatible);
});

const previousStorePath = process.env.MONAPP_VISITOR_HISTORY_V13_PREVIOUS_STORE;
test('exact previous rolling reader is refused and previous classic writer cannot corrupt a V13 stack', { skip: !previousStorePath }, async t => {
  const { createStore: previous } = await import(pathToFileURL(previousStorePath).href);
  const f = await fixture(t);
  const { first, second, db, write, note, created, snapshot, author, state } = f;
  installVisitorHistoryV13Migration(db);
  f.seedV13();
  const move = { id: randomUUID(), kind: 'update', objectId: note.id,
    expectedCreatedRevision: created.createdRevision, expected: { x: 0, y: 0 }, patch: { x: 10, y: 20 } };
  const moved = write(first, move);
  assert.throws(() => f.openStore(previous), incompatible);
  const old = f.openStore(previous, false);
  assert.equal(old.isDatabaseReady(), true);
  const before = state(second);
  const history = historyRows(db, author);
  const legacyEdit = { id: randomUUID(), kind: 'update', objectId: note.id, expectedCreatedRevision: created.createdRevision,
    expected: { text: 'Suite' }, patch: { text: 'Ancien serveur' } };
  assert.throws(() => write(old, legacyEdit), /monapp_visitor_history_v13/);
  assert.deepEqual(state(second).objects, before.objects);
  assert.equal(state(second).revision, before.revision);
  assert.deepEqual(historyRows(db, author), history);
  assert.equal(snapshot(second).contribution.history.undo, moved.operationId);
  assert.equal(db.prepare('SELECT 1 FROM board_visitor_operations WHERE operation_id = ?').get(legacyEdit.id), undefined);
  const accepted = write(second, legacyEdit);
  assert.equal(snapshot(first).contribution.history.undo, accepted.operationId);
  // The receipt marker continues to fence legacy writes even if the V13 history rows were damaged.
  db.prepare(`DELETE FROM ${visitorHistoryV13Table} WHERE author_id = ?`).run(author);
  const after = state(second);
  const later = { ...legacyEdit, id: randomUUID(), expected: { text: 'Ancien serveur' }, patch: { text: 'Tentative' } };
  assert.throws(() => write(old, later), /monapp_visitor_history_v13/);
  assert.throws(() => write(second, later), /monapp_visitor_history_v13/);
  assert.deepEqual(state(second).objects, after.objects);
  assert.equal(state(second).revision, after.revision);
});
