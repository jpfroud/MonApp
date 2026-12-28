// Prépare, sans rien publier, ce que le bouton « Publier une version » mettra en ligne : les fichiers et publication.json.
//   TRIVY_CACHE=… node scripts/agent/bouton/preparer.mjs <dossier neuf>
// Lancé par .github/workflows/publication-preversion.yml, avec un jeton qui ne fait que lire. Tout doute arrête la préparation.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { nodeFlaws } from '../../ci/surveillance.mjs';
import { accords, trivy as pinned } from './accord.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const trivy = process.env.TRIVY_IMAGE || pinned;
const repository = process.env.GITHUB_REPOSITORY || 'jpfroud/canevif';
const site = `https://github.com/${repository}`;

const stop = message => { console.error(`::error::${message}`); process.exit(1); };
const run = (command, args, options = {}) => execFileSync(command, args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'inherit'], ...options });
const passes = (command, args) => { try { run(command, args, { stdio: 'ignore' }); return true; } catch { return false; } };
const api = path => JSON.parse(run('gh', ['api', `repos/${repository}/${path}`]));
const read = path => readFileSync(join(root, path), 'utf8');
const sha256 = content => createHash('sha256').update(content).digest('hex');
const inFrench = day => new Date(day).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

// L’ancien bouton, avant la fusion, donne un choix. Un seul reste : la version contrôlée.
if (!['', 'Dernière préversion contrôlée'].includes(process.env.VERSION ?? '')) stop('Seule une version contrôlée se publie. Choisir « Dernière préversion contrôlée », puis recommencer.');
const out = resolve(process.argv[2]);
if (existsSync(out)) stop(`Le dossier ${out} existe déjà.`);
const cache = resolve(process.env.TRIVY_CACHE);
const today = (process.env.VERSION_JOUR ? new Date(process.env.VERSION_JOUR) : new Date()).toISOString().slice(0, 10), day = inFrench(today);

const { publiee: commit } = JSON.parse(read('scripts/agent/bouton/version.json'));
if (!commit) stop('Aucune version n’est prête à publier : ses contrôles ne sont pas terminés.');
if (!/^[0-9a-f]{40}$/u.test(commit)) stop('« publiee » est illisible dans scripts/agent/bouton/version.json.');
const head = run('git', ['rev-parse', 'HEAD']).trim();
if (!passes('git', ['merge-base', '--is-ancestor', commit, 'HEAD'])) stop(`Le commit ${commit} n’est pas dans l’histoire de cette branche.`);
const short = commit.slice(0, 7), number = JSON.parse(run('git', ['show', `${commit}:package.json`])).version;
if (!/^\d+\.\d+\.\d+$/u.test(number)) stop(`Le numéro « ${number} » de ${short} n’est pas celui d’une version à publier.`);
const tag = `v${number}`;
// matching-refs répond une liste vide au lieu d’une erreur : une panne ne passe donc pas pour une étiquette libre.
if (api(`git/matching-refs/tags/${tag}`).some(({ ref }) => ref === `refs/tags/${tag}`)) stop(`L’étiquette ${tag} existe déjà : cette version est déjà en ligne. Rien n’a été remplacé.`);

const work = `${out}-travail`;
mkdirSync(work);
let page = read('docs/operations/publication/page.md').trimEnd();
const checks = read('docs/operations/publication/controles.md');
if (page.split(/\r?\n/u).at(-1) !== `Commit ${commit}` || !page.includes(`/${tag}/`)) stop(`docs/operations/publication/page.md ne décrit pas la version ${number}, commit ${short}.`);
if (/@[A-Z]+@/u.test(page + checks)) stop('La page ou les contrôles ont encore un repère à remplir.');
// Des résultats relevés sur un autre commit ne doivent jamais être publiés avec celui-ci.
for (const [name, text] of Object.entries({ page, contrôles: checks })) {
  const cited = [...new Set([...text.matchAll(/actions\/runs\/(\d+)/gu)].map(match => match[1]))].map(id => api(`actions/runs/${id}`))
    .filter(pass => pass.path === '.github/workflows/product.yml');
  if (!cited.length || cited.some(pass => pass.head_sha !== commit || pass.head_repository?.full_name !== repository)) stop(`Les résultats cités dans « ${name} » ne sont pas ceux de ${short}.`);
  if (cited.some(pass => pass.status !== 'completed' || pass.conclusion !== 'success')) stop(`Une passe citée dans « ${name} » n’est pas verte.`);
}
const accord = accords.find(({ covers }) => covers(tag));
const line = accord && read('docs/security/controls.md').split('\n').find(text => text.startsWith(`| **${accord.exception}**`));
const digests = accord ? line ?? '' : read('docs/security/controls.md');
if (!digests.includes(`\`${commit.slice(0, 8)}\``)) stop(`Le commit ${short} n’est pas inscrit${accord ? ` à la ligne ${accord.exception}` : ''} dans docs/security/controls.md.`);

// Le dépôt est public : seul compte l’artefact d’une passe d’image-version.yml lancée par un push sur une des deux branches de ce dépôt.
const artifact = api(`actions/artifacts?per_page=100&name=canevif-image-a-valider-${commit}`).artifacts.find(({ expired, workflow_run: pass }) => {
  if (expired || !pass || pass.head_repository_id !== pass.repository_id) return false;
  const { path, event, head_branch: from } = api(`actions/runs/${pass.id}`);
  return path === '.github/workflows/image-version.yml' && event === 'push' && ['main', 'codex/canevif-suite-v3'].includes(from);
});
// Jamais reconstruite ici : une image que personne n’a contrôlée ne porte pas un numéro de version.
if (!artifact) stop('L’image contrôlée n’est plus gardée par GitHub. La reconstruire et la contrôler de nouveau : docs/operations/publier-une-version.md.');
const zip = join(work, 'image.zip');
writeFileSync(zip, run('gh', ['api', `repos/${repository}/actions/artifacts/${artifact.id}/zip`], { encoding: 'buffer' }));
if (`sha256:${sha256(readFileSync(zip))}` !== artifact.digest) stop('L’image gardée ne correspond pas à l’empreinte de son artefact.');
run('unzip', ['-q', zip, 'canevif-linux-amd64.tar', '-d', work]);
const archive = join(work, 'canevif-linux-amd64.tar');
/** L’empreinte de la seule image d’une archive, calculée sur son contenu : le nom d’un fichier ne prouve rien. */
function digestOf(tar) {
  const images = JSON.parse(run('tar', ['-xOf', tar, 'manifest.json']));
  if (images.length !== 1) stop('L’archive ne contient pas une seule image.');
  return sha256(run('tar', ['-xOf', tar, images[0].Config], { encoding: 'buffer' }));
}
const registered = (tar, when) => { const digest = digestOf(tar); if (!digests.includes(`\`sha256:${digest}\``)) stop(`L’image ${when}, sha256:${digest}, n’est pas celle qui a été contrôlée, d’après docs/security/controls.md.`); return digest; };
registered(archive, 'gardée');

writeFileSync(join(work, 'controles.md'), checks);
const mount = ['--volume', `${cache}:/cache`];
mkdirSync(cache, { recursive: true });
if (!process.env.TRIVY_PRET) run('docker', ['run', '--rm', ...mount, trivy, 'image', '--cache-dir', '/cache', '--download-db-only', '--quiet']);
const built = join(work, 'paquet');
run('scripts/agent/paquet.sh', [commit, built, join(work, 'controles.md')], {
  stdio: ['ignore', 'inherit', 'inherit'],
  env: { ...process.env, GH_TOKEN: '', TRIVY_IMAGE: trivy, TRIVY_CACHE: cache, PAQUET_GUIDE: join(root, 'docs/operations/installation.md'), PAQUET_IMAGE: archive },
});

const scan = JSON.parse(run('docker', ['run', '--rm', '--network', 'none', '--volume', `${built}/paquet:/paquet:ro`, ...mount, trivy, 'image', '--cache-dir', '/cache', '--offline-scan',
  '--skip-db-update', '--skip-java-db-update', '--skip-version-check', '--quiet', '--scanners', 'vuln,secret', '--format', 'json', '--input', '/paquet/canevif-linux-amd64.tar']));
const flaws = (scan.Results ?? []).flatMap(result => result.Vulnerabilities ?? []);
// Une image lue de travers donnerait un relevé vide, qui passerait pour une image saine.
if (!(scan.Results ?? []).some(result => result.Class === 'os-pkgs')) stop('Le relevé des failles n’a pas lu le système de l’image.');
if (scan.Results.some(result => result.Secrets?.length)) stop('Un secret est présent dans l’image.');
const grave = flaws.filter(flaw => ['HIGH', 'CRITICAL'].includes(flaw.Severity));
const refused = grave.filter(flaw => flaw.VulnerabilityID !== accord?.id || flaw.Severity !== 'HIGH' || flaw.PkgName !== accord.name);
if (refused.length) stop(`Faille haute ou critique sans accord : ${[...new Set(refused.map(flaw => `${flaw.VulnerabilityID} (${flaw.PkgName})`))].join(', ')}. Rien n’est publié.`);
if (grave.some(flaw => flaw.FixedVersion || flaw.InstalledVersion !== accord.version)) stop(`${accord.id} a un correctif, ou vise une autre version de la bibliothèque : l’accord ${accord.exception} ne la couvre plus.`);
if (grave.length && today > accord.until) stop(`L’accord ${accord.exception} sur ${accord.id} a pris fin le ${inFrench(accord.until)}.`);
const config = registered(join(built, 'paquet/canevif-linux-amd64.tar'), 'livrée');
// L’image livrée n’a pas de shell : Node y lit les dossiers.
const inside = (...args) => run('docker', ['run', '--rm', '--network', 'none', '--entrypoint', 'node', `canevif:${number}`, ...args]).trim();
// Trivy ne reconnaît pas le programme Node : OSV le connaît, comme pour la surveillance quotidienne.
const node = inside('--version').replace(/^v/u, ''), known = await nodeFlaws(node).catch(error => stop(`Les failles de Node ${node} n’ont pas pu être relevées : ${error.message}`));
if (known.alerts.length) stop(`Faille haute ou critique de Node ${node}, sans accord : ${known.alerts.map(flaw => flaw.id).join(', ')}. Rien n’est publié.`);
// EXC-06 repose sur l’absence de ces modules, où est la faille.
const modules = inside('-e', `const fs = require('fs'), found = [];
  const visit = folder => { for (const entry of fs.readdirSync(folder, { withFileTypes: true })) { const path = folder + '/' + entry.name; if (/gconv|^CP125\\d\\.so/i.test(entry.name)) found.push(path); else if (entry.isDirectory()) try { visit(path); } catch (error) { if (error.code !== 'EACCES') throw error; } } };
  for (const folder of ['/usr', '/lib', '/lib64', '/etc']) if (fs.existsSync(folder)) visit(folder);
  console.log(found.slice(0, 5).join(' '))`);
if (modules) stop(`Un module de conversion est dans l’image : aucun accord ne la couvre. ${modules}`);
const languages = inside('-e',
  `const fs = require('fs'), found = Object.keys(process.env).filter(name => /^(LANG|LC_)/.test(name));
  for (const folder of ['/usr/lib/locale', '/usr/share/locale', '/usr/share/i18n']) if (fs.existsSync(folder))
    found.push(...fs.readdirSync(folder, { recursive: true, withFileTypes: true }).filter(entry => !entry.isDirectory()).map(entry => entry.name));
  console.log(found.join(' '))`);
if (languages) stop('Une langue système est installée dans l’image : aucun accord ne la couvre.');

const count = severity => flaws.filter(flaw => flaw.Severity === severity).length;
// GitHub ne laisse le bouton poser l’étiquette sur ce commit que si ses flux sont ceux de la branche par défaut.
const exact = Boolean(process.env.GITHUB_SHA) && passes('git', ['diff', '--quiet', commit, process.env.GITHUB_SHA, '--', '.github/workflows']);
const code = `**Code de cette version : [${short}](${site}/tree/${commit}).**`;
const elsewhere = `${code} Les archives « Source code » que GitHub ajoute ci-dessous n’en viennent pas : l’étiquette est posée sur la branche par défaut.`;
// Le commentaire est lu par -MettreAJour, scripts/windows/mise-a-jour.ps1 : sans lui, aucune installation ne prend cette version.
page += '\n\n<!-- canevif:controlee -->';
page += `

---
Failles relevées de nouveau à la publication, le ${day}, par Trivy pour l’image et par OSV pour Node ${node} : ${count('CRITICAL')} critique, ${count('HIGH')} haute${grave.length ? ` (${accord.id}, [accord ${accord.exception}](${site}/blob/${head}/docs/security/controls.md))` : ''}, aucun secret. Image \`sha256:${config}\`.

${exact ? code : elsewhere}`;

mkdirSync(out);
const names = [`canevif-${number}.zip`, 'installer.ps1', 'GUIDE.md', 'SBOM-CANEVIF.cdx.json', 'SHA256SUMS.txt'];
for (const name of names) copyFileSync(join(built, name), join(out, name));
const publication = JSON.stringify({ commit: exact ? commit : null, prepared: new Date().toISOString(), tag, title: `Canevif ${number}`, body: page, code, elsewhere,
  files: Object.fromEntries(names.map(name => [name, sha256(readFileSync(join(out, name)))])) }, null, 2);
writeFileSync(join(out, 'publication.json'), publication);
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `outils=${head}\nempreinte=${sha256(publication)}\nnumero=${number}\n`);
console.log(`${tag} prête.`);
