import { lstat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { beginTransaction, commitTransaction, openDatabase } from '../server/database.mjs';
import { inspectApplicationAdministrationMigration, inspectSpaceOpeningsMigration, inspectVisitorOptionsMigration, inspectWorkspaceAdministrationMigration, installApplicationAdministrationMigration, installSpaceOpeningsMigration, installVisitorOptionsMigration, installWorkspaceAdministrationMigration } from '../server/store.mjs';
import { backupMonApp } from './backup.mjs';

function verifyDatabase(path, requireWal, application) {
  const db = openDatabase(path, { readOnly: true });
  try {
    db.exec('PRAGMA busy_timeout = 2500; PRAGMA foreign_keys = ON');
    beginTransaction(db, 'DEFERRED');
    const { hasAdministration } = inspectWorkspaceAdministrationMigration(db, { requireWal });
    const integrity = db.prepare('PRAGMA quick_check').all();
    if (integrity.length !== 1 || integrity[0].quick_check !== 'ok' || db.prepare('PRAGMA foreign_key_check').get()) {
      throw new Error('La base SQLite ne passe pas le contrôle d’intégrité.');
    }
    const complete = hasAdministration && inspectVisitorOptionsMigration(db, { requireWal }).hasVisitorOptions
      && inspectSpaceOpeningsMigration(db, { requireWal }).hasSpaceOpenings
      && (!application || inspectApplicationAdministrationMigration(db, { requireWal }).hasApplicationAdministration);
    commitTransaction(db);
    return complete;
  } finally { db.close(); }
}

export async function migrateWorkspaceAdministration(database, backup, { legacyDrained = false, rollbackReady = false, application = false } = {}) {
  if (!legacyDrained || !rollbackReady) throw new Error('Confirmez le retrait des processus incompatibles et la qualification de l’image de retour.');
  const source = resolve(database);
  const archive = resolve(backup);
  if (source === archive || !(await lstat(source)).isFile()) throw new Error('Fichiers de migration invalides.');
  if (verifyDatabase(source, true, application)) return { migrated: false };
  await backupMonApp(source, archive);
  verifyDatabase(archive, false, application);
  const db = openDatabase(source);
  try {
    db.exec('PRAGMA busy_timeout = 2500; PRAGMA foreign_keys = ON; PRAGMA synchronous = FULL;');
    // Trois contrats, une commande, et l’administration générale si elle est demandée, chacun dans sa transaction : une base qui porte déjà les premiers ne reçoit que la suite.
    const installed = [installWorkspaceAdministrationMigration, installVisitorOptionsMigration, installSpaceOpeningsMigration, ...(application ? [installApplicationAdministrationMigration] : [])].map(install => install(db));
    return { migrated: installed.includes(true) };
  } finally { db.close(); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { db: { type: 'string' }, backup: { type: 'string' }, 'legacy-drained': { type: 'boolean' }, 'rollback-ready': { type: 'boolean' }, application: { type: 'boolean' } } });
  if (!values.db || !values.backup || !values['legacy-drained'] || !values['rollback-ready']) {
    throw new Error('Usage: node scripts/migrate-workspace-administration.mjs --db <SQLite> --backup <nouvelle copie> --legacy-drained --rollback-ready [--application]');
  }
  process.umask(0o007);
  const { migrated } = await migrateWorkspaceAdministration(values.db, values.backup, { legacyDrained: values['legacy-drained'], rollbackReady: values['rollback-ready'], application: values.application });
  const names = values.application ? 'Administration avancée, réglages des visiteurs, espaces à rejoindre et administration générale' : 'Administration avancée, réglages des visiteurs et espaces à rejoindre';
  console.log(migrated ? `${names} installés après sauvegarde vérifiée.` : `${names} déjà installés.`);
}
