import { addHighlights } from './board-rich-text.mjs';
import { createBoardTextHighlights, joinHighlights, splitHighlights } from './board-text-highlights.mjs';

const formatCheck = `length(CAST(format AS BLOB)) <= 32768 AND json_valid(format) AND json_type(format) = 'object'`;

export const richTextPermitRequired = 'board_rich_text_permit_required';

export const boardRichTextSchema = `
  CREATE TABLE IF NOT EXISTS board_rich_text (
    board_id TEXT NOT NULL,
    object_id TEXT NOT NULL,
    created_revision INTEGER NOT NULL,
    format TEXT CHECK (format IS NULL OR (${formatCheck})),
    PRIMARY KEY (board_id, object_id, created_revision),
    FOREIGN KEY (board_id, object_id) REFERENCES board_objects(board_id, id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS board_deleted_rich_text (
    board_id TEXT NOT NULL,
    delete_revision INTEGER NOT NULL,
    object_id TEXT NOT NULL,
    created_revision INTEGER NOT NULL,
    format TEXT NOT NULL CHECK (${formatCheck}),
    PRIMARY KEY (board_id, delete_revision),
    FOREIGN KEY (board_id, delete_revision) REFERENCES board_object_preimages(board_id, delete_revision) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS board_version_rich_text (
    board_id TEXT NOT NULL,
    version_id TEXT NOT NULL REFERENCES board_versions(id) ON DELETE CASCADE,
    object_id TEXT NOT NULL,
    format TEXT NOT NULL CHECK (${formatCheck}),
    PRIMARY KEY (board_id, version_id, object_id)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS board_version_rich_text_by_version ON board_version_rich_text(version_id);

  -- The unreachable parent makes a surviving permit a deferred constraint error at COMMIT.
  CREATE TABLE IF NOT EXISTS board_rich_text_permit_fence (
    id INTEGER PRIMARY KEY CHECK (id = 0)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS board_rich_text_permits (
    board_id TEXT NOT NULL,
    object_id TEXT NOT NULL,
    transaction_only INTEGER NOT NULL DEFAULT 1 CHECK (transaction_only = 1),
    PRIMARY KEY (board_id, object_id),
    FOREIGN KEY (transaction_only) REFERENCES board_rich_text_permit_fence(id) DEFERRABLE INITIALLY DEFERRED
  ) STRICT, WITHOUT ROWID;

  CREATE TRIGGER IF NOT EXISTS board_rich_text_require_update_permit
  BEFORE UPDATE OF payload, created_revision, deleted, board_id, id ON board_objects
  WHEN EXISTS (
    SELECT 1 FROM board_rich_text r
    WHERE r.board_id = OLD.board_id AND r.object_id = OLD.id AND r.created_revision = OLD.created_revision
  ) AND NOT EXISTS (
    SELECT 1 FROM board_rich_text_permits p WHERE p.board_id = OLD.board_id AND p.object_id = OLD.id
  )
  BEGIN
    SELECT CASE WHEN NEW.deleted IS NOT OLD.deleted OR NEW.created_revision IS NOT OLD.created_revision
      OR NEW.board_id IS NOT OLD.board_id OR NEW.id IS NOT OLD.id
      OR json_extract(NEW.payload, '$.text') IS NOT json_extract(OLD.payload, '$.text')
      OR json_extract(NEW.payload, '$.type') IS NOT json_extract(OLD.payload, '$.type')
      THEN RAISE(ABORT, '${richTextPermitRequired}') END;
  END;
  CREATE TRIGGER IF NOT EXISTS board_rich_text_require_delete_permit
  BEFORE DELETE ON board_objects
  WHEN EXISTS (
    SELECT 1 FROM board_rich_text r
    WHERE r.board_id = OLD.board_id AND r.object_id = OLD.id AND r.created_revision = OLD.created_revision
  ) AND NOT EXISTS (
    SELECT 1 FROM board_rich_text_permits p WHERE p.board_id = OLD.board_id AND p.object_id = OLD.id
  )
  BEGIN
    SELECT RAISE(ABORT, '${richTextPermitRequired}');
  END;
`;

export function prepareActiveRichTextRows(db) {
  return db.prepare(`SELECT r.object_id, r.format FROM board_rich_text r JOIN board_objects o
    ON o.board_id = r.board_id AND o.id = r.object_id AND o.created_revision = r.created_revision
    WHERE r.board_id = ? AND o.deleted = 0 AND r.format IS NOT NULL ORDER BY r.object_id`);
}

/** Un format se lit et s’écrit ici d’un seul tenant ; son surlignage occupe une ligne à part, que la version précédente ne voit pas. */
export function createBoardRichTextStore(db) {
  const highlights = createBoardTextHighlights(db);
  const liveObject = db.prepare(`SELECT payload FROM board_objects
    WHERE board_id = ? AND id = ? AND created_revision = ? AND deleted = 0`);
  const read = db.prepare(`SELECT r.format FROM board_rich_text r JOIN board_objects o
    ON o.board_id = r.board_id AND o.id = r.object_id AND o.created_revision = r.created_revision
    WHERE r.board_id = ? AND r.object_id = ? AND r.created_revision = ? AND o.deleted = 0 AND r.format IS NOT NULL`);
  const active = prepareActiveRichTextRows(db);
  const readSeveral = db.prepare(`SELECT r.object_id, r.created_revision, r.format FROM board_rich_text r JOIN board_objects o
    ON o.board_id = r.board_id AND o.id = r.object_id AND o.created_revision = r.created_revision
    WHERE r.board_id = ? AND r.object_id IN (SELECT value FROM json_each(?)) AND o.deleted = 0 AND r.format IS NOT NULL`);
  const removeObsolete = db.prepare('DELETE FROM board_rich_text WHERE board_id = ? AND object_id = ? AND created_revision != ?');
  const remove = db.prepare('DELETE FROM board_rich_text WHERE board_id = ? AND object_id = ? AND created_revision = ?');
  const removeSeveral = db.prepare('DELETE /* board ?0 */ FROM board_rich_text WHERE board_id = ? AND object_id IN (SELECT value FROM json_each(?))');
  const write = db.prepare(`INSERT INTO board_rich_text (board_id, object_id, created_revision, format) VALUES (?, ?, ?, ?)
    ON CONFLICT (board_id, object_id, created_revision) DO UPDATE SET format = excluded.format`);
  // Même condition que la protection en base, qui refuse sinon toute création à la place d’un texte mis en forme retiré.
  const retired = db.prepare(`SELECT 1 FROM board_rich_text r JOIN board_objects o
    ON o.board_id = r.board_id AND o.id = r.object_id AND o.created_revision = r.created_revision
    WHERE r.board_id = ? AND r.object_id = ? AND o.deleted = 1 AND NOT EXISTS (
      SELECT 1 FROM board_rich_text_permits p WHERE p.board_id = r.board_id AND p.object_id = r.object_id)`);
  const grant = db.prepare('INSERT INTO board_rich_text_permits (board_id, object_id) VALUES (?, ?)');
  const revoke = db.prepare('DELETE FROM board_rich_text_permits WHERE board_id = ? AND object_id = ?');

  const captureDeleted = db.prepare(`INSERT INTO board_deleted_rich_text (board_id, delete_revision, object_id, created_revision, format)
    SELECT r.board_id, p.delete_revision, r.object_id, r.created_revision, r.format
    FROM board_rich_text r JOIN board_object_preimages p ON p.board_id = r.board_id AND p.object_id = r.object_id
    JOIN board_objects o ON o.board_id = r.board_id AND o.id = r.object_id AND o.created_revision = r.created_revision
    WHERE r.board_id = ? AND r.object_id = ? AND r.created_revision = ? AND p.delete_revision = ? AND r.format IS NOT NULL
      AND json_extract(p.payload, '$.text') IS json_extract(o.payload, '$.text')`);
  const retire = db.prepare(`UPDATE board_rich_text SET format = NULL WHERE board_id = ? AND object_id = ?
    AND created_revision = ? AND format IS NOT NULL`);
  const readDeleted = db.prepare(`SELECT r.format FROM board_deleted_rich_text r JOIN board_object_preimages p
    ON p.board_id = r.board_id AND p.delete_revision = r.delete_revision AND p.object_id = r.object_id
    JOIN board_objects o ON o.board_id = r.board_id AND o.id = r.object_id AND o.created_revision = r.created_revision
    WHERE r.board_id = ? AND r.delete_revision = ? AND o.deleted = 1 AND p.expires_at > ?`);

  const deletedLabel = db.prepare(`SELECT p.object_id, json_extract(p.payload, '$.text') AS text, o.created_revision
    FROM board_object_preimages p JOIN board_objects o ON o.board_id = p.board_id AND o.id = p.object_id
    WHERE p.board_id = ? AND p.delete_revision = ? AND o.deleted = 1 AND p.expires_at > ?`);
  const tombstone = db.prepare(`SELECT created_revision FROM board_objects o WHERE board_id = ? AND id = ? AND deleted = 1 AND NOT EXISTS (
    SELECT 1 FROM board_rich_text_permits p WHERE p.board_id = o.board_id AND p.object_id = o.id)`);

  const currentVersion = db.prepare(`SELECT 1 FROM board_versions v JOIN boards b ON b.id = v.board_id AND b.revision = v.revision
    WHERE v.board_id = ? AND v.id = ?`);
  const captureVersion = db.prepare(`WITH version_objects AS MATERIALIZED (
      SELECT json_extract(item.value, '$.id') AS id, json_extract(item.value, '$.text') AS text
      FROM board_versions v, json_each(v.snapshot) item WHERE v.id = ? AND v.board_id = ? AND item.type = 'object'
    )
    INSERT INTO board_version_rich_text (board_id, version_id, object_id, format)
    SELECT r.board_id, ?, r.object_id, r.format FROM board_rich_text r JOIN board_objects o
      ON o.board_id = r.board_id AND o.id = r.object_id AND o.created_revision = r.created_revision
    JOIN version_objects s ON s.id = r.object_id AND s.text IS json_extract(o.payload, '$.text')
    WHERE r.board_id = ? AND o.deleted = 0 AND r.format IS NOT NULL`);
  const version = db.prepare(`SELECT r.object_id, r.format FROM board_version_rich_text r JOIN board_versions v
    ON v.board_id = r.board_id AND v.id = r.version_id WHERE r.board_id = ? AND r.version_id = ? ORDER BY r.object_id`);
  const writeVersionFormat = db.prepare(`INSERT INTO board_version_rich_text (board_id, version_id, object_id, format)
    SELECT board_id, id, ?, ? FROM board_versions WHERE board_id = ? AND id = ?`);

  const textOf = row => row && { text: JSON.parse(row.payload).text };
  let settled;
  const decode = row => row ? JSON.parse(row.format) : null;
  const formats = rows => new Map(rows.map(row => [row.object_id, decode(row)]));
  function requireTransaction() {
    if (!db.isTransaction) throw new Error('Rich text writes require a transaction');
  }

  return {
    read(boardId, objectId, generation) {
      const base = decode(read.get(boardId, objectId, generation));
      const saved = highlights.find(boardId, objectId, generation);
      const current = saved && liveObject.get(boardId, objectId, generation);
      return current ? joinHighlights(base, saved, JSON.parse(current.payload).text) : base;
    },
    /** `read` pour des objets nommés d’avance, en deux demandes. */
    several(boardId, ids) {
      const found = new Map(readSeveral.all(boardId, JSON.stringify(ids)).map(row => [`${row.created_revision} ${row.object_id}`, decode(row)]));
      const marked = highlights.among(boardId, ids);
      return (objectId, generation) => marked.has(objectId) ? this.read(boardId, objectId, generation) : found.get(`${generation} ${objectId}`) ?? null;
    },
    /** Format écrit par quelqu’un qui ne voit pas le surlignage : si son texte est celui d’avant, il en reprend les plages. */
    returning(boardId, objectId, generation, format, text) {
      const marks = highlights.earlier(boardId, objectId, generation, text);
      return marks.length ? addHighlights(format, marks, text) : format;
    },
    active(boardId) {
      const found = formats(active.all(boardId));
      for (const { objectId, saved, text } of highlights.active(boardId)) {
        const format = joinHighlights(found.get(objectId) ?? null, saved, text);
        if (format) found.set(objectId, format);
      }
      return found;
    },
    /** Retiré avec un texte mis en forme, cet objet attend-il un retour dont l’écriture en cours ne s’occupe pas encore ? */
    awaitsReturn(boardId, objectId) {
      if (retired.get(boardId, objectId) !== undefined) return true;
      const generation = tombstone.get(boardId, objectId)?.created_revision;
      return generation !== undefined && highlights.find(boardId, objectId, generation) !== undefined;
    },
    withPermit(boardId, objectId, callback) {
      requireTransaction();
      db.exec('SAVEPOINT board_rich_text_change');
      try {
        grant.run(boardId, objectId);
        settled = undefined;
        const result = callback();
        if (result && typeof result.then === 'function') throw new TypeError('Rich text changes must be synchronous');
        revoke.run(boardId, objectId);
        db.exec('RELEASE board_rich_text_change');
        return result;
      } catch (error) {
        settled = undefined;
        db.exec('ROLLBACK TO board_rich_text_change; RELEASE board_rich_text_change');
        throw error;
      }
    },
    /** Texte que l’écriture en cours vient de donner à un objet : son format, écrit juste après, n’a pas à le relire. `fresh` : le tableau naît, rien n’y précède cet objet. */
    settled(boardId, { id, text }, generation, fresh = false) { settled = { boardId, objectId: id, generation, text, fresh }; },
    write(boardId, objectId, generation, format) {
      requireTransaction();
      const latest = settled;
      settled = undefined;
      const known = latest?.boardId === boardId && latest.objectId === objectId && latest.generation === generation;
      const current = known ? latest : textOf(liveObject.get(boardId, objectId, generation));
      if (!current) throw new Error('Rich text was bound to a different object incarnation');
      if (format?.label && format.label.basis !== (current.text ?? '').replace(/\r\n?/gu, '\n')) {
        throw new Error('Rich text was bound to a different plain text');
      }
      removeObsolete.run(boardId, objectId, generation);
      const { base, marks } = splitHighlights(format);
      if (base === null) remove.run(boardId, objectId, generation);
      else write.run(boardId, objectId, generation, JSON.stringify(base));
      highlights.write(boardId, objectId, generation, marks, current.text, known && latest.fresh);
    },
    /** `write(…, null)` pour plusieurs objets présents ; seuls ceux qui ont été surlignés se relisent un par un. */
    clear(boardId, targets) {
      requireTransaction();
      const marked = highlights.among(boardId, targets.map(({ objectId }) => objectId));
      for (const { objectId, generation } of targets) if (marked.has(objectId)) this.write(boardId, objectId, generation, null);
      const plain = targets.flatMap(({ objectId }) => marked.has(objectId) ? [] : [objectId]);
      if (plain.length) removeSeveral.run(boardId, JSON.stringify(plain));
    },
    captureDeleted(boardId, objectId, generation, deleteRevision) {
      requireTransaction();
      // Only a tombstone without marks remains after the recovery preimage expires.
      captureDeleted.run(boardId, objectId, generation, deleteRevision);
      retire.run(boardId, objectId, generation);
    },
    readDeleted(boardId, deleteRevision, now = Date.now()) {
      const base = decode(readDeleted.get(boardId, deleteRevision, now));
      const label = deletedLabel.get(boardId, deleteRevision, now);
      return label ? joinHighlights(base, highlights.find(boardId, label.object_id, label.created_revision), label.text) : base;
    },
    captureVersion(boardId, versionId) {
      requireTransaction();
      if (!currentVersion.get(boardId, versionId)) throw new Error('Rich text version must use the current board revision');
      captureVersion.run(versionId, boardId, versionId, boardId);
    },
    writeVersionFormats(boardId, versionId, entries) {
      requireTransaction();
      for (const { objectId, format } of entries) {
        if (writeVersionFormat.run(objectId, JSON.stringify(format), boardId, versionId).changes !== 1) {
          throw new Error('Rich text version must belong to the same board');
        }
      }
    },
    highlights,
    version(boardId, versionId) {
      return formats(version.all(boardId, versionId));
    },
  };
}
