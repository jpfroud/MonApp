/** Pendant une sauvegarde, PostgreSQL garde toutes les versions des lignes qui changent : le compteur des écritures ne doit pas les parcourir. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import pg from 'pg';
import { openDatabase } from '../../../server/database.mjs';
import { folder, query, serviceBase } from './support.mjs';

test('une écriture coûte autant à la fin d’une longue sauvegarde qu’à son début, et chacune compte', { timeout: 90_000 }, async t => {
  const base = await serviceBase(t);
  const db = openDatabase(base.address(), { serves: true });
  t.after(() => db.close());
  const backup = new pg.Client({ host: folder, user: 'canevif', database: base.name });
  backup.on('error', () => {}); // La base s’efface à la fin, même si l’essai s’arrête avant la sienne.
  await backup.connect();
  const add = db.prepare('INSERT INTO users (id, name, email, password_hash) VALUES (?, ?, ?, ?)');
  let rank = 0;
  const write = () => { const id = `u${++rank}`; add.run(id, 'Ana', `${id}@example.test`, 'x'); };
  const read = async () => (await query(base.name, 'SELECT writes::int AS writes FROM cv_meta WHERE slot = 0'))[0].writes;
  /** Pages de cv_meta lues par PostgreSQL pendant ce travail. */
  const visited = async work => {
    // Une connexion ne rend ses mesures qu’à la fin d’une transaction, une fois par seconde au plus.
    const count = async () => {
      await pause(1200);
      write();
      return Number((await query(base.name, "SELECT heap_blks_read + heap_blks_hit AS total FROM pg_statio_user_tables WHERE relname = 'cv_meta'"))[0].total);
    };
    const before = await count();
    work();
    return await count() - before;
  };
  write();
  const start = await read();
  await backup.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
  await backup.query('SELECT 1 FROM cv_meta');
  for (let turn = 0; turn < 3000; turn++) write();
  assert.equal(await read(), start + 3000, 'aucune écriture oubliée');
  const pages = await visited(() => { for (let turn = 0; turn < 100; turn++) write(); });
  assert.ok(pages < 1000, `${pages} pages lues pour cent écritures`);

  // Une transaction annulée laisse une place périmée : la suivante retrouve la ligne.
  db.exec('BEGIN IMMEDIATE');
  write();
  db.exec('ROLLBACK');
  const sure = await read();
  write();
  write();
  assert.equal(await read(), sure + 2);
  await backup.query('COMMIT');
  await backup.end();
  await query(base.name, 'VACUUM FULL cv_meta');
  write();
  assert.equal(await read(), sure + 3, 'une table récrite ne fait rien perdre');
});
