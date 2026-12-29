import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { createCanevifServer } from '../../server/index.mjs';
import { temporaryDatabase } from '../product/support.mjs';
import { createOidcTestProvider } from '../support/oidc-provider.mjs';

const certificates = process.env.CANEVIF_OIDC_BROWSER_CERTS;

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve('https://127.0.0.1:' + server.address().port));
  });
}
function close(server) {
  server.closeAllConnections();
  return new Promise(resolve => server.close(resolve));
}
/** Canevif et un fournisseur d’identité imité, en HTTPS local. `state.requests` garde tout ce que le fournisseur a reçu. */
export async function runWithProvider(browser, execute, { autoLogin = '1' } = {}) {
  test.skip(!certificates, 'Requires short-lived loopback HTTPS fixture certificates.');
  const [key, cert] = await Promise.all(['server.key', 'server.pem'].map(file => readFile(join(certificates, file))));
  const db = await temporaryDatabase();
  const tabs = [];
  let app, provider;
  const state = { attempts: 0, starts: 0, automatic: true, cancel: false, failed: false,
    subject: 'Personne', requests: [], addresses: [], claims: { email: 'personne@example.test', email_verified: true, name: 'Camille Essai' } };
  const website = createServer({ key, cert }, (req, res) => {
    if (req.url === '/api/auth/oidc/start') state.starts++;
    state.addresses.push(`${req.url} ${req.headers.referer ?? ''}`);
    app.server.emit('request', req, res);
  });
  const authority = createServer({ key, cert }, (req, res) => {
    const url = new URL(req.url, 'https://127.0.0.1');
    state.requests.push(`${req.url} ${JSON.stringify(req.headers)}`);
    if (url.pathname === '/realm/authorize') {
      state.attempts++;
      if (url.searchParams.has('prompt') || url.searchParams.has('max_age')) state.automatic = false;
      if (state.hold) { res.writeHead(200, { 'Content-Type': 'text/html' }).end('<h1>Organisation</h1>'); return; }
      if (state.cancel) {
        const callback = new URL(url.searchParams.get('redirect_uri'));
        callback.searchParams.set('error', 'access_denied');
        callback.searchParams.set('state', url.searchParams.get('state'));
        res.writeHead(303, { Location: callback.href }).end();
        return;
      }
    }
    void provider.handleRequest(req, res);
  });
  try {
    const [origin, idp] = await Promise.all([listen(website), listen(authority)]);
    const issuer = idp + '/realm', clientId = randomUUID(), clientSecret = randomUUID();
    provider = createOidcTestProvider({ issuer, clientId, clientSecret, ...autoLogin === '1' && { loginScope: 'openid email profile' },
      identity: () => ({ subject: state.subject, claims: state.claims, invalidSignature: state.failed }),
      redirectUri: origin + '/api/auth/oidc/callback' });
    const env = { CANEVIF_PUBLIC_ORIGIN: origin, CANEVIF_OIDC_ISSUER: issuer, CANEVIF_OIDC_CLIENT_ID: clientId,
      CANEVIF_OIDC_CLIENT_SECRET: clientSecret, CANEVIF_OIDC_AUTO_LOGIN: autoLogin, CANEVIF_VISITOR_LINKS: '1' };
    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = 'test';
    try {
      app = createCanevifServer({ dbPath: db.path, secureCookies: true, oidcTest: { env, fetch(input, options) {
        const target = new URL(input);
        if (target.origin !== idp || !target.pathname.startsWith('/realm/') || options.redirect !== 'error') {
          throw new Error('Unrecognized test endpoint');
        }
        return fetch(target, options);
      } } });
    } finally {
      if (previous === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previous;
    }
    website.on('upgrade', (req, socket, head) => app.server.emit('upgrade', req, socket, head));
    async function tab() {
      const context = await browser.newContext({ baseURL: origin, ignoreHTTPSErrors: true, serviceWorkers: 'block' });
      tabs.push(context);
      return context.newPage();
    }
    async function post(page, path, data, account) {
      const response = await page.request.post('/api' + path, { data, headers: { Origin: origin,
        ...(account && { 'X-Canevif-Account': account }) } });
      expect(response.ok()).toBe(true);
      return response.json();
    }
    await execute({ tab, state, origin, post });
  } finally {
    await Promise.all(tabs.map(tab => tab.close()));
    try { await Promise.all([close(website), close(authority), app?.close()]); }
    finally { await db.close(); }
  }
}
