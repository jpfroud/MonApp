import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { boardRichTextSchema, createBoardRichTextStore, richTextPermitRequired } from '../../server/board-rich-text-store.mjs';

const legacySchema = `
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS boards (id TEXT PRIMARY KEY, revision INTEGER NOT NULL) STRICT;
  CREATE TABLE IF NOT EXISTS board_objects (
    board_id TEXT NOT NULL REFERENCES boards(id), id TEXT NOT NULL, payload TEXT NOT NULL, created_revision INTEGER NOT NULL,
    deleted INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (board_id, id)
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS board_object_preimages (
    board_id TEXT NOT NULL REFERENCES boards(id), object_id TEXT NOT NULL, delete_revision INTEGER NOT NULL, expires_at INTEGER NOT NULL, payload TEXT NOT NULL,
    PRIMARY KEY (board_id, delete_revision), UNIQUE (board_id, object_id),
    FOREIGN KEY (board_id, object_id) REFERENCES board_objects(board_id, id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS board_versions (
    id TEXT NOT NULL UNIQUE, board_id TEXT NOT NULL REFERENCES boards(id), revision INTEGER NOT NULL, snapshot TEXT NOT NULL
  ) STRICT;
`;

const object = (text, id = 'rich') => ({ id, type: 'sticky', text, x: 0 });
const format = (basis, defaults = { family: 'serif' }) => ({ version: 1, label: { basis, defaults } });
const destination = 'https://example.test/texte-synthetique';
const linked = { version: 1, label: { ...format('Texte').label, runs: [{ start: 0, end: 5, link: destination }] } };
const errorIsGuard = error => error.message === richTextPermitRequired;

function open(path = ':memory:', compatible = false) {
  const db = new DatabaseSync(path);
  db.exec(legacySchema);
  if (compatible) db.exec(boardRichTextSchema);
  return db;
}

function transact(db, change) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = change();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function seed(db) {
  db.exec("INSERT INTO boards VALUES ('alpha', 7), ('bravo', 7)");
  const insert = db.prepare('INSERT INTO board_objects (board_id, id, payload, created_revision) VALUES (?, ?, ?, ?)');
  insert.run('alpha', 'rich', JSON.stringify(object('Texte')), 2);
  insert.run('alpha', 'plain', JSON.stringify(object('Simple', 'plain')), 3);
  insert.run('bravo', 'rich', JSON.stringify(object('Autre tableau')), 2);
}

function legacyWriter(db) {
  const read = db.prepare('SELECT payload, created_revision, deleted FROM board_objects WHERE board_id = ? AND id = ?');
  const update = db.prepare('UPDATE board_objects SET payload = ? WHERE board_id = ? AND id = ?');
  const remove = db.prepare('UPDATE board_objects SET deleted = 1 WHERE board_id = ? AND id = ?');
  const restore = db.prepare('UPDATE board_objects SET payload = ?, created_revision = ?, deleted = 0 WHERE board_id = ? AND id = ?');
  return {
    read(board = 'alpha', id = 'rich') { return read.get(board, id); },
    update(patch, board = 'alpha', id = 'rich') { return update.run(JSON.stringify({ ...JSON.parse(read.get(board, id).payload), ...patch }), board, id); },
    remove(board = 'alpha', id = 'rich') { return remove.run(board, id); },
    restore(text, generation, board = 'alpha', id = 'rich') { return restore.run(JSON.stringify(object(text, id)), generation, board, id); },
  };
}

test('historical SQLite writers keep the plain scene and cannot invalidate confirmed marks after a return', t => {
  const directory = mkdtempSync(join(tmpdir(), 'canevif-rich-text-'));
  const file = join(directory, 'map.sqlite');
  t.after(() => {
    rmSync(file, { force: true });
    rmdirSync(directory);
  });
  {
    using db = open(file);
    seed(db);
    legacyWriter(db).update({ x: 8 });
  }
  {
    using db = open(file, true);
    const store = createBoardRichTextStore(db);
    const writer = legacyWriter(db);
    transact(db, () => store.write('alpha', 'rich', 2, linked));
    transact(db, () => store.withPermit('alpha', 'rich', () => {
      writer.update({ text: 'Texte enrichi' });
      store.write('alpha', 'rich', 2, format('Texte enrichi', { underline: true }));
    }));
    assert.deepEqual(store.read('alpha', 'rich', 2), format('Texte enrichi', { underline: true }));
  }
  {
    using db = open(file);
    const writer = legacyWriter(db);
    assert.throws(() => transact(db, () => {
      writer.update({ text: 'Tentative' });
      writer.update({ text: 'Texte enrichi' });
    }), errorIsGuard);
    assert.throws(() => writer.remove(), errorIsGuard);
    assert.throws(() => writer.restore('Texte enrichi', 11), errorIsGuard);
    assert.throws(() => writer.update({ type: 'document' }), errorIsGuard);
    writer.update({ x: 45, locked: true });
    writer.update({ text: 'Édition simple' }, 'alpha', 'plain');
    writer.update({ text: 'Édition sur le tableau voisin' }, 'bravo');
    const raw = JSON.parse(writer.read().payload);
    assert.deepEqual(raw, { ...object('Texte enrichi'), x: 45, locked: true });
    assert.equal(JSON.parse(writer.read('alpha', 'plain').payload).text, 'Édition simple');
    assert.equal(JSON.parse(writer.read('bravo').payload).text, 'Édition sur le tableau voisin');
  }
  {
    using db = open(file, true);
    const store = createBoardRichTextStore(db);
    assert.deepEqual(store.read('alpha', 'rich', 2), format('Texte enrichi', { underline: true }));
    assert.equal(store.read('alpha', 'rich', 11), null);
    assert.equal(store.read('bravo', 'rich', 2), null);
    assert.deepEqual([...store.active('alpha').keys()], ['rich']);
  }
});

test('the object permit scopes writes, rolls back a failed callback, and cannot survive commit', () => {
  using db = open(':memory:', true);
  seed(db);
  const store = createBoardRichTextStore(db);
  const writer = legacyWriter(db);
  transact(db, () => {
    store.write('alpha', 'rich', 2, linked);
    store.write('bravo', 'rich', 2, format('Autre tableau'));
  });
  assert.throws(() => store.withPermit('alpha', 'rich', () => writer.update({ text: 'Hors transaction' })), /require a transaction/);
  transact(db, () => {
    assert.throws(() => store.withPermit('alpha', 'rich', () => writer.update({ text: 'Autre portée' }, 'bravo')), errorIsGuard);
    assert.throws(() => store.withPermit('alpha', 'rich', () => {
      writer.update({ text: 'Texte modifié' });
      store.write('alpha', 'rich', 2, format('Une base différente'));
    }), /different plain text/);
    assert.throws(() => store.withPermit('alpha', 'rich', () => {
      writer.update({ text: 'Texte modifié' });
      return Promise.resolve();
    }), /must be synchronous/);
    assert.throws(() => writer.update({ text: 'Le permis est déjà fermé' }), errorIsGuard);
    writer.update({ x: 11 });
  });
  assert.equal(JSON.parse(writer.read().payload).text, 'Texte');
  assert.deepEqual(store.read('alpha', 'rich', 2), linked);
  assert.throws(() => transact(db, () => {
    db.prepare('INSERT INTO board_rich_text_permits (board_id, object_id) VALUES (?, ?)').run('alpha', 'rich');
  }), /FOREIGN KEY constraint failed/);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM board_rich_text_permits').get().count, 0);
});

test('recovery requires the exact tombstone and removes marks with the expired preimage', () => {
  using db = open(':memory:', true);
  seed(db);
  const store = createBoardRichTextStore(db);
  const writer = legacyWriter(db);
  const preimage = db.prepare('INSERT INTO board_object_preimages VALUES (?, ?, ?, ?, ?)');
  const validUntil = 100;
  function deleteNote(generation, deletion) {
    transact(db, () => store.withPermit('alpha', 'rich', () => {
      preimage.run('alpha', 'rich', deletion, validUntil, writer.read().payload);
      store.captureDeleted('alpha', 'rich', generation, deletion);
      writer.remove();
    }));
  }
  transact(db, () => store.write('alpha', 'rich', 2, linked));
  deleteNote(2, 8);
  assert.equal(store.read('alpha', 'rich', 2), null);
  assert.equal(store.active('alpha').size, 0);
  assert.deepEqual(store.readDeleted('alpha', 8, validUntil - 1), linked);
  assert.equal(store.readDeleted('alpha', 8, validUntil), null);
  assert.equal(store.readDeleted('bravo', 8, validUntil - 1), null);
  assert.equal(store.readDeleted('alpha', 7, validUntil - 1), null);
  assert.throws(() => writer.restore('Texte', 9), errorIsGuard);
  transact(db, () => store.withPermit('alpha', 'rich', () => {
    const recovered = store.readDeleted('alpha', 8, validUntil - 1);
    writer.restore('Texte', 9);
    db.exec("DELETE FROM board_object_preimages WHERE board_id = 'alpha'");
    store.write('alpha', 'rich', 9, recovered);
  }));
  assert.equal(store.readDeleted('alpha', 8, validUntil - 1), null);
  assert.equal(store.read('alpha', 'rich', 2), null);
  assert.deepEqual(store.read('alpha', 'rich', 9), linked);

  deleteNote(9, 10);
  db.exec("DELETE FROM board_object_preimages WHERE board_id = 'alpha'");
  assert.equal(store.readDeleted('alpha', 10, validUntil - 1), null);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM board_deleted_rich_text').get().count, 0);
  assert.equal(db.prepare("SELECT format FROM board_rich_text WHERE board_id = 'alpha' AND object_id = 'rich'").get().format, null);
  assert.throws(() => writer.restore('Texte', 11), errorIsGuard);
  transact(db, () => store.withPermit('alpha', 'rich', () => {
    writer.restore('Nouvelle note simple', 11);
    store.write('alpha', 'rich', 11, null);
  }));
  assert.equal(store.read('alpha', 'rich', 11), null);
  writer.update({ text: 'Édition simple après recréation' });
});

test('a saved version owns a frozen sidecar and its legacy snapshot stays plain', () => {
  using db = open(':memory:', true);
  seed(db);
  const store = createBoardRichTextStore(db);
  const writer = legacyWriter(db);
  const versions = db.prepare('INSERT INTO board_versions VALUES (?, ?, ?, ?)');
  transact(db, () => {
    store.write('alpha', 'rich', 2, linked);
    store.write('alpha', 'plain', 3, format('Simple'));
    versions.run('v1', 'alpha', 7, JSON.stringify([JSON.parse(writer.read().payload)]));
    store.captureVersion('alpha', 'v1');
  });
  const raw = db.prepare("SELECT snapshot FROM board_versions WHERE id = 'v1'").get().snapshot;
  assert.equal(raw.includes(destination), false);
  assert.deepEqual(JSON.parse(raw), [object('Texte')]);
  assert.deepEqual(store.version('alpha', 'v1').get('rich'), linked);
  assert.equal(store.version('alpha', 'v1').has('plain'), false);
  assert.equal(store.version('bravo', 'v1').size, 0);
  transact(db, () => store.withPermit('alpha', 'rich', () => {
    writer.update({ text: 'Édition ultérieure' });
    store.write('alpha', 'rich', 2, format('Édition ultérieure'));
    db.exec("UPDATE boards SET revision = 8 WHERE id = 'alpha'");
  }));
  assert.throws(() => transact(db, () => store.captureVersion('alpha', 'v1')), /current board revision/);
  assert.deepEqual(store.version('alpha', 'v1').get('rich'), linked);
  db.exec("DELETE FROM board_versions WHERE id = 'v1'");
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM board_version_rich_text').get().count, 0);
});
