import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { archiveRecoveryWindow } from '../../server/board-archive.mjs';
import { createStore } from '../../server/store.mjs';
import { checkClassificationRollback } from '../../scripts/check-classification-rollback.mjs';

const script = fileURLToPath(new URL('../../scripts/check-classification-rollback.mjs', import.meta.url));
const now = Date.UTC(2026, 11, 1);
const scope = 'release-before-automatic-classification';

function file(t) {
  const directory = mkdtempSync(join(tmpdir(), 'monapp-classification-rollback-'));
  const path = join(directory, 'fixture.sqlite');
  t.after(() => {
    for (const suffix of ['', '-wal', '-shm', '-journal']) rmSync(path + suffix, { force: true });
    rmdirSync(directory);
  });
  return path;
}

function write(path, apply) {
  const db = new DatabaseSync(path);
  try {
    db.exec('BEGIN IMMEDIATE');
    apply(db);
    db.exec('COMMIT');
  } finally {
    db.close();
  }
}

function fixture(t) {
  const path = file(t);
  createStore(path).close();
  write(path, (db) => db.exec(`
    INSERT INTO users (id, name, email, password_hash) VALUES
      ('synthetic-owner', 'Propriétaire de recette', 'owner@example.test', 'unused'),
      ('synthetic-other-owner', 'Autre propriétaire', 'other@example.test', 'unused');
    INSERT INTO organizations (id, name) VALUES ('synthetic-org', 'Organisation de recette');
    INSERT INTO organization_members (organization_id, user_id, role) VALUES ('synthetic-org', 'synthetic-owner', 'owner');
  `));
  return path;
}

function addBoard(db, id, { archived = 0, archivedAt, archiveOwner = 'synthetic-owner', floor = null } = {}) {
  db.prepare(`INSERT INTO boards (id, name, owner_id, created_at, updated_at, thumbnail_color, archived)
    VALUES (?, 'Tableau de recette', 'synthetic-owner', '2026-04-19T00:00:00Z', '2026-04-19T00:00:00Z', '#202020', ?)`)
    .run(id, archived);
  db.prepare("INSERT INTO organization_boards (board_id, organization_id) VALUES (?, 'synthetic-org')").run(id);
  db.prepare("INSERT INTO board_automatic_classifications (board_id, organization_id, base_label_id) VALUES (?, 'synthetic-org', ?)")
    .run(id, floor);
  if (archivedAt !== undefined) db.prepare('INSERT INTO board_archive_dates VALUES (?, ?, ?)').run(id, archiveOwner, archivedAt);
}

function expected(enabledAutomationPolicies, activeOrRecoverableAutomaticAssignments) {
  return { scope, safe: enabledAutomationPolicies === 0 && activeOrRecoverableAutomaticAssignments === 0,
    counts: { enabledAutomationPolicies, activeOrRecoverableAutomaticAssignments } };
}

function run(...args) {
  const result = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', windowsHide: true });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  return { status: result.status, report: JSON.parse(result.stdout), stdout: result.stdout };
}

test('blocks a published enabled policy and ignores a draft enable or disable', (t) => {
  const path = fixture(t);
  write(path, (db) => db.exec("INSERT INTO organization_classification_automation VALUES ('synthetic-org', 1, 0, 0, 1)"));
  assert.deepEqual(checkClassificationRollback(path, now), expected(0, 0));
  write(path, (db) => db.exec("UPDATE organization_classification_automation SET version = 3, published_version = 1, enabled = 1, draft_enabled = 0"));
  const before = readFileSync(path);

  const { status, report, stdout } = run('--db', path);
  assert.equal(status, 1);
  assert.deepEqual(report, expected(1, 0));
  assert.doesNotMatch(stdout, /synthetic-org|Propriétaire|fixture\.sqlite/u);
  assert.deepEqual(readFileSync(path), before);
});

test('blocks live automatic assignments after policy disable, including a null floor', (t) => {
  const path = fixture(t);
  write(path, (db) => {
    db.exec("INSERT INTO organization_classification_automation VALUES ('synthetic-org', 4, 2, 0, NULL)");
    addBoard(db, 'active-protected', { floor: 'niveau-restreint' });
    addBoard(db, 'active-null');
  });
  assert.deepEqual(checkClassificationRollback(path, now), expected(0, 2));
  write(path, (db) => db.exec("DELETE FROM board_automatic_classifications WHERE board_id = 'active-protected'"));
  assert.deepEqual(checkClassificationRollback(path, now), expected(0, 1));
  write(path, (db) => db.exec('DELETE FROM board_automatic_classifications'));
  assert.deepEqual(checkClassificationRollback(path, now), expected(0, 0));
});

test('expires archives at exactly ninety days and retains uncertain archive records', (t) => {
  const path = fixture(t);
  const boundary = now - archiveRecoveryWindow;
  write(path, (db) => {
    addBoard(db, 'archive-boundary', { archived: 1, archivedAt: boundary });
    addBoard(db, 'archive-expired', { archived: 1, archivedAt: boundary - 1 });
  });
  assert.deepEqual(checkClassificationRollback(path, now), expected(0, 0));
  write(path, (db) => {
    addBoard(db, 'archive-recoverable', { archived: 1, archivedAt: boundary + 1 });
    addBoard(db, 'archive-missing-date', { archived: 1 });
    addBoard(db, 'archive-future', { archived: 1, archivedAt: now + 1 });
    addBoard(db, 'archive-inconsistent-owner', { archived: 1, archivedAt: boundary, archiveOwner: 'synthetic-other-owner' });
  });
  assert.deepEqual(checkClassificationRollback(path, now), expected(0, 4));
  assert.deepEqual(checkClassificationRollback(path, now + 1), expected(0, 3));
});

test('accepts MonApp schema before automation with ordinary board classifications', (t) => {
  const path = fixture(t);
  write(path, (db) => {
    addBoard(db, 'existing-board');
    db.exec(`
      INSERT INTO board_classifications VALUES ('existing-board', 'synthetic-org', 1, 'niveau-restreint');
      DROP TABLE board_automatic_classifications;
      DROP TABLE board_classification_manual_overrides;
      DROP TABLE organization_classification_automation;
    `);
  });
  assert.deepEqual(checkClassificationRollback(path, now), expected(0, 0));
  const { status, report } = run('--db', path);
  assert.equal(status, 0);
  assert.deepEqual(report, expected(0, 0));
});

test('fails closed for partial schema, another SQLite database, and missing arguments or files', (t) => {
  const malformed = { scope, safe: false, error: 'invalid_or_unreadable_database' };
  const partial = fixture(t);
  write(partial, (db) => db.exec('DROP TABLE board_automatic_classifications'));
  assert.throws(() => checkClassificationRollback(partial, now), /Table MonApp absente/u);

  const unrelated = file(t);
  write(unrelated, (db) => db.exec('CREATE TABLE another_application (id TEXT PRIMARY KEY)'));
  const unrelatedResult = run('--db', unrelated);
  assert.equal(unrelatedResult.status, 1);
  assert.deepEqual(unrelatedResult.report, malformed);

  const missing = file(t);
  const missingResult = run('--db', missing);
  assert.equal(missingResult.status, 1);
  assert.deepEqual(missingResult.report, malformed);
  assert.equal(existsSync(missing), false);

  const ambiguous = run('--db', partial, '--db', missing);
  assert.equal(ambiguous.status, 1);
  assert.deepEqual(ambiguous.report, { scope, safe: false, error: 'database_argument_required' });
});
