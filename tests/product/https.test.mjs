import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import { once } from 'node:events';
import { chmod, mkdtemp, readFile, readdir, rename, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { Agent, request } from 'node:https';
import { connect as connectPlain } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { connect } from 'node:tls';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import WebSocket from 'ws';
import { httpsConfig, prepareHttps } from '../../server/https.mjs';

const day = 86_400_000;
const posix = process.platform !== 'win32';
const root = fileURLToPath(new URL('../../', import.meta.url));

async function folder(t) {
  const path = await mkdtemp(join(tmpdir(), 'canevif-https-'));
  t.after(() => rm(path, { recursive: true, force: true }));
  return path;
}
const silent = t => { t.mock.method(console, 'log', () => {}); return t.mock.method(console, 'error', () => {}); };
const settings = extra => ({ MONAPP_HTTPS: '1', MONAPP_SECURE_COOKIES: '1', MONAPP_PUBLIC_ORIGIN: 'https://localhost:8443', ...extra });
const certificateOf = async path => new X509Certificate((await readFile(path, 'utf8')).match(/-----BEGIN CERTIFICATE-----[^-]+-----END CERTIFICATE-----/u)[0]);
/** Le certificat réellement présenté à une nouvelle connexion. */
async function presented(port, options = {}) {
  const socket = connect({ host: '127.0.0.1', port, rejectUnauthorized: false, ...options });
  try {
    await once(socket, 'secureConnect');
    return { certificate: socket.getPeerX509Certificate(), protocol: socket.getProtocol(), alpn: socket.alpnProtocol };
  } finally { socket.destroy(); }
}
async function serve(t, prepared) {
  const server = prepared.createServer((incoming, response) => response.end('ok'));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return server;
}

test('le HTTPS reste éteint sans réglage et refuse un réglage incomplet', () => {
  const path = '/donnees/monapp.sqlite';
  for (const value of [undefined, '', '0']) assert.equal(httpsConfig(settings({ MONAPP_HTTPS: value }), path), null);
  assert.deepEqual(httpsConfig(settings(), path), { name: 'localhost', ownFile: `${path}.https.pem` });
  assert.equal(httpsConfig(settings({ MONAPP_PUBLIC_ORIGIN: 'https://[::1]:8443' }), path).name, '::1');
  for (const extra of [{ MONAPP_HTTPS: 'oui' }, { MONAPP_PUBLIC_ORIGIN: '' }, { MONAPP_SECURE_COOKIES: '0' }, { MONAPP_ROLLING: '1' }, { MONAPP_HTTPS_CERT_FILE: '/c' }, { MONAPP_HTTPS_KEY_FILE: '/k' }]) {
    assert.throws(() => httpsConfig(settings(extra), path), /^Error: MONAPP_HTTPS : /u);
  }
});

test('le certificat est fait pour l’adresse, gardé privé et repris au redémarrage', async t => {
  silent(t);
  const ownFile = join(await folder(t), 'dossier', 'base.https.pem');
  await prepareHttps({ name: 'pc-essai', ownFile });
  const text = await readFile(ownFile, 'utf8');
  const made = await certificateOf(ownFile);
  if (posix) assert.equal((await stat(ownFile)).mode & 0o777, 0o600);
  assert.equal(made.checkHost('pc-essai'), 'pc-essai');
  assert.equal(made.checkHost('localhost'), undefined);
  assert.equal(made.ca, false);
  assert.deepEqual(made.keyUsage, ['1.3.6.1.5.5.7.3.1']);
  assert.ok(made.verify(made.publicKey));
  assert.ok(made.validToDate - made.validFromDate <= 398 * day);
  assert.deepEqual(await readdir(dirname(ownFile)), ['base.https.pem']);
  assert.ok(!console.log.mock.calls.some(({ arguments: [line] }) => line.includes('PRIVATE')));
  await prepareHttps({ name: 'pc-essai', ownFile });
  assert.equal(await readFile(ownFile, 'utf8'), text);
  // Une autre adresse demande un autre certificat, une adresse IP aussi.
  await prepareHttps({ name: '192.0.2.7', ownFile });
  assert.equal((await certificateOf(ownFile)).checkIP('192.0.2.7'), '192.0.2.7');
});

test('un fichier abîmé, ouvert à d’autres comptes ou trop proche de sa fin est remplacé', async t => {
  silent(t);
  const ownFile = join(await folder(t), 'base.https.pem');
  const config = { name: 'localhost', ownFile };
  await prepareHttps(config);
  const good = await readFile(ownFile, 'utf8');
  await writeFile(ownFile, good.slice(0, 300));
  await prepareHttps(config);
  const repaired = await readFile(ownFile, 'utf8');
  assert.notEqual(repaired, good);
  // La clé de l’un avec le certificat de l’autre.
  await writeFile(ownFile, good.split('-----BEGIN CERTIFICATE')[0] + '-----BEGIN CERTIFICATE' + repaired.split('-----BEGIN CERTIFICATE')[1]);
  await prepareHttps(config);
  let previous = await readFile(ownFile, 'utf8');
  assert.ok(![good, repaired].includes(previous));
  if (posix) {
    await chmod(ownFile, 0o640);
    await prepareHttps(config);
    assert.notEqual(await readFile(ownFile, 'utf8'), previous);
    assert.equal((await stat(ownFile)).mode & 0o777, 0o600);
    previous = await readFile(ownFile, 'utf8');
  }
  await prepareHttps(config, { now: () => Date.now() + 360 * day });
  assert.equal(await readFile(ownFile, 'utf8'), previous);
  await prepareHttps(config, { now: () => Date.now() + 367 * day });
  assert.notEqual(await readFile(ownFile, 'utf8'), previous);
  if (posix) {
    const link = join(await folder(t), 'lien.pem');
    await symlink(ownFile, link);
    await assert.rejects(prepareHttps({ name: 'localhost', ownFile: link }), /illisible \(ELOOP\)/u);
  }
});

test('le renouvellement change le certificat présenté sans couper les connexions ouvertes', async t => {
  silent(t);
  const ownFile = join(await folder(t), 'base.https.pem');
  let now = Date.now();
  const prepared = await prepareHttps({ name: 'localhost', ownFile }, { now: () => now });
  const server = await serve(t, prepared);
  const { port } = server.address();
  const before = await presented(port);
  assert.equal(before.certificate.fingerprint256, (await certificateOf(ownFile)).fingerprint256);
  const agent = new Agent({ keepAlive: true, maxSockets: 1, rejectUnauthorized: false });
  t.after(() => agent.destroy());
  const ask = () => new Promise((resolve, reject) => request({ host: '127.0.0.1', port, agent }, response => { response.resume().on('end', () => resolve(response.req.reusedSocket)); }).on('error', reject).end());
  await ask();
  await prepared.check(server);
  assert.equal((await presented(port)).certificate.fingerprint256, before.certificate.fingerprint256);
  now += 367 * day;
  await prepared.check(server);
  assert.notEqual((await presented(port)).certificate.fingerprint256, before.certificate.fingerprint256);
  assert.equal(await ask(), true);
});

test('un certificat fourni est repris, relu quand il change, et refusé s’il ne convient pas', async t => {
  const errors = silent(t);
  const where = await folder(t);
  const [certFile, keyFile] = ['cert.pem', 'cle.pem'].map(name => join(where, name));
  async function give(name) {
    const ownFile = join(where, 'modele.pem');
    await prepareHttps({ name, ownFile });
    const [key, cert] = (await readFile(ownFile, 'utf8')).split(/(?=-----BEGIN CERTIFICATE)/u);
    await writeFile(certFile, cert);
    await writeFile(keyFile, key);
    return { cert, key };
  }
  const first = await give('canevif.example.test');
  const config = { name: 'canevif.example.test', certFile, keyFile };
  const prepared = await prepareHttps(config);
  const server = await serve(t, prepared);
  const { port } = server.address();
  const before = await presented(port);
  assert.equal(before.certificate.fingerprint256, new X509Certificate(first.cert).fingerprint256);
  // Entre l’écriture des deux fichiers, ils ne vont pas ensemble : l’ancien certificat continue.
  await give('localhost');
  const other = await readFile(certFile, 'utf8');
  await assert.rejects(prepared.check(server), /n’est pas fait pour canevif\.example\.test/u);
  await writeFile(keyFile, first.key);
  await assert.rejects(prepared.check(server), error => /ne va pas avec sa clé/u.test(error.message) && !error.message.includes(other.slice(30, 60)));
  assert.equal((await presented(port)).certificate.fingerprint256, before.certificate.fingerprint256);
  const next = await give('canevif.example.test');
  await prepared.check(server);
  assert.equal((await presented(port)).certificate.fingerprint256, new X509Certificate(next.cert).fingerprint256);
  // La fin proche se dit aussi en marche, sans que les fichiers aient changé.
  let now = Date.now();
  const running = await prepareHttps(config, { now: () => now });
  const warned = () => errors.mock.calls.filter(({ arguments: [line] }) => line.includes('se termine le')).length;
  assert.equal(warned(), 0);
  now += 380 * day;
  await running.check(server);
  assert.equal(warned(), 1);
  // Un remplacement raté ne fait pas taire cet avis.
  const rightKey = await readFile(keyFile, 'utf8');
  await writeFile(keyFile, first.key);
  await assert.rejects(running.check(server), /ne va pas avec sa clé/u);
  assert.equal(warned(), 2);
  await writeFile(keyFile, rightKey);
  // Un fichier illisible un instant, puis revenu tel quel, est relu.
  const last = await give('canevif.example.test');
  await rename(certFile, `${certFile}.parti`);
  await assert.rejects(prepared.check(server), /ENOENT/u);
  await rename(`${certFile}.parti`, certFile);
  await prepared.check(server);
  assert.equal((await presented(port)).certificate.fingerprint256, new X509Certificate(last.cert).fingerprint256);
  if (posix && process.getuid() !== 0) {
    // Les fichiers se voient mais ne se lisent pas : leur date ne change pas quand ils redeviennent lisibles.
    const renewed = await give('canevif.example.test');
    await chmod(keyFile, 0);
    await assert.rejects(prepared.check(server), /EACCES/u);
    await chmod(keyFile, 0o600);
    await prepared.check(server);
    assert.equal((await presented(port)).certificate.fingerprint256, new X509Certificate(renewed.cert).fingerprint256);
  }
  await rm(keyFile);
  await assert.rejects(prepareHttps(config), /ne peut pas servir \(ENOENT\)/u);
});

test('le serveur complet : pages, WebSocket, contrôle de santé, protocoles et connexions muettes', { timeout: 60_000 }, async t => {
  const where = await folder(t);
  const probe = await serve(t, await prepareHttps({ name: 'localhost', ownFile: join(where, 'port.pem') }));
  const { port } = probe.address();
  await new Promise(resolve => { probe.close(resolve); probe.closeAllConnections(); });
  const env = { ...process.env, MONAPP_ROLLING: '0', ...settings({ MONAPP_PUBLIC_ORIGIN: `https://localhost:${port}` }), PORT: String(port), HOST: '127.0.0.1', MONAPP_DB: join(where, 'essai.sqlite') };
  const child = spawn(process.execPath, ['server/index.mjs'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let written = '';
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', text => { written += text; });
  t.after(() => child.kill('SIGKILL'));
  while (!written.includes(`https://127.0.0.1:${port}`)) { assert.equal(child.exitCode, null, written); await new Promise(resolve => setTimeout(resolve, 50)); }
  assert.ok(!written.includes('PRIVATE'));
  // La clé est à côté de la base, et le certificat vaut pour cette adresse : aucune vérification n’est coupée ici.
  const ca = (await certificateOf(join(where, 'essai.sqlite.https.pem'))).toString();
  const ask = (path, headers = {}) => new Promise((resolve, reject) => request({ host: 'localhost', port, path, ca, headers }, response => { response.resume().on('end', () => resolve(response)); }).on('error', reject).end());
  assert.equal((await ask('/api/ready')).statusCode, 200);
  const socket = new WebSocket(`wss://localhost:${port}/api/live`, { ca, origin: `https://localhost:${port}` });
  const [answer] = await Promise.race([once(socket, 'unexpected-response').then(([, response]) => [response.statusCode]), once(socket, 'close'), once(socket, 'error').then(([error]) => [error.message])]);
  assert.ok(![502, 'socket hang up'].includes(answer), String(answer)); // Refusé faute de session, mais par Canevif.
  const healthcheck = env => promisify(execFile)(process.execPath, ['scripts/container-healthcheck.mjs'], { cwd: root, env, timeout: 6_000 });
  await healthcheck(env);
  await assert.rejects(healthcheck({ ...env, MONAPP_HTTPS: '0' }), { code: 1 });
  assert.equal((await presented(port, { maxVersion: 'TLSv1.2' })).protocol, 'TLSv1.2');
  assert.equal((await presented(port, { ALPNProtocols: ['h2', 'http/1.1'] })).alpn, 'http/1.1');
  await assert.rejects(presented(port, { minVersion: 'TLSv1', maxVersion: 'TLSv1.1', ciphers: 'DEFAULT@SECLEVEL=0' }));
  // Muette, une connexion est fermée au bout de dix secondes, et l’arrêt ne l’attend pas.
  const mute = connectPlain({ host: '127.0.0.1', port });
  mute.on('error', () => {});
  const started = Date.now();
  await once(mute, 'close');
  assert.ok(Date.now() - started > 8_000 && Date.now() - started < 14_000, `${Date.now() - started} ms`);
  const late = connectPlain({ host: '127.0.0.1', port });
  late.on('error', () => {});
  await once(late, 'connect');
  const stopping = Date.now();
  child.kill('SIGTERM');
  const [code] = await once(child, 'exit');
  assert.equal(code, 0, written);
  assert.ok(Date.now() - stopping < 5_000, `${Date.now() - stopping} ms`);
});
