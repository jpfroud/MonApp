import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { openDatabase } from '../../server/database.mjs';
import { Schema, translate, UntranslatableSql } from '../../server/postgres/dialect.mjs';
import { createStore } from '../../server/store.mjs';

/** Ces essais lisent la traduction ; ils ne prouvent pas que PostgreSQL rend le même résultat. */
const schema = new Schema();
translate(`CREATE TABLE notes (id TEXT PRIMARY KEY, rank INTEGER NOT NULL, hidden INTEGER, payload TEXT NOT NULL, email TEXT COLLATE NOCASE) STRICT`, { schema });
const one = (sql, parameterKinds) => translate(sql, { schema, ...(parameterKinds && { parameterKinds }) }).statements[0];

test('a star names every column, so that a column added by a later version never shifts what follows it', () => {
  assert.equal(one('SELECT n.*, 1 AS role FROM notes n'), 'SELECT n.id, n.rank, n.hidden, n.payload, n.email, 1 AS role FROM notes AS n');
  assert.match(one('SELECT * FROM (SELECT * FROM notes) x'), /^SELECT x\.id, .* FROM \(SELECT notes\.id, [^*]*\) AS x$/u);
  assert.match(one('UPDATE notes SET rank = 1 RETURNING *'), /RETURNING notes\.id, notes\.rank/u);
  assert.equal(one('SELECT count(*) FROM notes'), 'SELECT count(*) FROM notes');
  assert.throws(() => one('SELECT * FROM notes a JOIN notes b USING (id)'), UntranslatableSql);
});

test('conditions and integers are told apart the way SQLite mixes them', () => {
  assert.equal(one('SELECT id FROM notes WHERE hidden'), 'SELECT id FROM notes WHERE (hidden) <> 0');
  assert.equal(one('SELECT rank = 1 AS first FROM notes'), 'SELECT ((rank = 1))::integer::bigint AS first FROM notes');
  assert.equal(one('UPDATE notes SET hidden = (rank > 2)'), 'UPDATE notes SET hidden = (((rank > 2)))::integer::bigint');
});

test('values read from JSON follow the side they are compared or written to', () => {
  assert.match(one("SELECT id FROM notes WHERE json_extract(payload, '$.x') = 1"), /cv_json_comparable\(payload, '\$\.x'\) = 1/u);
  assert.match(one("SELECT id FROM notes WHERE json_extract(payload, '$.x') = 'a'"), /\(cv_json_extract\(payload, '\$\.x'\) = cv_json_quote\('a'::text\)\)/u);
  // Un paramètre se compare aussi sous la forme que rangent les index.
  assert.match(one("SELECT id FROM notes WHERE json_extract(payload, '$.x') = ?", () => 'text'), /cv_json_extract\(payload, '\$\.x'\) = cv_json_quote\(\$1::text\)\) AND \(cv_json_text\(payload, '\$\.x'\) = \$1::text/u);
  assert.match(one("UPDATE notes SET rank = json_extract(payload, '$.x')"), /rank = cv_strict_integer\(/u);
  assert.deepEqual(translate("SELECT id, json_extract(payload, '$.x') AS x FROM notes", { schema }).columns, [{ name: 'id', kind: 'text' }, { name: 'x', kind: 'json' }]);
  assert.match(one("SELECT id FROM notes WHERE payload ->> '$.x' = 'a' AND payload -> '$.y' IS NULL"), /cv_json_extract\(payload, '\$\.x'\) = cv_json_quote\('a'::text\).*cv_json_member\(payload, '\$\.y'\) IS NULL/u);
  assert.throws(() => one("SELECT id FROM notes WHERE json_extract(payload, '$.x') < json_extract(payload, '$.y')"), UntranslatableSql);
});

test('null comparisons, case and null order keep their SQLite meaning', () => {
  assert.equal(one('SELECT id FROM notes WHERE hidden IS ?', () => 'int'), 'SELECT id FROM notes WHERE (hidden IS NOT DISTINCT FROM $1::bigint)');
  assert.equal(one("SELECT id FROM notes WHERE email = 'A'"), "SELECT id FROM notes WHERE (lower(email) = lower('A'))");
  assert.equal(one('SELECT id FROM notes ORDER BY hidden, rank DESC'), 'SELECT id FROM notes ORDER BY hidden NULLS FIRST, rank DESC');
  assert.match(one('SELECT max(hidden, rank) FROM notes'), /WHEN hidden IS NULL OR rank IS NULL THEN NULL ELSE GREATEST/u);
});

test('parameters keep their place, by position, number or name, even when one is null', () => {
  const read = (sql, kinds) => { const { statements, parameters } = translate(sql, { schema, parameterKinds: key => kinds[key] }); return [statements[0], parameters]; };
  assert.deepEqual(read('SELECT id FROM notes WHERE rank = ? AND hidden IS ? AND id = ?', { 1: 'int', 2: 'null', 3: 'text' }),
    ['SELECT id FROM notes WHERE (((rank = $1::bigint) AND (hidden IS NOT DISTINCT FROM NULL)) AND (id = $2::text))', [1, 3]]);
  assert.deepEqual(read('SELECT id FROM notes WHERE id = :id OR payload = :id', { id: 'text' })[1], ['id']);
  assert.deepEqual(read("WITH kept AS (SELECT ? AS id) SELECT id FROM kept WHERE id = ?", { 1: 'text', 2: 'text' })[1], [1, 2]);
});

test('a trigger stops at its first condition that is not true, even when that one is null', () => {
  const schema = new Schema();
  translate('CREATE TABLE t (id TEXT PRIMARY KEY, payload TEXT NOT NULL)', { schema });
  const { statements } = translate(`CREATE TRIGGER g BEFORE UPDATE ON t WHEN json_extract(OLD.payload, '$.a') = 1 AND (NEW.id = 'x' OR NEW.id = 'y') AND NEW.id <> OLD.id
    BEGIN SELECT RAISE(ABORT, 'non'); END`, { schema });
  assert.equal(statements.join().match(/\bIF\b[^]*?\bTHEN\b/gu).length, 3);
  assert.equal(statements.join().match(/\bEND IF;/gu).length, 3);
});

test('text in strings and comments is never taken for SQL', () => {
  assert.equal(one("SELECT 'a -- ? '' :x' AS t -- fin ?\n FROM notes /* ? */"), "SELECT 'a -- ? '' :x' AS t FROM notes");
});

test('unknown constructions are refused instead of guessed', () => {
  for (const sql of ['SELECT rowid FROM notes', 'SELECT sum(rank) / 2 FROM notes', "SELECT max(json_extract(payload, '$.a'), json_extract(payload, '$.b')) FROM notes", "SELECT strftime('%s') FROM notes", 'REPLACE INTO notes (id) VALUES (1)', "SELECT id FROM notes WHERE notes MATCH 'a'",
    'PRAGMA foreign_keys', 'SELECT id FROM notes LIMIT 1, 2', 'CREATE VIRTUAL TABLE t USING fts5(body)', "SELECT id FROM notes WHERE id = 'a' id2 'b'", 'SELECT id FROM notes #']) {
    assert.throws(() => one(sql), UntranslatableSql, sql);
  }
});

test('the whole schema of a new installation translates, full-text search apart', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'canevif-dialect-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const path = join(folder, 'base.sqlite');
  createStore(path).close();
  const db = openDatabase(path, { readOnly: true });
  t.after(() => db.close());
  const objects = db.prepare("SELECT type, name, sql FROM sqlite_schema WHERE sql IS NOT NULL AND name <> 'sqlite_sequence' AND name NOT LIKE 'library_search_fts%'").all();
  assert.ok(objects.length > 400);
  const target = new Schema();
  const refused = [];
  const written = [];
  for (const type of ['table', 'index', 'view', 'trigger']) for (const object of objects.filter(item => item.type === type)) {
    try { written.push(...translate(object.sql, { schema: target }).statements); } catch (error) { refused.push(`${type} ${object.name} : ${error.message}`); }
  }
  assert.deepEqual(refused, []);

  const library = await readFile(new URL('../../server/postgres/compatibility.sql', import.meta.url), 'utf8');
  const defined = new Set([...library.matchAll(/CREATE (?:FUNCTION|AGGREGATE) (cv_\w+)/gu)].map(([, name]) => name));
  const called = new Set(written.flatMap(sql => [...sql.matchAll(/\b(cv_\w+)\(/gu)].map(([, name]) => name)));
  assert.deepEqual([...called].filter(name => !defined.has(name)), []);
});
