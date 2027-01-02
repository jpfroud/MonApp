import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { attachmentId, attachmentLimits, attachmentName, attachmentStorage, attachmentVersion, boardAttachmentsSchema, createBoardAttachments } from '../../server/board-attachments.mjs';
import { RequestError } from '../../server/validation.mjs';

const initialTime = Date.UTC(2026, 0, 1);
const text = (name = 'Notes.txt', contents = 'Résumé synthétique', id = randomUUID()) => ({ id, name, bytes: Buffer.from(contents) });
const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`PRAGMA foreign_keys = ON;
    CREATE TABLE boards (id TEXT PRIMARY KEY, archived INTEGER NOT NULL DEFAULT 0, owner_id TEXT NOT NULL DEFAULT 'owner') STRICT;
    CREATE TABLE organizations (id TEXT PRIMARY KEY) STRICT;
    CREATE TABLE organization_boards (board_id TEXT PRIMARY KEY, organization_id TEXT NOT NULL) STRICT;
    CREATE TABLE users (id TEXT PRIMARY KEY) STRICT;
    CREATE TABLE board_archive_dates (board_id TEXT PRIMARY KEY REFERENCES boards(id) ON DELETE CASCADE, archived_at INTEGER NOT NULL) STRICT;
    CREATE TABLE members (board_id TEXT NOT NULL REFERENCES boards(id), user_id TEXT NOT NULL REFERENCES users(id),
      role TEXT NOT NULL, write_scope TEXT, PRIMARY KEY (board_id, user_id)) STRICT;
    INSERT INTO boards (id) VALUES ('board-a'), ('board-b');
    INSERT INTO users VALUES ('owner'), ('editor'), ('reader'), ('outsider');
    INSERT INTO members VALUES ('board-a', 'owner', 'owner', 'scope-a-owner'), ('board-a', 'editor', 'editor', 'scope-a-editor'),
      ('board-a', 'reader', 'viewer', NULL), ('board-b', 'owner', 'owner', 'scope-b-owner');
    ${boardAttachmentsSchema}`);
  const access = db.prepare(`SELECT m.role, m.write_scope FROM members m JOIN boards b ON b.id = m.board_id
    WHERE m.board_id = ? AND m.user_id = ? AND b.archived = 0`);
  function requireBoard(boardId, userId) {
    const row = access.get(boardId, userId);
    if (!row) throw new RequestError(404, 'board_not_found', 'Tableau introuvable.');
    return row;
  }
  function requireWriteBoard(boardId, userId, scope) {
    const row = requireBoard(boardId, userId);
    if (!['owner', 'editor'].includes(row.role)) throw new RequestError(403, 'forbidden', 'Action interdite.');
    if (row.write_scope !== scope) throw new RequestError(403, 'write_scope_changed', 'Édition indisponible.');
    return row;
  }
  function transaction(work, mode = 'IMMEDIATE') {
    db.exec(`BEGIN ${mode}`);
    try { const result = work(); db.exec('COMMIT'); return result; }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  let time = initialTime;
  const options = { requireBoard, requireWriteBoard, transaction, now: () => time };
  const files = createBoardAttachments(db, options);
  const put = input => files.put('board-a', 'owner', 'scope-a-owner', input);
  const list = () => files.list('board-a', 'owner');
  const advance = elapsed => { time += elapsed; };
  const countBlobs = () => db.prepare('SELECT count(*) AS total FROM board_attachment_blobs').get().total;
  return { db, files, transaction, options, put, list, advance, countBlobs };
}

test('attachments validate canonical names and bytes and reveal metadata to current board members only', t => {
  const { files, put, list, countBlobs } = fixture(t);
  const original = text('  Compte-rendu re\u0301union.TXT  ');
  const { file, changed } = put(original);
  assert.equal(changed, true);
  assert.deepEqual(file, { id: original.id, name: 'Compte-rendu réunion.TXT', byteLength: original.bytes.length, mediaType: 'text/plain',
    version: 1, createdAt: new Date(initialTime).toISOString(), deletedAt: null, undoUntil: null });
  assert.equal(attachmentId(original.id.toUpperCase()), original.id);
  assert.throws(() => attachmentId('arbitrary'), { status: 400 });
  assert.throws(() => attachmentVersion('1'), { status: 400 });
  for (const name of ['../notes.txt', 'CON .pdf', 'fake\rname.txt', '.hidden.pdf', 'notes\u202ecsv.txt', 'é'.repeat(130) + '.txt']) {
    assert.throws(() => attachmentName(name), { status: 400 });
  }
  for (const [name, bytes] of [['document.html', Buffer.from('text')], ['document.pdf', Buffer.from('not PDF')],
    ['fake.pdf', Buffer.from('%PDF-').map(byte => byte | 128)], ['photos.png', Buffer.from('not PNG')],
    ['data.csv', Buffer.from([0xc0, 0xaf])], ['data.txt', Buffer.from('not\0allowed')]]) {
    assert.throws(() => put({ id: randomUUID(), name, bytes }), { status: 415, code: 'unsupported_attachment_type' });
  }
  assert.throws(() => put(text('Empty.txt', '')), { status: 400 });
  assert.throws(() => put({ id: randomUUID(), name: 'Huge.png', bytes: Buffer.alloc(attachmentLimits.fileBytes + 1) }),
    { status: 413, code: 'attachment_too_large' });
  assert.deepEqual(files.list('board-a', 'reader'), list());
  assert.throws(() => files.list('board-a', 'outsider'), { status: 404 });
  assert.throws(() => files.download('board-b', 'owner', original.id), { status: 404, code: 'attachment_not_found' });
  assert.throws(() => files.download('board-a', 'outsider', original.id), { status: 404 });
  assert.throws(() => files.put('board-a', 'reader', null, text()), { status: 403 });
  assert.deepEqual(files.download('board-a', 'reader', original.id, true), { file, bytes: null });
  const download = files.download('board-a', 'reader', original.id);
  assert.deepEqual(download.file, file);
  assert.deepEqual(Buffer.from(download.bytes), original.bytes);
  assert.deepEqual(list().quota, { files: 1, bytes: original.bytes.length, maxFiles: 50, maxBytes: 40 * 1024 * 1024, maxFileBytes: 8 * 1024 * 1024 });
  assert.equal(countBlobs(), 1);
});

test('upload retries and attachment mutations respect identity, stale write scopes and compare-and-swap', t => {
  const { db, files, options, put, list, advance, countBlobs } = fixture(t);
  const input = text();
  const { file } = put(input);
  const restarted = createBoardAttachments(db, options);
  assert.deepEqual(restarted.put('board-a', 'owner', 'scope-a-owner', input), { file, changed: false });
  assert.throws(() => put({ ...input, bytes: Buffer.from('Changed') }), { code: 'attachment_conflict' });
  assert.throws(() => files.put('board-a', 'editor', 'scope-a-editor', input), { code: 'attachment_conflict' });
  db.exec("UPDATE members SET write_scope = 'fresh' WHERE user_id = 'editor'");
  assert.throws(() => files.put('board-a', 'editor', 'scope-a-editor', text()), { code: 'write_scope_changed' });
  assert.throws(() => files.remove('board-a', 'editor', 'scope-a-editor', file.id, 1), { code: 'write_scope_changed' });

  const removed = files.remove('board-a', 'owner', 'scope-a-owner', file.id, 1);
  assert.equal(removed.changed, true);
  assert.equal(removed.file.version, 2);
  assert.equal(removed.file.undoUntil, new Date(initialTime + attachmentLimits.undoMs).toISOString());
  assert.deepEqual(files.remove('board-a', 'owner', 'scope-a-owner', file.id, 1), { file: removed.file, changed: false });
  assert.throws(() => put(input), { code: 'attachment_removed' });
  assert.throws(() => files.download('board-a', 'reader', file.id), { status: 404 });
  assert.deepEqual(list().deleted, [removed.file]);
  assert.deepEqual(files.list('board-a', 'reader').deleted, []);
  assert.equal(list().quota.files, 1);

  const restored = files.restore('board-a', 'owner', 'scope-a-owner', file.id, 2);
  assert.equal(restored.file.version, 3);
  assert.deepEqual(files.restore('board-a', 'owner', 'scope-a-owner', file.id, 2), { file: restored.file, changed: false });
  assert.throws(() => files.remove('board-a', 'owner', 'scope-a-owner', file.id, 1), { code: 'attachment_changed' });
  assert.deepEqual(Buffer.from(files.download('board-a', 'reader', file.id).bytes), input.bytes);
  files.remove('board-a', 'owner', 'scope-a-owner', file.id, 3);
  advance(attachmentLimits.undoMs);
  assert.throws(() => files.restore('board-a', 'owner', 'scope-a-owner', file.id, 4), { code: 'attachment_expired' });
  assert.equal(list().deleted.length, 0);
  assert.equal(files.pruneExpired({ limit: 1 }), 1);
  assert.equal(files.pruneExpired(), 0);
  assert.equal(countBlobs(), 0);
  assert.throws(() => put(input), { code: 'attachment_removed' });
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('direct copies are atomic, independent of original permissions and retain bytes through board archive', t => {
  const { db, files, put, transaction, countBlobs, advance } = fixture(t);
  const input = text('Partager.csv', 'titre\nmon tableau\n');
  put(input);
  const retired = put(text('Intermédiaire.txt')).file;
  files.remove('board-a', 'owner', 'scope-a-owner', retired.id, 1);
  assert.throws(() => files.copyActive('board-a', 'board-b', 'owner'), /requires a transaction/u);
  assert.throws(() => transaction(() => {
    assert.equal(files.copyActive('board-a', 'board-b', 'owner'), 1);
    throw new Error('synthetic rollback');
  }), /synthetic rollback/u);
  assert.deepEqual(files.list('board-b', 'owner').files, []);
  assert.equal(transaction(() => files.copyActive('board-a', 'board-b', 'owner')), 1);
  const [copy] = files.list('board-b', 'owner').files;
  assert.notEqual(copy.id, input.id);
  assert.equal(copy.name, input.name);
  assert.equal(countBlobs(), 2);
  assert.throws(() => files.download('board-b', 'reader', copy.id), { status: 404 });
  const archive = () => db.exec(`UPDATE boards SET archived = 1 WHERE id = 'board-a';
    INSERT INTO board_archive_dates VALUES ('board-a', ${initialTime});`);
  archive();
  assert.throws(() => files.download('board-a', 'owner', input.id), { status: 404 });
  assert.equal(files.pruneExpired({ limit: 1, archivedBefore: initialTime - 1 }), 0);
  db.exec("UPDATE boards SET archived = 0 WHERE id = 'board-a'; DELETE FROM board_archive_dates WHERE board_id = 'board-a'");
  assert.deepEqual(Buffer.from(files.download('board-a', 'owner', input.id).bytes), input.bytes);
  archive();
  assert.equal(files.pruneExpired({ limit: 1, archivedBefore: initialTime }), 1);
  assert.equal(files.pruneExpired({ limit: 1, archivedBefore: initialTime }), 1);
  assert.equal(countBlobs(), 1);
  assert.deepEqual(Buffer.from(files.download('board-b', 'owner', copy.id).bytes), input.bytes);
  files.remove('board-b', 'owner', 'scope-b-owner', copy.id, 1);
  advance(attachmentLimits.undoMs);
  assert.equal(files.pruneExpired(), 1);
  assert.equal(countBlobs(), 0);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('board limits reserve undo bytes and cap many small uploads', t => {
  const { files, put, list, advance, countBlobs } = fixture(t);
  const bytes = Buffer.alloc(attachmentLimits.fileBytes);
  pngSignature.copy(bytes);
  let first;
  for (let index = 0; index < 5; index++) {
    const { file } = put({ id: randomUUID(), name: `${index}.png`, bytes });
    first ??= file;
  }
  assert.equal(list().quota.bytes, attachmentLimits.boardBytes);
  assert.throws(() => put(text()), { code: 'attachment_quota' });
  files.remove('board-a', 'owner', 'scope-a-owner', first.id, 1);
  assert.throws(() => put(text()), { code: 'attachment_quota' });
  advance(attachmentLimits.undoMs);
  for (let index = 0; index < attachmentLimits.boardFiles - 4; index++) put(text(`${index}.txt`, 'a'));
  assert.equal(list().quota.files, attachmentLimits.boardFiles);
  assert.equal(countBlobs(), attachmentLimits.boardFiles);
  assert.throws(() => put(text()), { code: 'attachment_quota' });
});

test('la place de l’installation se règle, et un compte laisse le dernier quart aux autres', t => {
  const { db, options, transaction } = fixture(t);
  assert.equal(attachmentStorage({}).bytes, attachmentLimits.serviceBytes);
  assert.equal(attachmentStorage({ CANEVIF_FILES_MAX_MIB: '2048' }).bytes, 2048 * 1024 * 1024);
  for (const wrong of ['12', '1e9', '-600', 'beaucoup']) assert.throws(() => attachmentStorage({ CANEVIF_FILES_MAX_MIB: wrong }), /CANEVIF_FILES_MAX_MIB/u);
  const files = createBoardAttachments(db, { ...options, storage: { bytes: 400, share: 100, reserve: 100 } });
  const put = (board, user, bytes) => files.put(board, user, `scope-${board.at(-1)}-${user}`, { ...text(), bytes: Buffer.alloc(bytes, 65) });
  put('board-a', 'owner', 290);
  assert.throws(() => put('board-a', 'owner', 20), { code: 'attachment_share_full' });
  // Le tableau d’à côté, dans un espace, garde de la place.
  db.exec("INSERT INTO organizations VALUES ('espace'), ('voisin')");
  db.exec("INSERT INTO organization_boards VALUES ('board-b', 'espace')");
  put('board-b', 'owner', 45);
  // Une copie partage les octets de l’original.
  db.exec("INSERT INTO boards (id) VALUES ('board-c')");
  db.exec("INSERT INTO organization_boards VALUES ('board-c', 'espace')");
  transaction(() => files.copyActive('board-b', 'board-c', 'owner'));
  put('board-b', 'owner', 45);
  assert.throws(() => put('board-b', 'owner', 25), { code: 'attachment_service_full' });
  // Un autre espace a un fichier : la part joue.
  db.exec("INSERT INTO boards (id) VALUES ('board-d')");
  db.exec("INSERT INTO organization_boards VALUES ('board-d', 'voisin')");
  db.exec("INSERT INTO members VALUES ('board-d', 'owner', 'owner', 'scope-d-owner')");
  const { file } = put('board-d', 'owner', 1);
  assert.throws(() => put('board-b', 'owner', 15), { code: 'attachment_share_full' });
  // Il le retire tout à fait : l’espace restant dispose de toute la place.
  db.prepare('UPDATE board_attachments SET deleted_at = 1, undo_until = 1, blob_id = NULL WHERE id = ?').run(file.id);
  put('board-b', 'owner', 15);
});

test('cent mille fichiers ajoutés par d’autres ne ferment pas l’ajout à toute l’installation', t => {
  const { db, put } = fixture(t);
  db.exec(`INSERT INTO board_attachments (board_id, id, uploader_id, name, media_type, byte_length, digest, created_at, deleted_at, undo_until)
    WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 100000)
    SELECT 'board-b', printf('%036d', i), 'owner', 'Ancien.txt', 'text/plain', 1, '${'0'.repeat(64)}', 1, 2, 3 FROM n`);
  assert.equal(put(text()).changed, true);
});
