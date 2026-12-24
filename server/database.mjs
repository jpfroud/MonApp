import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
export { databaseLinkLost, databaseTaken } from './postgres/codes.mjs';

/**
 * La seule porte vers la base (ADR-0007) : le reste de server/ et scripts/ n’importe pas node:sqlite et n’écrit
 * aucun BEGIN, COMMIT ou ROLLBACK, ce que vérifie tests/product/database-gate.test.mjs.
 * La connexion rendue est celle de SQLite, sans enveloppe : une requête ne coûte rien de plus.
 */
export function openDatabase(path, { readOnly = false, serves = false } = {}) {
  if (isPostgres(path)) return new (postgres('./postgres/connection.mjs').ServedDatabase)(path, { readOnly, serves });
  return new DatabaseSync(path, { readOnly });
}

/** MONAPP_DB désigne un fichier SQLite, par défaut, ou une base PostgreSQL (server/postgres/location.mjs). */
export const isPostgres = path => /^postgres(?:ql)?:/iu.test(path);
/** Chargé seulement si la base est PostgreSQL : une installation SQLite n’en lit rien. */
const postgres = createRequire(import.meta.url);

/** Une adresse PostgreSQL n’est pas un chemin : elle passe telle quelle aux fils annexes. */
export const databaseAddress = path => isPostgres(path) ? path : resolve(path);

/** Un fichier de l’application qui n’entre pas dans la base : à côté d’elle sous SQLite, dans le dossier prévu sous PostgreSQL. */
export function besideDatabase(path, name) {
  return isPostgres(path) ? postgres('./postgres/location.mjs').fileBeside(path, name) : `${path}.${name}`;
}
/** Pour une commande ou un mode qui travaille sur le fichier SQLite lui-même. */
export function requireSqliteFile(path, what) {
  if (isPostgres(path)) throw new Error(`${what} travaille sur un fichier SQLite et ne s’applique pas à PostgreSQL. Voir docs/operations/postgresql.md.`);
  return path;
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
  if (!db.announced) return api;
  // `withinBoard` entoure un appel et n’en est pas un : les arguments à prévoir sont ceux de l’appel entouré.
  return Object.assign(db.announced(api), { withinBoard: api.withinBoard });
}

/**
 * Ce qu’un travail tient en mémoire appartient à sa transaction, jamais au processus : `transactionState(db, create)` rend un accès
 * qui donne la même valeur pendant toute la transaction en cours, une neuve à la suivante, et undefined hors transaction.
 * Un travail rejoué par une base distante repart lui aussi d’une valeur neuve ; un travail annulé n’en laisse aucune.
 */
const states = new WeakMap(); // Connexion → { current }, car une connexion ne porte qu’une transaction à la fois.
const stateOf = db => states.get(db) ?? states.set(db, { current: undefined }).get(db);
export function transactionState(db, create) {
  const held = stateOf(db);
  const key = Symbol('état de transaction');
  return () => {
    const { current } = held;
    if (!current) return undefined;
    if (!current.has(key)) current.set(key, create());
    return current.get(key);
  };
}

/** Ce qu’une base distante défait en mémoire avant de rejouer le travail en cours ; un refus ordinaire, lui, garde ce qu’il a compté. */
export function beforeReplay(db, undo) {
  const held = stateOf(db);
  if (held.current) (held.undo ??= []).push(undo);
}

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
