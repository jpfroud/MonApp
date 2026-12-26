import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createNoteAuthorAttribution, initializeNoteAuthorAttribution, noteAuthorAttributionSchema } from '../../server/note-author-attribution.mjs';
import { privateWorkshopSchema } from '../../server/private-workshop.mjs';

const item = (id, generation, type = 'sticky') => ({ object: { id, type }, anchor: { id, generation } });
const create = (id, type = 'sticky') => ({ kind: 'create', object: { id, type } });
const deleteNote = id => ({ kind: 'delete', objectId: id });

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`
    CREATE TABLE boards (id TEXT PRIMARY KEY) STRICT;
    CREATE TABLE users (id TEXT PRIMARY KEY) STRICT;
    CREATE TABLE board_objects (
      board_id TEXT NOT NULL REFERENCES boards(id), id TEXT NOT NULL, payload TEXT NOT NULL,
      created_revision INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (board_id, id)
    ) STRICT, WITHOUT ROWID;
    CREATE TABLE board_operations (
      board_id TEXT NOT NULL REFERENCES boards(id), revision INTEGER NOT NULL, user_id TEXT NOT NULL REFERENCES users(id),
      operation_id TEXT NOT NULL, payload TEXT NOT NULL, created_at TEXT NOT NULL,
      PRIMARY KEY (board_id, revision), UNIQUE (board_id, user_id, operation_id)
    ) STRICT, WITHOUT ROWID;
    INSERT INTO boards (id) VALUES ('main'), ('other');
    INSERT INTO users (id) VALUES ('first'), ('namesake'), ('removed'), ('private-author');
  ` + privateWorkshopSchema);
  const operation = db.prepare(`INSERT INTO board_operations (board_id, revision, user_id, operation_id, payload, created_at)
    VALUES (?, ?, ?, ?, ?, '2026-01-01T00:00:00.000Z')`);
  const object = db.prepare(`INSERT INTO board_objects (board_id, id, payload, created_revision, deleted) VALUES (?, ?, '{}', ?, ?)
    ON CONFLICT (board_id, id) DO UPDATE SET created_revision = excluded.created_revision, deleted = excluded.deleted`);
  const mark = db.prepare('INSERT INTO private_workshop_anonymous_operations (board_id, revision) VALUES (?, ?)');
  const names = new Map([['first', 'Camille'], ['namesake', 'Camille']]);
  const lookups = [];
  const configure = () => {
    db.exec(noteAuthorAttributionSchema);
    initializeNoteAuthorAttribution(db);
    return createNoteAuthorAttribution(db, { activeName(boardId, userId) {
      lookups.push([boardId, userId]);
      return names.get(userId);
    } });
  };
  return { db, names, lookups, configure,
    object: (id, generation, { board = 'main', deleted = 0 } = {}) => object.run(board, id, generation, deleted),
    operation: (revision, payload, { board = 'main', author = 'first' } = {}) =>
      operation.run(board, revision, author, `op-${revision}`, typeof payload === 'string' ? payload : JSON.stringify(payload)),
    mark: (revision, board = 'main') => mark.run(board, revision),
  };
}

test('attribution uses the exact sticky creation, an active name, and the previous deletion index', t => {
  const f = fixture(t);
  const rows = [
    [1, create('first-note')], [2, create('same-author')], [3, create('namesake-note'), 'namesake'],
    [4, create('removed-author'), 'removed'], [5, create('older-note')], [6, deleteNote('older-note')],
    [7, create('older-note'), 'namesake'], [8, create('different-id')], [9, create('wrong-type', 'rect')],
    [10, '{bad json'], [11, { kind: 'update', objectId: 'update-only' }],
    [12, create('stale-selection')], [13, create('deleted-selection')], [-1, create('imported')],
  ];
  for (const [revision, payload, author] of rows) f.operation(revision, payload, { author });
  f.operation(1, deleteNote('first-note'), { board: 'other' });
  const candidates = [item('first-note', 1), item('same-author', 2), item('namesake-note', 3), item('removed-author', 4),
    item('older-note', 7), item('wrong-id', 8), item('wrong-type', 9), item('malformed', 10), item('update-only', 11),
    item('imported', -1), item('absent-creation', 14), item('stale-selection', 12), item('deleted-selection', 13)];
  for (const entry of candidates) f.object(entry.object.id, entry.anchor.generation);
  f.object('stale-selection', 15);
  f.object('deleted-selection', 13, { deleted: 1 });

  const read = f.configure();
  const authors = read('main', [...candidates, item('not-a-sticky', 12, 'rect')]);
  const first = { kind: 'active', key: 'first', name: 'Camille' };
  assert.deepEqual(authors, new Map([
    ['first-note', first], ['same-author', first], ['namesake-note', { kind: 'active', key: 'namesake', name: 'Camille' }],
    ...candidates.slice(3).map(({ object }) => [object.id, { kind: 'unknown' }]),
  ]));
  assert.deepEqual(f.lookups.toSorted(), [['main', 'first'], ['main', 'namesake'], ['main', 'removed']]);
  f.names.delete('first');
  f.names.set('namesake', 'Nouveau nom');
  assert.deepEqual(read('main', candidates.slice(0, 3)), new Map([
    ['first-note', { kind: 'unknown' }], ['same-author', { kind: 'unknown' }],
    ['namesake-note', { kind: 'active', key: 'namesake', name: 'Nouveau nom' }],
  ]));
});

test('anonymous marks backfill and survive restoration of an ID without carrying an author', t => {
  const f = fixture(t);
  f.operation(1, create('old-anonymous'), { author: 'private-author' });
  f.mark(1);
  f.operation(2, deleteNote('old-anonymous'));
  f.operation(3, create('old-anonymous'));
  f.object('old-anonymous', 3);
  f.operation(4, create('not-a-note', 'rect'), { author: 'private-author' });
  f.mark(4);
  f.operation(1, create('old-anonymous'), { board: 'other' });
  f.object('old-anonymous', 1, { board: 'other' });
  const read = f.configure();

  // A previous runtime writes the existing operation and marker, without calling the new module.
  f.db.exec('BEGIN');
  f.operation(5, create('rolled-back'), { author: 'private-author' });
  f.mark(5);
  f.db.exec('ROLLBACK');
  f.db.exec('BEGIN');
  f.operation(5, create('new-anonymous'), { author: 'private-author' });
  f.object('new-anonymous', 5);
  f.mark(5);
  f.db.exec('COMMIT');
  f.operation(6, deleteNote('new-anonymous'));
  f.operation(7, create('new-anonymous'), { author: 'namesake' });
  f.object('new-anonymous', 7);

  const marked = [item('old-anonymous', 3), item('new-anonymous', 7)];
  const expected = new Map(marked.map(({ object }) => [object.id, { kind: 'anonymous' }]));
  assert.deepEqual(read('main', marked), expected);
  assert.deepEqual(f.lookups, []);
  assert.deepEqual(read('other', [item('old-anonymous', 1)]).get('old-anonymous'),
    { kind: 'active', key: 'first', name: 'Camille' });
  assert.deepEqual(f.db.prepare('SELECT * FROM board_anonymous_note_attributions ORDER BY object_id').all()
    .map(row => ({ ...row })), ['new-anonymous', 'not-a-note', 'old-anonymous'].map(object_id => ({ board_id: 'main', object_id })), 'une forme garde son secret comme un post-it');

  f.db.prepare('DELETE FROM board_operations WHERE board_id = ? AND revision IN (1, 5)').run('main');
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM private_workshop_anonymous_operations WHERE board_id = ? AND revision IN (1, 5)')
    .get('main').n, 0);
  assert.deepEqual(f.configure()('main', marked), expected);
  assert.deepEqual(f.lookups, [['other', 'first']]);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM board_note_attribution_migrations').get().n, 2);
  assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(), []);
});
