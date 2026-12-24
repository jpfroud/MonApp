import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { openDatabase, openScratchDatabase, runTransaction } from '../../server/database.mjs';

const root = new URL('../../', import.meta.url);
const gate = 'server/database.mjs';

/** Ce code s’exécute dans une autre image, publiée avant la porte ou abîmée exprès : il ne peut pas l’importer. */
const elsewhere = new Map([
  ['scripts/check-container.mjs', ['le module SQLite']],
  ['scripts/agent/preversion-essais/retour-general.mjs', ['le module SQLite']],
]);

/** Le traducteur lit le mot « begin » des déclencheurs ; il ne reçoit aucune connexion et n’exécute rien. */
const translator = 'server/postgres/dialect.mjs';

/** L’accès à PostgreSQL : il ouvre et ferme ses propres transactions, et seule la porte le charge. */
const remote = new Map([
  ['server/postgres/connection.mjs', ['une ouverture de transaction', 'une fin de transaction']],
  ['server/postgres/installation.mjs', ['une ouverture de transaction', 'une fin de transaction']],
  ['server/postgres/statements.mjs', ['une ouverture de transaction', 'une fin de transaction']], // Les reconnaît, sans rien exécuter.
]);

/**
 * SAVEPOINT reste permis à l’intérieur d’une transaction ; cet essai ne vérifie pas qu’elle est ouverte. Seul le schéma de référence en mémoire s’en passe.
 * Un BEGIN de déclencheur suit une ligne de CREATE TRIGGER ; un BEGIN de transaction ouvre une chaîne ou suit un point-virgule.
 */
const bypasses = [
  ['le module SQLite', /(?:node:|['"])sqlite['"]|\bDatabaseSync\b|better-sqlite3/u],
  ['une ouverture de transaction', /(?:['"`]|;)\s*BEGIN(?:\s+(?:IMMEDIATE|DEFERRED|EXCLUSIVE|TRANSACTION|\$\{\w+\})){0,2}\s*(?:['"`;])/iu],
  ['une fin de transaction', /(?:['"`;}]\s*(?:COMMIT|ROLLBACK)|['"`;]\s*END\s+TRANSACTION)(?:\s+TRANSACTION)?\s*['"`;]|['"`]\s*END\s*;\s*['"`]|\.exec\(['"`]\s*END\b/iu],
];
const bypassesIn = source => bypasses.filter(([, pattern]) => pattern.test(source)).map(([name]) => name);

async function sources(directory) {
  const files = await readdir(new URL(directory, root), { recursive: true });
  return files.filter(file => /\.[cm]?[jt]s$/u.test(file)).map(file => directory + file.replaceAll('\\', '/'));
}

test('no server or script file reaches the database around the gate', async () => {
  const files = [...await sources('server/'), ...await sources('scripts/')];
  assert.ok(files.length > 300 && files.includes(gate) && files.includes('scripts/backup.mjs'), 'la recherche ne voit plus les fichiers');
  const found = [];
  for (const file of files) {
    if (file === gate) continue;
    const source = await readFile(new URL(file, root), 'utf8');
    const names = bypassesIn(source);
    if (file === translator) {
      assert.deepEqual(names, ['une ouverture de transaction']);
      assert.doesNotMatch(source, /^import|\.(?:exec|prepare|query)\(\s*['"`]|\bimport\(/mu);
      continue;
    }
    if (remote.has(file)) { assert.deepEqual(names, remote.get(file), file); continue; }
    if (!file.startsWith('server/postgres/')) assert.doesNotMatch(source, /['"`][^'"`]*postgres\/(?:connection|line|session|worker)\.mjs|['"]pg['"]/u, file);
    if (elsewhere.has(file)) assert.deepEqual(names, elsewhere.get(file), file);
    else if (names.length) found.push(`${file} : ${names.join(', ')}`);
  }
  assert.deepEqual(found, []);
});

test('the gate check recognizes each way around it', () => {
  for (const source of [
    "import { DatabaseSync } from 'node:sqlite';", "await import('node:sqlite')", "require('sqlite')",
    "db.exec('BEGIN')", 'db.exec(`BEGIN ${mode}`)', "db.exec('PRAGMA busy_timeout = 500; BEGIN DEFERRED')", 'db.exec("begin immediate;")', "db.exec('BEGIN IMMEDIATE TRANSACTION')",
    "db.exec('COMMIT')", "db.exec('COMMIT; PRAGMA wal_checkpoint')", 'db.exec(`ROLLBACK`)', "db.exec('END;')", 'db.exec(`${schema} COMMIT;`)', "db.prepare('ROLLBACK').run()",
  ]) assert.ok(bypassesIn(source).length, source);
  for (const source of [
    'CREATE TRIGGER t AFTER INSERT ON a\n    BEGIN ${dirty} END;', "db.exec('ROLLBACK TO queued_write')", "db.exec('SAVEPOINT queued_write')",
    '// retenu jusqu’au COMMIT.', 'process.env.PREVERSION_COMMIT',
  ]) assert.deepEqual(bypassesIn(source), [], source);
});

test('a gate transaction commits its result, or leaves nothing and keeps the first error', t => {
  const db = openScratchDatabase();
  t.after(() => db.close());
  db.exec('CREATE TABLE kept (id INTEGER PRIMARY KEY)');
  const insert = db.prepare('INSERT INTO kept VALUES (?)');
  const total = () => db.prepare('SELECT count(*) AS total FROM kept').get().total;

  assert.equal(runTransaction(db, () => { insert.run(1); return 'fait'; }), 'fait');
  assert.equal(total(), 1);

  const refusal = new Error('refus');
  assert.throws(() => runTransaction(db, () => { insert.run(2); throw refusal; }), error => error === refusal);
  assert.equal(db.isTransaction, false);
  assert.equal(total(), 1);

  assert.throws(() => runTransaction(db, () => { insert.run(3); insert.run(1); }), /UNIQUE constraint failed/u);
  assert.equal(db.isTransaction, false);
  assert.equal(total(), 1);
});

test('when SQLite has already undone everything itself, the first error stays', t => {
  const db = openScratchDatabase();
  t.after(() => db.close());
  db.exec('CREATE TABLE kept (id INTEGER PRIMARY KEY ON CONFLICT ROLLBACK)');
  const insert = db.prepare('INSERT INTO kept VALUES (?)');
  insert.run(1);
  // L’erreur de contrainte ne doit pas être remplacée par « no transaction is active ».
  assert.throws(() => runTransaction(db, () => { insert.run(3); insert.run(1); }), /UNIQUE constraint failed/u);
  assert.equal(db.prepare('SELECT count(*) AS total FROM kept').get().total, 1);
});

test('a read-only opening refuses to write', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'monapp-gate-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const path = join(folder, 'base.sqlite');
  const writer = openDatabase(path);
  writer.exec('CREATE TABLE kept (id INTEGER)');
  writer.close();
  const reader = openDatabase(path, { readOnly: true });
  t.after(() => reader.close());
  assert.throws(() => reader.exec('INSERT INTO kept VALUES (1)'), /readonly/u);
});
