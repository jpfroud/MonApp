import { accessSync, constants } from 'node:fs';
import { dirname } from 'node:path';
import { isMainThread } from 'node:worker_threads';
import { besideDatabase, configuredDatabase } from '../server/database.mjs';

// La base est ailleurs : le volume ne garde que les fichiers propres à l’application, et doit rester inscriptible.
if (isMainThread) {
  process.umask(0o007);
  accessSync(dirname(besideDatabase(configuredDatabase(), 'fichier')), constants.R_OK | constants.W_OK | constants.X_OK);
}
