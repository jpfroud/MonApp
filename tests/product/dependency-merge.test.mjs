// La fusion automatique ne laisse passer que des correctifs de Dependabot, vérifiés sur leur commit exact. GitHub est imité : rien ne sort.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { refusals, reserved } from '../../scripts/ci/correctifs.mjs';
import { pages } from '../../scripts/ci/github.mjs';
import { browserJobs, choose, examine, merge, requiredJobs } from '../../scripts/ci/fusion.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const lockText = readFileSync(`${root}pnpm-lock.yaml`, 'utf8'), manifestText = readFileSync(`${root}package.json`, 'utf8');
const flow = readFileSync(`${root}.github/workflows/product.yml`, 'utf8'), browsers = browserJobs(flow), required = [...requiredJobs(flow), ...browsers];
const now = Date.parse('2026-12-26'), daysAgo = days => new Date(now - days * 86_400_000).toISOString();
const python = process.platform === 'win32' ? 'python' : 'python3';
const parsed = text => spawnSync(python, ['-I', `${root}scripts/ci/verrou.py`], { input: text, encoding: 'utf8', maxBuffer: 1 << 28 });
const before = { manifest: JSON.parse(manifestText), lock: JSON.parse(parsed(lockText).stdout) };
const integrity = `sha512-${'A'.repeat(86)}==`;
const version = name => before.manifest.dependencies[name] ?? before.manifest.devDependencies[name];
const bump = (text, by = [0, 0, 1]) => text.split('.').map((part, index) => Number(part) + by[index]).join('.');

/** Une mise à jour comme pnpm l’écrit : la version change partout, l’empreinte aussi. */
function updated(changes, edit = () => {}) {
  let manifest = manifestText, lock = lockText.replaceAll('\r\n', '\n');
  for (const [name, from, to] of changes) {
    const key = name.startsWith('@') ? `'${name}@${from}':` : `${name}@${from}:`;
    assert.ok(lock.includes(`\n  ${key}`), `${name}@${from} est dans le verrou`);
    lock = lock.replace(new RegExp(`(\\n {2}${key.replaceAll('.', '\\.').replaceAll('/', '\\/')}\\n {4}resolution: \\{integrity: )[^}]+`, 'u'), `$1${integrity}`)
      .replaceAll(`${name}@${from}`, `${name}@${to}`).replaceAll(`${name}: ${from}`, `${name}: ${to}`).replaceAll(`'${name}': ${from}`, `'${name}': ${to}`);
    if (manifest.includes(`"${name}": "${from}"`)) {
      manifest = manifest.replace(`"${name}": "${from}"`, `"${name}": "${to}"`);
      lock = lock.replace(new RegExp(`(\\n {6}'?${name.replaceAll('/', '\\/')}'?:\\n {8}specifier: )${from.replaceAll('.', '\\.')}(\\n {8}version: )${from.replaceAll('.', '\\.')}`, 'u'), `$1${to}$2${to}`);
    }
  }
  const after = { manifest: JSON.parse(manifest), lock: JSON.parse(parsed(lock).stdout) };
  edit(after);
  return { ...after, texts: { 'package.json': JSON.stringify(after.manifest), 'pnpm-lock.yaml': JSON.stringify(after.lock) } };
}
const patch = (edit) => updated([['uqr', version('uqr'), bump(version('uqr'))]], edit);

test('un correctif seul passe, une mise à jour vide non', () => {
  assert.deepEqual(refusals(before, patch()), []);
  assert.deepEqual(refusals(before, before), ['aucun paquet ne change']);
});

test('mineure, majeure, recul, préversion et 0.0.x sont refusés, même cachés dans un groupe', () => {
  const refused = (changes, reason) => assert.ok(refusals(before, updated([['uqr', version('uqr'), bump(version('uqr'))], ...changes])).some(text => reason.test(text)), String(reason));
  refused([['ws', version('ws'), bump(version('ws'), [0, 1, 0])]], /^ws : version mineure$/u);
  refused([['ws', version('ws'), bump(version('ws'), [1, 0, 0])]], /^ws : version majeure$/u);
  refused([['ws', version('ws'), `${version('ws')}-beta.1`]], /^ws : version inhabituelle$/u);
  refused([['pdfjs-dist', version('pdfjs-dist'), version('pdfjs-dist').replace(/\d+$/u, '0')]], /^pdfjs-dist : la version n’avance pas$/u);
  // Le paquet n’est pas dans package.json : seul le verrou le dit.
  const hidden = Object.keys(before.lock.packages).find(key => key.startsWith('postcss@')).slice(8);
  refused([['postcss', hidden, bump(hidden, [0, 1, 0])]], /^postcss : version mineure$/u);
  const zero = structuredClone(before), next = structuredClone(before);
  for (const [state, number] of [[zero, '0.0.1'], [next, '0.0.2']]) { state.lock.packages[`essai@${number}`] = { resolution: { integrity } }; state.lock.snapshots[`essai@${number}`] = {}; }
  assert.ok(refusals(zero, next).includes('essai : 0.0.x, tout peut changer'));
});

test('ce qui touche à l’authentification, au chiffrement, à la base, aux appels ou aux outils de contrôle reste à une personne, dépendances comprises', () => {
  for (const name of Object.keys(reserved)) assert.ok(refusals(before, updated([[name, version(name), bump(version(name))]])).includes(`${name} : réservé à une personne`), name);
  for (const name of ['oauth4webapi', 'asn1js', 'pg-protocol', 'postcss', 'playwright-core', 'axe-core']) {
    const found = Object.keys(before.lock.packages).find(key => key.startsWith(`${name}@`)).slice(name.length + 1);
    assert.ok(refusals(before, updated([[name, found, bump(found)]])).includes(`${name} : réservé à une personne`), name);
  }
});

test('un lien qui glisse entre deux versions déjà présentes est refusé', () => {
  const shift = state => { state.lock.packages['ws@8.23.0'] = { resolution: { integrity } }; state.lock.snapshots['ws@8.23.0'] = {}; return state; };
  const [old, next] = [shift(structuredClone(before)), shift(patch())];
  assert.deepEqual(refusals(old, next), []);
  const user = Object.keys(next.lock.snapshots).find(key => key.startsWith('livekit-client@'));
  old.lock.snapshots[user].dependencies.ws = version('ws'); next.lock.snapshots[user].dependencies.ws = '8.23.0';
  assert.ok(refusals(old, next).includes('les liens entre paquets changent'));
});

test('un verrou modifié autrement est refusé', () => {
  const key = `uqr@${bump(version('uqr'))}`, ws = `ws@${version('ws')}`;
  const cases = {
    'uqr : origine inhabituelle': ({ lock }) => { lock.packages[key].resolution = { integrity, tarball: 'https://exemple.invalid/a.tgz' }; },
    'ws : même version, autre contenu': ({ lock }) => { lock.packages[ws].resolution.integrity = integrity; },
    'nouveau : paquet nouveau': ({ lock }) => { lock.packages['nouveau@1.0.0'] = { resolution: { integrity } }; lock.snapshots['nouveau@1.0.0'] = {}; },
    'ws : paquet retiré': ({ lock }) => { delete lock.packages[ws]; delete lock.snapshots[ws]; },
    'les liens entre paquets changent': ({ lock }) => { lock.snapshots[key].dependencies = { ws: version('ws') }; },
    'les réglages du verrou changent': ({ lock }) => { lock.overrides = { ws: 'npm:autre@1.0.0' }; },
    'le verrou se contredit': ({ lock }) => { lock.snapshots[`autre@1.0.0`] = {}; },
    'uqr : le verrou ne suit pas package.json': ({ lock }) => { lock.importers['.'].dependencies.uqr.version = version('uqr'); },
    'package.json change ailleurs que dans les versions': ({ manifest }) => { manifest.scripts.preinstall = 'true'; },
    'un paquet est ajouté ou retiré de package.json': ({ manifest }) => { manifest.dependencies.nouveau = '1.0.0'; },
  };
  for (const [reason, edit] of Object.entries(cases)) assert.ok(refusals(before, patch(edit)).includes(reason), reason);
  assert.notEqual(parsed('packages:\n  a@1.0.0: {}\n  a@1.0.0: {}\n').status, 0, 'une clé répétée');
});

const sha = 'a'.repeat(40), tip = 'b'.repeat(40), full = 'jpfroud/canevif';
const bot = { login: 'dependabot[bot]', id: 49699333, type: 'Bot' };
const gateRule = { type: 'required_status_checks', parameters: { strict_required_status_checks_policy: true, required_status_checks: [{ context: 'CI Success', integration_id: 15368 }] } };
function github(edit = () => {}, after = patch()) {
  const repo = { full_name: full }, gate = { name: 'CI Success', status: 'completed', conclusion: 'success', head_sha: sha, app: { id: 15368 }, check_suite: { id: 70 } };
  const world = {
    pr: { number: 8, state: 'open', draft: false, user: bot, base: { ref: 'main', repo }, head: { ref: 'dependabot/npm_and_yarn/correctifs-1', sha, repo } },
    commits: [{ sha, author: bot, committer: { login: 'web-flow' }, commit: { verification: { verified: true, reason: 'valid' } } }],
    files: ['package.json', 'pnpm-lock.yaml'].map(filename => ({ filename, status: 'modified' })), reviews: [], rules: [gateRule], fork: tip,
    runs: [{ id: 5, check_suite_id: 70, pull_requests: [{ number: 8, base: { ref: 'main' } }], status: 'completed', conclusion: 'success', event: 'pull_request', path: '.github/workflows/product.yml', head_sha: sha, head_repository: repo }],
    statuses: [], publishedAt: () => ({ date: daysAgo(8), integrity }),
    jobs: [...required, 'CI Success'].filter(name => name !== 'e2e').map(name => ({ name: name === 'linux-container' ? 'linux-container / Docker' : name, conclusion: 'success' })),
    checks: [gate, { name: 'quality', status: 'completed', conclusion: 'success', app: { id: 15368 } }], writes: [],
  };
  edit(world);
  const text = (path, ref) => (ref === tip ? { 'package.json': manifestText, 'pnpm-lock.yaml': lockText } : after.texts)[path];
  const read = path => {
    if (path === '') return { default_branch: 'main' };
    if (path === 'pulls/8') return structuredClone(world.pr);
    if (path === 'rules/branches/main') return world.rules;
    if (path === 'git/ref/heads/main') return { object: { sha: tip } };
    if (path === `compare/${tip}...${world.pr.head.sha}`) return { merge_base_commit: { sha: world.fork } };
    const [, file, ref] = path.match(/^contents\/(.+)\?ref=(\w+)$/u) ?? assert.fail(`lecture inattendue : ${path}`);
    return { type: 'file', encoding: 'base64', content: Buffer.from(text(file, ref)).toString('base64') };
  };
  const lists = [['pulls?state=open', () => [world.pr]], [/^pulls\/8\/commits$/u, () => world.commits], [/^pulls\/8\/files$/u, () => world.files], [/^pulls\/8\/reviews$/u, () => world.reviews],
    [/^actions\/workflows\/product\.yml\/runs\?head_sha=/u, () => world.runs], [/^actions\/runs\/\d+\/jobs$/u, () => world.jobs], [/^commits\/\w+\/check-runs$/u, () => world.checks], [/^commits\/\w+\/status$/u, () => world.statuses]];
  const list = path => (lists.find(([name]) => (typeof name === 'string' ? name === path : name.test(path))) ?? assert.fail(`liste inattendue : ${path}`))[1]();
  const write = (path, { method, body }) => { world.writes.push([method, path, body]); return path.endsWith('/merge') ? { merged: world.merges !== false } : null; };
  return { world, read, list, write, now, publishedAt: (...asked) => world.publishedAt(...asked) };
}

test('une PR de Dependabot, verte et à jour, est choisie ; la fusion porte sur ce commit et relance la CI', () => {
  assert.ok(browsers.length === 27 && required.includes('e2e') && required.includes('security'), 'les travaux exigés sont lus');
  const { world, ...api } = github();
  assert.deepEqual(examine(8, api).reasons, []);
  assert.deepEqual(choose(api).chosen, { number: 8, sha });
  assert.deepEqual(merge(8, sha, api), { merged: true, reasons: [] });
  const [[method, path, body], dispatch] = world.writes;
  assert.deepEqual([method, path, body.sha, body.merge_method], ['PUT', 'pulls/8/merge', sha, 'squash']);
  assert.deepEqual(dispatch, ['POST', 'actions/workflows/product.yml/dispatches', { ref: 'main' }]);
});

const other = { login: 'quelquun', id: 3, type: 'User' };
const refused = {
  'faux robot, même nom': [w => { w.pr.user = { ...bot, id: 3 }; }, /ne vient pas de Dependabot/u],
  'une personne': [w => { w.pr.user = other; }, /ne vient pas de Dependabot/u],
  'commit ajouté par une personne': [w => { w.commits.push({ ...w.commits[0], author: other }); }, /un commit n’est pas de Dependabot/u],
  'auteur inventé, sans signature': [w => { w.commits[0].commit.verification = { verified: false, reason: 'unsigned' }; }, /un commit n’est pas de Dependabot/u],
  'commit signé par une autre clé': [w => { w.commits[0].committer = other; }, /un commit n’est pas de Dependabot/u],
  'dépôt copié': [w => { w.pr.head.repo = { full_name: 'autre/MonApp' }; }, /un autre dépôt/u],
  'dépôt copié effacé': [w => { w.pr.head.repo = null; }, /un autre dépôt/u],
  'autre branche visée': [w => { w.pr.base.ref = 'codex/canevif-suite-v3'; }, /ne vise pas la branche/u],
  brouillon: [w => { w.pr.draft = true; }, /n’est pas prête/u],
  'mise à jour d’une action': [w => { w.pr.head.ref = 'dependabot/github_actions/x'; }, /pas une mise à jour npm/u],
  'fichier en trop': [w => { w.files.push({ filename: '.github/workflows/product.yml', status: 'modified' }); }, /fichier imprévu/u],
  'fichier déplacé': [w => { w.files[0].status = 'renamed'; }, /fichier imprévu/u],
  'changements demandés': [w => { w.reviews = [{ state: 'CHANGES_REQUESTED' }]; }, /demandé des changements/u],
  'branche non protégée': [w => { w.rules = []; }, /fusion automatique éteinte/u],
  'règles illisibles': [w => { w.rules = null; }, /fusion automatique éteinte/u],
  'contrôle exigé d’une autre application': [w => { w.rules = [structuredClone(gateRule)]; w.rules[0].parameters.required_status_checks[0].integration_id = 1; }, /fusion automatique éteinte/u],
  'branche avancée depuis la passe': [w => { w.fork = 'c'.repeat(40); }, /a avancé depuis/u],
  'branche pas forcément à jour': [w => { w.rules = [structuredClone(gateRule)]; w.rules[0].parameters.strict_required_status_checks_policy = false; }, /fusion automatique éteinte/u],
  'règle qui exige un autre contrôle': [w => { w.rules = [structuredClone(gateRule)]; w.rules[0].parameters.required_status_checks[0].context = 'quality'; }, /fusion automatique éteinte/u],
  'PR fermée': [w => { w.pr.state = 'closed'; }, /n’est pas prête/u],
  'CI Success en double': [w => { w.checks.push(structuredClone(w.checks[0])); }, /absent, en double/u],
  'empreinte absente du registre': [w => { w.publishedAt = () => ({ date: daysAgo(8) }); }, /empreinte différente/u],
  'autre empreinte au registre': [w => { w.publishedAt = () => ({ date: daysAgo(8), integrity: 'sha512-autre' }); }, /empreinte différente/u],
  'CI jamais jouée': [w => { w.runs = []; }, /n’a pas été jouée/u],
  'CI rouge': [w => { w.runs[0].conclusion = 'failure'; }, /n’est pas verte \(failure\)/u],
  'CI annulée': [w => { w.runs[0].conclusion = 'cancelled'; }, /n’est pas verte \(cancelled\)/u],
  'CI relancée, pas finie': [w => { w.runs.push({ ...w.runs[0], id: 6, status: 'in_progress', conclusion: null }); }, /n’est pas finie/u],
  'dernière passe rouge après une verte': [w => { w.runs.push({ ...w.runs[0], id: 6, conclusion: 'failure' }); }, /n’est pas verte/u],
  'passe lancée à la main': [w => { w.runs[0].event = 'workflow_dispatch'; }, /pas celle de cette PR/u],
  'bout en bout manquant': [w => { w.jobs = w.jobs.filter(job => !job.name.startsWith('e2e')); }, /e2e : contrôle manquant/u],
  'une seule partie manquante': [w => { w.jobs = w.jobs.filter(job => job.name !== 'e2e (webkit, 6)'); }, /e2e \(webkit, 6\) : contrôle manquant/u],
  'passe d’une autre PR, sur le même commit': [w => { w.runs.push({ ...w.runs[0], id: 6, pull_requests: [{ number: 9, base: { ref: 'autre' } }] }); }, /pas celle de cette PR/u],
  'CI Success d’une autre passe': [w => { w.checks[0].check_suite.id = 71; }, /absent, en double/u],
  'statut rouge d’un autre service': [w => { w.statuses = [{ context: 'autre', state: 'failure' }]; }, /autre : failure/u],
  'version publiée la veille': [w => { w.publishedAt = () => ({ date: daysAgo(1), integrity }); }, /moins de 7 jours/u],
  'date de publication inconnue': [w => { w.publishedAt = () => ({ integrity }); }, /moins de 7 jours/u],
  'travail ignoré': [w => { w.jobs[0].conclusion = 'skipped'; }, /: skipped/u],
  'CI Success absent': [w => { w.checks = w.checks.slice(1); }, /absent, en double/u],
  'CI Success écrit par une autre application': [w => { w.checks[0].app.id = 1; }, /absent, en double/u],
  'autre contrôle rouge': [w => { w.checks[1].conclusion = 'failure'; }, /quality : failure/u],
};
for (const [name, [edit, reason]] of Object.entries(refused)) test(`refus : ${name}`, () => {
  const { world, ...api } = github(edit);
  assert.match(examine(8, api).reasons.join(' ; '), reason);
  assert.equal(choose(api).chosen, undefined);
  assert.equal(merge(8, world.pr.head.sha, api).merged, false);
  assert.deepEqual(world.writes, [], 'rien n’est écrit');
});

test('tout paquet que le serveur charge est réservé', () => {
  const code = readdirSync(`${root}server`, { recursive: true }).filter(name => /\.m?js$/u.test(name)).map(name => readFileSync(`${root}server/${name}`, 'utf8')).join('\n');
  const used = Object.keys(before.manifest.dependencies).filter(name => new RegExp(`(?:from|import\\(|import|require\\()\\s*['"]${name}(?:/[^'"]*)?['"]`, 'u').test(code));
  assert.ok(used.includes('pg') && used.includes('ws') && used.includes('@peculiar/x509'), used.join(' '));
  assert.deepEqual(used.filter(name => !Object.hasOwn(reserved, name)), []);
});

test('une liste incomplète ou trop longue arrête l’examen', () => {
  const from = (count, total) => path => { const page = Number(path.match(/&page=(\d+)/u)[1]); return { total_count: total, items: Array(Math.max(0, Math.min(100, count - (page - 1) * 100))).fill(1) }; };
  assert.equal(pages('x', answer => answer.items, from(250, 250)).length, 250);
  assert.throws(() => pages('x', answer => answer.items, from(30, 31)), /incomplète/u);
  assert.throws(() => pages('x', answer => answer.items, from(1000, 1000)), /Trop de réponses/u);
  assert.throws(() => pages('x', answer => answer.absent, from(1, 1)), /inattendue/u);
});

test('refus : mineure cachée, commit changé après le choix, panne, fusion refusée par GitHub', () => {
  const hidden = github(undefined, updated([['uqr', version('uqr'), bump(version('uqr'))], ['ws', version('ws'), bump(version('ws'), [0, 1, 0])]]));
  assert.match(examine(8, hidden).reasons.join(), /ws : version mineure/u);
  const moved = github();
  assert.match(merge(8, 'd'.repeat(40), moved).reasons.join(), /a changé depuis le choix/u);
  assert.deepEqual(moved.world.writes, []);
  const broken = github();
  assert.match(choose({ ...broken, read: path => (path.startsWith('rules/') ? (() => { throw new Error('panne'); })() : broken.read(path)) }).lines.join(), /examen impossible/u);
  const silent = github(w => { w.publishedAt = () => { throw new Error('registre muet'); }; });
  assert.match(choose(silent).lines.join(), /examen impossible : registre muet/u);
  assert.equal(merge(8, sha, silent).merged, false);
  assert.deepEqual(silent.world.writes, []);
  const denied = github(w => { w.merges = false; });
  assert.equal(merge(8, sha, denied).merged, false);
  assert.equal(denied.world.writes.length, 1, 'la CI n’est pas relancée');
});
