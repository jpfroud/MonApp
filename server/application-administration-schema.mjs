// Contrat facultatif de l’administration générale : absent par défaut, installé seulement par
// server/postgres/manage.mjs migrate --contract application-administration, après les espaces à rejoindre. Aucune table existante n’est modifiée.
// Les déclencheurs tiennent aussi sous une image qui ignore ce contrat.
export const applicationAdministrationContract = 'sqlite-application-administration-v1';

const retired = "CAST(round(unixepoch('subsec') * 1000) AS INTEGER)";
/** Ce qu’un compte suspendu ne laisse pas derrière lui : accès des programmes et tableaux intégrés à d’autres sites. */
const retireGrants = suspended => `
      DELETE FROM board_read_grants WHERE owner_id ${suspended};
      DELETE FROM board_note_grants WHERE owner_id ${suspended};
      UPDATE board_version_embeds SET digest = NULL, retired_at = ${retired}, reason = 'owner_suspended'
        WHERE owner_id ${suspended} AND retired_at IS NULL;
      UPDATE board_live_embeds SET digest = NULL, retired_at = ${retired}, reason = 'owner_suspended'
        WHERE owner_id ${suspended} AND retired_at IS NULL;`;
const objects = [
  ['table', 'application_administrators', `(
    user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    granted_at INTEGER NOT NULL CHECK (granted_at >= 0)
  ) STRICT, WITHOUT ROWID`],
  ['table', 'application_settings', `(
    id INTEGER PRIMARY KEY NOT NULL CHECK (id = 1),
    revision INTEGER NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
    visitor_mode TEXT NOT NULL CHECK (visitor_mode IN ('closed', 'read', 'contribute')),
    visitor_max_hours INTEGER NOT NULL CHECK (visitor_max_hours BETWEEN 1 AND 8760),
    visitors_under_sso INTEGER NOT NULL CHECK (visitors_under_sso IN (0, 1)),
    space_creation TEXT NOT NULL CHECK (space_creation IN ('everyone', 'administrators'))
  ) STRICT`],
  ['table', 'application_account_suspensions', `(
    user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    suspended_at INTEGER NOT NULL CHECK (suspended_at >= 0)
  ) STRICT, WITHOUT ROWID`],
  ['table', 'application_audit', `(
    ordinal INTEGER PRIMARY KEY AUTOINCREMENT,
    scope TEXT NOT NULL CHECK (scope = 'installation'),
    type TEXT NOT NULL,
    actor_id TEXT NOT NULL,
    subject_id TEXT,
    organization_id TEXT,
    details TEXT CHECK (details IS NULL OR json_valid(details)),
    created_at INTEGER NOT NULL
  ) STRICT`],
  ['trigger', 'application_suspended_account_session', `
    BEFORE INSERT ON sessions
    WHEN EXISTS (SELECT 1 FROM application_account_suspensions s WHERE s.user_id = NEW.user_id)
    BEGIN
      SELECT RAISE(ABORT, 'monapp_account_suspended');
    END`],
  ['trigger', 'application_suspended_account_grants', `
    AFTER INSERT ON application_account_suspensions
    BEGIN${retireGrants('= NEW.user_id')}
    END`],
  ['trigger', 'application_visitor_link_ceiling', `
    BEFORE INSERT ON board_visitor_links
    WHEN EXISTS (SELECT 1 FROM application_settings s
      WHERE s.visitor_mode = 'closed' OR NEW.expires_at - NEW.created_at > s.visitor_max_hours * 3600000)
    BEGIN
      SELECT RAISE(ABORT, 'monapp_visitor_ceiling');
    END`],
  ['trigger', 'application_visitor_link_extension', `
    BEFORE UPDATE OF expires_at ON board_visitor_links
    WHEN EXISTS (SELECT 1 FROM application_settings s WHERE NEW.expires_at - NEW.created_at > s.visitor_max_hours * 3600000)
    BEGIN
      SELECT RAISE(ABORT, 'monapp_visitor_ceiling');
    END`],
  ['trigger', 'application_visitor_contribution_ceiling', `
    BEFORE INSERT ON board_visitor_contribution_links
    WHEN EXISTS (SELECT 1 FROM application_settings s WHERE s.visitor_mode <> 'contribute')
    BEGIN
      SELECT RAISE(ABORT, 'monapp_visitor_ceiling');
    END`],
].map(([type, name, body]) => ({ type, name, sql: `CREATE ${type.toUpperCase()} ${name} ${body}` }));

export const applicationAdministrationSchema = objects.map(({ sql }) => `${sql};\n`).join('');
/** Chaque objet créé avance schema_version d’une unité. */
export const applicationAdministrationSchemaIncrement = objects.length;

/**
 * Remet en place les déclencheurs du contrat, manquants ou modifiés. Réservé à une commande lancée sur le serveur : un contrat abîmé
 * refuse le démarrage, et personne n’entre. Une table manquante ou modifiée se restaure depuis une sauvegarde.
 * Ce qu’une suspension faite sans déclencheur a laissé ouvert se ferme ici.
 */
export function repairApplicationAdministration(db) {
  if (inspectApplicationAdministrationObjects(db) === 'absent') return 0;
  const query = db.prepare('SELECT name, type, sql FROM main.sqlite_schema WHERE lower(name) = ?');
  const damaged = objects.filter(({ name, type, sql }) => { const row = query.get(name); return row?.name !== name || row.type !== type || row.sql !== sql; });
  if (damaged.some(({ type, name }) => type === 'table' || (query.get(name) && query.get(name).type !== 'trigger'))) {
    throw new Error('Une table de l’administration générale manque ou a été modifiée. Restaurer une sauvegarde saine. Rien n’a été changé.');
  }
  for (const { name, sql } of damaged) db.exec(`DROP TRIGGER IF EXISTS ${name};\n${sql}`);
  if (damaged.length) db.exec(retireGrants('IN (SELECT user_id FROM application_account_suspensions)'));
  return damaged.length;
}

/** « absent », le contrat exact, ou « invalid » dès qu’un seul de ses noms manque ou diffère. */
export function inspectApplicationAdministrationObjects(db) {
  const query = db.prepare('SELECT name, type, sql FROM main.sqlite_schema WHERE lower(name) = ?');
  const found = objects.map(({ name }) => query.get(name));
  if (found.every(row => !row)) return 'absent';
  return found.every((row, index) => row?.name === objects[index].name && row.type === objects[index].type && row.sql === objects[index].sql)
    ? applicationAdministrationContract : 'invalid';
}
