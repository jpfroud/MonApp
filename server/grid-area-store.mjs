export const gridAreaPermitRequired = 'board_grid_area_permit_required';
export const gridAreaNoteUndoField = 'gridAreaNoteUndo';
/** Écriture que le serveur ajoute pour ranger une grille : elle suit un geste, elle n’en est pas un. */
export const gridSettledField = 'gridSettled';
export { gridAreaLimit } from './grid-area-layout.mjs';

const marker = row => `json_type(${row}.payload, '$.gridArea') = 'object'`;
const inGrid = row => `(json_type(${row}.payload, '$.frameParentId') = 'text' AND EXISTS (
  SELECT 1 FROM board_objects f
  WHERE f.board_id = ${row}.board_id AND f.id = json_extract(${row}.payload, '$.frameParentId')
    AND f.deleted = 0 AND ${marker('f')}
))`;
const controlled = row => `(${row}.deleted = 0 AND (${marker(row)} OR ${inGrid(row)}))`;
const permit = row => `EXISTS (
  SELECT 1 FROM board_grid_area_permits p WHERE p.board_id = ${row}.board_id AND p.object_id = ${row}.id
)`;
const geometryFields = ['type', 'x', 'y', 'w', 'h', 'rotation', 'frameParentId', 'groupId', 'gridArea'];

export const gridAreaSchema = `
  CREATE TABLE IF NOT EXISTS board_grid_area_receipts (
    board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    request_id TEXT NOT NULL,
    draft_scope TEXT NOT NULL,
    digest TEXT NOT NULL,
    response TEXT NOT NULL,
    PRIMARY KEY (board_id, user_id, request_id)
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS board_grid_area_permit_fence (
    id INTEGER PRIMARY KEY CHECK (id = 0)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS board_grid_area_permits (
    board_id TEXT NOT NULL,
    object_id TEXT NOT NULL,
    transaction_only INTEGER NOT NULL DEFAULT 1 CHECK (transaction_only = 1),
    PRIMARY KEY (board_id, object_id),
    FOREIGN KEY (transaction_only) REFERENCES board_grid_area_permit_fence(id) DEFERRABLE INITIALLY DEFERRED
  ) STRICT, WITHOUT ROWID;

  CREATE TRIGGER IF NOT EXISTS board_grid_area_require_insert_permit
  BEFORE INSERT ON board_objects
  WHEN ${controlled('NEW')} AND NOT ${permit('NEW')}
  BEGIN
    SELECT RAISE(ABORT, '${gridAreaPermitRequired}');
  END;

  CREATE TRIGGER IF NOT EXISTS board_grid_area_require_update_permit
  BEFORE UPDATE OF payload, created_revision, deleted, board_id, id ON board_objects
  WHEN (${controlled('OLD')} OR ${controlled('NEW')}) AND NOT ${permit('OLD')}
  BEGIN
    SELECT CASE WHEN NEW.deleted IS NOT OLD.deleted OR NEW.created_revision IS NOT OLD.created_revision
      OR NEW.board_id IS NOT OLD.board_id OR NEW.id IS NOT OLD.id
      OR ${geometryFields.map(field => `json_extract(NEW.payload, '$.${field}') IS NOT json_extract(OLD.payload, '$.${field}')`).join(' OR ')}
      THEN RAISE(ABORT, '${gridAreaPermitRequired}') END;
  END;

  CREATE TRIGGER IF NOT EXISTS board_grid_area_require_note_restore_permit
  BEFORE UPDATE OF deleted ON board_objects
  WHEN OLD.deleted = 1 AND NEW.deleted = 0 AND NOT ${permit('OLD')}
    AND EXISTS (
      SELECT 1 FROM board_object_preimages r
      JOIN board_operations o ON o.board_id = r.board_id AND o.revision = r.delete_revision
      WHERE r.board_id = OLD.board_id AND r.object_id = OLD.id
        AND json_extract(o.payload, '$.${gridAreaNoteUndoField}') IS 1
    )
  BEGIN
    SELECT RAISE(ABORT, '${gridAreaPermitRequired}');
  END;
`;

export function createGridAreaStore(db) {
  const getReceipt = db.prepare(`SELECT digest, response, draft_scope AS draftScope FROM board_grid_area_receipts
    WHERE board_id = ? AND user_id = ? AND request_id = ?`);
  const addReceipt = db.prepare(`INSERT INTO board_grid_area_receipts(board_id, user_id, request_id, draft_scope, digest, response)
    VALUES (?, ?, ?, ?, ?, ?)`);
  const permit = db.prepare('INSERT INTO board_grid_area_permits(board_id, object_id) VALUES (?, ?)');
  const unpermit = db.prepare('DELETE FROM board_grid_area_permits WHERE board_id = ? AND object_id = ?');
  const undoneNote = db.prepare(`SELECT 1 FROM board_object_preimages r
    JOIN board_operations o ON o.board_id = r.board_id AND o.revision = r.delete_revision
    WHERE r.board_id = ? AND r.object_id = ? AND json_extract(o.payload, '$.${gridAreaNoteUndoField}') IS 1`);

  return {
    getReceipt: (boardId, actor, id) => getReceipt.get(boardId, actor, id),
    /** Retiré par une annulation : seul son auteur peut rendre ce post-it, par le reçu de cette annulation. */
    heldByUndo: (boardId, objectId) => Boolean(undoneNote.get(boardId, objectId)),
    record(boardId, actor, id, draftScope, digest, receipt) {
      addReceipt.run(boardId, actor, id, draftScope, digest, JSON.stringify(receipt));
    },
    withPermits(boardId, objectIds, callback) {
      if (!db.isTransaction) throw new Error('Grid area permits require a transaction.');
      for (const id of objectIds) permit.run(boardId, id);
      try {
        return callback();
      } finally {
        for (const id of objectIds) unpermit.run(boardId, id);
      }
    },
  };
}

export function withoutGridArea(object) {
  if (object.gridArea === undefined) return object;
  const { gridArea, ...frame } = object;
  return frame;
}
