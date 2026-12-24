/**
 * Fige le schéma PostgreSQL dans server/postgres/schema/, à partir de celui que le serveur donne à une base SQLite neuve.
 *   node scripts/postgres-schema.mjs            compare, et sort en erreur s’il manque une étape
 *   node scripts/postgres-schema.mjs --write    réécrit les fichiers, tant qu’aucune base PostgreSQL n’est en service
 * Une fois une base en service, ces fichiers ne changent plus : écrire une étape de plus et l’ajouter à frozen.mjs.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applicationAdministrationSchema } from '../server/application-administration-schema.mjs';
import { openDatabase } from '../server/database.mjs';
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
import { createStore } from '../server/store.mjs';
import { visitorNoteHistoryV13Schema } from '../server/visitor-note-history.mjs';
import { workspaceAdministrationSchema } from '../server/workspace-administration-schema.mjs';

const folder = new URL('../server/postgres/schema/', import.meta.url);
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

export function frozenFiles() {
  const directory = mkdtempSync(join(tmpdir(), 'canevif-schema-'));
  try {
    const path = join(directory, 'neuve.sqlite');
    // Le classement du quiz fait partie du socle : ses tables ne servent que si l’option est active.
    createStore(path, {}, {}, undefined, { audienceQuizRankingEnabled: true }).close();
    const db = openDatabase(path);
    try {
      const files = new Map();
      const temporary = [heldContentGuard, objectHoldGuard].flatMap(statementsOf).map(({ sql }) => ({ name: /EXISTS (\w+)/u.exec(sql)[1], sql }));
      const base = catalogOf(db);
      files.set('0001-socle.sql', `-- Produit par scripts/postgres-schema.mjs ; ne pas modifier à la main.\n${readFileSync(new URL('../server/postgres/compatibility.sql', import.meta.url), 'utf8')}${service}\n${text(scriptOf(db, schemaOf(db), temporary))}`);
      files.set('0001-socle.sqlite.json', `${JSON.stringify({ statements: ordered(base), temporary }, null, 1)}\n`);
      for (const [name, sql] of Object.entries(contracts)) {
        const before = new Map(catalogOf(db).map(row => [row.name, row.sql]));
        db.exec(sql);
        const after = catalogOf(db);
        const changed = after.filter(row => before.has(row.name) && before.get(row.name) !== row.sql);
        if (changed.some(row => row.type !== 'trigger') || after.length < before.size) throw new Error(`${name} : seul un déclencheur peut être remplacé`);
        const skipped = new Set([...before.keys()].filter(item => !changed.some(row => row.name === item)));
        const schema = schemaOf(db);
        const drops = changed.map(row => `DROP TRIGGER ${row.name}`);
        files.set(`${name}.sql`, `-- Produit par scripts/postgres-schema.mjs ; ne pas modifier à la main.\n${text([...drops.flatMap(drop => translate(drop, { schema }).statements), ...scriptOf(db, schema, [], skipped)])}`);
        files.set(`${name}.sqlite.json`, `${JSON.stringify({ statements: [...drops, ...ordered(after.filter(row => !skipped.has(row.name)))] }, null, 1)}\n`);
      }
      return files;
    } finally { db.close(); }
  } finally { rmSync(directory, { recursive: true, force: true }); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = frozenFiles();
  const read = name => { try { return readFileSync(new URL(name, folder), 'utf8'); } catch { return undefined; } };
  const different = [...files].filter(([name, content]) => read(name) !== content).map(([name]) => name);
  if (process.argv.includes('--write')) {
    for (const name of different) writeFileSync(new URL(name, folder), files.get(name));
    console.log(different.length ? `Écrits : ${different.join(', ')}` : 'Rien à changer.');
  } else if (different.length) {
    console.error(`Le schéma du serveur et le schéma PostgreSQL figé diffèrent : ${different.join(', ')}. Voir docs/operations/postgresql.md.`);
    process.exitCode = 1;
  } else console.log('Schéma PostgreSQL à jour.');
}
