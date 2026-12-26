import { accessSync, constants } from 'node:fs';
import { dirname } from 'node:path';
import { isMainThread } from 'node:worker_threads';
import { besideDatabase, configuredDatabase } from '../server/database.mjs';
import { stopOnFormerSettings } from '../server/former-name.mjs';
import { postgresLocation } from '../server/postgres/location.mjs';

// La base est ailleurs : le volume ne garde que les fichiers propres à l’application, et doit rester inscriptible.
// Avec des clés communes (CANEVIF_KEYS), un pod n’a rien à garder : « files » est facultatif, mais vérifié s’il est donné.
if (isMainThread) {
  process.umask(0o007);
  stopOnFormerSettings();
  const address = configuredDatabase();
  if (process.env.CANEVIF_KEYS === undefined || postgresLocation(address)?.files) accessSync(dirname(besideDatabase(address, 'fichier')), constants.R_OK | constants.W_OK | constants.X_OK);
}
