import { randomUUID } from 'node:crypto';
import { validSavedTableView, tableViewPresentationFits } from './table-view-schema.mjs';
import { identifier, invalid, RequestError } from './validation.mjs';

export const boardTableSharedViewSchema = `
  CREATE TABLE IF NOT EXISTS board_table_shared_views (
    board_id TEXT NOT NULL, object_id TEXT NOT NULL, generation INTEGER NOT NULL,
    organization_id TEXT, tag TEXT NOT NULL CHECK (length(tag) = 36),
    payload TEXT CHECK (length(CAST(payload AS BLOB)) <= 8192 AND json_valid(payload) AND json_type(payload) = 'object'),
    PRIMARY KEY (board_id, object_id),
    FOREIGN KEY (board_id, object_id) REFERENCES board_objects(board_id, id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
`;

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

export function sharedTableViewGeneration(search) {
  const raw = search.get('generation');
  const generation = Number(raw);
  if (search.size !== 1 || raw !== String(generation) || !Number.isSafeInteger(generation)) throw invalid('Génération de grille invalide.');
  return generation;
}

function isShareable(view) {
  return validSavedTableView(view) && view.basis === 'fields' && view.settings.query === ''
    && view.settings.filterColumn === null && view.settings.rules.length === 0;
}

// Only these view settings cross the board boundary. There is no cell data or local filter state.
function sharedProjection(view, fields) {
  if (!fields || !isShareable(view)) return null;
  const kinds = new Map(fields.map(field => [field.id, field.kind]));
  const { order, hidden, sortColumn, sortDirection, groupColumn, presentation } = view.settings;
  if (![...order, sortColumn, groupColumn].every(column => column === null || kinds.has(column))
    || !tableViewPresentationFits(presentation, column => kinds.get(column))
    || (presentation && !kinds.has(presentation.title))) return null;
  const layout = presentation?.mode === 'kanban' ? { mode: 'kanban', group: presentation.group, title: presentation.title }
    : presentation && { mode: 'timeline', title: presentation.title, start: presentation.start,
      end: presentation.end, scale: presentation.scale, anchor: presentation.anchor };
  return { version: 1, basis: 'fields', name: view.name, settings: {
    query: '', filterColumn: null, filterMode: 'all', rules: [], order, hidden, sortColumn, sortDirection, groupColumn,
    ...(layout && { presentation: layout }),
  } };
}

export function sharedTableViewUpdate(input) {
  const { expectedTag, draftScope, view } = input;
  const validTag = expectedTag === null || (typeof expectedTag === 'string' && expectedTag.length === 36 && uuid.test(expectedTag));
  if (Object.keys(input).length !== 3 || !validTag || (view !== null && !isShareable(view))) {
    throw invalid('Vue de grille partagée invalide.');
  }
  return { expectedTag, draftScope: identifier(draftScope), view };
}

export function createBoardTableSharedViews(db) {
  const get = db.prepare(`SELECT tag, payload FROM board_table_shared_views
    WHERE board_id = ? AND object_id = ? AND generation = ? AND organization_id IS ?`);
  const put = db.prepare(`INSERT INTO board_table_shared_views (board_id, object_id, generation, organization_id, tag, payload)
    VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (board_id, object_id) DO UPDATE SET
    generation = excluded.generation, organization_id = excluded.organization_id, tag = excluded.tag, payload = excluded.payload`);
  return {
    state(board, objectId, generation, fields, change) {
      const current = get.get(board.id, objectId, generation, board.organization_id);
      const tag = current?.tag ?? null;
      if (!change) {
        const view = current?.payload ? sharedProjection(JSON.parse(current.payload), fields) : null;
        return { generation, tag, view, unavailable: !!current?.payload && view === null };
      }
      if (change.expectedTag !== tag) {
        throw new RequestError(409, 'shared_table_view_changed', 'La vue partagée a changé. Rechargez-la avant de réessayer.');
      }
      const view = change.view === null ? null : sharedProjection(change.view, fields);
      if (view === null && change.view !== null) {
        throw new RequestError(409, 'shared_table_view_columns', 'Les colonnes de la vue ne correspondent plus à cette grille.');
      }
      const nextTag = randomUUID();
      put.run(board.id, objectId, generation, board.organization_id, nextTag, view === null ? null : JSON.stringify(view));
      return { generation, tag: nextTag, view, unavailable: false };
    },
  };
}
