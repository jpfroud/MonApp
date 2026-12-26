import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { expect, test } from '@playwright/test';
import { createCanevifServer } from '../../server/index.mjs';
import { temporaryDatabase } from '../product/support.mjs';
import { createBoardByApi, grantByApi, registerByApi, sharingView } from './support.mjs';

test.use({ trace: 'off', screenshot: 'off', video: 'off', serviceWorkers: 'block' });

test('an account change between board metadata and the WebSocket transfers no scene', async ({ browser }) => {
  const database = await temporaryDatabase();
  const app = createCanevifServer({ dbPath: database.path, secureCookies: false, authRateLimit: false });
  let boardPath;
  let ownerId;
  let replacementCookie;
  const upgrade = Promise.withResolvers();
  let switched = false;
  const edge = createServer((request, response) => {
    if (!switched && replacementCookie && request.url === boardPath + '?metadata=1&members=0'
      && request.headers['x-canevif-account'] === ownerId) {
      response.setHeader('Set-Cookie', replacementCookie + '; Path=/; HttpOnly; SameSite=Strict');
      switched = true;
    }
    app.server.emit('request', request, response);
  });
  edge.on('upgrade', (request, socket, head) => {
    const target = new URL(request.url, 'http://127.0.0.1');
    if (target.pathname === boardPath + '/live') {
      upgrade.resolve({ account: target.searchParams.get('account'),
        replaced: request.headers.cookie?.split(/;\s*/u).includes(replacementCookie) === true });
    }
    app.server.emit('upgrade', request, socket, head);
  });

  const contexts = [];
  try {
    const listening = once(edge, 'listening');
    edge.listen(0, '127.0.0.1');
    await listening;
    const origin = 'http://127.0.0.1:' + edge.address().port;
    async function openUser(name) {
      const context = await browser.newContext({ baseURL: origin, serviceWorkers: 'block' });
      contexts.push(context);
      const page = await context.newPage();
      const email = await registerByApi(page, name);
      const { user } = await (await page.request.get('/api/auth/me')).json();
      return { context, page, user, email };
    }
    const owner = await openUser('Compte propriétaire de recette');
    const reader = await openUser('Compte lecteur de recette');
    ownerId = owner.user.id;
    const marker = 'Note privée ' + randomUUID();
    const response = await owner.page.request.post('/api/boards/import', { data: {
      name: 'Tableau de changement de session',
      objects: [{ id: randomUUID(), type: 'sticky', text: marker, x: 10, y: 10, w: 200, h: 110 }],
    } });
    expect(response.status()).toBe(201);
    const { board } = await response.json();
    boardPath = '/api/boards/' + board.id;
    expect((await owner.page.request.post(boardPath + '/share', { data: { email: reader.email, role: 'viewer' } })).status()).toBe(200);
    expect((await reader.page.request.get(boardPath)).status()).toBe(200);
    const cookie = (await reader.context.cookies(origin)).find(item => item.name === 'canevif_session');
    expect(Boolean(cookie)).toBe(true);
    replacementCookie = cookie.name + '=' + cookie.value;

    let snapshots = 0;
    owner.page.on('websocket', socket => {
      if (new URL(socket.url()).pathname !== boardPath + '/live') return;
      socket.on('framereceived', ({ payload }) => {
        if (JSON.parse(payload.toString()).type === 'snapshot') snapshots++;
      });
    });
    await owner.page.goto('/?board=' + board.id);
    expect(await upgrade.promise).toEqual({ account: owner.user.id, replaced: true });
    await expect(owner.page.getByRole('heading', { name: 'Ouvrez votre espace', exact: true })).toBeVisible();
    await expect(owner.page.getByTestId('board-canvas')).toHaveCount(0);
    expect(snapshots).toBe(0);
    const denied = await reader.page.request.get(boardPath, { headers: { 'X-Canevif-Account': owner.user.id } });
    expect(denied.status()).toBe(403);
    expect(await denied.json()).toMatchObject({ code: 'board_account_changed' });
  } finally {
    try { await Promise.all(contexts.map(context => context.close())); }
    finally {
      edge.closeAllConnections();
      try { await Promise.all([app.close(), new Promise(resolve => edge.close(resolve))]); }
      finally { await database.close(); }
    }
  }
});

async function withHeldBoardOpening(browser, exercise) {
  const database = await temporaryDatabase();
  const app = createCanevifServer({ dbPath: database.path, secureCookies: false, authRateLimit: false });
  const releaseLive = Promise.withResolvers();
  const releaseRoster = Promise.withResolvers();
  const roster = Promise.withResolvers();
  const gate = { boardPath: undefined, rosterRequests: 0, releaseLive: releaseLive.resolve,
    releaseRoster: releaseRoster.resolve, roster: roster.promise };
  const edge = createServer((request, response) => {
    if (gate.boardPath && request.url === `${gate.boardPath}?metadata=1`) {
      gate.rosterRequests++;
      const end = response.end.bind(response);
      response.end = (body, ...args) => {
        roster.resolve({ members: JSON.parse(body).members, accountPin: request.headers['x-canevif-account'] });
        void releaseRoster.promise.then(() => {
          if (!response.destroyed) end(body, ...args);
        });
        return response;
      };
    }
    app.server.emit('request', request, response);
  });
  edge.on('upgrade', async (request, socket, head) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    if (url.pathname === `${gate.boardPath}/live`) await releaseLive.promise;
    if (!socket.destroyed) app.server.emit('upgrade', request, socket, head);
  });
  const contexts = [];
  try {
    const listening = once(edge, 'listening');
    edge.listen(0, '127.0.0.1');
    await listening;
    const baseURL = `http://127.0.0.1:${edge.address().port}`;
    async function openUser(name) {
      const context = await browser.newContext({ baseURL, serviceWorkers: 'block' });
      contexts.push(context);
      const page = await context.newPage();
      const email = await registerByApi(page, name);
      const { user } = await (await page.request.get('/api/auth/me')).json();
      return { page, email, user };
    }
    const [owner, reader] = await Promise.all([openUser('Titulaire de recette'), openUser('Membre de recette')]);
    await exercise(gate, owner, reader);
  } finally {
    releaseLive.resolve();
    releaseRoster.resolve();
    try { await Promise.all(contexts.map(context => context.close())); }
    finally {
      edge.closeAllConnections();
      try { await Promise.all([app.close(), new Promise(resolve => edge.close(resolve))]); }
      finally { await database.close(); }
    }
  }
}

test('opening a share dialog before the live snapshot loads access on demand', async ({ browser }) => {
  await withHeldBoardOpening(browser, async (gate, owner, reader) => {
    const { page } = owner;
    const id = await createBoardByApi(page, 'Partage avant connexion');
    await grantByApi(page, id, reader.email, 'viewer');
    gate.boardPath = `/api/boards/${id}`;

    const initialRequest = page.waitForResponse(response => {
      const url = new URL(response.url());
      return url.pathname === gate.boardPath && url.search === '?metadata=1&members=0';
    });
    await page.goto(`/?board=${id}`);
    expect(await (await initialRequest).json()).not.toHaveProperty('members');
    expect(gate.rosterRequests).toBe(0);

    const share = page.getByRole('button', { name: 'Partager', exact: true });
    await share.click();
    const dialog = page.getByRole('dialog', { name: /^Partager « /u });
    await sharingView(dialog, 'people');
    await expect(dialog.getByText('Chargement des accès…')).toBeVisible();
    expect((await gate.roster).accountPin).toBe(owner.user.id);
    gate.releaseRoster();
    await expect(dialog.getByText(reader.email, { exact: true })).toBeVisible();

    gate.releaseLive();
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await dialog.getByRole('button', { name: 'Fermer', exact: true }).click();
    await share.click();
    await sharingView(dialog, 'people');
    await expect(dialog.getByText(reader.email, { exact: true })).toBeVisible();
    expect(gate.rosterRequests).toBe(1);
  });
});

test('a late owner roster cannot overwrite the redacted live roster after ownership changes', async ({ browser }) => {
  await withHeldBoardOpening(browser, async (gate, owner, successor) => {
    const { page } = owner;
    const id = await createBoardByApi(page, 'Transfert en cours d’ouverture');
    await grantByApi(page, id, successor.email, 'editor');
    gate.boardPath = `/api/boards/${id}`;

    await page.goto(`/?board=${id}`);
    const share = page.getByRole('button', { name: 'Partager', exact: true });
    const dialog = page.getByRole('dialog', { name: /^Partager « /u });
    await share.click();
    expect((await gate.roster).members.some(member => member.email === successor.email)).toBe(true);
    const transfer = await page.request.post(`${gate.boardPath}/ownership`, { data: { userId: successor.user.id },
      headers: { 'X-Canevif-Account': owner.user.id } });
    expect(transfer.status()).toBe(200);
    gate.releaseLive();
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await expect(dialog).toHaveCount(0);
    gate.releaseRoster();

    await share.click();
    await sharingView(dialog, 'people');
    await expect(dialog.getByText(successor.user.name, { exact: true })).toBeVisible();
    await expect(dialog.getByText(successor.email, { exact: true })).toHaveCount(0);
  });
});
