import assert from 'node:assert/strict';
import { request } from 'node:http';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { boardObjectInput } from '../../server/validation.mjs';
import { strictTransportSecurity } from '../../server/strict-transport.mjs';
import { startServer, temporaryDatabase } from './support.mjs';

test('strict transport follows a public https address with a trusted certificate, and nothing else', () => {
  const site = { CANEVIF_PUBLIC_ORIGIN: 'https://tableaux.example.com' };
  assert.equal(strictTransportSecurity(site), 'max-age=2592000');
  assert.equal(strictTransportSecurity({ ...site, CANEVIF_HTTPS: '1', CANEVIF_HTTPS_CERT_FILE: '/cert.pem' }), 'max-age=2592000');
  assert.equal(strictTransportSecurity({ ...site, CANEVIF_HSTS_SECONDS: '60' }), 'max-age=60');
  for (const env of [{}, { ...site, CANEVIF_HTTPS: '1' }, { CANEVIF_PUBLIC_ORIGIN: 'http://tableaux.example.com' },
    { CANEVIF_PUBLIC_ORIGIN: 'https://localhost:8443' }, { CANEVIF_PUBLIC_ORIGIN: 'https://192.0.2.4' }, { CANEVIF_PUBLIC_ORIGIN: 'https://[::1]' }]) assert.equal(strictTransportSecurity(env), null);
  assert.equal(strictTransportSecurity({ ...site, CANEVIF_HSTS_SECONDS: '0' }), 'max-age=0', 'éteindre, c’est aussi faire oublier');
  for (const name of ['localhost', 'canevif.localhost', 'poste', 'poste.', 'poste.local', 'serveur.lan', 'nas.home.arpa', 'app.internal', '127.0.0.1', '192.168.1.20', '[fd00::1]']) {
    const rule = seconds => strictTransportSecurity({ CANEVIF_PUBLIC_ORIGIN: `https://${name}:8443`, CANEVIF_HSTS_SECONDS: seconds });
    assert.deepEqual([rule(), rule('60'), rule('0')], [null, null, 'max-age=0'], name);
  }
  for (const value of ['-1', '1.5', 'un an', '99999999']) assert.throws(() => strictTransportSecurity({ ...site, CANEVIF_HSTS_SECONDS: value }), /CANEVIF_HSTS_SECONDS/u);
});

async function site(t, env = {}, options = {}) {
  const folder = await mkdtemp(join(tmpdir(), 'canevif-page-'));
  await writeFile(join(folder, 'index.html'), '<!doctype html><title>Canevif</title>');
  const database = await temporaryDatabase();
  const saved = Object.keys(env).map(name => [name, process.env[name]]);
  Object.assign(process.env, env);
  let app;
  try { app = await startServer(database.path, { staticDir: folder, ...options }); }
  finally { for (const [name, value] of saved) { if (value === undefined) delete process.env[name]; else process.env[name] = value; } }
  t.after(async () => { try { await app.close(); } finally { await database.close(); await rm(folder, { recursive: true }); } });
  const get = (path, headers = {}) => new Promise((resolve, reject) => request(app.url + path, { headers }, response => {
    response.resume();
    response.on('end', () => resolve({ status: response.statusCode, policy: response.headers['content-security-policy'], strict: response.headers['strict-transport-security'] }));
  }).on('error', reject).end());
  return { get, host: new URL(app.url).host };
}

test('a page may only open live links to its own address', async t => {
  const { get, host } = await site(t);
  const page = await get('/');
  assert.match(page.policy, new RegExp(`connect-src 'self' ws://${host} wss://${host};`, 'u'));
  assert.equal(page.strict, undefined);
});

test('an endless address is simply not found', async t => {
  const { get } = await site(t);
  assert.equal((await get(`/${'a'.repeat(9_000)}.js`)).status, 404);
  assert.ok((await get(`/${'a'.repeat(9_000)}`)).status < 500);
});

test('every answer behind a public https address carries the rule', async t => {
  const { get } = await site(t, { CANEVIF_PUBLIC_ORIGIN: 'https://tableaux.example.com' }, { secureCookies: true });
  for (const path of ['/', '/api/auth/me']) assert.equal((await get(path, { Host: 'tableaux.example.com' })).strict, 'max-age=2592000', path);
});

test('a colour is a name, a code or a colour function, never an address', () => {
  const note = color => boardObjectInput({ id: 'n', type: 'sticky', text: '', x: 0, y: 0, w: 100, h: 100, color });
  for (const color of ['#fff', '#d03a54', 'red', 'rgb(1, 2, 3)', 'rgba(1 2 3 / 40%)', 'color(display-p3 1 0 0)']) assert.equal(note(color).color, color);
  for (const color of ['url(//ailleurs.example/c)', 'image-set(a)', 'rgb(url(a))', 'rgb(1,2,3) url(a)', 'var(--x)']) assert.throws(() => note(color), /Couleur invalide/u, color);
});
