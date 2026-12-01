import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { expect, test } from '@playwright/test';
import { createMonAppServer } from '../../server/index.mjs';
import { serializeTableText } from '../../server/table-text.mjs';
import { temporaryDatabase } from '../product/support.mjs';
import { registerByApi } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });

async function browserWithCopiesEdge(browser, intercept, run) {
  const database = await temporaryDatabase();
  const app = createMonAppServer({ dbPath: database.path, secureCookies: false, authRateLimit: false });
  const edge = createServer((request, response) => {
    if (!intercept(request, response)) app.server.emit('request', request, response);
  });
  edge.on('upgrade', (request, socket, head) => app.server.emit('upgrade', request, socket, head));
  let context;
  try {
    const listening = once(edge, 'listening');
    edge.listen(0, '127.0.0.1');
    await listening;
    context = await browser.newContext({ baseURL: 'http://127.0.0.1:' + edge.address().port });
    await run(await context.newPage());
  } finally {
    try { await context?.close(); }
    finally {
      edge.closeAllConnections();
      try { await Promise.all([app.close(), new Promise(resolve => edge.close(resolve))]); }
      finally { await database.close(); }
    }
  }
}

test('linked projections and locations respect short SSO leases and flush on live revocation hints', async ({ browser }) => {
  let copiesPath;
  let locationsPath;
  let budget = '2400';
  let neutral = false;
  const projectionRequests = [];
  await browserWithCopiesEdge(browser, (request, response) => {
    if (request.method !== 'GET' || (request.url !== copiesPath && request.url !== locationsPath)) return false;
    const projection = request.url === copiesPath;
    if (projection) projectionRequests.push(request.headers['if-none-match'] ?? null);
    if (projection && neutral) {
      response.writeHead(200, { 'Cache-Control': 'no-store', 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ copies: [{ id: locationsPath.split('/').pop() }], materials: [] }));
      return true;
    }
    response.setHeader('X-MonApp-View-Lease-Ms', projection ? budget : '1600');
    return false;
  }, async page => {
    await registerByApi(page, 'Malo Baux SSO');
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const original = { id: randomUUID(), type: 'sticky', x: -90, y: -55, w: 200, h: 110, text: 'Contenu avec bail court' };
    const sourceResponse = await page.request.post('/api/boards/import', { data: { name: 'Source avec bail SSO', objects: [original] } });
    const targetResponse = await page.request.post('/api/boards', { data: { name: 'Destination avec bail SSO' } });
    expect(sourceResponse.status()).toBe(201);
    expect(targetResponse.status()).toBe(201);
    const { board: source } = await sourceResponse.json();
    const { board: target } = await targetResponse.json();
    const targetPath = '/api/boards/' + target.id;
    const { draftScope } = await (await page.request.get(targetPath)).json();
    const id = randomUUID();
    copiesPath = targetPath + '/synced-copies';
    locationsPath = copiesPath + '/' + id;
    const created = await page.request.post(copiesPath, { headers: { 'X-MonApp-Account': user.id }, data: {
      id, draftScope, sourceBoardId: source.id, sourceObjectId: original.id, x: -90, y: -55,
    } });
    expect(created.status()).toBe(201);

    let bridge;
    await page.routeWebSocket(url => url.pathname === targetPath + '/live', route => {
      bridge = route;
      route.connectToServer();
    });
    const address = '/?board=' + target.id + '#object=' + id;
    async function open() {
      await page.goto(address);
      await expect(page.locator('#connection-status')).toContainText('En direct');
      await expect(button(page, 'Ouvrir l’original')).toBeVisible();
    }
    const originalButton = button(page, 'Ouvrir l’original');
    await open();
    await expect(originalButton).toHaveCount(0, { timeout: 4_000 });
    await expect(page.locator('#connection-status')).toContainText('En direct');

    budget = '10000';
    await open();
    const dialog = page.getByRole('dialog', { name: 'Copies liées', exact: true });
    const origin = () => button(dialog, source.name);
    await button(page, 'Voir les copies liées').click();
    await expect(origin()).toBeVisible();
    await expect(origin()).toHaveCount(0, { timeout: 3_000 });
    await expect(dialog.getByRole('status')).toContainText('La liste a expiré');
    await button(dialog, 'Actualiser les copies').click();
    await expect(origin()).toBeVisible();

    neutral = true;
    const previous = projectionRequests.length;
    bridge.send(JSON.stringify({ type: 'synced-copies-invalidated' }));
    await expect(dialog).toHaveCount(0);
    await expect(originalButton).toHaveCount(0);
    await expect.poll(() => projectionRequests.length).toBeGreaterThan(previous);
    expect(projectionRequests.at(-1)).toBeNull();
    await expect(page.locator('#connection-status')).toContainText('En direct');
  });
});

async function verifyLinkedTableLease(browser, presentation) {
  let endpoint;
  let first = true;
  const hold = Promise.withResolvers();
  await browserWithCopiesEdge(browser, (request, response) => {
    if (endpoint && request.method === 'GET' && request.url === endpoint) {
      if (!first) {
        void hold.promise.then(() => { if (!response.destroyed) response.end(); });
        return true;
      }
      first = false;
      response.setHeader('X-MonApp-View-Lease-Ms', '3500');
    }
    return false;
  }, async page => {
    try {
      await registerByApi(page, 'Malo Baux SSO');
      const { user } = await (await page.request.get('/api/auth/me')).json();
      const original = { id: randomUUID(), type: 'table', x: -90, y: -55, w: 230, h: 130,
        text: serializeTableText([['Étape', 'Début'], ['Valeur à effacer', '2032-05-01']]) };
      const fields = ['text', 'date'].map(kind => ({ id: randomUUID(), kind }));
      const sourceResponse = await page.request.post('/api/boards/import', { data: {
        name: 'Source de grille', objects: [original], tableFields: [{ objectId: original.id, fields }],
      } });
      const targetResponse = await page.request.post('/api/boards', { data: { name: 'Destination de grille' } });
      expect(sourceResponse.status()).toBe(201);
      expect(targetResponse.status()).toBe(201);
      const { board: source } = await sourceResponse.json();
      const { board: target } = await targetResponse.json();
      const targetPath = '/api/boards/' + target.id;
      const { draftScope } = await (await page.request.get(targetPath)).json();
      const id = randomUUID();
      const copiesPath = targetPath + '/synced-copies';
      const created = await page.request.post(copiesPath, { headers: { 'X-MonApp-Account': user.id }, data: {
        id, draftScope, sourceBoardId: source.id, sourceObjectId: original.id, x: -90, y: -55,
      } });
      expect(created.status()).toBe(201);
      endpoint = copiesPath + '/' + id + '?view=table';
      await page.goto('/?board=' + target.id + '#object=' + id);
      await expect(page.locator('#connection-status')).toContainText('En direct');
      await page.getByText('Lire la grille synchronisée', { exact: true }).click();
      const cell = page.getByRole('textbox', { name: 'Cellule A2', exact: true });
      const timeline = page.getByRole('region', { name: 'Chronologie des lignes', exact: true });
      if (presentation === 'timeline') {
        await button(page, 'Chronologie').click();
        await expect(timeline.getByText('Valeur à effacer', { exact: true })).toBeVisible();
        await expect(timeline).toHaveCount(0, { timeout: 5_500 });
        await expect(button(page, 'Chronologie')).toHaveCount(0);
      } else {
        await button(page, 'Modifier les cellules').click();
        await expect(cell).toHaveValue('Valeur à effacer');
        await expect(cell).toHaveCount(0, { timeout: 5_500 });
      }
      await expect(button(page, 'Modifier les cellules')).toHaveCount(0);
      await expect(button(page, 'Ouvrir l’original')).toBeVisible();
      await expect(page.locator('#connection-status')).toContainText('En direct');
    } finally { hold.resolve(); }
  });
}

test('a linked table lease shorter than its live projection removes the editable cells', ({ browser }) =>
  verifyLinkedTableLease(browser, 'cells'));

test('a linked timeline is removed when its table lease expires', ({ browser }) =>
  verifyLinkedTableLease(browser, 'timeline'));
