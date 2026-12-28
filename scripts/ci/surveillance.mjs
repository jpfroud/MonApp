// Joue un contrôle de la surveillance quotidienne et écrit son relevé. Ne modifie rien, n’envoie rien de Canevif au-dehors.
//   node scripts/ci/surveillance.mjs <dependances|secrets|statique|image|publiee|appels|postgresql|outils> <relevé.json>
// Lancé par .github/workflows/surveillance.yml. Un contrôle qui n’a pas pu se jouer sort en erreur, sans relevé : le ticket le dit.
// Le dépôt est public : un défaut du code de Canevif, ou un secret, n’est ni décrit ni compté, ni ici ni dans les journaux.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { accords, accordsBase, trivy } from '../agent/bouton/accord.mjs';

// Trivy ne connaît pas les failles de CentOS Stream ; Grype, si. Il ne lit que l’image de la base.
const grype = 'anchore/grype@sha256:4a04a5aa499cf7b31034a7a64adc098d642ab35b76535db878503dfacf8e9a77'; // 0.124.0
const root = fileURLToPath(new URL('../../', import.meta.url));
const read = path => readFileSync(join(root, path), 'utf8');
const today = (process.env.SURVEILLANCE_JOUR ? new Date(process.env.SURVEILLANCE_JOUR) : new Date()).toISOString().slice(0, 10);
const work = mkdtempSync(join(process.env.RUNNER_TEMP || tmpdir(), 'surveillance-'));
const cache = resolve(process.env.TRIVY_CACHE || join(work, 'trivy'));
const grave = severity => ['HIGH', 'CRITICAL'].includes(severity);
const failed = message => { throw new Error(message); };

function run(command, args, { codes = [0], quiet = false, ...options } = {}) {
  const result = spawnSync(command, args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28, timeout: 15 * 60_000, stdio: ['ignore', 'pipe', quiet ? 'pipe' : 'inherit'], ...options });
  if (result.error || !codes.includes(result.status)) failed(`${command} ${args[0]} : ${result.error?.message ?? `code ${result.status}`}`);
  return result;
}
async function fetched(url, options) {
  for (let turn = 1; ; turn += 1) {
    try {
      const answer = await fetch(url, { signal: AbortSignal.timeout(120_000), ...options });
      if (answer.ok) return answer;
      throw new Error(`réponse ${answer.status}`);
    } catch (error) {
      if (turn === 3) throw new Error(`${new URL(url).hostname} : ${error.message}`, { cause: error });
      await new Promise(done => { setTimeout(done, turn * 5000); });
    }
  }
}

/** Failles relevées par Trivy. `label` : l’étiquette ou la version de l’image, d’où viennent les accords qui la couvrent. `kind` : les paquets qui doivent avoir été lus. */
export function trivyFlaws(scan, day, { label = '', kind = 'node-pkg' } = {}) {
  const results = scan.Results ?? [];
  // Une image lue de travers donnerait un relevé vide, qui passerait pour une image saine.
  if (!results.some(result => result.Class === 'os-pkgs')) throw new Error('le système de l’image n’a pas été lu');
  if (kind && !results.some(result => result.Type === kind)) throw new Error(`les paquets « ${kind} » de l’image n’ont pas été lus`);
  const covered = flaw => flaw.Severity === 'HIGH' && !flaw.FixedVersion && accords.some(({ id, name, version, until, covers }) =>
    covers(label) && day <= until && flaw.VulnerabilityID === id && flaw.PkgName === name && flaw.InstalledVersion === version);
  const flaws = results.flatMap(result => result.Vulnerabilities ?? []);
  const alerts = flaws.filter(flaw => grave(flaw.Severity) && !covered(flaw))
    .map(flaw => ({ id: flaw.VulnerabilityID, composant: flaw.PkgName, version: flaw.InstalledVersion, gravite: flaw.Severity, corrige: flaw.FixedVersion || null }));
  if (results.some(result => result.Secrets?.length)) alerts.push({ id: 'secret-image', composant: 'image', gravite: 'CRITICAL' });
  return { alerts, moindres: flaws.filter(flaw => !grave(flaw.Severity)).length, accordees: flaws.filter(covered).length };
}

/** Failles d’un programme que Trivy ne reconnaît pas dans l’image : Node et PostgreSQL y sont des fichiers, pas des paquets lisibles. */
export function osvFlaws(answer, name, version) {
  if (answer.next_page_token) throw new Error('réponse OSV incomplète');
  const major = version.split('.')[0];
  const flaws = (answer.vulns ?? []).filter(flaw => !flaw.withdrawn).map(flaw => ({
    id: flaw.aliases?.find(alias => alias.startsWith('CVE-')) ?? flaw.id, composant: name, version,
    // Une gravité absente ou inconnue compte comme haute : elle demande un regard.
    gravite: { low: 'LOW', medium: 'MEDIUM', moderate: 'MEDIUM', high: 'HIGH', critical: 'CRITICAL' }[String(flaw.database_specific?.severity).toLowerCase()] ?? 'HIGH',
    corrige: flaw.affected?.flatMap(({ ranges = [] }) => ranges.flatMap(({ events = [] }) => events.map(event => event.fixed))).find(fixed => fixed?.split('.')[0] === major) ?? null,
  }));
  return { alerts: flaws.filter(flaw => grave(flaw.gravite)), moindres: flaws.filter(flaw => !grave(flaw.gravite)).length };
}
async function program(name, version) {
  const query = { package: { name, ecosystem: 'Bitnami' } };
  const ask = async asked => (await fetched('https://api.osv.dev/v1/query', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...query, version: asked }) })).json();
  // Témoin : une base muette, ou un nom changé, ne doit pas passer pour « aucune faille ».
  if (!(await ask({ node: '20.0.0', postgresql: '16.0.0' }[name])).vulns?.length) failed(`OSV ne connaît plus ${name}`);
  return osvFlaws(await ask(version), name, version);
}
export const nodeFlaws = version => program('node', version);
/**
 * Failles du système d’une image CentOS Stream, relevées par Grype. `studied` : failles-etudiees.json. Une faille étudiée reste une alerte, marquée :
 * l’étude n’est pas un accord. Une autre version du paquet, ou un correctif paru depuis, la rend de nouveau ordinaire.
 * `image` et `label` : référence exacte de l’image et version de Canevif, d’où viennent les accords EXC-07 et EXC-08. Chacun ne couvre que ses failles, étudiées et inchangées.
 */
export function grypeFlaws(scan, day, studied = [], { image = '', label = '' } = {}) {
  const { status } = scan.descriptor?.db ?? {}, age = (Date.parse(day) - Date.parse(status?.built)) / 86_400_000;
  if (!status?.valid || !(age <= 5)) throw new Error('la base de Grype est absente ou trop vieille');
  // Une image de cette taille a toujours des failles mineures : aucune veut dire qu’elle n’a pas été lue.
  if (scan.distro?.name !== 'centos' || !scan.matches?.some(({ artifact }) => artifact.type === 'rpm')) throw new Error('le système de l’image n’a pas été lu');
  const bare = version => version.replace(/^\d+:/u, ''), found = new Map();
  let moindres = 0, memes = 0;
  for (const { vulnerability: { id, severity, fix }, artifact } of scan.matches) {
    // PostgreSQL lui-même se demande à OSV : Grype confond ici deux numérotations.
    if (artifact.name.startsWith('postgresql')) continue;
    // Une gravité inconnue compte comme haute.
    if (['Medium', 'Low', 'Negligible'].includes(severity)) { moindres += 1; continue; }
    const version = bare(artifact.version), fixes = (fix?.versions ?? []).map(bare);
    // Red Hat corrige dans « 9.el10_3 » ce que CentOS porte déjà sous « 9.el10 ». « 9.el10_3.1 » est un correctif de plus : il manque.
    if (fixes.length && fixes.every(fixed => fixed.startsWith(`${version}_`) && /^\d+$/u.test(fixed.slice(version.length + 1)))) { memes += 1; continue; }
    const composant = artifact.upstreams?.[0]?.name ?? artifact.name, corrige = fixes.join(', ') || null;
    found.set(`${id} ${composant}`, { id, composant, version, gravite: severity === 'Critical' ? 'CRITICAL' : 'HIGH', corrige,
      ...(studied.some(flaw => flaw.id === id && flaw.composant === composant && flaw.version === version && flaw.corrige === corrige) && { etudiee: true }) });
  }
  const accepted = ({ id, composant, version, gravite, etudiee }) => etudiee && accordsBase.some(accord => image === accord.image && accord.covers(label) && day <= accord.until
    && gravite === (accord.critical.includes(id) ? 'CRITICAL' : 'HIGH') && accord.flaws.some(flaw => flaw.id === id && flaw.composant === composant && flaw.version === version));
  const alerts = [...found.values()].filter(flaw => !accepted(flaw));
  return { alerts, moindres, memes, accordees: found.size - alerts.length };
}
function grypeScan(archive) {
  const database = join(resolve(process.env.GRYPE_CACHE || work), 'grype');
  mkdirSync(database, { recursive: true });
  const options = ['--env', 'GRYPE_DB_CACHE_DIR=/db', '--env', 'GRYPE_CHECK_FOR_APP_UPDATE=false', '--volume', `${database}:/db`];
  if (!process.env.TRIVY_BASE_PRETE) run('docker', ['run', '--rm', ...options, grype, 'db', 'update']);
  return JSON.parse(run('docker', ['run', '--rm', '--network', 'none', ...options, '--env', 'GRYPE_DB_AUTO_UPDATE=false', '--volume', `${archive}:/image.tar:ro`, grype, 'docker-archive:/image.tar', '--output', 'json']).stdout);
}
const merged = (...parts) => ({ alerts: parts.flatMap(part => part.alerts), moindres: parts.reduce((sum, part) => sum + part.moindres, 0), accordees: parts.reduce((sum, part) => sum + (part.accordees ?? 0), 0) });

function trivyScan(archive) {
  mkdirSync(cache, { recursive: true });
  const mount = ['--volume', `${cache}:/cache`];
  if (!process.env.TRIVY_BASE_PRETE) run('docker', ['run', '--rm', ...mount, trivy, 'image', '--cache-dir', '/cache', '--download-db-only', '--quiet']);
  return JSON.parse(run('docker', ['run', '--rm', '--network', 'none', '--volume', `${archive}:/image.tar:ro`, ...mount, trivy, 'image', '--cache-dir', '/cache', '--offline-scan', '--skip-db-update',
    '--skip-java-db-update', '--skip-version-check', '--quiet', '--scanners', 'vuln,secret', '--format', 'json', '--input', '/image.tar']).stdout);
}
const inImage = (image, command, ...args) => run('docker', ['run', '--rm', '--network', 'none', '--entrypoint', command, image, ...args]).stdout.trim();
const nodeOf = (image, command = 'node') => inImage(image, command, '--version').match(/^v(\d+\.\d+\.\d+)$/u)?.[1] ?? failed('version de Node illisible');
async function image(name, options, command) {
  const archive = join(work, 'image.tar');
  run('docker', ['save', '--output', archive, name]);
  return merged(trivyFlaws(trivyScan(archive), today, options), await program('node', nodeOf(name, command)));
}
function build(file, target) {
  const name = process.env.SURVEILLANCE_IMAGE || 'canevif:surveillance';
  if (!process.env.SURVEILLANCE_IMAGE) run('docker', ['build', '--pull', '--no-cache', '--quiet', '--file', file, ...(target ? ['--target', target] : []), '--tag', name, '.']);
  return name;
}
const semver = text => text.split('.').map(Number);
const newer = (a, b) => { const [x, y] = [semver(a), semver(b)], at = x.findIndex((part, index) => part !== y[index]); return at >= 0 && x[at] > y[at]; };
/** Un outil figé se signale quand il manque deux versions mineures, ou une majeure. */
export const late = (current, latest) => newer(latest, current) && (semver(latest)[0] > semver(current)[0] || semver(latest)[1] - semver(current)[1] >= 2);

/** Ce que dependabot.yml écarte, une fois passée la date de réexamen écrite au-dessus. Une mise à jour écartée sans date se perdrait. */
export function reviews(text, day) {
  const list = []; let date;
  // Une ligne écrite autrement serait oubliée sans bruit : elle arrête le contrôle.
  for (const line of text.split(/\r?\n/u).filter(line => !/^ *#(?! Réexamen)/u.test(line))) {
    date = line.match(/# Réexamen : (\d{4}-\d{2}-\d{2})\./u)?.[1] ?? date;
    const name = line.match(/^ +- dependency-name: (\S+)$/u)?.[1];
    if (!name && line.includes('dependency-name:')) failed(`dependabot.yml : ligne illisible, ${line.trim()}`);
    if (!name) continue;
    list.push([name, date ?? failed(`${name} : écarté dans dependabot.yml sans date de réexamen`)]);
    date = undefined;
  }
  return list.filter(([, due]) => due <= day).map(([name, due]) => ({ composant: name, propose: due, ouvre: true, ecarte: true }));
}
/** [référence, nom, étiquette, empreinte] de chaque image figée, une fois chacune. Une image de tiers sans empreinte arrête tout. */
export function composedImages(texts) {
  const found = new Map();
  for (const text of texts) for (const [, value] of text.matchAll(/^\s*(?:- )?image: ["']?([^\s"'#]+)/gmu)) {
    // Les images de Canevif se choisissent à l’installation : « canevif », « ${CANEVIF_IMAGE… ».
    if (/^(?:\$\{CANEVIF|canevif)/u.test(value)) continue;
    const [, name, tag, digest] = value.match(/^([\w./-]+?)(?::([\w.-]+))?@(sha256:[0-9a-f]{64})$/u) ?? failed(`image sans empreinte : ${value}`);
    found.set(value, [value, name, tag, digest]);
  }
  return [...found.values()];
}

/** Ni nature, ni nombre, ni endroit : journaux et relevés sont publics. */
const internal = count => ({ alerts: count ? [{ id: 'interne', composant: 'interne', gravite: 'HIGH' }] : [], moindres: 0 });

const controls = {
  dependances() {
    const { stdout } = run('pnpm', ['audit', '--json'], { codes: [0, 1] });
    const report = JSON.parse(stdout);
    if (!report.advisories || !report.metadata?.vulnerabilities) failed('relevé de pnpm audit inattendu');
    const flaws = Object.values(report.advisories).map(flaw => ({ id: flaw.cves?.[0] ?? flaw.github_advisory_id ?? `npm-${flaw.id}`, composant: flaw.module_name,
      version: flaw.findings?.[0]?.version, gravite: flaw.severity.toUpperCase(), corrige: flaw.patched_versions === '<0.0.0' ? null : flaw.patched_versions }));
    const total = Object.values(report.metadata.vulnerabilities).reduce((sum, count) => sum + count, 0);
    if (total && !flaws.length) failed('relevé de pnpm audit incomplet');
    return { alerts: flaws.filter(flaw => grave(flaw.gravite)), moindres: flaws.filter(flaw => !grave(flaw.gravite)).length };
  },
  secrets() {
    const { status, stdout, stderr } = run('scripts/agent/secrets.sh', ['--ci'], { codes: [0, 1], quiet: true });
    const text = stdout + stderr, count = Number(text.match(/leaks found: (\d+)/u)?.[1] ?? 0);
    if (status ? !count : !text.includes('no leaks found')) failed('Gitleaks n’a pas rendu de verdict');
    return internal(count);
  },
  statique() {
    const report = join(work, 'semgrep.json');
    const { status, stdout } = run('scripts/ci/semgrep.sh', [report], { codes: [0, 1], quiet: true });
    const [, count, errors] = stdout.match(/^Semgrep : \d+ fichiers analysés, (\d+) alertes, (\d+) erreurs\.$/mu) ?? failed('Semgrep n’a pas rendu de verdict');
    if (Number(errors) || (status && !Number(count))) failed('analyse Semgrep incomplète');
    return internal(Number(count));
  },
  // Construite depuis le code du jour : son numéro de version dit si un accord la couvre.
  image: () => image(build('Dockerfile', 'production'), { label: JSON.parse(read('package.json')).version }),
  // Relais d’appels, facultatif : LiveKit y est ajouté tel quel.
  appels: () => image(build('Dockerfile.call-relay'), { kind: 'gobinary' }, '/usr/local/bin/node'),
  async publiee() {
    const repository = process.env.GITHUB_REPOSITORY || 'jpfroud/canevif';
    const releases = JSON.parse(run('gh', ['api', `repos/${repository}/releases?per_page=100`]).stdout)
      .filter(release => !release.draft).sort((a, b) => b.published_at.localeCompare(a.published_at));
    if (!releases[0]) failed('aucune version publiée');
    // La plus récente, quel que soit son nom : si son paquet a changé de forme, le contrôle échoue au lieu d’en lire une ancienne.
    const [{ tag_name: tag, assets }] = releases, zip = assets.map(file => file.name).find(name => /^canevif[\w.-]*\.zip$/u.test(name)) ?? failed(`paquet introuvable dans ${tag}`);
    const asset = async name => Buffer.from(await (await fetched((assets.find(file => file.name === name) ?? failed(`${name} manque à ${tag}`)).browser_download_url)).arrayBuffer());
    const [content, sums] = [await asset(zip), String(await asset(assets.map(file => file.name).find(name => /^SHA256(?:SUMS|-TELECHARGEMENTS)\.txt$/u.test(name)) ?? failed(`sommes introuvables dans ${tag}`)))];
    if (!sums.split('\n').includes(`${createHash('sha256').update(content).digest('hex')}  ${zip}`)) failed(`${zip} ne correspond pas à son empreinte`);
    // Le script que lit la ligne à coller s’exécute seul : lui aussi doit être celui qui a été publié.
    if (/^v\d/u.test(tag)) for (const { name } of assets.filter(file => ![zip, 'SHA256SUMS.txt'].includes(file.name))) {
      if (!sums.split('\n').includes(`${createHash('sha256').update(await asset(name)).digest('hex')}  ${name}`)) failed(`${name} ne correspond pas à son empreinte`);
    }
    writeFileSync(join(work, zip), content);
    const inside = run('unzip', ['-Z1', join(work, zip)]).stdout.split('\n').find(name => name.endsWith('canevif-linux-amd64.tar')) ?? failed('image absente du paquet');
    run('unzip', ['-qj', join(work, zip), inside, '-d', work]);
    const archive = join(work, 'canevif-linux-amd64.tar');
    const loaded = run('docker', ['load', '--quiet', '--input', archive]).stdout.match(/^Loaded image(?: ID)?: (\S+)$/mu)?.[1] ?? failed('image illisible');
    return { objet: tag, ...merged(trivyFlaws(trivyScan(archive), today, { label: tag }), await program('node', nodeOf(loaded))) };
  },
  /** Toutes les images figées par Compose et Kubernetes : la base, et ce qui viendrait s’y ajouter. */
  async postgresql() {
    const files = ['compose.yaml', ...readdirSync(join(root, 'kubernetes/base')).filter(name => name.endsWith('.yaml')).map(name => `kubernetes/base/${name}`)];
    const pinned = composedImages(files.map(read)), entretien = [], parts = [], versions = [];
    for (const [reference, name, tag, digest] of pinned) {
      run('docker', ['pull', '--quiet', reference]);
      const archive = join(work, 'image.tar');
      run('docker', ['save', '--output', archive, reference]);
      if (/postgres/u.test(name)) {
        const version = inImage(reference, 'postgres', '--version').match(/ (\d+\.\d+)(?: |$)/u)?.[1] ?? failed('version de PostgreSQL illisible');
        versions.push(version);
        parts.push(await program('postgresql', `${version}.0`), grypeFlaws(grypeScan(archive), today, JSON.parse(read('scripts/ci/failles-etudiees.json')), { image: reference, label: JSON.parse(read('package.json')).version }));
      } else {
        parts.push(trivyFlaws(trivyScan(archive), today, { kind: null }));
      }
      const latest = run('docker', ['buildx', 'imagetools', 'inspect', `${name}:${tag ?? 'latest'}`, '--format', '{{.Manifest.Digest}}']).stdout.trim();
      if (!/^sha256:[0-9a-f]{64}$/u.test(latest)) failed('empreinte du registre illisible');
      if (latest !== digest) entretien.push({ composant: `image ${name.split('/').at(-1)}`, version: digest.slice(7, 19), propose: latest.slice(7, 19), ouvre: true });
    }
    if (!versions.length) failed('image PostgreSQL introuvable');
    return { objet: `PostgreSQL ${[...new Set(versions)].join(', ')}`, ...merged(...parts), entretien };
  },
  async outils() {
    const tags = (url, prefix = 'v') => run('git', ['ls-remote', '--tags', '--refs', url]).stdout.split('\n')
      .map(line => line.split(`refs/tags/${prefix}`)[1]).filter(tag => /^\d+\.\d+\.\d+$/u.test(tag ?? '')).reduce((best, tag) => (newer(tag, best) ? tag : best), '0.0.0');
    const pnpm = JSON.parse(read('package.json')).packageManager.match(/^pnpm@(\d+)\.\d+\.\d+/u);
    const node = read('.github/actions/setup-canevif/action.yml').match(/node-version: (\S+)/u)[1];
    const nodes = await (await fetched('https://nodejs.org/dist/index.json')).json();
    const line = nodes.filter(({ version }) => version.startsWith(`v${node.split('.')[0]}.`));
    const pins = [
      ['Gitleaks', read('scripts/agent/secrets.sh').match(/^version=(\S+)/mu)[1], tags('https://github.com/gitleaks/gitleaks')],
      ['Trivy', read('scripts/agent/bouton/accord.mjs').match(/^export const trivy = .*\/\/ (\S+)$/mu)[1], tags('https://github.com/aquasecurity/trivy')],
      ['Grype', read('scripts/ci/surveillance.mjs').match(/^const grype = .*\/\/ (\S+)$/mu)[1], tags('https://github.com/anchore/grype')],
      ['pnpm', pnpm[0].slice(5), (await (await fetched('https://registry.npmjs.org/-/package/pnpm/dist-tags')).json())[`latest-${pnpm[1]}`]],
      ['Node de la CI', node, line[0].version.slice(1)],
    ];
    if (pins.some(pin => !pin.every(Boolean) || !/^\d+\.\d+\.\d+$/u.test(pin[2]) || pin[2] === '0.0.0')) failed('version d’un outil illisible');
    const missed = line.some(({ version, security }) => security && newer(version.slice(1), node));
    return { alerts: [], moindres: 0, entretien: [...pins.filter(([, version, propose]) => newer(propose, version))
      .map(([composant, version, propose]) => ({ composant, version, propose, ouvre: late(version, propose) || (composant === 'Node de la CI' && missed) })), ...reviews(read('.github/dependabot.yml'), today)] };
  },
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , name, out] = process.argv;
  if (!Object.hasOwn(controls, name) || !out) { console.error('Usage : surveillance.mjs <contrôle> <relevé.json>'); process.exit(2); }
  try {
    const { alerts, ...rest } = await controls[name]();
    // Plusieurs paquets peuvent porter la même faille : une ligne par faille et par composant.
    const alertes = [...new Map(alerts.map(alert => [`${alert.id} ${alert.composant}`, alert])).values()];
    writeFileSync(out, JSON.stringify({ controle: name, jour: today, alertes, ...rest }, null, 2));
    if (['secrets', 'statique'].includes(name)) console.log(`${name} : relevé écrit.`); // Journal public.
    else console.log(`${name} : ${alertes.length} alerte(s) haute(s) ou critique(s), ${rest.moindres} moindre(s), ${rest.accordees ?? 0} couverte(s) par un accord, ${rest.entretien?.length ?? 0} mise(s) à jour.`);
  } catch (error) {
    console.error(`::error::${name} n’a pas pu être joué : ${error.message}`);
    process.exit(1);
  }
}
