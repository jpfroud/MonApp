/**
 * Le schéma PostgreSQL figé (schema/). Chaque étape porte deux fichiers produits ensemble par scripts/postgres-schema.mjs :
 * — `<nom>.sql`, ce que PostgreSQL reçoit ;
 * — `<nom>.sqlite.json`, la même étape dite à SQLite. Une base SQLite vide, en mémoire, répond ainsi aux questions du serveur sur le
 *   schéma, juge la syntaxe et nomme les colonnes. Aucune ligne n’y entre jamais.
 * Une étape publiée ne change plus : une évolution s’ajoute dans une étape de plus. La table cv_schema dit lesquelles sont installées.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { openScratchDatabase } from '../database.mjs';
import { Schema, translate } from './dialect.mjs';
import { Footprints } from './footprint.mjs';

/** À installer partout, dans cet ordre. */
export const migrations = ['0001-socle', '0003-secrets-et-limites'];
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

const refusal = message => Object.assign(new Error(message), { code: 'postgres_schema_incompatible' });
/** `installed` : lignes de cv_schema. Servir une base d’une autre version écrirait des données que l’une des deux comprend mal. */
export function requireInstalled(installed) {
  for (const { name, digest } of installed) {
    if (![...migrations, ...contracts].includes(name)) throw refusal(`La base PostgreSQL porte l’étape « ${name} », inconnue de cette version de Canevif. Utiliser une version au moins aussi récente.`);
    if (digest !== step(name).digest) throw refusal(`L’étape « ${name} » de la base PostgreSQL diffère de celle de cette version de Canevif.`);
  }
  const missing = migrations.filter(name => !installed.some(item => item.name === name));
  if (missing.length) throw refusal(`Le schéma PostgreSQL n’est pas à jour (${missing.join(', ')}). Lancer d’abord : node server/postgres/manage.mjs migrate.`);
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
