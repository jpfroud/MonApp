import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, test } from '@playwright/test';
import { migrateWorkspaceAdministration } from '../../scripts/migrate-workspace-administration.mjs';
import { createMonAppServer } from '../../server/index.mjs';
import { organizationSsoPolicySchema } from '../../server/organization-sso-policy.mjs';
import { organizationSsoProfileFingerprint } from '../../server/organization-sso-proof.mjs';
import { temporaryDatabase } from '../product/support.mjs';
import { createOidcTestProvider } from '../support/oidc-provider.mjs';
import { chooseAccountCommand } from './home-support.mjs';
import { visitorAddress } from './support.mjs';
import { phoneContext, visitorTool } from './visitor-board.mjs';

const certificates = process.env.MONAPP_OIDC_BROWSER_CERTS;
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const unavailable = page => page.getByRole('heading', { name: 'Visite indisponible', exact: true });
const allow = 'Autoriser les visiteurs alors que la connexion de l’organisation est obligatoire';
const people = { proprietaire: 'Nour Essai', membre: 'Luc Essai', invite: 'Zoé Essai' };

test.use({ trace: 'off', screenshot: 'off', video: 'off' });

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(`https://127.0.0.1:${server.address().port}`));
  });
}
function close(server) {
  server.closeAllConnections();
  return new Promise(resolve => server.close(resolve));
}

/** Une organisation en connexion obligatoire derrière un faux fournisseur, qui connecte de lui-même toute personne qui passe par l’accueil. */
async function organizationUnderSso(browser, execute, { contract = true } = {}) {
  test.skip(!certificates, 'Requires short-lived loopback HTTPS fixture certificates.');
  const [key, cert] = await Promise.all(['server.key', 'server.pem'].map(file => readFile(join(certificates, file))));
  const database = await temporaryDatabase();
  const contexts = [];
  const state = { subject: 'proprietaire', attempts: 0 };
  let app, provider;
  const website = createServer({ key, cert }, (request, response) => app ? app.server.emit('request', request, response) : response.destroy());
  const authority = createServer({ key, cert }, (request, response) => {
    if (request.url.startsWith('/realm/authorize')) state.attempts++;
    void provider.handleRequest(request, response);
  });
  website.on('upgrade', (request, socket, head) => app ? app.server.emit('upgrade', request, socket, head) : socket.destroy());
  try {
    const [origin, idp] = await Promise.all([listen(website), listen(authority)]);
    const issuer = `${idp}/realm`, clientId = randomUUID(), clientSecret = randomUUID();
    provider = createOidcTestProvider({ issuer, clientId, clientSecret, loginScope: 'openid email profile', redirectUri: `${origin}/api/auth/oidc/callback`,
      identity: () => ({ subject: state.subject, claims: { email: `${state.subject}@example.test`, email_verified: true, name: people[state.subject] } }) });
    const env = { MONAPP_PUBLIC_ORIGIN: origin, MONAPP_OIDC_ISSUER: issuer, MONAPP_OIDC_CLIENT_ID: clientId, MONAPP_OIDC_CLIENT_SECRET: clientSecret,
      MONAPP_OIDC_AUTO_LOGIN: '1', MONAPP_VISITOR_LINKS: '1', MONAPP_VISITOR_CONTRIBUTION: '1' };
    const start = () => {
      const previous = process.env.NODE_ENV;
      process.env.NODE_ENV = 'test';
      try {
        app = createMonAppServer({ dbPath: database.path, secureCookies: true, authRateLimit: false, oidcTest: { env, allowOrganizationSsoPolicySlice: true, fetch(input, options) {
          const target = new URL(input);
          if (target.origin !== idp || !target.pathname.startsWith('/realm/') || options.redirect !== 'error') throw new Error('Unrecognized test endpoint');
          return fetch(target, options);
        } } });
      } finally {
        if (previous === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = previous;
      }
    };
    start();
    const tab = async (options = {}) => {
      const context = await browser.newContext({ baseURL: origin, ignoreHTTPSErrors: true, serviceWorkers: 'block', reducedMotion: 'reduce', ...options });
      contexts.push(context);
      return context.newPage();
    };
    const signIn = async (subject, options) => {
      state.subject = subject;
      const page = await tab(options);
      await page.goto('/');
      await expect(page.getByRole('heading', { name: 'Accueil', exact: true })).toBeVisible();
      const { user } = await (await page.request.get('/api/auth/me')).json();
      return { page, user };
    };
    const owner = await signIn('proprietaire');
    const member = await signIn('membre');
    const guest = await signIn('invite');
    const send = async (person, method, path, data, status = 200) => {
      const response = await person.page.request.fetch(`/api${path}`, { method, data, headers: { Origin: origin, 'X-MonApp-Account': person.user.id } });
      expect(response.status(), `${method} ${path}`).toBe(status);
      return response.json();
    };
    const { organization } = await send(owner, 'POST', '/organizations', { name: 'Studio Nord' }, 201);
    const path = `/organizations/${organization.id}`;
    const { space } = await send(owner, 'POST', `${path}/spaces`, { name: 'Ateliers' }, 201);
    const labels = [{ id: 'ouvert', name: 'Ouvert', description: '', color: 'teal', guidelineUrl: null, restrictReplication: false }];
    const { state: draft } = await send(owner, 'PUT', `${path}/classification`, { expectedVersion: 0, catalog: { defaultId: 'ouvert', labels } });
    await send(owner, 'POST', `${path}/classification/publish`, { expectedVersion: draft.version });
    const { board } = await send(owner, 'POST', '/boards', { name: 'Atelier commun', spaceId: space.id }, 201);
    await send(owner, 'PUT', `/boards/${board.id}/start-view`, { x: 0, y: 0, zoom: 1 });

    await Promise.all([owner, member, guest].map(({ page }) => page.goto('about:blank')));
    const stopped = app;
    app = undefined;
    await stopped.close();
    if (contract) await migrateWorkspaceAdministration(database.path, `${database.path}.avant`, { legacyDrained: true, rollbackReady: true });
    const db = new DatabaseSync(database.path);
    try {
      db.exec(organizationSsoPolicySchema);
      for (const { user } of [member, guest]) {
        db.prepare("INSERT INTO organization_members (organization_id, user_id, role) VALUES (?, ?, 'member')").run(organization.id, user.id);
        db.prepare("INSERT INTO board_members (board_id, user_id, role) VALUES (?, ?, 'editor')").run(board.id, user.id);
      }
      if (contract) db.prepare('INSERT INTO organization_guests VALUES (?, ?, ?, 1)').run(organization.id, guest.user.id, owner.user.id);
      db.prepare(`INSERT INTO organization_sso_policies (organization_id, enforced, issuer, profile_fingerprint, minimum_auth_time, max_auth_age_seconds) VALUES (?, 1, ?, ?, ?, 3600)`)
        .run(organization.id, issuer, organizationSsoProfileFingerprint({ publicOrigin: origin, issuer, clientId }), Math.floor(Date.now() / 1000) - 600);
    } finally { db.close(); }
    start();
    for (const { page, user } of [owner, member, guest]) {
      state.subject = Object.keys(people).find(subject => people[subject] === user.name);
      await page.goto('/');
      await chooseAccountCommand(page, 'Vérifier mon identité d’organisation');
      await confirmIdentity(page);
      await expect(page.getByRole('heading', { name: 'Accueil', exact: true })).toBeVisible();
    }
    await execute({ state, tab, send, owner, member, guest, organization, board, path, origin });
  } finally {
    await Promise.all(contexts.map(context => context.close()));
    try { await Promise.all([close(website), close(authority), app?.close()]); }
    finally { await database.close(); }
  }
}

async function confirmIdentity(page) {
  const [completed] = await Promise.all([page.waitForResponse(response => new URL(response.url()).pathname === '/api/auth/oidc/complete-verification'),
    button(page, 'Continuer vers mon organisation').click()]);
  expect(completed.status()).toBe(200);
}

async function openShare(page, board) {
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await page.locator('#share-board').click();
  return page.getByRole('dialog', { name: /^Partager « /u });
}
const outside = share => share.getByRole('region', { name: 'Toute autre personne avec le lien', exact: true });

test('under mandatory sign-in the owner opens visits on purpose: a phone visitor writes without account or identity page, then loses the board', async ({ browser }) => {
  await organizationUnderSso(browser, async ({ state, tab, send, owner, member, guest, organization, board, path, origin }) => {
    const share = await openShare(owner.page, board);
    await expect(outside(share).getByText('Fermé : l’organisation impose sa propre connexion.')).toBeVisible();
    const [settings] = await Promise.all([owner.page.waitForEvent('popup'),
      outside(share).getByRole('link', { name: 'Ouvrir le réglage de l’organisation', exact: true }).click()]);

    const permission = settings.getByRole('region', { name: 'Visiteurs et connexion obligatoire', exact: true });
    const allowed = permission.getByRole('checkbox', { name: allow, exact: true });
    await expect(allowed).not.toBeChecked();
    await expect(permission.getByLabel('Durée maximale d’un lien visiteur')).toHaveValue('168');
    const refused = { visitorsUnderSso: true, maxHours: 720, expectedRevision: 0 };
    for (const person of [member, guest]) await send(person, 'PUT', `${path}/visitor-options`, refused, 403);
    await allowed.check();
    await button(permission, 'Enregistrer').click();
    const confirmation = permission.getByRole('group', { name: 'Confirmer le réglage des visiteurs', exact: true });
    await expect(confirmation).toContainText('Toute personne qui tient un lien entrera sans passer par la connexion de l’organisation');
    await button(confirmation, 'Autoriser les visiteurs').click();
    await expect(permission.getByRole('status')).toContainText('Réglage enregistré.');
    await expect(allowed).toBeChecked();

    const policy = settings.getByRole('region', { name: 'Liens visiteurs de l’organisation', exact: true });
    await policy.getByRole('combobox', { name: 'Accès par lien visiteur', exact: true }).selectOption({ label: 'Lecture et contribution' });
    await policy.getByRole('checkbox', { name: 'Ouvert', exact: true }).check();
    await button(policy, 'Enregistrer').click();
    await expect(policy.getByText(/^La politique est enregistrée/u)).toBeVisible();

    // La fenêtre restée ouverte suit le réglage, sans recharger.
    await outside(share).getByRole('combobox').selectOption({ label: 'Peut modifier' });
    const address = await visitorAddress(share, 'Lien de contribution').inputValue();
    expect(new URL(address).origin).toBe(origin);

    // Personne sans compte, sur un téléphone : ni page d’identité, ni accueil de Canevif.
    const attempts = state.attempts;
    const visitor = await tab(phoneContext);
    await visitor.goto(address);
    await expect(visitor.getByLabel('Votre nom (facultatif)')).toBeVisible();
    await expect(visitor.getByRole('link', { name: 'Se connecter', exact: true })).toHaveAttribute('href', `/?board=${board.id}`);
    await button(visitor, 'Entrer en visiteur').click();
    await expect(visitor.getByRole('heading', { name: 'Atelier commun', exact: true })).toBeVisible();
    await expect(visitorTool(visitor, 'sticky')).toBeVisible();
    expect(await (await visitor.request.get('/api/auth/me')).json()).toEqual({ user: null });
    for (const target of ['/organizations', `${path}/members`, `${path}/spaces`, `${path}/overview`, '/library?query=Atelier', '/boards', `/boards/${board.id}`, `/boards/${board.id}/members`]) {
      expect((await visitor.request.get(`/api${target}`)).ok(), target).toBe(false);
    }
    expect(state.attempts).toBe(attempts);

    // Membre ou invité, le même lien ouvre le tableau avec son compte.
    for (const person of [member, guest]) {
      await person.page.goto(address);
      await expect(person.page).toHaveURL(`${origin}/?board=${board.id}`);
      await expect(person.page.locator('#connection-status')).toContainText('En direct');
    }
    state.subject = 'membre';
    const signedOut = await tab();
    await signedOut.goto(address);
    await signedOut.getByRole('link', { name: 'Se connecter', exact: true }).click();
    await expect(signedOut).toHaveURL(`${origin}/?board=${board.id}`);
    await button(signedOut, 'Se connecter avec mon organisation').click();
    // La connexion obligatoire s’applique à son compte, jamais au visiteur.
    await confirmIdentity(signedOut);
    await expect(signedOut.locator('#connection-status')).toContainText('En direct');
    expect((await (await signedOut.request.get('/api/auth/me')).json()).user.id).toBe(member.user.id);

    // Lecture seule : la même adresse, et la personne présente reste, sans ses outils.
    await outside(share).getByRole('combobox').selectOption({ label: 'Peut voir' });
    await expect(visitorAddress(share)).toHaveValue(address);
    await expect(visitorTool(visitor, 'sticky')).toHaveCount(0);
    await expect(visitor.getByRole('heading', { name: 'Atelier commun', exact: true })).toBeVisible();
    const reader = await tab();
    await reader.goto(address);
    await button(reader, 'Entrer en visiteur').click();
    await expect(reader.getByRole('heading', { name: 'Atelier commun', exact: true })).toBeVisible();
    await expect(visitorTool(reader, 'sticky')).toHaveCount(0);

    await send(owner, 'PUT', `${path}/visitor-options`, { visitorsUnderSso: false, maxHours: 168, expectedRevision: 1 });
    for (const page of [reader, visitor]) await expect(unavailable(page)).toBeVisible();
    await expect(outside(share).getByText('Fermé : l’organisation impose sa propre connexion.')).toBeVisible();
    const { events } = await send(owner, 'GET', `${path}/audit`);
    expect(events.map(({ type }) => type)).toEqual(expect.arrayContaining(['organization.visitor_sso.allowed', 'organization.visitor_sso.closed']));
    expect(organization.id).toBeTruthy();
  });
});

test('without the installed option, the share window and the setting both name the operator', async ({ browser }) => {
  await organizationUnderSso(browser, async ({ owner, organization, board }) => {
    const share = await openShare(owner.page, board);
    await expect(outside(share).getByText('la personne qui exploite Canevif doit d’abord installer l’option.')).toBeVisible();
    await expect(outside(share).getByRole('link')).toHaveCount(0);
    await owner.page.goto(`/#administration=${organization.id}&rubrique=partage`);
    const permission = owner.page.getByRole('region', { name: 'Visiteurs et connexion obligatoire', exact: true });
    await expect(permission.getByText(/^Ces réglages ne sont pas installés/u)).toBeVisible();
    await expect(permission.getByRole('checkbox')).toHaveCount(0);
  }, { contract: false });
});
