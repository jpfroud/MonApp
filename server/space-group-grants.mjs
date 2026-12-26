import { phrase } from './phrase.mjs';
import { invalid, RequestError } from './validation.mjs';

export const spaceGroupGrantsSchema = `
  CREATE TABLE IF NOT EXISTS space_group_grants (
    organization_id TEXT NOT NULL,
    space_id TEXT NOT NULL,
    directory_id TEXT NOT NULL,
    group_id TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('editor', 'commenter', 'viewer')),
    PRIMARY KEY (space_id, group_id),
    FOREIGN KEY (organization_id, space_id) REFERENCES private_spaces(organization_id, id),
    FOREIGN KEY (organization_id, directory_id) REFERENCES scim_directories(organization_id, id),
    FOREIGN KEY (directory_id, group_id) REFERENCES scim_groups(directory_id, id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS space_group_grants_by_group ON space_group_grants(directory_id, group_id, space_id);
`;

const spaceGrantLimit = 20;
const availableRoles = new Set(['viewer', 'commenter', 'editor']);
const missing = () => new RequestError(404, 'space_group_not_found', 'Groupe d’annuaire indisponible dans ce salon.');
const changedGrant = () => new RequestError(409, 'space_group_changed', 'L’accès de ce groupe a changé. Actualisez la liste avant de réessayer.');
const unavailable = () => new RequestError(403, 'space_group_unavailable', 'L’annuaire actif ne permet pas de modifier cet accès de groupe.');
const limit = () => new RequestError(409, 'space_group_limit', phrase('Un salon accepte jusqu’à {count} groupes d’annuaire.', { count: spaceGrantLimit }));

function roleSources(oneMember) {
  return `SELECT m.user_id AS userId, m.role FROM private_space_members m
      JOIN organization_members o ON o.organization_id = m.organization_id AND o.user_id = m.user_id
      WHERE m.space_id = ? ${oneMember ? 'AND m.user_id = ?' : ''}
    UNION ALL
    SELECT m.user_id AS userId, r.role FROM space_group_grants r
      JOIN scim_group_members m ON m.directory_id = r.directory_id AND m.group_id = r.group_id
      JOIN organization_members o ON o.organization_id = r.organization_id AND o.user_id = m.user_id
      WHERE r.space_id = ? ${oneMember ? 'AND m.user_id = ?' : ''}`;
}

export function createSpaceGroupGrants(db, { roleLevels }) {
  const groupFields = `g.id, g.display_name AS displayName,
    (SELECT count(*) FROM scim_group_members m WHERE m.directory_id = g.directory_id AND m.group_id = g.id) AS memberCount`;
  const statement = Object.fromEntries(Object.entries({
    space: 'SELECT 1 FROM private_spaces WHERE id = ? AND organization_id = ?',
    directory: 'SELECT id FROM scim_directories WHERE organization_id = ? AND id = ? AND oidc_issuer IS ?',
    group: 'SELECT 1 FROM scim_groups WHERE directory_id = ? AND id = ?',
    current: 'SELECT directory_id, role FROM space_group_grants WHERE space_id = ? AND organization_id = ? AND group_id = ?',
    role: roleSources(true),
    roster: `${roleSources(false)} ORDER BY userId`,
    groups: `SELECT ${groupFields} FROM scim_groups g WHERE g.directory_id = ? AND NOT EXISTS (
      SELECT 1 FROM space_group_grants r WHERE r.space_id = ? AND r.group_id = g.id
    ) ORDER BY g.name_key, g.id`,
    grants: `SELECT ${groupFields}, r.role, r.directory_id FROM space_group_grants r
      JOIN scim_groups g ON g.directory_id = r.directory_id AND g.id = r.group_id
      WHERE r.space_id = ? AND r.organization_id = ? ORDER BY g.name_key, g.id`,
    members: 'SELECT user_id AS userId FROM scim_group_members WHERE directory_id = ? AND group_id = ? ORDER BY user_id',
    spaceCount: 'SELECT count(*) AS count FROM space_group_grants WHERE space_id = ?',
    insert: 'INSERT INTO space_group_grants (organization_id, space_id, directory_id, group_id, role) VALUES (?, ?, ?, ?, ?)',
    update: 'UPDATE space_group_grants SET role = ? WHERE space_id = ? AND organization_id = ? AND group_id = ?',
    remove: 'DELETE FROM space_group_grants WHERE space_id = ? AND organization_id = ? AND group_id = ?',
    linked: 'SELECT space_id AS spaceId FROM space_group_grants WHERE directory_id = ? AND group_id = ? ORDER BY space_id',
    boards: `SELECT p.board_id AS boardId FROM organization_boards p JOIN boards b ON b.id = p.board_id
      WHERE p.space_id IN (SELECT value FROM json_each(?)) AND b.archived = 0 ORDER BY p.board_id`,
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
    effectiveRole(spaceId, userId) {
      let role = null;
      for (const candidate of statement.role.all(spaceId, userId, spaceId, userId)) role = stronger(role, candidate.role);
      return role;
    },
    roster(spaceId) {
      const roles = new Map();
      for (const { userId, role } of statement.roster.all(spaceId, spaceId)) {
        roles.set(userId, stronger(roles.get(userId) ?? null, role));
      }
      return Array.from(roles, ([userId, role]) => ({ userId, role }));
    },
    list(spaceId, organizationId, activeDirectory, canAdd) {
      if (!statement.space.get(spaceId, organizationId)) return { canAdd: false, groups: [], grants: [] };
      const directory = writableDirectory(organizationId, activeDirectory, canAdd);
      return { canAdd: directory !== null, groups: directory ? statement.groups.all(directory, spaceId) : [],
        grants: statement.grants.all(spaceId, organizationId).map(({ directory_id, ...grant }) => ({
          ...grant, ...(directory !== directory_id && { readOnly: true }),
        })) };
    },
    change(spaceId, organizationId, groupId, role, expectedRole, activeDirectory, canAdd) {
      if ([role, expectedRole].some(value => value !== null && !availableRoles.has(value))) throw invalid('Rôle de groupe invalide.');
      if (!statement.space.get(spaceId, organizationId)) throw missing();
      const old = statement.current.get(spaceId, organizationId, groupId);
      const previousRole = old?.role ?? null;
      if (previousRole === role) return { previousRole, userIds: [], changed: false };
      if (previousRole !== expectedRole) throw changedGrant();

      if (role === null) {
        const userIds = statement.members.all(old.directory_id, groupId).map(({ userId }) => userId);
        statement.remove.run(spaceId, organizationId, groupId);
        return { previousRole, userIds, changed: true };
      }

      const directory = writableDirectory(organizationId, activeDirectory, canAdd);
      if (directory === null || (old && old.directory_id !== directory)) throw unavailable();
      if (!statement.group.get(directory, groupId)) throw missing();
      if (old) {
        statement.update.run(role, spaceId, organizationId, groupId);
      } else {
        if (statement.spaceCount.get(spaceId).count >= spaceGrantLimit) throw limit();
        statement.insert.run(organizationId, spaceId, directory, groupId, role);
      }
      const userIds = statement.members.all(directory, groupId).map(({ userId }) => userId);
      return { previousRole, userIds, changed: true };
    },
    linkedSpaces(directoryId, groupId) {
      return statement.linked.all(directoryId, groupId).map(({ spaceId }) => spaceId);
    },
    boardsForSpaces(spaceIds) {
      return statement.boards.all(JSON.stringify(spaceIds)).map(({ boardId }) => boardId);
    },
  };
}
