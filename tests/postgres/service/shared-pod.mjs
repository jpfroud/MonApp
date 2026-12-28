/**
 * Un pod d’essai, dans son propre processus : les vrais comptes, limites et connexions d’entreprise du service, rattachés à la place que tient le parent
 * puisqu’un deuxième serveur est encore refusé. Le parent (shared.test.mjs) lui envoie des demandes et répond à la place du fournisseur d’identité.
 */
import { createAuth } from '../../../server/auth.mjs';
import { configuredDatabase, openShared } from '../../../server/database.mjs';
import { createOidc, oidcOptions } from '../../../server/oidc.mjs';
import { createProcessKeys, processSecret } from '../../../server/process-keys.mjs';
import { createSharedLimits } from '../../../server/shared-limits.mjs';
import { createStore } from '../../../server/store.mjs';

const secret = processSecret(process.env, { required: true });
const address = configuredDatabase();
let ahead = 0;
let calls = 0;
const waiting = new Map();
const fetchFromParent = (url, { method, headers, body }) => new Promise(resolve => {
  waiting.set(++calls, answer => resolve(Response.json(answer.data, { status: answer.status })));
  process.send({ fetch: calls, url: String(url), method, headers: Object.fromEntries(new Headers(headers)), body: body?.toString() });
});

const store = createStore(address, {}, {}, undefined, { processSecret: secret, visitorLinksEnabled: true, desk: { epoch: process.env.POD_EPOCH, slot: Number(process.env.POD_SLOT) } });
const state = openShared(address);
const limits = createSharedLimits({ state, secret: createProcessKeys(secret)('limits') });
const auth = createAuth(store, { secureCookies: true, authRateLimit: true, limits, clientAddress: request => request.address, deviceKey: createProcessKeys(secret)('known-device') });
const config = oidcOptions(process.env, true, { fetch: fetchFromParent, now: () => Date.now() + ahead });
const oidc = createOidc(config, auth, store, state, createProcessKeys(secret)('oidc-start'));

/** Une demande de navigateur : ses témoins entrent, ceux qu’on lui remet ressortent. */
function browser({ cookies = {}, address: from = '192.0.2.1' }) {
  const jar = { ...cookies };
  const request = { address: from, headers: { host: config.publicOrigin.host, origin: config.publicOrigin.origin, cookie: Object.entries(jar).map(pair => pair.join('=')).join('; ') }, headersDistinct: {} };
  const response = { setHeader() {}, appendHeader(_, value) { const [pair] = value.split(';'); const at = pair.indexOf('='); jar[pair.slice(0, at)] = pair.slice(at + 1); } };
  return { request, response, jar };
}
const tally = async work => {
  const seen = {};
  await Promise.all(work.map(one => one.then(() => 'ok', error => String(error.status ?? error.code ?? error.message)).then(result => { seen[result] = (seen[result] ?? 0) + 1; })));
  return seen;
};
const actions = {
  async login({ count = 1, email, password, ...who }) {
    return tally(Array.from({ length: count }, () => { const { request, response } = browser(who); return auth.login(request, response, { email, password }); }));
  },
  async spend({ name, id, most, window, count, parallel = 50 }) {
    const budget = limits.budget(name, { most, window, refuse: () => Object.assign(new Error('refusé'), { status: 429 }) });
    const total = {};
    for (let done = 0; done < count; done += parallel) {
      for (const [result, times] of Object.entries(await tally(Array.from({ length: Math.min(parallel, count - done) }, () => budget.take(id))))) total[result] = (total[result] ?? 0) + times;
    }
    return total;
  },
  async signIn({ email, password, ...who }) { const { request, response, jar } = browser(who); await auth.login(request, response, { email, password }); return jar; },
  async start({ mode = 'login', password, ...who }) { const { request, response, jar } = browser(who); return { ...await oidc.start(request, response, mode, password), cookies: jar }; },
  async cancel(who) { const { request, response } = browser(who); await oidc.cancel(request, response); },
  async logout(who) { const { request, response } = browser(who); const ended = auth.logout(request, response); if (!who.lazy) await oidc.endSessions([ended]); },
  redeem: ({ token }) => Boolean(store.visitorLinks.redeem(token)),
  async callback({ path, ...who }) { const { request, response, jar } = browser(who); return { ...await oidc.callback(request, response, new URL(path, config.publicOrigin)), cookies: jar }; },
  async complete(who) { const { request, response, jar } = browser(who); return { ...await oidc.finishLogin(request, response, 'complete-login', {}), cookies: jar }; },
  recall: ({ boardId, ownerId, linkId }) => store.visitorLinks.recall(boardId, ownerId, linkId),
  link: ({ boardId, ownerId }) => store.visitorLinks.create(boardId, ownerId, 3_600_000),
  later({ milliseconds }) { ahead += milliseconds; },
};
process.on('message', async message => {
  if (message.answered) { waiting.get(message.answered)(message); waiting.delete(message.answered); return; }
  const { rank, action, input } = message;
  try { process.send({ rank, value: await actions[action](input ?? {}) ?? null }); } catch (error) { process.send({ rank, error: { status: error.status, code: error.code, message: error.message } }); }
});
process.send({ ready: true });
