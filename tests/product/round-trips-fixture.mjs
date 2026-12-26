import { DatabaseSync } from 'node:sqlite';
export { announcedTo } from '../../server/database.mjs';
import * as database from '../../server/database.mjs';

export function openDatabase(schema) {
  const db = new DatabaseSync(':memory:');
  db.exec(schema);
  return db;
}
export const transactionOn = db => (work, mode) => database.runTransaction(db, work, mode);
