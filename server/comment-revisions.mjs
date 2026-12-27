import { invalid, RequestError } from './validation.mjs';

export const commentRevisionSchema = `
  CREATE TABLE IF NOT EXISTS comment_revisions (
    comment_id TEXT PRIMARY KEY REFERENCES comments(id) ON DELETE CASCADE,
    version INTEGER NOT NULL CHECK (version BETWEEN 1 AND 9007199254740991),
    edited_at TEXT,
    deleted_at TEXT
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS comments_by_parent ON comments(board_id, parent_id);
`;

export function commentVersion(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw invalid('Version du commentaire invalide.');
  return value;
}

export function commentDeleteVersion(params) {
  const values = params.getAll('expectedVersion');
  if (values.length !== 1 || !/^\d{1,16}$/.test(values[0])) throw invalid('Version du commentaire invalide.');
  return commentVersion(Number(values[0]));
}

export const deletedComment = () => new RequestError(409, 'comment_deleted', 'Ce commentaire a été supprimé.');
export const changedComment = () => new RequestError(409, 'comment_changed', 'Ce commentaire a changé. Actualisez-le puis réessayez.');
