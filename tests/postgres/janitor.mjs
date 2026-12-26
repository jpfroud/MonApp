/** Efface les bases dont le dossier a disparu : un essai retire son dossier, pas sa base. Un fichier seul a pu changer de nom. */
import { existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import pg from 'pg';

const client = new pg.Client({ host: process.argv[2], user: 'canevif', database: 'postgres' });
await client.connect();
for (;;) {
  const { rows } = await client.query("SELECT name, path FROM canevif_essais WHERE path <> ''");
  for (const { name, path } of rows.filter(row => !existsSync(dirname(row.path)))) {
    await client.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await client.query('DELETE FROM canevif_essais WHERE name = $1', [name]);
  }
  await pause(2000);
}
