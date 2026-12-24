/**
 * Mis par register.mjs à la place des deux modules de server/postgres/ que charge server/database.mjs : les essais donnent au serveur un chemin
 * de fichier, ou « :memory: » pour une base jetable, là où le service n’accepte qu’une adresse postgres://. Le produit n’a pas cette porte.
 */
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite'; // Le pont, sqlite.mjs.
import { ServedDatabase as Served } from '../../server/postgres/connection.mjs';
import { fileBeside as beside } from '../../server/postgres/location.mjs';

const isAddress = path => /^postgres(?:ql)?:/iu.test(path);
const memory = path => path === ':memory:';

export function ServedDatabase(path, options) {
  if (isAddress(path)) return new Served(path, options);
  if (options.serves && !memory(path)) mkdirSync(dirname(resolve(path)), { recursive: true });
  return new DatabaseSync(path, { readOnly: options.readOnly });
}
export function fileBeside(path, name) {
  if (isAddress(path)) return beside(path, name);
  return memory(path) ? join(new URL(import.meta.url).search.slice(1), `${randomUUID()}.${name}`) : `${path}.${name}`;
}
