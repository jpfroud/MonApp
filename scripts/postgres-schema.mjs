/**
 * Fige le schéma PostgreSQL dans server/postgres/schema/, à partir de celui que déclare le serveur (declareSchema, store.mjs).
 *   node scripts/postgres-schema.mjs            compare, et sort en erreur s’il manque une étape
 *   node scripts/postgres-schema.mjs --write    écrit les étapes qui ne sont pas encore gelées
 *   node scripts/postgres-schema.mjs --freeze   gèle les étapes écrites, juste avant de publier la version qui les porte
 * Une étape gelée (schema/empreintes.json) ne se réécrit jamais : des bases la portent. Le schéma change par une étape de plus, dans `evolutions`.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applicationAdministrationSchema } from '../server/application-administration-schema.mjs';
import { openScratchDatabase } from '../server/database.mjs';
import { facilitatorLockV3 } from '../server/facilitator-lock-contract.mjs';
import { facilitatorLockClaimSchema } from '../server/facilitator-locks.mjs';
import { objectHoldGuard } from '../server/object-holds.mjs';
import { organizationSsoPolicySchema } from '../server/organization-sso-policy.mjs';
import { visitorOptionsSchema } from '../server/organization-visitor-options-schema.mjs';
import { schemaOf } from '../server/postgres/frozen.mjs';
import { scriptOf } from '../server/postgres/script.mjs';
import { statementsOf } from '../server/postgres/statements.mjs';
import { translate } from '../server/postgres/dialect.mjs';
import { heldContentGuard } from '../server/private-held-content.mjs';
import { spaceOpeningsSchema } from '../server/space-openings-schema.mjs';
import { stickyReactionCompensationSchema } from '../server/sticky-reaction-compensation-schema.mjs';
import { stickyReactionCounterSchema } from '../server/sticky-reaction-counter-schema.mjs';
import { declareSchema } from '../server/store.mjs';
import { visitorNoteHistoryV13Schema } from '../server/visitor-note-history.mjs';
import { workspaceAdministrationSchema } from '../server/workspace-administration-schema.mjs';

const folder = new URL('../server/postgres/schema/', import.meta.url);
/**
 * Étapes après le socle, dans l’ordre de frozen.mjs : '0002-nom' → le SQL qui mène de l’étape d’avant au schéma que déclare le serveur. Tables,
 * index, vues et déclencheurs nouveaux, déclencheurs remplacés (DROP puis CREATE), colonnes ajoutées (ALTER TABLE … ADD COLUMN).
 * Ou { sql, service } : `service` est du SQL PostgreSQL, joint tel quel. Il porte les tables cv_… du service, que le stockage ne lit jamais.
 */
const sharedState = `
-- Ce que tous les pods comptent ou gardent ensemble quelques minutes (postgres/shared.mjs). Hors du journal de PostgreSQL : rien ne s’écrit sur disque avant
-- de répondre, et un arrêt brutal de la base vide ces deux tables. Leurs clés sont des empreintes : ni adresse, ni compte, ni secret lisible.
CREATE TABLE cv_limits (key bytea PRIMARY KEY, used bigint NOT NULL, granted bigint NOT NULL, until timestamptz NOT NULL);
ALTER TABLE cv_limits SET UNLOGGED;
CREATE INDEX cv_limits_until ON cv_limits (until);
CREATE TABLE cv_oidc_flows (key text PRIMARY KEY, turn text NOT NULL, session_hash text, claimed boolean NOT NULL DEFAULT false, attempts integer NOT NULL DEFAULT 0, sealed bytea NOT NULL, expires_at bigint NOT NULL);
ALTER TABLE cv_oidc_flows SET UNLOGGED;
CREATE INDEX cv_oidc_flows_session ON cv_oidc_flows (session_hash);
`;
const evolutions = {
  '0003-secrets-et-limites': { sql: '', service: sharedState },
};
const contracts = {
  'organization-sso': organizationSsoPolicySchema,
  'visitor-history-v13': visitorNoteHistoryV13Schema,
  'facilitator-lock-v3': `DROP TRIGGER facilitator_lock_claim_checked;\n${facilitatorLockClaimSchema(facilitatorLockV3)}`,
  'sticky-reaction-counters': stickyReactionCounterSchema,
  'sticky-reaction-compensation': stickyReactionCompensationSchema,
  'workspace-administration': workspaceAdministrationSchema,
  'visitor-options': visitorOptionsSchema,
  'space-openings': spaceOpeningsSchema,
  'application-administration': applicationAdministrationSchema,
};
const service = `
-- Le service lui-même : étapes installées, processus qui sert, compteur d’écritures.
CREATE TABLE cv_schema (rank bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, name text NOT NULL UNIQUE, digest text NOT NULL, installed_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE cv_service (one boolean PRIMARY KEY DEFAULT true CHECK (one), epoch bigint NOT NULL DEFAULT 0, holder text, since timestamptz);
INSERT INTO cv_service DEFAULT VALUES;
-- Une ligne par connexion qui écrit : deux tableaux ne s’attendent pas pour se compter.
CREATE TABLE cv_meta (slot integer PRIMARY KEY, writes bigint NOT NULL DEFAULT 0);
INSERT INTO cv_meta (slot) SELECT generate_series(0, 15);
`;
const text = statements => statements.map(sql => `${sql.trimEnd()};\n`).join('');
const catalogOf = db => db.prepare("SELECT name, type, sql FROM sqlite_schema WHERE sql IS NOT NULL AND name <> 'sqlite_sequence' AND name NOT LIKE '%\\_fts\\_%' ESCAPE '\\' ORDER BY rowid").all();

/** Tables d’abord : une base SQLite accepte ainsi chaque instruction, quel que soit l’ordre de naissance. */
const ordered = rows => ['table', 'index', 'view', 'trigger'].flatMap(type => rows.filter(row => row.type === type).map(row => row.sql));
const mark = '-- Produit par scripts/postgres-schema.mjs ; ne pas modifier à la main.\n';
const digest = content => createHash('sha256').update(content).digest('hex');
const read = name => { try { return readFileSync(new URL(name, folder), 'utf8'); } catch { return undefined; } };
/** Fichiers gelés et leur empreinte. */
export const frozen = JSON.parse(read('empreintes.json') ?? '{}');

/** Joue `sql` sur `db` et rend les deux fichiers de cette étape. */
export function stepFiles(db, name, given) {
  const { sql, service = '' } = typeof given === 'string' ? { sql: given } : given;
  const before = new Map(catalogOf(db).map(row => [row.name, row]));
  const former = schemaOf(db);
  db.exec(sql);
  const after = catalogOf(db);
  const changed = after.filter(row => before.has(row.name) && before.get(row.name).sql !== row.sql);
  const added = statementsOf(sql).map(statement => statement.sql).filter(statement => /^\s*ALTER\s+TABLE\b/iu.test(statement));
  const kept = new Set(after.map(row => row.name));
  if (changed.some(row => row.type !== 'trigger' && !(row.type === 'table' && added.length)) || [...before.keys()].some(item => !kept.has(item))) {
    throw new Error(`${name} : une étape ajoute des objets ou des colonnes, et ne remplace que des déclencheurs`);
  }
  const replaced = changed.filter(row => row.type === 'trigger');
  const skipped = new Set([...before.keys()].filter(item => !replaced.some(row => row.name === item)));
  const schema = schemaOf(db);
  const drops = replaced.map(row => `DROP TRIGGER ${row.name}`);
  return new Map([
    [`${name}.sql`, `${mark}${text([...drops.flatMap(drop => translate(drop, { schema }).statements), ...added.flatMap(sql => translate(sql, { schema: former }).statements), ...scriptOf(db, schema, [], skipped)])}${service}`],
    [`${name}.sqlite.json`, `${JSON.stringify({ statements: [...drops, ...added, ...ordered(after.filter(row => !skipped.has(row.name)))] }, null, 1)}\n`],
  ]);
}

/** Les fichiers des étapes. Le SQL d’une étape gelée est celui du dossier : une traduction améliorée depuis ne change pas ce que des bases portent. */
export function frozenFiles() {
  const files = new Map();
  const keep = made => { for (const [name, content] of made) files.set(name, name.endsWith('.sql') && frozen[name] ? read(name) : content); };
  const declared = openScratchDatabase();
  const db = openScratchDatabase();
  try {
    // Le classement du quiz fait partie du socle : ses tables ne servent que si l’option est active.
    declareSchema(declared);
    const temporary = [heldContentGuard, objectHoldGuard].flatMap(statementsOf).map(({ sql }) => ({ name: /EXISTS (\w+)/u.exec(sql)[1], sql }));
    const compatibility = `${mark}${readFileSync(new URL('../server/postgres/compatibility.sql', import.meta.url), 'utf8')}${service}\n`;
    const socle = frozen['0001-socle.sqlite.json'] ? JSON.parse(read('0001-socle.sqlite.json')).statements : ordered(catalogOf(declared));
    keep([['0001-socle.sqlite.json', `${JSON.stringify({ statements: socle, temporary }, null, 1)}\n`],
      ['0001-socle.sql', `${compatibility}${text(scriptOf(declared, schemaOf(declared), temporary))}`]]);
    if (!files.get('0001-socle.sql').startsWith(compatibility)) throw new Error('compatibility.sql a changé après le gel du socle : porter la fonction dans une étape de plus.');
    db.exec('PRAGMA foreign_keys = OFF');
    for (const sql of socle) db.exec(sql);
    for (const [name, sql] of Object.entries(evolutions)) keep(stepFiles(db, name, sql));
    const wanted = new Map(catalogOf(declared).map(row => [row.name, row.sql]));
    const given = new Map(catalogOf(db).map(row => [row.name, row.sql]));
    const apart = [...new Set([...wanted.keys(), ...given.keys()])].filter(name => wanted.get(name) !== given.get(name));
    if (apart.length) throw new Error(`Le serveur déclare un autre schéma que les étapes, sur : ${apart.join(', ')}. Ajouter une étape. Voir « Changer le schéma » dans docs/operations/postgresql.md.`);
    for (const [name, sql] of Object.entries(contracts)) keep(stepFiles(db, name, sql));
    return files;
  } finally { declared.close(); db.close(); }
}
/** Fichiers gelés qui ne sont plus ce qu’ils étaient. */
export const altered = () => Object.entries(frozen).filter(([name, was]) => digest(read(name) ?? '') !== was).map(([name]) => name);

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const fail = message => { console.error(message); process.exitCode = 1; };
  try {
    const files = frozenFiles();
    const different = [...files].filter(([name, content]) => read(name) !== content).map(([name]) => name);
    const touched = [...new Set([...altered(), ...different.filter(name => frozen[name])])];
    if (touched.length) fail(`Des étapes gelées ont changé : ${touched.join(', ')}. Les remettre, puis ajouter une étape. Voir docs/operations/postgresql.md.`);
    else if (process.argv.includes('--write')) {
      for (const name of different) writeFileSync(new URL(name, folder), files.get(name));
      console.log(different.length ? `Écrits : ${different.join(', ')}` : 'Rien à changer.');
    } else if (different.length) fail(`Le schéma du serveur et le schéma PostgreSQL figé diffèrent : ${different.join(', ')}. Voir docs/operations/postgresql.md.`);
    else if (process.argv.includes('--freeze')) {
      writeFileSync(new URL('empreintes.json', folder), `${JSON.stringify(Object.fromEntries([...files].map(([name, content]) => [name, digest(content)]).sort()), null, 1)}\n`);
      console.log(`Étapes gelées : ${files.size / 2}.`);
    } else console.log('Schéma PostgreSQL à jour.');
  } catch (error) { fail(error.message); }
}
