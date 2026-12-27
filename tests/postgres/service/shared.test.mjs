/** Secrets et limites communs : plusieurs processus sur la même base ne donnent aucun essai de plus, et une connexion commencée sur l’un finit sur l’autre. */
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { createStore } from '../../../server/store.mjs';
import { createOidcTestProvider } from '../../support/oidc-provider.mjs';
import { query, relay, serviceBase } from './support.mjs';

const origin = 'https://127.0.0.1:4897';
const issuer = 'https://127.0.0.1:4898/realm';
const clientId = 'web';
const ordinary = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('CANEVIF_') && key !== 'NODE_OPTIONS'));

let slots = 0;
async function pod(t, base, keys, credential, provider, epoch, socket) {
  const child = fork(new URL('./shared-pod.mjs', import.meta.url), { execArgv: ['--disable-warning=ExperimentalWarning'], stdio: ['ignore', 'pipe', 'pipe', 'ipc'], env: { ...ordinary, NODE_ENV: 'test', POD_EPOCH: epoch, POD_SLOT: ++slots,
    CANEVIF_DB: base.address(socket), CANEVIF_KEYS: keys, CANEVIF_PUBLIC_ORIGIN: origin, CANEVIF_OIDC_ISSUER: issuer, CANEVIF_OIDC_CLIENT_ID: clientId, CANEVIF_OIDC_CLIENT_SECRET: credential, CANEVIF_OIDC_AUTO_LOGIN: '1' } });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { output += chunk; });
  const asked = new Map();
  let rank = 0;
  const ready = new Promise((resolve, reject) => {
    child.once('exit', code => { reject(new Error(`pod arrêté (${code}) : ${output}`)); for (const { reject: fail } of asked.values()) fail(new Error(`pod arrêté : ${output}`)); });
    child.on('message', async message => {
      if (message.ready) return resolve();
      if (message.fetch) {
        const answer = await provider.fetch(message.url, { method: message.method, headers: message.headers, body: message.body, redirect: 'error' });
        return child.send({ answered: message.fetch, status: answer.status, data: await answer.json() });
      }
      const { resolve: done, reject: fail } = asked.get(message.rank);
      asked.delete(message.rank);
      if (message.error) fail(Object.assign(new Error(message.error.message), message.error)); else done(message.value);
    });
  });
  t.after(() => { child.kill(); });
  await ready;
  const ask = (action, input) => new Promise((resolve, reject) => { asked.set(++rank, { resolve, reject }); child.send({ rank, action, input }); });
  return { ask, output: () => output };
}
async function keyFolder(base, name, keys) {
  const folder = join(base.files, name);
  await mkdir(folder);
  for (const [key, value] of Object.entries(keys)) await writeFile(join(folder, key), value);
  return folder;
}
const newKey = () => randomBytes(32).toString('hex');

async function fixture(t, count = 2) {
  const base = await serviceBase(t);
  const credential = randomUUID();
  const current = newKey();
  const keys = await keyFolder(base, 'cles', { current });
  const provider = createOidcTestProvider({ issuer, clientId, clientSecret: credential, loginScope: 'openid email profile', redirectUri: `${origin}/api/auth/oidc/callback` });
  const password = randomUUID();
  const email = `${randomUUID()}@example.test`;
  const salt = randomBytes(16).toString('hex');
  const store = createStore(base.address(), {}, {}, undefined, { visitorLinksEnabled: true });
  const owner = store.createUser('Nour', email, `${salt}:${scryptSync(password, salt, 64).toString('hex')}`);
  const board = store.createBoard(owner.id, 'Atelier');
  t.after(() => store.close());
  const open = (folder = keys, socket) => pod(t, base, folder, credential, provider, store.serviceEpoch(), socket);
  const pods = await Promise.all(Array.from({ length: count }, () => open()));
  /** Tout ce que la base garde des deux tables, valeurs binaires comprises. */
  const kept = async () => JSON.stringify([await query(base.name, "SELECT encode(key, 'hex') AS key, used, granted FROM cv_limits"),
    await query(base.name, "SELECT key, turn, session_hash, encode(sealed, 'hex') AS sealed, encode(sealed, 'escape') AS texte FROM cv_oidc_flows")]);
  return { base, provider, credential, current, email, password, owner, board, store, open, pods, kept };
}
const sum = (tallies, name) => tallies.reduce((total, tally) => total + (tally[name] ?? 0), 0);

test('trois pods ne donnent pas un essai de plus : ni mot de passe, ni limite large', { timeout: 120_000 }, async t => {
  const { pods, email, password, base, kept, current } = await fixture(t, 3);
  const wrong = await Promise.all(pods.map((one, index) => one.ask('login', { count: 20, email, password: randomUUID(), address: `192.0.2.${index + 1}` })));
  assert.deepEqual([sum(wrong, '401'), sum(wrong, '429')], [12, 48]);
  for (const one of pods) assert.deepEqual(await one.ask('login', { email, password, address: '198.51.100.7' }), { 429: 1 }, 'le bon mot de passe attend aussi, sur chaque pod');
  assert.deepEqual(await pods[0].ask('login', { email: `${randomUUID()}@example.test`, password }), { 401: 1 }, 'un autre compte n’attend pas');

  for (const most of [60, 500, 1200]) {
    const passed = await Promise.all(pods.map(one => one.ask('spend', { name: 'essai', id: `salle-${most}`, most, window: 60_000, count: most })));
    assert.equal(sum(passed, 'ok'), most);
    assert.equal(sum(passed, '429'), 2 * most);
  }
  // La fenêtre se rouvre pour tous, à l’heure de la base, sans jamais doubler le plafond.
  assert.deepEqual(await pods[0].ask('spend', { name: 'essai', id: 'autre', most: 60, window: 1_000, count: 61 }), { ok: 60, 429: 1 });
  await new Promise(resolve => { setTimeout(resolve, 1_100); });
  const reopened = await Promise.all(pods.map(one => one.ask('spend', { name: 'essai', id: 'autre', most: 60, window: 1_000, count: 40, parallel: 40 })));
  assert.equal(sum(reopened, 'ok'), 60);

  const text = await kept();
  for (const secret of [email, '192.0.2.1', 'salle-', current, password]) assert.equal(text.includes(secret), false, 'la base ne garde que des empreintes');
  for (const one of pods) assert.equal(one.output(), '');
});

test('une connexion commencée sur un pod finit sur l’autre, une seule fois', { timeout: 120_000 }, async t => {
  const { base, provider, pods: [first, second], kept, credential } = await fixture(t);
  const claims = { name: 'Camille Essai', email: 'camille@example.test', email_verified: true };
  const flow = '__Host-canevif-oidc';
  const start = await first.ask('start');
  assert.ok(start.cookies[flow]);
  const path = provider.authorize(start.authorizationUrl, 'Camille', { claims });
  const code = new URL(path, origin).searchParams.get('code');
  let text = await kept();
  for (const secret of [start.cookies[flow], new URL(start.authorizationUrl).searchParams.get('state'), new URL(start.authorizationUrl).searchParams.get('nonce'), credential]) assert.equal(text.includes(secret), false);

  // Sans le témoin du navigateur, ou avec un autre, personne ne la finit.
  assert.equal((await second.ask('callback', { path })).location, (await second.ask('callback', { path, cookies: { [flow]: randomBytes(32).toString('base64url') } })).location);
  const exchanges = () => provider.calls.filter(call => call.endsWith('/token')).length;
  assert.equal(exchanges(), 0);

  // Quatre retours identiques, deux par pod, au même instant : un seul échange avec le fournisseur, un seul réussi.
  const race = await Promise.all([first, second, second, first].map(one => one.ask('callback', { path, cookies: start.cookies })));
  assert.equal(race.filter(({ location }) => location === '/?oidc=complete').length, 1);
  assert.equal(exchanges(), 1);
  assert.notEqual((await second.ask('callback', { path, cookies: start.cookies })).location, '/?oidc=complete', 'un rejeu échoue');
  text = await kept();
  for (const secret of [code, claims.email, claims.name]) assert.equal(text.includes(secret), false, 'l’identité reçue reste chiffrée');

  const finishes = await Promise.allSettled([first, second, first, second].map(one => one.ask('complete', { cookies: start.cookies })));
  const done = finishes.filter(({ status }) => status === 'fulfilled');
  assert.equal(done.length, 1);
  assert.equal(done[0].value.user.email, claims.email);
  assert.ok(done[0].value.cookies['__Host-canevif_session']);
  for (const { reason } of finishes.filter(({ status }) => status === 'rejected')) assert.ok([401, 403].includes(reason.status), String(reason.status));
  await assert.rejects(second.ask('complete', { cookies: start.cookies }), { status: 403 });
  const [{ accounts }] = await query(base.name, "SELECT count(*)::int AS accounts FROM users WHERE email = 'camille@example.test'");
  assert.equal(accounts, 1);
  // Il ne reste qu’une ligne vide : le témoin du navigateur, lui, existe toujours et ne sert plus.
  assert.deepEqual(await query(base.name, 'SELECT claimed, session_hash, octet_length(sealed) AS size FROM cv_oidc_flows'), [{ claimed: false, session_hash: null, size: 0 }]);
  assert.notEqual((await first.ask('callback', { path, cookies: start.cookies })).location, '/?oidc=complete');
  assert.equal(exchanges(), 1);

  // Écrit autrement, le même témoin ne sert pas davantage.
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  for (const other of [...alphabet].map(sign => `${start.cookies[flow].slice(0, -1)}${sign}`).concat([...'Aa-'].map(sign => start.cookies[flow] + sign))) {
    assert.notEqual((await first.ask('callback', { path, cookies: { [flow]: other } })).location, '/?oidc=complete');
  }
  assert.equal(exchanges(), 1);

  const abandoned = await first.ask('start');
  await second.ask('cancel', { cookies: abandoned.cookies });
  const late = provider.authorize(abandoned.authorizationUrl, 'Camille', { claims });
  assert.notEqual((await first.ask('callback', { path: late, cookies: abandoned.cookies })).location, '/?oidc=complete');
  assert.equal(exchanges(), 1);
});

test('une connexion commencée expire sur tous les pods ; personne ne remplit la place des autres', { timeout: 120_000 }, async t => {
  const { base, provider, email, password, pods: [first, second] } = await fixture(t);
  const start = await first.ask('start');
  const path = provider.authorize(start.authorizationUrl, 'Tard', { claims: { email: 'tard@example.test', email_verified: true } });
  await second.ask('later', { milliseconds: 300_001 });
  assert.notEqual((await second.ask('callback', { path, cookies: start.cookies })).location, '/?oidc=complete');
  assert.equal(provider.calls.filter(call => call.endsWith('/token')).length, 0);
  assert.deepEqual(await query(base.name, 'SELECT * FROM cv_oidc_flows'), [], 'une connexion commencée n’occupe rien');
  await query(base.name, `INSERT INTO cv_oidc_flows (key, turn, sealed, expires_at) SELECT 'rempli-' || n, 'x', 'x'::bytea, ${Date.now() + 200_000} FROM generate_series(1, 4096) AS n`);
  assert.ok((await first.ask('start')).authorizationUrl);
  const cookies = await first.ask('signIn', { email, password });
  const link = () => first.ask('start', { mode: 'link', password, cookies });
  await assert.rejects(link(), { status: 429 });
  await query(base.name, "UPDATE cv_oidc_flows SET sealed = ''::bytea"); // Déjà servies : elles ne comptent plus.
  assert.ok((await link()).authorizationUrl);
});

test('les liens visiteurs se relisent sur tous les pods, après l’ancien fichier et pendant une rotation', { timeout: 120_000 }, async t => {
  const { base, current, owner, board, store, open } = await fixture(t, 0);
  const former = randomBytes(32);
  const next = newKey();
  const old = store.visitorLinks.create(board.id, owner.id, 3_600_000); // Un pod seul, sans clé commune.
  const [before, during, after, foreign] = await Promise.all([
    keyFolder(base, 'avant', { current, 'visitor-link-key': await readFile(join(base.files, 'visitor-link-key')) }),
    keyFolder(base, 'pendant', { current: next, accepted: current }), keyFolder(base, 'apres', { current: next }),
    keyFolder(base, 'etrangere', { current: newKey(), 'visitor-link-key': former }),
  ]);
  const same = { boardId: board.id, ownerId: owner.id };
  const [first, second] = await Promise.all([open(before), open(before)]);
  assert.equal(await second.ask('recall', { ...same, linkId: old.link.id }), old.token, 'l’ancien fichier, repris dans le Secret');
  store.visitorLinks.revoke(board.id, owner.id, old.link.id);
  const issued = await first.ask('link', same);
  assert.equal(await second.ask('recall', { ...same, linkId: issued.link.id }), issued.token);
  const [rotating, rotated, other] = await Promise.all([open(during), open(after), open(foreign)]);
  assert.equal(await rotating.ask('recall', { ...same, linkId: issued.link.id }), issued.token);
  assert.equal(await rotated.ask('recall', { ...same, linkId: issued.link.id }), null, 'l’adresse ne se redonne plus');
  assert.equal(await rotated.ask('redeem', { token: issued.token }), true, 'le lien, lui, ouvre toujours');
  assert.equal(await other.ask('recall', { ...same, linkId: issued.link.id }), null);
});

test('une base coupée refuse les essais sans en offrir, puis tout reprend', { timeout: 120_000 }, async t => {
  const { email, open } = await fixture(t, 0);
  const link = await relay(t);
  const one = await open(undefined, link.directory);
  const attempt = () => one.ask('login', { email, password: randomUUID() });
  assert.deepEqual(await attempt(), { 401: 1 });
  await link.cut();
  assert.deepEqual(await attempt(), { database_link_lost: 1 });
  await link.restore();
  assert.deepEqual(await one.ask('spend', { name: 'essai', id: 'reprise', most: 12, window: 60_000, count: 13 }), { ok: 12, 429: 1 });
  // Un service coupé de sa base redémarre : le pod neuf n’a pas d’essais neufs.
  const again = await open();
  const after = await Promise.all([1, 2, 3, 4, 5].map(index => again.ask('login', { count: 4, email, password: randomUUID(), address: `198.51.100.${index}` })));
  assert.deepEqual([sum(after, '401'), sum(after, '429')], [11, 9]);
});

test('associer une identité passe d’un pod à l’autre ; annulée ou session fermée ailleurs, plus rien ne se fait', { timeout: 120_000 }, async t => {
  const { base, provider, pods: [first, second], email, password } = await fixture(t);
  const linked = () => query(base.name, 'SELECT subject FROM oidc_identities');
  const begin = async subject => {
    const cookies = await second.ask('signIn', { email, password });
    const start = await first.ask('start', { mode: 'link', password, cookies });
    return { cookies: start.cookies, path: provider.authorize(start.authorizationUrl, subject) };
  };
  const cancelled = await begin('annulee');
  await second.ask('cancel', cancelled);
  assert.notEqual((await first.ask('callback', cancelled)).location, '/?oidc=linked');
  const closed = await begin('fermee');
  await second.ask('logout', closed);
  assert.notEqual((await first.ask('callback', closed)).location, '/?oidc=linked');
  assert.equal(provider.calls.filter(call => call.endsWith('/token')).length, 0);
  // Le ménage manque : la session relue dans la base suffit à refuser.
  const unswept = await begin('oubliee');
  await second.ask('logout', { ...unswept, lazy: true });
  assert.notEqual((await first.ask('callback', unswept)).location, '/?oidc=linked');
  assert.deepEqual(await linked(), []);
  const kept = await begin('gardee');
  assert.equal((await second.ask('callback', kept)).location, '/?oidc=linked');
  assert.deepEqual(await linked(), [{ subject: 'gardee' }]);
});

test('une base muette fait échouer toute la file ensemble, puis tout reprend', { timeout: 120_000 }, async t => {
  const { open } = await fixture(t, 0);
  const link = await relay(t);
  const one = await open(undefined, link.directory);
  const spend = (id, count) => one.ask('spend', { name: 'essai', id, most: 12, window: 60_000, count });
  assert.deepEqual(await spend('salle', 1), { ok: 1 });
  await link.mute();
  const started = performance.now();
  assert.deepEqual(await spend('salle', 50), { database_link_lost: 50 });
  const waited = performance.now() - started;
  assert.ok(waited < 10_000, `${waited} ms`);
  await link.restore();
  const after = await spend('salle', 50);
  assert.ok(after.ok >= 10 && after.ok <= 11, 'l’essai parti sans réponse a pu compter, jamais en offrir un de plus');
});
