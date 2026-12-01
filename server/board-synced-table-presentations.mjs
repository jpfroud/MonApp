import { randomUUID } from 'node:crypto';
import { normalizeTypedTablePresentation, tableViewPresentationFits } from './table-view-schema.mjs';
import { identifier, invalid, RequestError } from './validation.mjs';

export const syncedTablePresentationSchema = `
  CREATE TABLE IF NOT EXISTS board_synced_table_presentations (
    board_id TEXT NOT NULL, copy_id TEXT NOT NULL, copy_generation INTEGER NOT NULL,
    source_board_id TEXT NOT NULL, source_object_id TEXT NOT NULL, source_generation INTEGER NOT NULL,
    organization_id TEXT, personal_owner_id TEXT, tag TEXT NOT NULL CHECK (length(tag) = 36),
    payload TEXT CHECK (length(CAST(payload AS BLOB)) <= 512 AND json_valid(payload) AND json_type(payload) = 'object'),
    PRIMARY KEY (board_id, copy_id),
    FOREIGN KEY (board_id, copy_id) REFERENCES board_synced_copies(board_id, id) ON DELETE CASCADE,
    CHECK ((organization_id IS NOT NULL) <> (personal_owner_id IS NOT NULL))
  ) STRICT, WITHOUT ROWID;
`;

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

export function syncedTablePresentationInput(input) {
  const { draftScope, copyGeneration, sourceGeneration, expectedTag, presentation } = input;
  const layout = presentation === null ? null : normalizeTypedTablePresentation(presentation);
  const validTag = expectedTag === null || (typeof expectedTag === 'string' && expectedTag.length === 36 && uuid.test(expectedTag));
  if (Object.keys(input).length !== 5 || !Number.isSafeInteger(copyGeneration) || copyGeneration <= 0 ||
      !Number.isSafeInteger(sourceGeneration) || !validTag || (!layout && presentation !== null)) {
    throw invalid('Disposition de grille synchronisée invalide.');
  }
  return { draftScope: identifier(draftScope), copyGeneration, sourceGeneration, expectedTag, presentation: layout };
}

function compatible(presentation, fields) {
  if (!presentation || !fields) return false;
  const kindOf = id => fields.find(field => field.id === id)?.kind;
  return kindOf(presentation.title) !== undefined && tableViewPresentationFits(presentation, kindOf);
}

export function createSyncedTablePresentations(db) {
  const get = db.prepare(`SELECT tag, payload FROM board_synced_table_presentations
    WHERE board_id = ? AND copy_id = ? AND copy_generation = ? AND source_board_id = ? AND source_object_id = ?
      AND source_generation = ? AND organization_id IS ? AND personal_owner_id IS ?`);
  const put = db.prepare(`INSERT INTO board_synced_table_presentations
    (board_id, copy_id, copy_generation, source_board_id, source_object_id, source_generation, organization_id, personal_owner_id, tag, payload)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (board_id, copy_id) DO UPDATE SET
    copy_generation = excluded.copy_generation, source_board_id = excluded.source_board_id, source_object_id = excluded.source_object_id,
    source_generation = excluded.source_generation, organization_id = excluded.organization_id, personal_owner_id = excluded.personal_owner_id,
    tag = excluded.tag, payload = excluded.payload`);
  return function state(board, copyId, { table, source, sourceObjectId, generation, copyGeneration, scope }, change) {
    const binding = [board.id, copyId, copyGeneration, source.id, sourceObjectId, generation, scope.organizationId, scope.personalOwnerId];
    const current = get.get(...binding);
    const tag = current?.tag ?? null;
    const fields = table.columnFields.fields;
    const writable = board.role === 'owner';
    const result = { copyGeneration, sourceGeneration: generation, writable };
    if (!change) {
      const layout = current?.payload ? normalizeTypedTablePresentation(JSON.parse(current.payload)) : null;
      return { ...result, tag, presentation: compatible(layout, fields) ? layout : null };
    }
    if (change.copyGeneration !== copyGeneration || change.sourceGeneration !== generation || change.expectedTag !== tag) {
      throw new RequestError(409, 'synced_table_presentation_changed', 'La grille ou sa disposition a changé. Actualisez la copie.');
    }
    const layout = change.presentation;
    if (!compatible(layout, fields) && layout !== null) {
      throw new RequestError(409, 'synced_table_presentation_columns', 'Les champs de la disposition ne correspondent plus à l’original.');
    }
    const nextTag = randomUUID();
    put.run(...binding, nextTag, layout === null ? null : JSON.stringify(layout));
    return { ...result, tag: nextTag, presentation: layout };
  };
}
