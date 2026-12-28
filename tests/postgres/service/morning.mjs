/**
 * Le matin : des milliers de personnes se connectent en même temps, chacune depuis son poste. Mesure le délai et les allers-retours d’une connexion.
 *   tests/postgres/start.sh DOSSIER ; CANEVIF_TEST_POSTGRES=DOSSIER node tests/postgres/service/morning.mjs [--people 1500] [--together 60] [--delay 1] [--tree DOSSIER]
 * `--tree` : une autre copie du code, d’avant un changement, sur la même base. `--delay` : millisecondes ajoutées à chaque réponse de la base.
 */
import { randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { createOidcTestProvider } from '../../support/oidc-provider.mjs';
import { memoryLimits } from '../../support/shared-state.mjs';
import { relay, root, serviceBase } from './support.mjs';

const option = (name, fallback) => { const at = process.argv.indexOf(`--${name}`); return at < 0 ? fallback : process.argv[at + 1]; };
const people = Number(option('people', 1500));
const together = Number(option('together', 60));
const tree = pathToFileURL(`${option('tree', root)}/`);
const load = name => import(new URL(`server/${name}.mjs`, tree));
const [{ createAuth }, { createOidc, oidcOptions }, { createStore }, database, limiting] = await Promise.all([load('auth'), load('oidc'), load('store'), load('database'), load('shared-limits').catch(() => null)]);
process.env.NODE_ENV = 'test';

const undo = [];
const scope = { after: work => undo.unshift(work) };
const spread = times => { const sorted = times.toSorted((a, b) => a - b); return [50, 95, 99].map(rank => `p${rank} ${sorted[Math.floor(sorted.length * rank / 100)].toFixed(1)} ms`).join(', '); };
try {
  const base = await serviceBase(scope);
  const link = await relay(scope, { delay: Number(option('delay', 1)) });
  const store = createStore(base.address(link.directory));
  scope.after(() => store.close());
  let trips = 0;
  let state;
  if (limiting) {
    state = database.openShared(base.address(link.directory));
    scope.after(() => state.close());
    for (const name of ['take', 'charge', 'putFlow', 'claimStart', 'spendStart', 'readFlow', 'claimFlow', 'replaceFlow', 'removeFlow']) { const real = state[name].bind(state); state[name] = (...args) => { trips++; return real(...args); }; }
  }
  const limits = limiting?.createSharedLimits({ state, secret: randomBytes(32) });
  const clientAddress = request => request.address;
  const auth = createAuth(store, { secureCookies: true, authRateLimit: true, limits, clientAddress });
  const [origin, issuer] = ['https://127.0.0.1:4897', 'https://127.0.0.1:4898/realm'];
  const credential = randomUUID();
  const provider = createOidcTestProvider({ issuer, clientId: 'web', clientSecret: credential, loginScope: 'openid email profile', redirectUri: `${origin}/api/auth/oidc/callback` });
  const config = oidcOptions({ CANEVIF_PUBLIC_ORIGIN: origin, CANEVIF_OIDC_ISSUER: issuer, CANEVIF_OIDC_CLIENT_ID: 'web', CANEVIF_OIDC_CLIENT_SECRET: credential, CANEVIF_OIDC_AUTO_LOGIN: '1' }, true, { fetch: provider.fetch });
  const oidc = createOidc(config, auth, store, state, randomBytes(32));
  const address = index => `10.${index >> 16 & 255}.${index >> 8 & 255}.${index & 255}`;
  function browser(index) {
    const jar = {};
    const request = { address: address(index), headersDistinct: {}, headers: { host: config.publicOrigin.host, origin, get cookie() { return Object.entries(jar).map(pair => pair.join('=')).join('; '); } } };
    return { request, response: { appendHeader(_, value) { const [name, content] = value.split(';')[0].split('='); jar[name] = content; } } };
  }
  async function crowd(name, count, once) {
    const times = [];
    let next = 0;
    trips = 0;
    const started = performance.now();
    await Promise.all(Array.from({ length: together }, async () => {
      while (next < count) { const index = next++; const from = performance.now(); await once(index); times.push(performance.now() - from); }
    }));
    const seconds = (performance.now() - started) / 1000;
    console.log(`${name} : ${count} personnes, ${together} à la fois, ${(count / seconds).toFixed(0)} par seconde ; ${spread(times)} ; ${(trips / count).toFixed(1)} aller-retour partagé par personne`);
  }
  await crowd('connexion d’entreprise', people, async index => {
    const { request, response } = browser(index);
    const { authorizationUrl } = await oidc.start(request, response, 'login');
    const path = provider.authorize(authorizationUrl, `personne-${index}`, { claims: { name: 'Personne', email: `personne-${index}@example.test`, email_verified: true } });
    if ((await oidc.callback(request, response, new URL(path, origin))).location !== '/?oidc=complete') throw new Error('Retour refusé');
    if (!(await oidc.finishLogin(request, response, 'complete-login', {})).user) throw new Error('Connexion refusée');
  });
  const password = randomUUID();
  const salt = randomBytes(16).toString('hex');
  const stored = `${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
  const accounts = Array.from({ length: Math.min(400, people) }, (_, index) => store.createUser('Personne', `compte-${index}@example.test`, stored).email);
  await crowd('mot de passe', accounts.length, async index => { const { request, response } = browser(100_000 + index); await auth.login(request, response, { email: accounts[index], password }); });
  if (limits) {
    const refuse = () => new Error('refusé');
    const [shared, local] = [limits, memoryLimits(() => performance.now())].map(all => all.budget('banc', { most: 1200, window: 60_000, refuse }));
    // Mille deux cents lectures de chacune des vingt salles, comme la page d’un visiteur.
    await crowd('lecture comptée, tous pods', 24_000, index => shared.take(`salle-${index % 20}`));
    await crowd('lecture comptée, en mémoire', 24_000, index => local.take(`salle-${index % 20}`));
  }
} finally { for (const work of undo) await work(); }
