/**
 * Épreuves à plusieurs pods sur un vrai Kubernetes, avec la vraie image et la vraie base partagée : cent vingt pages écrivent, un atelier est
 * en cours, et l’on retire, tue, fige, isole des pods, redémarre la base, met à jour puis revient. La salle est celle de tests/postgres/service/trial-crowd.mjs.
 *   tests/kubernetes/epreuves.sh prépare un cluster jetable et lance ce fichier. Jamais ailleurs que sur un cluster jetable : il tue des pods et leur base.
 * Réglages : CANEVIF_URL, EPREUVES_NOEUD (conteneur du nœud kind), EPREUVES_VERSIONS (dossiers Kustomize de la version suivante, puis de la première), EPREUVES_ADRESSES (« 172.18.0 », préfixe des postes).
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { setTimeout as pause } from 'node:timers/promises';
import { promisify } from 'node:util';
import { crowd, insist, invite, workshops } from '../postgres/service/trial-crowd.mjs';

const run = promisify(execFile);
const url = process.env.CANEVIF_URL;
const node = process.env.EPREUVES_NOEUD;
const [next, first] = (process.env.EPREUVES_VERSIONS ?? '').split(' ');
const wanted = new Set((process.env.EPREUVES ?? 'charge,ajout,retrait,tue,fige,isole,relais,base,tout,mise-a-jour,retour').split(','));
const context = ['--context', process.env.EPREUVES_CONTEXTE ?? 'kind-canevif-epreuves', '--namespace', 'canevif'];
const kube = async (...args) => (await run('kubectl', [...context, ...args], { maxBuffer: 1 << 26 })).stdout.trim();
const inNode = async (...args) => (await run('docker', ['exec', node, ...args])).stdout.trim();
const say = text => console.log(`${new Date().toISOString().slice(11, 19)} ${text}`);
const until = async (ready, limit, what) => { for (const end = Date.now() + limit; ;) { const value = await ready(); if (value) return value; if (Date.now() > end) throw new Error(`${what} : trop long`); await pause(1000); } };
const sql = text => kube('exec', 'canevif-postgres-0', '--', 'psql', '-h', '/run/postgresql', '-d', 'canevif', '-tAc', text);

const pods = async () => JSON.parse(await kube('get', 'pods', '-l', 'app.kubernetes.io/name=canevif', '-o', 'json')).items
  .filter(({ metadata, status }) => !metadata.deletionTimestamp && status.conditions?.some(({ type, status: value }) => type === 'Ready' && value === 'True'));
const several = count => until(async () => (await pods()).length >= count, 180_000, `${count} pods prêts`);
const holder = async board => (await sql(`SELECT p.name FROM cv_leases l JOIN cv_pods p ON p.number = l.pod WHERE l.subject = '${board}'`)).trim();
/** Le processus de Canevif de ce pod, vu du nœud. */
async function processOf(name) {
  const id = (await inNode('crictl', 'ps', '-q', '--name', '^canevif$', '--label', `io.kubernetes.pod.name=${name}`)).split('\n')[0];
  return JSON.parse(await inNode('crictl', 'inspect', id)).info.pid;
}
const address = async name => (await pods()).find(({ metadata }) => metadata.name === name).status.podIP;

const entries = () => [url];
// Le Service garde un poste sur son pod d’après son adresse : quarante postes en ont chacun une.
const prefix = process.env.EPREUVES_ADRESSES;
const from = prefix && (index => `${prefix}.${101 + index % 40}`);
const people = [];
for (let index = 0; index < 20; index++) {
  const email = `personne-${index}-${process.pid}@example.test`;
  const { status, data, cookie } = await insist(entries, '/api/auth/register', { method: 'POST', body: { name: `Personne ${index}`, email, password: crypto.randomUUID() } });
  assert.equal(status, 201, JSON.stringify(data));
  people.push({ ...data.user, cookie });
}
/** Un tableau du premier de `team`, ouvert aux autres. */
async function shared(name, team = people) {
  const { data } = await insist(entries, '/api/boards', { cookie: team[0].cookie, method: 'POST', body: { name } });
  await invite(entries, team[0], data.board.id, team.slice(1));
  return data.board.id;
}
const board = await shared('Salle');
say('comptes et tableau prêts');
await several(2);
const meeting = await workshops({ entries, from, people: people.slice(0, 8) });
const room = await crowd({ entries, from, people, board, count: Number(process.env.EPREUVES_PAGES ?? 120) });
say(`salle ouverte : ${room.pages.length} pages, ${(await pods()).length} pods`);
await pause(10_000);

const steps = {
  /** D’autres tableaux s’animent : l’autoscaler doit ajouter un pod sans qu’on le lui demande. */
  async charge() {
    const before = (await pods()).length;
    const others = [];
    for (let rank = 0; rank < Number(process.env.EPREUVES_TABLEAUX ?? 4); rank++) {
      const team = people.slice(1 + rank * 4, 5 + rank * 4); // Peu d’invitations par personne : leur nombre par minute est limité.
      others.push(await crowd({ entries, from: from && (index => from(index + rank * 7)), people: team, board: await shared(`Charge ${rank}`, team), count: 60, pace: 500 }));
    }
    const began = Date.now();
    say(`charge posée sur ${others.length} tableaux`);
    const watch = setInterval(async () => say(await kube('get', 'hpa', 'canevif', '--no-headers').catch(() => '')), 15_000);
    try { await until(async () => (await pods()).length > before, 420_000, 'pod ajouté par l’autoscaler'); } finally { clearInterval(watch); }
    say(`l’autoscaler est passé de ${before} à ${(await pods()).length} pods prêts en ${Math.round((Date.now() - began) / 1000)} s`);
    await pause(45_000);
    say(`baux par pod : ${await sql("SELECT string_agg(name || '=' || n, ' ') FROM (SELECT p.name, count(l.subject) AS n FROM cv_pods p LEFT JOIN cv_leases l ON l.pod = p.number GROUP BY 1) x")}`);
    for (const other of others) {
      const { confirmed, lost, doubled, missing, failures, phases: [{ p50, p95, max }] } = await other.finish();
      say(`tableau de charge : ${confirmed} confirmées, attente ${p50} · ${p95} · ${max} ms`);
      assert.deepEqual([lost, doubled, missing, failures], [0, 0, 0, []]);
    }
  },
  async ajout() {
    const count = (await pods()).length + 1;
    // La charge a pu mener l’autoscaler à son plafond de 4 pods : le relever, pour qu’il en vienne toujours un de plus.
    await kube('patch', 'hpa', 'canevif', '--type', 'merge', '-p', JSON.stringify({ spec: { minReplicas: count, maxReplicas: Math.max(4, count) } }));
    await several(count);
    await pause(8000);
  },
  /** Le pod du tableau, retiré comme le fait une mise à jour ou un nœud qu’on vide. */
  async retrait() { await kube('delete', 'pod', await holder(board), '--wait=true'); },
  async tue() {
    const name = await holder(board);
    await inNode('kill', '-KILL', String(await processOf(name)));
    say(`${name} tué`);
  },
  async fige() {
    const name = await holder(board);
    const pid = String(await processOf(name));
    await inNode('kill', '-STOP', pid);
    say(`${name} figé`);
    await pause(45_000);
    await inNode('kill', '-CONT', pid);
  },
  async isole() {
    const name = await holder(board);
    const rule = ['-s', await address(name), '-p', 'tcp', '--dport', '5432', '-j', 'DROP'];
    await inNode('iptables', '-I', 'FORWARD', ...rule);
    say(`${name} isolé de la base`);
    try { await pause(30_000); } finally { await inNode('iptables', '-D', 'FORWARD', ...rule); }
  },
  /** Les pods ne se joignent plus, mais chacun garde la base et ses pages : rien ne se perd, et le tableau reste joignable par tous une fois le réseau rendu. */
  async relais() {
    const rules = (await pods()).map(({ status }) => ['-d', status.podIP, '-p', 'tcp', '--dport', '4174', '-j', 'DROP']);
    for (const rule of rules) await inNode('iptables', '-I', 'FORWARD', ...rule);
    say(`${rules.length} pods ne se joignent plus`);
    try { await pause(Number(process.env.EPREUVES_RELAIS ?? 40) * 1000); } finally { for (const rule of rules) await inNode('iptables', '-D', 'FORWARD', ...rule); }
    say('réseau rendu');
  },
  async base() {
    await kube('delete', 'pod', 'canevif-postgres-0', '--wait=false');
    await pause(3000);
    await kube('wait', '--for=condition=Ready', 'pod/canevif-postgres-0', '--timeout=180s');
  },
  /** Coupure de courant : la base et tous les pods tombent ensemble, sans délai de grâce. */
  async tout() {
    await kube('delete', 'pod', '-l', 'app.kubernetes.io/name in (canevif,canevif-postgres)', '--grace-period=0', '--force', '--wait=false');
    say('base et pods arrêtés net');
    await pause(3000);
    await kube('wait', '--for=condition=Ready', 'pod/canevif-postgres-0', '--timeout=180s');
  },
  'mise-a-jour': () => change(next),
  retour: () => change(first),
};
/** Dans l’ordre du guide : le schéma, puis les pods, un par un. */
async function change(folder) {
  await kube('delete', 'job', 'canevif-schema', 'canevif-cles', '--ignore-not-found');
  await kube('apply', '-k', folder, '-l', 'app.kubernetes.io/name in (canevif-schema,canevif-reglages,canevif-cles)');
  await kube('wait', '--for=condition=complete', 'job/canevif-schema', '--timeout=300s');
  say(`schéma : ${await sql("SELECT string_agg(name, ' ' ORDER BY rank) FROM cv_steps")}`);
  await kube('apply', '-k', folder);
  await kube('rollout', 'status', 'deployment/canevif', '--timeout=900s');
  say(`servi par ${[...new Set((await pods()).map(({ spec }) => spec.containers[0].image))]}`);
}

for (const [name, step] of Object.entries(steps)) {
  if (!wanted.has(name)) continue;
  say(`— ${name}`);
  room.enter(name);
  await step();
  say(`personne retirée, réponse en ${await room.dismiss()} ms`);
  await several(2);
  await room.settled();
  await pause(5000);
}
await room.settled();
const workshop = await meeting.finish();
const report = await room.finish();
for (const { name, seconds, confirmed, p50, p95, max, codes, asked, refused, outage } of report.phases) {
  say(`${name} : ${confirmed} écritures en ${seconds} s ; attente ${p50} · ${p95} · ${max} ms ; fermetures ${JSON.stringify(codes)} ; ${asked} demandes, ${refused.length} refusées ${[...new Set(refused)].join(' ')} (${outage} ms)`);
}
say(`${report.confirmed} confirmées, ${report.written} enregistrées, ${report.lost} perdues, ${report.doubled} doublées ; ${report.outcasts.length} personnes retirées, ${report.outcasts.reduce((sum, { tries }) => sum + tries, 0)} essais de rentrer ; atelier revenu ${workshop.arrivals} fois`);
assert.deepEqual([report.lost, report.doubled, report.missing], [0, 0, 0]);
assert.deepEqual([...report.failures, ...workshop.failures], []);
assert.equal(await sql(`SELECT count(*) - count(DISTINCT operation_id) FROM board_operations WHERE board_id = '${board}'`), '0');
say('ÉPREUVES PASSÉES');
