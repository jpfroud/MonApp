// Le bouton « Publier une version », joué avec un faux gh et un faux docker : rien ne sort de la machine.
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
const accepted = { VulnerabilityID: 'CVE-2026-146838', PkgName: 'libc6', InstalledVersion: '2.41-12+deb13u6', Severity: 'HIGH' };
const configuration = '{"essai":true}', digest = sha256(configuration);
const linux = process.platform === 'linux' ? {} : { skip: 'le flux tourne sous Linux' };
let folder, repo, bin, commit, head, state, git;

const fakeGh = `#!/usr/bin/env node
const fs = require('fs'), file = process.env.FAKE_STATE, state = JSON.parse(fs.readFileSync(file, 'utf8'));
const args = process.argv.slice(3), path = args.find(arg => !arg.startsWith('-')).replace(/^repos\\/jpfroud\\/canevif\\//, '');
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
if (path === 'releases' && method === 'POST') { const wanted = body(); if (state.refusedAtDraft && wanted.target_commitish === state.refusedAtDraft) refuse(state.refusal); const release = { ...wanted, id: 7, html_url: 'https://exemple.invalid/7', upload_url: 'https://uploads.github.com/repos/jpfroud/canevif/releases/7/assets{?name,label}' }; state.releases.push(release); answer(release); }
if (path.startsWith('https://uploads.github.com/')) {
  if (state.assets.length === state.cutAfter) refuse('connexion coupée');
  const content = fs.readFileSync(option('--input')); state.assets.push({ id: state.assets.length + 1, name: new URL(path).searchParams.get('name'), content: (state.corrupt ? Buffer.from('abîmé') : content).toString('base64') }); answer({});
}
if (/^releases\\/7\\/assets/.test(path)) answer(state.assets.map(({ id, name }) => ({ id, name })));
if (found = path.match(/^releases\\/assets\\/(\\d+)$/)) { save(); process.stdout.write(Buffer.from(state.assets.find(asset => asset.id === Number(found[1])).content, 'base64')); return; }
if (path === 'releases/7') {
  const release = state.releases.find(({ id }) => id === 7);
  if (method === 'DELETE') { state.releases = state.releases.filter(({ id }) => id !== 7); answer(''); }
  if (method === 'PATCH') { const change = body(); if (state.refusedOnline && (change.target_commitish ?? release.target_commitish) === state.refusedOnline) refuse(state.refusal); Object.assign(release, change); save(); if (state.lostAnswer) refuse('réponse perdue'); }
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
else if (args.at(-1) === '--version') console.log('v24.24.0');
else if (args.includes('node')) console.log(args.at(-1).includes('gconv') ? state.modules : state.languages);
else if (!args.includes('--download-db-only')) process.exit(1);
`;

before(() => {
  if (linux.skip) return;
  folder = mkdtempSync(join(tmpdir(), 'canevif-bouton-'));
  repo = join(folder, 'depot'); bin = join(folder, 'bin');
  git = (...args) => execFileSync('git', ['-c', 'user.name=Essai', '-c', 'user.email=essai@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: repo, encoding: 'utf8' }).trim();
  execFileSync('git', ['clone', '--quiet', '--shared', root, repo], { stdio: 'ignore' });
  git('remote', 'set-url', 'origin', 'https://github.com/jpfroud/canevif');
  // Le code de cet essai, même pas encore enregistré. Son numéro : 1.0.0, couvert par EXC-06.
  const write = (path, text) => writeFileSync(join(repo, path), text);
  for (const path of ['scripts', '.github', 'docs/operations', 'kubernetes', 'server']) { rmSync(join(repo, path), { recursive: true, force: true }); cpSync(join(root, path), join(repo, path), { recursive: true }); }
  write('package.json', JSON.stringify({ ...JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')), version: '1.0.0' }));
  git('add', '--all'); git('commit', '--quiet', '--allow-empty', '--message', 'Version');
  commit = git('rev-parse', 'HEAD');
  write('scripts/agent/bouton/version.json', JSON.stringify({ publiee: commit, suivante: commit }));
  write('docs/operations/publication/page.md', `Page [guide](https://github.com/jpfroud/canevif/releases/download/v1.0.0/GUIDE.md), [passe](https://github.com/jpfroud/canevif/actions/runs/1)\n\nCommit ${commit}\n`);
  write('docs/operations/publication/controles.md', '## Contrôles de cette version\n\nTout va bien ([passe](https://github.com/jpfroud/canevif/actions/runs/1), [image](https://github.com/jpfroud/canevif/actions/runs/2)).\n');
  write('docs/security/controls.md', `| **EXC-02** · scan | autre |\n| **EXC-06** · scan | commit \`${commit.slice(0, 8)}\`, \`sha256:${digest}\` |\n`);
  git('add', '--all'); git('commit', '--quiet', '--message', 'Gel');
  head = git('rev-parse', 'HEAD');
  mkdirSync(bin);
  for (const [name, text] of Object.entries({ gh: fakeGh, docker: fakeDocker })) { writeFileSync(join(bin, name), text); chmodSync(join(bin, name), 0o755); }
  writeFileSync(join(folder, 'manifest.json'), JSON.stringify([{ Config: `blobs/sha256/${digest}`, RepoTags: ['canevif:essai'] }]));
  mkdirSync(join(folder, 'blobs/sha256'), { recursive: true });
  writeFileSync(join(folder, `blobs/sha256/${digest}`), configuration);
  pack('image.zip');
  // OSV imité : une faille pour la version témoin, celles de l’essai pour la vraie.
  writeFileSync(join(folder, 'osv.mjs'), `import { readFileSync } from 'node:fs';
globalThis.fetch = async (url, { body }) => { if (url !== 'https://api.osv.dev/v1/query') throw new Error(url); return Response.json({ vulns: JSON.parse(body).version === '24.24.0' ? JSON.parse(readFileSync(process.env.FAKE_STATE, 'utf8')).node : [{ id: 'témoin' }] }); };
`);
});
after(() => folder && rmSync(folder, { recursive: true, force: true }));
beforeEach(() => {
  if (linux.skip) return;
  const zip = join(folder, 'image.zip');
  state = {
    calls: [], tags: [], releases: [], assets: [], languages: '', modules: '', node: [], refusal: 'gh: Resource not accessible by integration (HTTP 403)', zip, tar: join(folder, 'canevif-linux-amd64.tar'), revision: commit,
    artifacts: [{ id: 5, expired: false, digest: `sha256:${sha256(readFileSync(zip))}`, workflow_run: { id: 2, repository_id: 9, head_repository_id: 9 } }],
    runs: { 1: { path: '.github/workflows/product.yml', head_sha: commit, status: 'completed', conclusion: 'success', head_repository: { full_name: 'jpfroud/canevif' } }, 2: { path: '.github/workflows/image-version.yml', event: 'push', head_branch: 'codex/canevif-suite-v3', head_sha: head } },
    scan: { Results: [{ Class: 'os-pkgs', Vulnerabilities: [accepted, { VulnerabilityID: 'CVE-1', PkgName: 'x', Severity: 'LOW' }] }] },
  };
});

/** Une archive d’image, telle que GitHub garde un artefact. */
function pack(name) {
  execFileSync('tar', ['-cf', 'canevif-linux-amd64.tar', 'manifest.json', 'blobs'], { cwd: folder });
  execFileSync('zip', ['-q', name, 'canevif-linux-amd64.tar'], { cwd: folder });
}
let turn = 0;
function play(script, args, env = {}) {
  const file = join(folder, 'etat.json');
  writeFileSync(file, JSON.stringify(state));
  const result = spawnSync(process.execPath, ['--import', join(folder, 'osv.mjs'), join(repo, 'scripts/agent/bouton', script), ...args], { encoding: 'utf8',
    env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}`, FAKE_STATE: file, GITHUB_REPOSITORY: 'jpfroud/canevif', GITHUB_OUTPUT: '', GITHUB_STEP_SUMMARY: '', HTTPS_PROXY: '', VERSION: '', GITHUB_SHA: head, GITHUB_REF_NAME: 'main', VERSION_JOUR: '2026-12-26', ...env } });
  state = JSON.parse(readFileSync(file, 'utf8'));
  return { code: result.status, text: result.stdout + result.stderr };
}
function prepare(env) {
  const out = join(folder, `sortie-${turn += 1}`), image = join(folder, 'etat.json.image');
  for (const file of [image, `${image}.construite`]) rmSync(file, { force: true });
  const result = play('preparer.mjs', [out], { TRIVY_CACHE: join(folder, 'trivy'), ...env });
  const path = join(out, 'publication.json');
  return { ...result, out, built: existsSync(`${image}.construite`), publication: existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null, guide: existsSync(path) ? readFileSync(join(out, 'GUIDE.md'), 'utf8') : '' };
}
const publish = out => play('publier.mjs', [out], { EMPREINTE: sha256(readFileSync(join(out, 'publication.json'))) });
const clean = out => play('publier.mjs', [out, '--nettoyer']);
const stopped = (result, reason) => { assert.equal(result.code, 1, result.text); assert.match(result.text, reason); assert.equal(result.publication, null); };

test('le bouton n’a pas d’autre déclencheur, et seule la tâche qui publie peut écrire', () => {
  const button = workflow('publier-version.yml'), flow = workflow('publication-preversion.yml');
  assert.match(button, /^on:\r?\n {2}workflow_dispatch:$/mu);
  assert.match(flow, /^on:\r?\n {2}workflow_call:$/mu);
  for (const text of [button, flow]) assert.doesNotMatch(text, /^ {2}(push|pull_request\w*|schedule|release|create|workflow_run|repository_dispatch):/mu);
  assert.match(button, /uses: \.\/\.github\/workflows\/publication-preversion\.yml\r?\n {4}with:\r?\n {6}outils: \$\{\{ github\.sha \}\}/u);
  // L’ancien bouton, avant la fusion, ne donne pas « outils » : les scripts sont alors ceux de la branche de travail.
  assert.match(flow, /ref: \$\{\{ inputs\.outils \|\| 'codex\/canevif-suite-v3' \}\}/u);
  assert.match(flow, /^permissions: \{\}\r?$/mu);
  const [preparation, publication] = flow.split(/^ {2}publier:\r?$/mu);
  assert.doesNotMatch(preparation, /: write/u);
  assert.deepEqual([...publication.matchAll(/^ {6}(\w+): (?:write|read)\r?$/gmu)].map(match => match[0].trim()), ['contents: write']);
  for (const task of [preparation, publication]) assert.match(task, /github\.actor != github\.repository_owner \|\| github\.triggering_actor != github\.repository_owner \|\| github\.ref != format\('refs\/heads\/\{0\}', github\.event\.repository\.default_branch\)/u);
  assert.doesNotMatch(flow, /secrets\./u);
  for (const [, action] of flow.matchAll(/uses: (.+)/gu)) assert.match(action, /@[0-9a-f]{40} # v/u);
  // Après la mise en ligne, l’essai sous Windows ne peut rien écrire, et reçoit le numéro publié.
  const [, after] = button.split(/^ {2}en-ligne:\r?$/mu);
  assert.match(after, /needs: version\r?\n {4}permissions:\r?\n {6}contents: read\r?\n {4}uses: \.\/\.github\/workflows\/version-en-ligne\.yml\r?\n {4}with:\r?\n {6}version: \$\{\{ needs\.version\.outputs\.numero \}\}/u);
  assert.doesNotMatch(workflow('version-en-ligne.yml'), /: write|secrets\.|github\.token/u);
});

test('la version contrôlée reprend l’image gardée, puis passe de brouillon à dernière version', linux, () => {
  const ready = prepare();
  assert.equal(ready.code, 0, ready.text);
  assert.equal(ready.built, false);
  assert.match(ready.publication.body, new RegExp(`Commit ${commit}`, 'u'));
  assert.match(ready.guide, /Tout va bien/u);
  assert.match(ready.guide, /^Version 1\.0\.0, commit/mu);
  assert.doesNotMatch(ready.publication.body + ready.guide, /reconstruite|recette|préversion|@[A-Z]+@/u);
  assert.match(ready.publication.body, /<!-- canevif:controlee -->/u, 'la mise à jour automatique peut la prendre');
  assert.match(ready.publication.body, /exception EXC-06/u);
  assert.ok(state.calls.every(call => call.startsWith('GET ')), 'la préparation ne fait que lire');
  assert.equal(publish(ready.out).code, 0);
  const [release] = state.releases;
  assert.deepEqual([release.draft, release.prerelease, release.make_latest, release.tag_name, release.name], [false, false, 'true', 'v1.0.0', 'Canevif 1.0.0']);
  assert.equal(release.target_commitish, commit, 'mêmes flux que la branche par défaut : l’étiquette est sur le commit exact');
  assert.doesNotMatch(release.body, /Source code/u);
  assert.deepEqual(state.assets.map(({ name }) => name), ['canevif-1.0.0.zip', 'installer.ps1', 'GUIDE.md', 'SBOM-CANEVIF.cdx.json', 'SHA256SUMS.txt']);
  // Ce que lit la ligne à coller porte son numéro, et sa somme est publiée avec les autres.
  const installer = readFileSync(join(ready.out, 'installer.ps1'), 'utf8');
  assert.match(installer, /\$numero = '1\.0\.0'/u);
  assert.ok(readFileSync(join(ready.out, 'SHA256SUMS.txt'), 'utf8').includes(`${sha256(installer)}  installer.ps1`));
  const inside = execFileSync('unzip', ['-l', join(ready.out, 'canevif-1.0.0.zip')], { encoding: 'utf8' });
  for (const name of ['canevif.ps1', 'canevif-kubernetes.ps1', 'mise-a-jour.ps1', 'ancien-nom.ps1', 'GUIDE.md', 'LICENSE', 'THIRD-PARTY-NOTICES.txt', 'SBOM-CANEVIF.cdx.json', 'scripts/passage-ancien-nom.sh', 'kubernetes/base/kustomization.yaml']) assert.ok(inside.includes(` ${name}\n`), name);
  assert.match(clean(ready.out).text, /online despite/u);
  assert.equal(state.releases.length, 1, 'le nettoyage ne retire jamais une page en ligne');
});

test('l’ancien bouton publie la même version ; tout autre choix, ou aucune version prête, l’arrête', linux, () => {
  const ready = prepare({ VERSION: 'Dernière préversion contrôlée' });
  assert.equal(ready.code, 0, ready.text);
  assert.equal(ready.publication.tag, 'v1.0.0');
  for (const version of ['Dernier état du développement, non contrôlé', 'autre']) stopped(prepare({ VERSION: version }), /Only a checked version/u);
  const path = join(repo, 'scripts/agent/bouton/version.json'), kept = readFileSync(path, 'utf8');
  writeFileSync(path, JSON.stringify({ publiee: null, suivante: commit }));
  stopped(prepare(), /No version is ready/u);
  // Le commit du gel lui-même n’est décrit ni par la page, ni par le registre.
  writeFileSync(path, JSON.stringify({ publiee: head, suivante: head }));
  stopped(prepare(), /does not describe/u);
  writeFileSync(path, kept);
});

test('étiquette refusée sur le commit, ou flux différents : elle va sur la branche par défaut, et la page le dit', linux, () => {
  // La branche par défaut a encore d’autres flux.
  const elsewhere = git('commit-tree', `${git('rev-parse', 'HEAD~2^{tree}')}`, '-m', 'Ailleurs');
  const changed = git('diff', '--name-only', commit, elsewhere, '--', '.github/workflows') !== '';
  const other = prepare({ GITHUB_SHA: changed ? elsewhere : '0'.repeat(40) });
  assert.equal(other.code, 0, other.text);
  assert.equal(other.publication.commit, null);
  assert.equal(publish(other.out).code, 0);
  assert.equal(state.releases[0].target_commitish, undefined, 'GitHub refuserait ce commit au jeton d’Actions');
  assert.match(state.releases[0].body, /"Source code"[^]*do not come from it/u);
  for (const refusal of ['refusedAtDraft', 'refusedOnline']) {
    Object.assign(state, { releases: [], assets: [], refusedAtDraft: undefined, refusedOnline: undefined });
    const ready = prepare();
    state[refusal] = commit;
    const done = publish(ready.out);
    assert.equal(done.code, 0, done.text);
    const [release] = state.releases;
    assert.deepEqual([release.draft, release.prerelease, release.target_commitish], [false, false, head], refusal);
    assert.match(release.body, /"Source code"[^]*do not come from it/u);
    assert.equal(release.body.match(/Code of this version/gu).length, 1);
  }
  // Une panne n’est pas un refus : rien ne se déplace.
  Object.assign(state, { releases: [], assets: [], refusedAtDraft: undefined, refusedOnline: undefined });
  const ready = prepare();
  Object.assign(state, { refusedOnline: commit, refusal: 'gh: panne (HTTP 502)' });
  assert.equal(publish(ready.out).code, 1);
  assert.equal(state.releases[0].draft, true);
});

test('étiquette, page ou brouillon déjà pris : arrêt, rien n’est remplacé', linux, () => {
  const tag = 'v1.0.0', ready = prepare();
  state.tags = [tag];
  stopped(prepare(), /already exists/u);
  assert.equal(publish(ready.out).code, 1);
  state.tags = []; state.releases = [{ id: 3, tag_name: tag, draft: true }];
  assert.match(publish(ready.out).text, /already exists/u);
  clean(ready.out);
  assert.deepEqual(state.releases.map(({ id }) => id), [3]);
  assert.ok(state.calls.every(call => call.startsWith('GET ')));
});

test('artefact expiré ou venu d’ailleurs, image au nom menteur ou à plusieurs : arrêt, jamais reconstruite', linux, () => {
  const [artifact] = state.artifacts;
  for (const artifacts of [[], [{ ...artifact, expired: true }], [{ ...artifact, workflow_run: { ...artifact.workflow_run, head_repository_id: 8 } }]]) {
    state.artifacts = artifacts;
    const refused = prepare();
    stopped(refused, /no longer keeps/u);
    assert.equal(refused.built, false);
  }
  state.artifacts = [artifact];
  state.runs[2].head_branch = 'autre';
  stopped(prepare(), /no longer keeps/u);
  state.runs[2].head_branch = 'main';
  state.artifacts = [{ ...artifact, digest: 'sha256:autre' }];
  stopped(prepare(), /digest of its artifact/u);
  // Le manifeste nomme l’empreinte du registre, mais le contenu est autre.
  const manifest = readFileSync(join(folder, 'manifest.json'), 'utf8'), config = join(folder, `blobs/sha256/${digest}`);
  const swapped = reason => {
    pack('autre.zip');
    state.zip = join(folder, 'autre.zip');
    state.artifacts = [{ ...artifact, digest: `sha256:${sha256(readFileSync(state.zip))}` }];
    stopped(prepare(), reason);
    rmSync(state.zip);
  };
  try {
    writeFileSync(config, 'piégée');
    swapped(/kept image, sha256:[0-9a-f]{64}, is not the one/u);
    writeFileSync(config, configuration);
    writeFileSync(join(folder, 'manifest.json'), JSON.stringify([...JSON.parse(manifest), ...JSON.parse(manifest)]));
    swapped(/exactly one image/u);
  } finally {
    writeFileSync(config, configuration); writeFileSync(join(folder, 'manifest.json'), manifest);
    pack('encore.zip');
  }
});

test('faille de Node ou module de conversion dans l’image : arrêt', linux, () => {
  state.node = [{ id: 'GHSA-1', aliases: ['CVE-2027-1'], database_specific: { severity: 'High' } }];
  stopped(prepare(), /Node 24\.24\.0, without an exception: CVE-2027-1/u);
  state.node = [{ id: 'GHSA-1', database_specific: { severity: 'Low' } }];
  assert.equal(prepare().code, 0);
  state.modules = '/usr/lib/gconv/CP1255.so';
  stopped(prepare(), /conversion module/u);
});

test('faille nouvelle, accord terminé, correctif paru, secret, langue ou relevé vide : arrêt', linux, () => {
  const scan = (...flaws) => ({ Results: [{ Class: 'os-pkgs', Vulnerabilities: flaws }] });
  for (const flaw of [{ ...accepted, VulnerabilityID: 'CVE-9' }, { ...accepted, VulnerabilityID: 'CVE-9', Severity: 'CRITICAL' }, { ...accepted, Severity: 'CRITICAL' }, { ...accepted, PkgName: 'autre' }]) {
    state.scan = scan(accepted, flaw);
    stopped(prepare(), /without an exception/u);
  }
  for (const change of [{ FixedVersion: '2.41-13' }, { InstalledVersion: '2.42' }]) {
    state.scan = scan({ ...accepted, ...change });
    stopped(prepare(), /no longer covers it/u);
  }
  state.scan = scan(accepted);
  assert.equal(prepare({ VERSION_JOUR: '2027-03-24' }).code, 0);
  stopped(prepare({ VERSION_JOUR: '2027-03-25' }), /ended on 24 March 2027/u);
  state.scan = scan();
  assert.equal(prepare({ VERSION_JOUR: '2027-03-25' }).code, 0, 'sans la faille, la date ne compte pas');
  state.scan = {};
  stopped(prepare(), /did not read/u);
  state.scan = { Results: [{ Class: 'os-pkgs' }, { Class: 'secret', Secrets: [{}] }] };
  stopped(prepare(), /secret/u);
  state.scan = scan(accepted); state.languages = 'he_IL';
  stopped(prepare(), /locale/u);
});

test('les résultats d’un autre commit ne sont jamais publiés', linux, () => {
  state.runs[1].head_sha = head;
  stopped(prepare(), /are not those/u);
  state.runs[1].head_sha = commit;
  for (const change of [{ conclusion: 'failure' }, { conclusion: 'cancelled' }, { status: 'in_progress', conclusion: null }]) {
    const kept = state.runs[1];
    state.runs[1] = { ...kept, ...change };
    stopped(prepare(), /is not green/u);
    state.runs[1] = kept;
  }
  const path = join(repo, 'docs/operations/publication/page.md'), kept = readFileSync(path, 'utf8');
  writeFileSync(path, kept.replace('Page', 'Page @RESULTATS@'));
  stopped(prepare(), /marker to fill in/u);
  writeFileSync(path, kept);
});

test('envoi coupé ou fichier abîmé : aucune page visible, brouillon supprimé', linux, () => {
  const ready = prepare();
  for (const fault of [{ cutAfter: 2 }, { corrupt: true }]) {
    Object.assign(state, { assets: [], cutAfter: undefined, corrupt: false }, fault);
    assert.equal(publish(ready.out).code, 1);
    assert.equal(state.releases[0].draft, true);
    assert.match(clean(ready.out).text, /nothing is online/u);
    assert.deepEqual(state.releases, []);
  }
  Object.assign(state, { assets: [], corrupt: false, lostAnswer: true });
  assert.equal(publish(ready.out).code, 1);
  assert.match(clean(ready.out).text, /online despite/u);
  assert.equal(state.releases.length, 1);
});

test('un fichier changé entre les deux tâches n’est pas publié', linux, () => {
  const ready = prepare();
  writeFileSync(join(ready.out, 'GUIDE.md'), 'autre');
  assert.match(publish(ready.out).text, /changed since/u);
  assert.equal(play('publier.mjs', [ready.out], { EMPREINTE: 'autre' }).code, 1);
  const late = play('publier.mjs', [prepare().out], { EMPREINTE: sha256(readFileSync(join(folder, `sortie-${turn}`, 'publication.json'))), VERSION_MAINTENANT: new Date(Date.now() + 3 * 3600 * 1000).toISOString() });
  assert.match(late.text, /too old/u);
  assert.deepEqual(state.releases, []);
});
