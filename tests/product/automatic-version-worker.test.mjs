import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createBoardVersionCaptureExecutor } from '../../server/board-version-capture.mjs';
import { createStore } from '../../server/store.mjs';
import { serializeTableText } from '../../server/table-text.mjs';
import { temporaryDatabase } from './support.mjs';

const hour = 60 * 60_000;
const grid = { id: 'budget', type: 'table', x: 0, y: 0, w: 320, h: 240,
  text: serializeTableText([['Lot', 'Coût'], ['Prototype', '12,5']]) };
const fields = [{ id: randomUUID(), kind: 'text' }, { id: randomUUID(), kind: 'decimal' }];
const nextFields = [fields[0], { ...fields[1], kind: 'text' }];
const archive = layout => [{ objectId: grid.id, fields: layout }];

async function fixture(t) {
  const database = await temporaryDatabase();
  let time = Date.now();
  const store = createStore(database.path, { now: () => time });
  const executor = createBoardVersionCaptureExecutor(database.path);
  t.after(async () => {
    try { await executor.close(); }
    finally {
      try { store.close(); }
      finally { await database.close(); }
    }
  });
  const owner = store.createUser('Propriétaire de recette', `${randomUUID()}@example.test`, 'fixture');
  const board = store.importBoard(owner.id, 'Capture automatique', [grid], { tableFields: archive(fields) });
  function commit(body) {
    const { draftScope } = store.snapshot(board.id, owner.id, { metadataOnly: true });
    return store.applyOperation(board.id, owner.id, { id: randomUUID(), ...body }, draftScope);
  }
  function addNote(name) {
    return commit({ kind: 'create', object: { id: randomUUID(), type: 'sticky', text: name, x: 400, y: 200, w: 120, h: 100 } });
  }
  function claim(options) {
    return store.versions.claimAutomatic(board.id, time, options);
  }
  function read(claimed, options) {
    assert.ok(executor.automaticAvailable(), 'the worker accepts one automatic flight only when idle');
    return executor.captureAutomatic(board.id, claimed.anchor, { byteBudget: claimed.byteBudget, ...options });
  }
  return { database, store, executor, owner, board, commit, addNote, claim, read, now: () => time,
    advance: milliseconds => { time += milliseconds; } };
}

test('an automatic worker publishes its pinned typed revision and schedules edits that follow it', { timeout: 12_000 }, async t => {
  const f = await fixture(t);
  const { store, board, owner } = f;
  assert.equal(f.addNote('Première édition').revision, 1);
  f.advance(hour + 100);
  const first = f.claim();
  assert.ok(first);
  assert.equal(f.claim(), undefined);
  const pending = f.read(first);
  assert.equal(f.executor.automaticAvailable(), false);
  const captured = await pending;
  assert.equal(captured.revision, 1);
  assert.deepEqual(JSON.parse(captured.tableFields), archive(fields));

  const expectedTableFields = store.readTableFields(board.id, owner.id, grid.id);
  assert.equal(f.commit({ kind: 'update', objectId: grid.id, expectedText: grid.text, expectedTableFields,
    patch: { text: grid.text, tableFields: nextFields } }).revision, 2);
  assert.deepEqual([...store.versions.saveAutomaticCapture(board.id, f.now(), first.anchor, captured)], [board.id]);
  assert.equal(f.claim(), undefined);
  assert.equal(store.versions.nextAutomatic(f.now() + hour - 1), undefined);

  const [original] = store.versions.list(board.id, owner.id);
  assert.equal(original.kind, 'automatic');
  assert.equal(original.revision, 1);
  assert.deepEqual(store.versions.preview(board.id, owner.id, original.id).tableFields, archive(fields));
  const copy = store.versions.restore(board.id, owner.id, original.id);
  const restored = store.readTableFields(copy.id, owner.id, grid.id);
  assert.ok(restored.generation < 0);
  assert.deepEqual(restored.fields, fields);
  assert.equal(store.snapshot(copy.id, owner.id).objects.find(item => item.id === grid.id).text, grid.text);

  f.advance(hour + 1);
  const second = f.claim();
  assert.ok(second);
  const newest = await f.read(second);
  assert.equal(newest.revision, 2);
  assert.deepEqual([...store.versions.saveAutomaticCapture(board.id, f.now(), second.anchor, newest)], [board.id]);
  assert.equal(store.versions.nextAutomatic(f.now() + 2 * hour), undefined);
  const latest = store.versions.list(board.id, owner.id).find(version => version.revision === 2);
  assert.deepEqual(store.versions.preview(board.id, owner.id, latest.id).tableFields, archive(nextFields));
});

test('automatic capture cannot consume a recreated job with the same clock or cross an ownership round trip', { timeout: 12_000 }, async t => {
  const f = await fixture(t);
  const { store, board, owner } = f;
  const alternate = store.createUser('Successeur de recette', `${randomUUID()}@example.test`, 'fixture');
  store.grant(board.id, owner.id, alternate.email, 'editor');
  f.addNote('Travail ouvert');
  const abandoned = f.claim({ early: true });
  const older = await f.read(abandoned);
  const named = store.versions.save(board.id, owner.id, 'Version manuelle épinglée');
  assert.equal(named.revision, 1);

  f.addNote('Travail suivant, à la même heure');
  const replacement = f.claim({ early: true });
  assert.ok(replacement);
  assert.equal(replacement.anchor.dueAt, abandoned.anchor.dueAt);
  assert.notEqual(replacement.anchor.token, abandoned.anchor.token);
  assert.deepEqual([...store.versions.saveAutomaticCapture(board.id, f.now(), abandoned.anchor, older)], []);

  const captured = await f.read(replacement);
  store.transferOwnership(board.id, owner.id, alternate.id);
  store.transferOwnership(board.id, alternate.id, owner.id);
  assert.deepEqual([...store.versions.saveAutomaticCapture(board.id, f.now(), replacement.anchor, captured)], []);
  assert.deepEqual(store.versions.list(board.id, owner.id).map(version => version.id), [named.id]);

  f.advance(31_000);
  const eligible = f.claim({ early: true });
  assert.ok(eligible);
  assert.notEqual(eligible.anchor.ownershipGeneration, replacement.anchor.ownershipGeneration);
  const qualified = await f.read(eligible);
  assert.deepEqual([...store.versions.saveAutomaticCapture(board.id, f.now(), eligible.anchor, qualified)], [board.id]);
  assert.equal(store.versions.list(board.id, owner.id).filter(version => version.kind === 'automatic').length, 1);
});

test('failure to store an automatic typed layout preserves the job and rolls back its version', { timeout: 12_000 }, async t => {
  const f = await fixture(t);
  const { store, board, owner } = f;
  f.addNote('Témoin de transaction');
  const claimed = f.claim({ early: true });
  const captured = await f.read(claimed);
  const control = new DatabaseSync(f.database.path);
  try {
    control.exec(`CREATE TRIGGER fixture_auto_fields_failure BEFORE INSERT ON board_auto_version_table_fields
      BEGIN SELECT RAISE(ABORT, 'fixture auto fields'); END`);
    assert.throws(() => store.versions.saveAutomaticCapture(board.id, f.now(), claimed.anchor, captured),
      { code: 'ERR_SQLITE_ERROR' });
    assert.deepEqual(store.versions.list(board.id, owner.id), []);
    assert.equal(control.prepare('SELECT COUNT(*) AS jobs FROM board_version_jobs WHERE board_id = ?').get(board.id).jobs, 1);
    control.exec('DROP TRIGGER fixture_auto_fields_failure');
    assert.deepEqual([...store.versions.saveAutomaticCapture(board.id, f.now(), claimed.anchor, captured)], [board.id]);
    assert.deepEqual(control.prepare('PRAGMA foreign_key_check').all(), []);
  } finally { control.close(); }
});
