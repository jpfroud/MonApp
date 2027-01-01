/** Installe les étapes du schéma et donne ses droits au compte de l’application. Se fait avec le compte propriétaire, service arrêté, sauf une étape additive. */
import { setTimeout as pause } from 'node:timers/promises';
import { operatorActor } from '../organization-ownership-recovery.mjs';
import { addsColumns, leftBy, trialOfDefaults, withoutIndexes } from './additive.mjs';
import { additive, inOrder, installedSql, migrations, namedColumns, plan, requireInstalled, step } from './frozen.mjs';
import { clientOf } from './session.mjs';
import { requireWhole, shapeSql } from './shape.mjs';

const refusal = (code, message) => Object.assign(new Error(message), { code });
const accountPattern = /^[a-z_][a-z0-9_-]{0,62}$/u;

const patience = 60_000;
/**
 * Ouvre une connexion de maintenance. Le verrou 6 n’en laisse passer qu’une à la fois. `stopped` : rien ne doit servir la base, ni commencer à la servir.
 */
export async function maintenance(location, work, { stopped = true } = {}) {
  const client = clientOf(location, { lock_timeout: '10s' });
  client.on('error', () => {}); // L’opération en cours reçoit déjà l’erreur.
  await client.connect();
  try {
    await requireFitDatabase(client);
    for (const limit = performance.now() + patience; !(await client.query('SELECT pg_try_advisory_lock(6) AS held')).rows[0].held; await pause(500)) {
      if (performance.now() >= limit) throw refusal('postgres_in_use', 'Another maintenance of this database is in progress. Wait until it ends, then run this again.');
    }
    if (stopped) await requireStopped(client);
    return await work(client);
  } finally { await client.end().catch(() => {}); }
}
async function requireStopped(client, reason = '') {
  const { rows: [{ held }] } = await client.query('SELECT pg_try_advisory_lock(2) AND pg_try_advisory_lock(3) AS held');
  if (!held) throw refusal('postgres_in_use', `Canevif is using this database${reason}. First stop the service: nothing changed.`);
}

/** Les tris et les majuscules de SQLite sont ceux du classement « C » ; un autre changerait l’ordre des listes et la recherche. */
async function requireFitDatabase(client) {
  const { rows: [{ encoding, collation, ctype, version }] } = await client.query(`SELECT pg_encoding_to_char(encoding) AS encoding, datcollate AS collation, datctype AS ctype,
    current_setting('server_version_num')::integer AS version FROM pg_database WHERE datname = current_database()`);
  if (version < 160000) throw refusal('postgres_unfit', 'PostgreSQL 16 or later is required.');
  if (encoding !== 'UTF8' || collation !== 'C' || ctype !== 'C') {
    throw refusal('postgres_unfit', `The database is in ${encoding}, collation ${collation}, character type ${ctype}. Create it with: CREATE DATABASE ... TEMPLATE template0 ENCODING 'UTF8' LOCALE 'C'.`);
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
  if (addsColumns(sql)) await requireNamedColumns(client);
  if (additive.includes(name)) for (const trial of trialOfDefaults(sql)) await client.query(trial);
  await client.query(withoutIndexes(sql));
  const later = migrations.indexOf(name) > 0;
  await client.query(`INSERT INTO ${later ? 'cv_steps' : 'cv_schema'} (name, digest) VALUES ($1, $2)`, [name, digest]);
}

/** Ce que le compte de l’application peut faire de chaque objet : lire et écrire des lignes, sauf les marques d’installation. */
const allowed = (name, kind) => kind === 'S' ? name === 'cv_numbers' ? 'USAGE' : ''
  : { cv_schema: 'SELECT', cv_steps: 'SELECT', cv_service: 'SELECT, UPDATE', cv_meta: 'SELECT, UPDATE' }[name] ?? 'DELETE, INSERT, SELECT, UPDATE';
const rightsSql = `SELECT c.relname AS name, c.relkind AS kind,
    coalesce((SELECT string_agg(a.privilege_type || CASE WHEN a.is_grantable THEN '*' ELSE '' END, ', ' ORDER BY a.privilege_type) FROM aclexplode(c.relacl) a WHERE a.grantee = r.oid), '') AS given,
    EXISTS (SELECT 1 FROM aclexplode(c.relacl) a WHERE a.grantee = 0)
      OR EXISTS (SELECT 1 FROM pg_attribute t, aclexplode(t.attacl) a WHERE t.attrelid = c.oid AND a.grantee IN (0, r.oid)) AS loose
  FROM pg_class c, pg_roles r WHERE r.rolname = $1 AND c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')`;
/** Donne exactement ces droits : ni schéma, ni comptes. Ne touche que les écarts, donc rien d’un Canevif qui sert avec les bons droits. */
export async function grant(client, account) {
  if (!accountPattern.test(account)) throw refusal('postgres_account_invalid', 'Invalid PostgreSQL account name.');
  const { rows: [found] } = await client.query('SELECT rolname = current_user AS owner FROM pg_roles WHERE rolname = $1', [account]);
  if (!found) throw refusal('postgres_account_invalid', `The account ${account} does not exist in PostgreSQL. First create it, without any special right.`);
  if (found.owner) throw refusal('postgres_account_invalid', 'The account of the application must differ from the account that owns the schema.');
  await client.query(`REVOKE ALL ON SCHEMA public FROM PUBLIC; GRANT USAGE ON SCHEMA public TO "${account}"`);
  for (const { name, kind, given, loose } of (await client.query(rightsSql, [account])).rows) {
    const wanted = allowed(name, kind);
    if (given === wanted && !loose) continue;
    const object = `${kind === 'S' ? 'SEQUENCE' : 'TABLE'} public."${name.replaceAll('"', '""')}"`;
    await client.query(`REVOKE ALL ON ${object} FROM PUBLIC, "${account}"${wanted && `; GRANT ${wanted} ON ${object} TO "${account}"`}`);
  }
}

/** Le service refuse de servir ce contrat avec une réaction restée sur une note disparue ; un contrat posé ne s’enlève pas. */
async function requireCurrentReactions(client) {
  const { rowCount } = await client.query(`SELECT 1 FROM board_sticky_reactions r WHERE NOT EXISTS (SELECT 1 FROM board_objects n
    WHERE n.board_id = r.board_id AND n.id = r.object_id AND n.created_revision = r.created_revision AND n.deleted = 0 AND public.cv_parsed(n.payload)->>'type' = 'sticky') LIMIT 1`);
  if (rowCount) throw refusal('postgres_data_inconsistent', 'A reaction belongs to a note that no longer exists: the reactions contract is not installed.');
}

/** Verrou refusé à temps, ou interblocage : rien n’est posé, il suffit de recommencer. */
const contended = new Set(['55P03', '40P01']);
/**
 * Pose des étapes additives, toutes ou aucune, qu’un Canevif serve ou non. Une attente de verrou retient aussi les écritures qui arrivent derrière
 * elle : elle est courte, puis laisse passer le service avant de recommencer. Les verrous du service restent libres et son numéro ne bouge pas :
 * un pod qui revient d’une coupure ne trouve rien de changé.
 */
async function addBeside(client, work) {
  for (const limit = performance.now() + patience; ; await pause(1000)) {
    try {
      return await inTransaction(client, async () => {
        await client.query("SET LOCAL lock_timeout = '500ms'; SET LOCAL statement_timeout = '10s'; SET LOCAL idle_in_transaction_session_timeout = '10s'");
        return await work();
      });
    } catch (error) {
      if (!contended.has(error.code)) throw error;
      if (performance.now() >= limit) throw refusal('postgres_in_use', 'The database is too busy to install the step while the service runs: nothing changed. Run this again later.');
    }
  }
}

/**
 * Construit les index et valide les contraintes que les étapes laissent pour après. Aucun des deux ne retient une écriture, mais chacun attend les
 * transactions déjà ouvertes, une sauvegarde par exemple. Coupé en route, il reprend au `migrate` suivant.
 */
async function complete(client, names) {
  const { constraints, indexes } = leftBy(names.map(name => step(name).sql));
  if (!constraints.length && !indexes.length) return;
  await client.query("SET lock_timeout = '60s'; SET statement_timeout = '20min'");
  try {
    for (const { table, name } of constraints) {
      const { rowCount } = await client.query("SELECT 1 FROM pg_constraint WHERE conname = $1 AND connamespace = 'public'::regnamespace AND NOT convalidated", [name]);
      if (rowCount) await client.query(`ALTER TABLE ${table} VALIDATE CONSTRAINT ${name}`);
    }
    for (const { name, sql } of indexes) {
      const { rows: [found] } = await client.query('SELECT indisvalid AS valid FROM pg_index WHERE indexrelid = to_regclass($1)', [`public.${name}`]);
      if (found?.valid) continue;
      if (found) await client.query(`DROP INDEX CONCURRENTLY ${name}`); // Reste d’une construction coupée.
      await client.query(sql);
    }
  } catch (error) {
    if (!contended.has(error.code) && error.code !== '57014') throw error;
    throw refusal('postgres_in_use', 'The step is installed and the service goes on, but an index or a constraint could not be finished. Run migrate again before starting the new version.');
  } finally { await client.query("SET lock_timeout = '10s'; RESET statement_timeout").catch(() => {}); }
}

/**
 * Une version d’avant la marque lit « * » : elle ne doit ni servir quand une colonne s’ajoute, ni démarrer ensuite. Dans la transaction de l’étape :
 * une ancienne version déjà connectée se voit, une autre attend cv_schema, puis y lit la marque.
 */
async function requireNamedColumns(client) {
  if ((await client.query('SELECT 1 FROM cv_schema WHERE name = $1', [namedColumns])).rowCount) return;
  await client.query('LOCK TABLE cv_schema IN ACCESS EXCLUSIVE MODE');
  const { rowCount } = await client.query("SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND application_name = 'canevif' LIMIT 1");
  if (rowCount) throw refusal('postgres_in_use', 'The version of Canevif that uses this database does not support an extra column. Stop the service, or first go through an intermediate version. This step changed nothing.');
  // Personne ne sert : une version coupée de la base ne doit pas reprendre après. Sinon, les versions qui servent s’annoncent toutes.
  const { rows: [{ alone }] } = await client.query('SELECT pg_try_advisory_xact_lock(2) AND pg_try_advisory_xact_lock(3) AS alone');
  if (alone) await client.query('UPDATE cv_service SET epoch = epoch + 1 WHERE epoch > 0');
  await client.query('INSERT INTO cv_schema (name, digest) VALUES ($1, $1)', [namedColumns]);
}

/** Installe ce qui manque. Des étapes additives, ou rien à poser : le service peut continuer. Toute autre étape demande son arrêt, et se pose dans sa transaction. */
export async function migrate(location, { contracts = [], account }) {
  return maintenance(location, async client => {
    const before = await installedSteps(client);
    const known = before.length ? requireInstalled([...before, ...migrations.filter(name => !before.some(item => item.name === name)).map(name => step(name))]) : [];
    const added = plan([...known.map(({ name }) => name).filter(name => !migrations.includes(name)), ...contracts]).filter(name => !before.some(item => item.name === name));
    const whole = async options => {
      const names = requireInstalled(await installedSteps(client)).map(({ name }) => name);
      requireWhole(names, (await client.query({ text: shapeSql, rowMode: 'array' })).rows, options);
      return names;
    };
    const finish = async () => { await grant(client, account); return whole({ complete: false }); };
    const heavy = added.find(name => !additive.includes(name));
    let installed;
    if (heavy) {
      await requireStopped(client, before.length ? `, and the step "${heavy}" can only be installed while the service is stopped` : '');
      for (const name of added) await inTransaction(client, async () => {
        await installStep(client, name);
        if (name === 'sticky-reaction-counters') await requireCurrentReactions(client);
        // Un service coupé pendant cette étape ne doit pas reprendre avec l’ancien schéma en tête. Zéro : personne n’a encore servi.
        if (!additive.includes(name)) await client.query('UPDATE cv_service SET epoch = epoch + 1 WHERE epoch > 0');
      });
      installed = await inTransaction(client, finish);
    } else installed = await addBeside(client, async () => { for (const name of added) await installStep(client, name); return finish(); });
    await complete(client, installed);
    await whole();
    // Une base restaurée n’a pas de statistiques : sans elles, PostgreSQL parcourt des tableaux entiers au lieu de suivre leurs clés.
    // Une table vide, elle, ne s’analyse pas : « aucune ligne » lui ferait parcourir toute la table à chaque objet du premier gros import.
    const { rows: [{ unknown }] } = await client.query(`SELECT string_agg(format('public.%I', relname), ', ') AS unknown FROM pg_class
      WHERE relkind = 'r' AND relnamespace = 'public'::regnamespace AND reltuples < 0 AND pg_relation_size(oid) > 0`);
    if (unknown) await client.query(`ANALYZE ${unknown}`);
    return { added, installed };
  }, { stopped: false });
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
      throw refusal('postgres_contract_absent', 'The general administration is not installed in this database: nothing to repair.');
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
        if (Number(total)) throw refusal('postgres_data_inconsistent', 'A suspended account still has open access: nothing was repaired. Restore a sound backup.');
      }
      if (restored || closed) await client.query("INSERT INTO application_audit (scope, type, actor_id, created_at) VALUES ('installation', 'application.contract.repaired', $1, $2)", [operatorActor, Date.now()]);
      return { restored, closed };
    });
  });
}
