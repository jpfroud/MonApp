import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { copyFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { migrateFacilitatorLockV3 } from '../../scripts/migrate-facilitator-lock-v3.mjs';
import { createStore, inspectFacilitatorV3Migration } from '../../server/store.mjs';
import { facilitatorLockV2, facilitatorLockV3 } from '../../server/facilitator-lock-contract.mjs';
import { facilitatorLockClaimSchema, inspectFacilitatorLocks } from '../../server/facilitator-locks.mjs';
import { organizationSsoPolicySchema } from '../../server/organization-sso-policy.mjs';
import { temporaryDatabase } from './support.mjs';

const attestation = { legacyDrained: true, rollbackReady: true };
const rolling = (path, options = {}) => createStore(path, {}, {}, undefined, { ...options, rolling: true });
const version = db => db.prepare('PRAGMA schema_version').get().schema_version;

async function fixture(t, options = {}) {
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
  const store = createStore(database.path, {}, {}, undefined, options);
  const owner = store.createUser('Nora', 'v3-migration@example.test', 'fixture');
  const note = { id: randomUUID(), type: 'sticky', text: 'Consigne', x: 0, y: 0, w: 188, h: 160, locked: true };
  const rectangle = { id: randomUUID(), type: 'rect', x: 300, y: 0, w: 200, h: 120, locked: true };
  const board = store.importBoard(owner.id, 'Migration V3', [note, rectangle]);
  const scope = store.snapshot(board.id, owner.id).draftScope;
  store.close();
  const db = open(path => new DatabaseSync(path));
  const insert = db.prepare('INSERT INTO board_facilitator_locks (board_id,object_id,created_revision,token) VALUES (?,?,?,?)');
  const generation = id => db.prepare('SELECT created_revision FROM board_objects WHERE board_id = ? AND id = ?').get(board.id, id).created_revision;
  insert.run(board.id, note.id, generation(note.id), randomUUID());
  db.prepare('INSERT INTO account_color_palettes (user_id, colors, revision) VALUES (?,?,?)').run(owner.id, '["#11aa22"]', 1);
  const archive = join(dirname(database.path), 'before.sqlite');
  return { path: database.path, archive, db, open, owner, board, scope, note, rectangle, generation };
}

test('explicit V3 migration retains V2 claims, palettes and writes on two rolling connections and restores a V2 backup', async t => {
  const f = await fixture(t);
  const { db, path, archive, open, owner, board, scope, note, rectangle, generation } = f;
  const first = open(rolling);
  const second = open(rolling);
  const before = version(db);
  const claims = db.prepare('SELECT * FROM board_facilitator_locks').all();
  assert.equal(first.isDatabaseReady(), true);
  assert.equal(second.isDatabaseReady(), true);
  await assert.rejects(migrateFacilitatorLockV3(path, archive, { legacyDrained: true }), /paquet de retour/);
  assert.equal(version(db), before);
  assert.equal(existsSync(archive), false);
  assert.deepEqual(await migrateFacilitatorLockV3(path, archive, attestation), { migrated: true });
  assert.equal(version(db), before + 2);
  assert.equal(inspectFacilitatorLocks(db).contract, facilitatorLockV3);
  assert.deepEqual(db.prepare('SELECT * FROM board_facilitator_locks').all(), claims);
  assert.equal(first.isDatabaseReady(), true);
  assert.equal(second.isDatabaseReady(), true);
  assert.equal(db.prepare('SELECT colors FROM account_color_palettes WHERE user_id = ?').get(owner.id).colors, '["#11aa22"]');
  const op = { id: randomUUID(), kind: 'create', object: { id: randomUUID(), type: 'sticky', text: 'Après', x: 80, y: 80, w: 180, h: 120 } };
  assert.equal(first.applyOperation(board.id, owner.id, op, scope).revision, 1);
  assert.equal(second.applyOperation(board.id, owner.id, op, scope).duplicate, true);
  db.prepare('INSERT INTO board_facilitator_locks (board_id,object_id,created_revision,token) VALUES (?,?,?,?)')
    .run(board.id, rectangle.id, generation(rectangle.id), randomUUID());
  assert.equal(inspectFacilitatorLocks(db).requiresV3, true);
  assert.throws(() => db.prepare('UPDATE board_objects SET payload = payload WHERE board_id = ? AND id = ?').run(board.id, rectangle.id), /monapp_facilitator_lock/);
  assert.throws(() => db.prepare('DELETE FROM board_objects WHERE board_id = ? AND id = ?').run(board.id, note.id), /monapp_facilitator_lock/);
  assert.deepEqual(await migrateFacilitatorLockV3(path, archive, attestation), { migrated: false });
  assert.equal(version(db), before + 2);
  const restored = join(dirname(path), 'restored.sqlite');
  await copyFile(archive, restored);
  const saved = new DatabaseSync(archive, { readOnly: true });
  try {
    assert.equal(inspectFacilitatorV3Migration(saved, { requireWal: false }).hasV3, false);
    assert.deepEqual(saved.prepare('SELECT * FROM board_facilitator_locks').all(), claims);
    assert.equal(saved.prepare('PRAGMA journal_mode').get().journal_mode, 'delete');
  } finally { saved.close(); }
  const restoredStore = createStore(restored);
  try {
    assert.equal(restoredStore.snapshot(board.id, owner.id).objects.length, 2);
    assert.equal(restoredStore.facilitatorLockV3ReleaseSupported(), false);
  } finally { restoredStore.close(); }
});

test('the migration recognizes the exact optional SSO and audience ranking schemas', async t => {
  for (const ranking of [false, true]) await t.test(`ranking ${ranking}`, async child => {
    const { db, path, archive } = await fixture(child, { audienceQuizRankingEnabled: ranking });
    db.exec(organizationSsoPolicySchema);
    assert.equal(inspectFacilitatorV3Migration(db).hasV3, false);
    const before = version(db);
    assert.deepEqual(await migrateFacilitatorLockV3(path, archive, attestation), { migrated: true });
    assert.equal(inspectFacilitatorV3Migration(db).hasV3, true);
    assert.equal(version(db), before + 2);
  });
});

test('V3 activation refuses missing palette, non-WAL, unexpected DDL, invalid V2 claims and an occupied archive', async t => {
  const cases = [
    ['palette', f => f.db.exec('DROP TABLE account_color_palettes')],
    ['journal', f => f.db.exec('PRAGMA journal_mode = DELETE')],
    ['extra DDL', f => f.db.exec('CREATE TABLE unexpected (id INTEGER)')],
    ['invalid claim', f => {
      f.db.exec('DROP TRIGGER facilitator_lock_claim_checked');
      f.db.prepare('INSERT INTO board_facilitator_locks (board_id,object_id,created_revision,token) VALUES (?,?,?,?)')
        .run(f.board.id, f.rectangle.id, f.generation(f.rectangle.id), randomUUID());
      f.db.exec(facilitatorLockClaimSchema(facilitatorLockV2));
    }],
    ['existing archive', async f => writeFile(f.archive, 'fixture-owned', { flag: 'wx' })],
  ];
  for (const [label, mutate] of cases) await t.test(label, async child => {
    const f = await fixture(child);
    await mutate(f);
    const before = version(f.db);
    await assert.rejects(migrateFacilitatorLockV3(f.path, f.archive, attestation));
    assert.equal(version(f.db), before);
    assert.equal(f.db.prepare("SELECT sql FROM sqlite_schema WHERE name = 'facilitator_lock_claim_checked'").get().sql.includes('mindMapParentId'), false);
  });
});
