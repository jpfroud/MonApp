import { runTransaction } from './database.mjs';

const jsonField = (column, path) => `CASE WHEN json_valid(${column}) THEN json_extract(${column}, '${path}') END`;
const deletionKind = jsonField('payload', '$.kind');
const deletedObject = jsonField('payload', '$.objectId');
const deleteIndex = 'board_operations_deleted_object_revision';

const creationKind = jsonField('creation.payload', '$.kind');
const creationType = jsonField('creation.payload', '$.object.type');
const createdObject = jsonField('creation.payload', '$.object.id');
const anonymousSticky = `${creationKind} = 'create' AND ${creationType} = 'sticky'
  AND typeof(${createdObject}) = 'text' AND length(${createdObject}) > 0`;

export const noteAuthorAttributionSchema = `
  CREATE TABLE IF NOT EXISTS board_anonymous_note_attributions (
    board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    object_id TEXT NOT NULL,
    PRIMARY KEY (board_id, object_id)
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS board_note_attribution_migrations (
    name TEXT PRIMARY KEY
  ) STRICT, WITHOUT ROWID;

  CREATE INDEX IF NOT EXISTS ${deleteIndex} ON board_operations (board_id, ${deletedObject}, revision)
    WHERE ${deletionKind} = 'delete';

  CREATE TRIGGER IF NOT EXISTS retain_anonymous_note_attribution
    AFTER INSERT ON private_workshop_anonymous_operations BEGIN
      INSERT OR IGNORE INTO board_anonymous_note_attributions (board_id, object_id)
        SELECT NEW.board_id, ${createdObject}
          FROM board_operations creation
          WHERE creation.board_id = NEW.board_id AND creation.revision = NEW.revision AND ${anonymousSticky};
    END;

`;

const backfillAnonymous = matching => `INSERT OR IGNORE INTO board_anonymous_note_attributions (board_id, object_id)
    SELECT marker.board_id, ${createdObject}
      FROM private_workshop_anonymous_operations marker
      JOIN board_operations creation ON creation.board_id = marker.board_id AND creation.revision = marker.revision
      WHERE ${matching};`;
// Le déclencheur ne retient que les post-it. Les autres objets d’une manche anonyme se retrouvent ici, puis à chaque révélation.
const backfills = [
  ['anonymous-note-attribution-v1', backfillAnonymous(anonymousSticky)],
  ['anonymous-object-attribution-v1', backfillAnonymous(`${creationKind} = 'create' AND typeof(${createdObject}) = 'text' AND length(${createdObject}) > 0`)],
];

export function initializeNoteAuthorAttribution(db) {
  const complete = db.prepare('SELECT 1 FROM board_note_attribution_migrations WHERE name = ?');
  if (backfills.every(([migration]) => complete.get(migration))) return;
  runTransaction(db, () => {
    for (const [migration, backfill] of backfills) {
      if (complete.get(migration)) continue;
      db.exec(backfill);
      db.prepare('INSERT INTO board_note_attribution_migrations (name) VALUES (?)').run(migration);
    }
  });
}

export function createNoteAuthorAttribution(db, { activeName }) {
  const read = db.prepare(`
    WITH /* board $boardId */ selection AS (
      SELECT json_extract(value, '$[0]') AS id, json_extract(value, '$[1]') AS generation FROM json_each($selection)
    )
    SELECT selected.id,
      anonymous.object_id IS NOT NULL OR marker.revision IS NOT NULL AS anonymous,
      CASE WHEN anonymous.object_id IS NULL AND marker.revision IS NULL
        AND ${creationKind} = 'create' AND ${creationType} = 'sticky' AND ${createdObject} = selected.id
        AND NOT EXISTS (
          SELECT 1 FROM board_operations INDEXED BY ${deleteIndex}
          WHERE board_id = $boardId AND ${deletionKind} = 'delete'
            AND ${deletedObject} = selected.id AND revision < selected.generation
        )
        THEN creation.user_id
      END AS authorId
    FROM selection selected
    CROSS JOIN board_objects current ON current.board_id = $boardId AND current.id = selected.id
      AND current.created_revision = selected.generation AND current.deleted = 0
    LEFT JOIN board_anonymous_note_attributions anonymous ON anonymous.board_id = $boardId AND anonymous.object_id = selected.id
    LEFT JOIN board_operations creation ON creation.board_id = $boardId AND creation.revision = selected.generation AND selected.generation > 0
    LEFT JOIN private_workshop_anonymous_operations marker ON marker.board_id = creation.board_id AND marker.revision = creation.revision
  `);

  return (boardId, selection) => {
    const candidates = [];
    const attribution = new Map();
    for (const { object, anchor } of selection) {
      if (object.type !== 'sticky') continue;
      attribution.set(object.id, { kind: 'unknown' });
      if (object.id === anchor.id && Number.isSafeInteger(anchor.generation)) candidates.push([object.id, anchor.generation]);
    }
    if (!candidates.length) return attribution;

    const names = new Map();
    for (const { id, anonymous, authorId } of read.iterate({ $boardId: boardId, $selection: JSON.stringify(candidates) })) {
      if (anonymous) {
        // An anonymous ID stays anonymous after an undo even if that create used a member's identity.
        attribution.set(id, { kind: 'anonymous' });
      } else if (authorId) {
        if (!names.has(authorId)) names.set(authorId, activeName(boardId, authorId));
        const name = names.get(authorId);
        if (typeof name === 'string' && name.length > 0) attribution.set(id, { kind: 'active', key: authorId, name });
      }
    }
    return attribution;
  };
}
