import { createHash } from 'node:crypto';
import { normalizeTableRowLayout } from './table-row-layout.mjs';
import { ordinaryTable } from './table-text.mjs';
import { normalizeTableFieldLayout, tableFieldLayoutWithoutFormulas, tableFormulaDefinitions, validateTableFieldCells,
  withTableFormulaDefinitions } from './table-field-data.mjs';

export const boardTableFieldsSchema = `
  CREATE TABLE IF NOT EXISTS board_table_fields (
    board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    object_id TEXT NOT NULL,
    created_revision INTEGER NOT NULL,
    text_digest TEXT NOT NULL CHECK (length(text_digest) = 64),
    fields TEXT NOT NULL CHECK (json_valid(fields) AND json_type(fields) = 'array'
      AND json_array_length(fields) BETWEEN 1 AND ${ordinaryTable.columns}),
    PRIMARY KEY (board_id, object_id),
    FOREIGN KEY (board_id, object_id) REFERENCES board_objects(board_id, id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS board_table_formula_layouts (
    board_id TEXT NOT NULL,
    object_id TEXT NOT NULL,
    layout_digest TEXT NOT NULL CHECK (length(layout_digest) = 64),
    definitions TEXT NOT NULL CHECK (length(CAST(definitions AS BLOB)) <= 65536 AND json_valid(definitions) AND json_type(definitions) = 'array'),
    PRIMARY KEY (board_id, object_id),
    FOREIGN KEY (board_id, object_id) REFERENCES board_table_fields(board_id, object_id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS board_table_row_layouts (
    board_id TEXT NOT NULL,
    object_id TEXT NOT NULL,
    active INTEGER NOT NULL CHECK (active IN (0, 1)),
    layout TEXT NOT NULL CHECK (length(CAST(layout AS BLOB)) <= 22000 AND json_valid(layout) AND json_type(layout) = 'object'),
    PRIMARY KEY (board_id, object_id),
    FOREIGN KEY (board_id, object_id) REFERENCES board_table_fields(board_id, object_id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE TRIGGER IF NOT EXISTS board_table_rows_invalidate
    AFTER UPDATE ON board_table_fields
    BEGIN
      UPDATE board_table_row_layouts SET active = 0
      WHERE board_id = OLD.board_id AND object_id = OLD.object_id AND active = 1;
    END;
`;

function textDigest(text) {
  return createHash('sha256').update(JSON.stringify(text)).digest('hex');
}

function formulaBasis(textHash, layout) {
  return textDigest([textHash, layout]);
}

function activeLayout(record, text) {
  // An edit by an older runtime can change the field order while the sidecar is inactive.
  if (!record || typeof text !== 'string' || record.text_digest !== textDigest(text)) return null;
  const fields = normalizeTableFieldLayout(JSON.parse(record.fields));
  // Older runtimes can edit the numeric projection. A changed text or layout leaves the formula dormant.
  const typed = record.layout_digest && record.layout_digest === formulaBasis(record.text_digest, record.fields)
    ? withTableFormulaDefinitions(fields, JSON.parse(record.definitions)) : fields;
  return { fields: typed, ...(record.row_layout && { rowLayout: normalizeTableRowLayout(JSON.parse(record.row_layout), text) }) };
}

export function prepareActiveTableFields(db) {
  const list = db.prepare(`SELECT f.object_id, f.fields, f.text_digest, o.payload, x.layout_digest, x.definitions, r.layout AS row_layout
    FROM board_table_fields f JOIN board_objects o ON o.board_id = f.board_id AND o.id = f.object_id
      AND o.created_revision = f.created_revision
    LEFT JOIN board_table_formula_layouts x ON x.board_id = f.board_id AND x.object_id = f.object_id
    LEFT JOIN board_table_row_layouts r ON r.board_id = f.board_id AND r.object_id = f.object_id AND r.active = 1
    WHERE f.board_id = ? AND o.deleted = 0 ORDER BY f.object_id`);
  return function active(boardId) {
    const layouts = new Map();
    for (const record of list.iterate(boardId)) {
      const object = JSON.parse(record.payload);
      if (object.type !== 'table') continue;
      const layout = activeLayout(record, object.text);
      if (layout) layouts.set(record.object_id, layout);
    }
    return layouts;
  };
}

export function createBoardTableFields(db) {
  const read = db.prepare(`SELECT f.fields, f.text_digest, x.layout_digest, x.definitions, r.layout AS row_layout
    FROM board_table_fields f
    LEFT JOIN board_table_formula_layouts x ON x.board_id = f.board_id AND x.object_id = f.object_id
    LEFT JOIN board_table_row_layouts r ON r.board_id = f.board_id AND r.object_id = f.object_id AND r.active = 1
    WHERE f.board_id = ? AND f.object_id = ? AND f.created_revision = ?`);
  const save = db.prepare(`INSERT INTO board_table_fields (board_id, object_id, created_revision, text_digest, fields)
    VALUES (?, ?, ?, ?, ?) ON CONFLICT (board_id, object_id)
    DO UPDATE SET created_revision = excluded.created_revision, text_digest = excluded.text_digest, fields = excluded.fields`);
  const saveFormulas = db.prepare(`INSERT INTO board_table_formula_layouts (board_id, object_id, layout_digest, definitions)
    VALUES (?, ?, ?, ?) ON CONFLICT (board_id, object_id)
    DO UPDATE SET layout_digest = excluded.layout_digest, definitions = excluded.definitions`);
  const saveRows = db.prepare(`INSERT INTO board_table_row_layouts (board_id, object_id, active, layout)
    VALUES (?, ?, 1, ?) ON CONFLICT (board_id, object_id) DO UPDATE SET active = 1, layout = excluded.layout`);
  const clearRows = db.prepare('DELETE FROM board_table_row_layouts WHERE board_id = ? AND object_id = ?');
  const clearFormulas = db.prepare('DELETE FROM board_table_formula_layouts WHERE board_id = ? AND object_id = ?');
  const clear = db.prepare('DELETE FROM board_table_fields WHERE board_id = ? AND object_id = ? AND created_revision = ?');

  return {
    read(boardId, objectId, generation, text) {
      return { generation, ...(activeLayout(read.get(boardId, objectId, generation), text) ?? { fields: null }) };
    },
    active: prepareActiveTableFields(db),
    write(boardId, objectId, generation, text, layout, rows) {
      if (!db.isTransaction) throw new Error('Les types et les cellules doivent être enregistrés dans la même transaction.');
      const fields = normalizeTableFieldLayout(layout);
      validateTableFieldCells(text, fields);
      if (rows != null && !fields) throw new Error('Un profil de colonnes est nécessaire aux dépendances de lignes.');
      const rowLayout = rows == null ? undefined : normalizeTableRowLayout(rows, text);
      if (fields === null) clear.run(boardId, objectId, generation);
      else {
        const digest = textDigest(text);
        const legacy = JSON.stringify(tableFieldLayoutWithoutFormulas(fields));
        save.run(boardId, objectId, generation, digest, legacy);
        const definitions = tableFormulaDefinitions(fields);
        if (definitions.length) saveFormulas.run(boardId, objectId, formulaBasis(digest, legacy), JSON.stringify(definitions));
        else clearFormulas.run(boardId, objectId);
        // The parent UPDATE also runs on rollback to an older server. Only a writer that checked row IDs may reactivate them.
        if (rowLayout) saveRows.run(boardId, objectId, JSON.stringify(rowLayout));
        else if (rows === null) clearRows.run(boardId, objectId);
      }
      return { generation, fields, ...(rowLayout && { rowLayout }) };
    },
  };
}
