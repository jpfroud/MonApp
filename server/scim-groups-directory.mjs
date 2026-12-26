import { randomUUID } from 'node:crypto';
import { createAuditReserves } from './audit-reserves.mjs';
import { scimGroupMemberLimit as memberLimit } from './scim-groups-protocol.mjs';
import { ScimError } from './scim-protocol.mjs';

export const scimGroupsSchema = `
  CREATE TABLE IF NOT EXISTS scim_groups (
    directory_id TEXT NOT NULL REFERENCES scim_directories(id) ON DELETE CASCADE,
    id TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    name_key TEXT NOT NULL,
    external_id TEXT,
    created_at TEXT NOT NULL,
    last_modified TEXT NOT NULL,
    PRIMARY KEY (directory_id, id),
    UNIQUE (directory_id, name_key),
    UNIQUE (directory_id, external_id)
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS scim_group_members (
    directory_id TEXT NOT NULL,
    group_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    PRIMARY KEY (directory_id, group_id, user_id),
    FOREIGN KEY (directory_id, group_id) REFERENCES scim_groups(directory_id, id) ON DELETE CASCADE,
    FOREIGN KEY (directory_id, user_id) REFERENCES scim_directory_users(directory_id, user_id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS scim_group_members_by_user ON scim_group_members(directory_id, user_id, group_id);
  CREATE INDEX IF NOT EXISTS scim_directories_by_organization ON scim_directories(organization_id, id);
  CREATE TABLE IF NOT EXISTS scim_group_audit (
    ordinal INTEGER PRIMARY KEY AUTOINCREMENT,
    directory_id TEXT NOT NULL REFERENCES scim_directories(id) ON DELETE CASCADE,
    group_id TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('scim.group.created', 'scim.group.updated', 'scim.group.deleted')),
    created_at TEXT NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS scim_group_audit_by_directory ON scim_group_audit(directory_id, ordinal DESC);
`;

const groupLimit = 2000;
const catalogPageLimit = 100;

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/iu;
const invalidValue = message => new ScimError(400, 'invalidValue', message);
const missing = () => new ScimError(404, undefined, 'Groupe d’annuaire introuvable.');
const invalidMember = () => invalidValue('Un membre du groupe ne correspond pas à un utilisateur de cet annuaire.');
const duplicate = () => new ScimError(409, 'uniqueness', 'Ce nom ou identifiant externe de groupe est déjà utilisé dans l’annuaire.');
const groupLimitExceeded = () => new ScimError(409, undefined, `L’annuaire a atteint la limite de ${groupLimit} groupes.`);
const memberLimitExceeded = () => invalidValue(`Un groupe peut contenir au plus ${memberLimit} membres.`);

function groupName(value) {
  if (typeof value !== 'string' || !value.isWellFormed() || /[\p{Cc}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u.test(value)) {
    throw invalidValue('Le nom du groupe est invalide.');
  }
  const name = value.trim().normalize('NFC');
  if (!name || name.length > 100) throw invalidValue('Le nom du groupe doit contenir entre 1 et 100 caractères.');
  return name;
}

const nameKey = value => value.toLowerCase().normalize('NFC');

function groupExternalId(value) {
  if (value === null) return null;
  if (typeof value !== 'string' || !/^[\x21-\x7e]{1,255}$/u.test(value)) throw invalidValue('L’identifiant externe du groupe est invalide.');
  return value;
}

function memberIds(value) {
  if (!Array.isArray(value)) throw invalidMember();
  const members = new Set();
  for (const id of value) {
    if (typeof id !== 'string' || !uuid.test(id)) throw invalidMember();
    members.add(id.toLowerCase());
    if (members.size > memberLimit) throw memberLimitExceeded();
  }
  return members;
}

export function createScimGroups(db, {
  transaction, ensureDirectory, now = Date.now, linkedTargets = () => ({ boardIds: [], spaceIds: [] }), updateMemberships,
}) {
  const columns = 'id, display_name, external_id, created_at, last_modified';
  const filter = `AND ($attribute IS NULL OR ($attribute = 'displayName' AND name_key = $value)
    OR ($attribute = 'externalId' AND external_id = $value))`;
  const statement = Object.fromEntries(Object.entries({
    directory: 'SELECT organization_id, oidc_issuer FROM scim_directories WHERE id = ?',
    group: `SELECT ${columns} FROM scim_groups WHERE directory_id = ? AND id = ?`,
    groupCount: 'SELECT count(*) AS count FROM scim_groups WHERE directory_id = ?',
    total: `SELECT count(*) AS totalResults FROM scim_groups WHERE directory_id = $directory ${filter}`,
    page: `SELECT ${columns} FROM scim_groups WHERE directory_id = $directory ${filter} ORDER BY name_key, id LIMIT $count OFFSET $offset`,
    catalogCursor: `SELECT g.id, g.name_key FROM scim_directories d JOIN scim_groups g ON g.directory_id = d.id
      WHERE d.organization_id = ? AND g.id = ?`,
    catalog: `SELECT g.id, g.display_name AS displayName, g.last_modified AS lastModified,
      (SELECT count(*) FROM scim_group_members m WHERE m.directory_id = g.directory_id AND m.group_id = g.id) AS memberCount
      FROM scim_directories d JOIN scim_groups g ON g.directory_id = d.id
      WHERE d.organization_id = ? AND (? IS NULL OR (g.name_key, g.id) > (?, ?))
      ORDER BY g.name_key, g.id LIMIT ?`,
    conflict: `SELECT 1 FROM scim_groups WHERE directory_id = ? AND (name_key = ? OR external_id = ?)
      AND (? IS NULL OR id <> ?) LIMIT 1`,
    insert: `INSERT INTO scim_groups (directory_id, id, display_name, name_key, external_id, created_at, last_modified)
      VALUES (?, ?, ?, ?, ?, ?, ?)`,
    update: `UPDATE scim_groups SET display_name = ?, name_key = ?, external_id = ?, last_modified = ? WHERE directory_id = ? AND id = ?`,
    remove: 'DELETE FROM scim_groups WHERE directory_id = ? AND id = ?',
    managed: 'SELECT 1 FROM scim_directory_users WHERE directory_id = ? AND user_id = ?',
    members: 'SELECT user_id FROM scim_group_members WHERE directory_id = ? AND group_id = ? ORDER BY user_id',
    addMember: 'INSERT INTO scim_group_members (directory_id, group_id, user_id) VALUES (?, ?, ?)',
    removeMember: 'DELETE FROM scim_group_members WHERE directory_id = ? AND group_id = ? AND user_id = ?',
    audit: 'INSERT INTO scim_group_audit (directory_id, group_id, type, created_at) VALUES (?, ?, ?, ?)',

  }).map(([name, sql]) => [name, db.prepare(sql)]));

  // Une synchronisation répétée modifie les groupes sans fin : elle ne chasse ni leur création ni leur suppression.
  const auditReserves = createAuditReserves(db, { table: 'scim_group_audit', scope: 'directory_id', reserves: [['scim.group.created', 'scim.group.deleted']] });

  function hasScope(scope) {
    const row = statement.directory.get(scope.id);
    if (!row) return false;
    if (row.organization_id !== scope.organizationId || row.oidc_issuer !== scope.oidcIssuer) throw missing();
    return true;
  }

  function summary(directory, row, includeMembers = true) {
    return { id: row.id, displayName: row.display_name, externalId: row.external_id,
      createdAt: row.created_at, lastModified: row.last_modified,
      members: includeMembers ? statement.members.all(directory, row.id).map(({ user_id }) => user_id) : [] };
  }

  function current(scope, id, includeMembers = true) {
    const row = hasScope(scope) && statement.group.get(scope.id, id);
    if (!row) throw missing();
    return summary(scope.id, row, includeMembers);
  }

  function record(directory, id, type, time) {
    statement.audit.run(directory, id, type, time);
    auditReserves.trim(directory, type);
  }

  function requireMembers(directory, ids) {
    for (const userId of ids) if (!statement.managed.get(directory, userId)) throw invalidMember();
  }

  function requireUnique(directory, displayName, externalId, id = null) {
    if (statement.conflict.get(directory, nameKey(displayName), externalId, id, id)) throw duplicate();
  }

  return {
    catalog(organizationId, cursor) {
      const position = cursor && statement.catalogCursor.get(organizationId, cursor);
      if (cursor && !position) return null;
      const nameKey = position?.name_key ?? null;
      const groups = statement.catalog.all(organizationId, nameKey, nameKey, position?.id ?? null, catalogPageLimit + 1);
      if (groups.length <= catalogPageLimit) return { groups };
      groups.pop();
      return { groups, nextCursor: groups.at(-1).id };
    },
    list(scope, { startIndex, count, filter: by, includeMembers = true }) {
      return transaction(() => {
        if (!hasScope(scope)) return { rows: [], totalResults: 0 };
        const params = { directory: scope.id, attribute: by?.attribute ?? null,
          value: by?.attribute === 'displayName' ? nameKey(groupName(by.value)) : by?.value ?? null };
        const { totalResults } = statement.total.get(params);
        const rows = count === 0 ? [] : statement.page.all({ ...params, count, offset: startIndex - 1 }).map(row => summary(scope.id, row, includeMembers));
        return { rows, totalResults };
      }, 'DEFERRED');
    },
    create(scope, { displayName: inputName, externalId: inputExternalId = null, members: inputMembers = [] }) {
      const displayName = groupName(inputName);
      const externalId = groupExternalId(inputExternalId);
      const members = memberIds(inputMembers);
      return transaction(() => {
        if (!hasScope(scope)) {
          ensureDirectory(scope);
          if (!hasScope(scope)) throw missing();
        }
        requireUnique(scope.id, displayName, externalId);
        if (statement.groupCount.get(scope.id).count >= groupLimit) throw groupLimitExceeded();
        requireMembers(scope.id, members);
        const id = randomUUID();
        const createdAt = new Date(now()).toISOString();
        statement.insert.run(scope.id, id, displayName, nameKey(displayName), externalId, createdAt, createdAt);
        for (const userId of members) statement.addMember.run(scope.id, id, userId);
        record(scope.id, id, 'scim.group.created', createdAt);
        return { id, displayName, externalId, createdAt, lastModified: createdAt, members: [...members].sort() };
      });
    },
    read(scope, id, includeMembers = true) { return transaction(() => current(scope, id, includeMembers), 'DEFERRED'); },
    patch(scope, id, operations, publishAccess) {
      let access;
      const row = transaction(() => {
        access = undefined;
        const previous = current(scope, id);
        let { displayName, externalId } = previous;
        let members = new Set(previous.members);
        for (const operation of operations) {
          switch (operation.kind) {
            case 'set-name':
              displayName = groupName(operation.value);
              requireUnique(scope.id, displayName, externalId, id);
              break;
            case 'set-external-id':
              externalId = groupExternalId(operation.value);
              requireUnique(scope.id, displayName, externalId, id);
              break;
            case 'add-members': {
              const added = memberIds(operation.members);
              requireMembers(scope.id, added);
              for (const userId of added) members.add(userId);
              if (members.size > memberLimit) throw memberLimitExceeded();
              break;
            }
            case 'remove-members':
              for (const userId of memberIds(operation.members)) members.delete(userId);
              break;
            case 'replace-members':
              members = memberIds(operation.members);
              requireMembers(scope.id, members);
              break;
            default: throw invalidValue('La modification de groupe est invalide.');
          }
        }
        const before = new Set(previous.members);
        const removed = previous.members.filter(userId => !members.has(userId));
        const added = [...members].filter(userId => !before.has(userId));
        if (displayName === previous.displayName && externalId === previous.externalId && !removed.length && !added.length) return previous;
        const lastModified = new Date(Math.max(now(), Date.parse(previous.lastModified) + 1)).toISOString();
        statement.update.run(displayName, nameKey(displayName), externalId, lastModified, scope.id, id);
        for (const userId of removed) statement.removeMember.run(scope.id, id, userId);
        for (const userId of added) statement.addMember.run(scope.id, id, userId);
        if (removed.length || added.length) {
          const { boardIds, spaceIds } = linkedTargets(scope.id, id);
          if (boardIds.length || spaceIds.length) access = updateMemberships(boardIds, [...removed, ...added], spaceIds);
        }
        record(scope.id, id, 'scim.group.updated', lastModified);
        return { ...previous, displayName, externalId, lastModified, members: [...members].sort() };
      });
      if (access) publishAccess?.(access);
      return row;
    },
    remove(scope, id, publishAccess) {
      const access = transaction(() => {
        const group = current(scope, id);
        const { boardIds, spaceIds } = linkedTargets(scope.id, id);
        statement.remove.run(scope.id, id);
        const time = new Date(Math.max(now(), Date.parse(group.lastModified) + 1)).toISOString();
        record(scope.id, id, 'scim.group.deleted', time);
        if (boardIds.length || spaceIds.length) return updateMemberships(boardIds, group.members, spaceIds);
      });
      if (access) publishAccess?.(access);
    },
  };
}
