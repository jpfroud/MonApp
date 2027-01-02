/**
 * Essai au hasard de longue durée, à la main. Il lance ses propres serveurs, sur un PostgreSQL jetable :
 *   tests/postgres/with.sh node scripts/agent/hasard.mjs --graines 1-40 --objets 0,30,1000 --gestes 200 --moteurs chromium,firefox,webkit --ensemble 3
 * Rejouer un défaut : la même graine, les mêmes objets et le même moteur. `--seulement 12,31` ne garde que ces gestes, `--journal` les écrit tous.
 * `--reduire "rétablir"` cherche le plus petit nombre de gestes qui donne encore un défaut dont le texte contient ces mots.
 * `--outils` ajoute les outils glissés depuis la barre, avec une touche ou la molette au milieu du geste.
 * `--personnes 3` : autant de pages sur le même tableau, chacune avec ses gestes ; à chaque tour, chacune annule puis rétablit ses seules actions. `--coupures` leur retire le réseau par moments.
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
  ensemble: { type: 'string', default: '3' }, port: { type: 'string', default: '7600' }, seulement: { type: 'string' }, tour: { type: 'string', default: '20' }, lent: { type: 'string', default: '1000' }, 'sans-extremes': { type: 'boolean' }, outils: { type: 'boolean' }, journal: { type: 'boolean' }, reduire: { type: 'string' }, fois: { type: 'string', default: '1' }, personnes: { type: 'string', default: '1' }, coupures: { type: 'boolean' } } });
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

/** Attend tout le monde, puis fait le travail de chacun l’un après l’autre. Une personne partie ne retient pas les autres. */
function meeting(count) {
  let here = [], expected = count;
  const gather = async () => {
    const all = here;
    here = [];
    for (const { work, named, done } of all) {
      const others = new Set(all.filter(other => other.named !== named).flatMap(other => [...other.named]));
      await work(others).then(() => done(), error => done(Promise.reject(error)));
    }
  };
  const check = () => { if (here.length && here.length >= expected) void gather(); };
  return { meet: (work, named) => new Promise(done => { here.push({ work, named, done }); check(); }), leave: () => { expected -= 1; check(); } };
}

async function playTogether(base, run) {
  const started = Date.now();
  const lines = [];
  const browser = await playwright[run.engine].launch(run.engine === 'chromium' && installed ? { executablePath: installed } : {});
  const people = [];
  let results;
  try {
    const call = async (page, path, data, method = 'post') => {
      const answer = await page.request[method](path, { data });
      if (!answer.ok()) throw new Error(`${path} refusé : ${(await answer.text()).slice(0, 300)}`);
      return answer.json();
    };
    let board;
    for (let at = 0; at < Number(values.personnes); at++) {
      const context = await browser.newContext({ viewport: { width: 1300, height: 840 }, locale: 'fr-FR', baseURL: base });
      const page = await context.newPage();
      page.setDefaultTimeout(25_000);
      await call(page, '/api/auth/register', { name: `Hasard ${at}`, email: `${randomUUID()}@example.test`, password: `Qa-${randomUUID()}` });
      if (at) await call(page, '/api/invites/redeem', { token: (await call(people[0].page, `/api/boards/${board.id}/invite`, { role: 'editor' })).token });
      else ({ board } = await call(page, '/api/boards/import', { name: `Graine ${run.seed}`, objects: randomScene(run.seed, run.count, { extremes: !values['sans-extremes'] }) }));
      people.push({ context, page });
    }
    const { meet, leave } = meeting(people.length);
    results = await Promise.all(people.map(async ({ context, page }, at) => {
      await page.goto(`/?board=${board.id}`);
      await page.locator('#connection-status').filter({ hasText: 'En direct' }).waitFor();
      let steps = 0, back;
      const online = async () => { clearTimeout(back); await context.setOffline(false).catch(() => {}); };
      try {
        return await playRandomly(page, { seed: run.seed * 31 + at, steps: Number(values.gestes), round: Number(values.tour), slow: Number(values.lent), boardId: board.id, only, tools: values.outils,
          // Le réseau est revenu quand on se retrouve.
          meet: async (work, named) => { await online(); await page.locator('#connection-status').filter({ hasText: 'En direct' }).waitFor({ timeout: 40_000 }); return meet(work, named); },
          log: line => {
            lines.push(`${at} ${line}`); if (values.journal) console.log(at, line);
            if (values.coupures && /^\d/u.test(line) && ++steps % 7 === 3 + at) { lines.push(`${at} sans réseau`); void context.setOffline(true); clearTimeout(back); back = setTimeout(online, 400 + steps * 137 % 3500); }
          } });
      } finally { await online(); leave(); }
    }));
  } catch (error) { results = [{ problems: [{ kind: 'ouverture', detail: error.message.slice(0, 500) }], slowest: {}, done: 0, wire: [] }]; }
  await Promise.race([browser.close().catch(() => {}), new Promise(resolve => setTimeout(resolve, 5000))]);
  return { problems: results.flatMap(({ problems }, at) => problems.map(({ kind, detail }) => ({ kind: `${kind} (personne ${at})`, detail }))), slowest: results.map(({ slowest }) => slowest).sort((a, b) => b.time - a.time)[0],
    done: Math.min(...results.map(({ done }) => done)), wire: results.flatMap(({ wire }, at) => (wire ?? []).map(line => `${at} ${line}`)), lines, time: Math.round((Date.now() - started) / 1000) };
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
      const { problems, slowest, done, lines, wire = [], time } = await (Number(values.personnes) > 1 ? playTogether(base, run) : play(base, run, only));
      console.log(`${problems.length ? '✘' : '✓'} ${run.engine} graine ${run.seed}, ${run.count} objets, ${done} gestes, ${time} s, le plus lent ${Math.round(slowest.time ?? 0)} ms (${slowest.step} ${slowest.name})`);
      for (const { kind, detail } of problems) console.log(`    ${kind} : ${detail.replaceAll('\n', '\n      ')}`);
      appendFileSync('.local/hasard.jsonl', `${JSON.stringify({ ...run, steps: Number(values.gestes), done, slowest, problems, tail: problems.length ? lines.slice(-40) : [], wire: problems.length ? wire : [] })}\n`);
    }
  } finally { server.kill(); }
}
await Promise.all(Array.from({ length: Math.min(Number(values.ensemble), runs.length) }, (_, rank) => worker(rank)));
