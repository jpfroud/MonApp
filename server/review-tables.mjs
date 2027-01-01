/**
 * Pour l’exploitation, sans rien changer : les tableaux de cellules dont des réglages ajoutés par la 1.0.6 (choix, vues, mots mis en forme)
 * viennent d’un visiteur et datent d’avant cette version. Aucune page ne les proposait alors : les faire relire par le propriétaire du tableau.
 *   node server/review-tables.mjs [--db adresse] [--jusqu-a 2026-12-29T18:00:00Z]
 * `--jusqu-a` : la fin du remplacement, quand l’ancienne version a servi un moment après l’étape de la base.
 */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { openDatabase } from './database.mjs';
import { stopOnFormerSettings } from './former-name.mjs';
import { isTableExtra, readTableExtras } from './table-extras.mjs';

/** Étape de la base installée avec la 1.0.6 : sa date est celle de la mise à jour. */
const upgrade = '0007-regles-des-membres';

export function reviewTables(address, until) {
  const db = openDatabase(address, { readOnly: true });
  try {
    const installed = db.installedAt(upgrade);
    if (!installed) throw new Error('This database has not received version 1.0.6 yet.');
    const before = until ?? installed;
    const written = db.prepare(`SELECT board_id, object_id, payload, created_at FROM board_visitor_operations
      WHERE created_at < ? AND instr(payload, '"points"') > 0 ORDER BY board_id, revision`);
    const current = db.prepare('SELECT payload FROM board_objects WHERE board_id = ? AND id = ? AND deleted = 0');
    const found = new Map();
    const block = points => JSON.stringify((points ?? []).filter(isTableExtra).map(({ x, y }) => [x, y]).toSorted((a, b) => a[0] - b[0]));
    for (const row of written.iterate(before)) {
      const { operation, ...rest } = JSON.parse(row.payload);
      const { patch, object } = operation ?? rest;
      const points = (patch ?? object)?.points;
      if (Array.isArray(points) && points.some(isTableExtra)) found.set(`${row.board_id} ${row.object_id}`, { boardId: row.board_id, objectId: row.object_id, at: row.created_at, block: block(points) });
    }
    return [...found.values()].flatMap(({ block: sent, ...entry }) => {
      const table = JSON.parse(current.get(entry.boardId, entry.objectId)?.payload ?? 'null');
      if (table?.type !== 'table' || !table.points?.some(isTableExtra)) return [];
      const links = (readTableExtras(table.points).extras?.w ?? []).some(([, , , runs]) => runs.some(run => run.length > 4));
      return [{ ...entry, unchanged: block(table.points) === sent, links }];
    });
  } finally { db.close(); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  stopOnFormerSettings();
  try {
    const { values } = parseArgs({ options: { db: { type: 'string' }, 'jusqu-a': { type: 'string' }, until: { type: 'string' } } });
    const date = values.until ?? values['jusqu-a'];
    const until = date === undefined ? undefined : new Date(date);
    if (until && !Number.isFinite(until.valueOf())) throw new Error('--until needs a date, for example 2026-12-29T18:00:00Z.');
    const address = values.db ?? process.env.CANEVIF_DB;
    if (!address) throw new Error('Give the database: CANEVIF_DB or --db.');
    const tables = reviewTables(address, until?.toISOString());
    for (const { boardId, objectId, at, unchanged, links } of tables) console.log([boardId, objectId, at, unchanged ? 'unchanged' : 'changed since', links && 'with a link'].filter(Boolean).join('\t'));
    console.log(`Cell tables to review: ${tables.length}.`);
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
