import { RequestError } from './validation.mjs';

const historyLimit = 100;
const unavailable = () => new RequestError(409, 'visitor_history_unavailable', 'Cette action ne correspond plus à votre historique.');
const conflict = () => new RequestError(409, 'visitor_history_conflict', 'La note ou votre historique a changé. Cette action ne peut plus être reprise.');

export const visitorNoteHistorySchema = `
  CREATE TABLE IF NOT EXISTS board_visitor_note_history (
    board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    author_id TEXT NOT NULL REFERENCES board_visitor_contribution_authors(author_id) ON DELETE CASCADE,
    original_revision INTEGER NOT NULL,
    object_id TEXT NOT NULL,
    generation INTEGER NOT NULL,
    before TEXT,
    undo_revision INTEGER CHECK (undo_revision > original_revision),
    redo_revision INTEGER CHECK (redo_revision > original_revision),
    discarded INTEGER NOT NULL DEFAULT 0 CHECK (discarded IN (0, 1)),
    PRIMARY KEY (board_id, author_id, original_revision),
    FOREIGN KEY (board_id, original_revision) REFERENCES board_visitor_operations(board_id, revision) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS board_visitor_operations_by_author_revision
    ON board_visitor_operations(board_id, author_id, revision);
`;

function affectedField(operation) {
  if (operation.kind === 'create') return 'all';
  if (operation.kind === 'update' && operation.patch) {
    const keys = Object.keys(operation.patch);
    if (keys.length === 1 && Object.hasOwn(operation.patch, 'text')) return 'text';
    if (keys.length === 2 && Object.hasOwn(operation.patch, 'x') && Object.hasOwn(operation.patch, 'y')) return 'position';
  }
  throw new TypeError('Invalid confirmed visitor note operation');
}

function preimage(field, before) {
  if (field === 'all' && before === null) return null;
  if (field === 'text' && before && (before.text === null || typeof before.text === 'string')) {
    return JSON.stringify({ text: before.text ?? '' });
  }
  if (field === 'position' && before && Number.isFinite(before.x) && Number.isFinite(before.y)) {
    return JSON.stringify({ x: before.x, y: before.y });
  }
  throw new TypeError('Invalid confirmed visitor note preimage');
}

export function createVisitorNoteHistory(db) {
  const top = `SELECT h.original_revision, h.object_id, h.generation, h.before, h.undo_revision, h.redo_revision,
      o.operation_id, o.payload FROM board_visitor_note_history h
    JOIN board_visitor_operations o ON o.board_id = h.board_id AND o.revision = h.original_revision AND o.author_id = h.author_id
    WHERE h.board_id = ? AND h.author_id = ? AND h.discarded = 0`;
  const nextUndo = db.prepare(top + ' AND h.undo_revision IS NULL ORDER BY h.original_revision DESC LIMIT 1');
  const nextRedo = db.prepare(top + ' AND h.undo_revision IS NOT NULL ORDER BY h.original_revision ASC LIMIT 1');
  const after = db.prepare(`SELECT revision FROM board_visitor_operations
    WHERE board_id = ? AND author_id = ? ORDER BY revision DESC LIMIT 1`);
  const beforeRevision = db.prepare(`SELECT revision FROM board_visitor_operations
    WHERE board_id = ? AND author_id = ? AND revision < ? ORDER BY revision DESC LIMIT 1`);
  const recorded = db.prepare(`SELECT max(max(original_revision, coalesce(undo_revision, 0), coalesce(redo_revision, 0))) AS revision
    FROM board_visitor_note_history WHERE board_id = ? AND author_id = ?`);
  const dropRedo = db.prepare('DELETE FROM board_visitor_note_history WHERE board_id = ? AND author_id = ? AND undo_revision IS NOT NULL');
  const reset = db.prepare('DELETE FROM board_visitor_note_history WHERE board_id = ? AND author_id = ?');
  const trim = db.prepare(`DELETE FROM board_visitor_note_history WHERE board_id = :boardId AND author_id = :authorId
    AND original_revision < (SELECT original_revision FROM board_visitor_note_history
      WHERE board_id = :boardId AND author_id = :authorId ORDER BY original_revision DESC LIMIT 1 OFFSET :offset)`);
  const insert = db.prepare(`INSERT INTO board_visitor_note_history (board_id, author_id, original_revision, object_id, generation, before)
    SELECT board_id, author_id, revision, object_id, created_revision, :before
    FROM board_visitor_operations WHERE board_id = :boardId AND revision = :revision AND author_id = :authorId
      AND operation_id = :operationId AND object_id = :objectId AND created_revision = :generation`);
  const fieldWasTouched = `(:field = 'all' OR json_extract(payload, '$.kind') IS NOT 'update'
    OR (:field = 'text' AND (json_type(payload, '$.patch.text') IS NOT NULL OR json_type(payload, '$.richTextHash') IS NOT NULL))
    OR (:field = 'position' AND (json_type(payload, '$.patch.x') IS NOT NULL OR json_type(payload, '$.patch.y') IS NOT NULL)))`;
  const memberTouch = db.prepare(`SELECT 1 FROM board_operations WHERE board_id = :boardId AND revision > :revision
    AND coalesce(json_extract(payload, '$.objectId'), json_extract(payload, '$.object.id')) = :objectId
    AND ${fieldWasTouched} LIMIT 1`);
  const visitorTouch = db.prepare(`SELECT 1 FROM board_visitor_operations WHERE board_id = :boardId AND revision > :revision
    AND author_id <> :authorId AND object_id = :objectId AND ${fieldWasTouched} LIMIT 1`);
  const discard = db.prepare(`UPDATE board_visitor_note_history SET discarded = 1
    WHERE board_id = ? AND author_id = ? AND original_revision = ?`);
  const commitUndo = db.prepare(`UPDATE board_visitor_note_history SET undo_revision = :revision
    WHERE board_id = :boardId AND author_id = :authorId AND original_revision = :originalRevision
      AND generation = :generation AND undo_revision IS NULL
      AND EXISTS (SELECT 1 FROM board_visitor_operations WHERE board_id = :boardId AND author_id = :authorId
        AND revision = :revision AND object_id = :objectId AND created_revision = :nextGeneration)`);
  const commitRedo = db.prepare(`UPDATE board_visitor_note_history SET undo_revision = NULL, redo_revision = :revision, generation = :nextGeneration
    WHERE board_id = :boardId AND author_id = :authorId AND original_revision = :originalRevision
      AND generation = :generation AND undo_revision = :undoRevision
      AND EXISTS (SELECT 1 FROM board_visitor_operations WHERE board_id = :boardId AND author_id = :authorId
        AND revision = :revision AND object_id = :objectId AND created_revision = :nextGeneration)`);
  const rebind = db.prepare(`UPDATE board_visitor_note_history SET generation = :nextGeneration
    WHERE board_id = :boardId AND author_id = :authorId AND original_revision > :originalRevision
      AND object_id = :objectId AND generation = :generation AND undo_revision IS NOT NULL`);

  function isCurrent(boardId, authorId, revision) {
    return (recorded.get(boardId, authorId).revision ?? null) === (revision ?? null);
  }

  return {
    state(boardId, authorId) {
      const undo = nextUndo.get(boardId, authorId)?.operation_id ?? null;
      const redo = nextRedo.get(boardId, authorId)?.operation_id ?? null;
      if ((undo || redo) && !isCurrent(boardId, authorId, after.get(boardId, authorId)?.revision)) {
        return { undo: null, redo: null };
      }
      return { undo, redo };
    },
    remember(boardId, authorId, request, result) {
      const { operation, revision, objectId, createdRevision } = result;
      const field = affectedField(operation);
      const before = preimage(field, result.before);
      // Older versions can still accept writes from the same visitor. Start a fresh history after them.
      if (!isCurrent(boardId, authorId, beforeRevision.get(boardId, authorId, revision)?.revision)) reset.run(boardId, authorId);
      else dropRedo.run(boardId, authorId);
      if (insert.run({ boardId, authorId, revision, operationId: request.id, objectId, generation: createdRevision, before }).changes !== 1) {
        throw new TypeError('Missing confirmed visitor note receipt');
      }
      trim.run({ boardId, authorId, offset: historyLimit - 1 });
    },
    prepare(boardId, authorId, kind, targetOperationId) {
      const next = kind === 'undo' ? nextUndo : kind === 'redo' ? nextRedo : null;
      const step = next?.get(boardId, authorId);
      if (!step || step.operation_id !== targetOperationId) throw unavailable();
      if (!isCurrent(boardId, authorId, after.get(boardId, authorId)?.revision)) throw conflict();
      const operation = JSON.parse(step.payload);
      const { object_id: objectId, original_revision: originalRevision, generation, undo_revision: undoRevision, redo_revision: redoRevision } = step;
      const params = { boardId, revision: originalRevision, objectId, field: affectedField(operation) };
      if (memberTouch.get(params) || visitorTouch.get({ ...params, authorId })) {
        discard.run(boardId, authorId, originalRevision);
        return null;
      }
      return { operation, objectId, generation, before: step.before === null ? null : JSON.parse(step.before), originalRevision, undoRevision, redoRevision };
    },
    record(boardId, authorId, kind, step, result) {
      const { generation, originalRevision, objectId, undoRevision } = step;
      const { revision, createdRevision: nextGeneration } = result;
      const recreates = kind === 'redo' && step.operation.kind === 'create';
      if (revision <= (undoRevision ?? originalRevision) || nextGeneration !== (recreates ? revision : generation)) {
        throw new TypeError('Invalid visitor history receipt generation');
      }
      const params = { boardId, authorId, originalRevision, generation, revision, nextGeneration, objectId };
      const change = kind === 'undo' ? commitUndo.run(params) : kind === 'redo' ? commitRedo.run({ ...params, undoRevision }) : null;
      if (change?.changes !== 1) throw new TypeError('Missing or changed visitor history transition');
      if (recreates) rebind.run({ boardId, authorId, originalRevision, generation, nextGeneration, objectId });
    },
  };
}
