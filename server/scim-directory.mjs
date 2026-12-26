import { randomBytes, randomUUID } from 'node:crypto';
import { createAuditReserves } from './audit-reserves.mjs';
import { ScimError } from './scim-protocol.mjs';

export const scimDirectorySchema = `
  CREATE TABLE IF NOT EXISTS scim_directories (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL REFERENCES organizations(id),
    oidc_issuer TEXT
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS scim_directory_users (
    user_id TEXT PRIMARY KEY REFERENCES users(id),
    directory_id TEXT NOT NULL REFERENCES scim_directories(id),
    external_id TEXT,
    active INTEGER NOT NULL CHECK (active IN (0, 1)),
    created_at TEXT NOT NULL,
    last_modified TEXT NOT NULL,
    UNIQUE (directory_id, external_id),
    UNIQUE (directory_id, user_id)
  ) STRICT, WITHOUT ROWID;
  CREATE TRIGGER IF NOT EXISTS scim_active_user_session
    BEFORE INSERT ON sessions
    WHEN EXISTS (SELECT 1 FROM scim_directory_users WHERE user_id = NEW.user_id AND active = 0)
    BEGIN
      SELECT RAISE(ABORT, 'SCIM account is suspended');
    END;
  CREATE TABLE IF NOT EXISTS scim_directory_audit (
    ordinal INTEGER PRIMARY KEY AUTOINCREMENT,
    directory_id TEXT NOT NULL,
    subject_user_id TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('scim.user.created', 'scim.user.suspended', 'scim.user.reactivated', 'scim.user.name_changed')),
    created_at TEXT NOT NULL,
    FOREIGN KEY (directory_id, subject_user_id) REFERENCES scim_directory_users(directory_id, user_id)
  ) STRICT;
  CREATE INDEX IF NOT EXISTS scim_directory_audit_by_directory ON scim_directory_audit(directory_id, ordinal DESC);
`;


const missingUser = () => new ScimError(404, undefined, 'Utilisateur d’annuaire introuvable.');
const missingOrganization = () => new ScimError(404, undefined, 'Organisation d’annuaire introuvable.');
const duplicateIdentity = () => new ScimError(409, 'uniqueness', 'Un identifiant de cet utilisateur est déjà utilisé.');
const subject = /^[\x20-\x7e]{1,255}$/;

const summary = ({ user_id, email, name, external_id, active, created_at, last_modified }) => ({
  id: user_id, userName: email, displayName: name, externalId: external_id,
  active: Boolean(active), createdAt: created_at, lastModified: last_modified,
});

const eraseDraftScopes = 'DELETE FROM board_draft_scopes WHERE user_id = ?';
const issueDraftScopes = `INSERT INTO board_draft_scopes (board_id, user_id, draft_scope)
      SELECT m.board_id, m.user_id, lower(hex(randomblob(16))) FROM board_members m JOIN boards b ON b.id = m.board_id
      WHERE m.user_id = ? AND m.role IN ('owner', 'editor') AND b.archived = 0`;
/** Droit d’écrire neuf pour un compte réactivé. Un redémarrage a pu en recréer pendant la suspension : ils s’effacent d’abord. */
export function reissueDraftScopes(db, userId) {
  db.prepare(eraseDraftScopes).run(userId);
  db.prepare(issueDraftScopes).run(userId);
}

export function createScimDirectory(db, { transaction, enrollOrganizationMember, revokeOwnedVisitorLinks, eraseBoardLocalDataKeys }) {
  const scoped = `FROM scim_directory_users s JOIN scim_directories d ON d.id = s.directory_id
    JOIN users u ON u.id = s.user_id
    WHERE d.id = $directoryId AND d.organization_id = $organizationId AND d.oidc_issuer IS $issuer`;
  const projection = 's.user_id, u.email, u.name, s.external_id, s.active, s.created_at, s.last_modified';
  const statement = Object.fromEntries(Object.entries({
    organization: 'SELECT 1 FROM organizations WHERE id = ?',
    directory: `SELECT 1 FROM scim_directories WHERE id = $directoryId AND organization_id = $organizationId AND oidc_issuer IS $issuer`,
    addDirectory: 'INSERT INTO scim_directories (id, organization_id, oidc_issuer) VALUES (?, ?, ?) ON CONFLICT (id) DO NOTHING',
    read: `SELECT ${projection} ${scoped} AND s.user_id = $id`,
    total: 'SELECT count(*) AS totalResults FROM scim_directory_users WHERE directory_id = ?',
    // Pages follow the directory index: a sort on the address would read every account for each page.
    page: `SELECT ${projection} FROM (
        SELECT user_id FROM scim_directory_users WHERE directory_id = ? ORDER BY user_id LIMIT ? OFFSET ?
      ) page JOIN scim_directory_users s ON s.user_id = page.user_id JOIN users u ON u.id = s.user_id ORDER BY s.user_id`,
    userName: `SELECT ${projection} FROM users u JOIN scim_directory_users s ON s.user_id = u.id WHERE s.directory_id = ? AND u.email = ?`,
    externalId: `SELECT ${projection} FROM scim_directory_users s JOIN users u ON u.id = s.user_id WHERE s.directory_id = ? AND s.external_id = ?`,
    managed: 'SELECT active FROM scim_directory_users WHERE user_id = ?',
    addUser: 'INSERT INTO users (id, name, email, password_hash) VALUES (?, ?, ?, ?) ON CONFLICT (email) DO NOTHING',
    addManaged: `INSERT INTO scim_directory_users (user_id, directory_id, external_id, active, created_at, last_modified)
      VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (directory_id, external_id) DO NOTHING`,
    addIdentity: `INSERT INTO oidc_identities (issuer, subject, user_id, linked_at) VALUES (?, ?, ?, ?)
      ON CONFLICT (issuer, subject) DO NOTHING`,
    // Un compte né avant l’import se reconnaît à l’identité qu’un jeton vérifié lui a liée, jamais à son adresse.
    attachable: `SELECT u.id, u.name, u.email, i.subject, u.password_hash NOT LIKE '!%' AS localPassword,
        EXISTS (SELECT 1 FROM organization_members m WHERE m.user_id = u.id AND m.role = 'owner') AS ownsOrganization
      FROM oidc_identities i JOIN users u ON u.id = i.user_id
      WHERE i.issuer = ? AND NOT EXISTS (SELECT 1 FROM scim_directory_users s WHERE s.user_id = u.id) ORDER BY u.name COLLATE NOCASE, u.id`,
    rename: 'UPDATE users SET name = ? WHERE id = ?',
    update: 'UPDATE scim_directory_users SET active = ?, last_modified = ? WHERE user_id = ?',
    endSessions: 'DELETE FROM sessions WHERE user_id = ? RETURNING token_hash',
    eraseDraftKey: 'DELETE FROM user_draft_keys WHERE user_id = ?',
    eraseDraftScopes,
    issueDraftScopes,
    audit: 'INSERT INTO scim_directory_audit (directory_id, subject_user_id, type, created_at) VALUES (?, ?, ?, ?)',

  }).map(([name, sql]) => [name, db.prepare(sql)]));

  // Importer ou renommer des milliers de comptes ne chasse aucune suspension.
  const auditReserves = createAuditReserves(db, { table: 'scim_directory_audit', scope: 'directory_id', reserves: [['scim.user.suspended', 'scim.user.reactivated']] });
  const scope = ({ id, organizationId, oidcIssuer }) => ({ directoryId: id, organizationId, issuer: oidcIssuer });

  function user(directory, id) {
    const row = statement.read.get({ ...scope(directory), id });
    if (!row) throw missingUser();
    return summary(row);
  }

  function record(directoryId, userId, type, time) {
    statement.audit.run(directoryId, userId, type, time);
    auditReserves.trim(directoryId, type);
  }

  function ensure(directory) {
    if (!statement.organization.get(directory.organizationId)) throw missingOrganization();
    statement.addDirectory.run(directory.id, directory.organizationId, directory.oidcIssuer);
    if (!statement.directory.get(scope(directory))) throw duplicateIdentity();
  }

  const attachable = directory => statement.attachable.all(directory.oidcIssuer).filter(row => subject.test(row.subject));

  return {
    ensure,
    read: user,
    attachable(directory) {
      return attachable(directory).map(({ localPassword, ownsOrganization, id, name, email }) => ({
        id, name, email, localPassword: Boolean(localPassword), ownsOrganization: Boolean(ownsOrganization) }));
    },
    /**
     * Rattachement décidé par l’exploitant : l’annuaire retrouve ces comptes par leur `externalId` et peut les suspendre. Aucun droit n’est donné.
     * Sans liste, restent dehors ceux qui gardent un mot de passe local, dont le compte de secours, et les propriétaires d’un espace :
     * suspendus, ils le laisseraient sans propriétaire et, si le SSO y est obligatoire, fermé à la prochaine relance.
     */
    attach(directory, accountIds) {
      if (!directory.oidcIssuer) throw new Error('Directory attachment requires a bound OIDC issuer');
      return transaction(() => {
        ensure(directory);
        const rows = attachable(directory);
        // Un compte géré est toujours membre : un invité se convertit d’abord, par une décision de l’espace.
        const guests = new Set(db.prepare("SELECT 1 FROM main.sqlite_schema WHERE type = 'table' AND name = 'organization_guests'").get()
          ? db.prepare('SELECT user_id FROM organization_guests WHERE organization_id = ?').all(directory.organizationId).map(row => row.user_id) : []);
        if (accountIds?.some(id => guests.has(id))) throw new Error('Un compte désigné est invité dans l’espace. Convertissez-le d’abord en membre. Rien n’a été rattaché.');
        const chosen = accountIds ? rows.filter(({ id }) => accountIds.includes(id)) : rows.filter(row => !row.localPassword && !row.ownsOrganization && !guests.has(row.id));
        if (accountIds && chosen.length !== new Set(accountIds).size) {
          throw new Error('Un compte désigné n’a pas d’identité SSO chez cet émetteur, ou il est déjà géré. Rien n’a été rattaché.');
        }
        const time = new Date().toISOString();
        for (const { id, subject } of chosen) {
          if (!statement.addManaged.run(id, directory.id, subject, 1, time, time).changes) throw duplicateIdentity();
          record(directory.id, id, 'scim.user.created', time);
        }
        return { attached: chosen.map(({ id }) => id), kept: rows.length - chosen.length };
      });
    },
    /** Un compte rouvert par l’administration générale : ses brouillons repartent d’une portée neuve. */
    list(directory, { startIndex, count, filter }) {
      return transaction(() => {
        if (!statement.directory.get(scope(directory))) return { totalResults: 0, rows: [] };
        if (filter) {
          // Both attributes are unique in the directory.
          const found = statement[filter.attribute].all(directory.id, filter.value);
          return { totalResults: found.length, rows: found.slice(startIndex - 1, startIndex - 1 + count).map(summary) };
        }
        const { totalResults } = statement.total.get(directory.id);
        return { totalResults, rows: count === 0 ? [] : statement.page.all(directory.id, count, startIndex - 1).map(summary) };
      }, 'DEFERRED');
    },
    create(directory, { userName, displayName, externalId, active }) {
      if (directory.oidcIssuer !== null && (typeof externalId !== 'string' || !subject.test(externalId))) {
        throw new ScimError(400, 'invalidValue', 'Un identifiant externe OIDC valide est requis.');
      }
      return transaction(() => {
        ensure(directory);
        const id = randomUUID();
        const time = new Date().toISOString();
        const passwordHash = `${randomBytes(16).toString('hex')}:${randomBytes(64).toString('hex')}`;
        if (!statement.addUser.run(id, displayName, userName, passwordHash).changes
          || !statement.addManaged.run(id, directory.id, externalId, Number(active), time, time).changes
          || (directory.oidcIssuer !== null && !statement.addIdentity.run(directory.oidcIssuer, externalId, id, time).changes)) {
          throw duplicateIdentity();
        }
        // A full space, or a directory set not to fill it, leaves an account without any space: fewer rights, never more.
        if (directory.enrollMembers !== false) enrollOrganizationMember(directory.organizationId, id);
        record(directory.id, id, 'scim.user.created', time);
        return user(directory, id);
      });
    },
    patch(directory, id, changes) {
      return transaction(() => {
        const row = user(directory, id);
        const { displayName = row.displayName, active = row.active } = changes;
        const renamed = displayName !== row.displayName;
        const statusChanged = active !== row.active;
        if (!renamed && !statusChanged) return { row, endedSessionHashes: [] };
        let endedSessionHashes = [];
        const lastModified = new Date(Math.max(Date.now(), Date.parse(row.lastModified) + 1)).toISOString();
        statement.update.run(Number(active), lastModified, id);
        if (renamed) {
          statement.rename.run(displayName, id);
          record(directory.id, id, 'scim.user.name_changed', lastModified);
        }
        if (statusChanged) {
          statement.eraseDraftScopes.run(id);
          if (active) {
            statement.issueDraftScopes.run(id);
          } else {
            endedSessionHashes = statement.endSessions.all(id).map(({ token_hash }) => token_hash);
            statement.eraseDraftKey.run(id);
            eraseBoardLocalDataKeys?.(id);
            revokeOwnedVisitorLinks(id);
          }
          record(directory.id, id, active ? 'scim.user.reactivated' : 'scim.user.suspended', lastModified);
        }
        return { row: { ...row, displayName, active, lastModified }, endedSessionHashes };
      });
    },
    managed(userId) {
      const row = statement.managed.get(userId);
      return row ? { active: Boolean(row.active) } : undefined;
    },
  };
}
