import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { dirname, join } from 'node:path';
import { expect, test } from '@playwright/test';
import { WebSocket } from 'ws';
import { prepareOrganizationSsoSnapshot } from '../../scripts/prepare-organization-sso.mjs';
import { createMonAppServer } from '../../server/index.mjs';
import { connectBoard, temporaryDatabase } from '../product/support.mjs';
import { createOidcTestProvider } from '../support/oidc-provider.mjs';

const certificates = process.env.MONAPP_OIDC_BROWSER_CERTS;

test.use({ trace: 'off', screenshot: 'off', video: 'off' });

async function listen(server) {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return server.address().port;
}

function close(server) {
  server.closeAllConnections();
  return new Promise(resolve => server.close(resolve));
}

function startMonApp(dbPath, settings) {
  const keys = new Set([...Object.keys(process.env).filter(key => key.startsWith('MONAPP_')), 'NODE_ENV', ...Object.keys(settings)]);
  const previous = new Map([...keys].map(key => [key, process.env[key]]));
  try {
    for (const key of keys) delete process.env[key];
    Object.assign(process.env, settings, { NODE_ENV: 'production' });
    return createMonAppServer({ dbPath });
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

function deniedUpgrade(endpoint, origin, cookie) {
  const socket = new WebSocket(endpoint, { origin, headers: { Cookie: cookie }, handshakeTimeout: 7500 });
  return new Promise((resolve, reject) => {
    socket.once('error', reject);
    socket.once('open', () => {
      socket.terminate();
      reject(new Error('La connexion de recette sans preuve SSO a été admise.'));
    });
    socket.once('unexpected-response', (_request, response) => {
      response.resume();
      resolve(response.statusCode);
      socket.terminate();
    });
  });
}

test('the browser requires fresh proof on an explicitly enabled SSO runtime', async ({ browser }) => {
  test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const [key, cert] = await Promise.all(['server.key', 'server.pem'].map(file => readFile(join(certificates, file))));
  const database = await temporaryDatabase();
  const protectedDatabase = join(dirname(database.path), 'protected.sqlite');
  const contexts = [];
  let provider;
  let app;
  let peer;
  const appTls = createServer({ key, cert }, (request, response) => app.server.emit('request', request, response));
  appTls.on('upgrade', (request, socket, head) => app.server.emit('upgrade', request, socket, head));
  const providerTls = createServer({ key, cert }, (request, response) => void provider.handleRequest(request, response));

  try {
    const [appPort, providerPort] = await Promise.all([listen(appTls), listen(providerTls)]);
    const origin = 'https://127.0.0.1:' + appPort;
    const issuer = 'https://localhost:' + providerPort + '/mock';
    const callback = origin + '/api/auth/oidc/callback';
    const clientId = 'monapp-' + randomUUID();
    const clientSecret = randomUUID();
    provider = createOidcTestProvider({ issuer, clientId, clientSecret, redirectUri: callback });
    const settings = { MONAPP_SECURE_COOKIES: '1', MONAPP_PUBLIC_ORIGIN: origin,
      MONAPP_OIDC_ISSUER: issuer, MONAPP_OIDC_CLIENT_ID: clientId, MONAPP_OIDC_CLIENT_SECRET: clientSecret };
    app = startMonApp(database.path, settings);
    const newContext = async () => {
      const context = await browser.newContext({ baseURL: origin, ignoreHTTPSErrors: true });
      contexts.push(context);
      return context;
    };
    const credentials = { email: randomUUID() + '@example.test', password: 'Qa-' + randomUUID() };
    const seed = await newContext();
    const registered = await seed.request.post('/api/auth/register', {
      data: { name: 'Propriétaire de recette', ...credentials }, headers: { Origin: origin },
    });
    expect(registered.status()).toBe(201);
    const { user: owner } = await registered.json();
    const pin = { 'X-MonApp-Account': owner.id };
    const create = async (path, data) => {
      const response = await seed.request.post(path, { data, headers: { Origin: origin, ...pin } });
      expect(response.status()).toBe(201);
      return response.json();
    };
    const { organization } = await create('/api/organizations', { name: 'Organisation SSO de recette' });
    const { space } = await create('/api/organizations/' + organization.id + '/spaces', { name: 'Espace de recette' });
    const { board } = await create('/api/boards', { name: 'Tableau SSO de recette', spaceId: space.id });

    const linking = await seed.newPage();
    await linking.goto('/');
    await linking.getByRole('button', { name: 'Associer une identité d’organisation', exact: true }).click();
    const linkForm = linking.getByRole('dialog', { name: 'Associer une identité d’organisation', exact: true });
    await linkForm.getByLabel('Mot de passe actuel').fill(credentials.password);
    await linkForm.getByRole('button', { name: 'Associer mon identité', exact: true }).click();
    await expect(linking.getByText('Votre identité d’organisation est associée à ce compte.', { exact: true })).toBeVisible();
    await seed.close();
    contexts.pop();
    await app.close();
    app = undefined;

    const prepared = await prepareOrganizationSsoSnapshot({
      source: database.path, output: protectedDatabase, organizationId: organization.id, ownerId: owner.id,
      expectedVersion: 0, maxAuthAgeSeconds: 300,
    }, settings);
    expect(prepared).toMatchObject({ prepared: true, policyVersion: 1, startupPolicyChecksPassed: true, workspaceRemoved: true });
    app = startMonApp(protectedDatabase, { ...settings, MONAPP_ORGANIZATION_SSO_RUNTIME: '1' });

    const browserContext = await newContext();
    const login = await browserContext.request.post('/api/auth/login', { data: credentials, headers: { Origin: origin } });
    expect(login.status()).toBe(200);
    expect((await login.json()).user.id).toBe(owner.id);
    const page = await browserContext.newPage();
    const boardPath = '/api/boards/' + board.id;
    const boardUrl = origin + '/?board=' + board.id;
    const livePath = boardPath + '/live';
    const noteText = 'Écriture après vérification ' + randomUUID();
    const boardSockets = [];
    page.on('websocket', socket => {
      if (new URL(socket.url()).pathname === livePath) boardSockets.push(socket);
    });

    const [denial] = await Promise.all([
      page.waitForResponse(response => response.url() === origin + boardPath + '?metadata=1'),
      page.goto(boardUrl),
    ]);
    expect(denial.status()).toBe(403);
    expect(await denial.json()).toMatchObject({ code: 'organization_sso_required' });
    await expect(page.getByRole('heading', { name: 'Vérifier l’identité d’organisation', exact: true })).toBeVisible();
    const canvas = page.getByTestId('board-canvas');
    await expect(canvas).toHaveCount(0);
    expect(boardSockets).toHaveLength(0);

    const auditPath = '/api/organizations/' + organization.id + '/audit/changes';
    const deniedAudit = await browserContext.request.get(auditPath, { headers: pin });
    expect(deniedAudit.status()).toBe(403);
    expect(deniedAudit.headers()['cache-control']).toBe('no-store');
    expect(await deniedAudit.json()).toMatchObject({ code: 'organization_sso_required' });

    const session = (await browserContext.cookies(origin)).find(cookie => cookie.name === 'monapp_session');
    expect(Boolean(session)).toBe(true);
    const endpoint = new URL(livePath, origin);
    endpoint.protocol = 'wss:';
    endpoint.searchParams.set('account', owner.id);
    expect(await deniedUpgrade(endpoint, origin, session.name + '=' + session.value)).toBe(403);

    const [authorization, verification] = await Promise.all([
      page.waitForRequest(request => request.url().startsWith(issuer + '/authorize?')),
      page.waitForResponse(response => response.url() === origin + '/api/auth/oidc/complete-verification'),
      page.getByRole('button', { name: 'Continuer vers mon organisation', exact: true }).click(),
    ]);
    const providerQuery = new URL(authorization.url()).searchParams;
    expect(providerQuery.get('max_age')).toBe('0');
    expect(verification.status()).toBe(200);
    expect((await verification.json()).user.id).toBe(owner.id);
    await expect(page).toHaveURL(boardUrl);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await expect(canvas).toBeVisible();
    expect(boardSockets.some(socket => {
      const url = new URL(socket.url());
      return url.protocol === 'wss:' && url.searchParams.get('account') === owner.id;
    })).toBe(true);

    const verifiedSession = (await browserContext.cookies(origin)).find(cookie => cookie.name === 'monapp_session');
    expect(verifiedSession).toBeDefined();
    expect(verifiedSession.value === session.value).toBe(false);
    const auditWindow = await browserContext.request.get(auditPath, { headers: pin });
    expect(auditWindow.status()).toBe(200);
    expect(auditWindow.headers()['cache-control']).toBe('no-store');
    const { start, through } = await auditWindow.json();
    const auditPage = auditPath + '?' + new URLSearchParams({ start, through });
    const readAudit = await browserContext.request.get(auditPage, { headers: pin });
    expect(readAudit.status()).toBe(200);
    const audit = await readAudit.json();
    expect(audit.events.map(event => event.type)).toEqual(['organization.created', 'space.created', 'board.created']);
    expect(audit.events.at(-1)).toMatchObject({ id: through, boardId: board.id });
    expect(audit.nextAfter).toBeNull();

    peer = connectBoard(origin, board.id, verifiedSession.name + '=' + verifiedSession.value, [['account', owner.id]]);
    await peer.open;
    const snapshot = await peer.next(message => message.type === 'snapshot');
    expect(snapshot).toMatchObject({ board: { id: board.id }, revision: 0 });

    const note = page.getByRole('button', { name: 'Note (N)', exact: true });
    await expect(note).toBeEnabled();
    await note.click();
    await canvas.click({ position: { x: 350, y: 230 } });
    const text = page.getByTestId('canvas-text-editor');
    await text.fill(noteText);
    await expect(text).toHaveValue(noteText);
    await text.press('Control+Enter');
    await expect(text).toHaveCount(0);
    const commit = await peer.next(message => message.type === 'op' && message.op?.kind === 'update'
      && message.op.patch?.text === noteText, 7500);
    const { revision, userId, op: { objectId: noteId } } = commit;
    expect(revision).toBeGreaterThan(snapshot.revision);
    expect(userId).toBe(owner.id);
    const persisted = await page.request.get(boardPath, { headers: pin });
    expect(persisted.status()).toBe(200);
    expect(await persisted.json()).toMatchObject({
      revision, objects: expect.arrayContaining([expect.objectContaining({ id: noteId, type: 'sticky', text: noteText })]),
    });
  } finally {
    peer?.socket.terminate();
    await Promise.all(contexts.map(context => context.close()));
    await Promise.all([app?.close(), close(appTls), close(providerTls)]);
    await database.close();
  }
});
