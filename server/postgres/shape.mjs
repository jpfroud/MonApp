/**
 * Ce que la base contient vraiment, comparé aux fichiers du schéma. L’étiquette de cv_schema dit ce qui a été installé, pas ce qui reste :
 * un déclencheur coupé pour une maintenance, ou oublié par une restauration partielle, laisserait passer ce qu’il refusait.
 */
import { lateConstraint, leftBy } from './additive.mjs';
import { contracts, step } from './frozen.mjs';

const routine = /^CREATE FUNCTION (\w+)\([\s\S]*?(\$\w*\$)([\s\S]*?)\2/gmu;
const events = /^CREATE (?:OR REPLACE )?(?:CONSTRAINT )?TRIGGER (\w+) [^;]*? ON (\w+) [^;]*?EXECUTE FUNCTION (\w+)\(|^SELECT cv_drop_trigger\('(\w+)'/gmu;
/** Moment, évènements, colonnes, condition et arguments d’un déclencheur, lus de la même façon dans nos fichiers et dans pg_get_triggerdef. */
const definition = /TRIGGER \w+ (BEFORE|AFTER|INSTEAD OF) ([\s\S]+?) ON (?:public\.)?\w+ ([\s\S]*?)EXECUTE FUNCTION (?:public\.)?(\w+)\(([^)]*)\)/u;
function described(text) {
  const [, moment, when, scope, called, given] = definition.exec(text) ?? [];
  const parts = when?.split(' OR ').map(event => event.replace(/^UPDATE OF (.*)$/su, (_, columns) => `UPDATE OF ${columns.split(',').map(item => item.trim()).sort().join()}`)).sort();
  return { called, form: [moment, parts?.join(' OR '), scope?.replace(/\s+/gu, ' ').trim(), given].join(' | ') };
}
const link = /^ALTER TABLE (\w+) ADD FOREIGN KEY/gmu;
const table = /^CREATE TABLE (\w+) \((.*)\);$/gmu;
const index = /^CREATE (?:UNIQUE )?INDEX (\w+)/gmu;

/** Les règles d’une table, comptées dans son texte sans ses chaînes ; PostgreSQL range à part chaque CHECK, clé et unicité. */
const rules = { c: /\bCHECK \(/gu, u: /\bUNIQUE\b/gu, p: /\bPRIMARY KEY\b/gu };
const ruleNames = { c: 'contrôle', u: 'unicité', p: 'clé primaire' };
/** « nom type NOT NULL », entre deux virgules : aucune autre parenthèse ne précède l’obligation. */
const obligatory = /(?:^|, )(\w+) [\w ]*?(?:DEFAULT [^(),]*(?:\([^()]*\))?[^(),]*?)?\bNOT NULL\b/gu;

function expected(names) {
  const triggers = new Map();
  const routines = new Map();
  const links = new Map();
  const indexes = new Set();
  const counts = new Map();
  const columns = new Set();
  const named = new Map();
  const present = new Set();
  for (const { sql } of names.map(step)) {
    for (const [text, name, table, , dropped] of sql.matchAll(events)) {
      if (dropped) { for (const [key, item] of triggers) if (item.name === dropped) { triggers.delete(key); routines.delete(item.called); } }
      else triggers.set(`${name} ON ${table}`, { name, ...described(sql.slice(sql.indexOf(text)).split(';', 1)[0]) });
    }
    for (const [, name, , body] of sql.matchAll(routine)) routines.set(name, [...routines.get(name) ?? [], body]);
    for (const [, table] of sql.matchAll(link)) links.set(table, (links.get(table) ?? 0) + 1);
    for (const [, name] of sql.matchAll(index)) indexes.add(name);
    for (const [, name, text] of sql.matchAll(table)) {
      const plain = text.replace(/'(?:[^']|'')*'/gu, "''");
      for (const [kind, pattern] of Object.entries(rules)) counts.set(`${kind} ${name}`, plain.match(pattern)?.length ?? 0);
      for (const [, column] of plain.matchAll(obligatory)) columns.add(`${name}.${column}`);
    }
  }
  const left = leftBy(names.map(name => step(name).sql));
  for (const { table: on, name } of left.constraints) named.set(name, on);
  for (const { name } of left.indexes) indexes.add(name);
  for (const { table: on, name, obligatory: required } of left.columns) { present.add(`${on}.${name}`); if (required) columns.add(`${on}.${name}`); }
  return { triggers, routines, links, indexes, counts, columns, named, added: present };
}

export const shapeSql = `SELECT 'trigger' AS kind, tgname || ' ON ' || c.relname AS name, pg_get_triggerdef(pg_trigger.oid) AS detail, tgenabled = 'O' AS sound
    FROM pg_trigger JOIN pg_class c ON c.oid = tgrelid WHERE c.relnamespace = 'public'::regnamespace AND NOT tgisinternal
  UNION ALL SELECT 'routine', proname::text, prosrc, true FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND prokind = 'f'
  UNION ALL SELECT 'link', c.relname::text, conname::text, convalidated FROM pg_constraint JOIN pg_class c ON c.oid = conrelid WHERE connamespace = 'public'::regnamespace AND contype IN ('f', 'c')
    AND (contype = 'f' OR NOT convalidated) AND conname !~ '${lateConstraint.source}'
  UNION ALL SELECT 'late', c.relname::text, conname::text, convalidated FROM pg_constraint JOIN pg_class c ON c.oid = conrelid WHERE connamespace = 'public'::regnamespace AND conname ~ '${lateConstraint.source}'
  UNION ALL SELECT 'internal', c.relname::text, tgname::text, tgenabled = 'O' FROM pg_trigger JOIN pg_class c ON c.oid = tgrelid WHERE c.relnamespace = 'public'::regnamespace AND tgisinternal AND tgenabled <> 'O'
  UNION ALL SELECT 'count', contype::text || ' ' || c.relname, count(*)::text, true FROM pg_constraint JOIN pg_class c ON c.oid = conrelid
    WHERE connamespace = 'public'::regnamespace AND contype IN ('c', 'u', 'p') AND conname !~ '${lateConstraint.source}' GROUP BY contype, c.relname
  UNION ALL SELECT 'column', c.relname || '.' || attname, '', true FROM pg_attribute JOIN pg_class c ON c.oid = attrelid
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND attnum > 0 AND attnotnull AND NOT attisdropped
  UNION ALL SELECT 'present', c.relname || '.' || attname, '', true FROM pg_attribute JOIN pg_class c ON c.oid = attrelid
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND attnum > 0 AND NOT attisdropped
  UNION ALL SELECT 'index', c.relname::text, '', indisvalid FROM pg_index JOIN pg_class c ON c.oid = indexrelid WHERE c.relnamespace = 'public'::regnamespace`;

/**
 * `found` : lignes de shapeSql, en tableaux. Une chose qui manque, coupée ou différente, est refusée ; une chose en trop ne l’est que si elle
 * vient d’un contrat connu : sans son étiquette, ses règles passeraient pour absentes. `complete` faux : index et contraintes qui s’achèvent après
 * l’étape (additive.mjs) peuvent manquer encore.
 */
export function requireWhole(names, found, { complete = true } = {}) {
  const { triggers, routines, links, indexes, counts, columns, named, added } = expected(names);
  const of = wanted => found.filter(([kind]) => kind === wanted);
  const wrong = [];
  const present = new Map(of('trigger').map(([, name, text, sound]) => [name, { ...described(text), sound }]));
  for (const [name, { called, form }] of triggers) if (!present.get(name)?.sound || present.get(name).called !== called || present.get(name).form !== form) wrong.push(`déclencheur ${name}`);
  for (const [name, bodies] of routines) {
    const real = of('routine').filter(([, item]) => item === name).map(([, , body]) => body);
    if (bodies.some(body => !real.includes(body))) wrong.push(`fonction ${name}`);
  }
  for (const [table, count] of links) if (of('link').filter(([, item, , sound]) => item === table && sound).length < count) wrong.push(`clé étrangère de ${table}`);
  for (const [kind, table, name, sound] of found) if (kind === 'internal' || kind === 'link' && !sound) wrong.push(`contrainte ${name} de ${table}`);
  // Une contrainte d’une étape plus récente ne regarde pas cette version, validée ou non.
  const late = new Map(of('late').map(([, table, name, sound]) => [name, { table, sound }]));
  for (const [name, table] of named) if (late.get(name)?.table !== table || complete && !late.get(name).sound) wrong.push(`contrainte ${name}`);
  const real = new Map(of('count').map(([, name, count]) => [name, Number(count)]));
  for (const [name, count] of counts) if ((real.get(name) ?? 0) < count) wrong.push(`${ruleNames[name[0]]} de ${name.slice(2)}`);
  const required = new Set(of('column').map(([, name]) => name));
  for (const name of columns) if (!required.has(name)) wrong.push(`colonne obligatoire ${name}`);
  const there = new Set(of('present').map(([, name]) => name));
  for (const name of added) if (!there.has(name)) wrong.push(`colonne ${name}`);
  for (const contract of contracts) {
    if (names.includes(contract)) continue;
    const own = expected([contract]);
    if ([...own.triggers].some(([name, { called }]) => !triggers.has(name) && present.get(name)?.called === called)
      || [...own.counts.keys()].some(name => !counts.has(name) && real.has(name))) wrong.push(`étiquette de ${contract}`);
  }
  const valid = new Set(of('index').filter(([, , , sound]) => sound).map(([, name]) => name));
  const later = new Set(complete ? [] : leftBy(names.map(name => step(name).sql)).indexes.map(({ name }) => name));
  for (const name of indexes) if (!valid.has(name) && !later.has(name)) wrong.push(`index ${name}`);
  if (wrong.length) {
    throw Object.assign(new Error(`La base PostgreSQL a perdu des protections de son schéma : ${wrong.slice(0, 5).join(', ')}${wrong.length > 5 ? ` et ${wrong.length - 5} autres` : ''}. Canevif ne la sert pas ainsi. Voir docs/operations/postgresql.md.`),
      { code: 'postgres_schema_incomplete' });
  }
}
