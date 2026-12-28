import { sealedName } from './former-name.mjs';
import { RequestError } from './validation.mjs';
import { isVisitorBasicShapeType, isVisitorConnectorStyleField, isVisitorNoteTextStyleField, isVisitorShapeColorField,
  visitorFreeTextStyleHistoryType, visitorNoteBounds, visitorNoteTextStyleField, isVisitorStickyTagsValue, isVisitorStickyStrokeValue, isVisitorStickyStrokeWidthValue, isVisitorStickyShapeValue } from './visitor-note-operations.mjs';

const historyLimit = 100;
// Un geste sur plusieurs objets occupe une ligne par objet ; la pile s’allège par gestes entiers.
const editHistoryLimit = 1_000;
const editType = 'edit';
export const visitorHistoryV13Table = 'board_visitor_note_history_v13';
export const visitorHistoryV13Trigger = 'board_visitor_history_v13_receipt_checked';
export const visitorTagsHistoryContract = 'sqlite-visitor-tags-v13';
export const visitorStrokeHistoryContract = 'sqlite-visitor-tags-stroke-v13';
export const visitorBorderHistoryContract = 'sqlite-visitor-tags-border-v13';
export const visitorStickyShapeHistoryContract = 'sqlite-visitor-tags-border-shape-v13';
const historyTables = ['board_visitor_note_history_v12', 'board_visitor_note_history_v11', 'board_visitor_note_history_v10', 'board_visitor_note_history_v9', 'board_visitor_note_history_v8', 'board_visitor_note_history_v7', 'board_visitor_note_history_v6', 'board_visitor_note_history_v5', 'board_visitor_note_history_v4', 'board_visitor_note_history_v3',
  'board_visitor_note_history_v2', 'board_visitor_note_history'];
const historyColumns = 'board_id, author_id, original_revision, object_id, generation, before, undo_revision, redo_revision, discarded';
const unavailable = () => new RequestError(409, 'visitor_history_unavailable', 'Cette action ne correspond plus à votre historique.');
const conflict = () => new RequestError(409, 'visitor_history_conflict', 'Le post-it ou votre historique a changé. Cette action ne peut plus être reprise.');

const historySchema = table => `
  CREATE TABLE IF NOT EXISTS ${table} (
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
`;

export const visitorNoteHistorySchema = historyTables.map(historySchema).join('') + `
  CREATE INDEX IF NOT EXISTS board_visitor_operations_by_author_revision
    ON board_visitor_operations(board_id, author_id, revision);
`;
/** Effacer une personne efface ses lignes en cascade : sans cet index, chaque départ relit les douze tables entières. */
export const visitorHistoryAuthorIndexes = historyTables.map(table => `
  CREATE INDEX IF NOT EXISTS ${table}_by_author ON ${table}(author_id);
`).join('');

// The classic V12 executable can open a V2-lock database with extra tables. Fence its
// receipts once an author's stack has advanced, so the surrounding scene write rolls back.
const visitorHistoryV13TriggerSchema = `
  CREATE TRIGGER IF NOT EXISTS ${visitorHistoryV13Trigger}
    BEFORE INSERT ON board_visitor_operations
    WHEN (EXISTS (SELECT 1 FROM ${visitorHistoryV13Table}
      WHERE board_id = NEW.board_id AND author_id = NEW.author_id)
      OR (SELECT json_extract(payload, '$.visitorHistoryVersion') FROM board_visitor_operations
        WHERE board_id = NEW.board_id AND author_id = NEW.author_id ORDER BY revision DESC LIMIT 1) IS 13)
      AND (CASE WHEN json_valid(NEW.payload) THEN json_extract(NEW.payload, '$.visitorHistoryVersion') ELSE NULL END) IS NOT 13
    BEGIN
      SELECT RAISE(ABORT, '${sealedName}_visitor_history_v13');
    END;
`;
export const visitorNoteHistoryV13Schema = historySchema(visitorHistoryV13Table) + visitorHistoryV13TriggerSchema;

export function inspectVisitorHistoryV13Objects(db) {
  const query = db.prepare('SELECT name, type, sql FROM sqlite_schema WHERE lower(name) = ?');
  const table = query.get(visitorHistoryV13Table);
  const trigger = query.get(visitorHistoryV13Trigger);
  if (!table && !trigger) return 'absent';
  const storedSql = sql => sql.trim().replace(/^CREATE (TABLE|TRIGGER) IF NOT EXISTS /u, 'CREATE $1 ').replace(/;$/u, '');
  if (table?.name !== visitorHistoryV13Table || table.type !== 'table' || typeof table.sql !== 'string'
    || trigger?.name !== visitorHistoryV13Trigger || trigger.type !== 'trigger' || typeof trigger.sql !== 'string'
    || storedSql(table.sql) !== storedSql(historySchema(visitorHistoryV13Table))
    || storedSql(trigger.sql) !== storedSql(visitorHistoryV13TriggerSchema)) return 'invalid';
  return 'v13';
}

function affectedField(operation, shapeColor = null, connectorField = null, removeNote = false, stickyAppearanceField = null) {
  if (stickyAppearanceField === 'shape') {
    if (shapeColor !== null || connectorField !== null || removeNote || operation.kind !== 'update' || !isVisitorStickyShapeValue(operation.patch)) throw unavailable();
    return 'stickyShape';
  }
  if (stickyAppearanceField !== null) {
    if (!['tags', 'stroke', 'strokeWidth'].includes(stickyAppearanceField) || shapeColor !== null || connectorField !== null || removeNote
      || operation.kind !== 'update' || !operation.patch || Object.keys(operation.patch).length !== 1
      || !Object.hasOwn(operation.patch, stickyAppearanceField)
      || !(stickyAppearanceField === 'tags' ? isVisitorStickyTagsValue(operation.patch.tags)
        : stickyAppearanceField === 'stroke' ? isVisitorStickyStrokeValue(operation.patch.stroke) : isVisitorStickyStrokeWidthValue(operation.patch.strokeWidth))) throw unavailable();
    return stickyAppearanceField;
  }
  if (removeNote) {
    if (operation.kind !== 'delete' || shapeColor !== null || connectorField !== null) {
      throw new TypeError('Invalid confirmed visitor note removal');
    }
    return 'all';
  }
  const style = connectorField ?? shapeColor;
  if (style !== null) {
    const valid = connectorField !== null ? isVisitorConnectorStyleField(style) : isVisitorShapeColorField(style);
    if (!valid || operation.kind !== 'update' || !operation.patch
      || Object.keys(operation.patch).length !== 1 || !Object.hasOwn(operation.patch, style)) {
      throw new TypeError('Invalid confirmed visitor style operation');
    }
    return style;
  }
  if (operation.visitorRichText === true) return 'text';
  if (operation.kind === 'create') return 'all';
  if (operation.kind === 'update' && operation.patch) {
    const keys = Object.keys(operation.patch);
    if (keys.length === 1 && Object.hasOwn(operation.patch, 'text')) return 'text';
    if (keys.length === 2 && Object.hasOwn(operation.patch, 'x') && Object.hasOwn(operation.patch, 'y')) return 'position';
    if (keys.length === 4 && ['x', 'y', 'w', 'h'].every(key => Object.hasOwn(operation.patch, key))) return 'bounds';
    if (keys.length === 1 && (keys[0] === 'color' || keys[0] === 'fill')) return 'color';
    const style = visitorNoteTextStyleField(operation.patch);
    if (style) return style;
  }
  throw new TypeError('Invalid confirmed visitor note operation');
}

function preimage(field, before, connectorField = null, removeNote = false) {
  if (removeNote) {
    const noteState = before?.noteState;
    if (typeof noteState !== 'string' || !/^[0-9a-f]{64}$/u.test(noteState)) {
      throw new TypeError('Invalid confirmed visitor note removal preimage');
    }
    return JSON.stringify({ noteState });
  }
  if (field === 'all' && before === null) return null;
  if (field === 'tags' && before && Object.hasOwn(before, 'tags') && isVisitorStickyTagsValue(before.tags)) {
    return JSON.stringify({ tags: before.tags });
  }
  if (field === 'stroke' && before && Object.hasOwn(before, 'stroke') && isVisitorStickyStrokeValue(before.stroke)) {
    return JSON.stringify({ stroke: before.stroke });
  }
  if (field === 'stickyShape' && isVisitorStickyShapeValue(before)) return JSON.stringify(before);
  if (field === 'strokeWidth' && before && Object.hasOwn(before, 'strokeWidth') && isVisitorStickyStrokeWidthValue(before.strokeWidth)) {
    return JSON.stringify({ strokeWidth: before.strokeWidth });
  }
  if (connectorField && before && Object.hasOwn(before, field)) return JSON.stringify({ [field]: before[field] });
  if (field === 'text' && before && (before.text === null || typeof before.text === 'string')) {
    return JSON.stringify({ text: before.text ?? '' });
  }
  if (field === 'text' && before?.before && before?.after) return JSON.stringify(before);
  if (field === 'position' && before && Number.isFinite(before.x) && Number.isFinite(before.y)) {
    return JSON.stringify({ x: before.x, y: before.y });
  }
  if (field === 'bounds' && before) {
    const bounds = visitorNoteBounds(before);
    if (Object.values(bounds).every(Number.isFinite)) return JSON.stringify(bounds);
  }
  if (field === 'color' && before && (before.color === null || typeof before.color === 'string')
    && (before.fill === null || typeof before.fill === 'string')) {
    return JSON.stringify({ color: before.color, fill: before.fill });
  }
  if (isVisitorNoteTextStyleField(field) || isVisitorShapeColorField(field)) {
    const value = before?.[field];
    if (value === null || (field === 'fontSize' ? Number.isFinite(value) : typeof value === 'string')) {
      return JSON.stringify({ [field]: value });
    }
  }
  throw new TypeError('Invalid confirmed visitor note preimage');
}

export function prepareCompetingWrites(db) {
  const fieldWasTouched = `(:field = 'all' OR json_extract(payload, '$.kind') IS NOT 'update'
    OR json_type(payload, '$.patch.type') IS NOT NULL
    OR (:field = 'text' AND (json_type(payload, '$.patch.text') IS NOT NULL
      OR json_type(payload, '$.richTextHash') IS NOT NULL OR json_extract(payload, '$.visitorRichText') = 1))
    OR (:field IN ('position', 'bounds') AND (json_type(payload, '$.patch.x') IS NOT NULL OR json_type(payload, '$.patch.y') IS NOT NULL))
    OR (:field = 'bounds' AND (json_type(payload, '$.patch.w') IS NOT NULL OR json_type(payload, '$.patch.h') IS NOT NULL))
    OR (:field = 'stickyShape' AND (json_type(payload, '$.patch.shape') IS NOT NULL OR json_type(payload, '$.patch.w') IS NOT NULL OR json_type(payload, '$.patch.h') IS NOT NULL))
    OR (:field = 'color' AND (json_type(payload, '$.patch.color') IS NOT NULL OR json_type(payload, '$.patch.fill') IS NOT NULL))
    OR (:field IN ('tags', 'fontSize', 'textAlign', 'fontWeight', 'fontStyle', 'textColor', 'fill', 'stroke',
      'strokeWidth', 'lineRoute', 'linePattern', 'lineStartArrow', 'lineEndArrow')
      AND json_type(payload, '$.patch.' || :field) IS NOT NULL))`;
  const memberTouch = db.prepare(`SELECT 1 FROM board_operations WHERE board_id = :boardId AND revision > :revision
    AND coalesce(json_extract(payload, '$.objectId'), json_extract(payload, '$.object.id')) = :objectId
    AND ${fieldWasTouched} LIMIT 1`);
  const visitorTouch = db.prepare(`SELECT 1 FROM board_visitor_operations WHERE board_id = :boardId AND revision > :revision
    AND (:authorId IS NULL OR author_id <> :authorId) AND object_id = :objectId AND ${fieldWasTouched} LIMIT 1`);
  return (params, authorId) => memberTouch.get(params) || visitorTouch.get({ ...params, authorId });
}

function prepareHistoryTable(db, table, competingWrites) {
  const top = `SELECT h.original_revision, h.object_id, h.generation, h.before, h.undo_revision, h.redo_revision,
      o.operation_id, o.payload, json_extract(o.payload, '$.visitorObjectType') AS object_type,
      json_extract(o.payload, '$.visitorShapeColor') AS shape_color,
      json_extract(o.payload, '$.visitorConnectorField') AS connector_field,
      json_extract(o.payload, '$.visitorStickyAppearanceField') AS sticky_appearance_field,
      json_extract(o.payload, '$.visitorNoteRemoval') = 1 AS note_removal,
      json_extract(o.payload, '$.visitorGesture') AS gesture FROM ${table} h
    JOIN board_visitor_operations o ON o.board_id = h.board_id AND o.revision = h.original_revision AND o.author_id = h.author_id
    WHERE h.board_id = ? AND h.author_id = ? AND h.discarded = 0`;
  const nextUndo = db.prepare(top + ' AND h.undo_revision IS NULL ORDER BY h.original_revision DESC LIMIT 1');
  const nextRedo = db.prepare(top + ' AND h.undo_revision IS NOT NULL ORDER BY h.original_revision ASC LIMIT 1');
  const hasGesture = db.prepare(`SELECT 1 FROM ${table} h
    JOIN board_visitor_operations o ON o.board_id = h.board_id AND o.revision = h.original_revision AND o.author_id = h.author_id
    WHERE h.board_id = ? AND h.author_id = ? AND json_extract(o.payload, '$.visitorGesture') IS NOT NULL LIMIT 1`);
  // Chaque étape cherche sa ligne du journal par sa clé : une jointure relirait tout le journal par étape sur une base sans statistiques.
  const logged = value => `(SELECT ${value} FROM board_visitor_operations o
      WHERE o.board_id = h.board_id AND o.revision = h.original_revision AND o.author_id = h.author_id)`;
  const gestureSteps = db.prepare(`SELECT /* board :boardId */ h.original_revision, h.object_id, h.generation, h.before, h.undo_revision, h.redo_revision, ${logged('o.payload')} AS payload
    FROM ${table} h WHERE h.board_id = :boardId AND h.author_id = :authorId AND h.discarded = 0 AND (h.undo_revision IS NOT NULL) = :undone
      AND ${logged("json_extract(o.payload, '$.visitorGesture')")} = :gesture ORDER BY h.original_revision`);
  const recorded = db.prepare(`SELECT max(max(original_revision, coalesce(undo_revision, 0), coalesce(redo_revision, 0))) AS revision
    FROM ${table} WHERE board_id = ? AND author_id = ?`);
  const dropRedo = db.prepare(`DELETE FROM ${table} WHERE board_id = ? AND author_id = ? AND undo_revision IS NOT NULL`);
  const reset = db.prepare(`DELETE FROM ${table} WHERE board_id = ? AND author_id = ?`);
  const oldestKept = db.prepare(`SELECT h.original_revision AS revision, json_extract(o.payload, '$.visitorGesture') AS gesture FROM ${table} h
    JOIN board_visitor_operations o ON o.board_id = h.board_id AND o.revision = h.original_revision AND o.author_id = h.author_id
    WHERE h.board_id = ? AND h.author_id = ? ORDER BY h.original_revision DESC LIMIT 1 OFFSET ?`);
  const dropBefore = db.prepare(`DELETE /* board :boardId */ FROM ${table} AS h WHERE h.board_id = :boardId AND h.author_id = :authorId AND h.original_revision < :revision
    AND (:gesture IS NULL OR coalesce(${logged("json_extract(o.payload, '$.visitorGesture')")}, '') <> :gesture)`);
  const insert = db.prepare(`INSERT /* board :boardId */ INTO ${table} (board_id, author_id, original_revision, object_id, generation, before)
    SELECT board_id, author_id, revision, object_id, created_revision, :before
    FROM board_visitor_operations WHERE board_id = :boardId AND revision = :revision AND author_id = :authorId
      AND operation_id = :operationId AND object_id = :objectId AND created_revision = :generation`);
  const discard = db.prepare(`UPDATE ${table} SET discarded = 1
    WHERE board_id = ? AND author_id = ? AND original_revision = ?`);
  const commitUndo = db.prepare(`UPDATE /* board :boardId */ ${table} SET undo_revision = :revision, generation = :nextGeneration
    WHERE board_id = :boardId AND author_id = :authorId AND original_revision = :originalRevision
      AND generation = :generation AND undo_revision IS NULL
      AND EXISTS (SELECT 1 FROM board_visitor_operations WHERE board_id = :boardId AND author_id = :authorId
        AND revision = :revision AND object_id = :objectId AND created_revision = :nextGeneration)`);
  const commitRedo = db.prepare(`UPDATE /* board :boardId */ ${table} SET undo_revision = NULL, redo_revision = :revision, generation = :nextGeneration
    WHERE board_id = :boardId AND author_id = :authorId AND original_revision = :originalRevision
      AND generation = :generation AND undo_revision = :undoRevision
      AND EXISTS (SELECT 1 FROM board_visitor_operations WHERE board_id = :boardId AND author_id = :authorId
        AND revision = :revision AND object_id = :objectId AND created_revision = :nextGeneration)`);
  const rebindAfterCreation = db.prepare(`UPDATE ${table} SET generation = :nextGeneration
    WHERE board_id = :boardId AND author_id = :authorId AND original_revision > :originalRevision
      AND object_id = :objectId AND generation = :generation AND undo_revision IS NOT NULL`);
  const rebindBeforeRemoval = db.prepare(`UPDATE ${table} SET generation = :nextGeneration
    WHERE board_id = :boardId AND author_id = :authorId AND original_revision < :originalRevision
      AND object_id = :objectId AND generation = :generation AND discarded = 0`);

  /** Les gestes les plus anciens s’effacent ; celui que la limite traverse reste entier. */
  function trim(boardId, authorId, limit) {
    const kept = oldestKept.get(boardId, authorId, limit - 1);
    if (kept) dropBefore.run({ boardId, authorId, ...kept });
  }

  return {
    isCurrent(boardId, authorId, revision) {
      return (recorded.get(boardId, authorId).revision ?? null) === (revision ?? null);
    },
    reset(boardId, authorId) { reset.run(boardId, authorId); },
    discard(boardId, authorId, originalRevision) { discard.run(boardId, authorId, originalRevision); },
    state(boardId, authorId) {
      const head = row => row ? { id: row.operation_id, type: row.object_type ?? 'sticky', color: row.shape_color,
        connectorField: row.connector_field, stickyAppearanceField: row.sticky_appearance_field, removeNote: row.note_removal === 1, gesture: row.gesture } : null;
      return { undo: head(nextUndo.get(boardId, authorId)), redo: head(nextRedo.get(boardId, authorId)) };
    },
    remember(boardId, authorId, request, result) {
      const { operation, revision, objectId, createdRevision } = result;
      const removeNote = request.removeNote === true;
      const field = !removeNote && result.textFormat !== undefined ? 'text'
        : affectedField(operation, request.shapeColor, request.connectorField, removeNote, request.stickyAppearanceField);
      const before = preimage(field, result.before, request.connectorField, removeNote);
      dropRedo.run(boardId, authorId);
      if (insert.run({ boardId, authorId, revision, operationId: request.id, objectId, generation: createdRevision, before }).changes !== 1) {
        throw new TypeError('Missing confirmed visitor note receipt');
      }
      trim(boardId, authorId, hasGesture.get(boardId, authorId) ? editHistoryLimit : historyLimit);
    },
    /** Les écritures d’un geste, puis un seul contrôle : chacune doit avoir trouvé son reçu. */
    rememberEdits(boardId, authorId, results) {
      dropRedo.run(boardId, authorId);
      const kept = results.map(({ operation, objectId, createdRevision, revision, before }) => insert.run({ boardId, authorId, revision,
        operationId: operation.id, objectId, generation: createdRevision, before: before === null ? null : JSON.stringify(before) }));
      if (kept.some(({ changes }) => changes !== 1)) throw new TypeError('Missing confirmed visitor edit receipt');
    },
    trimEdits(boardId, authorId) { trim(boardId, authorId, editHistoryLimit); },
    /** Toutes les écritures d’un même geste, dans l’ordre où il faut les reprendre. */
    editSteps(boardId, authorId, kind, gesture) {
      const steps = gestureSteps.all({ boardId, authorId, gesture, undone: kind === 'redo' ? 1 : 0 }).map(row => ({
        operation: JSON.parse(row.payload), objectId: row.object_id, generation: row.generation,
        before: row.before === null ? null : JSON.parse(row.before), originalRevision: row.original_revision,
        undoRevision: row.undo_revision, redoRevision: row.redo_revision }));
      return kind === 'undo' ? steps.reverse() : steps;
    },
    prepare(boardId, authorId, kind, targetOperationId, objectType, shapeColor, connectorField, removeNote, stickyAppearanceField) {
      const next = kind === 'undo' ? nextUndo : kind === 'redo' ? nextRedo : null;
      const step = next?.get(boardId, authorId);
      if (!step || step.operation_id !== targetOperationId
        || (step.object_type ?? 'sticky') !== objectType || step.shape_color !== shapeColor
        || step.connector_field !== connectorField || (step.note_removal === 1) !== removeNote
        || step.sticky_appearance_field !== stickyAppearanceField) throw unavailable();
      const operation = JSON.parse(step.payload);
      const { object_id: objectId, original_revision: originalRevision, generation, undo_revision: undoRevision, redo_revision: redoRevision } = step;
      const field = affectedField(operation, step.shape_color, step.connector_field, removeNote, stickyAppearanceField);
      const params = { boardId, revision: originalRevision, objectId, field };
      if (competingWrites(params, authorId)) {
        discard.run(boardId, authorId, originalRevision);
        return null;
      }
      return { operation, objectId, generation, before: step.before === null ? null : JSON.parse(step.before), originalRevision, undoRevision, redoRevision };
    },
    record(boardId, authorId, kind, entries) {
      const changed = entries.map(({ step, result }) => transition(boardId, authorId, kind, step, result));
      if (changed.some(change => change?.changes !== 1)) throw new TypeError('Missing or changed visitor history transition');
    },
  };

  /** Un pas de la pile ; rend ce que l’écriture a changé, que l’appelant contrôle. */
  function transition(boardId, authorId, kind, step, result) {
    const { generation, originalRevision, objectId, undoRevision } = step;
    const { revision, createdRevision: nextGeneration } = result;
    const redoesCreation = kind === 'redo' && step.operation.kind === 'create';
    const undoesRemoval = kind === 'undo' && step.operation.kind === 'delete'
      && (step.operation.visitorNoteRemoval === true || step.operation.visitorObjectType === editType);
    if (revision <= (undoRevision ?? originalRevision) || nextGeneration !== (redoesCreation || undoesRemoval ? revision : generation)) {
      throw new TypeError('Invalid visitor history receipt generation');
    }
    const target = { boardId, authorId, originalRevision, generation, nextGeneration, objectId };
    const params = { ...target, revision };
    const change = kind === 'undo' ? commitUndo.run(params) : kind === 'redo' ? commitRedo.run({ ...params, undoRevision }) : null;
    if (redoesCreation) rebindAfterCreation.run(target);
    if (undoesRemoval) rebindBeforeRemoval.run(target);
    return change;
  }
}

export function createVisitorNoteHistory(db, v13Available = () => false) {
  const competingWrites = prepareCompetingWrites(db);
  const histories = historyTables.map(table => prepareHistoryTable(db, table, competingWrites));
  const [penHistory, noteRemovalHistory, connectorStylesHistory, connectorHistory, colorHistory, shapeHistory, textHistory, stickyHistory] = histories;
  const latest = db.prepare(`SELECT revision FROM board_visitor_operations
    WHERE board_id = ? AND author_id = ? ORDER BY revision DESC LIMIT 1`);
  const previous = db.prepare(`SELECT revision FROM board_visitor_operations
    WHERE board_id = ? AND author_id = ? AND revision < ? ORDER BY revision DESC LIMIT 1`);
  const imports = new Map([penHistory, noteRemovalHistory, connectorStylesHistory, connectorHistory, colorHistory, shapeHistory, textHistory, stickyHistory]
    .map((target, targetIndex) => [target,
    new Map(histories.slice(targetIndex + 1).map((source, offset) => [source,
      db.prepare(`INSERT /* board ?0 */ INTO ${historyTables[targetIndex]} (${historyColumns})
        SELECT ${historyColumns} FROM ${historyTables[targetIndex + offset + 1]} WHERE board_id = ? AND author_id = ?`)]))]));

  let v13History;
  function activeV13History() {
    if (!v13Available()) return undefined;
    if (!v13History) {
      v13History = prepareHistoryTable(db, visitorHistoryV13Table, competingWrites);
      imports.set(v13History, new Map(histories.map((source, index) => [source,
        db.prepare(`INSERT /* board ?0 */ INTO ${visitorHistoryV13Table} (${historyColumns})
          SELECT ${historyColumns} FROM ${historyTables[index]} WHERE board_id = ? AND author_id = ?`)])));
    }
    return v13History;
  }

  function availableHistories() {
    const active = activeV13History();
    return active ? [active, ...histories] : histories;
  }

  function activeHistory(boardId, authorId) {
    const revision = latest.get(boardId, authorId)?.revision;
    return revision === undefined ? undefined : availableHistories().find(history => history.isCurrent(boardId, authorId, revision));
  }

  function prepareWrite(boardId, authorId, revision, objectType, shapeColor, connectorField, removeNote = false, stickyAppearanceField = null) {
    const available = availableHistories();
    const priorRevision = previous.get(boardId, authorId, revision)?.revision;
    const source = priorRevision === undefined ? undefined : available.find(history => history.isCurrent(boardId, authorId, priorRevision));
    // Import forward only. A compatible stack stays on the earliest version that supports it.
    const writtenHistory = stickyAppearanceField !== null ? activeV13History() : objectType === 'pen' ? penHistory : removeNote ? noteRemovalHistory : connectorField ? connectorStylesHistory
      : objectType === 'connector' ? connectorHistory : shapeColor ? colorHistory
      : isVisitorBasicShapeType(objectType) ? shapeHistory
        : objectType === 'text' || objectType === visitorFreeTextStyleHistoryType ? textHistory : stickyHistory;
    if (stickyAppearanceField !== null && !writtenHistory) throw unavailable();
    const target = available.find(history => history === source || history === writtenHistory);
    if (source !== target) {
      target.reset(boardId, authorId);
      imports.get(target).get(source)?.run(boardId, authorId);
    }
    return target;
  }

  return {
    head(boardId, authorId, kind) {
      return (authorId && activeHistory(boardId, authorId)?.state(boardId, authorId)[kind]) || null;
    },
    editSteps(boardId, authorId, kind, gesture) { return activeHistory(boardId, authorId)?.editSteps(boardId, authorId, kind, gesture) ?? []; },
    /** Toutes les écritures d’un geste se suivent : la première choisit la pile, les autres y restent. */
    recordEdits(boardId, authorId, kind, entries) {
      const history = prepareWrite(boardId, authorId, entries[0].result.revision, 'pen');
      if (kind) history.record(boardId, authorId, kind, entries);
      else history.rememberEdits(boardId, authorId, entries.map(({ result }) => result));
    },
    trimEdits(boardId, authorId) { activeHistory(boardId, authorId)?.trimEdits(boardId, authorId); },
    usesV13(boardId, authorId) {
      const history = activeV13History();
      if (!history) return false;
      const revision = latest.get(boardId, authorId)?.revision;
      return revision !== undefined && history.isCurrent(boardId, authorId, revision);
    },
    textChangedSince(boardId, objectId, revision) {
      return Boolean(competingWrites({ boardId, objectId, revision, field: 'text' }, null));
    },
    objectChangedSince(boardId, objectId, revision) {
      return Boolean(competingWrites({ boardId, objectId, revision, field: 'all' }, null));
    },
    state(boardId, authorId, supportsFreeText, supportsBasicShapes, supportsShapeColors, supportsConnectors, supportsConnectorStyles,
      supportsNoteRemoval = false, supportsPen = false, supportsFreeTextStyle = false, supportsStickyTagsHistory = false, supportsStickyStrokeHistory = false, supportsStickyStrokeWidthHistory = false, supportsStickyShapeHistory = false, supportsEdits = false) {
      const { undo, redo } = (authorId && activeHistory(boardId, authorId)?.state(boardId, authorId)) || {};
      const text = head => head?.type === 'text';
      const textStyle = head => head?.type === visitorFreeTextStyleHistoryType;
      const colorHeadVisible = supportsBasicShapes && supportsShapeColors;
      const shape = head => isVisitorBasicShapeType(head?.type)
        && (head.color === null || (colorHeadVisible && isVisitorShapeColorField(head.color))) ? head.type : null;
      const color = head => shape(head) && isVisitorShapeColorField(head.color) ? head.color : null;
      const connector = head => head?.type === 'connector' && (!head.connectorField || supportsConnectorStyles);
      const connectorField = head => connector(head) ? head.connectorField : null;
      const removal = head => head?.removeNote === true;
      const pen = head => head?.type === 'pen';
      const tags = head => head?.type === 'sticky' && head.stickyAppearanceField === 'tags';
      const stroke = head => head?.type === 'sticky' && head.stickyAppearanceField === 'stroke';
      const strokeWidth = head => head?.type === 'sticky' && head.stickyAppearanceField === 'strokeWidth';
      const stickyShape = head => head?.type === 'sticky' && head.stickyAppearanceField === 'shape';
      const appearanceVisible = head => head?.stickyAppearanceField == null || (supportsStickyTagsHistory && tags(head))
        || (supportsStickyStrokeHistory && stroke(head)) || (supportsStickyStrokeWidthHistory && strokeWidth(head)) || (supportsStickyShapeHistory && stickyShape(head));
      const visible = head => appearanceVisible(head) && (!removal(head) || supportsNoteRemoval) && (head?.type === 'sticky'
        || (supportsFreeText && text(head)) || (supportsFreeText && supportsFreeTextStyle && textStyle(head))
        || (supportsBasicShapes && shape(head)) || (supportsConnectors && connector(head)) || (supportsPen && pen(head)))
        ? head.id : null;
      return { heads: { undo: visible(undo), redo: visible(redo) },
        // La reprise générale couvre toute la pile, quelle que soit la commande d’origine.
        ...(supportsEdits && { edits: { undo: undo?.id ?? null, redo: redo?.id ?? null } }),
        ...(supportsFreeText && { text: { undo: text(undo), redo: text(redo) } }),
        ...(supportsFreeText && supportsFreeTextStyle && { textStyle: { undo: textStyle(undo), redo: textStyle(redo) } }),
        ...(supportsBasicShapes && { shapes: { undo: shape(undo), redo: shape(redo) } }),
        ...(colorHeadVisible && { colors: { undo: color(undo), redo: color(redo) } }),
        ...(supportsConnectors && { connectors: { undo: connector(undo), redo: connector(redo) } }),
        ...(supportsConnectorStyles && { connectorStyles: { undo: connectorField(undo), redo: connectorField(redo) } }),
        ...(supportsNoteRemoval && { noteRemoval: { undo: removal(undo), redo: removal(redo) } }),
        ...(supportsPen && { pen: { undo: pen(undo), redo: pen(redo) } }),
        ...(supportsStickyTagsHistory && { stickyTags: { undo: tags(undo), redo: tags(redo) } }),
        ...(supportsStickyStrokeHistory && { stickyStroke: { undo: stroke(undo), redo: stroke(redo) } }),
        ...(supportsStickyStrokeWidthHistory && { stickyStrokeWidth: { undo: strokeWidth(undo), redo: strokeWidth(redo) } }),
        ...(supportsStickyShapeHistory && { stickyShape: { undo: stickyShape(undo), redo: stickyShape(redo) } }) };
    },
    remember(boardId, authorId, request, result, objectType) {
      const history = prepareWrite(boardId, authorId, result.revision, objectType, request.shapeColor, request.connectorField, request.removeNote, request.stickyAppearanceField);
      history.remember(boardId, authorId, request, result);
    },
    prepare(boardId, authorId, kind, targetOperationId, objectType, shapeColor, connectorField = null, removeNote = false, stickyAppearanceField = null) {
      const history = activeHistory(boardId, authorId);
      if (!history) throw conflict();
      return history.prepare(boardId, authorId, kind, targetOperationId, objectType, shapeColor, connectorField, removeNote, stickyAppearanceField);
    },
    discard(boardId, authorId, originalRevision) {
      activeHistory(boardId, authorId)?.discard(boardId, authorId, originalRevision);
    },
    record(boardId, authorId, kind, step, result, objectType, shapeColor, connectorField = null, removeNote = false, stickyAppearanceField = null) {
      const history = prepareWrite(boardId, authorId, result.revision, objectType, shapeColor, connectorField, removeNote, stickyAppearanceField);
      history.record(boardId, authorId, kind, [{ step, result }]);
    },
  };
}
