// Le bouton « Publier une préversion », joué avec un faux gh et un faux docker : rien ne sort de la machine.
import { sealedName } from '../../server/former-name.mjs';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const workflow = name => readFileSync(join(root, '.github/workflows', name), 'utf8');
const sha256 = content => createHash('sha256').update(content).digest('hex');
const controlled = 'Dernière préversion contrôlée', latest = 'Dernier état du développement, non contrôlé';
const accepted = { VulnerabilityID: 'CVE-2026-146838', PkgName: 'libc6', InstalledVersion: '2.41-12+deb13u6', Severity: 'HIGH' };
const digest = 'ab'.repeat(32);
const linux = process.platform === 'linux' ? {} : { skip: 'le flux tourne sous Linux' };
let folder, repo, bin, commit, head, state;

const fakeGh = `#!/usr/bin/env node
const fs = require('fs'), file = process.env.FAKE_STATE, state = JSON.parse(fs.readFileSync(file, 'utf8'));
const args = process.argv.slice(3), path = args.find(arg => !arg.startsWith('-')).replace(/^repos\\/jpfroud\\/MonApp\\//, '');
const option = name => args[args.indexOf(name) + 1], method = args.includes('--method') ? option('--method') : 'GET';
const save = () => fs.writeFileSync(file, JSON.stringify(state)), answer = value => { save(); process.stdout.write(typeof value === 'string' ? value : JSON.stringify(value)); process.exit(0); };
state.calls.push(method + ' ' + path);
const body = () => JSON.parse(fs.readFileSync(0, 'utf8')), refuse = text => { save(); console.error(text); process.exit(1); };
let found;
if (path.startsWith('git/matching-refs/tags/')) answer(state.tags.map(tag => ({ ref: 'refs/tags/' + tag })));
if (path.startsWith('actions/artifacts?')) answer({ artifacts: state.artifacts });
if (found = path.match(/^actions\\/artifacts\\/(\\d+)\\/zip$/)) { save(); process.stdout.write(fs.readFileSync(state.zip)); return; }
if (path.startsWith('actions/workflows/product.yml/runs?')) answer({ workflow_runs: state.passes.filter(pass => path.includes(pass.head_sha)) });
if (found = path.match(/^actions\\/runs\\/(\\d+)\\/jobs/)) answer({ jobs: state.jobs });
if (found = path.match(/^actions\\/runs\\/(\\d+)$/)) answer(state.runs[found[1]]);
if (path.startsWith('releases?')) answer(state.releases);
if (path === 'releases' && method === 'POST') { const release = { ...body(), id: 7, html_url: 'https://exemple.invalid/7', upload_url: 'https://uploads.github.com/repos/jpfroud/MonApp/releases/7/assets{?name,label}' }; state.releases.push(release); answer(release); }
if (path.startsWith('https://uploads.github.com/')) {
  if (state.assets.length === state.cutAfter) refuse('connexion coupée');
  const content = fs.readFileSync(option('--input')); state.assets.push({ id: state.assets.length + 1, name: new URL(path).searchParams.get('name'), content: (state.corrupt ? Buffer.from('abîmé') : content).toString('base64') }); answer({});
}
if (/^releases\\/7\\/assets/.test(path)) answer(state.assets.map(({ id, name }) => ({ id, name })));
if (found = path.match(/^releases\\/assets\\/(\\d+)$/)) { save(); process.stdout.write(Buffer.from(state.assets.find(asset => asset.id === Number(found[1])).content, 'base64')); return; }
if (path === 'releases/7') {
  const release = state.releases.find(({ id }) => id === 7);
  if (method === 'DELETE') { state.releases = state.releases.filter(({ id }) => id !== 7); answer(''); }
  if (method === 'PATCH') { Object.assign(release, body()); save(); if (state.lostAnswer) refuse('réponse perdue'); }
  answer(release);
}
refuse('appel inattendu : ' + method + ' ' + path);
`;
const fakeDocker = `#!/usr/bin/env node
const fs = require('fs'), args = process.argv.slice(2), state = JSON.parse(fs.readFileSync(process.env.FAKE_STATE, 'utf8')), loaded = process.env.FAKE_STATE + '.image';
const option = name => args[args.indexOf(name) + 1];
if (args[0] === 'load') fs.copyFileSync(option('--input'), loaded);
else if (args[0] === 'buildx') { fs.copyFileSync(state.tar, loaded); fs.writeFileSync(loaded + '.construite', ''); }
else if (args[0] === 'save') fs.copyFileSync(loaded, option('--output'));
else if (args[0] === 'image') { if (!fs.existsSync(loaded)) process.exit(1); console.log(state.revision); }
else if (args.includes('cyclonedx')) console.log('{}');
else if (args.includes('json')) console.log(JSON.stringify(state.scan));
else if (args.includes('node')) console.log(state.languages);
else if (!args.includes('--download-db-only')) process.exit(1);
`;

before(() => {
  if (linux.skip) return;
  folder = mkdtempSync(join(tmpdir(), 'canevif-bouton-'));
  repo = join(folder, 'depot'); bin = join(folder, 'bin');
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Essai', '-c', 'user.email=essai@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: repo, encoding: 'utf8' }).trim();
  execFileSync('git', ['clone', '--quiet', '--shared', root, repo], { stdio: 'ignore' });
  git('remote', 'set-url', 'origin', 'https://github.com/jpfroud/MonApp');
  // La préversion contrôlée date d’avant PostgreSQL seul et les nouveaux noms ; le développement, d’après.
  writeFileSync(join(repo, 'compose.postgres.yaml'), 'services: {}\n');
  rmSync(join(repo, 'server/former-installation.mjs'), { force: true });
  git('add', '--all'); git('commit', '--quiet', '--message', 'Avant');
  commit = git('rev-parse', 'HEAD');
  rmSync(join(repo, 'compose.postgres.yaml'));
  cpSync(join(root, 'server/former-installation.mjs'), join(repo, 'server/former-installation.mjs'));
  for (const path of ['scripts/agent', '.github/workflows', 'docs/operations']) cpSync(join(root, path), join(repo, path), { recursive: true });
  const write = (path, text) => writeFileSync(join(repo, path), text);
  write('.github/workflows/preversion.yml', workflow('preversion.yml').replace(/(PREVERSION_COMMIT: )\w+/u, `$1${commit}`));
  // Au changement de nom, deux guides se suivent : celui de la version contrôlée, à l’ancien nom, et celui du développement.
  const guide = readFileSync(join(root, 'docs/operations/guide-preversion.md'), 'utf8');
  write('docs/operations/guide-preversion-suivante.md', guide);
  write('docs/operations/guide-preversion.md', guide.replaceAll('deployment/canevif', `deployment/${sealedName}`));
  write('docs/operations/page-preversion.md', `Page [guide](https://github.com/jpfroud/MonApp/releases/download/recette-canevif-${commit.slice(0, 7)}/G.md), [passe](https://github.com/jpfroud/MonApp/actions/runs/1)\n\nCommit ${commit}\n`);
  write('docs/operations/controles-preversion.md', '## Contrôles de ce paquet\n\nTout va bien ([passe](https://github.com/jpfroud/MonApp/actions/runs/1), [image](https://github.com/jpfroud/MonApp/actions/runs/2)).\n');
  write('docs/security/controls.md', `| **EXC-02** · scan | commit \`${commit.slice(0, 8)}\`, \`sha256:${digest}\` |\n`);
  git('add', '--all'); git('commit', '--quiet', '--message', 'Essai');
  head = git('rev-parse', 'HEAD');
  mkdirSync(bin);
  for (const [name, text] of Object.entries({ gh: fakeGh, docker: fakeDocker })) { writeFileSync(join(bin, name), text); chmodSync(join(bin, name), 0o755); }
  writeFileSync(join(folder, 'manifest.json'), JSON.stringify([{ Config: `blobs/sha256/${digest}`, RepoTags: ['canevif:essai'] }]));
  execFileSync('tar', ['-cf', 'canevif-linux-amd64.tar', 'manifest.json'], { cwd: folder });
  execFileSync('zip', ['-q', 'image.zip', 'canevif-linux-amd64.tar'], { cwd: folder });
});
after(() => folder && rmSync(folder, { recursive: true, force: true }));
beforeEach(() => {
  if (linux.skip) return;
  const zip = join(folder, 'image.zip');
  state = {
    calls: [], tags: [], releases: [], assets: [], jobs: [], passes: [], languages: '', zip, tar: join(folder, 'canevif-linux-amd64.tar'), revision: commit,
    artifacts: [{ id: 5, expired: false, digest: `sha256:${sha256(readFileSync(zip))}`, workflow_run: { id: 2, repository_id: 9, head_repository_id: 9 } }],
    runs: { 1: { path: '.github/workflows/product.yml', head_sha: commit }, 2: { path: '.github/workflows/preversion.yml', event: 'push', head_sha: head } },
    scan: { Results: [{ Class: 'os-pkgs', Vulnerabilities: [accepted, { VulnerabilityID: 'CVE-1', PkgName: 'x', Severity: 'LOW' }] }] },
  };
});

let turn = 0;
function play(script, args, env = {}) {
  const file = join(folder, 'etat.json');
  writeFileSync(file, JSON.stringify(state));
  const result = spawnSync(process.execPath, [join(repo, 'scripts/agent/bouton', script), ...args], { encoding: 'utf8',
    env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}`, FAKE_STATE: file, GITHUB_REPOSITORY: 'jpfroud/MonApp', GITHUB_OUTPUT: '', GITHUB_STEP_SUMMARY: '', HTTPS_PROXY: '', PREVERSION_TODAY: '2026-12-24', ...env } });
  state = JSON.parse(readFileSync(file, 'utf8'));
  return { code: result.status, text: result.stdout + result.stderr };
}
function prepare(version = controlled, env) {
  const out = join(folder, `sortie-${turn += 1}`), image = join(folder, 'etat.json.image');
  for (const file of [image, `${image}.construite`]) rmSync(file, { force: true });
  const result = play('preparer.mjs', [out], { VERSION: version, TRIVY_CACHE: join(folder, 'trivy'), ...env });
  const path = join(out, 'publication.json');
  return { ...result, out, built: existsSync(`${image}.construite`), publication: existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null, guide: existsSync(path) ? readFileSync(join(out, 'GUIDE-ESSAI-BASCULE.md'), 'utf8') : '' };
}
const publish = out => play('publier.mjs', [out], { EMPREINTE: sha256(readFileSync(join(out, 'publication.json'))) });
const clean = out => play('publier.mjs', [out, '--nettoyer']);
const stopped = (result, reason) => { assert.equal(result.code, 1, result.text); assert.match(result.text, reason); assert.equal(result.publication, null); };

test('le bouton n’a pas d’autre déclencheur, et seule la tâche qui publie peut écrire', () => {
  const button = workflow('publier-preversion.yml'), flow = workflow('publication-preversion.yml');
  assert.match(button, /^on:\r?\n {2}workflow_dispatch:$/mu);
  assert.match(flow, /^on:\r?\n {2}workflow_call:$/mu);
  for (const text of [button, flow]) assert.doesNotMatch(text, /^ {2}(push|pull_request\w*|schedule|release|create|workflow_run|repository_dispatch):/mu);
  assert.match(button, /uses: jpfroud\/MonApp\/\.github\/workflows\/publication-preversion\.yml@codex\/canevif-suite-v3/u);
  assert.deepEqual([...button.matchAll(/^ {10}- (.+?)\r?$/gmu)].map(match => match[1]), [controlled, latest]);
  assert.match(flow, /^permissions: \{\}\r?$/mu);
  const [preparation, publication] = flow.split(/^ {2}publier:\r?$/mu);
  assert.doesNotMatch(preparation, /: write/u);
  assert.deepEqual([...publication.matchAll(/^ {6}(\w+): (?:write|read)\r?$/gmu)].map(match => match[0].trim()), ['contents: write']);
  for (const task of [preparation, publication]) assert.match(task, /github\.actor != github\.repository_owner \|\| github\.triggering_actor != github\.repository_owner/u);
  assert.doesNotMatch(flow, /secrets\./u);
  const [url] = readFileSync(join(root, 'docs/operations/bouton-preversion.md'), 'utf8').match(/https:\/\/github\.com\/jpfroud\/MonApp\/new\/[^)]+/u);
  assert.equal(new URL(url).searchParams.get('value'), button.replaceAll('\r\n', '\n'), 'l’adresse préremplie pose exactement ce fichier');
  for (const [, action] of flow.matchAll(/uses: (.+)/gu)) assert.match(action, /@[0-9a-f]{40} # v/u);
});

test('la version contrôlée reprend l’image gardée, puis passe de brouillon à page publique', linux, () => {
  const ready = prepare();
  assert.equal(ready.code, 0, ready.text);
  assert.equal(ready.built, false);
  assert.match(ready.publication.body, new RegExp(`Commit ${commit}`, 'u'));
  assert.match(ready.guide, /Tout va bien/u);
  assert.doesNotMatch(ready.publication.body + ready.guide, /reconstruite|Version non contrôlée/u);
  assert.match(ready.publication.body, /<!-- canevif:controlee -->/u, 'la mise à jour automatique peut la prendre');
  assert.ok(state.calls.every(call => call.startsWith('GET ')), 'la préparation ne fait que lire');
  assert.equal(publish(ready.out).code, 0);
  const [release] = state.releases;
  assert.deepEqual([release.draft, release.prerelease, release.make_latest, release.tag_name], [false, true, 'false', `recette-canevif-${commit.slice(0, 7)}`]);
  assert.equal(release.target_commitish, undefined, 'GitHub refuserait ce commit au jeton d’Actions');
  assert.equal(state.assets.length, 4);
  assert.match(clean(ready.out).text, /en ligne malgré/u);
  assert.equal(state.releases.length, 1, 'le nettoyage ne retire jamais une page en ligne');
});

test('étiquette, page ou brouillon déjà pris : arrêt, rien n’est remplacé', linux, () => {
  const tag = `recette-canevif-${commit.slice(0, 7)}`, ready = prepare();
  state.tags = [tag];
  stopped(prepare(), /existe déjà/u);
  assert.equal(publish(ready.out).code, 1);
  state.tags = []; state.releases = [{ id: 3, tag_name: tag, draft: true }];
  assert.match(publish(ready.out).text, /existe déjà/u);
  clean(ready.out);
  assert.deepEqual(state.releases.map(({ id }) => id), [3]);
  assert.ok(state.calls.every(call => call.startsWith('GET ')));
});

test('artefact expiré, ou venu d’ailleurs : image reconstruite, et la page le dit', linux, () => {
  const [artifact] = state.artifacts;
  for (const artifacts of [[], [{ ...artifact, expired: true }], [{ ...artifact, workflow_run: { ...artifact.workflow_run, head_repository_id: 8 } }]]) {
    state.artifacts = artifacts;
    const ready = prepare();
    assert.equal(ready.code, 0, ready.text);
    assert.equal(ready.built, true);
    assert.match(ready.publication.body, /^\*\*Image reconstruite le 24 décembre 2026/u);
    assert.match(ready.guide, /Contrôles de ce paquet\n\n\*\*Image reconstruite/u);
  }
  state.artifacts = [{ ...artifact, digest: 'sha256:autre' }];
  stopped(prepare(), /empreinte de son artefact/u);
});

test('faille nouvelle, accord terminé, correctif paru, secret, langue ou relevé vide : arrêt', linux, () => {
  const scan = (...flaws) => ({ Results: [{ Class: 'os-pkgs', Vulnerabilities: flaws }] });
  for (const flaw of [{ ...accepted, VulnerabilityID: 'CVE-9' }, { ...accepted, VulnerabilityID: 'CVE-9', Severity: 'CRITICAL' }, { ...accepted, Severity: 'CRITICAL' }, { ...accepted, PkgName: 'autre' }]) {
    state.scan = scan(accepted, flaw);
    stopped(prepare(), /sans accord/u);
  }
  for (const change of [{ FixedVersion: '2.41-13' }, { InstalledVersion: '2.42' }]) {
    state.scan = scan({ ...accepted, ...change });
    stopped(prepare(), /ne la couvre plus/u);
  }
  state.scan = scan(accepted);
  assert.equal(prepare(controlled, { PREVERSION_TODAY: '2027-01-21' }).code, 0);
  stopped(prepare(controlled, { PREVERSION_TODAY: '2027-01-22' }), /pris fin/u);
  state.scan = scan();
  assert.equal(prepare(controlled, { PREVERSION_TODAY: '2027-01-22' }).code, 0, 'sans la faille, la date ne compte pas');
  state.scan = {};
  stopped(prepare(), /n’a pas lu/u);
  state.scan = { Results: [{ Class: 'os-pkgs' }, { Class: 'secret', Secrets: [{}] }] };
  stopped(prepare(), /secret/u);
  state.scan = scan(accepted); state.languages = 'he_IL';
  stopped(prepare(), /langue/u);
});

test('une version à l’ancien nom garde son guide et son paquet, une version renommée exige le sien', linux, () => {
  const ready = prepare();
  assert.equal(ready.code, 0, ready.text);
  assert.match(ready.guide, new RegExp(`deployment/${sealedName}\\b`, 'u'));
  assert.doesNotMatch(execFileSync('unzip', ['-l', join(ready.out, `canevif-essai-${commit.slice(0, 7)}.zip`)], { encoding: 'utf8' }), /passage-ancien-nom/u);
  const path = join(repo, '.github/workflows/preversion.yml'), kept = readFileSync(path, 'utf8');
  writeFileSync(path, kept.replace(commit, head));
  stopped(prepare(), /doit d’abord remplacer guide-preversion\.md/u);
  writeFileSync(path, kept);
  state.revision = head;
  const next = prepare(latest);
  assert.match(next.guide, /deployment\/canevif\b/u);
  assert.match(execFileSync('unzip', ['-l', join(next.out, `canevif-essai-${head.slice(0, 7)}.zip`)], { encoding: 'utf8' }), /scripts\/passage-ancien-nom\.sh/u);
});

test('les résultats d’un autre commit ne sont jamais publiés', linux, () => {
  state.runs[1].head_sha = head;
  stopped(prepare(), /ne sont pas ceux/u);
});

test('l’état non contrôlé dit d’abord ce qui manque, avec la CI de son propre commit', linux, () => {
  state.revision = head;
  state.passes = [{ id: 30, head_sha: head, status: 'completed', conclusion: 'failure', event: 'pull_request' }, { id: 50, head_sha: head, status: 'completed', conclusion: 'success', head_repository: { full_name: 'autre/Canevif' } }, { id: 20, head_sha: head, status: 'completed', conclusion: 'success' }, { id: 40, head_sha: commit, status: 'completed', conclusion: 'success' }];
  for (const pass of state.passes) pass.head_repository ??= { full_name: 'jpfroud/MonApp' };
  state.jobs = [{ name: 'unité', conclusion: 'success' }, { name: 'firefox 2', conclusion: 'failure' }, { name: 'CI Success', conclusion: null }];
  const ready = prepare(latest);
  assert.equal(ready.code, 0, ready.text);
  const { body } = ready.publication;
  assert.doesNotMatch(body + ready.guide, /canevif:controlee|mise-a-jour\.ps1/u, 'jamais prise par la mise à jour automatique');
  assert.match(body, /^\*\*Version non contrôlée\*\*/u);
  assert.match(body, /le retour à une version plus ancienne\*\* : il n’a pas été essayé/u);
  assert.match(body, /runs\/30\) : \*\*pas réussie\*\*, jouée sur ce commit fusionné avec la branche par défaut\. Tâches : 1 en réussite, 1 en échec, 1 non terminées ou non jouées\. En échec : firefox 2\./u);
  assert.doesNotMatch(body + ready.guide, /Tout va bien|runs\/(1|20|40|50)\)/u);
  assert.doesNotMatch(ready.guide, /rejoué|été essayé avec|été vérifié avec/u);
  assert.match(body, /absente du registre/u);
  assert.match(ready.guide, /^# .+\n\n\*\*Version non contrôlée\*\*/u);
  // La base part vide : c’est dit sur la page et en tête du guide, avant toute commande. La préversion contrôlée garde son propre guide.
  assert.match(body, /base PostgreSQL vide/u);
  assert.match(ready.guide.split('```')[0], /base PostgreSQL vide[\s\S]+part d’une base vide/u);
  assert.match(ready.guide, /^# Essayer Canevif sur PostgreSQL$/mu);
  state.revision = commit;
  const former = prepare();
  const own = readFileSync(new URL('../../docs/operations/guide-preversion.md', import.meta.url), 'utf8').split('\n')[0];
  assert.equal(former.guide.split('\n')[0], own);
  assert.doesNotMatch(former.guide, /Version non contrôlée/u);
  assert.match(execFileSync('unzip', ['-l', join(former.out, `canevif-essai-${commit.slice(0, 7)}.zip`)], { encoding: 'utf8' }), /compose\.postgres\.yaml/u);
  state.revision = head;
  state.passes = [];
  assert.match(prepare(latest).publication.body, /Aucune passe/u);
  stopped(prepare('autre'), /Choix inconnu/u);
});

test('envoi coupé ou fichier abîmé : aucune page visible, brouillon supprimé', linux, () => {
  const ready = prepare();
  for (const fault of [{ cutAfter: 2 }, { corrupt: true }]) {
    Object.assign(state, { assets: [], cutAfter: undefined, corrupt: false }, fault);
    assert.equal(publish(ready.out).code, 1);
    assert.equal(state.releases[0].draft, true);
    assert.match(clean(ready.out).text, /rien n’est en ligne/u);
    assert.deepEqual(state.releases, []);
  }
  Object.assign(state, { assets: [], corrupt: false, lostAnswer: true });
  assert.equal(publish(ready.out).code, 1);
  assert.match(clean(ready.out).text, /en ligne malgré/u);
  assert.equal(state.releases.length, 1);
});

test('un fichier changé entre les deux tâches n’est pas publié', linux, () => {
  const ready = prepare();
  writeFileSync(join(ready.out, 'GUIDE-ESSAI-BASCULE.md'), 'autre');
  assert.match(publish(ready.out).text, /a changé/u);
  assert.equal(play('publier.mjs', [ready.out], { EMPREINTE: 'autre' }).code, 1);
  const late = play('publier.mjs', [prepare().out], { EMPREINTE: sha256(readFileSync(join(folder, `sortie-${turn}`, 'publication.json'))), PREVERSION_NOW: new Date(Date.now() + 3 * 3600 * 1000).toISOString() });
  assert.match(late.text, /trop ancienne/u);
  assert.deepEqual(state.releases, []);
});
