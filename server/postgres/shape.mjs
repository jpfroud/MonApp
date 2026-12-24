/**
 * Ce que la base contient vraiment, comparé aux fichiers du schéma. L’étiquette de cv_schema dit ce qui a été installé, pas ce qui reste :
 * un déclencheur coupé pour une maintenance, ou oublié par une restauration partielle, laisserait passer ce qu’il refusait.
 */
import { step } from './frozen.mjs';

const routine = /^CREATE FUNCTION (\w+)\([\s\S]*?(\$\w*\$)([\s\S]*?)\2/gmu;
const events = /^CREATE (?:OR REPLACE )?(?:CONSTRAINT )?TRIGGER (\w+) [^;]*? ON (\w+) [^;]*?EXECUTE FUNCTION (\w+)\(|^SELECT cv_drop_trigger\('(\w+)'/gmu;
const link = /^ALTER TABLE (\w+) ADD FOREIGN KEY/gmu;
const index = /^CREATE (?:UNIQUE )?INDEX (\w+)/gmu;

function expected(names) {
  const triggers = new Map();
  const routines = new Map();
  const links = new Map();
  const indexes = new Set();
  for (const { sql } of names.map(step)) {
    for (const [, name, table, called, dropped] of sql.matchAll(events)) {
      if (dropped) { for (const [key, item] of triggers) if (item.name === dropped) { triggers.delete(key); routines.delete(item.called); } }
      else triggers.set(`${name} ON ${table}`, { name, called });
    }
    for (const [, name, , body] of sql.matchAll(routine)) routines.set(name, [...routines.get(name) ?? [], body]);
    for (const [, table] of sql.matchAll(link)) links.set(table, (links.get(table) ?? 0) + 1);
    for (const [, name] of sql.matchAll(index)) indexes.add(name);
  }
  return { triggers, routines, links, indexes };
}

export const shapeSql = `SELECT 'trigger' AS kind, tgname || ' ON ' || c.relname AS name, p.proname::text AS detail, tgenabled = 'O' AS sound
    FROM pg_trigger JOIN pg_class c ON c.oid = tgrelid JOIN pg_proc p ON p.oid = tgfoid WHERE c.relnamespace = 'public'::regnamespace AND NOT tgisinternal
  UNION ALL SELECT 'routine', proname::text, prosrc, true FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND prokind = 'f'
  UNION ALL SELECT 'link', c.relname::text, conname::text, convalidated FROM pg_constraint JOIN pg_class c ON c.oid = conrelid WHERE connamespace = 'public'::regnamespace AND contype IN ('f', 'c')
    AND (contype = 'f' OR NOT convalidated)
  UNION ALL SELECT 'internal', c.relname::text, tgname::text, tgenabled = 'O' FROM pg_trigger JOIN pg_class c ON c.oid = tgrelid WHERE c.relnamespace = 'public'::regnamespace AND tgisinternal AND tgenabled <> 'O'
  UNION ALL SELECT 'index', c.relname::text, '', indisvalid FROM pg_index JOIN pg_class c ON c.oid = indexrelid WHERE c.relnamespace = 'public'::regnamespace`;

/** `found` : lignes de shapeSql, en tableaux. Une chose en trop n’est pas refusée ; une chose qui manque, coupée ou différente, l’est. */
export function requireWhole(names, found) {
  const { triggers, routines, links, indexes } = expected(names);
  const of = wanted => found.filter(([kind]) => kind === wanted);
  const wrong = [];
  const present = new Map(of('trigger').map(([, name, called, sound]) => [name, { called, sound }]));
  for (const [name, { called }] of triggers) if (!present.get(name)?.sound || present.get(name).called !== called) wrong.push(`déclencheur ${name}`);
  for (const [name, bodies] of routines) {
    const real = of('routine').filter(([, item]) => item === name).map(([, , body]) => body);
    if (bodies.some(body => !real.includes(body))) wrong.push(`fonction ${name}`);
  }
  for (const [table, count] of links) if (of('link').filter(([, item, , sound]) => item === table && sound).length < count) wrong.push(`clé étrangère de ${table}`);
  for (const [kind, table, name, sound] of found) if (kind === 'internal' || kind === 'link' && !sound) wrong.push(`contrainte ${name} de ${table}`);
  const valid = new Set(of('index').filter(([, , , sound]) => sound).map(([, name]) => name));
  for (const name of indexes) if (!valid.has(name)) wrong.push(`index ${name}`);
  if (wrong.length) {
    throw Object.assign(new Error(`La base PostgreSQL a perdu des protections de son schéma : ${wrong.slice(0, 5).join(', ')}${wrong.length > 5 ? ` et ${wrong.length - 5} autres` : ''}. Canevif ne la sert pas ainsi. Voir docs/operations/postgresql.md.`),
      { code: 'postgres_schema_incomplete' });
  }
}
