// Contrat facultatif de l’administration avancée : absent par défaut, installé seulement par
// server/postgres/manage.mjs migrate --contract workspace-administration. Aucune table existante n’est modifiée.
// Une image qui l’ignore garde ses tables : chaque donnée échoue du bon côté (docs/operations/administration-avancee.md).
export const workspaceAdministrationContract = 'sqlite-workspace-administration-v1';

const objects = [
  // Point 5. Un propriétaire unique reste dans organization_members ; cette table nomme les autres administrateurs.
  ['table', 'organization_admins', `(
    organization_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    granted_by TEXT NOT NULL REFERENCES users(id),
    granted_at INTEGER NOT NULL CHECK (granted_at >= 0),
    PRIMARY KEY (organization_id, user_id),
    FOREIGN KEY (organization_id, user_id) REFERENCES organization_members(organization_id, user_id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID`],
  // Proposition de céder l’espace : elle n’a d’effet qu’acceptée par la personne choisie.
  ['table', 'organization_ownership_offers', `(
    organization_id TEXT PRIMARY KEY NOT NULL,
    from_user_id TEXT NOT NULL REFERENCES users(id),
    to_user_id TEXT NOT NULL CHECK (to_user_id <> from_user_id),
    offered_at INTEGER NOT NULL CHECK (offered_at >= 0),
    expires_at INTEGER NOT NULL CHECK (expires_at > offered_at),
    FOREIGN KEY (organization_id, to_user_id) REFERENCES organization_members(organization_id, user_id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID`],
  // Point 6. Les accès sont retirés des tables existantes et gardés dans « access » pour être rendus.
  ['table', 'organization_member_suspensions', `(
    organization_id TEXT NOT NULL REFERENCES organizations(id),
    user_id TEXT NOT NULL REFERENCES users(id),
    suspended_by TEXT NOT NULL REFERENCES users(id),
    suspended_at INTEGER NOT NULL CHECK (suspended_at >= 0),
    access TEXT NOT NULL CHECK (json_valid(access) AND json_type(access) = 'object'),
    PRIMARY KEY (organization_id, user_id)
  ) STRICT, WITHOUT ROWID`],
  ['table', 'organization_reactivation_requests', `(
    organization_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    requested_at INTEGER NOT NULL CHECK (requested_at >= 0),
    declined_at INTEGER CHECK (declined_at >= requested_at),
    PRIMARY KEY (organization_id, user_id),
    FOREIGN KEY (organization_id, user_id) REFERENCES organization_member_suspensions(organization_id, user_id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID`],
  // Les deux verrous vivent dans la base : ils protègent aussi quand une image plus ancienne la sert.
  ['trigger', 'organization_suspension_bars_membership', `
    BEFORE INSERT ON organization_members
    WHEN EXISTS (SELECT 1 FROM organization_member_suspensions s
      WHERE s.organization_id = NEW.organization_id AND s.user_id = NEW.user_id)
    BEGIN
      SELECT RAISE(ABORT, 'monapp_member_suspended');
    END`],
  ['trigger', 'organization_suspension_bars_boards', `
    BEFORE INSERT ON board_members
    WHEN EXISTS (SELECT 1 FROM organization_boards l
      JOIN organization_member_suspensions s ON s.organization_id = l.organization_id AND s.user_id = NEW.user_id
      WHERE l.board_id = NEW.board_id)
    BEGIN
      SELECT RAISE(ABORT, 'monapp_member_suspended');
    END`],
  // Point 7.
  ['table', 'organization_guests', `(
    organization_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    invited_by TEXT REFERENCES users(id),
    joined_at INTEGER NOT NULL CHECK (joined_at >= 0),
    PRIMARY KEY (organization_id, user_id),
    FOREIGN KEY (organization_id, user_id) REFERENCES organization_members(organization_id, user_id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID`],
  // Une invitation d’invité n’a pas de ligne dans organization_invites : une image plus ancienne la croirait ordinaire et ferait entrer un membre.
  ['table', 'organization_guest_invites', `(
    token_hash TEXT PRIMARY KEY NOT NULL,
    organization_id TEXT NOT NULL REFERENCES organizations(id),
    invited_by TEXT NOT NULL REFERENCES users(id),
    expires_at INTEGER NOT NULL CHECK (expires_at >= 0)
  ) STRICT, WITHOUT ROWID`],
  // Un invité n’administre pas : l’exclusion tient dans les deux sens, quel que soit le code qui écrit.
  ['trigger', 'organization_guest_never_administers', `
    BEFORE INSERT ON organization_admins
    WHEN EXISTS (SELECT 1 FROM organization_guests g WHERE g.organization_id = NEW.organization_id AND g.user_id = NEW.user_id)
    BEGIN
      SELECT RAISE(ABORT, 'monapp_guest_administrator');
    END`],
  ['trigger', 'organization_administrator_never_guest', `
    BEFORE INSERT ON organization_guests
    WHEN EXISTS (SELECT 1 FROM organization_admins a WHERE a.organization_id = NEW.organization_id AND a.user_id = NEW.user_id)
      OR EXISTS (SELECT 1 FROM organization_members m WHERE m.organization_id = NEW.organization_id AND m.user_id = NEW.user_id AND m.role <> 'member')
    BEGIN
      SELECT RAISE(ABORT, 'monapp_guest_administrator');
    END`],
  // Point 9.
  ['table', 'organization_file_policies', `(
    organization_id TEXT PRIMARY KEY NOT NULL REFERENCES organizations(id),
    revision INTEGER NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
    mode TEXT NOT NULL CHECK (mode IN ('all', 'none', 'except', 'only')),
    kinds TEXT NOT NULL CHECK (json_valid(kinds) AND json_type(kinds) = 'array' AND json_array_length(kinds) <= 16),
    changed_by TEXT NOT NULL REFERENCES users(id),
    changed_at INTEGER NOT NULL CHECK (changed_at >= 0)
  ) STRICT, WITHOUT ROWID`],
  // Point 10, sur le modèle de account_color_palettes.
  ['table', 'organization_color_palettes', `(
    organization_id TEXT PRIMARY KEY NOT NULL REFERENCES organizations(id),
    revision INTEGER NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
    colors TEXT NOT NULL CHECK (json_valid(colors) AND json_type(colors) = 'array' AND json_array_length(colors) <= 24)
  ) STRICT, WITHOUT ROWID`],
].map(([type, name, body]) => ({ type, name, sql: `CREATE ${type.toUpperCase()} ${name} ${body}` }));

export const workspaceAdministrationObjects = objects.map(({ name }) => name);
export const workspaceAdministrationSchema = objects.map(({ sql }) => `${sql};\n`).join('');
/** Chaque objet créé avance schema_version d’une unité. */
export const workspaceAdministrationSchemaIncrement = objects.length;

/** « absent », le contrat exact, ou « invalid » dès qu’un seul de ses noms manque ou diffère. */
export function inspectWorkspaceAdministrationObjects(db) {
  const query = db.prepare('SELECT name, type, sql FROM main.sqlite_schema WHERE lower(name) = ?');
  const found = objects.map(({ name }) => query.get(name));
  if (found.every(row => !row)) return 'absent';
  return found.every((row, index) => row?.name === objects[index].name && row.type === objects[index].type && row.sql === objects[index].sql)
    ? workspaceAdministrationContract : 'invalid';
}
