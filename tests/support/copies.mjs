import { backup, DatabaseSync } from 'node:sqlite';

/** Une copie entière d’une base d’essai, comme le rend une restauration : la suite s’ouvre dessus. scripts/check-compose-postgres.sh éprouve la vraie. */
export async function copyBase(from, to) {
  const db = new DatabaseSync(from, { readOnly: true });
  try { await backup(db, to); } finally { db.close(); }
}
