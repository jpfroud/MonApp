import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { createStore, inspectFacilitatorV3Migration, inspectVisitorHistoryV13Migration, installFacilitatorV3Migration, installVisitorHistoryV13Migration } from '../../server/store.mjs';
import { migrateVisitorHistoryV13 } from '../../scripts/migrate-visitor-history-v13.mjs';
import { migrateFacilitatorLockV3 } from '../../scripts/migrate-facilitator-lock-v3.mjs';
import { stickyTagLimit } from '../../server/sticky-tags.mjs';
import { visitorNoteOperation } from '../../server/visitor-note-operations.mjs';
import { visitorSessionHash } from '../../server/visitor-links.mjs';
import { visitorHistoryV13Table, visitorHistoryV13Trigger } from '../../server/visitor-note-history.mjs';
import { organizationSsoPolicySchema } from '../../server/organization-sso-policy.mjs';
import { temporaryDatabase } from './support.mjs';

const attestation = { legacyDrained: true, rollbackReady: true };
const incompatible = { code: 'rolling_schema_incompatible' };
const options = { visitorLinksEnabled: true, visitorContributionEnabled: true, visitorHistoryV13StylesEnabled: true };
const loadStore = async path => path ? (await import(pathToFileURL(path).href)).createStore : createStore;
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
  const openStore = (create = createStore, rolling = true, styles = configured.visitorHistoryV13StylesEnabled) =>
    open(path => create(path, {}, {}, undefined, { ...configured, rolling, visitorHistoryV13StylesEnabled: styles }));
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
  const previousRolling = f.openStore(previous);
  assert.equal(previousRolling.isDatabaseReady(), true);
  assert.deepEqual(snapshot(previousRolling).objects, snapshot(first).objects);
  assert.equal(snapshot(previousRolling).contribution.history.undo, f.edited.operationId);
  installVisitorHistoryV13Migration(db);
  assert.equal(previousRolling.isDatabaseReady(), false);
  assert.equal(first.isDatabaseReady(), true);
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

function seedAppearanceAction(f, before, after, field = 'tags') {
  const { db, note, author, board, first } = f;
  const current = f.state(first);
  const revision = current.revision + 1;
  const id = randomUUID();
  const time = new Date().toISOString();
  const source = current.objects.find(object => object.id === note.id);
  const next = { ...source, [field]: after };
  if (after === null) delete next[field];
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('UPDATE board_objects SET payload = ? WHERE board_id = ? AND id = ?').run(JSON.stringify(next), board.id, note.id);
    db.prepare('UPDATE boards SET revision = ?, updated_at = ? WHERE id = ?').run(revision, time, board.id);
    const payload = { id, kind: 'update', objectId: note.id, patch: { [field]: after }, visitorHistoryVersion: 13, visitorStickyAppearanceField: field };
    db.prepare(`INSERT INTO board_visitor_operations (board_id, revision, author_id, operation_id, request_digest, object_id, created_revision, payload, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(board.id, revision, author, id, 'fixture', note.id, f.created.createdRevision, JSON.stringify(payload), time);
    db.prepare(`INSERT INTO ${visitorHistoryV13Table} (board_id, author_id, original_revision, object_id, generation, before)
      VALUES (?, ?, ?, ?, ?, ?)`).run(board.id, author, revision, note.id, f.created.createdRevision, JSON.stringify({ [field]: before }));
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return { id, revision };
}

function writeTagHistory(f, store, kind, target, requestId = randomUUID()) {
  const input = { id: requestId, kind, targetOperationId: target, stickyAppearanceField: 'tags' };
  const request = visitorNoteOperation(input, ...Array(9).fill(false), true);
  const [state] = store.visitorLinks.liveStates([f.actor]);
  return store.visitorLinks.writeNote(f.actor.sessionHash, f.actor.linkId, request, state.scope).receipt;
}

function tagSnapshot(f, store, capabilities = { stickyTagsHistory: true }) {
  return store.visitorLinks.projectionSnapshot(f.actor.sessionHash, f.actor.linkId, capabilities);
}

test('a tags-history bridge restores exact absence, exposes only negotiated heads and deduplicates compensation', async t => {
  const f = await fixture(t);
  installVisitorHistoryV13Migration(f.db);
  f.seedV13();
  const tags = ['Priorité', 'Budget'];
  const action = seedAppearanceAction(f, null, tags);
  const { first, second, note, owner, board } = f;
  const initial = tagSnapshot(f, first);
  assert.deepEqual(initial.snapshot.objects[0].tags, tags);
  assert.equal(initial.snapshot.contribution.history.undo, action.id);
  assert.deepEqual(initial.snapshot.contribution.stickyTagsHistory.history, { undo: true, redo: false });
  const legacy = tagSnapshot(f, second, {});
  assert.equal(legacy.snapshot.contribution.history.undo, null);
  assert.equal(legacy.snapshot.contribution.stickyTagsHistory, undefined);
  assert.throws(() => f.write(second, { id: randomUUID(), kind: 'undo', targetOperationId: action.id }), { code: 'visitor_history_unavailable' });
  assert.throws(() => visitorNoteOperation({ id: randomUUID(), kind: 'update', objectId: note.id, stickyAppearanceField: 'tags',
    expectedCreatedRevision: f.created.createdRevision, expected: { tags }, patch: { tags: ['Interdit'] } }, ...Array(9).fill(false), true));
  assert.throws(() => visitorNoteOperation({ id: randomUUID(), kind: 'undo', targetOperationId: action.id, stickyAppearanceField: 'tags' }));
  const scope = f.state(first).draftScope;
  first.applyOperation(board.id, owner.id, { id: randomUUID(), kind: 'update', objectId: note.id, patch: { x: 17 } }, scope);
  const requestId = randomUUID();
  const undone = writeTagHistory(f, second, 'undo', action.id, requestId);
  assert.equal(writeTagHistory(f, first, 'undo', action.id, requestId).duplicate, true);
  assert.equal(Object.hasOwn(f.state(first).objects[0], 'tags'), false);
  assert.equal(f.state(first).objects[0].x, 17);
  const after = tagSnapshot(f, first);
  assert.equal(after.snapshot.contribution.history.undo, f.edited.operationId);
  assert.deepEqual(after.snapshot.contribution.stickyTagsHistory.history, { undo: false, redo: true });
  assert.equal(first.visitorLinks.projectionDelta(f.actor.sessionHash, f.actor.linkId, { stickyTagsHistory: true }, initial.basis).kind, 'refresh');
  const legacyAfter = tagSnapshot(f, first, {});
  assert.equal(legacyAfter.snapshot.contribution.history.redo, null);
  assert.equal(legacyAfter.snapshot.contribution.history.undo, f.edited.operationId);
  const restored = writeTagHistory(f, second, 'redo', action.id);
  assert.ok(restored.revision > undone.revision);
  assert.deepEqual(f.state(first).objects[0].tags, tags);
  // Compatible operations continue above the tagged action and update its heads through deltas.
  const initialForMove = tagSnapshot(f, first);
  const moved = f.write(second, { id: randomUUID(), kind: 'update', objectId: note.id, expectedCreatedRevision: f.created.createdRevision,
    expected: { x: 17, y: 0 }, patch: { x: 25, y: 0 } });
  const delta = first.visitorLinks.projectionDelta(f.actor.sessionHash, f.actor.linkId, { stickyTagsHistory: true }, initialForMove.basis);
  assert.equal(delta.kind, 'delta');
  assert.equal(delta.projection.history.undo, moved.operationId);
  assert.deepEqual(delta.projection.stickyTagsHistory, { undo: false, redo: false });
  f.write(first, { id: randomUUID(), kind: 'undo', targetOperationId: moved.operationId });
  assert.equal(tagSnapshot(f, second).snapshot.contribution.history.undo, action.id);
  const receipt = f.db.prepare('SELECT payload FROM board_visitor_operations WHERE operation_id = ?').get(restored.operationId);
  assert.equal(JSON.parse(receipt.payload).visitorStickyAppearanceField, 'tags');
  assert.equal(JSON.parse(receipt.payload).visitorHistoryVersion, 13);
});

test('a tags-history bridge replays a confirmed placement without enabling any new placement', async t => {
  const f = await fixture(t);
  installVisitorHistoryV13Migration(f.db);
  f.seedV13();
  const action = seedAppearanceAction(f, null, ['Priorité']);
  const input = { id: action.id, kind: 'update', objectId: f.note.id, expectedCreatedRevision: f.created.createdRevision,
    stickyAppearanceField: 'tags', expected: { tags: null }, patch: { tags: ['Priorité'] } };
  const request = visitorNoteOperation(input, ...Array(9).fill(false), true, true);
  // A synthetic receipt uses the same canonical command digest as the later placement binary.
  const digest = createHash('sha256').update('monapp:visitor:note-operation:').update(JSON.stringify(request)).digest('hex');
  f.db.prepare('UPDATE board_visitor_operations SET request_digest = ? WHERE operation_id = ?').run(digest, action.id);
  const bridge = await loadStore(process.env.MONAPP_VISITOR_TAGS_BRIDGE_STORE);
  const old = f.openStore(bridge, true, false);
  const scope = old.visitorLinks.liveStates([f.actor])[0].scope;
  const replay = command => old.visitorLinks.writeNote(f.actor.sessionHash, f.actor.linkId, command, scope);
  const before = f.state(f.first);
  const recovered = replay(request);
  assert.deepEqual(recovered.receipt, { operationId: action.id, objectId: f.note.id, createdRevision: f.created.createdRevision,
    revision: action.revision, duplicate: true });
  assert.equal(recovered.commit, undefined);
  assert.throws(() => replay({ ...request, patch: { tags: ['Autre'] } }), { code: 'visitor_operation_conflict' });
  assert.throws(() => replay({ ...request, id: randomUUID() }), { code: 'visitor_note_tags_unavailable' });
  assert.throws(() => old.visitorLinks.writeNote(f.actor.sessionHash, f.actor.linkId, request, 'other-scope'));
  assert.equal(tagSnapshot(f, old, { stickyTagsHistory: true, stickyTags: true }).snapshot.contribution.stickyTags, undefined);
  assert.equal(f.state(f.first).revision, before.revision);
  assert.deepEqual(f.state(f.first).objects, before.objects);
});

test('a tags-history bridge preserves empty arrays, refuses protected targets and detects intervening field writes', async t => {
  const f = await fixture(t);
  installVisitorHistoryV13Migration(f.db);
  f.seedV13();
  const { first, second, note, owner, board } = f;
  const emptying = seedAppearanceAction(f, null, []);
  const added = seedAppearanceAction(f, [], ['Décisions']);
  const scope = f.state(first).draftScope;
  const guard = patch => first.applyOperation(board.id, owner.id, { id: randomUUID(), kind: 'update', objectId: note.id, patch }, scope);
  guard({ locked: true });
  assert.throws(() => writeTagHistory(f, second, 'undo', added.id), { code: 'visitor_note_tags_unavailable' });
  assert.equal(tagSnapshot(f, first).snapshot.contribution.history.undo, added.id);
  guard({ locked: false });
  writeTagHistory(f, second, 'undo', added.id);
  assert.deepEqual(f.state(first).objects[0].tags, []);
  writeTagHistory(f, first, 'undo', emptying.id);
  assert.equal(Object.hasOwn(f.state(second).objects[0], 'tags'), false);
  writeTagHistory(f, second, 'redo', emptying.id);
  assert.deepEqual(f.state(first).objects[0].tags, []);
  writeTagHistory(f, first, 'redo', added.id);
  assert.deepEqual(f.state(first).objects[0].tags, ['Décisions']);
  first.applyOperation(board.id, owner.id, { id: randomUUID(), kind: 'update', objectId: note.id,
    expectedTags: ['Décisions'], patch: { tags: ['Autre'] } }, scope);
  first.applyOperation(board.id, owner.id, { id: randomUUID(), kind: 'update', objectId: note.id,
    expectedTags: ['Autre'], patch: { tags: ['Décisions'] } }, scope);
  const before = f.state(second);
  assert.throws(() => writeTagHistory(f, second, 'undo', added.id), { code: 'visitor_history_conflict' });
  assert.deepEqual(f.state(first).objects, before.objects);
  assert.equal(f.state(first).revision, before.revision);
  assert.notEqual(tagSnapshot(f, first).snapshot.contribution.history.undo, added.id);
});

test('tags history keeps exact values when removal and recovery rebind the note generation', async t => {
  const f = await fixture(t);
  installVisitorHistoryV13Migration(f.db);
  f.seedV13();
  const action = seedAppearanceAction(f, null, ['Décisions']);
  const writeRemoval = input => {
    const request = visitorNoteOperation(input, false, false, false, false, false, true);
    const [state] = f.first.visitorLinks.liveStates([f.actor]);
    return f.first.visitorLinks.writeNote(f.actor.sessionHash, f.actor.linkId, request, state.scope).receipt;
  };
  const removed = writeRemoval({ id: randomUUID(), kind: 'delete', objectId: f.note.id,
    expectedCreatedRevision: f.created.createdRevision, observedRevision: action.revision });
  assert.deepEqual(f.state(f.second).objects, []);
  const restored = writeRemoval({ id: randomUUID(), kind: 'undo', targetOperationId: removed.operationId, removeNote: true });
  assert.ok(restored.createdRevision > f.created.createdRevision);
  assert.deepEqual(f.state(f.second).objects[0].tags, ['Décisions']);
  const rebound = historyRows(f.db, f.author).find(row => row.original_revision === action.revision);
  assert.equal(rebound.generation, restored.createdRevision);
  writeTagHistory(f, f.second, 'undo', action.id);
  assert.equal(Object.hasOwn(f.state(f.first).objects[0], 'tags'), false);
  writeTagHistory(f, f.first, 'redo', action.id);
  assert.deepEqual(f.state(f.second).objects[0].tags, ['Décisions']);
});

const exactTagsBridgePath = process.env.MONAPP_VISITOR_TAGS_BRIDGE_STORE;
test('new tags writes import the old stack and survive an exact tags bridge handover and backup', async t => {
  const bridge = await loadStore(exactTagsBridgePath);
  const f = await fixture(t);
  const { first, second, note, author, created, db } = f;
  const capabilities = { stickyTagsHistory: true, stickyTags: true };
  const observe = store => tagSnapshot(f, store, capabilities).snapshot;
  const request = visitorNoteOperation({ id: randomUUID(), kind: 'update', objectId: note.id,
    expectedCreatedRevision: created.createdRevision, stickyAppearanceField: 'tags', expected: { tags: null }, patch: { tags: ['À discuter'] } },
    ...Array(9).fill(false), true, true);
  function pose(store, command = request) {
    const [state] = store.visitorLinks.liveStates([f.actor]);
    return store.visitorLinks.writeNote(f.actor.sessionHash, f.actor.linkId, command, state.scope).receipt;
  }
  assert.equal(observe(first).contribution.stickyTags, undefined);
  assert.throws(() => pose(first), { code: 'visitor_note_tags_unavailable' });
  installVisitorHistoryV13Migration(db);
  assert.equal(observe(first).contribution.stickyTags, true);
  assert.equal(observe(second).contribution.notes[0].tagsWritable, true);
  const before = f.state(first);
  const tagged = pose(first);
  assert.equal(pose(second).duplicate, true);
  assert.deepEqual(f.state(second).objects[0].tags, ['À discuter']);
  assert.equal(f.state(first).revision, before.revision + 1);
  assert.equal(historyRows(db, author).length, 3);
  const receipt = db.prepare('SELECT payload FROM board_visitor_operations WHERE operation_id = ?').get(request.id);
  assert.equal(JSON.parse(receipt.payload).visitorHistoryVersion, 13);
  assert.equal(JSON.parse(receipt.payload).visitorStickyAppearanceField, 'tags');
  const old = f.openStore(bridge, true, false);
  assert.equal(old.isDatabaseReady(), true);
  assert.equal(observe(old).contribution.stickyTags, undefined);
  assert.equal(observe(old).contribution.notes[0].tagsWritable, undefined);
  assert.equal(observe(old).contribution.stickyTagsHistory.history.undo, true);
  assert.equal(pose(old).duplicate, true);
  assert.throws(() => pose(old, { ...request, patch: { tags: ['Autre'] } }), { code: 'visitor_operation_conflict' });
  assert.throws(() => pose(old, { ...request, id: randomUUID(), expected: { tags: ['À discuter'] }, patch: { tags: ['Interdit'] } }),
    { code: 'visitor_note_tags_unavailable' });
  writeTagHistory(f, old, 'undo', tagged.operationId);
  assert.equal(Object.hasOwn(f.state(first).objects[0], 'tags'), false);
  writeTagHistory(f, second, 'redo', tagged.operationId);
  assert.deepEqual(f.state(old).objects[0].tags, ['À discuter']);
  const backupPath = f.archive('v13-active');
  const { backupMonApp } = await import('../../scripts/backup.mjs');
  await backupMonApp(f.path, backupPath);
  const restored = bridge(backupPath, {}, {}, undefined, { ...options, visitorHistoryV13StylesEnabled: false });
  try {
    assert.deepEqual(f.state(restored).objects[0].tags, ['À discuter']);
    writeTagHistory(f, restored, 'undo', tagged.operationId);
    assert.equal(Object.hasOwn(f.state(restored).objects[0], 'tags'), false);
    writeTagHistory(f, restored, 'redo', tagged.operationId);
    assert.deepEqual(f.state(restored).objects[0].tags, ['À discuter']);
    assert.deepEqual(f.state(first).objects[0].tags, ['À discuter']);
  } finally { restored.close(); }
});

test('initial visitor tag writes compare the exact list, enforce limits and refuse locked or ineligible targets', async t => {
  const f = await fixture(t);
  installVisitorHistoryV13Migration(f.db);
  const { first, second, note, created, owner, board } = f;
  const parse = (before, after) => visitorNoteOperation({ id: randomUUID(), kind: 'update', objectId: note.id,
    expectedCreatedRevision: created.createdRevision, stickyAppearanceField: 'tags', expected: { tags: before }, patch: { tags: after } },
    ...Array(9).fill(false), true, true);
  function write(store, request) {
    const [state] = store.visitorLinks.liveStates([f.actor]);
    return store.visitorLinks.writeNote(f.actor.sessionHash, f.actor.linkId, request, state.scope).receipt;
  }
  assert.throws(() => parse(null, ['X', 'x']));
  assert.throws(() => parse(null, ['---']));
  assert.throws(() => parse(null, Array.from({ length: stickyTagLimit + 1 }, (_, i) => `Étiquette ${i}`)));
  assert.throws(() => parse(null, ['x'.repeat(33)]));
  const readBoard = first.createBoard(owner.id, 'Lecture seule');
  const readLink = first.visitorLinks.create(readBoard.id, owner.id, 60 * 60 * 1000, null, 'view');
  const { token } = first.visitorLinks.redeem(readLink.token, null);
  const reader = visitorSessionHash({ headers: { cookie: '__Host-monapp_visitor=' + token } });
  assert.throws(() => first.visitorLinks.writeNote(reader, readLink.link.id, parse(null, ['Priorité']), null),
    { code: 'visitor_read_only' });
  assert.equal(first.visitorLinks.projectionSnapshot(reader, readLink.link.id, { stickyTagsHistory: true, stickyTags: true }).snapshot.contribution, undefined);
  assert.throws(() => write(first, { ...parse(null, ['Priorité']), expectedCreatedRevision: created.createdRevision + 1 }), { code: 'object_replaced' });
  write(first, parse(null, ['Priorité']));
  const before = f.state(first);
  assert.throws(() => write(second, parse(null, ['Périmé'])), { code: 'visitor_note_changed' });
  assert.deepEqual(f.state(second).objects, before.objects);
  assert.equal(f.state(second).revision, before.revision);
  const scope = before.draftScope;
  first.applyOperation(board.id, owner.id, { id: randomUUID(), kind: 'update', objectId: note.id, patch: { locked: true } }, scope);
  assert.throws(() => write(second, parse(['Priorité'], ['Refus'])), { code: 'visitor_note_tags_unavailable' });
  assert.deepEqual(f.state(second).objects[0].tags, ['Priorité']);
  first.applyOperation(board.id, owner.id, { id: randomUUID(), kind: 'update', objectId: note.id, patch: { locked: false } }, scope);
  write(second, parse(['Priorité'], []));
  assert.deepEqual(f.state(first).objects[0].tags, []);
});

test('the stroke bridge compensates only the negotiated contour field and recovers a confirmed placement', async t => {
  const f = await fixture(t);
  const { first, second, owner, board, note, db } = f;
  installVisitorHistoryV13Migration(db);
  f.seedV13();
  const action = seedAppearanceAction(f, null, '#123456', 'stroke');
  const input = { id: action.id, kind: 'update', objectId: note.id, expectedCreatedRevision: f.created.createdRevision,
    stickyAppearanceField: 'stroke', expected: { stroke: null }, patch: { stroke: '#123456' } };
  const decode = value => visitorNoteOperation(value, ...Array(11).fill(false), true, true);
  assert.throws(() => visitorNoteOperation(input, ...Array(9).fill(false), true, true));
  const command = decode(input);
  const digest = createHash('sha256').update('monapp:visitor:note-operation:').update(JSON.stringify(command)).digest('hex');
  db.prepare('UPDATE board_visitor_operations SET request_digest = ? WHERE operation_id = ?').run(digest, action.id);
  function write(store, request) {
    const [state] = store.visitorLinks.liveStates([f.actor]);
    return store.visitorLinks.writeNote(f.actor.sessionHash, f.actor.linkId, request, state.scope).receipt;
  }
  const both = { stickyTagsHistory: true, stickyTags: true, stickyStrokeHistory: true };
  const view = (store, caps = both) => tagSnapshot(f, store, caps);
  const bridgePath = process.env.MONAPP_VISITOR_STROKE_BRIDGE_STORE;
  const bridge = f.openStore(await loadStore(bridgePath), true, false);
  assert.equal(view(first).snapshot.contribution.stickyStroke, undefined);
  assert.equal(view(first).snapshot.contribution.stickyStrokeHistory.history.undo, true);
  assert.equal(view(first, {}).snapshot.contribution.history.undo, null);
  const before = f.state(first);
  assert.equal(write(second, command).duplicate, true);
  assert.throws(() => write(bridge, { ...command, id: randomUUID() }), { code: 'visitor_note_stroke_unavailable' });
  assert.throws(() => write(second, { ...command, patch: { stroke: '#ffffff' } }), { code: 'visitor_operation_conflict' });
  assert.equal(f.state(first).revision, before.revision);
  const scope = before.draftScope;
  first.applyOperation(board.id, owner.id, { id: randomUUID(), kind: 'update', objectId: note.id, patch: { x: 41 } }, scope);
  const history = (kind, target = action.id) => decode({ id: randomUUID(), kind, targetOperationId: target, stickyAppearanceField: 'stroke' });
  write(second, history('undo'));
  assert.equal(Object.hasOwn(f.state(first).objects[0], 'stroke'), false);
  assert.equal(f.state(first).objects[0].x, 41);
  assert.equal(view(first).snapshot.contribution.stickyStrokeHistory.history.redo, true);
  write(first, history('redo'));
  assert.equal(f.state(second).objects[0].stroke, '#123456');
  first.applyOperation(board.id, owner.id, { id: randomUUID(), kind: 'update', objectId: note.id, patch: { stroke: '#ffffff' } }, scope);
  first.applyOperation(board.id, owner.id, { id: randomUUID(), kind: 'update', objectId: note.id, patch: { stroke: '#123456' } }, scope);
  assert.throws(() => write(second, history('undo')), { code: 'visitor_history_conflict' });
  assert.equal(f.state(first).objects[0].stroke, '#123456');
});

const previousStrokeStore = process.env.MONAPP_VISITOR_STROKE_PREVIOUS_STORE;
test('the previous exact tags binary masks the stroke head and keeps its compatible actions above V13', { skip: !previousStrokeStore }, async t => {
  const { createStore: previous } = await import(pathToFileURL(previousStrokeStore).href);
  const f = await fixture(t);
  installVisitorHistoryV13Migration(f.db);
  f.seedV13();
  const action = seedAppearanceAction(f, null, '#123456', 'stroke');
  const old = f.openStore(previous);
  assert.equal(old.isDatabaseReady(), true);
  assert.equal(tagSnapshot(f, old, { stickyTagsHistory: true, stickyStrokeHistory: true }).snapshot.contribution.history.undo, null);
  assert.throws(() => f.write(old, { id: randomUUID(), kind: 'undo', targetOperationId: action.id }), { code: 'visitor_history_unavailable' });
  const moved = f.write(old, { id: randomUUID(), kind: 'update', objectId: f.note.id,
    expectedCreatedRevision: f.created.createdRevision, expected: { x: 0, y: 0 }, patch: { x: 7, y: 0 } });
  assert.equal(f.snapshot(old).contribution.history.undo, moved.operationId);
  f.write(old, { id: randomUUID(), kind: 'undo', targetOperationId: moved.operationId });
  const current = tagSnapshot(f, f.first, { stickyStrokeHistory: true });
  assert.equal(current.snapshot.contribution.history.undo, action.id);
  assert.equal(current.snapshot.contribution.stickyStrokeHistory.history.undo, true);
  assert.equal(f.state(old).objects[0].stroke, '#123456');
  assert.equal(f.state(old).objects[0].x, 0);
});

const exactStrokeBridge = process.env.MONAPP_VISITOR_STROKE_BRIDGE_STORE;
test('visitor contour placement negotiates separately, checks CAS and survives the exact replay bridge and backup', async t => {
  const replayBridge = await loadStore(exactStrokeBridge);
  const f = await fixture(t);
  const { first, second, owner, board, note, created } = f;
  const caps = { stickyTagsHistory: true, stickyTags: true, stickyStrokeHistory: true, stickyStroke: true };
  const decode = value => visitorNoteOperation(value, ...Array(11).fill(false), true, true);
  const newColor = (before, after) => decode({ id: randomUUID(), kind: 'update', objectId: note.id,
    expectedCreatedRevision: created.createdRevision, stickyAppearanceField: 'stroke', expected: { stroke: before }, patch: { stroke: after } });
  function write(store, request) {
    const [state] = store.visitorLinks.liveStates([f.actor]);
    return store.visitorLinks.writeNote(f.actor.sessionHash, f.actor.linkId, request, state.scope).receipt;
  }
  assert.equal(tagSnapshot(f, first, caps).snapshot.contribution.stickyStroke, undefined);
  const initial = newColor(null, '#123456');
  assert.throws(() => write(first, initial), { code: 'visitor_note_stroke_unavailable' });
  assert.throws(() => newColor(null, 'red'));
  installVisitorHistoryV13Migration(f.db);
  const projection = tagSnapshot(f, first, caps);
  assert.equal(projection.snapshot.contribution.stickyStroke, true);
  assert.equal(projection.snapshot.contribution.notes[0].strokeWritable, true);
  const receipt = write(first, initial);
  assert.equal(write(second, initial).duplicate, true);
  assert.equal(f.state(first).objects[0].stroke, '#123456');
  assert.equal(f.state(first).objects[0].color, undefined);
  assert.throws(() => write(second, newColor(null, '#ffffff')), { code: 'visitor_note_changed' });
  const old = f.openStore(replayBridge, true, false);
  assert.equal(tagSnapshot(f, old, caps).snapshot.contribution.stickyStroke, undefined);
  assert.equal(tagSnapshot(f, old, caps).snapshot.contribution.stickyStrokeHistory.history.undo, true);
  assert.equal(write(old, initial).duplicate, true);
  assert.throws(() => write(old, newColor('#123456', '#aaaaaa')), { code: 'visitor_note_stroke_unavailable' });
  const scope = f.state(first).draftScope;
  first.applyOperation(board.id, owner.id, { id: randomUUID(), kind: 'update', objectId: note.id, patch: { locked: true } }, scope);
  assert.throws(() => write(second, newColor('#123456', '#aaaaaa')), { code: 'visitor_note_stroke_unavailable' });
  first.applyOperation(board.id, owner.id, { id: randomUUID(), kind: 'update', objectId: note.id, patch: { locked: false } }, scope);
  const backupPath = f.archive('v13-stroke-active');
  const { backupMonApp } = await import('../../scripts/backup.mjs');
  await backupMonApp(f.path, backupPath);
  const restored = replayBridge(backupPath, {}, {}, undefined, { ...options, visitorHistoryV13StylesEnabled: false });
  try {
    assert.equal(write(restored, initial).duplicate, true);
    const history = kind => decode({ id: randomUUID(), kind, targetOperationId: receipt.operationId, stickyAppearanceField: 'stroke' });
    write(restored, history('undo'));
    assert.equal(Object.hasOwn(f.state(restored).objects[0], 'stroke'), false);
    write(restored, history('redo'));
    assert.equal(f.state(restored).objects[0].stroke, '#123456');
  } finally { restored.close(); }
});

const previousWidthStore = process.env.MONAPP_VISITOR_WIDTH_PREVIOUS_STORE;
test('the border-width bridge restores implicit width, zero and a submitted receipt, while an old writer masks the head', async t => {
  const f = await fixture(t);
  const { first, second, owner, board, note, db } = f;
  installVisitorHistoryV13Migration(db);
  f.seedV13();
  const action = seedAppearanceAction(f, null, 0, 'strokeWidth');
  const input = { id: action.id, kind: 'update', objectId: note.id, expectedCreatedRevision: f.created.createdRevision,
    stickyAppearanceField: 'strokeWidth', expected: { strokeWidth: null }, patch: { strokeWidth: 0 } };
  const decode = value => visitorNoteOperation(value, ...Array(13).fill(false), true, true);
  assert.throws(() => visitorNoteOperation(input, ...Array(11).fill(false), true, true));
  assert.throws(() => decode({ ...input, patch: { strokeWidth: -1 } }));
  assert.throws(() => decode({ ...input, patch: { strokeWidth: 33 } }));
  assert.throws(() => decode({ ...input, patch: { strokeWidth: null } }));
  const command = decode(input);
  const digest = createHash('sha256').update('monapp:visitor:note-operation:').update(JSON.stringify(command)).digest('hex');
  db.prepare('UPDATE board_visitor_operations SET request_digest = ? WHERE operation_id = ?').run(digest, action.id);
  function write(store, request) {
    const [state] = store.visitorLinks.liveStates([f.actor]);
    return store.visitorLinks.writeNote(f.actor.sessionHash, f.actor.linkId, request, state.scope).receipt;
  }
  const caps = { stickyTagsHistory: true, stickyTags: true, stickyStrokeHistory: true, stickyStroke: true, stickyStrokeWidthHistory: true };
  const view = (store, options = caps) => tagSnapshot(f, store, options);
  assert.equal(view(first).snapshot.contribution.stickyStrokeWidth, undefined);
  assert.equal(view(first).snapshot.contribution.stickyStrokeWidthHistory.history.undo, true);
  assert.equal(view(first, {}).snapshot.contribution.history.undo, null);
  const before = f.state(first);
  assert.equal(write(second, command).duplicate, true);
  const bridgePath = process.env.MONAPP_VISITOR_WIDTH_BRIDGE_STORE;
  const bridge = f.openStore(await loadStore(bridgePath), true, false);
  assert.throws(() => write(bridge, { ...command, id: randomUUID() }), { code: 'visitor_note_stroke_unavailable' });
  assert.throws(() => write(second, { ...command, patch: { strokeWidth: 2 } }), { code: 'visitor_operation_conflict' });
  assert.equal(f.state(first).revision, before.revision);
  if (previousWidthStore) {
    const previous = f.openStore((await import(pathToFileURL(previousWidthStore).href)).createStore);
    assert.equal(view(previous).snapshot.contribution.history.undo, null);
    const moved = f.write(previous, { id: randomUUID(), kind: 'update', objectId: note.id, expectedCreatedRevision: f.created.createdRevision,
      expected: { x: 0, y: 0 }, patch: { x: 5, y: 0 } });
    f.write(previous, { id: randomUUID(), kind: 'undo', targetOperationId: moved.operationId });
    assert.equal(view(first).snapshot.contribution.history.undo, action.id);
  }
  const scope = f.state(first).draftScope;
  first.applyOperation(board.id, owner.id, { id: randomUUID(), kind: 'update', objectId: note.id, patch: { stroke: '#123456' } }, scope);
  const history = kind => decode({ id: randomUUID(), kind, targetOperationId: action.id, stickyAppearanceField: 'strokeWidth' });
  write(second, history('undo'));
  assert.equal(Object.hasOwn(f.state(first).objects[0], 'strokeWidth'), false);
  assert.equal(f.state(first).objects[0].stroke, '#123456');
  write(first, history('redo'));
  assert.equal(f.state(second).objects[0].strokeWidth, 0);
  first.applyOperation(board.id, owner.id, { id: randomUUID(), kind: 'update', objectId: note.id,
    expectedFrameLayout: { x: 0, y: 0, parentId: null, stickyAppearance: { w: 188, h: 160, shape: 'rounded-rectangle', strokeWidth: 0, observedRevision: f.state(first).revision } },
    patch: { strokeWidth: 3 } }, scope);
  assert.throws(() => write(second, history('undo')), { code: 'visitor_history_conflict' });
  assert.equal(f.state(first).objects[0].strokeWidth, 3);
});

const exactWidthBridge = process.env.MONAPP_VISITOR_WIDTH_BRIDGE_STORE;
test('visitor width placement compares raw prior width including zero and the exact bridge recovers and compensates', async t => {
  const replayBridge = await loadStore(exactWidthBridge);
  const f = await fixture(t);
  const { first, second, owner, board, note, created } = f;
  const caps = { stickyStrokeHistory: true, stickyStroke: true, stickyStrokeWidthHistory: true, stickyStrokeWidth: true };
  const decode = value => visitorNoteOperation(value, ...Array(13).fill(false), true, true);
  const change = (prior, width) => decode({ id: randomUUID(), kind: 'update', objectId: note.id,
    expectedCreatedRevision: created.createdRevision, stickyAppearanceField: 'strokeWidth', expected: { strokeWidth: prior }, patch: { strokeWidth: width } });
  function write(store, request) {
    const [state] = store.visitorLinks.liveStates([f.actor]);
    return store.visitorLinks.writeNote(f.actor.sessionHash, f.actor.linkId, request, state.scope).receipt;
  }
  const hide = change(null, 0);
  assert.throws(() => write(first, hide), { code: 'visitor_note_stroke_unavailable' });
  installVisitorHistoryV13Migration(f.db);
  const projection = tagSnapshot(f, first, caps).snapshot;
  assert.equal(projection.contribution.stickyStrokeWidth, true);
  assert.equal(projection.contribution.notes[0].strokeWidthWritable, true);
  const hidden = write(first, hide);
  assert.equal(f.state(first).objects[0].strokeWidth, 0);
  assert.equal(write(second, hide).duplicate, true);
  assert.throws(() => write(second, change(null, 2)), { code: 'visitor_note_changed' });
  assert.throws(() => write(second, { ...change(0, 2), expectedCreatedRevision: created.createdRevision + 1 }), { code: 'object_replaced' });
  const old = f.openStore(replayBridge, true, false);
  assert.equal(old.isDatabaseReady(), true);
  assert.equal(tagSnapshot(f, old, caps).snapshot.contribution.stickyStrokeWidth, undefined);
  assert.equal(write(old, hide).duplicate, true);
  assert.throws(() => write(old, change(0, 2)), { code: 'visitor_note_stroke_unavailable' });
  const scope = f.state(first).draftScope;
  first.applyOperation(board.id, owner.id, { id: randomUUID(), kind: 'update', objectId: note.id, patch: { locked: true } }, scope);
  assert.throws(() => write(second, change(0, 2)), { code: 'visitor_note_stroke_unavailable' });
  first.applyOperation(board.id, owner.id, { id: randomUUID(), kind: 'update', objectId: note.id, patch: { locked: false } }, scope);
  const history = (kind, target = hidden.operationId) => decode({ id: randomUUID(), kind, targetOperationId: target, stickyAppearanceField: 'strokeWidth' });
  write(old, history('undo'));
  assert.equal(Object.hasOwn(f.state(first).objects[0], 'strokeWidth'), false);
  write(second, history('redo'));
  assert.equal(f.state(first).objects[0].strokeWidth, 0);
  const widened = write(first, change(0, 2.5));
  assert.equal(f.state(second).objects[0].strokeWidth, 2.5);
  write(old, history('undo', widened.operationId));
  assert.equal(f.state(first).objects[0].strokeWidth, 0);
});

function seedShapeAction(f, before, patch) {
  const { db, note, author, board, first } = f;
  const revision = f.state(first).revision + 1;
  const source = f.state(first).objects.find(object => object.id === note.id);
  const next = { ...source, ...patch };
  const id = randomUUID();
  const time = new Date().toISOString();
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('UPDATE board_objects SET payload = ? WHERE board_id = ? AND id = ?').run(JSON.stringify(next), board.id, note.id);
    db.prepare('UPDATE boards SET revision = ?, updated_at = ? WHERE id = ?').run(revision, time, board.id);
    const payload = { id, kind: 'update', objectId: note.id, patch, visitorHistoryVersion: 13, visitorStickyAppearanceField: 'shape' };
    db.prepare(`INSERT INTO board_visitor_operations (board_id, revision, author_id, operation_id, request_digest, object_id, created_revision, payload, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(board.id, revision, author, id, 'fixture', note.id, f.created.createdRevision, JSON.stringify(payload), time);
    db.prepare(`INSERT INTO ${visitorHistoryV13Table} (board_id, author_id, original_revision, object_id, generation, before)
      VALUES (?, ?, ?, ?, ?, ?)`).run(board.id, author, revision, note.id, f.created.createdRevision, JSON.stringify(before));
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return { id, revision };
}

const previousShapeStore = process.env.MONAPP_VISITOR_SHAPE_PREVIOUS_STORE;
test('the sticky silhouette bridge restores implicit shape and dimensions and fences new placements', async t => {
  const f = await fixture(t);
  const { first, second, owner, board, note, db } = f;
  installVisitorHistoryV13Migration(db);
  f.seedV13();
  const before = { shape: null, w: 188, h: 160 };
  const round = { shape: 'ellipse', w: 160, h: 160 };
  const action = seedShapeAction(f, before, round);
  const input = { id: action.id, kind: 'update', objectId: note.id, expectedCreatedRevision: f.created.createdRevision,
    stickyAppearanceField: 'shape', expected: before, patch: round };
  const decode = value => visitorNoteOperation(value, ...Array(15).fill(false), true, true);
  assert.throws(() => visitorNoteOperation(input, ...Array(13).fill(false), true, true));
  assert.throws(() => decode({ ...input, patch: { shape: 'ellipse', w: 170, h: 160 } }));
  assert.throws(() => decode({ ...input, patch: { shape: 'triangle', w: 160, h: 160 } }));
  const command = decode(input);
  const digest = createHash('sha256').update('monapp:visitor:note-operation:').update(JSON.stringify(command)).digest('hex');
  db.prepare('UPDATE board_visitor_operations SET request_digest = ? WHERE operation_id = ?').run(digest, action.id);
  function write(store, request) {
    const [state] = store.visitorLinks.liveStates([f.actor]);
    return store.visitorLinks.writeNote(f.actor.sessionHash, f.actor.linkId, request, state.scope).receipt;
  }
  assert.equal(tagSnapshot(f, first, { stickyShapeHistory: true }).snapshot.contribution.stickyShapeHistory.history.undo, true);
  assert.equal(tagSnapshot(f, first, {}).snapshot.contribution.history.undo, null);
  const previous = previousShapeStore && f.openStore((await import(pathToFileURL(previousShapeStore).href)).createStore);
  if (previous) {
    assert.equal(tagSnapshot(f, previous, { stickyShapeHistory: true }).snapshot.contribution.history.undo, null);
    const moved = f.write(previous, { id: randomUUID(), kind: 'update', objectId: note.id, expectedCreatedRevision: f.created.createdRevision,
      expected: { x: 0, y: 0 }, patch: { x: 5, y: 0 } });
    f.write(previous, { id: randomUUID(), kind: 'undo', targetOperationId: moved.operationId });
    assert.equal(tagSnapshot(f, first, { stickyShapeHistory: true }).snapshot.contribution.history.undo, action.id);
  }
  const duplicate = write(second, command);
  assert.equal(duplicate.duplicate, true);
  assert.deepEqual(duplicate.stickyGeometry, round);
  const bridgePath = process.env.MONAPP_VISITOR_SHAPE_BRIDGE_STORE;
  const bridge = f.openStore(await loadStore(bridgePath), true, false);
  assert.throws(() => write(bridge, { ...command, id: randomUUID() }), { code: 'visitor_note_shape_unavailable' });
  assert.throws(() => write(second, { ...command, patch: { shape: 'rounded-rectangle', w: 160, h: 160 } }), { code: 'visitor_operation_conflict' });
  const scope = f.state(first).draftScope;
  first.applyOperation(board.id, owner.id, { id: randomUUID(), kind: 'update', objectId: note.id, patch: { x: 30 } }, scope);
  const history = kind => decode({ id: randomUUID(), kind, targetOperationId: action.id, stickyAppearanceField: 'shape' });
  const undone = write(second, history('undo'));
  assert.deepEqual(undone.stickyGeometry, before);
  const restored = f.state(first).objects[0];
  assert.equal(Object.hasOwn(restored, 'shape'), false);
  assert.deepEqual({ w: restored.w, h: restored.h, x: restored.x }, { w: 188, h: 160, x: 30 });
  assert.deepEqual(write(first, history('redo')).stickyGeometry, round);
  first.applyOperation(board.id, owner.id, { id: randomUUID(), kind: 'update', objectId: note.id,
    expectedFrameLayout: { x: 30, y: 0, parentId: null, stickyAppearance: { w: 160, h: 160, shape: 'ellipse', strokeWidth: 1, observedRevision: f.state(first).revision } },
    patch: { w: 180, h: 180 } }, scope);
  assert.throws(() => write(second, history('undo')), { code: 'visitor_history_conflict' });
  assert.equal(f.state(first).objects[0].w, 180);
});

test('a later member silhouette conflicts with a previous visitor resize even if values return', async t => {
  const f = await fixture(t);
  const { first, second, owner, board, note } = f;
  installVisitorHistoryV13Migration(f.db);
  const resize = f.write(first, { id: randomUUID(), kind: 'update', objectId: note.id, expectedCreatedRevision: f.created.createdRevision,
    expected: { x: 0, y: 0, w: 188, h: 160 }, patch: { x: 0, y: 0, w: 180, h: 160 } });
  const scope = f.state(first).draftScope;
  const format = (shape, w, h, oldShape, oldW, oldH) => first.applyOperation(board.id, owner.id,
    { id: randomUUID(), kind: 'update', objectId: note.id, expectedFrameLayout: { x: 0, y: 0, parentId: null,
      stickyAppearance: { w: oldW, h: oldH, shape: oldShape, strokeWidth: 1, observedRevision: f.state(first).revision } },
      patch: { shape, w, h } }, scope);
  format('ellipse', 160, 160, 'rounded-rectangle', 180, 160);
  format('rounded-rectangle', 180, 160, 'ellipse', 160, 160);
  assert.throws(() => f.write(second, { id: randomUUID(), kind: 'undo', targetOperationId: resize.operationId }), { code: 'visitor_history_conflict' });
  assert.equal(f.state(first).objects[0].w, 180);
});

const exactShapeBridge = process.env.MONAPP_VISITOR_SHAPE_BRIDGE_STORE;
test('visitor silhouette placement is CAS checked, reports its geometry, and survives the exact replay bridge', async t => {
  const replayBridge = await loadStore(exactShapeBridge);
  const f = await fixture(t);
  const { first, second, owner, board, note, created } = f;
  const caps = { stickyShapeHistory: true, stickyShape: true };
  const decode = value => visitorNoteOperation(value, ...Array(15).fill(false), true, true);
  const format = (expected, patch) => decode({ id: randomUUID(), kind: 'update', objectId: note.id,
    expectedCreatedRevision: created.createdRevision, stickyAppearanceField: 'shape', expected, patch });
  function write(store, request) {
    const [state] = store.visitorLinks.liveStates([f.actor]);
    return store.visitorLinks.writeNote(f.actor.sessionHash, f.actor.linkId, request, state.scope).receipt;
  }
  const rectangle = { shape: null, w: 188, h: 160 };
  const round = { shape: 'ellipse', w: 160, h: 160 };
  const square = { shape: 'rounded-rectangle', w: 160, h: 160 };
  const change = format(rectangle, round);
  assert.throws(() => write(first, change), { code: 'visitor_note_shape_unavailable' });
  assert.throws(() => format(rectangle, { shape: 'ellipse', w: 180, h: 160 }));
  installVisitorHistoryV13Migration(f.db);
  const projection = tagSnapshot(f, first, caps).snapshot;
  assert.equal(projection.contribution.stickyShape, true);
  assert.equal(projection.contribution.notes[0].shapeWritable, true);
  const placed = write(first, change);
  assert.deepEqual(placed.stickyGeometry, round);
  assert.deepEqual(write(second, change).stickyGeometry, round);
  assert.throws(() => write(second, format(rectangle, square)), { code: 'visitor_note_changed' });
  assert.throws(() => write(second, { ...format(round, square), expectedCreatedRevision: created.createdRevision + 1 }), { code: 'object_replaced' });
  const old = f.openStore(replayBridge, true, false);
  assert.equal(old.isDatabaseReady(), true);
  assert.equal(tagSnapshot(f, old, caps).snapshot.contribution.stickyShape, undefined);
  const repeated = write(old, change);
  assert.equal(repeated.duplicate, true);
  assert.deepEqual(repeated.stickyGeometry, round);
  assert.throws(() => write(old, format(round, square)), { code: 'visitor_note_shape_unavailable' });
  const scope = f.state(first).draftScope;
  first.applyOperation(board.id, owner.id, { id: randomUUID(), kind: 'update', objectId: note.id, patch: { locked: true } }, scope);
  assert.throws(() => write(second, format(round, square)), { code: 'visitor_note_shape_unavailable' });
  first.applyOperation(board.id, owner.id, { id: randomUUID(), kind: 'update', objectId: note.id, patch: { locked: false, x: 21 } }, scope);
  const history = (kind, target = placed.operationId) => decode({ id: randomUUID(), kind, targetOperationId: target, stickyAppearanceField: 'shape' });
  const undone = write(old, history('undo'));
  assert.deepEqual(undone.stickyGeometry, rectangle);
  assert.equal(Object.hasOwn(f.state(first).objects[0], 'shape'), false);
  assert.equal(f.state(first).objects[0].x, 21);
  assert.deepEqual(write(second, history('redo')).stickyGeometry, round);
  const squared = write(first, format(round, square));
  assert.deepEqual(squared.stickyGeometry, square);
  assert.deepEqual(write(old, history('undo', squared.operationId)).stickyGeometry, round);
});

test('one V13 package switches all new appearance writes while two replicas share receipts, history and sessions', async t => {
  const f = await fixture(t, { sso: true });
  const on = f.first;
  const off = f.openStore(createStore, true, false);
  const defaultOff = f.openStore((path, versions, archive, deleted, config) => {
    const { visitorHistoryV13StylesEnabled, ...settings } = config;
    return createStore(path, versions, archive, deleted, settings);
  });
  const capabilities = { stickyTagsHistory: true, stickyTags: true, stickyStrokeHistory: true, stickyStroke: true,
    stickyStrokeWidthHistory: true, stickyStrokeWidth: true, stickyShapeHistory: true, stickyShape: true };
  const decode = input => visitorNoteOperation(input, ...Array(9).fill(false), ...Array(8).fill(true));
  const command = (field, expected, patch) => decode({ id: randomUUID(), kind: 'update', objectId: f.note.id,
    expectedCreatedRevision: f.created.createdRevision, stickyAppearanceField: field, expected, patch });
  const tags = command('tags', { tags: null }, { tags: ['Partage'] });
  const stroke = command('stroke', { stroke: null }, { stroke: '#123456' });
  const width = command('strokeWidth', { strokeWidth: null }, { strokeWidth: 0 });
  const shape = command('shape', { shape: null, w: 188, h: 160 }, { shape: 'ellipse', w: 160, h: 160 });
  const operations = [tags, stroke, width, shape];
  const fields = ['stickyTags', 'stickyStroke', 'stickyStrokeWidth', 'stickyShape'];
  const snapshot = store => tagSnapshot(f, store, capabilities).snapshot;
  function write(store, request) {
    const [state] = store.visitorLinks.liveStates([f.actor]);
    return store.visitorLinks.writeNote(f.actor.sessionHash, f.actor.linkId, request, state.scope).receipt;
  }
  for (const field of fields) assert.equal(snapshot(on).contribution[field], undefined);
  for (const operation of operations) assert.throws(() => write(on, operation), /indisponible/u);
  installVisitorHistoryV13Migration(f.db);
  const migratedSchema = schema(f.db);
  const migratedVersion = schemaVersion(f.db);
  assert.equal(on.isDatabaseReady(), true);
  assert.equal(off.isDatabaseReady(), true);
  assert.equal(defaultOff.isDatabaseReady(), true);
  for (const field of fields) {
    assert.equal(snapshot(on).contribution[field], true);
    assert.equal(snapshot(off).contribution[field], undefined);
    assert.equal(snapshot(defaultOff).contribution[field], undefined);
    assert.ok(snapshot(off).contribution[field + 'History']);
  }
  const starting = f.state(on).revision;
  for (const [index, operation] of operations.entries()) {
    assert.throws(() => write(off, operation), /indisponible/u);
    assert.throws(() => write(defaultOff, operation), /indisponible/u);
    assert.equal(f.state(on).revision, starting + index);
    const saved = write(on, operation);
    // Model a lost receipt from the writer and retry it on another ready replica with the feature disabled.
    assert.deepEqual(write(off, operation), { ...saved, duplicate: true });
    assert.equal(f.state(off).revision, starting + index + 1);
  }
  const styled = f.state(off).objects[0];
  assert.deepEqual({ tags: styled.tags, stroke: styled.stroke, width: styled.strokeWidth, shape: styled.shape, w: styled.w, h: styled.h },
    { tags: ['Partage'], stroke: '#123456', width: 0, shape: 'ellipse', w: 160, h: 160 });
  function history(kind, operation) {
    return decode({ id: randomUUID(), kind, targetOperationId: operation.id, stickyAppearanceField: operation.stickyAppearanceField });
  }
  for (const operation of operations.slice().reverse()) write(off, history('undo', operation));
  const restored = f.state(on).objects[0];
  for (const field of ['tags', 'stroke', 'strokeWidth', 'shape']) assert.equal(Object.hasOwn(restored, field), false);
  assert.deepEqual({ w: restored.w, h: restored.h }, { w: 188, h: 160 });
  for (const operation of operations) write(defaultOff, history('redo', operation));
  assert.deepEqual(f.state(off).objects, f.state(on).objects);
  assert.deepEqual(f.state(off).objects[0], styled);
  assert.equal(schemaVersion(f.db), migratedVersion);
  assert.deepEqual(schema(f.db), migratedSchema);
});
