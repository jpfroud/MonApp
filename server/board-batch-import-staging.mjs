import { RequestError } from './validation.mjs';

export const importedObjectChunkSize = 256;
export const importedObjectChunkBytes = 256 * 1024;
const stageLifetimeMs = 30 * 60 * 1000;
/** Une préparation que personne ne fait avancer depuis ce temps se garde pour sa reprise, sans prendre la place des autres. */
const stageQuietMs = 60 * 1000;
export const maximumImportStages = 4;
export const importStagingBusy = () => new RequestError(503, 'board_import_staging_busy',
  'Plusieurs imports sont déjà préparés. Réessayez dans un instant.');

export const boardBatchImportStagingSchema = `
  CREATE TABLE IF NOT EXISTS board_batch_import_stages (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id),
    request_id TEXT NOT NULL,
    request_digest TEXT NOT NULL,
    space_id TEXT,
    expires_at INTEGER NOT NULL,
    retiring INTEGER NOT NULL DEFAULT 0 CHECK (retiring IN (0, 1)),
    UNIQUE (user_id, request_id)
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS board_batch_import_stage_boards (
    stage_id TEXT NOT NULL REFERENCES board_batch_import_stages(id) ON DELETE CASCADE,
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0 AND ordinal < 8),
    board_id TEXT NOT NULL UNIQUE REFERENCES boards(id),
    object_count INTEGER NOT NULL CHECK (object_count > 0 AND object_count <= 10000),
    written INTEGER NOT NULL DEFAULT 0 CHECK (written >= 0 AND written <= object_count),
    PRIMARY KEY (stage_id, ordinal)
  ) STRICT, WITHOUT ROWID;
`;

export function createBoardBatchImportStaging(db, { now = Date.now, onRemoved = () => {} } = {}) {
  const lookup = db.prepare('SELECT * FROM board_batch_import_stages WHERE user_id = ? AND request_id = ?');
  const accountStages = db.prepare(`SELECT count(*) AS total, coalesce(max(1 - retiring), 0) AS active
    FROM board_batch_import_stages WHERE user_id = ?`);
  const count = db.prepare('SELECT count(*) AS total FROM board_batch_import_stages WHERE retiring = 0 AND expires_at > ?');
  const create = db.prepare(`INSERT INTO board_batch_import_stages
    (id, user_id, request_id, request_digest, space_id, expires_at) VALUES (?, ?, ?, ?, ?, ?)`);
  const stageBoard = db.prepare(`INSERT INTO board_batch_import_stage_boards
    (stage_id, ordinal, board_id, object_count) VALUES (?, ?, ?, ?)`);
  const stagedBoard = db.prepare(`SELECT staged.*, board.archived, board.owner_id,
    EXISTS (SELECT 1 FROM board_members m WHERE m.board_id = board.id)
      OR EXISTS (SELECT 1 FROM organization_boards p WHERE p.board_id = board.id)
      OR EXISTS (SELECT 1 FROM board_archive_dates a WHERE a.board_id = board.id)
      OR EXISTS (SELECT 1 FROM library_search_documents d WHERE d.board_id = board.id) AS hasPublication
    FROM board_batch_import_stage_boards staged JOIN boards board ON board.id = staged.board_id
    WHERE staged.stage_id = ? ORDER BY staged.ordinal`);
  const advance = db.prepare(`UPDATE board_batch_import_stage_boards SET written = ?
    WHERE stage_id = ? AND ordinal = ? AND written = ?`);
  const touch = db.prepare('UPDATE board_batch_import_stages SET expires_at = ? WHERE id = ? AND retiring = 0');
  const oldest = db.prepare(`SELECT * FROM board_batch_import_stages WHERE retiring = 1 OR expires_at <= ?
    ORDER BY retiring DESC, expires_at, id LIMIT 1`);
  const retire = db.prepare('UPDATE board_batch_import_stages SET retiring = 1 WHERE id = ? AND retiring = 0');
  const objectSizes = db.prepare(`SELECT octet_length(payload) AS bytes FROM board_objects
    WHERE board_id = ? ORDER BY id LIMIT ?`);
  const removeObjects = db.prepare(`DELETE FROM board_objects WHERE board_id = ? AND id IN (
    SELECT id FROM board_objects WHERE board_id = ? ORDER BY id LIMIT ?)`);
  const countObjects = db.prepare('SELECT count(*) AS total FROM board_objects WHERE board_id = ? AND deleted = 0');
  const unlinkBoard = db.prepare('DELETE FROM board_batch_import_stage_boards WHERE stage_id = ? AND ordinal = ?');
  const removeBoard = db.prepare('DELETE FROM boards WHERE id = ? AND archived = 2 AND owner_id = ?');
  const finish = db.prepare('DELETE FROM board_batch_import_stages WHERE id = ?');

  function rows(stage) {
    const boards = stagedBoard.all(stage.id);
    if (boards.some(board => board.archived !== 2 || board.owner_id !== stage.user_id || board.hasPublication)) {
      throw new Error('A reserved import board is no longer private');
    }
    return boards;
  }

  return {
    read(userId, requestId) { return lookup.get(userId, requestId); },
    open(id, userId, { requestId, digest, spaceId }) {
      const account = accountStages.get(userId);
      if (account.active || account.total >= 2 || count.get(now() + stageLifetimeMs - stageQuietMs).total >= maximumImportStages) throw importStagingBusy();
      create.run(id, userId, requestId, digest, spaceId ?? null, now() + stageLifetimeMs);
      return lookup.get(userId, requestId);
    },
    abandon(userId, requestId) {
      const stage = lookup.get(userId, requestId);
      return Boolean(stage && retire.run(stage.id).changes);
    },
    assertCurrent(stage, { digest, spaceId }) {
      if (stage.request_digest !== digest || stage.space_id !== (spaceId ?? null)) {
        throw new RequestError(409, 'board_import_request_changed', 'Cette tentative désigne un autre import.');
      }
      if (stage.retiring || stage.expires_at <= now()) {
        throw new RequestError(409, 'board_import_staging_expired', 'Cette préparation a expiré. Relancez l’import.');
      }
    },
    stageBoard(stageId, ordinal, boardId, objectCount) { stageBoard.run(stageId, ordinal, boardId, objectCount); },
    rows,
    advance(stageId, board, next) {
      if (advance.run(next, stageId, board.ordinal, board.written).changes !== 1) throw new Error('Import checkpoint changed');
      touch.run(now() + stageLifetimeMs, stageId);
    },
    complete(board) { return board.written === board.object_count && countObjects.get(board.board_id).total === board.object_count; },
    finish(stageId) { finish.run(stageId); },
    hasExpired() { return Boolean(oldest.get(now())); },
    prune() {
      const stage = oldest.get(now());
      if (!stage) return false;
      retire.run(stage.id);
      const [board] = rows(stage);
      if (board) {
        const objects = objectSizes.all(board.board_id, importedObjectChunkSize);
        const count = importChunkEnd(objects, 0);
        if (count && removeObjects.run(board.board_id, board.board_id, count).changes !== count) {
          throw new Error('Unable to remove reserved import objects');
        }
        if (count < objects.length || count === importedObjectChunkSize) return true;
        unlinkBoard.run(stage.id, board.ordinal);
        if (removeBoard.run(board.board_id, stage.user_id).changes !== 1) throw new Error('Unable to remove reserved import board');
        onRemoved(board.board_id);
      }
      if (!board || !rows(stage).length) finish.run(stage.id);
      return true;
    },
  };
}

export function importChunkEnd(rows, start) {
  const limit = Math.min(rows.length, start + importedObjectChunkSize);
  let bytes = 0;
  let end = start;
  for (; end < limit; end++) {
    bytes += rows[end].bytes;
    if (end > start && bytes > importedObjectChunkBytes) break;
  }
  return end;
}
