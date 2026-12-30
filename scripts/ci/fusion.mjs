// Fusion automatique des correctifs x.y.Z proposés par Dependabot, et d’eux seuls. Règles : docs/operations/mises-a-jour.md.
//   node scripts/ci/fusion.mjs choisir                     lit toutes ses PR ouvertes, explique, désigne au plus une PR ; n’écrit rien
//   node scripts/ci/fusion.mjs fusionner <numéro> <commit> revérifie cette PR, la fusionne, puis relance la CI de la branche
// Lancé par .github/workflows/fusion-correctifs.yml, depuis la branche de référence. Le code de la PR n’est jamais récupéré ni exécuté :
// ses deux fichiers sont lus comme du texte. Au moindre doute, pas de fusion : la PR attend une personne.
import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { arrivals, changes, refusals } from './correctifs.mjs';
import { actionsApp, api, branchPath, gateName, pages, protectedByGate, repository } from './github.mjs';

const bot = { login: 'dependabot[bot]', id: 49699333, type: 'Bot' };
const files = ['package.json', 'pnpm-lock.yaml'];
const workflow = '.github/workflows/product.yml';
const root = fileURLToPath(new URL('../../', import.meta.url));
const sameBot = user => user?.login === bot.login && user.id === bot.id && user.type === bot.type;

/** Les travaux exigés par « CI Success », lus dans la branche de référence et non dans la PR. */
export const requiredJobs = text => text.match(/name: CI Success\r?\n[^]*?needs: \[([^\]]+)\]/u)?.[1].split(',').map(name => name.trim()) ?? [];

/** Les parties de bout en bout que ce fichier annonce : trois navigateurs, chacun en plusieurs parties. */
export const browserJobs = text => {
  const [, browsers] = text.match(/^ +browser: \[(.+)\]$/mu) ?? [], [, shards] = text.match(/^ +browser: .+\r?\n +shard: \[(.+)\]$/mu) ?? [];
  return browsers && shards ? browsers.split(', ').flatMap(browser => shards.split(', ').map(shard => `e2e (${browser}, ${shard})`)) : [];
};
const minimumAge = 7;
/** Date et empreinte publiées au registre npm. Un piège se découvre d’ordinaire en quelques jours : Dependabot attend, sauf pour la sécurité ; ici, toujours. */
function published(name, version) {
  const answer = spawnSync('curl', ['--fail', '--silent', '--show-error', '--retry', '3', '--max-time', '60', `https://registry.npmjs.org/${name.replace('/', '%2f')}`], { encoding: 'utf8', maxBuffer: 1 << 28 });
  if (answer.status !== 0) throw new Error(`registre npm muet pour ${name}`);
  const { time, versions } = JSON.parse(answer.stdout);
  return { date: time?.[version], integrity: versions?.[version]?.dist?.integrity };
}

/** La CI entière est verte sur ce commit exact, dans la dernière passe, sans rien d’ignoré, d’annulé ni d’en cours. */
export function checkRefusals(sha, required, { read, list, number, base }) {
  const runs = list(`actions/workflows/product.yml/runs?head_sha=${sha}`, answer => answer.workflow_runs).sort((a, b) => b.id - a.id), [last] = runs;
  if (!last) return ['la CI n’a pas été jouée sur ce commit'];
  if (runs.some(run => run.status !== 'completed')) return ['la CI n’est pas finie'];
  if (last.head_sha !== sha || last.path !== workflow || last.event !== 'pull_request' || last.head_repository?.full_name?.toLowerCase() !== repository.toLowerCase()
    || !last.pull_requests?.some(pr => pr.number === number && pr.base?.ref === base)) return ['la dernière passe n’est pas celle de cette PR'];
  if (last.conclusion !== 'success') return [`la CI n’est pas verte (${last.conclusion})`];
  const reasons = [];
  // Sans « filter », GitHub ne rend que la dernière tentative.
  const jobs = list(`actions/runs/${last.id}/jobs`, answer => answer.jobs);
  if (!required.includes('e2e') || !required.some(name => name.startsWith('e2e ('))) reasons.push('la liste des contrôles exigés est illisible');
  for (const job of jobs) if (job.conclusion !== 'success') reasons.push(`${job.name} : ${job.conclusion ?? 'en cours'}`);
  for (const name of [...required, gateName]) if (!jobs.some(job => job.name === name || job.name.startsWith(`${name} (`) || job.name.startsWith(`${name} / `))) reasons.push(`${name} : contrôle manquant`);
  // Tous les contrôles du commit, y compris ceux d’autres flux.
  const checks = list(`commits/${sha}/check-runs`, answer => answer.check_runs);
  for (const { context, state } of list(`commits/${sha}/status`, answer => answer.statuses)) if (state !== 'success') reasons.push(`${context} : ${state}`);
  for (const check of checks) if (check.status !== 'completed' || check.conclusion !== 'success') reasons.push(`${check.name} : ${check.conclusion ?? 'en cours'}`);
  const gates = checks.filter(check => check.name === gateName);
  if (gates.length !== 1 || gates[0].app?.id !== actionsApp || gates[0].head_sha !== sha || gates[0].check_suite?.id !== last.check_suite_id) reasons.push(`${gateName} : absent, en double, ou écrit par un autre`);
  return [...new Set(reasons)];
}
const parse = text => {
  const result = spawnSync('python3', ['-I', fileURLToPath(new URL('verrou.py', import.meta.url))], { input: text, encoding: 'utf8', maxBuffer: 1 << 28, timeout: 60_000 });
  if (result.status !== 0) throw new Error('pnpm-lock.yaml illisible');
  return JSON.parse(result.stdout);
};
function contents(ref, read) {
  const [manifest, lock] = files.map(path => {
    const file = read(`contents/${path}?ref=${ref}`);
    // Au-delà d’un mégaoctet, GitHub ne rend plus le contenu.
    if (file.type !== 'file' || file.encoding !== 'base64' || !file.content) throw new Error(`${path} illisible`);
    return Buffer.from(file.content, 'base64').toString('utf8');
  });
  return { manifest: JSON.parse(manifest), lock: parse(lock) };
}

/** Toutes les raisons de ne pas fusionner cette PR. Une liste vide autorise la fusion de ce commit, et de lui seul. */
const flow = readFileSync(root + workflow, 'utf8');
export function examine(number, { read = api, list = (path, pick) => pages(path, pick, read), required = [...requiredJobs(flow), ...browserJobs(flow)], publishedAt = published, now = Date.now() } = {}) {
  const pr = read(`pulls/${number}`), sha = pr.head.sha, branch = read('').default_branch, reasons = [];
  const refuse = (wrong, reason) => { if (wrong) reasons.push(reason); };
  refuse(!sameBot(pr.user), 'la PR ne vient pas de Dependabot');
  refuse(pr.state !== 'open' || pr.draft, 'la PR n’est pas prête');
  refuse(pr.base.ref !== branch, 'la PR ne vise pas la branche de référence');
  refuse(pr.head.repo?.full_name?.toLowerCase() !== repository.toLowerCase() || pr.base.repo.full_name.toLowerCase() !== repository.toLowerCase(), 'la PR vient d’un autre dépôt');
  refuse(!pr.head.ref.startsWith('dependabot/npm_and_yarn/'), 'ce n’est pas une mise à jour npm');
  // Un nom d’auteur s’invente ; la signature de GitHub sur un commit de Dependabot, non.
  const commits = list(`pulls/${number}/commits`, answer => answer);
  refuse(commits.length !== 1 || commits[0].sha !== sha || !sameBot(commits[0].author) || commits[0].committer?.login !== 'web-flow' || commits[0].commit.verification?.verified !== true || commits[0].commit.verification.reason !== 'valid',
    'un commit n’est pas de Dependabot, ou s’y est ajouté');
  const touched = list(`pulls/${number}/files`, answer => answer);
  refuse(!touched.length || touched.some(file => !files.includes(file.filename) || file.status !== 'modified') || !touched.some(file => file.filename === 'pnpm-lock.yaml'), 'un fichier imprévu est modifié');
  refuse(list(`pulls/${number}/reviews`, answer => answer).some(review => review.state === 'CHANGES_REQUESTED'), 'une personne a demandé des changements');
  refuse(!protectedByGate(read(`rules/branches/${branchPath(branch)}`, { missing: null, denied: null })), `la branche de référence n’exige pas « ${gateName} » : fusion automatique éteinte`);
  // La CI a jugé la PR sur la branche du moment : si celle-ci a avancé, le résultat ne vaut plus.
  const tip = read(`git/ref/heads/${branchPath(branch)}`).object.sha;
  refuse(read(`compare/${tip}...${sha}`).merge_base_commit?.sha !== tip, 'la branche de référence a avancé depuis');
  // Inutile de lire les fichiers d’une PR déjà refusée : elle n’est peut-être pas de Dependabot.
  if (reasons.length) return { reasons, sha };
  const [before, after] = [contents(tip, read), contents(sha, read)];
  reasons.push(...refusals(before, after), ...checkRefusals(sha, required, { read, list, number, base: branch }));
  // En dernier : ces lectures sortent de GitHub, et une PR refusée n’en a pas besoin.
  if (!reasons.length) for (const [name, version] of arrivals(before, after)) {
    const { date, integrity } = publishedAt(name, version), age = (now - Date.parse(date)) / 86_400_000;
    refuse(!integrity || integrity !== after.lock.packages[`${name}@${version}`].resolution.integrity, `${name} ${version} : empreinte différente de celle du registre`);
    refuse(!(age >= minimumAge), `${name} ${version} : publié depuis moins de ${minimumAge} jours, ou date inconnue`);
  }
  return { reasons, sha, branch, changes: [...changes(before, after), `Paquets du verrou : ${arrivals(before, after).map(([name, version]) => `${name} ${version}`).join(', ')}`] };
}
const attempt = (number, options) => { try { return examine(number, options); } catch (error) { return { reasons: [`examen impossible : ${error.message}`] }; } };

export function choose({ read = api, list = (path, pick) => pages(path, pick, read), ...options } = {}) {
  const lines = [], ready = [];
  for (const { number } of list('pulls?state=open', answer => answer).filter(pr => sameBot(pr.user) && pr.head.ref.startsWith('dependabot/npm_and_yarn/')).sort((a, b) => a.number - b.number)) {
    const { reasons, sha } = attempt(number, { read, list, ...options });
    lines.push(`- PR nº ${number} : ${reasons.length ? `attend une personne. ${reasons.slice(0, 12).join(' ; ')}` : 'prête'}`);
    if (!reasons.length) ready.push({ number, sha });
  }
  // Une seule à la fois : les suivantes devront repasser la CI sur la branche avancée.
  return { lines, chosen: ready[0] };
}
export function merge(number, sha, { write = api, ...options } = {}) {
  const verdict = attempt(number, options);
  if (verdict.sha !== sha) verdict.reasons.push('la PR a changé depuis le choix');
  if (verdict.reasons.length) return { merged: false, reasons: verdict.reasons };
  // « sha » : GitHub refuse si la PR a reçu un autre commit. La protection de la branche s’applique ici comme à une personne.
  const answer = write(`pulls/${number}/merge`, { method: 'PUT', body: { sha, merge_method: 'squash', commit_title: `Correctifs automatiques (#${number})`, commit_message: verdict.changes.join('\n') } });
  if (answer?.merged !== true) return { merged: false, reasons: ['GitHub n’a pas fusionné'] };
  // Une fusion faite par ce jeton ne lance aucune passe ; cet appel, si. Le ticket de surveillance signale son échec.
  write('actions/workflows/product.yml/dispatches', { method: 'POST', body: { ref: verdict.branch } });
  return { merged: true, reasons: [] };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , action, number, sha] = process.argv;
  // Des noms venus de la PR peuvent s’y trouver : sans caractère de mise en forme ni commande de journal.
  const plain = line => line.replace(/[^\p{L}\p{N} .,:;«»’'()@/→_+-]/gu, '');
  const say = text => { console.log(text); if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`); };
  if (action === 'choisir') {
    const { lines, chosen } = choose();
    say(lines.map(plain).join('\n') || 'Aucune mise à jour npm de Dependabot n’est ouverte.');
    if (chosen && process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `numero=${Number(chosen.number)}\ncommit=${/^[0-9a-f]{40}$/u.exec(chosen.sha)[0]}\n`);
  } else if (action === 'fusionner' && /^\d+$/u.test(number) && /^[0-9a-f]{40}$/u.test(sha)) {
    const { merged, reasons } = merge(Number(number), sha);
    say(merged ? `PR nº ${number} fusionnée, CI de la branche relancée.` : `PR nº ${number} non fusionnée. ${reasons.slice(0, 12).map(plain).join(' ; ')}`);
    if (!merged) process.exitCode = 1;
  } else { console.error('Usage : fusion.mjs choisir | fusionner <numéro> <commit>'); process.exitCode = 2; }
}
