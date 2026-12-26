/** Serveur d’essai isolé dans son propre processus, avec un fournisseur de connexion et un annuaire inventés. */
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { startServer } from '../tests/product/support.mjs';
import { createOidcTestProvider } from '../tests/support/oidc-provider.mjs';

process.env.NODE_ENV = 'test';
process.once('message', async ({ database, env, authRateLimit, podEnv }) => {
  const issuer = env.CANEVIF_OIDC_ISSUER;
  const provider = createOidcTestProvider({ issuer, clientId: env.CANEVIF_OIDC_CLIENT_ID, clientSecret: env.CANEVIF_OIDC_CLIENT_SECRET,
    redirectUri: `${env.CANEVIF_PUBLIC_ORIGIN}/api/auth/oidc/callback`, loginScope: 'openid email profile' });
  const started = performance.now();
  const app = await startServer(database, { secureCookies: true, authRateLimit, ...podEnv && { podEnv }, oidcTest: { env, fetch: (...args) => provider.fetch(...args) } });
  const delay = monitorEventLoopDelay({ resolution: 1 });
  delay.enable();
  let cpu = process.cpuUsage();
  let since = performance.now();
  process.on('message', async ({ id, kind, url, subject }) => {
    if (kind === 'authorize') return process.send({ id, path: provider.authorize(url, subject, {}) });
    if (kind === 'usage') {
      const used = process.cpuUsage(cpu);
      const elapsed = performance.now() - since;
      const memory = process.memoryUsage();
      process.send({ id, cpuCores: (used.user + used.system) / 1000 / elapsed, rssMiB: memory.rss / 1024 ** 2, heapMiB: memory.heapUsed / 1024 ** 2,
        blockedP99Ms: delay.percentile(99) / 1e6, blockedMaxMs: delay.max / 1e6 });
      cpu = process.cpuUsage();
      since = performance.now();
      delay.reset();
      return;
    }
    await app.close();
    process.disconnect();
  });
  process.send({ url: app.url, startMs: performance.now() - started });
});
