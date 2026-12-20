import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createStore } from '../../server/store.mjs';
import { accountColorPaletteSchema } from '../../server/account-color-palette-schema.mjs';
import { backupMonApp } from '../../scripts/backup.mjs';
import { temporaryDatabase } from './support.mjs';

const rolling = path => createStore(path, {}, {}, undefined, { rolling: true });
const incompatible = { code: 'rolling_schema_incompatible' };

async function fixture(t) {
  const database = await temporaryDatabase();
  const connections = [];
  t.after(async () => {
    try {
      for (const connection of connections.reverse()) connection.close();
    } finally { await database.close(); }
  });
  const open = connect => {
    const connection = connect(database.path);
    connections.push(connection);
    return connection;
  };
  return { path: database.path, open };
}

test('rolling requires an existing WAL database and never creates, migrates or repairs the volume', async t => {
  const { open, path } = await fixture(t);
  assert.throws(() => rolling(':memory:'), incompatible);
  assert.throws(() => rolling(path), incompatible);
  assert.equal(existsSync(path), false);
  createStore(path).close();
  const db = open(file => new DatabaseSync(file));
  db.exec('PRAGMA journal_mode = DELETE');
  assert.throws(() => rolling(path), incompatible);
  assert.equal(db.prepare('PRAGMA journal_mode').get().journal_mode, 'delete');
  db.exec('PRAGMA journal_mode = WAL; PRAGMA user_version = 1');
  assert.throws(() => rolling(path), incompatible);
  db.exec('PRAGMA user_version = 0; DROP INDEX board_invites_board');
  const before = db.prepare('PRAGMA schema_version').get();
  assert.throws(() => rolling(path), incompatible);
  assert.deepEqual(db.prepare('PRAGMA schema_version').get(), before);
  assert.equal(db.prepare("SELECT name FROM sqlite_schema WHERE name = 'board_invites_board'").get(), undefined);
});

test('rolling refuses an obsolete search index without rewriting data', async t => {
  const { open, path } = await fixture(t);
  open(createStore);
  const db = open(file => new DatabaseSync(file));
  db.exec('UPDATE library_search_state SET version = 0');
  assert.throws(() => rolling(path));
  assert.equal(db.prepare('SELECT version FROM library_search_state').get().version, 0);
});

test('two rolling connections serialize revisions and deduplicate a write retried after handover', async t => {
  const { open, path } = await fixture(t);
  createStore(path).close();
  const first = open(rolling);
  const owner = first.createUser('Recette', 'rolling@example.test', 'fixture');
  const board = first.createBoard(owner.id, 'Passage de relais');
  const { draftScope } = first.snapshot(board.id, owner.id);
  const db = open(file => new DatabaseSync(file));
  const before = db.prepare('PRAGMA data_version').get();
  const second = open(rolling);
  assert.equal(second.isDatabaseReady(), true);
  assert.deepEqual(db.prepare('PRAGMA data_version').get(), before);
  const note = text => ({ id: randomUUID(), kind: 'create',
    object: { id: randomUUID(), type: 'sticky', text, x: 400, y: 200, w: 120, h: 100 } });
  const write = (store, op) => store.applyOperation(board.id, owner.id, op, draftScope);
  const operation = note('A');
  assert.equal(write(first, operation).revision, 1);
  assert.equal(write(second, operation).duplicate, true);
  assert.equal(write(second, note('B')).revision, 2);
  assert.equal(write(first, note('C')).revision, 3);
  assert.deepEqual(second.snapshot(board.id, owner.id).objects.map(item => item.text).sort(), ['A', 'B', 'C']);
  db.exec('PRAGMA user_version = 1');
  assert.equal(first.isDatabaseReady(), false);
  assert.throws(() => write(second, note('D')), incompatible);
  db.exec('PRAGMA user_version = 0; ALTER TABLE boards ADD COLUMN future TEXT');
  assert.equal(first.isDatabaseReady(), false);
  assert.throws(() => write(second, note('D')), incompatible);
  assert.throws(() => rolling(path), incompatible);
  assert.equal(db.prepare('SELECT revision FROM boards WHERE id = ?').get(board.id).revision, 3);
});

test('readiness handles closed and in-memory standalone stores', () => {
  const store = createStore(':memory:');
  assert.equal(store.isDatabaseReady(), true);
  store.close();
  assert.equal(store.isDatabaseReady(), false);
});

test('rolling bridge recognizes only the planned single additive palette table and keeps board writes available', async t => {
  const { open, path } = await fixture(t);
  createStore(path).close();
  const db = open(file => new DatabaseSync(file));
  db.exec('DROP TABLE account_color_palettes');
  const before = db.prepare('PRAGMA schema_version').get().schema_version;
  const first = open(rolling);
  const second = open(rolling);
  assert.equal(first.isDatabaseReady(), true);
  assert.equal(second.isDatabaseReady(), true);
  assert.equal(db.prepare("SELECT name FROM sqlite_schema WHERE name = 'account_color_palettes'").get(), undefined);
  assert.equal(db.prepare('PRAGMA schema_version').get().schema_version, before);

  const account = first.createUser('Recette', 'palette@example.test', 'fixture');
  const board = second.createBoard(account.id, 'Migration de recette');
  const scope = second.snapshot(board.id, account.id).draftScope;
  const op = text => ({ id: randomUUID(), kind: 'create',
    object: { id: randomUUID(), type: 'sticky', text, x: 10, y: 20, w: 120, h: 100 } });
  assert.equal(first.applyOperation(board.id, account.id, op('Avant'), scope).revision, 1);

  // Simulate the separately authorized migration after the legacy server has drained.
  db.exec(accountColorPaletteSchema);
  assert.equal(db.prepare('PRAGMA schema_version').get().schema_version, before + 1);
  assert.equal(first.isDatabaseReady(), true);
  assert.equal(second.applyOperation(board.id, account.id, op('Après'), scope).revision, 2);
  const rollback = open(rolling);
  assert.equal(rollback.isDatabaseReady(), true);
  assert.equal(rollback.snapshot(board.id, account.id).revision, 2);
  assert.equal(rollback.applyOperation(board.id, account.id, op('Retour'), scope).revision, 3);
  assert.deepEqual(first.snapshot(board.id, account.id).objects.map(note => note.text).sort(), ['Après', 'Avant', 'Retour']);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 0);

  const colors = JSON.stringify(['#abcdef']);
  db.prepare('INSERT INTO account_color_palettes (user_id, revision, colors) VALUES (?, ?, ?)').run(account.id, 1, colors);
  const backup = await temporaryDatabase();
  t.after(() => backup.close());
  await backupMonApp(path, backup.path);
  const restored = createStore(backup.path);
  try { assert.equal(restored.snapshot(board.id, account.id).revision, 3); }
  finally { restored.close(); }
  const restoredDb = new DatabaseSync(backup.path, { readOnly: true });
  try { assert.equal(restoredDb.prepare('SELECT colors FROM account_color_palettes WHERE user_id = ?').get(account.id).colors, colors); }
  finally { restoredDb.close(); }

  db.exec('DROP TABLE account_color_palettes');
  assert.equal(first.isDatabaseReady(), false);
  assert.throws(() => rollback.applyOperation(board.id, account.id, op('Interdit'), scope), incompatible);
});

test('rolling bridge refuses an imitation palette, extra DDL, or a skipped schema generation', async t => {
  const scenarios = [
    { name: 'imitation palette', sql: 'CREATE TABLE account_color_palettes (user_id TEXT PRIMARY KEY)', startup: false },
    { name: 'extra table', sql: accountColorPaletteSchema + 'CREATE TABLE future (id INTEGER)', startup: false },
    { name: 'skipped schema generations', sql: 'CREATE TABLE future (id INTEGER); DROP TABLE future;' + accountColorPaletteSchema, startup: true },
    { name: 'unsupported user_version', sql: accountColorPaletteSchema + 'PRAGMA user_version = 1;', startup: false },
  ];
  for (const { name, sql, startup } of scenarios) {
    await t.test(name, async child => {
      const { open, path } = await fixture(child);
      createStore(path).close();
      const db = open(file => new DatabaseSync(file));
      db.exec('DROP TABLE account_color_palettes');
      const before = open(rolling);
      const user = before.createUser('Recette', 'deny@example.test', 'fixture');
      const board = before.createBoard(user.id, 'Refus');
      const scope = before.snapshot(board.id, user.id).draftScope;
      const operation = { id: randomUUID(), kind: 'create', object: { id: randomUUID(), type: 'sticky', text: 'Interdit', x: 10, y: 20, w: 120, h: 100 } };
      db.exec(sql);
      assert.equal(before.isDatabaseReady(), false);
      assert.throws(() => before.applyOperation(board.id, user.id, operation, scope), incompatible);
      assert.equal(db.prepare('SELECT revision FROM boards WHERE id = ?').get(board.id).revision, 0);
      // A restarted process checks the exact physical schema, since no prior generation is known.
      if (startup) assert.equal(open(rolling).isDatabaseReady(), true);
      else assert.throws(() => rolling(path), incompatible);
    });
  }
});
