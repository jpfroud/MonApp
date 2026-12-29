// Dans les documents du ZIP, un lien relatif vers un fichier absent du ZIP devient une adresse GitHub : node liens-paquet.mjs <dossier du paquet> <site/blob/commit>
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

const [folder, site] = process.argv.slice(2);
if (!folder || !/^https:\/\/\S+[^/]$/u.test(site ?? '')) throw new Error('Usage : liens-paquet.mjs <dossier> <https://…/blob/commit>');
const root = resolve(folder);
for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
  const file = join(entry.parentPath, entry.name), before = readFileSync(file, 'utf8');
  const after = before.replace(/(\]\()([^)\s#:]+)(#[^)\s]*)?\)/gu, (whole, open, path, anchor = '') => {
    const target = resolve(dirname(file), path), place = relative(root, target);
    // Hors du paquet : l’auteur du lien visait autre chose, rien à deviner.
    if (place.startsWith('..') || existsSync(target)) return whole;
    return `${open}${site}/${place.split(sep).join('/')}${anchor})`;
  });
  if (after !== before) writeFileSync(file, after);
}
