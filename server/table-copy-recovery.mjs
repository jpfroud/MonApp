import { deletedObjectRecoveryWindowMs } from './deleted-objects.mjs';

const boardLimit = 100;
const serviceLimit = 2_048;

export const tableCopyRecoverySchema = `
  CREATE TABLE IF NOT EXISTS board_table_copy_recovery (
    ordinal INTEGER PRIMARY KEY, board_id TEXT NOT NULL, object_id TEXT NOT NULL, generation INTEGER NOT NULL,
    deletion_revision INTEGER NOT NULL, expires_at INTEGER NOT NULL,
    UNIQUE (board_id, object_id),
    FOREIGN KEY (board_id, object_id) REFERENCES board_objects(board_id, id) ON DELETE CASCADE
  ) STRICT;
  CREATE INDEX IF NOT EXISTS board_table_copy_recovery_board ON board_table_copy_recovery(board_id, ordinal);
  CREATE INDEX IF NOT EXISTS board_table_copy_recovery_expiry ON board_table_copy_recovery(expires_at, ordinal);
`;

export function createTableCopyRecovery(db, transaction, { now, removeSidecars }) {
  const insert = db.prepare(`INSERT INTO board_table_copy_recovery (board_id, object_id, generation, deletion_revision, expires_at)
    VALUES (?, ?, ?, ?, ?)`);
  const remove = db.prepare('DELETE FROM board_table_copy_recovery WHERE board_id = ? AND object_id = ?');
  const find = db.prepare(`SELECT 1 FROM board_table_copy_recovery
    WHERE board_id = ? AND object_id = ? AND generation = ? AND deletion_revision = ? AND expires_at > ?`);
  const trimBoard = db.prepare(`SELECT board_id, object_id, generation FROM board_table_copy_recovery WHERE board_id = ?
    ORDER BY ordinal DESC LIMIT -1 OFFSET ${boardLimit}`);
  const trimService = db.prepare(`SELECT board_id, object_id, generation FROM board_table_copy_recovery
    ORDER BY ordinal DESC LIMIT -1 OFFSET ${serviceLimit}`);
  const expired = db.prepare(`SELECT board_id, object_id, generation FROM board_table_copy_recovery
    WHERE expires_at <= ? ORDER BY expires_at, ordinal LIMIT 64`);

  function discard(rows) {
    for (const { board_id, object_id, generation } of rows) {
      removeSidecars(board_id, object_id, generation);
      remove.run(board_id, object_id);
    }
  }

  return {
    hold(boardId, objectId, generation, revision) {
      if (!db.isTransaction) throw new Error('Table copy recovery requires a transaction');
      insert.run(boardId, objectId, generation, revision, now() + deletedObjectRecoveryWindowMs);
      discard(trimBoard.all(boardId));
      discard(trimService.all());
    },
    has(boardId, objectId, generation, revision) {
      return find.get(boardId, objectId, generation, revision, now()) !== undefined;
    },
    restored(boardId, objectId) {
      if (!db.isTransaction) throw new Error('Table copy recovery requires a transaction');
      remove.run(boardId, objectId);
    },
    prune() {
      const cutoff = now();
      if (!expired.get(cutoff)) return;
      transaction(() => discard(expired.all(cutoff)));
    },
  };
}
