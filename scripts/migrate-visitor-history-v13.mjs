import { lstat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { beginTransaction, commitTransaction, openDatabase } from '../server/database.mjs';
import { inspectVisitorHistoryV13Migration, installVisitorHistoryV13Migration } from '../server/store.mjs';
import { backupMonApp } from './backup.mjs';

function verifyDatabase(path, requireWal) {
  const db = openDatabase(path, { readOnly: true });
  try {
    db.exec('PRAGMA busy_timeout = 2500; PRAGMA foreign_keys = ON');
    beginTransaction(db, 'DEFERRED');
    const { hasV13 } = inspectVisitorHistoryV13Migration(db, { requireWal });
    const integrity = db.prepare('PRAGMA quick_check').all();
    if (integrity.length !== 1 || integrity[0].quick_check !== 'ok' || db.prepare('PRAGMA foreign_key_check').get()) {
      throw new Error('La base SQLite ne passe pas le contrôle d’intégrité.');
    }
    commitTransaction(db);
    return hasV13;
  } finally { db.close(); }
}

export async function migrateVisitorHistoryV13(database, backup, { legacyDrained = false, rollbackReady = false } = {}) {
  if (!legacyDrained || !rollbackReady) throw new Error('Confirmez le retrait des processus incompatibles et le paquet de retour V13 qualifié et publié.');
  const source = resolve(database);
  const archive = resolve(backup);
  if (source === archive || !(await lstat(source)).isFile()) throw new Error('Fichiers de migration invalides.');
  if (verifyDatabase(source, true)) return { migrated: false };
  await backupMonApp(source, archive);
  verifyDatabase(archive, false);
  const db = openDatabase(source);
  try {
    db.exec('PRAGMA busy_timeout = 2500; PRAGMA foreign_keys = ON; PRAGMA synchronous = FULL;');
    return { migrated: installVisitorHistoryV13Migration(db) };
  } finally { db.close(); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { db: { type: 'string' }, backup: { type: 'string' }, 'legacy-drained': { type: 'boolean' }, 'rollback-ready': { type: 'boolean' } } });
  if (!values.db || !values.backup || !values['legacy-drained'] || !values['rollback-ready']) {
    throw new Error('Usage: node scripts/migrate-visitor-history-v13.mjs --db <SQLite> --backup <nouvelle copie> --legacy-drained --rollback-ready');
  }
  process.umask(0o007);
  const { migrated } = await migrateVisitorHistoryV13(values.db, values.backup, { legacyDrained: values['legacy-drained'], rollbackReady: values['rollback-ready'] });
  console.log(migrated ? 'Schéma de l’historique visiteur V13 activé après sauvegarde vérifiée.' : 'Schéma de l’historique visiteur V13 déjà actif.');
}
