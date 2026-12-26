/**
 * Lot 80 : fait disparaître l’ancien nom, d’après table.mjs. Rejouable : une seconde passe ne change rien.
 *   node scripts/renommage/renommer.mjs                inventaire par famille, noms inconnus, coutures à faire ; n’écrit rien
 *   node scripts/renommage/renommer.mjs --appliquer    écrit et renomme les fichiers ; refuse s’il reste un nom inconnu ou une couture
 *   node scripts/renommage/renommer.mjs --controler    pour la CI : échoue si l’ancien nom revient hors des exceptions
 *   --dossier <chemin>                                 agit sur une autre copie du dépôt
 *   --essai                                            avec --appliquer, sur une copie jetable : passe outre les coutures
 */
import { execFileSync } from 'node:child_process';
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { exceptions, families, renamedPath, seams } from './table.mjs';

const former = /monapp/iu;
const all = pattern => new RegExp(pattern.source, [...new Set([...pattern.flags, 'g'])].join(''));
const lineAt = (text, index) => text.slice(0, index).split('\n').length;

/** Ce que devient un texte : `text`, le compte par famille, et ce que la table ne connaît pas. */
export function rename(source) {
  const counts = new Map();
  const taken = [];
  for (const family of families) for (const found of source.matchAll(all(family.match))) {
    const start = found.index, end = start + found[0].length;
    if (taken.some(item => start < item.end && end > item.start)) continue;
    const to = family.keep ? found[0] : typeof family.to === 'function' ? family.to(found[0]) : family.to;
    taken.push({ start, end, to, kept: Boolean(family.keep) });
    counts.set(family.name, (counts.get(family.name) ?? 0) + 1);
  }
  taken.sort((a, b) => a.start - b.start);
  let text = '', from = 0;
  for (const { start, end, to } of taken) { text += source.slice(from, start) + to; from = end; }
  text += source.slice(from);
  const unknown = [...source.matchAll(all(former))].filter(({ index }) => !taken.some(({ start, end }) => index < end && index + 6 > start))
    .map(({ index }) => lineAt(source, index));
  return { text, counts, unknown };
}

/** Fichiers suivis par Git seulement. Le rapport ne montre que le chemin et la ligne, jamais le texte. */
export function survey(folder) {
  const files = execFileSync('git', ['-C', folder, 'ls-files', '-z', '--cached'], { encoding: 'utf8', maxBuffer: 64 << 20 }).split('\0').filter(Boolean);
  const report = { changes: [], unknown: [], seams: [], moves: [], left: [], totals: new Map() };
  for (const path of new Set(files)) {
    if (exceptions.some(({ match }) => match.test(path))) continue;
    let bytes;
    try { if (!lstatSync(join(folder, path)).isFile()) continue; bytes = readFileSync(join(folder, path)); } catch (error) { if (error.code === 'ENOENT') continue; throw error; }
    if (former.test(path)) { report.moves.push([path, renamedPath(path)]); report.left.push(`${path} : nom du fichier`); }
    const source = bytes.toString('utf8');
    if (!former.test(source)) continue;
    if (bytes.includes(0) || !Buffer.from(source).equals(bytes)) { report.unknown.push(`${path} : fichier binaire`); report.left.push(`${path} : fichier binaire`); continue; }
    for (const { name, in: where, match } of seams) if (where.test(path)) for (const { index } of source.matchAll(all(match))) report.seams.push(`${path}:${lineAt(source, index)} : ${name}`);
    const { text, counts, unknown } = rename(source);
    for (const [name, count] of counts) report.totals.set(name, (report.totals.get(name) ?? 0) + count);
    for (const line of unknown) { report.unknown.push(`${path}:${line}`); report.left.push(`${path}:${line}`); }
    if (text !== source) {
      report.changes.push([path, text]);
      const first = source.split('\n').findIndex((line, index) => line !== text.split('\n', index + 1)[index]);
      report.left.push(`${path}:${first + 1}`);
    }
  }
  return report;
}

function main(options) {
  const at = options.indexOf('--dossier');
  const folder = resolve(at < 0 ? fileURLToPath(new URL('../..', import.meta.url)) : options[at + 1]);
  const report = survey(folder);
  const list = (title, lines, most = 40) => { if (lines.length) console.log([`${title} : ${lines.length}`, ...lines.slice(0, most).map(line => `  ${line}`), ...lines.length > most ? ['  …'] : []].join('\n')); };
  if (options.includes('--controler')) {
    list('L’ancien nom est revenu', report.left);
    if (report.left.length) { console.log('Le remplacer, ou justifier une exception dans scripts/renommage/table.mjs.'); process.exitCode = 1; }
    return;
  }
  for (const [name, count] of report.totals) console.log(`${String(count).padStart(6)}  ${name}`);
  console.log(`${report.changes.length} fichiers à changer, ${report.moves.length} à renommer.`);
  list('Noms inconnus de la table', report.unknown);
  const bySeam = Map.groupBy(report.seams, line => line.split(' : ')[1]);
  for (const [name, lines] of bySeam) list(`Couture à faire, ${name}`, lines, options.includes('--appliquer') ? 5 : 100);
  if (!options.includes('--appliquer')) return;
  if (report.unknown.length || (report.seams.length && !options.includes('--essai'))) { console.log('Rien n’a été écrit.'); process.exitCode = 1; return; }
  for (const [path, text] of report.changes) writeFileSync(join(folder, path), text);
  for (const [from, to] of report.moves) {
    mkdirSync(dirname(join(folder, to)), { recursive: true });
    execFileSync('git', ['-C', folder, 'mv', from, to]);
  }
  console.log('Écrit. Suite : node scripts/templates/build.mjs, --controler, puis les essais.');
}
if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
