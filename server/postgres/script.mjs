/** Traduit en PostgreSQL le contenu du catalogue d’une base SQLite. Sert à figer le schéma (scripts/postgres-schema.mjs) et au pont des essais. */
import { Schema, translate } from './dialect.mjs';
import { catalogSql, temporaryGuard } from './frozen.mjs';

const literal = value => value === null ? 'NULL' : typeof value === 'number' ? String(value) : `'${String(value).replaceAll("'", "''")}'`;
/** `skipped` : noms déjà installés par une étape précédente. Les lignes de départ, comme les marques de migration, suivent leurs tables. */
export function scriptOf(shadow, schema, temporary = [], skipped = new Set()) {
  const objects = shadow.prepare(catalogSql).all().filter(item => !skipped.has(item.name));
  const of = type => objects.filter(item => item.type === type);
  const links = [];
  const out = [];
  for (const { sql } of of('table')) { const result = translate(sql, { schema: new Schema(schema) }); out.push(...result.statements); links.push(...result.links); }
  for (const { name } of of('table')) {
    if (/_fts$/u.test(name)) continue;
    for (const row of shadow.prepare(`SELECT * FROM "${name}"`).all()) {
      out.push(translate(`INSERT INTO "${name}" (${Object.keys(row).map(column => `"${column}"`).join(', ')}) VALUES (${Object.values(row).map(literal).join(', ')})`, { schema }).statements[0]);
    }
  }
  for (const { sql } of of('index')) out.push(...translate(sql, { schema }).statements);
  out.push(...links.filter(({ target }) => schema.tables.has(target.toLowerCase())).map(({ sql }) => sql));
  for (const type of ['view', 'trigger']) for (const { sql } of of(type)) out.push(...translate(sql, { schema: new Schema(schema) }).statements);
  for (const { sql } of temporary) out.push(...translate(sql, { schema, temporary: temporaryGuard }).statements);
  return out;
}
