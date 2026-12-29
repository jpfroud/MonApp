import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createAuth } from '../../server/auth.mjs';
import { networksOf } from '../../server/networks.mjs';
import { relayedFrom } from '../../server/public-ingress.mjs';
import { createPasswordWork } from '../../server/password-work.mjs';
import { createStore } from '../../server/store.mjs';
import { createVisitorRateLimits } from '../../server/visitor-links.mjs';
import { createVisitorPasswordVerifier } from '../../server/visitor-passwords.mjs';
import { memoryLimits } from '../support/shared-state.mjs';

const refused = { status: 429, code: 'rate_limited' };

/** Un navigateur sur un réseau : garde ses témoins par nom, comme un vrai. */
function browser(address, { encrypted = true } = {}) {
  const jar = new Map();
  const lines = [];
  const request = { address, headers: {}, socket: { encrypted } };
  return { request, lines, jar, response: { appendHeader(_, line) {
    lines.push(line);
    const [name, value] = line.split(';')[0].split(/=(.*)/su);
    if (value) jar.set(name, value); else jar.delete(name);
    request.headers.cookie = [...jar].map(pair => pair.join('=')).join('; ') || undefined;
  } } };
}

function fixture(t, options = {}) {
  const store = createStore(':memory:');
  t.after(() => store.close());
  const auth = createAuth(store, { secureCookies: false, authRateLimit: true, limits: memoryLimits(Date.now), clientAddress: request => request.address, ...options });
  return { store, auth, async person(client = browser('192.0.2.1')) {
    const credentials = { email: `${randomUUID()}@example.test`, password: randomUUID() };
    await auth.register(client.request, client.response, { name: 'Compte de recette', ...credentials });
    return { ...credentials, client };
  } };
}
const enter = (auth, { request, response }, { email, password }) => auth.login(request, response, { email, password });

test('en HTTPS, la session porte un nom réservé à cette adresse et l’ancien nom ne connecte plus', async t => {
  const { auth, person } = fixture(t);
  const { client } = await person();
  assert.match(client.lines[0], /^__Host-canevif_session=[\w-]{43}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=\d+; Secure$/u);
  const token = client.jar.get('__Host-canevif_session');
  assert.ok(auth.readSession(client.request));
  const former = browser('192.0.2.1');
  former.request.headers.cookie = `canevif_session=${token}`;
  assert.equal(auth.readSession(former.request), null);
  // Sans HTTPS, sur ce poste, le nom ne change pas.
  former.request.socket.encrypted = false;
  assert.ok(auth.readSession(former.request));
});

test('pendant une mise à jour à plusieurs pods, les pods d’avant reconnaissent la nouvelle session, sans que l’ancien nom serve ici', async t => {
  const { auth, person } = fixture(t, { formerCookie: true });
  const { client } = await person();
  assert.equal(client.jar.get('canevif_session'), client.jar.get('__Host-canevif_session'));
  client.request.headers.cookie = `canevif_session=${client.jar.get('canevif_session')}`;
  assert.equal(auth.readSession(client.request), null);
  auth.logout(client.request, client.response);
  assert.deepEqual([...client.jar.keys()].filter(name => name.endsWith('canevif_session')), []);
});

test('pendant une mise à jour, une session de la version d’avant n’est reconnue que portée par un autre pod', async t => {
  const { store, auth, person } = fixture(t, { formerCookie: true });
  const { client } = await person();
  const token = client.jar.get('__Host-canevif_session');
  assert.equal(client.jar.get('canevif_session'), token, 'les pods d’avant reconnaissent la nouvelle session');
  const hash = auth.sessionHash(client.request);
  const carry = (cookie, relayed) => ({ address: '192.0.2.1', headers: { cookie }, socket: { encrypted: true }, ...(relayed && { [relayedFrom]: { client: '192.0.2.1', encrypted: true } }) });
  assert.equal(auth.sessionHash(carry(`canevif_session=${token}`)), null, 'arrivée directement, elle se reconnecte');
  assert.equal(auth.sessionHash(carry(`canevif_session=${token}`, true)), hash);
  // Un témoin neuf resté d’une session finie ne cache pas celle que l’autre pod vient de reconnaître.
  assert.equal(auth.sessionHash(carry(`__Host-canevif_session=${'x'.repeat(43)}; canevif_session=${token}`, true)), hash);
  const alone = createAuth(store, { secureCookies: false, authRateLimit: false, clientAddress: () => '192.0.2.1' });
  assert.equal(alone.sessionHash(carry(`canevif_session=${token}`, true)), null, 'sans plusieurs pods, jamais');
});

test('deux cents essais depuis trente adresses n’empêchent pas une vraie personne d’entrer', { timeout: 60_000 }, async t => {
  const { auth, person } = fixture(t);
  const real = await person();
  const others = Array.from({ length: 200 }, (_, index) => enter(auth, browser(`198.51.100.${index % 30}`), { email: `${randomUUID()}@example.test`, password: 'essai' }).catch(error => error.code));
  let ended = 0;
  for (const other of others) void other.then(() => { ended++; });
  await enter(auth, browser('203.0.113.7'), real);
  assert.ok(ended < 150, `elle n’attend pas la fin des autres : ${ended}`);
  const codes = await Promise.all(others);
  assert.deepEqual([...new Set(codes)], ['invalid_credentials']);
});

test('un refus faute de place ne compte aucun essai', async t => {
  const { auth, person } = fixture(t);
  const real = await person();
  let counted = 0;
  const work = createPasswordWork({ patience: 20, crowd: 2 });
  let open;
  const held = new Promise(resolve => { open = resolve; });
  const ask = () => work.run({ address: '192.0.2.9', kind: 'essai', most: 1, refuse: () => new Error('plein'), before: async () => { counted++; await held; } }, () => true);
  const first = ask();
  const others = await Promise.allSettled([ask(), ask(), ask()]);
  assert.ok(others.every(({ status, reason }) => status === 'rejected' && reason.message === 'plein'));
  assert.equal(counted, 1);
  open();
  assert.equal(await first, true);
  assert.equal(await ask(), true, 'les places se rendent');
  for (let index = 0; index < 12; index++) await enter(auth, browser('203.0.113.9'), real);
  await assert.rejects(enter(auth, browser('203.0.113.9'), real), refused);
});

test('vingt collègues et vingt visiteurs derrière la même adresse entrent au même instant', { timeout: 60_000 }, async t => {
  const { auth, person } = fixture(t);
  const colleagues = [];
  for (let index = 0; index < 20; index++) colleagues.push(await person());
  const verifier = createVisitorPasswordVerifier();
  const phrase = randomUUID();
  const material = await verifier.derive(phrase);
  const visits = Promise.all(Array.from({ length: 20 }, () => verifier.verify(phrase, material, { address: '192.0.2.1' })));
  await Promise.all(colleagues.map(one => enter(auth, browser('192.0.2.1'), one)));
  assert.ok((await visits).every(Boolean));
});

test('dix bonnes phrases d’une même salle entrent ensemble', { timeout: 60_000 }, async () => {
  const verifier = createVisitorPasswordVerifier();
  const phrase = randomUUID();
  const material = await verifier.derive(phrase);
  let counted = 0;
  const entries = await Promise.all(Array.from({ length: 10 }, () => verifier.verify(phrase, material, { address: '192.0.2.40', before: async () => { counted++; } })));
  assert.deepEqual(entries, Array(10).fill(true));
  assert.equal(counted, 10);
});

test('les calculs vont deux à la fois, à tour de rôle entre réseaux', async () => {
  const work = createPasswordWork();
  const order = [];
  let running = 0, most = 0;
  const job = address => work.run({ address, kind: 'essai' }, async () => {
    most = Math.max(most, ++running);
    await new Promise(done => setTimeout(done, 1));
    running--;
    order.push(address);
  });
  await Promise.all([...Array(6).fill('2001:db8:1::1'), ...Array(6).fill('2001:db8:1:7::1'), '192.0.2.8', '192.0.2.9'].map(job));
  assert.equal(most, 2);
  assert.ok(Math.max(order.indexOf('192.0.2.8'), order.indexOf('192.0.2.9')) <= 5, order.join(' '));
  // Une place se rend aussi quand le décompte refuse, ou quand le calcul échoue.
  const full = () => new Error('plein');
  for (let index = 0; index < 5; index++) {
    await assert.rejects(work.run({ kind: 'essai', most: 1, refuse: full, before: async () => { throw new Error('refusé'); } }, () => 1), /refusé/u);
    await assert.rejects(work.run({ kind: 'essai', most: 1, refuse: full }, async () => { throw new Error('échec'); }), /échec/u);
  }
  assert.equal(await work.run({ kind: 'essai', most: 1, refuse: full }, () => 1), 1);
});

test('des essais ratés venus d’ailleurs ne ferment pas le compte sur un appareil connu ni dans une session ouverte', async t => {
  const { auth, person } = fixture(t);
  const real = await person();
  const stranger = browser('198.51.100.5');
  for (let index = 0; index < 12; index++) await assert.rejects(enter(auth, stranger, { email: real.email, password: 'essai' }), { code: 'invalid_credentials' });
  await assert.rejects(enter(auth, stranger, real), refused);

  const session = real.client;
  await auth.confirmPassword(session.request, real.password);
  auth.logout(session.request, session.response);
  assert.deepEqual([...session.jar.keys()], ['__Host-canevif_device']);
  const device = session.jar.get('__Host-canevif_device');
  await enter(auth, session, real);

  // Le témoin ne vaut que pour ce compte, et ne donne que sa part.
  const forged = browser('198.51.100.6');
  for (const value of [`${device.slice(0, -1)}${device.endsWith('A') ? 'B' : 'A'}`, device.replace(/\.\d{13}\./u, '.9999999999999.'), 'x', '..']) {
    forged.request.headers.cookie = `__Host-canevif_device=${value}`;
    await assert.rejects(enter(auth, forged, real), refused);
  }
  forged.request.headers.cookie = `__Host-canevif_device=${device}`;
  for (let index = 0; index < 11; index++) await assert.rejects(enter(auth, forged, { email: real.email, password: 'essai' }), { code: 'invalid_credentials' });
  await assert.rejects(enter(auth, forged, real), refused);
});

test('un mot de passe changé fait oublier les appareils, et une inscription n’entame pas la connexion', async t => {
  const { auth, person } = fixture(t);
  const real = await person();
  const next = randomUUID();
  await auth.changePassword(real.client.request, { currentPassword: real.password, newPassword: next });
  auth.logout(real.client.request, real.client.response);
  const stranger = browser('198.51.100.7');
  for (let index = 0; index < 11; index++) await assert.rejects(auth.register(stranger.request, stranger.response, { name: 'Autre', email: real.email, password: randomUUID() }), { code: 'email_taken' });
  await assert.rejects(auth.register(stranger.request, stranger.response, { name: 'Autre', email: real.email, password: randomUUID() }), refused);
  for (let index = 0; index < 12; index++) await assert.rejects(enter(auth, stranger, { email: real.email, password: 'essai' }), { code: 'invalid_credentials' });
  await assert.rejects(enter(auth, real.client, { email: real.email, password: next }), refused);
});

test('un réseau qui épuise sa part ne ferme pas l’entrée des autres', async t => {
  assert.deepEqual(networksOf('2001:db8::4'), { near: '2001:db8:0:0::/64', wide: '2001:db8:0::/48' });
  assert.deepEqual(networksOf('2001:db8:1:2:3:4:5:6'), { near: '2001:db8:1:2::/64', wide: '2001:db8:1::/48' });
  assert.deepEqual(networksOf('::1'), { near: '0:0:0:0::/64', wide: '0:0:0::/48' });
  assert.deepEqual(networksOf('192.0.2.1'), { near: '192.0.2.1', wide: '192.0.2.1' });
  const limit = createVisitorRateLimits(memoryLimits(Date.now), 'essai', { open: true });
  for (let host = 1; host <= 120; host++) await limit('redeem', `2001:db8::${host.toString(16)}`);
  await assert.rejects(limit('redeem', '2001:db8::ffff'), refused);
  for (let network = 1; network < 12; network++) for (let index = 0; index < 120; index++) await limit('redeem', `2001:db8:0:${network}::1`);
  await assert.rejects(limit('redeem', '2001:db8:0:99::1'), refused);
  await limit('redeem', '2001:db8:1::1');
  for (let address = 0; address < 30; address++) for (let index = 0; index < 120; index++) await limit('redeem', `198.51.100.${address}`);
  await limit('redeem', '203.0.113.1');
  await limit('redeem', '2001:db8:2::1');

  const { auth } = fixture(t);
  for (let index = 0; index < 510; index++) await auth.throttleOidc({ address: `2001:db8::${index.toString(16)}` });
  await assert.rejects(auth.throttleOidc({ address: '2001:db8::ffff' }), refused);
  await auth.throttleOidc({ address: '2001:db8:1::1' });
});

test('un réseau s’inscrit bien moins souvent qu’il ne se connecte, et demande peu si une adresse est connue', { timeout: 60_000 }, async t => {
  const { auth, person } = fixture(t);
  const known = await person(browser('198.51.100.1'));
  const signUp = (address, email = `${randomUUID()}@example.test`) => {
    const { request, response } = browser(address);
    return auth.register(request, response, { name: 'Compte de recette', email, password: randomUUID() });
  };
  const closed = { status: 429, code: 'registration_rate_limited' };
  const elsewhere = [];
  for (let index = 0; index < 4; index++) elsewhere.push(await person(browser('198.51.100.2')));
  let taken = 0;
  await assert.rejects(async () => {
    for (let index = 0; index < 40; index++) {
      // Une adresse différente à chaque fois : la part de l’adresse e-mail n’arrête rien.
      const { email } = [known, ...elsewhere][index % 5];
      try { await signUp('192.0.2.1', email); } catch (error) { if (error.code !== 'email_taken') throw error; taken++; }
    }
  }, closed);
  assert.equal(taken, 20);
  // Ce refus ne nomme pas l’adresse, et n’empêche ni une vraie inscription ni une connexion.
  await signUp('192.0.2.1');
  await enter(auth, browser('192.0.2.1'), known);
  await signUp('192.0.2.2');

  // Une salle de 120 personnes s’inscrit derrière une seule adresse, puis une autre ; au-delà de 300, le réseau attend.
  for (let index = 0; index < 120; index++) await signUp('203.0.113.1');
  for (let index = 120; index < 300; index++) await signUp('203.0.113.1');
  await assert.rejects(signUp('203.0.113.1'), closed);
  await enter(auth, browser('203.0.113.1'), known);

  process.env.CANEVIF_REGISTRATIONS_PER_NETWORK = '3';
  t.after(() => { delete process.env.CANEVIF_REGISTRATIONS_PER_NETWORK; });
  const small = fixture(t);
  for (let index = 0; index < 3; index++) await small.person(browser('203.0.113.9'));
  await assert.rejects(small.person(browser('203.0.113.9')), closed);
  process.env.CANEVIF_REGISTRATIONS_PER_NETWORK = '0';
  assert.throws(() => fixture(t), /CANEVIF_REGISTRATIONS_PER_NETWORK/u);
});
