import { RequestError } from './validation.mjs';

export const cardAssigneeSchema = `
  CREATE TABLE IF NOT EXISTS board_card_assignees (
    board_id TEXT NOT NULL,
    object_id TEXT NOT NULL,
    assignee_id TEXT NOT NULL,
    PRIMARY KEY (board_id, object_id),
    FOREIGN KEY (board_id, object_id) REFERENCES board_objects(board_id, id) ON DELETE CASCADE,
    FOREIGN KEY (board_id, assignee_id) REFERENCES board_members(board_id, user_id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS board_card_assignees_by_member ON board_card_assignees(board_id, assignee_id);
  CREATE TRIGGER IF NOT EXISTS remove_deleted_card_assignee AFTER UPDATE OF deleted ON board_objects
  WHEN NEW.deleted = 1 AND OLD.deleted = 0 BEGIN
    DELETE FROM board_card_assignees WHERE board_id = NEW.board_id AND object_id = NEW.id;
  END;
`;

export function createCardAssignees(db) {
  const eligible = db.prepare('SELECT 1 FROM board_members WHERE board_id = ? AND user_id = ?');
  const current = db.prepare('SELECT assignee_id FROM board_card_assignees WHERE board_id = ? AND object_id = ?');
  const board = db.prepare('SELECT object_id, assignee_id FROM board_card_assignees WHERE board_id = ? ORDER BY object_id');
  const assign = db.prepare(`INSERT INTO board_card_assignees (board_id, object_id, assignee_id) VALUES (?, ?, ?)
    ON CONFLICT (board_id, object_id) DO UPDATE SET assignee_id = excluded.assignee_id`);
  const unassign = db.prepare('DELETE FROM board_card_assignees WHERE board_id = ? AND object_id = ?');
  const clear = db.prepare('DELETE FROM board_card_assignees WHERE board_id = ?');

  return {
    validate(boardId, assigneeId) {
      if (assigneeId != null && !eligible.get(boardId, assigneeId)) {
        throw new RequestError(409, 'card_assignee_unavailable', 'Ce compte n’est pas membre de ce tableau.');
      }
    },
    set(boardId, objectId, assigneeId) {
      if (assigneeId === null) unassign.run(boardId, objectId);
      else assign.run(boardId, objectId, assigneeId);
    },
    current: (boardId, objectId) => current.get(boardId, objectId)?.assignee_id,
    list: (boardId) => board.all(boardId).map(({ object_id, assignee_id }) => ({ objectId: object_id, assigneeId: assignee_id })),
    clear: (boardId) => clear.run(boardId),
  };
}
