import { RequestError } from './validation.mjs';

export const importedObjectChunkSize = 256;
export const importedObjectChunkBytes = 256 * 1024;
const stageLifetimeMs = 30 * 60 * 1000;
/** Une préparation que personne ne fait avancer depuis ce temps se garde pour sa reprise, sans prendre la place des autres. */
const stageQuietMs = 60 * 1000;
/** Créer un tableau rempli ne se reprend pas : ce qu’un arrêt a laissé se retire vite. « / » : aucune demande ne peut porter ce nom. */
const creationLifetimeMs = 2 * 60 * 1000;
const creationPrefix = 'creation/';
/** Ajouté à l’échéance d’une création : la version d’avant ne la voit jamais échue. Elle ne saurait pas retirer un index ni une mise en forme. */
const creationEra = 1e15;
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

export function createBoardBatchImportStaging(db, { now = Date.now, removeIndex = () => {} } = {}) {
  const lookup = db.prepare('SELECT * FROM board_batch_import_stages WHERE user_id = ? AND request_id = ?');
  const accountStages = db.prepare(`SELECT count(*) AS total, coalesce(max(1 - retiring), 0) AS active
    FROM board_batch_import_stages WHERE user_id = ? AND request_id NOT LIKE '${creationPrefix}%'`);
  const byId = db.prepare('SELECT * FROM board_batch_import_stages WHERE id = ?');
  const count = db.prepare(`SELECT count(*) AS total FROM board_batch_import_stages
    WHERE retiring = 0 AND expires_at > ? AND request_id NOT LIKE '${creationPrefix}%'`);
  const create = db.prepare(`INSERT INTO board_batch_import_stages
    (id, user_id, request_id, request_digest, space_id, expires_at) VALUES (?, ?, ?, ?, ?, ?)`);
  const stageBoard = db.prepare(`INSERT INTO board_batch_import_stage_boards
    (stage_id, ordinal, board_id, object_count) VALUES (?, ?, ?, ?)`);
  const stagedBoard = db.prepare(`SELECT staged.*, board.archived, board.owner_id,
    EXISTS (SELECT 1 FROM board_members m WHERE m.board_id = board.id)
      OR EXISTS (SELECT 1 FROM organization_boards p WHERE p.board_id = board.id)
      OR EXISTS (SELECT 1 FROM board_archive_dates a WHERE a.board_id = board.id)
      OR EXISTS (SELECT 1 FROM library_search_documents d WHERE d.board_id = board.id AND d.kind <> 'object') AS hasPublication
    FROM board_batch_import_stage_boards staged JOIN boards board ON board.id = staged.board_id
    WHERE staged.stage_id = ? ORDER BY staged.ordinal`);
  const advance = db.prepare(`UPDATE board_batch_import_stage_boards SET written = ?
    WHERE stage_id = ? AND ordinal = ? AND written = ?`);
  const touch = db.prepare('UPDATE board_batch_import_stages SET expires_at = ? WHERE id = ? AND retiring = 0');
  const oldest = db.prepare(`SELECT * FROM board_batch_import_stages WHERE (retiring = 1 OR expires_at <= ?1 OR (request_id LIKE '${creationPrefix}%' AND expires_at <= ?1 + ${creationEra}))
    ORDER BY retiring DESC, expires_at, id LIMIT 1 OFFSET ?2`);
  const forsake = db.prepare(`UPDATE board_batch_import_stages SET expires_at = ${creationEra} WHERE id = ?`);
  const retire = db.prepare('UPDATE board_batch_import_stages SET retiring = 1 WHERE id = ? AND retiring = 0');
  const objectSizes = db.prepare(`SELECT id, octet_length(payload) AS bytes FROM board_objects
    WHERE board_id = ? ORDER BY id LIMIT ?`);
  // Une mise en forme protège son objet : elle part d’abord.
  const [removeTexts, removeCells, removeObjects] = [['board_rich_text', 'object_id'], ['board_rich_table_cells', 'object_id'], ['board_objects', 'id']]
    .map(([table, id]) => db.prepare(`DELETE FROM ${table} WHERE board_id = ? AND ${id} IN (SELECT value FROM json_each(?))`));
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
    /** `boardId` se remplit par parts avant de paraître ; une seule création à la fois et par pod (board-creations.mjs). */
    openCreation(id, userId, boardId, objectCount) {
      create.run(id, userId, `${creationPrefix}${id}`, '', null, creationEra + now() + creationLifetimeMs);
      stageBoard.run(id, 0, boardId, objectCount);
    },
    /** Vrai si la création est toujours là, avec tout son contenu ; elle cesse alors d’être en préparation. */
    finishCreation(id) {
      const stage = byId.get(id);
      if (!stage || stage.expires_at <= creationEra + now() || !rows(stage).every(board => this.complete(board))) return false;
      finish.run(id);
      return true;
    },
    advanceCreation(id, from, next) {
      if (advance.run(next, id, 0, from).changes !== 1) throw importStagingBusy();
      touch.run(creationEra + now() + creationLifetimeMs, id);
    },
    forsake: id => forsake.run(id),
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
    hasExpired(skip = 0) { return Boolean(oldest.get(now(), skip)); },
    /** `skip` : préparations déjà tentées sans succès, qui ne retiennent pas les suivantes. */
    prune(skip = 0) {
      const stage = oldest.get(now(), skip);
      if (!stage) return false;
      if (!stage.request_id.startsWith(creationPrefix)) retire.run(stage.id);
      const [board] = rows(stage);
      if (board) {
        const objects = objectSizes.all(board.board_id, importedObjectChunkSize);
        const count = importChunkEnd(objects, 0);
        const ids = objects.slice(0, count).map(({ id }) => id);
        if (count) {
          removeIndex(board.board_id, ids);
          for (const remove of [removeTexts, removeCells]) remove.run(board.board_id, JSON.stringify(ids));
        }
        if (count && removeObjects.run(board.board_id, JSON.stringify(ids)).changes !== count) {
          throw new Error('Unable to remove reserved import objects');
        }
        if (count < objects.length || count === importedObjectChunkSize) return true;
        unlinkBoard.run(stage.id, board.ordinal);
        if (removeBoard.run(board.board_id, stage.user_id).changes !== 1) throw new Error('Unable to remove reserved import board');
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
