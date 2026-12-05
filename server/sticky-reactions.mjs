import { invalid, RequestError } from './validation.mjs';

const kinds = ['approve', 'love', 'laugh', 'surprise', 'think', 'celebrate'];
const maxReactionsPerNote = 8192;

export const stickyReactionsSchema = `
  CREATE TABLE IF NOT EXISTS board_sticky_reactions (
    board_id TEXT NOT NULL,
    object_id TEXT NOT NULL,
    created_revision INTEGER NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN (${kinds.map(kind => `'${kind}'`).join(', ')})),
    PRIMARY KEY (board_id, object_id, created_revision, user_id, kind),
    FOREIGN KEY (board_id, object_id) REFERENCES board_objects(board_id, id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE TRIGGER IF NOT EXISTS board_sticky_reactions_end_incarnation
  AFTER UPDATE OF deleted, created_revision, payload ON board_objects
  WHEN EXISTS (SELECT 1 FROM board_sticky_reactions r WHERE r.board_id = OLD.board_id AND r.object_id = OLD.id)
    AND (NEW.deleted <> 0 OR NEW.created_revision <> OLD.created_revision OR json_extract(NEW.payload, '$.type') IS NOT 'sticky')
  BEGIN
    DELETE FROM board_sticky_reactions WHERE board_id = OLD.board_id AND object_id = OLD.id;
  END;
`;

export function stickyReactionInput(input) {
  if (!input || typeof input !== 'object' || Object.keys(input).length !== 3 || !kinds.includes(input.kind)
    || typeof input.present !== 'boolean' || !Number.isSafeInteger(input.createdRevision)) {
    throw invalid('Réaction du post-it invalide.');
  }
  return { kind: input.kind, present: input.present, createdRevision: input.createdRevision };
}

export function createStickyReactions(db) {
  const counts = db.prepare(`SELECT kind, COUNT(*) AS count, MAX(user_id = ?) AS mine FROM board_sticky_reactions
    WHERE board_id = ? AND object_id = ? AND created_revision = ? GROUP BY kind ORDER BY kind`);
  const item = db.prepare(`SELECT 1 FROM board_sticky_reactions
    WHERE board_id = ? AND object_id = ? AND created_revision = ? AND user_id = ? AND kind = ?`);
  const insert = db.prepare(`INSERT INTO board_sticky_reactions (board_id, object_id, created_revision, user_id, kind)
    VALUES (?, ?, ?, ?, ?)`);
  const remove = db.prepare(`DELETE FROM board_sticky_reactions
    WHERE board_id = ? AND object_id = ? AND created_revision = ? AND user_id = ? AND kind = ?`);

  function read(boardId, objectId, createdRevision, userId, writable) {
    const reactions = counts.all(userId, boardId, objectId, createdRevision).map(({ kind, count, mine }) => ({
      kind, count, ...(writable && { mine: Boolean(mine) }),
    }));
    return { createdRevision, writable, reactions };
  }

  function write(boardId, objectId, createdRevision, userId, kind, present) {
    const key = [boardId, objectId, createdRevision, userId, kind];
    if (!present) return remove.run(...key).changes === 1;
    if (item.get(...key)) return false;
    const total = counts.all(userId, boardId, objectId, createdRevision).reduce((sum, { count }) => sum + count, 0);
    if (total >= maxReactionsPerNote) throw new RequestError(409, 'sticky_reactions_full', 'Ce post-it a atteint sa limite de réactions.');
    insert.run(...key);
    return true;
  }

  return { read, write };
}
