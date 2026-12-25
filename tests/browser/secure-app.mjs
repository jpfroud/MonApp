import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { join } from 'node:path';
import { temporaryDatabase } from '../product/support.mjs';
import { makeVisitorApp } from './visitor-app.mjs';

/** Certificats éphémères préparés par scripts/agent/browser-suite.sh et par la CI. */
export const certificates = process.env.CANEVIF_OIDC_BROWSER_CERTS;

/** Instance HTTPS : comme en production, l’ajout direct y est refusé et les liens sans compte y sont possibles. */
export async function secureApp(browser, people, run, options) {
  const [key, cert] = await Promise.all(['server.key', 'server.pem'].map(name => readFile(join(certificates, name))));
  const database = await temporaryDatabase();
  const contexts = [];
  let app;
  const tls = createServer({ key, cert }, (request, response) => app.server.emit('request', request, response));
  try {
    tls.listen(0, '127.0.0.1');
    await once(tls, 'listening');
    const baseURL = `https://127.0.0.1:${tls.address().port}`;
    app = makeVisitorApp(baseURL, database.path, options);
    tls.on('upgrade', (request, socket, head) => app.server.emit('upgrade', request, socket, head));
    for (let index = 0; index < people; index++) contexts.push(await browser.newContext({ baseURL, ignoreHTTPSErrors: true, serviceWorkers: 'block', reducedMotion: 'reduce' }));
    await run(await Promise.all(contexts.map(context => context.newPage())), baseURL);
  } finally {
    await Promise.all(contexts.map(context => context.close()));
    tls.closeAllConnections();
    await Promise.all([new Promise(resolve => tls.close(resolve)), app?.close()]);
    await database.close();
  }
}
