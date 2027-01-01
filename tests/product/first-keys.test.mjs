import assert from 'node:assert/strict';
import { X509Certificate } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { databaseCertificate, inCluster, inVolumes, missingFromProcessor } from '../../server/postgres/first-keys.mjs';

const modern = { cpuinfo: 'processor\t: 0\nflags\t\t: fpu sse4_2 avx avx2 bmi1 bmi2 f16c fma abm movbe\n' };
const folder = t => { const path = mkdtempSync(join(tmpdir(), 'canevif-premieres-cles-')); t.after(() => rmSync(path, { recursive: true, force: true })); return path; };
const volumes = t => { const root = folder(t); for (const name of ['base', 'sauvegardes', 'schema', 'service']) mkdirSync(join(root, name)); return root; };
const files = root => Object.fromEntries(readdirSync(root, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile())
  .map(entry => [join(entry.parentPath, entry.name).slice(root.length + 1), readFileSync(join(entry.parentPath, entry.name), 'utf8')]));
const listen = async (t, options, answer) => { const server = createServer(options, answer); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); t.after(() => server.close()); return server.address().port; };

test('le certificat de la base ne vaut que pour elle, et que par son autorité', async t => {
  const { ca, cert, key } = await databaseCertificate('postgres');
  const certificate = new X509Certificate(cert);
  assert.ok(certificate.verify(new X509Certificate(ca).publicKey) && !certificate.ca);
  assert.ok(certificate.validToDate - Date.now() > 3600 * 86_400_000);
  const port = await listen(t, { cert, key }, (_, answer) => answer.end('ok'));
  const reach = options => new Promise((resolve, reject) => request({ port, host: '127.0.0.1', agent: false, ...options }, answer => { answer.resume(); resolve(answer.statusCode); }).once('error', reject).end());
  assert.equal(await reach({ ca, servername: 'postgres' }), 200);
  await assert.rejects(reach({ ca, servername: 'autre' }), { code: 'ERR_TLS_CERT_ALTNAME_INVALID' });
  await assert.rejects(reach({ ca: (await databaseCertificate('postgres')).ca, servername: 'postgres' }), { code: /SIGNATURE|SELF_SIGNED|UNABLE_TO/u });
});

test('compose : chacun ne reçoit que les siens, une seule fois', async t => {
  const root = volumes(t);
  await inVolumes(root, modern);
  const made = files(root);
  assert.deepEqual(Object.keys(made).sort(), ['base/accounts/owner-password', 'base/accounts/service-password', 'base/tls/tls.crt', 'base/tls/tls.key',
    'schema/ca.crt', 'schema/owner-password', 'service/ca.crt', 'service/service-password']);
  assert.equal(made['schema/owner-password'], made['base/accounts/owner-password']);
  assert.equal(made['service/service-password'], made['base/accounts/service-password']);
  assert.notEqual(made['schema/owner-password'], made['service/service-password']);
  assert.match(made['schema/owner-password'], /^[0-9a-f]{64}$/u);
  if (process.platform !== 'win32') {
    for (const name of Object.keys(made)) assert.equal(statSync(join(root, name)).mode & 0o777, 0o440, name);
    assert.equal(statSync(join(root, 'sauvegardes')).mode & 0o7777, 0o2770);
    assert.equal(statSync(join(root, 'base/tls')).mode & 0o777, 0o750);
  }
  await inVolumes(root, modern);
  assert.deepEqual(files(root), made, 'une mise à jour garde les clés de l’installation');
});

test('compose : une première installation coupée au milieu se reprend', async t => {
  const root = volumes(t);
  await inVolumes(root, modern);
  const first = files(root);
  // Tout est écrit sauf la fin, et rien ne peut se rouvrir en écriture : seul un remplacement passe, même sans privilège.
  for (const name of ['schema/ca.crt', 'service/ca.crt']) rmSync(join(root, name));
  const inodes = Object.fromEntries(Object.keys(files(root)).map(name => [name, statSync(join(root, name)).ino]));
  await inVolumes(root, modern);
  const second = files(root);
  assert.deepEqual(Object.keys(second).sort(), Object.keys(first).sort());
  assert.equal(second['schema/owner-password'], second['base/accounts/owner-password']);
  assert.ok(new X509Certificate(second['base/tls/tls.crt']).verify(new X509Certificate(second['service/ca.crt']).publicKey));
  if (process.platform !== 'win32') for (const [name, inode] of Object.entries(inodes)) assert.notEqual(statSync(join(root, name)).ino, inode, name);
});

test('compose : un certificat fait un jour où l’horloge avançait, ou arrivé à son terme, se refait seul ; les mots de passe restent', async t => {
  const day = 86_400_000;
  for (const [made, later] of [[Date.now() + 30 * day, Date.now()], [Date.now(), Date.now() + 3651 * day]]) {
    const root = volumes(t);
    await inVolumes(root, { ...modern, now: made });
    const before = files(root);
    await inVolumes(root, { ...modern, now: later });
    const after = files(root), changed = Object.keys(before).filter(name => before[name] !== after[name]).sort();
    assert.deepEqual(changed, ['base/tls/tls.crt', 'base/tls/tls.key', 'schema/ca.crt', 'service/ca.crt']);
    assert.equal(after['schema/ca.crt'], after['service/ca.crt']);
    const certificate = new X509Certificate(after['base/tls/tls.crt']);
    assert.ok(certificate.verify(new X509Certificate(after['service/ca.crt']).publicKey) && certificate.validFromDate <= later && certificate.validToDate > later);
    await inVolumes(root, { ...modern, now: later });
    assert.deepEqual(files(root), after, 'une seule fois');
  }
});

test('compose : un volume de clés effacé est nommé', async t => {
  for (const [lost, name] of [['base', /postgres-cles/u], ['schema', /schema-cles/u], ['service', /canevif-cles/u]]) {
    const root = volumes(t);
    await inVolumes(root, modern);
    for (const file of Object.keys(files(root)).filter(file => file.startsWith(`${lost}/`))) rmSync(join(root, file));
    const before = files(root);
    await assert.rejects(inVolumes(root, modern), name);
    assert.deepEqual(files(root), before);
  }
});

test('compose : refuse sans rien écrire un passage défait, une base aux clés d’un autre nom ou un processeur trop ancien', async t => {
  for (const mark of ['.retour', '.copie-en-cours']) {
    const root = volumes(t);
    writeFileSync(join(root, 'service', mark), '');
    await assert.rejects(inVolumes(root, modern), /move that was undone/u);
    assert.deepEqual(Object.keys(files(root)), [`service/${mark}`]);
  }
  const former = volumes(t);
  writeFileSync(join(former, 'schema/ca.crt'), 'autorité');
  await assert.rejects(inVolumes(former, modern), /former name/u);
  assert.deepEqual(Object.keys(files(former)), ['schema/ca.crt']);
  const old = volumes(t);
  await assert.rejects(inVolumes(old, { cpuinfo: 'flags\t\t: fpu sse4_2 avx avx512f\n' }), /avx2.*previous version/u);
  assert.deepEqual(files(old), {});
  assert.deepEqual(missingFromProcessor(modern.cpuinfo), []);
  assert.equal(missingFromProcessor('').length, 7);
});

test('Kubernetes : crée chaque Secret, garde ceux qui existent, insiste sur une panne, s’arrête sur un refus, et ne dit aucune valeur', async t => {
  const { ca, cert, key } = await databaseCertificate('localhost');
  const account = folder(t), token = 'jeton-du-compte';
  writeFileSync(join(account, 'ca.crt'), ca);
  writeFileSync(join(account, 'token'), `${token}\n`);
  const kept = new Map();
  let trouble = [];
  const port = await listen(t, { cert, key }, async (asked, answer) => {
    let body = '';
    for await (const part of asked) body += part;
    const secret = JSON.parse(body);
    assert.deepEqual([asked.method, asked.url, asked.headers.authorization], ['POST', '/api/v1/namespaces/essai/secrets', `Bearer ${token}`]);
    const status = trouble.shift() ?? (kept.has(secret.metadata.name) ? 409 : 201);
    if (status === 201) kept.set(secret.metadata.name, secret);
    answer.writeHead(status).end('{}');
  });
  const said = [];
  const play = env => inCluster({ CANEVIF_PROJET: 'essai', ...env }, { account, api: `https://localhost:${port}`, say: text => said.push(text), patience: 1 });
  trouble = [503, 429];
  await play({ CANEVIF_HTTPS_NOM: 'canevif.example.test' });
  assert.deepEqual([...kept.keys()], ['canevif-base', 'canevif-postgres-tls', 'canevif-https', 'canevif-cles']);
  const values = name => Object.fromEntries(Object.entries(kept.get(name).data).map(([entry, value]) => [entry, Buffer.from(value, 'base64').toString()]));
  assert.equal(new Set(Object.values(values('canevif-base'))).size, 3);
  assert.match(values('canevif-cles').current, /^[0-9a-f]{64}$/u);
  assert.equal(new X509Certificate(values('canevif-postgres-tls')['tls.crt']).checkHost('canevif-postgres.essai.svc'), 'canevif-postgres.essai.svc');
  assert.ok(new X509Certificate(values('canevif-https')['tls.crt']).checkHost('canevif.example.test'));
  const before = new Map(kept);
  await play({ CANEVIF_HTTPS_NOM: 'canevif.example.test' });
  assert.deepEqual(kept, before);
  for (const { data } of kept.values()) for (const value of Object.values(data)) assert.ok(!said.join().includes(Buffer.from(value, 'base64').toString()) && !said.join().includes(value));
  kept.clear();
  await play({ CANEVIF_CERTIFICAT: 'cluster' });
  assert.deepEqual([...kept.keys()], ['canevif-base', 'canevif-cles'], 'sur OpenShift, le certificat vient du cluster');
  trouble = [403];
  await assert.rejects(play({}), /canevif-base refused by the cluster: 403/u);
  await assert.rejects(play({ CANEVIF_PROJET: '../autre' }), /CANEVIF_PROJET/u);
});
