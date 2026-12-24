// Contrat facultatif des réglages de visiteurs d’un espace : absent par défaut, installé seulement par
// server/postgres/manage.mjs migrate --contract visitor-options, après l’administration avancée. Aucune table existante n’est modifiée.
// Une image qui l’ignore ferme les liens émis avec ces réglages : leur empreinte en porte la révision.
export const visitorOptionsContract = 'sqlite-organization-visitor-options-v1';
const table = 'organization_visitor_options';

export const visitorOptionsSchema = `CREATE TABLE ${table} (
    organization_id TEXT PRIMARY KEY NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
    sso_version INTEGER CHECK (sso_version BETWEEN 1 AND 9007199254740991),
    max_hours INTEGER NOT NULL CHECK (max_hours BETWEEN 1 AND 8760),
    changed_by TEXT NOT NULL REFERENCES users(id),
    changed_at INTEGER NOT NULL CHECK (changed_at >= 0)
  ) STRICT, WITHOUT ROWID`;
export const visitorOptionsSchemaIncrement = 1;

/** « absent », le contrat exact, ou « invalid » si l’objet de ce nom diffère. */
export function inspectVisitorOptionsObjects(db) {
  const row = db.prepare('SELECT name, type, sql FROM main.sqlite_schema WHERE lower(name) = ?').get(table);
  if (!row) return 'absent';
  return row.name === table && row.type === 'table' && row.sql === visitorOptionsSchema ? visitorOptionsContract : 'invalid';
}
