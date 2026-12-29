import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { request as ask } from 'node:http';
import { callsLost } from '../../server/board-call-group-runtime.mjs';
import { transcriptionConfig } from '../../server/attachment-transcription.mjs';
import { boardReadPageQuery } from '../../server/board-read-grants.mjs';
import { oidcOptions } from '../../server/oidc.mjs';
import { postgresLocation } from '../../server/postgres/location.mjs';
import { createScimHandler, scimOptions } from '../../server/scim-http.mjs';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

test('un réglage faux au démarrage se dit en français et se nomme, sans trace de programme', t => {
  const folder = mkdtempSync(join(tmpdir(), 'canevif-mots-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  writeFileSync(join(folder, 'faux.json'), '{');
  writeFileSync(join(folder, 'vide.json'), '{}');
  const scim = { CANEVIF_SCIM_DIRECTORY_ID: 'a' };
  for (const [name, start] of [
    ['CANEVIF_TRANSCRIPTION_CONFIG', () => transcriptionConfig({ CANEVIF_TRANSCRIPTION_CONFIG: '/absent' })],
    ['CANEVIF_TRANSCRIPTION_CONFIG', () => transcriptionConfig({ CANEVIF_TRANSCRIPTION_CONFIG: 'relatif.json' })],
    ['CANEVIF_TRANSCRIPTION_CONFIG', () => transcriptionConfig({ CANEVIF_TRANSCRIPTION_CONFIG: join(folder, 'faux.json') })],
    ['CANEVIF_TRANSCRIPTION_CONFIG', () => transcriptionConfig({ CANEVIF_TRANSCRIPTION_CONFIG: join(folder, 'vide.json') })],
    ['CANEVIF_DB', () => postgresLocation('postgres://compte%zz@hote:5432/base')],
    ['CANEVIF_OIDC_AUTO_LOGIN', () => oidcOptions({ CANEVIF_OIDC_AUTO_LOGIN: 'oui' }, true)],
    ['CANEVIF_OIDC_ISSUER', () => oidcOptions({ CANEVIF_OIDC_ISSUER: 'x' }, true)],
    ['CANEVIF_SCIM_DIRECTORY_ID', () => scimOptions(scim, true, null)],
  ]) assert.throws(start, error => error.constructor === Error && error.message.includes(name) && !/\b(?:must|requires?|invalid|no such file)\b/iu.test(error.message), name);
});

test('un paramètre de lecture inconnu est nommé', () => {
  assert.throws(() => boardReadPageQuery(new URLSearchParams('limit=500')), /Seul le paramètre « cursor »/u);
  assert.throws(() => boardReadPageQuery(new URLSearchParams([['<b>', '1']])), error => !error.message.includes('<b>'));
  assert.throws(() => boardReadPageQuery(new URLSearchParams('cursor=x')), /Curseur/u);
});

test('un jeton d’annuaire expiré se dit au démarrage, puis au premier refus, sans remplir le journal', async t => {
  const lines = [];
  t.mock.method(console, 'error', line => lines.push(line));
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-01-01T00:00:00Z') });
  const options = expiresAt => ({ id: '1', organizationId: '2', origin: 'https://canevif.example.test', tokenHash: Buffer.alloc(32), expiresAt, oidcIssuer: null, enrollMembers: true });
  const parts = { directory: {}, groups: undefined, allowsOrigin: () => true };
  const answer = async handler => { let seen; await handler({ method: 'GET', headersDistinct: {}, headers: {} }, { writeHead(status) { seen = status; }, end() {} }, new URL('https://canevif.example.test/scim/v2/Users')); return seen; };
  createScimHandler(options(Date.parse('2026-12-31T00:00:00Z')), parts);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /expiré le 2026-12-31[^]*CANEVIF_SCIM_TOKEN_EXPIRES_AT/u);
  const running = createScimHandler(options(Date.parse('2027-01-02T00:00:00Z')), parts);
  assert.equal(await answer(running), 401);
  assert.equal(lines.length, 1, 'encore valable : rien à dire');
  t.mock.timers.setTime(Date.parse('2027-01-02T00:00:01Z'));
  for (let turn = 0; turn < 3; turn += 1) assert.equal(await answer(running), 401);
  assert.equal(lines.length, 2);
  t.mock.timers.setTime(Date.parse('2027-01-03T00:00:02Z'));
  await answer(running);
  assert.equal(lines.length, 3);
});

test('appels de groupe perdus : le journal nomme le pod à remplacer, et rien d’autre que lui', () => {
  assert.match(callsLost({ HOSTNAME: 'canevif-94f96b9d9-22m42' }), /kubectl delete pod canevif-94f96b9d9-22m42$/u);
  assert.match(callsLost({ HOSTNAME: 'x; rm -rf /' }), /<nom du pod>$/u);
});

test('jetons de lecture sans HTTPS : la personne qui possède le tableau lit ce qui manque ; les autres, rien', { timeout: 30_000 }, async t => {
  const database = await temporaryDatabase(), app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, other] = await Promise.all(['Nour', 'Camille'].map(name => account(app.url, name)));
  const { data: { board } } = await request(app.url, '/api/boards', { cookie: owner.cookie, method: 'POST', body: { name: 'Essai' }, headers: { 'X-Canevif-Account': owner.id, Origin: app.url } });
  // Un conteneur reçoit la demande du pont de Docker : ce n’est plus la boucle locale. Le nom demandé suffit à l’imiter.
  const read = (user, host, path = `/api/boards/${board.id}/read-grants`, method = 'GET') => new Promise((resolve, reject) => {
    const sent = ask(app.url + path, { method, headers: { Host: host, Cookie: user.cookie, 'X-Canevif-Account': user.id } }, answer => { let text = ''; answer.on('data', part => { text += part; }).on('end', () => resolve([answer.statusCode, JSON.parse(text).code])); });
    sent.on('error', reject).end();
  });
  assert.deepEqual(await read(owner, 'pc-essai:4173'), [409, 'read_grants_need_https']);
  assert.deepEqual(await read(other, 'pc-essai:4173'), [404, 'not_found']);
  assert.equal((await read(owner, new URL(app.url).host))[0], 200);
  assert.equal((await read(owner, 'pc-essai:4173', `/api/v1/boards/${board.id}`))[0], 404, 'l’API elle-même reste fermée');
});
