import { identifier, invalid, requireRecord } from './validation.mjs';

export const defaultBoardBackground = 'mist';
const backgrounds = ['white', 'sand', 'mint', 'sky', 'lilac', 'rose', 'fog', 'slate', 'graphite', 'night'];

export const boardAppearanceSchema = `
  CREATE TABLE IF NOT EXISTS board_appearance (
    board_id TEXT PRIMARY KEY REFERENCES boards(id) ON DELETE CASCADE,
    background TEXT NOT NULL CHECK (background IN (${backgrounds.map(background => `'${background}'`).join(', ')}))
  ) STRICT, WITHOUT ROWID;
`;

export const isBoardBackground = value => value === defaultBoardBackground || backgrounds.includes(value);

export function boardBackgroundInput(value) {
  if (!isBoardBackground(value)) throw invalid('Couleur de fond du tableau inconnue.');
  return value;
}

export function boardAppearanceInput(value) {
  const { background, draftScope } = requireRecord(value);
  if (Object.keys(value).length !== 2) throw invalid('Indiquez une couleur de fond et le droit d’édition courant.');
  return { background: boardBackgroundInput(background), draftScope: identifier(draftScope) };
}

export function createBoardAppearance(db, { transaction, requireBoard, requireWriteBoard }) {
  const select = db.prepare('SELECT background FROM board_appearance WHERE board_id = ?');
  const save = db.prepare(`INSERT INTO board_appearance (board_id, background) VALUES (?, ?)
    ON CONFLICT (board_id) DO UPDATE SET background = excluded.background WHERE background <> excluded.background`);
  const remove = db.prepare('DELETE FROM board_appearance WHERE board_id = ?');
  const read = boardId => select.get(boardId)?.background ?? defaultBoardBackground;

  function write(boardId, background) {
    const result = background === defaultBoardBackground ? remove.run(boardId) : save.run(boardId, background);
    return result.changes !== 0;
  }

  return {
    read,
    write,
    get(boardId, userId, principal) {
      return transaction(() => {
        requireBoard(boardId, userId, undefined, principal);
        return read(boardId);
      }, 'DEFERRED');
    },
    update(boardId, userId, { background, draftScope }, principal) {
      return transaction(() => {
        requireWriteBoard(boardId, userId, draftScope, principal);
        return { background, changed: write(boardId, background) };
      });
    },
  };
}
