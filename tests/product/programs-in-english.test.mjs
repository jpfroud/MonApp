// Un programme qui ne peut parler qu’une langue parle anglais : docs/engineering/langues.md, « Une seule langue possible ».
import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseSync } from 'vite';
import { accented, frenchWords, key, readCatalogues, readTexts } from '../../scripts/texts.mjs';

const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8').replace(/\r/gu, '');
const files = (...patterns) => patterns.flatMap(pattern => globSync(pattern, { cwd: new URL('../../', import.meta.url) })).map(path => path.replaceAll('\\', '/')).sort();
/** Mots des pannes et des commandes, que les textes de la page n’ont pas tous. */
const more = /(?<![\p{L}\d_:/.#"'-])(fonction|inconnue?s?|manquante?|base de|comptes?|arr[eê]t[eé]e?|[eé]chec|serveur|dossier|fichier|sauvegarde|lancer|relancer|taper|donner|montage|introuvable|contrainte|origine)(?![\p{L}\d_:/=(-])/iu;
const worded = text => frenchWords.test(text) || more.test(text);
const french = text => accented.test(text.replaceAll('…', '')) || worded(text);

/** Ce qu’un script écrit : ses chaînes, sans ses commentaires. Chaque ligne à part ; un accent compte partout, un mot français entre guillemets seulement. */
export function scriptFaults(path, source) {
  const bare = source.replace(/<#[^]*?#>/gu, comment => comment.replace(/[^\n]/gu, ' '));
  const help = [...source.matchAll(/<#[^]*?#>/gu)].flatMap(([comment]) => comment.split('\n')).filter(line => accented.test(line.replaceAll('…', '')));
  // Une variable ou une commande porte son propre nom, souvent français : seul le texte autour se lit.
  const prose = line => { let left = line, before; do { before = left; left = left.replace(/\$\([^()]*\)/gu, ' '); } while (left !== before); return left.replace(/\$\{?[\w:]+\}?/gu, ' '); };
  return [...help, ...bare.split('\n').filter(line => !/^\s*#/u.test(line)).map(line => line.replace(/(^|[\s;)}])#\s.*$/u, '$1')).filter(line => accented.test(line)
    || [...prose(line).matchAll(/'((?:[^']|'')*)'|"((?:[^"\\`]|[\\`].)*)"/gu)].some(([, one, two]) => /\s/u.test((one ?? two).trim()) && worded(one ?? two)))].map(line => `${path} : ${line.trim().slice(0, 200)}`);
}

/** Ni un message, ni une panne : des identifiants, des lettres, et des noms que la page traduit en les affichant. */
const names = new Map(Object.entries({
  'server/activity-audience-ranking.mjs': ['Invité {}'], 'server/visitor-identity.mjs': ['Bernard-l’ermite', 'Écureuil', 'Vélo', '{} de passage'],
  'server/facilitation.mjs': ['Réglages de l’animation'], 'server/room-notes.mjs': ['Description de salon'], 'server/table-extras.mjs': ['périmée'],
  'server/motion-targets.mjs': ['tous les tableaux'], 'server/public-ingress.mjs': ['demande relayée'], 'server/transaction-state.mjs': ['état de transaction'],
  'server/mural/bulk-import.mjs': [' annulé'], 'server/organization-departures.mjs': ['« {} »'], 'server/postgres/first-keys.mjs': ['CN=PostgreSQL de Canevif'],
  'server/fold-text.mjs': ['œ', 'æ'],
}));

function* nodes(node) {
  if (Array.isArray(node)) { for (const item of node) yield* nodes(item); return; }
  if (typeof node?.type !== 'string') return;
  yield node;
  for (const value of Object.values(node)) if (value && typeof value === 'object') yield* nodes(value);
}
const words = node => node.type === 'Literal' && typeof node.value === 'string' ? node.value : node.type === 'TemplateLiteral' ? node.quasis.map(({ value }) => value.cooked).join('{}') : undefined;
const translated = new Set(readCatalogues('en').flatMap(({ texts }) => Object.keys(texts)));
/** Une panne ou une ligne de journal : lue par l’exploitation, jamais traduite. */
const logged = node => node.type === 'CallExpression' && (node.callee.object?.name === 'console' || /^std(out|err)$/u.test(node.callee.object?.property?.name ?? ''))
  || node.type === 'NewExpression' && /^(Error|TypeError|RangeError)$/u.test(node.callee.name ?? '');

/** Le français du serveur est une phrase que la page traduit, ou un mot du produit que le code excuse par « hors traduction ». */
export function serverFaults(path, source) {
  const line = offset => source.slice(0, offset).split('\n').length;
  const { program, comments } = parseSync(path, source, { sourceType: 'module', lang: 'js' });
  const excused = new Set(comments.filter(({ value }) => /hors traduction\s*:\s*\S/u.test(value)).flatMap(({ end }) => [line(end), line(end) + 1]));
  const known = new Set(readTexts(path, source).calls.flatMap(({ forms }) => forms.map(key)));
  const faults = new Map();
  const judge = (node, allowed) => {
    const text = words(node);
    if (text === undefined || /^\s*(SELECT|INSERT|UPDATE|DELETE|WITH|CREATE|ALTER|DROP|item\.)\b/u.test(text) || !(accented.test(text.replaceAll('…', '')) || /\s/u.test(text) && worded(text))) return;
    if (!allowed(text) && !excused.has(line(node.start))) faults.set(node.start, `${path}:${line(node.start)} ${text.trim().slice(0, 160)}`);
  };
  for (const node of nodes(program)) {
    judge(node, text => names.get(path)?.includes(text) || known.has(key(text)) || translated.has(key(text)));
    if (logged(node)) for (const inside of nodes(node.arguments)) judge(inside, () => false);
  }
  return [...faults.values()];
}

test('les scripts livrés et de publication parlent anglais', () => {
  const scripts = files('scripts/windows/*.ps1', 'scripts/*.sh', 'scripts/agent/paquet.sh', 'kubernetes/**/*.sh');
  assert.ok(scripts.length > 10, scripts.join());
  // Changer un caractère de ce fichier redémarre la base de chaque installation à plusieurs pods, en pleine mise à jour : ses deux
  // messages attendent le prochain changement d’image de PostgreSQL, qui la redémarre de toute façon.
  const held = 'kubernetes/base/postgres/comptes.sh', sameDatabase = read('compose.yaml').includes('postgresql-16-c10s@sha256:def1cb88216122bcce23b276c45b826260cdd750c2670bf56555b0296f270d96');
  // Les noms de ses contrôles, comme ceux d’un essai.
  const trial = 'scripts/check-compose-postgres.sh';
  const faults = scripts.filter(path => path !== trial && !(path === held && sameDatabase)).flatMap(path => scriptFaults(path, read(path)))
    // Dits par une version plus ancienne, et relus ici.
    .filter(line => !/Closed\|Fermés \)|\(de cette\|this\) version/u.test(line));
  assert.deepEqual(faults, []);
});

test('les journaux, les pannes et les commandes du serveur parlent anglais', () => {
  // Les consignes données à un modèle d’IA, les mots déjà écrits dans chaque langue, et les signatures d’images.
  const other = /^server\/(ai\/(features|prompts|whole-board|generate|provider|diagnose|assistant)|board-words|library-search|note-keyword-terms|picture-size)\.mjs$|^server\/(icons|emojis|templates)\//u;
  const sources = files('server/**/*.mjs', 'scripts/container-*.mjs', 'scripts/canevif-mcp*.mjs', 'scripts/prepare-organization-sso.mjs', 'scripts/board-call-relay-*.mjs', 'kubernetes/**/*.mjs').filter(path => !other.test(path));
  assert.ok(sources.length > 200);
  assert.deepEqual(sources.flatMap(path => serverFaults(path, read(path))), []);
});

test('ce contrôle voit le français, accentué ou non, et laisse les commentaires et les noms', () => {
  assert.equal(scriptFaults('x.ps1', `# Écrit ici\n$a = 'Fichier pas lu'\nDire "Déjà là"\n$b = 'canevif-avant-restauration' # Écrit là\nWrite-Host 'Nothing changed.'\n`).length, 2);
  assert.equal(scriptFaults('x.sh', `echo 'rien dans le dossier' >&2\n# rien dans le dossier\nstop "Nothing in $le_dossier"\n`).length, 1);
  assert.equal(serverFaults('server/x.mjs', `console.error('Base non lue par le service'); throw new Error(\`Étape \${name}\`); console.log('Canevif pods:', error.code); // Écrit ici`).length, 2);
  assert.equal(serverFaults('server/x.mjs', `import { RequestError } from './validation.mjs'; throw new RequestError(404, 'not_found', 'Ressource introuvable.');`).length, 0);
  // Une phrase que la page sait traduire ne va pas pour autant dans un journal.
  assert.equal(serverFaults('server/x.mjs', `console.error('Données invalides.');`).length, french('Données invalides.') ? 1 : 0);
});
