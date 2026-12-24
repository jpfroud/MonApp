import { accessSync, closeSync, constants, lstatSync, mkdirSync, openSync } from 'node:fs';
import { dirname, isAbsolute } from 'node:path';
import { isMainThread } from 'node:worker_threads';
import { besideDatabase, isPostgres } from '../server/database.mjs';

if (isMainThread && isPostgres(process.env.MONAPP_DB ?? '')) {
  // La base est ailleurs : le volume ne garde que les fichiers propres à l’application, et doit rester inscriptible.
  process.umask(0o007);
  accessSync(dirname(besideDatabase(process.env.MONAPP_DB, 'fichier')), constants.R_OK | constants.W_OK | constants.X_OK);
} else if (isMainThread) {
  const databasePath = process.env.MONAPP_DB;
  if (!databasePath || !isAbsolute(databasePath)) {
    throw new Error('MONAPP_DB doit désigner un chemin absolu dans le volume SQLite.');
  }

  process.umask(0o007);
  mkdirSync(dirname(databasePath), { recursive: true, mode: 0o770 });

  // The SQLite Unix default is 0644, which umask cannot make group-writable.
  try {
    closeSync(openSync(databasePath, 'ax', 0o660));
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }

  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    const filename = databasePath + suffix;
    let info;
    try {
      info = lstatSync(filename);
    } catch (error) {
      if (suffix && error.code === 'ENOENT') continue;
      throw error;
    }
    if (!info.isFile()) throw new Error('La base SQLite et son journal doivent être des fichiers ordinaires.');
    if (process.platform !== 'win32' && ((info.mode & 0o060) !== 0o060 || (info.mode & 0o007) !== 0)) {
      throw new Error('La base SQLite et son journal doivent être accessibles en lecture et écriture au groupe du volume uniquement.');
    }
    accessSync(filename, constants.R_OK | constants.W_OK);
  }
}
