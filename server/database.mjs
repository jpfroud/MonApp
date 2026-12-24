import { backup, DatabaseSync } from 'node:sqlite';

/**
 * La seule porte vers la base (ADR-0007) : le reste de server/ et scripts/ n’importe pas node:sqlite et n’écrit
 * aucun BEGIN, COMMIT ou ROLLBACK, ce que vérifie tests/product/database-gate.test.mjs.
 * La connexion rendue est celle de SQLite, sans enveloppe : une requête ne coûte rien de plus.
 */
export function openDatabase(path, { readOnly = false } = {}) {
  return new DatabaseSync(path, { readOnly });
}

/** Une base jetable en mémoire, pour comparer un schéma à sa référence. */
export function openScratchDatabase() {
  return openDatabase(':memory:');
}

export function copyDatabase(db, path) {
  return backup(db, path);
}

/** Ouvre une transaction que l’appelant termine lui-même ; préférer runTransaction dès que le travail tient dans une fonction. */
export function beginTransaction(db, mode = 'IMMEDIATE') {
  db.exec(`BEGIN ${mode}`);
}

export function commitTransaction(db) {
  db.exec('COMMIT');
}

/** SQLite annule parfois de lui-même : il n’y a alors plus rien à annuler, et l’erreur d’origine reste celle qui compte. */
export function rollbackTransaction(db) {
  if (db.isTransaction) db.exec('ROLLBACK');
}

/**
 * Une base distante groupe les allers-retours d’un même appel du stockage (server/postgres/) : elle reçoit le nom et les arguments
 * de chaque méthode. Sous SQLite, l’objet revient tel quel et rien ne s’ajoute à un appel.
 */
export function announcedTo(db, api) {
  return db.announced ? db.announced(api) : api;
}

export function runTransaction(db, work, mode = 'IMMEDIATE') {
  return db.transact ? db.transact(work, mode, () => transactPlainly(db, work, mode)) : transactPlainly(db, work, mode);
}

function transactPlainly(db, work, mode) {
  beginTransaction(db, mode);
  try {
    const result = work();
    commitTransaction(db);
    return result;
  } catch (error) {
    rollbackTransaction(db);
    throw error;
  }
}
