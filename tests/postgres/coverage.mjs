/** Lignes de server/ jouées par la suite, toutes parties réunies : node tests/postgres/coverage.mjs <dossier des .lcov>. */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const [folder] = process.argv.slice(2);
const reports = readdirSync(folder, { recursive: true }).filter(name => name.endsWith('.lcov'));
if (!reports.length) throw new Error(`Aucune mesure dans ${folder}`);
const files = new Map();
for (const report of reports) for (const block of readFileSync(join(folder, report), 'utf8').split('end_of_record')) {
  const name = /^SF:(.+)$/mu.exec(block)?.[1];
  if (!name) continue;
  const lines = files.get(name) ?? files.set(name, new Map()).get(name);
  for (const [, line, count] of block.matchAll(/^DA:(\d+),(\d+)/gmu)) lines.set(line, lines.get(line) || Number(count) > 0);
}
const totals = [...files].map(([name, lines]) => ({ name, total: lines.size, played: [...lines.values()].filter(Boolean).length }));
const rate = ({ played, total }) => `${(100 * played / total).toFixed(1)} %`;
const all = totals.reduce((sum, item) => ({ played: sum.played + item.played, total: sum.total + item.total }), { played: 0, total: 0 });
console.log(`Lignes de server/ jouées : ${rate(all)} (${all.played} sur ${all.total}, ${files.size} fichiers, ${reports.length} mesures).`);
for (const item of totals.filter(({ total }) => total).sort((a, b) => a.played / a.total - b.played / b.total).slice(0, 15)) console.log(`  ${rate(item).padStart(7)}  ${item.name}`);
