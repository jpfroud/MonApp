import { coordinate, invalid, requireRecord } from './validation.mjs';

export const startViewSchema = `
  CREATE TABLE IF NOT EXISTS board_start_views (
    board_id TEXT PRIMARY KEY REFERENCES boards(id),
    x REAL NOT NULL CHECK (x BETWEEN -100000000 AND 100000000),
    y REAL NOT NULL CHECK (y BETWEEN -100000000 AND 100000000),
    zoom REAL NOT NULL CHECK (zoom BETWEEN 0.0001 AND 4)
  ) STRICT, WITHOUT ROWID;
`;

export function startViewInput(value) {
  const { x, y, zoom } = requireRecord(value);
  if (typeof zoom !== 'number' || !Number.isFinite(zoom) || zoom < 0.0001 || zoom > 4) {
    throw invalid('Le zoom de la vue de départ est invalide.');
  }
  return { x: coordinate(x), y: coordinate(y), zoom };
}

export function createStartViews(db, { requireBoard, transaction, recordBoardEvent }) {
  const read = db.prepare('SELECT x, y, zoom FROM board_start_views WHERE board_id = ?');
  const save = db.prepare(`INSERT INTO board_start_views (board_id, x, y, zoom) VALUES (?, ?, ?, ?)
    ON CONFLICT(board_id) DO UPDATE SET x = excluded.x, y = excluded.y, zoom = excluded.zoom
    WHERE excluded.x <> x OR excluded.y <> y OR excluded.zoom <> zoom`);
  const remove = db.prepare('DELETE FROM board_start_views WHERE board_id = ?');

  return {
    read: (boardId) => read.get(boardId) ?? null,
    copying(sourceId) {
      const view = read.get(sourceId);
      return targetId => view && save.run(targetId, view.x, view.y, view.zoom);
    },
    set(boardId, actorId, view, principal) {
      return transaction(() => {
        requireBoard(boardId, actorId, role => role === 'owner', principal);
        const result = view ? save.run(boardId, view.x, view.y, view.zoom) : remove.run(boardId);
        if (result.changes) recordBoardEvent(boardId, 'board.start_view_changed', actorId);
        return view;
      });
    },
  };
}
