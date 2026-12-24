import { phrase } from './phrase.mjs';
import { invalid, RequestError } from './validation.mjs';

export const boardGroupGrantsSchema = `
  CREATE UNIQUE INDEX IF NOT EXISTS scim_directories_scope_key ON scim_directories(organization_id, id);
  CREATE TABLE IF NOT EXISTS board_group_grants (
    organization_id TEXT NOT NULL,
    board_id TEXT NOT NULL,
    directory_id TEXT NOT NULL,
    group_id TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('editor', 'commenter', 'viewer')),
    PRIMARY KEY (board_id, group_id),
    FOREIGN KEY (organization_id, board_id) REFERENCES organization_boards(organization_id, board_id),
    FOREIGN KEY (organization_id, directory_id) REFERENCES scim_directories(organization_id, id),
    FOREIGN KEY (directory_id, group_id) REFERENCES scim_groups(directory_id, id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS board_group_grants_by_group ON board_group_grants(directory_id, group_id, board_id);
`;

const boardGrantLimit = 20;
const groupBoardLimit = 16;
const availableRoles = new Set(['viewer', 'commenter', 'editor']);
const missing = () => new RequestError(404, 'board_group_not_found', 'Groupe d’annuaire indisponible sur ce tableau.');
const changedGrant = () => new RequestError(409, 'board_group_changed', 'L’accès de ce groupe a changé. Actualisez la liste avant de réessayer.');
const unavailable = () => new RequestError(403, 'board_group_unavailable', 'L’annuaire actif ne permet pas d’ajouter de groupes à ce tableau.');
const limit = message => new RequestError(409, 'board_group_limit', message);

export function createBoardGroupGrants(db, { roleLevels }) {
  const groupFields = `g.id, g.display_name AS displayName,
    (SELECT count(*) FROM scim_group_members m WHERE m.directory_id = g.directory_id AND m.group_id = g.id) AS memberCount`;
  const memberRoles = `JOIN organization_members o ON o.organization_id = r.organization_id AND o.user_id = ?
    JOIN scim_group_members m ON m.directory_id = r.directory_id AND m.group_id = r.group_id AND m.user_id = o.user_id`;
  const statement = Object.fromEntries(Object.entries({
    board: `SELECT 1 FROM organization_boards p JOIN boards b ON b.id = p.board_id
      WHERE p.board_id = ? AND p.organization_id = ? AND b.archived = 0`,
    directory: 'SELECT id FROM scim_directories WHERE organization_id = ? AND id = ? AND oidc_issuer IS ?',
    group: 'SELECT 1 FROM scim_groups WHERE directory_id = ? AND id = ?',
    current: 'SELECT directory_id, role FROM board_group_grants WHERE board_id = ? AND organization_id = ? AND group_id = ?',
    role: `SELECT r.role FROM board_group_grants r ${memberRoles} WHERE r.board_id = ?`,
    roster: `SELECT m.user_id AS userId, r.role FROM board_group_grants r
      JOIN scim_group_members m ON m.directory_id = r.directory_id AND m.group_id = r.group_id
      JOIN organization_members o ON o.organization_id = r.organization_id AND o.user_id = m.user_id
      WHERE r.board_id = ?`,
    rolesForBoards: `SELECT r.board_id, r.role FROM json_each(?) b
      JOIN board_group_grants r ON r.board_id = b.value ${memberRoles}`,
    groups: `SELECT ${groupFields} FROM scim_groups g WHERE g.directory_id = ? AND NOT EXISTS (
      SELECT 1 FROM board_group_grants r WHERE r.board_id = ? AND r.group_id = g.id
    ) ORDER BY g.name_key, g.id`,
    grants: `SELECT ${groupFields}, r.role, r.directory_id FROM board_group_grants r
      JOIN scim_groups g ON g.directory_id = r.directory_id AND g.id = r.group_id
      WHERE r.board_id = ? AND r.organization_id = ? ORDER BY g.name_key, g.id`,
    members: 'SELECT user_id AS userId FROM scim_group_members WHERE directory_id = ? AND group_id = ? ORDER BY user_id',
    boardCount: 'SELECT count(*) AS count FROM board_group_grants WHERE board_id = ?',
    groupCount: 'SELECT count(*) AS count FROM board_group_grants WHERE directory_id = ? AND group_id = ?',
    insert: 'INSERT INTO board_group_grants (organization_id, board_id, directory_id, group_id, role) VALUES (?, ?, ?, ?, ?)',
    update: 'UPDATE board_group_grants SET role = ? WHERE board_id = ? AND organization_id = ? AND group_id = ?',
    remove: 'DELETE FROM board_group_grants WHERE board_id = ? AND organization_id = ? AND group_id = ?',
    linked: `SELECT r.board_id AS boardId FROM board_group_grants r JOIN boards b ON b.id = r.board_id
      WHERE r.directory_id = ? AND r.group_id = ? AND b.archived = 0 ORDER BY r.board_id`,
    clear: 'DELETE FROM board_group_grants WHERE board_id = ?',
  }).map(([name, sql]) => [name, db.prepare(sql)]));

  function writableDirectory(organizationId, activeDirectory, canAdd) {
    if (!canAdd || !activeDirectory || activeDirectory.organizationId !== organizationId) return null;
    const { id, oidcIssuer } = activeDirectory;
    if (typeof id !== 'string' || (oidcIssuer !== null && typeof oidcIssuer !== 'string')) return null;
    return statement.directory.get(organizationId, id, oidcIssuer)?.id ?? null;
  }

  function stronger(current, candidate) {
    return (roleLevels.get(candidate) ?? 0) > (roleLevels.get(current) ?? 0) ? candidate : current;
  }

  return {
    role(boardId, userId) {
      let strongest = null;
      for (const { role } of statement.role.all(userId, boardId)) {
        strongest = stronger(strongest, role);
      }
      return strongest;
    },
    roster(boardId) {
      const result = new Map();
      for (const { userId, role } of statement.roster.all(boardId)) {
        result.set(userId, stronger(result.get(userId) ?? null, role));
      }
      return result;
    },
    rolesForBoards(boards, userId) {
      const result = new Map();
      for (const { board_id, role } of statement.rolesForBoards.all(boards, userId)) {
        result.set(board_id, stronger(result.get(board_id) ?? null, role));
      }
      return result;
    },
    list(boardId, organizationId, activeDirectory, canAdd) {
      if (!statement.board.get(boardId, organizationId)) return { canAdd: false, groups: [], grants: [] };
      const directory = writableDirectory(organizationId, activeDirectory, canAdd);
      return { canAdd: directory !== null, groups: directory ? statement.groups.all(directory, boardId) : [],
        grants: statement.grants.all(boardId, organizationId).map(({ directory_id, ...grant }) => ({
          ...grant, ...(directory !== directory_id && { readOnly: true }),
        })) };
    },
    change(boardId, organizationId, groupId, role, expectedRole, activeDirectory, canAdd) {
      if ([role, expectedRole].some(value => value !== null && !availableRoles.has(value))) throw invalid('Rôle de groupe invalide.');
      if (!statement.board.get(boardId, organizationId)) throw missing();
      const old = statement.current.get(boardId, organizationId, groupId);
      const previousRole = old?.role ?? null;
      if (previousRole === role) return { previousRole, userIds: [], changed: false };
      if (previousRole !== expectedRole) throw changedGrant();

      if (role === null) {
        const userIds = statement.members.all(old.directory_id, groupId).map(({ userId }) => userId);
        statement.remove.run(boardId, organizationId, groupId);
        return { previousRole, userIds, changed: true };
      }

      const directory = writableDirectory(organizationId, activeDirectory, canAdd);
      if (directory === null) throw unavailable();
      if (!statement.group.get(directory, groupId)) throw missing();
      if (old) {
        statement.update.run(role, boardId, organizationId, groupId);
      } else {
        if (statement.boardCount.get(boardId).count >= boardGrantLimit) throw limit(phrase('Un tableau accepte jusqu’à {count} groupes d’annuaire.', { count: boardGrantLimit }));
        if (statement.groupCount.get(directory, groupId).count >= groupBoardLimit) throw limit(phrase('Un groupe d’annuaire peut accéder à {count} tableaux au plus.', { count: groupBoardLimit }));
        statement.insert.run(organizationId, boardId, directory, groupId, role);
      }
      const userIds = statement.members.all(directory, groupId).map(({ userId }) => userId);
      return { previousRole, userIds, changed: true };
    },
    linkedBoards(directoryId, groupId) {
      return statement.linked.all(directoryId, groupId).map(({ boardId }) => boardId);
    },
    clearBoard(boardId) { statement.clear.run(boardId); },
  };
}
