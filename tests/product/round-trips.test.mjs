import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callsOf } from './database-calls.mjs'; // Avant la base : elle passe alors par la couche d’allers-retours.
import { announcedTo, openDatabase, transactionOn } from './round-trips-fixture.mjs';
import { Footprints } from '../../server/postgres/footprint.mjs';
import { Foresight } from '../../server/postgres/foresight.mjs';
import { RoundTrips } from '../../server/postgres/round-trips.mjs';

const schema = `CREATE TABLE people (id TEXT PRIMARY KEY, name TEXT NOT NULL, visits INTEGER NOT NULL DEFAULT 0 CHECK (visits < 3));
  CREATE TABLE rights (person_id TEXT NOT NULL, board_id TEXT NOT NULL, role TEXT NOT NULL, PRIMARY KEY (person_id, board_id));
  CREATE TABLE journal (ordinal INTEGER PRIMARY KEY, person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE);
  CREATE TRIGGER count_visit AFTER INSERT ON journal BEGIN UPDATE people SET visits = visits + 1 WHERE id = NEW.person_id; END;
  CREATE VIEW owners AS SELECT person_id, board_id FROM rights WHERE role = 'owner';
  CREATE VIEW chiefs AS SELECT person_id, board_id FROM owners;`;
function fixture(t) {
  const db = openDatabase(schema);
  t.after(() => db.close());
  for (const id of ['a', 'b', 'c']) db.prepare('INSERT INTO people (id, name) VALUES (?, ?)').run(id, `Nom ${id}`);
  const person = db.prepare('SELECT id, name, visits FROM people WHERE id = ?');
  const role = db.prepare('SELECT role FROM rights WHERE person_id = ? AND board_id = ?');
  return { db, person, role, grant: db.prepare('INSERT INTO rights (person_id, board_id, role) VALUES (?, ?, ?)'),
    rename: db.prepare('UPDATE people SET name = ? WHERE id = ?'), visit: db.prepare('INSERT INTO journal (person_id) VALUES (?)'), transaction: transactionOn(db) };
}

test('an answer is reused only while no write can have changed it', () => {
  const footprints = new Footprints([{ type: 'view', name: 'today', tbl_name: 'today', sql: "CREATE VIEW today AS SELECT date('now') AS day" }, ...openDatabase(schema).prepare('SELECT type, name, tbl_name, sql FROM sqlite_schema WHERE sql IS NOT NULL').all()]);;
  const relation = (read, write) => footprints.relation(footprints.read(read), write);
  const byId = 'SELECT name FROM people WHERE id = ?';
  assert.equal(relation(byId, 'INSERT INTO rights (person_id, board_id, role) VALUES (?, ?, ?)'), false);
  assert.deepEqual(relation(byId, 'UPDATE people SET name = ? WHERE id = ?'), [[0, 1]]);
  assert.equal(relation(byId, 'UPDATE people SET visits = ? WHERE id = ?'), false, 'une colonne que la lecture ne nomme pas');
  for (const [read, write] of [
    ['SELECT * FROM people WHERE name = ?', 'UPDATE people SET visits = ? WHERE id = ?'],
    ['SELECT people.* FROM people WHERE name = ?', 'UPDATE people SET visits = ? WHERE id = ?'],
    ['SELECT name FROM people WHERE name = ? AND visits > 0', 'UPDATE people SET visits = visits + 1'],
    ['SELECT name FROM people WHERE id = ? OR name = ?', 'UPDATE people SET name = ? WHERE id = ?'],
    ['SELECT name FROM people', 'DELETE FROM people WHERE id = ?'],
    ['SELECT visits FROM people WHERE id = ?', 'INSERT INTO journal (person_id) VALUES (?)'],
    ['SELECT count(*) FROM journal', 'DELETE FROM people WHERE id = ?'],
    ['SELECT person_id FROM owners WHERE board_id = ?', 'UPDATE rights SET role = ? WHERE person_id = ?'],
    [byId, 'WITH chosen AS (SELECT 1) UPDATE people SET name = 1'],
    [byId, 'INSERT INTO people (id, name) VALUES (?, ?), (?, ?)'],
    [byId, 'INSERT OR REPLACE INTO people (id, name) VALUES (?, ?)'],
    ['SELECT count(*) FROM people', 'UPDATE OR REPLACE people SET visits = ? WHERE id = ?'],
    [byId, 'UPDATE main.people SET name = ? WHERE id = ?'],
    ['SELECT person_id FROM chiefs WHERE board_id = ?', 'UPDATE rights SET role = ? WHERE person_id = ?'],
    ['SELECT count(*) FROM journal', 'INSERT OR REPLACE INTO people (id, name) VALUES (?, ?)'],
  ]) assert.equal(relation(read, write), true, `${read} / ${write}`);
  for (const volatile of ['SELECT random()', "SELECT strftime('%s', 'now')", 'SELECT changes()', "SELECT date('now')", 'SELECT day FROM today', 'PRAGMA user_version = 3']) assert.equal(footprints.read(volatile).keep, false, volatile);
});

test('a transaction reads its own writes, and a right withdrawn meanwhile is seen at once', t => {
  const { db, person, role, grant, rename, visit, transaction } = fixture(t);
  const { calls } = callsOf(() => transaction(() => {
    assert.equal(role.get('a', 'tableau'), undefined);
    grant.run('a', 'tableau', 'editor');
    assert.equal(role.get('a', 'tableau').role, 'editor');
    assert.equal(person.get('a').name, 'Nom a');
    rename.run('Nouveau', 'a');
    rename.run('Autre', 'b');
    assert.equal(person.get('a').name, 'Nouveau');
    visit.run('a');
    assert.equal(person.get('a').visits, 1, 'un déclencheur a changé la ligne');
    db.prepare('DELETE FROM rights WHERE person_id = ? AND board_id = ?').run('a', 'tableau');
    assert.equal(role.get('a', 'tableau'), undefined);
  }));
  assert.ok(calls.length <= 7, `${calls.length} appels`);
  // Entre deux transactions, rien n’est gardé : le droit retiré par une autre connexion compte dès la lecture suivante.
  grant.run('b', 'tableau', 'editor');
  const reads = () => transaction(() => role.get('b', 'tableau')?.role);
  assert.equal(reads(), 'editor');
  db.prepare('DELETE FROM rights').run();
  assert.equal(reads(), undefined);
});

test('a refused write keeps its error, its place and its effect, even when it was sent late', t => {
  const { db, person, rename, visit, transaction } = fixture(t);
  let runs = 0;
  const work = () => transaction(() => {
    runs++;
    rename.run('Gardé', 'a');
    db.exec('SAVEPOINT step');
    try { for (let index = 0; index < 5; index++) visit.run('a'); assert.fail('refus attendu'); }
    catch (error) {
      if (!/CHECK constraint/u.test(error.message)) throw error;
      db.exec('ROLLBACK TO step; RELEASE step');
    }
    return person.get('a');
  });
  assert.deepEqual({ ...work() }, { id: 'a', name: 'Gardé', visits: 0 });
  assert.equal(runs, 2, 'le travail est rejoué une instruction à la fois');
  assert.throws(() => transaction(() => { rename.run('Perdu', 'b'); throw new TypeError('refus du produit'); }), { name: 'TypeError', message: 'refus du produit' });
  assert.equal(person.get('b').name, 'Nom b');
  assert.throws(() => transaction(() => { rename.run('Perdu', 'b'); rename.run(null, 'c'); }), /NOT NULL constraint/u);
  assert.equal(person.get('b').name, 'Nom b');
});

test('a savepoint undone gives back what was read before it', t => {
  const { db, person, rename, transaction } = fixture(t);
  transaction(() => {
    assert.equal(person.get('a').name, 'Nom a');
    db.exec('SAVEPOINT outer_step');
    rename.run('Un', 'a');
    db.exec('SAVEPOINT inner_step');
    rename.run('Deux', 'a');
    assert.equal(person.get('a').name, 'Deux');
    db.exec('ROLLBACK TO inner_step; RELEASE inner_step');
    assert.equal(person.get('a').name, 'Un');
    db.exec('ROLLBACK TO outer_step; RELEASE outer_step');
    assert.equal(person.get('a').name, 'Nom a');
  });
  assert.equal(person.get('a').name, 'Nom a');
});

test('the second call of a method asks for its reads together, with its own values only', t => {
  const { db, person, role, grant, transaction } = fixture(t);
  grant.run('a', 'tableau', 'owner');
  const api = announcedTo(db, { enter: (boardId, people) => transaction(() => people.map(id => [person.get(id)?.name, role.get(id, boardId)?.role])) });
  const first = callsOf(() => api.enter('tableau', ['a']));
  const second = callsOf(() => api.enter('ailleurs', ['b', 'c', 'inconnu', 'a']));
  assert.deepEqual(first.result, [['Nom a', 'owner']]);
  assert.deepEqual(second.result, [['Nom b', undefined], ['Nom c', undefined], [undefined, undefined], ['Nom a', undefined]], 'le droit lu pour un tableau ne sert pas un autre');
  assert.equal(second.calls.length, 1);
  assert.equal(callsOf(() => api.enter('tableau', ['a'])).result[0][1], 'owner');
});

test('a plan keeps where a value comes from, never the value', () => {
  const plans = new Map();
  const secret = 'jeton-de-session-1234';
  const seen = new Foresight('essai du plan', ['tableau-1', { token: secret }], plans);
  assert.ok(seen.asking({ sql: 'SELECT role FROM rights WHERE board_id = ? AND person_id = ?', args: ['tableau-1', secret] }));
  assert.equal(seen.asking({ sql: 'SELECT 1 FROM people WHERE id = ?', args: ['Valeur-9'] }).blind, true);
  seen.end();
  const other = new Foresight('essai du plan', ['tableau-2', { token: 'autre-jeton' }], plans);
  assert.deepEqual(other.next().map(({ args }) => args), [['tableau-2', 'autre-jeton']]);
  assert.deepEqual(new Foresight('essai du plan', ['tableau-3', {}], plans).next(), [], 'une valeur absente ne se devine pas');
});

test('a plan learned on one database is never tried on another, nor after its schema changed', t => {
  const [first, second] = [fixture(t), fixture(t)];
  const api = ({ db, person, transaction }) => announcedTo(db, { enter: (id, extra) => transaction(() => [person.get(id).name, extra && db.prepare('SELECT note FROM extras WHERE id = ?').get(id)?.note]) });
  first.db.exec("CREATE TABLE extras (id TEXT PRIMARY KEY, note TEXT); INSERT INTO extras VALUES ('a', 'Note')");
  assert.deepEqual(api(first).enter('a', true), ['Nom a', 'Note']);
  assert.deepEqual(api(first).enter('a', true), ['Nom a', 'Note']);
  assert.deepEqual(api(second).enter('a', false), ['Nom a', false]);
  first.db.exec('DROP TABLE extras');
  assert.deepEqual(api(first).enter('b', false), ['Nom b', false]);
});

test('a replay forgets what its cancelled step had read, also inside an announced method', t => {
  const { db, person, rename, visit, transaction } = fixture(t);
  const api = announcedTo(db, { enter: () => transaction(() => {
    db.exec('SAVEPOINT step');
    try {
      rename.run('Annulé', 'a');
      assert.equal(person.get('a').name, 'Annulé');
      for (let index = 0; index < 4; index++) visit.run('a');
      db.exec('RELEASE step');
    } catch (error) {
      if (!/CHECK constraint/u.test(error.message)) throw error;
      db.exec('ROLLBACK TO step; RELEASE step');
    }
    return person.get('a').name;
  }) });
  assert.equal(api.enter(), 'Nom a');
  assert.equal(api.enter(), 'Nom a');
});

test('outside a transaction, a refused write makes the next read fresh', t => {
  const { db, person } = fixture(t);
  const add = db.prepare('INSERT INTO people (id, name) VALUES (?, ?)');
  const api = announcedTo(db, { join(id, between) {
    const before = person.get(id);
    between();
    try { add.run(id, 'Moi'); } catch { return [before, person.get(id)?.name]; }
    return [before];
  } });
  // Une autre connexion prend la place entre la lecture et l’écriture.
  assert.deepEqual(api.join('d', () => db.exec("INSERT INTO people (id, name) VALUES ('d', 'Autre')")), [undefined, 'Autre']);
});

test('a connection lost during COMMIT is reported and never replayed', () => {
  let runs = 0;
  const lost = Object.assign(new Error('liaison perdue'), { code: 'LIAISON_PERDUE' });
  const engine = { exclusive: true, refused: error => error !== lost, footprints: () => new Footprints([]), leave() {}, ended() {}, size: rows => rows.length, rows: () => [], step() {},
    send(steps) { if (steps.at(-1).kind === 'close') throw lost; return steps.map(() => []); } };
  const layer = new RoundTrips(engine);
  assert.throws(() => layer.transact(() => { runs++; layer.write({ sql: 'INSERT INTO people (id) VALUES (?)', args: ['a'] }); },
    { begin: { kind: 'open' }, commit: {}, rollback: {}, plain: () => { runs++; } }), error => error === lost);
  assert.equal(runs, 1);
  assert.throws(() => new RoundTrips({ ...engine, exclusive: false }), TypeError, 'sans écrivain unique, rien ne se ressert');
});

test('a refused person does not make the database read a whole batch', t => {
  const { db, person, role, grant, transaction } = fixture(t);
  grant.run('a', 'tableau', 'editor');
  const api = announcedTo(db, { write: (userId, boardId, ids) => transaction(() => {
    if (!role.get(userId, boardId)) throw new RangeError('refusé');
    return ids.map(id => person.get(id)?.name);
  }) });
  const ids = Array.from({ length: 200 }, (_, index) => `n${index}`);
  for (let index = 0; index < 3; index++) api.write('a', 'tableau', ids);
  const { calls } = callsOf(() => assert.throws(() => api.write('b', 'tableau', ids), RangeError));
  const asked = calls.flatMap(({ steps }) => steps);
  assert.ok(asked.filter(sql => !/^(?:BEGIN|SAVEPOINT|RELEASE|SELECT pg_advisory_xact_lock)\b/u.test(sql)).length <= 3);
  assert.deepEqual(asked.filter(sql => /\bpeople\b/u.test(sql)), [], 'aucune ligne du lot n’est lue pour une personne refusée');
});

test('a read asked too early and refused is not asked again at each call', () => {
  const opened = openDatabase(schema);
  const all = 'SELECT type, name, tbl_name, sql FROM sqlite_schema WHERE sql IS NOT NULL';
  const footprints = new Footprints(opened.prepare(all).all());
  let early = 0;
  const replays = [];
  const layer = new RoundTrips({ exclusive: true, refused: () => true, footprints: () => footprints, leave() {}, ended() {}, replayed: reason => replays.push(reason),
    size: rows => rows.length, rows: rows => rows, step: (sql, args) => ({ sql, args }),
    send: steps => steps.map(step => {
      if (step.foreseen && early++ >= 0) throw new Error('prévision refusée');
      return step.sql ? opened.prepare(step.sql).all(...step.args) : [];
    }) });
  const enter = () => layer.call('enter', ['a', 'tableau'], () => layer.transact(() => {
    layer.read({ sql: 'SELECT name FROM people WHERE id = ?', args: ['a'] });
    layer.read({ sql: 'SELECT role FROM rights WHERE person_id = ? AND board_id = ?', args: ['a', 'tableau'] });
  }, { begin: { kind: 'open' }, commit: {}, rollback: {}, plain() {} }));
  for (let index = 0; index < 2; index++) enter();
  assert.equal(replays.length, 1);
  assert.equal(early, 1);
  opened.close();
});
