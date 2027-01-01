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
const inEnglish = day => new Date(day).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

// L’ancien bouton, avant la fusion, donne un choix. Un seul reste : la version contrôlée.
if (!['', 'Dernière préversion contrôlée'].includes(process.env.VERSION ?? '')) stop('Only a checked version can be published. Choose "Dernière préversion contrôlée", then try again.');
const out = resolve(process.argv[2]);
if (existsSync(out)) stop(`The folder ${out} already exists.`);
const cache = resolve(process.env.TRIVY_CACHE);
const today = (process.env.VERSION_JOUR ? new Date(process.env.VERSION_JOUR) : new Date()).toISOString().slice(0, 10), day = inEnglish(today);

const { publiee: commit } = JSON.parse(read('scripts/agent/bouton/version.json'));
if (!commit) stop('No version is ready to be published: its checks are not finished.');
if (!/^[0-9a-f]{40}$/u.test(commit)) stop('"publiee" cannot be read in scripts/agent/bouton/version.json.');
const head = run('git', ['rev-parse', 'HEAD']).trim();
if (!passes('git', ['merge-base', '--is-ancestor', commit, 'HEAD'])) stop(`Commit ${commit} is not in the history of this branch.`);
const short = commit.slice(0, 7), number = JSON.parse(run('git', ['show', `${commit}:package.json`])).version;
if (!/^\d+\.\d+\.\d+$/u.test(number)) stop(`The number "${number}" of ${short} is not the one of a version to publish.`);
const tag = `v${number}`;
// matching-refs répond une liste vide au lieu d’une erreur : une panne ne passe donc pas pour une étiquette libre.
if (api(`git/matching-refs/tags/${tag}`).some(({ ref }) => ref === `refs/tags/${tag}`)) stop(`The tag ${tag} already exists: this version is already online. Nothing was replaced.`);

const work = `${out}-travail`;
mkdirSync(work);
let page = read('docs/operations/publication/page.md').trimEnd();
const checks = read('docs/operations/publication/controles.md');
if (page.split(/\r?\n/u).at(-1) !== `Commit ${commit}` || !page.includes(`/${tag}/`)) stop(`docs/operations/publication/page.md does not describe version ${number}, commit ${short}.`);
if (/@[A-Z]+@/u.test(page + checks)) stop('The page or the checks still have a marker to fill in.');
// Des résultats relevés sur un autre commit ne doivent jamais être publiés avec celui-ci.
for (const [name, text] of Object.entries({ page, checks })) {
  const cited = [...new Set([...text.matchAll(/actions\/runs\/(\d+)/gu)].map(match => match[1]))].map(id => api(`actions/runs/${id}`))
    .filter(pass => pass.path === '.github/workflows/product.yml');
  if (!cited.length || cited.some(pass => pass.head_sha !== commit || pass.head_repository?.full_name !== repository)) stop(`The results quoted in "${name}" are not those of ${short}.`);
  if (cited.some(pass => pass.status !== 'completed' || pass.conclusion !== 'success')) stop(`A run quoted in "${name}" is not green.`);
}
const accord = accords.find(({ covers }) => covers(tag));
const line = accord && read('docs/security/controls.md').split('\n').find(text => text.startsWith(`| **${accord.exception}**`));
const digests = accord ? line ?? '' : read('docs/security/controls.md');
if (!digests.includes(`\`${commit.slice(0, 8)}\``)) stop(`Commit ${short} is not recorded${accord ? ` in the ${accord.exception} row` : ''} of docs/security/controls.md.`);

// Le dépôt est public : seul compte l’artefact d’une passe d’image-version.yml lancée par un push sur une des deux branches de ce dépôt.
const artifact = api(`actions/artifacts?per_page=100&name=canevif-image-a-valider-${commit}`).artifacts.find(({ expired, workflow_run: pass }) => {
  if (expired || !pass || pass.head_repository_id !== pass.repository_id) return false;
  const { path, event, head_branch: from } = api(`actions/runs/${pass.id}`);
  return path === '.github/workflows/image-version.yml' && event === 'push' && ['main', 'codex/canevif-suite-v3'].includes(from);
});
// Jamais reconstruite ici : une image que personne n’a contrôlée ne porte pas un numéro de version.
if (!artifact) stop('GitHub no longer keeps the checked image. Build and check it again: docs/operations/publier-une-version.md.');
const zip = join(work, 'image.zip');
writeFileSync(zip, run('gh', ['api', `repos/${repository}/actions/artifacts/${artifact.id}/zip`], { encoding: 'buffer' }));
if (`sha256:${sha256(readFileSync(zip))}` !== artifact.digest) stop('The kept image does not match the digest of its artifact.');
run('unzip', ['-q', zip, 'canevif-linux-amd64.tar', '-d', work]);
const archive = join(work, 'canevif-linux-amd64.tar');
/** L’empreinte de la seule image d’une archive, calculée sur son contenu : le nom d’un fichier ne prouve rien. */
function digestOf(tar) {
  const images = JSON.parse(run('tar', ['-xOf', tar, 'manifest.json']));
  if (images.length !== 1) stop('The archive does not contain exactly one image.');
  return sha256(run('tar', ['-xOf', tar, images[0].Config], { encoding: 'buffer' }));
}
const registered = (tar, when) => { const digest = digestOf(tar); if (!digests.includes(`\`sha256:${digest}\``)) stop(`The ${when} image, sha256:${digest}, is not the one that was checked, according to docs/security/controls.md.`); return digest; };
registered(archive, 'kept');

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
if (!(scan.Results ?? []).some(result => result.Class === 'os-pkgs')) stop('The vulnerability scan did not read the system of the image.');
if (scan.Results.some(result => result.Secrets?.length)) stop('There is a secret in the image.');
const grave = flaws.filter(flaw => ['HIGH', 'CRITICAL'].includes(flaw.Severity));
const refused = grave.filter(flaw => flaw.VulnerabilityID !== accord?.id || flaw.Severity !== 'HIGH' || flaw.PkgName !== accord.name);
if (refused.length) stop(`High or critical vulnerability without an exception: ${[...new Set(refused.map(flaw => `${flaw.VulnerabilityID} (${flaw.PkgName})`))].join(', ')}. Nothing is published.`);
if (grave.some(flaw => flaw.FixedVersion || flaw.InstalledVersion !== accord.version)) stop(`${accord.id} has a fix, or concerns another version of the library: exception ${accord.exception} no longer covers it.`);
if (grave.length && today > accord.until) stop(`Exception ${accord.exception} on ${accord.id} ended on ${inEnglish(accord.until)}.`);
const config = registered(join(built, 'paquet/canevif-linux-amd64.tar'), 'delivered');
// L’image livrée n’a pas de shell : Node y lit les dossiers.
const inside = (...args) => run('docker', ['run', '--rm', '--network', 'none', '--entrypoint', 'node', `canevif:${number}`, ...args]).trim();
// Trivy ne reconnaît pas le programme Node : OSV le connaît, comme pour la surveillance quotidienne.
const node = inside('--version').replace(/^v/u, ''), known = await nodeFlaws(node).catch(error => stop(`The vulnerabilities of Node ${node} could not be read: ${error.message}`));
if (known.alerts.length) stop(`High or critical vulnerability of Node ${node}, without an exception: ${known.alerts.map(flaw => flaw.id).join(', ')}. Nothing is published.`);
// EXC-06 repose sur l’absence de ces modules, où est la faille.
const modules = inside('-e', `const fs = require('fs'), found = [];
  const visit = folder => { for (const entry of fs.readdirSync(folder, { withFileTypes: true })) { const path = folder + '/' + entry.name; if (/gconv|^CP125\\d\\.so/i.test(entry.name)) found.push(path); else if (entry.isDirectory()) try { visit(path); } catch (error) { if (error.code !== 'EACCES') throw error; } } };
  for (const folder of ['/usr', '/lib', '/lib64', '/etc']) if (fs.existsSync(folder)) visit(folder);
  console.log(found.slice(0, 5).join(' '))`);
if (modules) stop(`A conversion module is in the image: no exception covers it. ${modules}`);
const languages = inside('-e',
  `const fs = require('fs'), found = Object.keys(process.env).filter(name => /^(LANG|LC_)/.test(name));
  for (const folder of ['/usr/lib/locale', '/usr/share/locale', '/usr/share/i18n']) if (fs.existsSync(folder))
    found.push(...fs.readdirSync(folder, { recursive: true, withFileTypes: true }).filter(entry => !entry.isDirectory()).map(entry => entry.name));
  console.log(found.join(' '))`);
if (languages) stop('A system locale is installed in the image: no exception covers it.');

const count = severity => flaws.filter(flaw => flaw.Severity === severity).length;
// GitHub ne laisse le bouton poser l’étiquette sur ce commit que si ses flux sont ceux de la branche par défaut.
const exact = Boolean(process.env.GITHUB_SHA) && passes('git', ['diff', '--quiet', commit, process.env.GITHUB_SHA, '--', '.github/workflows']);
const code = `**Code of this version: [${short}](${site}/tree/${commit}).**`;
const elsewhere = `${code} The "Source code" archives that GitHub adds below do not come from it: the tag is on the default branch.`;
// Le commentaire est lu par -MettreAJour, scripts/windows/mise-a-jour.ps1 : sans lui, aucune installation ne prend cette version.
page += '\n\n<!-- canevif:controlee -->';
page += `

---
Vulnerabilities checked again on publication, ${day}, with Trivy for the image and OSV for Node ${node}: ${count('CRITICAL')} critical, ${count('HIGH')} high${grave.length ? ` (${accord.id}, [exception ${accord.exception}](${site}/blob/${head}/docs/security/controls.md))` : ''}, no secret. Image \`sha256:${config}\`.

${exact ? code : elsewhere}`;

mkdirSync(out);
const names = [`canevif-${number}.zip`, 'installer.ps1', 'GUIDE.md', 'SBOM-CANEVIF.cdx.json', 'SHA256SUMS.txt'];
for (const name of names) copyFileSync(join(built, name), join(out, name));
const publication = JSON.stringify({ commit: exact ? commit : null, prepared: new Date().toISOString(), tag, title: `Canevif ${number}`, body: page, code, elsewhere,
  files: Object.fromEntries(names.map(name => [name, sha256(readFileSync(join(out, name)))])) }, null, 2);
writeFileSync(join(out, 'publication.json'), publication);
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `outils=${head}\nempreinte=${sha256(publication)}\nnumero=${number}\n`);
console.log(`${tag} ready.`);
