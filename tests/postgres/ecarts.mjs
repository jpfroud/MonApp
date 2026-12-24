/**
 * Essais du produit qui ne passent pas sur PostgreSQL, nommés et motivés (lot 44, tranche 2). Rien n’est ignoré : ils sont joués,
 * et report.mjs signale tout échec hors de cette liste comme tout essai de la liste qui passe.
 */
const reasons = [ // Motif, trace attendue dans l’erreur, essais.
  ['le fichier de la base est copié, ou lu octet par octet (journal WAL, empreinte, ancienne image) : propre à SQLite', /copie du fichier de la base|sqlite-wal|invalid_database|CANEVIF_SQLITE_ONLY/u, {
    'attachments-runtime': [
      'real HTTP attachments preserve ACL, versions and bytes through copy, archive and SQLite backup',
    ],
    'facilitator-lock-v3-migration': [
      'explicit V3 migration retains V2 claims, palettes and writes on two rolling connections and restores a V2 backup',
    ],
    'prepare-organization-sso': [
      'offline preparation requires one readable OIDC secret source and keeps the same policy fingerprint',
      'another space whose owner is unavailable does not prevent the preparation of this one',
      'the offline preparation copies committed WAL frames without creating shared memory at the source',
      'preparation checks the exact owner and monotonic policy version before emitting a file',
      'a changing snapshot or invalid foreign key cannot produce a candidate',
    ],
    'workshop-timer-pause': [
      'a frozen workshop timer survives restart and can resume only once',
    ],
    'workspace-administration-transition': [
      'backup and restore carry every table of the contract',
    ],
    'facilitator-lock-rollback': [
      'offline will not ignore a committed WAL; the legacy diagnostic still reads committed state',
      'a V13 history database cannot be prepared for an older facilitator lock contract',
      'a v2 schema requires a new stopped copy before v1 is admitted and keeps eligible note locks',
    ],
    'managed-release-preflight': [
      'the exact operator pin admits a valid SSO v1 register and reads only committed policy state',
    ],
  }],
  ['prepare-organization-sso.mjs commence par copier le fichier de la base ; ces deux essais ne montrent que le refus, pas sa cause', /Command failed: \S+ \S+prepare-organization-sso\.mjs|0 !== 1/u, {
    'prepare-organization-sso': [
      'operator CLI prepares one verified copy and leaves the input bytes and default boot guard intact',
      'preparation refuses source aliases, existing companions and rollback journals and publishes once under a race',
    ],
  }],
  ['fonction JavaScript déclarée dans la base par l’essai', /fonction JavaScript/u, {
    'activity-audience-ranking-store': [
      'expiry during fixed freezing rolls back every score and leaves no publication key',
      'expiry during bundled freezing rolls back every score and leaves no publication key',
    ],
  }],
  ['PRAGMA ignore_check_constraints, pour écrire une ligne refusée par le schéma', /ignore_check_constraints/u, {
    'comment-follows': [
      'legacy Inbox migration preserves existing read state, indices and high-water ordinals after an aborted upgrade',
    ],
    'organization-sso-policy-registry': [
      'views, incomplete schemas and damaged policy rows are never interpreted as absence',
    ],
  }],
  ['contrainte « ON CONFLICT ROLLBACK », que PostgreSQL n’a pas et que le produit n’emploie pas', /ON CONFLICT ROLLBACK/u, {
    'database-gate': [
      'a gate transaction commits its result, or leaves nothing and keeps the first error',
    ],
  }],
  ['INSERT OR REPLACE d’une ancienne version, sans équivalent exact ; le produit écrit ON CONFLICT', /REPLACE : écrire ON CONFLICT/u, {
    'presentation-outline-instructions': [
      'the frame guard survives restart and refuses a rollback writer holding only the paragraph permit',
    ],
  }],
  ['compte les appels en remplaçant les méthodes de node:sqlite : ses plafonds se tiennent sous SQLite', /Propre à SQLite : PRAGMA main/u, {
    'database-calls': [
      'each gesture of a member keeps its number of database calls, whatever the size of the batch',
      'a gesture on six hundred objects does not call the database once per object',
      'the gestures and the reading of a visitor keep their number of database calls',
      'thirty-two people writing at once cost one batch, not one reading each',
    ],
    'round-trips': [
      'a transaction reads its own writes, and a right withdrawn meanwhile is seen at once',
      'a refused write keeps its error, its place and its effect, even when it was sent late',
      'a savepoint undone gives back what was read before it',
      'the second call of a method asks for its reads together, with its own values only',
      'a plan learned on one database is never tried on another, nor after its schema changed',
      'a replay forgets what its cancelled step had read, also inside an announced method',
      'outside a transaction, a refused write makes the next read fresh',
      'a refused person does not make the database read a whole batch',
    ],
  }],
  ['limite du pont : PostgreSQL ne recopie pas une base qu’un autre processus emploie', /is being accessed by other users/u, {
    'workspace-administration-transition': [
      'two processes hand over on a database that carries the contract, activated while the first one serves',
    ],
  }],
  ['limite du pont, ancienne base migrée sur place : il pose la clé étrangère avant l’index unique de sa cible, ordre que PostgreSQL refuse', /no unique constraint matching given keys/u, {
    'versions': [
      'an existing board migrates and a named snapshot restores from a SQLite backup',
    ],
  }],
];
export const gaps = {};
for (const [reason, sign, files] of reasons) for (const [file, names] of Object.entries(files)) for (const name of names) (gaps[file] ??= {})[name] = { reason, sign };

/**
 * Gros lots à délai tenu. Un geste ne fait plus un aller-retour par objet (tests/product/database-calls.test.mjs en tient le plafond) ;
 * il en reste un, qui déplace 453 objets en trois appels et 0,6 s : PostgreSQL écrit chaque ligne avec ses déclencheurs, et l’essai en veut trois par seconde.
 * Sur une machine lente, aucune seconde ne s’épuise : les douze sont acceptés, sans refus à constater. Sous SQLite, l’essai exige toujours ce refus.
 */
export const delay = /timed out|Délai dépassé|neuf secondes|^\[null(?:,null){11}\]$/mu;
export const slow = {
  'one-person-load': [
    'moving a full planner in a loop waits once its second is spent, and nothing sent is lost',
  ],
};
