import { identifier, invalid, requireRecord, RequestError } from './validation.mjs';

export const minCanvasDimension = 320;
export const maxCanvasDimension = 60_000;

function isDimension(value) {
  return Number.isInteger(value) && value >= minCanvasDimension && value <= maxCanvasDimension;
}

const maxCanvasCenter = 1e8;
const isCenter = value => Number.isInteger(value) && Math.abs(value) <= maxCanvasCenter;

/** `{ width, height }`, avec `x` et `y` ensemble pour un cadre qui n’est pas centré sur l’origine. */
export function isBoardCanvasBounds(value) {
  if (!value || typeof value !== 'object' || !isDimension(value.width) || !isDimension(value.height)) return false;
  const fields = Object.keys(value).length;
  return fields === 2 || (fields === 4 && isCenter(value.x) && isCenter(value.y));
}

/** Un cadre centré sur l’origine s’écrit sans centre, comme dans les versions précédentes. */
function placed(width, height, x = 0, y = 0) {
  return x || y ? { width, height, x, y } : { width, height };
}

/** Une page qui ne connaît pas le centre verrait le cadre au mauvais endroit : elle n’en reçoit pas. */
export function originCanvasBounds(state) {
  return state.bounds?.x === undefined ? state : { ...state, bounds: null };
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
  return { bounds: bounds && placed(bounds.width, bounds.height, bounds.x, bounds.y), expectedVersion, draftScope: identifier(draftScope) };
}

/**
 * Centre du cadre, `{ version, x, y }`. Le schéma SQLite est figé : il occupe une ligne masquée de `board_objects`, comme les
 * étiquettes (`board-tags.mjs`). Il ne vaut que pour la version des dimensions écrite avec lui : une image plus ancienne qui les
 * change remet ainsi le cadre à l’origine, où elle le montrait.
 */
const canvasCenterRow = ':canvas';

export function createBoardCanvasBounds(db, { transaction, requireBoard, requireWriteBoard }) {
  const select = db.prepare('SELECT version, width, height FROM board_canvas_bounds WHERE board_id = ?');
  const save = db.prepare(`INSERT INTO board_canvas_bounds (board_id, version, width, height) VALUES (?, ?, ?, ?)
    ON CONFLICT (board_id) DO UPDATE SET version = excluded.version, width = excluded.width, height = excluded.height`);

  const selectCenter = db.prepare('SELECT payload FROM board_objects WHERE board_id = ? AND id = ?');
  const saveCenter = db.prepare(`INSERT INTO board_objects (board_id, id, payload, created_revision, deleted) VALUES (?, ?, ?, 0, 1)
    ON CONFLICT (board_id, id) DO UPDATE SET payload = excluded.payload`);

  function read(boardId) {
    const row = select.get(boardId);
    if (row?.width == null) return { version: row?.version ?? 0, bounds: null };
    const stored = selectCenter.get(boardId, canvasCenterRow);
    const center = stored && JSON.parse(stored.payload);
    return { version: row.version, bounds: center?.version === row.version
      ? placed(row.width, row.height, center.x, center.y) : placed(row.width, row.height) };
  }

  function write(boardId, version, bounds) {
    save.run(boardId, version, bounds?.width ?? null, bounds?.height ?? null);
    if (bounds?.x !== undefined) saveCenter.run(boardId, canvasCenterRow, JSON.stringify({ version, x: bounds.x, y: bounds.y }));
  }

  return {
    read,
    copying(sourceId) {
      const { bounds } = read(sourceId);
      return targetId => bounds && write(targetId, 1, bounds);
    },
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
        if (['width', 'height', 'x', 'y'].every(field => bounds?.[field] === current.bounds?.[field])) return { state: current, changed: false };
        const version = current.version + 1;
        write(boardId, version, bounds);
        return { state: { version, bounds }, changed: true };
      });
    },
  };
}
