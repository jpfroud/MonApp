/**
 * Reprise à sens unique d’une base SQLite dans une base PostgreSQL vide (docs/operations/postgresql.md).
 *
 * L’original n’est jamais ouvert : ses octets sont copiés à côté, son empreinte prise avant et après, et tout se lit dans la copie.
 * Tout tient dans une seule transaction PostgreSQL : schéma, lignes, clés étrangères, puis comparaison de chaque valeur. Au premier écart,
 * ou sans `apply`, elle s’annule et la base reste comme elle était.
 */
import { createHash } from 'node:crypto';
import { constants, copyFileSync, createReadStream, existsSync, lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { TextDecoder } from 'node:util';
import { initializeGuestQuizProofBundles } from '../activity-audience-proof-bundles.mjs';
import { activityAudienceRankingSchema } from '../activity-audience-ranking.mjs';
import { openDatabase, runTransaction } from '../database.mjs';
import { copyInto } from './copy.mjs';
import { contracts, plan, step, witness } from './frozen.mjs';
import { grant, installedSteps, installStep, inTransaction, maintenance } from './installation.mjs';

const refusal = message => Object.assign(new Error(message), { code: 'postgres_import_refused' });
const count = new Intl.NumberFormat('fr-CH');

/** Refaits par Canevif à son premier démarrage, depuis les tableaux : fts5 ne rend pas le texte qu’il a reçu. */
const rebuilt = new Set(['library_search_fts', 'library_search_documents', 'library_search_state']);
/** SQLite garde ce JSON dans son format binaire ; PostgreSQL, en texte UTF-8. */
const binaryJson = new Set(['board_presentation_quiz_guest_ballot_bundles.payload']);

async function fingerprint(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

/** Copie les octets de la base et de son journal, sans rien ouvrir à côté de l’original. */
async function copied(from, directory) {
  const source = resolve(from);
  if (!existsSync(source) || !lstatSync(source).isFile()) throw refusal('La base SQLite à reprendre est introuvable, ou n’est pas un fichier ordinaire.');
  if (existsSync(`${source}-journal`)) throw refusal('Un journal d’annulation accompagne la base SQLite : elle a été interrompue pendant une écriture. La rouvrir une fois avec Canevif, puis l’arrêter.');
  const parts = () => ['', '-wal'].filter(suffix => existsSync(source + suffix));
  const marks = async () => JSON.stringify(await Promise.all(parts().map(async suffix => [suffix, await fingerprint(source + suffix)])));
  const before = await marks();
  const copy = join(directory, 'reprise.sqlite');
  for (const suffix of parts()) copyFileSync(source + suffix, copy + suffix);
  const taken = JSON.stringify(await Promise.all(JSON.parse(before).map(async ([suffix]) => [suffix, await fingerprint(copy + suffix)])));
  if (taken !== before || await marks() !== before) throw refusal('La base SQLite change pendant la copie : arrêter Canevif avant de la reprendre.');
  return { copy, unchanged: async () => await marks() === before };
}

const catalog = db => new Map(db.prepare("SELECT name, sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND name NOT LIKE '%\\_fts\\_%' ESCAPE '\\'").all().map(({ name, sql }) => [name, sql]));

const otherVersion = names => refusal(`Le schéma de la base SQLite n’est pas celui de cette version de Canevif${names.length ? ` (${names.slice(0, 5).join(', ')}${names.length > 5 ? '…' : ''})` : ''}. L’ouvrir une fois avec cette même version, l’arrêter, puis reprendre.`);
/** Contrats facultatifs que porte la base ; tout le reste doit être exactement le schéma de cette version. */
function stepsOf(db) {
  const present = catalog(db);
  const definitions = name => step(name).statements.filter(sql => /^CREATE/iu.test(sql));
  const named = sql => /^CREATE\s+(?:UNIQUE\s+)?(?:TABLE|INDEX|TRIGGER|VIEW)\s+(\w+)/iu.exec(sql)[1];
  const found = contracts.filter(name => definitions(name).some(sql => name === 'facilitator-lock-v3' ? present.get(named(sql)) === sql : present.has(named(sql))));
  const names = plan(found);
  const expected = catalog(witness(names).shadow);
  const different = [...new Set([...expected.keys(), ...present.keys()])].filter(name => expected.get(name) !== present.get(name));
  if (different.length) {
    throw otherVersion(different);
  }
  return names;
}

function tablesOf(db) {
  return db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND sql IS NOT NULL AND (name NOT LIKE '%\\_fts\\_%' ESCAPE '\\') ORDER BY name").all()
    .map(({ name }) => name).filter(name => !rebuilt.has(name)).map(name => {
      const columns = db.prepare('SELECT name, type, pk FROM pragma_table_info(?)').all(name);
      const key = columns.filter(column => column.pk).toSorted((a, b) => a.pk - b.pk).map(column => column.name);
      return { name, columns: columns.map(({ name: column, type }) => ({ name: column, kind: name === 'sqlite_sequence' ? { name: 'TEXT', seq: 'INTEGER' }[column] : type, json: binaryJson.has(`${name}.${column}`) })),
        key: name === 'sqlite_sequence' ? ['name'] : key };
    });
}

const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
/** Lignes d’une table, chaque valeur du type que sa colonne annonce ; rien n’est réparé en silence. */
function* rowsOf(db, { name, columns, key }, widest) {
  if (!key.length) throw refusal(`La table ${name} n’a pas de clé.`);
  const wanted = columns.map(({ name: column, kind, json }) => json ? `CAST(json("${column}") AS BLOB)` : kind === 'TEXT' ? `CASE typeof("${column}") WHEN 'text' THEN CAST("${column}" AS BLOB) ELSE "${column}" END` : `"${column}"`);
  const statement = db.prepare(`SELECT ${wanted.join(', ')} FROM "${name}"${name === 'sqlite_sequence' ? " WHERE name NOT IN ('library_search_documents')" : ''} ORDER BY ${key.map(column => `"${column}" COLLATE BINARY`).join(', ')}`);
  statement.setReturnArrays(true);
  statement.setReadBigInts(true);
  for (const row of statement.iterate()) {
    let size = 0;
    for (const [index, { name: column, kind, json }] of columns.entries()) {
      const value = row[index];
      if (value === null) continue;
      const bytes = value instanceof Uint8Array;
      if (kind === 'TEXT' && bytes) {
        if (value.includes(0)) throw refusal(`Un texte de ${name}.${column} contient un caractère nul, que PostgreSQL refuse. Rien n’a été écrit.`);
        try { row[index] = decoder.decode(value); } catch { throw refusal(`Un texte de ${name}.${column} n’est pas de l’UTF-8 valable. Rien n’a été écrit.`); }
      } else if (!(json || kind === 'BLOB' ? bytes : kind === 'INTEGER' ? typeof value === 'bigint' : kind === 'REAL' && typeof value === 'number')) {
        throw refusal(`Une valeur de ${name}.${column} n’est pas du type ${kind}. Rien n’a été écrit.`);
      }
      size += bytes ? value.length : 8;
    }
    if (size > widest.bytes) widest.bytes = size;
    yield row;
  }
}

function same(value, read, kind) {
  if (value === null || read === null) return value === read;
  if (value instanceof Uint8Array) return Buffer.from(value.buffer, value.byteOffset, value.byteLength).toString('hex') === read.slice(2);
  return kind === 'REAL' ? Number(read) === value : String(value) === read;
}
const raw = { getTypeParser: () => value => value };
/** Relit les deux bases dans l’ordre de la clé, ligne contre ligne et valeur contre valeur. */
async function compare(client, db, table, widest) {
  const { name, columns, key } = table;
  const names = list => list.map(column => `"${column}"`).join(', ');
  const portion = Math.max(1, Math.min(2000, Math.floor((32 << 20) / (widest.bytes + 64))));
  await client.query(`DECLARE reprise NO SCROLL CURSOR FOR SELECT ${names(columns.map(column => column.name))} FROM "${name}" ORDER BY ${names(key)}`);
  const expected = rowsOf(db, table, { bytes: 0 });
  let read = 0;
  for (;;) {
    const { rows } = await client.query({ text: `FETCH ${portion} FROM reprise`, rowMode: 'array', types: raw });
    for (const row of rows) {
      const { value } = expected.next();
      const at = value ? columns.findIndex((column, index) => !same(value[index], row[index], column.kind)) : 0;
      if (at >= 0) throw refusal(`Écart dans ${name}, ligne ${read + 1}, colonne ${columns[at].name}. Rien n’a été écrit.`);
      read++;
    }
    if (rows.length < portion) break;
  }
  if (!expected.next().done) throw refusal(`Il manque des lignes dans ${name}. Rien n’a été écrit.`);
  await client.query('CLOSE reprise');
  return read;
}

/** Vide, ou installée pour cette même reprise et jamais servie : tout autre contenu appartient à quelqu’un. */
async function requireEmpty(client, names, tables) {
  const installed = await installedSteps(client);
  if (!installed.length) {
    const { rows: [{ total }] } = await client.query("SELECT count(*)::integer AS total FROM pg_class WHERE relnamespace = 'public'::regnamespace");
    if (total) throw refusal('La base PostgreSQL n’est pas vide : elle contient d’autres tables. Rien n’a été écrit.');
    return false;
  }
  const wrong = installed.map(({ name }) => name).toSorted().join() !== names.toSorted().join() || installed.some(({ name, digest }) => digest !== step(name).digest);
  if (wrong) throw refusal(`Le schéma PostgreSQL en place ne correspond pas à la base SQLite, qui demande : ${names.join(', ')}. Repartir d’une base PostgreSQL vide.`);
  const { rows: [{ epoch }] } = await client.query('SELECT epoch::integer FROM cv_service');
  if (epoch) throw refusal('Canevif a déjà servi cette base PostgreSQL : elle n’est pas vide. Rien n’a été écrit.');
  // Les seules lignes admises sont celles que pose l’installation.
  const planted = new Map();
  for (const name of names) for (const [, table] of step(name).sql.matchAll(/^INSERT INTO (\w+) /gmu)) planted.set(table, (planted.get(table) ?? 0) + 1);
  for (const { name } of tables) {
    const { rows: [{ total }] } = await client.query(`SELECT count(*)::integer AS total FROM "${name}"`);
    if (total > (planted.get(name) ?? 0)) throw refusal(`La base PostgreSQL n’est pas vide : ${name} contient déjà des lignes. Rien n’a été écrit.`);
  }
  return true;
}

const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'];
export async function importSqlite(location, { from, account, apply = false, report = () => {} }) {
  const left = readdirSync(tmpdir()).filter(name => name.startsWith('canevif-reprise-'));
  if (left.length) report(`Copies laissées par une reprise interrompue, à effacer de ${tmpdir()} : ${left.join(', ')}. Elles contiennent toute la base.`);
  const directory = mkdtempSync(join(tmpdir(), 'canevif-reprise-'));
  const erase = () => rmSync(directory, { recursive: true, force: true });
  // Interrompue, la reprise ne laisse pas derrière elle une copie de toute la base ; PostgreSQL annule de lui-même.
  let recorded = false;
  const interrupted = () => {
    erase();
    if (recorded) console.error(`Interrompu pendant l’enregistrement : il a pu aboutir. Relancer la commande : si elle répond que la base n’est pas vide, la reprise est faite, et visitor-link-key reste à copier à la main.`);
    process.exit(130);
  };
  for (const signal of signals) process.once(signal, interrupted);
  const started = performance.now();
  try {
    const { copy, unchanged } = await copied(from, directory);
    const db = openDatabase(copy);
    try {
      if (db.prepare('PRAGMA quick_check').all().some(row => row.quick_check !== 'ok') || db.prepare('PRAGMA foreign_key_check').get()) throw refusal('La base SQLite ne passe pas le contrôle d’intégrité.');
      // Le socle PostgreSQL contient toujours le classement du quiz ; une base qui n’a jamais activé l’option reçoit ses tables, vides, dans la copie.
      try { runTransaction(db, () => { db.exec(activityAudienceRankingSchema); initializeGuestQuizProofBundles(db); }); }
      catch (error) { throw Object.assign(otherVersion([]), { cause: error }); }
      const names = stepsOf(db);
      const tables = tablesOf(db);
      const result = await maintenance(location, client => inTransaction(client, async () => {
        await client.query('SET LOCAL statement_timeout = 0');
        if (!await requireEmpty(client, names, tables)) for (const name of names) await installStep(client, name);
        const { rows: links } = await client.query("SELECT conrelid::regclass::text AS owner, quote_ident(conname) AS name, pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE contype = 'f' AND connamespace = 'public'::regnamespace");
        for (const { owner, name } of links) await client.query(`ALTER TABLE ${owner} DROP CONSTRAINT ${name}`);
        // Les déclencheurs ont déjà fait leur travail dans SQLite : les rejouer compterait deux fois.
        for (const { name } of tables) await client.query(`ALTER TABLE "${name}" DISABLE TRIGGER USER; DELETE FROM "${name}"`);
        await client.query('DELETE FROM library_search_state');
        let rows = 0;
        for (const table of tables) {
          table.widest = { bytes: 0 };
          table.rows = await copyInto(client, table.name, table.columns.map(column => column.name), rowsOf(db, table, table.widest));
          rows += table.rows;
        }
        report(`Lignes copiées : ${count.format(rows)}, dans ${tables.filter(table => table.rows).length} tables.`);
        for (const { owner, name, definition } of links) await client.query(`ALTER TABLE ${owner} ADD CONSTRAINT ${name} ${definition}`);
        for (const { name } of tables) await client.query(`ALTER TABLE "${name}" ENABLE TRIGGER USER`);
        await client.query('SET CONSTRAINTS ALL IMMEDIATE');
        for (const table of tables) if (await compare(client, db, table, table.widest) !== table.rows) throw refusal(`Nombre de lignes différent dans ${table.name}. Rien n’a été écrit.`);
        await grant(client, account);
        await client.query('ANALYZE');
        const { rows: [files] } = await client.query('SELECT count(*)::integer AS total, coalesce(sum(octet_length(bytes)), 0)::float8 AS bytes FROM board_attachment_blobs');
        if (!await unchanged()) throw refusal('La base SQLite d’origine a changé pendant la reprise : arrêter Canevif, puis recommencer. Rien n’a été écrit.');
        return { rows, tables: Object.fromEntries(tables.map(table => [table.name, table.rows])), files, steps: names };
      }, () => { recorded = apply; return apply; }));
      report(`Comparées une à une, sans écart. Fichiers joints : ${count.format(result.files.total)}, ${count.format(Math.round(result.files.bytes / 1024))} Kio.`);
      if (apply) keepLinkKey(resolve(from), location, report);
      report(apply ? `Reprise enregistrée en ${Math.round((performance.now() - started) / 1000)} s. L’original n’a pas changé : le garder.` : `Essai à blanc réussi en ${Math.round((performance.now() - started) / 1000)} s ; rien n’a été écrit. Ajouter --apply pour reprendre.`);
      report('La recherche se reconstruit au premier démarrage de Canevif.');
      return { ...result, applied: apply };
    } finally { db.close(); }
  } finally { for (const signal of signals) process.off(signal, interrupted); erase(); }
}

/** La clé des liens visiteurs vit hors de la base : sans elle, les liens déjà donnés marchent mais leur adresse ne se réaffiche plus. */
function keepLinkKey(source, location, report) {
  const path = `${source}.visitor-link-key`;
  if (!existsSync(path)) return;
  if (!location.files) { report('À copier aussi dans le dossier « files » du service, sous le nom visitor-link-key : la clé des liens visiteurs, à côté de la base SQLite.'); return; }
  const target = join(location.files, 'visitor-link-key');
  if (existsSync(target)) report(readFileSync(target).equals(readFileSync(path)) ? 'Clé des liens visiteurs déjà en place.' : 'Une autre clé des liens visiteurs est déjà en place : elle n’a pas été remplacée.');
  else { copyFileSync(path, target, constants.COPYFILE_EXCL); report('Clé des liens visiteurs copiée.'); }
}
