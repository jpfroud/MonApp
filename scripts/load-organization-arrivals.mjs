/**
 * Import d’un annuaire, puis connexions du matin, et le retard infligé pendant ce temps aux autres personnes.
 *
 *   node scripts/load-organization-arrivals.mjs --database /tmp/organisation.sqlite --accounts 1000 --signins 500
 *
 * La base est modifiée : travailler sur une copie. Le fournisseur de connexion d’essai signe dans le processus du serveur,
 * qui paie donc aussi son travail.
 */
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { createClient, machine, percentile, startOrganizationServer, watchOthers } from './load-organization.mjs';

const { values } = parseArgs({ options: { database: { type: 'string' }, accounts: { type: 'string', default: '1000' },
  signins: { type: 'string', default: '500' }, parallel: { type: 'string', default: '8' }, output: { type: 'string' } } });
if (!values.database) throw new Error('--database est requis.');
const parallel = Number(values.parallel);
const run = randomUUID().slice(0, 8);
const schemas = kind => [`urn:ietf:params:scim:schemas:core:2.0:${kind}`];
const cookies = answer => (answer.headers['set-cookie'] ?? []).map(line => line.split(';')[0]).filter(value => !value.endsWith('='));

const server = await startOrganizationServer(values.database, { authRateLimit: true });
const client = createClient(server.url);
const others = watchOthers(server.url);
const report = { date: new Date().toISOString(), machine: machine(), etapes: [] };

async function step(label, total, work, width = parallel) {
  const times = [];
  await server.usage();
  others.take();
  const started = performance.now();
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(width, total) }, async () => {
    while (next < total) {
      const index = next;
      next += 1;
      const before = performance.now();
      await work(index);
      times.push(performance.now() - before);
    }
  }));
  const seconds = (performance.now() - started) / 1000;
  const usage = await server.usage();
  const waited = others.take();
  const result = { etape: label, nombre: total, secondes: Math.round(seconds * 10) / 10, parSeconde: Math.round(total / seconds), p95Ms: percentile(times, 0.95),
    autresP95Ms: percentile(waited, 0.95), autresMaxMs: percentile(waited, 1), processeur: Math.round(usage.cpuCores * 100) / 100, memoireMio: Math.round(usage.rssMiB) };
  report.etapes.push(result);
  console.log(JSON.stringify(result));
}
async function scim(status, path, method, body) {
  const answer = await client.call(`/scim/v2${path}`, { scim: true, method, body });
  if (answer.status !== status) throw new Error(`${method} ${path} : ${answer.status} ${JSON.stringify(answer.data)}`);
  return answer.data;
}
const lookup = index => scim(200, `/Users?filter=${encodeURIComponent(`userName eq "${run}-${index}@example.test"`)}`, 'GET');

try {
  const total = Number(values.accounts);
  const ids = [];
  await step('annuaire · premier import', total, async index => {
    if ((await lookup(index)).totalResults) throw new Error('Compte déjà importé.');
    ids[index] = (await scim(201, '/Users', 'POST', { schemas: schemas('User'), userName: `${run}-${index}@example.test`, displayName: `Import ${index}`,
      externalId: `${run}-${index}`, active: true, emails: [{ value: `${run}-${index}@example.test`, primary: true }] })).id;
  });
  await step('annuaire · relance complète', total, lookup);
  const groups = [];
  await step('annuaire · un groupe de 60 personnes', 100, async index => {
    groups[index] = (await scim(201, '/Groups', 'POST', { schemas: schemas('Group'), displayName: `Import ${run} ${index}`,
      members: Array.from({ length: Math.min(60, total) }, (_, order) => ({ value: ids[(index * 60 + order) % total] })) })).id;
  });
  await step(`annuaire · un groupe de ${Math.min(2000, total)} personnes`, 5, index => scim(200, `/Groups/${groups[index]}`, 'PATCH', {
    schemas: ['urn:ietf:params:scim:api:messages:2.0:PatchOp'], Operations: [{ op: 'replace', path: 'members', value: ids.slice(0, 2000).map(value => ({ value })) }] }), 1);

  await step('matin · connexion et accueil', Number(values.signins), async index => {
    const started = await client.call('/api/auth/oidc/start', { method: 'POST', body: {} });
    if (started.status !== 200) throw new Error(`Connexion ${index + 1} : ${started.status}`);
    const flow = cookies(started).join('; ');
    const { path } = await server.ask({ kind: 'authorize', url: started.data.authorizationUrl, subject: `sujet-${index}` });
    const returned = await client.call(path, { cookie: flow });
    const finished = await client.call('/api/auth/oidc/complete-login', { method: 'POST', body: {}, cookie: cookies(returned).join('; ') || flow });
    if (finished.status !== 200) throw new Error(`Retour ${index + 1} : ${finished.status} ${JSON.stringify(finished.data)}`);
    const cookie = cookies(finished).join('; ');
    await Promise.all(['/api/auth/me', '/api/boards', '/api/organizations', '/api/notifications'].map(async address => {
      if ((await client.call(address, { cookie })).status !== 200) throw new Error(`Accueil ${address} refusé.`);
    }));
  }, 20);
  if (values.output) await writeFile(values.output, `${JSON.stringify(report, null, 2)}\n`);
} finally {
  await others.stop();
  client.close();
  await server.close();
}
