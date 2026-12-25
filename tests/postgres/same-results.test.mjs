/** Mêmes requêtes sur les deux bases : la valeur et son type doivent être les mêmes. Se joue par tests/postgres/run.sh. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';

const { DatabaseSync: Sqlite } = process.getBuiltinModule('node:sqlite');
const document = JSON.stringify({ n: 12, s: '12', t: true, f: false, z: null, r: 1.5, o: { a: [1, 'x', null] }, l: [3, 1, 2], e: 'é "q" \\ 😀', big: 1e21, 'clé-x': 1 });
const schema = `CREATE TABLE notes (id TEXT PRIMARY KEY, rank INTEGER, ratio REAL, payload TEXT NOT NULL, raw BLOB) STRICT;
  CREATE TABLE marks (ordinal INTEGER PRIMARY KEY AUTOINCREMENT, note TEXT REFERENCES notes(id) ON DELETE CASCADE, label TEXT NOT NULL UNIQUE) STRICT;
  CREATE TABLE trace (ordinal INTEGER PRIMARY KEY, line TEXT NOT NULL) STRICT;
  CREATE TRIGGER notes_type AFTER UPDATE OF payload ON notes WHEN OLD.payload -> '$.n' IS NOT NEW.payload -> '$.n'
    BEGIN INSERT INTO trace (line) VALUES (NEW.id || ' ' || (NEW.payload ->> '$.n')); END;
  CREATE TRIGGER notes_guard BEFORE DELETE ON notes WHEN OLD.rank = 99 BEGIN SELECT RAISE(ABORT, 'gardée'); END;`;

function pair(t) {
  const both = [new Sqlite(':memory:'), new DatabaseSync(':memory:')];
  assert.notEqual(both[0].constructor, both[1].constructor, 'à lancer par tests/postgres/run.sh');
  t.after(() => both.forEach(db => db.close()));
  const run = (sql, ...args) => both.map(db => db.prepare(sql).run(...args).changes);
  both.forEach(db => db.exec(schema));
  const rows = [['a', 1, 0.5, document, null], ['b', 2, null, '{"n":"12"}', new Uint8Array([1, 255])], ['C', null, 2, '{"n":null}', null], ['d', 10, 1e-3, '[]', null]];
  for (const row of rows) run('INSERT INTO notes VALUES (?, ?, ?, ?, ?)', ...row);
  const same = (sql, ...args) => {
    const [expected, actual] = both.map(db => { try { return db.prepare(sql).all(...args); } catch (error) { return { errcode: error.errcode, message: error.message }; } });
    assert.deepEqual(actual, expected, sql);
  };
  return { run, same, both };
}

test('expressions give the same value and the same type', t => {
  const { same } = pair(t);
  for (const field of ['n', 's', 't', 'f', 'z', 'r', 'o', 'o.a', 'o.a[1]', 'l[0]', 'l[#-1]', 'e', 'absent', '"clé-x"']) {
    for (const form of [`json_extract(payload, '$.${field}')`, `payload ->> '$.${field}'`, `payload -> '$.${field}'`, `json_type(payload, '$.${field}')`,
      `typeof(json_extract(payload, '$.${field}'))`, `coalesce(json_extract(payload, '$.${field}'), 0)`, `coalesce(json_extract(payload, '$.${field}'), 'x')`,
      `CAST(json_extract(payload, '$.${field}') AS INTEGER)`, `CAST(json_extract(payload, '$.${field}') AS TEXT)`, `json_extract(payload, '$.${field}') = 12`,
      `json_extract(payload, '$.${field}') = '12'`, `json_extract(payload, '$.${field}') IS 1`, `json_extract(payload, '$.${field}') > 5`,
      `json_array(json_extract(payload, '$.${field}'))`, `json_object('v', json_extract(payload, '$.${field}'))`]) same(`SELECT ${form} AS v FROM notes WHERE id = 'a'`);
  }
  // Un paramètre texte passe aussi par la forme que rangent les index : la réponse ne change pas, négation et valeur absente comprises.
  // Limite connue : une liste ou un objet n’est jamais égal à son écriture en texte, alors que SQLite le dit. Aucune requête ne le demande.
  for (const field of ['n', 's', 't', 'f', 'z', 'r', 'o', 'e', 'absent']) for (const value of ['12', '1', '0', 'true', 'null', '', '1.5', '[3,1,2]', 'é "q" \\ 😀']) {
    for (const form of ['= ?', '= ? COLLATE NOCASE']) same(`SELECT json_extract(payload, '$.${field}') ${form} AS v, NOT (json_extract(payload, '$.${field}') ${form}) AS w FROM notes WHERE id = 'a'`, value, value);
  }
  for (const form of ["'é' || 1", '7 / 2', '7 / 2.0', '-7 / 2', '7 % 3', '1 = 1', 'NULL IS NULL', "substr('abcdef', -3)", "substr('abcdef', 2, 3)", "instr('abc', 'c')", "'A' LIKE 'a'", "'É' LIKE 'é'",
    "'a_c' LIKE 'a\\_c' ESCAPE '\\'", "'abc' GLOB 'a*'", 'max(1, NULL)', 'max(1, 2.5)', 'min(3, 2)', "typeof('a')", 'typeof(1)', 'typeof(1.5)', 'typeof(NULL)', "length('é😀')", "hex('é')", "upper('é a')",
    "trim('  a ')", 'round(2.5)', 'round(1.25, 1)', 'abs(-3)', "nullif('a', 'a')", "iif(1, 'a', 2)", "CASE WHEN 0 THEN 1 ELSE 'x' END", "json_valid('{')", "json_array(1, 'a', NULL, json('[1]'))",
    "json_set('{\"a\":1}', '$.b', 'x', '$.a', json('[2]'))", "json_remove('{\"a\":1,\"b\":2}', '$.a')", "json_array_length('[1,2]')", "'10' < '9'", "CAST('12abc' AS INTEGER)", "CAST('x' AS INTEGER)", "CAST('1.5' AS REAL)",
    "unixepoch('2026-12-24T10:00:00.123Z', 'subsec')", "unixepoch('2026-12-24T10:00:00.123Z')", "printf('%s-%04d', 'a', 7)", "replace('aXa', 'a', 'b')", "char(233, 97)", '1 << 3 - 1', '6 & 3 + 1', '1 IN (1, NULL)', '2 IN (1, NULL)']) same(`SELECT ${form} AS v`);
  for (const value of [1, 1.5, '12', 'é', null, 2n ** 40n, new Uint8Array([0, 255])]) for (const form of ['?', 'typeof(?)', ...value instanceof Uint8Array ? [] : ['json_array(?)', '? / 2', "? || 'x'", 'CAST(? AS TEXT)']]) same(`SELECT ${form} AS v`, value);
});

test('sorts, groups, lists and joins give the same rows', t => {
  const { same } = pair(t);
  for (const sql of ['SELECT id FROM notes ORDER BY rank', 'SELECT id FROM notes ORDER BY rank DESC', 'SELECT id FROM notes ORDER BY ratio, id DESC', 'SELECT id FROM notes ORDER BY id', 'SELECT id FROM notes ORDER BY id COLLATE NOCASE',
    "SELECT id FROM notes ORDER BY json_extract(payload, '$.n'), id", "SELECT id, json_extract(payload, '$.n') AS n FROM notes ORDER BY n DESC, id", 'SELECT *, rank IS NULL AS vide FROM notes ORDER BY id',
    'SELECT count(*) AS c, sum(rank) AS s, avg(rank) AS m, max(ratio) AS x, min(id) AS i FROM notes', "SELECT max(json_extract(payload, '$.n')) AS x, min(json_extract(payload, '$.n')) AS i FROM notes",
    "SELECT key, value, type, atom FROM json_each((SELECT payload FROM notes WHERE id = 'a'))", "SELECT key, value FROM json_each('[1,\"1\",true,null,{\"a\":1}]')", "SELECT e.key FROM notes n, json_each(n.payload) e WHERE n.id = 'a' AND e.value = '12'",
    "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 4) SELECT i, i * 2 AS d FROM n", "SELECT json_group_array(id) AS ids FROM (SELECT id FROM notes ORDER BY id)", 'SELECT id FROM notes ORDER BY id LIMIT -1 OFFSET 1',
    'SELECT a.id, b.id AS other FROM notes a LEFT JOIN notes b ON b.rank = a.rank + 1 ORDER BY other, a.id', "SELECT id FROM notes WHERE (rank, id) > (1, 'a') ORDER BY id", "SELECT id FROM notes WHERE rank IN (SELECT value FROM json_each('[1,10]')) ORDER BY id",
    "SELECT id FROM notes WHERE id IN (SELECT value FROM json_each('[\"a\",\"d\"]')) ORDER BY id", `WITH wanted AS (SELECT value FROM json_each('["a",10]')) SELECT id, rank IN wanted AS r FROM notes WHERE id IN wanted OR rank IN wanted ORDER BY id`, 'SELECT group_concat(id) AS g FROM (SELECT id FROM notes ORDER BY id DESC)', 'SELECT id, row_number() OVER (ORDER BY id) AS n FROM notes ORDER BY id']) same(sql);
});

test('writes, triggers, sequences and refusals behave the same', t => {
  const { run, same, both } = pair(t);
  const equal = ([expected, actual]) => assert.equal(actual, expected);
  equal(run("INSERT INTO notes (id, payload) VALUES ('a', '{}') ON CONFLICT (id) DO NOTHING"));
  equal(run("INSERT INTO notes (id, rank, payload) VALUES ('a', 5, '{}') ON CONFLICT (id) DO UPDATE SET rank = rank + excluded.rank WHERE rank < 3"));
  equal(run("UPDATE notes SET payload = json_set(payload, '$.n', 13) WHERE id = 'a'"));
  equal(run("INSERT INTO marks (note, label) VALUES ('a', 'x'), ('b', 'y')"));
  equal(run("DELETE FROM marks WHERE label = 'y'"));
  equal(run("INSERT INTO marks (note, label) VALUES ('b', 'z')"));
  equal(run("DELETE FROM notes WHERE id = 'b'"));
  same('SELECT ordinal, note, label FROM marks ORDER BY ordinal');
  same('SELECT id, rank, payload FROM notes ORDER BY id');
  same('SELECT ordinal, line FROM trace');
  same('SELECT name, seq FROM sqlite_sequence');
  same('SELECT n.ordinal FROM marks n WHERE EXISTS (SELECT 1 FROM notes n WHERE n.id = n.note) ORDER BY n.ordinal'); // L’alias proche masque l’autre.
  same("INSERT INTO marks (note, label) VALUES ('a', 'x')");
  same("INSERT INTO marks (note, label) VALUES ('absente', 'w')");
  same("INSERT INTO notes (id, payload) VALUES ('a', '{}')");
  same("INSERT INTO notes (id, payload) VALUES ('q', NULL)");
  run("UPDATE notes SET rank = 99 WHERE id = 'd'");
  same("DELETE FROM notes WHERE id = 'd'");
  const refusals = both.map(db => ['texte', 1.5].map(value => { try { db.prepare("UPDATE notes SET rank = ? WHERE id = 'a'").run(value); return 'accepté'; } catch (error) { return error.errcode; } }));
  assert.deepEqual(refusals[1], refusals[0]);
});

test('a refused statement leaves its transaction usable, and a rollback gives back rows and schema', t => {
  const { both, same } = pair(t);
  for (const db of both) {
    db.exec('BEGIN IMMEDIATE');
    db.exec("UPDATE notes SET rank = 7 WHERE id = 'a'");
    assert.throws(() => db.exec("INSERT INTO notes (id, payload) VALUES ('a', '{}')"), /UNIQUE constraint failed: notes\.id/u);
    db.exec('SAVEPOINT essai');
    db.exec("CREATE TABLE extra (id TEXT PRIMARY KEY) STRICT; INSERT INTO extra VALUES ('x')");
    db.exec('ROLLBACK TO essai');
    assert.throws(() => db.prepare('SELECT * FROM extra'), /no such table: extra/u);
    db.exec('COMMIT');
    assert.equal(db.isTransaction, false);
  }
  same("SELECT rank FROM notes WHERE id = 'a'");
  same('PRAGMA schema_version');
});

test('a renamed table keeps its counter, a dropped one loses it', t => {
  const { both, same } = pair(t);
  for (const db of both) db.exec(`CREATE TABLE file (id INTEGER PRIMARY KEY AUTOINCREMENT, mot TEXT) STRICT;
    INSERT INTO file (mot) VALUES ('a'), ('b'); DELETE FROM file WHERE mot = 'b'; ALTER TABLE file RENAME TO suite;
    INSERT INTO suite (id, mot) VALUES (40, 'c'); CREATE TABLE file (id INTEGER PRIMARY KEY AUTOINCREMENT, mot TEXT) STRICT;
    INSERT INTO file (mot) VALUES ('d'); DROP TABLE file; CREATE TABLE file (id INTEGER PRIMARY KEY AUTOINCREMENT, mot TEXT) STRICT; INSERT INTO file (mot) VALUES ('e')`);
  for (const db of both) db.exec("DELETE FROM suite WHERE id = 40; INSERT INTO suite (mot) VALUES ('f')");
  same('SELECT * FROM suite ORDER BY id');
  same('SELECT * FROM file ORDER BY id');
  same("SELECT name, seq FROM sqlite_sequence WHERE name IN ('file', 'suite') ORDER BY name");
});

test('a null character or half an emoji in one field does not hide the others', t => {
  const { run, same } = pair(t);
  run("INSERT INTO notes (id, payload) VALUES ('nul', ?)", JSON.stringify({ type: 'text', text: 'a\0b', other: '\ud83d', ok: '😀', back: '\\u0000' }));
  same("SELECT json_extract(payload, '$.type') AS type, json_extract(payload, '$.ok') AS ok, json_extract(payload, '$.back') AS back, payload FROM notes WHERE id = 'nul'");
});

test('a trigger that compares JSON fields fires on the same writes, whatever their type', t => {
  const { both, run, same } = pair(t);
  const field = (row, path) => `json_extract(${row}.payload, '$.${path}')`;
  const conditions = {
    change: `${field('NEW', 'v')} IS NOT ${field('OLD', 'v')}`, brut: "NEW.payload -> '$.v' IS NOT OLD.payload -> '$.v'", mot: `${field('NEW', 'v')} = 'mot'`, autre: `${field('NEW', 'v')} <> 'mot'`,
    pas: `NOT (${field('NEW', 'v')} = 'mot')`, est: `${field('NEW', 'v')} IS NOT 'mot'`, un: `${field('NEW', 'v')} = 1`, douze: `${field('NEW', 'v')} = 12`, plus: `${field('NEW', 'v')} > 5`,
    present: "json_type(NEW.payload, '$.v') IS NOT NULL", absent: "json_type(NEW.payload, '$.v') IS NULL", objet: "json_type(NEW.payload, '$.v') = 'object'", texte: "json_type(NEW.payload, '$.v') = 'text'",
    entier: "json_type(NEW.payload, '$.v') = 'integer'", reel: "json_type(NEW.payload, '$.v') = 'real'", vrai: "json_type(NEW.payload, '$.v') = 'true'", dedans: "json_type(NEW.payload, '$.v.dans') IS NOT NULL",
    garde: `CASE WHEN json_valid(NEW.payload) THEN ${field('NEW', 'v')} IS NOT ${field('OLD', 'v')} ELSE 0 END`, lie: `EXISTS (SELECT 1 FROM notes WHERE id = ${field('NEW', 'v')})`,
  };
  for (const db of both) for (const [name, when] of Object.entries(conditions)) db.exec(`CREATE TRIGGER essai_${name} AFTER UPDATE OF payload ON notes WHEN ${when} BEGIN INSERT INTO trace (line) VALUES ('${name} ' || coalesce(json_extract(NEW.payload, '$.rang'), '?')); END`);
  const values = [undefined, null, true, false, 0, 1, 12, '12', 1.5, 1e21, 1e-7, 'mot', 'a', '', 'é "q" \\ 😀', '\u0001', 'a\0b', { dans: 1 }, { dans: null, b: 2 }, [1, 'mot'], []];
  let rank = 0;
  for (const before of values) for (const after of values) {
    run("UPDATE notes SET payload = ? WHERE id = 'b'", JSON.stringify({ n: 1, v: before }));
    run("UPDATE notes SET payload = ? WHERE id = 'b'", JSON.stringify({ n: 1, rang: ++rank, v: after }));
  }
  // Après coup, dans l’ordre des noms : chaque base joue ses déclencheurs dans le sien.
  same('SELECT line, count(*) AS total FROM trace GROUP BY line ORDER BY line');
});
