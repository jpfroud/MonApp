/** Installe les étapes du schéma et donne ses droits au compte de l’application. Se fait avec le compte propriétaire, service arrêté. */
import { operatorActor } from '../organization-ownership-recovery.mjs';
import { inOrder, installedSql, migrations, plan, requireInstalled, step } from './frozen.mjs';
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
  if (!present) return [];
  const { rows: [{ present: later }] } = await client.query(installedSql.hasLater);
  return inOrder([...(await client.query(installedSql.kept)).rows, ...later ? (await client.query(installedSql.later)).rows : []]);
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
  const later = migrations.indexOf(name) > 0;
  await client.query(`INSERT INTO ${later ? 'cv_steps' : 'cv_schema'} (name, digest) VALUES ($1, $2)`, [name, digest]);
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
    REVOKE INSERT, UPDATE, DELETE ON cv_schema, cv_steps FROM "${account}";
    REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, "${account}";
    GRANT USAGE ON SEQUENCE cv_numbers TO "${account}";
    REVOKE INSERT, DELETE ON cv_service, cv_meta FROM "${account}"`);
}

/** Le service refuse de servir ce contrat avec une réaction restée sur une note disparue ; un contrat posé ne s’enlève pas. */
async function requireCurrentReactions(client) {
  const { rowCount } = await client.query(`SELECT 1 FROM board_sticky_reactions r WHERE NOT EXISTS (SELECT 1 FROM board_objects n
    WHERE n.board_id = r.board_id AND n.id = r.object_id AND n.created_revision = r.created_revision AND n.deleted = 0 AND public.cv_parsed(n.payload)->>'type' = 'sticky') LIMIT 1`);
  if (rowCount) throw refusal('postgres_data_inconsistent', 'Une réaction appartient à une note qui n’existe plus : le contrat des réactions n’est pas installé.');
}

/** Installe ce qui manque, chaque étape dans sa transaction. */
export async function migrate(location, { contracts = [], account }) {
  return maintenance(location, async client => {
    const before = await installedSteps(client);
    const known = before.length ? requireInstalled([...before, ...migrations.filter(name => !before.some(item => item.name === name)).map(name => step(name))]) : [];
    const added = plan([...known.map(({ name }) => name).filter(name => !migrations.includes(name)), ...contracts]).filter(name => !before.some(item => item.name === name));
    for (const name of added) await inTransaction(client, async () => {
      await installStep(client, name);
      if (name === 'sticky-reaction-counters') await requireCurrentReactions(client);
      // Un service coupé pendant cette étape ne doit pas reprendre avec l’ancien schéma en tête. Zéro : personne n’a encore servi.
      await client.query('UPDATE cv_service SET epoch = epoch + 1 WHERE epoch > 0');
    });
    await inTransaction(client, () => grant(client, account));
    // Une base neuve ou restaurée n’a pas de statistiques : sans elles, PostgreSQL parcourt des tableaux entiers au lieu de suivre leurs clés.
    const { rows: [{ unknown }] } = await client.query(`SELECT string_agg(format('public.%I', relname), ', ') AS unknown FROM pg_class
      WHERE relkind = 'r' AND relnamespace = 'public'::regnamespace AND reltuples < 0`);
    if (unknown) await client.query(`ANALYZE ${unknown}`);
    const installed = requireInstalled(await installedSteps(client)).map(({ name }) => name);
    requireWhole(installed, (await client.query({ text: shapeSql, rowMode: 'array' })).rows);
    return { added, installed };
  });
}

const administration = 'application-administration';
const suspended = 'IN (SELECT user_id FROM public.application_account_suspensions)';
/** Ce qu’un compte suspendu garde encore ouvert : rien, tant que les protections ont tenu. */
const leftOpen = `SELECT (SELECT count(*) FROM public.sessions WHERE user_id ${suspended}) + (SELECT count(*) FROM public.board_read_grants WHERE owner_id ${suspended})
  + (SELECT count(*) FROM public.board_note_grants WHERE owner_id ${suspended}) + (SELECT count(*) FROM public.board_version_embeds WHERE retired_at IS NULL AND owner_id ${suspended})
  + (SELECT count(*) FROM public.board_live_embeds WHERE retired_at IS NULL AND owner_id ${suspended}) AS total`;
/**
 * Remet les protections de l’administration générale, manquantes, coupées ou modifiées, puis ferme ce qu’un compte suspendu entre-temps a gardé ouvert,
 * même si quelqu’un a déjà remis ces protections à la main. Tout autre défaut du schéma annule la réparation : il demande une sauvegarde saine.
 */
export async function repairAdministration(location) {
  return maintenance(location, async client => {
    const names = requireInstalled(await installedSteps(client)).map(({ name }) => name);
    const whole = async () => requireWhole(names, (await client.query({ text: shapeSql, rowMode: 'array' })).rows);
    if (!names.includes(administration)) {
      await whole(); // Une étiquette perdue n’est pas un contrat absent.
      throw refusal('postgres_contract_absent', 'L’administration générale n’est pas installée dans cette base : rien à réparer.');
    }
    let restored = false;
    try { await whole(); } catch (error) { if (error.code !== 'postgres_schema_incomplete') throw error; restored = true; }
    return inTransaction(client, async () => {
      if (restored) {
        const { sql } = step(administration);
        for (const [text] of sql.matchAll(/^CREATE FUNCTION application_[\s\S]*?^END \$canevif\$;$/gmu)) await client.query(text.replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION'));
        for (const [text, name, table] of sql.matchAll(/^CREATE TRIGGER (\w+) .*? ON (\w+) .*;$/gmu)) {
          await client.query(`${text.replace('CREATE TRIGGER', 'CREATE OR REPLACE TRIGGER')} ALTER TABLE ${table} ENABLE TRIGGER ${name}`);
        }
        await whole();
        // Un service coupé pendant ce temps ne doit pas reprendre sans relire la base.
        await client.query('UPDATE cv_service SET epoch = epoch + 1 WHERE epoch > 0');
      }
      const closed = Number((await client.query(leftOpen)).rows[0].total);
      if (closed) {
        // Suspendre de nouveau, avec la même date, rejoue la fermeture que le contrat décrit.
        await client.query(`CREATE TEMP TABLE reprise ON COMMIT DROP AS SELECT * FROM public.application_account_suspensions;
          DELETE FROM public.application_account_suspensions; INSERT INTO public.application_account_suspensions SELECT * FROM reprise;
          DELETE FROM public.sessions WHERE user_id IN (SELECT user_id FROM reprise)`);
        const { rows: [{ total }] } = await client.query(leftOpen);
        if (Number(total)) throw refusal('postgres_data_inconsistent', 'Un compte suspendu garde des accès ouverts : rien n’a été réparé. Restaurer une sauvegarde saine.');
      }
      if (restored || closed) await client.query("INSERT INTO application_audit (scope, type, actor_id, created_at) VALUES ('installation', 'application.contract.repaired', $1, $2)", [operatorActor, Date.now()]);
      return { restored, closed };
    });
  });
}
