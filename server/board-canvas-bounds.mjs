import { identifier, invalid, requireRecord, RequestError } from './validation.mjs';

export const minCanvasDimension = 320;
export const maxCanvasDimension = 60_000;

function isDimension(value) {
  return Number.isInteger(value) && value >= minCanvasDimension && value <= maxCanvasDimension;
}

export function isBoardCanvasBounds(value) {
  return Boolean(value && typeof value === 'object' && Object.keys(value).length === 2
    && isDimension(value.width) && isDimension(value.height));
}

export function isBoardCanvasBoundsState(value) {
  return Boolean(value && typeof value === 'object' && Number.isSafeInteger(value.version) && value.version >= 0
    && (value.bounds === null || isBoardCanvasBounds(value.bounds)));
}

export const boardCanvasBoundsSchema = `
  CREATE TABLE IF NOT EXISTS board_canvas_bounds (
    board_id TEXT PRIMARY KEY REFERENCES boards(id) ON DELETE CASCADE,
    version INTEGER NOT NULL CHECK (version > 0),
    width INTEGER,
    height INTEGER,
    CHECK ((width IS NULL AND height IS NULL) OR (width IS NOT NULL AND height IS NOT NULL
      AND width BETWEEN ${minCanvasDimension} AND ${maxCanvasDimension}
      AND height BETWEEN ${minCanvasDimension} AND ${maxCanvasDimension}))
  ) STRICT, WITHOUT ROWID;
`;

export function boardCanvasBoundsInput(value) {
  const { bounds, expectedVersion, draftScope } = requireRecord(value);
  if (Object.keys(value).length !== 3 || (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0)
    || (bounds !== null && !isBoardCanvasBounds(bounds))) throw invalid('Les dimensions du canevas sont invalides.');
  return { bounds, expectedVersion, draftScope: identifier(draftScope) };
}

export function createBoardCanvasBounds(db, { transaction, requireBoard, requireWriteBoard }) {
  const select = db.prepare('SELECT version, width, height FROM board_canvas_bounds WHERE board_id = ?');
  const save = db.prepare(`INSERT INTO board_canvas_bounds (board_id, version, width, height) VALUES (?, ?, ?, ?)
    ON CONFLICT (board_id) DO UPDATE SET version = excluded.version, width = excluded.width, height = excluded.height`);

  function read(boardId) {
    const row = select.get(boardId);
    return { version: row?.version ?? 0, bounds: row?.width == null ? null : { width: row.width, height: row.height } };
  }

  return {
    read,
    get(boardId, userId, principal) {
      return transaction(() => {
        requireBoard(boardId, userId, undefined, principal);
        return read(boardId);
      }, 'DEFERRED');
    },
    update(boardId, userId, { bounds, expectedVersion, draftScope }, principal) {
      return transaction(() => {
        const board = requireWriteBoard(boardId, userId, draftScope, principal);
        if (board.role !== 'owner') throw new RequestError(403, 'forbidden', 'Seul le propriétaire peut définir les dimensions du canevas.');
        const current = read(boardId);
        if (current.version !== expectedVersion) throw new RequestError(409, 'board_canvas_bounds_changed', 'Les dimensions du canevas ont changé. Relisez le réglage avant d’enregistrer.');
        if (bounds?.width === current.bounds?.width && bounds?.height === current.bounds?.height) return { state: current, changed: false };
        const version = current.version + 1;
        save.run(boardId, version, bounds?.width ?? null, bounds?.height ?? null);
        return { state: { version, bounds }, changed: true };
      });
    },
  };
}
