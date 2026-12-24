/** Installe les étapes du schéma et donne ses droits au compte de l’application. Se fait avec le compte propriétaire, service arrêté. */
import { migrations, plan, requireInstalled, step } from './frozen.mjs';
import { clientOf } from './session.mjs';
import { requireWhole, shapeSql } from './shape.mjs';

const refusal = (code, message) => Object.assign(new Error(message), { code });
const accountPattern = /^[a-z_][a-z0-9_-]{0,62}$/u;

/** Ouvre une connexion de maintenance. `busy` : le service tourne, ou une autre maintenance. */
export async function maintenance(location, work) {
  const client = clientOf(location, { lock_timeout: '10s' });
  client.on('error', () => {}); // L’opération en cours reçoit déjà l’erreur.
  await client.connect();
  try {
    await requireFitDatabase(client);
    const { rows: [{ held }] } = await client.query('SELECT pg_try_advisory_lock(2) AND pg_try_advisory_lock(3) AS held');
    if (!held) throw refusal('postgres_in_use', 'Canevif sert cette base, ou une autre maintenance est en cours. Arrêter le service d’abord.');
    return await work(client);
  } finally { await client.end().catch(() => {}); }
}

/** Les tris et les majuscules de SQLite sont ceux du classement « C » ; un autre changerait l’ordre des listes et la recherche. */
async function requireFitDatabase(client) {
  const { rows: [{ encoding, collation, ctype, version }] } = await client.query(`SELECT pg_encoding_to_char(encoding) AS encoding, datcollate AS collation, datctype AS ctype,
    current_setting('server_version_num')::integer AS version FROM pg_database WHERE datname = current_database()`);
  if (version < 160000) throw refusal('postgres_unfit', 'PostgreSQL 16 ou plus récent est requis.');
  if (encoding !== 'UTF8' || collation !== 'C' || ctype !== 'C') {
    throw refusal('postgres_unfit', `La base est en ${encoding}, classement ${collation}, caractères ${ctype}. La créer avec : CREATE DATABASE … TEMPLATE template0 ENCODING 'UTF8' LOCALE 'C'.`);
  }
}

export async function installedSteps(client) {
  const { rows: [{ present }] } = await client.query("SELECT to_regclass('public.cv_schema') IS NOT NULL AS present");
  return present ? (await client.query('SELECT name, digest FROM cv_schema ORDER BY rank')).rows : [];
}

export async function inTransaction(client, work, keep = () => true) {
  await client.query('BEGIN');
  try {
    const result = await work();
    await client.query(keep(result) ? 'COMMIT' : 'ROLLBACK');
    return result;
  } catch (error) { await client.query('ROLLBACK').catch(() => {}); throw error; }
}

export async function installStep(client, name) {
  const { sql, digest } = step(name);
  await client.query(sql);
  await client.query('INSERT INTO cv_schema (name, digest) VALUES ($1, $2)', [name, digest]);
}

/** Lire et écrire des lignes, rien d’autre : ni schéma, ni comptes, ni marques d’installation. */
export async function grant(client, account) {
  if (!accountPattern.test(account)) throw refusal('postgres_account_invalid', 'Nom de compte PostgreSQL invalide.');
  const { rows: [found] } = await client.query('SELECT rolname = current_user AS owner FROM pg_roles WHERE rolname = $1', [account]);
  if (!found) throw refusal('postgres_account_invalid', `Le compte ${account} n’existe pas dans PostgreSQL. Le créer d’abord, sans droit particulier.`);
  if (found.owner) throw refusal('postgres_account_invalid', 'Le compte de l’application doit différer du compte propriétaire du schéma.');
  await client.query(`REVOKE ALL ON SCHEMA public FROM PUBLIC;
    GRANT USAGE ON SCHEMA public TO "${account}";
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, "${account}";
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "${account}";
    REVOKE INSERT, UPDATE, DELETE ON cv_schema FROM "${account}";
    REVOKE INSERT, DELETE ON cv_service, cv_meta FROM "${account}"`);
}

/** Installe ce qui manque, chaque étape dans sa transaction. */
export async function migrate(location, { contracts = [], account }) {
  return maintenance(location, async client => {
    const before = await installedSteps(client);
    if (before.length) requireInstalled([...before, ...migrations.filter(name => !before.some(item => item.name === name)).map(name => step(name))]);
    const added = plan([...before.map(({ name }) => name).filter(name => !migrations.includes(name)), ...contracts]).filter(name => !before.some(item => item.name === name));
    for (const name of added) await inTransaction(client, async () => {
      await installStep(client, name);
      // Un service coupé pendant cette étape ne doit pas reprendre avec l’ancien schéma en tête. Zéro : personne n’a encore servi.
      await client.query('UPDATE cv_service SET epoch = epoch + 1 WHERE epoch > 0');
    });
    await inTransaction(client, () => grant(client, account));
    // Une base neuve ou restaurée n’a pas de statistiques : sans elles, PostgreSQL parcourt des tableaux entiers au lieu de suivre leurs clés.
    const { rows: [{ unknown }] } = await client.query(`SELECT string_agg(format('public.%I', relname), ', ') AS unknown FROM pg_class
      WHERE relkind = 'r' AND relnamespace = 'public'::regnamespace AND reltuples < 0`);
    if (unknown) await client.query(`ANALYZE ${unknown}`);
    const installed = (await installedSteps(client)).map(({ name }) => name);
    requireWhole(installed, (await client.query({ text: shapeSql, rowMode: 'array' })).rows);
    return { added, installed };
  });
}
