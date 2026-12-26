import { createHash } from 'node:crypto';
import { normalizeBoardTextFormat, projectEditableLabelFormat } from './board-rich-text.mjs';
import { parseTableText } from './table-text.mjs';

export const richCellPermitRequired = 'board_rich_cell_permit_required';

const journalField = path => `CASE WHEN json_valid(payload) THEN json_extract(payload, '${path}') END`;
const journalType = path => `CASE WHEN json_valid(payload) THEN json_type(payload, '${path}') END`;
const journalObjectId = journalField('$.objectId');
const journalCellKey = journalField('$.richCellKey');
const journalDataWrite = `(${journalType('$.patch.text')} IS NOT NULL OR ${journalType('$.patch.tableFields')} IS NOT NULL
  OR ${journalType('$.richCellHash')} IS NOT NULL)`;

export function tableRichCellKey(rowId, columnId) {
  return createHash('sha256').update(JSON.stringify([rowId, columnId])).digest('hex');
}

// Reuse the transaction-only rich-text permit. Old programs can move the grid without
// changing its cell identities, but must not overwrite the text or detach its layout.
export const boardRichTableCellsSchema = `
  CREATE TABLE IF NOT EXISTS board_rich_table_cells (
    board_id TEXT NOT NULL,
    object_id TEXT NOT NULL,
    created_revision INTEGER NOT NULL,
    format TEXT NOT NULL CHECK (length(CAST(format AS BLOB)) <= 32768 AND json_valid(format) AND json_type(format) = 'object'),
    PRIMARY KEY (board_id, object_id, created_revision),
    FOREIGN KEY (board_id, object_id) REFERENCES board_objects(board_id, id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;

  CREATE INDEX IF NOT EXISTS board_operations_cell_data_revision
    ON board_operations (board_id, ${journalObjectId}, revision) WHERE ${journalDataWrite};

  CREATE TRIGGER IF NOT EXISTS board_rich_cell_require_object_update_permit
  BEFORE UPDATE OF payload, created_revision, deleted, board_id, id ON board_objects
  WHEN EXISTS (SELECT 1 FROM board_rich_table_cells r
    WHERE r.board_id = OLD.board_id AND r.object_id = OLD.id AND r.created_revision = OLD.created_revision)
    AND NOT EXISTS (SELECT 1 FROM board_rich_text_permits p WHERE p.board_id = OLD.board_id AND p.object_id = OLD.id)
    AND (NEW.deleted IS NOT OLD.deleted OR NEW.created_revision IS NOT OLD.created_revision
      OR NEW.board_id IS NOT OLD.board_id OR NEW.id IS NOT OLD.id
      OR json_extract(NEW.payload, '$.text') IS NOT json_extract(OLD.payload, '$.text')
      OR json_extract(NEW.payload, '$.type') IS NOT json_extract(OLD.payload, '$.type'))
  BEGIN
    SELECT RAISE(ABORT, '${richCellPermitRequired}');
  END;

  CREATE TRIGGER IF NOT EXISTS board_rich_cell_require_object_delete_permit
  BEFORE DELETE ON board_objects
  WHEN EXISTS (SELECT 1 FROM board_rich_table_cells r
    WHERE r.board_id = OLD.board_id AND r.object_id = OLD.id AND r.created_revision = OLD.created_revision)
    AND NOT EXISTS (SELECT 1 FROM board_rich_text_permits p WHERE p.board_id = OLD.board_id AND p.object_id = OLD.id)
  BEGIN
    SELECT RAISE(ABORT, '${richCellPermitRequired}');
  END;

  CREATE TRIGGER IF NOT EXISTS board_rich_cell_require_layout_update_permit
  BEFORE UPDATE ON board_table_fields
  WHEN EXISTS (SELECT 1 FROM board_rich_table_cells r
    WHERE r.board_id = OLD.board_id AND r.object_id = OLD.object_id AND r.created_revision = OLD.created_revision)
    AND NOT EXISTS (SELECT 1 FROM board_rich_text_permits p WHERE p.board_id = OLD.board_id AND p.object_id = OLD.object_id)
  BEGIN
    SELECT RAISE(ABORT, '${richCellPermitRequired}');
  END;

  CREATE TRIGGER IF NOT EXISTS board_rich_cell_require_layout_delete_permit
  BEFORE DELETE ON board_table_fields
  WHEN EXISTS (SELECT 1 FROM board_rich_table_cells r
    WHERE r.board_id = OLD.board_id AND r.object_id = OLD.object_id AND r.created_revision = OLD.created_revision)
    AND NOT EXISTS (SELECT 1 FROM board_rich_text_permits p WHERE p.board_id = OLD.board_id AND p.object_id = OLD.object_id)
  BEGIN
    SELECT RAISE(ABORT, '${richCellPermitRequired}');
  END;
`;

export function tableRichCellPosition(fields, rowLayout, rowId, columnId) {
  if (!fields || !rowLayout) return null;
  const row = rowLayout.ids.indexOf(rowId);
  const column = fields.findIndex(field => field.id === columnId && field.kind === 'text' && !field.formula);
  return row < 0 || column < 0 ? null : { row: row + 1, column };
}

export function tableRichCellValue(rows, fields, rowLayout, rowId, columnId) {
  const position = tableRichCellPosition(fields, rowLayout, rowId, columnId);
  return position ? rows[position.row]?.[position.column] : undefined;
}

export function normalizeTableRichCellFormats(entries, text, fields, rowLayout) {
  if (!entries.length) return null;
  const rows = parseTableText(text);
  const cells = new Map();
  for (const { rowId, columnId } of entries) {
    const value = tableRichCellValue(rows, fields, rowLayout, rowId, columnId);
    if (!cells.has(rowId)) cells.set(rowId, new Map());
    cells.get(rowId).set(columnId, value);
  }
  return normalizeBoardTextFormat({ version: 1, cells: entries }, { kind: 'cells', cells });
}

export function projectTableRichCellFormat(format, { cellLists = false, cellLinks = false } = {}) {
  if (!format || cellLists && cellLinks) return format;
  const cells = format.cells.flatMap(cell => {
    const projected = projectEditableLabelFormat({ version: format.version, label: cell.format }, { lists: cellLists, links: cellLinks });
    return projected ? [{ ...cell, format: projected.label }] : [];
  });
  return cells.length ? { ...format, cells } : null;
}

export function preservesTableRichCellFormats(format, beforeText, beforeState, afterText, fields, rowLayout) {
  if (!fields || !rowLayout) return false;
  const before = parseTableText(beforeText);
  const after = parseTableText(afterText);
  return format.cells.every(({ rowId, columnId }) => {
    const current = tableRichCellValue(before, beforeState.fields, beforeState.rowLayout, rowId, columnId);
    return current !== undefined && current === tableRichCellValue(after, fields, rowLayout, rowId, columnId);
  });
}

export function prepareActiveTableTextFormatRows(db) {
  return db.prepare(`SELECT r.object_id, r.format FROM board_rich_table_cells r JOIN board_objects o
    ON o.board_id = r.board_id AND o.id = r.object_id AND o.created_revision = r.created_revision
    WHERE r.board_id = ? AND o.deleted = 0 ORDER BY r.object_id`);
}

export function createBoardRichTableCells(db) {
  const read = db.prepare(`SELECT format FROM board_rich_table_cells
    WHERE board_id = ? AND object_id = ? AND created_revision = ?`);
  const active = prepareActiveTableTextFormatRows(db);
  const has = db.prepare(`SELECT 1 FROM board_rich_table_cells r JOIN board_objects o
    ON o.board_id = r.board_id AND o.id = r.object_id AND o.created_revision = r.created_revision
    WHERE r.board_id = ? AND o.deleted = 0 LIMIT 1`);
  const competingWrite = db.prepare(`SELECT /* board ?0 */ revision FROM board_operations
    WHERE board_id = ? AND ${journalObjectId} = ? AND revision <= ? AND ${journalDataWrite}
      AND (${journalCellKey} IS NULL OR ${journalCellKey} = ?) ORDER BY revision DESC LIMIT 1`);
  const save = db.prepare(`INSERT INTO board_rich_table_cells (board_id, object_id, created_revision, format) VALUES (?, ?, ?, ?)
    ON CONFLICT (board_id, object_id, created_revision) DO UPDATE SET format = excluded.format`);
  const remove = db.prepare(`DELETE FROM board_rich_table_cells WHERE board_id = ? AND object_id = ? AND created_revision = ?`);
  return {
    read(boardId, objectId, generation) {
      const row = read.get(boardId, objectId, generation);
      return row ? JSON.parse(row.format) : null;
    },
    active(boardId) {
      return active.all(boardId).map(row => ({ objectId: row.object_id, format: JSON.parse(row.format) }));
    },
    has(boardId) { return has.get(boardId) !== undefined; },
    lastCompetingRevision(boardId, objectId, throughRevision, cellKey) {
      // Old receipts and ordinary table data writes have no cell key, so either may have changed this cell.
      return competingWrite.get(boardId, objectId, throughRevision, cellKey)?.revision ?? 0;
    },
    write(boardId, objectId, generation, format) {
      if (!db.isTransaction) throw new Error('Rich cell changes require a transaction');
      if (format) save.run(boardId, objectId, generation, JSON.stringify(format));
      else remove.run(boardId, objectId, generation);
    },
  };
}
