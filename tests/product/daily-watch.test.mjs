// Surveillance quotidienne : ce qu’elle retient, ce que dit son ticket, et les règles que tous les flux GitHub doivent garder.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { accepted, accordBase, accords, accordsBase, accordSqlite, accordVi, accordVim as accordVim08 } from '../../scripts/agent/bouton/accord.mjs';
import { settings } from '../../scripts/ci/reglages.mjs';
import { composedImages, grypeFlaws, late, osvFlaws, reviews, trivyFlaws } from '../../scripts/ci/surveillance.mjs';
import { controls, passState, readings, report, settle } from '../../scripts/ci/ticket.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url)), read = path => readFileSync(join(root, path), 'utf8');
const day = '2026-12-26', context = { todo: [], run: 1, complete: 'verte' };

test('chaque accord ne couvre que sa faille, ses images, et jusqu’à sa date', () => {
  const flaw = { VulnerabilityID: accepted.id, PkgName: accepted.name, InstalledVersion: accepted.version, Severity: 'HIGH' };
  const scan = found => ({ Results: [{ Class: 'os-pkgs', Type: 'debian', Vulnerabilities: [found] }, { Class: 'lang-pkgs', Type: 'node-pkg' }] });
  const count = (change, when = day, label = 'recette-canevif-17b1daa') => trivyFlaws(scan({ ...flaw, ...change }), when, { label }).alerts.length;
  assert.equal(count({}), 0);
  assert.equal(count({}, accepted.until), 0);
  assert.equal(count({}, '2027-01-22'), 1, 'accord terminé');
  for (const change of [{ FixedVersion: '9' }, { Severity: 'CRITICAL' }, { PkgName: 'libc-bin' }, { InstalledVersion: '1' }, { VulnerabilityID: 'CVE-1' }]) assert.equal(count(change), 1, JSON.stringify(change));
  for (const label of ['v1.0.0', '1.0.3']) assert.deepEqual([count({}, '2027-03-24', label), count({}, '2027-03-25', label), count({ FixedVersion: '9' }, day, label)], [0, 1, 1], label);
  for (const label of ['', '0.1.0', '1.1.0', 'v1.0.0-rc.1', 'v10.0.0', 'recette-canevif-17b1daa-x']) assert.equal(count({}, day, label), 1, `« ${label} » n’est couvert par aucun accord`);
  assert.deepEqual(accords.map(({ exception, until }) => [exception, until]), [['EXC-02', '2027-01-21'], ['EXC-06', '2027-03-24']]);
  assert.ok(read('docs/security/controls.md').split('\n').some(line => line.startsWith('| **EXC-06**') && line.includes(accepted.id) && line.includes('24 mars 2027')), 'EXC-06 est au registre');
  assert.ok(read('docs/security/controls.md').split('\n').some(line => line.startsWith('| **EXC-02**') && line.includes(accepted.id) && line.includes(accepted.version) && line.includes('21 janvier 2027')), 'le registre dit la même chose');
  assert.equal(trivyFlaws(scan(flaw), day).alerts.length, 1, 'sans étiquette, aucun accord');
  assert.throws(() => trivyFlaws({ Results: [] }, day), /n’a pas été lu/u);
  assert.throws(() => trivyFlaws({ Results: [{ Class: 'os-pkgs' }] }, day), /n’ont pas été lus/u);
  assert.throws(() => trivyFlaws(scan(flaw), day, { kind: 'gobinary' }), /n’ont pas été lus/u);
});

test('une faille de Node sans gravité connue compte comme haute', () => {
  const flaw = (severity, fixed) => ({ id: 'BIT-1', aliases: ['CVE-2'], database_specific: { severity }, affected: [{ ranges: [{ events: [{ introduced: '0' }, { fixed: '22.9.0' }, { fixed }] }] }] });
  assert.deepEqual(osvFlaws({ vulns: [flaw('High', '24.24.0'), flaw('Low', '24.24.0')] }, 'node', '24.23.0'), { alerts: [{ id: 'CVE-2', composant: 'node', version: '24.23.0', gravite: 'HIGH', corrige: '24.24.0' }], moindres: 1 });
  assert.equal(osvFlaws({ vulns: [flaw(undefined, '24.24.0')] }, 'node', '24.23.0').alerts.length, 1);
  assert.throws(() => osvFlaws({ vulns: [], next_page_token: 'x' }, 'node', '24.23.0'));
  assert.deepEqual([late('1.2.3', '1.3.9'), late('1.2.3', '1.4.0'), late('1.2.3', '2.0.0'), late('1.9.0', '1.2.0')], [false, true, true, false]);
});

test('le système de la base : la même construction est écartée, un correctif de plus ne l’est pas, une faille étudiée reste signalée', () => {
  const match = (version, versions, change = {}) => ({ vulnerability: { id: 'CVE-1', severity: 'High', fix: { versions }, ...change }, artifact: { name: 'libzstd', type: 'rpm', version, upstreams: [{ name: 'zstd' }] } });
  const scan = (...matches) => ({ distro: { name: 'centos' }, descriptor: { db: { status: { valid: true, built: '2026-12-25T06:00:00Z' } } }, matches });
  const count = (...given) => grypeFlaws(scan(match(...given)), day).alerts.length;
  assert.equal(count('1.5.5-9.el10', ['0:1.5.5-9.el10_3']), 0);
  assert.equal(grypeFlaws(scan(match('1.5.5-9.el10', ['1.5.5-9.el10_3'])), day).memes, 1, 'écartée, mais comptée');
  for (const fixes of [['1.5.5-9.el10_3.1'], ['1.5.5-10.el10_3'], [], ['1.5.5-9.el10_3', '1.5.5-9.el10_3.1']]) assert.equal(count('1.5.5-9.el10', fixes), 1, fixes.join());
  assert.equal(count('1', [], { severity: 'Unknown' }), 1);
  assert.equal(count('1', [], { severity: 'Medium' }), 0);
  const studied = [{ id: 'CVE-1', composant: 'zstd', version: '1.5.5-9.el10', corrige: null }];
  const seen = (...given) => grypeFlaws(scan(match(...given)), day, studied).alerts.map(({ etudiee }) => etudiee === true);
  assert.deepEqual(seen('1.5.5-9.el10', []), [true], 'étudiée, toujours dans le relevé');
  assert.deepEqual([seen('1.5.5-10.el10', []), seen('1.5.5-9.el10', ['1.5.5-10.el10']), seen('1.5.5-9.el10', [], { id: 'CVE-2' })], [[false], [false], [false]]);
  assert.throws(() => grypeFlaws(scan(), day), /n’a pas été lu/u);
  assert.throws(() => grypeFlaws({ ...scan(match('1', [])), distro: { name: 'alpine' } }, day), /n’a pas été lu/u);
  for (const status of [undefined, { valid: false, built: day }, { valid: true, built: '2026-12-01' }, { valid: true }]) assert.throws(() => grypeFlaws({ ...scan(match('1', [])), descriptor: { db: { status } } }, day), /base de Grype/u);
  const { points, body } = report(withAlerts('postgresql', [{ id: 'CVE-2026-1', composant: 'zstd', gravite: 'HIGH', etudiee: true }]), context);
  assert.equal(points.length, 1, 'le ticket reste ouvert');
  assert.match(body, /1 déjà étudiées[^]+Aucun accord ne les couvre ici/u);
});

test('l’accord EXC-07 couvre 17 failles d’une seule image, pour la 1.0 et jusqu’à sa date, rien d’autre', () => {
  const studied = JSON.parse(read('scripts/ci/failles-etudiees.json'));
  assert.equal(new Set(accordBase.flaws.map(({ id }) => id)).size, 17);
  const status = { valid: true, built: day }, ours = { image: accordBase.image, label: '1.0.0' };
  const match = ({ id, composant, version, corrige }, change = {}) => ({ vulnerability: { id, severity: accordBase.critical.includes(id) ? 'Critical' : 'High', fix: { versions: corrige ? [corrige] : [] }, ...change },
    artifact: { name: composant, type: 'rpm', version, upstreams: [{ name: composant }] } });
  const every = studied.filter(({ id }) => accordBase.flaws.some(flaw => flaw.id === id));
  const play = (matches, change = {}, when = day, list = studied) => grypeFlaws({ distro: { name: 'centos' }, descriptor: { db: { status: { ...status, built: when } } }, matches }, when, list, { ...ours, ...change });
  const result = (...given) => { const { alerts, accordees } = play(...given); return [alerts.length, accordees]; };
  assert.deepEqual(result(every.map(flaw => match(flaw))), [0, 17]);
  assert.deepEqual(result(every.map(flaw => match(flaw)), {}, accordBase.until), [0, 17]);
  assert.deepEqual(result(every.map(flaw => match(flaw)), {}, '2027-03-25'), [17, 0], 'accord terminé');
  for (const change of [{ label: '1.1.0' }, { label: '' }, { label: '1.0.0-rc.1' }, { image: '' }, { image: accordBase.image.replace('def1', 'def2') }]) assert.deepEqual(result(every.map(flaw => match(flaw)), change), [17, 0], JSON.stringify(change));
  const zstd = every.find(({ composant }) => composant === 'zstd');
  for (const [flaw, change] of [[{ ...zstd, id: 'CVE-2026-1' }], [{ ...zstd, version: '1.5.5-10.el10' }], [{ ...zstd, corrige: '1.5.5-10.el10_3' }], [{ ...zstd, composant: 'autre' }], [zstd, { severity: 'Critical' }]]) {
    assert.deepEqual(result([match(flaw, change)]), [1, 0], JSON.stringify([flaw, change]));
  }
  // Étudier une faille de plus ne l’accepte pas.
  const more = { ...zstd, id: 'CVE-2026-1' };
  assert.deepEqual(result([match(more)], {}, day, [...studied, more]), [1, 0]);
  assert.ok(read('compose.yaml').includes(accordBase.image), 'l’image livrée est celle de l’accord');
  const line = read('docs/security/controls.md').split('\n').find(text => text.startsWith('| **EXC-07**'));
  for (const part of [accordBase.image, '24 mars 2027', ...accordBase.flaws.map(({ id }) => id.slice(9))]) assert.ok(line?.includes(part), `le registre dit ${part}`);
  assert.ok(!accords.some(({ exception }) => exception === 'EXC-07'), 'jamais pour l’image de Canevif');
});

const vim = ['vim', '9.1.083-26.el10'];
for (const [exception, accordVim, id, composant, version] of [['EXC-08', accordVim08, 'CVE-2026-155333', ...vim], ['EXC-09', accordVi, 'CVE-2026-160591', ...vim], ['EXC-10', accordSqlite, 'CVE-2026-159452', 'sqlite', '3.46.1-7.el10']]) test(`l’accord ${exception} couvre une seule faille de ${composant}, même image, mêmes versions, même date, sans élargir EXC-07`, () => {
  const studied = JSON.parse(read('scripts/ci/failles-etudiees.json'));
  assert.deepEqual(accordVim.flaws, [{ id, composant, version }]);
  assert.deepEqual([accordVim.image, accordVim.until, accordVim.critical, accordsBase.length], [accordBase.image, '2027-03-24', [], 4]);
  const [flaw] = accordVim.flaws;
  const result = (change = {}, given = {}, when = day) => {
    const { severity = 'High', fixed = [], ...other } = change, { id, composant, version } = { ...flaw, ...other };
    const { alerts, accordees } = grypeFlaws({ distro: { name: 'centos' }, descriptor: { db: { status: { valid: true, built: when } } },
      matches: [{ vulnerability: { id, severity, fix: { versions: fixed } }, artifact: { name: composant, type: 'rpm', version, upstreams: [{ name: composant }] } }] }, when, studied, { image: accordVim.image, label: '1.0.3', ...given });
    return [alerts.length, accordees];
  };
  assert.deepEqual(result(), [0, 1]);
  assert.deepEqual(result({}, {}, '2027-03-24'), [0, 1]);
  assert.deepEqual(result({}, {}, '2027-03-25'), [1, 0], 'accord terminé');
  for (const change of [{ severity: 'Critical' }, { fixed: ['9999-1.el10'] }, { version: '9999-1.el10' }, { composant: 'autre' }, { id: 'CVE-2026-155334' }, { id: 'CVE-2026-160592' }, { id: 'CVE-2026-159453' }]) assert.deepEqual(result(change), [1, 0], JSON.stringify(change));
  for (const given of [{ label: '1.1.0' }, { image: accordVim.image.replace('def1', 'def2') }]) assert.deepEqual(result({}, given), [1, 0], JSON.stringify(given));
  const line = read('docs/security/controls.md').split('\n').find(text => text.startsWith(`| **${exception}**`));
  for (const part of [accordVim.image, '24 mars 2027', flaw.id, flaw.version]) assert.ok(line?.includes(part), `le registre dit ${part}`);
  assert.ok(!accords.some(accord => accord.exception === exception), 'jamais pour l’image de Canevif');
});

const clean = () => Object.keys(controls).map(name => ({ name, reading: { controle: name, jour: day, alertes: [], moindres: 0 } }));
const withAlerts = (name, alertes) => clean().map(item => (item.name === name ? { ...item, reading: { ...item.reading, alertes } } : item));

test('un relevé absent, illisible ou de la veille compte comme un contrôle non joué', () => {
  const folder = mkdtempSync(join(tmpdir(), 'canevif-releves-'));
  try {
    const write = (name, value) => writeFileSync(join(folder, `${name}.json`), value);
    for (const { name, reading } of clean()) write(name, JSON.stringify(reading));
    assert.deepEqual(report(readings(folder, day), context).points, []);
    rmSync(join(folder, 'image.json')); write('secrets', 'abîmé'); write('statique', JSON.stringify({ controle: 'statique', jour: '2026-12-25', alertes: [] }));
    assert.deepEqual(report(readings(folder, day), context).points, ['image:non-joue', 'secrets:non-joue', 'statique:non-joue']);
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

test('le ticket public ne dit rien d’un défaut de Canevif, et neutralise les textes', () => {
  const { body } = report(withAlerts('statique', [{ id: 'server/secret.mjs:12', composant: 'injection', gravite: 'HIGH' }]), context);
  assert.match(body, /contrôle interne demande une lecture/u);
  assert.doesNotMatch(body, /secret|injection|défaut|semgrep|scripts\//iu);
  assert.equal(body.replace(/points:\S+/u, ''), report(withAlerts('secrets', [{}, {}]), context).body.replace(/points:\S+/u, ''), 'ni la nature, ni le nombre');
  const trapped = report(withAlerts('dependances', [{ id: 'CVE-1', composant: '@jpfroud](https://x.invalid) | <img src=x> \n# Titre', version: '1`', gravite: 'HIGH', corrige: null }]), context).body;
  assert.doesNotMatch(trapped, /\]\(https:\/\/x|\n# Titre|<img src=x> *\n|@jpfroud/u);
});

function tracker(issues = []) {
  const calls = [], call = (path, { method = 'GET', body } = {}) => { if (method === 'GET') return issues; calls.push([method, path, body]); return { number: 9 }; };
  return { calls, play: result => settle(result, call, (path, pick, get) => get(path)) };
}
const issue = (body, change = {}) => ({ number: 9, locked: true, user: { login: 'github-actions[bot]' }, body, ...change });

test('un seul ticket : ouvert, mis à jour, complété, puis fermé seulement quand tout a été joué et réglé', () => {
  const one = report(withAlerts('dependances', [{ id: 'CVE-1', composant: 'a', gravite: 'HIGH' }]), context);
  const two = report(withAlerts('dependances', [{ id: 'CVE-1', composant: 'a', gravite: 'HIGH' }, { id: 'CVE-2', composant: 'b', gravite: 'HIGH' }]), context);
  let turn = tracker();
  assert.equal(turn.play(one), 'ouvert');
  assert.deepEqual(turn.calls.map(([method, path]) => `${method} ${path}`), ['POST issues', 'PUT issues/9/lock']);
  turn = tracker([issue(one.body, { locked: false })]);
  turn.play(one);
  assert.deepEqual(turn.calls.map(([method, path]) => `${method} ${path}`), ['PUT issues/9/lock'], 'un verrou manqué est reposé');
  turn = tracker([issue(one.body)]);
  assert.equal(turn.play(one), 'mis à jour');
  assert.deepEqual(turn.calls, [], 'rien de nouveau, rien d’écrit');
  assert.equal(turn.play(two), 'complété');
  assert.deepEqual(turn.calls.map(([method, path]) => `${method} ${path}`), ['PATCH issues/9', 'POST issues/9/comments']);
  turn = tracker([issue(one.body)]);
  assert.equal(turn.play(report(clean().map(item => (item.name === 'image' ? { ...item, reading: null } : item)), context)), 'complété', 'un contrôle non joué garde le ticket ouvert');
  assert.ok(turn.calls.every(([, , body]) => body.state !== 'closed'));
  turn = tracker([issue(one.body)]);
  assert.equal(turn.play(report(clean(), context)), 'fermé');
  assert.equal(turn.calls.at(-1)[2].state, 'closed');
  // Le ticket d’une autre personne, ou une PR, n’est jamais touché, même avec le marqueur.
  turn = tracker([issue(one.body, { user: { login: 'quelquun' } }), issue(one.body, { pull_request: {} })]);
  assert.equal(turn.play(report(clean(), context)), 'rien à signaler');
  assert.deepEqual(turn.calls, []);
});

test('une passe complète rouge et un réglage absent sont signalés, un réglage illisible non', () => {
  assert.deepEqual(report(clean(), { ...context, complete: 'rouge' }).points, ['passe-complete:rouge']);
  const pass = (id, conclusion, sha, status = 'completed') => ({ id, conclusion, status, head_sha: sha });
  assert.equal(passState([], 'a'), 'absente');
  assert.equal(passState([pass(1, 'success', 'a'), pass(2, 'cancelled', 'a')], 'a'), 'rouge');
  assert.equal(passState([pass(1, 'success', 'a')], 'b'), 'ancienne', 'la CI n’a pas été relancée après une fusion');
  assert.equal(passState([pass(1, 'success', 'a'), pass(2, null, 'b', 'in_progress')], 'b'), 'verte');
  assert.deepEqual(report(clean(), context).points, []);
  const rule = JSON.parse(read('docs/operations/regle-main.json'));
  const state = (rules, extra = {}) => settings(path => ({ '': { default_branch: 'main', ...extra }, 'rules/branches/main': rules, 'vulnerability-alerts': false, 'private-vulnerability-reporting': { enabled: true } })[path]).map(({ etat }) => etat);
  assert.deepEqual(state(rule.rules), ['en place', 'en place', 'en place', 'en place', ...Array(4).fill('illisible')], 'la règle à importer suffit');
  assert.deepEqual(state([]).slice(0, 3), ['en place', 'à faire', 'à faire']);
  assert.deepEqual(state(rule.rules, { security_and_analysis: { secret_scanning: { status: 'enabled' } } }).slice(4), ['à faire', 'illisible', 'en place', 'illisible']);
  assert.deepEqual([rule.enforcement, rule.bypass_actors, rule.conditions.ref_name.include], ['active', [], ['~DEFAULT_BRANCH']]);
});

test('les flux GitHub : actions figées, droits déclarés, aucun code de PR avec des droits', () => {
  const folder = '.github/workflows', flows = readdirSync(join(root, folder)).map(name => [name, read(`${folder}/${name}`)]);
  const pinned = new Map();
  for (const [name, text] of [...flows, ['setup-canevif', read('.github/actions/setup-canevif/action.yml')]]) {
    for (const [, used, note] of text.matchAll(/^\s*-? *uses: (\S+)(?: # (.+))?$/gmu)) {
      if (used.startsWith('./')) continue;
      assert.match(used, /@[0-9a-f]{40}$/u, `${name} : ${used}`);
      assert.match(note ?? '', /^v\d+\.\d+\.\d+$/u, `${name} : ${used}`);
      assert.equal(pinned.get(used) ?? note, note, `${used} : deux versions annoncées`);
      pinned.set(used, note);
    }
    assert.doesNotMatch(text, /^ *pull_request_target:/mu, name);
    if (name !== 'setup-canevif') assert.match(text, /^permissions:/mu, name);
  }
  const merge = read(`${folder}/fusion-correctifs.yml`);
  assert.doesNotMatch(merge, /github\.event\.(?!repository\.default_branch)/u, 'rien de l’événement n’est lu');
  assert.doesNotMatch(merge, /pnpm|npm install|setup-canevif|cache@/u, 'aucun paquet installé, aucun cache');
  assert.equal([...merge.matchAll(/ref: (.+)$/gmu)].every(([, ref]) => ref === '${{ github.sha }}'), true);
  assert.doesNotMatch(merge.slice(0, merge.indexOf('\n  fusionner:')), /: write/u, 'le choix ne peut rien écrire');
  // Liste fermée : un droit d’écriture ajouté ailleurs, sur un flux qui joue le code des PR, se voit ici.
  const writes = Object.fromEntries(flows.map(([name, text]) => [name, [...text.matchAll(/^ *([a-z-]+): write\b/gmu)].map(match => match[1]).sort()]).filter(([, list]) => list.length));
  assert.deepEqual(writes, { 'codeql.yml': ['security-events'], 'fusion-correctifs.yml': ['actions', 'contents'], 'publication-preversion.yml': ['contents'], 'publier-version.yml': ['contents'], 'surveillance.yml': ['issues'] });
  for (const [name, text] of flows) assert.doesNotMatch(text, /write-all/u, name);
  const daily = read(`${folder}/surveillance.yml`);
  assert.equal(daily.match(/: write/gu).length, 1);
  const [, matrix] = daily.match(/controle: \[(.+)\]/u);
  assert.deepEqual(matrix.split(', '), Object.keys(controls), 'chaque contrôle joué a sa place dans le ticket');
});

test('les outils figés à plusieurs endroits portent la même version', () => {
  const pnpm = JSON.parse(read('package.json')).packageManager;
  for (const path of ['Dockerfile', '.github/workflows/container.yml']) assert.ok(read(path).includes(`--global ${pnpm} `), path);
  const nodes = ['.github/actions/setup-canevif/action.yml', '.github/workflows/product.yml', '.github/workflows/fusion-correctifs.yml'].flatMap(path => [...read(path).matchAll(/node-version: (\S+)/gu)].map(match => match[1]));
  assert.equal(new Set(nodes).size, 1, nodes.join(' '));
  const image = path => read(path).match(/node:24-trixie-slim@sha256:([0-9a-f]{64})/u)[1];
  assert.equal(image('Dockerfile'), image('Dockerfile.call-relay'));
  const files = readdirSync(join(root, 'kubernetes/base')).filter(name => name.endsWith('.yaml')).map(name => `kubernetes/base/${name}`);
  const bases = paths => composedImages(paths.map(read)).filter(([, name]) => name.includes('postgres')).map(([reference]) => reference);
  assert.equal(bases(files).length, 1);
  assert.deepEqual(bases(files), bases(['compose.yaml']), 'Compose et Kubernetes ont la même base');
  const lock = read('.github/outils/semgrep/requirements.txt').split(/\r?\n/u);
  const forced = ['forcees', 'requirements.in'].flatMap(name => read(`.github/outils/semgrep/${name}`).split(/\r?\n/u).filter(line => line && !line.startsWith('#')));
  assert.equal(forced.length, 3);
  for (const line of forced) assert.ok(lock.includes(`${line} \\`), `${line} : absent du verrou de Semgrep`);
  assert.throws(() => composedImages(['  image: exemple.invalid/a:1\n']), /sans empreinte/u);
});

test('ce que Dependabot n’a plus à proposer porte une date, rappelée par le ticket une fois passée', () => {
  const text = read('.github/dependabot.yml');
  // Le relais et son client ne changent qu’ensemble ; Node garde sa version majeure sous ses deux noms d’image.
  assert.deepEqual(reviews(text, '9999-12-31').map(({ composant }) => composant), ['livekit-client', 'lucide-react', 'node', 'library/node', 'livekit/livekit-server']);
  assert.deepEqual(reviews(text, '2026-12-26'), []);
  // Ignorer un paquet npm sans « update-types » tairait aussi ses failles.
  const npm = text.slice(text.indexOf('package-ecosystem: npm'), text.indexOf('package-ecosystem: github-actions'));
  assert.doesNotMatch(npm, /^ +versions:/mu);
  assert.equal(npm.match(/dependency-name:/gu).length, npm.match(/dependency-name: \S+\r?\n +update-types: \['version-update:/gu).length);
  const sample = '    ignore:\n      # Réexamen : 2027-01-31. Raison.\n      - dependency-name: exemple\n';
  assert.deepEqual(reviews(sample, '2027-01-30'), []);
  const [due] = reviews(sample, '2027-01-31');
  assert.deepEqual(due, { composant: 'exemple', propose: '2027-01-31', ouvre: true, ecarte: true });
  assert.match(report(clean().map(item => (item.name === 'outils' ? { ...item, reading: { ...item.reading, entretien: [due] } } : item)), context).body, /exemple : mises à jour écartées dans dependabot\.yml, à réexaminer depuis le 2027-01-31/u);
  assert.throws(() => reviews(`${sample}      - dependency-name: autre\n`, day), /autre : écarté dans dependabot\.yml sans date/u, 'chaque paquet a sa date');
  for (const odd of ['- dependency-name: autre # note', '  dependency-name: autre']) assert.throws(() => reviews(`${sample}      ${odd}\n`, day), /ligne illisible/u);
});
