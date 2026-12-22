import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { createMonAppServer } from '../../server/index.mjs';
import { temporaryDatabase } from '../product/support.mjs';
import { createOidcTestProvider } from '../support/oidc-provider.mjs';
import { chooseAccountCommand } from './home-support.mjs';

const certificates = process.env.MONAPP_OIDC_BROWSER_CERTS;
const home = page => page.getByRole('heading', { name: 'Accueil', exact: true });
const button = (page, name) => page.getByRole('button', { name, exact: true });
const local = page => button(page, 'Se connecter');
const manual = page => button(page, 'Se connecter avec mon organisation');
const email = 'personne@example.test';
test.use({ trace: 'off', screenshot: 'off', video: 'off' });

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
async function run(browser, execute) {
  test.skip(!certificates, 'Requires short-lived loopback HTTPS fixture certificates.');
  const [key, cert] = await Promise.all(['server.key', 'server.pem'].map(file => readFile(join(certificates, file))));
  const db = await temporaryDatabase();
  const tabs = [];
  let app, provider;
  const state = { attempts: 0, starts: 0, automatic: true, cancel: false, failed: false,
    subject: 'Personne', claims: { email, email_verified: true, name: 'Camille Essai' } };
  const website = createServer({ key, cert }, (req, res) => {
    if (req.url === '/api/auth/oidc/start') state.starts++;
    app.server.emit('request', req, res);
  });
  const authority = createServer({ key, cert }, (req, res) => {
    const url = new URL(req.url, 'https://127.0.0.1');
    if (url.pathname === '/realm/authorize') {
      state.attempts++;
      if (url.searchParams.has('prompt') || url.searchParams.has('max_age')) state.automatic = false;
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
    provider = createOidcTestProvider({ issuer, clientId, clientSecret, loginScope: 'openid email profile',
      identity: () => ({ subject: state.subject, claims: state.claims, invalidSignature: state.failed }),
      redirectUri: origin + '/api/auth/oidc/callback' });
    const env = { MONAPP_PUBLIC_ORIGIN: origin, MONAPP_OIDC_ISSUER: issuer, MONAPP_OIDC_CLIENT_ID: clientId,
      MONAPP_OIDC_CLIENT_SECRET: clientSecret, MONAPP_OIDC_AUTO_LOGIN: '1', MONAPP_VISITOR_LINKS: '1' };
    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = 'test';
    try {
      app = createMonAppServer({ dbPath: db.path, secureCookies: true, oidcTest: { env, fetch(input, options) {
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
        ...(account && { 'X-MonApp-Account': account }) } });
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

async function who(page) {
  return (await (await page.request.get('/api/auth/me')).json()).user;
}

test('ouverture directe, session existante, déconnexion volontaire et nouvelle arrivée', async ({ browser }) => {
  await run(browser, async ({ tab, state, origin }) => {
    const page = await tab();
    await page.goto('/');
    await expect(home(page)).toBeVisible();
    const first = await who(page);
    expect(first.email).toBe(email);
    expect(state.automatic).toBe(true);
    expect(state.starts).toBe(1);
    expect(page.url()).toBe(origin + '/');
    await page.reload();
    await expect(home(page)).toBeVisible();
    expect(state.attempts).toBe(1);
    await chooseAccountCommand(page, 'Se déconnecter');
    await expect(local(page)).toBeVisible();
    await expect(manual(page)).toBeVisible();
    await page.reload();
    await expect(manual(page)).toBeVisible();
    expect(await who(page)).toBeNull();
    expect(state.starts).toBe(1);
    state.claims = { ...state.claims, email: 'changement@example.test' };
    const next = await tab();
    await next.goto('/');
    await expect(home(next)).toBeVisible();
    expect(await who(next)).toEqual(first);
    expect(state.attempts).toBe(2);
  });
});

test('association explicite après collision, tableaux inchangés, deux méthodes de connexion', async ({ browser }) => {
  await run(browser, async ({ tab, post, state }) => {
    const owner = await tab();
    const password = randomUUID();
    const { user } = await post(owner, '/auth/register', { email, password, name: 'Compte local' });
    const name = 'Tableau de la première équipe';
    await post(owner, '/boards', { name }, user.id);
    const page = await tab();
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto('/');
    const confirm = button(page, 'Associer et se connecter');
    await expect(confirm).toBeVisible();
    expect(await who(page)).toBeNull();
    await button(page, 'Annuler').click();
    await expect(local(page)).toBeVisible();
    await page.reload();
    await expect(manual(page)).toBeVisible();
    expect(state.starts).toBe(1);
    await manual(page).click();
    await expect(confirm).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.getByLabel('Adresse e-mail', { exact: true }).fill(email);
    const field = page.getByLabel('Mot de passe', { exact: true });
    await field.fill(randomUUID());
    await confirm.click();
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(field).toHaveValue('');
    expect(await who(page)).toBeNull();
    await field.fill(password);
    await confirm.click();
    await expect(home(page)).toBeVisible();
    expect(await who(page)).toEqual(user);
    await expect(page.getByText(name, { exact: true }).first()).toBeVisible();
    const returning = await tab();
    await returning.goto('/');
    await expect(home(returning)).toBeVisible();
    expect(await who(returning)).toEqual(user);
    const other = await tab();
    await other.goto('/?login=local');
    await expect(manual(other)).toBeVisible();
    await other.getByLabel('Adresse e-mail', { exact: true }).fill(email);
    await other.getByLabel('Mot de passe', { exact: true }).fill(password);
    await local(other).click();
    await expect(home(other)).toBeVisible();
    expect(await who(other)).toEqual(user);
    expect(state.attempts).toBe(3);
  });
});

test('annulation, signature refusée et panne de démarrage reviennent au formulaire sans relance', async ({ browser }) => {
  await run(browser, async ({ tab, state }) => {
    for (const [index, reason] of ['cancel', 'failed', 'network'].entries()) {
      state.cancel = reason === 'cancel';
      state.failed = reason === 'failed';
      const page = await tab();
      if (reason === 'network') await page.route('**/api/auth/oidc/start', route => route.abort());
      await page.goto('/');
      await expect(manual(page)).toBeVisible();
      await expect(local(page)).toBeVisible();
      expect(await who(page)).toBeNull();
      await page.reload();
      await expect(manual(page)).toBeVisible();
      expect(state.starts).toBe(Math.min(index + 1, 2));
      expect(state.attempts).toBe(state.starts);
    }
  });
});

test('lien invité ouvert directement en lecture sans passer chez le fournisseur', async ({ browser }) => {
  await run(browser, async ({ tab, post, state }) => {
    const owner = await tab();
    await owner.goto('/');
    await expect(home(owner)).toBeVisible();
    const user = await who(owner);
    const name = 'Atelier visiteurs';
    const { board } = await post(owner, '/boards', { name }, user.id);
    const grant = await post(owner, '/boards/' + board.id + '/visitor-link', { durationHours: 1 }, user.id);
    const visitor = await tab();
    await visitor.goto('/visiteur#visiteur=' + grant.token);
    await button(visitor, 'Ouvrir en lecture seule').click();
    await expect(visitor.getByRole('heading', { name, exact: true })).toBeVisible();
    expect(await who(visitor)).toBeNull();
    expect(state.attempts).toBe(1);
    expect(state.starts).toBe(1);
  });
});

test('un fournisseur sans indicateur de vérification doit reconfirmer le sujet avant l’association locale', async ({ browser }) => {
  await run(browser, async ({ tab, state, post }) => {
    const owner = await tab();
    const password = randomUUID();
    const { user } = await post(owner, '/auth/register', { email, password, name: 'Compte local' });
    state.claims = { name: 'Camille Essai', email };
    const page = await tab();
    await page.goto('/');
    const confirm = button(page, 'Associer et se connecter');
    await expect(confirm).toBeVisible();
    await expect(page.getByText('Camille Essai', { exact: true })).toBeVisible();
    await expect(page.getByText(email, { exact: true })).toBeVisible();
    await expect(page.getByText(/^https:\/\/127\.0\.0\.1:[0-9]+\/realm$/)).toBeVisible();
    expect(state.attempts).toBe(2);
    expect(state.automatic).toBe(false);
    expect(await who(page)).toBeNull();
    await page.getByLabel('Adresse e-mail', { exact: true }).fill(email);
    await page.getByLabel('Mot de passe', { exact: true }).fill(password);
    await confirm.click();
    await expect(home(page)).toBeVisible();
    expect(await who(page)).toEqual(user);
  });
});
