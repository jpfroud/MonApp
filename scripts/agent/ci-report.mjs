// Relevé court d’une passe « Canevif product checks », comparée aux précédentes de la branche.
// node scripts/agent/ci-report.mjs [passe] [--causes]     dernière passe commencée sans argument ; --causes ajoute l’erreur de chaque échec
// Les journaux lus sont résumés dans .local/ci : une passe terminée n’est téléchargée qu’une fois.
import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const compared = 5;
const cache = fileURLToPath(new URL('../../.local/ci/', import.meta.url));
mkdirSync(cache, { recursive: true });
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const repository = git('config', 'remote.origin.url').match(/([^/:]+\/[^/]+?)(?:\.git)?$/u)[1];
const exec = promisify(execFile);
const api = async path => (await exec('gh', ['api', `repos/${repository}/actions/${path}`], { maxBuffer: 1 << 28 })).stdout;
const json = async path => JSON.parse(await api(path));

function readLog(raw) {
  const log = raw.replace(/^\uFEFF?\d{4}-\d\d-\d\dT[\d:.]+Z ?/gmu, '').replace(/\u001b\[[0-9;]*m/gu, '');
  const count = word => Number(log.match(new RegExp(`^ +(\\d+) ${word}`, 'mu'))?.[1] ?? 0);
  const failures = {};
  // Le résumé final de Playwright donne un bloc numéroté par échec. Le titre sert de repère : les numéros de ligne changent d’un commit à l’autre.
  for (const block of log.split(/^ {2}\d+\) \[/mu).slice(1)) {
    const [, file, line, title] = block.split('\n')[0].match(/ › tests\/browser\/([\w.-]+?)(?:\.spec)?\.mjs:(\d+):\d+ › (.+?)(?: ─+)?\s*$/u) ?? [];
    if (!file) continue;
    const error = block.match(/^ {4}(?:\w*Error|Test timeout).*$/mu)?.[0].trim() ?? '';
    const values = block.match(/^ +(?:Locator:|- waiting for|Expected.*?:|Received.*?:).*$/gmu)?.slice(0, 3).map(text => text.trim()) ?? [];
    const source = block.match(/^ *> *(\d+) \| *(.*)$/mu) ?? [];
    failures[`${file} › ${title}`] = { line, cause: [error, ...values].join(' ; ').slice(0, 400), source: `${source[1] ?? ''} ${source[2] ?? ''}`.trim().slice(0, 200) };
  }
  return { passed: count('passed'), failed: count('failed'), flaky: count('flaky'), skipped: count('skipped'), missing: count('did not run'), failures };
}

async function readPass(run) {
  const file = `${cache}${run.id}.json`;
  const kept = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { jobs: {} };
  // Relancer des jobs garde le numéro de la passe : seule la tentative change.
  if (kept.complete && kept.attempt === run.run_attempt) return kept;
  const pass = { id: run.id, sha: run.head_sha.slice(0, 8), attempt: run.run_attempt, status: run.status, conclusion: run.conclusion, complete: run.status === 'completed', jobs: {} };
  const { jobs } = await json(`runs/${run.id}/jobs?per_page=100`);
  await Promise.all(jobs.map(async job => {
    if (kept.jobs[job.name]?.id === job.id && kept.jobs[job.name].read) { pass.jobs[job.name] = kept.jobs[job.name]; return; }
    const entry = pass.jobs[job.name] = { id: job.id, status: job.status, conclusion: job.conclusion,
      failedStep: job.steps?.find(step => step.conclusion && !['success', 'skipped'].includes(step.conclusion))?.name };
    if (!job.name.startsWith('e2e (') || !['success', 'failure'].includes(job.conclusion)) return;
    // Un journal illisible laisse la partie sans résultat, et la passe sera relue la prochaine fois.
    try { Object.assign(entry, { read: true, ...readLog(await api(`jobs/${job.id}/logs`)) }); } catch { delete entry.read; pass.complete = false; }
  }));
  writeFileSync(file, JSON.stringify(pass));
  return pass;
}

function byBrowser(pass) {
  const browsers = {};
  for (const [name, job] of Object.entries(pass.jobs)) {
    const [, browser, part] = name.match(/^e2e \((\w+), (\d+)\)/u) ?? [];
    if (!browser) continue;
    const total = browsers[browser] ??= { passed: 0, failed: 0, flaky: 0, skipped: 0, missing: 0, parts: 0, unread: [], failures: {} };
    total.parts++;
    // Une partie arrêtée avant ses parcours, ou sans total, ne dit rien de ses scénarios.
    if (!job.read || !job.passed && !job.failed) { total.unread.push(`${part} ${job.conclusion ?? job.status}${job.failedStep ? ` à l’étape « ${job.failedStep.slice(0, 60)} »` : ''}`); continue; }
    for (const key of ['passed', 'failed', 'flaky', 'skipped', 'missing']) total[key] += job[key];
    Object.assign(total.failures, job.failures);
  }
  return browsers;
}

// Une session démarre parfois sans branche courante.
const branch = git('branch', '--show-current') || 'codex/canevif-suite-v3';
const causes = process.argv.includes('--causes');
const asked = process.argv.slice(2).find(argument => /^\d+$/u.test(argument));
const { workflow_runs: runs } = await json(`workflows/product.yml/runs?branch=${encodeURIComponent(branch)}&per_page=100`);
// Une passe en attente, ou remplacée avant son départ, n’a joué aucun parcours : elle ne sert pas de comparaison.
const played = runs.filter(({ status, conclusion }) => status !== 'pending' && conclusion !== 'cancelled');
const shown = asked ? runs.find(({ id }) => id === Number(asked)) ?? await json(`runs/${asked}`) : played[0];
if (!shown) { console.log(`Aucune passe commencée sur ${branch}.`); process.exit(); }
const older = played.filter(run => run.created_at < shown.created_at).slice(0, compared);
const [pass, ...previous] = await Promise.all([shown, ...older].map(readPass));

console.log(`${pass.sha} · passe ${pass.id}${pass.attempt > 1 ? `, tentative ${pass.attempt}` : ''} · ${pass.status}${pass.conclusion ? ` · ${pass.conclusion}` : ''}`);
if (!asked && runs[0].id !== pass.id) console.log(`dernier push : ${runs[0].head_sha.slice(0, 8)}, passe ${runs[0].id} · ${runs[0].conclusion ?? runs[0].status}`);
console.log(previous.length ? `comparée à ${previous.map(other => other.sha).join(' ')}` : 'sans comparaison : « nouveau » ne veut rien dire ici');
const others = Object.entries(pass.jobs).filter(([name]) => !name.startsWith('e2e ('));
const open = others.filter(([, job]) => job.conclusion !== 'success').map(([name, job]) => `${name} ${job.conclusion ?? job.status}${job.failedStep ? ` (${job.failedStep.slice(0, 80)})` : ''}`);
console.log(`hors navigateur : ${[`${others.length - open.length} réussis sur ${others.length}`, ...open].join(' · ')}`);
for (const [browser, total] of Object.entries(byBrowser(pass)).sort()) {
  const extra = [total.flaky && `${total.flaky} instables`, total.missing && `${total.missing} non joués`, total.unread.length && `parties sans résultat : ${total.unread.join(', ')}`].filter(Boolean);
  console.log(`${browser} : ${[`${total.passed} réussis`, `${total.failed} échecs`, `${total.skipped} ignorés`, ...extra].join(' · ')}`);
  const earlier = previous.map(other => ({ sha: other.sha, ...byBrowser(other)[browser] })).filter(other => other.failures);
  for (const [title, failure] of Object.entries(total.failures)) {
    const seen = earlier.filter(other => other.failures[title]).map(other => other.sha);
    console.log(`  ${seen.length ? `répété (${seen.join(' ')})` : 'nouveau'} · ${title.replace(' › ', `:${failure.line} › `).slice(0, 170)}`);
    if (causes) console.log(`      ${failure.cause}\n      > ${failure.source}`);
  }
  // Un échec n’a disparu que si tout a été rejoué.
  const last = earlier.find(other => !other.unread.length && !other.missing);
  if (last && !total.unread.length && !total.missing) console.log(`  disparus depuis ${last.sha} : ${Object.keys(last.failures).filter(title => !total.failures[title]).map(title => title.slice(0, 90)).join(' | ') || 'aucun'}`);
}
