/**
 * Essais du produit qui ne passent pas sur PostgreSQL, nommés et motivés (lot 44, tranche 2). Rien n’est ignoré : ils sont joués,
 * et report.mjs signale tout échec hors de cette liste comme tout essai de la liste qui passe.
 */
const reasons = [ // Motif, trace attendue dans l’erreur, essais.
  ['PRAGMA ignore_check_constraints, pour écrire une ligne refusée par le schéma ; la politique abîmée s’éprouve dans service/organization-sso.test.mjs', /ignore_check_constraints/u, {
    'comment-follows': [
      'legacy Inbox migration preserves existing read state, indices and high-water ordinals after an aborted upgrade',
    ],
    'organization-sso-policy-registry': [
      'damaged policy rows are never interpreted as absence',
    ],
  }],
  ['contrainte « ON CONFLICT ROLLBACK », que PostgreSQL n’a pas et que le produit n’emploie pas', /ON CONFLICT ROLLBACK/u, {
    'database-gate': [
      'when SQLite has already undone everything itself, the first error stays',
    ],
  }],
  ['INSERT OR REPLACE d’une ancienne version, sans équivalent exact ; le produit écrit ON CONFLICT', /REPLACE : écrire ON CONFLICT/u, {
    'presentation-outline-instructions': [
      'the frame guard also refuses the INSERT OR REPLACE of an older SQLite release',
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
 * Sur une machine lente, aucune seconde ne s’épuise : les douze sont acceptés, sans refus à constater.
 * Constaté le 24 décembre 2026. À reprendre avec l’étape D du lot 44, au plus tard le 31 mars 2027.
 */
export const delay = /timed out|Délai dépassé|neuf secondes|\[null(?:,null){11}\]/mu;
export const slow = {
  'one-person-load': [
    'moving a full planner in a loop waits once its second is spent, and nothing sent is lost',
  ],
};
