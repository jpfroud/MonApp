// Contrat facultatif des espaces à rejoindre et des avis choisis : absent par défaut, installé seulement par
// server/postgres/manage.mjs migrate --contract space-openings, après les réglages des visiteurs. Aucune table existante n’est modifiée.
// Une image qui l’ignore ne montre aucun espace, n’y fait entrer personne et envoie tous les avis de commentaires.
export const spaceOpeningsContract = 'sqlite-space-openings-v1';

const objects = [
  // Sans ligne : invisible, et personne n’y entre sans invitation. L’entrée libre suppose un espace visible.
  ['organization_openings', `(
    organization_id TEXT PRIMARY KEY NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
    listed INTEGER NOT NULL CHECK (listed IN (0, 1)),
    open_entry INTEGER NOT NULL CHECK (open_entry IN (0, 1) AND open_entry <= listed),
    changed_by TEXT NOT NULL REFERENCES users(id),
    changed_at INTEGER NOT NULL CHECK (changed_at >= 0)
  ) STRICT, WITHOUT ROWID`],
  // « barred » : une demande refusée ou un retrait. L’entrée libre ne vaut plus pour cette personne, elle doit demander.
  ['organization_join_requests', `(
    organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    pending INTEGER NOT NULL CHECK (pending IN (0, 1) AND (pending = 0 OR requested_at IS NOT NULL)),
    barred INTEGER NOT NULL CHECK (barred IN (0, 1)),
    requested_at INTEGER CHECK (requested_at >= 0),
    PRIMARY KEY (organization_id, user_id)
  ) STRICT, WITHOUT ROWID`],
  ['notification_refusals', `(
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('mention', 'thread-reply', 'board-comment', 'board-entered', 'invitation-used', 'facilitator')),
    PRIMARY KEY (user_id, kind)
  ) STRICT, WITHOUT ROWID`],
  // Les avis sans commentaire : la table d’origine en exige un. Une ligne part avec l’accès au tableau.
  ['account_notices', `(
    ordinal INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    comment_anchor INTEGER NOT NULL,
    recipient_id TEXT NOT NULL,
    board_id TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('board-entered', 'invitation-used', 'facilitator')),
    author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    read INTEGER NOT NULL DEFAULT 0 CHECK (read IN (0, 1)),
    UNIQUE (recipient_id, board_id, kind, author_id),
    FOREIGN KEY (board_id, recipient_id) REFERENCES board_members(board_id, user_id) ON DELETE CASCADE
  ) STRICT`],
];

export const spaceOpeningsObjects = objects.map(([name]) => name);
const definition = ([name, body]) => `CREATE TABLE ${name} ${body}`;
export const spaceOpeningsSchema = objects.map(entry => `${definition(entry)};`).join('\n');
export const spaceOpeningsSchemaIncrement = objects.length;

/** « absent », le contrat exact, ou « invalid » s’il est partiel ou modifié. */
export function inspectSpaceOpeningsObjects(db) {
  const rows = db.prepare(`SELECT name, type, sql FROM main.sqlite_schema WHERE lower(name) IN (${objects.map(() => '?').join(', ')})`).all(...spaceOpeningsObjects);
  if (!rows.length) return 'absent';
  const exact = objects.every(entry => rows.some(({ name, type, sql }) => name === entry[0] && type === 'table' && sql === definition(entry)));
  return exact && rows.length === objects.length ? spaceOpeningsContract : 'invalid';
}
