/**
 * Résume les résultats TAP de run.sh : totaux, écarts attendus (ecarts.mjs), puis échecs regroupés par cause.
 * Sort en erreur pour un échec hors de la liste, et pour un essai de la liste qui passe : elle doit rester vraie.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { gaps } from './ecarts.mjs';

const [folder, ...files] = process.argv.slice(2);
const wanted = new Set(files.map(file => `${file.includes('postgres/service/') ? 'service-' : ''}${basename(file, '.test.mjs')}`));
const totals = { tests: 0, pass: 0, fail: 0, skipped: 0, cancelled: 0 };
const causes = new Map();
const failures = [];
const expected = [];
const outdated = [];
const cut = [];
/** Les essais d’un groupe viennent avant la ligne du groupe : sans eux, le rapport ne dirait ni lequel échoue, ni pourquoi. */
function within(text, name) {
  const [, group = ''] = text.split(`\n# Subtest: ${name}\n`);
  return group.split(/^(?=(?:not )?ok )/mu)[0].split(/^(?= {4}(?:not ok |ok |# Subtest))/mu).filter(part => part.startsWith('    not ok '))
    .map(part => part.replace(/^    not ok \d+ - (.*)\n([^]*?^ *error: )(\|-\n +|['"]?)/mu, (_, inner, head, open) => `${head}${open}${inner} : `)).join('');
}
const ending = (file, text) => cut.push(`${file.slice(0, -4)} :\n${text.split('\n').slice(-40).join('\n').slice(-4000)}`);
for (const file of readdirSync(folder).filter(item => item.endsWith('.tap') && wanted.has(item.slice(0, -4)))) {
  const text = readFileSync(join(folder, file), 'utf8');
  const found = Object.fromEntries([...text.matchAll(/^# (tests|pass|fail|skipped|cancelled) (\d+)$/gmu)].map(([, key, value]) => [key, Number(value)]));
  if (!found.tests) { ending(file, text); failures.push([file, '(fichier interrompu)', 'fichier interrompu ou trop long']); totals.fail++; continue; }
  for (const key of Object.keys(totals)) totals[key] += found[key] ?? 0;
  for (const block of text.split(/^(?=not ok )/mu).slice(1)) {
    const name = /^not ok \d+ - (.*)/u.exec(block)?.[1];
    const errors = [...(within(text, name) + block.split(/^ok /mu)[0]).matchAll(/^ *error: (?:'(.*)'|"(.*)"|\|-\n((?: +.*\n){1,12}))/gmu)].map(match => (match[1] ?? match[2] ?? match[3]).trim().replace(/\s+/gu, ' ')).filter(item => !/subtests? failed/u.test(item));
    // Un essai de la liste qui échoue pour une autre raison que la sienne compte comme un échec.
    const { reason: known, sign } = gaps[file.slice(0, -4)]?.[name] ?? {};
    if (known && sign.test(block)) expected.push([file, name, known]);
    else {
      failures.push([file, name, errors[0] ?? '?']);
      if (name?.endsWith('.test.mjs')) ending(file, text); // Le processus a échoué, pas un essai : seule sa sortie dit pourquoi.
    }
  }
  for (const name of Object.keys(gaps[file.slice(0, -4)] ?? {})) if (![...expected, ...failures].some(item => item[0] === file && item[1] === name)) outdated.push(`${file.slice(0, -4)} : ${name}`);
}
for (const [file, name, cause] of failures) {
  const key = cause.replace(/\b[0-9a-f-]{20,}\b|\d{4,}/gu, '…').slice(0, 260);
  causes.set(key, [...causes.get(key) ?? [], `${file.slice(0, -4)} : ${name}`]);
}
console.log(Object.entries(totals).map(([key, value]) => `${key} ${value}`).join(', '));
if (expected.length) console.log(`\n${expected.length} écarts attendus :\n    ${Object.entries(Object.groupBy(expected, item => item[2])).map(([reason, list]) => `${list.length} × ${reason}`).join('\n    ')}`);
if (outdated.length) console.log(`\nÀ retirer de ecarts.mjs, l’essai passe ou n’existe plus :\n    ${outdated.join('\n    ')}`);
for (const [cause, list] of [...causes].sort((a, b) => b[1].length - a[1].length)) console.log(`\n${list.length} × ${cause}\n    ${list.slice(0, process.env.ALL ? Infinity : 2).join('\n    ')}`);
for (const end of cut) console.log(`\nFin d’un fichier interrompu ou sorti en erreur, ${end}`);
process.exitCode = failures.length || outdated.length ? 1 : 0;
