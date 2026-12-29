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
const wrong = message => Object.assign(new Error(`CANEVIF_DB : ${message}`), { code: 'postgres_location_invalid' });

export function postgresLocation(address) {
  let url;
  try { url = new URL(address); } catch { /* Un chemin, souvent. */ }
  if (!/^postgres(?:ql)?:$/u.test(url?.protocol ?? '')) throw wrong('adresse postgres://… attendue. Canevif n’ouvre plus de fichier SQLite.');
  if (url.password) throw wrong('le mot de passe se lit dans un fichier (passwordFile), jamais dans l’adresse.');
  const options = Object.fromEntries(url.searchParams);
  for (const name of Object.keys(options)) if (!known.has(name)) throw wrong(`réglage inconnu « ${name} ».`);
  for (const name of ['passwordFile', 'ca', 'socket', 'files']) if (options[name] !== undefined && !isAbsolute(options[name])) throw wrong(`${name} doit être un chemin absolu.`);
  if (options.tls !== undefined && options.tls !== 'off') throw wrong('tls n’accepte que « off » ; sans ce réglage, la liaison est chiffrée et vérifiée.');
  if (options.tls === 'off' && options.ca) throw wrong('ca et tls=off se contredisent.');
  let user, database;
  try { [user, database] = [url.username, url.pathname.slice(1)].map(decodeURIComponent); } catch { throw wrong('un « % » de l’adresse ne code aucun caractère. Écrire « %25 » pour un vrai %.'); }
  if (!user || !database || database.includes('/')) throw wrong('compte et base attendus : postgres://compte@hôte:5432/base.');
  if (!url.hostname && !options.socket) throw wrong('hôte attendu.');
  return {
    user, database, host: options.socket ?? url.hostname.replace(/^\[|\]$/gu, ''), port: Number(url.port || 5432),
    passwordFile: options.passwordFile, ca: options.ca, encrypted: !options.socket && options.tls !== 'off', files: options.files,
  };
}

export function fileBeside(address, name) {
  const { files } = postgresLocation(address);
  if (!files || !existsSync(files)) throw wrong('files doit désigner un dossier existant et privé de l’application.');
  return join(files, name);
}
