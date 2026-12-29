/**
 * Le schéma PostgreSQL figé (schema/). Chaque étape porte deux fichiers produits ensemble par scripts/postgres-schema.mjs :
 * — `<nom>.sql`, ce que PostgreSQL reçoit ;
 * — `<nom>.sqlite.json`, la même étape dite à SQLite. Une base SQLite vide, en mémoire, répond ainsi aux questions du serveur sur le
 *   schéma, juge la syntaxe et nomme les colonnes. Aucune ligne n’y entre jamais.
 * Une étape publiée ne change plus : une évolution s’ajoute dans une étape de plus. La table cv_schema dit si le socle et les contrats sont
 * installés, cv_steps les étapes suivantes (pods.sql).
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { openScratchDatabase } from '../database.mjs';
import { Schema, translate } from './dialect.mjs';
import { Footprints } from './footprint.mjs';

/** À installer partout, dans cet ordre. */
export const migrations = ['0001-socle', '0002-pods', '0003-secrets-et-limites', '0004-ateliers', '0005-places', '0006-historique-visiteurs', '0007-regles-des-membres'];
/**
 * Étapes déclarées additives : la version précédente lit, écrit et redémarre comme avant une fois l’étape posée ; elle s’installe donc pendant
 * qu’elle sert. `beyondAdding` (additive.mjs) vérifie leur texte.
 */
export const additive = ['0002-pods', '0003-secrets-et-limites', '0004-ateliers', '0005-places', '0006-historique-visiteurs', '0007-regles-des-membres'];
/** Contrats facultatifs : chacun ouvre une fonction, et ne s’installe que sur décision ou parce que la base l’a déjà. */
export const contracts = ['organization-sso', 'visitor-history-v13', 'facilitator-lock-v3', 'sticky-reaction-counters', 'sticky-reaction-compensation',
  'workspace-administration', 'visitor-options', 'space-openings', 'application-administration'];
const needs = { 'sticky-reaction-compensation': 'sticky-reaction-counters', 'visitor-options': 'workspace-administration',
  'space-openings': 'visitor-options', 'application-administration': 'space-openings' };

const folder = new URL('./schema/', import.meta.url);
const steps = new Map();
export function step(name) {
  if (!steps.has(name)) {
    const sql = readFileSync(new URL(`${name}.sql`, folder), 'utf8');
    steps.set(name, { name, sql, digest: createHash('sha256').update(sql).digest('hex'), ...JSON.parse(readFileSync(new URL(`${name}.sqlite.json`, folder), 'utf8')) });
  }
  return steps.get(name);
}

/** Étapes à installer pour ces contrats, dans l’ordre, avec celles dont ils dépendent. */
export function plan(wanted = []) {
  const chosen = new Set();
  for (let name of wanted) {
    if (!contracts.includes(name)) throw new Error(`Contrat inconnu : ${name}. Possibles : ${contracts.join(', ')}.`);
    for (; name; name = needs[name]) chosen.add(name);
  }
  return [...migrations, ...contracts.filter(name => chosen.has(name))];
}

/**
 * Marque posée dans cv_schema avec la première colonne ajoutée à une table existante. Les versions d’avant cette marque lisent « * » : une colonne
 * de plus décalerait ce qu’elles lisent, un rôle compris. Elles ne connaissent pas ce nom, et refusent donc de démarrer.
 */
export const namedColumns = 'colonnes-nommees';
const refusal = message => Object.assign(new Error(message), { code: 'postgres_schema_incompatible' });
/** Étapes installées, dans l’ordre de ce fichier : le socle et les contrats, puis ce que cv_steps ajoute, s’il existe. */
export const installedSql = { kept: 'SELECT name, digest, NULL AS needs FROM cv_schema ORDER BY rank', later: 'SELECT name, digest, needs FROM cv_steps ORDER BY rank',
  hasLater: "SELECT to_regclass('public.cv_steps') IS NOT NULL AS present" };
const order = [...migrations, ...contracts];
export const inOrder = steps => steps.toSorted((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
/**
 * `installed` : lignes de cv_schema et de cv_steps. Une étape venue d’une version plus récente ne gêne pas si elle n’a fait qu’ajouter, ce que
 * dit son `needs` ; tout autre écart est refusé : les deux versions écriraient des données que l’une des deux comprend mal. Rend les étapes connues.
 */
export function requireInstalled(installed) {
  const known = installed.filter(({ name, needs }) => name !== namedColumns && (order.includes(name) || !needs || !migrations.includes(needs)));
  for (const { name, digest } of known) {
    if (!order.includes(name)) throw refusal(`La base PostgreSQL porte l’étape « ${name} », inconnue de cette version de Canevif. Utiliser une version au moins aussi récente.`);
    if (digest !== step(name).digest) throw refusal(`L’étape « ${name} » de la base PostgreSQL diffère de celle de cette version de Canevif.`);
  }
  const missing = migrations.filter(name => !installed.some(item => item.name === name));
  if (missing.length) throw refusal(`Le schéma PostgreSQL n’est pas à jour (${missing.join(', ')}). Lancer d’abord : node server/postgres/manage.mjs migrate.`);
  return known;
}

export const catalogSql = "SELECT type, name, tbl_name, sql FROM sqlite_schema WHERE sql IS NOT NULL AND name <> 'sqlite_sequence' AND name NOT LIKE '%\\_fts\\_%' ESCAPE '\\'";
/** Ce que la traduction sait des tables et des vues d’une base SQLite. */
export function schemaOf(shadow) {
  const schema = new Schema();
  for (const type of ['table', 'view']) for (const { sql } of shadow.prepare(`${catalogSql} AND type = '${type}'`).all()) translate(sql, { schema });
  return schema;
}
export function footprintsOf(shadow, temporary) {
  return new Footprints([...shadow.prepare(catalogSql).all(), ...temporary.map(({ name, sql }) => ({ type: 'trigger', name, tbl_name: /\bON\s+(?:main\.)?(\w+)/iu.exec(sql)[1], sql }))]);
}
/** Un déclencheur temporaire de SQLite ne vaut que pour sa connexion : dans PostgreSQL, un réglage de session l’allume. */
export const temporaryGuard = name => `position(${`',${name},'`} in coalesce(current_setting('cv.temps', true), '')) > 0`;

const witnesses = new Map(); // Par suite d’étapes : une seule base vide par fil, jamais modifiée.
export function witness(names) {
  const key = names.join();
  if (!witnesses.has(key)) {
    const shadow = openScratchDatabase();
    shadow.exec('PRAGMA foreign_keys = OFF');
    for (const name of names) for (const sql of step(name).statements) shadow.exec(sql);
    witnesses.set(key, { shadow, schema: schemaOf(shadow), cache: new Map(), temporary: names.flatMap(name => step(name).temporary ?? []) });
  }
  return witnesses.get(key);
}
