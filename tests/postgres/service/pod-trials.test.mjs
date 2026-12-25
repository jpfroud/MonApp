/**
 * Épreuves à plusieurs pods (lot 44, étape D8) : cent vingt pages écrivent, un atelier est en cours, des personnes sont retirées, et rien de confirmé
 * ne se perd ni ne se double. Serveurs complets, processus séparés, même base. La même salle sert sur un vrai cluster : tests/kubernetes/epreuves.mjs.
 */
import assert from 'node:assert/strict';
import { appendFile, cp, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { describe, test } from 'node:test';
import { account, request } from '../../product/support.mjs';
import { holder, serve } from './pod-servers.mjs';
import { folder, node, query, relay, root, serviceBase, until } from './support.mjs';
import { crowd, invite, workshops } from './trial-crowd.mjs';

const editors = 120;
// Moins que la patience d’une page (15 s, src/live-silence.ts). Seul sur sa machine, l’essai mesure environ 1 s ; à côté d’autres, il en a mis 8.
const unnoticed = 10_000;
const options = { timeout: 330_000 };

/** Des pods qu’on ajoute, retire ou malmène ; chacun a sa prise vers la base. `entries` : ceux à qui le Service enverrait une page. */
function fleet(t, base) {
  const pods = [];
  let count = 0;
  const open = [];
  const entries = () => open.map(({ url }) => url);
  const leaves = pod => { const at = open.indexOf(pod); if (at >= 0) open.splice(at, 1); };
  return {
    pods, entries, leaves,
    returns: pod => open.push(pod),
    async add(more) {
      const link = await relay(t);
      const pod = Object.assign(await serve(t, base.address(link.directory), `pod-${++count}`, more), { link });
      pods.push(pod);
      open.push(pod);
      return pod;
    },
    /** Comme Kubernetes : plus de nouvelle connexion, puis l’arrêt propre. */
    async retire(pod) {
      leaves(pod);
      await pause(300);
      const gone = once(pod.child, 'exit');
      pod.child.kill('SIGTERM');
      const [code] = await gone;
      pods.splice(pods.indexOf(pod), 1);
      assert.equal(code, 0, pod.child.said.slice(-600));
    },
    async kill(pod) {
      const gone = once(pod.child, 'exit');
      pod.child.kill('SIGKILL');
      await gone;
      leaves(pod);
      pods.splice(pods.indexOf(pod), 1);
    },
  };
}
async function room(t, fleet, base) {
  const { entries } = fleet;
  const people = [];
  for (let index = 0; index < 20; index += 5) people.push(...await Promise.all(Array.from({ length: 5 }, (_, more) => account(entries()[more % entries().length], `Personne ${index + more}`))));
  const { data } = await request(entries()[0], '/api/boards', { cookie: people[0].cookie, method: 'POST', body: { name: 'Salle' } });
  const board = data.board.id;
  await invite(entries, people[0], board, people.slice(1));
  const meeting = await workshops({ entries, people: people.slice(0, 8) });
  const salle = await crowd({ entries, people, board, count: editors });
  t.after(() => Promise.all(salle.pages.map(page => { page.stopped = true; page.socket?.terminate(); })));
  return { base, board, people, meeting, salle, owner: () => fleet.pods.find(pod => pod.name === held), async find() { held = await holder(base, board); return fleet.pods.find(pod => pod.name === held); } };
}
let held;
/** Fin de la salle : tous les comptes justes. */
async function conclude(t, { base, board, meeting, salle }) {
  await salle.settled();
  const workshop = await meeting.finish();
  const report = await salle.finish();
  for (const { name, seconds, confirmed, p50, p95, max, codes, asked, refused, outage } of report.phases) {
    t.diagnostic(`${name} : ${confirmed} écritures en ${seconds} s, attente ${p50} · ${p95} · ${max} ms ; fermetures ${JSON.stringify(codes)} ; ${asked} demandes, ${refused.length} refusées ${[...new Set(refused)]}${outage ? `, ${outage} ms` : ''}`);
  }
  t.diagnostic(`${report.confirmed} confirmées, ${report.written} enregistrées, ${report.lost} perdues, ${report.doubled} doublées ; ${report.outcasts.length} personnes retirées ; atelier revenu ${workshop.arrivals} fois`);
  assert.equal(report.lost, 0, 'écriture confirmée perdue');
  assert.equal(report.missing, 0, 'révision manquante');
  assert.equal(report.doubled, 0, 'écriture enregistrée deux fois');
  assert.deepEqual([...report.failures, ...workshop.failures], []);
  const [{ twice }] = await query(base.name, 'SELECT count(*)::int - count(DISTINCT operation_id)::int AS twice FROM board_operations WHERE board_id = $1', [board]);
  assert.equal(twice, 0);
  return report;
}
/** La version d’après, telle qu’elle serait : une étape déclarée additive de plus, une table neuve. */
async function following(t) {
  const later = await mkdtemp(join(folder, 'suivante-'));
  t.after(() => rm(later, { recursive: true, force: true }));
  for (const name of ['server', 'dist']) await cp(join(root, name), join(later, name), { recursive: true }).catch(error => { if (name === 'server' || error.code !== 'ENOENT') throw error; });
  await cp(join(root, 'package.json'), join(later, 'package.json'));
  await symlink(join(root, 'node_modules'), join(later, 'node_modules'));
  const schema = join(later, 'server/postgres/schema');
  await writeFile(join(schema, '9999-essai.sql'), 'CREATE TABLE essais (id text PRIMARY KEY);\n');
  await writeFile(join(schema, '9999-essai.sqlite.json'), JSON.stringify({ statements: ['CREATE TABLE essais (id TEXT PRIMARY KEY) STRICT'] }));
  await appendFile(join(later, 'server/postgres/frozen.mjs'), "\nmigrations.push('9999-essai'); order.splice(migrations.length - 1, 0, '9999-essai'); additive.push('9999-essai');\n");
  return later;
}
const worst = (report, name) => report.phases.find(phase => phase.name === name).max;

describe('épreuves à plusieurs pods', { concurrency: 1 }, () => {
  test('pod ajouté, retiré, tué, figé, isolé, puis base coupée, pendant que cent vingt pages écrivent', options, async t => {
    const base = await serviceBase(t);
    const pods = fleet(t, base);
    await pods.add();
    await pods.add();
    const scene = await room(t, pods, base);
    const { salle } = scene;
    await pause(6000);

    salle.enter('pod ajouté');
    await pods.add();
    await salle.dismiss();
    await pause(4000);

    salle.enter('pod retiré');
    await pods.retire(await scene.find());
    await salle.dismiss();
    await pause(3000);
    await salle.settled();

    salle.enter('pod tué');
    await pods.kill(await scene.find());
    await salle.dismiss();
    await salle.settled();
    await pods.add();

    salle.enter('pod figé');
    const frozen = await scene.find();
    frozen.child.kill('SIGSTOP');
    // Sa sonde le sort du Service après trois essais manqués.
    setTimeout(() => pods.leaves(frozen), 11_000);
    await salle.dismiss();
    await salle.settled();
    await pause(4000);
    frozen.child.kill('SIGCONT');
    await pause(3000);
    pods.leaves(frozen);
    pods.returns(frozen);

    salle.enter('pod isolé de la base');
    const alone = await scene.find();
    await alone.link.cut();
    await salle.dismiss();
    pods.leaves(alone);
    await salle.settled();
    await alone.link.restore();
    await pause(3000);
    pods.returns(alone);

    salle.enter('base coupée 2 s');
    await Promise.all(pods.pods.map(({ link }) => link.cut()));
    await pause(2000);
    await Promise.all(pods.pods.map(({ link }) => link.restore()));
    await salle.dismiss();
    await salle.settled();
    await pause(3000);

    const report = await conclude(t, scene);
    assert.ok(worst(report, 'pod retiré') < unnoticed, 'un retrait prévu ne se remarque pas');
  });

  test('version suivante avec une étape de schéma, puis retour à la précédente, sans arrêter la salle', options, async t => {
    const base = await serviceBase(t);
    const later = await following(t);
    const pods = fleet(t, base);
    await pods.add();
    await pods.add();
    const scene = await room(t, pods, base);
    const { salle } = scene;
    await pause(4000);
    /** Un pod neuf, puis un ancien de moins, comme le Deployment (maxSurge 1, maxUnavailable 0). */
    const replace = async (name, code) => {
      for (const [index, old] of [...pods.pods].entries()) {
        salle.enter(`${name}, pod ${index + 1}`);
        await pods.add(code && { code });
        if (!index) await salle.dismiss();
        await pause(2000);
        await pods.retire(old);
        await pause(3000);
        await salle.settled();
      }
    };
    salle.enter('étape de schéma');
    const { stdout } = await node(['server/postgres/manage.mjs', 'migrate', '--database', base.owner, '--account', 'service_canevif'], { cwd: later });
    assert.match(stdout, /9999-essai/u);
    await pause(2000);
    await replace('mise à jour', later);
    await replace('retour');
    const report = await conclude(t, scene);
    const planned = report.phases.map(({ name }) => name).filter(name => name !== 'départ');
    for (const name of planned) assert.ok(worst(report, name) < unnoticed, `${name} : ${worst(report, name)} ms`);
  });
});
