import { phrase } from './phrase.mjs';
import { invalid, nameText } from './validation.mjs';

const statuses = ['draft', 'in-review', 'approved', 'done', 'outdated'];
const descriptionLimit = 2_000;

export const boardDetailsSchema = `
  CREATE TABLE IF NOT EXISTS board_details (
    board_id TEXT PRIMARY KEY REFERENCES boards(id) ON DELETE CASCADE,
    description TEXT CHECK (length(description) <= ${descriptionLimit}),
    status TEXT CHECK (status IN (${statuses.map(status => `'${status}'`).join(', ')})),
    CHECK (description IS NOT NULL OR status IS NOT NULL)
  ) STRICT, WITHOUT ROWID;
`;

export function boardDetailsInput(input) {
  const details = {};
  if (Object.hasOwn(input, 'description')) {
    const value = input.description;
    if (value !== null && (typeof value !== 'string' || value.includes('\0') || value.trim().length > descriptionLimit)) {
      throw invalid(phrase('La description accepte jusqu’à {max} caractères.', { max: descriptionLimit }));
    }
    details.description = value?.trim() || null;
  }
  if (Object.hasOwn(input, 'status')) {
    if (input.status !== null && !statuses.includes(input.status)) throw invalid('Statut du tableau invalide.');
    details.status = input.status;
  }
  return details;
}

export function boardUpdateInput(input) {
  const update = boardDetailsInput(input);
  if (Object.hasOwn(input, 'name')) update.name = nameText(input.name, 'Le nom du tableau', 120);
  if (!Object.keys(update).length) throw invalid('Indiquez un nom, une description ou un statut.');
  return update;
}

export function createBoardDetails(db) {
  const get = db.prepare('SELECT description, status FROM board_details WHERE board_id = ?');
  const set = db.prepare(`INSERT INTO board_details (board_id, description, status) VALUES (?, ?, ?)
    ON CONFLICT (board_id) DO UPDATE SET description = excluded.description, status = excluded.status`);
  const remove = db.prepare('DELETE FROM board_details WHERE board_id = ?');
  return {
    read: (boardId) => get.get(boardId) ?? { description: null, status: null },
    set(boardId, description, status) {
      if (description === null && status === null) remove.run(boardId);
      else set.run(boardId, description, status);
    },
  };
}
