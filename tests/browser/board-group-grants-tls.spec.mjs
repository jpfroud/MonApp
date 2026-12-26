import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer, request as httpsRequest } from 'node:https';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { createCanevifServer } from '../../server/index.mjs';
import { scimGroupSchema } from '../../server/scim-groups-protocol.mjs';
import { scimSchemas } from '../../server/scim-protocol.mjs';
import { request, startServer, temporaryDatabase } from '../product/support.mjs';
import { chooseOrganization, openRoomSettings } from './home-support.mjs';
import { sharingView } from './support.mjs';

const certificates = process.env.CANEVIF_OIDC_BROWSER_CERTS;
test.use({ trace: 'off', screenshot: 'off' });

function withFixtureEnvironment(overrides, start) {
  const settings = {
    CANEVIF_PUBLIC_ORIGIN: undefined, CANEVIF_TRUSTED_PROXY_IPS: undefined,
    CANEVIF_OIDC_ISSUER: undefined, CANEVIF_OIDC_CLIENT_ID: undefined, CANEVIF_OIDC_CLIENT_SECRET: undefined,
    CANEVIF_SCIM_DIRECTORY_ID: undefined, CANEVIF_SCIM_ORGANIZATION_ID: undefined, CANEVIF_SCIM_TOKEN_SHA256: undefined,
    CANEVIF_SCIM_TOKEN_EXPIRES_AT: undefined, CANEVIF_SCIM_BIND_OIDC_SUBJECT: undefined,
    CANEVIF_VISITOR_LINKS: undefined, CANEVIF_BOARD_CALLS: undefined, ...overrides,
  };
  const previous = Object.fromEntries(Object.keys(settings).map(key => [key, process.env[key]]));
  function apply(values) {
    for (const [key, value] of Object.entries(values)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
  apply(settings);
  try { return start(); } finally { apply(previous); }
}

async function seedBoard(dbPath, credentials) {
  const app = await withFixtureEnvironment({}, () => startServer(dbPath, { secureCookies: false, staticDir: null }));
  try {
    const registration = await request(app.url, '/api/auth/register', {
      method: 'POST', body: { name: 'Zoé Responsable', ...credentials },
    });
    expect(registration.status).toBe(201);
    async function create(path, body) {
      const response = await request(app.url, path, { method: 'POST', cookie: registration.cookie, body });
      expect(response.status).toBe(201);
      return response.data;
    }
    const { organization } = await create('/api/organizations', { name: 'Atelier Silex' });
    const { space } = await create(`/api/organizations/${organization.id}/spaces`, { name: 'Études' });
    const { board } = await create('/api/boards', { name: 'Plan de l’équipe', spaceId: space.id });
    const { board: sibling } = await create('/api/boards', { name: 'Synthèse de l’équipe', spaceId: space.id });
    return { organization, space, board, sibling, ownerId: registration.data.user.id };
  } finally {
    await app.close();
  }
}

async function provision(origin, ca, token, resource, input) {
  const body = JSON.stringify(input);
  const { status, text } = await new Promise((resolve, reject) => {
    const operation = httpsRequest(new URL(`/scim/v2/${resource}`, origin), {
      ca, method: 'POST', timeout: 8_000, agent: false,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/scim+json', 'Content-Length': Buffer.byteLength(body) },
    }, response => {
      response.setEncoding('utf8');
      let payload = '';
      response.on('data', chunk => { payload += chunk; });
      response.on('error', reject);
      response.on('end', () => resolve({ status: response.statusCode, text: payload }));
    });
    operation.on('error', reject);
    operation.on('timeout', () => operation.destroy(new Error('La création SCIM de recette a expiré.')));
    operation.end(body);
  });
  expect(status, `Création SCIM ${resource}`).toBe(201);
  return JSON.parse(text).id;
}

test('board and space group sharing use the real HTTPS origin and project the correct roles', async ({ browser }) => {
  test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const [key, cert, ca] = await Promise.all(['server.key', 'server.pem', 'ca.pem'].map(file => readFile(join(certificates, file))));
  const database = await temporaryDatabase();
  let app;
  let context;
  let origin;
  const validatedOrigins = new Map();
  const tls = createServer({ key, cert }, (incoming, response) => {
    const observations = validatedOrigins.get(incoming.url);
    if (incoming.method === 'PUT' && observations) {
      const supplied = incoming.headersDistinct.origin;
      observations.push(supplied?.length === 1 && supplied[0] === origin);
    }
    app.server.emit('request', incoming, response);
  });
  try {
    const credentials = { email: `${randomUUID()}@example.test`, password: `Qa-${randomUUID()}` };
    const { organization, space, board, sibling, ownerId } = await seedBoard(database.path, credentials);
    const listening = once(tls, 'listening');
    tls.listen(0, '127.0.0.1');
    await listening;
    origin = `https://127.0.0.1:${tls.address().port}`;
    const bearer = randomBytes(32).toString('base64url');
    app = withFixtureEnvironment({
      CANEVIF_PUBLIC_ORIGIN: origin, CANEVIF_SCIM_DIRECTORY_ID: randomUUID(), CANEVIF_SCIM_ORGANIZATION_ID: organization.id,
      CANEVIF_SCIM_TOKEN_SHA256: createHash('sha256').update(bearer).digest('hex'),
      CANEVIF_SCIM_TOKEN_EXPIRES_AT: new Date(Date.now() + 3_600_000).toISOString(),
    }, () => createCanevifServer({ dbPath: database.path, secureCookies: true, authRateLimit: false }));
    tls.on('upgrade', (incoming, socket, head) => app.server.emit('upgrade', incoming, socket, head));

    const memberId = await provision(origin, ca, bearer, 'Users', {
      schemas: [scimSchemas.user], userName: `${randomUUID()}@example.test`, displayName: 'Camille Annuaire',
    });
    const displayName = 'Équipe études';
    const groupId = await provision(origin, ca, bearer, 'Groups', {
      schemas: [scimGroupSchema], displayName, members: [{ value: memberId }],
    });
    const boardPath = `/api/boards/${board.id}`;
    const siblingPath = `/api/boards/${sibling.id}`;
    const groupsPath = `${boardPath}/group-grants`;
    const spacePath = `/api/spaces/${space.id}`;
    const spaceGroupsPath = `${spacePath}/group-grants`;
    const grantPath = `${groupsPath}/${groupId}`;
    const spaceGrantPath = `${spaceGroupsPath}/${groupId}`;
    validatedOrigins.set(grantPath, []);
    validatedOrigins.set(spaceGrantPath, []);

    context = await browser.newContext({ baseURL: origin, ignoreHTTPSErrors: true });
    const page = await context.newPage();
    await page.goto(`/?board=${board.id}`);
    await page.getByLabel('Adresse e-mail', { exact: true }).fill(credentials.email);
    const password = page.getByLabel('Mot de passe', { exact: true });
    await expect(password).toBeEditable();
    try { await password.fill(credentials.password); }
    catch { throw new Error('La saisie du mot de passe de recette a échoué.'); }
    await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
    await expect(page.locator('#connection-status')).toContainText('En direct');

    const headers = { 'X-Canevif-Account': ownerId };
    async function updateGrant(path, button, body) {
      const [saved] = await Promise.all([
        page.waitForResponse(response => new URL(response.url()).pathname === path && response.request().method() === 'PUT'),
        button.click(),
      ]);
      expect(saved.status()).toBe(200);
      expect((await saved.request().allHeaders())['x-canevif-account']).toBe(ownerId);
      expect(saved.request().postDataJSON()).toEqual(body);
    }
    async function read(path, options = {}) {
      const response = await page.request.get(path, options);
      expect(response.status()).toBe(200);
      return response.json();
    }
    async function boardMember(path) {
      const { members } = await read(path);
      return members.find(member => member.userId === memberId);
    }
    async function addEditor(panel, path) {
      await panel.getByRole('combobox', { name: 'Groupe d’annuaire', exact: true }).selectOption(groupId);
      await panel.getByRole('combobox', { name: 'Rôle du nouveau groupe', exact: true }).selectOption('editor');
      await updateGrant(path, panel.getByRole('button', { name: 'Ajouter le groupe', exact: true }), { role: 'editor', expectedRole: null });
      const list = panel.getByRole('list', { name: 'Groupes ayant accès', exact: true });
      await expect(list.getByText(displayName, { exact: true })).toBeVisible();
      await expect(list.getByText('1 membre de l’annuaire · Éditeur', { exact: true })).toBeVisible();
      return list;
    }

    await page.locator('#share-board').click();
    const share = page.getByRole('dialog', { name: /^Partager « /u });
    await sharingView(share, 'invitations');
    await share.locator('details > summary').filter({ hasText: /^Accès par groupe$/u }).click();
    const panel = share.getByRole('region', { name: 'Accès par groupe', exact: true });
    const list = await addEditor(panel, grantPath);
    expect(validatedOrigins.get(grantPath)).toEqual([true]);
    const group = { id: groupId, displayName, memberCount: 1 };
    const assigned = { canAdd: true, groups: [], grants: [{ ...group, role: 'editor' }] };
    const unassigned = { canAdd: true, groups: [group], grants: [] };
    expect(await read(groupsPath, { headers })).toEqual(assigned);
    expect(await boardMember(boardPath)).toMatchObject({ role: 'editor', groupRole: 'editor', inheritedRole: null });
    expect(await boardMember(siblingPath)).toBeUndefined();

    await list.getByRole('button', { name: `Retirer l’accès du groupe ${displayName}`, exact: true }).click();
    const remove = panel.getByRole('button', { name: 'Confirmer le retrait', exact: true });
    await updateGrant(grantPath, remove, { role: null, expectedRole: 'editor' });
    expect(validatedOrigins.get(grantPath)).toEqual([true, true]);
    await expect(panel.getByText('Aucun groupe n’a accès à ce tableau.', { exact: true })).toBeVisible();
    expect(await boardMember(boardPath)).toBeUndefined();
    expect(await read(groupsPath, { headers })).toEqual(unassigned);

    await share.getByRole('button', { name: 'Fermer', exact: true }).click();
    await page.locator('.home-mark').click();
    await chooseOrganization(page, organization.id);
    await openRoomSettings(page, space.name);
    await page.locator('details > summary').filter({ hasText: /^Accès au salon par groupe$/u }).click();
    const spacePanel = page.getByRole('region', { name: 'Accès au salon par groupe', exact: true });
    await expect(spacePanel.getByText('Aucun groupe n’a accès à ce salon.', { exact: true })).toBeVisible();
    expect(await read(spaceGroupsPath, { headers })).toEqual(unassigned);
    await addEditor(spacePanel, spaceGrantPath);
    expect(validatedOrigins.get(spaceGrantPath)).toEqual([true]);
    expect(await read(spaceGroupsPath, { headers })).toEqual(assigned);
    expect(await read(groupsPath, { headers })).toEqual(unassigned);
    for (const path of [boardPath, siblingPath]) {
      const member = await boardMember(path);
      expect(member).toMatchObject({ role: 'editor', inheritedRole: 'editor', directRole: null });
      expect(member).not.toHaveProperty('groupRole');
    }
  } finally {
    await context?.close();
    tls.closeAllConnections();
    await Promise.all([new Promise(resolve => tls.close(resolve)), app?.close()]);
    await database.close();
  }
});
