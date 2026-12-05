import { maximumVersionObjects, maximumVersionRichTextBytes } from './board-version-capture.mjs';

const routeNamed = 'board_version_route_shape_format';
const shapeTypes = "('rect', 'ellipse')";

const schema = `
  CREATE TABLE IF NOT EXISTS board_version_shape_rich_text (
    board_id TEXT NOT NULL,
    version_id TEXT NOT NULL REFERENCES board_versions(id) ON DELETE CASCADE,
    object_id TEXT NOT NULL,
    format TEXT NOT NULL CHECK (octet_length(format) <= 32768 AND json_valid(format) AND json_type(format) = 'object'),
    PRIMARY KEY (board_id, version_id, object_id)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS board_version_shape_rich_text_by_version ON board_version_shape_rich_text(version_id);

  CREATE TABLE IF NOT EXISTS board_auto_version_shape_rich_text (
    version_id TEXT PRIMARY KEY REFERENCES board_auto_versions(id) ON DELETE CASCADE,
    formats TEXT NOT NULL CHECK (json_valid(formats) AND json_type(formats) = 'array'
      AND json_array_length(formats) BETWEEN 1 AND ${maximumVersionObjects}),
    byte_count INTEGER NOT NULL CHECK (byte_count BETWEEN 2 AND ${maximumVersionRichTextBytes}
      AND byte_count = octet_length(formats))
  ) STRICT, WITHOUT ROWID;
`;

const routes = `
  CREATE TRIGGER IF NOT EXISTS ${routeNamed} AFTER INSERT ON board_version_rich_text
  WHEN EXISTS (
    SELECT 1 FROM board_versions v JOIN boards b ON b.id = v.board_id
    WHERE v.id = NEW.version_id AND v.board_id = NEW.board_id AND CASE
      WHEN b.revision = v.revision THEN (
        SELECT json_extract(o.payload, '$.type') FROM board_objects o
        WHERE o.board_id = v.board_id AND o.id = NEW.object_id AND o.deleted = 0
      ) IN ${shapeTypes}
      ELSE EXISTS (
        SELECT 1 FROM json_each(v.snapshot) o
        WHERE json_extract(o.value, '$.id') = NEW.object_id AND json_extract(o.value, '$.type') IN ${shapeTypes}
      )
    END
  )
  BEGIN
    INSERT INTO board_version_shape_rich_text (board_id, version_id, object_id, format)
      VALUES (NEW.board_id, NEW.version_id, NEW.object_id, NEW.format);
    DELETE FROM board_version_rich_text
      WHERE board_id = NEW.board_id AND version_id = NEW.version_id AND object_id = NEW.object_id;
  END;
`;

function routeAutomatic(event) {
  // Neither legacy writer knows the shape sidecar. Classify its entries against the frozen scene.
  return `
    CREATE TRIGGER IF NOT EXISTS board_auto_version_route_shape_formats_${event.toLowerCase()}
    AFTER ${event} ON board_auto_version_rich_text
    WHEN NOT EXISTS (SELECT 1 FROM board_auto_version_shape_rich_text s WHERE s.version_id = NEW.version_id)
    BEGIN
      INSERT INTO board_auto_version_shape_rich_text (version_id, formats, byte_count)
      SELECT NEW.version_id, formats, octet_length(formats) FROM (
        WITH shapes AS MATERIALIZED (
          SELECT json_extract(o.value, '$.id') AS id
          FROM board_auto_versions v, json_each(v.snapshot) o
          WHERE v.id = NEW.version_id AND json_extract(o.value, '$.type') IN ${shapeTypes}
        )
        SELECT json_group_array(json(entry.value) ORDER BY entry.key) AS formats
        FROM board_auto_versions v JOIN boards b ON b.id = v.board_id, json_each(NEW.formats) entry
        WHERE v.id = NEW.version_id AND CASE
          WHEN b.revision = v.revision THEN (
            SELECT json_extract(o.payload, '$.type') FROM board_objects o
            WHERE o.board_id = v.board_id AND o.id = json_extract(entry.value, '$.objectId') AND o.deleted = 0
          ) IN ${shapeTypes}
          ELSE json_extract(entry.value, '$.objectId') IN (SELECT id FROM shapes)
        END
      ) WHERE formats <> '[]';
      DELETE FROM board_auto_version_rich_text WHERE version_id = NEW.version_id
        AND json_array_length(NEW.formats) = (
          SELECT json_array_length(s.formats) FROM board_auto_version_shape_rich_text s WHERE s.version_id = NEW.version_id
        );
      UPDATE board_auto_version_rich_text SET (formats, byte_count) = (
        SELECT formats, octet_length(formats) FROM (
          SELECT json_group_array(json(entry.value) ORDER BY entry.key) AS formats
          FROM json_each(NEW.formats) entry
          WHERE json_extract(entry.value, '$.objectId') NOT IN (
            SELECT json_extract(shape.value, '$.objectId')
            FROM board_auto_version_shape_rich_text s, json_each(s.formats) shape
            WHERE s.version_id = NEW.version_id
          )
        )
      ) WHERE version_id = NEW.version_id
        AND EXISTS (SELECT 1 FROM board_auto_version_shape_rich_text s WHERE s.version_id = NEW.version_id);
    END;
  `;
}

export function initializeVersionShapeFormats(db) {
  if (!db.isTransaction) throw new Error('Version label storage requires a SQLite transaction');
  if (db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'trigger' AND name = ?").get(routeNamed)) return;
  db.exec(schema + routes + routeAutomatic('INSERT') + routeAutomatic('UPDATE'));
  // Development builds stored shape entries in the original tables. Move only those entries.
  db.exec(`
    WITH shape_objects AS MATERIALIZED (
      SELECT v.id AS version_id, v.board_id, json_extract(o.value, '$.id') AS object_id
      FROM board_versions v, json_each(v.snapshot) o
      WHERE EXISTS (SELECT 1 FROM board_version_rich_text r WHERE r.board_id = v.board_id AND r.version_id = v.id)
        AND json_extract(o.value, '$.type') IN ${shapeTypes}
    )
    INSERT INTO board_version_shape_rich_text (board_id, version_id, object_id, format)
      SELECT r.board_id, r.version_id, r.object_id, r.format
      FROM board_version_rich_text r JOIN shape_objects s USING (board_id, version_id, object_id);
    DELETE FROM board_version_rich_text AS r WHERE EXISTS (
      SELECT 1 FROM board_version_shape_rich_text s
      WHERE s.board_id = r.board_id AND s.version_id = r.version_id AND s.object_id = r.object_id
    );
    UPDATE board_auto_version_rich_text SET formats = formats;
    DROP TRIGGER board_auto_version_route_shape_formats_update;
  `);
}
