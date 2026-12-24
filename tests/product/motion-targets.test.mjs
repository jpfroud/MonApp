import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { createMotionTargets } from '../../server/motion-targets.mjs';

const photo = 'x'.repeat(750_000);

/** Une base réduite aux tables lues, où l’on compte les objets relus en entier. */
function fixture(t, { url = photo, count = 20, covered = () => false, visitorMoves = () => true, visitorCarried } = {}) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`CREATE TABLE boards (id TEXT PRIMARY KEY, revision INTEGER NOT NULL);
    CREATE TABLE board_objects (board_id TEXT, id TEXT, payload TEXT, created_revision INTEGER, deleted INTEGER DEFAULT 0, PRIMARY KEY (board_id, id)) WITHOUT ROWID;
    CREATE INDEX board_objects_visible ON board_objects(board_id, created_revision, id) WHERE deleted = 0;
    CREATE TABLE board_facilitator_locks (board_id TEXT, object_id TEXT);
    INSERT INTO boards VALUES ('b', 1)`);
  const ids = Array.from({ length: count }, (_, index) => `n${index}`);
  const insert = db.prepare(`INSERT INTO board_objects (board_id, id, payload, created_revision) VALUES ('b', ?, ?, 1)`);
  for (const id of ids) insert.run(id, JSON.stringify({ id, type: 'image', x: 0, y: 0, w: 10, h: 10, url }));
  let reads = 0;
  let queries = 0;
  const counted = { prepare(sql) {
    const statement = db.prepare(sql);
    return {
      get: (...values) => { queries += 1; if (sql.startsWith('SELECT payload')) reads += 1; return statement.get(...values); },
      all: (...values) => { queries += 1; const rows = statement.all(...values); reads += rows.filter(({ payload }) => payload?.length > 1000).length; return rows; },
    };
  } };
  const targets = createMotionTargets(counted, { privateRoundActive: () => false, linkedCopy: () => false, visitorMoves, visitorCarried,
    curtain: () => (id, read) => { const object = read(id); return !object || covered(object); } });
  return { db, ids, shows: (stream, time) => targets('b', stream.ids)(stream, time), pass: (streams, time) => { const shows = targets('b', streams.flatMap(({ ids: moved }) => moved)); return streams.map(stream => shows(stream, time)); },
    queries: () => { const past = queries; queries = 0; return past; }, reads: () => { const past = reads; reads = 0; return past; },
    write(id, fields) {
      const { payload } = db.prepare(`SELECT payload FROM board_objects WHERE id = ?`).get(id);
      db.prepare('UPDATE board_objects SET payload = ? WHERE id = ?').run(JSON.stringify({ ...JSON.parse(payload), ...fields }), id);
      db.exec('UPDATE boards SET revision = revision + 1');
    } };
}

test('une étape masquée ne fait pas relire les photos à chaque envoi', t => {
  const f = fixture(t);
  const stream = { ids: f.ids };
  // Quinze millions de caractères : lus au fil du crédit, une seule fois chacun.
  let time = 0;
  while (!f.shows(stream, time) && time < 5000) time += 100;
  assert.ok(time <= 2000, `montré après ${time} ms`);
  assert.equal(f.reads(), f.ids.length);
  for (let pass = 1; pass <= 10; pass += 1) assert.equal(f.shows(stream, time + pass * 100), true);
  assert.equal(f.reads(), 0);
});

test('relancer un geste, ou viser un objet tenu par l’animateur, ne relit rien', t => {
  const f = fixture(t, { count: 10 });
  assert.equal(f.shows({ ids: f.ids }, 0), true);
  assert.equal(f.reads(), 10);
  for (let pass = 1; pass <= 20; pass += 1) assert.equal(f.shows({ ids: [...f.ids] }, pass * 100), true);
  f.db.exec(`INSERT INTO board_facilitator_locks VALUES ('b', 'n3')`);
  for (let pass = 21; pass <= 40; pass += 1) assert.equal(f.shows({ ids: f.ids }, pass * 100), false);
  assert.equal(f.reads(), 0);
});

test('un visiteur ne fait pas relire des objets qu’il ne peut pas déplacer', t => {
  const f = fixture(t, { visitorMoves: () => false });
  for (let pass = 0; pass < 20; pass += 1) assert.equal(f.shows({ ids: f.ids, visitor: true }, pass * 100), false);
  assert.equal(f.reads(), 1);
});

test('des écritures sans fin ne font pas dépasser le débit de lecture', t => {
  const f = fixture(t);
  let characters = 0;
  for (let time = 0; time < 10_000; time += 100) {
    f.db.exec('UPDATE boards SET revision = revision + 1');
    f.shows({ ids: f.ids }, time);
    characters += f.reads() * photo.length;
  }
  assert.ok(characters <= 11 * 8 * 1024 * 1024 + photo.length, `${characters} caractères en 10 s`);
});

test('un verrou posé ou une étape recouvrante arrêtent un geste léger au plus tard après 250 ms', t => {
  const f = fixture(t, { url: '', covered: ({ x }) => x > 100 });
  assert.equal(f.shows({ ids: f.ids }, 0), true);
  f.write('n5', { locked: true });
  assert.equal(f.shows({ ids: f.ids }, 250), false);
  f.write('n5', { locked: false });
  assert.equal(f.shows({ ids: f.ids }, 500), true);
  f.write('n5', { x: 200 });
  assert.equal(f.shows({ ids: f.ids }, 510), false, 'glissé sous une étape masquée, il disparaît aussitôt');
  f.db.exec(`UPDATE board_objects SET deleted = 1 WHERE id = 'n6'`);
  assert.equal(f.shows({ ids: ['n6'] }, 760), false, 'une suppression se voit tout de suite');
});

test('trente gestes simultanés se contrôlent en deux lectures, et chacun garde sa réponse', t => {
  const f = fixture(t, { url: '', count: 230 });
  const streams = Array.from({ length: 30 }, (_, index) => ({ ids: index ? [f.ids[index]] : f.ids.slice(30) }));
  f.pass(streams, 0);
  f.db.exec("INSERT INTO board_facilitator_locks VALUES ('b', 'n7'); UPDATE board_objects SET deleted = 1 WHERE id = 'n9'; INSERT INTO board_objects VALUES ('b', ':hold:n11', '{\"generation\":1,\"token\":\"t\"}', 0, 1)");
  f.queries();
  assert.deepEqual(f.pass(streams, 100).flatMap((shown, index) => shown ? [] : [index]), [7, 9, 11]);
  assert.equal(f.queries(), 2, 'la révision, puis les objets encore libres');
});

test('la grille d’un visiteur se montre en mouvement avec la zone qui l’emporte, jamais seule', t => {
  const f = fixture(t, { count: 3, url: '', visitorCarried: (_, object) => Boolean(object.gridArea || object.frameParentId) });
  f.write('n0', { type: 'frame', w: 100, h: 100 });
  f.write('n1', { type: 'frame', w: 50, h: 50, gridArea: { version: 1, noteIds: ['n2'] } });
  f.write('n2', { type: 'sticky', frameParentId: 'n1' });
  const shown = (ids, kind = 'at') => f.shows({ ids, kind, visitor: true }, 0);
  assert.deepEqual([shown(['n0', 'n1', 'n2']), shown(['n1', 'n2']), shown(['n0', 'n2']), shown(['n2'])], [true, false, false, false]);
  assert.deepEqual(['places', 'scale', 'turn', undefined].map(kind => f.shows({ ids: f.ids, kind, visitor: true }, 0)), [false, false, false, false]);
});
