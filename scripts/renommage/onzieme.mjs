/**
 * Lot 80, temps B : ce qui change en plus des noms, juste après `renommer.mjs --appliquer`. Chaque remplacement doit trouver sa cible une fois.
 *   node scripts/renommage/onzieme.mjs --dossier <copie renommée>
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const at = process.argv.indexOf('--dossier');
if (at < 0 || !process.argv[at + 1]) { console.error('Donner --dossier <copie renommée>.'); process.exit(2); }
const folder = process.argv[at + 1];

const edits = {
  // Les deux noms s’échangent : on écrit le nouveau, on refuse l’ancien.
  'server/former-name.mjs': [
    ['export const writtenPrefix = former;', 'export const writtenPrefix = next;'],
    ['/^CANEVIF_NON_LUS/u', '/^CANEVIF_ANCIENS/u'],
    ['Object.hasOwn(environment, `CANEVIF_${name}`) || unread.includes(`CANEVIF_${name}`)', 'Object.hasOwn(environment, `MONAPP_${name}`) || unread.includes(`MONAPP_${name}`)'],
    ['sous leur nouveau nom. Leur redonner le nom attendu ici :', 'sous leur ancien nom. Leur donner le nouveau :'],
    ['`  CANEVIF_${name} → MONAPP_${name}`', '`  MONAPP_${name} → CANEVIF_${name}`'],
    ["name.startsWith('x-canevif-') && name !== 'x-canevif-relay'", "name.startsWith('x-monapp-')"],
    ['export const writtenPrefix = next;', "export const writtenPrefix = next;\n\n/** Un jeton de connecteur donné avant la onzième reste valable jusqu’à son terme. */\nexport const eitherName = '(?:monapp|canevif)';"],
  ],
  'server/board-read-grants.mjs': [
    ["import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';", "import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';\nimport { eitherName } from './former-name.mjs';"],
    ['/^Bearer ((?:canevif|canevif)_read_[a-zA-Z0-9_-]{43})$/iu', "new RegExp(`^Bearer (${eitherName}_read_[a-zA-Z0-9_-]{43})$`, 'iu')"],
  ],
  'server/board-note-grants.mjs': [
    ["import { createHash, randomBytes, randomUUID } from 'node:crypto';", "import { createHash, randomBytes, randomUUID } from 'node:crypto';\nimport { eitherName } from './former-name.mjs';"],
    ['/^Bearer ((?:canevif|canevif)_note_(?:manage_)?[a-zA-Z0-9_-]{43})$/iu', "new RegExp(`^Bearer (${eitherName}_note_(?:manage_)?[a-zA-Z0-9_-]{43})$`, 'iu')"],
  ],
  // Jamais une installation vide à côté de l’ancienne. Par le nom, pas par une connexion : la règle réseau de l’ancienne base la couperait.
  'server/postgres/manage.mjs': [
    ["import { parseArgs } from 'node:util';", "import { lookup } from 'node:dns/promises';\nimport { parseArgs } from 'node:util';"],
    ["    if (command === 'migrate') {\n", `    if (command === 'migrate') {
      if (process.env.CANEVIF_PROJET) for (const name of ['monapp', 'monapp-postgres']) {
        const known = await lookup(\`\${name}.\${process.env.CANEVIF_PROJET}.svc\`).then(() => true, error => { if (error.code === 'ENOTFOUND') return false; throw error; });
        if (known) throw new Error(\`Une installation à l’ancien nom (Service \${name}) est encore dans ce projet : lancer scripts/passage-ancien-nom.sh, qui reprend ses données.\`);
      }
`],
  ],
  'kubernetes/base/postgres/cles.sh': [
    ['if [ ! -s /cles/service/ca.crt ]; then\n', `if [ ! -s /cles/service/ca.crt ]; then
  # La base a déjà ses clés, pas Canevif : ses petits volumes portent encore l’ancien nom. En fabriquer d’autres le couperait de sa base.
  [ ! -e /cles/schema/ca.crt ] || { echo 'Une installation à l’ancien nom est là : lancer scripts/passage-ancien-nom.sh docker passer.' >&2; exit 1; }
`],
  ],
  'kubernetes/base/postgres.yaml': [
    ["-c, 'POSTGRESQL_ADMIN_PASSWORD=", "-c, '[ ! -e /var/lib/pgsql/data/.copie-en-cours ] || { echo Copie inachevée, relancer le passage. >&2; exit 1; }; POSTGRESQL_ADMIN_PASSWORD="],
  ],
};
for (const [path, changes] of Object.entries(edits)) {
  const read = readFileSync(join(folder, path), 'utf8'), crlf = read.includes('\r\n');
  let text = read.replaceAll('\r\n', '\n');
  for (const [from, to] of changes) {
    if (text.split(from).length !== 2) throw new Error(`${path} : cible introuvable ou multiple : ${from.slice(0, 60)}`);
    text = text.replace(from, () => to);
  }
  writeFileSync(join(folder, path), crlf ? text.replaceAll('\n', '\r\n') : text);
}
// Le témoin de Compose change de sens avec eux.
for (const path of ['compose.yaml', 'compose.oidc.yaml', 'compose.ai.yaml']) {
  const text = readFileSync(join(folder, path), 'utf8');
  const next = text.replace(/CANEVIF_NON_LUS(?=\w*:)/u, 'CANEVIF_ANCIENS').replace(/\$\{CANEVIF_(\w+)\+CANEVIF_\1\}/gu, '${MONAPP_$1+MONAPP_$1}');
  if (!next.includes('CANEVIF_ANCIENS') || !next.includes('+MONAPP_')) throw new Error(`${path} : témoin introuvable`);
  writeFileSync(join(folder, path), next);
}
// « L’ancien ou le nouveau » devenu « le nouveau ou le nouveau » : une lecture perdue, sans erreur visible.
for (const root of ['server', 'src']) for (const file of readdirSync(join(folder, root), { recursive: true })) {
  if (/\.(?:mjs|tsx?)$/u.test(file) && /canevif\|canevif/iu.test(readFileSync(join(folder, root, file), 'utf8'))) throw new Error(`${root}/${file} : ne lit plus l’ancien nom`);
}
console.log(`${Object.keys(edits).length + 3} fichiers complétés.`);
