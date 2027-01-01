import { DatabaseSync } from 'node:sqlite';
import { ServedDatabase } from './postgres/connection.mjs';
import { stateOf } from './transaction-state.mjs';
import { SharedState } from './postgres/shared.mjs';
export { databaseLinkLost, databaseTaken, isLeaseLost } from './postgres/codes.mjs';
export { fileBeside as besideDatabase } from './postgres/location.mjs';

/**
 * La seule porte vers la base (ADR-0007) : le reste de server/ et scripts/ n’importe ni node:sqlite ni pg et n’écrit
 * aucun BEGIN, COMMIT ou ROLLBACK, ce que vérifie tests/product/database-gate.test.mjs.
 * `address` est celle de CANEVIF_DB (server/postgres/location.mjs) ; `serves` prend la place du service, qu’un seul processus occupe,
 * ou que les pods partagent (`fence`, pods.mjs).
 */
export function openDatabase(address, { readOnly = false, serves = false, fence } = {}) {
  return new ServedDatabase(address, { readOnly, serves, fence });
}

/** Ce que plusieurs pods comptent ensemble, sur une connexion à part ; elle ne s’ouvre qu’au premier besoin. */
export const openShared = address => new SharedState(address);

/** L’adresse de la base du service. Sans elle, rien ne démarre : aucune base ne se crée d’elle-même. */
export function configuredDatabase(env = process.env) {
  if (!env.CANEVIF_DB) throw new Error('CANEVIF_DB must give the address of the PostgreSQL database: postgres://account@host:5432/database?... See docs/operations/postgresql.md.');
  return env.CANEVIF_DB;
}

/**
 * Une base SQLite vide, en mémoire, qui ne reçoit jamais une donnée : elle dit ce que le schéma du produit déclare,
 * pour le comparer à la base réelle et traduire les requêtes.
 */
export function openScratchDatabase() {
  return new DatabaseSync(':memory:');
}

/** Ouvre une transaction que l’appelant termine lui-même ; préférer runTransaction dès que le travail tient dans une fonction. */
export function beginTransaction(db, mode = 'IMMEDIATE') {
  db.exec(`BEGIN ${mode}`);
}

export function commitTransaction(db) {
  db.exec('COMMIT');
}

/** Une liaison perdue a déjà tout annulé : l’erreur d’origine reste celle qui compte. */
export function rollbackTransaction(db) {
  if (db.isTransaction) db.exec('ROLLBACK');
}

/**
 * Une base distante groupe les allers-retours d’un même appel du stockage (server/postgres/) : elle reçoit le nom et les arguments
 * de chaque méthode. Une base jetable en mémoire n’en a pas besoin : l’objet revient tel quel.
 */
export function announcedTo(db, api) {
  if (!db.announced) return api;
  // `withinBoard` entoure un appel et n’en est pas un : les arguments à prévoir sont ceux de l’appel entouré.
  return Object.assign(db.announced(api), { withinBoard: api.withinBoard });
}

export { beforeReplay, transactionState } from './transaction-state.mjs';

export function runTransaction(db, body, mode = 'IMMEDIATE') {
  const held = stateOf(db);
  const work = () => {
    for (const undo of held.undo ?? []) undo();
    held.undo = undefined;
    held.current = new Map();
    try { return body(); } finally { held.current = undefined; }
  };
  try { return db.transact ? db.transact(work, mode, () => transactPlainly(db, work, mode)) : transactPlainly(db, work, mode); }
  finally { held.undo = undefined; }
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
