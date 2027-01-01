import { existsSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';

/**
 * L’adresse d’une base PostgreSQL, donnée par CANEVIF_DB :
 *   postgres://COMPTE@HÔTE:PORT/BASE?passwordFile=/…&ca=/…&files=/…
 * — passwordFile : fichier qui contient le mot de passe, monté depuis un Secret. Un mot de passe dans l’adresse est refusé : elle passe dans
 *   les journaux et la liste des processus ;
 * — ca : autorité qui signe le certificat de la base. Le certificat et le nom d’hôte sont toujours vérifiés ;
 * — tls=off : liaison en clair, à écrire en toutes lettres, pour un réseau privé d’une seule machine (compose.yaml) ;
 * — socket : dossier d’une prise Unix, sans réseau ;
 * — files : dossier de l’application où vit ce qui n’entre pas dans la base, comme la clé des liens visiteurs.
 */
const known = new Set(['passwordFile', 'ca', 'tls', 'socket', 'files']);
const wrong = message => Object.assign(new Error(`CANEVIF_DB: ${message}`), { code: 'postgres_location_invalid' });

export function postgresLocation(address) {
  let url;
  try { url = new URL(address); } catch { /* Un chemin, souvent. */ }
  if (!/^postgres(?:ql)?:$/u.test(url?.protocol ?? '')) throw wrong('a postgres://... address is expected. Canevif no longer opens SQLite files.');
  if (url.password) throw wrong('the password is read from a file (passwordFile), never from the address.');
  const options = Object.fromEntries(url.searchParams);
  for (const name of Object.keys(options)) if (!known.has(name)) throw wrong(`unknown setting "${name}".`);
  for (const name of ['passwordFile', 'ca', 'socket', 'files']) if (options[name] !== undefined && !isAbsolute(options[name])) throw wrong(`${name} must be an absolute path.`);
  if (options.tls !== undefined && options.tls !== 'off') throw wrong('tls only accepts "off"; without this setting, the connection is encrypted and checked.');
  if (options.tls === 'off' && options.ca) throw wrong('ca and tls=off contradict each other.');
  let user, database;
  try { [user, database] = [url.username, url.pathname.slice(1)].map(decodeURIComponent); } catch { throw wrong('a "%" in the address encodes no character. Write "%25" for a real %.'); }
  if (!user || !database || database.includes('/')) throw wrong('an account and a database are expected: postgres://account@host:5432/database.');
  if (!url.hostname && !options.socket) throw wrong('a host is expected.');
  return {
    user, database, host: options.socket ?? url.hostname.replace(/^\[|\]$/gu, ''), port: Number(url.port || 5432),
    passwordFile: options.passwordFile, ca: options.ca, encrypted: !options.socket && options.tls !== 'off', files: options.files,
  };
}

export function fileBeside(address, name) {
  const { files } = postgresLocation(address);
  if (!files || !existsSync(files)) throw wrong('files must be an existing folder, private to the application.');
  return join(files, name);
}
