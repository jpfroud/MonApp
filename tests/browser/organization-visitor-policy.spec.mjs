import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { createMonAppServer } from '../../server/index.mjs';
import { temporaryDatabase } from '../product/support.mjs';
import { openBoardSearch, registerByApi, visitorAddress } from './support.mjs';
import { chooseOrganization, manageOrganization } from './home-support.mjs';
import { visitorTool } from './visitor-board.mjs';

const certificates = process.env.MONAPP_OIDC_BROWSER_CERTS;
const button = (scope, name) => scope.getByRole('button', { name, exact: true });

test.use({ trace: 'off', screenshot: 'off', video: 'off' });

function visitorApp(origin, dbPath) {
  const settings = { MONAPP_PUBLIC_ORIGIN: origin, MONAPP_VISITOR_LINKS: '1', MONAPP_VISITOR_CONTRIBUTION: '1',
    MONAPP_TRUSTED_PROXY_IPS: undefined, MONAPP_OIDC_ISSUER: undefined, MONAPP_OIDC_CLIENT_ID: undefined, MONAPP_OIDC_CLIENT_SECRET: undefined };
  const previous = Object.fromEntries(Object.keys(settings).map(name => [name, process.env[name]]));
  const apply = values => {
    for (const [name, value] of Object.entries(values)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  };
  try {
    apply(settings);
    return createMonAppServer({ dbPath, secureCookies: true, authRateLimit: false });
  } finally { apply(previous); }
}

async function json(response, status = 200) {
  expect(response.status()).toBe(status);
  return response.json();
}

test('opening an organization visitor policy enables contribution on an already-open board, then closing it revokes the live guest', async ({ browser }) => {
  test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const [key, cert] = await Promise.all([readFile(join(certificates, 'server.key')), readFile(join(certificates, 'server.pem'))]);
  const database = await temporaryDatabase();
  let app;
  let memberContext;
  let guestContext;
  const tls = createServer({ key, cert }, (request, response) => app.server.emit('request', request, response));
  try {
    const listening = once(tls, 'listening');
    tls.listen(0, '127.0.0.1');
    await listening;
    const origin = `https://127.0.0.1:${tls.address().port}`;
    app = visitorApp(origin, database.path);
    tls.on('upgrade', (request, socket, head) => app.server.emit('upgrade', request, socket, head));
    const options = { baseURL: origin, ignoreHTTPSErrors: true, reducedMotion: 'reduce', serviceWorkers: 'block', viewport: { width: 1100, height: 820 } };
    memberContext = await browser.newContext(options);
    guestContext = await browser.newContext(options);
    const member = await memberContext.newPage();
    const settings = await memberContext.newPage();
    const guest = await guestContext.newPage();

    await registerByApi(member, 'Lou Recette organisation');
    const { user } = await json(await member.request.get('/api/auth/me'));
    const headers = { 'X-MonApp-Account': user.id };
    const { organization } = await json(await member.request.post('/api/organizations', {
      headers, data: { name: 'Organisation des contributions' },
    }), 201);
    const orgPath = `/api/organizations/${organization.id}`;
    const catalogPath = `${orgPath}/classification`;
    const spaceName = 'Espace contributions';
    const { space } = await json(await member.request.post(`${orgPath}/spaces`, { headers, data: { name: spaceName } }), 201);
    const openLabel = { id: 'ouvert', name: 'Ouvert', description: '', color: 'teal', guidelineUrl: null, restrictReplication: false };
    const restrictedLabel = { id: 'prive', name: 'Privé', description: '', color: 'red', guidelineUrl: null, restrictReplication: true };
    const { state: draft } = await json(await member.request.put(catalogPath, { headers, data: {
      expectedVersion: 0, catalog: { defaultId: null, labels: [openLabel, restrictedLabel] },
    } }));
    await json(await member.request.post(`${catalogPath}/publish`, { headers, data: { expectedVersion: draft.version } }));
    const boardName = 'Tableau de contribution d’organisation';
    const { board } = await json(await member.request.post('/api/boards', { headers, data: { name: boardName, spaceId: space.id } }), 201);
    const boardPath = `/api/boards/${board.id}`;
    const { draftScope } = await json(await member.request.get(boardPath, { headers }));
    const { classification } = await json(await member.request.get(`${boardPath}/classification`, { headers }));
    await json(await member.request.put(`${boardPath}/classification`, { headers, data: {
      expectedVersion: classification.version, catalogVersion: classification.catalogVersion, labelId: openLabel.id, draftScope,
    } }));
    await json(await member.request.put(`${boardPath}/start-view`, { headers, data: { x: 0, y: 0, zoom: 1 } }));
    const { revision, objects } = await json(await member.request.get(boardPath, { headers }));
    expect(objects).toEqual([]);

    let ownerSocket;
    let dropPolicyUpdate = false;
    let missedPolicyUpdate = false;
    let recoveredSnapshot = false;
    await member.routeWebSocket(url => url.pathname === `${boardPath}/live`, client => {
      ownerSocket = client;
      const server = client.connectToServer();
      server.onMessage(wire => {
        const { type } = JSON.parse(String(wire));
        if (dropPolicyUpdate && type === 'board-visitor-links-changed') {
          missedPolicyUpdate = true;
          return;
        }
        if (missedPolicyUpdate && type === 'snapshot') recoveredSnapshot = true;
        client.send(wire);
      });
    });
    await member.goto(`/?board=${board.id}`);
    await expect(member.locator('#connection-status')).toContainText('En direct');
    await settings.goto('/');
    await chooseOrganization(settings, organization.id);
    await expect(button(settings.getByRole('list', { name: 'Accès rapide aux salons', exact: true }), spaceName)).toBeVisible();
    await manageOrganization(settings, undefined, 'Partage et visiteurs');
    const panel = settings.getByRole('region', { name: 'Liens visiteurs de l’organisation', exact: true });
    const mode = panel.getByRole('combobox', { name: 'Accès par lien visiteur', exact: true });
    const save = button(panel, 'Enregistrer');
    await expect(mode).toHaveValue('closed');
    await expect(save).toBeDisabled();
    await expect(panel.getByText('Tout changement enregistré révoque les liens visiteurs déjà émis pour l’organisation.', { exact: true })).toBeVisible();
    await mode.selectOption({ label: 'Lecture et contribution' });
    await expect(save).toBeDisabled();
    const classifications = panel.getByRole('group', { name: 'Classifications autorisées', exact: true });
    await expect(classifications.getByRole('checkbox', { name: restrictedLabel.name, exact: true })).toHaveCount(0);
    await classifications.getByRole('checkbox', { name: openLabel.name, exact: true }).check();
    const savedNotice = panel.getByText('La politique est enregistrée. Les liens visiteurs déjà émis pour l’organisation ont été révoqués.', { exact: true });
    await save.click();
    await expect(savedNotice).toBeVisible();
    await expect(save).toBeDisabled();

    await member.bringToFront();
    await member.locator('#share-board').click();
    const share = member.getByRole('dialog', { name: /^Partager « /u });
    const links = share.getByRole('region', { name: 'Toute autre personne avec le lien', exact: true });
    const access = links.getByRole('combobox');
    const closedByPolicy = 'Fermé par l’organisation. La personne propriétaire de l’organisation peut l’ouvrir dans l’administration, rubrique « Partage et visiteurs ».';
    const openSetting = links.getByRole('link', { name: 'Ouvrir le réglage de l’organisation', exact: true });
    await expect(openSetting).toHaveCount(0);
    await access.selectOption({ label: 'Peut modifier' });
    const link = visitorAddress(share, 'Lien de contribution');
    await expect(link).toHaveValue(/#visiteur=/u);
    const destination = new URL(await link.inputValue());
    expect(destination.origin).toBe(origin);
    expect(destination.pathname).toBe('/visiteur');
    expect(/^#visiteur=[\w-]{43}&contribution=1&tableau=[\da-f-]{36}$/u.test(destination.hash)).toBe(true);
    await member.keyboard.press('Escape');
    await expect(share).toHaveCount(0);

    expect(await guestContext.cookies(origin)).toEqual([]);
    await guest.goto(destination.href);
    await Promise.all([guest.waitForEvent('websocket', socket => {
      const url = new URL(socket.url());
      return url.protocol === 'wss:' && url.host === destination.host && url.pathname === '/api/visitors/live' && !url.search;
    }), button(guest, 'Entrer en visiteur').click()]);
    await expect(guest.getByRole('heading', { name: boardName, exact: true })).toBeVisible();
    await expect(guest.getByText('En direct', { exact: true })).toBeVisible();
    expect(await json(await guest.request.get('/api/auth/me'))).toEqual({ user: null });
    await visitorTool(guest, 'select').click();
    const canvas = guest.getByTestId('board-canvas');
    const bounds = await canvas.boundingBox();
    expect(bounds).toBeTruthy();
    const noteText = 'Post-it invité sur le tableau privé';
    await canvas.dblclick({ position: { x: bounds.width / 2 - 180, y: bounds.height / 2 - 90 } });
    const field = guest.getByTestId('canvas-text-editor');
    await expect(field).toBeFocused();
    await field.fill(noteText);
    await field.press('Control+Enter');
    await expect((await openBoardSearch(member)).locator('.outline-list').getByRole('button', { name: `${noteText} Note`, exact: true })).toBeVisible();
    const committed = await json(await member.request.get(boardPath, { headers }));
    expect(committed.revision).toBe(revision + 2);
    expect(committed.objects).toMatchObject([{ type: 'sticky', text: noteText }]);

    await member.bringToFront();
    await member.locator('#share-board').click();
    await expect(access).toHaveValue('contribute');
    await settings.bringToFront();
    await mode.selectOption({ label: 'Fermé' });
    await save.click();
    await expect(guest.getByRole('heading', { name: 'Visite indisponible', exact: true })).toBeVisible();
    await expect(canvas).toHaveCount(0);
    await expect(savedNotice).toBeVisible();
    await expect(share).toBeVisible();
    await expect(links.getByText(closedByPolicy, { exact: true })).toBeVisible();
    await expect(access).toHaveCount(0);
    await expect(openSetting).toHaveAttribute('href', `/#administration=${organization.id}&rubrique=partage`);
    const after = await json(await member.request.get(boardPath, { headers }));
    expect({ objects: after.objects, revision: after.revision }).toEqual({ objects: committed.objects, revision: committed.revision });

    await member.bringToFront();
    await member.keyboard.press('Escape');
    await expect(share).toHaveCount(0);
    await member.route(url => url.pathname === boardPath && url.searchParams.get('metadata') === '1',
      route => route.fulfill({ status: 503 }), { times: 1 });
    await member.locator('#share-board').click();
    await expect(links.getByText('Impossible de vérifier l’accès sans compte.', { exact: true })).toBeVisible();
    await expect(access).toHaveCount(0);

    await settings.bringToFront();
    await mode.selectOption({ label: 'Lecture et contribution' });
    await classifications.getByRole('checkbox', { name: openLabel.name, exact: true }).check();
    await save.click();
    await expect(access).toHaveValue('none');

    dropPolicyUpdate = true;
    await mode.selectOption({ label: 'Fermé' });
    await save.click();
    await expect.poll(() => missedPolicyUpdate).toBe(true);
    await ownerSocket.close({ code: 1012 });
    await expect.poll(() => recoveredSnapshot).toBe(true);
    await expect(member.locator('#connection-status')).toContainText('En direct');
    await expect(links.getByText(closedByPolicy, { exact: true })).toBeVisible();
    await expect(access).toHaveCount(0);
  } finally {
    try { await Promise.all([memberContext?.close(), guestContext?.close()]); }
    finally {
      tls.closeAllConnections();
      try { await Promise.all([new Promise(resolve => tls.close(resolve)), app?.close()]); }
      finally { await database.close(); }
    }
  }
});
