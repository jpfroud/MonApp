// Prépare, sans rien publier, ce que le bouton « Publier une préversion » mettra en ligne : quatre fichiers et publication.json.
//   VERSION="Dernière préversion contrôlée" TRIVY_CACHE=… node scripts/agent/bouton/preparer.mjs <dossier neuf>
// Lancé par .github/workflows/publication-preversion.yml, avec un jeton qui ne fait que lire. Tout doute arrête la préparation.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const branch = 'codex/canevif-suite-v3';
const choices = { 'Dernière préversion contrôlée': true, 'Dernier état du développement, non contrôlé': false };
// EXC-02, docs/security/controls.md : la seule faille haute acceptée, tant que Debian ne la corrige pas et jusqu’à cette date comprise.
const accepted = { id: 'CVE-2026-146838', name: 'libc6', version: '2.41-12+deb13u6', until: '2027-01-21' };
const trivy = process.env.TRIVY_IMAGE || 'aquasec/trivy@sha256:790fd66d1697395d8693d1acaa1ea702406a20f109b6fc7bac8db623eca6c06c';
const repository = process.env.GITHUB_REPOSITORY || 'jpfroud/MonApp';
const site = `https://github.com/${repository}`;

const stop = message => { console.error(`::error::${message}`); process.exit(1); };
const run = (command, args, options = {}) => execFileSync(command, args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'inherit'], ...options });
const api = path => JSON.parse(run('gh', ['api', `repos/${repository}/${path}`]));
const read = path => readFileSync(join(root, path), 'utf8');
const sha256 = content => createHash('sha256').update(content).digest('hex');

if (!Object.hasOwn(choices, process.env.VERSION ?? '')) stop(`Choix inconnu : ${process.env.VERSION}`);
const controlled = choices[process.env.VERSION];
const out = resolve(process.argv[2]);
if (existsSync(out)) stop(`Le dossier ${out} existe déjà.`);
const cache = resolve(process.env.TRIVY_CACHE);
const today = (process.env.PREVERSION_TODAY ? new Date(process.env.PREVERSION_TODAY) : new Date()).toISOString().slice(0, 10);
const day = new Date(today).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

const reference = read('.github/workflows/preversion.yml').match(/^ +PREVERSION_COMMIT: ([0-9a-f]{40})\r?$/mu)?.[1];
if (!reference) stop('PREVERSION_COMMIT est illisible dans .github/workflows/preversion.yml.');
const head = run('git', ['rev-parse', 'HEAD']).trim();
const commit = controlled ? reference : head;
if (!controlled && commit === reference) stop('Le dernier état est la préversion contrôlée : choisir « Dernière préversion contrôlée ».');
try { run('git', ['merge-base', '--is-ancestor', commit, 'HEAD']); } catch { stop(`Le commit ${commit} n’est pas sur la branche ${branch}.`); }
const short = commit.slice(0, 7), tag = `recette-canevif-${short}`;
// matching-refs répond une liste vide au lieu d’une erreur : une panne ne passe donc pas pour une étiquette libre.
if (api(`git/matching-refs/tags/${tag}`).some(({ ref }) => ref === `refs/tags/${tag}`)) stop(`L’étiquette ${tag} existe déjà : cette préversion est déjà en ligne. Rien n’a été remplacé.`);

const work = `${out}-travail`;
mkdirSync(work);
// Le guide de la préversion contrôlée ne convient plus au développement quand l’installation a changé : il a alors le sien.
const next = 'docs/operations/guide-preversion-suivante.md', ownGuide = !controlled && existsSync(join(root, next));
let guide = read(ownGuide ? next : 'docs/operations/guide-preversion.md'), page, checks, archive, rebuilt = false;

if (controlled) {
  // Le guide d’une version à l’ancien nom ne doit pas partir avec une version renommée (lot 80), dont les commandes ont changé.
  if (existsSync(join(root, next)) && run('git', ['ls-tree', '--name-only', commit, 'server/former-installation.mjs']).trim()) stop(`${next} doit d’abord remplacer guide-preversion.md : ${short} porte les nouveaux noms.`);
  page = read('docs/operations/page-preversion.md').trimEnd();
  if (page.includes('@COURT@')) stop('docs/operations/page-preversion.md a encore un repère à remplir.');
  checks = read('docs/operations/controles-preversion.md');
  if (page.split(/\r?\n/u).at(-1) !== `Commit ${commit}` || !page.includes(`/${tag}/`)) stop(`docs/operations/page-preversion.md ne décrit pas ${short}.`);
  // Des résultats relevés sur un autre commit ne doivent jamais être publiés avec celui-ci.
  for (const [name, text] of Object.entries({ page, contrôles: checks })) {
    const passes = [...new Set([...text.matchAll(/actions\/runs\/(\d+)/gu)].map(match => match[1]))].map(id => api(`actions/runs/${id}`))
      .filter(pass => pass.path === '.github/workflows/product.yml');
    if (!passes.length || passes.some(pass => pass.head_sha !== commit)) stop(`Les résultats cités dans « ${name} » ne sont pas ceux de ${short}.`);
  }
  const exception = read('docs/security/controls.md').split('\n').find(line => line.startsWith('| **EXC-02**')) ?? '';
  if (!exception.includes(`\`${commit.slice(0, 8)}\``)) stop(`Le commit ${short} n’est pas inscrit à la ligne EXC-02 de docs/security/controls.md.`);

  // Le dépôt est public : seul compte l’artefact d’une passe de preversion.yml lancée par un push sur ce dépôt.
  const artifact = api(`actions/artifacts?per_page=100&name=canevif-image-a-valider-${commit}`).artifacts.find(({ expired, workflow_run: pass }) => {
    if (expired || !pass || pass.head_repository_id !== pass.repository_id) return false;
    const { path, event } = api(`actions/runs/${pass.id}`);
    return path === '.github/workflows/preversion.yml' && event === 'push';
  });
  if (artifact) {
    const zip = join(work, 'image.zip');
    writeFileSync(zip, run('gh', ['api', `repos/${repository}/actions/artifacts/${artifact.id}/zip`], { encoding: 'buffer' }));
    if (`sha256:${sha256(readFileSync(zip))}` !== artifact.digest) stop('L’image gardée ne correspond pas à l’empreinte de son artefact.');
    run('unzip', ['-q', zip, 'canevif-linux-amd64.tar', '-d', work]);
    archive = join(work, 'canevif-linux-amd64.tar');
    const config = JSON.parse(run('tar', ['-xOf', archive, 'manifest.json']))[0].Config.match(/[0-9a-f]{64}/u)[0];
    if (!exception.includes(`\`sha256:${config}\``)) stop(`L’image sha256:${config} n’est pas celle qui a été contrôlée (ligne EXC-02).`);
  } else {
    rebuilt = true;
    const notice = `**Image reconstruite le ${day}.** Celle qui a été contrôlée n’était plus gardée par GitHub. Celle-ci vient du même commit et ses failles ont été relevées de nouveau, mais les essais décrits ici n’ont pas été rejoués sur elle.`;
    page = `${notice}\n\n${page}`;
    checks = checks.replace(/^## .+$/mu, title => `${title}\n\n${notice}`);
  }
} else {
  const passes = api(`actions/workflows/product.yml/runs?head_sha=${commit}&per_page=100`).workflow_runs
    // Une PR venue d’un autre dépôt peut porter le même commit.
    .filter(pass => pass.head_repository?.full_name === repository).sort((a, b) => b.id - a.id);
  let result = 'Aucune passe de contrôles automatiques n’existe pour ce commit.';
  if (passes[0]) {
    const [pass] = passes, jobs = [];
    for (let number = 1, batch; number === 1 || batch.length === 100; number += 1) jobs.push(...(batch = api(`actions/runs/${pass.id}/jobs?per_page=100&page=${number}`).jobs));
    const count = conclusion => jobs.filter(job => job.conclusion === conclusion).length;
    const state = pass.status !== 'completed' ? 'encore en cours au moment de la publication' : pass.conclusion === 'success' ? 'réussie' : 'pas réussie';
    const others = jobs.length - count('success') - count('failure');
    const failed = jobs.filter(job => job.conclusion === 'failure').map(job => job.name);
    const merged = pass.event === 'pull_request' ? ', jouée sur ce commit fusionné avec la branche par défaut' : '';
    result = `[Passe ${pass.id}](${site}/actions/runs/${pass.id}) : **${state}**${merged}. Tâches : ${count('success')} en réussite, ${count('failure')} en échec, ${others} non terminées ou non jouées.`
      + (failed.length ? ` En échec : ${failed.join(', ')}. Les causes n’ont pas été cherchées.` : '');
  }
  const warning = `**Version non contrôlée**, prise dans le développement en cours le ${day}. Personne ne l’a essayée avant cette mise en ligne. À n’installer que sur une base neuve ou une copie, avec des données d’essai. **Après \`52b40a9\` ou une version plus ancienne, elle part d’une base PostgreSQL vide : les comptes et les tableaux d’avant n’y seront pas. Ils restent entiers dans l’ancienne installation.**`;
  const unchecked = `**Non vérifié sur cette version :**

- **le retour à une version plus ancienne** : il n’a pas été essayé, et peut perdre des contenus ;
- la mise à jour depuis une version plus ancienne, et la sauvegarde ;
- le démarrage sans privilège de cette image ;
${ownGuide ? '- le guide : il décrit l’installation de cette version, pas ses nouveautés ni ses défauts' : `- le guide : il a été écrit pour la préversion \`${reference.slice(0, 7)}\`. Ses nouveautés, ses défauts connus et ses résultats de retour peuvent être faux ici`} ;
- un vrai cluster OpenShift, un vrai Safari, un vrai téléphone.`;
  page = `${warning}

${unchecked}

## Contrôles automatiques de ce commit

${result}

**[Guide d’installation, non vérifié pour cette version](${site}/releases/download/${tag}/GUIDE-ESSAI-BASCULE.md)**

Commit ${commit}`;
  checks = `## Contrôles de ce paquet\n\n${warning}\n\n${unchecked}\n\n**Contrôles automatiques de ce commit.** ${result}\n`;
  const tried = /rejoué|été (?:essayé|vérifié)|: essayé/u;
  // Les essais racontés par le guide ont porté sur un autre commit : leurs phrases sont retirées.
  guide = guide.split('\n').map(line => line.replaceAll(' : essayé, ', ' : ').split(/(?<=\.) /u).filter(sentence => !tried.test(sentence)).join(' ')).join('\n');
  // La mise à jour automatique ne prend qu’une version contrôlée : ici, la commande à coller en installerait une autre. Reste le ZIP à la main.
  guide = guide.replace(/^\*\*Sous Windows : une seule commande\.\*\*[^]*?(?=^\*\*Avec le ZIP, à la main\.\*\*)/mu, '');
  if (guide.includes('mise-a-jour.ps1')) stop('Le guide propose encore la mise à jour automatique.');
  guide = guide.replace(/^# .+$/mu, title => `${title}\n\n${warning} Lire d’abord [ce qui n’a pas été vérifié](#contrôles-de-ce-paquet).`);
}

writeFileSync(join(work, 'guide.md'), guide);
writeFileSync(join(work, 'controles.md'), checks);
const mount = ['--volume', `${cache}:/cache`];
mkdirSync(cache, { recursive: true });
if (!process.env.PREVERSION_TRIVY_READY) run('docker', ['run', '--rm', ...mount, trivy, 'image', '--cache-dir', '/cache', '--download-db-only', '--quiet']);
const built = join(work, 'paquet');
run('scripts/agent/preversion.sh', [commit, built, join(work, 'controles.md')], {
  stdio: ['ignore', 'inherit', 'inherit'],
  env: { ...process.env, GH_TOKEN: '', TRIVY_IMAGE: trivy, TRIVY_CACHE: cache, PREVERSION_GUIDE: join(work, 'guide.md'), PREVERSION_IMAGE: archive ?? '' },
});

const scan = JSON.parse(run('docker', ['run', '--rm', '--network', 'none', '--volume', `${built}/paquet:/paquet:ro`, ...mount, trivy, 'image', '--cache-dir', '/cache', '--offline-scan',
  '--skip-db-update', '--skip-java-db-update', '--skip-version-check', '--quiet', '--scanners', 'vuln,secret', '--format', 'json', '--input', '/paquet/canevif-linux-amd64.tar']));
const flaws = (scan.Results ?? []).flatMap(result => result.Vulnerabilities ?? []);
// Une image lue de travers donnerait un relevé vide, qui passerait pour une image saine.
if (!(scan.Results ?? []).some(result => result.Class === 'os-pkgs')) stop('Le relevé des failles n’a pas lu le système de l’image.');
if (scan.Results.some(result => result.Secrets?.length)) stop('Un secret est présent dans l’image.');
const grave = flaws.filter(flaw => ['HIGH', 'CRITICAL'].includes(flaw.Severity));
const refused = grave.filter(flaw => flaw.VulnerabilityID !== accepted.id || flaw.Severity !== 'HIGH' || flaw.PkgName !== accepted.name);
if (refused.length) stop(`Faille haute ou critique sans accord : ${[...new Set(refused.map(flaw => `${flaw.VulnerabilityID} (${flaw.PkgName})`))].join(', ')}. Rien n’est publié.`);
if (grave.some(flaw => flaw.FixedVersion || flaw.InstalledVersion !== accepted.version)) stop(`${accepted.id} a un correctif, ou vise une autre version de la bibliothèque : l’accord EXC-02 ne la couvre plus.`);
if (grave.length && today > accepted.until) stop(`L’accord EXC-02 sur ${accepted.id} a pris fin le 21 janvier 2027.`);
const image = `canevif:recette-${short}`;
// L’image livrée n’a pas de shell : Node y lit les dossiers de langues et les réglages.
const languages = run('docker', ['run', '--rm', '--network', 'none', '--entrypoint', 'node', image, '-e',
  `const fs = require('fs'), found = Object.keys(process.env).filter(name => /^(LANG|LC_)/.test(name));
  for (const folder of ['/usr/lib/locale', '/usr/share/locale', '/usr/share/i18n']) if (fs.existsSync(folder))
    found.push(...fs.readdirSync(folder, { recursive: true, withFileTypes: true }).filter(entry => !entry.isDirectory()).map(entry => entry.name));
  console.log(found.join(' '))`]).trim();
if (languages) stop('Une langue système est installée dans l’image : l’accord EXC-02 ne la couvre pas.');

const config = JSON.parse(run('tar', ['-xOf', join(built, 'paquet/canevif-linux-amd64.tar'), 'manifest.json']))[0].Config.match(/[0-9a-f]{64}/u)[0];
const count = severity => flaws.filter(flaw => flaw.Severity === severity).length;
// Lue par -MettreAJour, scripts/windows/mise-a-jour.ps1 : sans elle, aucune installation ne prend cette version.
if (controlled) page += '\n\n<!-- canevif:controlee -->';
page += `

---
Failles relevées de nouveau à la publication, le ${day} : ${count('CRITICAL')} critique, ${count('HIGH')} haute${grave.length ? ` (${accepted.id}, [accord EXC-02](${site}/blob/${branch}/docs/security/controls.md))` : ''}, aucun secret. Image \`sha256:${config}\`${controlled && !rebuilt ? '' : ', **absente du registre des contrôles**'}.

**Code exact de cette version : [${short}](${site}/tree/${commit}).** Les archives « Source code » que GitHub ajoute ci-dessous n’en viennent pas : GitHub n’autorise le bouton à poser son étiquette que sur la branche par défaut.`;

mkdirSync(out);
const names = [`canevif-essai-${short}.zip`, 'GUIDE-ESSAI-BASCULE.md', 'SBOM-CANEVIF.cdx.json', 'SHA256-TELECHARGEMENTS.txt'];
for (const name of names) copyFileSync(join(built, name), join(out, name));
const publication = JSON.stringify({ commit, prepared: new Date().toISOString(), tag, title: `Canevif — recette ${short}`, body: page,
  files: Object.fromEntries(names.map(name => [name, sha256(readFileSync(join(out, name)))])) }, null, 2);
writeFileSync(join(out, 'publication.json'), publication);
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `outils=${head}\nempreinte=${sha256(publication)}\n`);
console.log(`${tag} prête${rebuilt ? ', image reconstruite' : ''}.`);
