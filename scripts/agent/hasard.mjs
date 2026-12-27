/**
 * Essai au hasard de longue durée, à la main. Il lance ses propres serveurs, sur un PostgreSQL jetable :
 *   tests/postgres/with.sh node scripts/agent/hasard.mjs --graines 1-40 --objets 0,30,1000 --gestes 200 --moteurs chromium,firefox,webkit --ensemble 3
 * Rejouer un défaut : la même graine, les mêmes objets et le même moteur. `--seulement 12,31` ne garde que ces gestes, `--journal` les écrit tous.
 * `--reduire "rétablir"` cherche le plus petit nombre de gestes qui donne encore un défaut dont le texte contient ces mots.
 * `--outils` ajoute les outils glissés depuis la barre, avec une touche ou la molette au milieu du geste.
 * Le compte rendu, un défaut par ligne, va dans .local/hasard.jsonl.
 */
import { spawn, execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, globSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const root = fileURLToPath(new URL('../../', import.meta.url));
process.chdir(root);
if (!process.env.CANEVIF_TEST_POSTGRES) throw new Error('Lancer par tests/postgres/with.sh node scripts/agent/hasard.mjs');
const { values } = parseArgs({ options: { graines: { type: 'string', default: '1-6' }, objets: { type: 'string', default: '0,30' }, gestes: { type: 'string', default: '100' }, moteurs: { type: 'string', default: 'chromium' },
  ensemble: { type: 'string', default: '3' }, port: { type: 'string', default: '7600' }, seulement: { type: 'string' }, tour: { type: 'string', default: '20' }, lent: { type: 'string', default: '1000' }, 'sans-extremes': { type: 'boolean' }, outils: { type: 'boolean' }, journal: { type: 'boolean' }, reduire: { type: 'string' }, fois: { type: 'string', default: '1' } } });
const engines = values.moteurs.split(',');
if (engines.some(name => name !== 'chromium')) process.env.PLAYWRIGHT_BROWSERS_PATH = /PLAYWRIGHT_BROWSERS_PATH=(\S+)/u.exec(execFileSync('scripts/agent/engines.sh', { encoding: 'utf8' }))[1];
process.env.FONTCONFIG_FILE ??= `${root}scripts/agent/fonts.conf`;
const playwright = await import('@playwright/test');
const { playRandomly, randomScene } = await import('../../tests/browser/random-play.mjs');
const installed = [globSync('/opt/pw-browsers/chromium_headless_shell-*/*/chrome-headless-shell').sort().at(-1), '/opt/pw-browsers/chromium'].find(path => path && existsSync(path));
const [first, last = first] = values.graines.split('-').map(Number);
const runs = engines.flatMap(engine => values.objets.split(',').map(Number).flatMap(count => Array.from({ length: (last - first + 1) * Number(values.fois) }, (_, at) => ({ engine, count, seed: first + at % (last - first + 1) }))));
mkdirSync('.local/hasard-images', { recursive: true });
const only = values.seulement && new Set(values.seulement.split(',').flatMap(part => { const [from, to = from] = part.split('-').map(Number); return Array.from({ length: to - from + 1 }, (_, at) => from + at); }));

async function play(base, run, only) {
  const started = Date.now();
  const lines = [];
  const browser = await playwright[run.engine].launch(run.engine === 'chromium' && installed ? { executablePath: installed } : {});
  let result;
  try {
    const context = await browser.newContext({ viewport: { width: 1300, height: 840 }, locale: 'fr-FR', baseURL: base });
    const page = await context.newPage();
    page.setDefaultTimeout(25_000);
    await page.request.post('/api/auth/register', { data: { name: 'Hasard', email: `${randomUUID()}@example.test`, password: `Qa-${randomUUID()}` } });
    const answer = await page.request.post('/api/boards/import', { data: { name: `Graine ${run.seed}`, objects: randomScene(run.seed, run.count, { extremes: !values['sans-extremes'] }) } });
    if (!answer.ok()) throw new Error(`Import refusé : ${(await answer.text()).slice(0, 300)}`);
    const { board } = await answer.json();
    await page.goto(`/?board=${board.id}`);
    await page.locator('#connection-status').filter({ hasText: 'En direct' }).waitFor();
    result = await playRandomly(page, { seed: run.seed, steps: Number(values.gestes), round: Number(values.tour), slow: Number(values.lent), boardId: board.id, only, tools: values.outils, pictures: `.local/hasard-images/${run.engine}-${run.count}-${run.seed}`,
      log: line => { lines.push(line); if (values.journal) console.log(line); } });
  } catch (error) { result = { problems: [{ kind: 'ouverture', detail: error.message.slice(0, 500) }], slowest: {}, done: 0 }; }
  await Promise.race([browser.close().catch(() => {}), new Promise(resolve => setTimeout(resolve, 5000))]);
  return { ...result, lines, time: Math.round((Date.now() - started) / 1000) };
}

/** Retire des gestes tant que le défaut revient. */
async function reduce(base, run) {
  const seek = result => result.problems.find(({ kind, detail }) => `${kind} ${detail}`.includes(values.reduire));
  let kept = [...only ?? Array.from({ length: Number(values.gestes) }, (_, at) => at)];
  let best = await play(base, run, new Set(kept));
  if (!seek(best)) { console.log(`graine ${run.seed}, ${run.count} objets : défaut non revu`); return; }
  for (let size = Math.ceil(kept.length / 2); size >= 1; size = size > 1 ? Math.ceil(size / 2) : 0) {
    for (let from = kept.length - size; from > -size; from -= size) {
      const fewer = kept.filter((_, at) => at < from || at >= from + size);
      if (!fewer.length || fewer.length === kept.length) continue;
      const tried = await play(base, run, new Set(fewer));
      if (seek(tried)) { kept = fewer; best = tried; }
    }
  }
  const { kind, detail } = seek(best);
  console.log(`graine ${run.seed}, ${run.count} objets, ${run.engine} : --seulement ${kept.join(',')}\n  ${best.lines.join('\n  ')}\n  ${kind} : ${detail.replaceAll('\n', '\n    ')}`);
}

async function worker(rank) {
  const port = Number(values.port) + rank;
  const server = spawn('node', ['server/index.mjs'], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', CANEVIF_DB: `.local/hasard-${randomUUID()}.sqlite` }, stdio: ['ignore', 'ignore', 'inherit'] });
  const base = `http://127.0.0.1:${port}`;
  for (let tries = 0; tries < 100; tries++) { if (await fetch(`${base}/api/health`).then(({ ok }) => ok, () => false)) break; await new Promise(resolve => setTimeout(resolve, 200)); }
  try {
    for (let run; (run = runs.shift());) {
      if (values.reduire) { await reduce(base, run); continue; }
      const { problems, slowest, done, lines, wire = [], time } = await play(base, run, only);
      console.log(`${problems.length ? '✘' : '✓'} ${run.engine} graine ${run.seed}, ${run.count} objets, ${done} gestes, ${time} s, le plus lent ${Math.round(slowest.time ?? 0)} ms (${slowest.step} ${slowest.name})`);
      for (const { kind, detail } of problems) console.log(`    ${kind} : ${detail.replaceAll('\n', '\n      ')}`);
      appendFileSync('.local/hasard.jsonl', `${JSON.stringify({ ...run, steps: Number(values.gestes), done, slowest, problems, tail: problems.length ? lines.slice(-40) : [], wire: problems.length ? wire : [] })}\n`);
    }
  } finally { server.kill(); }
}
await Promise.all(Array.from({ length: Math.min(Number(values.ensemble), runs.length) }, (_, rank) => worker(rank)));
